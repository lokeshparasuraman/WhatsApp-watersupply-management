using System.Text.Json.Serialization;

namespace Waters.Api.Models;

// --- Requests ---

public sealed class CreateOrderRequest
{
    [JsonPropertyName("order_type")] public string? OrderType { get; set; }
    [JsonPropertyName("customer_name")] public string? CustomerName { get; set; }
    [JsonPropertyName("whatsapp_number")] public string? WhatsappNumber { get; set; }
    [JsonPropertyName("contact_phone")] public string? ContactPhone { get; set; }
    [JsonPropertyName("can_size")] public string? CanSize { get; set; }
    [JsonPropertyName("can_count")] public int? CanCount { get; set; }
    [JsonPropertyName("festival_name")] public string? FestivalName { get; set; }
    [JsonPropertyName("people_count")] public int? PeopleCount { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("address_label")] public string? AddressLabel { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("landmark")] public string? Landmark { get; set; }
    [JsonPropertyName("preferred_date")] public string? PreferredDate { get; set; }
    [JsonPropertyName("preferred_time")] public string? PreferredTime { get; set; }
    [JsonPropertyName("payment_mode")] public string? PaymentMode { get; set; }
    [JsonPropertyName("order_source")] public string? OrderSource { get; set; }
}

public sealed class UpdateOrderRequest
{
    [JsonPropertyName("order_type")] public string? OrderType { get; set; }
    [JsonPropertyName("customer_name")] public string? CustomerName { get; set; }
    [JsonPropertyName("contact_phone")] public string? ContactPhone { get; set; }
    [JsonPropertyName("can_size")] public string? CanSize { get; set; }
    [JsonPropertyName("can_count")] public int? CanCount { get; set; }
    [JsonPropertyName("festival_name")] public string? FestivalName { get; set; }
    [JsonPropertyName("people_count")] public int? PeopleCount { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("address_label")] public string? AddressLabel { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("landmark")] public string? Landmark { get; set; }
    [JsonPropertyName("preferred_date")] public string? PreferredDate { get; set; }
    [JsonPropertyName("preferred_time")] public string? PreferredTime { get; set; }
    [JsonPropertyName("payment_mode")] public string? PaymentMode { get; set; }
    [JsonPropertyName("order_source")] public string? OrderSource { get; set; }
}

public sealed class CancelOrderRequest
{
    [JsonPropertyName("reason")] public string? Reason { get; set; }
}

public sealed class AssignOrderRequest
{
    [JsonPropertyName("method")] public string? Method { get; set; }
    [JsonPropertyName("agentId")] public long? AgentId { get; set; }
}

public sealed class BulkAssignRequest
{
    [JsonPropertyName("method")] public string? Method { get; set; }
    [JsonPropertyName("limit")] public int? Limit { get; set; }
}

public sealed class ClusterAssignRequest
{
    [JsonPropertyName("orderIds")] public List<long>? OrderIds { get; set; }
    [JsonPropertyName("agentId")] public long? AgentId { get; set; }
    [JsonPropertyName("method")] public string? Method { get; set; }
}

public sealed class UpdateOrderStatusRequest
{
    [JsonPropertyName("status")] public string? Status { get; set; }
    [JsonPropertyName("emptyCansReturned")] public int? EmptyCansReturned { get; set; }
    [JsonPropertyName("cashCollected")] public double? CashCollected { get; set; }
    [JsonPropertyName("failureReason")] public string? FailureReason { get; set; }
}

public sealed class RequestOtpRequest
{
    [JsonPropertyName("phone")] public string? Phone { get; set; }
}

public sealed class VerifyOtpRequest
{
    [JsonPropertyName("phone")] public string? Phone { get; set; }
    [JsonPropertyName("otp")] public string? Otp { get; set; }
}

public sealed class ReplyAlertRequest
{
    [JsonPropertyName("reply")] public string? Reply { get; set; }
}

public sealed class SendWhatsAppMessageRequest
{
    [JsonPropertyName("to")] public string? To { get; set; }
    [JsonPropertyName("text")] public string? Text { get; set; }
}

public sealed class WalletTopupRequest
{
    [JsonPropertyName("amount")] public double Amount { get; set; }
}

