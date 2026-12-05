/**
 * WeChat Mini Program Server Integration:
 * - Access token caching (cgi-bin/token)
 * - Real unlimited Mini Program Code generation (wxa/getwxacodeunlimit)
 * - Mini Program wx.login() code -> openid exchange (sns/jscode2session)
 */

interface CachedAccessToken {
  token: string;
  expiresAt: number;
  appId: string;
}

let cachedToken: CachedAccessToken | null = null;

export type WechatEnvVersion = 'release' | 'trial' | 'develop';

export function getWechatMpConfig(): {
  appId: string;
  appSecret: string;
  page: string;
  envVersion: WechatEnvVersion;
} | null {
  const appId = process.env.WX_APPID?.trim();
  const appSecret = process.env.WX_SECRET?.trim();
  if (!appId || !appSecret) return null;

  const page = (process.env.WX_QR_PAGE?.trim() || 'pages/qr-login/index').replace(/^\/+/, '');
  const rawEnv = process.env.WX_ENV_VERSION?.trim().toLowerCase();
  const envVersion: WechatEnvVersion =
    rawEnv === 'develop' || rawEnv === 'trial' || rawEnv === 'release' ? rawEnv : 'release';

  return { appId, appSecret, page, envVersion };
}

export function isWechatMiniProgramConfigured(): boolean {
  return Boolean(getWechatMpConfig());
}

async function fetchAccessToken(forceRefresh = false): Promise<string> {
  const cfg = getWechatMpConfig();
  if (!cfg) {
    throw new Error('未配置微信小程序 WX_APPID / WX_SECRET');
  }

  if (
    !forceRefresh &&
    cachedToken &&
    cachedToken.appId === cfg.appId &&
    cachedToken.expiresAt > Date.now() + 60_000
  ) {
    return cachedToken.token;
  }

  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
    cfg.appId
  )}&secret=${encodeURIComponent(cfg.appSecret)}`;

  const resp = await fetch(url);
  const data = (await resp.json()) as {
    access_token?: string;
    expires_in?: number;
    errcode?: number;
    errmsg?: string;
  };

  if (!data.access_token) {
    throw new Error(
      `获取微信 access_token 失败${data.errcode ? ` (${data.errcode})` : ''}：${
        data.errmsg || '请检查 WX_APPID / WX_SECRET 是否正确'
      }`
    );
  }

  cachedToken = {
    token: data.access_token,
    appId: cfg.appId,
    expiresAt: Date.now() + Math.max(300, (data.expires_in ?? 7200) - 300) * 1000
  };
  return cachedToken.token;
}

export async function exchangeWechatCode(
  code: string
): Promise<{ openid: string; unionid?: string }> {
  const cfg = getWechatMpConfig();
  if (!cfg) {
    if (process.env.NODE_ENV !== 'production') {
      return { openid: `dev_wx_${code}` };
    }
    throw new Error('后端尚未配置微信小程序 WX_APPID / WX_SECRET');
  }

  const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
    cfg.appId
  )}&secret=${encodeURIComponent(cfg.appSecret)}&js_code=${encodeURIComponent(
    code
  )}&grant_type=authorization_code`;

  const resp = await fetch(url);
  const data = (await resp.json()) as {
    openid?: string;
    unionid?: string;
    errcode?: number;
    errmsg?: string;
  };

  if (!data.openid) {
    throw new Error(
      `微信登录校验失败${data.errcode ? ` (${data.errcode})` : ''}：${data.errmsg || '无效 code'}`
    );
  }

  return { openid: data.openid, unionid: data.unionid };
}

/**
 * Generates a real scannable WeChat Mini Program Code (小程序码) PNG data URL
 * carrying the 32-char login ticket in `scene`.
 */
export async function generateMiniProgramQrCode(scene: string): Promise<{
  dataUrl: string;
  envVersion: WechatEnvVersion;
}> {
  const cfg = getWechatMpConfig();
  if (!cfg) {
    throw new Error('未配置微信小程序 WX_APPID / WX_SECRET');
  }

  const requestQr = async (accessToken: string) => {
    const resp = await fetch(
      `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${encodeURIComponent(
        accessToken
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene: scene.slice(0, 32),
          page: cfg.page,
          env_version: cfg.envVersion,
          check_path: false,
          width: 560,
          is_hyaline: false
        })
      }
    );

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json') || contentType.includes('text/')) {
      const errJson = (await resp.json()) as { errcode?: number; errmsg?: string };
      return { ok: false as const, errcode: errJson.errcode, errmsg: errJson.errmsg };
    }

    const buf = Buffer.from(await resp.arrayBuffer());
    return {
      ok: true as const,
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`
    };
  };

  let token = await fetchAccessToken(false);
  let result = await requestQr(token);

  // Auto-retry once if cached access_token expired on WeChat's side
  if (!result.ok && (result.errcode === 40001 || result.errcode === 42001)) {
    cachedToken = null;
    token = await fetchAccessToken(true);
    result = await requestQr(token);
  }

  if (!result.ok) {
    if (result.errcode === 85412) {
      throw new Error(
        '该个人小程序尚未完成微信认证（错误码 85412），微信已限制调用生成小程序码接口；完成小程序认证后刷新即可生成'
      );
    }
    if (result.errcode === 41030) {
      throw new Error(
        `小程序码生成失败 (41030)：页面 ${cfg.page} 尚未发布，请设置 WX_ENV_VERSION=develop 或 trial 并先在开发者工具上传体验版`
      );
    }
    throw new Error(
      `生成小程序码失败${result.errcode ? ` (${result.errcode})` : ''}：${
        result.errmsg || '微信接口返回错误'
      }`
    );
  }

  return { dataUrl: result.dataUrl, envVersion: cfg.envVersion };
}
