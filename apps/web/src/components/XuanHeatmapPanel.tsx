import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getPaletteColor } from '@mydaily/design-tokens';
import { buildInkCellModel, type InkTagInput } from '@mydaily/ink-engine';
import {
  buildMonthCalendar,
  formatDateKey,
  type HeatmapDaySummary,
  type Tag
} from '@mydaily/shared';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  PanelRightClose,
  PanelRightOpen
} from 'lucide-react';
import { InkCellCanvas } from './InkCellCanvas';
import { InkDropMark } from './InkDropMark';
import { IconTooltip } from './IconTooltip';

interface XuanHeatmapPanelProps {
  focusDate: Date;
  onNavigatePeriod: (delta: number) => void;
  heatmapDays: HeatmapDaySummary[];
  tags: Tag[];
  selectedTagId: string | null;
  onSelectTag: (tagId: string | null) => void;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
  onOpenMonthlyShare: () => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function toInkInputs(summary?: HeatmapDaySummary): InkTagInput[] {
  if (!summary) return [];
  return summary.tags.map((t) => ({
    id: t.tagId,
    colorKey: t.colorKey,
    richness: t.richness
  }));
}

export function XuanHeatmapPanel({
  focusDate,
  onNavigatePeriod,
  heatmapDays,
  tags,
  selectedTagId,
  onSelectTag,
  selectedDate,
  onSelectDate,
  onOpenMonthlyShare
}: XuanHeatmapPanelProps) {
  const salt = 9;
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [tagsCollapsed, setTagsCollapsed] = useState(false);
  const [orbTooltip, setOrbTooltip] = useState<{ id: string; name: string; x: number } | null>(null);
  const lastOrbTipRef = useRef<{ name: string; x: number }>({ name: '', x: 40 });
  const tagBarRef = useRef<HTMLDivElement | null>(null);
  const tagScrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollTagsLeft, setCanScrollTagsLeft] = useState(false);
  const [canScrollTagsRight, setCanScrollTagsRight] = useState(false);

