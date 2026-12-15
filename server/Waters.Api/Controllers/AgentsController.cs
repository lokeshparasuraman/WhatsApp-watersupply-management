using System.Security.Cryptography;
using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/agents")]
public sealed class AgentsController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;

    public AgentsController(IWatersRepository repo, IWhatsAppService whatsApp)
    {
        _repo = repo;
        _whatsApp = whatsApp;
    }

    [HttpPost("auth/request-otp")]
    public async Task<IActionResult> RequestOtp([FromBody] RequestOtpRequest? body)
    {
        var rawPhone = (body?.Phone ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(rawPhone))
            return BadRequest(new { error = "Please enter your registered mobile number." });

        var normalized = GeoHelper.NormalizeIndianPhone(rawPhone);
        var withoutCountry = normalized.StartsWith("+91", StringComparison.Ordinal) ? normalized[3..] : normalized;
        var agent = await _repo.FindActiveAgentByPhoneAsync(normalized, withoutCountry);
        if (agent is null || agent.Active == 0)
            return NotFound(new { error = "Mobile number is not registered as an active Delivery Partner." });

        var otp = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.AddMinutes(5);

        await _repo.UpsertAgentOtpAsync(agent.Phone, otp, expiresAt, now);
        var (_, deliveredLive) = await _whatsApp.SendDeliveryOtpWhatsAppAsync(agent.Phone, otp);

        return Ok(new
        {
            sent = true,
            phone = agent.Phone,
            agentName = agent.Name,
            expiresInSeconds = 300,
            devOtp = deliveredLive ? null : otp,
        });
    }

    [HttpPost("auth/verify-otp")]
    public async Task<IActionResult> VerifyOtp([FromBody] VerifyOtpRequest? body)
    {
        var rawPhone = (body?.Phone ?? string.Empty).Trim();
        var otp = (body?.Otp ?? string.Empty).Trim();

        if (string.IsNullOrEmpty(rawPhone) || otp.Length != 6)
            return BadRequest(new { error = "Enter your phone number and 6-digit OTP." });

        var normalized = GeoHelper.NormalizeIndianPhone(rawPhone);
        var record = await _repo.GetAgentOtpAsync(normalized);
        if (record is null || record.OtpCode != otp)
            return Unauthorized(new { error = "Invalid OTP. Please check the code and try again." });

        if (record.ExpiresAt < DateTimeOffset.UtcNow)
            return Unauthorized(new { error = "OTP has expired. Please request a new OTP." });

        var withoutCountry = normalized.StartsWith("+91", StringComparison.Ordinal) ? normalized[3..] : normalized;
        var agent = await _repo.FindActiveAgentByPhoneAsync(normalized, withoutCountry);
        if (agent is null)
            return NotFound(new { error = "Delivery partner not found." });

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        await _repo.CreateAgentSessionAsync(token, agent.Id, DateTimeOffset.UtcNow);
        await _repo.DeleteAgentOtpAsync(normalized);

        return Ok(new { token, agent });
    }

    [HttpGet("auth/me")]
    public async Task<IActionResult> Me()
    {
        var token = ExtractBearerToken();
        if (string.IsNullOrEmpty(token))
            return Unauthorized(new { error = "Not authenticated" });

        var agent = await _repo.GetAgentBySessionTokenAsync(token);
        if (agent is null)
            return Unauthorized(new { error = "Session expired" });

        return Ok(new { agent });
    }

    [HttpPost("auth/logout")]
    public async Task<IActionResult> Logout()
    {
        var token = ExtractBearerToken();
        if (!string.IsNullOrEmpty(token))
            await _repo.DeleteAgentSessionAsync(token);
        return Ok(new { ok = true });
    }

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? date = null)
    {
        var targetDate = string.IsNullOrWhiteSpace(date)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : date;
        var rows = await _repo.GetAgentsWithStatsAsync(targetDate);
        return Ok(new { data = rows });
    }

    [HttpGet("{id:long}/orders")]
    public async Task<IActionResult> Orders(
        long id,
        [FromQuery] string? date = null,
        [FromQuery] bool allDates = false)
    {
        var rows = await _repo.GetAgentOrdersAsync(id, date, allDates);
        return Ok(new { data = rows });
    }

    private string ExtractBearerToken()
    {
        var header = Request.Headers.Authorization.ToString();
        if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return header[7..].Trim();
        return string.Empty;
    }
}
