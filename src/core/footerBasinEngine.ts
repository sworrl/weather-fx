import {
  computeCoulombSlipAccelMs2,
  computeEvaporationRate,
  computeMaterialFriction,
  fahrenheitToCelsius,
  freshSnowDensityKgM3,
  stepSnowCompaction,
  stepStefanIceThicknessMm,
} from './atmosphericPhysics';
import {
  getClearingMethodById,
  getClearingMethodsForMode,
  type ClearableBasinMode,
  type ClearingMethodCategory,
  type ClearingMethodId,
  type ClearingMethodSpec,
} from './clearingCatalog';
import { renderClearingEffect } from './clearingVehicles';
import { resolveMotionPhysics, type MotionPhysicsState } from './deviceMotion';
import type { PowerLevel } from './frostGenerator';
import { drawBotanicalLeaf, pickLeafSpecies, renderLeafMound, type LeafSpecies } from './leafRenderer';
import type { Season } from './seasonalTheme';
import { generateTurbulenceSeries1D } from './spectralNoise';
import type { BasinDepositEvent } from './surfacePhysics';
import type { WeatherCondition } from './weatherCatalog';

/**
 * Physically simulated footer precipitation basin with 50 selectable clearing
 * methods (10 per clearable mode) including photorealistic municipal vehicles,
 * industrial machinery, fixed infrastructure, thermal, and natural events.
 *
 * All simulation arrays allocate zero React state during animation frames;
 * HUD telemetry notifies subscribers only when quantized labels change.
 */

export type BasinMode = 'snow' | 'water' | 'ice' | 'leaves' | 'mist' | 'dry';
export type DemoFillKind = 'snow' | 'water' | 'ice' | 'leaves' | 'mist';
export type BasinFillLevel = 'low' | 'mid' | 'high';

export interface BasinControlCutout {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
}

export interface BasinFillPreset {
  readonly id: BasinFillLevel;
  readonly label: string;
  readonly shortLabel: string;
  readonly maxDepthPx: number;
  readonly canvasHeightPx: number;
}

export const BASIN_FILL_LEVELS: readonly BasinFillPreset[] = [
  { id: 'low', label: 'Curb (Low)', shortLabel: 'Low', maxDepthPx: 150, canvasHeightPx: 220 },
  { id: 'mid', label: 'Banner (Mid)', shortLabel: 'Mid', maxDepthPx: 360, canvasHeightPx: 430 },
  { id: 'high', label: 'Map (High)', shortLabel: 'High', maxDepthPx: 600, canvasHeightPx: 680 },
] as const;

export function isValidBasinFillLevel(v: unknown): v is BasinFillLevel {
  return v === 'low' || v === 'mid' || v === 'high';
}

export function getBasinFillPreset(level: BasinFillLevel): BasinFillPreset {
  return BASIN_FILL_LEVELS.find((p) => p.id === level) ?? BASIN_FILL_LEVELS[0]!;
}

export interface BasinBrandConfig {
  /** Lettering painted along the plow truck side panel. Default: 'LAB RIG #01'. */
  fleetLabel?: string;
  /** Primary rig cab & sweeper hull fill color. Default: '#1e293b'. */
  primaryColor?: string;
  /** Accent stripe & moldboard fill color. Default: '#38bdf8'. */
  accentColor?: string;
  /** Dry baseline HUD status label. Default: 'Basin Dry'. */
  dryLabel?: string;
  /** Custom button labels per basin mode. */
  clearButtonLabels?: Partial<Record<BasinMode, string>>;
}

export interface BasinHudState {
  mode: BasinMode;
  fillPct: number;
  fillLevel: BasinFillLevel;
  targetDepthPx: number;
  depthLabel: string;
  buttonLabel: string;
  clearing: boolean;
  stageLabel: string;
  hasContent: boolean;
  activeMethodId: ClearingMethodId;
  activeMethodName: string;
  activeMethodModel: string;
  activeMethodCategory: ClearingMethodCategory;
}

export interface BasinAutoClearConfig {
  enabled: boolean;
  fullThresholdPct?: number;
  scrollBottomThresholdPct?: number;
  cooldownSec?: number;
  fullDwellSec?: number;
}

interface RoosterParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
  kind: 'snow' | 'salt' | 'spray' | 'shard' | 'steam' | 'spark' | 'bubble';
  rot: number;
  rotSpeed: number;
  iceBlue: boolean;
}

interface StormSplash {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxR: number;
}

interface BasinLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  rot: number;
  rotSpeed: number;
  pitch: number;
  pitchSpeed: number;
  species: LeafSpecies;
  colorIdx: number;
  isPetal: boolean;
  settled: boolean;
}

interface IceCrack {
  x: number;
  y: number;
  branches: [number, number, number, number][];
  alpha: number;
}

interface IceStone {
  x: number;
  y: number;
  r: number;
  rot: number;
  vx?: number;
}

const BIN_W = 6;

const DEFAULT_BRAND: Required<Omit<BasinBrandConfig, 'clearButtonLabels'>> = {
  fleetLabel: 'LAB RIG #01',
  primaryColor: '#1e293b',
  accentColor: '#38bdf8',
  dryLabel: 'Basin Dry',
};

export function mapConditionToBasinMode(condition: WeatherCondition): BasinMode {
  switch (condition) {
    case 'snow':
    case 'blizzard':
    case 'sleet':
    case 'volcanic_ash':
      return 'snow';
    case 'rain':
    case 'storm':
    case 'hurricane':
      return 'water';
    case 'freezing_rain':
    case 'hail':
      return 'ice';
    case 'wind':
    case 'tornado':
      return 'leaves';
    case 'fog':
    case 'freezing_fog':
    case 'sandstorm':
    case 'wildfire':
      return 'mist';
    default:
      return 'dry';
  }
}

export class FooterBasinEngine {
  private width = 1200;
  private height = 156;
  private binsCount = 200;

  private snowBins: Float32Array<ArrayBuffer> = new Float32Array(200);
  private snowU: Float32Array<ArrayBuffer> = new Float32Array(200);
  private waterH: Float32Array<ArrayBuffer> = new Float32Array(200);
  private waterU: Float32Array<ArrayBuffer> = new Float32Array(200);
  private waterV: Float32Array<ArrayBuffer> = new Float32Array(200);
  private iceBins: Float32Array<ArrayBuffer> = new Float32Array(200);
  private iceStones: IceStone[] = [];
  private iceCracks: IceCrack[] = [];
  private leaves: BasinLeaf[] = [];
  private leafBins: Float32Array<ArrayBuffer> = new Float32Array(200);
  private leafU: Float32Array<ArrayBuffer> = new Float32Array(200);
  private mistDensity: Float32Array<ArrayBuffer> = new Float32Array(200);

  private particles: RoosterParticle[] = [];
  private splashes: StormSplash[] = [];

  private condition: WeatherCondition = 'clear';
  private power: PowerLevel = 2;
  private season: Season = 'winter';
  private windMph = 8;
  private tempF = 55;
  private humidityPct = 65;
  private enabled = true;
  private manualOverrideMode: BasinMode | null = null;
  private brand: Required<Omit<BasinBrandConfig, 'clearButtonLabels'>> & {
    clearButtonLabels: Partial<Record<BasinMode, string>>;
  };

  private clearing = false;
  private clearMode: BasinMode = 'snow';
  private activeMethodId: ClearingMethodId = 'snow_mack_granite_plow';
  private preferredMethods: Partial<Record<ClearableBasinMode, ClearingMethodId | 'auto'>> = {};
  private methodCycleIndex: Record<ClearableBasinMode, number> = {
    snow: 0,
    water: 0,
    ice: 0,
    leaves: 0,
    mist: 0,
  };
  private clearElapsed = 0;
  private clearDuration = 4.8;
  private clearStartMaxDepth = 0;
  private clearedGlowTimer = 0;
  private drainLedsGreen = 0;
  private lastIsDark = true;

  private fillLevel: BasinFillLevel = 'low';
  private customMaxDepthPx: number | null = null;
  private showLevelGuide = false;
  private guideHighlightTimer = 0;
  private motion: MotionPhysicsState | null = null;
  private controlCutouts: BasinControlCutout[] = [];
  private snowDensityKgM3 = 105;
  private iceThicknessMm = 4;
  private snowLwc = 0;

  private autoClear: Required<BasinAutoClearConfig> = {
    enabled: true,
    fullThresholdPct: 96,
    scrollBottomThresholdPct: 95,
    cooldownSec: 12,
    fullDwellSec: 2.2,
  };
  private autoClearCooldown = 0;
  private fullDwellElapsed = 0;
  private reducedMotion = false;

  private pointer = {
    active: false,
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    speed: 0,
    lastAt: 0,
  };

  private hudCallback: ((hud: BasinHudState) => void) | null = null;
  private lastHudKey = '';

  constructor(brandConfig: BasinBrandConfig = {}) {
    this.brand = {
      fleetLabel: brandConfig.fleetLabel ?? DEFAULT_BRAND.fleetLabel,
      primaryColor: brandConfig.primaryColor ?? DEFAULT_BRAND.primaryColor,
      accentColor: brandConfig.accentColor ?? DEFAULT_BRAND.accentColor,
      dryLabel: brandConfig.dryLabel ?? DEFAULT_BRAND.dryLabel,
      clearButtonLabels: brandConfig.clearButtonLabels ?? {},
    };
  }

  public setBrand(brandConfig: BasinBrandConfig): void {
    this.brand = {
      fleetLabel: brandConfig.fleetLabel ?? this.brand.fleetLabel,
      primaryColor: brandConfig.primaryColor ?? this.brand.primaryColor,
      accentColor: brandConfig.accentColor ?? this.brand.accentColor,
      dryLabel: brandConfig.dryLabel ?? this.brand.dryLabel,
      clearButtonLabels: brandConfig.clearButtonLabels ?? this.brand.clearButtonLabels,
    };
    this.emitHud(true);
  }

  public onHudChange(cb: (hud: BasinHudState) => void): void {
    this.hudCallback = cb;
    this.emitHud(true);
  }

  public setAutoClear(config: Partial<BasinAutoClearConfig> | boolean): void {
    if (typeof config === 'boolean') {
      this.autoClear = { ...this.autoClear, enabled: config };
    } else {
      this.autoClear = {
        enabled: config.enabled ?? this.autoClear.enabled,
        fullThresholdPct: config.fullThresholdPct ?? this.autoClear.fullThresholdPct,
        scrollBottomThresholdPct: config.scrollBottomThresholdPct ?? this.autoClear.scrollBottomThresholdPct,
        cooldownSec: config.cooldownSec ?? this.autoClear.cooldownSec,
        fullDwellSec: config.fullDwellSec ?? this.autoClear.fullDwellSec,
      };
    }
    if (!this.autoClear.enabled) {
      this.fullDwellElapsed = 0;
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = Boolean(reduced);
  }

  public setDeviceMotion(motion: MotionPhysicsState | null): void {
    this.motion = motion;
  }

  public setFillLevel(level: BasinFillLevel, customMaxDepthPx?: number | null): void {
    const clean = isValidBasinFillLevel(level) ? level : 'low';
    const nextCustom =
      typeof customMaxDepthPx === 'number' && Number.isFinite(customMaxDepthPx) && customMaxDepthPx >= 60
        ? customMaxDepthPx
        : customMaxDepthPx === null
          ? null
          : undefined;
    const changed = clean !== this.fillLevel || (nextCustom !== undefined && nextCustom !== this.customMaxDepthPx);
    this.fillLevel = clean;
    if (nextCustom !== undefined) {
      this.customMaxDepthPx = nextCustom;
    }
    if (changed) {
      this.guideHighlightTimer = 3.5;
      this.fullDwellElapsed = 0;
    }
    this.emitHud(true);
  }

  public getFillLevel(): BasinFillLevel {
    return this.fillLevel;
  }

  public getTargetDepthPx(): number {
    const presetMax = this.customMaxDepthPx ?? getBasinFillPreset(this.fillLevel).maxDepthPx;
    return Math.max(60, Math.min(Math.max(80, this.height - 28), presetMax));
  }

  public setShowLevelGuide(show: boolean): void {
    this.showLevelGuide = Boolean(show);
  }

  public getSnowProfile(): Float32Array {
    return this.snowBins;
  }

  public getWaterProfile(): Float32Array {
    return this.waterH;
  }

  public getLeafProfile(): Float32Array {
    return this.leafBins;
  }

  private getModeTargetPx(mode: BasinMode): number {
    const target = this.getTargetDepthPx();
    switch (mode) {
      case 'snow':
      case 'water':
      case 'mist':
        return target;
      case 'ice':
        return Math.max(48, target * 0.78);
      case 'leaves':
        return Math.max(54, target * 0.84);
      default:
        return target;
    }
  }

  private getMaxActiveDepthPx(): number {
    let maxD = 0;
    for (let i = 0; i < this.binsCount; i++) {
      maxD = Math.max(
        maxD,
        this.snowBins[i] ?? 0,
        this.waterH[i] ?? 0,
        this.iceBins[i] ?? 0,
        this.leafBins[i] ?? 0,
      );
    }
    return maxD;
  }

  /**
   * Computes current accumulation fill percentage relative to the user's selected
   * height limit across snow, water, ice, leaves, and mist.
   */
  public getCapacityFillPct(): number {
    const mode = this.effectiveMode();
    if (mode === 'dry') return 0;

    if (mode === 'snow') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.snowBins[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      return Math.min(100, Math.round((avg / Math.max(1, this.getModeTargetPx('snow'))) * 100));
    }

    if (mode === 'water') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.waterH[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      return Math.min(100, Math.round((avg / Math.max(1, this.getModeTargetPx('water'))) * 100));
    }

    if (mode === 'ice') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.iceBins[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      return Math.min(100, Math.round((avg / Math.max(1, this.getModeTargetPx('ice'))) * 100));
    }

    if (mode === 'leaves') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.leafBins[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      const binPct = Math.min(100, Math.round((avg / Math.max(1, this.getModeTargetPx('leaves'))) * 100));
      const maxLeaves = Math.round(90 + (this.getModeTargetPx('leaves') / 150) * 110);
      const countPct = Math.min(100, Math.round((this.leaves.length / Math.max(1, maxLeaves)) * 100));
      return Math.max(binPct, Math.round(countPct * 0.5));
    }

    if (mode === 'mist') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.mistDensity[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      return Math.min(100, Math.round((avg / 0.88) * 100));
    }

    return 0;
  }

  public notifyScrollAtBottom(reducedMotion = this.reducedMotion): boolean {
    if (
      !this.enabled ||
      !this.autoClear.enabled ||
      this.clearing ||
      this.autoClearCooldown > 0 ||
      !this.hasAccumulatedContent()
    ) {
      return false;
    }
    if (this.getCapacityFillPct() >= this.autoClear.scrollBottomThresholdPct) {
      this.fullDwellElapsed = 0;
      if (reducedMotion) {
        this.clearInstantReducedMotion();
      } else {
        this.triggerClear();
      }
      return true;
    }
    return false;
  }

  public resize(w: number, h: number): void {
    const cleanW = Math.max(120, w);
    const cleanH = Math.max(100, h);
    const nextBins = Math.max(24, Math.ceil(cleanW / BIN_W));
    if (nextBins !== this.binsCount) {
      const resample = (oldArr: Float32Array): Float32Array<ArrayBuffer> => {
        const out = new Float32Array(nextBins);
        for (let i = 0; i < nextBins; i++) {
          const srcIdx = Math.min(oldArr.length - 1, Math.floor((i / nextBins) * oldArr.length));
          out[i] = oldArr[srcIdx] ?? 0;
        }
        return out;
      };
      this.snowBins = resample(this.snowBins);
      this.snowU = new Float32Array(nextBins);
      this.waterH = resample(this.waterH);
      this.waterU = new Float32Array(nextBins);
      this.waterV = new Float32Array(nextBins);
      this.iceBins = resample(this.iceBins);
      this.leafBins = resample(this.leafBins);
      this.leafU = new Float32Array(nextBins);
      this.mistDensity = resample(this.mistDensity);
      this.binsCount = nextBins;
    }
    this.width = cleanW;
    this.height = cleanH;
  }

  public setWeather(
    enabled: boolean,
    condition: WeatherCondition,
    power: PowerLevel,
    season: Season,
    windMph: number,
    tempF = 55,
    humidityPct = 65,
  ): void {
    const prevBase = mapConditionToBasinMode(this.condition);
    const nextBase = mapConditionToBasinMode(condition);
    this.enabled = enabled;
    this.condition = condition;
    this.power = power;
    this.season = season;
    this.windMph = windMph;
    this.tempF = tempF;
    this.humidityPct = humidityPct;

    if (prevBase !== nextBase) {
      this.manualOverrideMode = null;
      if (enabled && nextBase !== 'dry' && !this.clearing) {
        this.seedInitialFill(nextBase, power);
      }
    } else if (enabled && nextBase !== 'dry' && !this.clearing && !this.hasAccumulatedContent()) {
      this.seedInitialFill(nextBase, power);
    }
    this.emitHud(true);
  }

  /**
   * Inject falling atmospheric mass/momentum (rain, snow, slough slabs, hail, ice shards, leaves)
   * directly into the footer basin simulation.
   */
  public receiveDeposit(evt: BasinDepositEvent): void {
    if (!this.enabled || this.clearing) return;
    const x = Math.max(4, Math.min(this.width - 4, evt.xNorm * this.width));
    const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(x / BIN_W)));
    const H = this.height;
    const targetPx = this.getTargetDepthPx();
    const maxCapPx = Math.max(36, H - 14);

