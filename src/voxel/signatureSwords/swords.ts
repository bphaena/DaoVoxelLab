/**
 * The four sculpts, each a function of an element swatch. Bones that show none of its tones are
 * built once and shared by all five variants, buffers and all.
 */
import { eulerOf, qMul, qX, qY } from '../../combat/anim/math';
import { hash, type BoneDef, type Sculpt, type SocketDef, type Tone } from '../entities/schema';
import { part, type GearDef, type GearPart } from '../gear/schema';
import * as C from './palette';
import { swatchOf, type ElementSwatch } from './palette';
import { SWORD_FORMS, type Element, type SignatureSwordId } from './schema';

const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });
/** Blades are sculpted three cells thick and squeezed: a raised flat over a crisp, thin edge. */
const FLAT = [0.42, 1, 1] as const;

/** A cord-wrapped grip one cell thick: every third row is the cord. */
const wrapped = (s: Sculpt, y0: number, y1: number, cord: Tone, skin: Tone): Sculpt => s.box(0, 0, y0, y1, 0, 0, (_x, y) => ((y - y0) % 3 === 2 ? cord : skin));

interface Model {
  name: string;
  aim: number;
  budget: number;
  dangles: readonly string[];
  parts: (e: ElementSwatch) => GearPart[];
}

// ============================================================================ Cloud-Swallow Twin Sabers

/** One length of the slim blade: edge, flat and back, `n` cells long. */
const sliver = (s: Sculpt, n: number): Sculpt => s.c(1, 0, n - 1, -2, -2, C.STEEL_EDGE).c(3, 0, n - 1, -1, 0, C.STEEL).c(3, 0, n - 1, 1, 1, C.STEEL_SPINE);
const SLIM = [0.42, 1, 0.78] as const;

const swallowPoint = part('point', 'bow', (s) => {
  s.c(1, 0, 0, -2, -2, C.STEEL_EDGE).c(1, 1, 2, -1, -1, C.STEEL_EDGE).c(3, 0, 0, -1, -1, C.STEEL).c(3, 0, 1, 0, 0, C.STEEL).c(3, 0, 2, 1, 1, C.STEEL_SPINE).c(1, 2, 3, 0, 0, C.STEEL_EDGE).c(1, 3, 4, 1, 1, C.STEEL_EDGE);
}, { at: [0, 0.23, 0.004], rest: [0.17, 0, 0], scale: SLIM });

const swallow = (e: ElementSwatch, hand: 'R' | 'L'): GearPart => ({
  hand,
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -3, 2, e.trim, e.accent);
      // The pommel is the swallow's forked tail.
      s.c(3, -4, -4, 0, 0, e.trim).c(1, -4, -4, -1, 1, e.trim).c(1, -5, -5, -1, -1, e.accent).c(1, -5, -5, 1, 1, e.accent).c(1, -6, -6, -2, -2, e.accent).c(1, -6, -6, 2, 2, e.accent);
      // The guard is the bird itself: a wing swept up in front, one folded down behind, breast to the blade.
      s.c(3, 3, 3, -1, 1, e.trim).c(1, 3, 3, -3, -2, e.accent).c(1, 4, 4, -4, -3, e.accent).c(1, 5, 5, -4, -4, e.trim);
      s.c(1, 3, 3, 2, 2, e.accent).c(1, 2, 2, 2, 3, e.accent).c(1, 1, 1, 3, 3, e.trim).c(3, 4, 4, 0, 0, e.glow);
    }),
    part('blade', 'grip', (s) => {
      sliver(s, 5);
      // A curl of cloud let into the root of the blade.
      s.tint(-1, 1, 2, 4, 0, 0, C.STEEL_GROOVE).tint(-1, 1, 1, 1, 0, 0, e.glow);
    }, { at: [0, 0.29, 0], scale: SLIM }),
    part('belly', 'blade', (s) => {
      sliver(s, 5);
      s.tint(-1, 1, 0, 2, 0, 0, C.STEEL_GROOVE).tint(-1, 1, 3, 3, -1, 0, e.glow);
    }, { at: [0, 0.3, 0.004], rest: [0.12, 0, 0], scale: SLIM }),
    part('bow', 'belly', (s) => void sliver(s, 4), { at: [0, 0.3, 0.004], rest: [0.15, 0, 0], scale: SLIM }),
    swallowPoint,
    // Two streamers, cut like a swallow's tail.
    part('ribbon', 'grip', (s) => {
      s.box(0, 0, -1, 0, 0, 0, e.trim).box(0, 0, -4, -2, 0, 0, e.accent).box(0, 0, -7, -5, -1, 1, e.accent).box(0, 0, -9, -8, -1, -1, e.accent).box(0, 0, -9, -8, 1, 1, e.accent).box(0, 0, -10, -10, -1, -1, e.trim).box(0, 0, -10, -10, 1, 1, e.trim);
    }, { at: [0, -0.28, 0], scale: [0.4, 0.62, 0.7], motion: { sway: [0.2, 0, 0.14], freq: 0.6, phase: hand === 'R' ? 0 : 1.3 } }),
  ],
  sockets: [socket('base', 0.3), socket('tip', 0.3, 0.07, 'point')],
});

