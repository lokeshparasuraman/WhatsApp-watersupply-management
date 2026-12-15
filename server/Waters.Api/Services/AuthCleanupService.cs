using Waters.Api.Data;

namespace Waters.Api.Services;

public sealed class AuthCleanupService : BackgroundService
{
    private readonly IWatersRepository _repo;
    private readonly ILogger<AuthCleanupService> _logger;

    public AuthCleanupService(IWatersRepository repo, ILogger<AuthCleanupService> logger)
    {
        _repo = repo;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (!stoppingToken.IsCancellationRequested && await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await _repo.CleanupExpiredAuthRecordsAsync();
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Periodic auth record cleanup skipped.");
            }
        }
    }
}
