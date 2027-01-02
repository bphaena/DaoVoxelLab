/**
 * Chests with a real hinged lid (`open` 0..1) and a choice of what lies inside.
 *
 * The lid turns about the back edge of the box, so an open chest needs `CHEST_CLEARANCE` of free
 * space behind it. What is inside stays below the closed lid and is only drawn once that lifts.
 */
import { CELL, hash, type BoneDef, type Paint, type Sculpt } from '../entities/schema';
import * as P from './palette';
import { FURNITURE, cells, clamp01, type FixtureDef } from './schema';

export const CHEST_FILLS = ['empty', 'coin_hoard', 'silk_clothes', 'weapons'] as const;
export type ChestFill = (typeof CHEST_FILLS)[number];

export interface ChestState {
  /** 0 = shut, 1 = thrown right back. */
  open: number;
  fill: ChestFill;
}

/** World units an open lid leans out behind the box. */
export const CHEST_CLEARANCE = 0.45;

/** Inside of a box in cells, inclusive. `rim` is the top row of the walls; `top` the highest row the shut lid leaves free. */
interface Hold {
  x0: number; x1: number;
  z0: number; z1: number;
  y0: number; rim: number; top: number;
}

// ============================================================================ what is inside

/** A loose heap of coin with silver ingots, a jade ring, rubies and a string of cash on top. */
function coinHoard(s: Sculpt, h: Hold): void {
  const w = h.x1 - h.x0 + 1, d = h.z1 - h.z0 + 1;
  const height = (x: number, z: number): number => {
    const u = ((x - h.x0 + 0.5) / w) * 2 - 1, v = ((z - h.z0 + 0.5) / d) * 2 - 1;
    const mound = Math.max(0, 1 - 0.75 * (u + 0.12) ** 2 - 0.85 * v * v);
    return Math.min(h.top, h.rim - 3 + Math.round(mound * (h.top - h.rim + 3) - hash(x >> 1, 0, z >> 1, 3) * 1.1));
  };
  const coin = (x: number, y: number, z: number): number => {
    const k = hash(x, y, z, 7);
    return k < 0.14 ? P.BRASS : k < 0.5 ? P.GOLD_LIGHT : P.GOLD;
  };
  for (let x = h.x0; x <= h.x1; x++) for (let z = h.z0; z <= h.z1; z++) s.box(x, x, h.y0, height(x, z), z, z, coin);
  const on = (x: number, z: number, n = 1): number => Math.min(h.top - n + 1, height(x, z) + 1);
  // Boat-shaped ingots: a waist with two raised ends.
  const ingot = (x: number, z: number, tone: number, light: number): void => {
    const y = Math.min(on(x, z, 2), on(x + 3, z, 2));
    s.box(x, x + 3, h.y0, y, z, z + 1, tone).box(x, x, y + 1, y + 1, z, z + 1, light).box(x + 3, x + 3, y + 1, y + 1, z, z + 1, light);
  };
  ingot(h.x0 + 2, h.z0 + 1, P.STEEL, P.STEEL_LIGHT);
  ingot(h.x1 - 6, h.z0 + 2, P.GOLD_LIGHT, P.BROCADE_LIGHT);
  ingot(h.x0 + Math.floor(w / 2) - 1, h.z1 - 3, P.STEEL, P.STEEL_LIGHT);
  // Neat stacks somebody did count, along the front right.
  for (const [x, n] of [[h.x1 - 2, 3], [h.x1, 2]] as const) s.box(x - 1, x, h.y0, h.rim - 3 + n, h.z0, h.z0 + 1, (_x, y) => (y & 1 ? P.GOLD_LIGHT : P.BRASS));
  // A jade ring lying on the slope, rubies, and a red cord of cash trailing over the heap.
  const rx = h.x0 + 4, rz = h.z1 - 3, ry = on(rx, rz);
  for (let x = rx - 1; x <= rx + 1; x++) for (let z = rz - 1; z <= rz + 1; z++) if (x !== rx || z !== rz) s.box(x, x, h.y0, ry, z, z, P.JADE_LIGHT);
  for (const [x, z] of [[h.x0 + 8, h.z0 + 1], [h.x1 - 1, h.z1 - 2], [h.x0 + 1, h.z0 + 5]]) s.box(x, x, h.y0, on(x, z), z, z, P.SCARLET);
  for (let i = 0; i < 7; i++) {
    const x = h.x1 - 2 - i, z = h.z1 - 1 - (i >> 2);
    s.box(x, x, h.y0, on(x, z), z, z, i % 2 ? P.CRIMSON : P.GOLD_LIGHT);
  }
}

