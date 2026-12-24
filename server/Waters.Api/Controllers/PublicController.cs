using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/public")]
public sealed class PublicController : ControllerBase
{
    private readonly IWatersRepository _repo;

    public PublicController(IWatersRepository repo)
    {
        _repo = repo;
    }

    [HttpGet("catalog")]
    public async Task<IActionResult> GetCatalog()
    {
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

        var products = new[]
        {
            new
            {
                id = "20l-jar",
                canSize = "20L Can",
                title = "20 L Packaged Drinking Water",
                volumeBadge = "20 L",
                packBadge = "1 Jar",
                category = "returnable",
                isReturnable = true,
                price = ResolvePrice("20L Can", "20L"),
                inStock = ResolveAvailability("20L"),
            },
            new
            {
                id = "10l-jar",
                canSize = "10L Can",
                title = "10 L Packaged Drinking Water",
                volumeBadge = "10 L",
                packBadge = "1 Jar",
                category = "returnable",
                isReturnable = true,
                price = ResolvePrice("10L Can", "10L"),
                inStock = ResolveAvailability("10L"),
            },
            new
            {
                id = "5l-jar",
                canSize = "5L Jar",
                title = "5 L Packaged Drinking Water",
                volumeBadge = "5 L",
                packBadge = "1 Jar",
                category = "carry",
                isReturnable = false,
                price = ResolvePrice("5L Jar", "5L"),
                inStock = ResolveAvailability("5L"),
            },
            new
            {
                id = "1l-case",
                canSize = "1L Case (12)",
                title = "1 L Packaged Drinking Water",
                volumeBadge = "1 L",
                packBadge = "12 Pack",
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
                volumeBadge = "500 ml",
                packBadge = "24 Pack",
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
                volumeBadge = "300 ml",
                packBadge = "24 Pack",
                category = "cases",
                isReturnable = false,
                price = ResolvePrice("300ml Case (24)", "300ml"),
                inStock = ResolveAvailability("300ml"),
            },
        };

        var zones = GeoHelper.ServiceLocations.Select(z => new
        {
            area = z.Area,
            pincode = z.Pincode,
        });

        return Ok(new { products, zones });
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

        var sanitized = rows.Select(o =>
        {
            var partnerFirstName = string.IsNullOrWhiteSpace(o.AgentName)
                ? null
                : o.AgentName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();

            return new
            {
                order_code = o.OrderCode,
                status = o.Status,
                order_type = o.OrderType,
                can_size = o.CanSize,
                can_count = o.CanCount,
                area_name = o.AreaName,
                pincode = o.Pincode,
                preferred_date = o.PreferredDate,
                preferred_time = o.PreferredTime,
                eta_time = o.EtaTime,
                total_amount = o.TotalAmount,
                payment_mode = o.PaymentMode,
                payment_status = o.PaymentStatus,
                invoice_number = o.InvoiceNumber,
                partner_name = partnerFirstName,
                partner_vehicle = o.AgentVehicle,
                booked_at = o.BookedAt,
                updated_at = o.UpdatedAt,
                delivered_at = o.DeliveredAt,
            };
        });

        return Ok(new { data = sanitized });
    }
}
