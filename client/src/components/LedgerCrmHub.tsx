import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CalendarSync,
  CheckCircle2,
  Coins,
  MapPin,
  PackageCheck,
  Play,
  Plus,
  Send,
  Star,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { CustomerAddressRecord, CustomerRecord, LeadRecord, PaymentTransaction, SubscriptionRecord } from '../types';
import { SlidingPillTabs } from './SlidingPillTabs';
import { ServiceZonesPanel } from './ServiceZonesPanel';
import { useScrollLock } from '../hooks/useScrollLock';

type LedgerSubTab = 'cans' | 'finance' | 'subscriptions' | 'leads' | 'zones';

interface LedgerCrmHubProps {
  initialSubTab?: string;
  onNotify: (msg: string) => void;
}

export function LedgerCrmHub({ initialSubTab, onNotify }: LedgerCrmHubProps) {
  const [subTab, setSubTab] = useState<LedgerSubTab>(
    initialSubTab && ['cans', 'finance', 'subscriptions', 'leads', 'zones'].includes(initialSubTab)
      ? (initialSubTab as LedgerSubTab)
      : 'cans'
  );

  useEffect(() => {
    if (initialSubTab && ['cans', 'finance', 'subscriptions', 'leads', 'zones'].includes(initialSubTab)) {
      setSubTab(initialSubTab as LedgerSubTab);
    }
  }, [initialSubTab]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [custSummary, setCustSummary] = useState({
    totalCustomers: 0,
    totalCansOut: 0,
    totalDeposits: 0,
    totalWalletFloat: 0,
    totalCreditDue: 0,
    highCanAlerts: 0,
  });
  const [subs, setSubs] = useState<SubscriptionRecord[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [finance, setFinance] = useState<{
    summary: {
      upiCollected: number;
      cashCollected: number;
      walletCollected: number;
      walletTopups: number;
      pendingReceivables: number;
      grossOrderValue: number;
    };
    transactions: PaymentTransaction[];
  } | null>(null);

  const [newLead, setNewLead] = useState({ name: '', phone: '', area_name: 'Indiranagar', pincode: '560038', notes: '' });
  const [addressModalCustomer, setAddressModalCustomer] = useState<CustomerRecord | null>(null);
  const [customerAddresses, setCustomerAddresses] = useState<CustomerAddressRecord[]>([]);
  const [addressBusy, setAddressBusy] = useState(false);
  const [newAddress, setNewAddress] = useState({
    label: 'Office',
    address: '',
    area_name: '',
    pincode: '',
    landmark: '',
    is_default: false,
  });
  useScrollLock(addressModalCustomer !== null);

  const loadAll = useCallback(async () => {
    try {
      const [cRes, sRes, lRes, fRes] = await Promise.all([
        api.getCustomers(),
        api.getSubscriptions(),
        api.getLeads(),
        api.getReconciliation(),
      ]);
      setCustomers(cRes.data);
      setCustSummary(cRes.summary);
      setSubs(sRes.data);
      setLeads(lRes.data);
      setFinance(fRes);
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleTopup = async (c: CustomerRecord) => {
    await api.topupWallet(c.id, 500);
    onNotify(`Added ₹500 to ${c.name}'s prepaid wallet`);
    await loadAll();
  };

  const handleReturnCan = async (c: CustomerRecord) => {
    if (c.cans_held <= 0) return;
    await api.recordCanReturn(c.id, 1);
    onNotify(`Recorded 1 empty can returned by ${c.name}`);
    await loadAll();
  };

  const openAddressModal = async (c: CustomerRecord) => {
    setAddressModalCustomer(c);
    setAddressBusy(true);
    setNewAddress({
      label: 'Office',
      address: '',
      area_name: c.area_name || '',
      pincode: c.pincode || '',
      landmark: '',
      is_default: false,
    });
    try {
      const res = await api.getCustomerAddresses(c.id);
      setCustomerAddresses(res.data);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setAddressBusy(false);
    }
  };

  const handleAddCustomerAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressModalCustomer) return;
    setAddressBusy(true);
    try {
      await api.addCustomerAddress(addressModalCustomer.id, newAddress);
      const res = await api.getCustomerAddresses(addressModalCustomer.id);
      setCustomerAddresses(res.data);
      setNewAddress((prev) => ({ ...prev, label: 'Other', address: '', landmark: '', is_default: false }));
      onNotify(`Saved new address for ${addressModalCustomer.name}`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setAddressBusy(false);
    }
  };

  const handleSetDefaultAddress = async (addressId: number) => {
    if (!addressModalCustomer) return;
    setAddressBusy(true);
    try {
      await api.setDefaultCustomerAddress(addressModalCustomer.id, addressId);
      const res = await api.getCustomerAddresses(addressModalCustomer.id);
      setCustomerAddresses(res.data);
      onNotify(`Updated default delivery address for ${addressModalCustomer.name}`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setAddressBusy(false);
    }
  };

  const handleDeleteCustomerAddress = async (addressId: number) => {
    if (!addressModalCustomer) return;
    setAddressBusy(true);
    try {
      await api.deleteCustomerAddress(addressModalCustomer.id, addressId);
      const res = await api.getCustomerAddresses(addressModalCustomer.id);
      setCustomerAddresses(res.data);
      onNotify(`Removed saved address for ${addressModalCustomer.name}`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setAddressBusy(false);
    }
  };

  const handleToggleSub = async (sub: SubscriptionRecord) => {
    await api.toggleSubscription(sub.id);
    onNotify(`${sub.customer_name}'s subscription ${sub.active ? 'paused' : 'resumed'}`);
    await loadAll();
  };

  const handleRunDueSubs = async () => {
    const res = await api.runDueSubscriptions();
    onNotify(`Generated ${res.createdOrders} scheduled subscription order(s)!`);
    await loadAll();
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newLead.phone.length !== 10) {
      onNotify('Please enter a valid 10-digit mobile number.');
      return;
    }
    await api.createLead({ ...newLead, phone: `+91${newLead.phone}` });
    onNotify(`Field lead "${newLead.name}" captured with GPS coordinates!`);
    setNewLead({ name: '', phone: '', area_name: 'Indiranagar', pincode: '560038', notes: '' });
    await loadAll();
  };

  const handleInviteLead = async (l: LeadRecord) => {
    await api.inviteLead(l.id);
    onNotify(`WhatsApp onboarding invite sent to ${l.name} (${l.phone})`);
    await loadAll();
  };

  const handleConvertLead = async (l: LeadRecord) => {
    await api.convertLead(l.id);
    onNotify(`${l.name} converted to active customer!`);
    await loadAll();
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Can Ledger, Finance & CRM</h1>
          <p className="hero-subtitle">
            Track circulating water cans, deposits, prepaid wallets, daily UPI/Cash reconciliation, subscriptions, and field leads.
          </p>
        </div>

        <SlidingPillTabs<LedgerSubTab>
          ariaLabel="Ledger and CRM views"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: 'cans', label: 'Can & Deposit Ledger', icon: <PackageCheck size={14} /> },
            { id: 'finance', label: 'Reconciliation', icon: <Coins size={14} /> },
            { id: 'subscriptions', label: 'Subscriptions', icon: <CalendarSync size={14} /> },
            { id: 'leads', label: 'Field Leads', icon: <Users size={14} /> },
            { id: 'zones', label: 'Service Zones', icon: <MapPin size={14} /> },
          ]}
        />
      </div>

      {/* TAB 5: SERVICE ZONES */}
      {subTab === 'zones' && <ServiceZonesPanel onNotify={onNotify} />}

      {/* TAB 1: CAN & DEPOSIT LEDGER */}
      {subTab === 'cans' && (
        <>
          <div className="kpi-grid">
            <div className="glass-card kpi-card">
              <span className="kpi-label">Total Cans Held Out</span>
              <span className="kpi-value">{custSummary.totalCansOut}</span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">Deposits Held</span>
              <span className="kpi-value">₹{Number(custSummary.totalDeposits).toLocaleString('en-IN')}</span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">Prepaid Wallet Float</span>
              <span className="kpi-value" style={{ color: '#0071e3' }}>
                ₹{Number(custSummary.totalWalletFloat).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">High Can Alerts (5+)</span>
              <span className="kpi-value" style={{ color: custSummary.highCanAlerts > 0 ? '#e11d48' : undefined }}>
                {custSummary.highCanAlerts}
              </span>
            </div>
          </div>

          <div className="glass-panel table-wrap">
            <div className="desktop-table-only">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Area</th>
                    <th>Delivered / Returned</th>
                    <th>Cans Held</th>
                    <th>Deposit</th>
                    <th>Wallet / Credit</th>
                    <th>Quick Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.whatsapp_number}</div>
                      </td>
                      <td>
                        {c.area_name} ({c.pincode})
                      </td>
                      <td>
                        {c.cans_delivered_total} out · {c.cans_returned_total} back
                      </td>
                      <td>
                        <span
                          className="pill"
                          style={{
                            background: c.cans_held >= 5 ? 'var(--accent-rose-soft)' : 'var(--accent-sky-soft)',
                            color: c.cans_held >= 5 ? 'var(--accent-rose)' : '#0071e3',
                          }}
                        >
                          {c.cans_held >= 5 && <AlertTriangle size={12} />}
                          {c.cans_held} held
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>₹{c.deposit_amount}</td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#15803d' }}>Wallet: ₹{c.wallet_balance}</div>
                        {c.credit_due > 0 && (
                          <div style={{ fontSize: 12, color: '#e11d48', fontWeight: 600 }}>Due: ₹{c.credit_due}</div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-glass btn-sm" onClick={() => handleReturnCan(c)} disabled={c.cans_held <= 0}>
                            -1 Empty Back
                          </button>
                          <button type="button" className="btn btn-soft-blue btn-sm" onClick={() => handleTopup(c)}>
                            <Wallet size={13} />
                            +₹500
                          </button>
                          <button type="button" className="btn btn-glass btn-sm" onClick={() => void openAddressModal(c)}>
                            <MapPin size={13} />
                            Addresses
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-only">
              <div className="mobile-card-list">
                {customers.map((c) => (
                  <div key={c.id} className="mobile-order-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0, flex: '1 1 150px' }}>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>{c.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.whatsapp_number}</div>
                      </div>
                      <span
                        className="pill"
                        style={{
                          background: c.cans_held >= 5 ? 'var(--accent-rose-soft)' : 'var(--accent-sky-soft)',
                          color: c.cans_held >= 5 ? 'var(--accent-rose)' : '#0071e3',
                        }}
                      >
                        {c.cans_held >= 5 && <AlertTriangle size={12} />}
                        {c.cans_held} held
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      {c.area_name} ({c.pincode}) · {c.cans_delivered_total} out · {c.cans_returned_total} back
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600, flexWrap: 'wrap', gap: 6 }}>
                      <span>Deposit: ₹{c.deposit_amount}</span>
                      <span style={{ color: '#15803d' }}>Wallet: ₹{c.wallet_balance}</span>
                      {c.credit_due > 0 && <span style={{ color: '#e11d48' }}>Due: ₹{c.credit_due}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-glass btn-sm" style={{ flex: '1 1 120px' }} onClick={() => handleReturnCan(c)} disabled={c.cans_held <= 0}>
                        -1 Empty Back
                      </button>
                      <button type="button" className="btn btn-soft-blue btn-sm" style={{ flex: '1 1 100px' }} onClick={() => handleTopup(c)}>
                        <Wallet size={13} />
                        +₹500
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" style={{ flex: '1 1 110px' }} onClick={() => void openAddressModal(c)}>
                        <MapPin size={13} />
                        Addresses
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: DAILY RECONCILIATION */}
      {subTab === 'finance' && finance && (
        <>
          <div className="kpi-grid">
            <div className="glass-card kpi-card">
              <span className="kpi-label">UPI Collected</span>
              <span className="kpi-value" style={{ color: '#0071e3' }}>
                ₹{Number(finance.summary.upiCollected).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">Cash (COD) Collected</span>
              <span className="kpi-value" style={{ color: '#15803d' }}>
                ₹{Number(finance.summary.cashCollected).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">Wallet Settled</span>
              <span className="kpi-value" style={{ color: '#5856d6' }}>
                ₹{Number(finance.summary.walletCollected).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="glass-card kpi-card">
              <span className="kpi-label">Pending Receivables</span>
              <span className="kpi-value" style={{ color: '#d97706' }}>
                ₹{Number(finance.summary.pendingReceivables).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="glass-panel table-wrap">
            <div className="desktop-table-only">
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Date & Time</th>
                    <th>Customer</th>
                    <th>Order / Type</th>
                    <th>Mode</th>
                    <th>Collected By</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {finance.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td style={{ fontSize: 12.5 }}>{new Date(tx.created_at).toLocaleString()}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{tx.customer_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{tx.whatsapp_number}</div>
                      </td>
                      <td>{tx.order_code || tx.tx_type.replace('_', ' ')}</td>
                      <td>
                        <span className="pill pill-order_made">{tx.payment_mode.toUpperCase()}</span>
                      </td>
                      <td>{tx.agent_name || 'Online / Auto'}</td>
                      <td style={{ fontWeight: 700, color: '#15803d' }}>₹{tx.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-only">
              <div className="mobile-card-list">
                {finance.transactions.map((tx) => (
                  <div key={tx.id} className="mobile-order-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 14.5, minWidth: 0 }}>{tx.customer_name}</span>
                      <span style={{ fontWeight: 700, fontSize: 15, color: '#15803d' }}>₹{tx.amount}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      <span>{tx.order_code || tx.tx_type.replace('_', ' ')}</span>
                      <span className="pill pill-order_made" style={{ fontSize: 11 }}>{tx.payment_mode.toUpperCase()}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {new Date(tx.created_at).toLocaleString()} · {tx.agent_name || 'Online / Auto'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 3: RECURRING SUBSCRIPTIONS */}
      {subTab === 'subscriptions' && (
        <div>
          <div
            className="glass-panel"
            style={{ padding: '14px 20px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Active Water Subscriptions</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Auto-scheduled daily, alternate-day, and weekly deliveries (also bookable inside WhatsApp).
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleRunDueSubs}>
              <Play size={14} />
              Generate Due Orders Now
            </button>
          </div>

          <div className="delivery-grid">
            {subs.map((s) => (
              <div key={s.id} className="glass-panel" style={{ padding: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: 15.5, minWidth: 0 }}>{s.customer_name}</span>
                  <span className={`pill ${s.active ? 'pill-delivered' : 'pill-cancelled'}`}>
                    {s.active ? 'Active' : 'Paused'}
                  </span>
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: '#0071e3' }}>
                  {s.can_count} × {s.can_size} · {s.frequency.toUpperCase()}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                  {s.address}, {s.area_name} ({s.pincode})
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Next Delivery: <strong>{s.next_delivery_date}</strong> · {s.preferred_time} · {s.payment_mode.toUpperCase()}
                </div>
                <div style={{ marginTop: 14 }}>
                  <button type="button" className="btn btn-glass btn-sm" onClick={() => handleToggleSub(s)}>
                    {s.active ? 'Pause Subscription' : 'Resume Subscription'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: FIELD LEADS CRM */}
      {subTab === 'leads' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form
            onSubmit={handleAddLead}
            className="glass-panel"
            style={{ padding: 18, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}
          >
            <input
              className="glass-input"
              style={{ flex: '1 1 160px', minWidth: 0, width: '100%' }}
              required
              placeholder="Shop / Customer Name"
              value={newLead.name}
              onChange={(e) => setNewLead({ ...newLead, name: e.target.value })}
            />
            <div className="phone-input-wrap" style={{ flex: '1 1 160px', minWidth: 0, width: '100%' }}>
              <span className="phone-prefix">+91</span>
              <input
                className="glass-input phone-input"
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                required
                placeholder="10-digit mobile"
                title="Enter a valid 10-digit mobile number"
                value={newLead.phone}
                onChange={(e) => {
                  let d = e.target.value.replace(/\D/g, '');
                  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
                  setNewLead({ ...newLead, phone: d.slice(0, 10) });
                }}
              />
            </div>
            <input
              className="glass-input"
              style={{ flex: '1 1 130px', minWidth: 0, width: '100%' }}
              required
              placeholder="Area Name"
              value={newLead.area_name}
              onChange={(e) => setNewLead({ ...newLead, area_name: e.target.value })}
            />
            <input
              className="glass-input"
              style={{ flex: '1 1 180px', minWidth: 0, width: '100%' }}
              placeholder="Notes (e.g. needs 10 cans/day)"
              value={newLead.notes}
              onChange={(e) => setNewLead({ ...newLead, notes: e.target.value })}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={14} />
              Capture Field Lead
            </button>
          </form>

          <div className="delivery-grid">
            {leads.map((l) => (
              <div key={l.id} className="glass-panel" style={{ padding: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 15.5, minWidth: 0 }}>{l.name}</span>
                  <span
                    className={`pill ${
                      l.status === 'converted' ? 'pill-delivered' : l.status === 'invited' ? 'pill-in_transit' : 'pill-picked'
                    }`}
                  >
                    {l.status}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {l.phone} · {l.area_name} {l.pincode && `(${l.pincode})`}
                </div>
                {l.notes && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 6 }}>{l.notes}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                  {l.status !== 'converted' && (
                    <>
                      <button type="button" className="btn btn-soft-blue btn-sm" onClick={() => handleInviteLead(l)}>
                        <Send size={13} />
                        WhatsApp Invite
                      </button>
                      <button type="button" className="btn btn-mint btn-sm" onClick={() => handleConvertLead(l)}>
                        <UserPlus size={13} />
                        Convert
                      </button>
                    </>
                  )}
                  {l.status === 'converted' && (
                    <span style={{ fontSize: 12.5, color: '#15803d', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <CheckCircle2 size={14} />
                      Active Customer
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {addressModalCustomer &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setAddressModalCustomer(null)}>
            <div
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 560 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <MapPin size={18} color="var(--accent-blue)" />
                  <div>
                    <h3 style={{ fontSize: 17, fontWeight: 700 }}>{addressModalCustomer.name} — Saved Addresses</h3>
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {addressModalCustomer.whatsapp_number} · Switch default or add multiple delivery locations
                    </p>
                  </div>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setAddressModalCustomer(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>

              <div className="modal-sheet-body">
                {customerAddresses.length === 0 ? (
                  <div className="glass-card" style={{ padding: 14, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                    {addressBusy ? 'Loading saved addresses...' : 'No saved addresses yet. Add one below.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {customerAddresses.map((addr) => (
                      <div key={addr.id} className="glass-card" style={{ padding: '12px 14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>{addr.label}</span>
                            {addr.is_default && (
                              <span className="pill pill-delivered">
                                <Star size={11} />
                                Default
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {!addr.is_default && (
                              <button
                                type="button"
                                className="btn btn-soft-blue btn-sm"
                                disabled={addressBusy}
                                onClick={() => void handleSetDefaultAddress(addr.id)}
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ color: 'var(--accent-rose)' }}
                              disabled={addressBusy}
                              onClick={() => void handleDeleteCustomerAddress(addr.id)}
                              aria-label="Delete address"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <div style={{ fontSize: 13, marginTop: 6 }}>{addr.address}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          {addr.area_name} {addr.pincode ? `(${addr.pincode})` : ''}
                          {addr.landmark ? ` · ${addr.landmark}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddCustomerAddress} className="glass-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>Add New Address</div>
                  <div className="modal-pair-row">
                    <input
                      className="glass-input"
                      required
                      placeholder="Label (Home, Office, Shop)"
                      value={newAddress.label}
                      onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                    />
                    <input
                      className="glass-input"
                      required
                      placeholder="Pincode"
                      value={newAddress.pincode}
                      onChange={(e) => setNewAddress({ ...newAddress, pincode: e.target.value })}
                    />
                  </div>
                  <input
                    className="glass-input"
                    required
                    placeholder="Door No, Building, Street Address"
                    value={newAddress.address}
                    onChange={(e) => setNewAddress({ ...newAddress, address: e.target.value })}
                  />
                  <div className="modal-pair-row">
                    <input
                      className="glass-input"
                      required
                      placeholder="Area Name"
                      value={newAddress.area_name}
                      onChange={(e) => setNewAddress({ ...newAddress, area_name: e.target.value })}
                    />
                    <input
                      className="glass-input"
                      placeholder="Landmark (optional)"
                      value={newAddress.landmark}
                      onChange={(e) => setNewAddress({ ...newAddress, landmark: e.target.value })}
                    />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newAddress.is_default}
                      onChange={(e) => setNewAddress({ ...newAddress, is_default: e.target.checked })}
                    />
                    Set as default delivery address
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={addressBusy}>
                    <Plus size={14} />
                    Save Address
                  </button>
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
