/**
 * Pure TypeScript 1D/2D radix-2 FFT spectral synthesis engine.
 *
 * Generates Kolmogorov/von Karman 1D turbulence time series, Hermitian-symmetric
 * 2D anisotropic frost/moisture fields, and divergence-free 2D curl-noise wind
 * streamfunctions with zero external runtime dependencies.
 */

export function hashSeed(input: string | number): number {
  let h = 2166136261 >>> 0;
  if (typeof input === 'number') {
    const n = (Math.floor(input) ^ Math.imul(Math.floor(input * 131071), 2654435761)) >>> 0;
    h ^= n & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (n >>> 8) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (n >>> 16) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (n >>> 24) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  } else {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  // Murmur3 fmix32 finalizer
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rng: () => number): [number, number] {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const mag = Math.sqrt(-2 * Math.log(u1));
  const ang = 2 * Math.PI * u2;
  return [mag * Math.cos(ang), mag * Math.sin(ang)];
}

/**
 * In-place iterative Cooley-Tukey radix-2 FFT / IFFT.
 * `re.length` and `im.length` must match and be a power of 2.
 */
export function fft1d(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    if (n <= 1) return;
    throw new Error(`fft1d length must be a power of 2 (received ${n})`);
  }

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      const ti = im[i]!;
      re[i] = re[j]!;
      im[i] = im[j]!;
      re[j] = tr;
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const theta = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(theta);
    const wStepIm = Math.sin(theta);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const evenIdx = i + j;
        const oddIdx = evenIdx + half;
        const oddRe = re[oddIdx]!;
        const oddIm = im[oddIdx]!;
        const tRe = oddRe * wRe - oddIm * wIm;
        const tIm = oddRe * wIm + oddIm * wRe;

        const evenRe = re[evenIdx]!;
        const evenIm = im[evenIdx]!;
        re[evenIdx] = evenRe + tRe;
        im[evenIdx] = evenIm + tIm;
        re[oddIdx] = evenRe - tRe;
        im[oddIdx] = evenIm - tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] = re[i]! * invN;
      im[i] = im[i]! * invN;
    }
  }
}

/**
 * Generate a periodic 1D turbulence/gust series using a 1D inverse FFT
 * shaped by a Kolmogorov power law `S(k) ~ (k^2 + 1)^(-beta / 2)`.
 * Returned values are zero-mean normalized into `[-1, 1]`.
 */
export function generateTurbulenceSeries1D(
  length = 256,
  seed = 1337,
  beta = 5 / 3,
): Float32Array<ArrayBuffer> {
  const n = Math.max(8, length);
  if ((n & (n - 1)) !== 0) {
    throw new Error(`generateTurbulenceSeries1D length must be power of 2 (received ${n})`);
  }

  const rng = createSeededRng(hashSeed(seed));
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const half = n >> 1;

  for (let k = 1; k < half; k++) {
    const amp = Math.pow(k * k + 1.25, -beta * 0.25);
    const [g1, g2] = nextGaussian(rng);
    re[k] = g1 * amp;
    im[k] = g2 * amp;
    re[n - k] = re[k]!;
    im[n - k] = -im[k]!;
  }

  const nyqAmp = Math.pow(half * half + 1.25, -beta * 0.25);
  re[half] = nextGaussian(rng)[0] * nyqAmp;

  fft1d(re, im, true);

  let maxAbs = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(re[i]!);
    if (a > maxAbs) maxAbs = a;
  }

  const out = new Float32Array(n);
  const invMax = 1 / maxAbs;
  for (let i = 0; i < n; i++) {
    out[i] = re[i]! * invMax;
  }
  return out;
}

export interface SpectralField2DOptions {
  seed: number;
  beta?: number | undefined;
  anisotropy?: number | undefined;
  windAngleRad?: number | undefined;
}

/**
 * Synthesize a seamless periodic 2D anisotropic Gaussian random field via
 * separable 2D inverse FFT. Output values are normalized to `[0, 1]`.
 */
