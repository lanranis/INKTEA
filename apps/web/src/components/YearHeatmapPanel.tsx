import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InkTagInput } from '@mydaily/ink-engine';
import {
  formatDateKey,
  type CutoutPosition,
  type Entry,
  type HeatmapDaySummary,
  type MediaDisplayMode,
  type Tag
} from '@mydaily/shared';
import {
  ChevronLeft,
  ChevronRight,
  History,
  MapPin,
  RefreshCw,
  Tag as TagIcon,
  X
} from 'lucide-react';
import { api } from '../lib/api';
import { useSmartPopover } from '../lib/use-smart-popover';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { EmptyState } from './EmptyStateIllustration';
import { EntryTagRow } from './EntryTagRow';
import { IconTooltip } from './IconTooltip';
import { InkCellCanvas } from './InkCellCanvas';
import { InkDropMark } from './InkDropMark';
import { MediaGallery } from './MediaGallery';

interface YearHeatmapPanelProps {
  tags: Tag[];
  entries: Entry[];
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
  onToggleMedia?: (
    entryId: string,
    mediaId: string,
    patch: { displayMode?: MediaDisplayMode; cutoutPosition?: CutoutPosition }
  ) => void;
  /** Increment or change when entries mutate so the current year reloads */
  refreshSignal: number;
}

interface YearCellSlot {
  dateKey: string;
  inYear: boolean;
  monthIndex: number; // 0..11
  day: number;
}

interface YearGridModel {
  weeks: YearCellSlot[][];
  monthLabels: Array<{ weekIndex: number; label: string }>;
}

const WEEKDAY_LABELS = ['一', '', '三', '', '五', '', '日'];
const WEEKDAY_FULL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const MIN_MEMORY_DAYS = 7;
const MIN_OLD_DAY_AGE = 3; // Prefer memories at least 3 days old
const HOP_DELAYS_MS = [50, 56, 64, 74, 86, 102, 120, 144, 172, 206, 248, 298, 360, 440, 540];

