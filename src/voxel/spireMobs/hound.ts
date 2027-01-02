/** Cinder-Scale Drake Hound, floor 2: half war-dog, half drake, its scales cooled over a fire that never went out. */
import { type BoneDef, type Sculpt, type Tone, CELL, hash } from '../entities/schema';
import { along, defineMob, footfall, walkSpeed, type Figure, type Frame } from './creature';
import { add, compose, heading, inverse, rotX, toEuler, turn, twoBone, wave, type Heading, type V3 } from './math';
import {
  BASALT, BASALT_DARK, BASALT_LIGHT, EMBER, EMBER_DEEP, EMBER_HOT, HORN, HORN_DARK, MAW, SCORCH, SCORCH_LIGHT,
} from './tones';

const SIDES = [['L', -1], ['R', 1]] as const;
const c = (x: number, y: number, z: number): V3 => [x * CELL, y * CELL, z * CELL];
/** Lengths in cells. Hocks: the long instep a dog runs on. */
const FORE = { at: [4, -0.5, -5.5] as V3, upper: 5.4, lower: 5, hock: 2.6 }, HIND = { at: [3.4, 0.5, 5.5] as V3, upper: 5.6, lower: 5.4, hock: 4.2 };
const SOLE = 1.6, TOE = 4;
const NECK = { at: [0, 2, -7] as V3, long: 5.5 }, TAIL = 4, TAIL_STEP = 3.6;

const SCALE = 0.9;

// ============================================================================ hide

/** Cooled plates: a dark back, warm flanks, one ember seam where the plates part. */
const hide = (seed: number, top: number, low: number) => (x: number, y: number, z: number): Tone => {
  const plate = Math.floor((z + 32) / 3), seam = (z + 32) % 3 === 0;
  if (y >= top) return seam ? BASALT : BASALT_DARK;
  if (y <= low) return seam ? SCORCH : SCORCH_LIGHT;
  return hash(plate, Math.floor(y / 3), x >> 31, seed) < 0.22 ? BASALT_LIGHT : BASALT;
};

