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
            var (from, text) = await ExtractInboundPayloadAsync();
            if (!string.IsNullOrEmpty(from) && !string.IsNullOrEmpty(text))
            {
                await _chatbot.HandleIncomingMessageAsync(from, text);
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

    private async Task<(string? From, string? Text)> ExtractInboundPayloadAsync()
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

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
                    foreach (var prop in doc.RootElement.EnumerateObject())
                    {
                        var val = prop.Value.ToString();
                        if (!string.IsNullOrWhiteSpace(val))
                            dict[prop.Name] = val;
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON on webhook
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

        if (string.IsNullOrWhiteSpace(rawFrom) || string.IsNullOrWhiteSpace(rawText))
            return (null, null);

        var digits = GeoHelper.ExtractDigits(rawFrom);
        if (string.IsNullOrEmpty(digits))
            return (null, null);

        var normalizedFrom = digits.Length == 10 ? $"+91{digits}" : $"+{digits}";
        return (normalizedFrom, rawText.Trim());
    }
}