public sealed class RecordCanReturnRequest
{
    [JsonPropertyName("returnedCans")] public int ReturnedCans { get; set; }
    [JsonPropertyName("depositDelta")] public double DepositDelta { get; set; }
}

public sealed class CreateSubscriptionRequest
{
    [JsonPropertyName("whatsapp_number")] public string? WhatsappNumber { get; set; }
    [JsonPropertyName("customer_name")] public string? CustomerName { get; set; }
    [JsonPropertyName("can_size")] public string? CanSize { get; set; }
    [JsonPropertyName("can_count")] public int? CanCount { get; set; }
    [JsonPropertyName("frequency")] public string? Frequency { get; set; }
    [JsonPropertyName("preferred_time")] public string? PreferredTime { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("address_label")] public string? AddressLabel { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("landmark")] public string? Landmark { get; set; }
    [JsonPropertyName("payment_mode")] public string? PaymentMode { get; set; }
}

public sealed class CreateLeadRequest
{
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("phone")] public string? Phone { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("notes")] public string? Notes { get; set; }
}

public sealed class OptimizeRoutesRequest
{
    [JsonPropertyName("date")] public string? Date { get; set; }
    [JsonPropertyName("notifyWhatsApp")] public bool NotifyWhatsApp { get; set; }
}

// --- Responses ---

public sealed class OrderQueryParams
{
    public int Page { get; set; } = 1;
    public int Limit { get; set; } = 25;
    public string SortBy { get; set; } = "booked_at";
    public string SortDir { get; set; } = "desc";
    public string? Status { get; set; }
    public string? OrderType { get; set; }
    public string? OrderSource { get; set; }
    public long? AgentId { get; set; }
    public bool UnassignedOnly { get; set; }
    public bool AssignedOnly { get; set; }
    public bool ActiveOnly { get; set; }
    public string? Phone { get; set; }
    public string? Search { get; set; }
}

public sealed class PagedOrdersMeta
{
    [JsonPropertyName("total")] public long Total { get; set; }
    [JsonPropertyName("page")] public int Page { get; set; }
    [JsonPropertyName("limit")] public int Limit { get; set; }
    [JsonPropertyName("totalPages")] public int TotalPages { get; set; }
    [JsonPropertyName("queryTimeMs")] public double QueryTimeMs { get; set; }
}

public sealed class OrderStatsResponse
{
    [JsonPropertyName("total")] public long Total { get; set; }
    [JsonPropertyName("activeNow")] public long ActiveNow { get; set; }
    [JsonPropertyName("unassigned")] public long Unassigned { get; set; }
    [JsonPropertyName("assigned")] public long Assigned { get; set; }
    [JsonPropertyName("orderMade")] public long OrderMade { get; set; }
    [JsonPropertyName("picked")] public long Picked { get; set; }
    [JsonPropertyName("inTransit")] public long InTransit { get; set; }
    [JsonPropertyName("outForDelivery")] public long OutForDelivery { get; set; }
    [JsonPropertyName("delivered")] public long Delivered { get; set; }
    [JsonPropertyName("cancelledOrders")] public long CancelledOrders { get; set; }
    [JsonPropertyName("homeOrders")] public long HomeOrders { get; set; }
    [JsonPropertyName("commercialOrders")] public long CommercialOrders { get; set; }
    [JsonPropertyName("openAlerts")] public long OpenAlerts { get; set; }
    [JsonPropertyName("queryTimeMs")] public double QueryTimeMs { get; set; }
}

public sealed class RevenueSummary
{
    [JsonPropertyName("todayRevenue")] public double TodayRevenue { get; set; }
    [JsonPropertyName("todayOrders")] public long TodayOrders { get; set; }
    [JsonPropertyName("monthRevenue")] public double MonthRevenue { get; set; }
    [JsonPropertyName("monthOrders")] public long MonthOrders { get; set; }
    [JsonPropertyName("yearRevenue")] public double YearRevenue { get; set; }
    [JsonPropertyName("yearOrders")] public long YearOrders { get; set; }
    [JsonPropertyName("paidRevenue")] public double PaidRevenue { get; set; }
    [JsonPropertyName("pendingRevenue")] public double PendingRevenue { get; set; }
    [JsonPropertyName("totalCansSold")] public long TotalCansSold { get; set; }
    [JsonPropertyName("avgOrderValue")] public double AvgOrderValue { get; set; }
    [JsonPropertyName("collectionRatePct")] public double CollectionRatePct { get; set; }
    [JsonPropertyName("procurementSpend")] public double ProcurementSpend { get; set; }
    [JsonPropertyName("estimatedGrossProfit")] public double EstimatedGrossProfit { get; set; }
    [JsonPropertyName("grossMarginPct")] public double GrossMarginPct { get; set; }
    [JsonPropertyName("deliveredRatePct")] public double DeliveredRatePct { get; set; }
}