function chest(s: Sculpt): void {
  const p = hide(1, 4, -4);
  s.rc(8, -5, 4, -9, -8, 2, p).rc(10, -6, 4, -7, -2, 2, p).rc(8, -5, 4, -1, 2, 2, p);
  // Shoulder blades, and the keel of the breast.
  s.pair(4, 5, -1, 3, -7, -3, BASALT_LIGHT).pair(5, 5, 0, 2, -6, -4, BASALT).c(4, -7, -6, -8, -3, SCORCH).c(4, -4, 1, -10, -10, SCORCH_LIGHT);
  // Rib seams burning through.
  for (const z of [-1, 1]) s.pair(3, 3, -2, 1, z, z, EMBER_DEEP);
  s.pair(4, 4, -3, -2, -7, -6, EMBER);
}
function hips(s: Sculpt): void {
  const p = hide(2, 3, -4);
  s.rc(8, -4, 4, 0, 2, 2, p).rc(6, -3, 4, 3, 4, 1, p).rc(8, -3, 4, 5, 8, 2, p).rc(6, -2, 3, 9, 9, 1, BASALT_DARK);
  s.pair(3, 4, -2, 3, 4, 7, BASALT_LIGHT).pair(2, 2, -1, 1, 3, 3, EMBER_DEEP);
}
function neck(s: Sculpt): void {
  s.rc(6, -3, 3, -6, 1, 1, hide(3, 2, -3)).c(4, -4, -4, -5, 0, SCORCH).c(2, -4, -4, -4, -2, EMBER_DEEP);
}
/** Dorsal plates, the largest in the middle: horn-dark blades with the fire showing at their edges. */
const blades = (spec: readonly (readonly [z: number, h: number])[], root: number) => (s: Sculpt): void => {
  for (const [z, h] of spec) {
    s.pair(0, 0, root, root + h - 2, z - 1, z + 1, BASALT_DARK).pair(0, 0, root + 1, root + h - 1, z + 1, z + 2, BASALT);
    s.pair(0, 0, root + h - 1, root + h - 1, z, z + 1, EMBER).pair(0, 0, root + h, root + h, z + 1, z + 2, EMBER_DEEP);
  }
};
function head(s: Sculpt): void {
  // Skull, then a long flat drake's muzzle.
  s.rc(8, -2, 4, -4, 2, 2, hide(4, 3, -2), 'z').rc(6, -1, 2, -9, -5, 1, BASALT, 'z').c(4, 2, 2, -9, -5, BASALT_DARK).c(6, -1, -1, -9, -4, SCORCH);
  s.pair(1, 2, 2, 3, -10, -9, BASALT_DARK);
  // Brows over slit eyes.
  s.pair(1, 4, 5, 5, -5, -2, BASALT_DARK).pair(3, 4, 4, 4, -6, -5, BASALT_DARK).pair(1, 2, 4, 4, -5, -4, EMBER_HOT).pair(3, 4, 3, 3, -5, -4, EMBER).c(2, 3, 5, -6, -5, BASALT_DARK);
  // Horns swept back, cheek spikes, and the upper teeth.
  s.pair(2, 3, 4, 5, 0, 3, HORN_DARK).pair(3, 4, 5, 6, 3, 6, HORN).pair(4, 4, 6, 7, 6, 8, HORN).pair(4, 5, -1, 0, 0, 3, HORN_DARK).pair(5, 5, -1, 0, 3, 5, HORN);
  s.pair(2, 2, -3, -2, -9, -9, HORN).pair(2, 2, -2, -2, -7, -6, HORN).pair(0, 0, -2, -2, -9, -9, HORN).c(4, -2, -2, -4, -2, MAW);
}
function jaw(s: Sculpt): void {
  s.c(4, -2, -1, -7, 0, BASALT_DARK).pair(2, 2, -1, -1, -6, 1, SCORCH).c(2, 0, 0, -5, 0, EMBER).pair(1, 1, 0, 1, -7, -7, HORN).pair(1, 1, 0, 0, -5, -4, HORN).c(2, -3, -3, -5, -2, SCORCH_LIGHT);
}
const tail = (i: number) => (s: Sculpt): void => {
  const w = i < 1 ? 3 : i < 3 ? 2 : 1;
  s.rc(w * 2, -w, w - 1, -1, 3, w > 2 ? 1 : 0, (x, y, z) => (y === w - 1 ? BASALT_DARK : y === -w ? SCORCH : z === 3 ? BASALT_LIGHT : BASALT));
  if (i < 3) s.pair(0, 0, w, w + 1, 1, 2, BASALT_DARK).pair(0, 0, w + 1, w + 1, 2, 3, EMBER_DEEP);
  // A spade of ember glass at the end.
  else s.c(4, 0, 0, 3, 5, BASALT_LIGHT).c(2, -1, 0, 5, 7, EMBER_DEEP).c(2, 0, 0, 8, 8, EMBER);
};

function foreUpper(s: Sculpt): void { s.rc(5, -5, 2, -3, 2, 1, BASALT, 'y').c(3, -4, 1, -4, 3, BASALT_LIGHT); }
function foreLower(s: Sculpt): void { s.rc(3, -5, 1, -2, 1, 0, BASALT, 'y').c(3, -4, 0, -3, -3, BASALT_LIGHT).c(1, -1, 1, 2, 4, HORN_DARK); }
function hindUpper(s: Sculpt): void { s.rc(5, -5, 2, -3, 3, 1, BASALT, 'y').c(3, -4, 2, -4, 4, BASALT_LIGHT); }
function hindLower(s: Sculpt): void { s.rc(3, -5, 1, -2, 1, 0, BASALT, 'y').c(1, -2, 1, -3, -3, HORN_DARK); }
const hockOf = (h: number) => (s: Sculpt): void => { s.c(3, -Math.ceil(h), 0, -1, 1, BASALT_DARK); if (h > 3) s.c(1, -1, 1, 2, 3, HORN_DARK); };
function paw(s: Sculpt): void {
  s.c(5, -2, 0, -3, 1, BASALT_DARK).c(3, 0, 0, -2, 1, BASALT);
  for (const x of [-2, 0, 2]) s.box(x, x, -2, -1, -5, -4, HORN);
}

