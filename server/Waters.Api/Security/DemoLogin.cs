using Npgsql;
using Waters.Api.Data;

namespace Waters.Api.Security;

/// <summary>
/// Optional single demo delivery-partner login for testing the OTP flow without a real
/// WhatsApp gateway. Controlled entirely by environment variables and disabled by default.
///   DEMO_LOGIN_ENABLED=true
///   DEMO_AGENT_PHONE=9999999999
///   DEMO_AGENT_OTP=123456
///   DEMO_AGENT_NAME=Karthik Nair
/// </summary>
public static class DemoLogin
{
    public static bool Enabled =>
        string.Equals(Environment.GetEnvironmentVariable("DEMO_LOGIN_ENABLED")?.Trim(), "true", StringComparison.OrdinalIgnoreCase);

    public static string Phone =>
        GeoHelper.NormalizeIndianPhone(Environment.GetEnvironmentVariable("DEMO_AGENT_PHONE")?.Trim() is { Length: > 0 } p ? p : "9999999999");

    public static string Otp
    {
        get
        {
            var raw = Environment.GetEnvironmentVariable("DEMO_AGENT_OTP")?.Trim();
            return raw is { Length: 6 } && raw.All(char.IsDigit) ? raw : "123456";
        }
    }

    public static string Name =>
        Environment.GetEnvironmentVariable("DEMO_AGENT_NAME")?.Trim() is { Length: > 0 } n ? n : "Karthik Nair";

    public static bool IsDemoPhone(string normalizedPhone) =>
        Enabled && string.Equals(normalizedPhone, Phone, StringComparison.Ordinal);

    /// <summary>Creates (or re-activates) the demo delivery agent when demo login is enabled.</summary>
    public static async Task EnsureDemoAgentAsync(string connectionString, ILogger logger, CancellationToken ct = default)
    {
        if (!Enabled)
            return;

        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO delivery_agents (name, phone, areas, pincodes, hub_lat, hub_lng, active, vehicle_info)
            VALUES (@name, @phone, '["Indiranagar","Koramangala","HSR Layout"]', '["560038","560034","560102"]',
                    12.9784, 77.6408, 1, 'Tata Ace · KA-01-MJ-4821')
            ON CONFLICT (phone) DO UPDATE SET
                active = 1,
                name = EXCLUDED.name,
                vehicle_info = CASE WHEN delivery_agents.vehicle_info = 'Demo Vehicle' THEN EXCLUDED.vehicle_info ELSE delivery_agents.vehicle_info END
            """, conn);
        cmd.Parameters.AddWithValue("name", Name);
        cmd.Parameters.AddWithValue("phone", Phone);
        await cmd.ExecuteNonQueryAsync(ct);

        logger.LogWarning("Demo delivery login ENABLED for {Phone}. Disable DEMO_LOGIN_ENABLED in production.", Phone);
    }
}
