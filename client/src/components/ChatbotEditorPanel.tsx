import { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageSquare, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api } from '../api';
import { SlidingPillTabs } from './SlidingPillTabs';

export interface ChatbotMenuOption {
  key: string;
  icon: string;
  label: string;
  sublabel: string;
  section: string;
  action: string;
  enabled: boolean;
}

export interface ChatbotCanSizeOption {
  key: string;
  name: string;
  price: number;
  enabled: boolean;
}

export interface ChatbotTimeSlotOption {
  key: string;
  icon: string;
  label: string;
  enabled: boolean;
}

export interface ChatbotPaymentOption {
  key: string;
  value: string;
  label: string;
  enabled: boolean;
}

export interface ChatbotConfig {
  brandName: string;
  brandTagline: string;
  trackUrl: string;
  mainMenuHeader: string;
  mainMenuFooter: string;
  mainMenuOptions: ChatbotMenuOption[];
  canSizes: ChatbotCanSizeOption[];
  timeSlots: ChatbotTimeSlotOption[];
  paymentModes: ChatbotPaymentOption[];
  prompts: Record<string, string>;
  updatedAt?: string | null;
}

type EditorTab = 'menu' | 'sizes' | 'slots' | 'payments' | 'prompts';

const ACTION_OPTIONS = [
  { value: 'home', label: 'Home Order' },
  { value: 'commercial', label: 'Commercial / Bulk' },
  { value: 'track', label: 'Track Active & Live GPS' },
  { value: 'support', label: 'Support / Query Alert' },
  { value: 'repeat', label: 'Repeat Last Order' },
  { value: 'subscription', label: 'Auto-Refill Subscription' },
  { value: 'cancel', label: 'Cancel Active Order' },
];

