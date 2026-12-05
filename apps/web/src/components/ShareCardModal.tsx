import { useEffect, useRef, useState } from 'react';
import { getPaletteColor } from '@mydaily/design-tokens';
import { buildInkCellModel, renderInkCellPixels } from '@mydaily/ink-engine';
import {
  buildMonthCalendar,
  type Entry,
  type HeatmapDaySummary,
  type Tag
} from '@mydaily/shared';
import { Download, Loader2, X } from 'lucide-react';
import { loadImage } from '../lib/sticker-renderer';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

type ShareMode =
  | { type: 'entry'; entry: Entry }
  | {
      type: 'monthly';
      year: number;
      monthIndex0: number;
      days: HeatmapDaySummary[];
      tags: Tag[];
      nickname: string;
    };

interface ShareCardModalProps {
  mode: ShareMode;
  onClose: () => void;
  onDownloaded?: () => void;
}

const CN_MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];

function roundRectPath(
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

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = dw / Math.max(1, dh);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const ch of paragraph) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function ShareCardModal({ mode, onClose, onDownloaded }: ShareCardModalProps) {
  useBodyScrollLock(true);
  const [paperTone, setPaperTone] = useState<'white' | 'xuan'>('white');
  const [rendering, setRendering] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      setRendering(true);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bgColor = paperTone === 'xuan' ? '#FAF8F2' : '#FFFFFF';
      const borderColor = paperTone === 'xuan' ? '#E9E3D5' : '#ECECEC';

      if (mode.type === 'monthly') {
        const W = 900;
        const H = 1120;
        canvas.width = W;
        canvas.height = H;

        // Warm Xuan or Pure White Editorial Card
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        ctx.strokeRect(28, 28, W - 56, H - 56);

        // Header
        ctx.fillStyle = '#181715';
        ctx.font = '600 40px Georgia, "Songti SC", serif';
        ctx.fillText(`${mode.year} · ${CN_MONTHS[mode.monthIndex0]}`, 72, 118);

        const prefix = `${mode.year}-${String(mode.monthIndex0 + 1).padStart(2, '0')}-`;
        const monthDays = mode.days.filter((d) => d.date.startsWith(prefix));
        const totalEntries = monthDays.reduce((s, d) => s + d.totalEntries, 0);

        ctx.fillStyle = '#888888';
        ctx.font = '400 20px -apple-system, "PingFang SC", sans-serif';
        ctx.fillText(
          `月度记录画卡 · ${monthDays.length} 天留痕 · 共 ${totalEntries} 条记录`,
          72,
          158
        );

        // Weekday labels
        const gridX = 72;
        const gridY = 216;
        const gap = 14;
        const cell = Math.floor((W - 144 - gap * 6) / 7);
        const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
        ctx.fillStyle = '#999999';
        ctx.font = '500 18px -apple-system, "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        weekdays.forEach((wd, i) => {
          ctx.fillText(wd, gridX + i * (cell + gap) + cell / 2, gridY - 16);
        });
        ctx.textAlign = 'left';

        const dayMap = new Map(monthDays.map((d) => [d.date, d]));
        const slots = buildMonthCalendar(mode.year, mode.monthIndex0);

        // Draw high-resolution Xuan-ink cells
        const off = document.createElement('canvas');
        off.width = 96;
        off.height = 96;
        const oCtx = off.getContext('2d')!;

        slots.forEach((slot, idx) => {
          if (!slot.inCurrentMonth) return;
          const col = idx % 7;
          const row = Math.floor(idx / 7);
          const cx = gridX + col * (cell + gap);
          const cy = gridY + row * (cell + gap);
          const summary = dayMap.get(slot.dateKey);
          const inkTags =
            summary?.tags.map((t) => ({
              id: t.tagId,
              colorKey: t.colorKey,
              richness: t.richness
            })) ?? [];
          const model = buildInkCellModel(slot.dateKey, inkTags, 9);
          const pixels = renderInkCellPixels(96, 96, model);
          const imgData = oCtx.createImageData(96, 96);
          imgData.data.set(pixels);
          oCtx.putImageData(imgData, 0, 0);

          ctx.save();
          roundRectPath(ctx, cx, cy, cell, cell, 12);
          ctx.clip();
          ctx.drawImage(off, cx, cy, cell, cell);
          ctx.restore();

          ctx.strokeStyle = inkTags.length ? 'rgba(65,55,42,0.14)' : 'rgba(65,55,42,0.06)';
          ctx.lineWidth = 1.5;
          roundRectPath(ctx, cx, cy, cell, cell, 12);
          ctx.stroke();

          ctx.fillStyle = inkTags.length ? 'rgba(255,255,255,0.9)' : 'rgba(135,128,118,0.65)';
          ctx.font = '500 16px -apple-system, sans-serif';
          ctx.fillText(String(slot.day), cx + 10, cy + 24);
        });

        // Tag Legend
        let lx = 72;
        const ly = 948;
        ctx.font = '500 18px -apple-system, "PingFang SC", sans-serif';
        mode.tags.slice(0, 7).forEach((t) => {
          const c = getPaletteColor(t.colorKey);
          ctx.fillStyle = c.hex;
          ctx.beginPath();
          ctx.arc(lx + 7, ly - 6, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#4A453F';
          ctx.fillText(t.name, lx + 20, ly);
          lx += ctx.measureText(t.name).width + 44;
        });

        // Editorial Footer Seal
        ctx.strokeStyle = borderColor;
        ctx.beginPath();
        ctx.moveTo(72, 1004);
        ctx.lineTo(W - 72, 1004);
        ctx.stroke();

        ctx.fillStyle = '#101010';
        ctx.font = '600 22px -apple-system, "PingFang SC", sans-serif';
        ctx.fillText('INKTEA', 72, 1054);
        ctx.fillStyle = '#888888';
        ctx.font = '400 18px -apple-system, "PingFang SC", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`@${mode.nickname}`, W - 72, 1054);
        ctx.textAlign = 'left';
      } else {
        // Single Entry Editorial Share Card (synced with location, quoted card & rounded hairline filmstrip)
        const { entry } = mode;
        const W = 860;
        const padX = 72;
        const availW = W - padX * 2;

        ctx.font = '400 26px -apple-system, "PingFang SC", sans-serif';
        const lines = entry.content ? wrapText(ctx, entry.content, availW) : [];
        const textHeight = lines.length * 42;

        // Quote block metrics
        let quoteLines: string[] = [];
        let quoteBlockH = 0;
        if (entry.quotedEntry) {
          ctx.font = '400 21px -apple-system, "PingFang SC", sans-serif';
          const qRaw = entry.quotedEntry.content || '[图文记录]';
          quoteLines = wrapText(ctx, qRaw, availW - 44).slice(0, 2);
          quoteBlockH = 54 + quoteLines.length * 30 + 18;
        }

        // Media geometry metrics (Threads equal-height variable-width filmstrip)
        const mediaItems = entry.media.slice(0, 3);
        const mediaCount = mediaItems.length;
        const mediaGap = 16;
        let mediaRowH = 0;
        const mediaWidths: number[] = [];

        if (mediaCount === 1) {
          const m = mediaItems[0];
          const rawRatio = m.width && m.height ? m.width / m.height : 1.07;
          const clamped = Math.max(0.65, Math.min(1.85, rawRatio));
          const w = Math.min(availW, Math.round(400 * clamped));
          mediaWidths.push(w);
          mediaRowH = Math.round(w / clamped);
        } else if (mediaCount > 1) {
          const baseH = 250;
          const rawW = mediaItems.map((m) => {
            const rawRatio = m.width && m.height ? m.width / m.height : 1.07;
            const clamped = Math.max(0.65, Math.min(1.65, rawRatio));
            return Math.round(baseH * clamped);
          });
          const totalGap = mediaGap * (mediaCount - 1);
          const sumW = rawW.reduce((s, w) => s + w, 0);
          const fitScale = sumW + totalGap > availW ? (availW - totalGap) / sumW : 1;
          mediaRowH = Math.round(baseH * fitScale);
          rawW.forEach((w) => mediaWidths.push(Math.round(w * fitScale)));
        }

        const tagRowOffset = entry.tags.length > 0 ? 44 : 0;
        const bodyTopY = 128 + tagRowOffset + 32;
        const afterTextY = bodyTopY + textHeight;
        const quoteTopY = entry.quotedEntry ? afterTextY + (lines.length ? 12 : 0) : afterTextY;
        const afterQuoteY = quoteTopY + quoteBlockH;
        const mediaTopY = mediaCount > 0 ? afterQuoteY + 24 : afterQuoteY;
        const afterMediaY = mediaTopY + mediaRowH;
        const H = Math.max(480, afterMediaY + 128);

        canvas.width = W;
        canvas.height = H;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        ctx.strokeRect(24, 24, W - 48, H - 48);

        // Date + Location
        ctx.fillStyle = '#141413';
        ctx.font = '600 28px Georgia, "Songti SC", serif';
        ctx.fillText(entry.recordedDate, padX, 102);

        if (entry.locationName) {
          const dateW = ctx.measureText(entry.recordedDate).width;
          ctx.fillStyle = '#777777';
          ctx.font = '400 20px -apple-system, "PingFang SC", sans-serif';
          ctx.fillText(`·  ${entry.locationName}`, padX + dateW + 14, 100);
        }

        // Tag Dots (no '#')
        let tx = padX;
        ctx.font = '500 18px -apple-system, "PingFang SC", sans-serif';
        entry.tags.forEach((t) => {
          const c = getPaletteColor(t.colorKey);
          ctx.fillStyle = c.hex;
          ctx.beginPath();
          ctx.arc(tx + 6, 140, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#524D46';
          ctx.fillText(t.name, tx + 18, 146);
          tx += ctx.measureText(t.name).width + 34;
        });

        // Body Copy
        ctx.fillStyle = '#1C1C1E';
        ctx.font = '400 26px -apple-system, "PingFang SC", sans-serif';
        let curY = bodyTopY;
        for (const line of lines) {
          ctx.fillText(line, padX, curY);
          curY += 42;
        }

        // Quoted Entry Card
        if (entry.quotedEntry) {
          ctx.save();
          roundRectPath(ctx, padX, quoteTopY, availW, quoteBlockH, 12);
          ctx.fillStyle = paperTone === 'xuan' ? '#F3EFE4' : '#F6F6F6';
          ctx.fill();

          ctx.fillStyle = '#888888';
          ctx.font = '500 16px -apple-system, "PingFang SC", sans-serif';
          const qMeta = `引用 · ${entry.quotedEntry.recordedDate}${
            entry.quotedEntry.locationName ? ` · ${entry.quotedEntry.locationName}` : ''
          }`;
          ctx.fillText(qMeta, padX + 20, quoteTopY + 34);

          ctx.fillStyle = '#444444';
          ctx.font = '400 21px -apple-system, "PingFang SC", sans-serif';
          let qy = quoteTopY + 66;
          for (const ql of quoteLines) {
            ctx.fillText(ql, padX + 20, qy);
            qy += 30;
          }
          ctx.restore();
        }

        // Media Filmstrip (equal height, variable width, rounded 16px + inner hairline on BOTH original & sticker)
        if (mediaCount > 0) {
          let mx = padX;
          for (let i = 0; i < mediaCount; i++) {
            const m = mediaItems[i];
            const dw = mediaWidths[i];
            const dh = mediaRowH;
            const isCutout = m.displayMode === 'cutout' && Boolean(m.stickerUrl || m.cutoutUrl);
            const src = isCutout ? m.stickerUrl || m.cutoutUrl! : m.originalUrl;

            ctx.save();
            roundRectPath(ctx, mx, mediaTopY, dw, dh, 16);
            ctx.clip();
            if (isCutout) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(mx, mediaTopY, dw, dh);
            }
            try {
              const img = await loadImage(src);
              drawCoverImage(ctx, img, mx, mediaTopY, dw, dh);
            } catch {
              // Skip if image fails CORS
            }
            ctx.restore();

            ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
            ctx.lineWidth = 1.5;
            roundRectPath(ctx, mx + 0.75, mediaTopY + 0.75, dw - 1.5, dh - 1.5, 16);
            ctx.stroke();

            mx += dw + mediaGap;
          }
        }

        // Footer
        ctx.strokeStyle = borderColor;
        ctx.beginPath();
        ctx.moveTo(padX, H - 88);
        ctx.lineTo(W - padX, H - 88);
        ctx.stroke();
        ctx.fillStyle = '#101010';
        ctx.font = '600 22px -apple-system, "PingFang SC", sans-serif';
        ctx.fillText('INKTEA', padX, H - 46);
        ctx.fillStyle = '#888888';
        ctx.font = '400 17px -apple-system, "PingFang SC", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('留住日常的微光', W - padX, H - 46);
        ctx.textAlign = 'left';
      }

      if (!cancelled) {
        setPreviewUrl(canvas.toDataURL('image/png'));
        setRendering(false);
      }
    }

    void draw();
    return () => {
      cancelled = true;
    };
  }, [mode, paperTone]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download =
      mode.type === 'monthly'
        ? `INKTEA-${mode.year}-${String(mode.monthIndex0 + 1).padStart(2, '0')}.png`
        : `INKTEA-${mode.entry.recordedDate}.png`;
    a.click();
    onDownloaded?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overscroll-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] rounded-2xl bg-white border border-[#EAEAEA] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#F0F0F0] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#141413]">
              {mode.type === 'monthly' ? '导出月度画卡' : '导出记录分享图'}
            </h3>
            <p className="text-[11px] text-[#8E8E93]">高清 PNG 卡片，可直接保存或分享给好友</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#8E8E93] hover:text-[#141413] hover:bg-[#F5F5F4] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-contain flex flex-col items-center gap-4 bg-[#F5F5F5]">
          <div className="inline-flex rounded-lg bg-white border border-[#E5E5E5] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPaperTone('white')}
              className={`px-3 py-1 rounded-md cursor-pointer transition ${
                paperTone === 'white' ? 'bg-black text-white font-medium' : 'text-[#666666]'
              }`}
            >
              纯白极简
            </button>
            <button
              type="button"
              onClick={() => setPaperTone('xuan')}
              className={`px-3 py-1 rounded-md cursor-pointer transition ${
                paperTone === 'xuan' ? 'bg-black text-white font-medium' : 'text-[#666666]'
              }`}
            >
              暖调纸纹
            </button>
          </div>

          <canvas ref={canvasRef} className="hidden" />

          {rendering || !previewUrl ? (
            <div className="h-[340px] flex items-center justify-center text-xs text-[#8E8E93] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在精细渲染高清分享图...</span>
            </div>
          ) : (
            <img
              src={previewUrl}
              alt="分享卡片预览"
              className="max-h-[52vh] w-auto rounded-xl shadow-lg border border-black/5"
            />
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#F0F0F0] flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs text-[#666] hover:bg-[#F5F5F4] cursor-pointer"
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
            <span>保存高清 PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
