import { db } from '../db/database.js';

export type OrderStatus =
  | 'order_made'
  | 'picked'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  order_made: 'Order Made',
  picked: 'Picked Up',
  in_transit: 'In Transit',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  failed: 'Not Delivered',
  cancelled: 'Cancelled',
};

export interface SendMessageOptions {
  to: string;
  body: string;
  messageType?: 'chat' | 'status_update' | 'alert_reply' | 'otp';
  orderCode?: string | null;
  templateName?: string;
  templateParams?: string[];
  isAuthOtp?: boolean;
}

/**
 * BhashSMS requires 10-digit Indian mobile numbers without 91 / +91 prefix.
 */
function toBhashSmsPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

const DEFAULT_BHASHSMS_BASE_URL = 'http://bhashsms.com/api/sendmsg.php';
const DEFAULT_BHASHSMS_USER = 'MARVEL_ENERGY';
const DEFAULT_BHASHSMS_SENDER = 'BUZWAP';

function getBhashSmsConfig() {
  return {
    baseUrl: process.env.BHASHSMS_BASE_URL?.trim() || DEFAULT_BHASHSMS_BASE_URL,
    user: process.env.BHASHSMS_USER?.trim() || DEFAULT_BHASHSMS_USER,
    pass: process.env.BHASHSMS_PASS?.trim() || '',
    sender: process.env.BHASHSMS_SENDER?.trim() || DEFAULT_BHASHSMS_SENDER,
  };
}

function isBhashSmsConfigured(): boolean {
  const cfg = getBhashSmsConfig();
  return Boolean(cfg.user && cfg.pass && cfg.sender);
}

async function callBhashSmsApi(opts: SendMessageOptions): Promise<{ ok: boolean; responseId: string | null }> {
  if (!isBhashSmsConfigured()) {
    return { ok: false, responseId: null };
  }

  const { baseUrl, user, pass, sender } = getBhashSmsConfig();
  const phone = toBhashSmsPhone(opts.to);

  const params = new URLSearchParams({
    user,
    pass,
    sender,
    phone,
    priority: 'wa',
  });

  if (opts.isAuthOtp && opts.templateName) {
    // API #5: Authentication OTP Message
    params.set('text', opts.templateName);
    params.set('stype', 'auth');
    if (opts.templateParams?.length) {
      params.set('Params', opts.templateParams.join(','));
    }
  } else if (opts.templateName) {
    // API #2: Normal Text WA with Variables/Parameters
    params.set('text', opts.templateName);
    params.set('stype', 'normal');
    if (opts.templateParams?.length) {
      params.set('Params', opts.templateParams.join(','));
    }
  } else {
    // API #4: Normal Text After Customer Replies (Free-form chatbot session reply)
    params.set('text', opts.body);
    params.set('stype', 'normal');
    params.set('htype', 'normal');
  }

  try {
    const res = await fetch(`${baseUrl}?${params.toString()}`, { method: 'GET' });
    const raw = (await res.text()).trim();
    if (res.ok && !raw.toLowerCase().includes('error') && !raw.toLowerCase().includes('invalid')) {
      return { ok: true, responseId: raw.slice(0, 120) || null };
    }
    console.warn('[BhashSMS API] Failed:', res.status, raw);
    return { ok: false, responseId: null };
  } catch (err) {
    console.warn('[BhashSMS API] Network error:', err);
    return { ok: false, responseId: null };
  }
}

export async function sendWhatsAppMessage(
  opts: SendMessageOptions
): Promise<{ id: number; deliveredLive: boolean }> {
  const { to, body, messageType = 'chat', orderCode = null } = opts;
  const now = new Date().toISOString();

  const bhashRes = await callBhashSmsApi(opts);

  const info = db
    .prepare(
      `INSERT INTO whatsapp_messages (whatsapp_number, direction, body, message_type, order_code, meta_message_id, created_at)
       VALUES (?, 'outbound', ?, ?, ?, ?, ?)`
    )
    .run(to, body, messageType, orderCode, bhashRes.responseId, now);

  return { id: Number(info.lastInsertRowid), deliveredLive: bhashRes.ok };
}

export async function sendDeliveryOtpWhatsApp(
  phone: string,
  otp: string
): Promise<{ id: number; deliveredLive: boolean }> {
  const otpTemplate = process.env.BHASHSMS_OTP_TEMPLATE?.trim() || undefined;
  return sendWhatsAppMessage({
    to: phone,
    body: `Shakthi Waters Delivery Login OTP: ${otp}\nValid for 5 minutes. Do not share this code.`,
    messageType: 'otp',
    templateName: otpTemplate,
    templateParams: [otp],
    isAuthOtp: Boolean(otpTemplate),
  });
}

