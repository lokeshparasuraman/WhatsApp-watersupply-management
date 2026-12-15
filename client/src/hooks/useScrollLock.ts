import { useEffect } from 'react';

/**
 * Global, reference-counted background scroll lock.
 * Works on desktop, Android and iOS Safari (which ignores `overflow: hidden` on body),
 * and supports multiple overlays being open at the same time (e.g. dropdown inside a modal).
 */
let lockCount = 0;
let savedScrollY = 0;
let savedBodyStyle: Partial<CSSStyleDeclaration> = {};
let savedHtmlOverscroll = '';

function applyLock() {
  const body = document.body;
  const html = document.documentElement;

  savedScrollY = window.scrollY || window.pageYOffset || 0;
  savedBodyStyle = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
    overflow: body.style.overflow,
  };
  savedHtmlOverscroll = html.style.overscrollBehavior;

  body.style.position = 'fixed';
  body.style.top = `-${savedScrollY}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
  body.style.overflow = 'hidden';
  html.style.overscrollBehavior = 'none';
  html.classList.add('scroll-locked');
}

function releaseLock() {
  const body = document.body;
  const html = document.documentElement;

  body.style.position = savedBodyStyle.position ?? '';
  body.style.top = savedBodyStyle.top ?? '';
  body.style.left = savedBodyStyle.left ?? '';
  body.style.right = savedBodyStyle.right ?? '';
  body.style.width = savedBodyStyle.width ?? '';
  body.style.overflow = savedBodyStyle.overflow ?? '';
  html.style.overscrollBehavior = savedHtmlOverscroll;
  html.classList.remove('scroll-locked');

  // Restore exact scroll position without smooth-scroll animation
  const prevBehavior = html.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
  window.scrollTo(0, savedScrollY);
  html.style.scrollBehavior = prevBehavior;
}

export function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  if (lockCount === 0) applyLock();
  lockCount += 1;
}

export function unlockBodyScroll() {
  if (typeof document === 'undefined' || lockCount === 0) return;
  lockCount -= 1;
  if (lockCount === 0) releaseLock();
}

/** Locks background page scrolling while `active` is true. */
export function useScrollLock(active: boolean = true) {
  useEffect(() => {
    if (!active) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [active]);
}
