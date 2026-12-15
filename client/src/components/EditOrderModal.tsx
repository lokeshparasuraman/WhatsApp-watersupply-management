import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, X } from 'lucide-react';
import { api } from '../api';
import type { Order } from '../types';
import { AppleSelect } from './AppleSelect';
import { useScrollLock } from '../hooks/useScrollLock';

interface EditOrderModalProps {
  order: Order;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function EditOrderModal({ order, onClose, onSaved }: EditOrderModalProps) {
  const [orderType, setOrderType] = useState<'home' | 'commercial'>(order.order_type);
  const [customerName, setCustomerName] = useState(order.customer_name);
  const [contactPhone, setContactPhone] = useState(() => {
    const d = (order.contact_phone || '').replace(/\D/g, '');
    return d.length > 10 ? d.slice(-10) : d;
  });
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
  useScrollLock(true);

  const handlePhoneChange = (raw: string) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    setContactPhone(digits.slice(0, 10));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactPhone.length !== 10) {
      onSaved('Please enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    try {
      await api.updateOrder(order.id, {
        order_type: orderType,
        customer_name: customerName,
        contact_phone: `+91${contactPhone}`,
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

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        className="glass-panel-strong modal-content modal-sheet-form"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Pencil size={18} color="var(--accent-blue)" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>Edit Order {order.order_code}</h3>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Modify customer details, can quantity, delivery slot, or address
              </p>
            </div>
          </div>
          <button type="button" className="apple-theme-btn" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <div className="modal-sheet-body">
          <div className="modal-pair-row">
            <button
              type="button"
              className={`btn btn-sm ${orderType === 'home' ? 'btn-primary' : 'btn-glass'}`}
              onClick={() => setOrderType('home')}
            >
              Home Order
            </button>
            <button
              type="button"
              className={`btn btn-sm ${orderType === 'commercial' ? 'btn-indigo' : 'btn-glass'}`}
              onClick={() => setOrderType('commercial')}
            >
              Commercial Order
            </button>
          </div>

          <div className="modal-two-col">
            <input
              className="glass-input"
              required
              placeholder="Customer Name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <div className="phone-input-wrap">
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
                value={contactPhone}
                onChange={(e) => handlePhoneChange(e.target.value)}
              />
            </div>
          </div>

          {orderType === 'commercial' && (
            <div className="modal-two-one-col">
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
                placeholder="People"
                value={peopleCount}
                onChange={(e) => setPeopleCount(Number(e.target.value))}
              />
            </div>
          )}

          <AppleSelect<string>
            value={canSize}
            onChange={setCanSize}
            ariaLabel="Can size"
            options={[
              { value: '20L Can', label: '20L Can (₹45)' },
              { value: '10L Can', label: '10L Can (₹30)' },
              { value: '5L Jar', label: '5L Jar (₹25)' },
              { value: '1L Case (12)', label: '1L Case x12 (₹120)' },
            ]}
          />

          <div className="modal-pair-row">
            <input
              className="glass-input"
              type="number"
              min={1}
              max={5000}
              value={canCount}
              onChange={(e) => setCanCount(Number(e.target.value))}
            />
            <AppleSelect<string>
              value={paymentMode}
              onChange={setPaymentMode}
              ariaLabel="Payment mode"
              options={[
                { value: 'cod', label: 'COD' },
                { value: 'upi', label: 'UPI' },
                { value: 'wallet', label: 'Wallet' },
                { value: 'credit', label: 'Credit' },
              ]}
            />
          </div>

          <input
            className="glass-input"
            required
            placeholder="Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />

          <div className="modal-pair-row">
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
          </div>

          <input
            className="glass-input"
            placeholder="Landmark (optional)"
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
          />

          <div className="modal-pair-row">
            <input
              className="glass-input"
              type="date"
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
            />
            <AppleSelect<string>
              value={preferredTime}
              onChange={setPreferredTime}
              ariaLabel="Delivery slot"
              options={[
                { value: '07:00 AM - 09:00 AM', label: '07:00 AM - 09:00 AM' },
                { value: '09:00 AM - 11:00 AM', label: '09:00 AM - 11:00 AM' },
                { value: '11:00 AM - 01:00 PM', label: '11:00 AM - 01:00 PM' },
                { value: '02:00 PM - 04:00 PM', label: '02:00 PM - 04:00 PM' },
                { value: '04:00 PM - 06:00 PM', label: '04:00 PM - 06:00 PM' },
              ]}
            />
          </div>
        </div>

        <div className="modal-sheet-footer">
          <button type="button" className="btn btn-glass" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || contactPhone.length !== 10}>
            {busy ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
