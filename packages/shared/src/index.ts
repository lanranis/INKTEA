export type Visibility = 'private' | 'public';
export type MediaDisplayMode = 'original' | 'cutout';
export type CutoutPosition = 'original_position' | 'centered';
export type CutoutMethod = 'none' | 'auto_subject' | 'user_prompt';

export interface SubjectBbox {
  /** Normalized 0..1 coordinates within original image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ProfileLayoutAlign = 'left' | 'center';

export interface ProfileStickerPlacement {
  mediaId: string;
  /** Normalized 0..100 X percentage inside profile sticker canvas */
  xPct: number;
  /** Normalized 0..100 Y percentage inside profile sticker canvas */
  yPct: number;
  /** Rotation in degrees (-180..180) */
  rot: number;
  /** Optional relative scale (0.6..1.6, default 1) */
  scale?: number;
}

export interface StickerVaultItem {
  mediaId: string;
  entryId: string;
  stickerUrl: string;
  cutoutUrl: string | null;
  originalUrl: string;
  width: number;
  height: number;
  subjectBbox: SubjectBbox | null;
  recordedDate: string;
  locationName: string | null;
  entryContent: string;
}

export interface User {
  id: string;
  email: string | null;
  nickname: string;
  handle: string | null;
  bio: string | null;
  statusText: string | null;
  avatarUrl: string | null;
  profileAlign: ProfileLayoutAlign;
  profileStickers: ProfileStickerPlacement[];
  hasWechatBound: boolean;
  hasPassword?: boolean;
  createdAt: string;
}

export type EmailDeliveryMode = 'smtp' | 'resend' | 'brevo' | 'unconfigured';

export interface AuthProvidersInfo {
  emailDelivery: EmailDeliveryMode;
  emailProviderLabel?: string;
  github: boolean;
  google: boolean;
  wechat: boolean;
}

export interface SendEmailCodeResult {
  ok: boolean;
  delivery: Exclude<EmailDeliveryMode, 'unconfigured'>;
  providerLabel?: string;
  cooldownSeconds: number;
}

export interface UpdateProfileInput {
  nickname?: string;
  handle?: string | null;
  bio?: string | null;
  statusText?: string | null;
  /** Pass a data:image/* URL to upload new avatar, null to reset to default avatar, or omit to keep unchanged */
  avatarDataUrl?: string | null;
  /** Preset default monochrome avatar path (e.g. '/avatars/girl-bun-tea.png') */
  avatarPresetUrl?: string | null;
  profileAlign?: ProfileLayoutAlign;
  profileStickers?: ProfileStickerPlacement[];
}

export interface DefaultAvatarPreset {
  id: string;
  label: string;
  url: string;
}

export const DEFAULT_AVATAR_PRESETS: readonly DefaultAvatarPreset[] = [
  { id: 'girl-braids', label: '双麻花辫', url: '/avatars/girl-braids.png' },
  { id: 'girl-bob-clip', label: '发夹波波头', url: '/avatars/girl-bob-clip.png' },
  { id: 'girl-beret', label: '贝雷帽女生', url: '/avatars/girl-beret.png' },
  { id: 'girl-bun-tea', label: '丸子头品茶', url: '/avatars/girl-bun-tea.png' },
  { id: 'girl-scarf', label: '围巾眯眼', url: '/avatars/girl-scarf.png' },
  { id: 'girl-glasses', label: '圆框眼镜', url: '/avatars/girl-glasses.png' },
  { id: 'girl-daisy', label: '耳畔小雏菊', url: '/avatars/girl-daisy.png' },
  { id: 'girl-bucket-hat', label: '渔夫帽', url: '/avatars/girl-bucket-hat.png' },
  { id: 'girl-kitten', label: '肩头小猫', url: '/avatars/girl-kitten.png' },
  { id: 'min-bob-glasses', label: '日系短发眼镜', url: '/avatars/min-bob-glasses.png' },
  { id: 'min-beanie', label: '冷帽少年', url: '/avatars/min-beanie.png' },
  { id: 'min-curly', label: '羊毛卷', url: '/avatars/min-curly.png' },
  { id: 'min-cap', label: '鸭舌帽', url: '/avatars/min-cap.png' },
  { id: 'min-turtleneck', label: '高领中分', url: '/avatars/min-turtleneck.png' },
  { id: 'min-round-glasses', label: '黑框圆眼镜', url: '/avatars/min-round-glasses.png' },
  { id: 'min-ponytail', label: '低马尾衬衫', url: '/avatars/min-ponytail.png' },
  { id: 'min-buzz-glasses', label: '寸头方框', url: '/avatars/min-buzz-glasses.png' },
  { id: 'min-hoodie-beanie', label: '卫衣冷帽', url: '/avatars/min-hoodie-beanie.png' }
] as const;

const DEFAULT_AVATAR_URL_SET = new Set(DEFAULT_AVATAR_PRESETS.map((p) => p.url));

export function isValidDefaultAvatarUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && DEFAULT_AVATAR_URL_SET.has(url);
}

