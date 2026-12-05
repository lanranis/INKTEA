import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthProvidersInfo, QrLoginSession, User } from '@mydaily/shared';
import { ArrowLeft, Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { AuthBotanicalCanvas } from './AuthBotanicalCanvas';

interface AuthScreenProps {
  onAuthed: (token: string, user: User) => void;
  initialError?: string | null;
}

type AuthViewMode = 'otp' | 'phone' | 'password-login' | 'password-register' | 'reset' | 'qr';

function WeChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="#07C160" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path d="M9.5 4C5.36 4 2 6.86 2 10.38c0 1.98 1.07 3.75 2.74 4.92l-.68 2.06 2.38-1.2c.96.27 1.99.42 3.06.42.34 0 .67-.02 1-.05-.21-.6-.33-1.24-.33-1.91 0-3.38 3.13-6.12 7-6.12.24 0 .48.01.72.03C17.24 5.91 13.73 4 9.5 4zm-2.55 4.9a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9zm5.1 0a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9z" />
      <path d="M17.17 9.65c-3.22 0-5.83 2.2-5.83 4.92 0 2.71 2.61 4.91 5.83 4.91.77 0 1.5-.13 2.18-.36l1.86.94-.52-1.6c1.39-.93 2.31-2.32 2.31-3.89 0-2.72-2.61-4.92-5.83-4.92zm-1.96 4.02a.78.78 0 1 1 0-1.56.78.78 0 0 1 0 1.56zm3.92 0a.78.78 0 1 1 0-1.56.78.78 0 0 1 0 1.56z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/** 6-digit crisp OTP input with auto-advance, auto-focus, backspace, and paste support */
function OtpCodeBoxes({
  value,
  onChange,
  disabled,
  autoFocus
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputsRef.current[0]?.focus();
    }
  }, [autoFocus, disabled]);

  const setDigitAt = (index: number, char: string) => {
    const clean = char.replace(/\D/g, '');
    if (!clean) {
      const next = digits.map((d, i) => (i === index ? '' : d)).join('');
      onChange(next);
      return;
    }
    const chars = clean.slice(0, 6 - index).split('');
    const nextArr = [...digits];
    chars.forEach((c, offset) => {
      nextArr[index + offset] = c;
    });
    onChange(nextArr.join(''));
    const nextFocus = Math.min(5, index + chars.length);
    inputsRef.current[nextFocus]?.focus();
  };

  return (
    <div className="grid grid-cols-6 gap-2">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputsRef.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          value={digit}
          aria-label={`验证码第 ${idx + 1} 位`}
          onChange={(e) => setDigitAt(idx, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digit && idx > 0) {
              e.preventDefault();
              const nextArr = [...digits];
              nextArr[idx - 1] = '';
              onChange(nextArr.join(''));
              inputsRef.current[idx - 1]?.focus();
            } else if (e.key === 'ArrowLeft' && idx > 0) {
              inputsRef.current[idx - 1]?.focus();
            } else if (e.key === 'ArrowRight' && idx < 5) {
              inputsRef.current[idx + 1]?.focus();
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
            if (!pasted) return;
            e.preventDefault();
            onChange(pasted);
            inputsRef.current[Math.min(5, pasted.length)]?.focus();
          }}
          className="h-11 w-full rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-center text-base font-semibold tabular-nums text-[#101010] focus:outline-none transition disabled:opacity-50"
        />
      ))}
    </div>
  );
}

