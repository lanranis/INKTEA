import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CutoutPosition,
  Entry,
  MediaDisplayMode,
  ProfileStickerPlacement,
  StickerVaultItem,
  Tag,
  User
} from '@mydaily/shared';
import {
  MapPin,
  Minus,
  Pencil,
  Plus,
  Quote,
  RotateCcw,
  RotateCw,
  Share2,
  Trash2,
  X
} from 'lucide-react';
import { getTightStickerUrl } from '../lib/tight-sticker';
import { EmptyState } from './EmptyStateIllustration';
import { EntryTagRow } from './EntryTagRow';
import { IconTooltip } from './IconTooltip';
import { InkDropMark } from './InkDropMark';
import { MediaGallery } from './MediaGallery';
import { UserAvatar } from './UserAvatar';
import { YearHeatmapPanel } from './YearHeatmapPanel';

interface PersonalProfilePageProps {
  user: User;
  entries: Entry[];
  tags: Tag[];
  stickers: StickerVaultItem[];
  isArranging: boolean;
  draftPlacements: ProfileStickerPlacement[];
  onChangePlacements: (next: ProfileStickerPlacement[]) => void;
  onQuickSaveStickers?: (next: ProfileStickerPlacement[]) => Promise<void>;
  onSelectLocationFilter: (loc: string) => void;
  onSelectTagFilter: (tagId: string) => void;
  onQuoteEntry: (entryId: string) => void;
  onEditEntry: (entry: Entry) => void;
  onShareEntry: (entry: Entry) => void;
  onDeleteEntry: (entryId: string) => Promise<void>;
  confirmDeleteEntryId: string | null;
  onToggleMedia: (
    entryId: string,
    mediaId: string,
    patch: { displayMode?: MediaDisplayMode; cutoutPosition?: CutoutPosition }
  ) => void;
  onJumpToEntryInHome: (entryId: string) => void;
  onOpenComposer?: () => void;
  onOpenEditProfile?: () => void;
}

