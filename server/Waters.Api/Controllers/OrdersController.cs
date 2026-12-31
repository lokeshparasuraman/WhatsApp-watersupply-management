using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/orders")]
public sealed class OrdersController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly AssignmentService _assignment;
    private readonly IWhatsAppService _whatsApp;
    private readonly IRealtimeNotifier _realtime;
    private readonly IBackgroundTaskQueue _background;
    private readonly IMemoryCache _cache;

    public OrdersController(
        IWatersRepository repo,
        AssignmentService assignment,
        IWhatsAppService whatsApp,
        IRealtimeNotifier realtime,
        IBackgroundTaskQueue background,
        IMemoryCache cache)
    {
        _repo = repo;
        _assignment = assignment;
        _whatsApp = whatsApp;
        _realtime = realtime;
        _background = background;
        _cache = cache;
    }

    [HttpGet]
    public async Task<IActionResult> List(
        [FromQuery] int page = 1,
        [FromQuery] int limit = 25,
        [FromQuery] string sortBy = "booked_at",
        [FromQuery] string sortDir = "desc",
        [FromQuery] string? status = null,
        [FromQuery] string? orderType = null,
        [FromQuery] string? orderSource = null,
        [FromQuery] long? agentId = null,
        [FromQuery] bool unassignedOnly = false,
        [FromQuery] bool assignedOnly = false,
        [FromQuery] bool activeOnly = false,
        [FromQuery] string? phone = null,
        [FromQuery] string? search = null)
    {
        var sw = Stopwatch.StartNew();
        var clampedPage = Math.Max(1, page);
        var clampedLimit = Math.Min(100, Math.Max(1, limit));

        var (rows, total) = await _repo.QueryOrdersAsync(new OrderQueryParams
        {
            Page = clampedPage,
            Limit = clampedLimit,
            SortBy = sortBy,
            SortDir = sortDir,
            Status = status,
            OrderType = orderType,
            OrderSource = orderSource,
            AgentId = agentId,
            UnassignedOnly = unassignedOnly,
            AssignedOnly = assignedOnly,
            ActiveOnly = activeOnly,
            Phone = phone,
            Search = search,
        });

        var totalPages = Math.Max(1, (int)Math.Ceiling(total / (double)clampedLimit));
        return Ok(new
        {
            data = rows,
            meta = new PagedOrdersMeta
            {
                Total = total,
                Page = clampedPage,
                Limit = clampedLimit,
                TotalPages = totalPages,
                QueryTimeMs = Math.Round(sw.Elapsed.TotalMilliseconds, 2),
            },
        });
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateOrderRequest? body)
    {
        if (body is null ||
            string.IsNullOrWhiteSpace(body.CustomerName) ||
            string.IsNullOrWhiteSpace(body.WhatsappNumber) ||
            string.IsNullOrWhiteSpace(body.Address) ||
            string.IsNullOrWhiteSpace(body.AreaName) ||
            string.IsNullOrWhiteSpace(body.Pincode))
        {
            return BadRequest(new { error = "Customer name, phone, address, area, and pincode are required." });
        }

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.WhatsappNumber, out var normalizedWhatsapp))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var contactPhone = string.IsNullOrWhiteSpace(body.ContactPhone)
            ? normalizedWhatsapp
            : (GeoHelper.TryNormalizeTenDigitPhone(body.ContactPhone, out var normalizedContact)
                ? normalizedContact
                : null);
        if (contactPhone is null)
            return BadRequest(new { error = "Please enter a valid 10-digit contact mobile number." });

        var orderType = body.OrderType == "commercial" ? "commercial" : "home";
        var canSize = string.IsNullOrWhiteSpace(body.CanSize) ? "20L Can" : body.CanSize;
        var canCount = Math.Max(1, body.CanCount ?? 2);
        var paymentMode = string.IsNullOrWhiteSpace(body.PaymentMode) ? "cod" : body.PaymentMode;
        var preferredDate = string.IsNullOrWhiteSpace(body.PreferredDate)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : body.PreferredDate;
        var preferredTime = string.IsNullOrWhiteSpace(body.PreferredTime)
            ? "09:00 AM - 11:00 AM"
            : body.PreferredTime;

        var coords = GeoHelper.ResolveCoordinates(body.AreaName, body.Pincode);
        var unitPrice = PricingHelper.GetCanUnitPrice(canSize);
        var totalAmount = unitPrice * canCount;
        var paymentStatus = paymentMode is "upi" or "wallet" ? "paid" : "pending";
        var nowIso = DateTimeOffset.UtcNow.ToString("O");

        var record = new OrderRecord
        {
            OrderType = orderType,
            WhatsappNumber = normalizedWhatsapp,
            ContactPhone = contactPhone,
            CustomerName = body.CustomerName,
            CanSize = canSize,
            CanCount = canCount,
            FestivalName = string.IsNullOrWhiteSpace(body.FestivalName) ? null : body.FestivalName,
            PeopleCount = body.PeopleCount,
            Address = body.Address,
            AreaName = body.AreaName,
            Pincode = body.Pincode,
            Landmark = body.Landmark ?? string.Empty,
            Lat = coords.Lat,
            Lng = coords.Lng,
            PreferredDate = preferredDate,
            PreferredTime = preferredTime,
            Status = OrderStatuses.OrderMade,
            BookedAt = nowIso,
            UpdatedAt = nowIso,
            UnitPrice = unitPrice,
            TotalAmount = totalAmount,
            PaymentMode = paymentMode,
            PaymentStatus = paymentStatus,
            AddressLabel = body.AddressLabel,
            OrderSource = body.OrderSource is "website" or "whatsapp" or "phone" or "subscription" ? body.OrderSource : "website",
        };

        var (id, orderCode) = await _repo.CreateOrderAsync(record);
        var invoiceNumber = record.InvoiceNumber ?? PricingHelper.GenerateInvoiceNumber(orderCode);

        await _repo.UpsertCustomerAsync(new CustomerUpsertInput
        {
            WhatsappNumber = normalizedWhatsapp,
            Name = body.CustomerName,
            Address = body.Address,
            AreaName = body.AreaName,
            Pincode = body.Pincode,
            Landmark = body.Landmark ?? string.Empty,
            Lat = coords.Lat,
            Lng = coords.Lng,
        });

        if (paymentStatus == "paid")
        {
            await _repo.InsertPaymentTransactionAsync(new PaymentTransactionRecord
            {
                OrderCode = orderCode,
                WhatsappNumber = normalizedWhatsapp,
                CustomerName = body.CustomerName,
                Amount = totalAmount,
                PaymentMode = paymentMode,
                TxType = "order_payment",
                Status = "paid",
            });
        }

        await _realtime.NotifyOrderChangedAsync("created", id, orderCode, OrderStatuses.OrderMade);

        var notifyCtx = new OrderNotificationContext
        {
            OrderCode = orderCode,
            WhatsappNumber = normalizedWhatsapp,
            ContactPhone = contactPhone,
            CustomerName = body.CustomerName,
            CanSize = canSize,
            CanCount = canCount,
            Status = OrderStatuses.OrderMade,
            PreferredDate = preferredDate,
            PreferredTime = preferredTime,
            TotalAmount = totalAmount,
            PaymentMode = paymentMode,
            InvoiceNumber = invoiceNumber,
        };
        _background.Enqueue(_ => _whatsApp.SendOrderStatusNotificationAsync(notifyCtx));

        return StatusCode(201, new
        {
            id,
            order_code = orderCode,
            invoice_number = invoiceNumber,
            total_amount = totalAmount,
        });
    }

    [HttpGet("stats")]
    public async Task<IActionResult> Stats()
    {
        var sw = Stopwatch.StartNew();
        if (_cache.TryGetValue(LiveCacheKeys.OrderStats, out OrderStatsResponse? cached) && cached is not null)
        {
            return Ok(cached);
        }
        var stats = await _repo.GetOrderStatsAsync();
        stats.QueryTimeMs = Math.Round(sw.Elapsed.TotalMilliseconds, 2);
        _cache.Set(LiveCacheKeys.OrderStats, stats, TimeSpan.FromSeconds(15));
        return Ok(stats);
    }

    [HttpGet("revenue")]
    public async Task<IActionResult> Revenue([FromQuery] string period = "day")
    {
        var normalized = period?.Trim().ToLowerInvariant() switch
        {
            "week" => "week",
            "month" => "month",
            "year" => "year",
            _ => "day",
        };
        var key = LiveCacheKeys.Revenue(normalized);
        if (_cache.TryGetValue(key, out RevenueResponse? cached) && cached is not null)
        {
            return Ok(cached);
        }
        var revenue = await _repo.GetRevenueAsync(normalized);
        _cache.Set(key, revenue, TimeSpan.FromSeconds(20));
        return Ok(revenue);
    }

    [HttpGet("clusters")]
    public async Task<IActionResult> Clusters(
        [FromQuery] string mode = "distance",
        [FromQuery] double radiusKm = 3,
        [FromQuery] string? date = null,
        [FromQuery] bool includeAssigned = false)
    {
        var normalizedMode = mode == "area" ? "area" : "distance";
        var clampedRadius = Math.Min(25, Math.Max(0.5, radiusKm));
        var clusters = await _assignment.BuildOrderClustersAsync(normalizedMode, clampedRadius, date, includeAssigned);
        return Ok(new { mode = normalizedMode, radiusKm = clampedRadius, clusters });
    }

    [HttpPost("clusters/assign")]
    public async Task<IActionResult> AssignCluster([FromBody] ClusterAssignRequest? body)
    {
        var orderIds = body?.OrderIds?.Where(x => x > 0).ToList() ?? new List<long>();
        var agentId = body?.AgentId ?? 0;
        var method = body?.Method is "manual" or "distance" or "pincode" or "area"
            ? body.Method
            : "distance";

        if (orderIds.Count == 0 || agentId <= 0)
            return BadRequest(new { error = "orderIds and agentId are required." });

        var result = await _assignment.AssignClusterBatchAsync(orderIds, agentId, method);
        if (result is null)
            return NotFound(new { error = "Agent or orders not found." });

        await _realtime.NotifyOrderChangedAsync("cluster_assigned", agentId: result.Value.AgentId);

        return Ok(new
        {
            assignedCount = result.Value.AssignedCount,
            agentId = result.Value.AgentId,
            agentName = result.Value.AgentName,
        });
    }

    [HttpPost("bulk-assign")]
    public async Task<IActionResult> BulkAssign([FromBody] BulkAssignRequest? body)
    {
        var method = body?.Method ?? "pincode";
        if (method is not ("distance" or "pincode" or "area"))
            return BadRequest(new { error = "Bulk assign requires method: distance, pincode, or area." });

        var limit = Math.Min(5000, Math.Max(1, body?.Limit ?? 500));
        var assignedCount = await _assignment.BulkAutoAssignUnassignedAsync(method, limit);
        await _realtime.NotifyOrderChangedAsync("bulk_assigned");
        return Ok(new { assignedCount, method });
    }

    [HttpPatch("{id:long}")]
    public async Task<IActionResult> Update(long id, [FromBody] UpdateOrderRequest? body)
    {
        var existing = await _repo.GetOrderByIdAsync(id);
        if (existing is null)
            return NotFound(new { error = "Order not found." });

        var orderType = body?.OrderType == "commercial" ? "commercial"
            : body?.OrderType == "home" ? "home"
            : existing.OrderType;

        var customerName = !string.IsNullOrWhiteSpace(body?.CustomerName) ? body.CustomerName.Trim() : existing.CustomerName;
        var contactPhone = existing.ContactPhone;
        if (!string.IsNullOrWhiteSpace(body?.ContactPhone))
        {
            if (!GeoHelper.TryNormalizeTenDigitPhone(body.ContactPhone, out contactPhone))
                return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });
        }
        var canSize = !string.IsNullOrWhiteSpace(body?.CanSize) ? body.CanSize : existing.CanSize;
        var canCount = body?.CanCount is not null ? Math.Max(1, body.CanCount.Value) : existing.CanCount;
        var businessName = orderType == "commercial"
            ? (body?.FestivalName is not null ? (string.IsNullOrWhiteSpace(body.FestivalName) ? null : body.FestivalName) : existing.FestivalName)
            : null;
        var peopleCount = orderType == "commercial"
            ? (body?.PeopleCount is not null ? body.PeopleCount : existing.PeopleCount)
            : null;
        var address = body?.Address is not null ? body.Address.Trim() : existing.Address;
        var areaName = body?.AreaName is not null ? body.AreaName.Trim() : existing.AreaName;
        var pincode = body?.Pincode is not null ? body.Pincode.Trim() : existing.Pincode;
        var landmark = body?.Landmark is not null ? body.Landmark.Trim() : existing.Landmark;
        var preferredDate = !string.IsNullOrWhiteSpace(body?.PreferredDate) ? body.PreferredDate : existing.PreferredDate;
        var preferredTime = !string.IsNullOrWhiteSpace(body?.PreferredTime) ? body.PreferredTime : existing.PreferredTime;
        var paymentMode = !string.IsNullOrWhiteSpace(body?.PaymentMode) ? body.PaymentMode : existing.PaymentMode;

        var coords = GeoHelper.ResolveCoordinates(areaName, pincode);
        var unitPrice = PricingHelper.GetCanUnitPrice(canSize);
        var totalAmount = unitPrice * canCount;

        existing.OrderType = orderType;
        existing.CustomerName = customerName;
        existing.ContactPhone = contactPhone;
        existing.CanSize = canSize;
        existing.CanCount = canCount;
        existing.FestivalName = businessName;
        existing.PeopleCount = peopleCount;
        existing.Address = address;
        existing.AreaName = areaName;
        existing.Pincode = pincode;
        existing.Landmark = landmark;
        existing.Lat = coords.Lat;
        existing.Lng = coords.Lng;
        existing.PreferredDate = preferredDate;
        existing.PreferredTime = preferredTime;
        existing.PaymentMode = paymentMode;
        existing.UnitPrice = unitPrice;
        existing.TotalAmount = totalAmount;

        await _repo.UpdateOrderAsync(existing);
        var updated = await _repo.GetOrderByIdAsync(id);
        await _realtime.NotifyOrderChangedAsync("updated", id, existing.OrderCode, existing.Status, existing.AssignedAgentId);
        return Ok(new { data = updated });
    }

    [HttpPost("{id:long}/cancel")]
    public async Task<IActionResult> Cancel(long id, [FromBody] CancelOrderRequest? body)
    {
        var order = await _repo.GetOrderByIdAsync(id);
        if (order is null)
            return NotFound(new { error = "Order not found." });

        if (order.Status == OrderStatuses.Delivered)
            return BadRequest(new { error = "Delivered orders cannot be cancelled." });

        var reason = !string.IsNullOrWhiteSpace(body?.Reason) ? body.Reason.Trim() : "Cancelled on request";
        await _repo.CancelOrderAsync(id, reason, DateTimeOffset.UtcNow);
        await _realtime.NotifyOrderChangedAsync("cancelled", id, order.OrderCode, OrderStatuses.Cancelled, order.AssignedAgentId);

        var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
        _background.Enqueue(async _ =>
        {
            await _whatsApp.SendOrderStatusNotificationAsync(new OrderNotificationContext
            {
                OrderCode = order.OrderCode,
                WhatsappNumber = order.WhatsappNumber,
                ContactPhone = order.ContactPhone,
                CustomerName = order.CustomerName,
                CanSize = order.CanSize,
                CanCount = order.CanCount,
                Status = OrderStatuses.Cancelled,
                PreferredDate = order.PreferredDate,
                PreferredTime = order.PreferredTime,
                FailureReason = reason,
            });
            await _repo.LogAuditAsync("owner", "order_cancelled", "order", order.OrderCode, reason, ip);
        });

        return Ok(new { id, order_code = order.OrderCode, status = OrderStatuses.Cancelled, whatsappNotified = true });
    }

    [HttpDelete]
    public async Task<IActionResult> DeleteAll([FromQuery] string scope = "all")
    {
        var normalized = scope == "cancelled" ? "cancelled" : "all";
        var deletedCount = await _repo.DeleteOrdersAsync(normalized);
        await _repo.LogAuditAsync("owner", "orders_bulk_deleted", "order", normalized, $"Deleted {deletedCount} orders", HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyOrderChangedAsync("bulk_deleted");
        return Ok(new { deleted = true, scope = normalized, deletedCount });
    }

    [HttpDelete("{id:long}")]
    public async Task<IActionResult> DeleteOne(long id)
    {
        var existing = await _repo.GetOrderByIdAsync(id);
        if (existing is null)
            return NotFound(new { error = "Order not found." });

        await _repo.DeleteOrderAsync(id);
        await _repo.LogAuditAsync("owner", "order_deleted", "order", existing.OrderCode, null, HttpContext.Connection.RemoteIpAddress?.ToString());
        await _realtime.NotifyOrderChangedAsync("deleted", id, existing.OrderCode, agentId: existing.AssignedAgentId);
        return Ok(new { deleted = true, id, order_code = existing.OrderCode });
    }

    [HttpPost("{id:long}/assign")]
    public async Task<IActionResult> Assign(long id, [FromBody] AssignOrderRequest? body)
    {
        var method = body?.Method ?? "manual";
        if (method is not ("manual" or "distance" or "pincode" or "area"))
            return BadRequest(new { error = "Invalid assignment method. Use manual, distance, pincode, or area." });

        if (method == "manual" && (body?.AgentId is null or <= 0))
            return BadRequest(new { error = "agentId is required for manual assignment." });

        var result = await _assignment.AssignOrderAsync(id, method, body?.AgentId);
        if (result is null)
            return NotFound(new { error = "Order or delivery agent not found." });

        await _realtime.NotifyOrderChangedAsync("assigned", result.OrderId, agentId: result.AgentId);

        return Ok(new
        {
            orderId = result.OrderId,
            agentId = result.AgentId,
            agentName = result.AgentName,
            method = result.Method,
            reason = result.Reason,
        });
    }

    [HttpPatch("{id:long}/status")]
    public async Task<IActionResult> UpdateStatus(long id, [FromBody] UpdateOrderStatusRequest? body)
    {
        var status = body?.Status ?? string.Empty;
        if (!OrderStatuses.Valid.Contains(status))
            return BadRequest(new { error = "Invalid order status." });

        var order = await _repo.GetOrderByIdAsync(id);
        if (order is null)
            return NotFound(new { error = "Order not found." });

        var emptyCansReturned = body?.EmptyCansReturned is not null ? Math.Max(0, body.EmptyCansReturned.Value) : (int?)null;
        var cashCollected = body?.CashCollected is not null ? Math.Max(0, body.CashCollected.Value) : (double?)null;
        var failureReason = !string.IsNullOrWhiteSpace(body?.FailureReason) ? body.FailureReason.Trim() : null;

        var now = DateTimeOffset.UtcNow;
        DateTimeOffset? deliveredAt = status == OrderStatuses.Delivered ? now : null;
        var nextPayStatus = status == OrderStatuses.Delivered && ((cashCollected is > 0) || order.PaymentStatus == "paid")
            ? "paid"
            : order.PaymentStatus;

        await _repo.UpdateOrderStatusAsync(
            id,
            status,
            now,
            deliveredAt,
            emptyCansReturned,
            cashCollected,
            nextPayStatus,
            failureReason);

        if (status == OrderStatuses.Delivered)
        {
            await _repo.UpsertCustomerAsync(new CustomerUpsertInput
            {
                WhatsappNumber = order.WhatsappNumber,
                Name = order.CustomerName,
                Address = order.Address,
                AreaName = order.AreaName,
                Pincode = order.Pincode,
            });

            var returned = emptyCansReturned ?? 0;
            await _repo.ApplyOrderDeliveredToCustomerAsync(order.WhatsappNumber, order.CanCount, returned, now);

            if (cashCollected is > 0)
            {
                await _repo.InsertPaymentTransactionAsync(new PaymentTransactionRecord
                {
                    OrderCode = order.OrderCode,
                    WhatsappNumber = order.WhatsappNumber,
                    CustomerName = order.CustomerName,
                    Amount = cashCollected.Value,
                    PaymentMode = "cod",
                    TxType = "order_payment",
                    Status = "paid",
                    CollectedByAgentId = order.AssignedAgentId,
                });
            }
        }

        await _realtime.NotifyOrderChangedAsync("status_updated", id, order.OrderCode, status, order.AssignedAgentId);

        var statusCtx = new OrderNotificationContext
        {
            OrderCode = order.OrderCode,
            WhatsappNumber = order.WhatsappNumber,
            ContactPhone = order.ContactPhone,
            CustomerName = order.CustomerName,
            CanSize = order.CanSize,
            CanCount = order.CanCount,
            Status = status,
            PreferredDate = order.PreferredDate,
            PreferredTime = order.PreferredTime,
            AgentName = order.AgentName,
            AgentPhone = order.AgentPhone,
            TotalAmount = order.TotalAmount,
            PaymentMode = order.PaymentMode,
            EtaTime = order.EtaTime,
            InvoiceNumber = order.InvoiceNumber,
            EmptyCansReturned = emptyCansReturned ?? 0,
            FailureReason = failureReason,
        };
        _background.Enqueue(_ => _whatsApp.SendOrderStatusNotificationAsync(statusCtx));

        return Ok(new
        {
            id,
            order_code = order.OrderCode,
            status,
            whatsappNotified = true,
            updatedAt = now.ToString("O"),
        });
    }

    public sealed class UpdateOrderPaymentRequest
    {
        public string? PaymentStatus { get; set; }
        public string? PaymentMode { get; set; }
        public double? Amount { get; set; }
    }

    public sealed class UpdateEmptyReturnsRequest
    {
        public int EmptyCansReturned { get; set; }
    }

    /// <summary>
    /// Allows a delivery partner or admin to record/update returned 20L empty cans after delivery
    /// and sends a WhatsApp confirmation to the customer with the updated count.
    /// </summary>
    [HttpPatch("{id:long}/empty-returns")]
    public async Task<IActionResult> UpdateEmptyReturns(long id, [FromBody] UpdateEmptyReturnsRequest? body)
    {
        if (body is null || body.EmptyCansReturned < 0 || body.EmptyCansReturned > 5000)
            return BadRequest(new { error = "Please enter a valid number of returned empty cans (0 - 5000)." });

        var order = await _repo.GetOrderByIdAsync(id);
        if (order is null)
            return NotFound(new { error = "Order not found." });

        if (order.Status != OrderStatuses.Delivered)
            return BadRequest(new { error = "Empty can returns can be updated after the order is delivered." });

        var nextReturned = body.EmptyCansReturned;
        var prevReturned = order.EmptyCansReturned;
        var delta = nextReturned - prevReturned;
        var now = DateTimeOffset.UtcNow;

        await _repo.UpdateOrderStatusAsync(
            id,
            OrderStatuses.Delivered,
            now,
            deliveredAt: null,
            emptyCansReturned: nextReturned,
            cashCollected: null,
            paymentStatus: order.PaymentStatus,
            failureReason: null);

        var cust = await _repo.GetCustomerByWhatsappAsync(order.WhatsappNumber);
        if (delta != 0 && cust is not null)
        {
            var safeDelta = delta < 0 ? -Math.Min(cust.CansReturnedTotal, Math.Abs(delta)) : delta;
            if (safeDelta != 0)
            {
                await _repo.ApplyOrderDeliveredToCustomerAsync(order.WhatsappNumber, 0, safeDelta, now);
                cust = await _repo.GetCustomerByWhatsappAsync(order.WhatsappNumber);
            }
        }

        await _realtime.NotifyOrderChangedAsync("status_updated", id, order.OrderCode, OrderStatuses.Delivered, order.AssignedAgentId);

        var cansHeldLine = cust is not null
            ? $"\n📋 *Cans Currently Held:* {cust.CansHeld}"
            : string.Empty;
        var waBody =
            $"♻️ *EMPTY CANS UPDATED — {order.OrderCode}*\n" +
            $"━━━━━━━━━━━━━━━━━━\n" +
            $"Hi *{order.CustomerName}*! Your returned empty can count has been updated:\n\n" +
            $"🧴 *Item:* {order.CanSize}\n" +
            $"✅ *Empty Cans Returned:* {nextReturned}" +
            cansHeldLine +
            "\n\nThank you for returning your cans! 💧\n" +
            "_Reply *3* to view account summary · *REPEAT* to reorder_";

        _background.Enqueue(_ => _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = order.WhatsappNumber,
            Body = waBody,
            MessageType = "status_update",
            OrderCode = order.OrderCode,
        }));

        return Ok(new
        {
            id,
            order_code = order.OrderCode,
            empty_cans_returned = nextReturned,
            cans_held = cust?.CansHeld,
            whatsappNotified = true,
            updatedAt = now.ToString("O"),
        });
    }

    [HttpPatch("{id:long}/payment")]
    public async Task<IActionResult> UpdatePayment(long id, [FromBody] UpdateOrderPaymentRequest? body)
    {
        var payStatus = (body?.PaymentStatus ?? string.Empty).Trim().ToLowerInvariant();
        if (payStatus is not ("paid" or "pending"))
            return BadRequest(new { error = "Payment status must be 'paid' or 'pending'." });

        var order = await _repo.GetOrderByIdAsync(id);
        if (order is null)
            return NotFound(new { error = "Order not found." });

        if (order.Status is OrderStatuses.Cancelled or OrderStatuses.Failed)
            return BadRequest(new { error = "Cannot update payment status on a cancelled or failed order." });

        var requestedMode = (body?.PaymentMode ?? string.Empty).Trim().ToLowerInvariant();
        var payMode = requestedMode is "cod" or "upi" or "wallet" or "credit"
            ? requestedMode
            : (order.PaymentMode is "cod" or "upi" or "wallet" or "credit" ? order.PaymentMode : "cod");

        var amount = body?.Amount is >= 0 ? body.Amount.Value : order.TotalAmount;
        var nextCashCollected = payStatus == "paid" && payMode == "cod" ? amount : 0;
        var now = DateTimeOffset.UtcNow;

        await _repo.UpdateOrderPaymentAsync(id, payStatus, payMode, nextCashCollected, now);

        // Log a transaction when transitioning from unpaid to paid
        if (payStatus == "paid" && order.PaymentStatus != "paid" && amount > 0)
        {
            await _repo.InsertPaymentTransactionAsync(new PaymentTransactionRecord
            {
                OrderCode = order.OrderCode,
                WhatsappNumber = order.WhatsappNumber,
                CustomerName = order.CustomerName,
                Amount = amount,
                PaymentMode = payMode,
                TxType = "order_payment",
                Status = "paid",
                CollectedByAgentId = order.AssignedAgentId,
            });
        }

        await _realtime.NotifyOrderChangedAsync("payment_updated", id, order.OrderCode, order.Status, order.AssignedAgentId);

        return Ok(new
        {
            id,
            order_code = order.OrderCode,
            payment_status = payStatus,
            payment_mode = payMode,
            cash_collected = nextCashCollected,
            updatedAt = now.ToString("O"),
        });
    }

    public sealed class RescheduleOrderRequest
    {
        public string? PreferredDate { get; set; }
        public string? PreferredTime { get; set; }
        public string? Reason { get; set; }
    }

    [HttpPatch("{id:long}/reschedule")]
    public async Task<IActionResult> Reschedule(long id, [FromBody] RescheduleOrderRequest? body)
    {
        var prefDate = (body?.PreferredDate ?? string.Empty).Trim();
        if (!DateOnly.TryParseExact(prefDate, "yyyy-MM-dd", out var parsedDate))
            return BadRequest(new { error = "Please pick a valid delivery date (YYYY-MM-DD)." });

        var order = await _repo.GetOrderByIdAsync(id);
        if (order is null)
            return NotFound(new { error = "Order not found." });

        if (order.Status is OrderStatuses.Delivered or OrderStatuses.Cancelled)
            return BadRequest(new { error = "Delivered or cancelled orders cannot be rescheduled." });

        if (!string.IsNullOrWhiteSpace(order.FailureReason) &&
            order.FailureReason.StartsWith("Rescheduled to ", StringComparison.OrdinalIgnoreCase))
        {
            return BadRequest(new { error = "This order has already been postponed once. Deliver on the scheduled date or contact admin." });
        }

        if (string.Equals(order.PreferredDate, prefDate, StringComparison.Ordinal))
            return BadRequest(new { error = "Please choose a different future date than the current delivery date." });

        var todayLocal = DateOnly.FromDateTime(DateTime.Now);
        if (parsedDate <= todayLocal)
            return BadRequest(new { error = "Postponed delivery date must be tomorrow or later." });

        var now = DateTimeOffset.UtcNow;
        var reasonText = !string.IsNullOrWhiteSpace(body?.Reason)
            ? $"Rescheduled to {prefDate}: {body.Reason.Trim()}"
            : $"Rescheduled to {prefDate}";

        await _repo.RescheduleOrderAsync(
            id,
            prefDate,
            body?.PreferredTime,
            reasonText,
            reopenIfFailed: true,
            updatedAt: now);

        var nextStatus = order.Status == OrderStatuses.Failed ? OrderStatuses.OrderMade : order.Status;
        await _realtime.NotifyOrderChangedAsync("rescheduled", id, order.OrderCode, nextStatus, order.AssignedAgentId);

        return Ok(new
        {
            id,
            order_code = order.OrderCode,
            preferred_date = prefDate,
            preferred_time = string.IsNullOrWhiteSpace(body?.PreferredTime) ? order.PreferredTime : body.PreferredTime.Trim(),
            status = nextStatus,
            failure_reason = reasonText,
            updatedAt = now.ToString("O"),
        });
    }
}
