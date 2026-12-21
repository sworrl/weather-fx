import {
  computeCoulombSlipAccelMs2,
  computeEvaporationRate,
  computeMaterialFriction,
  estimateLiquidWaterContent,
  evaluateMohrCoulombSlough,
  fahrenheitToCelsius,
  freshSnowDensityKgM3,
  makkonenFreezingFraction,
  shouldIcicleSnap,
  shouldPendantDropDetach,
  stepSnowpackEnergy,
  type SloughMode,
} from './atmosphericPhysics';
import { resolveMotionPhysics, type MotionPhysicsState } from './deviceMotion';
import { drawBotanicalLeaf, pickLeafSpecies, type LeafSpecies } from './leafRenderer';
import {
  applyElementFrostVariation,
  clearElementFrostVariation,
  getFrostAssetsVersion,
  type PowerLevel,
} from './frostGenerator';
import type { Season } from './seasonalTheme';
import { createSeededRng, generateTurbulenceSeries1D, hashSeed } from './spectralNoise';
import type { AerosolRegime, WeatherCondition } from './weatherCatalog';
import {
  extractWordartContour,
  isWordartCandidate,
  type WordartContourProfile,
} from './wordartContour';

/**
 * DOM-aware physical accumulation, collision, pendant drips, freezing-rain icicles,
 * windblown leaf/petal settling, and pointer aerodynamic wake / snowplow physics.
 *
 * State is stored in a WeakMap keyed by live DOM Elements so scrolling keeps
 * accumulated snowbanks, droplets, icicles, and leaves attached cleanly to each
 * card, button, badge, pill, sensor tile, header, or circular emblem.
 */

export type ColliderKind = 'circle' | 'pill' | 'rect' | 'header' | 'wordart' | 'triangle';

export interface TriangleColliderShape {
  topLeftFrac: number;
  topRightFrac: number;
  topYFrac: number;
  tipXFrac: number;
  tipYFrac: number;
}

export interface ColliderOccluder {
  left: number;
  right: number;
  top: number;
  bottom: number;
  triangle?: TriangleColliderShape | undefined;
  rotRad?: number | undefined;
  pivotX?: number | undefined;
  pivotY?: number | undefined;
}

export interface SurfaceColliderOptions {
  /** Override comma-separated CSS selector list discovered during scans. */
  selector?: string | undefined;
  /** Custom classifier overriding attribute/class inspection per matched element. */
  classify?: ((el: Element) => ColliderKind) | undefined;
  /** Extra outset in px around circular emblems beyond detected CSS ring/border. Default: 0. */
  circleRingOutset?: number | undefined;
  /** Exclude ancestors matching this selector (e.g. dialogs). Default: '[role="dialog"]'. */
  excludeAncestor?: string | undefined;
  /** Automatically discover visual UI surfaces, buttons, headers, and circular elements without manual data-wfx tags. Default: true unless selector is overridden. */
  autoDiscover?: boolean | undefined;
  /** Maximum number of active colliders tracked per frame. Default: 48. */
  maxColliders?: number | undefined;
}

export interface ActiveCollider {
  el: Element;
  kind: ColliderKind;
  fixed: boolean;
  borderRadius: number;
  borderBottomRadius: number;
  ringOutset: number;
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
  radius: number;
  cx: number;
  cy: number;
  /** Unobstructed vertical clearance in px above the collider's top edge. */
  topClearance?: number | undefined;
  /** Stacking priority for foreground occlusion (e.g. pointer needle over spinning wheel). */
  zOrder?: number | undefined;
  /** Inverted-triangle geometry when `kind === 'triangle'`. */
  triangle?: TriangleColliderShape | undefined;
  /** Signed CSS rotation in radians (e.g. wheel pointer deflection). */
  rotRad?: number | undefined;
  /** Overlapping foreground colliders that carve out underlying snow accumulation bands. */
  occluders?: ColliderOccluder[] | undefined;
  /** Per-bin glyph contour profile when `kind === 'wordart'`. */
  wordart?: WordartContourProfile | undefined;
  state: ColliderState;
}

export interface PendantDrop {
  relX: number;
  radius: number;
  maxRadius: number;
  shimmerPhase: number;
}

export interface IcicleCone {
  relX: number;
  length: number;
  targetLength: number;
  baseWidth: number;
  glintPhase: number;
  lean: number;
}

export interface FallingIceShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotSpeed: number;
  len: number;
  width: number;
  alpha: number;
}

export interface SettledLeaf {
  relX: number;
  rot: number;
  colorIdx: number;
  species?: LeafSpecies | undefined;
  size: number;
  flutterPhase: number;
  isPetal: boolean;
}

export interface SnowSloughChunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  rot: number;
  rotSpeed: number;
  densityKgM3: number;
  lwc: number;
  alpha: number;
  mode: SloughMode;
  sourceEl: Element;
}

export interface BasinDepositEvent {
  kind: 'snow' | 'rain' | 'hail' | 'slough' | 'shard' | 'leaf';
  xNorm: number;
  mass: number;
  velocityY: number;
  radius?: number | undefined;
  colorIdx?: number | undefined;
  isPetal?: boolean | undefined;
}

export interface RimeNeedle {
  relY: number;
  length: number;
  targetLength: number;
  width: number;
  side: -1 | 1;
}

export interface SurfaceStepEnv {
  tempF?: number | undefined;
  humidity?: number | undefined;
  intensity?: number | undefined;
  isDay?: boolean | undefined;
  windDirectionDeg?: number | undefined;
  cloudCoverPct?: number | undefined;
  shortwaveWm2?: number | undefined;
  pressureHpa?: number | undefined;
  vpdHpa?: number | undefined;
  precipMmH?: number | undefined;
  aerosolRegime?: AerosolRegime | undefined;
  onBasinDeposit?: ((evt: BasinDepositEvent) => void) | undefined;
}

export interface ColliderState {
  binWidth: number;
  snowBins: Float32Array;
  drips: PendantDrop[];
  icicles: IcicleCone[];
  leaves: SettledLeaf[];
  lastWidth: number;
  seed?: number | undefined;
  thermalBias?: number | undefined;
  roughness?: number | undefined;
  driftProfile?: Float32Array | undefined;
  frostKey?: string | undefined;
  sinterAgeSec?: number | undefined;
  snowDensityKgM3?: number | undefined;
  lwc?: number | undefined;
  crustStrength?: number | undefined;
  albedo?: number | undefined;
  wetness?: number | undefined;
  pollenDust?: number | undefined;
  rimeNeedles?: RimeNeedle[] | undefined;
  sloughCooldown?: number | undefined;
  /** Lateral surface snow slip velocity (px/s) driven by weather tribology + IMU gravity. */
  snowSlideVel?: number | undefined;
  /** Accumulated sub-threshold snow mass spilled over a downhill edge for deterministic chunk emission. */
  edgeSpillAccum?: number | undefined;
  /** Previous scroll-compensated frame bounds for button/animation kinematic shedding. */
  kinPrevLeft?: number | undefined;
  kinPrevTop?: number | undefined;
  kinPrevWidth?: number | undefined;
  kinPrevHeight?: number | undefined;
  kinPrevAt?: number | undefined;
  kinVx?: number | undefined;
  kinVy?: number | undefined;
  animImpulseCooldown?: number | undefined;
  idlePulseCooldown?: number | undefined;
  hotTrackUntil?: number | undefined;
  angularVelRad?: number | undefined;
  prevCssAngleRad?: number | undefined;
  rotSampleAt?: number | undefined;
  cssRotSampleAt?: number | undefined;
  canvasRingSig?: Float32Array | undefined;
  spinFlingCooldown?: number | undefined;
  spinAdvectCarry?: number | undefined;
  residualFlingMass?: number | undefined;
}

export interface FallingDropFragment {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

export interface DislodgedPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
  iceBlue: boolean;
}

export interface EjectedLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  rot: number;
  rotSpeed: number;
  colorIdx: number;
  species?: LeafSpecies | undefined;
  isPetal: boolean;
}

export interface PointerWakeState {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  lastMoveAt: number;
  bursts: { x: number; y: number; age: number; maxAge: number; strength: number }[];
}

export const BIN_WIDTH = 4;

export const DEFAULT_COLLIDER_SELECTOR = [
  '[data-wfx-circle]',
  '.wfx-circle',
  '[data-jb-hero-logo]',
  '[data-wfx-triangle]',
  '.wfx-triangle',
  '[data-wfx-pill]',
  '.wfx-pill',
  '[data-jb-frost-pill]',
  '.jb-frost-bar',
  '[data-wfx-surface]',
  '.wfx-surface',
  '.glass-panel',
  '.card-raised',
  '.bg-brand-dark-surface',
  '.ft-pill',
  '.ft-nav-panel',
  '.security-panel',
  '.wxpill',
  '[data-wfx-header]',
  'header.wfx-header',
  'header.jb-frost-header',
  '.ft-glass-bar',
  'header',
  '[data-wfx-temp-frost]',
  '[data-sensor-frost]',
  '.jb-sensor-frost',
  'button:not([data-wfx-ignore])',
].join(',');

export const WORDART_DISCOVER_SELECTOR = [
  '[data-wfx-wordart]',
  '[data-wfx-text]',
  '.wfx-wordart',
  'h1',
  'h2',
  'h1 span',
  'h2 span',
  '[class*="wordart"]',
  '[class*="font-display"]',
  '[class*="pointer"]',
  '[id*="pointer" i]',
].join(',');

export const INTERACTIVE_BUTTON_SELECTOR = [
  'button:not([data-wfx-ignore])',
  '[role="button"]:not([data-wfx-ignore])',
  'a[href][class*="btn"]:not([data-wfx-ignore])',
  '[class*="pill"]:not([data-wfx-ignore])',
].join(',');

export const AUTO_DISCOVER_SELECTOR = [
  'header',
  'nav',
  'button',
  'a[href]',
  'img',
  'canvas',
  'form',
  'section',
  'article',
  'aside',
  'h1',
  'h2',
  '[role="button"]',
  '[role="banner"]',
  '[role="region"]',
  '[class*="card"]',
  '[class*="panel"]',
  '[class*="btn"]',
  '[class*="pill"]',
  '[class*="badge"]',
  '[class*="avatar"]',
  '[class*="logo"]',
  '[class*="header"]',
  '[class*="setup"]',
  '[class*="box"]',
  '[class*="banner"]',
  '[class*="wheel"]',
  '[class*="tile"]',
  '[class*="widget"]',
  '[class*="surface"]',
  '[class*="wordart"]',
  '[class*="font-display"]',
  '[class*="pointer"]',
  '[id*="pointer" i]',
].join(',');

/** Parse CSS color string opacity in [0, 1]. Returns 0 for transparent/none. */
export function parseCssAlpha(color: string | null | undefined): number {
  if (!color) return 0;
  const s = color.trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'none') return 0;

  // rgba(r, g, b, a) or rgb(r g b / a)
  const slashMatch = s.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (slashMatch) {
    const raw = Number.parseFloat(slashMatch[1]!);
    if (!Number.isFinite(raw)) return 1;
    return slashMatch[2] === '%' ? Math.max(0, Math.min(1, raw / 100)) : Math.max(0, Math.min(1, raw));
  }
  const rgbaMatch = s.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/);
  if (rgbaMatch) {
    const a = Number.parseFloat(rgbaMatch[1]!);
    return Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1;
  }
  if (s.startsWith('rgb(') || s.startsWith('hsl(')) return 1;
  if (s.startsWith('#')) {
    if (s.length === 9) {
      const a = Number.parseInt(s.slice(7, 9), 16);
      return Number.isFinite(a) ? a / 255 : 1;
    }
    if (s.length === 5) {
      const a = Number.parseInt(s.slice(4, 5), 16);
      return Number.isFinite(a) ? a / 15 : 1;
    }
    return 1;
  }
  return 1;
}

export interface VisualSurfaceStyleInput {
  tagName: string;
  backgroundColor?: string | undefined;
  backgroundImage?: string | undefined;
  backgroundClip?: string | undefined;
  webkitBackgroundClip?: string | undefined;
  borderTopWidth?: string | undefined;
  borderTopStyle?: string | undefined;
  borderTopColor?: string | undefined;
  borderWidth?: string | undefined;
  borderStyle?: string | undefined;
  borderColor?: string | undefined;
  boxShadow?: string | undefined;
  backdropFilter?: string | undefined;
  webkitBackdropFilter?: string | undefined;
  zIndex?: string | undefined;
  naturalWidth?: number | undefined;
}

/**
 * Determine whether a DOM element renders a visible physical surface (fill, gradient,
 * border, drop-shadow, backdrop blur, image, or canvas) rather than an invisible flex/grid wrapper.
 */
export function hasVisualSurfaceStyle(style: VisualSurfaceStyleInput): boolean {
  const tag = style.tagName.toUpperCase();
  const zRaw = style.zIndex ? Number.parseInt(style.zIndex, 10) : Number.NaN;
  if (Number.isFinite(zRaw) && zRaw < 0) {
    return false;
  }

  if (tag === 'CANVAS') return true;

  const clipRaw = (style.webkitBackgroundClip || style.backgroundClip || '').toLowerCase();
  const isBgClipText = clipRaw.includes('text');

  const hasFill = !isBgClipText && parseCssAlpha(style.backgroundColor) >= 0.08;
  const hasBgImage = !isBgClipText && Boolean(style.backgroundImage && style.backgroundImage !== 'none');

  const topBw = Number.parseFloat(style.borderTopWidth ?? style.borderWidth ?? '0') || 0;
  const topBs = (style.borderTopStyle ?? style.borderStyle ?? 'none').toLowerCase();
  const topBc = style.borderTopColor ?? style.borderColor ?? 'transparent';
  const hasBorder = topBw >= 1 && topBs !== 'none' && parseCssAlpha(topBc) >= 0.08;

  const hasShadow = Boolean(style.boxShadow && style.boxShadow !== 'none');
  const bf = style.backdropFilter || style.webkitBackdropFilter || '';
  const hasBackdrop = Boolean(bf && bf !== 'none');

  if (tag === 'IMG') {
    if (typeof style.naturalWidth === 'number' && style.naturalWidth === 0) {
      return hasFill || hasBgImage || hasBorder || hasShadow;
    }
    return true;
  }

  return hasFill || hasBgImage || hasBorder || hasShadow || hasBackdrop;
}

/**
 * Resolve CSS computed border-radius strings (e.g. "50%", "50% 50%", "24px", "12px 16px")
 * into effective minimum pixel radius for the element's box dimensions.
 */
export function parseCssBorderRadiusPx(raw: string | null | undefined, width: number, height: number): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const tokens = trimmed.split(/\s+/);
  const parseAxis = (tok: string, axisPx: number): number => {
    const val = Number.parseFloat(tok);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return tok.endsWith('%') ? (val / 100) * axisPx : val;
  };
  if (tokens.length >= 2) {
    const rx = parseAxis(tokens[0]!, width);
    const ry = parseAxis(tokens[1]!, height);
    return Math.max(0, Math.min(rx, ry));
  }
  const tok = tokens[0]!;
  return parseAxis(tok, Math.min(width, height));
}

export interface ElementGeometryInput {
  tagName: string;
  width: number;
  height: number;
  top: number;
  viewportWidth: number;
  fixed: boolean;
  borderTopLeftRadius: number;
  borderTopRightRadius?: number | undefined;
  borderBottomLeftRadius?: number | undefined;
  borderBottomRightRadius?: number | undefined;
  role?: string | null | undefined;
  explicitKind?: ColliderKind | null | undefined;
}

/**
 * Classify a DOM element into 'circle', 'header', 'pill', or 'rect' purely from
 * its rendered box proportions, corner radii, positioning, and semantic tag.
 */
export function classifyElementGeometry(input: ElementGeometryInput): ColliderKind {
  if (input.explicitKind) return input.explicitKind;

  const tag = input.tagName.toUpperCase();
  if (
    tag === 'HEADER' ||
    (input.fixed && input.top <= 16 && input.width >= input.viewportWidth * 0.72 && input.height <= 260)
  ) {
    return 'header';
  }

  const minDim = Math.min(input.width, input.height);
  const aspect = input.width / Math.max(1, input.height);
  const tl = input.borderTopLeftRadius;
  const tr = input.borderTopRightRadius ?? tl;
  const bl = input.borderBottomLeftRadius ?? tl;
  const br = input.borderBottomRightRadius ?? tl;
  const minRadius = Math.min(tl, tr, bl, br);

  if (
    minDim >= 36 &&
    input.width <= Math.min(input.viewportWidth * 0.85, 680) &&
    aspect >= 0.84 &&
    aspect <= 1.18 &&
    minRadius >= minDim * 0.42
  ) {
    return 'circle';
  }

  const isActionTag = tag === 'BUTTON' || tag === 'A' || input.role === 'button';
  if ((isActionTag && input.height <= 64) || (input.height <= 56 && tl >= Math.min(input.height * 0.28, 10))) {
    return 'pill';
  }

  return 'rect';
}

function getExplicitColliderKind(el: Element): ColliderKind | null {
  if (el.hasAttribute('data-wfx-triangle') || el.classList.contains('wfx-triangle')) {
    return 'triangle';
  }
  if (el.hasAttribute('data-wfx-wordart') || el.hasAttribute('data-wfx-text') || el.classList.contains('wfx-wordart')) {
    return 'wordart';
  }
  if (el.hasAttribute('data-wfx-circle') || el.classList.contains('wfx-circle') || el.hasAttribute('data-jb-hero-logo')) {
    return 'circle';
  }
  if (
    el.hasAttribute('data-wfx-header') ||
    el.classList.contains('wfx-header') ||
    el.classList.contains('jb-frost-header') ||
    el.classList.contains('ft-glass-bar') ||
    el.tagName === 'HEADER'
  ) {
    return 'header';
  }
  if (
    el.hasAttribute('data-wfx-temp-frost') ||
    el.classList.contains('wfx-temp-frost') ||
    el.hasAttribute('data-sensor-frost') ||
    el.classList.contains('jb-sensor-frost') ||
    el.hasAttribute('data-wfx-surface') ||
    el.classList.contains('wfx-surface') ||
    el.classList.contains('glass-panel') ||
    el.classList.contains('card-raised') ||
    el.classList.contains('bg-brand-dark-surface') ||
    el.classList.contains('ft-nav-panel') ||
    el.classList.contains('security-panel')
  ) {
    return 'rect';
  }
  if (
    el.hasAttribute('data-wfx-pill') ||
    el.classList.contains('wfx-pill') ||
    el.hasAttribute('data-jb-frost-pill') ||
    el.classList.contains('jb-frost-bar') ||
    el.classList.contains('ft-pill') ||
    el.classList.contains('wxpill')
  ) {
    return 'pill';
  }
  return null;
}

export function defaultClassifyElement(el: Element): ColliderKind {
  const explicit = getExplicitColliderKind(el);
  if (explicit) return explicit;
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const vw = typeof window !== 'undefined' ? Math.max(1, window.innerWidth) : 1280;
  const tl = parseCssBorderRadiusPx(cs.borderTopLeftRadius, rect.width, rect.height);
  const tr = parseCssBorderRadiusPx(cs.borderTopRightRadius, rect.width, rect.height) || tl;
  const bl = parseCssBorderRadiusPx(cs.borderBottomLeftRadius, rect.width, rect.height) || tl;
  const br = parseCssBorderRadiusPx(cs.borderBottomRightRadius, rect.width, rect.height) || tr;
  return classifyElementGeometry({
    tagName: el.tagName,
    width: rect.width,
    height: rect.height,
    top: rect.top,
    viewportWidth: vw,
    fixed: isFixedOrSticky(el),
    borderTopLeftRadius: tl,
    borderTopRightRadius: tr,
    borderBottomLeftRadius: bl,
    borderBottomRightRadius: br,
    role: el.getAttribute('role'),
    explicitKind: null,
  });
}

function createColliderState(width: number, elKey: number): ColliderState {
  const bins = Math.max(4, Math.ceil(width / BIN_WIDTH));
  const seed = hashSeed(`collider-${elKey}`);
  const rng = createSeededRng(seed);
  return {
    binWidth: BIN_WIDTH,
    snowBins: new Float32Array(bins),
    drips: [],
    icicles: [],
    leaves: [],
    lastWidth: width,
    seed,
    thermalBias: 0.72 + rng() * 0.58,
    roughness: 0.75 + rng() * 0.5,
    driftProfile: generateTurbulenceSeries1D(64, seed, 5 / 3),
    frostKey: '',
    sinterAgeSec: 2,
    snowDensityKgM3: 110,
    lwc: 0,
    crustStrength: 0,
    albedo: 0.84,
    wetness: 0,
    pollenDust: 0,
    rimeNeedles: [],
    sloughCooldown: 0,
    edgeSpillAccum: 0,
  };
}