export function AuthScreen({ onAuthed, initialError }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthViewMode>('otp');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nickname, setNickname] = useState('');

  const [loading, setLoading] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [sentEmail, setSentEmail] = useState('');
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [infoNote, setInfoNote] = useState<string | null>(null);
  const lastAutoSubmittedCodeRef = useRef<string>('');

  const [providers, setProviders] = useState<AuthProvidersInfo>({
    emailDelivery: 'unconfigured',
    github: false,
    google: false,
    wechat: false
  });
  const [qrSession, setQrSession] = useState<QrLoginSession | null>(null);

  useEffect(() => {
    void api
      .getAuthProviders()
      .then(setProviders)
      .catch(() => {
        // default fallback
      });
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  // WeChat QR session polling when in 'qr' mode
  useEffect(() => {
    if (mode !== 'qr') return;
    let active = true;
    let timer: number | undefined;

    async function initQr() {
      try {
        setQrSession(null);
        const s = await api.createQrSession();
        if (!active) return;
        setQrSession(s);
        if (s.wxConfigured === false || !s.qrImageDataUrl) return;
        timer = window.setInterval(async () => {
          try {
            const polled = await api.pollQrSession(s.ticket);
            if (!active) return;
            setQrSession((prev) => ({
              ...polled,
              qrImageDataUrl: prev?.qrImageDataUrl ?? polled.qrImageDataUrl
            }));
            if (polled.status === 'confirmed' && polled.token && polled.user) {
              window.clearInterval(timer);
              onAuthed(polled.token, polled.user);
            } else if (polled.status === 'expired') {
              window.clearInterval(timer);
            }
          } catch {
            // ignore transient poll error
          }
        }, 1600);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : '小程序码生成失败');
      }
    }
    void initQr();

    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [mode, onAuthed]);

  const switchMode = (next: AuthViewMode) => {
    setMode(next);
    setError(null);
    setInfoNote(null);
    if (next === 'otp' || next === 'reset') {
      setOtpCode('');
      setCodeSent(false);
      setSentEmail('');
      setCooldown(0);
      lastAutoSubmittedCodeRef.current = '';
    }
  };

  const handleEmailChange = (nextValue: string) => {
    setEmail(nextValue);
    setError(null);
    if (codeSent && nextValue.trim().toLowerCase() !== sentEmail) {
      setCodeSent(false);
      setSentEmail('');
      setOtpCode('');
      setCooldown(0);
      setInfoNote(null);
      lastAutoSubmittedCodeRef.current = '';
    }
  };

  const handleSendCode = async (purpose: 'login' | 'reset') => {
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('请先输入有效的邮箱地址');
      return;
    }
    setSendingCode(true);
    setError(null);
    setInfoNote(null);
    try {
      const res = await api.sendEmailCode(clean, purpose);
      setCodeSent(true);
      setSentEmail(clean);
      setOtpCode('');
      lastAutoSubmittedCodeRef.current = '';
      setCooldown(res.cooldownSeconds || 60);
      setInfoNote(`验证码已发送至 ${clean}，10 分钟内有效（若未收到请检查垃圾邮件箱）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败');
    } finally {
      setSendingCode(false);
    }
  };

  const submitOtpVerification = useCallback(
    async (codeToVerify: string) => {
      const clean = email.trim().toLowerCase();
      if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        setError('请先输入有效的邮箱地址');
        return;
      }
      if (codeToVerify.length !== 6) {
        setError('请输入完整的 6 位验证码');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.verifyEmailCode(clean, codeToVerify);
        onAuthed(res.token, res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : '验证失败');
      } finally {
        setLoading(false);
      }
    },
    [email, onAuthed]
  );

  // Auto-submit once all 6 OTP digits are typed or pasted in passwordless login mode
  useEffect(() => {
    if (mode !== 'otp' || !codeSent || loading) return;
    if (otpCode.length === 6 && otpCode !== lastAutoSubmittedCodeRef.current) {
      lastAutoSubmittedCodeRef.current = otpCode;
      void submitOtpVerification(otpCode);
    }
  }, [mode, codeSent, loading, otpCode, submitOtpVerification]);

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeSent) {
      await handleSendCode('login');
      return;
    }
    await submitOtpVerification(otpCode);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'password-register'
          ? await api.register(email.trim(), password, nickname.trim())
          : await api.login(email.trim(), password);
      onAuthed(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeSent) {
      await handleSendCode('reset');
      return;
    }
    if (otpCode.length !== 6) {
      setError('请输入完整的 6 位验证码');
      return;
    }
    if (password.length < 6) {
      setError('新密码长度至少为 6 位');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.resetPassword(email.trim(), otpCode, password);
      onAuthed(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败');
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthClick = (provider: 'github' | 'google') => {
    setError(null);
    setInfoNote(null);
    const enabled = provider === 'github' ? providers.github : providers.google;
    if (!enabled) {
      const envHint =
        provider === 'github'
          ? 'GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET'
          : 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET';
      setInfoNote(
        `本地尚未配置 ${provider === 'github' ? 'GitHub' : 'Google'} OAuth 密钥（后端配置 ${envHint} 后即可一键跳转登录）`
      );
      return;
    }
    window.location.href = api.getOAuthStartUrl(provider);
  };

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = phone.replace(/\D/g, '');
    if (!/^1[3-9]\d{9}$/.test(clean)) {
      setError('请输入有效的 11 位中国大陆手机号');
      return;
    }
    setError(null);
    setInfoNote('本地尚未接入短信验证码通道，请先使用邮箱验证码或微信扫码登录');
  };

  const heading =
    mode === 'otp'
      ? { title: '登录', sub: '输入邮箱获取验证码，未注册将自动创建账号' }
      : mode === 'phone'
        ? { title: '手机号登录', sub: '输入手机号获取短信验证码，未注册将自动创建账号' }
        : mode === 'password-login'
          ? { title: '密码登录', sub: '使用已绑定的邮箱和密码继续' }
          : mode === 'password-register'
            ? { title: '创建账号', sub: '用邮箱和密码开启你的私密记录空间' }
            : mode === 'reset'
              ? { title: '重置密码', sub: '验证邮箱后设置新的登录密码' }
              : { title: '微信扫码登录', sub: '打开微信扫一扫，在小程序中确认登录' };

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#F8F6F0] text-[#101010] flex flex-col items-center justify-center px-5 py-10">
      {/* Sunlit Botanical Shadow & Breeze Canvas (Randomly cycles 4 tree species × crisp/soft on each visit) */}
      <AuthBotanicalCanvas />

      {/* Centered Floating Editorial Auth Stage */}
      <main className="relative z-10 w-full max-w-[404px] flex flex-col items-center">
        {/* Minimalist Brand Wordmark */}
        <div className="mb-7 text-center select-none">
          <span className="font-editorial text-[22px] font-bold tracking-[0.14em] text-black [text-shadow:0_2px_24px_rgba(255,255,255,0.78)]">
            INKTEA
          </span>
        </div>

        {/* Frosted Gallery Card (Fixed height keeps card rock-solid with zero jump across all auth modes) */}
        <div className="w-full min-h-[564px] rounded-[28px] bg-white/88 backdrop-blur-md px-7 py-7 sm:px-9 sm:py-8 shadow-[0_26px_76px_-18px_rgba(28,34,28,0.10),0_2px_12px_rgba(0,0,0,0.03)] ring-1 ring-white/90 flex flex-col">
          {/* View Heading (Reserved back-link slot keeps title y-position locked across all modes) */}
          <div className="shrink-0 space-y-1">
            <div className="h-5 flex items-center">
              {mode !== 'otp' && (
                <button
                  type="button"
                  onClick={() => switchMode('otp')}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[#888888] hover:text-black cursor-pointer transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>返回邮箱登录</span>
                </button>
              )}
            </div>
            <h1 className="text-[22px] font-bold tracking-tight text-black">{heading.title}</h1>
            <p className="text-xs text-[#888888]">{heading.sub}</p>
          </div>

          {/* Stable Middle Stage */}
          <div className="flex-1 flex flex-col justify-center py-4">

          {/* 1. Primary Flow: Passwordless Email 6-Digit OTP */}
          {mode === 'otp' && (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11.5px] text-[#666666] font-medium block">邮箱</label>
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    placeholder="name@example.com"
                    className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                  />
                  {codeSent && (
                    <button
                      type="button"
                      disabled={sendingCode || cooldown > 0 || !email.trim()}
                      onClick={() => void handleSendCode('login')}
                      className="h-11 px-3.5 rounded-xl bg-[#F5F5F5] hover:bg-[#EAEAEA] text-xs font-medium text-[#101010] whitespace-nowrap cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0 tabular-nums"
                    >
                      {sendingCode ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : cooldown > 0 ? (
                        `${cooldown}s`
                      ) : (
                        '重新发送'
                      )}
                    </button>
                  )}
                </div>
              </div>

              {codeSent && (
                <div className="space-y-2">
                  <label className="text-[11.5px] text-[#666666] font-medium block">6 位验证码</label>
                  <OtpCodeBoxes
                    value={otpCode}
                    onChange={(next) => {
                      setOtpCode(next);
                      setError(null);
                    }}
                    disabled={loading}
                    autoFocus
                  />
                </div>
              )}

              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              {infoNote && <div className="text-xs text-[#666666] leading-relaxed">{infoNote}</div>}

              {codeSent ? (
                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="w-full h-11 rounded-xl bg-black text-white text-sm font-medium hover:bg-[#222222] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>验证并进入</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={sendingCode || !email.trim()}
                  className="w-full h-11 rounded-xl bg-black text-white text-sm font-medium hover:bg-[#222222] transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  {sendingCode ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>发送登录验证码</span>
                  )}
                </button>
              )}

              <div className="flex items-center justify-between text-[11.5px] text-[#777777] pt-0.5">
                <button
                  type="button"
                  onClick={() => switchMode('password-login')}
                  className="hover:text-black cursor-pointer transition"
                >
                  使用密码登录
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('password-register')}
                  className="hover:text-black cursor-pointer transition"
                >
                  密码注册新账号
                </button>
              </div>
            </form>
          )}

          {/* 1b. Phone Number SMS Login */}
          {mode === 'phone' && (
            <form onSubmit={handlePhoneSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11.5px] text-[#666666] font-medium block">手机号</label>
                <div className="flex items-center h-11 rounded-xl bg-[#F5F5F5] focus-within:bg-white focus-within:ring-1 focus-within:ring-black transition overflow-hidden">
                  <span className="pl-3.5 pr-2.5 text-sm text-[#666666] font-medium tabular-nums select-none border-r border-[#E4E4E4]">
                    +86
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    autoFocus
                    maxLength={11}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 11));
                      setError(null);
                      setInfoNote(null);
                    }}
                    placeholder="请输入 11 位手机号"
                    className="flex-1 min-w-0 h-full px-3 bg-transparent text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              {infoNote && <div className="text-xs text-[#666666] leading-relaxed">{infoNote}</div>}

              <button
                type="submit"
                disabled={phone.length < 11}
                className="w-full h-11 rounded-xl bg-black text-white text-sm font-medium hover:bg-[#222222] transition flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <span>发送登录验证码</span>
              </button>
            </form>
          )}

          {/* 2. Email + Password Login / Register */}
          {(mode === 'password-login' || mode === 'password-register') && (
            <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
              {mode === 'password-register' && (
                <div className="space-y-1">
                  <label className="text-[11.5px] text-[#666666] font-medium block">昵称</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => {
                      setNickname(e.target.value);
                      setError(null);
                    }}
                    placeholder="怎么称呼你"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11.5px] text-[#666666] font-medium block">邮箱</label>
                <input
                  type="email"
                  required
                  autoFocus={mode === 'password-login'}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="name@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11.5px] text-[#666666] font-medium">密码</label>
                  {mode === 'password-login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-[11px] text-[#888888] hover:text-black cursor-pointer transition"
                    >
                      忘记密码？
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="至少 6 位密码"
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#999999] hover:text-black cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              {infoNote && <div className="text-xs text-[#666666] leading-relaxed">{infoNote}</div>}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-black text-white text-sm font-medium hover:bg-[#222222] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{mode === 'password-register' ? '注册并进入' : '登录'}</span>
              </button>

              <div className="flex items-center justify-between text-[11.5px] text-[#777777] pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    switchMode(mode === 'password-register' ? 'password-login' : 'password-register')
                  }
                  className="hover:text-black cursor-pointer transition"
                >
                  {mode === 'password-register' ? '已有账号？密码登录' : '没有账号？注册'}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('otp')}
                  className="hover:text-black cursor-pointer transition"
                >
                  改用验证码免密登录
                </button>
              </div>
            </form>
          )}

          {/* 3. Password Reset via Email OTP */}
          {mode === 'reset' && (
            <form onSubmit={handleResetSubmit} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-[11.5px] text-[#666666] font-medium block">注册邮箱</label>
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    placeholder="name@example.com"
                    className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                  />
                  <button
                    type={codeSent ? 'button' : 'submit'}
                    disabled={sendingCode || cooldown > 0 || !email.trim()}
                    onClick={codeSent ? () => void handleSendCode('reset') : undefined}
                    className="h-11 px-3.5 rounded-xl bg-[#F5F5F5] hover:bg-[#EAEAEA] text-xs font-medium text-[#101010] whitespace-nowrap cursor-pointer transition disabled:opacity-45 shrink-0 tabular-nums"
                  >
                    {sendingCode ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : cooldown > 0 ? (
                      `${cooldown}s`
                    ) : codeSent ? (
                      '重新发送'
                    ) : (
                      '发送验证码'
                    )}
                  </button>
                </div>
              </div>

              {codeSent && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[11.5px] text-[#666666] font-medium block">6 位验证码</label>
                    <OtpCodeBoxes
                      value={otpCode}
                      onChange={(next) => {
                        setOtpCode(next);
                        setError(null);
                      }}
                      disabled={loading}
                      autoFocus
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11.5px] text-[#666666] font-medium block">新密码</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setError(null);
                        }}
                        placeholder="设置至少 6 位新密码"
                        className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-sm text-[#101010] placeholder:text-[#A3A3A3] focus:outline-none transition"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#999999] hover:text-black cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              {infoNote && <div className="text-xs text-[#666666] leading-relaxed">{infoNote}</div>}

              {codeSent && (
                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6 || password.length < 6}
                  className="w-full h-11 rounded-xl bg-black text-white text-sm font-medium hover:bg-[#222222] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>重置密码并登录</span>
                </button>
              )}
            </form>
          )}

          {/* 4. WeChat Mini Program Code Scan Mode */}
          {mode === 'qr' && (
            <div className="py-2 flex flex-col items-center gap-3">
              {qrSession?.wxConfigured === false ? (
                <div className="py-5 px-2 text-center space-y-2.5">
                  <div className="w-11 h-11 mx-auto rounded-2xl bg-[#EFFAF3] flex items-center justify-center">
                    <WeChatIcon />
                  </div>
                  <p className="text-xs font-medium text-[#101010]">尚未配置微信小程序凭证</p>
                  <p className="text-[11px] text-[#777777] leading-relaxed">
                    在服务端 <code className="px-1 py-0.5 rounded bg-black/[0.05] text-[#222222]">apps/server/.env.local</code> 中填入
                    <code className="px-1 py-0.5 rounded bg-black/[0.05] text-[#222222] ml-0.5">WX_APPID</code> 与
                    <code className="px-1 py-0.5 rounded bg-black/[0.05] text-[#222222] ml-0.5">WX_SECRET</code>，重启后端即可生成真实微信扫一扫小程序码。
                  </p>
                </div>
              ) : qrSession?.errorHint ? (
                <div className="py-4 px-2 text-center space-y-2.5">
                  <p className="text-xs text-[#DC2626] leading-relaxed">{qrSession.errorHint}</p>
                  <button
                    type="button"
                    onClick={() => switchMode('qr')}
                    className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full bg-white ring-1 ring-black/10 text-[#101010] hover:bg-[#F5F5F5] cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>重试生成</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="p-2.5 bg-white rounded-2xl shadow-[0_6px_24px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.05]">
                    {qrSession?.qrImageDataUrl ? (
                      <img
                        src={qrSession.qrImageDataUrl}
                        alt="INKTEA 微信小程序码"
                        className="w-44 h-44 object-contain block rounded-xl"
                      />
                    ) : (
                      <div className="w-44 h-44 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 animate-spin text-[#999999]" />
                      </div>
                    )}
                  </div>
                  {qrSession?.status === 'expired' && (
                    <div className="flex flex-col items-center gap-2">
                      <p className="text-[11.5px] text-[#777777]">小程序码已过期，请刷新重试</p>
                      <button
                        type="button"
                        onClick={() => switchMode('qr')}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full bg-white ring-1 ring-black/10 text-[#101010] hover:bg-[#F5F5F5] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>刷新小程序码</span>
                      </button>
                    </div>
                  )}
                </>
              )}
              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
            </div>
          )}
          </div>

          {/* Persistent Bottom Quick-Login Cluster (Anchored identically across all modes) */}
          <div className="shrink-0 space-y-3 pt-1">
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-[#EFEFEF]" />
              <span className="text-[11px] text-[#AEAEAE] whitespace-nowrap">
                或使用以下方式继续
              </span>
              <div className="flex-1 h-px bg-[#EFEFEF]" />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => switchMode(mode === 'qr' ? 'otp' : 'qr')}
                className={`h-10 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-medium transition cursor-pointer ${
                  mode === 'qr'
                    ? 'border-black/25 bg-[#F5F5F5] text-black'
                    : 'border-[#EAEAEA] hover:border-[#CCCCCC] hover:bg-[#FAFAFA] text-[#222222]'
                }`}
              >
                <WeChatIcon />
                <span>微信登录</span>
              </button>
              <button
                type="button"
                onClick={() => handleOAuthClick('google')}
                className="h-10 rounded-xl border border-[#EAEAEA] hover:border-[#CCCCCC] hover:bg-[#FAFAFA] flex items-center justify-center gap-1.5 text-xs font-medium text-[#222222] transition cursor-pointer"
              >
                <GoogleIcon />
                <span>Google</span>
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
