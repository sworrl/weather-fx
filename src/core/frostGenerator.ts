import {
  createSeededRng,
  generateSpectralField2D,
  generateTurbulenceSeries1D,
  hashSeed,
} from './spectralNoise';

/**
 * FFT-driven procedural frost, snow-drift, and freezing-rain glaze texture
 * generator. Synthesizes 6 distinct anisotropic 2D FFT variants per power level
 * and assigns independent corner variants, windward sizing, phase offsets,
 * and opacity per DOM element so frost never looks cloned or uniform.
 */

export type SurfaceMode = 'none' | 'frost' | 'glaze';
export type PowerLevel = 1 | 2 | 3 | 4;

const VARIANT_COUNT = 6;
const CAP_HEIGHTS: Record<PowerLevel, number> = { 1: 3, 2: 7, 3: 12, 4: 18 };
const ICICLE_HEIGHTS = [5, 8, 12, 17] as const;

type FrostUrlMode = 'blob' | 'data';

interface FrostVariantTextures {
  frostTopUrl: string;
  frostTrUrl: string;
  frostTlUrl: string;
  frostBlUrl: string;
  frostBrUrl: string;
}

interface SurfaceCacheEntry {
  snowCapUrl: string;
  snowTileUrl: string;
  icicleUrl: string;
  capHeightPx: number;
  icicleHeightPx: number;
  variants: FrostVariantTextures[];
  targetVariants: number;
  blobUrls: string[];
  baseDone: { cap: boolean; tile: boolean; icicle: boolean };
  pendingVariants: Map<number, Partial<FrostVariantTextures>>;
  enqueuedVariants: Set<number>;
  notifiedBaseV0: boolean;
  baseEnqueued: boolean;
}

const CACHE = new Map<string, SurfaceCacheEntry>();
const listeners = new Set<() => void>();
const jobQueue: Array<() => void> = [];

function detectDefaultUrlMode(): FrostUrlMode {
  if (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.toBlob === 'function'
  ) {
    return 'blob';
  }
  return 'data';
}

let urlMode: FrostUrlMode = detectDefaultUrlMode();
let cspListenerAttached = false;
let assetsVersion = 0;
let notifyTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let pumpScheduled = false;

function revokeEntryBlobs(entry: SurfaceCacheEntry): void {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
    entry.blobUrls.length = 0;
    return;
  }
  for (let i = 0; i < entry.blobUrls.length; i++) {
    try {
      URL.revokeObjectURL(entry.blobUrls[i]!);
    } catch {
      /* ignore */
    }
  }
  entry.blobUrls.length = 0;
}

function queueNotify(): void {
  if (notifyTimer !== null) return;
  notifyTimer = globalThis.setTimeout(() => {
    notifyTimer = null;
    assetsVersion++;
    listeners.forEach((cb) => {
      try {
        cb();
      } catch {
        /* ignore subscriber errors */
      }
    });
  }, 50);
}

/**
 * Switch how frost textures are exposed to CSS (`blob:` object URLs or `data:` URLs).
 * Revokes existing blob URLs, clears cached entries, and notifies subscribers.
 */
export function setFrostTextureUrlMode(mode: 'auto' | 'blob' | 'data'): void {
  urlMode = mode === 'auto' ? detectDefaultUrlMode() : mode;
  for (const entry of CACHE.values()) {
    revokeEntryBlobs(entry);
  }
  CACHE.clear();
  jobQueue.length = 0;
  queueNotify();
}

export function getFrostAssetsVersion(): number {
  return assetsVersion;
}

export function subscribeFrostAssets(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function ensureCspListener(): void {
  if (cspListenerAttached || typeof document === 'undefined') return;
  cspListenerAttached = true;
  document.addEventListener('securitypolicyviolation', (e) => {
    if (urlMode === 'blob' && typeof e.blockedURI === 'string' && e.blockedURI.startsWith('blob')) {
      setFrostTextureUrlMode('data');
    }
  });
}

function encodeCanvas(canvas: HTMLCanvasElement): Promise<string> {
  if (urlMode === 'blob') {
    return new Promise<string>((resolve) => {
      try {
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(URL.createObjectURL(blob));
          } else {
            resolve(canvas.toDataURL('image/png'));
          }
        }, 'image/png');
      } catch {
        resolve(canvas.toDataURL('image/png'));
      }
    });
  }
  return Promise.resolve(canvas.toDataURL('image/png'));
}

function pumpJobs(deadline?: IdleDeadline): void {
  pumpScheduled = false;
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let ran = 0;
  while (jobQueue.length > 0) {
    if (ran > 0) {
      if (deadline) {
        if (deadline.timeRemaining() <= 6) break;
      } else {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - start >= 12) break;
      }
    }
    const job = jobQueue.shift()!;
    ran++;
    try {
      job();
    } catch {
      /* ignore individual texture job error */
    }
  }
  if (jobQueue.length > 0) {
    schedulePump();
  }
}

function schedulePump(): void {
  if (pumpScheduled || jobQueue.length === 0 || typeof window === 'undefined') return;
  pumpScheduled = true;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback((deadline) => pumpJobs(deadline), { timeout: 800 });
  } else {
    globalThis.setTimeout(() => pumpJobs(), 32);
  }
}

