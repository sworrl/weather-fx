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
}

const CACHE = new Map<string, SurfaceCacheEntry>();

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
): { url: string; displayH: number } {
  const W = 512;
  const H = 36;
  const pair = createCanvas(W, H);
  if (!pair) return { url: '', displayH: 8 };
  const [canvas, ctx] = pair;

  const capHeights: Record<PowerLevel, number> = { 1: 3, 2: 7, 3: 12, 4: 18 };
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

  return { url: canvas.toDataURL('image/png'), displayH: capHeights[power] };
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

function renderCornerFrost(
  corner: 'tr' | 'tl' | 'bl' | 'br',
  power: PowerLevel,
  dark: boolean,
  variantIdx: number,
  globalSeed: number,
): string {
  const W = 280;
  const H = 190;
  const pair = createCanvas(W, H);
  if (!pair) return '';
  const [canvas, ctx] = pair;

  const seed = hashSeed(`${globalSeed}:${corner}:v${variantIdx}:p${power}`);
  const rng = createSeededRng(seed);

  const originX = corner === 'tr' || corner === 'br' ? W : 0;
  const originY = corner === 'bl' || corner === 'br' ? H : 0;
  const dirX = originX === 0 ? 1 : -1;
  const dirY = originY === 0 ? 1 : -1;

  // Widen reach, haze opacity, crystal frond count & stipple across P1..P4
  const reachScales = [0.32, 0.56, 0.84, 1.14] as const;
  const baseOpacities = [0.08, 0.2, 0.36, 0.56] as const;
  const frondCounts = [4, 12, 22, 36] as const;
  const stippleCounts = [120, 480, 1200, 2400] as const;
  const crystalAlphas = [0.34, 0.56, 0.78, 0.95] as const;

  const reachScale = (reachScales[power - 1] ?? 0.56) * (0.85 + (variantIdx % 3) * 0.14);
  const fieldSize = 64;
  const field = generateSpectralField2D(fieldSize, {
    seed,
    beta: 2.1 + (variantIdx % 2) * 0.45,
    anisotropy: 1.35 + (variantIdx % 3) * 0.55,
    windAngleRad: ((variantIdx * 37 + (corner === 'tl' ? 15 : corner === 'tr' ? 155 : -25)) * Math.PI) / 180,
  });

  // Paint FFT-modulated subsurface condensation glaze (whisper thin at P1, dramatic at P4)
  const hazeCanvas = createCanvas(fieldSize, fieldSize);
  if (hazeCanvas) {
    const [hc, hCtx] = hazeCanvas;
    const img = hCtx.createImageData(fieldSize, fieldSize);
    const data = img.data;
    const baseOpacity = baseOpacities[power - 1] ?? 0.2;
    for (let y = 0; y < fieldSize; y++) {
      for (let x = 0; x < fieldSize; x++) {
        const nx = originX === 0 ? x / fieldSize : 1 - x / fieldSize;
        const ny = originY === 0 ? y / fieldSize : 1 - y / fieldSize;
        const dist = Math.hypot(nx * 0.92, ny * 1.08);
        const edgeBoost = Math.max(Math.exp(-nx * 3.4), Math.exp(-ny * 3.2)) * 0.35;
        const envelope = Math.max(0, 1 - dist / Math.max(0.35, reachScale * 0.92)) + edgeBoost;
        const spec = field[y * fieldSize + x]!;
        // Thresholded FFT moisture pockets leave realistic warm gaps inside frosting
        const pocket = Math.max(0, (spec - 0.32) / 0.68);
        const density = Math.min(1, envelope * (0.35 + 1.15 * pocket)) * baseOpacity;
        const idx = (y * fieldSize + x) * 4;
        data[idx] = dark ? 228 : 244;
        data[idx + 1] = dark ? 243 : 250;
        data[idx + 2] = 255;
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
  const habitNeedleBias = variantIdx === 1 || variantIdx === 4 ? 1.25 : 0.95;
  const frondCount = (frondCounts[power - 1] ?? 12) + (variantIdx % 2 === 0 ? 2 : 0);
  const crystalScale = crystalAlphas[power - 1] ?? 0.56;
  for (let i = 0; i < frondCount; i++) {
    const mode = i % 3;
    let sx: number;
    let sy: number;
    let angle: number;
    let prox: number;

    if (mode < 2) {
      const alongTopOrBottom = i % 2 === 0;
      const edgeDist = Math.pow(rng(), 1.3) * (alongTopOrBottom ? 225 : 155) * reachScale;
      sx = alongTopOrBottom ? originX + dirX * edgeDist : originX;
      sy = alongTopOrBottom ? originY : originY + dirY * edgeDist;
      const gx = Math.min(fieldSize - 1, Math.max(0, Math.floor((sx / W) * fieldSize)));
      const gy = Math.min(fieldSize - 1, Math.max(0, Math.floor((sy / H) * fieldSize)));
      if (field[gy * fieldSize + gx]! < 0.28 && rng() < 0.65) continue;

      const inwardCenterAngle = Math.atan2(dirY * (0.42 + rng() * 0.85), dirX * (0.42 + rng() * 0.85));
      const edgeBiasAngle = alongTopOrBottom
        ? Math.atan2(dirY, (rng() - 0.5) * 1.2)
        : Math.atan2((rng() - 0.5) * 1.2, dirX);
      angle = edgeDist < 42 ? inwardCenterAngle : edgeBiasAngle;
      prox = 1 - Math.min(1, edgeDist / 230);
    } else {
      // Isolated interior frost star nucleated along FFT moisture maxima
      let bestX = rng() * W * 0.65;
      let bestY = rng() * H * 0.65;
      let bestVal = -1;
      for (let t = 0; t < 4; t++) {
        const cx = rng() * W * 0.72 * reachScale;
        const cy = rng() * H * 0.72 * reachScale;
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
      prox = 0.58;
    }

    const len = (18 + rng() * 64) * reachScale * habitNeedleBias * (0.45 + 0.55 * prox);
    const alpha = (0.28 + rng() * 0.42) * crystalScale;
    drawDendrite(ctx, sx, sy, angle, len, 0.52 + power * 0.14, 0, Math.min(0.92, alpha), dark, rng);
  }

  // Hoarfrost micro-stipple sampled against the 2D FFT field
  const stippleCount = stippleCounts[power - 1] ?? 480;
  for (let i = 0; i < stippleCount; i++) {
    const u = rng();
    const edgeMode = rng();
    let px: number;
    let py: number;
    if (edgeMode < 0.5) {
      const r = Math.pow(u, 1.5) * 245 * reachScale;
      const th = rng() * (Math.PI / 2);
      px = originX + dirX * Math.cos(th) * r;
      py = originY + dirY * Math.sin(th) * r * 0.8;
    } else if (edgeMode < 0.78) {
      px = originX + dirX * rng() * W * 0.94;
      py = originY + dirY * Math.pow(rng(), 2.15) * 62 * reachScale;
    } else {
      px = originX + dirX * Math.pow(rng(), 2.15) * 60 * reachScale;
      py = originY + dirY * rng() * H * 0.9;
    }

    if (px < 0 || px >= W || py < 0 || py >= H) continue;
    const gx = Math.min(fieldSize - 1, Math.max(0, Math.floor((px / W) * fieldSize)));
    const gy = Math.min(fieldSize - 1, Math.max(0, Math.floor((py / H) * fieldSize)));
    const fVal = field[gy * fieldSize + gx]!;
    if (fVal < 0.34 && rng() < 0.72) continue;

    const dx = Math.abs(px - originX) / W;
    const dy = Math.abs(py - originY) / H;
    const falloff = Math.max(0.08, 1 - Math.sqrt(dx * dx + dy * dy) * 0.92);
    const a = (0.12 + rng() * 0.56) * falloff * (0.45 + fVal * 0.75) * (0.55 + power * 0.12);
    const sz = rng() > 0.82 ? 1.5 : rng() > 0.42 ? 1.0 : 0.7;

    ctx.fillStyle =
      rng() > 0.35
        ? `rgba(248, 250, 252, ${Math.min(0.86, a).toFixed(3)})`
        : `rgba(186, 230, 253, ${Math.min(0.86, a).toFixed(3)})`;
    ctx.fillRect(px, py, sz, sz);
  }

  return canvas.toDataURL('image/png');
}

function renderTopEdgeFrost(
  power: PowerLevel,
  dark: boolean,
  variantIdx: number,
  globalSeed: number,
): string {
  const W = 512;
  const H = 64;
  const pair = createCanvas(W, H);
  if (!pair) return '';
  const [canvas, ctx] = pair;
  const seed = hashSeed(`${globalSeed}:top:v${variantIdx}:p${power}`);
  const rng = createSeededRng(seed);
  const patchWave = generateTurbulenceSeries1D(64, seed + 29, 2.0);

  const topReaches = [6, 16, 28, 42] as const;
  const topAlphas = [0.028, 0.068, 0.12, 0.19] as const;
  for (let i = 0; i < 64; i++) {
    const mod = Math.max(0.15, (patchWave[i]! + 1) * 0.5);
    const reachY = (topReaches[power - 1] ?? 16) * (0.35 + mod * 0.95);
    const x0 = (i / 64) * W;
    const x1 = W / 64 + 1;
    const mist = ctx.createLinearGradient(0, 0, 0, reachY);
    const topAlpha = (topAlphas[power - 1] ?? 0.068) * (0.4 + mod * 0.85);
    mist.addColorStop(
      0,
      dark ? `rgba(224, 242, 254, ${topAlpha.toFixed(3)})` : `rgba(255, 255, 255, ${(topAlpha * 1.2).toFixed(3)})`,
    );
    mist.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(x0, 0, x1, reachY);
  }

  const fronds = ([8, 20, 34, 52] as const)[power - 1] ?? 20;
  for (let i = 0; i < fronds; i++) {
    const x = rng() * W;
    const pIdx = Math.min(63, Math.floor((x / W) * 64));
    const mod = Math.max(0.12, (patchWave[pIdx]! + 1) * 0.5);
    if (mod < 0.25 && rng() < 0.7) continue;
    const len = (5 + rng() * 16) * (0.45 + mod * 0.8) * (0.38 + power * 0.2);
    const ang = Math.PI / 2 + (rng() - 0.5) * 1.05;
    const alpha = (0.12 + rng() * 0.34) * (0.35 + power * 0.16) * (0.5 + mod * 0.7);
    drawDendrite(ctx, x, 0, ang, len, 0.45 + power * 0.08, 0, Math.min(0.84, alpha), dark, rng);
  }

  const dots = ([95, 340, 820, 1450] as const)[power - 1] ?? 340;
  for (let i = 0; i < dots; i++) {
    const x = rng() * W;
    const pIdx = Math.min(63, Math.floor((x / W) * 64));
    const mod = Math.max(0.15, (patchWave[pIdx]! + 1) * 0.5);
    const y = Math.pow(rng(), 2.1) * (14 + power * 11) * (0.45 + mod * 0.75);
    const sz = rng() > 0.8 ? 1.3 : 0.8;
    const a = (0.08 + rng() * 0.45) * mod * (1 - y / (24 + power * 10));
    ctx.fillStyle = `rgba(241, 248, 255, ${Math.max(0.03, a).toFixed(3)})`;
    ctx.fillRect(x, y, sz, sz);
  }

  return canvas.toDataURL('image/png');
}

function renderIcicles(power: PowerLevel, dark: boolean, globalSeed: number): { url: string; displayH: number } {
  const W = 512;
  const H = 32;
  const pair = createCanvas(W, H);
  if (!pair) return { url: '', displayH: 10 };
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

  return { url: canvas.toDataURL('image/png'), displayH: ([5, 8, 12, 17] as const)[power - 1] ?? 8 };
}

function getOrBuildAssets(power: PowerLevel, dark: boolean, globalSeed = 1): SurfaceCacheEntry {
  const key = `${globalSeed}:${power}:${dark ? 'd' : 'l'}`;
  const cached = CACHE.get(key);
  if (cached) return cached;

  // Keep memory cache bounded across repeated seed toggles
  if (CACHE.size > 24) {
    const oldest = CACHE.keys().next().value;
    if (oldest) CACHE.delete(oldest);
  }

  const cap = renderSnowStrip(power, dark, false, globalSeed);
  const tile = renderSnowStrip(power, dark, true, globalSeed);
  const icicle = renderIcicles(power, dark, globalSeed);

  const variants: FrostVariantTextures[] = [];
  for (let v = 0; v < VARIANT_COUNT; v++) {
    variants.push({
      frostTopUrl: `url("${renderTopEdgeFrost(power, dark, v, globalSeed)}")`,
      frostTrUrl: `url("${renderCornerFrost('tr', power, dark, v, globalSeed)}")`,
      frostTlUrl: `url("${renderCornerFrost('tl', power, dark, v, globalSeed)}")`,
      frostBlUrl: `url("${renderCornerFrost('bl', power, dark, v, globalSeed)}")`,
      frostBrUrl: `url("${renderCornerFrost('br', power, dark, v, globalSeed)}")`,
    });
  }

  const entry: SurfaceCacheEntry = {
    snowCapUrl: cap.url ? `url("${cap.url}")` : 'none',
    snowTileUrl: tile.url ? `url("${tile.url}")` : 'none',
    icicleUrl: icicle.url ? `url("${icicle.url}")` : 'none',
    capHeightPx: cap.displayH,
    icicleHeightPx: icicle.displayH,
    variants,
  };
  CACHE.set(key, entry);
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
): void {
  if (mode === 'none') {
    for (const v of SURFACE_VAR_NAMES) root.style.removeProperty(v);
    return;
  }

  const assets = getOrBuildAssets(power, dark, globalSeed);
  const v0 = assets.variants[0]!;
  root.style.setProperty('--wfx-frost-tr-url', v0.frostTrUrl);
  root.style.setProperty('--wfx-frost-tl-url', v0.frostTlUrl);
  root.style.setProperty('--wfx-frost-bl-url', v0.frostBlUrl);
  root.style.setProperty('--wfx-frost-br-url', v0.frostBrUrl);
  root.style.setProperty('--wfx-frost-top-url', v0.frostTopUrl);

  if (mode === 'frost') {
    root.style.setProperty('--wfx-snow-cap-url', assets.snowCapUrl);
    root.style.setProperty('--wfx-snow-tile-url', assets.snowTileUrl);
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
): void {
  const assets = getOrBuildAssets(power, dark, globalSeed);
  const h = hashSeed(`${globalSeed}:${elKey}`);
  const rng = createSeededRng(h);

  const vTop = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vTl = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vTr = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vBl = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vBr = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;

  // Windward vector: wind coming from upper-left emphasizes TL + TR top edges slightly over leeward BR
  const rad = (windDeg * Math.PI) / 180;
  const wx = Math.cos(rad);
  const wy = Math.sin(rad);

  const cornerSize = (dirX: number, dirY: number, minScale: number): [number, number] => {
    const alignment = (dirX * wx + dirY * wy) * 0.22;
    const scale = Math.max(minScale, Math.min(1.42, 0.72 + rng() * 0.56 + alignment));
    const skipOnLight = power <= 2 && rng() < 0.22;
    if (skipOnLight) return [0, 0];
    return [Math.round(142 * scale), Math.round(98 * scale)];
  };

  const [tlW, tlH] = cornerSize(-1, -1, 0.55);
  const [trW, trH] = cornerSize(1, -1, 0.45);
  const [blW, blH] = cornerSize(-1, 1, 0.45);
  const [brW, brH] = cornerSize(1, 1, 0.4);

  const topShift = Math.round(rng() * 256);
  const snowShift = Math.round(rng() * 256);
  const elOpacity = (0.62 + rng() * 0.44).toFixed(3);

  el.style.setProperty('--wfx-el-frost-top', vTop.frostTopUrl);
  el.style.setProperty('--wfx-el-frost-tl', tlW > 0 ? vTl.frostTlUrl : 'none');
  el.style.setProperty('--wfx-el-frost-tr', trW > 0 ? vTr.frostTrUrl : 'none');
  el.style.setProperty('--wfx-el-frost-bl', blW > 0 ? vBl.frostBlUrl : 'none');
  el.style.setProperty('--wfx-el-frost-br', brW > 0 ? vBr.frostBrUrl : 'none');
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

export function getSensorFrostStyle(
  tempF: number | undefined | null,
  dark = true,
  seed?: string | number,
  globalSeed = 1,
): Record<string, string> | undefined {
  const fp = sensorFrostPower(tempF);
  if (fp === 0) return undefined;
  const assets = getOrBuildAssets(fp, dark, globalSeed);
  const rng = createSeededRng(hashSeed(`${globalSeed}:sensor:${seed ?? tempF ?? 0}:${fp}`));

  const vTop = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vTl = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vTr = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;
  const vBl = assets.variants[Math.floor(rng() * VARIANT_COUNT)]!;

  const trW = Math.round(92 + rng() * 68);
  const trH = Math.round(64 + rng() * 48);
  const blW = Math.round(88 + rng() * 72);
  const blH = Math.round(62 + rng() * 46);
  const tlW = Math.round(76 + rng() * 64);
  const tlH = Math.round(54 + rng() * 42);
  const topShift = Math.round(rng() * 240);

  const sensorOps = [0.16, 0.36, 0.62, 0.88] as const;
  const baseOp = sensorOps[fp - 1] ?? 0.36;

  return {
    '--wfx-s-frost-top': vTop.frostTopUrl,
    '--wfx-s-frost-tl': rng() < (fp === 1 ? 0.35 : 0.75) ? vTl.frostTlUrl : 'none',
    '--wfx-s-frost-tr': vTr.frostTrUrl,
    '--wfx-s-frost-bl': fp >= 2 || rng() < 0.5 ? vBl.frostBlUrl : 'none',
    '--wfx-s-snow-tile': assets.snowTileUrl,
    '--wfx-s-tl-w': `${tlW}px`,
    '--wfx-s-tl-h': `${tlH}px`,
    '--wfx-s-tr-w': `${trW}px`,
    '--wfx-s-tr-h': `${trH}px`,
    '--wfx-s-bl-w': `${blW}px`,
    '--wfx-s-bl-h': `${blH}px`,
    '--wfx-s-top-x': `-${topShift}px`,
    '--wfx-s-frost-op': Math.max(0.08, Math.min(0.95, baseOp + (rng() - 0.5) * 0.08)).toFixed(3),
  };
}
