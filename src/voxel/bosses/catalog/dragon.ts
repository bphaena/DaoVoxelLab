/**
 * The Sky-Breaker: a winged Xianxia dragon. Phase 1 fights on the floor with its wings folded
 * along its flanks; phase 2 is airborne with a ten-voxel wingspan.
 */
import { CELL, type Paint, type Sculpt, type Tone } from '../../entities/schema';
import * as P from '../palette';
import { TAU, keys, lerp, loop, reach, type DragonState, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, both, flame, loft, mod, pairs, sheet, step, stroke } from '../shapes';

const MANE = [P.MANE_DARK, P.MANE, P.MANE, P.MANE_TIP] as const;

// ============================================================================ hide

/** Scaled flanks, a dark back and banded belly plates, for a trunk section centred on `cy`. */
const hide = (cy: number, w: number, h: number): Paint => (x, y, z) => {
  const ax = Math.abs(x + 0.5), v = (y + 0.5 - cy) / h;
  if (v < -0.3 && ax < w * 0.66) return mod(z, 4) === 0 ? P.BELLY_DARK : P.BELLY;
  if (v > 0.6) return P.SCALE_DARK;
  const row = Math.floor(y / 4);
  if (mod(y, 4) === 3 && mod(z + (row & 1) * 4, 8) < 4) return v > 0.15 ? P.SCALE_LIGHT : P.SCALE_DARK;
  return P.SCALE;
};

/** One link of the neck or tail: overlapping scutes that flare towards the back, a crest of flame. */
const link = (len: number, w0: number, w1: number, crest: number) => (s: Sculpt): void => {
  const dir = Math.sign(len), n = Math.abs(len);
  const z0 = dir < 0 ? -n - 1 : -2, z1 = dir < 0 ? 2 : n + 1;
  loft(s, z0, z1, (z) => {
    const k = Math.min(1, Math.max(0, (step(z, 8) * dir) / n)), w = lerp(w0, w1, k) + (mod(z, 8) > 5 ? 0.6 : 0);
    return { w, y: 0, h: w * 1.02 };
  }, hide(0, w0, w0));
  const top = Math.floor((w0 + w1) / 2) - 1, at = dir < 0 ? -n : 0;
  if (crest > 0) {
    flame(s, -1, 0, top, at, crest, 4, 0.7, MANE);
    flame(s, -1, 0, top, at + Math.floor(n / 2), Math.max(2, crest - 2), 4, 0.7, MANE);
  }
};

// ============================================================================ wings

const ARM = 17, FORE = 18;
/** Wing fingers, leading edge first: length in cells. */
const FINGERS = [40, 38, 34, 29] as const;
const FAN = 0.46;

const webTone = (k: number, vein: boolean): Tone => {
  if (k > 0.95) return P.WEB_EDGE;
  if (vein && k > 0.25) return k > 0.55 ? P.QI : P.QI_DEEP;
  return k < 0.4 ? P.WEB_DEEP : k < 0.74 ? P.WEB : P.WEB_LIGHT;
};

/** A finger bone along +x with the wedge of membrane behind it that reaches to the next finger. */
const finger = (i: number) => (s: Sculpt): void => {
  const L = FINGERS[i], next = FINGERS[i + 1] ?? 25;
  sheet(s, 0, L, 0, Math.ceil(L * Math.sin(FAN)) + 1, (x, z) => {
    const r = Math.hypot(x + 0.5, z + 0.5), f = Math.atan2(z + 0.5, x + 0.5) / FAN;
    if (f > 1.06) return null;
    const R = lerp(L, next, f) * (1 - 0.15 * Math.sin(Math.PI * Math.min(1, f)));
    if (r > R) return null;
    return webTone(r / R, Math.abs(f - 0.5) * r < 1.1 && Math.floor(r / 3) % 4 !== 3);
  });
  s.box(0, Math.floor(L * 0.45), -1, 1, -1, 0, P.SCALE_DARK).box(Math.floor(L * 0.45), L - 3, 0, 1, -1, 0, P.SCALE_DARK);
  for (let x = 6; x < L - 4; x += 9) s.box(x, x + 1, 0, 1, -1, 0, P.GOLD);
  s.box(L - 3, L, 0, 1, -1, 0, P.GOLD).box(L + 1, L + 2, 0, 0, -1, 0, P.GOLD_LIGHT);
};