interface Cloth { main: number; shade: number; trim: number }
const CLOTHS: readonly Cloth[] = [
  { main: P.CRIMSON, shade: P.CRIMSON_DARK, trim: P.GOLD },
  { main: P.JADE, shade: P.JADE_DARK, trim: P.CREAM },
  { main: P.ROYAL, shade: P.ROYAL_DARK, trim: P.STEEL_LIGHT },
  { main: P.BROCADE, shade: P.BROCADE_DARK, trim: P.CRIMSON },
  { main: P.CREAM, shade: P.CREAM_SHADE, trim: P.INDIGO },
  { main: 0xd98aa0, shade: 0xb0607c, trim: P.CREAM },
];

/** Folded silk in stacks, a dress robe laid on top with its collar crossed, a sash with a jade buckle. */
function silkClothes(s: Sculpt, h: Hold): void {
  const w = h.x1 - h.x0 + 1, cols = 3, step = Math.floor((w + 1) / cols), zm = h.z0 + Math.floor((h.z1 - h.z0) / 2);
  // A pale lining sheet under everything.
  s.box(h.x0, h.x1, h.y0, h.y0, h.z0, h.z1, P.CREAM_SHADE);
  const pile = (x0: number, x1: number, z0: number, z1: number, top: number, seed: number): void => {
    // Each garment is two cells thick: a shadowed fold below, the cloth above, its trim showing at the front.
    for (let y = top, n = 0; y > h.y0; y -= 2, n++) {
      const c = CLOTHS[(seed + n * 2) % CLOTHS.length], inset = n % 2;
      s.box(x0, x1 - inset, y, y, z0, z1, c.main);
      if (y - 1 > h.y0) s.box(x0, x1 - inset, y - 1, y - 1, z0, z1, c.shade);
      s.box(x0 + 1, x0 + 1, y, y, z0, z1, c.trim);
    }
  };
  for (let i = 0; i < cols; i++) {
    const x0 = h.x0 + i * step, x1 = Math.min(h.x1, x0 + step - 2);
    pile(x0, x1, zm + 1, h.z1, h.rim - (i === 1 ? 0 : 1), i);
    if (i !== 1) pile(x0, x1, h.z0, zm - 1, h.rim - 2 - (i >> 1), i + 3);
  }
  // The robe: crimson, folded square, gold-edged collar crossing left over right.
  const x0 = h.x0 + step, x1 = Math.min(h.x1, x0 + step - 2), y = h.rim - 1;
  s.box(x0, x1, h.y0, y - 1, h.z0, zm, P.CRIMSON_DARK).box(x0, x1, y, y, h.z0, zm, P.CRIMSON);
  for (let i = 0; i <= zm - h.z0; i++) {
    const l = x0 + 1 + (i >> 1), r = x1 - 1 - (i >> 1);
    s.set(r, y, zm - i, P.CREAM);
    s.set(l, y, zm - i, P.GOLD_LIGHT);
  }
  s.box(x0, x1, y, y, h.z0, h.z0, P.GOLD).box(x0 + 2, x0 + 3, y, y, h.z0, h.z0, P.JADE_LIGHT);
}

