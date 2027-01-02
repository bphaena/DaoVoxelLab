/**
 * What the townsfolk hold, and the small furniture their work needs, in 1/16 cells. Pure data.
 *
 * HELD things stand up in their own space like the gear pack's: +Y is "up" for a cup, a pot or a
 * tray and the business end for a tool; -Z is the edge, spout or front. `grip` is where the middle of
 * the fist goes. Named `points` are what a clip aims: a rim at the lips, a brush tip on the page.
 *
 * SETS stand on the floor at their own origin. `tops` are the surfaces a clip sets things down on.
 */
import { getWearable } from '../entities/catalog';
import * as P from '../entities/palette';
import { glow, type BoneDef, type EntityDef } from '../entities/schema';
import type { Vec3 } from '../../combat/anim/math';

const PORCELAIN = 0xf4f1e8, PORCELAIN_SHADE = 0xd5d6d0, COBALT = 0x2d5aa6, TEA = 0xa9702a, RICE = 0xfffbf0, BAMBOO = 0xc9a75a, BAMBOO_DARK = 0x9a7a3a;
const LACQUER = 0x8e1f22, LACQUER_DARK = 0x5f1218, PAPER = 0xf3e6c4, PAPER_SHADE = 0xdcc893, STRAW = P.STRAW, STRAW_DARK = P.STRAW_DARK;
export const FLAME = glow(0xffa338, 1.5), FLAME_CORE = glow(0xffe08a, 1.5), EMBER = glow(0xff6a24, 1.3);

export interface Accessory {
  id: string;
  name: string;
  bones: readonly BoneDef[];
  grip: Vec3;
  points: Readonly<Record<string, Vec3>>;
  /** The same all round: no wrist minds which way it is turned. */
  round?: boolean;
  budget: number;
}

const held = (id: string, name: string, budget: number, grip: Vec3, points: Accessory['points'], bones: readonly BoneDef[]): Accessory => ({ id, name, budget, grip, points, bones, round: ['chopsticks', 'candle_taper', 'broom', 'ink_brush'].includes(id) });
const one = (id: string, k: number, sculpt: BoneDef['sculpt'], x: Partial<BoneDef> = {}): BoneDef => ({ id, at: [0, 0, 0], odd: 'xz', scale: [k, k, k], sculpt, ...x });
const C = 1 / 16;

const halberdBones = (): BoneDef[] => getWearable('halberd').pieces[0].bones.map((b) => (b.parent === undefined ? { ...b, rest: undefined } : b));

