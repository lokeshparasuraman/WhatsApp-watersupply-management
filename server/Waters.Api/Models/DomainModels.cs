using System.Text.Json.Serialization;

namespace Waters.Api.Models;

public static class OrderStatuses
{
    public const string OrderMade = "order_made";
    public const string Picked = "picked";
    public const string InTransit = "in_transit";
    public const string OutForDelivery = "out_for_delivery";
    public const string Delivered = "delivered";
    public const string Failed = "failed";
    public const string Cancelled = "cancelled";

    public static readonly HashSet<string> Valid = new(StringComparer.Ordinal)
    {
        OrderMade, Picked, InTransit, OutForDelivery, Delivered, Failed, Cancelled
    };

    public static readonly string[] Active =
    {
        OrderMade, Picked, InTransit, OutForDelivery
    };

    public static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        [OrderMade] = "Order Made",
        [Picked] = "Picked Up",
        [InTransit] = "In Transit",
        [OutForDelivery] = "Out for Delivery",
        [Delivered] = "Delivered",
        [Failed] = "Not Delivered",
        [Cancelled] = "Cancelled"
    };
}

public sealed class OrderRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("order_code")] public string OrderCode { get; set; } = string.Empty;
    [JsonPropertyName("order_type")] public string OrderType { get; set; } = "home";
    [JsonPropertyName("customer_id")] public long? CustomerId { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("contact_phone")] public string ContactPhone { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonIgnore] public string? AddressLabel { get; set; }
    [JsonPropertyName("can_size")] public string CanSize { get; set; } = "20L Can";
    [JsonPropertyName("can_count")] public int CanCount { get; set; }
    [JsonPropertyName("festival_name")] public string? FestivalName { get; set; }
    [JsonPropertyName("people_count")] public int? PeopleCount { get; set; }
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("landmark")] public string Landmark { get; set; } = string.Empty;
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("preferred_date")] public string PreferredDate { get; set; } = string.Empty;
    [JsonPropertyName("preferred_time")] public string PreferredTime { get; set; } = string.Empty;
    [JsonPropertyName("status")] public string Status { get; set; } = OrderStatuses.OrderMade;
    [JsonPropertyName("assigned_agent_id")] public long? AssignedAgentId { get; set; }
    [JsonPropertyName("assignment_method")] public string? AssignmentMethod { get; set; }
    [JsonPropertyName("agent_name")] public string? AgentName { get; set; }
    [JsonPropertyName("agent_phone")] public string? AgentPhone { get; set; }
    [JsonPropertyName("agent_vehicle")] public string? AgentVehicle { get; set; }
    [JsonPropertyName("booked_at")] public string BookedAt { get; set; } = string.Empty;
    [JsonPropertyName("updated_at")] public string UpdatedAt { get; set; } = string.Empty;
    [JsonPropertyName("delivered_at")] public string? DeliveredAt { get; set; }
    [JsonPropertyName("unit_price")] public double UnitPrice { get; set; }
    [JsonPropertyName("total_amount")] public double TotalAmount { get; set; }
    [JsonPropertyName("payment_mode")] public string PaymentMode { get; set; } = "cod";
    [JsonPropertyName("payment_status")] public string PaymentStatus { get; set; } = "pending";
    [JsonPropertyName("empty_cans_returned")] public int EmptyCansReturned { get; set; }
    [JsonPropertyName("cash_collected")] public double CashCollected { get; set; }
    [JsonPropertyName("eta_time")] public string? EtaTime { get; set; }
    [JsonPropertyName("route_sequence")] public int? RouteSequence { get; set; }
    [JsonPropertyName("failure_reason")] public string? FailureReason { get; set; }
    [JsonPropertyName("invoice_number")] public string? InvoiceNumber { get; set; }
    [JsonPropertyName("order_source")] public string OrderSource { get; set; } = "website";
}

public sealed class DeliveryAgentRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("phone")] public string Phone { get; set; } = string.Empty;
    [JsonPropertyName("areas")] public List<string> Areas { get; set; } = new();
    [JsonPropertyName("pincodes")] public List<string> Pincodes { get; set; } = new();
    [JsonPropertyName("hub_lat")] public double HubLat { get; set; }
    [JsonPropertyName("hub_lng")] public double HubLng { get; set; }
    [JsonPropertyName("active")] public int Active { get; set; } = 1;
    [JsonPropertyName("vehicle_info")] public string VehicleInfo { get; set; } = "Mini Van";
    [JsonPropertyName("pending_today")] public int PendingToday { get; set; }
    [JsonPropertyName("delivered_today")] public int DeliveredToday { get; set; }
    [JsonPropertyName("total_active")] public int TotalActive { get; set; }
}

