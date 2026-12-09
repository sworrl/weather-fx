// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Browser accelerometer / device-motion controller for liquid slosh and snow physics.
 * Reads standard `devicemotion` / `deviceorientation` events when running on a mobile
 * device or when hardware motion sensors fire, rotates axes into screen coordinates,
 * and separates gravity tilt from dynamic jolt/running impulses.
 */

export type MotionPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface MotionPhysicsState {
  /** True once live accelerometer/orientation events are active or hardware sensors fire. */
  active: boolean;
  /** True when heuristic checks detect a mobile / touch-primary viewport or UA. */
  mobile: boolean;
  /** Permission state (relevant on iOS Safari where explicit gesture permission is required). */
  permission: MotionPermissionState;
  /** Normalized screen-right lateral gravity component (-1..1, + = tilted right). */
  tiltX: number;
  /** Normalized screen-down vertical gravity component (-1..1, +1 = upright). */
  tiltY: number;
  /** Screen-right dynamic linear acceleration jolt in g (-3..3). */
  joltX: number;
  /** Screen-down dynamic linear acceleration jolt in g (-3..3, e.g. footsteps while running). */
  joltY: number;
  /** Smoothed dynamic shake/stride magnitude in g (0..4). */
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
};

export interface RawMotionSampleInput {
  ax: number;
  ay: number;
  az: number;
  linAx?: number | null | undefined;
  linAy?: number | null | undefined;
  linAz?: number | null | undefined;
  orientationAngleDeg?: number | undefined;
  prevTiltX?: number | undefined;
  prevTiltY?: number | undefined;
  prevShakeG?: number | undefined;
  dt?: number | undefined;
}

export interface ComputedMotionSample {
  tiltX: number;
  tiltY: number;
  joltX: number;
  joltY: number;
  shakeG: number;
}

