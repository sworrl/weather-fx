import { computeEvaporationRate, fahrenheitToCelsius } from './atmosphericPhysics';
import type { MotionPhysicsState } from './deviceMotion';
import type { PowerLevel } from './frostGenerator';
import type { Season } from './seasonalTheme';
import { generateTurbulenceSeries1D } from './spectralNoise';
import type { BasinDepositEvent } from './surfacePhysics';
import type { WeatherCondition } from './weatherCatalog';

/**
 * Physically simulated footer precipitation basin with 4 multi-stage
 * user-triggerable clearing rigs.
 *
 * All simulation arrays allocate zero React state during animation frames;
 * HUD telemetry notifies subscribers only when quantized labels change.
 */

export type BasinMode = 'snow' | 'water' | 'ice' | 'leaves' | 'mist' | 'dry';
export type DemoFillKind = 'snow' | 'water' | 'ice' | 'leaves';
export type BasinFillLevel = 'low' | 'mid' | 'high';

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
    case 'sleet':
      return 'snow';
    case 'rain':
    case 'storm':
      return 'water';
    case 'freezing_rain':
    case 'hail':
      return 'ice';
    case 'wind':
      return 'leaves';
    case 'fog':
    case 'freezing_fog':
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
  private waterH: Float32Array<ArrayBuffer> = new Float32Array(200);
  private waterV: Float32Array<ArrayBuffer> = new Float32Array(200);
  private iceBins: Float32Array<ArrayBuffer> = new Float32Array(200);
  private iceStones: IceStone[] = [];
  private iceCracks: IceCrack[] = [];
  private leaves: BasinLeaf[] = [];
  private leafBins: Float32Array<ArrayBuffer> = new Float32Array(200);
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
  private clearElapsed = 0;
  private clearDuration = 4.8;
  private clearStartMaxDepth = 0;
  private clearedGlowTimer = 0;
  private drainLedsGreen = 0;

  private fillLevel: BasinFillLevel = 'low';
  private customMaxDepthPx: number | null = null;
  private showLevelGuide = false;
  private guideHighlightTimer = 0;
  private motion: MotionPhysicsState | null = null;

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
      this.waterH = resample(this.waterH);
      this.waterV = new Float32Array(nextBins);
      this.iceBins = resample(this.iceBins);
      this.leafBins = resample(this.leafBins);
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
        this.leaves.push({
          x,
          y: Math.max(10, H - 4 - Math.random() * Math.max(8, pileH)),
          vx: 0,
          vy: 0,
          r: Math.max(2.6, Math.min(5.2, evt.radius ?? 3.6)),
          rot: (Math.random() - 0.5) * 1.6,
          rotSpeed: 0,
          colorIdx: evt.colorIdx ?? 0,
          isPetal: Boolean(evt.isPetal),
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
          r: 3.4 + Math.random() * 2.8,
          rot: (Math.random() - 0.5) * 2.2,
          rotSpeed: 0,
          colorIdx: idx % 3,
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
          r: 3.4 + Math.random() * 2.8,
          rot: (Math.random() - 0.5) * 2.2,
          rotSpeed: 0,
          colorIdx: k % 3,
          isPetal,
          settled: true,
        });
      }
    }
    this.emitHud(true);
  }

  public triggerClear(): void {
    if (this.clearing) return;
    let mode = this.effectiveMode();
    if (!this.hasAccumulatedContent()) {
      if (mode === 'dry') mode = 'snow';
      this.seedInitialFill(mode, Math.max(2, this.power) as PowerLevel);
    }
    this.clearMode = mode === 'dry' ? 'snow' : mode;
    this.clearStartMaxDepth = Math.max(28, this.getMaxActiveDepthPx(), this.getModeTargetPx(this.clearMode) * 0.5);
    this.clearing = true;
    this.clearElapsed = 0;
    this.clearDuration = this.clearMode === 'water' || this.clearMode === 'leaves' || this.clearMode === 'mist' ? 4.6 : 5.0;
    this.drainLedsGreen = 0;
    this.emitHud(true);
  }

  public clearInstantReducedMotion(): void {
    this.snowBins.fill(0);
    this.waterH.fill(0);
    this.waterV.fill(0);
    this.iceBins.fill(0);
    this.leafBins.fill(0);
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
    } else if (
      mode === 'snow' &&
      this.pointer.speed > 35 &&
      y >= this.height - Math.max(52, (this.snowBins[bin] ?? 0) + 28)
    ) {
      for (let k = Math.max(0, bin - 4); k <= Math.min(this.binsCount - 1, bin + 4); k++) {
        const cur = this.snowBins[k] ?? 0;
        if (cur > 0.5) {
          const factor = 1 - Math.abs(k - bin) / 5;
          const cut = cur * 0.22 * factor;
          this.snowBins[k] = Math.max(0, cur - cut);
          if (Math.random() < 0.35 && this.particles.length < 240) {
            this.particles.push({
              x: k * BIN_W,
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
        }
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

    const labels = this.brand.clearButtonLabels;
    let buttonLabel = labels[mode] ?? 'Dispatch Snowplow';
    if (!labels[mode]) {
      if (mode === 'water') buttonLabel = 'Open Storm Drains';
      else if (mode === 'ice') buttonLabel = 'Run Thermal De-Icer';
      else if (mode === 'leaves' || mode === 'mist') buttonLabel = 'Run Turbine Sweeper';
    }

    let stageLabel = '';
    if (this.clearing) {
      const p = this.clearElapsed;
      if (this.clearMode === 'snow') {
        stageLabel = p < 0.6 ? 'WARMING PLOW RIG' : p < 4.2 ? 'PLOW BLADE ENGAGED' : 'LANE CLEARED & SALTED';
      } else if (this.clearMode === 'water') {
        stageLabel = p < 0.7 ? 'UNLOCKING SUMP GRATES' : p < 3.7 ? 'VORTEX DRAINS OPEN' : 'BASIN DRY & LOCKED';
      } else if (this.clearMode === 'ice') {
        stageLabel = p < 0.8 ? 'ENGAGING ICE BREAKER' : p < 4.1 ? 'SHATTERING GLAZE & STEAM MELT' : 'SURFACE DRY & CLEAR';
      } else {
        stageLabel = p < 0.6 ? 'SPOOLING TURBINE 2400 RPM' : p < 3.8 ? 'AIR CURTAIN SWEEP' : 'SURFACE CLEAR';
      }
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
    };
  }

  private emitHud(force = false): void {
    if (!this.hudCallback) return;
    const st = this.getHudState();
    const key = `${st.mode}|${st.fillPct}|${st.fillLevel}|${st.targetDepthPx}|${st.clearing}|${st.stageLabel}|${st.hasContent}|${st.buttonLabel}`;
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
        for (let i = 0; i < this.binsCount; i++) {
          const cur = this.snowBins[i] ?? 0;
          if (cur < maxSnow) {
            this.snowBins[i] = Math.min(maxSnow, cur + rate * (0.65 + 0.35 * Math.sin(i * 0.7 + performance.now() * 0.002)));
          }
        }
      } else if (mode === 'water') {
        const rate = dt * (0.55 + this.power * 0.65) * Math.sqrt(heightScale);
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
          this.leaves.push({
            x: -10,
            y: Math.random() * Math.max(40, this.height * 0.55),
            vx: 90 + this.power * 40,
            vy: 35 + Math.random() * 40,
            r: 3.4 + Math.random() * 2.4,
            rot: Math.random() * Math.PI * 2,
            rotSpeed: (Math.random() - 0.5) * 6,
            colorIdx: Math.floor(Math.random() * 3),
            isPetal: this.season === 'spring',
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

    const activeMotion = this.motion?.active ? this.motion : null;
    const tiltBias = activeMotion ? activeMotion.tiltX * 3.4 : 0;

    // Snowpack Mohr-Coulomb surface smoothing + tilt avalanche flow
    for (let i = 0; i < this.binsCount - 1; i++) {
      const a = this.snowBins[i] ?? 0;
      const b = this.snowBins[i + 1] ?? 0;
      if (a <= 0 && b <= 0) continue;
      const effDiff = a - b + tiltBias;
      if (Math.abs(effDiff) > 1.2) {
        let move = effDiff * Math.min(0.32, dt * 6);
        if (move > 0) move = Math.min(move, a * 0.45);
        else move = -Math.min(-move, b * 0.45);
        this.snowBins[i] = Math.max(0, Math.min(maxCapPx, a - move));
        this.snowBins[i + 1] = Math.max(0, Math.min(maxCapPx, b + move));
      }
    }

    // Leaf pile lateral drift with tilt
    if (Math.abs(tiltBias) > 0.25) {
      for (let i = 0; i < this.binsCount - 1; i++) {
        const a = this.leafBins[i] ?? 0;
        const b = this.leafBins[i + 1] ?? 0;
        if (a <= 0 && b <= 0) continue;
        const effDiff = a - b + tiltBias * 0.85;
        let move = effDiff * Math.min(0.24, dt * 4);
        if (move > 0) move = Math.min(move, a * 0.4);
        else move = -Math.min(-move, b * 0.4);
        this.leafBins[i] = Math.max(0, Math.min(maxCapPx, a - move));
        this.leafBins[i + 1] = Math.max(0, Math.min(maxCapPx, b + move));
      }
    }

    // Accelerometer dynamic agitation (shake / running bounces + water slosh)
    if (activeMotion && !this.clearing) {
      const jx = activeMotion.joltX;
      const jy = activeMotion.joltY;
      const shake = activeMotion.shakeG;
      const tiltForce = activeMotion.tiltX;

      if (Math.abs(tiltForce) > 0.04 || Math.abs(jx) > 0.06) {
        const sloshSlope = tiltForce * 5.2 + jx * 8.5;
        for (let i = 0; i < this.binsCount - 1; i++) {
          const a = this.waterH[i] ?? 0;
          const b = this.waterH[i + 1] ?? 0;
          if (a <= 0.1 && b <= 0.1) continue;
          const pressureDiff = a - b + sloshSlope;
          let flux = pressureDiff * Math.min(0.45, dt * 11);
          if (flux > 0) flux = Math.min(flux, a * 0.48, Math.max(0, maxCapPx - b));
          else flux = -Math.min(-flux, b * 0.48, Math.max(0, maxCapPx - a));
          this.waterH[i] = Math.max(0, a - flux);
          this.waterH[i + 1] = Math.max(0, b + flux);
        }
      }

      if (Math.abs(jx) > 0.18 || Math.abs(jy) > 0.18 || shake > 0.3) {
        const half = Math.max(1, this.binsCount * 0.5);
        for (let i = 0; i < this.binsCount; i++) {
          if ((this.waterH[i] ?? 0) > 1.5) {
            const side = (i - half) / half;
            const bounce = Math.sin(i * 0.35 + performance.now() * 0.015) * jy * 65;
            this.waterV[i] = (this.waterV[i] ?? 0) + (side * jx * 95 + bounce) * dt * 8;
          }
        }
      }

      if (shake > 0.65 || Math.abs(jx) > 0.55) {
        if (mode === 'snow' && Math.random() < Math.min(0.85, shake * 0.7) && this.particles.length < 280) {
          const idx = Math.floor(Math.random() * this.binsCount);
          const d = this.snowBins[idx] ?? 0;
          if (d > 4) {
            this.snowBins[idx] = Math.max(0, d - 0.65);
            this.particles.push({
              x: idx * BIN_W,
              y: this.height - d,
              vx: tiltForce * 140 + jx * 220 + (Math.random() - 0.5) * 90,
              vy: -55 - Math.random() * 85 - shake * 40,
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
              vx: tiltForce * 120 + jx * 190 + (Math.random() - 0.5) * 110,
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
              lf.vx = tiltForce * 220 + jx * 340 + (Math.random() - 0.5) * 90;
              lf.vy = -50 - shake * 75 - Math.random() * 45;
              lf.rotSpeed = (Math.random() - 0.5) * 10;
            }
          }
        }
      }
    }

    const n = this.binsCount;
    const tension = 0.22;
    const dampening = 0.965;
    for (let i = 0; i < n; i++) {
      const left = i > 0 ? (this.waterH[i - 1] ?? 0) : (this.waterH[i] ?? 0);
      const right = i < n - 1 ? (this.waterH[i + 1] ?? 0) : (this.waterH[i] ?? 0);
      const cur = this.waterH[i] ?? 0;
      const force = (left + right - 2 * cur) * tension * 320;
      this.waterV[i] = ((this.waterV[i] ?? 0) + force * dt) * dampening;
    }
    for (let i = 0; i < n; i++) {
      this.waterH[i] = Math.max(0, Math.min(maxCapPx, (this.waterH[i] ?? 0) + (this.waterV[i] ?? 0) * dt));
    }

    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const lf = this.leaves[i]!;
      if (!lf.settled) {
        lf.vy += 150 * dt;
        lf.vx += (Math.sin(performance.now() * 0.004 + i) * 28 + tiltBias * 28) * dt;
        lf.x += lf.vx * dt;
        lf.y += lf.vy * dt;
        lf.rot += lf.rotSpeed * dt;
        const bin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(lf.x / BIN_W)));
        const pileH = this.leafBins[bin] ?? 0;
        const settleFloor = Math.max(12, this.height - Math.max(6, pileH * (0.35 + Math.random() * 0.65)));
        if (lf.y >= settleFloor && lf.vy > 0) {
          if (lf.x > this.width + 20 || lf.x < -30) {
            this.leaves.splice(i, 1);
            continue;
          }
          lf.y = settleFloor;
          lf.vx = 0;
          lf.vy = 0;
          lf.rotSpeed = 0;
          lf.settled = true;
        } else if (lf.x > this.width + 60) {
          this.leaves.splice(i, 1);
        }
      }
    }

    if (this.clearing) {
      this.clearElapsed += dt;
      this.stepClearingAnimation(dt);
      if (this.clearElapsed >= this.clearDuration) {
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
        p.vy -= 18 * dt;
        p.vx *= 0.98;
        p.r += dt * 7;
      } else if (p.kind === 'bubble') {
        p.vy = -26;
      } else {
        p.vy += (p.kind === 'salt' ? 420 : 310) * dt;
        p.vx += this.windMph * 0.4 * dt;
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
    const W = this.width;
    const H = this.height;

    if (this.clearMode === 'snow') {
      if (e >= 0.15 && e <= 0.6 && Math.random() < 0.45 && this.particles.length < 260) {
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
      if (e >= 0.6 && e <= 4.35) {
        const truckX = this.getRigX(0.6, 4.35);
        const bladeFrontX = truckX + 124;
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
        for (let k = 1; k <= 4; k++) {
          const idx = binCutEnd + k;
          if (idx < this.binsCount && displaced > 0.5) {
            const waveCap = Math.min(Math.max(48, H - 12), this.getModeTargetPx('snow') * 1.12);
            this.snowBins[idx] = Math.min(waveCap, (this.snowBins[idx] ?? 0) + displaced * (0.045 / k));
          }
        }
        const burstN = displaced > 1 ? 6 : 2;
        if (bladeFrontX > 0 && bladeFrontX < W + 40) {
          const plumeSpan = Math.max(24, Math.min(H * 0.65, displaced * 0.45));
          for (let k = 0; k < burstN; k++) {
            if (this.particles.length < 320) {
              this.particles.push({
                x: bladeFrontX - Math.random() * 12,
                y: H - 10 - Math.random() * plumeSpan,
                vx: 95 + Math.random() * 125,
                vy: -(95 + Math.random() * 135 + Math.min(90, displaced * 0.65)),
                r: 1.6 + Math.random() * 2.5,
                age: 0,
                maxAge: 0.85 + Math.random() * 0.45,
                kind: 'snow',
                rot: 0,
                rotSpeed: 0,
                iceBlue: Math.random() > 0.45,
              });
            }
          }
        }
        const spreaderX = truckX - 10;
        if (spreaderX > 0 && spreaderX < W && Math.random() < 0.85 && this.particles.length < 320) {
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
      const drains = [0.22 * this.binsCount, 0.5 * this.binsCount, 0.78 * this.binsCount];
      if (e >= 0.4 && e < 0.7) {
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
      if (e >= 0.7 && e <= 4.0) {
        const suctionRate = dt * Math.max(24, (Math.max(40, this.clearStartMaxDepth) / 2.75) * 1.25);
        for (let i = 0; i < this.binsCount; i++) {
          let nearestDist = 9999;
          for (const dBin of drains) {
            const dist = Math.abs(i - dBin);
            if (dist < nearestDist) nearestDist = dist;
          }
          const funnelWeight = 0.65 + Math.exp(-nearestDist / 14) * 1.45;
          const drop = suctionRate * funnelWeight;
          this.waterH[i] = Math.max(0, (this.waterH[i] ?? 0) - drop);
          if (nearestDist < 5 && (this.waterH[i] ?? 0) > 1.5) {
            this.waterV[i] = (this.waterV[i] ?? 0) + Math.sin(e * 28 + i) * 42 * dt;
          }
        }
      }
    } else if (this.clearMode === 'ice') {
      if (e >= 0.8 && e <= 4.25) {
        const rigX = this.getRigX(0.8, 4.25);
        const drumX = rigX + 114;
        const heaterX = rigX + 50;
        const meltRate = dt * Math.max(48, this.clearStartMaxDepth * 1.55);
        const drumBin = Math.min(this.binsCount - 1, Math.max(0, Math.floor(drumX / BIN_W)));
        for (let i = 0; i <= drumBin; i++) {
          if ((this.iceBins[i] ?? 0) > 0) {
            this.iceBins[i] = Math.max(0, (this.iceBins[i] ?? 0) - meltRate);
          }
        }
        for (let s = this.iceStones.length - 1; s >= 0; s--) {
          if (this.iceStones[s]!.x <= drumX) {
            const st = this.iceStones.splice(s, 1)[0]!;
            if (this.particles.length < 260) {
              this.particles.push({
                x: st.x,
                y: st.y,
                vx: 80 + Math.random() * 90,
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
        if (drumX > 0 && drumX < W && Math.random() < 0.3) {
          this.addCrackAt(drumX + 14, H - 8);
        }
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
        if (e > 3.6) this.iceCracks = [];
      }
    } else if (this.clearMode === 'leaves' || this.clearMode === 'mist') {
      if (e >= 0.6 && e <= 4.0) {
        const cartX = this.getRigX(0.6, 4.0);
        const jetEndX = cartX + 260;
        for (let i = 0; i < this.leaves.length; i++) {
          const lf = this.leaves[i]!;
          if (lf.x >= cartX - 10 && lf.x <= jetEndX) {
            lf.settled = false;
            lf.vx = 230 + Math.random() * 140;
            lf.vy = -(70 + Math.sin(lf.x * 0.08) * 65 + Math.random() * 55);
            lf.rotSpeed = (Math.random() - 0.5) * 14;
          }
        }
        const clearBin = Math.min(this.binsCount - 1, Math.max(0, Math.floor((cartX + 160) / BIN_W)));
        const sweepRate = dt * Math.max(90, this.clearStartMaxDepth * 1.85);
        for (let i = 0; i <= clearBin; i++) {
          this.mistDensity[i] = Math.max(0, (this.mistDensity[i] ?? 0) - dt * 2.5);
          this.leafBins[i] = Math.max(0, (this.leafBins[i] ?? 0) - sweepRate);
        }
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, isDark: boolean): void {
    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.enabled) return;

    const mode = this.effectiveMode();

    ctx.fillStyle = isDark ? 'rgba(15, 28, 21, 0.7)' : 'rgba(20, 36, 26, 0.25)';
    ctx.fillRect(0, H - 3, W, 3);

    if (mode === 'water' || this.drainLedsGreen > 0) {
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
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#e8f3ff');
    g.addColorStop(1, isDark ? '#b8cee6' : '#cfe2f7');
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

    if (this.clearing && this.clearMode === 'water' && this.clearElapsed >= 0.7 && this.clearElapsed <= 3.9) {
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
    const H = this.height;
    let maxPile = 0;
    for (let i = 0; i < this.binsCount; i++) {
      if ((this.leafBins[i] ?? 0) > maxPile) maxPile = this.leafBins[i] ?? 0;
    }
    if (maxPile > 1.2) {
      const isPetal = this.season === 'spring';
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i < this.binsCount; i++) {
        ctx.lineTo(i * BIN_W, H - (this.leafBins[i] ?? 0));
      }
      ctx.lineTo(this.width, H - (this.leafBins[this.binsCount - 1] ?? 0));
      ctx.lineTo(this.width, H);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, H - Math.max(24, maxPile), 0, H);
      if (isPetal) {
        g.addColorStop(0, 'rgba(249, 168, 212, 0.72)');
        g.addColorStop(1, isDark ? 'rgba(131, 24, 67, 0.78)' : 'rgba(219, 39, 119, 0.65)');
      } else {
        g.addColorStop(0, 'rgba(245, 158, 11, 0.72)');
        g.addColorStop(0.55, 'rgba(217, 119, 6, 0.78)');
        g.addColorStop(1, isDark ? 'rgba(120, 53, 15, 0.86)' : 'rgba(146, 64, 14, 0.76)');
      }
      ctx.fillStyle = g;
      ctx.fill();
    }

    for (const lf of this.leaves) {
      ctx.save();
      ctx.translate(lf.x, lf.y);
      ctx.rotate(lf.rot);
      ctx.fillStyle = lf.isPetal
        ? lf.colorIdx === 0
          ? 'rgba(249,168,212,0.88)'
          : lf.colorIdx === 1
            ? 'rgba(253,224,230,0.9)'
            : 'rgba(244,114,182,0.82)'
        : lf.colorIdx === 0
          ? 'rgba(245,158,11,0.88)'
          : lf.colorIdx === 1
            ? 'rgba(234,88,12,0.86)'
            : 'rgba(180,83,9,0.88)';
      ctx.beginPath();
      ctx.ellipse(0, 0, lf.r * 1.65, lf.r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
    const H = this.height;
    const { primaryColor, accentColor, fleetLabel } = this.brand;
    const rigScale = 1 + Math.min(0.55, this.clearStartMaxDepth / 520);

    if (this.clearMode === 'snow') {
      const x = e < 0.6 ? -180 + (e / 0.6) * 20 : this.getRigX(0.6, 4.35);
      const bounceY = Math.sin(e * 24) * 0.7;
      const pitch = Math.sin(e * 15) * 0.018;
      const y = H - 3 + bounceY;

      ctx.save();
      ctx.translate(x + 60, y);
      ctx.scale(rigScale, rigScale);
      ctx.rotate(pitch);
      ctx.translate(-(x + 60), -y);

      const coneG = ctx.createLinearGradient(x + 98, y - 22, x + 260, y - 4);
      coneG.addColorStop(0, 'rgba(254, 240, 138, 0.42)');
      coneG.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = coneG;
      ctx.beginPath();
      ctx.moveTo(x + 98, y - 26);
      ctx.lineTo(x + 265, y - 54);
      ctx.lineTo(x + 265, y);
      ctx.lineTo(x + 98, y - 16);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#475569';
      ctx.fillRect(x - 14, y - 34, 48, 22);
      ctx.fillStyle = primaryColor;
      ctx.fillRect(x + 34, y - 44, 58, 32);
      ctx.fillRect(x + 90, y - 28, 16, 16);

      ctx.fillStyle = 'rgba(186,230,253,0.88)';
      ctx.fillRect(x + 68, y - 40, 20, 14);

      ctx.fillStyle = accentColor;
      ctx.fillRect(x - 12, y - 20, 102, 4);
      if (fleetLabel) {
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 8px sans-serif';
        ctx.fillText(fleetLabel, x - 8, y - 24);
      }

      const strobe = 0.5 + 0.5 * Math.sin(e * 22);
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.55 + strobe * 0.45).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x + 62, y - 47, 4, 0, Math.PI * 2);
      ctx.fill();
      if (strobe > 0.4) {
        const sg = ctx.createRadialGradient(x + 62, y - 47, 2, x + 62, y - 47, 26);
        sg.addColorStop(0, `rgba(251,191,36,${(strobe * 0.45).toFixed(2)})`);
        sg.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(x + 62, y - 47, 26, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = accentColor;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 104, y - 26);
      ctx.quadraticCurveTo(x + 128, y - 14, x + 122, y);
      ctx.lineTo(x + 104, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      for (const wx of [x + 6, x + 76]) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(wx, y - 8, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(wx, y - 8, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (this.clearMode === 'ice') {
      const x = this.getRigX(0.8, 4.25);
      const y = H - 3;

      ctx.save();
      ctx.translate(x + 50, y);
      ctx.scale(rigScale, rigScale);
      ctx.translate(-(x + 50), -y);

      // Glowing molten water sheen left behind thermal lance
      if (x > 20) {
        const trailG = ctx.createLinearGradient(Math.max(0, x - 140), y, x + 40, y);
        trailG.addColorStop(0, 'rgba(56, 189, 248, 0)');
        trailG.addColorStop(1, 'rgba(125, 211, 252, 0.42)');
        ctx.fillStyle = trailG;
        ctx.fillRect(Math.max(0, x - 140), y - 2, 180, 3);
      }

      const glow = ctx.createRadialGradient(x + 50, y - 4, 4, x + 50, y - 4, 42);
      glow.addColorStop(0, 'rgba(249, 115, 22, 0.72)');
      glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x + 6, y - 36, 88, 36);

      ctx.fillStyle = primaryColor;
      ctx.fillRect(x, y - 34, 92, 22);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(x + 8, y - 12, 76, 4);
      ctx.fillStyle = 'rgba(186,230,253,0.88)';
      ctx.fillRect(x + 66, y - 31, 20, 12);

      ctx.save();
      ctx.translate(x + 108, y - 10);
      ctx.rotate(e * 18);
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(9, 0);
      ctx.moveTo(0, -9);
      ctx.lineTo(0, 9);
      ctx.stroke();
      ctx.restore();

      for (const wx of [x + 18, x + 72]) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(wx, y - 7, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (this.clearMode === 'leaves' || this.clearMode === 'mist') {
      const x = this.getRigX(0.6, 4.0);
      const y = H - 3;

      ctx.save();
      ctx.translate(x + 40, y);
      ctx.scale(rigScale, rigScale);
      ctx.translate(-(x + 40), -y);

      ctx.strokeStyle = 'rgba(167, 243, 208, 0.55)';
      ctx.lineWidth = 1.6;
      for (let s = 0; s < 4; s++) {
        const sy = y - 8 - s * 7;
        ctx.beginPath();
        ctx.moveTo(x + 76, sy);
        ctx.quadraticCurveTo(x + 145, sy - 6 + Math.sin(e * 16 + s) * 5, x + 225, sy - 14);
        ctx.stroke();
      }

      ctx.fillStyle = accentColor;
      ctx.fillRect(x, y - 30, 74, 20);
      ctx.fillStyle = primaryColor;
      ctx.fillRect(x + 36, y - 42, 34, 14);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(x + 76, y - 9, 9, 0, Math.PI * 2);
      ctx.fill();
      for (const wx of [x + 14, x + 56]) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(wx, y - 7, 7.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
