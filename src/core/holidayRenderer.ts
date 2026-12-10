import type { HolidayMotifKind, SpecialEventId } from './holidayDataset';
import { WFX_VERSION } from './brandMark';

export const DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL = '/weather-fx-runtime/holidays';
export const DEFAULT_CDN_HOLIDAY_ASSET_BASE_URL =
  'https://cdn.jsdelivr.net/gh/sworrl/weather-fx@main/assets/holidays';

/** Number of locally streamed / CDN-backed photorealistic WebP variants per holiday. */
export const HOLIDAY_PHOTO_SPRITE_COUNTS: Partial<Record<SpecialEventId, number>> = {
  hanukkah: 10,
  christmas: 10,
  christmas_eve: 10,
  winter_solstice: 10,
  kwanzaa: 10,
  new_years_eve: 10,
  newyear: 10,
  halloween: 10,
  thanksgiving: 10,
  valentine: 10,
  july4: 10,
  diwali: 10,
  lunar: 10,
  easter: 10,
  stpatricks: 10,
  mlk_day: 10,
  inauguration_day: 10,
  presidents_day: 10,
  memorial_day: 10,
  juneteenth: 10,
  labor_day: 10,
  columbus_indigenous_day: 10,
  veterans_day: 10,
  groundhog_day: 10,
};

let activeHolidayAssetBaseUrl = DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL;

interface PhotoSpriteEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement | null;
  triedFallbackCdn: boolean;
}

const PHOTO_SPRITE_CACHE = new Map<string, PhotoSpriteEntry>();

export function setHolidayAssetBaseUrl(url: string): void {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  activeHolidayAssetBaseUrl = clean || DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL;
  PHOTO_SPRITE_CACHE.clear();
}

export function getHolidayAssetBaseUrl(): string {
  return activeHolidayAssetBaseUrl;
}

export function getHolidayPhotoSpriteCount(eventId?: SpecialEventId): number {
  if (!eventId) return 0;
  return HOLIDAY_PHOTO_SPRITE_COUNTS[eventId] ?? 0;
}

export function getHolidayPhotoSpriteUrl(
  eventId: SpecialEventId,
  variantIndex: number,
  useFallbackCdn = false,
): string | null {
  const count = getHolidayPhotoSpriteCount(eventId);
  if (count <= 0) return null;
  const idx = (((Math.floor(variantIndex) % count) + count) % count) + 1;
  const padded = String(idx).padStart(2, '0');
  const base = (useFallbackCdn ? DEFAULT_CDN_HOLIDAY_ASSET_BASE_URL : activeHolidayAssetBaseUrl).replace(/\/+$/, '');
  return `${base}/${eventId}/${padded}.webp?v=${encodeURIComponent(WFX_VERSION)}`;
}

export function clearHolidayPhotoSpriteCache(): void {
  PHOTO_SPRITE_CACHE.clear();
}

function resolvePhotoSpriteImage(
  eventId: SpecialEventId,
  variantIndex: number,
): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const count = getHolidayPhotoSpriteCount(eventId);
  if (count <= 0) return null;
  const slot = ((Math.floor(variantIndex) % count) + count) % count;
  const key = `${eventId}:${slot}:${activeHolidayAssetBaseUrl}`;

  let entry = PHOTO_SPRITE_CACHE.get(key);
  if (entry) {
    if (entry.status === 'loaded' && entry.img && entry.img.complete && entry.img.naturalWidth > 0) {
      return entry.img;
    }
    return null;
  }

  const localUrl = getHolidayPhotoSpriteUrl(eventId, slot, false);
  if (!localUrl) return null;

  entry = {
    status: 'loading',
    img: null,
    triedFallbackCdn: activeHolidayAssetBaseUrl.startsWith(DEFAULT_CDN_HOLIDAY_ASSET_BASE_URL),
  };
  PHOTO_SPRITE_CACHE.set(key, entry);

  const loadIntoEntry = (url: string, isExternal: boolean): void => {
    const img = new Image();
    if (isExternal) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      if (PHOTO_SPRITE_CACHE.get(key) !== entry) return;
      entry.img = img;
      entry.status = img.naturalWidth > 0 ? 'loaded' : 'error';
    };
    img.onerror = () => {
      if (PHOTO_SPRITE_CACHE.get(key) !== entry) return;
      if (!entry.triedFallbackCdn) {
        entry.triedFallbackCdn = true;
        const cdnUrl = getHolidayPhotoSpriteUrl(eventId, slot, true);
        if (cdnUrl) {
          loadIntoEntry(cdnUrl, true);
          return;
        }
      }
      entry.status = 'error';
      entry.img = null;
    };
    img.src = url;
  };

  loadIntoEntry(localUrl, /^https?:\/\//i.test(localUrl));
  return null;
}

export interface FlameAnchor {
  nx: number;
  ny: number;
  scale: number;
  tint?: string;
}

export interface CachedHolidaySprite {
  canvas: HTMLCanvasElement;
  size: number;
  flames: FlameAnchor[];
}

export interface DrawHolidayMotifOptions {
  eventId?: SpecialEventId | undefined;
  variantIndex?: number | undefined;
  motif: HolidayMotifKind;
  x: number;
  y: number;
  size: number;
  alpha: number;
  timeSec: number;
  seed: number;
  night?: number | undefined;
  dark: boolean;
  accent?: string | undefined;
  sparkRgb?: readonly [string, string, string] | undefined;
  rotation?: number | undefined;
  spritePx?: number | undefined;
  highDetail?: boolean | undefined;
}

const MAX_CACHE_ENTRIES = 64;
const SPRITE_CACHE = new Map<string, CachedHolidaySprite>();

export function clearHolidaySpriteCache(): void {
  SPRITE_CACHE.clear();
}

export function getHolidaySpriteCacheSize(): number {
  return SPRITE_CACHE.size;
}

function makeOffscreenCanvas(px: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  return c;
}

