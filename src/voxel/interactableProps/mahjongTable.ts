/**
 * The Mahjong table: a square rosewood table with a felt top, four drum stools, and the tiles of a
 * round in play. One rig; side space is described in mahjongLayout.
 *
 * All four sides share their shapes and hang from four turned pivots. Walls, hands, claimed sets
 * and discards have one bone per phase, and two loose pieces per side (a single tile and a set of
 * three) follow the players' hands.
 */
import { CELL, hash, type BoneDef, type Sculpt } from '../entities/schema';
import * as P from './palette';
import { FURNITURE, cells, type AddPose, type FixtureDef } from './schema';
import {
  FELT_ROW, HALF, HAND_Z, MAHJONG_PHASES, MELD_FROM, MELD_Z, ROUND_TILES, SEATS, SEAT_Z, STOOL_Y, WALL_END_X, WALL_Z,
  discardCell, handX, meldX, sideYaw, type MahjongPhase, type SideTiles,
} from './mahjongLayout';
import type { SeatedPose } from './mahjongPose';

export interface MahjongState {
  phase: MahjongPhase;
  /** What each player is doing (`seatedPose`), for the tiles that move with them. */
  players?: readonly (SeatedPose | null | undefined)[];
}

const PIPS = [P.PIP_RED, P.PIP_GREEN, P.PIP_BLUE] as const;
/** Neighbouring tiles differ a shade, or a row of them is one white bar. */
const ivory = (i: number): number => (i & 1 ? P.TILE_SHADE : P.TILE);
const jade = (i: number): number => (i & 1 ? P.TILE_BACK_SHADE : P.TILE_BACK);
const pip = (i: number, seed: number): (typeof PIPS)[number] => PIPS[Math.floor(hash(i, 3, seed, 41) * 3)];

const ROW = FELT_ROW;

/** Stacks of two lying face down, running left from the end tiles are drawn from. */
function wall(s: Sculpt, n: number): void {
  for (let i = 0; i < n; i++) {
    const stack = i >> 1, x = WALL_END_X - stack, y = ROW + (i & 1);
    s.box(x, x, y, y, WALL_Z, WALL_Z + 1, ivory(stack + i));
  }
  const stacks = Math.ceil(n / 2);
  const row = Array.from({ length: stacks }, (_, i) => 'ab'[(stacks - 1 - i) & 1]).join('');
  s.decal('+y', WALL_END_X - stacks + 1 + Math.floor(stacks / 2), -WALL_Z - 1, [row, row], { a: jade(0), b: jade(1) });
}

/** The standing row, faces to the player. Built around its front foot so that it can be laid down. */
function hand(s: Sculpt, side: SideTiles, seed: number): void {
  const n = side.hand, x0 = handX(side), mid = x0 + Math.floor(n / 2);
  for (let i = 0; i < n; i++) s.box(x0 + i, x0 + i, 0, 1, 0, 0, ivory(i));
  const back = Array.from({ length: n }, (_, i) => 'ab'[i & 1]).join(''), backs = [...back].reverse().join('');
  s.decal('-z', mid, 0, [backs, backs], { a: jade(0), b: jade(1) });
  // A coloured mark on each face, high and low by turns so that neighbours stay apart.
  const suit = (i: number): string => 'rgb'[PIPS.indexOf(pip(i, seed))];
  const marks = (odd: number): string => Array.from({ length: n }, (_, i) => ((i & 1) === odd ? suit(i) : '.')).join('');
  s.decal('+z', mid, 0, [marks(0), marks(1)], { r: PIPS[0], g: PIPS[1], b: PIPS[2] });
}

/** Tiles lying face up, three to a set. */
function melds(s: Sculpt, n: number, seed: number): void {
  for (let m = 0; m < n; m++) openSet(s, meldX(m), ROW, MELD_Z, seed + m);
}
function openSet(s: Sculpt, x: number, y: number, z: number, seed: number): void {
  for (let i = 0; i < 3; i++) s.box(x + i, x + i, y, y, z, z + 1, ivory(i));
  s.decal('+y', x + 1, -z, ['ppp'], { p: pip(0, seed) });
}

