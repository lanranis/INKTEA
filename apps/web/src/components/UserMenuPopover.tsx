import { useEffect, useRef, useState } from 'react';
import type { User } from '@mydaily/shared';
import { LogOut, MoreHorizontal, ShieldCheck, SlidersHorizontal, User as UserIcon } from 'lucide-react';
import { UserAvatar } from './UserAvatar';

interface UserMenuPopoverProps {
  user: User;
  variant?: 'default' | 'profile-more';
  onOpenProfile: () => void;
  onOpenEditProfile: () => void;
  onOpenAccountSecurity: () => void;
  onSignOut: () => void;
}

export function UserMenuPopover({
  user,
  variant = 'default',
  onOpenProfile,
  onOpenEditProfile,
  onOpenAccountSecurity,
  onSignOut
}: UserMenuPopoverProps) {
  const [open, setOpen] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmingSignOut(false);
      return;
    }
    const onDocMouseDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!confirmingSignOut) return;
    const id = window.setTimeout(() => setConfirmingSignOut(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmingSignOut]);

  const handleSignOutClick = () => {
    if (!confirmingSignOut) {
      setConfirmingSignOut(true);
      return;
    }
    setConfirmingSignOut(false);
    setOpen(false);
    onSignOut();
  };

  const subtitle = user.handle
    ? `@${user.handle}`
    : user.email || (user.hasWechatBound ? '已绑定微信小程序' : '本地体验空间账号');

  if (variant === 'profile-more') {
    return (
      <div ref={rootRef} className="relative inline-flex shrink-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="更多操作"
          title="更多操作"
          className={`p-1.5 rounded-full transition cursor-pointer ${
            open
              ? 'bg-[#EBEBEB] text-black'
              : 'text-[#777777] hover:text-black hover:bg-[#F5F5F5]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {open && (
          <div className="absolute right-0 top-full mt-2 z-40 w-[160px] rounded-2xl bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] p-1.5 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAccountSecurity();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#222222] hover:bg-[#F5F5F5] hover:text-black transition cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#777777]" />
              <span>账号安全</span>
            </button>
            <button
              type="button"
              onClick={handleSignOutClick}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                confirmingSignOut
                  ? 'bg-[#DC2626] text-white'
                  : 'text-[#DC2626] hover:bg-[#FEF2F2]'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{confirmingSignOut ? '确认退出？' : '退出账号'}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="个人账户信息"
        className={`inline-flex items-center gap-2 pl-1 pr-1 sm:pr-2.5 py-1 rounded-full text-xs transition cursor-pointer ${
          open ? 'bg-[#EBEBEB] text-black' : 'hover:bg-[#F5F5F5] text-[#333333]'
        }`}
      >
        <UserAvatar user={user} size="xs" />
        <span className="hidden sm:inline font-medium text-black max-w-[96px] truncate">
          {user.nickname}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 z-40 w-[220px] rounded-2xl bg-white shadow-[0_14px_38px_rgba(0,0,0,0.1)] ring-1 ring-black/[0.08] p-2">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <UserAvatar user={user} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-black truncate">
                {user.nickname}
              </div>
              <div className="text-[11px] text-[#888888] truncate">{subtitle}</div>
            </div>
          </div>

          <div className="my-1 border-t border-[#F0F0F0]" />

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenProfile();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#222222] hover:bg-[#F5F5F5] hover:text-black transition cursor-pointer"
          >
            <UserIcon className="w-3.5 h-3.5 text-[#777777]" />
            <span>个人主页</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenEditProfile();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#222222] hover:bg-[#F5F5F5] hover:text-black transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#777777]" />
            <span>编辑资料</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenAccountSecurity();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#222222] hover:bg-[#F5F5F5] hover:text-black transition cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#777777]" />
            <span>账号安全</span>
          </button>

          <div className="my-1 border-t border-[#F0F0F0]" />

          <button
            type="button"
            onClick={handleSignOutClick}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
              confirmingSignOut
                ? 'bg-[#DC2626] text-white'
                : 'text-[#DC2626] hover:bg-[#FEF2F2]'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{confirmingSignOut ? '确认退出？' : '退出账号'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
