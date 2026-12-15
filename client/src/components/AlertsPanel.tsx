import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, MessageSquareReply, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { CustomerAlert } from '../types';

interface AlertsPanelProps {
  onNotify: (msg: string) => void;
  onAlertsChanged: () => void;
}

export function AlertsPanel({ onNotify, onAlertsChanged }: AlertsPanelProps) {
  const [alerts, setAlerts] = useState<CustomerAlert[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState<number | null>(null);

  const loadAlerts = async () => {
    setLoading(true);
    try {
      const res = await api.getAlerts();
      setAlerts(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts();
  }, []);

  const handleReply = async (id: number) => {
    const text = (replyDrafts[id] || '').trim();
    if (!text) return;
    setSendingId(id);
    try {
      await api.replyAlert(id, text);
      onNotify('Reply sent directly to customer WhatsApp chat');
      setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
      await loadAlerts();
      onAlertsChanged();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Customer Queries & Alerts</h1>
          <p className="hero-subtitle">
            Queries raised inside WhatsApp appear here instantly. Replying sends a WhatsApp message back to the customer.
          </p>
        </div>
        <button type="button" className="btn btn-glass" onClick={loadAlerts}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="glass-panel" style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading customer alerts...
        </div>
      ) : alerts.length === 0 ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Bell size={28} style={{ opacity: 0.4, marginBottom: 10 }} />
          <div>No customer queries right now.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {alerts.map((alert) => (
            <div key={alert.id} className="glass-panel" style={{ padding: 22 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 16 }}>{alert.customer_name}</span>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{alert.whatsapp_number}</span>
                    {alert.order_code && <span className="pill pill-order_made">{alert.order_code}</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                    {new Date(alert.created_at).toLocaleString()}
                  </div>
                </div>
                <span
                  className="pill"
                  style={{
                    background: alert.status === 'open' ? 'var(--accent-rose-soft)' : 'var(--accent-mint-soft)',
                    color: alert.status === 'open' ? 'var(--accent-rose)' : 'var(--accent-mint)',
                  }}
                >
                  {alert.status === 'open' ? 'Open Alert' : 'Resolved'}
                </span>
              </div>

              <div
                className="glass-card"
                style={{ padding: '14px 16px', marginBottom: 14, fontSize: 14.5, lineHeight: 1.5 }}
              >
                {alert.message}
              </div>

              {alert.status === 'resolved' && alert.reply ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '12px 16px',
                    borderRadius: 16,
                    background: 'rgba(22, 163, 74, 0.09)',
                    fontSize: 13.5,
                    color: '#15803d',
                  }}
                >
                  <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Replied on WhatsApp:</strong> {alert.reply}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <input
                    className="glass-input"
                    style={{ flex: '1 1 220px', minWidth: 0, width: '100%' }}
                    placeholder="Type a reply to send directly into customer's WhatsApp..."
                    value={replyDrafts[alert.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [alert.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleReply(alert.id);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={sendingId === alert.id || !(replyDrafts[alert.id] || '').trim()}
                    onClick={() => handleReply(alert.id)}
                  >
                    <MessageSquareReply size={15} />
                    {sendingId === alert.id ? 'Sending...' : 'Reply & Resolve'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
