/**
 * Imperial Escort Dispatch Barding: what a horse wears when it carries a Royal Order. Crimson housings over black
 * lamellar, gilt chamfron and plume, lacquered mail chests, the sealed decree on the croup and a dragon banner.
 *
 * Two ways to use it: `IMPERIAL_COURIER` is the whole animal, a black charger under full barding; `COURIER_BARDING`
 * is the harness alone as a wearable, and `rig.ts` fits it to any 'courier_horse' already in the world.
 */
import { getEntity } from '../entities/catalog';
import { BAY, BAY_DARK, BROCADE, BROCADE_DARK, CRIMSON, CRIMSON_DARK, GOLD, GOLD_LIGHT, IRON_DARK, LEATHER_DARK, MANE, SCARLET, TIMBER } from '../entities/palette';
import { CELL, type BoneDef, type Paint, type Sculpt, type WearableDef } from '../entities/schema';
import { TAU, wave, type AddPose, type CarrierDef, type Frame } from './carrier';

const BLACK = 0x23222a;
const LACQUER = 0x17161c;
const COAT = 0x35323b;
const COAT_DARK = 0x242229;
const HAIR = 0x131217;
const SEAL = 0xe0352c;
const c = (n: number): number => n * CELL;

// ============================================================================ harness

/** Lamellar: rows of black scales, a gilt lace every third row. */
const scales: Paint = (_x, y, z) => (y % 3 === 0 ? BROCADE_DARK : (z & 1) === ((y / 3) & 1) ? BLACK : IRON_DARK);

/** Cloth and plates round the trunk, drawn in feet space: the trunk is ten cells wide, y 13-22, z -15 to 14. */
function housing(s: Sculpt): void {
  // Crimson cloth under the saddle and down both flanks.
  s.c(10, 23, 23, -8, 6, CRIMSON).pair(5, 5, 11, 22, -8, 6, CRIMSON);
  // Black lamellar before and behind it.
  s.pair(5, 5, 12, 21, -14, -9, scales).pair(4, 4, 22, 23, -14, -9, scales);
  s.pair(5, 5, 12, 22, 7, 14, scales).c(10, 23, 23, 7, 14, BLACK).c(8, 24, 24, 7, 13, (_x, _y, z) => (z % 3 === 0 ? BROCADE_DARK : BLACK));
  // Peytral across the chest with a gilt boss; the croup plates leave room for the tail.
  s.c(10, 12, 20, -16, -15, (x, y, z) => (z === -16 || Math.abs(x + 0.5) > 4 ? (y % 3 === 0 ? BROCADE_DARK : BLACK) : null));
  s.c(4, 14, 17, -17, -17, GOLD).c(2, 15, 16, -18, -18, SEAL);
  s.pair(2, 4, 13, 21, 15, 15, scales);
  // Gold hems, and a fringe of crimson and black below them.
  for (const [z0, z1, y] of [[-14, -9, 11], [-8, 6, 10], [7, 14, 11]]) {
    s.pair(5, 5, y, y, z0, z1, GOLD).pair(5, 5, y - 1, y - 1, z0, z1, (_x, _y, z) => (z & 1 ? CRIMSON_DARK : null));
  }
  for (const z of [-8, 6]) s.pair(5, 5, 11, 22, z, z, GOLD);
  s.c(10, 11, 11, -16, -16, GOLD);
  // Brocade medallions on the cloth.
  for (const side of ['-x', '+x'] as const) s.decal(side, -4, 13, ['.b.', 'bgb', '.b.'], { b: BROCADE, g: GOLD_LIGHT });
}

function saddle(s: Sculpt): void {
  s.c(8, 24, 24, -5, 4, LEATHER_DARK).c(6, 25, 25, -3, 2, CRIMSON_DARK);
  // Pommel and cantle capped in gold.
  s.c(6, 25, 27, -5, -4, LACQUER).c(4, 28, 28, -5, -4, GOLD).c(8, 25, 26, 3, 4, LACQUER).c(8, 27, 27, 3, 4, GOLD);
  // Girth and stirrups.
  s.pair(6, 6, 13, 22, -3, -2, LEATHER_DARK).pair(6, 7, 11, 12, -4, -1, GOLD);
}