/** Membrane behind a straight arm bone, `d0` cells deep at the near end and `d1` at the far one. */
const web = (len: number, d0: number, d1: number) => (s: Sculpt): void => {
  sheet(s, 0, len, 0, Math.max(d0, d1), (x, z) => {
    const k = x / len, depth = lerp(d0, d1, k) - 4 * Math.sin(Math.PI * k);
    return z > depth ? null : webTone(z / depth, mod(x + 4, 12) === 0);
  });
};

const wing: BossBone[] = pairs([
  { id: 'wing', parent: 'chest', at: [0.42, 0.42, -0.3] },
  { id: 'wingArm', parent: 'wing*', at: [0, 0, 0], sculpt: (s) => {
    loft(s, -3, 3, (z) => ({ w: 4 - Math.abs(z) * 0.4, y: 0, h: 4 - Math.abs(z) * 0.5 }), P.SCALE);
    s.round(0, ARM, -2, 2, -2, 1, 1, P.SCALE, 'x').box(3, ARM - 2, 2, 2, -1, 0, P.SCALE_LIGHT).box(6, 7, -2, 2, -2, 1, P.GOLD).box(12, 13, -2, 2, -2, 1, P.GOLD);
  } },
  { id: 'webArm', parent: 'wingArm*', at: [0, -0.03, 0.1], sculpt: web(ARM, 16, 24) },
  { id: 'wingFore', parent: 'wingArm*', at: [ARM * CELL, 0, 0], sculpt: (s) => {
    s.round(-2, 2, -3, 2, -3, 2, 1, P.SCALE_DARK, 'y').round(0, FORE, -1, 1, -2, 1, 1, P.SCALE, 'x').box(3, FORE - 3, 1, 1, -1, 0, P.SCALE_LIGHT).box(7, 8, -1, 1, -2, 1, P.GOLD).box(14, 15, -1, 1, -2, 1, P.GOLD);
  } },
  { id: 'webFore', parent: 'wingFore*', at: [0, 0.03, 0.1], sculpt: web(FORE, 24, 25) },
  { id: 'wingHand', parent: 'wingFore*', at: [FORE * CELL, 0, 0], sculpt: (s) => {
    s.round(-2, 2, -2, 2, -3, 2, 1, P.SCALE_DARK, 'y');
    // The thumb claw.
    stroke(s, [[0, 1, -3], [2, 2, -7], [5, 1, -9]], (k) => 3 - 2 * k, (k) => (k < 0.3 ? P.GOLD : P.GOLD_LIGHT));
  } },
  ...FINGERS.map((_, i): BossBone => ({ id: `finger${i + 1}`, parent: 'wingHand*', at: [0, 0.05 - i * 0.068, 0], sculpt: finger(i) })),
]);

const HEADINGS = { spread: [0.16, -0.28, -0.72, -1.16], folded: [-2.96, -3.02, -3.08, -3.14] };

/** open: 0 folded tight along the flank, 1 spread. lift: wing beat angle. sweep: trailing angle. */
function wings(p: PoseBuffer, open: number, lift: number, flex: number, sweep: number): void {
  p.turnPair('wing', 0.12 * open, 0, lerp(1.36, lift, open));
  p.turnPair('wingArm', 0, lerp(-0.95, 0.3 - sweep, open));
  p.turnPair('wingFore', 0, lerp(2.05, -0.28 - sweep * 0.5, open), flex * open);
  p.turnPair('wingHand', 0, 0, flex * 1.25 * open);
  for (let i = 0; i < 4; i++) p.turnPair(`finger${i + 1}`, 0, lerp(HEADINGS.folded[i], HEADINGS.spread[i] - sweep * 0.5 + sweep * i * 0.13, open), (flex * 0.35 - 0.02 * i) * open);
  // Folding gathers the membranes up against the bones.
  p.stretchPair('webArm', 1, 1, lerp(0.4, 1, open));
  p.stretchPair('webFore', 1, 1, lerp(0.1, 1, open));
  for (let i = 0; i < 4; i++) p.stretchPair(`finger${i + 1}`, 1, 1, lerp(0.8, 1, open));
}

// ============================================================================ legs

const BODY_Y = 1.46, THIGH = 0.72, SHIN = 0.66, ANKLE = 0.1875;
const HIPS = { F: [-0.14, -0.55], B: [-0.1, 1.02] } as const;