export const ACCESSORIES: readonly Accessory[] = [
  held('tea_cup', 'Tea Cup', 200, [0, 0.085, 0.105], { rim: [0, 0.13, 0], base: [0, 0, 0], lip: [0, 0.13, 0.045] }, [
    one('cup', 0.5, (s) => {
      s.disc('y', 0, 0, 3, PORCELAIN_SHADE).disc('y', 1, 3, 5, PORCELAIN).tint(-2, 2, 2, 2, -2, 2, COBALT).box(-1, 1, 3, 3, -1, 1, TEA);
    }),
  ]),
  held('rice_bowl', 'Rice Bowl', 300, [0, -0.04, 0.045], { rim: [0, 0.16, 0], base: [0, 0, 0], lip: [0, 0.14, 0.085] }, [
    one('bowl', 0.52, (s) => {
      s.disc('y', 0, 0, 3, PORCELAIN_SHADE).disc('y', 1, 1, 5, COBALT).disc('y', 2, 3, 7, PORCELAIN).tint(-3, 3, 3, 3, -3, 3, COBALT).disc('y', 3, 3, 5, RICE).disc('y', 4, 4, 3, RICE).set(1, 4, 0, P.JADE);
    }),
  ]),
  held('chopsticks', 'Chopsticks', 120, [0, 0.11, 0], { tip: [0, 0.37, 0] }, [
    { id: 'stickA', at: [-0.014, 0, 0], rest: [0, 0, 0.03], odd: 'xz', scale: [0.3, 0.84, 0.3], sculpt: (s) => { s.box(0, 0, 0, 6, 0, 0, LACQUER).box(0, 0, 0, 1, 0, 0, P.GOLD); } },
    { id: 'stickB', at: [0.02, 0, 0], rest: [0, 0, 0.03], odd: 'xz', scale: [0.3, 0.84, 0.3], sculpt: (s) => { s.box(0, 0, 0, 6, 0, 0, LACQUER).box(0, 0, 0, 1, 0, 0, P.GOLD); } },
    { id: 'morsel', at: [0, 0.35, 0], odd: 'xyz', scale: [0.7, 0.7, 0.7], sculpt: (s) => { s.box(0, 0, 0, 0, 0, 0, 0xc06a30).set(1, 0, 0, P.JADE); } },
  ]),
  held('teapot', 'Teapot', 640, [0, 0.14, 0.215], { spout: [0, 0.205, -0.225], base: [0, 0, 0], lid: [0, 0.26, 0] }, [
    one('pot', 0.56, (s) => {
      s.disc('y', 0, 0, 5, P.INDIGO_DARK).disc('y', 1, 1, 7, COBALT).disc('y', 2, 4, 9, COBALT).disc('y', 5, 5, 7, COBALT).tint(-4, 4, 3, 3, -4, 4, PORCELAIN).disc('y', 6, 6, 5, PORCELAIN).box(0, 0, 7, 7, 0, 0, P.GOLD);
      // Spout in front, ear-shaped handle behind.
      s.box(0, 0, 3, 4, -5, -5, COBALT).box(0, 0, 4, 5, -6, -6, COBALT).box(0, 0, 5, 5, -7, -7, P.GOLD);
      s.box(0, 0, 5, 5, 4, 6, P.BRASS).box(0, 0, 2, 5, 6, 6, P.BRASS).box(0, 0, 2, 2, 5, 6, P.BRASS);
    }),
  ]),
  held('tea_tray', 'Lacquer Tea Tray', 700, [0.3, 0.02, 0.02], { left: [-0.3, 0.02, 0.02], top: [0, 0.045, 0], seat: [0.13, 0.045, -0.01], under: [0, -0.07, 0.03], right: [0.3, 0.02, 0.02] }, [
    one('tray', 0.7, (s) => {
      s.box(-6, 6, 0, 0, -4, 4, LACQUER).erase(-6, -6, 0, 0, -4, -4).erase(6, 6, 0, 0, -4, -4).erase(-6, -6, 0, 0, 4, 4).erase(6, 6, 0, 0, 4, 4);
      for (const z of [-4, 4]) s.box(-5, 5, 1, 1, z, z, LACQUER_DARK);
      for (const x of [-6, 6]) s.box(x, x, 1, 1, -3, 3, P.GOLD);
    }),
    { id: 'pot', at: [-0.12, 0.04, 0], odd: 'xz', scale: [0.42, 0.42, 0.42], sculpt: (s) => { s.disc('y', 0, 0, 5, COBALT).disc('y', 1, 3, 7, PORCELAIN).tint(-3, 3, 2, 2, -3, 3, COBALT).disc('y', 4, 4, 5, PORCELAIN).box(0, 0, 5, 5, 0, 0, P.GOLD).box(0, 0, 2, 3, -5, -4, COBALT).box(0, 0, 3, 3, -6, -6, COBALT); } },
  ]),
  held('candle_taper', 'Candle Taper', 180, [0, 0.09, 0], { tip: [0, 0.6, 0] }, [
    one('stick', 0.45, (s) => { s.box(0, 0, 0, 16, 0, 0, (_x, y) => (y % 5 === 4 ? BAMBOO_DARK : BAMBOO)).box(0, 0, 17, 19, 0, 0, PORCELAIN).c(3, 15, 15, -1, 1, P.BRASS); }),
    one('flame', 0.5, (s) => { s.box(0, 0, 0, 2, 0, 0, FLAME_CORE).c(3, 0, 1, 0, 0, FLAME).box(0, 0, 0, 1, -1, 1, FLAME).box(0, 0, 3, 3, 0, 0, FLAME); }, { at: [0, 0.56, 0] }),
  ]),
  held('broom', 'Straw Broom', 420, [0, 0.5, 0], { tip: [0, 1.5, 0], top: [0, 0.12, 0] }, [
    { id: 'shaft', at: [0, 0, 0], odd: 'xz', scale: [0.6, 1, 0.6], sculpt: (s) => { s.box(0, 0, 0, 17, 0, 0, (_x, y) => (y % 6 === 5 ? BAMBOO_DARK : BAMBOO)).box(0, 0, 0, 0, 0, 0, P.CRIMSON); } },
    { id: 'brush', at: [0, 1.06, 0], odd: 'xz', scale: [0.8, 0.9, 0.7], sculpt: (s) => {
      const straw = (x: number, y: number, z: number): number => ((x * 3 + y + z * 5) % 4 === 0 ? STRAW_DARK : STRAW);
      s.c(3, 0, 1, -1, 1, P.CRIMSON).c(3, 2, 3, -1, 1, straw).c(5, 3, 5, -1, 1, straw).c(7, 5, 7, -1, 1, straw).tint(-2, 2, 4, 4, -1, 1, P.CRIMSON).erase(-3, -3, 7, 7, -1, 0).erase(1, 1, 7, 7, 1, 1);
    } },
  ]),
  held('linen_basket', 'Linen Basket', 700, [0.235, 0.2, 0], { left: [-0.235, 0.2, 0], base: [0, 0, 0], top: [0, 0.32, 0] }, [
    { id: 'basket', at: [0, 0, 0], odd: 'x', scale: [0.52, 0.6, 0.6], sculpt: (s) => {
      const weave = (x: number, y: number, z: number): number => ((x + y + z) % 2 === 0 ? P.BURLAP : P.BURLAP_DARK);
      s.c(9, 0, 0, -4, 3, P.BURLAP_DARK).c(11, 1, 4, -4, 3, weave).c(11, 5, 5, -4, 3, P.LEATHER_LIGHT).c(13, 4, 4, -2, 1, P.LEATHER);
      // Folded quilts, one on another.
      s.c(9, 6, 6, -3, 2, P.CREAM).c(9, 7, 7, -3, 2, 0xb8576a).c(7, 8, 8, -3, 2, 0x6f93b8).tint(-1, 1, 7, 7, -3, 2, 0xd88a90);
    } },
  ]),
  held('smith_hammer', 'Forge Hammer', 260, [0, 0.07, 0], { face: [0, 0.4, -0.115], head: [0, 0.4, 0] }, [
    { id: 'haft', at: [0, 0, 0], odd: 'xz', scale: [0.56, 1, 0.56], sculpt: (s) => { s.box(0, 0, -1, 5, 0, 0, P.OAK).box(0, 0, -1, -1, 0, 0, P.LEATHER_DARK); } },
    { id: 'head', at: [0, 0.4, 0], odd: 'xyz', scale: [0.7, 0.7, 0.66], sculpt: (s) => { s.box(-1, 1, -1, 1, -2, 2, P.IRON).box(-1, 1, -1, 1, -2, -2, P.STEEL).box(0, 0, -1, 1, 3, 3, P.STEEL_DARK).tint(-1, 1, -1, 1, 0, 0, P.IRON_DARK); } },
  ]),
  held('smith_tongs', 'Tongs and Hot Iron', 260, [0, 0.07, 0], { bar: [0, 0.48, 0], under: [0, 0.48, -0.035] }, [
    { id: 'tongs', at: [0, 0, 0], odd: 'xz', scale: [0.45, 0.85, 0.45], sculpt: (s) => { s.pair(1, 1, -2, 3, 0, 0, P.IRON_DARK).box(0, 0, 3, 4, 0, 0, P.STEEL_DARK).pair(1, 1, 5, 7, 0, 0, P.IRON_DARK); } },
    { id: 'bar', at: [0, 0.48, 0], odd: 'xyz', scale: [0.9, 0.9, 0.9], sculpt: (s) => { s.box(0, 0, -1, 2, 0, 0, FLAME_CORE).box(0, 0, -2, -1, 0, 0, EMBER); } },
  ]),
  held('wood_plane', 'Wood Plane', 260, [0, 0.13, 0.1], { sole: [0, 0, 0], knob: [0, 0.13, -0.13], mouth: [0, 0.05, -0.03] }, [
    { id: 'plane', at: [0, 0, 0], odd: 'x', scale: [0.52, 0.5, 0.6], sculpt: (s) => {
      s.c(3, 0, 2, -6, 5, P.WALNUT).tint(-1, 1, 0, 0, -6, 5, P.TIMBER).c(3, 3, 3, -6, -6, P.BRASS);
      // Front knob, a slanted iron, the tote behind.
      s.c(1, 3, 4, -4, -3, P.OAK).c(1, 3, 5, -1, -1, P.STEEL_LIGHT).c(1, 4, 6, 0, 0, P.STEEL).c(1, 3, 4, 2, 3, P.OAK);
    } },
  ]),
  held('ink_brush', 'Ink Brush', 90, [0, 0.17, 0], { tip: [0, 0, 0], tail: [0, 0.34, 0] }, [
    { id: 'brush', at: [0, 0.34, 0], rest: [Math.PI, 0, 0], odd: 'xz', scale: [0.36, 0.6, 0.36], sculpt: (s) => { s.box(0, 0, 0, 5, 0, 0, BAMBOO).box(0, 0, 0, 0, 0, 0, P.CRIMSON).c(3, 6, 6, 0, 0, P.LINEN).box(0, 0, 6, 6, -1, 1, P.LINEN).box(0, 0, 7, 8, 0, 0, P.INK); } },
  ]),
  held('ledger', 'Open Ledger', 360, [-0.17, 0, 0.02], { page: [0, 0.035, 0], base: [0, 0, 0] }, [
    { id: 'book', at: [0, 0, 0], scale: [0.6, 0.35, 0.6], sculpt: (s) => {
      s.c(12, 0, 0, -4, 3, P.INDIGO).c(10, 1, 1, -4, 3, PAPER).c(2, 1, 1, -4, 3, PAPER_SHADE);
      // The facing page is full; the writer works on the near one.
      for (const x of [-5, -3]) s.tint(x, x, 1, 1, -3, 2, (_x, _y, z) => (z % 3 === 0 ? PAPER : 0x4a4038));
    } },
    ...[0, 1, 2].map((i): BoneDef => ({ id: `line${i}`, at: [0.13 - i * 0.048, 0.045, -0.13], odd: 'x', scale: [0.3, 0.06, 0.6], sculpt: (s) => { s.box(0, 0, 0, 0, 0, 6, (_x, _y, z) => (z % 3 === 2 ? null : P.INK)); } })),
  ]),
  held('guard_halberd', 'Halberd', 320, [0, 0.27, 0], { butt: [0, -0.875, 0], tip: [0, 1.93, 0] }, halberdBones()),
];

