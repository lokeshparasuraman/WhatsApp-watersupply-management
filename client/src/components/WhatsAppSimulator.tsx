import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Package, RefreshCw, Send, Sparkles, XCircle } from 'lucide-react';
import { api } from '../api';
import { STATUS_LABELS, type Order, type WhatsAppMessage } from '../types';

interface WhatsAppSimulatorProps {
  onNotify: (msg: string) => void;
  onOrderOrAlertCreated: () => void;
}

const PRESET_PHONES = [
  { label: 'Priya Menon (Home)', phone: '+919900112233' },
  { label: 'Ramesh Iyer (Commercial)', phone: '+919900223344' },
  { label: 'New Customer', phone: '+919911223344' },
];

const QUICK_REPLIES = ['Menu', '1', '2', '3', '7', 'Repeat', '6', 'same', 'today'];

export function WhatsAppSimulator({ onNotify, onOrderOrAlertCreated }: WhatsAppSimulatorProps) {
  const [phone, setPhone] = useState('+919900112233');
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessagesAndOrders = useCallback(async () => {
    try {
      const [msgRes, ordRes] = await Promise.all([
        api.getWhatsAppMessages(phone),
        api.getOrders({ phone, activeOnly: true, limit: 10 }),
      ]);
      setMessages(msgRes.messages);
      setActiveOrders(ordRes.data);
    } catch {
      // ignore transient error
    }
  }, [phone]);

  useEffect(() => {
    loadMessagesAndOrders();
    const interval = setInterval(loadMessagesAndOrders, 3500);
    return () => clearInterval(interval);
  }, [loadMessagesAndOrders]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text) return;
    setSending(true);
    if (!customText) setInput('');
    try {
      const res = await api.sendSimulatedWhatsApp(phone, text);
      setMessages(res.messages);
      if (res.createdOrderCode) {
        onNotify(`WhatsApp Order ${res.createdOrderCode} created & synced to Owner Dashboard!`);
        onOrderOrAlertCreated();
      } else if (res.reply.includes('Alert Received')) {
        onNotify('Customer query alert pushed to Owner Dashboard!');
        onOrderOrAlertCreated();
      }
      await loadMessagesAndOrders();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleCancelActiveOrder = async (order: Order) => {
    setCancellingId(order.id);
    try {
      await api.cancelOrder(order.id, 'Cancelled by customer');
      onNotify(`Order ${order.order_code} cancelled — confirmation sent to WhatsApp!`);
      await loadMessagesAndOrders();
      onOrderOrAlertCreated();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">WhatsApp Customer Chatbot</h1>
          <p className="hero-subtitle">
            Book Home or Commercial water can orders, view active orders right now, cancel anytime, and receive live WhatsApp status updates.
          </p>
        </div>
        <button type="button" className="btn btn-glass btn-sm" onClick={loadMessagesAndOrders}>
          <RefreshCw size={14} />
          Sync Chat
        </button>
      </div>

      <div className="wa-layout">
        {/* Left Sidebar: Customer Identity + Active Orders Right Now */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: '100%' }}>
          <div className="glass-panel" style={{ padding: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>Simulate Customer Phone</div>
            <input
              className="glass-input"
              style={{ width: '100%', marginBottom: 12 }}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919900112233"
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {PRESET_PHONES.map((p) => (
                <button
                  key={p.phone}
                  type="button"
                  className="glass-card"
                  style={{
                    padding: '10px 14px',
                    textAlign: 'left',
                    background: phone === p.phone ? 'rgba(0, 113, 227, 0.12)' : undefined,
                  }}
                  onClick={() => setPhone(p.phone)}
                >
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{p.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{p.phone}</div>
                </button>
              ))}
            </div>
          </div>

          {/* User's Active Orders Right Now (with Cancel button) */}
          <div className="glass-panel" style={{ padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14.5 }}>
                <Package size={16} color="#0071e3" />
                Active Orders Right Now
              </span>
              <span className="pill pill-order_made">{activeOrders.length}</span>
            </div>

            {activeOrders.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No active orders right now for {phone}.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {activeOrders.map((o) => (
                  <div key={o.id} className="glass-card" style={{ padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>{o.order_code}</span>
                      <span className={`pill pill-${o.status}`} style={{ padding: '2px 8px', fontSize: 11 }}>
                        {STATUS_LABELS[o.status]}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-primary)', marginTop: 4 }}>
                      {o.can_count} × {o.can_size} · {o.order_type === 'commercial' ? 'Commercial' : 'Home'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {o.preferred_date} · {o.preferred_time}
                    </div>
                    <button
                      type="button"
                      className="btn btn-glass btn-sm"
                      style={{ marginTop: 8, width: '100%', color: '#e11d48', padding: '5px 10px', fontSize: 12 }}
                      disabled={cancellingId === o.id}
                      onClick={() => handleCancelActiveOrder(o)}
                    >
                      <XCircle size={13} />
                      {cancellingId === o.id ? 'Cancelling...' : 'Cancel Order'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel" style={{ padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
              <Sparkles size={15} color="#0071e3" />
              Quick Commands
            </div>
            <ul style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6, paddingLeft: 16 }}>
              <li><strong>1</strong> — Book Home Water Cans</li>
              <li><strong>2</strong> — Book Commercial Bulk Supply</li>
              <li><strong>3</strong> — View Active Orders Right Now</li>
              <li><strong>7</strong> — Cancel an Active Order in Chat</li>
            </ul>
          </div>
        </div>

        {/* Right Panel: Liquid Glass WhatsApp Chat Window */}
        <div className="glass-panel wa-phone-shell">
          <div className="wa-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 200px' }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  flexShrink: 0,
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #16a34a 0%, #22c55e 100%)',
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MessageCircle size={20} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>Waters Bot</div>
                <div style={{ fontSize: 12, color: '#15803d', fontWeight: 500, overflowWrap: 'anywhere' }}>
                  Chatting as {phone} · Automated Updates Active
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-soft-blue btn-sm" onClick={() => handleSend('Menu')}>
              Start Menu
            </button>
          </div>

          <div className="wa-messages">
            {messages.length === 0 ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-secondary)', maxWidth: 320 }}>
                <MessageCircle size={32} style={{ opacity: 0.35, marginBottom: 10 }} />
                <div style={{ fontWeight: 600, marginBottom: 6 }}>No messages yet for {phone}</div>
                <div style={{ fontSize: 13 }}>
                  Click <strong>Start Menu</strong> or type <strong>Hi</strong> below to book Home or Commercial water cans.
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`wa-bubble ${m.direction} ${m.message_type}`}>
                  {m.message_type === 'status_update' && (
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#0071e3', marginBottom: 4 }}>
                      LIVE ORDER UPDATE
                    </div>
                  )}
                  {m.message_type === 'alert_reply' && (
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#15803d', marginBottom: 4 }}>
                      OWNER SUPPORT REPLY
                    </div>
                  )}
                  <div>{m.body}</div>
                  <div
                    style={{
                      fontSize: 10.5,
                      opacity: 0.65,
                      marginTop: 5,
                      textAlign: m.direction === 'inbound' ? 'right' : 'left',
                    }}
                  >
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick Reply Chips */}
          <div style={{ display: 'flex', gap: 6, padding: '8px 16px 0', overflowX: 'auto', maxWidth: '100%', minWidth: 0, background: 'rgba(255,255,255,0.68)' }}>
            {QUICK_REPLIES.map((qr) => (
              <button
                key={qr}
                type="button"
                className="btn btn-glass btn-sm"
                style={{ padding: '5px 12px', fontSize: 12, flexShrink: 0, minHeight: 34 }}
                onClick={() => handleSend(qr)}
                disabled={sending}
              >
                {qr}
              </button>
            ))}
          </div>

          <div className="wa-input-bar">
            <input
              className="glass-input"
              style={{ flex: 1, minWidth: 0 }}
              placeholder="Type a WhatsApp message (e.g. Hi, 1, 2, 3, 7)..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !sending) handleSend();
              }}
            />
            <button type="button" className="btn btn-primary" disabled={sending || !input.trim()} onClick={() => handleSend()}>
              <Send size={15} />
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
