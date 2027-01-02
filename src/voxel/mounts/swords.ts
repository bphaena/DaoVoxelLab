/**
 * Three spirit blades big enough to stand on. They lie flat: point to -Z, the flat of the blade up at
 * the height of the 'flight' pivot, so nothing rises above y = 0 between the two foot sockets.
 * The x lattice is odd: x = 0 is the centre line.
 */
import type { BoneDef, LightDef, Sculpt, Tone } from '../entities/schema';
import * as E from '../entities/palette';
import * as P from './palette';
import { FLYING, wave, type AddPose, type FlightFrame, type MountDef } from './schema';
import { flip, stroke, type Point } from './shapes';

/** Height of the blade's upper face in the hover. */
const DECK = 0.64;
const SIDES = [['L', -1], ['R', 1]] as const;
/** Mean sole positions of a side-on stance: left foot leading. */
const SEAT = -0.37;

/** A two-cell blade: `half(z)` gives its half width, `tone(x, z, rim)` its upper colour. */
function blade(s: Sculpt, z0: number, z1: number, half: (z: number) => number, tone: (x: number, z: number, half: number) => Tone, under: number): void {
  for (let z = z0; z <= z1; z++) {
    const h = half(z);
    for (let x = -h; x <= h; x++) {
      s.set(x, -1, z, tone(x, z, h));
      // The underside is a cell narrower, so the edge reads as ground steel; a keel stiffens it.
      if (Math.abs(x) < h) s.set(x, -2, z, under);
      if (Math.abs(x) <= 1 && h >= 3) s.set(x, -3, z, under);
    }
  }
}

/** Silk streamers off the pommel, in two hinged lengths. */
const streamer = (id: string, at: readonly [number, number, number], yaw: number, tones: readonly [Tone, Tone, Tone], phase: number): BoneDef[] => [
  { id, parent: 'flight', at, rest: [0, yaw, 0], odd: 'xy', motion: { sway: [0.1, 0.12, 0], freq: 0.6, phase }, sculpt: (s) => { s.box(-1, 1, -1, 1, 0, 1, tones[0]).box(-1, 1, 0, 0, 2, 9, (x) => (x === 0 ? tones[2] : tones[1])); } },
  { id: `${id}End`, parent: id, at: [0, 0, 0.6], odd: 'xy', scale: [0.96, 0.9, 1], motion: { sway: [0.16, 0.18, 0], freq: 0.6, phase: phase - 1 }, sculpt: (s) => { s.box(-1, 1, 0, 0, 0, 6, (x) => (x === 0 ? tones[2] : tones[1])).box(0, 0, 0, 0, 7, 10, tones[2]).box(-1, -1, 0, 0, 7, 8, tones[1]); } },
];

function animate({ t, clip, bank }: FlightFrame, add: AddPose): void {
  const dash = clip === 'sprint', rear = clip === 'rear';
  add('flight', (dash ? -0.12 : rear ? 0.34 : 0.015 * wave(t, 0.4, 1)), 0.16 * bank, 0.42 * bank + 0.02 * wave(t, 0.3), 0, (dash ? 0.012 : 0.04) * wave(t, dash ? 2.4 : 0.45));
}
/** Tassels stream straight back at speed and lag behind in a turn. */
const streamers = (ids: readonly string[]) => ({ t, clip, bank }: FlightFrame, add: AddPose): void => {
  const fast = clip === 'sprint' ? 1 : clip === 'cruise' ? 0.5 : 0;
  ids.forEach((id, i) => {
    add(id, 0.14 * (1 - fast) + 0.05 * fast * wave(t, 2.1, i), -0.3 * bank);
    add(`${id}End`, 0.2 * (1 - fast) + 0.08 * fast * wave(t, 2.1, i - 1), -0.3 * bank);
  });
};

interface SwordParts {
  id: string;
  name: string;
  bones: readonly BoneDef[];
  tails: readonly string[];
  /** Point and pommel, cells. */
  ends: readonly [number, number];
  light: Pick<LightDef, 'color' | 'intensity'>;
  move?: MountDef['animate'];
  glowBudget: number;
}

