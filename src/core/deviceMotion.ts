// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Browser IMU sensor-fusion and device-motion controller for liquid slosh,
 * granular snow/leaf avalanches, droplet detachment, and omnidirectional gravity.
 *
 * Implements a Higgins (1975) / Mahony et al. (2008) 3D complementary gravity
 * filter with adaptive accelerometer gain rejection under linear jerks, full ZXY
 * Euler orientation fallback, W3C Generic Sensor API support (GravitySensor,
 * LinearAccelerationSensor, Gyroscope) when allowed by Permissions Policy, and
 * simulated tilt injection for desktop testing.
 */

export type MotionPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface NativeSensorBridgePayload {
  gx?: number | undefined;
  gy?: number | undefined;
  gz?: number | undefined;
  ix?: number | undefined;
  iy?: number | undefined;
  iz?: number | undefined;
  pressureHpa?: number | undefined;
  batterySaver?: boolean | undefined;
}

export type MotionSensorSource =
  | 'generic-sensor'
  | 'devicemotion-fused'
  | 'deviceorientation'
  | 'native-bridge'
  | 'simulated'
  | 'none';

export interface MotionPhysicsState {
  /** True once live accelerometer/orientation events or simulated tilt are active. */
  active: boolean;
  /** True when heuristic checks detect a mobile / touch-primary viewport or UA. */
  mobile: boolean;
  /** Permission state (relevant on iOS Safari where explicit gesture permission is required). */
  permission: MotionPermissionState;
  /** Normalized screen-right lateral gravity component (-1..1, + = tilted right). */
  tiltX: number;
  /** Normalized screen-down vertical gravity component (-1..1, +1 = upright, -1 = upside down). */
  tiltY: number;
  /** Screen-right D'Alembert inertial acceleration impulse in g (-3..3). */
  joltX: number;
  /** Screen-down D'Alembert inertial acceleration impulse in g (-3..3, e.g. footsteps while running). */
  joltY: number;
  /** Smoothed dynamic shake/stride magnitude in g (0..4). */
  shakeG: number;
  /** Normalized 3D screen-space gravity unit vector X (+ = screen right). */
  gravityX?: number;
  /** Normalized 3D screen-space gravity unit vector Y (+ = screen down). */
  gravityY?: number;
  /** Normalized 3D screen-space gravity unit vector Z (+ = into screen when held face-up). */
  gravityZ?: number;
  /** Magnitude of the gravity vector projected onto the 2D viewport plane (hypot(gx, gy)). */
  inPlaneGravityMag?: number;
  /** Signed gravity angle in radians relative to screen-down (0 = down, +PI/2 = right, -PI/2 = left, +-PI = up). */
  gravityAngleRad?: number;
  /** Screen-right D'Alembert inertial acceleration (-linAx / g). */
  accelX?: number;
  /** Screen-down D'Alembert inertial acceleration (-linAy / g). */
  accelY?: number;
  /** Screen-depth D'Alembert inertial acceleration (-linAz / g). */
  accelZ?: number;
  /** Screen-plane roll angular velocity in rad/s (+ = clockwise screen roll). */
  angularVelZ?: number;
  /** Active hardware or simulated telemetry source. */
  sensorSource?: MotionSensorSource;
}

export interface ResolvedMotionVectors {
  active: boolean;
  gx: number;
  gy: number;
  gz: number;
  inPlaneMag: number;
  gAngle: number;
  ix: number;
  iy: number;
  iz: number;
  omegaZ: number;
  shakeG: number;
}

export const DEFAULT_MOTION_STATE: MotionPhysicsState = {
  active: false,
  mobile: false,
  permission: 'unsupported',
  tiltX: 0,
  tiltY: 1,
  joltX: 0,
  joltY: 0,
  shakeG: 0,
  gravityX: 0,
  gravityY: 1,
  gravityZ: 0,
  inPlaneGravityMag: 1,
  gravityAngleRad: 0,
  accelX: 0,
  accelY: 0,
  accelZ: 0,
  angularVelZ: 0,
  sensorSource: 'none',
};

export interface RawMotionSampleInput {
  ax: number;
  ay: number;
  az: number;
  linAx?: number | null | undefined;
  linAy?: number | null | undefined;
  linAz?: number | null | undefined;
  rotAlphaDegS?: number | null | undefined;
  rotBetaDegS?: number | null | undefined;
  rotGammaDegS?: number | null | undefined;
  orientationAngleDeg?: number | undefined;
  /**
   * True when (ax, ay, az) follow W3C proper-acceleration convention (e.g. Android Chrome
   * `devicemotion.accelerationIncludingGravity`, where upright stationary yields ay = +9.81).
   * False (default) when (ax, ay, az) represent Earth gravity pull (iOS Safari / W3C GravitySensor).
   */
  properAcceleration?: boolean | undefined;
  prevTiltX?: number | undefined;
  prevTiltY?: number | undefined;
  prevGravityX?: number | undefined;
  prevGravityY?: number | undefined;
  prevGravityZ?: number | undefined;
  prevShakeG?: number | undefined;
  dt?: number | undefined;
}

