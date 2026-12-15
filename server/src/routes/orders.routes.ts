import { Router } from 'express';
import { db, generateInvoiceNumber, generateNextOrderCode, getCanUnitPrice } from '../db/database.js';
import { resolveCoordinates } from '../db/geo.js';
import { bulkSeedOrders, upsertCustomer } from '../db/seed.js';
import {
  assignClusterBatch,
  assignOrder,
  buildOrderClusters,
  bulkAutoAssignUnassigned,
  type AssignmentMethod,
} from '../services/assignment.service.js';
import { sendOrderStatusNotification, type OrderStatus } from '../services/whatsapp.service.js';

export const ordersRouter = Router();

const VALID_SORT_COLUMNS: Record<string, string> = {
  booked_at: 'o.booked_at',
  order_code: 'o.id',
  preferred_date: 'o.preferred_date',
};

const VALID_STATUSES: OrderStatus[] = [
  'order_made',
  'picked',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed',
  'cancelled',
];

ordersRouter.get('/', (req, res) => {
  const start = performance.now();

  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const offset = (page - 1) * limit;

  const sortByParam = String(req.query.sortBy || 'booked_at');
  const sortCol = VALID_SORT_COLUMNS[sortByParam] || 'o.booked_at';
  const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const status = req.query.status ? String(req.query.status) : '';
  const orderType = req.query.orderType ? String(req.query.orderType) : '';
  const agentId = req.query.agentId ? Number(req.query.agentId) : null;
  const unassignedOnly = req.query.unassignedOnly === 'true';
  const activeOnly = req.query.activeOnly === 'true';
  const phone = req.query.phone ? String(req.query.phone).trim() : '';
  const search = req.query.search ? String(req.query.search).trim() : '';

  const where: string[] = [];
  const params: Array<string | number> = [];

  if (activeOnly) {
    where.push(`o.status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')`);
  } else if (status && VALID_STATUSES.includes(status as OrderStatus)) {
    where.push('o.status = ?');
    params.push(status);
  }
  if (orderType === 'home' || orderType === 'commercial') {
    where.push('o.order_type = ?');
    params.push(orderType);
  }
  if (phone) {
    where.push('(o.whatsapp_number = ? OR o.contact_phone = ?)');
    params.push(phone, phone);
  }
  if (unassignedOnly) {
    where.push(`o.assigned_agent_id IS NULL AND o.status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')`);
  } else if (agentId && !Number.isNaN(agentId)) {
    where.push('o.assigned_agent_id = ?');
    params.push(agentId);
  }
  if (search) {
    if (/^AQ-\d+$/i.test(search)) {
      where.push('o.order_code = ?');
      params.push(search.toUpperCase());
    } else if (/^\d{5,6}$/.test(search)) {
      where.push('o.pincode = ?');
      params.push(search);
    } else {
      where.push(
        '(o.order_code LIKE ? OR o.customer_name LIKE ? OR o.contact_phone LIKE ? OR o.area_name LIKE ? OR o.pincode LIKE ?)'
      );
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM orders o ${whereSql}`)
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT
        o.*,
        a.name AS agent_name,
        a.phone AS agent_phone,
        a.vehicle_info AS agent_vehicle
       FROM orders o
       LEFT JOIN delivery_agents a ON a.id = o.assigned_agent_id
       ${whereSql}
       ORDER BY ${sortCol} ${sortDir}, o.id ${sortDir}
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  const queryTimeMs = Number((performance.now() - start).toFixed(2));

  res.json({
    data: rows,
    meta: {
      total: Number(countRow.total),
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(Number(countRow.total) / limit)),
      queryTimeMs,
    },
  });
});

// Staff Phone Order Desk — Book order in seconds
ordersRouter.post('/', async (req, res) => {
  const {
    order_type = 'home',
    customer_name,
    whatsapp_number,
    contact_phone,
    can_size = '20L Can',
    can_count = 2,
    festival_name = null,
    people_count = null,
    address,
    area_name,
    pincode,
    landmark = '',
    preferred_date = new Date().toISOString().slice(0, 10),
    preferred_time = '09:00 AM - 11:00 AM',
    payment_mode = 'cod',
  } = req.body || {};

  if (!customer_name || !whatsapp_number || !address || !area_name || !pincode) {
    res.status(400).json({ error: 'Customer name, phone, address, area, and pincode are required.' });
    return;
  }

  const orderCode = generateNextOrderCode();
  const invoiceNumber = generateInvoiceNumber(orderCode);
  const coords = resolveCoordinates(area_name, pincode);
  const unitPrice = getCanUnitPrice(can_size);
  const totalAmount = unitPrice * Number(can_count);
  const paymentStatus = payment_mode === 'upi' || payment_mode === 'wallet' ? 'paid' : 'pending';
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO orders (
        order_code, order_type, whatsapp_number, contact_phone, customer_name,
        can_size, can_count, festival_name, people_count,
        address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, booked_at, updated_at,
        unit_price, total_amount, payment_mode, payment_status, invoice_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'order_made', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      orderCode,
      order_type === 'commercial' ? 'commercial' : 'home',
      whatsapp_number,
      contact_phone || whatsapp_number,
      customer_name,
      can_size,
      Number(can_count),
      festival_name || null,
      people_count ? Number(people_count) : null,
      address,
      area_name,
      pincode,
      landmark,
      coords.lat,
      coords.lng,
      preferred_date,
      preferred_time,
      now,
      now,
      unitPrice,
      totalAmount,
      payment_mode,
      paymentStatus,
      invoiceNumber
    );

  upsertCustomer({
    whatsapp_number,
    name: customer_name,
    address,
    area_name,
    pincode,
    landmark,
    lat: coords.lat,
    lng: coords.lng,
  });

  if (paymentStatus === 'paid') {
    db.prepare(
      `INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'order_payment', 'paid', ?)`
    ).run(orderCode, whatsapp_number, customer_name, totalAmount, payment_mode, now);
  }

  await sendOrderStatusNotification({
    order_code: orderCode,
    whatsapp_number,
    contact_phone: contact_phone || whatsapp_number,
    customer_name,
    can_size,
    can_count: Number(can_count),
    status: 'order_made',
    preferred_date,
    preferred_time,
    total_amount: totalAmount,
    payment_mode,
    invoice_number: invoiceNumber,
  });

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    order_code: orderCode,
    invoice_number: invoiceNumber,
    total_amount: totalAmount,
  });
});

ordersRouter.get('/stats', (_req, res) => {
  const start = performance.now();
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery') THEN 1 ELSE 0 END) AS activeNow,
        SUM(CASE WHEN assigned_agent_id IS NULL AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery') THEN 1 ELSE 0 END) AS unassigned,
        SUM(CASE WHEN status = 'order_made' THEN 1 ELSE 0 END) AS orderMade,
        SUM(CASE WHEN status = 'picked' THEN 1 ELSE 0 END) AS picked,
        SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END) AS inTransit,
        SUM(CASE WHEN status = 'out_for_delivery' THEN 1 ELSE 0 END) AS outForDelivery,
        SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelledOrders,
        SUM(CASE WHEN order_type = 'home' THEN 1 ELSE 0 END) AS homeOrders,
        SUM(CASE WHEN order_type = 'commercial' THEN 1 ELSE 0 END) AS commercialOrders
       FROM orders`
    )
    .get() as Record<string, number>;

  const alertsRow = db
    .prepare(`SELECT COUNT(*) AS openAlerts FROM customer_alerts WHERE status = 'open'`)
    .get() as { openAlerts: number };

  res.json({
    ...stats,
    openAlerts: Number(alertsRow.openAlerts || 0),
    queryTimeMs: Number((performance.now() - start).toFixed(2)),
  });
});

