import { useCallback, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

interface UseSmartPopoverOptions {
  open: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  popoverRef: RefObject<HTMLElement | null>;
  preferredAlign?: 'left' | 'right';
  preferredPlacement?: 'bottom' | 'top';
  gap?: number;
  margin?: number;
}

/**
 * Computes viewport-clamped `position: fixed` coordinates for any anchored popover.
 * - Prefers opening below the trigger, flipping above when space below is insufficient.
 * - Clamps both X and Y strictly inside the viewport with `margin` padding so popovers
 *   never clip off the left, right, top, or bottom edges on any screen size.
 * - Automatically re-computes on scroll, window resize, and popover content size changes.
 */
export function useSmartPopover({
  open,
  triggerRef,
  popoverRef,
  preferredAlign = 'left',
  preferredPlacement = 'bottom',
  gap = 8,
  margin = 12
}: UseSmartPopoverOptions): CSSProperties {
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false
  });

  const update = useCallback(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;

    const tRect = trigger.getBoundingClientRect();
    const pRect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popW = pRect.width || popover.offsetWidth;
    const popH = pRect.height || popover.offsetHeight;

    // Horizontal alignment + strict viewport clamping
    let left = preferredAlign === 'right' ? tRect.right - popW : tRect.left;
    const maxLeft = Math.max(margin, vw - popW - margin);
    left = Math.max(margin, Math.min(left, maxLeft));

    // Vertical placement (prefer below, flip above when space below is insufficient)
    const spaceBelow = vh - tRect.bottom - margin;
    const spaceAbove = tRect.top - margin;

    let placeTop = preferredPlacement === 'top';
    if (preferredPlacement === 'bottom') {
      if (spaceBelow < popH + gap && spaceAbove > spaceBelow) {
        placeTop = true;
      }
    } else if (spaceAbove < popH + gap && spaceBelow > spaceAbove) {
      placeTop = false;
    }

    let top = placeTop ? tRect.top - popH - gap : tRect.bottom + gap;
    const maxTop = Math.max(margin, vh - popH - margin);
    top = Math.max(margin, Math.min(top, maxTop));

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      ready: true
    });
  }, [triggerRef, popoverRef, preferredAlign, preferredPlacement, gap, margin]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    update();
    const raf = window.requestAnimationFrame(update);

    const onReposition = () => update();
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && popoverRef.current) {
      ro = new ResizeObserver(onReposition);
      ro.observe(popoverRef.current);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      ro?.disconnect();
    };
  }, [open, update, popoverRef]);

  return {
    position: 'fixed',
    top: coords.top,
    left: coords.left,
    zIndex: 50,
    visibility: coords.ready ? 'visible' : 'hidden'
  };
}