export function getFallbackDefaultAvatarUrl(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return DEFAULT_AVATAR_PRESETS[hash % DEFAULT_AVATAR_PRESETS.length].url;
}

export interface Tag {
  id: string;
  userId: string;
  name: string;
  colorKey: string;
  sortOrder: number;
  entryCount?: number;
}

export interface EntryMedia {
  id: string;
  entryId: string;
  sortOrder: number;
  originalUrl: string;
  cutoutUrl: string | null;
  stickerUrl: string | null;
  width: number;
  height: number;
  subjectBbox: SubjectBbox | null;
  displayMode: MediaDisplayMode;
  cutoutPosition: CutoutPosition;
  cutoutMethod: CutoutMethod;
}

export interface QuotedEntrySummary {
  id: string;
  content: string;
  recordedDate: string;
  recordedAt: string;
  locationName: string | null;
  tags: Tag[];
}

export interface Entry {
  id: string;
  userId: string;
  content: string;
  recordedDate: string; // YYYY-MM-DD
  recordedAt: string;   // ISO timestamp
  visibility: Visibility;
  locationName: string | null;
  quotedEntryId: string | null;
  quotedEntry: QuotedEntrySummary | null;
  tags: Tag[];
  media: EntryMedia[];
  createdAt: string;
  updatedAt: string;
}

export interface HeatmapTagStat {
  tagId: string; // '__untagged__' when no tags on entry
  name: string;
  colorKey: string;
  entries: number;
  images: number;
  chars: number;
  richness: number;
}

export interface HeatmapDaySummary {
  date: string; // YYYY-MM-DD
  totalEntries: number;
  totalImages: number;
  totalChars: number;
  tags: HeatmapTagStat[];
}

export interface CreateEntryMediaInput {
  originalUrl: string;
  cutoutUrl?: string | null;
  stickerUrl?: string | null;
  width: number;
  height: number;
  subjectBbox?: SubjectBbox | null;
  displayMode: MediaDisplayMode;
  cutoutPosition: CutoutPosition;
  cutoutMethod: CutoutMethod;
}

export interface CreateEntryInput {
  content: string;
  recordedDate?: string; // YYYY-MM-DD (supports backfill)
  recordedAt?: string;
  visibility?: Visibility;
  locationName?: string | null;
  quotedEntryId?: string | null;
  tagIds: string[];
  media: CreateEntryMediaInput[];
}

export interface UpdateEntryInput {
  content?: string;
  recordedDate?: string;
  recordedAt?: string;
  locationName?: string | null;
  quotedEntryId?: string | null;
  tagIds?: string[];
  media?: CreateEntryMediaInput[];
}

export interface UpdateEntryMediaInput {
  displayMode?: MediaDisplayMode;
  cutoutPosition?: CutoutPosition;
  cutoutUrl?: string | null;
  stickerUrl?: string | null;
  subjectBbox?: SubjectBbox | null;
  cutoutMethod?: CutoutMethod;
}

export interface QrLoginSession {
  ticket: string;
  status: 'pending' | 'confirmed' | 'expired';
  expiresAt: string;
  qrPayload: string;
  qrImageDataUrl?: string | null;
  wxConfigured?: boolean;
  wxEnvVersion?: string;
  errorHint?: string | null;
  token?: string;
  user?: User;
}

export const UNTAGGED_TAG_ID = '__untagged__';

/**
 * Richness formula from PRD:
 * richness = min(10, entries + images * 0.8 + chars / 120)
 */
export function computeRichness(stats: { entries: number; images: number; chars: number }): number {
  const raw = stats.entries + stats.images * 0.8 + stats.chars / 120;
  return Math.max(0.5, Math.min(10, Number(raw.toFixed(3))));
}

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getDaysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export interface CalendarSlot {
  dateKey: string;
  day: number;
  inCurrentMonth: boolean;
}

/**
 * Build Monday-first 7-column calendar cells for a given month.
 */
export function buildMonthCalendar(year: number, monthIndex0: number): CalendarSlot[] {
  const first = new Date(year, monthIndex0, 1);
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (first.getDay() + 6) % 7;
  const totalDays = getDaysInMonth(year, monthIndex0);
  const slots: CalendarSlot[] = [];

  for (let i = startOffset - 1; i >= 0; i--) {
    const dt = new Date(year, monthIndex0, -i);
    slots.push({ dateKey: formatDateKey(dt), day: dt.getDate(), inCurrentMonth: false });
  }
  for (let d = 1; d <= totalDays; d++) {
    const dt = new Date(year, monthIndex0, d);
    slots.push({ dateKey: formatDateKey(dt), day: d, inCurrentMonth: true });
  }
  while (slots.length % 7 !== 0) {
    const nextDay = slots.length - startOffset - totalDays + 1;
    const dt = new Date(year, monthIndex0 + 1, nextDay);
    slots.push({ dateKey: formatDateKey(dt), day: dt.getDate(), inCurrentMonth: false });
  }
  return slots;
}
