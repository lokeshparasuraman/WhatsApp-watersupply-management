using Npgsql;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed class RouteOptimizerService
{
    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;
    private readonly NpgsqlDataSource _dataSource;

    public RouteOptimizerService(
        IWatersRepository repo,
        IWhatsAppService whatsApp,
        NpgsqlDataSource dataSource)
    {
        _repo = repo;
        _whatsApp = whatsApp;
        _dataSource = dataSource;
    }

    public static string FormatEta(double baseMinutesFromMidnight)
    {
        var totalMins = (int)Math.Round(baseMinutesFromMidnight);
        var h24 = (totalMins / 60) % 24;
        var m = totalMins % 60;
        var ampm = h24 >= 12 ? "PM" : "AM";
        var h12 = h24 % 12 == 0 ? 12 : h24 % 12;
        return $"{h12:D2}:{m:D2} {ampm}";
    }

    public async Task<DepotSettingsDto> GetDepotSettingsAsync()
    {
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                SELECT name, address, pincode, lat, lng, shift_start_hour, avg_speed_kmh, stop_service_mins, vehicle_capacity_cans
                FROM depot_settings
                WHERE id = 1
                LIMIT 1
                """, conn);
            await using var r = await cmd.ExecuteReaderAsync();
            if (await r.ReadAsync())
            {
                return new DepotSettingsDto
                {
                    Name = r.GetString(0),
                    Address = r.GetString(1),
                    Pincode = r.GetString(2),
                    Lat = r.GetDouble(3),
                    Lng = r.GetDouble(4),
                    ShiftStartHour = r.GetInt32(5),
                    AvgSpeedKmh = r.GetDouble(6),
                    StopServiceMins = r.GetInt32(7),
                    VehicleCapacityCans = r.GetInt32(8),
                };
            }
        }
        catch
        {
            // Fall back cleanly to default depot settings
        }
        return new DepotSettingsDto();
    }

    public async Task<DepotSettingsDto> SaveDepotSettingsAsync(DepotSettingsDto input)
    {
        var cleanPin = (input.Pincode ?? string.Empty).Trim();
        var cleanName = string.IsNullOrWhiteSpace(input.Name) ? "Central Water Depot" : input.Name.Trim();
        var cleanAddr = (input.Address ?? string.Empty).Trim();

        double lat = input.Lat;
        double lng = input.Lng;
        if (Math.Abs(lat) < 0.001 && Math.Abs(lng) < 0.001)
        {
            var resolved = GeoHelper.ResolveCoordinates(cleanAddr, cleanPin);
            lat = resolved.Lat;
            lng = resolved.Lng;
        }

        var shiftHour = Math.Clamp(input.ShiftStartHour, 4, 16);
        var speed = Math.Clamp(input.AvgSpeedKmh <= 0 ? 22 : input.AvgSpeedKmh, 5, 80);
        var serviceMins = Math.Clamp(input.StopServiceMins <= 0 ? 6 : input.StopServiceMins, 1, 60);
        var cap = Math.Clamp(input.VehicleCapacityCans <= 0 ? 40 : input.VehicleCapacityCans, 1, 500);

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO depot_settings (id, name, address, pincode, lat, lng, shift_start_hour, avg_speed_kmh, stop_service_mins, vehicle_capacity_cans, updated_at)
            VALUES (1, @name, @addr, @pin, @lat, @lng, @shift, @speed, @mins, @cap, NOW())
            ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                address = EXCLUDED.address,
                pincode = EXCLUDED.pincode,
                lat = EXCLUDED.lat,
                lng = EXCLUDED.lng,
                shift_start_hour = EXCLUDED.shift_start_hour,
                avg_speed_kmh = EXCLUDED.avg_speed_kmh,
                stop_service_mins = EXCLUDED.stop_service_mins,
                vehicle_capacity_cans = EXCLUDED.vehicle_capacity_cans,
                updated_at = NOW()
            """, conn);
        cmd.Parameters.AddWithValue("name", cleanName);
        cmd.Parameters.AddWithValue("addr", cleanAddr);
        cmd.Parameters.AddWithValue("pin", cleanPin);
        cmd.Parameters.AddWithValue("lat", lat);
        cmd.Parameters.AddWithValue("lng", lng);
        cmd.Parameters.AddWithValue("shift", shiftHour);
        cmd.Parameters.AddWithValue("speed", speed);
        cmd.Parameters.AddWithValue("mins", serviceMins);
        cmd.Parameters.AddWithValue("cap", cap);
        await cmd.ExecuteNonQueryAsync();

        return new DepotSettingsDto
        {
            Name = cleanName,
            Address = cleanAddr,
            Pincode = cleanPin,
            Lat = lat,
            Lng = lng,
            ShiftStartHour = shiftHour,
            AvgSpeedKmh = speed,
            StopServiceMins = serviceMins,
            VehicleCapacityCans = cap,
        };
    }

    public async Task<List<AgentRoutePlanDto>> BuildOptimizedRoutesForDateAsync(string date)
    {
        var depot = await GetDepotSettingsAsync();
        var agents = await _repo.GetActiveAgentsWithLoadAsync(date);
        var plans = new List<AgentRoutePlanDto>();

        foreach (var agent in agents)
        {
            var rawOrders = await _repo.GetActiveOrdersForAgentOnDateAsync(agent.Id, date, 100);
            plans.Add(OptimizeAgentRoute(agent, rawOrders, depot));
        }

        return plans;
    }

    /// <summary>
    /// Optimal delivery routing from the start point using Nearest-Neighbor initialization
    /// followed by 2-Opt local search to eliminate backtracking/crossing legs.
    /// </summary>
    public static AgentRoutePlanDto OptimizeAgentRoute(
        DeliveryAgentRecord agent,
        IReadOnlyList<OrderRecord> rawOrders,
        DepotSettingsDto? depot = null)
    {
        var startLat = depot?.Lat ?? agent.HubLat;
        var startLng = depot?.Lng ?? agent.HubLng;
        var shiftStartHour = depot?.ShiftStartHour ?? 9;
        var avgSpeedKmh = depot?.AvgSpeedKmh > 0 ? depot.AvgSpeedKmh : 22.0;
        var serviceMins = depot?.StopServiceMins > 0 ? depot.StopServiceMins : 6;
        var vehicleCap = depot?.VehicleCapacityCans > 0 ? depot.VehicleCapacityCans : 40;

        if (rawOrders.Count == 0)
        {
            return new AgentRoutePlanDto
            {
                AgentId = agent.Id,
                AgentName = agent.Name,
                VehicleInfo = agent.VehicleInfo,
                HubLat = startLat,
                HubLng = startLng,
                TotalStops = 0,
                TotalCans = 0,
                OptimizedKm = 0,
                UnoptimizedKm = 0,
                ReturnToDepotKm = 0,
                KmSaved = 0,
                TotalDurationMins = 0,
                TripsNeeded = 0,
                Algorithm = "nearest-neighbor + 2-opt",
                Stops = new List<RouteStopDto>(),
            };
        }

        var withCoords = rawOrders.Select(o =>
        {
            var fallback = GeoHelper.ResolveCoordinates(o.AreaName, o.Pincode);
            var lat = o.Lat ?? fallback.Lat;
            var lng = o.Lng ?? fallback.Lng;
            var distFromStart = GeoHelper.HaversineDistanceKm(startLat, startLng, lat, lng);
            return (Order: o, Lat: lat, Lng: lng, DistFromStart: distFromStart);
        }).ToList();

        // Baseline unoptimized distance (input order from start point)
        double unoptimizedKm = 0;
        var prevLat = startLat;
        var prevLng = startLng;
        foreach (var item in withCoords)
        {
            unoptimizedKm += GeoHelper.HaversineDistanceKm(prevLat, prevLng, item.Lat, item.Lng);
            prevLat = item.Lat;
            prevLng = item.Lng;
        }

        // Step 1: Nearest-Neighbor initial tour starting from Depot Start Point
        var remaining = new List<(OrderRecord Order, double Lat, double Lng, double DistFromStart)>(withCoords);
        var tour = new List<(OrderRecord Order, double Lat, double Lng, double DistFromStart)>(withCoords.Count);
        var curLat = startLat;
        var curLng = startLng;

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
            tour.Add(next);
            curLat = next.Lat;
            curLng = next.Lng;
        }

        // Step 2: 2-Opt Local Search improvement (removes crossing segments for shorter routes)
        if (tour.Count >= 3)
        {
            var improved = true;
            var passes = 0;
            while (improved && passes < 40)
            {
                improved = false;
                passes++;
                for (var i = 0; i < tour.Count - 1; i++)
                {
                    var prevPtLat = i == 0 ? startLat : tour[i - 1].Lat;
                    var prevPtLng = i == 0 ? startLng : tour[i - 1].Lng;

                    for (var j = i + 1; j < tour.Count; j++)
                    {
                        var d1 = GeoHelper.HaversineDistanceKm(prevPtLat, prevPtLng, tour[i].Lat, tour[i].Lng);
                        var d2 = j + 1 < tour.Count
                            ? GeoHelper.HaversineDistanceKm(tour[j].Lat, tour[j].Lng, tour[j + 1].Lat, tour[j + 1].Lng)
                            : 0;

                        var newD1 = GeoHelper.HaversineDistanceKm(prevPtLat, prevPtLng, tour[j].Lat, tour[j].Lng);
                        var newD2 = j + 1 < tour.Count
                            ? GeoHelper.HaversineDistanceKm(tour[i].Lat, tour[i].Lng, tour[j + 1].Lat, tour[j + 1].Lng)
                            : 0;

                        if (newD1 + newD2 + 0.01 < d1 + d2)
                        {
                            tour.Reverse(i, j - i + 1);
                            improved = true;
                        }
                    }
                }
            }
        }

        // Step 3: Build final stop schedule with leg distances, distance from start, and ETAs
        var stops = new List<RouteStopDto>(tour.Count);
        curLat = startLat;
        curLng = startLng;
        double optimizedKm = 0;
        double clockMinutes = shiftStartHour * 60.0;
        var startClockMinutes = clockMinutes;

        foreach (var node in tour)
        {
            var legKm = Math.Round(GeoHelper.HaversineDistanceKm(curLat, curLng, node.Lat, node.Lng), 2);
            optimizedKm += legKm;
            clockMinutes += (legKm / avgSpeedKmh) * 60.0 + serviceMins;

            stops.Add(new RouteStopDto
            {
                Id = node.Order.Id,
                OrderCode = node.Order.OrderCode,
                CustomerName = node.Order.CustomerName,
                WhatsappNumber = node.Order.WhatsappNumber,
                ContactPhone = node.Order.ContactPhone,
                Address = node.Order.Address,
                AreaName = node.Order.AreaName,
                Pincode = node.Order.Pincode,
                Landmark = node.Order.Landmark,
                CanSize = node.Order.CanSize,
                CanCount = node.Order.CanCount,
                TotalAmount = node.Order.TotalAmount,
                PaymentMode = node.Order.PaymentMode,
                PaymentStatus = node.Order.PaymentStatus,
                Status = node.Order.Status,
                Lat = node.Lat,
                Lng = node.Lng,
                Sequence = stops.Count + 1,
                DistanceFromPrevKm = legKm,
                DistanceFromStartKm = Math.Round(node.DistFromStart, 2),
                OrderSource = string.IsNullOrEmpty(node.Order.OrderSource) ? "website" : node.Order.OrderSource,
                Eta = FormatEta(clockMinutes),
            });

            curLat = node.Lat;
            curLng = node.Lng;
        }

        var returnKm = Math.Round(GeoHelper.HaversineDistanceKm(curLat, curLng, startLat, startLng), 2);
        var optRounded = Math.Round(optimizedKm, 2);
        var unoptRounded = Math.Round(unoptimizedKm, 2);
        var totalCans = stops.Sum(s => s.CanCount);
        var tripsNeeded = Math.Max(1, (int)Math.Ceiling(totalCans / (double)vehicleCap));
        var durationMins = (int)Math.Round((clockMinutes - startClockMinutes) + (returnKm / avgSpeedKmh) * 60.0);

        return new AgentRoutePlanDto
        {
            AgentId = agent.Id,
            AgentName = agent.Name,
            VehicleInfo = agent.VehicleInfo,
            HubLat = startLat,
            HubLng = startLng,
            TotalStops = stops.Count,
            TotalCans = totalCans,
            OptimizedKm = optRounded,
            UnoptimizedKm = unoptRounded,
            ReturnToDepotKm = returnKm,
            KmSaved = Math.Round(Math.Max(0, unoptRounded - optRounded), 2),
            TotalDurationMins = durationMins,
            TripsNeeded = tripsNeeded,
            Algorithm = "nearest-neighbor + 2-opt",
            Stops = stops,
        };
    }

    /// <summary>
    /// Polar-angle sweep + distance batching from the Start Point:
    /// Takes ALL unassigned active orders (website + whatsapp + phone), clusters them into
    /// directional corridors around the depot, assigns to active delivery partners, runs 2-Opt
    /// sequencing per driver, and saves ETAs & stop sequences atomically.
    /// </summary>
    public async Task<(int AssignedOrders, int TotalStops, List<AgentRoutePlanDto> Routes)> ScheduleAllByDistanceAsync(
        string date,
        bool notifyWhatsApp)
    {
        var depot = await GetDepotSettingsAsync();
        var agents = await _repo.GetActiveAgentsWithLoadAsync(date);
        var unassigned = await _repo.GetUnassignedActiveOrdersAsync(300);

        var assignedCount = 0;
        if (agents.Count > 0 && unassigned.Count > 0)
        {
            // Sweep algorithm: sort by bearing angle from start point, tie-break by distance
            var ordered = unassigned.Select(o =>
            {
                var fallback = GeoHelper.ResolveCoordinates(o.AreaName, o.Pincode);
                var lat = o.Lat ?? fallback.Lat;
                var lng = o.Lng ?? fallback.Lng;
                var angle = Math.Atan2(lat - depot.Lat, lng - depot.Lng);
                var dist = GeoHelper.HaversineDistanceKm(depot.Lat, depot.Lng, lat, lng);
                return (Order: o, Angle: angle, Dist: dist);
            })
            .OrderBy(x => x.Angle)
            .ThenBy(x => x.Dist)
            .ToList();

            var batchSize = (int)Math.Ceiling(ordered.Count / (double)agents.Count);
            var updates = new List<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)>(ordered.Count);

            for (var i = 0; i < ordered.Count; i++)
            {
                var agentIdx = Math.Min(agents.Count - 1, i / Math.Max(1, batchSize));
                updates.Add((ordered[i].Order.Id, agents[agentIdx].Id, "distance", null, null));
            }

            await _repo.BulkUpdateAssignmentsAsync(updates, DateTimeOffset.UtcNow);
            assignedCount = updates.Count;
        }

        var (routes, updatedStops, _) = await PublishOptimizedRoutesAsync(date, notifyWhatsApp);
        return (assignedCount, updatedStops, routes);
    }

    public async Task<(List<AgentRoutePlanDto> Routes, int UpdatedStops, int NotifiedCount)> PublishOptimizedRoutesAsync(
        string date,
        bool notifyWhatsApp)
    {
        var routes = await BuildOptimizedRoutesForDateAsync(date);
        var updates = routes
            .SelectMany(r => r.Stops.Select(s => (s.Id, s.Sequence, s.Eta)))
            .ToList();

        if (updates.Count > 0)
        {
            await _repo.UpdateRouteSequencesAsync(updates, DateTimeOffset.UtcNow);
        }

        var notifiedCount = 0;
        if (notifyWhatsApp)
        {
            foreach (var r in routes)
            {
                foreach (var s in r.Stops)
                {
                    await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
                    {
                        To = s.WhatsappNumber,
                        Body =
                            $"Route Scheduled — {s.OrderCode}\n" +
                            $"Hi {s.CustomerName}, Waters delivery partner {r.AgentName} is scheduled for Stop #{s.Sequence}.\n" +
                            $"Estimated Arrival (ETA): {s.Eta}\n" +
                            $"Items: {s.CanCount} × {s.CanSize}",
                        MessageType = "status_update",
                        OrderCode = s.OrderCode,
                    });
                    notifiedCount++;
                }
            }
        }

        return (routes, updates.Count, notifiedCount);
    }
}