const claws = (s: Sculpt): void => {
  s.rc(8, -3, 1, -5, 3, 1, P.SCALE_DARK, 'y').c(6, 1, 1, -3, 2, P.SCALE);
  for (const x of [0, 3]) s.pair(x, x + (x ? 1 : 0), -3, -1, -8, -6, P.GOLD).pair(x, x + (x ? 1 : 0), -3, -2, -10, -9, P.GOLD_LIGHT);
  s.c(2, -3, -1, 4, 6, P.GOLD);
};
const legs: BossBone[] = (['F', 'B'] as const).flatMap((k): BossBone[] => {
  const fore = k === 'F', [y, z] = HIPS[k];
  return [
    { id: `leg${k}`, parent: fore ? 'chest' : 'hips', at: [fore ? 0.6 : 0.5, y, fore ? z : z - 0.3], sculpt: (s) => {
      blob(s, 0, -2, 0, 4.6, 7, fore ? 5.6 : 7, (_x, yy, zz) => (mod(yy, 4) === 3 && mod(zz + (Math.floor(yy / 4) & 1) * 4, 8) < 4 ? P.SCALE_LIGHT : P.SCALE), 3.4);
      s.rc(6, -12, -5, -3, 3, 1, P.SCALE, 'y');
    } },
    { id: `shin${k}`, parent: `leg${k}*`, at: [0, -THIGH, 0], scale: [0.97, 1, 0.97], sculpt: (s) => {
      s.rc(6, -3, 2, -3, 3, 1, P.SCALE_DARK, 'y').rc(4, -10, -3, -2, 2, 1, P.SCALE, 'y').c(4, -6, -5, -2, 2, P.GOLD);
      // Flame tuft behind the joint.
      flame(s, -1, 0, -1, 3, 7, 3, 0.6, MANE);
    } },
    { id: `foot${k}`, parent: `shin${k}*`, at: [0, -SHIN, 0], sculpt: claws },
  ];
}).flatMap(both);

/** Stand on the floor however the trunk moves: each foot keeps its spot. */
function stand(p: PoseBuffer, y: number, z: number, pitch: number, lift: { F?: readonly [number, number]; B?: readonly [number, number] } = {}): void {
  p.shift('body', 0, y, z);
  p.turn('body', pitch);
  // The tail keeps its own line, and rises as the trunk sinks.
  p.turn('tail1', -pitch + 0.9 * y);
  const c = Math.cos(pitch), n = Math.sin(pitch);
  for (const k of ['F', 'B'] as const) for (const side of ['R', 'L'] as const) {
    const fore = k === 'F', stagger = (side === 'R') === fore ? -0.14 : 0.14, [up, ahead] = lift[k] ?? [0, 0];
    // The ankle's spot, seen from the trunk.
    const ty = ANKLE + up - BODY_Y - y, tz = (fore ? -0.62 : 1.0) + stagger - ahead - z;
    const dy = ty * c + tz * n - HIPS[k][0], dz = -ty * n + tz * c - HIPS[k][1];
    const r = reach(THIGH, SHIN, Math.hypot(dy, dz)), aim = Math.atan2(-dz, -dy), bend = fore ? -1 : 1;
    const thigh = aim + bend * r.lift, shin = -bend * r.fold;
    p.turn(`leg${k}${side}`, thigh);
    p.turn(`shin${k}${side}`, shin);
    p.turn(`foot${k}${side}`, -pitch - thigh - shin);
  }
}

// ============================================================================ skeleton

