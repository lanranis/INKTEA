import { useEffect, useMemo, useRef, useState } from 'react';
import { CURATED_PALETTE, getPaletteColor } from '@mydaily/design-tokens';
import type { Tag } from '@mydaily/shared';
import { ArrowLeft, Check, Palette, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useSmartPopover } from '../lib/use-smart-popover';
import { EmptyState } from './EmptyStateIllustration';
import { IconTooltip } from './IconTooltip';
import { InkDropMark } from './InkDropMark';

interface TagPickerPopoverProps {
  tags: Tag[];
  selectedTagIds: string[];
  onToggleTag: (tagId: string) => void;
  onCreateTag: (name: string, colorKey: string) => Promise<Tag>;
  onUpdateTag: (tagId: string, patch: { name?: string; colorKey?: string }) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
  align?: 'left' | 'right';
}

function getMineralButtonBg(colorKey: string): string {
  const [r, g, b] = getPaletteColor(colorKey).rgb;
  const mix = (ch: number, target: number, ratio: number) =>
    Math.round(ch * (1 - ratio) + target * ratio);
  return `rgb(${mix(r, 28, 0.24)}, ${mix(g, 26, 0.24)}, ${mix(b, 24, 0.24)})`;
}

/**
 * Collapsed progressive-disclosure Tag Picker & Maintenance Popover:
 * - View 1 (Default): Clean single-column list showing ALL tags + search/1-step quick create.
 * - View 2 (Color Studio): B1 borderless Xuan-paper styling + two-row 9x2 flowing palette.
 */
