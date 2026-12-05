import { useEffect } from 'react';

interface SavedScrollStyles {
  scrollY: number;
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
}

let lockCount = 0;
let savedStyles: SavedScrollStyles | null = null;
let lastTouchY: number | null = null;

function findScrollableAncestor(target: EventTarget | null): HTMLElement | null {
  let node = target instanceof HTMLElement ? target : target instanceof Node ? target.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const isScrollableY =
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      node.scrollHeight > node.clientHeight + 1;
    if (isScrollableY) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function handleWheel(e: WheelEvent): void {
  const scrollable = findScrollableAncestor(e.target);
  if (!scrollable) {
    e.preventDefault();
    return;
  }

  const atTop = scrollable.scrollTop <= 0 && e.deltaY < 0;
  const atBottom =
    scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1 && e.deltaY > 0;

  if (atTop || atBottom) {
    e.preventDefault();
  }
}

function handleTouchStart(e: TouchEvent): void {
  if (e.touches.length === 1) {
    lastTouchY = e.touches[0].clientY;
  }
}

function handleTouchMove(e: TouchEvent): void {
  if (e.touches.length !== 1) return;
  const currentY = e.touches[0].clientY;
  const deltaY = lastTouchY !== null ? lastTouchY - currentY : 0;
  lastTouchY = currentY;

  const scrollable = findScrollableAncestor(e.target);
  if (!scrollable) {
    e.preventDefault();
    return;
  }

  const atTop = scrollable.scrollTop <= 0 && deltaY < 0;
  const atBottom =
    scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1 && deltaY > 0;

  if (atTop || atBottom) {
    e.preventDefault();
  }
}

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (lockCount === 0) {
    const html = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY || html.scrollTop || 0;

    savedStyles = {
      scrollY,
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight
    };

    const scrollbarWidth = window.innerWidth - html.clientWidth;
    if (scrollbarWidth > 0) {
      const computedPaddingRight = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
    }

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    document.addEventListener('wheel', handleWheel, { passive: false });
    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
  }

  lockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (lockCount <= 0) return;

  lockCount -= 1;

  if (lockCount === 0 && savedStyles) {
    const html = document.documentElement;
    const body = document.body;
    const restoreY = savedStyles.scrollY;

    document.removeEventListener('wheel', handleWheel);
    document.removeEventListener('touchstart', handleTouchStart);
    document.removeEventListener('touchmove', handleTouchMove);
    lastTouchY = null;

    html.style.overflow = savedStyles.htmlOverflow;
    html.style.overscrollBehavior = savedStyles.htmlOverscroll;
    body.style.overflow = savedStyles.bodyOverflow;
    body.style.overscrollBehavior = savedStyles.bodyOverscroll;
    body.style.position = savedStyles.bodyPosition;
    body.style.top = savedStyles.bodyTop;
    body.style.left = savedStyles.bodyLeft;
    body.style.right = savedStyles.bodyRight;
    body.style.width = savedStyles.bodyWidth;
    body.style.paddingRight = savedStyles.bodyPaddingRight;
    savedStyles = null;

    window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
  }
}

/**
 * Reference-counted scroll lock for modal overlays.
 * Combines `body { position: fixed; top: -scrollY }` with non-passive wheel/touch
 * boundary guards so the background page cannot scroll by even 1px while inner
 * modal scroll containers continue to work normally.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [locked]);
}
