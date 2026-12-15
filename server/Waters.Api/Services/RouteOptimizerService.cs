using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed class RouteOptimizerService
{
    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;

    public RouteOptimizerService(IWatersRepository repo, IWhatsAppService whatsApp)
    {
        _repo = repo;
        _whatsApp = whatsApp;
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

    public async Task<List<AgentRoutePlanDto>> BuildOptimizedRoutesForDateAsync(string date)
    {
        var agents = await _repo.GetActiveAgentsWithLoadAsync(date);
        var plans = new List<AgentRoutePlanDto>();

        foreach (var agent in agents)
        {
            var rawOrders = await _repo.GetActiveOrdersForAgentOnDateAsync(agent.Id, date, 80);
            plans.Add(OptimizeAgentRoute(agent, rawOrders));
        }

        return plans;
    }

    public static AgentRoutePlanDto OptimizeAgentRoute(DeliveryAgentRecord agent, IReadOnlyList<OrderRecord> rawOrders)
    {
        if (rawOrders.Count == 0)
        {
            return new AgentRoutePlanDto
            {
                AgentId = agent.Id,
                AgentName = agent.Name,
                VehicleInfo = agent.VehicleInfo,
                HubLat = agent.HubLat,
                HubLng = agent.HubLng,
                TotalStops = 0,
                TotalCans = 0,
                OptimizedKm = 0,
                UnoptimizedKm = 0,
                KmSaved = 0,
                Stops = new List<RouteStopDto>(),
            };
        }

        var withCoords = rawOrders.Select(o =>
        {
            var fallback = GeoHelper.ResolveCoordinates(o.AreaName, o.Pincode);
            return (Order: o, Lat: o.Lat ?? fallback.Lat, Lng: o.Lng ?? fallback.Lng);
        }).ToList();

        double unoptimizedKm = 0;
        var prevLat = agent.HubLat;
        var prevLng = agent.HubLng;
        foreach (var item in withCoords)
        {
            unoptimizedKm += GeoHelper.HaversineDistanceKm(prevLat, prevLng, item.Lat, item.Lng);
            prevLat = item.Lat;
            prevLng = item.Lng;
        }

        var remaining = new List<(OrderRecord Order, double Lat, double Lng)>(withCoords);
        var stops = new List<RouteStopDto>();
        var curLat = agent.HubLat;
        var curLng = agent.HubLng;
        double optimizedKm = 0;
        double clockMinutes = 9 * 60;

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
            var legKm = Math.Round(bestDist, 2);
            optimizedKm += legKm;

            clockMinutes += (legKm / 22.0) * 60.0 + 6.0;
            var eta = FormatEta(clockMinutes);

            stops.Add(new RouteStopDto
            {
                Id = next.Order.Id,
                OrderCode = next.Order.OrderCode,
                CustomerName = next.Order.CustomerName,
                WhatsappNumber = next.Order.WhatsappNumber,
                ContactPhone = next.Order.ContactPhone,
                Address = next.Order.Address,
                AreaName = next.Order.AreaName,
                Pincode = next.Order.Pincode,
                Landmark = next.Order.Landmark,
                CanSize = next.Order.CanSize,
                CanCount = next.Order.CanCount,
                TotalAmount = next.Order.TotalAmount,
                PaymentMode = next.Order.PaymentMode,
                PaymentStatus = next.Order.PaymentStatus,
                Status = next.Order.Status,
                Lat = next.Lat,
                Lng = next.Lng,
                Sequence = stops.Count + 1,
                DistanceFromPrevKm = legKm,
                Eta = eta,
            });

            curLat = next.Lat;
            curLng = next.Lng;
        }

        var optRounded = Math.Round(optimizedKm, 2);
        var unoptRounded = Math.Round(unoptimizedKm, 2);

        return new AgentRoutePlanDto
        {
            AgentId = agent.Id,
            AgentName = agent.Name,
            VehicleInfo = agent.VehicleInfo,
            HubLat = agent.HubLat,
            HubLng = agent.HubLng,
            TotalStops = stops.Count,
            TotalCans = stops.Sum(s => s.CanCount),
            OptimizedKm = optRounded,
            UnoptimizedKm = unoptRounded,
            KmSaved = Math.Round(Math.Max(0, unoptRounded - optRounded), 2),
            Stops = stops,
        };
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
