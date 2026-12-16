using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Diagnostics;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Hubs;
using Waters.Api.Security;
using Waters.Api.Services;

LoadLocalEnv();

var builder = WebApplication.CreateBuilder(args);

var portEnv = Environment.GetEnvironmentVariable("PORT");
if (int.TryParse(portEnv, out var port) && port > 0)
{
    builder.WebHost.UseUrls($"http://localhost:{port}");
}
else if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
{
    builder.WebHost.UseUrls("http://localhost:4000");
}

builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

var connectionString = BuildPostgresConnectionString(builder.Configuration);

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton<IWatersRepository, PostgresWatersRepository>();
builder.Services.AddHttpClient("BhashSms", client => client.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddSignalR();
builder.Services.AddSingleton<IRealtimeNotifier, RealtimeNotifier>();
builder.Services.AddSingleton<IWhatsAppService, WhatsAppService>();
builder.Services.AddSingleton<AssignmentService>();
builder.Services.AddSingleton<RouteOptimizerService>();
builder.Services.AddSingleton<ChatbotService>();
builder.Services.AddHostedService<AuthCleanupService>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var allowedOriginsRaw = Environment.GetEnvironmentVariable("ALLOWED_ORIGINS");
var allowedOrigins = !string.IsNullOrWhiteSpace(allowedOriginsRaw)
    ? allowedOriginsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    : new[] { "http://localhost:5000", "http://127.0.0.1:5000", "http://localhost:5173", "http://127.0.0.1:5173" };

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.WithOrigins(allowedOrigins)
              .AllowAnyMethod()
              .AllowAnyHeader()
              .AllowCredentials());
});

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, token) =>
    {
        context.HttpContext.Response.ContentType = "application/json";
        await context.HttpContext.Response.WriteAsync(
            """{"error":"Too many requests. Please slow down and try again shortly."}""",
            token);
    };

    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 240,
                Window = TimeSpan.FromMinutes(1),
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                QueueLimit = 0,
            }));

    options.AddPolicy("auth", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(1),
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                QueueLimit = 0,
            }));
});

var app = builder.Build();

var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Waters.Startup");
await PostgresSchemaInitializer.InitializeAsync(connectionString, logger);
await DemoLogin.EnsureDemoAgentAsync(connectionString, logger);

app.UseExceptionHandler(errApp =>
{
    errApp.Run(async context =>
    {
        var ex = context.Features.Get<IExceptionHandlerFeature>()?.Error;
        var log = context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Waters.Errors");
        if (ex is not null)
            log.LogError(ex, "Unhandled exception on {Method} {Path}", context.Request.Method, context.Request.Path);

        context.Response.StatusCode = StatusCodes.Status500InternalServerError;
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsync("""{"error":"An unexpected server error occurred."}""");
    });
});

app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()";
    headers["X-XSS-Protection"] = "0";
    if (context.Request.IsHttps)
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    await next();
});

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors();
app.UseRateLimiter();

app.MapControllers();
app.MapHub<WatersHub>(WatersHub.HubRoute);

Console.WriteLine($"Waters API (PostgreSQL + SignalR) listening on {string.Join(", ", app.Urls.Count > 0 ? app.Urls : new[] { "http://localhost:4000" })}");
app.Run();

static void LoadLocalEnv()
{
    var cwd = Directory.GetCurrentDirectory();
    var files = new[]
    {
        Path.Combine(cwd, ".env"),
        Path.GetFullPath(Path.Combine(cwd, "..", ".env")),
        Path.GetFullPath(Path.Combine(cwd, "..", "..", ".env")),
    };
    foreach (var file in files.Distinct(StringComparer.OrdinalIgnoreCase).Where(File.Exists))
    {
        foreach (var raw in File.ReadAllLines(file))
        {
            var line = raw.Trim();
            if (line.Length == 0 || line[0] == '#') continue;
            var eq = line.IndexOf('=');
            if (eq <= 0) continue;
            var key = line[..eq].Trim();
            var val = line[(eq + 1)..].Trim().Trim('"', '\'');
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
                Environment.SetEnvironmentVariable(key, val);
        }
    }
}

static string BuildPostgresConnectionString(IConfiguration config)
{
    var raw = (Environment.GetEnvironmentVariable("DATABASE_URL")
               ?? config.GetConnectionString("DefaultConnection")
               ?? "Host=localhost;Port=5432;Database=waters;Username=postgres;Password=postgres").Trim();

    NpgsqlConnectionStringBuilder csb;
    if (raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) ||
        raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        var uri = new Uri(raw);
        var userInfo = uri.UserInfo.Split(':', 2);
        csb = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Database = uri.AbsolutePath.TrimStart('/'),
            Username = userInfo.Length > 0 ? Uri.UnescapeDataString(userInfo[0]) : "postgres",
            Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : string.Empty,
        };
        foreach (var part in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = part.Split('=', 2);
            if (kv.Length != 2) continue;
            var k = Uri.UnescapeDataString(kv[0]).Trim().ToLowerInvariant();
            var v = Uri.UnescapeDataString(kv[1]).Trim();
            if (k == "sslmode" && Enum.TryParse<SslMode>(v, true, out var m)) csb.SslMode = m;
            else if (k == "channel_binding" && Enum.TryParse<ChannelBinding>(v, true, out var cb)) csb.ChannelBinding = cb;
        }
    }
    else
    {
        csb = new NpgsqlConnectionStringBuilder(raw);
    }

    csb.Pooling = true;
    csb.MinPoolSize = 2;
    csb.MaxPoolSize = 50;
    csb.Timeout = 15;
    csb.CommandTimeout = 30;
    csb.IncludeErrorDetail = false;
    csb.ApplicationName = "Waters.Api";

    var isLocal = string.IsNullOrWhiteSpace(csb.Host) ||
                  csb.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
                  csb.Host is "127.0.0.1" or "::1";
    if (!isLocal && csb.SslMode is SslMode.Prefer or SslMode.Disable)
        csb.SslMode = SslMode.Require;

    return csb.ConnectionString;
}
