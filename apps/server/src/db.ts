import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isValidPaletteKey, UNTAGGED_PALETTE_COLOR } from '@mydaily/design-tokens';
import {
  computeRichness,
  DEFAULT_AVATAR_PRESETS,
  formatDateKey,
  UNTAGGED_TAG_ID,
  type CreateEntryInput,
  type CreateEntryMediaInput,
  type Entry,
  type EntryMedia,
  type HeatmapDaySummary,
  type HeatmapTagStat,
  type ProfileLayoutAlign,
  type ProfileStickerPlacement,
  type QuotedEntrySummary,
  type StickerVaultItem,
  type SubjectBbox,
  type Tag,
  type UpdateEntryInput,
  type UpdateEntryMediaInput,
  type User
} from '@mydaily/shared';
import { hashPassword } from './auth.js';
import { readSeedBuffers, SEED_PHOTO_ASSETS } from './seed-assets.js';
import type { StorageAdapter } from './storage.js';

export const DEMO_EMAIL = 'demo@mydaily.app';
export const DEMO_PASSWORD = 'mydaily123';

export class MyDailyDB {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        openid TEXT UNIQUE,
        email TEXT UNIQUE,
        password_hash TEXT,
        nickname TEXT NOT NULL,
        handle TEXT,
        bio TEXT,
        status_text TEXT,
        avatar_url TEXT,
        profile_align TEXT NOT NULL DEFAULT 'left',
        profile_stickers_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color_key TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(user_id, name)
      );

      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        content TEXT NOT NULL,
        recorded_date TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'private',
        location_name TEXT,
        quoted_entry_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_entries_user_date
        ON entries(user_id, recorded_date DESC, recorded_at DESC);

      CREATE TABLE IF NOT EXISTS entry_tags (
        entry_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (entry_id, tag_id),
        FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE,
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS entry_media (
        id TEXT PRIMARY KEY,
        entry_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        original_url TEXT NOT NULL,
        cutout_url TEXT,
        sticker_url TEXT,
        width INTEGER NOT NULL DEFAULT 800,
        height INTEGER NOT NULL DEFAULT 800,
        subject_bbox_json TEXT,
        display_mode TEXT NOT NULL DEFAULT 'original',
        cutout_position TEXT NOT NULL DEFAULT 'original_position',
        cutout_method TEXT NOT NULL DEFAULT 'none',
        FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS qr_login_sessions (
        ticket TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'pending',
        user_id TEXT,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS email_codes (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        code TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT 'login',
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_email_codes_lookup
        ON email_codes(email, purpose, created_at DESC);

      CREATE TABLE IF NOT EXISTS oauth_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        provider_user_id TEXT NOT NULL,
        email TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(provider, provider_user_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    // Idempotent migration for existing SQLite databases
    const entryCols = this.db.prepare('PRAGMA table_info(entries)').all() as Array<{ name: string }>;
    const entryColNames = new Set(entryCols.map((c) => String(c.name)));
    if (!entryColNames.has('location_name')) {
      this.db.exec('ALTER TABLE entries ADD COLUMN location_name TEXT;');
    }
    if (!entryColNames.has('quoted_entry_id')) {
      this.db.exec('ALTER TABLE entries ADD COLUMN quoted_entry_id TEXT;');
    }

    const userCols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const userColNames = new Set(userCols.map((c) => String(c.name)));
    if (!userColNames.has('handle')) {
      this.db.exec('ALTER TABLE users ADD COLUMN handle TEXT;');
    }
    if (!userColNames.has('bio')) {
      this.db.exec('ALTER TABLE users ADD COLUMN bio TEXT;');
    }
    if (!userColNames.has('status_text')) {
      this.db.exec('ALTER TABLE users ADD COLUMN status_text TEXT;');
    }
    if (!userColNames.has('profile_align')) {
      this.db.exec("ALTER TABLE users ADD COLUMN profile_align TEXT NOT NULL DEFAULT 'left';");
    }
    if (!userColNames.has('profile_stickers_json')) {
      this.db.exec("ALTER TABLE users ADD COLUMN profile_stickers_json TEXT NOT NULL DEFAULT '[]';");
    }

    const demoRow = this.db
      .prepare(
        'SELECT id, handle, bio, status_text, profile_stickers_json FROM users WHERE email = ?'
      )
      .get(DEMO_EMAIL) as
      | {
          id?: string;
          handle?: string | null;
          bio?: string | null;
          status_text?: string | null;
          profile_stickers_json?: string | null;
        }
      | undefined;
    if (
      demoRow?.id &&
      !demoRow.handle &&
      !demoRow.bio &&
      !demoRow.status_text &&
      (!demoRow.profile_stickers_json || demoRow.profile_stickers_json === '[]')
    ) {
      this.seedDefaultDemoProfile(demoRow.id);
    }
  }

  close(): void {
    this.db.close();
  }

  private mapUser(row: Record<string, unknown>): User {
    let profileStickers: ProfileStickerPlacement[] = [];
    if (row.profile_stickers_json) {
      try {
        const parsed = JSON.parse(String(row.profile_stickers_json));
        if (Array.isArray(parsed)) {
          profileStickers = parsed;
        }
      } catch {
        profileStickers = [];
      }
    }
    const alignRaw = row.profile_align ? String(row.profile_align) : 'left';
    const profileAlign: ProfileLayoutAlign = alignRaw === 'center' ? 'center' : 'left';

    return {
      id: String(row.id),
      email: row.email ? String(row.email) : null,
      nickname: String(row.nickname),
      handle: row.handle ? String(row.handle) : null,
      bio: row.bio ? String(row.bio) : null,
      statusText: row.status_text ? String(row.status_text) : null,
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      profileAlign,
      profileStickers,
      hasWechatBound: Boolean(row.openid),
      hasPassword: Boolean(row.password_hash),
      createdAt: String(row.created_at)
    };
  }

  updateUserProfile(
    userId: string,
    patch: {
      nickname?: string;
      handle?: string | null;
      bio?: string | null;
      statusText?: string | null;
      avatarUrl?: string | null;
      profileAlign?: ProfileLayoutAlign;
      profileStickers?: ProfileStickerPlacement[];
    }
  ): User | null {
    const existing = this.getUserById(userId);
    if (!existing) return null;

    const nextNickname =
      patch.nickname !== undefined ? patch.nickname.trim().slice(0, 24) : existing.nickname;
    if (!nextNickname) {
      throw new Error('昵称不能为空');
    }

    const nextHandle =
      patch.handle !== undefined
        ? patch.handle
          ? patch.handle.trim().replace(/^@+/, '').slice(0, 24) || null
          : null
        : existing.handle;

    const nextBio =
      patch.bio !== undefined
        ? patch.bio
          ? patch.bio.trim().slice(0, 160) || null
          : null
        : existing.bio;

    const nextStatus =
      patch.statusText !== undefined
        ? patch.statusText
          ? patch.statusText.trim().slice(0, 36) || null
          : null
        : existing.statusText;

    const nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatarUrl;
    const nextAlign: ProfileLayoutAlign =
      patch.profileAlign !== undefined
        ? patch.profileAlign === 'center'
          ? 'center'
          : 'left'
        : existing.profileAlign;

    let nextStickers = existing.profileStickers;
    if (patch.profileStickers !== undefined) {
      nextStickers = patch.profileStickers.slice(0, 12).map((s) => ({
        mediaId: String(s.mediaId),
        xPct: Math.max(0, Math.min(92, Number(Number(s.xPct || 0).toFixed(2)))),
        yPct: Math.max(0, Math.min(88, Number(Number(s.yPct || 0).toFixed(2)))),
        rot: Math.max(-180, Math.min(180, Math.round(Number(s.rot || 0)))),
        scale:
          s.scale !== undefined
            ? Math.max(0.55, Math.min(1.75, Number(Number(s.scale).toFixed(2))))
            : 1
      }));
    }

    this.db
      .prepare(
        `UPDATE users
         SET nickname = ?, handle = ?, bio = ?, status_text = ?, avatar_url = ?, profile_align = ?, profile_stickers_json = ?
         WHERE id = ?`
      )
      .run(
        nextNickname,
        nextHandle,
        nextBio,
        nextStatus,
        nextAvatar,
        nextAlign,
        JSON.stringify(nextStickers),
        userId
      );

    return this.getUserById(userId);
  }

  listUserStickers(userId: string): StickerVaultItem[] {
    const rows = this.db
      .prepare(
        `SELECT m.id AS media_id, m.entry_id, m.sticker_url, m.cutout_url, m.original_url,
                m.width, m.height, m.subject_bbox_json,
                e.recorded_date, e.location_name, e.content AS entry_content
         FROM entry_media m
         JOIN entries e ON e.id = m.entry_id
         WHERE e.user_id = ? AND m.sticker_url IS NOT NULL
         ORDER BY e.recorded_date DESC, e.recorded_at DESC, m.sort_order ASC`
      )
      .all(userId) as Record<string, unknown>[];

    return rows.map((r) => {
      let subjectBbox: SubjectBbox | null = null;
      if (r.subject_bbox_json) {
        try {
          subjectBbox = JSON.parse(String(r.subject_bbox_json)) as SubjectBbox;
        } catch {
          subjectBbox = null;
        }
      }
      return {
        mediaId: String(r.media_id),
        entryId: String(r.entry_id),
        stickerUrl: String(r.sticker_url),
        cutoutUrl: r.cutout_url ? String(r.cutout_url) : null,
        originalUrl: String(r.original_url),
        width: Number(r.width),
        height: Number(r.height),
        subjectBbox,
        recordedDate: String(r.recorded_date),
        locationName: r.location_name ? String(r.location_name) : null,
        entryContent: String(r.entry_content ?? '')
      };
    });
  }

  private seedDefaultDemoProfile(userId: string): void {
    const allStickers = this.listUserStickers(userId);
    const distinct: StickerVaultItem[] = [];
    const seenUrls = new Set<string>();
    for (const st of allStickers) {
      if (!seenUrls.has(st.stickerUrl)) {
        seenUrls.add(st.stickerUrl);
        distinct.push(st);
      }
      if (distinct.length >= 4) break;
    }

    const slots: Array<{ xPct: number; yPct: number; rot: number; scale: number }> = [
      { xPct: 67, yPct: 16, rot: -8, scale: 1.05 },
      { xPct: 56, yPct: 54, rot: 7, scale: 1.0 },
      { xPct: 41, yPct: 46, rot: 14, scale: 0.92 },
      { xPct: 80, yPct: 48, rot: 10, scale: 1.0 }
    ];

    const placed: ProfileStickerPlacement[] = distinct.map((st, idx) => ({
      mediaId: st.mediaId,
      ...(slots[idx] ?? { xPct: 60, yPct: 40, rot: 0, scale: 1 })
    }));

    this.updateUserProfile(userId, {
      handle: 'lanran',
      statusText: '☕ 秋日手冲与胶片散步中',
      bio: '把路过的阳光、常喝的那杯粗陶拿铁和街角捡到的落叶抠成贴纸，随便贴在这页留白里。',
      profileAlign: 'left',
      profileStickers: placed
    });
  }

  createUser(input: {
    email?: string | null;
    password?: string | null;
    openid?: string | null;
    nickname: string;
    avatarUrl?: string | null;
  }): User {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = input.password ? hashPassword(input.password) : null;
    const randomPreset =
      DEFAULT_AVATAR_PRESETS[crypto.randomInt(0, DEFAULT_AVATAR_PRESETS.length)].url;
    const initialAvatarUrl = input.avatarUrl !== undefined ? input.avatarUrl : randomPreset;
    this.db
      .prepare(
        `INSERT INTO users (id, openid, email, password_hash, nickname, avatar_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.openid ?? null,
        input.email ?? null,
        passwordHash,
        input.nickname,
        initialAvatarUrl,
        now
      );

    // Seed 4 tasteful starter tags from our fresh curated palette
    const starterTags = [
      { name: '咖啡', colorKey: 'terracotta' },
      { name: '散步', colorKey: 'jade' },
      { name: '阅读', colorKey: 'indigo' },
      { name: '灵感', colorKey: 'ochre' }
    ];
    starterTags.forEach((t, idx) => {
      this.createTag(id, t.name, t.colorKey, idx);
    });

    return this.getUserById(id)!;
  }

  getUserById(id: string): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUser(row) : null;
  }

  getUserWithHashByEmail(email: string): { user: User; passwordHash: string | null } | null {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      user: this.mapUser(row),
      passwordHash: row.password_hash ? String(row.password_hash) : null
    };
  }

  getUserWithHashById(id: string): { user: User; passwordHash: string | null } | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      user: this.mapUser(row),
      passwordHash: row.password_hash ? String(row.password_hash) : null
    };
  }

  setUserPassword(userId: string, newPassword: string): User | null {
    const passwordHash = hashPassword(newPassword);
    this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(passwordHash, userId);
    return this.getUserById(userId);
  }

  // ---- Email OTP Codes (Passwordless Login & Password Reset) ----
  createEmailCode(
    email: string,
    purpose: 'login' | 'reset'
  ): { id?: string; code: string; expiresAt: string; retryAfterSeconds?: number } {
    const cleanEmail = email.trim().toLowerCase();
    const now = Date.now();
    const latest = this.db
      .prepare(
        `SELECT created_at FROM email_codes
         WHERE email = ? AND purpose = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(cleanEmail, purpose) as { created_at?: string } | undefined;

    if (latest?.created_at) {
      const elapsedSec = Math.floor((now - new Date(latest.created_at).getTime()) / 1000);
      if (elapsedSec < 60) {
        return {
          code: '',
          expiresAt: '',
          retryAfterSeconds: Math.max(1, 60 - elapsedSec)
        };
      }
    }

    const id = crypto.randomUUID();
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(now + 10 * 60 * 1000).toISOString();
    this.db
      .prepare(
        `INSERT INTO email_codes (id, email, code, purpose, attempts, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`
      )
      .run(id, cleanEmail, code, purpose, expiresAt, new Date(now).toISOString());

    return { id, code, expiresAt };
  }

  deleteEmailCode(id: string): void {
    this.db.prepare('DELETE FROM email_codes WHERE id = ?').run(id);
  }

  verifyAndConsumeEmailCode(
    email: string,
    code: string,
    purpose: 'login' | 'reset'
  ): { ok: true } | { ok: false; error: string } {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    const row = this.db
      .prepare(
        `SELECT * FROM email_codes
         WHERE email = ? AND purpose = ? AND used_at IS NULL
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(cleanEmail, purpose) as Record<string, unknown> | undefined;

    if (!row) {
      return { ok: false, error: '验证码不存在或已失效，请重新获取' };
    }
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      return { ok: false, error: '验证码已过期，请重新获取' };
    }
    const attempts = Number(row.attempts ?? 0);
    if (attempts >= 5) {
      return { ok: false, error: '尝试次数过多，请重新获取验证码' };
    }
    if (String(row.code) !== cleanCode) {
      this.db
        .prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?')
        .run(String(row.id));
      return { ok: false, error: '验证码不正确，请核对后重试' };
    }

    this.db
      .prepare('UPDATE email_codes SET used_at = ? WHERE id = ?')
      .run(new Date().toISOString(), String(row.id));
    return { ok: true };
  }

  // ---- OAuth Accounts (GitHub / Google) ----
  findOrCreateOAuthUser(input: {
    provider: 'github' | 'google';
    providerUserId: string;
    email?: string | null;
    nickname: string;
    avatarUrl?: string | null;
  }): User {
    const existingLink = this.db
      .prepare(
        'SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?'
      )
      .get(input.provider, input.providerUserId) as { user_id?: string } | undefined;

    if (existingLink?.user_id) {
      const u = this.getUserById(existingLink.user_id);
      if (u) return u;
    }

    const cleanEmail = input.email?.trim().toLowerCase() || null;
    let user: User | null = null;
    if (cleanEmail) {
      const byEmail = this.getUserWithHashByEmail(cleanEmail);
      if (byEmail) user = byEmail.user;
    }

    if (!user) {
      user = this.createUser({
        email: cleanEmail,
        password: null,
        nickname: input.nickname.trim().slice(0, 24) || 'INKTEA 用户'
      });
      if (input.avatarUrl) {
        this.updateUserProfile(user.id, { avatarUrl: input.avatarUrl });
        user = this.getUserById(user.id)!;
      }
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        user.id,
        input.provider,
        input.providerUserId,
        cleanEmail,
        new Date().toISOString()
      );

    return user;
  }

  getUserByOpenid(openid: string): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE openid = ?').get(openid) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUser(row) : null;
  }

  // ---- QR Login Sessions (Mini Program -> Web sync) ----
  createQrSession(): { ticket: string; expiresAt: string } {
    const ticket = crypto.randomBytes(16).toString('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
    this.db
      .prepare(
        `INSERT INTO qr_login_sessions (ticket, status, user_id, expires_at, created_at)
         VALUES (?, 'pending', NULL, ?, ?)`
      )
      .run(ticket, expiresAt, now.toISOString());
    return { ticket, expiresAt };
  }

  getQrSession(ticket: string): {
    ticket: string;
    status: 'pending' | 'confirmed' | 'expired';
    userId: string | null;
    expiresAt: string;
  } | null {
    const row = this.db
      .prepare('SELECT * FROM qr_login_sessions WHERE ticket = ?')
      .get(ticket) as Record<string, unknown> | undefined;
    if (!row) return null;
    const expiresAt = String(row.expires_at);
    let status = String(row.status) as 'pending' | 'confirmed' | 'expired';
    if (status === 'pending' && new Date(expiresAt).getTime() < Date.now()) {
      status = 'expired';
      this.db
        .prepare("UPDATE qr_login_sessions SET status = 'expired' WHERE ticket = ?")
        .run(ticket);
    }
    return {
      ticket: String(row.ticket),
      status,
      userId: row.user_id ? String(row.user_id) : null,
      expiresAt
    };
  }

  confirmQrSession(ticket: string, userId: string): boolean {
    const session = this.getQrSession(ticket);
    if (!session || session.status !== 'pending') return false;
    this.db
      .prepare("UPDATE qr_login_sessions SET status = 'confirmed', user_id = ? WHERE ticket = ?")
      .run(userId, ticket);
    return true;
  }

  // ---- Tags ----
  listTags(userId: string): Tag[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.user_id, t.name, t.color_key, t.sort_order,
                COUNT(et.entry_id) AS entry_count
         FROM tags t
         LEFT JOIN entry_tags et ON et.tag_id = t.id
         WHERE t.user_id = ?
         GROUP BY t.id
         ORDER BY t.sort_order ASC, t.created_at ASC`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      name: String(r.name),
      colorKey: String(r.color_key),
      sortOrder: Number(r.sort_order),
      entryCount: Number(r.entry_count ?? 0)
    }));
  }

  createTag(userId: string, name: string, colorKey: string, sortOrder?: number): Tag {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('标签名称不能为空');
    if (cleanName.length > 16) throw new Error('标签名称最多 16 个字符');
    if (!isValidPaletteKey(colorKey)) throw new Error('请选择精选色板中的颜色');

    const id = crypto.randomUUID();
    const order =
      sortOrder ??
      Number(
        (
          this.db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM tags WHERE user_id = ?')
            .get(userId) as Record<string, unknown>
        ).next_order
      );
    this.db
      .prepare(
        `INSERT INTO tags (id, user_id, name, color_key, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, userId, cleanName, colorKey, order, new Date().toISOString());

    return { id, userId, name: cleanName, colorKey, sortOrder: order, entryCount: 0 };
  }

  updateTag(
    userId: string,
    tagId: string,
    patch: { name?: string; colorKey?: string }
  ): Tag | null {
    const existing = this.db
      .prepare('SELECT * FROM tags WHERE id = ? AND user_id = ?')
      .get(tagId, userId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : String(existing.name);
    const nextColor = patch.colorKey !== undefined ? patch.colorKey : String(existing.color_key);
    if (!nextName) throw new Error('标签名称不能为空');
    if (!isValidPaletteKey(nextColor)) throw new Error('请选择精选色板中的颜色');

    this.db
      .prepare('UPDATE tags SET name = ?, color_key = ? WHERE id = ? AND user_id = ?')
      .run(nextName, nextColor, tagId, userId);

    return this.listTags(userId).find((t) => t.id === tagId) ?? null;
  }

  deleteTag(userId: string, tagId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM tags WHERE id = ? AND user_id = ?')
      .run(tagId, userId);
    return Number(res.changes) > 0;
  }

  // ---- Entries ----
  private hydrateEntries(rows: Record<string, unknown>[]): Entry[] {
    if (rows.length === 0) return [];
    const entryIds = rows.map((r) => String(r.id));
    const placeholders = entryIds.map(() => '?').join(',');

    const tagRows = this.db
      .prepare(
        `SELECT et.entry_id, t.id, t.user_id, t.name, t.color_key, t.sort_order
         FROM entry_tags et
         JOIN tags t ON t.id = et.tag_id
         WHERE et.entry_id IN (${placeholders})
         ORDER BY t.sort_order ASC`
      )
      .all(...entryIds) as Record<string, unknown>[];

    const mediaRows = this.db
      .prepare(
        `SELECT * FROM entry_media
         WHERE entry_id IN (${placeholders})
         ORDER BY sort_order ASC`
      )
      .all(...entryIds) as Record<string, unknown>[];

    const tagsByEntry = new Map<string, Tag[]>();
    for (const r of tagRows) {
      const eid = String(r.entry_id);
      const list = tagsByEntry.get(eid) ?? [];
      list.push({
        id: String(r.id),
        userId: String(r.user_id),
        name: String(r.name),
        colorKey: String(r.color_key),
        sortOrder: Number(r.sort_order)
      });
      tagsByEntry.set(eid, list);
    }

    const mediaByEntry = new Map<string, EntryMedia[]>();
    for (const r of mediaRows) {
      const eid = String(r.entry_id);
      const list = mediaByEntry.get(eid) ?? [];
      list.push({
        id: String(r.id),
        entryId: eid,
        sortOrder: Number(r.sort_order),
        originalUrl: String(r.original_url),
        cutoutUrl: r.cutout_url ? String(r.cutout_url) : null,
        stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
        width: Number(r.width),
        height: Number(r.height),
        subjectBbox: r.subject_bbox_json
          ? (JSON.parse(String(r.subject_bbox_json)) as SubjectBbox)
          : null,
        displayMode: String(r.display_mode) as EntryMedia['displayMode'],
        cutoutPosition: String(r.cutout_position) as EntryMedia['cutoutPosition'],
        cutoutMethod: String(r.cutout_method) as EntryMedia['cutoutMethod']
      });
      mediaByEntry.set(eid, list);
    }

    const quotedIds = [
      ...new Set(
        rows
          .map((r) => (r.quoted_entry_id ? String(r.quoted_entry_id) : null))
          .filter((id): id is string => Boolean(id))
      )
    ];

    const quotedMap = new Map<string, QuotedEntrySummary>();
    if (quotedIds.length > 0) {
      const qPlaceholders = quotedIds.map(() => '?').join(',');
      const qRows = this.db
        .prepare(
          `SELECT id, user_id, content, recorded_date, recorded_at, location_name
           FROM entries
           WHERE id IN (${qPlaceholders})`
        )
        .all(...quotedIds) as Record<string, unknown>[];

      const qTagRows = this.db
        .prepare(
          `SELECT et.entry_id, t.id, t.user_id, t.name, t.color_key, t.sort_order
           FROM entry_tags et
           JOIN tags t ON t.id = et.tag_id
           WHERE et.entry_id IN (${qPlaceholders})
           ORDER BY t.sort_order ASC`
        )
        .all(...quotedIds) as Record<string, unknown>[];

      const qTagsByEntry = new Map<string, Tag[]>();
      for (const tr of qTagRows) {
        const eid = String(tr.entry_id);
        const list = qTagsByEntry.get(eid) ?? [];
        list.push({
          id: String(tr.id),
          userId: String(tr.user_id),
          name: String(tr.name),
          colorKey: String(tr.color_key),
          sortOrder: Number(tr.sort_order)
        });
        qTagsByEntry.set(eid, list);
      }

      for (const qr of qRows) {
        const qid = String(qr.id);
        quotedMap.set(qid, {
          id: qid,
          content: String(qr.content),
          recordedDate: String(qr.recorded_date),
          recordedAt: String(qr.recorded_at),
          locationName: qr.location_name ? String(qr.location_name) : null,
          tags: qTagsByEntry.get(qid) ?? []
        });
      }
    }

    return rows.map((r) => {
      const id = String(r.id);
      const quotedId = r.quoted_entry_id ? String(r.quoted_entry_id) : null;
      const quotedCandidate = quotedId ? quotedMap.get(quotedId) ?? null : null;
      return {
        id,
        userId: String(r.user_id),
        content: String(r.content),
        recordedDate: String(r.recorded_date),
        recordedAt: String(r.recorded_at),
        visibility: String(r.visibility) as Entry['visibility'],
        locationName: r.location_name ? String(r.location_name) : null,
        quotedEntryId: quotedId,
        quotedEntry: quotedCandidate,
        tags: tagsByEntry.get(id) ?? [],
        media: mediaByEntry.get(id) ?? [],
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at)
      };
    });
  }

  private resolveOwnedQuoteId(
    userId: string,
    rawQuotedId?: string | null,
    selfEntryId?: string
  ): string | null {
    const clean = rawQuotedId ? rawQuotedId.trim() : '';
    if (!clean || (selfEntryId && clean === selfEntryId)) return null;
    const ownedQuote = this.db
      .prepare('SELECT id FROM entries WHERE id = ? AND user_id = ?')
      .get(clean, userId) as { id?: string } | undefined;
    return ownedQuote?.id ? String(ownedQuote.id) : null;
  }

  private replaceEntryTags(userId: string, entryId: string, tagIds: string[]): void {
    this.db.prepare('DELETE FROM entry_tags WHERE entry_id = ?').run(entryId);
    const uniqueTagIds = [...new Set(tagIds)];
    for (const tagId of uniqueTagIds) {
      const ownsTag = this.db
        .prepare('SELECT id FROM tags WHERE id = ? AND user_id = ?')
        .get(tagId, userId);
      if (ownsTag) {
        this.db
          .prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)')
          .run(entryId, tagId);
      }
    }
  }

  private replaceEntryMedia(entryId: string, mediaList: CreateEntryMediaInput[]): void {
    this.db.prepare('DELETE FROM entry_media WHERE entry_id = ?').run(entryId);
    mediaList.forEach((m, idx) => {
      this.db
        .prepare(
          `INSERT INTO entry_media
           (id, entry_id, sort_order, original_url, cutout_url, sticker_url, width, height, subject_bbox_json, display_mode, cutout_position, cutout_method)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          entryId,
          idx,
          m.originalUrl,
          m.cutoutUrl ?? null,
          m.stickerUrl ?? null,
          Math.max(1, Math.round(m.width || 800)),
          Math.max(1, Math.round(m.height || 800)),
          m.subjectBbox ? JSON.stringify(m.subjectBbox) : null,
          m.displayMode,
          m.cutoutPosition,
          m.cutoutMethod
        );
    });
  }

  createEntry(userId: string, input: CreateEntryInput): Entry {
    const content = input.content.trim();
    const mediaList = input.media ?? [];
    if (!content && mediaList.length === 0) {
      throw new Error('文字和图片不能同时为空');
    }
    if (mediaList.length > 9) {
      throw new Error('单条记录最多上传 9 张图片');
    }

    const now = new Date();
    const recordedDate = input.recordedDate || formatDateKey(now);
    const recordedAt = input.recordedAt || now.toISOString();
    const visibility = input.visibility ?? 'private';
    const cleanLocation = input.locationName ? input.locationName.trim().slice(0, 40) : '';
    const locationName = cleanLocation || null;
    const quotedEntryId = this.resolveOwnedQuoteId(userId, input.quotedEntryId);

    const entryId = crypto.randomUUID();
    const nowIso = now.toISOString();

    this.db
      .prepare(
        `INSERT INTO entries (id, user_id, content, recorded_date, recorded_at, visibility, location_name, quoted_entry_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entryId,
        userId,
        content,
        recordedDate,
        recordedAt,
        visibility,
        locationName,
        quotedEntryId,
        nowIso,
        nowIso
      );

    this.replaceEntryTags(userId, entryId, input.tagIds ?? []);
    if (mediaList.length > 0) {
      this.replaceEntryMedia(entryId, mediaList);
    }

    return this.getEntryById(userId, entryId)!;
  }

  updateEntry(userId: string, entryId: string, patch: UpdateEntryInput): Entry | null {
    const existing = this.db
      .prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?')
      .get(entryId, userId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const nextContent = patch.content !== undefined ? patch.content.trim() : String(existing.content);
    const currentMediaCount = Number(
      (
        this.db
          .prepare('SELECT COUNT(*) AS cnt FROM entry_media WHERE entry_id = ?')
          .get(entryId) as { cnt?: number }
      )?.cnt ?? 0
    );
    const nextMediaCount = patch.media !== undefined ? patch.media.length : currentMediaCount;

    if (!nextContent && nextMediaCount === 0) {
      throw new Error('文字和图片不能同时为空');
    }
    if (nextMediaCount > 9) {
      throw new Error('单条记录最多上传 9 张图片');
    }

    const nextRecordedDate = patch.recordedDate || String(existing.recorded_date);
    const nextRecordedAt = patch.recordedAt || String(existing.recorded_at);
    const nextLocation =
      patch.locationName !== undefined
        ? patch.locationName?.trim().slice(0, 40) || null
        : existing.location_name
        ? String(existing.location_name)
        : null;
    const nextQuotedId =
      patch.quotedEntryId !== undefined
        ? this.resolveOwnedQuoteId(userId, patch.quotedEntryId, entryId)
        : existing.quoted_entry_id
        ? String(existing.quoted_entry_id)
        : null;

    this.db
      .prepare(
        `UPDATE entries
         SET content = ?, recorded_date = ?, recorded_at = ?, location_name = ?, quoted_entry_id = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        nextContent,
        nextRecordedDate,
        nextRecordedAt,
        nextLocation,
        nextQuotedId,
        new Date().toISOString(),
        entryId,
        userId
      );

    if (patch.tagIds !== undefined) {
      this.replaceEntryTags(userId, entryId, patch.tagIds);
    }
    if (patch.media !== undefined) {
      this.replaceEntryMedia(entryId, patch.media);
    }

    return this.getEntryById(userId, entryId);
  }

  getEntryById(userId: string, entryId: string): Entry | null {
    const row = this.db
      .prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?')
      .get(entryId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.hydrateEntries([row])[0] ?? null;
  }

  listEntries(
    userId: string,
    filters: {
      tagId?: string;
      date?: string;
      location?: string;
      from?: string;
      to?: string;
      q?: string;
      limit?: number;
      offset?: number;
    } = {}
  ): Entry[] {
    const where: string[] = ['e.user_id = ?'];
    const params: (string | number)[] = [userId];

    if (filters.date) {
      where.push('e.recorded_date = ?');
      params.push(filters.date);
    }
    if (filters.location && filters.location.trim()) {
      where.push('e.location_name = ?');
      params.push(filters.location.trim());
    }
    if (filters.from) {
      where.push('e.recorded_date >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      where.push('e.recorded_date <= ?');
      params.push(filters.to);
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${filters.q.trim().toLowerCase()}%`;
      where.push("(LOWER(e.content) LIKE ? OR LOWER(COALESCE(e.location_name, '')) LIKE ?)");
      params.push(pattern, pattern);
    }
    if (filters.tagId) {
      if (filters.tagId === UNTAGGED_TAG_ID) {
        where.push('NOT EXISTS (SELECT 1 FROM entry_tags et WHERE et.entry_id = e.id)');
      } else {
        where.push(
          'EXISTS (SELECT 1 FROM entry_tags et WHERE et.entry_id = e.id AND et.tag_id = ?)'
        );
        params.push(filters.tagId);
      }
    }

    const limit = Math.min(200, Math.max(1, filters.limit ?? 80));
    const offset = Math.max(0, filters.offset ?? 0);
    params.push(limit, offset);

    const rows = this.db
      .prepare(
        `SELECT e.*
         FROM entries e
         WHERE ${where.join(' AND ')}
         ORDER BY e.recorded_date DESC, e.recorded_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params) as Record<string, unknown>[];

    return this.hydrateEntries(rows);
  }

  deleteEntry(userId: string, entryId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM entries WHERE id = ? AND user_id = ?')
      .run(entryId, userId);
    return Number(res.changes) > 0;
  }

  updateEntryMedia(
    userId: string,
    entryId: string,
    mediaId: string,
    patch: UpdateEntryMediaInput
  ): EntryMedia | null {
    const owns = this.db
      .prepare(
        `SELECT m.* FROM entry_media m
         JOIN entries e ON e.id = m.entry_id
         WHERE m.id = ? AND m.entry_id = ? AND e.user_id = ?`
      )
      .get(mediaId, entryId, userId) as Record<string, unknown> | undefined;
    if (!owns) return null;

    const displayMode = patch.displayMode ?? String(owns.display_mode);
    const cutoutPosition = patch.cutoutPosition ?? String(owns.cutout_position);
    const cutoutUrl = patch.cutoutUrl !== undefined ? patch.cutoutUrl : (owns.cutout_url as string | null);
    const stickerUrl = patch.stickerUrl !== undefined ? patch.stickerUrl : (owns.sticker_url as string | null);
    const subjectBboxJson =
      patch.subjectBbox !== undefined
        ? patch.subjectBbox
          ? JSON.stringify(patch.subjectBbox)
          : null
        : (owns.subject_bbox_json as string | null);
    const cutoutMethod = patch.cutoutMethod ?? String(owns.cutout_method);

    this.db
      .prepare(
        `UPDATE entry_media
         SET display_mode = ?, cutout_position = ?, cutout_url = ?, sticker_url = ?, subject_bbox_json = ?, cutout_method = ?
         WHERE id = ?`
      )
      .run(displayMode, cutoutPosition, cutoutUrl, stickerUrl, subjectBboxJson, cutoutMethod, mediaId);

    this.db
      .prepare('UPDATE entries SET updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), entryId);

    const updatedEntry = this.getEntryById(userId, entryId);
    return updatedEntry?.media.find((m) => m.id === mediaId) ?? null;
  }

  // ---- Heatmap Aggregation ----
  getHeatmapRange(userId: string, from: string, to: string): HeatmapDaySummary[] {
    const entries = this.listEntries(userId, { from, to, limit: 2000, offset: 0 });
    const dayMap = new Map<
      string,
      {
        totalEntries: number;
        totalImages: number;
        totalChars: number;
        tagAgg: Map<string, { name: string; colorKey: string; entries: number; images: number; chars: number }>;
      }
    >();

    for (const entry of entries) {
      let bucket = dayMap.get(entry.recordedDate);
      if (!bucket) {
        bucket = { totalEntries: 0, totalImages: 0, totalChars: 0, tagAgg: new Map() };
        dayMap.set(entry.recordedDate, bucket);
      }
      const imgCount = entry.media.length;
      const charCount = entry.content.length;
      bucket.totalEntries += 1;
      bucket.totalImages += imgCount;
      bucket.totalChars += charCount;

      const effectiveTags =
        entry.tags.length > 0
          ? entry.tags.map((t) => ({ id: t.id, name: t.name, colorKey: t.colorKey }))
          : [{ id: UNTAGGED_TAG_ID, name: '未分类', colorKey: UNTAGGED_PALETTE_COLOR.key }];

      for (const t of effectiveTags) {
        const cur = bucket.tagAgg.get(t.id) ?? {
          name: t.name,
          colorKey: t.colorKey,
          entries: 0,
          images: 0,
          chars: 0
        };
        cur.entries += 1;
        cur.images += imgCount;
        cur.chars += charCount;
        bucket.tagAgg.set(t.id, cur);
      }
    }

    const result: HeatmapDaySummary[] = [];
    for (const [date, b] of dayMap.entries()) {
      const tags: HeatmapTagStat[] = [...b.tagAgg.entries()].map(([tagId, s]) => ({
        tagId,
        name: s.name,
        colorKey: s.colorKey,
        entries: s.entries,
        images: s.images,
        chars: s.chars,
        richness: computeRichness(s)
      }));
      tags.sort((a, b2) => b2.richness - a.richness);
      result.push({
        date,
        totalEntries: b.totalEntries,
        totalImages: b.totalImages,
        totalChars: b.totalChars,
        tags
      });
    }
    result.sort((a, b) => a.date.localeCompare(b.date));
    return result;
  }

  // ---- Rich Showcase Demo Account Seeding ----
  async ensureDemoUser(storage: StorageAdapter): Promise<User> {
    const existing = this.getUserWithHashByEmail(DEMO_EMAIL);
    if (existing) {
      // Auto-upgrade existing demo workspace if it still references legacy .svg seed placeholders
      const legacyCount = Number(
        (
          this.db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM entry_media m
               JOIN entries e ON e.id = m.entry_id
               WHERE e.user_id = ? AND m.original_url LIKE '/uploads/seed/%.svg'`
            )
            .get(existing.user.id) as Record<string, unknown>
        ).cnt ?? 0
      );
      if (legacyCount === 0) {
        await this.ensureExtraShowcaseStickers(existing.user.id, storage);
        return this.getUserById(existing.user.id)!;
      }

      // Recreate demo entries cleanly with real editorial photography & neural cutouts
      this.db.prepare('DELETE FROM entries WHERE user_id = ?').run(existing.user.id);
      await this.seedDemoEntries(existing.user.id, storage);
      await this.ensureExtraShowcaseStickers(existing.user.id, storage);
      this.seedDefaultDemoProfile(existing.user.id);
      return this.getUserById(existing.user.id)!;
    }

    const user = this.createUser({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      nickname: 'lanran'
    });
    this.createTag(user.id, '胶片', 'celadon');
    await this.seedDemoEntries(user.id, storage);
    await this.ensureExtraShowcaseStickers(user.id, storage);
    this.seedDefaultDemoProfile(user.id);
    return this.getUserById(user.id)!;
  }

  private async ensureExtraShowcaseStickers(
    userId: string,
    storage: StorageAdapter
  ): Promise<void> {
    const already = this.db
      .prepare("SELECT id FROM entries WHERE user_id = ? AND content LIKE '%透明银色磁带随身听%' LIMIT 1")
      .get(userId) as { id?: string } | undefined;
    if (already?.id) return;

    const tags = this.listTags(userId);
    const byName = new Map(tags.map((t) => [t.name, t.id]));
    const firstTagId = tags[0]?.id;

    const extraKeys = new Set(['headphones', 'matcha', 'croissant', 'walkman']);
    const urls = new Map<
      string,
      {
        originalUrl: string;
        cutoutUrl: string;
        stickerUrl: string;
        width: number;
        height: number;
        subjectBbox: SubjectBbox;
      }
    >();

    for (const asset of SEED_PHOTO_ASSETS) {
      if (!extraKeys.has(asset.key)) continue;
      const bufs = readSeedBuffers(asset);
      const originalUrl = await storage.saveBuffer(bufs.original, bufs.originalExt, 'seed');
      const cutoutUrl = await storage.saveBuffer(bufs.cutout, bufs.cutoutExt, 'seed');
      const stickerUrl = await storage.saveBuffer(bufs.sticker, bufs.stickerExt, 'seed');
      urls.set(asset.key, {
        originalUrl,
        cutoutUrl,
        stickerUrl,
        width: asset.width,
        height: asset.height,
        subjectBbox: asset.subjectBbox
      });
    }

    const today = new Date();
    const mkTime = (daysBack: number, hour: number, min: number) => {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysBack, hour, min);
      return { date: formatDateKey(dt), iso: dt.toISOString() };
    };

    const extras: Array<{
      key: 'headphones' | 'matcha' | 'croissant' | 'walkman';
      daysBack: number;
      hour: number;
      location: string;
      tagNames: string[];
      content: string;
    }> = [
      {
        key: 'headphones',
        daysBack: 1,
        hour: 11,
        location: '书桌',
        tagNames: ['灵感', '散步'],
        content: '清晨窗光斜进来，把银色复古头戴耳机放在白灰桌面上顺手拍了一张，抠成白边贴纸很好看。'
      },
      {
        key: 'matcha',
        daysBack: 2,
        hour: 14,
        location: '街角咖啡馆',
        tagNames: ['咖啡', '灵感'],
        content: '冰宇治抹茶拿铁的绿白分层太治愈了，趁冰块还没化透赶紧留个贴纸标本。'
      },
      {
        key: 'croissant',
        daysBack: 3,
        hour: 9,
        location: '社区烘焙店',
        tagNames: ['咖啡'],
        content: '刚出炉的黄油可颂配粗陶小盘，酥皮掉在盘子边上的样子很有周末早晨的气息。'
      },
      {
        key: 'walkman',
        daysBack: 4,
        hour: 19,
        location: '家中书桌',
        tagNames: ['胶片', '灵感'],
        content: '翻出这台透明银色磁带随身听，机械按键的阻尼感让人忍不住多看两眼。'
      }
    ];

    for (const item of extras) {
      const media = urls.get(item.key);
      if (!media) continue;
      const ts = mkTime(item.daysBack, item.hour, 25);
      const tagIds = item.tagNames
        .map((n) => byName.get(n))
        .filter((x): x is string => Boolean(x));
      this.createEntry(userId, {
        content: item.content,
        recordedDate: ts.date,
        recordedAt: ts.iso,
        locationName: item.location,
        tagIds: tagIds.length ? tagIds : firstTagId ? [firstTagId] : [],
        media: [
          {
            ...media,
            displayMode: 'cutout',
            cutoutPosition: 'original_position',
            cutoutMethod: 'auto_subject'
          }
        ]
      });
    }
  }

  private async seedDemoEntries(userId: string, storage: StorageAdapter): Promise<void> {
    const tags = this.listTags(userId);
    const byName = new Map(tags.map((t) => [t.name, t.id]));

    const assetUrls = new Map<
      string,
      {
        originalUrl: string;
        cutoutUrl: string;
        stickerUrl: string;
        width: number;
        height: number;
        subjectBbox: SubjectBbox;
      }
    >();

    for (const asset of SEED_PHOTO_ASSETS) {
      const bufs = readSeedBuffers(asset);
      const originalUrl = await storage.saveBuffer(bufs.original, bufs.originalExt, 'seed');
      const cutoutUrl = await storage.saveBuffer(bufs.cutout, bufs.cutoutExt, 'seed');
      const stickerUrl = await storage.saveBuffer(bufs.sticker, bufs.stickerExt, 'seed');
      assetUrls.set(asset.key, {
        originalUrl,
        cutoutUrl,
        stickerUrl,
        width: asset.width,
        height: asset.height,
        subjectBbox: asset.subjectBbox
      });
    }

    const today = new Date();
    const dayAgo = (offset: number, hour = 15, min = 30) => {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset, hour, min);
      return { date: formatDateKey(dt), iso: dt.toISOString() };
    };

    const cam = assetUrls.get('camera')!;
    const cup = assetUrls.get('cup')!;
    const leaf = assetUrls.get('leaf')!;
    const book = assetUrls.get('book')!;

    // Rich Hero Post Today (3 interactive real photos: original camera + white-bordered cup cutout + white-bordered ginkgo leaf cutout!)
    const t0 = dayAgo(0, 15, 42);
    this.createEntry(userId, {
      content:
        '午后阳光刚好斜过木桌。顺手把粗陶手冲杯和窗边捡到的银杏叶抠成了白边贴纸，点一下任意贴纸就能原地切回原图。',
      recordedDate: t0.date,
      recordedAt: t0.iso,
      tagIds: [byName.get('咖啡')!, byName.get('灵感')!].filter(Boolean),
      media: [
        {
          ...cam,
          displayMode: 'original',
          cutoutPosition: 'original_position',
          cutoutMethod: 'auto_subject'
        },
        {
          ...cup,
          displayMode: 'cutout',
          cutoutPosition: 'original_position',
          cutoutMethod: 'auto_subject'
        },
        {
          ...leaf,
          displayMode: 'cutout',
          cutoutPosition: 'original_position',
          cutoutMethod: 'user_prompt'
        }
      ]
    });

    const t0b = dayAgo(0, 10, 18);
    this.createEntry(userId, {
      content: '晨间顺路散步十分钟。',
      recordedDate: t0b.date,
      recordedAt: t0b.iso,
      tagIds: [byName.get('散步')!].filter(Boolean),
      media: []
    });

    const t1 = dayAgo(1, 21, 10);
    this.createEntry(userId, {
      content: '晚风微凉，路过街角独立书店翻完半本设计随笔，把摊开的书页和红丝带书签留在了今晚的记录里。',
      recordedDate: t1.date,
      recordedAt: t1.iso,
      tagIds: [byName.get('阅读')!, byName.get('散步')!].filter(Boolean),
      media: [
        {
          ...book,
          displayMode: 'cutout',
          cutoutPosition: 'original_position',
          cutoutMethod: 'auto_subject'
        }
      ]
    });

    const samples: Array<{
      offset: number;
      tags: string[];
      content: string;
      withMedia?: 'cup' | 'leaf' | 'camera' | 'book';
    }> = [
      { offset: 2, tags: ['咖啡', '胶片'], content: '换了一卷新的胶片，在窗边试拍两张午后光影，豆子带一点柑橘尾韵。', withMedia: 'camera' },
      { offset: 4, tags: ['阅读'], content: '把《阴翳礼赞》重读了一遍，对纸张纹理和微光层次有了新灵感。' },
      { offset: 5, tags: ['散步', '灵感', '咖啡'], content: '沿河堤走了四公里，风很清澈，顺路买了一杯燕麦拿铁，记下三个界面动效点子。', withMedia: 'cup' },
      { offset: 6, tags: ['灵感'], content: '想到热力图可以根据内容丰富度柔和分配面积，让宣纸泼墨有轻重呼吸感。' },
      { offset: 8, tags: ['散步', '阅读'], content: '傍晚在公园长椅上看书到天色微蓝。' },
      { offset: 9, tags: ['咖啡'], content: '手冲水温 91 度，闷蒸三十秒。', withMedia: 'cup' },
      { offset: 11, tags: ['胶片', '散步', '灵感'], content: '巷口老墙上的爬山虎开始泛黄，留住一片完整的叶脉轮廓。', withMedia: 'leaf' },
      { offset: 12, tags: ['阅读', '灵感'], content: '整理了本月摘录的二十张字体排印参考，越克制反而越耐看。', withMedia: 'book' },
      { offset: 14, tags: ['咖啡', '散步'], content: '周末去菜场旁的社区咖啡馆发呆，听见隔壁桌聊起老电影。' },
      { offset: 16, tags: ['灵感'], content: '去掉灰底框之后，白边贴纸在纯白画布上终于有了真正悬浮的质感。' },
      { offset: 18, tags: ['咖啡', '阅读', '散步', '灵感'], content: '充实的一天：上午手冲配杂志，下午绕湖走了一大圈，晚上把这周零散的灵感全部串成脉络。', withMedia: 'leaf' },
      { offset: 19, tags: ['胶片'], content: '冲洗店发来扫描底片，颗粒感刚刚好。' },
      { offset: 21, tags: ['散步'], content: '雨停后的青石板路反着路灯微光。' },
      { offset: 23, tags: ['阅读', '咖啡'], content: '雨天最适合窝在窗边喝热拿铁读短篇小说。', withMedia: 'book' },
      { offset: 25, tags: ['灵感', '胶片'], content: '用自然光拍静物，不需要任何多余道具。', withMedia: 'camera' },
      { offset: 29, tags: ['咖啡', '灵感'], content: '月尾复盘，看到热力图染满整张宣纸的感觉真治愈。' },
      { offset: 34, tags: ['散步', '阅读'], content: '去植物园认了几种蕨类，回来翻图鉴查名字。' },
      { offset: 39, tags: ['咖啡', '胶片', '散步'], content: '秋分前后阳光开始变低，街角咖啡馆门口投下很长的影子。', withMedia: 'cup' },
      { offset: 45, tags: ['灵感', '阅读'], content: '读完一本关于东方传统矿植物颜料的图录：朱磦、石绿、花青、藤黄。' },
      { offset: 52, tags: ['散步'], content: '夜跑五公里，晚风很舒服。' },
      { offset: 61, tags: ['咖啡', '灵感', '阅读'], content: '安静的周日下午，重新整理了书架与相册。' },
      { offset: 72, tags: ['胶片', '散步'], content: '山顶看了一场很慢的日落。' }
    ];

    for (const s of samples) {
      const ts = dayAgo(s.offset, 14 + (s.offset % 7), 15);
      const med = s.withMedia ? assetUrls.get(s.withMedia) : null;
      this.createEntry(userId, {
        content: s.content,
        recordedDate: ts.date,
        recordedAt: ts.iso,
        tagIds: s.tags.map((name) => byName.get(name)!).filter(Boolean),
        media: med
          ? [
              {
                ...med,
                displayMode: s.offset % 2 === 0 ? 'cutout' : 'original',
                cutoutPosition: 'original_position',
                cutoutMethod: 'auto_subject'
              }
            ]
          : []
      });
    }
  }
}
