import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import tls from 'node:tls';
import type { Duplex } from 'node:stream';

export interface SmtpSendOptions {
  host: string;
  port: number;
  secure: boolean; // true = implicit TLS (465), false = STARTTLS (587/25)
  user: string;
  pass: string;
  from: string; // e.g. 'INKTEA <name@qq.com>' or 'name@qq.com'
  to: string;
  subject: string;
  text: string;
  html: string;
  timeoutMs?: number;
  proxyUrl?: string | null; // Optional HTTP CONNECT proxy (e.g. http://127.0.0.1:7897)
}

export interface SmtpResponse {
  code: number;
  lines: string[];
  raw: string;
}

export function extractEmailAddress(addr: string): string {
  const match = addr.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (match ? match[1] : addr).trim();
}

export function encodeMimeWord(text: string): string {
  // Keep pure printable ASCII unencoded
  if (/^[\x20-\x7E]*$/.test(text)) {
    return text;
  }
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

export function formatFromHeader(from: string): string {
  const match = from.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>$/);
  if (!match) {
    const bare = from.trim();
    return `<${bare}>`;
  }
  const displayName = match[1].trim().replace(/^["']|["']$/g, '');
  const email = match[2].trim();
  if (!displayName) return `<${email}>`;
  return `${encodeMimeWord(displayName)} <${email}>`;
}

function wrapBase64(input: string): string {
  const b64 = Buffer.from(input, 'utf8').toString('base64');
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    chunks.push(b64.slice(i, i + 76));
  }
  return chunks.join('\r\n');
}

export function buildRawEmailMessage(input: {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): string {
  const envelopeFrom = extractEmailAddress(input.from);
  const domain = envelopeFrom.split('@')[1] || 'inktea.local';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const boundary = `----=_INKTEA_${crypto.randomBytes(12).toString('hex')}`;
  const dateHeader = new Date().toUTCString();

  const headers = [
    `From: ${formatFromHeader(input.from)}`,
    `To: <${extractEmailAddress(input.to)}>`,
    `Subject: ${encodeMimeWord(input.subject)}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ];

  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(input.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(input.html),
    `--${boundary}--`,
    ''
  ];

  return `${headers.join('\r\n')}\r\n\r\n${body.join('\r\n')}`;
}

class SmtpLineReader {
  private buffer = '';
  private currentLines: string[] = [];
  private waiters: Array<{
    resolve: (res: SmtpResponse) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];
  private closedError: Error | null = null;
  private stream: Duplex;
  private onDataBound: (chunk: Buffer | string) => void;
  private onErrorBound: (err: Error) => void;
  private onCloseBound: () => void;

  constructor(stream: Duplex) {
    this.stream = stream;
    this.onDataBound = (chunk) => this.handleData(chunk);
    this.onErrorBound = (err) => this.failAll(err);
    this.onCloseBound = () => this.failAll(new Error('SMTP 连接已意外关闭'));
    this.attach(stream);
  }

  private attach(stream: Duplex) {
    stream.on('data', this.onDataBound);
    stream.on('error', this.onErrorBound);
    stream.on('close', this.onCloseBound);
  }

  swapStream(nextStream: Duplex) {
    this.stream.off('data', this.onDataBound);
    this.stream.off('error', this.onErrorBound);
    this.stream.off('close', this.onCloseBound);
    this.stream = nextStream;
    this.buffer = '';
    this.currentLines = [];
    this.closedError = null;
    this.attach(nextStream);
  }

  private handleData(chunk: Buffer | string) {
    this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      this.currentLines.push(line);

      // Final line of SMTP response is `NNN ...` or `NNN` (as opposed to `NNN-...`)
      const finalMatch = line.match(/^(\d{3})(?: (.*))?$/);
      if (finalMatch) {
        const res: SmtpResponse = {
          code: Number(finalMatch[1]),
          lines: [...this.currentLines],
          raw: this.currentLines.join('\n')
        };
        this.currentLines = [];
        const waiter = this.waiters.shift();
        if (waiter) {
          clearTimeout(waiter.timer);
          waiter.resolve(res);
        }
      }
    }
  }

  private failAll(err: Error) {
    this.closedError = err;
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift()!;
      clearTimeout(waiter.timer);
      waiter.reject(err);
    }
  }

  readResponse(timeoutMs: number): Promise<SmtpResponse> {
    if (this.closedError) {
      return Promise.reject(this.closedError);
    }
    return new Promise<SmtpResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error('SMTP 服务器响应超时'));
      }, timeoutMs);
      this.waiters.push({ resolve, reject, timer });
    });
  }

  writeLine(line: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.stream.write(`${line}\r\n`, 'utf8', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  writeRaw(content: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.stream.write(content, 'utf8', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  detach() {
    this.stream.off('data', this.onDataBound);
    this.stream.off('error', this.onErrorBound);
    this.stream.off('close', this.onCloseBound);
  }
}

function assertCode(res: SmtpResponse, expected: number[], step: string) {
  if (!expected.includes(res.code)) {
    if (res.code === 535 || res.code === 534) {
      throw new Error(
        `SMTP 认证失败（${res.code}）：请检查 SMTP_USER 和 SMTP_PASS（QQ/163/Gmail 等需填写授权码或应用专用密码，而非邮箱登录密码）`
      );
    }
    throw new Error(`SMTP ${step} 失败（${res.code}）：${res.lines[res.lines.length - 1] || res.raw}`);
  }
}

export interface SmtpSessionTransport {
  stream: Duplex;
  upgradeToTls?: () => Promise<Duplex>;
  close: () => void;
}

/**
 * Execute an RFC 5321 SMTP transaction over an existing transport stream.
 * Extracted so unit tests can verify the full protocol flow without opening TCP ports.
 */
export async function runSmtpSession(
  transport: SmtpSessionTransport,
  options: SmtpSendOptions
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const reader = new SmtpLineReader(transport.stream);

  const command = async (line: string, expected: number[], step: string): Promise<SmtpResponse> => {
    const respPromise = reader.readResponse(timeoutMs);
    await reader.writeLine(line);
    const res = await respPromise;
    assertCode(res, expected, step);
    return res;
  };

  try {
    // 1. Server greeting
    const greeting = await reader.readResponse(timeoutMs);
    assertCode(greeting, [220], '连接握手');

    const ehloHost = 'inktea.local';
    let ehlo = await command(`EHLO ${ehloHost}`, [250], 'EHLO');

    // 2. STARTTLS upgrade when using plain port (e.g., 587)
    const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
    if (!options.secure && supportsStartTls && transport.upgradeToTls) {
      await command('STARTTLS', [220], 'STARTTLS');
      // Detach raw socket listeners before TLS handshake takes over the underlying socket
      reader.detach();
      const tlsStream = await transport.upgradeToTls();
      reader.swapStream(tlsStream);
      ehlo = await command(`EHLO ${ehloHost}`, [250], 'EHLO (TLS)');
    }

    // 3. Authentication (AUTH LOGIN preferred for wide compatibility with QQ/163/Outlook/Brevo/Gmail)
    const authLine = ehlo.lines.find((l) => /AUTH[\s=]/i.test(l)) || '';
    const supportsPlain = /\bPLAIN\b/i.test(authLine);
    const supportsLogin = /\bLOGIN\b/i.test(authLine);

    if (supportsLogin || !supportsPlain) {
      await command('AUTH LOGIN', [334], 'AUTH LOGIN');
      await command(Buffer.from(options.user, 'utf8').toString('base64'), [334], 'AUTH 用户名');
      await command(Buffer.from(options.pass, 'utf8').toString('base64'), [235], 'AUTH 密码校验');
    } else {
      const token = Buffer.from(`\0${options.user}\0${options.pass}`, 'utf8').toString('base64');
      await command(`AUTH PLAIN ${token}`, [235], 'AUTH PLAIN');
    }

    // 4. Envelope & DATA
    const envelopeFrom = extractEmailAddress(options.from);
    const envelopeTo = extractEmailAddress(options.to);
    await command(`MAIL FROM:<${envelopeFrom}>`, [250], 'MAIL FROM');
    await command(`RCPT TO:<${envelopeTo}>`, [250, 251], 'RCPT TO');
    await command('DATA', [354], 'DATA');

    const rawMessage = buildRawEmailMessage({
      from: options.from,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html
    });
    // Base64 bodies never have leading dots, but apply RFC 5321 dot-stuffing defensively
    const stuffed = rawMessage.replace(/(^|\r\n)\./g, '$1..');

    const dataRespPromise = reader.readResponse(timeoutMs);
    await reader.writeRaw(`${stuffed}\r\n.\r\n`);
    const dataRes = await dataRespPromise;
    assertCode(dataRes, [250], '发送正文');

    // 5. Best-effort QUIT (some servers close immediately after 250)
    try {
      const quitPromise = reader.readResponse(3000);
      await reader.writeLine('QUIT');
      await quitPromise;
    } catch {
      // Ignore post-send QUIT close
    }
  } finally {
    reader.detach();
    transport.close();
  }
}

const DIRECT_DOMESTIC_SMTP_HOSTS = new Set([
  'smtp.qq.com',
  'smtp.exmail.qq.com',
  'smtp.163.com',
  'smtp.126.com',
  'smtp.yeah.net',
  'smtp.aliyun.com',
  'smtp.sina.com',
  'smtp.feishu.cn'
]);

function detectMacSystemHttpProxy(): string | null {
  if (process.platform !== 'darwin') return null;
  try {
    const out = execFileSync('scutil', ['--proxy'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const httpsEnabled = /HTTPSEnable\s*:\s*1/.test(out);
    const httpsHost = out.match(/HTTPSProxy\s*:\s*(\S+)/)?.[1];
    const httpsPort = out.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (httpsEnabled && httpsHost && httpsPort) {
      return `http://${httpsHost}:${httpsPort}`;
    }
    const httpEnabled = /HTTPEnable\s*:\s*1/.test(out);
    const httpHost = out.match(/HTTPProxy\s*:\s*(\S+)/)?.[1];
    const httpPort = out.match(/HTTPPort\s*:\s*(\d+)/)?.[1];
    if (httpEnabled && httpHost && httpPort) {
      return `http://${httpHost}:${httpPort}`;
    }
  } catch {
    // ignore when scutil is unavailable or restricted
  }
  return null;
}

function resolveSmtpProxyUrl(targetHost: string, explicitProxy?: string | null): string | null {
  if (explicitProxy !== undefined) {
    return explicitProxy?.trim() || null;
  }
  const explicitEnv = process.env.SMTP_PROXY?.trim();
  if (explicitEnv) return explicitEnv;

  const lowerHost = targetHost.toLowerCase();
  if (
    lowerHost === 'localhost' ||
    lowerHost === '127.0.0.1' ||
    DIRECT_DOMESTIC_SMTP_HOSTS.has(lowerHost)
  ) {
    return null;
  }

  const envProxy =
    process.env.HTTPS_PROXY?.trim() ||
    process.env.https_proxy?.trim() ||
    process.env.HTTP_PROXY?.trim() ||
    process.env.http_proxy?.trim();
  if (envProxy) return envProxy;

  return detectMacSystemHttpProxy();
}

function openHttpConnectTunnel(
  proxyUrlStr: string,
  targetHost: string,
  targetPort: number,
  timeoutMs: number
): Promise<net.Socket> {
  return new Promise<net.Socket>((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(proxyUrlStr.includes('://') ? proxyUrlStr : `http://${proxyUrlStr}`);
    } catch {
      reject(new Error(`无效的 SMTP 代理地址：${proxyUrlStr}`));
      return;
    }

    const proxyHost = parsed.hostname;
    const proxyPort = Number(parsed.port) || 80;
    let settled = false;
    let headerBuf = '';

    const sock = net.connect({ host: proxyHost, port: proxyPort });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      sock.destroy();
      reject(new Error(`通过代理 ${proxyHost}:${proxyPort} 连接 ${targetHost}:${targetPort} 超时`));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      sock.off('data', onData);
      sock.off('error', onError);
      sock.off('close', onClose);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      sock.destroy();
      reject(err);
    };

    const onError = (err: Error) => {
      fail(new Error(`无法连接代理 ${proxyHost}:${proxyPort}：${err.message}`));
    };

    const onClose = () => {
      fail(new Error(`代理 ${proxyHost}:${proxyPort} 提前关闭连接`));
    };

    const onData = (chunk: Buffer) => {
      headerBuf += chunk.toString('latin1');
      const endIdx = headerBuf.indexOf('\r\n\r\n');
      if (endIdx === -1) return;

      const statusLine = headerBuf.slice(0, headerBuf.indexOf('\r\n'));
      const remainder = headerBuf.slice(endIdx + 4);
      if (!/^HTTP\/1\.[01]\s+200\b/i.test(statusLine)) {
        fail(new Error(`代理 CONNECT 隧道建立失败：${statusLine || '未知响应'}`));
        return;
      }

      settled = true;
      cleanup();
      sock.pause();
      if (remainder.length > 0) {
        sock.unshift(Buffer.from(remainder, 'latin1'));
      }
      resolve(sock);
    };

    sock.on('data', onData);
    sock.once('error', onError);
    sock.once('close', onClose);

    sock.once('connect', () => {
      const lines = [
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
        `Host: ${targetHost}:${targetPort}`,
        'Proxy-Connection: Keep-Alive'
      ];
      if (parsed.username || parsed.password) {
        const creds = `${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`;
        lines.push(`Proxy-Authorization: Basic ${Buffer.from(creds, 'utf8').toString('base64')}`);
      }
      sock.write(`${lines.join('\r\n')}\r\n\r\n`, 'latin1');
    });
  });
}

