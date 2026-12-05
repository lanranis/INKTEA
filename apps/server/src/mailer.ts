import type { EmailDeliveryMode } from '@mydaily/shared';
import { extractEmailAddress, sendSmtpMail } from './smtp.js';

interface SmtpPreset {
  host: string;
  port: number;
  secure: boolean;
  label: string;
}

const SMTP_DOMAIN_PRESETS: Record<string, SmtpPreset> = {
  'qq.com': { host: 'smtp.qq.com', port: 465, secure: true, label: 'QQ 邮箱 SMTP' },
  'foxmail.com': { host: 'smtp.qq.com', port: 465, secure: true, label: 'Foxmail SMTP' },
  '163.com': { host: 'smtp.163.com', port: 465, secure: true, label: '网易 163 邮箱 SMTP' },
  '126.com': { host: 'smtp.126.com', port: 465, secure: true, label: '网易 126 邮箱 SMTP' },
  'yeah.net': { host: 'smtp.yeah.net', port: 465, secure: true, label: '网易邮箱 SMTP' },
  'gmail.com': { host: 'smtp.gmail.com', port: 465, secure: true, label: 'Gmail SMTP' },
  'googlemail.com': { host: 'smtp.gmail.com', port: 465, secure: true, label: 'Gmail SMTP' },
  'outlook.com': { host: 'smtp.office365.com', port: 587, secure: false, label: 'Outlook SMTP' },
  'hotmail.com': { host: 'smtp.office365.com', port: 587, secure: false, label: 'Outlook SMTP' },
  'live.com': { host: 'smtp.office365.com', port: 587, secure: false, label: 'Outlook SMTP' },
  'icloud.com': { host: 'smtp.mail.me.com', port: 587, secure: false, label: 'iCloud SMTP' },
  'me.com': { host: 'smtp.mail.me.com', port: 587, secure: false, label: 'iCloud SMTP' },
  'aliyun.com': { host: 'smtp.aliyun.com', port: 465, secure: true, label: '阿里邮箱 SMTP' },
  'sina.com': { host: 'smtp.sina.com', port: 465, secure: true, label: '新浪邮箱 SMTP' },
  'sina.cn': { host: 'smtp.sina.com', port: 465, secure: true, label: '新浪邮箱 SMTP' },
  'exmail.qq.com': { host: 'smtp.exmail.qq.com', port: 465, secure: true, label: '腾讯企业邮 SMTP' },
  'feishu.cn': { host: 'smtp.feishu.cn', port: 465, secure: true, label: '飞书邮箱 SMTP' },
  'smtp-brevo.com': { host: 'smtp-relay.brevo.com', port: 587, secure: false, label: 'Brevo SMTP' }
};

export interface ResolvedSmtpConfig {
  mode: 'smtp';
  label: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface ResolvedResendConfig {
  mode: 'resend';
  label: string;
  apiKey: string;
  from: string;
}

export interface ResolvedBrevoConfig {
  mode: 'brevo';
  label: string;
  apiKey: string;
  from: string;
}

export interface ResolvedUnconfiguredConfig {
  mode: 'unconfigured';
  label: string;
}

export type ResolvedEmailConfig =
  | ResolvedSmtpConfig
  | ResolvedResendConfig
  | ResolvedBrevoConfig
  | ResolvedUnconfiguredConfig;

function inferSmtpPreset(user: string): SmtpPreset | null {
  const domain = user.trim().toLowerCase().split('@')[1];
  if (!domain) return null;
  return SMTP_DOMAIN_PRESETS[domain] ?? null;
}

function parseBoolEnv(raw: string | undefined): boolean | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'true' || lower === '1' || lower === 'yes') return true;
  if (lower === 'false' || lower === '0' || lower === 'no') return false;
  return null;
}

function resolveSmtp(env: NodeJS.ProcessEnv): ResolvedSmtpConfig | null {
  const user = env.SMTP_USER?.trim();
  const rawPass = env.SMTP_PASS?.trim();
  if (!user || !rawPass) return null;

  const preset = inferSmtpPreset(user);
  const host = env.SMTP_HOST?.trim() || preset?.host;
  if (!host) return null;

  // Gmail App Passwords are displayed as 4x4 space-separated groups ("abcd efgh ijkl mnop")
  const pass = host === 'smtp.gmail.com' ? rawPass.replace(/\s+/g, '') : rawPass;

  const parsedPort = env.SMTP_PORT?.trim() ? Number(env.SMTP_PORT.trim()) : null;
  const port = parsedPort && Number.isFinite(parsedPort) ? parsedPort : preset?.port ?? 465;

  const explicitSecure = parseBoolEnv(env.SMTP_SECURE);
  const secure = explicitSecure !== null ? explicitSecure : preset && !env.SMTP_PORT?.trim() ? preset.secure : port === 465;

  const from = env.EMAIL_FROM?.trim() || `INKTEA <${user}>`;
  const label = env.SMTP_HOST?.trim() ? `SMTP (${host})` : preset?.label ?? `SMTP (${host})`;

  return { mode: 'smtp', label, host, port, secure, user, pass, from };
}

function resolveResend(env: NodeJS.ProcessEnv): ResolvedResendConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  const from = env.EMAIL_FROM?.trim() || 'INKTEA <onboarding@resend.dev>';
  return { mode: 'resend', label: 'Resend 邮件服务', apiKey, from };
}

