using Waters.Api.Models;

namespace Waters.Api.Data;

/// <summary>
/// Data access abstraction for Waters domain backed by PostgreSQL in production.
/// </summary>
public interface IWatersRepository
{
    // Orders
    Task<(List<OrderRecord> Rows, long Total)> QueryOrdersAsync(OrderQueryParams query);
    Task<OrderRecord?> GetOrderByIdAsync(long id);
    Task<OrderRecord?> GetLastOrderByWhatsappAsync(string whatsappNumber);
    Task<List<OrderRecord>> GetActiveOrdersByWhatsappAsync(string whatsappNumber, int limit = 5);
    Task<OrderRecord?> GetActiveOrderByWhatsappAndCodeAsync(string whatsappNumber, string orderCode);
    Task<List<OrderRecord>> GetOrdersByIdsAsync(IReadOnlyCollection<long> orderIds);
    Task<List<OrderRecord>> GetUnassignedActiveOrdersAsync(int limit);
    Task<List<OrderRecord>> GetOrdersForClusteringAsync(string? date, bool includeAssigned, int limit = 300);
    Task<List<OrderRecord>> GetAgentOrdersAsync(long agentId, string? date, bool includeAllDates);
    Task<List<OrderRecord>> GetActiveOrdersForAgentOnDateAsync(long agentId, string date, int limit = 80);
    Task<(long Id, string OrderCode)> CreateOrderAsync(OrderRecord order);
    Task UpdateOrderAsync(OrderRecord order);
    Task AssignOrderAsync(long orderId, long agentId, string method, DateTimeOffset updatedAt);
    Task BulkUpdateAssignmentsAsync(IEnumerable<(long OrderId, long AgentId, string Method, int? RouteSequence, string? EtaTime)> updates, DateTimeOffset updatedAt);
    Task UpdateOrderStatusAsync(long orderId, string status, DateTimeOffset updatedAt, DateTimeOffset? deliveredAt, int? emptyCansReturned, double? cashCollected, string paymentStatus, string? failureReason);
    Task UpdateOrderPaymentAsync(long orderId, string paymentStatus, string paymentMode, double cashCollected, DateTimeOffset updatedAt);
    Task RescheduleOrderAsync(long orderId, string preferredDate, string? preferredTime, string? reason, bool reopenIfFailed, DateTimeOffset updatedAt);
    Task CancelOrderAsync(long orderId, string reason, DateTimeOffset updatedAt);
    Task<bool> DeleteOrderAsync(long orderId);
    Task<int> DeleteOrdersAsync(string scope);
    Task<OrderStatsResponse> GetOrderStatsAsync();
    Task<RevenueResponse> GetRevenueAsync(string period);

    // Agents & Auth
    Task<List<DeliveryAgentRecord>> GetAgentsWithStatsAsync(string date);
    Task<List<DeliveryAgentRecord>> GetActiveAgentsWithLoadAsync(string targetDate);
    Task<DeliveryAgentRecord?> GetAgentByIdAsync(long agentId);
    Task<DeliveryAgentRecord?> FindActiveAgentByPhoneAsync(string normalizedPhone, string rawDigitsWithoutCountry);
    Task UpsertAgentOtpAsync(string phone, string otpHash, DateTimeOffset expiresAt, DateTimeOffset createdAt);
    Task<AgentOtpRecord?> GetAgentOtpAsync(string phone);
    Task RecordFailedOtpAttemptAsync(string phone, int maxAttempts, DateTimeOffset? lockUntil);
    Task DeleteAgentOtpAsync(string phone);
    Task CreateAgentSessionAsync(string tokenHash, long agentId, DateTimeOffset createdAt, DateTimeOffset expiresAt);
    Task<DeliveryAgentRecord?> GetAgentBySessionTokenHashAsync(string tokenHash);
    Task DeleteAgentSessionAsync(string tokenHash);
    Task CleanupExpiredAuthRecordsAsync();

    // Alerts
    Task<List<CustomerAlertRecord>> GetAlertsAsync(string? status);
    Task<CustomerAlertRecord?> GetAlertByIdAsync(long id);
    Task<long> CreateAlertAsync(CustomerAlertRecord alert);
    Task ResolveAlertAsync(long id, string reply, DateTimeOffset resolvedAt);

    // WhatsApp & Chatbot Sessions
    Task<long> InsertWhatsAppMessageAsync(WhatsAppMessageRecord msg);
    Task<List<WhatsAppMessageRecord>> GetWhatsAppMessagesAsync(string phone, int limit);
    Task<List<RecentPhoneItem>> GetRecentWhatsAppPhonesAsync(int limit = 15);
    Task<ChatSessionRecord?> GetChatSessionAsync(string whatsappNumber);
    Task UpsertChatSessionAsync(string whatsappNumber, string state, string draftJson, DateTimeOffset updatedAt);