export interface ComputedMotionSample {
  tiltX: number;
  tiltY: number;
  joltX: number;
  joltY: number;
  shakeG: number;
  gravityX: number;
  gravityY: number;
  gravityZ: number;
  inPlaneGravityMag: number;
  gravityAngleRad: number;
  accelX: number;
  accelY: number;
  accelZ: number;
  angularVelZ: number;
}

const GRAVITY_MS2 = 9.80665;
const DEG2RAD = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalize3(x: number, y: number, z: number): { x: number; y: number; z: number } {
  const m = Math.hypot(x, y, z);
  if (m < 1e-6) return { x: 0, y: 1, z: 0 };
  return { x: x / m, y: y / m, z: z / m };
}

function rotateDeviceToScreen(x: number, y: number, angleDeg: number): { sx: number; sy: number } {
  const norm = ((Math.round(angleDeg / 90) * 90) % 360 + 360) % 360;
  // Standard DeviceMotion portrait frame: +x right, +y up toward top of screen, +z out of screen.
  // Convert to screen coords where +sx = right, +sy = down (upright gravity downward = +1).
  if (norm === 90) {
    return { sx: -y, sy: x };
  }
  if (norm === 180) {
    return { sx: -x, sy: y };
  }
  if (norm === 270) {
    return { sx: y, sy: -x };
  }
  return { sx: x, sy: -y };
}

function rotateGyroToScreenRad(
  alphaDegS: number,
  betaDegS: number,
  gammaDegS: number,
  angleDeg: number,
): { wx: number; wy: number; wz: number } {
  // DeviceMotion rotationRate: beta = pitch around x (right), gamma = roll around y (up), alpha = yaw around z (out).
  // Align into screen frame (+X right, +Y down, +Z into screen).
  const gx = betaDegS * DEG2RAD;
  const gy = gammaDegS * DEG2RAD;
  const gz = alphaDegS * DEG2RAD;
  const { sx, sy } = rotateDeviceToScreen(gx, gy, angleDeg);
  return { wx: sx, wy: sy, wz: -gz };
}

export function isLikelyMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
    return true;
  }
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return hasTouch && coarse;
}

export function isAppleMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

export function needsMotionPermission(): boolean {
  if (typeof window === 'undefined') return false;
  const dm = (window as unknown as { DeviceMotionEvent?: { requestPermission?: unknown } }).DeviceMotionEvent;
  if (dm && typeof dm.requestPermission === 'function') return true;
  const doEvt = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } }).DeviceOrientationEvent;
  return Boolean(doEvt && typeof doEvt.requestPermission === 'function');
}

