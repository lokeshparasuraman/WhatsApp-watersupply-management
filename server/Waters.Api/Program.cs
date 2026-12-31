using System.IO.Compression;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.FileProviders;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Hubs;
using Waters.Api.Security;
using Waters.Api.Services;

LoadLocalEnv();

var builder = WebApplication.CreateBuilder(args);

// Linux & container friendly host/port binding (defaults to 0.0.0.0:4000 so Docker, systemd & Nginx reach Kestrel)
var hostEnv = Environment.GetEnvironmentVariable("HOST");
var bindHost = string.IsNullOrWhiteSpace(hostEnv) ? "0.0.0.0" : hostEnv.Trim();
var portEnv = Environment.GetEnvironmentVariable("PORT");
if (int.TryParse(portEnv, out var port) && port > 0)
{
    builder.WebHost.UseUrls($"http://{bindHost}:{port}");
}
else if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
{
    builder.WebHost.UseUrls($"http://{bindHost}:4000");
}

// Graceful SIGTERM shutdown & production Kestrel limits for Linux servers
builder.Host.ConfigureHostOptions(options =>
{
    options.ShutdownTimeout = TimeSpan.FromSeconds(15);
});

builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 10 * 1024 * 1024;
    options.Limits.KeepAliveTimeout = TimeSpan.FromSeconds(120);
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(30);
});

// Trust X-Forwarded-For / X-Forwarded-Proto behind Linux Nginx / Caddy / Cloudflare / Docker reverse proxies
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
    options.ForwardLimit = 2;
    var trustProxy = Environment.GetEnvironmentVariable("TRUST_PROXY_HEADERS");
    if (!string.Equals(trustProxy, "false", StringComparison.OrdinalIgnoreCase))
    {
        options.KnownNetworks.Clear();
        options.KnownProxies.Clear();
    }
});

// Brotli + Gzip compression for fast SPA & JSON delivery over Linux networks
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(new[]
    {
        "application/json",
        "application/javascript",
        "text/css",
        "image/svg+xml",
    });
});
builder.Services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);
builder.Services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);

var connectionString = BuildPostgresConnectionString(builder.Configuration);

builder.Services.AddMemoryCache();
builder.Services.AddSingleton<IBackgroundTaskQueue, BackgroundTaskQueue>();
builder.Services.AddHostedService<BackgroundTaskWorker>();
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton<IWatersRepository, PostgresWatersRepository>();
builder.Services.AddHttpClient("WhatsAppGateway", client => client.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddSignalR(options =>
{
    options.KeepAliveInterval = TimeSpan.FromSeconds(10);
    options.ClientTimeoutInterval = TimeSpan.FromSeconds(30);
    options.StreamBufferCapacity = 32;
    options.MaximumReceiveMessageSize = 64 * 1024;
});
builder.Services.AddSingleton<IRealtimeNotifier, RealtimeNotifier>();
builder.Services.AddSingleton<IWhatsAppService, WhatsAppService>();
builder.Services.AddSingleton<AssignmentService>();
builder.Services.AddSingleton<RouteOptimizerService>();
builder.Services.AddSingleton<ChatbotSettingsService>();
builder.Services.AddSingleton<ChatbotService>();
builder.Services.AddHostedService<AuthCleanupService>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var allowedOriginsRaw = Environment.GetEnvironmentVariable("ALLOWED_ORIGINS");
var allowedOrigins = !string.IsNullOrWhiteSpace(allowedOriginsRaw)
    ? allowedOriginsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    : new[] { "http://localhost:5000", "http://127.0.0.1:5000", "http://localhost:4000", "http://127.0.0.1:4000", "http://localhost:5173", "http://127.0.0.1:5173" };

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        if (allowedOrigins.Contains("*", StringComparer.Ordinal))
        {
            policy.SetIsOriginAllowed(_ => true)
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
        else
        {
            policy.WithOrigins(allowedOrigins)
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
    });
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
                PermitLimit = 300,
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

app.UseForwardedHeaders();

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

    var isApi = context.Request.Path.StartsWithSegments("/api");
    if (isApi)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        context.Response.OnStarting(() =>
        {
            sw.Stop();
            var ms = sw.Elapsed.TotalMilliseconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture);
            context.Response.Headers["Server-Timing"] = $"app;dur={ms}";
            context.Response.Headers["X-Response-Time-Ms"] = ms;
            return Task.CompletedTask;
        });
    }

    await next();
});

app.UseResponseCompression();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors();
app.UseRateLimiter();

