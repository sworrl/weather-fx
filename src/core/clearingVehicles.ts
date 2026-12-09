// SPDX-License-Identifier: AGPL-3.0-only

import type { ClearingMethodId } from './clearingCatalog';

export interface ClearingRenderContext {
  ctx: CanvasRenderingContext2D;
  methodId: ClearingMethodId;
  width: number;
  height: number;
  elapsed: number;
  duration: number;
  rigX: number;
  rigScale: number;
  startMaxDepth: number;
  primaryColor: string;
  accentColor: string;
  fleetLabel: string;
  isDark: boolean;
}

type TireStyle = 'highway' | 'dual' | 'offroad' | 'tractor' | 'caster';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  leftX: number,
  rightX: number,
  y: number,
  spread = 8,
): void {
  const cx = (leftX + rightX) * 0.5;
  const rx = Math.max(16, (rightX - leftX) * 0.54);
  const grad = ctx.createRadialGradient(cx, y + 1, rx * 0.15, cx, y + 1, rx);
  grad.addColorStop(0, 'rgba(2, 6, 12, 0.62)');
  grad.addColorStop(0.65, 'rgba(2, 6, 12, 0.32)');
  grad.addColorStop(1, 'rgba(2, 6, 12, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cx, y + 1, rx, spread, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawHeadlightCone(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  reach: number,
  tint = 'rgba(254, 249, 195, 0.42)',
): void {
  const g = ctx.createLinearGradient(ox, oy, ox + reach, oy + 14);
  g.addColorStop(0, tint);
  g.addColorStop(0.55, 'rgba(254, 240, 138, 0.14)');
  g.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(ox, oy - 3);
  ctx.lineTo(ox + reach, oy - 34);
  ctx.lineTo(ox + reach, oy + 24);
  ctx.lineTo(ox, oy + 4);
  ctx.closePath();
  ctx.fill();
}

function drawLightbarAndStrobe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  elapsed: number,
  mode: 'amber' | 'amber-blue' | 'beacon-rotary' = 'amber',
): void {
  const phase = Math.sin(elapsed * 22);
  const leftLit = phase > 0;
  const rightLit = !leftLit;

  // Base bracket & polycarbonate housing
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x, y + 3, w, 2);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.28)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.roundRect(x - 1, y - 2, w + 2, 5.5, 2);
  ctx.fill();
  ctx.stroke();

  if (mode === 'beacon-rotary') {
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 16));
    const cx = x + w * 0.5;
    const cy = y + 0.5;
    const bloom = ctx.createRadialGradient(cx, cy, 1, cx, cy, 32);
    bloom.addColorStop(0, `rgba(251, 191, 36, ${(0.55 * pulse).toFixed(2)})`);
    bloom.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.roundRect(cx - 4.5, y - 4, 9, 7, 3);
    ctx.fill();
    ctx.fillStyle = `rgba(254, 243, 199, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(cx, cy - 1, 2.3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const c1 = mode === 'amber-blue' ? '#38bdf8' : '#fbbf24';
  const c2 = '#f59e0b';
  const colL = leftLit ? c1 : 'rgba(251, 191, 36, 0.2)';
  const colR = rightLit ? c2 : 'rgba(245, 158, 11, 0.2)';

  ctx.fillStyle = colL;
  ctx.fillRect(x + 1.5, y - 0.8, w * 0.44, 3.2);
  ctx.fillStyle = colR;
  ctx.fillRect(x + w * 0.54, y - 0.8, w * 0.44, 3.2);

  const glowX = leftLit ? x + w * 0.25 : x + w * 0.78;
  const glowRgb = leftLit && mode === 'amber-blue' ? '56, 189, 248' : '251, 191, 36';
  const rg = ctx.createRadialGradient(glowX, y + 0.5, 1, glowX, y + 0.5, 28);
  rg.addColorStop(0, `rgba(${glowRgb}, 0.52)`);
  rg.addColorStop(1, `rgba(${glowRgb}, 0)`);
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(glowX, y + 0.5, 28, 0, Math.PI * 2);
  ctx.fill();
}

function drawTire(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  style: TireStyle,
  rotRad: number,
  rimTint = '#cbd5e1',
): void {
  // Fender shadow arch above wheel
  ctx.fillStyle = 'rgba(2, 6, 12, 0.65)';
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2.5, Math.PI, 0);
  ctx.fill();

  // Sidewall & deep rubber carcass gradient
  const tireG = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.22, r * 0.25, cx, cy, r);
  tireG.addColorStop(0, '#334155');
  tireG.addColorStop(0.58, '#1e293b');
  tireG.addColorStop(0.88, '#0f172a');
  tireG.addColorStop(1, '#020617');
  ctx.fillStyle = tireG;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Rotating shoulder tread lugs
  const lugCount = style === 'offroad' || style === 'tractor' ? 12 : 16;
  ctx.strokeStyle = 'rgba(2, 6, 12, 0.82)';
  ctx.lineWidth = style === 'offroad' || style === 'tractor' ? 1.8 : 1.05;
  for (let i = 0; i < lugCount; i++) {
    const a = rotRad + (i / lugCount) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r * 0.78), cy + Math.sin(a) * (r * 0.78));
    ctx.lineTo(cx + Math.cos(a) * (r * 0.99), cy + Math.sin(a) * (r * 0.99));
    ctx.stroke();
  }

  // Sidewall concentric highlight ring
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // Metallic Alcoa / painted steel wheel rim
  const rimR = style === 'tractor' ? r * 0.46 : r * 0.54;
  const rimG = ctx.createLinearGradient(cx - rimR, cy - rimR, cx + rimR, cy + rimR);
  rimG.addColorStop(0, '#f8fafc');
  rimG.addColorStop(0.45, rimTint);
  rimG.addColorStop(1, '#475569');
  ctx.fillStyle = rimG;
  ctx.beginPath();
  ctx.arc(cx, cy, rimR, 0, Math.PI * 2);
  ctx.fill();

  // Deep dish brake shadow ring + hand-hole vents
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(cx, cy, rimR * 0.68, 0, Math.PI * 2);
  ctx.fill();

  const holes = style === 'caster' ? 4 : 6;
  for (let h = 0; h < holes; h++) {
    const a = rotRad + (h / holes) * Math.PI * 2;
    ctx.fillStyle = rimTint;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * (rimR * 0.52), cy + Math.sin(a) * (rimR * 0.52), Math.max(1.1, rimR * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }

  // Lug bolts + center hub cap
  const hubColor = style === 'dual' ? '#94a3b8' : rimTint;
  ctx.fillStyle = hubColor;
  ctx.beginPath();
  ctx.arc(cx, cy, rimR * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.4, rimR * 0.14), 0, Math.PI * 2);
  ctx.fill();
}

function drawTrackBelt(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  w: number,
  h: number,
  elapsed: number,
): void {
  const r = h * 0.48;
  // Steel cleat outer crawler belt
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x, groundY - h, w, h, r);
  ctx.fill();
  ctx.stroke();

  // Moving grouser cleats
  const offset = (elapsed * 70) % 10;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.4;
  for (let gx = x + 6 + offset; gx < x + w - 4; gx += 10) {
    ctx.beginPath();
    ctx.moveTo(gx, groundY - h - 1);
    ctx.lineTo(gx, groundY - h + 3);
    ctx.moveTo(gx, groundY - 3);
    ctx.lineTo(gx, groundY + 1);
    ctx.stroke();
  }

  // Drive sprocket + idler + 4 bogie wheels
  const wheelY = groundY - h * 0.5;
  const wheelCount = 5;
  for (let i = 0; i < wheelCount; i++) {
    const wx = x + r + ((w - r * 2) * i) / (wheelCount - 1);
    const wr = i === 0 || i === wheelCount - 1 ? r * 0.78 : r * 0.62;
    drawTire(ctx, wx, wheelY, wr, 'offroad', elapsed * 7.5, '#f59e0b');
  }
}

function drawMetallicPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  radius = 4,
): void {
  ctx.fillStyle = baseColor;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  // Studio automotive top-lit clearcoat reflection + bottom rocker shading
  const coat = ctx.createLinearGradient(x, y, x, y + h);
  coat.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
  coat.addColorStop(0.28, 'rgba(255, 255, 255, 0.08)');
  coat.addColorStop(0.65, 'rgba(0, 0, 0, 0.04)');
  coat.addColorStop(1, 'rgba(0, 0, 0, 0.36)');
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function drawChromeStack(ctx: CanvasRenderingContext2D, x: number, baseY: number, height: number): void {
  const stackG = ctx.createLinearGradient(x - 2, baseY, x + 3, baseY);
  stackG.addColorStop(0, '#64748b');
  stackG.addColorStop(0.45, '#f8fafc');
  stackG.addColorStop(1, '#475569');
  ctx.fillStyle = stackG;
  ctx.fillRect(x, baseY - height, 4.2, height);
  // Perforated heat shield wrap
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(x - 0.8, baseY - height * 0.72, 5.8, height * 0.56);
  // Curved exhaust tip
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 2.1, baseY - height);
  ctx.quadraticCurveTo(x + 1, baseY - height - 5, x - 3, baseY - height - 5);
  ctx.stroke();
}

function drawCabWindow(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
): void {
  ctx.save();
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();

  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));

  const glassG = ctx.createLinearGradient(minX, minY, maxX, maxY);
  glassG.addColorStop(0, '#0f172a');
  glassG.addColorStop(0.45, '#1e3a5f');
  glassG.addColorStop(1, '#334155');
  ctx.fillStyle = glassG;
  ctx.fill();

  ctx.clip();
  // Interior seat & steering wheel silhouette
  ctx.fillStyle = 'rgba(2, 6, 12, 0.55)';
  ctx.fillRect(minX + 2, minY + (maxY - minY) * 0.42, (maxX - minX) * 0.36, (maxY - minY) * 0.6);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(maxX - 4, maxY - 2);
  ctx.lineTo(maxX - 9, minY + (maxY - minY) * 0.52);
  ctx.stroke();

  // Crisp diagonal sky reflection
  ctx.fillStyle = 'rgba(224, 242, 254, 0.26)';
  ctx.beginPath();
  ctx.moveTo(minX + (maxX - minX) * 0.25, minY - 2);
  ctx.lineTo(minX + (maxX - minX) * 0.58, minY - 2);
  ctx.lineTo(minX + (maxX - minX) * 0.2, maxY + 2);
  ctx.lineTo(minX - 2, maxY + 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
}

function drawDoorTrimAndBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  accent: string,
  fleetLabel: string,
  modelBadge: string,
): void {
  // DOT red/white conspicuity stripe along sill
  for (let i = 0; i < w - 4; i += 8) {
    ctx.fillStyle = (i / 8) % 2 === 0 ? '#ef4444' : '#f8fafc';
    ctx.fillRect(x + i, y + 10, Math.min(6, w - i), 2.2);
  }
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, w, 2.2);
  if (fleetLabel) {
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 6.5px ui-monospace, monospace';
    ctx.fillText(fleetLabel.slice(0, 18), x + 2, y + 8);
  }
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = 'bold 5.5px sans-serif';
  ctx.fillText(modelBadge, x + 2, y - 3);
}

function drawCurvedSnowBlade(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  h: number,
  reach: number,
  accentColor: string,
  isVBlade = false,
): void {
  // Hydraulic A-frame push arms
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 16, groundY - 12);
  ctx.lineTo(x + 4, groundY - 10);
  ctx.moveTo(x - 12, groundY - 22);
  ctx.lineTo(x + 6, groundY - h * 0.72);
  ctx.stroke();

  // Polished steel hydraulic ram rod
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - 6, groundY - 19);
  ctx.lineTo(x + 5, groundY - h * 0.62);
  ctx.stroke();

  // Curved steel moldboard with warning orange-amber paint + cutting edge
  const bGrad = ctx.createLinearGradient(x, groundY - h, x + reach, groundY);
  bGrad.addColorStop(0, accentColor);
  bGrad.addColorStop(0.65, '#b45309');
  bGrad.addColorStop(1, '#475569');
  ctx.fillStyle = bGrad;
  ctx.beginPath();
  ctx.moveTo(x, groundY - h);
  if (isVBlade) {
    ctx.lineTo(x + reach * 1.05, groundY - h * 0.45);
    ctx.lineTo(x + reach * 0.85, groundY);
  } else {
    ctx.quadraticCurveTo(x + reach * 1.18, groundY - h * 0.46, x + reach, groundY);
  }
  ctx.lineTo(x - 2, groundY);
  ctx.closePath();
  ctx.fill();

  // Hardened steel scraper shoe at bottom edge
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(x - 2, groundY - 3, reach + 2, 3);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 2, groundY - 3, reach + 2, 3);

  // Tall fiberglass orange visibility guide marker wand
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x + 3, groundY - h);
  ctx.lineTo(x + 4, groundY - h - 14);
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(x + 4, groundY - h - 14, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawWestCoastMirrors(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 4, y);
  ctx.moveTo(x, y + 11);
  ctx.lineTo(x + 4, y + 11);
  ctx.stroke();
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(x + 3, y - 1, 2.5, 13);
}

// ============================================================================
// INDIVIDUAL REAL-MODEL VEHICLES
// ============================================================================

function renderMackGranitePlow(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3 + Math.sin(elapsed * 24) * 0.6;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 75, y);
  ctx.scale(rigScale, rigScale);
  ctx.rotate(Math.sin(elapsed * 14) * 0.012);
  ctx.translate(-(rigX + 75), -y);

  drawGroundShadow(ctx, rigX - 30, rigX + 152, y, 8);
  drawHeadlightCone(ctx, rigX + 118, y - 24, 175);

  // Rear municipal stainless salt spreader & V-hopper dump bed (angled ribs)
  drawMetallicPanel(ctx, rigX - 24, y - 40, 74, 24, '#334155', 3);
  ctx.fillStyle = '#cbd5e1'; // Top peaked salt tarp load
  ctx.beginPath();
  ctx.moveTo(rigX - 20, y - 40);
  ctx.lineTo(rigX + 8, y - 47);
  ctx.lineTo(rigX + 46, y - 40);
  ctx.closePath();
  ctx.fill();
  for (let r = 0; r < 5; r++) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(rigX - 16 + r * 14, y - 39, 2.5, 22);
  }
  // Rear tailgate spinner assembly
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX - 28, y - 22, 6, 12);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(rigX - 31, y - 12, 8, 3);

  // Tandem axle steel C-channel chassis frame
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX - 24, y - 16, 146, 5);

  // Chrome vertical Mack exhaust stack
  drawChromeStack(ctx, rigX + 49, y - 20, 34);

  // Mack Granite Day-Cab + Bold Sloped Bulldog Hood
  drawMetallicPanel(ctx, rigX + 52, y - 48, 38, 32, primaryColor, 4);
  drawMetallicPanel(ctx, rigX + 88, y - 33, 30, 17, primaryColor, 3);
  // Chrome vertical waterfall grille + Mack Bulldog ornament
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(rigX + 115, y - 32, 4, 15);
  ctx.fillStyle = '#334155';
  for (let g = 0; g < 4; g++) ctx.fillRect(rigX + 116, y - 30 + g * 3.4, 2.5, 1.5);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(rigX + 116, y - 34, 1.4, 0, Math.PI * 2);
  ctx.fill();

  // Heavy front chrome bumper + twin headlamps
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(rigX + 115, y - 17, 7, 6);
  ctx.fillStyle = '#fef9c3';
  ctx.fillRect(rigX + 117, y - 25, 2.5, 5);

  // Windshield + Door Window
  drawCabWindow(ctx, [
    [rigX + 68, y - 44],
    [rigX + 86, y - 44],
    [rigX + 90, y - 33],
    [rigX + 68, y - 33],
  ]);
  drawWestCoastMirrors(ctx, rigX + 82, y - 43);

  drawDoorTrimAndBadge(ctx, rigX - 16, y - 30, 102, accentColor, fleetLabel, 'MACK GRANITE 6x4');
  drawLightbarAndStrobe(ctx, rigX + 61, y - 51, 20, elapsed, 'amber-blue');

  // Heavy 12-ft curved municipal snowplow
  drawCurvedSnowBlade(ctx, rigX + 120, y, 30, 26, accentColor, false);

  // 6x4 tandem rear + steer tires
  drawTire(ctx, rigX - 8, y - 10, 10.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 16, y - 10, 10.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 98, y - 10.5, 10.5, 'highway', wheelRot);

  ctx.restore();
}

function renderOshkoshHBlower(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3 + Math.sin(elapsed * 26) * 0.5;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 75, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 75), -y);

  drawGroundShadow(ctx, rigX - 24, rigX + 148, y, 8);
  drawHeadlightCone(ctx, rigX + 98, y - 42, 165);

  // Oversized rear Caterpillar engine cowling (airport high-visibility yellow/orange)
  drawMetallicPanel(ctx, rigX - 18, y - 46, 78, 30, accentColor, 4);
  for (let v = 0; v < 5; v++) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(rigX - 8 + v * 12, y - 40, 6, 16);
  }
  drawChromeStack(ctx, rigX + 4, y - 46, 18);

  // Forward-control Oshkosh H-Series high cab over front axle
  drawMetallicPanel(ctx, rigX + 58, y - 52, 42, 36, accentColor, 4);
  ctx.fillStyle = primaryColor;
  ctx.fillRect(rigX + 58, y - 24, 42, 8);
  drawCabWindow(ctx, [
    [rigX + 76, y - 48],
    [rigX + 98, y - 48],
    [rigX + 98, y - 29],
    [rigX + 76, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 64, y - 55, 28, elapsed, 'amber');

  // Towering curved airport snow chute casting snow up
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(rigX + 114, y - 28);
  ctx.quadraticCurveTo(rigX + 112, y - 64, rigX + 132, y - 66);
  ctx.stroke();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Dual Ribbon Rotary Auger Head
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(rigX + 102, y - 34, 34, 32);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.2;
  for (let b = 0; b < 4; b++) {
    const spin = elapsed * 24 + b * 1.57;
    const ay = y - 18 + Math.sin(spin) * 11;
    ctx.beginPath();
    ctx.moveTo(rigX + 106, y - 18);
    ctx.lineTo(rigX + 134, ay);
    ctx.stroke();
  }

  drawDoorTrimAndBadge(ctx, rigX - 10, y - 28, 102, '#0f172a', fleetLabel, 'OSHKOSH H-SERIES');
  drawTire(ctx, rigX + 6, y - 12, 12, 'offroad', wheelRot, accentColor);
  drawTire(ctx, rigX + 80, y - 12, 12, 'offroad', wheelRot, accentColor);

  ctx.restore();
}

function renderCat950Loader(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 12;

  ctx.save();
  ctx.translate(rigX + 70, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 70), -y);

  drawGroundShadow(ctx, rigX - 18, rigX + 145, y, 8);
  drawHeadlightCone(ctx, rigX + 82, y - 48, 155);

  // CAT Rear Counterweight + Engine Hood
  drawMetallicPanel(ctx, rigX - 12, y - 40, 56, 24, '#eab308', 4);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX - 14, y - 32, 14, 16);
  drawChromeStack(ctx, rigX + 14, y - 40, 14);

  // ROPS Enclosed Cab
  drawMetallicPanel(ctx, rigX + 42, y - 54, 36, 38, '#1e293b', 3);
  drawCabWindow(ctx, [
    [rigX + 48, y - 50],
    [rigX + 74, y - 50],
    [rigX + 75, y - 26],
    [rigX + 47, y - 26],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 52, y - 57, 16, elapsed, 'beacon-rotary');

  // Articulated Front Loader Arms & Hydraulic Pistons
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(rigX + 70, y - 32);
  ctx.lineTo(rigX + 114, y - 18);
  ctx.stroke();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rigX + 68, y - 40);
  ctx.lineTo(rigX + 112, y - 24);
  ctx.stroke();

  // Giant Box Containment Snow Pusher
  drawMetallicPanel(ctx, rigX + 108, y - 34, 34, 32, '#eab308', 2);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX + 108, y - 4, 34, 4);
  drawDoorTrimAndBadge(ctx, rigX - 4, y - 28, 72, '#0f172a', fleetLabel, 'CAT 950M PUSHER');

  drawTire(ctx, rigX + 12, y - 13, 13, 'offroad', wheelRot, '#eab308');
  drawTire(ctx, rigX + 86, y - 13, 13, 'offroad', wheelRot, '#eab308');
  ctx.restore();
}

function renderUnimogU530(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3 + Math.sin(elapsed * 22) * 0.5;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 65, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 65), -y);

  drawGroundShadow(ctx, rigX - 18, rigX + 132, y, 7);
  drawHeadlightCone(ctx, rigX + 94, y - 26, 150);

  // Rear flatbed & hydraulic pack
  drawMetallicPanel(ctx, rigX - 10, y - 34, 58, 16, '#475569', 2);
  drawMetallicPanel(ctx, rigX + 46, y - 48, 48, 32, '#ea580c', 3);
  drawCabWindow(ctx, [
    [rigX + 62, y - 44],
    [rigX + 88, y - 44],
    [rigX + 92, y - 29],
    [rigX + 62, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 54, y - 51, 20, elapsed, 'amber');
  drawCurvedSnowBlade(ctx, rigX + 96, y, 26, 22, accentColor || '#f59e0b', true);
  drawDoorTrimAndBadge(ctx, rigX + 2, y - 28, 74, primaryColor, fleetLabel, 'UNIMOG U530 V-PLOW');

  // Portal axle high-clearance Michelin offroad tires
  drawTire(ctx, rigX + 10, y - 12, 12, 'offroad', wheelRot, '#ea580c');
  drawTire(ctx, rigX + 76, y - 12, 12, 'offroad', wheelRot, '#ea580c');
  ctx.restore();
}

function renderPistenBully600(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;

  ctx.save();
  ctx.translate(rigX + 68, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 68), -y);

  drawGroundShadow(ctx, rigX - 16, rigX + 138, y, 7);
  drawHeadlightCone(ctx, rigX + 88, y - 42, 175, 'rgba(224, 242, 254, 0.45)');

  // Tracked chassis + iconic red PistenBully cab
  drawTrackBelt(ctx, rigX + 6, y - 2, 92, 18, elapsed);
  drawMetallicPanel(ctx, rigX - 6, y - 34, 54, 18, '#dc2626', 3);
  // Sloped glass dome cabin
  drawMetallicPanel(ctx, rigX + 46, y - 48, 44, 32, '#b91c1c', 4);
  drawCabWindow(ctx, [
    [rigX + 56, y - 45],
    [rigX + 86, y - 45],
    [rigX + 89, y - 24],
    [rigX + 52, y - 24],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 55, y - 51, 22, elapsed, 'amber');
  // Hydraulic 12-way blade
  drawCurvedSnowBlade(ctx, rigX + 96, y, 28, 28, '#dc2626', false);
  // Rear FlexTiller finisher
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(rigX - 24, y - 9, 20, 7);

  drawDoorTrimAndBadge(ctx, rigX + 2, y - 28, 72, '#f8fafc', fleetLabel, 'PISTENBULLY 600');
  ctx.restore();
}

function renderFordF550Plow(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3 + Math.sin(elapsed * 26) * 0.5;
  const wheelRot = elapsed * 16;

  ctx.save();
  ctx.translate(rigX + 68, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 68), -y);

  drawGroundShadow(ctx, rigX - 14, rigX + 130, y, 7);
  drawHeadlightCone(ctx, rigX + 104, y - 20, 155);

  // Stake utility bed + poly salt hopper
  drawMetallicPanel(ctx, rigX - 8, y - 30, 56, 16, primaryColor, 2);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(rigX - 4, y - 30);
  ctx.lineTo(rigX + 18, y - 39);
  ctx.lineTo(rigX + 42, y - 30);
  ctx.closePath();
  ctx.fill();

  // Super Duty crew cab & squared chiseled nose
  drawMetallicPanel(ctx, rigX + 48, y - 41, 38, 27, primaryColor, 4);
  drawMetallicPanel(ctx, rigX + 84, y - 29, 22, 15, primaryColor, 3);
  drawCabWindow(ctx, [
    [rigX + 56, y - 38],
    [rigX + 82, y - 38],
    [rigX + 85, y - 28],
    [rigX + 56, y - 28],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 54, y - 44, 22, elapsed, 'amber-blue');
  drawCurvedSnowBlade(ctx, rigX + 108, y, 22, 18, '#dc2626', true);
  drawDoorTrimAndBadge(ctx, rigX + 6, y - 24, 82, accentColor, fleetLabel, 'FORD F-550 V-XT');

  drawTire(ctx, rigX + 10, y - 8.5, 8.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 90, y - 8.5, 8.5, 'highway', wheelRot);
  ctx.restore();
}

function renderVactor2100i(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 75, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 75), -y);

  drawGroundShadow(ctx, rigX - 24, rigX + 145, y, 8);
  drawHeadlightCone(ctx, rigX + 114, y - 22, 150);

  // Huge cylindrical stainless vacuum debris tank
  const tankG = ctx.createLinearGradient(rigX - 20, y - 50, rigX - 20, y - 14);
  tankG.addColorStop(0, '#bae6fd');
  tankG.addColorStop(0.35, '#0284c7');
  tankG.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = tankG;
  ctx.beginPath();
  ctx.roundRect(rigX - 22, y - 48, 86, 32, 14);
  ctx.fill();

  // Freightliner 114SD Cab + Sloped Nose
  drawMetallicPanel(ctx, rigX + 66, y - 44, 34, 28, '#e2e8f0', 4);
  drawMetallicPanel(ctx, rigX + 98, y - 31, 22, 15, '#cbd5e1', 3);
  drawCabWindow(ctx, [
    [rigX + 76, y - 41],
    [rigX + 96, y - 41],
    [rigX + 99, y - 30],
    [rigX + 76, y - 30],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 70, y - 47, 20, elapsed, 'amber-blue');

  // Front articulated telescoping 8-inch suction boom lowering into basin water
  const boomOsc = Math.sin(elapsed * 8) * 3;
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(rigX + 100, y - 46);
  ctx.lineTo(rigX + 132, y - 56 + boomOsc);
  ctx.lineTo(rigX + 138, y - 6);
  ctx.stroke();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(rigX + 138, y - 4, 8 + Math.sin(elapsed * 20) * 2, Math.PI, 0);
  ctx.stroke();

  drawDoorTrimAndBadge(ctx, rigX - 10, y - 28, 96, accentColor, fleetLabel, 'VACTOR 2100i');
  drawTire(ctx, rigX - 6, y - 10, 10, 'dual', wheelRot);
  drawTire(ctx, rigX + 18, y - 10, 10, 'dual', wheelRot);
  drawTire(ctx, rigX + 104, y - 10, 10, 'highway', wheelRot);
  ctx.restore();
}

function renderFreightlinerVacCon(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 72, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 72), -y);

  drawGroundShadow(ctx, rigX - 22, rigX + 140, y, 7);
  drawMetallicPanel(ctx, rigX - 18, y - 44, 78, 28, '#0f766e', 10);
  drawMetallicPanel(ctx, rigX + 62, y - 42, 34, 26, '#f8fafc', 4);
  drawMetallicPanel(ctx, rigX + 94, y - 30, 20, 14, '#e2e8f0', 3);
  drawCabWindow(ctx, [
    [rigX + 72, y - 39],
    [rigX + 91, y - 39],
    [rigX + 94, y - 29],
    [rigX + 72, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 66, y - 45, 20, elapsed, 'amber');
  // Hydro-jet reel on nose + suction hose
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(rigX + 114, y - 20);
  ctx.quadraticCurveTo(rigX + 134, y - 16, rigX + 132, y - 2);
  ctx.stroke();

  drawDoorTrimAndBadge(ctx, rigX - 6, y - 26, 92, accentColor || primaryColor, fleetLabel, 'VAC-CON M2-106');
  drawTire(ctx, rigX - 2, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 22, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 100, y - 9.5, 9.5, 'highway', wheelRot);
  ctx.restore();
}

function renderSqueegeeTractor(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 17;

  ctx.save();
  ctx.translate(rigX + 52, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 52), -y);

  drawGroundShadow(ctx, rigX - 10, rigX + 102, y, 6);
  // Iconic John Deere Forest Green & Yellow Gator utility chassis
  drawMetallicPanel(ctx, rigX - 4, y - 25, 40, 14, '#15803d', 2);
  drawMetallicPanel(ctx, rigX + 34, y - 38, 34, 27, '#166534', 3);
  drawMetallicPanel(ctx, rigX + 66, y - 24, 16, 12, '#15803d', 2);
  drawCabWindow(ctx, [
    [rigX + 42, y - 35],
    [rigX + 64, y - 35],
    [rigX + 67, y - 23],
    [rigX + 42, y - 23],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 44, y - 41, 14, elapsed, 'amber');
  // Front mounted foam water squeegee pushing wave
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX + 86, y - 14, 7, 14);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(rigX + 91, y - 10, 4, 10);

  drawDoorTrimAndBadge(ctx, rigX + 2, y - 20, 62, '#facc15', fleetLabel, 'DEERE GATOR');
  drawTire(ctx, rigX + 10, y - 7.5, 7.5, 'offroad', wheelRot, '#facc15');
  drawTire(ctx, rigX + 68, y - 7.5, 7.5, 'offroad', wheelRot, '#facc15');
  ctx.restore();
}

function renderInternationalBrineRig(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 70, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 70), -y);

  drawGroundShadow(ctx, rigX - 24, rigX + 132, y, 7);
  drawHeadlightCone(ctx, rigX + 108, y - 22, 150);

  // Anti-Ice Polyethylene Translucent Tank + Steel Saddle Straps
  const g = ctx.createLinearGradient(rigX - 20, y - 44, rigX - 20, y - 16);
  g.addColorStop(0, '#e0f2fe');
  g.addColorStop(0.5, '#38bdf8');
  g.addColorStop(1, '#0284c7');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(rigX - 20, y - 44, 76, 26, 8);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  for (const sx of [rigX - 4, rigX + 20, rigX + 42]) {
    ctx.beginPath();
    ctx.moveTo(sx, y - 44);
    ctx.lineTo(sx, y - 18);
    ctx.stroke();
  }

  // International HV607 Cab
  drawMetallicPanel(ctx, rigX + 58, y - 44, 34, 28, primaryColor, 4);
  drawMetallicPanel(ctx, rigX + 90, y - 32, 22, 16, primaryColor, 3);
  drawCabWindow(ctx, [
    [rigX + 70, y - 40],
    [rigX + 89, y - 40],
    [rigX + 92, y - 30],
    [rigX + 70, y - 30],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 62, y - 47, 20, elapsed, 'amber-blue');

  // Front Heated De-Ice Breaker Drum + Rear Spray Bar Mist
  ctx.save();
  ctx.translate(rigX + 120, y - 9);
  ctx.rotate(elapsed * 20);
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(8, 0);
  ctx.moveTo(0, -8);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.restore();

  drawDoorTrimAndBadge(ctx, rigX - 10, y - 26, 94, accentColor || '#f97316', fleetLabel, 'INTL HV607 BRINE');
  drawTire(ctx, rigX - 2, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 22, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 98, y - 9.5, 9.5, 'highway', wheelRot);
  ctx.restore();
}

function renderPeterbilt348Salt(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 72, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 72), -y);

  drawGroundShadow(ctx, rigX - 22, rigX + 136, y, 7);
  drawHeadlightCone(ctx, rigX + 110, y - 22, 155);
  drawMetallicPanel(ctx, rigX - 18, y - 40, 74, 24, '#475569', 3);
  drawChromeStack(ctx, rigX + 54, y - 18, 36);
  // Iconic long squared Peterbilt 348 aluminum hood
  drawMetallicPanel(ctx, rigX + 56, y - 45, 32, 29, primaryColor, 3);
  drawMetallicPanel(ctx, rigX + 86, y - 34, 28, 18, primaryColor, 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(rigX + 111, y - 34, 4, 17);
  drawCabWindow(ctx, [
    [rigX + 64, y - 41],
    [rigX + 85, y - 41],
    [rigX + 86, y - 32],
    [rigX + 64, y - 32],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 60, y - 48, 18, elapsed, 'amber');
  drawDoorTrimAndBadge(ctx, rigX - 10, y - 26, 94, accentColor, fleetLabel, 'PETERBILT 348');

  drawTire(ctx, rigX - 2, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 20, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 100, y - 9.5, 9.5, 'highway', wheelRot);
  ctx.restore();
}

function renderCat140MGrader(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 12;

  ctx.save();
  ctx.translate(rigX + 75, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 75), -y);

  drawGroundShadow(ctx, rigX - 20, rigX + 152, y, 7);
  drawHeadlightCone(ctx, rigX + 94, y - 36, 150);

  // Rear engine bay + high-mount scarifier cab
  drawMetallicPanel(ctx, rigX - 16, y - 36, 48, 20, '#eab308', 3);
  drawChromeStack(ctx, rigX + 6, y - 36, 14);
  drawMetallicPanel(ctx, rigX + 30, y - 54, 34, 38, '#eab308', 3);
  drawCabWindow(ctx, [
    [rigX + 34, y - 50],
    [rigX + 60, y - 50],
    [rigX + 62, y - 24],
    [rigX + 34, y - 24],
  ]);
  // Goose-neck main frame beam stretching forward
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(rigX + 60, y - 36);
  ctx.lineTo(rigX + 128, y - 24);
  ctx.lineTo(rigX + 132, y - 11);
  ctx.stroke();

  // Mid-chassis serrated ice scarifier moldboard
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(rigX + 74, y - 18);
  ctx.lineTo(rigX + 100, y - 16);
  ctx.lineTo(rigX + 94, y);
  ctx.lineTo(rigX + 70, y);
  ctx.closePath();
  ctx.fill();

  drawLightbarAndStrobe(ctx, rigX + 36, y - 57, 18, elapsed, 'beacon-rotary');
  drawDoorTrimAndBadge(ctx, rigX - 8, y - 25, 62, '#0f172a', fleetLabel, 'CAT 140M GRADER');

  drawTire(ctx, rigX - 4, y - 11, 11, 'offroad', wheelRot, '#eab308');
  drawTire(ctx, rigX + 20, y - 11, 11, 'offroad', wheelRot, '#eab308');
  drawTire(ctx, rigX + 130, y - 10, 10, 'offroad', wheelRot, '#eab308');
  ctx.restore();
}

function renderZamboni552(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 60, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 60), -y);

  drawGroundShadow(ctx, rigX - 10, rigX + 110, y, 6);
  // Iconic square snow hopper box (royal blue + crisp white stripes)
  drawMetallicPanel(ctx, rigX - 4, y - 40, 80, 26, '#1d4ed8', 4);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(rigX, y - 34, 72, 4);
  // Operator pedestal seat & steering wheel in rear
  drawMetallicPanel(ctx, rigX + 8, y - 52, 22, 12, '#0f172a', 2);
  drawLightbarAndStrobe(ctx, rigX + 68, y - 43, 12, elapsed, 'amber');
  // Under-rear conditioner blade & towel bar
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(rigX - 10, y - 7, 18, 6);

  drawDoorTrimAndBadge(ctx, rigX + 4, y - 24, 68, '#f8fafc', fleetLabel, 'ZAMBONI 552AC');
  drawTire(ctx, rigX + 14, y - 9, 9, 'highway', wheelRot, '#e2e8f0');
  drawTire(ctx, rigX + 64, y - 9, 9, 'highway', wheelRot, '#e2e8f0');
  ctx.restore();
}

function renderJetDryerOrSteamTruck(rc: ClearingRenderContext, isJet: boolean): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 70, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 70), -y);

  drawGroundShadow(ctx, rigX - 20, rigX + 136, y, 7);
  drawHeadlightCone(ctx, rigX + 102, y - 22, 145);

  if (isJet) {
    // Turbine pod + heat flame jet angled toward ice in front
    drawMetallicPanel(ctx, rigX - 12, y - 38, 62, 22, '#dc2626', 6);
    const jetG = ctx.createLinearGradient(rigX + 104, y - 14, rigX + 170, y);
    jetG.addColorStop(0, 'rgba(251, 146, 60, 0.85)');
    jetG.addColorStop(0.45, 'rgba(245, 158, 11, 0.35)');
    jetG.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = jetG;
    ctx.beginPath();
    ctx.moveTo(rigX + 104, y - 18);
    ctx.lineTo(rigX + 174, y - 2);
    ctx.lineTo(rigX + 104, y - 4);
    ctx.closePath();
    ctx.fill();
  } else {
    // Kenworth Boiler Vessel
    drawMetallicPanel(ctx, rigX - 16, y - 42, 68, 26, '#475569', 8);
    drawChromeStack(ctx, rigX + 6, y - 42, 14);
  }

  drawMetallicPanel(ctx, rigX + 52, y - 42, 34, 26, primaryColor, 4);
  drawMetallicPanel(ctx, rigX + 84, y - 30, 22, 14, primaryColor, 3);
  drawCabWindow(ctx, [
    [rigX + 62, y - 39],
    [rigX + 82, y - 39],
    [rigX + 85, y - 29],
    [rigX + 62, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 56, y - 45, 20, elapsed, 'amber');
  drawDoorTrimAndBadge(ctx, rigX - 4, y - 24, 86, accentColor, fleetLabel, isJet ? 'F-650 JET DRYER' : 'KENWORTH T370');
  drawTire(ctx, rigX + 4, y - 9, 9, 'dual', wheelRot);
  drawTire(ctx, rigX + 92, y - 9, 9, 'highway', wheelRot);
  ctx.restore();
}

function renderElginPelicanSweeper(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 64, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 64), -y);

  drawGroundShadow(ctx, rigX - 12, rigX + 114, y, 6);
  // Iconic Elgin Pelican forward-hopper sweeping body
  drawMetallicPanel(ctx, rigX - 4, y - 42, 50, 26, accentColor || '#f59e0b', 6);
  drawMetallicPanel(ctx, rigX + 44, y - 46, 36, 32, primaryColor || '#1e293b', 4);
  drawMetallicPanel(ctx, rigX + 76, y - 36, 26, 22, accentColor || '#f59e0b', 5);
  drawCabWindow(ctx, [
    [rigX + 52, y - 43],
    [rigX + 77, y - 43],
    [rigX + 79, y - 24],
    [rigX + 52, y - 24],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 50, y - 49, 18, elapsed, 'amber');

  // Spinning under-gutter rotating rotary steel bristle broom
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(rigX + 66, y - 2, 18, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 1.6;
  for (let b = -14; b <= 14; b += 4) {
    const sway = Math.sin(elapsed * 26 + b) * 3;
    ctx.beginPath();
    ctx.moveTo(rigX + 66 + b, y - 10);
    ctx.lineTo(rigX + 66 + b + sway, y);
    ctx.stroke();
  }

  drawDoorTrimAndBadge(ctx, rigX + 2, y - 28, 72, '#0f172a', fleetLabel, 'ELGIN PELICAN');
  // 3-wheel Pelican layout: tiny rear caster, oversized drive wheels
  drawTire(ctx, rigX + 6, y - 6, 6, 'caster', wheelRot);
  drawTire(ctx, rigX + 38, y - 11.5, 11.5, 'offroad', wheelRot);
  drawTire(ctx, rigX + 86, y - 10, 10, 'offroad', wheelRot);
  ctx.restore();
}

function renderFreightlinerLeafVac(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 72, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 72), -y);

  drawGroundShadow(ctx, rigX - 20, rigX + 142, y, 7);
  // Perforated vented steel leaf collection box body
  drawMetallicPanel(ctx, rigX - 18, y - 48, 76, 32, '#15803d', 3);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.fillRect(rigX - 12, y - 44, 64, 10);
  // Freightliner M2 cab
  drawMetallicPanel(ctx, rigX + 60, y - 42, 34, 26, '#f8fafc', 4);
  drawMetallicPanel(ctx, rigX + 92, y - 30, 20, 14, '#e2e8f0', 3);
  drawCabWindow(ctx, [
    [rigX + 70, y - 39],
    [rigX + 89, y - 39],
    [rigX + 92, y - 29],
    [rigX + 70, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 64, y - 45, 18, elapsed, 'amber');

  // Front articulated ODB leaf vacuum snorkel
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(rigX + 104, y - 34);
  ctx.quadraticCurveTo(rigX + 132, y - 28, rigX + 134, y - 4);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.ellipse(rigX + 134, y - 3, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  drawDoorTrimAndBadge(ctx, rigX - 8, y - 26, 94, accentColor || '#f59e0b', fleetLabel, 'ODB LEAF VAC M2');
  drawTire(ctx, rigX - 2, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 20, y - 9.5, 9.5, 'dual', wheelRot);
  drawTire(ctx, rigX + 98, y - 9.5, 9.5, 'highway', wheelRot);
  ctx.restore();
}

function renderJohnDeere5075E(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 12;

  ctx.save();
  ctx.translate(rigX + 64, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 64), -y);

  drawGroundShadow(ctx, rigX - 26, rigX + 124, y, 7);
  // Towed leaf collection trailer behind tractor
  drawMetallicPanel(ctx, rigX - 24, y - 38, 52, 22, '#1e293b', 3);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rigX + 28, y - 16);
  ctx.lineTo(rigX + 42, y - 14);
  ctx.stroke();

  // Deere 5075E Hood + ROPS Cab
  drawMetallicPanel(ctx, rigX + 40, y - 46, 32, 30, '#16a34a', 3);
  drawMetallicPanel(ctx, rigX + 70, y - 32, 30, 16, '#16a34a', 3);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(rigX + 70, y - 24, 30, 3);
  drawCabWindow(ctx, [
    [rigX + 45, y - 43],
    [rigX + 68, y - 43],
    [rigX + 69, y - 24],
    [rigX + 45, y - 24],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 48, y - 49, 14, elapsed, 'beacon-rotary');
  drawDoorTrimAndBadge(ctx, rigX - 18, y - 28, 72, '#facc15', fleetLabel, 'JOHN DEERE 5075E');

  drawTire(ctx, rigX + 2, y - 8, 8, 'highway', wheelRot);
  drawTire(ctx, rigX + 52, y - 13, 13, 'tractor', wheelRot, '#facc15');
  drawTire(ctx, rigX + 94, y - 8.5, 8.5, 'offroad', wheelRot, '#facc15');
  ctx.restore();
}

function renderBobcatS650(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 16;

  ctx.save();
  ctx.translate(rigX + 52, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 52), -y);

  drawGroundShadow(ctx, rigX - 8, rigX + 96, y, 6);
  drawMetallicPanel(ctx, rigX + 8, y - 34, 46, 22, '#f8fafc', 4);
  drawMetallicPanel(ctx, rigX + 18, y - 46, 28, 16, '#1e293b', 3);
  drawCabWindow(ctx, [
    [rigX + 26, y - 43],
    [rigX + 44, y - 43],
    [rigX + 45, y - 28],
    [rigX + 26, y - 28],
  ]);
  // Orange loader boom + rotary angle broom
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(rigX + 14, y - 26);
  ctx.lineTo(rigX + 64, y - 12);
  ctx.stroke();
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(rigX + 74, y - 9, 9.5, 0, Math.PI * 2);
  ctx.fill();
  drawDoorTrimAndBadge(ctx, rigX + 10, y - 24, 42, '#f97316', fleetLabel, 'BOBCAT S650');

  drawTire(ctx, rigX + 18, y - 9, 9, 'offroad', wheelRot, '#f97316');
  drawTire(ctx, rigX + 46, y - 9, 9, 'offroad', wheelRot, '#f97316');
  ctx.restore();
}

function renderForestryChipperRig(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 13;

  ctx.save();
  ctx.translate(rigX + 70, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 70), -y);

  drawGroundShadow(ctx, rigX - 24, rigX + 128, y, 7);
  // Towed Vermeer BC1500 Brush Chipper
  drawMetallicPanel(ctx, rigX - 22, y - 28, 36, 16, '#eab308', 3);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX - 32, y - 22, 12, 10);
  // Forestry chip box on Ford F-450
  drawMetallicPanel(ctx, rigX + 20, y - 42, 42, 26, primaryColor, 3);
  drawMetallicPanel(ctx, rigX + 62, y - 40, 32, 24, '#f8fafc', 3);
  drawMetallicPanel(ctx, rigX + 92, y - 29, 18, 13, '#f8fafc', 3);
  drawCabWindow(ctx, [
    [rigX + 70, y - 37],
    [rigX + 89, y - 37],
    [rigX + 91, y - 28],
    [rigX + 70, y - 28],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 66, y - 43, 18, elapsed, 'amber');
  drawDoorTrimAndBadge(ctx, rigX + 24, y - 26, 68, accentColor, fleetLabel, 'F-450 + VERMEER');

  drawTire(ctx, rigX - 4, y - 8, 8, 'offroad', wheelRot, '#eab308');
  drawTire(ctx, rigX + 36, y - 9, 9, 'dual', wheelRot);
  drawTire(ctx, rigX + 98, y - 9, 9, 'highway', wheelRot);
  ctx.restore();
}

function renderFreightlinerFanTruck(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const y = height - 3;
  const wheelRot = elapsed * 14;

  ctx.save();
  ctx.translate(rigX + 68, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 68), -y);

  drawGroundShadow(ctx, rigX - 18, rigX + 128, y, 7);
  // High-volume jet-shroud fog dispersal turbine mounted on flatbed
  drawMetallicPanel(ctx, rigX - 10, y - 22, 58, 8, '#334155', 2);
  drawMetallicPanel(ctx, rigX - 4, y - 46, 42, 24, '#0284c7', 12);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rigX + 34, y - 45, 5, 22);
  // Airflow shear streamlines exiting forward shroud
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.62)';
  ctx.lineWidth = 1.6;
  for (let s = 0; s < 5; s++) {
    const sy = y - 42 + s * 5;
    ctx.beginPath();
    ctx.moveTo(rigX + 42, sy);
    ctx.quadraticCurveTo(rigX + 125, sy + Math.sin(elapsed * 18 + s) * 6, rigX + 220, sy - 8);
    ctx.stroke();
  }

  drawMetallicPanel(ctx, rigX + 48, y - 42, 34, 26, primaryColor, 4);
  drawMetallicPanel(ctx, rigX + 80, y - 30, 20, 14, primaryColor, 3);
  drawCabWindow(ctx, [
    [rigX + 58, y - 39],
    [rigX + 78, y - 39],
    [rigX + 80, y - 29],
    [rigX + 58, y - 29],
  ]);
  drawLightbarAndStrobe(ctx, rigX + 52, y - 45, 18, elapsed, 'amber-blue');
  drawDoorTrimAndBadge(ctx, rigX, y - 20, 84, accentColor, fleetLabel, 'TEMPEST FAN M2');

  drawTire(ctx, rigX + 8, y - 9, 9, 'dual', wheelRot);
  drawTire(ctx, rigX + 86, y - 9, 9, 'highway', wheelRot);
  ctx.restore();
}

function renderBell412Heli(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, primaryColor, accentColor, fleetLabel } = rc;
  const hoverY = Math.min(height - 70, Math.max(58, height * 0.42)) + Math.sin(elapsed * 5.5) * 6;
  const x = rigX + 60;

  ctx.save();
  ctx.translate(x, hoverY);
  ctx.scale(rigScale, rigScale);
  ctx.rotate(0.08);
  ctx.translate(-x, -hoverY);

  // Helicopter fuselage + tailboom
  drawMetallicPanel(ctx, x - 34, hoverY - 26, 64, 24, primaryColor, 11);
  ctx.fillStyle = accentColor;
  ctx.fillRect(x - 86, hoverY - 20, 56, 6);
  ctx.fillRect(x - 88, hoverY - 32, 8, 18);
  drawCabWindow(ctx, [
    [x + 6, hoverY - 24],
    [x + 28, hoverY - 12],
    [x + 26, hoverY - 4],
    [x + 4, hoverY - 4],
  ]);
  // Skids
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - 24, hoverY + 6);
  ctx.lineTo(x + 28, hoverY + 6);
  ctx.moveTo(x - 14, hoverY - 2);
  ctx.lineTo(x - 16, hoverY + 6);
  ctx.moveTo(x + 14, hoverY - 2);
  ctx.lineTo(x + 16, hoverY + 6);
  ctx.stroke();

  // Spinning 4-blade main rotor blur disc
  ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.beginPath();
  ctx.ellipse(x - 2, hoverY - 32, 72, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x - 4, hoverY - 34, 4, 8);

  if (fleetLabel) {
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 6px monospace';
    ctx.fillText('BELL 412EP', x - 26, hoverY - 8);
  }
  ctx.restore();

  // Concentric rotor downwash pressure rings hitting mist below
  const ringR = 26 + ((elapsed * 95) % 90);
  ctx.strokeStyle = `rgba(186, 230, 253, ${(0.55 * (1 - ringR / 116)).toFixed(2)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x + 10, height - 10, ringR, 9, 0, 0, Math.PI * 2);
  ctx.stroke();
}