const sword = (p: SwordParts): MountDef => {
  const tassels = streamers(p.tails);
  return {
    ...FLYING,
    id: p.id,
    name: p.name,
    kind: 'sword',
    rider: { stance: 'surf' },
    bones: p.bones,
    sockets: [
      { id: 'mountSeat', bone: 'flight', at: [0, 0, SEAT] },
      { id: 'footL', bone: 'flight', at: [-0.03, 0, SEAT - 0.32] },
      { id: 'footR', bone: 'flight', at: [0.03, 0, SEAT + 0.32] },
      { id: 'trailNose', bone: 'flight', at: [0, -0.06, p.ends[0] / 16] },
      { id: 'trailTail', bone: 'flight', at: [0, -0.06, p.ends[1] / 16] },
      { id: 'core', bone: 'flight', at: [0, 0.02, -0.3] },
    ],
    lights: [{ socket: 'core', ...p.light, distance: 4 }],
    poses: { hover: { clip: 'hover' }, cruise: { clip: 'cruise' }, 'bank left': { clip: 'cruise', bank: 1 }, 'bank right': { clip: 'cruise', bank: -1 }, dash: { clip: 'sprint' }, climb: { clip: 'rear' } },
    animate: (f, add) => { animate(f, add); tassels(f, add); p.move?.(f, add); },
    budget: 2500,
    glowBudget: p.glowBudget,
  };
};

// ============================================================================ Jade Leaf

const LEAF_HALF: readonly number[] = [0, 0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3, 3, 3, 2, 2];
const LEAF_Z = -22;

const leafBlade = (s: Sculpt): void => {
  blade(s, LEAF_Z, LEAF_Z + LEAF_HALF.length - 1, (z) => LEAF_HALF[z - LEAF_Z], (x, z, h) => {
    if (h === 0) return P.LEAF_EDGE;
    if (x === 0) return P.LEAF_VEIN;
    if (Math.abs(x) === h) return P.LEAF_EDGE;
    // Side veins sweep forward from the midrib; the two halves of the leaf take the light differently.
    const vein = (z + Math.abs(x) + 60) % 5 === 0;
    return vein ? P.LEAF_VEIN_SOFT : x < 0 ? P.LEAF : (z + Math.abs(x) + 60) % 5 === 1 ? P.LEAF_DARK : P.LEAF;
  }, P.LEAF_DARK);
  // Serrated margin.
  for (const z of [-16, -11, -6, -1]) { const h = LEAF_HALF[z - LEAF_Z]; for (const k of [-1, 1]) s.set(k * (h + 1), -1, z, P.LEAF_EDGE).set(k * (h + 1), -1, z + 1, P.LEAF_EDGE); }
  // Gold calyx collar, bound grip, jade ring pommel.
  s.box(-3, 3, -3, 0, 5, 6, E.GOLD).box(-2, 2, -4, 1, 5, 6, E.GOLD).box(0, 0, 1, 1, 5, 6, P.LEAF_VEIN);
  s.box(-1, 1, -3, -1, 7, 13, (_x, _y, z) => (z % 3 === 0 ? E.GOLD : E.JADE_DARK));
  s.box(-2, 2, -3, -1, 14, 14, E.GOLD);
  for (let x = -2; x <= 2; x++) for (let z = 15; z <= 18; z++) if (Math.abs(x) === 2 || z === 15 || z === 18) if (!(Math.abs(x) === 2 && (z === 15 || z === 18))) s.box(x, x, -2, -1, z, z, E.JADE_LIGHT);
};

/** A pair of young leaves curling off the guard. */
const sprig = (id: string, k: number): BoneDef => ({
  id, parent: 'flight', at: [k * 0.2, -0.06, 0.36], rest: [0.12, -k * 0.65, k * 0.2], odd: 'x', motion: { sway: [0.05, 0, k * 0.09], freq: 0.5, phase: k },
  sculpt: (s) => {
    [0, 1, 1, 2, 2, 2, 1, 1, 0, 0].forEach((h, i) => { for (let x = -h; x <= h; x++) s.box(x, x, 0, 0, -i, -i, x === 0 ? P.LEAF_VEIN_SOFT : Math.abs(x) === h ? P.LEAF_EDGE : P.LEAF); });
  },
});

const jadeLeaf = sword({
  id: 'flying_sword_jade_leaf', name: 'Jade Leaf Flying Sword', ends: [-22, 19], tails: ['silkL', 'silkR'], light: { color: 0x6dffbe, intensity: 1.3 }, glowBudget: 1.3,
  bones: [
    { id: 'flight', at: [0, DECK, 0], odd: 'x', sculpt: leafBlade },
    sprig('sprigL', -1), sprig('sprigR', 1),
    ...streamer('silkL', [-0.06, -0.1, 1.16], -0.16, [E.GOLD, E.JADE, E.JADE_LIGHT], 0),
    ...streamer('silkR', [0.06, -0.1, 1.16], 0.16, [E.GOLD, E.JADE_DARK, E.JADE], 1.4),
  ],
  move: ({ clip, bank }, add) => { const fold = clip === 'sprint' ? 0.35 : 0; add('sprigL', 0, fold, -0.15 * bank); add('sprigR', 0, -fold, -0.15 * bank); },
});

