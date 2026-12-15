using System.Collections.Concurrent;
using System.Diagnostics;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Tests;

public sealed class InMemoryWatersRepository : IWatersRepository
{
    private long _nextOrderId = 1;
    private long _nextOrderCodeNum = 100001;
    private long _nextAgentId = 1;
    private long _nextAlertId = 1;
    private long _nextMsgId = 1;
    private long _nextCustomerId = 1;
    private long _nextSubId = 1;
    private long _nextLeadId = 1;
    private long _nextTxId = 1;

    private readonly List<DeliveryAgentRecord> _agents = new();
    private readonly List<OrderRecord> _orders = new();
    private readonly List<CustomerAlertRecord> _alerts = new();
    private readonly List<WhatsAppMessageRecord> _messages = new();
    private readonly ConcurrentDictionary<string, ChatSessionRecord> _sessions = new(StringComparer.Ordinal);
    private readonly List<CustomerRecord> _customers = new();
    private readonly List<SubscriptionRecord> _subscriptions = new();
    private readonly List<LeadRecord> _leads = new();
    private readonly List<PaymentTransactionRecord> _transactions = new();
    private readonly ConcurrentDictionary<string, AgentOtpRecord> _otps = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, long> _agentSessions = new(StringComparer.Ordinal);

    public InMemoryWatersRepository()
    {
        Seed();
    }

    private void Seed()
    {
        _agents.AddRange(new[]
        {
            new DeliveryAgentRecord { Id = _nextAgentId++, Name = "Arjun Kumar", Phone = "+919845011101", Areas = new() { "Indiranagar", "Marathahalli" }, Pincodes = new() { "560038", "560037" }, HubLat = 12.9784, HubLng = 77.6408, Active = 1, VehicleInfo = "Tata Ace · TN-29-AB-4412" },
            new DeliveryAgentRecord { Id = _nextAgentId++, Name = "Karthik Reddy", Phone = "+919845011102", Areas = new() { "Koramangala", "HSR Layout", "BTM Layout" }, Pincodes = new() { "560034", "560102", "560076" }, HubLat = 12.9352, HubLng = 77.6245, Active = 1, VehicleInfo = "Piaggio Ape · TN-29-CD-8821" },
            new DeliveryAgentRecord { Id = _nextAgentId++, Name = "Suresh Gowda", Phone = "+919845011103", Areas = new() { "Whitefield", "Marathahalli" }, Pincodes = new() { "560066", "560037" }, HubLat = 12.9698, HubLng = 77.7500, Active = 1, VehicleInfo = "Bolero Pickup · TN-29-EF-2091" },
            new DeliveryAgentRecord { Id = _nextAgentId++, Name = "Manoj Nair", Phone = "+919845011104", Areas = new() { "Jayanagar", "JP Nagar" }, Pincodes = new() { "560041", "560078" }, HubLat = 12.9299, HubLng = 77.5824, Active = 1, VehicleInfo = "E-Rickshaw · TN-29-GH-7734" },
            new DeliveryAgentRecord { Id = _nextAgentId++, Name = "Deepak Sharma", Phone = "+919845011105", Areas = new() { "Malleshwaram", "Hebbal" }, Pincodes = new() { "560003", "560024" }, HubLat = 13.0031, HubLng = 77.5643, Active = 1, VehicleInfo = "Tata Ace · TN-29-JK-1190" },
        });

        var now = DateTimeOffset.UtcNow;
        var today = now.ToString("yyyy-MM-dd");
        var tomorrow = now.AddDays(1).ToString("yyyy-MM-dd");

        _orders.AddRange(new[]
        {
            MakeSeedOrder("home", "+919900112233", "Priya Menon", "20L Can", 3, null, null, "42, 12th Main", "Indiranagar", "560038", today, "09:00 AM - 11:00 AM", "out_for_delivery", 1, "pincode", now.AddHours(-2), "upi", "paid"),
            MakeSeedOrder("commercial", "+919900223344", "Ramesh Iyer", "20L Can", 25, "Sri Lakshmi Tech Park", 180, "4th Block", "Koramangala", "560034", today, "07:00 AM - 09:00 AM", "in_transit", 2, "area", now.AddHours(-3), "upi", "paid"),
            MakeSeedOrder("home", "+919900334455", "Ananya Rao", "20L Can", 2, null, null, "Flat 404", "Whitefield", "560066", today, "11:00 AM - 01:00 PM", "order_made", null, null, now.AddHours(-1), "cod", "pending"),
            MakeSeedOrder("home", "+919900556677", "Lakshmi Narayanan", "20L Can", 40, null, null, "8th Cross", "Malleshwaram", "560003", tomorrow, "06:00 AM - 08:00 AM", "order_made", null, null, now.AddMinutes(-30), "credit", "pending"),
        });

        _alerts.Add(new CustomerAlertRecord
        {
            Id = _nextAlertId++,
            WhatsappNumber = "+919900223344",
            CustomerName = "Ramesh Iyer",
            OrderCode = "AQ-100002",
            Message = "Need 2 extra dispenser pumps",
            Status = "open",
            CreatedAt = now.AddMinutes(-20).ToString("O"),
        });

        _customers.AddRange(new[]
        {
            new CustomerRecord { Id = _nextCustomerId++, WhatsappNumber = "+919900112233", Name = "Priya Menon", AreaName = "Indiranagar", Pincode = "560038", WalletBalance = 450, CansHeld = 3, DepositAmount = 600, AvgReorderDays = 3, LastOrderAt = now.AddDays(-2).ToString("O"), CreatedAt = now.AddDays(-30).ToString("O") },
            new CustomerRecord { Id = _nextCustomerId++, WhatsappNumber = "+919900556677", Name = "Lakshmi Narayanan", AreaName = "Malleshwaram", Pincode = "560003", WalletBalance = 300, CreditDue = 1800, CansHeld = 8, DepositAmount = 2000, AvgReorderDays = 4, LastOrderAt = now.AddDays(-10).ToString("O"), CreatedAt = now.AddDays(-30).ToString("O") },
        });

        _subscriptions.Add(new SubscriptionRecord
        {
            Id = _nextSubId++,
            WhatsappNumber = "+919900112233",
            CustomerName = "Priya Menon",
            CanSize = "20L Can",
            CanCount = 2,
            Frequency = "alternate",
            PreferredTime = "09:00 AM - 11:00 AM",
            Address = "42, 12th Main",
            AreaName = "Indiranagar",
            Pincode = "560038",
            PaymentMode = "wallet",
            Active = 1,
            NextDeliveryDate = tomorrow,
            CreatedAt = now.ToString("O"),
        });

        _leads.Add(new LeadRecord
        {
            Id = _nextLeadId++,
            Name = "Saravanan Textiles",
            Phone = "+919842201011",
            AreaName = "Indiranagar",
            Pincode = "560038",
            Address = "100 Feet Road",
            Lat = 12.9781,
            Lng = 77.6412,
            Status = "new",
            Notes = "Needs 10 cans daily",
            CreatedAt = now.ToString("O"),
        });

        _transactions.Add(new PaymentTransactionRecord
        {
            Id = _nextTxId++,
            OrderCode = "AQ-100001",
            WhatsappNumber = "+919900112233",
            CustomerName = "Priya Menon",
            Amount = 135,
            PaymentMode = "upi",
            TxType = "order_payment",
            Status = "paid",
            CreatedAt = now.ToString("O"),
        });
    }

