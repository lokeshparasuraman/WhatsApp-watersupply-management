import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Compass,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { api } from '../api';
import { STATUS_LABELS, type DeliveryAgent, type Order, type OrderStatus } from '../types';
import { SlidingPillTabs } from './SlidingPillTabs';
import { useScrollLock } from '../hooks/useScrollLock';

export type DeliveryFilterTab = 'pending' | 'all' | 'delivered';

interface DeliveryDashboardProps {
  lockedAgent?: DeliveryAgent;
  initialSubTab?: string;
  filterTab?: DeliveryFilterTab;
  onFilterTabChange?: (tab: DeliveryFilterTab) => void;
  onNotify: (msg: string) => void;
}

const NEXT_STEP: Record<OrderStatus, { next: OrderStatus; label: string; btnClass: string } | null> = {
  order_made: { next: 'picked', label: 'Mark Picked Up', btnClass: 'btn-glass' },
  picked: { next: 'in_transit', label: 'Start Transit', btnClass: 'btn-indigo' },
  in_transit: { next: 'out_for_delivery', label: 'Out for Delivery', btnClass: 'btn-primary' },
  out_for_delivery: { next: 'delivered', label: 'Deliver & Send Invoice', btnClass: 'btn-mint' },
  delivered: null,
  failed: null,
  cancelled: null,
};

function getMapLinks(order: Order) {
  const fullAddr = encodeURIComponent(`${order.address}, ${order.area_name}, ${order.pincode}`);
  const hasCoords = order.lat != null && order.lng != null;
  const googleMapsUrl = hasCoords
    ? `https://www.google.com/maps/dir/?api=1&destination=${order.lat},${order.lng}`
    : `https://www.google.com/maps/dir/?api=1&destination=${fullAddr}`;
  const appleMapsUrl = hasCoords
    ? `https://maps.apple.com/?daddr=${order.lat},${order.lng}&q=${fullAddr}`
    : `https://maps.apple.com/?daddr=${fullAddr}`;
  return { googleMapsUrl, appleMapsUrl };
}