// ============================================================================
// NON-VEHICLE & ENVIRONMENTAL CLEARING METHODS
// ============================================================================

function renderTrecanMelter(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, rigX, rigScale, fleetLabel } = rc;
  const y = height - 3;
  const x = rigX + 36;
  const wheelRot = elapsed * 10;

  ctx.save();
  ctx.translate(x + 48, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(x + 48), -y);

  drawGroundShadow(ctx, x - 10, x + 106, y, 7);
  drawMetallicPanel(ctx, x, y - 48, 88, 34, '#b91c1c', 4);
  drawMetallicPanel(ctx, x + 66, y - 44, 26, 28, '#f59e0b', 3);
  drawChromeStack(ctx, x + 76, y - 44, 16);
  // Burner roar glow
  const g = ctx.createRadialGradient(x + 34, y - 8, 4, x + 34, y - 8, 44);
  g.addColorStop(0, 'rgba(251, 146, 60, 0.72)');
  g.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - 10, y - 34, 96, 34);
  drawDoorTrimAndBadge(ctx, x + 6, y - 28, 76, '#fde047', fleetLabel, 'TRECAN 135-PD');
  drawTire(ctx, x + 18, y - 8.5, 8.5, 'highway', wheelRot);
  drawTire(ctx, x + 64, y - 8.5, 8.5, 'highway', wheelRot);
  ctx.restore();
}

