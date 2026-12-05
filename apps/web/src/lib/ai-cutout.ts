import { buildStickerFromMask, loadImage, type RenderedStickerAssets } from './sticker-renderer';

export interface PromptPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  label: 1 | 0; // 1 = include (foreground), 0 = exclude (background)
}

export interface PromptBox {
  x1: number; // normalized 0..1
  y1: number;
  x2: number;
  y2: number;
}

export type CutoutEngineMode = 'onnx_ai' | 'fast_local';

export interface CutoutProgress {
  stage: string;
  percent?: number;
}

// Lazy singletons for browser-local free ONNX AI models via @huggingface/transformers
let rmbgPipelinePromise: Promise<{ model: unknown; processor: unknown; RawImage: unknown }> | null =
  null;
let samPipelinePromise: Promise<{ model: unknown; processor: unknown; RawImage: unknown }> | null =
  null;

async function configureTransformers() {
  const tf = await import('@huggingface/transformers');
  // Allow optional mirror in China via VITE_HF_MIRROR or default Hugging Face CDN
  const mirror = import.meta.env.VITE_HF_MIRROR as string | undefined;
  if (mirror) {
    tf.env.remoteHost = mirror;
  }
  tf.env.allowLocalModels = false;
  return tf;
}

async function getRmbgPipeline(onProgress?: (p: CutoutProgress) => void) {
  if (!rmbgPipelinePromise) {
    rmbgPipelinePromise = (async () => {
      const tf = await configureTransformers();
      onProgress?.({ stage: '正在加载免费开源主体抠图模型（RMBG-1.4，首次缓存）...', percent: 15 });
      const modelId = 'briaai/RMBG-1.4';
      const [model, processor] = await Promise.all([
        tf.AutoModel.from_pretrained(modelId, {
          device: 'wasm',
          progress_callback: (info: { progress?: number; status?: string }) => {
            if (typeof info.progress === 'number') {
              onProgress?.({
                stage: '正在缓存开源主体抠图模型（RMBG-1.4）...',
                percent: Math.round(info.progress)
              });
            }
          }
        }),
        tf.AutoProcessor.from_pretrained(modelId, {})
      ]);
      return { model, processor, RawImage: tf.RawImage };
    })().catch((err) => {
      rmbgPipelinePromise = null;
      throw err;
    });
  }
  return rmbgPipelinePromise;
}

async function getSamPipeline(onProgress?: (p: CutoutProgress) => void) {
  if (!samPipelinePromise) {
    samPipelinePromise = (async () => {
      const tf = await configureTransformers();
      onProgress?.({ stage: '正在加载免费开源点选分割模型（SlimSAM，首次缓存）...', percent: 15 });
      const modelId = 'Xenova/slimsam-77-uniform';
      const [model, processor] = await Promise.all([
        tf.SamModel.from_pretrained(modelId, {
          dtype: 'fp32',
          device: 'wasm',
          progress_callback: (info: { status?: string; progress?: number }) => {
            if ('progress' in info && typeof info.progress === 'number') {
              onProgress?.({
                stage: '正在缓存开源点选分割模型（SlimSAM）...',
                percent: Math.round(info.progress)
              });
            }
          }
        }),
        tf.AutoProcessor.from_pretrained(modelId)
      ]);
      return { model, processor, RawImage: tf.RawImage };
    })().catch((err) => {
      samPipelinePromise = null;
      throw err;
    });
  }
  return samPipelinePromise;
}

/**
 * Fast zero-download perceptual local fallback for offline / sandbox / instant preview.
 * Uses border color clustering + center saliency for auto-subject, or multi-seed perceptual
 * region growing for click/box user prompts.
 */