function getScreenOrientationDeg(): number {
  if (typeof window === 'undefined') return 0;
  const s = window.screen as { orientation?: { angle?: number } } | undefined;
  if (s?.orientation && typeof s.orientation.angle === 'number') {
    return s.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: unknown }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * Normalizes any MotionPhysicsState (including legacy callers supplying only
 * tiltX/tiltY/joltX/joltY) into a consistent 3D screen-space gravity and
 * D'Alembert inertial vector frame.
 */
export function resolveMotionPhysics(motion?: MotionPhysicsState | null): ResolvedMotionVectors {
  if (!motion || !motion.active) {
    return {
      active: false,
      gx: 0,
      gy: 1,
      gz: 0,
      inPlaneMag: 1,
      gAngle: 0,
      ix: 0,
      iy: 0,
      iz: 0,
      omegaZ: 0,
      shakeG: 0,
    };
  }
  const rawGx = typeof motion.gravityX === 'number' ? motion.gravityX : motion.tiltX;
  const rawGy = typeof motion.gravityY === 'number' ? motion.gravityY : motion.tiltY;
  const rawGz =
    typeof motion.gravityZ === 'number'
      ? motion.gravityZ
      : Math.sqrt(Math.max(0, 1 - Math.min(1, rawGx * rawGx + rawGy * rawGy)));
  const norm = normalize3(rawGx, rawGy, rawGz);
  const inPlaneMag =
    typeof motion.inPlaneGravityMag === 'number'
      ? clamp(motion.inPlaneGravityMag, 0, 1)
      : Math.min(1, Math.hypot(norm.x, norm.y));
  const gAngle =
    typeof motion.gravityAngleRad === 'number'
      ? motion.gravityAngleRad
      : Math.atan2(norm.x, norm.y);
  const ix = typeof motion.accelX === 'number' ? motion.accelX : motion.joltX;
  const iy = typeof motion.accelY === 'number' ? motion.accelY : motion.joltY;
  const iz = typeof motion.accelZ === 'number' ? motion.accelZ : 0;

  return {
    active: true,
    gx: norm.x,
    gy: norm.y,
    gz: norm.z,
    inPlaneMag,
    gAngle,
    ix,
    iy,
    iz,
    omegaZ: motion.angularVelZ ?? 0,
    shakeG: motion.shakeG,
  };
}

/**
 * Higgins (1975) / Mahony et al. (2008) 3D complementary IMU gravity filter.
 * Propagates previous 3D gravity forward via gyroscope angular rate (`g - (omega x g) dt`),
 * adaptively scales down accelerometer trust during high-G linear shakes so running
 * does not corrupt perceived "down", and outputs normalized 3D gravity + D'Alembert inertia.
 */
export function fuseImuMotionSample(input: RawMotionSampleInput): ComputedMotionSample {
  const angle = input.orientationAngleDeg ?? 0;
  const dt = clamp(input.dt ?? 0.016, 0.004, 0.25);

  const gSign = input.properAcceleration ? -1 : 1;
  const rawAx = input.ax * gSign;
  const rawAy = input.ay * gSign;
  const rawAz = input.az * gSign;
  const { sx, sy } = rotateDeviceToScreen(rawAx, rawAy, angle);
  // Device +z points toward viewer; screen +z points into screen away from viewer.
  const sz = -rawAz;

  const totalAccelMs2 = Math.hypot(sx, sy, sz);
  const accNorm = totalAccelMs2 > 1e-4
    ? { x: sx / totalAccelMs2, y: sy / totalAccelMs2, z: sz / totalAccelMs2 }
    : { x: 0, y: 1, z: 0 };

  const prevX = input.prevGravityX ?? input.prevTiltX ?? 0;
  const prevY = input.prevGravityY ?? input.prevTiltY ?? 1;
  const prevZ =
    input.prevGravityZ ??
    Math.sqrt(Math.max(0, 1 - Math.min(1, prevX * prevX + prevY * prevY)));
  const prevNorm = normalize3(prevX, prevY, prevZ);

  let predX = prevNorm.x;
  let predY = prevNorm.y;
  let predZ = prevNorm.z;
  let omegaZ = 0;

  const hasGyro =
    typeof input.rotAlphaDegS === 'number' &&
    typeof input.rotBetaDegS === 'number' &&
    typeof input.rotGammaDegS === 'number';
  if (hasGyro) {
    const { wx, wy, wz } = rotateGyroToScreenRad(
      input.rotAlphaDegS!,
      input.rotBetaDegS!,
      input.rotGammaDegS!,
      angle,
    );
    omegaZ = wz;
    // Apparent gravity rotates opposite to body angular velocity: dg/dt = -omega x g
    const cx = wy * prevNorm.z - wz * prevNorm.y;
    const cy = wz * prevNorm.x - wx * prevNorm.z;
    const cz = wx * prevNorm.y - wy * prevNorm.x;
    const pred = normalize3(prevNorm.x - cx * dt, prevNorm.y - cy * dt, prevNorm.z - cz * dt);
    predX = pred.x;
    predY = pred.y;
    predZ = pred.z;
  }

  // Adaptive accelerometer fusion weight (Mahony / Madgwick dynamic linear-jerk gate):
  // High confidence (alpha = 0.22) near 1g; attenuates down to 0.025 under heavy running/shake.
  const totalG = totalAccelMs2 / GRAVITY_MS2;
  const dynErr = Math.abs(totalG - 1);
  const baseAlpha = hasGyro ? 0.14 : 0.24;
  const trustScale = dynErr > 0.15 ? clamp(1 - (dynErr - 0.15) * 1.4, 0.12, 1) : 1;
  const alphaAcc = clamp(baseAlpha * trustScale * (dt / 0.016 > 1 ? 1.35 : 1), 0.02, 0.45);

  const fused = normalize3(
    predX * (1 - alphaAcc) + accNorm.x * alphaAcc,
    predY * (1 - alphaAcc) + accNorm.y * alphaAcc,
    predZ * (1 - alphaAcc) + accNorm.z * alphaAcc,
  );

  // D'Alembert inertial acceleration in screen frame (-linAccel / g)
  let accelX: number;
  let accelY: number;
  let accelZ: number;
  let linMag: number;
  if (typeof input.linAx === 'number' && typeof input.linAy === 'number') {
    const lin = rotateDeviceToScreen(input.linAx, input.linAy, angle);
    const linSz = typeof input.linAz === 'number' ? -input.linAz : 0;
    accelX = clamp(-lin.sx / GRAVITY_MS2, -3, 3);
    accelY = clamp(-lin.sy / GRAVITY_MS2, -3, 3);
    accelZ = clamp(-linSz / GRAVITY_MS2, -3, 3);
    linMag = Math.hypot(accelX, accelY, accelZ);
  } else {
    const gNormX = sx / GRAVITY_MS2;
    const gNormY = sy / GRAVITY_MS2;
    const gNormZ = sz / GRAVITY_MS2;
    accelX = clamp(fused.x - gNormX, -3, 3);
    accelY = clamp(fused.y - gNormY, -3, 3);
    accelZ = clamp(fused.z - gNormZ, -3, 3);
    linMag = Math.max(Math.hypot(accelX, accelY, accelZ), dynErr);
  }

  const instShake = Math.max(0, linMag - 0.04);
  const prevShake = input.prevShakeG ?? 0;
  const shakeG = clamp(Math.max(instShake, prevShake * Math.exp(-dt * 4.5)), 0, 4);
  const inPlaneGravityMag = Math.min(1, Math.hypot(fused.x, fused.y));
  const gravityAngleRad = Math.atan2(fused.x, fused.y);

  return {
    tiltX: fused.x,
    tiltY: fused.y,
    joltX: accelX,
    joltY: accelY,
    shakeG,
    gravityX: fused.x,
    gravityY: fused.y,
    gravityZ: fused.z,
    inPlaneGravityMag,
    gravityAngleRad,
    accelX,
    accelY,
    accelZ,
    angularVelZ: omegaZ,
  };
}

/**
 * Backward-compatible alias for `fuseImuMotionSample`.
 */
export function computeScreenMotionSample(input: RawMotionSampleInput): ComputedMotionSample {
  return fuseImuMotionSample(input);
}

/**
 * Full 3D Euler ZXY gravity projection from `deviceorientation` angles
 * (`gamma` left/right tilt [-90, 90], `beta` front/back [-180, 180]),
 * rotated into active viewport orientation so upright, lateral tilt, flat,
 * and inverted attitudes map smoothly onto the 3D unit sphere.
 */
export function computeOrientationGravity3D(
  gammaDeg: number,
  betaDeg: number,
  orientationAngleDeg = 0,
): { gravityX: number; gravityY: number; gravityZ: number } {
  const gRad = clamp(gammaDeg, -90, 90) * DEG2RAD;
  const bRad = clamp(betaDeg, -180, 180) * DEG2RAD;
  const rawX = Math.sin(gRad) * Math.cos(bRad) + Math.sin(gRad) * (1 - Math.abs(Math.cos(bRad)));
  const rawY = Math.sin(bRad);
  const rawZ = Math.cos(bRad) * Math.cos(gRad);

  const norm = ((Math.round(orientationAngleDeg / 90) * 90) % 360 + 360) % 360;
  let sx = rawX;
  let sy = rawY;
  if (norm === 90) {
    sx = -rawY;
    sy = rawX;
  } else if (norm === 180) {
    sx = -rawX;
    sy = -rawY;
  } else if (norm === 270) {
    sx = rawY;
    sy = -rawX;
  }
  const u = normalize3(sx, sy, rawZ);
  return { gravityX: u.x, gravityY: u.y, gravityZ: u.z };
}

/**
 * Fallback 2D tilt projection from Euler angles (`gamma` left/right, `beta` front/back)
 * when a device exposes `deviceorientation` without `accelerationIncludingGravity`.
 */
export function computeOrientationTilt(
  gammaDeg: number,
  betaDeg: number,
  orientationAngleDeg = 0,
): { tiltX: number; tiltY: number } {
  const radG = clamp(gammaDeg, -90, 90) * DEG2RAD;
  const radB = clamp(betaDeg, -180, 180) * DEG2RAD;
  const rawX = Math.sin(radG);
  const rawY = Math.sin(radB);
  const norm = ((Math.round(orientationAngleDeg / 90) * 90) % 360 + 360) % 360;
  if (norm === 90) return { tiltX: clamp(-rawY, -1, 1), tiltY: clamp(rawX, -1, 1) };
  if (norm === 180) return { tiltX: clamp(-rawX, -1, 1), tiltY: clamp(-rawY, -1, 1) };
  if (norm === 270) return { tiltX: clamp(rawY, -1, 1), tiltY: clamp(-rawX, -1, 1) };
  return { tiltX: clamp(rawX, -1, 1), tiltY: clamp(rawY, -1, 1) };
}

interface GenericSensorLike {
  x?: number | null;
  y?: number | null;
  z?: number | null;
  addEventListener: (type: 'reading' | 'error', listener: () => void) => void;
  removeEventListener?: (type: 'reading' | 'error', listener: () => void) => void;
  start: () => void;
  stop: () => void;
}

export class DeviceMotionController {
  private state: MotionPhysicsState;
  private statusListeners = new Set<(state: MotionPhysicsState) => void>();
  private lastSampleAt = 0;
  private started = false;
  private listenersAttached = false;
  private gestureHookAttached = false;
  private requesting = false;
  private lastStatusKey = '';
  private simulatedTiltDeg: number | null = null;

  private gravitySensor: GenericSensorLike | null = null;
  private linearSensor: GenericSensorLike | null = null;
  private gyroSensor: GenericSensorLike | null = null;

  constructor() {
    const mobile = isLikelyMobileDevice();
    const hasEvents =
      typeof window !== 'undefined' &&
      ('DeviceMotionEvent' in window ||
        'DeviceOrientationEvent' in window ||
        'GravitySensor' in window);
    const permission: MotionPermissionState = !hasEvents
      ? 'unsupported'
      : needsMotionPermission()
        ? 'prompt'
        : 'granted';
    this.state = {
      ...DEFAULT_MOTION_STATE,
      mobile,
      permission,
    };
  }

  public setSimulatedTilt(angleDeg: number | null, pitchFromVerticalDeg = 0): void {
    if (angleDeg === null || !Number.isFinite(angleDeg)) {
      this.simulatedTiltDeg = null;
      if (this.state.sensorSource === 'simulated') {
        this.state = {
          ...DEFAULT_MOTION_STATE,
          mobile: this.state.mobile,
          permission: this.state.permission,
        };
        this.emitStatusIfChanged();
      }
      return;
    }

    const prevGx = this.state.gravityX ?? this.state.tiltX;
    const prevGy = this.state.gravityY ?? this.state.tiltY;
    const rollRad = clamp(angleDeg, -180, 180) * DEG2RAD;
    const pitchRad = clamp(pitchFromVerticalDeg, -89, 89) * DEG2RAD;
    const cosPitch = Math.cos(pitchRad);
    const gx = Math.sin(rollRad) * cosPitch;
    const gy = Math.cos(rollRad) * cosPitch;
    const gz = Math.sin(pitchRad);
    const u = normalize3(gx, gy, gz);

    this.simulatedTiltDeg = angleDeg;
    this.lastSampleAt = typeof performance !== 'undefined' ? performance.now() : 0;

    // Brief tangential/angular kick when the simulated tilt slider is scrubbed rapidly
    const dGx = u.x - prevGx;
    const dGy = u.y - prevGy;
    const kickMag = Math.hypot(dGx, dGy);
    const jx = clamp(dGx * 2.2, -2.5, 2.5);
    const jy = clamp(dGy * 2.2, -2.5, 2.5);

    this.state = {
      ...this.state,
      active: true,
      tiltX: u.x,
      tiltY: u.y,
      gravityX: u.x,
      gravityY: u.y,
      gravityZ: u.z,
      inPlaneGravityMag: Math.min(1, Math.hypot(u.x, u.y)),
      gravityAngleRad: Math.atan2(u.x, u.y),
      joltX: jx,
      joltY: jy,
      accelX: jx,
      accelY: jy,
      accelZ: 0,
      angularVelZ: clamp((dGx * prevGy - dGy * prevGx) * 8, -12, 12),
      shakeG: clamp(Math.max(kickMag * 2.1, this.state.shakeG * 0.72), 0, 3.5),
      sensorSource: 'simulated',
    };
    this.emitStatusIfChanged();
  }

  public getSimulatedTiltDeg(): number | null {
    return this.simulatedTiltDeg;
  }

  public getState(): MotionPhysicsState {
    if (this.state.active && this.lastSampleAt > 0 && typeof performance !== 'undefined') {
      const idleSec = (performance.now() - this.lastSampleAt) / 1000;
      if (idleSec > 0.25) {
        const decay = Math.exp(-(idleSec - 0.25) * 4.5);
        this.state.joltX *= decay;
        this.state.joltY *= decay;
        this.state.accelX = (this.state.accelX ?? this.state.joltX) * decay;
        this.state.accelY = (this.state.accelY ?? this.state.joltY) * decay;
        this.state.accelZ = (this.state.accelZ ?? 0) * decay;
        this.state.angularVelZ = (this.state.angularVelZ ?? 0) * decay;
        this.state.shakeG *= decay;
      }
    }
    return this.state;
  }

  public subscribe(cb: (state: MotionPhysicsState) => void): () => void {
    this.statusListeners.add(cb);
    cb({ ...this.state });
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  private emitStatusIfChanged(): void {
    const key = `${this.state.active}|${this.state.mobile}|${this.state.permission}|${this.state.sensorSource ?? 'none'}`;
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    const snap = { ...this.state };
    for (const cb of this.statusListeners) {
      cb(snap);
    }
  }

  private applyComputedSample(res: ComputedMotionSample, source: MotionSensorSource): void {
    if (this.simulatedTiltDeg !== null) return;
    this.state.active = true;
    this.state.permission = 'granted';
    this.state.tiltX = res.tiltX;
    this.state.tiltY = res.tiltY;
    this.state.gravityX = res.gravityX;
    this.state.gravityY = res.gravityY;
    this.state.gravityZ = res.gravityZ;
    this.state.inPlaneGravityMag = res.inPlaneGravityMag;
    this.state.gravityAngleRad = res.gravityAngleRad;
    this.state.joltX = res.joltX;
    this.state.joltY = res.joltY;
    this.state.accelX = res.accelX;
    this.state.accelY = res.accelY;
    this.state.accelZ = res.accelZ;
    this.state.angularVelZ = res.angularVelZ;
    this.state.shakeG = res.shakeG;
    this.state.sensorSource = source;
    this.emitStatusIfChanged();
  }

  private onGenericGravityReading = (): void => {
    const g = this.gravitySensor;
    if (!g || typeof g.x !== 'number' || typeof g.y !== 'number') return;
    const now = performance.now();
    const dt = this.lastSampleAt > 0 ? (now - this.lastSampleAt) / 1000 : 0.016;
    this.lastSampleAt = now;

    const lin = this.linearSensor;
    const gyro = this.gyroSensor;
    const res = fuseImuMotionSample({
      ax: g.x,
      ay: g.y,
      az: typeof g.z === 'number' ? g.z : 0,
      linAx: typeof lin?.x === 'number' ? lin.x : null,
      linAy: typeof lin?.y === 'number' ? lin.y : null,
      linAz: typeof lin?.z === 'number' ? lin.z : null,
      rotBetaDegS: typeof gyro?.x === 'number' ? gyro.x / DEG2RAD : null,
      rotGammaDegS: typeof gyro?.y === 'number' ? gyro.y / DEG2RAD : null,
      rotAlphaDegS: typeof gyro?.z === 'number' ? gyro.z / DEG2RAD : null,
      orientationAngleDeg: getScreenOrientationDeg(),
      properAcceleration: true,
      prevGravityX: this.state.gravityX ?? this.state.tiltX,
      prevGravityY: this.state.gravityY ?? this.state.tiltY,
      prevGravityZ: this.state.gravityZ ?? 0,
      prevShakeG: this.state.shakeG,
      dt,
    });
    this.applyComputedSample(res, 'generic-sensor');
  };

  private onDeviceMotion = (ev: DeviceMotionEvent): void => {
    if (this.simulatedTiltDeg !== null) return;
    const acc = ev.accelerationIncludingGravity ?? ev.acceleration;
    if (!acc) return;
    const ax = acc.x;
    const ay = acc.y;
    const az = acc.z;
    if (typeof ax !== 'number' || typeof ay !== 'number') return;

    const now = performance.now();
    // Skip if Generic Sensor delivered a reading within the last 120ms
    if (this.state.sensorSource === 'generic-sensor' && now - this.lastSampleAt < 120) return;
    const dt = this.lastSampleAt > 0 ? (now - this.lastSampleAt) / 1000 : 0.016;
    this.lastSampleAt = now;

    const lin = ev.acceleration;
    const rot = ev.rotationRate;
    const res = fuseImuMotionSample({
      ax,
      ay,
      az: typeof az === 'number' ? az : 0,
      linAx: typeof lin?.x === 'number' ? lin.x : null,
      linAy: typeof lin?.y === 'number' ? lin.y : null,
      linAz: typeof lin?.z === 'number' ? lin.z : null,
      rotAlphaDegS: typeof rot?.alpha === 'number' ? rot.alpha : null,
      rotBetaDegS: typeof rot?.beta === 'number' ? rot.beta : null,
      rotGammaDegS: typeof rot?.gamma === 'number' ? rot.gamma : null,
      orientationAngleDeg: getScreenOrientationDeg(),
      properAcceleration: Boolean(ev.accelerationIncludingGravity && !isAppleMobileDevice()),
      prevGravityX: this.state.gravityX ?? this.state.tiltX,
      prevGravityY: this.state.gravityY ?? this.state.tiltY,
      prevGravityZ: this.state.gravityZ ?? 0,
      prevShakeG: this.state.shakeG,
      dt,
    });
    this.applyComputedSample(res, 'devicemotion-fused');
  };

  private onDeviceOrientation = (ev: DeviceOrientationEvent): void => {
    if (this.simulatedTiltDeg !== null) return;
    if (typeof ev.gamma !== 'number' || typeof ev.beta !== 'number') return;
    const now = performance.now();
    if (
      this.state.active &&
      (this.state.sensorSource === 'generic-sensor' ||
        this.state.sensorSource === 'devicemotion-fused') &&
      now - this.lastSampleAt < 180
    ) {
      return;
    }

    const prevX = this.state.gravityX ?? this.state.tiltX;
    const prevY = this.state.gravityY ?? this.state.tiltY;
    const prevZ = this.state.gravityZ ?? 0;
    const g3 = computeOrientationGravity3D(ev.gamma, ev.beta, getScreenOrientationDeg());
    const smoothed = normalize3(
      prevX * 0.72 + g3.gravityX * 0.28,
      prevY * 0.72 + g3.gravityY * 0.28,
      prevZ * 0.72 + g3.gravityZ * 0.28,
    );
    const dx = smoothed.x - prevX;
    const dy = smoothed.y - prevY;
    const dt = this.lastSampleAt > 0 ? clamp((now - this.lastSampleAt) / 1000, 0.008, 0.2) : 0.016;
    this.lastSampleAt = now;

    this.state.active = true;
    this.state.permission = 'granted';
    this.state.tiltX = smoothed.x;
    this.state.tiltY = smoothed.y;
    this.state.gravityX = smoothed.x;
    this.state.gravityY = smoothed.y;
    this.state.gravityZ = smoothed.z;
    this.state.inPlaneGravityMag = Math.min(1, Math.hypot(smoothed.x, smoothed.y));
    this.state.gravityAngleRad = Math.atan2(smoothed.x, smoothed.y);
    this.state.joltX = clamp(dx * 2.5, -2.5, 2.5);
    this.state.joltY = clamp(dy * 2.5, -2.5, 2.5);
    this.state.accelX = this.state.joltX;
    this.state.accelY = this.state.joltY;
    this.state.accelZ = 0;
    this.state.angularVelZ = clamp((dx * prevY - dy * prevX) / dt, -12, 12);
    this.state.shakeG = clamp(Math.max(Math.hypot(dx, dy) * 3.2, this.state.shakeG * 0.85), 0, 3);
    this.state.sensorSource = 'deviceorientation';
    this.emitStatusIfChanged();
  };

  private onFirstUserGesture = (): void => {
    if (this.state.permission === 'prompt') {
      void this.requestPermission();
    }
  };

  private attachGenericSensors(): void {
    if (typeof window === 'undefined') return;
    const winAny = window as unknown as {
      GravitySensor?: new (opts?: { frequency?: number }) => GenericSensorLike;
      LinearAccelerationSensor?: new (opts?: { frequency?: number }) => GenericSensorLike;
      Gyroscope?: new (opts?: { frequency?: number }) => GenericSensorLike;
    };
    try {
      if (typeof winAny.GravitySensor === 'function') {
        const gs = new winAny.GravitySensor({ frequency: 60 });
        gs.addEventListener('reading', this.onGenericGravityReading);
        gs.addEventListener('error', () => {
          try {
            gs.stop();
          } catch {
            // ignore
          }
          this.gravitySensor = null;
        });
        gs.start();
        this.gravitySensor = gs;
      }
      if (typeof winAny.LinearAccelerationSensor === 'function') {
        const ls = new winAny.LinearAccelerationSensor({ frequency: 60 });
        ls.addEventListener('error', () => {
          this.linearSensor = null;
        });
        ls.start();
        this.linearSensor = ls;
      }
      if (typeof winAny.Gyroscope === 'function') {
        const gyro = new winAny.Gyroscope({ frequency: 60 });
        gyro.addEventListener('error', () => {
          this.gyroSensor = null;
        });
        gyro.start();
        this.gyroSensor = gyro;
      }
    } catch {
      // Permissions Policy / insecure context can block Generic Sensor API; DeviceMotion fallback stays active
      this.gravitySensor = null;
      this.linearSensor = null;
      this.gyroSensor = null;
    }
  }

  private detachGenericSensors(): void {
    for (const s of [this.gravitySensor, this.linearSensor, this.gyroSensor]) {
      if (!s) continue;
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    this.gravitySensor = null;
    this.linearSensor = null;
    this.gyroSensor = null;
  }

  private attachSensorListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    window.addEventListener('devicemotion', this.onDeviceMotion, { passive: true });
    window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
    (window as unknown as {
      __WFX_NATIVE_SENSORS__?: {
        push?: (sample: NativeSensorBridgePayload) => void;
      };
    }).__WFX_NATIVE_SENSORS__ = {
      push: (sample: NativeSensorBridgePayload) => {
        if (this.simulatedTiltDeg !== null) return;
        const gx = typeof sample.gx === 'number' ? sample.gx : this.state.gravityX ?? 0;
        const gy = typeof sample.gy === 'number' ? sample.gy : this.state.gravityY ?? 1;
        const gz = typeof sample.gz === 'number' ? sample.gz : this.state.gravityZ ?? 0;
        const norm = normalize3(gx, gy, gz);
        const ix = typeof sample.ix === 'number' ? clamp(sample.ix, -3, 3) : 0;
        const iy = typeof sample.iy === 'number' ? clamp(sample.iy, -3, 3) : 0;
        const iz = typeof sample.iz === 'number' ? clamp(sample.iz, -3, 3) : 0;
        const inPlane = Math.min(1, Math.hypot(norm.x, norm.y));
        const res: ComputedMotionSample = {
          tiltX: clamp(norm.x, -1, 1),
          tiltY: clamp(norm.y, -1, 1),
          gravityX: norm.x,
          gravityY: norm.y,
          gravityZ: norm.z,
          inPlaneGravityMag: inPlane,
          gravityAngleRad: Math.atan2(norm.x, norm.y),
          joltX: ix,
          joltY: iy,
          shakeG: Math.hypot(ix, iy, iz),
          accelX: ix,
          accelY: iy,
          accelZ: iz,
          angularVelZ: 0,
        };
        this.lastSampleAt = performance.now();
        this.applyComputedSample(res, 'native-bridge');
      },
    };
    this.attachGenericSensors();
    this.listenersAttached = true;
  }

  private detachGestureHook(): void {
    if (!this.gestureHookAttached || typeof window === 'undefined') return;
    window.removeEventListener('click', this.onFirstUserGesture);
    window.removeEventListener('touchend', this.onFirstUserGesture);
    this.gestureHookAttached = false;
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.state.mobile = isLikelyMobileDevice();

    if (this.state.permission === 'unsupported') {
      this.emitStatusIfChanged();
      return;
    }

    if (this.state.permission === 'granted') {
      this.attachSensorListeners();
      this.emitStatusIfChanged();
      return;
    }

    // iOS Safari requires requestPermission() inside a direct click or touchend user activation
    if (!this.gestureHookAttached) {
      window.addEventListener('click', this.onFirstUserGesture, { passive: true });
      window.addEventListener('touchend', this.onFirstUserGesture, { passive: true });
      this.gestureHookAttached = true;
    }
    this.emitStatusIfChanged();
  }

  public async requestPermission(): Promise<MotionPermissionState> {
    if (typeof window === 'undefined') return 'unsupported';
    if (this.state.permission === 'granted' || this.state.permission === 'unsupported') {
      return this.state.permission;
    }
    if (this.requesting) return this.state.permission;
    this.requesting = true;

    try {
      const winMotion = window as unknown as {
        DeviceMotionEvent?: { requestPermission?: () => Promise<string> };
        DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
      };
      const dm = winMotion.DeviceMotionEvent;
      const doEvt = winMotion.DeviceOrientationEvent;
      let res = 'granted';
      if (dm && typeof dm.requestPermission === 'function') {
        res = await dm.requestPermission();
      } else if (doEvt && typeof doEvt.requestPermission === 'function') {
        res = await doEvt.requestPermission();
      }
      if (res === 'granted') {
        this.state.permission = 'granted';
        this.detachGestureHook();
        this.attachSensorListeners();
      } else {
        this.state.permission = 'denied';
        this.detachGestureHook();
      }
    } catch {
      // Calling requestPermission outside a valid user activation throws; keep hooks active for next click/tap
      if (this.state.permission !== 'granted') {
        this.state.permission = 'prompt';
      }
    } finally {
      this.requesting = false;
      this.emitStatusIfChanged();
    }

    return this.state.permission;
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    this.detachGestureHook();
    this.detachGenericSensors();
    if (this.listenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.onDeviceMotion);
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
      this.listenersAttached = false;
    }
    if (this.simulatedTiltDeg === null) {
      this.state.active = false;
      this.state.sensorSource = 'none';
    }
    this.emitStatusIfChanged();
  }
}
