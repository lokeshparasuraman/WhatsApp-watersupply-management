using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Security;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/admin/auth")]
public sealed class AdminAuthController : ControllerBase
{
    private const int MaxFailedAttempts = 5;
    private static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan SessionValidity = TimeSpan.FromDays(7);

    private readonly NpgsqlDataSource _dataSource;
    private readonly IWatersRepository _repo;

    public AdminAuthController(NpgsqlDataSource dataSource, IWatersRepository repo)
    {
        _dataSource = dataSource;
        _repo = repo;
    }

    public sealed class AdminCredentialsRequest
    {
        public string? Username { get; set; }
        public string? Password { get; set; }
        public string? DisplayName { get; set; }
    }

    [HttpGet("status")]
    public async Task<IActionResult> Status()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT COUNT(*) FROM admin_users", conn);
        var count = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        return Ok(new { configured = count > 0 });
    }

    [HttpPost("setup")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Setup([FromBody] AdminCredentialsRequest? body)
    {
        var username = (body?.Username ?? string.Empty).Trim();
        var password = body?.Password ?? string.Empty;
        var displayName = string.IsNullOrWhiteSpace(body?.DisplayName) ? "Owner" : body.DisplayName.Trim();

        if (username.Length < 3)
            return BadRequest(new { error = "Username must be at least 3 characters." });

        if (password.Length < 8)
            return BadRequest(new { error = "Password must be at least 8 characters." });

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using (var countCmd = new NpgsqlCommand("SELECT COUNT(*) FROM admin_users", conn))
        {
            var count = Convert.ToInt64(await countCmd.ExecuteScalarAsync() ?? 0);
            if (count > 0)
                return Conflict(new { error = "Admin account is already configured. Please sign in." });
        }

        var usernameHash = SecurityHelper.HashUsername(username);
        var usernameEncrypted = SecurityHelper.EncryptField(username);
        var passwordHash = SecurityHelper.HashPassword(password);
        var now = DateTimeOffset.UtcNow;

        long adminId;
        await using (var insertCmd = new NpgsqlCommand("""
            INSERT INTO admin_users (username_hash, username_encrypted, password_hash, display_name, created_at, updated_at)
            VALUES (@uHash, @uEnc, @pHash, @name, @now, @now)
            RETURNING id
            """, conn))
        {
            insertCmd.Parameters.AddWithValue("uHash", usernameHash);
            insertCmd.Parameters.AddWithValue("uEnc", usernameEncrypted);
            insertCmd.Parameters.AddWithValue("pHash", passwordHash);
            insertCmd.Parameters.AddWithValue("name", displayName);
            insertCmd.Parameters.AddWithValue("now", now);
            adminId = Convert.ToInt64(await insertCmd.ExecuteScalarAsync() ?? 0);
        }

        var rawToken = await CreateSessionAsync(conn, adminId, now);
        await _repo.LogAuditAsync("admin", "admin_setup", "admin_user", adminId.ToString(), "Initial admin account created", ClientIp());

        return StatusCode(201, new
        {
            token = rawToken,
            admin = new { id = adminId, username, displayName },
        });
    }

    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login([FromBody] AdminCredentialsRequest? body)
    {
        var username = (body?.Username ?? string.Empty).Trim();
        var password = body?.Password ?? string.Empty;

        if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
            return BadRequest(new { error = "Username and password are required." });

        var usernameHash = SecurityHelper.HashUsername(username);
        var now = DateTimeOffset.UtcNow;

        await using var conn = await _dataSource.OpenConnectionAsync();

        long adminId;
        string usernameEncrypted;
        string storedPasswordHash;
        string displayName;
        int failedAttempts;
        DateTimeOffset? lockedUntil;

        await using (var cmd = new NpgsqlCommand("""
            SELECT id, username_encrypted, password_hash, display_name, failed_attempts, locked_until
            FROM admin_users
            WHERE username_hash = @uHash
            LIMIT 1
            """, conn))
        {
            cmd.Parameters.AddWithValue("uHash", usernameHash);
            await using var reader = await cmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync())
            {
                await _repo.LogAuditAsync("anonymous", "admin_login_failed", "admin_user", null, "Unknown username", ClientIp());
                return Unauthorized(new { error = "Invalid username or password." });
            }

            adminId = reader.GetInt64(0);
            usernameEncrypted = reader.GetString(1);
            storedPasswordHash = reader.GetString(2);
            displayName = reader.GetString(3);
            failedAttempts = reader.GetInt32(4);
            lockedUntil = reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5);
        }

        if (lockedUntil is { } until && until > now)
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                error = "Account temporarily locked due to too many failed attempts. Try again in 15 minutes.",
            });
        }

        if (!SecurityHelper.VerifyPassword(password, storedPasswordHash))
        {
            var nextAttempts = failedAttempts + 1;
            var nextLock = nextAttempts >= MaxFailedAttempts ? now.Add(LockoutDuration) : (DateTimeOffset?)null;

            await using (var failCmd = new NpgsqlCommand("""
                UPDATE admin_users
                SET failed_attempts = @attempts, locked_until = @locked, updated_at = @now
                WHERE id = @id
                """, conn))
            {
                failCmd.Parameters.AddWithValue("attempts", nextAttempts);
                failCmd.Parameters.AddWithValue("locked", (object?)nextLock ?? DBNull.Value);
                failCmd.Parameters.AddWithValue("now", now);
                failCmd.Parameters.AddWithValue("id", adminId);
                await failCmd.ExecuteNonQueryAsync();
            }

            await _repo.LogAuditAsync("admin", "admin_login_failed", "admin_user", adminId.ToString(), $"Attempt {nextAttempts}/{MaxFailedAttempts}", ClientIp());
            return Unauthorized(new { error = "Invalid username or password." });
        }

        // Reset failed attempts & issue hashed session token
        await using (var okCmd = new NpgsqlCommand("""
            UPDATE admin_users
            SET failed_attempts = 0, locked_until = NULL, updated_at = @now
            WHERE id = @id
            """, conn))
        {
            okCmd.Parameters.AddWithValue("now", now);
            okCmd.Parameters.AddWithValue("id", adminId);
            await okCmd.ExecuteNonQueryAsync();
        }

        var rawToken = await CreateSessionAsync(conn, adminId, now);
        var decryptedUsername = SecurityHelper.DecryptField(usernameEncrypted) ?? username;
        await _repo.LogAuditAsync(decryptedUsername, "admin_login", "admin_user", adminId.ToString(), null, ClientIp());

        return Ok(new
        {
            token = rawToken,
            admin = new { id = adminId, username = decryptedUsername, displayName },
        });
    }

    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var rawToken = ExtractBearerToken();
        if (string.IsNullOrEmpty(rawToken))
            return Unauthorized(new { error = "Not authenticated." });

        var tokenHash = SecurityHelper.HashSessionToken(rawToken);
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT a.id, a.username_encrypted, a.display_name
            FROM admin_sessions s
            JOIN admin_users a ON a.id = s.admin_id
            WHERE s.token_hash = @hash AND s.expires_at > NOW()
            LIMIT 1
            """, conn);
        cmd.Parameters.AddWithValue("hash", tokenHash);

        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync())
            return Unauthorized(new { error = "Session expired." });

        var id = reader.GetInt64(0);
        var username = SecurityHelper.DecryptField(reader.GetString(1)) ?? "Admin";
        var displayName = reader.GetString(2);

        return Ok(new { admin = new { id, username, displayName } });
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        var rawToken = ExtractBearerToken();
        if (!string.IsNullOrEmpty(rawToken))
        {
            var tokenHash = SecurityHelper.HashSessionToken(rawToken);
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("DELETE FROM admin_sessions WHERE token_hash = @hash", conn);
            cmd.Parameters.AddWithValue("hash", tokenHash);
            await cmd.ExecuteNonQueryAsync();
        }
        return Ok(new { ok = true });
    }

    private async Task<string> CreateSessionAsync(NpgsqlConnection conn, long adminId, DateTimeOffset now)
    {
        var rawToken = SecurityHelper.GenerateSecureToken(32);
        var tokenHash = SecurityHelper.HashSessionToken(rawToken);

        await using var sessCmd = new NpgsqlCommand("""
            INSERT INTO admin_sessions (token_hash, admin_id, ip_address, created_at, expires_at)
            VALUES (@hash, @adminId, @ip, @now, @expires)
            """, conn);
        sessCmd.Parameters.AddWithValue("hash", tokenHash);
        sessCmd.Parameters.AddWithValue("adminId", adminId);
        sessCmd.Parameters.AddWithValue("ip", (object?)ClientIp() ?? DBNull.Value);
        sessCmd.Parameters.AddWithValue("now", now);
        sessCmd.Parameters.AddWithValue("expires", now.Add(SessionValidity));
        await sessCmd.ExecuteNonQueryAsync();

        return rawToken;
    }

    private string ExtractBearerToken()
    {
        var header = Request.Headers.Authorization.ToString();
        if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return header[7..].Trim();
        return string.Empty;
    }

    private string? ClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();
}
