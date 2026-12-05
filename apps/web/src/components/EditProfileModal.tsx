import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_AVATAR_PRESETS,
  getFallbackDefaultAvatarUrl,
  isValidDefaultAvatarUrl,
  type ProfileLayoutAlign,
  type UpdateProfileInput,
  type User
} from '@mydaily/shared';
import {
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Shuffle,
  Smile,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { runAutoSubjectCutout } from '../lib/ai-cutout';
import { loadImage, readFileAsDataUrl } from '../lib/sticker-renderer';
import { detectImageTransparency, getTightStickerUrl } from '../lib/tight-sticker';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface EditProfileModalProps {
  user: User;
  onClose: () => void;
  onSave: (patch: UpdateProfileInput) => Promise<void>;
}

const QUICK_STATUSES = [
  '☕ 秋日手冲与胶片散步中',
  '🎧 戴着耳机慢走放空',
  '📷 收集路过的光影与小物件',
  '📖 窝在窗边翻闲书'
];

const PREVIEW_BOX_PX = 72;

async function renderFramedAvatarDataUrl(
  src: string,
  zoom: number,
  panX: number,
  panY: number,
  preserveAlpha: boolean
): Promise<string> {
  const img = await loadImage(src);
  const OUT = 512;
  const W = img.naturalWidth || OUT;
  const H = img.naturalHeight || OUT;

  const canvas = document.createElement('canvas');
  canvas.width = OUT;
  canvas.height = OUT;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.beginPath();
  ctx.arc(OUT / 2, OUT / 2, OUT / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (!preserveAlpha) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, OUT, OUT);
  } else {
    ctx.clearRect(0, 0, OUT, OUT);
  }

  const baseScale = preserveAlpha
    ? Math.min(OUT / W, OUT / H)
    : Math.max(OUT / W, OUT / H);
  const drawW = W * baseScale * zoom;
  const drawH = H * baseScale * zoom;
  const ratio = OUT / PREVIEW_BOX_PX;
  const dx = (OUT - drawW) / 2 + panX * ratio;
  const dy = (OUT - drawH) / 2 + panY * ratio;

  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
  return preserveAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
}

