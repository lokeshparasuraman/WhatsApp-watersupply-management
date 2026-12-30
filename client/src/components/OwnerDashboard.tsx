import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Home,
  MapPin,
  Package,
  Pencil,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { STATUS_LABELS, type AssignmentMethod, type DeliveryAgent, type Order, type OrderStats, type OrderStatus } from '../types';
import { AssignModal } from './AssignModal';
import { StaffOrderModal } from './StaffOrderModal';
import { EditOrderModal } from './EditOrderModal';
import { SlidingPillTabs } from './SlidingPillTabs';
import { AppleSelect } from './AppleSelect';
import { useScrollLock } from '../hooks/useScrollLock';

type OwnerSegment = 'active' | 'all' | 'home' | 'commercial' | 'cancelled' | 'unassigned' | 'assigned' | 'postponed';

interface OwnerDashboardProps {
  initialSubTab?: string;
  onNotify: (msg: string) => void;
  onStatsUpdated: (stats: OrderStats) => void;
  onOpenClusterDispatch?: () => void;
}

const STATUS_FLOW: OrderStatus[] = [
  'order_made',
  'picked',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed',
  'cancelled',
];

const CANCEL_REASONS = [
  'Customer requested cancellation',
  'Out of stock for selected slot',
  'Duplicate order',
  'Invalid or unreachable address',
  'Payment not received',
];

