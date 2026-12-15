import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCircle2, ChevronRight, Droplets, KeyRound, LogOut, Phone, ShieldCheck, X } from 'lucide-react';
import { api } from '../api';
import type { DeliveryAgent } from '../types';
import { DeliveryDashboard, type DeliveryFilterTab } from './DeliveryDashboard';

const TOKEN_STORAGE_KEY = 'shakthi_delivery_token';

const DEMO_PARTNERS = [
  { name: 'Arjun Kumar', phone: '+919845011101' },
  { name: 'Karthik Reddy', phone: '+919845011102' },
  { name: 'Suresh Gowda', phone: '+919845011103' },
  { name: 'Manoj Nair', phone: '+919845011104' },
  { name: 'Deepak Sharma', phone: '+919845011105' },
];

interface DriverNavItem {
  id: DeliveryFilterTab;
  label: string;
  eyebrow: string;
  links: Array<{ label: string; filter: DeliveryFilterTab }>;
}

const DRIVER_NAV: DriverNavItem[] = [
  {
    id: 'pending',
    label: 'Pending',
    eyebrow: 'Active Route',
    links: [
      { label: 'Pending Stops Today', filter: 'pending' },
      { label: 'All Assigned Orders', filter: 'all' },
    ],
  },
  {
    id: 'all',
    label: 'All Stops',
    eyebrow: 'Full Schedule',
    links: [
      { label: 'All Assigned Deliveries', filter: 'all' },
      { label: 'Pending Stops', filter: 'pending' },
      { label: 'Delivered Today', filter: 'delivered' },
    ],
  },
  {
    id: 'delivered',
    label: 'Delivered',
    eyebrow: 'Completed',
    links: [
      { label: 'Completed Deliveries', filter: 'delivered' },
      { label: 'Back to Pending Route', filter: 'pending' },
    ],
  },
];

