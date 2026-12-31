import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, Pencil, Plus, Power, Trash2, Truck, UserPlus, X } from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { useScrollLock } from '../hooks/useScrollLock';

interface ManagedAgent {
  id: number;
  name: string;
  phone: string;
  areas: string[];
  pincodes: string[];
  vehicle_info: string;
  vehicle_gps_device_id?: string | null;
  current_lat?: number | null;
  current_lng?: number | null;
  location_source?: string | null;
  location_updated_at?: string | null;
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

  const [editing, setEditing] = useState<ManagedAgent | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVehicle, setEditVehicle] = useState('');
  const [editAreas, setEditAreas] = useState('');
  const [editPins, setEditPins] = useState('');
  const [editGpsDevice, setEditGpsDevice] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  useScrollLock(editing !== null);

  const openEdit = (p: ManagedAgent) => {
    setEditing(p);
    setEditName(p.name);
    setEditPhone(p.phone.replace(/\D/g, '').slice(-10));
    setEditVehicle(p.vehicle_info);
    setEditAreas(p.areas.join(', '));
    setEditPins(p.pincodes.join(', '));
    setEditGpsDevice(p.vehicle_gps_device_id || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const digits = editPhone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      onNotify('Enter a valid 10-digit mobile number.');
      return;
    }
    setEditBusy(true);
    try {
      await api.updateAgent(editing.id, {
        name: editName.trim(),
        phone: `+91${digits}`,
        vehicleInfo: editVehicle.trim() || 'Delivery Van',
        vehicleGpsDeviceId: editGpsDevice.trim() || undefined,
        areas: editAreas.split(',').map((s) => s.trim()).filter(Boolean),
        pincodes: editPins.split(',').map((s) => s.trim()).filter((s) => /^\d{6}$/.test(s)),
      });
      onNotify(`Updated partner "${editName.trim()}"`);
      setEditing(null);
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setEditBusy(false);
    }
  };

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
    <div id="manage-partners-panel" className="glass-panel" style={{ padding: 18, marginBottom: 18 }}>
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
              Add partners with their password for Delivery Portal sign-in.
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
            <label className="field-label">Initial Password (opt.)</label>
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

      {/* Desktop Table */}
      <div className="desktop-table-only responsive-table-scroll">
        <table className="glass-table" style={{ minWidth: 640 }}>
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
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{p.phone}</div>
                </td>
                <td>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{p.vehicle_info}</div>
                  {p.vehicle_gps_device_id && (
                    <div style={{ fontSize: 11, color: '#0284c7', fontWeight: 600, marginTop: 2 }}>
                      GPS ID: {p.vehicle_gps_device_id}
                    </div>
                  )}
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    {p.areas.length > 0 ? p.areas.join(', ') : 'All areas'}
                    {p.pincodes.length > 0 ? ` (${p.pincodes.join(', ')})` : ''}
                  </div>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
                    {p.has_password ? 'Password Set' : 'No Password'}
                  </span>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>{p.pending_active}</strong> pending · {p.total_delivered} done
                  </span>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: p.active ? 'var(--accent-mint)' : 'var(--text-muted)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: p.active ? 'var(--accent-mint)' : 'var(--text-muted)',
                      }}
                    />
                    {p.active ? 'Active' : 'Paused'}
                  </span>
                </td>
                <td>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-soft-blue btn-sm"
                      title="Edit partner"
                      onClick={() => openEdit(p)}
                    >
                      <Pencil size={13} />
                      Edit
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile & Tablet Clean Stacked List */}
      <div className="mobile-cards-only">
        <div className="mobile-card-list" style={{ padding: 0 }}>
          {partners.map((p) => (
            <div key={p.id} className="mobile-order-card" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15.5 }}>{p.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{p.phone}</div>
                </div>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: p.active ? 'var(--accent-mint)' : 'var(--text-muted)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 999,
                      background: p.active ? 'var(--accent-mint)' : 'var(--text-muted)',
                    }}
                  />
                  {p.active ? 'Active' : 'Paused'}
                </span>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' }}>
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{p.vehicle_info}</span>
                <span>·</span>
                <span>{p.has_password ? 'Password Set' : 'No Password'}</span>
                <span>·</span>
                <span>
                  <strong style={{ color: 'var(--text-primary)' }}>{p.pending_active}</strong> pending · {p.total_delivered} done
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, paddingTop: 2 }}>
                <button type="button" className="btn btn-soft-blue btn-sm" onClick={() => openEdit(p)}>
                  <Pencil size={13} />
                  Edit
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
            </div>
          ))}
        </div>
      </div>

      {editing &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setEditing(null)}>
            <div className="glass-panel-strong modal-content" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <h3 style={{ fontSize: 18, fontWeight: 700 }}>Edit Delivery Partner</h3>
                <button type="button" className="btn btn-glass btn-sm" onClick={() => setEditing(null)}>
                  <X size={15} />
                </button>
              </div>
              <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="field-group">
                  <label className="field-label">Full Name</label>
                  <input className="glass-input" required value={editName} onChange={(e) => setEditName(e.target.value)} />
                </div>
                <div className="modal-two-col">
                  <div className="field-group">
                    <label className="field-label">Mobile Number (10 digits)</label>
                    <input
                      className="glass-input"
                      required
                      maxLength={10}
                      inputMode="numeric"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Vehicle</label>
                    <input className="glass-input" value={editVehicle} onChange={(e) => setEditVehicle(e.target.value)} />
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Areas (comma-separated)</label>
                  <input className="glass-input" value={editAreas} onChange={(e) => setEditAreas(e.target.value)} placeholder="Indiranagar, Koramangala" />
                </div>
                <div className="field-group">
                  <label className="field-label">Pincodes (comma-separated)</label>
                  <input className="glass-input" value={editPins} onChange={(e) => setEditPins(e.target.value)} placeholder="560038, 560034" />
                </div>
                <div className="field-group">
                  <label className="field-label">Vehicle GPS Device ID / IMEI (optional)</label>
                  <input
                    className="glass-input"
                    value={editGpsDevice}
                    onChange={(e) => setEditGpsDevice(e.target.value)}
                    placeholder="e.g. GPS-VAN-01 or IMEI"
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                  <button type="button" className="btn btn-glass btn-sm" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={editBusy}>
                    {editBusy ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