// Owner Revenue & Sales Analytics (Per Day / Per Month / Per Year)
ordersRouter.get('/revenue', (req, res) => {
  const start = performance.now();
  const periodParam = String(req.query.period || 'day');
  const period: 'day' | 'month' | 'year' =
    periodParam === 'month' ? 'month' : periodParam === 'year' ? 'year' : 'day';

  const nowIso = new Date().toISOString();
  const todayPrefix = nowIso.slice(0, 10);
  const monthPrefix = nowIso.slice(0, 7);
  const yearPrefix = nowIso.slice(0, 4);

  const summary = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN substr(booked_at, 1, 10) = ? THEN total_amount ELSE 0 END), 0) AS todayRevenue,
        SUM(CASE WHEN substr(booked_at, 1, 10) = ? THEN 1 ELSE 0 END) AS todayOrders,
        COALESCE(SUM(CASE WHEN substr(booked_at, 1, 7) = ? THEN total_amount ELSE 0 END), 0) AS monthRevenue,
        SUM(CASE WHEN substr(booked_at, 1, 7) = ? THEN 1 ELSE 0 END) AS monthOrders,
        COALESCE(SUM(CASE WHEN substr(booked_at, 1, 4) = ? THEN total_amount ELSE 0 END), 0) AS yearRevenue,
        SUM(CASE WHEN substr(booked_at, 1, 4) = ? THEN 1 ELSE 0 END) AS yearOrders,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS paidRevenue,
        COALESCE(SUM(CASE WHEN payment_status != 'paid' THEN total_amount ELSE 0 END), 0) AS pendingRevenue
       FROM orders
       WHERE status != 'cancelled'`
    )
    .get(todayPrefix, todayPrefix, monthPrefix, monthPrefix, yearPrefix, yearPrefix) as Record<string, number>;

  const sliceLen = period === 'day' ? 10 : period === 'month' ? 7 : 4;
  const maxRows = period === 'day' ? 14 : period === 'month' ? 12 : 6;

  const series = db
    .prepare(
      `SELECT
        substr(booked_at, 1, ?) AS bucket,
        COUNT(*) AS orders,
        COALESCE(SUM(can_count), 0) AS cans,
        COALESCE(SUM(total_amount), 0) AS revenue,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS paidRevenue
       FROM orders
       WHERE status != 'cancelled'
       GROUP BY bucket
       ORDER BY bucket DESC
       LIMIT ?`
    )
    .all(sliceLen, maxRows) as Array<{
    bucket: string;
    orders: number;
    cans: number;
    revenue: number;
    paidRevenue: number;
  }>;

  res.json({
    period,
    summary: {
      todayRevenue: Number(summary?.todayRevenue || 0),
      todayOrders: Number(summary?.todayOrders || 0),
      monthRevenue: Number(summary?.monthRevenue || 0),
      monthOrders: Number(summary?.monthOrders || 0),
      yearRevenue: Number(summary?.yearRevenue || 0),
      yearOrders: Number(summary?.yearOrders || 0),
      paidRevenue: Number(summary?.paidRevenue || 0),
      pendingRevenue: Number(summary?.pendingRevenue || 0),
    },
    series: series.map((r) => ({
      bucket: r.bucket,
      orders: Number(r.orders || 0),
      cans: Number(r.cans || 0),
      revenue: Number(r.revenue || 0),
      paidRevenue: Number(r.paidRevenue || 0),
    })),
    queryTimeMs: Number((performance.now() - start).toFixed(2)),
  });
});

// On-Demand Order Grouping / Clustering by Area or Proximity Distance (must be before /:id routes)
ordersRouter.get('/clusters', (req, res) => {
  const mode = String(req.query.mode || 'distance') === 'area' ? 'area' : 'distance';
  const radiusKm = Math.min(25, Math.max(0.5, Number(req.query.radiusKm || 3)));
  const date = req.query.date ? String(req.query.date) : undefined;
  const includeAssigned = req.query.includeAssigned === 'true';

  const clusters = buildOrderClusters({ mode, radiusKm, date, includeAssigned });
  res.json({ mode, radiusKm, clusters });
});

// On-Demand Batch Assign an entire Area/Distance Cluster to any Delivery Partner (auto-sequenced!)
ordersRouter.post('/clusters/assign', (req, res) => {
  const orderIds = Array.isArray(req.body?.orderIds) ? req.body.orderIds.map(Number).filter(Boolean) : [];
  const agentId = Number(req.body?.agentId || 0);
  const method = (['manual', 'distance', 'pincode', 'area'].includes(String(req.body?.method))
    ? String(req.body?.method)
    : 'distance') as AssignmentMethod;

  if (orderIds.length === 0 || !agentId) {
    res.status(400).json({ error: 'orderIds and agentId are required.' });
    return;
  }

  const result = assignClusterBatch(orderIds, agentId, method);
  if (!result) {
    res.status(404).json({ error: 'Agent or orders not found.' });
    return;
  }

  res.json(result);
});

ordersRouter.post('/bulk-assign', (req, res) => {
  const method = String(req.body?.method || 'pincode');
  if (!['distance', 'pincode', 'area'].includes(method)) {
    res.status(400).json({ error: 'Bulk assign requires method: distance, pincode, or area.' });
    return;
  }

  const limit = Math.min(5000, Math.max(1, Number(req.body?.limit || 500)));
  const result = bulkAutoAssignUnassigned(method as 'distance' | 'pincode' | 'area', limit);
  res.json(result);
});

// Owner Edit Order
ordersRouter.patch('/:id', (req, res) => {
  const orderId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const orderType = req.body?.order_type === 'commercial' ? 'commercial' : req.body?.order_type === 'home' ? 'home' : String(existing.order_type);
  const customerName = req.body?.customer_name ? String(req.body.customer_name).trim() : String(existing.customer_name);
  const contactPhone = req.body?.contact_phone ? String(req.body.contact_phone).trim() : String(existing.contact_phone);
  const canSize = req.body?.can_size ? String(req.body.can_size) : String(existing.can_size);
  const canCount = req.body?.can_count != null ? Math.max(1, Number(req.body.can_count)) : Number(existing.can_count);
  const businessName =
    orderType === 'commercial'
      ? (req.body?.festival_name !== undefined ? (req.body.festival_name || null) : existing.festival_name)
      : null;
  const peopleCount =
    orderType === 'commercial'
      ? (req.body?.people_count !== undefined ? (req.body.people_count ? Number(req.body.people_count) : null) : existing.people_count)
      : null;
  const address = req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address);
  const areaName = req.body?.area_name !== undefined ? String(req.body.area_name).trim() : String(existing.area_name);
  const pincode = req.body?.pincode !== undefined ? String(req.body.pincode).trim() : String(existing.pincode);
  const landmark = req.body?.landmark !== undefined ? String(req.body.landmark).trim() : String(existing.landmark || '');
  const preferredDate = req.body?.preferred_date ? String(req.body.preferred_date) : String(existing.preferred_date);
  const preferredTime = req.body?.preferred_time ? String(req.body.preferred_time) : String(existing.preferred_time);
  const paymentMode = req.body?.payment_mode ? String(req.body.payment_mode) : String(existing.payment_mode || 'cod');

  const coords = resolveCoordinates(areaName, pincode);
  const unitPrice = getCanUnitPrice(canSize);
  const totalAmount = unitPrice * canCount;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE orders
     SET order_type = ?, customer_name = ?, contact_phone = ?, can_size = ?, can_count = ?,
         festival_name = ?, people_count = ?, address = ?, area_name = ?, pincode = ?, landmark = ?,
         lat = ?, lng = ?, preferred_date = ?, preferred_time = ?, payment_mode = ?,
         unit_price = ?, total_amount = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    orderType,
    customerName,
    contactPhone,
    canSize,
    canCount,
    businessName as string | null,
    peopleCount as number | null,
    address,
    areaName,
    pincode,
    landmark,
    coords.lat,
    coords.lng,
    preferredDate,
    preferredTime,
    paymentMode,
    unitPrice,
    totalAmount,
    now,
    orderId
  );

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  res.json({ data: updated });
});

// Cancel Order (by User or Owner)
ordersRouter.post('/:id/cancel', async (req, res) => {
  const orderId = Number(req.params.id);
  const reason = req.body?.reason ? String(req.body.reason).trim() : 'Cancelled on request';

  const order = db
    .prepare(
      `SELECT o.*, a.name AS agent_name, a.phone AS agent_phone
       FROM orders o
       LEFT JOIN delivery_agents a ON a.id = o.assigned_agent_id
       WHERE o.id = ?`
    )
    .get(orderId) as
    | {
        id: number;
        order_code: string;
        whatsapp_number: string;
        contact_phone: string;
        customer_name: string;
        can_size: string;
        can_count: number;
        preferred_date: string;
        preferred_time: string;
        status: OrderStatus;
      }
    | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status === 'delivered') {
    res.status(400).json({ error: 'Delivered orders cannot be cancelled.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders SET status = 'cancelled', failure_reason = ?, updated_at = ? WHERE id = ?`
  ).run(reason, now, orderId);

  await sendOrderStatusNotification({
    ...order,
    status: 'cancelled',
    failure_reason: reason,
  });

  res.json({ id: orderId, order_code: order.order_code, status: 'cancelled', whatsappNotified: true });
});

