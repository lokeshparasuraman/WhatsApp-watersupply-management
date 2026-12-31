import type {
  AgentRoutePlan,
  AssignmentMethod,
  CustomerAlert,
  CustomerRecord,
  DeliveryAgent,
  LeadRecord,
  Order,
  OrderCluster,
  OrderStats,
  OrderStatus,
  PaymentTransaction,
  StockItemRecord,
  StockMovementRecord,
  SubscriptionRecord,
  SupplierOrderRecord,
  SupplierRecord,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json() as Promise<T>;
}

export const api = {
  getOrders(params: {
    page?: number;
    limit?: number;
    sortBy?: 'booked_at' | 'order_code' | 'preferred_date';
    sortDir?: 'asc' | 'desc';
    status?: string;
    orderType?: string;
    orderSource?: string;
    unassignedOnly?: boolean;
    assignedOnly?: boolean;
    activeOnly?: boolean;
    phone?: string;
    search?: string;
  }) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    });
    return request<{
      data: Order[];
      meta: { total: number; page: number; limit: number; totalPages: number; queryTimeMs: number };
    }>(`/api/orders?${qs.toString()}`);
  },

  createOrder(payload: {
    order_type: 'home' | 'commercial';
    customer_name: string;
    whatsapp_number: string;
    contact_phone?: string;
    can_size: string;
    can_count: number;
    festival_name?: string;
    people_count?: number;
    address: string;
    address_label?: string;
    area_name: string;
    pincode: string;
    landmark?: string;
    preferred_date: string;
    preferred_time: string;
    payment_mode: string;
    order_source?: 'website' | 'whatsapp' | 'phone' | 'subscription';
  }) {
    return request<{ id: number; order_code: string; invoice_number: string; total_amount: number }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateOrder(
    orderId: number,
    payload: Partial<{
      order_type: 'home' | 'commercial';
      customer_name: string;
      contact_phone: string;
      can_size: string;
      can_count: number;
      festival_name: string | null;
      people_count: number | null;
      address: string;
      area_name: string;
      pincode: string;
      landmark: string;
      preferred_date: string;
      preferred_time: string;
      payment_mode: string;
    }>
  ) {
    return request<{ data: Order }>(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  cancelOrder(orderId: number, reason?: string) {
    return request<{ id: number; order_code: string; status: 'cancelled'; whatsappNotified: boolean }>(
      `/api/orders/${orderId}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  deleteOrder(orderId: number) {
    return request<{ deleted: boolean; id: number; order_code: string }>(`/api/orders/${orderId}`, {
      method: 'DELETE',
    });
  },

  deleteAllOrders(scope: 'all' | 'cancelled' = 'all') {
    return request<{ deleted: boolean; scope: string; deletedCount: number }>(
      `/api/orders?scope=${scope}`,
      { method: 'DELETE' }
    );
  },

  getStats() {
    return request<OrderStats>('/api/orders/stats');
  },

  getRevenue(period: 'day' | 'week' | 'month' | 'year' = 'day') {
    return request<{
      period: 'day' | 'month' | 'year';
      summary: {
        todayRevenue: number;
        todayOrders: number;
        monthRevenue: number;
        monthOrders: number;
        yearRevenue: number;
        yearOrders: number;
        paidRevenue: number;
        pendingRevenue: number;
        totalCansSold: number;
        avgOrderValue: number;
        collectionRatePct: number;
        procurementSpend: number;
        estimatedGrossProfit: number;
        grossMarginPct: number;
        deliveredRatePct: number;
      };
      series: Array<{
        bucket: string;
        orders: number;
        cans: number;
        revenue: number;
        paidRevenue: number;
        cost: number;
        profit: number;
      }>;
      profitLedger: Array<{
        orderCode: string;
        customerName: string;
        canCount: number;
        revenue: number;
        cost: number;
        profit: number;
        paymentMode: string;
        paymentStatus: string;
        bookedAt: string;
        paidAt: string | null;
      }>;
      channelSplit: Array<{ label: string; orders: number; cans: number; revenue: number; sharePct: number }>;
      skuBreakdown: Array<{ label: string; orders: number; cans: number; revenue: number; sharePct: number }>;
      paymentBreakdown: Array<{ label: string; orders: number; cans: number; revenue: number; sharePct: number }>;
      topZones: Array<{ areaName: string; pincode: string; orders: number; cans: number; revenue: number }>;
      queryTimeMs: number;
    }>(`/api/orders/revenue?period=${period}`);
  },

  assignOrder(orderId: number, method: AssignmentMethod, agentId?: number) {
    return request<{ orderId: number; agentId: number; agentName: string; method: AssignmentMethod; reason: string }>(
      `/api/orders/${orderId}/assign`,
      {
        method: 'POST',
        body: JSON.stringify({ method, agentId }),
      }
    );
  },

  bulkAssign(method: Exclude<AssignmentMethod, 'manual'>, limit = 500) {
    return request<{ assignedCount: number; method: AssignmentMethod }>('/api/orders/bulk-assign', {
      method: 'POST',
      body: JSON.stringify({ method, limit }),
    });
  },

  getOrderClusters(params: { mode: 'area' | 'distance'; radiusKm?: number; date?: string; includeAssigned?: boolean }) {
    const qs = new URLSearchParams();
    qs.set('mode', params.mode);
    if (params.radiusKm) qs.set('radiusKm', String(params.radiusKm));
    if (params.date) qs.set('date', params.date);
    if (params.includeAssigned) qs.set('includeAssigned', 'true');
    return request<{ mode: 'area' | 'distance'; radiusKm: number; clusters: OrderCluster[] }>(
      `/api/orders/clusters?${qs.toString()}`
    );
  },

  assignOrderCluster(orderIds: number[], agentId: number, method: AssignmentMethod = 'distance') {
    return request<{ assignedCount: number; agentId: number; agentName: string }>('/api/orders/clusters/assign', {
      method: 'POST',
      body: JSON.stringify({ orderIds, agentId, method }),
    });
  },

  updateOrderStatus(
    orderId: number,
    status: OrderStatus,
    extra?: { emptyCansReturned?: number; cashCollected?: number; failureReason?: string }
  ) {
    return request<{ id: number; order_code: string; status: OrderStatus; whatsappNotified: boolean }>(
      `/api/orders/${orderId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, ...extra }),
      }
    );
  },

  updateOrderEmptyReturns(orderId: number, emptyCansReturned: number) {
    return request<{
      id: number;
      order_code: string;
      empty_cans_returned: number;
      cans_held?: number | null;
      whatsappNotified: boolean;
    }>(`/api/orders/${orderId}/empty-returns`, {
      method: 'PATCH',
      body: JSON.stringify({ emptyCansReturned }),
    });
  },

  getChatbotSettings() {
    return request<{ data: import('./components/ChatbotEditorPanel').ChatbotConfig; previewMainMenu: string }>(
      '/api/chatbot/settings'
    );
  },

  saveChatbotSettings(payload: import('./components/ChatbotEditorPanel').ChatbotConfig) {
    return request<{ data: import('./components/ChatbotEditorPanel').ChatbotConfig; previewMainMenu: string }>(
      '/api/chatbot/settings',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },

  resetChatbotSettings() {
    return request<{ data: import('./components/ChatbotEditorPanel').ChatbotConfig; previewMainMenu: string }>(
      '/api/chatbot/settings/reset',
      { method: 'POST' }
    );
  },

  updateOrderPayment(
    orderId: number,
    payload: { paymentStatus: 'paid' | 'pending'; paymentMode?: 'cod' | 'upi' | 'wallet' | 'credit'; amount?: number }
  ) {
    return request<{
      id: number;
      order_code: string;
      payment_status: 'paid' | 'pending';
      payment_mode: 'cod' | 'upi' | 'wallet' | 'credit';
      cash_collected: number;
    }>(`/api/orders/${orderId}/payment`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  rescheduleOrder(
    orderId: number,
    payload: { preferredDate: string; preferredTime?: string; reason?: string }
  ) {
    return request<{
      id: number;
      order_code: string;
      preferred_date: string;
      preferred_time: string;
      status: OrderStatus;
      failure_reason: string;
    }>(`/api/orders/${orderId}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getAgents(date?: string) {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return request<{ data: DeliveryAgent[] }>(`/api/agents${qs}`);
  },

  getAgentOrders(agentId: number, date?: string, allDates = false, preferAgentToken = false) {
    const qs = new URLSearchParams();
    if (date) qs.set('date', date);
    if (allDates) qs.set('allDates', 'true');
    let token = '';
    try {
      const agentToken = localStorage.getItem('waters_delivery_token') || '';
      const adminToken = localStorage.getItem('waters_admin_token') || '';
      token = preferAgentToken ? (agentToken || adminToken) : (adminToken || agentToken);
    } catch {
      // Ignore storage access errors
    }
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    return request<{ data: Order[] }>(`/api/agents/${agentId}/orders?${qs.toString()}`, { headers });
  },

  loginAgentPassword(phone: string, password: string) {
    return request<{ token: string; agent: DeliveryAgent }>('/api/agents/auth/login-password', {
      method: 'POST',
      body: JSON.stringify({ phone, password }),
    });
  },

  getManageAgents() {
    return request<{
      data: Array<{
        id: number;
        name: string;
        phone: string;
        areas: string[];
        pincodes: string[];
        vehicle_info: string;
        vehicle_gps_device_id?: string | null;
        current_lat?: number | null;
        current_lng?: number | null;
        location_source?: string | null;
        location_updated_at?: string | null;
        active: number;
        has_password: boolean;
        pending_active: number;
        total_delivered: number;
      }>;
    }>('/api/agents/manage');
  },

  createAgent(payload: {
    name: string;
    phone: string;
    vehicleInfo?: string;
    vehicleGpsDeviceId?: string;
    areas?: string[];
    pincodes?: string[];
    password?: string;
  }) {
    return request<{ id: number; phone: string; has_password: boolean }>('/api/agents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAgent(
    id: number,
    payload: {
      name: string;
      phone: string;
      vehicleInfo?: string;
      vehicleGpsDeviceId?: string;
      areas?: string[];
      pincodes?: string[];
    }
  ) {
    return request<{ id: number; name: string; phone: string; vehicle_info: string }>(`/api/agents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateMyLocation(
    token: string,
    payload: { lat: number; lng: number; speedKmh?: number | null; heading?: number | null }
  ) {
    return request<{ ok: boolean; source: string; updatedAt: string }>('/api/agents/me/location', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  },

  toggleAgentActive(id: number) {
    return request<{ id: number; active: number }>(`/api/agents/${id}/toggle`, {
      method: 'PATCH',
    });
  },

  deleteAgent(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/agents/${id}`, {
      method: 'DELETE',
    });
  },

  getAgentMe(token: string) {
    return request<{ agent: DeliveryAgent }>('/api/agents/auth/me', {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  },

  logoutAgent(token: string) {
    return request<{ ok: boolean }>('/api/agents/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  },

  // --- Admin / Owner Authentication ---
  getAdminAuthStatus() {
    return request<{ configured: boolean }>('/api/admin/auth/status');
  },

  adminSetup(payload: { username: string; password: string; displayName?: string }) {
    return request<{ token: string; admin: { id: number; username: string; displayName: string } }>(
      '/api/admin/auth/setup',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  adminLogin(payload: { username: string; password: string }) {
    return request<{ token: string; admin: { id: number; username: string; displayName: string } }>(
      '/api/admin/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  getAdminMe(token: string) {
    return request<{ admin: { id: number; username: string; displayName: string } }>('/api/admin/auth/me', {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  },

  adminLogout(token: string) {
    return request<{ ok: boolean }>('/api/admin/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  },

  getAlerts(status?: string) {
    const qs = status ? `?status=${status}` : '';
    return request<{ data: CustomerAlert[] }>(`/api/alerts${qs}`);
  },

  replyAlert(alertId: number, reply: string) {
    return request<{ id: number; status: string; reply: string }>(`/api/alerts/${alertId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ reply }),
    });
  },

  // --- Waters Business Modules ---
  getCustomers(search = '') {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return request<{
      data: CustomerRecord[];
      summary: {
        totalCustomers: number;
        totalCansOut: number;
        totalDeposits: number;
        totalWalletFloat: number;
        totalCreditDue: number;
        highCanAlerts: number;
      };
    }>(`/api/customers${qs}`);
  },

  topupWallet(customerId: number, amount: number) {
    return request<{ id: number; newBalance: number }>(`/api/customers/${customerId}/wallet`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    });
  },

  recordCanReturn(customerId: number, returnedCans: number, depositDelta = 0) {
    return request<{ id: number; cans_held: number }>(`/api/customers/${customerId}/cans`, {
      method: 'POST',
      body: JSON.stringify({ returnedCans, depositDelta }),
    });
  },

  getCustomerAddresses(customerId: number) {
    return request<{ data: import('./types').CustomerAddressRecord[] }>(`/api/customers/${customerId}/addresses`);
  },

  getCustomerAddressesByPhone(phone: string) {
    return request<{ customer: CustomerRecord | null; data: import('./types').CustomerAddressRecord[] }>(
      `/api/customers/by-phone/${encodeURIComponent(phone)}/addresses`
    );
  },

  addCustomerAddress(
    customerId: number,
    payload: {
      label: string;
      address: string;
      area_name: string;
      pincode: string;
      landmark?: string;
      is_default?: boolean;
    }
  ) {
    return request<{ address: import('./types').CustomerAddressRecord }>(`/api/customers/${customerId}/addresses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  setDefaultCustomerAddress(customerId: number, addressId: number) {
    return request<{ updated: boolean; addressId: number }>(`/api/customers/${customerId}/addresses/${addressId}/default`, {
      method: 'POST',
    });
  },

  deleteCustomerAddress(customerId: number, addressId: number) {
    return request<{ deleted: boolean; addressId: number }>(`/api/customers/${customerId}/addresses/${addressId}`, {
      method: 'DELETE',
    });
  },

  getSubscriptions() {
    return request<{ data: SubscriptionRecord[] }>('/api/subscriptions');
  },

  createSubscription(payload: {
    whatsapp_number: string;
    customer_name: string;
    can_size: string;
    can_count: number;
    frequency: 'daily' | 'alternate' | 'weekly';
    preferred_time: string;
    address: string;
    area_name: string;
    pincode: string;
    landmark?: string;
    payment_mode: string;
  }) {
    return request<{ id: number; next_delivery_date: string }>('/api/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPublicCatalog() {
    return request<{
      products: Array<{
        id: string;
        canSize: string;
        title: string;
        volumeBadge: string;
        packBadge: string;
        category: string;
        isReturnable: boolean;
        price: number;
        inStock: boolean;
      }>;
      zones: Array<{ area: string; pincode: string }>;
    }>('/api/public/catalog');
  },

  async lookupPincode(pincode: string) {
    const clean = pincode.replace(/\D/g, '').slice(0, 6);
    try {
      return await request<{
        pincode: string;
        area: string;
        city: string;
        state: string;
        areas: string[];
        serviceable: boolean;
        deliveryFee: number;
        minOrderQty: number;
        source: string;
      }>(`/api/public/pincode/${encodeURIComponent(clean)}`);
    } catch {
      // Seamless direct fallback to free India Post API if backend route is unavailable
      const resp = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(clean)}`);
      if (!resp.ok) throw new Error('Pincode lookup unavailable');
      const json = (await resp.json()) as Array<{
        Status?: string;
        PostOffice?: Array<{ Name?: string; District?: string; State?: string; BranchType?: string }>;
      }>;
      const first = json?.[0];
      const list = first?.PostOffice ?? [];
      if (first?.Status !== 'Success' || list.length === 0) {
        throw new Error('Pincode not found');
      }
      const mainPo = list.find(
        (po) => po.BranchType?.includes('Sub Post Office') || po.BranchType?.includes('Head Post Office')
      );
      const primary = (mainPo?.Name || list[0]?.Name || list[0]?.District || '').trim();
      const uniqueAreas = Array.from(
        new Set([primary, ...list.map((p) => (p.Name || '').trim())].filter(Boolean))
      ).slice(0, 12);
      return {
        pincode: clean,
        area: primary,
        city: (list[0]?.District || '').trim(),
        state: (list[0]?.State || '').trim(),
        areas: uniqueAreas,
        serviceable: true,
        deliveryFee: 0,
        minOrderQty: 1,
        source: 'indiapost',
      };
    }
  },

  trackPublicOrder(phone: string, code?: string) {
    const qs = new URLSearchParams();
    qs.set('phone', phone);
    if (code && code.trim()) qs.set('code', code.trim());
    return request<{
      data: Array<{
        order_code: string;
        status: OrderStatus;
        order_type: 'home' | 'commercial';
        can_size: string;
        can_count: number;
        area_name: string;
        pincode: string;
        dest_lat?: number | null;
        dest_lng?: number | null;
        preferred_date: string;
        preferred_time: string;
        eta_time: string | null;
        total_amount: number;
        payment_mode: string;
        payment_status: string;
        invoice_number: string | null;
        partner_name: string | null;
        partner_vehicle: string | null;
        live_location?: {
          lat: number;
          lng: number;
          source: string;
          speed_kmh: number | null;
          heading: number | null;
          updated_at: string;
          distance_km: number | null;
          eta_mins: number | null;
        } | null;
        booked_at: string;
        updated_at: string;
        delivered_at: string | null;
      }>;
    }>(`/api/public/track?${qs.toString()}`);
  },

  toggleSubscription(id: number) {
    return request<{ id: number; active: number }>(`/api/subscriptions/${id}/toggle`, { method: 'PATCH' });
  },

  runDueSubscriptions() {
    return request<{ createdOrders: number }>('/api/subscriptions/run-due', { method: 'POST' });
  },

  getLeads() {
    return request<{ data: LeadRecord[] }>('/api/leads');
  },

  createLead(payload: { name: string; phone: string; area_name: string; pincode?: string; address?: string; notes?: string }) {
    return request<{ id: number; status: string }>('/api/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  inviteLead(id: number) {
    return request<{ id: number; status: string }>(`/api/leads/${id}/invite`, { method: 'POST' });
  },

  convertLead(id: number) {
    return request<{ id: number; status: string }>(`/api/leads/${id}/convert`, { method: 'POST' });
  },

  getReconciliation() {
    return request<{
      summary: {
        upiCollected: number;
        cashCollected: number;
        walletCollected: number;
        walletTopups: number;
        pendingReceivables: number;
        grossOrderValue: number;
      };
      transactions: PaymentTransaction[];
    }>('/api/finance/reconciliation');
  },

  getExpenses(month?: string) {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    return request<{
      month: string;
      summary: {
        monthRevenue: number;
        monthProcurement: number;
        totalExpenses: number;
        netProfit: number;
      };
      byCategory: Array<{ category: string; amount: number }>;
      items: Array<{
        id: number;
        expense_date: string;
        category: string;
        amount: number;
        notes: string;
        created_at: string;
      }>;
    }>(`/api/finance/expenses${qs}`);
  },

  createExpense(payload: { expenseDate: string; category: string; amount: number; notes?: string }) {
    return request<{ id: number }>('/api/finance/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteExpense(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/finance/expenses/${id}`, { method: 'DELETE' });
  },

  getZones(activeOnly = false) {
    return request<{
      data: Array<{
        id: number;
        area_name: string;
        pincode: string;
        delivery_fee: number;
        min_order_qty: number;
        lat: number;
        lng: number;
        active: boolean;
      }>;
    }>(`/api/zones?activeOnly=${activeOnly}`);
  },

  createZone(payload: { areaName: string; pincode: string; deliveryFee: number; minOrderQty: number }) {
    return request<{ id: number }>('/api/zones', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  toggleZone(id: number) {
    return request<{ id: number; active: boolean }>(`/api/zones/${id}/toggle`, { method: 'PATCH' });
  },

  deleteZone(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/zones/${id}`, { method: 'DELETE' });
  },

  getCustomerCanLedger(customerId: number) {
    return request<{
      data: Array<{
        id: number;
        event_type: string;
        cans_delta: number;
        deposit_delta: number;
        balance_after: number;
        notes: string;
        created_at: string;
        order_code: string | null;
      }>;
    }>(`/api/customers/${customerId}/can-ledger`);
  },

  getForecast() {
    return request<{
      areaForecast: Array<{
        area_name: string;
        pincode: string;
        historical_orders: number;
        total_cans_ordered: number;
        avg_cans_per_order: number;
        predictedTomorrowCans: number;
        recommendedVehicles: number;
      }>;
      reorderReminders: Array<{
        id: number;
        name: string;
        whatsapp_number: string;
        area_name: string;
        daysSinceLastOrder: number;
        suggestedCans: number;
      }>;
      churnAlerts: Array<{
        id: number;
        name: string;
        whatsapp_number: string;
        area_name: string;
        daysSinceLastOrder: number;
      }>;
    }>('/api/intelligence/forecast');
  },

  sendReorderReminder(customerId: number) {
    return request<{ sent: boolean; to: string }>(`/api/intelligence/remind/${customerId}`, { method: 'POST' });
  },

  getRoutePlan(date: string) {
    return request<{ date: string; routes: AgentRoutePlan[] }>(`/api/routes/plan?date=${encodeURIComponent(date)}`);
  },

  optimizeRoutes(date: string, notifyWhatsApp: boolean) {
    return request<{ date: string; routes: AgentRoutePlan[]; updatedStops: number; notifiedCount: number }>(
      '/api/routes/optimize',
      {
        method: 'POST',
        body: JSON.stringify({ date, notifyWhatsApp }),
      }
    );
  },

  getDepotSettings() {
    return request<{ depot: import('./types').DepotSettings }>('/api/routes/depot');
  },

  saveDepotSettings(payload: import('./types').DepotSettings) {
    return request<{ depot: import('./types').DepotSettings }>('/api/routes/depot', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  scheduleAllByDistance(date: string, notifyWhatsApp: boolean) {
    return request<{ date: string; assignedOrders: number; totalStops: number; routes: AgentRoutePlan[] }>(
      '/api/routes/schedule-all',
      {
        method: 'POST',
        body: JSON.stringify({ date, notifyWhatsApp }),
      }
    );
  },

  // --- Suppliers & Stock Management ---
  getStock() {
    return request<{
      items: StockItemRecord[];
      summary: {
        totalSkus: number;
        totalUnits: number;
        committedCans: number;
        actualAvailableUnits: number;
        totalDepotPhysical: number;
        totalEmptyCans: number;
        totalDamagedCans: number;
        cansWithCustomers: number;
        lowStockCount: number;
        expiringSoonCount: number;
        totalValuation: number;
      };
      movements: StockMovementRecord[];
    }>('/api/inventory/stock');
  },

  createStockItem(payload: {
    sku: string;
    item_name: string;
    category: string;
    unit: string;
    is_returnable?: boolean;
    quantity_on_hand: number;
    empty_qty?: number;
    damaged_qty?: number;
    reorder_level: number;
    unit_cost: number;
    selling_price?: number;
    batch_number?: string;
    expiry_date?: string;
  }) {
    return request<{ id: number }>('/api/inventory/stock', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateStockItem(
    id: number,
    payload: Partial<{
      sku: string;
      item_name: string;
      category: string;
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
    }>
  ) {
    return request<{ item: StockItemRecord }>(`/api/inventory/stock/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteStockItem(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/inventory/stock/${id}`, {
      method: 'DELETE',
    });
  },

  adjustStock(id: number, movement_type: string, quantity_delta: number, notes?: string) {
    return request<{ item: StockItemRecord }>(`/api/inventory/stock/${id}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ movement_type, quantity_delta, notes }),
    });
  },

  getSuppliers() {
    return request<{ data: SupplierRecord[] }>('/api/inventory/suppliers');
  },

  createSupplier(payload: {
    name: string;
    contact_name?: string;
    phone: string;
    email?: string;
    gst_number?: string;
    fssai_license?: string;
    payment_terms?: string;
    area_name?: string;
    address?: string;
    notes?: string;
  }) {
    return request<{ id: number }>('/api/inventory/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateSupplier(
    id: number,
    payload: Partial<{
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
    }>
  ) {
    return request<{ data: SupplierRecord }>(`/api/inventory/suppliers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteSupplier(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/inventory/suppliers/${id}`, {
      method: 'DELETE',
    });
  },

  getSupplierOrders(status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ data: SupplierOrderRecord[] }>(`/api/inventory/supplier-orders${qs}`);
  },

  createSupplierOrder(payload: {
    po_type?: 'refill_exchange' | 'new_purchase';
    supplier_id: number;
    stock_item_id?: number;
    item_name?: string;
    quantity: number;
    empty_cans_sent?: number;
    unit_cost: number;
    expected_date?: string;
    notes?: string;
  }) {
    return request<{ id: number; po_code: string }>('/api/inventory/supplier-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateSupplierOrderStatus(
    id: number,
    status: 'ordered' | 'in_transit' | 'received' | 'cancelled',
    grn?: {
      batch_number?: string;
      expiry_date?: string;
      damaged_qty?: number;
      empty_cans_sent?: number;
      qc_status?: 'passed' | 'partial' | 'rejected';
    }
  ) {
    return request<{ data: SupplierOrderRecord }>(`/api/inventory/supplier-orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...grn }),
    });
  },

  deleteSupplierOrder(id: number) {
    return request<{ deleted: boolean; id: number }>(`/api/inventory/supplier-orders/${id}`, {
      method: 'DELETE',
    });
  },
};
