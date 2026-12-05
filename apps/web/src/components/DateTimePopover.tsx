import { useEffect, useMemo, useRef, useState } from 'react';
import { buildMonthCalendar, formatDateKey, parseDateKey } from '@mydaily/shared';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useSmartPopover } from '../lib/use-smart-popover';
import { IconTooltip } from './IconTooltip';

interface DateTimePopoverProps {
  recordedDate: string; // YYYY-MM-DD
  useSpecificTime: boolean;
  timeValue: string; // HH:mm
  onChangeDate: (date: string) => void;
  onChangeUseSpecificTime: (enabled: boolean) => void;
  onChangeTime: (time: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export function DateTimePopover({
  recordedDate,
  useSpecificTime,
  timeValue,
  onChangeDate,
  onChangeUseSpecificTime,
  onChangeTime
}: DateTimePopoverProps) {
  const todayKey = formatDateKey(new Date());
  const [open, setOpen] = useState(false);
  const initialDt = useMemo(() => parseDateKey(recordedDate), [recordedDate]);
  const [viewYear, setViewYear] = useState(initialDt.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDt.getMonth());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverStyle = useSmartPopover({
    open,
    triggerRef: containerRef,
    popoverRef,
    preferredAlign: 'right',
    preferredPlacement: 'bottom',
    gap: 6
  });

  useEffect(() => {
    const dt = parseDateKey(recordedDate);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  }, [recordedDate]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const slots = useMemo(() => buildMonthCalendar(viewYear, viewMonth), [viewYear, viewMonth]);
  const isBackfill = recordedDate !== todayKey;
  const [hourStr = '12', minStr = '00'] = timeValue.split(':');

  const triggerLabel = useMemo(() => {
    const datePart = isBackfill ? recordedDate.slice(5) : '今天';
    return useSpecificTime ? `${datePart} ${timeValue}` : datePart;
  }, [isBackfill, recordedDate, useSpecificTime, timeValue]);

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-md transition cursor-pointer ${
          isBackfill || useSpecificTime
            ? 'bg-[#F2F2F2] text-black font-medium'
            : 'text-[#888888] hover:text-black hover:bg-[#F5F5F5]'
        }`}
        title="选择记录日期与具体时间"
      >
        <Calendar className="w-3.5 h-3.5" />
        <span className="tabular-nums">{triggerLabel}</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          style={popoverStyle}
          className="w-[min(calc(100vw-24px),264px)] rounded-2xl bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] p-3.5 space-y-3"
        >
          {/* Calendar Header */}
          <div className="flex items-center justify-between">
            <IconTooltip label="上个月" align="left">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label="上个月"
                className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </IconTooltip>
            <div className="flex items-center gap-2">
              <span className="font-editorial text-[13px] font-semibold text-black">
                {viewYear}年 {viewMonth + 1}月
              </span>
              {isBackfill && (
                <button
                  type="button"
                  onClick={() => onChangeDate(todayKey)}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-[#F5F5F5] text-[#666666] hover:text-black cursor-pointer"
                >
                  今天
                </button>
              )}
            </div>
            <IconTooltip label="下个月" align="right">
              <button
                type="button"
                onClick={() => stepMonth(1)}
                aria-label="下个月"
                className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </IconTooltip>
          </div>

          {/* Weekday Row */}
          <div className="grid grid-cols-7 text-center text-[10px] text-[#999999]">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-1">
            {slots.map((slot) => {
              if (!slot.inCurrentMonth) {
                return <span key={slot.dateKey} className="h-7" />;
              }
              const isFuture = slot.dateKey > todayKey;
              const isSelected = slot.dateKey === recordedDate;
              const isToday = slot.dateKey === todayKey;

              return (
                <button
                  key={slot.dateKey}
                  type="button"
                  disabled={isFuture}
                  onClick={() => onChangeDate(slot.dateKey)}
                  className={`relative h-7 w-full rounded-lg text-[11.5px] tabular-nums flex items-center justify-center transition ${
                    isFuture
                      ? 'text-[#D4D4D4] cursor-not-allowed'
                      : isSelected
                      ? 'bg-black text-white font-medium cursor-pointer'
                      : 'text-[#333333] hover:bg-[#F5F5F5] cursor-pointer'
                  }`}
                >
                  <span>{slot.day}</span>
                  {isToday && !isSelected && (
                    <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-black" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Optional Specific Time Toggle (Fixed height to prevent popover jump!) */}
          <div className="pt-2.5 border-t border-[#F0F0F0] space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#333333]">
                <Clock className="w-3.5 h-3.5 text-[#888888]" />
                <span>选择具体时间</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={useSpecificTime}
                onClick={() => onChangeUseSpecificTime(!useSpecificTime)}
                className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
                  useSpecificTime ? 'bg-black' : 'bg-[#E2E2E2]'
                }`}
              >
                <span
                  className={`block w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform ${
                    useSpecificTime ? 'translate-x-[16px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>

            <div
              className={`h-9 flex items-center justify-between gap-2 bg-[#F6F6F6] rounded-xl px-2.5 transition-opacity ${
                useSpecificTime ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <span className="text-[11px] text-[#888888]">时刻</span>
              <div className="flex items-center gap-1 text-xs tabular-nums">
                <select
                  disabled={!useSpecificTime}
                  value={hourStr}
                  onChange={(e) => onChangeTime(`${e.target.value}:${minStr}`)}
                  className="bg-white border border-[#E5E5E5] rounded-md px-1.5 py-0.5 text-xs text-[#101010] focus:outline-none focus:border-black disabled:cursor-not-allowed cursor-pointer"
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}时
                    </option>
                  ))}
                </select>
                <span className="text-[#888888]">:</span>
                <select
                  disabled={!useSpecificTime}
                  value={minStr}
                  onChange={(e) => onChangeTime(`${hourStr}:${e.target.value}`)}
                  className="bg-white border border-[#E5E5E5] rounded-md px-1.5 py-0.5 text-xs text-[#101010] focus:outline-none focus:border-black disabled:cursor-not-allowed cursor-pointer"
                >
                  {MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {m}分
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-0.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-black text-white hover:bg-[#262626] cursor-pointer"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