// ============================================================================ Thunder-Jade Straight Jian

/** The silk under the ring is the one long thing on the sword: two lengths, the lower lagging the upper. */
const jianTassel = (e: ElementSwatch): BoneDef[] => [
  part('tassel', 'grip', (s) => {
    s.box(0, 0, -3, 0, 0, 0, e.trim).disc('x', 0, 0, 5, C.JADE_MILK, 1.5, -6, 0).set(0, -9, 0, e.trim);
    s.box(0, 0, -15, -10, -1, 1, e.accent).c(3, -12, -10, 0, 0, e.accent);
  }, { at: [0, -0.4, 0], scale: [0.5, 0.6, 0.6], motion: { sway: [0.14, 0, 0.08], freq: 0.5 } }),
  part('silk', 'tassel', (s) => {
    s.box(0, 0, -6, 0, -1, 1, (_x, y, z) => ((y + z) & 3 ? e.accent : C.JADE_MILK)).c(3, -4, 0, 0, 0, e.accent).box(0, 0, -8, -7, -1, -1, e.accent).box(0, 0, -7, -7, 1, 1, e.accent).box(0, 0, -9, -7, 0, 0, e.trim);
  }, { at: [0, -0.585, 0], scale: [0.5, 0.6, 0.6], motion: { sway: [0.22, 0, 0.12], freq: 0.5, phase: -0.9 } }),
];

/** Where the thunder line runs down the flat at height y: a zig-zag across three cells. */
const zigzag = (y: number): number => [-1, 0, 1, 0][((y % 4) + 4) % 4];

const thunder = (e: ElementSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -4, 2, e.trim, C.JADE_PALE);
      s.c(3, -6, -5, 0, 0, e.trim).c(1, -6, -5, -1, 1, e.trim).c(3, -6, -6, 0, 0, e.glow).c(1, -7, -7, 0, 0, e.trim);
      // Thunder-scroll guard: two hooks turned toward the point.
      s.c(3, 3, 3, -1, 1, e.trim).c(1, 3, 3, -3, 3, e.trim).c(1, 4, 5, -4, -4, e.trim).c(1, 4, 5, 4, 4, e.trim).c(1, 5, 5, -3, -3, C.GOLD_LIGHT).c(1, 5, 5, 3, 3, C.GOLD_LIGHT).c(3, 4, 4, 0, 0, C.JADE_MILK);
    }),
    part('blade', 'grip', (s) => {
      s.c(1, 5, 24, -2, 2, C.JADE_EDGE).c(3, 4, 24, -1, 1, C.JADE_PALE).c(1, 25, 25, -1, 1, C.JADE_EDGE).c(1, 26, 26, 0, 0, C.JADE_EDGE).c(3, 25, 25, 0, 0, C.JADE_PALE);
      // Steel at the root, then the jade inlay with the thunder line in it.
      s.tint(-1, 1, 4, 5, -1, 1, e.trim).tint(-1, 1, 7, 21, -1, 1, (_x, y, z) => (z === zigzag(y) ? e.glow : C.JADE_MILK));
    }, { scale: [0.42, 1, 0.5] }),
    ...jianTassel(e),
  ],
  sockets: [socket('base', 0.3), socket('tip', 1.66)],
}];

// ============================================================================ Crimson-Lotus Broad Dao

/** A petal leaning `tilt` off the blade's line, `phi` round it. */
const petal = (id: string, phi: number, tilt: number, size: number, sculpt: (s: Sculpt) => void): BoneDef =>
  part(id, 'grip', sculpt, { at: [0, 0.2, 0], rest: eulerOf(qMul(qY(phi), qX(tilt))), scale: [size, size, size] });