// Serve compiled React SPA (Landing Page at /, Admin at /admin, Delivery Portal at /delivery) when built
var staticRoot = ResolveStaticWebRoot(app.Environment.ContentRootPath);
if (staticRoot is not null)
{
    logger.LogInformation("Serving compiled frontend assets from {StaticRoot}", staticRoot);
    var fileProvider = new PhysicalFileProvider(staticRoot);

    app.UseDefaultFiles(new DefaultFilesOptions
    {
        FileProvider = fileProvider,
    });

    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = fileProvider,
        OnPrepareResponse = ctx =>
        {
            var reqPath = ctx.Context.Request.Path.Value ?? string.Empty;
            if (reqPath.StartsWith("/assets/", StringComparison.Ordinal))
            {
                ctx.Context.Response.Headers["Cache-Control"] = "public, max-age=31536000, immutable";
            }
            else if (ctx.File.Name.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
            {
                ctx.Context.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
            }
            else
            {
                ctx.Context.Response.Headers["Cache-Control"] = "public, max-age=3600";
            }
        },
    });
}

app.MapControllers();
app.MapHub<WatersHub>(WatersHub.HubRoute);

if (staticRoot is not null)
{
    var indexHtmlPath = Path.Combine(staticRoot, "index.html");
    app.MapFallback(async context =>
    {
        var reqPath = context.Request.Path.Value ?? string.Empty;
        if (reqPath.StartsWith("/api", StringComparison.OrdinalIgnoreCase) ||
            reqPath.StartsWith("/hubs", StringComparison.OrdinalIgnoreCase))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync("""{"error":"Endpoint not found."}""");
            return;
        }

        context.Response.ContentType = "text/html; charset=utf-8";
        context.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
        await context.Response.SendFileAsync(indexHtmlPath);
    });
}

Console.WriteLine($"Waters Platform (PostgreSQL + SignalR + SPA) listening on {string.Join(", ", app.Urls.Count > 0 ? app.Urls : new[] { $"http://{bindHost}:4000" })}");
app.Run();

static string? ResolveStaticWebRoot(string contentRoot)
{
    var explicitPath = Environment.GetEnvironmentVariable("FRONTEND_DIST_PATH");
    var candidates = new List<string>();
    if (!string.IsNullOrWhiteSpace(explicitPath))
        candidates.Add(explicitPath.Trim());

    candidates.AddRange(new[]
    {
        Path.Combine(contentRoot, "wwwroot"),
        Path.Combine(AppContext.BaseDirectory, "wwwroot"),
        Path.GetFullPath(Path.Combine(contentRoot, "..", "..", "client", "dist")),
        Path.GetFullPath(Path.Combine(contentRoot, "..", "client", "dist")),
        Path.GetFullPath(Path.Combine(contentRoot, "client", "dist")),
    });

    foreach (var dir in candidates.Distinct(StringComparer.Ordinal))
    {
        if (Directory.Exists(dir) && File.Exists(Path.Combine(dir, "index.html")))
            return dir;
    }

    return null;
}

static void LoadLocalEnv()
{
    var cwd = Directory.GetCurrentDirectory();
    var baseDir = AppContext.BaseDirectory;
    var files = new[]
    {
        "/etc/waters/waters.env",
        Path.Combine(baseDir, ".env"),
        Path.Combine(cwd, ".env"),
        Path.GetFullPath(Path.Combine(cwd, "..", ".env")),
        Path.GetFullPath(Path.Combine(cwd, "..", "..", ".env")),
    };
    foreach (var file in files.Distinct(StringComparer.Ordinal).Where(File.Exists))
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
    csb.MinPoolSize = 4;
    csb.MaxPoolSize = 80;
    csb.Timeout = 15;
    csb.CommandTimeout = 30;
    csb.KeepAlive = 30;
    csb.ConnectionIdleLifetime = 120;
    csb.ConnectionPruningInterval = 15;
    csb.MaxAutoPrepare = 25;
    csb.AutoPrepareMinUsages = 2;
    csb.NoResetOnClose = true;
    csb.IncludeErrorDetail = false;
    csb.ApplicationName = "Waters.Api";

    var isLocal = string.IsNullOrWhiteSpace(csb.Host) ||
                  csb.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
                  csb.Host.Equals("postgres", StringComparison.OrdinalIgnoreCase) ||
                  csb.Host is "127.0.0.1" or "::1";
    if (!isLocal && csb.SslMode is SslMode.Prefer or SslMode.Disable)
        csb.SslMode = SslMode.Require;

    return csb.ConnectionString;
}
