import type { ReactNode } from 'react';

export type EmptyScene =
  | 'blank-journal'
  | 'search-empty'
  | 'profile-feed-empty'
  | 'day-blank'
  | 'stickers-empty'
  | 'quote-empty'
  | 'tag-empty'
  | 'map-empty';

interface EmptyStateProps {
  scene: EmptyScene;
  title: string;
  description?: string;
  size?: 'lg' | 'sm';
  action?: ReactNode;
  className?: string;
}

const SCENE_ILLUSTRATIONS: Record<EmptyScene, string> = {
  'blank-journal': '/illustrations/empty-blank-journal.png',
  'search-empty': '/illustrations/empty-search-empty.png',
  'profile-feed-empty': '/illustrations/empty-profile-feed-empty.png',
  'day-blank': '/illustrations/empty-day-blank.png',
  'stickers-empty': '/illustrations/empty-stickers-empty.png',
  'quote-empty': '/illustrations/empty-quote-empty.png',
  'tag-empty': '/illustrations/empty-tag-empty.png',
  'map-empty': '/illustrations/empty-map-empty.png'
};

export function EmptyState({
  scene,
  title,
  description,
  size = 'lg',
  action,
  className = ''
}: EmptyStateProps) {
  const dimClass = size === 'lg' ? 'w-[164px] h-[123px]' : 'w-[88px] h-[66px]';
  const illustration = (
    <img
      src={SCENE_ILLUSTRATIONS[scene]}
      alt=""
      draggable={false}
      className={`${dimClass} object-contain select-none pointer-events-none mix-blend-multiply`}
    />
  );

  if (size === 'sm') {
    return (
      <div className={`py-4 px-3 flex flex-col items-center text-center gap-1.5 ${className}`}>
        {illustration}
        <p className="text-xs font-medium text-[#444444]">{title}</p>
        {description && (
          <p className="text-[11px] text-[#999999] leading-relaxed max-w-[220px]">{description}</p>
        )}
        {action && <div className="pt-1">{action}</div>}
      </div>
    );
  }

  return (
    <div className={`py-16 sm:py-20 px-4 flex flex-col items-center text-center ${className}`}>
      {illustration}
      <p className="mt-3 font-editorial text-[15.5px] font-medium text-[#262626] tracking-tight">
        {title}
      </p>
      {description && (
        <p className="mt-1.5 text-xs text-[#8E8E93] leading-relaxed max-w-[300px]">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
