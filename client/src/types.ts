export type OrderStatus =
  | 'order_made'
  | 'picked'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'cancelled';
export type AssignmentMethod = 'manual' | 'distance' | 'pincode' | 'area';
export type OrderSource = 'website' | 'whatsapp' | 'phone' | 'subscription';

export interface Order {
  id: number;
  order_code: string;
  order_type: 'home' | 'commercial';
  order_source?: OrderSource;
  whatsapp_number: string;
  contact_phone: string;
  customer_name: string;
  can_size: string;
  can_count: number;
  festival_name: string | null;
  people_count: number | null;
  address: string;
  area_name: string;
  pincode: string;
  landmark: string;
  lat: number | null;
  lng: number | null;
  preferred_date: string;
  preferred_time: string;
  status: OrderStatus;
  assigned_agent_id: number | null;
  assignment_method: AssignmentMethod | null;
  agent_name?: string | null;
  agent_phone?: string | null;
  agent_vehicle?: string | null;
  booked_at: string;
  updated_at: string;
  delivered_at: string | null;
  unit_price: number;
  total_amount: number;
  payment_mode: string;
  payment_status: string;
  empty_cans_returned: number;
  cash_collected: number;
  eta_time: string | null;
  route_sequence: number | null;
  failure_reason: string | null;
  invoice_number: string | null;
}

export interface DeliveryAgent {
  id: number;
  name: string;
  phone: string;
  areas: string[];
  pincodes: string[];
  hub_lat: number;
  hub_lng: number;
  active: number;
  vehicle_info: string;
  pending_today: number;
  delivered_today: number;
  total_active: number;
}

export interface OrderStats {
  total: number;
  activeNow: number;
  unassigned: number;
  assigned?: number;
  orderMade: number;
  picked: number;
  inTransit: number;
  outForDelivery: number;
  delivered: number;
  cancelledOrders: number;
  homeOrders: number;
  commercialOrders: number;
  openAlerts: number;
  queryTimeMs: number;
}

export interface CustomerAlert {
  id: number;
  whatsapp_number: string;
  customer_name: string;
  order_code: string | null;
  message: string;
  reply: string | null;
  status: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

export interface CustomerRecord {
  id: number;
  whatsapp_number: string;
  name: string;
  address: string;
  area_name: string;
  pincode: string;
  landmark: string;
  wallet_balance: number;
  credit_due: number;
  cans_delivered_total: number;
  cans_returned_total: number;
  cans_held: number;
  deposit_amount: number;
  avg_reorder_days: number;
  last_order_at: string | null;
  preferred_lang: string;
}

export interface CustomerAddressRecord {
  id: number;
  customer_id: number;
  label: string;
  address: string;
  area_name: string;
  pincode: string;
  landmark: string;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionRecord {
  id: number;
  whatsapp_number: string;
  customer_name: string;
  can_size: string;
  can_count: number;
  frequency: 'daily' | 'alternate' | 'weekly';
  preferred_time: string;
  address: string;
  area_name: string;
  pincode: string;
  payment_mode: string;
  active: number;
  next_delivery_date: string;
}

export interface LeadRecord {
  id: number;
  name: string;
  phone: string;
  area_name: string;
  pincode: string;
  address: string;
  lat: number | null;
  lng: number | null;
  status: 'new' | 'invited' | 'converted';
  notes: string;
  created_at: string;
}

export interface PaymentTransaction {
  id: number;
  order_code: string | null;
  whatsapp_number: string;
  customer_name: string;
  amount: number;
  payment_mode: string;
  tx_type: string;
  status: string;
  agent_name?: string | null;
  created_at: string;
}

export interface SupplierRecord {
  id: number;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  gst_number: string;
  fssai_license: string;
  payment_terms: string;
  area_name: string;
  address: string;
  notes: string;
  active: number;
  total_orders: number;
  total_spend: number;
  created_at: string;
}

export interface StockItemRecord {
  id: number;
  sku: string;
  item_name: string;
  category: 'filled_cans' | 'empty_cans' | 'jars' | 'cases' | 'accessories';
  unit: string;
  is_returnable: boolean;
  quantity_on_hand: number;
  empty_qty: number;
  damaged_qty: number;
  reorder_level: number;
  unit_cost: number;
  selling_price: number;
  batch_number: string;
  expiry_date: string;
  updated_at: string;
}

export interface StockMovementRecord {
  id: number;
  stock_item_id: number;
  item_name: string;
  movement_type: 'restock' | 'dispatch' | 'return' | 'damaged' | 'adjustment';
  quantity_delta: number;
  reference_code: string | null;
  notes: string;
  created_at: string;
}

export interface SupplierOrderRecord {
  id: number;
  po_code: string;
  po_type: 'refill_exchange' | 'new_purchase';
  supplier_id: number;
  supplier_name: string;
  supplier_phone: string;
  stock_item_id: number | null;
  item_name: string;
  quantity: number;
  empty_cans_sent: number;
  damaged_qty: number;
  unit_cost: number;
  total_cost: number;
  status: 'ordered' | 'in_transit' | 'received' | 'cancelled';
  qc_status: 'pending' | 'passed' | 'partial' | 'rejected';
  batch_number: string;
  expiry_date: string;
  expected_date: string;
  notes: string;
  created_at: string;
  received_at: string | null;
}

export interface DepotSettings {
  name: string;
  address: string;
  pincode: string;
  lat: number;
  lng: number;
  shiftStartHour: number;
  avgSpeedKmh: number;
  stopServiceMins: number;
  vehicleCapacityCans: number;
}

export interface AgentRoutePlan {
  agentId: number;
  agentName: string;
  vehicleInfo: string;
  totalStops: number;
  totalCans: number;
  optimizedKm: number;
  unoptimizedKm: number;
  returnToDepotKm?: number;
  kmSaved: number;
  totalDurationMins?: number;
  tripsNeeded?: number;
  algorithm?: string;
  stops: Array<{
    id: number;
    order_code: string;
    customer_name: string;
    contact_phone: string;
    address: string;
    area_name: string;
    pincode: string;
    can_size: string;
    can_count: number;
    total_amount: number;
    payment_mode: string;
    status: string;
    sequence: number;
    distanceFromPrevKm: number;
    distanceFromStartKm?: number;
    order_source?: OrderSource;
    eta: string;
  }>;
}

export interface OrderCluster {
  clusterId: string;
  label: string;
  mode: 'area' | 'distance';
  orderIds: number[];
  orderCodes: string[];
  orderCount: number;
  totalCans: number;
  areas: string[];
  pincodes: string[];
  centerLat: number;
  centerLng: number;
  estimatedRouteKm: number;
  recommendedAgentId: number | null;
  recommendedAgentName: string | null;
  orders: Array<{
    id: number;
    order_code: string;
    customer_name: string;
    area_name: string;
    pincode: string;
    can_size: string;
    can_count: number;
    preferred_time: string;
    status: string;
    assigned_agent_id: number | null;
  }>;
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  order_made: 'Order Made',
  picked: 'Picked',
  in_transit: 'In Transit',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  failed: 'Not Delivered',
  cancelled: 'Cancelled',
};
