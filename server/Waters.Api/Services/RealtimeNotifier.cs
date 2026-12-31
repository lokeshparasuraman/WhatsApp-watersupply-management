using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;
using Waters.Api.Hubs;

namespace Waters.Api.Services;

public interface IRealtimeNotifier
{
    Task NotifyOrderChangedAsync(string action, long? orderId = null, string? orderCode = null, string? status = null, long? agentId = null);
    Task NotifyAlertChangedAsync(string action, long? alertId = null, string? status = null);
    Task NotifyWhatsAppMessageAsync(string phone, string direction, string messageType, string? orderCode = null);
    Task NotifyDataUpdatedAsync(string scope);
    Task NotifyLocationUpdatedAsync(long agentId, string agentName, string? vehicleInfo, double lat, double lng, string source, double? speedKmh, double? heading, string updatedAt, IEnumerable<string>? orderCodes = null);
}

public sealed class RealtimeNotifier : IRealtimeNotifier
{
    private readonly IHubContext<WatersHub> _hub;
    private readonly IMemoryCache _cache;
    private readonly ILogger<RealtimeNotifier> _logger;

    public RealtimeNotifier(IHubContext<WatersHub> hub, IMemoryCache cache, ILogger<RealtimeNotifier> logger)
    {
        _hub = hub;
        _cache = cache;
        _logger = logger;
    }

    public async Task NotifyOrderChangedAsync(string action, long? orderId = null, string? orderCode = null, string? status = null, long? agentId = null)
    {
        LiveCacheKeys.InvalidateOrders(_cache);

        var payload = new
        {
            action,
            orderId,
            orderCode,
            status,
            agentId,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };

        try
        {
            await _hub.Clients.Group(WatersHub.DashboardGroup).SendAsync("OrderChanged", payload);
            if (agentId is > 0)
            {
                await _hub.Clients.Group($"agent:{agentId.Value}").SendAsync("OrderChanged", payload);
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Realtime OrderChanged broadcast failed.");
        }
    }

    public async Task NotifyAlertChangedAsync(string action, long? alertId = null, string? status = null)
    {
        LiveCacheKeys.InvalidateOrders(_cache);

        var payload = new
        {
            action,
            alertId,
            status,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };

        try
        {
            await _hub.Clients.Group(WatersHub.DashboardGroup).SendAsync("AlertChanged", payload);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Realtime AlertChanged broadcast failed.");
        }
    }

    public async Task NotifyWhatsAppMessageAsync(string phone, string direction, string messageType, string? orderCode = null)
    {
        var payload = new
        {
            phone,
            direction,
            messageType,
            orderCode,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };

        try
        {
            await _hub.Clients.Group(WatersHub.DashboardGroup).SendAsync("WhatsAppMessageReceived", payload);
            await _hub.Clients.Group($"wa:{phone}").SendAsync("WhatsAppMessageReceived", payload);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Realtime WhatsAppMessageReceived broadcast failed.");
        }
    }

    public async Task NotifyDataUpdatedAsync(string scope)
    {
        if (scope is "inventory" or "zones")
        {
            LiveCacheKeys.InvalidateCatalogAndZones(_cache);
        }

        var payload = new
        {
            scope,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };

        try
        {
            await _hub.Clients.Group(WatersHub.DashboardGroup).SendAsync("DataUpdated", payload);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Realtime DataUpdated broadcast failed.");
        }
    }

    public async Task NotifyLocationUpdatedAsync(
        long agentId,
        string agentName,
        string? vehicleInfo,
        double lat,
        double lng,
        string source,
        double? speedKmh,
        double? heading,
        string updatedAt,
        IEnumerable<string>? orderCodes = null)
    {
        var payload = new
        {
            agentId,
            agentName,
            vehicleInfo,
            lat,
            lng,
            source,
            speedKmh,
            heading,
            updatedAt,
        };

        try
        {
            await _hub.Clients.Group(WatersHub.DashboardGroup).SendAsync("LocationUpdated", payload);
            await _hub.Clients.Group($"agent:{agentId}").SendAsync("LocationUpdated", payload);

            if (orderCodes is not null)
            {
                foreach (var code in orderCodes)
                {
                    if (!string.IsNullOrWhiteSpace(code))
                    {
                        var norm = code.Trim().ToUpperInvariant();
                        await _hub.Clients.Group($"track:{norm}").SendAsync("LocationUpdated", new
                        {
                            orderCode = norm,
                            lat,
                            lng,
                            source,
                            speedKmh,
                            heading,
                            updatedAt,
                        });
                    }
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Realtime LocationUpdated broadcast failed.");
        }
    }
}
