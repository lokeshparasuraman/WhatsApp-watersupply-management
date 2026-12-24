import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Droplets, Moon, Sun, X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';
import { useTheme } from '../hooks/useTheme';

export type ActiveTab = 'owner' | 'revenue' | 'inventory' | 'intelligence' | 'ledger' | 'delivery' | 'alerts';

export interface NavNavigateOptions {
  tab: ActiveTab;
  subTab?: string;
}

interface NavbarProps {
  activeTab: ActiveTab;
  onNavigate: (opts: NavNavigateOptions) => void;
  openAlerts: number;
  onOpenStorefront?: () => void;
}

interface MegaMenuColumn {
  eyebrow: string;
  links: Array<{ label: string; tab: ActiveTab; subTab?: string }>;
}

interface NavItemConfig {
  id: ActiveTab;
  label: string;
  primaryEyebrow: string;
  primaryLinks: Array<{ label: string; tab: ActiveTab; subTab?: string }>;
  secondaryColumns: MegaMenuColumn[];
}

const NAV_CONFIG: NavItemConfig[] = [
  {
    id: 'owner',
    label: 'Orders',
    primaryEyebrow: 'Owner Command Center',
    primaryLinks: [
      { label: 'Active Now', tab: 'owner', subTab: 'active' },
      { label: 'All Orders', tab: 'owner', subTab: 'all' },
      { label: 'Home Orders', tab: 'owner', subTab: 'home' },
      { label: 'Commercial Orders', tab: 'owner', subTab: 'commercial' },
      { label: 'Unassigned', tab: 'owner', subTab: 'unassigned' },
      { label: 'Cancelled', tab: 'owner', subTab: 'cancelled' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Quick Actions',
        links: [
          { label: '+ Phone Order', tab: 'owner', subTab: 'phone_desk' },
          { label: 'Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
          { label: 'Public Storefront (/) ↗', tab: 'owner', subTab: 'open_storefront' },
        ],
      },
    ],
  },
  {
    id: 'revenue',
    label: 'Revenue',
    primaryEyebrow: 'Sales & Revenue',
    primaryLinks: [
      { label: 'Per Day', tab: 'revenue', subTab: 'day' },
      { label: 'Per Month', tab: 'revenue', subTab: 'month' },
      { label: 'Per Year', tab: 'revenue', subTab: 'year' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Collections',
        links: [
          { label: 'Reconciliation', tab: 'ledger', subTab: 'finance' },
        ],
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Stock & Suppliers',
    primaryEyebrow: 'Depot Stock & Bottling Suppliers',
    primaryLinks: [
      { label: 'Products & Stock', tab: 'inventory', subTab: 'stock' },
      { label: 'Supplier Orders (PO / GRN)', tab: 'inventory', subTab: 'po' },
      { label: 'Bottling Plants & Suppliers', tab: 'inventory', subTab: 'suppliers' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Depot Shortcuts',
        links: [
          { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
        ],
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'Routes & AI',
    primaryEyebrow: 'On-Demand Dispatch & Route AI',
    primaryLinks: [
      { label: 'Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
      { label: 'Route & ETA Planner', tab: 'intelligence', subTab: 'routes' },
      { label: 'Demand & Reminders', tab: 'intelligence', subTab: 'forecast' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Related Views',
        links: [
          { label: 'Unassigned Orders', tab: 'owner', subTab: 'unassigned' },
          { label: 'Delivery Stops', tab: 'delivery', subTab: 'pending' },
        ],
      },
    ],
  },
  {
    id: 'ledger',
    label: 'Ledger & CRM',
    primaryEyebrow: 'Can Ledger, Finance & CRM',
    primaryLinks: [
      { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
      { label: 'Reconciliation', tab: 'ledger', subTab: 'finance' },
      { label: 'Subscriptions', tab: 'ledger', subTab: 'subscriptions' },
      { label: 'Field Leads', tab: 'ledger', subTab: 'leads' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Related Views',
        links: [
          { label: 'Sales & Revenue', tab: 'revenue', subTab: 'day' },
          { label: 'Products & Stock', tab: 'inventory', subTab: 'stock' },
        ],
      },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    primaryEyebrow: 'Delivery Partner Hub',
    primaryLinks: [
      { label: 'Pending', tab: 'delivery', subTab: 'pending' },
      { label: 'All Stops', tab: 'delivery', subTab: 'all' },
      { label: 'Delivered', tab: 'delivery', subTab: 'delivered' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Driver Login',
        links: [
          { label: 'Open Delivery Portal (/delivery) ↗', tab: 'delivery', subTab: 'open_portal' },
        ],
      },
    ],
  },
  {
    id: 'alerts',
    label: 'Alerts',
    primaryEyebrow: 'Customer Queries & Alerts',
    primaryLinks: [
      { label: 'Customer Queries & Alerts', tab: 'alerts' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Quick Support',
        links: [
          { label: 'All Orders', tab: 'owner', subTab: 'all' },
        ],
      },
    ],
  },
];

export function Navbar({ activeTab, onNavigate, openAlerts, onOpenStorefront }: NavbarProps) {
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
    const clearHover = () => setHoveredId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', clearHover);
    document.addEventListener('visibilitychange', clearHover);
    return () => {
      window.removeEventListener('keydown', onKey);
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
      {/* Apple-style Blurred Page Backdrop when Desktop Mega-Menu Curtain is open */}
      <div
        className={`apple-curtain-backdrop ${curtainOpen ? 'open' : ''}`}
        onMouseEnter={() => setHoveredId(null)}
        onClick={() => setHoveredId(null)}
        aria-hidden="true"
      />

      <header
        className={`apple-globalnav-wrap ${curtainOpen ? 'curtain-open' : ''}`}
        onMouseLeave={() => setHoveredId(null)}
      >
        <nav className="apple-globalnav" aria-label="Global navigation">
          <button
            type="button"
            className="apple-brand"
            onClick={() => handleSelect('owner', 'all')}
            onMouseEnter={() => setHoveredId(null)}
          >
            <span className="apple-brand-icon">
              <Droplets size={15} />
            </span>
            <span>Waters</span>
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
            <button
              type="button"
              role="menuitem"
              className="apple-nav-link"
              onMouseEnter={() => setHoveredId(null)}
              onClick={() => (onOpenStorefront ? onOpenStorefront() : handleSelect('owner', 'open_storefront'))}
              title="Open Public Storefront"
            >
              <span>Storefront</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="apple-nav-link apple-nav-icon-btn"
              onMouseEnter={() => setHoveredId(null)}
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            >
              {theme === 'dark' ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
            </button>
          </div>

          <div className="apple-nav-actions" onMouseEnter={() => setHoveredId(null)}>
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

        {/* Apple-style Full-Width Frosted Mega-Menu Curtain */}
        <div className={`apple-megamenu-curtain ${curtainOpen ? 'open' : ''}`} aria-hidden={!curtainOpen}>
          <div className="apple-megamenu-inner">
            {hoveredConfig && (
              <div key={hoveredConfig.id} className="apple-megamenu-grid">
                <div className="apple-megamenu-col primary">
                  <div className="apple-megamenu-eyebrow">{hoveredConfig.primaryEyebrow}</div>
                  {hoveredConfig.primaryLinks.map((link, idx) => (
                    <button
                      key={link.label}
                      type="button"
                      className="apple-megamenu-primary-link"
                      style={{ animationDelay: `${idx * 35}ms` }}
                      onClick={() => handleSelect(link.tab, link.subTab)}
                    >
                      {link.label}
                    </button>
                  ))}
                </div>

                {hoveredConfig.secondaryColumns.map((col) => (
                  <div key={col.eyebrow} className="apple-megamenu-col">
                    <div className="apple-megamenu-eyebrow">{col.eyebrow}</div>
                    {col.links.map((link, idx) => (
                      <button
                        key={link.label}
                        type="button"
                        className="apple-megamenu-sub-link"
                        style={{ animationDelay: `${60 + idx * 30}ms` }}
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

        {/* Apple.com Full-Screen Roll-Down Mobile Curtain Menu with Drill-Down Sub-Menus */}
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
                {/* Pane 1: Main Top-Level Items */}
                <div className="apple-fs-pane">
                  {NAV_CONFIG.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`apple-fs-item ${activeTab === item.id ? 'active' : ''}`}
                      style={{ transitionDelay: mobileOpen ? `${60 + idx * 35}ms` : '0ms' }}
                      onClick={() => {
                        if (item.primaryLinks.length > 1) {
                          setDrilledId(item.id);
                        } else {
                          handleSelect(item.id);
                        }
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
                    Appearance
                  </div>
                  <button
                    type="button"
                    className="apple-fs-item"
                    style={{
                      fontSize: 21,
                      transitionDelay: mobileOpen ? `${60 + NAV_CONFIG.length * 35}ms` : '0ms',
                    }}
                    onClick={toggleTheme}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      {theme === 'dark' ? <Sun size={19} strokeWidth={1.75} /> : <Moon size={19} strokeWidth={1.75} />}
                      <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                    </span>
                  </button>
                </div>

                {/* Pane 2: Drilled Sub-Menu */}
                <div className="apple-fs-pane">
                  {drilledConfig && (
                    <>
                      <div className="apple-fs-eyebrow" style={{ marginTop: 0 }}>
                        {drilledConfig.primaryEyebrow}
                      </div>
                      {drilledConfig.primaryLinks.map((link) => (
                        <button
                          key={link.label}
                          type="button"
                          className="apple-fs-subitem"
                          onClick={() => handleSelect(link.tab, link.subTab)}
                        >
                          {link.label}
                        </button>
                      ))}

                      {drilledConfig.secondaryColumns.map((col) => (
                        <div key={col.eyebrow} style={{ display: 'flex', flexDirection: 'column' }}>
                          <div className="apple-fs-eyebrow">{col.eyebrow}</div>
                          {col.links.map((link) => (
                            <button
                              key={link.label}
                              type="button"
                              className="apple-fs-subitem secondary"
                              onClick={() => handleSelect(link.tab, link.subTab)}
                            >
                              {link.label}
                            </button>
                          ))}
                        </div>
                      ))}
                    </>
                  )}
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