function quantizeSpriteSize(requestedPx: number): number {
  const clamped = Math.max(40, Math.min(180, Math.round(requestedPx)));
  if (clamped <= 56) return 52;
  if (clamped <= 76) return 72;
  if (clamped <= 100) return 96;
  if (clamped <= 128) return 120;
  return 152;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  const anyCtx = ctx as unknown as { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void };
  if (typeof anyCtx.roundRect === 'function') {
    anyCtx.roundRect(x, y, w, h, rad);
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

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
  rotation = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = (i & 1) === 0 ? outerR : innerR;
    const a = rotation + (i * Math.PI) / points;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStarOfDavid(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  for (const offset of [-Math.PI / 2, Math.PI / 2]) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = offset + (i * Math.PI * 2) / 3;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function renderMenorahSprite(
  ctx: CanvasRenderingContext2D,
  s: number,
  night: number,
  dark: boolean,
): FlameAnchor[] {
  const flames: FlameAnchor[] = [];
  const cx = s * 0.5;
  const baseY = s * 0.84;
  const stemTopY = s * 0.36;
  const cupY = s * 0.44;
  const u = s / 100;

  // Warm ambient aura
  const aura = ctx.createRadialGradient(cx, s * 0.36, 2, cx, s * 0.44, s * 0.48);
  aura.addColorStop(0, dark ? 'rgba(255, 206, 108, 0.28)' : 'rgba(245, 168, 42, 0.20)');
  aura.addColorStop(0.65, dark ? 'rgba(96, 165, 250, 0.10)' : 'rgba(59, 130, 246, 0.08)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, s * 0.46, s * 0.48, 0, Math.PI * 2);
  ctx.fill();

  const makeBrassGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#9a6816');
    g.addColorStop(0.28, '#f6d878');
    g.addColorStop(0.55, '#fff0b2');
    g.addColorStop(0.8, '#d49a2a');
    g.addColorStop(1, '#7a4f0c');
    return g;
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 4 * u;
  ctx.shadowOffsetY = 2 * u;

  // Stepped pedestal base (two tiers)
  ctx.fillStyle = makeBrassGrad(cx - 22 * u, baseY, cx + 22 * u, baseY);
  ctx.beginPath();
  roundRectPath(ctx, cx - 21 * u, baseY - 4 * u, 42 * u, 5 * u, 2 * u);
  ctx.fill();

  ctx.fillStyle = makeBrassGrad(cx - 14 * u, baseY - 8 * u, cx + 14 * u, baseY - 8 * u);
  ctx.beginPath();
  roundRectPath(ctx, cx - 14 * u, baseY - 8.5 * u, 28 * u, 5 * u, 2 * u);
  ctx.fill();

  // Fluted central stem
  ctx.fillStyle = makeBrassGrad(cx - 3.5 * u, stemTopY, cx + 3.5 * u, baseY - 8 * u);
  ctx.beginPath();
  ctx.moveTo(cx - 4.2 * u, baseY - 8 * u);
  ctx.quadraticCurveTo(cx - 2.6 * u, (baseY + cupY) * 0.5, cx - 2.4 * u, stemTopY);
  ctx.lineTo(cx + 2.4 * u, stemTopY);
  ctx.quadraticCurveTo(cx + 2.6 * u, (baseY + cupY) * 0.5, cx + 4.2 * u, baseY - 8 * u);
  ctx.closePath();
  ctx.fill();

  // Four pairs of arched hammered brass arms
  const activeCount = Math.max(0, Math.min(8, Math.round(night)));
  const branchOffsets = [-34, -25.5, -17, -8.5, 8.5, 17, 25.5, 34];

  ctx.lineCap = 'round';
  for (let i = 0; i < branchOffsets.length; i++) {
    const dx = branchOffsets[i]! * u;
    const joinY = cupY + (22 - Math.abs(i - 3.5) * 2.5) * u;
    ctx.strokeStyle = makeBrassGrad(cx, joinY, cx + dx, cupY);
    ctx.lineWidth = 2.4 * u;
    ctx.beginPath();
    ctx.moveTo(cx, joinY);
    ctx.bezierCurveTo(cx + dx * 0.55, joinY, cx + dx * 0.96, cupY + 12 * u, cx + dx, cupY);
    ctx.stroke();

    // Rim specular hairline
    ctx.strokeStyle = 'rgba(255, 248, 210, 0.55)';
    ctx.lineWidth = 0.75 * u;
    ctx.beginPath();
    ctx.moveTo(cx, joinY - 0.5 * u);
    ctx.bezierCurveTo(cx + dx * 0.55, joinY - 0.5 * u, cx + dx * 0.96, cupY + 11.4 * u, cx + dx, cupY - 0.4 * u);
    ctx.stroke();
  }

  // Stem Star of David medallion
  ctx.fillStyle = makeBrassGrad(cx - 5 * u, s * 0.61, cx + 5 * u, s * 0.61);
  ctx.beginPath();
  ctx.arc(cx, s * 0.61, 4.4 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5f3b06';
  ctx.lineWidth = 0.7 * u;
  drawStarOfDavid(ctx, cx, s * 0.61, 3.1 * u);

  ctx.restore();

  // Helper to draw brass tulip drip cup + tapered striped beeswax candle
  const drawCandleSlot = (bx: number, by: number, isShamash: boolean, lit: boolean, idxOrder: number) => {
    // Saucer + tulip cup
    ctx.fillStyle = makeBrassGrad(bx - 4 * u, by, bx + 4 * u, by);
    ctx.beginPath();
    ctx.ellipse(bx, by + 1 * u, 3.6 * u, 1.3 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    roundRectPath(ctx, bx - 2.3 * u, by - 3.4 * u, 4.6 * u, 4 * u, 1.1 * u);
    ctx.fill();

    // Candle height slightly decreases as nights progress
    const candleH = (isShamash ? 11.5 : 10 - (lit ? idxOrder * 0.25 : 0)) * u;
    const topY = by - 3 * u - candleH;
    const cg = ctx.createLinearGradient(bx - 1.5 * u, topY, bx + 1.5 * u, topY);
    if (isShamash) {
      cg.addColorStop(0, '#93c5fd');
      cg.addColorStop(0.5, '#eff6ff');
      cg.addColorStop(1, '#3b82f6');
    } else {
      cg.addColorStop(0, '#dbeafe');
      cg.addColorStop(0.45, '#ffffff');
      cg.addColorStop(1, '#93c5fd');
    }
    ctx.fillStyle = cg;
    ctx.beginPath();
    roundRectPath(ctx, bx - 1.5 * u, topY, 3 * u, candleH, 0.8 * u);
    ctx.fill();

    // Delicate sapphire band near base of candle
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(bx - 1.5 * u, by - 5.2 * u, 3 * u, 1.4 * u);

    // Charcoal wick
    ctx.strokeStyle = '#262626';
    ctx.lineWidth = 0.85 * u;
    ctx.beginPath();
    ctx.moveTo(bx, topY);
    ctx.lineTo(bx, topY - 2.1 * u);
    ctx.stroke();

    if (lit) {
      flames.push({
        nx: (bx - s * 0.5) / s,
        ny: (topY - 3.4 * u - s * 0.5) / s,
        scale: isShamash ? 1.12 : 0.96,
        tint: '#ffd470',
      });
    }
  };

  // Shamash center elevated
  drawCandleSlot(cx, stemTopY + 1 * u, true, true, 0);

  // Night lighting order right-to-left (indices 7 down to 7 - activeCount + 1)
  for (let i = 0; i < branchOffsets.length; i++) {
    const rightToLeftRank = branchOffsets.length - 1 - i;
    const lit = rightToLeftRank < activeCount;
    drawCandleSlot(cx + branchOffsets[i]! * u, cupY, false, lit, rightToLeftRank);
  }

  return flames;
}

function renderTreeStarSprite(
  ctx: CanvasRenderingContext2D,
  s: number,
  dark: boolean,
): FlameAnchor[] {
  const u = s / 100;
  const cx = s * 0.5;
  const twinkles: FlameAnchor[] = [];

  // Warm ambient backdrop glow
  const glow = ctx.createRadialGradient(cx, s * 0.45, 2, cx, s * 0.45, s * 0.48);
  glow.addColorStop(0, dark ? 'rgba(253, 224, 71, 0.25)' : 'rgba(234, 179, 8, 0.16)');
  glow.addColorStop(0.6, dark ? 'rgba(34, 197, 94, 0.16)' : 'rgba(22, 163, 74, 0.10)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, s * 0.48, s * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Hardwood trunk + stand
  const trunkG = ctx.createLinearGradient(cx - 5 * u, s * 0.78, cx + 5 * u, s * 0.78);
  trunkG.addColorStop(0, '#451a03');
  trunkG.addColorStop(0.45, '#92400e');
  trunkG.addColorStop(1, '#290f02');
  ctx.fillStyle = trunkG;
  ctx.fillRect(cx - 4.5 * u, s * 0.76, 9 * u, 13 * u);

  // Brass pot/stand
  const potG = ctx.createLinearGradient(cx - 10 * u, s * 0.85, cx + 10 * u, s * 0.85);
  potG.addColorStop(0, '#78350f');
  potG.addColorStop(0.4, '#fbbf24');
  potG.addColorStop(1, '#78350f');
  ctx.fillStyle = potG;
  ctx.beginPath();
  roundRectPath(ctx, cx - 9 * u, s * 0.85, 18 * u, 6 * u, 2 * u);
  ctx.fill();

  // Three overlapping dimensional pine bough tiers
  const tiers = [
    { topY: s * 0.44, botY: s * 0.78, halfW: 33 * u },
    { topY: s * 0.30, botY: s * 0.58, halfW: 26 * u },
    { topY: s * 0.19, botY: s * 0.42, halfW: 17 * u },
  ];
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 4 * u;
  ctx.shadowOffsetY = 2 * u;
  for (const tier of tiers) {
    const pg = ctx.createLinearGradient(cx - tier.halfW, tier.topY, cx + tier.halfW, tier.botY);
    pg.addColorStop(0, '#4ade80');
    pg.addColorStop(0.35, '#15803d');
    pg.addColorStop(0.78, '#065f46');
    pg.addColorStop(1, '#022c22');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(cx, tier.topY);
    ctx.quadraticCurveTo(cx + tier.halfW * 0.65, (tier.topY + tier.botY) * 0.58, cx + tier.halfW, tier.botY);
    ctx.quadraticCurveTo(cx, tier.botY + 5 * u, cx - tier.halfW, tier.botY);
    ctx.quadraticCurveTo(cx - tier.halfW * 0.65, (tier.topY + tier.botY) * 0.58, cx, tier.topY);
    ctx.closePath();
    ctx.fill();

    // Frosted snow-dusted bough edge highlights
    ctx.strokeStyle = 'rgba(209, 250, 229, 0.36)';
    ctx.lineWidth = 1.1 * u;
    ctx.beginPath();
    ctx.moveTo(cx - tier.halfW * 0.9, tier.botY);
    ctx.quadraticCurveTo(cx, tier.botY + 4.4 * u, cx + tier.halfW * 0.9, tier.botY);
    ctx.stroke();
  }
  ctx.restore();

  // Draping gold garland ribbon
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
  ctx.lineWidth = 1.4 * u;
  ctx.beginPath();
  ctx.moveTo(cx - 12 * u, s * 0.35);
  ctx.quadraticCurveTo(cx + 2 * u, s * 0.44, cx + 16 * u, s * 0.48);
  ctx.moveTo(cx - 21 * u, s * 0.52);
  ctx.quadraticCurveTo(cx - 1 * u, s * 0.62, cx + 24 * u, s * 0.64);
  ctx.moveTo(cx - 27 * u, s * 0.70);
  ctx.quadraticCurveTo(cx + 3 * u, s * 0.79, cx + 28 * u, s * 0.75);
  ctx.stroke();

  // Blown glass baubles with specular glints
  const baubles = [
    { x: cx - 6 * u, y: s * 0.38, r: 3.1 * u, c0: '#fca5a5', c1: '#b91c1c' },
    { x: cx + 7 * u, y: s * 0.47, r: 3.4 * u, c0: '#fde68a', c1: '#b45309' },
    { x: cx - 14 * u, y: s * 0.56, r: 3.5 * u, c0: '#93c5fd', c1: '#1d4ed8' },
    { x: cx + 1 * u, y: s * 0.61, r: 3.8 * u, c0: '#fca5a5', c1: '#991b1b' },
    { x: cx + 16 * u, y: s * 0.68, r: 3.6 * u, c0: '#fde68a', c1: '#b45309' },
    { x: cx - 19 * u, y: s * 0.73, r: 3.8 * u, c0: '#f87171', c1: '#7f1d1d' },
    { x: cx + 5 * u, y: s * 0.75, r: 3.4 * u, c0: '#a5f3fc', c1: '#0369a1' },
  ];
  for (const b of baubles) {
    const bg = ctx.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.1, b.x, b.y, b.r);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.28, b.c0);
    bg.addColorStop(1, b.c1);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Beveled gold star topper
  const starY = s * 0.16;
  const sg = ctx.createLinearGradient(cx - 8 * u, starY - 8 * u, cx + 8 * u, starY + 8 * u);
  sg.addColorStop(0, '#fef08a');
  sg.addColorStop(0.5, '#f59e0b');
  sg.addColorStop(1, '#b45309');
  ctx.fillStyle = sg;
  drawPolygon(ctx, cx, starY, 5, 8.2 * u, 3.6 * u);
  ctx.fill();
  twinkles.push(
    { nx: 0, ny: (starY - s * 0.5) / s, scale: 1.05, tint: '#fef08a' },
    { nx: -0.1, ny: -0.05, scale: 0.55, tint: '#fde68a' },
    { nx: 0.11, ny: 0.12, scale: 0.55, tint: '#93c5fd' },
  );
  return twinkles;
}

function renderPumpkinSprite(ctx: CanvasRenderingContext2D, s: number, dark: boolean): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.56;
  const u = s / 100;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 28 * u, 30 * u, 6 * u, 0, 0, Math.PI * 2);
  ctx.fill();

  // Twisted woody stem
  const stemG = ctx.createLinearGradient(cx - 5 * u, s * 0.16, cx + 6 * u, s * 0.34);
  stemG.addColorStop(0, '#4d7c0f');
  stemG.addColorStop(0.5, '#3f6212');
  stemG.addColorStop(1, '#365314');
  ctx.fillStyle = stemG;
  ctx.beginPath();
  ctx.moveTo(cx - 4 * u, cy - 23 * u);
  ctx.quadraticCurveTo(cx - 5 * u, cy - 35 * u, cx + 5 * u, cy - 37 * u);
  ctx.lineTo(cx + 8 * u, cy - 34 * u);
  ctx.quadraticCurveTo(cx + 1 * u, cy - 30 * u, cx + 4.5 * u, cy - 23 * u);
  ctx.closePath();
  ctx.fill();

  // Five overlapping squash ribs for authentic depth
  const ribs = [
    { ox: -18, rx: 14, ry: 23, c0: '#ea580c', c1: '#7c2d12' },
    { ox: 18, rx: 14, ry: 23, c0: '#ea580c', c1: '#7c2d12' },
    { ox: -9, rx: 14.5, ry: 25, c0: '#fb923c', c1: '#9a3412' },
    { ox: 9, rx: 14.5, ry: 25, c0: '#fb923c', c1: '#9a3412' },
    { ox: 0, rx: 13.5, ry: 26, c0: '#fed7aa', c1: '#c2410c' },
  ];
  for (const r of ribs) {
    const rg = ctx.createRadialGradient(
      cx + r.ox * u - r.rx * 0.25 * u,
      cy - r.ry * 0.35 * u,
      2 * u,
      cx + r.ox * u,
      cy,
      r.ry * 1.15 * u,
    );
    rg.addColorStop(0, r.c0);
    rg.addColorStop(0.6, '#ea580c');
    rg.addColorStop(1, r.c1);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(cx + r.ox * u, cy, r.rx * u, r.ry * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.5)';
    ctx.lineWidth = 0.8 * u;
    ctx.stroke();
  }

  // Carved glowing eyes + nose + jagged smile with beveled rind edge
  const ember = ctx.createRadialGradient(cx, cy + 2 * u, 1, cx, cy + 2 * u, 20 * u);
  ember.addColorStop(0, '#fef08a');
  ember.addColorStop(0.5, '#f59e0b');
  ember.addColorStop(1, dark ? '#b45309' : '#d97706');
  ctx.fillStyle = ember;
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = 1.2 * u;

  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + dir * 6 * u, cy - 7 * u);
    ctx.lineTo(cx + dir * 15 * u, cy - 11 * u);
    ctx.lineTo(cx + dir * 13 * u, cy - 2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Triangle nose
  ctx.beginPath();
  ctx.moveTo(cx, cy - 2 * u);
  ctx.lineTo(cx - 3.2 * u, cy + 3 * u);
  ctx.lineTo(cx + 3.2 * u, cy + 3 * u);
  ctx.closePath();
  ctx.fill();

  // Grinning carved mouth
  ctx.beginPath();
  ctx.moveTo(cx - 17 * u, cy + 7 * u);
  ctx.quadraticCurveTo(cx, cy + 12 * u, cx + 17 * u, cy + 7 * u);
  ctx.quadraticCurveTo(cx + 12 * u, cy + 19 * u, cx, cy + 18 * u);
  ctx.quadraticCurveTo(cx - 12 * u, cy + 19 * u, cx - 17 * u, cy + 7 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  return [{ nx: 0, ny: 0.08, scale: 0.9, tint: '#fbbf24' }];
}

function renderKinaraSprite(ctx: CanvasRenderingContext2D, s: number, dark: boolean): FlameAnchor[] {
  const cx = s * 0.5;
  const u = s / 100;
  const flames: FlameAnchor[] = [];

  const glow = ctx.createRadialGradient(cx, s * 0.36, 2, cx, s * 0.42, s * 0.45);
  glow.addColorStop(0, dark ? 'rgba(245, 158, 11, 0.25)' : 'rgba(217, 119, 6, 0.16)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, s * 0.42, s * 0.45, 0, Math.PI * 2);
  ctx.fill();

  // Carved walnut arch beam + base
  const woodG = ctx.createLinearGradient(cx - 38 * u, s * 0.55, cx + 38 * u, s * 0.85);
  woodG.addColorStop(0, '#451a03');
  woodG.addColorStop(0.5, '#78350f');
  woodG.addColorStop(1, '#290f02');
  ctx.fillStyle = woodG;
  ctx.beginPath();
  roundRectPath(ctx, cx - 38 * u, s * 0.58, 76 * u, 6.5 * u, 3 * u);
  ctx.fill();
  ctx.fillRect(cx - 4.5 * u, s * 0.64, 9 * u, 16 * u);
  ctx.beginPath();
  roundRectPath(ctx, cx - 22 * u, s * 0.78, 44 * u, 6 * u, 2.5 * u);
  ctx.fill();

  // 7 Mishumaa Saba candles (3 red left, 1 black center, 3 green right)
  const xs = [-30, -20, -10, 0, 10, 20, 30];
  for (let i = 0; i < xs.length; i++) {
    const bx = cx + xs[i]! * u;
    const isCenter = i === 3;
    const by = s * 0.58;
    const candleH = (isCenter ? 22 : 18) * u;
    const topY = by - candleH - 3 * u;

    // Brass holder cup
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(bx - 2.6 * u, by - 3.5 * u, 5.2 * u, 3.5 * u);

    const cg = ctx.createLinearGradient(bx - 2 * u, topY, bx + 2 * u, topY);
    if (i < 3) {
      cg.addColorStop(0, '#991b1b');
      cg.addColorStop(0.5, '#ef4444');
      cg.addColorStop(1, '#7f1d1d');
    } else if (isCenter) {
      cg.addColorStop(0, '#111827');
      cg.addColorStop(0.45, '#4b5563');
      cg.addColorStop(1, '#030712');
    } else {
      cg.addColorStop(0, '#065f46');
      cg.addColorStop(0.5, '#22c55e');
      cg.addColorStop(1, '#064e3b');
    }
    ctx.fillStyle = cg;
    ctx.beginPath();
    roundRectPath(ctx, bx - 1.9 * u, topY, 3.8 * u, candleH, 1 * u);
    ctx.fill();

    flames.push({
      nx: (bx - cx) / s,
      ny: (topY - 3 * u - s * 0.5) / s,
      scale: isCenter ? 1.12 : 0.96,
      tint: '#fcd34d',
    });
  }
  return flames;
}

function renderDiyaSprite(ctx: CanvasRenderingContext2D, s: number, dark: boolean): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.64;
  const u = s / 100;

  const halo = ctx.createRadialGradient(cx, cy - 16 * u, 2, cx, cy - 14 * u, s * 0.44);
  halo.addColorStop(0, dark ? 'rgba(253, 224, 71, 0.34)' : 'rgba(245, 158, 11, 0.24)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy - 14 * u, s * 0.44, 0, Math.PI * 2);
  ctx.fill();

  // Hand-thrown terracotta bowl
  const clayG = ctx.createLinearGradient(cx - 32 * u, cy, cx + 32 * u, cy + 16 * u);
  clayG.addColorStop(0, '#7c2d12');
  clayG.addColorStop(0.4, '#ea580c');
  clayG.addColorStop(0.85, '#9a3412');
  clayG.addColorStop(1, '#431407');
  ctx.fillStyle = clayG;
  ctx.beginPath();
  ctx.moveTo(cx - 30 * u, cy);
  ctx.quadraticCurveTo(cx - 18 * u, cy + 20 * u, cx, cy + 18 * u);
  ctx.quadraticCurveTo(cx + 22 * u, cy + 20 * u, cx + 34 * u, cy - 2 * u);
  ctx.quadraticCurveTo(cx + 12 * u, cy + 8 * u, cx - 30 * u, cy);
  ctx.closePath();
  ctx.fill();

  // Gold filigree rim + ghee pool
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6 * u;
  ctx.beginPath();
  ctx.ellipse(cx + 1 * u, cy, 31 * u, 7.5 * u, 0, 0, Math.PI * 2);
  ctx.stroke();

  const gheeG = ctx.createRadialGradient(cx + 6 * u, cy, 1, cx, cy, 24 * u);
  gheeG.addColorStop(0, '#fef08a');
  gheeG.addColorStop(0.65, '#f59e0b');
  gheeG.addColorStop(1, '#b45309');
  ctx.fillStyle = gheeG;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 27 * u, 5.5 * u, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cotton wick leaning toward spout
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = 2.2 * u;
  ctx.beginPath();
  ctx.moveTo(cx + 8 * u, cy);
  ctx.quadraticCurveTo(cx + 22 * u, cy - 2 * u, cx + 26 * u, cy - 7 * u);
  ctx.stroke();

  return [{ nx: 0.26, ny: (cy - 11 * u - s * 0.5) / s, scale: 1.35, tint: '#fde047' }];
}

function renderLanternSprite(ctx: CanvasRenderingContext2D, s: number, dark: boolean): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.5;
  const u = s / 100;

  // Warm ambient spill
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, s * 0.48);
  glow.addColorStop(0, dark ? 'rgba(251, 146, 60, 0.35)' : 'rgba(239, 68, 68, 0.20)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Silk lantern body with inner molten glow
  const silkG = ctx.createRadialGradient(cx, cy, 2 * u, cx, cy, 30 * u);
  silkG.addColorStop(0, '#fef08a');
  silkG.addColorStop(0.32, '#f97316');
  silkG.addColorStop(0.74, '#dc2626');
  silkG.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = silkG;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 27 * u, 25 * u, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bamboo ribs
  ctx.strokeStyle = 'rgba(69, 10, 10, 0.45)';
  ctx.lineWidth = 1.1 * u;
  for (const rx of [9 * u, 19 * u]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, 24.5 * u, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const ry of [-12 * u, 0, 12 * u]) {
    ctx.beginPath();
    const w = Math.sqrt(Math.max(0, 1 - (ry / (25 * u)) ** 2)) * 27 * u;
    ctx.moveTo(cx - w, cy + ry);
    ctx.quadraticCurveTo(cx, cy + ry + 3 * u, cx + w, cy + ry);
    ctx.stroke();
  }

  // Brass top + bottom caps and gold tassel
  const capG = ctx.createLinearGradient(cx - 12 * u, cy, cx + 12 * u, cy);
  capG.addColorStop(0, '#78350f');
  capG.addColorStop(0.5, '#fbbf24');
  capG.addColorStop(1, '#78350f');
  ctx.fillStyle = capG;
  ctx.fillRect(cx - 11 * u, cy - 27 * u, 22 * u, 4 * u);
  ctx.fillRect(cx - 11 * u, cy + 23 * u, 22 * u, 4 * u);

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6 * u;
  for (const dx of [-3, 0, 3]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * u, cy + 27 * u);
    ctx.lineTo(cx + dx * 1.4 * u, cy + 40 * u);
    ctx.stroke();
  }

  return [{ nx: 0, ny: -0.02, scale: 1.0, tint: '#fef08a' }];
}

function renderBotanicalLeafSprite(
  ctx: CanvasRenderingContext2D,
  s: number,
  kind: 'autumn_leaf' | 'maple_leaf' | 'earth_leaf' | 'clover' | 'marigold_petal',
): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.5;
  const u = s / 100;

  if (kind === 'clover') {
    const leafG = ctx.createRadialGradient(cx, cy - 4 * u, 2 * u, cx, cy, 34 * u);
    leafG.addColorStop(0, '#86efac');
    leafG.addColorStop(0.45, '#16a34a');
    leafG.addColorStop(1, '#064e3b');
    ctx.fillStyle = leafG;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const lx = cx + Math.cos(a) * 14 * u;
      const ly = cy + Math.sin(a) * 14 * u;
      ctx.beginPath();
      ctx.arc(lx - Math.sin(a) * 6 * u, ly + Math.cos(a) * 6 * u, 11 * u, 0, Math.PI * 2);
      ctx.arc(lx + Math.sin(a) * 6 * u, ly - Math.cos(a) * 6 * u, 11 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 252, 231, 0.45)';
      ctx.lineWidth = 1 * u;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(lx * 1.1 - cx * 0.1, ly * 1.1 - cy * 0.1);
      ctx.stroke();
    }
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 2.6 * u;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx + 2 * u, cy + 16 * u, cx - 4 * u, cy + 32 * u);
    ctx.stroke();
    return [];
  }

  // Maple / Autumn / Earth / Marigold serrated botanical silhouette
  const isEarth = kind === 'earth_leaf';
  const isMarigold = kind === 'marigold_petal';
  const grad = ctx.createRadialGradient(cx, cy - 5 * u, 3 * u, cx, cy, 38 * u);
  if (isEarth) {
    grad.addColorStop(0, '#bef264');
    grad.addColorStop(0.55, '#16a34a');
    grad.addColorStop(1, '#14532d');
  } else if (isMarigold) {
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.5, '#f59e0b');
    grad.addColorStop(1, '#b45309');
  } else {
    grad.addColorStop(0, '#fde047');
    grad.addColorStop(0.38, '#ea580c');
    grad.addColorStop(0.8, '#b91c1c');
    grad.addColorStop(1, '#7c2d12');
  }

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 3 * u;
  ctx.fillStyle = grad;

  if (kind === 'maple_leaf' || kind === 'autumn_leaf') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 32 * u);
    ctx.lineTo(cx + 8 * u, cy - 17 * u);
    ctx.lineTo(cx + 26 * u, cy - 21 * u);
    ctx.lineTo(cx + 16 * u, cy - 5 * u);
    ctx.lineTo(cx + 30 * u, cy + 5 * u);
    ctx.lineTo(cx + 12 * u, cy + 12 * u);
    ctx.lineTo(cx + 4 * u, cy + 20 * u);
    ctx.lineTo(cx, cy + 20 * u);
    ctx.lineTo(cx - 4 * u, cy + 20 * u);
    ctx.lineTo(cx - 12 * u, cy + 12 * u);
    ctx.lineTo(cx - 30 * u, cy + 5 * u);
    ctx.lineTo(cx - 16 * u, cy - 5 * u);
    ctx.lineTo(cx - 26 * u, cy - 21 * u);
    ctx.lineTo(cx - 8 * u, cy - 17 * u);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30 * u);
    ctx.bezierCurveTo(cx + 24 * u, cy - 16 * u, cx + 22 * u, cy + 14 * u, cx, cy + 24 * u);
    ctx.bezierCurveTo(cx - 22 * u, cy + 14 * u, cx - 24 * u, cy - 16 * u, cx, cy - 30 * u);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Midrib & lateral veins + petiole stem
  ctx.strokeStyle = 'rgba(255, 248, 220, 0.5)';
  ctx.lineWidth = 1.1 * u;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 26 * u);
  ctx.lineTo(cx, cy + 34 * u);
  for (const vy of [-10, 0, 10]) {
    ctx.moveTo(cx, cy + vy * u);
    ctx.lineTo(cx - 14 * u, cy + (vy - 8) * u);
    ctx.moveTo(cx, cy + vy * u);
    ctx.lineTo(cx + 14 * u, cy + (vy - 8) * u);
  }
  ctx.stroke();

  return [];
}