// ============================================================================ Thunder-Forged

/** The crack runs as a zigzag the length of the blade: x at each z. */
const bolt = (z: number): number => [0, 1, 2, 1, 0, -1, -2, -1][((z % 8) + 8) % 8];

const stormBlade = (s: Sculpt): void => {
  // A chisel point, then straight edges stepped by three forged plates.
  const half = (z: number): number => (z < -21 ? 0 : z < -19 ? 1 : z < -17 ? 2 : z < -15 ? 3 : 4);
  blade(s, -22, 4, half, (x, z, h) => {
    if (h <= 1) return P.STORM_EDGE;
    if (x === bolt(z) && Math.abs(x) < h) return z < -14 ? P.BOLT_PALE : P.BOLT;
    if (Math.abs(x) === h) return P.STORM_EDGE;
    // Short forks leap from each corner of the bolt.
    if (((z % 8) + 8) % 8 === 2 && x > 2) return P.BOLT_DEEP;
    if (((z % 8) + 8) % 8 === 6 && x < -2) return P.BOLT_DEEP;
    return (z + 40) % 9 === 0 ? P.STORM_DARK : P.STORM;
  }, P.STORM_DARK);
  // Barbs where the plates overlap.
  for (const z of [-13, -4]) for (const k of [-1, 1]) s.box(k * 5, k * 5, -1, -1, z - 2, z, P.STORM_EDGE).set(k * 6, -1, z, P.STORM_EDGE);
  // Cross-guard with horns raked forward.
  s.box(-6, 6, -3, 0, 5, 7, P.BRONZE).box(-6, 6, 0, 0, 6, 6, P.BRONZE_LIGHT).box(-2, 2, 1, 1, 5, 7, P.BRONZE_LIGHT).box(-1, 1, 1, 1, 6, 6, P.BOLT);
  for (const k of [-1, 1]) stroke(s, k > 0 ? HORN : flip(HORN), 2, 1, (q) => (q > 0.7 ? P.BRONZE_LIGHT : P.BRONZE));
  // Corded grip and a vajra pommel: four prongs closed about a spark.
  s.box(-1, 1, -3, -1, 8, 13, (_x, _y, z) => (z % 2 ? E.INDIGO : E.INDIGO_DARK));
  s.box(-2, 2, -4, 0, 14, 14, P.BRONZE_LIGHT).box(0, 0, -2, -2, 15, 17, P.BOLT_PALE);
  for (const [x, y] of [[-2, -2], [2, -2], [0, -4], [0, 0]]) s.box(x, x, y, y, 15, 17, P.BRONZE).box(Math.sign(x), Math.sign(x), y === -2 ? -2 : y / 2 - 1, y === -2 ? -2 : y / 2 - 1, 18, 18, P.BRONZE_LIGHT);
  s.box(0, 0, -2, -2, 18, 18, P.BRONZE_LIGHT);
};
const HORN: readonly Point[] = [[6, -1, 6], [8, -1, 4], [8.5, -1, 0], [7.5, -1, -2]];

/** Thunder drums hung under the guard's ends, turning like the thunder god's. */
const drum = (id: string, k: number): BoneDef => ({
  id, parent: 'flight', at: [k * 0.42, -0.03, 0.62], rest: [0, 0, k * 0.18], odd: 'xz', motion: { spin: [0, k * 1.4, 0] },
  sculpt: (s) => { s.disc('y', -2, 0, 7, P.BRONZE_DARK).disc('y', 1, 1, 7, P.BRONZE, 4).disc('y', 1, 1, 4, E.CREAM).box(0, 0, 1, 1, -1, 1, P.BOLT).box(-1, -1, 1, 1, -1, -1, P.BOLT).box(1, 1, 1, 1, 1, 1, P.BOLT).disc('y', -3, -3, 5, P.BRONZE); },
});

const thunderForged = sword({
  id: 'flying_sword_thunder_forged', name: 'Thunder-Forged Flying Sword', ends: [-22, 19], tails: ['silk'], light: { color: 0x86b8ff, intensity: 1.5 }, glowBudget: 1.3,
  bones: [
    { id: 'flight', at: [0, DECK, 0], odd: 'x', sculpt: stormBlade },
    drum('drumL', -1), drum('drumR', 1),
    ...streamer('silk', [0, -0.1, 1.2], 0, [P.BRONZE_LIGHT, E.INDIGO, E.INDIGO_LIGHT], 0.5),
  ],
  // The storm never sits quite still.
  move: ({ t, clip }, add) => add('flight', 0, 0, clip === 'sprint' ? 0.012 * wave(t, 7) : 0),
});

