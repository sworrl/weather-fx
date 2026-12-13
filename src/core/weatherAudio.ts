// SPDX-License-Identifier: AGPL-3.0-only

import type { WeatherCondition } from './weatherCatalog';

export interface WeatherAudioUpdate {
  enabled: boolean;
  condition: WeatherCondition;
  intensity: number;
  windMph: number;
}

/**
 * Pure procedural Web Audio API soundscape synthesizer (zero external audio files).
 * Remains muted and allocates no AudioContext until explicitly enabled by user interaction.
 */
export class WeatherAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;
  private rumbleGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private muted = true;
  private lastThunderAt = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
    return typeof w.AudioContext === 'function' || typeof w.webkitAudioContext === 'function';
  }

  private ensureGraph(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (typeof Ctor !== 'function') return false;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      // 3-second decorrelated pink-tinted noise buffer
      const sr = Math.max(22050, ctx.sampleRate || 44100);
      const len = sr * 3;
      const buf = ctx.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const wNoise = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + wNoise * 0.029;
        b1 = 0.985 * b1 + wNoise * 0.032;
        b2 = 0.950 * b2 + wNoise * 0.048;
        ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + wNoise * 0.14) * 0.55));
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      // Rain / precip bandpass filter
      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'bandpass';
      rFilter.frequency.value = 1850;
      rFilter.Q.value = 0.65;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;
      src.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(master);

      // Wind / vortex resonant sweep filter
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 340;
      wFilter.Q.value = 2.4;
      const wGain = ctx.createGain();
      wGain.gain.value = 0;
      src.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);

      // Infrasonic vortex / thunder sub-oscillator
      const rOsc = ctx.createOscillator();
      rOsc.type = 'triangle';
      rOsc.frequency.value = 46;
      const rOscGain = ctx.createGain();
      rOscGain.gain.value = 0;
      rOsc.connect(rOscGain);
      rOscGain.connect(master);

      src.start();
      rOsc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.rainFilter = rFilter;
      this.rainGain = rGain;
      this.windFilter = wFilter;
      this.windGain = wGain;
      this.rumbleOsc = rOsc;
      this.rumbleGain = rOscGain;
      this.noiseSource = src;
      return true;
    } catch {
      return false;
    }
  }

  public async setMuted(muted: boolean): Promise<boolean> {
    this.muted = muted;
    if (!muted && !this.ensureGraph()) {
      this.muted = true;
      return true;
    }
    if (!this.ctx || !this.masterGain) return this.muted;
    if (!muted && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* ignore */
      }
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, now, 0.12);
    return this.muted;
  }

  public update(state: WeatherAudioUpdate): void {
    if (this.muted || !this.ctx || !this.masterGain || !state.enabled) return;
    const now = this.ctx.currentTime;
    const inten = Math.max(0.05, Math.min(1, state.intensity));
    const windNorm = Math.max(0, Math.min(1, state.windMph / 85));
    const c = state.condition;

    const hasRain =
      c === 'rain' ||
      c === 'freezing_rain' ||
      c === 'storm' ||
      c === 'hail' ||
      c === 'hurricane' ||
      c === 'sleet';
    const rainAmt = hasRain ? (c === 'hurricane' || c === 'storm' ? 0.52 + inten * 0.48 : 0.18 + inten * 0.65) : c === 'wildfire' ? 0.14 : 0;
    const rainFreq = c === 'wildfire' ? 3200 : c === 'hail' || c === 'sleet' ? 2600 : 1200 + inten * 1100;

    this.rainFilter?.frequency.setTargetAtTime(rainFreq, now, 0.25);
    this.rainGain?.gain.setTargetAtTime(rainAmt * 0.36, now, 0.2);

    const windAmt =
      c === 'tornado' || c === 'hurricane' || c === 'blizzard' || c === 'sandstorm' || c === 'wind'
        ? Math.max(0.32, windNorm * 0.95)
        : windNorm * 0.42;
    const windFreq = 220 + windNorm * 580;
    this.windFilter?.frequency.setTargetAtTime(windFreq, now, 0.35);
    this.windGain?.gain.setTargetAtTime(windAmt * 0.28, now, 0.25);

    const rumbleAmt = c === 'tornado' ? 0.32 + inten * 0.35 : c === 'hurricane' ? 0.22 + inten * 0.24 : 0;
    this.rumbleGain?.gain.setTargetAtTime(rumbleAmt * 0.22, now, 0.3);
    this.rumbleOsc?.frequency.setTargetAtTime(c === 'tornado' ? 42 + inten * 14 : 52, now, 0.3);
  }

  public triggerThunder(strength = 0.7): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const nowMs = Date.now();
    if (nowMs - this.lastThunderAt < 900) return;
    this.lastThunderAt = nowMs;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(64, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 1.8);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 140;
      const amp = Math.max(0.08, Math.min(0.45, strength * 0.4));
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 2.4);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.5);
    } catch {
      /* ignore */
    }
  }

  public destroy(): void {
    try {
      this.noiseSource?.stop();
      this.rumbleOsc?.stop();
      void this.ctx?.close();
    } catch {
      /* ignore */
    }
    this.ctx = null;
    this.masterGain = null;
    this.rainFilter = null;
    this.rainGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.rumbleOsc = null;
    this.rumbleGain = null;
    this.noiseSource = null;
  }
}
