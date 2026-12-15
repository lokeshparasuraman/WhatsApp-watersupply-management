import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';

export interface AppleSelectOption<T extends string | number = string> {
  value: T;
  label: string;
}

interface AppleSelectProps<T extends string | number = string> {
  value: T;
  options: AppleSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
}

interface PopoverPos {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

export function AppleSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Select...',
  emptyLabel = 'Nothing to show',
  className = '',
  style,
  disabled = false,
}: AppleSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ top: 0, left: 0, minWidth: 180, maxHeight: 280 });
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const isEmpty = options.length === 0;
  const isDisabled = disabled || isEmpty;
  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useLayoutEffect(() => {
    if (!open || isMobile || !triggerRef.current) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const desiredMinWidth = Math.min(Math.max(rect.width, 190), vw - margin * 2);
      const spaceBelow = vh - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;

      let left = rect.left;
      if (left + desiredMinWidth > vw - margin) {
        left = Math.max(margin, vw - desiredMinWidth - margin);
      }
      if (left < margin) left = margin;

      setPos({
        top: openUpward ? undefined : rect.bottom + 8,
        bottom: openUpward ? vh - rect.top + 8 : undefined,
        left,
        minWidth: desiredMinWidth,
        maxHeight: Math.max(160, Math.min(320, (openUpward ? spaceAbove : spaceBelow) - 8)),
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIdx(selectedIndex >= 0 ? selectedIndex : 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => (options.length > 0 ? (prev + 1) % options.length : -1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => (options.length > 0 ? (prev - 1 + options.length) % options.length : -1));
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (highlightedIdx >= 0 && highlightedIdx < options.length) {
          e.preventDefault();
          onChange(options[highlightedIdx].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open, options, highlightedIdx, selectedIndex, onChange]);

  useScrollLock(open);

  const handleSelect = (val: T) => {
    onChange(val);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open && !isEmpty}
        aria-controls={open && !isEmpty ? listId : undefined}
        aria-label={ariaLabel}
        disabled={isDisabled}
        className={`apple-select-trigger ${open && !isEmpty ? 'open' : ''} ${className}`.trim()}
        style={style}
        onClick={() => !isDisabled && setOpen((o) => !o)}
      >
        <span className="apple-select-label">
          {isEmpty ? emptyLabel : selectedOption ? selectedOption.label : placeholder}
        </span>
        {!isEmpty && <ChevronDown size={15} strokeWidth={2.1} className="apple-select-chevron" aria-hidden="true" />}
      </button>

      {open && !isEmpty &&
        createPortal(
          isMobile ? (
            <div className="apple-select-sheet-backdrop" onClick={() => setOpen(false)}>
              <div
                ref={menuRef}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                className="apple-select-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="apple-select-sheet-handle" aria-hidden="true" />
                {ariaLabel && <div className="apple-select-sheet-title">{ariaLabel}</div>}
                <div className="apple-select-sheet-list">
                  {options.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`apple-select-option mobile ${isSelected ? 'selected' : ''} ${
                          idx === highlightedIdx ? 'highlighted' : ''
                        }`}
                        onClick={() => handleSelect(opt.value)}
                      >
                        <span className="apple-select-option-text">{opt.label}</span>
                        {isSelected && <Check size={17} strokeWidth={2.4} className="apple-select-check" />}
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="apple-select-sheet-cancel" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={menuRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              className="apple-select-popover"
              style={{
                top: pos.top !== undefined ? `${pos.top}px` : undefined,
                bottom: pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
                left: `${pos.left}px`,
                minWidth: `${pos.minWidth}px`,
                maxHeight: `${pos.maxHeight}px`,
              }}
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`apple-select-option ${isSelected ? 'selected' : ''} ${
                      idx === highlightedIdx ? 'highlighted' : ''
                    }`}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => handleSelect(opt.value)}
                  >
                    <span className="apple-select-option-text">{opt.label}</span>
                    {isSelected && <Check size={15} strokeWidth={2.4} className="apple-select-check" />}
                  </button>
                );
              })}
            </div>
          ),
          document.body
        )}
    </>
  );
}