const GRAVITY_MS2 = 9.81;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function rotateDeviceToScreen(x: number, y: number, angleDeg: number): { sx: number; sy: number } {
  const norm = ((Math.round(angleDeg / 90) * 90) % 360 + 360) % 360;
  // Standard DeviceMotion portrait frame: +x right, +y up toward top of screen.
  // Convert to screen coords where +sx = right, +sy = down (gravity pointing downward = +1).
  if (norm === 90) {
    return { sx: -y, sy: -x };
  }
  if (norm === 180) {
    return { sx: -x, sy: y };
  }
  if (norm === 270) {
    return { sx: y, sy: x };
  }
  return { sx: x, sy: -y };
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
 * Converts raw DeviceMotion axes into screen-aligned normalized tilt (-1..1)
 * and dynamic linear acceleration jolts (in units of g).
 */
export function computeScreenMotionSample(input: RawMotionSampleInput): ComputedMotionSample {
  const angle = input.orientationAngleDeg ?? 0;
  const dt = Math.max(0.005, Math.min(0.25, input.dt ?? 0.016));
  const { sx, sy } = rotateDeviceToScreen(input.ax, input.ay, angle);

  // Rotate from upward-to-screen gravity norm so resting upright yields tiltX=0, tiltY=1
  const gNormX = clamp(sx / GRAVITY_MS2, -1.25, 1.25);
  const gNormY = clamp(sy / GRAVITY_MS2, -1.25, 1.25);

  const prevTX = input.prevTiltX ?? 0;
  const prevTY = input.prevTiltY ?? 1;
  const lpfAlpha = 0.22;
  const tiltX = clamp(prevTX * (1 - lpfAlpha) + clamp(gNormX, -1, 1) * lpfAlpha, -1, 1);
  const tiltY = clamp(prevTY * (1 - lpfAlpha) + clamp(gNormY, -1, 1) * lpfAlpha, -1, 1);

  let joltX: number;
  let joltY: number;
  let linMag: number;
  if (typeof input.linAx === 'number' && typeof input.linAy === 'number') {
    const lin = rotateDeviceToScreen(input.linAx, input.linAy, angle);
    joltX = clamp(lin.sx / GRAVITY_MS2, -3, 3);
    joltY = clamp(lin.sy / GRAVITY_MS2, -3, 3);
    const linZ = typeof input.linAz === 'number' ? input.linAz / GRAVITY_MS2 : 0;
    linMag = Math.hypot(joltX, joltY, linZ);
  } else {
    joltX = clamp(gNormX - tiltX, -3, 3);
    joltY = clamp(gNormY - tiltY, -3, 3);
    const totalG = Math.hypot(input.ax, input.ay, input.az) / GRAVITY_MS2;
    linMag = Math.max(Math.hypot(joltX, joltY), Math.abs(totalG - 1));
  }

  const instShake = Math.max(0, linMag - 0.04);
  const prevShake = input.prevShakeG ?? 0;
  const shakeG = clamp(Math.max(instShake, prevShake * Math.exp(-dt * 4.5)), 0, 4);

  return { tiltX, tiltY, joltX, joltY, shakeG };
}

/**
 * Fallback tilt computation from Euler angles (`gamma` left/right, `beta` front/back)
 * when a device exposes `deviceorientation` without `accelerationIncludingGravity`.
 */
export function computeOrientationTilt(
  gammaDeg: number,
  betaDeg: number,
  orientationAngleDeg = 0,
): { tiltX: number; tiltY: number } {
  const radG = (clamp(gammaDeg, -90, 90) * Math.PI) / 180;
  const radB = (clamp(betaDeg, -90, 90) * Math.PI) / 180;
  const rawX = Math.sin(radG);
  const rawY = Math.sin(radB);
  const norm = ((Math.round(orientationAngleDeg / 90) * 90) % 360 + 360) % 360;
  if (norm === 90) return { tiltX: clamp(-rawY, -1, 1), tiltY: clamp(rawX, -1, 1) };
  if (norm === 180) return { tiltX: clamp(-rawX, -1, 1), tiltY: clamp(-rawY, -1, 1) };
  if (norm === 270) return { tiltX: clamp(rawY, -1, 1), tiltY: clamp(-rawX, -1, 1) };
  return { tiltX: clamp(rawX, -1, 1), tiltY: clamp(rawY, -1, 1) };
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

  constructor() {
    const mobile = isLikelyMobileDevice();
    const hasEvents = typeof window !== 'undefined' && ('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window);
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

  public getState(): MotionPhysicsState {
    if (this.state.active && this.lastSampleAt > 0) {
      const idleSec = (performance.now() - this.lastSampleAt) / 1000;
      if (idleSec > 0.25) {
        const decay = Math.exp(-(idleSec - 0.25) * 4.5);
        this.state.joltX *= decay;
        this.state.joltY *= decay;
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
    const key = `${this.state.active}|${this.state.mobile}|${this.state.permission}`;
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    const snap = { ...this.state };
    for (const cb of this.statusListeners) {
      cb(snap);
    }
  }

  private onDeviceMotion = (ev: DeviceMotionEvent): void => {
    const acc = ev.accelerationIncludingGravity ?? ev.acceleration;
    if (!acc) return;
    const ax = acc.x;
    const ay = acc.y;
    const az = acc.z;
    if (typeof ax !== 'number' || typeof ay !== 'number') return;

    const now = performance.now();
    const dt = this.lastSampleAt > 0 ? (now - this.lastSampleAt) / 1000 : 0.016;
    this.lastSampleAt = now;

    const lin = ev.acceleration;
    const res = computeScreenMotionSample({
      ax,
      ay,
      az: typeof az === 'number' ? az : 0,
      linAx: typeof lin?.x === 'number' ? lin.x : null,
      linAy: typeof lin?.y === 'number' ? lin.y : null,
      linAz: typeof lin?.z === 'number' ? lin.z : null,
      orientationAngleDeg: getScreenOrientationDeg(),
      prevTiltX: this.state.tiltX,
      prevTiltY: this.state.tiltY,
      prevShakeG: this.state.shakeG,
      dt,
    });

    this.state.active = true;
    this.state.permission = 'granted';
    this.state.tiltX = res.tiltX;
    this.state.tiltY = res.tiltY;
    this.state.joltX = res.joltX;
    this.state.joltY = res.joltY;
    this.state.shakeG = res.shakeG;
    this.emitStatusIfChanged();
  };

  private onDeviceOrientation = (ev: DeviceOrientationEvent): void => {
    if (typeof ev.gamma !== 'number' || typeof ev.beta !== 'number') return;
    // Only use orientation fallback when devicemotion has not recently delivered a sample
    const now = performance.now();
    if (this.state.active && now - this.lastSampleAt < 180) return;

    const prevX = this.state.tiltX;
    const prevY = this.state.tiltY;
    const { tiltX, tiltY } = computeOrientationTilt(ev.gamma, ev.beta, getScreenOrientationDeg());
    const dx = tiltX - prevX;
    const dy = tiltY - prevY;
    this.lastSampleAt = now;

    this.state.active = true;
    this.state.permission = 'granted';
    this.state.tiltX = prevX * 0.72 + tiltX * 0.28;
    this.state.tiltY = prevY * 0.72 + tiltY * 0.28;
    this.state.joltX = clamp(dx * 2.5, -2.5, 2.5);
    this.state.joltY = clamp(dy * 2.5, -2.5, 2.5);
    this.state.shakeG = clamp(Math.max(Math.hypot(dx, dy) * 3.2, this.state.shakeG * 0.85), 0, 3);
    this.emitStatusIfChanged();
  };

  private onFirstUserGesture = (): void => {
    this.detachGestureHook();
    if (this.state.permission === 'prompt') {
      void this.requestPermission();
    }
  };

  private attachSensorListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    window.addEventListener('devicemotion', this.onDeviceMotion, { passive: true });
    window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
    this.listenersAttached = true;
  }

  private detachGestureHook(): void {
    if (!this.gestureHookAttached || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.onFirstUserGesture);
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

    // iOS Safari requires requestPermission() inside a user gesture
    if (this.state.mobile && !this.gestureHookAttached) {
      window.addEventListener('pointerdown', this.onFirstUserGesture, { passive: true, once: true });
      window.addEventListener('touchend', this.onFirstUserGesture, { passive: true, once: true });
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
    this.detachGestureHook();

    try {
      const dm = (window as unknown as {
        DeviceMotionEvent?: { requestPermission?: () => Promise<string> };
      }).DeviceMotionEvent;
      if (dm && typeof dm.requestPermission === 'function') {
        const res = await dm.requestPermission();
        if (res === 'granted') {
          this.state.permission = 'granted';
          this.attachSensorListeners();
        } else {
          this.state.permission = 'denied';
        }
      } else {
        this.state.permission = 'granted';
        this.attachSensorListeners();
      }
    } catch {
      // Calling requestPermission outside a user gesture throws; keep 'prompt' so a button tap works later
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
    if (this.listenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.onDeviceMotion);
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
      this.listenersAttached = false;
    }
    this.state.active = false;
    this.emitStatusIfChanged();
  }
}
