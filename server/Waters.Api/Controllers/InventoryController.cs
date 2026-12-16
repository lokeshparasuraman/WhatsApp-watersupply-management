using Microsoft.AspNetCore.Mvc;
using Npgsql;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/inventory")]
public sealed class InventoryController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly IRealtimeNotifier _realtime;

    public InventoryController(IWatersRepository repo, IRealtimeNotifier realtime)
    {
        _repo = repo;
        _realtime = realtime;
    }

    // --- Stock Management (Filled / Empty / Damaged / Batch & Expiry) ---

    [HttpGet("stock")]
    public async Task<IActionResult> GetStock()
    {
        var (items, summary, movements) = await _repo.GetStockDashboardAsync();
        return Ok(new { items, summary, movements });
    }

    [HttpPost("stock")]
    public async Task<IActionResult> CreateStockItem([FromBody] CreateStockItemRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.ItemName) || string.IsNullOrWhiteSpace(body.Sku))
            return BadRequest(new { error = "SKU and product name are required." });

        var category = body.Category is "filled_cans" or "empty_cans" or "jars" or "cases" or "accessories"
            ? body.Category
            : "filled_cans";

        var isReturnable = body.IsReturnable ?? (category is "filled_cans" or "empty_cans");

        try
        {
            var id = await _repo.CreateStockItemAsync(new StockItemRecord
            {
                Sku = body.Sku.Trim().ToUpperInvariant(),
                ItemName = body.ItemName.Trim(),
                Category = category,
                Unit = string.IsNullOrWhiteSpace(body.Unit) ? "cans" : body.Unit.Trim(),
                IsReturnable = isReturnable,
                QuantityOnHand = Math.Max(0, body.QuantityOnHand ?? 0),
                EmptyQty = Math.Max(0, body.EmptyQty ?? 0),
                DamagedQty = Math.Max(0, body.DamagedQty ?? 0),
                ReorderLevel = Math.Max(0, body.ReorderLevel ?? 50),
                UnitCost = Math.Max(0, body.UnitCost ?? 0),
                SellingPrice = Math.Max(0, body.SellingPrice ?? 0),
                BatchNumber = (body.BatchNumber ?? string.Empty).Trim(),
                ExpiryDate = (body.ExpiryDate ?? string.Empty).Trim(),
            });

            await _realtime.NotifyDataUpdatedAsync("inventory");
            return StatusCode(201, new { id });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict(new { error = "A product with this SKU already exists." });
        }
    }

    [HttpPatch("stock/{id:long}")]
    public async Task<IActionResult> UpdateStockItem(long id, [FromBody] CreateStockItemRequest? body)
    {
        var existing = await _repo.GetStockItemByIdAsync(id);
        if (existing is null)
            return NotFound(new { error = "Product not found." });

        var category = body?.Category is "filled_cans" or "empty_cans" or "jars" or "cases" or "accessories"
            ? body.Category
            : existing.Category;

        try
        {
            var updated = await _repo.UpdateStockItemAsync(new StockItemRecord
            {
                Id = id,
                Sku = !string.IsNullOrWhiteSpace(body?.Sku) ? body.Sku.Trim().ToUpperInvariant() : existing.Sku,
                ItemName = !string.IsNullOrWhiteSpace(body?.ItemName) ? body.ItemName.Trim() : existing.ItemName,
                Category = category,
                Unit = !string.IsNullOrWhiteSpace(body?.Unit) ? body.Unit.Trim() : existing.Unit,
                IsReturnable = body?.IsReturnable ?? existing.IsReturnable,
                QuantityOnHand = body?.QuantityOnHand is not null ? Math.Max(0, body.QuantityOnHand.Value) : existing.QuantityOnHand,
                EmptyQty = body?.EmptyQty is not null ? Math.Max(0, body.EmptyQty.Value) : existing.EmptyQty,
                DamagedQty = body?.DamagedQty is not null ? Math.Max(0, body.DamagedQty.Value) : existing.DamagedQty,
                ReorderLevel = body?.ReorderLevel is not null ? Math.Max(0, body.ReorderLevel.Value) : existing.ReorderLevel,
                UnitCost = body?.UnitCost is not null ? Math.Max(0, body.UnitCost.Value) : existing.UnitCost,
                SellingPrice = body?.SellingPrice is not null ? Math.Max(0, body.SellingPrice.Value) : existing.SellingPrice,
                BatchNumber = body?.BatchNumber is not null ? body.BatchNumber.Trim() : existing.BatchNumber,
                ExpiryDate = body?.ExpiryDate is not null ? body.ExpiryDate.Trim() : existing.ExpiryDate,
            });

            await _realtime.NotifyDataUpdatedAsync("inventory");
            return Ok(new { item = updated });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict(new { error = "A product with this SKU already exists." });
        }
    }

    [HttpDelete("stock/{id:long}")]
    public async Task<IActionResult> DeleteStockItem(long id)
    {
        var deleted = await _repo.DeleteStockItemAsync(id);
        if (!deleted)
            return NotFound(new { error = "Product not found." });

        await _repo.LogAuditAsync("owner", "stock_deleted", "stock_item", id.ToString(), null, HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("inventory");
        return Ok(new { deleted = true, id });
    }

    [HttpPost("stock/{id:long}/adjust")]
    public async Task<IActionResult> AdjustStock(long id, [FromBody] AdjustStockRequest? body)
    {
        if (body is null || body.QuantityDelta == 0)
            return BadRequest(new { error = "Non-zero quantity adjustment is required." });

        var movementType = body.MovementType is "restock" or "dispatch" or "return" or "damaged" or "adjustment"
            ? body.MovementType
            : (body.QuantityDelta > 0 ? "restock" : "dispatch");

        var updated = await _repo.AdjustStockAsync(
            id,
            movementType,
            body.QuantityDelta,
            null,
            (body.Notes ?? string.Empty).Trim());

        if (updated is null)
            return NotFound(new { error = "Product not found." });

        await _repo.LogAuditAsync("owner", "stock_adjusted", "stock_item", updated.Sku, $"{movementType} ({body.QuantityDelta:+#;-#;0})", HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("inventory");
        return Ok(new { item = updated });
    }

    // --- Suppliers / Bottling Plants ---

    [HttpGet("suppliers")]
    public async Task<IActionResult> GetSuppliers()
    {
        var rows = await _repo.GetSuppliersAsync();
        return Ok(new { data = rows });
    }

    [HttpPost("suppliers")]
    public async Task<IActionResult> CreateSupplier([FromBody] CreateSupplierRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.Name))
            return BadRequest(new { error = "Supplier / plant name is required." });

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.Phone, out var normalizedPhone))
            return BadRequest(new { error = "Please enter a valid 10-digit supplier mobile number." });

        var id = await _repo.CreateSupplierAsync(new SupplierRecord
        {
            Name = body.Name.Trim(),
            ContactName = (body.ContactName ?? string.Empty).Trim(),
            Phone = normalizedPhone,
            Email = (body.Email ?? string.Empty).Trim(),
            GstNumber = (body.GstNumber ?? string.Empty).Trim().ToUpperInvariant(),
            FssaiLicense = (body.FssaiLicense ?? string.Empty).Trim(),
            PaymentTerms = string.IsNullOrWhiteSpace(body.PaymentTerms) ? "Net 7" : body.PaymentTerms.Trim(),
            AreaName = (body.AreaName ?? string.Empty).Trim(),
            Address = (body.Address ?? string.Empty).Trim(),
            Notes = (body.Notes ?? string.Empty).Trim(),
        });

        await _realtime.NotifyDataUpdatedAsync("inventory");
        return StatusCode(201, new { id });
    }

    [HttpPatch("suppliers/{id:long}")]
    public async Task<IActionResult> UpdateSupplier(long id, [FromBody] CreateSupplierRequest? body)
    {
        var existing = await _repo.GetSupplierByIdAsync(id);
        if (existing is null)
            return NotFound(new { error = "Supplier not found." });

        var phone = existing.Phone;
        if (!string.IsNullOrWhiteSpace(body?.Phone))
        {
            if (!GeoHelper.TryNormalizeTenDigitPhone(body.Phone, out phone))
                return BadRequest(new { error = "Please enter a valid 10-digit supplier mobile number." });
        }

        var updated = await _repo.UpdateSupplierAsync(new SupplierRecord
        {
            Id = id,
            Name = !string.IsNullOrWhiteSpace(body?.Name) ? body.Name.Trim() : existing.Name,
            ContactName = body?.ContactName is not null ? body.ContactName.Trim() : existing.ContactName,
            Phone = phone,
            Email = body?.Email is not null ? body.Email.Trim() : existing.Email,
            GstNumber = body?.GstNumber is not null ? body.GstNumber.Trim().ToUpperInvariant() : existing.GstNumber,
            FssaiLicense = body?.FssaiLicense is not null ? body.FssaiLicense.Trim() : existing.FssaiLicense,
            PaymentTerms = !string.IsNullOrWhiteSpace(body?.PaymentTerms) ? body.PaymentTerms.Trim() : existing.PaymentTerms,
            AreaName = body?.AreaName is not null ? body.AreaName.Trim() : existing.AreaName,
            Address = body?.Address is not null ? body.Address.Trim() : existing.Address,
            Notes = body?.Notes is not null ? body.Notes.Trim() : existing.Notes,
        });

        await _realtime.NotifyDataUpdatedAsync("inventory");
        return Ok(new { data = updated });
    }

    [HttpDelete("suppliers/{id:long}")]
    public async Task<IActionResult> DeleteSupplier(long id)
    {
        try
        {
            var deleted = await _repo.DeleteSupplierAsync(id);
            if (!deleted)
                return NotFound(new { error = "Supplier not found." });

            await _repo.LogAuditAsync("owner", "supplier_deleted", "supplier", id.ToString(), null, HttpContext.Connection.RemoteIpAddress?.ToString());
            await _realtime.NotifyDataUpdatedAsync("inventory");
            return Ok(new { deleted = true, id });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return Conflict(new { error = "Cannot delete supplier with existing purchase orders. Delete their purchase orders first." });
        }
    }

    // --- Supplier Purchase Orders & GRN (Refill Exchange / New Purchase) ---

    [HttpGet("supplier-orders")]
    public async Task<IActionResult> GetSupplierOrders([FromQuery] string? status = null, [FromQuery] long? supplierId = null)
    {
        var rows = await _repo.GetSupplierOrdersAsync(status, supplierId);
        return Ok(new { data = rows });
    }

    [HttpPost("supplier-orders")]
    public async Task<IActionResult> CreateSupplierOrder([FromBody] CreateSupplierOrderRequest? body)
    {
        if (body is null || body.SupplierId <= 0 || body.Quantity <= 0)
            return BadRequest(new { error = "Supplier and positive quantity are required." });

        var supplier = await _repo.GetSupplierByIdAsync(body.SupplierId);
        if (supplier is null)
            return NotFound(new { error = "Supplier not found." });

        var poType = body.PoType == "new_purchase" ? "new_purchase" : "refill_exchange";
        var itemName = (body.ItemName ?? string.Empty).Trim();
        var unitCost = Math.Max(0, body.UnitCost);
        if (body.StockItemId is > 0)
        {
            var stockItem = await _repo.GetStockItemByIdAsync(body.StockItemId.Value);
            if (stockItem is null)
                return NotFound(new { error = "Selected product not found." });
            if (string.IsNullOrEmpty(itemName))
                itemName = stockItem.ItemName;
            if (unitCost <= 0)
                unitCost = stockItem.UnitCost;
        }

        if (string.IsNullOrEmpty(itemName))
            return BadRequest(new { error = "Select a product or provide a product name." });

        var expectedDate = string.IsNullOrWhiteSpace(body.ExpectedDate)
            ? DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd")
            : body.ExpectedDate.Trim();

        var (id, poCode) = await _repo.CreateSupplierOrderAsync(new SupplierOrderRecord
        {
            PoType = poType,
            SupplierId = body.SupplierId,
            StockItemId = body.StockItemId,
            ItemName = itemName,
            Quantity = body.Quantity,
            EmptyCansSent = poType == "refill_exchange" ? Math.Max(0, body.EmptyCansSent ?? 0) : 0,
            UnitCost = unitCost,
            TotalCost = Math.Round(unitCost * body.Quantity, 2),
            ExpectedDate = expectedDate,
            Notes = (body.Notes ?? string.Empty).Trim(),
        });

        await _realtime.NotifyDataUpdatedAsync("inventory");
        return StatusCode(201, new { id, po_code = poCode });
    }

    [HttpPatch("supplier-orders/{id:long}/status")]
    public async Task<IActionResult> UpdateSupplierOrderStatus(long id, [FromBody] UpdateSupplierOrderStatusRequest? body)
    {
        var status = body?.Status ?? string.Empty;
        if (status is not ("ordered" or "in_transit" or "received" or "cancelled"))
            return BadRequest(new { error = "Invalid status. Use ordered, in_transit, received, or cancelled." });

        var updated = await _repo.UpdateSupplierOrderStatusAsync(
            id,
            status,
            body?.BatchNumber,
            body?.ExpiryDate,
            body?.DamagedQty,
            body?.EmptyCansSent,
            body?.QcStatus);
        if (updated is null)
            return NotFound(new { error = "Supplier order not found." });

        await _repo.LogAuditAsync("owner", "supplier_order_status", "supplier_order", updated.PoCode, $"{status} (qc={updated.QcStatus})", HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("inventory");
        return Ok(new { data = updated });
    }

    [HttpDelete("supplier-orders/{id:long}")]
    public async Task<IActionResult> DeleteSupplierOrder(long id)
    {
        var deleted = await _repo.DeleteSupplierOrderAsync(id);
        if (!deleted)
            return NotFound(new { error = "Supplier order not found." });

        await _repo.LogAuditAsync("owner", "supplier_order_deleted", "supplier_order", id.ToString(), null, HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyDataUpdatedAsync("inventory");
        return Ok(new { deleted = true, id });
    }
}
