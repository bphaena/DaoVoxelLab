/**
 * Open containers that show what they hold: a tiered market crate, an open barrel and a grain sack,
 * each empty or with one of five goods. Quarter-scale props for the town's own prop pipeline: loose
 * (they can be kicked and blown about), and a change of `variant` is a change of stock.
 */
import { defineProp, hash, type MicroGrid, type MicroPropDef, type Paint, type PropVariant } from '../props/schema';
import * as C from '../props/palette';

export const CARGO_GOODS = ['empty', 'grain', 'apples', 'iron_ore', 'wine_jars', 'silk_bolts'] as const;
export type CargoGood = (typeof CARGO_GOODS)[number];

// Goods not in the shared prop palette.
const APPLE = [0xc8261e, 0xdd4a30, 0x9c1a1c, 0xe2a33a, 0x9fb848];
const RUST = 0xa8552f;
const SILKS = [C.SILK_RED, C.JADE, C.GOLD, C.COBALT, C.BLOSSOM_DEEP];

const pick = <T>(list: readonly T[], x: number, y: number, z: number, seed: number): T => list[Math.floor(hash(x, y, z, seed) * list.length)];
const grain: Paint = (x, y, z) => pick([0xe8b94a, 0xf0c864, 0xe8b94a, 0xd09a34], x, y, z, 31);
const apple: Paint = (x, y, z) => pick([...APPLE.slice(0, 3), ...APPLE], x, y, z, 17);
const ore: Paint = (x, y, z) => pick([C.IRON, C.IRON_DARK, RUST, C.STONE_DARK, C.IRON_LIGHT], x, y, z, 23);

/** One column of goods: x, z, the row it starts on and the row its top reaches. */
type Column = readonly [x: number, z: number, y0: number, top: number];
const pour = (g: MicroGrid, columns: readonly Column[], paint: Paint): void => { for (const [x, z, y0, top] of columns) g.box(x, y0, z, x, top, z, paint); };

/** Stems and a leaf on some of the apples you can see from above. */
const stems = (g: MicroGrid, columns: readonly Column[]): void => {
  columns.forEach(([x, z, , top], i) => { if (i % 3 === 1 && !g.has(x, top + 1, z)) g.face(x, top, z, '+y', i % 2 ? C.JADE : C.BARK); });
};
/** Bright metal showing in the broken faces. */
const veins = (g: MicroGrid, columns: readonly Column[]): void => {
  for (const [x, z, , top] of columns) {
    if (hash(x, top, z, 5) < 0.35) g.face(x, top, z, '+y', C.STEEL);
    if (hash(x, top, z, 6) < 0.3) g.face(x, top, z, '+z', C.IRON_LIGHT);
  }
};

/** A rice-wine jar: clay belly, dark shoulder, a red cloth cap tied over the mouth and a paper label. */
const jar = (g: MicroGrid, x: number, y: number, z: number, w: number, h: number, glaze: number): void => {
  g.box(x, y, z, x + w - 1, y + h - 1, z + w - 1, glaze).box(x, y + h, z, x + w - 1, y + h, z + w - 1, C.SILK_RED);
  for (let i = 0; i < w; i++) for (let k = 0; k < w; k++) g.face(x + i, y + h, z + k, '+y', (i + k) % 2 ? C.SILK_DEEP : C.SILK_RED);
  g.face(x, y + h - 1, z + w - 1, '+z', C.PARCHMENT);
};

type Fill = (g: MicroGrid) => void;
interface Stock {
  /** Height of the container with this on board, cells. */
  y: number;
  fill: Fill;
}
interface Container {
  id: string;
  name: string;
  plan: { x: number; z: number };
  mass: number;
  breaks: NonNullable<MicroPropDef['movable']>['breaks'];
  shell: (g: MicroGrid, good: CargoGood) => void;
  stock: Readonly<Record<CargoGood, Stock>>;
}

function container(c: Container): MicroPropDef {
  const state = (good: CargoGood): PropVariant => ({
    dims: { x: c.plan.x, y: c.stock[good].y, z: c.plan.z },
    build(g) { c.shell(g, good); c.stock[good].fill(g); },
  });
  const empty = state('empty');
  return defineProp({
    id: c.id, name: c.name, category: 'loose', dims: empty.dims, build: empty.build,
    movable: { mass: c.mass, breaks: c.breaks },
    variants: Object.fromEntries(CARGO_GOODS.map((good) => [good, state(good)])),
  });
}

// ============================================================================ display_market_crate

/** Columns of the crate's hold, stepping up from the front row (z = 3) to the back (z = 1). */
const tiers = (front: number, heap: (x: number, z: number) => number = () => 0): Column[] => {
  const out: Column[] = [];
  for (let z = 1; z <= 3; z++) for (let x = 1; x <= 5; x++) out.push([x, z, 1, front + (3 - z) + heap(x, z)]);
  return out;
};

