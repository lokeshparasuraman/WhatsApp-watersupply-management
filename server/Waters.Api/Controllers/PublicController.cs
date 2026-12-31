using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/public")]
public sealed class PublicController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly NpgsqlDataSource _dataSource;
    private readonly IMemoryCache _cache;
    private readonly IHttpClientFactory _httpClientFactory;

    public PublicController(
        IWatersRepository repo,
        NpgsqlDataSource dataSource,
        IMemoryCache cache,
        IHttpClientFactory httpClientFactory)
    {
        _repo = repo;
        _dataSource = dataSource;
        _cache = cache;
        _httpClientFactory = httpClientFactory;
    }

    [HttpGet("catalog")]
    public async Task<IActionResult> GetCatalog()
    {
        Response.Headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60";
        if (_cache.TryGetValue(LiveCacheKeys.PublicCatalog, out object? cached) && cached is not null)
        {
            return Ok(cached);
        }
        IReadOnlyList<StockItemRecord> stockItems = Array.Empty<StockItemRecord>();
        try
        {
            var (items, _, _) = await _repo.GetStockDashboardAsync();
            stockItems = items;
        }
        catch
        {
            // Fall back cleanly to standard catalog pricing if stock query fails
        }

        var zones = new List<object>();
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var zCmd = new NpgsqlCommand(
                "SELECT area_name, pincode, delivery_fee, min_order_qty FROM service_zones WHERE active = TRUE ORDER BY area_name",
                conn);
            await using var reader = await zCmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                zones.Add(new
                {
                    area = reader.GetString(0),
                    pincode = reader.GetString(1),
                    deliveryFee = reader.GetDouble(2),
                    minOrderQty = reader.GetInt32(3),
                });
            }
        }
        catch
        {
            // Fallback handled below
        }

        if (zones.Count == 0)
        {
            zones.AddRange(GeoHelper.ServiceLocations.Select(z => new
            {
                area = z.Area,
                pincode = z.Pincode,
                deliveryFee = 0.0,
                minOrderQty = 1,
            }));
        }

        double ResolvePrice(string canSize, string fallbackKeyword)
        {
            var match = stockItems.FirstOrDefault(i =>
                i.SellingPrice > 0 &&
                (i.ItemName.Contains(canSize, StringComparison.OrdinalIgnoreCase) ||
                 i.ItemName.Contains(fallbackKeyword, StringComparison.OrdinalIgnoreCase)));
            return match is not null ? match.SellingPrice : PricingHelper.GetCanUnitPrice(canSize);
        }

        bool ResolveAvailability(string fallbackKeyword)
        {
            if (stockItems.Count == 0) return true;
            var match = stockItems.FirstOrDefault(i =>
                i.ItemName.Contains(fallbackKeyword, StringComparison.OrdinalIgnoreCase));
            return match is null || match.QuantityOnHand > 0;
        }

        var products = stockItems.Count > 0
            ? stockItems
                .OrderBy(i => i.Id)
                .Select(i =>
                {
                    var lower = i.ItemName.ToLowerInvariant();
                    var isReturnable = i.IsReturnable || lower.Contains("20l") || lower.Contains("20 l");
                    var image = lower.Contains("300ml") || lower.Contains("300 ml")
                        ? "/products/ss-300ml.jpg"
                        : lower.Contains("500ml") || lower.Contains("500 ml")
                            ? "/products/ss-500ml.jpg"
                            : lower.Contains("1l") || lower.Contains("1 l")
                                ? "/products/ss-1l.jpg"
                                : lower.Contains("2l") || lower.Contains("2 l")
                                    ? "/products/ss-2l.jpg"
                                    : lower.Contains("5l") || lower.Contains("5 l")
                                        ? "/products/ss-5l.jpg"
                                        : lower.Contains("10l") || lower.Contains("10 l")
                                            ? "/products/ss-10l.jpg"
                                            : "/products/ss-20l.jpg";

                    var volBadge = lower.Contains("300ml") || lower.Contains("300 ml")
                        ? "300 ml"
                        : lower.Contains("500ml") || lower.Contains("500 ml")
                            ? "500 ml"
                            : lower.Contains("20l") || lower.Contains("20 l")
                                ? "20 L"
                                : lower.Contains("10l") || lower.Contains("10 l")
                                    ? "10 L"
                                    : lower.Contains("5l") || lower.Contains("5 l")
                                        ? "5 L"
                                        : lower.Contains("2l") || lower.Contains("2 l")
                                            ? "2 L"
                                            : lower.Contains("1l") || lower.Contains("1 l")
                                                ? "1 L"
                                                : i.Unit;

                    var packBadge = lower.Contains("300ml") || lower.Contains("300 ml")
                        ? "24 Bottles"
                        : lower.Contains("500ml") || lower.Contains("500 ml")
                            ? "24 Bottles"
                            : lower.Contains("1l") || lower.Contains("1 l")
                                ? "12 Bottles"
                                : lower.Contains("2l") || lower.Contains("2 l")
                                    ? "9 Bottles"
                                    : lower.Contains("20l") || lower.Contains("20 l")
                                        ? "1 Jar"
                                        : (string.IsNullOrWhiteSpace(i.Unit) ? "Unit" : i.Unit);

                    return new
                    {
                        id = $"stock-{i.Id}",
                        canSize = i.ItemName,
                        title = i.ItemName,
                        image,
                        volumeBadge = volBadge,
                        packBadge,
                        category = isReturnable ? "returnable" : "cases",
                        isReturnable,
                        price = i.SellingPrice > 0 ? i.SellingPrice : PricingHelper.GetCanUnitPrice(i.ItemName),
                        inStock = i.QuantityOnHand > 0,
                    };
                })
                .ToArray()
            : new[]
            {
                new
                {
                    id = "20l-jar",
                    canSize = "20L Can",
                    title = "20 L Packaged Drinking Water",
                    image = "/products/ss-20l.jpg",
                    volumeBadge = "20 L",
                    packBadge = "1 Jar",
                    category = "returnable",
                    isReturnable = true,
                    price = ResolvePrice("20L Can", "20L"),
                    inStock = ResolveAvailability("20L"),
                },
                new
                {
                    id = "2l-case",
                    canSize = "2L Case (9)",
                    title = "2 L Packaged Drinking Water",
                    image = "/products/ss-2l.jpg",
                    volumeBadge = "2 L",
                    packBadge = "9 Bottles",
                    category = "cases",
                    isReturnable = false,
                    price = ResolvePrice("2L Case (9)", "2L"),
                    inStock = ResolveAvailability("2L"),
                },
                new
                {
                    id = "1l-case",
                    canSize = "1L Case (12)",
                    title = "1 L Packaged Drinking Water",
                    image = "/products/ss-1l.jpg",
                    volumeBadge = "1 L",
                    packBadge = "12 Bottles",
                    category = "cases",
                    isReturnable = false,
                    price = ResolvePrice("1L Case (12)", "1L"),
                    inStock = ResolveAvailability("1L"),
                },
                new
                {
                    id = "500ml-case",
                    canSize = "500ml Case (24)",
                    title = "500 ml Packaged Drinking Water",
                    image = "/products/ss-500ml.jpg",
                    volumeBadge = "500 ml",
                    packBadge = "24 Bottles",
                    category = "cases",
                    isReturnable = false,
                    price = ResolvePrice("500ml Case (24)", "500ml"),
                    inStock = ResolveAvailability("500ml"),
                },
                new
                {
                    id = "300ml-case",
                    canSize = "300ml Case (24)",
                    title = "300 ml Packaged Drinking Water",
                    image = "/products/ss-300ml.jpg",
                    volumeBadge = "300 ml",
                    packBadge = "24 Bottles",
                    category = "cases",
                    isReturnable = false,
                    price = ResolvePrice("300ml Case (24)", "300ml"),
                    inStock = ResolveAvailability("300ml"),
                },
            };

        var payload = new { products, zones };
        _cache.Set(LiveCacheKeys.PublicCatalog, payload, TimeSpan.FromSeconds(30));
        Response.Headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60";
        return Ok(payload);
    }

    [HttpGet("track")]
    public async Task<IActionResult> TrackOrder([FromQuery] string? phone = null, [FromQuery] string? code = null)
    {
        if (string.IsNullOrWhiteSpace(phone) || !GeoHelper.TryNormalizeTenDigitPhone(phone, out var normalizedPhone))
        {
            return BadRequest(new { error = "Enter your registered 10-digit mobile number to track orders." });
        }

        var trimmedCode = string.IsNullOrWhiteSpace(code) ? null : code.Trim().ToUpperInvariant();
        var (rows, _) = await _repo.QueryOrdersAsync(new OrderQueryParams
        {
            Page = 1,
            Limit = 6,
            SortBy = "booked_at",
            SortDir = "desc",
            Phone = normalizedPhone,
            Search = trimmedCode,
        });

        var agentIds = rows
            .Where(o => o.AssignedAgentId is > 0)
            .Select(o => o.AssignedAgentId!.Value)
            .Distinct()
            .ToArray();

        var liveByAgent = new Dictionary<long, (double Lat, double Lng, string Source, double? SpeedKmh, double? Heading, string UpdatedAt)>();
        if (agentIds.Length > 0)
        {
            try
            {
                await using var conn = await _dataSource.OpenConnectionAsync();
                await using var gpsCmd = new NpgsqlCommand("""
                    SELECT id, current_lat, current_lng, location_source, location_speed_kmh, location_heading, location_updated_at
                    FROM delivery_agents
                    WHERE id = ANY(@ids)
                      AND current_lat IS NOT NULL
                      AND current_lng IS NOT NULL
                      AND location_updated_at IS NOT NULL
                    """, conn);
                gpsCmd.Parameters.AddWithValue("ids", agentIds);
                await using var reader = await gpsCmd.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    liveByAgent[reader.GetInt64(0)] = (
                        reader.GetDouble(1),
                        reader.GetDouble(2),
                        reader.IsDBNull(3) ? "partner_gps" : reader.GetString(3),
                        reader.IsDBNull(4) ? null : reader.GetDouble(4),
                        reader.IsDBNull(5) ? null : reader.GetDouble(5),
                        reader.GetFieldValue<DateTimeOffset>(6).ToString("O")
                    );
                }
            }
            catch
            {
                // Graceful fallback if GPS columns not yet populated
            }
        }

        var sanitized = rows.Select(o =>
        {
            var partnerFirstName = string.IsNullOrWhiteSpace(o.AgentName)
                ? null
                : o.AgentName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();

            object? liveLocation = null;
            var isLiveEligible = o.Status is OrderStatuses.Picked or OrderStatuses.InTransit or OrderStatuses.OutForDelivery or OrderStatuses.OrderMade;
            if (isLiveEligible && o.AssignedAgentId is > 0 && liveByAgent.TryGetValue(o.AssignedAgentId.Value, out var gps))
            {
                double? distanceKm = null;
                int? etaMins = null;
                if (o.Lat.HasValue && o.Lng.HasValue)
                {
                    distanceKm = Math.Round(GeoHelper.HaversineDistanceKm(gps.Lat, gps.Lng, o.Lat.Value, o.Lng.Value), 2);
                    var speed = gps.SpeedKmh is > 5 ? gps.SpeedKmh.Value : 24.0;
                    etaMins = Math.Max(2, (int)Math.Ceiling((distanceKm.Value / speed) * 60.0));
                }

                liveLocation = new
                {
                    lat = gps.Lat,
                    lng = gps.Lng,
                    source = gps.Source,
                    speed_kmh = gps.SpeedKmh,
                    heading = gps.Heading,
                    updated_at = gps.UpdatedAt,
                    distance_km = distanceKm,
                    eta_mins = etaMins,
                };
            }

            return new
            {
                order_code = o.OrderCode,
                status = o.Status,
                order_type = o.OrderType,
                can_size = o.CanSize,
                can_count = o.CanCount,
                area_name = o.AreaName,
                pincode = o.Pincode,
                dest_lat = o.Lat,
                dest_lng = o.Lng,
                preferred_date = o.PreferredDate,
                preferred_time = o.PreferredTime,
                eta_time = o.EtaTime,
                total_amount = o.TotalAmount,
                payment_mode = o.PaymentMode,
                payment_status = o.PaymentStatus,
                invoice_number = o.InvoiceNumber,
                partner_name = partnerFirstName,
                partner_vehicle = o.AgentVehicle,
                live_location = liveLocation,
                booked_at = o.BookedAt,
                updated_at = o.UpdatedAt,
                delivered_at = o.DeliveredAt,
            };
        });

        return Ok(new { data = sanitized });
    }

    [HttpGet("pincode/{pincode}")]
    public async Task<IActionResult> LookupPincode(string pincode, CancellationToken ct)
    {
        var clean = (pincode ?? string.Empty).Trim();
        if (clean.Length != 6 || !clean.All(char.IsDigit))
            return BadRequest(new { error = "Enter a valid 6-digit pincode." });

        var cacheKey = $"waters:pincode:{clean}";
        if (_cache.TryGetValue(cacheKey, out object? cached) && cached is not null)
            return Ok(cached);

        // Optional delivery fee / active flag from owner's service_zones (never hardcodes place names)
        var serviceable = true;
        var deliveryFee = 0.0;
        var minOrderQty = 1;
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync(ct);
            await using var cmd = new NpgsqlCommand(
                "SELECT delivery_fee, min_order_qty, active FROM service_zones WHERE pincode = @pin LIMIT 1",
                conn);
            cmd.Parameters.AddWithValue("pin", clean);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct))
            {
                deliveryFee = reader.GetDouble(0);
                minOrderQty = reader.GetInt32(1);
                serviceable = reader.GetBoolean(2);
            }
        }
        catch
        {
            // Continue with real-time India Post lookup
        }

        // Real-time lookup via official India Post API (all Indian pincodes, zero hardcoded data)
        try
        {
            var client = _httpClientFactory.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(6);
            using var resp = await client.GetAsync($"https://api.postalpincode.in/pincode/{clean}", ct);
            if (!resp.IsSuccessStatusCode)
                return NotFound(new { error = "Could not look up this pincode. Please enter area manually." });

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
            {
                var first = doc.RootElement[0];
                var status = first.TryGetProperty("Status", out var stEl) ? stEl.GetString() : null;
                if (string.Equals(status, "Success", StringComparison.OrdinalIgnoreCase) &&
                    first.TryGetProperty("PostOffice", out var poArr) &&
                    poArr.ValueKind == JsonValueKind.Array &&
                    poArr.GetArrayLength() > 0)
                {
                    var primaryTown = string.Empty;
                    var areas = new List<string>();
                    var city = string.Empty;
                    var state = string.Empty;

                    foreach (var po in poArr.EnumerateArray())
                    {
                        var name = po.TryGetProperty("Name", out var nEl) ? (nEl.GetString() ?? string.Empty).Trim() : string.Empty;
                        var branchType = po.TryGetProperty("BranchType", out var btEl) ? (btEl.GetString() ?? string.Empty).Trim() : string.Empty;

                        if (!string.IsNullOrEmpty(name))
                        {
                            if (string.IsNullOrEmpty(primaryTown) &&
                                (branchType.Contains("Sub Post Office", StringComparison.OrdinalIgnoreCase) ||
                                 branchType.Contains("Head Post Office", StringComparison.OrdinalIgnoreCase)))
                            {
                                primaryTown = name;
                            }
                            if (!areas.Contains(name, StringComparer.OrdinalIgnoreCase))
                                areas.Add(name);
                        }
                        if (string.IsNullOrEmpty(city) && po.TryGetProperty("District", out var dEl))
                            city = (dEl.GetString() ?? string.Empty).Trim();
                        if (string.IsNullOrEmpty(state) && po.TryGetProperty("State", out var sEl))
                            state = (sEl.GetString() ?? string.Empty).Trim();
                    }

                    // Put the main town (Sub/Head Post Office) first instead of random alphabetical branch
                    if (!string.IsNullOrEmpty(primaryTown))
                    {
                        areas.RemoveAll(a => string.Equals(a, primaryTown, StringComparison.OrdinalIgnoreCase));
                        areas.Insert(0, primaryTown);
                    }

                    var primaryArea = !string.IsNullOrEmpty(primaryTown) ? primaryTown : (areas.Count > 0 ? areas[0] : city);
                    var apiPayload = new
                    {
                        pincode = clean,
                        area = primaryArea,
                        city,
                        state,
                        areas = areas.Take(12).ToArray(),
                        serviceable,
                        deliveryFee,
                        minOrderQty,
                        source = "indiapost",
                    };
                    _cache.Set(cacheKey, apiPayload, TimeSpan.FromHours(24));
                    return Ok(apiPayload);
                }
            }
        }
        catch
        {
            // Return friendly message so user can type manually
        }

        return NotFound(new { error = "Pincode not found. You can enter your area manually." });
    }
}