function renderBlossomOrLotusSprite(
  ctx: CanvasRenderingContext2D,
  s: number,
  kind: 'lotus_blossom' | 'spring_blossom' | 'holi_powder',
): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.52;
  const u = s / 100;

  if (kind === 'holi_powder') {
    const puffs = [
      { ox: -12, oy: -8, r: 22, c: 'rgba(236, 72, 153, 0.72)' },
      { ox: 14, oy: -6, r: 20, c: 'rgba(14, 165, 233, 0.70)' },
      { ox: 2, oy: 12, r: 21, c: 'rgba(250, 204, 21, 0.74)' },
      { ox: -10, oy: 10, r: 16, c: 'rgba(168, 85, 247, 0.65)' },
    ];
    for (const p of puffs) {
      const g = ctx.createRadialGradient(cx + p.ox * u, cy + p.oy * u, 1, cx + p.ox * u, cy + p.oy * u, p.r * u);
      g.addColorStop(0, p.c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx + p.ox * u, cy + p.oy * u, p.r * u, 0, Math.PI * 2);
      ctx.fill();
    }
    return [];
  }

  const petals = kind === 'lotus_blossom' ? 8 : 5;
  for (let i = 0; i < petals; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / petals;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const pg = ctx.createLinearGradient(0, -30 * u, 0, 0);
    pg.addColorStop(0, '#fdf2f8');
    pg.addColorStop(0.45, '#f9a8d4');
    pg.addColorStop(1, '#db2777');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-11 * u, -10 * u, -10 * u, -26 * u, 0, -30 * u);
    ctx.bezierCurveTo(10 * u, -26 * u, 11 * u, -10 * u, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const coreG = ctx.createRadialGradient(cx, cy, 1, cx, cy, 8 * u);
  coreG.addColorStop(0, '#fef08a');
  coreG.addColorStop(1, '#d97706');
  ctx.fillStyle = coreG;
  ctx.beginPath();
  ctx.arc(cx, cy, 7.5 * u, 0, Math.PI * 2);
  ctx.fill();
  return [];
}