export function DeliveryDashboard({ lockedAgent, initialSubTab, filterTab, onFilterTabChange, onNotify }: DeliveryDashboardProps) {
  const [agents, setAgents] = useState<DeliveryAgent[]>(lockedAgent ? [lockedAgent] : []);
  const [selectedAgentId, setSelectedAgentId] = useState<number>(lockedAgent?.id ?? 1);
  const [internalTab, setInternalTab] = useState<DeliveryFilterTab>(
    initialSubTab === 'all' || initialSubTab === 'delivered' ? initialSubTab : 'pending'
  );
  useEffect(() => {
    if (initialSubTab === 'pending' || initialSubTab === 'all' || initialSubTab === 'delivered') {
      setInternalTab(initialSubTab);
    }
  }, [initialSubTab]);
  const activeFilter = filterTab ?? internalTab;
  const setActiveFilter = (next: DeliveryFilterTab) => {
    setInternalTab(next);
    onFilterTabChange?.(next);
  };
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [allDates, setAllDates] = useState<boolean>(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [emptyCansDraft, setEmptyCansDraft] = useState<Record<number, number>>({});
  const [cashDraft, setCashDraft] = useState<Record<number, number>>({});
  const [activeOrderModal, setActiveOrderModal] = useState<Order | null>(null);
  useScrollLock(activeOrderModal !== null);

  const loadAgents = useCallback(async () => {
    const res = await api.getAgents(selectedDate);
    setAgents(res.data);
  }, [selectedDate]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAgentOrders(selectedAgentId, selectedDate, allDates);
      setOrders(res.data);
      // Keep open modal synced with latest status
      setActiveOrderModal((prev) => (prev ? res.data.find((o) => o.id === prev.id) ?? null : null));
    } finally {
      setLoading(false);
    }
  }, [selectedAgentId, selectedDate, allDates]);

  useEffect(() => {
    if (lockedAgent) setSelectedAgentId(lockedAgent.id);
  }, [lockedAgent]);

  useEffect(() => {
    if (!lockedAgent) loadAgents();
  }, [loadAgents, lockedAgent]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleStatusUpdate = async (order: Order, status: OrderStatus, failureReason?: string) => {
    setUpdatingId(order.id);
    try {
      const extra =
        status === 'delivered'
          ? {
              emptyCansReturned: emptyCansDraft[order.id] ?? order.can_count,
              cashCollected:
                order.payment_status === 'paid' ? 0 : (cashDraft[order.id] ?? order.total_amount),
            }
          : status === 'failed'
            ? { failureReason: failureReason || 'Customer not available at doorstep' }
            : undefined;

      await api.updateOrderStatus(order.id, status, extra);
      onNotify(
        status === 'delivered'
          ? `${order.order_code} Delivered! Can ledger updated & WhatsApp Invoice sent to ${order.contact_phone}.`
          : `${order.order_code} updated to "${STATUS_LABELS[status]}" — WhatsApp update sent!`
      );
      await loadOrders();
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  const currentAgent = lockedAgent ?? agents.find((a) => a.id === selectedAgentId);
  const pendingCount = orders.filter((o) => o.status !== 'delivered' && o.status !== 'failed').length;
  const deliveredCount = orders.filter((o) => o.status === 'delivered').length;
  const visibleOrders = orders.filter((o) => {
    if (activeFilter === 'pending') return o.status !== 'delivered' && o.status !== 'failed';
    if (activeFilter === 'delivered') return o.status === 'delivered';
    return true;
  });

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">
            {lockedAgent ? `Hello, ${lockedAgent.name}` : 'Delivery Partner Hub'}
          </h1>
          <p className="hero-subtitle">
            Tap any assigned order to open Apple Maps or Google Maps, record empty cans & cash, and send instant WhatsApp delivery updates.
          </p>
        </div>

        <div className="delivery-controls-bar">
          <input
            type="date"
            className="glass-input"
            value={selectedDate}
            disabled={allDates}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label="Filter by delivery date"
          />
          <button
            type="button"
            className={`btn btn-sm ${allDates ? 'btn-primary' : 'btn-glass'}`}
            onClick={() => setAllDates((v) => !v)}
          >
            {allDates ? 'All Dates' : 'All Dates'}
          </button>
          <button type="button" className="btn btn-glass btn-sm" onClick={loadOrders} aria-label="Refresh deliveries">
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {/* Delivery Agent Switcher (only visible inside Owner view, never in /delivery) */}
      {!lockedAgent && (
        <div className="glass-panel" style={{ padding: 14, marginBottom: 20, overflow: 'hidden', maxWidth: '100%', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4, maxWidth: '100%' }}>
            {agents.map((agent) => {
              const active = agent.id === selectedAgentId;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setSelectedAgentId(agent.id)}
                  className="glass-card"
                  style={{
                    minWidth: 205,
                    padding: '12px 16px',
                    textAlign: 'left',
                    flexShrink: 0,
                    background: active ? 'linear-gradient(135deg, #0071e3 0%, #0ea5e9 100%)' : undefined,
                    color: active ? '#fff' : 'var(--text-primary)',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{agent.name}</div>
                  <div style={{ fontSize: 12, opacity: active ? 0.9 : 0.7, marginTop: 2 }}>{agent.vehicle_info}</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 11.5, fontWeight: 600 }}>
                    <span>{agent.pending_today} pending</span>
                    <span>·</span>
                    <span>{agent.delivered_today} delivered</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Delivery Partner Details Card */}
      {currentAgent && (
        <div
          className="glass-panel"
          style={{
            padding: '16px 20px',
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '1 1 220px', minWidth: 0 }}>
            <div
              style={{
                width: 42,
                height: 42,
                flexShrink: 0,
                borderRadius: 14,
                background: 'linear-gradient(135deg, #0071e3 0%, #38bdf8 100%)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Truck size={20} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 15.5, overflowWrap: 'anywhere' }}>
                {currentAgent.name} · {currentAgent.vehicle_info}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2, overflowWrap: 'anywhere' }}>
                {currentAgent.phone} · Zones: {currentAgent.areas.join(', ')} ({currentAgent.pincodes.join(', ')})
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <span className="pill pill-picked">{pendingCount} Pending</span>
            <span className="pill pill-delivered">{deliveredCount} Delivered</span>
          </div>
        </div>
      )}

      {/* Apple-style Sliding Pill Filter (Pending | All Stops | Delivered) */}
      <div style={{ marginBottom: 16 }}>
        <SlidingPillTabs<DeliveryFilterTab>
          ariaLabel="Filter assigned deliveries"
          value={activeFilter}
          onChange={setActiveFilter}
          items={[
            { id: 'pending', label: 'Pending', badge: pendingCount },
            { id: 'all', label: 'All Stops' },
            { id: 'delivered', label: 'Delivered', badge: deliveredCount },
          ]}
        />
      </div>

      {loading ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading assigned deliveries...
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Package size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
          <div>No {activeFilter === 'all' ? '' : activeFilter} orders for {currentAgent?.name} on this date.</div>
        </div>
      ) : (
        <div className="delivery-grid">
          {visibleOrders.map((order) => {
            const isDelivered = order.status === 'delivered';
            const isFailed = order.status === 'failed';
            return (
              <div
                key={order.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveOrderModal(order)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setActiveOrderModal(order);
                }}
                className="glass-panel"
                style={{
                  padding: 20,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 12,
                  opacity: isDelivered ? 0.8 : 1,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                      {order.route_sequence && (
                        <span className="pill pill-in_transit" style={{ padding: '3px 9px' }}>
                          Stop #{order.route_sequence}
                        </span>
                      )}
                      <span style={{ fontWeight: 700, fontSize: 16 }}>{order.order_code}</span>
                    </div>
                    <span className={`pill pill-${order.status}`}>{STATUS_LABELS[order.status]}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: 15, minWidth: 0, overflowWrap: 'anywhere' }}>{order.customer_name}</span>
                    <span className={`pill pill-${order.order_type}`} style={{ fontSize: 11, padding: '2px 8px' }}>
                      {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                    </span>
                  </div>

                  <div
                    className="glass-card"
                    style={{ padding: '12px 14px', marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <Package size={15} color="#0071e3" style={{ flexShrink: 0 }} />
                        <span>{order.can_count} × {order.can_size}</span>
                      </span>
                      <span style={{ fontSize: 13, color: order.payment_status === 'paid' ? '#15803d' : '#b45309' }}>
                        ₹{order.total_amount || 0} · {order.payment_status === 'paid' ? 'PAID' : 'COD'}
                      </span>
                    </div>
                    {order.festival_name && (
                      <div style={{ fontSize: 12.5, color: '#7e22ce', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                        <Building2 size={13} style={{ flexShrink: 0 }} />
                        <span style={{ minWidth: 0 }}>{order.festival_name}</span>
                      </div>
                    )}
                    <div style={{ fontSize: 13, color: 'var(--text-primary)', display: 'flex', gap: 6, alignItems: 'flex-start', minWidth: 0 }}>
                      <MapPin size={14} color="#0ea5e9" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        {order.address}, <strong>{order.area_name}</strong> - {order.pincode}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Slot: {order.preferred_date} · {order.preferred_time}
                      {order.eta_time ? ` · ETA ${order.eta_time}` : ''}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
                  <span style={{ fontSize: 12.5, color: '#0071e3', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Compass size={14} />
                    Tap to open Maps & update status
                  </span>
                  {isDelivered && <CheckCircle2 size={16} color="#16a34a" />}
                  {isFailed && <AlertCircle size={16} color="#e11d48" />}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAP-TO-OPEN ORDER DETAIL SHEET (APPLE MAPS + GOOGLE MAPS + DELIVERY STATUS CONTROLS) */}
      {activeOrderModal &&
        createPortal(
          (() => {
            const order = activeOrderModal;
            const { googleMapsUrl, appleMapsUrl } = getMapLinks(order);
            const step = NEXT_STEP[order.status];
            const isDelivered = order.status === 'delivered';
            const isFailed = order.status === 'failed';

            return (
              <div className="modal-backdrop" onClick={() => setActiveOrderModal(null)}>
                <div
                  className="glass-panel-strong modal-content"
                  style={{ maxWidth: 480 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {order.route_sequence && <span className="pill pill-in_transit">Stop #{order.route_sequence}</span>}
                        <h3 style={{ fontSize: 20, fontWeight: 700 }}>{order.order_code}</h3>
                        <span className={`pill pill-${order.status}`}>{STATUS_LABELS[order.status]}</span>
                      </div>
                      <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {order.customer_name} · {order.order_type === 'commercial' ? 'Commercial Order' : 'Home Order'}
                      </p>
                    </div>
                    <button type="button" className="btn btn-glass btn-sm" onClick={() => setActiveOrderModal(null)}>
                      <X size={16} />
                    </button>
                  </div>

                  {/* Navigation Action Row */}
                  <div className="modal-two-col" style={{ marginBottom: 14 }}>
                    <a
                      href={appleMapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-primary"
                      style={{ textDecoration: 'none', width: '100%' }}
                    >
                      <Compass size={15} />
                      Open in Apple Maps
                    </a>
                    <a
                      href={googleMapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-mint"
                      style={{ textDecoration: 'none', width: '100%' }}
                    >
                      <Navigation size={15} />
                      Open in Google Maps
                    </a>
                  </div>

                  <div className="glass-card" style={{ padding: 16, marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 16 }}>
                        {order.can_count} × {order.can_size}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: order.payment_status === 'paid' ? '#15803d' : '#b45309' }}>
                        ₹{order.total_amount || 0} ({order.payment_status === 'paid' ? 'PAID' : 'COLLECT COD'})
                      </span>
                    </div>

                    {order.festival_name && (
                      <div style={{ fontSize: 13, color: '#7e22ce', fontWeight: 600 }}>
                        Site: {order.festival_name}
                        {order.people_count ? ` (${order.people_count} staff/people)` : ''}
                      </div>
                    )}

                    <div style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                      <strong>Address:</strong> {order.address}, {order.area_name} - {order.pincode}
                    </div>
                    {order.landmark && (
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        <strong>Landmark:</strong> {order.landmark}
                      </div>
                    )}
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      Slot: {order.preferred_date} · {order.preferred_time}
                      {order.eta_time ? ` · ETA ${order.eta_time}` : ''}
                    </div>

                    <a
                      href={`tel:${order.contact_phone}`}
                      className="btn btn-soft-blue btn-sm"
                      style={{ textDecoration: 'none', width: '100%', marginTop: 4 }}
                    >
                      <Phone size={14} />
                      Call Customer ({order.contact_phone})
                    </a>
                  </div>

                  {/* Delivery Updates Section */}
                  {!isDelivered && !isFailed ? (
                    <>
                      <div className="modal-two-col" style={{ marginBottom: 14 }}>
                        <div>
                          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            Empty Cans Returned
                          </label>
                          <input
                            type="number"
                            min={0}
                            className="glass-input"
                            style={{ width: '100%' }}
                            value={emptyCansDraft[order.id] ?? order.can_count}
                            onChange={(e) => setEmptyCansDraft((p) => ({ ...p, [order.id]: Number(e.target.value) }))}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            Cash Collected (₹)
                          </label>
                          <input
                            type="number"
                            min={0}
                            className="glass-input"
                            style={{ width: '100%' }}
                            disabled={order.payment_status === 'paid'}
                            value={order.payment_status === 'paid' ? 0 : (cashDraft[order.id] ?? order.total_amount)}
                            onChange={(e) => setCashDraft((p) => ({ ...p, [order.id]: Number(e.target.value) }))}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {step && (
                          <button
                            type="button"
                            className={`btn ${step.btnClass}`}
                            style={{ width: '100%', padding: '12px 18px' }}
                            disabled={updatingId === order.id}
                            onClick={() => handleStatusUpdate(order, step.next)}
                          >
                            <Send size={15} />
                            {updatingId === order.id ? 'Updating...' : step.label}
                          </button>
                        )}

                        <div className="modal-two-col">
                          {order.status !== 'out_for_delivery' && (
                            <button
                              type="button"
                              className="btn btn-mint"
                              style={{ width: '100%' }}
                              disabled={updatingId === order.id}
                              onClick={() => handleStatusUpdate(order, 'delivered')}
                            >
                              <CheckCircle2 size={14} />
                              Mark Delivered
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-glass"
                            style={{
                              width: '100%',
                              color: '#e11d48',
                              gridColumn: order.status === 'out_for_delivery' ? '1 / -1' : undefined,
                            }}
                            disabled={updatingId === order.id}
                            onClick={() => handleStatusUpdate(order, 'failed', 'Door locked / Customer unavailable')}
                          >
                            <AlertCircle size={14} />
                            Not Delivered
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div
                      style={{
                        padding: '12px 16px',
                        borderRadius: 16,
                        textAlign: 'center',
                        fontWeight: 600,
                        background: isDelivered ? 'rgba(22, 163, 74, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                        color: isDelivered ? '#15803d' : '#e11d48',
                      }}
                    >
                      {isDelivered
                        ? `Delivered · ${order.empty_cans_returned} empty cans returned · WhatsApp Invoice Sent`
                        : `Not Delivered (${order.failure_reason || 'Missed'})`}
                    </div>
                  )}
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
}
