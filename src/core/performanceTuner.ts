export type PerformanceTier = 'potato' | 'low' | 'balanced' | 'high' | 'ultra';
export type PerformanceTierSetting = 'auto' | PerformanceTier;

export interface PerformanceProfile {
  tier: PerformanceTier;
  label: string;
  shortLabel: string;
  particleScale: number;
  maxParticlesCap: number;
  dprCap: number;
  webglEnabled: boolean;
  webgpuEnabled: boolean;
  webglScale: number;
  webglQuality: number;
  webglFps: number;
  basinFps: number;
  targetFps: number;
  maxColliders: number;
  colliderScanMs: number;
  boundsSyncMs: number;
  occlusionSamples: number;
  frostVariants: number;
  motifSpritePx: number;
  holidaySparkScale: number;
  shadowBlurEnabled: boolean;
}

export const TIER_ORDER: readonly PerformanceTier[] = ['potato', 'low', 'balanced', 'high', 'ultra'];

export const PERFORMANCE_PROFILES: Readonly<Record<PerformanceTier, PerformanceProfile>> = {
  potato: {
    tier: 'potato',
    label: 'Minimal / Raspberry Pi 3B (60fps+)',
    shortLabel: 'Minimal 60+',
    particleScale: 0.16,
    maxParticlesCap: 96,
    dprCap: 1,
    webglEnabled: false,
    webgpuEnabled: false,
    webglScale: 0,
    webglQuality: 0.25,
    webglFps: 60,
    basinFps: 60,
    targetFps: 60,
    maxColliders: 8,
    colliderScanMs: 2200,
    boundsSyncMs: 550,
    occlusionSamples: 2,
    frostVariants: 2,
    motifSpritePx: 52,
    holidaySparkScale: 0.25,
    shadowBlurEnabled: false,
  },
  low: {
    tier: 'low',
    label: 'Low Power / Legacy iGPU (90fps+)',
    shortLabel: 'Low 90+',
    particleScale: 0.36,
    maxParticlesCap: 240,
    dprCap: 1.25,
    webglEnabled: true,
    webgpuEnabled: false,
    webglScale: 0.42,
    webglQuality: 0.45,
    webglFps: 60,
    basinFps: 90,
    targetFps: 90,
    maxColliders: 14,
    colliderScanMs: 1600,
    boundsSyncMs: 400,
    occlusionSamples: 3,
    frostVariants: 3,
    motifSpritePx: 68,
    holidaySparkScale: 0.5,
    shadowBlurEnabled: false,
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced 120fps+',
    shortLabel: 'Med 120+',
    particleScale: 0.68,
    maxParticlesCap: 540,
    dprCap: 1.5,
    webglEnabled: true,
    webgpuEnabled: false,
    webglScale: 0.52,
    webglQuality: 0.72,
    webglFps: 120,
    basinFps: 120,
    targetFps: 120,
    maxColliders: 24,
    colliderScanMs: 1200,
    boundsSyncMs: 300,
    occlusionSamples: 5,
    frostVariants: 4,
    motifSpritePx: 88,
    holidaySparkScale: 0.85,
    shadowBlurEnabled: false,
  },
  high: {
    tier: 'high',
    label: 'High Detail 240fps+',
    shortLabel: 'High 240+',
    particleScale: 1.05,
    maxParticlesCap: 1100,
    dprCap: 2,
    webglEnabled: true,
    webgpuEnabled: true,
    webglScale: 0.62,
    webglQuality: 0.9,
    webglFps: 240,
    basinFps: 240,
    targetFps: 240,
    maxColliders: 38,
    colliderScanMs: 900,
    boundsSyncMs: 240,
    occlusionSamples: 7,
    frostVariants: 6,
    motifSpritePx: 116,
    holidaySparkScale: 1.08,
    shadowBlurEnabled: false,
  },
  ultra: {
    tier: 'ultra',
    label: 'Flagship Uncapped 240fps+ 4K',
    shortLabel: 'Ultra 4K 240+',
    particleScale: 1.45,
    maxParticlesCap: 2800,
    dprCap: 3,
    webglEnabled: true,
    webgpuEnabled: true,
    webglScale: 0.72,
    webglQuality: 1,
    webglFps: 360,
    basinFps: 360,
    targetFps: 360,
    maxColliders: 56,
    colliderScanMs: 900,
    boundsSyncMs: 220,
    occlusionSamples: 9,
    frostVariants: 6,
    motifSpritePx: 148,
    holidaySparkScale: 1.35,
    shadowBlurEnabled: false,
  },
};