    private OrderRecord MakeSeedOrder(string type, string wa, string name, string size, int cnt, string? fest, int? people, string addr, string area, string pin, string prefDate, string prefTime, string status, long? agentId, string? method, DateTimeOffset booked, string payMode, string payStatus)
    {
        var code = $"AQ-{_nextOrderCodeNum++}";
        var coords = GeoHelper.ResolveCoordinates(area, pin);
        var unit = PricingHelper.GetCanUnitPrice(size);
        return new OrderRecord
        {
            Id = _nextOrderId++,
            OrderCode = code,
            OrderType = type,
            WhatsappNumber = wa,
            ContactPhone = wa,
            CustomerName = name,
            CanSize = size,
            CanCount = cnt,
            FestivalName = fest,
            PeopleCount = people,
            Address = addr,
            AreaName = area,
            Pincode = pin,
            Lat = coords.Lat,
            Lng = coords.Lng,
            PreferredDate = prefDate,
            PreferredTime = prefTime,
            Status = status,
            AssignedAgentId = agentId,
            AssignmentMethod = method,
            BookedAt = booked.ToString("O"),
            UpdatedAt = booked.ToString("O"),
            UnitPrice = unit,
            TotalAmount = unit * cnt,
            PaymentMode = payMode,
            PaymentStatus = payStatus,
            InvoiceNumber = PricingHelper.GenerateInvoiceNumber(code),
        };
    }

