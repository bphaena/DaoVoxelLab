/** The Spirit Cocoon: second body of the tree boss. A woven chrysalis of four hinged petals around a glowing butterfly. */
import { CELL, hash, type Sculpt, type Tone } from '../../entities/schema';
import * as P from '../palette';
import { TAU, lerp, loop, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { both, mod, stroke } from '../shapes';

/** Radius of the shell by height, cells. */
const PROFILE = [[3, 6], [6, 9.5], [10, 12.4], [15, 14.2], [21, 14.8], [27, 14.2], [33, 12], [38, 9], [42, 6], [46, 3.6]] as const;
const radius = (y: number): number => {
  const i = Math.max(1, PROFILE.findIndex(([py]) => y <= py)), [y0, r0] = PROFILE[i - 1], [y1, r1] = PROFILE[i];
  return lerp(r0, r1, Math.min(1, Math.max(0, (y - y0) / (y1 - y0))));
};
/** Petals run between these heights; a base and a cap hold them. */
const LOW = 9, HIGH = 38, MID = 22;

interface Skin { r: number; a: number; strand: 'jade' | 'gold' | null; frame: boolean; window: boolean; crack: number }

/** What the weave looks like at a cell of the shell. */
function skinAt(x: number, yy: number, z: number): Skin {
  const y = Math.floor(yy / 2) * 2 + 1;
  const r = Math.hypot(x + 0.5, z + 0.5), a = Math.atan2(x + 0.5, -(z + 0.5)) / TAU;
  const d1 = Math.abs(mod(a * 10 + y / 11, 1) - 0.5), d2 = Math.abs(mod(a * 10 - y / 11, 1) - 0.5);
  const over = mod(Math.floor(a * 10 + y / 11) + Math.floor(a * 10 - y / 11), 2) === 0;
  const jade = d1 < 0.13, gold = d2 < 0.13;
  // Almond windows front and back, where the sleeper shows.
  const side = Math.min(Math.abs(a), 0.5 - Math.abs(a)) * TAU * radius(y), v = (y - MID) / 12.5, open = Math.abs(v) < 1 ? 9.6 * (1 - v * v) ** 0.7 : 0;
  // Cracks: one jagged line down every seam, and a wilder one down every petal.
  const q = mod(a + 0.125, 0.25) * TAU * radius(y), w = 0.25 * TAU * radius(y), zig = (k: number): number => 2.2 * (Math.abs(mod(y / 7 + k, 1) * 2 - 1) * 2 - 1) + (hash(0, y >> 1, k, 5) - 0.5) * 1.6;
  const crack = Math.min(Math.abs(q - zig(0)), Math.abs(w - q + zig(0)), Math.abs(q - w * 0.5 - zig(3) * 2.1));
  return { r, a, strand: jade && (!gold || over) ? 'jade' : gold ? 'gold' : null, frame: side < open + 1.8, window: side < open, crack };
}

const quadrant = (x: number, z: number): number => (Math.abs(x + 0.5) > Math.abs(z + 0.5) ? (x >= 0 ? 1 : 3) : z < 0 ? 0 : 2);

/** The woven wall between two heights. Cells are placed relative to (px, py, pz). */
function wall(s: Sculpt, y0: number, y1: number, keep: (x: number, z: number) => boolean, pivot: readonly [number, number, number], cracked: boolean, pane = false, solid = false): void {
  for (let y = y0; y <= y1; y++) for (let x = -17; x <= 16; x++) for (let z = -17; z <= 16; z++) {
    if (!keep(x, z)) continue;
    if (solid && Math.hypot(x + 0.5, z + 0.5) <= radius(Math.floor(y / 2) * 2 + 1) - 1) s.set(x - pivot[0], y - pivot[1], z - pivot[2], P.JADE_DARK);
    const R = radius(Math.floor(y / 2) * 2 + 1), k = skinAt(x, y, z);
    if (k.r > R + 1 || k.r <= R - 2) continue;
    const put = (t: Tone): void => { s.set(x - pivot[0], y - pivot[1], z - pivot[2], t); };
    const inPetal = y >= LOW && y < HIGH, split = cracked && inPetal && k.crack < 1.5;
    if (pane) {
      if (k.window && k.r <= R && k.r > R - 1) put(P.WING_TEAL);
      continue;
    }
    if (k.window && inPetal) continue;
    if (split) {
      // Light wells up from inside the broken weave.
      if (k.r <= R - 0.6) put(k.crack < 0.6 ? P.FISSURE : P.FISSURE_EDGE);
      continue;
    }
    if (k.frame && inPetal) put(k.r > R ? P.GOLD_LIGHT : P.GOLD);
    else if (k.strand) { put(k.strand === 'jade' ? (k.r > R ? P.JADE_LIGHT : P.JADE) : k.r > R ? P.GOLD : P.BROCADE_DARK); }
    else if (k.r <= R) put(k.r > R - 1 ? P.ARMOR_DARK : P.JADE_DARK);
  }
}

const PETALS = [
  { id: 'F', q: 0, at: [0, LOW, -11] }, { id: 'R', q: 1, at: [11, LOW, 0] },
  { id: 'B', q: 2, at: [0, LOW, 11] }, { id: 'L', q: 3, at: [-11, LOW, 0] },
] as const;

const petals: BossBone[] = PETALS.flatMap(({ id, q, at }): BossBone[] => {
  const keep = (x: number, z: number): boolean => quadrant(x, z) === q, build = (cracked: boolean) => (s: Sculpt): void => wall(s, LOW, HIGH - 1, keep, at, cracked);
  return [
    { id: `petal${id}`, parent: 'shell', at: [at[0] * CELL, at[1] * CELL, at[2] * CELL] },
    { id: `weave${id}`, parent: `petal${id}`, at: [0, 0, 0], stages: ['intact'], fade: 0.85, sculpt: build(false) },
    { id: `broken${id}`, parent: `petal${id}`, at: [0, 0, 0], stages: ['cracked', 'bursting'], pulse: true, fade: 0.85, sculpt: build(true) },
    ...(q % 2 === 0 ? [{ id: `pane${id}`, parent: `petal${id}`, at: [0, 0, 0], stages: ['intact', 'cracked'], veil: 0.34, sculpt: (s: Sculpt) => wall(s, LOW, HIGH - 1, keep, at, false, true) } satisfies BossBone] : []),
  ];
});

/** Half of the sleeping butterfly, as a flat emblem: one raised forewing and one hindwing. */
const halfWing = (s: Sculpt): void => {
  for (let x = 0; x <= 11; x++) for (let y = -12; y <= 13; y++) {
    // Forewing swept up and out, hindwing rounder and smaller, with a notch between them.
    const upper = ((x - 4.6 - (y - 4) * 0.42) / 4) ** 2 + ((y - 4) / 6.6) ** 2, lower = ((x - 3.4) / 3.6) ** 2 + ((y + 6) / 4.2) ** 2;
    const d = Math.min(upper, lower);
    if (d > 1) continue;
    s.box(x, x, y, y, -1, 0, d > 0.6 ? P.SLEEPER_GOLD : d > 0.22 ? P.SLEEPER : P.SLEEPER_RED);
  }
};

const SHARDS = Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * TAU + hash(i, 1, 0) * 0.5, y: 12 + hash(i, 2, 0) * 26, r: 20 + hash(i, 3, 0) * 7 }));

