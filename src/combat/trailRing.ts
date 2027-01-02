/**
 * The memory of a blade's ribbon: the last few places its base and tip were, and when. Pure (no
 * three.js): `TipTrail` draws what this holds.
 *
 * A sample is one frame of an open strike window. Consecutive samples of one stroke are joined by a
 * quad; a new stroke never joins on to the last one. A sample is as bright as the tip was fast, so
 * a blade held still in a guard draws nothing, and it fades to nothing over `TRAIL.fade` seconds.
 */
export const TRAIL = {
  /** Samples kept per hand. */
  samples: 16,
  /** Seconds a sample takes to fade out. */
  fade: 0.14,
  /** Tip speed (units per second) below which a sample is dark, and at which it is at full strength. */
  slow: 1.5,
  fast: 7,
} as const;

const N = TRAIL.samples;

export class TrailRing {
  /** Sample `i` (ring order): base xyz, tip xyz. */
  private readonly at = new Float32Array(N * 6);
  private readonly born = new Float64Array(N);
  private readonly heat = new Float32Array(N);
  /** 1: this sample continues the stroke of the one before it. */
  private readonly joined = new Uint8Array(N);
  private head = 0;
  private count = 0;
  private open = false;

  /** One frame of an open strike window: where the blade's ends are at time `now` (seconds). */
  push(bx: number, by: number, bz: number, tx: number, ty: number, tz: number, now: number): void {
    const i = this.head, prev = (i + N - 1) % N;
    const joined = this.open && this.count > 0 && now > this.born[prev];
    let heat = 0;
    if (joined) {
      const p = prev * 6, dt = now - this.born[prev];
      const speed = Math.hypot(tx - this.at[p + 3], ty - this.at[p + 4], tz - this.at[p + 5]) / dt;
      const k = Math.max(0, Math.min(1, (speed - TRAIL.slow) / (TRAIL.fast - TRAIL.slow)));
      heat = k * k * (3 - 2 * k);
    } else if (this.open && this.count > 0) return; // (no time has passed: the same frame twice)
    const o = i * 6;
    this.at[o] = bx; this.at[o + 1] = by; this.at[o + 2] = bz;
    this.at[o + 3] = tx; this.at[o + 4] = ty; this.at[o + 5] = tz;
    this.born[i] = now;
    this.heat[i] = heat;
    this.joined[i] = joined ? 1 : 0;
    this.head = (i + 1) % N;
    this.count = Math.min(N, this.count + 1);
    this.open = true;
  }

  /** The strike window closed: the next sample starts a new stroke. */
  lift(): void {
    this.open = false;
  }

  clear(): void {
    this.count = 0;
    this.open = false;
  }

  /** How bright sample `age` seconds old is, before its heat. */
  static fadeAt(age: number): number {
    const k = 1 - age / TRAIL.fade;
    return k <= 0 ? 0 : k * k;
  }

  /**
   * Write the live quads, newest first: four corners each (older base, older tip, newer base, newer
   * tip) into `positions` (xyz) and their brightness into `fades`. Returns how many quads were
   * written; samples that have faded out are forgotten.
   */
  write(now: number, positions: Float32Array, fades: Float32Array): number {
    // Forget the faded tail (oldest first).
    while (this.count > 0) {
      const oldest = (this.head + N - this.count) % N;
      if (now - this.born[oldest] < TRAIL.fade) break;
      this.count--;
    }
    let quads = 0;
    for (let k = 0; k < this.count - 1; k++) {
      const newer = (this.head + N - 1 - k) % N, older = (newer + N - 1) % N;
      if (!this.joined[newer]) continue;
      const fn = TrailRing.fadeAt(now - this.born[newer]) * this.heat[newer];
      // The older edge of a stroke's first quad is where the stroke began: it has no speed of its own.
      const fo = TrailRing.fadeAt(now - this.born[older]) * (this.joined[older] ? this.heat[older] : this.heat[newer] * 0.5);
      if (fn <= 0 && fo <= 0) continue;
      const p = quads * 12, f = quads * 4, a = older * 6, b = newer * 6;
      for (let c = 0; c < 6; c++) {
        positions[p + c] = this.at[a + c];
        positions[p + 6 + c] = this.at[b + c];
      }
      fades[f] = fades[f + 1] = fo;
      fades[f + 2] = fades[f + 3] = fn;
      quads++;
    }
    return quads;
  }
}

/** The most quads one hand's ribbon can hold. */
export const TRAIL_QUADS = N - 1;
