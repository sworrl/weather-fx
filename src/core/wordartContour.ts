// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Glyph-contour extraction and display-typography detection for 'wordart' colliders.
 * Measures rendered character rectangles via DOM Range and rasterizes glyphs once onto
 * an offscreen 2D canvas (with an analytic glyph-box fallback for non-canvas runtimes)
 * so snow piles on individual letter tops, leaves inter-letter gaps open, sloughs off
 * steep letter shoulders, and drips/freezes from actual letter bottoms.
 */

export interface WordartContourProfile {
  binWidth: number;
  numBins: number;
  /** Vertical offset (px from collider.top) to top opaque glyph pixel per bin, or -1 in gaps. */
  topProfile: Float32Array;
  /** Vertical offset (px from collider.top) to bottom opaque glyph pixel per bin, or -1 in gaps. */
  bottomProfile: Float32Array;
  /** Local top-edge slope dy/dx in dimensionless tangent units for Mohr-Coulomb shoulder sloughing. */
  slopeProfile: Float32Array;
  /** Indices of bins that contain solid glyph ink. */
  solidBins: Uint16Array;
  /** Indices of local lowest letter-bottom bins preferred for pendant drips and icicles. */
  dripAnchorBins: Uint16Array;
  /** Fraction of horizontal bins containing glyph ink in [0, 1]. */
  glyphInkRatio: number;
}

export interface GlyphCharBox {
  char: string;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

const MAX_CACHE_ENTRIES = 64;
const contourCache = new Map<string, WordartContourProfile>();
let sharedRasterCanvas: HTMLCanvasElement | null = null;

export function clearWordartContourCache(): void {
  contourCache.clear();
}

function getCssBackgroundClip(cs: CSSStyleDeclaration): string {
  const rec = cs as unknown as { backgroundClip?: string; webkitBackgroundClip?: string };
  return (rec.webkitBackgroundClip || rec.backgroundClip || '').toLowerCase();
}

function hasTextClipStyle(cs: CSSStyleDeclaration): boolean {
  return getCssBackgroundClip(cs).includes('text');
}

function parseFontWeightNumeric(raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (Number.isFinite(n)) return n;
  const low = raw.trim().toLowerCase();
  if (low === 'bold' || low === 'bolder') return 700;
  return 400;
}

function hasOpaqueNonTextBox(cs: CSSStyleDeclaration): boolean {
  const clipText = hasTextClipStyle(cs);
  const bgCol = cs.backgroundColor?.trim().toLowerCase() ?? '';
  const hasSolidBg =
    bgCol !== '' &&
    bgCol !== 'transparent' &&
    !bgCol.endsWith(', 0)') &&
    !bgCol.endsWith('/ 0)');
  if (hasSolidBg) return true;
  if (!clipText && cs.backgroundImage && cs.backgroundImage !== 'none') return true;
  const bw = Number.parseFloat(cs.borderTopWidth || '0') || 0;
  const bs = (cs.borderTopStyle || 'none').toLowerCase();
  if (bw >= 1 && bs !== 'none') return true;
  if (cs.boxShadow && cs.boxShadow !== 'none') return true;
  return false;
}

function collectTextNodes(root: Element): Text[] {
  const out: Text[] = [];
  if (typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') {
    const visit = (node: Node) => {
      for (let i = 0; i < node.childNodes.length; i++) {
        const ch = node.childNodes[i]!;
        if (ch.nodeType === 3) out.push(ch as Text);
        else if (ch.nodeType === 1) visit(ch);
      }
    };
    visit(root);
    return out;
  }
  const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  let cur = walker.nextNode();
  while (cur) {
    out.push(cur as Text);
    cur = walker.nextNode();
  }
  return out;
}

function hasMultiBlockChildren(el: Element): boolean {
  let blockCount = 0;
  const kids = el.children;
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i]!;
    const ccs = getComputedStyle(child);
    if (ccs.display === 'block' || ccs.display === 'flex' || ccs.display === 'grid') {
      blockCount++;
      if (blockCount >= 1 && kids.length > 1) return true;
    }
  }
  return false;
}

/**
 * Determine whether an element is large custom display typography / wordart whose
 * individual letter silhouettes should catch snow, slough, and drip rather than a box.
 */