  const recalcTagOverflow = useCallback(() => {
    const el = tagScrollRef.current;
    if (!el) {
      setCanScrollTagsLeft(false);
      setCanScrollTagsRight(false);
      return;
    }
    setCanScrollTagsLeft(el.scrollLeft > 2);
    setCanScrollTagsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  const showTooltipForOrb = (tag: Tag, btnEl: HTMLElement) => {
    const barRect = tagBarRef.current?.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    if (!barRect) return;
    const x = btnRect.left - barRect.left + btnRect.width / 2;
    lastOrbTipRef.current = { name: tag.name, x };
    setOrbTooltip({
      id: tag.id,
      name: tag.name,
      x
    });
  };

  const todayKey = formatDateKey(new Date());
  const focusYear = focusDate.getFullYear();
  const focusMonth = focusDate.getMonth();

  const dayMap = useMemo(() => {
    const m = new Map<string, HeatmapDaySummary>();
    for (const d of heatmapDays) m.set(d.date, d);
    return m;
  }, [heatmapDays]);

  const monthSlots = useMemo(
    () => buildMonthCalendar(focusYear, focusMonth),
    [focusYear, focusMonth]
  );

  const visibleDateSet = useMemo(() => {
    const s = new Set<string>();
    monthSlots.forEach((slot) => slot.inCurrentMonth && s.add(slot.dateKey));
    return s;
  }, [monthSlots]);

  const activeDayCount = useMemo(
    () => heatmapDays.filter((d) => visibleDateSet.has(d.date)).length,
    [heatmapDays, visibleDateSet]
  );

  // Only show tags that actually appear in the currently viewed month
  // (plus the currently selected tag, if any, so users are never stuck in a filter state)
  const monthTagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of heatmapDays) {
      if (!visibleDateSet.has(d.date)) continue;
      for (const t of d.tags) {
        counts.set(t.tagId, (counts.get(t.tagId) ?? 0) + (t.entries || 1));
      }
    }
    return counts;
  }, [heatmapDays, visibleDateSet]);

  const visibleTags = useMemo(() => {
    return tags
      .filter((tag) => (monthTagCounts.get(tag.id) ?? 0) > 0 || tag.id === selectedTagId)
      .sort((a, b) => (monthTagCounts.get(b.id) ?? 0) - (monthTagCounts.get(a.id) ?? 0));
  }, [tags, monthTagCounts, selectedTagId]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(recalcTagOverflow);
    const el = tagScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(() => recalcTagOverflow());
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [visibleTags, tagsCollapsed, recalcTagOverflow]);

  // Default the bottom detail bar to today whenever no date is hovered or clicked
  const inspectedDate = hoveredDate ?? selectedDate ?? todayKey;

  const inspectedSummary = dayMap.get(inspectedDate);
  const inspectedInputs = useMemo(() => toInkInputs(inspectedSummary), [inspectedSummary]);
  const inspectedModel = useMemo(
    () => buildInkCellModel(inspectedDate, inspectedInputs, salt),
    [inspectedDate, inspectedInputs, salt]
  );

  const periodTitle = `${focusYear}·${focusMonth + 1}月`;

  return (
    <section className="rounded-2xl bg-white p-4 shadow-[0_2px_20px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.05]">
      {/* Compact Header Row: Month Navigation + Day Count + Monthly Share Export */}
      <div className="flex items-center justify-between gap-1.5 mb-2.5">
        <div className="flex items-center gap-0.5 min-w-0">
          <IconTooltip label="上个月" align="left">
            <button
              type="button"
              onClick={() => onNavigatePeriod(-1)}
              aria-label="上个月"
              className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </IconTooltip>

          <h2 className="font-editorial text-[13.5px] font-semibold text-black tracking-tight whitespace-nowrap px-0.5">
            {periodTitle}
          </h2>

          <IconTooltip label="下个月">
            <button
              type="button"
              onClick={() => onNavigatePeriod(1)}
              aria-label="下个月"
              className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </IconTooltip>

          <span className="text-[10.5px] text-[#999999] ml-0.5 whitespace-nowrap">
            {activeDayCount}天
          </span>
        </div>

        <IconTooltip label="导出月度画卡" align="right">
          <button
            type="button"
            onClick={onOpenMonthlyShare}
            aria-label="导出月度画卡"
            className="p-1.5 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </IconTooltip>
      </div>

      {/* Unified Tight Single-Row Horizontal Scrollable Tag Filter Bar — hidden when the month has no tagged records */}
      {visibleTags.length > 0 && (
        <div ref={tagBarRef} className="relative mb-2.5 h-8 flex items-center gap-1">
        {/* Floating Zero-Shift Tooltip below hovered/clicked ink drop so it never covers 2026·11月 */}
        <div
          style={{
            left: `${Math.max(24, Math.min(280, orbTooltip ? orbTooltip.x : lastOrbTipRef.current.x))}px`,
            opacity: tagsCollapsed && orbTooltip ? 1 : 0,
            transform:
              tagsCollapsed && orbTooltip
                ? 'translate(-50%, 0px)'
                : 'translate(-50%, -3px)'
          }}
          className="pointer-events-none absolute top-full mt-1 z-30 px-2 py-0.5 rounded-md bg-black text-white text-[10.5px] font-medium whitespace-nowrap shadow-md transition-[opacity,transform] duration-150"
        >
          {orbTooltip ? orbTooltip.name : lastOrbTipRef.current.name}
        </div>

        {/* Single Persistent DOM Row wrapped in soft pure-white edge fades */}
        <div className="relative flex-1 min-w-0">
          <div
            ref={tagScrollRef}
            onScroll={recalcTagOverflow}
            onWheel={(e) => {
              const el = tagScrollRef.current;
              if (!el || el.scrollWidth <= el.clientWidth) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
              }
            }}
            className={`flex items-center overflow-x-auto no-scrollbar w-full py-1.5 px-1 transition-[gap] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              tagsCollapsed ? 'gap-2' : 'gap-0.5'
            }`}
            onMouseLeave={() => {
              if (!selectedTagId) setOrbTooltip(null);
            }}
          >
          <button
            type="button"
            onMouseEnter={() => setOrbTooltip(null)}
            onClick={() => {
              onSelectTag(null);
              setOrbTooltip(null);
            }}
            aria-label="全部标签"
            className={`shrink-0 inline-flex items-center justify-center rounded-full font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
              tagsCollapsed
                ? selectedTagId === null
                  ? 'w-[22px] h-[22px] px-0 text-[10px] bg-black text-white'
                  : 'w-[22px] h-[22px] px-0 text-[10px] bg-[#F0F0F0] text-[#666666] hover:bg-[#E5E5E5]'
                : selectedTagId === null
                ? 'h-[24px] px-2 text-[11.5px] bg-[#F2F2F2] text-black'
                : 'h-[24px] px-2 text-[11.5px] bg-transparent text-[#777777] hover:text-black hover:bg-[#F5F5F5]'
            }`}
          >
            <span>全</span>
            <span
              className={`inline-block overflow-hidden whitespace-nowrap transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                tagsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[16px] opacity-100'
              }`}
            >
              部
            </span>
          </button>

          {visibleTags.map((tag) => {
            const active = selectedTagId === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                onMouseEnter={(e) => {
                  if (tagsCollapsed) showTooltipForOrb(tag, e.currentTarget);
                }}
                onMouseLeave={() => {
                  if (tagsCollapsed) {
                    setOrbTooltip((cur) => (cur?.id === tag.id && !active ? null : cur));
                  }
                }}
                onClick={(e) => {
                  const next = active ? null : tag.id;
                  onSelectTag(next);
                  if (tagsCollapsed) {
                    if (next) showTooltipForOrb(tag, e.currentTarget);
                    else setOrbTooltip(null);
                  }
                }}
                aria-label={tag.name}
                className={`inline-flex items-center shrink-0 rounded-full text-[11.5px] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                  tagsCollapsed
                    ? 'p-0 bg-transparent hover:scale-[1.08]'
                    : active
                    ? 'px-1.5 py-0.5 bg-[#F2F2F2] text-black font-medium'
                    : 'px-1.5 py-0.5 bg-transparent text-[#666666] hover:text-black hover:bg-[#F5F5F5]'
                }`}
              >
                <InkDropMark
                  id={tag.id}
                  colorKey={tag.colorKey}
                  size={tagsCollapsed ? 'md' : 'sm'}
                  active={active}
                  salt={salt}
                />
                <span
                  className={`inline-block overflow-hidden whitespace-nowrap transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    tagsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[96px] opacity-100 ml-1'
                  }`}
                >
                  {tag.name}
                </span>
              </button>
            );
          })}
          </div>

          {canScrollTagsLeft && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-white to-transparent"
            />
          )}
          {canScrollTagsRight && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/85 to-transparent"
            />
          )}
        </div>

        <IconTooltip label={tagsCollapsed ? '展开标签' : '收起标签'} align="right">
          <button
            type="button"
            onClick={() => {
              setTagsCollapsed((v) => !v);
              setOrbTooltip(null);
            }}
            aria-label={tagsCollapsed ? '展开标签' : '收起标签'}
            className="shrink-0 p-1 rounded-md text-[#888888] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
          >
            {tagsCollapsed ? (
              <PanelRightOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelRightClose className="w-3.5 h-3.5" />
            )}
          </button>
        </IconTooltip>
      </div>
      )}

      {/* Classic 7-Column Square Month Calendar inside a Unified Fixed-Height Stage (6 rows + detail slot) */}
      <div className="max-w-[286px] mx-auto">
        <div className="grid grid-cols-7 gap-1.5 mb-1 text-center text-[9.5px] text-[#999999]">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        {/* Natural stage hugs the date grid + single compact bottom detail slot with zero trailing blank row */}
        <div className="relative">
          {/* Pale Tea-Garden Illustration filling trailing row spaces & the bottom detail strip */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-x-0 bottom-0 h-[112px] flex items-end justify-center overflow-hidden rounded-b-lg"
          >
            <img
              src="/illustrations/tea-garden-line.jpg"
              alt=""
              draggable={false}
              className="w-full h-full object-cover object-bottom opacity-[0.22] mix-blend-multiply"
            />
          </div>

          <div
            className="relative z-10 grid grid-cols-7 gap-1.5"
            onMouseLeave={() => setHoveredDate(null)}
          >
            {monthSlots.map((slot) => {
              if (!slot.inCurrentMonth) {
                return <div key={slot.dateKey} className="aspect-square" />;
              }
              const summary = dayMap.get(slot.dateKey);
              const inkTags = toInkInputs(summary);
              const hasRecords = inkTags.length > 0;
              const matchesTag =
                !selectedTagId || Boolean(summary?.tags.some((t) => t.tagId === selectedTagId));
              const dimmed = Boolean(selectedTagId && !matchesTag);
              const isSelected = selectedDate === slot.dateKey;
              const isToday = todayKey === slot.dateKey;

              return (
                <button
                  key={slot.dateKey}
                  type="button"
                  onMouseEnter={() => setHoveredDate(slot.dateKey)}
                  onClick={() => onSelectDate(isSelected ? null : slot.dateKey)}
                  title={
                    summary
                      ? `${slot.dateKey} · ${summary.totalEntries}条记录 · ${summary.tags
                          .map((t) => t.name)
                          .join(' · ')}`
                      : `${slot.dateKey} · 留白`
                  }
                  className={`ink-cell-btn relative aspect-square rounded-[6px] overflow-hidden cursor-pointer border p-0 ${
                    isSelected
                      ? 'ring-2 ring-black ring-offset-1 ring-offset-white'
                      : isToday
                      ? 'ring-1 ring-black/50'
                      : ''
                  }`}
                  style={{
                    borderColor: hasRecords ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)',
                    opacity: dimmed ? 0.16 : 1
                  }}
                >
                  <InkCellCanvas dateKey={slot.dateKey} tags={inkTags} pixelSize={52} salt={salt} />
                  <span
                    className="pointer-events-none absolute top-[2px] left-[3px] text-[8.5px] font-medium leading-none"
                    style={{
                      color: hasRecords ? 'rgba(255,255,255,0.92)' : 'rgba(140,140,145,0.75)',
                      textShadow: hasRecords ? '0 1px 2px rgba(0,0,0,0.28)' : 'none'
                    }}
                  >
                    {slot.day}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Compact Bottom Detail Slot — hugs the last row and card bottom with zero hover jitter */}
          <div className="relative z-20 mt-2.5 min-h-[40px] flex items-center">
            {inspectedDate && inspectedModel && (
              <div className="w-full py-0.5 flex items-center gap-2 bg-white/88 backdrop-blur-[1px] rounded-lg">
                <div
                  className="w-8 h-8 rounded-lg overflow-hidden shrink-0 border bg-white/85"
                  style={{ borderColor: 'rgba(0,0,0,0.08)' }}
                >
                  <InkCellCanvas dateKey={inspectedDate} tags={inspectedInputs} pixelSize={64} salt={salt} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-[#101010] truncate">
                      {inspectedDate}{' '}
                      {inspectedSummary
                        ? `· ${inspectedSummary.totalEntries}条 · ${inspectedSummary.tags.length}色`
                        : '· 留白'}
                    </span>
                    {selectedDate && (
                      <button
                        type="button"
                        onClick={() => onSelectDate(null)}
                        className="text-[10px] text-[#777777] hover:text-black underline shrink-0 cursor-pointer"
                      >
                        清除
                      </button>
                    )}
                  </div>

                  {inspectedSummary ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10.5px]">
                        {inspectedModel.tags.map((t, i) => {
                          const tagMeta = inspectedSummary.tags.find((x) => x.tagId === t.id);
                          const pct =
                            inspectedModel.tags.length === 1
                              ? `${Math.round(inspectedModel.singleScale * 100)}%`
                              : `${Math.round((inspectedModel.actualShares[i] ?? 0) * 100)}%`;
                          return (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 font-medium text-[#333333]"
                            >
                              <InkDropMark id={t.id} colorKey={t.colorKey} size="xs" salt={salt} />
                              <span>{tagMeta?.name ?? t.id}</span>
                              <span className="tabular-nums text-[#888888] font-normal">{pct}</span>
                            </span>
                          );
                        })}
                      </div>
                      <div className="flex h-1 rounded-full overflow-hidden mt-1 bg-[#F0F0F0]">
                        {inspectedModel.tags.map((t, i) => {
                          const col = getPaletteColor(t.colorKey);
                          const widthPct =
                            inspectedModel.tags.length === 1
                              ? 100
                              : (inspectedModel.actualShares[i] ?? 0) * 100;
                          return (
                            <div
                              key={t.id}
                              style={{
                                width: `${widthPct}%`,
                                backgroundColor: col.hex,
                                opacity:
                                  inspectedModel.tags.length === 1
                                    ? Math.min(1, 0.45 + (inspectedModel.singleScale - 0.74) * 1.5)
                                    : 1
                              }}
                            />
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#888888] mt-0.5">这一天还是留白，写一笔就能染上颜色</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
