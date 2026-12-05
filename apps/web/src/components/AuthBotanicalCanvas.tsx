import { useEffect, useRef } from 'react';

export type BotanicalSceneId = 'bamboo' | 'ginkgo' | 'willow' | 'olive';
export type BotanicalSharpness = 'crisp' | 'soft';

interface BotanicalPick {
  scene: BotanicalSceneId;
  sharpness: BotanicalSharpness;
}

const SCENES: BotanicalSceneId[] = ['bamboo', 'ginkgo', 'willow', 'olive'];
const SHARPNESS_MODES: BotanicalSharpness[] = ['crisp', 'soft'];
const LAST_PICK_KEY = 'inktea_auth_bg_last_v1';

// Calm 30fps target: indistinguishable for slow breeze shadows, halves CPU/GPU compositor load
const FRAME_INTERVAL_MS = 1000 / 30;

function pickRandomMood(): BotanicalPick {
  try {
    const params = new URLSearchParams(window.location.search);
    const qScene = params.get('bg') as BotanicalSceneId | null;
    const qSharp = params.get('sharp') as BotanicalSharpness | null;
    if (qScene && SCENES.includes(qScene)) {
      const sharp = qSharp && SHARPNESS_MODES.includes(qSharp) ? qSharp : 'crisp';
      return { scene: qScene, sharpness: sharp };
    }
  } catch {
    // ignore URL parse error
  }

  let lastScene: string | null = null;
  try {
    lastScene = window.sessionStorage.getItem(LAST_PICK_KEY);
  } catch {
    // ignore storage restriction
  }
  const pool = lastScene ? SCENES.filter((s) => s !== lastScene) : SCENES;
  const scene = pool[Math.floor(Math.random() * pool.length)] ?? SCENES[0];
  const sharpness = SHARPNESS_MODES[Math.floor(Math.random() * SHARPNESS_MODES.length)];
  try {
    window.sessionStorage.setItem(LAST_PICK_KEY, scene);
  } catch {
    // ignore storage restriction
  }
  return { scene, sharpness };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Vec2 {
  x: number;
  y: number;
}

function buildOrganicStem(
  ox: number,
  oy: number,
  baseAng: number,
  totalLen: number,
  kinks: number[],
  sway: number
): Vec2[] {
  const segs = kinks.length;
  const segLen = totalLen / segs;
  const pts: Vec2[] = [{ x: ox, y: oy }];
  let x = ox;
  let y = oy;
  let ang = baseAng + sway * 0.4;

  for (let i = 0; i < segs; i++) {
    const u = (i + 1) / segs;
    ang += kinks[i] + sway * (0.28 * u);
    x += Math.cos(ang) * segLen;
    y += Math.sin(ang) * segLen;
    pts.push({ x, y });
  }
  return pts;
}

function samplePolyline(pts: Vec2[], u: number): { x: number; y: number; ang: number } {
  const clamped = Math.max(0, Math.min(1, u));
  const maxIdx = pts.length - 1;
  const scaled = clamped * maxIdx;
  const idx = Math.min(maxIdx - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    ang: Math.atan2(b.y - a.y, b.x - a.x)
  };
}

function strokeOrganicStem(
  g: CanvasRenderingContext2D,
  pts: Vec2[],
  baseWidth: number,
  color: string
) {
  if (pts.length < 2) return;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let i = 0; i < pts.length - 1; i++) {
    const taper = 1 - (i / pts.length) * 0.42;
    g.lineWidth = Math.max(1.1, baseWidth * taper);
    g.beginPath();
    g.moveTo(pts[i].x, pts[i].y);
    g.lineTo(pts[i + 1].x, pts[i + 1].y);
    g.stroke();
  }
}

function softGlow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: string,
  a: number
) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function drawBambooBlade(
  g: CanvasRenderingContext2D,
  len: number,
  wid: number,
  curve: number,
  fill: string
) {
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(
    len * 0.24,
    -wid + curve * 0.4,
    len * 0.62,
    -wid * 0.55 + curve,
    len,
    curve * 0.85
  );
  g.bezierCurveTo(
    len * 0.62,
    wid * 0.48 + curve,
    len * 0.24,
    wid * 0.82 + curve * 0.35,
    0,
    0
  );
  g.closePath();
  g.fill();
}

function drawGinkgoLeaf(
  g: CanvasRenderingContext2D,
  size: number,
  fill: string,
  cleftDepth = 0.68,
  asymmetry = 0,
  petioleMul = 1
) {
  const stemEnd = size * 0.34 * petioleMul;
  g.strokeStyle = fill;
  g.lineWidth = Math.max(1.0, size * 0.035);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(stemEnd * 0.55, size * (0.04 + asymmetry * 0.08), stemEnd, 0);
  g.stroke();

  const bladeLen = size * 0.66;
  const upperSpread = 0.5 + asymmetry * 0.1;
  const lowerSpread = 0.5 - asymmetry * 0.1;
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(stemEnd - 1, 0);
  g.bezierCurveTo(
    stemEnd + bladeLen * 0.3,
    -size * (upperSpread * 0.84),
    stemEnd + bladeLen * 0.72,
    -size * upperSpread,
    stemEnd + bladeLen * 0.96,
    -size * (upperSpread * 0.64)
  );
  g.bezierCurveTo(
    stemEnd + bladeLen * 1.07,
    -size * 0.22,
    stemEnd + bladeLen * 1.02,
    -size * 0.1,
    stemEnd + bladeLen * 0.88,
    -size * 0.045
  );
  g.lineTo(stemEnd + bladeLen * (cleftDepth - 0.16), 0);
  g.lineTo(stemEnd + bladeLen * 0.88, size * 0.045);
  g.bezierCurveTo(
    stemEnd + bladeLen * 1.02,
    size * 0.1,
    stemEnd + bladeLen * 1.07,
    size * 0.22,
    stemEnd + bladeLen * 0.96,
    size * (lowerSpread * 0.64)
  );
  g.bezierCurveTo(
    stemEnd + bladeLen * 0.72,
    size * lowerSpread,
    stemEnd + bladeLen * 0.3,
    size * (lowerSpread * 0.84),
    stemEnd - 1,
    0
  );
  g.closePath();
  g.fill();
}