function resolveBrevo(env: NodeJS.ProcessEnv): ResolvedBrevoConfig | null {
  const apiKey = env.BREVO_API_KEY?.trim();
  if (!apiKey) return null;
  const from = env.EMAIL_FROM?.trim();
  if (!from) return null;
  return { mode: 'brevo', label: 'Brevo 邮件服务', apiKey, from };
}

export function resolveEmailConfig(env: NodeJS.ProcessEnv = process.env): ResolvedEmailConfig {
  const preferred = env.EMAIL_PROVIDER?.trim().toLowerCase();

  if (preferred === 'smtp') {
    const smtp = resolveSmtp(env);
    if (smtp) return smtp;
  }
  if (preferred === 'resend') {
    const resend = resolveResend(env);
    if (resend) return resend;
  }
  if (preferred === 'brevo') {
    const brevo = resolveBrevo(env);
    if (brevo) return brevo;
  }

  // Automatic fallback priority: SMTP -> Brevo -> Resend
  const smtp = resolveSmtp(env);
  if (smtp) return smtp;

  const brevo = resolveBrevo(env);
  if (brevo) return brevo;

  const resend = resolveResend(env);
  if (resend) return resend;

  return { mode: 'unconfigured', label: '未配置发信服务' };
}

export function buildOtpEmailContent(input: { code: string; purpose: 'login' | 'reset' }): {
  subject: string;
  text: string;
  html: string;
} {
  const isReset = input.purpose === 'reset';
  const subject = isReset
    ? `【INKTEA】重置密码验证码：${input.code}`
    : `【INKTEA】登录验证码：${input.code}`;
  const actionText = isReset ? '正在重置 INKTEA 登录密码' : '正在通过邮箱验证码登录 INKTEA';

  const text = [
    `INKTEA 验证码：${input.code}`,
    '',
    `你${actionText}，验证码 10 分钟内有效，请勿向他人泄露。`,
    '如非本人操作，请忽略此邮件。'
  ].join('\n');

  const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:32px 16px;background:#FAFAFA;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Helvetica Neue',sans-serif;color:#101010;">
  <div style="max-width:440px;margin:0 auto;background:#FFFFFF;border-radius:20px;padding:32px 28px;border:1px solid #EFEFEF;">
    <div style="font-size:18px;font-weight:700;letter-spacing:0.14em;color:#000000;margin-bottom:20px;">INKTEA</div>
    <p style="font-size:14px;line-height:1.65;color:#444444;margin:0 0 18px;">
      你${actionText}，请在页面输入以下 6 位验证码：
    </p>
    <div style="background:#F5F5F5;border-radius:14px;padding:18px 20px;text-align:center;margin:0 0 20px;">
      <span style="font-size:30px;font-weight:700;letter-spacing:0.28em;color:#000000;font-variant-numeric:tabular-nums;">${input.code}</span>
    </div>
    <p style="font-size:12px;line-height:1.6;color:#888888;margin:0;">
      验证码 <strong>10 分钟</strong>内有效，单次使用后立即失效。<br/>
      如非本人操作，请直接忽略此邮件。
    </p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

function parseFromSenderParts(from: string): { name: string; email: string } {
  const match = from.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '') || 'INKTEA';
    return { name, email: match[2].trim() };
  }
  return { name: 'INKTEA', email: extractEmailAddress(from) };
}

export interface SendOtpEmailResult {
  delivery: Exclude<EmailDeliveryMode, 'unconfigured'>;
  providerLabel: string;
}

export async function sendOtpEmail(
  input: { to: string; code: string; purpose: 'login' | 'reset' },
  env: NodeJS.ProcessEnv = process.env
): Promise<SendOtpEmailResult> {
  const config = resolveEmailConfig(env);
  const content = buildOtpEmailContent({ code: input.code, purpose: input.purpose });

  if (config.mode === 'unconfigured') {
    throw new Error('邮箱发信服务尚未配置，请在 apps/server/.env.local 中配置 SMTP / Brevo / Resend 后重试');
  }

  if (config.mode === 'smtp') {
    await sendSmtpMail({
      host: config.host,
      port: config.port,
      secure: config.secure,
      user: config.user,
      pass: config.pass,
      from: config.from,
      to: input.to,
      subject: content.subject,
      text: content.text,
      html: content.html
    });
    return { delivery: 'smtp', providerLabel: config.label };
  }

  if (config.mode === 'brevo') {
    const sender = parseFromSenderParts(config.from);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': config.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        sender,
        to: [{ email: input.to }],
        subject: content.subject,
        textContent: content.text,
        htmlContent: content.html
      })
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(
        body.message
          ? `Brevo 邮件发送失败：${body.message}`
          : `Brevo 邮件发送失败（HTTP ${res.status}）`
      );
    }
    return { delivery: 'brevo', providerLabel: config.label };
  }

  // Resend API
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: config.from,
      to: [input.to],
      subject: content.subject,
      text: content.text,
      html: content.html
    })
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    const detail = body.message || `HTTP ${res.status}`;
    if (res.status === 403 && /testing emails|verify a domain/i.test(detail)) {
      throw new Error(
        'Resend 未绑定域名时仅支持向你注册 Resend 的本人邮箱发信；如需发给任意邮箱，请绑定域名或改用 QQ/163/Gmail SMTP / Brevo'
      );
    }
    throw new Error(`Resend 邮件发送失败：${detail}`);
  }
  return { delivery: 'resend', providerLabel: config.label };
}