export const displayMarketCrate = container({
  id: 'display_market_crate',
  name: 'Market Display Crate',
  plan: { x: 7, z: 5 },
  mass: 2.5, breaks: { blast: 1, heavy: false, bladeHits: 3 },
  shell(g) {
    // Corner posts, a low front and stepped ends, so the goods face the customer.
    g.box(0, 0, 0, 6, 0, 4, (x, _y, z) => (x === 0 || x === 6 || z === 0 || z === 4 ? C.TIMBER : x % 2 ? C.OAK : C.PLANK));
    for (const x of [0, 6]) g.box(x, 1, 0, x, 3, 0, C.TIMBER).box(x, 1, 4, x, 1, 4, C.TIMBER).box(x, 1, 1, x, 2, 1, C.PLANK).box(x, 1, 2, x, 2, 2, C.OAK).box(x, 1, 3, x, 1, 3, C.PLANK);
    g.box(1, 1, 0, 5, 3, 0, (_x, y) => (y % 2 ? C.PLANK : C.OAK));
    g.box(1, 1, 4, 5, 1, 4, C.PALE_WOOD);
    // Price slip and iron corner nails.
    g.face(3, 1, 4, '+z', C.PARCHMENT);
    for (const x of [0, 6]) g.face(x, 1, 4, '+z', C.IRON).face(x, 0, 4, '+z', C.IRON_DARK);
  },
  stock: {
    empty: { y: 4, fill: (g) => { g.set(2, 1, 2, C.STRAW).set(4, 1, 1, C.STRAW_DARK).set(4, 1, 3, C.STRAW); } },
    grain: {
      y: 5, fill(g) {
        pour(g, tiers(1, (x, z) => (z <= 2 && x >= 2 && x <= 4 ? 1 : 0)), grain);
      },
    },
    apples: { y: 5, fill(g) { const c = tiers(1, (x, z) => (z === 1 && x % 2 === 0 ? 1 : 0)); pour(g, c, apple); stems(g, c); } },
    iron_ore: { y: 5, fill(g) { const c = tiers(1, (x, z) => (hash(x, 0, z, 44) < 0.42 && z < 3 ? 1 : 0)).map(([x, z, y0, top]): Column => [x, z, y0, Math.min(4, top)]); pour(g, c, ore); veins(g, c); } },
    wine_jars: {
      y: 5, fill(g) {
        // Two big jars bedded in straw behind a little celadon one.
        g.box(1, 1, 1, 5, 1, 3, (x, _y, z) => ((x + z) % 2 ? C.STRAW : C.STRAW_DARK));
        jar(g, 1, 2, 1, 2, 2, C.CLAY);
        jar(g, 4, 2, 1, 2, 2, C.CLAY_DARK);
        jar(g, 3, 2, 3, 1, 1, C.CELADON);
        g.set(1, 2, 3, C.STRAW).set(5, 2, 3, C.STRAW_DARK);
      },
    },
    silk_bolts: {
      y: 5, fill(g) {
        // Bolts lying front to back, their rolled ends to the customer, stacked in two rows.
        const bolt = (x: number, y: number, z1: number, i: number): void => {
          g.box(x, y, 1, x, y, z1, SILKS[i % SILKS.length]);
          if ((x + y) % 2) g.face(x, y, z1, '+z', C.LINEN);
        };
        for (let x = 1; x <= 5; x++) bolt(x, 1, 3, x + 1);
        for (let x = 1; x <= 5; x++) bolt(x, 2, 3, x + 3);
        for (let x = 1; x <= 5; x++) bolt(x, 3, 2, x);
        for (const x of [2, 4]) bolt(x, 4, 1, x + 2);
      },
    },
  },
});

// ============================================================================ display_open_barrel

const MOUTH: readonly (readonly [number, number])[] = [1, 2, 3].flatMap((z) => [1, 2, 3].map((x) => [x, z] as const));
const inBarrel = (base: number, heap: (x: number, z: number) => number): Column[] => MOUTH.map(([x, z]) => [x, z, 1, base + heap(x, z)]);
const middle = (x: number, z: number): number => (x === 2 && z === 2 ? 2 : x === 2 || z === 2 ? 1 : 0);

