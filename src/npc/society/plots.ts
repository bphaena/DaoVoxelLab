/**
 * Where a commissioned building can stand: a free rectangle of meadow. Pure geometry (unit-tested);
 * the Chief's Desk feeds it the meadows and the footprints of everything already built.
 */

export interface RectXZ {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface PlotOptions {
  /** Clear ground kept between the new walls and anything else (a path to walk round it). */
  margin?: number;
  /** Clear ground kept to the meadow's edge (the hills start there). */
  inset?: number;
  step?: number;
}

function overlaps(a: RectXZ, b: RectXZ, pad: number): boolean {
  return a.x0 - pad <= b.x1 && a.x1 + pad >= b.x0 && a.z0 - pad <= b.z1 && a.z1 + pad >= b.z0;
}

/**
 * Origin (min corner) for a `w` x `d` footprint inside `meadow` that touches nothing in `taken`,
 * as close to `toward` as it can be. Null when the meadow is full or too small.
 */
export function findPlot(
  meadow: RectXZ, w: number, d: number, taken: readonly RectXZ[], toward: { x: number; z: number }, opts: PlotOptions = {},
): { x: number; z: number } | null {
  const margin = opts.margin ?? 3, inset = opts.inset ?? 2, step = Math.max(1, opts.step ?? 2);
  const x0 = meadow.x0 + inset, z0 = meadow.z0 + inset;
  const x1 = meadow.x1 - inset - w + 1, z1 = meadow.z1 - inset - d + 1;
  if (x1 < x0 || z1 < z0) return null;
  let best: { x: number; z: number } | null = null, bestD = Infinity;
  for (let z = z0; z <= z1; z += step)
    for (let x = x0; x <= x1; x += step) {
      const r = { x0: x, z0: z, x1: x + w - 1, z1: z + d - 1 };
      let free = true;
      for (let i = 0; i < taken.length && free; i++) if (overlaps(r, taken[i], margin)) free = false;
      if (!free) continue;
      const dist = Math.hypot(x + w / 2 - toward.x, z + d / 2 - toward.z);
      if (dist < bestD) (bestD = dist), (best = { x, z });
    }
  return best;
}

/** Which way is town from a plot: the side a front door should face. */
export function sideToward(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number } {
  const dx = to.x - from.x, dz = to.z - from.z;
  if (Math.abs(dz) >= Math.abs(dx)) return { x: 0, z: dz >= 0 ? 1 : -1 };
  return { x: dx >= 0 ? 1 : -1, z: 0 };
}