public sealed class CustomerAlertRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonIgnore] public string? AddressLabel { get; set; }
    [JsonPropertyName("order_code")] public string? OrderCode { get; set; }
    [JsonPropertyName("message")] public string Message { get; set; } = string.Empty;
    [JsonPropertyName("reply")] public string? Reply { get; set; }
    [JsonPropertyName("status")] public string Status { get; set; } = "open";
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
    [JsonPropertyName("resolved_at")] public string? ResolvedAt { get; set; }
}

public sealed class WhatsAppMessageRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("direction")] public string Direction { get; set; } = "outbound";
    [JsonPropertyName("body")] public string Body { get; set; } = string.Empty;
    [JsonPropertyName("message_type")] public string MessageType { get; set; } = "chat";
    [JsonPropertyName("order_code")] public string? OrderCode { get; set; }
    [JsonPropertyName("meta_message_id")] public string? MetaMessageId { get; set; }
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class ChatSessionRecord
{
    public string WhatsappNumber { get; set; } = string.Empty;
    public string State { get; set; } = "MENU";
    public string DraftJson { get; set; } = "{}";
    public string UpdatedAt { get; set; } = string.Empty;
}

public sealed class CustomerRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("landmark")] public string Landmark { get; set; } = string.Empty;
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("wallet_balance")] public double WalletBalance { get; set; }
    [JsonPropertyName("credit_due")] public double CreditDue { get; set; }
    [JsonPropertyName("cans_delivered_total")] public int CansDeliveredTotal { get; set; }
    [JsonPropertyName("cans_returned_total")] public int CansReturnedTotal { get; set; }
    [JsonPropertyName("cans_held")] public int CansHeld { get; set; }
    [JsonPropertyName("deposit_amount")] public double DepositAmount { get; set; }
    [JsonPropertyName("avg_reorder_days")] public int AvgReorderDays { get; set; } = 4;
    [JsonPropertyName("last_order_at")] public string? LastOrderAt { get; set; }
    [JsonPropertyName("preferred_lang")] public string PreferredLang { get; set; } = "en";
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class CustomerAddressRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("customer_id")] public long CustomerId { get; set; }
    [JsonPropertyName("label")] public string Label { get; set; } = "Home";
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("landmark")] public string Landmark { get; set; } = string.Empty;
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("is_default")] public bool IsDefault { get; set; }
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
    [JsonPropertyName("updated_at")] public string UpdatedAt { get; set; } = string.Empty;
}

public sealed class SubscriptionRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonIgnore] public string? AddressLabel { get; set; }
    [JsonPropertyName("can_size")] public string CanSize { get; set; } = "20L Can";
    [JsonPropertyName("can_count")] public int CanCount { get; set; } = 2;
    [JsonPropertyName("frequency")] public string Frequency { get; set; } = "alternate";
    [JsonPropertyName("preferred_time")] public string PreferredTime { get; set; } = "09:00 AM - 11:00 AM";
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("landmark")] public string Landmark { get; set; } = string.Empty;
    [JsonPropertyName("payment_mode")] public string PaymentMode { get; set; } = "wallet";
    [JsonPropertyName("active")] public int Active { get; set; } = 1;
    [JsonPropertyName("next_delivery_date")] public string NextDeliveryDate { get; set; } = string.Empty;
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class LeadRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("phone")] public string Phone { get; set; } = string.Empty;
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("pincode")] public string Pincode { get; set; } = string.Empty;
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("source")] public string Source { get; set; } = "field_agent";
    [JsonPropertyName("status")] public string Status { get; set; } = "new";
    [JsonPropertyName("notes")] public string Notes { get; set; } = string.Empty;
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class PaymentTransactionRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("order_code")] public string? OrderCode { get; set; }
    [JsonPropertyName("whatsapp_number")] public string WhatsappNumber { get; set; } = string.Empty;
    [JsonPropertyName("customer_name")] public string CustomerName { get; set; } = string.Empty;
    [JsonIgnore] public string? AddressLabel { get; set; }
    [JsonPropertyName("amount")] public double Amount { get; set; }
    [JsonPropertyName("payment_mode")] public string PaymentMode { get; set; } = "cod";
    [JsonPropertyName("tx_type")] public string TxType { get; set; } = "order_payment";
    [JsonPropertyName("status")] public string Status { get; set; } = "paid";
    [JsonPropertyName("collected_by_agent_id")] public long? CollectedByAgentId { get; set; }
    [JsonPropertyName("agent_name")] public string? AgentName { get; set; }
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class AgentOtpRecord
{
    public string Phone { get; set; } = string.Empty;
    public string OtpHash { get; set; } = string.Empty;
    public int FailedAttempts { get; set; }
    public DateTimeOffset? LockedUntil { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class SupplierRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("contact_name")] public string ContactName { get; set; } = string.Empty;
    [JsonPropertyName("phone")] public string Phone { get; set; } = string.Empty;
    [JsonPropertyName("email")] public string Email { get; set; } = string.Empty;
    [JsonPropertyName("gst_number")] public string GstNumber { get; set; } = string.Empty;
    [JsonPropertyName("fssai_license")] public string FssaiLicense { get; set; } = string.Empty;
    [JsonPropertyName("payment_terms")] public string PaymentTerms { get; set; } = "Net 7";
    [JsonPropertyName("area_name")] public string AreaName { get; set; } = string.Empty;
    [JsonPropertyName("address")] public string Address { get; set; } = string.Empty;
    [JsonPropertyName("notes")] public string Notes { get; set; } = string.Empty;
    [JsonPropertyName("active")] public int Active { get; set; } = 1;
    [JsonPropertyName("total_orders")] public long TotalOrders { get; set; }
    [JsonPropertyName("total_spend")] public double TotalSpend { get; set; }
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}

