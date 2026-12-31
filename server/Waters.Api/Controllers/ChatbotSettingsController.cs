using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/chatbot/settings")]
public sealed class ChatbotSettingsController : ControllerBase
{
    private readonly ChatbotSettingsService _settings;
    private readonly IWatersRepository _repo;
    private readonly IRealtimeNotifier _realtime;

    public ChatbotSettingsController(
        ChatbotSettingsService settings,
        IWatersRepository repo,
        IRealtimeNotifier realtime)
    {
        _settings = settings;
        _repo = repo;
        _realtime = realtime;
    }

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var cfg = await _settings.GetAsync();
        return Ok(new
        {
            data = cfg,
            previewMainMenu = ChatbotSettingsService.BuildMainMenu(cfg),
        });
    }

    [HttpPut]
    public async Task<IActionResult> Update([FromBody] ChatbotConfig? body)
    {
        if (body is null)
            return BadRequest(new { error = "Chatbot configuration payload is required." });

        var saved = await _settings.SaveAsync(body);
        await _repo.LogAuditAsync(
            actor: "owner",
            action: "chatbot_settings_updated",
            entityType: "chatbot_settings",
            entityId: "1",
            details: $"Updated menus ({saved.MainMenuOptions.Count} options, {saved.CanSizes.Count} pack sizes, {saved.TimeSlots.Count} slots)",
            ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("chatbot");

        return Ok(new
        {
            data = saved,
            previewMainMenu = ChatbotSettingsService.BuildMainMenu(saved),
        });
    }

    [HttpPost("reset")]
    public async Task<IActionResult> Reset()
    {
        var saved = await _settings.ResetAsync();
        await _repo.LogAuditAsync(
            actor: "owner",
            action: "chatbot_settings_reset",
            entityType: "chatbot_settings",
            entityId: "1",
            details: "Reset chatbot menus and prompts to defaults",
            ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("chatbot");

        return Ok(new
        {
            data = saved,
            previewMainMenu = ChatbotSettingsService.BuildMainMenu(saved),
        });
    }
}
