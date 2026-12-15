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
  SubscriptionRecord,
  WhatsAppMessage,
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
    unassignedOnly?: boolean;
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
    area_name: string;
    pincode: string;
    landmark?: string;
    preferred_date: string;
    preferred_time: string;
    payment_mode: string;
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

  getRevenue(period: 'day' | 'month' | 'year' = 'day') {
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
      };
      series: Array<{
        bucket: string;
        orders: number;
        cans: number;
        revenue: number;
        paidRevenue: number;
      }>;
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

  seedBenchmarkOrders(count = 25000) {
    return request<{ inserted: number; durationMs: number; totalOrders: number }>('/api/orders/benchmark/seed', {
      method: 'POST',
      body: JSON.stringify({ count }),
    });
  },

  getAgents(date?: string) {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return request<{ data: DeliveryAgent[] }>(`/api/agents${qs}`);
  },

  getAgentOrders(agentId: number, date?: string, allDates = false) {
    const qs = new URLSearchParams();
    if (date) qs.set('date', date);
    if (allDates) qs.set('allDates', 'true');
    return request<{ data: Order[] }>(`/api/agents/${agentId}/orders?${qs.toString()}`);
  },

  requestAgentOtp(phone: string) {
    return request<{ sent: boolean; phone: string; agentName: string; expiresInSeconds: number; devOtp?: string }>(
      '/api/agents/auth/request-otp',
      {
        method: 'POST',
        body: JSON.stringify({ phone }),
      }
    );
  },

  verifyAgentOtp(phone: string, otp: string) {
    return request<{ token: string; agent: DeliveryAgent }>('/api/agents/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ phone, otp }),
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

  getWhatsAppMessages(phone: string) {
    return request<{
      messages: WhatsAppMessage[];
      recentPhones: Array<{ whatsapp_number: string; last_at: string }>;
    }>(`/api/whatsapp/messages?phone=${encodeURIComponent(phone)}`);
  },

  sendSimulatedWhatsApp(from: string, text: string) {
    return request<{ reply: string; state: string; createdOrderCode?: string; messages: WhatsAppMessage[] }>(
      '/api/whatsapp/simulate',
      {
        method: 'POST',
        body: JSON.stringify({ from, text }),
      }
    );
  },

  // --- Shakthi Waters Proposal Modules ---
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

  getSubscriptions() {
    return request<{ data: SubscriptionRecord[] }>('/api/subscriptions');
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
};
