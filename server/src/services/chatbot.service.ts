import { db, generateInvoiceNumber, generateNextOrderCode, getCanUnitPrice } from '../db/database.js';
import { resolveCoordinates } from '../db/geo.js';
import { upsertCustomer } from '../db/seed.js';
import {
  logInboundWhatsAppMessage,
  sendOrderStatusNotification,
  sendWhatsAppMessage,
  STATUS_LABELS,
  type OrderStatus,
} from './whatsapp.service.js';

interface SessionDraft {
  orderType?: 'home' | 'commercial';
  isSubscription?: boolean;
  frequency?: 'daily' | 'alternate' | 'weekly';
  customerName?: string;
  contactPhone?: string;
  festivalName?: string;
  peopleCount?: number;
  canSize?: string;
  canCount?: number;
  address?: string;
  areaName?: string;
  pincode?: string;
  landmark?: string;
  preferredDate?: string;
  preferredTime?: string;
  paymentMode?: 'upi' | 'cod' | 'wallet';
}

const CAN_SIZES: Record<string, string> = {
  '1': '20L Can',
  '2': '10L Can',
  '3': '5L Jar',
  '4': '1L Case (12)',
};

const TIME_SLOTS: Record<string, string> = {
  '1': '07:00 AM - 09:00 AM',
  '2': '09:00 AM - 11:00 AM',
  '3': '11:00 AM - 01:00 PM',
  '4': '02:00 PM - 04:00 PM',
  '5': '04:00 PM - 06:00 PM',
};

const PAYMENT_MODES: Record<string, 'upi' | 'cod' | 'wallet'> = {
  '1': 'upi',
  '2': 'cod',
  '3': 'wallet',
};

function mainMenuText(): string {
  return (
    `Welcome to SHAKTHI WATERS\n\n` +
    `Reply with an option number:\n` +
    `1. Home Order (Household Water Cans)\n` +
    `2. Commercial Order (Office / Shop / Bulk)\n` +
    `3. My Active Orders Right Now\n` +
    `4. Send a Query / Alert to Support\n` +
    `5. 1-Tap Repeat Last Order\n` +
    `6. Start Recurring Subscription\n` +
    `7. Cancel an Active Order\n\n` +
    `Type "Menu" anytime to restart.`
  );
}

function saveSession(whatsappNumber: string, state: string, draft: SessionDraft): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_sessions (whatsapp_number, state, draft_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(whatsapp_number) DO UPDATE SET state = excluded.state, draft_json = excluded.draft_json, updated_at = excluded.updated_at`
  ).run(whatsappNumber, state, JSON.stringify(draft), now);
}

function getSession(whatsappNumber: string): { state: string; draft: SessionDraft } {
  const row = db
    .prepare('SELECT state, draft_json FROM chat_sessions WHERE whatsapp_number = ?')
    .get(whatsappNumber) as { state: string; draft_json: string } | undefined;

  if (!row) {
    return { state: 'MENU', draft: {} };
  }
  try {
    return { state: row.state, draft: JSON.parse(row.draft_json) as SessionDraft };
  } catch {
    return { state: 'MENU', draft: {} };
  }
}

async function repeatLastOrder(from: string): Promise<{ reply: string; createdOrderCode?: string }> {
  const last = db
    .prepare('SELECT * FROM orders WHERE whatsapp_number = ? ORDER BY id DESC LIMIT 1')
    .get(from) as Record<string, unknown> | undefined;

  if (!last) {
    const reply = `No previous order found for ${from}. Reply "1" to place your first order!`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply };
  }

  const orderCode = generateNextOrderCode();
  const invoiceNumber = generateInvoiceNumber(orderCode);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const canSize = String(last.can_size || '20L Can');
  const canCount = Number(last.can_count || 2);
  const unitPrice = getCanUnitPrice(canSize);
  const totalAmount = unitPrice * canCount;
  const payMode = String(last.payment_mode || 'cod');

  db.prepare(
    `INSERT INTO orders (
      order_code, order_type, whatsapp_number, contact_phone, customer_name,
      can_size, can_count, address, area_name, pincode, landmark, lat, lng,
      preferred_date, preferred_time, status, booked_at, updated_at,
      unit_price, total_amount, payment_mode, payment_status, invoice_number
    ) VALUES (?, 'home', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'order_made', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orderCode,
    from,
    String(last.contact_phone || from),
    String(last.customer_name || 'Customer'),
    canSize,
    canCount,
    String(last.address || ''),
    String(last.area_name || ''),
    String(last.pincode || ''),
    String(last.landmark || ''),
    typeof last.lat === 'number' ? last.lat : null,
    typeof last.lng === 'number' ? last.lng : null,
    tomorrow,
    String(last.preferred_time || '09:00 AM - 11:00 AM'),
    now,
    now,
    unitPrice,
    totalAmount,
    payMode,
    payMode === 'wallet' || payMode === 'upi' ? 'paid' : 'pending',
    invoiceNumber
  );

  await sendOrderStatusNotification({
    order_code: orderCode,
    whatsapp_number: from,
    contact_phone: String(last.contact_phone || from),
    customer_name: String(last.customer_name || 'Customer'),
    can_size: canSize,
    can_count: canCount,
    status: 'order_made',
    preferred_date: tomorrow,
    preferred_time: String(last.preferred_time || '09:00 AM - 11:00 AM'),
    total_amount: totalAmount,
    payment_mode: payMode,
    invoice_number: invoiceNumber,
  });

  const reply = `Repeat Order Confirmed — ${orderCode}`;
  return { reply, createdOrderCode: orderCode };
}

