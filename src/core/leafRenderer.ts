// SPDX-License-Identifier: AGPL-3.0-only

export type LeafSpecies =
  | 'maple'
  | 'oak'
  | 'birch'
  | 'ginkgo'
  | 'elm'
  | 'sakura'
  | 'magnolia';

export const AUTUMN_LEAF_SPECIES: readonly LeafSpecies[] = [
  'maple',
  'oak',
  'birch',
  'ginkgo',
  'elm',
];

export const SPRING_PETAL_SPECIES: readonly LeafSpecies[] = [
  'sakura',
  'magnolia',
];

export interface LeafSpriteOptions {
  species?: LeafSpecies | undefined;
  paletteIdx?: number | undefined;
  size: number;
  rot: number;
  pitch?: number | undefined;
  roll?: number | undefined;
  alpha?: number | undefined;
  isDark?: boolean | undefined;
  shadow?: boolean | undefined;
}

interface PaletteStops {
  center: string;
  mid: string;
  tip: string;
  vein: string;
  edge: string;
  undersideCenter: string;
  undersideTip: string;
}

const AUTUMN_PALETTES: readonly PaletteStops[] = [
  // Sugar maple crimson-amber
  {
    center: '#f59e0b',
    mid: '#ea580c',
    tip: '#991b1b',
    vein: 'rgba(120, 38, 12, 0.72)',
    edge: 'rgba(69, 10, 10, 0.55)',
    undersideCenter: '#d6a36c',
    undersideTip: '#a15a42',
  },
  // Golden amber-saffron
  {
    center: '#fde047',
    mid: '#f59e0b',
    tip: '#b45309',
    vein: 'rgba(146, 64, 14, 0.68)',
    edge: 'rgba(92, 40, 8, 0.48)',
    undersideCenter: '#e2c97a',
    undersideTip: '#b88346',
  },
  // Scarlet & flame
  {
    center: '#fb923c',
    mid: '#dc2626',
    tip: '#7f1d1d',
    vein: 'rgba(69, 10, 10, 0.7)',
    edge: 'rgba(60, 14, 14, 0.56)',
    undersideCenter: '#cf7d59',
    undersideTip: '#8d413b',
  },
  // Russet chestnut oak
  {
    center: '#d97706',
    mid: '#9a3412',
    tip: '#451a03',
    vein: 'rgba(67, 20, 7, 0.76)',
    edge: 'rgba(41, 15, 6, 0.62)',
    undersideCenter: '#b48a5b',
    undersideTip: '#764d32',
  },
  // Olive-gold transitioning
  {
    center: '#bef264',
    mid: '#eab308',
    tip: '#a16207',
    vein: 'rgba(113, 63, 18, 0.65)',
    edge: 'rgba(66, 32, 6, 0.44)',
    undersideCenter: '#c9cf8a',
    undersideTip: '#9c8649',
  },
];

const PETAL_PALETTES: readonly PaletteStops[] = [
  {
    center: '#fef2f2',
    mid: '#fbcfe8',
    tip: '#f472b6',
    vein: 'rgba(219, 39, 119, 0.28)',
    edge: 'rgba(190, 24, 93, 0.28)',
    undersideCenter: '#f9e6ee',
    undersideTip: '#e7a1c1',
  },
  {
    center: '#fff1f2',
    mid: '#fecdd3',
    tip: '#fb7185',
    vein: 'rgba(225, 29, 72, 0.24)',
    edge: 'rgba(190, 18, 60, 0.25)',
    undersideCenter: '#fae5e7',
    undersideTip: '#ea9da8',
  },
  {
    center: '#fefce8',
    mid: '#fce7f3',
    tip: '#e879f9',
    vein: 'rgba(162, 28, 175, 0.22)',
    edge: 'rgba(134, 25, 143, 0.24)',
    undersideCenter: '#f5ebf6',
    undersideTip: '#d6a4de',
  },
];

const spriteCache = new Map<string, HTMLCanvasElement>();

