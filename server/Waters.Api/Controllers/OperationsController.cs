using Microsoft.AspNetCore.Mvc;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api")]
public sealed class OperationsController : ControllerBase
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly IRealtimeNotifier _realtime;

    private static readonly HashSet<string> ValidExpenseCategories = new(StringComparer.OrdinalIgnoreCase)
    {
        "fuel", "wages", "maintenance", "electricity", "rent", "packaging", "other",
    };

    public OperationsController(NpgsqlDataSource dataSource, IRealtimeNotifier realtime)
    {
        _dataSource = dataSource;
        _realtime = realtime;
    }

    // --- Operating Expenses & Net Profit ---

    [HttpGet("finance/expenses")]
    public async Task<IActionResult> GetExpenses([FromQuery] string? month = null)
    {
        var targetMonth = string.IsNullOrWhiteSpace(month)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM")
            : month.Trim();

        await using var conn = await _dataSource.OpenConnectionAsync();

        var items = new List<object>();
        double totalExpenses = 0;
        var byCategory = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

        await using (var cmd = new NpgsqlCommand("""
            SELECT id, TO_CHAR(expense_date, 'YYYY-MM-DD') AS expense_date, category, amount, notes, created_at
            FROM daily_expenses
            WHERE TO_CHAR(expense_date, 'YYYY-MM') = @month
            ORDER BY expense_date DESC, id DESC
            LIMIT 200
            """, conn))
        {
            cmd.Parameters.AddWithValue("month", targetMonth);
            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                var cat = reader.GetString(2);
                var amt = reader.GetDouble(3);
                totalExpenses += amt;
                byCategory[cat] = byCategory.GetValueOrDefault(cat, 0) + amt;

                items.Add(new
                {
                    id = reader.GetInt64(0),
                    expense_date = reader.GetString(1),
                    category = cat,
                    amount = amt,
                    notes = reader.GetString(4),
                    created_at = reader.GetDateTime(5).ToString("O"),
                });
            }
        }

        double monthRevenue = 0;
        await using (var revCmd = new NpgsqlCommand("""
            SELECT COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status <> 'cancelled'
              AND TO_CHAR(booked_at, 'YYYY-MM') = @month
            """, conn))
        {
            revCmd.Parameters.AddWithValue("month", targetMonth);
            monthRevenue = Convert.ToDouble(await revCmd.ExecuteScalarAsync() ?? 0);
        }

        double monthProcurement = 0;
        await using (var poCmd = new NpgsqlCommand("""
            SELECT COALESCE(SUM(total_cost), 0)
            FROM supplier_orders
            WHERE status = 'received'
              AND TO_CHAR(COALESCE(received_at, created_at), 'YYYY-MM') = @month
            """, conn))
        {
            poCmd.Parameters.AddWithValue("month", targetMonth);
            monthProcurement = Convert.ToDouble(await poCmd.ExecuteScalarAsync() ?? 0);
        }

        var netProfit = Math.Round(monthRevenue - monthProcurement - totalExpenses, 2);

        return Ok(new
        {
            month = targetMonth,
            summary = new
            {
                monthRevenue = Math.Round(monthRevenue, 2),
                monthProcurement = Math.Round(monthProcurement, 2),
                totalExpenses = Math.Round(totalExpenses, 2),
                netProfit,
            },
            byCategory = byCategory.OrderByDescending(k => k.Value)
                .Select(k => new { category = k.Key, amount = Math.Round(k.Value, 2) }),
            items,
        });
    }

    public sealed class CreateExpenseRequest
    {
        public string? ExpenseDate { get; set; }
        public string? Category { get; set; }
        public double Amount { get; set; }
        public string? Notes { get; set; }
    }

    [HttpPost("finance/expenses")]
    public async Task<IActionResult> CreateExpense([FromBody] CreateExpenseRequest? body)
    {
        if (body is null || body.Amount <= 0)
            return BadRequest(new { error = "Expense amount must be greater than zero." });

        var category = (body.Category ?? "other").Trim().ToLowerInvariant();
        if (!ValidExpenseCategories.Contains(category))
            return BadRequest(new { error = "Invalid category. Use fuel, wages, maintenance, electricity, rent, packaging, or other." });

        var expDate = DateOnly.TryParse(body.ExpenseDate, out var parsed)
            ? parsed
            : DateOnly.FromDateTime(DateTime.UtcNow);

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO daily_expenses (expense_date, category, amount, notes)
            VALUES (@date, @cat, @amt, @notes)
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("date", expDate);
        cmd.Parameters.AddWithValue("cat", category);
        cmd.Parameters.AddWithValue("amt", Math.Round(body.Amount, 2));
        cmd.Parameters.AddWithValue("notes", (body.Notes ?? string.Empty).Trim());

        var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        await _realtime.NotifyDataUpdatedAsync("finance");
        return StatusCode(201, new { id });
    }

    [HttpDelete("finance/expenses/{id:long}")]
    public async Task<IActionResult> DeleteExpense(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM daily_expenses WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        var affected = await cmd.ExecuteNonQueryAsync();
        if (affected == 0)
            return NotFound(new { error = "Expense not found." });

        await _realtime.NotifyDataUpdatedAsync("finance");
        return Ok(new { deleted = true, id });
    }

    // --- Service Zones (Normalized Pincode & Delivery Fee Master) ---

    [HttpGet("zones")]
    public async Task<IActionResult> GetZones([FromQuery] bool activeOnly = false)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var sql = activeOnly
            ? "SELECT id, area_name, pincode, delivery_fee, min_order_qty, lat, lng, active FROM service_zones WHERE active = TRUE ORDER BY area_name"
            : "SELECT id, area_name, pincode, delivery_fee, min_order_qty, lat, lng, active FROM service_zones ORDER BY active DESC, area_name";

        var zones = new List<object>();
        await using var cmd = new NpgsqlCommand(sql, conn);
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            zones.Add(new
            {
                id = reader.GetInt64(0),
                area_name = reader.GetString(1),
                pincode = reader.GetString(2),
                delivery_fee = reader.GetDouble(3),
                min_order_qty = reader.GetInt32(4),
                lat = reader.GetDouble(5),
                lng = reader.GetDouble(6),
                active = reader.GetBoolean(7),
            });
        }

        return Ok(new { data = zones });
    }

    public sealed class CreateZoneRequest
    {
        public string? AreaName { get; set; }
        public string? Pincode { get; set; }
        public double DeliveryFee { get; set; }
        public int MinOrderQty { get; set; } = 1;
    }

    [HttpPost("zones")]
    public async Task<IActionResult> CreateZone([FromBody] CreateZoneRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.AreaName) || string.IsNullOrWhiteSpace(body.Pincode))
            return BadRequest(new { error = "Area name and pincode are required." });

        var pincode = body.Pincode.Trim();
        var area = body.AreaName.Trim();
        var coords = GeoHelper.ResolveCoordinates(area, pincode);

        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO service_zones (area_name, pincode, delivery_fee, min_order_qty, lat, lng, active)
                VALUES (@area, @pin, @fee, @minQty, @lat, @lng, TRUE)
                RETURNING id
                """, conn);
            cmd.Parameters.AddWithValue("area", area);
            cmd.Parameters.AddWithValue("pin", pincode);
            cmd.Parameters.AddWithValue("fee", Math.Max(0, body.DeliveryFee));
            cmd.Parameters.AddWithValue("minQty", Math.Max(1, body.MinOrderQty));
            cmd.Parameters.AddWithValue("lat", coords.Lat);
            cmd.Parameters.AddWithValue("lng", coords.Lng);

            var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
            await _realtime.NotifyDataUpdatedAsync("zones");
            return StatusCode(201, new { id });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict(new { error = "A service zone with this pincode already exists." });
        }
    }

    [HttpPatch("zones/{id:long}/toggle")]
    public async Task<IActionResult> ToggleZone(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE service_zones
            SET active = NOT active
            WHERE id = @id
            RETURNING active
            """, conn);
        cmd.Parameters.AddWithValue("id", id);
        var res = await cmd.ExecuteScalarAsync();
        if (res is null)
            return NotFound(new { error = "Service zone not found." });

        await _realtime.NotifyDataUpdatedAsync("zones");
        return Ok(new { id, active = Convert.ToBoolean(res) });
    }

    [HttpDelete("zones/{id:long}")]
    public async Task<IActionResult> DeleteZone(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM service_zones WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        var affected = await cmd.ExecuteNonQueryAsync();
        if (affected == 0)
            return NotFound(new { error = "Service zone not found." });

        await _realtime.NotifyDataUpdatedAsync("zones");
        return Ok(new { deleted = true, id });
    }

    // --- Immutable Empty Can & Deposit Audit Ledger ---

    [HttpGet("customers/{id:long}/can-ledger")]
    public async Task<IActionResult> GetCustomerCanLedger(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var entries = new List<object>();

        await using var cmd = new NpgsqlCommand("""
            SELECT l.id, l.event_type, l.cans_delta, l.deposit_delta, l.balance_after, l.notes, l.created_at, o.order_code
            FROM empty_can_ledger l
            LEFT JOIN orders o ON o.id = l.order_id
            WHERE l.customer_id = @cid
            ORDER BY l.created_at DESC, l.id DESC
            LIMIT 100
            """, conn);
        cmd.Parameters.AddWithValue("cid", id);

        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            entries.Add(new
            {
                id = reader.GetInt64(0),
                event_type = reader.GetString(1),
                cans_delta = reader.GetInt32(2),
                deposit_delta = reader.GetDouble(3),
                balance_after = reader.GetInt32(4),
                notes = reader.GetString(5),
                created_at = reader.GetDateTime(6).ToString("O"),
                order_code = reader.IsDBNull(7) ? null : reader.GetString(7),
            });
        }

        return Ok(new { data = entries });
    }
}