export async function handleIncomingWhatsAppMessage(
  from: string,
  rawText: string
): Promise<{ reply: string; state: string; createdOrderCode?: string }> {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  logInboundWhatsAppMessage(from, text);

  const session = getSession(from);

  // 1-Tap Repeat shortcut anywhere
  if (lower === 'repeat' || lower === 'reorder') {
    saveSession(from, 'AWAIT_MENU', {});
    const res = await repeatLastOrder(from);
    return { ...res, state: 'AWAIT_MENU' };
  }

  // Global reset commands
  if (['hi', 'hello', 'hey', 'menu', 'start', 'restart'].includes(lower)) {
    saveSession(from, 'AWAIT_MENU', {});
    const reply = mainMenuText();
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'AWAIT_MENU' };
  }

  const draft: SessionDraft = { ...session.draft };

  if (session.state === 'MENU' || session.state === 'AWAIT_MENU') {
    if (text === '1' || lower.includes('home') || lower.includes('book')) {
      draft.orderType = 'home';
      draft.isSubscription = false;
      saveSession(from, 'ASK_NAME', draft);
      const reply = `Home Water Can Order\n\nPlease enter your Name:`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_NAME' };
    }

    if (text === '2' || lower.includes('commercial') || lower.includes('office') || lower.includes('bulk')) {
      draft.orderType = 'commercial';
      draft.isSubscription = false;
      saveSession(from, 'ASK_NAME', draft);
      const reply = `Commercial Water Supply Order\n\nPlease enter the Contact / Manager Name:`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_NAME' };
    }

    if (text === '3' || lower.includes('track') || lower.includes('active') || lower.includes('status')) {
      const orders = db
        .prepare(
          `SELECT order_code, order_type, can_count, can_size, status, preferred_date, preferred_time, eta_time
           FROM orders
           WHERE whatsapp_number = ?
             AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
           ORDER BY id DESC
           LIMIT 5`
        )
        .all(from) as Array<{
        order_code: string;
        order_type: string;
        can_count: number;
        can_size: string;
        status: OrderStatus;
        preferred_date: string;
        preferred_time: string;
        eta_time: string | null;
      }>;

      const cust = db
        .prepare('SELECT cans_held, deposit_amount, wallet_balance FROM customers WHERE whatsapp_number = ?')
        .get(from) as { cans_held: number; deposit_amount: number; wallet_balance: number } | undefined;

      const ledgerLine = cust
        ? `\n\nAccount Summary:\nCans Held: ${cust.cans_held} · Deposit: ₹${cust.deposit_amount} · Wallet: ₹${cust.wallet_balance}`
        : '';

      const reply =
        (orders.length === 0
          ? `You have no active orders right now for ${from}.\nReply "1" for Home Order or "2" for Commercial Order.`
          : `Your Active Orders Right Now:\n\n` +
            orders
              .map(
                (o) =>
                  `${o.order_code} (${o.order_type === 'commercial' ? 'Commercial' : 'Home'})\n` +
                  `Items: ${o.can_count} × ${o.can_size}\n` +
                  `Status: ${STATUS_LABELS[o.status]}${o.eta_time ? ` · ETA ${o.eta_time}` : ''}\n` +
                  `Slot: ${o.preferred_date} · ${o.preferred_time}`
              )
              .join('\n\n') +
            `\n\nTo cancel an active order, reply "7".`) +
        ledgerLine;

      saveSession(from, 'AWAIT_MENU', {});
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'AWAIT_MENU' };
    }

    if (text === '7' || lower.startsWith('cancel')) {
      const activeOrders = db
        .prepare(
          `SELECT id, order_code, can_count, can_size, status, preferred_date
           FROM orders
           WHERE whatsapp_number = ?
             AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
           ORDER BY id DESC
           LIMIT 5`
        )
        .all(from) as Array<{
        id: number;
        order_code: string;
        can_count: number;
        can_size: string;
        status: OrderStatus;
        preferred_date: string;
      }>;

      if (activeOrders.length === 0) {
        const reply = `You have no active orders to cancel right now.\nReply "Menu" for options.`;
        saveSession(from, 'AWAIT_MENU', {});
        await sendWhatsAppMessage({ to: from, body: reply });
        return { reply, state: 'AWAIT_MENU' };
      }

      const match = text.match(/AQ-\d+/i);
      if (match) {
        const target = activeOrders.find((o) => o.order_code.toUpperCase() === match[0].toUpperCase());
        if (target) {
          db.prepare(`UPDATE orders SET status = 'cancelled', failure_reason = 'Cancelled by customer in WhatsApp', updated_at = ? WHERE id = ?`).run(
            new Date().toISOString(),
            target.id
          );
          const reply = `Order ${target.order_code} (${target.can_count} × ${target.can_size}) has been cancelled.\nReply "Menu" anytime.`;
          saveSession(from, 'AWAIT_MENU', {});
          await sendWhatsAppMessage({ to: from, body: reply, messageType: 'status_update', orderCode: target.order_code });
          return { reply, state: 'AWAIT_MENU' };
        }
      }

      saveSession(from, 'ASK_CANCEL_CODE', {});
      const reply =
        `Select an Active Order to Cancel (reply with Order ID, e.g. ${activeOrders[0].order_code}):\n\n` +
        activeOrders
          .map((o) => `• ${o.order_code} — ${o.can_count} × ${o.can_size} (${STATUS_LABELS[o.status]}, ${o.preferred_date})`)
          .join('\n') +
        `\n\nOr reply "Menu" to keep your orders.`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_CANCEL_CODE' };
    }

    if (text === '4' || lower.includes('query') || lower.includes('alert') || lower.includes('help')) {
      saveSession(from, 'ASK_QUERY', {});
      const reply = `Customer Support & Alerts\n\nType your question or issue (include Order ID if applicable). Our owner team will be alerted immediately.`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_QUERY' };
    }

    if (text === '5') {
      saveSession(from, 'AWAIT_MENU', {});
      const res = await repeatLastOrder(from);
      return { ...res, state: 'AWAIT_MENU' };
    }

    if (text === '6' || lower.includes('sub')) {
      draft.orderType = 'home';
      draft.isSubscription = true;
      saveSession(from, 'ASK_SUB_FREQ', draft);
      const reply = `Recurring Water Subscription\n\nChoose Delivery Frequency:\n1. Daily\n2. Alternate Days\n3. Weekly`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_SUB_FREQ' };
    }

    const reply = mainMenuText();
    saveSession(from, 'AWAIT_MENU', {});
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'AWAIT_MENU' };
  }

  if (session.state === 'ASK_CANCEL_CODE') {
    const code = text.toUpperCase();
    const order = db
      .prepare(
        `SELECT id, order_code, can_count, can_size
         FROM orders
         WHERE whatsapp_number = ? AND order_code = ?
           AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')`
      )
      .get(from, code) as { id: number; order_code: string; can_count: number; can_size: string } | undefined;

    if (!order) {
      const reply = `Could not find an active order with ID "${text}". Please enter a valid active Order ID (e.g. AQ-100001) or reply "Menu":`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_CANCEL_CODE' };
    }

    db.prepare(
      `UPDATE orders SET status = 'cancelled', failure_reason = 'Cancelled by customer in WhatsApp', updated_at = ? WHERE id = ?`
    ).run(new Date().toISOString(), order.id);

    saveSession(from, 'AWAIT_MENU', {});
    const reply =
      `Order Cancelled — ${order.order_code}\n` +
      `Your order (${order.can_count} × ${order.can_size}) has been cancelled.\n` +
      `Reply "Menu" anytime to place a new order.`;
    await sendWhatsAppMessage({ to: from, body: reply, messageType: 'status_update', orderCode: order.order_code });
    return { reply, state: 'AWAIT_MENU' };
  }

  if (session.state === 'ASK_SUB_FREQ') {
    const freqMap: Record<string, 'daily' | 'alternate' | 'weekly'> = { '1': 'daily', '2': 'alternate', '3': 'weekly' };
    const chosen = freqMap[text] || (['daily', 'alternate', 'weekly'].includes(lower) ? (lower as 'daily' | 'alternate' | 'weekly') : null);
    if (!chosen) {
      const reply = `Reply 1 (Daily), 2 (Alternate Days), or 3 (Weekly):`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_SUB_FREQ' };
    }
    draft.frequency = chosen;
    saveSession(from, 'ASK_NAME', draft);
    const reply = `Frequency set to ${chosen.toUpperCase()}.\n\nPlease enter your Name:`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_NAME' };
  }

  if (session.state === 'ASK_QUERY') {
    const orderMatch = text.match(/AQ-\d+/i);
    const lastOrder = db
      .prepare('SELECT customer_name, order_code FROM orders WHERE whatsapp_number = ? ORDER BY id DESC LIMIT 1')
      .get(from) as { customer_name: string; order_code: string } | undefined;

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO customer_alerts (whatsapp_number, customer_name, order_code, message, status, created_at)
       VALUES (?, ?, ?, ?, 'open', ?)`
    ).run(
      from,
      lastOrder?.customer_name || 'WhatsApp Customer',
      orderMatch ? orderMatch[0].toUpperCase() : lastOrder?.order_code || null,
      text,
      now
    );

    saveSession(from, 'AWAIT_MENU', {});
    const reply =
      `Alert Received!\n\n` +
      `Your query has been sent to Shakthi Waters Owner Dashboard. We will reply right here shortly.\n\n` +
      `Reply "Menu" anytime.`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'AWAIT_MENU' };
  }

  if (session.state === 'ASK_NAME') {
    draft.customerName = text;
    saveSession(from, 'ASK_CONTACT_PHONE', draft);
    const reply = `Thanks, ${draft.customerName}!\n\nEnter Contact Phone Number for delivery (or reply "same" to use ${from}):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_CONTACT_PHONE' };
  }

  if (session.state === 'ASK_CONTACT_PHONE') {
    draft.contactPhone = lower === 'same' ? from : text;

    if (draft.orderType === 'commercial') {
      saveSession(from, 'ASK_FESTIVAL_NAME', draft);
      const reply = `What is the Business / Office / Commercial Site Name? (e.g. Tech Park, Hotel, Shop, Hospital):`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_FESTIVAL_NAME' };
    }

    saveSession(from, 'ASK_CAN_SIZE', draft);
    const reply = `Choose Can Size:\n1. 20L Can (₹45)\n2. 10L Can (₹30)\n3. 5L Jar (₹25)\n4. 1L Case x12 (₹120)`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_CAN_SIZE' };
  }

  if (session.state === 'ASK_FESTIVAL_NAME') {
    draft.festivalName = text;
    saveSession(from, 'ASK_PEOPLE_COUNT', draft);
    const reply = `Approximately how many staff / people at "${draft.festivalName}"? (e.g. 100):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_PEOPLE_COUNT' };
  }

  if (session.state === 'ASK_PEOPLE_COUNT') {
    const people = parseInt(text.replace(/\D/g, ''), 10);
    if (!people || people < 1) {
      const reply = `Please enter a valid number of people (e.g. 150):`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_PEOPLE_COUNT' };
    }
    draft.peopleCount = people;
    const suggestedCans = Math.max(5, Math.ceil(people / 8));
    saveSession(from, 'ASK_CAN_SIZE', draft);
    const reply =
      `Noted: ${people} guests (Recommended: ~${suggestedCans} × 20L cans).\n\n` +
      `Choose Can Size:\n1. 20L Can (₹45)\n2. 10L Can (₹30)\n3. 5L Jar (₹25)\n4. 1L Case x12 (₹120)`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_CAN_SIZE' };
  }

  if (session.state === 'ASK_CAN_SIZE') {
    const chosen = CAN_SIZES[text] || (Object.values(CAN_SIZES).find((s) => s.toLowerCase().includes(lower)) ?? null);
    if (!chosen) {
      const reply = `Reply 1, 2, 3, or 4:\n1. 20L Can\n2. 10L Can\n3. 5L Jar\n4. 1L Case (12)`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_CAN_SIZE' };
    }
    draft.canSize = chosen;
    saveSession(from, 'ASK_CAN_COUNT', draft);
    const hint = draft.peopleCount ? ` (Suggested: ${Math.max(5, Math.ceil(draft.peopleCount / 8))})` : '';
    const reply = `How many ${chosen}s do you need?${hint}`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_CAN_COUNT' };
  }

  if (session.state === 'ASK_CAN_COUNT') {
    const count = parseInt(text.replace(/\D/g, ''), 10);
    if (!count || count < 1 || count > 5000) {
      const reply = `Please enter a valid number of cans (1 - 5000):`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_CAN_COUNT' };
    }
    draft.canCount = count;
    saveSession(from, 'ASK_ADDRESS', draft);
    const reply =
      draft.orderType === 'commercial'
        ? `Please enter the Commercial / Business Delivery Address:`
        : `Please enter your Home Delivery Address (House/Flat No, Street):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_ADDRESS' };
  }

  if (session.state === 'ASK_ADDRESS') {
    draft.address = text;
    saveSession(from, 'ASK_AREA', draft);
    const reply = `Enter your Area / Locality Name (e.g. Indiranagar, Koramangala, Whitefield, Jayanagar):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_AREA' };
  }

  if (session.state === 'ASK_AREA') {
    draft.areaName = text;
    saveSession(from, 'ASK_PINCODE', draft);
    const reply = `Enter your 6-digit Pincode (e.g. 560038):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_PINCODE' };
  }

  if (session.state === 'ASK_PINCODE') {
    const pin = text.replace(/\D/g, '');
    if (pin.length < 5 || pin.length > 6) {
      const reply = `Please enter a valid 6-digit Pincode (e.g. 560038):`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_PINCODE' };
    }
    draft.pincode = pin;
    saveSession(from, 'ASK_LANDMARK', draft);
    const reply = `Enter a nearby Landmark (e.g. Near Metro Station, Opposite Park):`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_LANDMARK' };
  }

  if (session.state === 'ASK_LANDMARK') {
    draft.landmark = text;
    if (draft.isSubscription) {
      draft.preferredDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      saveSession(from, 'ASK_TIME', draft);
      const reply =
        `Choose Preferred Subscription Time Slot:\n` +
        `1. 07:00 AM - 09:00 AM\n2. 09:00 AM - 11:00 AM\n3. 11:00 AM - 01:00 PM\n4. 02:00 PM - 04:00 PM\n5. 04:00 PM - 06:00 PM`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_TIME' };
    }
    saveSession(from, 'ASK_DATE', draft);
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const reply = `Preferred Delivery Date:\nReply "today" (${today}), "tomorrow" (${tomorrow}), or YYYY-MM-DD:`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_DATE' };
  }

  if (session.state === 'ASK_DATE') {
    let prefDate = text;
    if (lower === 'today') prefDate = new Date().toISOString().slice(0, 10);
    else if (lower === 'tomorrow') prefDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const reply = `Please reply "today", "tomorrow", or a valid date like 2026-12-15:`;
      await sendWhatsAppMessage({ to: from, body: reply });
      return { reply, state: 'ASK_DATE' };
    }
    draft.preferredDate = prefDate;
    saveSession(from, 'ASK_TIME', draft);
    const reply =
      `Choose Preferred Delivery Time Slot:\n` +
      `1. 07:00 AM - 09:00 AM\n2. 09:00 AM - 11:00 AM\n3. 11:00 AM - 01:00 PM\n4. 02:00 PM - 04:00 PM\n5. 04:00 PM - 06:00 PM`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_TIME' };
  }

  if (session.state === 'ASK_TIME') {
    draft.preferredTime = TIME_SLOTS[text] || text;
    saveSession(from, 'ASK_PAYMENT', draft);
    const total = getCanUnitPrice(draft.canSize || '20L Can') * (draft.canCount || 1);
    const reply =
      `Total Amount: ₹${total}\n\n` +
      `Select Payment Mode:\n` +
      `1. UPI Payment Link\n` +
      `2. Cash on Delivery (COD)\n` +
      `3. Prepaid Wallet`;
    await sendWhatsAppMessage({ to: from, body: reply });
    return { reply, state: 'ASK_PAYMENT' };
  }

  if (session.state === 'ASK_PAYMENT') {
    const payMode = PAYMENT_MODES[text] || (['upi', 'cod', 'wallet'].includes(lower) ? (lower as 'upi' | 'cod' | 'wallet') : 'cod');
    draft.paymentMode = payMode;
    const now = new Date().toISOString();
    const coords = resolveCoordinates(draft.areaName || '', draft.pincode || '');

    upsertCustomer({
      whatsapp_number: from,
      name: draft.customerName || 'Customer',
      address: draft.address || '',
      area_name: draft.areaName || '',
      pincode: draft.pincode || '',
      landmark: draft.landmark || '',
      lat: coords.lat,
      lng: coords.lng,
      preferred_lang: 'en',
    });

    if (draft.isSubscription) {
      db.prepare(
        `INSERT INTO subscriptions (whatsapp_number, customer_name, can_size, can_count, frequency, preferred_time, address, area_name, pincode, landmark, payment_mode, active, next_delivery_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        from,
        draft.customerName || 'Customer',
        draft.canSize || '20L Can',
        draft.canCount || 2,
        draft.frequency || 'alternate',
        draft.preferredTime || '09:00 AM - 11:00 AM',
        draft.address || '',
        draft.areaName || '',
        draft.pincode || '',
        draft.landmark || '',
        payMode,
        draft.preferredDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        now
      );

      saveSession(from, 'AWAIT_MENU', {});
      const reply =
        `Subscription Activated!\n\n` +
        `Plan: ${draft.canCount} × ${draft.canSize} (${draft.frequency?.toUpperCase()})\n` +
        `Next Delivery: ${draft.preferredDate} · ${draft.preferredTime}\n` +
        `Payment: ${payMode.toUpperCase()}\n\n` +
        `Thank you for subscribing to Shakthi Waters!`;
      await sendWhatsAppMessage({ to: from, body: reply, messageType: 'status_update' });
      return { reply, state: 'AWAIT_MENU' };
    }

    const orderCode = generateNextOrderCode();
    const invoiceNumber = generateInvoiceNumber(orderCode);
    const unitPrice = getCanUnitPrice(draft.canSize || '20L Can');
    const totalAmount = unitPrice * (draft.canCount || 1);
    const paymentStatus = payMode === 'upi' || payMode === 'wallet' ? 'paid' : 'pending';

    db.prepare(
      `INSERT INTO orders (
        order_code, order_type, whatsapp_number, contact_phone, customer_name,
        can_size, can_count, festival_name, people_count,
        address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, booked_at, updated_at,
        unit_price, total_amount, payment_mode, payment_status, invoice_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'order_made', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderCode,
      draft.orderType || 'home',
      from,
      draft.contactPhone || from,
      draft.customerName || 'Customer',
      draft.canSize || '20L Can',
      draft.canCount || 1,
      draft.festivalName || null,
      draft.peopleCount || null,
      draft.address || '',
      draft.areaName || '',
      draft.pincode || '',
      draft.landmark || '',
      coords.lat,
      coords.lng,
      draft.preferredDate || now.slice(0, 10),
      draft.preferredTime || '09:00 AM - 11:00 AM',
      now,
      now,
      unitPrice,
      totalAmount,
      payMode,
      paymentStatus,
      invoiceNumber
    );

    if (paymentStatus === 'paid') {
      db.prepare(
        `INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'order_payment', 'paid', ?)`
      ).run(orderCode, from, draft.customerName || 'Customer', totalAmount, payMode, now);
    }

    saveSession(from, 'AWAIT_MENU', {});

    await sendOrderStatusNotification({
      order_code: orderCode,
      whatsapp_number: from,
      contact_phone: draft.contactPhone || from,
      customer_name: draft.customerName || 'Customer',
      can_size: draft.canSize || '20L Can',
      can_count: draft.canCount || 1,
      status: 'order_made',
      preferred_date: draft.preferredDate || now.slice(0, 10),
      preferred_time: draft.preferredTime || '09:00 AM - 11:00 AM',
      total_amount: totalAmount,
      payment_mode: payMode,
      invoice_number: invoiceNumber,
    });

    return { reply: `Order Confirmed — ${orderCode}`, state: 'AWAIT_MENU', createdOrderCode: orderCode };
  }

  saveSession(from, 'AWAIT_MENU', {});
  const reply = mainMenuText();
  await sendWhatsAppMessage({ to: from, body: reply });
  return { reply, state: 'AWAIT_MENU' };
}
