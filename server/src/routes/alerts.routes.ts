import { Router } from 'express';
import { db } from '../db/database.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';

export const alertsRouter = Router();

alertsRouter.get('/', (req, res) => {
  const status = req.query.status ? String(req.query.status) : '';
  const where = status === 'open' || status === 'resolved' ? 'WHERE status = ?' : '';
  const params = where ? [status] : [];

  const rows = db
    .prepare(`SELECT * FROM customer_alerts ${where} ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, id DESC LIMIT 100`)
    .all(...params);

  res.json({ data: rows });
});

alertsRouter.post('/:id/reply', async (req, res) => {
  const id = Number(req.params.id);
  const replyText = String(req.body?.reply || '').trim();

  if (!replyText) {
    res.status(400).json({ error: 'Reply text is required.' });
    return;
  }

  const alert = db.prepare('SELECT * FROM customer_alerts WHERE id = ?').get(id) as
    | { id: number; whatsapp_number: string; customer_name: string; order_code: string | null }
    | undefined;

  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE customer_alerts SET reply = ?, status = 'resolved', resolved_at = ? WHERE id = ?`
  ).run(replyText, now, id);

  await sendWhatsAppMessage({
    to: alert.whatsapp_number,
    body: `AquaFlow Support Reply${alert.order_code ? ` (${alert.order_code})` : ''}:\n${replyText}`,
    messageType: 'alert_reply',
    orderCode: alert.order_code,
  });

  res.json({ id, status: 'resolved', reply: replyText, resolvedAt: now });
});
