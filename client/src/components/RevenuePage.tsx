import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { api } from '../api';
import { SlidingPillTabs } from './SlidingPillTabs';

interface RevenuePageProps {
  onNotify: (msg: string) => void;
}

export function RevenuePage({ onNotify }: RevenuePageProps) {
  const [period, setPeriod] = useState<'day' | 'month' | 'year'>('day');
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getRevenue>> | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRevenue = useCallback(async () => {
    setLoading(true);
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
    loadRevenue();
  }, [loadRevenue]);

  const formatBucket = (bucket: string) => {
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

  const maxRev = Math.max(1, ...(data?.series.map((s) => s.revenue) ?? [1]));

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Sales & Revenue</h1>
          <p className="hero-subtitle">
            Review water can sales and revenue per Day, Month, or Year (excluding cancelled orders).
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', maxWidth: '100%', minWidth: 0 }}>
          <SlidingPillTabs<'day' | 'month' | 'year'>
            ariaLabel="Revenue period"
            value={period}
            onChange={setPeriod}
            items={[
              { id: 'day', label: 'Per Day' },
              { id: 'month', label: 'Per Month' },
              { id: 'year', label: 'Per Year' },
            ]}
          />
          <button type="button" className="btn btn-glass btn-sm" onClick={loadRevenue}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading sales & revenue...
        </div>
      ) : data ? (
        <>
          <div className="kpi-grid">
            <div className="glass-card kpi-card">
              <span className="kpi-label">Today’s Revenue</span>
              <span className="kpi-value" style={{ color: '#0071e3' }}>
                ₹{data.summary.todayRevenue.toLocaleString('en-IN')}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {data.summary.todayOrders.toLocaleString('en-IN')} orders today
              </span>
            </div>

            <div className="glass-card kpi-card">
              <span className="kpi-label">This Month</span>
              <span className="kpi-value" style={{ color: '#15803d' }}>
                ₹{data.summary.monthRevenue.toLocaleString('en-IN')}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {data.summary.monthOrders.toLocaleString('en-IN')} orders this month
              </span>
            </div>

            <div className="glass-card kpi-card">
              <span className="kpi-label">This Year</span>
              <span className="kpi-value" style={{ color: '#5856d6' }}>
                ₹{data.summary.yearRevenue.toLocaleString('en-IN')}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {data.summary.yearOrders.toLocaleString('en-IN')} orders this year
              </span>
            </div>

            <div className="glass-card kpi-card">
              <span className="kpi-label">Paid vs Pending</span>
              <span className="kpi-value" style={{ fontSize: 20, color: '#15803d' }}>
                ₹{data.summary.paidRevenue.toLocaleString('en-IN')}
              </span>
              <span style={{ fontSize: 12, color: '#d97706', fontWeight: 600 }}>
                Pending: ₹{data.summary.pendingRevenue.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="glass-panel" style={{ padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16 }}>
                <TrendingUp size={18} color="#0071e3" />
                {period === 'day'
                  ? 'Daily Revenue Breakdown'
                  : period === 'month'
                    ? 'Monthly Revenue Breakdown'
                    : 'Yearly Revenue Breakdown'}
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{data.queryTimeMs} ms</span>
            </div>

            {data.series.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 0', fontSize: 14, color: 'var(--text-muted)' }}>
                No sales recorded yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {data.series.map((row) => {
                  const pct = Math.max(4, Math.round((row.revenue / maxRev) * 100));
                  return (
                    <div key={row.bucket} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>
                          {formatBucket(row.bucket)}
                        </span>
                        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          {row.orders.toLocaleString('en-IN')} orders · {row.cans.toLocaleString('en-IN')} cans ·{' '}
                          <strong style={{ color: 'var(--text-primary)' }}>₹{row.revenue.toLocaleString('en-IN')}</strong>
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          height: 10,
                          borderRadius: 999,
                          background: 'rgba(15, 35, 66, 0.07)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: 'linear-gradient(90deg, #0071e3 0%, #38bdf8 100%)',
                            transition: 'width 0.4s cubic-bezier(0.32, 0.72, 0, 1)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