function runFastLocalAutoMask(img: HTMLImageElement): {
  mask: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const maxS = 320;
  const scale = Math.min(1, maxS / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(16, Math.round(img.naturalWidth * scale));
  const H = Math.max(16, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  // Sample border pixels as background reference clusters
  const borderSamples: Array<[number, number, number]> = [];
  for (let x = 0; x < W; x += 4) {
    for (const y of [1, 2, H - 2, H - 3]) {
      const idx = (y * W + x) * 4;
      borderSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  }
  for (let y = 0; y < H; y += 4) {
    for (const x of [1, 2, W - 2, W - 3]) {
      const idx = (y * W + x) * 4;
      borderSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  }

  // Flood fill background starting from image edges using perceptual color similarity
  const visited = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;

  const pushSeed = (x: number, y: number) => {
    const pos = y * W + x;
    if (!visited[pos]) {
      visited[pos] = 1;
      bg[pos] = 1;
      queue[tail++] = pos;
    }
  };
  for (let x = 0; x < W; x++) {
    pushSeed(x, 0);
    pushSeed(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    pushSeed(0, y);
    pushSeed(W - 1, y);
  }

  const colorDist = (i1: number, i2: number) => {
    const dr = data[i1] - data[i2];
    const dg = data[i1 + 1] - data[i2 + 1];
    const db = data[i1 + 2] - data[i2 + 2];
    return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
  };

  const minBorderDist = (i4: number) => {
    let best = 999;
    const r = data[i4], g = data[i4 + 1], b = data[i4 + 2];
    for (let k = 0; k < borderSamples.length; k += 3) {
      const s = borderSamples[k];
      const d = Math.sqrt((r - s[0]) ** 2 * 0.3 + (g - s[1]) ** 2 * 0.59 + (b - s[2]) ** 2 * 0.11);
      if (d < best) best = d;
    }
    return best;
  };

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % W;
    const y = (pos - x) / W;
    const cur4 = pos * 4;
    const neighbors = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1]
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const np = ny * W + nx;
      if (visited[np]) continue;
      const n4 = np * 4;
      const localDiff = colorDist(cur4, n4);
      const borderDiff = minBorderDist(n4);
      if (localDiff < 16 || (localDiff < 28 && borderDiff < 36)) {
        visited[np] = 1;
        bg[np] = 1;
        queue[tail++] = np;
      }
    }
  }

  // Fallback center ellipse if flood fill ate almost everything
  let fgCount = 0;
  const mask = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) {
    const fg = bg[i] ? 0 : 255;
    mask[i] = fg;
    if (fg) fgCount++;
  }
  if (fgCount < W * H * 0.04) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = Math.hypot((x / W - 0.5) / 0.34, (y / H - 0.5) / 0.38);
        mask[y * W + x] = d < 1 ? 255 : 0;
      }
    }
  }
  return { mask: smoothMask(mask, W, H), width: W, height: H };
}

