using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Security;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/agents")]
public sealed class AgentsController : ControllerBase
{
    private const int MaxOtpAttempts = 5;
    private static readonly TimeSpan OtpValidity = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan SessionValidity = TimeSpan.FromDays(7);

    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;

    public AgentsController(IWatersRepository repo, IWhatsAppService whatsApp)
    {
        _repo = repo;
        _whatsApp = whatsApp;
    }

    [HttpPost("auth/request-otp")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> RequestOtp([FromBody] RequestOtpRequest? body)
    {
        var rawPhone = (body?.Phone ?? string.Empty).Trim();
        if (!GeoHelper.TryNormalizeTenDigitPhone(rawPhone, out var normalized))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var withoutCountry = normalized[3..];
        var agent = await _repo.FindActiveAgentByPhoneAsync(normalized, withoutCountry);
        if (agent is null || agent.Active == 0)
            return NotFound(new { error = "Mobile number is not registered as an active Delivery Partner." });

        var existingOtp = await _repo.GetAgentOtpAsync(agent.Phone);
        if (existingOtp?.LockedUntil is { } lockedUntil && lockedUntil > DateTimeOffset.UtcNow)
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                error = "Too many failed OTP attempts. Please try again later.",
            });
        }

        var otp = DemoLogin.IsDemoPhone(agent.Phone) ? DemoLogin.Otp : SecurityHelper.GenerateNumericOtp(6);
        var otpHash = SecurityHelper.HashOtp(agent.Phone, otp);
        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.Add(OtpValidity);

        await _repo.UpsertAgentOtpAsync(agent.Phone, otpHash, expiresAt, now);
        var deliveredLive = false;
        if (!DemoLogin.IsDemoPhone(agent.Phone))
        {
            (_, deliveredLive) = await _whatsApp.SendDeliveryOtpWhatsAppAsync(agent.Phone, otp);
        }

        await _repo.LogAuditAsync(
            actor: agent.Phone,
            action: "otp_requested",
            entityType: "delivery_agent",
            entityId: agent.Id.ToString(),
            details: deliveredLive ? "Delivered via WhatsApp" : "Queued (gateway unavailable)",
            ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());

        return Ok(new
        {
            sent = true,
            deliveredLive,
            phone = agent.Phone,
            agentName = agent.Name,
            expiresInSeconds = (int)OtpValidity.TotalSeconds,
        });
    }

    [HttpPost("auth/verify-otp")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> VerifyOtp([FromBody] VerifyOtpRequest? body)
    {
        var rawPhone = (body?.Phone ?? string.Empty).Trim();
        var otp = (body?.Otp ?? string.Empty).Trim();

        if (!GeoHelper.TryNormalizeTenDigitPhone(rawPhone, out var normalized) || otp.Length != 6 || !otp.All(char.IsDigit))
            return BadRequest(new { error = "Enter a valid 10-digit mobile number and 6-digit OTP." });
        var record = await _repo.GetAgentOtpAsync(normalized);
        if (record is null)
            return Unauthorized(new { error = "Invalid OTP. Please request a new code." });

        var now = DateTimeOffset.UtcNow;
        if (record.LockedUntil is { } lockedUntil && lockedUntil > now)
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                error = "Account temporarily locked due to too many invalid attempts. Please wait 15 minutes.",
            });
        }

        if (record.ExpiresAt < now)
        {
            await _repo.DeleteAgentOtpAsync(normalized);
            return Unauthorized(new { error = "OTP has expired. Please request a new OTP." });
        }

        if (!SecurityHelper.VerifyOtp(normalized, otp, record.OtpHash))
        {
            await _repo.RecordFailedOtpAttemptAsync(normalized, MaxOtpAttempts, now.Add(LockoutDuration));
            await _repo.LogAuditAsync(
                actor: normalized,
                action: "otp_failed",
                entityType: "delivery_agent",
                details: $"Attempt {record.FailedAttempts + 1}/{MaxOtpAttempts}",
                ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());
            return Unauthorized(new { error = "Invalid OTP. Please check the code and try again." });
        }

        var withoutCountry = normalized.StartsWith("+91", StringComparison.Ordinal) ? normalized[3..] : normalized;
        var agent = await _repo.FindActiveAgentByPhoneAsync(normalized, withoutCountry);
        if (agent is null || agent.Active == 0)
            return NotFound(new { error = "Delivery partner not found." });

        var rawToken = SecurityHelper.GenerateSecureToken(32);
        var tokenHash = SecurityHelper.HashSessionToken(rawToken);
        await _repo.CreateAgentSessionAsync(tokenHash, agent.Id, now, now.Add(SessionValidity));
        await _repo.DeleteAgentOtpAsync(normalized);

        await _repo.LogAuditAsync(
            actor: agent.Phone,
            action: "agent_login",
            entityType: "delivery_agent",
            entityId: agent.Id.ToString(),
            ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());

        return Ok(new { token = rawToken, agent });
    }

    [HttpGet("auth/me")]
    public async Task<IActionResult> Me()
    {
        var rawToken = ExtractBearerToken();
        if (string.IsNullOrEmpty(rawToken))
            return Unauthorized(new { error = "Not authenticated" });

        var tokenHash = SecurityHelper.HashSessionToken(rawToken);
        var agent = await _repo.GetAgentBySessionTokenHashAsync(tokenHash);
        if (agent is null)
            return Unauthorized(new { error = "Session expired" });

        return Ok(new { agent });
    }

    [HttpPost("auth/logout")]
    public async Task<IActionResult> Logout()
    {
        var rawToken = ExtractBearerToken();
        if (!string.IsNullOrEmpty(rawToken))
        {
            var tokenHash = SecurityHelper.HashSessionToken(rawToken);
            await _repo.DeleteAgentSessionAsync(tokenHash);
        }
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
