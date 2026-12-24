import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Droplets,
  MapPin,
  Minus,
  Moon,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import '../landing.css';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { STATUS_LABELS, type OrderStatus } from '../types';
import { useScrollLock } from '../hooks/useScrollLock';
import { useTheme } from '../hooks/useTheme';
import { AppleSelect } from './AppleSelect';
import { SlidingPillTabs } from './SlidingPillTabs';

export interface StoreProduct {
  id: string;
  canSize: string;
  image: string;
  title: string;
  packMeta: string;
  subtitle: string;
  topTag: string;
  volumeBadge: string;
  unitCount: string;
  unitLabel: string;
  category: 'returnable' | 'carry' | 'cases';
  isReturnable: boolean;
  price: number;
  priceUnit: string;
  inStock: boolean;
}

const DEFAULT_PRODUCTS: StoreProduct[] = [
  {
    id: '20l-jar',
    canSize: '20L Can',
    image: '/products/20l.jpg',
    title: '20 L Packaged Drinking Water',
    packMeta: '20 Litre',
    subtitle: 'Sanitized label-free dispenser jar with tamper-evident royal-blue neck seal.',
    topTag: 'Returnable Jar',
    volumeBadge: '20 L',
    unitCount: '1',
    unitLabel: 'Jar',
    category: 'returnable',
    isReturnable: true,
    price: 45,
    priceUnit: 'Per Jar',
    inStock: true,
  },
  {
    id: '10l-jar',
    canSize: '10L Can',
    image: '/products/10l.jpg',
    title: '10 L Packaged Drinking Water',
    packMeta: '10 Litre',
    subtitle: 'Balanced mid-size jar with integrated side-neck carry handle for easy pouring.',
    topTag: 'Handled Jar',
    volumeBadge: '10 L',
    unitCount: '1',
    unitLabel: 'Jar',
    category: 'returnable',
    isReturnable: true,
    price: 30,
    priceUnit: 'Per Jar',
    inStock: true,
  },
  {
    id: '5l-jar',
    canSize: '5L Jar',
    image: '/products/5l.jpg',
    title: '5 L Packaged Drinking Water',
    packMeta: '5 Litre',
    subtitle: 'Compact contoured vessel with sturdy top carry loop for travel and gatherings.',
    topTag: 'Easy Carry',
    volumeBadge: '5 L',
    unitCount: '1',
    unitLabel: 'Jar',
    category: 'carry',
    isReturnable: false,
    price: 25,
    priceUnit: 'Per Jar',
    inStock: true,
  },
  {
    id: '2l-case',
    canSize: '2L Case (9)',
    image: '/products/2l.jpg',
    title: '2 L Packaged Drinking Water',
    packMeta: 'Case of 9 Bottles',
    subtitle: 'Nine unbranded 2-litre bottles with arched neck carry ring for easy handling.',
    topTag: 'Case Pack',
    volumeBadge: '2 L',
    unitCount: '9',
    unitLabel: 'Bottles',
    category: 'cases',
    isReturnable: false,
    price: 165,
    priceUnit: 'Per Case',
    inStock: true,
  },
  {
    id: '1l-case',
    canSize: '1L Case (12)',
    image: '/products/1l.jpg',
    title: '1 L Packaged Drinking Water',
    packMeta: 'Case of 12 Bottles',
    subtitle: 'Twelve crystal-clear unbranded 1-litre bottles sealed for tables and boardrooms.',
    topTag: 'Sealed Case',
    volumeBadge: '1 L',
    unitCount: '12',
    unitLabel: 'Bottles',
    category: 'cases',
    isReturnable: false,
    price: 120,
    priceUnit: 'Per Case',
    inStock: true,
  },
  {
    id: '500ml-case',
    canSize: '500ml Case (24)',
    image: '/products/500ml.jpg',
    title: '500 ml Packaged Drinking Water',
    packMeta: 'Case of 24 Bottles',
    subtitle: 'Twenty-four compact unbranded bottles for meetings, hospitality, and events.',
    topTag: 'Events Pack',
    volumeBadge: '500 ml',
    unitCount: '24',
    unitLabel: 'Bottles',
    category: 'cases',
    isReturnable: false,
    price: 135,
    priceUnit: 'Per Case',
    inStock: true,
  },
];

const DEFAULT_ZONES = [
  { area: 'Indiranagar', pincode: '560038' },
  { area: 'Koramangala', pincode: '560034' },
  { area: 'Whitefield', pincode: '560066' },
  { area: 'Jayanagar', pincode: '560041' },
  { area: 'HSR Layout', pincode: '560102' },
  { area: 'Malleshwaram', pincode: '560003' },
  { area: 'BTM Layout', pincode: '560076' },
  { area: 'Marathahalli', pincode: '560037' },
  { area: 'JP Nagar', pincode: '560078' },
  { area: 'Hebbal', pincode: '560024' },
];

const DELIVERY_SLOTS = [
  { value: '07:00 AM - 09:00 AM', label: '07:00 AM – 09:00 AM (Morning Express)' },
  { value: '09:00 AM - 11:00 AM', label: '09:00 AM – 11:00 AM (Forenoon)' },
  { value: '11:00 AM - 01:00 PM', label: '11:00 AM – 01:00 PM (Midday)' },
  { value: '02:00 PM - 04:00 PM', label: '02:00 PM – 04:00 PM (Afternoon)' },
  { value: '04:00 PM - 06:00 PM', label: '04:00 PM – 06:00 PM (Evening)' },
];

const PURIFICATION_STAGES = [
  'Dual-Media Sand Filtration',
  'Activated Coconut Carbon',
  'Micron Sediment Barrier',
  'High-Recovery RO Membrane',
  'Ca²⁺ & Mg²⁺ Mineral Balance',
  'pH 7.4 Alkaline Stabilization',
  'UV-C 254 nm Sterilization',
  'Micro-Ozone Polishing',
  '70°C Automated Jar Sanitization',
  'Contactless Tamper-Proof Seal',
];

