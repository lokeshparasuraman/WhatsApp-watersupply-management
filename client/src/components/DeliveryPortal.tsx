import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCircle2, ChevronRight, Droplets, Eye, EyeOff, KeyRound, Lock, LogOut, Moon, Phone, ShieldCheck, Sun, X } from 'lucide-react';
import { api } from '../api';
import type { DeliveryAgent } from '../types';
import { DeliveryDashboard, type DeliveryFilterTab } from './DeliveryDashboard';
import { useScrollLock } from '../hooks/useScrollLock';
import { useTheme } from '../hooks/useTheme';

const TOKEN_STORAGE_KEY = 'waters_delivery_token';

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
      { label: 'Start Delivery Map', filter: 'route_map' },
      { label: 'All Assigned Orders', filter: 'all' },
    ],
  },
  {
    id: 'route_map',
    label: 'Route Map',
    eyebrow: 'Turn-by-Turn Stops',
    links: [
      { label: 'Live Route Map', filter: 'route_map' },
      { label: 'Pending Stops', filter: 'pending' },
    ],
  },
  {
    id: 'postponed',
    label: 'Postponed',
    eyebrow: 'Rescheduled',
    links: [
      { label: 'Postponed Deliveries', filter: 'postponed' },
      { label: 'Back to Pending', filter: 'pending' },
    ],
  },
  {
    id: 'all',
    label: 'All Stops',
    eyebrow: 'Full Schedule',
    links: [
      { label: 'All Assigned Deliveries', filter: 'all' },
      { label: 'Pending Stops', filter: 'pending' },
      { label: 'Route Map', filter: 'route_map' },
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

export function DeliveryPortal({ onNavigateRoute }: { onNavigateRoute?: (path: string) => void } = {}) {
  const { theme, toggleTheme } = useTheme();
  const [agent, setAgent] = useState<DeliveryAgent | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [filterTab, setFilterTab] = useState<DeliveryFilterTab>('pending');
  const [hoveredNav, setHoveredNav] = useState<DeliveryFilterTab | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loginMode, setLoginMode] = useState<'otp' | 'password'>('otp');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agentPreviewName, setAgentPreviewName] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendTimer, setResendTimer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useScrollLock(Boolean(agent) && mobileMenuOpen);

  useEffect(() => {
    const clearHover = () => setHoveredNav(null);
    const onResize = () => {
      if (window.innerWidth > 820) setMobileMenuOpen(false);
    };
    window.addEventListener('blur', clearHover);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', clearHover);
    return () => {
      window.removeEventListener('blur', clearHover);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', clearHover);
    };
  }, []);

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

  const handlePhoneInput = (raw: string) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    setPhone(digits.slice(0, 10));
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const digits = phone.replace(/\D/g, '');
    const tenDigits = digits.length > 10 && digits.startsWith('91') ? digits.slice(2, 12) : digits.slice(0, 10);
    if (tenDigits.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.requestAgentOtp(tenDigits);
      setPhone(tenDigits);
      setAgentPreviewName(res.agentName);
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

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.loginAgentPassword(`+91${phone}`, password);
      localStorage.setItem(TOKEN_STORAGE_KEY, res.token);
      setAgent(res.agent);
      setPassword('');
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

  // Authenticated view with top navigation bar and dropdown menu for delivery partners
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
              <span>Waters</span>
            </button>

            {/* Desktop centered navigation links */}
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
              <button
                type="button"
                role="menuitem"
                className="apple-nav-link apple-nav-icon-btn"
                onMouseEnter={() => setHoveredNav(null)}
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              >
                {theme === 'dark' ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
              </button>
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
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{agent.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{agent.vehicle_info}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{agent.phone}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Full-screen slide-down mobile menu for delivery partners */}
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

                  <div className="apple-fs-eyebrow" style={{ marginTop: 26 }}>
                    Appearance
                  </div>
                  <button
                    type="button"
                    className="apple-fs-item"
                    style={{
                      fontSize: 21,
                      transitionDelay: mobileMenuOpen ? `${60 + DRIVER_NAV.length * 35}ms` : '0ms',
                    }}
                    onClick={toggleTheme}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      {theme === 'dark' ? <Sun size={19} strokeWidth={1.75} /> : <Moon size={19} strokeWidth={1.75} />}
                      <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                    </span>
                  </button>

                  <div className="apple-fs-eyebrow" style={{ marginTop: 20 }}>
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

  // Sign-in screen (WhatsApp OTP or password)
  return (
    <div className="delivery-auth-shell">
      <div className="glass-panel-strong delivery-auth-card apple-view-fade" style={{ position: 'relative' }}>
        {onNavigateRoute && (
          <button
            type="button"
            className="apple-nav-icon-btn"
            style={{ position: 'absolute', top: 18, left: 18, padding: '6px 10px', gap: 5, fontSize: 12.5, color: 'var(--text-secondary)' }}
            onClick={() => onNavigateRoute('/')}
          >
            <ArrowLeft size={14} strokeWidth={1.8} />
            <span>Home</span>
          </button>
        )}
        <button
          type="button"
          className="apple-nav-icon-btn"
          style={{ position: 'absolute', top: 18, right: 18, padding: '6px 10px', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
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
            {loginMode === 'password'
              ? 'Sign in with your registered mobile number and password.'
              : step === 'phone'
                ? 'Enter your registered mobile number to receive a 6-digit OTP on WhatsApp.'
                : `Enter the 6-digit OTP sent to ${phone} (${agentPreviewName}).`}
          </p>
        </div>

        {/* Clean 2-Way Auth Mode Toggle */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 6,
            padding: 4,
            borderRadius: 999,
            background: 'rgba(15, 35, 66, 0.06)',
            marginBottom: 16,
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${loginMode === 'otp' ? 'btn-primary' : ''}`}
            style={{
              background: loginMode === 'otp' ? undefined : 'transparent',
              color: loginMode === 'otp' ? '#fff' : 'var(--text-secondary)',
              boxShadow: 'none',
            }}
            onClick={() => {
              setLoginMode('otp');
              setError(null);
            }}
          >
            WhatsApp OTP
          </button>
          <button
            type="button"
            className={`btn btn-sm ${loginMode === 'password' ? 'btn-primary' : ''}`}
            style={{
              background: loginMode === 'password' ? undefined : 'transparent',
              color: loginMode === 'password' ? '#fff' : 'var(--text-secondary)',
              boxShadow: 'none',
            }}
            onClick={() => {
              setLoginMode('password');
              setError(null);
            }}
          >
            Password
          </button>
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

        {loginMode === 'password' ? (
          <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="phone-input-wrap">
              <span className="phone-prefix" style={{ gap: 5 }}>
                <Phone size={14} />
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                required
                className="glass-input"
                style={{ width: '100%', paddingLeft: 78, paddingTop: 13, paddingBottom: 13, fontSize: 15 }}
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => handlePhoneInput(e.target.value)}
              />
            </div>

            <div style={{ position: 'relative' }}>
              <Lock
                size={15}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                className="glass-input"
                style={{ width: '100%', paddingLeft: 38, paddingRight: 42, paddingTop: 13, paddingBottom: 13, fontSize: 15 }}
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  display: 'inline-flex',
                  padding: 4,
                }}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 20px', fontSize: 15, marginTop: 2 }}
              disabled={busy || phone.length !== 10 || !password}
            >
              <ShieldCheck size={16} />
              {busy ? 'Signing In...' : 'Sign In with Password'}
            </button>
          </form>
        ) : step === 'phone' ? (
          <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="phone-input-wrap">
              <span className="phone-prefix" style={{ gap: 5 }}>
                <Phone size={14} />
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                required
                className="glass-input"
                style={{ width: '100%', paddingLeft: 78, paddingTop: 13, paddingBottom: 13, fontSize: 15 }}
                placeholder="10-digit mobile number"
                title="Enter a valid 10-digit mobile number"
                value={phone}
                onChange={(e) => handlePhoneInput(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 20px', fontSize: 15 }}
              disabled={busy || phone.length !== 10}
            >
              <KeyRound size={16} />
              {busy ? 'Sending OTP...' : 'Send OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
