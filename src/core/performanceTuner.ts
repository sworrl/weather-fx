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
    label: 'Minimal / Raspberry Pi 3B',
    shortLabel: 'Minimal',
    particleScale: 0.18,
    maxParticlesCap: 120,
    dprCap: 1,
    webglEnabled: false,
    webglScale: 0,
    webglQuality: 0.2,
    webglFps: 0,
    basinFps: 20,
    targetFps: 30,
    maxColliders: 8,
    colliderScanMs: 1600,
    boundsSyncMs: 120,
    occlusionSamples: 2,
    frostVariants: 2,
    motifSpritePx: 52,
    holidaySparkScale: 0.25,
    shadowBlurEnabled: false,
  },
  low: {
    tier: 'low',
    label: 'Low Power / Legacy iGPU',
    shortLabel: 'Low',
    particleScale: 0.42,
    maxParticlesCap: 280,
    dprCap: 1.25,
    webglEnabled: true,
    webglScale: 0.35,
    webglQuality: 0.42,
    webglFps: 30,
    basinFps: 30,
    targetFps: 60,
    maxColliders: 14,
    colliderScanMs: 900,
    boundsSyncMs: 64,
    occlusionSamples: 3,
    frostVariants: 3,
    motifSpritePx: 68,
    holidaySparkScale: 0.5,
    shadowBlurEnabled: false,
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced 60fps+',
    shortLabel: 'Balanced',
    particleScale: 0.72,
    maxParticlesCap: 520,
    dprCap: 1.5,
    webglEnabled: true,
    webglScale: 0.58,
    webglQuality: 0.68,
    webglFps: 60,
    basinFps: 60,
    targetFps: 60,
    maxColliders: 24,
    colliderScanMs: 450,
    boundsSyncMs: 28,
    occlusionSamples: 5,
    frostVariants: 4,
    motifSpritePx: 88,
    holidaySparkScale: 0.85,
    shadowBlurEnabled: true,
  },
  high: {
    tier: 'high',
    label: 'High Detail 120fps+',
    shortLabel: 'High',
    particleScale: 1,
    maxParticlesCap: 920,
    dprCap: 2,
    webglEnabled: true,
    webglScale: 0.82,
    webglQuality: 0.88,
    webglFps: 120,
    basinFps: 120,
    targetFps: 120,
    maxColliders: 38,
    colliderScanMs: 260,
    boundsSyncMs: 14,
    occlusionSamples: 7,
    frostVariants: 6,
    motifSpritePx: 116,
    holidaySparkScale: 1.05,
    shadowBlurEnabled: true,
  },
  ultra: {
    tier: 'ultra',
    label: 'Ultra 240fps+',
    shortLabel: 'Ultra',
    particleScale: 1.25,
    maxParticlesCap: 1400,
    dprCap: 2.5,
    webglEnabled: true,
    webglScale: 1,
    webglQuality: 1,
    webglFps: 240,
    basinFps: 240,
    targetFps: 240,
    maxColliders: 56,
    colliderScanMs: 160,
    boundsSyncMs: 0,
    occlusionSamples: 9,
    frostVariants: 6,
    motifSpritePx: 148,
    holidaySparkScale: 1.35,
    shadowBlurEnabled: true,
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
  cpuBenchMs: number;
  displayHz: number;
  dpr: number;
  reducedMotion: boolean;
  saveData: boolean;
}

const SOFTWARE_GL_RE = /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render|lavapipe|chromium software/i;
const PI_GPU_RE = /\bvc4\b|videocore|\bv3d\b|broadcom/i;
const LOW_GPU_RE = /mali-400|mali-450|mali-t6|powervr sgx|adreno\s*\(?tm\)?\s*[23]\d\d|intel.*hd graphics\s*[234]\d\d\d|intel.*gma/i;
const HIGH_GPU_RE = /rtx\s*[2345]\d\d\d|gtx\s*(?:9[78]0|10\d\d|16\d\d)|radeon\s*rx|radeon\s*pro|geforce|quadro|apple\s*m[1-9]|arc\s*[ab]\d\d\d|intel.*iris\s*xe|radeon\s*[678]\d\dm/i;
const PI_UA_RE = /armv[67]l|raspbian|raspberry/i;
const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export function runCpuMicroBench(iterations = 100_000): number {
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
  // Keep compiler from dead-code eliminating loop.
  if (acc < -999999) return 999;
  return Math.max(0.05, elapsed);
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
    };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const gl = (
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false })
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
      };
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || 'unknown',
    );
    const renderer = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'unknown',
    );
    const combined = `${vendor} ${renderer}`;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose && typeof lose.loseContext === 'function') {
      lose.loseContext();
    }
    const isSoftware = SOFTWARE_GL_RE.test(combined);
    const isRaspberryPiGpu = PI_GPU_RE.test(combined);
    const isLowEndGpu = isSoftware || isRaspberryPiGpu || LOW_GPU_RE.test(combined);
    const isDiscreteHighGpu = !isSoftware && !isLowEndGpu && HIGH_GPU_RE.test(combined);
    return {
      vendor,
      renderer,
      isSoftware,
      isRaspberryPiGpu,
      isLowEndGpu,
      isDiscreteHighGpu,
    };
  } catch {
    return {
      vendor: 'unknown',
      renderer: 'unknown',
      isSoftware: false,
      isRaspberryPiGpu: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: false,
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
    || caps.cpuBenchMs >= 7
    || (caps.isMobile && caps.cores <= 4)
  ) {
    return 'low';
  }
  if (
    !caps.isMobile
    && (caps.isDiscreteHighGpu || caps.displayHz >= 144)
    && caps.cores >= 8
    && (caps.memoryGb === null || caps.memoryGb >= 8)
    && caps.cpuBenchMs <= 3.2
  ) {
    return 'ultra';
  }
  if (
    !caps.isMobile
    && (caps.isDiscreteHighGpu || caps.cores >= 8 || caps.displayHz >= 100)
    && caps.cpuBenchMs <= 4.8
  ) {
    return 'high';
  }
  return 'balanced';
}

const STANDARD_REFRESH_RATES = [60, 75, 90, 100, 120, 144, 165, 240, 360] as const;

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

    if (this.deltaSamples.length < 48 && clampedDelta <= 22) {
      this.deltaSamples.push(clampedDelta);
      if (this.deltaSamples.length === 20 || this.deltaSamples.length === 48) {
        const sorted = [...this.deltaSamples].sort((a, b) => a - b);
        const fastMedian = sorted[Math.floor(sorted.length * 0.25)] || 16.67;
        const detected = snapDisplayHz(1000 / fastMedian);
        if (detected !== this.displayHz) {
          this.displayHz = detected;
          this.caps = { ...this.caps, displayHz: detected };
          const promotedMax = classifyHardwareTier(this.caps);
          if (
            this.setting === 'auto'
            && TIER_ORDER.indexOf(promotedMax) > TIER_ORDER.indexOf(this.initialTier)
            && this.workMsEma < 2.8
          ) {
            this.initialTier = promotedMax;
            this.autoTier = promotedMax;
          }
          this.notify();
        }
      }
    }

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
      this.workMsEma > Math.min(11, frameBudgetMs * 0.72)
      || (this.fpsEma < targetHz * 0.72 && this.workMsEma > 3.2);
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