export function EditProfileModal({ user, onClose, onSave }: EditProfileModalProps) {
  useBodyScrollLock(true);
  const [nickname, setNickname] = useState(user.nickname);
  const [handle, setHandle] = useState(user.handle ?? '');
  const [statusText, setStatusText] = useState(user.statusText ?? '');
  const [bio, setBio] = useState(user.bio ?? '');
  const [profileAlign, setProfileAlign] = useState<ProfileLayoutAlign>(user.profileAlign ?? 'left');

  // undefined = keep existing, null = clear to fallback preset, string = new dataUrl
  const [avatarPatch, setAvatarPatch] = useState<string | null | undefined>(undefined);
  const [selectedPresetUrl, setSelectedPresetUrl] = useState<string | null>(
    isValidDefaultAvatarUrl(user.avatarUrl) ? user.avatarUrl : null
  );
  const [showPresetGallery, setShowPresetGallery] = useState(false);
  const [rawSourceDataUrl, setRawSourceDataUrl] = useState<string | null>(null);
  const [previewHasAlpha, setPreviewHasAlpha] = useState(false);

  // Zoom & gentle drag-reframe state (works for custom uploaded avatars)
  const [avatarZoom, setAvatarZoom] = useState(1);
  const [avatarPan, setAvatarPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [cuttingAvatar, setCuttingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const fallbackAvatarUrl = getFallbackDefaultAvatarUrl(nickname || user.nickname || 'U');
  const previewAvatarUrl =
    avatarPatch !== undefined
      ? avatarPatch
      : selectedPresetUrl ?? user.avatarUrl ?? fallbackAvatarUrl;
  const isShowingPreset = isValidDefaultAvatarUrl(previewAvatarUrl);

  useEffect(() => {
    if (!previewAvatarUrl || isShowingPreset) {
      setPreviewHasAlpha(false);
      return;
    }
    let alive = true;
    void detectImageTransparency(previewAvatarUrl).then((transparent) => {
      if (alive) setPreviewHasAlpha(transparent);
    });
    return () => {
      alive = false;
    };
  }, [previewAvatarUrl, isShowingPreset]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const limit = Math.max(24, PREVIEW_BOX_PX * 0.55 * avatarZoom);
      const nx = Math.max(-limit, Math.min(limit, d.origX + (e.clientX - d.startX)));
      const ny = Math.max(-limit, Math.min(limit, d.origY + (e.clientY - d.startY)));
      setAvatarPan({ x: Math.round(nx), y: Math.round(ny) });
    };
    const onPointerUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [avatarZoom]);

  const resetAvatarTransform = () => {
    setAvatarZoom(1);
    setAvatarPan({ x: 0, y: 0 });
  };

  const handleChooseFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const { dataUrl } = await readFileAsDataUrl(file, 640);
      setRawSourceDataUrl(dataUrl);
      setAvatarPatch(dataUrl);
      resetAvatarTransform();
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取头像图片失败');
    }
  };

  const handleMakeStickerAvatar = async () => {
    const src = rawSourceDataUrl || previewAvatarUrl;
    if (!src || cuttingAvatar) return;
    setCuttingAvatar(true);
    setError(null);
    try {
      const out = await runAutoSubjectCutout(src, 'fast_local');
      const tightSticker = await getTightStickerUrl(
        out.assets.stickerDataUrl,
        out.assets.subjectBbox
      );
      setAvatarPatch(tightSticker);
      resetAvatarTransform();
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成贴纸头像失败');
    } finally {
      setCuttingAvatar(false);
    }
  };

  const hasTransformChanges = avatarZoom !== 1 || avatarPan.x !== 0 || avatarPan.y !== 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim() || saving) {
      if (!nickname.trim()) setError('昵称不能为空');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let finalAvatarDataUrl: string | null | undefined = avatarPatch;
      let finalPresetUrl: string | null | undefined = undefined;

      if (isShowingPreset) {
        finalAvatarDataUrl = undefined;
        if (previewAvatarUrl !== user.avatarUrl) {
          finalPresetUrl = previewAvatarUrl;
        }
      } else if (previewAvatarUrl && (avatarPatch !== undefined || hasTransformChanges)) {
        if (hasTransformChanges) {
          finalAvatarDataUrl = await renderFramedAvatarDataUrl(
            previewAvatarUrl,
            avatarZoom,
            avatarPan.x,
            avatarPan.y,
            previewHasAlpha
          );
        }
      }

      await onSave({
        nickname: nickname.trim(),
        handle: handle.trim() ? handle.trim().replace(/^@+/, '') : null,
        statusText: statusText.trim() || null,
        bio: bio.trim() || null,
        profileAlign,
        ...(finalAvatarDataUrl !== undefined ? { avatarDataUrl: finalAvatarDataUrl } : {}),
        ...(finalPresetUrl !== undefined ? { avatarPresetUrl: finalPresetUrl } : {})
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存资料失败');
    } finally {
      setSaving(false);
    }
  };

  const initial = (nickname || user.nickname || 'U').slice(0, 1).toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overscroll-none"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[432px] rounded-2xl bg-white shadow-2xl ring-1 ring-black/[0.08] overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-3.5 border-b border-[#F0F0F0] flex items-center justify-between">
          <h3 className="text-[14.5px] font-semibold text-black">编辑个人资料</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#888888] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto overscroll-contain text-xs">
          {/* Avatar Studio Row with Live Zoom & Drag Framing */}
          <div className="p-3 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-3">
            <div className="flex items-center gap-3.5">
              {/* Interactive Live Avatar Preview */}
              {previewAvatarUrl ? (
                <div
                  onPointerDown={(e) => {
                    e.preventDefault();
                    dragRef.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: avatarPan.x,
                      origY: avatarPan.y
                    };
                  }}
                  title="可拖动调整构图位置"
                  style={{ width: `${PREVIEW_BOX_PX}px`, height: `${PREVIEW_BOX_PX}px` }}
                  className={`relative shrink-0 rounded-full overflow-hidden select-none cursor-grab active:cursor-grabbing flex items-center justify-center ${
                    previewHasAlpha
                      ? 'bg-transparent ring-1 ring-dashed ring-black/15'
                      : 'bg-[#F5F5F5] ring-1 ring-black/[0.07]'
                  }`}
                >
                  <img
                    src={previewAvatarUrl}
                    alt={nickname || user.nickname}
                    draggable={false}
                    style={{
                      transform: `translate(${avatarPan.x}px, ${avatarPan.y}px) scale(${avatarZoom})`
                    }}
                    className={`w-full h-full pointer-events-none select-none ${
                      previewHasAlpha ? 'object-contain' : 'object-cover'
                    }`}
                  />
                </div>
              ) : (
                <span
                  style={{ width: `${PREVIEW_BOX_PX}px`, height: `${PREVIEW_BOX_PX}px` }}
                  className="inline-flex items-center justify-center rounded-full bg-black text-white text-xl font-semibold shrink-0 select-none"
                >
                  {initial}
                </span>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="font-medium text-black">个人头像</div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleChooseFile(e)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white ring-1 ring-black/10 text-[#222222] hover:text-black cursor-pointer transition"
                  >
                    <ImagePlus className="w-3 h-3" />
                    <span>上传图片</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPresetGallery((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ring-1 transition cursor-pointer ${
                      showPresetGallery
                        ? 'bg-black text-white ring-black'
                        : 'bg-white ring-black/10 text-[#222222] hover:text-black'
                    }`}
                  >
                    <Smile className="w-3 h-3" />
                    <span>插画头像</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const pool = DEFAULT_AVATAR_PRESETS.filter((p) => p.url !== previewAvatarUrl);
                      const picked = pool[Math.floor(Math.random() * pool.length)] ?? DEFAULT_AVATAR_PRESETS[0];
                      setAvatarPatch(undefined);
                      setRawSourceDataUrl(null);
                      setSelectedPresetUrl(picked.url);
                      resetAvatarTransform();
                    }}
                    title="随机换一张黑白插画头像"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F5F5F5] hover:bg-[#EAEAEA] text-[#555555] hover:text-black cursor-pointer transition"
                  >
                    <Shuffle className="w-3 h-3" />
                    <span>随机</span>
                  </button>

                  {previewAvatarUrl && !isShowingPreset && (
                    <button
                      type="button"
                      disabled={cuttingAvatar}
                      onClick={() => void handleMakeStickerAvatar()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black text-white hover:bg-[#262626] cursor-pointer transition disabled:opacity-50"
                    >
                      {cuttingAvatar ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>抠成白边贴纸</span>
                    </button>
                  )}

                  {previewAvatarUrl && !isShowingPreset && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawSourceDataUrl(null);
                        setAvatarPatch(null);
                        resetAvatarTransform();
                      }}
                      title="恢复默认首字母头像"
                      className="p-1 rounded-lg text-[#888888] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 18 Monochrome Hand-Drawn Default Avatar Picker */}
            {showPresetGallery && (
              <div className="pt-2.5 border-t border-[#F0F0F0] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#888888]">
                  <span>黑白简笔画头像（{DEFAULT_AVATAR_PRESETS.length} 款）</span>
                  <button
                    type="button"
                    onClick={() => setShowPresetGallery(false)}
                    className="text-[#777777] hover:text-black cursor-pointer"
                  >
                    收起
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-2 max-h-[188px] overflow-y-auto overscroll-contain p-0.5">
                  {DEFAULT_AVATAR_PRESETS.map((preset) => {
                    const active = previewAvatarUrl === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        aria-label={preset.label}
                        onClick={() => {
                          setAvatarPatch(undefined);
                          setRawSourceDataUrl(null);
                          setSelectedPresetUrl(preset.url);
                          resetAvatarTransform();
                        }}
                        className={`aspect-square rounded-full overflow-hidden bg-white transition cursor-pointer ${
                          active
                            ? 'ring-2 ring-black ring-offset-2 scale-[1.03]'
                            : 'ring-1 ring-black/[0.09] hover:ring-black/40 hover:scale-105'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          draggable={false}
                          className="w-full h-full object-cover select-none"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Zoom Controls for Custom Uploaded Image */}
            {previewAvatarUrl && !isShowingPreset && (
              <div className="flex items-center gap-2 pt-2 border-t border-[#F2F2F2]">
                <span className="text-[11px] text-[#777777] shrink-0">缩放</span>
                <button
                  type="button"
                  title="缩小"
                  onClick={() =>
                    setAvatarZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))
                  }
                  className="p-1 rounded-md text-[#666666] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="range"
                  min={0.7}
                  max={2.4}
                  step={0.05}
                  value={avatarZoom}
                  onChange={(e) => setAvatarZoom(Number(e.target.value))}
                  className="flex-1 h-1 accent-black cursor-pointer"
                />
                <button
                  type="button"
                  title="放大"
                  onClick={() =>
                    setAvatarZoom((z) => Math.min(2.4, Number((z + 0.1).toFixed(2))))
                  }
                  className="p-1 rounded-md text-[#666666] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <span className="text-[11px] text-[#888888] tabular-nums w-9 text-right shrink-0">
                  {Math.round(avatarZoom * 100)}%
                </span>
                {hasTransformChanges && (
                  <button
                    type="button"
                    onClick={resetAvatarTransform}
                    title="重置缩放与位置"
                    className="p-1 rounded-md text-[#777777] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Nickname & @Handle */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[#777777] block">昵称</label>
              <input
                type="text"
                maxLength={24}
                required
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="你的昵称"
                className="w-full px-3 py-2 rounded-xl bg-[#F5F5F5] focus:bg-white border border-transparent focus:border-black text-[#101010] focus:outline-none transition"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[#777777] block">专属标识 (@ID)</label>
              <div className="flex items-center px-3 py-2 rounded-xl bg-[#F5F5F5] focus-within:bg-white border border-transparent focus-within:border-black transition">
                <span className="text-[#999999] font-mono mr-0.5">@</span>
                <input
                  type="text"
                  maxLength={24}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.replace(/^@+/, ''))}
                  placeholder="lanran"
                  className="w-full bg-transparent text-[#101010] font-mono focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Mood Status Pill */}
          <div className="space-y-1.5">
            <label className="text-[#777777] block">当下状态胶囊（选填）</label>
            <input
              type="text"
              maxLength={36}
              value={statusText}
              onChange={(e) => setStatusText(e.target.value)}
              placeholder="例如：☕ 秋日手冲与胶片散步中"
              className="w-full px-3 py-2 rounded-xl bg-[#F5F5F5] focus:bg-white border border-transparent focus:border-black text-[#101010] focus:outline-none transition"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {QUICK_STATUSES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setStatusText(preset)}
                  className="px-2 py-0.5 rounded-full bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[11px] text-[#555555] hover:text-black cursor-pointer transition"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Bio */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[#777777]">
              <label>个性签名 Bio</label>
              <span className="tabular-nums text-[11px] text-[#999999]">{bio.length}/160</span>
            </div>
            <textarea
              rows={3}
              maxLength={160}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="写一句关于自己的话，贴纸可以自由贴在签名四周或底下..."
              className="w-full resize-none px-3 py-2 rounded-xl bg-[#F5F5F5] focus:bg-white border border-transparent focus:border-black text-[#101010] leading-relaxed focus:outline-none transition"
            />
          </div>

          {/* Profile Canvas Alignment */}
          <div className="space-y-1.5">
            <label className="text-[#777777] block">扉页留白构图</label>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F5F5F5]">
              <button
                type="button"
                onClick={() => setProfileAlign('left')}
                className={`py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  profileAlign === 'left'
                    ? 'bg-white text-black shadow-2xs'
                    : 'text-[#777777] hover:text-black'
                }`}
              >
                左文右空（非对称留白）
              </button>
              <button
                type="button"
                onClick={() => setProfileAlign('center')}
                className={`py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  profileAlign === 'center'
                    ? 'bg-white text-black shadow-2xs'
                    : 'text-[#777777] hover:text-black'
                }`}
              >
                居中扉页（环绕杂志感）
              </button>
            </div>
          </div>

          {error && <div className="text-[#DC2626]">{error}</div>}
        </div>

        <div className="px-5 py-3 border-t border-[#F0F0F0] flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs text-[#666666] hover:bg-[#F5F5F5] cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-black text-white text-xs font-medium hover:bg-[#262626] disabled:opacity-50 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>保存资料</span>
          </button>
        </div>
      </form>
    </div>
  );
}
