using Microsoft.AspNetCore.Mvc;
using Waters.Api.Data;
using Waters.Api.Models;
using Waters.Api.Services;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api")]
public sealed class BusinessController : ControllerBase
{
    private readonly IWatersRepository _repo;
    private readonly RouteOptimizerService _routeOptimizer;
    private readonly IWhatsAppService _whatsApp;
    private readonly IRealtimeNotifier _realtime;

    public BusinessController(
        IWatersRepository repo,
        RouteOptimizerService routeOptimizer,
        IWhatsAppService whatsApp,
        IRealtimeNotifier realtime)
    {
        _repo = repo;
        _routeOptimizer = routeOptimizer;
        _whatsApp = whatsApp;
        _realtime = realtime;
    }

    // --- Customers & Can/Deposit Ledger ---

    [HttpGet("customers")]
    public async Task<IActionResult> Customers([FromQuery] string? search = null)
    {
        var (rows, summary) = await _repo.GetCustomersAsync(search);
        return Ok(new { data = rows, summary });
    }

    [HttpPost("customers/{id:long}/wallet")]
    public async Task<IActionResult> TopupWallet(long id, [FromBody] WalletTopupRequest? body)
    {
        var amount = body?.Amount ?? 0;
        if (amount <= 0)
            return BadRequest(new { error = "Top-up amount must be positive." });

        var cust = await _repo.GetCustomerByIdAsync(id);
        if (cust is null)
            return NotFound(new { error = "Customer not found." });

        await _repo.AddCustomerWalletBalanceAsync(id, amount);
        await _repo.InsertPaymentTransactionAsync(new PaymentTransactionRecord
        {
            OrderCode = null,
            WhatsappNumber = cust.WhatsappNumber,
            CustomerName = cust.Name,
            Amount = amount,
            PaymentMode = "upi",
            TxType = "wallet_topup",
            Status = "paid",
        });

        return Ok(new { id, newBalance = cust.WalletBalance + amount });
    }

    [HttpPost("customers/{id:long}/cans")]
    public async Task<IActionResult> RecordCans(long id, [FromBody] RecordCanReturnRequest? body)
    {
        var returnedCans = Math.Max(0, body?.ReturnedCans ?? 0);
        var depositDelta = body?.DepositDelta ?? 0;

        var cust = await _repo.GetCustomerByIdAsync(id);
        if (cust is null)
            return NotFound(new { error = "Customer not found." });

        var newHeld = Math.Max(0, cust.CansHeld - returnedCans);
        var newReturned = cust.CansReturnedTotal + returnedCans;
        var newDeposit = Math.Max(0, cust.DepositAmount + depositDelta);

        await _repo.UpdateCustomerCansAsync(id, newHeld, newReturned, newDeposit);
        return Ok(new
        {
            id,
            cans_held = newHeld,
            cans_returned_total = newReturned,
            deposit_amount = newDeposit,
        });
    }

    [HttpGet("customers/{id:long}/addresses")]
    public async Task<IActionResult> CustomerAddresses(long id)
    {
        var cust = await _repo.GetCustomerByIdAsync(id);
        if (cust is null)
            return NotFound(new { error = "Customer not found." });

        var addresses = await _repo.GetCustomerAddressesAsync(id);
        return Ok(new { data = addresses });
    }

    [HttpGet("customers/by-phone/{phone}/addresses")]
    public async Task<IActionResult> CustomerAddressesByPhone(string phone)
    {
        if (!GeoHelper.TryNormalizeTenDigitPhone(phone, out var normalized))
            return Ok(new { customer = (object?)null, data = Array.Empty<CustomerAddressRecord>() });

        var (customer, addresses) = await _repo.GetCustomerAddressesByPhoneAsync(normalized);
        return Ok(new { customer, data = addresses });
    }