function renderWhatsAppPreviewLine(line: string) {
  // Handle nested _... *bold* ..._ cleanly so zero raw * or _ leak through
  const cleanLine = line.replace(/_([^_]+)_/g, (_m, inner: string) => `§I§${inner.replace(/\*/g, '')}§/I§`);
  const parts = cleanLine.split(/(§I§.*?§\/I§|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <strong key={idx} style={{ color: '#f1f5f9', fontWeight: 700 }}>{part.slice(1, -1)}</strong>;
    }
    if (part.startsWith('§I§') && part.endsWith('§/I§')) {
      return (
        <em key={idx} style={{ color: '#94a3b8', fontStyle: 'italic' }}>
          {part.slice(3, -4)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const PROMPT_LABELS: Array<{ key: string; label: string; hint?: string }> = [
  { key: 'askNameHome', label: 'Home Order — Ask Name' },
  { key: 'askNameCommercial', label: 'Commercial Order — Ask Name' },
  { key: 'askPhone', label: 'Ask Contact Phone', hint: 'Supports {name}, {from}' },
  { key: 'askAddressHome', label: 'Ask Home Address' },
  { key: 'askAddressCommercial', label: 'Ask Commercial Address' },
  { key: 'askArea', label: 'Ask Area / Locality' },
  { key: 'askPincode', label: 'Ask Pincode' },
  { key: 'askLandmark', label: 'Ask Landmark' },
  { key: 'askDate', label: 'Ask Delivery Date', hint: 'Supports {today}, {tomorrow}' },
  { key: 'askQuery', label: 'Support Query Prompt' },
  { key: 'askSubFreq', label: 'Subscription Frequency Menu' },
  { key: 'queryReceived', label: 'Support Alert Confirmation' },
  { key: 'orderConfirmedFooter', label: 'Order Confirmed Footer' },
  { key: 'deliveredFooter', label: 'Delivered Message Footer' },
];

export function ChatbotEditorPanel({
  initialSubTab,
  onNotify,
}: {
  initialSubTab?: string;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<EditorTab>(() => {
    if (
      initialSubTab === 'sizes' ||
      initialSubTab === 'slots' ||
      initialSubTab === 'payments' ||
      initialSubTab === 'prompts'
    ) {
      return initialSubTab;
    }
    return 'menu';
  });
  const [cfg, setCfg] = useState<ChatbotConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (
      initialSubTab === 'menu' ||
      initialSubTab === 'sizes' ||
      initialSubTab === 'slots' ||
      initialSubTab === 'payments' ||
      initialSubTab === 'prompts'
    ) {
      setTab(initialSubTab);
    }
  }, [initialSubTab]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getChatbotSettings();
      setCfg(res.data);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const livePreview = useMemo(() => {
    if (!cfg) return '';
    if (tab === 'sizes') {
      const items = cfg.canSizes
        .filter((c) => c.enabled)
        .map((c) => `${c.key}.  ${c.name} — *₹${c.price}*`);
      return ['🧴 *Choose Your Pack Size*', '━━━━━━━━━━━━━━━━━━', ...items].join('\n');
    }
    if (tab === 'slots') {
      const items = cfg.timeSlots
        .filter((t) => t.enabled)
        .map((t) => `${t.key}.  ${t.icon} ${t.label}`);
      return ['⏰ *Choose Delivery Slot*', '━━━━━━━━━━━━━━━━━━', ...items].join('\n');
    }
    if (tab === 'payments') {
      const items = cfg.paymentModes
        .filter((p) => p.enabled)
        .map((p) => `${p.key}.  ${p.label}`);
      return ['💳 *Confirm & Choose Payment*', '━━━━━━━━━━━━━━━━━━', '📦 *2 × 20L Can*', '💰 *Total: ₹90*', '', ...items].join('\n');
    }

    const orderLines = cfg.mainMenuOptions
      .filter((o) => o.enabled && o.section !== 'support')
      .map((o) => `${o.icon || o.key}  ${o.label}${o.sublabel ? ` _(${o.sublabel})_` : ''}`);
    const supportLines = cfg.mainMenuOptions
      .filter((o) => o.enabled && o.section === 'support')
      .map((o) => `${o.icon || o.key}  ${o.label}${o.sublabel ? ` _(${o.sublabel})_` : ''}`);

    return [
      `💧 *${cfg.brandName}*`,
      cfg.brandTagline ? `_${cfg.brandTagline}_` : '',
      '━━━━━━━━━━━━━━━━━━',
      cfg.mainMenuHeader || '',
      orderLines.length > 0 ? `\n🛒 *Quick Order*\n${orderLines.join('\n')}` : '',
      supportLines.length > 0 ? `\n📍 *Orders & Support*\n${supportLines.join('\n')}` : '',
      '\n━━━━━━━━━━━━━━━━━━',
      cfg.mainMenuFooter || '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [cfg, tab]);

  const handleSave = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      const res = await api.saveChatbotSettings(cfg);
      setCfg(res.data);
      onNotify('Chatbot menus saved to database! Live on the next WhatsApp message.');
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Reset all WhatsApp chatbot menus and prompts back to defaults?')) return;
    setSaving(true);
    try {
      const res = await api.resetChatbotSettings();
      setCfg(res.data);
      onNotify('Chatbot settings reset to defaults in database.');
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !cfg) {
    return (
      <div className="glass-panel" style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
        Loading chatbot configuration from database...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
            <MessageSquare size={22} color="var(--accent-blue)" />
            WhatsApp Chatbot Studio
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
            Edit every menu, price, time slot, payment option, and message. Changes save directly to PostgreSQL and go live immediately.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-glass btn-sm" disabled={saving} onClick={handleReset}>
            <RotateCcw size={14} />
            Reset Defaults
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSave}>
            <Save size={14} />
            {saving ? 'Saving...' : 'Save to Database'}
          </button>
        </div>
      </div>

      <SlidingPillTabs<EditorTab>
        items={[
          { id: 'menu', label: 'Main Menu' },
          { id: 'sizes', label: 'Pack Sizes & Prices' },
          { id: 'slots', label: 'Time Slots' },
          { id: 'payments', label: 'Payments' },
          { id: 'prompts', label: 'Messages & Prompts' },
        ]}
        value={tab}
        onChange={setTab}
        ariaLabel="Chatbot editor sections"
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.45fr) minmax(260px, 0.85fr)', gap: 16, alignItems: 'start' }}>
        <div className="glass-panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'menu' && (
            <>
              <div className="modal-two-col">
                <div className="field-group">
                  <label className="field-label">Brand Name</label>
                  <input
                    className="glass-input"
                    value={cfg.brandName}
                    onChange={(e) => setCfg({ ...cfg, brandName: e.target.value })}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Live Track URL (optional)</label>
                  <input
                    className="glass-input"
                    placeholder="https://pure.v4vs.com/#track"
                    value={cfg.trackUrl}
                    onChange={(e) => setCfg({ ...cfg, trackUrl: e.target.value })}
                  />
                </div>
              </div>
              <div className="field-group">
                <label className="field-label">Tagline</label>
                <input
                  className="glass-input"
                  value={cfg.brandTagline}
                  onChange={(e) => setCfg({ ...cfg, brandTagline: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label className="field-label">Menu Header Note (optional)</label>
                <input
                  className="glass-input"
                  placeholder="e.g. Same-day delivery open till 7 PM"
                  value={cfg.mainMenuHeader}
                  onChange={(e) => setCfg({ ...cfg, mainMenuHeader: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Menu Options</div>
                <button
                  type="button"
                  className="btn btn-soft-blue btn-sm"
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      mainMenuOptions: [
                        ...cfg.mainMenuOptions,
                        {
                          key: String(cfg.mainMenuOptions.length + 1),
                          icon: `${cfg.mainMenuOptions.length + 1}.`,
                          label: 'New Option',
                          sublabel: '',
                          section: 'order',
                          action: 'home',
                          enabled: true,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={13} /> Add Option
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cfg.mainMenuOptions.map((opt, idx) => (
                  <div
                    key={idx}
                    className="glass-card"
                    style={{
                      padding: 10,
                      display: 'grid',
                      gridTemplateColumns: '52px 52px minmax(110px, 1fr) minmax(100px, 0.9fr) 128px auto auto',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      className="glass-input"
                      title="Reply Key"
                      value={opt.key}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, key: e.target.value };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    />
                    <input
                      className="glass-input"
                      title="Emoji / Icon"
                      value={opt.icon}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, icon: e.target.value };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    />
                    <input
                      className="glass-input"
                      placeholder="Label"
                      value={opt.label}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, label: e.target.value };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    />
                    <input
                      className="glass-input"
                      placeholder="Sublabel"
                      value={opt.sublabel}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, sublabel: e.target.value };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    />
                    <select
                      className="glass-input"
                      value={opt.action}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, action: e.target.value };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    >
                      {ACTION_OPTIONS.map((a) => (
                        <option key={a.value} value={a.value}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="checkbox"
                      title="Enabled"
                      checked={opt.enabled}
                      onChange={(e) => {
                        const next = [...cfg.mainMenuOptions];
                        next[idx] = { ...opt, enabled: e.target.checked };
                        setCfg({ ...cfg, mainMenuOptions: next });
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-glass btn-sm"
                      style={{ color: 'var(--accent-rose)', padding: '6px 8px' }}
                      onClick={() =>
                        setCfg({
                          ...cfg,
                          mainMenuOptions: cfg.mainMenuOptions.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="field-group">
                <label className="field-label">Menu Footer</label>
                <textarea
                  className="glass-input"
                  rows={2}
                  value={cfg.mainMenuFooter}
                  onChange={(e) => setCfg({ ...cfg, mainMenuFooter: e.target.value })}
                />
              </div>
            </>
          )}

          {tab === 'sizes' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Pack Sizes & Prices (₹)</div>
                <button
                  type="button"
                  className="btn btn-soft-blue btn-sm"
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      canSizes: [
                        ...cfg.canSizes,
                        { key: String(cfg.canSizes.length + 1), name: 'New Pack', price: 50, enabled: true },
                      ],
                    })
                  }
                >
                  <Plus size={13} /> Add Pack Size
                </button>
              </div>
              {cfg.canSizes.map((item, idx) => (
                <div
                  key={idx}
                  className="glass-card"
                  style={{ padding: 10, display: 'grid', gridTemplateColumns: '60px 1fr 110px auto auto', gap: 8, alignItems: 'center' }}
                >
                  <input
                    className="glass-input"
                    value={item.key}
                    onChange={(e) => {
                      const next = [...cfg.canSizes];
                      next[idx] = { ...item, key: e.target.value };
                      setCfg({ ...cfg, canSizes: next });
                    }}
                  />
                  <input
                    className="glass-input"
                    value={item.name}
                    onChange={(e) => {
                      const next = [...cfg.canSizes];
                      next[idx] = { ...item, name: e.target.value };
                      setCfg({ ...cfg, canSizes: next });
                    }}
                  />
                  <input
                    className="glass-input"
                    type="number"
                    min={1}
                    value={item.price}
                    onChange={(e) => {
                      const next = [...cfg.canSizes];
                      next[idx] = { ...item, price: Number(e.target.value) };
                      setCfg({ ...cfg, canSizes: next });
                    }}
                  />
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => {
                      const next = [...cfg.canSizes];
                      next[idx] = { ...item, enabled: e.target.checked };
                      setCfg({ ...cfg, canSizes: next });
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{ color: 'var(--accent-rose)', padding: '6px 8px' }}
                    onClick={() => setCfg({ ...cfg, canSizes: cfg.canSizes.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </>
          )}

          {tab === 'slots' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Delivery Time Slots</div>
                <button
                  type="button"
                  className="btn btn-soft-blue btn-sm"
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      timeSlots: [
                        ...cfg.timeSlots,
                        { key: String(cfg.timeSlots.length + 1), icon: '⏰', label: '06:00 PM - 08:00 PM', enabled: true },
                      ],
                    })
                  }
                >
                  <Plus size={13} /> Add Slot
                </button>
              </div>
              {cfg.timeSlots.map((item, idx) => (
                <div
                  key={idx}
                  className="glass-card"
                  style={{ padding: 10, display: 'grid', gridTemplateColumns: '60px 60px 1fr auto auto', gap: 8, alignItems: 'center' }}
                >
                  <input
                    className="glass-input"
                    value={item.key}
                    onChange={(e) => {
                      const next = [...cfg.timeSlots];
                      next[idx] = { ...item, key: e.target.value };
                      setCfg({ ...cfg, timeSlots: next });
                    }}
                  />
                  <input
                    className="glass-input"
                    value={item.icon}
                    onChange={(e) => {
                      const next = [...cfg.timeSlots];
                      next[idx] = { ...item, icon: e.target.value };
                      setCfg({ ...cfg, timeSlots: next });
                    }}
                  />
                  <input
                    className="glass-input"
                    value={item.label}
                    onChange={(e) => {
                      const next = [...cfg.timeSlots];
                      next[idx] = { ...item, label: e.target.value };
                      setCfg({ ...cfg, timeSlots: next });
                    }}
                  />
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => {
                      const next = [...cfg.timeSlots];
                      next[idx] = { ...item, enabled: e.target.checked };
                      setCfg({ ...cfg, timeSlots: next });
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{ color: 'var(--accent-rose)', padding: '6px 8px' }}
                    onClick={() => setCfg({ ...cfg, timeSlots: cfg.timeSlots.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </>
          )}

          {tab === 'payments' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Payment Modes</div>
                <button
                  type="button"
                  className="btn btn-soft-blue btn-sm"
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      paymentModes: [
                        ...cfg.paymentModes,
                        { key: String(cfg.paymentModes.length + 1), value: 'cod', label: 'New Payment Mode', enabled: true },
                      ],
                    })
                  }
                >
                  <Plus size={13} /> Add Mode
                </button>
              </div>
              {cfg.paymentModes.map((item, idx) => (
                <div
                  key={idx}
                  className="glass-card"
                  style={{ padding: 10, display: 'grid', gridTemplateColumns: '60px 100px 1fr auto auto', gap: 8, alignItems: 'center' }}
                >
                  <input
                    className="glass-input"
                    value={item.key}
                    onChange={(e) => {
                      const next = [...cfg.paymentModes];
                      next[idx] = { ...item, key: e.target.value };
                      setCfg({ ...cfg, paymentModes: next });
                    }}
                  />
                  <select
                    className="glass-input"
                    value={item.value}
                    onChange={(e) => {
                      const next = [...cfg.paymentModes];
                      next[idx] = { ...item, value: e.target.value };
                      setCfg({ ...cfg, paymentModes: next });
                    }}
                  >
                    <option value="upi">upi</option>
                    <option value="cod">cod</option>
                    <option value="wallet">wallet</option>
                    <option value="credit">credit</option>
                  </select>
                  <input
                    className="glass-input"
                    value={item.label}
                    onChange={(e) => {
                      const next = [...cfg.paymentModes];
                      next[idx] = { ...item, label: e.target.value };
                      setCfg({ ...cfg, paymentModes: next });
                    }}
                  />
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => {
                      const next = [...cfg.paymentModes];
                      next[idx] = { ...item, enabled: e.target.checked };
                      setCfg({ ...cfg, paymentModes: next });
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{ color: 'var(--accent-rose)', padding: '6px 8px' }}
                    onClick={() => setCfg({ ...cfg, paymentModes: cfg.paymentModes.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </>
          )}

          {tab === 'prompts' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {PROMPT_LABELS.map((field) => (
                <div key={field.key} className="field-group">
                  <label className="field-label">
                    {field.label}{' '}
                    {field.hint && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({field.hint})</span>}
                  </label>
                  <textarea
                    className="glass-input"
                    rows={3}
                    value={cfg.prompts?.[field.key] ?? ''}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        prompts: { ...cfg.prompts, [field.key]: e.target.value },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Futuristic Interactive WhatsApp Phone Preview */}
        <div
          className="glass-panel"
          style={{
            padding: 16,
            position: 'sticky',
            top: 84,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Live WhatsApp Preview
            </div>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(16,185,129,0.14)',
                color: '#10b981',
                border: '1px solid rgba(16,185,129,0.28)',
              }}
            >
              ● Interactive
            </span>
          </div>

          <div
            style={{
              background: 'linear-gradient(180deg, #0b141a 0%, #070d11 100%)',
              borderRadius: 24,
              overflow: 'hidden',
              border: '1px solid rgba(148,163,184,0.2)',
              boxShadow: '0 18px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)',
              fontFamily: 'system-ui, -apple-system, sans-serif',
            }}
          >
            {/* Phone chat header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '12px 14px',
                background: 'linear-gradient(90deg, rgba(16,185,129,0.18), rgba(14,165,233,0.14))',
                borderBottom: '1px solid rgba(255,255,255,0.07)',
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 12,
                  background: 'linear-gradient(135deg, #0ea5e9, #10b981)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 16,
                  boxShadow: '0 4px 12px rgba(14,165,233,0.35)',
                }}
              >
                💧
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {cfg.brandName || 'SREE SHAKTHI WATERS'}
                </div>
                <div style={{ fontSize: 10.5, color: '#34d399', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span>●</span> Online · Auto Assistant
                </div>
              </div>
            </div>

            {/* Chat canvas */}
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  background: 'rgba(30,41,59,0.92)',
                  borderRadius: '4px 14px 14px 14px',
                  padding: '12px 12px 13px',
                  color: '#e2e8f0',
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  border: '1px solid rgba(148,163,184,0.14)',
                  boxShadow: '0 4px 16px rgba(0,0,0,0.32)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {tab === 'menu' && (
                  <>
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                        💧 {cfg.brandName || 'SREE SHAKTHI WATERS'}
                      </div>
                      {cfg.brandTagline && (
                        <div style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic', marginTop: 1 }}>
                          {cfg.brandTagline}
                        </div>
                      )}
                      {cfg.mainMenuHeader && (
                        <div style={{ fontSize: 11.5, color: '#cbd5e1', marginTop: 6 }}>
                          {cfg.mainMenuHeader}
                        </div>
                      )}
                    </div>

                    {(['order', 'support'] as const).map((sec) => {
                      const items = cfg.mainMenuOptions.filter(
                        (o) => o.enabled && (sec === 'order' ? o.section !== 'support' : o.section === 'support')
                      );
                      if (items.length === 0) return null;
                      return (
                        <div key={sec} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div
                            style={{
                              fontSize: 10.5,
                              fontWeight: 700,
                              letterSpacing: '0.04em',
                              textTransform: 'uppercase',
                              color: sec === 'order' ? '#38bdf8' : '#34d399',
                              marginTop: 2,
                            }}
                          >
                            {sec === 'order' ? '🛒 Quick Order' : '📍 Orders & Support'}
                          </div>
                          {items.map((opt, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                if (opt.action === 'home' || opt.action === 'commercial') setTab('sizes');
                                else if (opt.action === 'subscription') setTab('slots');
                                else if (opt.action === 'support') setTab('prompts');
                              }}
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '8px 10px',
                                borderRadius: 11,
                                border:
                                  sec === 'order'
                                    ? '1px solid rgba(56,189,248,0.28)'
                                    : '1px solid rgba(52,211,153,0.24)',
                                background:
                                  sec === 'order'
                                    ? 'linear-gradient(90deg, rgba(14,165,233,0.16), rgba(14,165,233,0.06))'
                                    : 'linear-gradient(90deg, rgba(16,185,129,0.14), rgba(16,185,129,0.05))',
                                color: '#f1f5f9',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                <span style={{ flexShrink: 0 }}>{opt.icon || opt.key}</span>
                                <span style={{ minWidth: 0 }}>
                                  <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {opt.label}
                                  </span>
                                  {opt.sublabel && (
                                    <span style={{ display: 'block', fontSize: 10.5, fontWeight: 400, color: '#94a3b8' }}>
                                      {opt.sublabel}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <span style={{ fontSize: 12, color: sec === 'order' ? '#38bdf8' : '#34d399', flexShrink: 0 }}>
                                ›
                              </span>
                            </button>
                          ))}
                        </div>
                      );
                    })}

                    {cfg.mainMenuFooter && (
                      <div style={{ borderTop: '1px solid rgba(148,163,184,0.14)', paddingTop: 7, fontSize: 11, color: '#cbd5e1' }}>
                        {cfg.mainMenuFooter.split('\n').map((line, i) => (
                          <div key={i}>{renderWhatsAppPreviewLine(line)}</div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {tab === 'sizes' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>🧴 Choose Your Pack Size</div>
                      <button
                        type="button"
                        onClick={() => setTab('menu')}
                        style={{ background: 'none', border: 'none', color: '#38bdf8', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                      >
                        ‹ Menu
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                      {cfg.canSizes
                        .filter((c) => c.enabled)
                        .map((c, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setTab('slots')}
                            style={{
                              padding: '10px 9px',
                              borderRadius: 11,
                              border: '1px solid rgba(56,189,248,0.32)',
                              background: 'linear-gradient(135deg, rgba(14,165,233,0.16), rgba(16,185,129,0.08))',
                              color: '#f1f5f9',
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'center',
                            }}
                          >
                            <div>{c.name}</div>
                            <div style={{ color: '#38bdf8', fontSize: 13, fontWeight: 700, marginTop: 3 }}>₹{c.price}</div>
                          </button>
                        ))}
                    </div>
                  </>
                )}

                {tab === 'slots' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>⏰ Choose Delivery Slot</div>
                      <button
                        type="button"
                        onClick={() => setTab('menu')}
                        style={{ background: 'none', border: 'none', color: '#38bdf8', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                      >
                        ‹ Menu
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {cfg.timeSlots
                        .filter((t) => t.enabled)
                        .map((t, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setTab('payments')}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '8px 11px',
                              borderRadius: 11,
                              border: '1px solid rgba(52,211,153,0.3)',
                              background: 'rgba(16,185,129,0.12)',
                              color: '#e2e8f0',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span>
                              {t.icon} {t.label}
                            </span>
                            <span style={{ color: '#34d399' }}>›</span>
                          </button>
                        ))}
                    </div>
                  </>
                )}

                {tab === 'payments' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>💳 Choose Payment</div>
                      <button
                        type="button"
                        onClick={() => setTab('menu')}
                        style={{ background: 'none', border: 'none', color: '#38bdf8', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                      >
                        ‹ Menu
                      </button>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#cbd5e1', background: 'rgba(15,23,42,0.55)', padding: '7px 10px', borderRadius: 9 }}>
                      📦 <strong>2 × 20L Can</strong> · Total <strong style={{ color: '#38bdf8' }}>₹90</strong>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {cfg.paymentModes
                        .filter((p) => p.enabled)
                        .map((p, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setTab('menu')}
                            style={{
                              width: '100%',
                              padding: '9px 12px',
                              borderRadius: 11,
                              border: '1px solid rgba(167,139,250,0.34)',
                              background: 'rgba(139,92,246,0.15)',
                              color: '#ede9fe',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'center',
                            }}
                          >
                            {p.label}
                          </button>
                        ))}
                    </div>
                  </>
                )}

                {tab === 'prompts' &&
                  livePreview.split('\n').map((line, i) => (
                    <div key={i} style={{ minHeight: line.trim() === '' ? 7 : undefined }}>
                      {renderWhatsAppPreviewLine(line)}
                    </div>
                  ))}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
            Click preview buttons above to jump between steps.{' '}
            {cfg.updatedAt && (
              <>Last saved: {new Date(cfg.updatedAt).toLocaleString()}</>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