function trackBlobUrl(key: string, entry: SurfaceCacheEntry, url: string): boolean {
  if (CACHE.get(key) !== entry) {
    if (url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
    return false;
  }
  if (url.startsWith('blob:')) {
    entry.blobUrls.push(url);
  }
  return true;
}

function checkEntryMilestone(key: string, entry: SurfaceCacheEntry, extraVariantCompleted: boolean): void {
  if (CACHE.get(key) !== entry) return;
  const baseReady = entry.baseDone.cap && entry.baseDone.tile && entry.baseDone.icicle;
  if (!entry.notifiedBaseV0) {
    if (baseReady && entry.variants.length >= 1) {
      entry.notifiedBaseV0 = true;
      queueNotify();
    }
    return;
  }
  if (extraVariantCompleted) {
    queueNotify();
  }
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function hash1d(i: number, seed: number): number {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function valueNoise1d(x: number, period: number | null, seed: number): number {
  const xi = Math.floor(x);
  const f = x - xi;
  const u = f * f * (3 - 2 * f);
  const i0 = period ? ((xi % period) + period) % period : xi;
  const i1 = period ? ((xi + 1) % period + period) % period : xi + 1;
  const v0 = hash1d(i0, seed);
  const v1 = hash1d(i1, seed);
  return v0 + (v1 - v0) * u;
}

function ridgedFbm(t: number, periodic: boolean, seed: number): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 6;
  let norm = 0;
  for (let oct = 0; oct < 5; oct++) {
    const n = valueNoise1d(t * freq, periodic ? freq : null, seed + oct * 37);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    freq *= 2;
    amp *= 0.52;
  }
  return sum / norm;
}

function renderSnowStrip(
  power: PowerLevel,
  dark: boolean,
  periodic: boolean,
  globalSeed: number,
): { canvas: HTMLCanvasElement | null; displayH: number } {
  const W = 512;
  const H = 36;
  const pair = createCanvas(W, H);
  if (!pair) return { canvas: null, displayH: 8 };
  const [canvas, ctx] = pair;

  const maxDriftPx = ([3.2, 8.5, 16, 26] as const)[power - 1] ?? 8.5;
  const seed = hashSeed(`${globalSeed}:${periodic ? 'tile' : 'cap'}:${power}`);
  const rng = createSeededRng(seed + 13);
  const fftDrift = generateTurbulenceSeries1D(64, seed + 71, 5 / 3);

  const heights = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const t = x / (W - 1);
    const edgeTaper = periodic ? 1 : Math.pow(Math.sin(Math.PI * t), 0.34);
    const macro = ridgedFbm(t, periodic, seed);
    const fIdx = Math.min(63, Math.floor(t * 64));
    const fftMod = (fftDrift[fIdx] ?? 0) * 0.22;
    const micro = (valueNoise1d(t * 96, periodic ? 96 : null, seed + 503) - 0.5) * 0.14;
    const h = Math.max(1.2, (0.28 + 0.68 * macro + fftMod + micro) * maxDriftPx * edgeTaper);
    heights[x] = h;
  }

  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x < W; x++) {
    ctx.lineTo(x, H - (heights[x] ?? 0));
  }
  ctx.lineTo(W - 1, H);
  ctx.closePath();

  const bodyGrad = ctx.createLinearGradient(0, H - maxDriftPx, 0, H);
  if (dark) {
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.42, '#eef7ff');
    bodyGrad.addColorStop(0.82, '#cfe8fc');
    bodyGrad.addColorStop(1, '#9fc8eb');
  } else {
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.5, '#f0f7ff');
    bodyGrad.addColorStop(0.86, '#cde3f7');
    bodyGrad.addColorStop(1, '#8fb8df');
  }
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.beginPath();
  for (let x = 0; x < W; x++) {
    const y = H - (heights[x] ?? 0);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.fillStyle = dark ? 'rgba(100, 148, 198, 0.32)' : 'rgba(56, 98, 145, 0.28)';
  ctx.fillRect(0, H - 1.5, W, 1.5);

  const sparkles = 70 + power * 55;
  for (let i = 0; i < sparkles; i++) {
    const x = Math.floor(rng() * W);
    const bankH = heights[x] ?? 0;
    if (bankH < 2.5) continue;
    const y = H - 1 - rng() * (bankH - 1.5);
    const sz = rng() > 0.72 ? 1.4 : 0.9;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(255,255,255,0.9)' : 'rgba(147,197,253,0.55)';
    ctx.fillRect(x, y, sz, sz);
  }

  return { canvas, displayH: CAP_HEIGHTS[power] };
}