/** Blades on a bed of straw: a sheathed jian, a bare sabre, two daggers, spearheads, a small round shield. */
function weapons(s: Sculpt, h: Hold): void {
  const bed = h.rim - 2, L = h.x0, R = h.x1;
  s.box(L, R, h.y0, bed, h.z0, h.z1, (x, y, z) => { const k = hash(x >> 1, y, z, 5); return k < 0.3 ? P.STRAW_DARK : P.STRAW; });
  // Loose straw ends break up the surface.
  for (let x = L; x <= R; x += 3) s.set(x, bed + 1, h.z0 + (Math.floor(hash(x, 1, 0, 9) * 100) % (h.z1 - h.z0 + 1)), P.STRAW);
  const y = bed + 1, back = h.z1 - 1;
  // Jian, hilt to the left, in a black scabbard with gold bands and a jade pommel.
  s.box(L, R, y, y + 1, back, back + 1, P.BLACK_LACQUER).box(L, L, y, y + 1, back, back + 1, P.JADE_LIGHT).box(L + 1, L + 4, y, y + 1, back, back + 1, P.CRIMSON);
  s.box(L + 5, L + 5, y, y + 2, back - 1, back + 1, P.GOLD);
  for (const x of [L + 6, L + 11, R]) s.box(x, x, y, y + 1, back, back + 1, P.GOLD);
  // Sabre, hilt to the right, edge to the front, widening to a clipped tip.
  const z = back - 3;
  s.box(R - 4, R, y, y, z, z, P.LEATHER).set(R, y, z - 1, P.BRASS).box(R - 5, R - 5, y, y + 1, z - 1, z + 1, P.BRASS);
  s.box(L + 2, R - 6, y, y, z, z, P.STEEL_DARK).box(L + 1, R - 6, y, y, z - 1, z - 1, P.STEEL_LIGHT).box(L + 2, L + 7, y, y, z - 2, z - 2, P.STEEL_LIGHT).box(L + 3, L + 7, y, y, z - 1, z - 1, P.STEEL);
  // Round shield leaning in the front left corner, over the straw.
  const cx = L + 3, cz = h.z0 + 2;
  for (let i = -3; i <= 3; i++) for (let k = -2; k <= 3; k++) {
    const r = i * i + k * k;
    if (r > 11 || cz + k < h.z0 || cz + k > z - 3) continue;
    s.set(cx + i, y, cz + k, r > 6 ? P.IRON : P.VERMILION);
    if (r <= 1) s.set(cx + i, y + 1, cz + k, P.GOLD_LIGHT);
  }
  // Two daggers and a pair of spearheads, front right.
  for (const [i, tone] of [[0, P.JADE], [2, P.SCARLET]] as const) {
    const dz = h.z0 + i;
    s.box(R - 3, R - 1, y, y, dz, dz, tone).box(R - 4, R - 4, y, y + 1, dz, dz, P.GOLD).box(R - 9, R - 5, y, y, dz, dz, P.STEEL_LIGHT);
  }
}

const FILL: Readonly<Record<Exclude<ChestFill, 'empty'>, (s: Sculpt, h: Hold) => void>> = { coin_hoard: coinHoard, silk_clothes: silkClothes, weapons };

// ============================================================================ the box

interface ChestParts {
  id: string;
  name: string;
  /** Hinge line: height and depth, in cells. */
  hinge: { y: number; z: number };
  /** Front of the lid where the hasp hangs, in cells from the hinge. */
  hasp: { y: number; z: number };
  /** Lid angle at open = 1, radians. */
  swing: number;
  hold: Hold;
  body: (s: Sculpt) => void;
  lid: (s: Sculpt) => void;
  latch: (s: Sculpt) => void;
  budget: number;
}

