/**
 * Six quarter-scale pieces of the mail service. Pure data.
 *
 * | Prop                   | Size (cells) | Solid | Glows      | Notes                                            |
 * | town_mailbox_post      | 6 12 4       | yes   |            | street box: slot and letter badge to the front    |
 * | manor_letter_box       | 6 8 6        | yes   |            | variants `empty` (as drawn) and `has_mail`        |
 * | parcel_sorting_rack    | 12 13 4      | yes   |            | backs onto a wall                                 |
 * | wax_seal_writing_desk  | 11 9 7       | yes   | one flame  | the writer sits at the front                      |
 * | tied_mailbag_stack     | 7 6 6        | yes   |            | movable: kicked, blown about, cut open            |
 * | wooden_pigeon_coop     | 12 13 6      | yes   |            | four nest holes, three of them lived in           |
 */
import * as C from '../props/palette';
import { defineProp, glow, hash, type MicroGrid, type MicroPropDef, type Paint } from '../props/schema';

const SACK = 0xb79a66;
const SACK_LIGHT = 0xcdb27c;
const SACK_DARK = 0x8c7448;
const PIGEON = 0x8f9aa8;
const PIGEON_DARK = 0x5d6878;
const SHEEN = 0x4f8f7c;
const BILL = 0x3d424c;
const WAX = 0xc62a24;
/** A wax candle: one small flame, dimmer than a lantern. */
const WICK = glow(0xffc45a, 1.1);

const tiles: Paint = (x, _y, z) => ((x + z) % 2 ? C.SLATE : C.SLATE_DARK);

export const townMailbox = defineProp({
  id: 'town_mailbox_post',
  name: 'Town Mailbox',
  category: 'civic',
  dims: { x: 6, y: 12, z: 4 },
  build(g) {
    // Stone foot, timber post with two braces.
    g.box(1, 0, 0, 4, 0, 3, C.STONE).box(2, 1, 1, 3, 3, 2, C.TIMBER).set(1, 3, 1, C.WALNUT).set(4, 3, 1, C.WALNUT);
    // Lacquer box with dark corners.
    g.box(1, 4, 0, 4, 8, 3, C.LACQUER);
    for (const x of [1, 4]) for (const z of [0, 3]) g.box(x, 4, z, x, 8, z, C.LACQUER_DEEP);
    for (const y of [5, 7]) for (const z of [1, 2]) g.face(1, y, z, '-x', C.GOLD).face(4, y, z, '+x', C.GOLD);
    // Front: brass-lipped slot over a sealed letter.
    g.mural(3, 1, 4, ['gggg', 'giig', 'pppp', 'pwwp', 'pppp'], { g: C.GOLD, i: C.INK, p: C.PARCHMENT, w: WAX });
    // A tiled roof of its own.
    g.box(0, 9, 0, 5, 9, 3, tiles).box(0, 10, 1, 5, 10, 2, C.SLATE_DARK);
    for (const x of [0, 5]) g.set(x, 10, 1, C.GOLD).set(x, 10, 2, C.GOLD);
    g.box(2, 11, 1, 3, 11, 2, C.GOLD);
  },
});