export function getPerformanceProfile(tier: PerformanceTier): PerformanceProfile {
  return PERFORMANCE_PROFILES[tier];
}

export interface WebGlRendererProbe {
  vendor: string;
  renderer: string;
  isSoftware: boolean;
  isRaspberryPiGpu: boolean;
  isLowEndGpu: boolean;
  isDiscreteHighGpu: boolean;
  isFlagshipGpu?: boolean | undefined;
  maxTextureSize?: number | undefined;
}

export interface HardwareCapabilities {
  cores: number;
  memoryGb: number | null;
  isMobile: boolean;
  isRaspberryPi: boolean;
  gpuVendor: string;
  gpuRenderer: string;
  isSoftwareGl: boolean;
  isLowEndGpu: boolean;
  isDiscreteHighGpu: boolean;
  isFlagshipGpu?: boolean | undefined;
  hasWebGpu?: boolean | undefined;
  cpuBenchMs: number;
  displayHz: number;
  dpr: number;
  reducedMotion: boolean;
  saveData: boolean;
}

const SOFTWARE_GL_RE = /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render|lavapipe|chromium software/i;
const PI_GPU_RE = /\bvc4\b|videocore|\bv3d\b|broadcom/i;
const LOW_GPU_RE = /mali-400|mali-450|mali-t6|powervr sgx|adreno\s*\(?tm\)?\s*[23]\d\d|intel.*hd graphics\s*[234]\d\d\d|intel.*gma/i;
const FLAGSHIP_GPU_RE = /rtx\s*(?:30[789]0|40\d\d|50\d\d)|blackwell|radeon\s*rx\s*(?:6[89]\d\d|7[89]\d\d|90\d\d)|apple\s*m[2-9]\s*(?:pro|max|ultra)|quadro\s*rtx|rtx\s*(?:a?[456]000|pro)/i;
const HIGH_GPU_RE = /rtx\s*[2-9]\d\d\d|gtx\s*(?:9[78]0|10\d\d|16\d\d)|radeon\s*rx|radeon\s*pro|geforce|quadro|apple\s*m[1-9]|arc\s*[ab]\d\d\d|intel.*iris\s*xe|radeon\s*[6789]\d\dm|nvidia/i;
const PI_UA_RE = /armv[67]l|raspbian|raspberry/i;
const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

function runCpuMicroBenchPass(iterations: number): number {
  const nowFn = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();
  const start = nowFn();
  let acc = 0.123456;
  for (let i = 1; i <= iterations; i++) {
    acc = (acc * 1.0000013 + Math.sin(i * 0.017) * 0.0007) % 97.3;
    if ((i & 7) === 0) {
      acc += Math.sqrt((i & 255) + 1) * 0.0001;
    }
  }
  const elapsed = nowFn() - start;
  if (acc < -999999) return 999;
  return Math.max(0.05, elapsed);
}

export function runCpuMicroBench(iterations = 100_000): number {
  if (iterations <= 40_000) return runCpuMicroBenchPass(iterations);
  const half = Math.max(10_000, Math.round(iterations * 0.45));
  const best = Math.min(runCpuMicroBenchPass(half), runCpuMicroBenchPass(half));
  return Math.max(0.05, best * (iterations / half));
}