export function TagPickerPopover({
  tags,
  selectedTagIds,
  onToggleTag,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  align = 'left'
}: TagPickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'list' | 'edit'>('list');
  const [query, setQuery] = useState('');
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [editName, setEditName] = useState('');
  const [editColorKey, setEditColorKey] = useState<string>(CURATED_PALETTE[0].key);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    if (!confirmingDelete) return;
    const id = window.setTimeout(() => setConfirmingDelete(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmingDelete]);

  useEffect(() => {
    if (!open || mode !== 'edit') setConfirmingDelete(false);
  }, [open, mode, editingTag]);

  // Map colorKey -> tag names using it (excluding tag currently being edited)
  const usedColorOwners = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const t of tags) {
      if (mode === 'edit' && editingTag && t.id === editingTag.id) continue;
      const list = map.get(t.colorKey) ?? [];
      list.push(t.name);
      map.set(t.colorKey, list);
    }
    return map;
  }, [tags, mode, editingTag]);

  // Unused colors first, already-assigned colors gently grouped at the tail
  const orderedPalette = useMemo(() => {
    const unused = CURATED_PALETTE.filter((c) => !usedColorOwners.has(c.key));
    const used = CURATED_PALETTE.filter((c) => usedColorOwners.has(c.key));
    return [...unused, ...used];
  }, [usedColorOwners]);

  const firstUnusedKey = useMemo(
    () => orderedPalette.find((c) => !usedColorOwners.has(c.key))?.key ?? CURATED_PALETTE[0].key,
    [orderedPalette, usedColorOwners]
  );

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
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

  const filteredTags = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((t) => t.name.toLowerCase().includes(q));
  }, [tags, query]);

  const trimmedQuery = query.trim();
  const exactMatch = useMemo(
    () => tags.find((t) => t.name.toLowerCase() === trimmedQuery.toLowerCase()) ?? null,
    [tags, trimmedQuery]
  );

  const openEditView = (tag: Tag) => {
    setError(null);
    setEditingTag(tag);
    setEditName(tag.name);
    setEditColorKey(tag.colorKey);
    setMode('edit');
  };

  const handleQuickCreate = async () => {
    if (!trimmedQuery || saving) return;
    if (exactMatch) {
      if (!selectedTagIds.includes(exactMatch.id)) {
        onToggleTag(exactMatch.id);
      }
      setQuery('');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const created = await onCreateTag(trimmedQuery, firstUnusedKey);
      if (!selectedTagIds.includes(created.id)) {
        onToggleTag(created.id);
      }
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建标签失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingTag || saving) return;
    const clean = editName.trim();
    if (!clean) {
      setError('请输入标签名');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onUpdateTag(editingTag.id, { name: clean, colorKey: editColorKey });
      setMode('list');
      setEditingTag(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEdit = async () => {
    if (!editingTag || saving) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setConfirmingDelete(false);
    setError(null);
    setSaving(true);
    try {
      await onDeleteTag(editingTag.id);
      setMode('list');
      setEditingTag(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setSaving(false);
    }
  };

  const activeColorMeta = getPaletteColor(editColorKey);
  const activeColorUsedBy = usedColorOwners.get(editColorKey);
  const validSelectedCount = useMemo(() => {
    if (selectedTagIds.length === 0) return 0;
    const tagSet = new Set(tags.map((t) => t.id));
    return selectedTagIds.filter((id) => tagSet.has(id)).length;
  }, [selectedTagIds, tags]);
  const hasSelected = validSelectedCount > 0;
  const popAlignClass = align === 'right' ? 'right-0' : 'left-0';

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <IconTooltip label="选择 / 维护标签" align={align}>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setMode('list');
            setError(null);
          }}
          aria-label="选择 / 维护标签"
          className={`h-7 px-2 rounded-lg inline-flex items-center gap-1 text-xs transition cursor-pointer ${
            hasSelected
              ? 'text-[#101010] hover:bg-[#F5F5F5] font-medium'
              : open
                ? 'bg-[#F5F5F5] text-black'
                : 'text-[#888888] hover:bg-[#F5F5F5] hover:text-black'
          }`}
        >
          <TagIcon
            className={`w-3.5 h-3.5 ${
              hasSelected ? 'fill-current [&>circle]:fill-white [&>circle]:stroke-white' : ''
            }`}
          />
          {hasSelected && <span className="text-[11px] tabular-nums">{validSelectedCount}</span>}
        </button>
      </IconTooltip>

      {open && (
        <div
          ref={popoverRef}
          style={popoverStyle}
          className={`rounded-[20px] bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] overflow-visible transition-[width] duration-200 ${
            mode === 'edit'
              ? 'w-[min(calc(100vw-24px),324px)] p-3.5 space-y-3'
              : 'w-[min(calc(100vw-24px),268px)] p-2.5 space-y-2'
          }`}
        >
          {mode === 'list' ? (
            <>
              {/* Quick Search & 1-Step Create */}
              <div className="flex items-center gap-2 bg-[#F5F5F5] focus-within:bg-[#EFEFEF] rounded-xl px-2.5 py-1.5 transition">
                <InkDropMark id="quick-create-preview" colorKey={firstUnusedKey} size="sm" animated />
                <input
                  type="text"
                  maxLength={16}
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickCreate();
                    }
                  }}
                  placeholder="搜索或输入新标签…"
                  className="flex-1 min-w-0 text-xs bg-transparent text-[#101010] placeholder:text-[#999999] focus:outline-none"
                />
              </div>

              {error && <div className="px-1 text-[11px] text-[#DC2626]">{error}</div>}

              {/* Single-column full list: 100% visible, zero wrapping clutter */}
              <div className="max-h-[212px] overflow-y-auto overscroll-contain space-y-0.5 pr-0.5">
                {filteredTags.length === 0 && !trimmedQuery && (
                  <EmptyState
                    size="sm"
                    scene="tag-empty"
                    title="还没有专属标签"
                    description="在上方输入名字回车，第一枚水彩标签就诞生了"
                  />
                )}

                {filteredTags.map((tag) => {
                  const selected = selectedTagIds.includes(tag.id);
                  return (
                    <div
                      key={tag.id}
                      className={`group flex items-center justify-between rounded-lg px-2 py-1 transition ${
                        selected ? 'bg-[#F0F0F0]' : 'hover:bg-[#F6F6F6]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleTag(tag.id)}
                        className={`flex-1 min-w-0 flex items-center gap-2 text-left text-xs cursor-pointer ${
                          selected ? 'text-black font-medium' : 'text-[#444444] hover:text-black'
                        }`}
                      >
                        <InkDropMark id={tag.id} colorKey={tag.colorKey} size="sm" animated />
                        <span className="truncate">{tag.name}</span>
                        {selected && <Check className="w-3 h-3 text-black ml-auto mr-1 shrink-0" />}
                      </button>

                      <IconTooltip label="改名 / 换色" align="right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditView(tag);
                          }}
                          aria-label={`编辑标签 ${tag.name}`}
                          className="p-1 rounded-md text-[#999999] opacity-55 group-hover:opacity-100 hover:text-black hover:bg-white transition cursor-pointer shrink-0"
                        >
                          <Palette className="w-3 h-3" />
                        </button>
                      </IconTooltip>
                    </div>
                  );
                })}

                {trimmedQuery && !exactMatch && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleQuickCreate()}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs bg-[#F6F6F6] hover:bg-[#EFEFEF] text-[#101010] cursor-pointer transition disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Plus className="w-3 h-3 text-[#777777] shrink-0" />
                      <InkDropMark id="new-tag-drop" colorKey={firstUnusedKey} size="sm" animated />
                      <span className="truncate">
                        创建「<strong>{trimmedQuery}</strong>」
                      </span>
                    </span>
                    <span className="text-[10.5px] text-[#888888] shrink-0">
                      {getPaletteColor(firstUnusedKey).pigmentName}
                    </span>
                  </button>
                )}
              </div>
            </>
          ) : (
            /* View 2: B1 Borderless Studio + Two-row 9x2 Flowing Xuan-Ink Palette */
            <>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setEditingTag(null);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#777777] hover:text-black cursor-pointer transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>返回列表</span>
                </button>

                {editingTag && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeleteEdit()}
                    className={`inline-flex items-center gap-1 text-xs cursor-pointer transition ${
                      confirmingDelete
                        ? 'px-2 py-0.5 rounded-full bg-[#FDF2F0] text-[#C84B3C] border border-[#F5D3CD] font-medium'
                        : 'text-[#A8A095] hover:text-[#C84B3C]'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{confirmingDelete ? '确认删除' : '删除'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 bg-[#F5F5F5] focus-within:bg-[#EFEFEF] rounded-xl px-3 py-1.5 transition">
                  <InkDropMark
                    id={`preview-${editColorKey}`}
                    colorKey={editColorKey}
                    size="sm"
                    animated
                  />
                  <input
                    type="text"
                    maxLength={16}
                    value={editName}
                    onChange={(e) => {
                      setEditName(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveEdit();
                      }
                    }}
                    placeholder="标签名称"
                    className="flex-1 min-w-0 text-xs bg-transparent text-[#101010] placeholder:text-[#999999] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={saving || !editName.trim()}
                  onClick={() => void handleSaveEdit()}
                  style={
                    editName.trim()
                      ? { backgroundColor: getMineralButtonBg(editColorKey), color: '#FFFFFF' }
                      : { backgroundColor: '#F0F0F0', color: '#B0B0B0' }
                  }
                  className="px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 disabled:cursor-not-allowed"
                >
                  {saving ? '...' : '保存'}
                </button>
              </div>

              {/* Two-row 9x2 Xuan Palette: Unused vibrant front, used muted with dot at tail */}
              <div className="grid grid-cols-9 gap-y-2 gap-x-1 overflow-visible">
                {orderedPalette.map((c) => {
                  const chosen = editColorKey === c.key;
                  const owners = usedColorOwners.get(c.key);
                  const isUsed = Boolean(owners && owners.length > 0);
                  const tipLabel = isUsed
                    ? `${c.name} · 已用于「${owners!.join('、')}」`
                    : `${c.name} · ${c.pigmentName}`;

                  return (
                    <IconTooltip key={c.key} label={tipLabel}>
                      <button
                        type="button"
                        onClick={() => setEditColorKey(c.key)}
                        aria-label={tipLabel}
                        className={`relative flex items-center justify-center p-0.5 cursor-pointer transition-all ${
                          chosen
                            ? 'scale-110 opacity-100'
                            : isUsed
                            ? 'opacity-45 saturate-50 hover:opacity-85 hover:scale-105'
                            : 'hover:scale-110'
                        }`}
                      >
                        <InkDropMark
                          id={`palette-${c.key}`}
                          colorKey={c.key}
                          size="md"
                          active={chosen}
                          animated
                        />
                        {isUsed && !chosen && (
                          <span className="pointer-events-none absolute w-1.5 h-1.5 rounded-full bg-white/95 shadow-[0_0_2px_rgba(0,0,0,0.45)]" />
                        )}
                      </button>
                    </IconTooltip>
                  );
                })}
              </div>

              <div className="h-4 flex items-center text-[11px]">
                <span className={`truncate ${error ? 'text-[#DC2626]' : 'text-[#888888]'}`}>
                  {error ??
                    (activeColorUsedBy
                      ? `${activeColorMeta.name} · 已被「${activeColorUsedBy.join('、')}」使用`
                      : `${activeColorMeta.name} · ${activeColorMeta.pigmentName}`)}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