function isFixedOrSticky(el: Element): boolean {
  let cur: Element | null = el;
  while (cur && cur !== document.documentElement) {
    const pos = getComputedStyle(cur).position;
    if (pos === 'fixed' || pos === 'sticky') return true;
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Compute exact Y coordinate of the top catching surface of a collider at horizontal
 * offset `dxFromLeft` inside `[0, col.width]`. Returns `null` if steep circle rim
 * beyond catching arc or occluded by a foreground ticker/badge.
 */
export function colliderTopYAt(col: ActiveCollider, dxFromLeft: number): number | null {
  if (dxFromLeft < 0 || dxFromLeft > col.width) return null;
  if (col.kind === 'header') {
    return null;
  }

  let baseY: number;
  if (col.kind === 'triangle' && col.triangle) {
    const u = dxFromLeft / Math.max(1, col.width);
    if (u < col.triangle.topLeftFrac || u > col.triangle.topRightFrac) return null;
    baseY = col.top + col.triangle.topYFrac * col.height;
  } else if (col.kind === 'wordart' && col.wordart) {
    const bin = Math.max(0, Math.min(col.wordart.numBins - 1, Math.floor(dxFromLeft / col.wordart.binWidth)));
    const topOff = col.wordart.topProfile[bin] ?? -1;
    if (topOff < 0) return null;
    baseY = col.top + topOff;
  } else if (col.kind === 'circle') {
    const r = col.radius;
    const dx = dxFromLeft - r;
    if (Math.abs(dx) > r * 0.92) return null;
    const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
    baseY = col.cy - dy;
  } else {
    const r = col.borderRadius;
    if (r > 1.5) {
      if (dxFromLeft < r) {
        const dx = r - dxFromLeft;
        const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
        baseY = col.top + (r - dy);
      } else if (dxFromLeft > col.width - r) {
        const dx = dxFromLeft - (col.width - r);
        const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
        baseY = col.top + (r - dy);
      } else {
        baseY = col.top;
      }
    } else {
      baseY = col.top;
    }
  }

  if (col.occluders && col.occluders.length > 0) {
    const absX = col.left + dxFromLeft;
    for (let i = 0; i < col.occluders.length; i++) {
      const occ = col.occluders[i]!;
      if (occ.triangle) {
        if (
          isPointInTriangleOccluder(absX, baseY, occ, 2.5) ||
          isPointInTriangleOccluder(absX, baseY - 6, occ, 2.5)
        ) {
          return null;
        }
      } else {
        if (baseY < occ.top - 2 || baseY > occ.bottom + 2) continue;
        if (absX >= occ.left - 2 && absX <= occ.right + 2) {
          return null;
        }
      }
    }
  }

  return baseY;
}

/**
 * Compute exact Y coordinate along the bottom hanging rim of a collider at horizontal
 * offset `dxFromLeft` inside `[0, col.width]`. Returns `null` past steep curved belly
 * points where water/ice would shed off the side rather than cling underneath.
 */
export function colliderBottomYAt(col: ActiveCollider, dxFromLeft: number): number | null {
  if (dxFromLeft < 0 || dxFromLeft > col.width) return null;
  if (col.kind === 'triangle' && col.triangle) {
    const tipX = col.triangle.tipXFrac * col.width;
    if (Math.abs(dxFromLeft - tipX) > Math.max(4, col.width * 0.14)) return null;
    return col.top + col.triangle.tipYFrac * col.height - 0.5;
  }
  if (col.kind === 'header') {
    if (dxFromLeft < 4 || dxFromLeft > col.width - 4) return null;
    return col.bottom - 0.5;
  }
  if (col.kind === 'wordart' && col.wordart) {
    const bin = Math.max(0, Math.min(col.wordart.numBins - 1, Math.floor(dxFromLeft / col.wordart.binWidth)));
    const botOff = col.wordart.bottomProfile[bin] ?? -1;
    if (botOff < 0) return null;
    return col.top + botOff - 0.5;
  }
  if (col.kind === 'circle') {
    const r = col.radius;
    const dx = dxFromLeft - r;
    if (Math.abs(dx) > r * 0.58) return null;
    const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
    return col.cy + dy - 0.8;
  }
  const br = col.borderBottomRadius;
  if (br > 1.5) {
    const edgePad = br * 0.38;
    if (dxFromLeft < edgePad || dxFromLeft > col.width - edgePad) return null;
    if (dxFromLeft < br) {
      const dx = br - dxFromLeft;
      const dy = Math.sqrt(Math.max(0, br * br - dx * dx));
      return col.bottom - (br - dy) - 0.5;
    }
    if (dxFromLeft > col.width - br) {
      const dx = dxFromLeft - (col.width - br);
      const dy = Math.sqrt(Math.max(0, br * br - dx * dx));
      return col.bottom - (br - dy) - 0.5;
    }
  }
  return col.bottom - 0.5;
}

/** Pick a valid horizontal offset inside `[0, col.width]` where underside ice/water can cling. */
export function sampleBottomAttachX(col: ActiveCollider, biasAbsX?: number): number {
  if (col.kind === 'triangle' && col.triangle) {
    return col.triangle.tipXFrac * col.width;
  }
  if (col.kind === 'wordart' && col.wordart) {
    const anchors = col.wordart.dripAnchorBins.length > 0 ? col.wordart.dripAnchorBins : col.wordart.solidBins;
    if (anchors.length > 0) {
      let chosenBin = anchors[Math.floor(Math.random() * anchors.length)]!;
      if (biasAbsX != null && Math.random() < 0.72) {
        const targetBin = Math.floor((biasAbsX - col.left) / col.wordart.binWidth);
        let bestDist = Infinity;
        for (let i = 0; i < anchors.length; i++) {
          const b = anchors[i]!;
          const dist = Math.abs(b - targetBin);
          if (dist < bestDist) {
            bestDist = dist;
            chosenBin = b;
          }
        }
      }
      return (chosenBin + 0.5) * col.wordart.binWidth;
    }
  }
  let minX = 8;
  let maxX = Math.max(8, col.width - 8);
  if (col.kind === 'circle') {
    const belly = col.radius * 0.48;
    minX = belly;
    maxX = Math.max(belly + 4, col.width - belly);
  } else if (col.kind !== 'header') {
    const pad = Math.max(8, col.borderBottomRadius * 0.58);
    minX = Math.min(col.width * 0.45, pad);
    maxX = Math.max(minX + 4, col.width - pad);
  }
  const randomX = minX + Math.random() * (maxX - minX);
  if (biasAbsX == null) return randomX;
  const localBias = Math.max(minX, Math.min(maxX, biasAbsX - col.left));
  return localBias * 0.65 + randomX * 0.35;
}

/** Max snow depth envelope tapers cleanly off rounded pill/circle ends and respects vertical clearance above the surface. */
export function maxSnowDepthAtBin(col: ActiveCollider, binIdx: number, globalMax: number): number {
  const count = col.state.snowBins.length;
  if (count <= 2) return globalMax;
  const x = (binIdx + 0.5) * col.state.binWidth;
  if (col.occluders && col.occluders.length > 0 && colliderTopYAt(col, x) === null) {
    return 0;
  }
  const u = (binIdx + 0.5) / count;
  const dp = col.state.driftProfile;
  const spectralMod = dp ? 0.78 + ((dp[Math.min(dp.length - 1, Math.floor(u * dp.length))] ?? 0) + 1) * 0.24 : 1.0;
  const thermal = col.state.thermalBias ?? 1.0;
  let effMax = globalMax * spectralMod * thermal;

  if (col.kind === 'triangle' && col.triangle) {
    const u = x / Math.max(1, col.width);
    if (u < col.triangle.topLeftFrac || u > col.triangle.topRightFrac) return 0;
    const span = Math.max(0.1, col.triangle.topRightFrac - col.triangle.topLeftFrac);
    const localU = (u - col.triangle.topLeftFrac) / span;
    const taper = Math.sin(Math.PI * localU);
    return Math.min(6.5, effMax * 0.42, Math.max(2.5, col.width * 0.14)) * (0.45 + 0.55 * taper);
  }

  if (col.kind === 'wordart' && col.wordart) {
    const tp = col.wordart.topProfile;
    const bp = col.wordart.bottomProfile;
    const topOff = tp[binIdx] ?? -1;
    if (topOff < 0) return 0;
    const glyphH = Math.max(6, (bp[binIdx] ?? col.height) - topOff);
    let waMax = Math.min(effMax * 0.68, Math.max(4.5, glyphH * 0.28));
    if (col.topClearance !== undefined) {
      waMax = Math.min(
        waMax,
        col.topClearance < 2 ? 0 : Math.max(Math.min(6, col.topClearance - 1), col.topClearance - 2),
      );
    }
    const prevOff = binIdx > 0 ? (tp[binIdx - 1] ?? -1) : -1;
    const nextOff = binIdx + 1 < count ? (tp[binIdx + 1] ?? -1) : -1;
    const leftEdge = prevOff < 0 || Math.abs(topOff - prevOff) > 7;
    const rightEdge = nextOff < 0 || Math.abs(topOff - nextOff) > 7;
    if (leftEdge && rightEdge) return waMax * 0.52;
    if (leftEdge || rightEdge) return waMax * 0.64;
    return waMax;
  }

  if (col.kind === 'pill' || col.height < 52) {
    effMax = Math.min(effMax, Math.max(4, col.height * 0.34));
  }
  if (col.topClearance !== undefined) {
    if (col.topClearance < 2.5) return 0;
    const clearCap =
      col.kind === 'pill'
        ? Math.max(Math.min(5.5, col.topClearance - 1.5), col.topClearance - 3)
        : Math.max(0, col.topClearance - 3);
    effMax = Math.min(effMax, clearCap);
  }
  if (effMax <= 0) return 0;

  if (col.kind === 'circle') {
    const r = col.radius;
    const dx = Math.abs(x - r);
    const norm = dx / Math.max(1, r * 0.88);
    if (norm >= 1) return 0;
    const dome = Math.sqrt(Math.max(0, 1 - norm * norm));
    return effMax * dome * dome;
  }
  if (col.kind === 'pill' || col.borderRadius >= 12) {
    const corner = Math.max(12, col.borderRadius, Math.min(20, col.width * 0.14));
    const edgeDist = Math.min(x, col.width - x);
    const taper = Math.min(1, edgeDist / Math.max(1, corner));
    return effMax * Math.pow(taper, 0.7);
  }
  const margin = Math.min(10, col.width * 0.06);
  const edgeDist = Math.min(x, col.width - x);
  const taper = Math.min(1, edgeDist / Math.max(1, margin));
  return effMax * (0.45 + 0.55 * taper);
}

const SKIP_AUTO_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'CODE', 'KBD', 'SCRIPT', 'STYLE', 'SVG', 'PATH', 'OPTION']);

function isWfxCanvasOverlay(el: Element): boolean {
  return (
    el.classList.contains('wfx-webgl-canvas') ||
    el.classList.contains('wfx-air-canvas') ||
    el.classList.contains('wfx-surface-canvas') ||
    el.classList.contains('wfx-ambient-canvas') ||
    el.id === 'wfxMountRoot'
  );
}

function isWfxUiChrome(el: Element): boolean {
  return Boolean(
    isWfxCanvasOverlay(el) ||
      el.closest('.wfx-basin-bar, .wfx-studio-badge, .wfx-studio-panel, .wfx-wp-screen, .wfx-attribution'),
  );
}

function isExplicitColliderAttr(el: Element): boolean {
  return (
    el.hasAttribute('data-wfx-triangle') ||
    el.hasAttribute('data-wfx-wordart') ||
    el.hasAttribute('data-wfx-text') ||
    el.hasAttribute('data-wfx-circle') ||
    el.hasAttribute('data-wfx-pill') ||
    el.hasAttribute('data-wfx-surface') ||
    el.hasAttribute('data-wfx-header') ||
    el.hasAttribute('data-wfx-temp-frost') ||
    el.hasAttribute('data-sensor-frost') ||
    el.hasAttribute('data-jb-hero-logo') ||
    el.hasAttribute('data-jb-frost-pill') ||
    el.classList.contains('wfx-triangle') ||
    el.classList.contains('wfx-wordart') ||
    el.classList.contains('wfx-circle') ||
    el.classList.contains('wfx-pill') ||
    el.classList.contains('wfx-surface') ||
    el.classList.contains('wfx-header') ||
    el.classList.contains('wfx-temp-frost') ||
    el.classList.contains('jb-sensor-frost') ||
    el.classList.contains('jb-frost-bar') ||
    el.classList.contains('jb-frost-header')
  );
}

interface ClipBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function parseElementZOrder(el: Element, cs: CSSStyleDeclaration): number {
  const z = Number.parseInt(cs.zIndex, 10);
  if (Number.isFinite(z)) return z;
  let cur: Element | null = el.parentElement;
  while (cur && cur !== document.documentElement) {
    const pz = Number.parseInt(getComputedStyle(cur).zIndex, 10);
    if (Number.isFinite(pz)) return pz;
    cur = cur.parentElement;
  }
  return 0;
}

function detectSvgTriangleShape(el: Element, rect: DOMRect): TriangleColliderShape | null {
  const isPointerNamed =
    /pointer/i.test(el.id) || (typeof el.className === 'string' && /pointer/i.test(el.className));
  const svg =
    el.tagName === 'SVG'
      ? el
      : typeof (el as { querySelector?: unknown }).querySelector === 'function'
        ? el.querySelector('svg')
        : null;
  if (!svg) return null;
  if (rect.width < 16 || rect.height < 16 || rect.width > 160 || rect.height > 160) return null;

  const poly =
    typeof (svg as { querySelector?: unknown }).querySelector === 'function' ? svg.querySelector('polygon') : null;
  if (poly) {
    const rawPts = (poly.getAttribute('points') || '')
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n))
      .filter((n) => Number.isFinite(n));
    if (rawPts.length >= 6) {
      const vbRaw = (svg.getAttribute('viewBox') || '')
        .trim()
        .split(/[\s,]+/)
        .map((n) => Number.parseFloat(n))
        .filter((n) => Number.isFinite(n));
      const vbX = vbRaw.length === 4 ? vbRaw[0]! : 0;
      const vbY = vbRaw.length === 4 ? vbRaw[1]! : 0;
      const vbW = vbRaw.length === 4 && vbRaw[2]! > 0 ? vbRaw[2]! : Number.parseFloat(svg.getAttribute('width') || '') || rect.width;
      const vbH = vbRaw.length === 4 && vbRaw[3]! > 0 ? vbRaw[3]! : Number.parseFloat(svg.getAttribute('height') || '') || rect.height;

      const pts: { fx: number; fy: number }[] = [];
      for (let i = 0; i + 1 < rawPts.length; i += 2) {
        pts.push({
          fx: Math.max(0, Math.min(1, (rawPts[i]! - vbX) / Math.max(1, vbW))),
          fy: Math.max(0, Math.min(1, (rawPts[i + 1]! - vbY) / Math.max(1, vbH))),
        });
      }
      if (pts.length >= 3) {
        pts.sort((a, b) => a.fy - b.fy);
        const minY = pts[0]!.fy;
        const maxY = pts[pts.length - 1]!.fy;
        const topPts = pts.filter((p) => p.fy <= minY + 0.14);
        const botPts = pts.filter((p) => p.fy >= maxY - 0.14);
        if (topPts.length >= 2 && botPts.length === 1) {
          topPts.sort((a, b) => a.fx - b.fx);
          const topLeftFrac = topPts[0]!.fx;
          const topRightFrac = topPts[topPts.length - 1]!.fx;
          if (topRightFrac - topLeftFrac >= 0.45) {
            return {
              topLeftFrac,
              topRightFrac,
              topYFrac: minY,
              tipXFrac: botPts[0]!.fx,
              tipYFrac: maxY,
            };
          }
        }
      }
    }
  }

  if (isPointerNamed) {
    return {
      topLeftFrac: 0.04,
      topRightFrac: 0.96,
      topYFrac: 0,
      tipXFrac: 0.5,
      tipYFrac: 1,
    };
  }
  return null;
}

export function isTransformCollapsedOrClipped(cs: CSSStyleDeclaration): boolean {
  const cp = (cs as unknown as { clipPath?: string }).clipPath;
  if (cp && (cp === 'inset(100%)' || cp === 'circle(0px)' || cp === 'polygon(0px 0px)')) {
    return true;
  }
  const tr = cs.transform;
  if (tr && tr !== 'none') {
    const m2d = tr.match(/^matrix\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^,]+),/);
    if (m2d) {
      const a = Number.parseFloat(m2d[1]!);
      const b = Number.parseFloat(m2d[2]!);
      const c = Number.parseFloat(m2d[3]!);
      const d = Number.parseFloat(m2d[4]!);
      const sx = Math.hypot(a, b);
      const sy = Math.hypot(c, d);
      if (sx < 0.05 || sy < 0.05) return true;
    }
  }
  return false;
}

export function isElementVisibleAndUnclipped(
  el: Element,
  rect: DOMRect,
  W: number,
  H: number,
  kindHint: ColliderKind,
  cache: Map<Element, { hidden: boolean; clip: ClipBounds | null }>,
): boolean {
  const visited: { el: Element; ownClip: ClipBounds | null }[] = [];
  let cur: Element | null = el;
  let baseClip: ClipBounds | null = null;

  const markChainHidden = (failedNode: Element) => {
    cache.set(failedNode, { hidden: true, clip: null });
    for (let i = 0; i < visited.length; i++) {
      cache.set(visited[i]!.el, { hidden: true, clip: null });
    }
  };

  while (cur && cur !== document.documentElement) {
    const cached = cache.get(cur);
    if (cached) {
      if (cached.hidden) {
        markChainHidden(cur);
        return false;
      }
      baseClip = cached.clip ? { ...cached.clip } : null;
      break;
    }

    if (
      cur.hasAttribute('hidden') ||
      cur.hasAttribute('inert') ||
      cur.getAttribute('aria-hidden') === 'true'
    ) {
      markChainHidden(cur);
      return false;
    }

    const cs = getComputedStyle(cur);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      cs.visibility === 'collapse' ||
      (Number.parseFloat(cs.opacity) || 0) < 0.12 ||
      isTransformCollapsedOrClipped(cs)
    ) {
      markChainHidden(cur);
      return false;
    }

    let ownClip: ClipBounds | null = null;
    if (cur !== el) {
      const ovX = cs.overflowX;
      const ovY = cs.overflowY;
      if (
        ovX === 'hidden' ||
        ovX === 'clip' ||
        ovX === 'scroll' ||
        ovX === 'auto' ||
        ovY === 'hidden' ||
        ovY === 'clip' ||
        ovY === 'scroll' ||
        ovY === 'auto'
      ) {
        const cr = cur.getBoundingClientRect();
        ownClip = { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom };
      }
    }
    visited.push({ el: cur, ownClip });
    cur = cur.parentElement;
  }

  // Only populate cache going downward AFTER the full ancestor walk succeeded
  const clip: ClipBounds = baseClip
    ? { ...baseClip }
    : { left: 0, top: -360, right: W, bottom: H + 360 };
  for (let i = visited.length - 1; i >= 0; i--) {
    const step = visited[i]!;
    if (step.ownClip) {
      clip.left = Math.max(clip.left, step.ownClip.left);
      clip.top = Math.max(clip.top, step.ownClip.top);
      clip.right = Math.min(clip.right, step.ownClip.right);
      clip.bottom = Math.min(clip.bottom, step.ownClip.bottom);
    }
    cache.set(step.el, { hidden: false, clip: { ...clip } });
  }

  if (rect.bottom <= clip.top + 4 || rect.top >= clip.bottom - 4 || rect.right <= clip.left + 4 || rect.left >= clip.right - 4) {
    return false;
  }
  if (kindHint !== 'header' && rect.top < clip.top - 4) {
    return false;
  }
  return true;
}

function isTopEdgeExposed(
  el: Element,
  rect: DOMRect,
  cs: CSSStyleDeclaration,
  W: number,
  H: number,
  maxSamples = 6,
  isWordart = false,
): boolean {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return true;
  }
  if (rect.bottom <= 2 || rect.top >= H - 2) {
    return true;
  }

  const pointerNone = cs.pointerEvents === 'none';
  const y1 = Math.max(1, Math.min(H - 1, Math.min(rect.bottom - 2, rect.top + Math.min(8, rect.height * 0.25))));
  const y2 = Math.max(1, Math.min(H - 1, Math.min(rect.bottom - 2, rect.top + Math.min(20, rect.height * 0.45))));
  const ys = maxSamples <= 3 || y1 === y2 ? [y1] : [y1, y2];
  const xs =
    maxSamples <= 2
      ? [
          Math.max(1, Math.min(W - 1, rect.left + rect.width * 0.34)),
          Math.max(1, Math.min(W - 1, rect.left + rect.width * 0.66)),
        ]
      : [
          Math.max(1, Math.min(W - 1, rect.left + rect.width * 0.22)),
          Math.max(1, Math.min(W - 1, rect.left + rect.width * 0.5)),
          Math.max(1, Math.min(W - 1, rect.left + rect.width * 0.78)),
        ];

  let tested = 0;
  for (let yi = 0; yi < ys.length; yi++) {
    const sy = ys[yi]!;
    for (let xi = 0; xi < xs.length; xi++) {
      if (tested >= maxSamples) return false;
      tested++;
      const sx = xs[xi]!;
      const hits = document.elementsFromPoint(sx, sy);
      let topHit: Element | null = null;
      for (let k = 0; k < hits.length; k++) {
        const h = hits[k]!;
        if (isWfxCanvasOverlay(h)) continue;
        topHit = h;
        break;
      }
      if (!topHit) continue;
      if (topHit === el || el.contains(topHit)) return true;
      if (
        (pointerNone || isWordart || el.tagName === 'CANVAS') &&
        el.parentElement &&
        (topHit === el.parentElement || el.parentElement.contains(topHit))
      ) {
        return true;
      }
    }
  }
  return false;
}

export function computeTopClearances(colliders: ActiveCollider[]): void {
  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i]!;
    if (col.kind === 'header') {
      col.topClearance = undefined;
      continue;
    }
    let clearance = Math.max(0, col.top);

    for (let j = 0; j < colliders.length; j++) {
      if (i === j) continue;
      const other = colliders[j]!;
      if (other.bottom > col.top + 4) continue;
      const overlapX = Math.min(col.right, other.right) - Math.max(col.left, other.left);
      if (overlapX > 8) {
        clearance = Math.min(clearance, Math.max(0, col.top - other.bottom));
      }
    }

    const prevSib = col.el.previousElementSibling;
    if (prevSib) {
      const pcs = typeof getComputedStyle === 'function' ? getComputedStyle(prevSib) : null;
      const sibVis =
        !pcs ||
        (pcs.display !== 'none' &&
          pcs.visibility !== 'hidden' &&
          (Number.parseFloat(pcs.opacity) || 0) >= 0.12);
      if (sibVis) {
        const sRect = prevSib.getBoundingClientRect();
        if (sRect.width > 8 && sRect.height > 6 && sRect.bottom <= col.top + 4) {
          const overlapX = Math.min(col.right, sRect.right) - Math.max(col.left, sRect.left);
          if (overlapX > 8) {
            clearance = Math.min(clearance, Math.max(0, col.top - sRect.bottom));
          }
        }
      }
    }

    col.topClearance = clearance;
    col.occluders = undefined;
  }

  for (let i = 0; i < colliders.length; i++) {
    const bg = colliders[i]!;
    if (bg.kind === 'header' || bg.kind === 'triangle') continue;
    for (let j = 0; j < colliders.length; j++) {
      if (i === j) continue;
      const fg = colliders[j]!;
      if (fg.kind === 'header') continue;
      const isForeground = fg.kind === 'triangle' || (fg.zOrder ?? 0) > (bg.zOrder ?? 0);
      if (!isForeground) continue;
      if (fg.el.contains?.(bg.el)) continue;
      const overlapX = Math.min(bg.right, fg.right) - Math.max(bg.left, fg.left);
      const overlapY = Math.min(bg.bottom, fg.bottom) - Math.max(bg.top, fg.top);
      if (overlapX <= 4 || overlapY <= 4) continue;
      if (fg.top > bg.top + bg.height * 0.42 && fg.kind !== 'triangle') continue;
      if (!bg.occluders) bg.occluders = [];
      bg.occluders.push({
        left: fg.left,
        right: fg.right,
        top: fg.top,
        bottom: fg.bottom,
        triangle: fg.triangle,
        rotRad: fg.rotRad,
        pivotX: fg.left + fg.width * 0.5,
        pivotY: fg.top + (fg.triangle?.topYFrac ?? 0) * fg.height,
      });
    }
  }
}

const CANVAS_INSET_CACHE = new WeakMap<HTMLCanvasElement, { w: number; h: number; ratio: number }>();
let sharedProbeCanvas: HTMLCanvasElement | null = null;
let sharedProbeCtx: CanvasRenderingContext2D | null = null;

function getSharedProbeCtx(size: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedProbeCanvas) {
    sharedProbeCanvas = document.createElement('canvas');
    sharedProbeCanvas.width = size;
    sharedProbeCanvas.height = size;
    sharedProbeCtx = sharedProbeCanvas.getContext('2d', { willReadFrequently: true });
  } else if (sharedProbeCanvas.width !== size || sharedProbeCanvas.height !== size) {
    sharedProbeCanvas.width = size;
    sharedProbeCanvas.height = size;
    sharedProbeCtx = sharedProbeCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedProbeCtx;
}

function splitBoxShadowLayers(boxShadow: string): string[] {
  const layers: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < boxShadow.length; i++) {
    const ch = boxShadow[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) {
      const part = boxShadow.slice(start, i).trim();
      if (part) layers.push(part);
      start = i + 1;
    }
  }
  const tail = boxShadow.slice(start).trim();
  if (tail) layers.push(tail);
  return layers;
}

/**
 * Detect Tailwind-style solid outer ring spread (`0px 0px 0px 4px <color>`) while
 * ignoring blurred drop shadows and `inset` shadows.
 */
export function detectSolidOuterRingSpreadPx(boxShadow: string): number {
  if (!boxShadow || boxShadow === 'none') return 0;
  const layers = splitBoxShadowLayers(boxShadow);
  let maxSpread = 0;

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]!;
    if (/\binset\b/i.test(layer) || /\btransparent\b/i.test(layer)) continue;

    // Skip fully transparent rgba(..., 0) / hsla(..., 0) layers
    const alphaMatch = layer.match(/(?:rgba|hsla)\([^)]*,\s*([0-9]*\.?[0-9]+)\s*\)/i);
    if (alphaMatch && Number.parseFloat(alphaMatch[1]!) <= 0.02) continue;

    // Strip parenthesized color functions and hex literals before parsing pixel lengths
    const stripped = layer
      .replace(/[a-z]+\([^)]*\)/gi, ' ')
      .replace(/#[\da-f]+/gi, ' ');
    const lengths: number[] = [];
    const numRe = /(?:^|\s)(-?(?:\d*\.)?\d+)(?:px)?(?=\s|$)/gi;
    let m: RegExpExecArray | null;
    while ((m = numRe.exec(stripped)) !== null) {
      const v = Number.parseFloat(m[1]!);
      if (Number.isFinite(v)) lengths.push(v);
    }
    if (lengths.length < 4) continue;
    const offsetX = lengths[0]!;
    const offsetY = lengths[1]!;
    const blur = lengths[2]!;
    const spread = lengths[3]!;
    if (spread > 0 && Math.abs(offsetX) <= 1.5 && Math.abs(offsetY) <= 1.5 && blur <= 1.8) {
      maxSpread = Math.max(maxSpread, spread);
    }
  }
  return maxSpread;
}

