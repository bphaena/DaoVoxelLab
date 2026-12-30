/**
 * AudioSystem — LOCKED shared plumbing. Zero-asset procedural WebAudio SFX.
 * `play(name)` is always safe to call (no-ops until the first user gesture unlocks
 * the AudioContext, and in non-browser environments).
 */
export type SfxName =
  | 'jump'
  | 'doubleJump'
  | 'dash'
  | 'land'
  | 'wallRun'
  | 'wallKick'
  | 'grappleFire'
  | 'grappleLatch'
  | 'grappleRelease'
  | 'swordSummon'
  | 'swordDismiss'
  | 'boost'
  | 'slash'
  | 'hit'
  | 'shieldUp'
  | 'shieldBlock'
  | 'parry'
  | 'rocketFire'
  | 'explosion'
  | 'hammerSwing'
  | 'repairPop'
  | 'repairComplete'
  | 'telegraph'
  | 'fireball'
  | 'hurt'
  | 'slot'
  | 'ui'
  | 'reset'
  | 'alarmBell';

interface ToneSpec {
  type: OscillatorType | 'noise';
  f0: number; // start frequency (Hz) or noise filter cutoff
  f1: number; // end frequency
  dur: number; // seconds
  gain: number;
  delay?: number;
}

/**
 * One strike of a bronze alarm bell: the inharmonic partials of a struck bell (hum, prime, minor
 * tierce, quint, nominal and two clangy upper ones) as steady sines. The shared envelope does the
 * rest: an 8 ms attack, then each partial rings down over its own `dur`, the low ones longest.
 * A short noise tick is the clapper landing.
 */
function bellStrike(prime: number, delay: number): ToneSpec[] {
  const partial = (ratio: number, dur: number, gain: number): ToneSpec => ({ type: 'sine', f0: prime * ratio, f1: prime * ratio * 0.997, dur, gain, delay });
  return [
    partial(0.5, 2.6, 0.085),
    partial(1, 2.2, 0.15),
    partial(1.2, 1.7, 0.075),
    partial(1.5, 1.3, 0.045),
    partial(2, 1.1, 0.07),
    partial(2.76, 0.6, 0.032),
    partial(5.4, 0.28, 0.014),
    { type: 'noise', f0: 3200, f1: 900, dur: 0.045, gain: 0.06, delay },
  ];
}

