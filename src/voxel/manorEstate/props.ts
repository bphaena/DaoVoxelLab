/**
 * Six quarter-scale pieces the shared catalog has no stand-in for. Pure data.
 *
 * | Prop             | Size (cells) | Solid | Glows        | Notes                                        |
 * | canopy_bed       | 12 15 12     | yes   |              | head to the back wall, open at the foot      |
 * | bunk_bed         | 10 13 5      | yes   |              | two berths, ladder on the front right        |
 * | kitchen_range    | 16 9 7       | yes   | three stoves | backs onto a wall                            |
 * | armor_stand      | 7 9 5        | yes   |              |                                              |
 * | guardian_lion    | 8 11 9       | yes   |              | variant `cub`: the one with a cub at its paw |
 * | koi_lotus_bed    | 15 6 11      | no    |              | stands on a pond bed one voxel under water   |
 */
import * as C from '../props/palette';
import { defineProp, glow, hash, type MicroGrid, type MicroPropDef, type Paint } from '../props/schema';

const JADE_SILK = 0x4f9c86;
const JADE_SILK_DEEP = 0x35766a;
const INDIGO = 0x3d5f96;
const INDIGO_LIGHT = 0x5a80b8;
const KILN = 0x9a4f38;
const KILN_DARK = 0x7f3f2e;
const PAD = 0x4f8a4a;
const PAD_LIGHT = 0x6fa658;
const KOI = 0xf07a2c;
/** Stove mouths: a cooking fire, softer than the forge. */
const STOVE = glow(0xff8a34, 0.7);

export const canopyBed = defineProp({
  id: 'canopy_bed',
  name: 'Master Canopy Bed',
  category: 'home',
  dims: { x: 12, y: 15, z: 12 },
  build(g) {
    // Plinth with a lacquer face, then the mattress.
    g.box(0, 0, 0, 11, 1, 11, C.TIMBER).box(1, 2, 1, 10, 2, 10, C.LINEN);
    for (let x = 1; x <= 10; x++) g.face(x, 1, 11, '+z', x % 3 === 2 ? C.GOLD : C.LACQUER);
    for (let z = 1; z <= 10; z++) g.face(0, 1, z, '-x', z % 3 === 2 ? C.GOLD : C.LACQUER).face(11, 1, z, '+x', z % 3 === 2 ? C.GOLD : C.LACQUER);
    // Pillows at the head; a jade quilt with a gold hem, turned down.
    g.box(2, 3, 1, 4, 3, 2, C.PORCELAIN).box(7, 3, 1, 9, 3, 2, C.PORCELAIN);
    for (const x of [2, 4, 7, 9]) g.face(x, 3, 2, '+z', C.JADE);
    g.box(1, 3, 4, 10, 3, 10, (x, _y, z) => (z === 4 ? C.LINEN : z === 9 ? C.GOLD : (x + z) % 4 === 0 ? JADE_SILK_DEEP : JADE_SILK));
    g.box(1, 2, 11, 10, 2, 11, C.WALNUT);
    // Headboard: a carved panel round a pale moon.
    g.box(1, 2, 0, 10, 12, 0, C.WALNUT);
    g.box(1, 7, 0, 10, 7, 0, C.TIMBER);
    for (let y = 3; y <= 11; y++) for (let x = 1; x <= 10; x++) {
      const d = Math.hypot(x - 5.5, y - 7.5);
      g.face(x, y, 0, '+z', d < 2.3 ? C.PARCHMENT : d < 3.4 ? C.GOLD : C.LACQUER_DEEP);
    }
    for (const [x, y] of [[4, 7], [5, 7], [5, 8], [6, 7], [7, 7], [6, 6]]) g.face(x, y, 0, '+z', C.JADE);
    // Posts, rails and the tester.
    for (const x of [0, 11]) for (const z of [0, 11]) g.box(x, 2, z, x, 13, z, C.LACQUER).set(x, 12, z, C.GOLD);
    g.box(0, 13, 0, 11, 13, 11, C.TIMBER);
    for (let t = 1; t <= 10; t++) {
      g.set(t, 12, 11, t % 2 ? C.SILK_RED : C.GOLD).set(0, 12, t, t % 2 ? C.SILK_RED : C.GOLD).set(11, 12, t, t % 2 ? C.SILK_RED : C.GOLD);
    }
    g.box(1, 14, 1, 10, 14, 10, C.LACQUER);
    for (const x of [0, 11]) for (const z of [0, 11]) g.set(x, 14, z, C.GOLD);
    // Curtains gathered at the posts.
    for (const x of [0, 11]) {
      g.box(x, 3, 1, x, 11, 1, C.LINEN).box(x, 8, 2, x, 11, 2, C.LINEN).box(x, 10, 3, x, 11, 4, C.LINEN);
      g.box(x, 3, 10, x, 11, 10, C.LINEN).box(x, 8, 9, x, 11, 9, C.LINEN).box(x, 10, 7, x, 11, 8, C.LINEN);
      for (const z of [1, 10]) g.set(x, 6, z, C.GOLD);
    }
  },
});

