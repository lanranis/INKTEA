import { formatDateKey, type Entry } from '@mydaily/shared';

export type LocationKind = 'earth' | 'plain';

export interface ComposerDraft {
  content: string;
  selectedTagIds: string[];
  locationName: string;
  locationKind: LocationKind;
  quotedEntryId: string | null;
  recordedDate: string;
  useSpecificTime: boolean;
  timeValue: string;
}

export function getCurrentTimeHM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function createEmptyDraft(defaultDate?: string | null): ComposerDraft {
  return {
    content: '',
    selectedTagIds: [],
    locationName: '',
    locationKind: 'earth',
    quotedEntryId: null,
    recordedDate: defaultDate || formatDateKey(new Date()),
    useSpecificTime: false,
    timeValue: getCurrentTimeHM()
  };
}

export function createDraftFromEntry(entry: Entry): ComposerDraft {
  const dt = new Date(entry.recordedAt);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return {
    content: entry.content,
    selectedTagIds: entry.tags.map((t) => t.id),
    locationName: entry.locationName ?? '',
    locationKind: 'earth',
    quotedEntryId: entry.quotedEntryId ?? null,
    recordedDate: entry.recordedDate,
    useSpecificTime: true,
    timeValue: `${hh}:${mm}`
  };
}

export function buildRecordedAtISO(draft: ComposerDraft): string | undefined {
  const todayKey = formatDateKey(new Date());
  if (draft.useSpecificTime) {
    const [y, m, d] = draft.recordedDate.split('-').map(Number);
    const [hh, mm] = draft.timeValue.split(':').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0).toISOString();
  }
  if (draft.recordedDate !== todayKey) {
    const [y, m, d] = draft.recordedDate.split('-').map(Number);
    const now = new Date();
    return new Date(y, (m || 1) - 1, d || 1, now.getHours(), now.getMinutes(), 0).toISOString();
  }
  return undefined;
}

export function extractRecentLocations(entries: Entry[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const e of entries) {
    const loc = e.locationName?.trim();
    if (loc && !seen.has(loc)) {
      seen.add(loc);
      list.push(loc);
      if (list.length >= 6) break;
    }
  }
  return list;
}

function getDraftStorageKey(userId: string): string {
  return `mydaily_quick_draft_${userId}`;
}

export function hasDraftPayload(draft: ComposerDraft): boolean {
  return Boolean(
    draft.content.trim() ||
      draft.selectedTagIds.length > 0 ||
      draft.locationName.trim() ||
      draft.quotedEntryId
  );
}

export function loadSavedDraft(userId: string): ComposerDraft | null {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ComposerDraft>;
    const base = createEmptyDraft();
    const merged: ComposerDraft = {
      content: typeof parsed.content === 'string' ? parsed.content : '',
      selectedTagIds: Array.isArray(parsed.selectedTagIds)
        ? parsed.selectedTagIds.filter((x): x is string => typeof x === 'string')
        : [],
      locationName: typeof parsed.locationName === 'string' ? parsed.locationName : '',
      locationKind: parsed.locationKind === 'plain' ? 'plain' : 'earth',
      quotedEntryId: typeof parsed.quotedEntryId === 'string' ? parsed.quotedEntryId : null,
      recordedDate:
        typeof parsed.recordedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.recordedDate)
          ? parsed.recordedDate
          : base.recordedDate,
      useSpecificTime: Boolean(parsed.useSpecificTime),
      timeValue:
        typeof parsed.timeValue === 'string' && /^\d{2}:\d{2}$/.test(parsed.timeValue)
          ? parsed.timeValue
          : base.timeValue
    };
    return hasDraftPayload(merged) ? merged : null;
  } catch {
    return null;
  }
}

export function saveDraftToStorage(userId: string, draft: ComposerDraft): void {
  try {
    if (!hasDraftPayload(draft)) {
      localStorage.removeItem(getDraftStorageKey(userId));
      return;
    }
    localStorage.setItem(getDraftStorageKey(userId), JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearSavedDraft(userId: string): void {
  try {
    localStorage.removeItem(getDraftStorageKey(userId));
  } catch {
    // ignore
  }
}
