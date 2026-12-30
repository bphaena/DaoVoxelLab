/**
 * Mahjong for the Drunken Crane Inn: the table with its four stools, and the lacquered tile case
 * that lives beside it. Same grid, palette and rules as the rest of the micro-props.
 *
 * To put them in the game, add `...MAHJONG_PROPS` to PROPS in catalog/index.ts; placement, drawing
 * and shattering then work as for any other prop.
 */
import * as C from '../palette';
import { defineProp, hash, type MicroGrid, type MicroPropDef, type Paint } from '../schema';

// Bone tiles, two shades so neighbours stay apart, and the dyes of the engraving.
const BONE = 0xfff6df;
const BONE_SHADE = 0xe6d3a6;
const FELT = 0x2c7d58;
const FELT_WORN = 0x338a62;
const FELT_EDGE = 0x1d5a40;
const ROSEWOOD = 0x6e2a22;
const ROSEWOOD_LIGHT = 0x8c3a2c;
const ROSEWOOD_DARK = 0x46201c;

/** Table top 12 x 12, stools reaching out one seat further on every side. */
const LO = 2, HI = 13;
/** Height of the table top; everything on it stands one cell up. */
const TOP = 2;
/** The square of walls. Each is seven tiles long and butts against the next, like a pinwheel. */
const WALL_LO = 4, WALL_HI = 11;

/** Four copies of something, a quarter turn apart. */
const around = (put: (turn: (x: number, z: number) => [number, number], side: number) => void): void => {
  for (let side = 0; side < 4; side++) {
    put((x, z) => {
      let p: [number, number] = [x, z];
      for (let i = 0; i < side; i++) p = [15 - p[1], p[0]];
      return p;
    }, side);
  }
};

function tableAndStools(g: MicroGrid): void {
  const wood: Paint = (x, y, z) => (hash(x, y, z, 3) < 0.3 ? ROSEWOOD_LIGHT : ROSEWOOD);
  // Apron and top. The felt is let into the frame, a shade darker where it meets the wood.
  g.box(3, 1, 3, 12, 1, 12, ROSEWOOD_DARK);
  g.box(LO, TOP, LO, HI, TOP, HI, wood);
  g.box(3, TOP, 3, 12, TOP, 12, (x, y, z) => (x === 3 || x === 12 || z === 3 || z === 12 ? FELT_EDGE : hash(x, y, z, 5) < 0.3 ? FELT_WORN : FELT));
  around((turn) => {
    const at = (x: number, y: number, z: number, paint: Paint): void => { const [a, b] = turn(x, z); g.set(a, y, b, paint); };
    // A leg under each corner, and a brass bracket folded over it.
    at(3, 0, 3, ROSEWOOD_DARK);
    at(LO, TOP, LO, C.BRASS);
    at(LO + 1, TOP, LO, C.BRONZE_LIGHT);
    at(LO, TOP, LO + 1, C.BRONZE_LIGHT);
    // Stool: four short legs, a lacquer seat with a gold-stitched cushion, tucked one cell under the top.
    for (const [x, z] of [[6, 0], [9, 0], [6, 2], [9, 2]]) at(x, 0, z, ROSEWOOD_DARK);
    for (let x = 6; x <= 9; x++) for (let z = 0; z <= 2; z++) at(x, 1, z, x === 6 || x === 9 ? C.LACQUER_DEEP : C.LACQUER);
    for (const x of [7, 8]) { const [a, b] = turn(x, 1); g.face(a, 1, b, '+y', C.SILK_RED); }
  });
  // Gold fretwork on the frame, in the middle of each side.
  for (const i of [5, 7, 8, 10]) {
    g.face(i, TOP, HI, '+z', C.GOLD).face(i, TOP, LO, '-z', C.GOLD).face(HI, TOP, i, '+x', C.GOLD).face(LO, TOP, i, '-x', C.GOLD);
  }
}

/**
 * Discards on the felt, seen from above: each player's own short rows, meeting in the middle.
 * '.' is bare cloth, r / g / b are the dyes showing through, R / G / B a dragon or a fresh engraving.
 */
const POND = [
  '.wbw..',
  '..gw.w',
  'wr..Rg',
  'b...wb',
  'wgwr..',
  '..wBw.',
];
const POND_COLORS: Record<string, number> = { w: BONE, r: 0xe88a7c, g: 0x9ccfa8, b: 0x9bb8e4, R: C.SILK_RED, B: C.COBALT };