// ============================================================================ Crimson Lotus

const lotusBlade = (s: Sculpt): void => {
  // Flame-waved edges on a broad leaf point.
  const half = (z: number): number => (z < -20 ? 0 : z < -18 ? 1 : z < -16 ? 2 : z < -14 ? 3 : Math.round(3.7 + 0.8 * Math.sin((z + 14) * 0.9)));
  blade(s, -22, 4, half, (x, z, h) => {
    const a = Math.abs(x);
    if (a === h) return P.LOTUS_EDGE;
    // Ember lotus buds strung on a gold fuller.
    const bud = (((z + 1) % 7) + 7) % 7;
    if (x === 0) return bud <= 2 ? (bud === 1 ? P.EMBER_PALE : P.EMBER) : E.GOLD;
    if (a === 1 && bud === 1) return P.EMBER;
    return a === h - 1 ? P.LOTUS_BLADE : bud === 4 || bud === 5 ? P.LOTUS_BLADE_DARK : P.LOTUS_BLADE;
  }, P.LOTUS_BLADE_DARK);
  // Seed-pod collar, lacquered grip, bud pommel.
  s.round(-2, 2, -4, 1, 5, 7, 1, E.GOLD).round(-1, 1, -3, -1, 8, 13, 0, (_x, _y, z) => (z % 3 === 2 ? E.GOLD : E.CRIMSON_DARK));
  s.round(-2, 2, -4, 0, 14, 16, 1, P.LOTUS_PETAL).box(-1, 1, -3, -1, 17, 17, P.LOTUS_PETAL_PALE).box(0, 0, -2, -2, 18, 18, P.EMBER_PALE).box(-2, 2, -4, 0, 13, 13, E.GOLD);
};

/** A ring of petals around the hilt, opening towards the point. Each hangs from a pivot that only turns it about the blade. */
const petalRing = (ring: string, count: number, z: number, turn: number, long: number, tones: readonly [Tone, Tone, Tone]): BoneDef[] =>
  Array.from({ length: count }, (_, i) => i).flatMap((i): BoneDef[] => [
    { id: `${ring}Hub${i}`, parent: 'flight', at: [0, -0.11, z], rest: [0, 0, turn + (i * 2 * Math.PI) / count] },
    {
      id: `${ring}${i}`, parent: `${ring}Hub${i}`, at: [0, 0.11, 0], odd: 'x', rest: [0.66, 0, 0], scale: [0.96, 1, 1],
      // Broad in the middle, pinched to a pale point.
      sculpt: (s) => { for (let n = 0; n < long; n++) { const h = n === long - 1 ? 0 : n === 0 || n === long - 2 ? 1 : 2; s.box(-h, h, 0, 0, -n, -n, n >= long - 2 ? tones[2] : n >= long - 4 ? tones[1] : tones[0]); } },
    },
  ]);

const crimsonLotus = sword({
  id: 'flying_sword_crimson_lotus', name: 'Crimson Lotus Flying Sword', ends: [-22, 19], tails: ['silkL', 'silkR'], light: { color: 0xff8a4c, intensity: 1.4 }, glowBudget: 1.3,
  bones: [
    { id: 'flight', at: [0, DECK, 0], odd: 'x', sculpt: lotusBlade },
    ...petalRing('inner', 6, 0.47, 0, 7, [P.LOTUS_PETAL, P.LOTUS_PETAL, P.LOTUS_PETAL_PALE]),
    ...petalRing('outer', 6, 0.53, Math.PI / 6, 8, [P.LOTUS_PETAL_DEEP, P.LOTUS_PETAL, P.LOTUS_PETAL_PALE]),
    ...streamer('silkL', [-0.05, -0.12, 1.1], -0.14, [E.GOLD, E.CRIMSON, E.SCARLET], 0.3),
    ...streamer('silkR', [0.05, -0.12, 1.1], 0.14, [E.GOLD, E.CRIMSON_DARK, E.CRIMSON], 1.9),
  ],
  // The flower breathes at rest and lies open under way.
  move: ({ t, clip }, add) => {
    const open = clip === 'sprint' ? 0.24 : clip === 'cruise' ? 0.1 : 0.06 * wave(t, 0.35);
    for (let i = 0; i < 6; i++) { add(`inner${i}`, open + 0.02 * wave(t, 0.7, i)); add(`outer${i}`, 0.3 + open); }
  },
});

export const FLYING_SWORDS: readonly MountDef[] = [jadeLeaf, thunderForged, crimsonLotus];
