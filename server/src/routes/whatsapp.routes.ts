import { Router } from 'express';
import { db } from '../db/database.js';
import { handleIncomingWhatsAppMessage } from '../services/chatbot.service.js';

export const whatsappRouter = Router();

function extractInboundPayload(req: { body?: Record<string, unknown>; query?: Record<string, unknown> }): {
  from: string | null;
  text: string | null;
} {
  const b = req.body || {};
  const q = req.query || {};

  // BhashSMS Callback format (supports JSON body or query/form params: phone/mobile/from + text/message/msg)
  const rawFrom = b.phone ?? b.mobile ?? b.from ?? b.sender ?? q.phone ?? q.mobile ?? q.from ?? q.sender;
  const rawText = b.text ?? b.message ?? b.msg ?? b.body ?? q.text ?? q.message ?? q.msg ?? q.body;

  if (!rawFrom || !rawText) return { from: null, text: null };

  const digits = String(rawFrom).replace(/\D/g, '');
  const normalizedFrom = digits.length === 10 ? `+91${digits}` : `+${digits}`;
  return { from: normalizedFrom, text: String(rawText).trim() };
}

// BhashSMS Inbound Callback Webhook (supports both GET & POST callbacks)
whatsappRouter.all('/webhook', async (req, res) => {
  try {
    const { from, text } = extractInboundPayload(req);
    if (from && text) {
      await handleIncomingWhatsAppMessage(from, text);
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[BhashSMS Webhook Error]', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Local Interactive Simulator: Send an end-user message to the WhatsApp Chatbot
whatsappRouter.post('/simulate', async (req, res) => {
  const from = String(req.body?.from || '+919900112233').trim();
  const text = String(req.body?.text || '').trim();

  if (!text) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const result = await handleIncomingWhatsAppMessage(from, text);
  const messages = db
    .prepare(
      `SELECT * FROM whatsapp_messages
       WHERE whatsapp_number = ?
       ORDER BY id DESC
       LIMIT 60`
    )
    .all(from)
    .reverse();

  res.json({
    ...result,
    messages,
  });
});

// Fetch message thread for a given customer phone number (includes automated order status updates)
whatsappRouter.get('/messages', (req, res) => {
  const phone = String(req.query.phone || '+919900112233').trim();
  const messages = db
    .prepare(
      `SELECT * FROM whatsapp_messages
       WHERE whatsapp_number = ?
       ORDER BY id DESC
       LIMIT 80`
    )
    .all(phone)
    .reverse();

  const recentPhones = db
    .prepare(
      `SELECT whatsapp_number, MAX(created_at) AS last_at
       FROM whatsapp_messages
       GROUP BY whatsapp_number
       ORDER BY last_at DESC
       LIMIT 15`
    )
    .all();

  res.json({ messages, recentPhones });
});
