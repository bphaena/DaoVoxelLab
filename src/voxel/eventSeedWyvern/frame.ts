/**
 * The skeleton both wyverns are built on, and the sculpting they share: bodies as tapering tubes of hide with
 * plated bellies, and wings whose membrane is carried by the fingers, so that a wing really folds.
 */
import { hash, type BoneDef, type Sculpt, type Tone, type Vec3 } from '../entities/schema';
import { CELL } from '../entities/schema';
import { GLIDE, TAIL_JOINTS, WING_FINGERS, channels, type LegSize } from './stance';

export const SIDES = [['L', -1], ['R', 1]] as const;
const c = (x: number, y: number, z: number): Vec3 => [x * CELL, y * CELL, z * CELL];

export interface HideTones {
  base: Tone;
  dark: Tone;
  light: Tone;
  belly: Tone;
  seam: Tone;
  spine: Tone;
}

/** One slice of a body: width and height (even), height of its middle. */
export type Slice = readonly [w: number, h: number, y: number];

/** A tube along z from `z0` to `z1` (front to back), its section drawn between the given slices. Plates lap every `lap` cells. */
export function tube(s: Sculpt, z0: number, z1: number, slices: readonly Slice[], tones: HideTones, opts: { seed?: number; belly?: number; bevel?: number; spines?: number; bars?: number; lap?: number } = {}): void {
  const { seed = 1, belly = 0.55, spines = 0, bars = 0, lap = 4 } = opts;
  for (let z = z0; z <= z1; z++) {
    // The section changes only from plate to plate, so the scales lap like armour (and merge into few faces).
    const ring = Math.floor((z - z0) / lap), q = Math.min(1, (ring * lap + 1) / Math.max(1, z1 - z0));
    const k = q * (slices.length - 1), i = Math.min(slices.length - 2, Math.floor(k)), f = k - i;
    const at = (n: 0 | 1 | 2): number => slices[i][n] + (slices[i + 1][n] - slices[i][n]) * f;
    const hw = Math.max(1, Math.round(at(0) / 2)), h = Math.max(2, Math.round(at(1))), y0 = Math.round(at(2) - h / 2), y1 = y0 + h - 1;
    const bevel = opts.bevel ?? (hw >= 3 ? 2 : hw >= 2 && h >= 4 ? 1 : 0), flat = Math.max(1, Math.round(hw * belly));
    s.round(-hw, hw - 1, y0, y1, z, z, bevel, (x, y) => {
      if (y <= y0 + (h > 7 ? 1 : 0) && x >= -flat && x < flat) return (z - z0) % lap === lap - 1 ? tones.seam : tones.belly;
      if (y >= y1 - (h > 8 ? 1 : 0)) return tones.dark;
      if (hw >= 3 && y === y0 + Math.floor(h * 0.62)) return tones.light;
      return hw >= 3 && y > y0 + h * 0.62 && hash(ring, 1, 0, seed) < bars ? tones.dark : tones.base;
    }, 'z');
    if (spines > 0 && (z - z0) % lap < 2) {
      s.box(-1, 0, y1 + 1, y1 + ((z - z0) % lap === 1 ? spines : Math.min(spines, 2)), z, z, tones.spine);
    }
  }
}

// ============================================================================ wings

export interface WingShape {
  /** Lengths in cells: upper arm, forearm, the four fingers from the leading edge back. */
  arm: number;
  fore: number;
  fingers: readonly [number, number, number, number];
  /** How deep the webs are scalloped between the fingers, in cells. */
  scallop: number;
  thick: number;
  /** Rows of web cells that share one edge: 2 makes a large wing's hem step in pairs. */
  grain: number;
  bone: Tone;
  web: Tone;
  root: Tone;
  edge: Tone;
  claw: Tone;
  /** A vein of light down the middle of each web. */
  vein?: Tone;
}

const mirror = (s: Sculpt, side: number) => (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: Tone): void => {
  if (side > 0) s.box(x0, x1, y0, y1, z0, z1, p); else s.box(-1 - x1, -1 - x0, y0, y1, z0, z1, p);
};