const SFX: Record<SfxName, ToneSpec[]> = {
  jump: [{ type: 'sine', f0: 320, f1: 560, dur: 0.12, gain: 0.18 }],
  doubleJump: [
    { type: 'triangle', f0: 480, f1: 900, dur: 0.14, gain: 0.18 },
    { type: 'noise', f0: 2500, f1: 6000, dur: 0.1, gain: 0.06 },
  ],
  dash: [
    { type: 'noise', f0: 900, f1: 5200, dur: 0.2, gain: 0.22 },
    { type: 'sawtooth', f0: 180, f1: 90, dur: 0.14, gain: 0.07 },
  ],
  land: [{ type: 'noise', f0: 500, f1: 120, dur: 0.1, gain: 0.2 }],
  wallRun: [{ type: 'noise', f0: 1400, f1: 2400, dur: 0.25, gain: 0.08 }],
  wallKick: [
    { type: 'square', f0: 260, f1: 620, dur: 0.1, gain: 0.1 },
    { type: 'noise', f0: 1500, f1: 400, dur: 0.08, gain: 0.14 },
  ],
  grappleFire: [{ type: 'sawtooth', f0: 900, f1: 1800, dur: 0.12, gain: 0.1 }],
  grappleLatch: [
    { type: 'triangle', f0: 1400, f1: 700, dur: 0.09, gain: 0.2 },
    { type: 'sine', f0: 2100, f1: 2100, dur: 0.18, gain: 0.08, delay: 0.03 },
  ],
  grappleRelease: [{ type: 'triangle', f0: 700, f1: 350, dur: 0.1, gain: 0.1 }],
  swordSummon: [
    { type: 'sine', f0: 500, f1: 1500, dur: 0.35, gain: 0.14 },
    { type: 'triangle', f0: 1000, f1: 3000, dur: 0.3, gain: 0.06, delay: 0.05 },
  ],
  swordDismiss: [{ type: 'sine', f0: 1300, f1: 400, dur: 0.22, gain: 0.12 }],
  boost: [{ type: 'noise', f0: 600, f1: 3800, dur: 0.4, gain: 0.14 }],
  slash: [
    { type: 'noise', f0: 5000, f1: 1200, dur: 0.13, gain: 0.22 },
    { type: 'sawtooth', f0: 900, f1: 300, dur: 0.09, gain: 0.05 },
  ],
  hit: [
    { type: 'square', f0: 240, f1: 110, dur: 0.08, gain: 0.16 },
    { type: 'noise', f0: 3000, f1: 800, dur: 0.06, gain: 0.14 },
  ],
  shieldUp: [{ type: 'sine', f0: 300, f1: 640, dur: 0.16, gain: 0.12 }],
  shieldBlock: [{ type: 'triangle', f0: 520, f1: 260, dur: 0.14, gain: 0.18 }],
  parry: [
    { type: 'triangle', f0: 1568, f1: 1568, dur: 0.3, gain: 0.2 },
    { type: 'triangle', f0: 2349, f1: 2349, dur: 0.35, gain: 0.14, delay: 0.04 },
    { type: 'noise', f0: 7000, f1: 3000, dur: 0.08, gain: 0.12 },
  ],
  rocketFire: [
    { type: 'sawtooth', f0: 260, f1: 70, dur: 0.22, gain: 0.16 },
    { type: 'noise', f0: 2600, f1: 600, dur: 0.2, gain: 0.16 },
  ],
  explosion: [
    { type: 'noise', f0: 1600, f1: 60, dur: 0.7, gain: 0.5 },
    { type: 'sine', f0: 110, f1: 32, dur: 0.6, gain: 0.45 },
  ],
  hammerSwing: [{ type: 'noise', f0: 700, f1: 2200, dur: 0.12, gain: 0.1 }],
  repairPop: [
    { type: 'sine', f0: 660, f1: 990, dur: 0.07, gain: 0.16 },
    { type: 'triangle', f0: 1320, f1: 1760, dur: 0.09, gain: 0.1, delay: 0.05 },
    { type: 'noise', f0: 900, f1: 300, dur: 0.05, gain: 0.12 },
  ],
  repairComplete: [
    { type: 'triangle', f0: 784, f1: 784, dur: 0.14, gain: 0.16 },
    { type: 'triangle', f0: 988, f1: 988, dur: 0.14, gain: 0.16, delay: 0.1 },
    { type: 'triangle', f0: 1175, f1: 1175, dur: 0.3, gain: 0.18, delay: 0.2 },
  ],
  telegraph: [{ type: 'sine', f0: 400, f1: 1100, dur: 0.5, gain: 0.07 }],
  fireball: [
    { type: 'noise', f0: 800, f1: 2400, dur: 0.25, gain: 0.14 },
    { type: 'sawtooth', f0: 140, f1: 220, dur: 0.2, gain: 0.07 },
  ],
  hurt: [{ type: 'sawtooth', f0: 220, f1: 80, dur: 0.22, gain: 0.2 }],
  slot: [{ type: 'square', f0: 880, f1: 1100, dur: 0.04, gain: 0.05 }],
  ui: [{ type: 'sine', f0: 700, f1: 900, dur: 0.05, gain: 0.07 }],
  reset: [
    { type: 'sine', f0: 200, f1: 1200, dur: 0.5, gain: 0.16 },
    { type: 'noise', f0: 400, f1: 6000, dur: 0.5, gain: 0.1 },
  ],
  // The town's alarm: three strikes of the watch bell (a raid is on its way).
  alarmBell: [...bellStrike(466, 0), ...bellStrike(466, 0.85), ...bellStrike(466, 1.7)],
};

export class AudioSystem {
  masterVolume = 0.6;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastPlayed = new Map<string, number>();

  /** Call from a user gesture (main.ts wires this to the first click / key). */
  unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined =
          (window as any).AudioContext ?? (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.masterVolume;
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp).connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Play a procedural sound. `volume` scales gain, `pitch` multiplies frequencies
   * (use small random pitch for repeated sounds).
   */
  play(name: SfxName, volume = 1, pitch = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Rate-limit identical sounds so 90 repair pops in one frame don't clip.
    const last = this.lastPlayed.get(name) ?? -1;
    if (now - last < 0.03) return;
    this.lastPlayed.set(name, now);

    for (const spec of SFX[name]) {
      const t0 = now + (spec.delay ?? 0);
      const g = ctx.createGain();
      const peak = Math.max(0.0001, spec.gain * volume);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.dur);
      g.connect(this.master);
      if (spec.type === 'noise') {
        if (!this.noiseBuffer) continue;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 0.8;
        filter.frequency.setValueAtTime(Math.max(30, spec.f0 * pitch), t0);
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, spec.f1 * pitch), t0 + spec.dur);
        src.connect(filter).connect(g);
        src.start(t0, Math.random() * 0.5);
        src.stop(t0 + spec.dur + 0.02);
      } else {
        const osc = ctx.createOscillator();
        osc.type = spec.type;
        osc.frequency.setValueAtTime(Math.max(20, spec.f0 * pitch), t0);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.f1 * pitch), t0 + spec.dur);
        osc.connect(g);
        osc.start(t0);
        osc.stop(t0 + spec.dur + 0.02);
      }
    }
  }
}