const lotusBlade: BoneDef = part('blade', 'grip', (s) => {
  s.c(3, 0, 6, -1, 0, C.LOTUS_STEEL).c(1, 0, 6, -2, -2, C.LOTUS_EDGE).c(3, 0, 6, 1, 1, C.LOTUS_SPINE).tint(-1, 1, 0, 6, 0, 0, C.LOTUS_GROOVE);
}, { at: [0, 0.26, 0], scale: FLAT });
const lotusPoint: BoneDef = part('point', 'belly', (s) => {
  // (The edge starts a row early, to close the corner the bend opens.)
  s.c(3, 0, 3, -2, 0, C.LOTUS_STEEL).c(1, -1, 1, -4, -4, C.LOTUS_EDGE).c(1, -1, -1, -3, -3, C.LOTUS_EDGE).c(1, 0, 3, -3, -3, C.LOTUS_EDGE).c(1, 4, 4, -2, -1, C.LOTUS_EDGE).c(3, 4, 4, 0, 0, C.LOTUS_STEEL);
  s.c(1, 5, 5, -1, 0, C.LOTUS_EDGE).c(3, 0, 5, 1, 1, C.LOTUS_SPINE).c(1, 6, 7, 1, 1, C.LOTUS_EDGE).c(1, 6, 6, 0, 0, C.LOTUS_EDGE).tint(-1, 1, 0, 1, 0, 0, C.LOTUS_GROOVE);
}, { at: [0, 0.545, 0.004], rest: [0.2, 0, 0], scale: FLAT });

const lotus = (e: ElementSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -4, 2, e.trim, C.WALNUT);
      // Seed-pod pommel; the guard proper is the disc the petals stand on.
      s.c(3, -5, -5, -1, 1, e.trim).c(3, -6, -6, -1, 1, C.SEED_POD).c(1, -6, -6, 0, 0, e.glow).c(1, -7, -7, 0, 0, C.SEED_POD);
      s.disc('y', 3, 3, 5, e.trim).c(3, 4, 4, -1, 1, C.SEED_POD);
    }),
    // Eight petals: four broad ones open wide, four narrow ones stand between them.
    ...[0, 1, 2, 3].map((k) => petal(`outer${k}`, (k * Math.PI) / 2, 1.12, 0.86, (s) => {
      s.c(1, 1, 1, 0, 0, e.accent).c(3, 2, 4, 0, 0, e.accent).c(1, 5, 5, 0, 0, C.PETAL_TIP).tint(-1, 1, 4, 4, 0, 0, C.PETAL_TIP);
    })),
    ...[0, 1, 2, 3].map((k) => petal(`inner${k}`, ((k + 0.5) * Math.PI) / 2, 0.72, 0.72, (s) => {
      s.c(3, 1, 3, 0, 0, e.accent).c(1, 4, 4, 0, 0, e.glow).tint(0, 0, 3, 3, 0, 0, C.PETAL_TIP);
    })),
    lotusBlade,
    part('belly', 'blade', (s) => {
      s.c(3, 0, 8, -1, 0, C.LOTUS_STEEL).c(1, 0, 0, -2, -2, C.LOTUS_EDGE).c(3, 1, 8, -2, -2, C.LOTUS_STEEL).c(1, 1, 3, -3, -3, C.LOTUS_EDGE).c(3, 4, 8, -3, -3, C.LOTUS_STEEL).c(1, 4, 8, -4, -4, C.LOTUS_EDGE).c(3, 0, 8, 1, 1, C.LOTUS_SPINE).tint(-1, 1, 0, 8, 0, 0, C.LOTUS_GROOVE);
      // A lotus let into the broadest part: a lit heart, four petals round it.
      s.tint(-1, 1, 3, 3, -1, -1, e.accent).tint(-1, 1, 5, 5, -1, -1, e.accent).tint(-1, 1, 4, 4, -2, -2, e.accent).tint(-1, 1, 4, 4, 0, 0, e.accent).tint(-1, 1, 4, 4, -1, -1, e.glow);
    }, { at: [0, 0.425, 0.002], rest: [0.14, 0, 0], scale: FLAT }),
    lotusPoint,
    // Two rings through the back of the blade.
    part('rings', 'belly', (s) => { for (const y of [1, 6]) s.box(0, 0, y, y + 1, 3, 3, e.trim).box(0, 0, y, y, 2, 2, e.trim).box(0, 0, y + 2, y + 2, 2, 2, e.trim); }, { scale: [0.8, 1, 0.9] }),
    // A scarf of crimson silk at the pommel.
    part('scarf', 'grip', (s) => {
      s.box(0, 0, -1, 0, 0, 0, e.trim).box(0, 0, -5, -2, -1, 0, e.accent).box(0, 0, -8, -4, 0, 1, e.accent).box(0, 0, -11, -7, -1, 0, e.accent).box(0, 0, -12, -12, -1, -1, e.trim);
    }, { at: [0, -0.44, 0], scale: [0.5, 0.62, 0.9], motion: { sway: [0.2, 0, 0.12], freq: 0.55 } }),
  ],
  sockets: [socket('base', 0.32), socket('tip', 0.47, 0.07, 'point')],
}];