public sealed class RevenueBreakdownItem
{
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("orders")] public long Orders { get; set; }
    [JsonPropertyName("cans")] public long Cans { get; set; }
    [JsonPropertyName("revenue")] public double Revenue { get; set; }
    [JsonPropertyName("sharePct")] public double SharePct { get; set; }
}

public sealed class ZoneRevenueItem
{
    [JsonPropertyName("areaName")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("orders")] public long Orders { get; set; }
    [JsonPropertyName("cans")] public long Cans { get; set; }
    [JsonPropertyName("revenue")] public double Revenue { get; set; }
}

public sealed class RevenueBucket
{
    [JsonPropertyName("bucket")] public string Bucket { get; set; } = string.Empty;
    [JsonPropertyName("orders")] public long Orders { get; set; }
    [JsonPropertyName("cans")] public long Cans { get; set; }
    [JsonPropertyName("revenue")] public double Revenue { get; set; }
    [JsonPropertyName("paidRevenue")] public double PaidRevenue { get; set; }
    [JsonPropertyName("cost")] public double Cost { get; set; }
    [JsonPropertyName("profit")] public double Profit { get; set; }
}

public sealed class ProfitLedgerItem
{
    [JsonPropertyName("orderCode")] public string OrderCode { get; set; } = string.Empty;
    [JsonPropertyName("customerName")] public string CustomerName { get; set; } = string.Empty;
    [JsonPropertyName("canCount")] public int CanCount { get; set; }
    [JsonPropertyName("revenue")] public double Revenue { get; set; }
    [JsonPropertyName("cost")] public double Cost { get; set; }
    [JsonPropertyName("profit")] public double Profit { get; set; }
    [JsonPropertyName("paymentMode")] public string PaymentMode { get; set; } = string.Empty;
    [JsonPropertyName("paymentStatus")] public string PaymentStatus { get; set; } = string.Empty;
    [JsonPropertyName("bookedAt")] public string BookedAt { get; set; } = string.Empty;
    [JsonPropertyName("paidAt")] public string? PaidAt { get; set; }
}

public sealed class RevenueResponse
{
    [JsonPropertyName("period")] public string Period { get; set; } = "day";
    [JsonPropertyName("summary")] public RevenueSummary Summary { get; set; } = new();
    [JsonPropertyName("series")] public List<RevenueBucket> Series { get; set; } = new();
    [JsonPropertyName("profitLedger")] public List<ProfitLedgerItem> ProfitLedger { get; set; } = new();
    [JsonPropertyName("channelSplit")] public List<RevenueBreakdownItem> ChannelSplit { get; set; } = new();
    [JsonPropertyName("skuBreakdown")] public List<RevenueBreakdownItem> SkuBreakdown { get; set; } = new();
    [JsonPropertyName("paymentBreakdown")] public List<RevenueBreakdownItem> PaymentBreakdown { get; set; } = new();
    [JsonPropertyName("topZones")] public List<ZoneRevenueItem> TopZones { get; set; } = new();
    [JsonPropertyName("queryTimeMs")] public double QueryTimeMs { get; set; }
}

public sealed class CustomerSummary
{
    [JsonPropertyName("totalCustomers")] public long TotalCustomers { get; set; }
    [JsonPropertyName("totalCansOut")] public long TotalCansOut { get; set; }
    [JsonPropertyName("totalDeposits")] public double TotalDeposits { get; set; }
    [JsonPropertyName("totalWalletFloat")] public double TotalWalletFloat { get; set; }
    [JsonPropertyName("totalCreditDue")] public double TotalCreditDue { get; set; }
    [JsonPropertyName("highCanAlerts")] public long HighCanAlerts { get; set; }
}

