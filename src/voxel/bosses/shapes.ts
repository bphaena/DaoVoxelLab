/** Sculpting helpers for big organic bodies. Pure, and everything works in cells. */
import type { Glow, Paint, Sculpt, Tone } from '../entities/schema';
import { Sculpt as Block } from '../entities/schema';
import type { BossBone } from './schema';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Coarsen a coordinate to steps of n cells: long flat facets read crisper and mesh far smaller. */
export const step = (v: number, n: number): number => Math.floor(v / n) * n + (n - 1) / 2;

/** One slice across z: half width, centre height, half height and squareness (2 = ellipse, 4 = boxy). */
export interface Slice {
  w: number;
  y: number;
  h: number;
  n?: number;
}

/** A solid body running along z, its cross-section free to change from slice to slice. */
export function loft(s: Sculpt, z0: number, z1: number, slice: (z: number) => Slice, paint: Paint): Sculpt {
  for (let z = z0; z <= z1; z++) {
    const { w, y, h, n = 3 } = slice(z), cx = s.oddX ? 0 : 0.5, X = Math.ceil(w) + 1;
    for (let j = Math.floor(y - h) - 1; j <= Math.ceil(y + h) + 1; j++) for (let i = -X; i <= X; i++) {
      if (Math.abs((i + cx) / w) ** n + Math.abs((j + 0.5 - y) / h) ** n <= 1) s.set(i, j, z, paint);
    }
  }
  return s;
}

/** An ellipsoid around (x, y, z); off-centre ones are not mirrored. */
export function blob(s: Sculpt, x: number, y: number, z: number, rx: number, ry: number, rz: number, paint: Paint, n = 2): Sculpt {
  for (let k = Math.floor(z - rz); k <= z + rz; k++) for (let j = Math.floor(y - ry); j <= y + ry; j++) for (let i = Math.floor(x - rx); i <= x + rx; i++) {
    if (Math.abs((i + 0.5 - x) / rx) ** n + Math.abs((j + 0.5 - y) / ry) ** n + Math.abs((k + 0.5 - z) / rz) ** n <= 1) s.set(i, j, k, paint);
  }
  return s;
}

/** A lock of flame: a tapering tongue rising from (x, y, z) and leaning back, darkest at the root. */
export function flame(s: Sculpt, x0: number, x1: number, y: number, z: number, height: number, depth: number, lean: number, ramp: readonly Tone[]): Sculpt {
  for (let i = 0; i < height; i++) {
    const k = i / height, back = Math.round(i * lean), d = Math.max(1, Math.round(depth * (1 - k * k)));
    const pinch = x1 - x0 >= 3 && k > 0.5 ? 1 : 0;
    s.box(x0 + pinch, x1 - pinch, y + i, y + i, z + back, z + back + d - 1, ramp[Math.min(ramp.length - 1, Math.floor(k * ramp.length))]);
  }
  return s;
}

/** A square-section line through lattice points: horns, mandibles, tendrils. */
export function stroke(s: Sculpt, points: readonly (readonly [number, number, number])[], width: (k: number) => number, paint: (k: number) => Tone): Sculpt {
  const total = points.slice(1).reduce((n, p, i) => n + Math.hypot(...p.map((v, a) => v - points[i][a])), 0);
  let done = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), steps = Math.max(1, Math.ceil(len * 2));
    for (let q = 0; q <= steps; q++) {
      const f = q / steps, k = (done + len * f) / total, w = Math.max(1, Math.round(width(k))), o = Math.floor((w - 1) / 2);
      const [x, y, z] = a.map((v, c) => Math.round(v + (b[c] - v) * f) - o);
      s.box(x, x + w - 1, y, y + w - 1, z, z + w - 1, paint(k));
    }
    done += len;
  }
  return s;
}

/** A flat membrane one cell thick in the plane y = 0. */
export function sheet(s: Sculpt, x0: number, x1: number, z0: number, z1: number, paint: (x: number, z: number) => Tone | null): Sculpt {
  return s.box(x0, x1, 0, 0, z0, z1, (x, _y, z) => paint(x, z));
}

/** Author the right-hand half; the left is its mirror image. Parents ending in '*' are paired too. */
export function both(bone: BossBone): [BossBone, BossBone] {
  const { sculpt } = bone, side = (p: string | undefined, k: string): string | undefined => p?.replace('*', k);
  const [x, y, z] = bone.at, [rx, ry, rz] = bone.rest ?? [0, 0, 0];
  return [
    { ...bone, id: `${bone.id}R`, parent: side(bone.parent, 'R') },
    {
      ...bone, id: `${bone.id}L`, parent: side(bone.parent, 'L'), at: [-x, y, z], rest: [rx, -ry, -rz],
      sculpt: sculpt && ((s) => {
        const right = new Block(bone.odd);
        sculpt(right);
        right.forEach((i, j, k, cell) => s.set(right.mirror(i), j, k, cell as Glow));
      }),
    },
  ];
}

export const pairs = (bones: readonly BossBone[]): BossBone[] => bones.flatMap(both);
