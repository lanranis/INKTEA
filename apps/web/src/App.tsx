import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatDateKey,
  type CutoutPosition,
  type Entry,
  type HeatmapDaySummary,
  type MediaDisplayMode,
  type ProfileStickerPlacement,
  type StickerVaultItem,
  type Tag,
  type UpdateProfileInput,
  type User
} from '@mydaily/shared';
import {
  CalendarDays,
  Check,
  ImagePlus,
  Loader2,
  MapPin,
  Pencil,
  Quote,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './lib/api';
import { useBodyScrollLock } from './hooks/useBodyScrollLock';
import {
  clearSavedDraft,
  createEmptyDraft,
  loadSavedDraft,
  saveDraftToStorage,
  type ComposerDraft
} from './lib/composer-draft';
import { AccountSecurityModal } from './components/AccountSecurityModal';
import { AuthScreen } from './components/AuthScreen';
import { EmptyState } from './components/EmptyStateIllustration';
import { EditProfileModal } from './components/EditProfileModal';
import { EntryComposer } from './components/EntryComposer';
import { EntryTagRow } from './components/EntryTagRow';
import { FullComposerPage } from './components/FullComposerPage';
import { IconTooltip } from './components/IconTooltip';
import { InkDropMark } from './components/InkDropMark';
import { MediaGallery } from './components/MediaGallery';
import { PersonalProfilePage } from './components/PersonalProfilePage';
import { ProfileShareModal } from './components/ProfileShareModal';
import { ShareCardModal } from './components/ShareCardModal';
import { Toast, type ToastState } from './components/Toast';
import { UserAvatar } from './components/UserAvatar';
import { UserMenuPopover } from './components/UserMenuPopover';
import { XuanHeatmapPanel } from './components/XuanHeatmapPanel';

const PAGE_SIZE = 20;
const CN_MONTHS_LABEL = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月'
];

function formatMonthBanner(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-');
  const mIdx = Number(m) - 1;
  return `${y} · ${CN_MONTHS_LABEL[mIdx] ?? `${Number(m)}月`}`;
}