public sealed class ReconciliationSummary
{
    [JsonPropertyName("upiCollected")] public double UpiCollected { get; set; }
    [JsonPropertyName("cashCollected")] public double CashCollected { get; set; }
    [JsonPropertyName("walletCollected")] public double WalletCollected { get; set; }
    [JsonPropertyName("walletTopups")] public double WalletTopups { get; set; }
    [JsonPropertyName("pendingReceivables")] public double PendingReceivables { get; set; }
    [JsonPropertyName("grossOrderValue")] public double GrossOrderValue { get; set; }
}

public sealed class AreaDemandStat
{
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("historical_orders")] public long HistoricalOrders { get; set; }
    [JsonPropertyName("total_cans_ordered")] public long TotalCansOrdered { get; set; }
    [JsonPropertyName("avg_cans_per_order")] public double AvgCansPerOrder { get; set; }
    [JsonPropertyName("predictedTomorrowCans")] public long PredictedTomorrowCans { get; set; }
    [JsonPropertyName("recommendedVehicles")] public long RecommendedVehicles { get; set; }
}

public sealed class ReorderReminderItem
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("cans_held")] public int CansHeld { get; set; }
    [JsonPropertyName("avg_reorder_days")] public int AvgReorderDays { get; set; }
    [JsonPropertyName("last_order_at")] public string? LastOrderAt { get; set; }
    [JsonPropertyName("preferred_lang")] public string PreferredLang { get; set; } = "en";
    [JsonPropertyName("daysSinceLastOrder")] public int DaysSinceLastOrder { get; set; }
    [JsonPropertyName("suggestedCans")] public int SuggestedCans { get; set; }
}

public sealed class ChurnAlertItem
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("cans_held")] public int CansHeld { get; set; }
    [JsonPropertyName("avg_reorder_days")] public int AvgReorderDays { get; set; }
    [JsonPropertyName("last_order_at")] public string? LastOrderAt { get; set; }
    [JsonPropertyName("preferred_lang")] public string PreferredLang { get; set; } = "en";
    [JsonPropertyName("daysSinceLastOrder")] public int DaysSinceLastOrder { get; set; }
    [JsonPropertyName("risk")] public string Risk { get; set; } = "churn";
}

public sealed class RouteStopDto
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("order_code")] public string OrderCode { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("contact_phone")] public string ContactPhone { get; set; } = string.Empty;
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("landmark")] public string Landmark { get; set; } = string.Empty;
    [JsonPropertyName("can_size")] public string CanSize { get; set; } = string.Empty;
    [JsonPropertyName("can_count")] public int CanCount { get; set; }
    [JsonPropertyName("total_amount")] public double TotalAmount { get; set; }
    [JsonPropertyName("payment_mode")] public string PaymentMode { get; set; } = "cod";
    [JsonPropertyName("payment_status")] public string PaymentStatus { get; set; } = "pending";
    [JsonPropertyName("status")] public string Status { get; set; } = string.Empty;
    [JsonPropertyName("lat")] public double Lat { get; set; }
    [JsonPropertyName("lng")] public double Lng { get; set; }
    [JsonPropertyName("sequence")] public int Sequence { get; set; }
    [JsonPropertyName("distanceFromPrevKm")] public double DistanceFromPrevKm { get; set; }
    [JsonPropertyName("distanceFromStartKm")] public double DistanceFromStartKm { get; set; }
    [JsonPropertyName("order_source")] public string OrderSource { get; set; } = "website";
    [JsonPropertyName("eta")] public string Eta { get; set; } = string.Empty;
}

