import { useEffect, useRef, useState } from 'react';
import { useAtmosphere } from './AtmosphereContext';
import { useIsDark } from './useIsDark';
import { WeatherPill, type WeatherPillProps } from './WeatherPill';
import {
  computeBagnoldSaltation,
  computeBlackbodyEmberRgb,
  computeConvectiveLightningRate,
  computeEvaporationRate,
  computeMagnusAcceleration,
  computeParticleRelaxationTimeSec,
  computePsychrometrics,
  computeRaindropAspectRatio,
  computeRankineVortex,
  computeStrouhalFlutterHz,
  computeTephraFallVelocityMs,
  fahrenheitToCelsius,
  freshSnowDensityKgM3,
  hailTerminalVelocityMs,
  heymsfieldWestbrookFallSpeedMs,
  koschmiederOpticalAlpha,
  logWindProfileFactor,
  marshallPalmerLambda,
  raindropTerminalVelocityMs,
  sampleCrystalHabit,
  sampleRaindropDiameterMm,
  selectCrystalHabitWeights,
  shouldPendantDropDetach,
} from '../core/atmosphericPhysics';
import { WeatherAudioEngine } from '../core/weatherAudio';
import { resolveMotionPhysics } from '../core/deviceMotion';
import { BASIN_FILL_LEVELS } from '../core/footerBasinEngine';
import { getClearingMethodsForMode, type ClearingMethodId } from '../core/clearingCatalog';
import { subscribeFrostAssets, syncSensorFrostElements, type PowerLevel } from '../core/frostGenerator';
import { drawBotanicalLeaf, pickLeafSpecies, type LeafSpecies } from '../core/leafRenderer';
import { CurlWindField } from '../core/spectralNoise';
import {
  EVENT_CATALOG,
  HOLIDAY_DISPLAY_MODES,
  type HolidayCategory,
  type HolidayDisplayMode,
  type HolidayMotifKind,
  type SpecialEventId,
  type SpecialEventInfo,
} from '../core/specialEvents';
import { drawPhotorealisticHolidayMotif } from '../core/holidayRenderer';
import {
  TIER_ORDER,
  shouldRunRafFrame,
  type PerformanceTier,
  type PerformanceTierSetting,
} from '../core/performanceTuner';
import {
  SurfacePhysicsEngine,
  type BasinDepositEvent,
  type EjectedLeaf,
  type SurfaceColliderOptions,
} from '../core/surfacePhysics';
import { clearWordartContourCache } from '../core/wordartContour';
import {
  WEATHER_CATALOG,
  type AerosolRegime,
  type SecondaryHazard,
  type WeatherCondition,
  type WeatherRarity,
} from '../core/weatherCatalog';
import type { OpticsOverride } from './AtmosphereContext';
import { AttributionFooter } from './AttributionFooter';

export interface AtmosphereTelemetry {
  fps: number;
  windMph: number;
  windAngleDeg: number;
  gustFactor: number;
  colliderCount: number;
  particleCount: number;
  spectralSeed: number;
  intensity: number;
  rarity: WeatherRarity;
  dominantHabit: string;
  snowDensityKgM3: number;
  frostPointF: number;
  sloughEvents: number;
  medianDropMm: number;
  humidityPct: number;
  dewPointF: number;
  dewDepressionF: number;
  kohlerGrowthFactor: number;
  condensationIndex: number;
  humidityRegimeLabel: string;
  wetBulbF: number;
  surfaceTempF: number;
  pressureHpa: number;
  airDensityKgM3: number;
  visibilityKm: number;
  solarElevationDeg: number;
  lunarIllumination: number;
  aerosolRegime: AerosolRegime;
  secondaryHazards: SecondaryHazard[];
  activeOptics: string[];
  heatIndexF: number;
  windChillF: number;
  perfTier: PerformanceTier;
  perfLabel: string;
  displayHz: number;
  frameWorkMs: number;
  dynamicScale: number;
}

export interface AtmosphereLayerProps {
  /** Override surface collider discovery selectors or classifier. */
  colliderOptions?: SurfaceColliderOptions | undefined;
  /** Override city/region label rendered inside the Atmosphere Studio popover. */
  locationLabel?: string | undefined;
  /** Render the bottom-left Atmosphere Studio badge & controls when active/previewing. Default: true. */
  showStudioBadge?: boolean | undefined;
  /** Optional toggleable top-right floating Weather Pill & forecast/radar screen. Default: false. */
  showWeatherPill?: boolean | WeatherPillProps | undefined;
  /** Optional callback receiving live physics telemetry (~4 Hz). */
  onTelemetry?: ((telemetry: AtmosphereTelemetry) => void) | undefined;
}

type FlakeVariant = 0 | 1 | 2 | 3 | 4 | 5;

type SnowFlake = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  vtMs: number;
  r: number;
  depth: number;
  fallSpeedPx: number;
  phase: number;
  swayFreq: number;
  swayAmp: number;
  rot: number;
  rotSpeed: number;
  variant: FlakeVariant;
  iceBlue: boolean;
};

type PrecipDrop = {
  x: number;
  y: number;
  vy: number;
  vx: number;
  baseVy: number;
  diameterMm: number;
  len: number;
  r: number;
  depth: number;
  alpha: number;
  spin: number;
  bounces: number;
};

type SplashRing = {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxR: number;
};

type LightningSegment = [number, number, number, number, number];

type LightningBolt = {
  kind: 'cg' | 'ic';
  segments: LightningSegment[];
  cloudX: number;
  cloudY: number;
  cloudRadius: number;
  age: number;
  maxAge: number;
  flashStrength: number;
};

type ShootingStar = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  age: number;
  maxAge: number;
};

type WindRibbon = {
  x: number;
  y: number;
  len: number;
  speed: number;
  amp: number;
  freq: number;
  phase: number;
  alpha: number;
};

type AmbientMote = {
  x: number;
  y: number;
  vy: number;
  vx: number;
  r: number;
  phase: number;
  freq: number;
  colorIdx: number;
  rot: number;
  rotSpeed: number;
  pitch?: number;
  pitchSpeed?: number;
  species?: LeafSpecies;
  leaf?: boolean;
  petal?: boolean;
};

type StarTwinkle = {
  x: number;
  y: number;
  r: number;
  phase: number;
  freq: number;
};

type FireworkBurst = {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  color: string;
};

type HumidityWisp = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rx: number;
  ry: number;
  phase: number;
  alpha: number;
};

type EdgeDewBead = {
  xFrac: number;
  topOffset: number;
  colliderIdx: number;
  r: number;
  maxR: number;
  dripY: number;
  creepSpeed: number;
  phase: number;
};

type EphemeralZone = 'top-left' | 'top-right' | 'left-gutter' | 'right-gutter' | 'upper-band';

type EphemeralMotif = {
  eventId: SpecialEventId;
  variantIndex: number;
  motif: HolidayMotifKind;
  accent: string;
  sparkRgb: readonly [string, string, string];
  night?: number | undefined;
  zone: EphemeralZone;
  x: number;
  y: number;
  vx: number;
  vy: number;
  scale: number;
  rot: number;
  rotSpeed: number;
  age: number;
  life: number;
  peakAlpha: number;
  phase: number;
};

function buildSnowSpriteAtlas(): HTMLCanvasElement[] {
  const sprites: HTMLCanvasElement[] = [];
  for (let variant = 0; variant < 6; variant++) {
    const c = document.createElement('canvas');
    c.width = 28;
    c.height = 28;
    const ctx = c.getContext('2d');
    if (!ctx) {
      sprites.push(c);
      continue;
    }
    ctx.translate(14, 14);
    const col = variant % 2 === 1 ? 'rgba(219,239,255,0.95)' : 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineCap = 'round';

    if (variant === 0) {
      // Classical fernlike stellar dendrite
      for (let a = 0; a < 6; a++) {
        ctx.save();
        ctx.rotate((a * Math.PI) / 3);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -11);
        ctx.stroke();
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(0, -4.5);
        ctx.lineTo(-2.6, -7);
        ctx.moveTo(0, -4.5);
        ctx.lineTo(2.6, -7);
        ctx.moveTo(0, -7.8);
        ctx.lineTo(-2, -9.8);
        ctx.moveTo(0, -7.8);
        ctx.lineTo(2, -9.8);
        ctx.stroke();
        ctx.restore();
      }
    } else if (variant === 1) {
      // Hexagonal sector plate
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        const px = Math.cos(ang) * 5.2;
        const py = Math.sin(ang) * 5.2;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      for (let a = 0; a < 6; a++) {
        ctx.save();
        ctx.rotate((a * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.lineTo(0, -10.5);
        ctx.moveTo(0, -7);
        ctx.lineTo(-2.2, -9);
        ctx.moveTo(0, -7);
        ctx.lineTo(2.2, -9);
        ctx.stroke();
        ctx.restore();
      }
    } else if (variant === 2) {
      // Solid faceted plate with inner star ribs
      ctx.fillStyle = 'rgba(224,242,254,0.42)';
      ctx.beginPath();
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        const px = Math.cos(ang) * 7.5;
        const py = Math.sin(ang) * 7.5;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.0;
      ctx.stroke();
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ang) * 9.5, Math.sin(ang) * 9.5);
        ctx.stroke();
      }
    } else if (variant === 3) {
      // Crossed atmospheric needle prisms
      ctx.lineWidth = 1.3;
      for (let a = 0; a < 3; a++) {
        ctx.save();
        ctx.rotate((a * Math.PI) / 3 + 0.25);
        ctx.beginPath();
        ctx.moveTo(-9, 0);
        ctx.lineTo(9, 0);
        ctx.stroke();
        ctx.restore();
      }
    } else if (variant === 4) {
      // Rimed irregular graupel pellet cluster
      ctx.fillStyle = 'rgba(241,245,249,0.88)';
      for (const [ox, oy, rr] of [
        [-2.2, -1.6, 2.7],
        [2.0, -0.9, 2.5],
        [-0.6, 2.2, 2.8],
        [0.4, -0.2, 2.4],
      ] as const) {
        ctx.beginPath();
        ctx.arc(ox, oy, rr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Soft atmospheric foreground bokeh crystal
      const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 11);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.42, 'rgba(224,242,254,0.52)');
      g.addColorStop(1, 'rgba(186,230,253,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
    }
    sprites.push(c);
  }
  return sprites;
}

function generateLightningBolt(W: number, H: number, power: PowerLevel, forceKind?: 'cg' | 'ic', icFraction = 0.75): LightningBolt {
  const kind: 'cg' | 'ic' = forceKind ?? (Math.random() < icFraction ? 'ic' : 'cg');
  const startX = W * (0.14 + Math.random() * 0.72);
  const segments: LightningSegment[] = [];

  const subdivide = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    disp: number,
    depth: number,
    width: number,
  ) => {
    if (depth <= 0) {
      segments.push([x1, y1, x2, y2, width]);
      return;
    }
    const mx = (x1 + x2) * 0.5 + (Math.random() - 0.5) * disp;
    const my = (y1 + y2) * 0.5 + (Math.random() - 0.5) * (disp * 0.25);
    subdivide(x1, y1, mx, my, disp * 0.55, depth - 1, width);
    subdivide(mx, my, x2, y2, disp * 0.55, depth - 1, width);

    if (depth >= 2 && Math.random() < 0.28 + power * 0.08) {
      const bAng = Math.atan2(y2 - y1, x2 - x1) + (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.5);
      const bLen = Math.hypot(x2 - x1, y2 - y1) * (0.55 + Math.random() * 0.45);
      subdivide(
        mx,
        my,
        mx + Math.cos(bAng) * bLen,
        my + Math.sin(bAng) * bLen,
        disp * 0.45,
        depth - 2,
        Math.max(0.7, width * 0.55),
      );
    }
  };

  if (kind === 'ic') {
    const cloudY = H * (0.06 + Math.random() * 0.14);
    const spanX = (140 + Math.random() * 220) * (Math.random() > 0.5 ? 1 : -1);
    subdivide(startX, cloudY, startX + spanX, cloudY + (Math.random() - 0.5) * 45, 58, 4, 1.3 + power * 0.2);
    return {
      kind,
      segments,
      cloudX: startX + spanX * 0.45,
      cloudY,
      cloudRadius: 120 + power * 42,
      age: 0,
      maxAge: 0.34 + power * 0.05,
      flashStrength: 0.09 + power * 0.04,
    };
  }

  const endY = H * (0.48 + Math.random() * 0.34);
  subdivide(startX, -8, startX + (Math.random() - 0.5) * 180, endY, 95, 5, 1.8 + power * 0.35);
  return {
    kind,
    segments,
    cloudX: startX,
    cloudY: 20,
    cloudRadius: 95 + power * 25,
    age: 0,
    maxAge: 0.48 + power * 0.07,
    flashStrength: 0.14 + power * 0.055,
  };
}