    [HttpPost("customers/{id:long}/addresses")]
    public async Task<IActionResult> AddCustomerAddress(long id, [FromBody] CustomerAddressRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.Address))
            return BadRequest(new { error = "Address is required." });

        var cust = await _repo.GetCustomerByIdAsync(id);
        if (cust is null)
            return NotFound(new { error = "Customer not found." });

        var saved = await _repo.UpsertCustomerAddressAsync(id, body);
        return StatusCode(201, new { address = saved });
    }

    [HttpPatch("customers/{id:long}/addresses/{addressId:long}")]
    public async Task<IActionResult> UpdateCustomerAddress(long id, long addressId, [FromBody] CustomerAddressRequest? body)
    {
        if (body is null || string.IsNullOrWhiteSpace(body.Address))
            return BadRequest(new { error = "Address is required." });

        try
        {
            var saved = await _repo.UpsertCustomerAddressAsync(id, body, addressId);
            return Ok(new { address = saved });
        }
        catch (InvalidOperationException)
        {
            return NotFound(new { error = "Address not found." });
        }
    }

    [HttpPost("customers/{id:long}/addresses/{addressId:long}/default")]
    public async Task<IActionResult> SetDefaultCustomerAddress(long id, long addressId)
    {
        var ok = await _repo.SetDefaultCustomerAddressAsync(id, addressId);
        return ok ? Ok(new { updated = true, addressId }) : NotFound(new { error = "Address not found." });
    }

    [HttpDelete("customers/{id:long}/addresses/{addressId:long}")]
    public async Task<IActionResult> DeleteCustomerAddress(long id, long addressId)
    {
        var ok = await _repo.DeleteCustomerAddressAsync(id, addressId);
        return ok ? Ok(new { deleted = true, addressId }) : NotFound(new { error = "Address not found." });
    }

    // --- Subscriptions ---

    [HttpGet("subscriptions")]
    public async Task<IActionResult> Subscriptions()
    {
        var rows = await _repo.GetSubscriptionsAsync();
        return Ok(new { data = rows });
    }

    [HttpPost("subscriptions")]
    public async Task<IActionResult> CreateSubscription([FromBody] CreateSubscriptionRequest? body)
    {
        if (body is null ||
            string.IsNullOrWhiteSpace(body.WhatsappNumber) ||
            string.IsNullOrWhiteSpace(body.CustomerName) ||
            string.IsNullOrWhiteSpace(body.Address) ||
            string.IsNullOrWhiteSpace(body.AreaName))
        {
            return BadRequest(new { error = "Customer name, WhatsApp number, address, and area are required." });
        }

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.WhatsappNumber, out var normalizedWhatsapp))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var frequency = body.Frequency is "daily" or "alternate" or "weekly" ? body.Frequency : "alternate";
        var tomorrow = DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
        var id = await _repo.CreateSubscriptionAsync(new SubscriptionRecord
        {
            WhatsappNumber = normalizedWhatsapp,
            CustomerName = body.CustomerName.Trim(),
            CanSize = string.IsNullOrWhiteSpace(body.CanSize) ? "20L Can" : body.CanSize,
            CanCount = Math.Max(1, body.CanCount ?? 2),
            Frequency = frequency,
            PreferredTime = string.IsNullOrWhiteSpace(body.PreferredTime) ? "09:00 AM - 11:00 AM" : body.PreferredTime,
            Address = body.Address.Trim(),
            AreaName = body.AreaName.Trim(),
            Pincode = (body.Pincode ?? string.Empty).Trim(),
            Landmark = (body.Landmark ?? string.Empty).Trim(),
            PaymentMode = string.IsNullOrWhiteSpace(body.PaymentMode) ? "upi" : body.PaymentMode,
            Active = 1,
            NextDeliveryDate = tomorrow,
        });

        return Ok(new { id, next_delivery_date = tomorrow });
    }

    [HttpPatch("subscriptions/{id:long}/toggle")]
    public async Task<IActionResult> ToggleSubscription(long id)
    {
        var nextActive = await _repo.ToggleSubscriptionAsync(id);
        if (nextActive is null)
            return NotFound(new { error = "Subscription not found." });

        return Ok(new { id, active = nextActive.Value });
    }

    [HttpPost("subscriptions/run-due")]
    public async Task<IActionResult> RunDueSubscriptions()
    {
        var activeSubs = await _repo.GetSubscriptionsAsync(activeOnly: true);
        var nowIso = DateTimeOffset.UtcNow.ToString("O");
        var created = 0;

        foreach (var s in activeSubs)
        {
            var coords = GeoHelper.ResolveCoordinates(s.AreaName, s.Pincode);
            var unitPrice = PricingHelper.GetCanUnitPrice(s.CanSize);
            var total = unitPrice * s.CanCount;

            await _repo.CreateOrderAsync(new OrderRecord
            {
                OrderType = "home",
                OrderSource = "subscription",
                WhatsappNumber = s.WhatsappNumber,
                ContactPhone = s.WhatsappNumber,
                CustomerName = s.CustomerName,
                CanSize = s.CanSize,
                CanCount = s.CanCount,
                Address = s.Address,
                AreaName = s.AreaName,
                Pincode = s.Pincode,
                Landmark = s.Landmark,
                Lat = coords.Lat,
                Lng = coords.Lng,
                PreferredDate = s.NextDeliveryDate,
                PreferredTime = s.PreferredTime,
                Status = OrderStatuses.OrderMade,
                BookedAt = nowIso,
                UpdatedAt = nowIso,
                UnitPrice = unitPrice,
                TotalAmount = total,
                PaymentMode = s.PaymentMode,
                PaymentStatus = s.PaymentMode == "wallet" ? "paid" : "pending",
            });

            var stepDays = s.Frequency == "daily" ? 1 : s.Frequency == "alternate" ? 2 : 7;
            var baseDate = DateOnly.TryParse(s.NextDeliveryDate, out var d) ? d : DateOnly.FromDateTime(DateTime.UtcNow);
            var nextDate = baseDate.AddDays(stepDays).ToString("yyyy-MM-dd");
            await _repo.AdvanceSubscriptionDateAsync(s.Id, nextDate);
            created++;
        }

        if (created > 0)
        {
            await _realtime.NotifyOrderChangedAsync("subscription_batch_created");
        }

        return Ok(new { createdOrders = created });
    }

    // --- Field Leads CRM ---

    [HttpGet("leads")]
    public async Task<IActionResult> Leads()
    {
        var rows = await _repo.GetLeadsAsync();
        return Ok(new { data = rows });
    }

    [HttpPost("leads")]
    public async Task<IActionResult> CreateLead([FromBody] CreateLeadRequest? body)
    {
        if (body is null ||
            string.IsNullOrWhiteSpace(body.Name) ||
            string.IsNullOrWhiteSpace(body.Phone) ||
            string.IsNullOrWhiteSpace(body.AreaName))
        {
            return BadRequest(new { error = "Name, phone, and area name are required." });
        }

        if (!GeoHelper.TryNormalizeTenDigitPhone(body.Phone, out var normalizedPhone))
            return BadRequest(new { error = "Please enter a valid 10-digit mobile number." });

        var pincode = body.Pincode ?? string.Empty;
        var coords = GeoHelper.ResolveCoordinates(body.AreaName, pincode);
        var id = await _repo.CreateLeadAsync(new LeadRecord
        {
            Name = body.Name,
            Phone = normalizedPhone,
            AreaName = body.AreaName,
            Pincode = pincode,
            Address = body.Address ?? string.Empty,
            Lat = coords.Lat,
            Lng = coords.Lng,
            Notes = body.Notes ?? string.Empty,
        });

        return Ok(new { id, status = "new" });
    }

    [HttpPost("leads/{id:long}/invite")]
    public async Task<IActionResult> InviteLead(long id)
    {
        var lead = await _repo.GetLeadByIdAsync(id);
        if (lead is null)
            return NotFound(new { error = "Lead not found." });

        await _repo.UpdateLeadStatusAsync(id, "invited");
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = lead.Phone,
            Body =
                $"Hello {lead.Name}! Welcome to Waters.\n" +
                $"We now deliver fresh drinking water cans in {lead.AreaName} with 1-tap WhatsApp ordering, UPI payment & timely ETA.\n" +
                $"Reply \"Hi\" to start your first order!",
            MessageType = "chat",
        });

        return Ok(new { id, status = "invited" });
    }

    [HttpPost("leads/{id:long}/convert")]
    public async Task<IActionResult> ConvertLead(long id)
    {
        var lead = await _repo.GetLeadByIdAsync(id);
        if (lead is null)
            return NotFound(new { error = "Lead not found." });

        await _repo.UpdateLeadStatusAsync(id, "converted");
        await _repo.UpsertCustomerAsync(new CustomerUpsertInput
        {
            WhatsappNumber = lead.Phone,
            Name = lead.Name,
            Address = lead.Address,
            AreaName = lead.AreaName,
            Pincode = lead.Pincode,
            Lat = lead.Lat,
            Lng = lead.Lng,
        });

        return Ok(new { id, status = "converted" });
    }

    // --- Finance & Reconciliation ---

    [HttpGet("finance/reconciliation")]
    public async Task<IActionResult> Reconciliation()
    {
        var (summary, transactions) = await _repo.GetReconciliationAsync();
        return Ok(new { summary, transactions });
    }

    // --- Demand Forecasting & Reorder Reminders ---

    [HttpGet("intelligence/forecast")]
    public async Task<IActionResult> Forecast()
    {
        var areaForecast = await _repo.GetAreaDemandStatsAsync(12);
        var customers = await _repo.GetCustomersOrderedByLastOrderAsync(50);

        var now = DateTimeOffset.UtcNow;
        var reorderReminders = new List<ReorderReminderItem>();
        var churnAlerts = new List<ChurnAlertItem>();

        foreach (var c in customers)
        {
            var daysSince = !string.IsNullOrWhiteSpace(c.LastOrderAt) && DateTimeOffset.TryParse(c.LastOrderAt, out var lastDt)
                ? Math.Max(0, (int)Math.Round((now - lastDt).TotalDays))
                : 10;

            if (daysSince >= c.AvgReorderDays * 2)
            {
                churnAlerts.Add(new ChurnAlertItem
                {
                    Id = c.Id,
                    Name = c.Name,
                    WhatsappNumber = c.WhatsappNumber,
                    AreaName = c.AreaName,
                    CansHeld = c.CansHeld,
                    AvgReorderDays = c.AvgReorderDays,
                    LastOrderAt = c.LastOrderAt,
                    PreferredLang = c.PreferredLang,
                    DaysSinceLastOrder = daysSince,
                    Risk = "churn",
                });
            }
            else if (daysSince >= c.AvgReorderDays - 1)
            {
                reorderReminders.Add(new ReorderReminderItem
                {
                    Id = c.Id,
                    Name = c.Name,
                    WhatsappNumber = c.WhatsappNumber,
                    AreaName = c.AreaName,
                    CansHeld = c.CansHeld,
                    AvgReorderDays = c.AvgReorderDays,
                    LastOrderAt = c.LastOrderAt,
                    PreferredLang = c.PreferredLang,
                    DaysSinceLastOrder = daysSince,
                    SuggestedCans = Math.Max(2, Math.Min(4, c.CansHeld > 0 ? c.CansHeld : 2)),
                });
            }
        }

        return Ok(new { areaForecast, reorderReminders, churnAlerts });
    }

    [HttpPost("intelligence/remind/{customerId:long}")]
    public async Task<IActionResult> SendReorderReminder(long customerId)
    {
        var cust = await _repo.GetCustomerByIdAsync(customerId);
        if (cust is null)
            return NotFound(new { error = "Customer not found." });

        var cans = Math.Max(2, Math.Min(4, cust.CansHeld > 0 ? cust.CansHeld : 2));
        var msg =
            $"Hi {cust.Name}! Looks like you might be running low on drinking water.\n" +
            $"Shall we send {cans} × 20L cans tomorrow? Just reply \"Repeat\" for 1-tap booking! — Waters";

        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = cust.WhatsappNumber,
            Body = msg,
            MessageType = "status_update",
        });

        return Ok(new { sent = true, to = cust.WhatsappNumber });
    }

    // --- Route Optimization & ETA ---

    [HttpGet("routes/plan")]
    public async Task<IActionResult> RoutePlan([FromQuery] string? date = null)
    {
        var targetDate = string.IsNullOrWhiteSpace(date)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : date;
        var routes = await _routeOptimizer.BuildOptimizedRoutesForDateAsync(targetDate);
        return Ok(new { date = targetDate, routes });
    }

    [HttpPost("routes/optimize")]
    public async Task<IActionResult> OptimizeRoutes([FromBody] OptimizeRoutesRequest? body)
    {
        var targetDate = string.IsNullOrWhiteSpace(body?.Date)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : body.Date;
        var notify = body?.NotifyWhatsApp ?? false;
        var (routes, updatedStops, notifiedCount) = await _routeOptimizer.PublishOptimizedRoutesAsync(targetDate, notify);
        return Ok(new { date = targetDate, routes, updatedStops, notifiedCount });
    }

    [HttpGet("routes/depot")]
    public async Task<IActionResult> GetDepot()
    {
        var depot = await _routeOptimizer.GetDepotSettingsAsync();
        return Ok(new { depot });
    }

    [HttpPost("routes/depot")]
    public async Task<IActionResult> SaveDepot([FromBody] DepotSettingsDto? body)
    {
        if (body is null)
            return BadRequest(new { error = "Depot settings are required." });

        var saved = await _routeOptimizer.SaveDepotSettingsAsync(body);
        return Ok(new { depot = saved });
    }

    [HttpPost("routes/schedule-all")]
    public async Task<IActionResult> ScheduleAllByDistance([FromBody] OptimizeRoutesRequest? body)
    {
        var targetDate = string.IsNullOrWhiteSpace(body?.Date)
            ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd")
            : body.Date;
        var notify = body?.NotifyWhatsApp ?? false;
        var (assignedOrders, totalStops, routes) = await _routeOptimizer.ScheduleAllByDistanceAsync(targetDate, notify);
        return Ok(new { date = targetDate, assignedOrders, totalStops, routes });
    }
}
