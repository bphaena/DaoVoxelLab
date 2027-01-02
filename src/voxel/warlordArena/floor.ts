/**
 * The proving floor: one layer of fortress flags with a War-Dragon laid into it in jade and bronze.
 * The dragon runs round an eight-pointed compass and snaps at a pearl that lies due north.
 */
import { BlockId as B } from '../blocks';
import { hash } from '../prefabs/builder';
import { FLOOR_EDGE, MARGIN_EDGE, octagon } from './schema';

const INLAY: Readonly<Record<string, B>> = { J: B.WardedWall, G: B.GoldTrim, K: B.RoofRidge, R: B.Vermilion };

/** The head, looking east at the pearl, jaws open. Its first cell lies at HEAD_X, HEAD_Z from the middle. */
const HEAD_X = -10, HEAD_Z = -14;
const HEAD = [
  '....GG......',
  '...G.GG.....',
  '..GG..JJJG..',
  '...GJJJJJJG.',
  '..JJJJKRJJJJ',
  '.GJJJJJJGKGK',
  '.JJJJJJKKKK.',
  'GJJJJJJJJGG.',
  '.JJJJ.GGG...',
];
/** The pearl, due north of the middle but for the breadth of the jaws. */
const PEARL_X = 4, PEARL_Z = -11;

/** Angle clockwise from north, 0..1. */
const turn = (dx: number, dz: number): number => (Math.atan2(dx, -dz) / (Math.PI * 2) + 1) % 1;

/** The body runs from the tail tip (east of the pearl) clockwise round to the neck. */
const TAIL = 0.115, NECK = 0.87;
const LEGS = [0.3, 0.43, 0.6, 0.73];
/** Spines down the back, evenly spaced. */
const SPINES = 15;

function dragon(dx: number, dz: number): B | null {
  const ch = HEAD[dz - HEAD_Z]?.[dx - HEAD_X];
  if (ch && ch !== '.') return INLAY[ch];
  const pearl = Math.hypot(dx - PEARL_X, dz - PEARL_Z);
  if (pearl < 1.5) return pearl === 0 ? B.Vermilion : B.GoldTrim;
  const r = Math.hypot(dx, dz), a = turn(dx, dz), along = (a - TAIL) / (NECK - TAIL);
  if (along < 0 || along > 1) return null;
  // Three slow bends; thin at the tail, full from a third of the way up. Bronze belly, jade back.
  const half = Math.min(1.8, 0.45 + along * 4), off = r - (10.7 + 0.8 * Math.sin(along * Math.PI * 6 + 0.6));
  if (Math.abs(off) <= half) return half > 1.3 && off < -half + 1 ? B.GoldTrim : B.WardedWall;
  const spine = (along * SPINES) % 1;
  if (off > 0 && off <= half + 1 && along > 0.1 && spine > 0.35 && spine < 0.65) return B.GoldTrim;
  for (const leg of LEGS) {
    const across = Math.abs(((a - leg + 1.5) % 1) - 0.5) * Math.PI * 2 * r;
    if (off < 0 && off > -half - 1.2 && across < 1) return B.WardedWall;
    if (off <= -half - 1.2 && off > -half - 2.2 && across < 1.9) return B.GoldTrim;
  }
  return null;
}

/** A slim star: bronze to the cardinal points, red to the north, jade between them. */
function compass(dx: number, dz: number): B | null {
  const ax = Math.abs(dx), az = Math.abs(dz), long = Math.max(ax, az), short = Math.min(ax, az);
  if (long === 0) return B.WardedWall;
  if (long <= 5 && short <= (5.5 - long) * 0.3) return dz < 0 && az > ax ? B.Vermilion : B.GoldTrim;
  return ax === az && ax <= 3 ? B.WardedWall : null;
}

const inlaid = (dx: number, dz: number): B | null => dragon(dx, dz) ?? compass(dx, dz);

/** Block of the floor layer, `dx` east and `dz` south of the middle, out to the first step. */
export function floorBlock(dx: number, dz: number): B {
  const o = octagon(dx, dz);
  if (o > MARGIN_EDGE - 1) return B.CaveStone;
  if (o > FLOOR_EDGE) return hash(dx, 0, dz, 93) < 0.15 ? B.Cobble : B.PlazaTile;
  if (o > FLOOR_EDGE - 1) return B.RoofRidge;
  const inlay = inlaid(dx, dz);
  if (inlay !== null) return inlay;
  // A dark line round every piece of inlay, then flags four by four with a dark stud where they meet.
  if (inlaid(dx + 1, dz) !== null || inlaid(dx - 1, dz) !== null || inlaid(dx, dz + 1) !== null || inlaid(dx, dz - 1) !== null) return B.RoofRidge;
  if ((dx + 30) % 4 === 0 && (dz + 30) % 4 === 0) return B.RoofSlate;
  return hash(Math.floor((dx + 30) / 4), 0, Math.floor((dz + 30) / 4), 94) < 0.2 ? B.Stone : B.FortressStone;
}
