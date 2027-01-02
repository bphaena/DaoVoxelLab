/** Two sculpting tools the mounts share: lofted trunks and tapering strokes. Pure. */
import type { Paint, Sculpt } from '../entities/schema';

/** Cross-section at cell z: half width, lowest and highest cell, corner bevel. */
export type Section = readonly [z: number, half: number, y0: number, y1: number, bevel: number];

/** A trunk along z that passes through the given sections, rounded to whole cells. */
export function loft(s: Sculpt, sections: readonly Section[], paint: Paint): Sculpt {
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i], b = sections[i + 1], last = i + 2 === sections.length;
    for (let z = a[0]; last ? z <= b[0] : z < b[0]; z++) {
      const k = (z - a[0]) / (b[0] - a[0]), at = (n: number): number => Math.round(a[n] + (b[n] - a[n]) * k);
      const half = at(1);
      s.round(-half, s.oddX ? half : half - 1, at(2), at(3), z, z, at(4), paint, 'z');
    }
  }
  return s;
}

export type Point = readonly [number, number, number];

/**
 * A tapering line through `points`, in cells from the pivot (fractions allowed; 0 is the pivot itself
 * whatever the lattice's parity). `tone(k)` paints by the distance covered, 0..1.
 */
export function stroke(s: Sculpt, points: readonly Point[], w0: number, w1: number, tone: (k: number) => Paint): Sculpt {
  const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1], p[2] - points[i][2]));
  const total = legs.reduce((a, b) => a + b, 0);
  let gone = 0;
  legs.forEach((len, i) => {
    const a = points[i], b = points[i + 1], steps = Math.max(1, Math.ceil(len * 2));
    for (let n = 0; n <= steps; n++) {
      const j = n / steps, k = (gone + len * j) / total, w = Math.max(1, Math.round(w0 + (w1 - w0) * k));
      const lo = [s.oddX, s.oddY, s.oddZ].map((odd, c) => Math.round(a[c] + (b[c] - a[c]) * j - w / 2 + (odd ? 0.5 : 0) + 1e-6));
      s.box(lo[0], lo[0] + w - 1, lo[1], lo[1] + w - 1, lo[2], lo[2] + w - 1, tone(k));
    }
    gone += len;
  });
  return s;
}

/** The same points on the other side of x = 0. */
export const flip = (points: readonly Point[]): Point[] => points.map(([x, y, z]) => [-x, y, z]);