export function DeliveryPortal() {
  const [agent, setAgent] = useState<DeliveryAgent | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [filterTab, setFilterTab] = useState<DeliveryFilterTab>('pending');
  const [hoveredNav, setHoveredNav] = useState<DeliveryFilterTab | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('+919845011101');
  const [agentPreviewName, setAgentPreviewName] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setTimeout(() => setResendTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendTimer]);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setCheckingSession(false);
      return;
    }
    api
      .getAgentMe(token)
      .then((res) => setAgent(res.agent))
      .catch(() => localStorage.removeItem(TOKEN_STORAGE_KEY))
      .finally(() => setCheckingSession(false));
  }, []);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.requestAgentOtp(phone);
      setPhone(res.phone);
      setAgentPreviewName(res.agentName);
      setDevOtpHint(res.devOtp || null);
      setOtpDigits(['', '', '', '', '', '']);
      setStep('otp');
      setResendTimer(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      chars.forEach((c, i) => {
        next[i] = c;
      });
      setOtpDigits(next);
      otpRefs.current[Math.min(5, chars.length)]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[index] = cleaned;
    setOtpDigits(next);
    if (index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    if (code.length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyAgentOtp(phone, code);
      localStorage.setItem(TOKEN_STORAGE_KEY, res.token);
      setAgent(res.agent);
      setToast(`Welcome back, ${res.agent.name}!`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (token) {
      await api.logoutAgent(token).catch(() => {});
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
    setAgent(null);
    setMobileMenuOpen(false);
    setHoveredNav(null);
    setStep('phone');
    setOtpDigits(['', '', '', '', '', '']);
    setDevOtpHint(null);
  };

  if (checkingSession) {
    return (
      <div className="delivery-auth-shell">
        <div className="glass-panel-strong delivery-auth-card" style={{ textAlign: 'center', padding: 48 }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: 15 }}>Restoring your delivery session...</div>
        </div>
      </div>
    );
  }

  // AUTHENTICATED VIEW — APPLE.COM GLOBAL NAVBAR + CURTAIN MENU FOR DELIVERY PARTNER
  if (agent) {
    const hoveredConfig = DRIVER_NAV.find((n) => n.id === hoveredNav) ?? null;
    const curtainOpen = hoveredConfig !== null;

    const selectFilter = (next: DeliveryFilterTab) => {
      setFilterTab(next);
      setHoveredNav(null);
      setMobileMenuOpen(false);
    };

    return (
      <>
        <div
          className={`apple-curtain-backdrop ${curtainOpen ? 'open' : ''}`}
          onMouseEnter={() => setHoveredNav(null)}
          onClick={() => setHoveredNav(null)}
          aria-hidden="true"
        />

        <header
          className={`apple-globalnav-wrap ${curtainOpen ? 'curtain-open' : ''}`}
          onMouseLeave={() => setHoveredNav(null)}
        >
          <nav className="apple-globalnav" aria-label="Delivery partner navigation">
            <button
              type="button"
              className="apple-brand"
              onClick={() => selectFilter('pending')}
              onMouseEnter={() => setHoveredNav(null)}
            >
              <span className="apple-brand-icon">
                <Droplets size={15} />
              </span>
              <span>Shakthi Waters</span>
            </button>

            {/* Desktop Apple-style minimal centered links */}
            <div className="apple-nav-items" role="menubar">
              {DRIVER_NAV.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={`apple-nav-link ${filterTab === item.id ? 'active' : ''} ${hoveredNav === item.id ? 'hovered' : ''}`}
                  onMouseEnter={() => setHoveredNav(item.id)}
                  onClick={() => selectFilter(item.id)}
                >
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="apple-nav-actions" onMouseEnter={() => setHoveredNav(null)}>
              <button
                type="button"
                className="apple-lang-btn nav-right-desktop"
                style={{ whiteSpace: 'nowrap' }}
                onClick={handleLogout}
              >
                <LogOut size={13} />
                <span>Sign Out</span>
              </button>

              <button
                type="button"
                className={`apple-hamburger ${mobileMenuOpen ? 'open' : ''}`}
                aria-label="Toggle delivery menu"
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
              >
                <span className="apple-hamburger-line top" />
                <span className="apple-hamburger-line bottom" />
              </button>
            </div>
          </nav>

          {/* Desktop Frosted Mega-Menu Curtain */}
          <div className={`apple-megamenu-curtain ${curtainOpen ? 'open' : ''}`} aria-hidden={!curtainOpen}>
            <div className="apple-megamenu-inner">
              {hoveredConfig && (
                <div key={hoveredConfig.id} className="apple-megamenu-grid">
                  <div className="apple-megamenu-col primary">
                    <div className="apple-megamenu-eyebrow">{hoveredConfig.eyebrow}</div>
                    {hoveredConfig.links.map((link, idx) => (
                      <button
                        key={link.label}
                        type="button"
                        className="apple-megamenu-primary-link"
                        style={{ animationDelay: `${idx * 35}ms` }}
                        onClick={() => selectFilter(link.filter)}
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                  <div className="apple-megamenu-col">
                    <div className="apple-megamenu-eyebrow">Partner Details</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#1d1d1f' }}>{agent.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{agent.vehicle_info}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{agent.phone}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Apple.com Full-Screen Roll-Down Curtain Mobile Menu for Delivery Partner */}
          {createPortal(
            <div className={`apple-fs-menu ${mobileMenuOpen ? 'open' : ''}`} aria-hidden={!mobileMenuOpen}>
              <div className="apple-fs-menu-topbar">
                <span />
                <button
                  type="button"
                  className="apple-fs-close-btn"
                  aria-label="Close delivery menu"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <X size={21} strokeWidth={1.7} />
                </button>
              </div>

              <div className="apple-fs-viewport">
                <div className="apple-fs-pane" style={{ width: '100%' }}>
                  <div className="apple-fs-eyebrow" style={{ marginTop: 0 }}>
                    {agent.name} · {agent.vehicle_info}
                  </div>
                  {DRIVER_NAV.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`apple-fs-item ${filterTab === item.id ? 'active' : ''}`}
                      style={{ transitionDelay: mobileMenuOpen ? `${60 + idx * 35}ms` : '0ms' }}
                      onClick={() => selectFilter(item.id)}
                    >
                      <span>{item.label}</span>
                      <ChevronRight size={20} className="apple-fs-chevron" />
                    </button>
                  ))}

                  <div className="apple-fs-eyebrow" style={{ marginTop: 28 }}>
                    Account
                  </div>
                  <button
                    type="button"
                    className="apple-fs-item"
                    style={{
                      color: '#e11d48',
                      fontSize: 22,
                      transitionDelay: mobileMenuOpen ? `${60 + DRIVER_NAV.length * 35}ms` : '0ms',
                    }}
                    onClick={handleLogout}
                  >
                    <span>Sign Out</span>
                    <LogOut size={19} />
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
        </header>

        <main className="page-container apple-view-fade">
          <DeliveryDashboard
            lockedAgent={agent}
            filterTab={filterTab}
            onFilterTabChange={setFilterTab}
            onNotify={setToast}
          />
        </main>

        {toast && (
          <div className="toast" role="status">
            <CheckCircle2 size={16} color="#4ade80" />
            <span>{toast}</span>
          </div>
        )}
      </>
    );
  }

  // LOGIN SCREEN — APPLE LIQUID GLASS PHONE + OTP SIGN-IN
  return (
    <div className="delivery-auth-shell">
      <div className="glass-panel-strong delivery-auth-card apple-view-fade">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: 26 }}>
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: 18,
              background: 'linear-gradient(135deg, #0071e3 0%, #38bdf8 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 12px 28px rgba(0, 113, 227, 0.28)',
              marginBottom: 16,
            }}
          >
            <Droplets size={26} />
          </div>

          <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.03em' }}>
            Delivery Partner Sign In
          </h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6, maxWidth: 320 }}>
            {step === 'phone'
              ? 'Enter your registered mobile number to receive a 6-digit OTP on WhatsApp.'
              : `Enter the 6-digit OTP sent to ${phone} (${agentPreviewName}).`}
          </p>
        </div>

        {error && (
          <div
            style={{
              padding: '11px 14px',
              borderRadius: 14,
              background: 'rgba(244, 63, 94, 0.12)',
              color: '#be123c',
              fontSize: 13,
              fontWeight: 500,
              marginBottom: 16,
              textAlign: 'center',
            }}
          >
            {error}
          </div>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ position: 'relative' }}>
              <Phone
                size={16}
                style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              />
              <input
                type="tel"
                required
                className="glass-input"
                style={{ width: '100%', paddingLeft: 44, paddingTop: 13, paddingBottom: 13, fontSize: 15 }}
                placeholder="+91 98450 11101"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 20px', fontSize: 15 }}
              disabled={busy}
            >
              <KeyRound size={16} />
              {busy ? 'Sending OTP...' : 'Send OTP'}
            </button>

            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 8 }}>
                Quick-fill registered delivery partner (Demo):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                {DEMO_PARTNERS.map((p) => (
                  <button
                    key={p.phone}
                    type="button"
                    className="btn btn-glass btn-sm"
                    style={{ fontSize: 12, padding: '5px 11px' }}
                    onClick={() => setPhone(p.phone)}
                  >
                    {p.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {devOtpHint && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 14,
                  background: 'rgba(0, 113, 227, 0.1)',
                  color: '#005bb5',
                  fontSize: 13,
                  textAlign: 'center',
                }}
              >
                Sandbox WhatsApp OTP: <strong style={{ letterSpacing: '0.14em', fontSize: 15 }}>{devOtpHint}</strong>
              </div>
            )}

            <div className="otp-grid">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="otp-box"
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  aria-label={`OTP digit ${idx + 1}`}
                />
              ))}
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 20px', fontSize: 15 }}
              disabled={busy || otpDigits.join('').length !== 6}
            >
              <ShieldCheck size={17} />
              {busy ? 'Verifying...' : 'Verify & Sign In'}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => {
                  setStep('phone');
                  setError(null);
                }}
              >
                <ArrowLeft size={14} />
                Change Number
              </button>

              <button
                type="button"
                className="btn btn-soft-blue btn-sm"
                disabled={resendTimer > 0 || busy}
                onClick={() => handleRequestOtp()}
              >
                {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
