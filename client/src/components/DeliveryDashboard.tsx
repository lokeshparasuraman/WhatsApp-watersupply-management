import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Banknote,
  Building2,
  CalendarDays,
  CheckCircle2,
  Compass,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Route,
  Search,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { STATUS_LABELS, type DeliveryAgent, type Order, type OrderStatus } from '../types';
import { SlidingPillTabs } from './SlidingPillTabs';
import { ManagePartnersPanel } from './ManagePartnersPanel';
import { AppleSelect } from './AppleSelect';
import { RouteMapView } from './RouteMapView';
import { useScrollLock } from '../hooks/useScrollLock';

export type DeliveryFilterTab = 'pending' | 'route_map' | 'postponed' | 'all' | 'delivered';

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

const FAILURE_REASONS = [
  'Customer not available at doorstep',
  'Door locked / no response',
  'Phone unreachable',
  'Customer requested reschedule',
  'Address incorrect or hard to locate',
];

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

function getMultiStopRouteUrl(stops: Order[]): string | null {
  const active = stops.filter((o) => o.status !== 'delivered' && o.status !== 'failed' && o.status !== 'cancelled');
  if (active.length === 0) return null;
  const toPoint = (o: Order) =>
    o.lat != null && o.lng != null ? `${o.lat},${o.lng}` : `${o.address}, ${o.area_name}, ${o.pincode}`;
  const destination = encodeURIComponent(toPoint(active[active.length - 1]));
  const waypoints = active.slice(0, Math.min(8, active.length - 1)).map((o) => encodeURIComponent(toPoint(o)));
  return waypoints.length > 0
    ? `https://www.google.com/maps/dir/?api=1&destination=${destination}&waypoints=${waypoints.join('%7C')}`
    : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

function getWhatsAppUrl(order: Order): string {
  const digits = order.contact_phone.replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const msg = encodeURIComponent(
    `Hello ${order.customer_name}, your Waters delivery (${order.order_code}: ${order.can_count} × ${order.can_size}) is on the way.`
  );
  return `https://wa.me/${phone}?text=${msg}`;
}

export function DeliveryDashboard({
  lockedAgent,
  initialSubTab,
  filterTab,
  onFilterTabChange,
  onNotify,
}: DeliveryDashboardProps) {
  const [agents, setAgents] = useState<DeliveryAgent[]>(lockedAgent ? [lockedAgent] : []);
  const [selectedAgentId, setSelectedAgentId] = useState<number>(lockedAgent?.id ?? 1);
  const [internalTab, setInternalTab] = useState<DeliveryFilterTab>(
    initialSubTab === 'all' || initialSubTab === 'delivered' || initialSubTab === 'postponed' ? initialSubTab : 'pending'
  );
  useEffect(() => {
    if (initialSubTab === 'manage_partners') {
      setTimeout(() => {
        document.getElementById('manage-partners-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } else if (
      initialSubTab === 'pending' ||
      initialSubTab === 'route_map' ||
      initialSubTab === 'all' ||
      initialSubTab === 'delivered' ||
      initialSubTab === 'postponed'
    ) {
      setInternalTab(initialSubTab);
    }
  }, [initialSubTab]);

  const activeFilter = filterTab ?? internalTab;
  const setActiveFilter = (next: DeliveryFilterTab) => {
    setInternalTab(next);
    onFilterTabChange?.(next);
  };

  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [allDates, setAllDates] = useState<boolean>(true);
  const [searchInput, setSearchInput] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [emptyCansDraft, setEmptyCansDraft] = useState<Record<number, number>>({});
  const [cashDraft, setCashDraft] = useState<Record<number, number>>({});
  const [activeOrderModal, setActiveOrderModal] = useState<Order | null>(null);
  const [failPanelOrderId, setFailPanelOrderId] = useState<number | null>(null);
  const [failureReason, setFailureReason] = useState<string>(FAILURE_REASONS[0]);
  const [rescheduleOrderId, setRescheduleOrderId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [rescheduleReason, setRescheduleReason] = useState<string>('');

  useScrollLock(activeOrderModal !== null);

  const loadAgents = useCallback(async () => {
    const res = await api.getAgents(selectedDate);
    setAgents(res.data);
  }, [selectedDate]);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const targetId = lockedAgent ? lockedAgent.id : selectedAgentId;
      const res = await api.getAgentOrders(targetId, selectedDate, allDates, Boolean(lockedAgent));
      // Strict isolation: when logged in as a delivery partner, show ONLY orders assigned to that partner
      const scoped = lockedAgent
        ? res.data.filter((o) => o.assigned_agent_id === lockedAgent.id)
        : res.data;
      setOrders(scoped);
      setActiveOrderModal((prev) => (prev ? scoped.find((o) => o.id === prev.id) ?? null : null));
    } catch (err) {
      onNotify((err as Error).message);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [lockedAgent, selectedAgentId, selectedDate, allDates, onNotify]);

  useEffect(() => {
    if (lockedAgent) setSelectedAgentId(lockedAgent.id);
  }, [lockedAgent]);

  useEffect(() => {
    if (!lockedAgent) void loadAgents();
  }, [loadAgents, lockedAgent]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  // Real-time sync: newly assigned or updated stops appear instantly on the driver's phone
  useRealtimeEvent('OrderChanged', () => {
    void loadOrders(true);
    if (!lockedAgent) void loadAgents();
  });

  const handleStatusUpdate = async (order: Order, status: OrderStatus, reason?: string) => {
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
            ? { failureReason: reason || FAILURE_REASONS[0] }
            : undefined;

      await api.updateOrderStatus(order.id, status, extra);
      setFailPanelOrderId(null);
      onNotify(
        status === 'delivered'
          ? `${order.order_code} Delivered! Can ledger updated & invoice sent.`
          : `${order.order_code} marked "${STATUS_LABELS[status]}"`
      );
      await loadOrders();
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSaveReturnedCans = async (order: Order) => {
    const val = Math.max(0, Math.floor(Number(emptyCansDraft[order.id] ?? order.empty_cans_returned ?? 0)));
    setUpdatingId(order.id);
    try {
      const res = await api.updateOrderEmptyReturns(order.id, val);
      onNotify(
        `${order.order_code}: Saved ${res.empty_cans_returned} empty 20L cans returned & notified customer on WhatsApp!`
      );
      await loadOrders(true);
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handlePaymentUpdate = async (
    order: Order,
    paymentStatus: 'paid' | 'pending',
    paymentMode?: 'cod' | 'upi' | 'wallet' | 'credit'
  ) => {
    setUpdatingId(order.id);
    try {
      const mode = paymentMode ?? (order.payment_mode === 'upi' ? 'upi' : 'cod');
      const res = await api.updateOrderPayment(order.id, {
        paymentStatus,
        paymentMode: mode,
        amount: order.total_amount,
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                payment_status: res.payment_status,
                payment_mode: res.payment_mode,
                cash_collected: res.cash_collected,
              }
            : o
        )
      );
      setActiveOrderModal((prev) =>
        prev && prev.id === order.id
          ? {
              ...prev,
              payment_status: res.payment_status,
              payment_mode: res.payment_mode,
              cash_collected: res.cash_collected,
            }
          : prev
      );
      onNotify(
        paymentStatus === 'paid'
          ? `${order.order_code} marked Paid (${mode.toUpperCase()}).`
          : `${order.order_code} marked Payment Pending.`
      );
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  const getOffsetDateIso = (daysFromToday: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const getTomorrowIso = () => getOffsetDateIso(1);
  const formatShortDate = (iso: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  };

  const handleRescheduleOrder = async (order: Order, targetDate: string, reasonText?: string) => {
    if (!targetDate) {
      onNotify('Please select a delivery date.');
      return;
    }
    setUpdatingId(order.id);
    try {
      const res = await api.rescheduleOrder(order.id, {
        preferredDate: targetDate,
        reason: reasonText?.trim() || undefined,
      });
      setRescheduleOrderId(null);
      setRescheduleReason('');
      setFailPanelOrderId(null);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                preferred_date: res.preferred_date,
                preferred_time: res.preferred_time,
                status: res.status,
                failure_reason: res.failure_reason,
                route_sequence: null,
              }
            : o
        )
      );
      setActiveOrderModal((prev) =>
        prev && prev.id === order.id
          ? {
              ...prev,
              preferred_date: res.preferred_date,
              preferred_time: res.preferred_time,
              status: res.status,
              failure_reason: res.failure_reason,
              route_sequence: null,
            }
          : prev
      );
      onNotify(`${order.order_code} moved to ${targetDate}.`);
      await loadOrders();
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUpdatingId(null);
    }
  };

  const dateWiseHistory = useMemo(() => {
    const groups = new Map<
      string,
      { date: string; count: number; cans: number; cash: number; empties: number }
    >();
    for (const o of orders) {
      if (o.status !== 'delivered') continue;
      const dateKey = (o.delivered_at ? o.delivered_at.slice(0, 10) : o.preferred_date) || 'Unknown';
      const entry = groups.get(dateKey) ?? { date: dateKey, count: 0, cans: 0, cash: 0, empties: 0 };
      entry.count += 1;
      entry.cans += Number(o.can_count || 0);
      entry.cash += Number(o.cash_collected || 0);
      entry.empties += Number(o.empty_cans_returned || 0);
      groups.set(dateKey, entry);
    }
    return [...groups.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [orders]);

  const handleStartShiftBatch = async () => {
    const waiting = orders.filter((o) => o.status === 'order_made');
    if (waiting.length === 0) return;
    setBatchBusy(true);
    try {
      for (const o of waiting) {
        await api.updateOrderStatus(o.id, 'picked');
      }
      onNotify(`Marked ${waiting.length} stop${waiting.length === 1 ? '' : 's'} as Picked Up.`);
      await loadOrders();
      if (!lockedAgent) await loadAgents();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBatchBusy(false);
    }
  };

  const currentAgent = lockedAgent ?? agents.find((a) => a.id === selectedAgentId);

  const shiftStats = useMemo(() => {
    let pending = 0;
    let delivered = 0;
    let postponed = 0;
    let cansToDeliver = 0;
    let codToCollect = 0;
    let cashCollected = 0;
    let emptiesCollected = 0;
    let awaitingPickup = 0;

    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      const isPostponed =
        o.status !== 'delivered' &&
        Boolean(o.failure_reason && o.failure_reason.toLowerCase().startsWith('rescheduled to '));
      if (isPostponed) postponed++;
      if (o.status === 'delivered') {
        delivered++;
        cashCollected += Number(o.cash_collected || 0);
        emptiesCollected += Number(o.empty_cans_returned || 0);
      } else if (o.status !== 'failed') {
        pending++;
        cansToDeliver += Number(o.can_count || 0);
        if (o.payment_status !== 'paid') codToCollect += Number(o.total_amount || 0);
        if (o.status === 'order_made') awaitingPickup++;
      }
    }

    return { pending, delivered, postponed, cansToDeliver, codToCollect, cashCollected, emptiesCollected, awaitingPickup };
  }, [orders]);

  const multiStopRouteUrl = useMemo(() => getMultiStopRouteUrl(orders), [orders]);

  const visibleOrders = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return orders
      .filter((o) => {
        if (activeFilter === 'pending' && (o.status === 'delivered' || o.status === 'failed' || o.status === 'cancelled')) {
          return false;
        }
        if (
          activeFilter === 'postponed' &&
          (o.status === 'delivered' ||
            o.status === 'cancelled' ||
            !(o.failure_reason && o.failure_reason.toLowerCase().startsWith('rescheduled to ')))
        ) {
          return false;
        }
        if (activeFilter === 'delivered' && o.status !== 'delivered') {
          return false;
        }
        if (!q) return true;
        return (
          o.order_code.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.area_name.toLowerCase().includes(q) ||
          o.contact_phone.includes(q)
        );
      })
      .sort((a, b) => {
        const aDone = a.status === 'delivered' || a.status === 'failed' || a.status === 'cancelled' ? 1 : 0;
        const bDone = b.status === 'delivered' || b.status === 'failed' || b.status === 'cancelled' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return (a.route_sequence ?? 9999) - (b.route_sequence ?? 9999) || a.id - b.id;
      });
  }, [orders, activeFilter, searchInput]);

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">{lockedAgent ? `Hello, ${lockedAgent.name}` : 'Delivery'}</h1>
          <p className="hero-subtitle">
            View assigned stops, launch turn-by-turn maps, collect COD & empty cans, and update customers live.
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
            {allDates ? 'Showing All Dates' : 'All Dates'}
          </button>
          <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadOrders()} aria-label="Refresh deliveries">
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {/* Admin-only Delivery Partner Management (Add / Password / Pause / Delete) */}
      {!lockedAgent && <ManagePartnersPanel onNotify={(msg) => { onNotify(msg); void loadAgents(); }} />}

      {/* Clean Scalable Partner List Switcher (Owner view only) */}
      {!lockedAgent && agents.length > 0 && (
        <div
          className="glass-panel"
          style={{
            padding: '12px 16px',
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
            <Truck size={16} color="var(--accent-blue)" />
            <span>View Partner Stops ({agents.length})</span>
          </div>
          <AppleSelect<number>
            style={{ minWidth: 220, flex: '1 1 220px', maxWidth: 380 }}
            value={selectedAgentId}
            onChange={setSelectedAgentId}
            ariaLabel="Select delivery partner"
            options={agents.map((a) => ({
              value: a.id,
              label: `${a.name} · ${a.vehicle_info} (${a.pending_today} pending, ${a.delivered_today} done)`,
            }))}
          />
        </div>
      )}

      {/* Driver Shift Summary Strip */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <span className="kpi-label">
            Pending Stops <Truck size={15} color="var(--accent-blue)" />
          </span>
          <span className="kpi-value" style={{ color: 'var(--accent-blue)' }}>
            {shiftStats.pending}
          </span>
        </div>
        <div className="glass-card kpi-card">
          <span className="kpi-label">
            Cans to Carry <Package size={15} color="var(--accent-indigo)" />
          </span>
          <span className="kpi-value">{shiftStats.cansToDeliver}</span>
        </div>
        <div className="glass-card kpi-card">
          <span className="kpi-label">
            COD to Collect <Banknote size={15} color="var(--accent-amber)" />
          </span>
          <span className="kpi-value" style={{ color: shiftStats.codToCollect > 0 ? 'var(--accent-amber)' : undefined }}>
            ₹{shiftStats.codToCollect.toLocaleString('en-IN')}
          </span>
        </div>
        <div className="glass-card kpi-card">
          <span className="kpi-label">
            Cash Collected <CheckCircle2 size={15} color="var(--accent-mint)" />
          </span>
          <span className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
            ₹{shiftStats.cashCollected.toLocaleString('en-IN')}
          </span>
        </div>
        <div className="glass-card kpi-card">
          <span className="kpi-label">
            Empties Back <RefreshCw size={15} color="#0ea5e9" />
          </span>
          <span className="kpi-value">{shiftStats.emptiesCollected}</span>
        </div>
      </div>

      {/* Partner Quick Action Bar (Start Shift / Open Multi-Stop Route / Zone Summary) */}
      <div className="glass-panel auto-assign-strip" style={{ marginBottom: 14 }}>
        <div className="partner-strip-identity">
          <div
            style={{
              width: 36,
              height: 36,
              flexShrink: 0,
              borderRadius: 11,
              background: 'linear-gradient(135deg, #0071e3 0%, #38bdf8 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Truck size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflowWrap: 'anywhere' }}>
              {currentAgent ? `${currentAgent.name} · ${currentAgent.vehicle_info}` : 'Active Route'}
            </div>
            {currentAgent && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
                {currentAgent.areas.join(', ')}
              </div>
            )}
          </div>
        </div>

        <div className="delivery-quick-actions">
          <button
            type="button"
            className="btn btn-mint btn-sm"
            onClick={() => setActiveFilter('route_map')}
          >
            <MapPin size={14} />
            Start Delivery Map
          </button>
          {shiftStats.awaitingPickup > 0 && (
            <button
              type="button"
              className="btn btn-indigo btn-sm"
              disabled={batchBusy}
              onClick={handleStartShiftBatch}
            >
              <Package size={14} />
              {batchBusy ? 'Updating...' : `Mark All Picked (${shiftStats.awaitingPickup})`}
            </button>
          )}
          {multiStopRouteUrl && (
            <a
              href={multiStopRouteUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Route size={14} />
              Open Full Route
            </a>
          )}
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="delivery-filter-row">
        <SlidingPillTabs<DeliveryFilterTab>
          ariaLabel="Filter assigned deliveries"
          value={activeFilter}
          onChange={setActiveFilter}
          items={[
            { id: 'pending', label: 'Pending', badge: shiftStats.pending },
            { id: 'route_map', label: 'Route Map' },
            { id: 'postponed', label: 'Postponed', badge: shiftStats.postponed },
            { id: 'all', label: 'All Stops' },
            { id: 'delivered', label: 'Delivered', badge: shiftStats.delivered },
          ]}
        />

        {activeFilter !== 'route_map' && (
          <div className="toolbar-search delivery-search-box">
            <Search size={15} className="toolbar-search-icon" />
            <input
              className="glass-input"
              style={{ width: '100%' }}
              placeholder="Search stop, customer, area..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
        )}
      </div>

      {activeFilter === 'route_map' ? (
        <RouteMapView
          orders={orders}
          onSelectOrder={(order) => {
            setFailPanelOrderId(null);
            setRescheduleOrderId(null);
            setActiveOrderModal(order);
          }}
          onNotify={onNotify}
        />
      ) : loading ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading assigned deliveries...
        </div>
      ) : (
        <>
          {activeFilter === 'delivered' && allDates && dateWiseHistory.length > 0 && (
            <div className="glass-panel" style={{ padding: 14, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>
                <CalendarDays size={15} color="var(--accent-blue)" />
                <span>Date-Wise Delivery History ({dateWiseHistory.length} {dateWiseHistory.length === 1 ? 'day' : 'days'})</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {dateWiseHistory.map((g) => (
                  <button
                    key={g.date}
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{
                      display: 'inline-flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 2,
                      padding: '8px 12px',
                      height: 'auto',
                      textAlign: 'left',
                    }}
                    onClick={() => {
                      setSelectedDate(g.date);
                      setAllDates(false);
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 12.5 }}>{g.date}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {g.count} done · {g.cans} cans · ₹{g.cash.toLocaleString('en-IN')} · {g.empties} empties
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {visibleOrders.length === 0 ? (
            <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              <Package size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
              <div>No matching {activeFilter === 'all' ? '' : activeFilter} stops found.</div>
            </div>
          ) : (
            <div className="delivery-grid">
          {visibleOrders.map((order) => {
            const isDelivered = order.status === 'delivered';
            const isFailed = order.status === 'failed';
            const { googleMapsUrl } = getMapLinks(order);

            return (
              <div
                key={order.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setFailPanelOrderId(null);
                  setActiveOrderModal(order);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setFailPanelOrderId(null);
                    setActiveOrderModal(order);
                  }
                }}
                className="glass-panel"
                style={{
                  padding: 18,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 12,
                  opacity: isDelivered ? 0.85 : 1,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {order.route_sequence && (
                        <span className="pill pill-in_transit" style={{ padding: '3px 9px' }}>
                          #{order.route_sequence}
                        </span>
                      )}
                      <span style={{ fontWeight: 700, fontSize: 16 }}>{order.order_code}</span>
                    </div>
                    <span className={`pill pill-${order.status}`}>{STATUS_LABELS[order.status]}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, fontSize: 15, overflowWrap: 'anywhere' }}>{order.customer_name}</span>
                    <span className={`pill pill-${order.order_type}`} style={{ fontSize: 11, padding: '2px 8px' }}>
                      {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                    </span>
                  </div>

                  <div className="glass-card" style={{ padding: '12px 14px', marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Package size={15} color="var(--accent-blue)" />
                        <span>{order.can_count} × {order.can_size}</span>
                      </span>
                      <span style={{ fontSize: 13, color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)' }}>
                        ₹{order.total_amount || 0} · {order.payment_status === 'paid' ? 'PAID' : 'COLLECT COD'}
                      </span>
                    </div>

                    {order.festival_name && (
                      <div style={{ fontSize: 12.5, color: 'var(--accent-indigo)', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                        <Building2 size={13} />
                        <span>{order.festival_name}</span>
                      </div>
                    )}

                    <div style={{ fontSize: 13, color: 'var(--text-primary)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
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

                {/* One-Tap Quick Actions right on the Stop Card */}
                <div
                  style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <a
                    href={`tel:${order.contact_phone}`}
                    className="btn btn-glass btn-sm"
                    style={{ textDecoration: 'none', padding: '7px 8px' }}
                  >
                    <Phone size={13} />
                    Call
                  </a>
                  <a
                    href={getWhatsAppUrl(order)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-glass btn-sm"
                    style={{ textDecoration: 'none', padding: '7px 8px', color: 'var(--accent-mint)' }}
                  >
                    <MessageCircle size={13} />
                    Chat
                  </a>
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-soft-blue btn-sm"
                    style={{ textDecoration: 'none', padding: '7px 8px' }}
                  >
                    <Navigation size={13} />
                    Maps
                  </a>
                </div>

                {isDelivered && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingTop: 4,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ fontSize: 12, color: 'var(--accent-mint)', fontWeight: 600 }}>
                      Done · {order.empty_cans_returned} empties ·{' '}
                      <span
                        style={{
                          color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                        }}
                      >
                        {order.payment_status === 'paid'
                          ? `Paid (${(order.payment_mode || 'cod').toUpperCase()})`
                          : `Payment Pending (₹${order.total_amount || 0})`}
                      </span>
                    </div>
                    {order.payment_status !== 'paid' && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-mint btn-sm"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          disabled={updatingId === order.id}
                          onClick={() => handlePaymentUpdate(order, 'paid', 'cod')}
                        >
                          Mark Paid (Cash)
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft-blue btn-sm"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          disabled={updatingId === order.id}
                          onClick={() => handlePaymentUpdate(order, 'paid', 'upi')}
                        >
                          UPI Paid
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {isFailed && (
                  <div style={{ fontSize: 12, color: 'var(--accent-rose)', fontWeight: 600 }}>
                    Missed: {order.failure_reason || 'Unavailable'}
                  </div>
                )}
                {!isDelivered &&
                  !isFailed &&
                  order.status !== 'cancelled' &&
                  order.failure_reason &&
                  order.failure_reason.toLowerCase().startsWith('rescheduled to ') && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--accent-amber)',
                      fontWeight: 700,
                    }}
                  >
                    Postponed · {formatShortDate(order.preferred_date)}
                  </div>
                )}
              </div>
            );
          })}
            </div>
          )}
        </>
      )}

      {/* TAP-TO-OPEN ORDER DETAIL SHEET */}
      {activeOrderModal &&
        createPortal(
          (() => {
            const order = activeOrderModal;
            const { googleMapsUrl, appleMapsUrl } = getMapLinks(order);
            const step = NEXT_STEP[order.status];
            const isDelivered = order.status === 'delivered';
            const isFailed = order.status === 'failed';
            const showingFailPicker = failPanelOrderId === order.id;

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
                        {order.customer_name} · {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                      </p>
                    </div>
                    <button type="button" className="btn btn-glass btn-sm" onClick={() => setActiveOrderModal(null)}>
                      <X size={16} />
                    </button>
                  </div>

                  {/* Maps Row */}
                  <div className="modal-two-col" style={{ marginBottom: 12 }}>
                    <a href={appleMapsUrl} target="_blank" rel="noreferrer" className="btn btn-primary" style={{ textDecoration: 'none' }}>
                      <Compass size={15} />
                      Apple Maps
                    </a>
                    <a href={googleMapsUrl} target="_blank" rel="noreferrer" className="btn btn-mint" style={{ textDecoration: 'none' }}>
                      <Navigation size={15} />
                      Google Maps
                    </a>
                  </div>

                  <div className="glass-card" style={{ padding: 15, marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: 16 }}>
                        {order.can_count} × {order.can_size}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)' }}>
                        ₹{order.total_amount || 0} ({order.payment_status === 'paid' ? 'PAID' : 'COLLECT COD'})
                      </span>
                    </div>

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

                    <div className="modal-two-col" style={{ marginTop: 4 }}>
                      <a href={`tel:${order.contact_phone}`} className="btn btn-soft-blue btn-sm" style={{ textDecoration: 'none' }}>
                        <Phone size={14} />
                        Call Customer
                      </a>
                      <a
                        href={getWhatsAppUrl(order)}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-glass btn-sm"
                        style={{ textDecoration: 'none', color: 'var(--accent-mint)' }}
                      >
                        <MessageCircle size={14} />
                        WhatsApp
                      </a>
                    </div>
                  </div>

                  {/* Delivery Updates Section */}
                  {!isDelivered && !isFailed ? (
                    showingFailPicker ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>Select Reason for Missed Delivery</div>
                        {FAILURE_REASONS.map((r) => (
                          <button
                            key={r}
                            type="button"
                            className={`btn btn-sm ${failureReason === r ? 'btn-primary' : 'btn-glass'}`}
                            style={{ justifyContent: 'flex-start', width: '100%' }}
                            onClick={() => setFailureReason(r)}
                          >
                            {r}
                          </button>
                        ))}
                        <div className="modal-two-col" style={{ marginTop: 6 }}>
                          <button type="button" className="btn btn-glass" onClick={() => setFailPanelOrderId(null)}>
                            Back
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ background: '#e11d48', color: '#fff' }}
                            disabled={updatingId === order.id}
                            onClick={() => handleStatusUpdate(order, 'failed', failureReason)}
                          >
                            Confirm Not Delivered
                          </button>
                        </div>
                      </div>
                    ) : (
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
                                color: 'var(--accent-rose)',
                                gridColumn: order.status === 'out_for_delivery' ? '1 / -1' : undefined,
                              }}
                              disabled={updatingId === order.id}
                              onClick={() => {
                                setRescheduleOrderId(null);
                                setFailureReason(FAILURE_REASONS[0]);
                                setFailPanelOrderId(order.id);
                              }}
                            >
                              <AlertCircle size={14} />
                              Not Delivered
                            </button>
                          </div>

                          {order.failure_reason && order.failure_reason.toLowerCase().startsWith('rescheduled to ') ? (
                            <div
                              style={{
                                padding: '10px 12px',
                                borderRadius: 12,
                                background: 'var(--accent-amber-soft)',
                                color: 'var(--accent-amber)',
                                fontSize: 12.5,
                                fontWeight: 600,
                                textAlign: 'center',
                              }}
                            >
                              Postponed to {formatShortDate(order.preferred_date)} · Cannot postpone again
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-soft-blue btn-sm"
                                style={{ width: '100%' }}
                                disabled={updatingId === order.id}
                                onClick={() => {
                                  setFailPanelOrderId(null);
                                  setRescheduleDate(getTomorrowIso());
                                  setRescheduleReason('');
                                  setRescheduleOrderId((prev) => (prev === order.id ? null : order.id));
                                }}
                              >
                                <CalendarDays size={14} />
                                {rescheduleOrderId === order.id ? 'Hide Postpone Options' : 'Postpone / Move to Next Day'}
                              </button>

                              {rescheduleOrderId === order.id && (
                                <div className="glass-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>Reschedule Delivery Date</div>
                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                                    {[
                                      { days: 1, label: 'Tomorrow' },
                                      { days: 2, label: '+2 Days' },
                                      { days: 3, label: '+3 Days' },
                                    ].map((opt) => {
                                      const iso = getOffsetDateIso(opt.days);
                                      const active = rescheduleDate === iso;
                                      return (
                                        <button
                                          key={opt.days}
                                          type="button"
                                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-glass'}`}
                                          style={{ padding: '7px 8px', fontSize: 12 }}
                                          onClick={() => setRescheduleDate(iso)}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <input
                                    type="date"
                                    className="glass-input"
                                    style={{ width: '100%' }}
                                    value={rescheduleDate}
                                    min={getTomorrowIso()}
                                    onChange={(e) => setRescheduleDate(e.target.value)}
                                  />
                                  <input
                                    type="text"
                                    className="glass-input"
                                    placeholder="Reason (optional, e.g. Customer out)"
                                    value={rescheduleReason}
                                    onChange={(e) => setRescheduleReason(e.target.value)}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={updatingId === order.id || !rescheduleDate || rescheduleDate === order.preferred_date}
                                    onClick={() => handleRescheduleOrder(order, rescheduleDate, rescheduleReason)}
                                  >
                                    <CalendarDays size={14} />
                                    {updatingId === order.id ? 'Saving...' : `Move Order to ${formatShortDate(rescheduleDate)}`}
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </>
                    )
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div
                        style={{
                          padding: '12px 16px',
                          borderRadius: 16,
                          textAlign: 'center',
                          fontWeight: 600,
                          background: isDelivered ? 'rgba(22, 163, 74, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                          color: isDelivered ? 'var(--accent-mint)' : 'var(--accent-rose)',
                        }}
                      >
                        {isDelivered
                          ? `Delivered · ${order.empty_cans_returned} empties returned · ₹${order.cash_collected || 0} cash`
                          : `Not Delivered (${order.failure_reason || 'Missed'})`}
                      </div>

                      {isDelivered && /\b20\s*l\b/i.test(order.can_size || '') && (
                        <div className="glass-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                            ♻️ 20L Empty Cans Returned
                          </div>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              className="glass-input"
                              style={{ flex: 1, minWidth: 80 }}
                              aria-label="20L Empty Cans Returned"
                              value={emptyCansDraft[order.id] ?? order.empty_cans_returned ?? 0}
                              onChange={(e) =>
                                setEmptyCansDraft((p) => ({
                                  ...p,
                                  [order.id]: Math.max(0, Number(e.target.value)),
                                }))
                              }
                            />
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ whiteSpace: 'nowrap' }}
                              disabled={updatingId === order.id}
                              onClick={() => handleSaveReturnedCans(order)}
                            >
                              {updatingId === order.id ? 'Saving...' : 'Save & Notify'}
                            </button>
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Updates customer ledger & sends a WhatsApp confirmation with the returned count.
                          </div>
                        </div>
                      )}

                      {isFailed &&
                        !(order.failure_reason && order.failure_reason.toLowerCase().startsWith('rescheduled to ')) && (
                        <div className="glass-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>Reschedule Missed Delivery</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                            {[
                              { days: 1, label: 'Tomorrow' },
                              { days: 2, label: '+2 Days' },
                              { days: 3, label: '+3 Days' },
                            ].map((opt) => {
                              const iso = getOffsetDateIso(opt.days);
                              const active = rescheduleDate === iso;
                              return (
                                <button
                                  key={opt.days}
                                  type="button"
                                  className={`btn btn-sm ${active ? 'btn-primary' : 'btn-glass'}`}
                                  style={{ padding: '7px 8px', fontSize: 12 }}
                                  onClick={() => setRescheduleDate(iso)}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          <input
                            type="date"
                            className="glass-input"
                            style={{ width: '100%' }}
                            value={rescheduleDate}
                            min={getTomorrowIso()}
                            onChange={(e) => setRescheduleDate(e.target.value)}
                          />
                          <input
                            type="text"
                            className="glass-input"
                            placeholder="Reason (optional)"
                            value={rescheduleReason}
                            onChange={(e) => setRescheduleReason(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={updatingId === order.id || !rescheduleDate || rescheduleDate === order.preferred_date}
                            onClick={() => handleRescheduleOrder(order, rescheduleDate, rescheduleReason)}
                          >
                            <CalendarDays size={14} />
                            {updatingId === order.id ? 'Saving...' : `Move to ${formatShortDate(rescheduleDate)}`}
                          </button>
                        </div>
                      )}

                      {isDelivered && (
                        <div className="glass-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 13, fontWeight: 700 }}>Payment Status</span>
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: 700,
                                color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                              }}
                            >
                              {order.payment_status === 'paid'
                                ? `PAID · ${(order.payment_mode || 'cod').toUpperCase()} · ₹${order.total_amount || 0}`
                                : `PENDING · ₹${order.total_amount || 0}`}
                            </span>
                          </div>
                          <AppleSelect<'paid_cod' | 'paid_upi' | 'pending'>
                            ariaLabel="Payment Status"
                            disabled={updatingId === order.id}
                            value={
                              order.payment_status === 'paid'
                                ? order.payment_mode === 'upi'
                                  ? 'paid_upi'
                                  : 'paid_cod'
                                : 'pending'
                            }
                            style={{ width: '100%' }}
                            options={[
                              { value: 'paid_cod', label: 'Paid — Cash (COD)' },
                              { value: 'paid_upi', label: 'Paid — UPI' },
                              { value: 'pending', label: 'Pending' },
                            ]}
                            onChange={(next) => {
                              if (next === 'paid_cod') void handlePaymentUpdate(order, 'paid', 'cod');
                              else if (next === 'paid_upi') void handlePaymentUpdate(order, 'paid', 'upi');
                              else void handlePaymentUpdate(order, 'pending');
                            }}
                          />
                        </div>
                      )}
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