/** Breath, drawn only while it burns. */
function flameA(s: Sculpt): void { s.c(2, -1, 0, -6, 0, EMBER_HOT).disc('z', -9, -5, 4, EMBER); }
function flameB(s: Sculpt): void {
  s.disc('z', -3, 0, 6, EMBER).disc('z', -5, -4, 7, EMBER_DEEP).c(2, 2, 3, -8, -6, EMBER_DEEP).pair(2, 2, -2, -1, -8, -6, EMBER_DEEP).c(2, 0, 1, -9, -6, EMBER);
}

// ============================================================================ skeleton

const leg = (id: string, parent: string, side: number, p: typeof FORE, upper: (s: Sculpt) => void, lower: (s: Sculpt) => void): BoneDef[] => [
  { id: `up${id}`, parent, at: c(side * p.at[0], p.at[1], p.at[2]), odd: 'xz', sculpt: upper },
  { id: `low${id}`, parent: `up${id}`, at: c(0, -p.upper, 0), odd: 'xz', sculpt: lower, scale: [1.03, 1, 1.03] },
  { id: `hock${id}`, parent: `low${id}`, at: c(0, -p.lower, 0), odd: 'xz', sculpt: hockOf(p.hock), scale: [1.06, 1, 1.06] },
  { id: `paw${id}`, parent: `hock${id}`, at: c(0, -p.hock, 0), odd: 'xz', sculpt: paw, scale: [1.02, 1, 1.02] },
];
const bones: BoneDef[] = [
  { id: 'lift', at: [0, 0, 0] },
  { id: 'chest', parent: 'lift', at: [0, 0, 0], sculpt: chest },
  { id: 'hips', parent: 'lift', at: [0, 0, 0], sculpt: hips, scale: [0.98, 0.98, 1] },
  { id: 'bladesA', parent: 'chest', at: c(0, 3.4, 1), sculpt: blades([[-8, 5], [-4, 6], [0, 6]], 0), scale: [1.04, 1, 1] },
  { id: 'bladesB', parent: 'hips', at: c(0, 3.2, 8), sculpt: blades([[-4, 5], [0, 4]], 0), scale: [1.08, 1, 1] },
  { id: 'neck', parent: 'chest', at: c(...NECK.at), sculpt: neck, scale: [1.01, 1, 1] },
  { id: 'bladesN', parent: 'neck', at: c(0, 2.4, 0), sculpt: blades([[-4, 4]], 0) },
  { id: 'head', parent: 'neck', at: c(0, 0.8, -NECK.long), sculpt: head },
  { id: 'jaw', parent: 'head', at: c(0, -1.6, -2), sculpt: jaw, scale: [0.97, 1, 1] },
  { id: 'flameA', parent: 'head', at: c(0, -1.5, -10), sculpt: flameA },
  { id: 'flameB', parent: 'flameA', at: c(0, 0, -9.5), sculpt: flameB },
  ...Array.from({ length: TAIL }, (_, i): BoneDef => ({
    id: `tail${i}`, parent: i ? `tail${i - 1}` : 'hips', at: i ? c(0, 0, TAIL_STEP) : c(0, 1.6, 8.6), sculpt: tail(i), scale: [1 - i * 0.015, 1 - i * 0.015, 1],
    motion: { sway: [0.03, 0.05 + 0.02 * i, 0], freq: 0.7, phase: -0.7 * i },
  })),
  ...SIDES.flatMap(([id, side]) => [...leg(`F${id}`, 'chest', side, FORE, foreUpper, foreLower), ...leg(`B${id}`, 'hips', side, HIND, hindUpper, hindLower)]),
];

// ============================================================================ stance

