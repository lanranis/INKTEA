import type {
  AuthProvidersInfo,
  CreateEntryInput,
  Entry,
  EntryMedia,
  HeatmapDaySummary,
  QrLoginSession,
  SendEmailCodeResult,
  StickerVaultItem,
  Tag,
  UpdateEntryInput,
  UpdateEntryMediaInput,
  UpdateProfileInput,
  User
} from '@mydaily/shared';

const TOKEN_KEY = 'mydaily_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export const api = {
  // Auth
  demoLogin: () => request<{ token: string; user: User }>('/api/auth/demo', { method: 'POST' }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  register: (email: string, password: string, nickname: string) =>
    request<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, nickname })
    }),
  me: () => request<{ user: User }>('/api/auth/me'),
  getAuthProviders: () => request<AuthProvidersInfo>('/api/auth/providers'),
  sendEmailCode: (email: string, purpose: 'login' | 'reset' = 'login') =>
    request<SendEmailCodeResult>('/api/auth/email-code/send', {
      method: 'POST',
      body: JSON.stringify({ email, purpose })
    }),
  verifyEmailCode: (email: string, code: string) =>
    request<{ token: string; user: User; isNewUser: boolean }>('/api/auth/email-code/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    }),
  resetPassword: (email: string, code: string, newPassword: string) =>
    request<{ token: string; user: User }>('/api/auth/password/reset', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword })
    }),
  changePassword: (payload: { currentPassword?: string; newPassword: string }) =>
    request<{ user: User }>('/api/auth/password/change', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getOAuthStartUrl: (provider: 'github' | 'google') => `/api/auth/oauth/${provider}/start`,
  updateProfile: (patch: UpdateProfileInput) =>
    request<{ user: User }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }),
  listProfileStickers: () => request<{ stickers: StickerVaultItem[] }>('/api/profile/stickers'),
  createQrSession: () => request<QrLoginSession>('/api/auth/qr/create', { method: 'POST' }),
  pollQrSession: (ticket: string) => request<QrLoginSession>(`/api/auth/qr/${ticket}`),
  confirmQrDemo: (ticket: string) =>
    request<{ ok: boolean }>(`/api/auth/qr/${ticket}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ demoConfirm: true })
    }),

  // Tags
  listTags: () => request<{ tags: Tag[] }>('/api/tags'),
  createTag: (name: string, colorKey: string) =>
    request<{ tag: Tag }>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, colorKey })
    }),
  updateTag: (id: string, patch: { name?: string; colorKey?: string }) =>
    request<{ tag: Tag }>(`/api/tags/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }),
  deleteTag: (id: string) => request<{ ok: boolean }>(`/api/tags/${id}`, { method: 'DELETE' }),

  // Media
  uploadMedia: (payload: {
    originalDataUrl?: string | null;
    cutoutDataUrl?: string | null;
    stickerDataUrl?: string | null;
  }) =>
    request<{ originalUrl: string | null; cutoutUrl: string | null; stickerUrl: string | null }>(
      '/api/media/upload',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),

  // Entries
  listEntries: (params: {
    tagId?: string;
    date?: string;
    location?: string;
    from?: string;
    to?: string;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}) => {
    const qs = new URLSearchParams();
    if (params.tagId) qs.set('tagId', params.tagId);
    if (params.date) qs.set('date', params.date);
    if (params.location) qs.set('location', params.location);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.q) qs.set('q', params.q);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const qStr = qs.toString();
    return request<{ entries: Entry[] }>(`/api/entries${qStr ? `?${qStr}` : ''}`);
  },
  createEntry: (input: CreateEntryInput) =>
    request<{ entry: Entry }>('/api/entries', {
      method: 'POST',
      body: JSON.stringify(input)
    }),
  updateEntry: (id: string, input: UpdateEntryInput) =>
    request<{ entry: Entry }>(`/api/entries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input)
    }),
  deleteEntry: (id: string) => request<{ ok: boolean }>(`/api/entries/${id}`, { method: 'DELETE' }),
  updateEntryMedia: (entryId: string, mediaId: string, patch: UpdateEntryMediaInput) =>
    request<{ media: EntryMedia }>(`/api/entries/${entryId}/media/${mediaId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }),

  // Heatmap
  getHeatmap: (from: string, to: string) =>
    request<{ from: string; to: string; days: HeatmapDaySummary[] }>(
      `/api/heatmap?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    ),

  // Real-world Earth Locations
  searchLocations: (q: string) =>
    request<{
      items: Array<{ id: string; label: string; subtitle: string; lat: number; lon: number }>;
      fallback?: boolean;
    }>(`/api/locations/search?q=${encodeURIComponent(q)}`),

  reverseLocation: (lat: number, lon: number) =>
    request<{
      item: { id: string; label: string; subtitle: string; lat: number; lon: number };
    }>(`/api/locations/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`)
};