function formatCsvCell(value: unknown): string {
  const s = String(value ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function OwnerDashboard({ initialSubTab, onNotify, onStatsUpdated, onOpenClusterDispatch }: OwnerDashboardProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [agents, setAgents] = useState<DeliveryAgent[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, queryTimeMs: 0 });

  const [sortBy, setSortBy] = useState<'booked_at' | 'order_code' | 'preferred_date'>('booked_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [postponedOnly, setPostponedOnly] = useState(false);
  const [activeOnly, setActiveOnly] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [bulkMethod, setBulkMethod] = useState<'distance' | 'pincode' | 'area'>('pincode');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [assignModalOrder, setAssignModalOrder] = useState<Order | null>(null);
  const [editModalOrder, setEditModalOrder] = useState<Order | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState<string>(CANCEL_REASONS[0]);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [staffOrderOpen, setStaffOrderOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteAllScope, setDeleteAllScope] = useState<'all' | 'cancelled'>('all');
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);

  useScrollLock(deleteAllOpen || cancelModalOrder !== null);

  const activeSegment: OwnerSegment = postponedOnly
    ? 'postponed'
    : activeOnly
      ? 'active'
      : unassignedOnly
        ? 'unassigned'
        : assignedOnly
          ? 'assigned'
          : statusFilter === 'cancelled'
            ? 'cancelled'
            : typeFilter === 'home'
              ? 'home'
              : typeFilter === 'commercial'
                ? 'commercial'
                : 'all';

  const handleSegmentChange = (seg: OwnerSegment) => {
    setPage(1);
    setPostponedOnly(seg === 'postponed');
    setActiveOnly(seg === 'active');
    setUnassignedOnly(seg === 'unassigned');
    setAssignedOnly(seg === 'assigned');
    setStatusFilter(seg === 'cancelled' ? 'cancelled' : '');
    setTypeFilter(seg === 'home' ? 'home' : seg === 'commercial' ? 'commercial' : '');
  };

  useEffect(() => {
    if (!initialSubTab) return;
    if (initialSubTab === 'phone_desk') {
      setStaffOrderOpen(true);
    } else if (['active', 'all', 'home', 'commercial', 'cancelled', 'unassigned', 'assigned'].includes(initialSubTab)) {
      handleSegmentChange(initialSubTab as OwnerSegment);
    }
  }, [initialSubTab]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ordersRes, statsRes, agentsRes] = await Promise.all([
        api.getOrders({
          page,
          limit: 20,
          sortBy,
          sortDir,
          status: statusFilter,
          orderType: typeFilter,
          orderSource: sourceFilter,
          unassignedOnly,
          assignedOnly,
          activeOnly,
          search: searchQuery,
        }),
        api.getStats(),
        api.getAgents(),
      ]);
      // Strict client-side guard so assigned/unassigned/postponed tabs stay cleanly separated
      const filteredRows = postponedOnly
        ? ordersRes.data.filter(
            (o) =>
              o.status !== 'delivered' &&
              o.status !== 'cancelled' &&
              Boolean(o.failure_reason && o.failure_reason.toLowerCase().startsWith('rescheduled to '))
          )
        : unassignedOnly
          ? ordersRes.data.filter((o) => !o.assigned_agent_id && !o.agent_name)
          : assignedOnly
            ? ordersRes.data.filter((o) => Boolean(o.assigned_agent_id || o.agent_name))
            : ordersRes.data;
      setOrders(filteredRows);
      setMeta(ordersRes.meta);
      setStats(statsRes);
      onStatsUpdated(statsRes);
      setAgents(agentsRes.data);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, statusFilter, typeFilter, sourceFilter, unassignedOnly, assignedOnly, postponedOnly, activeOnly, searchQuery, onNotify, onStatsUpdated]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useRealtimeEvent('OrderChanged', () => {
    void loadData(true);
  });

  const handleAssignOrder = async (method: AssignmentMethod, agentId?: number) => {
    if (!assignModalOrder) return;
    const targetId = assignModalOrder.id;
    const targetCode = assignModalOrder.order_code;
    const wasUnassigned = !assignModalOrder.assigned_agent_id;
    const res = await api.assignOrder(targetId, method, agentId);

    // Immediately update UI state so the order switches from "Assign" -> driver name with zero delay
    setOrders((prev) =>
      unassignedOnly
        ? prev.filter((o) => o.id !== targetId)
        : prev.map((o) =>
            o.id === targetId
              ? {
                  ...o,
                  assigned_agent_id: res.agentId,
                  agent_name: res.agentName,
                  assignment_method: res.method,
                }
              : o
          )
    );
    if (wasUnassigned) {
      setStats((prev) =>
        prev
          ? {
              ...prev,
              unassigned: Math.max(0, Number(prev.unassigned || 0) - 1),
              assigned: Number(prev.assigned ?? Math.max(0, Number(prev.activeNow || 0) - Number(prev.unassigned || 0))) + 1,
            }
          : prev
      );
    }

    onNotify(`${targetCode}: Assigned to ${res.agentName} (${res.method})`);
    void loadData(true);
  };

  const handleBulkAssign = async () => {
    setBulkBusy(true);
    try {
      const res = await api.bulkAssign(bulkMethod, 500);
      onNotify(
        res.assignedCount > 0
          ? `Auto-assigned ${res.assignedCount} orders by ${res.method}`
          : 'No unassigned active orders found'
      );
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    try {
      await api.updateOrderStatus(order.id, nextStatus);
      onNotify(`${order.order_code} marked "${STATUS_LABELS[nextStatus]}" — WhatsApp update sent!`);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelModalOrder) return;
    setCancelBusy(true);
    try {
      await api.cancelOrder(cancelModalOrder.id, cancelReason);
      onNotify(`${cancelModalOrder.order_code} cancelled — WhatsApp update sent.`);
      setCancelModalOrder(null);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setCancelBusy(false);
    }
  };

  const handleDeleteOrder = async (order: Order) => {
    try {
      await api.deleteOrder(order.id);
      onNotify(`Order ${order.order_code} deleted.`);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleConfirmDeleteAll = async () => {
    const scopeCount = deleteAllScope === 'cancelled' ? Number(stats?.cancelledOrders || 0) : Number(stats?.total || 0);
    if (scopeCount === 0) {
      onNotify('Nothing to delete.');
      setDeleteAllOpen(false);
      return;
    }
    setDeleteAllBusy(true);
    try {
      const res = await api.deleteAllOrders(deleteAllScope);
      onNotify(
        res.deletedCount === 0
          ? 'Nothing to delete.'
          : `Deleted ${res.deletedCount.toLocaleString('en-IN')} ${deleteAllScope === 'cancelled' ? 'cancelled ' : ''}order(s).`
      );
      setDeleteAllOpen(false);
      setPage(1);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setDeleteAllBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (orders.length === 0) {
      onNotify('No orders on this view to export.');
      return;
    }
    const headers = [
      'Order Code',
      'Type',
      'Customer',
      'Phone',
      'Product',
      'Qty',
      'Amount (INR)',
      'Payment Mode',
      'Payment Status',
      'Area',
      'Pincode',
      'Address',
      'Delivery Date',
      'Time Slot',
      'Status',
      'Driver',
      'Empty Cans Returned',
    ];
    const rows = orders.map((o) => [
      o.order_code,
      o.order_type,
      o.customer_name,
      o.contact_phone,
      o.can_size,
      o.can_count,
      o.total_amount,
      o.payment_mode,
      o.payment_status,
      o.area_name,
      o.pincode,
      o.address,
      o.preferred_date,
      o.preferred_time,
      STATUS_LABELS[o.status],
      o.agent_name || 'Unassigned',
      o.empty_cans_returned,
    ]);
    const csv = [headers.map(formatCsvCell).join(','), ...rows.map((r) => r.map(formatCsvCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `waters-orders-${activeSegment}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${orders.length} orders to CSV.`);
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Orders</h1>
          <p className="hero-subtitle">
            Manage Home & Commercial bookings, assign drivers, edit or cancel orders, and export dispatch sheets.
          </p>
        </div>

        <div className="hero-actions-grid">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setStaffOrderOpen(true)}>
            <PhoneCall size={14} />
            + Phone Order
          </button>
          {onOpenClusterDispatch && (
            <button type="button" className="btn btn-indigo btn-sm" onClick={onOpenClusterDispatch}>
              <Sparkles size={14} />
              Group Dispatch
            </button>
          )}
          <button type="button" className="btn btn-glass btn-sm" onClick={handleExportCsv} title="Export current view as CSV">
            <Download size={14} />
            Export CSV
          </button>
          <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadData()}>
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            style={{ color: 'var(--accent-rose)' }}
            onClick={() => {
              if (!stats || Number(stats.total || 0) === 0) {
                onNotify('Nothing to delete — there are no orders.');
                return;
              }
              setDeleteAllScope(activeSegment === 'cancelled' ? 'cancelled' : 'all');
              setDeleteAllOpen(true);
            }}
          >
            <Trash2 size={14} />
            Clear
          </button>
        </div>
      </div>

      {/* Clickable KPI Summary Cards — Tap any card to filter immediately */}
      {stats && (
        <div className="kpi-grid">
          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'active'}
            onClick={() => handleSegmentChange('active')}
          >
            <span className="kpi-label">
              Active Now <Package size={15} color="var(--accent-blue)" />
            </span>
            <span className="kpi-value" style={{ color: 'var(--accent-blue)' }}>
              {Number(stats.activeNow || 0).toLocaleString('en-IN')}
            </span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'unassigned'}
            onClick={() => handleSegmentChange('unassigned')}
          >
            <span className="kpi-label">
              Unassigned <Clock size={15} color="var(--accent-amber)" />
            </span>
            <span className="kpi-value" style={{ color: Number(stats.unassigned) > 0 ? 'var(--accent-amber)' : undefined }}>
              {Number(stats.unassigned || 0).toLocaleString('en-IN')}
            </span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'assigned'}
            onClick={() => handleSegmentChange('assigned')}
          >
            <span className="kpi-label">
              Assigned <UserPlus size={15} color="var(--accent-mint)" />
            </span>
            <span className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
              {Number(stats.assigned ?? Math.max(0, Number(stats.activeNow || 0) - Number(stats.unassigned || 0))).toLocaleString('en-IN')}
            </span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'home'}
            onClick={() => handleSegmentChange('home')}
          >
            <span className="kpi-label">
              Home <Home size={15} color="#0ea5e9" />
            </span>
            <span className="kpi-value">{Number(stats.homeOrders || 0).toLocaleString('en-IN')}</span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'commercial'}
            onClick={() => handleSegmentChange('commercial')}
          >
            <span className="kpi-label">
              Commercial <Building2 size={15} color="var(--accent-indigo)" />
            </span>
            <span className="kpi-value">{Number(stats.commercialOrders || 0).toLocaleString('en-IN')}</span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={statusFilter === 'delivered'}
            onClick={() => {
              setPage(1);
              setActiveOnly(false);
              setUnassignedOnly(false);
              setTypeFilter('');
              setStatusFilter('delivered');
            }}
          >
            <span className="kpi-label">
              Delivered <CheckCircle2 size={15} color="var(--accent-mint)" />
            </span>
            <span className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
              {Number(stats.delivered || 0).toLocaleString('en-IN')}
            </span>
          </button>

          <button
            type="button"
            className="glass-card kpi-card kpi-card-interactive"
            data-active={activeSegment === 'cancelled'}
            onClick={() => handleSegmentChange('cancelled')}
          >
            <span className="kpi-label">
              Cancelled <XCircle size={15} color="var(--text-muted)" />
            </span>
            <span className="kpi-value" style={{ color: 'var(--text-muted)' }}>
              {Number(stats.cancelledOrders || 0).toLocaleString('en-IN')}
            </span>
          </button>
        </div>
      )}

      {/* Segment Filter */}
      <div style={{ marginBottom: 16 }}>
        <SlidingPillTabs<OwnerSegment>
          ariaLabel="Filter water orders"
          value={activeSegment}
          onChange={handleSegmentChange}
          items={[
            { id: 'active', label: 'Active Now', badge: stats ? Number(stats.activeNow || 0) : 0 },
            { id: 'unassigned', label: 'Unassigned', badge: stats ? Number(stats.unassigned || 0) : 0 },
            {
              id: 'assigned',
              label: 'Assigned',
              badge: stats ? Number(stats.assigned ?? Math.max(0, Number(stats.activeNow || 0) - Number(stats.unassigned || 0))) : 0,
            },
            { id: 'all', label: 'All Orders' },
            { id: 'postponed', label: 'Postponed' },
            { id: 'home', label: 'Home' },
            { id: 'commercial', label: 'Commercial' },
            { id: 'cancelled', label: 'Cancelled', badge: stats ? Number(stats.cancelledOrders || 0) : 0 },
          ]}
        />
      </div>

      {/* Compact Auto-Assign Bar */}
      {stats && Number(stats.unassigned || 0) > 0 && (
        <div className="glass-panel auto-assign-strip">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Sparkles size={16} color="var(--accent-blue)" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>
              {Number(stats.unassigned).toLocaleString('en-IN')} unassigned order{Number(stats.unassigned) === 1 ? '' : 's'} ready for dispatch
            </span>
          </div>

          <div className="auto-assign-controls">
            <AppleSelect<'distance' | 'pincode' | 'area'>
              style={{ minWidth: 0, flex: '1 1 160px' }}
              value={bulkMethod}
              onChange={(val) => setBulkMethod(val)}
              ariaLabel="Bulk assignment strategy"
              options={[
                { value: 'distance', label: 'Nearest Distance' },
                { value: 'pincode', label: 'Pincode Match' },
                { value: 'area', label: 'Area Match' },
              ]}
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={handleBulkAssign} disabled={bulkBusy}>
              {bulkBusy ? 'Assigning...' : 'Auto-Assign All'}
            </button>
          </div>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <div className="glass-panel toolbar">
        <div className="toolbar-search">
          <Search size={15} className="toolbar-search-icon" />
          <input
            className="glass-input"
            placeholder="Search order ID, phone, customer, area, or pincode..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <AppleSelect<'booked_at' | 'order_code' | 'preferred_date'>
          value={sortBy}
          onChange={(val) => {
            setSortBy(val);
            setPage(1);
          }}
          ariaLabel="Sort by"
          options={[
            { value: 'booked_at', label: 'Booked Date' },
            { value: 'order_code', label: 'Order ID' },
            { value: 'preferred_date', label: 'Delivery Date' },
          ]}
        />

        <button
          type="button"
          className="btn btn-glass btn-sm"
          onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
        >
          <ArrowDownUp size={14} />
          {sortDir === 'desc' ? 'Newest' : 'Oldest'}
        </button>

        <AppleSelect<string>
          value={statusFilter}
          onChange={(val) => {
            setActiveOnly(false);
            setStatusFilter(val);
            setPage(1);
          }}
          ariaLabel="Filter by status"
          options={[
            { value: '', label: 'All Statuses' },
            ...STATUS_FLOW.map((st) => ({ value: st, label: STATUS_LABELS[st] })),
          ]}
        />

        <AppleSelect<string>
          value={typeFilter}
          onChange={(val) => {
            setTypeFilter(val);
            setPage(1);
          }}
          ariaLabel="Filter by order type"
          options={[
            { value: '', label: 'All Types' },
            { value: 'home', label: 'Home' },
            { value: 'commercial', label: 'Commercial' },
          ]}
        />

        <AppleSelect<string>
          value={sourceFilter}
          onChange={(val) => {
            setSourceFilter(val);
            setPage(1);
          }}
          ariaLabel="Filter by order source"
          options={[
            { value: '', label: 'All Sources' },
            { value: 'website', label: 'Website' },
            { value: 'whatsapp', label: 'WhatsApp' },
            { value: 'phone', label: 'Phone Desk' },
            { value: 'subscription', label: 'Auto-Refill' },
          ]}
        />
      </div>

      {/* Orders Table / Responsive Card List */}
      <div className="glass-panel table-wrap">
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>Loading orders...</div>
        ) : orders.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
            No orders match your current filters.
          </div>
        ) : (
          <>
            {/* Desktop & Large Tablet View */}
            <div className="desktop-table-only responsive-table-scroll">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Items & Payment</th>
                    <th>Location</th>
                    <th>Slot</th>
                    <th>Status</th>
                    <th>Driver</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{order.order_code}</div>
                        <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <span className={`pill pill-${order.order_type}`}>
                            {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                          </span>
                          <span
                            className="pill"
                            style={{
                              fontSize: 10.5,
                              padding: '2px 7px',
                              background:
                                order.order_source === 'whatsapp'
                                  ? 'rgba(22, 163, 74, 0.14)'
                                  : order.order_source === 'phone'
                                    ? 'rgba(217, 119, 6, 0.14)'
                                    : order.order_source === 'subscription'
                                      ? 'rgba(88, 86, 214, 0.14)'
                                      : 'rgba(0, 113, 227, 0.12)',
                              color:
                                order.order_source === 'whatsapp'
                                  ? '#15803d'
                                  : order.order_source === 'phone'
                                    ? '#b45309'
                                    : order.order_source === 'subscription'
                                      ? '#4338ca'
                                      : '#0071e3',
                            }}
                          >
                            {order.order_source === 'whatsapp'
                              ? 'WhatsApp'
                              : order.order_source === 'phone'
                                ? 'Phone'
                                : order.order_source === 'subscription'
                                  ? 'Auto-Refill'
                                  : 'Website'}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4, whiteSpace: 'nowrap' }}>
                          {new Date(order.booked_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{order.customer_name}</div>
                        <a
                          href={`tel:${order.contact_phone}`}
                          style={{
                            fontSize: 12.5,
                            color: 'var(--accent-blue)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            marginTop: 3,
                            textDecoration: 'none',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Phone size={12} />
                          {order.contact_phone}
                        </a>
                        {order.festival_name && (
                          <div style={{ fontSize: 11.5, color: 'var(--accent-indigo)', marginTop: 3, fontWeight: 500, whiteSpace: 'nowrap' }}>
                            {order.festival_name}
                            {order.people_count ? ` · ${order.people_count} ppl` : ''}
                          </div>
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>
                          {order.can_count} × {order.can_size}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>₹{Number(order.total_amount || 0).toLocaleString('en-IN')} · {(order.payment_mode || 'cod').toUpperCase()}</span>
                        </div>
                        <span
                          className="pill"
                          style={{
                            marginTop: 4,
                            fontSize: 10.5,
                            padding: '2px 7px',
                            background: order.payment_status === 'paid' ? 'var(--accent-mint-soft)' : 'var(--accent-amber-soft)',
                            color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                            fontWeight: 700,
                          }}
                        >
                          {order.payment_status === 'paid' ? 'Paid' : 'Pending'}
                        </span>
                        {order.status === 'delivered' && order.empty_cans_returned > 0 && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                            {order.empty_cans_returned} empties back
                          </div>
                        )}
                      </td>

                      <td style={{ minWidth: 185, maxWidth: 240 }}>
                        <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                          <MapPin size={13} style={{ flexShrink: 0, color: 'var(--accent-blue)' }} />
                          <span>
                            {order.area_name} · {order.pincode}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, paddingLeft: 18 }}>
                          {order.address}
                        </div>
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                          {new Date(`${order.preferred_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{order.preferred_time}</div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <select
                            className={`pill pill-${order.status} status-pill-select`}
                            value={order.status}
                            onChange={(e) => handleStatusChange(order, e.target.value as OrderStatus)}
                            aria-label={`Update status for ${order.order_code}`}
                          >
                            {STATUS_FLOW.map((st) => (
                              <option key={st} value={st}>
                                {STATUS_LABELS[st]}
                              </option>
                            ))}
                          </select>
                          {order.status !== 'delivered' &&
                            order.status !== 'cancelled' &&
                            order.failure_reason &&
                            order.failure_reason.toLowerCase().startsWith('rescheduled to ') && (
                            <span
                              className="pill"
                              title={order.failure_reason}
                              style={{
                                fontSize: 10.5,
                                padding: '2px 7px',
                                background: 'var(--accent-amber-soft)',
                                color: 'var(--accent-amber)',
                                fontWeight: 700,
                                maxWidth: 185,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              Postponed · {order.preferred_date}
                            </span>
                          )}
                          {order.status === 'delivered' && (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                              }}
                            >
                              {order.payment_status === 'paid'
                                ? `Paid (${(order.payment_mode || 'cod').toUpperCase()})`
                                : 'Payment Pending'}
                            </span>
                          )}
                          {order.status === 'failed' && order.failure_reason && (
                            <span
                              style={{ fontSize: 11, color: 'var(--accent-rose)', maxWidth: 175 }}
                              title={order.failure_reason}
                            >
                              {order.failure_reason}
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        {order.agent_name || order.assigned_agent_id ? (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontWeight: 600,
                                fontSize: 13.5,
                                color: 'var(--text-primary)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: 999,
                                  background: 'var(--accent-mint)',
                                  flexShrink: 0,
                                }}
                              />
                              {order.agent_name || `Partner #${order.assigned_agent_id}`}
                            </span>
                            {order.status !== 'cancelled' && order.status !== 'delivered' && (
                              <button
                                type="button"
                                className="btn btn-soft-blue btn-sm"
                                onClick={() => setAssignModalOrder(order)}
                                style={{
                                  marginTop: 2,
                                  padding: '4px 10px',
                                  fontSize: 11.5,
                                  gap: 5,
                                  borderRadius: 8,
                                }}
                              >
                                <RefreshCw size={11} />
                                Reassign
                              </button>
                            )}
                          </div>
                        ) : order.status !== 'cancelled' && order.status !== 'delivered' ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => setAssignModalOrder(order)}
                          >
                            <UserPlus size={13} />
                            Assign
                          </button>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>

                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            style={{ padding: '6px 10px' }}
                            title="Edit order"
                            onClick={() => setEditModalOrder(order)}
                          >
                            <Pencil size={13} />
                          </button>
                          {order.status !== 'delivered' && order.status !== 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ padding: '6px 10px', color: 'var(--accent-amber)' }}
                              title="Cancel order"
                              onClick={() => {
                                setCancelReason(CANCEL_REASONS[0]);
                                setCancelModalOrder(order);
                              }}
                            >
                              <XCircle size={13} />
                            </button>
                          )}
                          {order.status === 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ padding: '6px 10px', color: 'var(--accent-rose)' }}
                              title="Delete cancelled order"
                              onClick={() => handleDeleteOrder(order)}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Card List */}
            <div className="mobile-cards-only">
              <div className="mobile-card-list">
                {orders.map((order) => (
                  <div key={order.id} className="mobile-order-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: 15.5 }}>{order.order_code}</span>
                        <span className={`pill pill-${order.order_type}`} style={{ fontSize: 11, padding: '2px 8px' }}>
                          {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                        </span>
                        <span
                          className="pill"
                          style={{
                            fontSize: 10.5,
                            padding: '2px 7px',
                            background:
                              order.order_source === 'whatsapp'
                                ? 'rgba(22, 163, 74, 0.14)'
                                : order.order_source === 'phone'
                                  ? 'rgba(217, 119, 6, 0.14)'
                                  : 'rgba(0, 113, 227, 0.12)',
                            color:
                              order.order_source === 'whatsapp'
                                ? '#15803d'
                                : order.order_source === 'phone'
                                  ? '#b45309'
                                  : '#0071e3',
                          }}
                        >
                          {order.order_source === 'whatsapp'
                            ? 'WhatsApp'
                            : order.order_source === 'phone'
                              ? 'Phone'
                              : order.order_source === 'subscription'
                                ? 'Auto-Refill'
                                : 'Website'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                        <select
                          className={`pill pill-${order.status} status-pill-select`}
                          style={{ fontSize: 11.5 }}
                          value={order.status}
                          onChange={(e) => handleStatusChange(order, e.target.value as OrderStatus)}
                        >
                          {STATUS_FLOW.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        {order.status !== 'delivered' &&
                          order.status !== 'cancelled' &&
                          order.failure_reason &&
                          order.failure_reason.toLowerCase().startsWith('rescheduled to ') && (
                          <span
                            className="pill"
                            title={order.failure_reason}
                            style={{
                              fontSize: 10.5,
                              padding: '2px 7px',
                              background: 'var(--accent-amber-soft)',
                              color: 'var(--accent-amber)',
                              fontWeight: 700,
                            }}
                          >
                            Postponed · {order.preferred_date}
                          </span>
                        )}
                        {order.status === 'delivered' && (
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                            }}
                          >
                            {order.payment_status === 'paid'
                              ? `Paid (${(order.payment_mode || 'cod').toUpperCase()})`
                              : 'Payment Pending'}
                          </span>
                        )}
                        {order.status === 'failed' && order.failure_reason && (
                          <span style={{ fontSize: 10.5, color: 'var(--accent-rose)' }}>
                            {order.failure_reason}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                        <div style={{ fontWeight: 600, fontSize: 14.5 }}>{order.customer_name}</div>
                        <a
                          href={`tel:${order.contact_phone}`}
                          style={{
                            fontSize: 13,
                            color: 'var(--accent-blue)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            marginTop: 2,
                            textDecoration: 'none',
                          }}
                        >
                          <Phone size={12} />
                          <span>{order.contact_phone}</span>
                        </a>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                          {order.can_count} × {order.can_size}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          ₹{Number(order.total_amount || 0).toLocaleString('en-IN')} · {(order.payment_mode || 'cod').toUpperCase()}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            marginTop: 2,
                            color: order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)',
                          }}
                        >
                          {order.payment_status === 'paid' ? 'Paid' : 'Pending'}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: 12.5, color: 'var(--text-primary)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                      <MapPin size={13} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-blue)' }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong>{order.area_name} · {order.pincode}</strong> — {order.address}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-muted)', flexWrap: 'wrap', gap: 6 }}>
                      <span>
                        {new Date(`${order.preferred_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} · {order.preferred_time}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 600 }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 999,
                            background: order.agent_name || order.assigned_agent_id ? 'var(--accent-mint)' : 'var(--accent-amber)',
                            flexShrink: 0,
                          }}
                        />
                        {order.agent_name || (order.assigned_agent_id ? `Partner #${order.assigned_agent_id}` : 'Unassigned')}
                      </span>
                    </div>

                    <div className="mobile-card-actions">
                      {order.status !== 'cancelled' && order.status !== 'delivered' && (
                        <button
                          type="button"
                          className={`btn btn-sm ${order.agent_name || order.assigned_agent_id ? 'btn-soft-blue' : 'btn-primary'}`}
                          onClick={() => setAssignModalOrder(order)}
                        >
                          <UserPlus size={14} />
                          {order.agent_name || order.assigned_agent_id ? 'Reassign' : 'Assign'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        onClick={() => setEditModalOrder(order)}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      {order.status !== 'delivered' && order.status !== 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          style={{ gridColumn: '1 / -1', color: 'var(--accent-amber)' }}
                          onClick={() => {
                            setCancelReason(CANCEL_REASONS[0]);
                            setCancelModalOrder(order);
                          }}
                        >
                          <XCircle size={14} />
                          Cancel Order
                        </button>
                      )}
                      {order.status === 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          style={{ color: 'var(--accent-rose)' }}
                          onClick={() => handleDeleteOrder(order)}
                        >
                          <Trash2 size={14} />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Pagination Footer */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '12px 10px 4px',
          }}
        >
          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Page <strong>{meta.page}</strong> of <strong>{meta.totalPages.toLocaleString('en-IN')}</strong> ·{' '}
            {meta.total.toLocaleString('en-IN')} orders
          </span>
          <div className="mobile-pagination-btns">
            <button
              type="button"
              className="btn btn-glass btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={15} />
              Previous
            </button>
            <button
              type="button"
              className="btn btn-glass btn-sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
            >
              Next
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {assignModalOrder && (
        <AssignModal
          order={assignModalOrder}
          agents={agents}
          onClose={() => setAssignModalOrder(null)}
          onAssign={handleAssignOrder}
        />
      )}

      {editModalOrder && (
        <EditOrderModal
          order={editModalOrder}
          onClose={() => setEditModalOrder(null)}
          onSaved={(msg) => {
            onNotify(msg);
            void loadData();
          }}
        />
      )}

      {staffOrderOpen && (
        <StaffOrderModal
          onClose={() => setStaffOrderOpen(false)}
          onCreated={(msg) => {
            onNotify(msg);
            void loadData();
          }}
        />
      )}

      {/* Cancel Order Confirmation Modal */}
      {cancelModalOrder &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !cancelBusy && setCancelModalOrder(null)}>
            <div className="apple-alert-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400, textAlign: 'left' }}>
              <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>
                Cancel {cancelModalOrder.order_code}?
              </h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                Select a reason to notify <strong>{cancelModalOrder.customer_name}</strong> on WhatsApp.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 }}>
                {CANCEL_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className={`btn btn-sm ${cancelReason === reason ? 'btn-primary' : 'btn-glass'}`}
                    style={{ justifyContent: 'flex-start', width: '100%' }}
                    onClick={() => setCancelReason(reason)}
                  >
                    {reason}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-glass"
                  onClick={() => setCancelModalOrder(null)}
                  disabled={cancelBusy}
                >
                  Keep Order
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ background: '#e11d48', color: '#fff' }}
                  onClick={handleConfirmCancelOrder}
                  disabled={cancelBusy}
                >
                  {cancelBusy ? 'Cancelling...' : 'Confirm Cancel'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Clear / Delete All Confirmation Modal */}
      {deleteAllOpen &&
        createPortal(
          (() => {
            const totalCnt = Number(stats?.total || 0);
            const cancelledCnt = Number(stats?.cancelledOrders || 0);
            const activeCount = deleteAllScope === 'cancelled' ? cancelledCnt : totalCnt;
            return (
              <div className="modal-backdrop" onClick={() => !deleteAllBusy && setDeleteAllOpen(false)}>
                <div className="apple-alert-dialog" onClick={(e) => e.stopPropagation()}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 15,
                      background: 'rgba(244, 63, 94, 0.13)',
                      color: '#e11d48',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 12px',
                    }}
                  >
                    <Trash2 size={20} />
                  </div>

                  <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
                    Delete {deleteAllScope === 'cancelled' ? 'Cancelled' : 'All'} Orders?
                  </h3>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.45 }}>
                    Once deleted, {activeCount.toLocaleString('en-IN')} order{activeCount === 1 ? '' : 's'} cannot be retrieved.
                  </p>

                  {cancelledCnt > 0 && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 6,
                        marginTop: 14,
                        padding: 4,
                        borderRadius: 999,
                        background: 'rgba(15, 35, 66, 0.06)',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{
                          background: deleteAllScope === 'all' ? 'var(--accent-blue)' : 'transparent',
                          color: deleteAllScope === 'all' ? '#fff' : 'var(--text-primary)',
                          padding: '6px 10px',
                          fontSize: 12,
                        }}
                        onClick={() => setDeleteAllScope('all')}
                      >
                        All ({totalCnt.toLocaleString('en-IN')})
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{
                          background: deleteAllScope === 'cancelled' ? 'var(--accent-blue)' : 'transparent',
                          color: deleteAllScope === 'cancelled' ? '#fff' : 'var(--text-primary)',
                          padding: '6px 10px',
                          fontSize: 12,
                        }}
                        onClick={() => setDeleteAllScope('cancelled')}
                      >
                        Cancelled ({cancelledCnt.toLocaleString('en-IN')})
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18 }}>
                    <button
                      type="button"
                      className="btn"
                      style={{
                        width: '100%',
                        padding: '11px 16px',
                        background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
                        color: '#ffffff',
                      }}
                      disabled={deleteAllBusy || activeCount === 0}
                      onClick={handleConfirmDeleteAll}
                    >
                      {deleteAllBusy ? 'Deleting...' : activeCount === 0 ? 'Nothing to Delete' : 'Delete Permanently'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-glass"
                      style={{ width: '100%', padding: '11px 16px' }}
                      onClick={() => setDeleteAllOpen(false)}
                      disabled={deleteAllBusy}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
}