// ============================================================================ Obsidian Mountain Greatsword

/** Three seal characters, cut into both flats: mountain, earth, gate. */
const RUNES: readonly (readonly string[])[] = [
  ['..#..', '#.#.#', '#.#.#', '#####'],
  ['..#..', '.###.', '..#..', '#####'],
  ['#####', '#...#', '#.#.#', '#...#'],
];

const obsidian = (e: ElementSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -6, 2, C.GOLD_DARK, e.accent);
      s.c(3, -8, -7, -1, 1, e.trim).c(3, -8, -8, 0, 0, e.glow).c(1, -9, -9, 0, 0, e.trim).c(3, -3, -3, 0, 0, e.trim).c(1, -3, -3, -1, 1, e.trim);
      // The guard is a range of three peaks with a gold foot.
      s.c(3, 3, 3, -5, 5, e.trim).c(3, 4, 4, -5, 5, C.OBSIDIAN).c(3, 5, 5, -5, -4, C.OBSIDIAN_FACET).c(3, 5, 5, 4, 5, C.OBSIDIAN_FACET).c(1, 6, 6, -5, -5, e.trim).c(1, 6, 6, 5, 5, e.trim).c(5, 3, 4, -1, 1, C.OBSIDIAN).c(5, 3, 3, 0, 0, e.trim).c(5, 4, 4, 0, 0, e.glow);
    }),
    part('blade', 'grip', (s) => {
      // A slab of stone with a knapped edge, cut off in one slant from the edge up to the back.
      const top = (z: number): number => 31 + z;
      const stone = (_x: number, y: number, z: number): Tone => (hash(0, y >> 2, (z + 8) >> 1, 7) < 0.3 ? C.OBSIDIAN_FACET : hash(0, y >> 1, z >> 1, 3) < 0.3 ? C.OBSIDIAN_DARK : C.OBSIDIAN);
      for (let z = -3; z <= 3; z++) {
        s.c(3, 5, top(z) - 1, z, z, z === 3 ? e.trim : stone);
        s.c(1, top(z), top(z) + (z === 3 ? 1 : 0), z, z, C.OBSIDIAN_EDGE);
      }
      for (let y = 7; y <= top(-4); y++) {
        s.c(1, y, y, -4, -4, C.OBSIDIAN_EDGE);
        // (Three flakes struck off the edge.)
        if (y === 11 || y === 18 || y === 20) s.erase(0, 0, y, y, -4, -4);
      }
      // Gold bands at the root and below the point, and the runes between them.
      s.tint(-1, 1, 5, 5, -3, 3, e.trim).tint(-1, 1, 25, 25, -3, 3, e.trim);
      RUNES.forEach((rows, n) => { for (const side of ['+x', '-x'] as const) s.decal(side, 0, 8 + n * 6, rows, { '#': e.glow }); });
    }, { scale: [0.78, 1, 1] }),
  ],
  sockets: [socket('base', 0.45), socket('tip', 2.2, 0.17), socket('offhand', -0.32)],
}];

// ============================================================================ catalog

const MODELS: Readonly<Record<SignatureSwordId, Model>> = {
  cloud_swallow_sabers: { name: 'Cloud-Swallow Twin Sabers', aim: 0.6, budget: 2400, dangles: ['ribbon'], parts: (e) => [swallow(e, 'R'), swallow(e, 'L')] },
  thunder_jade_jian: { name: 'Thunder-Jade Straight Jian', aim: 0.72, budget: 2400, dangles: ['tassel'], parts: thunder },
  crimson_lotus_dao: { name: 'Crimson-Lotus Broad Dao', aim: 0.8, budget: 2400, dangles: ['scarf'], parts: lotus },
  obsidian_greatsword: { name: 'Obsidian Mountain Greatsword', aim: 0.95, budget: 2400, dangles: [], parts: obsidian },
};

const cache = new Map<string, GearDef>();

/** The sword as the gear pack describes one: `signatureSword('thunder_jade_jian', 'frost')`. */
export function signatureSword(id: SignatureSwordId, element: Element = 'default'): GearDef {
  const key = `${id}:${element}`;
  let def = cache.get(key);
  if (!def) {
    const model = MODELS[id];
    if (!model) throw new Error(`unknown signature sword '${id}'`);
    const swatch = swatchOf(id, element);
    if (!swatch) throw new Error(`unknown element '${element}'`);
    const { parts, ...rest } = model;
    cache.set(key, (def = { ...rest, id: key, kind: 'legendary', weaponClass: SWORD_FORMS[id].like, parts: parts(swatch) }));
  }
  return def;
}