function MenorahSvg({ night = 4 }: { night?: number | undefined }) {
  const litCount = Math.max(1, Math.min(8, night));
  const branchXs = [38, 34, 30, 26, 18, 14, 10, 6];
  return (
    <svg width="28" height="22" viewBox="0 0 44 32" fill="none" aria-hidden style={{ flexShrink: 0 }}>
      <path d="M15 29h14M22 29V8M18 26h8" stroke="#bae6fd" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6 14c0 9 32 9 32 0" stroke="#7dd3fc" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M10 14c0 6.8 24 6.8 24 0" stroke="#7dd3fc" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M14 14c0 4.6 16 4.6 16 0" stroke="#7dd3fc" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M18 14c0 2.4 8 2.4 8 0" stroke="#7dd3fc" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="20.6" y="7" width="2.8" height="3" rx="0.8" fill="#e0f2fe" />
      <path
        d="M22 1.8c1.1 1.7 1.7 2.9 1.7 3.8a1.7 1.7 0 0 1-3.4 0c0-.9.6-2.1 1.7-3.8Z"
        fill="#fde68a"
        className="wfx-candle-flame"
      />
      <circle cx="22" cy="5.2" r="3.4" fill="rgba(251,191,36,0.28)" />
      {branchXs.map((bx, idx) => {
        const isLit = idx < litCount;
        return (
          <g key={bx}>
            <rect x={bx - 1.2} y="12.5" width="2.4" height="2.4" rx="0.6" fill="#e0f2fe" />
            {isLit && (
              <>
                <circle cx={bx} cy="10.2" r="2.7" fill="rgba(251,191,36,0.28)" />
                <path
                  d={`M${bx} 7.2c.9 1.4 1.3 2.3 1.3 3a1.3 1.3 0 0 1-2.6 0c0-.7.4-1.6 1.3-3Z`}
                  fill="#fbbf24"
                  className="wfx-candle-flame"
                  style={{ animationDelay: `${(idx * 0.23).toFixed(2)}s` }}
                />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function WeatherGlyphSvg({ condition }: { condition: WeatherCondition }) {
  if (condition === 'storm' || condition === 'hail') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="#facc15" />
      </svg>
    );
  }
  if (condition === 'rain' || condition === 'freezing_rain') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path d="M12 2.5C8.8 7.4 6.5 11.1 6.5 14a5.5 5.5 0 0 0 11 0c0-2.9-2.3-6.6-5.5-11.5Z" fill="#7dd3fc" />
      </svg>
    );
  }
  if (condition === 'wind') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6ee7b7" strokeWidth="2" strokeLinecap="round" aria-hidden style={{ flexShrink: 0 }}>
        <path d="M3 8h13a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2.5 2.5 0 1 1-2.5 2.5M3 16h9a2 2 0 1 1-2 2" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#bae6fd" strokeWidth="1.8" strokeLinecap="round" aria-hidden style={{ flexShrink: 0 }}>
      <path d="M12 2v20M4.9 6.5l14.2 11M19.1 6.5 4.9 17.5" />
    </svg>
  );
}

function EventEmblemSvg({ event }: { event: SpecialEventInfo }) {
  if (event.id === 'hanukkah') return <MenorahSvg night={event.night} />;
  if (event.motif === 'tree_star') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path
          d="M12 2l2.1 4.9 5.2.4-3.9 3.4 1.2 5.1L12 13.1l-4.6 2.7 1.2-5.1L4.7 7.3l5.2-.4L12 2Z"
          fill="#fde68a"
          stroke="#f59e0b"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M12 14v8M8.5 21h7" stroke="#34d399" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  if (event.motif === 'firework_burst' || event.motif === 'tricolor_spark' || event.motif === 'bonfire_ember') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path
          d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"
          stroke={event.accent}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.2" fill="#fde68a" />
      </svg>
    );
  }
  if (event.motif === 'pumpkin' || event.motif === 'crescent_star') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path
          d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"
          fill="#fbbf24"
          stroke={event.accent}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (event.motif === 'heart') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path
          d="M12 20.5s-7-4.5-8.8-9.2C1.9 7.8 4.4 4.5 7.8 4.5c2 0 3.4 1.1 4.2 2.4.8-1.3 2.2-2.4 4.2-2.4 3.4 0 5.9 3.3 4.6 6.8-1.8 4.7-8.8 9.2-8.8 9.2Z"
          fill="#fb7185"
        />
      </svg>
    );
  }
  if (event.motif === 'diya_lamp' || event.motif === 'candle_flame' || event.motif === 'kinara') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path d="M12 4C12 4 15 7.6 15 9.8A3 3 0 1 1 9 9.8C9 7.6 12 4 12 4Z" fill="#fde68a" />
        <path d="M6 14.5C6 17.5 8.7 19.5 12 19.5S18 17.5 18 14.5H6Z" fill={event.accent} />
      </svg>
    );
  }
  if (event.motif === 'earth_leaf' || event.motif === 'clover' || event.motif === 'maple_leaf' || event.motif === 'autumn_leaf') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
        <path
          d="M12 3C7.5 6.5 6 10.5 6 13.5A6 6 0 0 0 18 13.5C18 10.5 16.5 6.5 12 3Z"
          fill={event.accent}
          fillOpacity="0.88"
        />
        <path d="M12 8v12" stroke="#fde68a" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="4.5" fill={event.accent} />
      <circle cx="12" cy="12" r="8" stroke={event.accent} strokeOpacity="0.45" strokeWidth="1.4" />
    </svg>
  );
}

function addRoundedRectPath(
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

interface UiExclusionRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
}

const UI_EXCLUSION_SELECTOR = [
  '[role="dialog"]',
  'dialog[open]',
  '.glass-panel',
  '.card-raised',
  '.jb-frosted-ui',
  '[data-wfx-exclude]',
  '[data-wfx-surface]',
  '[data-wfx-pill]',
  '[data-wfx-temp-frost]',
  'button',
  'a[role="button"]',
  'article',
  '[class*="card"]',
  '[class*="modal"]',
  '[class*="panel"]',
].join(',');

function buildEphemeralMotif(
  ev: SpecialEventInfo,
  W: number,
  H: number,
  zoneIdx: number,
  initialStagger = false,
  variantIndex = zoneIdx,
): EphemeralMotif {
  const zones: EphemeralZone[] = ['top-left', 'top-right', 'left-gutter', 'right-gutter', 'upper-band'];
  const zone = zones[zoneIdx % zones.length]!;
  let x: number;
  let y: number;
  let vx = (Math.random() - 0.5) * 4;
  const vy = -4 - Math.random() * 6;

  if (zone === 'top-left') {
    x = 34 + Math.random() * Math.min(160, W * 0.16);
    y = 74 + Math.random() * Math.min(120, H * 0.16);
  } else if (zone === 'top-right') {
    x = W - 34 - Math.random() * Math.min(160, W * 0.16);
    y = 74 + Math.random() * Math.min(120, H * 0.16);
  } else if (zone === 'left-gutter') {
    x = 16 + Math.random() * Math.min(68, W * 0.065);
    y = H * (0.28 + Math.random() * 0.52);
    vx = (Math.random() - 0.5) * 1.8;
  } else if (zone === 'right-gutter') {
    x = W - 16 - Math.random() * Math.min(68, W * 0.065);
    y = H * (0.28 + Math.random() * 0.52);
    vx = (Math.random() - 0.5) * 1.8;
  } else {
    x = W * (0.22 + Math.random() * 0.56);
    y = 72 + Math.random() * Math.min(80, H * 0.11);
  }

  const life = 7.5 + Math.random() * 5.5;
  return {
    eventId: ev.id,
    variantIndex,
    motif: ev.motif,
    accent: ev.accent,
    sparkRgb: ev.sparkRgb,
    night: ev.night,
    zone,
    x,
    y,
    vx,
    vy,
    scale: 0.78 + Math.random() * 0.42,
    rot: (Math.random() - 0.5) * 0.24,
    rotSpeed: (Math.random() - 0.5) * 0.06,
    age: initialStagger ? Math.random() * life : 0,
    life,
    peakAlpha: 0.42 + Math.random() * 0.18,
    phase: Math.random() * Math.PI * 2,
  };
}

const LOG_WIND_LUT = new Float32Array(65);
for (let i = 0; i <= 64; i++) {
  LOG_WIND_LUT[i] = logWindProfileFactor(Math.max(0.04, i / 64));
}

function sampleLogWindLut(normHeight: number): number {
  const idx = Math.max(0, Math.min(64, (normHeight * 64 + 0.5) | 0));
  return LOG_WIND_LUT[idx]!;
}

function drawEphemeralMotif(
  ctx: CanvasRenderingContext2D,
  m: EphemeralMotif,
  timeSec: number,
  isDark: boolean,
  spritePx = 96,
  highDetail = true,
) {
  const progress = Math.max(0, Math.min(1, m.age / m.life));
  const envelope = Math.pow(Math.sin(Math.PI * progress), 0.78);
  const alpha = envelope * m.peakAlpha * (isDark ? 1.0 : 0.9);
  if (alpha <= 0.015) return;

  drawPhotorealisticHolidayMotif(ctx, {
    eventId: m.eventId,
    variantIndex: m.variantIndex,
    motif: m.motif,
    x: m.x,
    y: m.y,
    size: 22 * m.scale,
    alpha,
    timeSec,
    seed: m.phase,
    night: m.night,
    dark: isDark,
    accent: m.accent,
    sparkRgb: m.sparkRgb,
    rotation: m.rot,
    spritePx,
    highDetail,
  });
}

const POWER_LEVELS: (PowerLevel | 'auto')[] = ['auto', 1, 2, 3, 4];

const HOLIDAY_MODE_LABELS: Record<HolidayDisplayMode, string> = {
  ephemeral: 'Ephemeral',
  pill: 'Pill',
  both: 'Both',
  off: 'Off',
};

const HOLIDAY_FILTER_TABS: { id: 'all' | HolidayCategory; label: string }[] = [
  { id: 'all', label: 'All (60)' },
  { id: 'us_federal', label: 'U.S. Fed' },
  { id: 'cultural_seasonal', label: 'Cultural' },
  { id: 'world_religious', label: 'World' },
  { id: 'international', label: 'Intl' },
];

/**
 * Spawns a particle on whichever viewport border faces the incoming net flow
 * `(flowX, flowY)` so tilted (`+-90 deg`), inverted (`180 deg`), and crosswind regimes
 * keep the entire viewport uniformly populated.
 */
function respawnOnUphillEdge(
  W: number,
  H: number,
  flowX: number,
  flowY: number,
  pad = 14,
): { x: number; y: number } {
  const wTop = Math.max(0, flowY);
  const wBottom = Math.max(0, -flowY);
  const wLeft = Math.max(0, flowX);
  const wRight = Math.max(0, -flowX);
  const total = wTop + wBottom + wLeft + wRight;
  if (total < 1e-3) {
    return { x: Math.random() * W, y: -pad };
  }
  const pick = Math.random() * total;
  if (pick < wTop) return { x: Math.random() * W, y: -pad - Math.random() * 18 };
  if (pick < wTop + wBottom) return { x: Math.random() * W, y: H + pad + Math.random() * 18 };
  if (pick < wTop + wBottom + wLeft) return { x: -pad - Math.random() * 18, y: Math.random() * H };
  return { x: W + pad + Math.random() * 18, y: Math.random() * H };
}

