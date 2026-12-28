import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Compass, Hash, MapPin, UserCheck, X } from 'lucide-react';
import type { AssignmentMethod, DeliveryAgent, Order } from '../types';
import { useScrollLock } from '../hooks/useScrollLock';

interface AssignModalProps {
  order: Order;
  agents: DeliveryAgent[];
  onClose: () => void;
  onAssign: (method: AssignmentMethod, agentId?: number) => Promise<void>;
}

const STRATEGIES: Array<{
  id: AssignmentMethod;
  title: string;
  desc: string;
  icon: typeof Compass;
}> = [
  {
    id: 'distance',
    title: 'Nearest Distance',
    desc: 'Auto-picks closest delivery hub via GPS coordinates',
    icon: Compass,
  },
  {
    id: 'pincode',
    title: 'By Pincode',
    desc: 'Matches order pincode to agent coverage & lowest load',
    icon: Hash,
  },
  {
    id: 'area',
    title: 'By Area Name',
    desc: 'Matches locality name to agent service areas',
    icon: MapPin,
  },
  {
    id: 'manual',
    title: 'Manual Assign',
    desc: 'Choose any delivery partner directly',
    icon: UserCheck,
  },
];

export function AssignModal({ order, agents, onClose, onAssign }: AssignModalProps) {
  const isReassign = Boolean(order.assigned_agent_id);
  const alternativeAgent = agents.find((a) => a.id !== order.assigned_agent_id);
  const [method, setMethod] = useState<AssignmentMethod>(isReassign ? 'manual' : 'pincode');
  const [selectedAgentId, setSelectedAgentId] = useState<number>(
    isReassign ? (alternativeAgent?.id ?? order.assigned_agent_id ?? agents[0]?.id ?? 1) : (agents[0]?.id ?? 1)
  );
  const isSamePartner = isReassign && method === 'manual' && selectedAgentId === order.assigned_agent_id;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useScrollLock(true);

  const handleConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAssign(method, method === 'manual' ? selectedAgentId : undefined);
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Could not assign delivery partner.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-panel-strong modal-content" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>
              {isReassign ? 'Reassign Delivery Partner' : 'Assign Delivery Partner'}
            </h3>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {order.order_code} · {order.area_name} ({order.pincode}) · {order.can_count} × {order.can_size}
            </p>
          </div>
          <button type="button" className="btn btn-glass btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-two-col" style={{ marginBottom: 18 }}>
          {STRATEGIES.map((s) => {
            const Icon = s.icon;
            const active = method === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setMethod(s.id)}
                className="glass-card"
                style={{
                  padding: 14,
                  textAlign: 'left',
                  background: active ? 'var(--accent-sky-soft)' : 'var(--glass-bg-subtle)',
                  boxShadow: active
                    ? '0 0 0 2px rgba(0, 113, 227, 0.35), 0 8px 20px rgba(0, 113, 227, 0.12)'
                    : undefined,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Icon size={16} color={active ? '#0071e3' : '#515866'} />
                  <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>{s.title}</span>
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{s.desc}</p>
              </button>
            );
          })}
        </div>

        {method === 'manual' && (
          <div style={{ marginBottom: 18 }}>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
              Select Delivery Partner
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {agents.map((a) => {
                const picked = selectedAgentId === a.id;
                const isCurrent = isReassign && a.id === order.assigned_agent_id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => setSelectedAgentId(a.id)}
                    className="glass-card"
                    style={{
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      textAlign: 'left',
                      opacity: isCurrent ? 0.6 : 1,
                      cursor: isCurrent ? 'not-allowed' : 'pointer',
                      background: picked ? 'var(--accent-sky-soft)' : 'var(--glass-bg-subtle)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{a.name}</span>
                        {isCurrent && (
                          <span className="pill pill-delivered" style={{ fontSize: 10, padding: '1px 7px' }}>
                            Current
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {a.areas.join(', ')} · {a.pincodes.join(', ')}
                      </div>
                    </div>
                    <span className="pill pill-order_made">{a.pending_today} active today</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(225, 29, 72, 0.1)',
              border: '1px solid rgba(225, 29, 72, 0.25)',
              color: 'var(--accent-rose)',
              fontSize: 13,
              marginBottom: 14,
            }}
          >
            {error}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-glass" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleConfirm} disabled={busy || isSamePartner}>
            {busy
              ? isReassign
                ? 'Reassigning...'
                : 'Assigning...'
              : isReassign
                ? 'Reassign to Partner'
                : method === 'manual'
                  ? 'Assign Selected Agent'
                  : `Auto-Assign by ${method}`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