    public Task<(List<OrderRecord> Rows, long Total)> QueryOrdersAsync(OrderQueryParams query)
    {
        IEnumerable<OrderRecord> q = _orders;

        if (query.ActiveOnly)
            q = q.Where(o => OrderStatuses.Active.Contains(o.Status));
        else if (!string.IsNullOrEmpty(query.Status) && OrderStatuses.Valid.Contains(query.Status))
            q = q.Where(o => o.Status == query.Status);

        if (query.OrderType is "home" or "commercial")
            q = q.Where(o => o.OrderType == query.OrderType);

        if (!string.IsNullOrWhiteSpace(query.Phone))
            q = q.Where(o => o.WhatsappNumber == query.Phone.Trim() || o.ContactPhone == query.Phone.Trim());

        if (query.UnassignedOnly)
            q = q.Where(o => o.AssignedAgentId == null && OrderStatuses.Active.Contains(o.Status));
        else if (query.AgentId is > 0)
            q = q.Where(o => o.AssignedAgentId == query.AgentId);

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var s = query.Search.Trim();
            q = q.Where(o =>
                o.OrderCode.Contains(s, StringComparison.OrdinalIgnoreCase) ||
                o.CustomerName.Contains(s, StringComparison.OrdinalIgnoreCase) ||
                o.AreaName.Contains(s, StringComparison.OrdinalIgnoreCase) ||
                o.Pincode.Contains(s, StringComparison.OrdinalIgnoreCase));
        }

