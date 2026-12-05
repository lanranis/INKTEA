import { getPaletteColor, type RGB } from '@mydaily/design-tokens';

export interface InkTagInput {
  id: string;
  colorKey: string;
  richness: number; // 0.5..10
}

export interface InkEngineConfig {
  paperBase: RGB;
  emptyPaper: RGB;
  warp1: number;
  warp2: number;
  edgeRing: number;
  fiberStrength: number;
  contrast: number;
  densityMin: number;
  densityMax: number;
  bleedTemp: number;
  softFloor: number;
  richnessGamma: number;
}

/**
 * Approved 「清润泼墨」 config tuned ~5% brighter & fresher than prototype v2:
 * - Cleaner ivory Xuan paper base [251, 249, 243]
 * - Slightly lower max ink density (0.81 vs 0.87) so overlaps stay luminous & fresh
 * - Soft richness allocation: 18% floor + richness^0.65
 */
export const DEFAULT_INK_CONFIG: InkEngineConfig = {
  paperBase: [252, 252, 253],
  emptyPaper: [244, 244, 245],
  warp1: 0.98,
  warp2: 1.15,
  edgeRing: 0.33,
  fiberStrength: 0.19,
  contrast: 1.22,
  densityMin: 0.24,
  densityMax: 0.81,
  bleedTemp: 0.23,
  softFloor: 0.18,
  richnessGamma: 0.65
};

interface NoiseField {
  v(x: number, y: number): number;
  fbm(x: number, y: number): number;
  xuanFiber(x: number, y: number): number;
}

interface Anchor {
  tagIndex: number;
  x: number;
  y: number;
  strength: number;
}

