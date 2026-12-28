using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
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
    private readonly NpgsqlDataSource _dataSource;
    private readonly IRealtimeNotifier _realtime;

    public AgentsController(
        IWatersRepository repo,
        IWhatsAppService whatsApp,
        NpgsqlDataSource dataSource,
        IRealtimeNotifier realtime)
    {
        _repo = repo;
        _whatsApp = whatsApp;
        _dataSource = dataSource;
        _realtime = realtime;
    }

    public sealed class PasswordLoginRequest
    {
        public string? Phone { get; set; }
        public string? Password { get; set; }
    }

    public sealed class CreateAgentRequest
    {
        public string? Name { get; set; }
        public string? Phone { get; set; }
        public string? VehicleInfo { get; set; }
        public List<string>? Areas { get; set; }
        public List<string>? Pincodes { get; set; }
        public string? Password { get; set; }
    }

    public sealed class SetAgentPasswordRequest
    {
        public string? Password { get; set; }
    }

    [HttpPost("auth/login-password")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> LoginPassword([FromBody] PasswordLoginRequest? body)
    {
        var rawPhone = (body?.Phone ?? string.Empty).Trim();
        var password = body?.Password ?? string.Empty;

        if (!GeoHelper.TryNormalizeTenDigitPhone(rawPhone, out var normalized) || string.IsNullOrEmpty(password))
            return BadRequest(new { error = "Enter a valid 10-digit mobile number and password." });

        var withoutCountry = normalized[3..];
        var now = DateTimeOffset.UtcNow;

        await using var conn = await _dataSource.OpenConnectionAsync();

        long agentId;
        string agentPhone;
        string? passwordHash;
        int failedAttempts;
        DateTimeOffset? lockedUntil;

        await using (var cmd = new NpgsqlCommand("""
            SELECT id, phone, password_hash, failed_login_attempts, login_locked_until
            FROM delivery_agents
            WHERE active = 1 AND (phone = @norm OR phone = @raw OR RIGHT(REGEXP_REPLACE(phone, '\D', '', 'g'), 10) = @raw)
            LIMIT 1
            """, conn))
        {
            cmd.Parameters.AddWithValue("norm", normalized);
            cmd.Parameters.AddWithValue("raw", withoutCountry);
            await using var reader = await cmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync())
                return Unauthorized(new { error = "Invalid mobile number or password." });

            agentId = reader.GetInt64(0);
            agentPhone = reader.GetString(1);
            passwordHash = reader.IsDBNull(2) ? null : reader.GetString(2);
            failedAttempts = reader.IsDBNull(3) ? 0 : reader.GetInt32(3);
            lockedUntil = reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4);
        }

        if (lockedUntil is { } until && until > now)
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                error = "Account temporarily locked. Try again in 15 minutes or use WhatsApp OTP.",
            });
        }

        if (string.IsNullOrEmpty(passwordHash))
        {
            return BadRequest(new
            {
                error = "Password login is not set for this number yet. Use WhatsApp OTP or ask admin to set a password.",
            });
        }

        if (!SecurityHelper.VerifyPassword(password, passwordHash))
        {
            var nextAttempts = failedAttempts + 1;
            var nextLock = nextAttempts >= MaxOtpAttempts ? now.Add(LockoutDuration) : (DateTimeOffset?)null;
            await using (var failCmd = new NpgsqlCommand("""
                UPDATE delivery_agents
                SET failed_login_attempts = @attempts, login_locked_until = @locked
                WHERE id = @id
                """, conn))
            {
                failCmd.Parameters.AddWithValue("attempts", nextAttempts);
                failCmd.Parameters.AddWithValue("locked", (object?)nextLock ?? DBNull.Value);
                failCmd.Parameters.AddWithValue("id", agentId);
                await failCmd.ExecuteNonQueryAsync();
            }
            await _repo.LogAuditAsync(agentPhone, "agent_password_failed", "delivery_agent", agentId.ToString(), $"Attempt {nextAttempts}/{MaxOtpAttempts}", HttpContext.Connection.RemoteIpAddress?.ToString());
            return Unauthorized(new { error = "Invalid mobile number or password." });
        }

        await using (var resetCmd = new NpgsqlCommand("""
            UPDATE delivery_agents
            SET failed_login_attempts = 0, login_locked_until = NULL
            WHERE id = @id
            """, conn))
        {
            resetCmd.Parameters.AddWithValue("id", agentId);
            await resetCmd.ExecuteNonQueryAsync();
        }

        var agent = await _repo.GetAgentByIdAsync(agentId);
        if (agent is null)
            return NotFound(new { error = "Delivery partner not found." });

        var rawToken = SecurityHelper.GenerateSecureToken(32);
        var tokenHash = SecurityHelper.HashSessionToken(rawToken);
        await _repo.CreateAgentSessionAsync(tokenHash, agent.Id, now, now.Add(SessionValidity));

        await _repo.LogAuditAsync(agent.Phone, "agent_login_password", "delivery_agent", agent.Id.ToString(), null, HttpContext.Connection.RemoteIpAddress?.ToString());
        return Ok(new { token = rawToken, agent });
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

    [HttpGet("manage")]
    public async Task<IActionResult> ManageList()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT a.id, a.name, a.phone, a.areas, a.pincodes, a.vehicle_info, a.active,
                   (a.password_hash IS NOT NULL AND TRIM(a.password_hash) <> '') AS has_password,
                   COALESCE((SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.status IN ('order_made','picked','in_transit','out_for_delivery')), 0) AS pending_active,
                   COALESCE((SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.status = 'delivered'), 0) AS total_delivered
            FROM delivery_agents a
            ORDER BY a.active DESC, a.id DESC
            """, conn);

        var rows = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            var areasJson = reader.GetString(3);
            var pinsJson = reader.GetString(4);
            rows.Add(new
            {
                id = reader.GetInt64(0),
                name = reader.GetString(1),
                phone = reader.GetString(2),
                areas = JsonSerializer.Deserialize<List<string>>(areasJson) ?? new List<string>(),
                pincodes = JsonSerializer.Deserialize<List<string>>(pinsJson) ?? new List<string>(),
                vehicle_info = reader.GetString(5),
                active = reader.GetInt32(6),
                has_password = reader.GetBoolean(7),
                pending_active = Convert.ToInt32(reader.GetInt64(8)),
                total_delivered = Convert.ToInt32(reader.GetInt64(9)),
            });
        }

        return Ok(new { data = rows });
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateAgentRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.Name))
            return BadRequest(new { error = "Partner name is required." });

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.Phone, out var normalizedPhone))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var areas = (body.Areas ?? new List<string>())
            .Select(s => s.Trim()).Where(s => s.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var pins = (body.Pincodes ?? new List<string>())
            .Select(s => s.Trim()).Where(s => s.Length > 0).Distinct(StringComparer.Ordinal).ToList();

        string? passwordHash = null;
        if (!string.IsNullOrWhiteSpace(body.Password))
        {
            if (body.Password.Length < 6)
                return BadRequest(new { error = "Password must be at least 6 characters." });
            passwordHash = SecurityHelper.HashPassword(body.Password);
        }

        var coords = GeoHelper.ResolveCoordinates(areas.FirstOrDefault() ?? string.Empty, pins.FirstOrDefault() ?? string.Empty);
        var vehicle = string.IsNullOrWhiteSpace(body.VehicleInfo) ? "Delivery Van" : body.VehicleInfo.Trim();

        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO delivery_agents (name, phone, areas, pincodes, hub_lat, hub_lng, active, vehicle_info, password_hash)
                VALUES (@name, @phone, @areas, @pins, @lat, @lng, 1, @vehicle, @pwHash)
                RETURNING id
                """, conn);
            cmd.Parameters.AddWithValue("name", body.Name.Trim());
            cmd.Parameters.AddWithValue("phone", normalizedPhone);
            cmd.Parameters.AddWithValue("areas", JsonSerializer.Serialize(areas));
            cmd.Parameters.AddWithValue("pins", JsonSerializer.Serialize(pins));
            cmd.Parameters.AddWithValue("lat", coords.Lat);
            cmd.Parameters.AddWithValue("lng", coords.Lng);
            cmd.Parameters.AddWithValue("vehicle", vehicle);
            cmd.Parameters.AddWithValue("pwHash", (object?)passwordHash ?? DBNull.Value);

            var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
            await _repo.LogAuditAsync("owner", "agent_created", "delivery_agent", id.ToString(), body.Name.Trim(), HttpContext.Connection.RemoteIpAddress?.ToString());
            await _realtime.NotifyDataUpdatedAsync("agents");
            return StatusCode(201, new { id, phone = normalizedPhone, has_password = passwordHash is not null });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict(new { error = "A delivery partner with this mobile number already exists." });
        }
    }

    [HttpPut("{id:long}")]
    public async Task<IActionResult> Update(long id, [FromBody] CreateAgentRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.Name))
            return BadRequest(new { error = "Partner name is required." });

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.Phone, out var normalizedPhone))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var areas = (body.Areas ?? new List<string>())
            .Select(a => a.Trim())
            .Where(a => a.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var pins = (body.Pincodes ?? new List<string>())
            .Select(p => p.Trim())
            .Where(p => p.Length == 6 && p.All(char.IsDigit))
            .Distinct()
            .ToList();
        var vehicle = string.IsNullOrWhiteSpace(body.VehicleInfo) ? "Delivery Van" : body.VehicleInfo.Trim();
        var coords = GeoHelper.ResolveCoordinates(areas.FirstOrDefault() ?? string.Empty, pins.FirstOrDefault() ?? string.Empty);

        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                UPDATE delivery_agents
                SET name = @name,
                    phone = @phone,
                    areas = @areas,
                    pincodes = @pins,
                    hub_lat = @lat,
                    hub_lng = @lng,
                    vehicle_info = @vehicle
                WHERE id = @id
                """, conn);
            cmd.Parameters.AddWithValue("name", body.Name.Trim());
            cmd.Parameters.AddWithValue("phone", normalizedPhone);
            cmd.Parameters.AddWithValue("areas", JsonSerializer.Serialize(areas));
            cmd.Parameters.AddWithValue("pins", JsonSerializer.Serialize(pins));
            cmd.Parameters.AddWithValue("lat", coords.Lat);
            cmd.Parameters.AddWithValue("lng", coords.Lng);
            cmd.Parameters.AddWithValue("vehicle", vehicle);
            cmd.Parameters.AddWithValue("id", id);

            var affected = await cmd.ExecuteNonQueryAsync();
            if (affected == 0)
                return NotFound(new { error = "Delivery partner not found." });

            await _repo.LogAuditAsync("owner", "agent_updated", "delivery_agent", id.ToString(), body.Name.Trim(), HttpContext.Connection.RemoteIpAddress?.ToString());
            await _realtime.NotifyDataUpdatedAsync("agents");
            return Ok(new { id, name = body.Name.Trim(), phone = normalizedPhone, vehicle_info = vehicle });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict(new { error = "Another delivery partner already uses this mobile number." });
        }
    }

    [HttpPatch("{id:long}/toggle")]
    public async Task<IActionResult> ToggleActive(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE delivery_agents
            SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END
            WHERE id = @id
            RETURNING active
            """, conn);
        cmd.Parameters.AddWithValue("id", id);
        var res = await cmd.ExecuteScalarAsync();
        if (res is null)
            return NotFound(new { error = "Delivery partner not found." });

        await _realtime.NotifyDataUpdatedAsync("agents");
        return Ok(new { id, active = Convert.ToInt32(res) });
    }

    [HttpDelete("{id:long}")]
    public async Task<IActionResult> Delete(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM delivery_agents WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        var affected = await cmd.ExecuteNonQueryAsync();
        if (affected == 0)
            return NotFound(new { error = "Delivery partner not found." });

        await _repo.LogAuditAsync("owner", "agent_deleted", "delivery_agent", id.ToString(), null, HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("agents");
        return Ok(new { deleted = true, id });
    }

    [HttpGet("{id:long}/orders")]
    public async Task<IActionResult> Orders(
        long id,
        [FromQuery] string? date = null,
        [FromQuery] bool allDates = false)
    {
        var rawToken = ExtractBearerToken();
        if (string.IsNullOrEmpty(rawToken))
            return Unauthorized(new { error = "Sign in required to view assigned orders." });

        var tokenHash = SecurityHelper.HashSessionToken(rawToken);

        // 1. Check if token belongs to a delivery partner session
        var sessionAgent = await _repo.GetAgentBySessionTokenHashAsync(tokenHash);
        if (sessionAgent is not null)
        {
            if (sessionAgent.Id != id)
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "You can only view orders assigned to your own account." });

            var ownRows = await _repo.GetAgentOrdersAsync(sessionAgent.Id, date, allDates);
            return Ok(new { data = ownRows });
        }

        // 2. Otherwise allow only a valid, unexpired admin session
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT 1
            FROM admin_sessions
            WHERE token_hash = @hash AND expires_at > NOW()
            LIMIT 1
            """, conn);
        cmd.Parameters.AddWithValue("hash", tokenHash);
        var isAdmin = await cmd.ExecuteScalarAsync() is not null;
        if (!isAdmin)
            return Unauthorized(new { error = "Session expired. Please sign in again." });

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