        var list = q.OrderByDescending(o => o.Id).ToList();
        var total = list.Count;
        var page = Math.Max(1, query.Page);
        var limit = Math.Min(100, Math.Max(1, query.Limit));
        var paged = list.Skip((page - 1) * limit).Take(limit).Select(EnrichAgent).ToList();
        return Task.FromResult((paged, (long)total));
    }

    private OrderRecord EnrichAgent(OrderRecord o)
    {
        var agent = o.AssignedAgentId.HasValue ? _agents.FirstOrDefault(a => a.Id == o.AssignedAgentId.Value) : null;
        return new OrderRecord
        {
            Id = o.Id,
            OrderCode = o.OrderCode,
            OrderType = o.OrderType,
            WhatsappNumber = o.WhatsappNumber,
            ContactPhone = o.ContactPhone,
            CustomerName = o.CustomerName,
            CanSize = o.CanSize,
            CanCount = o.CanCount,
            FestivalName = o.FestivalName,
            PeopleCount = o.PeopleCount,
            Address = o.Address,
            AreaName = o.AreaName,
            Pincode = o.Pincode,
            Landmark = o.Landmark,
            Lat = o.Lat,
            Lng = o.Lng,
            PreferredDate = o.PreferredDate,
            PreferredTime = o.PreferredTime,
            Status = o.Status,
            AssignedAgentId = o.AssignedAgentId,
            AssignmentMethod = o.AssignmentMethod,
            AgentName = agent?.Name,
            AgentPhone = agent?.Phone,
            AgentVehicle = agent?.VehicleInfo,
            BookedAt = o.BookedAt,
            UpdatedAt = o.UpdatedAt,
            DeliveredAt = o.DeliveredAt,
            UnitPrice = o.UnitPrice,
            TotalAmount = o.TotalAmount,
            PaymentMode = o.PaymentMode,
            PaymentStatus = o.PaymentStatus,
            EmptyCansReturned = o.EmptyCansReturned,
            CashCollected = o.CashCollected,
            EtaTime = o.EtaTime,
            RouteSequence = o.RouteSequence,
            FailureReason = o.FailureReason,
            InvoiceNumber = o.InvoiceNumber,
        };
    }

    public Task<OrderRecord?> GetOrderByIdAsync(long id)
    {
        var found = _orders.FirstOrDefault(o => o.Id == id);
        return Task.FromResult(found is null ? null : EnrichAgent(found));
    }

    public Task<OrderRecord?> GetLastOrderByWhatsappAsync(string whatsappNumber) =>
        Task.FromResult(_orders.Where(o => o.WhatsappNumber == whatsappNumber).OrderByDescending(o => o.Id).FirstOrDefault());

    public Task<List<OrderRecord>> GetActiveOrdersByWhatsappAsync(string whatsappNumber, int limit = 5) =>
        Task.FromResult(_orders
            .Where(o => o.WhatsappNumber == whatsappNumber && OrderStatuses.Active.Contains(o.Status))
            .OrderByDescending(o => o.Id)
            .Take(limit)
            .ToList());

    public Task<OrderRecord?> GetActiveOrderByWhatsappAndCodeAsync(string whatsappNumber, string orderCode) =>
        Task.FromResult(_orders.FirstOrDefault(o =>
            o.WhatsappNumber == whatsappNumber &&
            o.OrderCode == orderCode &&
            OrderStatuses.Active.Contains(o.Status)));

    public Task<List<OrderRecord>> GetOrdersByIdsAsync(IReadOnlyCollection<long> orderIds) =>
        Task.FromResult(_orders.Where(o => orderIds.Contains(o.Id)).ToList());

    public Task<List<OrderRecord>> GetUnassignedActiveOrdersAsync(int limit) =>
        Task.FromResult(_orders
            .Where(o => o.AssignedAgentId == null && OrderStatuses.Active.Contains(o.Status))
            .Take(limit)
            .ToList());

    public Task<List<OrderRecord>> GetOrdersForClusteringAsync(string? date, bool includeAssigned, int limit = 300) =>
        Task.FromResult(_orders
            .Where(o => OrderStatuses.Active.Contains(o.Status) &&
                        (includeAssigned || o.AssignedAgentId == null) &&
                        (string.IsNullOrWhiteSpace(date) || o.PreferredDate == date))
            .Take(limit)
            .ToList());

    public Task<List<OrderRecord>> GetAgentOrdersAsync(long agentId, string? date, bool includeAllDates) =>
        Task.FromResult(_orders
            .Where(o => o.AssignedAgentId == agentId && o.Status != OrderStatuses.Cancelled &&
                        (includeAllDates || string.IsNullOrWhiteSpace(date) || o.PreferredDate == date))
            .ToList());

    public Task<List<OrderRecord>> GetActiveOrdersForAgentOnDateAsync(long agentId, string date, int limit = 80) =>
        Task.FromResult(_orders
            .Where(o => o.AssignedAgentId == agentId && o.PreferredDate == date &&
                        o.Status is not (OrderStatuses.Delivered or OrderStatuses.Cancelled or OrderStatuses.Failed))
            .Take(limit)
            .ToList());

    public Task<(long Id, string OrderCode)> CreateOrderAsync(OrderRecord order)
    {
        order.Id = _nextOrderId++;
        if (string.IsNullOrWhiteSpace(order.OrderCode))
            order.OrderCode = $"AQ-{_nextOrderCodeNum++}";
        if (string.IsNullOrWhiteSpace(order.InvoiceNumber))
            order.InvoiceNumber = PricingHelper.GenerateInvoiceNumber(order.OrderCode);
        _orders.Add(order);
        return Task.FromResult((order.Id, order.OrderCode));
    }

    public Task UpdateOrderAsync(OrderRecord order)
    {
        var idx = _orders.FindIndex(o => o.Id == order.Id);
        if (idx >= 0) _orders[idx] = order;
        return Task.CompletedTask;
    }

    public Task AssignOrderAsync(long orderId, long agentId, string method, DateTimeOffset updatedAt)
    {
        var o = _orders.FirstOrDefault(x => x.Id == orderId);
        if (o is not null)
        {
            o.AssignedAgentId = agentId;
            o.AssignmentMethod = method;
            o.UpdatedAt = updatedAt.ToString("O");
        }
        return Task.CompletedTask;
    }

    public Task BulkUpdateAssignmentsAsync(IEnumerable<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)> updates, DateTimeOffset updatedAt)
    {
        foreach (var u in updates)
        {
            var o = _orders.FirstOrDefault(x => x.Id == u.OrderId);
            if (o is not null)
            {
                o.AssignedAgentId = u.AgentId;
                o.AssignmentMethod = u.Method;
                if (u.RouteSequence.HasValue) o.RouteSequence = u.RouteSequence;
                if (u.EtaTime is not null) o.EtaTime = u.EtaTime;
                o.UpdatedAt = updatedAt.ToString("O");
            }
        }
        return Task.CompletedTask;
    }

    public Task UpdateOrderStatusAsync(long orderId, string status, DateTimeOffset updatedAt, DateTimeOffset? deliveredAt, int? emptyCansReturned, double? cashCollected, string paymentStatus, string? failureReason)
    {
        var o = _orders.FirstOrDefault(x => x.Id == orderId);
        if (o is not null)
        {
            o.Status = status;
            o.UpdatedAt = updatedAt.ToString("O");
            if (deliveredAt.HasValue) o.DeliveredAt = deliveredAt.Value.ToString("O");
            if (emptyCansReturned.HasValue) o.EmptyCansReturned = emptyCansReturned.Value;
            if (cashCollected.HasValue) o.CashCollected = cashCollected.Value;
            o.PaymentStatus = paymentStatus;
            if (failureReason is not null) o.FailureReason = failureReason;
        }
        return Task.CompletedTask;
    }

    public Task CancelOrderAsync(long orderId, string reason, DateTimeOffset updatedAt)
    {
        var o = _orders.FirstOrDefault(x => x.Id == orderId);
        if (o is not null)
        {
            o.Status = OrderStatuses.Cancelled;
            o.FailureReason = reason;
            o.UpdatedAt = updatedAt.ToString("O");
        }
        return Task.CompletedTask;
    }

    public Task<bool> DeleteOrderAsync(long orderId) =>
        Task.FromResult(_orders.RemoveAll(o => o.Id == orderId) > 0);

    public Task<int> DeleteOrdersAsync(string scope) =>
        Task.FromResult(scope == "cancelled"
            ? _orders.RemoveAll(o => o.Status == OrderStatuses.Cancelled)
            : _orders.RemoveAll(_ => true));

    public Task<OrderStatsResponse> GetOrderStatsAsync()
    {
        var res = new OrderStatsResponse
        {
            Total = _orders.Count,
            ActiveNow = _orders.Count(o => OrderStatuses.Active.Contains(o.Status)),
            Unassigned = _orders.Count(o => o.AssignedAgentId == null && OrderStatuses.Active.Contains(o.Status)),
            OrderMade = _orders.Count(o => o.Status == OrderStatuses.OrderMade),
            Picked = _orders.Count(o => o.Status == OrderStatuses.Picked),
            InTransit = _orders.Count(o => o.Status == OrderStatuses.InTransit),
            OutForDelivery = _orders.Count(o => o.Status == OrderStatuses.OutForDelivery),
            Delivered = _orders.Count(o => o.Status == OrderStatuses.Delivered),
            CancelledOrders = _orders.Count(o => o.Status == OrderStatuses.Cancelled),
            HomeOrders = _orders.Count(o => o.OrderType == "home"),
            CommercialOrders = _orders.Count(o => o.OrderType == "commercial"),
            OpenAlerts = _alerts.Count(a => a.Status == "open"),
            QueryTimeMs = 0.5,
        };
        return Task.FromResult(res);
    }

    public Task<RevenueResponse> GetRevenueAsync(string period)
    {
        var nonCancelled = _orders.Where(o => o.Status != OrderStatuses.Cancelled).ToList();
        var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd");
        var month = DateTimeOffset.UtcNow.ToString("yyyy-MM");
        var year = DateTimeOffset.UtcNow.ToString("yyyy");

        var summary = new RevenueSummary
        {
            TodayRevenue = nonCancelled.Where(o => o.BookedAt.StartsWith(today)).Sum(o => o.TotalAmount),
            TodayOrders = nonCancelled.Count(o => o.BookedAt.StartsWith(today)),
            MonthRevenue = nonCancelled.Where(o => o.BookedAt.StartsWith(month)).Sum(o => o.TotalAmount),
            MonthOrders = nonCancelled.Count(o => o.BookedAt.StartsWith(month)),
            YearRevenue = nonCancelled.Where(o => o.BookedAt.StartsWith(year)).Sum(o => o.TotalAmount),
            YearOrders = nonCancelled.Count(o => o.BookedAt.StartsWith(year)),
            PaidRevenue = nonCancelled.Where(o => o.PaymentStatus == "paid").Sum(o => o.TotalAmount),
            PendingRevenue = nonCancelled.Where(o => o.PaymentStatus != "paid").Sum(o => o.TotalAmount),
        };

        var len = period == "month" ? 7 : period == "year" ? 4 : 10;
        var series = nonCancelled
            .GroupBy(o => o.BookedAt[..len])
            .OrderByDescending(g => g.Key)
            .Select(g => new RevenueBucket
            {
                Bucket = g.Key,
                Orders = g.Count(),
                Cans = g.Sum(x => x.CanCount),
                Revenue = g.Sum(x => x.TotalAmount),
                PaidRevenue = g.Where(x => x.PaymentStatus == "paid").Sum(x => x.TotalAmount),
            })
            .ToList();

        return Task.FromResult(new RevenueResponse { Period = period, Summary = summary, Series = series, QueryTimeMs = 0.5 });
    }

    public Task<BulkSeedResult> BulkSeedOrdersAsync(int count)
    {
        var sw = Stopwatch.StartNew();
        for (var i = 0; i < count; i++)
        {
            _orders.Add(MakeSeedOrder("home", "+919800000000", $"Seed {i}", "20L Can", 2, null, null, "Main Rd", "Indiranagar", "560038", DateTimeOffset.UtcNow.ToString("yyyy-MM-dd"), "09:00 AM - 11:00 AM", "order_made", null, null, DateTimeOffset.UtcNow, "cod", "pending"));
        }
        return Task.FromResult(new BulkSeedResult { Inserted = count, DurationMs = sw.ElapsedMilliseconds, TotalOrders = _orders.Count });
    }

    public Task<List<DeliveryAgentRecord>> GetAgentsWithStatsAsync(string date) =>
        Task.FromResult(_agents.Select(a => new DeliveryAgentRecord
        {
            Id = a.Id,
            Name = a.Name,
            Phone = a.Phone,
            Areas = a.Areas,
            Pincodes = a.Pincodes,
            HubLat = a.HubLat,
            HubLng = a.HubLng,
            Active = a.Active,
            VehicleInfo = a.VehicleInfo,
            PendingToday = _orders.Count(o => o.AssignedAgentId == a.Id && o.PreferredDate == date && o.Status is not ("delivered" or "failed" or "cancelled")),
            DeliveredToday = _orders.Count(o => o.AssignedAgentId == a.Id && o.PreferredDate == date && o.Status == "delivered"),
            TotalActive = _orders.Count(o => o.AssignedAgentId == a.Id && o.Status is not ("delivered" or "failed" or "cancelled")),
        }).ToList());

    public Task<List<DeliveryAgentRecord>> GetActiveAgentsWithLoadAsync(string targetDate) =>
        Task.FromResult(_agents.Where(a => a.Active == 1).Select(a => new DeliveryAgentRecord
        {
            Id = a.Id,
            Name = a.Name,
            Phone = a.Phone,
            Areas = a.Areas,
            Pincodes = a.Pincodes,
            HubLat = a.HubLat,
            HubLng = a.HubLng,
            Active = a.Active,
            VehicleInfo = a.VehicleInfo,
            TotalActive = _orders.Count(o => o.AssignedAgentId == a.Id && o.PreferredDate == targetDate && o.Status != "delivered"),
        }).ToList());

    public Task<DeliveryAgentRecord?> GetAgentByIdAsync(long agentId) =>
        Task.FromResult(_agents.FirstOrDefault(a => a.Id == agentId));

    public Task<DeliveryAgentRecord?> FindActiveAgentByPhoneAsync(string normalizedPhone, string rawDigitsWithoutCountry) =>
        Task.FromResult(_agents.FirstOrDefault(a =>
            a.Active == 1 && (a.Phone == normalizedPhone || a.Phone.Replace("+91", "") == rawDigitsWithoutCountry)));

    public Task UpsertAgentOtpAsync(string phone, string otpCode, DateTimeOffset expiresAt, DateTimeOffset createdAt)
    {
        _otps[phone] = new AgentOtpRecord { Phone = phone, OtpCode = otpCode, ExpiresAt = expiresAt, CreatedAt = createdAt };
        return Task.CompletedTask;
    }

    public Task<AgentOtpRecord?> GetAgentOtpAsync(string phone) =>
        Task.FromResult(_otps.TryGetValue(phone, out var r) ? r : null);

    public Task DeleteAgentOtpAsync(string phone)
    {
        _otps.TryRemove(phone, out _);
        return Task.CompletedTask;
    }

    public Task CreateAgentSessionAsync(string token, long agentId, DateTimeOffset createdAt)
    {
        _agentSessions[token] = agentId;
        return Task.CompletedTask;
    }

    public Task<DeliveryAgentRecord?> GetAgentBySessionTokenAsync(string token) =>
        Task.FromResult(_agentSessions.TryGetValue(token, out var id) ? _agents.FirstOrDefault(a => a.Id == id) : null);

    public Task DeleteAgentSessionAsync(string token)
    {
        _agentSessions.TryRemove(token, out _);
        return Task.CompletedTask;
    }

    public Task<List<CustomerAlertRecord>> GetAlertsAsync(string? status) =>
        Task.FromResult(_alerts
            .Where(a => status is not ("open" or "resolved") || a.Status == status)
            .OrderBy(a => a.Status == "open" ? 0 : 1)
            .ThenByDescending(a => a.Id)
            .ToList());

    public Task<CustomerAlertRecord?> GetAlertByIdAsync(long id) =>
        Task.FromResult(_alerts.FirstOrDefault(a => a.Id == id));

    public Task<long> CreateAlertAsync(CustomerAlertRecord alert)
    {
        alert.Id = _nextAlertId++;
        alert.Status = "open";
        alert.CreatedAt = DateTimeOffset.UtcNow.ToString("O");
        _alerts.Add(alert);
        return Task.FromResult(alert.Id);
    }

    public Task ResolveAlertAsync(long id, string reply, DateTimeOffset resolvedAt)
    {
        var a = _alerts.FirstOrDefault(x => x.Id == id);
        if (a is not null)
        {
            a.Reply = reply;
            a.Status = "resolved";
            a.ResolvedAt = resolvedAt.ToString("O");
        }
        return Task.CompletedTask;
    }

    public Task<long> InsertWhatsAppMessageAsync(WhatsAppMessageRecord msg)
    {
        msg.Id = _nextMsgId++;
        msg.CreatedAt = DateTimeOffset.UtcNow.ToString("O");
        _messages.Add(msg);
        return Task.FromResult(msg.Id);
    }

    public Task<List<WhatsAppMessageRecord>> GetWhatsAppMessagesAsync(string phone, int limit) =>
        Task.FromResult(_messages.Where(m => m.WhatsappNumber == phone).TakeLast(limit).ToList());

    public Task<List<RecentPhoneItem>> GetRecentWhatsAppPhonesAsync(int limit = 15) =>
        Task.FromResult(_messages
            .GroupBy(m => m.WhatsappNumber)
            .Select(g => new RecentPhoneItem { WhatsappNumber = g.Key, LastAt = g.Max(x => x.CreatedAt)! })
            .OrderByDescending(x => x.LastAt)
            .Take(limit)
            .ToList());

    public Task<ChatSessionRecord?> GetChatSessionAsync(string whatsappNumber) =>
        Task.FromResult(_sessions.TryGetValue(whatsappNumber, out var s) ? s : null);

    public Task UpsertChatSessionAsync(string whatsappNumber, string state, string draftJson, DateTimeOffset updatedAt)
    {
        _sessions[whatsappNumber] = new ChatSessionRecord
        {
            WhatsappNumber = whatsappNumber,
            State = state,
            DraftJson = draftJson,
            UpdatedAt = updatedAt.ToString("O"),
        };
        return Task.CompletedTask;
    }

    public Task UpsertCustomerAsync(CustomerUpsertInput input)
    {
        var existing = _customers.FirstOrDefault(c => c.WhatsappNumber == input.WhatsappNumber);
        var now = DateTimeOffset.UtcNow.ToString("O");
        if (existing is null)
        {
            _customers.Add(new CustomerRecord
            {
                Id = _nextCustomerId++,
                WhatsappNumber = input.WhatsappNumber,
                Name = input.Name,
                Address = input.Address,
                AreaName = input.AreaName,
                Pincode = input.Pincode,
                Landmark = input.Landmark,
                Lat = input.Lat,
                Lng = input.Lng,
                PreferredLang = input.PreferredLang,
                LastOrderAt = now,
                CreatedAt = now,
            });
        }
        else
        {
            if (!string.IsNullOrEmpty(input.Name)) existing.Name = input.Name;
            if (!string.IsNullOrEmpty(input.Address)) existing.Address = input.Address;
            if (!string.IsNullOrEmpty(input.AreaName)) existing.AreaName = input.AreaName;
            if (!string.IsNullOrEmpty(input.Pincode)) existing.Pincode = input.Pincode;
            existing.LastOrderAt = now;
        }
        return Task.CompletedTask;
    }

    public Task<(List<CustomerRecord> Rows, CustomerSummary Summary)> GetCustomersAsync(string? search)
    {
        var filtered = string.IsNullOrWhiteSpace(search)
            ? _customers
            : _customers.Where(c => c.Name.Contains(search, StringComparison.OrdinalIgnoreCase) || c.WhatsappNumber.Contains(search) || c.AreaName.Contains(search, StringComparison.OrdinalIgnoreCase)).ToList();

        var summary = new CustomerSummary
        {
            TotalCustomers = _customers.Count,
            TotalCansOut = _customers.Sum(c => c.CansHeld),
            TotalDeposits = _customers.Sum(c => c.DepositAmount),
            TotalWalletFloat = _customers.Sum(c => c.WalletBalance),
            TotalCreditDue = _customers.Sum(c => c.CreditDue),
            HighCanAlerts = _customers.Count(c => c.CansHeld >= 5),
        };
        return Task.FromResult((filtered.OrderByDescending(c => c.CansHeld).ToList(), summary));
    }

    public Task<CustomerRecord?> GetCustomerByIdAsync(long id) =>
        Task.FromResult(_customers.FirstOrDefault(c => c.Id == id));

    public Task<CustomerRecord?> GetCustomerByWhatsappAsync(string whatsappNumber) =>
        Task.FromResult(_customers.FirstOrDefault(c => c.WhatsappNumber == whatsappNumber));

    public Task<List<CustomerRecord>> GetCustomersOrderedByLastOrderAsync(int limit = 50) =>
        Task.FromResult(_customers.OrderBy(c => c.LastOrderAt).Take(limit).ToList());

    public Task AddCustomerWalletBalanceAsync(long customerId, double amount)
    {
        var c = _customers.FirstOrDefault(x => x.Id == customerId);
        if (c is not null) c.WalletBalance += amount;
        return Task.CompletedTask;
    }

    public Task UpdateCustomerCansAsync(long customerId, int newCansHeld, int newCansReturnedTotal, double newDepositAmount)
    {
        var c = _customers.FirstOrDefault(x => x.Id == customerId);
        if (c is not null)
        {
            c.CansHeld = newCansHeld;
            c.CansReturnedTotal = newCansReturnedTotal;
            c.DepositAmount = newDepositAmount;
        }
        return Task.CompletedTask;
    }

    public Task ApplyOrderDeliveredToCustomerAsync(string whatsappNumber, int cansDelivered, int cansReturned, DateTimeOffset deliveredAt)
    {
        var c = _customers.FirstOrDefault(x => x.WhatsappNumber == whatsappNumber);
        if (c is not null)
        {
            c.CansDeliveredTotal += cansDelivered;
            c.CansReturnedTotal += cansReturned;
            c.CansHeld = Math.Max(0, c.CansHeld + cansDelivered - cansReturned);
            c.LastOrderAt = deliveredAt.ToString("O");
        }
        return Task.CompletedTask;
    }

    public Task<List<SubscriptionRecord>> GetSubscriptionsAsync(bool activeOnly = false) =>
        Task.FromResult(_subscriptions.Where(s => !activeOnly || s.Active == 1).ToList());

    public Task<long> CreateSubscriptionAsync(SubscriptionRecord sub)
    {
        sub.Id = _nextSubId++;
        sub.CreatedAt = DateTimeOffset.UtcNow.ToString("O");
        _subscriptions.Add(sub);
        return Task.FromResult(sub.Id);
    }

    public Task<int?> ToggleSubscriptionAsync(long id)
    {
        var s = _subscriptions.FirstOrDefault(x => x.Id == id);
        if (s is null) return Task.FromResult<int?>(null);
        s.Active = s.Active == 1 ? 0 : 1;
        return Task.FromResult<int?>(s.Active);
    }

    public Task AdvanceSubscriptionDateAsync(long id, string nextDeliveryDate)
    {
        var s = _subscriptions.FirstOrDefault(x => x.Id == id);
        if (s is not null) s.NextDeliveryDate = nextDeliveryDate;
        return Task.CompletedTask;
    }

    public Task<List<LeadRecord>> GetLeadsAsync() =>
        Task.FromResult(_leads.OrderByDescending(l => l.Id).ToList());

    public Task<LeadRecord?> GetLeadByIdAsync(long id) =>
        Task.FromResult(_leads.FirstOrDefault(l => l.Id == id));

    public Task<long> CreateLeadAsync(LeadRecord lead)
    {
        lead.Id = _nextLeadId++;
        lead.Status = "new";
        lead.CreatedAt = DateTimeOffset.UtcNow.ToString("O");
        _leads.Add(lead);
        return Task.FromResult(lead.Id);
    }

    public Task UpdateLeadStatusAsync(long id, string status)
    {
        var l = _leads.FirstOrDefault(x => x.Id == id);
        if (l is not null) l.Status = status;
        return Task.CompletedTask;
    }

    public Task<long> InsertPaymentTransactionAsync(PaymentTransactionRecord tx)
    {
        tx.Id = _nextTxId++;
        tx.CreatedAt = DateTimeOffset.UtcNow.ToString("O");
        _transactions.Add(tx);
        return Task.FromResult(tx.Id);
    }

    public Task<(ReconciliationSummary Summary, List<PaymentTransactionRecord> Transactions)> GetReconciliationAsync()
    {
        var summary = new ReconciliationSummary
        {
            UpiCollected = _transactions.Where(t => t.PaymentMode == "upi" && t.Status == "paid").Sum(t => t.Amount),
            CashCollected = _transactions.Where(t => t.PaymentMode == "cod" && t.Status == "paid").Sum(t => t.Amount),
            WalletCollected = _transactions.Where(t => t.PaymentMode == "wallet" && t.Status == "paid").Sum(t => t.Amount),
            WalletTopups = _transactions.Where(t => t.TxType == "wallet_topup").Sum(t => t.Amount),
            PendingReceivables = _orders.Where(o => o.PaymentStatus == "pending" && o.Status != "failed").Sum(o => o.TotalAmount),
            GrossOrderValue = _orders.Sum(o => o.TotalAmount),
        };
        return Task.FromResult((summary, _transactions.OrderByDescending(t => t.Id).ToList()));
    }

    public Task<List<AreaDemandStat>> GetAreaDemandStatsAsync(int limit = 12)
    {
        var stats = _orders
            .GroupBy(o => (o.AreaName, o.Pincode))
            .Select(g =>
            {
                var totalCans = g.Sum(x => (long)x.CanCount);
                var avgCans = Math.Round(g.Average(x => x.CanCount), 1);
                var predicted = Math.Max(8, (long)Math.Round(totalCans * 0.35 + avgCans * 2));
                return new AreaDemandStat
                {
                    AreaName = g.Key.AreaName,
                    Pincode = g.Key.Pincode,
                    HistoricalOrders = g.Count(),
                    TotalCansOrdered = totalCans,
                    AvgCansPerOrder = avgCans,
                    PredictedTomorrowCans = predicted,
                    RecommendedVehicles = Math.Max(1, (long)Math.Ceiling(predicted / 60.0)),
                };
            })
            .OrderByDescending(x => x.TotalCansOrdered)
            .Take(limit)
            .ToList();
        return Task.FromResult(stats);
    }

    public Task UpdateRouteSequencesAsync(IEnumerable<(long OrderId, int Sequence, string Eta)> updates, DateTimeOffset updatedAt)
    {
        foreach (var u in updates)
        {
            var o = _orders.FirstOrDefault(x => x.Id == u.OrderId);
            if (o is not null)
            {
                o.RouteSequence = u.Sequence;
                o.EtaTime = u.Eta;
                o.UpdatedAt = updatedAt.ToString("O");
            }
        }
        return Task.CompletedTask;
    }
}
