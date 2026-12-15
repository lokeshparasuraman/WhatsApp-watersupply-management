using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed record AgentSelectionResult(long AgentId, string AgentName, string Reason);

public sealed record OrderAssignmentOutcome(
    long OrderId,
    long AgentId,
    string AgentName,
    string Method,
    string Reason);

public sealed class AssignmentService
{
    private readonly IWatersRepository _repo;

    public AssignmentService(IWatersRepository repo)
    {
        _repo = repo;
    }

    public static AgentSelectionResult? SelectAgentForOrder(
        OrderRecord order,
        IReadOnlyList<DeliveryAgentRecord> agents,
        string method,
        long? manualAgentId = null)
    {
        if (agents.Count == 0)
            return null;

        if (method == "manual")
        {
            var found = agents.FirstOrDefault(a => a.Id == manualAgentId);
            return found is null
                ? null
                : new AgentSelectionResult(found.Id, found.Name, $"Manually assigned to {found.Name}");
        }

        if (method == "pincode")
        {
            var pin = (order.Pincode ?? string.Empty).Trim();
            var match = agents
                .Where(a => a.Pincodes.Contains(pin, StringComparer.Ordinal))
                .OrderBy(a => a.TotalActive)
                .FirstOrDefault();

            if (match is not null)
            {
                return new AgentSelectionResult(
                    match.Id,
                    match.Name,
                    $"Matched pincode {pin} (active load: {match.TotalActive})");
            }

            var fallback = SelectAgentForOrder(order, agents, "distance");
            return fallback is null
                ? null
                : fallback with { Reason = $"No exact pincode {pin} agent; fallback -> {fallback.Reason}" };
        }

        if (method == "area")
        {
            var areaLower = (order.AreaName ?? string.Empty).Trim().ToLowerInvariant();
            var match = agents
                .Where(a => a.Areas.Any(ar =>
                {
                    var l = ar.ToLowerInvariant();
                    return l == areaLower || l.Contains(areaLower) || areaLower.Contains(l);
                }))
                .OrderBy(a => a.TotalActive)
                .FirstOrDefault();

            if (match is not null)
            {
                return new AgentSelectionResult(
                    match.Id,
                    match.Name,
                    $"Matched area \"{order.AreaName}\" (active load: {match.TotalActive})");
            }

            var fallback = SelectAgentForOrder(order, agents, "distance");
            return fallback is null
                ? null
                : fallback with { Reason = $"No exact area \"{order.AreaName}\" agent; fallback -> {fallback.Reason}" };
        }

        // Distance-based assignment via Haversine formula
        var coords = order.Lat.HasValue && order.Lng.HasValue
            ? (Lat: order.Lat.Value, Lng: order.Lng.Value)
            : GeoHelper.ResolveCoordinates(order.AreaName, order.Pincode);

        var best = agents
            .Select(a => new
            {
                Agent = a,
                DistanceKm = GeoHelper.HaversineDistanceKm(coords.Lat, coords.Lng, a.HubLat, a.HubLng),
            })
            .OrderBy(x => x.DistanceKm)
            .ThenBy(x => x.Agent.TotalActive)
            .First();

        return new AgentSelectionResult(
            best.Agent.Id,
            best.Agent.Name,
            $"Nearest agent ({best.DistanceKm} km from hub, active load: {best.Agent.TotalActive})");
    }

    public async Task<OrderAssignmentOutcome?> AssignOrderAsync(long orderId, string method, long? manualAgentId = null)
    {
        var order = await _repo.GetOrderByIdAsync(orderId);
        if (order is null)
            return null;

        var agents = await _repo.GetActiveAgentsWithLoadAsync(order.PreferredDate);
        var picked = SelectAgentForOrder(order, agents, method, manualAgentId);
        if (picked is null)
            return null;

        await _repo.AssignOrderAsync(orderId, picked.AgentId, method, DateTimeOffset.UtcNow);
        return new OrderAssignmentOutcome(orderId, picked.AgentId, picked.AgentName, method, picked.Reason);
    }

    public async Task<int> BulkAutoAssignUnassignedAsync(string method, int limit = 500)
    {
        var unassigned = await _repo.GetUnassignedActiveOrdersAsync(limit);
        if (unassigned.Count == 0)
            return 0;

        var agentsCache = new Dictionary<string, List<DeliveryAgentRecord>>(StringComparer.Ordinal);
        var updates = new List<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)>();

