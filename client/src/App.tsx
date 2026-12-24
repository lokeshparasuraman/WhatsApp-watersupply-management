import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from './api';
import { useRealtimeEvent } from './realtime';
import type { OrderStats } from './types';
import { Navbar, type ActiveTab, type NavNavigateOptions } from './components/Navbar';
import { OwnerDashboard } from './components/OwnerDashboard';
import { RevenuePage } from './components/RevenuePage';
import { InventoryHub } from './components/InventoryHub';
import { IntelligenceHub } from './components/IntelligenceHub';
import { LedgerCrmHub } from './components/LedgerCrmHub';
import { DeliveryDashboard } from './components/DeliveryDashboard';
import { AlertsPanel } from './components/AlertsPanel';
import { DeliveryPortal } from './components/DeliveryPortal';
import { LandingPage } from './components/LandingPage';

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
    return <DeliveryPortal onNavigateRoute={navigateRoute} />;
  }

  if (
    normalized.startsWith('/admin') ||
    normalized.startsWith('/dashboard') ||
    normalized.startsWith('/owner') ||
    normalized.startsWith('/console')
  ) {
    return <OwnerApp onNavigateRoute={navigateRoute} />;
  }

  // Default deployed homepage (/): Apple-style customer & business landing page
  return <LandingPage onNavigateRoute={navigateRoute} />;
}

function OwnerApp({ onNavigateRoute }: { onNavigateRoute: (path: string) => void }) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('owner');
  const [subTab, setSubTab] = useState<string | undefined>(undefined);
  const [navNonce, setNavNonce] = useState(0);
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
      setNavNonce((n) => n + 1);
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
      />

      <main className="page-container">
        <div key={`${activeTab}-${navNonce}`} className="apple-view-fade">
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
        </div>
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
