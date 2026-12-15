using Npgsql;

namespace Waters.Api.Data;

/// <summary>
/// Loads environment variables from server/.env and workspace root .env (without overriding existing OS env vars)
/// and resolves hardened PostgreSQL connection strings.
/// </summary>
public static class EnvLoader
{
    public static void LoadDotEnvFiles()
    {
        var cwd = Directory.GetCurrentDirectory();
        var candidates = new[]
        {
            Path.Combine(cwd, ".env"),
            Path.Combine(cwd, "server", ".env"),
            Path.GetFullPath(Path.Combine(cwd, "..", ".env")),
            Path.GetFullPath(Path.Combine(cwd, "..", "..", ".env")),
        };

        foreach (var file in candidates.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!File.Exists(file))
                continue;

            foreach (var rawLine in File.ReadAllLines(file))
            {
                var line = rawLine.Trim();
                if (string.IsNullOrEmpty(line) || line.StartsWith('#'))
                    continue;

                var idx = line.IndexOf('=');
                if (idx <= 0)
                    continue;

                var key = line[..idx].Trim();
                var value = line[(idx + 1)..].Trim();

                if ((value.StartsWith('"') && value.EndsWith('"') && value.Length >= 2) ||
                    (value.StartsWith('\'') && value.EndsWith('\'') && value.Length >= 2))
                {
                    value = value[1..^1];
                }

                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
                {
                    Environment.SetEnvironmentVariable(key, value);
                }
            }
        }
    }

    public static string ResolveConnectionString(IConfiguration configuration)
    {
        var raw = Environment.GetEnvironmentVariable("DATABASE_URL")
                  ?? configuration.GetConnectionString("DefaultConnection")
                  ?? "Host=localhost;Port=5432;Database=waters;Username=postgres;Password=postgres";

        var normalized = NormalizePostgresConnectionString(raw);
        var builder = new NpgsqlConnectionStringBuilder(normalized)
        {
            Pooling = true,
            MinPoolSize = Math.Max(0, GetIntEnv("DB_MIN_POOL_SIZE", 2)),
            MaxPoolSize = Math.Max(5, GetIntEnv("DB_MAX_POOL_SIZE", 50)),
            Timeout = Math.Max(5, GetIntEnv("DB_CONNECT_TIMEOUT", 15)),
            CommandTimeout = Math.Max(10, GetIntEnv("DB_COMMAND_TIMEOUT", 30)),
            IncludeErrorDetail = false,
            ApplicationName = "Waters.Api",
        };

        var sslEnv = Environment.GetEnvironmentVariable("DATABASE_SSL_MODE")?.Trim();
        if (!string.IsNullOrEmpty(sslEnv) && Enum.TryParse<SslMode>(sslEnv, ignoreCase: true, out var sslMode))
        {
            builder.SslMode = sslMode;
        }
        else if (!IsLoopbackHost(builder.Host))
        {
            // Enforce TLS for remote PostgreSQL hosts by default.
            if (builder.SslMode == SslMode.Prefer || builder.SslMode == SslMode.Disable)
                builder.SslMode = SslMode.Require;
        }

        return builder.ConnectionString;
    }

    public static string NormalizePostgresConnectionString(string raw)
    {
        raw = raw.Trim();
        if (!raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
            !raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            return raw;
        }

        var uri = new Uri(raw);
        var userInfo = uri.UserInfo.Split(':', 2);
        var username = userInfo.Length > 0 ? Uri.UnescapeDataString(userInfo[0]) : "postgres";
        var password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : string.Empty;
        var database = uri.AbsolutePath.TrimStart('/');
        var port = uri.Port > 0 ? uri.Port : 5432;

        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = port,
            Database = database,
            Username = username,
            Password = password,
        };

        var query = uri.Query.TrimStart('?');
        if (!string.IsNullOrEmpty(query))
        {
            foreach (var part in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var kv = part.Split('=', 2);
                if (kv.Length != 2) continue;
                var k = Uri.UnescapeDataString(kv[0]).Trim().ToLowerInvariant();
                var v = Uri.UnescapeDataString(kv[1]).Trim();
                if (k == "sslmode" && Enum.TryParse<SslMode>(v, ignoreCase: true, out var mode))
                    builder.SslMode = mode;
                else if (k == "channel_binding" && Enum.TryParse<ChannelBinding>(v, ignoreCase: true, out var cb))
                    builder.ChannelBinding = cb;
            }
        }

        return builder.ConnectionString;
    }

    private static int GetIntEnv(string name, int fallback) =>
        int.TryParse(Environment.GetEnvironmentVariable(name), out var v) ? v : fallback;

    private static bool IsLoopbackHost(string? host) =>
        string.IsNullOrWhiteSpace(host) ||
        host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
        host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
        host.Equals("::1", StringComparison.OrdinalIgnoreCase);
}