export function AtmosphereLayer({
  colliderOptions,
  locationLabel,
  showStudioBadge = true,
  showWeatherPill = false,
  onTelemetry,
}: AtmosphereLayerProps = {}) {
  const {
    season,
    slot,
    locationName,
    weather,
    condition,
    power,
    intensity,
    rarity,
    tierLabel,
    frostPower,
    frost,
    humidityPct,
    humidity,
    humidityOverride,
    setHumidityOverride,
    wetBulbF,
    surfaceTempF,
    radiativeCoolingF,
    visibilityKm,
    windDirectionDeg,
    aerosolRegime,
    aerosolOverride,
    setAerosolOverride,
    opticsOverride,
    setOpticsOverride,
    secondaryHazards,
    solar,
    lunar,
    optics,
    thermal,
    air,
    activeEvents,
    holidayContext,
    upcomingEvents,
    relatedEvents,
    performanceSetting,
    performanceTier,
    performanceProfile,
    hardwareCaps,
    setPerformanceSetting,
    performanceGovernor,
    enabled,
    wxOverride,
    powerOverride,
    intensityOverride,
    eventOverrides,
    setWxOverride,
    setPowerOverride,
    setIntensityOverride,
    setEventOverrides,
    toggleEventOverride,
    resetOverrides,
    spectralSeed,
    sloughSignal,
    triggerSlough,
    holidayDisplay,
    setHolidayDisplay,
    badgeDismissed,
    dismissBadge,
    emitBasinDeposit,
    basinLevel,
    setBasinLevel,
    basinHud,
    basinClearingMethod,
    setBasinClearingMethod,
    dispatchBasinClear,
    dispatchBasinFill,
    getDeviceMotion,
    deviceMotionActive,
    deviceMotionPermission,
    requestDeviceMotionPermission,
    simulatedTiltDeg,
    setSimulatedTiltDeg,
    demoMode,
    commercialLicenseKey,
  } = useAtmosphere();

  const audioRef = useRef<WeatherAudioEngine | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);

  const isDarkTheme = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceCanvasRef = useRef<HTMLCanvasElement>(null);
  const atlasRef = useRef<HTMLCanvasElement[] | null>(null);
  const physicsRef = useRef<SurfacePhysicsEngine | null>(null);
  const telemetryCbRef = useRef(onTelemetry);
  const emitBasinRef = useRef(emitBasinDeposit);
  const getMotionRef = useRef(getDeviceMotion);
  const solarRef = useRef(solar);
  const lunarRef = useRef(lunar);
  const opticsRef = useRef(optics);
  const thermalRef = useRef(thermal);
  const airRef = useRef(air);
  const wetBulbRef = useRef(wetBulbF);
  const surfaceTempRef = useRef(surfaceTempF);
  const visibilityRef = useRef(visibilityKm);
  const secondaryHazardsRef = useRef(secondaryHazards);
  const perfProfileRef = useRef(performanceProfile);
  const perfGovernorRef = useRef(performanceGovernor);
  const resizeFnRef = useRef<(() => void) | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [holidayFilter, setHolidayFilter] = useState<'all' | HolidayCategory>('all');

  useEffect(() => {
    telemetryCbRef.current = onTelemetry;
  }, [onTelemetry]);
  useEffect(() => {
    const prevDprCap = perfProfileRef.current.dprCap;
    perfProfileRef.current = performanceProfile;
    perfGovernorRef.current = performanceGovernor;
    if (physicsRef.current) {
      physicsRef.current.setPerformanceConfig({
        maxColliders: colliderOptions?.maxColliders ?? performanceProfile.maxColliders,
        colliderScanMs: performanceProfile.colliderScanMs,
        occlusionSamples: performanceProfile.occlusionSamples,
      });
    }
    if (prevDprCap !== performanceProfile.dprCap) {
      resizeFnRef.current?.();
    }
  }, [performanceProfile, performanceGovernor, colliderOptions]);
  useEffect(() => {
    emitBasinRef.current = emitBasinDeposit;
    getMotionRef.current = getDeviceMotion;
    solarRef.current = solar;
    lunarRef.current = lunar;
    opticsRef.current = optics;
    thermalRef.current = thermal;
    airRef.current = air;
    wetBulbRef.current = wetBulbF;
    surfaceTempRef.current = surfaceTempF;
    visibilityRef.current = visibilityKm;
    secondaryHazardsRef.current = secondaryHazards;
  }, [
    emitBasinDeposit,
    getDeviceMotion,
    solar,
    lunar,
    optics,
    thermal,
    air,
    wetBulbF,
    surfaceTempF,
    visibilityKm,
    secondaryHazards,
  ]);

  const isDay = weather.available
    ? weather.isDay !== false
    : slot !== 'night' && slot !== 'pre-dawn' && slot !== 'dusk';

  useEffect(() => {
    if (physicsRef.current && colliderOptions) {
      physicsRef.current.configure(colliderOptions);
    }
  }, [colliderOptions]);

  useEffect(() => {
    if (sloughSignal > 0 && physicsRef.current) {
      physicsRef.current.triggerThermalSlough();
    }
  }, [sloughSignal]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let syncTimer = 0;
    const scheduleSync = () => {
      if (syncTimer) return;
      syncTimer = window.setTimeout(() => {
        syncTimer = 0;
        syncSensorFrostElements(isDarkTheme, spectralSeed);
      }, 400);
    };

    syncSensorFrostElements(isDarkTheme, spectralSeed);

    const obs = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => scheduleSync())
      : null;
    if (obs && document.body) {
      obs.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-wfx-temp-frost', 'data-sensor-frost'],
      });
    }
    const unsubFrost = subscribeFrostAssets(scheduleSync);
    window.addEventListener('resize', scheduleSync, { passive: true });
    return () => {
      if (syncTimer) window.clearTimeout(syncTimer);
      unsubFrost();
      obs?.disconnect();
      window.removeEventListener('resize', scheduleSync);
    };
  }, [isDarkTheme, spectralSeed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const surfaceCanvas = surfaceCanvasRef.current;
    if (!canvas || !surfaceCanvas) return;
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }) ?? canvas.getContext('2d');
    const sCtx = surfaceCanvas.getContext('2d', { alpha: true, desynchronized: true }) ?? surfaceCanvas.getContext('2d');
    if (!ctx || !sCtx) return;

    const prefersReduced = () => {
      try {
        return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      } catch {
        return false;
      }
    };

    if (!enabled || prefersReduced()) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sCtx.clearRect(0, 0, surfaceCanvas.width, surfaceCanvas.height);
      return;
    }

    if (!atlasRef.current) atlasRef.current = buildSnowSpriteAtlas();
    const atlas = atlasRef.current;

    if (!physicsRef.current) physicsRef.current = new SurfacePhysicsEngine(colliderOptions);
    else if (colliderOptions) physicsRef.current.configure(colliderOptions);
    const physics = physicsRef.current;
    physics.setPerformanceConfig({
      maxColliders: colliderOptions?.maxColliders ?? perfProfileRef.current.maxColliders,
      colliderScanMs: perfProfileRef.current.colliderScanMs,
      occlusionSamples: perfProfileRef.current.occlusionSamples,
    });

    let W = 0;
    let H = 0;
    let SW = 0;
    let bandTop = 0;
    let bandHeight = 0;
    let sDocLeft = 0;
    let sDocTop = 0;
    let aLeft = 0;
    let aTop = 0;
    let currentDpr = 1;
    let lastScrollY = window.scrollY;
    let scrollDirty = false;
    let surfaceRedrawAccumMs = 999;

    const syncAirSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, perfProfileRef.current.dprCap, 1.75);
      currentDpr = dpr;
      const cw = canvas.clientWidth || document.documentElement.clientWidth || window.innerWidth || 1280;
      const ch = canvas.clientHeight || document.documentElement.clientHeight || window.innerHeight || 720;
      const targetW = Math.round(cw * dpr);
      const targetH = Math.round(ch * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH || W !== cw || H !== ch) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = cw;
      H = ch;
      const ar = canvas.getBoundingClientRect();
      aLeft = ar.left;
      aTop = ar.top;
    };

    const syncSurfaceBand = (forceResize = false) => {
      // Cap document-band 2D surface canvas DPR at 1.25 to cut GPU memory & fillrate 2.5x-5.7x
      const dpr = Math.min(window.devicePixelRatio || 1, perfProfileRef.current.dprCap, 1.25);
      const sw = W || document.documentElement.clientWidth || 1280;
      const vh = H || window.innerHeight || 720;
      const scrollY = lastScrollY;
      const pad = 240;

      const outOfBand =
        scrollY < bandTop + 40 || scrollY + vh > bandTop + bandHeight - 40;
      let bandUpdated = forceResize || outOfBand || bandHeight === 0 || SW !== sw;

      if (forceResize || outOfBand || bandHeight === 0) {
        const docH = Math.max(vh, document.documentElement.scrollHeight);
        const maxTop = Math.max(0, docH - vh);
        if (bandTop > maxTop || forceResize || outOfBand || bandHeight === 0) {
          bandTop = Math.max(0, Math.min(maxTop, scrollY - pad));
          bandHeight = Math.min(docH - bandTop, vh + pad * 2);
          surfaceCanvas.style.top = `${bandTop}px`;
          surfaceCanvas.style.height = `${bandHeight}px`;
          bandUpdated = true;
        }
      }

      const targetSW = Math.round(sw * dpr);
      const targetSH = Math.round(bandHeight * dpr);
      if (surfaceCanvas.width !== targetSW || surfaceCanvas.height !== targetSH) {
        surfaceCanvas.width = targetSW;
        surfaceCanvas.height = targetSH;
        bandUpdated = true;
      }
      SW = sw;
      sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (bandUpdated) {
        // Avoid forced synchronous getBoundingClientRect() reflow right after style.top/height writes
        sDocLeft = 0;
        sDocTop = bandTop;
      }
    };

    const baseWindMph = frost.windMph || weather.windMph || 5;
    // Meteorological windDirectionDeg: 270=West blowing East (screen 0 deg), 0=North blowing South (90 deg)
    const windAngleDeg = ((windDirectionDeg - 270 + 540) % 360) - 180;
    const windField = new CurlWindField(spectralSeed, windAngleDeg);

    const drawSurfaceFrame = () => {
      physics.syncElementFrost(frostPower, isDarkTheme, windAngleDeg, spectralSeed);
      physics.syncBounds(false, perfProfileRef.current.boundsSyncMs);
      const sLeft = sDocLeft - window.scrollX;
      const sTop = sDocTop - lastScrollY;
      sCtx.clearRect(0, 0, SW || W, bandHeight);
      physics.render(sCtx, isDarkTheme, sLeft, sTop, 'document');
    };

    const resize = () => {
      syncAirSize();
      syncSurfaceBand(true);
      physics.refreshColliders(W, H, true);
      drawSurfaceFrame();
    };
    resizeFnRef.current = resize;
    resize();
    const unsubFrostAssets = subscribeFrostAssets(() => {
      drawSurfaceFrame();
    });
    window.addEventListener('resize', resize);

    let ro: ResizeObserver | null = null;
    let roTimer = 0;
    let lastObsW = window.innerWidth;
    let lastObsDocH = document.documentElement.scrollHeight;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (roTimer) return;
        roTimer = window.setTimeout(() => {
          roTimer = 0;
          const nw = window.innerWidth;
          const ndh = document.documentElement.scrollHeight;
          if (nw !== lastObsW || Math.abs(ndh - lastObsDocH) >= 48) {
            lastObsW = nw;
            lastObsDocH = ndh;
            resize();
          }
        }, 180);
      });
      ro.observe(document.documentElement);
    }

    let fontCancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (fontCancelled) return;
        clearWordartContourCache();
        physics.refreshColliders(W, H, true);
        drawSurfaceFrame();
      });
    }

    const INTERACTIVE_SEL =
      'button, a[href], [role="button"], [onclick], [data-wfx-wordart], h1, h2, .wfx-pill, .jb-frost-bar';
    const onPointerMove = (e: PointerEvent) => physics.onPointerMove(e.clientX, e.clientY);
    const onPointerLeave = () => physics.onPointerLeave();
    const onPointerOver = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;
      const interactive = e.target.closest(INTERACTIVE_SEL);
      if (!interactive) return;
      const rel = e.relatedTarget;
      if (rel instanceof Node && interactive.contains(rel)) return;
      physics.onElementInteraction(interactive, 'hover', e.clientX, e.clientY);
    };
    const onPointerDown = (e: PointerEvent) => {
      physics.onPointerMove(e.clientX, e.clientY);
      physics.onElementInteraction(e.target, 'click', e.clientX, e.clientY);
      physics.triggerBurst(e.clientX, e.clientY, 1.0);
    };
    const onTransitionStart = (e: TransitionEvent) => {
      if (e.propertyName === 'transform' || e.propertyName === 'scale' || e.propertyName === 'translate') {
        physics.onElementInteraction(e.target, 'transition');
      }
    };
    // Zero-reflow passive scroll handler: defer work to the next rAF frame
    const onScroll = () => {
      scrollDirty = true;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('pointerover', onPointerOver, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('transitionstart', onTransitionStart, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const isMobile = W < 640;
    const initPerf = perfProfileRef.current;
    const dScale = Math.min(1.4, (isMobile ? 0.65 : 1.0) * initPerf.particleScale);
    const effInt = Math.max(0.05, Math.min(1, intensity));
    const expCurve = Math.pow(effInt, 1.45);
    const useLiveTemps = wxOverride === 'auto' && weather.available && weather.tempF !== undefined;
    const liveTempF =
      useLiveTemps && weather.tempF !== undefined
        ? weather.tempF
        : condition === 'snow' || condition === 'freezing_rain' || condition === 'sleet'
          ? 31 - effInt * 26
          : condition === 'frost' || condition === 'freezing_fog'
            ? 44 - effInt * 52
            : condition === 'heat'
              ? 84 + effInt * 22
              : 54;
    const liveRh = humidityPct;
    const tempC = fahrenheitToCelsius(liveTempF);
    const cloudPct = weather.available && typeof weather.cloudCover === 'number' ? weather.cloudCover : 25;
    const shortwave = weather.available && typeof weather.shortwaveWm2 === 'number' ? weather.shortwaveWm2 : (isDay ? 220 : 0);
    const pressureHpa = airRef.current.pressureHpa;
    const psychro = computePsychrometrics(liveTempF, liveRh, {
      cloudCoverPct: cloudPct,
      windMph: baseWindMph,
      shortwaveWm2: shortwave,
      isDay,
    });
    const evap = computeEvaporationRate(tempC, liveRh, baseWindMph, shortwave);
    const habitProfile = selectCrystalHabitWeights(tempC, liveRh);
    const snowRho = freshSnowDensityKgM3(tempC);
    const rainRateMmH =
      condition === 'storm'
        ? 1.5 + expCurve * 38
        : condition === 'hail'
          ? 2 + expCurve * 26
          : condition === 'freezing_rain'
            ? 0.4 + expCurve * 9
            : 0.2 + expCurve * 24;
    const { medianDropMm } = marshallPalmerLambda(rainRateMmH);
    const capeVal = weather.available && typeof weather.capeJKg === 'number' ? weather.capeJKg : 0;
    const lightningProfile = computeConvectiveLightningRate(capeVal, rainRateMmH, effInt);

    // Physical Heymsfield-Westbrook properties per snow crystal habit
    const habitAreaRatio = [0.28, 0.56, 0.72, 0.34, 0.82, 0.24] as const;
    const habitMassMg = [0.14, 0.22, 0.34, 0.12, 0.68, 0.28] as const;
    const habitDiamMm = [3.6, 2.4, 2.1, 2.8, 2.2, 4.4] as const;

    let targetFlakes = 0;
    const isSnowing = condition === 'snow' || condition === 'blizzard' || condition === 'sleet';
    const isDiamondDust = condition === 'frost' || condition === 'freezing_fog';
    const isAshfall = condition === 'volcanic_ash';
    if (condition === 'blizzard') {
      targetFlakes = Math.round((28 + expCurve * 380) * dScale);
    } else if (condition === 'snow') {
      targetFlakes = Math.round((8 + expCurve * 332) * dScale);
    } else if (condition === 'volcanic_ash') {
      targetFlakes = Math.round((16 + expCurve * 195) * dScale);
    } else if (condition === 'sleet') {
      targetFlakes = Math.round((6 + expCurve * 64) * dScale);
    } else if (isDiamondDust) {
      targetFlakes = Math.round((5 + expCurve * 115) * dScale);
    }

    const flakes: SnowFlake[] = Array.from({ length: targetFlakes }, () => {
      const depth = 0.22 + Math.random() * 0.78;
      const variant = sampleCrystalHabit(habitProfile.weights, Math.random());
      const ar = habitAreaRatio[variant]!;
      const mMg = habitMassMg[variant]! * (0.65 + depth * 0.75);
      const dMm = habitDiamMm[variant]! * (0.7 + depth * 0.6);
      const vtMs = isAshfall
        ? computeTephraFallVelocityMs(0.35 + depth * 0.75, 0.55)
        : heymsfieldWestbrookFallSpeedMs(dMm, ar, mMg, tempC, pressureHpa, liveRh);
      const fallSpeedPx = isDiamondDust
        ? 10 + vtMs * 16 * (0.45 + effInt * 0.6)
        : isAshfall
          ? 24 + vtMs * 28 * (0.55 + effInt * 0.65)
          : 14 + vtMs * 34 * (0.55 + effInt * 0.65);
      return {
        x: Math.random() * W,
        y: Math.random() * H,
        vx: 0,
        vy: fallSpeedPx,
        vtMs: Math.max(0.18, vtMs),
        r: isDiamondDust ? 0.6 + depth * 1.4 : isAshfall ? 1.1 + depth * 1.9 : 0.9 + depth * (1.5 + effInt * 1.1),
        depth,
        fallSpeedPx,
        phase: Math.random() * Math.PI * 2,
        swayFreq: 0.7 + Math.random() * 1.1,
        swayAmp: (isSnowing ? 9 : 4) + depth * (condition === 'snow' || condition === 'blizzard' ? 10 + effInt * 22 : 12),
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * (variant === 0 ? 1.1 : 1.7),
        variant,
        iceBlue: Math.random() > 0.62,
      };
    });

    let targetDrops = 0;
    if (condition === 'hurricane') {
      targetDrops = Math.round((34 + expCurve * 410) * dScale);
    } else if (condition === 'rain' || condition === 'freezing_rain') {
      targetDrops = Math.round((14 + expCurve * 346) * dScale);
    } else if (condition === 'storm') {
      targetDrops = Math.round((24 + expCurve * 356) * dScale);
    } else if (condition === 'sleet') {
      targetDrops = Math.round((12 + expCurve * 158) * dScale);
    } else if (condition === 'hail') {
      targetDrops = Math.round((8 + expCurve * 92) * dScale);
    }

    const isSolidPellet = condition === 'hail' || condition === 'sleet';
    const windRadScreen = (windAngleDeg * Math.PI) / 180;
    const rainSkewBase =
      Math.cos(windRadScreen) *
      Math.min(
        0.58,
        (baseWindMph / 45) * 0.34 + (condition === 'hurricane' ? 0.22 : condition === 'storm' || condition === 'hail' ? 0.08 : 0.03),
      );

    const drops: PrecipDrop[] = Array.from({ length: targetDrops }, () => {
      const depth = 0.32 + Math.random() * 0.68;
      const dMm =
        condition === 'hail'
          ? 6 + expCurve * 26 + depth * 14
          : sampleRaindropDiameterMm(rainRateMmH, Math.random());
      const vtMs =
        condition === 'hail'
          ? hailTerminalVelocityMs(dMm)
          : raindropTerminalVelocityMs(dMm, pressureHpa, tempC);
      const baseVy = vtMs * (condition === 'hail' ? 38 : 74) * (0.55 + depth * 0.55);
      const r =
        condition === 'hail'
          ? (1.8 + Math.sqrt(dMm) * 0.65) * (0.65 + depth * 0.45)
          : condition === 'sleet'
            ? 1.2 + depth * 1.1
            : 0.75 + dMm * 0.25;
      return {
        x: Math.random() * (W + 160) - 80,
        y: Math.random() * H,
        vy: baseVy,
        vx: baseVy * rainSkewBase,
        baseVy,
        diameterMm: dMm,
        len: 7 + (vtMs / 9.2) * (10 + depth * (10 + effInt * 14)),
        r,
        depth,
        alpha: 0.1 + depth * (0.12 + effInt * 0.28),
        spin: Math.random() * Math.PI * 2,
        bounces: 0,
      };
    });

    const splashes: SplashRing[] = [];

    const targetRibbons =
      condition === 'wind' || condition === 'tornado' || condition === 'hurricane' || condition === 'blizzard'
        ? Math.round((2 + expCurve * 24) * (isMobile ? 0.7 : 1))
        : 0;
    const ribbons: WindRibbon[] = Array.from({ length: targetRibbons }, () => ({
      x: Math.random() * W,
      y: 40 + Math.random() * (H - 80),
      len: 95 + Math.random() * (120 + effInt * 200),
      speed: 190 + effInt * 540 + Math.random() * 140,
      amp: 4 + Math.random() * (6 + effInt * 16),
      freq: 0.018 + Math.random() * 0.015,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.05 + effInt * 0.18 + Math.random() * 0.05,
    }));

    const eventPalette: string[] = [];
    for (const ev of activeEvents) {
      for (const c of ev.sparkRgb) {
        if (!eventPalette.includes(c)) eventPalette.push(c);
      }
    }
    const hasFireworksEvent =
      holidayDisplay !== 'off' && activeEvents.some((ev) => Boolean(ev.fireworks));
    const hasBlowingSnow = secondaryHazardsRef.current.includes('blowing_snow');
    let targetMotes = 0;
    if (condition === 'wind') targetMotes = Math.round((5 + expCurve * 58) * dScale);
    else if (condition === 'tornado') targetMotes = Math.round((28 + expCurve * 78) * dScale);
    else if (condition === 'sandstorm') targetMotes = Math.round((34 + expCurve * 96) * dScale);
    else if (condition === 'wildfire') targetMotes = Math.round((22 + expCurve * 84) * dScale);
    else if (condition === 'heat') targetMotes = Math.round((6 + expCurve * 56) * dScale);
    else if (condition === 'haze') targetMotes = Math.round((8 + expCurve * 64) * dScale);
    else if (condition === 'fog') targetMotes = Math.round((6 + expCurve * 48) * dScale);
    if (aerosolRegime === 'wildfire_smoke' || aerosolRegime === 'blowing_dust' || aerosolRegime === 'pollen' || aerosolRegime === 'volcanic_ash') {
      targetMotes = Math.max(targetMotes, Math.round((24 + expCurve * 38) * dScale));
    } else if (hasBlowingSnow) {
      targetMotes = Math.max(targetMotes, Math.round(28 * dScale));
    }

    const isCalmAerosol =
      condition === 'haze' ||
      condition === 'fog' ||
      condition === 'heat' ||
      aerosolRegime === 'urban_haze' ||
      aerosolRegime === 'pollen' ||
      (aerosolRegime === 'wildfire_smoke' && condition !== 'wildfire');

    const bagnoldRate = condition === 'sandstorm' ? computeBagnoldSaltation(baseWindMph * 0.44704, 0.22) : null;
    const saltationPush = bagnoldRate && bagnoldRate.isSaltating ? Math.min(260, 120 + bagnoldRate.massFluxKgMS * 480) : 140;

    const envMotes: AmbientMote[] = Array.from({ length: targetMotes }, (_, i) => ({
      x: Math.random() * W,
      y: condition === 'sandstorm' || aerosolRegime === 'blowing_dust' || hasBlowingSnow ? H * (0.42 + Math.random() * 0.56) : Math.random() * H,
      vy:
        condition === 'wildfire'
          ? -(26 + Math.random() * 44)
          : condition === 'heat'
            ? -(6 + Math.random() * 10)
            : aerosolRegime === 'wildfire_smoke'
              ? -(6 + Math.random() * 14)
              : aerosolRegime === 'pollen'
                ? (Math.random() - 0.5) * 6
                : (Math.random() - 0.5) * 8,
      vx:
        condition === 'sandstorm'
          ? (Math.cos(windRadScreen) || 1) * (saltationPush + power * 75 + Math.random() * 120)
          : condition === 'wind' || aerosolRegime === 'blowing_dust' || hasBlowingSnow
            ? (Math.cos(windRadScreen) || 1) * (150 + power * 65 + Math.random() * 90)
            : isCalmAerosol
              ? (Math.cos(windRadScreen) || 1) * (8 + Math.random() * 14)
              : (Math.random() - 0.5) * 14,
      r:
        condition === 'wind' || condition === 'tornado'
          ? 2.4 + Math.random() * 2.4
          : condition === 'wildfire'
            ? 1.2 + Math.random() * 2.1
            : aerosolRegime === 'pollen'
              ? 1.2 + Math.random() * 1.4
              : 1.0 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      freq: isCalmAerosol && condition !== 'wind' ? 0.22 + Math.random() * 0.35 : 0.9 + Math.random() * 1.6,
      colorIdx: i % 5,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 4.5,
      pitch: Math.random() * Math.PI * 2,
      pitchSpeed: (Math.random() - 0.5) * 6.5,
      species: pickLeafSpecies(i, season === 'spring'),
      leaf: (condition === 'wind' && season === 'fall') || (condition === 'tornado' && i % 2 === 0),
      petal: condition === 'wind' && season === 'spring',
    }));

    const activeEventPalette = holidayDisplay === 'off' ? [] : eventPalette;
    const showEphemeralHoliday =
      (holidayDisplay === 'ephemeral' || holidayDisplay === 'both') && activeEvents.length > 0;

    const eventMoteCount =
      activeEventPalette.length > 0
        ? Math.round((hasFireworksEvent ? 26 : showEphemeralHoliday ? 24 : 16) * (activeEvents.length > 1 ? 1.25 : 1) * dScale)
        : 0;
    const eventMotes: AmbientMote[] = Array.from({ length: eventMoteCount }, (_, i) => ({
      x: Math.random() * W,
      y: Math.random() * H,
      vy: -(6 + Math.random() * 14),
      vx: (Math.random() - 0.5) * 8,
      r: 1.0 + Math.random() * 1.9,
      phase: Math.random() * Math.PI * 2,
      freq: 0.8 + Math.random() * 1.4,
      colorIdx: i % Math.max(1, activeEventPalette.length),
      rot: 0,
      rotSpeed: 0,
    }));

    const variantCounters = new Map<SpecialEventId, number>();
    const nextVariantForEvent = (id: SpecialEventId): number => {
      const cur = variantCounters.get(id) ?? 0;
      variantCounters.set(id, cur + 1);
      return cur;
    };

    const ephemeralMotifs: EphemeralMotif[] = showEphemeralHoliday
      ? activeEvents.flatMap((ev, evIdx) => {
          const perEvent = isMobile ? 2 : 3;
          return Array.from({ length: perEvent }, (_, k) =>
            buildEphemeralMotif(ev, W, H, evIdx * 2 + k, true, nextVariantForEvent(ev.id)),
          );
        })
      : [];

    const showHumidVisuals =
      humidity.condensationIndex >= 0.14 && liveTempF > 38 && frostPower === 0;
    const vaporWisps: HumidityWisp[] = showHumidVisuals
      ? Array.from(
          { length: Math.round((3 + humidity.vaporDensity * 10) * dScale) },
          (_, idx) => ({
            x: Math.random() * W,
            y: Math.random() * H,
            vx: (idx % 2 === 0 ? 1 : -1) * (4 + Math.random() * 10 + baseWindMph * 0.4),
            vy: (Math.random() - 0.5) * 3,
            rx: 56 + Math.random() * 88,
            ry: 16 + Math.random() * 24,
            phase: Math.random() * Math.PI * 2,
            alpha: (0.045 + humidity.vaporDensity * 0.095) * (isDarkTheme ? 1 : 0.72),
          }),
        )
      : [];
    const edgeDewBeads: EdgeDewBead[] = showHumidVisuals
      ? Array.from(
          { length: Math.round((8 + humidity.condensationIndex * 26) * dScale) },
          (_, idx) => {
            const maxR = 1.4 + humidity.condensationIndex * (1.8 + Math.random() * 1.9);
            return {
              xFrac: 0.04 + Math.random() * 0.92,
              topOffset: Math.random() * 6,
              colliderIdx: idx,
              r: maxR * (0.4 + Math.random() * 0.6),
              maxR,
              dripY: 0,
              creepSpeed: liveRh >= 86 ? 4 + Math.random() * 7 : 0,
              phase: Math.random() * Math.PI * 2,
            };
          },
        )
      : [];

    const starCount =
      condition === 'clear' && !isDay ? Math.round(([18, 30, 46, 68][power - 1] ?? 30) * dScale) : 0;
    const stars: StarTwinkle[] = Array.from({ length: starCount }, () => ({
      x: Math.random() * W,
      y: Math.random() * (H * 0.48),
      r: 0.7 + Math.random() * 1.3,
      phase: Math.random() * Math.PI * 2,
      freq: 0.8 + Math.random() * 1.8,
    }));

    const bolts: LightningBolt[] = [];
    const bursts: FireworkBurst[] = [];
    const shootingStars: ShootingStar[] = [];
    const boltIntervalMs = condition === 'storm' ? lightningProfile.meanIntervalMs : 999_999;
    let nextBoltAt = condition === 'storm' ? performance.now() + 900 : Number.POSITIVE_INFINITY;
    let nextMeteorAt = opticsRef.current.meteorShower ? performance.now() + 2800 : Number.POSITIVE_INFINITY;
    let flashAlpha = 0;
    let nextBurstAt = hasFireworksEvent ? performance.now() + 1800 : Number.POSITIVE_INFINITY;
    let lastBasinDropAt = 0;
    const emitToBasin = (evt: BasinDepositEvent) => {
      emitBasinRef.current(evt);
    };

    let rafId = 0;
    let lastT = 0;
    let lastRafAt = 0;
    let timeSec = 0;
    let fpsEma = Math.max(60, perfGovernorRef.current.getDisplayHz());
    let workMsEma = 1;
    let lastTelemetryAt = 0;
    let lastExclusionSyncAt = -1;
    let uiExclusionRects: UiExclusionRect[] = [];

    const collectUiExclusionRects = () => {
      const next: UiExclusionRect[] = [];
      for (let i = 0; i < physics.colliders.length; i++) {
        const col = physics.colliders[i]!;
        if (col.width < 24 || col.height < 18) continue;
        if (col.right < 0 || col.left > W || col.bottom < 0 || col.top > H) continue;
        if (col.width > W * 0.94 && col.height > H * 0.85) continue;
        next.push({
          left: col.left,
          top: col.top,
          width: col.width,
          height: col.height,
          radius: col.kind === 'circle' ? Math.min(col.width, col.height) * 0.5 : col.borderRadius,
        });
      }
      if (typeof document !== 'undefined') {
        const nodes = document.querySelectorAll(UI_EXCLUSION_SELECTOR);
        for (let i = 0; i < nodes.length && next.length < 96; i++) {
          const el = nodes[i]!;
          if (el.hasAttribute('data-wfx-ignore') || el.closest('.wfx-basin-bar, [data-wfx-ignore]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 28 || r.height < 20) continue;
          if (r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;
          if (r.width > W * 0.94 && r.height > H * 0.85) continue;
          let dup = false;
          for (let j = 0; j < next.length; j++) {
            const ex = next[j]!;
            if (
              Math.abs(ex.left - r.left) < 2 &&
              Math.abs(ex.top - r.top) < 2 &&
              Math.abs(ex.width - r.width) < 2 &&
              Math.abs(ex.height - r.height) < 2
            ) {
              dup = true;
              break;
            }
          }
          if (dup) continue;
          const cs = window.getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) <= 0.05) continue;
          const rawRad = parseFloat(cs.borderTopLeftRadius) || 0;
          const radius = cs.borderTopLeftRadius.includes('%')
            ? (rawRad / 100) * Math.min(r.width, r.height)
            : rawRad;
          next.push({
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
            radius: Math.min(radius, r.width * 0.5, r.height * 0.5),
          });
        }
      }
      uiExclusionRects = next;
    };

    const markExclusionsDirty = () => {
      lastExclusionSyncAt = -1;
    };
    window.addEventListener('scroll', markExclusionsDirty, { passive: true });
    window.addEventListener('resize', markExclusionsDirty, { passive: true });

    const applyUiExclusionClip = () => {
      if (uiExclusionRects.length === 0) return false;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      for (let idx = 0; idx < uiExclusionRects.length; idx++) {
        const r = uiExclusionRects[idx]!;
        addRoundedRectPath(ctx, r.left, r.top, r.width, r.height, r.radius);
      }
      ctx.clip('evenodd');
      return true;
    };

    // Reusable zero-allocation batch buffers for 240fps hot paths
    const dotWhiteDim: number[] = [];
    const dotWhiteBright: number[] = [];
    const dotIce: number[] = [];
    const farRainSegs: number[] = [];
    const midRainSegs: number[] = [];
    const nearRainSegs: number[] = [];

    const step = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        lastRafAt = 0;
        return;
      }
      const rawRafDelta = lastRafAt ? now - lastRafAt : 16.67;
      lastRafAt = now;
      perfGovernorRef.current.observeRafTick(rawRafDelta);

      const perf = perfProfileRef.current;
      const govSnap = perfGovernorRef.current.getSnapshot();
      const targetFps = Math.max(60, perfGovernorRef.current.getEffectiveTargetFps('main'));
      const rawDeltaMs = lastT ? now - lastT : rawRafDelta;
      if (!shouldRunRafFrame(now, lastT, targetFps, govSnap.displayHz)) {
        rafId = requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(0.1, Math.max(0.002, rawDeltaMs / 1000));
      lastT = now;
      timeSec += dt;
      fpsEma = fpsEma * 0.88 + Math.min(480, 1 / Math.max(0.002, dt)) * 0.12;
      const workStart = performance.now();

      const scaleDenom = Math.max(0.12, initPerf.particleScale);
      const scaleFactor = Math.min(1, (perf.particleScale * (govSnap.setting === 'auto' ? govSnap.dynamicScale : 1)) / scaleDenom);

      const isDark = isDarkTheme;
      ctx.clearRect(0, 0, W, H);
      physics.refreshColliders(W, H, false);
      physics.syncElementFrost(frostPower, isDark, windAngleDeg, spectralSeed);
      physics.syncBounds(false, perf.boundsSyncMs);
      if (lastExclusionSyncAt < 0 || now - lastExclusionSyncAt >= perf.boundsSyncMs) {
        collectUiExclusionRects();
        lastExclusionSyncAt = now;
      }

      const centerWind = windField.sample(W * 0.5, H * 0.5, timeSec, baseWindMph, power);
      const motion = getMotionRef.current();
      const motionVec = resolveMotionPhysics(motion);
      const motionActive = motionVec.active;
      const gX = motionVec.gx;
      const gY = motionVec.gy;
      const tanX = -gY;
      const tanY = gX;
      const effGravityMs2 = 9.80665 * Math.max(0.22, motionVec.inPlaneMag);
      physics.setDeviceMotion(motion);

      const releasedLeaves: EjectedLeaf[] = [];
      physics.step(dt, condition, power, season, baseWindMph, releasedLeaves, {
        tempF: liveTempF,
        humidity: liveRh,
        intensity: effInt,
        isDay,
        windDirectionDeg,
        cloudCoverPct: cloudPct,
        shortwaveWm2: shortwave,
        pressureHpa,
        vpdHpa: evap.vpdHpa,
        precipMmH: rainRateMmH,
        aerosolRegime,
        onBasinDeposit: emitToBasin,
      });
      for (let e = 0; e < releasedLeaves.length; e++) {
        const lf = releasedLeaves[e]!;
        if (envMotes.length < 90) {
          envMotes.push({
            x: lf.x,
            y: lf.y,
            vx: lf.vx,
            vy: lf.vy,
            r: lf.r,
            phase: Math.random() * Math.PI * 2,
            freq: 1.5,
            colorIdx: lf.colorIdx,
            rot: lf.rot,
            rotSpeed: lf.rotSpeed,
            pitch: 0.3,
            pitchSpeed: (Math.random() - 0.5) * 8,
            species: lf.species ?? pickLeafSpecies(lf.colorIdx, Boolean(lf.isPetal)),
            leaf: !lf.isPetal,
            petal: lf.isPetal,
          });
        }
      }

      if ((condition === 'snow' || condition === 'blizzard') && effInt >= 0.72) {
        // Koschmieder visibility extinction veil on extreme heavy snow / blizzard
        const visKm = Math.max(0.14, 1.4 - (effInt - 0.72) * 4.6);
        const whiteoutA = koschmiederOpticalAlpha(visKm, 0.08) * (condition === 'blizzard' ? 0.55 : 0.42);
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, isDark ? `rgba(203, 213, 225, ${whiteoutA.toFixed(3)})` : `rgba(241, 245, 249, ${(whiteoutA * 1.4).toFixed(3)})`);
        g.addColorStop(1, isDark ? `rgba(148, 163, 184, ${(whiteoutA * 0.4).toFixed(3)})` : `rgba(226, 232, 240, ${(whiteoutA * 0.55).toFixed(3)})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }

      if (stars.length > 0) {
        const lunarFade = Math.max(0.35, 1 - lunarRef.current.illumination * 0.48);
        for (let i = 0; i < stars.length; i++) {
          const s = stars[i]!;
          s.phase += dt * s.freq;
          const tw = (0.22 + 0.78 * (0.5 + 0.5 * Math.sin(s.phase))) * lunarFade;
          ctx.fillStyle = isDark
            ? `rgba(248, 250, 252, ${(tw * 0.68).toFixed(3)})`
            : `rgba(255, 255, 255, ${(tw * 0.55).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Meteor shower shooting stars during active astronomical windows
      if (opticsRef.current.meteorShower && now >= nextMeteorAt) {
        shootingStars.push({
          x: W * (0.15 + Math.random() * 0.7),
          y: H * (0.04 + Math.random() * 0.2),
          vx: (Math.random() > 0.5 ? 1 : -1) * (340 + Math.random() * 240),
          vy: 160 + Math.random() * 140,
          len: 42 + Math.random() * 44,
          age: 0,
          maxAge: 0.48 + Math.random() * 0.25,
        });
        nextMeteorAt = now + 2600 + Math.random() * 4500;
      }
      for (let m = shootingStars.length - 1; m >= 0; m--) {
        const ms = shootingStars[m]!;
        ms.age += dt;
        if (ms.age >= ms.maxAge) {
          shootingStars.splice(m, 1);
          continue;
        }
        ms.x += ms.vx * dt;
        ms.y += ms.vy * dt;
        const a = Math.sin((ms.age / ms.maxAge) * Math.PI) * 0.85;
        const mag = Math.max(1, Math.hypot(ms.vx, ms.vy));
        const tx = ms.x - (ms.vx / mag) * ms.len;
        const ty = ms.y - (ms.vy / mag) * ms.len;
        const g = ctx.createLinearGradient(tx, ty, ms.x, ms.y);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, `rgba(248,250,252,${a.toFixed(3)})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(ms.x, ms.y);
        ctx.stroke();
      }

      if (flakes.length > 0) {
        const activeFlakeCount = Math.min(flakes.length, Math.max(6, Math.round(flakes.length * scaleFactor)));
        const invH = 1 / Math.max(1, H);
        dotWhiteDim.length = 0;
        dotWhiteBright.length = 0;
        dotIce.length = 0;

        for (let i = 0; i < activeFlakeCount; i++) {
          const f = flakes[i]!;
          const curl = windField.sample(f.x, f.y, timeSec, baseWindMph, power);
          const stFreq = computeStrouhalFlutterHz(0.0045 + f.depth * 0.004, Math.max(0.25, f.vtMs), 0.2);
          f.phase += dt * Math.max(f.swayFreq, stFreq * 0.35);
          f.rot += (f.rotSpeed + (motionActive ? motionVec.omegaZ * 0.6 : 0)) * dt;
          const ablFactor = sampleLogWindLut(Math.max(0.04, 1 - f.y * invH));
          const force = physics.applyAirForce(f, dt, 1.0);
          const swayMag = Math.sin(f.phase) * f.swayAmp * 0.55;
          const gravSpeed = f.fallSpeedPx * (0.75 + f.depth * 0.45) * (0.35 + 0.65 * Math.max(0.15, motionVec.inPlaneMag));
          const relVx = f.vx - curl.vx * f.depth * ablFactor;
          const relVy = f.vy - curl.vy * 0.22 * f.depth * ablFactor;
          const magnus = computeMagnusAcceleration(f.rotSpeed, relVx, relVy, 0.035);
          const targetVx =
            gravSpeed * gX +
            swayMag * tanX +
            curl.vx * f.depth * ablFactor +
            (motionActive ? motionVec.ix * 360 + motionVec.omegaZ * (f.y - H * 0.5) * 0.08 : 0);
          const targetVy =
            gravSpeed * gY +
            swayMag * tanY +
            curl.vy * 0.22 * f.depth * ablFactor +
            (motionActive ? motionVec.iy * 360 - motionVec.omegaZ * (f.x - W * 0.5) * 0.08 : 0);
          const tauP = computeParticleRelaxationTimeSec(f.vtMs * 0.7 + 0.3, effGravityMs2);
          const relax = 1 - Math.exp(-dt / tauP);
          f.vx += (targetVx - f.vx) * relax + (force.dvx * 16 + magnus.ax * dt);
          f.vy += (targetVy - f.vy) * relax + (force.dvy * 12 + magnus.ay * dt);
          f.x += f.vx * dt;
          f.y += f.vy * dt;

          if (isSnowing && gY > 0.12 && physics.tryDepositSnowflake(f.x, f.y, f.r, power, f.iceBlue)) {
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + curl.vx, gravSpeed * gY, 12);
            f.x = sp.x;
            f.y = sp.y;
            f.vx = gravSpeed * gX + curl.vx * 0.5;
            f.vy = gravSpeed * gY;
          }

          if (f.y > H + 14 && gY > 0.2) {
            if (isSnowing && now - lastBasinDropAt > 48 && Math.random() < 0.22) {
              lastBasinDropAt = now;
              emitToBasin({
                kind: 'snow',
                xNorm: Math.max(0.01, Math.min(0.99, f.x / Math.max(1, W))),
                mass: 0.45 + f.depth * 0.4,
                velocityY: Math.hypot(f.vx, f.vy),
                radius: f.r,
              });
            }
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + curl.vx, gravSpeed * gY, 12);
            f.x = sp.x;
            f.y = sp.y;
            f.vx = gravSpeed * gX + curl.vx * 0.5;
            f.vy = gravSpeed * gY;
          } else if (f.y < -18 || f.y > H + 18 || f.x < -18 || f.x > W + 18) {
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + curl.vx, gravSpeed * gY, 12);
            f.x = sp.x;
            f.y = sp.y;
            f.vx = gravSpeed * gX + curl.vx * 0.5;
            f.vy = gravSpeed * gY;
          }

          const baseA = (0.24 + f.depth * 0.62) * Math.min(1, 0.5 + power * 0.14);
          if (isDiamondDust) {
            const twinkle = 0.45 + 0.55 * Math.sin(f.phase * 2.1);
            const a = baseA * twinkle;
            ctx.fillStyle = f.iceBlue
              ? `rgba(${isDark ? '186,230,253' : '125,211,252'},${a.toFixed(3)})`
              : `rgba(255,255,255,${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
            if (f.depth > 0.72 && twinkle > 0.78 && perf.tier !== 'potato') {
              ctx.strokeStyle = `rgba(240,249,255,${(a * 0.75).toFixed(3)})`;
              ctx.lineWidth = 0.7;
              ctx.beginPath();
              ctx.moveTo(f.x - f.r * 2.2, f.y);
              ctx.lineTo(f.x + f.r * 2.2, f.y);
              ctx.moveTo(f.x, f.y - f.r * 2.2);
              ctx.lineTo(f.x, f.y + f.r * 2.2);
              ctx.stroke();
            }
          } else if (!isAshfall && f.depth > 0.52 && atlas[f.variant] && perf.tier !== 'potato') {
            const sz = 6 + f.depth * (6.5 + power * 1.4);
            const cos = Math.cos(f.rot);
            const sin = Math.sin(f.rot);
            ctx.globalAlpha = Math.min(0.92, baseA);
            ctx.setTransform(
              currentDpr * cos,
              currentDpr * sin,
              -currentDpr * sin,
              currentDpr * cos,
              currentDpr * f.x,
              currentDpr * f.y,
            );
            ctx.drawImage(atlas[f.variant]!, -sz * 0.5, -sz * 0.5, sz, sz);
          } else if (isAshfall) {
            ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
            ctx.fillStyle = f.iceBlue ? `rgba(100,116,139,${(baseA * 0.85).toFixed(3)})` : `rgba(51,65,85,${(baseA * 0.92).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(f.x, f.y, f.r * 1.35, f.r * 0.72, f.rot, 0, Math.PI * 2);
            ctx.fill();
          } else if (f.iceBlue) {
            dotIce.push(f.x, f.y, f.r);
          } else if (baseA > 0.52) {
            dotWhiteBright.push(f.x, f.y, f.r);
          } else {
            dotWhiteDim.push(f.x, f.y, f.r);
          }
        }
        ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
        ctx.globalAlpha = 1;

        if (dotWhiteDim.length > 0) {
          ctx.fillStyle = 'rgba(248,250,252,0.42)';
          ctx.beginPath();
          for (let j = 0; j < dotWhiteDim.length; j += 3) {
            const x = dotWhiteDim[j]!;
            const y = dotWhiteDim[j + 1]!;
            const r = dotWhiteDim[j + 2]!;
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        if (dotWhiteBright.length > 0) {
          ctx.fillStyle = 'rgba(248,250,252,0.74)';
          ctx.beginPath();
          for (let j = 0; j < dotWhiteBright.length; j += 3) {
            const x = dotWhiteBright[j]!;
            const y = dotWhiteBright[j + 1]!;
            const r = dotWhiteBright[j + 2]!;
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        if (dotIce.length > 0) {
          ctx.fillStyle = isDark ? 'rgba(186,230,253,0.68)' : 'rgba(125,211,252,0.68)';
          ctx.beginPath();
          for (let j = 0; j < dotIce.length; j += 3) {
            const x = dotIce[j]!;
            const y = dotIce[j + 1]!;
            const r = dotIce[j + 2]!;
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      if (drops.length > 0) {
        const activeDropCount = Math.min(drops.length, Math.max(8, Math.round(drops.length * scaleFactor)));
        const invH = 1 / Math.max(1, H);
        ctx.lineCap = 'round';
        const isFreezing = condition === 'freezing_rain' || condition === 'sleet';
        farRainSegs.length = 0;
        midRainSegs.length = 0;
        nearRainSegs.length = 0;

        for (let i = 0; i < activeDropCount; i++) {
          const d = drops[i]!;
          const prevY = d.y;
          const ablFactor = sampleLogWindLut(Math.max(0.04, 1 - d.y * invH));
          const curl = windField.sample(d.x, d.y, timeSec, baseWindMph, power);
          if (isSolidPellet) {
            d.vx += (980 * gX + (motionActive ? motionVec.ix * 420 : 0)) * dt;
            d.vy += (980 * gY + (motionActive ? motionVec.iy * 420 : 0)) * dt;
          }
          const force = physics.applyAirForce(d, dt, 0.32);
          const windSkew = d.baseVy * rainSkewBase * ablFactor;
          const gravSpeed = d.baseVy * (0.35 + 0.65 * Math.max(0.18, motionVec.inPlaneMag));
          const targetVx =
            gravSpeed * gX +
            windSkew +
            curl.vx * (0.45 + d.depth * 0.55) * ablFactor +
            (motionActive ? motionVec.ix * 360 : 0);
          const targetVy =
            gravSpeed * gY +
            (motionActive ? motionVec.iy * 360 : 0) +
            curl.vy * 0.16 * ablFactor;
          const tauD = computeParticleRelaxationTimeSec(d.baseVy / 74, effGravityMs2);
          const relaxD = 1 - Math.exp(-dt / tauD);
          if (!isSolidPellet) {
            d.vx += (targetVx - d.vx) * Math.max(0.14, relaxD) + force.dvx * 2.5;
            d.vy += (targetVy - d.vy) * Math.max(0.14, relaxD) + force.dvy * 2.0;
          } else {
            d.vx += force.dvx * 2.5;
          }
          d.y += d.vy * dt;
          d.x += d.vx * dt;
          d.spin += (4.5 + (motionActive ? Math.abs(motionVec.omegaZ) : 0)) * dt;

          const curSkew = gY > 0.25 && d.vy > 40 ? d.vx / d.vy : 0;
          const inShadow = !isSolidPellet && gY > 0.25 && physics.isInPrecipShadow(d.x, d.y, curSkew);
          const virgaScale = !isSolidPellet && evap.virgaEvapFactor > 0.2
            ? Math.max(0.28, 1 - (d.y / Math.max(1, H)) * evap.virgaEvapFactor * 0.72)
            : 1.0;

          const surfaceHit = d.vy > 0 && gY > 0.15 ? physics.tryCollideDrop(d.x, d.y, prevY, isFreezing) : null;
          if (surfaceHit) {
            if (isSolidPellet && d.bounces < 1) {
              d.y = surfaceHit.hitY - 1;
              d.vy = -Math.abs(d.vy) * (condition === 'hail' ? 0.38 : 0.24);
              d.vx += (Math.random() - 0.5) * 150;
              d.bounces++;
              if (splashes.length < 56) {
                splashes.push({ x: d.x, y: surfaceHit.hitY, age: 0, maxAge: 0.24, maxR: condition === 'hail' ? 10 + power * 1.5 : 5.5 });
              }
              continue;
            }
            if (splashes.length < 56 && Math.random() < 0.45) {
              splashes.push({ x: d.x, y: surfaceHit.hitY, age: 0, maxAge: 0.22, maxR: 4.5 + power * 1.2 });
            }
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + windSkew, gravSpeed * gY, 24);
            d.x = sp.x;
            d.y = sp.y;
            d.vx = gravSpeed * gX + windSkew;
            d.vy = gravSpeed * gY;
            d.bounces = 0;
            continue;
          }

          if (d.y >= H - 3 && gY > 0.2) {
            if (isSolidPellet && d.bounces < 1) {
              d.y = H - 3;
              d.vy = -Math.abs(d.vy) * (condition === 'hail' ? 0.36 : 0.25);
              d.vx += (Math.random() - 0.5) * 140;
              d.bounces++;
              if (splashes.length < 48) {
                splashes.push({ x: d.x, y: H - 2, age: 0, maxAge: 0.28, maxR: condition === 'hail' ? 12 + power * 2 : 7 });
              }
              continue;
            }
            if (now - lastBasinDropAt > 42 && Math.random() < 0.3) {
              lastBasinDropAt = now;
              emitToBasin({
                kind: condition === 'hail' ? 'hail' : 'rain',
                xNorm: Math.max(0.01, Math.min(0.99, d.x / Math.max(1, W))),
                mass: condition === 'hail' ? 0.7 + d.depth * 0.6 : 0.3 + d.diameterMm * 0.14,
                velocityY: Math.hypot(d.vx, d.vy),
                radius: d.r,
              });
            }
            if (!isSolidPellet && Math.random() < 0.25 && splashes.length < 42) {
              splashes.push({ x: d.x, y: H - 2, age: 0, maxAge: 0.24, maxR: 5 + power * 1.4 });
            }
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + windSkew, gravSpeed * gY, 24);
            d.x = sp.x;
            d.y = sp.y;
            d.vx = gravSpeed * gX + windSkew;
            d.vy = gravSpeed * gY;
            d.bounces = 0;
          } else if (d.x > W + 90 || d.x < -90 || d.y > H + 32 || d.y < -42) {
            const sp = respawnOnUphillEdge(W, H, gravSpeed * gX + windSkew, gravSpeed * gY, 24);
            d.x = sp.x;
            d.y = sp.y;
            d.vx = gravSpeed * gX + windSkew;
            d.vy = gravSpeed * gY;
            d.bounces = 0;
          }

          if (inShadow) continue;

          if (condition === 'hail') {
            ctx.save();
            ctx.translate(d.x, d.y);
            ctx.rotate(d.spin);
            ctx.beginPath();
            for (let k = 0; k < 5; k++) {
              const a = (k / 5) * Math.PI * 2;
              const rx = Math.cos(a) * d.r;
              const ry = Math.sin(a) * d.r * 0.9;
              if (k === 0) ctx.moveTo(rx, ry);
              else ctx.lineTo(rx, ry);
            }
            ctx.closePath();
            ctx.fillStyle = isDark
              ? `rgba(224,242,254,${Math.min(0.92, d.alpha + 0.42).toFixed(3)})`
              : `rgba(186,230,253,${Math.min(0.92, d.alpha + 0.48).toFixed(3)})`;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.85)';
            ctx.lineWidth = 0.8;
            ctx.stroke();
            ctx.restore();
          } else if (condition === 'sleet') {
            ctx.beginPath();
            ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(224,242,254,${Math.min(0.88, d.alpha + 0.35).toFixed(3)})`;
            ctx.fill();
          } else {
            const oblateGain = 1 + (1 - computeRaindropAspectRatio(d.diameterMm)) * 0.22;
            const effLen = d.len * virgaScale * oblateGain;
            const vMag = Math.max(1e-3, Math.hypot(d.vx, d.vy));
            const ux = d.vx / vMag;
            const uy = d.vy / vMag;
            if (d.depth < 0.55) {
              farRainSegs.push(d.x, d.y, d.x - effLen * ux, d.y - effLen * uy);
            } else if (d.depth < 0.82) {
              midRainSegs.push(d.x, d.y, d.x - effLen * ux, d.y - effLen * uy);
            } else {
              nearRainSegs.push(d.x, d.y, d.x - effLen * ux, d.y - effLen * uy);
            }
          }
        }

        const rainRgb =
          condition === 'freezing_rain'
            ? '224,242,254'
            : isDark
              ? '186,230,253'
              : '14,116,144';
        if (farRainSegs.length > 0) {
          ctx.lineWidth = 0.85;
          ctx.strokeStyle = `rgba(${rainRgb},${(0.24 * Math.min(1, 0.55 + power * 0.14)).toFixed(3)})`;
          ctx.beginPath();
          for (let j = 0; j < farRainSegs.length; j += 4) {
            ctx.moveTo(farRainSegs[j]!, farRainSegs[j + 1]!);
            ctx.lineTo(farRainSegs[j + 2]!, farRainSegs[j + 3]!);
          }
          ctx.stroke();
        }
        if (midRainSegs.length > 0) {
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = `rgba(${rainRgb},${(0.40 * Math.min(1, 0.55 + power * 0.14)).toFixed(3)})`;
          ctx.beginPath();
          for (let j = 0; j < midRainSegs.length; j += 4) {
            ctx.moveTo(midRainSegs[j]!, midRainSegs[j + 1]!);
            ctx.lineTo(midRainSegs[j + 2]!, midRainSegs[j + 3]!);
          }
          ctx.stroke();
        }
        if (nearRainSegs.length > 0) {
          ctx.lineWidth = 1.65;
          ctx.strokeStyle = `rgba(${rainRgb},${(0.58 * Math.min(1, 0.55 + power * 0.14)).toFixed(3)})`;
          ctx.beginPath();
          for (let j = 0; j < nearRainSegs.length; j += 4) {
            ctx.moveTo(nearRainSegs[j]!, nearRainSegs[j + 1]!);
            ctx.lineTo(nearRainSegs[j + 2]!, nearRainSegs[j + 3]!);
          }
          ctx.stroke();
        }

        for (let s = splashes.length - 1; s >= 0; s--) {
          const sp = splashes[s]!;
          sp.age += dt;
          if (sp.age >= sp.maxAge) {
            splashes.splice(s, 1);
            continue;
          }
          const p = sp.age / sp.maxAge;
          const rx = 2 + p * sp.maxR;
          const a = (1 - p) * 0.48;
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y, rx, rx * 0.3, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(224,242,254,${a.toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }

      if (condition === 'storm' || condition === 'tornado' || (condition === 'volcanic_ash' && power >= 3)) {
        if (now >= nextBoltAt) {
          const bolt = generateLightningBolt(W, H, power, undefined, lightningProfile.icFraction);
          bolts.push(bolt);
          flashAlpha = bolt.flashStrength;
          audioRef.current?.triggerThunder(bolt.flashStrength);
          nextBoltAt = now + boltIntervalMs * (0.55 + Math.random() * 0.9);
        }

        if (flashAlpha > 0.002) {
          const g = ctx.createLinearGradient(0, 0, 0, H * 0.65);
          g.addColorStop(0, `rgba(224,231,255,${flashAlpha.toFixed(3)})`);
          g.addColorStop(1, 'rgba(224,231,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H * 0.65);
          flashAlpha *= 0.83;
        }

        for (let b = bolts.length - 1; b >= 0; b--) {
          const bolt = bolts[b]!;
          bolt.age += dt;
          if (bolt.age >= bolt.maxAge) {
            bolts.splice(b, 1);
            continue;
          }
          const p = bolt.age / bolt.maxAge;
          const flicker = p < 0.22 ? 1 : p < 0.36 ? 0.25 : p < 0.5 ? 0.85 : Math.max(0, 1 - (p - 0.5) * 2);
          if (flicker <= 0.02) continue;

          if (bolt.kind === 'ic') {
            // Intracloud sheet illumination bloom inside upper cloud deck
            const cg = ctx.createRadialGradient(bolt.cloudX, bolt.cloudY, 8, bolt.cloudX, bolt.cloudY, bolt.cloudRadius);
            cg.addColorStop(0, `rgba(224,231,255,${(flicker * 0.38).toFixed(3)})`);
            cg.addColorStop(0.55, `rgba(165,180,252,${(flicker * 0.16).toFixed(3)})`);
            cg.addColorStop(1, 'rgba(165,180,252,0)');
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.arc(bolt.cloudX, bolt.cloudY, bolt.cloudRadius, 0, Math.PI * 2);
            ctx.fill();
          }

          // Stepped-leader progressive reveal on CG strikes
          const visibleCount =
            bolt.kind === 'cg' && p < 0.14
              ? Math.max(1, Math.ceil((p / 0.14) * bolt.segments.length))
              : bolt.segments.length;

          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = `rgba(165,180,252,${(flicker * (bolt.kind === 'ic' ? 0.28 : 0.42)).toFixed(3)})`;
          ctx.beginPath();
          for (let s = 0; s < visibleCount; s++) {
            const seg = bolt.segments[s]!;
            ctx.moveTo(seg[0], seg[1]);
            ctx.lineTo(seg[2], seg[3]);
          }
          ctx.lineWidth = bolt.kind === 'ic' ? 4 + power * 0.8 : 6 + power;
          ctx.stroke();

          ctx.strokeStyle = `rgba(255,255,255,${(flicker * (bolt.kind === 'ic' ? 0.65 : 0.95)).toFixed(3)})`;
          for (let s = 0; s < visibleCount; s++) {
            const seg = bolt.segments[s]!;
            ctx.beginPath();
            ctx.moveTo(seg[0], seg[1]);
            ctx.lineTo(seg[2], seg[3]);
            ctx.lineWidth = seg[4];
            ctx.stroke();
          }
        }
      }

      if (ribbons.length > 0) {
        ctx.lineCap = 'round';
        for (let i = 0; i < ribbons.length; i++) {
          const rb = ribbons[i]!;
          rb.x += rb.speed * dt;
          rb.phase += dt * 3.5;
          if (rb.x - rb.len > W + 40) {
            rb.x = -40;
            rb.y = 40 + Math.random() * (H - 80);
          }

          const g = ctx.createLinearGradient(rb.x - rb.len, rb.y, rb.x, rb.y);
          const colBase = isDark ? '224,242,254' : '21,128,61';
          g.addColorStop(0, `rgba(${colBase},0)`);
          g.addColorStop(0.55, `rgba(${colBase},${rb.alpha.toFixed(3)})`);
          g.addColorStop(1, `rgba(${colBase},0)`);
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.2 + power * 0.25;
          ctx.beginPath();
          const steps = 10;
          for (let s = 0; s <= steps; s++) {
            const lx = rb.x - rb.len + (rb.len * s) / steps;
            const ly = rb.y + Math.sin(lx * rb.freq + rb.phase) * rb.amp;
            if (s === 0) ctx.moveTo(lx, ly);
            else ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        }
      }

      if (envMotes.length > 0) {
        const funnelCenterX = W * (0.5 + Math.sin(timeSec * 0.22) * 0.16);
        for (let i = 0; i < envMotes.length; i++) {
          const m = envMotes[i]!;
          m.phase += dt * m.freq;
          m.rot += m.rotSpeed * dt;
          const curl = windField.sample(m.x, m.y, timeSec, baseWindMph, power);
          const force = physics.applyAirForce(m, dt, 1.35);
          const isBotanical = Boolean(m.leaf || m.petal);
          const moteG = isBotanical ? 68 : 18;
          const mag = isBotanical
            ? computeMagnusAcceleration(m.rotSpeed, m.vx - curl.vx * 0.48, m.vy - curl.vy * 0.36, 0.04)
            : { ax: 0, ay: 0 };
          const curlScaleX = isBotanical ? 0.48 : 0.16;
          const curlScaleY = isBotanical ? 0.36 : 0.12;
          const swayAmpX = isBotanical ? 10 : 3.2;
          const swayAmpY = isBotanical ? 10 : 2.4;
          const effIx = motionActive && Math.abs(motionVec.ix) > 0.08 ? motionVec.ix * (isBotanical ? 220 : 95) : 0;
          const effIy = motionActive && Math.abs(motionVec.iy) > 0.08 ? motionVec.iy * (isBotanical ? 220 : 95) : 0;

          if (condition === 'tornado') {
            const dx = m.x - funnelCenterX;
            const rk = computeRankineVortex(Math.abs(dx) * 0.5, 42, 42 + power * 18);
            const orbitSign = dx >= 0 ? -1 : 1;
            m.x += (orbitSign * rk.tangentialWindMs * 3.8 + Math.sin(m.phase * 2.4) * rk.radialInflowMs * 4.5) * dt;
            m.y += (-(18 + rk.tangentialWindMs * 0.65) + Math.cos(m.phase) * 14) * dt;
            if (m.y < -12) {
              m.y = H * (0.72 + Math.random() * 0.25);
              m.x = funnelCenterX + (Math.random() - 0.5) * Math.min(W * 0.45, 320);
            }
          } else {
            m.x += (m.vx + curl.vx * curlScaleX + Math.sin(m.phase) * swayAmpX + (motionActive ? gX * moteG : 0) + effIx + mag.ax) * dt + force.dvx * dt * (isBotanical ? 18 : 6);
            m.y += (m.vy + curl.vy * curlScaleY + Math.cos(m.phase * 0.8) * swayAmpY + (motionActive ? gY * moteG : 0) + effIy + mag.ay) * dt + force.dvy * dt * (isBotanical ? 14 : 5);
          }
          if ((m.leaf || m.petal) && gY > 0.15 && physics.trySettleLeaf(m.x, m.y, m.r, m.colorIdx, Boolean(m.petal))) {
            const sp = respawnOnUphillEdge(W, H, m.vx + gX * moteG, m.vy + gY * moteG, 14);
            m.x = sp.x;
            m.y = sp.y;
          }
          if (m.x > W + 16 || m.x < -16 || m.y < -16 || m.y > H + 16) {
            const sp = respawnOnUphillEdge(W, H, m.vx + (motionActive ? gX * moteG : 0), m.vy + (motionActive ? gY * moteG : 0), 12);
            m.x = sp.x;
            m.y = sp.y;
          }

          if (m.leaf || m.petal) {
            m.pitch = (m.pitch ?? 0.25) + (m.pitchSpeed ?? 3.6) * dt;
            drawBotanicalLeaf(ctx, m.x, m.y, {
              species: m.species ?? pickLeafSpecies(m.colorIdx + i, Boolean(m.petal)),
              paletteIdx: m.colorIdx,
              size: Math.max(4.4, m.r * 1.45),
              rot: m.rot,
              pitch: m.pitch,
              roll: Math.sin(m.phase * 1.3) * 0.4,
              alpha: 0.92,
              isDark: isDarkTheme,
              shadow: false,
            });
          } else if (condition === 'wildfire') {
            const tempK = 650 + (0.5 + 0.5 * Math.sin(m.phase)) * 520;
            const [er, eg, eb] = computeBlackbodyEmberRgb(tempK);
            const ea = (0.45 + 0.5 * (0.5 + 0.5 * Math.sin(m.phase * 1.7))) * (0.6 + power * 0.1);
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r * 1.9, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${er},${eg},${eb},${(ea * 0.28).toFixed(3)})`;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${er},${eg},${eb},${Math.min(0.96, ea).toFixed(3)})`;
            ctx.fill();
          } else if (condition === 'sandstorm') {
            const sa = (0.24 + 0.28 * (0.5 + 0.5 * Math.sin(m.phase))) * (0.6 + power * 0.12);
            ctx.strokeStyle = `rgba(217,155,72,${sa.toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, m.r * 0.72);
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.x - (10 + power * 5), m.y + 1.5);
            ctx.stroke();
          } else {
            const col =
              aerosolRegime === 'wildfire_smoke'
                ? m.colorIdx === 0
                  ? '226,232,240'
                  : m.colorIdx === 1
                    ? '251,146,60'
                    : '148,163,184'
                : aerosolRegime === 'blowing_dust'
                  ? '214,168,104'
                  : aerosolRegime === 'pollen'
                    ? '250,204,21'
                    : hasBlowingSnow
                      ? '241,245,249'
                      : condition === 'heat'
                        ? '253,224,71'
                        : condition === 'haze'
                          ? '217,119,6'
                          : '226,232,240';
            const a = (0.20 + 0.12 * (0.5 + 0.5 * Math.sin(m.phase))) * (0.55 + power * 0.12);
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
            ctx.fill();
          }
        }
      }

      if (vaporWisps.length > 0) {
        const clippedWisps = applyUiExclusionClip();
        for (let i = 0; i < vaporWisps.length; i++) {
          const vw = vaporWisps[i]!;
          vw.phase += dt * 0.75;
          vw.x += (vw.vx + centerWind.vx * 0.18) * dt;
          vw.y += (vw.vy + Math.sin(vw.phase) * 4) * dt;
          if (vw.x > W + vw.rx) vw.x = -vw.rx;
          else if (vw.x < -vw.rx) vw.x = W + vw.rx;
          if (vw.y < -vw.ry) vw.y = H + vw.ry;
          else if (vw.y > H + vw.ry) vw.y = -vw.ry;

          const a = vw.alpha * (0.7 + 0.3 * Math.sin(vw.phase));
          const gradW = ctx.createRadialGradient(vw.x, vw.y, vw.ry * 0.15, vw.x, vw.y, vw.rx);
          gradW.addColorStop(0, `rgba(186, 230, 253, ${a.toFixed(3)})`);
          gradW.addColorStop(0.55, `rgba(224, 242, 254, ${(a * 0.45).toFixed(3)})`);
          gradW.addColorStop(1, 'rgba(186, 230, 253, 0)');
          ctx.fillStyle = gradW;
          ctx.beginPath();
          ctx.ellipse(vw.x, vw.y, vw.rx, vw.ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (clippedWisps) ctx.restore();
      }

      if (edgeDewBeads.length > 0 && physics.colliders.length > 0) {
        for (let i = 0; i < edgeDewBeads.length; i++) {
          const bd = edgeDewBeads[i]!;
          const col = physics.colliders[bd.colliderIdx % physics.colliders.length];
          if (!col || col.fixed) continue;
          bd.phase += dt * 1.4;
          const bondRelease = motionActive && shouldPendantDropDetach(bd.r * 1.5, Math.hypot(gX + motionVec.ix, gY + motionVec.iy) * 9.80665);
          const motionRelease = motionActive && (motionVec.shakeG > 0.6 || bondRelease) && bd.r > bd.maxR * 0.55;
          if ((bd.creepSpeed > 0 && bd.r > bd.maxR * 0.85) || motionRelease) {
            const slideSpeed = Math.max(14, bd.creepSpeed) * Math.max(0.28, motionVec.inPlaneMag);
            bd.dripY += gY * slideSpeed * dt;
            if (motionActive && Math.abs(gX) > 0.06) {
              bd.xFrac = Math.max(0.06, Math.min(0.94, bd.xFrac + (gX * Math.max(0.18, slideSpeed / Math.max(32, col.width)) * dt)));
            }
            if (Math.abs(bd.dripY) > Math.min(36, col.height * 0.45) || (gY < -0.2 && bd.dripY < -2)) {
              bd.dripY = 0;
              bd.r = bd.maxR * 0.45;
            }
          } else {
            bd.r = Math.min(bd.maxR, bd.r + dt * 0.12 * humidity.condensationIndex);
          }

          const bx = col.left + bd.xFrac * col.width;
          const by = col.top + bd.topOffset + bd.dripY;
          if (by < -10 || by > H + 10) continue;

          if (bd.dripY > 2) {
            ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.18)' : 'rgba(14, 116, 144, 0.16)';
            ctx.lineWidth = Math.max(0.7, bd.r * 0.35);
            ctx.beginPath();
            ctx.moveTo(bx, col.top + bd.topOffset);
            ctx.lineTo(bx, by);
            ctx.stroke();
          }

          const beadAlpha = 0.28 + humidity.condensationIndex * 0.42;
          ctx.fillStyle = isDark
            ? `rgba(186, 230, 253, ${(beadAlpha * 0.65).toFixed(3)})`
            : `rgba(56, 189, 248, ${(beadAlpha * 0.5).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(bx, by, bd.r, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, beadAlpha * 1.25).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(bx - bd.r * 0.32, by - bd.r * 0.32, Math.max(0.55, bd.r * 0.34), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const drawAmbientEvents =
        ephemeralMotifs.length > 0 || (activeEventPalette.length > 0 && eventMotes.length > 0);
      const clippedEvents = drawAmbientEvents ? applyUiExclusionClip() : false;

      if (ephemeralMotifs.length > 0) {
        for (let i = 0; i < ephemeralMotifs.length; i++) {
          const m = ephemeralMotifs[i]!;
          m.age += dt;
          if (m.age >= m.life) {
            const ev = activeEvents.find((e) => e.id === m.eventId) ?? activeEvents[0];
            if (ev) {
              ephemeralMotifs[i] = buildEphemeralMotif(
                ev,
                W,
                H,
                i + Math.floor(Math.random() * 5),
                false,
                nextVariantForEvent(ev.id),
              );
              continue;
            }
          }
          const curl = windField.sample(m.x, m.y, timeSec, baseWindMph, power);
          m.x += (m.vx + curl.vx * 0.14) * dt;
          m.y += (m.vy + curl.vy * 0.1) * dt;
          m.rot += m.rotSpeed * dt;
          drawEphemeralMotif(ctx, m, timeSec, isDark, perf.motifSpritePx, perf.tier !== 'potato');
        }
      }

      if (activeEventPalette.length > 0 && eventMotes.length > 0) {
        for (let i = 0; i < eventMotes.length; i++) {
          const s = eventMotes[i]!;
          s.phase += dt * s.freq;
          const force = physics.applyAirForce(s, dt, 0.9);
          s.y += s.vy * dt + force.dvy * dt * 10;
          s.x += (s.vx + Math.sin(s.phase) * 7) * dt + force.dvx * dt * 12;
          if (s.y < -12) {
            s.y = H + 10;
            s.x = Math.random() * W;
          }
          if (s.x > W + 12) s.x = -8;
          else if (s.x < -12) s.x = W + 8;

          const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.phase * 1.4));
          const a = pulse * (isDark ? 0.54 : 0.42);
          const col = activeEventPalette[s.colorIdx % activeEventPalette.length] ?? activeEventPalette[0]!;

          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${col},${(a * 0.26).toFixed(3)})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
          ctx.fill();
        }

        if (hasFireworksEvent && now >= nextBurstAt) {
          bursts.push({
            x: W * (0.18 + Math.random() * 0.64),
            y: H * (0.12 + Math.random() * 0.24),
            age: 0,
            maxAge: 1.5,
            color: activeEventPalette[Math.floor(Math.random() * activeEventPalette.length)] ?? activeEventPalette[0]!,
          });
          nextBurstAt = now + 4200 + Math.random() * 4500;
        }
        for (let b = bursts.length - 1; b >= 0; b--) {
          const burst = bursts[b]!;
          burst.age += dt;
          if (burst.age >= burst.maxAge) {
            bursts.splice(b, 1);
            continue;
          }
          const t = burst.age / burst.maxAge;
          const radius = 8 + t * 52;
          const alpha = (1 - t) * 0.45;
          for (let ray = 0; ray < 12; ray++) {
            const ang = (ray / 12) * Math.PI * 2;
            const px = burst.x + Math.cos(ang) * radius;
            const py = burst.y + Math.sin(ang) * radius + t * t * 14;
            ctx.beginPath();
            ctx.arc(px, py, 1.4 * (1 - t * 0.5), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${burst.color},${alpha.toFixed(3)})`;
            ctx.fill();
          }
        }
      }
      if (clippedEvents) ctx.restore();

      let didScroll = false;
      if (scrollDirty) {
        scrollDirty = false;
        const nextY = window.scrollY;
        const dy = nextY - lastScrollY;
        lastScrollY = nextY;
        if (dy !== 0) {
          physics.shiftBoundsByScroll(dy);
          didScroll = true;
        }
        syncSurfaceBand(false);
      }

      surfaceRedrawAccumMs += rawDeltaMs;
      if (didScroll || surfaceRedrawAccumMs >= 33) {
        surfaceRedrawAccumMs = 0;
        const sLeft = sDocLeft - window.scrollX;
        const sTop = sDocTop - lastScrollY;
        sCtx.clearRect(0, 0, SW || W, bandHeight);
        physics.render(sCtx, isDark, sLeft, sTop, 'document');
      }
      physics.render(ctx, isDark, aLeft, aTop, 'fixed');

      const workMs = performance.now() - workStart;
      workMsEma = workMsEma * 0.88 + workMs * 0.12;
      perfGovernorRef.current.recordFrame(rawDeltaMs, workMs);

      if (telemetryCbRef.current && now - lastTelemetryAt >= 240) {
        lastTelemetryAt = now;
        const optLabels: string[] = [];
        if (opticsRef.current.rainbowStrength >= 0.08) optLabels.push('Rainbow');
        if (opticsRef.current.iceHaloStrength >= 0.08) optLabels.push('22° Halo');
        if (opticsRef.current.auroraStrength >= 0.08) optLabels.push('Aurora');
        if (opticsRef.current.meteorShower) optLabels.push(opticsRef.current.meteorShower.name);
        telemetryCbRef.current({
          fps: Math.round(fpsEma),
          windMph: Math.round(Math.hypot(centerWind.vx, centerWind.vy) * 0.42),
          windAngleDeg: Math.round((centerWind.angleRad * 180) / Math.PI),
          gustFactor: Number(centerWind.gustFactor.toFixed(2)),
          colliderCount: physics.colliders.length,
          particleCount:
            flakes.length +
            drops.length +
            envMotes.length +
            ribbons.length +
            physics.iceShards.length +
            physics.sloughChunks.length,
          spectralSeed,
          intensity: effInt,
          rarity,
          dominantHabit: habitProfile.dominantHabitLabel,
          snowDensityKgM3: Math.round(snowRho),
          frostPointF: psychro.frostPointF,
          sloughEvents: physics.totalSloughEvents,
          medianDropMm,
          humidityPct: humidity.rhPct,
          dewPointF: humidity.dewPointF,
          dewDepressionF: humidity.dewDepressionF,
          kohlerGrowthFactor: humidity.kohlerGrowthFactor,
          condensationIndex: humidity.condensationIndex,
          humidityRegimeLabel: humidity.regimeLabel,
          wetBulbF: wetBulbRef.current,
          surfaceTempF: surfaceTempRef.current,
          pressureHpa: airRef.current.pressureHpa,
          airDensityKgM3: airRef.current.densityKgM3,
          visibilityKm: visibilityRef.current,
          solarElevationDeg: solarRef.current.elevationDeg,
          lunarIllumination: lunarRef.current.illumination,
          aerosolRegime,
          secondaryHazards: secondaryHazardsRef.current,
          activeOptics: optLabels,
          heatIndexF: thermalRef.current.heatIndexF,
          windChillF: thermalRef.current.windChillF,
          perfTier: govSnap.tier,
          perfLabel: govSnap.profile.shortLabel,
          displayHz: govSnap.displayHz,
          frameWorkMs: Number(workMsEma.toFixed(2)),
          dynamicScale: Number(govSnap.dynamicScale.toFixed(2)),
        });
      }

      rafId = requestAnimationFrame(step);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastT = 0;
        lastRafAt = 0;
        rafId = requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(step);

    return () => {
      fontCancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      resizeFnRef.current = null;
      unsubFrostAssets();
      if (ro) ro.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('transitionstart', onTransitionStart);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('scroll', markExclusionsDirty);
      window.removeEventListener('resize', markExclusionsDirty);
    };
  }, [enabled, condition, power, intensity, rarity, frostPower, spectralSeed, isDay, season, frost.windMph, windDirectionDeg, aerosolRegime, humidityPct, humidity.condensationIndex, humidity.vaporDensity, humidity.dewPointF, humidity.dewDepressionF, humidity.kohlerGrowthFactor, humidity.regimeLabel, humidity.rhPct, wxOverride, weather.available, weather.tempF, weather.humidity, weather.windMph, weather.cloudCover, weather.shortwaveWm2, weather.capeJKg, activeEvents, holidayDisplay, isDarkTheme, colliderOptions, performanceSetting]);

  const showEphemeralAura = Boolean(
    enabled && activeEvents.length > 0 && (holidayDisplay === 'ephemeral' || holidayDisplay === 'both'),
  );
  const showBadge =
    showStudioBadge &&
    !badgeDismissed &&
    Boolean(demoMode || (enabled && (holidayDisplay === 'pill' || holidayDisplay === 'both')));
  const activeBasinMode = basinHud?.mode ?? 'dry';
  const availableClearingMethods = getClearingMethodsForMode(activeBasinMode);
  const badgeGlow = activeEvents[0]?.glow;
  const displayLocation = locationLabel ?? locationName;
  const auraPrimary = activeEvents[0]?.glow ?? 'rgba(56, 189, 248, 0.25)';
  const auraSecondary = activeEvents[1]?.glow ?? activeEvents[0]?.accentSoft ?? 'rgba(251, 191, 36, 0.2)';

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.update({
      enabled,
      condition,
      intensity,
      windMph: frost.windMph,
    });
  }, [enabled, condition, intensity, frost.windMph, soundEnabled]);

  useEffect(() => {
    return () => {
      audioRef.current?.destroy();
      audioRef.current = null;
    };
  }, []);

  return (
    <>
      {showEphemeralAura && (
        <div
          aria-hidden="true"
          className="wfx-holiday-aura"
          style={{
            background: `radial-gradient(55% 28% at 10% 0%, ${auraPrimary} 0%, transparent 72%), radial-gradient(55% 28% at 90% 0%, ${auraSecondary} 0%, transparent 72%), radial-gradient(35% 40% at 0% 55%, ${auraPrimary} 0%, transparent 70%), radial-gradient(35% 40% at 100% 55%, ${auraSecondary} 0%, transparent 70%)`,
          }}
        />
      )}
      <canvas ref={surfaceCanvasRef} aria-hidden="true" className="wfx-surface-canvas" />
      <canvas ref={canvasRef} aria-hidden="true" className="wfx-air-canvas" />

      {showWeatherPill && (
        <div className="wfx-floating-pill-wrap">
          <WeatherPill {...(typeof showWeatherPill === 'object' ? showWeatherPill : {})} />
        </div>
      )}

      {showBadge && (
        <div className="wfx-badge-wrap">
          {menuOpen && (
            <div
              role="dialog"
              aria-label="Atmosphere, weather power level, and special event controls"
              className="wfx-studio wfx-pill"
            >
              <div className="wfx-studio-head">
                <span className="wfx-studio-title">Atmosphere Studio</span>
                <button
                  type="button"
                  onClick={() => resetOverrides()}
                  className="wfx-studio-reset"
                >
                  Reset Auto
                </button>
              </div>
              <p className="wfx-studio-meta">
                {displayLocation}:{' '}
                {weather.available && weather.tempF !== undefined ? `${weather.tempF}°F` : 'Live'} · P{power}{' '}
                {tierLabel} · {humidity.rhPct}% RH ({humidity.regimeLabel})
              </p>
              <p className="wfx-studio-meta" style={{ fontSize: 10, opacity: 0.72, marginTop: 2 }}>
                Td {humidity.dewPointF}°F · Tw {wetBulbF}°F · Sfc {surfaceTempF}°F ({radiativeCoolingF > 0 ? `-${radiativeCoolingF}°F rad` : 'day'}) · {air.pressureHpa} hPa
              </p>

              <p className="wfx-studio-section">
                Humidity ({humidityPct}% RH{humidityOverride === 'auto' ? ' · Auto' : ''})
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={humidityPct}
                  onChange={(e) => setHumidityOverride(Number(e.target.value))}
                  style={{ flex: 1, accentColor: '#38bdf8' }}
                />
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => setHumidityOverride('auto')}
                  className={`wfx-studio-chip ${humidityOverride === 'auto' ? 'wfx-studio-chip--active' : ''}`}
                >
                  Auto
                </button>
              </div>
              <div className="wfx-studio-grid">
                {[
                  { rh: 35, label: 'Dry 35%' },
                  { rh: 78, label: 'Humid 78%' },
                  { rh: 95, label: 'Fog-Bank 95%' },
                ].map((preset) => (
                  <button
                    key={preset.rh}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setHumidityOverride(preset.rh)}
                    className={`wfx-studio-chip ${humidityOverride === preset.rh ? 'wfx-studio-chip--active' : ''}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <p className="wfx-studio-section">Power Level</p>
              <div className="wfx-studio-grid">
                {POWER_LEVELS.map((lv) => {
                  const active = powerOverride === lv;
                  return (
                    <button
                      key={String(lv)}
                      type="button"
                      data-wfx-ignore
                      onClick={() => setPowerOverride(lv)}
                      className={`wfx-studio-chip wfx-studio-chip--power ${active ? 'wfx-studio-chip--active' : ''}`}
                    >
                      {lv === 'auto' ? 'Auto' : `P${lv}`}
                    </button>
                  );
                })}
              </div>

              <p className="wfx-studio-section">Intensity Range ({Math.round(intensity * 100)}% · {rarity})</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(intensity * 100)}
                  onChange={(e) => setIntensityOverride(Number(e.target.value) / 100)}
                  style={{ flex: 1, accentColor: '#38bdf8' }}
                />
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => setIntensityOverride('auto')}
                  className={`wfx-studio-chip ${intensityOverride === 'auto' ? 'wfx-studio-chip--active' : ''}`}
                >
                  Auto
                </button>
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => triggerSlough()}
                  className="wfx-studio-chip"
                  title="Spike thaw LWC to trigger wet snow sloughing"
                >
                  Slough
                </button>
              </div>

              <p className="wfx-studio-section">
                Basin Height &amp; Clearing{deviceMotionActive ? ' · Motion Active' : ''}
              </p>
              <div className="wfx-studio-grid">
                {BASIN_FILL_LEVELS.map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setBasinLevel(lv.id)}
                    className={`wfx-studio-chip wfx-studio-chip--power ${basinLevel === lv.id ? 'wfx-studio-chip--active' : ''}`}
                    title={`Hold up to ${lv.maxDepthPx}px before plow/drain`}
                  >
                    {lv.shortLabel}
                  </button>
                ))}
                {deviceMotionPermission === 'prompt' && (
                  <button
                    type="button"
                    data-wfx-ignore
                    onClick={() => void requestDeviceMotionPermission()}
                    className="wfx-studio-chip"
                  >
                    Enable Motion
                  </button>
                )}
              </div>

              {(demoMode || simulatedTiltDeg !== null) && (
                <div className="wfx-studio-grid" style={{ alignItems: 'center', marginTop: 6 }}>
                  <span className="wfx-studio-meta" style={{ margin: 0 }}>
                    Tilt Test: {simulatedTiltDeg === null ? 'Live Sensor' : `${simulatedTiltDeg}°`}
                  </span>
                  <input
                    type="range"
                    data-wfx-ignore
                    aria-label="Simulated device tilt angle"
                    min={-180}
                    max={180}
                    step={5}
                    value={simulatedTiltDeg ?? 0}
                    onChange={(e) => setSimulatedTiltDeg(Number(e.target.value))}
                    style={{ flex: 1, minWidth: 80 }}
                  />
                  {simulatedTiltDeg !== null && (
                    <button
                      type="button"
                      data-wfx-ignore
                      onClick={() => setSimulatedTiltDeg(null)}
                      className="wfx-studio-chip"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}

              {(basinHud || demoMode) && (
                <>
                  <div className="wfx-studio-basin-row">
                    <span className="wfx-studio-meta" style={{ margin: 0, flex: 1 }}>
                      {basinHud?.clearing && basinHud.stageLabel
                        ? basinHud.stageLabel
                        : (basinHud?.depthLabel ?? 'Basin Ready')}
                    </span>
                    <button
                      type="button"
                      data-wfx-ignore
                      data-wfx-basin-clear
                      disabled={Boolean(basinHud?.clearing)}
                      onClick={() =>
                        dispatchBasinClear(
                          basinClearingMethod === 'auto' ? undefined : basinClearingMethod,
                        )
                      }
                      className="wfx-studio-cta"
                    >
                      {basinHud?.clearing ? 'Clearing...' : (basinHud?.buttonLabel ?? 'Dispatch Clear')}
                    </button>
                  </div>

                  {demoMode && (
                    <div className="wfx-studio-grid">
                      {(
                        [
                          { id: 'snow' as const, label: 'Pile Snow' },
                          { id: 'water' as const, label: 'Pool Rain' },
                          { id: 'ice' as const, label: 'Freeze Ice' },
                          { id: 'leaves' as const, label: 'Drift Leaves' },
                          { id: 'mist' as const, label: 'Bank Mist' },
                        ] as const
                      ).map((fill) => (
                        <button
                          key={fill.id}
                          type="button"
                          data-wfx-ignore
                          onClick={() => dispatchBasinFill(fill.id)}
                          className={`wfx-studio-chip ${
                            basinHud?.mode === fill.id && basinHud.hasContent
                              ? 'wfx-studio-chip--active'
                              : ''
                          }`}
                        >
                          {fill.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <p className="wfx-studio-section">
                    Clearing Method ({availableClearingMethods.length} Options · {activeBasinMode === 'dry' ? 'snow' : activeBasinMode})
                  </p>
                  <select
                    aria-label="Clearing method"
                    data-wfx-ignore
                    value={
                      basinClearingMethod !== 'auto' &&
                      availableClearingMethods.some((m) => m.id === basinClearingMethod)
                        ? basinClearingMethod
                        : 'auto'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setBasinClearingMethod(val === 'auto' ? 'auto' : (val as ClearingMethodId));
                    }}
                    className="wfx-studio-select"
                  >
                    <option value="auto">Auto (Rotate All 10 Methods)</option>
                    {availableClearingMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} [{m.category}]
                      </option>
                    ))}
                  </select>
                </>
              )}

              <p className="wfx-studio-section">Weather Condition</p>
              <div className="wfx-studio-grid">
                {[
                  { id: 'auto' as const, label: 'Auto' },
                  ...WEATHER_CATALOG.map((c) => ({ id: c.id, label: c.shortLabel })),
                  { id: 'off' as const, label: 'Off' },
                ].map((w) => {
                  const active = (enabled ? wxOverride : 'off') === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      data-wfx-ignore
                      onClick={() => setWxOverride(w.id)}
                      className={`wfx-studio-chip ${active ? 'wfx-studio-chip--active' : ''}`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>

              <p className="wfx-studio-section">Aerosol &amp; Sky Optics</p>
              <div className="wfx-studio-grid">
                {(
                  [
                    { id: 'auto' as const, label: 'Auto' },
                    { id: 'wildfire_smoke' as const, label: 'Smoke' },
                    { id: 'blowing_dust' as const, label: 'Dust' },
                    { id: 'pollen' as const, label: 'Pollen' },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setAerosolOverride(a.id)}
                    className={`wfx-studio-chip ${aerosolOverride === a.id ? 'wfx-studio-chip--active' : ''}`}
                  >
                    {a.label}
                  </button>
                ))}
                {(
                  [
                    { id: 'rainbow' as OpticsOverride, label: 'Rainbow' },
                    { id: 'halo' as OpticsOverride, label: 'Halo' },
                    { id: 'aurora' as OpticsOverride, label: 'Aurora' },
                  ] as const
                ).map((op) => (
                  <button
                    key={op.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setOpticsOverride(opticsOverride === op.id ? 'auto' : op.id)}
                    className={`wfx-studio-chip ${opticsOverride === op.id ? 'wfx-studio-chip--active' : ''}`}
                  >
                    {op.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => {
                    if (!audioRef.current) audioRef.current = new WeatherAudioEngine();
                    const nextMuted = soundEnabled;
                    void audioRef.current.setMuted(nextMuted).then((actuallyMuted) => {
                      setSoundEnabled(!actuallyMuted);
                      if (!actuallyMuted) {
                        audioRef.current?.update({ enabled, condition, intensity, windMph: frost.windMph });
                      }
                    });
                  }}
                  className={`wfx-studio-chip ${soundEnabled ? 'wfx-studio-chip--active' : ''}`}
                >
                  {soundEnabled ? 'Audio: On' : 'Audio: Muted'}
                </button>
              </div>

              <p className="wfx-studio-section">
                Performance Tier ({performanceProfile.shortLabel} · {hardwareCaps.displayHz}Hz · {hardwareCaps.cores}c)
              </p>
              <div className="wfx-studio-grid">
                {(['auto', ...TIER_ORDER] as PerformanceTierSetting[]).map((t) => {
                  const lbl =
                    t === 'auto'
                      ? `Auto (${performanceTier})`
                      : t === 'potato'
                        ? 'Pi / Min'
                        : t.charAt(0).toUpperCase() + t.slice(1);
                  return (
                    <button
                      key={t}
                      type="button"
                      data-wfx-ignore
                      onClick={() => setPerformanceSetting(t)}
                      className={`wfx-studio-chip ${performanceSetting === t ? 'wfx-studio-chip--active' : ''}`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              <p className="wfx-studio-section">
                Active &amp; Upcoming Holidays ({activeEvents.length} Active · {upcomingEvents.length} Soon)
              </p>
              {activeEvents.length > 0 && (
                <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.72, textTransform: 'uppercase' }}>
                    Active Now ({activeEvents.length})
                  </div>
                  {activeEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="wfx-studio-meta"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        margin: 0,
                        padding: '3px 6px',
                        borderRadius: 6,
                        background: 'rgba(255,255,255,0.06)',
                      }}
                    >
                      <EventEmblemSvg event={ev} />
                      <span style={{ fontWeight: 700, color: ev.accent }}>{ev.label}</span>
                      <span style={{ fontSize: 10, opacity: 0.7, marginLeft: 'auto' }}>{ev.dateRule}</span>
                    </div>
                  ))}
                </div>
              )}
              {upcomingEvents.length > 0 && (
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.72, textTransform: 'uppercase' }}>
                    Upcoming / Related · {holidayContext.seasonLabel || 'Next 28 Days'}
                  </div>
                  {upcomingEvents.slice(0, 5).map((u) => (
                    <div
                      key={u.event.id}
                      className="wfx-studio-meta"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        margin: 0,
                        fontSize: 11,
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{u.event.label}</span>
                      {u.isRelatedToActive && (
                        <span
                          style={{
                            fontSize: 9,
                            padding: '1px 5px',
                            borderRadius: 999,
                            background: 'rgba(56,189,248,0.18)',
                            color: '#7dd3fc',
                          }}
                        >
                          Related
                        </span>
                      )}
                      <span style={{ opacity: 0.7, marginLeft: 'auto' }}>
                        {u.daysUntil === 1 ? '1d' : `${u.daysUntil}d`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="wfx-studio-section">Special Events (Stackable · 60 Holidays)</p>
              <div className="wfx-studio-grid" style={{ marginBottom: 4 }}>
                {HOLIDAY_FILTER_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setHolidayFilter(tab.id)}
                    className={`wfx-studio-chip ${holidayFilter === tab.id ? 'wfx-studio-chip--active' : ''}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="wfx-studio-grid" style={{ maxHeight: 112, overflowY: 'auto', paddingRight: 2 }}>
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => setEventOverrides('auto')}
                  className={`wfx-studio-chip ${eventOverrides === 'auto' ? 'wfx-studio-chip--event' : ''}`}
                >
                  Auto
                </button>
                {EVENT_CATALOG.filter((ev) => holidayFilter === 'all' || ev.category === holidayFilter).map((ev) => {
                  const active =
                    eventOverrides !== 'none' &&
                    (Array.isArray(eventOverrides)
                      ? eventOverrides.includes(ev.id)
                      : activeEvents.some((a) => a.id === ev.id));
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      data-wfx-ignore
                      onClick={() => toggleEventOverride(ev.id)}
                      className={`wfx-studio-chip ${active ? 'wfx-studio-chip--event' : ''}`}
                    >
                      {ev.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => setEventOverrides('none')}
                  className={`wfx-studio-chip ${eventOverrides === 'none' ? 'wfx-studio-chip--event' : ''}`}
                >
                  None
                </button>
              </div>
              {activeEvents[0] && (
                <p className="wfx-studio-meta" style={{ fontSize: 10, opacity: 0.78, marginTop: 6 }}>
                  {activeEvents[0].label} ({activeEvents[0].dateRule}): {activeEvents[0].history}
                </p>
              )}

              <p className="wfx-studio-section">Holiday Display</p>
              <div className="wfx-studio-grid">
                {HOLIDAY_DISPLAY_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setHolidayDisplay(m)}
                    className={`wfx-studio-chip ${holidayDisplay === m ? 'wfx-studio-chip--active' : ''}`}
                  >
                    {HOLIDAY_MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            className="wfx-badge wfx-pill"
            style={{
              boxShadow: badgeGlow
                ? `0 8px 28px rgba(0,0,0,0.45), 0 0 18px ${badgeGlow}`
                : '0 8px 28px rgba(0,0,0,0.45)',
            }}
          >
            <button
              type="button"
              data-wfx-ignore
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              className="wfx-badge-btn"
              title="Open Atmosphere Studio"
            >
              {activeEvents.length > 0 ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {activeEvents.map((ev) => (
                    <EventEmblemSvg key={ev.id} event={ev} />
                  ))}
                </span>
              ) : (
                <WeatherGlyphSvg condition={condition} />
              )}
              <span>{activeEvents.length > 0 ? activeEvents.map((e) => e.shortLabel).join(' + ') : tierLabel}</span>
              <span className="wfx-badge-tier">
                P{power} ·{' '}
                {activeEvents.length > 0
                  ? `${tierLabel}${relatedEvents.length > 0 ? ` (+${relatedEvents.length} soon)` : ''}`
                  : condition.replace('_', ' ')}
              </span>
            </button>
            <button
              type="button"
              data-wfx-ignore
              onClick={() => {
                setMenuOpen(false);
                dismissBadge();
              }}
              aria-label="Hide atmosphere badge for this session"
              className="wfx-badge-close"
            >
              ×
            </button>
          </div>
        </div>
      )}
      <AttributionFooter commercialLicenseKey={commercialLicenseKey} />
    </>
  );
}
