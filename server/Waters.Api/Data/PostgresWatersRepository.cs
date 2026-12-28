using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;
using Waters.Api.Models;

namespace Waters.Api.Data;

public sealed partial class PostgresWatersRepository : IWatersRepository
{
    private readonly NpgsqlDataSource _dataSource;

    private static readonly IReadOnlyDictionary<string, string> ValidSortColumns = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["booked_at"] = "o.booked_at",
        ["order_code"] = "o.id",
        ["preferred_date"] = "o.preferred_date",
    };

    public PostgresWatersRepository(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource;
    }

    // --- Orders ---

    public async Task<(List<OrderRecord> Rows, long Total)> QueryOrdersAsync(OrderQueryParams query)
    {
        var page = Math.Max(1, query.Page);
        var limit = Math.Min(100, Math.Max(1, query.Limit));
        var offset = (page - 1) * limit;

        var sortCol = ValidSortColumns.TryGetValue(query.SortBy ?? "booked_at", out var col) ? col : "o.booked_at";
        var sortDir = string.Equals(query.SortDir, "asc", StringComparison.OrdinalIgnoreCase) ? "ASC" : "DESC";

        var where = new List<string>();
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var countCmd = conn.CreateCommand();
        await using var listCmd = conn.CreateCommand();

        void AddParam(string name, object value)
        {
            countCmd.Parameters.AddWithValue(name, value);
            listCmd.Parameters.AddWithValue(name, value);
        }

        if (query.ActiveOnly)
        {
            where.Add("o.status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')");
        }
        else if (!string.IsNullOrEmpty(query.Status) && OrderStatuses.Valid.Contains(query.Status))
        {
            where.Add("o.status = @status");
            AddParam("status", query.Status);
        }

        if (query.OrderType is "home" or "commercial")
        {
            where.Add("o.order_type = @orderType");
            AddParam("orderType", query.OrderType);
        }

        if (query.OrderSource is "website" or "whatsapp" or "phone" or "subscription")
        {
            where.Add("o.order_source = @orderSource");
            AddParam("orderSource", query.OrderSource);
        }

        if (!string.IsNullOrWhiteSpace(query.Phone))
        {
            var phone = query.Phone.Trim();
            where.Add("(o.whatsapp_number = @phone OR o.contact_phone = @phone)");
            AddParam("phone", phone);
        }

        if (query.UnassignedOnly)
        {
            where.Add("o.assigned_agent_id IS NULL AND o.status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')");
        }
        else if (query.AssignedOnly)
        {
            where.Add("o.assigned_agent_id IS NOT NULL AND o.status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')");
        }
        else if (query.AgentId is > 0)
        {
            where.Add("o.assigned_agent_id = @agentId");
            AddParam("agentId", query.AgentId.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var search = query.Search.Trim();
            if (OrderCodeRegex().IsMatch(search))
            {
                where.Add("o.order_code = @exactCode");
                AddParam("exactCode", search.ToUpperInvariant());
            }
            else if (PincodeRegex().IsMatch(search))
            {
                where.Add("o.pincode = @exactPin");
                AddParam("exactPin", search);
            }
            else
            {
                where.Add("(o.order_code ILIKE @pattern OR o.customer_name ILIKE @pattern OR o.contact_phone ILIKE @pattern OR o.area_name ILIKE @pattern OR o.pincode ILIKE @pattern)");
                AddParam("pattern", $"%{search}%");
            }
        }

        var whereSql = where.Count > 0 ? $"WHERE {string.Join(" AND ", where)}" : string.Empty;

        countCmd.CommandText = $"SELECT COUNT(*) FROM orders o {whereSql}";
        var total = Convert.ToInt64(await countCmd.ExecuteScalarAsync() ?? 0);

        listCmd.CommandText = $"""
            SELECT o.*, a.name AS agent_name, a.phone AS agent_phone, a.vehicle_info AS agent_vehicle
            FROM orders o
            LEFT JOIN delivery_agents a ON a.id = o.assigned_agent_id
            {whereSql}
            ORDER BY {sortCol} {sortDir}, o.id {sortDir}
            LIMIT @limit OFFSET @offset
            """;
        listCmd.Parameters.AddWithValue("limit", limit);
        listCmd.Parameters.AddWithValue("offset", offset);

        var rows = new List<OrderRecord>();
        await using var reader = await listCmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            rows.Add(ReadOrder(reader, includeAgentColumns: true));
        }

        return (rows, total);
    }

    public async Task<OrderRecord?> GetOrderByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT o.*, a.name AS agent_name, a.phone AS agent_phone, a.vehicle_info AS agent_vehicle
            FROM orders o
            LEFT JOIN delivery_agents a ON a.id = o.assigned_agent_id
            WHERE o.id = @id
            """, conn);
        cmd.Parameters.AddWithValue("id", id);

        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadOrder(reader, includeAgentColumns: true) : null;
    }

    public async Task<OrderRecord?> GetLastOrderByWhatsappAsync(string whatsappNumber)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT * FROM orders WHERE whatsapp_number = @wa ORDER BY id DESC LIMIT 1", conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);

        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadOrder(reader, includeAgentColumns: false) : null;
    }

    public async Task<List<OrderRecord>> GetActiveOrdersByWhatsappAsync(string whatsappNumber, int limit = 5)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT * FROM orders
            WHERE whatsapp_number = @wa
              AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
            ORDER BY id DESC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<OrderRecord?> GetActiveOrderByWhatsappAndCodeAsync(string whatsappNumber, string orderCode)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT * FROM orders
            WHERE whatsapp_number = @wa AND order_code = @code
              AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
            LIMIT 1
            """, conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        cmd.Parameters.AddWithValue("code", orderCode);

        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadOrder(reader, includeAgentColumns: false) : null;
    }

    public async Task<List<OrderRecord>> GetOrdersByIdsAsync(IReadOnlyCollection<long> orderIds)
    {
        if (orderIds.Count == 0)
            return new List<OrderRecord>();

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM orders WHERE id = ANY(@ids)", conn);
        cmd.Parameters.AddWithValue("ids", orderIds.ToArray());

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<List<OrderRecord>> GetUnassignedActiveOrdersAsync(int limit)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT * FROM orders
            WHERE assigned_agent_id IS NULL
              AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
            ORDER BY preferred_date ASC, id ASC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<List<OrderRecord>> GetOrdersForClusteringAsync(string? date, bool includeAssigned, int limit = 300)
    {
        var where = new List<string> { "status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')" };
        if (!includeAssigned)
            where.Add("assigned_agent_id IS NULL");
        if (!string.IsNullOrWhiteSpace(date))
            where.Add("preferred_date = @prefDate");

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand($"""
            SELECT * FROM orders
            WHERE {string.Join(" AND ", where)}
            ORDER BY preferred_date ASC, id ASC
            LIMIT @limit
            """, conn);
        if (!string.IsNullOrWhiteSpace(date))
            cmd.Parameters.AddWithValue("prefDate", date);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<List<OrderRecord>> GetAgentOrdersAsync(long agentId, string? date, bool includeAllDates)
    {
        var where = new List<string> { "o.assigned_agent_id = @agentId", "o.status != 'cancelled'" };
        if (!includeAllDates && !string.IsNullOrWhiteSpace(date))
            where.Add("o.preferred_date = @prefDate");

        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand($"""
            SELECT o.*
            FROM orders o
            WHERE {string.Join(" AND ", where)}
            ORDER BY
              CASE o.status
                WHEN 'out_for_delivery' THEN 1
                WHEN 'in_transit' THEN 2
                WHEN 'picked' THEN 3
                WHEN 'order_made' THEN 4
                WHEN 'failed' THEN 5
                WHEN 'delivered' THEN 6
                ELSE 7
              END ASC,
              COALESCE(o.route_sequence, 9999) ASC,
              o.preferred_date ASC,
              o.id DESC
            LIMIT 200
            """, conn);
        cmd.Parameters.AddWithValue("agentId", agentId);
        if (!includeAllDates && !string.IsNullOrWhiteSpace(date))
            cmd.Parameters.AddWithValue("prefDate", date);

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<List<OrderRecord>> GetActiveOrdersForAgentOnDateAsync(long agentId, string date, int limit = 80)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT * FROM orders
            WHERE assigned_agent_id = @agentId
              AND preferred_date = @prefDate
              AND status NOT IN ('delivered', 'cancelled', 'failed')
            ORDER BY id ASC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("agentId", agentId);
        cmd.Parameters.AddWithValue("prefDate", date);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<OrderRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadOrder(reader, includeAgentColumns: false));
        return list;
    }

    public async Task<(long Id, string OrderCode)> CreateOrderAsync(OrderRecord order)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        if (string.IsNullOrWhiteSpace(order.OrderCode))
        {
            await using var seqCmd = new NpgsqlCommand("SELECT nextval('order_code_seq')", conn, tx);
            var nextNum = Convert.ToInt64(await seqCmd.ExecuteScalarAsync() ?? 100001);
            order.OrderCode = $"AQ-{nextNum}";
        }
        if (string.IsNullOrWhiteSpace(order.InvoiceNumber))
        {
            order.InvoiceNumber = PricingHelper.GenerateInvoiceNumber(order.OrderCode);
        }

        var bookedAt = DateTimeOffset.TryParse(order.BookedAt, out var b) ? b : DateTimeOffset.UtcNow;
        var updatedAt = DateTimeOffset.TryParse(order.UpdatedAt, out var u) ? u : bookedAt;

        // Ensure customer exists in the separate `customers` table and capture customer_id FK
        if (!order.CustomerId.HasValue && !string.IsNullOrWhiteSpace(order.WhatsappNumber))
        {
            await using var custCmd = new NpgsqlCommand("""
                INSERT INTO customers (whatsapp_number, name, address, area_name, pincode, landmark, lat, lng, created_at)
                VALUES (@wa, @name, @addr, @area, @pin, @land, @lat, @lng, NOW())
                ON CONFLICT (whatsapp_number) DO UPDATE SET
                  name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE customers.name END,
                  address = CASE WHEN EXCLUDED.address <> '' THEN EXCLUDED.address ELSE customers.address END,
                  area_name = CASE WHEN EXCLUDED.area_name <> '' THEN EXCLUDED.area_name ELSE customers.area_name END,
                  pincode = CASE WHEN EXCLUDED.pincode <> '' THEN EXCLUDED.pincode ELSE customers.pincode END,
                  landmark = CASE WHEN EXCLUDED.landmark <> '' THEN EXCLUDED.landmark ELSE customers.landmark END,
                  lat = COALESCE(EXCLUDED.lat, customers.lat),
                  lng = COALESCE(EXCLUDED.lng, customers.lng)
                RETURNING id
                """, conn, tx);
            custCmd.Parameters.AddWithValue("wa", order.WhatsappNumber);
            custCmd.Parameters.AddWithValue("name", order.CustomerName);
            custCmd.Parameters.AddWithValue("addr", order.Address);
            custCmd.Parameters.AddWithValue("area", order.AreaName);
            custCmd.Parameters.AddWithValue("pin", order.Pincode);
            custCmd.Parameters.AddWithValue("land", order.Landmark);
            custCmd.Parameters.AddWithValue("lat", (object?)order.Lat ?? DBNull.Value);
            custCmd.Parameters.AddWithValue("lng", (object?)order.Lng ?? DBNull.Value);
            order.CustomerId = Convert.ToInt64(await custCmd.ExecuteScalarAsync() ?? 0);
        }

        await using var cmd = new NpgsqlCommand("""
            INSERT INTO orders (
                order_code, order_type, customer_id, whatsapp_number, contact_phone, customer_name,
                can_size, can_count, festival_name, people_count,
                address, area_name, pincode, landmark, lat, lng,
                preferred_date, preferred_time, status, booked_at, updated_at,
                unit_price, total_amount, payment_mode, payment_status, invoice_number, order_source
            ) VALUES (
                @code, @type, @customerId, @wa, @contact, @name,
                @size, @count, @fest, @people,
                @addr, @area, @pin, @land, @lat, @lng,
                @prefDate, @prefTime, @status, @booked, @updated,
                @unitPrice, @total, @payMode, @payStatus, @inv, @source
            )
            RETURNING id
            """, conn, tx);

        cmd.Parameters.AddWithValue("code", order.OrderCode);
        cmd.Parameters.AddWithValue("type", order.OrderType);
        cmd.Parameters.AddWithValue("customerId", (object?)order.CustomerId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("wa", order.WhatsappNumber);
        cmd.Parameters.AddWithValue("contact", order.ContactPhone);
        cmd.Parameters.AddWithValue("name", order.CustomerName);
        cmd.Parameters.AddWithValue("size", order.CanSize);
        cmd.Parameters.AddWithValue("count", order.CanCount);
        cmd.Parameters.AddWithValue("fest", (object?)order.FestivalName ?? DBNull.Value);
        cmd.Parameters.AddWithValue("people", (object?)order.PeopleCount ?? DBNull.Value);
        cmd.Parameters.AddWithValue("addr", order.Address);
        cmd.Parameters.AddWithValue("area", order.AreaName);
        cmd.Parameters.AddWithValue("pin", order.Pincode);
        cmd.Parameters.AddWithValue("land", order.Landmark);
        cmd.Parameters.AddWithValue("lat", (object?)order.Lat ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lng", (object?)order.Lng ?? DBNull.Value);
        cmd.Parameters.AddWithValue("prefDate", order.PreferredDate);
        cmd.Parameters.AddWithValue("prefTime", order.PreferredTime);
        cmd.Parameters.AddWithValue("status", order.Status);
        cmd.Parameters.AddWithValue("booked", bookedAt);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("unitPrice", order.UnitPrice);
        cmd.Parameters.AddWithValue("total", order.TotalAmount);
        cmd.Parameters.AddWithValue("payMode", order.PaymentMode);
        cmd.Parameters.AddWithValue("payStatus", order.PaymentStatus);
        cmd.Parameters.AddWithValue("inv", (object?)order.InvoiceNumber ?? DBNull.Value);
        cmd.Parameters.AddWithValue("source", order.OrderSource is "website" or "whatsapp" or "phone" or "subscription" ? order.OrderSource : "website");

        var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);

        if (order.CustomerId is > 0 && !string.IsNullOrWhiteSpace(order.Address))
        {
            await using var addrCmd = new NpgsqlCommand("""
                INSERT INTO customer_addresses (customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at)
                SELECT @cid,
                       COALESCE(NULLIF(@addrLabel, ''), CASE WHEN NOT EXISTS (SELECT 1 FROM customer_addresses WHERE customer_id = @cid) THEN 'Home' ELSE 'Saved' END),
                       @addr, @area, @pin, @land, @lat, @lng,
                       NOT EXISTS (SELECT 1 FROM customer_addresses WHERE customer_id = @cid),
                       NOW(), NOW()
                WHERE NOT EXISTS (
                    SELECT 1 FROM customer_addresses
                    WHERE customer_id = @cid
                      AND LOWER(TRIM(address)) = LOWER(TRIM(@addr))
                      AND TRIM(pincode) = TRIM(@pin)
                )
                """, conn, tx);
            addrCmd.Parameters.AddWithValue("cid", order.CustomerId.Value);
            addrCmd.Parameters.AddWithValue("addrLabel", (order.AddressLabel ?? string.Empty).Trim());
            addrCmd.Parameters.AddWithValue("addr", order.Address.Trim());
            addrCmd.Parameters.AddWithValue("area", order.AreaName.Trim());
            addrCmd.Parameters.AddWithValue("pin", order.Pincode.Trim());
            addrCmd.Parameters.AddWithValue("land", order.Landmark.Trim());
            addrCmd.Parameters.AddWithValue("lat", (object?)order.Lat ?? DBNull.Value);
            addrCmd.Parameters.AddWithValue("lng", (object?)order.Lng ?? DBNull.Value);
            await addrCmd.ExecuteNonQueryAsync();
        }

        await tx.CommitAsync();
        order.Id = id;
        return (id, order.OrderCode);
    }

    public async Task UpdateOrderAsync(OrderRecord order)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET order_type = @type, customer_name = @name, contact_phone = @contact,
                can_size = @size, can_count = @count, festival_name = @fest, people_count = @people,
                address = @addr, area_name = @area, pincode = @pin, landmark = @land,
                lat = @lat, lng = @lng, preferred_date = @prefDate, preferred_time = @prefTime,
                payment_mode = @payMode, unit_price = @unitPrice, total_amount = @total, updated_at = @updated
            WHERE id = @id
            """, conn);

        cmd.Parameters.AddWithValue("type", order.OrderType);
        cmd.Parameters.AddWithValue("name", order.CustomerName);
        cmd.Parameters.AddWithValue("contact", order.ContactPhone);
        cmd.Parameters.AddWithValue("size", order.CanSize);
        cmd.Parameters.AddWithValue("count", order.CanCount);
        cmd.Parameters.AddWithValue("fest", (object?)order.FestivalName ?? DBNull.Value);
        cmd.Parameters.AddWithValue("people", (object?)order.PeopleCount ?? DBNull.Value);
        cmd.Parameters.AddWithValue("addr", order.Address);
        cmd.Parameters.AddWithValue("area", order.AreaName);
        cmd.Parameters.AddWithValue("pin", order.Pincode);
        cmd.Parameters.AddWithValue("land", order.Landmark);
        cmd.Parameters.AddWithValue("lat", (object?)order.Lat ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lng", (object?)order.Lng ?? DBNull.Value);
        cmd.Parameters.AddWithValue("prefDate", order.PreferredDate);
        cmd.Parameters.AddWithValue("prefTime", order.PreferredTime);
        cmd.Parameters.AddWithValue("payMode", order.PaymentMode);
        cmd.Parameters.AddWithValue("unitPrice", order.UnitPrice);
        cmd.Parameters.AddWithValue("total", order.TotalAmount);
        cmd.Parameters.AddWithValue("updated", DateTimeOffset.UtcNow);
        cmd.Parameters.AddWithValue("id", order.Id);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task AssignOrderAsync(long orderId, long agentId, string method, DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET assigned_agent_id = @agentId, assignment_method = @method, updated_at = @updated
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("agentId", agentId);
        cmd.Parameters.AddWithValue("method", method);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("id", orderId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task BulkUpdateAssignmentsAsync(
        IEnumerable<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)> updates,
        DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        foreach (var u in updates)
        {
            await using var cmd = new NpgsqlCommand("""
                UPDATE orders
                SET assigned_agent_id = @agentId,
                    assignment_method = @method,
                    route_sequence = COALESCE(@seq, route_sequence),
                    eta_time = COALESCE(@eta, eta_time),
                    updated_at = @updated
                WHERE id = @id
                """, conn, tx);
            cmd.Parameters.AddWithValue("agentId", u.AgentId);
            cmd.Parameters.AddWithValue("method", u.Method);
            cmd.Parameters.AddWithValue("seq", (object?)u.RouteSequence ?? DBNull.Value);
            cmd.Parameters.AddWithValue("eta", (object?)u.EtaTime ?? DBNull.Value);
            cmd.Parameters.AddWithValue("updated", updatedAt);
            cmd.Parameters.AddWithValue("id", u.OrderId);
            await cmd.ExecuteNonQueryAsync();
        }

        await tx.CommitAsync();
    }

    public async Task UpdateOrderStatusAsync(
        long orderId,
        string status,
        DateTimeOffset updatedAt,
        DateTimeOffset? deliveredAt,
        int? emptyCansReturned,
        double? cashCollected,
        string paymentStatus,
        string? failureReason)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET status = @status,
                updated_at = @updated,
                delivered_at = COALESCE(@delivered, delivered_at),
                empty_cans_returned = COALESCE(@emptyCans, empty_cans_returned),
                cash_collected = COALESCE(@cash, cash_collected),
                payment_status = @payStatus,
                failure_reason = COALESCE(@reason, failure_reason)
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("status", status);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("delivered", (object?)deliveredAt ?? DBNull.Value);
        cmd.Parameters.AddWithValue("emptyCans", (object?)emptyCansReturned ?? DBNull.Value);
        cmd.Parameters.AddWithValue("cash", (object?)cashCollected ?? DBNull.Value);
        cmd.Parameters.AddWithValue("payStatus", paymentStatus);
        cmd.Parameters.AddWithValue("reason", (object?)failureReason ?? DBNull.Value);
        cmd.Parameters.AddWithValue("id", orderId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task UpdateOrderPaymentAsync(
        long orderId,
        string paymentStatus,
        string paymentMode,
        double cashCollected,
        DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET payment_status = @payStatus,
                payment_mode = @payMode,
                cash_collected = @cash,
                updated_at = @updated
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("payStatus", paymentStatus);
        cmd.Parameters.AddWithValue("payMode", paymentMode);
        cmd.Parameters.AddWithValue("cash", cashCollected);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("id", orderId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task RescheduleOrderAsync(
        long orderId,
        string preferredDate,
        string? preferredTime,
        string? reason,
        bool reopenIfFailed,
        DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET preferred_date = @prefDate,
                preferred_time = COALESCE(@prefTime, preferred_time),
                status = CASE WHEN @reopen AND status = 'failed' THEN 'order_made' ELSE status END,
                failure_reason = COALESCE(@reason, failure_reason),
                route_sequence = NULL,
                eta_time = NULL,
                updated_at = @updated
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("prefDate", preferredDate);
        cmd.Parameters.AddWithValue("prefTime", string.IsNullOrWhiteSpace(preferredTime) ? DBNull.Value : preferredTime.Trim());
        cmd.Parameters.AddWithValue("reopen", reopenIfFailed);
        cmd.Parameters.AddWithValue("reason", string.IsNullOrWhiteSpace(reason) ? DBNull.Value : reason.Trim());
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("id", orderId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task CancelOrderAsync(long orderId, string reason, DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE orders
            SET status = 'cancelled', failure_reason = @reason, updated_at = @updated
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("reason", reason);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        cmd.Parameters.AddWithValue("id", orderId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<bool> DeleteOrderAsync(long orderId)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM orders WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", orderId);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<int> DeleteOrdersAsync(string scope)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var sql = scope == "cancelled" ? "DELETE FROM orders WHERE status = 'cancelled'" : "DELETE FROM orders";
        await using var cmd = new NpgsqlCommand(sql, conn);
        return await cmd.ExecuteNonQueryAsync();
    }

    public async Task<OrderStatsResponse> GetOrderStatsAsync()
    {
        var sw = Stopwatch.StartNew();
        await using var conn = await _dataSource.OpenConnectionAsync();

        var stats = new OrderStatsResponse();
        await using (var cmd = new NpgsqlCommand("""
            SELECT
              COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery') THEN 1 ELSE 0 END), 0) AS active_now,
              COALESCE(SUM(CASE WHEN assigned_agent_id IS NULL AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery') THEN 1 ELSE 0 END), 0) AS unassigned,
              COALESCE(SUM(CASE WHEN assigned_agent_id IS NOT NULL AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery') THEN 1 ELSE 0 END), 0) AS assigned,
              COALESCE(SUM(CASE WHEN status = 'order_made' THEN 1 ELSE 0 END), 0) AS order_made,
              COALESCE(SUM(CASE WHEN status = 'picked' THEN 1 ELSE 0 END), 0) AS picked,
              COALESCE(SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END), 0) AS in_transit,
              COALESCE(SUM(CASE WHEN status = 'out_for_delivery' THEN 1 ELSE 0 END), 0) AS out_for_delivery,
              COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
              COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_orders,
              COALESCE(SUM(CASE WHEN order_type = 'home' THEN 1 ELSE 0 END), 0) AS home_orders,
              COALESCE(SUM(CASE WHEN order_type = 'commercial' THEN 1 ELSE 0 END), 0) AS commercial_orders
            FROM orders
            """, conn))
        await using (var reader = await cmd.ExecuteReaderAsync())
        {
            if (await reader.ReadAsync())
            {
                stats.Total = reader.GetInt64(0);
                stats.ActiveNow = reader.GetInt64(1);
                stats.Unassigned = reader.GetInt64(2);
                stats.Assigned = reader.GetInt64(3);
                stats.OrderMade = reader.GetInt64(4);
                stats.Picked = reader.GetInt64(5);
                stats.InTransit = reader.GetInt64(6);
                stats.OutForDelivery = reader.GetInt64(7);
                stats.Delivered = reader.GetInt64(8);
                stats.CancelledOrders = reader.GetInt64(9);
                stats.HomeOrders = reader.GetInt64(10);
                stats.CommercialOrders = reader.GetInt64(11);
            }
        }

        await using (var alertCmd = new NpgsqlCommand("SELECT COUNT(*) FROM customer_alerts WHERE status = 'open'", conn))
        {
            stats.OpenAlerts = Convert.ToInt64(await alertCmd.ExecuteScalarAsync() ?? 0);
        }

        stats.QueryTimeMs = Math.Round(sw.Elapsed.TotalMilliseconds, 2);
        return stats;
    }

    public async Task<RevenueResponse> GetRevenueAsync(string period)
    {
        var sw = Stopwatch.StartNew();
        var normalizedPeriod = period is "week" or "month" or "year" ? period : "day";
        var nowUtc = DateTimeOffset.UtcNow;
        var todayPrefix = nowUtc.ToString("yyyy-MM-dd");
        var monthPrefix = nowUtc.ToString("yyyy-MM");
        var yearPrefix = nowUtc.ToString("yyyy");

        await using var conn = await _dataSource.OpenConnectionAsync();

        var summary = new RevenueSummary();
        long totalValidOrders = 0;
        long deliveredOrders = 0;
        double grossRevenue = 0;

        await using (var cmd = new NpgsqlCommand("""
            SELECT
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') = @today THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') = @today THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY-MM') = @month THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY-MM') = @month THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY') = @year THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN to_char(booked_at AT TIME ZONE 'UTC', 'YYYY') = @year THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN payment_status != 'paid' THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(can_count), 0),
              COUNT(*),
              COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status != 'cancelled'
            """, conn))
        {
            cmd.Parameters.AddWithValue("today", todayPrefix);
            cmd.Parameters.AddWithValue("month", monthPrefix);
            cmd.Parameters.AddWithValue("year", yearPrefix);

            await using var reader = await cmd.ExecuteReaderAsync();
            if (await reader.ReadAsync())
            {
                summary.TodayRevenue = reader.GetDouble(0);
                summary.TodayOrders = reader.GetInt64(1);
                summary.MonthRevenue = reader.GetDouble(2);
                summary.MonthOrders = reader.GetInt64(3);
                summary.YearRevenue = reader.GetDouble(4);
                summary.YearOrders = reader.GetInt64(5);
                summary.PaidRevenue = reader.GetDouble(6);
                summary.PendingRevenue = reader.GetDouble(7);
                summary.TotalCansSold = reader.GetInt64(8);
                totalValidOrders = reader.GetInt64(9);
                deliveredOrders = reader.GetInt64(10);
                grossRevenue = reader.GetDouble(11);
            }
        }

        double procurementSpend = 0;
        await using (var poCmd = new NpgsqlCommand(
            "SELECT COALESCE(SUM(total_cost), 0) FROM supplier_orders WHERE status = 'received'", conn))
        {
            procurementSpend = Convert.ToDouble(await poCmd.ExecuteScalarAsync() ?? 0);
        }

        summary.AvgOrderValue = totalValidOrders > 0 ? Math.Round(grossRevenue / totalValidOrders, 2) : 0;
        summary.CollectionRatePct = grossRevenue > 0 ? Math.Round((summary.PaidRevenue / grossRevenue) * 100.0, 1) : 0;
        summary.DeliveredRatePct = totalValidOrders > 0 ? Math.Round((deliveredOrders / (double)totalValidOrders) * 100.0, 1) : 0;
        summary.ProcurementSpend = Math.Round(procurementSpend, 2);
        summary.EstimatedGrossProfit = Math.Round(grossRevenue - procurementSpend, 2);
        summary.GrossMarginPct = grossRevenue > 0 ? Math.Round(((grossRevenue - procurementSpend) / grossRevenue) * 100.0, 1) : 0;

        var fmt = normalizedPeriod switch
        {
            "week" => "IYYY-\"W\"IW",
            "month" => "YYYY-MM",
            "year" => "YYYY",
            _ => "YYYY-MM-DD",
        };
        var maxRows = normalizedPeriod switch
        {
            "day" => 14,
            "week" => 12,
            "month" => 12,
            _ => 6,
        };

        double avgUnitCost = 0;
        await using (var avgCostCmd = new NpgsqlCommand(
            "SELECT COALESCE(AVG(NULLIF(unit_cost, 0)), 0) FROM stock_items", conn))
        {
            avgUnitCost = Convert.ToDouble(await avgCostCmd.ExecuteScalarAsync() ?? 0);
        }

        var poCostByBucket = new Dictionary<string, double>(StringComparer.Ordinal);
        await using (var poBucketCmd = new NpgsqlCommand($"""
            SELECT to_char(COALESCE(received_at, created_at) AT TIME ZONE 'UTC', '{fmt}') AS bucket,
                   COALESCE(SUM(total_cost), 0)
            FROM supplier_orders
            WHERE status = 'received'
            GROUP BY bucket
            """, conn))
        await using (var r = await poBucketCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                poCostByBucket[r.GetString(0)] = r.GetDouble(1);
            }
        }

        var series = new List<RevenueBucket>();

        await using (var seriesCmd = new NpgsqlCommand($"""
            SELECT
              to_char(booked_at AT TIME ZONE 'UTC', '{fmt}') AS bucket,
              COUNT(*) AS orders,
              COALESCE(SUM(can_count), 0) AS cans,
              COALESCE(SUM(total_amount), 0) AS revenue,
              COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS paid_revenue
            FROM orders
            WHERE status != 'cancelled'
            GROUP BY bucket
            ORDER BY bucket DESC
            LIMIT @maxRows
            """, conn))
        {
            seriesCmd.Parameters.AddWithValue("maxRows", maxRows);
            await using var reader = await seriesCmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                var bucket = reader.GetString(0);
                var cans = reader.GetInt64(2);
                var rev = reader.GetDouble(3);
                var bucketCost = poCostByBucket.TryGetValue(bucket, out var poCost) && poCost > 0
                    ? Math.Round(poCost, 2)
                    : Math.Round(cans * avgUnitCost, 2);
                series.Add(new RevenueBucket
                {
                    Bucket = bucket,
                    Orders = reader.GetInt64(1),
                    Cans = cans,
                    Revenue = rev,
                    PaidRevenue = reader.GetDouble(4),
                    Cost = bucketCost,
                    Profit = Math.Round(rev - bucketCost, 2),
                });
            }
        }

        var profitLedger = new List<ProfitLedgerItem>();
        await using (var ledgerCmd = new NpgsqlCommand("""
            SELECT
              o.order_code,
              o.customer_name,
              o.can_count,
              o.total_amount,
              o.payment_mode,
              o.payment_status,
              o.booked_at,
              CASE
                WHEN o.payment_status = 'paid' THEN COALESCE(pt.paid_at, o.delivered_at, o.booked_at)
                ELSE NULL
              END AS paid_at
            FROM orders o
            LEFT JOIN LATERAL (
              SELECT MAX(created_at) AS paid_at
              FROM payment_transactions
              WHERE order_code = o.order_code AND amount > 0
            ) pt ON TRUE
            WHERE o.status != 'cancelled'
            ORDER BY o.booked_at DESC
            LIMIT 40
            """, conn))
        await using (var r = await ledgerCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                var cans = r.GetInt32(2);
                var rev = r.GetDouble(3);
                var cost = Math.Round(cans * avgUnitCost, 2);
                profitLedger.Add(new ProfitLedgerItem
                {
                    OrderCode = r.GetString(0),
                    CustomerName = r.GetString(1),
                    CanCount = cans,
                    Revenue = rev,
                    Cost = cost,
                    Profit = Math.Round(rev - cost, 2),
                    PaymentMode = r.GetString(4),
                    PaymentStatus = r.GetString(5),
                    BookedAt = r.GetFieldValue<DateTimeOffset>(6).ToUniversalTime().ToString("O"),
                    PaidAt = r.IsDBNull(7) ? null : r.GetFieldValue<DateTimeOffset>(7).ToUniversalTime().ToString("O"),
                });
            }
        }

        static double Pct(double part, double whole) => whole > 0 ? Math.Round((part / whole) * 100.0, 1) : 0;

        var channelSplit = new List<RevenueBreakdownItem>();
        await using (var chCmd = new NpgsqlCommand("""
            SELECT order_type, COUNT(*), COALESCE(SUM(can_count), 0), COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status != 'cancelled'
            GROUP BY order_type
            ORDER BY SUM(total_amount) DESC
            """, conn))
        await using (var r = await chCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                var rev = r.GetDouble(3);
                channelSplit.Add(new RevenueBreakdownItem
                {
                    Label = r.GetString(0) == "commercial" ? "Commercial B2B" : "Home Delivery",
                    Orders = r.GetInt64(1),
                    Cans = r.GetInt64(2),
                    Revenue = rev,
                    SharePct = Pct(rev, grossRevenue),
                });
            }
        }

        var skuBreakdown = new List<RevenueBreakdownItem>();
        await using (var skuCmd = new NpgsqlCommand("""
            SELECT can_size, COUNT(*), COALESCE(SUM(can_count), 0), COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status != 'cancelled'
            GROUP BY can_size
            ORDER BY SUM(total_amount) DESC
            LIMIT 8
            """, conn))
        await using (var r = await skuCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                var rev = r.GetDouble(3);
                skuBreakdown.Add(new RevenueBreakdownItem
                {
                    Label = r.GetString(0),
                    Orders = r.GetInt64(1),
                    Cans = r.GetInt64(2),
                    Revenue = rev,
                    SharePct = Pct(rev, grossRevenue),
                });
            }
        }

        var paymentBreakdown = new List<RevenueBreakdownItem>();
        await using (var payCmd = new NpgsqlCommand("""
            SELECT payment_mode, COUNT(*), COALESCE(SUM(can_count), 0), COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status != 'cancelled'
            GROUP BY payment_mode
            ORDER BY SUM(total_amount) DESC
            """, conn))
        await using (var r = await payCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                var rev = r.GetDouble(3);
                paymentBreakdown.Add(new RevenueBreakdownItem
                {
                    Label = r.GetString(0).ToUpperInvariant(),
                    Orders = r.GetInt64(1),
                    Cans = r.GetInt64(2),
                    Revenue = rev,
                    SharePct = Pct(rev, grossRevenue),
                });
            }
        }

        var topZones = new List<ZoneRevenueItem>();
        await using (var zoneCmd = new NpgsqlCommand("""
            SELECT area_name, MAX(pincode) AS pincode, COUNT(*), COALESCE(SUM(can_count), 0), COALESCE(SUM(total_amount), 0)
            FROM orders
            WHERE status != 'cancelled'
            GROUP BY area_name
            ORDER BY SUM(total_amount) DESC
            LIMIT 8
            """, conn))
        await using (var r = await zoneCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                topZones.Add(new ZoneRevenueItem
                {
                    AreaName = r.GetString(0),
                    Pincode = r.GetString(1),
                    Orders = r.GetInt64(2),
                    Cans = r.GetInt64(3),
                    Revenue = r.GetDouble(4),
                });
            }
        }

        return new RevenueResponse
        {
            Period = normalizedPeriod,
            Summary = summary,
            Series = series,
            ProfitLedger = profitLedger,
            ChannelSplit = channelSplit,
            SkuBreakdown = skuBreakdown,
            PaymentBreakdown = paymentBreakdown,
            TopZones = topZones,
            QueryTimeMs = Math.Round(sw.Elapsed.TotalMilliseconds, 2),
        };
    }

    // --- Agents & Auth ---

    public async Task<List<DeliveryAgentRecord>> GetAgentsWithStatsAsync(string date)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT
              a.id, a.name, a.phone, a.areas, a.pincodes, a.hub_lat, a.hub_lng, a.active, a.vehicle_info,
              (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.preferred_date = @date AND o.status NOT IN ('delivered', 'failed', 'cancelled')) AS pending_today,
              (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.preferred_date = @date AND o.status = 'delivered') AS delivered_today,
              (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.status NOT IN ('delivered', 'failed', 'cancelled')) AS total_active
            FROM delivery_agents a
            ORDER BY a.id ASC
            """, conn);
        cmd.Parameters.AddWithValue("date", date);

        var list = new List<DeliveryAgentRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadAgent(reader, includeStats: true));
        return list;
    }

    public async Task<List<DeliveryAgentRecord>> GetActiveAgentsWithLoadAsync(string targetDate)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT
              a.id, a.name, a.phone, a.areas, a.pincodes, a.hub_lat, a.hub_lng, a.active, a.vehicle_info,
              (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.preferred_date = @date AND o.status != 'delivered') AS total_active
            FROM delivery_agents a
            WHERE a.active = 1
            ORDER BY a.id ASC
            """, conn);
        cmd.Parameters.AddWithValue("date", targetDate);

        var list = new List<DeliveryAgentRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            var agent = ReadAgent(reader, includeStats: false);
            agent.TotalActive = Convert.ToInt32(reader.GetInt64(reader.GetOrdinal("total_active")));
            list.Add(agent);
        }
        return list;
    }

    public async Task<DeliveryAgentRecord?> GetAgentByIdAsync(long agentId)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT id, name, phone, areas, pincodes, hub_lat, hub_lng, active, vehicle_info FROM delivery_agents WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", agentId);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadAgent(reader, includeStats: false) : null;
    }

    public async Task<DeliveryAgentRecord?> FindActiveAgentByPhoneAsync(string normalizedPhone, string rawDigitsWithoutCountry)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT id, name, phone, areas, pincodes, hub_lat, hub_lng, active, vehicle_info
            FROM delivery_agents
            WHERE (phone = @norm OR REPLACE(phone, '+91', '') = @raw) AND active = 1
            LIMIT 1
            """, conn);
        cmd.Parameters.AddWithValue("norm", normalizedPhone);
        cmd.Parameters.AddWithValue("raw", rawDigitsWithoutCountry);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadAgent(reader, includeStats: false) : null;
    }

    public async Task UpsertAgentOtpAsync(string phone, string otpHash, DateTimeOffset expiresAt, DateTimeOffset createdAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO agent_otps (phone, otp_hash, failed_attempts, locked_until, expires_at, created_at)
            VALUES (@phone, @otpHash, 0, NULL, @exp, @created)
            ON CONFLICT (phone) DO UPDATE SET
              otp_hash = EXCLUDED.otp_hash,
              failed_attempts = 0,
              locked_until = NULL,
              expires_at = EXCLUDED.expires_at,
              created_at = EXCLUDED.created_at
            """, conn);
        cmd.Parameters.AddWithValue("phone", phone);
        cmd.Parameters.AddWithValue("otpHash", otpHash);
        cmd.Parameters.AddWithValue("exp", expiresAt);
        cmd.Parameters.AddWithValue("created", createdAt);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<AgentOtpRecord?> GetAgentOtpAsync(string phone)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT phone, otp_hash, failed_attempts, locked_until, expires_at, created_at FROM agent_otps WHERE phone = @phone",
            conn);
        cmd.Parameters.AddWithValue("phone", phone);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return new AgentOtpRecord
        {
            Phone = reader.GetString(0),
            OtpHash = reader.GetString(1),
            FailedAttempts = reader.GetInt32(2),
            LockedUntil = reader.IsDBNull(3) ? null : reader.GetFieldValue<DateTimeOffset>(3),
            ExpiresAt = reader.GetFieldValue<DateTimeOffset>(4),
            CreatedAt = reader.GetFieldValue<DateTimeOffset>(5),
        };
    }

    public async Task RecordFailedOtpAttemptAsync(string phone, int maxAttempts, DateTimeOffset? lockUntil)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE agent_otps
            SET failed_attempts = failed_attempts + 1,
                locked_until = CASE
                    WHEN failed_attempts + 1 >= @maxAttempts THEN @lockUntil
                    ELSE locked_until
                END
            WHERE phone = @phone
            """, conn);
        cmd.Parameters.AddWithValue("phone", phone);
        cmd.Parameters.AddWithValue("maxAttempts", maxAttempts);
        cmd.Parameters.AddWithValue("lockUntil", (object?)lockUntil ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task DeleteAgentOtpAsync(string phone)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM agent_otps WHERE phone = @phone", conn);
        cmd.Parameters.AddWithValue("phone", phone);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task CreateAgentSessionAsync(string tokenHash, long agentId, DateTimeOffset createdAt, DateTimeOffset expiresAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "INSERT INTO agent_sessions (token_hash, agent_id, created_at, expires_at) VALUES (@tokenHash, @agentId, @created, @expires)",
            conn);
        cmd.Parameters.AddWithValue("tokenHash", tokenHash);
        cmd.Parameters.AddWithValue("agentId", agentId);
        cmd.Parameters.AddWithValue("created", createdAt);
        cmd.Parameters.AddWithValue("expires", expiresAt);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<DeliveryAgentRecord?> GetAgentBySessionTokenHashAsync(string tokenHash)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT a.id, a.name, a.phone, a.areas, a.pincodes, a.hub_lat, a.hub_lng, a.active, a.vehicle_info
            FROM agent_sessions s
            JOIN delivery_agents a ON a.id = s.agent_id
            WHERE s.token_hash = @tokenHash
              AND s.expires_at > NOW()
              AND a.active = 1
            """, conn);
        cmd.Parameters.AddWithValue("tokenHash", tokenHash);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadAgent(reader, includeStats: false) : null;
    }

    public async Task DeleteAgentSessionAsync(string tokenHash)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM agent_sessions WHERE token_hash = @tokenHash", conn);
        cmd.Parameters.AddWithValue("tokenHash", tokenHash);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task CleanupExpiredAuthRecordsAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            DELETE FROM agent_sessions WHERE expires_at < NOW();
            DELETE FROM agent_otps WHERE expires_at < NOW() AND (locked_until IS NULL OR locked_until < NOW());
            """, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task LogAuditAsync(string actor, string action, string entityType, string? entityId = null, string? details = null, string? ipAddress = null)
    {
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO audit_logs (actor, action, entity_type, entity_id, details, ip_address, created_at)
                VALUES (@actor, @action, @entityType, @entityId, @details, @ip, NOW())
                """, conn);
            cmd.Parameters.AddWithValue("actor", actor);
            cmd.Parameters.AddWithValue("action", action);
            cmd.Parameters.AddWithValue("entityType", entityType);
            cmd.Parameters.AddWithValue("entityId", (object?)entityId ?? DBNull.Value);
            cmd.Parameters.AddWithValue("details", (object?)details ?? DBNull.Value);
            cmd.Parameters.AddWithValue("ip", (object?)ipAddress ?? DBNull.Value);
            await cmd.ExecuteNonQueryAsync();
        }
        catch
        {
            // Audit logging must not crash business transactions
        }
    }

    // --- Alerts ---

    public async Task<List<CustomerAlertRecord>> GetAlertsAsync(string? status)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var hasFilter = status is "open" or "resolved";
        var where = hasFilter ? "WHERE status = @status" : string.Empty;
        await using var cmd = new NpgsqlCommand(
            $"SELECT * FROM customer_alerts {where} ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, id DESC LIMIT 100", conn);
        if (hasFilter)
            cmd.Parameters.AddWithValue("status", status!);

        var list = new List<CustomerAlertRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new CustomerAlertRecord
            {
                Id = reader.GetInt64(reader.GetOrdinal("id")),
                WhatsappNumber = reader.GetString(reader.GetOrdinal("whatsapp_number")),
                CustomerName = reader.GetString(reader.GetOrdinal("customer_name")),
                OrderCode = GetNullableString(reader, "order_code"),
                Message = reader.GetString(reader.GetOrdinal("message")),
                Reply = GetNullableString(reader, "reply"),
                Status = reader.GetString(reader.GetOrdinal("status")),
                CreatedAt = ReadIsoTimestamp(reader, "created_at"),
                ResolvedAt = ReadNullableIsoTimestamp(reader, "resolved_at"),
            });
        }
        return list;
    }

    public async Task<CustomerAlertRecord?> GetAlertByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM customer_alerts WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return new CustomerAlertRecord
        {
            Id = reader.GetInt64(reader.GetOrdinal("id")),
            WhatsappNumber = reader.GetString(reader.GetOrdinal("whatsapp_number")),
            CustomerName = reader.GetString(reader.GetOrdinal("customer_name")),
            OrderCode = GetNullableString(reader, "order_code"),
            Message = reader.GetString(reader.GetOrdinal("message")),
            Reply = GetNullableString(reader, "reply"),
            Status = reader.GetString(reader.GetOrdinal("status")),
            CreatedAt = ReadIsoTimestamp(reader, "created_at"),
            ResolvedAt = ReadNullableIsoTimestamp(reader, "resolved_at"),
        };
    }

    public async Task<long> CreateAlertAsync(CustomerAlertRecord alert)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO customer_alerts (whatsapp_number, customer_name, order_code, message, status, created_at)
            VALUES (@wa, @name, @code, @msg, 'open', @created)
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("wa", alert.WhatsappNumber);
        cmd.Parameters.AddWithValue("name", alert.CustomerName);
        cmd.Parameters.AddWithValue("code", (object?)alert.OrderCode ?? DBNull.Value);
        cmd.Parameters.AddWithValue("msg", alert.Message);
        cmd.Parameters.AddWithValue("created", DateTimeOffset.UtcNow);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task ResolveAlertAsync(long id, string reply, DateTimeOffset resolvedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE customer_alerts SET reply = @reply, status = 'resolved', resolved_at = @resolvedAt WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("reply", reply);
        cmd.Parameters.AddWithValue("resolvedAt", resolvedAt);
        cmd.Parameters.AddWithValue("id", id);
        await cmd.ExecuteNonQueryAsync();
    }

    // --- WhatsApp & Chatbot ---

    public async Task<long> InsertWhatsAppMessageAsync(WhatsAppMessageRecord msg)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO whatsapp_messages (whatsapp_number, direction, body, message_type, order_code, meta_message_id, created_at)
            VALUES (@wa, @dir, @body, @type, @code, @metaId, @created)
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("wa", msg.WhatsappNumber);
        cmd.Parameters.AddWithValue("dir", msg.Direction);
        cmd.Parameters.AddWithValue("body", msg.Body);
        cmd.Parameters.AddWithValue("type", msg.MessageType);
        cmd.Parameters.AddWithValue("code", (object?)msg.OrderCode ?? DBNull.Value);
        cmd.Parameters.AddWithValue("metaId", (object?)msg.MetaMessageId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("created", DateTimeOffset.UtcNow);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task<List<WhatsAppMessageRecord>> GetWhatsAppMessagesAsync(string phone, int limit)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT * FROM whatsapp_messages
            WHERE whatsapp_number = @wa
            ORDER BY id DESC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("wa", phone);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<WhatsAppMessageRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new WhatsAppMessageRecord
            {
                Id = reader.GetInt64(reader.GetOrdinal("id")),
                WhatsappNumber = reader.GetString(reader.GetOrdinal("whatsapp_number")),
                Direction = reader.GetString(reader.GetOrdinal("direction")),
                Body = reader.GetString(reader.GetOrdinal("body")),
                MessageType = reader.GetString(reader.GetOrdinal("message_type")),
                OrderCode = GetNullableString(reader, "order_code"),
                MetaMessageId = GetNullableString(reader, "meta_message_id"),
                CreatedAt = ReadIsoTimestamp(reader, "created_at"),
            });
        }
        list.Reverse();
        return list;
    }

    public async Task<List<RecentPhoneItem>> GetRecentWhatsAppPhonesAsync(int limit = 15)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT whatsapp_number, MAX(created_at) AS last_at
            FROM whatsapp_messages
            GROUP BY whatsapp_number
            ORDER BY last_at DESC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<RecentPhoneItem>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new RecentPhoneItem
            {
                WhatsappNumber = reader.GetString(0),
                LastAt = reader.GetFieldValue<DateTimeOffset>(1).ToUniversalTime().ToString("O"),
            });
        }
        return list;
    }

    public async Task<ChatSessionRecord?> GetChatSessionAsync(string whatsappNumber)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT whatsapp_number, state, draft_json, updated_at FROM chat_sessions WHERE whatsapp_number = @wa", conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return new ChatSessionRecord
        {
            WhatsappNumber = reader.GetString(0),
            State = reader.GetString(1),
            DraftJson = reader.GetString(2),
            UpdatedAt = reader.GetFieldValue<DateTimeOffset>(3).ToUniversalTime().ToString("O"),
        };
    }

    public async Task UpsertChatSessionAsync(string whatsappNumber, string state, string draftJson, DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO chat_sessions (whatsapp_number, state, draft_json, updated_at)
            VALUES (@wa, @state, @draft, @updated)
            ON CONFLICT (whatsapp_number) DO UPDATE SET
              state = EXCLUDED.state,
              draft_json = EXCLUDED.draft_json,
              updated_at = EXCLUDED.updated_at
            """, conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        cmd.Parameters.AddWithValue("state", state);
        cmd.Parameters.AddWithValue("draft", draftJson);
        cmd.Parameters.AddWithValue("updated", updatedAt);
        await cmd.ExecuteNonQueryAsync();
    }

    // --- Customers & Ledger ---

    public async Task UpsertCustomerAsync(CustomerUpsertInput input)
    {
        var now = DateTimeOffset.UtcNow;
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO customers (whatsapp_number, name, address, area_name, pincode, landmark, lat, lng, preferred_lang, last_order_at, created_at)
            VALUES (@wa, @name, @addr, @area, @pin, @land, @lat, @lng, @lang, @lastAt, @created)
            ON CONFLICT (whatsapp_number) DO UPDATE SET
              name = COALESCE(NULLIF(EXCLUDED.name, ''), customers.name),
              address = COALESCE(NULLIF(EXCLUDED.address, ''), customers.address),
              area_name = COALESCE(NULLIF(EXCLUDED.area_name, ''), customers.area_name),
              pincode = COALESCE(NULLIF(EXCLUDED.pincode, ''), customers.pincode),
              landmark = COALESCE(NULLIF(EXCLUDED.landmark, ''), customers.landmark),
              lat = COALESCE(EXCLUDED.lat, customers.lat),
              lng = COALESCE(EXCLUDED.lng, customers.lng),
              last_order_at = EXCLUDED.last_order_at
            """, conn);
        cmd.Parameters.AddWithValue("wa", input.WhatsappNumber);
        cmd.Parameters.AddWithValue("name", input.Name);
        cmd.Parameters.AddWithValue("addr", input.Address ?? string.Empty);
        cmd.Parameters.AddWithValue("area", input.AreaName ?? string.Empty);
        cmd.Parameters.AddWithValue("pin", input.Pincode ?? string.Empty);
        cmd.Parameters.AddWithValue("land", input.Landmark ?? string.Empty);
        cmd.Parameters.AddWithValue("lat", (object?)input.Lat ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lng", (object?)input.Lng ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lang", string.IsNullOrEmpty(input.PreferredLang) ? "en" : input.PreferredLang);
        cmd.Parameters.AddWithValue("lastAt", now);
        cmd.Parameters.AddWithValue("created", now);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<(List<CustomerRecord> Rows, CustomerSummary Summary)> GetCustomersAsync(string? search)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var hasSearch = !string.IsNullOrWhiteSpace(search);
        var where = hasSearch ? "WHERE name ILIKE @q OR whatsapp_number ILIKE @q OR area_name ILIKE @q" : string.Empty;

        var rows = new List<CustomerRecord>();
        await using (var cmd = new NpgsqlCommand($"SELECT * FROM customers {where} ORDER BY cans_held DESC, id DESC LIMIT 150", conn))
        {
            if (hasSearch)
                cmd.Parameters.AddWithValue("q", $"%{search!.Trim()}%");

            await using var reader = await cmd.ExecuteReaderAsync();
            while (await reader.ReadAsync())
                rows.Add(ReadCustomer(reader));
        }

        var summary = new CustomerSummary();
        await using (var sumCmd = new NpgsqlCommand("""
            SELECT
              COUNT(*) AS total_customers,
              COALESCE(SUM(cans_held), 0) AS total_cans_out,
              COALESCE(SUM(deposit_amount), 0) AS total_deposits,
              COALESCE(SUM(wallet_balance), 0) AS total_wallet_float,
              COALESCE(SUM(credit_due), 0) AS total_credit_due,
              COALESCE(SUM(CASE WHEN cans_held >= 5 THEN 1 ELSE 0 END), 0) AS high_can_alerts
            FROM customers
            """, conn))
        await using (var reader = await sumCmd.ExecuteReaderAsync())
        {
            if (await reader.ReadAsync())
            {
                summary.TotalCustomers = reader.GetInt64(0);
                summary.TotalCansOut = reader.GetInt64(1);
                summary.TotalDeposits = reader.GetDouble(2);
                summary.TotalWalletFloat = reader.GetDouble(3);
                summary.TotalCreditDue = reader.GetDouble(4);
                summary.HighCanAlerts = reader.GetInt64(5);
            }
        }

        return (rows, summary);
    }

    public async Task<CustomerRecord?> GetCustomerByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM customers WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadCustomer(reader) : null;
    }

    public async Task<CustomerRecord?> GetCustomerByWhatsappAsync(string whatsappNumber)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM customers WHERE whatsapp_number = @wa", conn);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadCustomer(reader) : null;
    }

    public async Task<List<CustomerRecord>> GetCustomersOrderedByLastOrderAsync(int limit = 50)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM customers ORDER BY last_order_at ASC NULLS FIRST LIMIT @limit", conn);
        cmd.Parameters.AddWithValue("limit", limit);
        var list = new List<CustomerRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadCustomer(reader));
        return list;
    }

    public async Task AddCustomerWalletBalanceAsync(long customerId, double amount)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "UPDATE customers SET wallet_balance = wallet_balance + @amount WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("amount", amount);
        cmd.Parameters.AddWithValue("id", customerId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task UpdateCustomerCansAsync(long customerId, int newCansHeld, int newCansReturnedTotal, double newDepositAmount)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE customers
            SET cans_held = @held, cans_returned_total = @returned, deposit_amount = @deposit
            WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("held", newCansHeld);
        cmd.Parameters.AddWithValue("returned", newCansReturnedTotal);
        cmd.Parameters.AddWithValue("deposit", newDepositAmount);
        cmd.Parameters.AddWithValue("id", customerId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task ApplyOrderDeliveredToCustomerAsync(string whatsappNumber, int cansDelivered, int cansReturned, DateTimeOffset deliveredAt)
    {
        var netDelta = cansDelivered - cansReturned;
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE customers
            SET cans_delivered_total = cans_delivered_total + @deliv,
                cans_returned_total = cans_returned_total + @ret,
                cans_held = GREATEST(0, cans_held + @delta),
                last_order_at = @lastAt
            WHERE whatsapp_number = @wa
            """, conn);
        cmd.Parameters.AddWithValue("deliv", cansDelivered);
        cmd.Parameters.AddWithValue("ret", cansReturned);
        cmd.Parameters.AddWithValue("delta", netDelta);
        cmd.Parameters.AddWithValue("lastAt", deliveredAt);
        cmd.Parameters.AddWithValue("wa", whatsappNumber);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<List<CustomerAddressRecord>> GetCustomerAddressesAsync(long customerId)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT id, customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at
            FROM customer_addresses
            WHERE customer_id = @cid
            ORDER BY is_default DESC, id DESC
            """, conn);
        cmd.Parameters.AddWithValue("cid", customerId);

        var list = new List<CustomerAddressRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadCustomerAddress(reader));
        return list;
    }

    public async Task<(CustomerRecord? Customer, List<CustomerAddressRecord> Addresses)> GetCustomerAddressesByPhoneAsync(string whatsappNumber)
    {
        var customer = await GetCustomerByWhatsappAsync(whatsappNumber);
        if (customer is null)
            return (null, new List<CustomerAddressRecord>());

        var addresses = await GetCustomerAddressesAsync(customer.Id);
        return (customer, addresses);
    }

    public async Task<CustomerAddressRecord> UpsertCustomerAddressAsync(long customerId, CustomerAddressRequest input, long? addressId = null)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        var label = string.IsNullOrWhiteSpace(input.Label) ? "Home" : input.Label.Trim();
        var address = (input.Address ?? string.Empty).Trim();
        var areaName = (input.AreaName ?? string.Empty).Trim();
        var pincode = (input.Pincode ?? string.Empty).Trim();
        var landmark = (input.Landmark ?? string.Empty).Trim();

        long countExisting = 0;
        await using (var cntCmd = new NpgsqlCommand("SELECT COUNT(*) FROM customer_addresses WHERE customer_id = @cid", conn, tx))
        {
            cntCmd.Parameters.AddWithValue("cid", customerId);
            countExisting = Convert.ToInt64(await cntCmd.ExecuteScalarAsync() ?? 0);
        }

        var isDefault = input.IsDefault ?? (countExisting == 0);
        if (isDefault)
        {
            await using var clearCmd = new NpgsqlCommand("UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = @cid", conn, tx);
            clearCmd.Parameters.AddWithValue("cid", customerId);
            await clearCmd.ExecuteNonQueryAsync();
        }

        CustomerAddressRecord saved;
        if (addressId.HasValue)
        {
            await using var updCmd = new NpgsqlCommand("""
                UPDATE customer_addresses
                SET label = @label,
                    address = @addr,
                    area_name = @area,
                    pincode = @pin,
                    landmark = @land,
                    lat = COALESCE(@lat, lat),
                    lng = COALESCE(@lng, lng),
                    is_default = CASE WHEN @isDefault THEN TRUE ELSE is_default END,
                    updated_at = NOW()
                WHERE id = @id AND customer_id = @cid
                RETURNING id, customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at
                """, conn, tx);
            updCmd.Parameters.AddWithValue("id", addressId.Value);
            updCmd.Parameters.AddWithValue("cid", customerId);
            updCmd.Parameters.AddWithValue("label", label);
            updCmd.Parameters.AddWithValue("addr", address);
            updCmd.Parameters.AddWithValue("area", areaName);
            updCmd.Parameters.AddWithValue("pin", pincode);
            updCmd.Parameters.AddWithValue("land", landmark);
            updCmd.Parameters.AddWithValue("lat", (object?)input.Lat ?? DBNull.Value);
            updCmd.Parameters.AddWithValue("lng", (object?)input.Lng ?? DBNull.Value);
            updCmd.Parameters.AddWithValue("isDefault", isDefault);
            await using var r = await updCmd.ExecuteReaderAsync();
            if (!await r.ReadAsync())
                throw new InvalidOperationException("Address not found.");
            saved = ReadCustomerAddress(r);
        }
        else
        {
            await using var insCmd = new NpgsqlCommand("""
                INSERT INTO customer_addresses (customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at)
                VALUES (@cid, @label, @addr, @area, @pin, @land, @lat, @lng, @isDefault, NOW(), NOW())
                RETURNING id, customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at
                """, conn, tx);
            insCmd.Parameters.AddWithValue("cid", customerId);
            insCmd.Parameters.AddWithValue("label", label);
            insCmd.Parameters.AddWithValue("addr", address);
            insCmd.Parameters.AddWithValue("area", areaName);
            insCmd.Parameters.AddWithValue("pin", pincode);
            insCmd.Parameters.AddWithValue("land", landmark);
            insCmd.Parameters.AddWithValue("lat", (object?)input.Lat ?? DBNull.Value);
            insCmd.Parameters.AddWithValue("lng", (object?)input.Lng ?? DBNull.Value);
            insCmd.Parameters.AddWithValue("isDefault", isDefault);
            await using var r = await insCmd.ExecuteReaderAsync();
            await r.ReadAsync();
            saved = ReadCustomerAddress(r);
        }

        if (saved.IsDefault)
        {
            await SyncCustomerPrimaryAddressAsync(conn, tx, customerId, saved);
        }

        await tx.CommitAsync();
        return saved;
    }

    public async Task<bool> SetDefaultCustomerAddressAsync(long customerId, long addressId)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        await using (var clearCmd = new NpgsqlCommand("UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = @cid", conn, tx))
        {
            clearCmd.Parameters.AddWithValue("cid", customerId);
            await clearCmd.ExecuteNonQueryAsync();
        }

        CustomerAddressRecord? target = null;
        await using (var setCmd = new NpgsqlCommand("""
            UPDATE customer_addresses
            SET is_default = TRUE, updated_at = NOW()
            WHERE id = @id AND customer_id = @cid
            RETURNING id, customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at
            """, conn, tx))
        {
            setCmd.Parameters.AddWithValue("id", addressId);
            setCmd.Parameters.AddWithValue("cid", customerId);
            await using var r = await setCmd.ExecuteReaderAsync();
            if (await r.ReadAsync())
                target = ReadCustomerAddress(r);
        }

        if (target is null)
        {
            await tx.RollbackAsync();
            return false;
        }

        await SyncCustomerPrimaryAddressAsync(conn, tx, customerId, target);
        await tx.CommitAsync();
        return true;
    }

    public async Task<bool> DeleteCustomerAddressAsync(long customerId, long addressId)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        bool wasDefault = false;
        await using (var delCmd = new NpgsqlCommand("DELETE FROM customer_addresses WHERE id = @id AND customer_id = @cid RETURNING is_default", conn, tx))
        {
            delCmd.Parameters.AddWithValue("id", addressId);
            delCmd.Parameters.AddWithValue("cid", customerId);
            var res = await delCmd.ExecuteScalarAsync();
            if (res is null)
            {
                await tx.RollbackAsync();
                return false;
            }
            wasDefault = Convert.ToBoolean(res);
        }

        if (wasDefault)
        {
            CustomerAddressRecord? nextDefault = null;
            await using (var promoteCmd = new NpgsqlCommand("""
                UPDATE customer_addresses
                SET is_default = TRUE, updated_at = NOW()
                WHERE id = (
                    SELECT id FROM customer_addresses WHERE customer_id = @cid ORDER BY id DESC LIMIT 1
                )
                RETURNING id, customer_id, label, address, area_name, pincode, landmark, lat, lng, is_default, created_at, updated_at
                """, conn, tx))
            {
                promoteCmd.Parameters.AddWithValue("cid", customerId);
                await using var r = await promoteCmd.ExecuteReaderAsync();
                if (await r.ReadAsync())
                    nextDefault = ReadCustomerAddress(r);
            }

            if (nextDefault is not null)
                await SyncCustomerPrimaryAddressAsync(conn, tx, customerId, nextDefault);
        }

        await tx.CommitAsync();
        return true;
    }

    private static async Task SyncCustomerPrimaryAddressAsync(NpgsqlConnection conn, NpgsqlTransaction tx, long customerId, CustomerAddressRecord addr)
    {
        await using var cmd = new NpgsqlCommand("""
            UPDATE customers
            SET address = @addr,
                area_name = @area,
                pincode = @pin,
                landmark = @land,
                lat = COALESCE(@lat, lat),
                lng = COALESCE(@lng, lng)
            WHERE id = @cid
            """, conn, tx);
        cmd.Parameters.AddWithValue("cid", customerId);
        cmd.Parameters.AddWithValue("addr", addr.Address);
        cmd.Parameters.AddWithValue("area", addr.AreaName);
        cmd.Parameters.AddWithValue("pin", addr.Pincode);
        cmd.Parameters.AddWithValue("land", addr.Landmark);
        cmd.Parameters.AddWithValue("lat", (object?)addr.Lat ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lng", (object?)addr.Lng ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync();
    }

    private static CustomerAddressRecord ReadCustomerAddress(NpgsqlDataReader r) => new()
    {
        Id = r.GetInt64(0),
        CustomerId = r.GetInt64(1),
        Label = r.GetString(2),
        Address = r.GetString(3),
        AreaName = r.GetString(4),
        Pincode = r.GetString(5),
        Landmark = r.GetString(6),
        Lat = r.IsDBNull(7) ? null : r.GetDouble(7),
        Lng = r.IsDBNull(8) ? null : r.GetDouble(8),
        IsDefault = r.GetBoolean(9),
        CreatedAt = r.GetFieldValue<DateTimeOffset>(10).ToUniversalTime().ToString("O"),
        UpdatedAt = r.GetFieldValue<DateTimeOffset>(11).ToUniversalTime().ToString("O"),
    };

    // --- Subscriptions ---

    public async Task<List<SubscriptionRecord>> GetSubscriptionsAsync(bool activeOnly = false)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var where = activeOnly ? "WHERE active = 1" : string.Empty;
        await using var cmd = new NpgsqlCommand($"SELECT * FROM subscriptions {where} ORDER BY active DESC, id DESC LIMIT 100", conn);
        var list = new List<SubscriptionRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new SubscriptionRecord
            {
                Id = reader.GetInt64(reader.GetOrdinal("id")),
                WhatsappNumber = reader.GetString(reader.GetOrdinal("whatsapp_number")),
                CustomerName = reader.GetString(reader.GetOrdinal("customer_name")),
                CanSize = reader.GetString(reader.GetOrdinal("can_size")),
                CanCount = reader.GetInt32(reader.GetOrdinal("can_count")),
                Frequency = reader.GetString(reader.GetOrdinal("frequency")),
                PreferredTime = reader.GetString(reader.GetOrdinal("preferred_time")),
                Address = reader.GetString(reader.GetOrdinal("address")),
                AreaName = reader.GetString(reader.GetOrdinal("area_name")),
                Pincode = reader.GetString(reader.GetOrdinal("pincode")),
                Landmark = reader.GetString(reader.GetOrdinal("landmark")),
                PaymentMode = reader.GetString(reader.GetOrdinal("payment_mode")),
                Active = reader.GetInt32(reader.GetOrdinal("active")),
                NextDeliveryDate = reader.GetString(reader.GetOrdinal("next_delivery_date")),
                CreatedAt = ReadIsoTimestamp(reader, "created_at"),
            });
        }
        return list;
    }

    public async Task<long> CreateSubscriptionAsync(SubscriptionRecord sub)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO subscriptions (
                whatsapp_number, customer_name, can_size, can_count, frequency, preferred_time,
                address, area_name, pincode, landmark, payment_mode, active, next_delivery_date, created_at
            ) VALUES (
                @wa, @name, @size, @count, @freq, @time,
                @addr, @area, @pin, @land, @pay, 1, @nextDate, @created
            )
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("wa", sub.WhatsappNumber);
        cmd.Parameters.AddWithValue("name", sub.CustomerName);
        cmd.Parameters.AddWithValue("size", sub.CanSize);
        cmd.Parameters.AddWithValue("count", sub.CanCount);
        cmd.Parameters.AddWithValue("freq", sub.Frequency);
        cmd.Parameters.AddWithValue("time", sub.PreferredTime);
        cmd.Parameters.AddWithValue("addr", sub.Address);
        cmd.Parameters.AddWithValue("area", sub.AreaName);
        cmd.Parameters.AddWithValue("pin", sub.Pincode);
        cmd.Parameters.AddWithValue("land", sub.Landmark);
        cmd.Parameters.AddWithValue("pay", sub.PaymentMode);
        cmd.Parameters.AddWithValue("nextDate", sub.NextDeliveryDate);
        cmd.Parameters.AddWithValue("created", DateTimeOffset.UtcNow);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task<int?> ToggleSubscriptionAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE subscriptions SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END
            WHERE id = @id
            RETURNING active
            """, conn);
        cmd.Parameters.AddWithValue("id", id);
        var res = await cmd.ExecuteScalarAsync();
        return res is null ? null : Convert.ToInt32(res);
    }

    public async Task AdvanceSubscriptionDateAsync(long id, string nextDeliveryDate)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "UPDATE subscriptions SET next_delivery_date = @nextDate WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("nextDate", nextDeliveryDate);
        cmd.Parameters.AddWithValue("id", id);
        await cmd.ExecuteNonQueryAsync();
    }

    // --- Leads ---

    public async Task<List<LeadRecord>> GetLeadsAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM leads ORDER BY id DESC LIMIT 100", conn);
        var list = new List<LeadRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            list.Add(ReadLead(reader));
        return list;
    }

    public async Task<LeadRecord?> GetLeadByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("SELECT * FROM leads WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var reader = await cmd.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadLead(reader) : null;
    }

    public async Task<long> CreateLeadAsync(LeadRecord lead)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO leads (name, phone, area_name, pincode, address, lat, lng, source, status, notes, created_at)
            VALUES (@name, @phone, @area, @pin, @addr, @lat, @lng, 'field_agent', 'new', @notes, @created)
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("name", lead.Name);
        cmd.Parameters.AddWithValue("phone", lead.Phone);
        cmd.Parameters.AddWithValue("area", lead.AreaName);
        cmd.Parameters.AddWithValue("pin", lead.Pincode);
        cmd.Parameters.AddWithValue("addr", lead.Address);
        cmd.Parameters.AddWithValue("lat", (object?)lead.Lat ?? DBNull.Value);
        cmd.Parameters.AddWithValue("lng", (object?)lead.Lng ?? DBNull.Value);
        cmd.Parameters.AddWithValue("notes", lead.Notes);
        cmd.Parameters.AddWithValue("created", DateTimeOffset.UtcNow);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task UpdateLeadStatusAsync(long id, string status)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("UPDATE leads SET status = @status WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("status", status);
        cmd.Parameters.AddWithValue("id", id);
        await cmd.ExecuteNonQueryAsync();
    }

    // --- Finance & Intelligence ---

    public async Task<long> InsertPaymentTransactionAsync(PaymentTransactionRecord tx)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, collected_by_agent_id, created_at)
            VALUES (@code, @wa, @name, @amt, @mode, @type, @status, @agentId, @created)
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("code", (object?)tx.OrderCode ?? DBNull.Value);
        cmd.Parameters.AddWithValue("wa", tx.WhatsappNumber);
        cmd.Parameters.AddWithValue("name", tx.CustomerName);
        cmd.Parameters.AddWithValue("amt", tx.Amount);
        cmd.Parameters.AddWithValue("mode", tx.PaymentMode);
        cmd.Parameters.AddWithValue("type", tx.TxType);
        cmd.Parameters.AddWithValue("status", tx.Status);
        cmd.Parameters.AddWithValue("agentId", (object?)tx.CollectedByAgentId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("created", DateTimeOffset.UtcNow);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task<(ReconciliationSummary Summary, List<PaymentTransactionRecord> Transactions)> GetReconciliationAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var summary = new ReconciliationSummary();

        await using (var cmd = new NpgsqlCommand("""
            SELECT
              COALESCE(SUM(CASE WHEN payment_mode = 'upi' AND status = 'paid' THEN amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN payment_mode = 'cod' AND status = 'paid' THEN amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN payment_mode = 'wallet' AND status = 'paid' THEN amount ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN tx_type = 'wallet_topup' THEN amount ELSE 0 END), 0)
            FROM payment_transactions
            """, conn))
        await using (var reader = await cmd.ExecuteReaderAsync())
        {
            if (await reader.ReadAsync())
            {
                summary.UpiCollected = reader.GetDouble(0);
                summary.CashCollected = reader.GetDouble(1);
                summary.WalletCollected = reader.GetDouble(2);
                summary.WalletTopups = reader.GetDouble(3);
            }
        }

        await using (var ordCmd = new NpgsqlCommand("""
            SELECT
              COALESCE(SUM(CASE WHEN payment_status = 'pending' AND status != 'failed' THEN total_amount ELSE 0 END), 0),
              COALESCE(SUM(total_amount), 0)
            FROM orders
            """, conn))
        await using (var reader = await ordCmd.ExecuteReaderAsync())
        {
            if (await reader.ReadAsync())
            {
                summary.PendingReceivables = reader.GetDouble(0);
                summary.GrossOrderValue = reader.GetDouble(1);
            }
        }

        var txs = new List<PaymentTransactionRecord>();
        await using (var txCmd = new NpgsqlCommand("""
            SELECT t.*, a.name AS agent_name
            FROM payment_transactions t
            LEFT JOIN delivery_agents a ON a.id = t.collected_by_agent_id
            ORDER BY t.id DESC
            LIMIT 40
            """, conn))
        await using (var reader = await txCmd.ExecuteReaderAsync())
        {
            while (await reader.ReadAsync())
            {
                txs.Add(new PaymentTransactionRecord
                {
                    Id = reader.GetInt64(reader.GetOrdinal("id")),
                    OrderCode = GetNullableString(reader, "order_code"),
                    WhatsappNumber = reader.GetString(reader.GetOrdinal("whatsapp_number")),
                    CustomerName = reader.GetString(reader.GetOrdinal("customer_name")),
                    Amount = reader.GetDouble(reader.GetOrdinal("amount")),
                    PaymentMode = reader.GetString(reader.GetOrdinal("payment_mode")),
                    TxType = reader.GetString(reader.GetOrdinal("tx_type")),
                    Status = reader.GetString(reader.GetOrdinal("status")),
                    CollectedByAgentId = GetNullableInt64(reader, "collected_by_agent_id"),
                    AgentName = GetNullableString(reader, "agent_name"),
                    CreatedAt = ReadIsoTimestamp(reader, "created_at"),
                });
            }
        }

        return (summary, txs);
    }

    public async Task<List<AreaDemandStat>> GetAreaDemandStatsAsync(int limit = 12)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT
              area_name,
              pincode,
              COUNT(*) AS historical_orders,
              COALESCE(SUM(can_count), 0) AS total_cans_ordered,
              ROUND(AVG(can_count)::numeric, 1)::double precision AS avg_cans_per_order
            FROM orders
            GROUP BY area_name, pincode
            ORDER BY total_cans_ordered DESC
            LIMIT @limit
            """, conn);
        cmd.Parameters.AddWithValue("limit", limit);

        var list = new List<AreaDemandStat>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            var totalCans = reader.GetInt64(3);
            var avgCans = reader.GetDouble(4);
            var predicted = Math.Max(8, (long)Math.Round(totalCans * 0.35 + avgCans * 2));
            var vehicles = Math.Max(1, (long)Math.Ceiling(predicted / 60.0));
            list.Add(new AreaDemandStat
            {
                AreaName = reader.GetString(0),
                Pincode = reader.GetString(1),
                HistoricalOrders = reader.GetInt64(2),
                TotalCansOrdered = totalCans,
                AvgCansPerOrder = avgCans,
                PredictedTomorrowCans = predicted,
                RecommendedVehicles = vehicles,
            });
        }
        return list;
    }

    public async Task UpdateRouteSequencesAsync(IEnumerable<(long OrderId, int Sequence, string Eta)> updates, DateTimeOffset updatedAt)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        foreach (var u in updates)
        {
            await using var cmd = new NpgsqlCommand(
                "UPDATE orders SET route_sequence = @seq, eta_time = @eta, updated_at = @updated WHERE id = @id", conn, tx);
            cmd.Parameters.AddWithValue("seq", u.Sequence);
            cmd.Parameters.AddWithValue("eta", u.Eta);
            cmd.Parameters.AddWithValue("updated", updatedAt);
            cmd.Parameters.AddWithValue("id", u.OrderId);
            await cmd.ExecuteNonQueryAsync();
        }
        await tx.CommitAsync();
    }

    // --- Reader Mappers ---

    private static OrderRecord ReadOrder(NpgsqlDataReader r, bool includeAgentColumns)
    {
        return new OrderRecord
        {
            Id = r.GetInt64(r.GetOrdinal("id")),
            OrderCode = r.GetString(r.GetOrdinal("order_code")),
            OrderType = r.GetString(r.GetOrdinal("order_type")),
            CustomerId = GetNullableInt64(r, "customer_id"),
            WhatsappNumber = r.GetString(r.GetOrdinal("whatsapp_number")),
            ContactPhone = r.GetString(r.GetOrdinal("contact_phone")),
            CustomerName = r.GetString(r.GetOrdinal("customer_name")),
            CanSize = r.GetString(r.GetOrdinal("can_size")),
            CanCount = r.GetInt32(r.GetOrdinal("can_count")),
            FestivalName = GetNullableString(r, "festival_name"),
            PeopleCount = GetNullableInt32(r, "people_count"),
            Address = r.GetString(r.GetOrdinal("address")),
            AreaName = r.GetString(r.GetOrdinal("area_name")),
            Pincode = r.GetString(r.GetOrdinal("pincode")),
            Landmark = r.GetString(r.GetOrdinal("landmark")),
            Lat = GetNullableDouble(r, "lat"),
            Lng = GetNullableDouble(r, "lng"),
            PreferredDate = r.GetString(r.GetOrdinal("preferred_date")),
            PreferredTime = r.GetString(r.GetOrdinal("preferred_time")),
            Status = r.GetString(r.GetOrdinal("status")),
            AssignedAgentId = GetNullableInt64(r, "assigned_agent_id"),
            AssignmentMethod = GetNullableString(r, "assignment_method"),
            AgentName = includeAgentColumns ? GetNullableString(r, "agent_name") : null,
            AgentPhone = includeAgentColumns ? GetNullableString(r, "agent_phone") : null,
            AgentVehicle = includeAgentColumns ? GetNullableString(r, "agent_vehicle") : null,
            BookedAt = ReadIsoTimestamp(r, "booked_at"),
            UpdatedAt = ReadIsoTimestamp(r, "updated_at"),
            DeliveredAt = ReadNullableIsoTimestamp(r, "delivered_at"),
            UnitPrice = r.GetDouble(r.GetOrdinal("unit_price")),
            TotalAmount = r.GetDouble(r.GetOrdinal("total_amount")),
            PaymentMode = r.GetString(r.GetOrdinal("payment_mode")),
            PaymentStatus = r.GetString(r.GetOrdinal("payment_status")),
            EmptyCansReturned = r.GetInt32(r.GetOrdinal("empty_cans_returned")),
            CashCollected = r.GetDouble(r.GetOrdinal("cash_collected")),
            EtaTime = GetNullableString(r, "eta_time"),
            RouteSequence = GetNullableInt32(r, "route_sequence"),
            FailureReason = GetNullableString(r, "failure_reason"),
            InvoiceNumber = GetNullableString(r, "invoice_number"),
            OrderSource = GetNullableString(r, "order_source") ?? "website",
        };
    }

    private static DeliveryAgentRecord ReadAgent(NpgsqlDataReader r, bool includeStats)
    {
        var areasJson = r.GetString(r.GetOrdinal("areas"));
        var pinsJson = r.GetString(r.GetOrdinal("pincodes"));
        var agent = new DeliveryAgentRecord
        {
            Id = r.GetInt64(r.GetOrdinal("id")),
            Name = r.GetString(r.GetOrdinal("name")),
            Phone = r.GetString(r.GetOrdinal("phone")),
            Areas = JsonSerializer.Deserialize<List<string>>(areasJson) ?? new List<string>(),
            Pincodes = JsonSerializer.Deserialize<List<string>>(pinsJson) ?? new List<string>(),
            HubLat = r.GetDouble(r.GetOrdinal("hub_lat")),
            HubLng = r.GetDouble(r.GetOrdinal("hub_lng")),
            Active = r.GetInt32(r.GetOrdinal("active")),
            VehicleInfo = r.GetString(r.GetOrdinal("vehicle_info")),
        };

        if (includeStats)
        {
            agent.PendingToday = Convert.ToInt32(r.GetInt64(r.GetOrdinal("pending_today")));
            agent.DeliveredToday = Convert.ToInt32(r.GetInt64(r.GetOrdinal("delivered_today")));
            agent.TotalActive = Convert.ToInt32(r.GetInt64(r.GetOrdinal("total_active")));
        }

        return agent;
    }

    private static CustomerRecord ReadCustomer(NpgsqlDataReader r)
    {
        return new CustomerRecord
        {
            Id = r.GetInt64(r.GetOrdinal("id")),
            WhatsappNumber = r.GetString(r.GetOrdinal("whatsapp_number")),
            Name = r.GetString(r.GetOrdinal("name")),
            Address = r.GetString(r.GetOrdinal("address")),
            AreaName = r.GetString(r.GetOrdinal("area_name")),
            Pincode = r.GetString(r.GetOrdinal("pincode")),
            Landmark = r.GetString(r.GetOrdinal("landmark")),
            Lat = GetNullableDouble(r, "lat"),
            Lng = GetNullableDouble(r, "lng"),
            WalletBalance = r.GetDouble(r.GetOrdinal("wallet_balance")),
            CreditDue = r.GetDouble(r.GetOrdinal("credit_due")),
            CansDeliveredTotal = r.GetInt32(r.GetOrdinal("cans_delivered_total")),
            CansReturnedTotal = r.GetInt32(r.GetOrdinal("cans_returned_total")),
            CansHeld = r.GetInt32(r.GetOrdinal("cans_held")),
            DepositAmount = r.GetDouble(r.GetOrdinal("deposit_amount")),
            AvgReorderDays = r.GetInt32(r.GetOrdinal("avg_reorder_days")),
            LastOrderAt = ReadNullableIsoTimestamp(r, "last_order_at"),
            PreferredLang = r.GetString(r.GetOrdinal("preferred_lang")),
            CreatedAt = ReadIsoTimestamp(r, "created_at"),
        };
    }

    private static LeadRecord ReadLead(NpgsqlDataReader r)
    {
        return new LeadRecord
        {
            Id = r.GetInt64(r.GetOrdinal("id")),
            Name = r.GetString(r.GetOrdinal("name")),
            Phone = r.GetString(r.GetOrdinal("phone")),
            AreaName = r.GetString(r.GetOrdinal("area_name")),
            Pincode = r.GetString(r.GetOrdinal("pincode")),
            Address = r.GetString(r.GetOrdinal("address")),
            Lat = GetNullableDouble(r, "lat"),
            Lng = GetNullableDouble(r, "lng"),
            Source = r.GetString(r.GetOrdinal("source")),
            Status = r.GetString(r.GetOrdinal("status")),
            Notes = r.GetString(r.GetOrdinal("notes")),
            CreatedAt = ReadIsoTimestamp(r, "created_at"),
        };
    }

    private static string? GetNullableString(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.IsDBNull(idx) ? null : r.GetString(idx);
    }

    private static int? GetNullableInt32(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.IsDBNull(idx) ? null : r.GetInt32(idx);
    }

    private static long? GetNullableInt64(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.IsDBNull(idx) ? null : r.GetInt64(idx);
    }

    private static double? GetNullableDouble(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.IsDBNull(idx) ? null : r.GetDouble(idx);
    }

    private static string ReadIsoTimestamp(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.GetFieldValue<DateTimeOffset>(idx).ToUniversalTime().ToString("O");
    }

    private static string? ReadNullableIsoTimestamp(NpgsqlDataReader r, string col)
    {
        var idx = r.GetOrdinal(col);
        return r.IsDBNull(idx) ? null : r.GetFieldValue<DateTimeOffset>(idx).ToUniversalTime().ToString("O");
    }

    [GeneratedRegex(@"^AQ-\d+$", RegexOptions.IgnoreCase)]
    private static partial Regex OrderCodeRegex();

    [GeneratedRegex(@"^\d{5,6}$")]
    private static partial Regex PincodeRegex();
}