const bones: BossBone[] = [
  { id: 'body', at: [0, 0, 0] },
  { id: 'roots', parent: 'body', at: [0, 0, 0], scale: [1.03, 0.97, 1.03], sculpt: (s) => {
    // Silk ropes lash it to the floor.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + 0.3, c = Math.cos(a), n = Math.sin(a), far = 15 + (i % 3) * 2.5;
      stroke(s, [[c * 6, 6, n * 6], [c * 11, 3, n * 11], [c * far, 0, n * far], [c * (far + 3), 0, n * (far + 3)]], (k) => 3.4 - 2 * k, (k) => (i % 3 === 0 ? (k < 0.6 ? P.GOLD : P.BROCADE_DARK) : k < 0.5 ? P.SILK : P.SILK_SHADE));
    }
    s.disc('y', 0, 1, 18, P.SILK_SHADE);
  } },
  { id: 'shell', parent: 'body', at: [0, 0, 0] },
  { id: 'base', parent: 'shell', at: [0, 0, 0], sculpt: (s) => {
    wall(s, 2, LOW - 1, () => true, [0, 0, 0], false, false, true);
    s.disc('y', LOW - 1, LOW - 1, radius(LOW) * 2 + 3, P.GOLD, radius(LOW) * 2 - 4);
  } },
  { id: 'cap', parent: 'shell', at: [0, HIGH * CELL, 0], sculpt: (s) => {
    wall(s, HIGH, 45, () => true, [0, HIGH, 0], false, false, true);
    s.disc('y', 0, 0, radius(HIGH) * 2 + 3, P.GOLD, radius(HIGH) * 2 - 4);
    // The cord it hangs by, spreading into silk ties.
    s.disc('y', 8, 9, 9, P.GOLD_LIGHT).disc('y', 10, 13, 5, (_x, y) => (mod(y, 2) ? P.SILK : P.SILK_SHADE)).disc('y', 14, 14, 7, P.GOLD);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; stroke(s, [[Math.cos(a) * 1.5, 14, Math.sin(a) * 1.5], [Math.cos(a) * 5, 18, Math.sin(a) * 5]], () => 1.6, () => (i % 2 ? P.SILK : P.GOLD)); }
  } },
  { id: 'imago', parent: 'shell', at: [0, MID * CELL, 0], pulse: true, sculpt: (s) => {
    s.c(2, -9, 8, -2, 1, (_x, y) => (mod(y, 3) === 0 ? P.SLEEPER_RED : P.SLEEPER_GOLD));
    for (let i = 0; i < 4; i++) s.pair(1 + (i >> 1), 1 + (i >> 1), 9 + i, 9 + i, -1, 0, P.SLEEPER_GOLD);
  } },
  ...both({ id: 'wing', parent: 'imago', at: [0.06, 0, 0], pulse: true, sculpt: halfWing }),
  ...petals,
  ...SHARDS.map((_, i): BossBone => ({ id: `shard${i}`, parent: 'body', at: [0, 0, 0], stages: ['bursting'], pulse: true, sculpt: (s) => {
    const w = 2 + (i % 2);
    for (let y = -3; y <= 3; y++) s.box(-w + (Math.abs(y) >> 1), w - 1 - (Math.abs(y) >> 1), y, y, -1, 0, i % 3 === 0 ? P.GOLD : y > 1 ? P.FISSURE_EDGE : i % 3 === 1 ? P.JADE : P.JADE_LIGHT);
  } })),
];