export const bunkBed = defineProp({
  id: 'bunk_bed',
  name: 'Steward Bunk Bed',
  category: 'home',
  dims: { x: 10, y: 13, z: 5 },
  build(g) {
    for (const x of [0, 9]) for (const z of [0, 4]) g.box(x, 0, z, x, 12, z, C.TIMBER);
    const berth = (y: number, a: number, b: number): void => {
      g.box(1, y, 0, 8, y, 4, C.WALNUT).box(0, y, 1, 0, y, 3, C.WALNUT).box(9, y, 1, 9, y, 3, C.WALNUT);
      g.box(1, y + 1, 0, 8, y + 1, 4, C.LINEN);
      g.box(4, y + 1, 0, 8, y + 1, 4, a);
      for (let z = 0; z <= 4; z++) g.face(6, y + 1, z, '+y', b);
      g.face(6, y + 1, 4, '+z', b);
      g.box(1, y + 2, 1, 1, y + 2, 3, C.PORCELAIN);
    };
    berth(1, INDIGO, INDIGO_LIGHT);
    berth(7, C.LACQUER_DEEP, C.GOLD);
    // End boards and the guard rail of the upper berth.
    for (const x of [0, 9]) g.box(x, 9, 1, x, 11, 3, C.WALNUT).box(x, 3, 1, x, 4, 3, C.WALNUT);
    g.box(1, 10, 4, 6, 10, 4, C.OAK);
    g.set(3, 9, 4, C.OAK).set(6, 9, 4, C.OAK);
    // Ladder rungs between the right post and a slim stile.
    g.box(7, 0, 4, 7, 10, 4, C.OAK);
    for (const y of [3, 5]) g.set(8, y, 4, C.END_GRAIN);
  },
});

const brick: Paint = (x, y, z) => ((x + z + (y % 2) * 2) % 4 === 0 ? KILN_DARK : KILN);

export const kitchenRange = defineProp({
  id: 'kitchen_range',
  name: 'Kitchen Range',
  category: 'tavern',
  dims: { x: 16, y: 9, z: 7 },
  emissive: true,
  build(g) {
    g.box(0, 0, 0, 15, 2, 6, brick).box(0, 3, 0, 15, 3, 6, C.STONE_LIGHT);
    for (let x = 0; x < 16; x++) g.face(x, 3, 6, '+z', C.STONE);
    // Three stove mouths, each a fire set back behind an iron lip.
    for (const x of [2, 7, 12]) {
      for (const dx of [0, 1]) for (const y of [0, 1]) g.clear(x + dx, y, 6).set(x + dx, y, 5, y ? C.IRON_DARK : STOVE);
      g.face(x, 2, 6, '+z', C.IRON_DARK).face(x + 1, 2, 6, '+z', C.IRON_DARK);
    }
    // Split wood between the mouths.
    for (const x of [5, 10]) g.face(x, 0, 6, '+z', C.END_GRAIN).face(x, 1, 6, '+z', C.BARK);
    // Left: a wok of greens. Middle: a tall bamboo steamer. Right: a lidded rice pot.
    g.box(1, 4, 2, 4, 4, 5, C.IRON_DARK);
    for (const x of [2, 3]) for (const z of [3, 4]) g.face(x, 4, z, '+y', x + z === 6 ? C.CRUST : C.JADE);
    g.set(0, 4, 4, C.OAK);
    g.disc(6, 2, 4, 6, 4, (_x, y) => (y === 5 ? C.STRAW_DARK : C.STRAW)).box(7, 7, 3, 8, 7, 4, C.STRAW_DARK);
    g.disc(11, 2, 4, 5, 4, C.CLAY).box(12, 6, 3, 13, 6, 4, C.OAK);
    // Tiled back with a rail of ladles.
    g.box(0, 4, 0, 15, 7, 0, (x, y) => ((x + y) % 2 ? C.CELADON : C.PORCELAIN)).box(0, 8, 0, 15, 8, 0, C.TIMBER);
    g.box(0, 7, 1, 15, 7, 1, C.TIMBER);
    for (const [x, tone] of [[1, C.IRON], [4, C.BRASS], [10, C.IRON], [14, C.BRASS]]) g.box(x, 5, 1, x, 6, 1, tone);
    // Salt jars at the cook's hand.
    g.set(15, 4, 2, C.PORCELAIN).set(15, 4, 4, C.COBALT);
  },
});

