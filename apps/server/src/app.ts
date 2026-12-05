import crypto from 'node:crypto';
import cors from 'cors';
import express, { type Request, type Response, type NextFunction } from 'express';
import { CURATED_PALETTE, UNTAGGED_PALETTE_COLOR } from '@mydaily/design-tokens';
import {
  isValidDefaultAvatarUrl,
  type CreateEntryInput,
  type UpdateEntryInput,
  type UpdateEntryMediaInput,
  type UpdateProfileInput
} from '@mydaily/shared';
import { signToken, verifyPassword, verifyToken } from './auth.js';
import type { MyDailyDB } from './db.js';
import { resolveEmailConfig, sendOtpEmail, type SendOtpEmailResult } from './mailer.js';
import type { LocalDiskStorage, StorageAdapter } from './storage.js';
import {
  exchangeWechatCode,
  generateMiniProgramQrCode,
  isWechatMiniProgramConfigured
} from './wechat-mp.js';

interface AuthedRequest extends Request {
  userId?: string;
}

export function createApp(deps: {
  db: MyDailyDB;
  storage: StorageAdapter;
  uploadsDir?: string;
  sendEmail?: (input: {
    to: string;
    code: string;
    purpose: 'login' | 'reset';
  }) => Promise<SendOtpEmailResult>;
}) {
  const { db, storage } = deps;
  const dispatchOtpEmail = deps.sendEmail ?? sendOtpEmail;
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '25mb' }));

  if (deps.uploadsDir) {
    app.use('/uploads', express.static(deps.uploadsDir));
  } else if ('rootDir' in storage) {
    app.use('/uploads', express.static((storage as LocalDiskStorage).rootDir));
  }

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      res.status(401).json({ error: '请先登录' });
      return;
    }
    const userId = verifyToken(token);
    if (!userId) {
      res.status(401).json({ error: '登录态已过期，请重新登录' });
      return;
    }
    req.userId = userId;
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'mydaily-server', timestamp: new Date().toISOString() });
  });

  app.get('/api/palette', (_req, res) => {
    res.json({
      palette: CURATED_PALETTE,
      untagged: UNTAGGED_PALETTE_COLOR
    });
  });

  // ---- Auth ----
  app.post('/api/auth/register', (req, res) => {
    try {
      const { email, password, nickname } = req.body as {
        email?: string;
        password?: string;
        nickname?: string;
      };
      const cleanEmail = email?.trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: '请输入有效的邮箱地址' });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({ error: '密码长度至少为 6 位' });
        return;
      }
      if (db.getUserWithHashByEmail(cleanEmail)) {
        res.status(409).json({ error: '该邮箱已注册' });
        return;
      }
      const user = db.createUser({
        email: cleanEmail,
        password,
        nickname: nickname?.trim() || cleanEmail.split('@')[0]
      });
      res.status(201).json({ token: signToken(user.id), user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '注册失败' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = email?.trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: '请输入邮箱和密码' });
      return;
    }
    const found = db.getUserWithHashByEmail(cleanEmail);
    if (!found) {
      res.status(401).json({ error: '邮箱或密码不正确' });
      return;
    }
    if (!found.passwordHash) {
      res.status(401).json({ error: '该邮箱尚未设置密码，请使用邮箱验证码登录或点击「忘记密码」设置密码' });
      return;
    }
    if (!verifyPassword(password, found.passwordHash)) {
      res.status(401).json({ error: '邮箱或密码不正确' });
      return;
    }
    res.json({ token: signToken(found.user.id), user: found.user });
  });

  // One-click demo experience account (populated with visual showcase entries)
  app.post('/api/auth/demo', async (_req, res) => {
    try {
      const user = await db.ensureDemoUser(storage);
      res.json({ token: signToken(user.id), user });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '体验账号初始化失败' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = db.getUserById(req.userId!);
    if (!user) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    res.json({ user });
  });

  // ---- Auth Providers Capability Discovery ----
  app.get('/api/auth/providers', (_req, res) => {
    const emailConfig = resolveEmailConfig();
    res.json({
      emailDelivery: emailConfig.mode,
      emailProviderLabel: emailConfig.label,
      github: Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()),
      google: Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()),
      wechat: Boolean(process.env.WECHAT_APP_ID?.trim() && process.env.WECHAT_APP_SECRET?.trim())
    });
  });

  // ---- Email 6-Digit OTP (Passwordless Login & Password Reset) ----
  app.post('/api/auth/email-code/send', async (req, res) => {
    const { email, purpose } = req.body as { email?: string; purpose?: string };
    const cleanEmail = email?.trim().toLowerCase();
    const cleanPurpose: 'login' | 'reset' = purpose === 'reset' ? 'reset' : 'login';

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: '请输入有效的邮箱地址' });
      return;
    }

    if (cleanPurpose === 'reset' && !db.getUserWithHashByEmail(cleanEmail)) {
      res.status(404).json({ error: '该邮箱尚未注册，可直接用验证码登录自动创建账号' });
      return;
    }

    const issued = db.createEmailCode(cleanEmail, cleanPurpose);
    if (issued.retryAfterSeconds) {
      res.status(429).json({
        error: `发送过于频繁，请 ${issued.retryAfterSeconds} 秒后再试`,
        retryAfterSeconds: issued.retryAfterSeconds
      });
      return;
    }

    try {
      const delivered = await dispatchOtpEmail({
        to: cleanEmail,
        code: issued.code,
        purpose: cleanPurpose
      });
      res.json({
        ok: true,
        delivery: delivered.delivery,
        providerLabel: delivered.providerLabel,
        cooldownSeconds: 60
      });
    } catch (err) {
      // Roll back the newly issued OTP so failed delivery does not lock the user in a 60s cooldown
      if (issued.id) {
        db.deleteEmailCode(issued.id);
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : '邮件发送失败，请检查发信配置后重试'
      });
    }
  });

  app.post('/api/auth/email-code/verify', (req, res) => {
    const { email, code } = req.body as { email?: string; code?: string };
    const cleanEmail = email?.trim().toLowerCase();
    const cleanCode = code?.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: '请输入有效的邮箱地址' });
      return;
    }
    if (!cleanCode || !/^\d{6}$/.test(cleanCode)) {
      res.status(400).json({ error: '请输入 6 位数字验证码' });
      return;
    }

    const check = db.verifyAndConsumeEmailCode(cleanEmail, cleanCode, 'login');
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const existing = db.getUserWithHashByEmail(cleanEmail);
    if (existing) {
      res.json({ token: signToken(existing.user.id), user: existing.user, isNewUser: false });
      return;
    }

    const created = db.createUser({
      email: cleanEmail,
      password: null,
      nickname: cleanEmail.split('@')[0].slice(0, 20) || 'INKTEA 用户'
    });
    res.status(201).json({ token: signToken(created.id), user: created, isNewUser: true });
  });

  // ---- Password Reset (via OTP) & Password Change (authenticated) ----
  app.post('/api/auth/password/reset', (req, res) => {
    const { email, code, newPassword } = req.body as {
      email?: string;
      code?: string;
      newPassword?: string;
    };
    const cleanEmail = email?.trim().toLowerCase();
    const cleanCode = code?.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: '请输入有效的邮箱地址' });
      return;
    }
    if (!cleanCode || !/^\d{6}$/.test(cleanCode)) {
      res.status(400).json({ error: '请输入 6 位数字验证码' });
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: '新密码长度至少为 6 位' });
      return;
    }

    const found = db.getUserWithHashByEmail(cleanEmail);
    if (!found) {
      res.status(404).json({ error: '该邮箱尚未注册' });
      return;
    }

    const check = db.verifyAndConsumeEmailCode(cleanEmail, cleanCode, 'reset');
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const updated = db.setUserPassword(found.user.id, newPassword);
    res.json({ token: signToken(found.user.id), user: updated ?? found.user });
  });

  app.post('/api/auth/password/change', requireAuth, (req: AuthedRequest, res) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: '新密码长度至少为 6 位' });
      return;
    }

    const found = db.getUserWithHashById(req.userId!);
    if (!found) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }

    if (found.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, found.passwordHash)) {
        res.status(400).json({ error: '当前密码不正确' });
        return;
      }
    }

    const updated = db.setUserPassword(found.user.id, newPassword);
    res.json({ user: updated ?? found.user });
  });

  // ---- OAuth 2.0 Third-Party Login (GitHub & Google) ----
  const oauthStates = new Map<string, { provider: 'github' | 'google'; createdAt: number }>();

  app.get('/api/auth/oauth/:provider/start', (req, res) => {
    const provider = req.params.provider;
    if (provider !== 'github' && provider !== 'google') {
      res.status(400).json({ error: '不支持的第三方登录方式' });
      return;
    }

    const backendOrigin =
      process.env.BACKEND_PUBLIC_URL?.trim() || `${req.protocol}://${req.get('host')}`;
    const callbackUrl = `${backendOrigin}/api/auth/oauth/${provider}/callback`;
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, { provider, createdAt: Date.now() });

    // Prune stale states older than 10 minutes
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of oauthStates.entries()) {
      if (v.createdAt < cutoff) oauthStates.delete(k);
    }

    if (provider === 'github') {
      const clientId = process.env.GITHUB_CLIENT_ID?.trim();
      const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
      if (!clientId || !clientSecret) {
        res.status(501).json({
          error: '尚未配置 GitHub OAuth（需配置环境变量 GITHUB_CLIENT_ID 与 GITHUB_CLIENT_SECRET）'
        });
        return;
      }
      const authUrl = new URL('https://github.com/login/oauth/authorize');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('redirect_uri', callbackUrl);
      authUrl.searchParams.set('scope', 'read:user user:email');
      authUrl.searchParams.set('state', state);
      res.redirect(authUrl.toString());
      return;
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(501).json({
        error: '尚未配置 Google OAuth（需配置环境变量 GOOGLE_CLIENT_ID 与 GOOGLE_CLIENT_SECRET）'
      });
      return;
    }
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', callbackUrl);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    res.redirect(authUrl.toString());
  });

  app.get('/api/auth/oauth/:provider/callback', async (req, res) => {
    const provider = req.params.provider;
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const frontendUrl = process.env.FRONTEND_URL?.trim() || 'http://localhost:5173';

    if (provider !== 'github' && provider !== 'google') {
      res.redirect(`${frontendUrl}/?auth_error=${encodeURIComponent('不支持的登录方式')}`);
      return;
    }
    const savedState = oauthStates.get(state);
    oauthStates.delete(state);
    if (!savedState || savedState.provider !== provider || !code) {
      res.redirect(`${frontendUrl}/?auth_error=${encodeURIComponent('授权状态已失效，请重试')}`);
      return;
    }

    const backendOrigin =
      process.env.BACKEND_PUBLIC_URL?.trim() || `${req.protocol}://${req.get('host')}`;
    const callbackUrl = `${backendOrigin}/api/auth/oauth/${provider}/callback`;

    try {
      if (provider === 'github') {
        const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: process.env.GITHUB_CLIENT_ID?.trim(),
            client_secret: process.env.GITHUB_CLIENT_SECRET?.trim(),
            code,
            redirect_uri: callbackUrl
          })
        });
        const tokenData = (await tokenRes.json()) as { access_token?: string };
        if (!tokenData.access_token) throw new Error('GitHub 授权换取令牌失败');

        const profileRes = await fetch('https://api.github.com/user', {
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            Accept: 'application/json',
            'User-Agent': 'INKTEA'
          }
        });
        const profile = (await profileRes.json()) as {
          id?: number;
          login?: string;
          name?: string;
          email?: string | null;
          avatar_url?: string | null;
        };
        if (!profile.id) throw new Error('未能读取 GitHub 用户资料');

        const user = db.findOrCreateOAuthUser({
          provider: 'github',
          providerUserId: String(profile.id),
          email: profile.email ?? null,
          nickname: profile.name || profile.login || 'GitHub 用户',
          avatarUrl: profile.avatar_url ?? null
        });
        const jwt = signToken(user.id);
        res.redirect(`${frontendUrl}/?auth_token=${encodeURIComponent(jwt)}`);
        return;
      }

      // Google OAuth callback
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env.GOOGLE_CLIENT_ID?.trim() || '',
          client_secret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
          code,
          grant_type: 'authorization_code',
          redirect_uri: callbackUrl
        })
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) throw new Error('Google 授权换取令牌失败');

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = (await profileRes.json()) as {
        id?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!profile.id) throw new Error('未能读取 Google 用户资料');

      const user = db.findOrCreateOAuthUser({
        provider: 'google',
        providerUserId: profile.id,
        email: profile.email ?? null,
        nickname: profile.name || profile.email?.split('@')[0] || 'Google 用户',
        avatarUrl: profile.picture ?? null
      });
      const jwt = signToken(user.id);
      res.redirect(`${frontendUrl}/?auth_token=${encodeURIComponent(jwt)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '第三方登录失败';
      res.redirect(`${frontendUrl}/?auth_error=${encodeURIComponent(msg)}`);
    }
  });

  // ---- Personal Profile & Sticker Canvas ----
  app.patch('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body as UpdateProfileInput;
      let avatarUrl: string | null | undefined = undefined;
      if (body.avatarDataUrl === null) {
        avatarUrl = null;
      } else if (typeof body.avatarDataUrl === 'string' && body.avatarDataUrl.startsWith('data:image/')) {
        avatarUrl = await storage.saveDataUrl(body.avatarDataUrl, 'avatars');
      } else if (isValidDefaultAvatarUrl(body.avatarPresetUrl)) {
        avatarUrl = body.avatarPresetUrl;
      }

      const updated = db.updateUserProfile(req.userId!, {
        nickname: body.nickname,
        handle: body.handle,
        bio: body.bio,
        statusText: body.statusText,
        avatarUrl,
        profileAlign: body.profileAlign,
        profileStickers: body.profileStickers
      });
      if (!updated) {
        res.status(404).json({ error: '用户不存在' });
        return;
      }
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '更新个人资料失败' });
    }
  });

  app.get('/api/profile/stickers', requireAuth, (req: AuthedRequest, res) => {
    res.json({ stickers: db.listUserStickers(req.userId!) });
  });

  // Phase 2 Mini Program wx.login endpoint (exchanges code when WX_APPID/WX_SECRET are set; mockable in local dev)
  app.post('/api/auth/wechat-login', async (req, res) => {
    try {
      const { code, nickname } = req.body as { code?: string; nickname?: string };
      if (!code) {
        res.status(400).json({ error: '缺少微信登录凭证 code' });
        return;
      }
      const { openid } = await exchangeWechatCode(code);
      let user = db.getUserByOpenid(openid);
      if (!user) {
        user = db.createUser({ openid, nickname: nickname?.trim() || '微信记录者' });
      }
      res.json({ token: signToken(user.id), user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '微信登录失败' });
    }
  });

  // Web <-> Mini Program QR authorization login (works for individual Mini Program developers without Open Platform!)
  app.post('/api/auth/qr/create', async (_req, res) => {
    const { ticket, expiresAt } = db.createQrSession();
    const wxConfigured = isWechatMiniProgramConfigured();
    let qrImageDataUrl: string | null = null;
    let wxEnvVersion: string | undefined;
    let errorHint: string | null = null;

    if (wxConfigured) {
      try {
        const generated = await generateMiniProgramQrCode(ticket);
        qrImageDataUrl = generated.dataUrl;
        wxEnvVersion = generated.envVersion;
      } catch (err) {
        errorHint = err instanceof Error ? err.message : '生成小程序码失败';
      }
    }

    res.json({
      ticket,
      status: 'pending',
      expiresAt,
      qrPayload: `inktea://qr-login?ticket=${ticket}`,
      qrImageDataUrl,
      wxConfigured,
      wxEnvVersion,
      errorHint
    });
  });

  app.get('/api/auth/qr/:ticket', (req, res) => {
    const session = db.getQrSession(String(req.params.ticket));
    if (!session) {
      res.status(404).json({ error: '二维码不存在或已失效' });
      return;
    }
    if (session.status === 'confirmed' && session.userId) {
      const user = db.getUserById(session.userId);
      if (user) {
        res.json({
          ticket: session.ticket,
          status: 'confirmed',
          expiresAt: session.expiresAt,
          qrPayload: `inktea://qr-login?ticket=${session.ticket}`,
          wxConfigured: isWechatMiniProgramConfigured(),
          token: signToken(user.id),
          user
        });
        return;
      }
    }
    res.json({
      ticket: session.ticket,
      status: session.status,
      expiresAt: session.expiresAt,
      qrPayload: `inktea://qr-login?ticket=${session.ticket}`,
      wxConfigured: isWechatMiniProgramConfigured()
    });
  });

  // Called by Mini Program: supports either Authorization Bearer token OR direct 1-step { code, nickname? } from wx.login()
  app.post('/api/auth/qr/:ticket/confirm', async (req: AuthedRequest, res) => {
    try {
      const ticket = String(req.params.ticket);
      let userId: string | null = null;

      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        userId = verifyToken(authHeader.slice(7).trim());
      }

      const bodyCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (!userId && bodyCode) {
        const { openid } = await exchangeWechatCode(bodyCode);
        let user = db.getUserByOpenid(openid);
        if (!user) {
          const nickname =
            typeof req.body?.nickname === 'string' && req.body.nickname.trim()
              ? req.body.nickname.trim()
              : '微信记录者';
          user = db.createUser({ openid, nickname });
        }
        userId = user.id;
      }

      if (!userId && req.body?.demoConfirm === true && process.env.NODE_ENV !== 'production') {
        const demo = await db.ensureDemoUser(storage);
        userId = demo.id;
      }
      if (!userId) {
        res.status(401).json({ error: '需要已登录的小程序端确认授权' });
        return;
      }

      const ok = db.confirmQrSession(ticket, userId);
      if (!ok) {
        res.status(400).json({ error: '二维码已过期或已被使用' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '小程序扫码确认失败' });
    }
  });

  // ---- Tags ----
  app.get('/api/tags', requireAuth, (req: AuthedRequest, res) => {
    res.json({ tags: db.listTags(req.userId!) });
  });

  app.post('/api/tags', requireAuth, (req: AuthedRequest, res) => {
    try {
      const { name, colorKey } = req.body as { name?: string; colorKey?: string };
      const tag = db.createTag(req.userId!, name ?? '', colorKey ?? 'terracotta');
      res.status(201).json({ tag });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建标签失败';
      res.status(msg.includes('UNIQUE') ? 409 : 400).json({
        error: msg.includes('UNIQUE') ? '已存在同名标签' : msg
      });
    }
  });

  app.patch('/api/tags/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      const tag = db.updateTag(req.userId!, String(req.params.id), req.body as { name?: string; colorKey?: string });
      if (!tag) {
        res.status(404).json({ error: '标签不存在' });
        return;
      }
      res.json({ tag });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '更新标签失败' });
    }
  });

  app.delete('/api/tags/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteTag(req.userId!, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: '标签不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Media Upload ----
  app.post('/api/media/upload', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { originalDataUrl, cutoutDataUrl, stickerDataUrl } = req.body as {
        originalDataUrl?: string | null;
        cutoutDataUrl?: string | null;
        stickerDataUrl?: string | null;
      };
      if (!originalDataUrl && !cutoutDataUrl && !stickerDataUrl) {
        res.status(400).json({ error: '缺少图片数据' });
        return;
      }
      const originalUrl = originalDataUrl
        ? await storage.saveDataUrl(originalDataUrl, 'originals')
        : null;
      const cutoutUrl = cutoutDataUrl ? await storage.saveDataUrl(cutoutDataUrl, 'cutouts') : null;
      const stickerUrl = stickerDataUrl ? await storage.saveDataUrl(stickerDataUrl, 'stickers') : null;
      res.status(201).json({ originalUrl, cutoutUrl, stickerUrl });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '图片上传失败' });
    }
  });

  // ---- Entries ----
  app.get('/api/entries', requireAuth, (req: AuthedRequest, res) => {
    const entries = db.listEntries(req.userId!, {
      tagId: req.query.tagId ? String(req.query.tagId) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      location: req.query.location ? String(req.query.location) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      offset: req.query.offset ? Number(req.query.offset) : undefined
    });
    res.json({ entries });
  });

  app.post('/api/entries', requireAuth, (req: AuthedRequest, res) => {
    try {
      const entry = db.createEntry(req.userId!, req.body as CreateEntryInput);
      res.status(201).json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '发布记录失败' });
    }
  });

  app.patch('/api/entries/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      const entry = db.updateEntry(req.userId!, String(req.params.id), req.body as UpdateEntryInput);
      if (!entry) {
        res.status(404).json({ error: '记录不存在' });
        return;
      }
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '更新记录失败' });
    }
  });

  app.delete('/api/entries/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteEntry(req.userId!, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: '记录不存在' });
      return;
    }
    res.json({ ok: true });
  });

  app.patch('/api/entries/:entryId/media/:mediaId', requireAuth, (req: AuthedRequest, res) => {
    const media = db.updateEntryMedia(
      req.userId!,
      String(req.params.entryId),
      String(req.params.mediaId),
      req.body as UpdateEntryMediaInput
    );
    if (!media) {
      res.status(404).json({ error: '图片记录不存在' });
      return;
    }
    res.json({ media });
  });

  // ---- Heatmap Aggregation ----
  app.get('/api/heatmap', requireAuth, (req: AuthedRequest, res) => {
    const from = String(req.query.from || '2000-01-01');
    const to = String(req.query.to || '2099-12-31');
    const days = db.getHeatmapRange(req.userId!, from, to);
    res.json({ from, to, days });
  });

  // ---- Real-World Earth Location Search & Reverse Geocoding (OpenStreetMap Nominatim) ----
  interface LocationSuggestion {
    id: string;
    label: string;
    subtitle: string;
    lat: number;
    lon: number;
  }

  const locationSearchCache = new Map<string, { ts: number; items: LocationSuggestion[] }>();
  const LOCATION_CACHE_TTL_MS = 5 * 60 * 1000;

  const FALLBACK_EARTH_PLACES: LocationSuggestion[] = [
    { id: 'fb-sh-anfu', label: '上海 · 安福路', subtitle: '中国 · 上海市 · 徐汇区', lat: 31.2146, lon: 121.4418 },
    { id: 'fb-sh-bund', label: '上海 · 外滩', subtitle: '中国 · 上海市 · 黄浦区', lat: 31.2400, lon: 121.4903 },
    { id: 'fb-bj-sanlitun', label: '北京 · 三里屯', subtitle: '中国 · 北京市 · 朝阳区', lat: 39.9369, lon: 116.4543 },
    { id: 'fb-hz-xihu', label: '杭州 · 西湖', subtitle: '中国 · 浙江省 · 杭州市', lat: 30.2431, lon: 120.1502 },
    { id: 'fb-cd-taikooli', label: '成都 · 太古里', subtitle: '中国 · 四川省 · 成都市 · 锦江区', lat: 30.6531, lon: 104.0827 },
    { id: 'fb-sz-bay', label: '深圳 · 深圳湾公园', subtitle: '中国 · 广东省 · 深圳市 · 南山区', lat: 22.5228, lon: 113.9517 },
    { id: 'fb-gz-dongshankou', label: '广州 · 东山口', subtitle: '中国 · 广东省 · 广州市 · 越秀区', lat: 23.1243, lon: 113.2952 },
    { id: 'fb-nj-xuanwu', label: '南京 · 玄武湖', subtitle: '中国 · 江苏省 · 南京市', lat: 32.0736, lon: 118.7966 },
    { id: 'fb-jp-tokyo', label: '东京 · 涩谷', subtitle: '日本 · 东京都 · 涩谷区', lat: 35.6595, lon: 139.7004 },
    { id: 'fb-jp-kyoto', label: '京都 · 鸭川', subtitle: '日本 · 京都府 · 京都市', lat: 35.0116, lon: 135.7715 },
    { id: 'fb-uk-london', label: '伦敦 · 苏豪区', subtitle: '英国 · 大伦敦', lat: 51.5136, lon: -0.1365 },
    { id: 'fb-us-nyc', label: '纽约 · 中央公园', subtitle: '美国 · 纽约州 · 纽约市', lat: 40.7829, lon: -73.9654 },
    { id: 'fb-fr-paris', label: '巴黎 · 塞纳河畔', subtitle: '法国 · 法兰西岛 · 巴黎', lat: 48.8566, lon: 2.3522 }
  ];

  interface NominatimItem {
    place_id?: number;
    name?: string;
    display_name?: string;
    lat?: string;
    lon?: string;
    address?: Record<string, string | undefined>;
  }

  function formatNominatimPlace(item: NominatimItem): LocationSuggestion | null {
    const addr = item.address ?? {};
    const city = addr.city || addr.town || addr.municipality || addr.state || '';
    const district = addr.city_district || addr.suburb || addr.borough || addr.county || '';
    const roadOrSpot =
      item.name ||
      addr.amenity ||
      addr.tourism ||
      addr.leisure ||
      addr.road ||
      addr.neighbourhood ||
      '';
    const country = addr.country || '';

    const primaryParts: string[] = [];
    if (city && city !== roadOrSpot) primaryParts.push(city.replace(/市$/, ''));
    if (roadOrSpot) primaryParts.push(roadOrSpot);
    else if (district) primaryParts.push(district);

    const label = (primaryParts.join(' · ') || item.display_name?.split(',')[0] || '').trim().slice(0, 40);
    if (!label) return null;

    const subtitleParts = [country, city, district].filter(
      (p, i, arr) => Boolean(p) && arr.indexOf(p) === i
    );
    const subtitle = subtitleParts.join(' · ') || (item.display_name ?? '').slice(0, 60);

    return {
      id: `osm-${item.place_id ?? `${item.lat}-${item.lon}`}`,
      label,
      subtitle,
      lat: Number(item.lat ?? 0),
      lon: Number(item.lon ?? 0)
    };
  }

  app.get('/api/locations/search', requireAuth, async (req: AuthedRequest, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ items: [] });
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = locationSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < LOCATION_CACHE_TTL_MS) {
      res.json({ items: cached.items });
      return;
    }

    // Priority 1: AMap (高德地图 Web 服务 API — full Chinese POI/street/mall/compound coverage)
    const amapKey = process.env.AMAP_KEY?.trim();
    if (amapKey) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const url = new URL('https://restapi.amap.com/v3/assistant/inputtips');
        url.searchParams.set('key', amapKey);
        url.searchParams.set('keywords', q);
        url.searchParams.set('datatype', 'all');

        const upstream = await fetch(url.toString(), { signal: controller.signal });
        clearTimeout(timer);
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            status?: string;
            tips?: Array<{
              id?: string;
              name?: string;
              district?: string;
              address?: string | string[];
              location?: string | string[];
            }>;
          };
          if (data.status === '1' && Array.isArray(data.tips)) {
            const seen = new Set<string>();
            const items: LocationSuggestion[] = [];
            for (const tip of data.tips) {
              const name = typeof tip.name === 'string' ? tip.name.trim() : '';
              if (!name || seen.has(name)) continue;
              const addrStr = typeof tip.address === 'string' ? tip.address.trim() : '';
              const locStr = typeof tip.location === 'string' ? tip.location.trim() : '';
              const district = typeof tip.district === 'string' ? tip.district.trim() : '';
              if (!district && !locStr) continue;
              seen.add(name);
              const [lonStr, latStr] = locStr.split(',');
              const subtitle = [district, addrStr].filter(Boolean).join(' · ');
              items.push({
                id: `amap-${tip.id || name}`,
                label: name.slice(0, 40),
                subtitle: subtitle.slice(0, 60),
                lat: Number(latStr ?? 0),
                lon: Number(lonStr ?? 0)
              });
              if (items.length >= 8) break;
            }
            if (items.length > 0) {
              locationSearchCache.set(cacheKey, { ts: Date.now(), items });
              res.json({ items, provider: 'amap' });
              return;
            }
          }
        }
      } catch {
        // Fall through to Nominatim
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'zh-CN,en');
      url.searchParams.set('limit', '6');
      url.searchParams.set('q', q);

      const upstream = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'INKTEA/1.0 (personal-journal-app)',
          Accept: 'application/json'
        },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        throw new Error(`Nominatim HTTP ${upstream.status}`);
      }

      const raw = (await upstream.json()) as NominatimItem[];
      const seen = new Set<string>();
      const items: LocationSuggestion[] = [];
      for (const row of raw) {
        const formatted = formatNominatimPlace(row);
        if (formatted && !seen.has(formatted.label)) {
          seen.add(formatted.label);
          items.push(formatted);
        }
      }

      locationSearchCache.set(cacheKey, { ts: Date.now(), items });
      res.json({ items });
    } catch {
      // Graceful offline fallback against curated real Earth landmarks
      const lower = q.toLowerCase();
      const items = FALLBACK_EARTH_PLACES.filter(
        (p) => p.label.toLowerCase().includes(lower) || p.subtitle.toLowerCase().includes(lower)
      ).slice(0, 6);
      res.json({ items, fallback: true });
    }
  });

  app.get('/api/locations/reverse', requireAuth, async (req: AuthedRequest, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: '无效的经纬度坐标' });
      return;
    }

    // Priority 1: AMap Reverse Geocoding (高德逆地理编码)
    const amapKey = process.env.AMAP_KEY?.trim();
    if (amapKey) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const url = new URL('https://restapi.amap.com/v3/geocode/regeo');
        url.searchParams.set('key', amapKey);
        url.searchParams.set('location', `${lon},${lat}`);
        url.searchParams.set('extensions', 'base');

        const upstream = await fetch(url.toString(), { signal: controller.signal });
        clearTimeout(timer);
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            status?: string;
            regeocode?: {
              formatted_address?: string;
              addressComponent?: {
                province?: string;
                city?: string | string[];
                district?: string;
                township?: string;
                streetNumber?: { street?: string };
              };
            };
          };
          const comp = data.regeocode?.addressComponent;
          if (data.status === '1' && comp) {
            const city = typeof comp.city === 'string' && comp.city ? comp.city : comp.province || '';
            const spot = comp.streetNumber?.street || comp.township || comp.district || '';
            const label = [city.replace(/市$/, ''), spot].filter(Boolean).join(' · ').slice(0, 40);
            if (label) {
              res.json({
                item: {
                  id: `amap-regeo-${lat}-${lon}`,
                  label,
                  subtitle: (data.regeocode?.formatted_address ?? '').slice(0, 60),
                  lat,
                  lon
                }
              });
              return;
            }
          }
        }
      } catch {
        // Fall through to Nominatim
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'zh-CN,en');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));

      const upstream = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'INKTEA/1.0 (personal-journal-app)',
          Accept: 'application/json'
        },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        throw new Error(`Nominatim reverse HTTP ${upstream.status}`);
      }

      const raw = (await upstream.json()) as NominatimItem;
      const formatted = formatNominatimPlace(raw);
      if (!formatted) {
        res.status(404).json({ error: '未能解析该坐标对应的真实地址' });
        return;
      }
      res.json({ item: formatted });
    } catch {
      res.status(502).json({ error: '暂时无法连接地理定位服务，可直接输入地点白描' });
    }
  });

  // ---- Free Cloud AI Cutout Proxy (Phase 2 Mini Program & Web Fallback) ----
  app.post('/api/ai/segment', requireAuth, async (req: AuthedRequest, res) => {
    const endpoint = process.env.AI_SEGMENT_ENDPOINT;
    if (!endpoint) {
      res.status(501).json({
        error: '未配置云端开源推理服务（AI_SEGMENT_ENDPOINT），Web 端请直接使用浏览器本地免费 ONNX AI 抠图。',
        hint: '在 Phase 2 接入微信小程序时，可将免费 ModelScope / Hugging Face Space（rembg + MobileSAM）地址填入 AI_SEGMENT_ENDPOINT。'
      });
      return;
    }
    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body)
      });
      const payload = await upstream.json();
      res.status(upstream.status).json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '云端免费 AI 推理服务连接失败（可能处于冷启动唤醒中）'
      });
    }
  });

  return app;
}