function drawDendrite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  order: number,
  alpha: number,
  dark: boolean,
  rng: () => number,
) {
  if (length < 2.2 || order > 2) return;

  const segments = order === 0 ? 4 : order === 1 ? 3 : 2;
  let cx = x;
  let cy = y;
  let curAngle = angle;

  const pts: [number, number][] = [[cx, cy]];
  const stepLen = length / segments;
  for (let s = 0; s < segments; s++) {
    curAngle += (rng() - 0.5) * (order === 0 ? 0.16 : 0.12);
    cx += Math.cos(curAngle) * stepLen;
    cy += Math.sin(curAngle) * stepLen;
    pts.push([cx, cy]);
  }

  if (order <= 1) {
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.strokeStyle = dark
      ? `rgba(147, 197, 253, ${(alpha * 0.34).toFixed(3)})`
      : `rgba(56, 189, 248, ${(alpha * 0.28).toFixed(3)})`;
    ctx.lineWidth = width + 1.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
  ctx.strokeStyle = dark
    ? `rgba(241, 248, 255, ${alpha.toFixed(3)})`
    : `rgba(255, 255, 255, ${Math.min(0.95, alpha * 1.1).toFixed(3)})`;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();

  if (order >= 2) return;

  const branchCount = order === 0 ? 3 + Math.floor(rng() * 4) : 2 + Math.floor(rng() * 3);
  for (let b = 0; b < branchCount; b++) {
    const frac = 0.22 + (b / branchCount) * 0.72;
    const idx = Math.min(pts.length - 2, Math.floor(frac * (pts.length - 1)));
    const p0 = pts[idx]!;
    const p1 = pts[idx + 1]!;
    const localT = frac * (pts.length - 1) - idx;
    const bx = p0[0] + (p1[0] - p0[0]) * localT;
    const by = p0[1] + (p1[1] - p0[1]) * localT;
    const stemAngle = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    const scale = 1 - frac * 0.52;

    for (const side of [-1, 1]) {
      if (rng() > 0.88) continue;
      const spread = 0.96 + (rng() - 0.5) * 0.16;
      const childLen = length * (order === 0 ? 0.36 : 0.44) * scale * (0.75 + rng() * 0.45);
      drawDendrite(
        ctx,
        bx,
        by,
        stemAngle + side * spread,
        childLen,
        Math.max(0.4, width * 0.65),
        order + 1,
        alpha * 0.88,
        dark,
        rng,
      );
    }
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function samplePeriodic1D(arr: Float32Array, u: number): number {
  const n = arr.length;
  const x = (((u % 1) + 1) % 1) * n;
  const i0 = Math.floor(x) % n;
  const i1 = (i0 + 1) % n;
  const f = x - Math.floor(x);
  return arr[i0]! * (1 - f) + arr[i1]! * f;
}

function sampleBilinearField(field: Float32Array, size: number, u: number, v: number, wrapX = false): number {
  const fx = (wrapX ? ((u % 1) + 1) % 1 : Math.max(0, Math.min(0.9999, u))) * (wrapX ? size : size - 1);
  const fy = Math.max(0, Math.min(0.9999, v)) * (size - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = wrapX ? (x0 + 1) % size : Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const v00 = field[y0 * size + x0]!;
  const v10 = field[y0 * size + x1]!;
  const v01 = field[y1 * size + x0]!;
  const v11 = field[y1 * size + x1]!;
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * ty;
}

function renderCornerFrost(
  corner: 'tr' | 'tl' | 'bl' | 'br',
  power: PowerLevel,
  dark: boolean,
  variantIdx: number,
  globalSeed: number,
): HTMLCanvasElement | null {
  const W = 280;
  const H = 190;
  const pair = createCanvas(W, H);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  const seed = hashSeed(`${globalSeed}:${corner}:v${variantIdx}:p${power}`);
  const rng = createSeededRng(seed);

  const originX = corner === 'tr' || corner === 'br' ? W : 0;
  const originY = corner === 'bl' || corner === 'br' ? H : 0;
  const dirX = originX === 0 ? 1 : -1;
  const dirY = originY === 0 ? 1 : -1;

  // Bounded reach & opacity keep frost concentrated along corners/edges with clear card centers
  const reachScales = [0.36, 0.56, 0.76, 0.94] as const;
  const baseOpacities = [0.07, 0.16, 0.27, 0.40] as const;
  const frondCounts = [5, 11, 18, 28] as const;
  const stippleCounts = [110, 420, 980, 1850] as const;
  const crystalAlphas = [0.36, 0.58, 0.78, 0.94] as const;

  const reachScale = (reachScales[power - 1] ?? 0.56) * (0.9 + (variantIdx % 3) * 0.06);
  const fieldSize = 64;
  const field = generateSpectralField2D(fieldSize, {
    seed,
    beta: 2.1 + (variantIdx % 2) * 0.45,
    anisotropy: 1.35 + (variantIdx % 3) * 0.55,
    windAngleRad: ((variantIdx * 37 + (corner === 'tl' ? 15 : corner === 'tr' ? 155 : -25)) * Math.PI) / 180,
  });

  // Paint FFT-modulated subsurface condensation glaze onto 96x64 buffer with edge taper
  const hazeW = 96;
  const hazeH = 64;
  const hazeCanvas = createCanvas(hazeW, hazeH);
  if (hazeCanvas) {
    const [hc, hCtx] = hazeCanvas;
    const img = hCtx.createImageData(hazeW, hazeH);
    const data = img.data;
    const baseOpacity = baseOpacities[power - 1] ?? 0.16;
    for (let y = 0; y < hazeH; y++) {
      const uY = y / (hazeH - 1);
      const ny = originY === 0 ? uY : 1 - uY;
      const farFadeY = 1 - smoothstep(0.52, 0.95, ny);
      for (let x = 0; x < hazeW; x++) {
        const uX = x / (hazeW - 1);
        const nx = originX === 0 ? uX : 1 - uX;
        const farFadeX = 1 - smoothstep(0.52, 0.95, nx);
        const dist = Math.hypot(nx * 0.94, ny * 1.06);
        const edgeAlongX = Math.exp(-ny * 5.0) * (1 - smoothstep(0.32, 0.92, nx));
        const edgeAlongY = Math.exp(-nx * 5.0) * (1 - smoothstep(0.32, 0.92, ny));
        const edgeBoost = Math.max(edgeAlongX, edgeAlongY) * 0.28;
        const envelope = (Math.max(0, 1 - dist / Math.max(0.32, reachScale * 0.88)) + edgeBoost) * farFadeX * farFadeY;
        const spec = sampleBilinearField(field, fieldSize, uX, uY);
        const pocket = Math.max(0, (spec - 0.30) / 0.70);
        const density = Math.min(1, envelope * (0.34 + 1.08 * pocket)) * baseOpacity;
        const idx = (y * hazeW + x) * 4;
        data[idx] = dark ? 226 : 192;
        data[idx + 1] = dark ? 243 : 228;
        data[idx + 2] = dark ? 255 : 252;
        data[idx + 3] = Math.round(density * 255);
      }
    }
    hCtx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(hc, 0, 0, W, H);
    ctx.restore();
  }

  // Nucleate primary + detached satellite dendritic fronds preferentially on FFT peaks
  const habitNeedleBias = variantIdx === 1 || variantIdx === 4 ? 1.18 : 0.92;
  const frondCount = (frondCounts[power - 1] ?? 11) + (variantIdx % 2 === 0 ? 2 : 0);
  const crystalScale = crystalAlphas[power - 1] ?? 0.58;
  for (let i = 0; i < frondCount; i++) {
    const mode = i % 3;
    let sx: number;
    let sy: number;
    let angle: number;
    let prox: number;

    if (mode < 2) {
      const alongTopOrBottom = i % 2 === 0;
      const edgeDist = Math.pow(rng(), 1.35) * (alongTopOrBottom ? 190 : 132) * reachScale;
      sx = alongTopOrBottom ? originX + dirX * edgeDist : originX;
      sy = alongTopOrBottom ? originY : originY + dirY * edgeDist;
      const gx = Math.min(fieldSize - 1, Math.max(0, Math.floor((sx / W) * fieldSize)));
      const gy = Math.min(fieldSize - 1, Math.max(0, Math.floor((sy / H) * fieldSize)));
      if (field[gy * fieldSize + gx]! < 0.28 && rng() < 0.65) continue;

      const inwardCenterAngle = Math.atan2(dirY * (0.42 + rng() * 0.85), dirX * (0.42 + rng() * 0.85));
      const edgeBiasAngle = alongTopOrBottom
        ? Math.atan2(dirY, (rng() - 0.5) * 1.15)
        : Math.atan2((rng() - 0.5) * 1.15, dirX);
      angle = edgeDist < 40 ? inwardCenterAngle : edgeBiasAngle;
      prox = 1 - Math.min(1, edgeDist / 210);
    } else {
      let bestX = originX + dirX * rng() * W * 0.48;
      let bestY = originY + dirY * rng() * H * 0.48;
      let bestVal = -1;
      for (let t = 0; t < 4; t++) {
        const cx = rng() * W * 0.58 * reachScale;
        const cy = rng() * H * 0.58 * reachScale;
        const px = originX + dirX * cx;
        const py = originY + dirY * cy;
        const gx = Math.min(fieldSize - 1, Math.max(0, Math.floor((px / W) * fieldSize)));
        const gy = Math.min(fieldSize - 1, Math.max(0, Math.floor((py / H) * fieldSize)));
        const v = field[gy * fieldSize + gx]!;
        if (v > bestVal) {
          bestVal = v;
          bestX = px;
          bestY = py;
        }
      }
      if (bestVal < 0.52) continue;
      sx = bestX;
      sy = bestY;
      angle = rng() * Math.PI * 2;
      prox = 0.56;
    }

    const len = (16 + rng() * 52) * reachScale * habitNeedleBias * (0.45 + 0.55 * prox);
    const alpha = (0.28 + rng() * 0.42) * crystalScale;
    drawDendrite(ctx, sx, sy, angle, len, 0.50 + power * 0.13, 0, Math.min(0.92, alpha), dark, rng);
  }

  // Hoarfrost micro-stipple sampled against the 2D FFT field, bounded inside feather region
  const stippleCount = stippleCounts[power - 1] ?? 420;
  for (let i = 0; i < stippleCount; i++) {
    const u = rng();
    const edgeMode = rng();
    let px: number;
    let py: number;
    if (edgeMode < 0.5) {
      const r = Math.pow(u, 1.55) * 205 * reachScale;
      const th = rng() * (Math.PI / 2);
      px = originX + dirX * Math.cos(th) * r;
      py = originY + dirY * Math.sin(th) * r * 0.78;
    } else if (edgeMode < 0.78) {
      px = originX + dirX * rng() * W * 0.84;
      py = originY + dirY * Math.pow(rng(), 2.2) * 52 * reachScale;
    } else {
      px = originX + dirX * Math.pow(rng(), 2.2) * 52 * reachScale;
      py = originY + dirY * rng() * H * 0.84;
    }

    if (px < 0 || px >= W || py < 0 || py >= H) continue;
    const nx = Math.abs(px - originX) / W;
    const ny = Math.abs(py - originY) / H;
    if (nx > 0.88 || ny > 0.88) continue;

    const gx = Math.min(fieldSize - 1, Math.max(0, Math.floor((px / W) * fieldSize)));
    const gy = Math.min(fieldSize - 1, Math.max(0, Math.floor((py / H) * fieldSize)));
    const fVal = field[gy * fieldSize + gx]!;
    if (fVal < 0.34 && rng() < 0.72) continue;

    const edgeFade = (1 - smoothstep(0.50, 0.88, nx)) * (1 - smoothstep(0.50, 0.88, ny));
    const falloff = Math.max(0, 1 - Math.hypot(nx, ny) * 0.98) * edgeFade;
    const a = (0.12 + rng() * 0.56) * falloff * (0.45 + fVal * 0.75) * (0.55 + power * 0.12);
    if (a <= 0.01) continue;
    const sz = rng() > 0.82 ? 1.5 : rng() > 0.42 ? 1.0 : 0.7;

    ctx.fillStyle =
      rng() > 0.35
        ? `rgba(248, 250, 252, ${Math.min(0.86, a).toFixed(3)})`
        : `rgba(186, 230, 253, ${Math.min(0.86, a).toFixed(3)})`;
    ctx.fillRect(px, py, sz, sz);
  }

  // Destination-in feather mask guarantees zero hard rectangular boundaries on any card size
  const farX = originX === 0 ? W : 0;
  const farY = originY === 0 ? H : 0;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';

  const maskX = ctx.createLinearGradient(originX, 0, farX, 0);
  maskX.addColorStop(0, 'rgba(255,255,255,1)');
  maskX.addColorStop(0.56, 'rgba(255,255,255,1)');
  maskX.addColorStop(0.80, 'rgba(255,255,255,0.42)');
  maskX.addColorStop(0.96, 'rgba(255,255,255,0)');
  maskX.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = maskX;
  ctx.fillRect(0, 0, W, H);

  const maskY = ctx.createLinearGradient(0, originY, 0, farY);
  maskY.addColorStop(0, 'rgba(255,255,255,1)');
  maskY.addColorStop(0.56, 'rgba(255,255,255,1)');
  maskY.addColorStop(0.80, 'rgba(255,255,255,0.42)');
  maskY.addColorStop(0.96, 'rgba(255,255,255,0)');
  maskY.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = maskY;
  ctx.fillRect(0, 0, W, H);

  const maskR = ctx.createRadialGradient(originX, originY, 0, originX, originY, Math.hypot(W, H) * 0.92);
  maskR.addColorStop(0, 'rgba(255,255,255,1)');
  maskR.addColorStop(0.52, 'rgba(255,255,255,1)');
  maskR.addColorStop(0.80, 'rgba(255,255,255,0.40)');
  maskR.addColorStop(0.97, 'rgba(255,255,255,0)');
  maskR.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = maskR;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();

  return canvas;
}

function renderTopEdgeFrost(
  power: PowerLevel,
  dark: boolean,
  variantIdx: number,
  globalSeed: number,
): HTMLCanvasElement | null {
  const W = 512;
  const H = 64;
  const pair = createCanvas(W, H);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const seed = hashSeed(`${globalSeed}:top:v${variantIdx}:p${power}`);
  const rng = createSeededRng(seed);
  const patchWave = generateTurbulenceSeries1D(64, seed + 29, 2.0);
  const fieldSize = 64;
  const field = generateSpectralField2D(fieldSize, {
    seed: seed + 109,
    beta: 2.15,
    anisotropy: 1.5,
    windAngleRad: ((variantIdx * 23 - 12) * Math.PI) / 180,
  });

  // Smooth continuous offscreen mist buffer (eliminates discrete vertical bar striping)
  const mistW = 128;
  const mistH = 32;
  const mistCanvas = createCanvas(mistW, mistH);
  const topReaches = [9, 17, 26, 36] as const;
  const topAlphas = [0.032, 0.072, 0.125, 0.195] as const;
  const baseReach = topReaches[power - 1] ?? 17;
  const baseAlpha = topAlphas[power - 1] ?? 0.072;

  if (mistCanvas) {
    const [mc, mCtx] = mistCanvas;
    const img = mCtx.createImageData(mistW, mistH);
    const data = img.data;
    for (let y = 0; y < mistH; y++) {
      const vY = y / (mistH - 1);
      const yPx = vY * H;
      const bottomFade = 1 - smoothstep(0.68, 0.94, vY);
      for (let x = 0; x < mistW; x++) {
        const uX = x / mistW;
        const mod = Math.max(0.18, (samplePeriodic1D(patchWave, uX) + 1) * 0.5);
        const reachY = baseReach * (0.38 + mod * 0.92);
        const vertT = Math.min(1, yPx / Math.max(2, reachY));
        const vertDecay = Math.pow(Math.max(0, 1 - vertT), 1.35);
        const spec = sampleBilinearField(field, fieldSize, uX, vY, true);
        const a = baseAlpha * (0.45 + mod * 0.72) * (0.68 + 0.52 * spec) * vertDecay * bottomFade * (dark ? 1 : 1.18);
        const idx = (y * mistW + x) * 4;
        data[idx] = dark ? 224 : 204;
        data[idx + 1] = dark ? 242 : 234;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(Math.min(1, a) * 255);
      }
    }
    mCtx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(mc, 0, 0, W, H);
    ctx.restore();
  }

  // Wrap dendritic fronds near x=0 and x=W so repeat-x tiling has no cut branches
  const fronds = ([8, 18, 30, 44] as const)[power - 1] ?? 18;
  for (let i = 0; i < fronds; i++) {
    const x = rng() * W;
    const uX = x / W;
    const mod = Math.max(0.12, (samplePeriodic1D(patchWave, uX) + 1) * 0.5);
    if (mod < 0.25 && rng() < 0.7) continue;
    const len = (5 + rng() * 14) * (0.45 + mod * 0.8) * (0.38 + power * 0.18);
    const ang = Math.PI / 2 + (rng() - 0.5) * 1.05;
    const alpha = Math.min(0.84, (0.14 + rng() * 0.34) * (0.35 + power * 0.16) * (0.5 + mod * 0.7));
    const lw = 0.45 + power * 0.08;
    const branchSeed = hashSeed(`${seed}:f:${i}`);
    drawDendrite(ctx, x, 0, ang, len, lw, 0, alpha, dark, createSeededRng(branchSeed));
    if (x < 48) {
      drawDendrite(ctx, x + W, 0, ang, len, lw, 0, alpha, dark, createSeededRng(branchSeed));
    } else if (x > W - 48) {
      drawDendrite(ctx, x - W, 0, ang, len, lw, 0, alpha, dark, createSeededRng(branchSeed));
    }
  }

  const dots = ([90, 320, 760, 1320] as const)[power - 1] ?? 320;
  for (let i = 0; i < dots; i++) {
    const x = rng() * W;
    const mod = Math.max(0.15, (samplePeriodic1D(patchWave, x / W) + 1) * 0.5);
    const maxY = 14 + power * 10;
    const y = Math.pow(rng(), 2.15) * maxY * (0.45 + mod * 0.75);
    if (y >= H - 2) continue;
    const sz = rng() > 0.8 ? 1.3 : 0.8;
    const a = (0.08 + rng() * 0.45) * mod * Math.max(0, 1 - y / (maxY + 4));
    ctx.fillStyle = `rgba(241, 248, 255, ${Math.max(0, a).toFixed(3)})`;
    ctx.fillRect(x, y, sz, sz);
  }

  // Soft bottom fade prevents clipping at H=64
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const vMask = ctx.createLinearGradient(0, 0, 0, H);
  vMask.addColorStop(0, 'rgba(255,255,255,1)');
  vMask.addColorStop(0.54, 'rgba(255,255,255,1)');
  vMask.addColorStop(0.78, 'rgba(255,255,255,0.35)');
  vMask.addColorStop(0.96, 'rgba(255,255,255,0)');
  vMask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vMask;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  return canvas;
}

function renderIcicles(power: PowerLevel, dark: boolean, globalSeed: number): { canvas: HTMLCanvasElement | null; displayH: number } {
  const W = 512;
  const H = 32;
  const pair = createCanvas(W, H);
  if (!pair) return { canvas: null, displayH: 10 };
  const [canvas, ctx] = pair;
  const rng = createSeededRng(hashSeed(`${globalSeed}:icicles:${power}`));

  const glaze = ctx.createLinearGradient(0, 0, 0, 4);
  glaze.addColorStop(0, 'rgba(224, 242, 254, 0.72)');
  glaze.addColorStop(1, 'rgba(125, 211, 252, 0.15)');
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, W, 3.5);

  const count = ([12, 26, 44, 68] as const)[power - 1] ?? 26;
  const maxLen = ([5, 11, 18, 26] as const)[power - 1] ?? 11;
  for (let i = 0; i < count; i++) {
    const cx = 8 + (i / count) * (W - 16) + (rng() - 0.5) * 14;
    const halfW = 1.6 + rng() * (1.2 + power * 0.45);
    const len = 4 + rng() * maxLen;

    ctx.beginPath();
    ctx.moveTo(cx - halfW, 0);
    ctx.quadraticCurveTo(cx - halfW * 0.45, len * 0.55, cx, len);
    ctx.quadraticCurveTo(cx + halfW * 0.45, len * 0.55, cx + halfW, 0);
    ctx.closePath();

    const g = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, len);
    if (dark) {
      g.addColorStop(0, 'rgba(224, 242, 254, 0.62)');
      g.addColorStop(0.5, 'rgba(125, 211, 252, 0.36)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.75)');
    } else {
      g.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
      g.addColorStop(0.55, 'rgba(147, 197, 253, 0.45)');
      g.addColorStop(1, 'rgba(186, 230, 253, 0.78)');
    }
    ctx.fillStyle = g;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx - halfW * 0.28, 1);
    ctx.lineTo(cx, len * 0.85);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  return { canvas, displayH: ICICLE_HEIGHTS[power - 1] ?? 8 };
}

let frostVariantCap = 6;

export function setFrostVariantCap(cap: number): void {
  frostVariantCap = Math.max(1, Math.min(VARIANT_COUNT, Math.round(cap)));
}

function enqueueBaseJobs(key: string, entry: SurfaceCacheEntry, power: PowerLevel, dark: boolean, globalSeed: number): void {
  if (entry.baseEnqueued) return;
  entry.baseEnqueued = true;

  jobQueue.push(() => {
    if (CACHE.get(key) !== entry) return;
    const res = renderSnowStrip(power, dark, false, globalSeed);
    entry.capHeightPx = res.displayH;
    if (!res.canvas) {
      entry.baseDone.cap = true;
      checkEntryMilestone(key, entry, false);
      return;
    }
    void encodeCanvas(res.canvas).then((url) => {
      if (!trackBlobUrl(key, entry, url)) return;
      entry.snowCapUrl = url ? `url("${url}")` : 'none';
      entry.baseDone.cap = true;
      checkEntryMilestone(key, entry, false);
    });
  });

  jobQueue.push(() => {
    if (CACHE.get(key) !== entry) return;
    const res = renderSnowStrip(power, dark, true, globalSeed);
    if (!res.canvas) {
      entry.baseDone.tile = true;
      checkEntryMilestone(key, entry, false);
      return;
    }
    void encodeCanvas(res.canvas).then((url) => {
      if (!trackBlobUrl(key, entry, url)) return;
      entry.snowTileUrl = url ? `url("${url}")` : 'none';
      entry.baseDone.tile = true;
      checkEntryMilestone(key, entry, false);
    });
  });

  jobQueue.push(() => {
    if (CACHE.get(key) !== entry) return;
    const res = renderIcicles(power, dark, globalSeed);
    entry.icicleHeightPx = res.displayH;
    if (!res.canvas) {
      entry.baseDone.icicle = true;
      checkEntryMilestone(key, entry, false);
      return;
    }
    void encodeCanvas(res.canvas).then((url) => {
      if (!trackBlobUrl(key, entry, url)) return;
      entry.icicleUrl = url ? `url("${url}")` : 'none';
      entry.baseDone.icicle = true;
      checkEntryMilestone(key, entry, false);
    });
  });
}

function enqueueVariantJobs(key: string, entry: SurfaceCacheEntry, power: PowerLevel, dark: boolean, globalSeed: number): void {
  const pushPart = (v: number, field: keyof FrostVariantTextures, url: string) => {
    if (!trackBlobUrl(key, entry, url)) return;
    let partial = entry.pendingVariants.get(v);
    if (!partial) {
      partial = {};
      entry.pendingVariants.set(v, partial);
    }
    partial[field] = url ? `url("${url}")` : 'none';
    if (
      partial.frostTopUrl !== undefined &&
      partial.frostTlUrl !== undefined &&
      partial.frostTrUrl !== undefined &&
      partial.frostBlUrl !== undefined &&
      partial.frostBrUrl !== undefined
    ) {
      entry.pendingVariants.delete(v);
      entry.variants.push({
        frostTopUrl: partial.frostTopUrl,
        frostTlUrl: partial.frostTlUrl,
        frostTrUrl: partial.frostTrUrl,
        frostBlUrl: partial.frostBlUrl,
        frostBrUrl: partial.frostBrUrl,
      });
      checkEntryMilestone(key, entry, true);
    }
  };

  for (let v = 0; v < entry.targetVariants; v++) {
    if (entry.enqueuedVariants.has(v)) continue;
    entry.enqueuedVariants.add(v);

    jobQueue.push(() => {
      if (CACHE.get(key) !== entry) return;
      const c = renderTopEdgeFrost(power, dark, v, globalSeed);
      if (!c) {
        pushPart(v, 'frostTopUrl', '');
        return;
      }
      void encodeCanvas(c).then((url) => pushPart(v, 'frostTopUrl', url));
    });

    for (const [corner, field] of [
      ['tl', 'frostTlUrl'],
      ['tr', 'frostTrUrl'],
      ['bl', 'frostBlUrl'],
      ['br', 'frostBrUrl'],
    ] as const) {
      jobQueue.push(() => {
        if (CACHE.get(key) !== entry) return;
        const c = renderCornerFrost(corner, power, dark, v, globalSeed);
        if (!c) {
          pushPart(v, field, '');
          return;
        }
        void encodeCanvas(c).then((url) => pushPart(v, field, url));
      });
    }
  }
}

function getOrBuildAssets(power: PowerLevel, dark: boolean, globalSeed = 1): SurfaceCacheEntry {
  const variantCount = Math.max(1, Math.min(VARIANT_COUNT, frostVariantCap));
  const key = `${globalSeed}:${power}:${dark ? 'd' : 'l'}`;

  // SSR / Node fallback: return synchronous placeholder entry with no scheduling
  if (typeof document === 'undefined') {
    const existing = CACHE.get(key);
    if (existing) return existing;
    const emptyVariant: FrostVariantTextures = {
      frostTopUrl: 'url("")',
      frostTrUrl: 'url("")',
      frostTlUrl: 'url("")',
      frostBlUrl: 'url("")',
      frostBrUrl: 'url("")',
    };
    const entry: SurfaceCacheEntry = {
      snowCapUrl: 'none',
      snowTileUrl: 'none',
      icicleUrl: 'none',
      capHeightPx: CAP_HEIGHTS[power],
      icicleHeightPx: ICICLE_HEIGHTS[power - 1] ?? 8,
      variants: Array.from({ length: variantCount }, () => emptyVariant),
      targetVariants: variantCount,
      blobUrls: [],
      baseDone: { cap: true, tile: true, icicle: true },
      pendingVariants: new Map(),
      enqueuedVariants: new Set(),
      notifiedBaseV0: true,
      baseEnqueued: true,
    };
    CACHE.set(key, entry);
    return entry;
  }

  ensureCspListener();

  const cached = CACHE.get(key);
  if (cached) {
    if (variantCount > cached.targetVariants) {
      cached.targetVariants = variantCount;
      enqueueVariantJobs(key, cached, power, dark, globalSeed);
      schedulePump();
    }
    return cached;
  }

  // Keep memory cache bounded across repeated seed toggles
  if (CACHE.size > 24) {
    const oldest = CACHE.keys().next().value;
    if (oldest) {
      const evicted = CACHE.get(oldest);
      if (evicted) revokeEntryBlobs(evicted);
      CACHE.delete(oldest);
    }
  }

  const entry: SurfaceCacheEntry = {
    snowCapUrl: 'none',
    snowTileUrl: 'none',
    icicleUrl: 'none',
    capHeightPx: CAP_HEIGHTS[power],
    icicleHeightPx: ICICLE_HEIGHTS[power - 1] ?? 8,
    variants: [],
    targetVariants: variantCount,
    blobUrls: [],
    baseDone: { cap: false, tile: false, icicle: false },
    pendingVariants: new Map(),
    enqueuedVariants: new Set(),
    notifiedBaseV0: false,
    baseEnqueued: false,
  };
  CACHE.set(key, entry);
  enqueueBaseJobs(key, entry, power, dark, globalSeed);
  enqueueVariantJobs(key, entry, power, dark, globalSeed);
  schedulePump();
  return entry;
}

const SURFACE_VAR_NAMES = [
  '--wfx-snow-cap-url',
  '--wfx-snow-tile-url',
  '--wfx-frost-top-url',
  '--wfx-frost-tr-url',
  '--wfx-frost-tl-url',
  '--wfx-frost-bl-url',
  '--wfx-frost-br-url',
  '--wfx-frost-cap-h',
  '--wfx-frost-cap-top',
  '--wfx-icicle-url',
  '--wfx-icicle-h',
] as const;

const ELEMENT_VAR_NAMES = [
  '--wfx-el-frost-top',
  '--wfx-el-frost-tl',
  '--wfx-el-frost-tr',
  '--wfx-el-frost-bl',
  '--wfx-el-frost-br',
  '--wfx-el-tl-w',
  '--wfx-el-tl-h',
  '--wfx-el-tr-w',
  '--wfx-el-tr-h',
  '--wfx-el-bl-w',
  '--wfx-el-bl-h',
  '--wfx-el-br-w',
  '--wfx-el-br-h',
  '--wfx-el-top-x',
  '--wfx-el-snow-x',
  '--wfx-el-op',
] as const;

export function applyProceduralSurfaceAssets(
  root: HTMLElement,
  mode: SurfaceMode,
  power: PowerLevel,
  dark: boolean,
  globalSeed = 1,
  options?: { hideStaticSnowTile?: boolean },
): void {
  if (mode === 'none') {
    for (const v of SURFACE_VAR_NAMES) root.style.removeProperty(v);
    return;
  }

  const assets = getOrBuildAssets(power, dark, globalSeed);
  const v0 = assets.variants[0];
  root.style.setProperty('--wfx-frost-tr-url', v0 ? v0.frostTrUrl : 'none');
  root.style.setProperty('--wfx-frost-tl-url', v0 ? v0.frostTlUrl : 'none');
  root.style.setProperty('--wfx-frost-bl-url', v0 ? v0.frostBlUrl : 'none');
  root.style.setProperty('--wfx-frost-br-url', v0 ? v0.frostBrUrl : 'none');
  root.style.setProperty('--wfx-frost-top-url', v0 ? v0.frostTopUrl : 'none');

  if (mode === 'frost') {
    root.style.setProperty('--wfx-snow-cap-url', assets.snowCapUrl);
    if (options?.hideStaticSnowTile) {
      root.style.setProperty('--wfx-snow-tile-url', 'none');
    } else {
      root.style.setProperty('--wfx-snow-tile-url', assets.snowTileUrl);
    }
    root.style.setProperty('--wfx-frost-cap-h', `${assets.capHeightPx}px`);
    root.style.setProperty('--wfx-frost-cap-top', `-${Math.max(3, assets.capHeightPx - 2)}px`);
    root.style.removeProperty('--wfx-icicle-url');
    root.style.removeProperty('--wfx-icicle-h');
  } else {
    root.style.removeProperty('--wfx-snow-cap-url');
    root.style.removeProperty('--wfx-snow-tile-url');
    root.style.removeProperty('--wfx-frost-cap-h');
    root.style.removeProperty('--wfx-frost-cap-top');
    root.style.setProperty('--wfx-icicle-url', assets.icicleUrl);
    root.style.setProperty('--wfx-icicle-h', `${assets.icicleHeightPx}px`);
  }
}

/**
 * Assign independent FFT corner crystal variants, windward sizing, edge phase
 * offsets, and local thermal intensity directly onto an individual DOM element so
 * adjacent cards never look stamped with identical corner frost.
 */
export function applyElementFrostVariation(
  el: HTMLElement,
  elKey: string | number,
  power: PowerLevel,
  dark: boolean,
  windDeg = 18,
  globalSeed = 1,
  elWidth?: number,
  elHeight?: number,
): void {
  const assets = getOrBuildAssets(power, dark, globalSeed);
  const h = hashSeed(`${globalSeed}:${elKey}`);
  const rng = createSeededRng(h);

  const vc = assets.variants.length;
  const vTop = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vTl = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vTr = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vBl = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vBr = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;

  // Windward vector: wind coming from windDeg emphasizes exposed corners over leeward corners
  const rad = (windDeg * Math.PI) / 180;
  const wx = Math.sin(rad);
  const wy = -Math.cos(rad);

  const maxW = typeof elWidth === 'number' && elWidth > 0 ? Math.max(24, Math.round(elWidth * 0.46)) : Infinity;
  const maxH = typeof elHeight === 'number' && elHeight > 0 ? Math.max(18, Math.round(elHeight * 0.52)) : Infinity;

  const cornerSize = (dirX: number, dirY: number, minScale: number): [number, number] => {
    const alignment = (dirX * wx + dirY * wy) * 0.34;
    const scale = Math.max(minScale, Math.min(1.36, 0.72 + rng() * 0.48 + alignment));
    const skipOnLight = power <= 2 && rng() < 0.22;
    if (skipOnLight) return [0, 0];
    return [Math.min(maxW, Math.round(138 * scale)), Math.min(maxH, Math.round(94 * scale))];
  };

  const [tlW, tlH] = cornerSize(-1, -1, 0.55);
  const [trW, trH] = cornerSize(1, -1, 0.45);
  const [blW, blH] = cornerSize(-1, 1, 0.45);
  const [brW, brH] = cornerSize(1, 1, 0.4);

  const topShift = Math.round(rng() * 256);
  const snowShift = Math.round(rng() * 256);
  const elOpacity = (0.62 + rng() * 0.36).toFixed(3);

  el.style.setProperty('--wfx-el-frost-top', vTop ? vTop.frostTopUrl : 'none');
  el.style.setProperty('--wfx-el-frost-tl', tlW > 0 && vTl ? vTl.frostTlUrl : 'none');
  el.style.setProperty('--wfx-el-frost-tr', trW > 0 && vTr ? vTr.frostTrUrl : 'none');
  el.style.setProperty('--wfx-el-frost-bl', blW > 0 && vBl ? vBl.frostBlUrl : 'none');
  el.style.setProperty('--wfx-el-frost-br', brW > 0 && vBr ? vBr.frostBrUrl : 'none');
  el.style.setProperty('--wfx-el-tl-w', `${tlW}px`);
  el.style.setProperty('--wfx-el-tl-h', `${tlH}px`);
  el.style.setProperty('--wfx-el-tr-w', `${trW}px`);
  el.style.setProperty('--wfx-el-tr-h', `${trH}px`);
  el.style.setProperty('--wfx-el-bl-w', `${blW}px`);
  el.style.setProperty('--wfx-el-bl-h', `${blH}px`);
  el.style.setProperty('--wfx-el-br-w', `${brW}px`);
  el.style.setProperty('--wfx-el-br-h', `${brH}px`);
  el.style.setProperty('--wfx-el-top-x', `-${topShift}px`);
  el.style.setProperty('--wfx-el-snow-x', `-${snowShift}px`);
  el.style.setProperty('--wfx-el-op', elOpacity);
}

export function clearElementFrostVariation(el: HTMLElement): void {
  for (const prop of ELEMENT_VAR_NAMES) {
    el.style.removeProperty(prop);
  }
}

export function sensorFrostPower(tempF: number | undefined | null): 0 | PowerLevel {
  if (typeof tempF !== 'number' || !Number.isFinite(tempF)) return 0;
  if (tempF <= 12) return 4;
  if (tempF <= 28) return 3;
  if (tempF <= 38) return 2;
  if (tempF <= 44) return 1;
  return 0;
}

export function sensorFreezeBadgeLabel(tempF: number | undefined | null): string | null {
  const fp = sensorFrostPower(tempF);
  if (fp === 4) return 'Deep Freeze';
  if (fp === 3) return 'Hard Freeze';
  if (fp === 2) return 'Cooler Frost';
  if (fp === 1) return 'Chill Mist';
  return null;
}

export function getSensorFrostStyleForPower(
  fp: PowerLevel,
  dark = true,
  seed?: string | number,
  globalSeed = 1,
  elWidth?: number,
  elHeight?: number,
): Record<string, string> {
  const assets = getOrBuildAssets(fp, dark, globalSeed);
  const rng = createSeededRng(hashSeed(`${globalSeed}:sensor:${seed ?? 'el'}:${fp}`));

  const vc = assets.variants.length;
  const vTop = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vTl = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vTr = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vBl = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;
  const vBr = vc > 0 ? assets.variants[Math.floor(rng() * vc)]! : null;

  const sizeScale = 0.72 + fp * 0.11;
  const clampW = typeof elWidth === 'number' && elWidth > 0 ? Math.max(24, Math.round(elWidth * 0.48)) : Infinity;
  const clampH = typeof elHeight === 'number' && elHeight > 0 ? Math.max(18, Math.round(elHeight * 0.52)) : Infinity;

  const tlW = Math.min(clampW, Math.round((86 + rng() * 54) * sizeScale));
  const tlH = Math.min(clampH, Math.round((60 + rng() * 38) * sizeScale));
  const trW = Math.min(clampW, Math.round((96 + rng() * 58) * sizeScale));
  const trH = Math.min(clampH, Math.round((66 + rng() * 42) * sizeScale));
  const blW = Math.min(clampW, Math.round((92 + rng() * 58) * sizeScale));
  const blH = Math.min(clampH, Math.round((64 + rng() * 40) * sizeScale));
  const brW = Math.min(clampW, Math.round((88 + rng() * 54) * sizeScale));
  const brH = Math.min(clampH, Math.round((62 + rng() * 38) * sizeScale));
  const topShift = Math.round(rng() * 240);

  const showTl = fp >= 2 || rng() < 0.75;
  const showTr = true;
  const showBl = fp >= 2 || rng() < 0.75;
  const showBr = fp >= 3 || (fp === 2 ? rng() < 0.85 : rng() < 0.45);

  const sensorOps = [0.22, 0.44, 0.68, 0.86] as const;
  const baseOp = sensorOps[fp - 1] ?? 0.44;

  return {
    '--wfx-s-frost-top': vTop ? vTop.frostTopUrl : 'none',
    '--wfx-s-frost-tl': showTl && vTl ? vTl.frostTlUrl : 'none',
    '--wfx-s-frost-tr': showTr && vTr ? vTr.frostTrUrl : 'none',
    '--wfx-s-frost-bl': showBl && vBl ? vBl.frostBlUrl : 'none',
    '--wfx-s-frost-br': showBr && vBr ? vBr.frostBrUrl : 'none',
    '--wfx-s-snow-tile': assets.snowTileUrl,
    '--wfx-s-tl-w': `${tlW}px`,
    '--wfx-s-tl-h': `${tlH}px`,
    '--wfx-s-tr-w': `${trW}px`,
    '--wfx-s-tr-h': `${trH}px`,
    '--wfx-s-bl-w': `${blW}px`,
    '--wfx-s-bl-h': `${blH}px`,
    '--wfx-s-br-w': `${brW}px`,
    '--wfx-s-br-h': `${brH}px`,
    '--wfx-s-top-x': `-${topShift}px`,
    '--wfx-s-frost-op': Math.max(0.12, Math.min(0.92, baseOp + (rng() - 0.5) * 0.08)).toFixed(3),
  };
}

export function getSensorFrostStyle(
  tempF: number | undefined | null,
  dark = true,
  seed?: string | number,
  globalSeed = 1,
  elWidth?: number,
  elHeight?: number,
): Record<string, string> | undefined {
  const fp = sensorFrostPower(tempF);
  if (fp === 0) return undefined;
  return getSensorFrostStyleForPower(fp, dark, seed ?? tempF ?? 0, globalSeed, elWidth, elHeight);
}

const RUNTIME_SENSOR_MAP: Record<string, string> = {
  '--wfx-s-frost-top': '--wfx-rt-s-frost-top',
  '--wfx-s-frost-tl': '--wfx-rt-s-frost-tl',
  '--wfx-s-frost-tr': '--wfx-rt-s-frost-tr',
  '--wfx-s-frost-bl': '--wfx-rt-s-frost-bl',
  '--wfx-s-frost-br': '--wfx-rt-s-frost-br',
  '--wfx-s-tl-w': '--wfx-rt-s-tl-w',
  '--wfx-s-tl-h': '--wfx-rt-s-tl-h',
  '--wfx-s-tr-w': '--wfx-rt-s-tr-w',
  '--wfx-s-tr-h': '--wfx-rt-s-tr-h',
  '--wfx-s-bl-w': '--wfx-rt-s-bl-w',
  '--wfx-s-bl-h': '--wfx-rt-s-bl-h',
  '--wfx-s-br-w': '--wfx-rt-s-br-w',
  '--wfx-s-br-h': '--wfx-rt-s-br-h',
  '--wfx-s-top-x': '--wfx-rt-s-top-x',
  '--wfx-s-frost-op': '--wfx-rt-s-frost-op',
};

const RT_SENSOR_STATE = new WeakMap<HTMLElement, { key: string; seedId: number }>();
const RT_ACTIVE_SENSOR_ELS = new Set<HTMLElement>();
let nextRtSensorSeed = 1;

export function clearRuntimeSensorFrost(el: HTMLElement): void {
  for (const rtProp of Object.values(RUNTIME_SENSOR_MAP)) {
    el.style.removeProperty(rtProp);
  }
  el.removeAttribute('data-wfx-pos-rel');
  RT_SENSOR_STATE.delete(el);
  RT_ACTIVE_SENSOR_ELS.delete(el);
}

/**
 * Upgrade all sensor/card elements marked with `[data-wfx-temp-frost]` or `[data-sensor-frost]`
 * using `--wfx-rt-s-*` variables that persist even if host code re-renders legacy `--wfx-s-*` vars.
 */
export function syncSensorFrostElements(dark: boolean, globalSeed = 1): void {
  if (typeof document === 'undefined') return;
  const nodes = document.querySelectorAll('[data-wfx-temp-frost], [data-sensor-frost]');
  const seen = new Set<HTMLElement>();

  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!(el instanceof HTMLElement)) continue;
    const raw = el.getAttribute('data-wfx-temp-frost') ?? el.getAttribute('data-sensor-frost');
    const parsed = raw ? Number(raw) : 0;
    if (parsed !== 1 && parsed !== 2 && parsed !== 3 && parsed !== 4) continue;
    const fp = parsed as PowerLevel;

    seen.add(el);
    let rec = RT_SENSOR_STATE.get(el);
    if (!rec) {
      rec = { key: '', seedId: nextRtSensorSeed++ };
      RT_SENSOR_STATE.set(el, rec);
    }

    const rect = el.getBoundingClientRect();
    const wBucket = Math.round(rect.width / 24);
    const hBucket = Math.round(rect.height / 24);
    const key = `${fp}:${dark ? 'd' : 'l'}:${globalSeed}:${wBucket}x${hBucket}:av${getFrostAssetsVersion()}`;

    if (rec.key !== key) {
      rec.key = key;
      const styleMap = getSensorFrostStyleForPower(
        fp,
        dark,
        `rt-${rec.seedId}`,
        globalSeed,
        rect.width > 0 ? rect.width : undefined,
        rect.height > 0 ? rect.height : undefined,
      );
      for (const [srcProp, rtProp] of Object.entries(RUNTIME_SENSOR_MAP)) {
        const val = styleMap[srcProp];
        if (val !== undefined) el.style.setProperty(rtProp, val);
      }
      if (getComputedStyle(el).position === 'static') {
        el.setAttribute('data-wfx-pos-rel', '1');
      }
    }
    RT_ACTIVE_SENSOR_ELS.add(el);
  }

  for (const el of RT_ACTIVE_SENSOR_ELS) {
    if (!seen.has(el) || !el.isConnected) {
      clearRuntimeSensorFrost(el);
    }
  }
}