/** A lacquered mail chest with gilt corners, a crimson flap and a wax seal the size of a hand. */
const chest = (side: 1 | -1): BoneDef => ({
  id: side < 0 ? 'chestL' : 'chestR', parent: 'body', at: [c(side * 6), c(22), c(5)], rest: [0, side > 0 ? 0 : Math.PI, 0], motion: { sway: [0.015, 0, 0.02], freq: 0.7, phase: side },
  sculpt: (s) => {
    s.box(0, 4, -9, 0, -5, 4, (_x, y, z) => ((y === -9 || y === 0) && (z === -5 || z === 4) ? GOLD : LACQUER));
    s.box(0, 4, 0, 0, -4, 3, CRIMSON).box(5, 5, -4, 0, -4, 3, (_x, y, z) => (y === -4 || z === -4 || z === 3 ? GOLD : CRIMSON));
    s.box(4, 4, -9, -1, -5, -5, GOLD).box(4, 4, -9, -1, 4, 4, GOLD).box(4, 4, -9, -9, -5, 4, GOLD);
    s.box(6, 6, -4, -2, -2, 1, SEAL).box(6, 6, -3, -3, -1, 0, CRIMSON_DARK).box(5, 5, -7, -5, -1, 0, SCARLET);
  },
});

const decree: BoneDef = {
  // The Royal Order: a lacquer cylinder across the croup, gold caps, ribbon and imperial seal.
  id: 'decree', parent: 'body', at: [0, c(28), c(10.5)],
  sculpt: (s) => {
    s.disc('x', -8, 7, 6, SCARLET).disc('x', -10, -9, 7, GOLD).disc('x', 8, 9, 7, GOLD).disc('x', -11, -11, 4, BROCADE_DARK).disc('x', 10, 10, 4, BROCADE_DARK);
    for (const x of [5, -6]) s.disc('x', x, x, 6.9, GOLD);
    // Seal on top and on the rear face, its ribbons hanging down behind.
    s.c(4, 3, 3, -2, 1, SEAL).c(2, 4, 4, -1, 0, GOLD_LIGHT);
    s.c(4, -2, 1, 3, 3, SEAL).c(2, -1, 0, 4, 4, GOLD_LIGHT).pair(1, 1, -6, -3, 3, 3, GOLD);
    // Cradle.
    s.pair(3, 4, -4, -3, -3, 2, LACQUER);
  },
};

/** Eighteen cells of dragon, read from the pole outwards: horned head, coils, tail. */
const DRAGON = [
  '..g.g.............',
  '.gggg.......gg....',
  'gggrgg.....gggg...',
  'gg.ggg....gg..gg..',
  '....ggg...gg...gg.',
  '....ggg..gg....gg.',
  '.....gg..gg...g.g.',
  '..g..ggggg...gg...',
  '...gg.ggg.........',
  '..g.g..g.g........',
  '..................',
];
const SEG = 6;
const banner = (n: number): BoneDef => ({
  id: `banner${n}`, parent: n ? `banner${n - 1}` : 'lance', at: n ? [0, 0, c(SEG)] : [0, c(40), c(0.5)], odd: 'x', scale: [0.9 - n * 0.04, 1, 1],
  motion: { sway: [0, 0.1 + n * 0.07, 0], freq: 0.6, phase: -n * 1.1 },
  sculpt: (s) => {
    for (let z = 0; z < SEG; z++) {
      // The fly ends in a swallow tail.
      const notch = n === 2 ? Math.max(0, z - 2) : 0;
      for (let y = -12; y <= 0; y++) if (Math.abs(y + 6) >= notch) s.set(0, y, z, y === 0 || y === -12 || (n === 2 && Math.abs(y + 6) === notch) ? GOLD : CRIMSON);
    }
    const rows = DRAGON.map((r) => r.slice(n * SEG, (n + 1) * SEG)).map((r, i) => [...r].map((ch, z) => (s.has(0, -1 - i, z) ? ch : '.')).join(''));
    const key = { g: GOLD_LIGHT, r: SEAL };
    s.decal('-x', SEG / 2, -11, rows, key).decal('+x', SEG / 2, -11, rows.map((r) => [...r].reverse().join('')), key);
  },
});

