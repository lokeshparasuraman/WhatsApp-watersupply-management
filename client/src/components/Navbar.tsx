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
    primaryEyebrow: 'Explore Orders',
    primaryLinks: [
      { label: 'Active Orders Right Now', tab: 'owner', subTab: 'active' },
      { label: 'All Water Orders', tab: 'owner', subTab: 'all' },
      { label: 'Home Orders', tab: 'owner', subTab: 'home' },
      { label: 'Commercial Orders', tab: 'owner', subTab: 'commercial' },
      { label: 'Cancelled Orders', tab: 'owner', subTab: 'cancelled' },
      { label: 'Phone Order Desk', tab: 'owner', subTab: 'phone_desk' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Smart Assignment',
        links: [
          { label: 'Assign by Nearest Distance', tab: 'owner', subTab: 'unassigned' },
          { label: 'Assign by Pincode Match', tab: 'owner', subTab: 'unassigned' },
          { label: 'Assign by Area Name', tab: 'owner', subTab: 'unassigned' },
          { label: 'Manual Agent Dispatch', tab: 'owner', subTab: 'all' },
        ],
      },
      {
        eyebrow: 'Order Tracking',
        links: [
          { label: 'Order Made & Picked', tab: 'owner', subTab: 'all' },
          { label: 'In Transit & Out for Delivery', tab: 'owner', subTab: 'all' },
          { label: 'Delivered & Invoices', tab: 'owner', subTab: 'all' },
        ],
      },
    ],
  },
  {
    id: 'revenue',
    label: 'Revenue',
    primaryEyebrow: 'Sales & Revenue',
    primaryLinks: [
      { label: 'Revenue Per Day', tab: 'revenue' },
      { label: 'Revenue Per Month', tab: 'revenue' },
      { label: 'Revenue Per Year', tab: 'revenue' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Collections',
        links: [
          { label: 'Paid vs Pending Revenue', tab: 'revenue' },
          { label: 'Daily Reconciliation', tab: 'ledger', subTab: 'finance' },
        ],
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Stock & Suppliers',
    primaryEyebrow: 'Inventory & Procurement',
    primaryLinks: [
      { label: 'Stock Management', tab: 'inventory', subTab: 'stock' },
      { label: 'Supplier Orders List', tab: 'inventory', subTab: 'po' },
      { label: 'Suppliers Directory', tab: 'inventory', subTab: 'suppliers' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Stock Control',
        links: [
          { label: 'Low Stock Alerts', tab: 'inventory', subTab: 'stock' },
          { label: 'Receive Purchase Orders', tab: 'inventory', subTab: 'po' },
          { label: 'Stock Movement Ledger', tab: 'inventory', subTab: 'stock' },
        ],
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'Routes & AI',
    primaryEyebrow: 'Explore Intelligence',
    primaryLinks: [
      { label: 'On-Demand Cluster Dispatch', tab: 'intelligence', subTab: 'clusters' },
      { label: 'Daily Route Optimizer', tab: 'intelligence', subTab: 'routes' },
      { label: 'WhatsApp ETA Broadcast', tab: 'intelligence', subTab: 'routes' },
      { label: 'Tomorrow Demand Forecast', tab: 'intelligence', subTab: 'forecast' },
      { label: 'Low-Water Reminders', tab: 'intelligence', subTab: 'forecast' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Route Efficiency',
        links: [
          { label: 'Stop Sequence & KM Saved', tab: 'intelligence', subTab: 'routes' },
          { label: 'Vehicle Load Planning', tab: 'intelligence', subTab: 'forecast' },
        ],
      },
      {
        eyebrow: 'Automation',
        links: [
          { label: '1-Tap Reorder Prompts', tab: 'intelligence', subTab: 'forecast' },
          { label: 'Zone-Wise Can Prediction', tab: 'intelligence', subTab: 'forecast' },
        ],
      },
    ],
  },
  {
    id: 'ledger',
    label: 'Ledger & CRM',
    primaryEyebrow: 'Explore Accounts',
    primaryLinks: [
      { label: 'Can & Deposit Ledger', tab: 'ledger', subTab: 'cans' },
      { label: 'Daily Reconciliation', tab: 'ledger', subTab: 'finance' },
      { label: 'Recurring Subscriptions', tab: 'ledger', subTab: 'subscriptions' },
      { label: 'Field Leads CRM', tab: 'ledger', subTab: 'leads' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Payments & Wallets',
        links: [
          { label: 'UPI & Cash (COD) Totals', tab: 'ledger', subTab: 'finance' },
          { label: 'Prepaid Wallet Top-Ups', tab: 'ledger', subTab: 'cans' },
          { label: 'Pending Credit Dues', tab: 'ledger', subTab: 'finance' },
        ],
      },
      {
        eyebrow: 'Asset Control',
        links: [
          { label: 'High Can Held Alerts (5+)', tab: 'ledger', subTab: 'cans' },
          { label: 'WhatsApp Lead Invites', tab: 'ledger', subTab: 'leads' },
        ],
      },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    primaryEyebrow: 'Delivery Partner Hub',
    primaryLinks: [
      { label: 'Today’s Assigned Stops', tab: 'delivery' },
      { label: 'Empty Can Returns', tab: 'delivery' },
      { label: 'Cash Collection Entry', tab: 'delivery' },
      { label: 'Google Maps Navigation', tab: 'delivery' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Live Status Actions',
        links: [
          { label: 'Mark Picked & In Transit', tab: 'delivery' },
          { label: 'Deliver & Auto-Send Invoice', tab: 'delivery' },
          { label: 'Record Failed Delivery', tab: 'delivery' },
        ],
      },
      {
        eyebrow: 'Driver Login Link',
        links: [
          { label: 'Open OTP Portal (/delivery) ↗', tab: 'delivery', subTab: 'open_portal' },
        ],
      },
    ],
  },
  {
    id: 'alerts',
    label: 'Alerts',
    primaryEyebrow: 'Support & Alerts',
    primaryLinks: [
      { label: 'Open Customer Queries', tab: 'alerts' },
      { label: 'Reply Directly to WhatsApp', tab: 'alerts' },
      { label: 'Resolved History', tab: 'alerts' },
    ],
    secondaryColumns: [
      {
        eyebrow: 'Quick Support',
        links: [
          { label: 'View Order Statuses', tab: 'owner', subTab: 'all' },
        ],
      },
    ],
  },
];

export function Navbar({ activeTab, onNavigate, openAlerts }: NavbarProps) {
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
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
                  onFocus={() => setHoveredId(item.id)}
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