function chest(p: ChestParts): FixtureDef<ChestState> {
  const { hinge, hasp } = p;
  return {
    ...FURNITURE, id: p.id, name: p.name, mount: 'floor', budget: p.budget, glowBudget: 0,
    looks: [{ open: 0, fill: 'empty' }, ...CHEST_FILLS.flatMap((fill) => [0.5, 1].map((open) => ({ open, fill })))],
    bones: [
      { id: 'body', at: [0, 0, 0], fade: 0.86, sculpt: p.body },
      { id: 'lid', at: cells(0, hinge.y, hinge.z), sculpt: p.lid },
      { id: 'hasp', parent: 'lid', at: cells(0, hasp.y, hasp.z), sculpt: p.latch },
      ...Object.entries(FILL).map(([kind, fill]): BoneDef => ({ id: `fill_${kind}`, at: [0, 0, 0], sculpt: (s) => fill(s, p.hold) })),
    ],
    sockets: [
      { id: 'contents', at: cells(0, p.hold.rim, 0) },
      { id: 'hand', bone: 'lid', at: cells(0, hasp.y, hasp.z) },
    ],
    shows: (bone, { open, fill }) => !bone.startsWith('fill_') || (open > 0 && bone === `fill_${fill}`),
    animate(_t, state, add) {
      const open = clamp01(state.open);
      add('lid', [p.swing * open, 0, 0]);
      // The hasp is flipped clear of the lock first, then falls back against the lid.
      add('hasp', [0.95 * Math.sin(Math.PI * clamp01(open / 0.3)), 0, 0]);
    },
  };
}

/** Planks running along x, a shade per board, with darker seams. */
const boards = (tones: readonly number[], seed: number) => (x: number, y: number, z: number): number => {
  const board = y >> 1, k = hash((x + board * 5) >> 3, board, z >> 3, seed);
  return hash(x >> 1, y, z >> 1, seed + 1) < 0.1 ? tones[2] : k < 0.45 ? tones[1] : tones[0];
};

const OAK = boards([P.OAK, P.PLANK, P.WALNUT], 21);
const IB = { w: 11, d: 7, h: 10 } as const;
const STRAPS = [[-9, -8], [-1, 0], [7, 8]] as const;
const strapped = (s: Sculpt, y0: number, y1: number, z0: number, z1: number): void => {
  for (const [a, b] of STRAPS) s.box(a, b, y0, y1, z0, z1, (_x, y, z) => ((y + z) % 3 === 0 ? P.STEEL_DARK : P.IRON));
};

export const ironboundStorageChest = chest({
  id: 'ironbound_storage_chest',
  name: 'Ironbound Storage Chest',
  hinge: { y: IB.h, z: IB.d }, hasp: { y: 1, z: -2 * IB.d - 1 }, swing: 1.85, budget: 4200,
  hold: { x0: -IB.w + 1, x1: IB.w - 2, z0: -IB.d + 1, z1: IB.d - 2, y0: 2, rim: IB.h - 1, top: IB.h + 1 },
  body(s) {
    const { w, d, h } = IB;
    s.box(-w, w - 1, 1, h - 1, -d, d - 1, OAK).erase(-w + 1, w - 2, 2, h - 1, -d + 1, d - 2);
    // Iron sill, rim and corner irons; square feet lift it off the floor.
    for (const y of [1, h - 1]) s.tint(-w, w - 1, y, y, -d, d - 1, P.IRON_DARK);
    for (const x of [-w, w - 1]) for (const z of [-d, d - 1]) s.box(x, x, 1, h - 1, z, z, P.IRON);
    s.pair(w - 3, w - 1, 0, 0, -d, -d + 2, P.IRON_DARK).pair(w - 3, w - 1, 0, 0, d - 3, d - 1, P.IRON_DARK);
    strapped(s, 1, h - 1, -d - 1, -d - 1);
    // Behind, they stop short of the hinge: the lid's own irons fold down there.
    strapped(s, 1, h - 3, d, d);
    // Lock plate and keyhole.
    s.box(-2, 1, 4, 8, -d - 1, -d - 1, P.BRASS).box(-2, 1, 4, 7, -d - 2, -d - 2, P.GOLD).erase(-2, -2, 4, 4, -d - 2, -d - 2).erase(1, 1, 4, 4, -d - 2, -d - 2);
    s.decal('-z', 0, 5, ['##', '##'], { '#': P.INK });
    // Ring handles on the ends.
    for (const x of [w, -w - 1]) s.box(x, x, 6, 7, -2, 1, P.IRON).box(x, x, 4, 6, -3, -3, P.STEEL_DARK).box(x, x, 4, 6, 2, 2, P.STEEL_DARK).box(x, x, 3, 3, -2, 1, P.STEEL_DARK);
  },
  lid(s) {
    // A barrel lid: rows step in from the front and back edges. Hollow, with iron over the top.
    const { w, d } = IB, D = 2 * d, inset = [0, 0, 1, 3], top = inset.length;
    inset.forEach((i, y) => s.box(-w, w - 1, y, y, -D + i, -1 - i, (x, yy, z) => OAK(x, yy, (z >> 1) + 40)));
    s.box(-w, w - 1, top, top, -D + 5, -6, OAK);
    s.erase(-w + 1, w - 2, 0, 1, -D + 1, -2).erase(-w + 1, w - 2, 2, 2, -D + 3, -4);
    s.tint(-w, w - 1, 0, 0, -D, -1, P.IRON_DARK);
    for (const [a, b] of STRAPS) {
      const iron: Paint = (_x, y, z) => ((y + z) % 3 === 0 ? P.STEEL_DARK : P.IRON);
      inset.forEach((i, y) => s.box(a, b, y, y, -D + i - 1, -D + i - 1, iron).box(a, b, y, y, -i, -i, iron));
      s.box(a, b, 3, 4, -D + 3, -D + 4, iron).box(a, b, 3, 4, -5, -4, iron).box(a, b, top + 1, top + 1, -D + 5, -6, iron);
    }
  },
  latch(s) { s.c(2, -3, 1, -1, -1, P.STEEL_DARK).c(2, -3, -3, -2, -2, P.STEEL); },
});