function renderGormanRuppPump(rc: ClearingRenderContext): void {
  const { ctx, elapsed, height, width } = rc;
  const x = Math.min(width - 130, Math.max(48, width * 0.12));
  const y = height - 3;
  const pulse = Math.sin(elapsed * 20) * 1.4;

  drawGroundShadow(ctx, x - 8, x + 82, y, 6);
  drawMetallicPanel(ctx, x, y - 34, 62, 22, '#0284c7', 4);
  drawMetallicPanel(ctx, x + 46, y - 28, 22, 16, '#eab308', 3);
  drawTire(ctx, x + 16, y - 7, 7, 'highway', 0);
  drawTire(ctx, x + 48, y - 7, 7, 'highway', 0);
  // Suction pipe dipping right & huge pressurized discharge arc overhead
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x + 64, y - 20);
  ctx.quadraticCurveTo(x + 95, y - 22, x + 102, y - 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x + 28, y - 34);
  ctx.quadraticCurveTo(x - 20, y - 82 + pulse, x - 80, y - 6);
  ctx.stroke();
}

function renderSluiceFloodgate(rc: ClearingRenderContext): void {
  const { ctx, elapsed, duration, width, height } = rc;
  const gx = width - 38;
  const lift = Math.min(1, Math.max(0, elapsed / (duration * 0.45))) *
    (elapsed > duration * 0.78 ? Math.max(0, 1 - (elapsed - duration * 0.78) / (duration * 0.22)) : 1);
  const gateOpenH = lift * Math.min(160, Math.max(48, height * 0.45));

  ctx.fillStyle = '#334155';
  ctx.fillRect(gx - 8, Math.max(20, height - 180), 16, Math.min(180, height - 20));
  ctx.fillStyle = '#64748b';
  ctx.fillRect(gx - 5, height - gateOpenH - 54, 10, 50);

  if (lift > 0.1) {
    const rushG = ctx.createLinearGradient(gx - 30, height - 40, width, height);
    rushG.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
    rushG.addColorStop(1, 'rgba(56, 189, 248, 0.12)');
    ctx.fillStyle = rushG;
    ctx.beginPath();
    ctx.moveTo(gx - 22, height - Math.min(34, gateOpenH * 0.4));
    ctx.lineTo(width, height - 4);
    ctx.lineTo(width, height);
    ctx.lineTo(gx - 22, height);
    ctx.closePath();
    ctx.fill();
  }
}