/** Heartbeat: a strong beat and a soft one. 0..1. */
const thump = (t: number, period: number): number => {
  const u = loop(t, period), bump = (at: number, w: number): number => Math.exp(-(((u - at) / w) ** 2));
  return bump(0.18, 0.08) + 0.55 * bump(0.42, 0.08);
};
const HEART: Record<string, number> = { intact: 2, cracked: 1.25, bursting: 0.7 };

function animate(p: PoseBuffer, { t, stage }: PoseMoment): void {
  const beat = thump(t, HEART[stage]), broken = stage !== 'intact', burst = stage === 'bursting';
  p.glow = (burst ? 1.05 : broken ? 0.95 : 0.9) + 0.5 * beat;
  p.stretch('shell', 1 + 0.018 * beat, 1 - 0.008 * beat, 1 + 0.018 * beat);
  p.turn('shell', 0.012 * Math.sin(t * 0.9), 0, 0.012 * Math.sin(t * 0.7) + (broken ? 0.012 * beat * Math.sin(t * 50) : 0));
  p.stretch('imago', (burst ? 1.28 : 1) + 0.05 * beat);
  p.turnPair('wing', 0, burst ? -0.25 + 0.3 * Math.sin(t * 9) : 0.5 - 0.28 * beat, 0);
  if (burst) p.shift('imago', 0, 0.28 + 0.04 * Math.sin(t * 3), 0);

  const lean = burst ? 0.8 + 0.035 * Math.sin(t * 21) + 0.05 * beat : broken ? 0.03 + 0.03 * beat : 0;
  p.turn('petalF', -lean); p.turn('petalB', lean);
  p.turn('petalR', 0, 0, -lean); p.turn('petalL', 0, 0, lean);
  if (burst) {
    p.shift('cap', 0, 0.42 + 0.05 * Math.sin(t * 2), 0);
    p.turn('cap', 0.06 * Math.sin(t * 1.3), t * 0.35 % TAU, 0.1);
  }
  SHARDS.forEach(({ a, y, r }, i) => {
    const w = a + t * 0.5;
    p.shift(`shard${i}`, Math.cos(w) * r * CELL, (y + 2 * Math.sin(t * 1.7 + i)) * CELL, Math.sin(w) * r * CELL);
    p.turn(`shard${i}`, (t * (0.7 + (i % 3) * 0.3)) % TAU, (t * 0.9) % TAU, i);
  });
}

export const cocoon = defineBoss({
  id: 'spirit_cocoon',
  name: 'Spirit Cocoon',
  bones,
  speed: 0,
  states: { pulse: { phase: 2, period: 0 } },
  stages: ['intact', 'cracked', 'bursting'],
  sockets: [
    { id: 'core', bone: 'imago', at: [0, 0, 0] },
    { id: 'hang', bone: 'cap', at: [0, 1.15, 0] },
    { id: 'spawnL', bone: 'body', at: [-1.5, 1.6, -0.6] },
    { id: 'spawnR', bone: 'body', at: [1.5, 1.6, -0.6] },
  ],
  weakPoints: [{ socket: 'core', radius: 0.95, stages: ['cracked', 'bursting'] }],
  hitBoxes: [
    { id: 'base', bone: 'base' }, { id: 'cap', bone: 'cap' }, { id: 'imago', bone: 'imago' },
    ...PETALS.map(({ id }) => ({ id: `petal${id}`, bone: `weave${id}` })),
  ],
  lights: [{ socket: 'core', color: 0xffc060, intensity: 3, distance: 7 }],
  budget: 22000,
  animate,
});