/** x, height of the sole, z, pitch (toes up positive). */
type Paw = readonly [number, number, number, number];
type HoundStance = {
  body: readonly [x: number, y: number, z: number];
  turn: Heading;
  /** Pitch and yaw of the two halves of the back against the body. */
  chest: readonly [number, number];
  hips: readonly [number, number];
  neck: readonly [number, number];
  /** Against the ground. */
  head: Heading;
  jaw: number;
  /** Lift at the root, curl at every joint, sideways at every joint. */
  tail: readonly [number, number, number];
  pawFL: Paw; pawFR: Paw; pawBL: Paw; pawBR: Paw;
  /** How far the insteps lean back. */
  hocks: readonly [fore: number, hind: number];
  /** Dorsal plates raised. */
  hackles: number;
};

function solve(s: HoundStance): Figure {
  const out: Figure = new Map();
  const body = heading(s.turn), chestL = heading([s.chest[0], s.chest[1], 0]), hipsL = heading([s.hips[0], s.hips[1], 0]), C = compose(body, chestL), H = compose(body, hipsL);
  out.set('lift', { rot: toEuler(body), move: [...s.body] });
  out.set('chest', { rot: toEuler(chestL) });
  out.set('hips', { rot: toEuler(hipsL) });
  const neckL = heading([s.neck[0], s.neck[1], 0]);
  out.set('neck', { rot: toEuler(neckL) });
  out.set('head', { rot: toEuler(compose(inverse(compose(C, neckL)), heading(s.head))) });
  out.set('jaw', { rot: [-s.jaw, 0, 0] });
  for (const [id, a] of [['bladesA', 0.3], ['bladesB', 0.3], ['bladesN', 0.35]] as const) out.set(id, { rot: [-0.18 + a * s.hackles, 0, 0], move: [0, 0.8 * s.hackles, 0] });
  for (let i = 0; i < TAIL; i++) out.set(`tail${i}`, { rot: [-(i ? s.tail[1] : s.tail[0]), s.tail[2], 0] });
  for (const [f, p, m, pole, face] of [['F', FORE, C, [0, 0.1, 1], 1], ['B', HIND, H, [0, 0.1, -1], -1]] as const) for (const [id, side] of SIDES) {
    const [x, y, z, pitch] = s[`paw${f}${id}`], lean = s.hocks[f === 'F' ? 0 : 1];
    const foot = rotX(pitch), ankle = add([x, y + Math.max(0, -Math.sin(pitch)) * TOE, z], turn(foot, [0, SOLE, 0]));
    // The instep rises from the ankle and leans back; rolling onto the toes tips it forward.
    const hock = rotX(lean + pitch * 0.9), top = add(ankle, turn(hock, [0, p.hock, 0]));
    const root = add([...s.body], turn(m, [side * p.at[0], p.at[1], p.at[2]]));
    const bend = twoBone(root, top, p.upper, p.lower, turn(heading([0, s.turn[1], 0]), [side * 0.12, pole[1], pole[2]]), face);
    const k = `${f}${id}`;
    out.set(`up${k}`, { rot: toEuler(compose(inverse(m), bend.upper)) });
    out.set(`low${k}`, { rot: toEuler(compose(inverse(bend.upper), bend.lower)) });
    out.set(`hock${k}`, { rot: toEuler(compose(inverse(bend.lower), hock)) });
    out.set(`paw${k}`, { rot: toEuler(compose(inverse(hock), foot)) });
  }
  return out;
}

// ============================================================================ motion

const STAND: HoundStance = {
  body: [0, 12.6, 0], turn: [0.04, 0, 0], chest: [0.03, 0], hips: [-0.03, 0], neck: [0.55, 0], head: [-0.08, 0, 0], jaw: 0.1, tail: [0.05, 0.42, 0],
  pawFL: [-3.8, 0, -6.4, 0], pawFR: [3.8, 0, -5.4, 0], pawBL: [-3.6, 0, 6.2, 0], pawBR: [3.6, 0, 7.4, 0], hocks: [0.3, 0.5], hackles: 0,
};
const stand = (t: number): HoundStance => { const b = wave(t, 0.5); return { ...STAND, body: [0, 12.6 + 0.2 * b, 0], head: [-0.06 + 0.03 * b, 0.1 * wave(t, 0.13), 0], jaw: 0.14 + 0.05 * wave(t, 1) }; };