// ============================================================================ sets

export interface SetPiece {
  id: string;
  name: string;
  bones: readonly BoneDef[];
  tops: Readonly<Record<string, number>>;
  budget: number;
}
/** The wicks of the candle stand, in the order they are lit. */
export const WICKS: readonly Vec3[] = [[0.24, 1.17, 0], [0, 1.3, 0], [-0.24, 1.17, 0]];

const wood = (x: number, _y: number, z: number): number => ((x * 2 + z) % 5 === 0 ? P.WALNUT : P.OAK);
export const SETS: readonly SetPiece[] = [
  {
    id: 'inn_stool', name: 'Inn Stool', budget: 300, tops: { seat: 0.5 },
    bones: [{ id: 'stool', at: [0, 0, 0], scale: [0.88, 1, 0.88], sculpt: (s) => { for (const x of [-4, 3]) for (const z of [-4, 3]) s.box(x, x, 0, 6, z, z, P.TIMBER); s.box(-3, 2, 3, 3, -4, -4, P.TIMBER).box(-3, 2, 3, 3, 3, 3, P.TIMBER).box(-4, 3, 7, 7, -4, 3, P.WALNUT).tint(-3, 2, 7, 7, -3, 2, STRAW).box(-4, 3, 6, 6, -4, 3, P.TIMBER); } }],
  },
  {
    id: 'inn_table', name: 'Inn Table', budget: 500, tops: { top: 0.75 },
    bones: [{ id: 'table', at: [0, 0, 0], sculpt: (s) => { s.box(-9, 8, 11, 11, -6, 5, wood).box(-9, 8, 10, 10, -6, 5, P.TIMBER); for (const x of [-8, 7]) for (const z of [-5, 4]) s.box(x, x, 0, 9, z, z, P.TIMBER); s.box(-7, 6, 3, 3, 4, 4, P.TIMBER).box(-7, 6, 3, 3, -5, -5, P.TIMBER); } }],
  },
  {
    id: 'side_dish', name: 'Plate of Braised Pork', budget: 260, tops: { top: 0.06 },
    bones: [one('dish', 0.6, (s) => { s.disc('y', 0, 0, 7, PORCELAIN).box(-2, 0, 1, 1, -1, 1, 0xc06a30).box(1, 1, 1, 1, 0, 1, 0xa85424).set(1, 1, -1, P.JADE).set(-1, 2, 0, 0xc06a30); })],
  },
  {
    id: 'brass_candle_stand', name: 'Brass Candle Stand', budget: 900, tops: {},
    bones: [
      { id: 'stand', at: [0, 0, 0], odd: 'xz', sculpt: (s) => {
        s.disc('y', 0, 0, 7, P.BRASS).disc('y', 1, 1, 5, P.GOLD).box(0, 0, 2, 16, 0, 0, P.BRASS).disc('y', 6, 6, 3, P.GOLD).disc('y', 12, 12, 3, P.GOLD);
        s.box(-4, 4, 14, 14, 0, 0, P.BRASS).pair(4, 4, 14, 15, 0, 0, P.BRASS).disc('y', 16, 16, 3, P.GOLD);
      } },
      { id: 'wax', at: [0, 0, 0], odd: 'xz', scale: [1, 1, 1], sculpt: (s) => { s.box(0, 0, 17, 19, 0, 0, 0xf7e9c8).pair(4, 4, 16, 17, 0, 0, 0xf7e9c8).pair(4, 4, 15, 15, 0, 0, P.GOLD); } },
      ...WICKS.map((w, i) => one(`flame${i}`, 0.62, (s) => { s.box(0, 0, 0, 3, 0, 0, FLAME_CORE).box(-1, 1, 1, 2, 0, 0, FLAME).box(0, 0, 1, 2, -1, 1, FLAME).box(0, 0, 4, 4, 0, 0, FLAME); }, { at: [Math.sign(w[0]) * 0.25, w[1] - 0.045, 0] })),
    ],
  },
  {
    id: 'forge_anvil', name: 'Forge Anvil', budget: 700, tops: { face: 0.75 },
    bones: [{ id: 'anvil', at: [0, 0, 0], sculpt: (s) => {
      s.disc('y', 0, 6, 8, (x, _y, z) => ((x + z) % 2 ? P.WALNUT : P.TIMBER)).disc('y', 6, 6, 7, P.END_GRAIN).disc('y', 2, 2, 8, P.IRON);
      s.box(-3, 2, 7, 7, -2, 1, P.IRON_DARK).box(-2, 1, 8, 8, -1, 0, P.IRON_DARK).box(-4, 2, 9, 11, -2, 1, P.IRON).box(3, 4, 10, 11, -1, 0, P.IRON).box(5, 5, 11, 11, -1, 0, P.IRON).tint(-4, 5, 11, 11, -2, 1, P.STEEL_DARK);
    } }],
  },
  {
    id: 'planing_bench', name: 'Planing Bench', budget: 700, tops: { board: 0.8125 },
    bones: [{ id: 'bench', at: [0, 0, 0], sculpt: (s) => {
      s.box(-4, 3, 10, 11, -10, 9, P.WALNUT); for (const x of [-4, 3]) for (const z of [-8, 7]) s.box(x, x, 0, 9, z, z, P.TIMBER); s.c(8, 3, 3, -8, -8, P.TIMBER).c(8, 3, 3, 7, 7, P.TIMBER).c(2, 3, 3, -7, 6, P.TIMBER);
      s.box(-2, 1, 12, 12, -10, 9, (x, _y, z) => ((z + x * 3) % 7 === 0 ? P.OAK : P.PLANK)).box(-2, 1, 12, 13, -11, -11, P.TIMBER);
    } }],
  },
  {
    id: 'writing_desk', name: 'Writing Desk', budget: 700, tops: { top: 0.75 },
    bones: [{ id: 'desk', at: [0, 0, 0], sculpt: (s) => {
      s.box(-9, 8, 10, 11, -5, 4, LACQUER_DARK).tint(-9, 8, 11, 11, -5, 4, P.TIMBER).pair(8, 8, 11, 11, -5, 4, P.GOLD); for (const x of [-8, 7]) for (const z of [-4, 3]) s.box(x, x, 0, 9, z, z, LACQUER_DARK);
      // Inkstone to the right, scrolls to the left.
      s.box(5, 7, 12, 12, 0, 2, P.IRON_DARK).tint(6, 6, 12, 12, 1, 1, P.INK).tint(6, 6, 12, 12, -2, -2, P.INK).box(-8, -7, 12, 12, -4, -1, PAPER).box(-8, -7, 12, 12, -4, -4, LACQUER).box(-8, -7, 12, 12, -1, -1, LACQUER).box(-6, -6, 12, 12, -4, -1, PAPER_SHADE);
    } }],
  },
];
/** The pool of ink on the writing desk, from the desk's origin. */
export const INK_WELL: Vec3 = [6.5 * C, 0.815, 1.5 * C];

const asEntity = (d: { id: string; name: string; bones: readonly BoneDef[]; budget: number }): EntityDef => ({ id: d.id, name: d.name, category: 'reference', family: 'cart', bones: d.bones, sockets: [], gait: { leg: 0, thigh: 1, swing: 0, speed: 1 }, budget: d.budget });
/** The same things as `EntityRig` definitions. */
export const ACCESSORY_ENTITIES: ReadonlyMap<string, EntityDef> = new Map(ACCESSORIES.map((a) => [a.id, asEntity(a)]));
export const SET_ENTITIES: ReadonlyMap<string, EntityDef> = new Map(SETS.map((a) => [a.id, asEntity(a)]));

export function getAccessory(id: string): Accessory {
  const a = ACCESSORIES.find((x) => x.id === id);
  if (!a) throw new Error(`no such accessory '${id}'`);
  return a;
}
export function getSet(id: string): SetPiece {
  const a = SETS.find((x) => x.id === id);
  if (!a) throw new Error(`no such set piece '${id}'`);
  return a;
}