/** A finger along x with the web it carries behind it, reaching as far as the next finger when the hand is spread. */
const finger = (w: WingShape, i: number, side: number) => (s: Sculpt): void => {
  const box = mirror(s, side), len = w.fingers[i], next = w.fingers[i + 1], fan = GLIDE.wingR[5] + 0.03;
  if (next !== undefined) for (let z = 1; z <= next; z += w.grain) {
    let from = -1, to = -2;
    for (let x = 0; x <= len; x++) {
      const a = Math.atan2(z, x + 0.5) / fan, r = Math.hypot(x + 0.5, z);
      if (a > 1) continue;
      if (r > len + (next - len) * a - w.scallop * 4 * a * (1 - a) - 0.5) break;
      if (from < 0) from = x;
      to = x;
    }
    if (from < 0) continue;
    const edge = Math.min(2, Math.floor((to - from) / 3));
    box(from, to, -1, -1, z, z + w.grain - 1, z <= 2 ? w.root : w.web);
    if (edge > 0) box(to - edge + 1, to, -1, -1, z, z + w.grain - 1, w.edge);
    if (w.vein !== undefined && z === 5) box(Math.max(from, 9), Math.max(from, 9) + Math.round(len * 0.3), -1, -1, z, z, w.vein);
  }
  box(-1, Math.round(len * 0.55), -1, 0, -1, 0, w.bone);
  box(Math.round(len * 0.55) + 1, len, -1, -1, -1, 0, w.bone);
  box(len + 1, len + 1, -1, -1, 0, 0, w.claw);
};

/** Forearm with its share of the web: back to the last finger, and round behind the elbow. */
const forearm = (w: WingShape, side: number) => (s: Sculpt): void => {
  const box = mirror(s, side), last = w.fingers[3], lean = Math.tan(GLIDE.wingR[4] + GLIDE.wingR[5] * 3 - GLIDE.wingR[3] - Math.PI / 2), t = w.thick;
  for (let z = 1; z < last; z += w.grain) {
    const to = Math.round(w.fore - lean * z), from = -Math.round(0.62 * z);
    // The hem sags between the finger tip and the body.
    let a = from, b = to;
    const sag = (x: number): number => last - 1 - w.scallop * 1.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, (to - x) / (w.fore + w.arm * 0.9)))) ;
    while (b >= a && z > sag(b)) b--;
    while (a <= b && z > sag(a)) a++;
    if (a > b) break;
    box(a, b, -1, -1, z, z + w.grain - 1, z <= 2 ? w.root : z > last - w.scallop - 3 ? w.edge : w.web);
  }
  box(-1, w.fore, -1, t - 2, -t + 1, 0, w.bone);
  box(1, w.fore - 3, t - 1, t - 1, -t + 2, 0, w.bone);
  // The wrist, with the thumb claw it climbs by.
  box(w.fore - 1, w.fore + 1, -1, t - 1, -t, 0, w.bone);
  box(w.fore, w.fore, -1, 0, -t - 2, -t - 1, w.claw); box(w.fore, w.fore, 0, 1, -t - 3, -t - 3, w.claw);
};

const upperArm = (w: WingShape, side: number) => (s: Sculpt): void => {
  const box = mirror(s, side), t = w.thick, depth = Math.round(w.fingers[3] * 0.86);
  for (let z = 1; z < depth; z += w.grain) {
    const to = Math.round(w.arm - 0.05 * z), from = -2 + Math.round(0.22 * z);
    if (to >= from) box(from, to, -1, -1, z, z + w.grain - 1, z <= 2 ? w.root : z > depth - 4 ? w.edge : w.web);
  }
  box(-3, w.arm + 1, -1, t - 1, -t + 1, 1, w.bone);
  box(-3, Math.round(w.arm * 0.5), t, t, -t + 2, 0, w.bone);
};

// ============================================================================ bones