const PROWL = { stride: 10, duty: 0.66, seconds: 1.25 };
/** Slinks along with its head below its shoulders, one blade rising after the other. */
function prowl(k: number): HoundStance {
  const at = (x: number, z: number, phase: number): Paw => { const f = footfall(k + phase, PROWL.stride, 2.6, PROWL.duty); return [x, f.y, z + f.z, f.pitch * 1.3]; };
  const s = Math.sin(k * Math.PI * 2), d = Math.sin(k * Math.PI * 4);
  return {
    ...STAND, body: [0.35 * s, 11.2 + 0.25 * d, 0], turn: [-0.03 + 0.02 * d, 0, 0.05 * s], chest: [0, 0.09 * s], hips: [0, -0.1 * s], neck: [0.16 - 0.04 * d, -0.1 * s], head: [-0.12 + 0.05 * d, 0.03 * s, 0], jaw: 0.12, tail: [0.3, 0.34, 0.16 * s],
    pawBL: at(-3.2, 6.4, 0), pawFL: at(-3.4, -6.2, 0.25), pawBR: at(3.2, 6.4, 0.5), pawFR: at(3.4, -6.2, 0.75), hackles: 0.15,
  };
}

/** Rump high and quivering, chest on the floor, every plate on end. */
const coiled = (t: number, a = 1): HoundStance => ({
  ...STAND, body: [0.12 * a * wave(t, 9), 9.8, 3.4], turn: [-0.34, 0, 0], chest: [0.06, 0], hips: [0.02, 0.05 * a * wave(t, 4.5)], neck: [0.56, 0], head: [0.06, 0, 0], jaw: 0.45, tail: [0.85, 0.3, 0.09 * a * wave(t, 2.2)],
  pawFL: [-5.4, 0, -9, 0], pawFR: [5.4, 0, -9, 0], pawBL: [-4, 0, 7.4, -0.2], pawBR: [4, 0, 8.2, -0.2], hocks: [0.5, 0.85], hackles: 1,
});
const windup = (t: number, k: number): HoundStance => along([[0, stand(t)], [0.45, coiled(t), 'brake'], [1, coiled(t)]], k);