function renderCelestialOrStarSprite(
  ctx: CanvasRenderingContext2D,
  s: number,
  kind:
    | 'crescent_star'
    | 'sun_equinox'
    | 'solstice_rays'
    | 'patriotic_star'
    | 'crown_star'
    | 'firework_burst'
    | 'tricolor_spark'
    | 'bonfire_ember'
    | 'heart'
    | 'olive_dove'
    | 'poppy_wreath'
    | 'candle_flame',
  dark: boolean,
): FlameAnchor[] {
  const cx = s * 0.5;
  const cy = s * 0.5;
  const u = s / 100;

  if (kind === 'candle_flame') {
    const cg = ctx.createLinearGradient(cx - 7 * u, cy, cx + 7 * u, cy + 28 * u);
    cg.addColorStop(0, '#fef3c7');
    cg.addColorStop(0.5, '#fde68a');
    cg.addColorStop(1, '#b45309');
    ctx.fillStyle = cg;
    ctx.beginPath();
    roundRectPath(ctx, cx - 6 * u, cy - 2 * u, 12 * u, 30 * u, 2.5 * u);
    ctx.fill();
    return [{ nx: 0, ny: -0.09, scale: 1.4, tint: '#fde047' }];
  }

  if (kind === 'heart') {
    const hg = ctx.createRadialGradient(cx - 8 * u, cy - 12 * u, 2 * u, cx, cy, 34 * u);
    hg.addColorStop(0, '#fecdd3');
    hg.addColorStop(0.28, '#f43f5e');
    hg.addColorStop(0.85, '#9f1239');
    hg.addColorStop(1, '#4c0519');
    ctx.save();
    ctx.shadowColor = 'rgba(244, 63, 94, 0.38)';
    ctx.shadowBlur = 5 * u;
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 26 * u);
    ctx.bezierCurveTo(cx - 34 * u, cy + 6 * u, cx - 32 * u, cy - 24 * u, cx, cy - 8 * u);
    ctx.bezierCurveTo(cx + 32 * u, cy - 24 * u, cx + 34 * u, cy + 6 * u, cx, cy + 26 * u);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return [];
  }

  if (kind === 'crescent_star') {
    const mg = ctx.createLinearGradient(cx - 26 * u, cy - 26 * u, cx + 12 * u, cy + 26 * u);
    mg.addColorStop(0, '#fef08a');
    mg.addColorStop(0.55, '#eab308');
    mg.addColorStop(1, '#a16207');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(cx - 3 * u, cy, 24 * u, 0.45, Math.PI * 2 - 0.45);
    ctx.arc(cx + 8 * u, cy - 2 * u, 19 * u, Math.PI * 2 - 0.55, 0.55, true);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef9c3';
    drawPolygon(ctx, cx + 18 * u, cy - 12 * u, 5, 9 * u, 3.8 * u);
    ctx.fill();
    return [{ nx: 0.18, ny: -0.12, scale: 0.85, tint: '#fef08a' }];
  }

  if (kind === 'sun_equinox' || kind === 'solstice_rays') {
    const g = ctx.createRadialGradient(cx, cy, 4 * u, cx, cy, 44 * u);
    g.addColorStop(0, '#fffbeb');
    g.addColorStop(0.32, '#fcd34d');
    g.addColorStop(0.68, 'rgba(245, 158, 11, 0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 44 * u, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    drawPolygon(ctx, cx, cy, 12, 30 * u, 18 * u);
    ctx.fill();
    const core = ctx.createRadialGradient(cx - 4 * u, cy - 4 * u, 1, cx, cy, 15 * u);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.5, '#fde047');
    core.addColorStop(1, '#d97706');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, 15 * u, 0, Math.PI * 2);
    ctx.fill();
    return [];
  }

  if (kind === 'poppy_wreath' || kind === 'olive_dove') {
    if (kind === 'poppy_wreath') {
      const petals = 4;
      for (let i = 0; i < petals; i++) {
        const a = (i * Math.PI) / 2;
        const px = cx + Math.cos(a) * 12 * u;
        const py = cy + Math.sin(a) * 12 * u;
        const pg = ctx.createRadialGradient(px, py, 2 * u, px, py, 16 * u);
        pg.addColorStop(0, '#ef4444');
        pg.addColorStop(1, '#991b1b');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, 15 * u, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(cx, cy, 8 * u, 0, Math.PI * 2);
      ctx.fill();
      return [];
    }
    // Olive dove
    const dg = ctx.createLinearGradient(cx - 24 * u, cy - 18 * u, cx + 22 * u, cy + 16 * u);
    dg.addColorStop(0, '#ffffff');
    dg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.ellipse(cx + 2 * u, cy + 4 * u, 18 * u, 10 * u, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 2 * u, cy);
    ctx.quadraticCurveTo(cx - 20 * u, cy - 26 * u, cx - 26 * u, cy - 14 * u);
    ctx.quadraticCurveTo(cx - 12 * u, cy - 4 * u, cx - 2 * u, cy + 4 * u);
    ctx.fill();
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 1.6 * u;
    ctx.beginPath();
    ctx.moveTo(cx + 16 * u, cy - 3 * u);
    ctx.lineTo(cx + 28 * u, cy - 9 * u);
    ctx.stroke();
    return [];
  }

  // Firework / Tricolor / Bonfire / Patriotic Star / Crown Star
  if (kind === 'firework_burst' || kind === 'tricolor_spark' || kind === 'bonfire_ember') {
    const primary = kind === 'bonfire_ember' ? '#fb923c' : kind === 'tricolor_spark' ? '#60a5fa' : '#fde047';
    const secondary = kind === 'bonfire_ember' ? '#ef4444' : kind === 'tricolor_spark' ? '#f87171' : '#38bdf8';
    const aura = ctx.createRadialGradient(cx, cy, 1, cx, cy, 42 * u);
    aura.addColorStop(0, '#ffffff');
    aura.addColorStop(0.28, primary);
    aura.addColorStop(0.65, dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 42 * u, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      const g = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * 34 * u, cy + Math.sin(a) * 34 * u);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, (i & 1) === 0 ? primary : secondary);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.1 * u;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 4 * u, cy + Math.sin(a) * 4 * u);
      ctx.lineTo(cx + Math.cos(a) * 34 * u, cy + Math.sin(a) * 34 * u);
      ctx.stroke();
      ctx.fillStyle = (i & 1) === 0 ? primary : secondary;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 35 * u, cy + Math.sin(a) * 35 * u, 2 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    return [{ nx: 0, ny: 0, scale: 0.9, tint: primary }];
  }

  // Patriotic / Crown faceted metallic star
  const sg = ctx.createLinearGradient(cx - 24 * u, cy - 24 * u, cx + 24 * u, cy + 24 * u);
  if (kind === 'crown_star') {
    sg.addColorStop(0, '#fef08a');
    sg.addColorStop(0.5, '#f59e0b');
    sg.addColorStop(1, '#b45309');
  } else {
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.5, '#60a5fa');
    sg.addColorStop(1, '#ef4444');
  }
  ctx.fillStyle = sg;
  drawPolygon(ctx, cx, cy, 5, 29 * u, 12.5 * u);
  ctx.fill();
  return [{ nx: 0, ny: 0, scale: 0.75, tint: '#fef9c3' }];
}

