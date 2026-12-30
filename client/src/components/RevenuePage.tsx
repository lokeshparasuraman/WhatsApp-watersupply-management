import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Coins,
  CreditCard,
  Download,
  Droplets,
  MapPin,
  Package,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { SlidingPillTabs } from './SlidingPillTabs';
import { DailyExpensesPanel } from './DailyExpensesPanel';

interface RevenuePageProps {
  initialPeriod?: string;
  onNotify: (msg: string) => void;
}

export function RevenuePage({ initialPeriod, onNotify }: RevenuePageProps) {
  const [period, setPeriod] = useState<'day' | 'week' | 'month' | 'year'>(
    initialPeriod === 'week' || initialPeriod === 'month' || initialPeriod === 'year' ? initialPeriod : 'day'
  );
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getRevenue>> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (initialPeriod === 'day' || initialPeriod === 'week' || initialPeriod === 'month' || initialPeriod === 'year') {
      setPeriod(initialPeriod);
    }
  }, [initialPeriod]);

  const loadRevenue = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getRevenue(period);
      setData(res);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [period, onNotify]);

  useEffect(() => {
    void loadRevenue();
  }, [loadRevenue]);

  useRealtimeEvent('OrderChanged', () => {
    void loadRevenue(true);
  });

  useRealtimeEvent<{ scope?: string }>('DataUpdated', (payload) => {
    if (!payload?.scope || payload.scope === 'inventory') {
      void loadRevenue(true);
    }
  });

  const formatBucket = (bucket: string) => {
    if (period === 'week' && /^\d{4}-W\d{2}$/.test(bucket)) {
      const [y, w] = bucket.split('-W');
      return `Week ${Number(w)}, ${y}`;
    }
    if (period === 'month' && /^\d{4}-\d{2}$/.test(bucket)) {
      const [y, m] = bucket.split('-');
      return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
      });
    }
    if (period === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
      const [y, m, day] = bucket.split('-');
      return new Date(Number(y), Number(m) - 1, Number(day)).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
    return bucket;
  };

  const formatDateTime = (iso: string | null | undefined) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleExportCsv = () => {
    if (!data || data.series.length === 0) {
      onNotify('No sales data available to export.');
      return;
    }
    const header = ['Period', 'Orders', 'Cans Sold', 'Paid Revenue (INR)', 'Total Revenue (INR)', 'Est. Cost (INR)', 'Profit (INR)'];
    const rows = data.series.map((r) => [
      formatBucket(r.bucket),
      r.orders,
      r.cans,
      r.paidRevenue,
      r.revenue,
      r.cost,
      r.profit,
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `waters-sales-revenue-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported sales report (${period}) as CSV.`);
  };

  const maxRev = Math.max(1, ...(data?.series.map((s) => s.revenue) ?? [1]));
  const s = data?.summary;

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Sales & Revenue</h1>
          <p className="hero-subtitle">
            Real-time water distribution revenue, Home vs Commercial B2B mix, SKU volume, payment collection rate, and depot gross margin.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', maxWidth: '100%', minWidth: 0 }}>
          <SlidingPillTabs<'day' | 'week' | 'month' | 'year'>
            ariaLabel="Revenue period"
            value={period}
            onChange={setPeriod}
            items={[
              { id: 'day', label: 'Per Day' },
              { id: 'week', label: 'Per Week' },
              { id: 'month', label: 'Per Month' },
              { id: 'year', label: 'Per Year' },
            ]}
          />
          <button type="button" className="btn btn-glass btn-sm" onClick={handleExportCsv}>
            <Download size={14} />
            Export CSV
          </button>
          <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadRevenue()}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {/* Revenue and profitability KPI cards */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Today&apos;s Revenue</span>
            <TrendingUp size={15} color="var(--accent-blue)" />
          </div>
          <div className="kpi-value">₹{(s?.todayRevenue ?? 0).toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {(s?.todayOrders ?? 0).toLocaleString('en-IN')} orders today
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>This Month</span>
            <Coins size={15} color="var(--accent-indigo)" />
          </div>
          <div className="kpi-value">₹{(s?.monthRevenue ?? 0).toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {(s?.monthOrders ?? 0).toLocaleString('en-IN')} orders · Year: ₹{(s?.yearRevenue ?? 0).toLocaleString('en-IN')}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Total Cans Sold</span>
            <Droplets size={15} color="var(--accent-blue)" />
          </div>
          <div className="kpi-value">{(s?.totalCansSold ?? 0).toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Avg Order Value: ₹{(s?.avgOrderValue ?? 0).toLocaleString('en-IN')}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Collected (Paid)</span>
            <Wallet size={15} color="var(--accent-mint)" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
            ₹{(s?.paidRevenue ?? 0).toLocaleString('en-IN')}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {s?.collectionRatePct ?? 0}% collection · Pending ₹{(s?.pendingRevenue ?? 0).toLocaleString('en-IN')}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Est. Gross Profit</span>
            <TrendingUp size={15} color="var(--accent-mint)" />
          </div>
          <div className="kpi-value">₹{(s?.estimatedGrossProfit ?? 0).toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {s?.grossMarginPct ?? 0}% margin · Plant POs: ₹{(s?.procurementSpend ?? 0).toLocaleString('en-IN')}
          </div>
        </div>

        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Fulfillment Rate</span>
            <Package size={15} color="var(--accent-indigo)" />
          </div>
          <div className="kpi-value">{s?.deliveredRatePct ?? 0}%</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Delivered vs total active orders
          </div>
        </div>
      </div>

      {/* Period Sales Trend */}
      <div className="glass-panel" style={{ padding: 20, marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              Sales Trend —{' '}
              {period === 'day'
                ? 'Per Day'
                : period === 'week'
                  ? 'Per Week'
                  : period === 'month'
                    ? 'Per Month'
                    : 'Per Year'}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Excludes cancelled orders · Indexed PostgreSQL aggregation ({data?.queryTimeMs ?? 0} ms)
            </div>
          </div>
        </div>

        {loading && !data ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>Loading sales analytics...</div>
        ) : !data || data.series.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
            No orders recorded yet for this period.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {data.series.map((row) => {
              const pct = Math.max(4, Math.round((row.revenue / maxRev) * 100));
              const paidPct = row.revenue > 0 ? Math.round((row.paidRevenue / row.revenue) * 100) : 0;
              return (
                <div key={row.bucket} className="glass-card" style={{ padding: '12px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                    <div style={{ fontWeight: 700, fontSize: 14.5 }}>{formatBucket(row.bucket)}</div>
                    <div style={{ display: 'flex', gap: 12, fontSize: 13, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                      <span>{row.orders.toLocaleString('en-IN')} orders</span>
                      <span>{row.cans.toLocaleString('en-IN')} cans</span>
                      <span style={{ color: 'var(--accent-mint)' }}>Paid: ₹{row.paidRevenue.toLocaleString('en-IN')} ({paidPct}%)</span>
                      <span>Cost: ₹{row.cost.toLocaleString('en-IN')}</span>
                      <span style={{ fontWeight: 700, color: row.profit >= 0 ? 'var(--accent-mint)' : 'var(--accent-rose)' }}>
                        Profit: {row.profit >= 0 ? '+' : ''}₹{row.profit.toLocaleString('en-IN')}
                      </span>
                      <strong style={{ color: 'var(--text-primary)' }}>₹{row.revenue.toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: 'rgba(128, 128, 140, 0.16)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: 'var(--accent-blue)',
                        transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Date-Wise Order & Payment Profit Ledger */}
      <div className="glass-panel table-wrap" style={{ padding: 18, marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15.5 }}>
              <TrendingUp size={16} color="var(--accent-mint)" />
              Date-Wise Revenue, Payments & Profit
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Shows when each order came in, when payment was received by us, and profit per order
            </div>
          </div>
        </div>
        {!data || data.profitLedger.length === 0 ? (
          <div style={{ color: 'var(--text-secondary)', fontSize: 13, padding: 14 }}>No order profit entries yet.</div>
        ) : (
          <table className="glass-table">
            <thead>
              <tr>
                <th>Order & Customer</th>
                <th>Order Date (Came)</th>
                <th>Paid Date (Paid to Us)</th>
                <th>Mode</th>
                <th>Revenue</th>
                <th>Cost</th>
                <th>Profit</th>
              </tr>
            </thead>
            <tbody>
              {data.profitLedger.map((item) => (
                <tr key={item.orderCode}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{item.orderCode}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {item.customerName} · {item.canCount} cans
                    </div>
                  </td>
                  <td style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{formatDateTime(item.bookedAt)}</td>
                  <td style={{ fontSize: 12.5 }}>
                    {item.paymentStatus === 'paid' && item.paidAt ? (
                      <span className="pill pill-delivered">{formatDateTime(item.paidAt)}</span>
                    ) : (
                      <span className="pill pill-picked">Pending</span>
                    )}
                  </td>
                  <td style={{ textTransform: 'uppercase', fontSize: 12, fontWeight: 600 }}>{item.paymentMode}</td>
                  <td style={{ fontWeight: 700 }}>₹{item.revenue.toLocaleString('en-IN')}</td>
                  <td style={{ color: 'var(--text-secondary)' }}>₹{item.cost.toLocaleString('en-IN')}</td>
                  <td style={{ fontWeight: 700, color: item.profit >= 0 ? 'var(--accent-mint)' : 'var(--accent-rose)' }}>
                    {item.profit >= 0 ? '+' : ''}₹{item.profit.toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Channel split (Home vs Commercial B2B) and payment mode breakdown */}
      <div className="forecast-two-col" style={{ marginBottom: 18 }}>
        <div className="glass-panel" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15.5, marginBottom: 14 }}>
            <Building2 size={16} color="var(--accent-indigo)" />
            Channel Mix (Home vs Commercial B2B)
          </div>
          {!data || data.channelSplit.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No channel data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {data.channelSplit.map((ch) => (
                <div key={ch.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginBottom: 5 }}>
                    <span style={{ fontWeight: 600 }}>{ch.label}</span>
                    <span>
                      <strong>₹{ch.revenue.toLocaleString('en-IN')}</strong>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>({ch.sharePct}% · {ch.cans} cans)</span>
                    </span>
                  </div>
                  <div style={{ height: 7, borderRadius: 999, background: 'rgba(128, 128, 140, 0.16)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(4, ch.sharePct)}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: ch.label.includes('Commercial') ? 'var(--accent-indigo)' : 'var(--accent-blue)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15.5, marginBottom: 14 }}>
            <CreditCard size={16} color="var(--accent-mint)" />
            Payment Mode Mix
          </div>
          {!data || data.paymentBreakdown.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No payment data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {data.paymentBreakdown.map((pm) => (
                <div key={pm.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginBottom: 5 }}>
                    <span style={{ fontWeight: 600 }}>{pm.label}</span>
                    <span>
                      <strong>₹{pm.revenue.toLocaleString('en-IN')}</strong>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>({pm.sharePct}% · {pm.orders} orders)</span>
                    </span>
                  </div>
                  <div style={{ height: 7, borderRadius: 999, background: 'rgba(128, 128, 140, 0.16)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(4, pm.sharePct)}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: pm.label === 'UPI' ? 'var(--accent-mint)' : pm.label === 'WALLET' ? 'var(--accent-blue)' : 'var(--accent-amber)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* SKU / Product Performance & Top Delivery Zones */}
      <div className="forecast-two-col">
        <div className="glass-panel table-wrap" style={{ padding: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15.5, marginBottom: 10 }}>
            <Package size={16} color="var(--accent-blue)" />
            Product / SKU Sales Mix
          </div>
          {!data || data.skuBreakdown.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13, padding: 14 }}>No product sales yet.</div>
          ) : (
            <div className="responsive-table-scroll">
              <table className="glass-table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>SKU / Pack</th>
                    <th>Orders</th>
                    <th>Cans Sold</th>
                    <th>Revenue</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {data.skuBreakdown.map((sku) => (
                    <tr key={sku.label}>
                      <td style={{ fontWeight: 700 }}>{sku.label}</td>
                      <td>{sku.orders}</td>
                      <td><span className="pill pill-home">{sku.cans} units</span></td>
                      <td style={{ fontWeight: 700 }}>₹{sku.revenue.toLocaleString('en-IN')}</td>
                      <td><span className="pill pill-delivered">{sku.sharePct}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="glass-panel table-wrap" style={{ padding: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15.5, marginBottom: 10 }}>
            <MapPin size={16} color="var(--accent-rose)" />
            Top Delivery Zones by Revenue
          </div>
          {!data || data.topZones.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13, padding: 14 }}>No zone data yet.</div>
          ) : (
            <div className="responsive-table-scroll">
              <table className="glass-table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>Zone / Area</th>
                    <th>Pincode</th>
                    <th>Orders</th>
                    <th>Cans</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topZones.map((z) => (
                    <tr key={z.areaName}>
                      <td style={{ fontWeight: 700 }}>{z.areaName}</td>
                      <td style={{ color: 'var(--text-muted)' }}>{z.pincode}</td>
                      <td>{z.orders}</td>
                      <td><span className="pill pill-in_transit">{z.cans}</span></td>
                      <td style={{ fontWeight: 700 }}>₹{z.revenue.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <DailyExpensesPanel onNotify={onNotify} />
    </div>
  );
}
