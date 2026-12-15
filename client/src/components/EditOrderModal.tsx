import { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { api } from '../api';
import type { Order } from '../types';

interface EditOrderModalProps {
  order: Order;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function EditOrderModal({ order, onClose, onSaved }: EditOrderModalProps) {
  const [orderType, setOrderType] = useState<'home' | 'commercial'>(order.order_type);
  const [customerName, setCustomerName] = useState(order.customer_name);
  const [contactPhone, setContactPhone] = useState(order.contact_phone);
  const [canSize, setCanSize] = useState(order.can_size);
  const [canCount, setCanCount] = useState(order.can_count);
  const [businessName, setBusinessName] = useState(order.festival_name || '');
  const [peopleCount, setPeopleCount] = useState(order.people_count || 50);
  const [address, setAddress] = useState(order.address);
  const [areaName, setAreaName] = useState(order.area_name);
  const [pincode, setPincode] = useState(order.pincode);
  const [landmark, setLandmark] = useState(order.landmark || '');
  const [preferredDate, setPreferredDate] = useState(order.preferred_date);
  const [preferredTime, setPreferredTime] = useState(order.preferred_time);
  const [paymentMode, setPaymentMode] = useState(order.payment_mode || 'cod');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.updateOrder(order.id, {
        order_type: orderType,
        customer_name: customerName,
        contact_phone: contactPhone,
        can_size: canSize,
        can_count: canCount,
        festival_name: orderType === 'commercial' ? businessName : null,
        people_count: orderType === 'commercial' ? peopleCount : null,
        address,
        area_name: areaName,
        pincode,
        landmark,
        preferred_date: preferredDate,
        preferred_time: preferredTime,
        payment_mode: paymentMode,
      });
      onSaved(`Order ${order.order_code} updated successfully!`);
      onClose();
    } catch (err) {
      onSaved((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-panel-strong modal-content" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Pencil size={18} color="#0071e3" />
            <div>
              <h3 style={{ fontSize: 19, fontWeight: 700 }}>Edit Order — {order.order_code}</h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Modify order type, can quantity, delivery slot, or address details
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-glass btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${orderType === 'home' ? 'btn-primary' : 'btn-glass'}`}
              style={{ flex: 1 }}
              onClick={() => setOrderType('home')}
            >
              Home Order
            </button>
            <button
              type="button"
              className={`btn btn-sm ${orderType === 'commercial' ? 'btn-indigo' : 'btn-glass'}`}
              style={{ flex: 1 }}
              onClick={() => setOrderType('commercial')}
            >
              Commercial Order
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              className="glass-input"
              required
              placeholder="Customer Name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <input
              className="glass-input"
              required
              placeholder="Contact Phone"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>

          {orderType === 'commercial' && (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <input
                className="glass-input"
                placeholder="Business / Office / Commercial Site Name"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
              <input
                className="glass-input"
                type="number"
                min={1}
                placeholder="People / Staff"
                value={peopleCount}
                onChange={(e) => setPeopleCount(Number(e.target.value))}
              />
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
            <select className="glass-select" value={canSize} onChange={(e) => setCanSize(e.target.value)}>
              <option value="20L Can">20L Can (₹45)</option>
              <option value="10L Can">10L Can (₹30)</option>
              <option value="5L Jar">5L Jar (₹25)</option>
              <option value="1L Case (12)">1L Case x12 (₹120)</option>
            </select>
            <input
              className="glass-input"
              type="number"
              min={1}
              max={5000}
              value={canCount}
              onChange={(e) => setCanCount(Number(e.target.value))}
            />
            <select className="glass-select" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="cod">COD</option>
              <option value="upi">UPI</option>
              <option value="wallet">Wallet</option>
              <option value="credit">Credit</option>
            </select>
          </div>

          <input
            className="glass-input"
            required
            placeholder="Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <input
              className="glass-input"
              required
              placeholder="Area Name"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
            />
            <input
              className="glass-input"
              required
              placeholder="Pincode"
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
            />
            <input
              className="glass-input"
              placeholder="Landmark"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input
              className="glass-input"
              type="date"
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
            />
            <select className="glass-select" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)}>
              <option>07:00 AM - 09:00 AM</option>
              <option>09:00 AM - 11:00 AM</option>
              <option>11:00 AM - 01:00 PM</option>
              <option>02:00 PM - 04:00 PM</option>
              <option>04:00 PM - 06:00 PM</option>
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
            <button type="button" className="btn btn-glass" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