function findOpaqueEdgeOffset(rgba: Uint8ClampedArray, count: number, alphaThreshold = 48): number {
  for (let i = 0; i < count; i++) {
    if ((rgba[i * 4 + 3] ?? 0) >= alphaThreshold) return i;
  }
  return -1;
}

function measureCanvasOpaqueInsetPx(canvas: HTMLCanvasElement, rect: DOMRect): number {
  const cw = canvas.width;
  const ch = canvas.height;
  if (cw < 16 || ch < 16) return 0;

  const cached = CANVAS_INSET_CACHE.get(canvas);
  if (cached && cached.w === cw && cached.h === ch) {
    return cached.ratio * Math.min(rect.width, rect.height);
  }

  try {
    const offsets: number[] = [];
    const c2d = canvas.getContext('2d');
    if (c2d) {
      const maxScan = Math.min(64, Math.floor(Math.min(cw, ch) * 0.2));
      if (maxScan < 2) return 0;
      const mx = cw >> 1;
      const my = ch >> 1;

      const topData = c2d.getImageData(mx, 0, 1, maxScan).data;
      const topOff = findOpaqueEdgeOffset(topData, maxScan);
      if (topOff >= 0) offsets.push(topOff / ch);

      const botData = c2d.getImageData(mx, ch - maxScan, 1, maxScan).data;
      let botOff = -1;
      for (let i = 0; i < maxScan; i++) {
        if ((botData[(maxScan - 1 - i) * 4 + 3] ?? 0) >= 48) {
          botOff = i;
          break;
        }
      }
      if (botOff >= 0) offsets.push(botOff / ch);

      const leftData = c2d.getImageData(0, my, maxScan, 1).data;
      const leftOff = findOpaqueEdgeOffset(leftData, maxScan);
      if (leftOff >= 0) offsets.push(leftOff / cw);

      const rightData = c2d.getImageData(cw - maxScan, my, maxScan, 1).data;
      let rightOff = -1;
      for (let i = 0; i < maxScan; i++) {
        if ((rightData[(maxScan - 1 - i) * 4 + 3] ?? 0) >= 48) {
          rightOff = i;
          break;
        }
      }
      if (rightOff >= 0) offsets.push(rightOff / cw);
    } else {
      const sz = 64;
      const pCtx = getSharedProbeCtx(sz);
      if (!pCtx) return 0;
      pCtx.clearRect(0, 0, sz, sz);
      pCtx.drawImage(canvas, 0, 0, sz, sz);
      const data = pCtx.getImageData(0, 0, sz, sz).data;
      const mid = sz >> 1;
      const maxScan = Math.floor(sz * 0.2);

      for (let y = 0; y < maxScan; y++) {
        if ((data[(y * sz + mid) * 4 + 3] ?? 0) >= 48) { offsets.push(y / sz); break; }
      }
      for (let y = 0; y < maxScan; y++) {
        if ((data[((sz - 1 - y) * sz + mid) * 4 + 3] ?? 0) >= 48) { offsets.push(y / sz); break; }
      }
      for (let x = 0; x < maxScan; x++) {
        if ((data[(mid * sz + x) * 4 + 3] ?? 0) >= 48) { offsets.push(x / sz); break; }
      }
      for (let x = 0; x < maxScan; x++) {
        if ((data[(mid * sz + (sz - 1 - x)) * 4 + 3] ?? 0) >= 48) { offsets.push(x / sz); break; }
      }
    }

    if (offsets.length < 3) return 0;
    offsets.sort((a, b) => a - b);
    const ratio = Math.max(0, Math.min(0.18, offsets[offsets.length >> 1]!));
    CANVAS_INSET_CACHE.set(canvas, { w: cw, h: ch, ratio });
    return ratio * Math.min(rect.width, rect.height);
  } catch {
    return 0;
  }
}

