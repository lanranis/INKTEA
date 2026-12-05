import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getPaletteColor } from '@mydaily/design-tokens';
import type { InkTagInput } from '@mydaily/ink-engine';
import type {
  CutoutMethod,
  CutoutPosition,
  Entry,
  MediaDisplayMode,
  SubjectBbox,
  Tag
} from '@mydaily/shared';
import {
  ArrowLeft,
  Check,
  Crosshair,
  GripVertical,
  ImagePlus,
  Loader2,
  Move,
  RefreshCw,
  Sparkles,
  X
} from 'lucide-react';
import { api } from '../lib/api';
import {
  buildRecordedAtISO,
  createDraftFromEntry,
  extractRecentLocations,
  type ComposerDraft
} from '../lib/composer-draft';
import { computeCenteredTransform, readFileAsDataUrl } from '../lib/sticker-renderer';
import { AttachedDraftMeta } from './AttachedDraftMeta';
import { CutoutStudioModal, type CutoutStudioResult } from './CutoutStudioModal';
import { DateTimePopover } from './DateTimePopover';
import { IconTooltip } from './IconTooltip';
import { InkCellCanvas } from './InkCellCanvas';
import { InkDropMark } from './InkDropMark';
import { LocationPopover } from './LocationPopover';
import { QuoteEntryPopover } from './QuoteEntryPopover';
import { TagPickerPopover } from './TagManagerModal';

const WRITING_PROMPTS = [
  '此刻窗外的光线是什么颜色？',
  '今天有没有一个想悄悄记住的小瞬间？',
  '如果给今天起一个小标题，你会叫它什么？',
  '刚刚喝完的那杯饮品，或者单曲循环的一首歌…',
  '今天最让你松了一口气的时刻是什么？',
  '路过某个地方时，突然闪过的一个念头…',
  '记一件很小的、但让你觉得今天还不错的事。',
  '此刻的心情，更接近哪一滴水彩的颜色？'
] as const;

interface DraftMedia {
  localId: string;
  originalDataUrl: string; // data URL (new upload) or existing server path (/uploads/...)
  cutoutDataUrl: string | null;
  stickerDataUrl: string | null;
  existingOriginalUrl?: string;
  cutoutDirty?: boolean;
  width: number;
  height: number;
  subjectBbox: SubjectBbox | null;
  displayMode: MediaDisplayMode;
  cutoutPosition: CutoutPosition;
  cutoutMethod: CutoutMethod;
}

interface FullComposerPageProps {
  tags: Tag[];
  entries: Entry[];
  draft: ComposerDraft;
  editingEntry?: Entry | null;
  onChangeDraft: (updater: (prev: ComposerDraft) => ComposerDraft) => void;
  onResetDraft: () => void;
  onBackHome: (discardedEdits?: boolean) => void;
  onCreateTag: (name: string, colorKey: string) => Promise<Tag>;
  onUpdateTag: (tagId: string, patch: { name?: string; colorKey?: string }) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
  onPublished: () => Promise<void>;
}

function mediaFromEntry(entry: Entry): DraftMedia[] {
  return entry.media.map((m) => ({
    localId: m.id,
    originalDataUrl: m.originalUrl,
    cutoutDataUrl: m.cutoutUrl,
    stickerDataUrl: m.stickerUrl,
    existingOriginalUrl: m.originalUrl,
    cutoutDirty: false,
    width: m.width,
    height: m.height,
    subjectBbox: m.subjectBbox,
    displayMode: m.displayMode,
    cutoutPosition: m.cutoutPosition,
    cutoutMethod: m.cutoutMethod
  }));
}

/**
 * Dedicated full-canvas publishing & editing studio:
 * - Supports creating rich multi-photo posts AND editing published entries
 * - Supports file upload, clipboard image paste (Cmd+V), drag-and-drop upload, and drag-to-reorder
 * - Seamlessly isolates editing drafts from the homepage quick-capture draft
 */