const TRACK_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'order_made', label: 'Order Placed' },
  { key: 'picked', label: 'Picked at Depot' },
  { key: 'in_transit', label: 'In Transit' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

type FilterCategory = 'all' | 'returnable' | 'carry' | 'cases';

interface LandingPageProps {
  onNavigateRoute: (path: string) => void;
}

export function LandingPage({ onNavigateRoute }: LandingPageProps) {
  const { theme, toggleTheme } = useTheme();

  const [products, setProducts] = useState<StoreProduct[]>(DEFAULT_PRODUCTS);
  const [zones, setZones] = useState(DEFAULT_ZONES);
  const [selectedZone, setSelectedZone] = useState<{ area: string; pincode: string }>(() => {
    try {
      const saved = localStorage.getItem('waters_selected_zone');
      if (saved) {
        const parsed = JSON.parse(saved) as { area?: string; pincode?: string };
        if (parsed.area && parsed.pincode) return { area: parsed.area, pincode: parsed.pincode };
      }
    } catch {
      // ignore
    }
    return DEFAULT_ZONES[0];
  });

  const [filter, setFilter] = useState<FilterCategory>('all');
  const [bag, setBag] = useState<Record<string, number>>({ '20l-jar': 2 });
  const [bagOpen, setBagOpen] = useState(false);
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [subModalFreq, setSubModalFreq] = useState<'daily' | 'alternate' | 'weekly' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Checkout state
  const [orderType, setOrderType] = useState<'home' | 'commercial'>('home');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [address, setAddress] = useState('');
  const [areaName, setAreaName] = useState(selectedZone.area);
  const [pincode, setPincode] = useState(selectedZone.pincode);
  const [landmark, setLandmark] = useState('');
  const [preferredDate, setPreferredDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [preferredTime, setPreferredTime] = useState('09:00 AM - 11:00 AM');
  const [paymentMode, setPaymentMode] = useState('upi');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [confirmedOrders, setConfirmedOrders] = useState<
    Array<{ order_code: string; invoice_number: string; total_amount: number; title: string; qty: number }>
  >([]);

  // Subscription modal state
  const [subName, setSubName] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [subCanSize, setSubCanSize] = useState('20L Can');
  const [subCanCount, setSubCanCount] = useState(2);
  const [subSlot, setSubSlot] = useState('07:00 AM - 09:00 AM');
  const [subAddress, setSubAddress] = useState('');
  const [subBusy, setSubBusy] = useState(false);

  // Enterprise B2B Lead form state
  const [b2bName, setB2bName] = useState('');
  const [b2bCompany, setB2bCompany] = useState('');
  const [b2bPhone, setB2bPhone] = useState('');
  const [b2bVolume, setB2bVolume] = useState('20–50 Jars / Week');
  const [b2bBusy, setB2bBusy] = useState(false);
  const [b2bSubmitted, setB2bSubmitted] = useState(false);

  // Live Order Tracking state
  const [trackPhone, setTrackPhone] = useState('');
  const [trackCode, setTrackCode] = useState('');
  const [trackBusy, setTrackBusy] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackedOrders, setTrackedOrders] = useState<
    Awaited<ReturnType<typeof api.trackPublicOrder>>['data'] | null
  >(null);

  useScrollLock(bagOpen || zoneModalOpen || mobileNavOpen || subModalFreq !== null);

  useEffect(() => {
    setAreaName(selectedZone.area);
    setPincode(selectedZone.pincode);
    try {
      localStorage.setItem('waters_selected_zone', JSON.stringify(selectedZone));
    } catch {
      // ignore
    }
  }, [selectedZone]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Sync live prices & availability from PostgreSQL stock catalog
  useEffect(() => {
    let cancelled = false;
    api
      .getPublicCatalog()
      .then((res) => {
        if (cancelled) return;
        if (res.zones?.length) setZones(res.zones);
        if (res.products?.length) {
          setProducts((prev) =>
            prev.map((item) => {
              const live = res.products.find((p) => p.canSize === item.canSize);
              return live ? { ...item, price: live.price, inStock: live.inStock } : item;
            })
          );
        }
      })
      .catch(() => {
        // Keep seamless static defaults if backend is offline
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sanitizePhone = (raw: string) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    return digits.slice(0, 10);
  };

  const scrollToSection = (id: string) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const visibleProducts = useMemo(
    () => (filter === 'all' ? products : products.filter((p) => p.category === filter)),
    [products, filter]
  );

  const bagItems = useMemo(
    () =>
      products
        .map((p) => ({ product: p, qty: bag[p.id] || 0 }))
        .filter((entry) => entry.qty > 0),
    [products, bag]
  );

  const totalBagUnits = useMemo(() => bagItems.reduce((sum, x) => sum + x.qty, 0), [bagItems]);
  const totalBagAmount = useMemo(
    () => bagItems.reduce((sum, x) => sum + x.product.price * x.qty, 0),
    [bagItems]
  );

  const updateBagQty = (productId: string, delta: number) => {
    setConfirmedOrders([]);
    setBag((prev) => {
      const next = Math.max(0, (prev[productId] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[productId];
      else copy[productId] = next;
      return copy;
    });
  };

  const handleQuickOrder = (product: StoreProduct) => {
    setConfirmedOrders([]);
    setBag((prev) => ({
      ...prev,
      [product.id]: Math.max(1, prev[product.id] || (product.id === '20l-jar' ? 2 : 1)),
    }));
    setBagOpen(true);
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bagItems.length === 0) return;
    if (phone.length !== 10) {
      setToast('Please enter a valid 10-digit mobile number.');
      return;
    }

    setCheckoutBusy(true);
    try {
      const fullPhone = `+91${phone}`;
      const createdList: Array<{
        order_code: string;
        invoice_number: string;
        total_amount: number;
        title: string;
        qty: number;
      }> = [];

      for (const entry of bagItems) {
        const res = await api.createOrder({
          order_type: orderType,
          customer_name: customerName.trim(),
          whatsapp_number: fullPhone,
          contact_phone: fullPhone,
          can_size: entry.product.canSize,
          can_count: entry.qty,
          festival_name: orderType === 'commercial' ? businessName.trim() || undefined : undefined,
          address: address.trim(),
          address_label: orderType === 'commercial' ? 'Office' : 'Home',
          area_name: areaName.trim(),
          pincode: pincode.trim(),
          landmark: landmark.trim() || undefined,
          preferred_date: preferredDate,
          preferred_time: preferredTime,
          payment_mode: paymentMode,
        });

        createdList.push({
          order_code: res.order_code,
          invoice_number: res.invoice_number,
          total_amount: res.total_amount,
          title: entry.product.title,
          qty: entry.qty,
        });
      }

      setConfirmedOrders(createdList);
      setBag({});
      setTrackPhone(phone);
      if (createdList.length === 1) {
        setTrackCode(createdList[0].order_code);
      }
      setToast(`Order ${createdList.map((c) => c.order_code).join(', ')} confirmed!`);
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subModalFreq) return;
    if (subPhone.length !== 10) {
      setToast('Please enter a valid 10-digit mobile number.');
      return;
    }

    setSubBusy(true);
    try {
      const res = await api.createSubscription({
        whatsapp_number: `+91${subPhone}`,
        customer_name: subName.trim(),
        can_size: subCanSize,
        can_count: Math.max(1, subCanCount),
        frequency: subModalFreq,
        preferred_time: subSlot,
        address: subAddress.trim(),
        area_name: selectedZone.area,
        pincode: selectedZone.pincode,
        payment_mode: 'upi',
      });
      setSubModalFreq(null);
      setSubAddress('');
      setToast(`Auto-Refill active! First delivery scheduled for ${res.next_delivery_date}.`);
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setSubBusy(false);
    }
  };

  const handleEnterpriseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (b2bPhone.length !== 10) {
      setToast('Please enter a valid 10-digit mobile number.');
      return;
    }

    setB2bBusy(true);
    try {
      await api.createLead({
        name: b2bCompany.trim() ? `${b2bName.trim()} (${b2bCompany.trim()})` : b2bName.trim(),
        phone: `+91${b2bPhone}`,
        area_name: selectedZone.area,
        pincode: selectedZone.pincode,
        notes: `Enterprise Inquiry · Est. Volume: ${b2bVolume}`,
      });
      setB2bSubmitted(true);
      setToast('Enterprise hydration inquiry received. Our B2B desk will contact you shortly.');
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setB2bBusy(false);
    }
  };

  const runOrderLookup = useCallback(async (lookupPhone: string, lookupCode?: string) => {
    if (lookupPhone.length !== 10) {
      setTrackError('Enter your registered 10-digit mobile number.');
      return;
    }
    setTrackBusy(true);
    setTrackError(null);
    try {
      const res = await api.trackPublicOrder(`+91${lookupPhone}`, lookupCode);
      setTrackedOrders(res.data);
    } catch (err) {
      setTrackError((err as Error).message);
    } finally {
      setTrackBusy(false);
    }
  }, []);

  // Auto-refresh live tracker whenever SignalR broadcasts an order status update
  useRealtimeEvent('OrderChanged', () => {
    if (trackedOrders && trackPhone.length === 10) {
      void runOrderLookup(trackPhone, trackCode);
    }
  });

  return (
    <div className="lp-root">
      {/* Apple.com Minimal Frosted Global Navigation */}
      <header className="lp-header">
        <nav className="lp-nav" aria-label="Primary">
          <button
            type="button"
            className="lp-brand"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            <span className="lp-brand-mark">
              <Droplets size={14} strokeWidth={2.1} />
            </span>
            <span>Waters</span>
          </button>

          <div className="lp-nav-links">
            <button type="button" className="lp-nav-link" onClick={() => scrollToSection('lineup')}>
              Products
            </button>
            <button type="button" className="lp-nav-link" onClick={() => scrollToSection('purification')}>
              Purification
            </button>
            <button type="button" className="lp-nav-link" onClick={() => scrollToSection('subscriptions')}>
              Auto-Refill
            </button>
            <button type="button" className="lp-nav-link" onClick={() => scrollToSection('enterprise')}>
              Business
            </button>
            <button type="button" className="lp-nav-link" onClick={() => scrollToSection('track')}>
              Track Order
            </button>
            <button type="button" className="lp-nav-link" onClick={() => onNavigateRoute('/delivery')}>
              Delivery Partner
            </button>
            <button type="button" className="lp-nav-link" onClick={() => onNavigateRoute('/admin')}>
              Console
            </button>
          </div>

          <div className="lp-nav-utils">
            <button
              type="button"
              className="lp-zone-pill"
              onClick={() => setZoneModalOpen(true)}
              title="Select delivery zone"
            >
              <MapPin size={12.5} />
              <span className="lp-zone-pill-text">{selectedZone.area}</span>
            </button>

            <button
              type="button"
              className="apple-theme-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            >
              {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
            </button>

            <button
              type="button"
              className="lp-bag-btn"
              onClick={() => {
                setConfirmedOrders([]);
                setBagOpen(true);
              }}
            >
              <ShoppingBag size={13.5} strokeWidth={2} />
              <span>Order</span>
              {totalBagUnits > 0 && <span className="lp-bag-count">{totalBagUnits}</span>}
            </button>

            <button
              type="button"
              className={`apple-hamburger lp-mobile-menu-btn ${mobileNavOpen ? 'open' : ''}`}
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
            >
              <span className="apple-hamburger-line top" />
              <span className="apple-hamburger-line bottom" />
            </button>
          </div>
        </nav>
      </header>

      {/* Apple.com Full-Screen Roll-Down Curtain Mobile Menu */}
      {createPortal(
        <div className={`apple-fs-menu ${mobileNavOpen ? 'open' : ''}`} aria-hidden={!mobileNavOpen}>
          <div className="apple-fs-menu-topbar">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15 }}>
              <span className="lp-brand-mark">
                <Droplets size={13} strokeWidth={2.1} />
              </span>
              <span>Waters</span>
            </span>
            <button
              type="button"
              className="apple-fs-close-btn"
              aria-label="Close menu"
              onClick={() => setMobileNavOpen(false)}
            >
              <X size={21} strokeWidth={1.7} />
            </button>
          </div>

          <div className="apple-fs-viewport">
            <div className="apple-fs-track">
              <div className="apple-fs-pane">
                {[
                  { label: 'Products', id: 'lineup' },
                  { label: 'Purification', id: 'purification' },
                  { label: 'Auto-Refill', id: 'subscriptions' },
                  { label: 'Business', id: 'enterprise' },
                  { label: 'Track Order', id: 'track' },
                ].map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    className="apple-fs-item"
                    style={{ transitionDelay: mobileNavOpen ? `${50 + idx * 32}ms` : '0ms' }}
                    onClick={() => scrollToSection(item.id)}
                  >
                    <span>{item.label}</span>
                    <ChevronRight size={20} className="apple-fs-chevron" />
                  </button>
                ))}

                <div className="apple-fs-eyebrow" style={{ marginTop: 26 }}>
                  Delivery Zone & Portals
                </div>

                <button
                  type="button"
                  className="apple-fs-subitem"
                  onClick={() => {
                    setMobileNavOpen(false);
                    setZoneModalOpen(true);
                  }}
                >
                  Zone: {selectedZone.area} ({selectedZone.pincode})
                </button>
                <button
                  type="button"
                  className="apple-fs-subitem secondary"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigateRoute('/delivery');
                  }}
                >
                  Delivery Partner Portal ↗
                </button>
                <button
                  type="button"
                  className="apple-fs-subitem secondary"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigateRoute('/admin');
                  }}
                >
                  Owner Command Console ↗
                </button>
                <button
                  type="button"
                  className="apple-fs-subitem secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10 }}
                  onClick={toggleTheme}
                >
                  {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                  <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Apple Ribbon Announcement */}
      <div className="lp-ribbon">
        <span>
          Delivering sanitized, label-free packaged drinking water in 2-hour windows across{' '}
          <strong>{selectedZone.area}</strong> ({selectedZone.pincode}).
        </span>
        <button type="button" className="lp-ribbon-link" onClick={() => scrollToSection('lineup')}>
          Shop the lineup ›
        </button>
      </div>

      {/* Monumental Apple.com Hero Section */}
      <section className="lp-hero">
        <div className="lp-hero-inner">
          <div className="lp-eyebrow">
            <Sparkles size={13} />
            <span>10-Stage RO · UV-C · Ozonized · Mineral Balanced</span>
          </div>

          <h1 className="lp-hero-title">
            Pure water. <span className="lp-hero-title-accent">Perfected to the drop.</span>
          </h1>

          <p className="lp-hero-subtitle">
            Crystal-clear packaged drinking water in sanitized, unbranded food-grade containers. Engineered for purity,
            balanced for taste, and delivered on schedule.
          </p>

          <div className="lp-hero-ctas">
            <button
              type="button"
              className="lp-cta-primary"
              onClick={() => {
                setConfirmedOrders([]);
                if (totalBagUnits === 0) setBag({ '20l-jar': 2 });
                setBagOpen(true);
              }}
            >
              <span>Order Water</span>
              <ArrowRight size={17} />
            </button>
            <button type="button" className="lp-cta-secondary" onClick={() => scrollToSection('lineup')}>
              <span>Explore Lineup</span>
              <ChevronRight size={17} />
            </button>
          </div>

          {/* Studio Trio Pedestal (20L · 10L · 5L Unbranded Blue-Theme Vessels) */}
          <div className="lp-hero-stage">
            <div className="lp-hero-vessels">
              <div
                className="lp-hero-vessel-item"
                onClick={() => handleQuickOrder(products[0])}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && handleQuickOrder(products[0])}
              >
                <div className="lp-hero-vessel-img-wrap">
                  <img src={products[0].image} alt={products[0].title} className="lp-hero-vessel-img" loading="eager" />
                </div>
                <span className="lp-hero-vessel-cap">20 L Dispenser Jar</span>
                <span className="lp-hero-vessel-sub">₹{products[0].price}/- · Returnable</span>
              </div>

              <div
                className="lp-hero-vessel-item"
                onClick={() => handleQuickOrder(products[1])}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && handleQuickOrder(products[1])}
              >
                <div className="lp-hero-vessel-img-wrap">
                  <img src={products[1].image} alt={products[1].title} className="lp-hero-vessel-img" loading="eager" />
                </div>
                <span className="lp-hero-vessel-cap">10 L Family Jar</span>
                <span className="lp-hero-vessel-sub">₹{products[1].price}/- · Built-in Handle</span>
              </div>

              <div
                className="lp-hero-vessel-item"
                onClick={() => handleQuickOrder(products[2])}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && handleQuickOrder(products[2])}
              >
                <div className="lp-hero-vessel-img-wrap">
                  <img src={products[2].image} alt={products[2].title} className="lp-hero-vessel-img" loading="eager" />
                </div>
                <span className="lp-hero-vessel-cap">5 L Carry Jar</span>
                <span className="lp-hero-vessel-sub">₹{products[2].price}/- · Travel Ready</span>
              </div>
            </div>

            <div className="lp-hero-metrics">
              <div>
                <div className="lp-metric-val">65–95 mg/L</div>
                <div className="lp-metric-lbl">Balanced Mineral TDS</div>
              </div>
              <div>
                <div className="lp-metric-val">7.4 pH</div>
                <div className="lp-metric-lbl">Natural Alkaline Taste</div>
              </div>
              <div>
                <div className="lp-metric-val">100% Pure</div>
                <div className="lp-metric-lbl">BPA-Free Unbranded Jars</div>
              </div>
              <div>
                <div className="lp-metric-val">2-Hr Slots</div>
                <div className="lp-metric-lbl">Live Route-AI Dispatch</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Product Lineup Section (Reference Card Layout Without Any Product Brandings) */}
      <section id="lineup" className="lp-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <div>
              <h2 className="lp-section-title">Explore the lineup.</h2>
              <p className="lp-section-sub">
                Every capacity for homes, kitchens, boardrooms, and events — zero brand stickers, pure transparency.
              </p>
            </div>
            <button type="button" className="btn btn-glass" onClick={() => setZoneModalOpen(true)}>
              <MapPin size={14} color="var(--accent-blue)" />
              <span>
                Zone: {selectedZone.area} ({selectedZone.pincode})
              </span>
            </button>
          </div>

          {/* Apple.com Segmented "Filter by" Control (Slides on Desktop, Popup Sheet on Mobile) */}
          <div className="lp-filter-shell">
            <div className="lp-filter-control-group">
              <span className="lp-filter-label">Filter by</span>
              <SlidingPillTabs<FilterCategory>
                ariaLabel="Filter by product type"
                value={filter}
                onChange={setFilter}
                items={[
                  { id: 'all', label: 'All Products', badge: products.length },
                  { id: 'returnable', label: '20 L & 10 L Jars' },
                  { id: 'carry', label: '5 L Carry Jars' },
                  { id: 'cases', label: 'Bottle Cases' },
                ]}
              />
            </div>

            <div className="lp-filter-shortcuts">
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => scrollToSection('subscriptions')}
              >
                Subscription
              </button>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => scrollToSection('enterprise')}
              >
                Commercial Bulk
              </button>
            </div>
          </div>

          {/* Product Grid */}
          <div className="lp-product-grid">
            {visibleProducts.map((product) => {
              const qtyInBag = bag[product.id] || 0;
              return (
                <article key={product.id} className="lp-product-card">
                  <div className="lp-product-stage">
                    <span className="lp-product-tag-top">{product.topTag}</span>

                    <div className="lp-product-art-wrap">
                      <img
                        src={product.image}
                        alt={product.title}
                        className="lp-product-img"
                        loading="lazy"
                        decoding="async"
                      />
                    </div>

                    {/* Vertical Capacity & Pack Badges (Blue Theme, Matching Reference Layout) */}
                    <div className="lp-spec-rail" aria-label={`${product.volumeBadge} ${product.unitCount} ${product.unitLabel}`}>
                      <div className="lp-spec-volume-pill">
                        <span className="lp-spec-volume-text">{product.volumeBadge}</span>
                      </div>
                      <div className="lp-spec-unit-pill">
                        <span className="lp-spec-unit-num">{product.unitCount}</span>
                        <span className="lp-spec-unit-lbl">{product.unitLabel}</span>
                      </div>
                    </div>
                  </div>

                  <div className="lp-product-body">
                    <h3 className="lp-product-title">{product.title}</h3>
                    <div className="lp-product-pack-meta">{product.packMeta}</div>
                    <p className="lp-product-desc">{product.subtitle}</p>

                    <div className="lp-product-footer">
                      <div>
                        <span className="lp-product-price">₹{product.price}/-</span>
                        <span className="lp-product-price-unit">{product.priceUnit}</span>
                      </div>

                      <div className="lp-product-actions">
                        {qtyInBag > 0 ? (
                          <div className="lp-qty-stepper">
                            <button
                              type="button"
                              className="lp-qty-btn"
                              aria-label="Decrease quantity"
                              onClick={() => updateBagQty(product.id, -1)}
                            >
                              <Minus size={12} />
                            </button>
                            <span className="lp-qty-num">{qtyInBag}</span>
                            <button
                              type="button"
                              className="lp-qty-btn"
                              aria-label="Increase quantity"
                              onClick={() => updateBagQty(product.id, 1)}
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            onClick={() => updateBagQty(product.id, 1)}
                          >
                            <Plus size={13} />
                            <span>Add</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleQuickOrder(product)}
                        >
                          Order
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Apple Bento Grid — 10-Stage Purification & Quality Architecture */}
      <section id="purification" className="lp-section lp-section-alt">
        <div className="lp-container">
          <div className="lp-section-head">
            <div>
              <h2 className="lp-section-title">Engineered for absolute purity.</h2>
              <p className="lp-section-sub">
                Every batch passes ten automated filtration, mineralization, and contactless sanitization stages before
                leaving the plant.
              </p>
            </div>
          </div>

          <div className="lp-bento-grid">
            <div className="lp-bento-card lp-bento-span-7">
              <div>
                <div className="lp-bento-eyebrow">10-Stage Filtration Architecture</div>
                <h3 className="lp-bento-title">Molecular clarity. Essential minerals retained.</h3>
                <p className="lp-bento-text">
                  Unlike flat distilled water, our multi-barrier RO system removes dissolved heavy metals, microplastics,
                  and pathogens while re-balancing natural calcium and magnesium electrolytes for a crisp, clean finish.
                </p>
              </div>
              <div className="lp-stage-chips">
                {PURIFICATION_STAGES.map((stage, idx) => (
                  <span key={stage} className="lp-stage-chip">
                    <span className="lp-stage-num">{idx + 1}</span>
                    <span>{stage}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="lp-bento-card lp-bento-span-5">
              <div>
                <div className="lp-bento-eyebrow">Batch Quality Standard</div>
                <h3 className="lp-bento-title">Every batch verified before dispatch.</h3>
                <p className="lp-bento-text">
                  Batch numbers, best-before dates, and TDS readings are logged digitally into our depot ledger at Goods
                  Receipt before a single jar enters delivery vans.
                </p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="glass-card" style={{ padding: 16 }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--accent-blue)' }}>65–95</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>TDS (mg/L) Target</div>
                </div>
                <div className="glass-card" style={{ padding: 16 }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--accent-mint)' }}>0.00</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Coliform / Heavy Metals</div>
                </div>
                <div className="glass-card" style={{ padding: 16 }}>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>7.2–7.6</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Balanced pH Range</div>
                </div>
                <div className="glass-card" style={{ padding: 16 }}>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>70°C</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Thermal Jar Wash</div>
                </div>
              </div>
            </div>

            <div className="lp-bento-card lp-bento-span-6">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    background: 'rgba(22, 163, 74, 0.12)',
                    color: '#16a34a',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <RefreshCw size={20} />
                </div>
                <div>
                  <div className="lp-bento-eyebrow" style={{ color: '#16a34a' }}>
                    Closed-Loop Sustainability
                  </div>
                  <h3 style={{ fontSize: 21, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    Zero-sticker jars. Transparent empty exchange.
                  </h3>
                </div>
              </div>
              <p className="lp-bento-text" style={{ marginTop: 0 }}>
                Because our returnable 20 L and 10 L jars carry zero paper or adhesive brand stickers, there is no glue
                residue during high-temperature sanitization — and every jar is optically inspected before sealing.
              </p>
            </div>

            <div className="lp-bento-card lp-bento-span-6">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    background: 'rgba(0, 113, 227, 0.12)',
                    color: 'var(--accent-blue)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Truck size={20} />
                </div>
                <div>
                  <div className="lp-bento-eyebrow">Precision Dispatch</div>
                  <h3 style={{ fontSize: 21, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    Route-optimized delivery with WhatsApp alerts.
                  </h3>
                </div>
              </div>
              <p className="lp-bento-text" style={{ marginTop: 0 }}>
                Orders automatically route to the nearest neighborhood delivery partner with instant digital invoices,
                UPI or Cash on Delivery flexibility, and live status updates at every milestone.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Refill Subscriptions Section */}
      <section id="subscriptions" className="lp-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <div>
              <h2 className="lp-section-title">Never run dry. Auto-Refill.</h2>
              <p className="lp-section-sub">
                Schedule recurring doorstep jar swaps on autopilot. Pause or adjust anytime with zero lock-in.
              </p>
            </div>
          </div>

          <div className="lp-plans-grid">
            {[
              {
                freq: 'daily' as const,
                eyebrow: 'High Consumption',
                title: 'Daily Morning Drop',
                desc: 'Fresh jars delivered every morning in your preferred 2-hour window.',
                featured: false,
                perks: [
                  'Automatic daily jar replacement',
                  'Priority 7 AM – 9 AM morning slot',
                  'Digital empty-can & wallet ledger',
                  'Ideal for joint families, clinics & cafés',
                ],
              },
              {
                freq: 'alternate' as const,
                eyebrow: 'Most Popular',
                title: 'Alternate-Day Balance',
                desc: 'Scheduled hydration every 48 hours — effortless rhythm for modern households.',
                featured: true,
                perks: [
                  'Delivery every alternate day',
                  'Zero booking effort — automated dispatch',
                  'Instant WhatsApp ETA before arrival',
                  'Ideal for 3–5 member homes & studios',
                ],
              },
              {
                freq: 'weekly' as const,
                eyebrow: 'Flexible',
                title: 'Weekly Essential',
                desc: 'Reliable weekly replenishment with instant 1-tap extra jar top-ups whenever needed.',
                featured: false,
                perks: [
                  'Scheduled weekly doorstep delivery',
                  'Combine 20 L, 10 L, or 1 L cases',
                  'UPI, Wallet, or Cash on Delivery',
                  'Ideal for individuals & compact homes',
                ],
              },
            ].map((plan) => (
              <div key={plan.freq} className={`lp-plan-card ${plan.featured ? 'featured' : ''}`}>
                {plan.featured && <span className="lp-plan-badge">Recommended</span>}
                <div>
                  <div className="lp-bento-eyebrow">{plan.eyebrow}</div>
                  <h3 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', marginTop: 4 }}>
                    {plan.title}
                  </h3>
                  <p className="lp-bento-text" style={{ fontSize: 14 }}>
                    {plan.desc}
                  </p>
                </div>

                <ul className="lp-plan-list">
                  {plan.perks.map((perk) => (
                    <li key={perk}>
                      <Check size={15} color="var(--accent-blue)" style={{ flexShrink: 0 }} />
                      <span>{perk}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  className={`btn ${plan.featured ? 'btn-primary' : 'btn-glass'}`}
                  style={{ marginTop: 'auto', width: '100%' }}
                  onClick={() => setSubModalFreq(plan.freq)}
                >
                  <CalendarClock size={15} />
                  <span>Start {plan.title}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Apple Pro Dark Surface — Enterprise & Commercial Supply */}
      <section id="enterprise" className="lp-pro-section">
        <div className="lp-container lp-pro-grid">
          <div>
            <div className="lp-eyebrow" style={{ color: '#38bdf8' }}>
              <Building2 size={14} />
              <span>Commercial & Enterprise Hydration</span>
            </div>
            <h2
              style={{
                fontSize: 'clamp(32px, 4.4vw, 52px)',
                fontWeight: 700,
                letterSpacing: '-0.035em',
                lineHeight: 1.07,
                color: '#ffffff',
              }}
            >
              Built for offices, campuses, hospitality, and events.
            </h2>
            <p style={{ fontSize: 17, lineHeight: 1.55, color: '#a1a1a6', marginTop: 16, maxWidth: 540 }}>
              Scale clean drinking water across multiple floors or venues with dedicated route vans, unbranded
              boardroom bottle cases, automated empty-jar tracking, and consolidated GST invoicing.
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 16,
                marginTop: 28,
                maxWidth: 520,
              }}
            >
              {[
                { icon: ShieldCheck, title: 'Batch TDS Reports', sub: 'Lab quality logs for corporate compliance' },
                { icon: PackageCheck, title: 'Consolidated Billing', sub: 'Monthly GST invoices & credit terms' },
                { icon: Clock, title: 'SLA Time Windows', sub: 'Pre-office 7 AM – 9 AM floor replenishment' },
                { icon: Sparkles, title: 'Unbranded Presentation', sub: 'Clean minimalist bottles for guest rooms' },
              ].map((feat) => (
                <div key={feat.title} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <feat.icon size={18} color="#38bdf8" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#f5f5f7' }}>{feat.title}</div>
                    <div style={{ fontSize: 12.5, color: '#86868b', marginTop: 2 }}>{feat.sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form className="lp-pro-form-card" onSubmit={handleEnterpriseSubmit}>
            <div style={{ marginBottom: 4 }}>
              <h3 style={{ fontSize: 20, fontWeight: 700, color: '#ffffff', letterSpacing: '-0.02em' }}>
                Request Commercial Supply
              </h3>
              <p style={{ fontSize: 13, color: '#a1a1a6', marginTop: 3 }}>
                Get custom volume pricing or book an immediate bulk dispatch.
              </p>
            </div>

            {b2bSubmitted ? (
              <div
                style={{
                  padding: '22px 18px',
                  borderRadius: 18,
                  background: 'rgba(48, 209, 88, 0.14)',
                  border: '1px solid rgba(48, 209, 88, 0.3)',
                  textAlign: 'center',
                }}
              >
                <CheckCircle2 size={28} color="#30d158" style={{ margin: '0 auto 8px' }} />
                <div style={{ fontSize: 16, fontWeight: 600, color: '#ffffff' }}>Inquiry Logged</div>
                <p style={{ fontSize: 13, color: '#c7c7cc', marginTop: 4 }}>
                  Our commercial supply specialist will reach out to +91 {b2bPhone} with a tailored schedule.
                </p>
                <button
                  type="button"
                  className="btn btn-soft-blue btn-sm"
                  style={{ marginTop: 14 }}
                  onClick={() => {
                    setB2bSubmitted(false);
                    setOrderType('commercial');
                    if (totalBagUnits === 0) setBag({ '20l-jar': 10 });
                    setBagOpen(true);
                  }}
                >
                  Or Place Instant Commercial Order Now
                </button>
              </div>
            ) : (
              <>
                <input
                  className="lp-pro-input"
                  required
                  placeholder="Contact Person Name"
                  value={b2bName}
                  onChange={(e) => setB2bName(e.target.value)}
                />
                <input
                  className="lp-pro-input"
                  required
                  placeholder="Company / Hotel / Institution / Event Name"
                  value={b2bCompany}
                  onChange={(e) => setB2bCompany(e.target.value)}
                />
                <input
                  className="lp-pro-input"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  required
                  placeholder="10-Digit Mobile Number (+91)"
                  value={b2bPhone}
                  onChange={(e) => setB2bPhone(sanitizePhone(e.target.value))}
                />
                <select
                  className="lp-pro-input"
                  value={b2bVolume}
                  onChange={(e) => setB2bVolume(e.target.value)}
                  aria-label="Estimated Weekly Volume"
                >
                  <option value="20–50 Jars / Week" style={{ color: '#000' }}>
                    20–50 Jars / Week (Small Office / Café)
                  </option>
                  <option value="50–200 Jars / Week" style={{ color: '#000' }}>
                    50–200 Jars / Week (Tech Floor / Clinic / Restaurant)
                  </option>
                  <option value="200+ Jars / Week" style={{ color: '#000' }}>
                    200+ Jars / Week (Enterprise Campus / Hotel)
                  </option>
                  <option value="One-Time Event Bottle Cases" style={{ color: '#000' }}>
                    Event / Conference Bottle Cases (1L / 500ml / 300ml)
                  </option>
                </select>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '12px 20px', marginTop: 4 }}
                  disabled={b2bBusy || b2bPhone.length !== 10}
                >
                  {b2bBusy ? 'Submitting...' : 'Request Enterprise Callback'}
                </button>
              </>
            )}
          </form>
        </div>
      </section>

      {/* Live Order Tracker Section */}
      <section id="track" className="lp-section lp-section-alt">
        <div className="lp-container" style={{ maxWidth: 880 }}>
          <div style={{ textAlign: 'center', marginBottom: 28 }}>
            <h2 className="lp-section-title" style={{ fontSize: 'clamp(28px, 3.6vw, 42px)' }}>
              Track your delivery live.
            </h2>
            <p className="lp-section-sub" style={{ margin: '8px auto 0' }}>
              Enter your registered 10-digit mobile number to view real-time dispatch milestones and ETA.
            </p>
          </div>

          <div className="lp-track-card">
            <form
              className="lp-track-form"
              onSubmit={(e) => {
                e.preventDefault();
                void runOrderLookup(trackPhone, trackCode);
              }}
            >
              <div className="phone-input-wrap">
                <span className="phone-prefix">+91</span>
                <input
                  className="glass-input phone-input"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  placeholder="10-digit mobile number"
                  value={trackPhone}
                  onChange={(e) => setTrackPhone(sanitizePhone(e.target.value))}
                />
              </div>

              <input
                className="glass-input"
                placeholder="Order Code (optional, e.g. AQ-100001)"
                value={trackCode}
                onChange={(e) => setTrackCode(e.target.value)}
              />

              <button type="submit" className="btn btn-primary" disabled={trackBusy || trackPhone.length !== 10}>
                <Search size={15} />
                <span>{trackBusy ? 'Checking...' : 'Track Status'}</span>
              </button>
            </form>

            {trackError && (
              <p style={{ color: 'var(--accent-rose)', fontSize: 13.5, marginTop: 14 }}>{trackError}</p>
            )}

            {trackedOrders && (
              <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
                {trackedOrders.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '18px 12px', color: 'var(--text-secondary)', fontSize: 14 }}>
                    No matching orders found for +91 {trackPhone}.
                  </div>
                ) : (
                  trackedOrders.map((ord) => {
                    const activeIdx = TRACK_STEPS.findIndex((s) => s.key === ord.status);
                    return (
                      <div key={ord.order_code} className="glass-card" style={{ padding: 20 }}>
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 16, fontWeight: 700 }}>{ord.order_code}</span>
                              <span className={`pill pill-${ord.status}`}>{STATUS_LABELS[ord.status]}</span>
                            </div>
                            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                              {ord.can_count} × {ord.can_size} · ₹{ord.total_amount} ({ord.payment_mode.toUpperCase()})
                            </div>
                          </div>

                          <div style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                            <div>
                              Slot: <strong>{ord.preferred_date}</strong> · {ord.preferred_time}
                            </div>
                            {ord.eta_time && (
                              <div style={{ color: 'var(--accent-blue)', fontWeight: 600, marginTop: 2 }}>
                                Live ETA: {ord.eta_time}
                              </div>
                            )}
                            {ord.partner_name && (
                              <div style={{ marginTop: 2 }}>
                                Partner: {ord.partner_name}
                                {ord.partner_vehicle ? ` (${ord.partner_vehicle})` : ''}
                              </div>
                            )}
                          </div>
                        </div>

                        {ord.status !== 'cancelled' && ord.status !== 'failed' && (
                          <div className="lp-stepper-track">
                            {TRACK_STEPS.map((st, idx) => {
                              const stateClass =
                                idx < activeIdx ? 'done' : idx === activeIdx ? 'current' : '';
                              return (
                                <div key={st.key} className={`lp-step-node ${stateClass}`}>
                                  {st.label}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Apple.com-Style Minimal Directory Footer */}
      <footer className="lp-footer">
        <div className="lp-container">
          <p className="lp-footer-note">
            1. All packaged drinking water vessels undergo automated 10-stage RO + UV-C + Ozonation treatment and 70°C
            thermal jar sanitization prior to contactless sealing. Returnable 20 L and 10 L polycarbonate jars operate
            on a zero-label closed-loop exchange program. Same-day 2-hour delivery slots apply across active service
            pincodes.
          </p>

          <div className="lp-footer-cols">
            <div>
              <div className="lp-footer-heading">Shop & Lineup</div>
              <div className="lp-footer-links">
                <button
                  type="button"
                  className="lp-footer-link"
                  onClick={() => {
                    setFilter('returnable');
                    scrollToSection('lineup');
                  }}
                >
                  20 L & 10 L Returnable Jars
                </button>
                <button
                  type="button"
                  className="lp-footer-link"
                  onClick={() => {
                    setFilter('carry');
                    scrollToSection('lineup');
                  }}
                >
                  5 L Easy-Carry Jars
                </button>
                <button
                  type="button"
                  className="lp-footer-link"
                  onClick={() => {
                    setFilter('cases');
                    scrollToSection('lineup');
                  }}
                >
                  2 L, 1 L & 500 ml Cases
                </button>
              </div>
            </div>

            <div>
              <div className="lp-footer-heading">Quality & Plans</div>
              <div className="lp-footer-links">
                <button type="button" className="lp-footer-link" onClick={() => scrollToSection('purification')}>
                  10-Stage Purification
                </button>
                <button type="button" className="lp-footer-link" onClick={() => scrollToSection('subscriptions')}>
                  Auto-Refill Subscriptions
                </button>
                <button type="button" className="lp-footer-link" onClick={() => setZoneModalOpen(true)}>
                  Serviceable Areas
                </button>
              </div>
            </div>

            <div>
              <div className="lp-footer-heading">For Business</div>
              <div className="lp-footer-links">
                <button type="button" className="lp-footer-link" onClick={() => scrollToSection('enterprise')}>
                  Corporate & IT Campuses
                </button>
                <button type="button" className="lp-footer-link" onClick={() => scrollToSection('enterprise')}>
                  Hotels, Clinics & Events
                </button>
              </div>
            </div>

            <div>
              <div className="lp-footer-heading">Customer & Portals</div>
              <div className="lp-footer-links">
                <button type="button" className="lp-footer-link" onClick={() => scrollToSection('track')}>
                  Track Live Order
                </button>
                <button type="button" className="lp-footer-link" onClick={() => onNavigateRoute('/delivery')}>
                  Delivery Partner Portal
                </button>
                <button type="button" className="lp-footer-link" onClick={() => onNavigateRoute('/admin')}>
                  Owner Command Console
                </button>
              </div>
            </div>
          </div>

          <div className="lp-footer-bottom">
            <span>Copyright © {new Date().getFullYear()} Waters Pure Hydration Platform. All rights reserved.</span>
            <span>Zero-Brand Pure Packaging · Real-Time Dispatch</span>
          </div>
        </div>
      </footer>

      {/* Service Zone Picker Modal */}
      {zoneModalOpen &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setZoneModalOpen(false)}>
            <div
              className="glass-panel-strong modal-content"
              style={{ maxWidth: 480, padding: 24 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>Select Delivery Zone</h3>
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                    Choose your neighborhood for instant 2-hour slot availability
                  </p>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setZoneModalOpen(false)}>
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {zones.map((z) => {
                  const active = z.pincode === selectedZone.pincode && z.area === selectedZone.area;
                  return (
                    <button
                      key={`${z.area}-${z.pincode}`}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-glass'}`}
                      style={{ justifyContent: 'space-between' }}
                      onClick={() => {
                        setSelectedZone(z);
                        setZoneModalOpen(false);
                      }}
                    >
                      <span>{z.area}</span>
                      <span style={{ opacity: 0.75, fontSize: 11.5 }}>{z.pincode}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Auto-Refill Subscription Modal */}
      {subModalFreq &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setSubModalFreq(null)}>
            <form
              onSubmit={handleCreateSubscription}
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 500 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    Start {subModalFreq === 'daily' ? 'Daily' : subModalFreq === 'alternate' ? 'Alternate-Day' : 'Weekly'} Auto-Refill
                  </h3>
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                    Automated doorstep refills in {selectedZone.area} ({selectedZone.pincode})
                  </p>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setSubModalFreq(null)}>
                  <X size={16} />
                </button>
              </div>

              <div className="modal-sheet-body">
                <div className="modal-two-col">
                  <input
                    className="glass-input"
                    required
                    placeholder="Your Full Name"
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                  />
                  <div className="phone-input-wrap">
                    <span className="phone-prefix">+91</span>
                    <input
                      className="glass-input phone-input"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      placeholder="10-digit mobile"
                      value={subPhone}
                      onChange={(e) => setSubPhone(sanitizePhone(e.target.value))}
                    />
                  </div>
                </div>

                <div className="modal-two-one-col">
                  <AppleSelect<string>
                    value={subCanSize}
                    onChange={setSubCanSize}
                    ariaLabel="Container type"
                    options={products.map((p) => ({
                      value: p.canSize,
                      label: `${p.title} (₹${p.price})`,
                    }))}
                  />
                  <input
                    className="glass-input"
                    type="number"
                    min={1}
                    max={200}
                    required
                    placeholder="Qty"
                    value={subCanCount}
                    onChange={(e) => setSubCanCount(Math.max(1, Number(e.target.value)))}
                  />
                </div>

                <AppleSelect<string>
                  value={subSlot}
                  onChange={setSubSlot}
                  ariaLabel="Preferred delivery window"
                  options={DELIVERY_SLOTS}
                />

                <input
                  className="glass-input"
                  required
                  placeholder="Complete Door / Flat No. & Street Address"
                  value={subAddress}
                  onChange={(e) => setSubAddress(e.target.value)}
                />
              </div>

              <div className="modal-sheet-footer">
                <button type="button" className="btn btn-glass" onClick={() => setSubModalFreq(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={subBusy || subPhone.length !== 10}>
                  {subBusy ? 'Activating...' : 'Activate Auto-Refill'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Apple Slide-Over Bag & Instant Checkout Drawer */}
      {bagOpen &&
        createPortal(
          <div className="lp-drawer-backdrop" onClick={() => setBagOpen(false)}>
            <aside className="lp-drawer" onClick={(e) => e.stopPropagation()} aria-label="Order Bag and Checkout">
              <div className="lp-drawer-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <ShoppingBag size={18} color="var(--accent-blue)" />
                  <h3 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    {confirmedOrders.length > 0 ? 'Order Confirmed' : 'Your Water Bag'}
                  </h3>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setBagOpen(false)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>

              {confirmedOrders.length > 0 ? (
                <div className="lp-drawer-body" style={{ justifyContent: 'center', textAlign: 'center' }}>
                  <CheckCircle2 size={44} color="var(--accent-mint)" style={{ margin: '0 auto 6px' }} />
                  <h4 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.025em' }}>
                    Scheduled for Delivery.
                  </h4>
                  <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                    Your order has been dispatched to our live operations hub for <strong>{preferredDate}</strong> (
                    {preferredTime}).
                  </p>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8, textAlign: 'left' }}>
                    {confirmedOrders.map((c) => (
                      <div key={c.order_code} className="glass-card" style={{ padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                          <span>{c.order_code}</span>
                          <span>₹{c.total_amount}</span>
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                          {c.qty} × {c.title} · Invoice {c.invoice_number}
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginTop: 12, width: '100%' }}
                    onClick={() => {
                      setBagOpen(false);
                      scrollToSection('track');
                      void runOrderLookup(phone, confirmedOrders.length === 1 ? confirmedOrders[0].order_code : '');
                    }}
                  >
                    Track Live Status
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleCheckoutSubmit}
                  style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}
                >
                  <div className="lp-drawer-body">
                    {bagItems.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '32px 12px' }}>
                        <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 14 }}>
                          Your bag is empty. Choose a container size to start booking.
                        </p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                          {products.slice(0, 4).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="btn btn-soft-blue btn-sm"
                              onClick={() => updateBagQty(p.id, p.id === '20l-jar' ? 2 : 1)}
                            >
                              + {p.volumeBadge} ({p.unitCount} {p.unitLabel})
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Bag Line Items */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {bagItems.map(({ product, qty }) => (
                            <div
                              key={product.id}
                              className="glass-card"
                              style={{
                                padding: '10px 14px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 14, fontWeight: 600 }}>{product.title}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                  ₹{product.price} {product.priceUnit} · Subtotal ₹{product.price * qty}
                                </div>
                              </div>
                              <div className="lp-qty-stepper">
                                <button
                                  type="button"
                                  className="lp-qty-btn"
                                  onClick={() => updateBagQty(product.id, -1)}
                                >
                                  <Minus size={12} />
                                </button>
                                <span className="lp-qty-num">{qty}</span>
                                <button
                                  type="button"
                                  className="lp-qty-btn"
                                  onClick={() => updateBagQty(product.id, 1)}
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Quick Add More Sizes */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {products
                            .filter((p) => !bag[p.id])
                            .map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className="btn btn-glass btn-sm"
                                style={{ fontSize: 12, padding: '5px 11px' }}
                                onClick={() => updateBagQty(p.id, 1)}
                              >
                                + {p.volumeBadge}
                              </button>
                            ))}
                        </div>

                        <div
                          style={{
                            borderTop: '1px solid rgba(128,128,128,0.16)',
                            paddingTop: 12,
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: 8,
                          }}
                        >
                          <button
                            type="button"
                            className={`btn btn-sm ${orderType === 'home' ? 'btn-primary' : 'btn-glass'}`}
                            onClick={() => setOrderType('home')}
                          >
                            Home Delivery
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${orderType === 'commercial' ? 'btn-indigo' : 'btn-glass'}`}
                            onClick={() => setOrderType('commercial')}
                          >
                            Commercial / Office
                          </button>
                        </div>

                        <input
                          className="glass-input"
                          required
                          placeholder="Full Name"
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
                            placeholder="10-digit WhatsApp / Mobile"
                            value={phone}
                            onChange={(e) => setPhone(sanitizePhone(e.target.value))}
                          />
                        </div>

                        {orderType === 'commercial' && (
                          <input
                            className="glass-input"
                            required
                            placeholder="Company / Office / Venue Name"
                            value={businessName}
                            onChange={(e) => setBusinessName(e.target.value)}
                          />
                        )}

                        <input
                          className="glass-input"
                          required
                          placeholder="Door / Flat No., Building & Street Address"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                        />

                        <div className="modal-two-col">
                          <input
                            className="glass-input"
                            required
                            placeholder="Area / Locality"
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

                        <div className="modal-two-col">
                          <input
                            className="glass-input"
                            type="date"
                            value={preferredDate}
                            onChange={(e) => setPreferredDate(e.target.value)}
                          />
                          <AppleSelect<string>
                            value={paymentMode}
                            onChange={setPaymentMode}
                            ariaLabel="Payment method"
                            options={[
                              { value: 'upi', label: 'UPI on Delivery / Instant' },
                              { value: 'cod', label: 'Cash on Delivery (COD)' },
                              { value: 'wallet', label: 'Prepaid Wallet' },
                            ]}
                          />
                        </div>

                        <AppleSelect<string>
                          value={preferredTime}
                          onChange={setPreferredTime}
                          ariaLabel="Preferred 2-hour slot"
                          options={DELIVERY_SLOTS}
                        />
                      </>
                    )}
                  </div>

                  {bagItems.length > 0 && (
                    <div className="lp-drawer-footer">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: 12,
                        }}
                      >
                        <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                          Total ({totalBagUnits} {totalBagUnits === 1 ? 'unit' : 'units'} · Free Delivery)
                        </span>
                        <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.025em' }}>
                          ₹{totalBagAmount}
                        </span>
                      </div>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        style={{ width: '100%', padding: '13px 20px', fontSize: 15 }}
                        disabled={checkoutBusy || phone.length !== 10}
                      >
                        {checkoutBusy ? 'Confirming Order...' : `Place Order · ₹${totalBagAmount}`}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </aside>
          </div>,
          document.body
        )}

      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={16} color="#4ade80" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