    // Customers & Ledger
    Task UpsertCustomerAsync(CustomerUpsertInput input);
    Task<(List<CustomerRecord> Rows, CustomerSummary Summary)> GetCustomersAsync(string? search);
    Task<CustomerRecord?> GetCustomerByIdAsync(long id);
    Task<CustomerRecord?> GetCustomerByWhatsappAsync(string whatsappNumber);
    Task<List<CustomerRecord>> GetCustomersOrderedByLastOrderAsync(int limit = 50);
    Task AddCustomerWalletBalanceAsync(long customerId, double amount);
    Task UpdateCustomerCansAsync(long customerId, int newCansHeld, int newCansReturnedTotal, double newDepositAmount);
    Task ApplyOrderDeliveredToCustomerAsync(string whatsappNumber, int cansDelivered, int cansReturned, DateTimeOffset deliveredAt);
    Task<List<CustomerAddressRecord>> GetCustomerAddressesAsync(long customerId);
    Task<(CustomerRecord? Customer, List<CustomerAddressRecord> Addresses)> GetCustomerAddressesByPhoneAsync(string whatsappNumber);
    Task<CustomerAddressRecord> UpsertCustomerAddressAsync(long customerId, CustomerAddressRequest input, long? addressId = null);
    Task<bool> SetDefaultCustomerAddressAsync(long customerId, long addressId);
    Task<bool> DeleteCustomerAddressAsync(long customerId, long addressId);

    // Subscriptions
    Task<List<SubscriptionRecord>> GetSubscriptionsAsync(bool activeOnly = false);
    Task<long> CreateSubscriptionAsync(SubscriptionRecord sub);
    Task<int?> ToggleSubscriptionAsync(long id);
    Task AdvanceSubscriptionDateAsync(long id, string nextDeliveryDate);

    // Leads
    Task<List<LeadRecord>> GetLeadsAsync();
    Task<LeadRecord?> GetLeadByIdAsync(long id);
    Task<long> CreateLeadAsync(LeadRecord lead);
    Task UpdateLeadStatusAsync(long id, string status);

    // Finance & Intelligence
    Task<long> InsertPaymentTransactionAsync(PaymentTransactionRecord tx);
    Task<(ReconciliationSummary Summary, List<PaymentTransactionRecord> Transactions)> GetReconciliationAsync();
    Task<List<AreaDemandStat>> GetAreaDemandStatsAsync(int limit = 12);
    Task UpdateRouteSequencesAsync(IEnumerable<(long OrderId, int Sequence, string Eta)> updates, DateTimeOffset updatedAt);

    // Security Audit Log
    Task LogAuditAsync(string actor, string action, string entityType, string? entityId = null, string? details = null, string? ipAddress = null);

    // Suppliers & Stock Management
    Task<List<SupplierRecord>> GetSuppliersAsync();
    Task<SupplierRecord?> GetSupplierByIdAsync(long id);
    Task<long> CreateSupplierAsync(SupplierRecord supplier);
    Task<SupplierRecord?> UpdateSupplierAsync(SupplierRecord supplier);
    Task<bool> DeleteSupplierAsync(long id);
    Task<(List<StockItemRecord> Items, StockSummary Summary, List<StockMovementRecord> Movements)> GetStockDashboardAsync();
    Task<StockItemRecord?> GetStockItemByIdAsync(long id);
    Task<long> CreateStockItemAsync(StockItemRecord item);
    Task<StockItemRecord?> UpdateStockItemAsync(StockItemRecord item);
    Task<bool> DeleteStockItemAsync(long id);
    Task<StockItemRecord?> AdjustStockAsync(long stockItemId, string movementType, int quantityDelta, string? referenceCode, string notes);
    Task<List<SupplierOrderRecord>> GetSupplierOrdersAsync(string? status = null, long? supplierId = null);
    Task<(long Id, string PoCode)> CreateSupplierOrderAsync(SupplierOrderRecord order);
    Task<SupplierOrderRecord?> UpdateSupplierOrderStatusAsync(
        long id,
        string newStatus,
        string? batchNumber = null,
        string? expiryDate = null,
        int? damagedQty = null,
        int? emptyCansSent = null,
        string? qcStatus = null);
    Task<bool> DeleteSupplierOrderAsync(long id);
}
