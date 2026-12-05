import { useEffect, useRef } from 'react';
import { InkCellCache, type InkTagInput } from '@mydaily/ink-engine';

// Global LRU pixel cache shared across Month / Quarter / Year heatmap views for 60fps performance
export const globalInkCache = new InkCellCache(800);

interface InkCellCanvasProps {
  dateKey: string;
  tags: InkTagInput[];
  pixelSize?: number;
  pixelHeight?: number;
  salt?: number;
  className?: string;
}

export function InkCellCanvas({
  dateKey,
  tags,
  pixelSize = 56,
  pixelHeight,
  salt = 9,
  className = 'w-full h-full block'
}: InkCellCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const resolvedHeight = pixelHeight ?? pixelSize;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const cached = globalInkCache.getOrRender(dateKey, pixelSize, tags, salt, resolvedHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imgData = ctx.createImageData(pixelSize, resolvedHeight);
    imgData.data.set(cached.pixels);
    ctx.putImageData(imgData, 0, 0);
  }, [dateKey, tags, pixelSize, resolvedHeight, salt]);

  return (
    <canvas
      ref={ref}
      width={pixelSize}
      height={resolvedHeight}
      className={className}
    />
  );
}