export function getHolidayMotifSprite(
  motif: HolidayMotifKind,
  night: number | undefined,
  sizePx: number,
  dark: boolean,
): CachedHolidaySprite | null {
  const qSize = quantizeSpriteSize(sizePx);
  const resolvedNight = motif === 'menorah' ? Math.max(1, Math.min(8, Math.round(night ?? 4))) : 0;
  const key = `${motif}:${resolvedNight}:${qSize}:${dark ? 'd' : 'l'}`;
  const hit = SPRITE_CACHE.get(key);
  if (hit) {
    // Refresh insertion order for simple LRU
    SPRITE_CACHE.delete(key);
    SPRITE_CACHE.set(key, hit);
    return hit;
  }

  const canvas = makeOffscreenCanvas(qSize);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let flames: FlameAnchor[];
  switch (motif) {
    case 'menorah':
      flames = renderMenorahSprite(ctx, qSize, resolvedNight, dark);
      break;
    case 'tree_star':
      flames = renderTreeStarSprite(ctx, qSize, dark);
      break;
    case 'pumpkin':
      flames = renderPumpkinSprite(ctx, qSize, dark);
      break;
    case 'kinara':
      flames = renderKinaraSprite(ctx, qSize, dark);
      break;
    case 'diya_lamp':
      flames = renderDiyaSprite(ctx, qSize, dark);
      break;
    case 'lantern':
      flames = renderLanternSprite(ctx, qSize, dark);
      break;
    case 'autumn_leaf':
    case 'maple_leaf':
    case 'earth_leaf':
    case 'clover':
    case 'marigold_petal':
      flames = renderBotanicalLeafSprite(ctx, qSize, motif);
      break;
    case 'lotus_blossom':
    case 'spring_blossom':
    case 'holi_powder':
      flames = renderBlossomOrLotusSprite(ctx, qSize, motif);
      break;
    default:
      flames = renderCelestialOrStarSprite(ctx, qSize, motif, dark);
      break;
  }

  const entry: CachedHolidaySprite = { canvas, size: qSize, flames };
  if (SPRITE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = SPRITE_CACHE.keys().next().value;
    if (oldest) SPRITE_CACHE.delete(oldest);
  }
  SPRITE_CACHE.set(key, entry);
  return entry;
}