export function generateSpectralField2D(
  size: number,
  options: SpectralField2DOptions,
): Float32Array<ArrayBuffer> {
  const n = Math.max(8, size);
  if ((n & (n - 1)) !== 0) {
    throw new Error(`generateSpectralField2D size must be power of 2 (received ${n})`);
  }

  const beta = options.beta ?? 2.35;
  const anisotropy = Math.max(0.25, options.anisotropy ?? 1.0);
  const angle = options.windAngleRad ?? 0;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const rng = createSeededRng(hashSeed(options.seed));

  const half = n >> 1;
  const gridRe = new Float32Array(n * n);
  const gridIm = new Float32Array(n * n);

  const spectralAmp = (u: number, v: number): number => {
    const kx = u <= half ? u : u - n;
    const ky = v <= half ? v : v - n;
    const rx = kx * cosA + ky * sinA;
    const ry = -kx * sinA + ky * cosA;
    const radialSq = (rx / anisotropy) * (rx / anisotropy) + ry * ry;
    return Math.pow(radialSq + 1.5, -beta * 0.5);
  };

  const setCell = (u: number, v: number, r: number, i: number) => {
    gridRe[v * n + u] = r;
    gridIm[v * n + u] = i;
  };

  // Fill Hermitian-symmetric 2D Fourier plane
  for (let v = 0; v <= half; v++) {
    const isSelfRow = v === 0 || v === half;
    const uMax = isSelfRow ? half : n - 1;
    for (let u = 0; u <= uMax; u++) {
      if (u === 0 && v === 0) {
        setCell(0, 0, 0, 0);
        continue;
      }
      const cu = (n - u) % n;
      const cv = (n - v) % n;
      const isSelfConjugate = u === cu && v === cv;
      const amp = spectralAmp(u, v);
      const [g1, g2] = nextGaussian(rng);
      if (isSelfConjugate) {
        setCell(u, v, g1 * amp, 0);
      } else {
        setCell(u, v, g1 * amp, g2 * amp);
        setCell(cu, cv, g1 * amp, -g2 * amp);
      }
    }
  }

  // Row-wise 1D IFFT
  const rowRe = new Float32Array(n);
  const rowIm = new Float32Array(n);
  for (let y = 0; y < n; y++) {
    const offset = y * n;
    rowRe.set(gridRe.subarray(offset, offset + n));
    rowIm.set(gridIm.subarray(offset, offset + n));
    fft1d(rowRe, rowIm, true);
    gridRe.set(rowRe, offset);
    gridIm.set(rowIm, offset);
  }

  // Column-wise 1D IFFT
  const colRe = new Float32Array(n);
  const colIm = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const idx = y * n + x;
      colRe[y] = gridRe[idx]!;
      colIm[y] = gridIm[idx]!;
    }
    fft1d(colRe, colIm, true);
    for (let y = 0; y < n; y++) {
      gridRe[y * n + x] = colRe[y]!;
    }
  }

  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < gridRe.length; i++) {
    const val = gridRe[i]!;
    if (val < minV) minV = val;
    if (val > maxV) maxV = val;
  }

  const out = new Float32Array(n * n);
  const span = Math.max(1e-6, maxV - minV);
  const invSpan = 1 / span;
  for (let i = 0; i < out.length; i++) {
    out[i] = (gridRe[i]! - minV) * invSpan;
  }
  return out;
}

export interface WindSample {
  vx: number;
  vy: number;
  gustFactor: number;
  angleRad: number;
}

/**
 * Divergence-free 2D curl-noise wind velocity field backed by a periodic
 * 64x64 2D FFT streamfunction and a 256-sample 1D FFT Kolmogorov gust timeline.
 */
export class CurlWindField {
  public readonly size = 64;
  private readonly psi: Float32Array<ArrayBuffer>;
  private readonly gustSeries: Float32Array<ArrayBuffer>;
  private readonly baseAngleRad: number;

  constructor(seed = 2026, windAngleDeg = 18) {
    this.baseAngleRad = (windAngleDeg * Math.PI) / 180;
    this.psi = generateSpectralField2D(this.size, {
      seed: hashSeed(seed),
      beta: 2.15,
      anisotropy: 1.65,
      windAngleRad: this.baseAngleRad,
    });
    this.gustSeries = generateTurbulenceSeries1D(256, hashSeed(`${seed}-gusts`), 5 / 3);
  }

  private samplePsi(gx: number, gy: number): number {
    const n = this.size;
    const x0 = ((Math.floor(gx) % n) + n) % n;
    const y0 = ((Math.floor(gy) % n) + n) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const a = this.psi[y0 * n + x0]!;
    const b = this.psi[y0 * n + x1]!;
    const c = this.psi[y1 * n + x0]!;
    const d = this.psi[y1 * n + x1]!;
    const top = a + (b - a) * fx;
    const bot = c + (d - c) * fx;
    return top + (bot - top) * fy;
  }

  public sample(x: number, y: number, timeSec: number, baseWindMph: number, power: number): WindSample {
    const gn = this.gustSeries.length;
    const gPos = (((timeSec * 12) % gn) + gn) % gn;
    const g0 = Math.floor(gPos);
    const g1 = (g0 + 1) % gn;
    const gf = gPos - g0;
    const gustRaw = this.gustSeries[g0]! + (this.gustSeries[g1]! - this.gustSeries[g0]!) * gf;
    const gustFactor = Math.max(0.45, 1 + gustRaw * (0.28 + power * 0.1));

    // Advect coordinates weakly through the streamfunction grid
    const gx = x * 0.032 - timeSec * 1.15;
    const gy = y * 0.032 - timeSec * 0.28;
    const eps = 0.65;
    const dPsiDy = (this.samplePsi(gx, gy + eps) - this.samplePsi(gx, gy - eps)) / (2 * eps);
    const dPsiDx = (this.samplePsi(gx + eps, gy) - this.samplePsi(gx - eps, gy)) / (2 * eps);

    const meanSpeed = Math.max(2, baseWindMph) * 2.1 * gustFactor;
    const eddyGain = (18 + baseWindMph * 2.4) * (0.55 + power * 0.25);

    const vx = Math.cos(this.baseAngleRad) * meanSpeed + dPsiDy * eddyGain;
    const vy = Math.sin(this.baseAngleRad) * meanSpeed * 0.45 - dPsiDx * eddyGain;
    return {
      vx,
      vy,
      gustFactor,
      angleRad: Math.atan2(vy, vx),
    };
  }

  public getStreamfunctionGrid(): { size: number; data: Float32Array<ArrayBuffer> } {
    return { size: this.size, data: this.psi };
  }
}
