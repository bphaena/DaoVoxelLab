/** The Silk Wurm: first body of the tree boss. Jade-and-amber armour over a pale grub, silk sacs alight along its back. */
import { CELL, type Sculpt, type Tone } from '../../entities/schema';
import * as P from '../palette';
import { keys, loop, type CaterpillarState, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, both, flame, loft, mod, step, stroke } from '../shapes';

/** Distance between segment centres, cells. */
const STEP = 12, LEN = STEP * CELL;
const BODY_Y = 17 * CELL;
/** Half width of each segment: heavy shoulders, tapering rear. */
const GIRTH = [12.4, 13.6, 13.6, 12.6, 10.6] as const;

const segment = (g: number, last: boolean) => (s: Sculpt): void => {
  // The soft body bulges between the plates.
  loft(s, -8, 8, (z) => { const w = g * Math.sqrt(1 - (step(z + 2, 5) / 13) ** 2); return { w, y: -0.5, h: w * 0.92 }; },
    (x, y, z) => (y < -7 ? P.GRUB_SHADE : Math.abs(z) > 5 ? P.GRUB_SHADE : P.GRUB));
  // A plate over the back, rimmed with amber and flaring backwards over the next one.
  loft(s, -6, 7, (z) => { const w = g * (z < -2 ? 1 : z < 4 ? 1.06 : 1.13); return { w, y: 0, h: w * 0.96 }; }, (x, y, z) => {
    const ax = Math.abs(x + 0.5), skirt = -3 + Math.round(1.6 * Math.cos(z * 0.48));
    if (y < skirt) return null;
    if (z === 7 || z === 6) return P.AMBER;
    if (y <= skirt + 1) return P.AMBER_DARK;
    if (z === -6) return P.ARMOR_DARK;
    // A lit spiracle in an amber ring on each flank.
    const d = Math.hypot(z + 0.5, y - 2.5);
    if (ax > g * 0.72 && d < 4.2) return d < 1.7 ? P.SAC : d < 2.9 ? P.CHITIN : P.AMBER_LIGHT;
    if (ax < 2) return P.AMBER_LIGHT;
    if (ax < 3) return P.ARMOR_DARK;
    return z > 2 ? P.ARMOR_LIGHT : z < -3 || mod(y, 6) === 0 ? P.ARMOR_DARK : P.ARMOR;
  });
  const top = Math.round(g * 0.96);
  flame(s, -1, 0, top, -1, 5, 5, 0.8, [P.AMBER_DARK, P.AMBER, P.AMBER_LIGHT]);
  if (last) {
    // A rounded plate closes the rear.
    loft(s, 8, 12, (z) => { const w = g * [0.98, 0.9, 0.8, 0.66, 0.46][z - 8]; return { w, y: 0, h: w * 0.94 }; }, (x, y, z) => (y < -4 ? P.GRUB_SHADE : z === 9 ? P.AMBER_DARK : Math.abs(x + 0.5) < 2 ? P.AMBER_LIGHT : P.ARMOR_DARK));
    // The tail horn, curling forward over the back, and two amber claspers.
    stroke(s, [[0, top - 3, 4], [0, top + 4, 9], [0, top + 11, 9], [0, top + 15, 5]], (k) => 5 - 4 * k, (k) => (k < 0.35 ? P.ARMOR_DARK : k < 0.75 ? P.AMBER : P.AMBER_LIGHT));
    s.pair(3, 6, -9, -5, 8, 12, P.CHITIN).pair(3, 5, -10, -7, 12, 14, P.AMBER);
  }
};

const sacs = (g: number) => (s: Sculpt): void => {
  const x = g * 0.52, y = g * 0.1, tone = (i: number, j: number, k: number): Tone => {
    const d = Math.hypot(Math.abs(i + 0.5) - x, k + 0.5);
    return j > y + 2.2 && d < 2.2 ? P.SAC_CORE : j < y - 0.5 ? P.SAC_DEEP : P.SAC;
  };
  blob(s, x, y, 0, 4.3, 4.8, 5, tone);
  blob(s, -x, y, 0, 4.3, 4.8, 5, tone);
};

/** Stubby legs: a fat cuff, a dark shank and two amber hooks. */
const leg = (s: Sculpt): void => {
  s.round(-3, 2, -3, 2, -3, 2, 1, P.ARMOR_DARK, 'y').round(-2, 1, -5, -3, -2, 1, 0, P.CHITIN, 'y').box(-2, -2, -6, -5, -3, -2, P.AMBER_LIGHT).box(1, 1, -6, -5, -3, -2, P.AMBER_LIGHT).box(-1, 0, -6, -6, 1, 1, P.AMBER);
};