const NECK = 5, NECK_LEN = 7, TAIL = 7, TAIL_LEN = 8;
const neckW = (i: number): number => lerp(8, 5.6, i / NECK);
const tailW = (i: number): number => lerp(7.2, 2.2, i / TAIL);

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  { id: 'chest', parent: 'body', at: [0, 0, 0], fade: 0.82, sculpt: (s) => {
    loft(s, -15, 7, (z) => {
      const k = (step(z + 1, 6) + 14) / 22, w = 7.6 + 3.2 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.14)) + (mod(z + 1, 6) === 5 ? 0.6 : 0);
      return { w, y: 0, h: w * 1.02 };
    }, hide(0, 10.5, 10.5));
    for (const z of [-11, -5, 1]) flame(s, -1, 0, 9, z, 6, 5, 0.7, MANE);
    // Gold collar where the wings root.
    s.pair(4, 8, 7, 8, -8, -2, P.GOLD).pair(5, 7, 9, 9, -7, -3, P.GOLD_LIGHT);
  } },
  // The Qi heart, set in the breast under the neck.
  { id: 'coreRing', parent: 'chest', scale: [1.03, 1.03, 1], at: [0, -0.22, -0.9], rest: [-0.3, 0, 0], sculpt: (s) => {
    s.disc('z', -2, 2, 12, P.GOLD).disc('z', -3, -3, 12, P.GOLD_LIGHT, 8).erase(-4, 3, -4, 3, -2, -2);
    for (const [x, y] of [[-1, 5], [-1, -7], [5, -1], [-7, -1]]) s.box(x, x + 1, y, y + 1, -4, -2, P.GOLD_LIGHT);
  } },
  { id: 'core', parent: 'coreRing', at: [0, 0, -0.14], pulse: true, sculpt: (s) => {
    blob(s, 0, 0, 0, 4, 4, 3, (x, y) => (Math.hypot(x + 0.5, y + 0.5) < 1.9 ? P.QI_CORE : Math.hypot(x + 0.5, y + 0.5) < 3.1 ? P.QI : P.QI_GOLD));
  } },
  { id: 'hips', parent: 'body', at: [0, 0, 0.3], scale: [0.985, 0.985, 1], fade: 0.82, sculpt: (s) => {
    loft(s, 0, 18, (z) => { const w = lerp(9.6, 7.2, step(z, 6) / 18) + (mod(z, 6) === 5 ? 0.6 : 0); return { w, y: 0, h: w * 1.02 }; }, hide(0, 9, 9));
    for (const z of [2, 7, 12]) flame(s, -1, 0, 7, z, 6, 5, 0.7, MANE);
  } },

  ...Array.from({ length: NECK }, (_, i): BossBone => ({
    id: `neck${i + 1}`, parent: i ? `neck${i}` : 'chest', at: i ? [0, 0, -NECK_LEN * CELL] : [0, 0.16, -0.72], scale: i % 2 ? [0.98, 0.98, 1] : i ? undefined : [0.965, 0.965, 1],
    sculpt: link(-NECK_LEN, neckW(i), neckW(i + 1), 6),
  })),
  // Throat lights: Qi showing between the belly plates, rising from the heart to the jaw.
  ...Array.from({ length: NECK }, (_, i): BossBone => ({
    id: `throat${i + 1}`, parent: `neck${i + 1}`, at: [0, -neckW(i) * CELL * 0.93, -NECK_LEN * CELL * 0.5], pulse: true,
    sculpt: (s) => { s.c(4, -1, 0, -2, -1, P.QI).c(4, -1, 0, 1, 2, P.QI).pair(2, 2, 0, 1, -2, -1, P.QI_GOLD).pair(2, 2, 0, 1, 1, 2, P.QI_GOLD); },
  })),

  { id: 'head', parent: `neck${NECK}`, at: [0, 0.06, -NECK_LEN * CELL], sculpt: (s) => {
    const skin: Paint = (x, y, z) => (y >= 6 ? P.SCALE_DARK : y <= -2 && z < -10 ? P.BELLY : mod(y, 3) === 2 && mod(z + (y & 2) * 2, 6) < 2 ? P.SCALE_LIGHT : P.SCALE);
    loft(s, -12, 3, (z) => ({ w: lerp(7.4, 6.6, Math.abs(z + 5) / 8), y: 2, h: 5.6, n: 3 }), skin);
    loft(s, -25, -11, (z) => ({ w: lerp(4.6, 5.8, (z + 25) / 14), y: lerp(0.6, 1.4, (z + 25) / 14), h: lerp(3, 4.2, (z + 25) / 14), n: 3.4 }), skin);
    // Bulbous nose, gold nostril curls, a ridge down the snout.
    s.rc(8, 1, 4, -27, -22, 1, P.SCALE, 'y').pair(1, 3, 5, 5, -26, -22, P.GOLD).pair(3, 3, 6, 6, -25, -23, P.GOLD_LIGHT).pair(2, 2, 3, 3, -28, -28, P.SCALE_DEEP).pair(4, 4, 2, 4, -26, -24, P.GOLD);
    s.c(2, 5, 6, -21, -12, P.GOLD).c(2, 7, 8, -12, -8, P.GOLD_LIGHT);
    // Heavy brows over lit eyes.
    s.pair(4, 7, 4, 5, -13, -7, P.GOLD).pair(6, 8, 6, 6, -11, -4, P.GOLD).pair(7, 8, 7, 8, -7, -3, P.GOLD_LIGHT);
    s.pair(5, 6, 0, 4, -13, -7, P.SCALE_DEEP).pair(5, 6, 1, 3, -14, -13, P.QI_GOLD).pair(6, 7, 1, 3, -13, -8, P.QI_GOLD).pair(7, 7, 1, 3, -11, -11, P.INK).pair(7, 7, 0, 0, -12, -7, P.GOLD);
    // Teeth, fangs longest in front.
    for (const z of [-14, -17, -20]) s.pair(4, 4, -4, -3, z, z, P.CREAM);
    s.pair(4, 4, -6, -3, -24, -23, P.CREAM).pair(1, 1, -4, -3, -26, -26, P.CREAM);
    // Cheek frills sweep back.
    for (const [y, l] of [[5, 7], [1, 9], [-3, 6]] as const) s.pair(7, 8, y - 1, y, -3, 1, P.MANE_DARK).pair(8, 9, y - 1, y, 1, l - 2, P.MANE).pair(9, 9, y, y, l - 1, l, P.MANE_TIP);
  } },
  { id: 'jaw', parent: 'head', at: [0, -0.16, -0.22], sculpt: (s) => {
    loft(s, -20, 1, (z) => ({ w: lerp(3.8, 6, (z + 20) / 21), y: -1.4, h: 2.2, n: 3.4 }), (_x, y) => (y >= 0 ? P.CRIMSON_DARK : y <= -3 ? P.BELLY : P.SCALE));
    for (const z of [-11, -14, -17]) s.pair(3, 3, 1, 1, z, z, P.CREAM);
    s.pair(3, 3, 1, 2, -20, -19, P.CREAM).c(4, 1, 1, -15, -6, P.MANE);
    // Beard.
    for (const [z, h] of [[-18, 6], [-14, 8], [-10, 5]] as const) for (let i = 0; i < h; i++) s.c(i > h - 3 ? 2 : 4, -4 - i, -4 - i, z + (i >> 1), z + 2 + (i >> 1) - (i > h - 3 ? 1 : 0), i > h - 3 ? P.MANE_TIP : i < 2 ? P.MANE_DARK : P.MANE);
  } },
  // The breath gathering between the jaws; it grows out of nothing in the breath pose.
  { id: 'ember', parent: 'head', at: [0, -0.28, -1.0], pulse: true, sculpt: (s) => { blob(s, 0, 0, 0, 4.4, 4.4, 4.4, (x, y, z) => (mod(x + y + z, 4) === 0 ? P.QI_GOLD : Math.hypot(x + 0.5, y + 0.5) < 2.4 ? P.QI_CORE : P.QI), 2.4); } },
  { id: 'maw', parent: 'jaw', at: [0, 0.03, -0.12], pulse: true, sculpt: (s) => { s.c(6, 0, 1, -4, 1, P.QI).c(4, 1, 2, -3, 1, P.QI_CORE); } },
  ...both({ id: 'horn', parent: 'head', at: [0.24, 0.42, -0.1], rest: [0, 0.14, 0], sculpt: (s) => {
    // Stag antlers, swept back.
    const bark = (k: number): Tone => (k < 0.16 ? P.BROCADE_DARK : k < 0.5 ? P.GOLD : k < 0.8 ? P.GOLD_LIGHT : P.HORN);
    stroke(s, [[0, -1, 0], [2, 6, 4], [4, 9, 12], [5, 14, 19], [5, 15, 24]], (k) => 4 - 3 * k, bark);
    stroke(s, [[3, 8, 8], [6, 13, 7], [7, 17, 9]], (k) => 2.6 - 1.6 * k, (k) => bark(0.4 + k * 0.6));
    stroke(s, [[4, 11, 15], [9, 14, 17]], (k) => 2 - k, (k) => bark(0.5 + k * 0.5));
  } }),
  { id: 'mane', parent: 'head', at: [0, 0.34, 0.06], sculpt: (s) => {
    for (const [x, y, z, h] of [[0, 2, -2, 10], [2, 1, -1, 9], [4, -1, 0, 8], [5, -5, 1, 7]] as const) {
      for (let i = 0; i < h + 4; i += 2) {
        const k = i / (h + 4), d = k > 0.8 ? 0 : 1;
        s.pair(x, x + d, y + Math.floor(i * 0.45) - 1, y + Math.floor(i * 0.45) + d, z + i, z + i + 1, k < 0.25 ? P.MANE_DARK : k < 0.75 ? P.MANE : P.MANE_TIP);
      }
    }
  } },
  ...pairs([
    { id: 'whiskerA', parent: 'head', at: [0.27, 0.1, -1.5], rest: [0.42, 1.2, 0], scale: [0.85, 0.85, 1], sculpt: (s) => { s.box(-1, 0, -1, 0, 0, 9, P.GOLD); } },
    { id: 'whiskerB', parent: 'whiskerA*', at: [0, 0, 0.58], scale: [0.7, 0.7, 1], sculpt: (s) => { s.box(-1, 0, -1, 0, 0, 9, P.GOLD_LIGHT); } },
    { id: 'whiskerC', parent: 'whiskerB*', at: [0, 0, 0.58], scale: [0.8, 0.8, 1], sculpt: (s) => { s.box(-1, -1, -1, -1, 0, 7, P.GOLD_LIGHT).box(-1, 0, -1, 0, 8, 10, P.QI); } },
  ]),

  ...Array.from({ length: TAIL }, (_, i): BossBone => ({
    id: `tail${i + 1}`, parent: i ? `tail${i}` : 'hips', at: [0, 0, i ? TAIL_LEN * CELL : 1.08], scale: i % 2 ? [0.98, 0.98, 1] : undefined,
    sculpt: link(TAIL_LEN, tailW(i), tailW(i + 1), i < 6 ? 6 - (i >> 1) : 0),
  })),
  { id: 'fluke', parent: `tail${TAIL}`, at: [0, 0, TAIL_LEN * CELL], sculpt: (s) => {
    // A flame-shaped fin: one long tongue and two pairs of shorter ones, tipped with Qi.
    const tongue = (y: number, rise: number, n: number): void => {
      for (let i = 0; i < n; i++) {
        const k = i / n, h = Math.round(2.4 * Math.sin(Math.PI * (0.25 + 0.75 * k))), yy = y + Math.round(i * rise);
        s.c(2, yy - h, yy + h - 1, i, i, k < 0.3 ? P.MANE_DARK : k < 0.66 ? P.MANE : k < 0.85 ? P.MANE_TIP : P.QI);
      }
    };
    tongue(0, 0, 15);
    tongue(0, 0.7, 11); tongue(0, -0.5, 9);
    s.c(4, -2, 1, -1, 2, P.GOLD);
  } },

  ...legs,
  ...wing,
];

