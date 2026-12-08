/**
 * Cleanroom procedural frost, snow-drift, and freezing-rain glaze texture
 * generator. Renders seeded deterministic 2D canvases (subsurface icy mist,
 * 3-order 60-degree hexagonal dendritic crystal fronds, dense micro-crystalline
 * hoarfrost stipple, multi-octave wind-sculpted snow ridges, and refractive
 * glaze icicles) into cached data URLs for 0%-CPU CSS composition.
 */

export type SurfaceMode = 'none' | 'frost' | 'glaze';
export type PowerLevel = 1 | 2 | 3 | 4;

interface SurfaceCacheEntry {
  snowCapUrl: string;
  snowTileUrl: string;
  frostTopUrl: string;
  frostTrUrl: string;
  frostTlUrl: string;
  frostBlUrl: string;
  frostBrUrl: string;
  icicleUrl: string;
  capHeightPx: number;
  icicleHeightPx: number;
}

const CACHE = new Map<string, SurfaceCacheEntry>();

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function renderSnowStrip(power: PowerLevel, dark: boolean, periodic: boolean): { url: string; displayH: number } {
  const W = 512;
  const H = 36;
  const pair = createCanvas(W, H);
  if (!pair) return { url: '', displayH: 8 };
  const [canvas, ctx] = pair;

  const capHeights: Record<PowerLevel, number> = { 1: 6, 2: 9, 3: 13, 4: 17 };
  const maxDriftPx = 5 + power * 6.5;
  const seed = periodic ? 104729 : 88177 + power * 919;
  const rng = makeRng(seed + 13);

  const heights = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const t = x / (W - 1);
    const edgeTaper = periodic ? 1 : Math.pow(Math.sin(Math.PI * t), 0.34);
    const macro = ridgedFbm(t, periodic, seed);
    const micro = (valueNoise1d(t * 96, periodic ? 96 : null, seed + 503) - 0.5) * 0.14;
    const h = Math.max(1.2, (0.28 + 0.72 * macro + micro) * maxDriftPx * edgeTaper);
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
): string {
  const W = 280;
  const H = 190;
  const pair = createCanvas(W, H);
  if (!pair) return '';
  const [canvas, ctx] = pair;

  const seedMap = { tr: 1101, tl: 2203, bl: 3307, br: 4409 };
  const rng = makeRng(seedMap[corner] + power * 571);

  const originX = corner === 'tr' || corner === 'br' ? W : 0;
  const originY = corner === 'bl' || corner === 'br' ? H : 0;
  const dirX = originX === 0 ? 1 : -1;
  const dirY = originY === 0 ? 1 : -1;

  const reachScale = 0.48 + power * 0.16;

  const grad = ctx.createRadialGradient(originX, originY, 4, originX, originY, 175 * reachScale);
  grad.addColorStop(0, dark ? `rgba(241, 248, 255, ${(0.22 + power * 0.06).toFixed(2)})` : `rgba(255, 255, 255, ${(0.28 + power * 0.06).toFixed(2)})`);
  grad.addColorStop(0.45, dark ? `rgba(186, 230, 253, ${(0.09 + power * 0.03).toFixed(2)})` : `rgba(224, 242, 254, ${(0.14 + power * 0.03).toFixed(2)})`);
  grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const frondCount = 10 + power * 9;
  for (let i = 0; i < frondCount; i++) {
    const alongTopOrBottom = i % 2 === 0;
    const edgeDist = Math.pow(rng(), 1.35) * (alongTopOrBottom ? 210 : 145) * reachScale;
    const sx = alongTopOrBottom ? originX + dirX * edgeDist : originX;
    const sy = alongTopOrBottom ? originY : originY + dirY * edgeDist;

    const inwardCenterAngle = Math.atan2(dirY * (0.45 + rng() * 0.8), dirX * (0.45 + rng() * 0.8));
    const edgeBiasAngle = alongTopOrBottom
      ? Math.atan2(dirY, (rng() - 0.5) * 1.1)
      : Math.atan2((rng() - 0.5) * 1.1, dirX);
    const angle = edgeDist < 42 ? inwardCenterAngle : edgeBiasAngle;

    const prox = 1 - Math.min(1, edgeDist / 220);
    const len = (24 + rng() * 62) * reachScale * (0.45 + 0.55 * prox);
    const alpha = (0.34 + rng() * 0.42) * (0.65 + power * 0.09);

    drawDendrite(ctx, sx, sy, angle, len, 0.72 + power * 0.1, 0, Math.min(0.88, alpha), dark, rng);
  }

  const stippleCount = 320 + power * 480;
  for (let i = 0; i < stippleCount; i++) {
    const u = rng();
    const edgeMode = rng();
    let px: number;
    let py: number;
    if (edgeMode < 0.5) {
      const r = Math.pow(u, 1.55) * 235 * reachScale;
      const th = rng() * (Math.PI / 2);
      px = originX + dirX * Math.cos(th) * r;
      py = originY + dirY * Math.sin(th) * r * 0.78;
    } else if (edgeMode < 0.78) {
      px = originX + dirX * rng() * W * 0.92;
      py = originY + dirY * Math.pow(rng(), 2.2) * 58 * reachScale;
    } else {
      px = originX + dirX * Math.pow(rng(), 2.2) * 56 * reachScale;
      py = originY + dirY * rng() * H * 0.88;
    }

    if (px < 0 || px >= W || py < 0 || py >= H) continue;
    const dx = Math.abs(px - originX) / W;
    const dy = Math.abs(py - originY) / H;
    const falloff = Math.max(0.08, 1 - Math.sqrt(dx * dx + dy * dy) * 0.95);
    const a = (0.12 + rng() * 0.58) * falloff * (0.55 + power * 0.12);
    const sz = rng() > 0.82 ? 1.5 : rng() > 0.42 ? 1.0 : 0.7;

    ctx.fillStyle =
      rng() > 0.35
        ? `rgba(248, 250, 252, ${Math.min(0.85, a).toFixed(3)})`
        : `rgba(186, 230, 253, ${Math.min(0.85, a).toFixed(3)})`;
    ctx.fillRect(px, py, sz, sz);
  }

  return canvas.toDataURL('image/png');
}