/** Segments hang off the middle one, so the front can rear up while the rest stays planted. */
const segments: BossBone[] = [3, 2, 1, 4, 5].flatMap((n): BossBone[] => {
  const g = GIRTH[n - 1], dir = n < 3 ? -1 : n > 3 ? 1 : 0;
  const parent = n === 3 ? 'body' : `seg${n - dir}`;
  const mid = (dir * LEN) / 2;
  return [
    { id: `seg${n}`, parent, at: [0, 0, n === 3 ? 0 : Math.abs(n - 3) === 1 ? mid : mid * 2], shift: [0, 0, (dir * STEP) / 2], scale: n === 5 ? [0.98, 0.98, 1] : undefined, fade: 0.85, sculpt: segment(g, n === 5) },
    { id: `sac${n}`, parent: `seg${n}`, at: [0, g * 0.8 * CELL, mid], pulse: true, sculpt: sacs(g) },
    ...both({ id: `leg${n}`, parent: `seg${n}`, at: [g * 0.56 * CELL, -11 * CELL, mid], sculpt: leg }),
  ];
});

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  ...segments,
  { id: 'head', parent: 'seg1', at: [0, 0, -LEN], sculpt: (s) => {
    // A horned jade helm over a dark face.
    loft(s, -13, 3, (z) => { const k = (step(z + 1, 4) + 12) / 16; return { w: 8.2 + 3.2 * Math.sqrt(k), y: 0.5, h: 8 + 3.4 * Math.sqrt(k), n: 2.9 }; }, (x, y, z) => {
      const ax = Math.abs(x + 0.5);
      if (z <= -11 && y < 5) return y < -5 ? P.GRUB_SHADE : P.CHITIN;
      if (ax < 2) return P.AMBER_LIGHT;
      if (z === 3 || z === -10) return P.AMBER;
      return y < -5 ? P.ARMOR_DARK : ax < 3 || mod(y, 5) === 0 ? P.ARMOR_DARK : z > -4 ? P.ARMOR_LIGHT : P.ARMOR;
    });
    // Brow plate, scowling inwards over the eyes.
    for (let i = 0; i < 9; i++) s.pair(i, i, 3 + (i >> 1), 5 + (i >> 1), -16, -11, i < 2 ? P.AMBER_LIGHT : P.AMBER);
    // One great eye and two small ones on each side.
    s.pair(3, 6, 0, 2, -14, -13, P.SAC).pair(4, 5, 1, 1, -15, -14, P.SAC_CORE).pair(7, 8, -2, -1, -13, -12, P.SAC).pair(3, 4, -3, -2, -14, -13, P.SAC_DEEP);
    // Mouth.
    s.c(6, -8, -5, -14, -12, P.CRIMSON_DARK).c(2, -6, -5, -15, -14, P.AMBER_DARK);
    for (const [x, h] of [[7, 9], [3, 6]] as const) {
      const horn = (sx: number): void => { stroke(s, [[sx < 0 ? -x : x - 1, 9, -5], [sx * (x + 2), 9 + h * 0.6, -3], [sx * (x + 2), 9 + h, 2]], (k) => 4 - 3 * k, (k) => (k < 0.3 ? P.AMBER_DARK : k < 0.7 ? P.AMBER : P.AMBER_LIGHT)); };
      horn(1); horn(-1);
    }
  } },
  ...both({ id: 'mandible', parent: 'head', at: [0.4, -0.36, -0.72], sculpt: (s) => {
    s.round(-2, 2, -2, 2, -2, 2, 1, P.ARMOR_DARK, 'y');
    stroke(s, [[0, 0, -1], [3, 0, -5], [3, 0, -9], [0, 0, -13], [-4, 0, -15]], (k) => 4.4 - 3.4 * k, (k) => (k < 0.22 ? P.ARMOR : k < 0.7 ? P.CHITIN : P.AMBER_LIGHT));
    // Serrations on the inner edge.
    for (const z of [-5, -8, -11]) s.box(z < -9 ? -1 : 0, z < -9 ? 0 : 1, 0, 0, z - 1, z, P.AMBER_LIGHT);
  } }),
  ...both({ id: 'feeler', parent: 'head', at: [0.42, 0.1, -0.78], rest: [0.35, -0.55, 0], scale: [0.65, 0.65, 1], sculpt: (s) => { s.box(-1, 0, -1, 0, -7, 0, P.AMBER_DARK).box(-1, 0, -1, 0, -10, -8, P.SAC); } }),
];

/** A wave runs up the body from tail to head. */
const AMP = 0.17, WAVE = 2.1, LEG_LEN = BODY_Y;

