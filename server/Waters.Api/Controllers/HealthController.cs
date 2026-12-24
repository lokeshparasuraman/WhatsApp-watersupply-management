using Microsoft.AspNetCore.Mvc;
using Npgsql;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/health")]
public sealed class HealthController : ControllerBase
{
    private readonly NpgsqlDataSource _dataSource;

    public HealthController(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource;
    }

    [HttpGet]
    [HttpHead]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var dbHealthy = false;
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync(ct);
            await using var cmd = new NpgsqlCommand("SELECT 1", conn);
            var res = await cmd.ExecuteScalarAsync(ct);
            dbHealthy = res is not null;
        }
        catch
        {
            dbHealthy = false;
        }

        var payload = new
        {
            ok = dbHealthy,
            service = "Waters Platform API",
            database = dbHealthy ? "connected" : "unavailable",
            realtime = "signalr",
            platform = Environment.OSVersion.Platform.ToString().ToLowerInvariant(),
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };

        return dbHealthy ? Ok(payload) : StatusCode(StatusCodes.Status503ServiceUnavailable, payload);
    }
}