export const armorStand = defineProp({
  id: 'armor_stand',
  name: 'Lamellar Armor Stand',
  category: 'craft',
  dims: { x: 7, y: 9, z: 5 },
  build(g) {
    g.box(1, 0, 1, 5, 0, 3, C.TIMBER).box(3, 1, 2, 3, 6, 2, C.TIMBER);
    for (const x of [0, 6]) g.box(x, 0, 2, x, 0, 2, C.TIMBER);
    // Skirt plates, belt, breastplate, pauldrons.
    g.box(1, 1, 1, 5, 2, 3, (x, y) => ((x + y) % 2 ? C.LACQUER : C.LACQUER_DEEP));
    g.box(1, 3, 1, 5, 3, 3, C.GOLD);
    g.box(1, 4, 1, 5, 5, 3, (x, y) => ((x + y) % 2 ? C.IRON_LIGHT : C.IRON));
    g.face(3, 4, 3, '+z', C.GOLD_LIGHT).face(3, 5, 3, '+z', C.JADE);
    for (const x of [0, 6]) g.box(x, 4, 1, x, 5, 3, C.LACQUER).face(x, 5, 2, '+y', C.GOLD);
    // Helmet with a red plume and cheek guards.
    g.box(2, 6, 1, 4, 7, 3, C.IRON_LIGHT).face(3, 6, 3, '+z', C.INK);
    for (const x of [2, 4]) g.face(x, 6, 3, '+z', C.IRON_DARK);
    for (let x = 2; x <= 4; x++) g.face(x, 7, 3, '+z', C.GOLD);
    g.set(3, 8, 2, C.SILK_RED).set(3, 8, 1, C.SILK_RED).box(3, 6, 0, 3, 8, 0, C.SILK_RED);
    g.set(3, 0, 4, C.TIMBER);
  },
});

const pale: Paint = (x, y, z) => (hash(x, y, z, 41) < 0.14 ? C.STONE : C.STONE_LIGHT);