function buildYearGrid(year: number): YearGridModel {
  const jan1 = new Date(year, 0, 1);
  const dec31 = new Date(year, 11, 31);

  const startOffset = (jan1.getDay() + 6) % 7;
  const start = new Date(year, 0, 1 - startOffset);

  const endOffset = (7 - ((dec31.getDay() + 6) % 7) - 1) % 7;
  const end = new Date(year, 11, 31 + endOffset);

  const weeks: YearCellSlot[][] = [];
  const monthLabels: Array<{ weekIndex: number; label: string }> = [];
  const seenMonth = new Set<number>();

  const cursor = new Date(start);
  while (cursor <= end) {
    const weekIdx = weeks.length;
    const col: YearCellSlot[] = [];
    for (let d = 0; d < 7; d++) {
      const inYear = cursor.getFullYear() === year;
      const monthIndex = cursor.getMonth();
      const day = cursor.getDate();
      if (inYear && day <= 7 && !seenMonth.has(monthIndex)) {
        seenMonth.add(monthIndex);
        monthLabels.push({ weekIndex: weekIdx, label: `${monthIndex + 1}月` });
      }
      col.push({
        dateKey: formatDateKey(cursor),
        inYear,
        monthIndex,
        day
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(col);
  }

  return { weeks, monthLabels };
}

function toInkInputs(summary?: HeatmapDaySummary): InkTagInput[] {
  if (!summary) return [];
  return summary.tags.map((t) => ({
    id: t.tagId,
    colorKey: t.colorKey,
    richness: t.richness
  }));
}

function formatMemoryHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const wd = WEEKDAY_FULL[dt.getDay()] ?? '';
  return `${y} 年 ${m} 月 ${d} 日 · ${wd}`;
}

function formatEntryClock(recordedAt: string): string {
  const dt = new Date(recordedAt);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function YearHeatmapPanel({
  tags,
  entries,
  selectedDate,
  onSelectDate,
  onToggleMedia,
  refreshSignal
}: YearHeatmapPanelProps) {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [days, setDays] = useState<HeatmapDaySummary[]>([]);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  // Tag filter popup state (multi-select)
  const [activeTagIds, setActiveTagIds] = useState<string[]>([]);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);

  // Memory roulette ("翻阅旧日") state
  const [rollingDate, setRollingDate] = useState<string | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [memoryDate, setMemoryDate] = useState<string | null>(null);
  const [memoryEntries, setMemoryEntries] = useState<Entry[]>([]);
  const [loadingMemory, setLoadingMemory] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tagPopoverRef = useRef<HTMLDivElement | null>(null);
  const tagTriggerRef = useRef<HTMLDivElement | null>(null);
  const tagDialogRef = useRef<HTMLDivElement | null>(null);
  const rollTimersRef = useRef<number[]>([]);
  const lastMemoryDateRef = useRef<string | null>(null);
  const tagPopoverStyle = useSmartPopover({
    open: tagPopoverOpen,
    triggerRef: tagTriggerRef,
    popoverRef: tagDialogRef,
    preferredAlign: 'left',
    preferredPlacement: 'bottom'
  });

  const clearRollTimers = useCallback(() => {
    for (const id of rollTimersRef.current) {
      window.clearTimeout(id);
    }
    rollTimersRef.current = [];
  }, []);

  useEffect(() => () => clearRollTimers(), [clearRollTimers]);

  useEffect(() => {
    let alive = true;
    void api
      .getHeatmap(`${year}-01-01`, `${year}-12-31`)
      .then((res) => {
        if (alive) setDays(res.days);
      })
      .catch(() => {
        if (alive) setDays([]);
      });
    return () => {
      alive = false;
    };
  }, [year, refreshSignal]);

  // Lock background page scroll while the Memory Modal is open
  useBodyScrollLock(Boolean(memoryDate));

  // Close tag popover on outside click or Escape; close memory modal on Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        tagPopoverOpen &&
        tagPopoverRef.current &&
        !tagPopoverRef.current.contains(e.target as Node)
      ) {
        setTagPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (memoryDate) {
          setMemoryDate(null);
        } else if (tagPopoverOpen) {
          setTagPopoverOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [tagPopoverOpen, memoryDate]);

  // On narrow screens, auto-scroll horizontal track to the current/latest end of the year
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || year !== currentYear) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
    }
  }, [year, currentYear, days.length]);

  const { weeks, monthLabels } = useMemo(() => buildYearGrid(year), [year]);

  // Count how many days each tag appears in the viewed year
  const tagDayCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of days) {
      for (const t of d.tags) {
        counts.set(t.tagId, (counts.get(t.tagId) ?? 0) + 1);
      }
    }
    return counts;
  }, [days]);

  // Sort tags so tags used in this year appear first
  const orderedTags = useMemo(() => {
    return [...tags].sort((a, b) => {
      const ca = tagDayCountMap.get(a.id) ?? 0;
      const cb = tagDayCountMap.get(b.id) ?? 0;
      if (cb !== ca) return cb - ca;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [tags, tagDayCountMap]);

  const activeTagIdSet = useMemo(() => new Set(activeTagIds), [activeTagIds]);

  const activeTags = useMemo(
    () => activeTagIds.map((id) => tags.find((t) => t.id === id)).filter((t): t is Tag => Boolean(t)),
    [tags, activeTagIds]
  );

  const toggleTagSelection = useCallback((tagId: string) => {
    setActiveTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  }, []);

  // Apply multi-tag filter to displayed day summaries
  const filteredDays = useMemo(() => {
    if (activeTagIdSet.size === 0) return days;
    const list: HeatmapDaySummary[] = [];
    for (const d of days) {
      const matched = d.tags.filter((t) => activeTagIdSet.has(t.tagId));
      if (matched.length > 0) {
        const sumEntries = matched.reduce((sum, t) => sum + t.entries, 0);
        list.push({
          ...d,
          totalEntries: Math.min(d.totalEntries, sumEntries),
          tags: matched
        });
      }
    }
    return list;
  }, [days, activeTagIdSet]);

  const dayMap = useMemo(() => {
    const map = new Map<string, HeatmapDaySummary>();
    for (const d of filteredDays) map.set(d.date, d);
    return map;
  }, [filteredDays]);

  const totalActiveDays = filteredDays.length;
  const totalEntries = useMemo(
    () => filteredDays.reduce((sum, d) => sum + d.totalEntries, 0),
    [filteredDays]
  );

  const todayKey = formatDateKey(new Date());

  // Eligible days for "翻阅旧日" (require >= MIN_MEMORY_DAYS recorded days in current view)
  const memoryCandidateDates = useMemo(() => {
    const allDates = filteredDays.map((d) => d.date);
    if (allDates.length < MIN_MEMORY_DAYS) return [];

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - MIN_OLD_DAY_AGE);
    const cutoffKey = formatDateKey(cutoff);

    const olderDates = allDates.filter((d) => d <= cutoffKey);
    return olderDates.length >= 3 ? olderDates : allDates;
  }, [filteredDays]);

  const canBrowseMemory = memoryCandidateDates.length > 0;

  const startMemoryRoulette = useCallback(() => {
    if (isRolling || !canBrowseMemory) return;
    clearRollTimers();
    setTagPopoverOpen(false);
    setMemoryDate(null);
    setIsRolling(true);

    // Choose a target date (avoid repeating the exact previous one when multiple exist)
    const pool =
      memoryCandidateDates.length > 1 && lastMemoryDateRef.current
        ? memoryCandidateDates.filter((d) => d !== lastMemoryDateRef.current)
        : memoryCandidateDates;
    const targetDate = pool[Math.floor(Math.random() * pool.length)];
    lastMemoryDateRef.current = targetDate;

    // Pre-fetch target day's entries in parallel so modal opens seamlessly
    const localMatches = entries.filter((e) => e.recordedDate === targetDate);
    setMemoryEntries(localMatches);
    setLoadingMemory(localMatches.length === 0);

    const fetchPromise = api
      .listEntries({ date: targetDate, limit: 30 })
      .then((res) => res.entries)
      .catch(() => localMatches);

    // Build a 15-hop trail across recorded dates with no immediate repeats, landing on targetDate
    const allRecorded = filteredDays.map((d) => d.date);
    const steps = HOP_DELAYS_MS.length;
    const sequence: string[] = [];
    let prev: string | null = null;
    for (let i = 0; i < steps - 1; i++) {
      const choices = allRecorded.length > 1 ? allRecorded.filter((d) => d !== prev) : allRecorded;
      const pick = choices[Math.floor(Math.random() * choices.length)];
      sequence.push(pick);
      prev = pick;
    }
    sequence.push(targetDate);

    // Schedule progressively slower hops (ease-out roulette feel)
    let elapsed = 0;
    sequence.forEach((dateKey, idx) => {
      const tid = window.setTimeout(() => {
        setRollingDate(dateKey);

        if (idx === sequence.length - 1) {
          // Pause 750ms on the landed cell so the user clearly sees which day was picked
          const openTid = window.setTimeout(() => {
            setIsRolling(false);
            setRollingDate(null);
            setMemoryDate(targetDate);
            void fetchPromise.then((fetched) => {
              setMemoryEntries(fetched);
              setLoadingMemory(false);
            });
          }, 750);
          rollTimersRef.current.push(openTid);
        }
      }, elapsed);
      rollTimersRef.current.push(tid);
      elapsed += HOP_DELAYS_MS[idx];
    });
  }, [isRolling, canBrowseMemory, clearRollTimers, memoryCandidateDates, entries, filteredDays]);

  // Keep memoryEntries synced if user toggles sticker/original inside the memory modal
  const liveMemoryEntries = useMemo(() => {
    if (!memoryDate) return [];
    const byId = new Map(entries.map((e) => [e.id, e]));
    return memoryEntries.map((m) => byId.get(m.id) ?? m);
  }, [memoryDate, memoryEntries, entries]);

  const inspectedKey = rollingDate ?? hoveredDate ?? selectedDate;
  const inspectedSummary = inspectedKey ? dayMap.get(inspectedKey) : undefined;

  const monthLabelByWeek = useMemo(() => {
    const m = new Map<number, string>();
    for (const item of monthLabels) m.set(item.weekIndex, item.label);
    return m;
  }, [monthLabels]);

  return (
    <>
      <section className="relative mt-2 rounded-2xl bg-white p-4 sm:p-5 shadow-[0_2px_20px_rgba(0,0,0,0.045)] ring-1 ring-black/[0.05] space-y-3">
        {/* Header Row: Year Switcher + Annual Stats + Live Hovered/Rolling Day Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-h-[24px]">
          <div className="flex items-center gap-1">
            <IconTooltip label="上一年" align="left">
              <button
                type="button"
                onClick={() => {
                  clearRollTimers();
                  setIsRolling(false);
                  setRollingDate(null);
                  setYear((y) => y - 1);
                }}
                aria-label="上一年"
                className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </IconTooltip>

            <h2 className="text-[13.5px] font-semibold text-black tracking-tight tabular-nums px-0.5">
              {year} 年
            </h2>

            <IconTooltip label="下一年">
              <button
                type="button"
                disabled={year >= currentYear}
                onClick={() => {
                  clearRollTimers();
                  setIsRolling(false);
                  setRollingDate(null);
                  setYear((y) => Math.min(currentYear, y + 1));
                }}
                aria-label="下一年"
                className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </IconTooltip>

            <span className="text-[11px] text-[#999999] ml-1.5 tabular-nums whitespace-nowrap">
              {totalActiveDays} 天留痕 · {totalEntries} 条记录
            </span>
          </div>

          {/* Fixed-height Live Day Inspector */}
          <div className="flex items-center gap-2 text-[11px] text-[#666666] min-w-0 max-w-full">
            {inspectedKey ? (
              <>
                <span className="tabular-nums font-medium text-[#101010] whitespace-nowrap">
                  {inspectedKey}
                </span>
                {inspectedSummary ? (
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <span className="text-[#888888] tabular-nums whitespace-nowrap">
                      {inspectedSummary.totalEntries}条
                    </span>
                    {inspectedSummary.tags.slice(0, 4).map((t) => (
                      <span
                        key={t.tagId}
                        className="inline-flex items-center gap-1 text-[#555555] whitespace-nowrap"
                      >
                        <InkDropMark id={t.tagId} colorKey={t.colorKey} size="xs" />
                        <span className="hidden sm:inline">{t.name}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[#999999] whitespace-nowrap">留白</span>
                )}
                {selectedDate && !isRolling && (
                  <button
                    type="button"
                    onClick={() => onSelectDate(null)}
                    className="text-[#888888] hover:text-black underline cursor-pointer whitespace-nowrap ml-0.5"
                  >
                    清除
                  </button>
                )}
              </>
            ) : (
              <span className="text-[#AEAEAE] whitespace-nowrap hidden sm:inline">
                {days.length === 0
                  ? '写下第一条记录，点亮今年的第一格水彩'
                  : '点击任意格子可查看当日动态'}
              </span>
            )}
          </div>
        </div>

        {/* Full-Year 53-Week × 7-Day Watercolor Grid (Fixed Left Weekday Axis + Scrollable Weeks) */}
        <div
          onMouseLeave={() => setHoveredDate(null)}
          className="w-full flex items-start gap-1.5"
        >
          {/* Fixed Left Weekday Labels Column */}
          <div className="shrink-0 flex flex-col select-none">
            <div className="h-3.5 mb-1.5" aria-hidden="true" />
            <div className="w-3.5 flex flex-col gap-[3px] text-[9px] leading-none text-[#A3A3A3]">
              {WEEKDAY_LABELS.map((w, idx) => (
                <span
                  key={idx}
                  className="h-[14px] sm:h-[15px] flex items-center justify-end pr-0.5"
                >
                  {w}
                </span>
              ))}
            </div>
          </div>

          {/* Horizontally Scrollable Month Headers + 53 Week Columns */}
          <div
            ref={scrollRef}
            className="flex-1 min-w-0 overflow-x-auto no-scrollbar pb-0.5"
          >
            <div className="inline-flex flex-col min-w-max">
              {/* Month Labels Row */}
              <div className="h-3.5 mb-1.5 flex items-end">
                <div className="flex gap-[3px]">
                  {weeks.map((_, wIdx) => {
                    const label = monthLabelByWeek.get(wIdx);
                    return (
                      <div
                        key={wIdx}
                        className="w-[14px] sm:w-[15px] text-[9.5px] leading-none text-[#999999] whitespace-nowrap overflow-visible"
                      >
                        {label ?? ''}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 53 Week Columns */}
              <div className="flex gap-[3px]">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-[3px]">
                    {week.map((slot) => {
                      if (!slot.inYear) {
                        return (
                          <div
                            key={slot.dateKey}
                            className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px]"
                          />
                        );
                      }

                      const summary = dayMap.get(slot.dateKey);
                      const hasRecords = Boolean(summary && summary.tags.length > 0);
                      const isSelected = selectedDate === slot.dateKey;
                      const isToday = slot.dateKey === todayKey;
                      const isRollingHit = rollingDate === slot.dateKey;

                      return (
                        <button
                          key={slot.dateKey}
                          type="button"
                          onMouseEnter={() => {
                            if (!isRolling) setHoveredDate(slot.dateKey);
                          }}
                          onClick={() => {
                            if (!isRolling) onSelectDate(isSelected ? null : slot.dateKey);
                          }}
                          title={
                            summary
                              ? `${slot.dateKey} · ${summary.totalEntries}条 · ${summary.tags
                                  .map((t) => t.name)
                                  .join(' · ')}`
                              : `${slot.dateKey} · 留白`
                          }
                          className={`relative w-[14px] h-[14px] sm:w-[15px] sm:h-[15px] rounded-[3.5px] overflow-hidden p-0 cursor-pointer transition-transform duration-150 ${
                            isRollingHit
                              ? 'scale-[1.16] z-30 ring-[1px] ring-black/85 ring-offset-[1px] ring-offset-white shadow-[0_1px_4px_rgba(0,0,0,0.16)]'
                              : isSelected
                                ? 'ring-[1.5px] ring-black ring-offset-1 ring-offset-white z-10 hover:scale-125'
                                : isToday
                                  ? 'ring-1 ring-black/45 hover:scale-125 hover:z-20'
                                  : 'hover:scale-125 hover:z-20'
                          } ${hasRecords ? '' : 'bg-[#F2F2F3] hover:bg-[#E7E7E9]'}`}
                        >
                          {hasRecords && (
                            <InkCellCanvas
                              dateKey={slot.dateKey}
                              tags={toInkInputs(summary)}
                              pixelSize={28}
                              salt={9}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Left Understated Micro-Entries: 翻阅旧日 (Easter egg, appears once >= 7 days) + 按标签 */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="relative flex items-center gap-1.5" ref={tagPopoverRef}>
            {/* Micro-Entry 1: 翻阅旧日 (hidden until user accumulates >= 7 days) */}
            {canBrowseMemory && (
              <>
                <button
                  type="button"
                  disabled={isRolling}
                  onClick={startMemoryRoulette}
                  title="在有记录的日期中随机翻阅一天"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] transition cursor-pointer ${
                    isRolling
                      ? 'text-black bg-[#F5F5F5]'
                      : 'text-[#777777] hover:text-black hover:bg-[#F5F5F5]'
                  }`}
                >
                  <History className={`w-3 h-3 ${isRolling ? 'animate-spin' : ''}`} />
                  <span>{isRolling ? '翻阅中...' : '翻阅旧日'}</span>
                </button>

                <span className="h-2.5 w-px bg-[#EAEAEA]" />
              </>
            )}

            {/* Micro-Entry 2: 按标签 (Multi-select) */}
            <div ref={tagTriggerRef} className="relative flex items-center">
              {activeTags.length > 0 ? (
                <div className="inline-flex items-center rounded-full bg-[#F5F5F5] text-[11px] text-[#101010] pl-2 pr-1 py-0.5 gap-1">
                  <button
                    type="button"
                    onClick={() => setTagPopoverOpen((o) => !o)}
                    className="inline-flex items-center gap-1.5 cursor-pointer hover:opacity-80"
                  >
                    <span className="inline-flex items-center gap-0.5">
                      {activeTags.slice(0, 3).map((t) => (
                        <InkDropMark key={t.id} id={t.id} colorKey={t.colorKey} size="xs" />
                      ))}
                    </span>
                    <span className="font-medium">
                      {activeTags.length === 1 ? activeTags[0].name : `已选 ${activeTags.length} 个`}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="清除标签筛选"
                    onClick={() => {
                      setActiveTagIds([]);
                      setTagPopoverOpen(false);
                    }}
                    className="p-0.5 rounded-full text-[#888888] hover:text-black hover:bg-black/[0.06] cursor-pointer transition"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setTagPopoverOpen((o) => !o)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] transition cursor-pointer ${
                    tagPopoverOpen
                      ? 'text-black bg-[#F5F5F5]'
                      : 'text-[#777777] hover:text-black hover:bg-[#F5F5F5]'
                  }`}
                >
                  <TagIcon className="w-3 h-3" />
                  <span>按标签</span>
                </button>
              )}

              {/* Compact Multi-Select Tag Popover: 3 tags per row, auto height, zero explanatory text, viewport-clamped */}
              {tagPopoverOpen && (
                <div
                  ref={tagDialogRef}
                  style={tagPopoverStyle}
                  role="dialog"
                  aria-label="按标签筛选"
                  className="w-[min(calc(100vw-24px),292px)] rounded-2xl bg-white p-2.5 shadow-[0_14px_42px_rgba(0,0,0,0.12)] ring-1 ring-black/[0.08]"
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {orderedTags.map((tag) => {
                      const isCurrent = activeTagIdSet.has(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleTagSelection(tag.id)}
                          className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-full text-[11.5px] min-w-0 transition cursor-pointer ${
                            isCurrent
                              ? 'bg-black text-white'
                              : 'bg-[#F5F5F5] text-[#101010] hover:bg-[#EAEAEA]'
                          }`}
                        >
                          <InkDropMark id={tag.id} colorKey={tag.colorKey} size="sm" />
                          <span className="truncate">{tag.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Blurred-Backdrop Memory Modal (翻阅旧日弹出窗口) */}
      {memoryDate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="翻阅旧日"
          onClick={() => setMemoryDate(null)}
          className="fixed inset-0 z-50 bg-black/28 backdrop-blur-md flex items-center justify-center p-4 overscroll-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] max-h-[82vh] flex flex-col rounded-3xl bg-white text-[#101010] shadow-[0_24px_80px_rgba(0,0,0,0.20)] ring-1 ring-black/[0.06] overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-5 sm:px-6 pt-5 pb-3.5 border-b border-[#F0F0F0] flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#999999]">
                  翻阅旧日
                </div>
                <h3 className="text-[16px] font-bold text-black tracking-tight mt-0.5 tabular-nums">
                  {formatMemoryHeading(memoryDate)}
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭旧日窗口"
                onClick={() => setMemoryDate(null)}
                className="p-1.5 rounded-full text-[#888888] hover:text-black hover:bg-[#F5F5F5] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body: Entries from that day */}
            <div className="px-5 sm:px-6 py-4 overflow-y-auto overscroll-contain min-h-0 space-y-5 flex-1">
              {loadingMemory ? (
                <div className="py-12 text-center text-xs text-[#999999]">正在翻开那一天的记录...</div>
              ) : liveMemoryEntries.length === 0 ? (
                <EmptyState
                  size="sm"
                  scene="day-blank"
                  title="这一页轻轻合上了"
                  description="暂时没有找到可展示的片段，再翻一天试试吧。"
                  className="py-8"
                />
              ) : (
                liveMemoryEntries.map((entry, idx) => (
                  <article
                    key={entry.id}
                    className={idx > 0 ? 'pt-5 border-t border-[#F0F0F0] space-y-2.5' : 'space-y-2.5'}
                  >
                    <div className="flex items-center gap-2 text-[11.5px] text-[#888888] tabular-nums">
                      <span>{formatEntryClock(entry.recordedAt)}</span>
                      {entry.locationName && (
                        <span className="inline-flex items-center gap-0.5 text-[#777777] truncate">
                          <span>·</span>
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">{entry.locationName}</span>
                        </span>
                      )}
                    </div>

                    {entry.content && (
                      <p className="text-[14.5px] leading-[1.72] text-[#101010] whitespace-pre-wrap break-words">
                        {entry.content}
                      </p>
                    )}

                    {entry.media.length > 0 && (
                      <MediaGallery
                        media={entry.media}
                        onToggleMedia={
                          onToggleMedia
                            ? (mediaId, patch) => onToggleMedia(entry.id, mediaId, patch)
                            : undefined
                        }
                      />
                    )}

                    {entry.tags.length > 0 && (
                      <EntryTagRow
                        tags={entry.tags}
                        onSelectTag={(tagId) => {
                          setActiveTagIds([tagId]);
                          setMemoryDate(null);
                        }}
                      />
                    )}
                  </article>
                ))
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-[#F0F0F0] bg-[#FAFAFA]/80 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                disabled={!canBrowseMemory}
                onClick={() => startMemoryRoulette()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-[#555555] hover:text-black hover:bg-[#EFEFEF] transition cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>再翻一天</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectDate(memoryDate);
                  setMemoryDate(null);
                }}
                className="px-3.5 py-1.5 rounded-full bg-black text-white text-xs font-medium hover:bg-black/85 transition cursor-pointer"
              >
                在动态流查看
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