public sealed class StockItemRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("sku")] public string Sku { get; set; } = string.Empty;
    [JsonPropertyName("item_name")] public string ItemName { get; set; } = string.Empty;
    [JsonPropertyName("category")] public string Category { get; set; } = "filled_cans";
    [JsonPropertyName("unit")] public string Unit { get; set; } = "cans";
    [JsonPropertyName("is_returnable")] public bool IsReturnable { get; set; } = true;
    [JsonPropertyName("quantity_on_hand")] public int QuantityOnHand { get; set; }
    [JsonPropertyName("empty_qty")] public int EmptyQty { get; set; }
    [JsonPropertyName("damaged_qty")] public int DamagedQty { get; set; }
    [JsonPropertyName("reorder_level")] public int ReorderLevel { get; set; }
    [JsonPropertyName("unit_cost")] public double UnitCost { get; set; }
    [JsonPropertyName("selling_price")] public double SellingPrice { get; set; }
    [JsonPropertyName("batch_number")] public string BatchNumber { get; set; } = string.Empty;
    [JsonPropertyName("expiry_date")] public string ExpiryDate { get; set; } = string.Empty;
    [JsonPropertyName("updated_at")] public string UpdatedAt { get; set; } = string.Empty;
}

public sealed class SupplierOrderRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("po_code")] public string PoCode { get; set; } = string.Empty;
    [JsonPropertyName("po_type")] public string PoType { get; set; } = "refill_exchange";
    [JsonPropertyName("supplier_id")] public long SupplierId { get; set; }
    [JsonPropertyName("supplier_name")] public string SupplierName { get; set; } = string.Empty;
    [JsonPropertyName("supplier_phone")] public string SupplierPhone { get; set; } = string.Empty;
    [JsonPropertyName("stock_item_id")] public long? StockItemId { get; set; }
    [JsonPropertyName("item_name")] public string ItemName { get; set; } = string.Empty;
    [JsonPropertyName("quantity")] public int Quantity { get; set; }
    [JsonPropertyName("empty_cans_sent")] public int EmptyCansSent { get; set; }
    [JsonPropertyName("damaged_qty")] public int DamagedQty { get; set; }
    [JsonPropertyName("unit_cost")] public double UnitCost { get; set; }
    [JsonPropertyName("total_cost")] public double TotalCost { get; set; }
    [JsonPropertyName("status")] public string Status { get; set; } = "ordered";
    [JsonPropertyName("qc_status")] public string QcStatus { get; set; } = "pending";
    [JsonPropertyName("batch_number")] public string BatchNumber { get; set; } = string.Empty;
    [JsonPropertyName("expiry_date")] public string ExpiryDate { get; set; } = string.Empty;
    [JsonPropertyName("expected_date")] public string ExpectedDate { get; set; } = string.Empty;
    [JsonPropertyName("notes")] public string Notes { get; set; } = string.Empty;
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
    [JsonPropertyName("received_at")] public string? ReceivedAt { get; set; }
}

public sealed class StockMovementRecord
{
    [JsonPropertyName("id")] public long Id { get; set; }
    [JsonPropertyName("stock_item_id")] public long StockItemId { get; set; }
    [JsonPropertyName("item_name")] public string ItemName { get; set; } = string.Empty;
    [JsonPropertyName("movement_type")] public string MovementType { get; set; } = "restock";
    [JsonPropertyName("quantity_delta")] public int QuantityDelta { get; set; }
    [JsonPropertyName("reference_code")] public string? ReferenceCode { get; set; }
    [JsonPropertyName("notes")] public string Notes { get; set; } = string.Empty;
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = string.Empty;
}
