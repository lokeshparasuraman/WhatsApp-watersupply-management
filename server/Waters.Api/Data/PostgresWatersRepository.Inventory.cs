using Npgsql;
using Waters.Api.Models;

namespace Waters.Api.Data;

public sealed partial class PostgresWatersRepository
{
    public async Task<List<SupplierRecord>> GetSuppliersAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT s.id, s.name, s.contact_name, s.phone, s.email, s.area_name, s.address, s.notes, s.active, s.created_at,
                   COUNT(po.id) AS total_orders,
                   COALESCE(SUM(CASE WHEN po.status <> 'cancelled' THEN po.total_cost ELSE 0 END), 0) AS total_spend
            FROM suppliers s
            LEFT JOIN supplier_orders po ON po.supplier_id = s.id
            GROUP BY s.id
            ORDER BY s.active DESC, s.id DESC
            """, conn);

        var rows = new List<SupplierRecord>();
        await using var r = await cmd.ExecuteReaderAsync();
        while (await r.ReadAsync())
        {
            rows.Add(new SupplierRecord
            {
                Id = r.GetInt64(0),
                Name = r.GetString(1),
                ContactName = r.GetString(2),
                Phone = r.GetString(3),
                Email = r.GetString(4),
                AreaName = r.GetString(5),
                Address = r.GetString(6),
                Notes = r.GetString(7),
                Active = r.GetInt32(8),
                CreatedAt = r.GetFieldValue<DateTimeOffset>(9).ToUniversalTime().ToString("O"),
                TotalOrders = r.GetInt64(10),
                TotalSpend = r.GetDouble(11),
            });
        }
        return rows;
    }

    public async Task<SupplierRecord?> GetSupplierByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT id, name, contact_name, phone, email, area_name, address, notes, active, created_at FROM suppliers WHERE id = @id",
            conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new SupplierRecord
        {
            Id = r.GetInt64(0),
            Name = r.GetString(1),
            ContactName = r.GetString(2),
            Phone = r.GetString(3),
            Email = r.GetString(4),
            AreaName = r.GetString(5),
            Address = r.GetString(6),
            Notes = r.GetString(7),
            Active = r.GetInt32(8),
            CreatedAt = r.GetFieldValue<DateTimeOffset>(9).ToUniversalTime().ToString("O"),
        };
    }

    public async Task<long> CreateSupplierAsync(SupplierRecord supplier)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO suppliers (name, contact_name, phone, email, area_name, address, notes, active, created_at)
            VALUES (@name, @contact, @phone, @email, @area, @addr, @notes, 1, NOW())
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("name", supplier.Name);
        cmd.Parameters.AddWithValue("contact", supplier.ContactName);
        cmd.Parameters.AddWithValue("phone", supplier.Phone);
        cmd.Parameters.AddWithValue("email", supplier.Email);
        cmd.Parameters.AddWithValue("area", supplier.AreaName);
        cmd.Parameters.AddWithValue("addr", supplier.Address);
        cmd.Parameters.AddWithValue("notes", supplier.Notes);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
    }

    public async Task<SupplierRecord?> UpdateSupplierAsync(SupplierRecord supplier)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE suppliers
            SET name = @name,
                contact_name = @contact,
                phone = @phone,
                email = @email,
                area_name = @area,
                address = @addr,
                notes = @notes
            WHERE id = @id
            RETURNING id, name, contact_name, phone, email, area_name, address, notes, active, created_at
            """, conn);
        cmd.Parameters.AddWithValue("id", supplier.Id);
        cmd.Parameters.AddWithValue("name", supplier.Name);
        cmd.Parameters.AddWithValue("contact", supplier.ContactName);
        cmd.Parameters.AddWithValue("phone", supplier.Phone);
        cmd.Parameters.AddWithValue("email", supplier.Email);
        cmd.Parameters.AddWithValue("area", supplier.AreaName);
        cmd.Parameters.AddWithValue("addr", supplier.Address);
        cmd.Parameters.AddWithValue("notes", supplier.Notes);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new SupplierRecord
        {
            Id = r.GetInt64(0),
            Name = r.GetString(1),
            ContactName = r.GetString(2),
            Phone = r.GetString(3),
            Email = r.GetString(4),
            AreaName = r.GetString(5),
            Address = r.GetString(6),
            Notes = r.GetString(7),
            Active = r.GetInt32(8),
            CreatedAt = r.GetFieldValue<DateTimeOffset>(9).ToUniversalTime().ToString("O"),
        };
    }

    public async Task<bool> DeleteSupplierAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM suppliers WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<(List<StockItemRecord> Items, StockSummary Summary, List<StockMovementRecord> Movements)> GetStockDashboardAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();

        var items = new List<StockItemRecord>();
        await using (var cmd = new NpgsqlCommand("""
            SELECT id, sku, item_name, category, unit, quantity_on_hand, reorder_level, unit_cost, updated_at
            FROM stock_items
            ORDER BY CASE WHEN quantity_on_hand <= reorder_level THEN 0 ELSE 1 END, item_name ASC
            """, conn))
        await using (var r = await cmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                items.Add(new StockItemRecord
                {
                    Id = r.GetInt64(0),
                    Sku = r.GetString(1),
                    ItemName = r.GetString(2),
                    Category = r.GetString(3),
                    Unit = r.GetString(4),
                    QuantityOnHand = r.GetInt32(5),
                    ReorderLevel = r.GetInt32(6),
                    UnitCost = r.GetDouble(7),
                    UpdatedAt = r.GetFieldValue<DateTimeOffset>(8).ToUniversalTime().ToString("O"),
                });
            }
        }

        var summary = new StockSummary
        {
            TotalSkus = items.Count,
            TotalUnits = items.Sum(i => (long)i.QuantityOnHand),
            LowStockCount = items.Count(i => i.QuantityOnHand <= i.ReorderLevel),
            TotalValuation = Math.Round(items.Sum(i => i.QuantityOnHand * i.UnitCost), 2),
        };

        var movements = new List<StockMovementRecord>();
        await using (var movCmd = new NpgsqlCommand("""
            SELECT id, stock_item_id, item_name, movement_type, quantity_delta, reference_code, notes, created_at
            FROM stock_movements
            ORDER BY id DESC
            LIMIT 40
            """, conn))
        await using (var r = await movCmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                movements.Add(new StockMovementRecord
                {
                    Id = r.GetInt64(0),
                    StockItemId = r.GetInt64(1),
                    ItemName = r.GetString(2),
                    MovementType = r.GetString(3),
                    QuantityDelta = r.GetInt32(4),
                    ReferenceCode = r.IsDBNull(5) ? null : r.GetString(5),
                    Notes = r.GetString(6),
                    CreatedAt = r.GetFieldValue<DateTimeOffset>(7).ToUniversalTime().ToString("O"),
                });
            }
        }

        return (items, summary, movements);
    }

    public async Task<StockItemRecord?> GetStockItemByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand(
            "SELECT id, sku, item_name, category, unit, quantity_on_hand, reorder_level, unit_cost, updated_at FROM stock_items WHERE id = @id",
            conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new StockItemRecord
        {
            Id = r.GetInt64(0),
            Sku = r.GetString(1),
            ItemName = r.GetString(2),
            Category = r.GetString(3),
            Unit = r.GetString(4),
            QuantityOnHand = r.GetInt32(5),
            ReorderLevel = r.GetInt32(6),
            UnitCost = r.GetDouble(7),
            UpdatedAt = r.GetFieldValue<DateTimeOffset>(8).ToUniversalTime().ToString("O"),
        };
    }

    public async Task<long> CreateStockItemAsync(StockItemRecord item)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        long id;
        await using (var cmd = new NpgsqlCommand("""
            INSERT INTO stock_items (sku, item_name, category, unit, quantity_on_hand, reorder_level, unit_cost, updated_at)
            VALUES (@sku, @name, @cat, @unit, @qty, @reorder, @cost, NOW())
            RETURNING id
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue("sku", item.Sku);
            cmd.Parameters.AddWithValue("name", item.ItemName);
            cmd.Parameters.AddWithValue("cat", item.Category);
            cmd.Parameters.AddWithValue("unit", item.Unit);
            cmd.Parameters.AddWithValue("qty", Math.Max(0, item.QuantityOnHand));
            cmd.Parameters.AddWithValue("reorder", Math.Max(0, item.ReorderLevel));
            cmd.Parameters.AddWithValue("cost", Math.Max(0, item.UnitCost));
            id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        }

        if (item.QuantityOnHand > 0)
        {
            await using var movCmd = new NpgsqlCommand("""
                INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, notes, created_at)
                VALUES (@itemId, @name, 'restock', @delta, 'Opening stock balance', NOW())
                """, conn, tx);
            movCmd.Parameters.AddWithValue("itemId", id);
            movCmd.Parameters.AddWithValue("name", item.ItemName);
            movCmd.Parameters.AddWithValue("delta", item.QuantityOnHand);
            await movCmd.ExecuteNonQueryAsync();
        }

        await tx.CommitAsync();
        return id;
    }

    public async Task<StockItemRecord?> UpdateStockItemAsync(StockItemRecord item)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            UPDATE stock_items
            SET sku = @sku,
                item_name = @name,
                category = @cat,
                unit = @unit,
                quantity_on_hand = @qty,
                reorder_level = @reorder,
                unit_cost = @cost,
                updated_at = NOW()
            WHERE id = @id
            RETURNING id, sku, item_name, category, unit, quantity_on_hand, reorder_level, unit_cost, updated_at
            """, conn);
        cmd.Parameters.AddWithValue("id", item.Id);
        cmd.Parameters.AddWithValue("sku", item.Sku);
        cmd.Parameters.AddWithValue("name", item.ItemName);
        cmd.Parameters.AddWithValue("cat", item.Category);
        cmd.Parameters.AddWithValue("unit", item.Unit);
        cmd.Parameters.AddWithValue("qty", Math.Max(0, item.QuantityOnHand));
        cmd.Parameters.AddWithValue("reorder", Math.Max(0, item.ReorderLevel));
        cmd.Parameters.AddWithValue("cost", Math.Max(0, item.UnitCost));
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new StockItemRecord
        {
            Id = r.GetInt64(0),
            Sku = r.GetString(1),
            ItemName = r.GetString(2),
            Category = r.GetString(3),
            Unit = r.GetString(4),
            QuantityOnHand = r.GetInt32(5),
            ReorderLevel = r.GetInt32(6),
            UnitCost = r.GetDouble(7),
            UpdatedAt = r.GetFieldValue<DateTimeOffset>(8).ToUniversalTime().ToString("O"),
        };
    }

    public async Task<bool> DeleteStockItemAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM stock_items WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<StockItemRecord?> AdjustStockAsync(long stockItemId, string movementType, int quantityDelta, string? referenceCode, string notes)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        StockItemRecord? updated = null;
        await using (var cmd = new NpgsqlCommand("""
            UPDATE stock_items
            SET quantity_on_hand = GREATEST(0, quantity_on_hand + @delta),
                updated_at = NOW()
            WHERE id = @id
            RETURNING id, sku, item_name, category, unit, quantity_on_hand, reorder_level, unit_cost, updated_at
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue("id", stockItemId);
            cmd.Parameters.AddWithValue("delta", quantityDelta);
            await using var r = await cmd.ExecuteReaderAsync();
            if (await r.ReadAsync())
            {
                updated = new StockItemRecord
                {
                    Id = r.GetInt64(0),
                    Sku = r.GetString(1),
                    ItemName = r.GetString(2),
                    Category = r.GetString(3),
                    Unit = r.GetString(4),
                    QuantityOnHand = r.GetInt32(5),
                    ReorderLevel = r.GetInt32(6),
                    UnitCost = r.GetDouble(7),
                    UpdatedAt = r.GetFieldValue<DateTimeOffset>(8).ToUniversalTime().ToString("O"),
                };
            }
        }

        if (updated is null)
        {
            await tx.RollbackAsync();
            return null;
        }

        await using (var movCmd = new NpgsqlCommand("""
            INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, reference_code, notes, created_at)
            VALUES (@itemId, @name, @type, @delta, @ref, @notes, NOW())
            """, conn, tx))
        {
            movCmd.Parameters.AddWithValue("itemId", stockItemId);
            movCmd.Parameters.AddWithValue("name", updated.ItemName);
            movCmd.Parameters.AddWithValue("type", movementType);
            movCmd.Parameters.AddWithValue("delta", quantityDelta);
            movCmd.Parameters.AddWithValue("ref", (object?)referenceCode ?? DBNull.Value);
            movCmd.Parameters.AddWithValue("notes", notes);
            await movCmd.ExecuteNonQueryAsync();
        }

        await tx.CommitAsync();
        return updated;
    }

    public async Task<List<SupplierOrderRecord>> GetSupplierOrdersAsync(string? status = null, long? supplierId = null)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        var where = new List<string>();
        await using var cmd = conn.CreateCommand();

        if (!string.IsNullOrWhiteSpace(status) && status is "ordered" or "in_transit" or "received" or "cancelled")
        {
            where.Add("po.status = @status");
            cmd.Parameters.AddWithValue("status", status);
        }

        if (supplierId is > 0)
        {
            where.Add("po.supplier_id = @supplierId");
            cmd.Parameters.AddWithValue("supplierId", supplierId.Value);
        }

        var whereSql = where.Count > 0 ? $"WHERE {string.Join(" AND ", where)}" : string.Empty;
        cmd.CommandText = $"""
            SELECT po.id, po.po_code, po.supplier_id, s.name AS supplier_name, s.phone AS supplier_phone,
                   po.stock_item_id, po.item_name, po.quantity, po.unit_cost, po.total_cost,
                   po.status, po.expected_date, po.notes, po.created_at, po.received_at
            FROM supplier_orders po
            JOIN suppliers s ON s.id = po.supplier_id
            {whereSql}
            ORDER BY po.id DESC
            LIMIT 100
            """;

        var list = new List<SupplierOrderRecord>();
        await using var r = await cmd.ExecuteReaderAsync();
        while (await r.ReadAsync())
        {
            list.Add(new SupplierOrderRecord
            {
                Id = r.GetInt64(0),
                PoCode = r.GetString(1),
                SupplierId = r.GetInt64(2),
                SupplierName = r.GetString(3),
                SupplierPhone = r.GetString(4),
                StockItemId = r.IsDBNull(5) ? null : r.GetInt64(5),
                ItemName = r.GetString(6),
                Quantity = r.GetInt32(7),
                UnitCost = r.GetDouble(8),
                TotalCost = r.GetDouble(9),
                Status = r.GetString(10),
                ExpectedDate = r.GetString(11),
                Notes = r.GetString(12),
                CreatedAt = r.GetFieldValue<DateTimeOffset>(13).ToUniversalTime().ToString("O"),
                ReceivedAt = r.IsDBNull(14) ? null : r.GetFieldValue<DateTimeOffset>(14).ToUniversalTime().ToString("O"),
            });
        }

        return list;
    }

    public async Task<(long Id, string PoCode)> CreateSupplierOrderAsync(SupplierOrderRecord order)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var seqCmd = new NpgsqlCommand("SELECT nextval('supplier_po_seq')", conn);
        var seqVal = Convert.ToInt64(await seqCmd.ExecuteScalarAsync() ?? 10001);
        var poCode = $"PO-{seqVal}";

        await using var cmd = new NpgsqlCommand("""
            INSERT INTO supplier_orders (po_code, supplier_id, stock_item_id, item_name, quantity, unit_cost, total_cost, status, expected_date, notes, created_at)
            VALUES (@code, @supplierId, @itemId, @itemName, @qty, @unitCost, @totalCost, 'ordered', @expectedDate, @notes, NOW())
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("code", poCode);
        cmd.Parameters.AddWithValue("supplierId", order.SupplierId);
        cmd.Parameters.AddWithValue("itemId", (object?)order.StockItemId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("itemName", order.ItemName);
        cmd.Parameters.AddWithValue("qty", order.Quantity);
        cmd.Parameters.AddWithValue("unitCost", order.UnitCost);
        cmd.Parameters.AddWithValue("totalCost", order.TotalCost);
        cmd.Parameters.AddWithValue("expectedDate", order.ExpectedDate);
        cmd.Parameters.AddWithValue("notes", order.Notes);

        var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        return (id, poCode);
    }

    public async Task<SupplierOrderRecord?> UpdateSupplierOrderStatusAsync(long id, string newStatus)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        string? prevStatus = null;
        long? stockItemId = null;
        string itemName = string.Empty;
        string poCode = string.Empty;
        int qty = 0;

        await using (var getCmd = new NpgsqlCommand(
            "SELECT status, stock_item_id, item_name, po_code, quantity FROM supplier_orders WHERE id = @id FOR UPDATE",
            conn, tx))
        {
            getCmd.Parameters.AddWithValue("id", id);
            await using var r = await getCmd.ExecuteReaderAsync();
            if (!await r.ReadAsync())
            {
                await tx.RollbackAsync();
                return null;
            }
            prevStatus = r.GetString(0);
            stockItemId = r.IsDBNull(1) ? null : r.GetInt64(1);
            itemName = r.GetString(2);
            poCode = r.GetString(3);
            qty = r.GetInt32(4);
        }

        await using (var updCmd = new NpgsqlCommand("""
            UPDATE supplier_orders
            SET status = @status,
                received_at = CASE WHEN @status = 'received' THEN NOW() ELSE received_at END
            WHERE id = @id
            """, conn, tx))
        {
            updCmd.Parameters.AddWithValue("id", id);
            updCmd.Parameters.AddWithValue("status", newStatus);
            await updCmd.ExecuteNonQueryAsync();
        }

        // Atomically credit stock when transitioning into 'received' for the first time
        if (newStatus == "received" && prevStatus != "received" && stockItemId.HasValue)
        {
            await using (var stockCmd = new NpgsqlCommand("""
                UPDATE stock_items
                SET quantity_on_hand = quantity_on_hand + @qty,
                    updated_at = NOW()
                WHERE id = @itemId
                """, conn, tx))
            {
                stockCmd.Parameters.AddWithValue("itemId", stockItemId.Value);
                stockCmd.Parameters.AddWithValue("qty", qty);
                await stockCmd.ExecuteNonQueryAsync();
            }

            await using (var movCmd = new NpgsqlCommand("""
                INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, reference_code, notes, created_at)
                VALUES (@itemId, @name, 'restock', @qty, @poCode, 'Received from supplier PO', NOW())
                """, conn, tx))
            {
                movCmd.Parameters.AddWithValue("itemId", stockItemId.Value);
                movCmd.Parameters.AddWithValue("name", itemName);
                movCmd.Parameters.AddWithValue("qty", qty);
                movCmd.Parameters.AddWithValue("poCode", poCode);
                await movCmd.ExecuteNonQueryAsync();
            }
        }

        await tx.CommitAsync();
        var orders = await GetSupplierOrdersAsync();
        return orders.FirstOrDefault(o => o.Id == id);
    }

    public async Task<bool> DeleteSupplierOrderAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM supplier_orders WHERE id = @id", conn);
        cmd.Parameters.AddWithValue("id", id);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }
}
