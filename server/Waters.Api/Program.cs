using Npgsql;
using Waters.Api.Data;
using Waters.Api.Services;

EnvLoader.LoadDotEnvFiles();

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

var connectionString = EnvLoader.ResolveConnectionString(builder.Configuration);

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton<IWatersRepository, PostgresWatersRepository>();
builder.Services.AddHttpClient("BhashSms");
builder.Services.AddSingleton<IWhatsAppService, WhatsAppService>();
builder.Services.AddSingleton<AssignmentService>();
builder.Services.AddSingleton<RouteOptimizerService>();
builder.Services.AddSingleton<ChatbotService>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader());
});

var app = builder.Build();

// Support CLI lakh-scale seeding: `dotnet run --project server/Waters.Api -- --seed-lakh [count]`
var isSeedCommand = args.Contains("--seed-lakh", StringComparer.OrdinalIgnoreCase);

if (!app.Environment.IsEnvironment("Testing"))
{
    var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Waters.Startup");
    await PostgresSchemaInitializer.InitializeAndSeedAsync(connectionString, logger);

    if (isSeedCommand)
    {
        var idx = Array.FindIndex(args, a => a.Equals("--seed-lakh", StringComparison.OrdinalIgnoreCase));
        var count = idx >= 0 && idx + 1 < args.Length && int.TryParse(args[idx + 1], out var parsed)
            ? parsed
            : 100000;
        var repo = app.Services.GetRequiredService<IWatersRepository>();
        Console.WriteLine($"Seeding {count:N0} orders to PostgreSQL for lakh-scale benchmark...");
        var result = await repo.BulkSeedOrdersAsync(count);
        Console.WriteLine($"Done! Inserted {result.Inserted:N0} orders in {result.DurationMs}ms. Total orders in DB: {result.TotalOrders:N0}");
        return;
    }
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors();
app.MapControllers();

Console.WriteLine($"Waters API listening on {string.Join(", ", app.Urls.Count > 0 ? app.Urls : new[] { "http://localhost:4000" })}");
app.Run();

public partial class Program;