function runFastLocalPromptMask(
  img: HTMLImageElement,
  points: PromptPoint[],
  box: PromptBox | null
): { mask: Uint8ClampedArray; width: number; height: number } {
  const maxS = 320;
  const scale = Math.min(1, maxS / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(16, Math.round(img.naturalWidth * scale));
  const H = Math.max(16, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  const mask = new Uint8ClampedArray(W * H);

  const posSeeds: Array<{ x: number; y: number }> = points
    .filter((p) => p.label === 1)
    .map((p) => ({
      x: Math.max(0, Math.min(W - 1, Math.round(p.x * W))),
      y: Math.max(0, Math.min(H - 1, Math.round(p.y * H)))
    }));

  const negColors: Array<[number, number, number]> = points
    .filter((p) => p.label === 0)
    .map((p) => {
      const px = Math.max(0, Math.min(W - 1, Math.round(p.x * W)));
      const py = Math.max(0, Math.min(H - 1, Math.round(p.y * H)));
      const i4 = (py * W + px) * 4;
      return [data[i4], data[i4 + 1], data[i4 + 2]];
    });

  // If user drew a box without explicit points, seed center of box & treat box edges as background
  let bx1 = 0, by1 = 0, bx2 = W - 1, by2 = H - 1;
  if (box) {
    bx1 = Math.max(0, Math.floor(Math.min(box.x1, box.x2) * W));
    bx2 = Math.min(W - 1, Math.ceil(Math.max(box.x1, box.x2) * W));
    by1 = Math.max(0, Math.floor(Math.min(box.y1, box.y2) * H));
    by2 = Math.min(H - 1, Math.ceil(Math.max(box.y1, box.y2) * H));
    if (posSeeds.length === 0) {
      posSeeds.push({ x: Math.round((bx1 + bx2) / 2), y: Math.round((by1 + by2) / 2) });
    }
    for (const [sx, sy] of [
      [bx1, by1],
      [bx2, by1],
      [bx1, by2],
      [bx2, by2]
    ]) {
      const i4 = (sy * W + sx) * 4;
      negColors.push([data[i4], data[i4 + 1], data[i4 + 2]]);
    }
  }

  if (posSeeds.length === 0) {
    return runFastLocalAutoMask(img);
  }

  // Perceptual region growing from each positive click
  const visited = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);

  for (const seed of posSeeds) {
    const seed4 = (seed.y * W + seed.x) * 4;
    const sr = data[seed4], sg = data[seed4 + 1], sb = data[seed4 + 2];
    let head = 0, tail = 0;
    const startPos = seed.y * W + seed.x;
    visited[startPos] = 1;
    mask[startPos] = 255;
    queue[tail++] = startPos;

    while (head < tail) {
      const pos = queue[head++];
      const x = pos % W;
      const y = (pos - x) / W;
      const c4 = pos * 4;

      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1]
      ]) {
        if (nx < bx1 || nx > bx2 || ny < by1 || ny > by2) continue;
        const np = ny * W + nx;
        if (visited[np]) continue;
        const n4 = np * 4;

        const dSeed = Math.sqrt(
          (data[n4] - sr) ** 2 * 0.3 +
            (data[n4 + 1] - sg) ** 2 * 0.59 +
            (data[n4 + 2] - sb) ** 2 * 0.11
        );
        const dNeighbor = Math.sqrt(
          (data[n4] - data[c4]) ** 2 * 0.3 +
            (data[n4 + 1] - data[c4 + 1]) ** 2 * 0.59 +
            (data[n4 + 2] - data[c4 + 2]) ** 2 * 0.11
        );
        let closeToNeg = false;
        for (const [nr, ng, nb] of negColors) {
          const dn = Math.sqrt(
            (data[n4] - nr) ** 2 * 0.3 +
              (data[n4 + 1] - ng) ** 2 * 0.59 +
              (data[n4 + 2] - nb) ** 2 * 0.11
          );
          if (dn < 20 && dn < dSeed * 0.85) {
            closeToNeg = true;
            break;
          }
        }

        if (!closeToNeg && dSeed < 46 && dNeighbor < 24) {
          visited[np] = 1;
          mask[np] = 255;
          queue[tail++] = np;
        }
      }
    }
  }

  return { mask: smoothMask(mask, W, H), width: W, height: H };
}

function smoothMask(mask: Uint8ClampedArray, W: number, H: number): Uint8ClampedArray {
  // 3x3 box blur + threshold cleanup removes stray single-pixel noise
  const out = new Uint8ClampedArray(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += mask[(y + dy) * W + (x + dx)];
        }
      }
      out[y * W + x] = sum > 1100 ? 255 : Math.round((sum / 9) * 0.5);
    }
  }
  return out;
}

/**
 * 1-click Auto Subject Cutout (RMBG-1.4 free local ONNX, with graceful instant fallback).
 */