export function FullComposerPage({
  tags,
  entries,
  draft,
  editingEntry = null,
  onChangeDraft,
  onResetDraft,
  onBackHome,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  onPublished
}: FullComposerPageProps) {
  const isEditing = Boolean(editingEntry);

  const [editDraft, setEditDraft] = useState<ComposerDraft>(() =>
    editingEntry ? createDraftFromEntry(editingEntry) : draft
  );
  const [draftMedia, setDraftMedia] = useState<DraftMedia[]>(() =>
    editingEntry ? mediaFromEntry(editingEntry) : []
  );
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [draggedMediaId, setDraggedMediaId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [published, setPublished] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promptIndex, setPromptIndex] = useState(() => new Date().getDate() % WRITING_PROMPTS.length);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setPublished(false);
    setConfirmingDiscard(false);
    if (editingEntry) {
      setEditDraft(createDraftFromEntry(editingEntry));
      setDraftMedia(mediaFromEntry(editingEntry));
      setError(null);
    }
  }, [editingEntry]);

  useEffect(() => {
    if (!confirmingDiscard) return;
    const id = window.setTimeout(() => setConfirmingDiscard(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmingDiscard]);

  // Detect unsaved changes when editing an existing entry so accidental cancel is guarded
  const isEditDirty = useMemo(() => {
    if (!editingEntry) return false;
    const base = createDraftFromEntry(editingEntry);
    if (
      editDraft.content.trim() !== base.content.trim() ||
      editDraft.recordedDate !== base.recordedDate ||
      editDraft.useSpecificTime !== base.useSpecificTime ||
      (editDraft.useSpecificTime && editDraft.timeValue !== base.timeValue) ||
      editDraft.locationName.trim() !== base.locationName.trim() ||
      editDraft.quotedEntryId !== base.quotedEntryId ||
      editDraft.selectedTagIds.length !== base.selectedTagIds.length ||
      editDraft.selectedTagIds.some((id, idx) => id !== base.selectedTagIds[idx])
    ) {
      return true;
    }
    if (draftMedia.length !== editingEntry.media.length) return true;
    return draftMedia.some((m, idx) => {
      const orig = editingEntry.media[idx];
      return (
        !orig ||
        m.existingOriginalUrl !== orig.originalUrl ||
        m.cutoutDirty ||
        m.displayMode !== orig.displayMode
      );
    });
  }, [editingEntry, editDraft, draftMedia]);

  const handleBackClick = () => {
    if (isEditing && isEditDirty && !confirmingDiscard) {
      setConfirmingDiscard(true);
      return;
    }
    const discarded = Boolean(isEditing && isEditDirty);
    setConfirmingDiscard(false);
    onBackHome(discarded);
  };

  const activeDraft = isEditing ? editDraft : draft;
  const updateActiveDraft = useCallback(
    (updater: (prev: ComposerDraft) => ComposerDraft) => {
      if (isEditing) {
        setEditDraft(updater);
      } else {
        onChangeDraft(updater);
      }
    },
    [isEditing, onChangeDraft]
  );

  const selectedTags = useMemo(
    () => tags.filter((t) => activeDraft.selectedTagIds.includes(t.id)),
    [tags, activeDraft.selectedTagIds]
  );

  const quotedEntry = useMemo(
    () =>
      activeDraft.quotedEntryId
        ? entries.find((e) => e.id === activeDraft.quotedEntryId) ?? null
        : null,
    [entries, activeDraft.quotedEntryId]
  );

  const recentLocations = useMemo(() => extractRecentLocations(entries), [entries]);
  const quotableEntries = useMemo(
    () => (editingEntry ? entries.filter((e) => e.id !== editingEntry.id) : entries),
    [entries, editingEntry]
  );

  const toggleTag = (tagId: string) => {
    updateActiveDraft((prev) => ({
      ...prev,
      selectedTagIds: prev.selectedTagIds.includes(tagId)
        ? prev.selectedTagIds.filter((id) => id !== tagId)
        : [...prev.selectedTagIds, tagId]
    }));
  };

  const appendImageFiles = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      const remaining = 9 - draftMedia.length;
      if (remaining <= 0) {
        setError('单条记录最多添加 9 张图片');
        return;
      }
      setError(null);
      const slice = imageFiles.slice(0, remaining);
      const loaded: DraftMedia[] = [];
      for (const f of slice) {
        const { dataUrl, width, height } = await readFileAsDataUrl(f);
        loaded.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          originalDataUrl: dataUrl,
          cutoutDataUrl: null,
          stickerDataUrl: null,
          width,
          height,
          subjectBbox: null,
          displayMode: 'original',
          cutoutPosition: 'original_position',
          cutoutMethod: 'none'
        });
      }
      setDraftMedia((prev) => [...prev, ...loaded].slice(0, 9));
    },
    [draftMedia.length]
  );

  // Global clipboard paste support for screenshots & copied photos
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingMediaId) return;
      const items = Array.from(e.clipboardData?.items ?? []);
      const files = items
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (files.length > 0) {
        e.preventDefault();
        void appendImageFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [appendImageFiles, editingMediaId]);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    await appendImageFiles(files);
  };

  const handleApplyCutout = (localId: string, result: CutoutStudioResult) => {
    setDraftMedia((prev) =>
      prev.map((m) =>
        m.localId === localId
          ? {
              ...m,
              cutoutDataUrl: result.cutoutDataUrl,
              stickerDataUrl: result.stickerDataUrl,
              cutoutDirty: true,
              subjectBbox: result.subjectBbox,
              cutoutPosition: result.cutoutPosition,
              cutoutMethod: result.cutoutMethod,
              displayMode: 'cutout',
              width: result.width,
              height: result.height
            }
          : m
      )
    );
    setEditingMediaId(null);
  };

  const reorderMedia = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setDraftMedia((prev) => {
      const fromIdx = prev.findIndex((m) => m.localId === sourceId);
      const toIdx = prev.findIndex((m) => m.localId === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const submitStudio = async () => {
    if (!activeDraft.content.trim() && draftMedia.length === 0) {
      setError('写一段文字或添加一张照片吧');
      return;
    }
    if (submitting || published) return;
    setSubmitting(true);
    setError(null);
    try {
      const resolvedMedia = [];
      for (const m of draftMedia) {
        if (m.existingOriginalUrl) {
          let nextCutoutUrl = m.cutoutDataUrl;
          let nextStickerUrl = m.stickerDataUrl;
          if (m.cutoutDirty && (m.cutoutDataUrl || m.stickerDataUrl)) {
            const uploadedCut = await api.uploadMedia({
              cutoutDataUrl: m.cutoutDataUrl,
              stickerDataUrl: m.stickerDataUrl
            });
            nextCutoutUrl = uploadedCut.cutoutUrl;
            nextStickerUrl = uploadedCut.stickerUrl;
          }
          resolvedMedia.push({
            originalUrl: m.existingOriginalUrl,
            cutoutUrl: nextCutoutUrl,
            stickerUrl: nextStickerUrl,
            width: m.width,
            height: m.height,
            subjectBbox: m.subjectBbox,
            displayMode: m.displayMode,
            cutoutPosition: m.cutoutPosition,
            cutoutMethod: m.cutoutMethod
          });
        } else {
          const urls = await api.uploadMedia({
            originalDataUrl: m.originalDataUrl,
            cutoutDataUrl: m.cutoutDataUrl,
            stickerDataUrl: m.stickerDataUrl
          });
          resolvedMedia.push({
            originalUrl: urls.originalUrl ?? m.originalDataUrl,
            cutoutUrl: urls.cutoutUrl,
            stickerUrl: urls.stickerUrl,
            width: m.width,
            height: m.height,
            subjectBbox: m.subjectBbox,
            displayMode: m.displayMode,
            cutoutPosition: m.cutoutPosition,
            cutoutMethod: m.cutoutMethod
          });
        }
      }

      if (editingEntry) {
        await api.updateEntry(editingEntry.id, {
          content: activeDraft.content.trim(),
          recordedDate: activeDraft.recordedDate,
          recordedAt: buildRecordedAtISO(activeDraft),
          locationName: activeDraft.locationName.trim() || null,
          quotedEntryId: activeDraft.quotedEntryId,
          tagIds: activeDraft.selectedTagIds,
          media: resolvedMedia
        });
      } else {
        await api.createEntry({
          content: activeDraft.content.trim(),
          recordedDate: activeDraft.recordedDate,
          recordedAt: buildRecordedAtISO(activeDraft),
          locationName: activeDraft.locationName.trim() || null,
          quotedEntryId: activeDraft.quotedEntryId,
          tagIds: activeDraft.selectedTagIds,
          media: resolvedMedia
        });
      }

      setSubmitting(false);
      setPublished(true);
      await new Promise((resolve) => window.setTimeout(resolve, 900));

      if (!editingEntry) {
        setDraftMedia([]);
        onResetDraft();
      }
      await onPublished();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
      setPublished(false);
    } finally {
      setSubmitting(false);
    }
  };

  const editingItem = draftMedia.find((m) => m.localId === editingMediaId) ?? null;
  const canSubmit = Boolean(activeDraft.content.trim() || draftMedia.length > 0);
  const charCount = activeDraft.content.trim().length;

  const liveInkTags = useMemo<InkTagInput[]>(
    () => selectedTags.map((t) => ({ id: t.id, colorKey: t.colorKey, richness: 6.4 })),
    [selectedTags]
  );

  const topAmbientGradient = useMemo(() => {
    if (selectedTags.length === 0) return null;
    const hexes = selectedTags.map((t) => getPaletteColor(t.colorKey).hex);
    if (hexes.length === 1) {
      return `linear-gradient(90deg, ${hexes[0]}20 0%, ${hexes[0]}BB 50%, ${hexes[0]}20 100%)`;
    }
    const stops = hexes
      .map((hex, i) => `${hex}CC ${Math.round((i / (hexes.length - 1)) * 100)}%`)
      .join(', ');
    return `linear-gradient(90deg, ${stops})`;
  }, [selectedTags]);

  const visibleRibbonTags = useMemo(() => tags.slice(0, 10), [tags]);
  const visibleRibbonTagIds = useMemo(
    () => new Set(visibleRibbonTags.map((t) => t.id)),
    [visibleRibbonTags]
  );
  const overflowSelectedTags = useMemo(
    () => selectedTags.filter((t) => !visibleRibbonTagIds.has(t.id)),
    [selectedTags, visibleRibbonTagIds]
  );

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(168, el.scrollHeight)}px`;
  }, [activeDraft.content]);

  const currentPrompt = WRITING_PROMPTS[promptIndex % WRITING_PROMPTS.length];

  const handleUsePrompt = () => {
    updateActiveDraft((prev) => ({ ...prev, content: currentPrompt }));
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(currentPrompt.length, currentPrompt.length);
      }
    });
  };

  return (
    <>
      <div className="max-w-[760px] mx-auto px-4 sm:px-6 py-5 sm:py-7 min-h-[calc(100vh-56px)] flex flex-col">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitStudio();
          }}
          className="relative flex-1 flex flex-col rounded-3xl bg-white px-6 sm:px-9 py-5 sm:py-7 shadow-[0_12px_40px_rgba(0,0,0,0.045)] ring-1 ring-black/[0.06] overflow-visible"
        >
          {/* Dynamic Ambient Watercolor Hairline — blooms gently with selected tag ink colors */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 inset-x-0 h-6 rounded-t-3xl overflow-hidden"
          >
            <div
              className="w-full h-[2.5px] transition-opacity duration-500 ease-out"
              style={{
                opacity: topAmbientGradient ? 0.88 : 0,
                background: topAmbientGradient ?? 'transparent'
              }}
            />
          </div>

          {/* Minimalist Studio Header (3-column grid keeps title mathematically centered regardless of date pill width) */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 pb-4 border-b border-[#F2F2F2]">
            <button
              type="button"
              onClick={handleBackClick}
              className={`justify-self-start inline-flex items-center gap-1.5 text-xs cursor-pointer transition whitespace-nowrap ${
                confirmingDiscard
                  ? 'px-2.5 py-1 rounded-full bg-[#FEF2F2] text-[#DC2626] font-medium'
                  : 'text-[#777777] hover:text-black'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>
                {confirmingDiscard ? '放弃未保存修改？' : isEditing ? '取消编辑' : '返回首页'}
              </span>
            </button>

            <div className="justify-self-center inline-flex items-center gap-2">
              {liveInkTags.length > 0 && (
                <span
                  aria-hidden="true"
                  className="inline-block w-4 h-4 rounded-[5px] overflow-hidden ring-1 ring-black/[0.08] shrink-0 transition-transform duration-300"
                >
                  <InkCellCanvas
                    dateKey={activeDraft.recordedDate}
                    tags={liveInkTags}
                    pixelSize={36}
                    salt={19}
                  />
                </span>
              )}
              <h1 className="font-editorial text-[15px] font-semibold text-black whitespace-nowrap">
                {isEditing ? '编辑记录' : '新记录'}
              </h1>
            </div>

            <div className="justify-self-end flex items-center">
              <DateTimePopover
                recordedDate={activeDraft.recordedDate}
                useSpecificTime={activeDraft.useSpecificTime}
                timeValue={activeDraft.timeValue}
                onChangeDate={(date) =>
                  updateActiveDraft((prev) => ({ ...prev, recordedDate: date }))
                }
                onChangeUseSpecificTime={(enabled) =>
                  updateActiveDraft((prev) => ({ ...prev, useSpecificTime: enabled }))
                }
                onChangeTime={(time) =>
                  updateActiveDraft((prev) => ({ ...prev, timeValue: time }))
                }
              />
            </div>
          </div>

          {/* Spacious Editorial Writing Canvas */}
          <div className="flex-1 flex flex-col py-5 min-h-[210px]">
            <textarea
              ref={textareaRef}
              rows={6}
              value={activeDraft.content}
              onChange={(e) => {
                const val = e.target.value;
                setError(null);
                updateActiveDraft((prev) => ({ ...prev, content: val }));
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void submitStudio();
                }
              }}
              placeholder="完整记录此刻的故事、光线与心情，或直接拖拽 / Cmd+V 粘贴照片..."
              className="w-full flex-1 min-h-[168px] resize-none border-0 bg-transparent text-[15.5px] leading-[1.85] tracking-[0.01em] text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none"
            />

            {/* Quiet Literary Writing Prompt — visible only on a fresh blank canvas */}
            {!isEditing && charCount === 0 && draftMedia.length === 0 && (
              <div className="mt-auto pt-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleUsePrompt}
                  className="group inline-flex items-center gap-2 text-left text-[12.5px] text-[#9A9A9A] hover:text-[#444444] transition cursor-pointer"
                >
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#D8D8D8] group-hover:bg-black transition-colors shrink-0" />
                  <span>灵感 · {currentPrompt}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPromptIndex((prev) => (prev + 1) % WRITING_PROMPTS.length)}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[#A8A8A8] hover:text-black transition cursor-pointer shrink-0"
                  title="换一句灵感"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>换一句</span>
                </button>
              </div>
            )}
          </div>

          {/* Lower Studio Dock: Photos, Ink Tags & Footer Actions */}
          <div className="mt-auto space-y-4">
            {/* Dropzone & Drag-to-Reorder Photo & AI Sticker Shelf */}
            <div
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer.types).includes('Files')) {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                setIsDraggingFiles(false);
                if (e.dataTransfer.files?.length > 0) {
                  e.preventDefault();
                  void appendImageFiles(Array.from(e.dataTransfer.files));
                }
              }}
              className={`space-y-2 rounded-2xl transition ${
                isDraggingFiles ? 'bg-[#F5F5F5] ring-1 ring-black/20 p-2 -m-2' : ''
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleSelectFiles}
                className="hidden"
              />

              {draftMedia.length === 0 ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full rounded-2xl border border-dashed px-4 py-3.5 flex items-center justify-between gap-4 transition-all duration-200 cursor-pointer group text-left ${
                    isDraggingFiles
                      ? 'border-black/40 bg-[#F3F3F3]'
                      : 'border-[#E3E3E3] bg-[#FAFAFA]/80 hover:bg-[#F5F5F5] hover:border-black/25'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-white ring-1 ring-black/[0.06] group-hover:ring-black/[0.12] flex items-center justify-center text-[#666666] group-hover:text-black transition shrink-0">
                      <ImagePlus className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#222222] group-hover:text-black transition">
                        添加照片或贴纸素材
                      </div>
                      <div className="text-[11.5px] text-[#969696] truncate">
                        支持拖拽或 Cmd+V 粘贴，上传后可一键 AI 抠出白边贴纸
                      </div>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white ring-1 ring-black/[0.06] text-[11px] font-medium text-[#888888] tabular-nums shrink-0">
                    0 / 9
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {draftMedia.map((m) => {
                    const isCutout = m.displayMode === 'cutout' && Boolean(m.stickerDataUrl);
                    const centerTransform =
                      isCutout && m.cutoutPosition === 'centered'
                        ? computeCenteredTransform(m.subjectBbox)
                        : 'none';
                    const isDragged = draggedMediaId === m.localId;

                    return (
                      <div
                        key={m.localId}
                        draggable={draftMedia.length > 1}
                        onDragStart={() => setDraggedMediaId(m.localId)}
                        onDragOver={(e) => {
                          if (draggedMediaId && draggedMediaId !== m.localId) {
                            e.preventDefault();
                          }
                        }}
                        onDrop={(e) => {
                          if (draggedMediaId) {
                            e.preventDefault();
                            e.stopPropagation();
                            reorderMedia(draggedMediaId, m.localId);
                            setDraggedMediaId(null);
                          }
                        }}
                        onDragEnd={() => setDraggedMediaId(null)}
                        className={`relative aspect-[4/3] rounded-xl overflow-hidden bg-white group transition ${
                          isDragged ? 'opacity-45 scale-[0.98]' : ''
                        } ${draftMedia.length > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      >
                        <img
                          src={isCutout ? m.stickerDataUrl! : m.originalDataUrl}
                          alt="预览图"
                          draggable={false}
                          className="media-cutout-img w-full h-full object-cover"
                          style={{ transform: centerTransform }}
                        />

                        {/* Translucent 1px inner hairline stroke matching feed gallery */}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-black/[0.08]"
                        />

                        {draftMedia.length > 1 && (
                          <span
                            title="拖拽调整排序"
                            className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 left-2 w-6 h-6 rounded-full bg-[#141413]/55 text-white flex items-center justify-center pointer-events-none"
                          >
                            <GripVertical className="w-3 h-3" />
                          </span>
                        )}

                        <IconTooltip label="移除照片" align="right" position="bottom">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftMedia((prev) => prev.filter((item) => item.localId !== m.localId))
                            }
                            aria-label="移除照片"
                            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#141413]/75 text-white flex items-center justify-center hover:bg-[#141413] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </IconTooltip>

                        <div className="absolute bottom-2 inset-x-2 flex flex-wrap items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingMediaId(m.localId)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#141413]/85 text-white text-[10.5px] font-medium hover:bg-[#141413] cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>{m.stickerDataUrl ? '重抠' : 'AI 抠图'}</span>
                          </button>

                          {m.stickerDataUrl && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftMedia((prev) =>
                                    prev.map((item) =>
                                      item.localId === m.localId
                                        ? {
                                            ...item,
                                            displayMode:
                                              item.displayMode === 'cutout' ? 'original' : 'cutout'
                                          }
                                        : item
                                    )
                                  )
                                }
                                className="px-2 py-0.5 rounded-full bg-white/95 border border-[#E5E5E5] text-[#141413] text-[10.5px] font-medium cursor-pointer"
                              >
                                {isCutout ? '白边贴纸' : '原图'}
                              </button>
                              {isCutout && (
                                <IconTooltip
                                  label={
                                    m.cutoutPosition === 'original_position'
                                      ? '当前：原图位置（点击居中）'
                                      : '当前：居中展示（点击恢复原位）'
                                  }
                                  align="right"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftMedia((prev) =>
                                        prev.map((item) =>
                                          item.localId === m.localId
                                            ? {
                                                ...item,
                                                cutoutPosition:
                                                  item.cutoutPosition === 'original_position'
                                                    ? 'centered'
                                                    : 'original_position'
                                              }
                                            : item
                                        )
                                      )
                                    }
                                    aria-label="切换贴纸位置模式"
                                    className="inline-flex items-center p-1 rounded-full bg-white/95 border border-[#E5E5E5] text-[#141413] cursor-pointer"
                                  >
                                    {m.cutoutPosition === 'original_position' ? (
                                      <Crosshair className="w-3 h-3" />
                                    ) : (
                                      <Move className="w-3 h-3" />
                                    )}
                                  </button>
                                </IconTooltip>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {draftMedia.length < 9 && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-[4/3] rounded-xl border border-dashed border-[#DFDFDF] bg-[#FAFAFA] hover:bg-[#F3F3F3] hover:border-[#C5C5C5] flex flex-col items-center justify-center gap-1.5 text-[#777777] hover:text-black transition cursor-pointer px-2 text-center"
                    >
                      <ImagePlus className="w-5 h-5" />
                      <span className="text-xs">添加照片 ({draftMedia.length}/9)</span>
                      <span className="text-[10px] text-[#999999]">支持拖拽或 Cmd+V 粘贴</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Direct Tactile Watercolor Ink-Tag Ribbon */}
            {visibleRibbonTags.length > 0 && (
              <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                <span className="text-[11px] text-[#9A9A9A] mr-1 select-none">墨色标签</span>
                {visibleRibbonTags.map((tag) => {
                  const selected = activeDraft.selectedTagIds.includes(tag.id);
                  const hex = getPaletteColor(tag.colorKey).hex;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] transition-all duration-150 cursor-pointer active:scale-[0.97] ${
                        selected
                          ? 'text-[#101010] font-medium'
                          : 'bg-[#FAFAFA] hover:bg-[#F2F2F2] text-[#555555] ring-1 ring-black/[0.06]'
                      }`}
                      style={
                        selected
                          ? {
                              backgroundColor: `${hex}16`,
                              boxShadow: `inset 0 0 0 1px ${hex}55`
                            }
                          : undefined
                      }
                    >
                      <InkDropMark id={tag.id} colorKey={tag.colorKey} size="xs" />
                      <span>{tag.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Attached Location / Quote / Overflow Tag Metadata Preview */}
            <AttachedDraftMeta
              selectedTags={overflowSelectedTags}
              locationName={activeDraft.locationName}
              locationKind={activeDraft.locationKind}
              quotedEntry={quotedEntry}
              onRemoveTag={toggleTag}
              onClearLocation={() => updateActiveDraft((prev) => ({ ...prev, locationName: '' }))}
              onClearQuote={() => updateActiveDraft((prev) => ({ ...prev, quotedEntryId: null }))}
            />

            {error && <div className="text-xs text-[#C84B3C]">{error}</div>}

            {/* Unified Bottom Metadata & Publish Toolbar */}
            <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#F2F2F2] overflow-visible">
              <div className="flex items-center gap-1 overflow-visible">
                <TagPickerPopover
                  tags={tags}
                  selectedTagIds={activeDraft.selectedTagIds}
                  onToggleTag={toggleTag}
                  onCreateTag={onCreateTag}
                  onUpdateTag={onUpdateTag}
                  onDeleteTag={async (id) => {
                    updateActiveDraft((prev) => ({
                      ...prev,
                      selectedTagIds: prev.selectedTagIds.filter((x) => x !== id)
                    }));
                    await onDeleteTag(id);
                  }}
                  align="left"
                />

                <LocationPopover
                  locationName={activeDraft.locationName}
                  locationKind={activeDraft.locationKind}
                  recentLocations={recentLocations}
                  onChangeLocation={(loc, kind) =>
                    updateActiveDraft((prev) => ({ ...prev, locationName: loc, locationKind: kind }))
                  }
                  align="left"
                />

                <QuoteEntryPopover
                  entries={quotableEntries}
                  quotedEntryId={activeDraft.quotedEntryId}
                  onSelectQuote={(id) =>
                    updateActiveDraft((prev) => ({ ...prev, quotedEntryId: id }))
                  }
                  align="left"
                />
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {published ? (
                  <span className="text-[11.5px] font-medium text-[#1D6A42]">
                    {isEditing ? '保存成功，正在返回首页…' : '发布成功，正在返回首页…'}
                  </span>
                ) : (
                  <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#9A9A9A]">
                    {charCount > 0 && (
                      <>
                        <span className="tabular-nums text-[#777777]">{charCount} 字</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>
                      {isEditing ? '修改同步热力图 · ⌘↵' : '已同步草稿 · ⌘↵'}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || published || !canSubmit}
                  className={`inline-flex items-center gap-1.5 px-4.5 py-1.5 rounded-full text-xs font-medium transition-all duration-150 cursor-pointer shrink-0 active:scale-[0.97] disabled:cursor-not-allowed ${
                    published
                      ? 'bg-[#1D6A42] text-white'
                      : canSubmit
                        ? 'bg-black text-white hover:bg-[#262626] shadow-[0_2px_10px_rgba(0,0,0,0.12)]'
                        : 'bg-[#F0F0F0] text-[#B0B0B0]'
                  }`}
                >
                  {published ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isEditing ? '已保存' : '已发布'}</span>
                    </>
                  ) : submitting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>{isEditing ? '保存中' : '发布中'}</span>
                    </>
                  ) : (
                    <span>{isEditing ? '保存' : '发布'}</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {editingItem && (
        <CutoutStudioModal
          originalDataUrl={editingItem.originalDataUrl}
          initialPosition={editingItem.cutoutPosition}
          onCancel={() => setEditingMediaId(null)}
          onConfirm={(res) => handleApplyCutout(editingItem.localId, res)}
        />
      )}
    </>
  );
}