export function probeWebGlRenderer(): WebGlRendererProbe {
  if (typeof document === 'undefined') {
    return {
      vendor: 'unknown',
      renderer: 'unknown',
      isSoftware: false,
      isRaspberryPiGpu: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: false,
      isFlagshipGpu: false,
      maxTextureSize: 0,
    };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const gl = (
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false, powerPreference: 'high-performance' })
      || canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false, powerPreference: 'high-performance' })
      || canvas.getContext('experimental-webgl')
    ) as WebGLRenderingContext | null;
    if (!gl) {
      return {
        vendor: 'none',
        renderer: 'none',
        isSoftware: true,
        isRaspberryPiGpu: false,
        isLowEndGpu: true,
        isDiscreteHighGpu: false,
        isFlagshipGpu: false,
        maxTextureSize: 0,
      };
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || 'unknown',
    );
    const renderer = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'unknown',
    );
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
    const combined = `${vendor} ${renderer}`;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose && typeof lose.loseContext === 'function') {
      lose.loseContext();
    }
    const isSoftware = SOFTWARE_GL_RE.test(combined);
    const isRaspberryPiGpu = PI_GPU_RE.test(combined);
    const isLowEndGpu = isSoftware || isRaspberryPiGpu || LOW_GPU_RE.test(combined);
    const isFlagshipGpu = !isSoftware && !isLowEndGpu && FLAGSHIP_GPU_RE.test(combined);
    const isDiscreteHighGpu = !isSoftware && !isLowEndGpu && (isFlagshipGpu || HIGH_GPU_RE.test(combined) || maxTextureSize >= 16384);
    return {
      vendor,
      renderer,
      isSoftware,
      isRaspberryPiGpu,
      isLowEndGpu,
      isDiscreteHighGpu,
      isFlagshipGpu,
      maxTextureSize,
    };
  } catch {
    return {
      vendor: 'unknown',
      renderer: 'unknown',
      isSoftware: false,
      isRaspberryPiGpu: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: false,
      isFlagshipGpu: false,
      maxTextureSize: 0,
    };
  }
}

export function probeHardwareCapabilities(): HardwareCapabilities {
  const hasNav = typeof navigator !== 'undefined';
  const hasWin = typeof window !== 'undefined';
  const nav = hasNav ? (navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  }) : null;
  const ua = nav?.userAgent || '';
  const platform = nav?.platform || '';
  const cores = Math.max(1, Number(nav?.hardwareConcurrency) || 4);
  const memoryGb = typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
    ? nav.deviceMemory
    : null;
  const isMobile = MOBILE_UA_RE.test(ua);
  const saveData = Boolean(nav?.connection?.saveData);
  const reducedMotion = Boolean(
    hasWin && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const dpr = hasWin ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const glProbe = probeWebGlRenderer();
  const isRaspberryPi = glProbe.isRaspberryPiGpu
    || PI_UA_RE.test(`${ua} ${platform}`)
    || (!isMobile && cores <= 4 && memoryGb !== null && memoryGb <= 1 && !glProbe.isDiscreteHighGpu);
  const cpuBenchMs = runCpuMicroBench();

  const hasWebGpu = hasNav && typeof (navigator as Navigator & { gpu?: unknown }).gpu === 'object';
  return {
    cores,
    memoryGb,
    isMobile,
    isRaspberryPi,
    gpuVendor: glProbe.vendor,
    gpuRenderer: glProbe.renderer,
    isSoftwareGl: glProbe.isSoftware,
    isLowEndGpu: glProbe.isLowEndGpu,
    isDiscreteHighGpu: glProbe.isDiscreteHighGpu,
    isFlagshipGpu: glProbe.isFlagshipGpu,
    hasWebGpu,
    cpuBenchMs,
    displayHz: 60,
    dpr,
    reducedMotion,
    saveData,
  };
}

export function classifyHardwareTier(caps: HardwareCapabilities): PerformanceTier {
  if (
    caps.reducedMotion
    || caps.saveData
    || caps.isRaspberryPi
    || caps.isSoftwareGl
    || (caps.cores <= 2 && caps.memoryGb !== null && caps.memoryGb <= 2)
    || caps.cpuBenchMs >= 14
  ) {
    return 'potato';
  }
  if (
    caps.cores <= 2
    || (caps.memoryGb !== null && caps.memoryGb <= 2)
    || caps.isLowEndGpu
    || caps.cpuBenchMs >= 7.5
    || (caps.isMobile && caps.cores <= 4)
  ) {
    return 'low';
  }
  const hasFlagshipSignal = Boolean(
    caps.isFlagshipGpu
    || FLAGSHIP_GPU_RE.test(`${caps.gpuVendor} ${caps.gpuRenderer}`),
  );
  if (
    !caps.isMobile
    && (hasFlagshipSignal || ((caps.isDiscreteHighGpu || caps.displayHz >= 200) && caps.cores >= 8))
    && (caps.memoryGb === null || caps.memoryGb >= 8)
    && caps.cpuBenchMs <= 6.2
  ) {
    return 'ultra';
  }
  if (
    !caps.isMobile
    && (caps.isDiscreteHighGpu || caps.cores >= 8 || caps.displayHz >= 100)
    && caps.cpuBenchMs <= 6.5
  ) {
    return 'high';
  }
  return 'balanced';
}