// ============================================================================ poses

/** Bend a run of links: pitch per link, plus a travelling sideways wave that grows along it. */
function serpent(p: PoseBuffer, id: string, pitch: readonly number[], t: number, amp: number, speed: number, lag: number): void {
  pitch.forEach((x, i) => {
    const k = (i + 1) / pitch.length, a = t * speed - i * lag;
    p.turn(`${id}${i + 1}`, x + amp * 0.25 * k * Math.sin(a * 0.7 + 1), amp * (0.5 + 0.5 * k) * Math.sin(a), 0);
  });
}

const NECK_S = [0.75, 0.35, 0.0, -0.4, -0.45];
const NECK_LOW = [-0.1, 0.1, 0.15, 0.05, -0.05];
const NECK_COIL = [1.05, 0.75, 0.1, -0.75, -0.85];
const NECK_LINE = [0.12, 0.1, 0, -0.02, -0.05];
const TAIL_FLOOR = [0.31, 0.26, 0.03, -0.18, -0.28, -0.24, -0.14];
const TAIL_HANG = [0.3, 0.25, 0.1, -0.08, -0.24, -0.3, -0.28];
const TAIL_LINE = [0.02, 0.02, 0, -0.03, -0.05, -0.05, -0.04];
const mixed = (a: readonly number[], b: readonly number[], k: number): number[] => a.map((v, i) => lerp(v, b[i], k));

