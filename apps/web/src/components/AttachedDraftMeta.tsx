import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry, Tag } from '@mydaily/shared';
import { ChevronLeft, ChevronRight, MapPin, X } from 'lucide-react';
import type { LocationKind } from '../lib/composer-draft';
import { IconTooltip } from './IconTooltip';
import { InkDropMark } from './InkDropMark';

interface AttachedDraftMetaProps {
  selectedTags: Tag[];
  locationName: string;
  locationKind?: LocationKind;
  quotedEntry: Entry | null;
  onRemoveTag: (tagId: string) => void;
  onClearLocation: () => void;
  onClearQuote: () => void;
}

/**
 * Renders attached metadata with zero height when empty:
 * - Location chip pinned first on the far left, followed by selected tags on a single horizontal row
 * - When overflowing horizontally, displays soft edge fades + clickable ‹ / +N › scroll prompts
 */
export function AttachedDraftMeta({
  selectedTags,
  locationName,
  locationKind = 'earth',
  quotedEntry,
  onRemoveTag,
  onClearLocation,
  onClearQuote
}: AttachedDraftMetaProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hiddenRightNames, setHiddenRightNames] = useState<string[]>([]);

  const recalcOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      setHiddenRightNames([]);
      return;
    }

    const leftOverflow = el.scrollLeft > 2;
    const rightOverflow = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setCanScrollLeft(leftOverflow);
    setCanScrollRight(rightOverflow);

    if (!rightOverflow) {
      setHiddenRightNames([]);
      return;
    }

    const visibleRightEdge = el.scrollLeft + el.clientWidth;
    const hidden: string[] = [];
    const chips = el.querySelectorAll<HTMLElement>('[data-chip-label]');
    chips.forEach((chip) => {
      const chipRight = chip.offsetLeft + chip.offsetWidth;
      if (chipRight > visibleRightEdge + 8) {
        const label = chip.dataset.chipLabel;
        if (label) hidden.push(label);
      }
    });
    setHiddenRightNames(hidden);
  }, []);

  useEffect(() => {
    const raf = window.requestAnimationFrame(recalcOverflow);
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(() => recalcOverflow());
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [locationName, selectedTags, recalcOverflow]);

  if (selectedTags.length === 0 && !locationName && !quotedEntry) {
    return null;
  }

  const scrollByStep = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  const rightTipLabel =
    hiddenRightNames.length > 0
      ? `右侧还有：${hiddenRightNames.join('、')}（点击向右滑）`
      : '向右滑动查看完整内容';

  return (
    <div className="space-y-1.5 pt-0.5">
      {(selectedTags.length > 0 || locationName) && (
        <div className="relative overflow-visible">
          <div
            ref={scrollRef}
            onScroll={recalcOverflow}
            onWheel={handleWheel}
            className="relative flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
          >
            {/* Location always placed at the far left (distinct styling for Earth address vs Plain description) */}
            {locationName && (
              <button
                type="button"
                data-chip-label={locationName}
                onClick={onClearLocation}
                title={
                  locationKind === 'plain'
                    ? `白描：${locationName}（点击移除）`
                    : `地址：${locationName}（点击移除）`
                }
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] cursor-pointer transition max-w-[168px] ${
                  locationKind === 'plain'
                    ? 'bg-[#EFF6F2] hover:bg-[#E3EFE8] text-[#1D5A3B] border border-dashed border-[#A8CEB9]'
                    : 'bg-[#F5F5F5] hover:bg-[#EAEAEA] text-[#101010] border border-[#D4D4D8]'
                }`}
              >
                <MapPin
                  className={`w-3 h-3 shrink-0 ${
                    locationKind === 'plain' ? 'text-[#2A8254]' : 'text-[#101010]'
                  }`}
                />
                <span className="truncate">{locationName}</span>
                <X
                  className={`w-2.5 h-2.5 shrink-0 ${
                    locationKind === 'plain' ? 'text-[#5A9A77]' : 'text-[#888888]'
                  }`}
                />
              </button>
            )}

            {selectedTags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                data-chip-label={tag.name}
                onClick={() => onRemoveTag(tag.id)}
                title={`标签：${tag.name}（点击移除）`}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11px] text-[#101010] cursor-pointer transition"
              >
                <InkDropMark id={tag.id} colorKey={tag.colorKey} size="sm" />
                <span className="whitespace-nowrap">{tag.name}</span>
                <X className="w-2.5 h-2.5 text-[#999999] ml-0.5 shrink-0" />
              </button>
            ))}
          </div>

          {/* Left edge fade + scroll back pill */}
          {canScrollLeft && (
            <div className="pointer-events-none absolute inset-y-0 left-0 w-9 bg-gradient-to-r from-white via-white/90 to-transparent flex items-center justify-start">
              <span className="pointer-events-auto">
                <IconTooltip label="向左滑回起点" align="left">
                  <button
                    type="button"
                    onClick={() => scrollByStep(-140)}
                    aria-label="向左滑动"
                    className="w-5 h-5 rounded-full bg-white/95 border border-[#E5E5E5] shadow-[0_1px_4px_rgba(0,0,0,0.08)] text-[#666666] hover:text-black hover:border-[#CCCCCC] flex items-center justify-center cursor-pointer transition"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                </IconTooltip>
              </span>
            </div>
          )}

          {/* Right edge fade + '+N ›' hidden-item prompt */}
          {canScrollRight && (
            <div className="pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-white via-white/95 to-transparent flex items-center justify-end">
              <span className="pointer-events-auto">
                <IconTooltip label={rightTipLabel} align="right">
                  <button
                    type="button"
                    onClick={() => scrollByStep(140)}
                    aria-label={rightTipLabel}
                    className="inline-flex items-center gap-0.5 px-1.5 h-5 rounded-full bg-white/95 border border-[#E5E5E5] shadow-[0_1px_4px_rgba(0,0,0,0.08)] text-[10px] font-medium tabular-nums text-[#555555] hover:text-black hover:border-[#CCCCCC] cursor-pointer transition"
                  >
                    {hiddenRightNames.length > 0 && <span>+{hiddenRightNames.length}</span>}
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </IconTooltip>
              </span>
            </div>
          )}
        </div>
      )}

      {quotedEntry && (
        <div className="flex items-start justify-between gap-2 bg-[#F6F6F6] rounded-xl px-2.5 py-1.5">
          <div className="min-w-0">
            <div className="text-[10px] text-[#888888] tabular-nums">
              引用 · {quotedEntry.recordedDate}
              {quotedEntry.locationName ? ` · ${quotedEntry.locationName}` : ''}
            </div>
            <div className="text-[11.5px] text-[#333333] truncate">
              {quotedEntry.content || '[图文记录]'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearQuote}
            aria-label="取消引用"
            className="text-[#999999] hover:text-black cursor-pointer shrink-0 p-0.5"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