        foreach (var order in unassigned)
        {
            if (!agentsCache.TryGetValue(order.PreferredDate, out var agents))
            {
                agents = await _repo.GetActiveAgentsWithLoadAsync(order.PreferredDate);
                agentsCache[order.PreferredDate] = agents;
            }

            var picked = SelectAgentForOrder(order, agents, method);
            if (picked is not null)
            {
                updates.Add((order.Id, picked.AgentId, method, null, null));
                var chosen = agents.First(a => a.Id == picked.AgentId);
                chosen.TotalActive++;
            }
        }

        if (updates.Count > 0)
        {
            await _repo.BulkUpdateAssignmentsAsync(updates, DateTimeOffset.UtcNow);
        }

        return updates.Count;
    }

    public async Task<List<OrderClusterDto>> BuildOrderClustersAsync(
        string mode,
        double radiusKm = 3,
        string? date = null,
        bool includeAssigned = false)
    {
        var rawOrders = await _repo.GetOrdersForClusteringAsync(date, includeAssigned, 300);
        if (rawOrders.Count == 0)
            return new List<OrderClusterDto>();

        var targetDate = string.IsNullOrWhiteSpace(date)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : date;
        var agents = await _repo.GetActiveAgentsWithLoadAsync(targetDate);

        return BuildClustersFromOrders(rawOrders, agents, mode, radiusKm);
    }

    public static List<OrderClusterDto> BuildClustersFromOrders(
        IReadOnlyList<OrderRecord> rawOrders,
        IReadOnlyList<DeliveryAgentRecord> agents,
        string mode,
        double radiusKm)
    {
        if (rawOrders.Count == 0)
            return new List<OrderClusterDto>();

        var enriched = rawOrders.Select(o =>
        {
            var coords = o.Lat.HasValue && o.Lng.HasValue
                ? (Lat: o.Lat.Value, Lng: o.Lng.Value)
                : GeoHelper.ResolveCoordinates(o.AreaName, o.Pincode);
            return (Order: o, coords.Lat, coords.Lng);
        }).ToList();

        var groups = new List<(string Label, List<(OrderRecord Order, double Lat, double Lng)> Items)>();

        if (mode == "area")
        {
            var map = new Dictionary<string, List<(OrderRecord Order, double Lat, double Lng)>>(StringComparer.Ordinal);
            foreach (var item in enriched)
            {
                var key = $"{item.Order.AreaName.Trim()} ({item.Order.Pincode.Trim()})";
                if (!map.TryGetValue(key, out var list))
                {
                    list = new List<(OrderRecord, double, double)>();
                    map[key] = list;
                }
                list.Add(item);
            }
            foreach (var kv in map)
                groups.Add((kv.Key, kv.Value));
        }
        else
        {
            var remaining = new List<(OrderRecord Order, double Lat, double Lng)>(enriched);
            var clusterIndex = 1;
            while (remaining.Count > 0)
            {
                var seed = remaining[0];
                remaining.RemoveAt(0);
                var batch = new List<(OrderRecord Order, double Lat, double Lng)> { seed };
                var anchorLat = seed.Lat;
                var anchorLng = seed.Lng;

                var added = true;
                while (added && batch.Count < 25)
                {
                    added = false;
                    var bestIdx = -1;
                    var bestDist = double.PositiveInfinity;
                    for (var i = 0; i < remaining.Count; i++)
                    {
                        var d = GeoHelper.HaversineDistanceKm(anchorLat, anchorLng, remaining[i].Lat, remaining[i].Lng);
                        if (d <= radiusKm && d < bestDist)
                        {
                            bestDist = d;
                            bestIdx = i;
                        }
                    }

                    if (bestIdx != -1)
                    {
                        var next = remaining[bestIdx];
                        remaining.RemoveAt(bestIdx);
                        batch.Add(next);
                        anchorLat = next.Lat;
                        anchorLng = next.Lng;
                        added = true;
                    }
                }

                var uniqueAreas = batch.Select(b => b.Order.AreaName).Distinct(StringComparer.Ordinal).ToList();
                var label = uniqueAreas.Count == 1
                    ? $"Zone #{clusterIndex} · {uniqueAreas[0]} (≤{radiusKm} km)"
                    : $"Zone #{clusterIndex} · {string.Join(" + ", uniqueAreas.Take(2))}{(uniqueAreas.Count > 2 ? $" +{uniqueAreas.Count - 2}" : string.Empty)} (≤{radiusKm} km)";

                groups.Add((label, batch));
                clusterIndex++;
            }
        }

        return groups.Select((g, idx) =>
        {
            var centerLat = Math.Round(g.Items.Average(x => x.Lat), 5);
            var centerLng = Math.Round(g.Items.Average(x => x.Lng), 5);

            double estKm = 0;
            for (var i = 1; i < g.Items.Count; i++)
            {
                estKm += GeoHelper.HaversineDistanceKm(
                    g.Items[i - 1].Lat, g.Items[i - 1].Lng,
                    g.Items[i].Lat, g.Items[i].Lng);
            }

            var recAgent = agents
                .OrderBy(a => GeoHelper.HaversineDistanceKm(centerLat, centerLng, a.HubLat, a.HubLng))
                .ThenBy(a => a.TotalActive)
                .FirstOrDefault();

            return new OrderClusterDto
            {
                ClusterId = $"{mode}-{idx + 1}",
                Label = g.Label,
                Mode = mode,
                OrderIds = g.Items.Select(x => x.Order.Id).ToList(),
                OrderCodes = g.Items.Select(x => x.Order.OrderCode).ToList(),
                OrderCount = g.Items.Count,
                TotalCans = g.Items.Sum(x => x.Order.CanCount),
                Areas = g.Items.Select(x => x.Order.AreaName).Distinct(StringComparer.Ordinal).ToList(),
                Pincodes = g.Items.Select(x => x.Order.Pincode).Distinct(StringComparer.Ordinal).ToList(),
                CenterLat = centerLat,
                CenterLng = centerLng,
                EstimatedRouteKm = Math.Round(estKm, 2),
                RecommendedAgentId = recAgent?.Id,
                RecommendedAgentName = recAgent?.Name,
                Orders = g.Items.Select(x => new ClusterOrderItemDto
                {
                    Id = x.Order.Id,
                    OrderCode = x.Order.OrderCode,
                    CustomerName = x.Order.CustomerName,
                    AreaName = x.Order.AreaName,
                    Pincode = x.Order.Pincode,
                    CanSize = x.Order.CanSize,
                    CanCount = x.Order.CanCount,
                    PreferredTime = x.Order.PreferredTime,
                    Status = x.Order.Status,
                    AssignedAgentId = x.Order.AssignedAgentId,
                }).ToList(),
            };
        })
        .OrderByDescending(c => c.OrderCount)
        .ToList();
    }

    public async Task<(int AssignedCount, long AgentId, string AgentName)?> AssignClusterBatchAsync(
        IReadOnlyCollection<long> orderIds,
        long agentId,
        string method = "distance")
    {
        var agent = await _repo.GetAgentByIdAsync(agentId);
        if (agent is null || orderIds.Count == 0)
            return null;

        var orders = await _repo.GetOrdersByIdsAsync(orderIds);
        if (orders.Count == 0)
            return null;

        var remaining = orders.Select(o =>
        {
            var c = o.Lat.HasValue && o.Lng.HasValue
                ? (Lat: o.Lat.Value, Lng: o.Lng.Value)
                : GeoHelper.ResolveCoordinates(o.AreaName, o.Pincode);
            return (Order: o, c.Lat, c.Lng);
        }).ToList();

        var curLat = agent.HubLat;
        var curLng = agent.HubLng;
        var seq = 1;
        double clockMins = 9 * 60;
        var updates = new List<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)>();

        while (remaining.Count > 0)
        {
            var bestIdx = 0;
            var bestDist = double.PositiveInfinity;
            for (var i = 0; i < remaining.Count; i++)
            {
                var d = GeoHelper.HaversineDistanceKm(curLat, curLng, remaining[i].Lat, remaining[i].Lng);
                if (d < bestDist)
                {
                    bestDist = d;
                    bestIdx = i;
                }
            }

            var next = remaining[bestIdx];
            remaining.RemoveAt(bestIdx);

            clockMins += (bestDist / 22.0) * 60.0 + 6.0;
            var eta = RouteOptimizerService.FormatEta(clockMins);

            updates.Add((next.Order.Id, agent.Id, method, seq++, eta));
            curLat = next.Lat;
            curLng = next.Lng;
        }

        await _repo.BulkUpdateAssignmentsAsync(updates, DateTimeOffset.UtcNow);
        return (orders.Count, agent.Id, agent.Name);
    }
}