function drawWillowLeaf(
  g: CanvasRenderingContext2D,
  len: number,
  wid: number,
  droop: number,
  fill: string
) {
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.22, -wid * 0.85, len * 0.62, -wid * 0.6 + droop * 0.4, len, droop);
  g.bezierCurveTo(len * 0.62, wid * 0.55 + droop * 0.4, len * 0.22, wid * 0.55, 0, 0);
  g.closePath();
  g.fill();
}

function drawOliveLeaf(
  g: CanvasRenderingContext2D,
  len: number,
  wid: number,
  bend: number,
  fill: string
) {
  g.strokeStyle = fill;
  g.lineWidth = 1.15;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(len * 0.15, 0);
  g.stroke();

  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(len * 0.13, 0);
  g.bezierCurveTo(
    len * 0.36,
    -wid + bend * 0.3,
    len * 0.74,
    -wid * 0.84 + bend * 0.7,
    len,
    bend
  );
  g.bezierCurveTo(
    len * 0.74,
    wid * 0.84 + bend * 0.7,
    len * 0.36,
    wid + bend * 0.3,
    len * 0.13,
    0
  );
  g.closePath();
  g.fill();
}

const GRAIN_DATA_URI =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.92' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .32  0 0 0 0 .29  0 0 0 0 .24  0 0 0 .45 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

/**
 * High-performance sunlit botanical shadow canvas for INKTEA AuthScreen.
 * Performance architecture:
 * - Static wall gradient & sunlight wash cached on a static background canvas (0ms per frame).
 * - Zero CPU `ctx.filter = blur(...)` inside the animation loop; optical penumbra blur is offloaded
 *   purely to GPU-accelerated CSS filter on the shadow canvas (`1.6px` crisp / `3.8px` soft).
 * - Calm 30fps cadence & automatic pause when tab is hidden for zero input latency.
 */