const ON_BODY: readonly BoneDef[] = [
  { id: 'housing', parent: 'body', at: [0, 0, 0], sculpt: housing, fade: 0.9 },
  { id: 'saddle', parent: 'body', at: [0, 0, 0], sculpt: saddle },
  chest(-1), chest(1), decree,
  {
    // Ash lance in a bucket behind the right stirrup.
    id: 'lance', parent: 'body', at: [c(7.5), c(15), c(-0.5)], rest: [-0.1, 0, -0.05], odd: 'xz',
    sculpt: (s) => {
      s.box(0, 0, 0, 43, 0, 0, TIMBER).box(-1, 1, -1, 4, -1, 1, LEATHER_DARK).box(-1, 1, 4, 4, -1, 1, GOLD);
      s.box(-1, 1, 43, 43, -1, 1, GOLD).box(0, 0, 44, 51, 0, 0, GOLD_LIGHT).box(0, 0, 45, 48, -1, 1, GOLD_LIGHT).box(0, 0, 46, 47, -2, 2, GOLD).box(-1, 1, 41, 42, -1, 1, SCARLET);
    },
  },
  banner(0), banner(1), banner(2),
];

const ON_NECK: readonly BoneDef[] = [{
  // Crinet: hooped plates down both sides of the neck, clear of the mane.
  id: 'crinet', parent: 'neck', at: [0, 0, 0], scale: [1.03, 1, 1],
  sculpt: (s) => { s.pair(3, 3, -2, 3, -11, -1, (_x, y, z) => (z % 3 === 0 ? GOLD : y === -2 ? BROCADE_DARK : z % 3 === -1 ? BLACK : IRON_DARK)).c(6, -5, -4, -5, -3, (x) => (Math.abs(x + 0.5) > 2 ? null : GOLD)); },
}];

const ON_HEAD: readonly BoneDef[] = [
  {
    id: 'chamfron', parent: 'head', at: [0, 0, 0], scale: [1.03, 1.02, 1.01],
    sculpt: (s) => {
      // A gilt ridge down a black face plate, cheek plates above and below the eye.
      s.c(4, 2, 2, -11, -6, BLACK).c(2, 3, 3, -11, -6, GOLD).c(6, 4, 4, -5, -2, BLACK).c(2, 5, 5, -5, -3, GOLD).pair(2, 2, 4, 4, -5, -2, GOLD);
      s.pair(3, 3, 2, 3, -5, 0, BLACK).pair(3, 3, -2, -1, -5, 0, BLACK).pair(3, 3, -2, -2, -5, 0, GOLD);
      s.pair(3, 3, -4, -3, -2, -2, SCARLET);
    },
  },
  {
    id: 'plume', parent: 'head', at: [0, c(6), c(-3)], rest: [0.25, 0, 0], motion: { sway: [0.1, 0, 0.05], freq: 0.8, stream: -0.25 },
    sculpt: (s) => { s.c(2, 0, 1, -1, 0, GOLD).c(2, 2, 6, -1, 1, SCARLET).c(2, 5, 8, 1, 2, SCARLET).c(2, 7, 8, 3, 3, CRIMSON); },
  },
];

/** The barding as a wearable. Its sockets here are the horse's own hinges: see `fitBarding` in rig.ts. */
export const COURIER_BARDING: WearableDef = {
  id: 'imperial_courier_barding_harness',
  name: 'Imperial Escort Dispatch Barding',
  slot: 'saddle',
  pieces: [
    { socket: 'torso', bones: ON_BODY.map((b) => (b.parent === 'body' ? { ...b, parent: undefined } : b)) },
    { socket: 'back', bones: ON_NECK.map((b) => ({ ...b, parent: undefined })) },
    { socket: 'head', bones: ON_HEAD.map((b) => ({ ...b, parent: undefined })) },
  ],
  budget: 3300,
};

// ============================================================================ the charger

