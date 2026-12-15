import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/database.js';
import { sendDeliveryOtpWhatsApp } from '../services/whatsapp.service.js';

export const agentsRouter = Router();

function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return input.trim();
}

function serializeAgent(r: {
  id: number;
  name: string;
  phone: string;
  areas: string;
  pincodes: string;
  hub_lat: number;
  hub_lng: number;
  active: number;
  vehicle_info: string;
  pending_today?: number;
  delivered_today?: number;
  total_active?: number;
}) {
  return {
    ...r,
    areas: JSON.parse(r.areas || '[]') as string[],
    pincodes: JSON.parse(r.pincodes || '[]') as string[],
  };
}

// --- DELIVERY PARTNER PHONE + OTP AUTH ---

agentsRouter.post('/auth/request-otp', async (req, res) => {
  const rawPhone = String(req.body?.phone || '').trim();
  if (!rawPhone) {
    res.status(400).json({ error: 'Please enter your registered mobile number.' });
    return;
  }

  const normalized = normalizePhone(rawPhone);
  const agent = db
    .prepare(`SELECT * FROM delivery_agents WHERE phone = ? OR REPLACE(phone, '+91', '') = ?`)
    .get(normalized, normalized.replace(/^\+91/, '')) as
    | { id: number; name: string; phone: string; active: number }
    | undefined;

  if (!agent || !agent.active) {
    res.status(404).json({ error: 'Mobile number is not registered as an active Delivery Partner.' });
    return;
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO agent_otps (phone, otp_code, expires_at, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET otp_code = excluded.otp_code, expires_at = excluded.expires_at, created_at = excluded.created_at`
  ).run(agent.phone, otp, expiresAt, now.toISOString());

  // Deliver OTP via BhashSMS Authentication API (or Sandbox log)
  const sent = await sendDeliveryOtpWhatsApp(agent.phone, otp);

  res.json({
    sent: true,
    phone: agent.phone,
    agentName: agent.name,
    expiresInSeconds: 300,
    devOtp: sent.deliveredLive ? undefined : otp,
  });
});

agentsRouter.post('/auth/verify-otp', (req, res) => {
  const rawPhone = String(req.body?.phone || '').trim();
  const otp = String(req.body?.otp || '').trim();

  if (!rawPhone || otp.length !== 6) {
    res.status(400).json({ error: 'Enter your phone number and 6-digit OTP.' });
    return;
  }

  const normalized = normalizePhone(rawPhone);
  const record = db.prepare('SELECT * FROM agent_otps WHERE phone = ?').get(normalized) as
    | { phone: string; otp_code: string; expires_at: string }
    | undefined;

  if (!record || record.otp_code !== otp) {
    res.status(401).json({ error: 'Invalid OTP. Please check the code and try again.' });
    return;
  }

  if (new Date(record.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: 'OTP has expired. Please request a new OTP.' });
    return;
  }

  const agent = db.prepare('SELECT * FROM delivery_agents WHERE phone = ?').get(normalized) as
    | {
        id: number;
        name: string;
        phone: string;
        areas: string;
        pincodes: string;
        hub_lat: number;
        hub_lng: number;
        active: number;
        vehicle_info: string;
      }
    | undefined;

  if (!agent) {
    res.status(404).json({ error: 'Delivery partner not found.' });
    return;
  }

  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO agent_sessions (token, agent_id, created_at) VALUES (?, ?, ?)').run(
    token,
    agent.id,
    new Date().toISOString()
  );
  db.prepare('DELETE FROM agent_otps WHERE phone = ?').run(normalized);

  res.json({
    token,
    agent: serializeAgent(agent),
  });
});

agentsRouter.get('/auth/me', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const row = db
    .prepare(
      `SELECT a.*
       FROM agent_sessions s
       JOIN delivery_agents a ON a.id = s.agent_id
       WHERE s.token = ?`
    )
    .get(token) as
    | {
        id: number;
        name: string;
        phone: string;
        areas: string;
        pincodes: string;
        hub_lat: number;
        hub_lng: number;
        active: number;
        vehicle_info: string;
      }
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired' });
    return;
  }

  res.json({ agent: serializeAgent(row) });
});

agentsRouter.post('/auth/logout', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (token) {
    db.prepare('DELETE FROM agent_sessions WHERE token = ?').run(token);
  }
  res.json({ ok: true });
});

// --- AGENTS LIST & DAILY ORDERS ---

agentsRouter.get('/', (req, res) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));

  const rows = db
    .prepare(
      `SELECT
        a.*,
        (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.preferred_date = ? AND o.status NOT IN ('delivered', 'failed', 'cancelled')) AS pending_today,
        (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.preferred_date = ? AND o.status = 'delivered') AS delivered_today,
        (SELECT COUNT(*) FROM orders o WHERE o.assigned_agent_id = a.id AND o.status NOT IN ('delivered', 'failed', 'cancelled')) AS total_active
       FROM delivery_agents a
       ORDER BY a.id ASC`
    )
    .all(date, date) as Array<{
    id: number;
    name: string;
    phone: string;
    areas: string;
    pincodes: string;
    hub_lat: number;
    hub_lng: number;
    active: number;
    vehicle_info: string;
    pending_today: number;
    delivered_today: number;
    total_active: number;
  }>;

  res.json({ data: rows.map(serializeAgent) });
});

agentsRouter.get('/:id/orders', (req, res) => {
  const agentId = Number(req.params.id);
  const date = req.query.date ? String(req.query.date) : '';
  const includeAllDates = req.query.allDates === 'true';

  const where = ["o.assigned_agent_id = ?", "o.status != 'cancelled'"];
  const params: Array<string | number> = [agentId];

  if (!includeAllDates && date) {
    where.push('o.preferred_date = ?');
    params.push(date);
  }

  const rows = db
    .prepare(
      `SELECT o.*
       FROM orders o
       WHERE ${where.join(' AND ')}
       ORDER BY
         CASE o.status
           WHEN 'out_for_delivery' THEN 1
           WHEN 'in_transit' THEN 2
           WHEN 'picked' THEN 3
           WHEN 'order_made' THEN 4
           WHEN 'failed' THEN 5
           WHEN 'delivered' THEN 6
         END ASC,
         COALESCE(o.route_sequence, 9999) ASC,
         o.preferred_date ASC,
         o.id DESC
       LIMIT 200`
    )
    .all(...params);

  res.json({ data: rows });
});