/** The manor's box on its post. With mail the flag stands up, the door hangs open and letters stick out. */
function letterBox(g: MicroGrid, mail: boolean): void {
  g.box(0, 0, 0, 5, 0, 5, C.STONE).box(1, 1, 1, 4, 1, 4, C.STONE_LIGHT).box(2, 1, 2, 3, 2, 3, C.WALNUT);
  // A long case with a barrel top, jade lacquer on dark timber, a gilt rim at the front.
  g.box(1, 3, 0, 4, 3, 4, C.TIMBER).box(1, 4, 0, 4, 5, 4, C.JADE_DARK).box(1, 6, 0, 4, 6, 4, C.JADE).box(2, 7, 0, 3, 7, 4, C.JADE);
  for (const x of [1, 4]) for (const z of [1, 3]) g.face(x, 5, z, x === 1 ? '-x' : '+x', C.GOLD);
  for (const x of [1, 4]) g.face(x, 6, 4, '+z', C.GOLD).face(x + (x === 1 ? 1 : -1), 7, 4, '+z', C.GOLD);
  g.box(2, 7, 1, 3, 7, 1, C.GOLD);
  if (!mail) {
    // Door shut, sealed with a gilt clasp. The flag lies back along the side.
    g.face(2, 4, 4, '+z', C.GOLD).face(3, 4, 4, '+z', C.GOLD);
    g.box(5, 4, 0, 5, 4, 2, C.LACQUER_DEEP).set(5, 4, 3, C.TIMBER);
  } else {
    // Door dropped open in front, dark mouth stuffed with sealed letters.
    g.box(1, 3, 5, 4, 3, 5, C.JADE);
    for (const x of [1, 2, 3, 4]) for (const y of [4, 5]) g.face(x, y, 4, '+z', C.INK);
    g.box(1, 4, 5, 3, 4, 5, C.PARCHMENT).face(2, 4, 5, '+z', WAX).box(3, 5, 5, 4, 5, 5, C.PORCELAIN).face(3, 5, 5, '+z', WAX).set(4, 4, 5, C.LINEN);
    // Flag up, red against the sky.
    g.box(5, 4, 3, 5, 6, 3, C.TIMBER).box(5, 7, 1, 5, 9, 3, C.SILK_RED);
  }
}

export const manorLetterBox = defineProp({
  id: 'manor_letter_box',
  name: 'Manor Letter Box',
  category: 'home',
  dims: { x: 6, y: 8, z: 6 },
  build: (g) => letterBox(g, false),
  variants: {
    empty: { dims: { x: 6, y: 8, z: 6 }, build: (g) => letterBox(g, false) },
    has_mail: { dims: { x: 6, y: 10, z: 6 }, build: (g) => letterBox(g, true) },
  },
});

/** Inner columns and rows of the rack's pigeonholes: [first, last] cell. */
const COLS = [[1, 3], [5, 6], [8, 10]] as const;
const ROWS = [[1, 3], [5, 6], [8, 9]] as const;
export const parcelSortingRack = defineProp({
  id: 'parcel_sorting_rack',
  name: 'Parcel Sorting Rack',
  category: 'civic',
  dims: { x: 12, y: 13, z: 4 },
  build(g) {
    // Case: back board, uprights, shelves with brass-numbered lips.
    g.box(0, 0, 0, 11, 10, 0, C.WALNUT);
    for (const x of [0, 4, 7, 11]) g.box(x, 0, 1, x, 10, 3, C.TIMBER);
    for (const y of [0, 4, 7, 10]) g.box(0, y, 1, 11, y, 3, C.TIMBER);
    for (const y of [4, 7, 10]) for (const [a, b] of COLS) g.face((a + b) >> 1, y, 3, '+z', C.GOLD);
    // Bottom bins: corded parcels. Above: letters on edge and scroll ends, a few holes half empty.
    const parcel = (x0: number, y0: number, x1: number, y1: number, paper: number, cord: number): void => {
      g.box(x0, y0, 1, x1, y1, 2, paper);
      const mid = (x0 + x1) >> 1;
      for (let y = y0; y <= y1; y++) g.face(mid, y, 2, '+z', cord);
      for (let x = x0; x <= x1; x++) g.face(x, y0 + ((y1 - y0) >> 1), 2, '+z', cord);
    };
    parcel(1, 1, 3, 2, C.PARCHMENT_SHADE, WAX);
    parcel(1, 3, 2, 3, C.LINEN, C.COBALT);
    parcel(5, 1, 6, 3, C.BURLAP, C.EBONY);
    parcel(8, 1, 10, 3, C.PARCHMENT, C.JADE_DARK);
    ROWS.slice(1).forEach(([y0, y1], r) => COLS.forEach(([a, b], c) => {
      for (let x = a; x <= b; x++) {
        const h = hash(x, r, c, 5);
        if (h < 0.14) continue;
        const top = h > 0.55 ? y1 : y0, tone = [C.PARCHMENT, C.PORCELAIN, C.LINEN, C.PARCHMENT_SHADE][Math.floor(h * 97) % 4];
        g.box(x, y0, 1, x, top, 2, tone);
        if (h > 0.4) g.face(x, y0, 2, '+z', h > 0.8 ? C.COBALT : WAX);
      }
    }));
    // On top: two bundles and a rolled map.
    g.box(1, 11, 1, 4, 12, 2, C.BURLAP);
    for (const x of [1, 2, 3, 4]) g.face(x, 11, 2, '+z', x === 2 ? C.LACQUER : C.BURLAP);
    g.face(2, 12, 2, '+z', C.LACQUER).face(2, 12, 1, '+y', C.LACQUER).face(2, 12, 2, '+y', C.LACQUER);
    g.box(6, 11, 2, 10, 11, 2, C.PARCHMENT).set(6, 11, 2, C.LACQUER).set(10, 11, 2, C.LACQUER);
    g.box(7, 11, 1, 9, 11, 1, C.LINEN);
  },
});