    if (evt.kind === 'rain') {
      const cap = Math.min(maxCapPx, this.getModeTargetPx('water') * 1.06);
      const add = Math.min(0.65 + (targetPx / 320) * 0.4, evt.mass * (0.22 + (targetPx / 360) * 0.14));
      for (let k = Math.max(0, bin - 1); k <= Math.min(this.binsCount - 1, bin + 1); k++) {
        const w = k === bin ? 0.5 : 0.25;
        this.waterH[k] = Math.min(cap, (this.waterH[k] ?? 0) + add * w);
      }
      const depthHere = this.waterH[bin] ?? 0;
      if (depthHere > 3) {
        const imp = Math.min(18, depthHere * 0.7);
        this.waterV[bin] = Math.max(-28, (this.waterV[bin] ?? 0) - imp);
      }
      if (this.splashes.length < 44 && Math.random() < 0.45) {
        this.splashes.push({
          x,
          y: H - (this.waterH[bin] ?? 0),
          age: 0,
          maxAge: 0.28,
          maxR: 5 + Math.min(7, (evt.radius ?? 1.5) * 2),
        });
      }
    } else if (evt.kind === 'snow' || evt.kind === 'slough') {
      const cap = Math.min(maxCapPx, this.getModeTargetPx('snow') * 1.06);
      const span = evt.kind === 'slough' ? 3 : 1;
      const scaleGain = 1 + Math.max(0, (targetPx - 150) / 360);
      const gain =
        evt.kind === 'slough'
          ? Math.min(7.5, evt.mass * 1.15 * scaleGain)
          : Math.min(0.95, evt.mass * 0.18 * scaleGain);
      for (let k = Math.max(0, bin - span); k <= Math.min(this.binsCount - 1, bin + span); k++) {
        const w = 1 - Math.abs(k - bin) / (span + 1);
        this.snowBins[k] = Math.min(cap, (this.snowBins[k] ?? 0) + gain * w);
      }
      if (evt.kind === 'slough' && this.particles.length < 240) {
        for (let p = 0; p < 4; p++) {
          this.particles.push({
            x: x + (Math.random() - 0.5) * 14,
            y: H - (this.snowBins[bin] ?? 6),
            vx: (Math.random() - 0.5) * 90,
            vy: -35 - Math.random() * 55,
            r: 1.4 + Math.random() * 1.4,
            age: 0,
            maxAge: 0.45,
            kind: 'snow',
            rot: 0,
            rotSpeed: 0,
            iceBlue: false,
          });
        }
      }
    } else if (evt.kind === 'hail' || evt.kind === 'shard') {
      const cap = Math.min(maxCapPx, this.getModeTargetPx('ice') * 1.06);
      this.iceBins[bin] = Math.min(cap, (this.iceBins[bin] ?? 0) + Math.min(2.6, evt.mass * 0.55));
      if (this.iceStones.length < 72 && (evt.kind === 'hail' || Math.random() < 0.35)) {
        this.iceStones.push({
          x,
          y: Math.max(12, H - (this.iceBins[bin] ?? 4) - 2),
          r: Math.max(1.8, Math.min(4.6, evt.radius ?? 2.4)),
          rot: Math.random() * Math.PI * 2,
        });
      }
      if (evt.velocityY > 180 && Math.random() < 0.25) {
        this.addCrackAt(x, Math.max(14, H - Math.min(cap * 0.65, this.iceBins[bin] ?? 6)));
      }
    } else if (evt.kind === 'leaf') {
      const cap = Math.min(maxCapPx, this.getModeTargetPx('leaves') * 1.06);
      const leafPileStep = Math.max(0.55, evt.mass * 0.95);
      for (let k = Math.max(0, bin - 2); k <= Math.min(this.binsCount - 1, bin + 2); k++) {
        const w = 1 - Math.abs(k - bin) / 3;
        this.leafBins[k] = Math.min(cap, (this.leafBins[k] ?? 0) + leafPileStep * w);
      }
      const maxLeaves = Math.min(360, Math.round(96 + targetPx * 0.35));
      if (this.leaves.length < maxLeaves) {
        const pileH = this.leafBins[bin] ?? 4;
        const isPetal = Boolean(evt.isPetal);
        const seedIdx = Math.floor(x + (evt.colorIdx ?? 0) * 17 + this.leaves.length);
        this.leaves.push({
          x,
          y: Math.max(10, H - 4 - Math.random() * Math.max(8, pileH)),
          vx: 0,
          vy: 0,
          r: Math.max(3.8, Math.min(6.4, (evt.radius ?? 3.8) * 1.25)),
          rot: (Math.random() - 0.5) * 2.2,
          rotSpeed: 0,
          pitch: 0.25 + Math.random() * 0.5,
          pitchSpeed: 0,
          species: pickLeafSpecies(seedIdx, isPetal),
          colorIdx: evt.colorIdx ?? (seedIdx % 5),
          isPetal,
          settled: true,
        });
      }
    }
    this.emitHud(false);
  }

  private effectiveMode(): BasinMode {
    if (this.clearing) return this.clearMode;
    if (this.manualOverrideMode) return this.manualOverrideMode;
    return mapConditionToBasinMode(this.condition);
  }

  public seedInitialFill(mode: BasinMode, power: PowerLevel = this.power): void {
    const W = this.width;
    const Y = this.height;
    const seedFrac = Math.min(0.72, 0.36 + power * 0.085);

    if (mode === 'snow') {
      this.waterH.fill(0);
      this.iceBins.fill(0);
      this.leafBins.fill(0);
      this.mistDensity.fill(0);
      const target = this.getModeTargetPx('snow');
      const sastrugi = generateTurbulenceSeries1D(64, 4100 + power * 131, 5 / 3);
      for (let i = 0; i < this.binsCount; i++) {
        const u = i / Math.max(1, this.binsCount - 1);
        const sIdx = Math.min(63, Math.floor(u * 64));
        const amp = Math.max(6, target * 0.14);
        const drift =
          (sastrugi[sIdx] ?? 0) * amp * 0.85 +
          Math.sin(u * Math.PI * 3.1 + 0.4) * (amp * 0.45) +
          (1 - Math.abs(u * 2 - 1) * 0.3) * (amp * 0.7);
        this.snowBins[i] = Math.max(10, Math.min(target * 0.96, target * seedFrac + drift));
      }
    } else if (mode === 'water') {
      this.snowBins.fill(0);
      this.iceBins.fill(0);
      this.leafBins.fill(0);
      this.mistDensity.fill(0);
      const target = this.getModeTargetPx('water');
      const baseDepth = Math.max(14, target * seedFrac);
      for (let i = 0; i < this.binsCount; i++) {
        this.waterH[i] = baseDepth + Math.sin(i * 0.28) * 2.2;
        this.waterV[i] = Math.cos(i * 0.22) * 5;
      }
    } else if (mode === 'ice') {
      this.snowBins.fill(0);
      this.waterH.fill(0);
      this.leafBins.fill(0);
      this.mistDensity.fill(0);
      const target = this.getModeTargetPx('ice');
      const thick = Math.max(10, target * seedFrac);
      for (let i = 0; i < this.binsCount; i++) {
        this.iceBins[i] = thick + Math.sin(i * 0.45) * Math.max(2.5, thick * 0.08);
      }
      this.iceStones = Array.from({ length: 18 + power * 8 }, () => ({
        x: 24 + Math.random() * Math.max(60, W - 48),
        y: Math.max(12, Y - thick * (0.4 + Math.random() * 0.6) - 2),
        r: 2.2 + Math.random() * 2.8,
        rot: Math.random() * Math.PI * 2,
      }));
      this.iceCracks = [];
      for (let k = 0; k < 6; k++) {
        this.addCrackAt((k + 0.5) * (W / 6), Math.max(14, Y - thick * (0.35 + (k % 2) * 0.35)));
      }
    } else if (mode === 'leaves') {
      this.snowBins.fill(0);
      this.waterH.fill(0);
      this.iceBins.fill(0);
      this.mistDensity.fill(0);
      const target = this.getModeTargetPx('leaves');
      const basePile = Math.max(12, target * seedFrac);
      for (let i = 0; i < this.binsCount; i++) {
        const u = i / Math.max(1, this.binsCount - 1);
        const mound = Math.sin(u * Math.PI * 3.4) * (basePile * 0.16);
        this.leafBins[i] = Math.max(8, basePile + mound);
      }
      const isPetal = this.season === 'spring';
      const count = Math.min(320, 60 + power * 24 + Math.round(target * 0.22));
      this.leaves = Array.from({ length: count }, (_, idx) => {
        const rx = Math.random() * W;
        const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(rx / BIN_W)));
        const colH = this.leafBins[bin] ?? basePile;
        return {
          x: rx,
          y: Math.max(10, Y - 4 - Math.random() * Math.max(12, colH)),
          vx: 0,
          vy: 0,
          r: 4.2 + Math.random() * 2.8,
          rot: (Math.random() - 0.5) * 2.6,
          rotSpeed: 0,
          pitch: 0.2 + Math.random() * 0.55,
          pitchSpeed: 0,
          species: pickLeafSpecies(idx, isPetal),
          colorIdx: idx % 5,
          isPetal,
          settled: true,
        };
      });
    } else if (mode === 'mist') {
      this.leafBins.fill(0);
      for (let i = 0; i < this.binsCount; i++) {
        this.mistDensity[i] = 0.65 + Math.sin(i * 0.18) * 0.25;
      }
    }
  }

  public setControlCutouts(cutouts: readonly BasinControlCutout[]): void {
    this.controlCutouts = cutouts
      .filter(
        (c) =>
          Number.isFinite(c.x) &&
          Number.isFinite(c.y) &&
          Number.isFinite(c.width) &&
          Number.isFinite(c.height) &&
          c.width >= 16 &&
          c.height >= 12,
      )
      .map((c) => ({ ...c }));
  }

  public getControlCutouts(): readonly BasinControlCutout[] {
    return this.controlCutouts;
  }

  public triggerDemoFill(kind: DemoFillKind): void {
    const alreadyInKind = !this.clearing && this.effectiveMode() === kind && this.hasAccumulatedContent();
    this.clearing = false;
    this.manualOverrideMode = kind;
    this.guideHighlightTimer = 2.6;

    if (!alreadyInKind) {
      this.seedInitialFill(kind, Math.max(2, this.power) as PowerLevel);
      this.emitHud(true);
      return;
    }

    const target = this.getModeTargetPx(kind);
    const surge = Math.max(22, target * 0.34);
    const cap = Math.min(Math.max(36, this.height - 14), target * 1.03);

    if (kind === 'snow') {
      for (let i = 0; i < this.binsCount; i++) {
        const ripple = Math.sin(i * 0.19) * Math.max(3, surge * 0.12);
        this.snowBins[i] = Math.min(cap, (this.snowBins[i] ?? 0) + surge + ripple);
      }
    } else if (kind === 'water') {
      for (let i = 0; i < this.binsCount; i++) {
        this.waterH[i] = Math.min(cap, (this.waterH[i] ?? 0) + surge);
        this.waterV[i] = (this.waterV[i] ?? 0) + Math.sin(i * 0.27) * 14;
      }
    } else if (kind === 'ice') {
      for (let i = 0; i < this.binsCount; i++) {
        this.iceBins[i] = Math.min(cap, (this.iceBins[i] ?? 0) + surge);
      }
      const Y = this.height;
      for (let k = 0; k < 4; k++) {
        const rx = 24 + Math.random() * Math.max(60, this.width - 48);
        const bin = Math.min(this.binsCount - 1, Math.floor(rx / BIN_W));
        this.addCrackAt(rx, Math.max(14, Y - (this.iceBins[bin] ?? 24) * 0.65));
      }
    } else if (kind === 'leaves') {
      const isPetal = this.season === 'spring';
      for (let i = 0; i < this.binsCount; i++) {
        this.leafBins[i] = Math.min(cap, (this.leafBins[i] ?? 0) + surge);
      }
      const Y = this.height;
      for (let k = 0; k < 28 && this.leaves.length < 360; k++) {
        const rx = Math.random() * this.width;
        const bin = Math.min(this.binsCount - 1, Math.floor(rx / BIN_W));
        const pile = this.leafBins[bin] ?? 24;
        this.leaves.push({
          x: rx,
          y: Math.max(10, Y - 4 - Math.random() * pile),
          vx: (Math.random() - 0.5) * 40,
          vy: 0,
          r: 4.2 + Math.random() * 2.8,
          rot: (Math.random() - 0.5) * 2.6,
          rotSpeed: 0,
          pitch: 0.25 + Math.random() * 0.5,
          pitchSpeed: 0,
          species: pickLeafSpecies(k + this.leaves.length, isPetal),
          colorIdx: k % 5,
          isPetal,
          settled: true,
        });
      }
    } else if (kind === 'mist') {
      for (let i = 0; i < this.binsCount; i++) {
        this.mistDensity[i] = Math.min(1, (this.mistDensity[i] ?? 0.45) + 0.35);
      }
    }
    this.emitHud(true);
  }

  public setPreferredClearingMethod(mode: ClearableBasinMode | 'dry', methodId: ClearingMethodId | 'auto'): void {
    const clearable: ClearableBasinMode = mode === 'dry' ? 'snow' : mode;
    this.preferredMethods[clearable] = methodId;
    this.emitHud(true);
  }

  public getPreferredClearingMethod(mode: ClearableBasinMode | 'dry'): ClearingMethodId | 'auto' {
    const clearable: ClearableBasinMode = mode === 'dry' ? 'snow' : mode;
    return this.preferredMethods[clearable] ?? 'auto';
  }

  private resolveMethodSpec(mode: BasinMode, explicitId?: ClearingMethodId): ClearingMethodSpec {
    const explicit = explicitId ? getClearingMethodById(explicitId) : undefined;
    if (explicit) return explicit;
    const clearable: ClearableBasinMode = mode === 'dry' ? 'snow' : mode;
    const pref = this.preferredMethods[clearable];
    if (pref && pref !== 'auto') {
      const prefSpec = getClearingMethodById(pref);
      if (prefSpec && prefSpec.mode === clearable) return prefSpec;
    }
    const list = getClearingMethodsForMode(clearable);
    const idx = this.methodCycleIndex[clearable] % list.length;
    return list[idx]!;
  }

  public triggerClear(methodId?: ClearingMethodId): void {
    if (this.clearing) return;
    const explicit = methodId ? getClearingMethodById(methodId) : undefined;
    let mode = this.effectiveMode();
    if (explicit && (!this.hasAccumulatedContent() || mode === 'dry')) {
      mode = explicit.mode;
    }
    if (!this.hasAccumulatedContent()) {
      if (mode === 'dry') mode = 'snow';
      this.seedInitialFill(mode, Math.max(2, this.power) as PowerLevel);
    }
    const targetMode: ClearableBasinMode = mode === 'dry' ? 'snow' : mode;
    const spec = this.resolveMethodSpec(targetMode, explicit?.id);
    if (explicit && explicit.mode !== targetMode) {
      this.snowBins.fill(0);
      this.waterH.fill(0);
      this.waterV.fill(0);
      this.iceBins.fill(0);
      this.leafBins.fill(0);
      this.mistDensity.fill(0);
      this.leaves = [];
      this.iceStones = [];
      this.iceCracks = [];
      this.seedInitialFill(spec.mode, Math.max(2, this.power) as PowerLevel);
    }
    if (!explicit && (this.preferredMethods[targetMode] ?? 'auto') === 'auto') {
      const list = getClearingMethodsForMode(targetMode);
      this.methodCycleIndex[targetMode] = (this.methodCycleIndex[targetMode] + 1) % list.length;
    }

    this.clearMode = spec.mode;
    this.activeMethodId = spec.id;
    this.clearStartMaxDepth = Math.max(28, this.getMaxActiveDepthPx(), this.getModeTargetPx(this.clearMode) * 0.5);
    this.clearing = true;
    this.clearElapsed = 0;
    this.clearDuration = spec.durationSec;
    this.drainLedsGreen = 0;
    this.emitHud(true);
  }

  public clearInstantReducedMotion(): void {
    this.snowBins.fill(0);
    this.snowU.fill(0);
    this.waterH.fill(0);
    this.waterU.fill(0);
    this.waterV.fill(0);
    this.iceBins.fill(0);
    this.leafBins.fill(0);
    this.leafU.fill(0);
    this.mistDensity.fill(0);
    this.iceStones = [];
    this.iceCracks = [];
    this.leaves = [];
    this.particles = [];
    this.clearing = false;
    this.clearStartMaxDepth = 0;
    this.clearedGlowTimer = 1.6;
    this.autoClearCooldown = this.autoClear.cooldownSec;
    this.fullDwellElapsed = 0;
    this.emitHud(true);
  }

  public onPointerMove(x: number, y: number): void {
    const now = performance.now();
    const dt = Math.max(0.008, Math.min(0.08, (now - (this.pointer.lastAt || now)) / 1000));
    const vx = this.pointer.active ? (x - this.pointer.x) / dt : 0;
    const vy = this.pointer.active ? (y - this.pointer.y) / dt : 0;
    this.pointer.vx = this.pointer.vx * 0.45 + Math.max(-2200, Math.min(2200, vx)) * 0.55;
    this.pointer.vy = this.pointer.vy * 0.45 + Math.max(-2200, Math.min(2200, vy)) * 0.55;
    this.pointer.speed = Math.hypot(this.pointer.vx, this.pointer.vy);
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.active = true;
    this.pointer.lastAt = now;

    const mode = this.effectiveMode();
    const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(x / BIN_W)));
    if (mode === 'water' && (this.waterH[bin] ?? 0) > 2 && y >= this.height - (this.waterH[bin] ?? 0) - 28) {
      const imp = Math.max(-180, Math.min(180, this.pointer.vy * 0.14));
      this.waterV[bin] = (this.waterV[bin] ?? 0) + imp;
    } else if (mode === 'snow' && this.pointer.speed > 35) {
      if (this.applyPointerCarve(x, y, this.pointer.vx, this.pointer.vy) && this.particles.length < 240 && Math.random() < 0.45) {
        const cur = this.snowBins[bin] ?? 0;
        this.particles.push({
          x: bin * BIN_W,
          y: this.height - cur,
          vx: this.pointer.vx * 0.28 + (Math.random() - 0.5) * 80,
          vy: -55 - Math.random() * 65,
          r: 1.5 + Math.random() * 1.8,
          age: 0,
          maxAge: 0.65,
          kind: 'snow',
          rot: 0,
          rotSpeed: 0,
          iceBlue: Math.random() > 0.5,
        });
      }
    } else if (mode === 'leaves' && this.pointer.speed > 35) {
      for (let i = 0; i < this.leaves.length; i++) {
        const lf = this.leaves[i]!;
        if (Math.hypot(lf.x - x, lf.y - y) < 56) {
          lf.settled = false;
          lf.vx += this.pointer.vx * 0.25 + (Math.random() - 0.5) * 70;
          lf.vy -= 65 + Math.random() * 80;
          lf.rotSpeed = (Math.random() - 0.5) * 9;
        }
      }
      if (y >= this.height - (this.leafBins[bin] ?? 0) - 24) {
        for (let k = Math.max(0, bin - 3); k <= Math.min(this.binsCount - 1, bin + 3); k++) {
          this.leafBins[k] = Math.max(0, (this.leafBins[k] ?? 0) - 1.5);
        }
      }
    }
  }

  public onPointerDown(x: number, y: number): void {
    const mode = this.effectiveMode();
    if (mode === 'ice') {
      const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(x / BIN_W)));
      const crackY = Math.max(12, Math.max(this.height - (this.iceBins[bin] ?? 18) - 8, y));
      this.addCrackAt(x, crackY);
      for (let k = 0; k < 6; k++) {
        if (this.particles.length < 240) {
          this.particles.push({
            x,
            y: crackY,
            vx: (Math.random() - 0.5) * 140,
            vy: -70 - Math.random() * 90,
            r: 1.8 + Math.random() * 2,
            age: 0,
            maxAge: 0.7,
            kind: 'shard',
            rot: Math.random() * Math.PI,
            rotSpeed: (Math.random() - 0.5) * 10,
            iceBlue: true,
          });
        }
      }
    } else if (mode === 'water') {
      const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(x / BIN_W)));
      this.waterV[bin] = (this.waterV[bin] ?? 0) - 240;
      if (bin > 1) this.waterV[bin - 1] = (this.waterV[bin - 1] ?? 0) - 140;
      if (bin + 1 < this.binsCount) this.waterV[bin + 1] = (this.waterV[bin + 1] ?? 0) - 140;
      this.splashes.push({ x, y: this.height - (this.waterH[bin] ?? 0), age: 0, maxAge: 0.35, maxR: 16 });
    }
  }

  public onPointerLeave(): void {
    this.pointer.active = false;
  }

  private addCrackAt(x: number, y: number): void {
    if (this.iceCracks.length > 22) this.iceCracks.shift();
    const branches: [number, number, number, number][] = [];
    const spokes = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < spokes; i++) {
      const ang = (i / spokes) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const len = 10 + Math.random() * 18;
      branches.push([0, 0, Math.cos(ang) * len, Math.sin(ang) * len * 0.48]);
    }
    this.iceCracks.push({ x, y, branches, alpha: 0.9 });
  }

  private hasAccumulatedContent(): boolean {
    const mode = this.effectiveMode();
    if (mode === 'snow') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.snowBins[i] ?? 0;
      return sum / this.binsCount > 0.8;
    }
    if (mode === 'water') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.waterH[i] ?? 0;
      return sum / this.binsCount > 1.2;
    }
    if (mode === 'ice') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.iceBins[i] ?? 0;
      return sum / this.binsCount > 0.8 || this.iceStones.length > 0;
    }
    if (mode === 'leaves') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.leafBins[i] ?? 0;
      return sum / this.binsCount > 0.8 || this.leaves.length > 2;
    }
    if (mode === 'mist') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.mistDensity[i] ?? 0;
      return sum / this.binsCount > 0.08;
    }
    return false;
  }

  /** Direct cursor/touch carving through settled basin snow/ash piles. */
  public applyPointerCarve(canvasX: number, canvasY: number, vxPxSec: number, vyPxSec: number): boolean {
    if (this.binsCount < 4) return false;
    const mode = this.effectiveMode();
    if (mode !== 'snow') return false;
    const center = Math.floor(canvasX / BIN_W);
    if (center < 0 || center >= this.binsCount) return false;
    const centerDepth = this.snowBins[center] ?? 0;
    if (centerDepth < 2 || canvasY < this.height - centerDepth - 24) return false;

    const speed = Math.hypot(vxPxSec, vyPxSec);
    if (speed < 18) return false;
    const dir = vxPxSec >= 0 ? 1 : -1;
    let moved = 0;
    const radiusBins = 3;
    const maxDepth = this.getTargetDepthPx();
    for (let k = -radiusBins; k <= radiusBins; k++) {
      const idx = center + k;
      if (idx < 0 || idx >= this.binsCount) continue;
      const cur = this.snowBins[idx] ?? 0;
      if (cur < 1.5) continue;
      const falloff = 1 - Math.abs(k) / (radiusBins + 1);
      const take = Math.min(cur - 0.8, Math.min(5.5, (speed / 280) * 3.2) * falloff);
      if (take <= 0.15) continue;
      this.snowBins[idx] = cur - take;
      const pushIdx = Math.max(0, Math.min(this.binsCount - 1, idx + dir * (radiusBins + 1)));
      this.snowBins[pushIdx] = Math.min(maxDepth, (this.snowBins[pushIdx] ?? 0) + take * 0.72);
      this.snowU[pushIdx] = Math.max(-420, Math.min(420, (this.snowU[pushIdx] ?? 0) + dir * 75));
      moved += take;
    }
    if (moved > 0.2) {
      return true;
    }
    return false;
  }

  /** True when the basin has no accumulated mass, active clearing vehicle, transient particles, or active tilt motion. */
  public isIdle(): boolean {
    if (this.clearing || this.clearedGlowTimer > 0 || this.guideHighlightTimer > 0) {
      return false;
    }
    if (
      this.particles.length > 0 ||
      this.splashes.length > 0 ||
      this.iceStones.length > 0 ||
      this.leaves.length > 0
    ) {
      return false;
    }
    const hasContent = this.hasAccumulatedContent();
    if (!hasContent) return true;
    const mVec = resolveMotionPhysics(this.motion);
    if (
      mVec.active &&
      (Math.abs(mVec.gx) > 0.05 || mVec.gy < 0.88 || mVec.shakeG > 0.12)
    ) {
      return false;
    }
    for (let i = 0; i < this.binsCount; i++) {
      if (
        Math.abs(this.waterU[i] ?? 0) > 0.5 ||
        Math.abs(this.snowU[i] ?? 0) > 0.5 ||
        Math.abs(this.leafU[i] ?? 0) > 0.5
      ) {
        return false;
      }
    }
    return false;
  }

  private formatDepthMeasure(px: number, inchesPerPx: number): string {
    const inches = px * inchesPerPx;
    if (inches >= 36) {
      return `${(inches / 12).toFixed(1)} ft`;
    }
    return `${inches.toFixed(1)}"`;
  }

  public getHudState(): BasinHudState {
    const mode = this.effectiveMode();
    const hasContent = this.hasAccumulatedContent();
    const targetDepthPx = this.getTargetDepthPx();
    const fillPct = this.getCapacityFillPct();
    let depthLabel = this.brand.dryLabel;

    if (mode === 'snow') {
      let maxB = 0;
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) {
        const v = this.snowBins[i] ?? 0;
        sum += v;
        if (v > maxB) maxB = v;
      }
      const avg = sum / Math.max(1, this.binsCount);
      depthLabel =
        avg > 0.8
          ? `Snowpack ${this.formatDepthMeasure(avg, 0.14)} (${fillPct}%)`
          : 'Snow Lane Clear';
    } else if (mode === 'water') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.waterH[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      depthLabel =
        avg > 1.2
          ? `Standing Water ${this.formatDepthMeasure(avg, 0.11)} (${fillPct}%)`
          : 'Storm Basin Drained';
    } else if (mode === 'ice') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.iceBins[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      depthLabel =
        avg > 0.8
          ? `Glaze Ice ${this.formatDepthMeasure(avg, 0.06)} (${fillPct}%)`
          : 'Basin De-Iced';
    } else if (mode === 'leaves') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.leafBins[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      depthLabel =
        this.leaves.length > 2 || avg > 0.8
          ? `Leaf Drift ${this.formatDepthMeasure(avg, 0.12)} (${fillPct}%)`
          : 'Basin Swept';
    } else if (mode === 'mist') {
      let sum = 0;
      for (let i = 0; i < this.binsCount; i++) sum += this.mistDensity[i] ?? 0;
      const avg = sum / Math.max(1, this.binsCount);
      depthLabel = avg > 0.08 ? 'Surface Fog Bank' : 'Surface Air Clear';
    }

    const activeOrPreviewSpec = this.clearing
      ? (getClearingMethodById(this.activeMethodId) ?? this.resolveMethodSpec(mode))
      : this.resolveMethodSpec(mode);

    const labels = this.brand.clearButtonLabels;
    const buttonLabel = labels[mode] ?? activeOrPreviewSpec.buttonLabel;

    let stageLabel = '';
    if (this.clearing) {
      const frac = this.clearElapsed / Math.max(0.1, this.clearDuration);
      const stageIdx = frac < 0.18 ? 0 : frac < 0.85 ? 1 : 2;
      stageLabel = `${activeOrPreviewSpec.shortLabel.toUpperCase()} · ${activeOrPreviewSpec.stages[stageIdx]!.toUpperCase()}`;
    }

    return {
      mode,
      fillPct,
      fillLevel: this.fillLevel,
      targetDepthPx,
      depthLabel,
      buttonLabel,
      clearing: this.clearing,
      stageLabel,
      hasContent,
      activeMethodId: activeOrPreviewSpec.id,
      activeMethodName: activeOrPreviewSpec.name,
      activeMethodModel: activeOrPreviewSpec.modelName,
      activeMethodCategory: activeOrPreviewSpec.category,
    };
  }

  private emitHud(force = false): void {
    if (!this.hudCallback) return;
    const st = this.getHudState();
    const key = `${st.mode}|${st.fillPct}|${st.fillLevel}|${st.targetDepthPx}|${st.clearing}|${st.stageLabel}|${st.hasContent}|${st.buttonLabel}|${st.activeMethodId}`;
    if (force || key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.hudCallback(st);
    }
  }

  public step(dt: number): void {
    if (!this.enabled) return;
    if (this.clearedGlowTimer > 0) this.clearedGlowTimer = Math.max(0, this.clearedGlowTimer - dt);
    if (this.drainLedsGreen > 0) this.drainLedsGreen = Math.max(0, this.drainLedsGreen - dt);
    if (this.autoClearCooldown > 0) this.autoClearCooldown = Math.max(0, this.autoClearCooldown - dt);
    if (this.guideHighlightTimer > 0) this.guideHighlightTimer = Math.max(0, this.guideHighlightTimer - dt);

    const mode = this.effectiveMode();
    const maxCapPx = Math.max(36, this.height - 14);
    const maxSnow = Math.min(maxCapPx, this.getModeTargetPx('snow') * 1.03);
    const maxWater = Math.min(maxCapPx, this.getModeTargetPx('water') * 1.03);
    const maxIce = Math.min(maxCapPx, this.getModeTargetPx('ice') * 1.03);
    const maxLeavesH = Math.min(maxCapPx, this.getModeTargetPx('leaves') * 1.03);
    const maxMist = 0.92;
    const heightScale = Math.max(1, this.getTargetDepthPx() / 150);

    if (!this.clearing && !this.manualOverrideMode) {
      if (mode === 'snow') {
        const rate = dt * (0.65 + this.power * 0.72) * Math.sqrt(heightScale);
        let oldSum = 0;
        let addedSum = 0;
        for (let i = 0; i < this.binsCount; i++) {
          const cur = this.snowBins[i] ?? 0;
          oldSum += cur;
          if (cur < maxSnow) {
            const add = rate * (0.65 + 0.35 * Math.sin(i * 0.7 + performance.now() * 0.002));
            const next = Math.min(maxSnow, cur + add);
            addedSum += Math.max(0, next - cur);
            this.snowBins[i] = next;
          }
        }
        if (addedSum > 0.001) {
          const freshRho = freshSnowDensityKgM3(fahrenheitToCelsius(this.tempF));
          this.snowDensityKgM3 =
            (this.snowDensityKgM3 * oldSum + freshRho * addedSum) / Math.max(0.1, oldSum + addedSum);
        }
      } else if (mode === 'water') {
        const rate = dt * (1.8 + this.power * 1.45) * Math.sqrt(heightScale);
        for (let i = 0; i < this.binsCount; i++) {
          if ((this.waterH[i] ?? 0) < maxWater) {
            this.waterH[i] = Math.min(maxWater, (this.waterH[i] ?? 0) + rate);
          }
        }
        if (Math.random() < dt * (4 + this.power * 4)) {
          const idx = Math.floor(Math.random() * this.binsCount);
          const imp = 35 + this.power * 16;
          this.waterV[idx] = (this.waterV[idx] ?? 0) - imp;
          if (idx > 0) this.waterV[idx - 1] = (this.waterV[idx - 1] ?? 0) + imp * 0.5;
          if (idx + 1 < this.binsCount) this.waterV[idx + 1] = (this.waterV[idx + 1] ?? 0) + imp * 0.5;
          if (this.splashes.length < 32) {
            this.splashes.push({
              x: idx * BIN_W,
              y: this.height - (this.waterH[idx] ?? 0),
              age: 0,
              maxAge: 0.28,
              maxR: 7 + this.power * 1.5,
            });
          }
        }
      } else if (mode === 'ice') {
        this.iceThicknessMm = stepStefanIceThicknessMm(
          this.iceThicknessMm,
          fahrenheitToCelsius(this.tempF),
          0,
          this.snowDensityKgM3,
          this.windMph,
          dt,
        );
        const rate = dt * (0.42 + this.power * 0.42) * Math.sqrt(heightScale);
        for (let i = 0; i < this.binsCount; i++) {
          if ((this.iceBins[i] ?? 0) < maxIce) {
            this.iceBins[i] = Math.min(maxIce, (this.iceBins[i] ?? 0) + rate);
          }
        }
      } else if (mode === 'leaves') {
        const leafRate = dt * (0.85 + this.power * 0.68) * Math.sqrt(heightScale);
        for (let i = 0; i < this.binsCount; i++) {
          if ((this.leafBins[i] ?? 0) < maxLeavesH) {
            this.leafBins[i] = Math.min(maxLeavesH, (this.leafBins[i] ?? 0) + leafRate * (0.7 + 0.3 * Math.sin(i * 0.25)));
          }
        }
        const maxLeaves = Math.min(340, Math.round(48 + this.power * 18 + maxLeavesH * 0.35));
        if (this.leaves.length < maxLeaves && Math.random() < dt * (4 + this.power * 3.5)) {
          const isPetal = this.season === 'spring';
          const seed = this.leaves.length + Math.floor(performance.now());
          this.leaves.push({
            x: -10,
            y: Math.random() * Math.max(40, this.height * 0.55),
            vx: 90 + this.power * 40,
            vy: 35 + Math.random() * 40,
            r: 4.2 + Math.random() * 2.8,
            rot: Math.random() * Math.PI * 2,
            rotSpeed: (Math.random() - 0.5) * 6,
            pitch: 0.25 + Math.random() * 0.5,
            pitchSpeed: (Math.random() - 0.5) * 7,
            species: pickLeafSpecies(seed, isPetal),
            colorIdx: Math.floor(Math.random() * 5),
            isPetal,
            settled: false,
          });
        }
      } else if (mode === 'mist') {
        const rate = dt * (0.045 + this.power * 0.025);
        for (let i = 0; i < this.binsCount; i++) {
          const cur = this.mistDensity[i] ?? 0;
          if (cur < maxMist) {
            this.mistDensity[i] = Math.min(maxMist, cur + rate * (0.75 + 0.25 * Math.sin(i * 0.2)));
          }
        }
      } else if (mode === 'dry') {
        const tempC = fahrenheitToCelsius(this.tempF);
        const evap = computeEvaporationRate(tempC, this.humidityPct, this.windMph, tempC > 12 ? 320 : 60);
        const waterLoss = evap.dryingRatePerSec * dt * 14;
        if (waterLoss > 0) {
          for (let i = 0; i < this.binsCount; i++) {
            if ((this.waterH[i] ?? 0) > 0) {
              this.waterH[i] = Math.max(0, (this.waterH[i] ?? 0) - waterLoss);
            }
          }
        }
        if (tempC > 0) {
          const meltLoss = tempC * dt * 0.45;
          for (let i = 0; i < this.binsCount; i++) {
            if ((this.snowBins[i] ?? 0) > 0) {
              this.snowBins[i] = Math.max(0, (this.snowBins[i] ?? 0) - meltLoss);
            }
            if ((this.iceBins[i] ?? 0) > 0) {
              this.iceBins[i] = Math.max(0, (this.iceBins[i] ?? 0) - meltLoss * 0.65);
            }
          }
        }
      }
    }

    const mVec = resolveMotionPhysics(this.motion);
    const activeMotion = mVec.active ? this.motion : null;
    const gX = mVec.gx;
    const gY = mVec.gy;
    const iX = mVec.ix;
    const iY = mVec.iy;
    const gAngle = mVec.gAngle;
    const tempC = fahrenheitToCelsius(this.tempF);
    const nBins = this.binsCount;
    const pxPerM = 70;

    // 1 & 2. Granular overdamped slip solver with angle-of-repose deadband + simultaneous 2-pass flux
    // Prevents checkerboard vertical comb spikes and keeps settled piles from sloshing like water.
    const stepGranularPiles = (
      bins: Float32Array<ArrayBuffer>,
      vel: Float32Array<ArrayBuffer>,
      fric: ReturnType<typeof computeMaterialFriction>,
      substeps: number,
      reposeRatio: number,
      slopeFactor: number,
      pxPerM: number,
      dampingBase: number,
      dampingKinetic: number,
      maxVelPxSec: number,
      cflScale: number,
      slopeCap: number,
    ): void => {
      const subDt = dt / substeps;
      const maxU = Math.min(maxVelPxSec, (cflScale * BIN_W) / Math.max(0.002, subDt));
      const damp = Math.exp(-subDt * (dampingBase + fric.muKinetic * dampingKinetic));
      const normalG = Math.max(0, gY);
      const holdLimitG = fric.muStatic * normalG + fric.cohesionAccelMs2 / 9.80665;
      const tiltDriveX = mVec.active ? gX + iX * 1.1 : 0;
      const faceFlux = new Float32Array(Math.max(0, nBins - 1));
      vel[nBins - 1] = 0;

      for (let step = 0; step < substeps; step++) {
        // Pass 1: evaluate face velocities and raw conservative fluxes from pre-step heights
        for (let i = 0; i < nBins - 1; i++) {
          const hL = bins[i] ?? 0;
          const hR = bins[i + 1] ?? 0;
          if (0.5 * (hL + hR) <= 0.15) {
            vel[i] = 0;
            faceFlux[i] = 0;
            continue;
          }
          const rawSlope = (hR - hL) / BIN_W;
          const excessSlope =
            Math.abs(rawSlope) > reposeRatio
              ? Math.sign(rawSlope) * (Math.abs(rawSlope) - reposeRatio)
              : 0;

          if (!mVec.active && excessSlope === 0 && Math.abs(vel[i] ?? 0) < 6) {
            vel[i] = 0;
            faceFlux[i] = 0;
            continue;
          }

          const slopeAccelG =
            -Math.max(0.08, Math.abs(gY)) *
            Math.max(-slopeCap, Math.min(slopeCap, excessSlope * slopeFactor));
          const driveGx = tiltDriveX + slopeAccelG;
          const curU = vel[i] ?? 0;
          const netAccelMs2 = computeCoulombSlipAccelMs2(driveGx, gY, 0, fric, Math.sign(curU));

          let nextU: number;
          if (netAccelMs2 === 0 && Math.abs(curU) < 5) {
            nextU = 0;
          } else {
            nextU = (curU + netAccelMs2 * pxPerM * subDt) * damp;
            // Hard Coulomb stick-stop on sign reversal or sub-threshold idle creep
            if (
              (curU !== 0 && nextU * curU <= 0 && Math.abs(driveGx) <= holdLimitG) ||
              (Math.abs(nextU) < 3.5 && Math.abs(driveGx) <= holdLimitG)
            ) {
              nextU = 0;
            }
          }
          nextU = Math.max(-maxU, Math.min(maxU, nextU));
          vel[i] = nextU;

          if (Math.abs(nextU) < 1e-3) {
            faceFlux[i] = 0;
          } else {
            const upwindH = nextU >= 0 ? hL : hR;
            const limitInflow = nextU >= 0 ? Math.max(0, maxCapPx - hR) : Math.max(0, maxCapPx - hL);
            const rawF = (upwindH * nextU * subDt) / BIN_W;
            faceFlux[i] =
              rawF >= 0
                ? Math.min(rawF, hL * 0.42, limitInflow)
                : -Math.min(-rawF, hR * 0.42, limitInflow);
          }
        }

        // Clamp total outgoing flux per cell so simultaneous neighbors cannot over-drain a cell
        for (let i = 0; i < nBins; i++) {
          const curH = bins[i] ?? 0;
          const outRight = i < nBins - 1 ? Math.max(0, faceFlux[i] ?? 0) : 0;
          const outLeft = i > 0 ? Math.max(0, -(faceFlux[i - 1] ?? 0)) : 0;
          const totalOut = outRight + outLeft;
          const maxAllow = curH * 0.42;
          if (totalOut > maxAllow && totalOut > 1e-5) {
            const scale = maxAllow / totalOut;
            if (i < nBins - 1 && (faceFlux[i] ?? 0) > 0) faceFlux[i] = (faceFlux[i] ?? 0) * scale;
            if (i > 0 && (faceFlux[i - 1] ?? 0) < 0) faceFlux[i - 1] = (faceFlux[i - 1] ?? 0) * scale;
          }
        }

        // Pass 2: simultaneous conservative height update
        for (let i = 0; i < nBins; i++) {
          const inLeft = i > 0 ? (faceFlux[i - 1] ?? 0) : 0;
          const outRight = i < nBins - 1 ? (faceFlux[i] ?? 0) : 0;
          bins[i] = Math.max(0, Math.min(maxCapPx, (bins[i] ?? 0) + inLeft - outRight));
        }
      }
    };

    const snowFric = computeMaterialFriction({
      material: 'snow',
      tempC,
      rhPct: this.humidityPct,
      lwc: this.snowLwc,
      densityKgM3: this.snowDensityKgM3,
      crustStrength: tempC < -1 && this.snowLwc > 0.01 ? 0.45 : 0.12,
      wetness: Math.min(1, this.snowLwc * 8),
    });
    const snowReposeRatio = Math.max(0.55, snowFric.muStatic * 1.45 + Math.min(0.45, this.snowLwc * 1.2));
    const snowReposeSlope = BIN_W * snowReposeRatio;
    const snowTiltExceedsStatic =
      mVec.active && Math.abs(computeCoulombSlipAccelMs2(gX + iX * 1.1, gY, 0, snowFric, 0)) > 0.05;
    const snowTiltBias = snowTiltExceedsStatic
      ? Math.tan(Math.max(-1.1, Math.min(1.1, gAngle))) * BIN_W * 0.35 + iX * 1.8
      : 0;
    stepGranularPiles(this.snowBins, this.snowU, snowFric, 4, snowReposeRatio, 0.25, 96, 5.5, 9.0, 210, 0.44, 1.2);

    const leafFric = computeMaterialFriction({
      material: 'leaves',
      tempC,
      rhPct: this.humidityPct,
      wetness: this.humidityPct >= 80 ? 0.72 : 0.14,
    });
    const leafReposeRatio = Math.max(0.65, leafFric.muStatic * 1.65);
    const leafReposeSlope = BIN_W * leafReposeRatio;
    const leafTiltExceedsStatic =
      mVec.active && Math.abs(computeCoulombSlipAccelMs2(gX + iX * 1.1, gY, 0, leafFric, 0)) > 0.05;
    const leafTiltBias = leafTiltExceedsStatic
      ? Math.tan(Math.max(-1.1, Math.min(1.1, gAngle))) * BIN_W * 0.28 + iX * 1.4
      : 0;
    stepGranularPiles(this.leafBins, this.leafU, leafFric, 2, leafReposeRatio, 0.2, 42, 9.5, 12.0, 115, 0.42, 0.9);

    // Break loose settled individual leaves when tilt exceeds weather leaf grip
    if (mVec.active && this.leaves.length > 0) {
      const leafBreakAccel = Math.abs(computeCoulombSlipAccelMs2(gX, gY, iX, leafFric, 0));
      if (leafBreakAccel > 0.25) {
        for (let i = 0; i < this.leaves.length; i++) {
          const lf = this.leaves[i]!;
          if (lf.settled && Math.random() < dt * Math.min(6, 1.5 + leafBreakAccel * 0.9)) {
            lf.settled = false;
            lf.vx = gX * 120 + iX * 180 + (Math.random() - 0.5) * 40;
            lf.vy = gY * 40 - 15;
            lf.rotSpeed = (Math.random() - 0.5) * 6;
          }
        }
      }
    }

    // Slide loose ice chunks/stones across basin surface according to wet/dry ice friction
    if (mVec.active && this.iceStones.length > 0) {
      const iceFric = computeMaterialFriction({
        material: 'ice',
        tempC,
        rhPct: this.humidityPct,
        wetness: this.humidityPct >= 82 ? 0.35 : 0.08,
      });
      for (let i = 0; i < this.iceStones.length; i++) {
        const st = this.iceStones[i]!;
        const v = st.vx ?? 0;
        const accelMs2 = computeCoulombSlipAccelMs2(gX, gY, iX, iceFric, Math.sign(v));
        if (accelMs2 === 0 && Math.abs(v) < 3) {
          st.vx = 0;
        } else {
          const nextVx = Math.max(-360, Math.min(360, (v + accelMs2 * pxPerM * dt) * Math.exp(-dt * 1.4)));
          st.vx = nextVx;
          st.x += nextVx * dt;
          st.rot += (nextVx / Math.max(4, st.r)) * dt * 0.5;
          if (st.x < 6) {
            st.x = 6;
            st.vx = Math.abs(nextVx) * 0.25;
          } else if (st.x > this.width - 6) {
            st.x = this.width - 6;
            st.vx = -Math.abs(nextVx) * 0.25;
          }
        }
      }
    }

    // 3. Mist/fog Boussinesq baroclinic gravity current drift across basin bins (2 substeps)
    const mistIX = Math.abs(iX) > 0.10 ? iX : 0;
    if (mVec.active && Math.abs(gX + mistIX * 0.6) > 0.06) {
      const mistDrift = (gX + mistIX * 0.6) * Math.min(0.45, dt * 6.5);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < nBins - 1; i++) {
          const a = this.mistDensity[i] ?? 0;
          const b = this.mistDensity[i + 1] ?? 0;
          if (a <= 0 && b <= 0) continue;
          const flow = (a - b + mistDrift * 0.8) * Math.min(0.32, dt * 4.5);
          const clamped = flow > 0 ? Math.min(flow, a * 0.4, 1 - b) : -Math.min(-flow, b * 0.4, 1 - a);
          this.mistDensity[i] = Math.max(0, Math.min(1, a - clamped));
          this.mistDensity[i + 1] = Math.max(0, Math.min(1, b + clamped));
        }
      }
    }

    // 4. 3-substep 1D Saint-Venant Shallow-Water momentum & conservative flux solver for basin water
    const waterFric = computeMaterialFriction({
      material: 'water',
      tempC,
      rhPct: this.humidityPct,
    });
    const viscScale = waterFric.viscosityPas / 0.0012;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const wSubDt = dt / 3;
    const wCflMax = (0.46 * BIN_W) / Math.max(0.002, wSubDt);
    const gVertEff = Math.max(45, Math.max(0.10, gY) * 760);
    const latAccel = (gX + iX * 1.15) * 760;
    this.waterU[nBins - 1] = 0;
    for (let step = 0; step < 3; step++) {
      for (let i = 0; i < nBins - 1; i++) {
        const hL = this.waterH[i] ?? 0;
        const hR = this.waterH[i + 1] ?? 0;
        const hFace = 0.5 * (hL + hR);
        if (hFace <= 0.05) {
          this.waterU[i] = 0;
          continue;
        }
        const gradP = -gVertEff * ((hR - hL) / BIN_W);
        const waveBounce = mVec.active && Math.abs(iY) > 0.15 ? Math.sin(i * 0.35 + nowMs * 0.015) * iY * 55 : 0;
        const damp = Math.exp(-wSubDt * (1.2 + viscScale * (1.0 + 8 / Math.max(2.5, hFace))));
        const nextU = ((this.waterU[i] ?? 0) + (gradP + latAccel + waveBounce) * wSubDt) * damp;
        this.waterU[i] = Math.max(-wCflMax, Math.min(wCflMax, nextU));
      }
      for (let i = 0; i < nBins - 1; i++) {
        const u = this.waterU[i] ?? 0;
        if (Math.abs(u) < 1e-4) continue;
        const hL = this.waterH[i] ?? 0;
        const hR = this.waterH[i + 1] ?? 0;
        const rawFlux = ((u >= 0 ? hL : hR) * u * wSubDt) / BIN_W;
        const flux =
          rawFlux > 0
            ? Math.min(rawFlux, hL * 0.48, Math.max(0, maxCapPx - hR))
            : -Math.min(-rawFlux, hR * 0.48, Math.max(0, maxCapPx - hL));
        this.waterH[i] = Math.max(0, hL - flux);
        this.waterH[i + 1] = Math.max(0, hR + flux);
      }
    }

    // Accelerometer dynamic agitation, inverted spill-out, & shake ejection
    if (activeMotion && !this.clearing) {
      const shake = mVec.shakeG;

      // Inverted basin (phone upside-down gy < -0.25): contents spill out toward true down (screen top)
      if (gY < -0.25) {
        const spillRate = Math.min(0.45, dt * Math.abs(gY) * 1.4);
        for (let i = 0; i < this.binsCount; i += 3) {
          if (mode === 'snow' && (this.snowBins[i] ?? 0) > 2 && this.particles.length < 280) {
            const d = this.snowBins[i]!;
            const drop = Math.min(d, Math.max(0.4, d * spillRate));
            this.snowBins[i] = d - drop;
            this.particles.push({
              x: i * BIN_W,
              y: this.height - d * 0.5,
              vx: gX * 140 + (Math.random() - 0.5) * 40,
              vy: gY * 140 - 15,
              r: 1.6 + Math.random() * 1.8,
              age: 0,
              maxAge: 0.9,
              kind: 'snow',
              rot: 0,
              rotSpeed: 0,
              iceBlue: Math.random() > 0.5,
            });
          } else if (mode === 'water' && (this.waterH[i] ?? 0) > 2 && this.particles.length < 280) {
            const d = this.waterH[i]!;
            const drop = Math.min(d, Math.max(0.4, d * spillRate));
            this.waterH[i] = d - drop;
            this.particles.push({
              x: i * BIN_W,
              y: this.height - d * 0.6,
              vx: gX * 150 + (Math.random() - 0.5) * 45,
              vy: gY * 150 - 20,
              r: 1.5 + Math.random() * 1.3,
              age: 0,
              maxAge: 0.75,
              kind: 'spray',
              rot: 0,
              rotSpeed: 0,
              iceBlue: true,
            });
          }
        }
        if (mode === 'leaves') {
          for (let i = 0; i < this.leaves.length; i++) {
            const lf = this.leaves[i]!;
            if (lf.settled) {
              lf.settled = false;
              lf.vx = gX * 160 + (Math.random() - 0.5) * 60;
              lf.vy = gY * 140;
              lf.rotSpeed = (Math.random() - 0.5) * 8;
            }
          }
        }
      }

      if (shake > 0.65 || Math.abs(iX) > 0.55) {
        if (mode === 'snow' && Math.random() < Math.min(0.85, shake * 0.7) && this.particles.length < 280) {
          const idx = Math.floor(Math.random() * this.binsCount);
          const d = this.snowBins[idx] ?? 0;
          if (d > 4) {
            this.snowBins[idx] = Math.max(0, d - 0.65);
            this.particles.push({
              x: idx * BIN_W,
              y: this.height - d,
              vx: gX * 140 + iX * 220 + (Math.random() - 0.5) * 90,
              vy: gY * -55 - Math.random() * 85 - shake * 40,
              r: 1.5 + Math.random() * 2.1,
              age: 0,
              maxAge: 0.75,
              kind: 'snow',
              rot: 0,
              rotSpeed: 0,
              iceBlue: Math.random() > 0.55,
            });
          }
        } else if (mode === 'water' && shake > 0.75 && this.particles.length < 280) {
          const idx = Math.floor(Math.random() * this.binsCount);
          const d = this.waterH[idx] ?? 0;
          if (d > 4) {
            this.particles.push({
              x: idx * BIN_W,
              y: this.height - d,
              vx: gX * 120 + iX * 190 + (Math.random() - 0.5) * 110,
              vy: -75 - shake * 65 - Math.random() * 55,
              r: 1.4 + Math.random() * 1.4,
              age: 0,
              maxAge: 0.55,
              kind: 'bubble',
              rot: 0,
              rotSpeed: 0,
              iceBlue: true,
            });
          }
        } else if (mode === 'ice' && shake > 1.2 && Math.random() < dt * 3.5) {
          const rx = 24 + Math.random() * Math.max(40, this.width - 48);
          const idx = Math.min(this.binsCount - 1, Math.floor(rx / BIN_W));
          const d = this.iceBins[idx] ?? 0;
          if (d > 3) {
            this.addCrackAt(rx, Math.max(14, this.height - d * 0.65));
          }
        } else if (mode === 'leaves' && shake > 0.55) {
          for (let i = 0; i < this.leaves.length; i++) {
            const lf = this.leaves[i]!;
            if (lf.settled && Math.random() < dt * 2.4) {
              lf.settled = false;
              lf.vx = gX * 220 + iX * 340 + (Math.random() - 0.5) * 90;
              lf.vy = -50 - shake * 75 - Math.random() * 45;
              lf.rotSpeed = (Math.random() - 0.5) * 10;
              lf.pitchSpeed = (Math.random() - 0.5) * 11;
            }
          }
        }
      }
    }

    // Displace snow/leaves gently around submerged controls without forming sharp vertical geysers
    if (this.controlCutouts.length > 0 && !this.clearing && (mode === 'snow' || mode === 'leaves')) {
      const bins = mode === 'snow' ? this.snowBins : this.leafBins;
      const modeTarget = mode === 'snow' ? maxSnow : maxLeavesH;
      const shoulderCap = Math.min(maxCapPx, modeTarget * 1.04 + 6);
      const isBinCovered = (bIdx: number): boolean => {
        const bx = (bIdx + 0.5) * BIN_W;
        for (const c of this.controlCutouts) {
          if (bx >= c.x - 1 && bx <= c.x + c.width + 1) {
            const surfY = this.height - (bins[bIdx] ?? 0);
            if (surfY < c.y + c.height - 2 && surfY > c.y - 16) return true;
          }
        }
        return false;
      };

      for (const c of this.controlCutouts) {
        const leftBin = Math.max(2, Math.min(this.binsCount - 3, Math.floor(c.x / BIN_W)));
        const rightBin = Math.max(leftBin, Math.min(this.binsCount - 3, Math.ceil((c.x + c.width) / BIN_W)));
        const coverDepthReq = Math.max(6, this.height - (c.y + c.height * 0.65));
        let displaced = 0;
        for (let b = leftBin; b <= rightBin; b++) {
          const cur = bins[b] ?? 0;
          if (cur > coverDepthReq) {
            const take = (cur - coverDepthReq) * Math.min(0.12, dt * 1.1);
            displaced += take;
            bins[b] = cur - take * 0.25;
          }
        }
        if (displaced > 0.04) {
          const perFlank = Math.min(0.65, displaced * 0.045);
          for (let k = 1; k <= 4; k++) {
            const w = (5 - k) / 10;
            const lb = leftBin - k;
            const rb = rightBin + k;
            if (lb >= 0 && !isBinCovered(lb) && (bins[lb] ?? 0) < shoulderCap) {
              bins[lb] = Math.min(shoulderCap, (bins[lb] ?? 0) + perFlank * w);
            }
            if (rb < this.binsCount && !isBinCovered(rb) && (bins[rb] ?? 0) < shoulderCap) {
              bins[rb] = Math.min(shoulderCap, (bins[rb] ?? 0) + perFlank * w);
            }
          }
        }
      }
    }

    // Viscoplastic SWE-conserving snow compaction runs across all accumulated snow (live or seeded)
    if (!this.clearing) {
      let snowSum = 0;
      for (let i = 0; i < this.binsCount; i++) snowSum += this.snowBins[i] ?? 0;
      const avgSnow = snowSum / Math.max(1, this.binsCount);
      if (avgSnow > 6) {
        this.snowLwc =
          tempC > 0
            ? Math.min(0.12, this.snowLwc + dt * 0.008 * Math.min(1, tempC / 8))
            : Math.max(0, this.snowLwc - dt * 0.012);
        const comp = stepSnowCompaction({
          depthPx: avgSnow,
          densityKgM3: this.snowDensityKgM3,
          tempC,
          lwc: this.snowLwc,
          windMph: this.windMph,
          dt,
          timeAcceleration: 120,
        });
        this.snowDensityKgM3 = comp.nextDensityKgM3;
        if (comp.compactionRatio < 0.999999) {
          for (let i = 0; i < this.binsCount; i++) {
            this.snowBins[i] = Math.min(maxCapPx, (this.snowBins[i] ?? 0) * comp.compactionRatio);
          }
        }
      } else {
        this.snowDensityKgM3 = 105;
        this.snowLwc = 0;
      }

      // Simultaneous multi-pass angle-of-repose relaxation prevents sharp single-bin spikes
      // on both snow and leaf mounds without bypassing static Coulomb friction under gentle tilt.
      const relaxRepose = (bins: Float32Array<ArrayBuffer>, maxSlope: number, bias: number): void => {
        const pairMove = new Float32Array(Math.max(0, this.binsCount - 1));
        for (let pass = 0; pass < 3; pass++) {
          for (let i = 0; i < this.binsCount - 1; i++) {
            const a = bins[i] ?? 0;
            const b = bins[i + 1] ?? 0;
            if (a <= 0 && b <= 0) {
              pairMove[i] = 0;
              continue;
            }
            const diff = a - b + bias;
            if (Math.abs(diff) <= maxSlope) {
              pairMove[i] = 0;
              continue;
            }
            const excess = (Math.abs(diff) - maxSlope) * 0.36;
            pairMove[i] =
              diff > 0
                ? Math.min(excess, a * 0.35, Math.max(0, maxCapPx - b))
                : -Math.min(excess, b * 0.35, Math.max(0, maxCapPx - a));
          }
          for (let i = 0; i < this.binsCount; i++) {
            const leftIn = i > 0 ? (pairMove[i - 1] ?? 0) : 0;
            const rightOut = i < this.binsCount - 1 ? (pairMove[i] ?? 0) : 0;
            bins[i] = Math.max(0, Math.min(maxCapPx, (bins[i] ?? 0) + leftIn - rightOut));
          }
        }
      };
      relaxRepose(this.snowBins, snowReposeSlope, snowTiltBias);
      relaxRepose(this.leafBins, leafReposeSlope, leafTiltBias);
    }

    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const lf = this.leaves[i]!;
      if (!lf.settled) {
        lf.vy += (gY + iY) * 150 * dt;
        lf.vx += (Math.sin(nowMs * 0.004 + i) * 28 + (gX + iX) * 150) * dt;
        lf.x += lf.vx * dt;
        lf.y += lf.vy * dt;
        lf.rot += lf.rotSpeed * dt;
        lf.pitch += (lf.pitchSpeed || 3.4) * dt;
        const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(lf.x / BIN_W)));
        const pileH = this.leafBins[bin] ?? 0;
        const settleFloor = Math.max(12, this.height - Math.max(6, pileH * (0.35 + Math.random() * 0.65)));
        if (lf.y >= settleFloor && lf.vy > 0 && gY >= -0.1) {
          if (lf.x > this.width + 20 || lf.x < -30 || (this.clearing && this.clearMode === 'leaves')) {
            this.leaves.splice(i, 1);
            continue;
          }
          lf.y = settleFloor;
          lf.vx = 0;
          lf.vy = 0;
          lf.rotSpeed = 0;
          lf.pitchSpeed = 0;
          lf.settled = true;
        } else if (lf.x > this.width + 60 || lf.x < -60 || lf.y < -40) {
          this.leaves.splice(i, 1);
        }
      }
    }

    if (this.clearing) {
      this.clearElapsed += dt;
      this.stepClearingAnimation(dt);
      if (this.clearElapsed >= this.clearDuration) {
        if (this.clearMode === 'snow') {
          this.snowBins.fill(0);
          this.snowU.fill(0);
        } else if (this.clearMode === 'water') {
          this.waterH.fill(0);
          this.waterU.fill(0);
          this.waterV.fill(0);
        } else if (this.clearMode === 'ice') {
          this.iceBins.fill(0);
          this.iceStones = [];
          this.iceCracks = [];
        } else if (this.clearMode === 'leaves') {
          this.leafBins.fill(0);
          this.leafU.fill(0);
          this.leaves = [];
        } else if (this.clearMode === 'mist') {
          this.mistDensity.fill(0);
        }
        this.clearing = false;
        this.manualOverrideMode = null;
        this.clearedGlowTimer = 2.0;
        this.autoClearCooldown = this.autoClear.cooldownSec;
        this.fullDwellElapsed = 0;
        if (this.clearMode === 'water') this.drainLedsGreen = 3.0;
        this.emitHud(true);
      }
    } else if (this.autoClear.enabled && this.autoClearCooldown <= 0 && this.hasAccumulatedContent()) {
      if (this.getCapacityFillPct() >= this.autoClear.fullThresholdPct) {
        this.fullDwellElapsed += dt;
        if (this.fullDwellElapsed >= this.autoClear.fullDwellSec) {
          this.fullDwellElapsed = 0;
          if (this.reducedMotion) {
            this.clearInstantReducedMotion();
          } else {
            this.triggerClear();
          }
        }
      } else {
        this.fullDwellElapsed = Math.max(0, this.fullDwellElapsed - dt);
      }
    } else {
      this.fullDwellElapsed = 0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'steam') {
        p.vx -= gX * 18 * dt;
        p.vy -= gY * 18 * dt;
        p.vx *= 0.98;
        p.r += dt * 7;
      } else if (p.kind === 'bubble') {
        p.vx = -gX * 26;
        p.vy = -gY * 26;
      } else {
        const gp = p.kind === 'salt' ? 420 : 310;
        p.vx += ((gX + iX) * gp + this.windMph * 0.4) * dt;
        p.vy += (gY + iY) * gp * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotSpeed * dt;
      if (p.kind === 'shard' && p.y > this.height - 2) {
        p.y = this.height - 2;
        p.vy = -Math.abs(p.vy) * 0.35;
      }
    }

    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i]!;
      s.age += dt;
      if (s.age >= s.maxAge) this.splashes.splice(i, 1);
    }

    this.emitHud(false);
  }

  private getRigX(startPhase: number, endPhase: number): number {
    const t = Math.min(1, Math.max(0, (this.clearElapsed - startPhase) / (endPhase - startPhase)));
    return -180 + t * (this.width + 380);
  }

  private stepClearingAnimation(dt: number): void {
    const e = this.clearElapsed;
    const dur = Math.max(0.5, this.clearDuration);
    const midStart = dur * 0.12;
    const midEnd = dur * 0.88;
    const W = this.width;
    const H = this.height;
    const id = this.activeMethodId;

    if (this.clearMode === 'snow') {
      if (id === 'snow_hydronic_melt' || id === 'snow_solar_thaw' || id === 'snow_chinook_foehn') {
        const meltRate = dt * Math.max(38, this.clearStartMaxDepth * 0.42);
        for (let i = 0; i < this.binsCount; i++) {
          this.snowBins[i] = Math.max(0, (this.snowBins[i] ?? 0) - meltRate);
        }
        if (Math.random() < 0.72 && this.particles.length < 260) {
          const rx = Math.random() * W;
          this.particles.push({
            x: rx,
            y: H - Math.min(H * 0.6, this.clearStartMaxDepth * 0.4),
            vx: id === 'snow_chinook_foehn' ? 130 + Math.random() * 90 : (Math.random() - 0.5) * 24,
            vy: id === 'snow_chinook_foehn' ? -(20 + Math.random() * 35) : -(32 + Math.random() * 28),
            r: id === 'snow_chinook_foehn' ? 1.8 + Math.random() * 2 : 4 + Math.random() * 4,
            age: 0,
            maxAge: 0.9,
            kind: id === 'snow_chinook_foehn' ? 'snow' : 'steam',
            rot: 0,
            rotSpeed: 0,
            iceBlue: id === 'snow_chinook_foehn',
          });
        }
        return;
      }

      if (e >= 0.15 && e <= midStart && Math.random() < 0.45 && this.particles.length < 260) {
        this.particles.push({
          x: 18,
          y: H - 62,
          vx: 15 + Math.random() * 20,
          vy: -38 - Math.random() * 18,
          r: 3.5 + Math.random() * 2.5,
          age: 0,
          maxAge: 0.9,
          kind: 'steam',
          rot: 0,
          rotSpeed: 0,
          iceBlue: false,
        });
      }
      if (e >= midStart && e <= midEnd) {
        const truckX = this.getRigX(midStart, midEnd);
        const bladeFrontX = truckX + 128;
        const binCutEnd = Math.min(this.binsCount - 1, Math.floor(bladeFrontX / BIN_W));
        const binCutStart = Math.max(0, binCutEnd - 6);
        let displaced = 0;
        for (let i = 0; i <= binCutStart; i++) {
          this.snowBins[i] = 0;
        }
        for (let i = binCutStart; i <= binCutEnd; i++) {
          const depth = this.snowBins[i] ?? 0;
          if (depth > 0.2) {
            displaced += depth;
            this.snowBins[i] = 0;
          }
        }
        const isMelter = id === 'snow_trecan_melter';
        const isBlower = id === 'snow_oshkosh_h_blower';
        if (!isMelter && !isBlower) {
          for (let k = 1; k <= 4; k++) {
            const idx = binCutEnd + k;
            if (idx < this.binsCount && displaced > 0.5) {
              const waveCap = Math.min(Math.max(48, H - 12), this.getModeTargetPx('snow') * 1.12);
              this.snowBins[idx] = Math.min(waveCap, (this.snowBins[idx] ?? 0) + displaced * (0.045 / k));
            }
          }
        }
        const burstN = isBlower ? 9 : displaced > 1 ? 6 : 2;
        if (bladeFrontX > 0 && bladeFrontX < W + 40) {
          const plumeSpan = Math.max(24, Math.min(H * 0.65, displaced * 0.45));
          for (let k = 0; k < burstN; k++) {
            if (this.particles.length < 320) {
              this.particles.push({
                x: bladeFrontX - Math.random() * 12,
                y: isMelter ? H - 24 : isBlower ? H - 62 : H - 10 - Math.random() * plumeSpan,
                vx: isBlower ? 155 + Math.random() * 140 : isMelter ? (Math.random() - 0.5) * 40 : 95 + Math.random() * 125,
                vy: isBlower
                  ? -(185 + Math.random() * 140)
                  : isMelter
                    ? -(45 + Math.random() * 40)
                    : -(95 + Math.random() * 135 + Math.min(90, displaced * 0.65)),
                r: isMelter ? 4.5 + Math.random() * 3.5 : 1.6 + Math.random() * 2.5,
                age: 0,
                maxAge: isMelter ? 1.0 : 0.85 + Math.random() * 0.45,
                kind: isMelter ? 'steam' : 'snow',
                rot: 0,
                rotSpeed: 0,
                iceBlue: Math.random() > 0.45,
              });
            }
          }
        }
        const spreaderX = truckX - 10;
        if (!isMelter && spreaderX > 0 && spreaderX < W && Math.random() < 0.85 && this.particles.length < 320) {
          this.particles.push({
            x: spreaderX,
            y: H - 16,
            vx: -(40 + Math.random() * 75),
            vy: -(35 + Math.random() * 45),
            r: 1.1 + Math.random() * 1.1,
            age: 0,
            maxAge: 0.55,
            kind: 'salt',
            rot: 0,
            rotSpeed: 0,
            iceBlue: false,
          });
        }
      }
    } else if (this.clearMode === 'water') {
      const drains =
        id === 'water_whirlpool_sink'
          ? [0.3 * this.binsCount, 0.72 * this.binsCount]
          : id === 'water_floodgate_sluice'
            ? [0.95 * this.binsCount]
            : [0.22 * this.binsCount, 0.5 * this.binsCount, 0.78 * this.binsCount];

      const rigX = this.getRigX(midStart, midEnd);
      const isVehicleWater =
        id === 'water_vactor_2100i' || id === 'water_freightliner_vaccon' || id === 'water_squeegee_tractor' || id === 'water_aqua_dam';

      if (e >= 0.35 && e < 0.75 && !isVehicleWater) {
        for (const dBin of drains) {
          if (Math.random() < 0.45 && this.particles.length < 220) {
            this.particles.push({
              x: dBin * BIN_W + (Math.random() - 0.5) * 14,
              y: H - 4,
              vx: (Math.random() - 0.5) * 16,
              vy: -30,
              r: 1.4 + Math.random() * 1.2,
              age: 0,
              maxAge: 0.45,
              kind: 'bubble',
              rot: 0,
              rotSpeed: 0,
              iceBlue: true,
            });
          }
        }
      }

      if (e >= midStart) {
        const suctionRate = dt * Math.max(26, (Math.max(40, this.clearStartMaxDepth) / 2.65) * 1.3);
        const hoseBin = Math.min(this.binsCount - 1, Math.max(0, Math.floor((rigX + 128) / BIN_W)));
        for (let i = 0; i < this.binsCount; i++) {
          let funnelWeight: number;
          let nearVortex: boolean;
          if (isVehicleWater) {
            const dist = Math.abs(i - hoseBin);
            funnelWeight = i <= hoseBin ? 1.45 : 0.4 + Math.exp(-dist / 12) * 1.2;
            nearVortex = dist < 6;
          } else {
            let nearestDist = 9999;
            for (const dBin of drains) {
              const dist = Math.abs(i - dBin);
              if (dist < nearestDist) nearestDist = dist;
            }
            funnelWeight = 0.65 + Math.exp(-nearestDist / 16) * 1.45;
            nearVortex = nearestDist < 5;
          }
          this.waterH[i] = Math.max(0, (this.waterH[i] ?? 0) - suctionRate * funnelWeight);
          if (nearVortex && (this.waterH[i] ?? 0) > 1.5) {
            this.waterV[i] = (this.waterV[i] ?? 0) + Math.sin(e * 28 + i) * 42 * dt;
          }
        }
      }
    } else if (this.clearMode === 'ice') {
      const rigX = this.getRigX(midStart, midEnd);
      const drumX = rigX + 118;
      const fullWidthIce = id === 'ice_brine_sprinklers' || id === 'ice_solar_melt';
      const meltRate = dt * Math.max(46, this.clearStartMaxDepth * (fullWidthIce ? 0.48 : 1.55));
      const drumBin = fullWidthIce
        ? this.binsCount - 1
        : Math.min(this.binsCount - 1, Math.max(0, Math.floor(drumX / BIN_W)));

      for (let i = 0; i <= drumBin; i++) {
        if ((this.iceBins[i] ?? 0) > 0) {
          this.iceBins[i] = Math.max(0, (this.iceBins[i] ?? 0) - meltRate);
        }
      }
      for (let s = this.iceStones.length - 1; s >= 0; s--) {
        const hit = fullWidthIce ? Math.random() < dt * 2.4 : this.iceStones[s]!.x <= drumX;
        if (hit) {
          const st = this.iceStones.splice(s, 1)[0]!;
          if (this.particles.length < 260) {
            this.particles.push({
              x: st.x,
              y: st.y,
              vx: (Math.random() - 0.2) * 120,
              vy: -(80 + Math.random() * 110),
              r: st.r,
              age: 0,
              maxAge: 0.75,
              kind: 'shard',
              rot: st.rot,
              rotSpeed: 8,
              iceBlue: true,
            });
          }
        }
      }
      if (!fullWidthIce && drumX > 0 && drumX < W && Math.random() < 0.3) {
        this.addCrackAt(drumX + 14, H - 8);
      }
      const heaterX = fullWidthIce ? Math.random() * W : rigX + 54;
      if (heaterX > 0 && heaterX < W && Math.random() < 0.75 && this.particles.length < 280) {
        this.particles.push({
          x: heaterX + (Math.random() - 0.5) * 26,
          y: H - 6,
          vx: -20 + Math.random() * 40,
          vy: -(38 + Math.random() * 42),
          r: 4 + Math.random() * 4,
          age: 0,
          maxAge: 1.05,
          kind: 'steam',
          rot: 0,
          rotSpeed: 0,
          iceBlue: false,
        });
      }
      if (e > dur * 0.78) this.iceCracks = [];
    } else if (this.clearMode === 'leaves' || this.clearMode === 'mist') {
      const cartX = this.getRigX(midStart, midEnd);
      const isDustDevil = id === 'leaves_dust_devil';
      const isGust = id === 'leaves_crosswind_gust';
      const isFullWidthMist =
        this.clearMode === 'mist' && id !== 'mist_freightliner_fan';

      for (let i = 0; i < this.leaves.length; i++) {
        const lf = this.leaves[i]!;
        if (isDustDevil) {
          const vortexX = cartX + 75;
          if (Math.abs(lf.x - vortexX) < 130) {
            lf.settled = false;
            lf.vx = Math.cos(e * 12 + i) * 165;
            lf.vy = -(120 + Math.random() * 110);
            lf.rotSpeed = (Math.random() - 0.5) * 18;
            lf.pitchSpeed = 14;
          }
        } else if (isGust || (lf.x >= cartX - 24 && lf.x <= cartX + 280)) {
          lf.settled = false;
          lf.vx = (isGust ? 320 : 230) + Math.random() * 150;
          lf.vy = -(75 + Math.sin(lf.x * 0.08) * 65 + Math.random() * 60);
          lf.rotSpeed = (Math.random() - 0.5) * 14;
          lf.pitchSpeed = (Math.random() - 0.5) * 12;
        }
      }
      if (id === 'leaves_compost_hearth' && cartX + 60 > 0 && cartX + 60 < W && Math.random() < 0.7) {
        this.particles.push({
          x: cartX + 70 + (Math.random() - 0.5) * 28,
          y: H - 10,
          vx: (Math.random() - 0.5) * 40,
          vy: -(60 + Math.random() * 65),
          r: 1.6 + Math.random() * 1.4,
          age: 0,
          maxAge: 0.7,
          kind: 'salt',
          rot: 0,
          rotSpeed: 0,
          iceBlue: false,
        });
      }

      const clearBin = isGust || isFullWidthMist
        ? this.binsCount - 1
        : Math.min(this.binsCount - 1, Math.max(0, Math.floor((cartX + 165) / BIN_W)));
      const sweepRate = dt * Math.max(92, this.clearStartMaxDepth * (isGust ? 0.52 : 1.9));
      for (let i = 0; i <= clearBin; i++) {
        this.mistDensity[i] = Math.max(0, (this.mistDensity[i] ?? 0) - dt * (isFullWidthMist ? 0.75 : 2.5));
        this.leafBins[i] = Math.max(0, (this.leafBins[i] ?? 0) - sweepRate);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    this.lastIsDark = isDark;
    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.enabled) return;

    const mode = this.effectiveMode();

    ctx.fillStyle = isDark ? 'rgba(15, 28, 21, 0.7)' : 'rgba(20, 36, 26, 0.25)';
    ctx.fillRect(0, H - 3, W, 3);

    const showStormGrates =
      mode === 'water' &&
      (!this.clearing || this.activeMethodId === 'water_vortex_drains' || this.activeMethodId === 'water_whirlpool_sink');
    if (showStormGrates || this.drainLedsGreen > 0) {
      const drains = [0.22 * W, 0.5 * W, 0.78 * W];
      const openAmt =
        this.clearing && this.clearMode === 'water'
          ? Math.min(1, Math.max(0, (this.clearElapsed - 0.25) / 0.45)) *
            (this.clearElapsed > 3.85 ? Math.max(0, 1 - (this.clearElapsed - 3.85) / 0.5) : 1)
          : 0;
      for (const dx of drains) {
        ctx.fillStyle = openAmt > 0.1 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(15, 23, 42, 0.65)';
        ctx.fillRect(dx - 24, H - 6, 48, 6);
        for (let s = -20; s <= 18; s += 8) {
          ctx.fillStyle = '#475569';
          ctx.fillRect(dx + s, H - 5 + openAmt * 2, 5, 3 - openAmt * 1.4);
        }
        ctx.beginPath();
        ctx.arc(dx + 28, H - 4, 2, 0, Math.PI * 2);
        ctx.fillStyle = this.drainLedsGreen > 0 ? '#10b981' : openAmt > 0.1 ? '#f59e0b' : '#64748b';
        ctx.fill();
      }
    }

    if (mode === 'snow' || this.clearing) {
      let anySnow = false;
      for (let i = 0; i < this.binsCount; i++) {
        if ((this.snowBins[i] ?? 0) > 0.35) {
          anySnow = true;
          break;
        }
      }
      if (anySnow) {
        this.renderSnowpack(ctx, isDark);
      }
    }

    if (mode === 'water') {
      this.renderWaterPool(ctx, isDark);
    }

    if (mode === 'ice') {
      this.renderIceSheet(ctx, isDark);
    }

    if (mode === 'leaves' || this.leaves.length > 0 || this.clearing) {
      this.renderLeaves(ctx, isDark);
    }
    if (mode === 'mist') {
      this.renderMistBank(ctx, isDark);
    }
    if (this.controlCutouts.length > 0) {
      this.carveAndWrapControlCutouts(ctx, isDark, mode);
    }
    this.renderLevelGuide(ctx, isDark);

    if (this.clearing) {
      this.renderClearingRig(ctx);
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!;
      const t = p.age / p.maxAge;
      const alpha = Math.max(0, 1 - t);
      if (p.kind === 'snow') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.iceBlue ? `rgba(224,242,254,${(alpha * 0.92).toFixed(3)})` : `rgba(255,255,255,${(alpha * 0.95).toFixed(3)})`;
        ctx.fill();
      } else if (p.kind === 'salt') {
        ctx.fillStyle = `rgba(253,224,71,${(alpha * 0.9).toFixed(3)})`;
        ctx.fillRect(p.x, p.y, p.r * 1.4, p.r * 1.4);
      } else if (p.kind === 'shard') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = `rgba(186,230,253,${(alpha * 0.9).toFixed(3)})`;
        ctx.fillRect(-p.r * 0.6, -p.r * 0.4, p.r * 1.2, p.r * 0.8);
        ctx.restore();
      } else if (p.kind === 'steam') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(241,245,249,${(alpha * 0.34).toFixed(3)})`;
        ctx.fill();
      } else if (p.kind === 'bubble') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(224,242,254,${(alpha * 0.8).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    for (let i = 0; i < this.splashes.length; i++) {
      const sp = this.splashes[i]!;
      const p = sp.age / sp.maxAge;
      const rx = 2 + p * sp.maxR;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, rx, rx * 0.28, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(224,242,254,${((1 - p) * 0.65).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (this.clearedGlowTimer > 0) {
      const a = Math.min(0.28, this.clearedGlowTimer * 0.16);
      const g = ctx.createLinearGradient(0, H - 18, 0, H);
      g.addColorStop(0, 'rgba(212,167,70,0)');
      g.addColorStop(1, `rgba(212,167,70,${a.toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, H - 18, W, 18);
    }
  }

  private renderLevelGuide(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    if (this.clearing) return;
    if (!this.showLevelGuide && this.guideHighlightTimer <= 0) return;

    const target = this.getTargetDepthPx();
    const y = Math.round(this.height - target) + 0.5;
    if (y < 14 || y > this.height - 16) return;

    const boost = Math.min(1, this.guideHighlightTimer / 1.5);
    const alpha = this.showLevelGuide ? Math.max(0.24, boost * 0.72) : boost * 0.72;
    if (alpha <= 0.02) return;

    const accent = this.brand.accentColor || '#38bdf8';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.75)' : 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(this.width, y);
    ctx.stroke();
    ctx.setLineDash([]);

    const actionWord =
      this.effectiveMode() === 'water'
        ? 'DRAIN'
        : this.effectiveMode() === 'ice'
          ? 'DE-ICE'
          : this.effectiveMode() === 'leaves'
            ? 'SWEEP'
            : 'PLOW';
    const label = `${actionWord} LINE ${this.fillLevel.toUpperCase()} (${Math.round(target)}PX)`;
    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(label).width;
    const bw = tw + 14;
    const bh = 16;
    const bx = Math.max(8, this.width - bw - 12);
    const by = Math.max(4, y - bh - 3);
    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(248, 250, 252, 0.9)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect?.(bx, by, bw, bh, 8);
    if (!ctx.roundRect) ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 7, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  private renderSnowpack(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const H = this.height;
    let maxSnow = 0;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < this.binsCount; i++) {
      const d = this.snowBins[i] ?? 0;
      if (d > maxSnow) maxSnow = d;
      pts.push({ x: Math.min(this.width, i * BIN_W), y: H - d });
    }
    pts.push({ x: this.width, y: H - (this.snowBins[this.binsCount - 1] ?? 0) });

    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(pts[0]!.x, pts[0]!.y);
    for (let i = 0; i < pts.length - 1; i++) {
      const cur = pts[i]!;
      const nxt = pts[i + 1]!;
      ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) * 0.5, (cur.y + nxt.y) * 0.5);
    }
    ctx.lineTo(this.width, pts[pts.length - 1]!.y);
    ctx.lineTo(this.width, H);
    ctx.closePath();

    const g = ctx.createLinearGradient(0, H - Math.max(48, maxSnow), 0, H);
    if (this.condition === 'volcanic_ash') {
      g.addColorStop(0, '#94a3b8');
      g.addColorStop(0.55, '#475569');
      g.addColorStop(1, isDark ? '#1e293b' : '#334155');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#e8f3ff');
      g.addColorStop(1, isDark ? '#b8cee6' : '#cfe2f7');
    }
    ctx.fillStyle = g;
    ctx.fill();

    // Subsurface blue drift shadow wave along lower snowbank
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const dep = H - p.y;
      ctx.lineTo(p.x, H - dep * 0.46);
    }
    ctx.lineTo(this.width, H);
    ctx.closePath();
    ctx.fillStyle = isDark ? 'rgba(147, 197, 253, 0.24)' : 'rgba(125, 211, 252, 0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 0; i < pts.length - 1; i++) {
      const cur = pts[i]!;
      const nxt = pts[i + 1]!;
      ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) * 0.5, (cur.y + nxt.y) * 0.5);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  private renderWaterPool(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const W = this.width;
    const H = this.height;
    let maxH = 0;
    for (let i = 0; i < this.binsCount; i++) {
      if ((this.waterH[i] ?? 0) > maxH) maxH = this.waterH[i] ?? 0;
    }
    if (maxH < 0.8) return;

    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < this.binsCount; i++) {
      const x = i * BIN_W;
      const y = H - (this.waterH[i] ?? 0);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H - (this.waterH[this.binsCount - 1] ?? 0));
    ctx.lineTo(W, H);
    ctx.closePath();

    const g = ctx.createLinearGradient(0, H - maxH, 0, H);
    g.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.42)' : 'rgba(14, 165, 233, 0.36)');
    g.addColorStop(0.65, isDark ? 'rgba(14, 116, 144, 0.58)' : 'rgba(2, 132, 199, 0.50)');
    g.addColorStop(1, isDark ? 'rgba(8, 47, 73, 0.72)' : 'rgba(12, 74, 110, 0.62)');
    ctx.fillStyle = g;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < this.binsCount; i++) {
      const x = i * BIN_W;
      const y = H - (this.waterH[i] ?? 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.82)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (
      this.clearing &&
      this.clearMode === 'water' &&
      (this.activeMethodId === 'water_vortex_drains' || this.activeMethodId === 'water_whirlpool_sink') &&
      this.clearElapsed >= 0.7 &&
      this.clearElapsed <= 3.9
    ) {
      const drains = [0.22 * W, 0.5 * W, 0.78 * W];
      for (const dx of drains) {
        const idx = Math.min(this.binsCount - 1, Math.floor(dx / BIN_W));
        const d = this.waterH[idx] ?? 0;
        if (d < 2) continue;
        const surfY = H - d;
        ctx.strokeStyle = 'rgba(255,255,255,0.72)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(dx, surfY + 2, 18, 4, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(dx - 11, surfY + 3);
        ctx.quadraticCurveTo(dx - 3, surfY + d * 0.5, dx - 2, H - 3);
        ctx.moveTo(dx + 11, surfY + 3);
        ctx.quadraticCurveTo(dx + 3, surfY + d * 0.5, dx + 2, H - 3);
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
        ctx.stroke();
      }
    }
  }

  private renderIceSheet(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const H = this.height;
    let maxIce = 0;
    for (let i = 0; i < this.binsCount; i++) {
      if ((this.iceBins[i] ?? 0) > maxIce) maxIce = this.iceBins[i] ?? 0;
    }
    if (maxIce < 0.5 && this.iceStones.length === 0) return;

    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < this.binsCount; i++) {
      ctx.lineTo(i * BIN_W, H - (this.iceBins[i] ?? 0));
    }
    ctx.lineTo(this.width, H - (this.iceBins[this.binsCount - 1] ?? 0));
    ctx.lineTo(this.width, H);
    ctx.closePath();

    const g = ctx.createLinearGradient(0, H - Math.max(24, maxIce), 0, H);
    g.addColorStop(0, isDark ? 'rgba(224,242,254,0.72)' : 'rgba(240,249,255,0.82)');
    g.addColorStop(1, isDark ? 'rgba(125,211,252,0.48)' : 'rgba(147,197,253,0.58)');
    ctx.fillStyle = g;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 0.9;
    for (const cr of this.iceCracks) {
      for (const [x1, y1, x2, y2] of cr.branches) {
        ctx.beginPath();
        ctx.moveTo(cr.x + x1, cr.y + y1);
        ctx.lineTo(cr.x + x2, cr.y + y2);
        ctx.stroke();
      }
    }

    for (const st of this.iceStones) {
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(224,242,254,0.86)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }

  private renderLeaves(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const isPetal = this.season === 'spring';
    const timeSec = performance.now() * 0.001;
    renderLeafMound(ctx, this.leafBins, this.width, this.height, BIN_W, isPetal, isDark, timeSec);

    for (const lf of this.leaves) {
      if (lf.settled) continue;
      drawBotanicalLeaf(ctx, lf.x, lf.y, {
        species: lf.species,
        paletteIdx: lf.colorIdx,
        size: lf.r * 1.15,
        rot: lf.rot,
        pitch: lf.pitch,
        alpha: 0.96,
        isDark,
        shadow: true,
      });
    }
  }

  private renderMistBank(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const H = this.height;
    const bankSpan = Math.max(36, this.getModeTargetPx('mist') * 0.78);
    for (let i = 0; i < this.binsCount; i += 5) {
      const den = this.mistDensity[i] ?? 0;
      if (den < 0.05) continue;
      const x = i * BIN_W;
      const r = Math.min(bankSpan * 0.9, (34 + bankSpan * 0.45) * den);
      const cy = H - Math.min(bankSpan * 0.48, 14 + bankSpan * 0.25);
      const g = ctx.createRadialGradient(x, cy, 2, x, cy, r);
      g.addColorStop(0, isDark ? `rgba(203,213,225,${(den * 0.34).toFixed(3)})` : `rgba(241,245,249,${(den * 0.44).toFixed(3)})`);
      g.addColorStop(1, 'rgba(226,232,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderClearingRig(ctx: CanvasRenderingContext2D): void {
    const e = this.clearElapsed;
    const dur = Math.max(0.5, this.clearDuration);
    const midStart = dur * 0.12;
    const midEnd = dur * 0.88;
    const { primaryColor, accentColor, fleetLabel } = this.brand;
    const rigScale = 1 + Math.min(0.55, this.clearStartMaxDepth / 520);
    const rigX = e < midStart ? -180 + (e / Math.max(0.1, midStart)) * 20 : this.getRigX(midStart, midEnd);

    renderClearingEffect({
      ctx,
      methodId: this.activeMethodId,
      width: this.width,
      height: this.height,
      elapsed: e,
      duration: dur,
      rigX,
      rigScale,
      startMaxDepth: this.clearStartMaxDepth,
      primaryColor,
      accentColor,
      fleetLabel,
      isDark: this.lastIsDark,
    });
  }

  private traceRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, rad);
    } else {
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
  }

  /**
   * Carve overlapping interactive controls cleanly through deep basin snow/water/ice/leaves
   * so buttons and links stay legible and clickable, while rendering drifted side shoulders,
   * corner collars, and frosted rims around them.
   */
  private carveAndWrapControlCutouts(
    ctx: CanvasRenderingContext2D,
    isDark: boolean,
    mode: BasinMode,
  ): void {
    if (mode === 'dry') return;
    const H = this.height;
    const bins =
      mode === 'snow'
        ? this.snowBins
        : mode === 'water'
          ? this.waterH
          : mode === 'ice'
            ? this.iceBins
            : mode === 'leaves'
              ? this.leafBins
              : null;

    for (const c of this.controlCutouts) {
      let localMaxDepth = 0;
      if (bins) {
        const bStart = Math.max(0, Math.floor((c.x - 4) / BIN_W));
        const bEnd = Math.min(this.binsCount - 1, Math.ceil((c.x + c.width + 4) / BIN_W));
        for (let b = bStart; b <= bEnd; b++) {
          const d = bins[b] ?? 0;
          if (d > localMaxDepth) localMaxDepth = d;
        }
      } else {
        // Mist mode uses density bins
        const bStart = Math.max(0, Math.floor(c.x / BIN_W));
        const bEnd = Math.min(this.binsCount - 1, Math.ceil((c.x + c.width) / BIN_W));
        let maxDen = 0;
        for (let b = bStart; b <= bEnd; b++) {
          maxDen = Math.max(maxDen, this.mistDensity[b] ?? 0);
        }
        localMaxDepth = maxDen * Math.max(36, this.getModeTargetPx('mist') * 0.78);
      }

      const surfY = H - localMaxDepth;
      if (surfY >= c.y + c.height - 2) continue;

      const inset = 1.5;
      const cx = c.x + inset;
      const cy = c.y + inset;
      const cw = Math.max(8, c.width - inset * 2);
      const ch = Math.max(8, c.height - inset * 2);
      const r = Math.max(2, c.borderRadius - 1);
      const submergeRatio = Math.max(0, Math.min(1, (c.y + c.height - surfY) / Math.max(12, c.height)));

      // Check whether neighboring controls sit close on the left/right so collars never pile into narrow gaps
      let leftClear = true;
      let rightClear = true;
      for (const other of this.controlCutouts) {
        if (other === c) continue;
        const vertOverlap = other.y < c.y + c.height && other.y + other.height > c.y;
        if (!vertOverlap) continue;
        if (other.x + other.width <= c.x + 2 && c.x - (other.x + other.width) < 16) leftClear = false;
        if (other.x >= c.x + c.width - 2 && other.x - (c.x + c.width) < 16) rightClear = false;
      }

      // 1. Punch an unobstructed rounded cutout for the interactive control surface
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      this.traceRoundedRect(ctx, cx, cy, cw, ch, r);
      ctx.fillStyle = 'rgba(0,0,0,0.94)';
      ctx.fill();
      ctx.restore();

      // 2. Render subtle exterior snow/ice rim & outer corner banking without intruding over button text
      ctx.save();
      if (mode === 'snow') {
        // Subtle lower-rim snow ledge strictly tracing the bottom edge beneath the button
        const sillDrop = Math.min(4.5, 2 + submergeRatio * 2.5);
        ctx.beginPath();
        ctx.moveTo(c.x + Math.min(12, r), c.y + c.height - 0.5);
        ctx.lineTo(c.x + c.width - Math.min(12, r), c.y + c.height - 0.5);
        ctx.quadraticCurveTo(c.x + c.width, c.y + c.height - 0.5, c.x + c.width + (rightClear ? 2.5 : 0), c.y + c.height + sillDrop);
        ctx.quadraticCurveTo(c.x + c.width * 0.5, c.y + c.height + sillDrop * 1.15, c.x - (leftClear ? 2.5 : 0), c.y + c.height + sillDrop);
        ctx.quadraticCurveTo(c.x, c.y + c.height - 0.5, c.x + Math.min(12, r), c.y + c.height - 0.5);
        ctx.closePath();
        ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(219, 234, 254, 0.8)';
        ctx.fill();

        // Perimeter ice crystal rim when snow rises above 30% of the control
        if (submergeRatio > 0.3) {
          this.traceRoundedRect(ctx, c.x - 0.5, c.y - 0.5, c.width + 1, c.height + 1, Math.max(2, c.borderRadius));
          ctx.strokeStyle = `rgba(224, 242, 254, ${(0.32 + submergeRatio * 0.38).toFixed(2)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else if (mode === 'water') {
        const yMeniscus = Math.max(c.y + 2, surfY);
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.78)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(c.x - 4, yMeniscus);
        ctx.quadraticCurveTo(c.x + 2, yMeniscus - 2.5, c.x + 6, yMeniscus + 1);
        ctx.moveTo(c.x + c.width - 6, yMeniscus + 1);
        ctx.quadraticCurveTo(c.x + c.width - 2, yMeniscus - 2.5, c.x + c.width + 4, yMeniscus);
        ctx.stroke();
      } else if (mode === 'ice') {
        this.traceRoundedRect(ctx, c.x - 0.5, c.y - 0.5, c.width + 1, c.height + 1, Math.max(2, c.borderRadius));
        ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.78)' : 'rgba(125, 211, 252, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (mode === 'leaves') {
        ctx.fillStyle = isDark ? 'rgba(180, 83, 9, 0.78)' : 'rgba(217, 119, 6, 0.72)';
        ctx.beginPath();
        ctx.ellipse(c.x + 5, c.y + c.height - 1, 7, 3, -0.3, 0, Math.PI * 2);
        ctx.ellipse(c.x + c.width - 5, c.y + c.height - 1, 7, 3, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