function formatDisplayTime(recordedDate: string, recordedAt: string): string {
  const dt = new Date(recordedAt);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${recordedDate} · ${hh}:${mm}`;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  const [tags, setTags] = useState<Tag[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [heatmapDays, setHeatmapDays] = useState<HeatmapDaySummary[]>([]);

  // Same-page companion monthly heatmap focus date
  const [focusDate, setFocusDate] = useState<Date>(() => new Date());

  // Page view ('home' | 'compose' | 'profile') & shared composer draft + entry editing
  const [pageView, setPageView] = useState<'home' | 'compose' | 'profile'>('home');
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [composerDraft, setComposerDraft] = useState<ComposerDraft>(() => createEmptyDraft());
  const hydratedUserRef = useRef<string | null>(null);

  // Personal profile state: sticker vault, arrange mode, edit modal & card share modal
  const [profileStickers, setProfileStickers] = useState<StickerVaultItem[]>([]);
  const [profileEntries, setProfileEntries] = useState<Entry[]>([]);
  const [isArrangingProfile, setIsArrangingProfile] = useState(false);
  const [draftProfilePlacements, setDraftProfilePlacements] = useState<ProfileStickerPlacement[]>([]);
  const [savingPlacements, setSavingPlacements] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [shareProfileOpen, setShareProfileOpen] = useState(false);

  // Bidirectional 3-axis filters (tag, date, location) + keyword search
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // In-place 2-tap delete confirm, quote jump-highlight & feed pagination
  const [confirmDeleteEntryId, setConfirmDeleteEntryId] = useState<string | null>(null);
  const [highlightedEntryId, setHighlightedEntryId] = useState<string | null>(null);
  const [pendingJumpEntryId, setPendingJumpEntryId] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Share Card & narrow-viewport heatmap modal state
  const [shareEntry, setShareEntry] = useState<Entry | null>(null);
  const [shareMonthly, setShareMonthly] = useState(false);
  const [mobileHeatmapOpen, setMobileHeatmapOpen] = useState(false);
  const [accountSecurityOpen, setAccountSecurityOpen] = useState(false);
  useBodyScrollLock(Boolean(user) && mobileHeatmapOpen && pageView !== 'compose' && !editingEntry);
  const [authCallbackError, setAuthCallbackError] = useState<string | null>(null);

  // Monochrome Toast & global search ref for `/` keyboard shortcut
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((message: string, tone: 'default' | 'muted' = 'default') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 1900);
  }, []);

  // Hydrate saved draft once per signed-in user, then auto-persist changes
  useEffect(() => {
    if (!user) {
      hydratedUserRef.current = null;
      setComposerDraft(createEmptyDraft());
      return;
    }
    if (hydratedUserRef.current !== user.id) {
      const saved = loadSavedDraft(user.id);
      setComposerDraft(saved ?? createEmptyDraft());
      hydratedUserRef.current = user.id;
    }
  }, [user]);

  useEffect(() => {
    if (user && hydratedUserRef.current === user.id) {
      saveDraftToStorage(user.id, composerDraft);
    }
  }, [user, composerDraft]);

  useEffect(() => {
    if (selectedDate) {
      setComposerDraft((prev) => ({ ...prev, recordedDate: selectedDate }));
    }
  }, [selectedDate]);

  useEffect(() => {
    if (!confirmDeleteEntryId) return;
    const id = window.setTimeout(() => setConfirmDeleteEntryId(null), 3000);
    return () => window.clearTimeout(id);
  }, [confirmDeleteEntryId]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 220);
    return () => window.clearTimeout(id);
  }, [searchQuery]);

  // Global keyboard shortcuts: `/` focuses search on home, `Esc` dismisses modals or clears active filters
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (pageView === 'home' && !editingEntry) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (accountSecurityOpen) {
          setAccountSecurityOpen(false);
        } else if (editProfileOpen) {
          setEditProfileOpen(false);
        } else if (shareProfileOpen) {
          setShareProfileOpen(false);
        } else if (shareEntry) {
          setShareEntry(null);
        } else if (shareMonthly) {
          setShareMonthly(false);
        } else if (mobileHeatmapOpen) {
          setMobileHeatmapOpen(false);
        } else if (isArrangingProfile) {
          setIsArrangingProfile(false);
        } else if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        } else if (
          !isTyping &&
          pageView === 'home' &&
          (selectedTagId || selectedDate || selectedLocation || searchQuery)
        ) {
          setSelectedTagId(null);
          setSelectedDate(null);
          setSelectedLocation(null);
          setSearchQuery('');
          showToast('已清除筛选', 'muted');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    user,
    pageView,
    editingEntry,
    editProfileOpen,
    shareProfileOpen,
    shareEntry,
    shareMonthly,
    mobileHeatmapOpen,
    isArrangingProfile,
    selectedTagId,
    selectedDate,
    selectedLocation,
    searchQuery,
    showToast
  ]);

  useEffect(() => {
    async function init() {
      // Pick up OAuth callback token or error from URL query params
      const params = new URLSearchParams(window.location.search);
      const oauthToken = params.get('auth_token');
      const oauthError = params.get('auth_error');
      if (oauthToken) {
        setStoredToken(oauthToken);
        params.delete('auth_token');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      } else if (oauthError) {
        setAuthCallbackError(oauthError);
        params.delete('auth_error');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      }

      const token = getStoredToken();
      if (!token) {
        setBootstrapping(false);
        return;
      }
      try {
        const { user: me } = await api.me();
        setUser(me);
      } catch {
        setStoredToken(null);
      } finally {
        setBootstrapping(false);
      }
    }
    void init();
  }, []);

  // Fetch generous 14-month window around focusDate so half-year & full-year horizontal scrolls cross years seamlessly
  const heatmapRange = useMemo(() => {
    const fromDt = new Date(focusDate.getFullYear() - 1, focusDate.getMonth(), 1);
    const toDt = new Date(focusDate.getFullYear(), 11, 31);
    return { from: formatDateKey(fromDt), to: formatDateKey(toDt) };
  }, [focusDate]);

  const refreshTagsAndHeatmap = useCallback(async () => {
    if (!user) return;
    const [tRes, hRes, sRes, pRes] = await Promise.all([
      api.listTags(),
      api.getHeatmap(heatmapRange.from, heatmapRange.to),
      api.listProfileStickers(),
      api.listEntries({ limit: 50, offset: 0 })
    ]);
    setTags(tRes.tags);
    setHeatmapDays(hRes.days);
    setProfileStickers(sRes.stickers);
    setProfileEntries(pRes.entries);
    // Prune any stale or cross-account tag/quote IDs from the hydrated draft
    const validTagIds = new Set(tRes.tags.map((t) => t.id));
    const validEntryIds = new Set(pRes.entries.map((e) => e.id));
    setComposerDraft((prev) => {
      const nextTagIds = prev.selectedTagIds.filter((id) => validTagIds.has(id));
      const quoteInvalid =
        Boolean(prev.quotedEntryId) &&
        (pRes.entries.length === 0 ||
          (pRes.entries.length < 50 && !validEntryIds.has(prev.quotedEntryId!)));
      if (nextTagIds.length === prev.selectedTagIds.length && !quoteInvalid) {
        return prev;
      }
      return {
        ...prev,
        selectedTagIds: nextTagIds,
        quotedEntryId: quoteInvalid ? null : prev.quotedEntryId
      };
    });
  }, [user, heatmapRange]);

  const refreshEntries = useCallback(async (keepLoadedCount = false) => {
    if (!user) return;
    const limit = keepLoadedCount ? Math.max(PAGE_SIZE, entries.length) : PAGE_SIZE;
    const { entries: list } = await api.listEntries({
      tagId: selectedTagId ?? undefined,
      date: selectedDate ?? undefined,
      location: selectedLocation ?? undefined,
      q: debouncedQuery || undefined,
      limit,
      offset: 0
    });
    setEntries(list);
    setHasMore(list.length >= limit);
  }, [user, selectedTagId, selectedDate, selectedLocation, debouncedQuery, entries.length]);

  const loadMoreEntries = useCallback(async () => {
    if (!user || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const { entries: next } = await api.listEntries({
        tagId: selectedTagId ?? undefined,
        date: selectedDate ?? undefined,
        location: selectedLocation ?? undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset: entries.length
      });
      setEntries((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const merged = [...prev];
        for (const item of next) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setHasMore(next.length >= PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  }, [
    user,
    loadingMore,
    hasMore,
    selectedTagId,
    selectedDate,
    selectedLocation,
    debouncedQuery,
    entries.length
  ]);

  useEffect(() => {
    void refreshTagsAndHeatmap();
  }, [refreshTagsAndHeatmap]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function loadFirstPage() {
      const { entries: list } = await api.listEntries({
        tagId: selectedTagId ?? undefined,
        date: selectedDate ?? undefined,
        location: selectedLocation ?? undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset: 0
      });
      if (!cancelled) {
        setEntries(list);
        setHasMore(list.length >= PAGE_SIZE);
      }
    }
    void loadFirstPage();
    return () => {
      cancelled = true;
    };
  }, [user, selectedTagId, selectedDate, selectedLocation, debouncedQuery]);

  // Infinite scroll sentinel for smooth feed pagination
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasMore || pageView !== 'home' || editingEntry) return;
    const observer = new IntersectionObserver(
      (obsEntries) => {
        if (obsEntries.some((o) => o.isIntersecting)) {
          void loadMoreEntries();
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMoreEntries, pageView, editingEntry]);

  // Execute pending scroll+highlight once a cleared filter reloads the quoted entry into view
  useEffect(() => {
    if (!pendingJumpEntryId) return;
    const target = document.getElementById(`entry-${pendingJumpEntryId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedEntryId(pendingJumpEntryId);
    setPendingJumpEntryId(null);
  }, [entries, pendingJumpEntryId]);

  useEffect(() => {
    if (!highlightedEntryId) return;
    const id = window.setTimeout(() => setHighlightedEntryId(null), 1600);
    return () => window.clearTimeout(id);
  }, [highlightedEntryId]);

  const handleAuthed = useCallback((token: string, authedUser: User) => {
    setStoredToken(token);
    setUser(authedUser);
  }, []);

  const handleSignOut = () => {
    setStoredToken(null);
    setUser(null);
    setEntries([]);
    setTags([]);
    setHeatmapDays([]);
    setProfileStickers([]);
    setProfileEntries([]);
    setComposerDraft(createEmptyDraft());
    setSelectedDate(null);
    setSelectedTagId(null);
    setSelectedLocation(null);
    setSearchQuery('');
    setEditingEntry(null);
    setPageView('home');
    showToast('已退出登录', 'muted');
  };

  const handleNavigatePeriod = (delta: number) => {
    setFocusDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const handleCreateTag = async (name: string, colorKey: string): Promise<Tag> => {
    const { tag } = await api.createTag(name, colorKey);
    await refreshTagsAndHeatmap();
    return tag;
  };

  const handleUpdateTag = async (tagId: string, patch: { name?: string; colorKey?: string }) => {
    await api.updateTag(tagId, patch);
    await Promise.all([refreshTagsAndHeatmap(), refreshEntries()]);
  };

  const handleDeleteTag = async (tagId: string) => {
    await api.deleteTag(tagId);
    if (selectedTagId === tagId) setSelectedTagId(null);
    await Promise.all([refreshTagsAndHeatmap(), refreshEntries()]);
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (confirmDeleteEntryId !== entryId) {
      setConfirmDeleteEntryId(entryId);
      return;
    }
    setConfirmDeleteEntryId(null);
    await api.deleteEntry(entryId);
    setComposerDraft((prev) =>
      prev.quotedEntryId === entryId ? { ...prev, quotedEntryId: null } : prev
    );
    await Promise.all([refreshTagsAndHeatmap(), refreshEntries(true)]);
    showToast('已删除记录', 'muted');
  };

  const handleJumpToEntry = (targetId: string) => {
    const el = document.getElementById(`entry-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedEntryId(targetId);
      return;
    }
    // Reset active filters if the quoted post was filtered out, then jump once loaded
    setSelectedDate(null);
    setSelectedTagId(null);
    setSelectedLocation(null);
    setSearchQuery('');
    setPendingJumpEntryId(targetId);
  };

  const handleToggleMedia = async (
    entryId: string,
    mediaId: string,
    patch: { displayMode?: MediaDisplayMode; cutoutPosition?: CutoutPosition }
  ) => {
    try {
      const { media: updated } = await api.updateEntryMedia(entryId, mediaId, patch);
      const patchList = (prev: Entry[]) =>
        prev.map((e) =>
          e.id === entryId
            ? { ...e, media: e.media.map((m) => (m.id === mediaId ? updated : m)) }
            : e
        );
      setEntries(patchList);
      setProfileEntries(patchList);
    } catch {
      // ignore transient error
    }
  };

  const handleSaveProfile = async (patch: UpdateProfileInput) => {
    const { user: updated } = await api.updateProfile(patch);
    setUser(updated);
    showToast('已保存个人资料');
  };

  const handleStartArrangingStickers = () => {
    if (!user) return;
    setDraftProfilePlacements(user.profileStickers ?? []);
    setIsArrangingProfile(true);
  };

  const handleSaveArrangingStickers = async () => {
    if (!user || savingPlacements) return;
    setSavingPlacements(true);
    try {
      const { user: updated } = await api.updateProfile({
        profileStickers: draftProfilePlacements
      });
      setUser(updated);
      setIsArrangingProfile(false);
      showToast('已保存贴纸布置');
    } finally {
      setSavingPlacements(false);
    }
  };

  const handleQuickSaveProfileStickers = async (nextPlacements: ProfileStickerPlacement[]) => {
    if (!user) return;
    // Optimistically update local user state so the sticker stays put immediately
    setUser((prev) => (prev ? { ...prev, profileStickers: nextPlacements } : prev));
    try {
      const { user: updated } = await api.updateProfile({
        profileStickers: nextPlacements
      });
      setUser(updated);
    } catch {
      // Revert to server truth on failure
      const { user: fresh } = await api.me();
      setUser(fresh);
    }
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-xs text-[#888888]">
        加载中...
      </div>
    );
  }

  if (!user) {
    return (
      <div key="view-auth" className="page-fade-in">
        <AuthScreen onAuthed={handleAuthed} initialError={authCallbackError} />
        <Toast toast={toast} />
      </div>
    );
  }

  const activeTag = tags.find((t) => t.id === selectedTagId) ?? null;
  const hasFilters = Boolean(selectedTagId || selectedDate || selectedLocation || debouncedQuery);
  const inStudioView = pageView === 'compose' || Boolean(editingEntry);
  const inProfileView = !inStudioView && pageView === 'profile';

  const openProfilePage = () => {
    setEditingEntry(null);
    setIsArrangingProfile(false);
    setPageView('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResetQuickDraft = () => {
    if (user) clearSavedDraft(user.id);
    setComposerDraft(createEmptyDraft(selectedDate));
  };

  return (
    <div className="min-h-screen min-w-[320px] bg-white text-[#101010] overflow-x-clip">
      {/* Minimalist Sticky Top Header aligned cleanly with 1080px asymmetric editorial stage */}
      <header className="sticky top-0 z-30 h-14 bg-white/92 backdrop-blur-md">
        <div className="max-w-[1080px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setEditingEntry(null);
              setIsArrangingProfile(false);
              setPageView('home');
              setMobileHeatmapOpen(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            title="回到主页"
            className="flex items-center gap-2 shrink-0 hover:opacity-70 transition-opacity cursor-pointer"
          >
            <span className="font-editorial text-[18px] font-bold tracking-[0.04em] text-black">
              INKTEA
            </span>
          </button>

          {/* Right-Aligned Action Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {inProfileView ? (
              isArrangingProfile ? (
                <>
                  <button
                    type="button"
                    onClick={() => setIsArrangingProfile(false)}
                    className="px-2.5 py-1 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11.5px] text-[#444444] hover:text-black transition cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={savingPlacements}
                    onClick={() => void handleSaveArrangingStickers()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-black hover:bg-[#262626] text-white text-[11.5px] font-medium transition cursor-pointer disabled:opacity-50"
                  >
                    {savingPlacements ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>完成布置</span>
                  </button>
                </>
              ) : (
                <>
                  <IconTooltip label="贴纸布置" align="right" position="bottom">
                    <button
                      type="button"
                      onClick={handleStartArrangingStickers}
                      aria-label="贴纸布置"
                      className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11.5px] text-[#333333] hover:text-black transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">贴纸布置</span>
                    </button>
                  </IconTooltip>
                  <IconTooltip label="编辑资料" align="right" position="bottom">
                    <button
                      type="button"
                      onClick={() => setEditProfileOpen(true)}
                      aria-label="编辑资料"
                      className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11.5px] text-[#333333] hover:text-black transition cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">编辑资料</span>
                    </button>
                  </IconTooltip>
                  <IconTooltip label="导出个人主页贴纸名片" align="right" position="bottom">
                    <button
                      type="button"
                      onClick={() => setShareProfileOpen(true)}
                      aria-label="分享名片"
                      className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11.5px] text-[#333333] hover:text-black transition cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">分享名片</span>
                    </button>
                  </IconTooltip>
                </>
              )
            ) : !inStudioView ? (
              <>
                {/* Compact Expandable Search Pill */}
                <div
                  className={`relative transition-[width] duration-200 ease-out ${
                    searchQuery
                      ? 'w-[144px] sm:w-[236px]'
                      : 'w-[104px] sm:w-[168px] focus-within:w-[144px] sm:focus-within:w-[236px]'
                  }`}
                >
                  <Search className="w-3.5 h-3.5 text-[#999999] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索...  (/)"
                    className="w-full pl-7 pr-6 py-1 rounded-full bg-[#F5F5F5] text-[11.5px] text-[#101010] placeholder:text-[#999999] border border-transparent focus:bg-white focus:border-[#E0E0E0] focus:outline-none transition"
                  />
                  {searchQuery && (
                    <span className="absolute right-1 top-1/2 -translate-y-1/2">
                      <IconTooltip label="清空搜索" align="right" position="bottom">
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="清空搜索"
                          className="p-0.5 text-[#999999] hover:text-black cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </IconTooltip>
                    </span>
                  )}
                </div>

                <span className="min-[780px]:hidden">
                  <IconTooltip label="查看月历热力图" align="right" position="bottom">
                    <button
                      type="button"
                      onClick={() => setMobileHeatmapOpen(true)}
                      aria-label="查看月历"
                      className={`relative inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1 rounded-full text-[11.5px] transition cursor-pointer ${
                        selectedDate || selectedTagId
                          ? 'bg-black text-white'
                          : 'bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[#333333] hover:text-black'
                      }`}
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">月历</span>
                    </button>
                  </IconTooltip>
                </span>

                <IconTooltip label="发布记录（支持纯文字、多图与 AI 抠图）" align="right" position="bottom">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEntry(null);
                      setPageView('compose');
                    }}
                    aria-label="写图文"
                    className="inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11.5px] text-[#333333] hover:text-black transition cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">写图文</span>
                  </button>
                </IconTooltip>
              </>
            ) : null}

            {!(inProfileView && isArrangingProfile) && (
              <UserMenuPopover
                user={user}
                variant={inProfileView ? 'profile-more' : 'default'}
                onOpenProfile={openProfilePage}
                onOpenEditProfile={() => setEditProfileOpen(true)}
                onOpenAccountSecurity={() => setAccountSecurityOpen(true)}
                onSignOut={handleSignOut}
              />
            )}
          </div>
        </div>
      </header>

      {/* Main Content Stage: Studio / Personal Profile / Home Stream */}
      {inStudioView ? (
        <div key={editingEntry ? `view-edit-${editingEntry.id}` : 'view-compose'} className="page-fade-in">
          <FullComposerPage
            tags={tags}
            entries={entries}
            draft={composerDraft}
            editingEntry={editingEntry}
            onChangeDraft={setComposerDraft}
            onResetDraft={handleResetQuickDraft}
            onBackHome={(discardedEdits) => {
              setEditingEntry(null);
              setPageView('home');
              if (discardedEdits) showToast('已放弃修改', 'muted');
            }}
            onCreateTag={handleCreateTag}
            onUpdateTag={handleUpdateTag}
            onDeleteTag={handleDeleteTag}
            onPublished={async () => {
              const wasEditing = Boolean(editingEntry);
              await Promise.all([refreshTagsAndHeatmap(), refreshEntries(wasEditing)]);
              setEditingEntry(null);
              setPageView('home');
              showToast(wasEditing ? '已保存修改' : '已发布记录');
            }}
          />
        </div>
      ) : inProfileView ? (
        <div key="view-profile" className="page-fade-in">
          <PersonalProfilePage
          user={user}
          entries={profileEntries}
          tags={tags}
          stickers={profileStickers}
          isArranging={isArrangingProfile}
          draftPlacements={draftProfilePlacements}
          onChangePlacements={setDraftProfilePlacements}
          onQuickSaveStickers={handleQuickSaveProfileStickers}
          onSelectLocationFilter={(loc) => {
            setSelectedLocation(loc);
            setPageView('home');
          }}
          onSelectTagFilter={(tagId) => {
            setSelectedTagId(tagId);
            setPageView('home');
          }}
          onQuoteEntry={(entryId) => {
            setComposerDraft((prev) => ({ ...prev, quotedEntryId: entryId }));
            setEditingEntry(null);
            setPageView('compose');
          }}
          onEditEntry={(entry) => setEditingEntry(entry)}
          onShareEntry={(entry) => setShareEntry(entry)}
          onDeleteEntry={handleDeleteEntry}
          confirmDeleteEntryId={confirmDeleteEntryId}
          onToggleMedia={(entryId, mediaId, patch) =>
            void handleToggleMedia(entryId, mediaId, patch)
          }
          onJumpToEntryInHome={(entryId) => {
            setPageView('home');
            window.setTimeout(() => handleJumpToEntry(entryId), 60);
          }}
          onOpenComposer={() => {
            setEditingEntry(null);
            setPageView('compose');
          }}
          onOpenEditProfile={() => setEditProfileOpen(true)}
        />
        </div>
      ) : (
      <main key="view-home" className="page-fade-in max-w-[1080px] mx-auto px-4 sm:px-6 py-6 sm:py-7">
        <div className="flex flex-col min-[780px]:flex-row items-start justify-center gap-6 lg:gap-9">
          {/* Primary Column: Pure-White Threads Stream (Widened by ~8% of right rail for calmer hierarchy) */}
          <section className="flex-1 min-w-0 max-w-[672px] w-full mx-auto min-[780px]:mx-0">
            {/* Fixed-Height Editorial Status Bar (Hidden when feed is completely empty without filters) */}
            {(hasFilters || entries.length > 0) && (
              <div className="h-8 mb-3 flex items-center justify-between gap-2 text-xs">
                {hasFilters ? (
                  <>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 text-[#666666]">
                      {selectedDate && (
                        <span className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-full bg-[#F5F5F5] text-[#101010]">
                          {selectedDate}
                          <button
                            type="button"
                            onClick={() => setSelectedDate(null)}
                            className="cursor-pointer text-[#888888] hover:text-black"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )}
                      {activeTag && (
                        <span className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-full bg-[#F5F5F5] text-[#101010]">
                          <InkDropMark id={activeTag.id} colorKey={activeTag.colorKey} size="sm" />
                          {activeTag.name}
                          <button
                            type="button"
                            onClick={() => setSelectedTagId(null)}
                            className="cursor-pointer text-[#888888] hover:text-black"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )}
                      {selectedLocation && (
                        <span className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-full bg-[#F5F5F5] text-[#101010]">
                          <MapPin className="w-3 h-3 text-[#777777]" />
                          {selectedLocation}
                          <button
                            type="button"
                            onClick={() => setSelectedLocation(null)}
                            className="cursor-pointer text-[#888888] hover:text-black"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )}
                      {debouncedQuery && (
                        <span className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-full bg-[#F5F5F5] text-[#101010]">
                          “{debouncedQuery}”
                        </span>
                      )}
                      <span className="text-[#999999] shrink-0">{entries.length} 篇</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(null);
                        setSelectedTagId(null);
                        setSelectedLocation(null);
                        setSearchQuery('');
                      }}
                      className="text-[11px] text-[#888888] hover:text-black underline cursor-pointer shrink-0"
                    >
                      清除
                    </button>
                  </>
                ) : (
                  <div className="flex items-center justify-between w-full text-[11.5px] text-[#999999]">
                    <span>全部记录</span>
                    <span className="tabular-nums">{entries.length} 篇</span>
                  </div>
                )}
              </div>
            )}

            {/* Threads Feed List */}
            {entries.length === 0 ? (
              hasFilters ? (
                <EmptyState
                  scene="search-empty"
                  title={
                    debouncedQuery
                      ? `翻遍了纸页，没找到「${debouncedQuery}」`
                      : '这一页风平浪静，没有找到足迹'
                  }
                  description="换个日期、标签或关键词再找找，或者先回到全部记录。"
                />
              ) : (
                <EmptyState
                  scene="blank-journal"
                  title="新的一页，茶刚泡好"
                  description="窗外的光、路过的猫，或是一句没头没尾的念头——都值得落在纸上。"
                />
              )
            ) : (
              <div className="divide-y divide-[#F0F0F0]">
                {entries.map((entry, idx) => {
                  const monthKey = entry.recordedDate.slice(0, 7);
                  const prevMonthKey = idx > 0 ? entries[idx - 1].recordedDate.slice(0, 7) : monthKey;
                  const showMonthDivider = idx > 0 && monthKey !== prevMonthKey;
                  const isHighlighted = highlightedEntryId === entry.id;
                  const isConfirmingDelete = confirmDeleteEntryId === entry.id;

                  return (
                    <div key={entry.id}>
                      {showMonthDivider && (
                        <div className="pt-5 pb-1 text-[11px] text-[#999999] font-medium tracking-wider">
                          {formatMonthBanner(monthKey)}
                        </div>
                      )}

                      <article
                        id={`entry-${entry.id}`}
                        className={`group/post flex gap-3.5 transition-all duration-500 ${
                          idx === 0 ? 'pt-1 pb-6' : 'py-5'
                        } ${
                          isHighlighted
                            ? 'bg-[#F7F7F7] ring-1 ring-black/[0.08] rounded-2xl px-3 -mx-3'
                            : ''
                        }`}
                      >
                        <div className="flex flex-col items-center shrink-0 pt-0.5">
                          <button
                            type="button"
                            onClick={openProfilePage}
                            title="进入个人主页"
                            className="cursor-pointer hover:opacity-85 transition-opacity"
                          >
                            <UserAvatar user={user} size="md" />
                          </button>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1 sm:gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                              <button
                                type="button"
                                onClick={openProfilePage}
                                className="text-[14px] font-semibold text-black hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
                              >
                                {user.nickname}
                              </button>
                              <span className="text-[11.5px] text-[#999999] whitespace-nowrap tabular-nums">
                                {formatDisplayTime(entry.recordedDate, entry.recordedAt)}
                              </span>
                              {entry.locationName && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedLocation(
                                      selectedLocation === entry.locationName ? null : entry.locationName
                                    )
                                  }
                                  title="点击按此位置筛选记录"
                                  className={`inline-flex items-center gap-0.5 text-[11.5px] transition cursor-pointer whitespace-nowrap max-w-[180px] ${
                                    selectedLocation === entry.locationName
                                      ? 'text-black font-medium underline underline-offset-2'
                                      : 'text-[#777777] hover:text-black'
                                  }`}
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
                                    onClick={() => {
                                      setComposerDraft((prev) => ({
                                        ...prev,
                                        quotedEntryId: entry.id
                                      }));
                                      if (window.innerWidth < 920) {
                                        setEditingEntry(null);
                                        setPageView('compose');
                                      }
                                    }}
                                    aria-label="引用这条"
                                    className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                                  >
                                    <Quote className="w-3.5 h-3.5" />
                                  </button>
                                </IconTooltip>
                                <IconTooltip label="编辑记录">
                                  <button
                                    type="button"
                                    onClick={() => setEditingEntry(entry)}
                                    aria-label="编辑记录"
                                    className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                </IconTooltip>
                                <IconTooltip label="导出分享图">
                                  <button
                                    type="button"
                                    onClick={() => setShareEntry(entry)}
                                    aria-label="导出分享图"
                                    className="p-1.5 rounded-full text-[#999999] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                                  >
                                    <Share2 className="w-3.5 h-3.5" />
                                  </button>
                                </IconTooltip>
                                <IconTooltip label={isConfirmingDelete ? '再次点击确认删除' : '删除记录'} align="right">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteEntry(entry.id)}
                                    aria-label={isConfirmingDelete ? '确认删除' : '删除记录'}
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
                              onClick={() => handleJumpToEntry(entry.quotedEntry!.id)}
                              title="点击定位到原记录"
                              className="w-full text-left bg-[#F6F6F6] hover:bg-[#EFEFEF] rounded-xl px-3.5 py-2.5 space-y-1 transition cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                                {entry.quotedEntry.tags[0] && (
                                  <InkDropMark
                                    id={`q-${entry.quotedEntry.tags[0].id}`}
                                    colorKey={entry.quotedEntry.tags[0].colorKey}
                                    size="xs"
                                  />
                                )}
                                <span className="tabular-nums">
                                  引用 · {entry.quotedEntry.recordedDate}
                                </span>
                                {entry.quotedEntry.locationName && (
                                  <span>· {entry.quotedEntry.locationName}</span>
                                )}
                              </div>
                              <p className="text-[12.5px] leading-relaxed text-[#444444] line-clamp-2">
                                {entry.quotedEntry.content || '[图文记录]'}
                              </p>
                            </button>
                          )}

                          <MediaGallery
                            media={entry.media}
                            onToggleMedia={(mediaId, patch) =>
                              void handleToggleMedia(entry.id, mediaId, patch)
                            }
                          />

                          <EntryTagRow
                            tags={entry.tags}
                            selectedTagId={selectedTagId}
                            onSelectTag={(tagId) =>
                              setSelectedTagId(selectedTagId === tagId ? null : tagId)
                            }
                          />
                        </div>
                      </article>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Infinite Scroll Sentinel & Clean Pagination Footer */}
            {entries.length > 0 && (
              <div ref={loadMoreSentinelRef} className="pt-4 pb-8 flex justify-center">
                {hasMore ? (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreEntries()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-xs text-[#555555] hover:text-black transition cursor-pointer disabled:opacity-60"
                  >
                    {loadingMore && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>{loadingMore ? '加载中...' : '加载更多记录'}</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-[#AEAEAE]">已到底部</span>
                )}
              </div>
            )}
          </section>

          {/* Right Sticky Companion Rail: Monthly Heatmap on top, Quick Composer below (visible down to 780px) */}
          <aside className="hidden min-[780px]:block w-[292px] lg:w-[324px] shrink-0 sticky top-20 self-start space-y-4">
            <XuanHeatmapPanel
              focusDate={focusDate}
              onNavigatePeriod={handleNavigatePeriod}
              heatmapDays={heatmapDays}
              tags={tags}
              selectedTagId={selectedTagId}
              onSelectTag={setSelectedTagId}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onOpenMonthlyShare={() => setShareMonthly(true)}
            />

            <EntryComposer
              tags={tags}
              entries={entries}
              draft={composerDraft}
              onChangeDraft={setComposerDraft}
              onResetDraft={handleResetQuickDraft}
              onOpenFullComposer={() => {
                setEditingEntry(null);
                setPageView('compose');
              }}
              onCreateTag={handleCreateTag}
              onUpdateTag={handleUpdateTag}
              onDeleteTag={handleDeleteTag}
              onCreated={async () => {
                await Promise.all([refreshTagsAndHeatmap(), refreshEntries()]);
                showToast('已记录');
              }}
            />
          </aside>
        </div>
      </main>
      )}

      {/* Narrow-Viewport Monthly Heatmap Sheet */}
      {mobileHeatmapOpen && !inStudioView && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-start sm:items-center justify-center p-4 pt-16 sm:pt-4 min-[780px]:hidden overscroll-none"
          onClick={() => setMobileHeatmapOpen(false)}
        >
          <div
            className="w-full max-w-[360px] relative"
            onClick={(e) => e.stopPropagation()}
          >
            <XuanHeatmapPanel
              focusDate={focusDate}
              onNavigatePeriod={handleNavigatePeriod}
              heatmapDays={heatmapDays}
              tags={tags}
              selectedTagId={selectedTagId}
              onSelectTag={setSelectedTagId}
              selectedDate={selectedDate}
              onSelectDate={(d) => {
                setSelectedDate(d);
                if (d) setMobileHeatmapOpen(false);
              }}
              onOpenMonthlyShare={() => {
                setMobileHeatmapOpen(false);
                setShareMonthly(true);
              }}
            />
          </div>
        </div>
      )}

      {accountSecurityOpen && (
        <AccountSecurityModal
          user={user}
          onClose={() => setAccountSecurityOpen(false)}
          onUpdated={(updated) => {
            setUser(updated);
            showToast('已更新登录密码');
          }}
        />
      )}
      {editProfileOpen && (
        <EditProfileModal
          user={user}
          onClose={() => setEditProfileOpen(false)}
          onSave={handleSaveProfile}
        />
      )}
      {shareProfileOpen && (
        <ProfileShareModal
          user={user}
          stickers={profileStickers}
          onClose={() => setShareProfileOpen(false)}
          onDownloaded={() => showToast('已保存个人名片 PNG')}
        />
      )}
      {shareEntry && (
        <ShareCardModal
          mode={{ type: 'entry', entry: shareEntry }}
          onClose={() => setShareEntry(null)}
          onDownloaded={() => showToast('已保存分享图 PNG')}
        />
      )}
      {shareMonthly && (
        <ShareCardModal
          mode={{
            type: 'monthly',
            year: focusDate.getFullYear(),
            monthIndex0: focusDate.getMonth(),
            days: heatmapDays,
            tags,
            nickname: user.nickname
          }}
          onClose={() => setShareMonthly(false)}
          onDownloaded={() => showToast('已保存月度画卡 PNG')}
        />
      )}
      <Toast toast={toast} />
    </div>
  );
}