export function logInboundWhatsAppMessage(from: string, body: string): number {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO whatsapp_messages (whatsapp_number, direction, body, message_type, created_at)
       VALUES (?, 'inbound', ?, 'chat', ?)`
    )
    .run(from, body, now);
  return Number(info.lastInsertRowid);
}

const STATUS_TEMPLATE_ENV: Partial<Record<OrderStatus, string>> = {
  order_made: 'BHASHSMS_ORDER_CONFIRMED_TEMPLATE',
  picked: 'BHASHSMS_ORDER_PICKED_TEMPLATE',
  in_transit: 'BHASHSMS_ORDER_TRANSIT_TEMPLATE',
  out_for_delivery: 'BHASHSMS_ORDER_OUT_TEMPLATE',
  delivered: 'BHASHSMS_ORDER_DELIVERED_TEMPLATE',
  cancelled: 'BHASHSMS_ORDER_CANCELLED_TEMPLATE',
};

export async function sendOrderStatusNotification(order: {
  order_code: string;
  whatsapp_number: string;
  contact_phone: string;
  customer_name: string;
  can_size: string;
  can_count: number;
  status: OrderStatus;
  preferred_date: string;
  preferred_time: string;
  agent_name?: string | null;
  agent_phone?: string | null;
  total_amount?: number;
  payment_mode?: string;
  eta_time?: string | null;
  invoice_number?: string | null;
  empty_cans_returned?: number;
  failure_reason?: string | null;
}): Promise<void> {
  const agentLine = order.agent_name
    ? `\nDelivery Partner: ${order.agent_name}${order.agent_phone ? ` (${order.agent_phone})` : ''}`
    : '';
  const etaLine = order.eta_time ? `\nEstimated Arrival (ETA): ${order.eta_time}` : '';
  const amountLine = order.total_amount
    ? `\nTotal: ₹${order.total_amount} (${(order.payment_mode || 'cod').toUpperCase()})`
    : '';
  const invoiceLine = order.invoice_number ? `\nInvoice: ${order.invoice_number}` : '';
  const emptyLine =
    typeof order.empty_cans_returned === 'number' && order.empty_cans_returned > 0
      ? `\nEmpty Cans Returned: ${order.empty_cans_returned}`
      : '';

  const messages: Record<OrderStatus, string> = {
    order_made:
      `Shakthi Waters — Order Confirmed (${order.order_code})\n` +
      `Hi ${order.customer_name}, your order for ${order.can_count} × ${order.can_size} is confirmed.${amountLine}\n` +
      `Slot: ${order.preferred_date} (${order.preferred_time}).\n` +
      `We will notify you right here in WhatsApp as it moves.`,
    picked:
      `Order Picked Up — ${order.order_code}\n` +
      `Hi ${order.customer_name}, your ${order.can_count} × ${order.can_size} order has been loaded at Shakthi Waters hub.${agentLine}`,
    in_transit:
      `Order In Transit — ${order.order_code}\n` +
      `Hi ${order.customer_name}, your water cans (${order.can_count} × ${order.can_size}) are on the way to your area.${agentLine}${etaLine}`,
    out_for_delivery:
      `Out for Delivery — ${order.order_code}\n` +
      `Hi ${order.customer_name}, your delivery partner is heading to your doorstep with ${order.can_count} × ${order.can_size}!${agentLine}${etaLine}`,
    delivered:
      `Delivered & Invoice — ${order.order_code}\n` +
      `Hi ${order.customer_name}, your ${order.can_count} × ${order.can_size} water cans have been delivered.${emptyLine}${amountLine}${invoiceLine}\n` +
      `Thank you for choosing Shakthi Waters! Reply "Repeat" anytime to reorder in 1 tap.`,
    failed:
      `Delivery Attempt Missed — ${order.order_code}\n` +
      `Hi ${order.customer_name}, we could not complete delivery today.${order.failure_reason ? `\nReason: ${order.failure_reason}` : ''}\n` +
      `Reply "Menu" or "4" to reschedule your slot.`,
    cancelled:
      `Order Cancelled — ${order.order_code}\n` +
      `Hi ${order.customer_name}, your order (${order.can_count} × ${order.can_size}) has been cancelled.${order.failure_reason ? `\nNote: ${order.failure_reason}` : ''}\n` +
      `Reply "Menu" anytime to place a new Home or Commercial order.`,
  };

  const envKey = STATUS_TEMPLATE_ENV[order.status];
  const templateName = envKey ? process.env[envKey]?.trim() || undefined : undefined;
  const templateParams = [
    order.customer_name,
    order.order_code,
    `${order.can_count} x ${order.can_size}`,
    order.eta_time || `${order.preferred_date} ${order.preferred_time}`,
  ];

  const body = messages[order.status];
  await sendWhatsAppMessage({
    to: order.whatsapp_number,
    body,
    messageType: 'status_update',
    orderCode: order.order_code,
    templateName,
    templateParams,
  });

  if (order.status === 'delivered' && order.contact_phone && order.contact_phone !== order.whatsapp_number) {
    await sendWhatsAppMessage({
      to: order.contact_phone,
      body,
      messageType: 'status_update',
      orderCode: order.order_code,
      templateName,
      templateParams,
    });
  }
}