const STANDARD_REFRESH_RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 300, 360] as const;

export function snapDisplayHz(measuredHz: number): number {
  if (!Number.isFinite(measuredHz) || measuredHz <= 45) return 60;
  let best = 60;
  let bestDist = Infinity;
  for (const rate of STANDARD_REFRESH_RATES) {
    const dist = Math.abs(measuredHz - rate);
    if (dist < bestDist) {
      bestDist = dist;
      best = rate;
    }
  }
  return best;
}

/**
 * Determine whether an animation step should render on this RAF vsync without
 * introducing uneven modulo beat-judder when target FPS matches or nears native Hz.
 */
export function shouldRunRafFrame(
  nowMs: number,
  lastRenderMs: number,
  targetFps: number,
  displayHz: number,
): boolean {
  if (!lastRenderMs) return true;
  if (targetFps >= 200) return true;
  if (displayHz > 0 && targetFps >= displayHz * 0.85) return true;
  const elapsed = nowMs - lastRenderMs;
  return elapsed >= 1000 / Math.max(30, targetFps) - 0.8;
}

export interface GovernorSnapshot {
  setting: PerformanceTierSetting;
  tier: PerformanceTier;
  profile: PerformanceProfile;
  caps: HardwareCapabilities;
  displayHz: number;
  fpsEma: number;
  workMsEma: number;
  dynamicScale: number;
}

export class AdaptivePerformanceGovernor {
  private setting: PerformanceTierSetting;
  private caps: HardwareCapabilities;
  private initialTier: PerformanceTier;
  private autoTier: PerformanceTier;
  private displayHz: number;
  private fpsEma: number;
  private workMsEma = 1.2;
  private dynamicScale = 1;
  private badStreak = 0;
  private goodStreak = 0;
  private cooldownFrames = 0;
  private deltaSamples: number[] = [];
  private listeners = new Set<() => void>();
  private lastRafProbeCount = 0;

  constructor(initialSetting: PerformanceTierSetting = 'auto', initialCaps?: HardwareCapabilities) {
    this.setting = initialSetting;
    this.caps = initialCaps ?? probeHardwareCapabilities();
    this.initialTier = classifyHardwareTier(this.caps);
    this.autoTier = this.initialTier;
    this.displayHz = this.caps.displayHz;
    this.fpsEma = this.displayHz;
  }

  setSetting(setting: PerformanceTierSetting): void {
    if (this.setting === setting) return;
    this.setting = setting;
    this.dynamicScale = 1;
    this.badStreak = 0;
    this.goodStreak = 0;
    this.cooldownFrames = 24;
    this.notify();
  }

  getSetting(): PerformanceTierSetting {
    return this.setting;
  }

  getActiveTier(): PerformanceTier {
    return this.setting === 'auto' ? this.autoTier : this.setting;
  }

  getProfile(): PerformanceProfile {
    return PERFORMANCE_PROFILES[this.getActiveTier()];
  }

  getCapabilities(): HardwareCapabilities {
    return this.caps;
  }

  getDisplayHz(): number {
    return this.displayHz;
  }

  /**
   * Return the target FPS to run for a subsystem (`main`, `basin`, `webgl`).
   * Honors tier minimums (60 potato, 120 med, 240+ flagship) and pushes right up to
   * detected monitor refresh rate (e.g. 240Hz) when main-thread frame time fits comfortably.
   */
  getEffectiveTargetFps(kind: 'main' | 'basin' | 'webgl' = 'main'): number {
    const profile = this.getProfile();
    const base =
      kind === 'basin'
        ? profile.basinFps
        : kind === 'webgl'
          ? profile.webglFps || profile.targetFps
          : profile.targetFps;
    if (this.displayHz > base) {
      const displayBudget = 1000 / Math.max(60, this.displayHz);
      if (this.workMsEma <= displayBudget * 0.72 || this.deltaSamples.length < 24) {
        return Math.min(360, this.displayHz);
      }
    }
    return base;
  }