export const displayOpenBarrel = container({
  id: 'display_open_barrel',
  name: 'Open Display Barrel',
  plan: { x: 5, z: 5 },
  mass: 2.5, breaks: { blast: 1, heavy: true, bladeHits: 0 },
  shell(g) {
    g.disc(0, 0, 0, 4, 5, (x, y, z) => (y === 1 || y === 3 ? C.IRON : (x + z) % 2 ? C.WALNUT : C.OAK));
    for (const [x, z] of MOUTH) for (let y = 1; y <= 4; y++) g.clear(x, y, z);
    // Pale cut ends of the staves round the mouth.
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) if (g.has(x, 4, z)) g.face(x, 4, z, '+y', (x + z) % 2 ? C.END_GRAIN : C.PALE_WOOD);
    for (const [x, z] of MOUTH) g.face(x, 0, z, '+y', C.EBONY);
    g.face(2, 2, 4, '+z', C.PARCHMENT);
  },
  stock: {
    empty: { y: 5, fill: () => {} },
    grain: { y: 7, fill(g) { pour(g, inBarrel(4, middle), grain); } },
    apples: { y: 7, fill(g) { const c = inBarrel(4, middle); pour(g, c, apple); stems(g, c); } },
    iron_ore: { y: 7, fill(g) { const c = inBarrel(4, (x, z) => (x === 1 && z === 1 ? 2 : (x + z) % 2 ? 1 : 0)); pour(g, c, ore); veins(g, c); } },
    wine_jars: {
      y: 8, fill(g) {
        g.box(1, 1, 1, 3, 3, 3, (x, _y, z) => ((x + z) % 2 ? C.STRAW : C.STRAW_DARK));
        jar(g, 1, 4, 1, 2, 3, C.CLAY);
        jar(g, 3, 4, 3, 1, 2, C.CELADON);
        g.set(3, 4, 1, C.STRAW).set(1, 4, 3, C.STRAW_DARK);
      },
    },
    silk_bolts: {
      y: 8, fill(g) {
        // Rolls standing on end at different heights, pale paper cores showing.
        MOUTH.forEach(([x, z], i) => {
          const top = [7, 6, 7, 5, 6, 5, 4, 5, 4][i];
          g.box(x, 1, z, x, top, z, SILKS[(i * 2 + (i > 4 ? 1 : 0)) % SILKS.length]).face(x, top, z, '+y', C.LINEN);
        });
      },
    },
  },
});

// ============================================================================ display_grain_sack

export const displayGrainSack = container({
  id: 'display_grain_sack',
  name: 'Open Grain Sack',
  plan: { x: 5, z: 5 },
  mass: 2, breaks: { blast: 1, heavy: false, bladeHits: 2 },
  shell(g, good) {
    const cloth: Paint = (x, y, z) => (hash(x, y, z, 12) < 0.3 ? 0x9c8456 : 0x8e774b);
    const full = good !== 'empty', h = full ? 3 : 1;
    g.disc(0, 0, 0, h - 1, 5, cloth);
    if (full) {
      for (const [x, z] of MOUTH) for (let y = 1; y < h; y++) g.clear(x, y, z);
      // The mouth is rolled down into a thick pale collar.
      for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) if (g.has(x, 2, z)) g.set(x, 2, z, (x + z) % 2 ? 0xd2bd8a : 0xc4ad78);
      // A merchant's red stamp.
      g.face(2, 1, 4, '+z', C.LACQUER).face(2, 0, 4, '+z', C.LACQUER_DEEP);
    } else {
      // Slumped and empty: a crumpled ring of cloth round a dark mouth.
      g.plan(1, 0, 0, ['.aa..', 'a.bba', 'ab..a', 'a...b', '.bab.'], { a: 0xc4ad78, b: 0x8e774b });
      for (const [x, z] of MOUTH) if (!g.has(x, 1, z)) g.face(x, 0, z, '+y', 0x5c4d33);
      g.set(1, 2, 0, 0xd2bd8a).set(2, 2, 0, 0xc4ad78).set(0, 2, 1, 0xc4ad78);
    }
  },
  stock: {
    empty: { y: 3, fill: () => {} },
    grain: { y: 5, fill(g) { pour(g, inBarrel(2, middle), grain); } },
    apples: { y: 5, fill(g) { const c = inBarrel(2, middle); pour(g, c, apple); stems(g, c); } },
    iron_ore: { y: 5, fill(g) { const c = inBarrel(2, (x, z) => (x === 3 && z === 1 ? 2 : (x + z) % 2 ? 1 : 0)); pour(g, c, ore); veins(g, c); } },
    wine_jars: {
      y: 6, fill(g) {
        g.box(1, 1, 1, 3, 1, 3, C.STRAW_DARK);
        jar(g, 1, 2, 1, 2, 3, C.CLAY_DARK);
        jar(g, 3, 2, 3, 1, 2, C.CLAY);
        g.set(3, 2, 1, C.STRAW).set(3, 2, 2, C.STRAW_DARK).set(1, 2, 3, C.STRAW).set(2, 2, 3, C.STRAW_DARK);
      },
    },
    silk_bolts: {
      y: 6, fill(g) {
        MOUTH.forEach(([x, z], i) => {
          const top = [5, 5, 4, 4, 5, 3, 3, 2, 3][i];
          g.box(x, 1, z, x, top, z, SILKS[(i * 2 + (i > 4 ? 1 : 0)) % SILKS.length]).face(x, top, z, '+y', C.LINEN);
        });
      },
    },
  },
});

export const CARGO_PROPS: readonly MicroPropDef[] = [displayMarketCrate, displayOpenBarrel, displayGrainSack];