function drawLiveFlame(
  ctx: CanvasRenderingContext2D,
  fx: number,
  fy: number,
  radius: number,
  timeSec: number,
  seed: number,
  tint = '#fde047',
): void {
  const sway = Math.sin(timeSec * 6.4 + seed) * radius * 0.28;
  const stretch = 1 + Math.sin(timeSec * 9.1 + seed * 1.7) * 0.14;

  // Outer warm glow
  ctx.fillStyle = tint;
  ctx.globalAlpha *= 0.42;
  ctx.beginPath();
  ctx.arc(fx + sway * 0.3, fy - radius * 0.45, radius * 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Amber flame teardrop
  ctx.globalAlpha = Math.min(1, ctx.globalAlpha * 2.1);
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.moveTo(fx, fy + radius * 0.35);
  ctx.quadraticCurveTo(fx - radius * 0.72, fy - radius * 0.35, fx + sway, fy - radius * 1.65 * stretch);
  ctx.quadraticCurveTo(fx + radius * 0.72, fy - radius * 0.35, fx, fy + radius * 0.35);
  ctx.fill();

  // Blue-white hot inner core
  ctx.fillStyle = '#fffbeb';
  ctx.beginPath();
  ctx.ellipse(fx + sway * 0.35, fy - radius * 0.35, radius * 0.32, radius * 0.65 * stretch, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawPhotorealisticHolidayMotif(
  ctx: CanvasRenderingContext2D,
  opts: DrawHolidayMotifOptions,
): void {
  const {
    eventId,
    variantIndex = 0,
    motif,
    x,
    y,
    size,
    alpha,
    timeSec,
    seed,
    night,
    dark,
    rotation = 0,
    spritePx = 96,
    highDetail = true,
  } = opts;
  if (alpha <= 0.01 || size <= 1) return;

  const photoImg = eventId ? resolvePhotoSpriteImage(eventId, variantIndex) : null;
  if (photoImg) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (rotation !== 0) {
      ctx.rotate(rotation);
    }
    const drawDim = size * 2.55;
    if (highDetail) {
      ctx.shadowColor = dark ? 'rgba(2, 6, 23, 0.55)' : 'rgba(15, 23, 42, 0.24)';
      ctx.shadowBlur = Math.max(4, drawDim * 0.14);
      ctx.shadowOffsetY = Math.max(1.5, drawDim * 0.04);
    }
    ctx.drawImage(photoImg, -drawDim * 0.5, -drawDim * 0.5, drawDim, drawDim);
    ctx.restore();
    return;
  }

  const sprite = getHolidayMotifSprite(motif, night, spritePx, dark);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  if (rotation !== 0) {
    ctx.rotate(rotation);
  }

  const drawDim = size * 2.25;
  if (sprite) {
    ctx.drawImage(sprite.canvas, -drawDim * 0.5, -drawDim * 0.5, drawDim, drawDim);
    if (highDetail && sprite.flames.length > 0) {
      const baseFlameR = Math.max(1.8, drawDim * 0.036);
      for (let i = 0; i < sprite.flames.length; i++) {
        const f = sprite.flames[i];
        if (!f) continue;
        ctx.save();
        drawLiveFlame(
          ctx,
          f.nx * drawDim,
          f.ny * drawDim,
          baseFlameR * f.scale,
          timeSec,
          seed + i * 1.93,
          f.tint,
        );
        ctx.restore();
      }
    }
  } else {
    // Fallback minimal badge circle in non-DOM test contexts
    ctx.fillStyle = opts.accent || '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