export const waxSealDesk = defineProp({
  id: 'wax_seal_writing_desk',
  name: 'Wax-Seal Writing Desk',
  category: 'civic',
  dims: { x: 11, y: 9, z: 7 },
  emissive: true,
  build(g) {
    // Two drawer pedestals under a broad top, open for the knees.
    for (const x0 of [0, 8]) {
      g.box(x0, 0, 0, x0 + 2, 2, 5, C.WALNUT);
      for (const y of [0, 2]) { for (let x = x0; x <= x0 + 2; x++) g.face(x, y, 5, '+z', C.TIMBER); g.face(x0 + 1, y, 5, '+z', C.GOLD); }
    }
    g.box(3, 1, 0, 7, 2, 0, C.TIMBER).box(0, 3, 0, 10, 3, 6, C.WALNUT);
    for (let x = 0; x <= 10; x++) g.face(x, 3, 6, '+z', C.LACQUER);
    for (const x of [0, 10]) g.face(x, 3, 6, '+z', C.GOLD).face(x, 3, 6, '+y', C.GOLD);
    // Red writing cloth with a letter on it, freshly sealed.
    for (let x = 3; x <= 7; x++) for (let z = 3; z <= 6; z++) g.face(x, 3, z, '+y', C.SILK_DEEP);
    for (let x = 4; x <= 6; x++) for (let z = 3; z <= 5; z++) g.face(x, 3, z, '+y', x === 5 && z === 4 ? WAX : z === 3 ? C.PARCHMENT_SHADE : C.PARCHMENT);
    // Gallery of pigeonholes along the back.
    g.box(0, 4, 0, 10, 7, 0, C.WALNUT).box(0, 7, 1, 10, 7, 1, C.TIMBER).box(0, 4, 1, 10, 5, 1, C.TIMBER);
    for (const x of [0, 3, 7, 10]) g.box(x, 4, 1, x, 7, 1, C.TIMBER);
    for (const [x, tone] of [[1, C.PARCHMENT], [2, C.PORCELAIN], [4, C.PARCHMENT_SHADE], [6, C.LINEN], [8, C.PORCELAIN], [9, C.PARCHMENT]] as const) g.set(x, 6, 1, tone).face(x, 5, 1, '+z', x % 2 ? C.GOLD : C.TIMBER);
    // Wax sticks and the great brass seal on the right, a brush pot on the gallery.
    g.box(8, 4, 3, 9, 4, 4, C.BRASS).box(8, 5, 3, 9, 5, 4, C.GOLD).face(8, 4, 4, '+z', WAX).face(9, 4, 4, '+z', WAX);
    g.set(9, 4, 6, WAX);
    g.set(9, 8, 1, C.CELADON).set(8, 8, 1, C.INK);
    // Candle in its dish on the left, with an inkstone.
    g.box(0, 4, 3, 2, 4, 4, C.BRASS).set(1, 5, 3, C.LINEN).set(1, 6, 3, C.LINEN).set(1, 7, 3, WICK);
    g.set(1, 4, 6, C.STONE_DARK).face(1, 4, 6, '+y', C.INK);
  },
});