const LW = { w: 14, d: 8, h: 14 } as const;
const PEONY = [
  '........y.........y.......',
  '..g....yyy..rrr..yyy....g.',
  '.ggg....y..rrwrr..y....ggg',
  '..gg.yy..g.rwwwr.g..yy.gg.',
  '...gyyyy.ggrrwrrgg.yyyyg..',
  '....gyyggg.grrrg.gggyyg...',
  '.....gg...gg.g.gg...gg....',
];

export const lacquerWardrobeChest = chest({
  id: 'lacquer_wardrobe_chest',
  name: 'Lacquer Wardrobe Chest',
  hinge: { y: LW.h, z: LW.d }, hasp: { y: 1, z: -2 * LW.d - 1 }, swing: 1.75, budget: 4200,
  hold: { x0: -LW.w + 1, x1: LW.w - 2, z0: -LW.d + 1, z1: LW.d - 2, y0: 4, rim: LW.h - 1, top: LW.h + 1 },
  body(s) {
    const { w, d, h } = LW;
    s.box(-w, w - 1, 3, h - 1, -d, d - 1, P.VERMILION).erase(-w + 1, w - 2, 4, h - 1, -d + 1, d - 2);
    // Camphor wood inside.
    s.tint(-w + 1, w - 2, 3, 3, -d + 1, d - 2, (x) => ((x >> 1) & 1 ? P.PLANK : P.OAK));
    // Black lacquer frame, gold lines just inside it.
    for (const x of [-w, w - 1]) for (const z of [-d, d - 1]) s.box(x, x, 3, h - 1, z, z, P.BLACK_LACQUER);
    for (const y of [3, h - 1]) s.tint(-w, w - 1, y, y, -d, d - 1, P.BLACK_LACQUER);
    // Bracket feet with a scrolled apron between them.
    for (const z of [-d, d - 2]) s.pair(w - 4, w - 1, 0, 2, z, z + 1, P.BLACK_LACQUER).pair(w - 6, w - 5, 1, 2, z, z + 1, P.BLACK_LACQUER).c(2 * w, 2, 2, z, z + 1, P.BLACK_LACQUER).c(6, 1, 1, z, z + 1, P.BLACK_LACQUER);
    s.pair(w - 2, w - 1, 0, 2, -d + 2, -d + 3, P.BLACK_LACQUER).pair(w - 2, w - 1, 0, 2, d - 4, d - 3, P.BLACK_LACQUER).pair(w - 1, w - 1, 2, 2, -d, d - 1, P.BLACK_LACQUER);
    // Peonies in gold and rose across the front, a cloud band on the ends.
    const gilt = { y: P.GOLD, g: P.JADE, r: 0xe58a8a, w: P.CREAM };
    s.decal('-z', 0, 5, PEONY, gilt);
    for (const side of ['+x', '-x'] as const) s.decal(side, 0, 6, ['..yy..yy..', '.y..yy..y.', '.yy.yy.yy.', '....yy....'], gilt);
    // Gold corner mounts.
    for (const x of [-w, w - 1]) for (const y of [3, 4, h - 2, h - 1]) s.set(x, y, -d, P.GOLD);
    s.pair(w - 2, w - 2, 3, 3, -d, -d, P.GOLD).pair(w - 2, w - 2, h - 1, h - 1, -d, -d, P.GOLD);
    // Lower half of the round moon-plate lock.
    s.c(6, h - 3, h - 1, -d - 1, -d - 1, P.BRASS).c(4, h - 4, h - 4, -d - 1, -d - 1, P.BRASS).c(2, h - 3, h - 2, -d - 2, -d - 2, P.GOLD_LIGHT);
    // Bail handles.
    for (const x of [w, -w - 1]) s.box(x, x, 9, 9, -3, 2, P.BRASS).box(x, x, 7, 8, -3, -3, P.BRASS).box(x, x, 7, 8, 2, 2, P.BRASS).box(x, x, 6, 6, -2, 1, P.GOLD);
  },
  lid(s) {
    const { w, d } = LW, D = 2 * d;
    s.box(-w, w - 1, 0, 1, -D, -1, P.BLACK_LACQUER).box(-w + 1, w - 2, 2, 2, -D + 1, -2, P.VERMILION).box(-w + 2, w - 3, 3, 3, -D + 2, -3, P.VERMILION);
    s.erase(-w + 1, w - 2, 0, 1, -D + 1, -2);
    s.tint(-w + 1, w - 2, 2, 2, -D + 1, -2, (x, _y, z) => (x === -w + 1 || x === w - 2 || z === -D + 1 || z === -2 ? P.GOLD : P.VERMILION));
    // A gilt medallion on top, and a lucky knot on the lining for when it is open.
    s.decal('+y', 0, 5, ['..yyyyyy..', '.y..gg..y.', 'y..g..g..y', 'y.g.ww.g.y', '.y..gg..y.', '..yyyyyy..'], { y: P.GOLD, g: P.GOLD_LIGHT, w: P.CREAM });
    for (let x = -w + 1; x <= w - 2; x++) for (let z = -D + 2; z <= -3; z++) if (Math.abs(Math.abs(x + 0.5) - 3) + Math.abs(z + d + 0.5) < 3.4 && Math.abs(Math.abs(x + 0.5) - 3) + Math.abs(z + d + 0.5) > 1.4) s.set(x, 2, z, P.GOLD);
    // Upper half of the moon plate.
    s.c(6, 0, 0, -D - 1, -D - 1, P.BRASS).c(4, 1, 1, -D - 1, -D - 1, P.BRASS);
    // Butterfly hinges over the back edge.
    for (const x of [-9, 7]) s.box(x, x + 1, 0, 1, 0, 0, P.BRASS).box(x - 1, x + 2, 2, 2, -1, -1, P.BRASS);
  },
  latch(s) { s.c(2, -2, 0, -1, -1, P.GOLD_LIGHT).c(2, -3, -3, -1, -1, P.CRIMSON).c(2, -6, -4, -1, -1, P.SCARLET); },
});

export const CHESTS = [ironboundStorageChest, lacquerWardrobeChest] as const;