function renderBillyGoatOrRakes(rc: ClearingRenderContext, isRake: boolean): void {
  const { ctx, elapsed, height, rigX, rigScale } = rc;
  const y = height - 3;

  ctx.save();
  ctx.translate(rigX + 45, y);
  ctx.scale(rigScale, rigScale);
  ctx.translate(-(rigX + 45), -y);

  if (!isRake) {
    // Billy Goat Force F18 Wheeled Hurricane Blower
    drawGroundShadow(ctx, rigX + 10, rigX + 76, y, 5);
    drawMetallicPanel(ctx, rigX + 20, y - 34, 42, 24, '#f97316', 10);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(rigX + 24, y - 28);
    ctx.lineTo(rigX + 4, y - 48);
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(rigX + 60, y - 16, 16, 10);
    drawTire(ctx, rigX + 24, y - 8, 8, 'offroad', elapsed * 14);
    drawTire(ctx, rigX + 54, y - 6, 6, 'caster', elapsed * 16);
    // High-velocity green/cyan air-jet lines
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.68)';
    ctx.lineWidth = 1.6;
    for (let s = 0; s < 4; s++) {
      const sy = y - 8 - s * 5;
      ctx.beginPath();
      ctx.moveTo(rigX + 76, sy);
      ctx.quadraticCurveTo(rigX + 150, sy - 6 + Math.sin(elapsed * 18 + s) * 5, rigX + 240, sy - 14);
      ctx.stroke();
    }
  } else {
    // Trio of synchronized bamboo fan-tine leaf rakes sweeping rightward
    for (let r = 0; r < 3; r++) {
      const rx = rigX + 28 + r * 36;
      const swing = Math.sin(elapsed * 10 + r * 0.9) * 0.14;
      ctx.save();
      ctx.translate(rx, y - 42);
      ctx.rotate(swing);
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-12, -46);
      ctx.lineTo(2, 28);
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.6;
      for (let t = -4; t <= 4; t++) {
        ctx.beginPath();
        ctx.moveTo(2, 26);
        ctx.lineTo(2 + t * 3.8, 42);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function renderEnvironmentalMethod(rc: ClearingRenderContext): void {
  const { ctx, methodId, width, height, elapsed, duration, rigX } = rc;
  const p = clamp(elapsed / Math.max(0.5, duration), 0, 1);
  const fade = p < 0.15 ? p / 0.15 : p > 0.85 ? (1 - p) / 0.15 : 1;

  if (methodId === 'snow_hydronic_melt') {
    // Sub-surface glowing glycol hydronic coils warming pavement bottom-up
    const wave = 0.5 + 0.5 * Math.sin(elapsed * 7);
    ctx.strokeStyle = `rgba(251, 146, 60, ${(fade * (0.45 + wave * 0.35)).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 20; x < width - 20; x += 28) {
      ctx.moveTo(x, height - 3);
      ctx.arc(x + 14, height - 3, 14, Math.PI, 0);
    }
    ctx.stroke();
    return;
  }

  if (methodId === 'snow_solar_thaw' || methodId === 'ice_solar_melt' || methodId === 'mist_solar_burnoff') {
    // Dramatic golden crepuscular sunbeams piercing down into basin
    for (let i = 0; i < 6; i++) {
      const bx = width * (0.12 + i * 0.15) + Math.sin(elapsed * 0.9 + i) * 18;
      const beamG = ctx.createLinearGradient(bx - 40, 0, bx + 90, height);
      beamG.addColorStop(0, `rgba(254, 240, 138, ${(fade * 0.24).toFixed(2)})`);
      beamG.addColorStop(0.6, `rgba(251, 191, 36, ${(fade * 0.14).toFixed(2)})`);
      beamG.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = beamG;
      ctx.beginPath();
      ctx.moveTo(bx - 18, 0);
      ctx.lineTo(bx + 24, 0);
      ctx.lineTo(bx + 125, height);
      ctx.lineTo(bx + 25, height);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (methodId === 'snow_chinook_foehn' || methodId === 'leaves_crosswind_gust' || methodId === 'mist_katabatic_breeze') {
    const tint = methodId === 'snow_chinook_foehn' ? '253, 186, 116' : '167, 243, 208';
    ctx.lineCap = 'round';
    for (let s = 0; s < 9; s++) {
      const sy = height - 16 - s * Math.min(28, height * 0.08);
      const headX = ((elapsed * (520 + s * 35) + s * 160) % (width + 260)) - 120;
      const g = ctx.createLinearGradient(headX - 180, sy, headX, sy);
      g.addColorStop(0, `rgba(${tint}, 0)`);
      g.addColorStop(0.65, `rgba(${tint}, ${(fade * 0.52).toFixed(2)})`);
      g.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(headX - 180, sy);
      ctx.quadraticCurveTo(headX - 90, sy + Math.sin(elapsed * 8 + s) * 10, headX, sy - 6);
      ctx.stroke();
    }
    return;
  }

  if (methodId === 'leaves_dust_devil' || methodId === 'water_whirlpool_sink') {
    const isDust = methodId === 'leaves_dust_devil';
    const centers = isDust ? [clamp(rigX + 75, 40, width - 40)] : [width * 0.3, width * 0.72];
    for (const cx of centers) {
      for (let r = 0; r < 10; r++) {
        const yRing = height - 8 - r * Math.min(22, height * 0.075);
        const rad = 10 + r * (isDust ? 4.8 : 2.6);
        const rot = elapsed * (11 - r * 0.4) + r;
        ctx.strokeStyle = isDust
          ? `rgba(251, 191, 36, ${(fade * (0.55 - r * 0.04)).toFixed(2)})`
          : `rgba(125, 211, 252, ${(fade * (0.6 - r * 0.04)).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.sin(elapsed * 8 + r) * 5, yRing, rad, rad * 0.28, 0, rot, rot + Math.PI * 1.35);
        ctx.stroke();
      }
    }
    return;
  }

  if (methodId === 'ice_radiant_infrared' || methodId === 'mist_airport_fido') {
    const isFido = methodId === 'mist_airport_fido';
    const x = clamp(rigX + 60, 40, width - 40);
    if (!isFido) {
      // Overhead quartz IR emitter gantry casting crimson-orange cone
      ctx.fillStyle = '#334155';
      ctx.fillRect(x - 42, Math.max(12, height - 150), 84, 8);
      ctx.fillStyle = `rgba(239, 68, 68, ${(fade * 0.85).toFixed(2)})`;
      ctx.fillRect(x - 36, Math.max(18, height - 144), 72, 4);
      const cone = ctx.createLinearGradient(x, Math.max(20, height - 140), x, height);
      cone.addColorStop(0, `rgba(239, 68, 68, ${(fade * 0.38).toFixed(2)})`);
      cone.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(x - 36, Math.max(20, height - 140));
      ctx.lineTo(x + 36, Math.max(20, height - 140));
      ctx.lineTo(x + 76, height);
      ctx.lineTo(x - 76, height);
      ctx.closePath();
      ctx.fill();
    } else {
      // FIDO runway linear jet-fuel fog burners along bottom curb
      for (let bx = 40; bx < width - 40; bx += 54) {
        const flick = Math.sin(elapsed * 26 + bx) * 5;
        const fg = ctx.createRadialGradient(bx, height - 4, 2, bx, height - 14, 26 + flick);
        fg.addColorStop(0, `rgba(254, 240, 138, ${(fade * 0.85).toFixed(2)})`);
        fg.addColorStop(0.45, `rgba(249, 115, 22, ${(fade * 0.45).toFixed(2)})`);
        fg.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(bx, height - 10, 26 + flick, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (methodId === 'ice_acoustic_shatter' || methodId === 'mist_acoustic_horn') {
    const cx = clamp(rigX + 75, 40, width - 40);
    for (let ring = 0; ring < 3; ring++) {
      const rr = ((elapsed * 160 + ring * 45) % 135);
      ctx.strokeStyle = `rgba(125, 211, 252, ${((1 - rr / 135) * fade * 0.72).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, height - 24, rr, Math.PI, 0);
      ctx.stroke();
    }
    return;
  }

  if (methodId === 'ice_brine_sprinklers' || methodId === 'water_french_drain' || methodId === 'mist_vortex_intake' || methodId === 'mist_wind_turbines' || methodId === 'mist_electrostatic_precip') {
    const step = 92;
    for (let x = 56; x < width - 40; x += step) {
      if (methodId === 'ice_brine_sprinklers') {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(x - 3, height - 10, 6, 10);
        ctx.strokeStyle = `rgba(186, 230, 253, ${(fade * 0.68).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, height - 10);
        ctx.quadraticCurveTo(x - 24, height - 38, x - 40, height - 4);
        ctx.moveTo(x, height - 10);
        ctx.quadraticCurveTo(x + 24, height - 38, x + 40, height - 4);
        ctx.stroke();
      } else if (methodId === 'mist_wind_turbines') {
        // Spinning axial inline air-curtain blowers
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(x, height - 20, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        for (let b = 0; b < 3; b++) {
          const a = elapsed * 24 + (b * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.moveTo(x, height - 20);
          ctx.lineTo(x + Math.cos(a) * 11, height - 20 + Math.sin(a) * 11);
          ctx.stroke();
        }
      } else if (methodId === 'mist_electrostatic_precip') {
        // Vertical 24kV Corona ionizer wires with electric cyan corona spark arcs
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, height - 58);
        ctx.lineTo(x, height - 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(56, 189, 248, ${(fade * 0.85).toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, height - 54);
        ctx.lineTo(x + Math.sin(elapsed * 42 + x) * 10, height - 36);
        ctx.lineTo(x + Math.cos(elapsed * 37 + x) * 9, height - 18);
        ctx.stroke();
      } else {
        // Sub-curb percolation/scrubber vent glow
        ctx.fillStyle = `rgba(52, 211, 153, ${(fade * 0.55).toFixed(2)})`;
        ctx.fillRect(x - 16, height - 5, 32, 4);
      }
    }
    return;
  }

  if (methodId === 'water_aqua_dam') {
    const x = clamp(rigX + 75, 20, width - 20);
    ctx.save();
    ctx.translate(x, height - 16);
    ctx.rotate(elapsed * 8);
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.lineTo(13, 0);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (methodId === 'water_thermal_evap' || methodId === 'leaves_compost_hearth' || methodId === 'mist_hygroscopic_flare') {
    const x = clamp(rigX + 75, 40, width - 40);
    const col = methodId === 'leaves_compost_hearth' ? '251, 146, 60' : '253, 224, 71';
    for (let k = 0; k < 5; k++) {
      const rx = (x - 40 + k * 24) % width;
      const g = ctx.createRadialGradient(rx, height - 10, 2, rx, height - 14, 34);
      g.addColorStop(0, `rgba(${col}, ${(fade * 0.55).toFixed(2)})`);
      g.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(rx, height - 12, 34, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Render photorealistic real-model clearing vehicles, industrial machinery,
 * infrastructure systems, or natural clearing forces for all 50 clearing methods.
 */
export function renderClearingEffect(rc: ClearingRenderContext): void {
  switch (rc.methodId) {
    // Snow vehicles & methods
    case 'snow_mack_granite_plow':
      renderMackGranitePlow(rc);
      break;
    case 'snow_oshkosh_h_blower':
      renderOshkoshHBlower(rc);
      break;
    case 'snow_cat_950_loader':
      renderCat950Loader(rc);
      break;
    case 'snow_unimog_u530':
      renderUnimogU530(rc);
      break;
    case 'snow_pistenbully_600':
      renderPistenBully600(rc);
      break;
    case 'snow_ford_f550_plow':
      renderFordF550Plow(rc);
      break;
    case 'snow_trecan_melter':
      renderTrecanMelter(rc);
      break;
    // Water vehicles & methods
    case 'water_vactor_2100i':
      renderVactor2100i(rc);
      break;
    case 'water_freightliner_vaccon':
      renderFreightlinerVacCon(rc);
      break;
    case 'water_gorman_rupp_pump':
      renderGormanRuppPump(rc);
      break;
    case 'water_floodgate_sluice':
      renderSluiceFloodgate(rc);
      break;
    case 'water_squeegee_tractor':
      renderSqueegeeTractor(rc);
      break;
    case 'water_vortex_drains':
      // Rendered inline by storm grate renderer in FooterBasinEngine
      break;
    // Ice vehicles & methods
    case 'ice_international_hv_brine':
      renderInternationalBrineRig(rc);
      break;
    case 'ice_peterbilt_salt':
      renderPeterbilt348Salt(rc);
      break;
    case 'ice_cat_140m_grader':
      renderCat140MGrader(rc);
      break;
    case 'ice_zamboni_552':
      renderZamboni552(rc);
      break;
    case 'ice_jet_dryer':
      renderJetDryerOrSteamTruck(rc, true);
      break;
    case 'ice_steam_boiler_truck':
      renderJetDryerOrSteamTruck(rc, false);
      break;
    // Leaves vehicles & methods
    case 'leaves_elgin_pelican':
      renderElginPelicanSweeper(rc);
      break;
    case 'leaves_freightliner_vac':
      renderFreightlinerLeafVac(rc);
      break;
    case 'leaves_john_deere_tractor':
      renderJohnDeere5075E(rc);
      break;
    case 'leaves_bobcat_sweeper':
      renderBobcatS650(rc);
      break;
    case 'leaves_billy_goat_blower':
      renderBillyGoatOrRakes(rc, false);
      break;
    case 'leaves_chipper_mulcher':
      renderForestryChipperRig(rc);
      break;
    case 'leaves_wooden_rakes':
      renderBillyGoatOrRakes(rc, true);
      break;
    // Mist vehicles & methods
    case 'mist_freightliner_fan':
      renderFreightlinerFanTruck(rc);
      break;
    case 'mist_heli_downwash':
      renderBell412Heli(rc);
      break;
    default:
      renderEnvironmentalMethod(rc);
      break;
  }
}
