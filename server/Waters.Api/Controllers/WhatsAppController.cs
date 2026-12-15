using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/whatsapp")]
public sealed class WhatsAppController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly ChatbotService _chatbot;
    private readonly ILogger<WhatsAppController> _logger;

    public WhatsAppController(IWatersRepository repo, ChatbotService chatbot, ILogger<WhatsAppController> logger)
    {
        _repo = repo;
        _chatbot = chatbot;
        _logger = logger;
    }

    [HttpGet("webhook")]
    [HttpPost("webhook")]
    public async Task<IActionResult> Webhook()
    {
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

    [HttpPost("simulate")]
    public async Task<IActionResult> Simulate([FromBody] SimulateWhatsAppRequest? body)
    {
        var from = string.IsNullOrWhiteSpace(body?.From) ? "+919900112233" : body.From.Trim();
        var text = (body?.Text ?? string.Empty).Trim();

        if (string.IsNullOrEmpty(text))
            return BadRequest(new { error = "Message text is required." });

        var result = await _chatbot.HandleIncomingMessageAsync(from, text);
        var messages = await _repo.GetWhatsAppMessagesAsync(from, 60);

        return Ok(new
        {
            reply = result.Reply,
            state = result.State,
            createdOrderCode = result.CreatedOrderCode,
            messages,
        });
    }

    [HttpGet("messages")]
    public async Task<IActionResult> Messages([FromQuery] string? phone = null)
    {
        var targetPhone = string.IsNullOrWhiteSpace(phone) ? "+919900112233" : phone.Trim();
        var messages = await _repo.GetWhatsAppMessagesAsync(targetPhone, 80);
        var recentPhones = await _repo.GetRecentWhatsAppPhonesAsync(15);
        return Ok(new { messages, recentPhones });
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
        var normalizedFrom = digits.Length == 10 ? $"+91{digits}" : $"+{digits}";
        return (normalizedFrom, rawText.Trim());
    }
}
