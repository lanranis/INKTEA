import { useEffect, useRef, useState } from 'react';
import {
  getFallbackDefaultAvatarUrl,
  isValidDefaultAvatarUrl,
  type ProfileStickerPlacement,
  type StickerVaultItem,
  type User,
} from '@mydaily/shared';
import { Download, Loader2, X } from 'lucide-react';
import { loadImage } from '../lib/sticker-renderer';
import { detectImageTransparency, getTightStickerUrl } from '../lib/tight-sticker';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ProfileShareModalProps {
  user: User;
  stickers: StickerVaultItem[];
  onClose: () => void;
  onDownloaded?: () => void;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const ch of paragraph) {
      const candidate = line + ch;
      if (ctx.measureText(candidate).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = ch;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function ProfileShareModal({ user, stickers, onClose, onDownloaded }: ProfileShareModalProps) {
  useBodyScrollLock(true);
  const [rendering, setRendering] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function renderCard() {
      setRendering(true);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = 1080;
      const H = 640;
      canvas.width = W;
      canvas.height = H;

      // Pure white background + ultra-subtle outer frame
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#EFEFEF';
      ctx.lineWidth = 2;
      roundRect(ctx, 24, 24, W - 48, H - 48, 28);
      ctx.stroke();

      // Stage area inside card matching the live profile canvas proportions
      const stageX = 48;
      const stageY = 44;
      const stageW = W - 96;
      const stageH = H - 128;

      const byMediaId = new Map(stickers.map((s) => [s.mediaId, s]));

      // Layer 1 (Bottom): Placed Die-Cut Stickers
      const placements: ProfileStickerPlacement[] = user.profileStickers ?? [];
      for (const p of placements) {
        const meta = byMediaId.get(p.mediaId);
        if (!meta) continue;
        try {
          const tightUrl = await getTightStickerUrl(meta.stickerUrl, meta.subjectBbox);
          const img = await loadImage(tightUrl);
          const baseBox = 148;
          const drawSize = baseBox * (p.scale ?? 1);
          const cx = stageX + (p.xPct / 100) * stageW + baseBox / 2;
          const cy = stageY + (p.yPct / 100) * stageH + baseBox / 2;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate((p.rot * Math.PI) / 180);
          ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          ctx.restore();
        } catch {
          // Ignore broken image
        }
      }

      // Layer 2 (Top): Avatar + Personal Copy with soft white legibility halo
      const isCenter = user.profileAlign === 'center';
      const contentX = isCenter ? W / 2 : 112;
      let curY = isCenter ? 168 : 196;

      // Draw Avatar (floating without circle/gray fill when image has transparent background)
      const avatarSize = 84;
      const avatarX = isCenter ? contentX - avatarSize / 2 : contentX;
      const avatarY = isCenter ? curY - 40 : curY - 12;
      const avatarHasAlpha = user.avatarUrl
        ? await detectImageTransparency(user.avatarUrl)
        : false;

      const effectiveAvatarUrl =
        user.avatarUrl || getFallbackDefaultAvatarUrl(user.nickname || 'U');
      const isPresetAvatar = isValidDefaultAvatarUrl(effectiveAvatarUrl);

      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.closePath();
      if (!isPresetAvatar && user.avatarUrl && avatarHasAlpha) {
        ctx.clip();
        try {
          const avImg = await loadImage(effectiveAvatarUrl);
          ctx.drawImage(avImg, avatarX, avatarY, avatarSize, avatarSize);
        } catch {
          // ignore
        }
      } else {
        ctx.fillStyle = isPresetAvatar ? '#FFFFFF' : '#F5F5F5';
        ctx.fill();
        ctx.clip();

        try {
          const avImg = await loadImage(effectiveAvatarUrl);
          ctx.drawImage(avImg, avatarX, avatarY, avatarSize, avatarSize);
        } catch {
          ctx.fillStyle = '#000000';
          ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '700 34px -apple-system, "PingFang SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            (user.nickname || 'U').slice(0, 1).toUpperCase(),
            avatarX + avatarSize / 2,
            avatarY + avatarSize / 2 + 2
          );
        }
      }
      ctx.restore();

      const drawHaloText = (
        text: string,
        x: number,
        y: number,
        font: string,
        color: string,
        align: CanvasTextAlign
      ) => {
        ctx.save();
        ctx.font = font;
        ctx.textAlign = align;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255,255,255,0.96)';
        ctx.lineWidth = 10;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
        ctx.restore();
      };

      if (isCenter) {
        curY = avatarY + avatarSize + 44;
        drawHaloText(
          user.nickname,
          contentX,
          curY,
          '700 38px -apple-system, "PingFang SC", sans-serif',
          '#000000',
          'center'
        );

        if (user.handle) {
          curY += 30;
          drawHaloText(
            `@${user.handle}`,
            contentX,
            curY,
            '400 20px ui-monospace, SFMono-Regular, monospace',
            '#777777',
            'center'
          );
        }

        if (user.statusText) {
          curY += 38;
          ctx.font = '500 19px -apple-system, "PingFang SC", sans-serif';
          const pillW = ctx.measureText(user.statusText).width + 36;
          roundRect(ctx, contentX - pillW / 2, curY - 23, pillW, 34, 17);
          ctx.fillStyle = 'rgba(245,245,245,0.95)';
          ctx.fill();
          ctx.fillStyle = '#222222';
          ctx.textAlign = 'center';
          ctx.fillText(user.statusText, contentX, curY);
        }

        const effectiveBio = user.bio || '在 INKTEA 收集路过的光影与日常';
        const bioColor = user.bio ? '#141414' : '#888888';
        curY += 48;
        ctx.font = '400 23px -apple-system, "PingFang SC", sans-serif';
        const bioLines = wrapCanvasText(ctx, effectiveBio, 540).slice(0, 3);
        for (const line of bioLines) {
          drawHaloText(
            line,
            contentX,
            curY,
            '400 23px -apple-system, "PingFang SC", sans-serif',
            bioColor,
            'center'
          );
          curY += 36;
        }
      } else {
        const nameX = avatarX + avatarSize + 24;
        const nameY = avatarY + 34;
        drawHaloText(
          user.nickname,
          nameX,
          nameY,
          '700 38px -apple-system, "PingFang SC", sans-serif',
          '#000000',
          'left'
        );

        if (user.handle) {
          ctx.font = '700 38px -apple-system, "PingFang SC", sans-serif';
          const nw = ctx.measureText(user.nickname).width;
          drawHaloText(
            `@${user.handle}`,
            nameX + nw + 14,
            nameY - 2,
            '400 20px ui-monospace, SFMono-Regular, monospace',
            '#777777',
            'left'
          );
        }

        if (user.statusText) {
          ctx.font = '500 18px -apple-system, "PingFang SC", sans-serif';
          const pillW = ctx.measureText(user.statusText).width + 32;
          roundRect(ctx, nameX, avatarY + 48, pillW, 32, 16);
          ctx.fillStyle = 'rgba(245,245,245,0.95)';
          ctx.fill();
          ctx.fillStyle = '#222222';
          ctx.textAlign = 'left';
          ctx.fillText(user.statusText, nameX + 16, avatarY + 70);
        }

        const effectiveBio = user.bio || '在 INKTEA 收集路过的光影与日常';
        const bioColor = user.bio ? '#141414' : '#888888';
        let bioY = avatarY + avatarSize + 48;
        ctx.font = '400 23px -apple-system, "PingFang SC", sans-serif';
        const bioLines = wrapCanvasText(ctx, effectiveBio, 500).slice(0, 3);
        for (const line of bioLines) {
          drawHaloText(
            line,
            contentX,
            bioY,
            '400 23px -apple-system, "PingFang SC", sans-serif',
            bioColor,
            'left'
          );
          bioY += 36;
        }
      }

      // Minimalist Footer
      ctx.fillStyle = '#101010';
      ctx.font = '700 20px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('INKTEA', 72, H - 52);

      ctx.fillStyle = '#999999';
      ctx.font = '400 17px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(
        user.handle ? `@${user.handle}` : user.nickname,
        W - 72,
        H - 52
      );

      if (!cancelled) {
        setPreviewUrl(canvas.toDataURL('image/png'));
        setRendering(false);
      }
    }

    void renderCard();
    return () => {
      cancelled = true;
    };
  }, [user, stickers]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = `INKTEA-${user.handle || user.nickname}-profile.png`;
    a.click();
    onDownloaded?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overscroll-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[600px] max-h-[90vh] rounded-2xl bg-white border border-[#EAEAEA] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#F0F0F0] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-black">导出个人主页贴纸名片</h3>
            <p className="text-[11px] text-[#888888]">纯净无按钮画布，完整保留你的贴纸摆位与个性签名</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#888888] hover:text-black hover:bg-[#F5F5F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 bg-[#F5F5F5] flex items-center justify-center min-h-[260px] overflow-y-auto overscroll-contain">
          <canvas ref={canvasRef} className="hidden" />
          {rendering || !previewUrl ? (
            <div className="flex items-center gap-2 text-xs text-[#888888]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在生成个人名片...</span>
            </div>
          ) : (
            <img
              src={previewUrl}
              alt="个人主页名片预览"
              className="w-full h-auto rounded-xl shadow-md border border-black/5"
            />
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#F0F0F0] flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs text-[#666666] hover:bg-[#F5F5F5] cursor-pointer"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={!previewUrl || rendering}
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-black text-white text-xs font-medium hover:bg-[#262626] disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>保存高清名片 PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
