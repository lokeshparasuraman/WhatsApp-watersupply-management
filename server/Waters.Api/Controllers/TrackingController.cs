using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Security;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
public sealed class TrackingController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly NpgsqlDataSource _dataSource;
    private readonly IRealtimeNotifier _realtime;

    public TrackingController(
        IWatersRepository repo,
        NpgsqlDataSource dataSource,
        IRealtimeNotifier realtime)
    {
        _repo = repo;
        _dataSource = dataSource;
        _realtime = realtime;
    }

    public sealed class PartnerLocationUpdateRequest
    {
        [JsonPropertyName("lat")] public double Lat { get; set; }
        [JsonPropertyName("lng")] public double Lng { get; set; }
        [JsonPropertyName("speedKmh")] public double? SpeedKmh { get; set; }
        [JsonPropertyName("heading")] public double? Heading { get; set; }
    }

    public sealed class VehicleGpsUpdateRequest
    {
        [JsonPropertyName("deviceId")] public string? DeviceId { get; set; }
        [JsonPropertyName("device_id")] public string? DeviceIdSnake { get; set; }
        [JsonPropertyName("imei")] public string? Imei { get; set; }
        [JsonPropertyName("lat")] public double? Lat { get; set; }
        [JsonPropertyName("latitude")] public double? Latitude { get; set; }
        [JsonPropertyName("lng")] public double? Lng { get; set; }
        [JsonPropertyName("lon")] public double? Lon { get; set; }
        [JsonPropertyName("longitude")] public double? Longitude { get; set; }
        [JsonPropertyName("speedKmh")] public double? SpeedKmh { get; set; }
        [JsonPropertyName("speed")] public double? Speed { get; set; }
        [JsonPropertyName("heading")] public double? Heading { get; set; }
    }

    /// <summary>
    /// Updates live location from the authenticated Delivery Partner's mobile phone GPS.
    /// </summary>
    [HttpPost("api/agents/me/location")]
    public async Task<IActionResult> UpdateMyLocation([FromBody] PartnerLocationUpdateRequest? body)
    {
        if (body is null || body.Lat is < -90 or > 90 || body.Lng is < -180 or > 180)
            return BadRequest(new { error = "Valid latitude and longitude coordinates are required." });

        var rawToken = ExtractBearerToken();
        if (string.IsNullOrEmpty(rawToken))
            return Unauthorized(new { error = "Sign in required to share live GPS." });

        var tokenHash = SecurityHelper.HashSessionToken(rawToken);
        var agent = await _repo.GetAgentBySessionTokenHashAsync(tokenHash);
        if (agent is null)
            return Unauthorized(new { error = "Session expired." });

        var speed = body.SpeedKmh is >= 0 and <= 200 ? body.SpeedKmh : null;
        var heading = body.Heading is >= 0 and <= 360 ? body.Heading : null;
        var now = DateTimeOffset.UtcNow;

        var activeOrderCodes = await SaveAndFetchActiveOrdersAsync(
            agent.Id,
            body.Lat,
            body.Lng,
            "partner_gps",
            speed,
            heading,
            now);

        await _realtime.NotifyLocationUpdatedAsync(
            agent.Id,
            agent.Name,
            agent.VehicleInfo,
            body.Lat,
            body.Lng,
            "partner_gps",
            speed,
            heading,
            now.ToString("O"),
            activeOrderCodes);

        return Ok(new
        {
            ok = true,
            agentId = agent.Id,
            source = "partner_gps",
            lat = body.Lat,
            lng = body.Lng,
            updatedAt = now.ToString("O"),
            activeOrdersNotified = activeOrderCodes.Count,
        });
    }

    /// <summary>
    /// Updates live location from a Vehicle GPS hardware tracker / telematics device.
    /// Optional security: set VEHICLE_GPS_SECRET in env and pass X-GPS-Secret header or ?secret=.
    /// </summary>
    [HttpPost("api/tracking/vehicle")]
    public async Task<IActionResult> UpdateVehicleGps([FromBody] VehicleGpsUpdateRequest? body)
    {
        var configuredSecret = Environment.GetEnvironmentVariable("VEHICLE_GPS_SECRET")?.Trim();
        if (!string.IsNullOrEmpty(configuredSecret))
        {
            var provided = Request.Headers["X-GPS-Secret"].ToString();
            if (string.IsNullOrEmpty(provided))
                provided = Request.Query["secret"].ToString();
            if (string.IsNullOrEmpty(provided) || !SecurityHelper.FixedTimeEquals(provided, configuredSecret))
                return Unauthorized(new { error = "Invalid vehicle GPS secret." });
        }

        var deviceId = (body?.DeviceId ?? body?.DeviceIdSnake ?? body?.Imei ?? string.Empty).Trim();
        var lat = body?.Lat ?? body?.Latitude;
        var lng = body?.Lng ?? body?.Longitude ?? body?.Lon;

        if (string.IsNullOrEmpty(deviceId))
            return BadRequest(new { error = "deviceId (or imei) is required." });

        if (!lat.HasValue || !lng.HasValue || lat.Value is < -90 or > 90 || lng.Value is < -180 or > 180)
            return BadRequest(new { error = "Valid lat/lng coordinates are required." });

        await using var conn = await _dataSource.OpenConnectionAsync();
        long agentId;
        string agentName;
        string vehicleInfo;

        await using (var cmd = new NpgsqlCommand("""
            SELECT id, name, vehicle_info
            FROM delivery_agents
            WHERE active = 1 AND LOWER(TRIM(vehicle_gps_device_id)) = LOWER(TRIM(@dev))
            LIMIT 1
            """, conn))
        {
            cmd.Parameters.AddWithValue("dev", deviceId);
            await using var reader = await cmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync())
                return NotFound(new { error = $"No active delivery partner linked to GPS device '{deviceId}'." });

            agentId = reader.GetInt64(0);
            agentName = reader.GetString(1);
            vehicleInfo = reader.IsDBNull(2) ? "Delivery Vehicle" : reader.GetString(2);
        }

        var speedRaw = body?.SpeedKmh ?? body?.Speed;
        var speed = speedRaw is >= 0 and <= 200 ? speedRaw : null;
        var heading = body?.Heading is >= 0 and <= 360 ? body.Heading : null;
        var now = DateTimeOffset.UtcNow;

        var activeOrderCodes = await SaveAndFetchActiveOrdersAsync(
            agentId,
            lat.Value,
            lng.Value,
            "vehicle_gps",
            speed,
            heading,
            now);

        await _realtime.NotifyLocationUpdatedAsync(
            agentId,
            agentName,
            vehicleInfo,
            lat.Value,
            lng.Value,
            "vehicle_gps",
            speed,
            heading,
            now.ToString("O"),
            activeOrderCodes);

        return Ok(new
        {
            ok = true,
            agentId,
            deviceId,
            source = "vehicle_gps",
            lat = lat.Value,
            lng = lng.Value,
            updatedAt = now.ToString("O"),
            activeOrdersNotified = activeOrderCodes.Count,
        });
    }

    /// <summary>
    /// Returns live fleet GPS positions for all active delivery partners & vehicles.
    /// </summary>
    [HttpGet("api/tracking/live")]
    public async Task<IActionResult> LiveFleet()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT a.id, a.name, a.phone, a.vehicle_info, a.vehicle_gps_device_id,
                   a.current_lat, a.current_lng, a.location_source,
                   a.location_speed_kmh, a.location_heading, a.location_updated_at,
                   COALESCE((SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.status IN ('picked','in_transit','out_for_delivery')), 0) AS active_deliveries
            FROM delivery_agents a
            WHERE a.active = 1
            ORDER BY a.location_updated_at DESC NULLS LAST, a.name ASC
            """, conn);

        var rows = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            var hasLocation = !reader.IsDBNull(5) && !reader.IsDBNull(6);
            rows.Add(new
            {
                id = reader.GetInt64(0),
                name = reader.GetString(1),
                phone = reader.GetString(2),
                vehicle_info = reader.IsDBNull(3) ? "Delivery Van" : reader.GetString(3),
                vehicle_gps_device_id = reader.IsDBNull(4) ? null : reader.GetString(4),
                lat = hasLocation ? reader.GetDouble(5) : (double?)null,
                lng = hasLocation ? reader.GetDouble(6) : (double?)null,
                source = reader.IsDBNull(7) ? null : reader.GetString(7),
                speed_kmh = reader.IsDBNull(8) ? (double?)null : reader.GetDouble(8),
                heading = reader.IsDBNull(9) ? (double?)null : reader.GetDouble(9),
                updated_at = reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10).ToString("O"),
                active_deliveries = Convert.ToInt32(reader.GetInt64(11)),
            });
        }

        return Ok(new { data = rows });
    }

    private async Task<List<string>> SaveAndFetchActiveOrdersAsync(
        long agentId,
        double lat,
        double lng,
        string source,
        double? speedKmh,
        double? heading,
        DateTimeOffset now)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using (var updateCmd = new NpgsqlCommand("""
            UPDATE delivery_agents
            SET current_lat = @lat,
                current_lng = @lng,
                location_source = @source,
                location_speed_kmh = @speed,
                location_heading = @heading,
                location_updated_at = @now
            WHERE id = @id
            """, conn))
        {
            updateCmd.Parameters.AddWithValue("lat", lat);
            updateCmd.Parameters.AddWithValue("lng", lng);
            updateCmd.Parameters.AddWithValue("source", source);
            updateCmd.Parameters.AddWithValue("speed", (object?)speedKmh ?? DBNull.Value);
            updateCmd.Parameters.AddWithValue("heading", (object?)heading ?? DBNull.Value);
            updateCmd.Parameters.AddWithValue("now", now);
            updateCmd.Parameters.AddWithValue("id", agentId);
            await updateCmd.ExecuteNonQueryAsync();
        }

        var orderCodes = new List<string>();
        await using (var ordCmd = new NpgsqlCommand("""
            SELECT order_code
            FROM orders
            WHERE assigned_agent_id = @id
              AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
            """, conn))
        {
            ordCmd.Parameters.AddWithValue("id", agentId);
            await using var reader = await ordCmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
                orderCodes.Add(reader.GetString(0));
        }

        return orderCodes;
    }

    private string ExtractBearerToken()
    {
        var header = Request.Headers.Authorization.ToString();
        if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return header[7..].Trim();
        return string.Empty;
    }
}