function discards(s: Sculpt, n: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const { x, z } = discardCell(i);
    s.box(x, x, ROW, ROW, z, z + 1, ivory(i + (z >> 1)));
    s.decal('+y', x, -z, ['p'], { p: pip(i, seed + 7) });
  }
}

function furniture(s: Sculpt): void {
  const h = HALF, top = ROW - 1;
  // Legs with brass shoes, joined by a low stretcher frame.
  for (const z of [-h + 2, h - 5]) {
    s.pair(h - 5, h - 3, 1, top - 2, z, z + 2, P.ROSEWOOD).pair(h - 5, h - 3, 0, 0, z, z + 2, P.BRASS);
    s.c(2 * h - 10, 2, 2, z + 1, z + 1, P.ROSEWOOD_DARK);
  }
  s.pair(h - 4, h - 4, 2, 2, -h + 5, h - 6, P.ROSEWOOD_DARK);
  // Apron all round, a shade darker, set back under the top.
  s.c(2 * h - 4, top - 2, top - 1, -h + 2, h - 3, P.ROSEWOOD_DARK).erase(-h + 3, h - 4, top - 2, top - 2, -h + 3, h - 4);
  // Top: rosewood rim one cell proud of the felt, brass corners.
  s.c(2 * h, top, top, -h, h - 1, P.ROSEWOOD).c(2 * h, top + 1, top + 1, -h, h - 1, (x, _y, z) => ((x + z) % 7 === 0 ? P.ROSEWOOD_LIGHT : P.ROSEWOOD));
  s.erase(-h + 1, h - 2, top + 1, top + 1, -h + 1, h - 2);
  s.tint(-h + 1, h - 2, top, top, -h + 1, h - 2, (x, _y, z) => (Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) > h - 2 ? P.FELT_DARK : P.FELT));
  for (const x of [-h, h - 1]) for (const z of [-h, h - 1]) {
    const ix = x < 0 ? 1 : -1, iz = z < 0 ? 1 : -1;
    s.box(x, x, top, top + 1, z, z, P.GOLD).set(x + ix, top + 1, z, P.GOLD).set(x, top + 1, z + iz, P.GOLD);
  }
  // A coin drawer on every side.
  for (const dir of ['+x', '-x', '+z', '-z'] as const) s.decal(dir, 0, top - 2, ['rrrrrrrr', 'rrrggrrr'], { r: P.ROSEWOOD_LIGHT, g: P.GOLD_LIGHT });
  // In the middle: two dice and the brass wind marker.
  s.disc('y', ROW, ROW, 4, P.BRASS).c(2, ROW, ROW, -1, 0, P.CRIMSON);
}

const dice = (s: Sculpt): void => { s.box(0, 0, 0, 0, 0, 0, P.CREAM).decal('+y', 0, 0, ['r'], { r: P.SCARLET }); };

const stool = (s: Sculpt): void => {
  // Porcelain-style drum stool: bulging waist, studded bands, a silk cushion.
  const top = Math.round(STOOL_Y / CELL) - 1;
  const glaze = (x: number, y: number, z: number): number => (y === 1 || y === top - 2 ? ((x + z) & 1 ? P.GOLD : P.ROSEWOOD) : P.ROSEWOOD);
  s.disc('y', 0, 0, 6, P.ROSEWOOD_DARK).disc('y', 1, 1, 8, glaze).disc('y', 2, top - 3, 8, glaze).disc('y', 3, top - 4, 10, glaze).disc('y', top - 2, top - 2, 8, glaze);
  s.disc('y', top - 1, top - 1, 8, P.CRIMSON_DARK).disc('y', top, top, 8, P.CRIMSON);
};

const teacup = (s: Sculpt): void => {
  s.c(3, 0, 0, -1, 1, P.COBALT).c(3, 1, 1, -1, 1, P.PORCELAIN).tint(0, 0, 1, 1, 0, 0, P.TEA);
};

