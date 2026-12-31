import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Droplets, LogOut, Moon, Store, Sun, X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';
import { BrandLogo } from './BrandLogo';
import { useTheme } from '../hooks/useTheme';

export type ActiveTab = 'owner' | 'revenue' | 'inventory' | 'intelligence' | 'ledger' | 'delivery' | 'alerts' | 'chatbot';

export interface NavNavigateOptions {
  tab: ActiveTab;
  subTab?: string;
}

interface NavbarProps {
  activeTab: ActiveTab;
  onNavigate: (opts: NavNavigateOptions) => void;
  openAlerts: number;
  onOpenStorefront?: () => void;
  onLogout?: () => void;
}

interface MegaMenuColumn {
  eyebrow: string;
  links: Array<{ label: string; tab: ActiveTab; subTab?: string }>;
}

interface NavItemConfig {
  id: ActiveTab;
  label: string;
  columns: MegaMenuColumn[];
}

const NAV_CONFIG: NavItemConfig[] = [
  {
    id: 'owner',
    label: 'Orders',
    columns: [
      {
        eyebrow: 'Explore Orders',
        links: [
          { label: 'Active Now', tab: 'owner', subTab: 'active' },
          { label: 'All Orders', tab: 'owner', subTab: 'all' },
          { label: 'Home Orders', tab: 'owner', subTab: 'home' },
          { label: 'Commercial Orders', tab: 'owner', subTab: 'commercial' },
        ],
      },
      {
        eyebrow: 'Order Queues',
        links: [
          { label: 'Unassigned Orders', tab: 'owner', subTab: 'unassigned' },
          { label: 'Assigned Orders', tab: 'owner', subTab: 'assigned' },
          { label: 'Cancelled Orders', tab: 'owner', subTab: 'cancelled' },
          { label: 'Delivery Stops', tab: 'delivery', subTab: 'pending' },
        ],
      },
      {
        eyebrow: 'Order Tools',
        links: [
          { label: 'New Phone Order', tab: 'owner', subTab: 'phone_desk' },
          { label: 'Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
        ],
      },
    ],
  },
  {
    id: 'revenue',
    label: 'Revenue',
    columns: [
      {
        eyebrow: 'Sales Reports',
        links: [
          { label: 'Per Day Revenue', tab: 'revenue', subTab: 'day' },
          { label: 'Per Week Revenue', tab: 'revenue', subTab: 'week' },
          { label: 'Per Month Revenue', tab: 'revenue', subTab: 'month' },
          { label: 'Per Year Revenue', tab: 'revenue', subTab: 'year' },
        ],
      },
      {
        eyebrow: 'Finance & Cash',
        links: [
          { label: 'Daily Reconciliation', tab: 'ledger', subTab: 'finance' },
          { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
        ],
      },
      {
        eyebrow: 'Insights',
        links: [
          { label: 'Demand Forecast', tab: 'intelligence', subTab: 'forecast' },
          { label: 'All Orders', tab: 'owner', subTab: 'all' },
        ],
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Stock',
    columns: [
      {
        eyebrow: 'Depot Inventory',
        links: [
          { label: 'Products & Stock', tab: 'inventory', subTab: 'stock' },
          { label: 'Supplier Orders (PO / GRN)', tab: 'inventory', subTab: 'po' },
          { label: 'Bottling Suppliers', tab: 'inventory', subTab: 'suppliers' },
        ],
      },
      {
        eyebrow: 'Bottle Tracking',
        links: [
          { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
          { label: 'Service Zones', tab: 'ledger', subTab: 'zones' },
        ],
      },
      {
        eyebrow: 'Quick Actions',
        links: [
          { label: 'Revenue Summary', tab: 'revenue', subTab: 'day' },
          { label: 'Active Orders', tab: 'owner', subTab: 'active' },
        ],
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'Dispatch',
    columns: [
      {
        eyebrow: 'Explore Dispatch',
        links: [
          { label: 'Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
          { label: 'Route & ETA Planner', tab: 'intelligence', subTab: 'routes' },
          { label: 'Demand & Reminders', tab: 'intelligence', subTab: 'forecast' },
        ],
      },
      {
        eyebrow: 'Related Views',
        links: [
          { label: 'Unassigned Orders', tab: 'owner', subTab: 'unassigned' },
          { label: 'Pending Stops', tab: 'delivery', subTab: 'pending' },
        ],
      },
      {
        eyebrow: 'Operations',
        links: [
          { label: 'Service Zones', tab: 'ledger', subTab: 'zones' },
          { label: 'New Phone Order', tab: 'owner', subTab: 'phone_desk' },
        ],
      },
    ],
  },
  {
    id: 'ledger',
    label: 'Ledger',
    columns: [
      {
        eyebrow: 'Accounts & CRM',
        links: [
          { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
          { label: 'Reconciliation', tab: 'ledger', subTab: 'finance' },
          { label: 'Subscriptions', tab: 'ledger', subTab: 'subscriptions' },
          { label: 'Field Leads', tab: 'ledger', subTab: 'leads' },
        ],
      },
      {
        eyebrow: 'Service Setup',
        links: [
          { label: 'Service Zones', tab: 'ledger', subTab: 'zones' },
          { label: 'Products & Stock', tab: 'inventory', subTab: 'stock' },
        ],
      },
      {
        eyebrow: 'Reports',
        links: [
          { label: 'Daily Revenue', tab: 'revenue', subTab: 'day' },
          { label: 'Monthly Revenue', tab: 'revenue', subTab: 'month' },
        ],
      },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    columns: [
      {
        eyebrow: 'Delivery Overview',
        links: [
          { label: 'Pending Stops', tab: 'delivery', subTab: 'pending' },
          { label: 'Route Map', tab: 'delivery', subTab: 'route_map' },
          { label: 'Postponed Stops', tab: 'delivery', subTab: 'postponed' },
          { label: 'All Stops', tab: 'delivery', subTab: 'all' },
          { label: 'Delivered Stops', tab: 'delivery', subTab: 'delivered' },
        ],
      },
      {
        eyebrow: 'Route Tools',
        links: [
          { label: 'Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
          { label: 'Route & ETA Planner', tab: 'intelligence', subTab: 'routes' },
        ],
      },
      {
        eyebrow: 'Partner Access',
        links: [
          { label: 'Manage Partners', tab: 'delivery', subTab: 'manage_partners' },
          { label: 'Open Delivery Portal', tab: 'delivery', subTab: 'open_portal' },
          { label: 'Unassigned Orders', tab: 'owner', subTab: 'unassigned' },
        ],
      },
    ],
  },
  {
    id: 'alerts',
    label: 'Alerts',
    columns: [
      {
        eyebrow: 'Support Inbox',
        links: [
          { label: 'Customer Queries & Alerts', tab: 'alerts' },
        ],
      },
      {
        eyebrow: 'Quick Follow-Up',
        links: [
          { label: 'All Orders', tab: 'owner', subTab: 'all' },
          { label: 'Active Now', tab: 'owner', subTab: 'active' },
        ],
      },
      {
        eyebrow: 'Customer Records',
        links: [
          { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
          { label: 'Subscriptions', tab: 'ledger', subTab: 'subscriptions' },
        ],
      },
    ],
  },
  {
    id: 'chatbot',
    label: 'Chatbot',
    columns: [
      {
        eyebrow: 'WhatsApp Bot Studio',
        links: [
          { label: 'Main Menu Options', tab: 'chatbot', subTab: 'menu' },
          { label: 'Pack Sizes & Prices', tab: 'chatbot', subTab: 'sizes' },
          { label: 'Delivery Time Slots', tab: 'chatbot', subTab: 'slots' },
          { label: 'Payment Modes', tab: 'chatbot', subTab: 'payments' },
          { label: 'Messages & Prompts', tab: 'chatbot', subTab: 'prompts' },
        ],
      },
    ],
  },
];

export function Navbar({ activeTab, onNavigate, openAlerts, onOpenStorefront, onLogout }: NavbarProps) {
  const [hoveredId, setHoveredId] = useState<ActiveTab | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [drilledId, setDrilledId] = useState<ActiveTab | null>(null);
  const { theme, toggleTheme } = useTheme();

  const hoveredConfig = NAV_CONFIG.find((n) => n.id === hoveredId) ?? null;
  const drilledConfig = NAV_CONFIG.find((n) => n.id === drilledId) ?? null;
  const curtainOpen = hoveredConfig !== null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHoveredId(null);
        setMobileOpen(false);
        setDrilledId(null);
      }
    };
    const onResize = () => {
      if (window.innerWidth > 820) {
        setMobileOpen(false);
        setDrilledId(null);
      }
    };
    const clearHover = () => setHoveredId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', clearHover);
    document.addEventListener('visibilitychange', clearHover);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', clearHover);
      document.removeEventListener('visibilitychange', clearHover);
    };
  }, []);

  useScrollLock(mobileOpen);

  const closeMobile = () => {
    setMobileOpen(false);
    setTimeout(() => setDrilledId(null), 350);
  };

  const handleSelect = (tab: ActiveTab, subTab?: string) => {
    onNavigate({ tab, subTab });
    setHoveredId(null);
    closeMobile();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  return (
    <>
      {/* Dimmed Backdrop behind full-width Mega-Menu */}
      <div
        className={`apple-curtain-backdrop ${curtainOpen ? 'open' : ''}`}
        onMouseEnter={() => setHoveredId(null)}
        onClick={() => setHoveredId(null)}
        aria-hidden="true"
      />

      <header
        className={`apple-globalnav-wrap admin-clean-nav ${curtainOpen ? 'curtain-open' : ''}`}
        onMouseLeave={() => setHoveredId(null)}
      >
        <nav className="apple-globalnav" aria-label="Admin navigation">
          <button
            type="button"
            className="apple-brand"
            onClick={() => handleSelect('owner', 'all')}
            onMouseEnter={() => setHoveredId(null)}
          >
            <BrandLogo size="sm" />
          </button>

          <div className="apple-nav-items" role="menubar">
            {NAV_CONFIG.map((item) => {
              const isActive = activeTab === item.id;
              const isHovered = hoveredId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={`apple-nav-link ${isActive ? 'active' : ''} ${isHovered ? 'hovered' : ''}`}
                  onMouseEnter={() => setHoveredId(item.id)}
                  onClick={() => handleSelect(item.id)}
                >
                  <span>{item.label}</span>
                  {item.id === 'alerts' && openAlerts > 0 && <span className="apple-nav-dot">{openAlerts}</span>}
                </button>
              );
            })}
          </div>

          <div className="apple-nav-actions" onMouseEnter={() => setHoveredId(null)}>
            <button
              type="button"
              className="admin-icon-btn nav-right-desktop"
              onClick={() => (onOpenStorefront ? onOpenStorefront() : handleSelect('owner', 'open_storefront'))}
              aria-label="Open Storefront"
              title="Open Storefront"
            >
              <Store size={17} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              className="admin-icon-btn nav-right-desktop"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            >
              {theme === 'dark' ? <Sun size={17} strokeWidth={1.6} /> : <Moon size={17} strokeWidth={1.6} />}
            </button>
            {onLogout && (
              <button
                type="button"
                className="admin-icon-btn nav-right-desktop"
                onClick={onLogout}
                aria-label="Sign Out"
                title="Sign Out"
              >
                <LogOut size={16} strokeWidth={1.6} />
              </button>
            )}
            <button
              type="button"
              className={`apple-hamburger ${mobileOpen ? 'open' : ''}`}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => (mobileOpen ? closeMobile() : setMobileOpen(true))}
            >
              <span className="apple-hamburger-line top" />
              <span className="apple-hamburger-line bottom" />
            </button>
          </div>
        </nav>

        {/* Clean 3-Column Full-Width White Mega-Menu Curtain (Matching Reference Layout) */}
        <div className={`apple-megamenu-curtain ${curtainOpen ? 'open' : ''}`} aria-hidden={!curtainOpen}>
          <div className="apple-megamenu-inner">
            {hoveredConfig && (
              <div key={hoveredConfig.id} className="apple-megamenu-grid">
                {hoveredConfig.columns.map((col, colIdx) => (
                  <div key={col.eyebrow} className="apple-megamenu-col">
                    <div
                      className="apple-megamenu-eyebrow"
                      style={{ animationDelay: `${colIdx * 25}ms` }}
                    >
                      {col.eyebrow}
                    </div>
                    {col.links.map((link, idx) => (
                      <button
                        key={link.label}
                        type="button"
                        className="apple-megamenu-primary-link"
                        style={{ animationDelay: `${30 + idx * 30}ms` }}
                        onClick={() => handleSelect(link.tab, link.subTab)}
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Full-Screen Roll-Down Menu with Drill-Down Sub-Menus */}
        {createPortal(
          <div className={`apple-fs-menu ${mobileOpen ? 'open' : ''}`} aria-hidden={!mobileOpen}>
            <div className="apple-fs-menu-topbar">
              {drilledConfig ? (
                <button type="button" className="apple-fs-back-btn" onClick={() => setDrilledId(null)}>
                  <ChevronLeft size={19} />
                  <span>Menu</span>
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="apple-fs-close-btn" aria-label="Close menu" onClick={closeMobile}>
                <X size={21} strokeWidth={1.7} />
              </button>
            </div>

            <div className="apple-fs-viewport">
              <div className={`apple-fs-track ${drilledConfig ? 'drilled' : ''}`}>
                <div className="apple-fs-pane">
                  {NAV_CONFIG.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`apple-fs-item ${activeTab === item.id ? 'active' : ''}`}
                      style={{ transitionDelay: mobileOpen ? `${50 + idx * 30}ms` : '0ms' }}
                      onClick={() => {
                        setDrilledId(item.id);
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <span>{item.label}</span>
                        {item.id === 'alerts' && openAlerts > 0 && (
                          <span className="nav-badge">{openAlerts}</span>
                        )}
                      </span>
                      <ChevronRight size={20} className="apple-fs-chevron" />
                    </button>
                  ))}

                  <div className="apple-fs-eyebrow" style={{ marginTop: 26 }}>
                    Quick Links
                  </div>
                  <button
                    type="button"
                    className="apple-fs-item"
                    style={{ fontSize: 20 }}
                    onClick={() => (onOpenStorefront ? onOpenStorefront() : handleSelect('owner', 'open_storefront'))}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <Store size={18} strokeWidth={1.7} />
                      <span>Open Storefront</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="apple-fs-item"
                    style={{ fontSize: 20 }}
                    onClick={toggleTheme}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      {theme === 'dark' ? <Sun size={18} strokeWidth={1.7} /> : <Moon size={18} strokeWidth={1.7} />}
                      <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                    </span>
                  </button>
                  {onLogout && (
                    <button
                      type="button"
                      className="apple-fs-item"
                      style={{ fontSize: 20, color: 'var(--accent-rose)' }}
                      onClick={() => {
                        closeMobile();
                        onLogout();
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <LogOut size={18} strokeWidth={1.7} />
                        <span>Sign Out</span>
                      </span>
                    </button>
                  )}
                </div>

                <div className="apple-fs-pane">
                  {drilledConfig &&
                    drilledConfig.columns.map((col, idx) => (
                      <div key={col.eyebrow} style={{ display: 'flex', flexDirection: 'column', marginTop: idx === 0 ? 0 : 18 }}>
                        <div className="apple-fs-eyebrow" style={{ marginTop: 0 }}>
                          {col.eyebrow}
                        </div>
                        {col.links.map((link) => (
                          <button
                            key={link.label}
                            type="button"
                            className="apple-fs-subitem"
                            onClick={() => handleSelect(link.tab, link.subTab)}
                          >
                            {link.label}
                          </button>
                        ))}
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      </header>
    </>
  );
}
