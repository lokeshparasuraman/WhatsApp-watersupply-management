import { useState } from 'react';
import { PhoneCall, X } from 'lucide-react';
import { api } from '../api';

interface StaffOrderModalProps {
  onClose: () => void;
  onCreated: (msg: string) => void;
}

export function StaffOrderModal({ onClose, onCreated }: StaffOrderModalProps) {
  const [orderType, setOrderType] = useState<'home' | 'commercial'>('home');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [canSize, setCanSize] = useState('20L Can');
  const [canCount, setCanCount] = useState(2);
  const [businessName, setBusinessName] = useState('');
  const [peopleCount, setPeopleCount] = useState(80);
  const [address, setAddress] = useState('');
  const [areaName, setAreaName] = useState('Indiranagar');
  const [pincode, setPincode] = useState('560038');
  const [landmark, setLandmark] = useState('');
  const [preferredDate, setPreferredDate] = useState(new Date().toISOString().slice(0, 10));
  const [preferredTime, setPreferredTime] = useState('09:00 AM - 11:00 AM');
  const [paymentMode, setPaymentMode] = useState('cod');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.createOrder({
        order_type: orderType,
        customer_name: customerName,
        whatsapp_number: phone,
        contact_phone: phone,
        can_size: canSize,
        can_count: canCount,
        festival_name: orderType === 'commercial' ? businessName : undefined,
        people_count: orderType === 'commercial' ? peopleCount : undefined,
        address,
        area_name: areaName,
        pincode,
        landmark,
        preferred_date: preferredDate,
        preferred_time: preferredTime,
        payment_mode: paymentMode,
      });
      onCreated(`Phone Order ${res.order_code} created (₹${res.total_amount}) — WhatsApp confirmation sent!`);
      onClose();
    } catch (err) {
      onCreated((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-panel-strong modal-content" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PhoneCall size={20} color="#0071e3" />
            <div>
              <h3 style={{ fontSize: 19, fontWeight: 700 }}>Staff Phone Order Desk</h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Book phone-call orders in seconds with instant WhatsApp receipt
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
              placeholder="Phone (+91...)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          {orderType === 'commercial' && (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <input
                className="glass-input"
                required
                placeholder="Business / Office / Commercial Site Name"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
              <input
                className="glass-input"
                type="number"
                min={5}
                placeholder="Staff / People"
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
              placeholder="Qty"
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
            placeholder="Door No, Street / Venue Address"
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
              {busy ? 'Booking...' : 'Confirm & Send WhatsApp'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
