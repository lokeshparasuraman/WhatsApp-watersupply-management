using System.Threading.Channels;
using Microsoft.Extensions.Caching.Memory;

namespace Waters.Api.Services;

/// <summary>
/// Bounded lock-free background queue for non-blocking WhatsApp notifications & post-commit work
/// so Owner and Delivery API calls respond instantaneously.
/// </summary>
public interface IBackgroundTaskQueue
{
    void Enqueue(Func<CancellationToken, Task> workItem);
    ValueTask<Func<CancellationToken, Task>> DequeueAsync(CancellationToken ct);
}

public sealed class BackgroundTaskQueue : IBackgroundTaskQueue
{
    private readonly Channel<Func<CancellationToken, Task>> _queue =
        Channel.CreateBounded<Func<CancellationToken, Task>>(new BoundedChannelOptions(500)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false,
        });

    public void Enqueue(Func<CancellationToken, Task> workItem)
    {
        if (workItem is null) return;
        _queue.Writer.TryWrite(workItem);
    }

    public ValueTask<Func<CancellationToken, Task>> DequeueAsync(CancellationToken ct) =>
        _queue.Reader.ReadAsync(ct);
}

public sealed class BackgroundTaskWorker : BackgroundService
{
    private readonly IBackgroundTaskQueue _queue;
    private readonly ILogger<BackgroundTaskWorker> _logger;

    public BackgroundTaskWorker(IBackgroundTaskQueue queue, ILogger<BackgroundTaskWorker> logger)
    {
        _queue = queue;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var workItem = await _queue.DequeueAsync(stoppingToken);
                try
                {
                    await workItem(stoppingToken);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Background task failed.");
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
        }
    }
}

/// <summary>
/// Centralized cache keys & instant invalidation helper for live sub-millisecond reads.
/// </summary>
public static class LiveCacheKeys
{
    public const string OrderStats = "waters:orders:stats";
    public const string PublicCatalog = "waters:public:catalog";
    public const string ZonesAll = "waters:zones:all";
    public const string ZonesActive = "waters:zones:active";

    public static string Revenue(string period) => $"waters:orders:revenue:{period}";

    public static void InvalidateOrders(IMemoryCache cache)
    {
        cache.Remove(OrderStats);
        cache.Remove(Revenue("day"));
        cache.Remove(Revenue("week"));
        cache.Remove(Revenue("month"));
        cache.Remove(Revenue("year"));
    }

    public static void InvalidateCatalogAndZones(IMemoryCache cache)
    {
        cache.Remove(PublicCatalog);
        cache.Remove(ZonesAll);
        cache.Remove(ZonesActive);
    }
}
