using Npgsql;
using Waters.Api.Models;

namespace Waters.Api.Data;

public sealed partial class PostgresWatersRepository
{
    public async Task<List<SupplierRecord>> GetSuppliersAsync()
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT s.id, s.name, s.contact_name, s.phone, s.email, s.gst_number, s.fssai_license, s.payment_terms,
                   s.area_name, s.address, s.notes, s.active, s.created_at,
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
                GstNumber = r.GetString(5),
                FssaiLicense = r.GetString(6),
                PaymentTerms = r.GetString(7),
                AreaName = r.GetString(8),
                Address = r.GetString(9),
                Notes = r.GetString(10),
                Active = r.GetInt32(11),
                CreatedAt = r.GetFieldValue<DateTimeOffset>(12).ToUniversalTime().ToString("O"),
                TotalOrders = r.GetInt64(13),
                TotalSpend = r.GetDouble(14),
            });
        }
        return rows;
    }

    public async Task<SupplierRecord?> GetSupplierByIdAsync(long id)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT id, name, contact_name, phone, email, gst_number, fssai_license, payment_terms,
                   area_name, address, notes, active, created_at
            FROM suppliers WHERE id = @id
            """, conn);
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
            GstNumber = r.GetString(5),
            FssaiLicense = r.GetString(6),
            PaymentTerms = r.GetString(7),
            AreaName = r.GetString(8),
            Address = r.GetString(9),
            Notes = r.GetString(10),
            Active = r.GetInt32(11),
            CreatedAt = r.GetFieldValue<DateTimeOffset>(12).ToUniversalTime().ToString("O"),
        };
    }

    public async Task<long> CreateSupplierAsync(SupplierRecord supplier)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO suppliers (name, contact_name, phone, email, gst_number, fssai_license, payment_terms, area_name, address, notes, active, created_at)
            VALUES (@name, @contact, @phone, @email, @gst, @fssai, @terms, @area, @addr, @notes, 1, NOW())
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("name", supplier.Name);
        cmd.Parameters.AddWithValue("contact", supplier.ContactName);
        cmd.Parameters.AddWithValue("phone", supplier.Phone);
        cmd.Parameters.AddWithValue("email", supplier.Email);
        cmd.Parameters.AddWithValue("gst", supplier.GstNumber);
        cmd.Parameters.AddWithValue("fssai", supplier.FssaiLicense);
        cmd.Parameters.AddWithValue("terms", supplier.PaymentTerms);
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
                gst_number = @gst,
                fssai_license = @fssai,
                payment_terms = @terms,
                area_name = @area,
                address = @addr,
                notes = @notes
            WHERE id = @id
            RETURNING id, name, contact_name, phone, email, gst_number, fssai_license, payment_terms, area_name, address, notes, active, created_at
            """, conn);
        cmd.Parameters.AddWithValue("id", supplier.Id);
        cmd.Parameters.AddWithValue("name", supplier.Name);
        cmd.Parameters.AddWithValue("contact", supplier.ContactName);
        cmd.Parameters.AddWithValue("phone", supplier.Phone);
        cmd.Parameters.AddWithValue("email", supplier.Email);
        cmd.Parameters.AddWithValue("gst", supplier.GstNumber);
        cmd.Parameters.AddWithValue("fssai", supplier.FssaiLicense);
        cmd.Parameters.AddWithValue("terms", supplier.PaymentTerms);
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
            GstNumber = r.GetString(5),
            FssaiLicense = r.GetString(6),
            PaymentTerms = r.GetString(7),
            AreaName = r.GetString(8),
            Address = r.GetString(9),
            Notes = r.GetString(10),
            Active = r.GetInt32(11),
            CreatedAt = r.GetFieldValue<DateTimeOffset>(12).ToUniversalTime().ToString("O"),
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
            SELECT id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                   reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
            FROM stock_items
            ORDER BY CASE WHEN quantity_on_hand <= reorder_level THEN 0 ELSE 1 END, item_name ASC
            """, conn))
        await using (var r = await cmd.ExecuteReaderAsync())
        {
            while (await r.ReadAsync())
            {
                items.Add(ReadStockItem(r));
            }
        }

        long cansWithCustomers = 0;
        await using (var custCmd = new NpgsqlCommand("SELECT COALESCE(SUM(cans_held), 0) FROM customers", conn))
        {
            cansWithCustomers = Convert.ToInt64(await custCmd.ExecuteScalarAsync() ?? 0);
        }

        long committedCans = 0;
        await using (var commitCmd = new NpgsqlCommand(
            "SELECT COALESCE(SUM(can_count), 0) FROM orders WHERE status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')",
            conn))
        {
            committedCans = Convert.ToInt64(await commitCmd.ExecuteScalarAsync() ?? 0);
        }

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var soonCutoff = today.AddDays(15);
        var expiringSoon = items.Count(i =>
            !string.IsNullOrWhiteSpace(i.ExpiryDate) &&
            DateOnly.TryParse(i.ExpiryDate, out var exp) &&
            exp <= soonCutoff);

        var totalUnits = items.Sum(i => (long)i.QuantityOnHand);
        var totalEmptyCans = items.Sum(i => (long)i.EmptyQty);

        var summary = new StockSummary
        {
            TotalSkus = items.Count,
            TotalUnits = totalUnits,
            CommittedCans = committedCans,
            ActualAvailableUnits = Math.Max(0, totalUnits - committedCans),
            TotalDepotPhysical = totalUnits + totalEmptyCans,
            TotalEmptyCans = totalEmptyCans,
            TotalDamagedCans = items.Sum(i => (long)i.DamagedQty),
            CansWithCustomers = cansWithCustomers,
            LowStockCount = items.Count(i => i.QuantityOnHand <= i.ReorderLevel),
            ExpiringSoonCount = expiringSoon,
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
        await using var cmd = new NpgsqlCommand("""
            SELECT id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                   reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
            FROM stock_items WHERE id = @id
            """, conn);
        cmd.Parameters.AddWithValue("id", id);
        await using var r = await cmd.ExecuteReaderAsync();
        return await r.ReadAsync() ? ReadStockItem(r) : null;
    }

    public async Task<long> CreateStockItemAsync(StockItemRecord item)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        long id;
        await using (var cmd = new NpgsqlCommand("""
            INSERT INTO stock_items (
                sku, item_name, category, unit, is_returnable,
                quantity_on_hand, empty_qty, damaged_qty, reorder_level,
                unit_cost, selling_price, batch_number, expiry_date, updated_at
            )
            VALUES (
                @sku, @name, @cat, @unit, @ret,
                @qty, @empty, @damaged, @reorder,
                @cost, @price, @batch, @expiry, NOW()
            )
            RETURNING id
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue("sku", item.Sku);
            cmd.Parameters.AddWithValue("name", item.ItemName);
            cmd.Parameters.AddWithValue("cat", item.Category);
            cmd.Parameters.AddWithValue("unit", item.Unit);
            cmd.Parameters.AddWithValue("ret", item.IsReturnable);
            cmd.Parameters.AddWithValue("qty", Math.Max(0, item.QuantityOnHand));
            cmd.Parameters.AddWithValue("empty", Math.Max(0, item.EmptyQty));
            cmd.Parameters.AddWithValue("damaged", Math.Max(0, item.DamagedQty));
            cmd.Parameters.AddWithValue("reorder", Math.Max(0, item.ReorderLevel));
            cmd.Parameters.AddWithValue("cost", Math.Max(0, item.UnitCost));
            cmd.Parameters.AddWithValue("price", Math.Max(0, item.SellingPrice));
            cmd.Parameters.AddWithValue("batch", item.BatchNumber);
            cmd.Parameters.AddWithValue("expiry", item.ExpiryDate);
            id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        }

        if (item.QuantityOnHand > 0)
        {
            await using var movCmd = new NpgsqlCommand("""
                INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, notes, created_at)
                VALUES (@itemId, @name, 'restock', @delta, 'Opening filled stock balance', NOW())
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
                is_returnable = @ret,
                quantity_on_hand = @qty,
                empty_qty = @empty,
                damaged_qty = @damaged,
                reorder_level = @reorder,
                unit_cost = @cost,
                selling_price = @price,
                batch_number = @batch,
                expiry_date = @expiry,
                updated_at = NOW()
            WHERE id = @id
            RETURNING id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                      reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
            """, conn);
        cmd.Parameters.AddWithValue("id", item.Id);
        cmd.Parameters.AddWithValue("sku", item.Sku);
        cmd.Parameters.AddWithValue("name", item.ItemName);
        cmd.Parameters.AddWithValue("cat", item.Category);
        cmd.Parameters.AddWithValue("unit", item.Unit);
        cmd.Parameters.AddWithValue("ret", item.IsReturnable);
        cmd.Parameters.AddWithValue("qty", Math.Max(0, item.QuantityOnHand));
        cmd.Parameters.AddWithValue("empty", Math.Max(0, item.EmptyQty));
        cmd.Parameters.AddWithValue("damaged", Math.Max(0, item.DamagedQty));
        cmd.Parameters.AddWithValue("reorder", Math.Max(0, item.ReorderLevel));
        cmd.Parameters.AddWithValue("cost", Math.Max(0, item.UnitCost));
        cmd.Parameters.AddWithValue("price", Math.Max(0, item.SellingPrice));
        cmd.Parameters.AddWithValue("batch", item.BatchNumber);
        cmd.Parameters.AddWithValue("expiry", item.ExpiryDate);
        await using var r = await cmd.ExecuteReaderAsync();
        return await r.ReadAsync() ? ReadStockItem(r) : null;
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

        // Bisleri-grade movement rules:
        // - return: adds returned empty jars into empty_qty
        // - damaged: reduces filled stock (if negative or positive count) and increments damaged_qty
        // - restock / dispatch / adjustment: adjusts filled quantity_on_hand
        var updateSql = movementType switch
        {
            "return" => """
                UPDATE stock_items
                SET empty_qty = GREATEST(0, empty_qty + @absDelta),
                    updated_at = NOW()
                WHERE id = @id
                RETURNING id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                          reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
                """,
            "damaged" => """
                UPDATE stock_items
                SET quantity_on_hand = GREATEST(0, quantity_on_hand - @absDelta),
                    damaged_qty = damaged_qty + @absDelta,
                    updated_at = NOW()
                WHERE id = @id
                RETURNING id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                          reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
                """,
            _ => """
                UPDATE stock_items
                SET quantity_on_hand = GREATEST(0, quantity_on_hand + @delta),
                    updated_at = NOW()
                WHERE id = @id
                RETURNING id, sku, item_name, category, unit, is_returnable, quantity_on_hand, empty_qty, damaged_qty,
                          reorder_level, unit_cost, selling_price, batch_number, expiry_date, updated_at
                """,
        };

        StockItemRecord? updated = null;
        await using (var cmd = new NpgsqlCommand(updateSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("id", stockItemId);
            cmd.Parameters.AddWithValue("delta", quantityDelta);
            cmd.Parameters.AddWithValue("absDelta", Math.Abs(quantityDelta));
            await using var r = await cmd.ExecuteReaderAsync();
            if (await r.ReadAsync())
            {
                updated = ReadStockItem(r);
            }
        }

        if (updated is null)
        {
            await tx.RollbackAsync();
            return null;
        }

        var loggedDelta = movementType == "damaged" ? -Math.Abs(quantityDelta) : quantityDelta;
        await using (var movCmd = new NpgsqlCommand("""
            INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, reference_code, notes, created_at)
            VALUES (@itemId, @name, @type, @delta, @ref, @notes, NOW())
            """, conn, tx))
        {
            movCmd.Parameters.AddWithValue("itemId", stockItemId);
            movCmd.Parameters.AddWithValue("name", updated.ItemName);
            movCmd.Parameters.AddWithValue("type", movementType);
            movCmd.Parameters.AddWithValue("delta", loggedDelta);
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
            SELECT po.id, po.po_code, po.po_type, po.supplier_id, s.name AS supplier_name, s.phone AS supplier_phone,
                   po.stock_item_id, po.item_name, po.quantity, po.empty_cans_sent, po.damaged_qty,
                   po.unit_cost, po.total_cost, po.status, po.qc_status, po.batch_number, po.expiry_date,
                   po.expected_date, po.notes, po.created_at, po.received_at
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
                PoType = r.GetString(2),
                SupplierId = r.GetInt64(3),
                SupplierName = r.GetString(4),
                SupplierPhone = r.GetString(5),
                StockItemId = r.IsDBNull(6) ? null : r.GetInt64(6),
                ItemName = r.GetString(7),
                Quantity = r.GetInt32(8),
                EmptyCansSent = r.GetInt32(9),
                DamagedQty = r.GetInt32(10),
                UnitCost = r.GetDouble(11),
                TotalCost = r.GetDouble(12),
                Status = r.GetString(13),
                QcStatus = r.GetString(14),
                BatchNumber = r.GetString(15),
                ExpiryDate = r.GetString(16),
                ExpectedDate = r.GetString(17),
                Notes = r.GetString(18),
                CreatedAt = r.GetFieldValue<DateTimeOffset>(19).ToUniversalTime().ToString("O"),
                ReceivedAt = r.IsDBNull(20) ? null : r.GetFieldValue<DateTimeOffset>(20).ToUniversalTime().ToString("O"),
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
            INSERT INTO supplier_orders (
                po_code, po_type, supplier_id, stock_item_id, item_name,
                quantity, empty_cans_sent, unit_cost, total_cost, status, expected_date, notes, created_at
            )
            VALUES (
                @code, @poType, @supplierId, @itemId, @itemName,
                @qty, @emptySent, @unitCost, @totalCost, 'ordered', @expectedDate, @notes, NOW()
            )
            RETURNING id
            """, conn);
        cmd.Parameters.AddWithValue("code", poCode);
        cmd.Parameters.AddWithValue("poType", order.PoType);
        cmd.Parameters.AddWithValue("supplierId", order.SupplierId);
        cmd.Parameters.AddWithValue("itemId", (object?)order.StockItemId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("itemName", order.ItemName);
        cmd.Parameters.AddWithValue("qty", order.Quantity);
        cmd.Parameters.AddWithValue("emptySent", Math.Max(0, order.EmptyCansSent));
        cmd.Parameters.AddWithValue("unitCost", order.UnitCost);
        cmd.Parameters.AddWithValue("totalCost", order.TotalCost);
        cmd.Parameters.AddWithValue("expectedDate", order.ExpectedDate);
        cmd.Parameters.AddWithValue("notes", order.Notes);

        var id = Convert.ToInt64(await cmd.ExecuteScalarAsync() ?? 0);
        return (id, poCode);
    }

    public async Task<SupplierOrderRecord?> UpdateSupplierOrderStatusAsync(
        long id,
        string newStatus,
        string? batchNumber = null,
        string? expiryDate = null,
        int? damagedQty = null,
        int? emptyCansSent = null,
        string? qcStatus = null)
    {
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        string prevStatus;
        string poType;
        long? stockItemId;
        string itemName;
        string poCode;
        int qty;
        int existingEmptySent;

        await using (var getCmd = new NpgsqlCommand(
            "SELECT status, po_type, stock_item_id, item_name, po_code, quantity, empty_cans_sent FROM supplier_orders WHERE id = @id FOR UPDATE",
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
            poType = r.GetString(1);
            stockItemId = r.IsDBNull(2) ? null : r.GetInt64(2);
            itemName = r.GetString(3);
            poCode = r.GetString(4);
            qty = r.GetInt32(5);
            existingEmptySent = r.GetInt32(6);
        }

        var finalDamaged = Math.Min(qty, Math.Max(0, damagedQty ?? 0));
        var finalEmptySent = Math.Max(0, emptyCansSent ?? existingEmptySent);
        var finalBatch = (batchNumber ?? string.Empty).Trim();
        var finalExpiry = (expiryDate ?? string.Empty).Trim();
        var finalQc = qcStatus is "pending" or "passed" or "partial" or "rejected"
            ? qcStatus
            : (newStatus == "received" ? (finalDamaged > 0 ? "partial" : "passed") : "pending");

        await using (var updCmd = new NpgsqlCommand("""
            UPDATE supplier_orders
            SET status = @status,
                qc_status = CASE WHEN @status = 'received' THEN @qc ELSE qc_status END,
                damaged_qty = CASE WHEN @status = 'received' THEN @damaged ELSE damaged_qty END,
                empty_cans_sent = @emptySent,
                batch_number = CASE WHEN @batch <> '' THEN @batch ELSE batch_number END,
                expiry_date = CASE WHEN @expiry <> '' THEN @expiry ELSE expiry_date END,
                received_at = CASE WHEN @status = 'received' THEN NOW() ELSE received_at END
            WHERE id = @id
            """, conn, tx))
        {
            updCmd.Parameters.AddWithValue("id", id);
            updCmd.Parameters.AddWithValue("status", newStatus);
            updCmd.Parameters.AddWithValue("qc", finalQc);
            updCmd.Parameters.AddWithValue("damaged", finalDamaged);
            updCmd.Parameters.AddWithValue("emptySent", finalEmptySent);
            updCmd.Parameters.AddWithValue("batch", finalBatch);
            updCmd.Parameters.AddWithValue("expiry", finalExpiry);
            await updCmd.ExecuteNonQueryAsync();
        }

        // Atomic GRN stock update on first transition into 'received'
        if (newStatus == "received" && prevStatus != "received" && stockItemId.HasValue)
        {
            var goodQty = Math.Max(0, qty - finalDamaged);
            var emptiesToDeduct = poType == "refill_exchange" ? finalEmptySent : 0;

            await using (var stockCmd = new NpgsqlCommand("""
                UPDATE stock_items
                SET quantity_on_hand = quantity_on_hand + @goodQty,
                    damaged_qty = damaged_qty + @damaged,
                    empty_qty = GREATEST(0, empty_qty - @emptiesDeduct),
                    batch_number = CASE WHEN @batch <> '' THEN @batch ELSE batch_number END,
                    expiry_date = CASE WHEN @expiry <> '' THEN @expiry ELSE expiry_date END,
                    updated_at = NOW()
                WHERE id = @itemId
                """, conn, tx))
            {
                stockCmd.Parameters.AddWithValue("itemId", stockItemId.Value);
                stockCmd.Parameters.AddWithValue("goodQty", goodQty);
                stockCmd.Parameters.AddWithValue("damaged", finalDamaged);
                stockCmd.Parameters.AddWithValue("emptiesDeduct", emptiesToDeduct);
                stockCmd.Parameters.AddWithValue("batch", finalBatch);
                stockCmd.Parameters.AddWithValue("expiry", finalExpiry);
                await stockCmd.ExecuteNonQueryAsync();
            }

            var noteParts = new List<string> { poType == "refill_exchange" ? "GRN Refill Exchange" : "GRN New Purchase" };
            if (!string.IsNullOrEmpty(finalBatch)) noteParts.Add($"Batch {finalBatch}");
            if (emptiesToDeduct > 0) noteParts.Add($"{emptiesToDeduct} empties swapped");
            if (finalDamaged > 0) noteParts.Add($"{finalDamaged} damaged rejected");

            await using (var movCmd = new NpgsqlCommand("""
                INSERT INTO stock_movements (stock_item_id, item_name, movement_type, quantity_delta, reference_code, notes, created_at)
                VALUES (@itemId, @name, 'restock', @qty, @poCode, @notes, NOW())
                """, conn, tx))
            {
                movCmd.Parameters.AddWithValue("itemId", stockItemId.Value);
                movCmd.Parameters.AddWithValue("name", itemName);
                movCmd.Parameters.AddWithValue("qty", goodQty);
                movCmd.Parameters.AddWithValue("poCode", poCode);
                movCmd.Parameters.AddWithValue("notes", string.Join(" · ", noteParts));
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

    private static StockItemRecord ReadStockItem(NpgsqlDataReader r) => new()
    {
        Id = r.GetInt64(0),
        Sku = r.GetString(1),
        ItemName = r.GetString(2),
        Category = r.GetString(3),
        Unit = r.GetString(4),
        IsReturnable = r.GetBoolean(5),
        QuantityOnHand = r.GetInt32(6),
        EmptyQty = r.GetInt32(7),
        DamagedQty = r.GetInt32(8),
        ReorderLevel = r.GetInt32(9),
        UnitCost = r.GetDouble(10),
        SellingPrice = r.GetDouble(11),
        BatchNumber = r.GetString(12),
        ExpiryDate = r.GetString(13),
        UpdatedAt = r.GetFieldValue<DateTimeOffset>(14).ToUniversalTime().ToString("O"),
    };
}