export function AuthBotanicalCanvas() {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shadowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pickRef = useRef<BotanicalPick | null>(null);
  if (!pickRef.current) {
    pickRef.current = pickRandomMood();
  }

  useEffect(() => {
    const bgCanvas = bgCanvasRef.current;
    const shadowCanvas = shadowCanvasRef.current;
    if (!bgCanvas || !shadowCanvas) return;
    const bgCtx = bgCanvas.getContext('2d');
    const ctx = shadowCanvas.getContext('2d');
    if (!bgCtx || !ctx) return;

    const { scene } = pickRef.current!;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let W = window.innerWidth;
    let H = window.innerHeight;

    const ptr = { x: -9999, y: -9999, active: false };
    let gustPulse = 0;

    const breezeWave = (t: number) =>
      Math.sin(t * 0.52) * 0.52 +
      Math.sin(t * 1.18 + 1.3) * 0.24 +
      Math.pow(Math.max(0, Math.sin(t * 0.24 - 0.6)), 3) * 0.82 +
      gustPulse;

    interface BambooTwig {
      u: number;
      side: number;
      ang: number;
      twigLen: number;
      twigBend: number;
      ph: number;
      leaves: Array<{
        fan: number;
        len: number;
        wid: number;
        curve: number;
        tiltY: number;
        jitter: number;
        sp: number;
      }>;
    }

    interface BambooStalk {
      bx: number;
      baseAng: number;
      h: number;
      w: number;
      kinks: number[];
      ph: number;
      depth: number;
      layer: 'near' | 'mid' | 'far';
      twigs: BambooTwig[];
    }

    interface GinkgoLeafSpec {
      ang: number;
      size: number;
      cleft: number;
      asym: number;
      petioleMul: number;
      tiltY: number;
      ph: number;
      sp: number;
    }

    interface GinkgoSpur {
      u: number;
      items: GinkgoLeafSpec[];
    }

    interface GinkgoSubBranch {
      u: number;
      relAng: number;
      lenRatio: number;
      kinks: number[];
      spurs: GinkgoSpur[];
      bareStub?: boolean;
    }

    interface GinkgoBranch {
      ox: number;
      oy: number;
      ang: number;
      len: number;
      kinks: number[];
      ph: number;
      depth: number;
      layer: 'near' | 'mid' | 'far';
      spurs: GinkgoSpur[];
      subs: GinkgoSubBranch[];
    }

    interface FallingGinkgo {
      x: number;
      y: number;
      vx: number;
      vy: number;
      rot: number;
      vrot: number;
      size: number;
      cleft: number;
      asym: number;
      ph: number;
      alpha: number;
    }

    interface WillowStrand {
      xFrac: number;
      lenFrac: number;
      initLean: number;
      segs: number;
      layer: 'near' | 'far';
      depth: number;
      ph: number;
      leaves: Array<{
        present: boolean;
        side: number;
        ll: number;
        lw: number;
        droop: number;
        extraAng: number;
        tiltY: number;
        jitter: number;
      }>;
    }

    interface OliveLeafSpec {
      u: number;
      side: number;
      spread: number;
      ll: number;
      lw: number;
      bend: number;
      tiltY: number;
      ph: number;
      sp: number;
    }

    interface OliveSubBranch {
      u: number;
      relAng: number;
      lenRatio: number;
      kinks: number[];
      leaves: OliveLeafSpec[];
    }

    interface OliveSpray {
      ox: number;
      oy: number;
      ang: number;
      len: number;
      kinks: number[];
      ph: number;
      depth: number;
      layer: 'near' | 'mid' | 'far';
      leaves: OliveLeafSpec[];
      subs: OliveSubBranch[];
    }

    interface SunCoin {
      x: number;
      y: number;
      rx: number;
      ry: number;
      rot: number;
      ph: number;
      sp: number;
      amp: number;
    }

    interface Mote {
      x: number;
      y: number;
      r: number;
      vx: number;
      vy: number;
      ph: number;
      a: number;
    }

    let bambooStalks: BambooStalk[] = [];
    let ginkgoBranches: GinkgoBranch[] = [];
    let fallingGinkgos: FallingGinkgo[] = [];
    let willowStrands: WillowStrand[] = [];
    let oliveSprays: OliveSpray[] = [];
    let sunCoins: SunCoin[] = [];
    let motes: Mote[] = [];

    const spawnGinkgo = (randomY: boolean, sx?: number, sy?: number): FallingGinkgo => ({
      x: sx ?? rnd(W * 0.14, W * 0.92),
      y: sy ?? (randomY ? rnd(H * 0.08, H * 0.88) : rnd(-70, -20)),
      vx: rnd(-18, -7),
      vy: rnd(12, 22),
      rot: rnd(0, Math.PI * 2),
      vrot: rnd(-0.42, 0.42),
      size: rnd(42, 64),
      cleft: rnd(0.62, 0.76),
      asym: rnd(-0.5, 0.5),
      ph: rnd(0, Math.PI * 2),
      alpha: rnd(0.085, 0.13)
    });

    const buildWildGinkgoSpurs = (rawUs: number[], sizeMul = 1): GinkgoSpur[] =>
      rawUs.map((baseU) => {
        const u = Math.max(0.14, Math.min(0.98, baseU + rnd(-0.045, 0.045)));
        const r = Math.random();
        const fanCount = r < 0.16 ? 1 : r < 0.52 ? 2 : r < 0.86 ? 3 : 4;
        const baseSide = Math.random() < 0.5 ? 1 : -1;
        return {
          u,
          items: Array.from({ length: fanCount }, (_, j) => {
            const spread = (j - (fanCount - 1) / 2) * rnd(0.28, 0.52);
            return {
              ang: baseSide * rnd(0.22, 1.08) + spread + rnd(-0.22, 0.22),
              size: rnd(40, 90) * sizeMul * (1 - u * 0.16) * rnd(0.75, 1.12),
              cleft: rnd(0.56, 0.8),
              asym: rnd(-0.7, 0.7),
              petioleMul: rnd(0.72, 1.48),
              tiltY: rnd(0.62, 1.04),
              ph: rnd(0, Math.PI * 2),
              sp: rnd(0.75, 1.42)
            };
          })
        };
      });

    const buildWildOliveLeaves = (rawUs: number[], sizeMul = 1): OliveLeafSpec[] => {
      const out: OliveLeafSpec[] = [];
      for (const baseU of rawUs) {
        const sizeScale = (1 - baseU * 0.22) * sizeMul;
        if (Math.random() < 0.82) {
          out.push({
            u: Math.max(0.1, Math.min(0.96, baseU + rnd(-0.032, 0.032))),
            side: -1,
            spread: rnd(0.34, 0.96),
            ll: rnd(44, 86) * sizeScale,
            lw: rnd(9.5, 17.5) * sizeScale,
            bend: rnd(-10, 10),
            tiltY: rnd(0.58, 1.02),
            ph: rnd(0, Math.PI * 2),
            sp: rnd(0.82, 1.48)
          });
        }
        if (Math.random() < 0.82) {
          out.push({
            u: Math.max(0.1, Math.min(0.96, baseU + rnd(-0.036, 0.036))),
            side: 1,
            spread: rnd(0.34, 0.96),
            ll: rnd(44, 86) * sizeScale,
            lw: rnd(9.5, 17.5) * sizeScale,
            bend: rnd(-10, 10),
            tiltY: rnd(0.58, 1.02),
            ph: rnd(0, Math.PI * 2),
            sp: rnd(0.82, 1.48)
          });
        }
      }
      return out;
    };

    // Draw the static wall plaster gradient + ambient sunlight once on resize (0ms per frame!)
    const paintStaticBackdrop = () => {
      bgCtx.clearRect(0, 0, W, H);
      if (scene === 'bamboo') {
        const bg = bgCtx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#FBFBF7');
        bg.addColorStop(0.5, '#F6F6F0');
        bg.addColorStop(1, '#EEF0E8');
        bgCtx.fillStyle = bg;
        bgCtx.fillRect(0, 0, W, H);

        // One-time soft sunlit windowpane projection
        bgCtx.save();
        bgCtx.filter = 'blur(18px)';
        bgCtx.fillStyle = 'rgba(255, 253, 240, 0.52)';
        bgCtx.beginPath();
        bgCtx.moveTo(W * 0.22, 0);
        bgCtx.lineTo(W * 0.84, 0);
        bgCtx.lineTo(W * 0.96, H);
        bgCtx.lineTo(W * 0.32, H);
        bgCtx.closePath();
        bgCtx.fill();
        bgCtx.strokeStyle = 'rgba(214, 219, 206, 0.24)';
        bgCtx.lineWidth = 11;
        bgCtx.beginPath();
        bgCtx.moveTo(W * 0.54, 0);
        bgCtx.lineTo(W * 0.66, H);
        bgCtx.moveTo(W * 0.24, H * 0.42);
        bgCtx.lineTo(W * 0.92, H * 0.5);
        bgCtx.stroke();
        bgCtx.restore();
      } else if (scene === 'ginkgo') {
        const bg = bgCtx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#FDF8EC');
        bg.addColorStop(0.5, '#F8F2E4');
        bg.addColorStop(1, '#EFE7D6');
        bgCtx.fillStyle = bg;
        bgCtx.fillRect(0, 0, W, H);
        softGlow(bgCtx, W * 0.18, H * 0.16, Math.max(W, H) * 0.66, '255, 228, 168', 0.3);
        softGlow(bgCtx, W * 0.84, H * 0.82, Math.max(W, H) * 0.44, '246, 214, 158', 0.16);
      } else if (scene === 'willow') {
        const bg = bgCtx.createLinearGradient(0, 0, W * 0.4, H);
        bg.addColorStop(0, '#F7FAF7');
        bg.addColorStop(0.52, '#F2F6F2');
        bg.addColorStop(1, '#EAF1EC');
        bgCtx.fillStyle = bg;
        bgCtx.fillRect(0, 0, W, H);
        softGlow(bgCtx, W * 0.72, H * 0.14, H * 0.68, '255, 253, 240', 0.6);
        softGlow(bgCtx, W * 0.16, H * 0.85, H * 0.52, '182, 212, 192', 0.13);
      } else {
        const bg = bgCtx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#FAF6EC');
        bg.addColorStop(0.5, '#F5EFE3');
        bg.addColorStop(1, '#ECE4D5');
        bgCtx.fillStyle = bg;
        bgCtx.fillRect(0, 0, W, H);
      }
    };

    const initScene = () => {
      if (scene === 'bamboo') {
        const defs = [
          { bx: 0.055, baseAng: -Math.PI / 2 + 0.14, h: 1.15, w: 6.2, kinks: [0.04, -0.02, 0.05, 0.03, -0.02], us: [0.21, 0.34, 0.55, 0.66, 0.83, 0.93], ph: 0.2, depth: 0.96, layer: 'near' as const, sideBias: 1 },
          { bx: 0.135, baseAng: -Math.PI / 2 + 0.04, h: 1.08, w: 4.6, kinks: [-0.03, 0.04, 0.02, -0.03, 0.04], us: [0.29, 0.44, 0.65, 0.78, 0.92], ph: 1.15, depth: 0.78, layer: 'mid' as const, sideBias: 1 },
          { bx: 0.215, baseAng: -Math.PI / 2 + 0.17, h: 0.72, w: 3.4, kinks: [0.03, 0.05, -0.02, 0.04], us: [0.36, 0.58, 0.81, 0.94], ph: 2.35, depth: 0.68, layer: 'mid' as const, sideBias: 1 },
          { bx: 0.015, baseAng: -Math.PI / 2 + 0.22, h: 0.94, w: 4.2, kinks: [0.02, 0.04, 0.03, -0.01], us: [0.32, 0.56, 0.79], ph: 3.1, depth: 0.54, layer: 'far' as const, sideBias: 1 },
          { bx: 0.935, baseAng: -Math.PI / 2 - 0.14, h: 1.12, w: 4.8, kinks: [-0.04, 0.02, -0.05, -0.02, 0.03], us: [0.46, 0.63, 0.84, 0.95], ph: 0.85, depth: 0.88, layer: 'near' as const, sideBias: -1 },
          { bx: 0.855, baseAng: -Math.PI / 2 - 0.06, h: 0.88, w: 3.4, kinks: [0.02, -0.04, -0.02, 0.03], us: [0.54, 0.78, 0.92], ph: 2.05, depth: 0.52, layer: 'far' as const, sideBias: -1 }
        ];
        bambooStalks = defs.map((s) => {
          const twigs: BambooTwig[] = [];
          s.us.forEach((rawU, i) => {
            const u = Math.max(0.16, Math.min(0.97, rawU + rnd(-0.028, 0.028)));
            const side = i % 3 === 2 ? -s.sideBias : s.sideBias;
            const forkCount = i > 0 && Math.random() < 0.32 ? 2 : 1;
            for (let f = 0; f < forkCount; f++) {
              const leafCount = f === 1 ? 2 : [2, 4, 3, 5, 3][i % 5];
              twigs.push({
                u,
                side,
                ang: side * rnd(0.45, 1.24) + (f === 1 ? side * 0.34 : 0),
                twigLen: rnd(38, 102) * (f === 1 ? 0.68 : 1),
                twigBend: rnd(-14, 14),
                ph: rnd(0, Math.PI * 2),
                leaves: Array.from({ length: leafCount }, (_, j) => {
                  const rel = j - (leafCount - 1) / 2;
                  return {
                    fan: rel * rnd(0.2, 0.38) + rnd(-0.1, 0.1),
                    len: rnd(56, 126) * (1 - Math.abs(rel) * 0.12) * rnd(0.84, 1.12),
                    wid: rnd(6.5, 11.6),
                    curve: rnd(6, 20) * (Math.random() < 0.72 ? 1 : -1),
                    tiltY: rnd(0.68, 1.04),
                    jitter: rnd(0, Math.PI * 2),
                    sp: rnd(0.88, 1.55)
                  };
                })
              });
            }
          });
          return {
            bx: s.bx,
            baseAng: s.baseAng,
            h: s.h,
            w: s.w,
            kinks: s.kinks,
            ph: s.ph,
            depth: s.depth,
            layer: s.layer,
            twigs
          };
        });
        motes = Array.from({ length: 28 }, () => ({
          x: rnd(0, W),
          y: rnd(0, H),
          r: rnd(0.8, 1.7),
          vx: rnd(5, 13),
          vy: rnd(-4, 3),
          ph: rnd(0, Math.PI * 2),
          a: rnd(0.18, 0.44)
        }));
      } else if (scene === 'ginkgo') {
        ginkgoBranches = [
          {
            ox: 1.04,
            oy: 0.05,
            ang: 2.48,
            len: 0.56,
            kinks: [0.14, -0.09, 0.18, -0.07, 0.12],
            ph: 0.35,
            depth: 0.96,
            layer: 'near',
            spurs: buildWildGinkgoSpurs([0.19, 0.38, 0.67, 0.84, 0.96], 1.02),
            subs: [
              {
                u: 0.28,
                relAng: -0.62,
                lenRatio: 0.44,
                kinks: [0.12, -0.14, 0.09],
                spurs: buildWildGinkgoSpurs([0.42, 0.8, 0.97], 0.84)
              },
              {
                u: 0.56,
                relAng: 0.56,
                lenRatio: 0.34,
                kinks: [-0.11, 0.16, -0.06],
                spurs: buildWildGinkgoSpurs([0.55, 0.94], 0.8)
              },
              {
                u: 0.74,
                relAng: -0.78,
                lenRatio: 0.14,
                kinks: [0.18, -0.08],
                spurs: buildWildGinkgoSpurs([0.92], 0.68),
                bareStub: true
              }
            ]
          },
          {
            ox: 0.73,
            oy: -0.05,
            ang: 2.02,
            len: 0.37,
            kinks: [-0.14, 0.11, -0.08, 0.15],
            ph: 1.5,
            depth: 0.75,
            layer: 'mid',
            spurs: buildWildGinkgoSpurs([0.27, 0.62, 0.88], 0.86),
            subs: [
              {
                u: 0.44,
                relAng: -0.58,
                lenRatio: 0.38,
                kinks: [-0.12, 0.14],
                spurs: buildWildGinkgoSpurs([0.58, 0.96], 0.74)
              }
            ]
          },
          {
            ox: 1.05,
            oy: 0.33,
            ang: 2.9,
            len: 0.33,
            kinks: [0.1, -0.13, 0.09],
            ph: 2.75,
            depth: 0.56,
            layer: 'far',
            spurs: buildWildGinkgoSpurs([0.3, 0.64, 0.9], 0.88),
            subs: []
          },
          {
            ox: -0.04,
            oy: 0.84,
            ang: -0.48,
            len: 0.43,
            kinks: [-0.15, 0.11, -0.14, 0.08],
            ph: 3.6,
            depth: 0.86,
            layer: 'near',
            spurs: buildWildGinkgoSpurs([0.24, 0.55, 0.77, 0.95], 0.9),
            subs: [
              {
                u: 0.41,
                relAng: 0.6,
                lenRatio: 0.35,
                kinks: [0.14, -0.1],
                spurs: buildWildGinkgoSpurs([0.5, 0.94], 0.76)
              }
            ]
          }
        ];
        fallingGinkgos = Array.from({ length: 5 }, () => spawnGinkgo(true));
      } else if (scene === 'willow') {
        const defs = [
          { xFrac: 0.028, lenFrac: 0.74, initLean: 0.06, layer: 'far' as const, depth: 0.62 },
          { xFrac: 0.062, lenFrac: 0.94, initLean: -0.04, layer: 'near' as const, depth: 0.96 },
          { xFrac: 0.115, lenFrac: 0.58, initLean: 0.08, layer: 'near' as const, depth: 0.84 },
          { xFrac: 0.152, lenFrac: 0.86, initLean: 0.02, layer: 'far' as const, depth: 0.68 },
          { xFrac: 0.232, lenFrac: 0.49, initLean: -0.06, layer: 'near' as const, depth: 0.86 },
          { xFrac: 0.345, lenFrac: 0.31, initLean: 0.05, layer: 'far' as const, depth: 0.52 },
          { xFrac: 0.73, lenFrac: 0.42, initLean: -0.05, layer: 'far' as const, depth: 0.56 },
          { xFrac: 0.815, lenFrac: 0.81, initLean: 0.04, layer: 'near' as const, depth: 0.9 },
          { xFrac: 0.86, lenFrac: 0.53, initLean: -0.07, layer: 'far' as const, depth: 0.64 },
          { xFrac: 0.94, lenFrac: 0.73, initLean: 0.03, layer: 'near' as const, depth: 0.8 }
        ];
        willowStrands = defs.map((d, idx) => {
          const segs = Math.max(10, Math.round(d.lenFrac * 24));
          let prevSide = idx % 2 === 0 ? 1 : -1;
          return {
            ...d,
            segs,
            ph: idx * 0.68 + rnd(0, 0.7),
            leaves: Array.from({ length: segs }, (_, j) => {
              const side = Math.random() < 0.74 ? -prevSide : prevSide;
              prevSide = side;
              return {
                present: Math.random() > 0.2,
                side,
                ll: rnd(32, 68) * (1 - (j / segs) * 0.26),
                lw: rnd(4.6, 8.2),
                droop: rnd(4, 14) * side,
                extraAng: rnd(-0.22, 0.24),
                tiltY: rnd(0.65, 1.04),
                jitter: rnd(0, Math.PI * 2)
              };
            })
          };
        });
        motes = Array.from({ length: 24 }, () => ({
          x: rnd(0, W),
          y: rnd(0, H),
          r: rnd(1.0, 2.0),
          vx: rnd(12, 24),
          vy: rnd(-3, 5),
          ph: rnd(0, Math.PI * 2),
          a: rnd(0.28, 0.56)
        }));
      } else {
        oliveSprays = [
          {
            ox: -0.04,
            oy: 0.05,
            ang: 0.38,
            len: 0.54,
            kinks: [0.13, -0.1, 0.16, -0.08, 0.12],
            ph: 0.25,
            depth: 0.96,
            layer: 'near',
            leaves: buildWildOliveLeaves([0.16, 0.31, 0.49, 0.65, 0.79, 0.91], 1.02),
            subs: [
              {
                u: 0.32,
                relAng: 0.58,
                lenRatio: 0.42,
                kinks: [0.12, -0.14, 0.08],
                leaves: buildWildOliveLeaves([0.28, 0.56, 0.84], 0.82)
              },
              {
                u: 0.61,
                relAng: -0.52,
                lenRatio: 0.34,
                kinks: [-0.14, 0.11],
                leaves: buildWildOliveLeaves([0.34, 0.72], 0.78)
              }
            ]
          },
          {
            ox: 0.19,
            oy: -0.06,
            ang: 1.12,
            len: 0.4,
            kinks: [-0.12, 0.15, -0.1, 0.08],
            ph: 1.4,
            depth: 0.76,
            layer: 'mid',
            leaves: buildWildOliveLeaves([0.22, 0.44, 0.64, 0.84], 0.88),
            subs: [
              {
                u: 0.46,
                relAng: -0.54,
                lenRatio: 0.34,
                kinks: [-0.11, 0.13],
                leaves: buildWildOliveLeaves([0.38, 0.78], 0.74)
              }
            ]
          },
          {
            ox: -0.05,
            oy: 0.38,
            ang: 0.14,
            len: 0.34,
            kinks: [0.09, -0.11, 0.12],
            ph: 2.55,
            depth: 0.56,
            layer: 'far',
            leaves: buildWildOliveLeaves([0.26, 0.52, 0.78], 0.86),
            subs: []
          },
          {
            ox: 1.04,
            oy: 0.87,
            ang: -2.52,
            len: 0.39,
            kinks: [-0.13, 0.11, -0.15, 0.09],
            ph: 3.4,
            depth: 0.86,
            layer: 'near',
            leaves: buildWildOliveLeaves([0.2, 0.41, 0.62, 0.83], 0.9),
            subs: [
              {
                u: 0.44,
                relAng: 0.54,
                lenRatio: 0.34,
                kinks: [0.13, -0.09],
                leaves: buildWildOliveLeaves([0.36, 0.78], 0.74)
              }
            ]
          },
          {
            ox: 1.02,
            oy: 0.09,
            ang: 2.76,
            len: 0.28,
            kinks: [0.11, -0.09, 0.1],
            ph: 4.5,
            depth: 0.52,
            layer: 'far',
            leaves: buildWildOliveLeaves([0.32, 0.62, 0.88], 0.82),
            subs: []
          }
        ];

        sunCoins = [
          ...Array.from({ length: 16 }, () => ({
            x: rnd(W * 0.03, W * 0.38),
            y: rnd(H * 0.04, H * 0.68),
            rx: rnd(12, 34),
            ry: rnd(9, 25),
            rot: rnd(-0.5, 0.5),
            ph: rnd(0, Math.PI * 2),
            sp: rnd(0.7, 1.45),
            amp: rnd(6, 15)
          })),
          ...Array.from({ length: 8 }, () => ({
            x: rnd(W * 0.66, W * 0.96),
            y: rnd(H * 0.54, H * 0.95),
            rx: rnd(11, 28),
            ry: rnd(8, 22),
            rot: rnd(-0.5, 0.5),
            ph: rnd(0, Math.PI * 2),
            sp: rnd(0.7, 1.45),
            amp: rnd(6, 14)
          }))
        ];
      }
    };

    const resize = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      bgCanvas.width = W;
      bgCanvas.height = H;
      bgCanvas.style.width = `${W}px`;
      bgCanvas.style.height = `${H}px`;

      // Render animated shadow layer at 1x CSS resolution (blurred softly on GPU via CSS filter)
      shadowCanvas.width = W;
      shadowCanvas.height = H;
      shadowCanvas.style.width = `${W}px`;
      shadowCanvas.style.height = `${H}px`;

      paintStaticBackdrop();
      initScene();
    };

    resize();

    const onPointerMove = (e: PointerEvent) => {
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      ptr.active = true;
    };
    const onPointerLeave = () => {
      ptr.active = false;
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('main')) return;
      gustPulse = Math.min(1.4, gustPulse + 0.95);
      if (scene === 'ginkgo') {
        fallingGinkgos.push(spawnGinkgo(false, e.clientX, e.clientY));
        if (fallingGinkgos.length > 10) fallingGinkgos.shift();
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('click', onClick);

    // Pure vector shadow drawing — zero CPU ctx.filter blur per frame!
    const renderBamboo = (t: number, dt: number, gust: number) => {
      ctx.clearRect(0, 0, W, H);
      const ptrX = ptr.active ? ptr.x / W - 0.5 : 0;

      for (const s of bambooStalks) {
        const sway = (gust * 0.075 + Math.sin(t * 0.72 + s.ph) * 0.028) * s.depth + ptrX * 0.04;
        const pts = buildOrganicStem(s.bx * W, H + 20, s.baseAng, s.h * H, s.kinks, sway);

        const alpha = s.layer === 'near' ? 0.115 : s.layer === 'mid' ? 0.08 : 0.048;
        const fillCol = `rgba(34, 46, 38, ${alpha.toFixed(3)})`;
        strokeOrganicStem(ctx, pts, s.w, fillCol);

        const drawnNodes = new Set<number>();
        for (const tw of s.twigs) {
          const pt = samplePolyline(pts, tw.u);
          const nodeKey = Math.round(tw.u * 100);
          if (!drawnNodes.has(nodeKey)) {
            drawnNodes.add(nodeKey);
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.ang + Math.PI / 2);
            ctx.strokeStyle = `rgba(34, 46, 38, ${(alpha * 1.25).toFixed(3)})`;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(-s.w * 0.76, 0);
            ctx.lineTo(s.w * 0.76, 0);
            ctx.stroke();
            ctx.restore();
          }

          const twAng = tw.ang + sway * 1.45 + Math.sin(t * 1.45 + tw.ph + gust) * 0.085;
          const tx = pt.x + Math.sin(twAng) * tw.twigLen;
          const ty = pt.y - Math.cos(twAng) * tw.twigLen;

          ctx.strokeStyle = `rgba(34, 46, 38, ${(alpha * 0.82).toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.quadraticCurveTo(
            (pt.x + tx) * 0.5 + tw.twigBend * 0.4,
            (pt.y + ty) * 0.5 + tw.twigBend * 0.4,
            tx,
            ty
          );
          ctx.stroke();

          for (const lf of tw.leaves) {
            const flutter = Math.sin(t * 2.05 * lf.sp + lf.jitter + gust * 1.7) * 0.095;
            const lang = twAng - Math.PI / 2 + lf.fan + flutter + 0.34 * tw.side;
            ctx.save();
            ctx.translate(tx, ty);
            ctx.rotate(lang);
            ctx.scale(1, lf.tiltY);
            drawBambooBlade(ctx, lf.len, lf.wid, lf.curve, fillCol);
            ctx.restore();
          }
        }
      }

      for (const m of motes) {
        m.x += (m.vx + gust * 14) * dt;
        m.y += (m.vy + Math.sin(t + m.ph) * 4) * dt;
        if (m.x > W + 10) m.x = -10;
        if (m.y < -10) m.y = H + 10;
        if (m.y > H + 10) m.y = -10;
        const a = m.a * (0.55 + 0.45 * Math.sin(t * 1.7 + m.ph));
        ctx.fillStyle = `rgba(255, 252, 236, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const renderGinkgo = (t: number, dt: number, gust: number) => {
      ctx.clearRect(0, 0, W, H);
      const ptrX = ptr.active ? (ptr.x / W - 0.5) * 0.12 : 0;
      const scaleBase = Math.min(W, H);

      const drawSpursOnStem = (pts: Vec2[], spurs: GinkgoSpur[], fillCol: string) => {
        for (const sp of spurs) {
          const pt = samplePolyline(pts, sp.u);
          for (const lf of sp.items) {
            const flutter = Math.sin(t * 1.45 * lf.sp + lf.ph + gust * 1.35) * 0.12;
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.ang + lf.ang + flutter);
            ctx.scale(1, lf.tiltY);
            drawGinkgoLeaf(ctx, lf.size, fillCol, lf.cleft, lf.asym, lf.petioleMul);
            ctx.restore();
          }
        }
      };

      for (const b of ginkgoBranches) {
        const sway = (gust * 0.068 + Math.sin(t * 0.7 + b.ph) * 0.028) * b.depth + ptrX * 0.28;
        const len = b.len * scaleBase;
        const pts = buildOrganicStem(b.ox * W, b.oy * H, b.ang, len, b.kinks, sway);

        const alpha = b.layer === 'near' ? 0.112 : b.layer === 'mid' ? 0.078 : 0.048;
        const fillCol = `rgba(74, 56, 34, ${alpha.toFixed(3)})`;
        strokeOrganicStem(ctx, pts, b.layer === 'near' ? 4.8 : b.layer === 'mid' ? 3.8 : 3.2, fillCol);
        drawSpursOnStem(pts, b.spurs, fillCol);

        for (const sub of b.subs) {
          const origin = samplePolyline(pts, sub.u);
          const subPts = buildOrganicStem(
            origin.x,
            origin.y,
            origin.ang + sub.relAng,
            len * sub.lenRatio,
            sub.kinks,
            sway * 0.9
          );
          strokeOrganicStem(ctx, subPts, sub.bareStub ? 2.1 : b.layer === 'near' ? 2.9 : 2.3, fillCol);
          drawSpursOnStem(subPts, sub.spurs, fillCol);
        }
      }

      for (let i = 0; i < fallingGinkgos.length; i++) {
        const f = fallingGinkgos[i];
        f.x += (f.vx - gust * 18 + Math.sin(t * 1.1 + f.ph) * 14) * dt;
        f.y += (f.vy + Math.cos(t * 0.85 + f.ph) * 5) * dt;
        f.rot += (f.vrot + Math.sin(t * 1.5 + f.ph) * 0.34) * dt;
        if (f.y > H + 70 || f.x < -90 || f.x > W + 90) {
          fallingGinkgos[i] = spawnGinkgo(false);
          continue;
        }
        const rock = 0.6 + 0.4 * Math.abs(Math.cos(t * 1.25 + f.ph));
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.scale(1, rock);
        drawGinkgoLeaf(ctx, f.size, `rgba(82, 62, 36, ${f.alpha.toFixed(3)})`, f.cleft, f.asym, 1);
        ctx.restore();
      }
    };

    const renderWillow = (t: number, dt: number, gust: number) => {
      ctx.clearRect(0, 0, W, H);

      for (const st of willowStrands) {
        const rootX = st.xFrac * W;
        const rootY = -12;
        const totalH = st.lenFrac * H;
        const segH = totalH / st.segs;

        const pts: Vec2[] = [{ x: rootX, y: rootY }];
        let curX = rootX;
        let curY = rootY;

        for (let j = 1; j <= st.segs; j++) {
          const u = j / st.segs;
          const localGust =
            Math.sin(st.xFrac * 5.2 - t * 0.95 - u * 1.4 + st.ph) * 0.55 +
            Math.sin(t * 1.65 - u * 2.2 + st.ph) * 0.22 +
            gust * 0.65;

          let dx = (st.initLean * 14 + localGust * 17 * Math.pow(u, 1.12)) * st.depth;
          if (ptr.active) {
            const ddx = curX - ptr.x;
            const ddy = curY - ptr.y;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < 46000 && d2 > 1) {
              const d = Math.sqrt(d2);
              dx += (ddx / d) * (1 - d / 215) * 26 * u;
            }
          }
          curX += dx;
          curY += segH;
          pts.push({ x: curX, y: curY });
        }

        const alpha = (st.layer === 'near' ? 0.11 : 0.056) * st.depth;
        const fillCol = `rgba(38, 60, 48, ${alpha.toFixed(3)})`;
        strokeOrganicStem(
          ctx,
          pts,
          (st.layer === 'near' ? 2.1 : 1.5) * st.depth,
          `rgba(38, 60, 48, ${(alpha * 0.85).toFixed(3)})`
        );

        for (let j = 2; j < pts.length; j++) {
          const lf = st.leaves[j - 1];
          if (!lf.present) continue;
          const pPrev = pts[j - 1];
          const pCur = pts[j];
          const tang = Math.atan2(pCur.y - pPrev.y, pCur.x - pPrev.x);
          const flutter = Math.sin(t * 2.05 + lf.jitter + gust * 1.55) * 0.13;
          const lang = tang + lf.side * 0.4 + lf.extraAng + flutter;
          ctx.save();
          ctx.translate(pCur.x, pCur.y);
          ctx.rotate(lang);
          ctx.scale(1, lf.tiltY);
          drawWillowLeaf(ctx, lf.ll, lf.lw, lf.droop, fillCol);
          ctx.restore();
        }
      }

      for (const c of motes) {
        c.x += (c.vx + gust * 18) * dt;
        c.y += (c.vy + Math.sin(t * 1.2 + c.ph) * 8) * dt;
        if (c.x > W + 16) {
          c.x = -16;
          c.y = rnd(0, H);
        }
        if (c.y > H + 16) c.y = -16;
        if (c.y < -16) c.y = H + 16;
        const a = c.a * (0.65 + 0.35 * Math.sin(t * 1.6 + c.ph));
        ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const renderOlive = (t: number, gust: number) => {
      ctx.clearRect(0, 0, W, H);
      const ptrX = ptr.active ? (ptr.x / W - 0.5) * 0.14 : 0;
      const ptrY = ptr.active ? (ptr.y / H - 0.5) * 0.14 : 0;
      const scaleBase = Math.min(W, H);

      const drawLeavesOnStem = (
        pts: Vec2[],
        leaves: OliveLeafSpec[],
        fillCol: string,
        tipSize: number
      ) => {
        for (const lf of leaves) {
          const pt = samplePolyline(pts, lf.u);
          const flutter = Math.sin(t * 1.7 * lf.sp + lf.ph + gust * 1.35) * 0.11;
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.ang + lf.side * lf.spread + flutter + ptrY * 0.18);
          ctx.scale(1, lf.tiltY);
          drawOliveLeaf(ctx, lf.ll, lf.lw, lf.bend, fillCol);
          ctx.restore();
        }
        const tip = samplePolyline(pts, 1);
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(tip.ang + Math.sin(t * 1.5 + tip.x * 0.01) * 0.08);
        drawOliveLeaf(ctx, tipSize, tipSize * 0.21, 3, fillCol);
        ctx.restore();
      };

      for (const s of oliveSprays) {
        const sway = (gust * 0.074 + Math.sin(t * 0.78 + s.ph) * 0.032) * s.depth + ptrX * 0.32;
        const len = s.len * scaleBase;
        const pts = buildOrganicStem(s.ox * W, s.oy * H, s.ang, len, s.kinks, sway);

        const alpha = s.layer === 'near' ? 0.112 : s.layer === 'mid' ? 0.078 : 0.048;
        const fillCol = `rgba(48, 56, 44, ${alpha.toFixed(3)})`;
        strokeOrganicStem(ctx, pts, s.layer === 'near' ? 4.2 : s.layer === 'mid' ? 3.2 : 2.6, fillCol);
        drawLeavesOnStem(pts, s.leaves, fillCol, 48);

        for (const sub of s.subs) {
          const origin = samplePolyline(pts, sub.u);
          const subPts = buildOrganicStem(
            origin.x,
            origin.y,
            origin.ang + sub.relAng,
            len * sub.lenRatio,
            sub.kinks,
            sway * 0.85
          );
          strokeOrganicStem(ctx, subPts, s.layer === 'near' ? 2.5 : 2.0, fillCol);
          drawLeavesOnStem(subPts, sub.leaves, fillCol, 38);
        }
      }

      for (const c of sunCoins) {
        const ox = Math.sin(t * c.sp + c.ph) * c.amp + gust * 14;
        const oy = Math.cos(t * c.sp * 0.8 + c.ph) * (c.amp * 0.6);
        const pulse = 0.45 + 0.55 * Math.sin(t * (c.sp * 1.1) + c.ph * 1.7);
        const alpha = 0.16 + 0.24 * pulse;

        ctx.save();
        ctx.translate(c.x + ox, c.y + oy);
        ctx.rotate(c.rot);
        ctx.scale(1, c.ry / c.rx);
        const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, c.rx);
        gr.addColorStop(0, `rgba(255, 250, 232, ${alpha.toFixed(3)})`);
        gr.addColorStop(0.62, `rgba(255, 245, 214, ${(alpha * 0.55).toFixed(3)})`);
        gr.addColorStop(1, 'rgba(255, 245, 214, 0)');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, 0, c.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    let rafId = 0;
    let lastDraw = 0;
    let elapsed = 0;

    const tick = (now: number) => {
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
      if (document.hidden) return;
      if (lastDraw !== 0 && now - lastDraw < FRAME_INTERVAL_MS) return;

      const dt = lastDraw === 0 ? 0.016 : Math.min(0.06, (now - lastDraw) / 1000);
      lastDraw = now;
      elapsed += dt;
      gustPulse *= Math.pow(0.18, dt);

      const gust = breezeWave(elapsed);
      if (scene === 'bamboo') renderBamboo(elapsed, dt, gust);
      else if (scene === 'ginkgo') renderGinkgo(elapsed, dt, gust);
      else if (scene === 'willow') renderWillow(elapsed, dt, gust);
      else renderOlive(elapsed, gust);
    };

    tick(performance.now());

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('click', onClick);
    };
  }, []);

  const cssBlurPx = pickRef.current.sharpness === 'crisp' ? 1.8 : 4.2;

  return (
    <>
      <canvas
        ref={bgCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 w-full h-full pointer-events-none select-none"
      />
      <canvas
        ref={shadowCanvasRef}
        aria-hidden="true"
        data-scene={pickRef.current.scene}
        data-sharpness={pickRef.current.sharpness}
        className="fixed inset-0 w-full h-full pointer-events-none select-none mix-blend-multiply"
        style={{
          filter: `blur(${cssBlurPx}px)`,
          transform: 'translateZ(0)'
        }}
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none opacity-[0.24] mix-blend-multiply"
        style={{ backgroundImage: GRAIN_DATA_URI }}
      />
    </>
  );
}
