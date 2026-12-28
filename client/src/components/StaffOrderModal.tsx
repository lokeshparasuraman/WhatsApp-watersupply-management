import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, PhoneCall, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { CustomerAddressRecord } from '../types';
import { AppleSelect } from './AppleSelect';
import { useScrollLock } from '../hooks/useScrollLock';

interface StaffOrderModalProps {
  onClose: () => void;
  onCreated: (msg: string) => void;
}

export function StaffOrderModal({ onClose, onCreated }: StaffOrderModalProps) {
  const [orderType, setOrderType] = useState<'home' | 'commercial'>('home');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [canSize, setCanSize] = useState('20L Can');
  const [canCount, setCanCount] = useState(2);
  const [businessName, setBusinessName] = useState('');
  const [peopleCount, setPeopleCount] = useState(80);
  const [address, setAddress] = useState('');
  const [addressLabel, setAddressLabel] = useState('Home');
  const [areaName, setAreaName] = useState('Indiranagar');
  const [pincode, setPincode] = useState('560038');
  const [landmark, setLandmark] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddressRecord[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | 'new'>('new');
  const [preferredDate, setPreferredDate] = useState(new Date().toISOString().slice(0, 10));
  const [preferredTime, setPreferredTime] = useState('09:00 AM - 11:00 AM');
  const [paymentMode, setPaymentMode] = useState('cod');
  const [busy, setBusy] = useState(false);
  useScrollLock(true);

  const applySavedAddress = (addr: CustomerAddressRecord) => {
    setSelectedAddressId(addr.id);
    setAddress(addr.address);
    setAddressLabel(addr.label || 'Home');
    setAreaName(addr.area_name || '');
    setPincode(addr.pincode || '');
    setLandmark(addr.landmark || '');
  };

  useEffect(() => {
    if (phone.length !== 10) {
      setSavedAddresses([]);
      setSelectedAddressId('new');
      return;
    }
    let cancelled = false;
    api
      .getCustomerAddressesByPhone(`+91${phone}`)
      .then((res) => {
        if (cancelled) return;
        if (res.customer?.name && !customerName.trim()) {
          setCustomerName(res.customer.name);
        }
        setSavedAddresses(res.data);
        if (res.data.length > 0) {
          const def = res.data.find((a) => a.is_default) ?? res.data[0];
          applySavedAddress(def);
        } else {
          setSelectedAddressId('new');
        }
      })
      .catch(() => {
        if (!cancelled) setSavedAddresses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [phone]);

  useEffect(() => {
    const cleanPin = pincode.replace(/\D/g, '');
    if (cleanPin.length !== 6) return;
    let cancelled = false;
    api
      .lookupPincode(cleanPin)
      .then((res) => {
        if (cancelled) return;
        if (res.area) setAreaName(res.area);
      })
      .catch(() => {
        // Keep manual input intact
      });
    return () => {
      cancelled = true;
    };
  }, [pincode]);

  const handlePhoneChange = (raw: string) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    setPhone(digits.slice(0, 10));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone.length !== 10) {
      onCreated('Please enter a valid 10-digit mobile number.');
      return;
    }
    const fullPhone = `+91${phone}`;
    setBusy(true);
    try {
      const res = await api.createOrder({
        order_type: orderType,
        customer_name: customerName,
        whatsapp_number: fullPhone,
        contact_phone: fullPhone,
        can_size: canSize,
        can_count: canCount,
        festival_name: orderType === 'commercial' ? businessName : undefined,
        people_count: orderType === 'commercial' ? peopleCount : undefined,
        address,
        address_label: selectedAddressId === 'new' ? addressLabel.trim() || 'Home' : undefined,
        area_name: areaName,
        pincode,
        landmark,
        preferred_date: preferredDate,
        preferred_time: preferredTime,
        payment_mode: paymentMode,
        order_source: 'phone',
      });
      onCreated(`Phone Order ${res.order_code} created (₹${res.total_amount}) — WhatsApp confirmation sent!`);
      onClose();
    } catch (err) {
      onCreated((err as Error).message);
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
            <PhoneCall size={19} color="var(--accent-blue)" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>Staff Phone Order Desk</h3>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Book phone-call orders in seconds with instant WhatsApp receipt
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
                value={phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
              />
            </div>
          </div>

          {orderType === 'commercial' && (
            <div className="modal-two-one-col">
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
              { value: '20L Can', label: '20L Jar (₹45)' },
              { value: '10L Can', label: '10L Jar (₹30)' },
              { value: '5L Jar', label: '5L Jar (₹25)' },
              { value: '2L Case (9)', label: '2L Case x9 (₹165)' },
              { value: '1L Case (12)', label: '1L Case x12 (₹120)' },
              { value: '500ml Case (24)', label: '500ml Case x24 (₹135)' },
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
              placeholder="Qty"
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

          {savedAddresses.length > 0 && (
            <div className="glass-card" style={{ padding: '10px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                <MapPin size={13} color="var(--accent-blue)" />
                Switch Saved Address ({savedAddresses.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {savedAddresses.map((addr) => {
                  const active = selectedAddressId === addr.id;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-glass'}`}
                      onClick={() => applySavedAddress(addr)}
                      title={`${addr.address}, ${addr.area_name} (${addr.pincode})`}
                    >
                      {addr.label}{addr.is_default ? ' ★' : ''} · {addr.area_name || addr.pincode}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`btn btn-sm ${selectedAddressId === 'new' ? 'btn-indigo' : 'btn-glass'}`}
                  onClick={() => {
                    setSelectedAddressId('new');
                    setAddress('');
                    setLandmark('');
                    setAddressLabel('Office');
                  }}
                >
                  <Plus size={12} />
                  New Address
                </button>
              </div>
            </div>
          )}

          <div className="modal-two-one-col">
            <input
              className="glass-input"
              required
              placeholder="Door No, Street / Venue Address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <input
              className="glass-input"
              placeholder="Label (Home / Office)"
              value={addressLabel}
              onChange={(e) => setAddressLabel(e.target.value)}
            />
          </div>

          <div className="modal-pair-row">
            <input
              className="glass-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              placeholder="Pincode (6 digits)"
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <input
              className="glass-input"
              required
              placeholder="Area Name (auto-filled)"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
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
          <button type="submit" className="btn btn-primary" disabled={busy || phone.length !== 10}>
            {busy ? 'Booking...' : 'Confirm & Send WhatsApp'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
