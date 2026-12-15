using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/alerts")]
public sealed class AlertsController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;
    private readonly IRealtimeNotifier _realtime;

    public AlertsController(IWatersRepository repo, IWhatsAppService whatsApp, IRealtimeNotifier realtime)
    {
        _repo = repo;
        _whatsApp = whatsApp;
        _realtime = realtime;
    }

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? status = null)
    {
        var rows = await _repo.GetAlertsAsync(status);
        return Ok(new { data = rows });
    }

    [HttpPost("{id:long}/reply")]
    public async Task<IActionResult> Reply(long id, [FromBody] ReplyAlertRequest? body)
    {
        var replyText = (body?.Reply ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(replyText))
            return BadRequest(new { error = "Reply text is required." });

        var alert = await _repo.GetAlertByIdAsync(id);
        if (alert is null)
            return NotFound(new { error = "Alert not found." });

        var now = DateTimeOffset.UtcNow;
        await _repo.ResolveAlertAsync(id, replyText, now);

        var orderSuffix = !string.IsNullOrWhiteSpace(alert.OrderCode) ? $" ({alert.OrderCode})" : string.Empty;
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = alert.WhatsappNumber,
            Body = $"Waters Support Reply{orderSuffix}:\n{replyText}",
            MessageType = "alert_reply",
            OrderCode = alert.OrderCode,
        });

        await _realtime.NotifyAlertChangedAsync("resolved", id, "resolved");

        return Ok(new { id, status = "resolved", reply = replyText, resolvedAt = now.ToString("O") });
    }
}
