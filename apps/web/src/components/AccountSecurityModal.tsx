import { useState } from 'react';
import type { User } from '@mydaily/shared';
import { Eye, EyeOff, Loader2, ShieldCheck, X } from 'lucide-react';
import { api } from '../lib/api';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface AccountSecurityModalProps {
  user: User;
  onClose: () => void;
  onUpdated: (user: User) => void;
}

export function AccountSecurityModal({ user, onClose, onUpdated }: AccountSecurityModalProps) {
  useBodyScrollLock(true);
  const hasPassword = Boolean(user.hasPassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('新密码长度至少为 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    setSaving(true);
    try {
      const { user: updated } = await api.changePassword({
        currentPassword: hasPassword ? currentPassword : undefined,
        newPassword
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新密码失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="账号安全"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs flex items-center justify-center p-4 overscroll-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] max-h-[90vh] flex flex-col rounded-3xl bg-white text-[#101010] shadow-[0_24px_80px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.06] overflow-hidden"
      >
        <div className="px-5 pt-5 pb-3.5 border-b border-[#F0F0F0] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-black" />
            <h2 className="text-[15px] font-bold text-black">账号安全</h2>
          </div>
          <button
            type="button"
            aria-label="关闭账号安全"
            onClick={onClose}
            className="p-1 rounded-full text-[#888888] hover:text-black hover:bg-[#F5F5F5] cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto overscroll-contain">
          <div className="rounded-2xl bg-[#FAFAFA] px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="text-[#888888]">当前邮箱</span>
            <span className="font-medium text-[#101010] truncate max-w-[220px]">
              {user.email || '未绑定邮箱'}
            </span>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-semibold text-black">
              {hasPassword ? '修改登录密码' : '设置登录密码'}
            </div>

            {hasPassword && (
              <div className="space-y-1">
                <label className="text-[11px] text-[#777777] block">当前密码</label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="请输入当前密码"
                  className="w-full h-10 px-3 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-xs text-[#101010] focus:outline-none transition"
                />
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-[#777777]">新密码</label>
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#888888] hover:text-black cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showPwd ? '隐藏' : '显示'}</span>
                </button>
              </div>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="至少 6 位新密码"
                className="w-full h-10 px-3 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-xs text-[#101010] focus:outline-none transition"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[#777777] block">确认新密码</label>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入新密码"
                className="w-full h-10 px-3 rounded-xl bg-[#F5F5F5] focus:bg-white focus:ring-1 focus:ring-black text-xs text-[#101010] focus:outline-none transition"
              />
            </div>
          </div>

          {error && <div className="text-xs text-[#DC2626]">{error}</div>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-full text-xs text-[#666666] hover:text-black hover:bg-[#F5F5F5] cursor-pointer transition"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-full bg-black text-white text-xs font-medium hover:bg-[#222222] transition flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>保存密码</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
