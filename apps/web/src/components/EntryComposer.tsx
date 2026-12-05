import { useMemo, useState } from 'react';
import type { Entry, Tag } from '@mydaily/shared';
import { ImagePlus, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import {
  buildRecordedAtISO,
  extractRecentLocations,
  type ComposerDraft
} from '../lib/composer-draft';
import { AttachedDraftMeta } from './AttachedDraftMeta';
import { DateTimePopover } from './DateTimePopover';
import { IconTooltip } from './IconTooltip';
import { LocationPopover } from './LocationPopover';
import { QuoteEntryPopover } from './QuoteEntryPopover';
import { TagPickerPopover } from './TagManagerModal';

interface EntryComposerProps {
  tags: Tag[];
  entries: Entry[];
  draft: ComposerDraft;
  onChangeDraft: (updater: (prev: ComposerDraft) => ComposerDraft) => void;
  onResetDraft: () => void;
  onOpenFullComposer: () => void;
  onCreateTag: (name: string, colorKey: string) => Promise<Tag>;
  onUpdateTag: (tagId: string, patch: { name?: string; colorKey?: string }) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
  onCreated: () => Promise<void>;
}

/**
 * Slim homepage quick-capture block (text-only + collapsed tag/location/quote popovers).
 * Rich media uploads & AI sticker cutouts live in the dedicated FullComposerPage.
 */
export function EntryComposer({
  tags,
  entries,
  draft,
  onChangeDraft,
  onResetDraft,
  onOpenFullComposer,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  onCreated
}: EntryComposerProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedTags = useMemo(
    () => tags.filter((t) => draft.selectedTagIds.includes(t.id)),
    [tags, draft.selectedTagIds]
  );

  const quotedEntry = useMemo(
    () => (draft.quotedEntryId ? entries.find((e) => e.id === draft.quotedEntryId) ?? null : null),
    [entries, draft.quotedEntryId]
  );

  const recentLocations = useMemo(() => extractRecentLocations(entries), [entries]);

  const toggleTag = (tagId: string) => {
    onChangeDraft((prev) => ({
      ...prev,
      selectedTagIds: prev.selectedTagIds.includes(tagId)
        ? prev.selectedTagIds.filter((id) => id !== tagId)
        : [...prev.selectedTagIds, tagId]
    }));
  };

  const submitQuickEntry = async () => {
    const cleanContent = draft.content.trim();
    if (!cleanContent || submitting) {
      if (!cleanContent) setError('写一句话再记录吧');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.createEntry({
        content: cleanContent,
        recordedDate: draft.recordedDate,
        recordedAt: buildRecordedAtISO(draft),
        locationName: draft.locationName.trim() || null,
        quotedEntryId: draft.quotedEntryId,
        tagIds: draft.selectedTagIds,
        media: []
      });
      onResetDraft();
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发布失败');
    } finally {
      setSubmitting(false);
    }
  };

  const hasText = draft.content.trim().length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submitQuickEntry();
      }}
      className="rounded-2xl bg-white p-3.5 shadow-[0_2px_20px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.05] space-y-2 overflow-visible"
    >
      {/* Top Row: Right-aligned Calendar Popover on its own line */}
      <div className="flex items-center justify-end">
        <DateTimePopover
          recordedDate={draft.recordedDate}
          useSpecificTime={draft.useSpecificTime}
          timeValue={draft.timeValue}
          onChangeDate={(date) => onChangeDraft((prev) => ({ ...prev, recordedDate: date }))}
          onChangeUseSpecificTime={(enabled) =>
            onChangeDraft((prev) => ({ ...prev, useSpecificTime: enabled }))
          }
          onChangeTime={(time) => onChangeDraft((prev) => ({ ...prev, timeValue: time }))}
        />
      </div>

      {/* Full-Width 6-Row Borderless Textarea */}
      <textarea
        rows={6}
        value={draft.content}
        onChange={(e) => {
          const val = e.target.value;
          setError(null);
          onChangeDraft((prev) => ({ ...prev, content: val }));
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void submitQuickEntry();
          }
        }}
        placeholder="记下一句此刻的念头..."
        className="w-full resize-none border-0 bg-transparent text-[13.5px] leading-relaxed text-[#101010] placeholder:text-[#999999] focus:outline-none"
      />

      {/* Conditional Metadata Preview (Zero height when empty) */}
      <AttachedDraftMeta
        selectedTags={selectedTags}
        locationName={draft.locationName}
        locationKind={draft.locationKind}
        quotedEntry={quotedEntry}
        onRemoveTag={toggleTag}
        onClearLocation={() => onChangeDraft((prev) => ({ ...prev, locationName: '' }))}
        onClearQuote={() => onChangeDraft((prev) => ({ ...prev, quotedEntryId: null }))}
      />

      {error && <div className="text-[11px] text-[#C84B3C] truncate">{error}</div>}

      {/* Minimalist Bottom Toolbar: Collapsed Popovers + Full Media Page Handoff + Submit */}
      <div className="flex items-center justify-between gap-2 pt-1 overflow-visible">
        <div className="flex items-center gap-0.5 overflow-visible">
          <TagPickerPopover
            tags={tags}
            selectedTagIds={draft.selectedTagIds}
            onToggleTag={toggleTag}
            onCreateTag={onCreateTag}
            onUpdateTag={onUpdateTag}
            onDeleteTag={async (id) => {
              onChangeDraft((prev) => ({
                ...prev,
                selectedTagIds: prev.selectedTagIds.filter((x) => x !== id)
              }));
              await onDeleteTag(id);
            }}
            align="left"
          />

          <LocationPopover
            locationName={draft.locationName}
            locationKind={draft.locationKind}
            recentLocations={recentLocations}
            onChangeLocation={(loc, kind) =>
              onChangeDraft((prev) => ({ ...prev, locationName: loc, locationKind: kind }))
            }
            align="left"
          />

          <QuoteEntryPopover
            entries={entries}
            quotedEntryId={draft.quotedEntryId}
            onSelectQuote={(id) => onChangeDraft((prev) => ({ ...prev, quotedEntryId: id }))}
            align="left"
          />

          <IconTooltip label="前往标准图文发布页（支持多图与 AI 白边贴纸）" align="left">
            <button
              type="button"
              onClick={onOpenFullComposer}
              className="ml-0.5 h-7 px-2 rounded-lg inline-flex items-center gap-1 text-[11.5px] text-[#777777] hover:bg-[#F5F5F5] hover:text-black transition cursor-pointer shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>图文页</span>
            </button>
          </IconTooltip>
        </div>

        <button
          type="submit"
          disabled={submitting || !hasText}
          className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[11.5px] font-medium transition cursor-pointer shrink-0 disabled:cursor-not-allowed ${
            hasText
              ? 'bg-black text-white hover:bg-[#262626]'
              : 'bg-[#F0F0F0] text-[#B0B0B0]'
          }`}
        >
          {submitting ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>记录中</span>
            </>
          ) : (
            <span>记录</span>
          )}
        </button>
      </div>
    </form>
  );
}