const DYE: ReadonlyMap<number, number> = new Map([[BAY, COAT], [BAY_DARK, COAT_DARK], [MANE, HAIR]]);
const horse = getEntity('courier_horse');
/** The courier horse's own bones with a black coat. */
const charger: readonly BoneDef[] = horse.bones.map((b) => ({
  ...b,
  sculpt: b.sculpt && ((s: Sculpt): void => { b.sculpt!(s); s.dye((_x, _y, _z, color) => DYE.get(color) ?? null); }),
}));

/** Phases of the four hooves in a gallop: hinds close together, then fores. */
const STRIDE = { BL: 0, BR: 0.12, FL: 0.48, FR: 0.6 } as const;

function animate({ t, clip, k }: Frame, add: AddPose): void {
  if (clip === 'stand') {
    // Shifts a hind hoof, tosses its head now and then.
    const toss = Math.max(0, wave(t, 0.17)) ** 8;
    add('neck', 0.22 * toss + 0.05);
    add('head', -0.1 * toss);
    add('hipBL', -0.12);
    add('kneeBL', -0.16);
    return;
  }
  if (clip !== 'gallop') return;
  const a = k * TAU;
  // Gathers under itself, then reaches out flat.
  add('body', 0.06 * Math.sin(a + 0.6), 0, 0, 0, 2.2 + 2.2 * Math.sin(a - 0.9));
  add('neck', -0.28 - 0.14 * Math.sin(a + 0.4));
  add('head', 0.16 + 0.1 * Math.sin(a + 0.4));
  add('tail', 0.75 + 0.12 * Math.sin(a));
  add('plume', -0.35 + 0.12 * Math.sin(a));
  for (const [id, phase] of Object.entries(STRIDE)) {
    const p = a - phase * TAU, fore = id[0] === 'F';
    add(`hip${id}`, (fore ? 0.12 : -0.08) + 0.78 * Math.sin(p));
    // Fold on the way forward, straight on the way back.
    add(`knee${id}`, -(fore ? 1.35 : 1.1) * Math.max(0, Math.cos(p)) ** 0.8);
  }
  add('lance', -0.12 + 0.03 * Math.sin(a));
  for (const n of [0, 1, 2]) add(`banner${n}`, 0, 0.12 * Math.sin(a - n * 1.2));
  add('chestL', 0, 0, -0.04 * Math.abs(Math.sin(a)));
  add('chestR', 0, 0, 0.04 * Math.abs(Math.sin(a)));
}

export const IMPERIAL_COURIER: CarrierDef = {
  ...horse,
  id: 'imperial_courier_barding',
  name: 'Imperial Escort Dispatch Barding',
  bones: [...charger, ...ON_BODY, ...ON_NECK, ...ON_HEAD],
  sockets: [...horse.sockets, { id: 'rider', bone: 'body', at: [0, c(26), c(-0.5)] }, { id: 'decree', bone: 'decree', at: [0, 0, 0] }],
  gear: [],
  clips: {
    stand: { seconds: 6, loop: true },
    march: { seconds: 1, loop: true, base: 'walk', speed: horse.gait.speed },
    gallop: { seconds: 0.52, loop: true, speed: 11 },
  },
  animate,
  hides: () => [],
  hitboxes: [
    { id: 'trunk', bone: 'body', at: [0, c(17.5), c(-0.5)], half: [c(6.5), c(7.5), c(16)] },
    { id: 'neck', bone: 'neck', at: [0, 0, c(-5.5)], half: [c(3.8), c(5.5), c(7)] },
    { id: 'head', bone: 'head', at: [0, c(0.5), c(-5.5)], half: [c(3.8), c(5.5), c(7.2)] },
    { id: 'chestL', bone: 'chestL', at: [c(3), c(-4.5), 0], half: [c(3.8), c(5.6), c(5.8)] },
    { id: 'chestR', bone: 'chestR', at: [c(3), c(-4.5), 0], half: [c(3.8), c(5.6), c(5.8)] },
    { id: 'decree', bone: 'decree', at: [0, 0, c(0.5)], half: [c(11.4), c(4.2), c(4.5)], load: true },
  ],
  load: 'decree',
  budget: 5500,
  glowBudget: 0,
};
