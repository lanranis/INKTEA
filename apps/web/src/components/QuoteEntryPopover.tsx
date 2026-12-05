import { useEffect, useMemo, useRef, useState } from 'react';
import type { Entry } from '@mydaily/shared';
import { Check, Quote, Search, X } from 'lucide-react';
import { useSmartPopover } from '../lib/use-smart-popover';
import { EmptyState } from './EmptyStateIllustration';
import { IconTooltip } from './IconTooltip';
import { InkDropMark } from './InkDropMark';

interface QuoteEntryPopoverProps {
  entries: Entry[];
  quotedEntryId: string | null;
  onSelectQuote: (entryId: string | null) => void;
  align?: 'left' | 'right';
}

export function QuoteEntryPopover({
  entries,
  quotedEntryId,
  onSelectQuote,
  align = 'left'
}: QuoteEntryPopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverStyle = useSmartPopover({
    open,
    triggerRef: rootRef,
    popoverRef,
    preferredAlign: align,
    preferredPlacement: 'bottom'
  });

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.content.toLowerCase().includes(q) ||
          entry.recordedDate.includes(q) ||
          (entry.locationName ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [entries, query]);

  const hasValidQuote = useMemo(
    () => Boolean(quotedEntryId && entries.some((entry) => entry.id === quotedEntryId)),
    [entries, quotedEntryId]
  );

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <IconTooltip label={hasValidQuote ? '已引用过往记录' : '引用过往帖子'} align={align}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="引用过往帖子"
          className={`h-7 px-2 rounded-lg inline-flex items-center gap-1 text-xs transition cursor-pointer ${
            hasValidQuote
              ? 'text-[#101010] hover:bg-[#F5F5F5]'
              : open
                ? 'bg-[#F5F5F5] text-black'
                : 'text-[#888888] hover:bg-[#F5F5F5] hover:text-black'
          }`}
        >
          <Quote className={`w-3.5 h-3.5 ${hasValidQuote ? 'fill-current' : ''}`} />
        </button>
      </IconTooltip>

      {open && (
        <div
          ref={popoverRef}
          style={popoverStyle}
          className="w-[min(calc(100vw-24px),296px)] rounded-2xl bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] p-2.5 space-y-2"
        >
          <div className="flex items-center gap-1.5 bg-[#F5F5F5] focus-within:bg-[#EFEFEF] rounded-xl px-2.5 py-1.5 transition">
            <Search className="w-3.5 h-3.5 text-[#888888] shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索并引用过往记录…"
              className="flex-1 min-w-0 text-xs bg-transparent text-[#101010] placeholder:text-[#999999] focus:outline-none"
            />
          </div>

          <div className="max-h-[212px] overflow-y-auto overscroll-contain space-y-1 pr-0.5">
            {candidates.length === 0 ? (
              <EmptyState
                size="sm"
                scene="quote-empty"
                title={query.trim() ? '没找到匹配的旧记录' : '还没有可引用的旧记录'}
                description={
                  query.trim()
                    ? '换个关键词试试看'
                    : '写下几篇日常后，就能把前后呼应的念头串起来'
                }
              />
            ) : (
              candidates.map((entry) => {
                const active = quotedEntryId === entry.id;
                const firstTag = entry.tags[0];
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      onSelectQuote(active ? null : entry.id);
                      setOpen(false);
                    }}
                    className={`w-full text-left p-2 rounded-xl transition cursor-pointer ${
                      active
                        ? 'bg-[#EFEFEF] ring-1 ring-black/[0.12]'
                        : 'bg-[#F7F7F7] hover:bg-[#F0F0F0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#888888] mb-0.5">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        {firstTag && (
                          <InkDropMark id={firstTag.id} colorKey={firstTag.colorKey} size="xs" />
                        )}
                        <span className="tabular-nums">{entry.recordedDate}</span>
                        {entry.locationName && <span className="truncate">· {entry.locationName}</span>}
                      </span>
                      {active && <Check className="w-3 h-3 text-black shrink-0" />}
                    </div>
                    <p className="text-xs text-[#222222] line-clamp-2 leading-relaxed">
                      {entry.content || '[图文记录]'}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {quotedEntryId && (
            <button
              type="button"
              onClick={() => {
                onSelectQuote(null);
                setOpen(false);
              }}
              className="w-full flex items-center justify-center gap-1 pt-1 border-t border-[#F0F0F0] text-[11px] text-[#999999] hover:text-[#DC2626] cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>取消引用</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
