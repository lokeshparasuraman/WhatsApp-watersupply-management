import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, TrendingUp } from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { AppleSelect } from './AppleSelect';

const EXPENSE_CATEGORIES = [
  { value: 'fuel', label: 'Fuel / Diesel' },
  { value: 'wages', label: 'Driver & Staff Wages' },
  { value: 'maintenance', label: 'Vehicle Maintenance' },
  { value: 'electricity', label: 'Electricity / Plant' },
  { value: 'rent', label: 'Depot Rent' },
  { value: 'packaging', label: 'Caps / Seals / Packaging' },
  { value: 'other', label: 'Other' },
];

export function DailyExpensesPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getExpenses>> | null>(null);
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('fuel');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getExpenses(month);
      setData(res);
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [month, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvent<{ scope?: string }>('DataUpdated', (payload) => {
    if (!payload?.scope || payload.scope === 'finance' || payload.scope === 'inventory') {
      void load();
    }
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!numeric || numeric <= 0) {
      onNotify('Enter a valid expense amount.');
      return;
    }
    setBusy(true);
    try {
      await api.createExpense({ expenseDate, category, amount: numeric, notes });
      setAmount('');
      setNotes('');
      onNotify('Expense added.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteExpense(id);
      onNotify('Expense deleted.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const s = data?.summary;

  return (
    <div className="glass-panel" style={{ padding: 20, marginTop: 22 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={18} color="var(--accent-blue)" />
            Operating Expenses & Net Profit
          </h2>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Net Profit = Sales Revenue − Supplier Purchases − Daily Expenses
          </p>
        </div>

        <input
          type="month"
          className="glass-input"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-label="Filter expenses by month"
        />
      </div>

      {s && (
        <div className="kpi-grid" style={{ marginBottom: 16 }}>
          <div className="glass-card kpi-card">
            <span className="kpi-label">Month Revenue</span>
            <span className="kpi-value" style={{ fontSize: 22 }}>₹{s.monthRevenue.toLocaleString('en-IN')}</span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">Supplier Spend</span>
            <span className="kpi-value" style={{ fontSize: 22 }}>₹{s.monthProcurement.toLocaleString('en-IN')}</span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">Operating Expenses</span>
            <span className="kpi-value" style={{ fontSize: 22, color: 'var(--accent-amber)' }}>
              ₹{s.totalExpenses.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="glass-card kpi-card">
            <span className="kpi-label">True Net Profit</span>
            <span
              className="kpi-value"
              style={{ fontSize: 22, color: s.netProfit >= 0 ? 'var(--accent-mint)' : 'var(--accent-rose)' }}
            >
              ₹{s.netProfit.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      )}

      <form onSubmit={handleAdd} className="responsive-form-bar glass-card" style={{ marginBottom: 16 }}>
        <div className="field-group" style={{ flex: '1 1 150px' }}>
          <label className="field-label">Date</label>
          <input type="date" className="glass-input" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required />
        </div>
        <div className="field-group" style={{ flex: '1 1 180px' }}>
          <label className="field-label">Category</label>
          <AppleSelect<string> value={category} onChange={setCategory} options={EXPENSE_CATEGORIES} ariaLabel="Expense category" />
        </div>
        <div className="field-group" style={{ flex: '1 1 130px' }}>
          <label className="field-label">Amount (₹)</label>
          <input
            type="number"
            min={1}
            step="0.01"
            className="glass-input"
            placeholder="500"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="field-group" style={{ flex: '2 1 200px' }}>
          <label className="field-label">Note (Optional)</label>
          <input className="glass-input" placeholder="e.g. Van diesel fill" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary responsive-form-submit" disabled={busy}>
          <Plus size={15} />
          Add Expense
        </button>
      </form>

      {data && data.items.length === 0 ? (
        <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13.5, padding: '18px 0' }}>
          No operating expenses recorded for {month}.
        </div>
      ) : (
        <div className="responsive-table-scroll">
          <table className="glass-table" style={{ minWidth: 520 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Note</th>
                <th>Amount</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((item) => (
                <tr key={item.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{item.expense_date}</td>
                  <td>
                    <span className="pill pill-home" style={{ textTransform: 'capitalize' }}>
                      {item.category}
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{item.notes || '—'}</td>
                  <td style={{ fontWeight: 700 }}>₹{item.amount.toLocaleString('en-IN')}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-glass btn-sm"
                      style={{ color: 'var(--accent-rose)', padding: '5px 9px' }}
                      onClick={() => handleDelete(item.id)}
                      title="Delete expense"
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