function formatPostTime(recordedDate: string, recordedAt: string): string {
  const dt = new Date(recordedAt);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${recordedDate} · ${hh}:${mm}`;
}

function TightStickerImg({
  stickerUrl,
  subjectBbox,
  alt
}: {
  stickerUrl: string;
  subjectBbox: StickerVaultItem['subjectBbox'];
  alt: string;
}) {
  const [src, setSrc] = useState<string>(stickerUrl);

  useEffect(() => {
    let alive = true;
    void getTightStickerUrl(stickerUrl, subjectBbox).then((tight) => {
      if (alive) setSrc(tight);
    });
    return () => {
      alive = false;
    };
  }, [stickerUrl, subjectBbox]);

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className="w-full h-full object-contain select-none pointer-events-none"
    />
  );
}

export function PersonalProfilePage({
  user,
  entries,
  tags,
  stickers,
  isArranging,
  draftPlacements,
  onChangePlacements,
  onQuickSaveStickers,
  onSelectLocationFilter,
  onSelectTagFilter,
  onQuoteEntry,
  onEditEntry,
  onShareEntry,
  onDeleteEntry,
  confirmDeleteEntryId,
  onToggleMedia,
  onJumpToEntryInHome,
  onOpenComposer,
  onOpenEditProfile
}: PersonalProfilePageProps) {
  const [activeTab, setActiveTab] = useState<'feed' | 'stickers'>('feed');
  const [selectedYearDate, setSelectedYearDate] = useState<string | null>(null);
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [draggingMediaId, setDraggingMediaId] = useState<string | null>(null);
  const [quickPlacements, setQuickPlacements] = useState<ProfileStickerPlacement[] | null>(null);
  const [highlightedProfileEntryId, setHighlightedProfileEntryId] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef(false);
  const quickPlacementsRef = useRef<ProfileStickerPlacement[] | null>(null);
  const draftPlacementsRef = useRef<ProfileStickerPlacement[]>(draftPlacements);
  draftPlacementsRef.current = draftPlacements;

  const dragRef = useRef<{
    mediaId: string;
    mode: 'arrange' | 'browse';
    moved: boolean;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    stageW: number;
    stageH: number;
  } | null>(null);

  const stickerMap = useMemo(
    () => new Map(stickers.map((s) => [s.mediaId, s])),
    [stickers]
  );

  // Deduplicate drawer visually by stickerUrl while preferring already-placed or newest mediaId
  const drawerStickers = useMemo(() => {
    const placedIds = new Set(draftPlacements.map((p) => p.mediaId));
    const seenUrl = new Set<string>();
    const list: StickerVaultItem[] = [];

    // First keep any placed items so they show accurately as on-canvas
    for (const st of stickers) {
      if (placedIds.has(st.mediaId) && !seenUrl.has(st.stickerUrl)) {
        seenUrl.add(st.stickerUrl);
        list.push(st);
      }
    }
    for (const st of stickers) {
      if (!seenUrl.has(st.stickerUrl)) {
        seenUrl.add(st.stickerUrl);
        list.push(st);
      }
    }
    return list;
  }, [stickers, draftPlacements]);

  useEffect(() => {
    if (!isArranging) {
      setSelectedStickerId(null);
    } else if (!selectedStickerId && draftPlacements[0]) {
      setSelectedStickerId(draftPlacements[0].mediaId);
    }
  }, [isArranging, draftPlacements, selectedStickerId]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const ds = dragRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;

      if (!ds.moved) {
        if (Math.hypot(dx, dy) <= 3) return;
        ds.moved = true;
        suppressNextClickRef.current = true;
        setDraggingMediaId(ds.mediaId);
        if (ds.mode === 'browse') {
          quickPlacementsRef.current = user.profileStickers;
          setQuickPlacements(user.profileStickers);
        }
      }

      const nextX = Math.max(0, Math.min(88, ds.origXPct + (dx / ds.stageW) * 100));
      const nextY = Math.max(0, Math.min(80, ds.origYPct + (dy / ds.stageH) * 100));

      if (ds.mode === 'arrange') {
        onChangePlacements(
          draftPlacementsRef.current.map((p) =>
            p.mediaId === ds.mediaId
              ? { ...p, xPct: Number(nextX.toFixed(2)), yPct: Number(nextY.toFixed(2)) }
              : p
          )
        );
      } else {
        const base = quickPlacementsRef.current ?? user.profileStickers;
        const next = base.map((p) =>
          p.mediaId === ds.mediaId
            ? { ...p, xPct: Number(nextX.toFixed(2)), yPct: Number(nextY.toFixed(2)) }
            : p
        );
        quickPlacementsRef.current = next;
        setQuickPlacements(next);
      }
    };

    const onPointerUp = () => {
      const ds = dragRef.current;
      dragRef.current = null;
      setDraggingMediaId(null);

      if (ds && ds.mode === 'browse' && ds.moved) {
        const finalPlacements = quickPlacementsRef.current;
        quickPlacementsRef.current = null;
        setQuickPlacements(null);
        if (finalPlacements && onQuickSaveStickers) {
          void onQuickSaveStickers(finalPlacements);
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [onChangePlacements, onQuickSaveStickers, user.profileStickers]);

  const handleStickerClickInBrowse = (entryId: string) => {
    const dom = document.getElementById(`profile-entry-${entryId}`);
    if (dom) {
      setActiveTab('feed');
      dom.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedProfileEntryId(entryId);
      window.setTimeout(() => {
        setHighlightedProfileEntryId((cur) => (cur === entryId ? null : cur));
      }, 1600);
    } else {
      onJumpToEntryInHome(entryId);
    }
  };

  const adjustSticker = (
    mediaId: string,
    updater: (cur: ProfileStickerPlacement) => ProfileStickerPlacement
  ) => {
    onChangePlacements(draftPlacements.map((p) => (p.mediaId === mediaId ? updater(p) : p)));
  };

  const removePlacedSticker = (mediaId: string) => {
    const next = draftPlacements.filter((p) => p.mediaId !== mediaId);
    onChangePlacements(next);
    setSelectedStickerId(next[0]?.mediaId ?? null);
  };

  const addStickerFromDrawer = (item: StickerVaultItem) => {
    if (draftPlacements.some((p) => p.mediaId === item.mediaId)) return;
    if (draftPlacements.length >= 12) return;
    const idx = draftPlacements.length;
    const nextPlacement: ProfileStickerPlacement = {
      mediaId: item.mediaId,
      xPct: Math.min(82, 48 + ((idx * 13) % 34)),
      yPct: Math.min(72, 18 + ((idx * 19) % 48)),
      rot: ((idx % 2 === 0 ? 1 : -1) * (6 + (idx * 5) % 10)),
      scale: 1
    };
    onChangePlacements([...draftPlacements, nextPlacement]);
    setSelectedStickerId(item.mediaId);
  };

  const activePlacements = isArranging
    ? draftPlacements
    : quickPlacements ?? user.profileStickers;
  const selectedPlacement = isArranging
    ? draftPlacements.find((p) => p.mediaId === selectedStickerId) ?? null
    : null;
  const isCenter = user.profileAlign === 'center';
  const hasCanvasStage = isArranging || activePlacements.length > 0;
  const hasRichIdentity = Boolean(user.statusText?.trim() || user.bio?.trim());
  const stageHeightClass = hasCanvasStage
    ? 'min-h-[290px] sm:min-h-[360px]'
    : hasRichIdentity
      ? 'py-8 sm:py-11'
      : 'py-5 sm:py-7';

  const visibleEntries = useMemo(
    () =>
      selectedYearDate
        ? entries.filter((e) => e.recordedDate === selectedYearDate)
        : entries,
    [entries, selectedYearDate]
  );

  return (
    <main className="max-w-[1080px] mx-auto px-4 sm:px-6 pb-12 pt-2">
      {/* Pure Share-Ready Personal Profile Sticker Canvas (Full 1080px width matching top/bottom stage) */}
      <section
        ref={stageRef}
        onClick={() => {
          if (isArranging) setSelectedStickerId(null);
        }}
        className={`relative w-full ${hasCanvasStage ? 'min-h-[290px] sm:min-h-[360px]' : ''} rounded-3xl transition-colors select-none ${
          isArranging
            ? 'profile-dot-grid bg-[#FCFCFC] overflow-visible'
            : 'bg-white overflow-hidden'
        }`}
      >
        {/* Layer 1 (z-10): Free-placed White-Bordered Stickers (Always underneath text!) */}
        <div className="absolute inset-0 z-10 overflow-visible">
          {activePlacements.map((placement) => {
            const meta = stickerMap.get(placement.mediaId);
            if (!meta) return null;
            const selected = isArranging && selectedStickerId === placement.mediaId;
            const isDraggingThis = draggingMediaId === placement.mediaId;
            const scale = placement.scale ?? 1;
            const effectiveScale = isDraggingThis ? Number((scale * 1.07).toFixed(3)) : scale;

            return (
              <div
                key={placement.mediaId}
                style={{
                  left: `${placement.xPct}%`,
                  top: `${placement.yPct}%`,
                  width: 'clamp(64px, 16vw, 104px)',
                  height: 'clamp(64px, 16vw, 104px)',
                  zIndex: isDraggingThis ? 25 : selected ? 15 : 10
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  if (!isArranging) {
                    handleStickerClickInBrowse(meta.entryId);
                  } else {
                    setSelectedStickerId(placement.mediaId);
                  }
                }}
                onWheel={(e) => {
                  if (!isArranging) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedStickerId(placement.mediaId);
                  const delta = e.deltaY < 0 ? 0.08 : -0.08;
                  adjustSticker(placement.mediaId, (c) => ({
                    ...c,
                    scale: Math.max(0.6, Math.min(1.65, Number(((c.scale ?? 1) + delta).toFixed(2))))
                  }));
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const rect = stageRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  suppressNextClickRef.current = false;

                  if (isArranging) {
                    setSelectedStickerId(placement.mediaId);
                  }
                  dragRef.current = {
                    mediaId: placement.mediaId,
                    mode: isArranging ? 'arrange' : 'browse',
                    moved: false,
                    startX: e.clientX,
                    startY: e.clientY,
                    origXPct: placement.xPct,
                    origYPct: placement.yPct,
                    stageW: rect.width,
                    stageH: rect.height
                  };
                }}
                className={`group/st absolute select-none outline-none focus:outline-none ${
                  isDraggingThis
                    ? 'cursor-grabbing touch-none'
                    : 'cursor-grab active:cursor-grabbing touch-none'
                }`}
              >
                <div
                  style={{
                    transform: `rotate(${placement.rot}deg) scale(${effectiveScale})`,
                    filter: isDraggingThis
                      ? 'drop-shadow(0 16px 24px rgba(0,0,0,0.20))'
                      : selected
                        ? 'drop-shadow(0 6px 14px rgba(0,0,0,0.14))'
                        : undefined,
                    transition: isDraggingThis
                      ? 'transform 120ms ease-out, filter 120ms ease-out'
                      : 'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1), filter 200ms ease-out'
                  }}
                  className={`w-full h-full outline-none border-0 ring-0 ${
                    !isArranging && !isDraggingThis ? 'group-hover/st:scale-[1.06]' : ''
                  }`}
                >
                  <TightStickerImg
                    stickerUrl={meta.stickerUrl}
                    subjectBbox={meta.subjectBbox}
                    alt="个人扉页贴纸"
                  />
                </div>

                {/* Hover Top-Right Remove Button (Available directly on profile & in arrange mode, borderless) */}
                {!isDraggingThis && (
                  <button
                    type="button"
                    aria-label="移除贴纸"
                    title="移除贴纸"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isArranging) {
                        removePlacedSticker(placement.mediaId);
                      } else if (onQuickSaveStickers) {
                        const next = user.profileStickers.filter(
                          (p) => p.mediaId !== placement.mediaId
                        );
                        void onQuickSaveStickers(next);
                      }
                    }}
                    className="opacity-0 group-hover/st:opacity-100 focus:opacity-100 transition-opacity absolute -top-1.5 -right-1.5 z-30 w-5 h-5 rounded-full bg-black/85 hover:bg-black text-white shadow-sm flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}

                {/* Browse-Mode Subtle Hover Date Tooltip (Unrotated, clamped inside narrow screens) */}
                {!isArranging && !isDraggingThis && (
                  <div className="pointer-events-none opacity-0 group-hover/st:opacity-100 transition-opacity absolute -bottom-6 left-1/2 -translate-x-1/2 z-30 max-w-[160px] truncate px-2 py-0.5 rounded-md bg-black text-white text-[10.5px] whitespace-nowrap shadow-sm">
                    {meta.recordedDate.slice(5)}
                    {meta.locationName ? ` · ${meta.locationName}` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Fixed Stationary Sticker Control Pill (Never moves when rotating or scaling!) */}
        {isArranging && selectedPlacement && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 bg-black text-white rounded-full px-2.5 py-1 text-[11px] shadow-lg whitespace-nowrap"
          >
            <button
              type="button"
              title="逆时针旋转"
              onClick={() =>
                adjustSticker(selectedPlacement.mediaId, (c) => ({
                  ...c,
                  rot: ((c.rot - 12 + 180) % 360) - 180
                }))
              }
              className="p-1 rounded-full hover:bg-white/15 cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="顺时针旋转"
              onClick={() =>
                adjustSticker(selectedPlacement.mediaId, (c) => ({
                  ...c,
                  rot: ((c.rot + 12 + 180) % 360) - 180
                }))
              }
              className="p-1 rounded-full hover:bg-white/15 cursor-pointer transition"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <span className="h-3 w-px bg-white/20 mx-0.5" />
            <button
              type="button"
              title="缩小"
              onClick={() =>
                adjustSticker(selectedPlacement.mediaId, (c) => ({
                  ...c,
                  scale: Math.max(0.6, Number(((c.scale ?? 1) - 0.12).toFixed(2)))
                }))
              }
              className="p-1 rounded-full hover:bg-white/15 cursor-pointer transition"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="tabular-nums text-[10.5px] text-white/75 min-w-[34px] text-center">
              {Math.round((selectedPlacement.scale ?? 1) * 100)}%
            </span>
            <button
              type="button"
              title="放大"
              onClick={() =>
                adjustSticker(selectedPlacement.mediaId, (c) => ({
                  ...c,
                  scale: Math.min(1.65, Number(((c.scale ?? 1) + 0.12).toFixed(2)))
                }))
              }
              className="p-1 rounded-full hover:bg-white/15 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <span className="h-3 w-px bg-white/20 mx-0.5" />
            <button
              type="button"
              title="收回贴纸匣"
              onClick={() => removePlacedSticker(selectedPlacement.mediaId)}
              className="p-1 rounded-full text-red-300 hover:bg-white/15 hover:text-red-200 cursor-pointer transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Layer 2 (z-20): Personal Identity Copy aligned with the 640px feed column below, while stickers span the full 1080px width */}
        <div
          className={`relative z-20 ${stageHeightClass} ${
            hasCanvasStage ? 'py-8 sm:py-10 justify-center' : 'justify-center'
          } pointer-events-none flex flex-col max-w-[640px] mx-auto w-full px-2 sm:px-0 ${
            isCenter ? 'items-center text-center' : 'items-start text-left'
          }`}
        >
          <div
            className={`${hasRichIdentity ? 'space-y-3' : 'space-y-2.5'} max-w-[420px] w-full ${
              isCenter ? 'flex flex-col items-center' : ''
            }`}
          >
            <div
              className={`flex gap-3 sm:gap-3.5 max-w-full ${
                isCenter ? 'flex-col items-center' : 'items-center'
              }`}
            >
              <UserAvatar user={user} size="xl" className="!w-12 !h-12 sm:!w-16 sm:!h-16" />

              <div className={`min-w-0 flex-1 ${isCenter ? 'flex flex-col items-center' : ''}`}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h1 className="text-xl sm:text-[26px] font-bold tracking-tight text-black text-halo-guard whitespace-nowrap">
                    {user.nickname}
                  </h1>
                  {user.handle && (
                    <span className="text-xs text-[#777777] font-mono text-halo-guard whitespace-nowrap">
                      @{user.handle}
                    </span>
                  )}
                </div>

                {user.statusText ? (
                  <span className="inline-block max-w-full truncate mt-1.5 px-2.5 py-0.5 rounded-full bg-white/92 ring-1 ring-black/[0.07] text-[11.5px] sm:text-xs text-[#222222] font-medium shadow-2xs">
                    {user.statusText}
                  </span>
                ) : (
                  !isArranging &&
                  onOpenEditProfile && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenEditProfile();
                      }}
                      className="pointer-events-auto inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full border border-dashed border-[#D6D6DA] hover:border-[#999999] bg-white/80 text-[11px] text-[#9A9AA0] hover:text-[#444444] transition cursor-pointer"
                    >
                      <span>+ 添加此刻状态</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {user.bio ? (
              <p className="text-[13.5px] sm:text-[14.5px] leading-[1.72] sm:leading-[1.76] text-[#141414] whitespace-pre-wrap break-words text-halo-guard">
                {user.bio}
              </p>
            ) : (
              !isArranging &&
              onOpenEditProfile && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenEditProfile();
                  }}
                  className="pointer-events-auto text-left text-[13px] leading-[1.7] text-[#A8A8AE] hover:text-[#555555] transition cursor-pointer"
                >
                  还没有个性签名，点这里写一句关于自己的话吧…
                </button>
              )
            )}
          </div>
        </div>
      </section>

      {/* Sticker Drawer (Shown ONLY while arranging stickers, full width matching sticker canvas) */}
      {isArranging && (
        <div className="mt-3 w-full rounded-2xl bg-[#F6F6F6] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 shrink-0">
            <span className="text-xs font-semibold text-black">我的贴纸收集匣</span>
            <span className="text-[11px] text-[#888888]">
              {drawerStickers.length > 0
                ? '点击任意贴纸贴入上方留白处'
                : '在「写图文」里用 AI 抠出的白边贴纸会自动收纳到这里'}
            </span>
          </div>

          {drawerStickers.length === 0 ? (
            <div className="w-full">
              <EmptyState
                size="sm"
                scene="stickers-empty"
                title="收集匣里还没有贴纸"
                description="去「写图文」抠一张白边贴纸，就能自由贴满上方留白处"
                className="!py-2"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
              {drawerStickers.map((item) => {
                const alreadyOnStage = draftPlacements.some(
                  (p) =>
                    p.mediaId === item.mediaId ||
                    stickerMap.get(p.mediaId)?.stickerUrl === item.stickerUrl
                );
                return (
                  <button
                    key={item.mediaId}
                    type="button"
                    disabled={alreadyOnStage}
                    onClick={() => addStickerFromDrawer(item)}
                    title={
                      alreadyOnStage
                        ? '已在上方扉页中'
                        : `${item.recordedDate}${item.locationName ? ` · ${item.locationName}` : ''}`
                    }
                    className={`w-12 h-12 rounded-xl p-1.5 flex items-center justify-center shrink-0 transition ${
                      alreadyOnStage
                        ? 'bg-white/50 opacity-35 cursor-default'
                        : 'bg-white ring-1 ring-black/[0.08] hover:scale-105 cursor-pointer shadow-2xs'
                    }`}
                  >
                    <TightStickerImg
                      stickerUrl={item.stickerUrl}
                      subjectBbox={item.subjectBbox}
                      alt="抽屉贴纸"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full-Year Watercolor Heatmap */}
      {!isArranging && (
        <YearHeatmapPanel
          tags={tags}
          entries={entries}
          selectedDate={selectedYearDate}
          onSelectDate={(d) => {
            setSelectedYearDate(d);
            if (d) setActiveTab('feed');
          }}
          onToggleMedia={onToggleMedia}
          refreshSignal={entries.length}
        />
      )}

      {/* Lower Content Column: Clean Threads Tabs (全部动态 / 贴纸图鉴) */}
      <div className="max-w-[640px] mx-auto pt-6">
        <div className="flex items-center justify-between gap-3 border-b border-[#EFEFEF] text-xs font-medium mb-2">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className={`pb-2.5 -mb-px border-b-2 transition cursor-pointer ${
                activeTab === 'feed'
                  ? 'border-black text-black font-semibold'
                  : 'border-transparent text-[#888888] hover:text-black'
              }`}
            >
              全部动态 {visibleEntries.length}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stickers')}
              className={`pb-2.5 -mb-px border-b-2 transition cursor-pointer ${
                activeTab === 'stickers'
                  ? 'border-black text-black font-semibold'
                  : 'border-transparent text-[#888888] hover:text-black'
              }`}
            >
              贴纸图鉴 {stickers.length}
            </button>
          </div>

          {selectedYearDate && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 mb-1.5 rounded-full bg-[#F5F5F5] text-[11px] text-black font-normal tabular-nums">
              <span>{selectedYearDate}</span>
              <button
                type="button"
                onClick={() => setSelectedYearDate(null)}
                aria-label="清除日期筛选"
                className="text-[#888888] hover:text-black cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>

        {activeTab === 'stickers' ? (
          stickers.length === 0 ? (
            <EmptyState
              scene="stickers-empty"
              title="贴纸收藏册还空着呢"
              description="在「写图文」里传一张生活照，AI 会帮你把咖啡杯、落叶或小物件一键抠成白边贴纸。"
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3">
              {stickers.map((st) => (
                <button
                  key={st.mediaId}
                  type="button"
                  onClick={() => handleStickerClickInBrowse(st.entryId)}
                  className="group text-left rounded-2xl bg-[#FAFAFA] hover:bg-[#F2F2F2] ring-1 ring-inset ring-black/[0.05] p-3.5 flex flex-col justify-between aspect-square transition cursor-pointer"
                >
                  <div className="flex-1 flex items-center justify-center p-2 transition-transform duration-200 group-hover:scale-105">
                    <div className="w-24 h-24">
                      <TightStickerImg
                        stickerUrl={st.stickerUrl}
                        subjectBbox={st.subjectBbox}
                        alt="贴纸图鉴"
                      />
                    </div>
                  </div>
                  <div className="w-full space-y-0.5 pt-1">
                    <div className="text-[11px] text-[#888888] tabular-nums truncate">
                      {st.recordedDate}
                      {st.locationName ? ` · ${st.locationName}` : ''}
                    </div>
                    <div className="text-xs text-[#222222] truncate">
                      {st.entryContent || '图文记录'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : visibleEntries.length === 0 ? (
          selectedYearDate ? (
            <EmptyState
              scene="day-blank"
              title={`${selectedYearDate} 是一页安静的留白`}
              description="那天没有留下字句，也许正忙着认真生活。"
            />
          ) : (
            <EmptyState
              scene="profile-feed-empty"
              title="你的故事册还是崭新的"
              description="记下第一条日常后，这里会按时间慢慢长成一本只属于你的手帐。"
            />
          )
        ) : (
          <div className="divide-y divide-[#F0F0F0]">
            {visibleEntries.map((entry) => {
              const isHighlighted = highlightedProfileEntryId === entry.id;
              const isConfirmingDelete = confirmDeleteEntryId === entry.id;

              return (
                <article
                  key={entry.id}
                  id={`profile-entry-${entry.id}`}
                  className={`group/post flex gap-3.5 py-5 transition-all duration-500 ${
                    isHighlighted
                      ? 'bg-[#F7F7F7] ring-1 ring-black/[0.08] rounded-2xl px-3 -mx-3'
                      : ''
                  }`}
                >
                  <div className="flex flex-col items-center shrink-0 pt-0.5">
                    <UserAvatar user={user} size="md" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1 sm:gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                        <span className="text-[14px] font-semibold text-black whitespace-nowrap">
                          {user.nickname}
                        </span>
                        <span className="text-[11.5px] text-[#999999] whitespace-nowrap tabular-nums">
                          {formatPostTime(entry.recordedDate, entry.recordedAt)}
                        </span>
                        {entry.locationName && (
                          <button
                            type="button"
                            onClick={() => onSelectLocationFilter(entry.locationName!)}
                            className="inline-flex items-center gap-0.5 text-[11.5px] text-[#777777] hover:text-black transition cursor-pointer whitespace-nowrap max-w-[180px]"
                          >
                            <span>·</span>
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{entry.locationName}</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        <div
                          className={`transition-opacity flex items-center gap-0.5 ${
                            isConfirmingDelete
                              ? 'opacity-100'
                              : 'opacity-0 group-hover/post:opacity-100'
                          }`}
                        >
                          <IconTooltip label="引用这条">
                            <button
                              type="button"
                              onClick={() => onQuoteEntry(entry.id)}
                              className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                            >
                              <Quote className="w-3.5 h-3.5" />
                            </button>
                          </IconTooltip>
                          <IconTooltip label="编辑记录">
                            <button
                              type="button"
                              onClick={() => onEditEntry(entry)}
                              className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </IconTooltip>
                          <IconTooltip label="导出分享图">
                            <button
                              type="button"
                              onClick={() => onShareEntry(entry)}
                              className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                          </IconTooltip>
                          <IconTooltip
                            label={isConfirmingDelete ? '再次点击确认删除' : '删除记录'}
                            align="right"
                          >
                            <button
                              type="button"
                              onClick={() => void onDeleteEntry(entry.id)}
                              className={
                                isConfirmingDelete
                                  ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] text-[11px] font-medium cursor-pointer transition'
                                  : 'p-1.5 rounded-full text-[#999999] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer transition'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {isConfirmingDelete && <span>确认删除</span>}
                            </button>
                          </IconTooltip>
                        </div>
                      </div>
                    </div>

                    {entry.content && (
                      <p className="text-[14.5px] leading-[1.68] text-[#101010] whitespace-pre-wrap break-words">
                        {entry.content}
                      </p>
                    )}

                    {entry.quotedEntry && (
                      <button
                        type="button"
                        onClick={() => handleStickerClickInBrowse(entry.quotedEntry!.id)}
                        className="w-full text-left bg-[#F6F6F6] hover:bg-[#EFEFEF] rounded-xl px-3.5 py-2.5 space-y-1 transition cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                          {entry.quotedEntry.tags[0] && (
                            <InkDropMark
                              id={`pq-${entry.quotedEntry.tags[0].id}`}
                              colorKey={entry.quotedEntry.tags[0].colorKey}
                              size="xs"
                            />
                          )}
                          <span className="tabular-nums">
                            引用 · {entry.quotedEntry.recordedDate}
                          </span>
                        </div>
                        <p className="text-[12.5px] leading-relaxed text-[#444444] line-clamp-2">
                          {entry.quotedEntry.content || '[图文记录]'}
                        </p>
                      </button>
                    )}

                    <MediaGallery
                      media={entry.media}
                      onToggleMedia={(mediaId, patch) =>
                        onToggleMedia(entry.id, mediaId, patch)
                      }
                    />

                    <EntryTagRow tags={entry.tags} onSelectTag={onSelectTagFilter} />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