/** Small enough to hide behind the tongue. */
const EMBER_OUT = 0.15;
const LUNGE = 1.8, BREATH = 3.2, BEAT = 1.5;

/** Legs tucked up for flight. k = 0 dangling, 1 drawn back along the belly. */
function tuck(p: PoseBuffer, k: number, t: number): void {
  const w = 0.06 * Math.sin(t * 2.1);
  p.turnPair('legF', lerp(0.35, -0.75, k) + w, 0, 0.12); p.turnPair('shinF', lerp(-0.95, -0.55, k)); p.turnPair('footF', lerp(-0.35, -0.9, k));
  p.turnPair('legB', lerp(0.15, -1.0, k) - w, 0, 0.1); p.turnPair('shinB', lerp(-0.9, -0.45, k)); p.turnPair('footB', lerp(-0.4, -0.9, k));
}

function animate(p: PoseBuffer, { t, state }: PoseMoment): void {
  const s = state as DragonState, breath = Math.sin(t * 1.5);
  // Always alive: whiskers and mane drift, the heart beats.
  const wind = s === 'air_dive' ? 1 : s === 'ground_idle' ? 0 : 0.4;
  for (const [i, b] of ['whiskerA', 'whiskerB', 'whiskerC'].entries()) p.turnPair(b, (i ? -0.3 : 0) + 0.1 * Math.sin(t * 1.7 - i * 0.9), -0.3 * i - 0.45 * wind * (i === 0 ? 1 : 0.2) + 0.16 * Math.sin(t * 1.3 - i * 0.8));
  p.turn('mane', 0.06 * Math.sin(t * 1.9) + 0.1 * wind, 0.05 * Math.sin(t * 1.2));
  p.turn('fluke', 0, 0.22 * Math.sin(t * 1.4 - 5));
  p.glow = 1 + 0.25 * Math.sin(t * 2.4);
  p.stretch('core', 1 + 0.05 * Math.sin(t * 2.4));
  if (s !== 'breath') p.stretch('ember', EMBER_OUT);

  if (s === 'ground_idle') {
    stand(p, 0.02 * breath, 0, 0.03);
    p.stretch('chest', 1 + 0.008 * breath, 1 + 0.008 * breath, 1);
    serpent(p, 'neck', NECK_S, t, 0.1, 0.9, 0.55);
    serpent(p, 'tail', TAIL_FLOOR, t, 0.2, 0.9, 0.6);
    p.turn('head', -0.3 + 0.03 * breath, 0.08 * Math.sin(t * 0.6));
    p.turn('jaw', -0.1 - 0.04 * breath);
    wings(p, 0.02 * (1 + breath), 0.3, 0, 0);
  } else if (s === 'ground_lunge') {
    const u = loop(t, LUNGE);
    // Coil back, strike, hold the bite, draw back.
    const coil = keys(u, [[0, 0], [0.34, 1], [0.46, 0], [1, 0]]), hit = keys(u, [[0, 0], [0.34, 0], [0.46, 1], [0.6, 1], [1, 0]]);
    stand(p, -0.14 * coil - 0.1 * hit, 0.34 * coil - 0.62 * hit, 0.14 * coil - 0.1 * hit);
    serpent(p, 'neck', mixed(mixed(NECK_S, NECK_COIL, coil), NECK_LOW, hit), t, 0.05 * (1 - hit), 0.9, 0.55);
    serpent(p, 'tail', mixed(TAIL_FLOOR, TAIL_LINE, 0.25 * hit), t, 0.2, 1.4, 0.6);
    p.turn('head', lerp(-0.3 - 0.2 * coil, -0.1, hit));
    p.turn('jaw', -keys(u, [[0, 0.1], [0.3, 0.35], [0.42, 0.85], [0.5, 0.06], [0.7, 0.06], [1, 0.1]]));
    wings(p, 0.1 * coil, 0.3, 0, 0);
    p.glow = 1 + 0.9 * coil;
  } else if (s === 'air_hover') {
    const a = (t / BEAT) * TAU, beat = Math.sin(a);
    p.shift('body', 0, 2.25 - 0.16 * Math.sin(a - 0.5), 0);
    p.turn('body', 0.38 + 0.03 * Math.sin(a - 0.8));
    p.turn('hips', -0.12);
    serpent(p, 'neck', NECK_S.map((v) => v * 0.85), t, 0.1, 1.1, 0.55);
    serpent(p, 'tail', TAIL_HANG, t, 0.22, 1.3, 0.6);
    p.turn('head', -0.5 + 0.05 * beat, 0.08 * Math.sin(t * 0.7));
    p.turn('jaw', -0.14);
    tuck(p, 0.45, t);
    wings(p, 1, 0.14 + 0.55 * beat, 0.26 * Math.sin(a - 0.9), 0);
  } else if (s === 'air_dive') {
    p.shift('body', 0, 2.5 + 0.03 * Math.sin(t * 9), 0);
    p.turn('body', -0.62, 0, 0.05 * Math.sin(t * 2));
    p.turn('hips', 0.06);
    serpent(p, 'neck', NECK_LINE, t, 0.04, 3, 0.6);
    serpent(p, 'tail', TAIL_LINE, t, 0.09, 3.4, 0.7);
    p.turn('head', -0.02);
    p.turn('jaw', -0.42);
    tuck(p, 1, t);
    wings(p, 0.94, 0.34 + 0.04 * Math.sin(t * 7), 0.06, 0.62);
    p.glow = 1.5 + 0.2 * Math.sin(t * 8);
  } else {
    const u = loop(t, BREATH), a = (t / BEAT) * TAU;
    // Draw breath until the throat blazes, then pour it out at the floor.
    const draw = keys(u, [[0, 0], [0.3, 1], [0.4, 0], [1, 0]]), pour = keys(u, [[0, 0], [0.32, 0], [0.42, 1], [0.82, 1], [1, 0]]);
    p.shift('body', 0, 2.5 - 0.1 * Math.sin(a - 0.5) + 0.12 * draw, 0.2 * pour);
    p.turn('body', 0.38 + 0.14 * draw - 0.14 * pour);
    p.turn('hips', -0.12);
    serpent(p, 'neck', mixed(mixed(NECK_S.map((v) => v * 0.85), NECK_COIL, draw), [0.2, 0, -0.15, -0.2, -0.2], pour), t, 0.08 * (1 - pour), 1.1, 0.55);
    serpent(p, 'tail', TAIL_HANG, t, 0.2, 1.3, 0.6);
    p.turn('head', lerp(-0.5 - 0.1 * draw, -0.3, pour) + 0.015 * pour * Math.sin(t * 40), 0.16 * pour * Math.sin(t * 2.6));
    p.turn('jaw', -0.14 - 0.2 * draw - 0.5 * pour);
    p.stretch('ember', lerp(EMBER_OUT, 1 + 0.12 * Math.sin(t * 34), Math.max(0.7 * draw, pour)));
    p.shift('ember', 0, 0, -0.45 * pour);
    tuck(p, 0.25, t);
    wings(p, 1, 0.22 + 0.36 * Math.sin(a), 0.2 * Math.sin(a - 0.9), 0);
    p.glow = 1 + 0.6 * Math.max(draw, pour) + 0.15 * pour * Math.sin(t * 30);
  }
}