public sealed class AgentRoutePlanDto
{
    [JsonPropertyName("agentId")] public long AgentId { get; set; }
    [JsonPropertyName("agentName")] public string AgentName { get; set; } = string.Empty;
    [JsonPropertyName("vehicleInfo")] public string VehicleInfo { get; set; } = string.Empty;
    [JsonPropertyName("hubLat")] public double HubLat { get; set; }
    [JsonPropertyName("hubLng")] public double HubLng { get; set; }
    [JsonPropertyName("totalStops")] public int TotalStops { get; set; }
    [JsonPropertyName("totalCans")] public int TotalCans { get; set; }
    [JsonPropertyName("optimizedKm")] public double OptimizedKm { get; set; }
    [JsonPropertyName("unoptimizedKm")] public double UnoptimizedKm { get; set; }
    [JsonPropertyName("returnToDepotKm")] public double ReturnToDepotKm { get; set; }
    [JsonPropertyName("kmSaved")] public double KmSaved { get; set; }
    [JsonPropertyName("totalDurationMins")] public int TotalDurationMins { get; set; }
    [JsonPropertyName("tripsNeeded")] public int TripsNeeded { get; set; }
    [JsonPropertyName("algorithm")] public string Algorithm { get; set; } = "nearest-neighbor + 2-opt";
    [JsonPropertyName("stops")] public List<RouteStopDto> Stops { get; set; } = new();
}

public sealed class DepotSettingsDto
{
    [JsonPropertyName("name")] public string Name { get; set; } = "Central Water Depot";
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = "560038";
    [JsonPropertyName("lat")] public double Lat { get; set; } = 12.9784;
    [JsonPropertyName("lng")] public double Lng { get; set; } = 77.6408;
    [JsonPropertyName("shiftStartHour")] public int ShiftStartHour { get; set; } = 9;
    [JsonPropertyName("avgSpeedKmh")] public double AvgSpeedKmh { get; set; } = 22;
    [JsonPropertyName("stopServiceMins")] public int StopServiceMins { get; set; } = 6;
    [JsonPropertyName("vehicleCapacityCans")] public int VehicleCapacityCans { get; set; } = 40;
}

public sealed class ClusterOrderItemDto
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("order_code")] public string OrderCode { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("can_size")] public string CanSize { get; set; } = string.Empty;
    [JsonPropertyName("can_count")] public int CanCount { get; set; }
    [JsonPropertyName("preferred_time")] public string PreferredTime { get; set; } = string.Empty;
    [JsonPropertyName("status")] public string Status { get; set; } = string.Empty;
    [JsonPropertyName("assigned_agent_id")] public long? AssignedAgentId { get; set; }
}

public sealed class OrderClusterDto
{
    [JsonPropertyName("clusterId")] public string ClusterId { get; set; } = string.Empty;
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("mode")] public string Mode { get; set; } = "distance";
    [JsonPropertyName("orderIds")] public List<long> OrderIds { get; set; } = new();
    [JsonPropertyName("orderCodes")] public List<string> OrderCodes { get; set; } = new();
    [JsonPropertyName("orderCount")] public int OrderCount { get; set; }
    [JsonPropertyName("totalCans")] public int TotalCans { get; set; }
    [JsonPropertyName("areas")] public List<string> Areas { get; set; } = new();
    [JsonPropertyName("pincodes")] public List<string> Pincodes { get; set; } = new();
    [JsonPropertyName("centerLat")] public double CenterLat { get; set; }
    [JsonPropertyName("centerLng")] public double CenterLng { get; set; }
    [JsonPropertyName("estimatedRouteKm")] public double EstimatedRouteKm { get; set; }
    [JsonPropertyName("recommendedAgentId")] public long? RecommendedAgentId { get; set; }
    [JsonPropertyName("recommendedAgentName")] public string? RecommendedAgentName { get; set; }
    [JsonPropertyName("orders")] public List<ClusterOrderItemDto> Orders { get; set; } = new();
}

public sealed class RecentPhoneItem
{
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("last_at")] public string LastAt { get; set; } = string.Empty;
}

public sealed class CustomerUpsertInput
{
    public string WhatsappNumber { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string AreaName { get; set; } = string.Empty;
    public string Pincode { get; set; } = string.Empty;
    public string Landmark { get; set; } = string.Empty;
    public double? Lat { get; set; }
    public double? Lng { get; set; }
    public string PreferredLang { get; set; } = "en";
}

public sealed class CustomerAddressRequest
{
    [JsonPropertyName("label")] public string? Label { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("landmark")] public string? Landmark { get; set; }
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("is_default")] public bool? IsDefault { get; set; }
}

// --- Suppliers & Stock Management ---