function game(g: MicroGrid): void {
  const up = TOP + 1;
  around((turn, side) => {
    for (let i = 0; i < WALL_HI - WALL_LO; i++) {
      // The hand is under way: the wall on the east side has been drawn from.
      if (side === 1 && i >= 2 && i <= 4) continue;
      const [x, z] = turn(WALL_LO + i, WALL_LO);
      g.set(x, up, z, i % 2 === 0 ? BONE : BONE_SHADE);
    }
  });
  POND.forEach((row, dz) => [...row].forEach((ch, dx) => {
    if (ch !== '.') g.face(5 + dx, TOP, 5 + dz, '+y', POND_COLORS[ch]);
  }));
  // The tile everybody is looking at, just thrown and still standing proud of the cloth.
  g.set(7, up, 8, BONE).face(7, up, 8, '+y', C.SILK_RED);
  // Tea at one elbow, winnings at two others.
  g.set(12, up, 12, C.PORCELAIN).face(12, up, 12, '+y', C.TEA);
  g.set(3, up, 9, C.GOLD).set(3, up + 1, 9, C.GOLD_LIGHT).set(3, up, 8, C.GOLD_LIGHT);
  g.set(9, up, 3, C.GOLD_LIGHT);
}

export const mahjongTable = defineProp({
  id: 'mahjong_table',
  name: 'Mahjong Table',
  category: 'tavern',
  dims: { x: 16, y: 5, z: 16 },
  build(g) {
    tableAndStools(g);
    game(g);
  },
  variants: {
    /** Before the first hand: bare felt and nobody's tea. */
    cleared: { dims: { x: 16, y: 3, z: 16 }, build: tableAndStools },
  },
});

export const mahjongTileCase = defineProp({
  id: 'mahjong_tile_case',
  name: 'Mahjong Tile Case',
  category: 'tavern',
  dims: { x: 8, y: 4, z: 4 },
  build(g) {
    // Lacquer box with its lid thrown back.
    g.box(0, 0, 0, 4, 0, 3, C.LACQUER_DEEP);
    g.box(0, 1, 0, 4, 1, 3, C.LACQUER);
    g.box(0, 1, 0, 4, 3, 0, (x, y) => (x === 0 || x === 4 || y === 3 ? C.LACQUER_DEEP : C.LACQUER));
    for (const x of [0, 4]) g.set(x, 3, 0, C.BRASS).face(x, 1, 3, '+z', C.BRASS).face(x, 0, 3, '+z', C.BRONZE);
    g.face(2, 1, 3, '+z', C.GOLD).face(2, 2, 0, '+z', C.GOLD).face(2, 3, 0, '+z', C.GOLD_LIGHT);
    // Two rows of tiles let into it, packed face up.
    const faces = [[0xe88a7c, BONE, 0x9ccfa8], [BONE, C.COBALT, BONE]];
    for (let z = 1; z <= 2; z++) for (let x = 1; x <= 3; x++) g.set(x, 2, z, (x + z) % 2 ? BONE : BONE_SHADE).face(x, 2, z, '+y', faces[z - 1][x - 1]);
    // Brass tray of coin beside it.
    g.box(5, 0, 1, 7, 0, 3, (x, _y, z) => (x === 6 && z === 2 ? C.BRONZE_DARK : C.BRASS));
    g.set(5, 1, 1, C.GOLD).set(6, 1, 1, C.GOLD).set(6, 2, 1, C.GOLD_LIGHT).set(7, 1, 2, C.GOLD_LIGHT);
  },
});

export const MAHJONG_PROPS: readonly MicroPropDef[] = [mahjongTable, mahjongTileCase];

/**
 * Where the four players sit, seat 0 (south, nearest the viewer) first and then in turn order round
 * the table, in grid cells from the prop's minimum corner. Feed gx / gy / gz to propToWorld().
 * `facing` is the quarter turn, clockwise from above, that makes a body looking north face the table.
 */
export const MAHJONG_SEATS: readonly { gx: number; gy: number; gz: number; facing: 0 | 1 | 2 | 3 }[] = [
  { gx: 8, gy: 2, gz: 14.5, facing: 0 },
  { gx: 14.5, gy: 2, gz: 8, facing: 3 },
  { gx: 8, gy: 2, gz: 1.5, facing: 2 },
  { gx: 1.5, gy: 2, gz: 8, facing: 1 },
];
