import { useCallback, useEffect, useState } from 'react';
import { KeyRound, MapPin, Plus, Power, Trash2, Truck, UserPlus, X } from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';

interface ManagedAgent {
  id: number;
  name: string;
  phone: string;
  areas: string[];
  pincodes: string[];
  vehicle_info: string;
  active: number;
  has_password: boolean;
  pending_active: number;
  total_delivered: number;
}

export function ManagePartnersPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [partners, setPartners] = useState<ManagedAgent[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleInfo, setVehicleInfo] = useState('Mini Van');
  const [areas, setAreas] = useState('');
  const [pincodes, setPincodes] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [resetId, setResetId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.getManageAgents();
      setPartners(res.data);
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvent<{ scope?: string }>('DataUpdated', (payload) => {
    if (!payload?.scope || payload.scope === 'agents') void load();
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      onNotify('Enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    try {
      await api.createAgent({
        name: name.trim(),
        phone: `+91${digits}`,
        vehicleInfo: vehicleInfo.trim() || 'Delivery Van',
        areas: areas.split(',').map((s) => s.trim()).filter(Boolean),
        pincodes: pincodes.split(',').map((s) => s.trim()).filter(Boolean),
        password: password.trim() || undefined,
      });
      setName('');
      setPhone('');
      setVehicleInfo('Mini Van');
      setAreas('');
      setPincodes('');
      setPassword('');
      setShowAddForm(false);
      onNotify('Delivery partner added.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSetPassword = async (id: number) => {
    if (newPassword.trim().length < 6) {
      onNotify('Password must be at least 6 characters.');
      return;
    }
    try {
      await api.setAgentPassword(id, newPassword.trim());
      setResetId(null);
      setNewPassword('');
      onNotify('Partner password updated.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleToggle = async (id: number) => {
    try {
      await api.toggleAgentActive(id);
      onNotify('Partner status updated.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDelete = async (p: ManagedAgent) => {
    try {
      await api.deleteAgent(p.id);
      onNotify(`Removed partner ${p.name}.`);
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  return (
    <div className="glass-panel" style={{ padding: 18, marginBottom: 18 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          marginBottom: showAddForm ? 14 : 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: '1 1 auto' }}>
          <Truck size={18} color="var(--accent-blue)" style={{ flexShrink: 0, marginTop: 3 }} />
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: 16.5, fontWeight: 700, lineHeight: 1.25 }}>Delivery Partners ({partners.length})</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Add partners with optional password login (WhatsApp OTP always works too).
            </p>
          </div>
        </div>

        <button
          type="button"
          className={`btn btn-sm ${showAddForm ? 'btn-glass' : 'btn-primary'}`}
          style={{ flexShrink: 0 }}
          onClick={() => setShowAddForm((v) => !v)}
        >
          {showAddForm ? <X size={14} /> : <UserPlus size={14} />}
          {showAddForm ? 'Close' : 'Add Partner'}
        </button>
      </div>

      {showAddForm && (
        <form onSubmit={handleAdd} className="glass-card responsive-form-bar" style={{ marginBottom: 14 }}>
          <div className="field-group" style={{ flex: '1 1 160px' }}>
            <label className="field-label">Full Name</label>
            <input className="glass-input" required placeholder="e.g. Suresh Kumar" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field-group" style={{ flex: '1 1 150px' }}>
            <label className="field-label">Mobile (+91)</label>
            <input
              className="glass-input"
              required
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit number"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
            />
          </div>
          <div className="field-group" style={{ flex: '1 1 140px' }}>
            <label className="field-label">Vehicle</label>
            <input className="glass-input" placeholder="Mini Van / Auto" value={vehicleInfo} onChange={(e) => setVehicleInfo(e.target.value)} />
          </div>
          <div className="field-group" style={{ flex: '1 1 160px' }}>
            <label className="field-label">Areas (comma separated)</label>
            <input className="glass-input" placeholder="Area 1, Area 2" value={areas} onChange={(e) => setAreas(e.target.value)} />
          </div>
          <div className="field-group" style={{ flex: '1 1 140px' }}>
            <label className="field-label">Pincodes (comma sep.)</label>
            <input className="glass-input" placeholder="560038, 560034" value={pincodes} onChange={(e) => setPincodes(e.target.value)} />
          </div>
          <div className="field-group" style={{ flex: '1 1 150px' }}>
            <label className="field-label">Password (optional)</label>
            <input
              className="glass-input"
              type="password"
              minLength={6}
              placeholder="Min 6 chars"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary responsive-form-submit" disabled={busy}>
            <Plus size={14} />
            {busy ? 'Adding...' : 'Save Partner'}
          </button>
        </form>
      )}

      {/* Desktop & Wide Tablet Table */}
      <div className="desktop-table-only responsive-table-scroll">
        <table className="glass-table" style={{ minWidth: 680 }}>
          <thead>
            <tr>
              <th>Partner</th>
              <th>Vehicle & Zones</th>
              <th>Login</th>
              <th>Load</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {partners.map((p) => (
              <tr key={p.id}>
                <td>
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{p.phone}</div>
                </td>
                <td>
                  <div style={{ fontSize: 13 }}>{p.vehicle_info}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {p.areas.length > 0 ? p.areas.join(', ') : 'All areas'}
                    {p.pincodes.length > 0 ? ` (${p.pincodes.join(', ')})` : ''}
                  </div>
                </td>
                <td>
                  <span className={`pill ${p.has_password ? 'pill-delivered' : 'pill-home'}`} style={{ fontSize: 11 }}>
                    {p.has_password ? 'OTP + Password' : 'OTP Only'}
                  </span>
                </td>
                <td>
                  <span style={{ fontSize: 12.5 }}>
                    <strong>{p.pending_active}</strong> pending · {p.total_delivered} done
                  </span>
                </td>
                <td>
                  <span className={`pill ${p.active ? 'pill-delivered' : 'pill-cancelled'}`}>
                    {p.active ? 'Active' : 'Paused'}
                  </span>
                </td>
                <td>
                  {resetId === p.id ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="glass-input"
                        type="password"
                        placeholder="New password"
                        style={{ width: 130, padding: '6px 10px', fontSize: 12.5 }}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSetPassword(p.id)}>
                        Save
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" onClick={() => { setResetId(null); setNewPassword(''); }}>
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        title="Set or reset password"
                        onClick={() => {
                          setResetId(p.id);
                          setNewPassword('');
                        }}
                      >
                        <KeyRound size={13} />
                        {p.has_password ? 'Reset PW' : 'Set PW'}
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" onClick={() => handleToggle(p.id)}>
                        <Power size={13} />
                        {p.active ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        style={{ color: 'var(--accent-rose)', padding: '5px 9px' }}
                        title="Delete partner"
                        onClick={() => handleDelete(p)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile & Tablet Card List (Zero Horizontal Scrollbar) */}
      <div className="mobile-cards-only">
        <div className="mobile-card-list" style={{ padding: 0 }}>
          {partners.map((p) => (
            <div key={p.id} className="mobile-order-card" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15.5 }}>{p.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{p.phone}</div>
                </div>
                <span className={`pill ${p.active ? 'pill-delivered' : 'pill-cancelled'}`}>
                  {p.active ? 'Active' : 'Paused'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className={`pill ${p.has_password ? 'pill-delivered' : 'pill-home'}`} style={{ fontSize: 11 }}>
                  {p.has_password ? 'OTP + Password' : 'OTP Only'}
                </span>
                <span className="pill pill-in_transit" style={{ fontSize: 11 }}>
                  {p.vehicle_info}
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  <strong>{p.pending_active}</strong> pending · {p.total_delivered} done
                </span>
              </div>

              {(p.areas.length > 0 || p.pincodes.length > 0) && (
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  <MapPin size={13} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-blue)' }} />
                  <span>
                    {p.areas.length > 0 ? p.areas.join(', ') : 'All areas'}
                    {p.pincodes.length > 0 ? ` (${p.pincodes.join(', ')})` : ''}
                  </span>
                </div>
              )}

              {resetId === p.id ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 6, alignItems: 'center' }}>
                  <input
                    className="glass-input"
                    type="password"
                    placeholder="New password (min 6)"
                    style={{ width: '100%', padding: '9px 12px', fontSize: 13.5 }}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSetPassword(p.id)}>
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    onClick={() => {
                      setResetId(null);
                      setNewPassword('');
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, paddingTop: 2 }}>
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    onClick={() => {
                      setResetId(p.id);
                      setNewPassword('');
                    }}
                  >
                    <KeyRound size={13} />
                    {p.has_password ? 'Reset PW' : 'Set PW'}
                  </button>
                  <button type="button" className="btn btn-glass btn-sm" onClick={() => handleToggle(p.id)}>
                    <Power size={13} />
                    {p.active ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{ color: 'var(--accent-rose)', padding: '8px 12px' }}
                    title="Delete partner"
                    onClick={() => handleDelete(p)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