// Owner Delete All Orders (all or cancelled only — irreversible)
ordersRouter.delete('/', (req, res) => {
  const scope = String(req.query.scope || 'all');
  if (scope === 'cancelled') {
    const info = db.prepare(`DELETE FROM orders WHERE status = 'cancelled'`).run();
    res.json({ deleted: true, scope: 'cancelled', deletedCount: Number(info.changes || 0) });
    return;
  }

  const info = db.prepare('DELETE FROM orders').run();
  res.json({ deleted: true, scope: 'all', deletedCount: Number(info.changes || 0) });
});

// Owner Delete Order (for cancelled or unwanted orders)
ordersRouter.delete('/:id', (req, res) => {
  const orderId = Number(req.params.id);
  const existing = db.prepare('SELECT id, order_code, status FROM orders WHERE id = ?').get(orderId) as
    | { id: number; order_code: string; status: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
  res.json({ deleted: true, id: orderId, order_code: existing.order_code });
});

ordersRouter.post('/:id/assign', (req, res) => {
  const orderId = Number(req.params.id);
  const method = String(req.body?.method || 'manual') as AssignmentMethod;
  const agentId = req.body?.agentId ? Number(req.body.agentId) : undefined;

  if (!['manual', 'distance', 'pincode', 'area'].includes(method)) {
    res.status(400).json({ error: 'Invalid assignment method. Use manual, distance, pincode, or area.' });
    return;
  }

  if (method === 'manual' && !agentId) {
    res.status(400).json({ error: 'agentId is required for manual assignment.' });
    return;
  }

  const result = assignOrder(orderId, method, agentId);
  if (!result) {
    res.status(404).json({ error: 'Order or delivery agent not found.' });
    return;
  }

  res.json(result);
});

ordersRouter.patch('/:id/status', async (req, res) => {
  const orderId = Number(req.params.id);
  const status = String(req.body?.status || '') as OrderStatus;
  const emptyCansReturned = req.body?.emptyCansReturned != null ? Math.max(0, Number(req.body.emptyCansReturned)) : null;
  const cashCollected = req.body?.cashCollected != null ? Math.max(0, Number(req.body.cashCollected)) : null;
  const failureReason = req.body?.failureReason ? String(req.body.failureReason).trim() : null;

  if (!VALID_STATUSES.includes(status)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }

  const order = db
    .prepare(
      `SELECT o.*, a.name AS agent_name, a.phone AS agent_phone
       FROM orders o
       LEFT JOIN delivery_agents a ON a.id = o.assigned_agent_id
       WHERE o.id = ?`
    )
    .get(orderId) as
    | {
        id: number;
        order_code: string;
        whatsapp_number: string;
        contact_phone: string;
        customer_name: string;
        can_size: string;
        can_count: number;
        preferred_date: string;
        preferred_time: string;
        assigned_agent_id: number | null;
        agent_name: string | null;
        agent_phone: string | null;
        total_amount: number;
        payment_mode: string;
        payment_status: string;
        eta_time: string | null;
        invoice_number: string | null;
        address: string;
        area_name: string;
        pincode: string;
      }
    | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const now = new Date().toISOString();
  const deliveredAt = status === 'delivered' ? now : null;
  const nextPayStatus =
    status === 'delivered' && ((cashCollected && cashCollected > 0) || order.payment_status === 'paid')
      ? 'paid'
      : order.payment_status;

  db.prepare(
    `UPDATE orders
     SET status = ?,
         updated_at = ?,
         delivered_at = COALESCE(?, delivered_at),
         empty_cans_returned = COALESCE(?, empty_cans_returned),
         cash_collected = COALESCE(?, cash_collected),
         payment_status = ?,
         failure_reason = COALESCE(?, failure_reason)
     WHERE id = ?`
  ).run(status, now, deliveredAt, emptyCansReturned, cashCollected, nextPayStatus, failureReason, orderId);

  // On Delivered: update Customer Can Ledger + Payment Reconciliation!
  if (status === 'delivered') {
    upsertCustomer({
      whatsapp_number: order.whatsapp_number,
      name: order.customer_name,
      address: order.address,
      area_name: order.area_name,
      pincode: order.pincode,
    });

    const returned = emptyCansReturned ?? 0;
    const netHeldDelta = order.can_count - returned;
    db.prepare(
      `UPDATE customers
       SET cans_delivered_total = cans_delivered_total + ?,
           cans_returned_total = cans_returned_total + ?,
           cans_held = MAX(0, cans_held + ?),
           last_order_at = ?
       WHERE whatsapp_number = ?`
    ).run(order.can_count, returned, netHeldDelta, now, order.whatsapp_number);

    if (cashCollected && cashCollected > 0) {
      db.prepare(
        `INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, collected_by_agent_id, created_at)
         VALUES (?, ?, ?, ?, 'cod', 'order_payment', 'paid', ?, ?)`
      ).run(order.order_code, order.whatsapp_number, order.customer_name, cashCollected, order.assigned_agent_id, now);
    }
  }

  // Auto-send WhatsApp status update (with ETA or Invoice summary) to customer
  await sendOrderStatusNotification({
    ...order,
    status,
    empty_cans_returned: emptyCansReturned ?? 0,
    failure_reason: failureReason,
  });

  res.json({
    id: orderId,
    order_code: order.order_code,
    status,
    whatsappNotified: true,
    updatedAt: now,
  });
});

ordersRouter.post('/benchmark/seed', (req, res) => {
  const count = Math.min(100000, Math.max(100, Number(req.body?.count || 25000)));
  const result = bulkSeedOrders(count);
  res.json(result);
});
