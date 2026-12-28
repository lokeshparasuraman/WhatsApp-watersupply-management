using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Security;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/whatsapp")]
public sealed class WhatsAppController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly ChatbotService _chatbot;
    private readonly IWhatsAppService _whatsApp;
    private readonly ILogger<WhatsAppController> _logger;

    public WhatsAppController(
        IWatersRepository repo,
        ChatbotService chatbot,
        IWhatsAppService whatsApp,
        ILogger<WhatsAppController> logger)
    {
        _repo = repo;
        _chatbot = chatbot;
        _whatsApp = whatsApp;
        _logger = logger;
    }

    [HttpGet("webhook")]
    [HttpPost("webhook")]
    public async Task<IActionResult> Webhook()
    {
        var configuredSecret = Environment.GetEnvironmentVariable("BHASHSMS_WEBHOOK_SECRET")?.Trim();
        if (!string.IsNullOrEmpty(configuredSecret))
        {
            var provided = Request.Headers["X-Webhook-Secret"].ToString();
            if (string.IsNullOrEmpty(provided))
                provided = Request.Query["secret"].ToString();

            if (string.IsNullOrEmpty(provided) || !SecurityHelper.FixedTimeEquals(provided, configuredSecret))
            {
                _logger.LogWarning("Rejected unauthorized WhatsApp webhook request from {Ip}", HttpContext.Connection.RemoteIpAddress);
                return Unauthorized(new { error = "Invalid webhook secret." });
            }
        }

        try
        {
            var (from, text, location) = await ExtractInboundPayloadAsync();
            if (!string.IsNullOrEmpty(from) && (!string.IsNullOrEmpty(text) || location is not null))
            {
                await _chatbot.HandleIncomingMessageAsync(from, text ?? string.Empty, location);
            }
            return Ok(new { ok = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[BhashSMS Webhook Error]");
            return StatusCode(500, new { error = "Webhook processing failed" });
        }
    }

    [HttpPost("send")]
    public async Task<IActionResult> Send([FromBody] SendWhatsAppMessageRequest? body)
    {
        var to = (body?.To ?? string.Empty).Trim();
        var text = (body?.Text ?? string.Empty).Trim();

        if (string.IsNullOrEmpty(to) || string.IsNullOrEmpty(text))
            return BadRequest(new { error = "Recipient phone number and message text are required." });

        var normalizedTo = GeoHelper.NormalizeIndianPhone(to);
        var (id, deliveredLive) = await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = normalizedTo,
            Body = text,
            MessageType = "chat",
        });

        await _repo.LogAuditAsync(
            actor: "owner",
            action: "whatsapp_send",
            entityType: "whatsapp_message",
            entityId: id.ToString(),
            details: $"To {normalizedTo} (live={deliveredLive})",
            ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());

        var messages = await _repo.GetWhatsAppMessagesAsync(normalizedTo, 80);
        return Ok(new { id, deliveredLive, to = normalizedTo, messages });
    }

    [HttpGet("messages")]
    public async Task<IActionResult> Messages([FromQuery] string? phone = null)
    {
        var recentPhones = await _repo.GetRecentWhatsAppPhonesAsync(25);
        var targetPhone = !string.IsNullOrWhiteSpace(phone)
            ? GeoHelper.NormalizeIndianPhone(phone.Trim())
            : (recentPhones.Count > 0 ? recentPhones[0].WhatsappNumber : string.Empty);

        var messages = string.IsNullOrEmpty(targetPhone)
            ? new List<WhatsAppMessageRecord>()
            : await _repo.GetWhatsAppMessagesAsync(targetPhone, 80);

        return Ok(new { phone = targetPhone, messages, recentPhones });
    }

    private async Task<(string? From, string? Text, InboundLocation? Location)> ExtractInboundPayloadAsync()
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        InboundLocation? parsedLocation = null;

        foreach (var kv in Request.Query)
        {
            if (!string.IsNullOrWhiteSpace(kv.Value))
                dict[kv.Key] = kv.Value.ToString();
        }

        if (Request.HasFormContentType)
        {
            var form = await Request.ReadFormAsync();
            foreach (var kv in form)
            {
                if (!string.IsNullOrWhiteSpace(kv.Value))
                    dict[kv.Key] = kv.Value.ToString();
            }
        }
        else if (Request.ContentLength is > 0)
        {
            try
            {
                using var doc = await JsonDocument.ParseAsync(Request.Body);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    var root = doc.RootElement;
                    foreach (var prop in root.EnumerateObject())
                    {
                        var val = prop.Value.ValueKind == JsonValueKind.String ? prop.Value.GetString() : prop.Value.ToString();
                        if (!string.IsNullOrWhiteSpace(val))
                            dict[prop.Name] = val;
                    }

                    // Support nested { location: { latitude, longitude, name, address } }
                    if (root.TryGetProperty("location", out var locObj) && locObj.ValueKind == JsonValueKind.Object)
                    {
                        parsedLocation = ParseLocationElement(locObj);
                    }

                    // Support WhatsApp Cloud API nested webhook format
                    if (parsedLocation is null &&
                        root.TryGetProperty("entry", out var entries) &&
                        entries.ValueKind == JsonValueKind.Array &&
                        entries.GetArrayLength() > 0)
                    {
                        var msg = entries[0]
                            .TryGetProperty("changes", out var changes) && changes.ValueKind == JsonValueKind.Array && changes.GetArrayLength() > 0 &&
                            changes[0].TryGetProperty("value", out var value) &&
                            value.TryGetProperty("messages", out var messages) && messages.ValueKind == JsonValueKind.Array && messages.GetArrayLength() > 0
                                ? messages[0]
                                : default;
                        if (msg.ValueKind == JsonValueKind.Object)
                        {
                            if (!dict.ContainsKey("from") && msg.TryGetProperty("from", out var mFrom))
                                dict["from"] = mFrom.GetString() ?? string.Empty;
                            if (!dict.ContainsKey("text") &&
                                msg.TryGetProperty("text", out var mText) &&
                                mText.ValueKind == JsonValueKind.Object &&
                                mText.TryGetProperty("body", out var mBody))
                            {
                                dict["text"] = mBody.GetString() ?? string.Empty;
                            }
                            if (msg.TryGetProperty("location", out var mLoc) && mLoc.ValueKind == JsonValueKind.Object)
                            {
                                parsedLocation = ParseLocationElement(mLoc);
                            }
                        }
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON on webhook
            }
        }

        // Also support flat lat/lng query/form/JSON parameters
        if (parsedLocation is null)
        {
            var latStr = dict.TryGetValue("latitude", out var la) ? la : (dict.TryGetValue("lat", out la) ? la : null);
            var lngStr = dict.TryGetValue("longitude", out var ln) ? ln : (dict.TryGetValue("lng", out ln) ? ln : (dict.TryGetValue("lon", out ln) ? ln : null));
            if (double.TryParse(latStr, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var flatLat) &&
                double.TryParse(lngStr, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var flatLng) &&
                flatLat is >= -90 and <= 90 && flatLng is >= -180 and <= 180)
            {
                dict.TryGetValue("location_name", out var locName);
                dict.TryGetValue("location_address", out var locAddr);
                parsedLocation = new InboundLocation(flatLat, flatLng, locName, locAddr);
            }
        }

        string? rawFrom = null;
        foreach (var k in new[] { "phone", "mobile", "from", "sender" })
        {
            if (dict.TryGetValue(k, out rawFrom) && !string.IsNullOrWhiteSpace(rawFrom))
                break;
            rawFrom = null;
        }

        string? rawText = null;
        foreach (var k in new[] { "text", "message", "msg", "body" })
        {
            if (dict.TryGetValue(k, out rawText) && !string.IsNullOrWhiteSpace(rawText))
                break;
            rawText = null;
        }

        if (string.IsNullOrWhiteSpace(rawFrom) || (string.IsNullOrWhiteSpace(rawText) && parsedLocation is null))
            return (null, null, null);

        var digits = GeoHelper.ExtractDigits(rawFrom);
        if (string.IsNullOrEmpty(digits))
            return (null, null, null);

        var normalizedFrom = digits.Length == 10 ? $"+91{digits}" : $"+{digits}";
        return (normalizedFrom, rawText?.Trim() ?? string.Empty, parsedLocation);
    }

    private static InboundLocation? ParseLocationElement(JsonElement el)
    {
        if (!el.TryGetProperty("latitude", out var latEl) && !el.TryGetProperty("lat", out latEl))
            return null;
        if (!el.TryGetProperty("longitude", out var lngEl) && !el.TryGetProperty("lng", out lngEl))
            return null;

        if (!TryGetDouble(latEl, out var lat) || !TryGetDouble(lngEl, out var lng))
            return null;
        if (lat is < -90 or > 90 || lng is < -180 or > 180)
            return null;

        var name = el.TryGetProperty("name", out var nEl) && nEl.ValueKind == JsonValueKind.String ? nEl.GetString() : null;
        var addr = el.TryGetProperty("address", out var aEl) && aEl.ValueKind == JsonValueKind.String ? aEl.GetString() : null;
        return new InboundLocation(lat, lng, name, addr);
    }

    private static bool TryGetDouble(JsonElement el, out double value)
    {
        if (el.ValueKind == JsonValueKind.Number && el.TryGetDouble(out value))
            return true;
        if (el.ValueKind == JsonValueKind.String &&
            double.TryParse(el.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out value))
            return true;
        value = 0;
        return false;
    }
}
