import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';

export interface PillTabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: number;
}

interface SlidingPillTabsProps<T extends string> {
  items: Array<PillTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
}

function formatBadge(n: number): string {
  if (n >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-IN');
}

export function SlidingPillTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Section tabs',
}: SlidingPillTabsProps<T>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [usePopup, setUsePopup] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 680 : false
  );
  const [popupOpen, setPopupOpen] = useState(false);
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const signature = items.map((i) => `${i.id}:${i.label}:${i.badge ?? ''}`).join('|');

  const checkLayout = () => {
    const w = window.innerWidth;
    if (w <= 680) {
      setUsePopup((prev) => (prev ? prev : true));
      return;
    }
    const wrapWidth = wrapRef.current?.clientWidth || w;
    const estimatedNeeded = items.length * 126;
    if (items.length > 2) {
      setUsePopup((prev) => {
        if (prev && estimatedNeeded < wrapWidth - 8) return false;
        if (!prev && estimatedNeeded > wrapWidth + 24) return true;
        return prev;
      });
      return;
    }
    setUsePopup((prev) => (prev ? false : prev));
    setPopupOpen(false);
  };

  const measure = () => {
    const activeBtn = btnRefs.current[value];
    if (!activeBtn) return;
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    setIndicator((prev) =>
      prev.ready && prev.left === left && prev.width === width
        ? prev
        : { left, width, ready: true }
    );
  };

  useLayoutEffect(() => {
    checkLayout();
  }, [items.length]);

  useLayoutEffect(() => {
    if (!usePopup) measure();
  }, [value, signature, usePopup]);

  useEffect(() => {
    let rafId = 0;
    const scheduleMeasure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        checkLayout();
        if (!usePopup) measure();
      });
    };
    const activeBtn = btnRefs.current[value];
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleMeasure)
        : null;
    if (ro && activeBtn) ro.observe(activeBtn);
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener('resize', scheduleMeasure);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [value, signature, usePopup]);

  useEffect(() => {
    if (!popupOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopupOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popupOpen]);

  useScrollLock(popupOpen && usePopup);

  const activeItem = items.find((i) => i.id === value) ?? items[0];

  if (usePopup && activeItem) {
    return (
      <div ref={wrapRef} className="apple-pill-popup-wrap">
        <button
          type="button"
          className="apple-pill-popup-trigger"
          aria-haspopup="listbox"
          aria-expanded={popupOpen}
          aria-label={ariaLabel}
          onClick={() => setPopupOpen(true)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {activeItem.icon}
            <span>{activeItem.label}</span>
            {activeItem.badge !== undefined && activeItem.badge > 0 && (
              <span className="apple-segmented-badge">{formatBadge(activeItem.badge)}</span>
            )}
          </span>
          <ChevronDown size={15} />
        </button>

        {popupOpen &&
          createPortal(
            <div className="apple-center-popup-overlay" onClick={() => setPopupOpen(false)}>
              <div
                className="apple-center-popup-card"
                role="listbox"
                aria-label={ariaLabel}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="apple-center-popup-header">
                  <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)' }}>{ariaLabel}</span>
                  <button
                    type="button"
                    className="apple-center-popup-close"
                    aria-label="Close menu"
                    onClick={() => setPopupOpen(false)}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="apple-center-popup-list">
                  {items.map((item) => {
                    const isSelected = item.id === value;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`apple-pill-popup-item ${isSelected ? 'selected' : ''}`}
                        onClick={() => {
                          onChange(item.id);
                          setPopupOpen(false);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                          {item.icon}
                          <span>{item.label}</span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span className="apple-pill-popup-count">{formatBadge(item.badge)}</span>
                          )}
                          {isSelected && <Check size={16} color="#0071e3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body
          )}
      </div>
    );
  }

  return (
    <div ref={wrapRef} style={{ maxWidth: '100%' }}>
      <div ref={containerRef} className="apple-segmented" role="tablist" aria-label={ariaLabel}>
        <div
          className="apple-segmented-pill"
          style={{
            transform: `translateX(${indicator.left}px)`,
            width: `${indicator.width}px`,
            opacity: indicator.ready ? 1 : 0,
          }}
          aria-hidden="true"
        />
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              ref={(el) => {
                btnRefs.current[item.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              className={`apple-segmented-btn ${active ? 'active' : ''}`}
              onClick={() => onChange(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="apple-segmented-badge">{formatBadge(item.badge)}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
