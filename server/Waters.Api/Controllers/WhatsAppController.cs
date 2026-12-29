using System.Security.Cryptography;
using System.Text;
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

    [HttpGet("status")]
    public IActionResult Status()
    {
        var wamUrl = Environment.GetEnvironmentVariable("WAM_GATEWAY_URL")?.Trim();
        var wamKey = Environment.GetEnvironmentVariable("WAM_GATEWAY_API_KEY")?.Trim();
        var webhookSecret = Environment.GetEnvironmentVariable("WAM_WEBHOOK_SECRET")?.Trim();
        var wamConfigured = !string.IsNullOrWhiteSpace(wamUrl) && !string.IsNullOrWhiteSpace(wamKey);

        return Ok(new
        {
            provider = wamConfigured ? "wamithra" : "webhook_only",
            wamithraConfigured = wamConfigured,
            webhookSecretSet = !string.IsNullOrWhiteSpace(webhookSecret),
            hmacEnabled = string.Equals(Environment.GetEnvironmentVariable("WAM_GATEWAY_HMAC")?.Trim(), "true", StringComparison.OrdinalIgnoreCase),
            webhookPath = "/api/whatsapp/webhook",
        });
    }

    [HttpGet("webhook")]
    [HttpPost("webhook")]
    public async Task<IActionResult> Webhook()
    {
        var configuredSecret = Environment.GetEnvironmentVariable("WAM_WEBHOOK_SECRET")?.Trim();

        // Support WhatsApp Cloud API GET verification challenge
        if (HttpMethods.IsGet(Request.Method) &&
            string.Equals(Request.Query["hub.mode"], "subscribe", StringComparison.OrdinalIgnoreCase))
        {
            var verifyToken = Request.Query["hub.verify_token"].ToString();
            var challenge = Request.Query["hub.challenge"].ToString();
            if (!string.IsNullOrEmpty(configuredSecret) &&
                !SecurityHelper.FixedTimeEquals(verifyToken, configuredSecret))
            {
                return Unauthorized(new { error = "Invalid verify token." });
            }
            return Content(challenge, "text/plain");
        }

        // Read raw body once for optional HMAC signature check + JSON parsing
        string? rawBody = null;
        if (!HttpMethods.IsGet(Request.Method) && !Request.HasFormContentType)
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8, detectEncodingFromByteOrderMarks: false, leaveOpen: true);
            rawBody = await reader.ReadToEndAsync();
        }

        if (!string.IsNullOrEmpty(configuredSecret) && !IsAuthorizedWebhookRequest(configuredSecret, rawBody))
        {
            _logger.LogWarning("Rejected unauthorized WhatsApp webhook request from {Ip}", HttpContext.Connection.RemoteIpAddress);
            return Unauthorized(new { error = "Invalid webhook secret or signature." });
        }

        try
        {
            var (from, text, location) = await ExtractInboundPayloadAsync(rawBody);
            if (!string.IsNullOrEmpty(from) && (!string.IsNullOrEmpty(text) || location is not null))
            {
                var result = await _chatbot.HandleIncomingMessageAsync(from, text ?? string.Empty, location);
                return Ok(new
                {
                    ok = true,
                    reply = result.Reply,
                    state = result.State,
                    createdOrderCode = result.CreatedOrderCode,
                });
            }
            return Ok(new { ok = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[WhatsApp Webhook Error]");
            return StatusCode(500, new { error = "Webhook processing failed" });
        }
    }

    private bool IsAuthorizedWebhookRequest(string configuredSecret, string? rawBody)
    {
        // 1. Plain shared secret header or query param
        var provided = Request.Headers["X-Webhook-Secret"].ToString();
        if (string.IsNullOrEmpty(provided))
            provided = Request.Query["secret"].ToString();
        if (!string.IsNullOrEmpty(provided) && SecurityHelper.FixedTimeEquals(provided, configuredSecret))
            return true;

        // 2. Wamithra Outbound Webhook HMAC-SHA256 signature (X-Wamithra-Signature)
        var sigHeader = Request.Headers["X-Wamithra-Signature"].ToString().Trim();
        if (string.IsNullOrEmpty(sigHeader))
            sigHeader = Request.Headers["X-Wam-Bot-Signature"].ToString().Trim();

        if (!string.IsNullOrEmpty(sigHeader) && rawBody is not null)
        {
            var cleanSig = sigHeader.StartsWith("sha256=", StringComparison.OrdinalIgnoreCase)
                ? sigHeader[7..].Trim()
                : sigHeader;

            using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(configuredSecret));
            var expectedRaw = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(rawBody))).ToLowerInvariant();
            if (SecurityHelper.FixedTimeEquals(cleanSig.ToLowerInvariant(), expectedRaw))
                return true;

            var ts = Request.Headers["X-Wam-Timestamp"].ToString().Trim();
            if (!string.IsNullOrEmpty(ts))
            {
                var expectedTs = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{ts}.{rawBody}"))).ToLowerInvariant();
                if (SecurityHelper.FixedTimeEquals(cleanSig.ToLowerInvariant(), expectedTs))
                    return true;
            }
        }

        return false;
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

    private async Task<(string? From, string? Text, InboundLocation? Location)> ExtractInboundPayloadAsync(string? rawBody = null)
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
        else if (!string.IsNullOrWhiteSpace(rawBody))
        {
            try
            {
                using var doc = JsonDocument.Parse(rawBody);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    var root = doc.RootElement;
                    CopyJsonFields(root, dict);

                    // Unwrap nested Outbound Webhook objects (Wamithra sends event + data/payload)
                    foreach (var wrapper in new[] { "data", "payload", "message" })
                    {
                        if (root.TryGetProperty(wrapper, out var inner) && inner.ValueKind == JsonValueKind.Object)
                        {
                            CopyJsonFields(inner, dict);
                            if (parsedLocation is null && inner.TryGetProperty("location", out var innerLoc) && innerLoc.ValueKind == JsonValueKind.Object)
                                parsedLocation = ParseLocationElement(innerLoc);
                        }
                    }

                    // Support nested { location: { latitude, longitude, name, address } }
                    if (parsedLocation is null && root.TryGetProperty("location", out var locObj) && locObj.ValueKind == JsonValueKind.Object)
                    {
                        parsedLocation = ParseLocationElement(locObj);
                    }

                    // Ignore non-inbound event types if explicitly provided (e.g. message.sent, review.submitted)
                    if (dict.TryGetValue("event", out var evt) &&
                        !string.IsNullOrWhiteSpace(evt) &&
                        !evt.Contains("received", StringComparison.OrdinalIgnoreCase) &&
                        !evt.Contains("inbound", StringComparison.OrdinalIgnoreCase) &&
                        !evt.Contains("message", StringComparison.OrdinalIgnoreCase))
                    {
                        return (null, null, null);
                    }
                    if (dict.TryGetValue("event", out var evt2) &&
                        string.Equals(evt2, "message.sent", StringComparison.OrdinalIgnoreCase))
                    {
                        return (null, null, null);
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
        foreach (var k in new[] { "phone", "mobile", "from", "sender", "sender_phone", "from_phone", "contact_phone", "whatsapp_number", "wa_id" })
        {
            if (dict.TryGetValue(k, out rawFrom) && !string.IsNullOrWhiteSpace(rawFrom))
                break;
            rawFrom = null;
        }

        string? rawText = null;
        foreach (var k in new[] { "text", "message", "msg", "body", "content" })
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

    private static void CopyJsonFields(JsonElement obj, Dictionary<string, string> dict)
    {
        foreach (var prop in obj.EnumerateObject())
        {
            var val = prop.Value.ValueKind == JsonValueKind.String ? prop.Value.GetString() : prop.Value.ToString();
            if (!string.IsNullOrWhiteSpace(val) && !dict.ContainsKey(prop.Name))
                dict[prop.Name] = val;
        }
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
