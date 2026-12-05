import { useEffect, useState } from 'react';
import {
  getFallbackDefaultAvatarUrl,
  isValidDefaultAvatarUrl,
  type User
} from '@mydaily/shared';
import { detectImageTransparency } from '../lib/tight-sticker';

interface UserAvatarProps {
  user: Pick<User, 'nickname' | 'avatarUrl'>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10.5px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-16 h-16 text-xl'
};

export function UserAvatar({ user, size = 'md', className = '' }: UserAvatarProps) {
  const dim = SIZE_CLASSES[size];
  const effectiveUrl = user.avatarUrl || getFallbackDefaultAvatarUrl(user.nickname || 'U');
  const isPreset = isValidDefaultAvatarUrl(effectiveUrl);
  const [hasAlpha, setHasAlpha] = useState(false);

  useEffect(() => {
    if (!user.avatarUrl || isPreset) {
      setHasAlpha(false);
      return;
    }
    let alive = true;
    void detectImageTransparency(user.avatarUrl).then((transparent) => {
      if (alive) setHasAlpha(transparent);
    });
    return () => {
      alive = false;
    };
  }, [user.avatarUrl, isPreset]);

  if (isPreset) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full bg-white ring-1 ring-black/[0.08] overflow-hidden shrink-0 ${dim} ${className}`}
      >
        <img
          src={effectiveUrl}
          alt={user.nickname}
          draggable={false}
          className="w-full h-full object-cover select-none"
        />
      </span>
    );
  }

  if (hasAlpha) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full bg-transparent overflow-hidden shrink-0 ${dim} ${className}`}
      >
        <img
          src={effectiveUrl}
          alt={user.nickname}
          draggable={false}
          className="w-full h-full object-contain select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-[#F5F5F5] ring-1 ring-black/[0.07] overflow-hidden shrink-0 ${dim} ${className}`}
    >
      <img
        src={effectiveUrl}
        alt={user.nickname}
        draggable={false}
        className="w-full h-full object-cover select-none"
      />
    </span>
  );
}