function renderTopEdgeFrost(power: PowerLevel, dark: boolean): string {
  const W = 512;
  const H = 64;
  const pair = createCanvas(W, H);
  if (!pair) return '';
  const [canvas, ctx] = pair;
  const rng = makeRng(7919 + power * 313);

  const reachY = 14 + power * 7;
  const mist = ctx.createLinearGradient(0, 0, 0, reachY);
  mist.addColorStop(0, dark ? `rgba(224, 242, 254, ${(0.07 + power * 0.025).toFixed(2)})` : `rgba(255, 255, 255, ${(0.10 + power * 0.025).toFixed(2)})`);
  mist.addColorStop(1, 'rgba(224, 242, 254, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, W, reachY);

  const fronds = 16 + power * 10;
  for (let i = 0; i < fronds; i++) {
    const x = rng() * W;
    const len = (7 + rng() * 14) * (0.55 + power * 0.15);
    const ang = Math.PI / 2 + (rng() - 0.5) * 0.95;
    const alpha = 0.22 + rng() * 0.34;
    drawDendrite(ctx, x, 0, ang, len, 0.55 + power * 0.06, 0, alpha, dark, rng);
  }

  const dots = 260 + power * 360;
  for (let i = 0; i < dots; i++) {
    const x = rng() * W;
    const y = Math.pow(rng(), 2.1) * (16 + power * 10);
    const sz = rng() > 0.8 ? 1.3 : 0.8;
    const a = (0.1 + rng() * 0.45) * (1 - y / (22 + power * 10));
    ctx.fillStyle = `rgba(241, 248, 255, ${Math.max(0.04, a).toFixed(3)})`;
    ctx.fillRect(x, y, sz, sz);
  }

  return canvas.toDataURL('image/png');
}

function renderIcicles(power: PowerLevel, dark: boolean): { url: string; displayH: number } {
  const W = 512;
  const H = 32;
  const pair = createCanvas(W, H);
  if (!pair) return { url: '', displayH: 10 };
  const [canvas, ctx] = pair;
  const rng = makeRng(9931 + power * 149);

  const glaze = ctx.createLinearGradient(0, 0, 0, 4);
  glaze.addColorStop(0, 'rgba(224, 242, 254, 0.72)');
  glaze.addColorStop(1, 'rgba(125, 211, 252, 0.15)');
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, W, 3.5);

  const count = 18 + power * 12;
  const maxLen = 7 + power * 5.2;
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

  return { url: canvas.toDataURL('image/png'), displayH: 6 + power * 2 };
}

function getOrBuildAssets(power: PowerLevel, dark: boolean): SurfaceCacheEntry {
  const key = `${power}:${dark ? 'd' : 'l'}`;
  const cached = CACHE.get(key);
  if (cached) return cached;

  const cap = renderSnowStrip(power, dark, false);
  const tile = renderSnowStrip(power, dark, true);
  const icicle = renderIcicles(power, dark);

  const entry: SurfaceCacheEntry = {
    snowCapUrl: cap.url ? `url("${cap.url}")` : 'none',
    snowTileUrl: tile.url ? `url("${tile.url}")` : 'none',
    frostTopUrl: `url("${renderTopEdgeFrost(power, dark)}")`,
    frostTrUrl: `url("${renderCornerFrost('tr', power, dark)}")`,
    frostTlUrl: `url("${renderCornerFrost('tl', power, dark)}")`,
    frostBlUrl: `url("${renderCornerFrost('bl', power, dark)}")`,
    frostBrUrl: `url("${renderCornerFrost('br', power, dark)}")`,
    icicleUrl: icicle.url ? `url("${icicle.url}")` : 'none',
    capHeightPx: cap.displayH,
    icicleHeightPx: icicle.displayH,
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

export function applyProceduralSurfaceAssets(
  root: HTMLElement,
  mode: SurfaceMode,
  power: PowerLevel,
  dark: boolean,
): void {
  if (mode === 'none') {
    for (const v of SURFACE_VAR_NAMES) root.style.removeProperty(v);
    return;
  }

  const assets = getOrBuildAssets(power, dark);
  root.style.setProperty('--wfx-frost-tr-url', assets.frostTrUrl);
  root.style.setProperty('--wfx-frost-tl-url', assets.frostTlUrl);
  root.style.setProperty('--wfx-frost-bl-url', assets.frostBlUrl);
  root.style.setProperty('--wfx-frost-br-url', assets.frostBrUrl);
  root.style.setProperty('--wfx-frost-top-url', assets.frostTopUrl);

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
): Record<string, string> | undefined {
  const fp = sensorFrostPower(tempF);
  if (fp === 0) return undefined;
  const assets = getOrBuildAssets(fp, dark);
  return {
    '--wfx-s-frost-top': assets.frostTopUrl,
    '--wfx-s-frost-tr': assets.frostTrUrl,
    '--wfx-s-frost-bl': assets.frostBlUrl,
    '--wfx-s-snow-tile': assets.snowTileUrl,
    '--wfx-s-frost-op': (0.28 + fp * 0.16).toFixed(3),
  };
}
