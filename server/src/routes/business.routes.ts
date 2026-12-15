import { Router } from 'express';
import { db, generateInvoiceNumber, generateNextOrderCode, getCanUnitPrice } from '../db/database.js';
import { resolveCoordinates } from '../db/geo.js';
import { upsertCustomer } from '../db/seed.js';
import { buildOptimizedRoutesForDate, publishOptimizedRoutes } from '../services/route-optimizer.service.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';

export const businessRouter = Router();

// --- CUSTOMERS & CAN/DEPOSIT LEDGER ---
businessRouter.get('/customers', (req, res) => {
  const search = req.query.search ? String(req.query.search).trim() : '';
  const where = search ? 'WHERE name LIKE ? OR whatsapp_number LIKE ? OR area_name LIKE ?' : '';
  const params = search ? [`%${search}%`, `%${search}%`, `%${search}%`] : [];

  const rows = db
    .prepare(`SELECT * FROM customers ${where} ORDER BY cans_held DESC, id DESC LIMIT 150`)
    .all(...params);

  const summary = db
    .prepare(
      `SELECT
        COUNT(*) AS totalCustomers,
        COALESCE(SUM(cans_held), 0) AS totalCansOut,
        COALESCE(SUM(deposit_amount), 0) AS totalDeposits,
        COALESCE(SUM(wallet_balance), 0) AS totalWalletFloat,
        COALESCE(SUM(credit_due), 0) AS totalCreditDue,
        SUM(CASE WHEN cans_held >= 5 THEN 1 ELSE 0 END) AS highCanAlerts
       FROM customers`
    )
    .get();

  res.json({ data: rows, summary });
});

businessRouter.post('/customers/:id/wallet', (req, res) => {
  const id = Number(req.params.id);
  const amount = Number(req.body?.amount || 0);
  if (amount <= 0) {
    res.status(400).json({ error: 'Top-up amount must be positive.' });
    return;
  }

  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as
    | { id: number; whatsapp_number: string; name: string; wallet_balance: number }
    | undefined;
  if (!cust) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }

  db.prepare('UPDATE customers SET wallet_balance = wallet_balance + ? WHERE id = ?').run(amount, id);
  db.prepare(
    `INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, created_at)
     VALUES (NULL, ?, ?, ?, 'upi', 'wallet_topup', 'paid', ?)`
  ).run(cust.whatsapp_number, cust.name, amount, new Date().toISOString());

  res.json({ id, newBalance: cust.wallet_balance + amount });
});

businessRouter.post('/customers/:id/cans', (req, res) => {
  const id = Number(req.params.id);
  const returnedCans = Math.max(0, Number(req.body?.returnedCans || 0));
  const depositDelta = Number(req.body?.depositDelta || 0);

  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as
    | { id: number; cans_held: number; cans_returned_total: number; deposit_amount: number }
    | undefined;
  if (!cust) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }

  const newHeld = Math.max(0, cust.cans_held - returnedCans);
  const newReturned = cust.cans_returned_total + returnedCans;
  const newDeposit = Math.max(0, cust.deposit_amount + depositDelta);

  db.prepare(
    `UPDATE customers SET cans_held = ?, cans_returned_total = ?, deposit_amount = ? WHERE id = ?`
  ).run(newHeld, newReturned, newDeposit, id);

  res.json({ id, cans_held: newHeld, cans_returned_total: newReturned, deposit_amount: newDeposit });
});

// --- SUBSCRIPTIONS ---
businessRouter.get('/subscriptions', (_req, res) => {
  const rows = db.prepare('SELECT * FROM subscriptions ORDER BY active DESC, id DESC LIMIT 100').all();
  res.json({ data: rows });
});

businessRouter.post('/subscriptions', (req, res) => {
  const {
    whatsapp_number,
    customer_name,
    can_size = '20L Can',
    can_count = 2,
    frequency = 'alternate',
    preferred_time = '09:00 AM - 11:00 AM',
    address,
    area_name,
    pincode,
    landmark = '',
    payment_mode = 'wallet',
  } = req.body || {};

  if (!whatsapp_number || !customer_name || !address || !area_name) {
    res.status(400).json({ error: 'Customer name, WhatsApp number, address, and area are required.' });
    return;
  }

  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO subscriptions (whatsapp_number, customer_name, can_size, can_count, frequency, preferred_time, address, area_name, pincode, landmark, payment_mode, active, next_delivery_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(whatsapp_number, customer_name, can_size, Number(can_count), frequency, preferred_time, address, area_name, pincode || '', landmark, payment_mode, tomorrow, now);

  res.json({ id: Number(info.lastInsertRowid), next_delivery_date: tomorrow });
});

businessRouter.patch('/subscriptions/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const sub = db.prepare('SELECT active FROM subscriptions WHERE id = ?').get(id) as { active: number } | undefined;
  if (!sub) {
    res.status(404).json({ error: 'Subscription not found.' });
    return;
  }
  const nextActive = sub.active ? 0 : 1;
  db.prepare('UPDATE subscriptions SET active = ? WHERE id = ?').run(nextActive, id);
  res.json({ id, active: nextActive });
});

