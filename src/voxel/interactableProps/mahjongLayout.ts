/**
 * Where everything lies on the Mahjong table, as numbers: shared by the table's sculpts, the
 * players' hands and the tests.
 *
 * SIDE SPACE: origin on the floor under the middle of the table, the player sits at +Z and faces
 * -Z, their right hand is +X. Side i is side 0 turned i quarter turns anticlockwise seen from
 * above, so side i + 1 sits on side i's right, which is the order of play.
 */
import { CELL, type Vec3 } from '../entities/schema';
import { TAU } from './schema';

export const SEATS = [0, 1, 2, 3] as const;
export type SeatIndex = (typeof SEATS)[number];
export const sideYaw = (seat: number): number => (seat * TAU) / 4;

export const MAHJONG_PHASES = ['start', 'mid', 'endgame'] as const;
export type MahjongPhase = (typeof MAHJONG_PHASES)[number];
export const TILES_IN_SET = 144;

/** Tiles in front of one player. Walls are what is left to draw, in stacks of two. */
export interface SideTiles {
  wall: number;
  hand: number;
  /** Claimed sets of three, lying face up. */
  melds: number;
  discards: number;
}
/**
 * A round right after the deal, half way, and with the wall nearly gone. Every phase accounts for
 * all 144 tiles. The wall is drawn down evenly on all four sides (a real one goes stack by stack
 * round the table) so that whoever's turn it is always has tiles within reach.
 */
export const ROUND_TILES: Readonly<Record<MahjongPhase, readonly SideTiles[]>> = {
  start: [0, 1, 2, 3].map(() => ({ wall: 23, hand: 13, melds: 0, discards: 0 })),
  mid: [
    { wall: 16, hand: 13, melds: 0, discards: 8 },
    { wall: 15, hand: 10, melds: 1, discards: 7 },
    { wall: 16, hand: 13, melds: 0, discards: 8 },
    { wall: 15, hand: 13, melds: 0, discards: 7 },
  ],
  endgame: [
    { wall: 6, hand: 10, melds: 1, discards: 17 },
    { wall: 6, hand: 7, melds: 2, discards: 17 },
    { wall: 6, hand: 13, melds: 0, discards: 17 },
    { wall: 6, hand: 10, melds: 1, discards: 17 },
  ],
};
/** Phase for a share of the wall already drawn. */
export const phaseAt = (drawn: number): MahjongPhase => (drawn < 1 / 3 ? 'start' : drawn < 3 / 4 ? 'mid' : 'endgame');

// Heights and distances, in cells.
/** First free row above the felt. */
export const FELT_ROW = 12;
/** Half width of the table top. */
export const HALF = 16;
export const WALL_Z = 9;
export const HAND_Z = 13;
/** Claimed sets lie between the hand and the wall, clear of the place beside the hand. */
export const MELD_Z = 11;
/** Right-hand end of the wall: the stack tiles are drawn from. */
export const WALL_END_X = 5;
const DISCARD_ROW = 6;

/** Left cell of the hand row. Hands with claimed sets beside them sit further left. */
export const handX = (side: SideTiles): number => (side.melds === 0 ? -7 : -8);
/** Left cell of claimed set `i`: the first goes to the right, later ones beside it. */
export const meldX = (i: number): number => 7 - i * 4;
/** Near-left cell of discard `i`: rows of six, filling towards the player. */
export const discardCell = (i: number): { x: number; z: number } => ({ x: (i % DISCARD_ROW) - 3, z: 3 + 2 * Math.min(2, Math.floor(i / DISCARD_ROW)) });

// World units, in side space.
export const FELT_Y = FELT_ROW * CELL;
export const SEAT_Z = 1.36;
/** Top of the stool. */
export const STOOL_Y = 9 * CELL;
/** Hip joint of somebody sitting on it. */
export const SEATED_HIP_Y = 0.66;

/** Centre of the tile on the wall that is drawn next, and of a tile lying in discard slot `i`. */
export const WALL_TILE: Vec3 = [(WALL_END_X + 0.5) * CELL, FELT_Y + 1.5 * CELL, (WALL_Z + 1) * CELL];
export const discardAt = (i: number): Vec3 => { const { x, z } = discardCell(i); return [(x + 0.5) * CELL, FELT_Y + 0.5 * CELL, (z + 1) * CELL]; };
/** Centre of a tile standing just right of a full hand. */
export const HAND_END: Vec3 = [7.5 * CELL, FELT_Y + CELL, (HAND_Z + 0.5) * CELL];
/** Centre of a claimed set where it is called, and where it ends up. */
export const MELD_FROM: Vec3 = [0, FELT_Y + 0.5 * CELL, (MELD_Z + 1) * CELL];
export const meldAt = (i: number): Vec3 => [(meldX(i) + 1.5) * CELL, FELT_Y + 0.5 * CELL, (MELD_Z + 1) * CELL];