async function sendSmtpMailOnce(options: SmtpSendOptions): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const proxyUrl = resolveSmtpProxyUrl(options.host, options.proxyUrl);

  let activeSocket: net.Socket | tls.TLSSocket;

  if (proxyUrl) {
    const tunnelSocket = await openHttpConnectTunnel(proxyUrl, options.host, options.port, timeoutMs);
    if (options.secure) {
      activeSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const timer = setTimeout(() => {
          tlsSock.destroy();
          reject(new Error(`连接 SMTP 服务器 ${options.host}:${options.port} TLS 握手超时`));
        }, timeoutMs);
        const tlsSock = tls.connect(
          {
            socket: tunnelSocket,
            servername: options.host,
            rejectUnauthorized: true
          },
          () => {
            clearTimeout(timer);
            resolve(tlsSock);
          }
        );
        tlsSock.once('error', (err) => {
          clearTimeout(timer);
          reject(new Error(`无法连接 SMTP 服务器 ${options.host}:${options.port}：${err.message}`));
        });
      });
    } else {
      activeSocket = tunnelSocket;
    }
  } else if (options.secure) {
    activeSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`连接 SMTP 服务器 ${options.host}:${options.port} 超时`));
      }, timeoutMs);
      const sock = tls.connect(
        {
          host: options.host,
          port: options.port,
          servername: options.host,
          rejectUnauthorized: true
        },
        () => {
          clearTimeout(timer);
          resolve(sock);
        }
      );
      sock.once('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`无法连接 SMTP 服务器 ${options.host}:${options.port}：${err.message}`));
      });
    });
  } else {
    activeSocket = await new Promise<net.Socket>((resolve, reject) => {
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`连接 SMTP 服务器 ${options.host}:${options.port} 超时`));
      }, timeoutMs);
      const sock = net.connect({ host: options.host, port: options.port }, () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`无法连接 SMTP 服务器 ${options.host}:${options.port}：${err.message}`));
      });
    });
  }

  await runSmtpSession(
    {
      stream: activeSocket,
      upgradeToTls: options.secure
        ? undefined
        : () =>
            new Promise<tls.TLSSocket>((resolve, reject) => {
              const timer = setTimeout(() => {
                reject(new Error('SMTP STARTTLS 升级超时'));
              }, timeoutMs);
              const tlsSock = tls.connect(
                {
                  socket: activeSocket,
                  servername: options.host,
                  rejectUnauthorized: true
                },
                () => {
                  clearTimeout(timer);
                  activeSocket = tlsSock;
                  resolve(tlsSock);
                }
              );
              tlsSock.once('error', (err) => {
                clearTimeout(timer);
                reject(new Error(`SMTP STARTTLS 失败：${err.message}`));
              });
            }),
      close: () => {
        try {
          activeSocket.destroy();
        } catch {
          // ignore
        }
      }
    },
    options
  );
}

function isRetryableConnectionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (/SMTP 认证失败|535|534/.test(msg)) return false;
  return /无法连接|超时|disconnected|ECONNRESET|ETIMEDOUT|TLS|提前关闭|意外关闭/i.test(msg);
}

export async function sendSmtpMail(options: SmtpSendOptions): Promise<void> {
  try {
    await sendSmtpMailOnce(options);
  } catch (firstErr) {
    if (!isRetryableConnectionError(firstErr)) {
      throw firstErr;
    }

    // For Gmail / standard implicit-TLS 465 hosts, proxy nodes frequently allow 587 STARTTLS even when 465 drops
    const canFallbackStartTls =
      options.secure && options.port === 465 && options.host.toLowerCase() === 'smtp.gmail.com';
    const retryOptions: SmtpSendOptions = canFallbackStartTls
      ? { ...options, port: 587, secure: false }
      : options;

    try {
      await sendSmtpMailOnce(retryOptions);
    } catch (secondErr) {
      // If 587 also failed, surface a clear actionable message
      throw secondErr instanceof Error ? secondErr : firstErr;
    }
  }
}