export function isWordartCandidate(
  el: Element,
  rect: { left: number; top: number; width: number; height: number },
  cs: CSSStyleDeclaration,
): boolean {
  const explicit =
    el.hasAttribute('data-wfx-wordart') ||
    el.hasAttribute('data-wfx-text') ||
    el.classList.contains('wfx-wordart');

  if (rect.width < 40 || rect.height < 18 || rect.height > 280) {
    return false;
  }

  const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const compactLen = rawText.replace(/\s+/g, '').length;
  if (compactLen < 2 || compactLen > 64) {
    return false;
  }

  if (!explicit) {
    if (
      el.closest(
        'button, a[href], [role="button"], nav, .wfx-pill, .wfx-badge, .jb-frost-bar, .pill-brass, .btn-primary, .btn-secondary, .btn-call, .start-btn',
      )
    ) {
      return false;
    }
    if (el.children.length > 0 && hasMultiBlockChildren(el)) {
      return false;
    }
    if (hasOpaqueNonTextBox(cs)) {
      return false;
    }
  }

  const fontSize = Number.parseFloat(cs.fontSize || '16') || 16;
  const fontWeight = parseFontWeightNumeric(cs.fontWeight || '400');
  const clipText = hasTextClipStyle(cs);
  const tag = el.tagName.toUpperCase();
  const cls = typeof el.className === 'string' ? el.className.toLowerCase() : '';
  const hasDisplayHint =
    tag === 'H1' ||
    tag === 'H2' ||
    cls.includes('wordart') ||
    cls.includes('font-display') ||
    cls.includes('display-title') ||
    cls.includes('hero-title') ||
    cls.includes('noisy');

  if (!explicit) {
    if (clipText) {
      if (fontSize < 22 || fontWeight < 500) return false;
    } else if (hasDisplayHint) {
      if (fontSize < 28 || fontWeight < 600) return false;
    } else {
      return false;
    }
  }

  // Keep single-line or compact 2-line titles; skip wrapped multi-line body paragraphs
  const lhRaw = Number.parseFloat(cs.lineHeight || '');
  const effLineH = Number.isFinite(lhRaw) && lhRaw > 0 ? lhRaw : fontSize * 1.15;
  if (rect.height > Math.max(fontSize * 2.55, effLineH * 2.35)) {
    return false;
  }

  return true;
}

export function finalizeWordartProfile(
  topProfile: Float32Array,
  bottomProfile: Float32Array,
  binWidth = 4,
): WordartContourProfile {
  const numBins = topProfile.length;
  const slopeProfile = new Float32Array(numBins);
  const solidList: number[] = [];
  const dripList: number[] = [];

  for (let b = 0; b < numBins; b++) {
    const t = topProfile[b]!;
    if (t < 0) continue;
    solidList.push(b);

    const tPrev = b > 0 ? topProfile[b - 1]! : -1;
    const tNext = b + 1 < numBins ? topProfile[b + 1]! : -1;
    const prevJump = tPrev < 0 || Math.abs(t - tPrev) > 8;
    const nextJump = tNext < 0 || Math.abs(t - tNext) > 8;
    if (prevJump && nextJump) {
      slopeProfile[b] = 0.72;
    } else if (prevJump) {
      slopeProfile[b] = tNext >= 0 ? Math.max(-1.35, Math.min(1.35, (tNext - t) / binWidth - 0.55)) : -0.9;
    } else if (nextJump) {
      slopeProfile[b] = tPrev >= 0 ? Math.max(-1.35, Math.min(1.35, (t - tPrev) / binWidth + 0.55)) : 0.9;
    } else {
      slopeProfile[b] = Math.max(-1.6, Math.min(1.6, (tNext - tPrev) / (2 * binWidth)));
    }

    const bot = bottomProfile[b]!;
    const botPrev = b > 0 ? bottomProfile[b - 1]! : -1;
    const botNext = b + 1 < numBins ? bottomProfile[b + 1]! : -1;
    if (bot >= botPrev - 0.5 && bot >= botNext - 0.5) {
      dripList.push(b);
    }
  }

  if (dripList.length === 0 && solidList.length > 0) {
    const stride = Math.max(1, Math.floor(solidList.length / 8));
    for (let i = 0; i < solidList.length; i += stride) {
      dripList.push(solidList[i]!);
    }
  }

  return {
    binWidth,
    numBins,
    topProfile,
    bottomProfile,
    slopeProfile,
    solidBins: Uint16Array.from(solidList),
    dripAnchorBins: Uint16Array.from(dripList),
    glyphInkRatio: solidList.length / Math.max(1, numBins),
  };
}

/**
 * Pure contour extractor operating on any alpha sampler `(x, y) -> [0..255]`.
 * Exported directly so unit tests can assert letter silhouettes, inter-letter gaps,
 * shoulder slopes, and drip anchor points deterministically.
 */
