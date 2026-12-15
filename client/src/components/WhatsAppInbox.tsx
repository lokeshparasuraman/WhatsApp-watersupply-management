import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Package, RefreshCw, Send, XCircle } from 'lucide-react';
import { api } from '../api';
import { ensureRealtimeStarted, getRealtimeConnection, useRealtimeEvent } from '../realtime';
import { STATUS_LABELS, type Order, type WhatsAppMessage } from '../types';

interface WhatsAppInboxProps {
  onNotify: (msg: string) => void;
  onOrderOrAlertCreated: () => void;
}

interface RecentPhone {
  whatsapp_number: string;
  last_at: string;
}

export function WhatsAppInbox({ onNotify, onOrderOrAlertCreated }: WhatsAppInboxProps) {
  const [phone, setPhone] = useState('');
  const [newPhoneInput, setNewPhoneInput] = useState('');
  const [recentPhones, setRecentPhones] = useState<RecentPhone[]>([]);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadInbox = useCallback(async (selectedPhone?: string) => {
    const target = selectedPhone ?? phone;
    try {
      const msgRes = await api.getWhatsAppMessages(target);
      setRecentPhones(msgRes.recentPhones || []);
      const resolvedPhone = target || msgRes.phone || '';
      if (!target && resolvedPhone) {
        setPhone(resolvedPhone);
      }
      setMessages(msgRes.messages || []);

      if (resolvedPhone) {
        const ordRes = await api.getOrders({ phone: resolvedPhone, activeOnly: true, limit: 10 });
        setActiveOrders(ordRes.data || []);
      } else {
        setActiveOrders([]);
      }
    } catch {
      // ignore transient error
    }
  }, [phone]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (!phone) return;
    const conn = getRealtimeConnection();
    void ensureRealtimeStarted().then(() => {
      conn.invoke('JoinConversationChannel', phone).catch(() => {});
    });
    return () => {
      conn.invoke('LeaveConversationChannel', phone).catch(() => {});
    };
  }, [phone]);

  useRealtimeEvent<{ phone?: string }>('WhatsAppMessageReceived', (payload) => {
    if (!payload?.phone || payload.phone === phone) {
      void loadInbox();
    } else {
      void api.getWhatsAppMessages(phone).then((res) => setRecentPhones(res.recentPhones || [])).catch(() => {});
    }
  });

  useRealtimeEvent('OrderChanged', () => {
    if (phone) {
      void api.getOrders({ phone, activeOnly: true, limit: 10 }).then((r) => setActiveOrders(r.data || [])).catch(() => {});
    }
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async () => {
    const text = input.trim();
    const recipient = (phone || newPhoneInput).trim();
    if (!text || !recipient) return;

    setSending(true);
    setInput('');
    try {
      const res = await api.sendWhatsAppMessage(recipient, text);
      setPhone(res.to);
      setMessages(res.messages || []);
      onNotify(
        res.deliveredLive
          ? `Sent WhatsApp message to ${res.to}`
          : `Message saved for ${res.to} (configure BhashSMS credentials for live delivery)`
      );
      await loadInbox(res.to);
    } catch (err) {
      setInput(text);
      onNotify((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSelectPhone = (target: string) => {
    setPhone(target);
    void loadInbox(target);
  };

  const handleCancelActiveOrder = async (order: Order) => {
    setCancellingId(order.id);
    try {
      await api.cancelOrder(order.id, 'Cancelled by customer');
      onNotify(`Order ${order.order_code} cancelled — confirmation sent to WhatsApp.`);
      await loadInbox();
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
          <h1 className="hero-title">Live WhatsApp Inbox</h1>
          <p className="hero-subtitle">
            Real-time customer conversations, automated order status updates, and direct replies via BhashSMS WhatsApp Business API.
          </p>
        </div>
        <button type="button" className="btn btn-glass btn-sm" onClick={() => loadInbox()}>
          <RefreshCw size={14} />
          Sync Chat
        </button>
      </div>

      <div className="wa-layout">
        {/* Left Sidebar: Recent Conversations + Active Orders */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: '100%' }}>
          <div className="glass-panel" style={{ padding: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>Conversations</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              <input
                className="glass-input"
                style={{ width: '100%', minWidth: 0 }}
                value={newPhoneInput}
                onChange={(e) => setNewPhoneInput(e.target.value)}
                placeholder="+91XXXXXXXXXX"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newPhoneInput.trim()) {
                    handleSelectPhone(newPhoneInput.trim());
                    setNewPhoneInput('');
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-soft-blue btn-sm"
                onClick={() => {
                  if (!newPhoneInput.trim()) return;
                  handleSelectPhone(newPhoneInput.trim());
                  setNewPhoneInput('');
                }}
              >
                Open
              </button>
            </div>

            {recentPhones.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No conversations yet. Inbound WhatsApp webhook messages will appear here live.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
                {recentPhones.map((p) => (
                  <button
                    key={p.whatsapp_number}
                    type="button"
                    className="glass-card"
                    style={{
                      padding: '10px 14px',
                      textAlign: 'left',
                      background: phone === p.whatsapp_number ? 'rgba(0, 113, 227, 0.12)' : undefined,
                    }}
                    onClick={() => handleSelectPhone(p.whatsapp_number)}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{p.whatsapp_number}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {new Date(p.last_at).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel" style={{ padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14.5 }}>
                <Package size={16} color="#0071e3" />
                Active Orders
              </span>
              <span className="pill pill-order_made">{activeOrders.length}</span>
            </div>

            {activeOrders.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {phone ? `No active orders for ${phone}.` : 'Select a conversation to view active orders.'}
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
        </div>

        {/* Right Panel: Live WhatsApp Thread */}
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
                <div style={{ fontWeight: 700, fontSize: 15 }}>{phone || 'WhatsApp Business Inbox'}</div>
                <div style={{ fontSize: 12, color: '#15803d', fontWeight: 500, overflowWrap: 'anywhere' }}>
                  Real-time SignalR sync active
                </div>
              </div>
            </div>
          </div>

          <div className="wa-messages">
            {messages.length === 0 ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-secondary)', maxWidth: 340 }}>
                <MessageCircle size={32} style={{ opacity: 0.35, marginBottom: 10 }} />
                <div style={{ fontWeight: 600, marginBottom: 6 }}>
                  {phone ? `No messages yet for ${phone}` : 'No conversation selected'}
                </div>
                <div style={{ fontSize: 13 }}>
                  Enter a customer phone number or select a conversation on the left to view live history and send a reply.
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

          <div className="wa-input-bar">
            <input
              className="glass-input"
              style={{ flex: 1, minWidth: 0 }}
              placeholder={phone ? `Reply to ${phone}...` : 'Select a phone number first...'}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !sending) void handleSend();
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={sending || !input.trim() || (!phone && !newPhoneInput.trim())}
              onClick={() => void handleSend()}
            >
              <Send size={15} />
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
