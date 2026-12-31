import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from './api';
import { useRealtimeEvent } from './realtime';
import type { OrderStats } from './types';
import { Navbar, type ActiveTab, type NavNavigateOptions } from './components/Navbar';
import type { AdminProfile } from './components/AdminLogin';

const OwnerDashboard = lazy(() =>
  import('./components/OwnerDashboard').then((m) => ({ default: m.OwnerDashboard }))
);
const RevenuePage = lazy(() =>
  import('./components/RevenuePage').then((m) => ({ default: m.RevenuePage }))
);
const InventoryHub = lazy(() =>
  import('./components/InventoryHub').then((m) => ({ default: m.InventoryHub }))
);
const IntelligenceHub = lazy(() =>
  import('./components/IntelligenceHub').then((m) => ({ default: m.IntelligenceHub }))
);
const LedgerCrmHub = lazy(() =>
  import('./components/LedgerCrmHub').then((m) => ({ default: m.LedgerCrmHub }))
);
const DeliveryDashboard = lazy(() =>
  import('./components/DeliveryDashboard').then((m) => ({ default: m.DeliveryDashboard }))
);
const AlertsPanel = lazy(() =>
  import('./components/AlertsPanel').then((m) => ({ default: m.AlertsPanel }))
);
const ChatbotEditorPanel = lazy(() =>
  import('./components/ChatbotEditorPanel').then((m) => ({ default: m.ChatbotEditorPanel }))
);
const DeliveryPortal = lazy(() =>
  import('./components/DeliveryPortal').then((m) => ({ default: m.DeliveryPortal }))
);
const LandingPage = lazy(() =>
  import('./components/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const AdminLogin = lazy(() =>
  import('./components/AdminLogin').then((m) => ({ default: m.AdminLogin }))
);

function RouteFallback() {
  return (
    <div className="delivery-auth-shell">
      <div className="glass-panel-strong delivery-auth-card" style={{ textAlign: 'center', padding: 36 }}>
        <div style={{ fontSize: 14.5, color: 'var(--text-secondary)' }}>Loading...</div>
      </div>
    </div>
  );
}

const ADMIN_TOKEN_KEY = 'waters_admin_token';

function resolveCurrentPath(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname || '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(resolveCurrentPath);

  useEffect(() => {
    const onPopState = () => setPathname(resolveCurrentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateRoute = useCallback((nextPath: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const normalized = pathname.toLowerCase();

  if (normalized.startsWith('/delivery')) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <DeliveryPortal onNavigateRoute={navigateRoute} />
      </Suspense>
    );
  }

  // Strictly accessible via /admin URL only
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return <AdminGate onNavigateRoute={navigateRoute} />;
  }

  // Default homepage (/): Public customer & business storefront
  return (
    <Suspense fallback={<RouteFallback />}>
      <LandingPage onNavigateRoute={navigateRoute} />
    </Suspense>
  );
}

function AdminGate({ onNavigateRoute }: { onNavigateRoute: (path: string) => void }) {
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [admin, setAdmin] = useState<AdminProfile | null>(null);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const status = await api.getAdminAuthStatus();
        if (cancelled) return;
        setConfigured(status.configured);

        const savedToken = localStorage.getItem(ADMIN_TOKEN_KEY);
        if (status.configured && savedToken) {
          try {
            const me = await api.getAdminMe(savedToken);
            if (!cancelled) setAdmin(me.admin);
          } catch {
            localStorage.removeItem(ADMIN_TOKEN_KEY);
          }
        }
      } catch {
        // Keep login screen visible on transient network error
      } finally {
        if (!cancelled) setChecking(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAuthenticated = useCallback((token: string, profile: AdminProfile) => {
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
    setConfigured(true);
    setAdmin(profile);
  }, []);

  const handleLogout = useCallback(async () => {
    const token = localStorage.getItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setAdmin(null);
    if (token) {
      try {
        await api.adminLogout(token);
      } catch {
        // ignore
      }
    }
  }, []);

  if (checking) {
    return (
      <div className="delivery-auth-shell">
        <div className="glass-panel-strong delivery-auth-card" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontSize: 14.5, color: 'var(--text-secondary)' }}>Verifying secure session...</div>
        </div>
      </div>
    );
  }

  if (!admin) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <AdminLogin
          configured={configured}
          onAuthenticated={handleAuthenticated}
          onBackHome={() => onNavigateRoute('/')}
        />
      </Suspense>
    );
  }

  return <OwnerApp onNavigateRoute={onNavigateRoute} onLogout={handleLogout} />;
}

function OwnerApp({
  onNavigateRoute,
  onLogout,
}: {
  onNavigateRoute: (path: string) => void;
  onLogout: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('owner');
  const [subTab, setSubTab] = useState<string | undefined>(undefined);
  const [openAlerts, setOpenAlerts] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshAlertBadge = useCallback(async () => {
    try {
      const stats = await api.getStats();
      setOpenAlerts(Number(stats.openAlerts || 0));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshAlertBadge();
  }, [refreshAlertBadge]);

  useRealtimeEvent('AlertChanged', () => {
    void refreshAlertBadge();
  });

  const handleStatsUpdated = useCallback((stats: OrderStats) => {
    setOpenAlerts(Number(stats.openAlerts || 0));
  }, []);

  const handleNavigate = useCallback(
    (opts: NavNavigateOptions) => {
      if (opts.subTab === 'open_portal') {
        onNavigateRoute('/delivery');
        return;
      }
      if (opts.subTab === 'open_storefront') {
        onNavigateRoute('/');
        return;
      }
      setActiveTab(opts.tab);
      setSubTab(opts.subTab);
    },
    [onNavigateRoute]
  );

  return (
    <>
      <Navbar
        activeTab={activeTab}
        onNavigate={handleNavigate}
        openAlerts={openAlerts}
        onOpenStorefront={() => onNavigateRoute('/')}
        onLogout={onLogout}
      />

      <main className="page-container">
        <Suspense fallback={<RouteFallback />}>
          <div key={activeTab} className="apple-view-fade">
            {activeTab === 'owner' && (
              <OwnerDashboard
                initialSubTab={subTab}
                onNotify={notify}
                onStatsUpdated={handleStatsUpdated}
                onOpenClusterDispatch={() => handleNavigate({ tab: 'intelligence', subTab: 'clusters' })}
              />
            )}
            {activeTab === 'revenue' && <RevenuePage initialPeriod={subTab} onNotify={notify} />}
            {activeTab === 'inventory' && (
              <InventoryHub initialSubTab={subTab} onNotify={notify} />
            )}
            {activeTab === 'intelligence' && (
              <IntelligenceHub initialSubTab={subTab} onNotify={notify} />
            )}
            {activeTab === 'ledger' && (
              <LedgerCrmHub initialSubTab={subTab} onNotify={notify} />
            )}
            {activeTab === 'delivery' && <DeliveryDashboard initialSubTab={subTab} onNotify={notify} />}
            {activeTab === 'alerts' && (
              <AlertsPanel onNotify={notify} onAlertsChanged={refreshAlertBadge} />
            )}
            {activeTab === 'chatbot' && (
              <ChatbotEditorPanel initialSubTab={subTab} onNotify={notify} />
            )}
          </div>
        </Suspense>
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