export interface Frame {
  legs: LegSize;
  /** Half the distance between the hips. */
  hip: number;
  /** Pivot of the chest on the hips, of the neck on the chest, the wing root on the chest. */
  chest: readonly [y: number, z: number];
  neck: readonly [y: number, z: number];
  /** Length of each neck part. */
  neckStep: number;
  wing: readonly [x: number, y: number, z: number];
  tail: readonly [y: number, z: number];
  tailStep: readonly number[];
  jaw: readonly [y: number, z: number];
  wingShape: WingShape;
  sculpt: {
    hips: (s: Sculpt) => void; chest: (s: Sculpt) => void; neck: (i: number) => (s: Sculpt) => void; head: (s: Sculpt) => void; jaw: (s: Sculpt) => void;
    tail: (i: number) => (s: Sculpt) => void; thigh: (s: Sculpt, side: number) => void; shin: (s: Sculpt, side: number) => void; hock: (s: Sculpt, side: number) => void; foot: (s: Sculpt, side: number) => void;
  };
  extra?: readonly BoneDef[];
}

/** The bones, resting in the `GLIDE` stance. */
export function skeleton(f: Frame): BoneDef[] {
  const pose = channels(GLIDE, f.legs), rest = (id: string): Vec3 => { const p = pose.get(id)!; return [p[0], p[1], p[2]]; };
  const sway = (i: number): BoneDef['motion'] => ({ sway: [0.02, 0.045 + 0.012 * i, 0], freq: 0.32, phase: -0.7 * i });
  const bone = (id: string, parent: string | undefined, at: Vec3, sculpt?: (s: Sculpt) => void, more: Partial<BoneDef> = {}): BoneDef => ({ id, ...(parent ? { parent } : {}), at, rest: rest(id), ...(sculpt ? { sculpt } : {}), ...more });
  const L = f.legs, S = f.sculpt, W = f.wingShape;
  return [
    bone('lift', undefined, c(0, pose.get('lift')![4], 0)),
    bone('hips', 'lift', c(0, 0, 0), S.hips),
    bone('chest', 'hips', c(0, f.chest[0], f.chest[1]), S.chest, { scale: [1.03, 1.03, 1] }),
    ...[1, 2, 3].map((i) => bone(`neck${i}`, i === 1 ? 'chest' : `neck${i - 1}`, i === 1 ? c(0, f.neck[0], f.neck[1]) : c(0, 0, -f.neckStep), S.neck(i), { scale: [1 - 0.012 * i, 1 - 0.012 * i, 1] })),
    bone('head', 'neck3', c(0, 0, -f.neckStep), S.head),
    bone('jaw', 'head', c(0, f.jaw[0], f.jaw[1]), S.jaw, { scale: [0.96, 1, 0.99] }),
    ...Array.from({ length: TAIL_JOINTS }, (_, n) => n + 1).map((i) => bone(`tail${i}`, i === 1 ? 'hips' : `tail${i - 1}`, i === 1 ? c(0, f.tail[0], f.tail[1]) : c(0, 0, f.tailStep[i - 2]), S.tail(i), { motion: sway(i), scale: [1 - 0.014 * i, 1 - 0.014 * i, 1] })),
    ...SIDES.flatMap(([id, side]): BoneDef[] => [
      bone(`thigh${id}`, 'lift', c(side * f.hip, 0, 0), (s) => S.thigh(s, side)),
      bone(`shin${id}`, `thigh${id}`, c(0, -L.thigh, 0), (s) => S.shin(s, side), { scale: [0.95, 1, 1] }),
      bone(`hock${id}`, `shin${id}`, c(0, -L.shin, 0), (s) => S.hock(s, side), { scale: [0.9, 1, 1] }),
      bone(`foot${id}`, `hock${id}`, c(0, -L.hock, 0), (s) => S.foot(s, side)),
      bone(`wing${id}`, 'chest', c(side * f.wing[0], f.wing[1], f.wing[2])),
      bone(`arm${id}`, `wing${id}`, c(0, 0, 0), upperArm(W, side)),
      // Every web lies a hair above the one it slides over, so that a folded wing stacks up.
      bone(`fore${id}`, `arm${id}`, c(side * W.arm, 0.31, 0), forearm(W, side)),
      ...Array.from({ length: WING_FINGERS }, (_, n) => bone(`finger${id}${n + 1}`, `fore${id}`, c(side * W.fore, 0.22 * (n + 1), 0), finger(W, n, side))),
    ]),
    ...(f.extra ?? []),
  ];
}
