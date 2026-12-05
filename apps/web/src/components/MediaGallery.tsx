import { useCallback, useEffect, useRef, useState } from 'react';
import type { CutoutPosition, EntryMedia, MediaDisplayMode } from '@mydaily/shared';
import { ChevronLeft, ChevronRight, Crosshair, Maximize2, Move, X } from 'lucide-react';
import { computeCenteredTransform } from '../lib/sticker-renderer';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { IconTooltip } from './IconTooltip';

interface MediaGalleryProps {
  media: EntryMedia[];
  onToggleMedia?: (
    mediaId: string,
    patch: { displayMode?: MediaDisplayMode; cutoutPosition?: CutoutPosition }
  ) => void;
}

function getSafeRatio(item: EntryMedia, min: number, max: number): number {
  const raw = item.width && item.height ? item.width / item.height : 1.07;
  return Math.max(min, Math.min(max, raw));
}

export function MediaGallery({ media, onToggleMedia }: MediaGalleryProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  useBodyScrollLock(lightboxIndex !== null);
  // Local optimistic state so toggling 原图 ↔ 白边抠图 feels instantaneous
  const [localModes, setLocalModes] = useState<Record<string, MediaDisplayMode>>({});
  const [localPositions, setLocalPositions] = useState<Record<string, CutoutPosition>>({});

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const dragState = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false
  });
  const suppressClickRef = useRef(false);

  const recalcTrackScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const raf = window.requestAnimationFrame(recalcTrackScroll);
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(() => recalcTrackScroll());
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [media, recalcTrackScroll]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev !== null && prev < media.length - 1 ? prev + 1 : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, media.length]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const ds = dragState.current;
      const el = trackRef.current;
      if (!ds.active || !el) return;
      const dx = e.clientX - ds.startX;
      if (Math.abs(dx) > 6) {
        ds.didDrag = true;
      }
      if (ds.didDrag) {
        el.scrollLeft = ds.startScrollLeft - dx;
      }
    };

    const onMouseUp = () => {
      const ds = dragState.current;
      if (!ds.active) return;
      if (ds.didDrag) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
      ds.active = false;
      ds.didDrag = false;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  if (media.length === 0) return null;

  const isSingle = media.length === 1;
  const lightboxItem = lightboxIndex !== null ? media[lightboxIndex] ?? null : null;

  const scrollFilmstrip = (delta: number) => {
    trackRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const renderCard = (item: EntryMedia, index: number) => {
    const hasCutout = Boolean(item.stickerUrl || item.cutoutUrl);
    const mode = localModes[item.id] ?? item.displayMode;
    const pos = localPositions[item.id] ?? item.cutoutPosition;
    const isCutout = hasCutout && mode === 'cutout';
    const stickerSrc = item.stickerUrl || item.cutoutUrl || item.originalUrl;
    const centerTransform =
      isCutout && pos === 'centered' ? computeCenteredTransform(item.subjectBbox) : 'none';

    const clampedRatio = isSingle ? getSafeRatio(item, 0.65, 1.85) : getSafeRatio(item, 0.65, 1.65);

    const frameStyle: React.CSSProperties = isSingle
      ? {
          aspectRatio: String(clampedRatio),
          maxHeight: '430px',
          width: `min(100%, ${Math.round(430 * clampedRatio)}px)`
        }
      : {
          aspectRatio: String(clampedRatio)
        };

    const handlePrimaryClick = () => {
      if (suppressClickRef.current) return;
      if (!hasCutout) {
        setLightboxIndex(index);
        return;
      }
      const nextMode: MediaDisplayMode = isCutout ? 'original' : 'cutout';
      setLocalModes((prev) => ({ ...prev, [item.id]: nextMode }));
      onToggleMedia?.(item.id, { displayMode: nextMode });
    };

    const handleTogglePosition = (e: React.MouseEvent) => {
      e.stopPropagation();
      const nextPos: CutoutPosition =
        pos === 'original_position' ? 'centered' : 'original_position';
      setLocalPositions((prev) => ({ ...prev, [item.id]: nextPos }));
      onToggleMedia?.(item.id, { cutoutPosition: nextPos });
    };

    return (
      <div
        key={item.id}
        style={frameStyle}
        className={`group relative select-none ${
          isSingle ? '' : 'flex-none snap-start h-[220px] sm:h-[240px] max-w-[84%]'
        }`}
      >
        <button
          type="button"
          onClick={handlePrimaryClick}
          title={
            hasCutout
              ? isCutout
                ? '点击原地切换为原图'
                : '点击切换为白边贴纸'
              : '点击查看大图'
          }
          className="relative w-full h-full block p-0 border-0 rounded-xl overflow-hidden bg-white cursor-pointer focus:outline-none"
        >
          {/* Original Photo Layer */}
          <img
            src={item.originalUrl}
            alt="记录原图"
            loading="lazy"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover transition-opacity duration-300"
            style={{ opacity: isCutout ? 0 : 1 }}
          />

          {/* White-Bordered Die-Cut Sticker Layer inside matched rounded hairline card */}
          {hasCutout && (
            <img
              src={stickerSrc}
              alt="白边贴纸"
              loading="lazy"
              draggable={false}
              className="media-cutout-img absolute inset-0 w-full h-full object-cover pointer-events-none"
              style={{
                opacity: isCutout ? 1 : 0,
                transform: centerTransform
              }}
            />
          )}

          {/* Translucent 1px inner hairline stroke: protects light backgrounds & white stickers cleanly */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-black/[0.08]"
          />
        </button>

        {/* Discreet hover-only micro controls sitting outside overflow-hidden so tooltips never clip */}
        <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-2 right-2 flex items-center gap-1">
          {isCutout && (
            <button
              type="button"
              onClick={handleTogglePosition}
              title={
                pos === 'original_position'
                  ? '当前：保留原图位置（点击改为居中）'
                  : '当前：默认居中（点击改为原图位置）'
              }
              className="pointer-events-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#141413]/75 text-white backdrop-blur-xs hover:bg-[#141413] cursor-pointer"
            >
              {pos === 'original_position' ? (
                <>
                  <Crosshair className="w-2.5 h-2.5" />
                  <span>原位</span>
                </>
              ) : (
                <>
                  <Move className="w-2.5 h-2.5" />
                  <span>居中</span>
                </>
              )}
            </button>
          )}

          {hasCutout && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#141413]/75 text-white backdrop-blur-xs">
              {isCutout ? '看原图' : '看抠图'}
            </span>
          )}

          <IconTooltip label="放大查看原图" align="right">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex(index);
              }}
              aria-label="放大查看原图"
              className="pointer-events-auto p-1 rounded-full bg-[#141413]/75 text-white backdrop-blur-xs hover:bg-[#141413] cursor-pointer"
            >
              <Maximize2 className="w-2.5 h-2.5" />
            </button>
          </IconTooltip>
        </div>
      </div>
    );
  };

  return (
    <>
      {isSingle ? (
        <div className="w-full">{renderCard(media[0], 0)}</div>
      ) : (
        <div className="group/carousel relative overflow-visible">
          <div
            ref={trackRef}
            onScroll={recalcTrackScroll}
            onMouseDown={(e) => {
              if (e.button !== 0 || !trackRef.current) return;
              dragState.current = {
                active: true,
                startX: e.clientX,
                startScrollLeft: trackRef.current.scrollLeft,
                didDrag: false
              };
            }}
            className="flex flex-nowrap items-stretch gap-2 overflow-x-auto no-scrollbar scroll-smooth snap-x snap-proximity cursor-grab active:cursor-grabbing"
          >
            {media.map((item, idx) => renderCard(item, idx))}
          </div>

          {canScrollLeft && (
            <div className="opacity-0 group-hover/carousel:opacity-100 transition-opacity duration-150 pointer-events-none absolute top-1/2 -translate-y-1/2 left-2 z-20">
              <span className="pointer-events-auto">
                <IconTooltip label="上一张" align="left">
                  <button
                    type="button"
                    onClick={() => scrollFilmstrip(-280)}
                    aria-label="向左浏览图片"
                    className="w-8 h-8 rounded-full bg-white/92 hover:bg-white text-[#141413] shadow-[0_2px_10px_rgba(20,20,19,0.16)] ring-1 ring-black/[0.06] backdrop-blur-xs flex items-center justify-center cursor-pointer transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </IconTooltip>
              </span>
            </div>
          )}

          {canScrollRight && (
            <div className="opacity-0 group-hover/carousel:opacity-100 transition-opacity duration-150 pointer-events-none absolute top-1/2 -translate-y-1/2 right-2 z-20">
              <span className="pointer-events-auto">
                <IconTooltip label="下一张" align="right">
                  <button
                    type="button"
                    onClick={() => scrollFilmstrip(280)}
                    aria-label="向右浏览图片"
                    className="w-8 h-8 rounded-full bg-white/92 hover:bg-white text-[#141413] shadow-[0_2px_10px_rgba(20,20,19,0.16)] ring-1 ring-black/[0.06] backdrop-blur-xs flex items-center justify-center cursor-pointer transition"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </IconTooltip>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Minimalist Fullscreen Lightbox with prev/next navigation */}
      {lightboxItem && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/82 backdrop-blur-xs flex items-center justify-center p-6 overscroll-none"
          onClick={() => setLightboxIndex(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            aria-label="关闭大图"
            className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {lightboxIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
              }}
              aria-label="上一张原图"
              className="absolute left-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <img
            src={lightboxItem.originalUrl}
            alt="放大原图"
            className="max-w-full max-h-[85vh] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />

          {lightboxIndex < media.length - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) =>
                  prev !== null && prev < media.length - 1 ? prev + 1 : prev
                );
              }}
              aria-label="下一张原图"
              className="absolute right-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {media.length > 1 && (
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/45 text-white/90 text-xs tabular-nums">
              {lightboxIndex + 1} / {media.length}
            </div>
          )}
        </div>
      )}
    </>
  );
}