  /**
   * Measure true browser requestAnimationFrame vsync timing before any frame-skip check,
   * so 144Hz/240Hz/360Hz displays are discovered immediately even on throttled presets.
   */
  observeRafTick(rawRafDeltaMs: number): void {
    if (!Number.isFinite(rawRafDeltaMs) || rawRafDeltaMs <= 0.8 || rawRafDeltaMs > 24) return;
    this.deltaSamples.push(rawRafDeltaMs);
    if (this.deltaSamples.length > 64) {
      this.deltaSamples.shift();
    }
    this.lastRafProbeCount += 1;
    if (
      this.deltaSamples.length === 10
      || this.deltaSamples.length === 24
      || (this.deltaSamples.length >= 32 && this.lastRafProbeCount % 120 === 0)
    ) {
      const sorted = [...this.deltaSamples].sort((a, b) => a - b);
      const p20 = sorted[Math.floor(sorted.length * 0.2)] || 16.67;
      const detected = snapDisplayHz(1000 / p20);
      if (detected !== this.displayHz) {
        this.displayHz = detected;
        this.caps = { ...this.caps, displayHz: detected };
        const promotedMax = classifyHardwareTier(this.caps);
        if (
          this.setting === 'auto'
          && TIER_ORDER.indexOf(promotedMax) > TIER_ORDER.indexOf(this.initialTier)
          && this.workMsEma < 3.6
        ) {
          this.initialTier = promotedMax;
          this.autoTier = promotedMax;
        }
        this.notify();
      }
    }
  }

  getSnapshot(): GovernorSnapshot {
    const tier = this.getActiveTier();
    return {
      setting: this.setting,
      tier,
      profile: PERFORMANCE_PROFILES[tier],
      caps: this.caps,
      displayHz: this.displayHz,
      fpsEma: this.fpsEma,
      workMsEma: this.workMsEma,
      dynamicScale: this.dynamicScale,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const cb of this.listeners) {
      cb();
    }
  }

  recordFrame(frameDeltaMs: number, workMs: number): void {
    if (!Number.isFinite(frameDeltaMs) || frameDeltaMs <= 0.5) return;
    const clampedWork = Number.isFinite(workMs) ? Math.max(0, Math.min(80, workMs)) : 0.5;
    const clampedDelta = Math.max(1.5, Math.min(120, frameDeltaMs));
    const instFps = Math.min(480, 1000 / clampedDelta);
    this.fpsEma = this.fpsEma * 0.9 + instFps * 0.1;
    this.workMsEma = this.workMsEma * 0.88 + clampedWork * 0.12;
    this.observeRafTick(clampedDelta);

    if (this.setting !== 'auto') return;
    if (this.cooldownFrames > 0) {
      this.cooldownFrames -= 1;
      return;
    }

    const activeIdx = TIER_ORDER.indexOf(this.autoTier);
    const maxAllowedIdx = TIER_ORDER.indexOf(this.initialTier);
    const profile = PERFORMANCE_PROFILES[this.autoTier];
    const targetHz = Math.min(Math.max(60, this.displayHz), profile.targetFps);
    const frameBudgetMs = 1000 / targetHz;
    const overBudget =
      this.workMsEma > Math.min(11, frameBudgetMs * 0.78)
      || (this.fpsEma < targetHz * 0.68 && this.workMsEma > 3.6);
    const lotsOfHeadroom =
      this.workMsEma < frameBudgetMs * 0.3
      && this.fpsEma >= targetHz * 0.94;

    if (overBudget) {
      this.badStreak += 1;
      this.goodStreak = 0;
      if (this.badStreak > 14 && this.dynamicScale > 0.58) {
        this.dynamicScale = Math.max(0.55, this.dynamicScale - 0.015);
      }
      if (this.badStreak >= 45 && activeIdx > 0) {
        this.autoTier = TIER_ORDER[activeIdx - 1] ?? 'potato';
        this.badStreak = 0;
        this.dynamicScale = 0.92;
        this.cooldownFrames = 90;
        this.notify();
      }
    } else if (lotsOfHeadroom) {
      this.goodStreak += 1;
      this.badStreak = 0;
      if (this.dynamicScale < 1 && (this.goodStreak & 3) === 0) {
        this.dynamicScale = Math.min(1, this.dynamicScale + 0.02);
      }
      if (this.goodStreak >= 180 && activeIdx < maxAllowedIdx) {
        this.autoTier = TIER_ORDER[activeIdx + 1] ?? this.initialTier;
        this.goodStreak = 0;
        this.dynamicScale = 1;
        this.cooldownFrames = 140;
        this.notify();
      }
    } else {
      this.badStreak = Math.max(0, this.badStreak - 1);
      this.goodStreak = Math.max(0, this.goodStreak - 1);
    }
  }
}