businessRouter.post('/subscriptions/run-due', (_req, res) => {
  const activeSubs = db.prepare('SELECT * FROM subscriptions WHERE active = 1').all() as Array<{
    id: number;
    whatsapp_number: string;
    customer_name: string;
    can_size: string;
    can_count: number;
    frequency: string;
    preferred_time: string;
    address: string;
    area_name: string;
    pincode: string;
    landmark: string;
    payment_mode: string;
    next_delivery_date: string;
  }>;

  const now = new Date().toISOString();
  let created = 0;

  db.exec('BEGIN');
  for (const s of activeSubs) {
    const code = generateNextOrderCode();
    const coords = resolveCoordinates(s.area_name, s.pincode);
    const unitPrice = getCanUnitPrice(s.can_size);
    const total = unitPrice * s.can_count;

    db.prepare(
      `INSERT INTO orders (
        order_code, order_type, whatsapp_number, contact_phone, customer_name,
        can_size, can_count, address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, booked_at, updated_at,
        unit_price, total_amount, payment_mode, payment_status, invoice_number
      ) VALUES (?, 'home', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'order_made', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      code,
      s.whatsapp_number,
      s.whatsapp_number,
      s.customer_name,
      s.can_size,
      s.can_count,
      s.address,
      s.area_name,
      s.pincode,
      s.landmark,
      coords.lat,
      coords.lng,
      s.next_delivery_date,
      s.preferred_time,
      now,
      now,
      unitPrice,
      total,
      s.payment_mode,
      s.payment_mode === 'wallet' ? 'paid' : 'pending',
      generateInvoiceNumber(code)
    );

    const stepDays = s.frequency === 'daily' ? 1 : s.frequency === 'alternate' ? 2 : 7;
    const nextDate = new Date(new Date(s.next_delivery_date).getTime() + stepDays * 86400000).toISOString().slice(0, 10);
    db.prepare('UPDATE subscriptions SET next_delivery_date = ? WHERE id = ?').run(nextDate, s.id);
    created++;
  }
  db.exec('COMMIT');

  res.json({ createdOrders: created });
});

// --- FIELD LEADS CRM ---
businessRouter.get('/leads', (_req, res) => {
  const rows = db.prepare('SELECT * FROM leads ORDER BY id DESC LIMIT 100').all();
  res.json({ data: rows });
});

businessRouter.post('/leads', (req, res) => {
  const { name, phone, area_name, pincode = '', address = '', notes = '' } = req.body || {};
  if (!name || !phone || !area_name) {
    res.status(400).json({ error: 'Name, phone, and area name are required.' });
    return;
  }
  const coords = resolveCoordinates(area_name, pincode);
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO leads (name, phone, area_name, pincode, address, lat, lng, source, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'field_agent', 'new', ?, ?)`
    )
    .run(name, phone, area_name, pincode, address, coords.lat, coords.lng, notes, now);

  res.json({ id: Number(info.lastInsertRowid), status: 'new' });
});

businessRouter.post('/leads/:id/invite', async (req, res) => {
  const id = Number(req.params.id);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as
    | { id: number; name: string; phone: string; area_name: string }
    | undefined;
  if (!lead) {
    res.status(404).json({ error: 'Lead not found.' });
    return;
  }

  db.prepare(`UPDATE leads SET status = 'invited' WHERE id = ?`).run(id);
  await sendWhatsAppMessage({
    to: lead.phone,
    body:
      `Hello ${lead.name}! Welcome to Shakthi Waters.\n` +
      `We now deliver fresh drinking water cans in ${lead.area_name} with 1-tap WhatsApp ordering, UPI payment & timely ETA.\n` +
      `Reply "Hi" to start your first order!`,
    messageType: 'chat',
  });

  res.json({ id, status: 'invited' });
});

businessRouter.post('/leads/:id/convert', (req, res) => {
  const id = Number(req.params.id);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as
    | { id: number; name: string; phone: string; address: string; area_name: string; pincode: string; lat: number; lng: number }
    | undefined;
  if (!lead) {
    res.status(404).json({ error: 'Lead not found.' });
    return;
  }

  db.prepare(`UPDATE leads SET status = 'converted' WHERE id = ?`).run(id);
  upsertCustomer({
    whatsapp_number: lead.phone,
    name: lead.name,
    address: lead.address,
    area_name: lead.area_name,
    pincode: lead.pincode,
    lat: lead.lat,
    lng: lead.lng,
  });

  res.json({ id, status: 'converted' });
});

// --- FINANCE & DAILY RECONCILIATION ---
businessRouter.get('/finance/reconciliation', (_req, res) => {
  const totals = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_mode = 'upi' AND status = 'paid' THEN amount ELSE 0 END), 0) AS upiCollected,
        COALESCE(SUM(CASE WHEN payment_mode = 'cod' AND status = 'paid' THEN amount ELSE 0 END), 0) AS cashCollected,
        COALESCE(SUM(CASE WHEN payment_mode = 'wallet' AND status = 'paid' THEN amount ELSE 0 END), 0) AS walletCollected,
        COALESCE(SUM(CASE WHEN tx_type = 'wallet_topup' THEN amount ELSE 0 END), 0) AS walletTopups
       FROM payment_transactions`
    )
    .get() as Record<string, number>;

  const pendingRow = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_status = 'pending' AND status != 'failed' THEN total_amount ELSE 0 END), 0) AS pendingReceivables,
        COALESCE(SUM(total_amount), 0) AS grossOrderValue
       FROM orders`
    )
    .get() as Record<string, number>;

  const transactions = db
    .prepare(
      `SELECT t.*, a.name AS agent_name
       FROM payment_transactions t
       LEFT JOIN delivery_agents a ON a.id = t.collected_by_agent_id
       ORDER BY t.id DESC
       LIMIT 40`
    )
    .all();

  res.json({
    summary: {
      ...totals,
      ...pendingRow,
    },
    transactions,
  });
});

