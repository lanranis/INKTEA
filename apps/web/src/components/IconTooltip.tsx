import type { ReactNode } from 'react';

interface IconTooltipProps {
  label: string;
  children: ReactNode;
  align?: 'center' | 'right' | 'left';
  position?: 'top' | 'bottom';
}

/**
 * Lightweight zero-layout-shift instant hover tooltip for all icon-only buttons.
 */
export function IconTooltip({
  label,
  children,
  align = 'center',
  position = 'top'
}: IconTooltipProps) {
  const alignClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
      ? 'left-0'
      : 'left-1/2 -translate-x-1/2';

  const posClass = position === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5';

  return (
    <span className="group/tip relative inline-flex items-center justify-center shrink-0">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute ${posClass} ${alignClass} z-50 px-2 py-0.5 rounded-md bg-black text-white text-[10.5px] font-normal whitespace-nowrap shadow-md opacity-0 translate-y-0.5 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 transition-all duration-150`}
      >
        {label}
      </span>
    </span>
  );
}