/** Seated lion, head turned to the street. `paw`: what its raised forepaw rests on. */
function lion(g: MicroGrid, paw: 'ball' | 'cub'): void {
  g.box(0, 0, 0, 7, 0, 8, C.STONE_DARK);
  // Haunches, sloping back, chest.
  g.box(1, 1, 1, 6, 3, 4, pale).box(2, 4, 1, 5, 5, 4, pale).box(2, 1, 4, 5, 6, 5, pale);
  for (const x of [1, 6]) g.set(x, 1, 5, C.STONE_LIGHT);
  // Forelegs: one planted, one raised.
  g.box(1, 1, 6, 2, 4, 6, pale).box(1, 1, 7, 2, 1, 7, C.STONE_LIGHT);
  g.box(5, 3, 6, 6, 4, 6, pale).box(5, 3, 7, 6, 3, 7, C.STONE_LIGHT);
  if (paw === 'ball') {
    g.box(5, 1, 6, 6, 2, 7, C.VERDIGRIS).face(5, 2, 7, '+z', C.GOLD).face(6, 1, 7, '+z', C.GOLD);
  } else {
    g.box(4, 1, 7, 6, 2, 8, C.STONE_LIGHT).box(5, 1, 6, 6, 2, 6, C.STONE);
    for (const x of [4, 6]) g.set(x, 3, 8, C.STONE).face(x, 2, 8, '+z', C.INK);
    g.face(5, 1, 8, '+z', C.STONE_DARK);
  }
  // Mane of curls round a broad face.
  g.box(1, 5, 3, 6, 9, 5, (x, y, z) => ((hash(x, y, z, 7) < 0.3 ? C.STONE_DARK : C.STONE)));
  g.box(2, 10, 3, 5, 10, 5, C.STONE);
  for (const x of [1, 6]) g.set(x, 10, 5, C.STONE_LIGHT);
  g.box(2, 6, 6, 5, 9, 6, C.STONE_LIGHT).box(2, 6, 7, 5, 7, 7, C.STONE_LIGHT);
  for (const x of [2, 5]) g.face(x, 8, 6, '+z', C.INK).set(x, 9, 7, C.STONE);
  for (const x of [3, 4]) g.face(x, 9, 6, '+z', C.STONE);
  for (let x = 2; x <= 5; x++) g.face(x, 6, 7, '+z', x === 2 || x === 5 ? C.STONE_LIGHT : C.STONE_DARK);
  g.face(3, 7, 7, '+z', C.STONE_DARK).face(4, 7, 7, '+z', C.STONE_DARK);
  // Collar with a bell; the tail curls up the back.
  for (let x = 2; x <= 5; x++) g.face(x, 5, 5, '+z', C.LACQUER);
  g.box(3, 5, 6, 4, 5, 6, C.GOLD);
  g.box(3, 4, 0, 4, 7, 0, C.STONE).box(3, 1, 0, 4, 3, 0, C.STONE_LIGHT).box(3, 7, 1, 4, 7, 1, C.STONE).box(3, 6, 1, 4, 6, 2, C.STONE);
}

export const guardianLion = defineProp({
  id: 'guardian_lion',
  name: 'Guardian Lion',
  category: 'civic',
  dims: { x: 8, y: 11, z: 9 },
  build: (g) => lion(g, 'ball'),
  variants: { cub: { dims: { x: 8, y: 11, z: 9 }, build: (g) => lion(g, 'cub') } },
});

export const koiLotusBed = defineProp({
  id: 'koi_lotus_bed',
  name: 'Lotus and Koi',
  category: 'loose',
  dims: { x: 15, y: 6, z: 11 },
  solid: false,
  build(g) {
    // Pads float at the surface on stems from the pond bed.
    const pad = (x: number, z: number, d: number, notch: number): void => {
      g.disc(x, z, 4, 4, d, (px, _y, pz) => ((px + pz) % 3 === 0 ? PAD_LIGHT : PAD));
      const m = d >> 1;
      g.box(x + m, 0, z + m, x + m, 3, z + m, C.JADE_DARK);
      if (d > 2) g.clear(notch ? x + d - 1 : x, 4, z + m);
    };
    pad(0, 0, 4, 1);
    pad(10, 1, 5, 0);
    pad(5, 7, 4, 1);
    pad(0, 7, 3, 1);
    pad(12, 8, 3, 0);
    // One open flower, one bud.
    g.box(12, 5, 3, 12, 5, 3, C.GOLD_LIGHT);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.set(12 + dx, 5, 3 + dz, C.BLOSSOM_LIGHT);
    g.set(1, 5, 1, C.BLOSSOM_DEEP).set(7, 5, 9, C.BLOSSOM_LIGHT);
    // Koi near the surface, each over a tuft of weed.
    const koi = (x: number, z: number, dx: number, dz: number, a: number, b: number): void => {
      for (let i = 0; i < 4; i++) g.set(x + dx * i, 3, z + dz * i, i % 2 ? b : a);
      g.box(x + dx, 0, z + dz, x + dx, 2, z + dz, C.JADE_DARK);
    };
    koi(5, 2, 1, 0, KOI, C.PORCELAIN);
    koi(4, 5, 1, 0, C.PORCELAIN, C.SILK_RED);
    koi(10, 7, 0, 1, KOI, KOI);
  },
});

export const MANOR_PROPS: readonly MicroPropDef[] = [canopyBed, bunkBed, kitchenRange, armorStand, guardianLion, koiLotusBed];
