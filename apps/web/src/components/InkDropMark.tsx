import { useMemo } from 'react';
import { hashString, type InkTagInput } from '@mydaily/ink-engine';
import { InkCellCanvas } from './InkCellCanvas';

interface InkDropMarkProps {
  id: string;
  colorKey: string;
  size?: 'xs' | 'sm' | 'md';
  active?: boolean;
  /** Flowing organic animation is enabled ONLY inside the tag maintenance drawer */
  animated?: boolean;
  salt?: number;
}

const ORGANIC_SHAPES = [
  '64% 36% 48% 52% / 56% 42% 58% 44%',
  '48% 52% 62% 38% / 42% 58% 42% 58%',
  '56% 44% 38% 62% / 60% 44% 56% 40%',
  '42% 58% 54% 46% / 52% 40% 60% 48%'
] as const;

/**
 * Organic Xuan-paper ink-wash drop mark.
 * Uses a calm, non-circular static organic pebble contour during normal browsing,
 * and activates subtle liquid-ink flow animation ONLY when `animated` is true (tag maintenance panel).
 */
export function InkDropMark({
  id,
  colorKey,
  size = 'sm',
  active = false,
  animated = false,
  salt = 9
}: InkDropMarkProps) {
  const tags = useMemo<InkTagInput[]>(
    () => [{ id, colorKey, richness: 6.4 }],
    [id, colorKey]
  );

  const hash = useMemo(() => hashString(`${id}:${colorKey}`), [id, colorKey]);
  const staticShape = ORGANIC_SHAPES[hash % ORGANIC_SHAPES.length];
  const animClass = animated ? (hash % 2 === 0 ? 'ink-drop-flow-a' : 'ink-drop-flow-b') : '';
  const delaySec = -((hash % 90) / 10);

  const dimClass =
    size === 'xs'
      ? 'w-[10px] h-[10px]'
      : size === 'md'
      ? 'w-[22px] h-[22px]'
      : 'w-[12px] h-[12px]';

  const pixelSize = size === 'md' ? 36 : 36;

  return (
    <span
      className={`inline-block shrink-0 overflow-hidden transition-[width,height,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${dimClass} ${animClass} ${
        active
          ? 'ring-[1.5px] ring-black/75 ring-offset-1 ring-offset-white'
          : 'ring-[0.5px] ring-black/10'
      }`}
      style={
        animated
          ? { animationDelay: `${delaySec}s` }
          : { borderRadius: staticShape }
      }
    >
      <InkCellCanvas
        dateKey={`drop-${id}-${colorKey}`}
        tags={tags}
        pixelSize={pixelSize}
        salt={salt}
      />
    </span>
  );
}
