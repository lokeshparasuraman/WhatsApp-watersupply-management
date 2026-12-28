import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { api } from '../api';
import { useTheme } from '../hooks/useTheme';

export interface AdminProfile {
  id: number;
  username: string;
  displayName: string;
}

interface AdminLoginProps {
  configured: boolean;
  onAuthenticated: (token: string, admin: AdminProfile) => void;
  onBackHome: () => void;
}

export function AdminLogin({ configured, onAuthenticated, onBackHome }: AdminLoginProps) {
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!configured && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (configured) {
        const res = await api.adminLogin({ username: username.trim(), password });
        onAuthenticated(res.token, res.admin);
      } else {
        const res = await api.adminSetup({
          username: username.trim(),
          password,
          displayName: displayName.trim() || 'Owner',
        });
        onAuthenticated(res.token, res.admin);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="delivery-auth-shell">
      <div className="glass-panel-strong delivery-auth-card apple-view-fade" style={{ position: 'relative' }}>
        <button
          type="button"
          className="apple-nav-icon-btn"
          style={{ position: 'absolute', top: 18, left: 18, padding: '6px 10px', gap: 5, fontSize: 12.5, color: 'var(--text-secondary)' }}
          onClick={onBackHome}
        >
          <ArrowLeft size={14} strokeWidth={1.8} />
          <span>Home</span>
        </button>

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

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 18, marginBottom: 24 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #0071e3 0%, #38bdf8 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 10px 24px rgba(0, 113, 227, 0.25)',
              marginBottom: 14,
            }}
          >
            <ShieldCheck size={24} />
          </div>

          <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em' }}>
            {configured ? 'Admin Sign In' : 'Create Admin Account'}
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 6, maxWidth: 320 }}>
            {configured
              ? 'Authorized access only. Credentials are verified using salted PBKDF2-SHA512 hashing.'
              : 'Set up your encrypted owner credentials for /admin access.'}
          </p>
        </div>

        {error && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(225, 29, 72, 0.1)',
              border: '1px solid rgba(225, 29, 72, 0.25)',
              color: 'var(--accent-rose)',
              fontSize: 13,
              fontWeight: 500,
              marginBottom: 14,
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!configured && (
            <div className="field-group">
              <label className="field-label">Display Name</label>
              <input
                className="glass-input"
                placeholder="e.g. Owner"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          <div className="field-group">
            <label className="field-label">Admin Username / Email</label>
            <div style={{ position: 'relative' }}>
              <User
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
                className="glass-input"
                style={{ width: '100%', paddingLeft: 38 }}
                required
                minLength={3}
                autoComplete="username"
                placeholder="Enter username or email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Password</label>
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
                className="glass-input"
                style={{ width: '100%', paddingLeft: 38, paddingRight: 40 }}
                type={showPassword ? 'text' : 'password'}
                required
                minLength={configured ? 1 : 8}
                autoComplete={configured ? 'current-password' : 'new-password'}
                placeholder={configured ? 'Enter password' : 'Minimum 8 characters'}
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
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                  padding: 4,
                  zIndex: 2,
                }}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {!configured && (
            <div className="field-group">
              <label className="field-label">Confirm Password</label>
              <input
                className="glass-input"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', padding: '12px 18px', marginTop: 6 }}
            disabled={busy}
          >
            {busy ? (configured ? 'Signing In...' : 'Creating Account...') : configured ? 'Sign In' : 'Create & Enter Admin'}
          </button>
        </form>
      </div>
    </div>
  );
}