export interface InkCellModel {
  tags: InkTagInput[];
  rgbs: RGB[];
  targetShares: number[];
  actualShares: number[];
  singleScale: number;
  seed: number;
  ox: number;
  oy: number;
  tide1: number;
  tide2: number;
  anchors: Anchor[];
  lambda: Float64Array;
  noise: NoiseField;
  config: InkEngineConfig;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createNoise(seed: number): NoiseField {
  const rand = mulberry32(seed);
  const g = new Float32Array(64 * 64);
  for (let i = 0; i < g.length; i++) g[i] = rand();

  function v(x: number, y: number): number {
    const xi = Math.floor(x) & 63;
    const yi = Math.floor(y) & 63;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const w = yf * yf * (3 - 2 * yf);
    const x1 = (xi + 1) & 63;
    const y1 = (yi + 1) & 63;
    const a = g[yi * 64 + xi];
    const b = g[yi * 64 + x1];
    const c = g[y1 * 64 + xi];
    const d = g[y1 * 64 + x1];
    return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
  }

  function fbm(x: number, y: number): number {
    return (
      v(x, y) * 0.54 +
      v(x * 2.04 + 13.1, y * 2.04 + 7.7) * 0.29 +
      v(x * 4.13 + 29.3, y * 4.13 + 19.9) * 0.17
    );
  }

  function xuanFiber(x: number, y: number): number {
    const tooth = v(x * 16.0, y * 16.0);
    const f1 = v(x * 4.5, y * 22.0 + 3.1);
    const f2 = v(x * 22.0 + 9.4, y * 4.5);
    return tooth * 0.5 + f1 * 0.25 + f2 * 0.25 - 0.5;
  }

  return { v, fbm, xuanFiber };
}

/**
 * Computes soft target area shares per tag.
 * Standard 2..4 tags: 18% floor per tag + remainder split by richness^0.65.
 * Defensive fallback when n >= 5: floor gracefully scales to 0.85 / n so shares stay valid.
 */
export function computeTargetShares(
  tags: readonly InkTagInput[],
  softFloor = DEFAULT_INK_CONFIG.softFloor,
  gamma = DEFAULT_INK_CONFIG.richnessGamma
): number[] {
  const n = tags.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  const effectiveFloor = Math.min(softFloor, 0.85 / n);
  const raw = tags.map((t) => Math.pow(Math.max(0.25, t.richness), gamma));
  const sum = raw.reduce((acc, x) => acc + x, 0);
  const remainder = Math.max(0, 1 - n * effectiveFloor);
  return raw.map((x) => effectiveFloor + (remainder * x) / sum);
}

function warpAt(model: InkCellModel, u: number, v: number): [number, number] {
  const { config: cfg, noise, ox, oy } = model;
  const qx = noise.fbm(u * 2.8 + ox, v * 2.8 + oy) - 0.5;
  const qy = noise.fbm(u * 2.8 + ox + 5.2, v * 2.8 + oy + 1.3) - 0.5;
  const rx =
    noise.fbm(
      u * 3.6 + ox + qx * 2.2 * cfg.warp1 + 1.7,
      v * 3.6 + oy + qy * 2.2 * cfg.warp1 + 9.2
    ) - 0.5;
  const ry =
    noise.fbm(
      u * 3.6 + ox + qx * 2.2 * cfg.warp1 + 8.3,
      v * 3.6 + oy + qy * 2.2 * cfg.warp1 + 2.8
    ) - 0.5;
  const capX = (noise.v(u * 13 + ox, v * 13 + oy) - 0.5) * 0.06;
  const capY = (noise.v(u * 13 + ox + 11.4, v * 13 + oy + 6.7) - 0.5) * 0.06;
  return [u + rx * 0.56 * cfg.warp2 + capX, v + ry * 0.56 * cfg.warp2 + capY];
}

/**
 * Builds a deterministic, area-fitted Xuan-paper ink-wash cell model.
 * Keeps up to 5 richest tags if a day has >5 tags so visual marbling stays clean & legible.
 */
export function buildInkCellModel(
  dateKey: string,
  rawTags: readonly InkTagInput[],
  salt = 9,
  config: InkEngineConfig = DEFAULT_INK_CONFIG
): InkCellModel {
  const tags =
    rawTags.length > 5
      ? [...rawTags].sort((a, b) => b.richness - a.richness).slice(0, 5)
      : [...rawTags];
  const n = tags.length;
  const seed = (hashString(dateKey) ^ Math.imul(salt + 1, 2654435761)) >>> 0;
  const rand = mulberry32(seed);
  const noise = createNoise((seed + 37) >>> 0);
  const rgbs = tags.map((t) => getPaletteColor(t.colorKey).rgb);
  const lambda = new Float64Array(Math.max(1, n)).fill(1);

  const model: InkCellModel = {
    tags,
    rgbs,
    targetShares: computeTargetShares(tags, config.softFloor, config.richnessGamma),
    actualShares: n === 0 ? [] : [1],
    singleScale: 1,
    seed,
    ox: rand() * 30,
    oy: rand() * 30,
    tide1: 0.44 + rand() * 0.12,
    tide2: 0.64 + rand() * 0.12,
    anchors: [],
    lambda,
    noise,
    config
  };

  if (n === 0) return model;

  const baseAngle = rand() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    if (n === 1) {
      const a = rand() * Math.PI * 2;
      model.anchors.push({
        tagIndex: 0,
        x: 0.5 + Math.cos(a) * (0.22 + rand() * 0.16),
        y: 0.5 + Math.sin(a) * (0.22 + rand() * 0.16),
        strength: 1.0
      });
    } else {
      const ang = baseAngle + (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.95;
      const dist = 0.25 + rand() * 0.22;
      model.anchors.push({
        tagIndex: i,
        x: Math.max(0.08, Math.min(0.92, 0.5 + Math.cos(ang) * dist)),
        y: Math.max(0.08, Math.min(0.92, 0.5 + Math.sin(ang) * dist)),
        strength: 0.9 + rand() * 0.25
      });
      const ang2 = ang + (rand() - 0.5) * 1.4;
      model.anchors.push({
        tagIndex: i,
        x: Math.max(0.06, Math.min(0.94, 0.5 + Math.cos(ang2) * (0.34 + rand() * 0.14))),
        y: Math.max(0.06, Math.min(0.94, 0.5 + Math.sin(ang2) * (0.34 + rand() * 0.14))),
        strength: 0.65 + rand() * 0.2
      });
    }
  }

  if (n === 1) {
    model.singleScale = 0.74 + 0.30 * Math.pow(Math.min(1, tags[0].richness / 8), 0.8);
    model.actualShares = [1];
    return model;
  }

  // Fit per-tag penetration weights on a 20x20 warped sample grid so dominant area ≈ targetShares
  const R = 20;
  const totalSamples = R * R;
  const sampleGrid: Float64Array[] = new Array(totalSamples);
  let idx = 0;
  for (let j = 0; j < R; j++) {
    for (let i = 0; i < R; i++) {
      const [wu, wv] = warpAt(model, (i + 0.5) / R, (j + 0.5) / R);
      const row = new Float64Array(model.anchors.length);
      for (let k = 0; k < model.anchors.length; k++) {
        const a = model.anchors[k];
        row[k] = Math.exp(-Math.hypot(wu - a.x, wv - a.y) / config.bleedTemp) * a.strength;
      }
      sampleGrid[idx++] = row;
    }
  }

  const tw = new Float64Array(n);
  const cnt = new Float64Array(n);
  const measure = (): number[] => {
    cnt.fill(0);
    for (let s = 0; s < totalSamples; s++) {
      const row = sampleGrid[s];
      tw.fill(0);
      for (let k = 0; k < model.anchors.length; k++) {
        const ti = model.anchors[k].tagIndex;
        tw[ti] += row[k] * lambda[ti];
      }
      let best = -1;
      let bi = 0;
      for (let i = 0; i < n; i++) {
        if (tw[i] > best) {
          best = tw[i];
          bi = i;
        }
      }
      cnt[bi]++;
    }
    const res = new Array<number>(n);
    for (let i = 0; i < n; i++) res[i] = cnt[i] / totalSamples;
    return res;
  };

  for (let it = 0; it < 28; it++) {
    const act = measure();
    const lr = 1 - it / 34;
    for (let i = 0; i < n; i++) {
      lambda[i] *= Math.exp(2.2 * (model.targetShares[i] - act[i]) * lr);
    }
  }

  model.actualShares = measure();
  return model;
}

/**
 * Renders the Xuan-paper ink-wash marbling directly into an RGBA Uint8ClampedArray.
 * Completely DOM-free so it works identically in Web Canvas, OffscreenCanvas, Node, and WeChat Mini Program!
 */
export function renderInkCellPixels(
  width: number,
  height: number,
  model: InkCellModel
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const { config: cfg, noise, tags, rgbs, anchors, lambda } = model;
  const n = tags.length;

  if (n === 0) {
    const [eR, eG, eB] = cfg.emptyPaper;
    for (let py = 0; py < height; py++) {
      const ny = py / height;
      for (let px = 0; px < width; px++) {
        const nx = px / width;
        const i4 = (py * width + px) * 4;
        const fib = noise.xuanFiber(nx, ny) * 11;
        data[i4] = Math.max(0, Math.min(255, eR + fib));
        data[i4 + 1] = Math.max(0, Math.min(255, eG + fib));
        data[i4 + 2] = Math.max(0, Math.min(255, eB + fib));
        data[i4 + 3] = 255;
      }
    }
    return data;
  }

  const [pR, pG, pB] = cfg.paperBase;
  const tw = new Float64Array(n);

  for (let py = 0; py < height; py++) {
    const v = py / height;
    for (let px = 0; px < width; px++) {
      const u = px / width;
      const i4 = (py * width + px) * 4;

      const [wu, wv] = warpAt(model, u, v);
      const fiber = noise.xuanFiber(u + model.ox * 0.1, v + model.oy * 0.1);
      const washField = noise.fbm(wu * 3.1 + model.ox + 14.2, wv * 3.1 + model.oy + 4.9);

      const dT1 = Math.abs(washField - model.tide1);
      const dT2 = Math.abs(washField - model.tide2);
      const ring1 = dT1 < 0.055 ? Math.pow(1 - dT1 / 0.055, 1.6) * cfg.edgeRing : 0;
      const ring2 = dT2 < 0.042 ? Math.pow(1 - dT2 / 0.042, 1.8) * (cfg.edgeRing * 0.7) : 0;

      const toneWave = Math.pow(Math.max(0, Math.min(1, (washField - 0.18) * cfg.contrast)), 0.9);
      let baseDensity = cfg.densityMin + toneWave * (cfg.densityMax - cfg.densityMin);
      baseDensity = Math.max(0.16, Math.min(0.92, baseDensity + ring1 + ring2 + fiber * cfg.fiberStrength));

      let r = pR + fiber * 10;
      let g = pG + fiber * 10;
      let b = pB + fiber * 9;

      if (n === 1) {
        const a0 = anchors[0];
        const dist0 = Math.hypot(wu - a0.x, wv - a0.y);
        const coreBoost = Math.exp(-dist0 * dist0 * 4.2) * 0.38;
        const ringEdge =
          Math.abs(dist0 - 0.44) < 0.065
            ? Math.pow(1 - Math.abs(dist0 - 0.44) / 0.065, 1.5) * cfg.edgeRing * 0.82
            : 0;
        const dFinal = Math.max(
          0.18,
          Math.min(0.89, (baseDensity * 0.76 + coreBoost + ringEdge) * model.singleScale)
        );
        const [pr, pg, pb] = rgbs[0];
        r = (r * (255 - (255 - pr) * dFinal)) / 255;
        g = (g * (255 - (255 - pg) * dFinal)) / 255;
        b = (b * (255 - (255 - pb) * dFinal)) / 255;
      } else {
        tw.fill(0);
        for (let k = 0; k < anchors.length; k++) {
          const a = anchors[k];
          tw[a.tagIndex] +=
            Math.exp(-Math.hypot(wu - a.x, wv - a.y) / cfg.bleedTemp) *
            a.strength *
            lambda[a.tagIndex];
        }
        let maxW = 0;
        let secondW = 0;
        let sumW = 0;
        for (let i = 0; i < n; i++) {
          const wt = tw[i];
          sumW += wt;
          if (wt > maxW) {
            secondW = maxW;
            maxW = wt;
          } else if (wt > secondW) {
            secondW = wt;
          }
        }
        const collision =
          Math.max(0, 1 - (Math.abs(maxW - secondW) / (sumW + 1e-6)) * 3.8) *
          cfg.edgeRing *
          0.52;

        for (let i = 0; i < n; i++) {
          const share = tw[i] / (sumW + 1e-6);
          if (share < 0.015) continue;
          const [pr, pg, pb] = rgbs[i];
          const inkAlpha = Math.min(0.88, Math.pow(share, 0.72) * (baseDensity + collision));
          r = (r * (255 - (255 - pr) * inkAlpha)) / 255;
          g = (g * (255 - (255 - pg) * inkAlpha)) / 255;
          b = (b * (255 - (255 - pb) * inkAlpha)) / 255;
        }
      }

      data[i4] = Math.max(0, Math.min(255, r));
      data[i4 + 1] = Math.max(0, Math.min(255, g));
      data[i4 + 2] = Math.max(0, Math.min(255, b));
      data[i4 + 3] = 255;
    }
  }

  return data;
}

export function buildCellCacheKey(
  dateKey: string,
  size: number,
  tags: readonly InkTagInput[],
  salt = 9,
  height = size
): string {
  const sig = tags
    .map((t) => `${t.id}:${t.colorKey}:${Math.round(t.richness * 20)}`)
    .join(',');
  const dim = height === size ? `${size}` : `${size}x${height}`;
  return `${dateKey}|${dim}|${salt}|${sig}`;
}

export interface CachedInkCell {
  model: InkCellModel;
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Simple LRU cache so 365-day year views render effortlessly at 60fps.
 */
export class InkCellCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CachedInkCell>();

  constructor(maxEntries = 512) {
    this.maxEntries = maxEntries;
  }

  getOrRender(
    dateKey: string,
    size: number,
    tags: readonly InkTagInput[],
    salt = 9,
    height = size
  ): CachedInkCell {
    const key = buildCellCacheKey(dateKey, size, tags, salt, height);
    const hit = this.map.get(key);
    if (hit) {
      // Refresh LRU position
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const model = buildInkCellModel(dateKey, tags, salt);
    const pixels = renderInkCellPixels(size, height, model);
    const entry: CachedInkCell = { model, pixels, width: size, height };
    this.map.set(key, entry);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    return entry;
  }

  clear(): void {
    this.map.clear();
  }
}