/** Parse CSS 2D/3D computed `transform` into signed rotation angle in radians. */
export function parseCssRotationRad(transform: string): number | null {
  if (!transform || transform === 'none') return 0;
  const m2d = transform.match(/^matrix\(\s*([^,]+),\s*([^,]+),/);
  if (m2d) {
    const a = Number.parseFloat(m2d[1]!);
    const b = Number.parseFloat(m2d[2]!);
    if (Number.isFinite(a) && Number.isFinite(b)) return Math.atan2(b, a);
  }
  const m3d = transform.match(/^matrix3d\(\s*([^,]+),\s*([^,]+),/);
  if (m3d) {
    const a = Number.parseFloat(m3d[1]!);
    const b = Number.parseFloat(m3d[2]!);
    if (Number.isFinite(a) && Number.isFinite(b)) return Math.atan2(b, a);
  }
  return null;
}

function readElementRotationRad(el: Element, kind: ColliderKind): number {
  if (typeof getComputedStyle !== 'function' || typeof Element === 'undefined' || !(el instanceof Element)) {
    return 0;
  }
  let ang = parseCssRotationRad(getComputedStyle(el).transform);
  if ((ang === null || Math.abs(ang) < 1e-3) && (kind === 'circle' || kind === 'triangle')) {
    const child = el.firstElementChild;
    if (child && (child.tagName.toUpperCase() === 'IMG' || child.tagName.toUpperCase() === 'SVG')) {
      const childAng = parseCssRotationRad(getComputedStyle(child).transform);
      if (childAng !== null && Math.abs(childAng) > 1e-3) ang = childAng;
    }
  }
  return ang !== null && Number.isFinite(ang) ? ang : 0;
}

/** Screen-space vertices of a foreground triangle occluder, accounting for rotation and optional outward pad. */
export function getTriangleOccluderPolygon(
  occ: ColliderOccluder,
  padPx = 0,
): [[number, number], [number, number], [number, number]] | null {
  const tri = occ.triangle;
  if (!tri) return null;
  const occW = Math.max(1, occ.right - occ.left);
  const occH = Math.max(1, occ.bottom - occ.top);
  const px = occ.pivotX ?? occ.left + occW * 0.5;
  const py = occ.pivotY ?? occ.top + tri.topYFrac * occH;
  const rot = occ.rotRad ?? 0;
  const cos = rot !== 0 ? Math.cos(rot) : 1;
  const sin = rot !== 0 ? Math.sin(rot) : 0;
  const xform = (x: number, y: number): [number, number] => {
    if (rot === 0) return [x, y];
    const dx = x - px;
    const dy = y - py;
    return [px + dx * cos - dy * sin, py + dx * sin + dy * cos];
  };
  const pts: [[number, number], [number, number], [number, number]] = [
    xform(occ.left + tri.topLeftFrac * occW, occ.top + tri.topYFrac * occH),
    xform(occ.left + tri.topRightFrac * occW, occ.top + tri.topYFrac * occH),
    xform(occ.left + tri.tipXFrac * occW, occ.top + tri.tipYFrac * occH),
  ];
  if (padPx !== 0) {
    const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
    const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
    for (let i = 0; i < 3; i++) {
      const dx = pts[i]![0] - cx;
      const dy = pts[i]![1] - cy;
      const len = Math.max(1e-3, Math.hypot(dx, dy));
      pts[i]![0] += (dx / len) * padPx;
      pts[i]![1] += (dy / len) * padPx;
    }
  }
  return pts;
}

function isPointInTriangleOccluder(absX: number, absY: number, occ: ColliderOccluder, padPx = 2.5): boolean {
  const tri = occ.triangle;
  if (!tri) return false;
  const occW = Math.max(1, occ.right - occ.left);
  const occH = Math.max(1, occ.bottom - occ.top);
  const rot = occ.rotRad ?? 0;
  let lx = absX;
  let ly = absY;
  if (rot !== 0) {
    const px = occ.pivotX ?? occ.left + occW * 0.5;
    const py = occ.pivotY ?? occ.top + tri.topYFrac * occH;
    const cos = Math.cos(-rot);
    const sin = Math.sin(-rot);
    const dx = absX - px;
    const dy = absY - py;
    lx = px + dx * cos - dy * sin;
    ly = py + dx * sin + dy * cos;
  }
  const topYAbs = occ.top + tri.topYFrac * occH;
  const tipYAbs = occ.top + tri.tipYFrac * occH;
  if (ly < topYAbs - padPx || ly > tipYAbs + padPx) return false;
  const t = Math.max(0, Math.min(1, (ly - topYAbs) / Math.max(1, tipYAbs - topYAbs)));
  const lFrac = tri.topLeftFrac + (tri.tipXFrac - tri.topLeftFrac) * t;
  const rFrac = tri.topRightFrac + (tri.tipXFrac - tri.topRightFrac) * t;
  return lx >= occ.left + lFrac * occW - padPx && lx <= occ.left + rFrac * occW + padPx;
}

const POLAR_RING_BINS = 72;
const POLAR_RING_RADII = [0.42, 0.56, 0.7, 0.82] as const;

/**
 * Sample a circular `<canvas>` along 4 mid-radii rings across 72 angular bins and return
 * a zero-mean, L2-normalized `(luma, R-G, B-(R+G)/2)` signature vector, or null if blank/flat.
 */
export function extractPolarRingSignature(rgba: Uint8ClampedArray, size: number): Float32Array | null {
  if (size < 16 || rgba.length < size * size * 4) return null;
  const sig = new Float32Array(POLAR_RING_BINS * 3);
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const maxR = Math.max(4, size * 0.48);

  let mean0 = 0;
  let mean1 = 0;
  let mean2 = 0;

  for (let b = 0; b < POLAR_RING_BINS; b++) {
    const ang = (b / POLAR_RING_BINS) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let c0 = 0;
    let c1 = 0;
    let c2 = 0;

    for (let rIdx = 0; rIdx < POLAR_RING_RADII.length; rIdx++) {
      const r = POLAR_RING_RADII[rIdx]! * maxR;
      const sx = Math.max(0, Math.min(size - 1, Math.round(cx + ca * r)));
      const sy = Math.max(0, Math.min(size - 1, Math.round(cy + sa * r)));
      const off = (sy * size + sx) * 4;
      const a = (rgba[off + 3] ?? 0) / 255;
      const rr = (rgba[off] ?? 0) * a;
      const gg = (rgba[off + 1] ?? 0) * a;
      const bb = (rgba[off + 2] ?? 0) * a;
      c0 += 0.299 * rr + 0.587 * gg + 0.114 * bb;
      c1 += rr - gg;
      c2 += bb - 0.5 * (rr + gg);
    }

    const inv = 1 / POLAR_RING_RADII.length;
    c0 *= inv;
    c1 *= inv;
    c2 *= inv;
    sig[b * 3] = c0;
    sig[b * 3 + 1] = c1;
    sig[b * 3 + 2] = c2;
    mean0 += c0;
    mean1 += c1;
    mean2 += c2;
  }

  mean0 /= POLAR_RING_BINS;
  mean1 /= POLAR_RING_BINS;
  mean2 /= POLAR_RING_BINS;

  let normSq = 0;
  for (let b = 0; b < POLAR_RING_BINS; b++) {
    const v0 = sig[b * 3]! - mean0;
    const v1 = sig[b * 3 + 1]! - mean1;
    const v2 = sig[b * 3 + 2]! - mean2;
    sig[b * 3] = v0;
    sig[b * 3 + 1] = v1;
    sig[b * 3 + 2] = v2;
    normSq += v0 * v0 + v1 * v1 + v2 * v2;
  }

  if (normSq < 180 * POLAR_RING_BINS) return null;
  const invNorm = 1 / Math.sqrt(normSq);
  for (let i = 0; i < sig.length; i++) sig[i] = sig[i]! * invNorm;
  return sig;
}

function ringDotShift(prevSig: Float32Array, nextSig: Float32Array, shiftBins: number): number {
  let dot = 0;
  for (let b = 0; b < POLAR_RING_BINS; b++) {
    const nb = ((b + shiftBins) % POLAR_RING_BINS + POLAR_RING_BINS) % POLAR_RING_BINS;
    const pOff = b * 3;
    const nOff = nb * 3;
    dot +=
      prevSig[pOff]! * nextSig[nOff]! +
      prevSig[pOff + 1]! * nextSig[nOff + 1]! +
      prevSig[pOff + 2]! * nextSig[nOff + 2]!;
  }
  return dot;
}

/**
 * Estimate signed angular displacement in radians between two polar ring signatures.
 */
export function estimateRingAngleDeltaRad(
  prevSig: Float32Array,
  nextSig: Float32Array,
  expectedDeltaRad = 0,
): { deltaRad: number; confidence: number; changed: boolean; pixelDiff: number } {
  const corr0 = ringDotShift(prevSig, nextSig, 0);
  const pixelDiff = Math.max(0, 1 - corr0);
  if (corr0 > 0.9985) {
    return { deltaRad: 0, confidence: corr0, changed: false, pixelDiff };
  }

  const maxShift = 30;
  const expectedBins = (expectedDeltaRad / (Math.PI * 2)) * POLAR_RING_BINS;
  const hasExpectation = Math.abs(expectedDeltaRad) > 0.04;

  let bestShift = 0;
  let bestScore = -Infinity;
  let bestRawCorr = corr0;

  for (let s = -maxShift; s <= maxShift; s++) {
    const corr = s === 0 ? corr0 : ringDotShift(prevSig, nextSig, s);
    const penalty = hasExpectation ? 0.014 * Math.min(12, Math.abs(s - expectedBins)) : 0;
    const score = corr - penalty;
    if (score > bestScore) {
      bestScore = score;
      bestShift = s;
      bestRawCorr = corr;
    }
  }

  let subShift = bestShift;
  if (Math.abs(bestShift) < maxShift) {
    const cL = ringDotShift(prevSig, nextSig, bestShift - 1);
    const cR = ringDotShift(prevSig, nextSig, bestShift + 1);
    const denom = 2 * (cL - 2 * bestRawCorr + cR);
    if (Math.abs(denom) > 1e-4) {
      const offset = Math.max(-0.5, Math.min(0.5, (cL - cR) / denom));
      subShift += offset;
    }
  }

  const deltaRad = (subShift / POLAR_RING_BINS) * (Math.PI * 2);
  const changed = bestRawCorr >= 0.28 && Math.abs(deltaRad) >= 0.015;
  return { deltaRad, confidence: bestRawCorr, changed, pixelDiff };
}

function wrapAngleDiffRad(prevRad: number, nextRad: number): number {
  let diff = nextRad - prevRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class SurfacePhysicsEngine {
  private states = new WeakMap<Element, ColliderState>();
  private frostedElements = new Set<HTMLElement>();
  private nextElId = 1;
  private selector: string;
  private customSelector: boolean;
  private classify: (el: Element) => ColliderKind;
  private customClassify: boolean;
  private autoDiscover: boolean;
  private autoDiscoverInteractiveAndWordart: boolean;
  private maxColliders: number;
  private circleRingOutset: number;
  private excludeAncestor: string;

  public colliders: ActiveCollider[] = [];
  public fallingDrops: FallingDropFragment[] = [];
  public iceShards: FallingIceShard[] = [];
  public sloughChunks: SnowSloughChunk[] = [];
  public puffs: DislodgedPuff[] = [];
  private pendingEjectedLeaves: EjectedLeaf[] = [];
  private hasSpinningCollider = false;
  public totalSloughEvents = 0;
  public totalAnimationShedEvents = 0;
  public currentSnowDensityKgM3 = 110;
  private _averageWetness = 0;
  private thermalThawPulse = 0;
  private motion: MotionPhysicsState | null = null;

  public setDeviceMotion(motion: MotionPhysicsState | null): void {
    this.motion = motion;
  }

  public get averageWetness(): number {
    return this._averageWetness;
  }
  public pointer: PointerWakeState = {
    active: false,
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    speed: 0,
    lastMoveAt: 0,
    bursts: [],
  };

  private lastScanAt = 0;
  private lastBoundsSyncAt = 0;
  private lastBoundsScrollX = 0;
  private lastBoundsScrollY = 0;
  private colliderScanMs = 300;
  private occlusionSamples = 6;

  constructor(options: SurfaceColliderOptions = {}) {
    this.customSelector = options.selector !== undefined;
    this.selector = options.selector ?? DEFAULT_COLLIDER_SELECTOR;
    this.customClassify = options.classify !== undefined;
    this.classify = options.classify ?? defaultClassifyElement;
    this.autoDiscover = options.autoDiscover ?? !this.customSelector;
    this.autoDiscoverInteractiveAndWordart = options.autoDiscover !== false;
    this.maxColliders = options.maxColliders ?? 48;
    this.circleRingOutset = options.circleRingOutset ?? 0;
    this.excludeAncestor = options.excludeAncestor ?? '[role="dialog"]';
  }

  public configure(options: SurfaceColliderOptions): void {
    if (options.selector !== undefined) {
      this.customSelector = true;
      this.selector = options.selector;
    } else if (options.autoDiscover !== undefined) {
      this.customSelector = false;
      this.selector = DEFAULT_COLLIDER_SELECTOR;
    }
    if (options.classify !== undefined) {
      this.customClassify = true;
      this.classify = options.classify;
    }
    if (options.autoDiscover !== undefined) {
      this.autoDiscover = options.autoDiscover;
      this.autoDiscoverInteractiveAndWordart = options.autoDiscover;
    } else if (options.selector !== undefined) {
      this.autoDiscover = false;
      this.autoDiscoverInteractiveAndWordart = true;
    }
    if (options.maxColliders !== undefined) this.maxColliders = options.maxColliders;
    if (options.circleRingOutset !== undefined) this.circleRingOutset = options.circleRingOutset;
    if (options.excludeAncestor !== undefined) this.excludeAncestor = options.excludeAncestor;
    this.lastScanAt = 0;
  }

  public setPerformanceConfig(cfg: {
    maxColliders?: number | undefined;
    colliderScanMs?: number | undefined;
    occlusionSamples?: number | undefined;
  }): void {
    if (cfg.maxColliders !== undefined) {
      this.maxColliders = Math.max(2, Math.round(cfg.maxColliders));
    }
    if (cfg.colliderScanMs !== undefined) {
      this.colliderScanMs = Math.max(80, Math.round(cfg.colliderScanMs));
    }
    if (cfg.occlusionSamples !== undefined) {
      this.occlusionSamples = Math.max(1, Math.min(9, Math.round(cfg.occlusionSamples)));
    }
  }

  /** Shift non-fixed collider bounds incrementally on wheel/scroll to avoid forced layout reads. */
  public shiftBoundsByScroll(deltaY: number): void {
    if (!Number.isFinite(deltaY) || deltaY === 0) return;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.fixed) continue;
      col.top -= deltaY;
      col.bottom -= deltaY;
      col.cy -= deltaY;
      if (col.state.kinPrevTop !== undefined) {
        col.state.kinPrevTop -= deltaY;
      }
    }
    this.lastBoundsScrollY += deltaY;
    for (let i = 0; i < this.fallingDrops.length; i++) {
      this.fallingDrops[i]!.y -= deltaY;
    }
    for (let i = 0; i < this.iceShards.length; i++) {
      this.iceShards[i]!.y -= deltaY;
    }
    for (let i = 0; i < this.sloughChunks.length; i++) {
      this.sloughChunks[i]!.y -= deltaY;
    }
    for (let i = 0; i < this.puffs.length; i++) {
      this.puffs[i]!.y -= deltaY;
    }
    computeTopClearances(this.colliders);
  }

  /** Sync non-uniform FFT frost variables across every discovered DOM collider. */
  public syncElementFrost(
    frostPower: 0 | PowerLevel,
    dark: boolean,
    windDeg: number,
    globalSeed: number,
  ): void {
    const activeSet = new Set<HTMLElement>();
    const baseKey =
      frostPower === 0
        ? 'off'
        : `${frostPower}:${dark ? 'd' : 'l'}:${Math.round(windDeg)}:${globalSeed}:av${getFrostAssetsVersion()}`;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (!(col.el instanceof HTMLElement)) continue;
      if (col.el.hasAttribute('data-wfx-temp-frost') || col.el.hasAttribute('data-sensor-frost') || col.el.hasAttribute('data-wfx-no-frost')) continue;
      if (col.kind === 'header' || col.kind === 'circle' || col.kind === 'wordart') continue;
      activeSet.add(col.el);

      const wBucket = Math.round(col.width / 32);
      const hBucket = Math.round(col.height / 32);
      const targetKey = frostPower === 0 ? 'off' : `${baseKey}:${wBucket}x${hBucket}`;
      if (col.state.frostKey === targetKey) continue;
      col.state.frostKey = targetKey;
      if (frostPower === 0) {
        clearElementFrostVariation(col.el);
        col.el.removeAttribute('data-wfx-frosted');
        col.el.removeAttribute('data-wfx-pos-rel');
        this.frostedElements.delete(col.el);
      } else {
        applyElementFrostVariation(col.el, col.state.seed ?? i + 1, frostPower, dark, windDeg, globalSeed, col.width, col.height);

        const hasExplicitSurface =
          col.el.classList.contains('wfx-surface') ||
          col.el.hasAttribute('data-wfx-surface') ||
          col.el.classList.contains('wfx-pill') ||
          col.el.hasAttribute('data-wfx-pill') ||
          col.el.classList.contains('glass-panel') ||
          col.el.classList.contains('card-raised') ||
          col.el.classList.contains('jb-frost-bar');

        const autoSurfaceEligible =
          this.autoDiscover &&
          col.el.tagName !== 'IMG' &&
          col.el.tagName !== 'CANVAS' &&
          ((col.kind === 'rect' && col.width >= 100 && col.height >= 44) ||
            (col.kind === 'pill' && col.width >= 80 && col.height >= 28));

        if (!hasExplicitSurface && col.width >= 64 && col.height >= 26) {
          const isStyledSiteTarget =
            col.el.classList.contains('bg-brand-dark-surface') ||
            col.el.classList.contains('ft-pill') ||
            col.el.classList.contains('ft-nav-panel') ||
            col.el.classList.contains('security-panel') ||
            col.el.classList.contains('wxpill') ||
            col.el.classList.contains('btn-primary') ||
            col.el.classList.contains('btn-secondary') ||
            col.el.classList.contains('btn-call') ||
            autoSurfaceEligible;

          // Skip bare <button> or plain text wrappers unless explicitly styled or qualifying auto-discovered surface
          if (isStyledSiteTarget) {
            const cs = getComputedStyle(col.el);
            const afterContent = getComputedStyle(col.el, '::after').content;
            if (afterContent === 'none' || afterContent === '') {
              col.el.setAttribute('data-wfx-frosted', col.kind === 'pill' ? 'pill' : 'surface');
              this.frostedElements.add(col.el);
              if (cs.position === 'static') {
                col.el.setAttribute('data-wfx-pos-rel', '1');
              }
            }
          }
        }
      }
    }

    // Clear stale frost metadata from elements that became hidden or left the active viewport
    if (this.frostedElements.size > 0) {
      for (const el of Array.from(this.frostedElements)) {
        if (!el.isConnected || !activeSet.has(el)) {
          clearElementFrostVariation(el);
          el.removeAttribute('data-wfx-frosted');
          el.removeAttribute('data-wfx-pos-rel');
          const st = this.states.get(el);
          if (st) st.frostKey = '';
          this.frostedElements.delete(el);
        }
      }
    }
  }

  /**
   * Dislodge snow chunks, powder spindrift, hanging drips, icicles, and settled leaves
   * from a collider when its button/card animates, hovers, scales, or is clicked.
   */
  private dislodgeColliderMaterial(
    col: ActiveCollider,
    opts: {
      strength: number;
      vx?: number;
      vy?: number;
      scaleSign?: number;
      focalX?: number | undefined;
      gentleOnly?: boolean;
    },
  ): void {
    const st = col.state;
    const bins = st.snowBins;
    const gentle = Boolean(opts.gentleOnly);
    const strength = Math.max(0.05, Math.min(1, opts.strength));
    const evVx = Math.max(-240, Math.min(240, opts.vx ?? 0));
    const evVy = Math.max(-220, Math.min(220, opts.vy ?? 0));
    const density = st.snowDensityKgM3 ?? this.currentSnowDensityKgM3;
    const lwc = st.lwc ?? 0;
    let shedAny = false;
    let snowChunksSpawned = false;

    if (col.kind !== 'header' && bins.length > 0) {
      if (gentle) {
        let count = 0;
        for (let b = 0; b < bins.length && count < 2; b++) {
          const d = bins[b] ?? 0;
          if (d < 1.8) continue;
          const isShoulder = b <= 2 || b >= bins.length - 3 || b % 5 === 0;
          if (!isShoulder) continue;
          const cut = Math.min(0.45, d * 0.055);
          bins[b] = Math.max(0, d - cut);
          const relX = (b + 0.5) * st.binWidth;
          const baseY = colliderTopYAt(col, relX) ?? col.top;
          if (this.puffs.length < 78) {
            this.puffs.push({
              x: col.left + relX,
              y: baseY - d * 0.8,
              vx: evVx * 0.35 + (Math.random() - 0.5) * 38,
              vy: Math.min(-14, evVy * 0.35 - 16 - Math.random() * 18),
              r: 0.95 + Math.random() * 1.1,
              age: 0,
              maxAge: 0.36 + Math.random() * 0.22,
              iceBlue: Math.random() > 0.45,
            });
          }
          count++;
          shedAny = true;
        }
      } else {
        const frac = Math.min(0.68, 0.2 + strength * 0.42);
        const focalRel = opts.focalX !== undefined ? opts.focalX - col.left : undefined;
        const radiusPx = Math.max(28, col.width * 0.26);
        const spawnBins: number[] = [];

        for (let b = 0; b < bins.length; b++) {
          const d = bins[b] ?? 0;
          if (d < 0.7) continue;
          const relX = (b + 0.5) * st.binWidth;
          if (focalRel !== undefined) {
            const dist = Math.abs(relX - focalRel);
            if (dist <= radiusPx) {
              const weight = 1 - (dist / radiusPx) * 0.55;
              bins[b] = Math.max(0, d * (1 - frac * weight));
              spawnBins.push(b);
            }
          } else if (Math.abs(opts.scaleSign ?? 0) > 0) {
            const edgeFrac = relX / Math.max(1, col.width);
            if (edgeFrac < 0.32 || edgeFrac > 0.68 || b % 4 === 0) {
              bins[b] = Math.max(0, d * (1 - frac * (edgeFrac < 0.32 || edgeFrac > 0.68 ? 1 : 0.65)));
              spawnBins.push(b);
            }
          } else if (b % 2 === 0 || d > 2.2) {
            bins[b] = Math.max(0, d * (1 - frac * 0.8));
            spawnBins.push(b);
          }
        }

        if (spawnBins.length > 0) {
          shedAny = true;
          snowChunksSpawned = true;
          const chunkCount = Math.min(5, Math.max(2, Math.round(1.5 + strength * 3.5)));
          for (let k = 0; k < chunkCount && this.sloughChunks.length < 52; k++) {
            const bi = spawnBins[Math.floor((k / chunkCount) * spawnBins.length)]!;
            const relX = (bi + 0.5) * st.binWidth;
            const baseY = colliderTopYAt(col, relX) ?? col.top;
            const sideDir = relX >= col.width * 0.5 ? 1 : -1;
            const origD = Math.max(2.6, bins[bi] ?? 3);
            this.sloughChunks.push({
              x: col.left + relX,
              y: baseY - 2,
              vx: sideDir * (22 + Math.random() * 44) + evVx * 0.45,
              vy: -18 - Math.random() * 28 + evVy * 0.3,
              width: Math.max(5.5, Math.min(14, 6 + strength * 7)),
              height: Math.max(2.8, Math.min(7.5, origD * 0.68)),
              rot: (Math.random() - 0.5) * 0.5,
              rotSpeed: sideDir * (2.5 + Math.random() * 4),
              densityKgM3: density,
              lwc,
              alpha: 0.94,
              mode: lwc > 0.03 ? 'wet_slush' : 'slab_fracture',
              sourceEl: col.el,
            });
          }
          const puffCount = Math.min(12, Math.max(4, Math.round(4 + strength * 8)));
          for (let p = 0; p < puffCount && this.puffs.length < 88; p++) {
            const bi = spawnBins[Math.floor(Math.random() * spawnBins.length)]!;
            const relX = (bi + 0.5) * st.binWidth;
            const baseY = colliderTopYAt(col, relX) ?? col.top;
            this.puffs.push({
              x: col.left + relX + (Math.random() - 0.5) * 8,
              y: baseY - 3,
              vx: evVx * 0.35 + (Math.random() - 0.5) * 95,
              vy: -26 - Math.random() * 48 + evVy * 0.25,
              r: 1.0 + Math.random() * 1.4,
              age: 0,
              maxAge: 0.36 + Math.random() * 0.24,
              iceBlue: Math.random() > 0.45,
            });
          }
        }
      }
    }

    if (!gentle) {
      // Shake hanging underside droplets loose
      for (let d = st.drips.length - 1; d >= 0; d--) {
        const drip = st.drips[d]!;
        if (Math.random() > 0.38 + strength * 0.6) continue;
        const relX = col.width * drip.relX;
        const attachY = colliderBottomYAt(col, relX);
        if (attachY !== null && this.fallingDrops.length < 60) {
          this.fallingDrops.push({
            x: col.left + relX,
            y: attachY + drip.radius,
            vx: evVx * 0.3 + (Math.random() - 0.5) * 26,
            vy: Math.max(24, evVy * 0.2 + 28),
            r: Math.max(1.2, drip.radius * 0.78),
            alpha: 0.8,
          });
          shedAny = true;
        }
        st.drips.splice(d, 1);
      }

      if ((st.wetness ?? 0) > 0.2 && strength >= 0.25) {
        const sprayCount = Math.min(3, Math.max(1, Math.round(strength * 2.5)));
        for (let s = 0; s < sprayCount && this.fallingDrops.length < 60; s++) {
          const ax = sampleBottomAttachX(col, opts.focalX);
          const attachY = colliderBottomYAt(col, ax);
          if (attachY !== null) {
            this.fallingDrops.push({
              x: col.left + ax,
              y: attachY + 1,
              vx: evVx * 0.25 + (Math.random() - 0.5) * 32,
              vy: 26 + Math.random() * 24,
              r: 1.15 + Math.random() * 0.5,
              alpha: 0.74,
            });
            shedAny = true;
          }
        }
      }

      // Snap hanging icicles & shake off windward rime crystals
      let snapped = 0;
      const snapLimit = Math.max(1, Math.round(strength * 3));
      for (let k = st.icicles.length - 1; k >= 0 && snapped < snapLimit; k--) {
        const ic = st.icicles[k]!;
        if (ic.length < 3.5) continue;
        const attachY = colliderBottomYAt(col, ic.relX);
        if (attachY !== null && this.iceShards.length < 54) {
          this.iceShards.push({
            x: col.left + ic.relX + ic.lean * 0.5,
            y: attachY + ic.length * 0.5,
            vx: evVx * 0.35 + (Math.random() - 0.5) * 75,
            vy: -12 + Math.random() * 35 + evVy * 0.25,
            rot: 0,
            rotSpeed: (Math.random() - 0.5) * 11,
            len: ic.length * 0.78,
            width: ic.baseWidth * 0.85,
            alpha: 0.92,
          });
          shedAny = true;
          snapped++;
        }
        st.icicles.splice(k, 1);
      }

      if (st.rimeNeedles && st.rimeNeedles.length > 0 && strength >= 0.25) {
        const dropNeedles = Math.min(2, st.rimeNeedles.length);
        for (let r = 0; r < dropNeedles; r++) {
          const rn = st.rimeNeedles.pop();
          if (rn && this.puffs.length < 88) {
            this.puffs.push({
              x: rn.side === -1 ? col.left : col.right,
              y: col.top + col.height * rn.relY,
              vx: rn.side * (24 + Math.random() * 30) + evVx * 0.3,
              vy: -12 - Math.random() * 22,
              r: 1.1,
              age: 0,
              maxAge: 0.35,
              iceBlue: true,
            });
            shedAny = true;
          }
        }
      }

      // Flutter settled leaves/petals off buttons/titles
      let leafFlutters = 0;
      const leafCap = Math.max(1, Math.round(strength * 2));
      for (let l = st.leaves.length - 1; l >= 0 && leafFlutters < leafCap; l--) {
        const lf = st.leaves[l]!;
        const lx = col.left + lf.relX;
        const ly = (colliderTopYAt(col, lf.relX) ?? col.top) - 2;
        st.leaves.splice(l, 1);
        if (this.pendingEjectedLeaves.length < 32) {
          this.pendingEjectedLeaves.push({
            x: lx,
            y: ly - 2,
            vx: evVx * 0.45 + (Math.random() - 0.5) * 90,
            vy: -38 - Math.random() * 44,
            r: lf.size,
            rot: lf.rot,
            rotSpeed: (Math.random() - 0.5) * 7.5,
            colorIdx: lf.colorIdx,
            species: lf.species,
            isPetal: lf.isPetal,
          });
        }
        leafFlutters++;
        shedAny = true;
      }

      if (shedAny) {
        this.totalAnimationShedEvents++;
        if (snowChunksSpawned) this.totalSloughEvents++;
      }
    }
  }

  /**
   * React immediately when the user hovers, clicks, or triggers a CSS transition on a
   * tracked DOM button, link, pill, or wordart title so animation impulses shed snow/drops/leaves.
   */
  public onElementInteraction(
    target: EventTarget | null,
    interaction: 'hover' | 'click' | 'transition',
    clientX?: number,
    clientY?: number,
  ): void {
    if (typeof Element === 'undefined' || !(target instanceof Element)) return;
    if (isWfxUiChrome(target)) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.kind === 'header') continue;
      if (col.el !== target && !col.el.contains(target)) continue;

      col.state.hotTrackUntil = now + 680;
      const fx = clientX ?? col.cx;
      if (interaction === 'click') {
        col.state.animImpulseCooldown = 0;
        this.dislodgeColliderMaterial(col, {
          strength: 0.65,
          vx: (Math.random() - 0.5) * 40,
          vy: -36,
          focalX: fx,
        });
        col.state.animImpulseCooldown = 0.16;
        if (clientX !== undefined && clientY !== undefined) {
          this.triggerBurst(clientX, clientY, 0.85);
        }
      } else if (interaction === 'hover') {
        if ((col.state.animImpulseCooldown ?? 0) <= 0) {
          this.dislodgeColliderMaterial(col, {
            strength: 0.32,
            vx: this.pointer.vx * 0.18,
            vy: -24,
            scaleSign: 1,
            focalX: fx,
          });
          col.state.animImpulseCooldown = 0.24;
        }
      } else if (interaction === 'transition') {
        if ((col.state.animImpulseCooldown ?? 0) <= 0) {
          this.dislodgeColliderMaterial(col, {
            strength: 0.26,
            vx: 0,
            vy: -18,
            scaleSign: 1,
            focalX: fx,
          });
          col.state.animImpulseCooldown = 0.24;
        }
      }
      return;
    }

    if (interaction === 'click' || interaction === 'hover') {
      const targetParent = target.parentElement;
      for (let i = 0; i < this.colliders.length; i++) {
        const col = this.colliders[i]!;
        if (col.kind === 'header') continue;
        const sharesParent = targetParent !== null && col.el.parentElement === targetParent;
        const hitsCoords =
          clientX !== undefined &&
          clientY !== undefined &&
          clientX >= col.left - 8 &&
          clientX <= col.right + 8 &&
          clientY >= col.top - 8 &&
          clientY <= col.bottom + 8;
        if (sharesParent || hitsCoords) {
          col.state.hotTrackUntil = Math.max(col.state.hotTrackUntil ?? 0, now + 6500);
        }
      }
    }
  }

  /**
   * Explicitly override rotational velocity (rad/s) for a collider, triggering tangential
   * centrifugal flinging of accumulated snow, drops, icicles, and leaves.
   */
  public setElementAngularVelocity(el: Element, omegaRadPerSec: number): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.el !== el) continue;
      col.state.angularVelRad = Number.isFinite(omegaRadPerSec) ? omegaRadPerSec : 0;
      col.state.rotSampleAt = now;
      col.state.hotTrackUntil = now + 2000;
      return;
    }
  }

  /** Advance bounds of tracked colliders, detect CSS/keyframe motion, and keep scroll-locked. */
  public syncBounds(force = true, minIntervalMs = 0): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let anyHot = false;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (
        (col.state.hotTrackUntil ?? 0) > now ||
        (col.kind === 'triangle' && Math.abs(col.rotRad ?? 0) > 0.02)
      ) {
        anyHot = true;
        break;
      }
    }
    const curScrollX = typeof window !== 'undefined' ? window.scrollX : this.lastBoundsScrollX;
    const curScrollY = typeof window !== 'undefined' ? window.scrollY : this.lastBoundsScrollY;
    const scrollDeltaX = curScrollX - this.lastBoundsScrollX;
    const scrollDeltaY = curScrollY - this.lastBoundsScrollY;
    this.lastBoundsScrollX = curScrollX;
    this.lastBoundsScrollY = curScrollY;

    if (!force && !anyHot && minIntervalMs > 0 && now - this.lastBoundsSyncAt < minIntervalMs) {
      if (scrollDeltaX !== 0 || scrollDeltaY !== 0) {
        for (let i = 0; i < this.colliders.length; i++) {
          const col = this.colliders[i]!;
          if (col.fixed) continue;
          col.left -= scrollDeltaX;
          col.right -= scrollDeltaX;
          col.top -= scrollDeltaY;
          col.bottom -= scrollDeltaY;
          if (col.cx !== undefined) col.cx -= scrollDeltaX;
          if (col.cy !== undefined) col.cy -= scrollDeltaY;
          if (col.state.kinPrevLeft !== undefined) col.state.kinPrevLeft -= scrollDeltaX;
          if (col.state.kinPrevTop !== undefined) col.state.kinPrevTop -= scrollDeltaY;
        }
      }
      return;
    }
    this.lastBoundsSyncAt = now;

    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      const st = col.state;
      const rect = col.el.getBoundingClientRect();
      const o = col.ringOutset;
      const newLeft = rect.left - o;
      const newTop = rect.top - o;
      const newW = rect.width + o * 2;
      const newH = rect.height + o * 2;

      if (
        st.kinPrevAt !== undefined &&
        st.kinPrevLeft !== undefined &&
        st.kinPrevTop !== undefined &&
        st.kinPrevWidth !== undefined &&
        st.kinPrevHeight !== undefined &&
        rect.width >= 8 &&
        rect.height >= 6 &&
        st.kinPrevWidth >= 8 &&
        st.kinPrevHeight >= 6
      ) {
        const dt = (now - st.kinPrevAt) / 1000;
        if (dt >= 0.004 && dt <= 0.35) {
          const adjPrevLeft = col.fixed ? st.kinPrevLeft : st.kinPrevLeft - scrollDeltaX;
          const adjPrevTop = col.fixed ? st.kinPrevTop : st.kinPrevTop - scrollDeltaY;
          const dx = newLeft + newW * 0.5 - (adjPrevLeft + st.kinPrevWidth * 0.5);
          const dy = newTop + newH * 0.5 - (adjPrevTop + st.kinPrevHeight * 0.5);
          const dw = newW - st.kinPrevWidth;
          const dh = newH - st.kinPrevHeight;

          if (Math.abs(dx) >= 0.4 || Math.abs(dy) >= 0.4 || Math.abs(dw) >= 0.45 || Math.abs(dh) >= 0.45) {
            const vx = dx / dt;
            const vy = dy / dt;
            const scaleVel = (Math.abs(dw) + Math.abs(dh)) / dt;
            const motionSpeed = Math.hypot(vx, vy) + scaleVel * 0.9;
            st.kinVx = vx;
            st.kinVy = vy;

            if (motionSpeed >= 26 && (st.animImpulseCooldown ?? 0) <= 0 && col.kind !== 'header') {
              this.dislodgeColliderMaterial(col, {
                strength: Math.min(1, 0.24 + motionSpeed / 170),
                vx,
                vy,
                scaleSign: Math.sign(dw + dh),
              });
              st.animImpulseCooldown = 0.22;
            } else if (motionSpeed >= 6.5 && (st.idlePulseCooldown ?? 0) <= 0 && col.kind !== 'header') {
              this.dislodgeColliderMaterial(col, {
                strength: 0.08,
                vx,
                vy,
                scaleSign: Math.sign(dw + dh),
                gentleOnly: true,
              });
              st.idlePulseCooldown = 1.35;
            }
          }
        }
      }

      col.left = newLeft;
      col.top = newTop;
      col.width = newW;
      col.height = newH;
      col.right = rect.right + o;
      col.bottom = rect.bottom + o;
      col.radius = Math.min(col.width, col.height) * 0.5;
      col.cx = col.left + col.width * 0.5;
      col.cy = col.top + col.height * 0.5;

      if (col.kind === 'triangle') {
        const nextRot = readElementRotationRad(col.el, col.kind);
        const prevRot = col.rotRad ?? 0;
        col.rotRad = nextRot;
        if (Math.abs(nextRot - prevRot) > 0.02) {
          st.hotTrackUntil = now + 800;
        }
        if (Math.abs(nextRot) > 0.08 && (st.animImpulseCooldown ?? 0) <= 0) {
          this.dislodgeColliderMaterial(col, {
            strength: Math.min(0.45, Math.abs(nextRot) * 0.6),
            vx: -Math.sign(nextRot) * 40,
            vy: -12,
            gentleOnly: true,
          });
          st.animImpulseCooldown = 0.28;
        }
      }

      st.kinPrevLeft = newLeft;
      st.kinPrevTop = newTop;
      st.kinPrevWidth = newW;
      st.kinPrevHeight = newH;
      st.kinPrevAt = now;
    }
    computeTopClearances(this.colliders);
  }

  /** Discover visible DOM elements that participate in precipitation collisions. */
  public refreshColliders(W: number, H: number, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastScanAt < this.colliderScanMs) {
      return;
    }
    this.lastScanAt = now;

    interface RawCandidateMeta {
      explicit: boolean;
      fromCustomSelector: boolean;
    }
    const candidateMap = new Map<Element, RawCandidateMeta>();
    const selectorNodes = document.querySelectorAll(this.selector);
    for (let i = 0; i < selectorNodes.length; i++) {
      const el = selectorNodes[i]!;
      candidateMap.set(el, {
        explicit: this.customSelector || isExplicitColliderAttr(el),
        fromCustomSelector: true,
      });
    }

    if (this.autoDiscoverInteractiveAndWordart) {
      const waNodes = document.querySelectorAll(WORDART_DISCOVER_SELECTOR);
      const waLimit = Math.min(waNodes.length, 90);
      for (let i = 0; i < waLimit; i++) {
        const el = waNodes[i]!;
        if (!candidateMap.has(el)) {
          candidateMap.set(el, { explicit: isExplicitColliderAttr(el), fromCustomSelector: false });
        }
      }
      const btnNodes = document.querySelectorAll(INTERACTIVE_BUTTON_SELECTOR);
      const btnLimit = Math.min(btnNodes.length, 120);
      for (let i = 0; i < btnLimit; i++) {
        const el = btnNodes[i]!;
        if (!candidateMap.has(el)) {
          candidateMap.set(el, { explicit: isExplicitColliderAttr(el), fromCustomSelector: false });
        }
      }
    }

    if (this.autoDiscover) {
      const autoNodes = document.querySelectorAll(AUTO_DISCOVER_SELECTOR);
      const limit = Math.min(autoNodes.length, 260);
      for (let i = 0; i < limit; i++) {
        const el = autoNodes[i]!;
        if (!candidateMap.has(el)) {
          candidateMap.set(el, { explicit: isExplicitColliderAttr(el), fromCustomSelector: false });
        }
      }
      if (candidateMap.size < 260) {
        const containers = document.querySelectorAll('main div, section div, .main div, .screen div');
        const cLimit = Math.min(containers.length, 60);
        for (let i = 0; i < cLimit && candidateMap.size < 260; i++) {
          const box = containers[i]!;
          if (isWfxUiChrome(box)) continue;
          const bcs = getComputedStyle(box);
          if (bcs.display !== 'flex' && bcs.display !== 'grid' && bcs.display !== 'inline-flex') continue;
          const bRect = box.getBoundingClientRect();
          if (bRect.bottom < -120 || bRect.top > H + 120) continue;
          const kids = box.children;
          for (let k = 0; k < kids.length && candidateMap.size < 260; k++) {
            const child = kids[k]!;
            if (!candidateMap.has(child)) {
              candidateMap.set(child, { explicit: isExplicitColliderAttr(child), fromCustomSelector: false });
            }
          }
        }
      }
    }

    const visCache = new Map<Element, { hidden: boolean; clip: ClipBounds | null }>();
    interface CandidateEntry {
      el: Element;
      explicit: boolean;
      kind: ColliderKind;
      fixed: boolean;
      borderRadius: number;
      borderBottomRadius: number;
      ringOutset: number;
      zOrder: number;
      left: number;
      top: number;
      width: number;
      height: number;
      right: number;
      bottom: number;
      area: number;
      triangle?: TriangleColliderShape | undefined;
      rotRad?: number | undefined;
      wordart?: WordartContourProfile | undefined;
    }
    const candidates: CandidateEntry[] = [];

    for (const [el, meta] of candidateMap) {
      if (this.excludeAncestor && el.closest(this.excludeAncestor)) continue;
      if (el.hasAttribute('data-wfx-ignore') || isWfxUiChrome(el)) continue;
      if (!meta.explicit && SKIP_AUTO_TAGS.has(el.tagName)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < 22 || rect.height < 12) continue;
      if (rect.bottom < -360 || rect.top > H + 360) continue;
      if (rect.right < 0 || rect.left > W) continue;

      const cs = getComputedStyle(el);
      const explicitKind = getExplicitColliderKind(el);
      const triShape =
        !explicitKind || explicitKind === 'triangle'
          ? detectSvgTriangleShape(el, rect) ??
            (explicitKind === 'triangle'
              ? { topLeftFrac: 0.04, topRightFrac: 0.96, topYFrac: 0, tipXFrac: 0.5, tipYFrac: 1 }
              : null)
          : null;
      const wordartOk =
        !triShape &&
        (explicitKind === 'wordart' || (!explicitKind && isWordartCandidate(el, rect, cs)));
      const fixed = isFixedOrSticky(el);
      const zOrder = parseElementZOrder(el, cs);
      const tl = parseCssBorderRadiusPx(cs.borderTopLeftRadius, rect.width, rect.height);
      const tr = parseCssBorderRadiusPx(cs.borderTopRightRadius, rect.width, rect.height) || tl;
      const bl = parseCssBorderRadiusPx(cs.borderBottomLeftRadius, rect.width, rect.height) || tl;
      const br = parseCssBorderRadiusPx(cs.borderBottomRightRadius, rect.width, rect.height) || tr;

      const kind: ColliderKind = explicitKind
        ? explicitKind
        : triShape
          ? 'triangle'
          : wordartOk
            ? 'wordart'
            : this.customClassify && meta.fromCustomSelector
              ? this.classify(el)
              : classifyElementGeometry({
                  tagName: el.tagName,
                  width: rect.width,
                  height: rect.height,
                  top: rect.top,
                  viewportWidth: W,
                  fixed,
                  borderTopLeftRadius: tl,
                  borderTopRightRadius: tr,
                  borderBottomLeftRadius: bl,
                  borderBottomRightRadius: br,
                  role: el.getAttribute('role'),
                  explicitKind: null,
                });

      // Skip full-viewport page containers / backgrounds
      if (kind !== 'header' && rect.width >= W * 0.92 && rect.height >= H * 0.65) continue;

      const explicit = meta.explicit || kind === 'wordart' || kind === 'triangle';
      if (!explicit && (rect.width < 32 || !hasVisualSurfaceStyle({
        tagName: el.tagName,
        backgroundColor: cs.backgroundColor,
        backgroundImage: cs.backgroundImage,
        backgroundClip: (cs as unknown as { backgroundClip?: string }).backgroundClip,
        webkitBackgroundClip: (cs as unknown as { webkitBackgroundClip?: string }).webkitBackgroundClip,
        borderTopWidth: cs.borderTopWidth,
        borderTopStyle: cs.borderTopStyle,
        borderTopColor: cs.borderTopColor,
        boxShadow: cs.boxShadow,
        backdropFilter: cs.backdropFilter,
        webkitBackdropFilter: (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter,
        zIndex: cs.zIndex,
        naturalWidth: el instanceof HTMLImageElement ? el.naturalWidth : undefined,
      }))) {
        continue;
      }

      if (!isElementVisibleAndUnclipped(el, rect, W, H, kind, visCache)) continue;
      if (kind !== 'header' && !isTopEdgeExposed(el, rect, cs, W, H, this.occlusionSamples, kind === 'wordart' || kind === 'triangle')) {
        continue;
      }

      const customOutset = el.getAttribute('data-wfx-ring-outset');
      let ringOutset = 0;
      if (kind === 'wordart' || kind === 'triangle') {
        ringOutset = 0;
      } else if (customOutset !== null) {
        ringOutset = Number.parseFloat(customOutset) || 0;
      } else if (kind === 'circle') {
        const solidRing = detectSolidOuterRingSpreadPx(cs.boxShadow);
        const canvasInset =
          typeof HTMLCanvasElement !== 'undefined' && el instanceof HTMLCanvasElement
            ? measureCanvasOpaqueInsetPx(el, rect)
            : 0;
        ringOutset = this.circleRingOutset + solidRing - canvasInset;
      }
      const effW = Math.max(12, rect.width + ringOutset * 2);
      const effH = Math.max(12, rect.height + ringOutset * 2);
      const borderRadius = Math.min(effH * 0.5, effW * 0.5, tl);
      const borderBottomRadius = Math.min(effH * 0.5, effW * 0.5, bl);

      let wordartProfile: WordartContourProfile | undefined;
      if (kind === 'wordart') {
        const extracted = extractWordartContour(el, effW, effH, BIN_WIDTH);
        if (!extracted || extracted.solidBins.length < 2) continue;
        wordartProfile = extracted;
      }

      candidates.push({
        el,
        explicit: meta.explicit,
        kind,
        fixed,
        borderRadius,
        borderBottomRadius,
        ringOutset,
        zOrder,
        left: rect.left - ringOutset,
        top: rect.top - ringOutset,
        width: effW,
        height: effH,
        right: rect.right + ringOutset,
        bottom: rect.bottom + ringOutset,
        area: effW * effH,
        triangle: triShape ?? undefined,
        rotRad: kind === 'triangle' ? readElementRotationRad(el, kind) : undefined,
        wordart: wordartProfile,
      });
    }

    // Prune nested / shadowed duplicates among discovered candidates
    const headers = candidates.filter((c) => c.kind === 'header');
    const rectCards = candidates.filter((c) => c.kind === 'rect');
    const kept: CandidateEntry[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]!;
      let drop = false;

      if (!c.explicit && c.kind !== 'header') {
        for (let h = 0; h < headers.length; h++) {
          if (headers[h]!.el.contains(c.el)) {
            drop = true;
            break;
          }
        }
        if (!drop && c.kind !== 'wordart') {
          for (let r = 0; r < rectCards.length; r++) {
            const rc = rectCards[r]!;
            if (rc.el !== c.el && rc.el.contains(c.el) && (c.height < 48 || c.width < rc.width * 0.85)) {
              drop = true;
              break;
            }
          }
        }
      }
      if (drop) continue;

      // Resolve near-identical container/child pairs that share the same top catching edge
      for (let j = 0; j < candidates.length; j++) {
        if (i === j) continue;
        const o = candidates[j]!;
        if (o.kind === 'header' || c.kind === 'header') continue;
        if (!o.el.contains(c.el)) continue;
        const overlapX = Math.min(c.right, o.right) - Math.max(c.left, o.left);
        const minW = Math.min(c.width, o.width);
        if (overlapX > minW * 0.72 && Math.abs(c.top - o.top) <= 10) {
          // Keep explicit over implicit, keep circle/triangle/inner wordart over wrapper, otherwise keep outer surface
          const preferInner =
            (c.explicit && !o.explicit) ||
            (c.kind === 'circle' && o.kind !== 'circle') ||
            c.kind === 'triangle' ||
            c.kind === 'wordart';
          if (!preferInner) {
            drop = true;
            break;
          }
        }
      }
      if (!drop) kept.push(c);
    }

    if (kept.length > this.maxColliders) {
      kept.sort((a, b) => {
        const aScore =
          (a.explicit ? 1_000_000 : 0) +
          (a.kind === 'header' ? 500_000 : a.kind === 'triangle' ? 360_000 : a.kind === 'wordart' ? 320_000 : a.kind === 'circle' ? 250_000 : 0) +
          a.area;
        const bScore =
          (b.explicit ? 1_000_000 : 0) +
          (b.kind === 'header' ? 500_000 : b.kind === 'triangle' ? 360_000 : b.kind === 'wordart' ? 320_000 : b.kind === 'circle' ? 250_000 : 0) +
          b.area;
        return bScore - aScore;
      });
      kept.length = this.maxColliders;
    }

    const next: ActiveCollider[] = [];
    for (let i = 0; i < kept.length; i++) {
      const c = kept[i]!;
      let state = this.states.get(c.el);
      if (!state) {
        state = createColliderState(c.width, this.nextElId++);
        this.states.set(c.el, state);
      } else if (Math.abs(state.lastWidth - c.width) > 6) {
        const needed = Math.max(4, Math.ceil(c.width / BIN_WIDTH));
        const resized = new Float32Array(needed);
        const limit = Math.min(needed, state.snowBins.length);
        for (let k = 0; k < limit; k++) resized[k] = state.snowBins[k]!;
        state.snowBins = resized;
        state.lastWidth = c.width;
      }

      next.push({
        el: c.el,
        kind: c.kind,
        fixed: c.fixed,
        borderRadius: c.borderRadius,
        borderBottomRadius: c.borderBottomRadius,
        ringOutset: c.ringOutset,
        zOrder: c.zOrder,
        left: c.left,
        top: c.top,
        width: c.width,
        height: c.height,
        right: c.right,
        bottom: c.bottom,
        radius: Math.min(c.width, c.height) * 0.5,
        cx: c.left + c.width * 0.5,
        cy: c.top + c.height * 0.5,
        triangle: c.triangle,
        rotRad: c.rotRad,
        wordart: c.wordart,
        state,
      });
    }

    computeTopClearances(next);
    this.colliders = next;
  }

  public onPointerMove(x: number, y: number): void {
    const now = performance.now();
    const dt = Math.max(0.008, Math.min(0.08, (now - (this.pointer.lastMoveAt || now)) / 1000));
    const rawVx = this.pointer.active ? (x - this.pointer.x) / dt : 0;
    const rawVy = this.pointer.active ? (y - this.pointer.y) / dt : 0;
    this.pointer.vx = this.pointer.vx * 0.45 + Math.max(-2400, Math.min(2400, rawVx)) * 0.55;
    this.pointer.vy = this.pointer.vy * 0.45 + Math.max(-2400, Math.min(2400, rawVy)) * 0.55;
    this.pointer.speed = Math.hypot(this.pointer.vx, this.pointer.vy);
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.active = true;
    this.pointer.lastMoveAt = now;

    if (this.pointer.speed > 60 && this.colliders.length > 0) {
      this.carveSnowAtPointer(x, y, this.pointer.vx);
    }
  }

  private carveSnowAtPointer(x: number, y: number, vx: number): void {
    const dir = vx >= 0 ? 1 : -1;
    for (let c = 0; c < this.colliders.length; c++) {
      const col = this.colliders[c]!;
      if (col.kind === 'header' || x < col.left - 8 || x > col.right + 8) continue;
      if (y < col.top - 26 || y > col.bottom + 8) continue;
      const bins = col.state.snowBins;
      const bw = Math.max(1, col.state.binWidth);
      const centerBin = Math.floor((x - col.left) / bw);
      if (centerBin < 0 || centerBin >= bins.length) continue;
      const topY = colliderTopYAt(col, x - col.left) ?? col.top;
      const depthAtPtr = bins[centerBin] ?? 0;
      if (depthAtPtr < 1.2 || y < topY - depthAtPtr - 14 || y > topY + 14) continue;

      let carved = 0;
      for (let k = -2; k <= 2; k++) {
        const idx = centerBin + k;
        if (idx < 0 || idx >= bins.length) continue;
        const cur = bins[idx] ?? 0;
        if (cur < 0.8) continue;
        const cut = cur * (0.28 - Math.abs(k) * 0.06);
        bins[idx] = Math.max(0, cur - cut);
        const pushIdx = idx + dir * 2;
        if (pushIdx >= 0 && pushIdx < bins.length) {
          bins[pushIdx] = Math.min(18, (bins[pushIdx] ?? 0) + cut * 0.6);
        }
        carved += cut;
      }
      if (carved > 0.45 && this.sloughChunks.length < 88) {
        this.sloughChunks.push({
          x,
          y: topY - 2,
          vx: vx * 0.25 + (Math.random() - 0.5) * 35,
          vy: -42 - Math.random() * 28,
          width: 5.5,
          height: 3.5,
          rot: (Math.random() - 0.5) * 0.5,
          rotSpeed: dir * 3.5,
          densityKgM3: col.state.snowDensityKgM3 ?? 110,
          lwc: col.state.lwc ?? 0,
          alpha: 0.9,
          mode: 'slab_fracture',
          sourceEl: col.el,
        });
      }
      break;
    }
  }

  public onPointerLeave(): void {
    this.pointer.active = false;
    this.pointer.vx = 0;
    this.pointer.vy = 0;
    this.pointer.speed = 0;
  }

  public triggerBurst(x: number, y: number, strength = 1): void {
    if (this.pointer.bursts.length < 6) {
      this.pointer.bursts.push({ x, y, age: 0, maxAge: 0.42, strength });
    }
  }

  /**
   * Spike basal liquid water content briefly across loaded snow colliders to induce
   * a realistic warm-thaw cornice & Mohr-Coulomb wet-snow slough cascade.
   */
  public triggerThermalSlough(): void {
    this.thermalThawPulse = 3.5;
    for (let c = 0; c < this.colliders.length; c++) {
      const st = this.colliders[c]!.state;
      st.sloughCooldown = 0;
      st.lwc = Math.max(st.lwc ?? 0, 0.075);
    }
  }

  /**
   * Apply aerodynamic swirl + click radial shockwave to any free airborne particle.
   */
  public applyAirForce(p: { x: number; y: number }, dt: number, massScale = 1): { dvx: number; dvy: number } {
    let dvx = 0;
    let dvy = 0;
    const ptr = this.pointer;
    if (ptr.active && ptr.speed > 18) {
      const dx = p.x - ptr.x;
      const dy = p.y - ptr.y;
      const distSq = dx * dx + dy * dy;
      const radius = 125;
      if (distSq < radius * radius && distSq > 1) {
        const dist = Math.sqrt(distSq);
        const falloff = (1 - dist / radius) * (1 - dist / radius);
        const pushStrength = Math.min(1.6, ptr.speed / 520) * falloff * massScale;
        dvx += (ptr.vx * 0.52 + (dx / dist) * 140) * pushStrength * dt * 5.2;
        dvy += (ptr.vy * 0.42 + (dy / dist) * 110) * pushStrength * dt * 5.2;
      }
    }
    for (let i = 0; i < ptr.bursts.length; i++) {
      const b = ptr.bursts[i]!;
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const dist = Math.hypot(dx, dy);
      const waveR = 30 + (b.age / b.maxAge) * 190;
      if (dist < waveR && dist > 1) {
        const force = (1 - b.age / b.maxAge) * (1 - dist / waveR) * 580 * b.strength * massScale;
        dvx += (dx / dist) * force * dt;
        dvy += (dy / dist) * force * dt - 80 * dt;
      }
    }
    if (this.hasSpinningCollider) {
      for (let i = 0; i < this.colliders.length; i++) {
        const col = this.colliders[i]!;
        if (col.kind === 'header') continue;
        const omega = col.state.angularVelRad ?? 0;
        const effR = col.kind === 'circle' ? col.radius : Math.min(col.width, col.height) * 0.5;
        const rimSpeed = Math.abs(omega) * effR;
        if (rimSpeed < 80) continue;
        const rx = p.x - col.cx;
        const ry = p.y - col.cy;
        const dist = Math.hypot(rx, ry);
        const outerBound = effR + 78;
        if (dist >= effR * 0.65 && dist <= outerBound && dist > 1) {
          const band = Math.max(0, 1 - Math.abs(dist - effR) / 78);
          const sign = Math.sign(omega);
          const tx = (-ry / dist) * sign;
          const ty = (rx / dist) * sign;
          const nx = rx / dist;
          const ny = ry / dist;
          const swirl = Math.min(460, rimSpeed * 0.45) * band * band * massScale;
          dvx += (tx * 0.85 + nx * 0.35) * swirl * dt * 2.2;
          dvy += (ty * 0.85 + ny * 0.35) * swirl * dt * 2.2;
        }
      }
    }
    return { dvx, dvy };
  }

  /**
   * Deposit a falling snowflake onto the collider under (x, y) if intersecting top cap.
   * Returns true if the snowflake was captured by a surface and should respawn above.
   */
  public tryDepositSnowflake(
    x: number,
    y: number,
    r: number,
    power: PowerLevel,
    iceBlue: boolean,
  ): boolean {
    const globalMax = 9 + power * 4.2;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.kind === 'header') continue;
      if (x < col.left + 2 || x > col.right - 2) continue;
      const relX = x - col.left;
      const surfY = colliderTopYAt(col, relX);
      if (surfY === null) continue;
      const omega = col.state.angularVelRad ?? 0;
      const effR = col.kind === 'circle' ? col.radius : Math.min(col.width, col.height) * 0.5;
      const rimSpeed = Math.abs(omega) * effR;
      if (rimSpeed >= 75) {
        const rx = x - col.cx;
        const ry = surfY - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const sign = Math.sign(omega) || 1;
        const tx = (-ry / rLen) * sign;
        const ty = (rx / rLen) * sign;
        const nx = rx / rLen;
        const ny = ry / rLen;
        const launch = Math.min(440, 95 + Math.sqrt(rimSpeed) * 9);
        for (let p = 0; p < 2 && this.puffs.length < 130; p++) {
          this.puffs.push({
            x,
            y: surfY - 1,
            vx: (tx * 0.85 + nx * 0.32) * launch * (0.75 + Math.random() * 0.4),
            vy: (ty * 0.85 + ny * 0.32) * launch * (0.75 + Math.random() * 0.4) - 18,
            r: 1.0 + Math.random() * 1.3,
            age: 0,
            maxAge: 0.36 + Math.random() * 0.22,
            iceBlue,
          });
        }
        if (Math.random() < 0.18 && this.sloughChunks.length < 80) {
          this.sloughChunks.push({
            x,
            y: surfY - 1,
            vx: (tx * 0.82 + nx * 0.35) * launch * 0.72,
            vy: (ty * 0.82 + ny * 0.35) * launch * 0.72 - 14,
            width: 5.5 + Math.random() * 3.5,
            height: 2.6 + Math.random() * 1.4,
            rot: (Math.random() - 0.5) * 0.4,
            rotSpeed: sign * (4 + Math.random() * 6),
            densityKgM3: col.state.snowDensityKgM3 ?? this.currentSnowDensityKgM3,
            lwc: col.state.lwc ?? 0,
            alpha: 0.92,
            mode: 'dry_spindrift',
            sourceEl: col.el,
          });
        }
        return true;
      }
      const bin = Math.min(col.state.snowBins.length - 1, Math.max(0, Math.floor(relX / col.state.binWidth)));
      const curDepth = col.state.snowBins[bin] ?? 0;
      const ridgeTop = surfY - curDepth;
      if (y >= ridgeTop - 2.5 && y <= surfY + 11) {
        const cap = maxSnowDepthAtBin(col, bin, globalMax);
        const add = (1.1 + r * 0.55) * (0.65 + power * 0.22);
        const nextVal = Math.min(cap, curDepth + add);
        col.state.snowBins[bin] = nextVal;
        if (bin > 0) {
          col.state.snowBins[bin - 1] = Math.min(
            maxSnowDepthAtBin(col, bin - 1, globalMax),
            (col.state.snowBins[bin - 1] ?? 0) + add * 0.45,
          );
        }
        if (bin + 1 < col.state.snowBins.length) {
          col.state.snowBins[bin + 1] = Math.min(
            maxSnowDepthAtBin(col, bin + 1, globalMax),
            (col.state.snowBins[bin + 1] ?? 0) + add * 0.45,
          );
        }
        if (Math.random() < 0.14 && this.puffs.length < 48) {
          this.puffs.push({
            x,
            y: ridgeTop,
            vx: (Math.random() - 0.5) * 18,
            vy: -12 - Math.random() * 14,
            r: 0.9 + Math.random() * 0.9,
            age: 0,
            maxAge: 0.3,
            iceBlue,
          });
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Check whether a falling raindrop/hailstone strikes a DOM surface top ledge.
   * Returns `{ hitY, col }` if hit, or `null`.
   */
  public tryCollideDrop(x: number, y: number, prevY: number, isFreezing: boolean): { hitY: number; col: ActiveCollider } | null {
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.kind === 'header') continue;
      if (x < col.left + 4 || x > col.right - 4) continue;
      const topY = colliderTopYAt(col, x - col.left);
      if (topY === null) continue;
      if (prevY <= topY + 2 && y >= topY - 1 && y <= topY + 18) {
        const omega = col.state.angularVelRad ?? 0;
        const effR = col.kind === 'circle' ? col.radius : Math.min(col.width, col.height) * 0.5;
        const rimSpeed = Math.abs(omega) * effR;
        if (rimSpeed >= 75) {
          const rx = x - col.cx;
          const ry = topY - col.cy;
          const rLen = Math.max(12, Math.hypot(rx, ry));
          const sign = Math.sign(omega) || 1;
          const tx = (-ry / rLen) * sign;
          const ty = (rx / rLen) * sign;
          const nx = rx / rLen;
          const ny = ry / rLen;
          const spray = Math.min(400, 90 + Math.sqrt(rimSpeed) * 8);
          for (let s = 0; s < 2 && this.fallingDrops.length < 72; s++) {
            this.fallingDrops.push({
              x,
              y: topY,
              vx: (tx * 0.8 + nx * 0.35) * spray * (0.7 + Math.random() * 0.45),
              vy: (ty * 0.8 + ny * 0.35) * spray * (0.7 + Math.random() * 0.45) - 16,
              r: 1.15 + Math.random() * 0.55,
              alpha: 0.82,
            });
          }
          return { hitY: topY, col };
        }
        if (col.state.drips.length < 6 && Math.random() < 0.22) {
          const ax = sampleBottomAttachX(col, x);
          col.state.drips.push({
            relX: ax / Math.max(1, col.width),
            radius: 1.0,
            maxRadius: 2.3 + Math.random() * 1.4,
            shimmerPhase: Math.random() * Math.PI * 2,
          });
        }
        if (isFreezing && col.state.icicles.length < Math.min(12, Math.floor(col.width / 26)) && Math.random() < 0.08) {
          col.state.icicles.push({
            relX: sampleBottomAttachX(col, x),
            length: 2.5,
            targetLength: 10 + Math.random() * 16,
            baseWidth: 2.8 + Math.random() * 2.4,
            glintPhase: Math.random() * Math.PI * 2,
            lean: (Math.random() - 0.35) * 1.4,
          });
        }
        return { hitY: topY, col };
      }
    }
    return null;
  }

  /**
   * Try settling a windblown leaf/petal gently on top of a horizontal DOM surface.
   */
  public trySettleLeaf(x: number, y: number, r: number, colorIdx: number, isPetal: boolean): boolean {
    if (Math.random() > 0.35) return false;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.kind === 'header' || col.kind === 'circle') continue;
      if (Math.abs(col.state.angularVelRad ?? 0) * Math.min(col.width, col.height) * 0.5 >= 45) continue;
      if (x < col.left + 8 || x > col.right - 8) continue;
      const topY = colliderTopYAt(col, x - col.left);
      if (topY === null) continue;
      if (Math.abs(y - topY) < 7 && col.state.leaves.length < 5) {
        col.state.leaves.push({
          relX: Math.max(6, Math.min(col.width - 8, x - col.left)),
          rot: (Math.random() - 0.5) * 0.85,
          colorIdx,
          species: pickLeafSpecies(Math.floor(x * 13 + y * 7 + colorIdx), isPetal),
          size: Math.max(3.6, r * 1.15),
          flutterPhase: Math.random() * Math.PI * 2,
          isPetal,
        });
        return true;
      }
    }
    return false;
  }

  /**
   * Check whether a falling particle at (x, y) is in the precipitation shadow cast by an
   * overhead DOM collider given wind slant dx/dy.
   */
  public isInPrecipShadow(x: number, y: number, slantDxPerDy: number): boolean {
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i]!;
      if (col.kind === 'header' || col.kind === 'circle') continue;
      if (y <= col.bottom || y > col.bottom + 92) continue;
      const dy = y - col.bottom;
      const projX = x - dy * slantDxPerDy;
      if (projX >= col.left + 8 && projX <= col.right - 8) {
        if (col.kind === 'wordart' && colliderTopYAt(col, projX - col.left) === null) {
          continue;
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Advance surface accumulation relaxation, melting, underside drips, icicle growth,
   * and mouse carving / leaf-scattering interactions. Populates `releasedLeavesOut`.
   */
  public step(
    dt: number,
    condition: WeatherCondition,
    power: PowerLevel,
    season: Season,
    windMph: number,
    releasedLeavesOut: EjectedLeaf[],
    env: SurfaceStepEnv = {},
  ): void {
    const now = performance.now();
    this.hasSpinningCollider = false;
    while (this.pendingEjectedLeaves.length > 0 && releasedLeavesOut.length < 24) {
      const nextLeaf = this.pendingEjectedLeaves.shift();
      if (nextLeaf) releasedLeavesOut.push(nextLeaf);
    }
    this.pendingEjectedLeaves.length = 0;

    if (this.pointer.active && now - this.pointer.lastMoveAt > 65) {
      this.pointer.vx *= 0.82;
      this.pointer.vy *= 0.82;
      this.pointer.speed = Math.hypot(this.pointer.vx, this.pointer.vy);
    }

    for (let b = this.pointer.bursts.length - 1; b >= 0; b--) {
      const burst = this.pointer.bursts[b]!;
      burst.age += dt;
      if (burst.age >= burst.maxAge) this.pointer.bursts.splice(b, 1);
    }

    const tempF = env.tempF ?? (condition === 'frost' ? 24 : condition === 'snow' ? 27 : condition === 'freezing_rain' ? 29 : 48);
    const motionVec = resolveMotionPhysics(this.motion);
    const gX = motionVec.gx;
    const gY = motionVec.gy;
    const iX = motionVec.ix;
    const iY = motionVec.iy;
    const tempC = fahrenheitToCelsius(tempF);
    const rhPct = env.humidity ?? 70;
    const intensity = Math.max(0.05, Math.min(1, env.intensity ?? power * 0.25));
    const isSnowing = condition === 'snow' || condition === 'sleet';
    const isIcy = condition === 'freezing_rain' || condition === 'sleet' || (condition === 'frost' && power >= 3);
    const isWet = condition === 'rain' || condition === 'freezing_rain' || condition === 'storm';
    const rainOnSnow = condition === 'rain' || condition === 'storm' || condition === 'freezing_rain';
    const globalMax = 4 + intensity * 20;
    const shortwave = env.shortwaveWm2 ?? (env.isDay ? 220 * (1 - (env.cloudCoverPct ?? 30) / 140) : 0);
    const precipMmH = env.precipMmH ?? (rainOnSnow ? 2.5 + intensity * 10 : 0);
    const windDirRad = ((env.windDirectionDeg ?? 285) * Math.PI) / 180;
    // Windward edge side (-1 = left edge exposed to wind, +1 = right edge exposed)
    const windwardSide: -1 | 1 = Math.sin(windDirRad) >= 0 ? 1 : -1;
    const isRimeCondition =
      condition === 'freezing_fog' || (condition === 'frost' && tempC <= -2 && windMph >= 8);

    if (this.thermalThawPulse > 0) {
      this.thermalThawPulse = Math.max(0, this.thermalThawPulse - dt);
    }
    const baseRho = freshSnowDensityKgM3(tempC);
    const envLwc = estimateLiquidWaterContent(tempC, rainOnSnow, env.isDay ? 0.45 : 0);
    const makkonen = makkonenFreezingFraction(tempC, windMph, rainOnSnow ? 2.5 + intensity * 6 : 0.8);
    const evap = computeEvaporationRate(tempC, rhPct, windMph, shortwave, 0.24);
    this.currentSnowDensityKgM3 = baseRho;

    const vw = typeof window !== 'undefined' ? Math.max(1, window.innerWidth) : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    let wetnessSum = 0;
    let wetnessCount = 0;

    for (let c = 0; c < this.colliders.length; c++) {
      const col = this.colliders[c]!;
      const st = col.state;
      const bins = st.snowBins;
      if ((st.sloughCooldown ?? 0) > 0) {
        st.sloughCooldown = Math.max(0, (st.sloughCooldown ?? 0) - dt);
      }
      if ((st.animImpulseCooldown ?? 0) > 0) {
        st.animImpulseCooldown = Math.max(0, (st.animImpulseCooldown ?? 0) - dt);
      }
      if ((st.idlePulseCooldown ?? 0) > 0) {
        st.idlePulseCooldown = Math.max(0, (st.idlePulseCooldown ?? 0) - dt);
      }
      if ((st.spinFlingCooldown ?? 0) > 0) {
        st.spinFlingCooldown = Math.max(0, (st.spinFlingCooldown ?? 0) - dt);
      }

      if (col.kind !== 'header') {
        const omega = this.sampleColliderAngularVelocity(col, now);
        const effR = col.kind === 'circle' ? col.radius : Math.max(24, Math.min(col.width, col.height) * 0.5);
        const rimSpeed = Math.abs(omega) * effR;
        if (rimSpeed >= 40) {
          this.hasSpinningCollider = true;
          this.applyCentrifugalFling(col, dt, omega, effR, rimSpeed, releasedLeavesOut);
        }
      }

      // Surface wetness hysteresis (wets under precipitation/heavy condensation, dries via Penman/Dalton)
      let wet = st.wetness ?? 0;
      if (isWet) {
        wet = Math.min(1, wet + dt * (0.14 + intensity * 0.22));
      } else if (rhPct >= 90 && tempF > 36) {
        wet = Math.min(0.65, wet + dt * 0.03);
      } else if (wet > 0) {
        wet = Math.max(0, wet - evap.dryingRatePerSec * dt * 1.4);
      }
      st.wetness = wet;
      wetnessSum += wet;
      wetnessCount++;

      // Pollen surface dusting hysteresis
      let pollen = st.pollenDust ?? 0;
      if (env.aerosolRegime === 'pollen') {
        pollen = Math.min(1, pollen + dt * (0.04 + intensity * 0.06));
      } else if (isWet) {
        pollen = Math.max(0, pollen - dt * 0.35);
      } else if (pollen > 0) {
        pollen = Math.max(0, pollen - dt * (0.02 + windMph * 0.004));
      }
      st.pollenDust = pollen;

      const prevRho = st.snowDensityKgM3 ?? baseRho;
      const freshBlend = isSnowing ? Math.min(0.06, dt * Math.max(0.05, intensity) * 0.08) : 0;
      st.snowDensityKgM3 = freshBlend > 0 ? prevRho * (1 - freshBlend) + baseRho * freshBlend : prevRho;
      const targetLwc = Math.min(0.14, envLwc + (this.thermalThawPulse > 0 ? 0.065 : 0));
      st.lwc = (st.lwc ?? 0) * 0.92 + targetLwc * 0.08;
      st.sinterAgeSec = isSnowing ? Math.min(45, (st.sinterAgeSec ?? 2) + dt * 0.6) : (st.sinterAgeSec ?? 2) + dt;

      let totalDepth = 0;
      for (let i = 0; i < bins.length; i++) totalDepth += bins[i] ?? 0;
      const avgDepth = bins.length > 0 ? totalDepth / bins.length : 0;

      const energy = stepSnowpackEnergy({
        depthPx: avgDepth,
        lwc: st.lwc ?? 0,
        densityKgM3: st.snowDensityKgM3 ?? baseRho,
        crustStrength: st.crustStrength ?? 0,
        albedo: st.albedo ?? 0.84,
        tempC,
        rhPct,
        windMph,
        shortwaveWm2: shortwave,
        rainMmH: precipMmH,
        isSnowing,
        dt,
      });
      st.snowDensityKgM3 = energy.nextDensityKgM3;
      st.crustStrength = energy.nextCrustStrength;
      st.albedo = energy.nextAlbedo;
      if (!isSnowing) {
        st.lwc = energy.nextLwc;
      }
      const colEffR = col.kind === 'circle' ? col.radius : Math.min(col.width, col.height) * 0.5;
      const isActivelySpinning = Math.abs(st.angularVelRad ?? 0) * colEffR >= 45;
      if (!isActivelySpinning && energy.compactionSettlementPx > 0.001 && avgDepth > 0.8) {
        const settleFactor = Math.max(0.92, 1 - energy.compactionSettlementPx / Math.max(1.5, avgDepth));
        for (let i = 0; i < bins.length; i++) {
          if ((bins[i] ?? 0) > 0) bins[i] = bins[i]! * settleFactor;
        }
      }

      if (isSnowing && col.kind !== 'header' && !isActivelySpinning) {
        const rate = dt * (condition === 'snow' ? 0.18 + intensity * 2.1 : 0.1 + intensity * 0.95);
        for (let i = 0; i < bins.length; i++) {
          const cap = maxSnowDepthAtBin(col, i, globalMax);
          if (cap <= 0) {
            bins[i] = 0;
            continue;
          }
          if ((bins[i] ?? 0) < cap * 0.92) {
            bins[i] = Math.min(cap, (bins[i] ?? 0) + rate * (0.7 + Math.sin(i * 0.9 + now * 0.002) * 0.3));
          }
        }
      } else {
        const lossPx =
          condition === 'heat'
            ? Math.max(energy.meltPx, dt * 4.5)
            : energy.meltPx + energy.sublimationPx;
        if (lossPx > 0) {
          for (let i = 0; i < bins.length; i++) {
            if ((bins[i] ?? 0) > 0) bins[i] = Math.max(0, (bins[i] ?? 0) - lossPx);
          }
        }
      }

      // Directional windward rime needles during freezing fog or cold windy frost
      if (!st.rimeNeedles) st.rimeNeedles = [];
      if (isRimeCondition && col.kind !== 'header' && col.kind !== 'circle') {
        const maxRime = Math.min(10, Math.floor(col.height / 14));
        if (st.rimeNeedles.length < maxRime && Math.random() < dt * (0.8 + intensity * 1.4)) {
          st.rimeNeedles.push({
            relY: 0.12 + Math.random() * 0.76,
            length: 1.5,
            targetLength: 5 + Math.random() * (6 + power * 2.8),
            width: 1.4 + Math.random() * 1.3,
            side: windwardSide,
          });
        }
        for (let r = 0; r < st.rimeNeedles.length; r++) {
          const rn = st.rimeNeedles[r]!;
          if (rn.length < rn.targetLength) {
            rn.length = Math.min(rn.targetLength, rn.length + dt * (1.8 + intensity * 2.4));
          }
        }
      } else if (st.rimeNeedles.length > 0) {
        const rimeDecay = tempC > 0 ? dt * 3.2 : dt * 0.35;
        for (let r = st.rimeNeedles.length - 1; r >= 0; r--) {
          st.rimeNeedles[r]!.length -= rimeDecay;
          if (st.rimeNeedles[r]!.length <= 0.4) st.rimeNeedles.splice(r, 1);
        }
      }

      for (let i = 0; i < bins.length - 1; i++) {
        if (col.kind === 'wordart' && col.wordart) {
          const t0 = col.wordart.topProfile[i] ?? -1;
          const t1 = col.wordart.topProfile[i + 1] ?? -1;
          if (t0 < 0 || t1 < 0 || Math.abs(t0 - t1) > 7) continue;
        }
        const diff = (bins[i] ?? 0) - (bins[i + 1] ?? 0);
        if (Math.abs(diff) > 1.25) {
          const move = diff * Math.min(0.32, dt * 6.5);
          bins[i] = (bins[i] ?? 0) - move;
          bins[i + 1] = (bins[i + 1] ?? 0) + move;
        }
      }

      // Weather-coupled Coulomb static/kinetic slip & grip across DOM surface snow
      const snowFric = computeMaterialFriction({
        material: 'snow',
        tempC,
        rhPct,
        lwc: st.lwc ?? 0,
        densityKgM3: st.snowDensityKgM3 ?? baseRho,
        crustStrength: st.crustStrength ?? 0,
        wetness: st.wetness ?? 0,
      });
      const slipAccelMs2 = motionVec.active
        ? computeCoulombSlipAccelMs2(gX, gY, iX * 0.9, snowFric, Math.sign(st.snowSlideVel ?? 0))
        : 0;
      if (slipAccelMs2 === 0 && Math.abs(st.snowSlideVel ?? 0) < 6) {
        st.snowSlideVel = 0;
      } else {
        let nextSlide = ((st.snowSlideVel ?? 0) + slipAccelMs2 * 115 * dt) * Math.exp(-dt * (2.2 + snowFric.muKinetic * 2.4));
        if ((st.snowSlideVel ?? 0) !== 0 && nextSlide * (st.snowSlideVel ?? 0) < 0 && slipAccelMs2 === 0) {
          nextSlide = 0;
        }
        st.snowSlideVel = Math.max(-480, Math.min(480, nextSlide));
      }

      const slideVel = st.snowSlideVel ?? 0;
      if (col.kind !== 'header' && Math.abs(slideVel) > 1 && bins.length >= 2) {
        const dir = slideVel > 0 ? 1 : -1;
        const totalShiftBins = (Math.abs(slideVel) * dt) / Math.max(1, st.binWidth);
        const subSteps = Math.max(1, Math.min(6, Math.ceil(totalShiftBins / 0.42)));
        const fracPerStep = Math.min(0.44, totalShiftBins / subSteps);
        const start = dir > 0 ? bins.length - 1 : 0;
        const end = dir > 0 ? -1 : bins.length;
        const edgeRelX = dir > 0 ? col.width - 2 : 2;
        const edgeX = col.left + edgeRelX;
        const edgeY = (colliderTopYAt(col, edgeRelX) ?? col.top) - 2;
        let emittedThisStep = 0;
        const pushLedgeSpill = (mass: number, sx: number, sy: number, baseW: number): void => {
          if (mass <= 0) return;
          st.edgeSpillAccum = (st.edgeSpillAccum ?? 0) + mass;
          while ((st.edgeSpillAccum ?? 0) >= 0.95 && emittedThisStep < 3 && this.sloughChunks.length < 88) {
            st.edgeSpillAccum = (st.edgeSpillAccum ?? 0) - 0.95;
            emittedThisStep++;
            this.sloughChunks.push({
              x: sx,
              y: sy,
              vx: slideVel * 0.65 + gX * 65,
              vy: gY * 65,
              width: baseW,
              height: Math.min(7.5, Math.max(3.6, 3.2 + Math.min(mass, 3.5))),
              rot: (Math.random() - 0.5) * 0.4,
              rotSpeed: dir * 3.1,
              densityKgM3: st.snowDensityKgM3 ?? baseRho,
              lwc: st.lwc ?? 0,
              alpha: 0.94,
              mode: 'slab_fracture',
              sourceEl: col.el,
            });
          }
          if ((st.edgeSpillAccum ?? 0) > 4) {
            st.edgeSpillAccum = 4;
          }
        };

        for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
          for (let i = start; i !== end; i -= dir) {
            const cur = bins[i] ?? 0;
            if (cur <= 0.15) continue;
            if (col.kind === 'wordart' && col.wordart && i + dir >= 0 && i + dir < bins.length) {
              const t0 = col.wordart.topProfile[i] ?? -1;
              const t1 = col.wordart.topProfile[i + dir] ?? -1;
              if (t0 < 0 || t1 < 0 || Math.abs(t0 - t1) > 9) {
                // Gap between letters: accumulate & spill snow chunk off shoulder
                const move = cur * fracPerStep;
                bins[i] = cur - move;
                const sx = col.left + (i + 0.5) * st.binWidth;
                const sy = (colliderTopYAt(col, (i + 0.5) * st.binWidth) ?? col.top) - 2;
                pushLedgeSpill(move, sx, sy, 6);
                continue;
              }
            }
            const next = i + dir;
            const move = cur * fracPerStep;
            bins[i] = cur - move;
            if (next >= 0 && next < bins.length) {
              const cap = maxSnowDepthAtBin(col, next, globalMax);
              const room = Math.max(0, cap - (bins[next] ?? 0));
              const keep = Math.min(move, room);
              bins[next] = (bins[next] ?? 0) + keep;
              const overflow = move - keep;
              if (overflow > 0) {
                pushLedgeSpill(overflow, edgeX, edgeY, 6);
              }
            } else {
              pushLedgeSpill(move, edgeX, edgeY, 7);
            }
          }
        }
      }

      // Inversion: when gravity points upward away from surface (gy < -0.15), loose snow detaches
      if (col.kind !== 'header' && motionVec.active && gY < -0.15 && ((st.crustStrength ?? 0) < 0.35 || gY < -0.55)) {
        const dropFrac = Math.min(0.65, dt * (Math.abs(gY) * 2.8 + motionVec.shakeG * 0.9));
        for (let i = 0; i < bins.length; i += 2) {
          const cur = bins[i] ?? 0;
          if (cur <= 0.8) continue;
          const cut = cur * dropFrac;
          bins[i] = Math.max(0, cur - cut);
          if (cut > 0.35 && this.sloughChunks.length < 88 && Math.random() < 0.45) {
            const relX = (i + 0.5) * st.binWidth;
            const sy = colliderTopYAt(col, relX) ?? col.top;
            this.sloughChunks.push({
              x: col.left + relX,
              y: sy - cur * 0.5,
              vx: gX * 65 + (Math.random() - 0.5) * 30,
              vy: gY * 65,
              width: Math.max(5, st.binWidth * 1.4),
              height: Math.min(7, 2.5 + cut),
              rot: (Math.random() - 0.5) * 0.5,
              rotSpeed: (Math.random() - 0.5) * 4,
              densityKgM3: st.snowDensityKgM3 ?? baseRho,
              lwc: st.lwc ?? 0,
              alpha: 0.92,
              mode: 'slab_fracture',
              sourceEl: col.el,
            });
          }
        }
      }

      // Mohr-Coulomb snow / cornice shear failure & wind saltation sloughing
      const motionTiltRad = motionVec.active ? Math.min(Math.PI * 0.45, Math.abs(motionVec.gAngle) * 0.85) : 0;
      const effectiveWindMph = windMph + (motionVec.active ? motionVec.shakeG * 18 : 0);
      const minBinsForSlough = col.kind === 'wordart' ? 4 : 6;
      const minPeakForSlough = col.kind === 'wordart' ? 2.4 : 3.2;
      if (col.kind !== 'header' && bins.length >= minBinsForSlough && (st.sloughCooldown ?? 0) <= 0 && this.sloughChunks.length < 44) {
        let peakIdx = 0;
        let peakDepth = 0;
        let maxLocalSlopeRad = 0;
        for (let i = 1; i < bins.length - 1; i++) {
          const d = bins[i] ?? 0;
          if (d <= 2.0) continue;
          const prevD = bins[i - 1] ?? 0;
          const nextD = bins[i + 1] ?? 0;
          const relX = (i + 0.5) * st.binWidth;
          // Combine snow-height gradient + collider/letter shoulder inclination + mobile tilt
          let shoulderTilt = 0.14;
          if (col.kind === 'wordart' && col.wordart) {
            const topOff = col.wordart.topProfile[i] ?? -1;
            if (topOff < 0) continue;
            shoulderTilt = Math.atan(Math.min(1.8, Math.abs(col.wordart.slopeProfile[i] ?? 0.35))) * 0.85;
          } else if (col.kind === 'circle') {
            shoulderTilt = Math.asin(Math.min(0.95, Math.abs(relX - col.radius) / Math.max(1, col.radius)));
          } else if (relX < 18 || relX > col.width - 18) {
            shoulderTilt = 0.48;
          }
          const gradSlope = Math.atan2(Math.max(Math.abs(d - prevD), Math.abs(d - nextD)), st.binWidth * 0.72);
          const effectiveSlope = Math.min(Math.PI * 0.47, gradSlope * 0.62 + shoulderTilt + motionTiltRad);
          if (d * effectiveSlope > peakDepth * maxLocalSlopeRad) {
            peakDepth = d;
            peakIdx = i;
            maxLocalSlopeRad = effectiveSlope;
          }
        }

        if (peakDepth >= minPeakForSlough) {
          const isOverhang = peakDepth > globalMax * 0.72 || maxLocalSlopeRad > 0.58;
          const res = evaluateMohrCoulombSlough({
            depthPx: peakDepth,
            slopeRad: maxLocalSlopeRad,
            densityKgM3: st.snowDensityKgM3 ?? baseRho,
            lwc: st.lwc ?? 0,
            sinterAgeSec: st.sinterAgeSec ?? 4,
            windMph: effectiveWindMph,
            isOverhang,
            crustStrength: st.crustStrength ?? 0,
          });

          if (res.shouldSlough) {
            const halfSpan = res.mode === 'dry_spindrift' ? 1 : res.mode === 'slab_fracture' ? 2 : 3;
            const lo = Math.max(0, peakIdx - halfSpan);
            const hi = Math.min(bins.length - 1, peakIdx + halfSpan);
            let removedArea = 0;
            for (let j = lo; j <= hi; j++) {
              const curD = bins[j] ?? 0;
              const cut = curD * res.releaseFraction;
              bins[j] = Math.max(0, curD - cut);
              removedArea += cut * st.binWidth;
            }
            const chunkX = col.left + (peakIdx + 0.5) * st.binWidth;
            const chunkBaseY = colliderTopYAt(col, (peakIdx + 0.5) * st.binWidth) ?? col.top;

            if (res.mode === 'dry_spindrift') {
              for (let p = 0; p < 4 && this.puffs.length < 76; p++) {
                this.puffs.push({
                  x: chunkX + (Math.random() - 0.5) * 8,
                  y: chunkBaseY - peakDepth * 0.75,
                  vx: Math.max(28, windMph * 4.5) + (Math.random() - 0.3) * 35,
                  vy: -12 - Math.random() * 24,
                  r: 1.0 + Math.random() * 1.4,
                  age: 0,
                  maxAge: 0.45 + Math.random() * 0.3,
                  iceBlue: Math.random() > 0.4,
                });
              }
            } else if (removedArea > 6) {
              const sideDir =
                (peakIdx + 0.5) * st.binWidth >= col.width * 0.5 ? 1 : -1;
              this.sloughChunks.push({
                x: chunkX,
                y: chunkBaseY - peakDepth * 0.4,
                vx: sideDir * (18 + Math.random() * 24) + windMph * 1.1,
                vy: -8 + Math.random() * 14,
                width: Math.max(6, Math.min(18, (hi - lo + 1) * st.binWidth * 0.85)),
                height: Math.max(3.2, Math.min(9.5, peakDepth * res.releaseFraction * 0.78)),
                rot: (Math.random() - 0.5) * 0.35,
                rotSpeed: sideDir * (1.8 + Math.random() * 2.8),
                densityKgM3: st.snowDensityKgM3 ?? baseRho,
                lwc: st.lwc ?? 0,
                alpha: 0.94,
                mode: res.mode,
                sourceEl: col.el,
              });
              this.totalSloughEvents++;
              if (res.mode === 'wet_slush' && this.fallingDrops.length < 52) {
                this.fallingDrops.push({
                  x: chunkX,
                  y: chunkBaseY,
                  vx: sideDir * 12,
                  vy: 24,
                  r: 1.4,
                  alpha: 0.78,
                });
              }
            }
            st.sloughCooldown = res.mode === 'dry_spindrift' ? 0.35 : 0.95;
          }
        }
      }

      if (this.pointer.active && this.pointer.speed > 24 && col.kind !== 'header') {
        const px = this.pointer.x;
        const py = this.pointer.y;
        if (px >= col.left - 24 && px <= col.right + 24 && py >= col.top - 26 && py <= col.bottom + 14) {
          const centerRel = px - col.left;
          const brushR = 26 + Math.min(22, this.pointer.speed * 0.025);
          const startBin = Math.max(0, Math.floor((centerRel - brushR) / st.binWidth));
          const endBin = Math.min(bins.length - 1, Math.ceil((centerRel + brushR) / st.binWidth));
          for (let i = startBin; i <= endBin; i++) {
            const bx = col.left + (i + 0.5) * st.binWidth;
            const topY = colliderTopYAt(col, bx - col.left);
            if (topY === null) continue;
            const cur = bins[i] ?? 0;
            if (cur <= 0.2) continue;
            const dist = Math.hypot(bx - px, topY - cur * 0.5 - py);
            if (dist < brushR) {
              const carv = (1 - dist / brushR) * cur * 0.72;
              bins[i] = Math.max(0, cur - carv);
              if (carv > 0.7 && this.puffs.length < 72 && Math.random() < 0.45) {
                this.puffs.push({
                  x: bx,
                  y: topY - cur * 0.6,
                  vx: this.pointer.vx * 0.35 + (Math.random() - 0.5) * 90,
                  vy: Math.min(-25, this.pointer.vy * 0.25 - 40 - Math.random() * 55),
                  r: 1.1 + Math.random() * 1.4,
                  age: 0,
                  maxAge: 0.48 + Math.random() * 0.25,
                  iceBlue: Math.random() > 0.5,
                });
              }
            }
          }
        }
      }

      for (let b = 0; b < this.pointer.bursts.length; b++) {
        const burst = this.pointer.bursts[b]!;
        if (burst.age < 0.08 && col.kind !== 'header') {
          if (burst.x >= col.left - 90 && burst.x <= col.right + 90 && Math.abs(burst.y - col.top) < 90) {
            for (let i = 0; i < bins.length; i++) {
              const bx = col.left + (i + 0.5) * st.binWidth;
              const d = Math.hypot(bx - burst.x, col.top - burst.y);
              if (d < 85 && (bins[i] ?? 0) > 0.4) {
                bins[i] = Math.max(0, (bins[i] ?? 0) * (0.35 + (d / 85) * 0.65));
              }
            }
          }
        }
      }

      const meltDripping = avgDepth > 1.6 && (tempC > 0.2 || this.thermalThawPulse > 0 || col.kind === 'wordart');
      if ((isWet || (meltDripping && avgDepth > 2.2)) && st.drips.length < 4 && Math.random() < dt * ((isWet ? 0.55 : 0.22) + power * 0.35)) {
        const ax = sampleBottomAttachX(col);
        st.drips.push({
          relX: ax / Math.max(1, col.width),
          radius: 0.9,
          maxRadius: 2.2 + Math.random() * 1.4,
          shimmerPhase: Math.random() * Math.PI * 2,
        });
      }
      const filmFric = computeMaterialFriction({
        material: 'water',
        tempC,
        rhPct,
        wetness: st.wetness ?? (isWet ? 0.6 : 0.2),
        isSurfaceFilm: true,
      });
      const dripLatAccel = motionVec.active ? computeCoulombSlipAccelMs2(gX, gY, iX, filmFric, 0) : 0;
      for (let d = st.drips.length - 1; d >= 0; d--) {
        const drip = st.drips[d]!;
        drip.shimmerPhase += dt * 4;
        if (motionVec.active && dripLatAccel !== 0) {
          drip.relX = Math.max(0.03, Math.min(0.97, drip.relX + (dripLatAccel * 8.5 * dt) / Math.max(24, col.width)));
        }
        const relX = col.width * drip.relX;
        const dropX = col.left + relX;
        const attachY = colliderBottomYAt(col, relX);
        if (attachY === null) {
          st.drips.splice(d, 1);
          continue;
        }
        const dropY = attachY + drip.radius;
        const wipedByMouse =
          this.pointer.active &&
          this.pointer.speed > 45 &&
          Math.hypot(dropX - this.pointer.x, dropY - this.pointer.y) < 34;

        const effGMs2 = 9.80665 * Math.hypot(gX + iX, gY + iY);
        const bondDetach = motionVec.active && shouldPendantDropDetach(drip.radius * 1.5, effGMs2);
        const invertedDetach = motionVec.active && gY < -0.15;

        drip.radius += dt * (isWet ? 0.55 + power * 0.28 : -0.8);
        if (drip.radius >= drip.maxRadius || wipedByMouse || bondDetach || invertedDetach) {
          if (this.fallingDrops.length < 48) {
            this.fallingDrops.push({
              x: dropX,
              y: dropY,
              vx: wipedByMouse ? this.pointer.vx * 0.18 : gX * 38 + iX * 120,
              vy: wipedByMouse ? Math.max(40, this.pointer.vy * 0.15) : gY * 38 + iY * 120,
              r: Math.max(1.2, drip.radius * 0.72),
              alpha: 0.75,
            });
          }
          st.drips.splice(d, 1);
        } else if (drip.radius < 0.35) {
          st.drips.splice(d, 1);
        }
      }

      if (isIcy) {
        const maxIcicles = col.kind === 'header' ? Math.min(20, Math.floor(col.width / 52)) : Math.min(10, Math.floor(col.width / 24));
        if (st.icicles.length < maxIcicles && Math.random() < dt * (0.45 + power * 0.55)) {
          st.icicles.push({
            relX: sampleBottomAttachX(col),
            length: 3,
            targetLength: (col.kind === 'header' ? 12 : 9) + Math.random() * (6 + power * 3.5),
            baseWidth: 2.6 + Math.random() * 2.2,
            glintPhase: Math.random() * Math.PI * 2,
            lean: Math.min(2.6, windMph * 0.035) + (Math.random() - 0.5) * 0.8,
          });
        }
      }

      for (let k = st.icicles.length - 1; k >= 0; k--) {
        const ic = st.icicles[k]!;
        const attachY = colliderBottomYAt(col, ic.relX);
        if (attachY === null) {
          st.icicles.splice(k, 1);
          continue;
        }
        const ix = col.left + ic.relX;
        const midY = attachY + ic.length * 0.5;
        const swiped =
          this.pointer.active &&
          this.pointer.speed > 140 &&
          Math.hypot(ix - this.pointer.x, midY - this.pointer.y) < 32;
        const burstSnap = this.pointer.bursts.some(
          (b) => b.age < 0.08 && Math.hypot(ix - b.x, midY - b.y) < 75,
        );
        const latMs2 = motionVec.active ? Math.abs(gX * 9.80665 + iX * 9.80665) : 0;
        const flexuralSnap =
          latMs2 > 0.5 &&
          ic.length >= 4 &&
          shouldIcicleSnap(ic.length, Math.max(1.3, ic.baseWidth * 0.5), latMs2);
        if (swiped || burstSnap || flexuralSnap) {
          if (ic.length >= 4 && this.iceShards.length < 48) {
            this.iceShards.push({
              x: ix + ic.lean * 0.5,
              y: midY,
              vx: swiped
                ? this.pointer.vx * 0.28 + (Math.random() - 0.5) * 80
                : flexuralSnap
                  ? gX * 70 + iX * 160 + (Math.random() - 0.5) * 40
                  : (Math.random() - 0.5) * 140,
              vy: swiped
                ? Math.max(25, this.pointer.vy * 0.2)
                : flexuralSnap
                  ? gY * 55 + iY * 140
                  : -40 + Math.random() * 60,
              rot: 0,
              rotSpeed: (Math.random() - 0.5) * 12,
              len: ic.length * 0.72,
              width: ic.baseWidth * 0.85,
              alpha: 0.92,
            });
          }
          st.icicles.splice(k, 1);
          continue;
        }
        if (isIcy) {
          ic.glintPhase += dt * 1.8;
          if (ic.length < ic.targetLength) {
            ic.length = Math.min(ic.targetLength, ic.length + dt * (1.2 + power * 0.75 * makkonen.icicleGrowthRate));
          } else if (
            ic.length >= 9 &&
            (makkonen.basalDetachmentRisk > 0.38 || this.thermalThawPulse > 0) &&
            Math.random() < dt * (0.16 * makkonen.basalDetachmentRisk + (this.thermalThawPulse > 0 ? 0.35 : 0)) &&
            this.iceShards.length < 48
          ) {
            // Thermal basal detachment drops intact icicle shard under thaw/warmth
            this.iceShards.push({
              x: ix + ic.lean * 0.4,
              y: midY,
              vx: (Math.random() - 0.5) * 18,
              vy: 20,
              rot: ic.lean * 0.05,
              rotSpeed: (Math.random() - 0.5) * 5.5,
              len: ic.length * 0.85,
              width: ic.baseWidth * 0.9,
              alpha: 0.92,
            });
            st.icicles.splice(k, 1);
            continue;
          } else if (ic.length >= 10 && Math.random() < dt * 0.14 * makkonen.dripFraction && this.fallingDrops.length < 48) {
            this.fallingDrops.push({
              x: ix + ic.lean,
              y: attachY + ic.length,
              vx: 0,
              vy: 28,
              r: 1.25,
              alpha: 0.8,
            });
          }
        } else {
          ic.length -= dt * 3.8;
          if (ic.length <= 0.6) st.icicles.splice(k, 1);
        }
      }

      const leafFric = computeMaterialFriction({
        material: 'leaves',
        tempC,
        rhPct,
        wetness: st.wetness ?? (rhPct >= 80 ? 0.65 : 0.12),
      });
      const leafSlipAccel = motionVec.active ? computeCoulombSlipAccelMs2(gX, gY, iX, leafFric, 0) : 0;
      for (let l = st.leaves.length - 1; l >= 0; l--) {
        const lf = st.leaves[l]!;
        lf.flutterPhase += dt * (2.5 + windMph * 0.12);
        if (motionVec.active && leafSlipAccel !== 0) {
          lf.relX += leafSlipAccel * 14 * dt;
        }
        const lx = col.left + lf.relX;
        const ly = (colliderTopYAt(col, lf.relX) ?? col.top) + 0.9;
        const nearMouse =
          this.pointer.active && this.pointer.speed > 32 && Math.hypot(lx - this.pointer.x, ly - this.pointer.y) < 42;
        const gustLift = (windMph > 26 || (condition === 'wind' && power >= 3)) && Math.random() < dt * 0.32;
        const motionLift =
          motionVec.active &&
          (motionVec.shakeG > 0.75 ||
            Math.abs(leafSlipAccel) > 1.2 ||
            gY < -0.15 ||
            lf.relX < -4 ||
            lf.relX > col.width + 4) &&
          (Math.random() < dt * Math.max(1.4, Math.abs(leafSlipAccel) * 0.8) || gY < -0.15 || lf.relX < -4 || lf.relX > col.width + 4);
        const burstNear = this.pointer.bursts.some(
          (b) => b.age < 0.1 && Math.hypot(lx - b.x, ly - b.y) < 120,
        );
        if (nearMouse || gustLift || motionLift || burstNear || (condition !== 'wind' && season !== 'fall' && season !== 'spring')) {
          st.leaves.splice(l, 1);
          if ((nearMouse || gustLift || motionLift || burstNear) && releasedLeavesOut.length < 24) {
            releasedLeavesOut.push({
              x: lx,
              y: ly - 3,
              vx: nearMouse
                ? this.pointer.vx * 0.35 + (Math.random() - 0.3) * 80
                : motionLift
                  ? gX * 180 + iX * 260 + (Math.random() - 0.5) * 60
                  : 120 + windMph * 4,
              vy: nearMouse ? Math.min(-45, this.pointer.vy * 0.25 - 45) : motionLift ? gY * 140 + iY * 180 - 25 : -35 - Math.random() * 40,
              r: lf.size,
              rot: lf.rot,
              rotSpeed: (Math.random() - 0.5) * 6.5,
              colorIdx: lf.colorIdx,
              species: lf.species,
              isPetal: lf.isPetal,
            });
          }
        }
      }
    }

    this._averageWetness = wetnessCount > 0 ? Number((wetnessSum / wetnessCount).toFixed(3)) : 0;

    const gDropAx = (gX + iX) * 880;
    const gDropAy = (gY + iY) * 880;

    for (let i = this.fallingDrops.length - 1; i >= 0; i--) {
      const f = this.fallingDrops[i]!;
      const prevY = f.y;
      f.vx += gDropAx * dt;
      f.vy += gDropAy * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.alpha -= dt * 0.45;
      if (f.vy > 60 && gY > 0.15 && this.tryCollideDrop(f.x, f.y, prevY, false)) {
        if (this.puffs.length < 64) {
          this.puffs.push({
            x: f.x,
            y: f.y - 1,
            vx: (Math.random() - 0.5) * 45,
            vy: -28 - Math.random() * 20,
            r: 1.0,
            age: 0,
            maxAge: 0.25,
            iceBlue: true,
          });
        }
        this.fallingDrops.splice(i, 1);
        continue;
      }
      if (f.y > vh + 12) {
        env.onBasinDeposit?.({
          kind: 'rain',
          xNorm: Math.max(0.01, Math.min(0.99, f.x / vw)),
          mass: 0.35,
          velocityY: f.vy,
          radius: f.r,
        });
        this.fallingDrops.splice(i, 1);
      } else if (f.alpha <= 0.05 || f.y < -36 || f.x < -36 || f.x > vw + 36) {
        this.fallingDrops.splice(i, 1);
      }
    }

    const gShardAx = (gX + iX) * 920;
    const gShardAy = (gY + iY) * 920;

    for (let i = this.iceShards.length - 1; i >= 0; i--) {
      const sh = this.iceShards[i]!;
      const prevY = sh.y;
      sh.vx += gShardAx * dt;
      sh.vy += gShardAy * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.rot += sh.rotSpeed * dt;
      sh.alpha -= dt * 0.35;
      if (sh.vy > 80 && gY > 0.15 && this.tryCollideDrop(sh.x, sh.y, prevY, false)) {
        sh.vy = -Math.abs(sh.vy) * 0.28;
        sh.vx += (Math.random() - 0.5) * 90;
        sh.len *= 0.65;
        if (sh.len < 2.5) {
          this.iceShards.splice(i, 1);
          continue;
        }
      }
      if (sh.y > vh + 24) {
        env.onBasinDeposit?.({
          kind: 'shard',
          xNorm: Math.max(0.01, Math.min(0.99, sh.x / vw)),
          mass: 0.85,
          velocityY: sh.vy,
          radius: Math.max(1.8, sh.width * 0.75),
        });
        this.iceShards.splice(i, 1);
      } else if (sh.alpha <= 0.05 || sh.y < -36 || sh.x < -36 || sh.x > vw + 36) {
        this.iceShards.splice(i, 1);
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.puffs.splice(i, 1);
        continue;
      }
      p.vx += (gX + iX) * 190 * dt;
      p.vy += (gY + iY) * 190 * dt;
      p.vx *= 0.96;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    const gChunkAx = (gX + iX) * 680;
    const gChunkAy = (gY + iY) * 680;

    // Advance sloughed snow slabs & check cascading impact onto lower ledges
    for (let i = this.sloughChunks.length - 1; i >= 0; i--) {
      const ch = this.sloughChunks[i]!;
      const prevY = ch.y;
      ch.vx += gChunkAx * dt;
      ch.vy += gChunkAy * dt;
      ch.vx *= 0.992;
      ch.x += ch.vx * dt;
      ch.y += ch.vy * dt;
      ch.rot += ch.rotSpeed * dt;

      let landed = false;
      for (let c = 0; c < this.colliders.length; c++) {
        const col = this.colliders[c]!;
        if (col.el === ch.sourceEl || col.kind === 'header') continue;
        if (ch.x < col.left + 4 || ch.x > col.right - 4) continue;
        const topY = colliderTopYAt(col, ch.x - col.left);
        if (topY === null) continue;
        if (prevY <= topY + 2 && ch.y >= topY - 2 && ch.y <= topY + 20) {
          const hitBin = Math.min(
            col.state.snowBins.length - 1,
            Math.max(0, Math.floor((ch.x - col.left) / col.state.binWidth)),
          );
          const transfer = ch.height * 0.45;
          for (let b = Math.max(0, hitBin - 1); b <= Math.min(col.state.snowBins.length - 1, hitBin + 1); b++) {
            const cap = maxSnowDepthAtBin(col, b, globalMax);
            col.state.snowBins[b] = Math.min(cap, (col.state.snowBins[b] ?? 0) + transfer * (b === hitBin ? 1 : 0.6));
          }
          for (let p = 0; p < 5 && this.puffs.length < 80; p++) {
            this.puffs.push({
              x: ch.x + (Math.random() - 0.5) * 12,
              y: topY - 1,
              vx: ch.vx * 0.25 + (Math.random() - 0.5) * 85,
              vy: -25 - Math.random() * 45,
              r: 1.2 + Math.random() * 1.5,
              age: 0,
              maxAge: 0.35 + Math.random() * 0.22,
              iceBlue: ch.lwc > 0.02,
            });
          }
          landed = true;
          break;
        }
      }
      if (!landed && ch.y > vh + 24) {
        env.onBasinDeposit?.({
          kind: 'slough',
          xNorm: Math.max(0.01, Math.min(0.99, ch.x / vw)),
          mass: Math.max(0.8, (ch.width * ch.height) / 40),
          velocityY: ch.vy,
          radius: Math.max(2, ch.height * 0.4),
        });
        this.sloughChunks.splice(i, 1);
      } else if (landed || ch.y < -36 || ch.x < -48 || ch.x > vw + 48) {
        this.sloughChunks.splice(i, 1);
      }
    }
  }

  /**
   * Render snow ridges, hanging icicles, underside drips, settled leaves,
   * and dislodged snow puffs onto either the document-locked surface canvas or fixed canvas.
   */
  public render(
    ctx: CanvasRenderingContext2D,
    isDark: boolean,
    originX = 0,
    originY = 0,
    targetLayer: 'document' | 'fixed' | 'all' = 'all',
  ): void {
    ctx.save();
    ctx.translate(-originX, -originY);

    for (let c = 0; c < this.colliders.length; c++) {
      const col = this.colliders[c]!;
      if (targetLayer === 'document' && col.fixed) continue;
      if (targetLayer === 'fixed' && !col.fixed) continue;
      const st = col.state;

      if (col.kind !== 'header') {
        const bins = st.snowBins;
        let segStart = -1;
        let prevBaseY: number | null = null;
        for (let i = 0; i <= bins.length; i++) {
          const val = i < bins.length ? (bins[i] ?? 0) : 0;
          const relX = i < bins.length ? Math.min(col.width, (i + 0.5) * st.binWidth) : 0;
          const baseY = i < bins.length ? colliderTopYAt(col, relX) : null;
          const minDepth = col.kind === 'wordart' ? 0.2 : 0.35;
          const active = i < bins.length && val > minDepth && baseY !== null;
          const hasStepJump =
            active &&
            col.kind === 'wordart' &&
            baseY !== null &&
            prevBaseY !== null &&
            Math.abs(baseY - prevBaseY) > 7.5;

          if (hasStepJump && segStart !== -1) {
            this.drawSnowSegment(ctx, col, segStart, i - 1, isDark);
            segStart = i;
          } else if (active && segStart === -1) {
            segStart = i;
          } else if (!active && segStart !== -1) {
            this.drawSnowSegment(ctx, col, segStart, i - 1, isDark);
            segStart = -1;
          }
          prevBaseY = active ? baseY : null;
        }
      }

      if (st.icicles.length > 0) {
        const icicleMotion = resolveMotionPhysics(this.motion);
        const leanRad = icicleMotion.active ? Math.max(-1.15, Math.min(1.15, icicleMotion.gAngle)) : 0;
        for (let k = 0; k < st.icicles.length; k++) {
          const ic = st.icicles[k]!;
          const rawIy = colliderBottomYAt(col, ic.relX);
          if (rawIy === null) continue;
          const iy = rawIy - (col.kind === 'circle' ? 1.5 : 1.0);
          const ix = col.left + ic.relX;
          const dynLean = ic.lean + Math.sin(leanRad) * ic.length * 0.72;
          const dynDrop = Math.cos(leanRad * 0.7) * ic.length;
          const tipX = ix + dynLean;
          const tipY = iy + dynDrop;
          const hw = ic.baseWidth * 0.5;

          ctx.beginPath();
          ctx.ellipse(ix, iy + 0.5, hw * 1.18, 1.4, 0, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(224,242,254,0.62)' : 'rgba(255,255,255,0.72)';
          ctx.fill();

          const grad = ctx.createLinearGradient(ix, iy, tipX, tipY);
          grad.addColorStop(0, isDark ? 'rgba(224,242,254,0.92)' : 'rgba(240,249,255,0.95)');
          grad.addColorStop(0.42, 'rgba(186,230,253,0.76)');
          grad.addColorStop(0.75, 'rgba(147,197,253,0.52)');
          grad.addColorStop(1, 'rgba(125,211,252,0.20)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(ix - hw, iy);
          ctx.quadraticCurveTo(ix - hw * 0.32 + dynLean * 0.45, iy + dynDrop * 0.55, tipX, tipY);
          ctx.quadraticCurveTo(ix + hw * 0.32 + dynLean * 0.45, iy + dynDrop * 0.55, ix + hw, iy);
          ctx.closePath();
          ctx.fill();

          // Subtle growth ring bands along mid-cone
          if (ic.length > 8) {
            ctx.strokeStyle = 'rgba(255,255,255,0.34)';
            ctx.lineWidth = 0.6;
            for (const f of [0.28, 0.56]) {
              const rw = hw * (1 - f * 0.62);
              const rx = ix + dynLean * f;
              const ry = iy + dynDrop * f;
              ctx.beginPath();
              ctx.moveTo(rx - rw, ry);
              ctx.lineTo(rx + rw, ry);
              ctx.stroke();
            }
          }

          const glint = 0.42 + 0.48 * Math.sin(ic.glintPhase);
          ctx.strokeStyle = `rgba(255,255,255,${glint.toFixed(3)})`;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(ix - hw * 0.34, iy + 1);
          ctx.lineTo(ix + dynLean * 0.85, iy + dynDrop * 0.85);
          ctx.stroke();

          if (ic.length >= 10) {
            ctx.beginPath();
            ctx.arc(tipX, tipY, 0.85, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(224,242,254,0.88)';
            ctx.fill();
          }
        }
      }

      if (st.drips.length > 0) {
        for (let d = 0; d < st.drips.length; d++) {
          const drip = st.drips[d]!;
          const relX = col.width * drip.relX;
          const rawDy = colliderBottomYAt(col, relX);
          if (rawDy === null) continue;
          const dy = rawDy - (col.kind === 'circle' ? 1.2 : 0.8);
          const dx = col.left + relX;
          ctx.beginPath();
          ctx.ellipse(dx, dy + 0.3, drip.radius * 0.9, 1.0, 0, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(186,230,253,0.48)' : 'rgba(14,165,233,0.40)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(dx, dy + drip.radius * 0.55, drip.radius, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(186,230,253,0.72)' : 'rgba(14,165,233,0.56)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(dx - drip.radius * 0.28, dy + drip.radius * 0.3, Math.max(0.5, drip.radius * 0.3), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.fill();
        }
      }

      if (st.leaves.length > 0) {
        for (let l = 0; l < st.leaves.length; l++) {
          const lf = st.leaves[l]!;
          const lx = col.left + lf.relX;
          const topY = colliderTopYAt(col, lf.relX);
          if (topY === null) continue;
          const flutter = Math.sin(lf.flutterPhase) * 0.1;
          drawBotanicalLeaf(ctx, lx, topY + 0.9, {
            species: lf.species ?? pickLeafSpecies(lf.colorIdx + l, lf.isPetal),
            paletteIdx: lf.colorIdx,
            size: Math.max(3.8, lf.size * 1.15),
            rot: lf.rot + flutter,
            pitch: 0.35 + Math.sin(lf.flutterPhase * 0.7) * 0.25,
            alpha: 0.92,
            isDark,
            shadow: true,
          });
        }
      }

      if (st.rimeNeedles && st.rimeNeedles.length > 0) {
        for (let r = 0; r < st.rimeNeedles.length; r++) {
          const rn = st.rimeNeedles[r]!;
          const ry = col.top + col.height * rn.relY;
          let insetX = 0;
          if (col.kind === 'circle') {
            const dy = ry - col.cy;
            const chord = Math.sqrt(Math.max(0, col.radius * col.radius - dy * dy));
            insetX = Math.max(0, col.radius - chord);
          } else if (col.borderRadius > 1.5) {
            const topGap = col.borderRadius - (ry - col.top);
            const botGap = col.borderRadius - (col.bottom - ry);
            const dy = Math.max(0, topGap, botGap);
            if (dy > 0) {
              const br = col.borderRadius;
              insetX = Math.max(0, br - Math.sqrt(Math.max(0, br * br - dy * dy)));
            }
          }
          const rx = rn.side === -1 ? col.left + insetX + 1.2 : col.right - insetX - 1.2;
          const tipX = rx + rn.side * rn.length;
          ctx.beginPath();
          ctx.moveTo(rx, ry - rn.width * 0.55);
          ctx.lineTo(tipX, ry - 0.5);
          ctx.lineTo(rx, ry + rn.width * 0.55);
          ctx.closePath();
          ctx.fillStyle = isDark ? 'rgba(240, 249, 255, 0.78)' : 'rgba(255, 255, 255, 0.88)';
          ctx.fill();
        }
      }

      if ((st.pollenDust ?? 0) > 0.04 && col.kind !== 'header' && col.kind !== 'circle') {
        ctx.fillStyle = `rgba(250, 204, 21, ${Math.min(0.42, (st.pollenDust ?? 0) * 0.36).toFixed(3)})`;
        ctx.fillRect(col.left + Math.max(4, col.borderRadius), col.top, Math.max(8, col.width - Math.max(8, col.borderRadius * 2)), 1.6);
      }
    }

    if (targetLayer === 'fixed' || targetLayer === 'all') {
      if (this.fallingDrops.length > 0) {
        for (let i = 0; i < this.fallingDrops.length; i++) {
          const f = this.fallingDrops[i]!;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.r * 0.8, f.r * 1.6, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(186,230,253,${f.alpha.toFixed(3)})`;
          ctx.fill();
        }
      }

      if (this.sloughChunks.length > 0) {
        for (let i = 0; i < this.sloughChunks.length; i++) {
          const ch = this.sloughChunks[i]!;
          const spd = Math.hypot(ch.vx, ch.vy);
          if (spd > 110) {
            ctx.beginPath();
            ctx.moveTo(ch.x, ch.y);
            ctx.lineTo(ch.x - ch.vx * 0.032, ch.y - ch.vy * 0.032);
            ctx.strokeStyle = `rgba(224,242,254,${(ch.alpha * 0.42).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.2, ch.height * 0.55);
            ctx.lineCap = 'round';
            ctx.stroke();
          }
          ctx.save();
          ctx.translate(ch.x, ch.y);
          ctx.rotate(ch.rot);
          const hw = ch.width * 0.5;
          const hh = ch.height * 0.5;
          const isWetChunk = ch.mode === 'wet_slush';
          ctx.fillStyle = isWetChunk
            ? `rgba(203,225,244,${(ch.alpha * 0.9).toFixed(3)})`
            : `rgba(248,250,252,${ch.alpha.toFixed(3)})`;
          ctx.strokeStyle = isWetChunk ? 'rgba(148,197,238,0.65)' : 'rgba(186,230,253,0.72)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.roundRect(-hw, -hh, ch.width, ch.height, Math.min(hh, 3));
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      if (this.iceShards.length > 0) {
        for (let i = 0; i < this.iceShards.length; i++) {
          const sh = this.iceShards[i]!;
          ctx.save();
          ctx.translate(sh.x, sh.y);
          ctx.rotate(sh.rot);
          ctx.fillStyle = `rgba(224,242,254,${sh.alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(-sh.width * 0.5, -sh.len * 0.5);
          ctx.lineTo(sh.width * 0.5, -sh.len * 0.4);
          ctx.lineTo(0, sh.len * 0.55);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      if (this.puffs.length > 0) {
        for (let i = 0; i < this.puffs.length; i++) {
          const p = this.puffs[i]!;
          const a = (1 - p.age / p.maxAge) * 0.85;
          const spd = Math.hypot(p.vx, p.vy);
          if (spd > 130) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 0.026, p.y - p.vy * 0.026);
            ctx.strokeStyle = p.iceBlue
              ? `rgba(224,242,254,${(a * 0.65).toFixed(3)})`
              : `rgba(255,255,255,${(a * 0.68).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.1, p.r * 1.15);
            ctx.lineCap = 'round';
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = p.iceBlue
            ? `rgba(224,242,254,${a.toFixed(3)})`
            : `rgba(255,255,255,${a.toFixed(3)})`;
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  private computeSeatingOffsetY(col: ActiveCollider, relX: number, bw: number): number {
    if (col.kind === 'triangle') {
      return 1.5;
    }
    if (col.kind === 'circle') {
      const dx = relX - col.radius;
      const cosT = Math.max(0.36, Math.sqrt(Math.max(0, col.radius * col.radius - dx * dx)) / Math.max(1, col.radius));
      return Math.min(col.radius * 0.3, 2.3 / cosT);
    }
    if (col.kind === 'wordart' && col.wordart) {
      const bin = Math.max(0, Math.min(col.wordart.numBins - 1, Math.floor(relX / col.wordart.binWidth)));
      const topOff = col.wordart.topProfile[bin] ?? 0;
      const botOff = col.wordart.bottomProfile[bin] ?? col.height;
      return Math.min(1.6, Math.max(0.6, (botOff - topOff) * 0.35));
    }
    const r = col.borderRadius;
    if (r > 1.5 && (relX < r || relX > col.width - r)) {
      const cornerDx = relX < r ? r - relX : relX - (col.width - r);
      const cosT = Math.max(0.38, Math.sqrt(Math.max(0, r * r - cornerDx * cornerDx)) / Math.max(1, r));
      return Math.min(col.height * 0.34, 1.9 / cosT);
    }
    return 1.9 + Math.min(0.2, bw * 0);
  }

  private sampleColliderAngularVelocity(col: ActiveCollider, now: number): number {
    const st = col.state;
    const curOmega = st.angularVelRad ?? 0;
    const hot = (st.hotTrackUntil ?? 0) > now || Math.abs(curOmega) > 0.05;
    let nextOmega = curOmega;

    if (typeof HTMLCanvasElement !== 'undefined' && col.el instanceof HTMLCanvasElement && col.kind === 'circle') {
      const minMs = hot ? 20 : 280;
      const lastAt = st.rotSampleAt;
      if (lastAt === undefined || now - lastAt >= minMs) {
        const pCtx = getSharedProbeCtx(96);
        if (pCtx && col.el.width >= 16 && col.el.height >= 16) {
          try {
            pCtx.clearRect(0, 0, 96, 96);
            pCtx.drawImage(col.el, 0, 0, 96, 96);
            const rgba = pCtx.getImageData(0, 0, 96, 96).data;
            const nextSig = extractPolarRingSignature(rgba, 96);
            if (nextSig && st.canvasRingSig && lastAt !== undefined) {
              const sampleDt = (now - lastAt) / 1000;
              if (sampleDt >= 0.008 && sampleDt <= 0.45) {
                const est = estimateRingAngleDeltaRad(st.canvasRingSig, nextSig, curOmega * sampleDt);
                if (est.changed) {
                  const inst = est.deltaRad / sampleDt;
                  nextOmega = Math.abs(curOmega) > 0.05 ? curOmega * 0.35 + inst * 0.65 : inst;
                } else if (est.pixelDiff > 0.015) {
                  // High-speed harmonic jump or blur: canvas pixels clearly turned, preserve momentum
                  nextOmega = Math.abs(curOmega) >= 6 ? curOmega * 0.97 : (Math.sign(curOmega) || 1) * 14;
                } else {
                  nextOmega = curOmega * Math.exp(-sampleDt * 10);
                  if (Math.abs(nextOmega) < 0.03) nextOmega = 0;
                }
              }
            }
            if (nextSig) st.canvasRingSig = nextSig;
          } catch {
            /* ignore tainted canvas readback */
          }
        }
        st.rotSampleAt = now;
      }
    }

    if (typeof getComputedStyle === 'function' && typeof Element !== 'undefined' && col.el instanceof Element) {
      const minCssMs = hot ? 20 : 110;
      const lastCssAt = st.cssRotSampleAt;
      if (lastCssAt === undefined || now - lastCssAt >= minCssMs) {
        const rawAng = readElementRotationRad(col.el, col.kind);
        const ang: number | null = rawAng;
        if (ang !== null && st.prevCssAngleRad !== undefined && lastCssAt !== undefined) {
          const sampleDt = (now - lastCssAt) / 1000;
          if (sampleDt >= 0.008 && sampleDt <= 0.45) {
            const dAng = wrapAngleDiffRad(st.prevCssAngleRad, ang);
            if (Math.abs(dAng) >= 0.008) {
              const cssOmega = dAng / sampleDt;
              if (Math.abs(cssOmega) > Math.abs(nextOmega)) {
                nextOmega = Math.abs(curOmega) > 0.05 ? curOmega * 0.35 + cssOmega * 0.65 : cssOmega;
              }
            } else if (!(col.el instanceof HTMLCanvasElement)) {
              nextOmega = curOmega * Math.exp(-sampleDt * 10);
              if (Math.abs(nextOmega) < 0.03) nextOmega = 0;
            }
          }
        }
        if (ang !== null) st.prevCssAngleRad = ang;
        st.cssRotSampleAt = now;
      }
    }

    st.angularVelRad = nextOmega;
    return nextOmega;
  }

  private applyCentrifugalFling(
    col: ActiveCollider,
    dt: number,
    omega: number,
    effR: number,
    rimSpeed: number,
    releasedLeavesOut: EjectedLeaf[],
  ): void {
    const st = col.state;
    const bins = st.snowBins;
    const spinSign = Math.sign(omega) || 1;
    const density = st.snowDensityKgM3 ?? this.currentSnowDensityKgM3;
    const lwc = st.lwc ?? 0;

    // 1. Tangential rim advection shifts snow around the upper arc and sheds off the shoulder
    if (bins.length >= 3) {
      const advectPx = Math.max(-220, Math.min(220, omega * effR * 0.45)) * dt;
      const totalPx = (st.spinAdvectCarry ?? 0) + advectPx;
      const stepBins = totalPx >= 0 ? Math.floor(totalPx / st.binWidth) : Math.ceil(totalPx / st.binWidth);
      st.spinAdvectCarry = totalPx - stepBins * st.binWidth;

      if (stepBins !== 0) {
        const shifted = new Float32Array(bins.length);
        for (let b = 0; b < bins.length; b++) {
          const val = bins[b] ?? 0;
          if (val <= 0.05) continue;
          const dst = b + stepBins;
          const dstRelX = (dst + 0.5) * st.binWidth;
          const dstTop = dst >= 0 && dst < bins.length ? colliderTopYAt(col, dstRelX) : null;
          if (dstTop !== null) {
            shifted[dst] = Math.min(32, (shifted[dst] ?? 0) + val * 0.94);
          } else if (val > 0.7 && this.sloughChunks.length < 84) {
            const edgeX = col.left + (Math.max(0, Math.min(bins.length - 1, dst)) + 0.5) * st.binWidth;
            const edgeY = colliderTopYAt(col, Math.max(2, Math.min(col.width - 2, edgeX - col.left))) ?? col.cy;
            const rx = edgeX - col.cx;
            const ry = edgeY - col.cy;
            const rLen = Math.max(12, Math.hypot(rx, ry));
            const speed = Math.min(480, 105 + Math.sqrt(rimSpeed) * 10);
            this.sloughChunks.push({
              x: edgeX,
              y: edgeY,
              vx: (((-ry / rLen) * spinSign) * 0.8 + (rx / rLen) * 0.35) * speed,
              vy: (((rx / rLen) * spinSign) * 0.8 + (ry / rLen) * 0.35) * speed - 12,
              width: Math.max(5.5, Math.min(12, st.binWidth * 1.8)),
              height: Math.max(2.6, Math.min(6.5, val * 0.68)),
              rot: (Math.random() - 0.5) * 0.5,
              rotSpeed: spinSign * (5 + Math.random() * 8),
              densityKgM3: density,
              lwc,
              alpha: 0.95,
              mode: lwc > 0.03 ? 'wet_slush' : 'slab_fracture',
              sourceEl: col.el,
            });
            this.totalSloughEvents++;
          }
        }
        bins.set(shifted);
      }
    }

    // 2. Centrifugal detachment across loaded surface bins + sustained rim spray mass
    const loadedBins: number[] = [];
    let binMass = 0;
    for (let b = 0; b < bins.length; b++) {
      const d = bins[b] ?? 0;
      if (d > 0.45) {
        loadedBins.push(b);
        binMass += d;
      }
    }
    if (binMass > 2) {
      st.residualFlingMass = Math.min(28, (st.residualFlingMass ?? 0) + binMass * 0.065);
    }

    const activeFlingMass = Math.max(binMass, st.residualFlingMass ?? 0);
    const shedRate = Math.min(16, 2.2 + (rimSpeed / 90) * 3.0);
    if (activeFlingMass > 0.45 && (st.spinFlingCooldown ?? 0) <= 0) {
      const flingScale = Math.min(1, 0.4 + rimSpeed / 380);
      const cutFrac = Math.min(0.75, 0.28 + flingScale * 0.45);
      const chunkCount = Math.min(7, Math.max(2, Math.round(2.5 + flingScale * 4.5)));
      const baseSpeed = Math.min(580, 145 + Math.sqrt(rimSpeed) * 12);

      for (let k = 0; k < chunkCount && this.sloughChunks.length < 96; k++) {
        let bx: number;
        let topY: number;
        let d = 4.2;
        if (loadedBins.length > 0 && k < Math.ceil(chunkCount * 0.65)) {
          const bi = loadedBins[Math.floor((k / chunkCount) * loadedBins.length)]!;
          d = Math.max(2.6, bins[bi] ?? 3.5);
          const relX = (bi + 0.5) * st.binWidth;
          topY = colliderTopYAt(col, relX) ?? col.top;
          bx = col.left + relX;
        } else {
          // Throw off points all around the circular/spinner rim, not solely the top arc
          const rimAng = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.55;
          bx = col.cx + Math.cos(rimAng) * effR;
          topY = col.cy + Math.sin(rimAng) * effR;
        }
        const rx = bx - col.cx;
        const ry = topY - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const tx = (-ry / rLen) * spinSign;
        const ty = (rx / rLen) * spinSign;
        const nx = rx / rLen;
        const ny = ry / rLen;
        const speed = baseSpeed * (0.76 + Math.random() * 0.46);

        this.sloughChunks.push({
          x: bx,
          y: topY,
          vx: (tx * 0.82 + nx * 0.38) * speed + (Math.random() - 0.5) * 26,
          vy: (ty * 0.82 + ny * 0.38) * speed - 14,
          width: Math.max(5.5, Math.min(15, 6.5 + flingScale * 7.5)),
          height: Math.max(2.8, Math.min(7.5, d * 0.68)),
          rot: (Math.random() - 0.5) * 0.6,
          rotSpeed: spinSign * (6 + Math.random() * 10),
          densityKgM3: density,
          lwc,
          alpha: 0.96,
          mode: lwc > 0.03 ? 'wet_slush' : 'dry_spindrift',
          sourceEl: col.el,
        });
        this.totalSloughEvents++;
      }

      const puffCount = Math.min(16, Math.max(6, Math.round(7 + flingScale * 9)));
      for (let p = 0; p < puffCount && this.puffs.length < 165; p++) {
        let bx: number;
        let topY: number;
        if (loadedBins.length > 0 && p % 2 === 0) {
          const bi = loadedBins[Math.floor(Math.random() * loadedBins.length)]!;
          const relX = (bi + 0.5) * st.binWidth;
          topY = colliderTopYAt(col, relX) ?? col.top;
          bx = col.left + relX;
        } else {
          const rimAng = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.75;
          bx = col.cx + Math.cos(rimAng) * effR;
          topY = col.cy + Math.sin(rimAng) * effR;
        }
        const rx = bx - col.cx;
        const ry = topY - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const tx = (-ry / rLen) * spinSign;
        const ty = (rx / rLen) * spinSign;
        const nx = rx / rLen;
        const ny = ry / rLen;
        const speed = baseSpeed * (0.85 + Math.random() * 0.52);
        this.puffs.push({
          x: bx + (Math.random() - 0.5) * 6,
          y: topY,
          vx: (tx * 0.86 + nx * 0.34) * speed + (Math.random() - 0.5) * 32,
          vy: (ty * 0.86 + ny * 0.34) * speed - 14,
          r: 1.3 + Math.random() * 1.9,
          age: 0,
          maxAge: 0.4 + Math.random() * 0.28,
          iceBlue: Math.random() > 0.4,
        });
      }

      for (let b = 0; b < loadedBins.length; b++) {
        const idx = loadedBins[b]!;
        bins[idx] = Math.max(0, (bins[idx] ?? 0) * (1 - cutFrac));
      }
      st.residualFlingMass = Math.max(0, (st.residualFlingMass ?? 0) * 0.86 - 0.35);
      st.spinFlingCooldown = 0.032;
      this.totalAnimationShedEvents++;
    } else if (loadedBins.length > 0) {
      const decayFactor = Math.max(0, 1 - shedRate * dt);
      for (let b = 0; b < loadedBins.length; b++) {
        const idx = loadedBins[b]!;
        bins[idx] = (bins[idx] ?? 0) * decayFactor;
      }
    } else if ((st.residualFlingMass ?? 0) > 0) {
      st.residualFlingMass = Math.max(0, (st.residualFlingMass ?? 0) - dt * 6);
    }

    // 3. Fling hanging water drips, icicles, rime needles, and settled leaves off the rim
    if (st.drips.length > 0) {
      for (let d = st.drips.length - 1; d >= 0; d--) {
        const drip = st.drips[d]!;
        const relX = col.width * drip.relX;
        const rawY = colliderBottomYAt(col, relX) ?? col.bottom;
        const dx = col.left + relX;
        const rx = dx - col.cx;
        const ry = rawY - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const speed = Math.min(420, 95 + Math.sqrt(rimSpeed) * 9);
        if (this.fallingDrops.length < 72) {
          this.fallingDrops.push({
            x: dx,
            y: rawY,
            vx: (((-ry / rLen) * spinSign) * 0.8 + (rx / rLen) * 0.35) * speed,
            vy: (((rx / rLen) * spinSign) * 0.8 + (ry / rLen) * 0.35) * speed,
            r: Math.max(1.2, drip.radius * 0.8),
            alpha: 0.84,
          });
        }
        st.drips.splice(d, 1);
      }
    }

    if ((st.wetness ?? 0) > 0.12 && rimSpeed >= 95 && this.fallingDrops.length < 68 && Math.random() < dt * 8) {
      const ang = Math.random() * Math.PI * 2;
      const sx = col.cx + Math.cos(ang) * effR;
      const sy = col.cy + Math.sin(ang) * effR;
      const speed = Math.min(440, 110 + Math.sqrt(rimSpeed) * 10);
      this.fallingDrops.push({
        x: sx,
        y: sy,
        vx: (-Math.sin(ang) * spinSign * 0.82 + Math.cos(ang) * 0.35) * speed,
        vy: (Math.cos(ang) * spinSign * 0.82 + Math.sin(ang) * 0.35) * speed,
        r: 1.15 + Math.random() * 0.5,
        alpha: 0.78,
      });
    }

    if (st.icicles.length > 0) {
      for (let k = st.icicles.length - 1; k >= 0; k--) {
        const ic = st.icicles[k]!;
        const rawY = colliderBottomYAt(col, ic.relX) ?? col.bottom;
        const ix = col.left + ic.relX;
        const rx = ix - col.cx;
        const ry = rawY - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const speed = Math.min(420, 95 + Math.sqrt(rimSpeed) * 9);
        if (this.iceShards.length < 60) {
          this.iceShards.push({
            x: ix,
            y: rawY + ic.length * 0.4,
            vx: (((-ry / rLen) * spinSign) * 0.8 + (rx / rLen) * 0.35) * speed,
            vy: (((rx / rLen) * spinSign) * 0.8 + (ry / rLen) * 0.35) * speed,
            rot: 0,
            rotSpeed: spinSign * (6 + Math.random() * 8),
            len: Math.max(4, ic.length * 0.8),
            width: ic.baseWidth * 0.85,
            alpha: 0.92,
          });
        }
        st.icicles.splice(k, 1);
      }
    }

    if (st.rimeNeedles && st.rimeNeedles.length > 0) {
      st.rimeNeedles.length = 0;
    }

    if (st.leaves.length > 0) {
      for (let l = st.leaves.length - 1; l >= 0; l--) {
        const lf = st.leaves[l]!;
        const lx = col.left + lf.relX;
        const ly = (colliderTopYAt(col, lf.relX) ?? col.top) + 0.9;
        const rx = lx - col.cx;
        const ry = ly - col.cy;
        const rLen = Math.max(12, Math.hypot(rx, ry));
        const speed = Math.min(420, 95 + Math.sqrt(rimSpeed) * 9);
        if (releasedLeavesOut.length < 24) {
          releasedLeavesOut.push({
            x: lx,
            y: ly,
            vx: (((-ry / rLen) * spinSign) * 0.8 + (rx / rLen) * 0.35) * speed,
            vy: (((rx / rLen) * spinSign) * 0.8 + (ry / rLen) * 0.35) * speed - 20,
            r: lf.size,
            rot: lf.rot,
            rotSpeed: spinSign * (4 + Math.random() * 6),
            colorIdx: lf.colorIdx,
            species: lf.species,
            isPetal: lf.isPetal,
          });
        }
        st.leaves.splice(l, 1);
      }
    }
  }

  private drawSnowSegment(
    ctx: CanvasRenderingContext2D,
    col: ActiveCollider,
    startBin: number,
    endBin: number,
    isDark: boolean,
  ): void {
    const bins = col.state.snowBins;
    const bw = col.state.binWidth;
    const pts: { x: number; baseY: number; topY: number }[] = [];

    const leadRelX = Math.max(0.5, startBin * bw - bw * 0.35);
    const leadSurfY = colliderTopYAt(col, leadRelX);
    if (leadSurfY !== null && col.kind !== 'wordart') {
      const leadY = leadSurfY + this.computeSeatingOffsetY(col, leadRelX, bw) * 0.75;
      pts.push({ x: col.left + leadRelX, baseY: leadY, topY: leadY });
    }

    for (let i = startBin; i <= endBin; i++) {
      const relX = Math.min(col.width, (i + 0.5) * bw);
      const baseY = colliderTopYAt(col, relX);
      if (baseY === null) continue;
      const depth = bins[i] ?? 0;
      const seatY = this.computeSeatingOffsetY(col, relX, bw);
      pts.push({ x: col.left + relX, baseY: baseY + seatY, topY: baseY - depth });
    }
    if (pts.length === 1 && col.kind === 'wordart') {
      const only = pts[0]!;
      const half = Math.max(1.8, bw * 0.48);
      pts[0] = { x: only.x - half, baseY: only.baseY, topY: only.baseY - Math.max(0.4, (only.baseY - only.topY) * 0.55) };
      pts.push({ x: only.x, baseY: only.baseY, topY: only.topY });
      pts.push({ x: only.x + half, baseY: only.baseY, topY: only.baseY - Math.max(0.4, (only.baseY - only.topY) * 0.55) });
    }
    const trailRelX = Math.min(col.width - 0.5, (endBin + 1) * bw + bw * 0.35);
    const trailSurfY = colliderTopYAt(col, trailRelX);
    if (trailSurfY !== null && col.kind !== 'wordart') {
      const trailY = trailSurfY + this.computeSeatingOffsetY(col, trailRelX, bw) * 0.75;
      pts.push({ x: col.left + trailRelX, baseY: trailY, topY: trailY });
    }
    if (pts.length < 2) return;

    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    let maxTop = first.topY;
    let maxBase = first.baseY;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i]!.topY < maxTop) maxTop = pts[i]!.topY;
      if (pts[i]!.baseY > maxBase) maxBase = pts[i]!.baseY;
    }

    const buildRidgePath = (yOffset: number) => {
      ctx.beginPath();
      ctx.moveTo(first.x, first.baseY + yOffset);
      ctx.lineTo(first.x, first.topY + yOffset);
      for (let i = 0; i < pts.length - 1; i++) {
        const cur = pts[i]!;
        const nxt = pts[i + 1]!;
        const mx = (cur.x + nxt.x) * 0.5;
        const my = (cur.topY + nxt.topY) * 0.5 + yOffset;
        ctx.quadraticCurveTo(cur.x, cur.topY + yOffset, mx, my);
      }
      ctx.lineTo(last.x, last.topY + yOffset);
      ctx.lineTo(last.x, last.baseY + yOffset);
      for (let i = pts.length - 1; i > 0; i--) {
        const cur = pts[i]!;
        const prv = pts[i - 1]!;
        const mx = (cur.x + prv.x) * 0.5;
        const my = (cur.baseY + prv.baseY) * 0.5 + yOffset;
        ctx.quadraticCurveTo(cur.x, cur.baseY + yOffset, mx, my);
      }
      ctx.lineTo(first.x, first.baseY + yOffset);
      ctx.closePath();
    };

    const triOccs = col.occluders?.filter((occ) => Boolean(occ.triangle)) ?? [];
    const tiltTri = col.kind === 'triangle' && Math.abs(col.rotRad ?? 0) > 0.005;
    if (triOccs.length > 0 || tiltTri) {
      ctx.save();
      if (triOccs.length > 0) {
        ctx.beginPath();
        ctx.rect(col.left - 48, col.top - 72, col.width + 96, col.height + 144);
        for (let t = 0; t < triOccs.length; t++) {
          const poly = getTriangleOccluderPolygon(triOccs[t]!, 1.2);
          if (!poly) continue;
          ctx.moveTo(poly[0][0], poly[0][1]);
          ctx.lineTo(poly[1][0], poly[1][1]);
          ctx.lineTo(poly[2][0], poly[2][1]);
          ctx.closePath();
        }
        ctx.clip('evenodd');
      }
      if (tiltTri) {
        const pivX = col.cx;
        const pivY = col.top + (col.triangle?.topYFrac ?? 0) * col.height;
        ctx.translate(pivX, pivY);
        ctx.rotate(col.rotRad ?? 0);
        ctx.translate(-pivX, -pivY);
      }
    }

    buildRidgePath(1.4);
    ctx.fillStyle = isDark ? 'rgba(2,6,23,0.34)' : 'rgba(15,23,42,0.18)';
    ctx.fill();

    buildRidgePath(0);
    const fillG = ctx.createLinearGradient(0, maxTop, 0, maxBase);
    fillG.addColorStop(0, '#ffffff');
    fillG.addColorStop(0.58, '#eef7ff');
    fillG.addColorStop(1, isDark ? '#cbdcf0' : '#dbeafe');
    ctx.fillStyle = fillG;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(first.x, first.topY);
    for (let i = 0; i < pts.length - 1; i++) {
      const cur = pts[i]!;
      const nxt = pts[i + 1]!;
      ctx.quadraticCurveTo(cur.x, cur.topY, (cur.x + nxt.x) * 0.5, (cur.topY + nxt.topY) * 0.5);
    }
    ctx.lineTo(last.x, last.topY);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    if (triOccs.length > 0 || tiltTri) {
      ctx.restore();
    }
  }
}
