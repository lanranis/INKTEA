import type { SubjectBbox } from '@mydaily/shared';

export interface RenderedStickerAssets {
  cutoutDataUrl: string;
  stickerDataUrl: string;
  subjectBbox: SubjectBbox;
  width: number;
  height: number;
}

/**
 * Loads an image element from a URL or data URL.
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

/**
 * Resizes an uploaded File into a clean high-res data URL (max edge 1280px)
 * so uploads, local AI cutout, and original-position mapping stay crisp & fast.
 */
export async function readFileAsDataUrl(
  file: File,
  maxEdge = 1280
): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(file);
  });
  const img = await loadImage(rawUrl);
  const naturalW = img.naturalWidth || 512;
  const naturalH = img.naturalHeight || 512;
  const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const keepAlpha =
    file.type === 'image/png' ||
    file.type === 'image/svg+xml' ||
    file.type === 'image/webp' ||
    /\.(png|svg|webp)$/i.test(file.name);

  if (!keepAlpha) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);

  return {
    dataUrl: keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9),
    width,
    height
  };
}

/**
 * Cross-platform Canvas 2D die-cut white sticker renderer.
 * Produces BOTH a pure transparent cutout PNG and a crisp matte-white die-cut sticker PNG
 * with subtle physical edge shadow so it pops cleanly on pure #FFFFFF (Web + Mini Program identical!).
 */
export function buildStickerFromMask(
  sourceImg: HTMLImageElement,
  alphaMask: Uint8ClampedArray,
  maskWidth: number,
  maskHeight: number
): RenderedStickerAssets {
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(sourceImg.naturalWidth, sourceImg.naturalHeight));
  const W = Math.max(1, Math.round(sourceImg.naturalWidth * scale));
  const H = Math.max(1, Math.round(sourceImg.naturalHeight * scale));

  // 1. Scale mask to output resolution cleanly
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = maskWidth;
  maskCanvas.height = maskHeight;
  const mCtx = maskCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(maskWidth, maskHeight);
  for (let i = 0; i < maskWidth * maskHeight; i++) {
    const a = alphaMask[i];
    mImg.data[i * 4] = 255;
    mImg.data[i * 4 + 1] = 255;
    mImg.data[i * 4 + 2] = 255;
    mImg.data[i * 4 + 3] = a;
  }
  mCtx.putImageData(mImg, 0, 0);

  // 2. Build transparent cutout canvas & measure exact subjectBbox
  const cutoutCanvas = document.createElement('canvas');
  cutoutCanvas.width = W;
  cutoutCanvas.height = H;
  const cCtx = cutoutCanvas.getContext('2d')!;
  cCtx.drawImage(sourceImg, 0, 0, W, H);
  cCtx.globalCompositeOperation = 'destination-in';
  cCtx.drawImage(maskCanvas, 0, 0, W, H);
  cCtx.globalCompositeOperation = 'source-over';

  const cData = cCtx.getImageData(0, 0, W, H).data;
  let minX = W;
  let minY = H;
  let maxX = 0;
  let maxY = 0;
  let foundPixels = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cData[(y * W + x) * 4 + 3] > 28) {
        foundPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const subjectBbox: SubjectBbox =
    foundPixels > 20
      ? {
          x: Number((minX / W).toFixed(4)),
          y: Number((minY / H).toFixed(4)),
          w: Number(((maxX - minX + 1) / W).toFixed(4)),
          h: Number(((maxY - minY + 1) / H).toFixed(4))
        }
      : { x: 0.15, y: 0.15, w: 0.7, h: 0.7 };

  // 3. Build smooth dilated matte-white die-cut outline silhouette
  const borderRadius = Math.max(8, Math.min(22, Math.round(Math.max(W, H) * 0.022)));
  const whiteSilhouette = document.createElement('canvas');
  whiteSilhouette.width = W;
  whiteSilhouette.height = H;
  const wCtx = whiteSilhouette.getContext('2d')!;

  // Multi-angle radial stamping creates a smooth organic die-cut white outline
  const steps = 28;
  for (let s = 0; s < steps; s++) {
    const ang = (s / steps) * Math.PI * 2;
    wCtx.drawImage(
      maskCanvas,
      Math.cos(ang) * borderRadius,
      Math.sin(ang) * borderRadius,
      W,
      H
    );
  }
  wCtx.drawImage(maskCanvas, 0, 0, W, H);

  // Clean alpha edge smoothing so silhouette is solid crisp white
  const wImg = wCtx.getImageData(0, 0, W, H);
  const wd = wImg.data;
  for (let i = 0; i < wd.length; i += 4) {
    const a = wd[i + 3];
    if (a > 72) {
      wd[i] = 255;
      wd[i + 1] = 255;
      wd[i + 2] = 255;
      wd[i + 3] = a > 120 ? 255 : Math.round(((a - 72) / 48) * 255);
    } else {
      wd[i + 3] = 0;
    }
  }
  wCtx.putImageData(wImg, 0, 0);

  // 4. Composite final die-cut white sticker with realistic crisp edge shadow + soft ambient lift
  const stickerCanvas = document.createElement('canvas');
  stickerCanvas.width = W;
  stickerCanvas.height = H;
  const sCtx = stickerCanvas.getContext('2d')!;

  // Soft ambient lift shadow
  sCtx.save();
  sCtx.shadowColor = 'rgba(24, 24, 28, 0.13)';
  sCtx.shadowBlur = Math.max(10, Math.round(borderRadius * 1.1));
  sCtx.shadowOffsetX = 0;
  sCtx.shadowOffsetY = Math.max(4, Math.round(borderRadius * 0.45));
  sCtx.drawImage(whiteSilhouette, 0, 0);
  sCtx.restore();

  // Crisp tight die-cut thickness shadow so white outline stands out clearly on pure #FFFFFF!
  sCtx.save();
  sCtx.shadowColor = 'rgba(24, 24, 28, 0.24)';
  sCtx.shadowBlur = 2.6;
  sCtx.shadowOffsetX = 0;
  sCtx.shadowOffsetY = 1.2;
  sCtx.drawImage(whiteSilhouette, 0, 0);
  sCtx.restore();

  // Pure white backing + foreground subject on top
  sCtx.drawImage(whiteSilhouette, 0, 0);
  sCtx.drawImage(cutoutCanvas, 0, 0);

  return {
    cutoutDataUrl: cutoutCanvas.toDataURL('image/png'),
    stickerDataUrl: stickerCanvas.toDataURL('image/png'),
    subjectBbox,
    width: W,
    height: H
  };
}

/**
 * Computes CSS transform to move a full-frame cutout smoothly from its original position
 * to the visual center of its slot (when cutoutPosition === 'centered').
 */
export function computeCenteredTransform(bbox: SubjectBbox | null): string {
  if (!bbox) return 'none';
  const cx = bbox.x + bbox.w / 2;
  const cy = bbox.y + bbox.h / 2;
  const dxPct = (0.5 - cx) * 100;
  const dyPct = (0.5 - cy) * 100;
  const maxSpan = Math.max(bbox.w, bbox.h, 0.2);
  const scale = Math.max(1.0, Math.min(1.55, 0.78 / maxSpan));
  return `translate(${dxPct.toFixed(2)}%, ${dyPct.toFixed(2)}%) scale(${scale.toFixed(3)})`;
}
