import type { SubjectBbox } from '@mydaily/shared';
import { loadImage } from './sticker-renderer';

const tightCache = new Map<string, Promise<string>>();
const transparencyCache = new Map<string, Promise<boolean>>();

/**
 * Detects whether an image actually contains transparent pixels (e.g. PNG/SVG/die-cut sticker)
 * by sampling onto a tiny 32x32 canvas and inspecting alpha values.
 */
export function detectImageTransparency(src: string): Promise<boolean> {
  const cached = transparencyCache.get(src);
  if (cached) return cached;

  const task = (async () => {
    try {
      const img = await loadImage(src);
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.clearRect(0, 0, 32, 32);
      ctx.drawImage(img, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let transparentCount = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 240) {
          transparentCount++;
          if (transparentCount >= 8) return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  })();

  transparencyCache.set(src, task);
  return task;
}

/**
 * Crops a full-frame transparent sticker PNG tightly around its subjectBbox
 * (preserving generous margin for the white die-cut outline and drop shadow)
 * so free-floating stickers on the profile canvas rotate & drag around their true center.
 */
export function getTightStickerUrl(
  stickerUrl: string,
  bbox: SubjectBbox | null
): Promise<string> {
  if (!bbox) return Promise.resolve(stickerUrl);
  const cacheKey = `${stickerUrl}|${bbox.x},${bbox.y},${bbox.w},${bbox.h}`;
  const cached = tightCache.get(cacheKey);
  if (cached) return cached;

  const task = (async () => {
    try {
      const img = await loadImage(stickerUrl);
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      if (!W || !H) return stickerUrl;

      const pad = 0.065;
      const nx = Math.max(0, bbox.x - pad);
      const ny = Math.max(0, bbox.y - pad);
      const nw = Math.min(1 - nx, bbox.w + pad * 2);
      const nh = Math.min(1 - ny, bbox.h + pad * 2);

      const sx = Math.floor(nx * W);
      const sy = Math.floor(ny * H);
      const sw = Math.max(1, Math.ceil(nw * W));
      const sh = Math.max(1, Math.ceil(nh * H));

      const side = Math.max(sw, sh);
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext('2d');
      if (!ctx) return stickerUrl;

      const dx = Math.round((side - sw) / 2);
      const dy = Math.round((side - sh) / 2);
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, sw, sh);
      return canvas.toDataURL('image/png');
    } catch {
      return stickerUrl;
    }
  })();

  tightCache.set(cacheKey, task);
  return task;
}