public sealed class CreateSupplierRequest
{
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("contact_name")] public string? ContactName { get; set; }
    [JsonPropertyName("phone")] public string? Phone { get; set; }
    [JsonPropertyName("email")] public string? Email { get; set; }
    [JsonPropertyName("gst_number")] public string? GstNumber { get; set; }
    [JsonPropertyName("fssai_license")] public string? FssaiLicense { get; set; }
    [JsonPropertyName("payment_terms")] public string? PaymentTerms { get; set; }
    [JsonPropertyName("area_name")] public string? AreaName { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("notes")] public string? Notes { get; set; }
}

public sealed class CreateStockItemRequest
{
    [JsonPropertyName("sku")] public string? Sku { get; set; }
    [JsonPropertyName("item_name")] public string? ItemName { get; set; }
    [JsonPropertyName("category")] public string? Category { get; set; }
    [JsonPropertyName("unit")] public string? Unit { get; set; }
    [JsonPropertyName("is_returnable")] public bool? IsReturnable { get; set; }
    [JsonPropertyName("quantity_on_hand")] public int? QuantityOnHand { get; set; }
    [JsonPropertyName("empty_qty")] public int? EmptyQty { get; set; }
    [JsonPropertyName("damaged_qty")] public int? DamagedQty { get; set; }
    [JsonPropertyName("reorder_level")] public int? ReorderLevel { get; set; }
    [JsonPropertyName("unit_cost")] public double? UnitCost { get; set; }
    [JsonPropertyName("selling_price")] public double? SellingPrice { get; set; }
    [JsonPropertyName("batch_number")] public string? BatchNumber { get; set; }
    [JsonPropertyName("expiry_date")] public string? ExpiryDate { get; set; }
}

public sealed class AdjustStockRequest
{
    [JsonPropertyName("movement_type")] public string? MovementType { get; set; }
    [JsonPropertyName("quantity_delta")] public int QuantityDelta { get; set; }
    [JsonPropertyName("notes")] public string? Notes { get; set; }
}

public sealed class CreateSupplierOrderRequest
{
    [JsonPropertyName("po_type")] public string? PoType { get; set; }
    [JsonPropertyName("supplier_id")] public long SupplierId { get; set; }
    [JsonPropertyName("stock_item_id")] public long? StockItemId { get; set; }
    [JsonPropertyName("item_name")] public string? ItemName { get; set; }
    [JsonPropertyName("quantity")] public int Quantity { get; set; }
    [JsonPropertyName("empty_cans_sent")] public int? EmptyCansSent { get; set; }
    [JsonPropertyName("unit_cost")] public double UnitCost { get; set; }
    [JsonPropertyName("expected_date")] public string? ExpectedDate { get; set; }
    [JsonPropertyName("notes")] public string? Notes { get; set; }
}

public sealed class UpdateSupplierOrderStatusRequest
{
    [JsonPropertyName("status")] public string? Status { get; set; }
    [JsonPropertyName("batch_number")] public string? BatchNumber { get; set; }
    [JsonPropertyName("expiry_date")] public string? ExpiryDate { get; set; }
    [JsonPropertyName("damaged_qty")] public int? DamagedQty { get; set; }
    [JsonPropertyName("empty_cans_sent")] public int? EmptyCansSent { get; set; }
    [JsonPropertyName("qc_status")] public string? QcStatus { get; set; }
}

public sealed class StockSummary
{
    [JsonPropertyName("totalSkus")] public long TotalSkus { get; set; }
    [JsonPropertyName("totalUnits")] public long TotalUnits { get; set; }
    [JsonPropertyName("committedCans")] public long CommittedCans { get; set; }
    [JsonPropertyName("actualAvailableUnits")] public long ActualAvailableUnits { get; set; }
    [JsonPropertyName("totalDepotPhysical")] public long TotalDepotPhysical { get; set; }
    [JsonPropertyName("totalEmptyCans")] public long TotalEmptyCans { get; set; }
    [JsonPropertyName("totalDamagedCans")] public long TotalDamagedCans { get; set; }
    [JsonPropertyName("cansWithCustomers")] public long CansWithCustomers { get; set; }
    [JsonPropertyName("lowStockCount")] public long LowStockCount { get; set; }
    [JsonPropertyName("expiringSoonCount")] public long ExpiringSoonCount { get; set; }
    [JsonPropertyName("totalValuation")] public double TotalValuation { get; set; }
}