/** One sack: a plump bag `w` wide, tied at the neck. */
function sack(g: MicroGrid, x0: number, y0: number, z0: number, seed: number): void {
  const cloth: Paint = (x, y, z) => { const h = hash(x, y, z, seed); return h < 0.18 ? SACK_DARK : h > 0.72 ? SACK_LIGHT : SACK; };
  g.box(x0, y0, z0, x0 + 2, y0 + 1, z0 + 2, cloth);
  g.set(x0 + 1, y0 + 2, z0 + 1, C.LACQUER);
}
export const mailbagStack = defineProp({
  id: 'tied_mailbag_stack',
  name: 'Tied Mailbags',
  category: 'loose',
  dims: { x: 7, y: 6, z: 6 },
  // As heavy as a full barrel; it flies, and one Heavy or three cuts open it.
  movable: { mass: 2.5, breaks: { blast: 1, heavy: true, bladeHits: 3 } },
  build(g) {
    sack(g, 0, 0, 0, 1);
    sack(g, 4, 0, 1, 2);
    sack(g, 0, 0, 3, 3);
    g.box(3, 0, 1, 3, 1, 4, SACK_DARK);
    // The one on top leans back, its neck gathered over a red cord.
    g.box(2, 2, 1, 5, 3, 3, (x, y, z) => (hash(x, y, z, 9) < 0.2 ? SACK_DARK : hash(x, y, z, 9) > 0.7 ? SACK_LIGHT : SACK));
    g.box(3, 4, 2, 4, 4, 2, C.LACQUER).box(3, 5, 2, 4, 5, 2, SACK_LIGHT);
    // Post badge stencilled on the front, a letter slipped under the cord.
    g.face(3, 2, 3, '+z', C.PARCHMENT).face(4, 2, 3, '+z', C.PARCHMENT).face(3, 3, 3, '+z', WAX).face(4, 3, 3, '+z', WAX);
    // One letter did not go in.
    g.box(4, 0, 4, 6, 1, 4, C.PARCHMENT).face(5, 1, 4, '+z', WAX).face(4, 1, 4, '+z', C.PARCHMENT_SHADE).face(6, 1, 4, '+z', C.PARCHMENT_SHADE);
  },
});

export const pigeonCoop = defineProp({
  id: 'wooden_pigeon_coop',
  name: 'Wooden Pigeon Coop',
  category: 'craft',
  dims: { x: 12, y: 13, z: 6 },
  build(g) {
    for (const x of [1, 10]) for (const z of [0, 4]) g.box(x, 0, z, x, 1, z, C.TIMBER);
    // Boarded case with four wide nest holes, a landing board under each row.
    g.box(1, 2, 0, 10, 10, 4, (x, y) => (y === 2 || y === 6 || y === 10 || x === 1 || x === 10 ? C.TIMBER : C.PLANK));
    for (const y of [2, 6]) g.box(1, y, 5, 10, y, 5, C.OAK);
    const nest = (x: number, y: number, feathers: readonly [body: number, wing: number, head: number, bill: number] | null): void => {
      for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) { g.clear(x + dx, y + dy, 4).clear(x + dx, y + dy, 3); g.face(x + dx, y + dy, 2, '+z', C.INK); }
      g.box(x, y, 3, x + 2, y, 3, C.STRAW);
      if (!feathers) { g.set(x + 1, y, 4, C.STRAW_DARK).set(x + 1, y, 3, C.PORCELAIN); return; }
      // Breast between folded wings, head over it, a dark bill.
      const [body, wing, head, bill] = feathers;
      g.box(x, y, 4, x + 2, y, 4, wing).set(x + 1, y, 4, body).box(x, y + 1, 3, x + 2, y + 1, 3, wing).set(x + 1, y + 1, 4, head).set(x + 1, y + 1, 5, bill);
    };
    nest(2, 3, [C.PORCELAIN, C.LINEN, C.PORCELAIN, C.BLOSSOM_DEEP]);
    nest(7, 3, null);
    nest(2, 7, [SHEEN, PIGEON, PIGEON_DARK, BILL]);
    nest(7, 7, [SHEEN, PIGEON, PIGEON_DARK, BILL]);
    // Straw gable with a lacquer ridge.
    g.box(0, 11, 0, 11, 11, 5, (x, _y, z) => (hash(x, 0, z, 3) < 0.3 ? C.STRAW_DARK : C.STRAW)).box(0, 12, 1, 11, 12, 4, (x, _y, z) => (z === 2 || z === 3 ? C.LACQUER : x % 3 ? C.STRAW : C.STRAW_DARK));
  },
});

export const MAIL_PROPS: readonly MicroPropDef[] = [townMailbox, manorLetterBox, parcelSortingRack, waxSealDesk, mailbagStack, pigeonCoop];