function lunge(t: number, k: number): HoundStance {
  const air: HoundStance = {
    ...STAND, body: [0, 19, -3], turn: [0.16, 0, 0], chest: [0.12, 0], hips: [-0.16, 0], neck: [0.3, 0], head: [0.28, 0, 0], jaw: 1.05, tail: [-0.1, 0.05, 0],
    pawFL: [-5, 15, -18, 0.5], pawFR: [5, 14, -17, 0.5], pawBL: [-3.6, 9, 15, -1.2], pawBR: [3.6, 8, 16, -1.2], hocks: [-0.9, 1.3], hackles: 0.8,
  };
  const bite: HoundStance = {
    ...STAND, body: [0, 11.6, -4.4], turn: [-0.2, 0, 0], chest: [-0.1, 0], hips: [0.02, 0], neck: [0.1, 0], head: [-0.16, 0, 0.14], jaw: 0.02, tail: [0.35, 0.08, 0],
    pawFL: [-4.6, 0, -12.6, 0], pawFR: [4.6, 0, -11.4, 0], pawBL: [-3.8, 0, 2.6, -0.3], pawBR: [3.8, 0, 4, -0.3], hocks: [0.3, 0.6], hackles: 0.6,
  };
  // A shake of the head with the jaws shut, as a dog worries what it has caught.
  const worry = k > 0.42 && k < 0.7 ? wave(t, 5) * Math.sin(((k - 0.42) / 0.28) * Math.PI) : 0;
  const s = along([[0, coiled(t)], [0.2, air, 'brake'], [0.3, { ...air, body: [0, 18, -4], turn: [-0.04, 0, 0] }, 'even'], [0.4, bite, 'snap'], [0.68, { ...bite, body: [0, 11.2, -4.2] }], [1, stand(t)]], k);
  return { ...s, head: [s.head[0], s.head[1] + 0.35 * worry, s.head[2] + 0.2 * worry], neck: [s.neck[0], s.neck[1] + 0.2 * worry] };
}
/** Swallows air with its head thrown up, then barks fire straight ahead, braced on all fours. */
function bark(t: number, k: number): HoundStance {
  const draw: HoundStance = {
    ...STAND, body: [0, 11.8, 3], turn: [0.26, 0, 0], chest: [0.16, 0], hips: [-0.1, 0], neck: [1.05, 0], head: [0.75, 0, 0], jaw: 0.3, tail: [0.1, 0.1, 0],
    pawFL: [-4.6, 0, -6, 0], pawFR: [4.6, 0, -5.4, 0], pawBL: [-4, 0, 6.6, 0], pawBR: [4, 0, 7.4, 0], hackles: 1,
  };
  const shout: HoundStance = { ...draw, body: [0, 10.4, -2.2], turn: [-0.14, 0, 0], chest: [-0.04, 0], hips: [0.05, 0], neck: [0.42, 0], head: [0.02, 0, 0], jaw: 1, tail: [0.45, 0.14, 0], hackles: 0.7 };
  const shake = k > 0.5 && k < 0.74 ? 0.03 * wave(t, 13) : 0;
  const s = along([[0, stand(t)], [0.32, draw, 'brake'], [0.42, { ...draw, neck: [1.12, 0], head: [0.85, 0, 0] }], [0.5, shout, 'snap'], [0.74, { ...shout, body: [0, 10.6, -1.4], jaw: 0.9 }], [1, stand(t)]], k);
  return { ...s, head: [s.head[0] + shake, s.head[1], s.head[2] + shake] };
}
/** Rolled half over with its legs from under it: the vent in the breast turns up. */
function stagger(t: number, k: number): HoundStance {
  const pant = wave(t, 1.6);
  const reel: HoundStance = { ...STAND, body: [1, 12.6, 3], turn: [0.3, -0.12, -0.2], neck: [0.9, 0.3], head: [0.6, 0.3, -0.3], jaw: 0.9, tail: [0.2, 0.1, -0.2], pawFL: [-5, 3, -6, 0.3], pawFR: [5, 0, -4, 0], hackles: 0.5 };
  const down: HoundStance = {
    ...STAND, body: [1.6, 6.4 + 0.15 * pant, 1], turn: [-0.02, 0.1, -0.85], chest: [-0.04, 0.1], hips: [0, -0.12], neck: [0.12, 0.3], head: [-0.06 + 0.03 * pant, 0.4, -0.45], jaw: 0.55 + 0.08 * pant, tail: [-0.1, 0.02, 0.24],
    pawFL: [-9.5, 2.2, -9, -0.5], pawFR: [-3.6, 0, -9.6, -0.3], pawBL: [-9.5, 2, 9.4, -0.6], pawBR: [-4, 0, 10.4, -0.4], hocks: [0.4, 0.5], hackles: -0.4,
  };
  const shake: HoundStance = { ...STAND, body: [0, 11.6, 0], turn: [0, 0, 0.16 * wave(t, 4)], head: [-0.2, 0, -0.35 * wave(t, 4, -0.6)], hackles: 0.6 };
  return along([[0, stand(t)], [0.08, reel, 'brake'], [0.2, down, 'snap'], [0.7, down], [0.86, shake], [1, stand(t)]], k);
}

const MOVES: Record<string, (t: number, k: number) => HoundStance> = { prowl: (_t, k) => prowl(k), pounce_windup: windup, lunge_bite: lunge, flame_bark: bark, stagger };
const FIRE = { from: 0.49, full: 0.54, fade: 0.68, to: 0.74 };

