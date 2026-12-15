import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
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
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { STATUS_LABELS, type AssignmentMethod, type DeliveryAgent, type Order, type OrderStats, type OrderStatus } from '../types';
import { AssignModal } from './AssignModal';
import { StaffOrderModal } from './StaffOrderModal';
import { EditOrderModal } from './EditOrderModal';
import { SlidingPillTabs } from './SlidingPillTabs';

type OwnerSegment = 'active' | 'all' | 'home' | 'commercial' | 'cancelled' | 'unassigned';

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

export function OwnerDashboard({ initialSubTab, onNotify, onStatsUpdated, onOpenClusterDispatch }: OwnerDashboardProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [agents, setAgents] = useState<DeliveryAgent[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, queryTimeMs: 0 });

  const [sortBy, setSortBy] = useState<'booked_at' | 'order_code' | 'preferred_date'>('booked_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [activeOnly, setActiveOnly] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [bulkMethod, setBulkMethod] = useState<'distance' | 'pincode' | 'area'>('pincode');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [seedingBusy, setSeedingBusy] = useState(false);
  const [assignModalOrder, setAssignModalOrder] = useState<Order | null>(null);
  const [editModalOrder, setEditModalOrder] = useState<Order | null>(null);
  const [staffOrderOpen, setStaffOrderOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteAllScope, setDeleteAllScope] = useState<'all' | 'cancelled'>('all');
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);

  const activeSegment: OwnerSegment = activeOnly
    ? 'active'
    : unassignedOnly
      ? 'unassigned'
      : statusFilter === 'cancelled'
        ? 'cancelled'
        : typeFilter === 'home'
          ? 'home'
          : typeFilter === 'commercial'
            ? 'commercial'
            : 'all';

  const handleSegmentChange = (seg: OwnerSegment) => {
    setPage(1);
    setActiveOnly(seg === 'active');
    setUnassignedOnly(seg === 'unassigned');
    setStatusFilter(seg === 'cancelled' ? 'cancelled' : '');
    setTypeFilter(seg === 'home' ? 'home' : seg === 'commercial' ? 'commercial' : '');
  };

  useEffect(() => {
    if (!initialSubTab) return;
    if (initialSubTab === 'phone_desk') {
      setStaffOrderOpen(true);
    } else if (['active', 'all', 'home', 'commercial', 'cancelled', 'unassigned'].includes(initialSubTab)) {
      handleSegmentChange(initialSubTab as OwnerSegment);
    }
  }, [initialSubTab]);

  // Debounce search for lakh-scale smoothness
  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ordersRes, statsRes, agentsRes] = await Promise.all([
        api.getOrders({
          page,
          limit: 20,
          sortBy,
          sortDir,
          status: statusFilter,
          orderType: typeFilter,
          unassignedOnly,
          activeOnly,
          search: searchQuery,
        }),
        api.getStats(),
        api.getAgents(),
      ]);
      setOrders(ordersRes.data);
      setMeta(ordersRes.meta);
      setStats(statsRes);
      onStatsUpdated(statsRes);
      setAgents(agentsRes.data);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, statusFilter, typeFilter, unassignedOnly, activeOnly, searchQuery, onNotify, onStatsUpdated]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssignOrder = async (method: AssignmentMethod, agentId?: number) => {
    if (!assignModalOrder) return;
    const res = await api.assignOrder(assignModalOrder.id, method, agentId);
    onNotify(`${assignModalOrder.order_code}: ${res.reason}`);
    await loadData();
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

  const handleCancelOrder = async (order: Order) => {
    try {
      await api.cancelOrder(order.id, 'Cancelled by Owner');
      onNotify(`${order.order_code} cancelled — WhatsApp cancellation sent to customer!`);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteOrder = async (order: Order) => {
    try {
      await api.deleteOrder(order.id);
      onNotify(`Order ${order.order_code} permanently deleted.`);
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
          : `Permanently deleted ${res.deletedCount.toLocaleString('en-IN')} ${
              deleteAllScope === 'cancelled' ? 'cancelled ' : ''
            }order(s).`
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

  const handleBenchmarkSeed = async () => {
    setSeedingBusy(true);
    try {
      const res = await api.seedBenchmarkOrders(25000);
      onNotify(
        `Seeded +${res.inserted.toLocaleString('en-IN')} orders in ${res.durationMs}ms (Total: ${res.totalOrders.toLocaleString('en-IN')})`
      );
      setPage(1);
      await loadData();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSeedingBusy(false);
    }
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Owner Command Center</h1>
          <p className="hero-subtitle">
            Manage active Home & Commercial water can orders, edit or cancel orders, group by area/distance, and send live WhatsApp updates.
          </p>
        </div>

        <div className="hero-actions-grid">
          {onOpenClusterDispatch && (
            <button type="button" className="btn btn-indigo btn-sm" onClick={onOpenClusterDispatch}>
              <Sparkles size={14} />
              Group Dispatch
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setStaffOrderOpen(true)}>
            <PhoneCall size={14} />
            + Phone Order
          </button>
          <span
            className="pill hero-latency-pill"
            title="Indexed SQLite WAL query latency"
            style={{ background: 'rgba(255, 255, 255, 0.72)', color: 'var(--text-secondary)', padding: '8px 14px' }}
          >
            <Zap size={14} color="#0071e3" />
            {meta.queryTimeMs} ms · {meta.total.toLocaleString('en-IN')} orders
          </span>
          <button type="button" className="btn btn-glass btn-sm" onClick={handleBenchmarkSeed} disabled={seedingBusy}>
            <Database size={14} />
            {seedingBusy ? 'Seeding 25k...' : '+25k Scale Test'}
          </button>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            style={{ color: '#e11d48' }}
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
            Delete All
          </button>
          <button type="button" className="btn btn-glass btn-sm" onClick={loadData}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {/* Apple-style Sliding Pill Segment Filter */}
      <div style={{ marginBottom: 20 }}>
        <SlidingPillTabs<OwnerSegment>
          ariaLabel="Filter water orders"
          value={activeSegment}
          onChange={handleSegmentChange}
          items={[
            {
              id: 'active',
              label: 'Active now',
              badge: stats ? Number(stats.activeNow || 0) : 0,
            },
            { id: 'all', label: 'All orders' },
            { id: 'home', label: 'Home orders' },
            { id: 'commercial', label: 'Commercial orders' },
            {
              id: 'cancelled',
              label: 'Cancelled',
              badge: stats ? Number(stats.cancelledOrders || 0) : 0,
            },
            {
              id: 'unassigned',
              label: 'Unassigned',
              badge: stats ? Number(stats.unassigned || 0) : 0,
            },
          ]}
        />
      </div>

      {/* KPI Summary Cards */}
      {stats && (
        <div className="kpi-grid">
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Active Right Now <Package size={15} color="#0071e3" />
            </span>
            <span className="kpi-value" style={{ color: '#0071e3' }}>
              {Number(stats.activeNow || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Unassigned <Clock size={15} color="#d97706" />
            </span>
            <span className="kpi-value" style={{ color: Number(stats.unassigned) > 0 ? '#b45309' : undefined }}>
              {Number(stats.unassigned || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Home Orders <Home size={15} color="#0ea5e9" />
            </span>
            <span className="kpi-value">{Number(stats.homeOrders || 0).toLocaleString('en-IN')}</span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Commercial Orders <Building2 size={15} color="#9333ea" />
            </span>
            <span className="kpi-value">{Number(stats.commercialOrders || 0).toLocaleString('en-IN')}</span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Delivered <CheckCircle2 size={15} color="#16a34a" />
            </span>
            <span className="kpi-value" style={{ color: '#15803d' }}>
              {Number(stats.delivered || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">
              Cancelled <XCircle size={15} color="#64748b" />
            </span>
            <span className="kpi-value" style={{ color: '#64748b' }}>
              {Number(stats.cancelledOrders || 0).toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      )}

      {/* Smart Bulk Auto-Assign Bar */}
      <div
        className="glass-panel"
        style={{
          padding: '14px 20px',
          marginBottom: 16,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 240px', minWidth: 0 }}>
          <Sparkles size={18} color="#0071e3" style={{ flexShrink: 0 }} />
          <span style={{ fontWeight: 600, fontSize: 14 }}>Smart Delivery Auto-Assignment</span>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Assign all unassigned orders automatically using your preferred rule:
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', maxWidth: '100%', minWidth: 0 }}>
          <select
            className="glass-select"
            style={{ minWidth: 0, maxWidth: '100%', flex: '1 1 170px' }}
            value={bulkMethod}
            onChange={(e) => setBulkMethod(e.target.value as 'distance' | 'pincode' | 'area')}
            aria-label="Bulk assignment strategy"
          >
            <option value="distance">By Nearest Distance</option>
            <option value="pincode">By Pincode Match</option>
            <option value="area">By Area Name Match</option>
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleBulkAssign} disabled={bulkBusy}>
            {bulkBusy ? 'Assigning...' : 'Auto-Assign Unassigned'}
          </button>
        </div>
      </div>

      {/* Search, Filter & Sort Toolbar */}
      <div className="glass-panel toolbar">
        <div className="toolbar-search">
          <Search size={15} className="toolbar-search-icon" />
          <input
            className="glass-input"
            placeholder="Search Order ID (AQ-100001), phone, area, or pincode..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <select
          className="glass-select"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as 'booked_at' | 'order_code' | 'preferred_date');
            setPage(1);
          }}
          aria-label="Sort by"
        >
          <option value="booked_at">Sort: Booked Date</option>
          <option value="order_code">Sort: Order ID</option>
          <option value="preferred_date">Sort: Delivery Date</option>
        </select>

        <button
          type="button"
          className="btn btn-glass btn-sm"
          onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
        >
          <ArrowDownUp size={14} />
          {sortDir === 'desc' ? 'Newest / High' : 'Oldest / Low'}
        </button>

        <select
          className="glass-select"
          value={statusFilter}
          onChange={(e) => {
            setActiveOnly(false);
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          {STATUS_FLOW.map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        <select
          className="glass-select"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by order type"
        >
          <option value="">All Types</option>
          <option value="home">Home Orders</option>
          <option value="commercial">Commercial Orders</option>
        </select>

        <button
          type="button"
          className={`btn btn-sm ${unassignedOnly ? 'btn-primary' : 'btn-glass'}`}
          onClick={() => {
            setUnassignedOnly((v) => !v);
            setPage(1);
          }}
        >
          Unassigned Only
        </button>
      </div>

      {/* Orders List — Borderless Liquid Glass Table */}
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
            <div className="desktop-table-only">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Water Cans</th>
                    <th>Delivery Location</th>
                    <th>Preferred Slot</th>
                    <th>Status</th>
                    <th>Delivery Agent</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{order.order_code}</div>
                        <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center' }}>
                          <span className={`pill pill-${order.order_type}`}>
                            {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                          Booked {new Date(order.booked_at).toLocaleDateString()}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600 }}>{order.customer_name}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 }}>
                          <Phone size={12} />
                          {order.contact_phone}
                        </div>
                        {order.festival_name && (
                          <div style={{ fontSize: 12, color: '#7e22ce', marginTop: 4, fontWeight: 500 }}>
                            {order.festival_name}
                            {order.people_count ? ` · ${order.people_count} staff/people` : ''}
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>
                          {order.can_count} × {order.can_size}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                          ₹{order.total_amount || 0} · {(order.payment_mode || 'cod').toUpperCase()} ({order.payment_status || 'pending'})
                        </div>
                      </td>

                      <td style={{ maxWidth: 240 }}>
                        <div style={{ fontWeight: 500, display: 'flex', alignItems: 'flex-start', gap: 5 }}>
                          <MapPin size={13} style={{ flexShrink: 0, marginTop: 3, color: '#0071e3' }} />
                          <span>
                            {order.area_name} · {order.pincode}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{order.address}</div>
                        {order.landmark && (
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                            Landmark: {order.landmark}
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ fontWeight: 600 }}>{order.preferred_date}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{order.preferred_time}</div>
                      </td>

                      <td>
                        <select
                          className={`pill pill-${order.status}`}
                          style={{ cursor: 'pointer', paddingRight: 10 }}
                          value={order.status}
                          onChange={(e) => handleStatusChange(order, e.target.value as OrderStatus)}
                          aria-label={`Update status for ${order.order_code}`}
                        >
                          {STATUS_FLOW.map((st) => (
                            <option key={st} value={st} style={{ background: '#fff', color: '#1d1d1f' }}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td>
                        {order.agent_name ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{order.agent_name}</span>
                            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                              via {order.assignment_method || 'manual'}
                            </span>
                            {order.status !== 'cancelled' && order.status !== 'delivered' && (
                              <button
                                type="button"
                                className="btn btn-soft-blue btn-sm"
                                style={{ width: 'fit-content', padding: '4px 10px', fontSize: 12 }}
                                onClick={() => setAssignModalOrder(order)}
                              >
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
                            <UserPlus size={14} />
                            Assign Agent
                          </button>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>

                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            style={{ padding: '6px 10px' }}
                            title="Edit order"
                            onClick={() => setEditModalOrder(order)}
                          >
                            <Pencil size={13} />
                            Edit
                          </button>
                          {order.status !== 'delivered' && order.status !== 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ padding: '6px 10px', color: '#d97706' }}
                              title="Cancel order"
                              onClick={() => handleCancelOrder(order)}
                            >
                              <XCircle size={13} />
                              Cancel
                            </button>
                          )}
                          {order.status === 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ padding: '6px 10px', color: '#e11d48' }}
                              title="Delete cancelled order"
                              onClick={() => handleDeleteOrder(order)}
                            >
                              <Trash2 size={13} />
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile & Small Tablet Card List (Zero Horizontal Overflow) */}
            <div className="mobile-cards-only">
              <div className="mobile-card-list">
                {orders.map((order) => (
                  <div key={order.id} className="mobile-order-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                        <span style={{ fontWeight: 700, fontSize: 15.5 }}>{order.order_code}</span>
                        <span className={`pill pill-${order.order_type}`} style={{ fontSize: 11, padding: '2px 8px' }}>
                          {order.order_type === 'commercial' ? 'Commercial' : 'Home'}
                        </span>
                      </div>
                      <select
                        className={`pill pill-${order.status}`}
                        style={{ cursor: 'pointer', fontSize: 11.5, maxWidth: '100%', minWidth: 0 }}
                        value={order.status}
                        onChange={(e) => handleStatusChange(order, e.target.value as OrderStatus)}
                      >
                        {STATUS_FLOW.map((st) => (
                          <option key={st} value={st} style={{ background: '#fff', color: '#1d1d1f' }}>
                            {STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                      <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                        <div style={{ fontWeight: 600, fontSize: 14.5 }}>{order.customer_name}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
                          <Phone size={12} style={{ flexShrink: 0 }} />
                          <span>{order.contact_phone}</span>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                          {order.can_count} × {order.can_size}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          ₹{order.total_amount || 0} · {(order.payment_mode || 'cod').toUpperCase()}
                        </div>
                      </div>
                    </div>

                    {order.festival_name && (
                      <div style={{ fontSize: 12, color: '#7e22ce', fontWeight: 600 }}>
                        {order.festival_name}
                        {order.people_count ? ` · ${order.people_count} staff/people` : ''}
                      </div>
                    )}

                    <div style={{ fontSize: 12.5, color: 'var(--text-primary)', display: 'flex', gap: 6, alignItems: 'flex-start', minWidth: 0 }}>
                      <MapPin size={13} style={{ flexShrink: 0, marginTop: 2, color: '#0071e3' }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong>{order.area_name} ({order.pincode})</strong> — {order.address}
                        {order.landmark ? ` · ${order.landmark}` : ''}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-muted)', flexWrap: 'wrap', gap: 6 }}>
                      <span>Slot: {order.preferred_date} · {order.preferred_time}</span>
                      <span>
                        Driver: <strong>{order.agent_name || 'Unassigned'}</strong>
                      </span>
                    </div>

                    <div className="mobile-card-actions">
                      {order.status !== 'cancelled' && order.status !== 'delivered' && (
                        <button
                          type="button"
                          className={`btn btn-sm ${order.agent_name ? 'btn-soft-blue' : 'btn-primary'}`}
                          style={{ width: '100%' }}
                          onClick={() => setAssignModalOrder(order)}
                        >
                          <UserPlus size={14} />
                          {order.agent_name ? 'Reassign' : 'Assign'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        style={{ width: '100%' }}
                        onClick={() => setEditModalOrder(order)}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      {order.status !== 'delivered' && order.status !== 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          style={{ width: '100%', gridColumn: '1 / -1', color: '#d97706' }}
                          onClick={() => handleCancelOrder(order)}
                        >
                          <XCircle size={14} />
                          Cancel Order
                        </button>
                      )}
                      {order.status === 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          style={{ width: '100%', color: '#e11d48' }}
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
            {meta.total.toLocaleString('en-IN')} total matching orders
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
            loadData();
          }}
        />
      )}

      {staffOrderOpen && (
        <StaffOrderModal
          onClose={() => setStaffOrderOpen(false)}
          onCreated={(msg) => {
            onNotify(msg);
            loadData();
          }}
        />
      )}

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

                  <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', color: '#1d1d1f' }}>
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
                          background: deleteAllScope === 'all' ? '#1d1d1f' : 'transparent',
                          color: deleteAllScope === 'all' ? '#fff' : '#1d1d1f',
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
                          background: deleteAllScope === 'cancelled' ? '#1d1d1f' : 'transparent',
                          color: deleteAllScope === 'cancelled' ? '#fff' : '#1d1d1f',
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
                        boxShadow: '0 6px 18px rgba(225, 29, 72, 0.26)',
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