export async function runAutoSubjectCutout(
  imageDataUrl: string,
  engine: CutoutEngineMode,
  onProgress?: (p: CutoutProgress) => void
): Promise<{ assets: RenderedStickerAssets; usedEngine: CutoutEngineMode; fallbackNote?: string }> {
  const img = await loadImage(imageDataUrl);

  if (engine === 'fast_local') {
    onProgress?.({ stage: '正在极速提取主体轮廓...', percent: 65 });
    const { mask, width, height } = runFastLocalAutoMask(img);
    return {
      assets: buildStickerFromMask(img, mask, width, height),
      usedEngine: 'fast_local'
    };
  }

  try {
    const { model, processor, RawImage } = await getRmbgPipeline(onProgress);
    onProgress?.({ stage: 'AI 正在本地识别并抠出主体...', percent: 75 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await (RawImage as any).fromURL(imageDataUrl);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { pixel_values } = await (processor as any)(raw);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { output } = await (model as any)({ input: pixel_values });
    // Normalize mask tensor -> Uint8ClampedArray
    const maskTensor = output[0].mul(255).to('uint8');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const maskImg = await (RawImage as any).fromTensor(maskTensor).resize(raw.width, raw.height);
    onProgress?.({ stage: '正在生成精致白边贴纸...', percent: 94 });
    return {
      assets: buildStickerFromMask(img, maskImg.data as Uint8ClampedArray, raw.width, raw.height),
      usedEngine: 'onnx_ai'
    };
  } catch (err) {
    console.warn('RMBG local ONNX unavailable, falling back to fast local cutout:', err);
    onProgress?.({ stage: '模型网络受限，已自动切换极速本地抠图...', percent: 85 });
    const { mask, width, height } = runFastLocalAutoMask(img);
    return {
      assets: buildStickerFromMask(img, mask, width, height),
      usedEngine: 'fast_local',
      fallbackNote: '免费开源模型下载受当前网络影响，已自动启用零下载本地抠图兜底（可在环境变量配置 VITE_HF_MIRROR 加速）。'
    };
  }
}

/**
 * Click / Box Prompt Cutout (SlimSAM free local ONNX, with graceful instant fallback).
 */
export async function runPromptCutout(
  imageDataUrl: string,
  points: PromptPoint[],
  box: PromptBox | null,
  engine: CutoutEngineMode,
  onProgress?: (p: CutoutProgress) => void
): Promise<{ assets: RenderedStickerAssets; usedEngine: CutoutEngineMode; fallbackNote?: string }> {
  const img = await loadImage(imageDataUrl);

  if (engine === 'fast_local') {
    onProgress?.({ stage: '正在按选定区域提取目标物体...', percent: 70 });
    const { mask, width, height } = runFastLocalPromptMask(img, points, box);
    return {
      assets: buildStickerFromMask(img, mask, width, height),
      usedEngine: 'fast_local'
    };
  }

  try {
    const { model, processor, RawImage } = await getSamPipeline(onProgress);
    onProgress?.({ stage: 'SlimSAM 正在本地分割你指定的物体...', percent: 75 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await (RawImage as any).fromURL(imageDataUrl);
    const inputPoints =
      points.length > 0
        ? [[points.map((p) => [Math.round(p.x * raw.width), Math.round(p.y * raw.height)])]]
        : undefined;
    const inputLabels =
      points.length > 0 ? [[points.map((p) => p.label)]] : undefined;
    const inputBoxes = box
      ? [
          [
            [
              Math.round(Math.min(box.x1, box.x2) * raw.width),
              Math.round(Math.min(box.y1, box.y2) * raw.height),
              Math.round(Math.max(box.x1, box.x2) * raw.width),
              Math.round(Math.max(box.y1, box.y2) * raw.height)
            ]
          ]
        ]
      : undefined;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inputs = await (processor as any)(raw, {
      ...(inputPoints ? { input_points: inputPoints, input_labels: inputLabels } : {}),
      ...(inputBoxes ? { input_boxes: inputBoxes } : {})
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const outputs = await (model as any)(inputs);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const masks = await (processor as any).post_process_masks(
      outputs.pred_masks,
      inputs.original_sizes,
      inputs.reshaped_input_sizes
    );
    // Pick highest IoU mask candidate
    const scores = outputs.iou_scores.data as Float32Array;
    let bestIdx = 0;
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > scores[bestIdx]) bestIdx = i;
    }
    const mask3d = masks[0][0]; // [num_masks, H, W]
    const H = mask3d.dims[1] as number;
    const W = mask3d.dims[2] as number;
    const offset = bestIdx * H * W;
    const maskData = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) {
      maskData[i] = mask3d.data[offset + i] ? 255 : 0;
    }
    onProgress?.({ stage: '正在生成精致白边贴纸...', percent: 94 });
    return {
      assets: buildStickerFromMask(img, maskData, W, H),
      usedEngine: 'onnx_ai'
    };
  } catch (err) {
    console.warn('SlimSAM local ONNX unavailable, falling back to fast local cutout:', err);
    onProgress?.({ stage: '模型网络受限，已自动切换极速本地分割...', percent: 85 });
    const { mask, width, height } = runFastLocalPromptMask(img, points, box);
    return {
      assets: buildStickerFromMask(img, mask, width, height),
      usedEngine: 'fast_local',
      fallbackNote: '免费 SlimSAM 模型下载受当前网络影响，已自动切换极速本地选区抠图兜底。'
    };
  }
}