export const CINDER_DRAKE_HOUND = defineMob<HoundStance>({
  id: 'cinder_drake_hound',
  name: 'Cinder-Scale Drake Hound',
  floor: 2,
  family: 'quadruped',
  bones,
  sockets: [
    { id: 'head', bone: 'head', at: c(0, 2, -2) },
    { id: 'mouth', bone: 'head', at: c(0, -1.5, -10) },
    { id: 'saddle', bone: 'chest', at: c(0, 5, 0) },
    { id: 'tailTip', bone: `tail${TAIL - 1}`, at: c(0, 0, 8) },
    { id: 'vent', bone: 'chest', at: c(0, -6, -5) },
  ],
  lights: [{ socket: 'mouth', color: 0xff7a2a, intensity: 1.2, distance: 3.5 }],
  clips: {
    prowl: { seconds: PROWL.seconds, loop: true, speed: walkSpeed(PROWL.stride, PROWL.duty, PROWL.seconds, SCALE) },
    pounce_windup: { seconds: 0.8, loop: false, tell: [0.4, 1], next: 'lunge_bite' },
    lunge_bite: { seconds: 1.2, loop: false, hitAt: 0.38, travel: { distance: 3.5, from: 0.03, to: 0.4 } },
    flame_bark: { seconds: 1.6, loop: false, tell: [0.28, 0.42], hitAt: 0.5 },
    stagger: { seconds: 2.4, loop: false },
  },
  stance: ({ t, clip, k }: Frame) => MOVES[clip](t, k),
  solve: (s, t) => {
    const out = solve(s), flicker = wave(t, 11);
    out.set('flameA', { rot: [-0.06 + 0.04 * flicker, 0.05 * wave(t, 8), 0.3 * flicker] });
    out.set('flameB', { rot: [0.06 * wave(t, 9, 1), 0.07 * flicker, -0.5 * wave(t, 7)], move: [0, 0, 0.8 * flicker] });
    return out;
  },
  hides: ({ clip, k }) => {
    if (clip !== 'flame_bark' || k < FIRE.from || k > FIRE.to) return ['flameA'];
    return k < FIRE.full || k > FIRE.fade ? ['flameB'] : [];
  },
  hitboxes: [
    { id: 'head', bone: 'head', at: c(0, 1.6, -2), half: c(4.8, 4.6, 8) },
    { id: 'neck', bone: 'neck', at: c(0, 0, -2.6), half: c(3.6, 4.4, 4.2) },
    { id: 'chest', bone: 'chest', at: c(0, -1, -4), half: c(5.8, 6, 6.4) },
    { id: 'hips', bone: 'hips', at: c(0, 0.2, 4.6), half: c(4.8, 5, 5.6) },
    { id: 'tail', bone: 'tail1', at: c(0, 0, 2), half: c(2.8, 3, 6) },
    ...SIDES.flatMap(([id]) => [
      { id: `fore${id}`, bone: `upF${id}`, at: c(0, -2.4, 0), half: c(3, 5, 4) },
      { id: `foreShin${id}`, bone: `lowF${id}`, at: c(0, -3, 0), half: c(2, 4.6, 3) },
      { id: `hind${id}`, bone: `upB${id}`, at: c(0, -2, 0), half: c(3, 5, 4.6) },
      { id: `hindShin${id}`, bone: `lowB${id}`, at: c(0, -2.6, 0), half: c(2, 4.4, 2.8) },
    ]),
  ],
  strikes: [
    { id: 'jaws', bone: 'head', at: c(0, -1, -7), half: c(4, 4, 5), clip: 'lunge_bite', from: 0.2, to: 0.44 },
    { id: 'flame', bone: 'head', at: c(0, -1.5, -20), half: c(4.5, 4.5, 11), clip: 'flame_bark', from: FIRE.from, to: FIRE.to },
  ],
  weakPoints: [
    { id: 'gullet', bone: 'neck', at: c(0, -3.4, -3), radius: 0.17, openIn: ['flame_bark', 'stagger'] },
    { id: 'breast_vent', bone: 'chest', at: c(0, -6, -5.5), radius: 0.22, openIn: ['lunge_bite', 'stagger'] },
  ],
  scale: SCALE,
  budget: 5500,
  glowBudget: 3,
});