export function pickLeafSpecies(seed: number, isPetal: boolean): LeafSpecies {
  const list = isPetal ? SPRING_PETAL_SPECIES : AUTUMN_LEAF_SPECIES;
  const idx = Math.abs(Math.floor(seed)) % list.length;
  return list[idx]!;
}

function getPalette(species: LeafSpecies, paletteIdx: number): PaletteStops {
  const isPetal = species === 'sakura' || species === 'magnolia';
  const list = isPetal ? PETAL_PALETTES : AUTUMN_PALETTES;
  return list[Math.abs(Math.floor(paletteIdx)) % list.length]!;
}

function traceLeafShape(ctx: CanvasRenderingContext2D, species: LeafSpecies, r: number): void {
  ctx.beginPath();
  if (species === 'maple') {
    // 5-lobed sugar maple silhouette oriented along -Y tip / +Y stem
    ctx.moveTo(0, r * 0.62);
    ctx.lineTo(-r * 0.22, r * 0.44);
    ctx.lineTo(-r * 0.78, r * 0.52);
    ctx.lineTo(-r * 0.56, r * 0.22);
    ctx.lineTo(-r * 0.96, -r * 0.04);
    ctx.lineTo(-r * 0.46, -r * 0.18);
    ctx.lineTo(-r * 0.72, -r * 0.62);
    ctx.lineTo(-r * 0.28, -r * 0.48);
    ctx.lineTo(0, -r * 1.0);
    ctx.lineTo(r * 0.28, -r * 0.48);
    ctx.lineTo(r * 0.72, -r * 0.62);
    ctx.lineTo(r * 0.46, -r * 0.18);
    ctx.lineTo(r * 0.96, -r * 0.04);
    ctx.lineTo(r * 0.56, r * 0.22);
    ctx.lineTo(r * 0.78, r * 0.52);
    ctx.lineTo(r * 0.22, r * 0.44);
    ctx.closePath();
  } else if (species === 'oak') {
    // Sinusoidal lobed red oak blade
    ctx.moveTo(0, r * 0.85);
    ctx.quadraticCurveTo(-r * 0.25, r * 0.68, -r * 0.48, r * 0.46);
    ctx.quadraticCurveTo(-r * 0.22, r * 0.34, -r * 0.68, r * 0.18);
    ctx.quadraticCurveTo(-r * 0.28, r * 0.05, -r * 0.74, -r * 0.22);
    ctx.quadraticCurveTo(-r * 0.3, -r * 0.36, -r * 0.52, -r * 0.64);
    ctx.quadraticCurveTo(-r * 0.22, -r * 0.74, 0, -r * 0.98);
    ctx.quadraticCurveTo(r * 0.22, -r * 0.74, r * 0.52, -r * 0.64);
    ctx.quadraticCurveTo(r * 0.3, -r * 0.36, r * 0.74, -r * 0.22);
    ctx.quadraticCurveTo(r * 0.28, r * 0.05, r * 0.68, r * 0.18);
    ctx.quadraticCurveTo(r * 0.22, r * 0.34, r * 0.48, r * 0.46);
    ctx.quadraticCurveTo(r * 0.25, r * 0.68, 0, r * 0.85);
    ctx.closePath();
  } else if (species === 'ginkgo') {
    // Iconic bilobed fan ginkgo
    ctx.moveTo(0, r * 0.76);
    ctx.quadraticCurveTo(-r * 0.32, r * 0.42, -r * 0.88, -r * 0.24);
    ctx.quadraticCurveTo(-r * 0.96, -r * 0.72, -r * 0.44, -r * 0.88);
    ctx.quadraticCurveTo(-r * 0.15, -r * 0.92, -r * 0.05, -r * 0.56);
    ctx.lineTo(0, -r * 0.62);
    ctx.lineTo(r * 0.05, -r * 0.56);
    ctx.quadraticCurveTo(r * 0.15, -r * 0.92, r * 0.44, -r * 0.88);
    ctx.quadraticCurveTo(r * 0.96, -r * 0.72, r * 0.88, -r * 0.24);
    ctx.quadraticCurveTo(r * 0.32, r * 0.42, 0, r * 0.76);
    ctx.closePath();
  } else if (species === 'birch') {
    // Finely serrated ovate birch leaf with tapered point
    ctx.moveTo(0, r * 0.8);
    const leftPts: [number, number][] = [
      [-r * 0.42, r * 0.62],
      [-r * 0.38, r * 0.5],
      [-r * 0.62, r * 0.26],
      [-r * 0.52, r * 0.14],
      [-r * 0.64, -r * 0.12],
      [-r * 0.46, -r * 0.24],
      [-r * 0.48, -r * 0.52],
      [-r * 0.24, -r * 0.66],
      [0, -r * 0.98],
    ];
    for (const [px, py] of leftPts) ctx.lineTo(px, py);
    for (let i = leftPts.length - 2; i >= 0; i--) {
      ctx.lineTo(-leftPts[i]![0], leftPts[i]![1]);
    }
    ctx.lineTo(0, r * 0.8);
    ctx.closePath();
  } else if (species === 'elm') {
    // Slightly asymmetric serrated elm blade
    ctx.moveTo(-r * 0.04, r * 0.8);
    ctx.quadraticCurveTo(-r * 0.66, r * 0.44, -r * 0.56, -r * 0.18);
    ctx.quadraticCurveTo(-r * 0.46, -r * 0.66, 0.03 * r, -r * 0.98);
    ctx.quadraticCurveTo(r * 0.52, -r * 0.58, r * 0.6, -r * 0.06);
    ctx.quadraticCurveTo(r * 0.62, r * 0.52, -r * 0.04, r * 0.8);
    ctx.closePath();
  } else if (species === 'sakura') {
    // Heart-notched cherry blossom petal
    ctx.moveTo(0, r * 0.84);
    ctx.bezierCurveTo(-r * 0.55, r * 0.45, -r * 0.72, -r * 0.35, -r * 0.38, -r * 0.86);
    ctx.lineTo(-r * 0.12, -r * 0.94);
    ctx.lineTo(0, -r * 0.72);
    ctx.lineTo(r * 0.12, -r * 0.94);
    ctx.lineTo(r * 0.38, -r * 0.86);
    ctx.bezierCurveTo(r * 0.72, -r * 0.35, r * 0.55, r * 0.45, 0, r * 0.84);
    ctx.closePath();
  } else {
    // Magnolia cupped oval petal
    ctx.moveTo(0, r * 0.86);
    ctx.bezierCurveTo(-r * 0.62, r * 0.4, -r * 0.6, -r * 0.45, 0, -r * 0.96);
    ctx.bezierCurveTo(r * 0.6, -r * 0.45, r * 0.62, r * 0.4, 0, r * 0.86);
    ctx.closePath();
  }
}

