// SPDX-License-Identifier: AGPL-3.0-only

export interface UiExclusionRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
}

export type MotifSpawnZone =
  | 'top-left'
  | 'top-right'
  | 'left-gutter'
  | 'right-gutter'
  | 'upper-band';

export interface SafeMotifSpawn {
  zone: MotifSpawnZone;
  x: number;
  y: number;
  vx: number;
  vy: number;
  clear: boolean;
}

export function expandExclusionRect(r: UiExclusionRect, pad: number): UiExclusionRect {
  const p = Math.max(0, pad);
  return {
    left: r.left - p,
    top: r.top - p,
    width: r.width + p * 2,
    height: r.height + p * 2,
    radius: r.radius > 0 ? r.radius + p : 0,
  };
}

export function rectsIntersect(a: UiExclusionRect, b: UiExclusionRect): boolean {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

/**
 * Returns true when `inner` lies completely inside `outer` (with a small rounding tolerance).
 */
export function rectContains(outer: UiExclusionRect, inner: UiExclusionRect, eps = 1): boolean {
  return (
    outer.left <= inner.left + eps &&
    outer.top <= inner.top + eps &&
    outer.left + outer.width >= inner.left + inner.width - eps &&
    outer.top + outer.height >= inner.top + inner.height - eps
  );
}

/**
 * Clamps rects to viewport bounds, drops degenerate / full-viewport wrappers,
 * and prunes rects completely contained inside larger exclusion rects.
 */
export function filterUiExclusionRects(
  rects: readonly UiExclusionRect[],
  viewportW: number,
  viewportH: number,
  maxCount = 48,
): UiExclusionRect[] {
  const clamped: UiExclusionRect[] = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    const left = Math.max(0, r.left);
    const top = Math.max(0, r.top);
    const right = Math.min(viewportW, r.left + r.width);
    const bottom = Math.min(viewportH, r.top + r.height);
    const width = right - left;
    const height = bottom - top;
    if (width < 20 || height < 14) continue;
    if (width >= viewportW * 0.94 && height >= viewportH * 0.85) continue;
    clamped.push({
      left,
      top,
      width,
      height,
      radius: Math.max(0, Math.min(r.radius, width * 0.5, height * 0.5)),
    });
  }

  // Sort largest-area first so parent cards prune contained buttons/readouts cleanly.
  clamped.sort((a, b) => b.width * b.height - a.width * a.height);

  const out: UiExclusionRect[] = [];
  for (let i = 0; i < clamped.length && out.length < maxCount; i++) {
    const cand = clamped[i]!;
    let contained = false;
    for (let j = 0; j < out.length; j++) {
      if (rectContains(out[j]!, cand)) {
        contained = true;
        break;
      }
    }
    if (!contained) out.push(cand);
  }
  return out;
}

export function addRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Clips the canvas to the exact complement of the UNION of all exclusion rects.
 *
 * Unlike putting every hole into a single `evenodd` path (which flips back to
 * "visible" wherever two rects overlap or a button sits inside a card), clipping
 * one hole per pass intersects each complement cleanly:
 *   intersection_i(complement(R_i)) = complement(union_i(R_i)).
 */
export function clipOutsideUiRects(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  viewportH: number,
  exclusions: readonly UiExclusionRect[],
): boolean {
  if (exclusions.length === 0) return false;
  ctx.save();
  for (let i = 0; i < exclusions.length; i++) {
    const r = exclusions[i]!;
    if (r.width <= 0 || r.height <= 0) continue;
    ctx.beginPath();
    ctx.rect(0, 0, viewportW, viewportH);
    addRoundedRectPath(ctx, r.left, r.top, r.width, r.height, r.radius);
    ctx.clip('evenodd');
  }
  return true;
}

const ALL_ZONES: readonly MotifSpawnZone[] = [
  'top-left',
  'top-right',
  'left-gutter',
  'right-gutter',
  'upper-band',
];

function sampleZoneCoords(
  zone: MotifSpawnZone,
  viewportW: number,
  viewportH: number,
  rng: () => number,
): { x: number; y: number; vx: number; vy: number } {
  if (zone === 'top-left') {
    return {
      x: 28 + rng() * Math.min(150, viewportW * 0.14),
      y: 66 + rng() * Math.min(110, viewportH * 0.14),
      vx: (rng() - 0.5) * 1.4,
      vy: -3 - rng() * 4.5,
    };
  }
  if (zone === 'top-right') {
    return {
      x: viewportW - 28 - rng() * Math.min(150, viewportW * 0.14),
      y: 66 + rng() * Math.min(110, viewportH * 0.14),
      vx: (rng() - 0.5) * 1.4,
      vy: -3 - rng() * 4.5,
    };
  }
  if (zone === 'left-gutter') {
    return {
      x: 16 + rng() * Math.min(54, viewportW * 0.055),
      y: viewportH * (0.24 + rng() * 0.56),
      vx: (rng() - 0.5) * 1.1,
      vy: -3.5 - rng() * 4.5,
    };
  }
  if (zone === 'right-gutter') {
    return {
      x: viewportW - 16 - rng() * Math.min(54, viewportW * 0.055),
      y: viewportH * (0.24 + rng() * 0.56),
      vx: (rng() - 0.5) * 1.1,
      vy: -3.5 - rng() * 4.5,
    };
  }
  return {
    x: viewportW * (0.22 + rng() * 0.56),
    y: 62 + rng() * Math.min(72, viewportH * 0.1),
    vx: (rng() - 0.5) * 1.6,
    vy: -3 - rng() * 4,
  };
}

/**
 * Picks a spawn coordinate for an ephemeral holiday sprite that avoids UI exclusion rects.
 * Falls back across the remaining viewport margin zones before returning `clear: false`.
 */
export function pickSafeMotifSpawn(
  preferredZone: MotifSpawnZone,
  viewportW: number,
  viewportH: number,
  spriteRadius: number,
  exclusions: readonly UiExclusionRect[],
  rng: () => number = Math.random,
): SafeMotifSpawn {
  const orderedZones: MotifSpawnZone[] = [
    preferredZone,
    ...ALL_ZONES.filter((z) => z !== preferredZone),
  ];
  const pad = Math.max(8, spriteRadius);

  for (let zi = 0; zi < orderedZones.length; zi++) {
    const z = orderedZones[zi]!;
    const attempts = zi === 0 ? 10 : 5;
    for (let a = 0; a < attempts; a++) {
      const cand = sampleZoneCoords(z, viewportW, viewportH, rng);
      const box: UiExclusionRect = {
        left: cand.x - pad,
        top: cand.y - pad,
        width: pad * 2,
        height: pad * 2,
        radius: 0,
      };
      let blocked = false;
      for (let ei = 0; ei < exclusions.length; ei++) {
        if (rectsIntersect(box, exclusions[ei]!)) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        return { zone: z, x: cand.x, y: cand.y, vx: cand.vx, vy: cand.vy, clear: true };
      }
    }
  }

  const fallback = sampleZoneCoords(preferredZone, viewportW, viewportH, rng);
  return {
    zone: preferredZone,
    x: fallback.x,
    y: fallback.y,
    vx: fallback.vx,
    vy: fallback.vy,
    clear: exclusions.length === 0,
  };
}