// --- DEMAND FORECASTING & PROACTIVE REORDER REMINDERS ---
businessRouter.get('/intelligence/forecast', (_req, res) => {
  const areaDemand = db
    .prepare(
      `SELECT
        area_name,
        pincode,
        COUNT(*) AS historical_orders,
        SUM(can_count) AS total_cans_ordered,
        ROUND(AVG(can_count), 1) AS avg_cans_per_order
       FROM orders
       GROUP BY area_name, pincode
       ORDER BY total_cans_ordered DESC
       LIMIT 12`
    )
    .all() as Array<{
    area_name: string;
    pincode: string;
    historical_orders: number;
    total_cans_ordered: number;
    avg_cans_per_order: number;
  }>;

  // Estimate tomorrow's demand & recommended vehicles (capacity: 60 cans per vehicle)
  const areaForecast = areaDemand.map((a) => {
    const predictedTomorrowCans = Math.max(8, Math.round(a.total_cans_ordered * 0.35 + a.avg_cans_per_order * 2));
    const recommendedVehicles = Math.max(1, Math.ceil(predictedTomorrowCans / 60));
    return {
      ...a,
      predictedTomorrowCans,
      recommendedVehicles,
    };
  });

  // Customers due for reorder or churned (stopped ordering > 2x avg_reorder_days)
  const customers = db.prepare('SELECT * FROM customers ORDER BY last_order_at ASC LIMIT 50').all() as Array<{
    id: number;
    whatsapp_number: string;
    name: string;
    area_name: string;
    cans_held: number;
    avg_reorder_days: number;
    last_order_at: string | null;
    preferred_lang: string;
  }>;

  const now = Date.now();
  const reorderReminders: Array<Record<string, unknown>> = [];
  const churnAlerts: Array<Record<string, unknown>> = [];

  for (const c of customers) {
    const daysSince = c.last_order_at
      ? Math.max(0, Math.round((now - new Date(c.last_order_at).getTime()) / 86400000))
      : 10;

    if (daysSince >= c.avg_reorder_days * 2) {
      churnAlerts.push({ ...c, daysSinceLastOrder: daysSince, risk: 'churn' });
    } else if (daysSince >= c.avg_reorder_days - 1) {
      reorderReminders.push({ ...c, daysSinceLastOrder: daysSince, suggestedCans: Math.max(2, Math.min(4, c.cans_held || 2)) });
    }
  }

  res.json({
    areaForecast,
    reorderReminders,
    churnAlerts,
  });
});

businessRouter.post('/intelligence/remind/:customerId', async (req, res) => {
  const id = Number(req.params.customerId);
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as
    | { id: number; whatsapp_number: string; name: string; preferred_lang: string; cans_held: number }
    | undefined;
  if (!cust) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }

  const cans = Math.max(2, Math.min(4, cust.cans_held || 2));
  const msg =
    `Hi ${cust.name}! Looks like you might be running low on drinking water.\n` +
    `Shall we send ${cans} × 20L cans tomorrow? Just reply "Repeat" for 1-tap booking! — Shakthi Waters`;

  await sendWhatsAppMessage({
    to: cust.whatsapp_number,
    body: msg,
    messageType: 'status_update',
  });

  res.json({ sent: true, to: cust.whatsapp_number });
});

// --- ROUTE OPTIMIZATION & ETA ---
businessRouter.get('/routes/plan', (req, res) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));
  const routes = buildOptimizedRoutesForDate(date);
  res.json({ date, routes });
});

businessRouter.post('/routes/optimize', async (req, res) => {
  const date = String(req.body?.date || new Date().toISOString().slice(0, 10));
  const notifyWhatsApp = Boolean(req.body?.notifyWhatsApp);
  const result = await publishOptimizedRoutes(date, notifyWhatsApp);
  res.json({ date, ...result });
});