const link3 = (id: string, n: number, every = 1): { id: string; bone: string }[] => Array.from({ length: n }, (_, i) => i + 1).filter((i) => i % every === 0 || i === 1).map((i) => ({ id: `${id}${i}`, bone: `${id}${i}` }));

export const dragon = defineBoss({
  id: 'sky_breaker_dragon',
  name: 'Sky-Breaker Dragon',
  bones,
  states: {
    ground_idle: { phase: 1, period: 0 },
    ground_lunge: { phase: 1, period: LUNGE, strikeAt: LUNGE * 0.46 },
    air_hover: { phase: 2, period: 0 },
    air_dive: { phase: 2, period: 0 },
    breath: { phase: 2, period: BREATH, strikeAt: BREATH * 0.42 },
  },
  sockets: [
    { id: 'core', bone: 'core', at: [0, 0, -0.1] },
    { id: 'throat', bone: 'throat3', at: [0, 0, 0] },
    { id: 'mouth', bone: 'head', at: [0, -0.2, -1.6] },
    { id: 'crown', bone: 'head', at: [0, 1, 0] },
    { id: 'rider', bone: 'chest', at: [0, 0.75, 0.2] },
    { id: 'clawL', bone: 'footFL', at: [0, -0.1, -0.5] },
    { id: 'clawR', bone: 'footFR', at: [0, -0.1, -0.5] },
    { id: 'wingtipL', bone: 'finger1L', at: [-2.8, 0, 0] },
    { id: 'wingtipR', bone: 'finger1R', at: [2.8, 0, 0] },
    { id: 'tailtip', bone: 'fluke', at: [0, 0, 1] },
  ],
  weakPoints: [
    { socket: 'core', radius: 0.45 },
    { socket: 'throat', radius: 0.4, states: ['breath'] },
  ],
  hitBoxes: [
    { id: 'head', bone: 'head', at: [0, 0.1, -0.75], size: [1, 0.9, 1.95] },
    { id: 'jaw', bone: 'jaw' },
    { id: 'chest', bone: 'chest', at: [0, 0, -0.25], size: [1.4, 1.4, 1.45] },
    { id: 'hips', bone: 'hips', at: [0, 0, 0.58], size: [1.2, 1.2, 1.2] },
    ...link3('neck', NECK), ...link3('tail', TAIL), { id: 'fluke', bone: 'fluke' },
    ...['F', 'B'].flatMap((k) => ['L', 'R'].flatMap((side) => ['leg', 'shin', 'foot'].map((part) => ({ id: `${part}${k}${side}`, bone: `${part}${k}${side}` })))),
    ...['L', 'R'].flatMap((side) => ['wingArm', 'wingFore', 'finger1', 'finger2', 'finger3', 'finger4'].map((part) => ({ id: `${part}${side}`, bone: `${part}${side}` }))),
  ],
  lights: [{ socket: 'core', color: 0x4fe4ff, intensity: 6, distance: 8 }],
  budget: 33000,
  animate,
});