export function buildContourFromAlpha(
  alphaAt: (x: number, y: number) => number,
  width: number,
  height: number,
  binWidth = 4,
): WordartContourProfile {
  const cw = Math.max(4, Math.ceil(width));
  const ch = Math.max(4, Math.ceil(height));
  const numBins = Math.max(2, Math.ceil(width / binWidth));
  const topProfile = new Float32Array(numBins);
  const bottomProfile = new Float32Array(numBins);
  topProfile.fill(-1);
  bottomProfile.fill(-1);

  for (let b = 0; b < numBins; b++) {
    const x0 = Math.floor(b * binWidth);
    const x1 = Math.min(cw, Math.ceil((b + 1) * binWidth));
    let minY = ch + 1;
    let maxY = -1;
    let hits = 0;
    for (let x = x0; x < x1; x++) {
      for (let y = 0; y < ch; y++) {
        if (alphaAt(x, y) >= 42) {
          hits++;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (hits >= 2 && maxY >= minY) {
      topProfile[b] = Math.max(0, Math.min(height - 2, minY));
      bottomProfile[b] = Math.max(2, Math.min(height, maxY + 1));
    }
  }

  return finalizeWordartProfile(topProfile, bottomProfile, binWidth);
}

/**
 * Analytic glyph contour fallback when Canvas 2D pixel readback is unavailable (e.g., jsdom / Node tests).
 */
export function buildSyntheticGlyphProfile(
  chars: readonly GlyphCharBox[],
  width: number,
  height: number,
  fontSize: number,
  binWidth = 4,
): WordartContourProfile {
  const numBins = Math.max(2, Math.ceil(width / binWidth));
  const topProfile = new Float32Array(numBins);
  const bottomProfile = new Float32Array(numBins);
  topProfile.fill(-1);
  bottomProfile.fill(-1);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    if (!ch.char.trim()) continue;
    const isRound = 'SOoCcGQD0896ae'.includes(ch.char);
    const hasAscender = ch.char === ch.char.toUpperCase() || 'bdfhklti'.includes(ch.char);
    const hasDescender = 'gjpqyQ'.includes(ch.char);
    const padX = Math.max(1, ch.rw * 0.08);
    const leftX = ch.rx + padX;
    const rightX = ch.rx + Math.max(padX + 2, ch.rw - padX);
    const bStart = Math.max(0, Math.floor(leftX / binWidth));
    const bEnd = Math.min(numBins - 1, Math.floor(rightX / binWidth));
    const capTop = hasAscender ? Math.max(0, ch.ry + ch.rh * 0.12) : Math.max(0, ch.ry + ch.rh * 0.3);
    const capBot = hasDescender
      ? Math.min(height, ch.ry + ch.rh * 0.94)
      : Math.min(height, ch.ry + Math.max(fontSize * 0.72, ch.rh * 0.78));
    const mid = (leftX + rightX) * 0.5;
    const halfW = Math.max(1, (rightX - leftX) * 0.5);

    for (let b = bStart; b <= bEnd; b++) {
      const bx = (b + 0.5) * binWidth;
      const u = Math.min(1, Math.abs(bx - mid) / halfW);
      const curveDip = isRound ? u * u * Math.min(fontSize * 0.24, 9) : 0;
      const curveLift = isRound ? u * u * Math.min(fontSize * 0.2, 7) : 0;
      const yTop = Math.min(capBot - 3, capTop + curveDip);
      const yBot = Math.max(yTop + 3, capBot - curveLift);
      if (topProfile[b]! < 0 || yTop < topProfile[b]!) topProfile[b] = yTop;
      if (bottomProfile[b]! < 0 || yBot > bottomProfile[b]!) bottomProfile[b] = yBot;
    }
  }

  return finalizeWordartProfile(topProfile, bottomProfile, binWidth);
}

function applyCssTextTransform(ch: string, transform: string, isWordStart: boolean): string {
  const mode = transform.toLowerCase();
  if (mode === 'uppercase') return ch.toUpperCase();
  if (mode === 'lowercase') return ch.toLowerCase();
  if (mode === 'capitalize' && isWordStart) return ch.toUpperCase();
  return ch;
}

export function measureWordartCharBoxes(
  el: Element,
  elRect: { left: number; top: number },
  textTransform = 'none',
): GlyphCharBox[] {
  const nodes = collectTextNodes(el);
  const out: GlyphCharBox[] = [];
  if (nodes.length === 0 || typeof document === 'undefined' || typeof document.createRange !== 'function') {
    return out;
  }

  const range = document.createRange();
  let prevWasSpace = true;
  for (let n = 0; n < nodes.length; n++) {
    const node = nodes[n]!;
    const raw = node.nodeValue ?? '';
    for (let k = 0; k < raw.length; k++) {
      const rawCh = raw[k]!;
      if (/\s/.test(rawCh)) {
        prevWasSpace = true;
        continue;
      }
      range.setStart(node, k);
      range.setEnd(node, k + 1);
      const r = range.getBoundingClientRect();
      if (r.width >= 0.5 && r.height >= 2) {
        out.push({
          char: applyCssTextTransform(rawCh, textTransform, prevWasSpace),
          rx: r.left - elRect.left,
          ry: r.top - elRect.top,
          rw: r.width,
          rh: r.height,
        });
      }
      prevWasSpace = false;
    }
  }
  return out;
}

/**
 * Extract cached glyph top/bottom/slope contour for a DOM wordart element.
 * Returns null if the runtime lacks DOM/text measurements or no solid glyph ink is found.
 */
export function extractWordartContour(
  el: Element,
  width: number,
  height: number,
  binWidth = 4,
): WordartContourProfile | null {
  if (width < 8 || height < 8) return null;
  const cs = getComputedStyle(el);
  const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!rawText) return null;

  const fontSpec = `${cs.fontStyle || 'normal'} ${cs.fontWeight || '700'} ${cs.fontSize || '32px'} ${cs.fontFamily || 'sans-serif'}`;
  const key = `${rawText}|${fontSpec}|${cs.letterSpacing || 'normal'}|${cs.textTransform || 'none'}|${Math.round(width)}x${Math.round(height)}|${binWidth}`;
  const hit = contourCache.get(key);
  if (hit) return hit;

  const elRect = el.getBoundingClientRect();
  const fontSize = Number.parseFloat(cs.fontSize || '32') || 32;
  const charBoxes = measureWordartCharBoxes(el, elRect, cs.textTransform || 'none');
  if (charBoxes.length === 0) return null;

  let profile: WordartContourProfile | null = null;

  if (typeof document !== 'undefined') {
    if (!sharedRasterCanvas) sharedRasterCanvas = document.createElement('canvas');
    const padY = 4;
    const maxW = Math.min(1800, Math.max(8, Math.ceil(width)));
    const scaleX = maxW / Math.max(1, width);
    const rasterH = Math.min(340, Math.max(8, Math.ceil(height) + padY * 2));
    if (sharedRasterCanvas.width !== maxW) sharedRasterCanvas.width = maxW;
    if (sharedRasterCanvas.height !== rasterH) sharedRasterCanvas.height = rasterH;

    const rCtx = sharedRasterCanvas.getContext('2d', { willReadFrequently: true });
    if (rCtx) {
      rCtx.clearRect(0, 0, maxW, rasterH);
      rCtx.save();
      if (scaleX < 0.999) rCtx.scale(scaleX, 1);
      rCtx.font = fontSpec;
      rCtx.fillStyle = '#ffffff';
      rCtx.textBaseline = 'alphabetic';
      rCtx.textAlign = 'left';

      for (let i = 0; i < charBoxes.length; i++) {
        const ch = charBoxes[i]!;
        const m = rCtx.measureText(ch.char);
        const fontAsc =
          typeof m.fontBoundingBoxAscent === 'number' && m.fontBoundingBoxAscent > 0
            ? m.fontBoundingBoxAscent
            : (m.actualBoundingBoxAscent || fontSize * 0.78);
        const fontDesc =
          typeof m.fontBoundingBoxDescent === 'number'
            ? m.fontBoundingBoxDescent
            : (m.actualBoundingBoxDescent || fontSize * 0.22);
        const baseY = padY + ch.ry + ch.rh * 0.5 + (fontAsc - fontDesc) * 0.5;
        rCtx.fillText(ch.char, ch.rx, baseY);
      }
      rCtx.restore();

      try {
        const imgData = rCtx.getImageData(0, 0, maxW, rasterH).data;
        const rawProfile = buildContourFromAlpha(
          (x, y) => imgData[(y * maxW + x) * 4 + 3] ?? 0,
          maxW,
          rasterH,
          binWidth * scaleX,
        );
        if (rawProfile.solidBins.length >= 2) {
          // Shift padY back to collider coordinates and normalize scaled profiles if clamped
          const numBins = Math.max(2, Math.ceil(width / binWidth));
          const topProfile = new Float32Array(numBins);
          const bottomProfile = new Float32Array(numBins);
          topProfile.fill(-1);
          bottomProfile.fill(-1);
          for (let b = 0; b < numBins; b++) {
            const sb = Math.min(rawProfile.numBins - 1, Math.floor((b * rawProfile.numBins) / numBins));
            const rt = rawProfile.topProfile[sb]!;
            const rb = rawProfile.bottomProfile[sb]!;
            if (rt >= 0 && rb >= 0) {
              const adjT = Math.max(0, Math.min(height - 2, rt - padY));
              const adjB = Math.max(adjT + 2, Math.min(height, rb - padY));
              topProfile[b] = adjT;
              bottomProfile[b] = adjB;
            }
          }
          profile = finalizeWordartProfile(topProfile, bottomProfile, binWidth);
        }
      } catch {
        profile = null;
      }
    }
  }

  if (!profile) {
    profile = buildSyntheticGlyphProfile(charBoxes, width, height, fontSize, binWidth);
  }
  if (!profile || profile.solidBins.length < 2) return null;

  if (contourCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = contourCache.keys().next().value;
    if (firstKey !== undefined) contourCache.delete(firstKey);
  }
  contourCache.set(key, profile);
  return profile;
}