function drawLeafVector(
  ctx: CanvasRenderingContext2D,
  species: LeafSpecies,
  paletteIdx: number,
  r: number,
  underside: boolean,
): void {
  const pal = getPalette(species, paletteIdx);
  const isPetal = species === 'sakura' || species === 'magnolia';

  ctx.save();
  traceLeafShape(ctx, species, r);
  const grad = ctx.createRadialGradient(0, r * 0.35, r * 0.08, 0, -r * 0.15, r * 1.08);
  if (underside) {
    grad.addColorStop(0, pal.undersideCenter);
    grad.addColorStop(1, pal.undersideTip);
  } else {
    grad.addColorStop(0, pal.center);
    grad.addColorStop(0.56, pal.mid);
    grad.addColorStop(1, pal.tip);
  }
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = Math.max(0.55, r * 0.045);
  ctx.strokeStyle = pal.edge;
  ctx.stroke();

  if (!isPetal) {
    // Subtle organic pigment freckles inside blade
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(69, 26, 3, 0.22)';
    const seedBase = (paletteIdx + 1) * 19 + species.length * 7;
    for (let k = 0; k < 5; k++) {
      const fx = Math.sin(seedBase + k * 2.4) * r * 0.42;
      const fy = Math.cos(seedBase + k * 3.1) * r * 0.48 - r * 0.1;
      ctx.beginPath();
      ctx.arc(fx, fy, r * 0.065, 0, Math.PI * 2);
      ctx.fill();
    }

    // Midrib and lateral veins
    ctx.strokeStyle = pal.vein;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.6, r * 0.055);
    ctx.beginPath();
    ctx.moveTo(0, r * 1.12);
    ctx.quadraticCurveTo(r * 0.04, r * 0.3, 0, -r * 0.9);
    ctx.stroke();

    ctx.lineWidth = Math.max(0.45, r * 0.032);
    if (species === 'maple') {
      const ribs: [number, number][] = [
        [-r * 0.68, -r * 0.56],
        [r * 0.68, -r * 0.56],
        [-r * 0.86, -r * 0.04],
        [r * 0.86, -r * 0.04],
        [-r * 0.64, r * 0.42],
        [r * 0.64, r * 0.42],
      ];
      for (const [vx, vy] of ribs) {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.34);
        ctx.lineTo(vx, vy);
        ctx.stroke();
      }
    } else if (species === 'ginkgo') {
      for (let v = -3; v <= 3; v++) {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.68);
        ctx.lineTo(v * r * 0.22, -r * 0.72);
        ctx.stroke();
      }
    } else {
      for (let row = -2; row <= 1; row++) {
        const y0 = row * r * 0.28 + r * 0.18;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.lineTo(-r * 0.46, y0 - r * 0.24);
        ctx.moveTo(0, y0);
        ctx.lineTo(r * 0.46, y0 - r * 0.24);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Curled brown stem outside blade base
    ctx.strokeStyle = pal.edge;
    ctx.lineWidth = Math.max(0.7, r * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, r * 0.64);
    ctx.quadraticCurveTo(r * 0.1, r * 0.92, r * 0.04, r * 1.15);
    ctx.stroke();
  } else {
    // Delicate translucent petal striations
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = pal.vein;
    ctx.lineWidth = Math.max(0.4, r * 0.03);
    for (let s = -2; s <= 2; s++) {
      ctx.beginPath();
      ctx.moveTo(0, r * 0.76);
      ctx.quadraticCurveTo(s * r * 0.14, r * 0.08, s * r * 0.19, -r * 0.68);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function getCachedLeafSprite(
  species: LeafSpecies,
  paletteIdx: number,
  underside: boolean,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const palMod = Math.abs(Math.floor(paletteIdx)) % 5;
  const key = `${species}:${palMod}:${underside ? 1 : 0}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;

  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const sCtx = cv.getContext('2d');
  if (!sCtx) return null;

  sCtx.translate(32, 31);
  drawLeafVector(sCtx, species, palMod, 23, underside);
  spriteCache.set(key, cv);
  return cv;
}

/**
 * Render an individual 3D-foreshortened botanical leaf or blossom petal.
 */
export function drawBotanicalLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  opts: LeafSpriteOptions,
): void {
  const {
    species = 'maple',
    paletteIdx = 0,
    size,
    rot,
    pitch = 0.2,
    roll = 0,
    alpha = 0.92,
    shadow = false,
  } = opts;

  const cosPitch = Math.cos(pitch);
  const scaleY = Math.max(0.22, Math.abs(cosPitch));
  const scaleX = Math.max(0.62, 1 - Math.abs(Math.sin(roll)) * 0.28);
  const underside = cosPitch < -0.15;
  const targetPx = Math.max(4, size * 2.55);

  if (shadow) {
    ctx.save();
    ctx.translate(x + 1.4, y + 1.8);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);
    ctx.fillStyle = `rgba(12, 8, 4, ${(alpha * 0.28).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, targetPx * 0.42, targetPx * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scaleX, scaleY);

  const sprite = getCachedLeafSprite(species, paletteIdx, underside);
  if (sprite) {
    ctx.drawImage(sprite, -targetPx * 0.5, -targetPx * 0.5, targetPx, targetPx);
  } else {
    drawLeafVector(ctx, species, paletteIdx, size * 0.95, underside);
  }
  ctx.restore();
}

/**
 * Render an organic piled botanical leaf bank across `leafBins` with deep interior
 * humus shadows and hundreds of crisp overlapping individual leaves along the silhouette.
 */
export function renderLeafMound(
  ctx: CanvasRenderingContext2D,
  leafBins: Float32Array,
  width: number,
  height: number,
  binW: number,
  isPetal: boolean,
  isDark: boolean,
  timeSec = 0,
): void {
  const binsCount = leafBins.length;
  let maxPile = 0;
  for (let i = 0; i < binsCount; i++) {
    const d = leafBins[i] ?? 0;
    if (d > maxPile) maxPile = d;
  }
  if (maxPile <= 1.2) return;

  // 1) Under-layer organic shaded humus/mulch bed so no gaps expose flat background
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let i = 0; i < binsCount; i++) {
    ctx.lineTo(i * binW, height - Math.max(0, (leafBins[i] ?? 0) - 2));
  }
  ctx.lineTo(width, height - Math.max(0, (leafBins[binsCount - 1] ?? 0) - 2));
  ctx.lineTo(width, height);
  ctx.closePath();

  const bedGrad = ctx.createLinearGradient(0, height - Math.max(24, maxPile), 0, height);
  if (isPetal) {
    bedGrad.addColorStop(0, isDark ? 'rgba(131, 24, 67, 0.56)' : 'rgba(244, 114, 182, 0.48)');
    bedGrad.addColorStop(1, isDark ? 'rgba(65, 11, 34, 0.88)' : 'rgba(157, 23, 77, 0.72)');
  } else {
    bedGrad.addColorStop(0, isDark ? 'rgba(120, 53, 15, 0.62)' : 'rgba(146, 64, 14, 0.54)');
    bedGrad.addColorStop(0.5, isDark ? 'rgba(69, 26, 3, 0.84)' : 'rgba(92, 40, 8, 0.78)');
    bedGrad.addColorStop(1, isDark ? 'rgba(32, 14, 4, 0.94)' : 'rgba(56, 24, 6, 0.88)');
  }
  ctx.fillStyle = bedGrad;
  ctx.fill();

  // 2) Deterministic packed interior leaf layers + crispy sun-kissed crown leaves
  const stepX = Math.max(12, Math.round(binW * 2));
  for (let pass = 0; pass < 3; pass++) {
    const passAlpha = pass === 0 ? 0.62 : pass === 1 ? 0.84 : 0.97;
    for (let px = 4; px < width - 4; px += stepX) {
      const bin = Math.min(binsCount - 1, Math.max(0, Math.floor(px / binW)));
      const depth = leafBins[bin] ?? 0;
      if (depth < 2.5) continue;

      const layersHere = pass === 2 ? 1 : Math.min(8, Math.max(1, Math.floor(depth / 18)));
      for (let ly = 0; ly < layersHere; ly++) {
        const seed = bin * 37 + pass * 113 + ly * 19;
        const jitterX = Math.sin(seed * 1.7) * (stepX * 0.48);
        const yFrac =
          pass === 2
            ? 0.92 + Math.sin(seed * 2.3) * 0.08
            : (ly + 0.35 + (Math.cos(seed * 1.9) * 0.25)) / Math.max(1, layersHere);
        const y = height - Math.min(depth, Math.max(3, depth * yFrac));
        const flutter = pass === 2 ? Math.sin(timeSec * 2.1 + seed) * 0.09 : 0;
        const species = pickLeafSpecies(seed, isPetal);
        const sz = pass === 2 ? 5.6 + (seed % 4) * 1.15 : 5.0 + (seed % 3) * 1.25;

        drawBotanicalLeaf(ctx, px + jitterX, y, {
          species,
          paletteIdx: seed + pass,
          size: sz,
          rot: (seed * 0.73) % (Math.PI * 2) + flutter,
          pitch: pass === 2 ? 0.25 + (seed % 5) * 0.12 : 0.4 + (seed % 4) * 0.14,
          roll: ((seed % 7) - 3) * 0.14,
          alpha: passAlpha,
          isDark,
          shadow: pass === 2,
        });
      }
    }
  }
}
