/** Sculpting helpers for big figures. Pure, and everything works in cells. */
import { Sculpt as Block, type Glow, type Paint, type Sculpt, type Tone } from '../entities/schema';
import type { BossBone } from './schema';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** One level of a tower: half width, half depth, centre (x, z) and squareness (2 = ellipse, 4 = boxy). */
export interface Level {
  w: number;
  d: number;
  x?: number;
  z?: number;
  n?: number;
}

/** A solid body rising along y, its cross-section free to change from level to level. */
export function tower(s: Sculpt, y0: number, y1: number, level: (y: number) => Level, paint: Paint): Sculpt {
  for (let y = y0; y <= y1; y++) {
    const { w, d, x = 0, z = 0, n = 3 } = level(y), cx = s.oddX ? 0 : 0.5, cz = s.oddZ ? 0 : 0.5, X = Math.ceil(w) + 1, Z = Math.ceil(d) + 1;
    for (let k = Math.floor(z) - Z; k <= Math.ceil(z) + Z; k++) for (let i = Math.floor(x) - X; i <= Math.ceil(x) + X; i++) {
      if (Math.abs((i + cx - x) / w) ** n + Math.abs((k + cz - z) / d) ** n <= 1) s.set(i, y, k, paint);
    }
  }
  return s;
}

/** An ellipsoid around (x, y, z); off-centre ones are not mirrored. */
export function blob(s: Sculpt, x: number, y: number, z: number, rx: number, ry: number, rz: number, paint: Paint, n = 2.4): Sculpt {
  for (let k = Math.floor(z - rz); k <= z + rz; k++) for (let j = Math.floor(y - ry); j <= y + ry; j++) for (let i = Math.floor(x - rx); i <= x + rx; i++) {
    if (Math.abs((i + 0.5 - x) / rx) ** n + Math.abs((j + 0.5 - y) / ry) ** n + Math.abs((k + 0.5 - z) / rz) ** n <= 1) s.set(i, j, k, paint);
  }
  return s;
}

/** A square-section line through lattice points: horns, hooks, tufts. */
export function stroke(s: Sculpt, points: readonly (readonly [number, number, number])[], width: (k: number) => number, paint: (k: number) => Tone): Sculpt {
  const total = points.slice(1).reduce((n, p, i) => n + Math.hypot(...p.map((v, a) => v - points[i][a])), 0);
  let done = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), steps = Math.max(1, Math.ceil(length * 2));
    for (let q = 0; q <= steps; q++) {
      const f = q / steps, k = (done + length * f) / total, w = Math.max(1, Math.round(width(k))), o = Math.floor((w - 1) / 2);
      const [x, y, z] = a.map((v, c) => Math.round(v + (b[c] - v) * f) - o);
      s.box(x, x + w - 1, y, y + w - 1, z, z + w - 1, paint(k));
    }
    done += length;
  }
  return s;
}

/** A small picture one cell thick facing -Z, centred on column 0; rows run top to bottom, `y` is the last one. */
export function glyph(s: Sculpt, y: number, z: number, rows: readonly string[], key: Readonly<Record<string, Tone>>): Sculpt {
  rows.forEach((row, r) => [...row].forEach((ch, i) => { if (ch in key) s.set(i - Math.floor(row.length / 2), y + rows.length - 1 - r, z, key[ch]); }));
  return s;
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
