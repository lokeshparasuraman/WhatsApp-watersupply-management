import { useCallback, useEffect, useState } from 'react';
import { MapPin, Plus, Power, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';

export function ServiceZonesPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [zones, setZones] = useState<Awaited<ReturnType<typeof api.getZones>>['data']>([]);
  const [areaName, setAreaName] = useState('');
  const [pincode, setPincode] = useState('');
  const [deliveryFee, setDeliveryFee] = useState('0');
  const [minOrderQty, setMinOrderQty] = useState('1');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getZones(false);
      setZones(res.data);
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvent<{ scope?: string }>('DataUpdated', (payload) => {
    if (!payload?.scope || payload.scope === 'zones') void load();
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaName.trim() || !pincode.trim()) return;
    setBusy(true);
    try {
      await api.createZone({
        areaName: areaName.trim(),
        pincode: pincode.trim(),
        deliveryFee: Math.max(0, Number(deliveryFee) || 0),
        minOrderQty: Math.max(1, Number(minOrderQty) || 1),
      });
      setAreaName('');
      setPincode('');
      setDeliveryFee('0');
      setMinOrderQty('1');
      onNotify('Service zone added and synced to storefront.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (id: number) => {
    try {
      await api.toggleZone(id);
      onNotify('Zone status updated.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteZone(id);
      onNotify('Zone removed.');
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  return (
    <div>
      <form onSubmit={handleAdd} className="glass-panel responsive-form-bar" style={{ marginBottom: 18 }}>
        <div className="field-group" style={{ flex: '2 1 180px' }}>
          <label className="field-label">Area Name</label>
          <input className="glass-input" placeholder="e.g. Bellandur" value={areaName} onChange={(e) => setAreaName(e.target.value)} required />
        </div>
        <div className="field-group" style={{ flex: '1 1 130px' }}>
          <label className="field-label">Pincode</label>
          <input className="glass-input" placeholder="560103" value={pincode} onChange={(e) => setPincode(e.target.value)} required />
        </div>
        <div className="field-group" style={{ flex: '1 1 120px' }}>
          <label className="field-label">Delivery Fee (₹)</label>
          <input type="number" min={0} className="glass-input" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} />
        </div>
        <div className="field-group" style={{ flex: '1 1 110px' }}>
          <label className="field-label">Min Qty</label>
          <input type="number" min={1} className="glass-input" value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary responsive-form-submit" disabled={busy}>
          <Plus size={15} />
          Add Zone
        </button>
      </form>

      <div className="glass-panel table-wrap">
        <div className="responsive-table-scroll">
          <table className="glass-table" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th>Area</th>
                <th>Pincode</th>
                <th>Delivery Fee</th>
                <th>Min Order</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => (
                <tr key={z.id}>
                  <td style={{ fontWeight: 700 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <MapPin size={14} color="var(--accent-blue)" />
                      {z.area_name}
                    </span>
                  </td>
                  <td>{z.pincode}</td>
                  <td>{z.delivery_fee > 0 ? `₹${z.delivery_fee}` : 'Free'}</td>
                  <td>{z.min_order_qty} jar{z.min_order_qty === 1 ? '' : 's'}</td>
                  <td>
                    <span className={`pill ${z.active ? 'pill-delivered' : 'pill-cancelled'}`}>
                      {z.active ? 'Active' : 'Paused'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-glass btn-sm" onClick={() => handleToggle(z.id)}>
                        <Power size={13} />
                        {z.active ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        style={{ color: 'var(--accent-rose)', padding: '5px 9px' }}
                        onClick={() => handleDelete(z.id)}
                        title="Delete zone"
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
      </div>
    </div>
  );
}