const side = (i: number): BoneDef[] => {
  const parent = `side${i}`, out: BoneDef[] = [
    { id: parent, at: [0, 0, 0], rest: [0, sideYaw(i), 0] },
    { id: `stool${i}`, parent, at: [0, 0, SEAT_Z], fade: 0.85, sculpt: stool },
    { id: `cup${i}`, parent, at: cells(-12.5, ROW, 13.5), odd: 'xz', sculpt: teacup },
  ];
  for (const phase of MAHJONG_PHASES) {
    const tiles = ROUND_TILES[phase][i], seed = i * 10;
    out.push({ id: `wall${i}_${phase}`, parent, at: [0, 0, 0], sculpt: (s) => wall(s, tiles.wall) });
    out.push({ id: `hand${i}_${phase}`, parent, at: cells(0, ROW, HAND_Z), sculpt: (s) => hand(s, tiles, seed) });
    if (tiles.melds > 0) out.push({ id: `melds${i}_${phase}`, parent, at: [0, 0, 0], sculpt: (s) => melds(s, tiles.melds, seed) });
    if (tiles.discards > 0) out.push({ id: `discards${i}_${phase}`, parent, at: [0, 0, 0], sculpt: (s) => discards(s, tiles.discards, seed) });
  }
  out.push({ id: `tile${i}`, parent, at: [0, 0, 0], odd: 'xz', sculpt: (s) => { s.box(0, 0, -1, 0, 0, 0, P.TILE).decal('-z', 0, -1, ['g', 'g'], { g: P.TILE_BACK }).decal('+z', 0, 0, ['r'], { r: P.PIP_RED }); } });
  out.push({ id: `set${i}`, parent, at: [0, 0, 0], odd: 'xy', sculpt: (s) => openSet(s, -1, 0, -1, i * 10 + 3) });
  return out;
};

export const mahjongTable: FixtureDef<MahjongState> = {
  ...FURNITURE,
  id: 'mahjong_table', name: 'Mahjong Table', mount: 'floor',
  looks: MAHJONG_PHASES.map((phase) => ({ phase })),
  bones: [
    { id: 'body', at: [0, 0, 0], fade: 0.86, sculpt: furniture },
    { id: 'dieA', at: cells(-0.9, ROW + 1.5, 0.8), rest: [0, 0.5, 0], odd: 'xyz', sculpt: dice },
    { id: 'dieB', at: cells(0.9, ROW + 1.5, -0.7), rest: [0, -0.3, 0], odd: 'xyz', sculpt: dice },
    ...SEATS.flatMap(side),
  ],
  sockets: [
    { id: 'centre', at: cells(0, ROW, 0) },
    // Stand a person rig here facing -Z; `seatedPose` lowers it onto the stool.
    ...SEATS.map((i) => ({ id: `seat${i}`, bone: `side${i}`, at: [0, 0, SEAT_Z] as const })),
  ],
  budget: 6000, glowBudget: 0,
  shows(bone, { phase, players }) {
    const i = Number(bone.match(/\d/)?.[0] ?? 0), live = players?.[i]?.tile?.kind;
    if (bone.startsWith('tile')) return live === 'tile';
    if (bone.startsWith('set')) return live === 'set';
    return !bone.includes('_') || bone.endsWith(`_${phase}`);
  },
  animate(_t, { phase, players }, add: AddPose) {
    const jolt = Math.max(0, ...SEATS.map((i) => players?.[i]?.jolt ?? 0));
    if (jolt > 0) {
      // The slam makes the dice jump.
      const hop = 2.5 * CELL * 4 * jolt * (1 - jolt);
      add('dieA', [3 * (1 - jolt) * Math.PI / 2, 0, 0], [0, hop, 0]);
      add('dieB', [0, 0, 2 * (1 - jolt) * Math.PI / 2], [0, hop * 0.8, 0]);
    }
    for (const i of SEATS) {
      const p = players?.[i];
      if (!p) continue;
      if (p.tile) add(`${p.tile.kind}${i}`, p.tile.rot, p.tile.at);
      if (p.reveal > 0) add(`hand${i}_${phase}`, [(-Math.PI / 2) * p.reveal, 0, 0]);
    }
  },
};

/** Where a called set is laid down, for games that want to start from it. */
export const MELD_CALL_AT = MELD_FROM;