function undulate(p: PoseBuffer, phase: number, amp: number): void {
  const slope = (z: number): number => amp * WAVE * Math.cos(phase + WAVE * z);
  const pitch = (n: number): number => -Math.atan(slope((n - 3) * LEN));
  // Follow the chain out from the middle to find the lowest pair of legs, and set that on the floor.
  const rise = (n: number): number => Math.sin(pitch(n)) * LEN * 0.5, foot = (n: number): number => LEG_LEN * (1 - Math.cos(pitch(n)));
  const up = [0, 0, 0, 0, 0];
  up[1] = rise(3) + rise(2); up[0] = up[1] + rise(2) + rise(1);
  up[3] = -rise(3) - rise(4); up[4] = up[3] - rise(4) - rise(5);
  p.shift('body', 0, -Math.min(...up.map((v, i) => v + foot(i + 1))), 0);
  p.turn('seg3', pitch(3));
  p.turn('seg2', pitch(2) - pitch(3)); p.turn('seg1', pitch(1) - pitch(2));
  p.turn('seg4', pitch(4) - pitch(3)); p.turn('seg5', pitch(5) - pitch(4));
  p.turn('head', -pitch(1) * 0.8);
}

const REAR = 2.4;

function animate(p: PoseBuffer, { t, state, distance }: PoseMoment): void {
  const s = state as CaterpillarState, breath = Math.sin(t * 1.6);
  for (let n = 1; n <= 5; n++) p.stretch(`sac${n}`, 1 + 0.07 * Math.sin(t * 2.2 - n * 0.9));
  p.glow = 1 + 0.25 * Math.sin(t * 2.2);
  p.turnPair('feeler', 0.15 * Math.sin(t * 2.7), 0.2 * Math.sin(t * 1.9));

  if (s === 'crawl') {
    const phase = distance * 2.6;
    undulate(p, phase, AMP);
    for (let n = 1; n <= 5; n++) p.turnPair(`leg${n}`, 0.5 * Math.cos(phase + WAVE * (n - 3) * LEN));
    for (let n = 1; n <= 5; n++) p.turn(`seg${n}`, 0, (n < 3 ? -0.04 : 0.04) * Math.sin(phase * 0.5 - n * 0.8));
    p.turnPair('mandible', 0, 0.1 * Math.sin(t * 5));
  } else if (s === 'idle') {
    undulate(p, t * 1.3, 0.035);
    p.turn('head', 0.04 * breath, 0.12 * Math.sin(t * 0.7));
    p.turn('seg1', 0, 0.06 * Math.sin(t * 0.7 - 0.5));
    p.turnPair('mandible', 0, 0.12 * breath);
  } else {
    // Rear up on the hind segments, hang there, then slam down biting.
    const u = loop(t, REAR), up = keys(u, [[0, 0], [0.35, 1], [0.58, 1], [0.7, -0.12], [0.8, 0], [1, 0]]), snap = keys(u, [[0, 0], [0.3, 0.38], [0.64, 0.42], [0.72, -0.3], [1, 0]]);
    const lift = Math.max(0, up);
    p.turn('seg3', 0.16 * lift);
    p.shift('body', 0, 0.06 * lift, 0);
    p.turn('seg4', -0.16 * lift);
    p.turn('seg2', 0.5 * lift, 0.05 * Math.sin(t * 3) * lift);
    p.turn('seg1', 0.55 * lift);
    p.turn('head', -0.75 * lift + 0.05 * breath);
    p.turnPair('mandible', 0, -snap + 0.08 * Math.sin(t * 16) * lift);
    for (const n of [1, 2]) p.turnPair(`leg${n}`, (0.5 + 0.25 * Math.sin(t * 9 + n)) * lift, 0, 0.3 * lift);
    p.glow = 1 + 0.9 * lift;
  }
}

export const caterpillar = defineBoss({
  id: 'silk_wurm_caterpillar',
  name: 'Silk Wurm Caterpillar',
  bones,
  speed: 1.1,
  states: { idle: { phase: 1, period: 0 }, crawl: { phase: 1, period: 0 }, rear: { phase: 1, period: REAR, strikeAt: REAR * 0.7 } },
  sockets: [
    { id: 'core', bone: 'sac3', at: [0, 0.1, 0] },
    ...[1, 2, 4, 5].map((n) => ({ id: `sac${n}`, bone: `sac${n}`, at: [0, 0.1, 0] as const })),
    { id: 'mouth', bone: 'head', at: [0, -0.4, -1] },
    { id: 'spinneret', bone: 'seg5', at: [0, -0.1, LEN + 0.1] },
  ],
  weakPoints: [{ socket: 'core', radius: 0.7 }, ...[1, 2, 4, 5].map((n) => ({ socket: `sac${n}`, radius: 0.65 }))],
  hitBoxes: [
    { id: 'head', bone: 'head' }, { id: 'mandibleL', bone: 'mandibleL' }, { id: 'mandibleR', bone: 'mandibleR' },
    ...[1, 2, 3, 4, 5].flatMap((n) => [{ id: `seg${n}`, bone: `seg${n}` }, { id: `sac${n}`, bone: `sac${n}` }, { id: `leg${n}L`, bone: `leg${n}L` }, { id: `leg${n}R`, bone: `leg${n}R` }]),
  ],
  lights: [{ socket: 'core', color: 0x6dffd2, intensity: 5, distance: 7 }],
  budget: 21000,
  animate,
});
