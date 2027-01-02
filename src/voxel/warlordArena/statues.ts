/**
 * The four jade warriors on the corner bastions: one still whole, one without a head, one sheared
 * through the chest, one broken off at the belt with its trunk lying beside the plinth.
 */
import { BlockId as B } from '../blocks';
import { hash } from '../prefabs/builder';
import { FOOTING, type Centred } from './kit';

/** Feet of a warrior: height over the bastion deck. */
const PLINTH = 3;

/** Old jade: pale stone, mossed low down and here and there where water runs. */
const jade = (u: number, h: number, v: number): B => (hash(u, h, v, 95) < Math.max(0.03, 0.2 - h * 0.05) ? B.CobbleMossy : B.WardedWall);
/** Rows of armour plates, a mossed lacing under each. */
const scales = (u: number, h: number, v: number): B => (h % 2 === 0 ? B.CobbleMossy : jade(u, h, v));

/** Block of a whole warrior: `u` across, `h` up from the plinth, `v` forward. Null is air. */
function warrior(u: number, h: number, v: number): B | null {
  const a = Math.abs(u), d = Math.abs(v);
  // A great sword planted before him, both hands on the hilt.
  if (v === 3) {
    if (a === 0 && h <= 6) return B.RoofSlate;
    if (h === 7 && a <= 2) return B.GoldTrim;
    if (h === 8 && a <= 1) return B.WardedWall;
    if (h === 9 && a === 0) return B.GoldTrim;
  }
  // Boots and greaves.
  if (h <= 3 && a >= 1 && a <= 3 && v >= -1 && v <= (h === 0 ? 2 : 1)) return h === 3 ? B.CobbleMossy : jade(u, h, v);
  // The skirt of his coat, wider at the hem, open in front over a dark under-robe.
  if (h >= 3 && h <= 6 && a <= (h <= 4 ? 4 : 3) && d <= 2 && !(a === 4 && d === 2)) return v === 2 && a === 0 ? B.RoofSlate : scales(u, h, v);
  if (h === 7 && a <= 3 && d <= 2 && !(a === 3 && d === 2)) return v === 2 && a <= 1 ? B.GoldTrim : B.RoofSlate;
  // Breastplate: smooth, with a bronze mirror on it.
  if (h >= 8 && h <= 11 && a <= 3 && v >= -2 && v <= (h === 8 || a === 3 ? 1 : 2)) return v === 2 && h === 10 && a === 0 ? B.GoldTrim : a === 3 && v === 1 ? B.CobbleMossy : jade(u, h, v);
  // Arms: down from the shoulder caps, in to the hilt.
  if (h >= 7 && h <= 9 && (a === 4 || (a === 5 && h > 7)) && v >= 0 && v <= 1) return h === 8 ? B.CobbleMossy : jade(u, h, v);
  if (h === 8 && a >= 2 && a <= 4 && v === 2) return jade(u, h, v);
  // Shoulder caps in two lames.
  if (h >= 10 && h <= 12 && a >= 4 && a <= (h === 12 ? 4 : 5) && d <= (h === 12 ? 1 : 2)) return h === 10 ? B.CobbleMossy : B.WardedWall;
  // Head: face under a brimmed helm with cheek guards and a crest.
  if (h === 12 && a <= 1 && d <= 1) return B.RoofSlate;
  if (h >= 13 && h <= 15 && a <= 2 && v >= -2 && v <= 1 && !(a === 2 && v === -2)) {
    if (a === 2 || v < 0) return B.CobbleMossy;
    return v === 1 && a === 1 && h === 14 ? B.RoofRidge : B.WardedWall;
  }
  if (h === 16 && a <= 2 && d <= 2 && !(a === 2 && d === 2)) return v === 2 ? B.GoldTrim : B.WardedWall;
  if (h === 17 && a <= 1 && d <= 1) return v === 1 && a === 0 ? B.GoldTrim : B.WardedWall;
  if (a === 0 && ((h === 18 && v <= 1 && v >= -2) || (h === 19 && v <= 0 && v >= -2))) return B.Vermilion;
  return null;
}

/** What time has taken from each: true where the stone is gone. */
type Ruin = (u: number, h: number, v: number) => boolean;
const WHOLE: Ruin = (u, h, v) => h === 19 || (u === 5 && h >= 11 && Math.abs(v) === 2);
const HEADLESS: Ruin = (u, h, v) => h > 11.4 + 0.5 * (u < -2 ? 2 : 0) - (hash(u, 1, v, 96) < 0.3 ? 1 : 0);
const SHEARED: Ruin = (u, h, v) => h + u * 0.9 > 11 + hash(u >> 1, 2, v >> 1, 97) * 1.4;
const STUMP: Ruin = (u, h, v) => h > 6.2 + hash(u >> 1, 3, v >> 1, 98) * 1.6 || (v === 3 && h > 2);

/** One warrior on his plinth. (dx, dz) is its middle, `deck` the layer it stands on, `face` the way he looks along z. */
function monument(c: Centred, dx: number, dz: number, deck: number, face: 1 | -1, ruin: Ruin): void {
  c.box(dx - 3, deck + 1, dz - 3, dx + 3, deck + 1, dz + 3, FOOTING);
  c.box(dx - 3, deck + 2, dz - 3, dx + 3, deck + 2, dz + 3, B.FortressStone);
  c.box(dx - 3, deck + PLINTH, dz - 3, dx + 3, deck + PLINTH, dz + 3, (x, _y, z) => ((x + z) % 2 ? B.PlazaTile : B.Stone));
  // A bronze plate, and a lamp burning at his feet on the side nearest the floor.
  c.box(dx - 1, deck + 2, dz + 3 * face, dx + 1, deck + 2, dz + 3 * face, B.GoldTrim);
  c.set(dx - 3 * Math.sign(dx), deck + PLINTH + 1, dz + 3 * face, B.Lantern);
  for (let h = 0; h <= 19; h++) for (let v = -3; v <= 3; v++) for (let u = -5; u <= 5; u++) {
    const id = warrior(u, h, v);
    if (id !== null && !ruin(u, h, v)) c.set(dx + u, deck + PLINTH + 1 + h, dz + v * face, id);
  }
}

/** The deck of a bastion, and how far out along x and z a warrior stands. */
export const BASTION = 5;
export const STATUE = 21;

export function statues(c: Centred): void {
  monument(c, -STATUE, -STATUE, BASTION, 1, WHOLE);
  monument(c, STATUE, -STATUE, BASTION, 1, HEADLESS);
  monument(c, -STATUE, STATUE, BASTION, -1, SHEARED);
  monument(c, STATUE, STATUE, BASTION, -1, STUMP);
  // What fell lies on the decks: never on the wall-walk below them.
  const onDeck = (dx: number, dz: number): boolean => Math.abs(dx) + Math.abs(dz) >= 37;
  // The lost head, on its cheek beside the north-eastern plinth.
  for (let h = 13; h <= 17; h++) for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
    const id = warrior(u, h, v), dx = 23 - v, dz = h - 30;
    if (id !== null && onDeck(dx, dz)) c.set(dx, BASTION + 3 + u, dz, id);
  }
  // Half the south-eastern one's trunk, on its back.
  for (let h = 8; h <= 11; h++) for (let v = -2; v <= 1; v++) for (let u = -1; u <= 4; u++) {
    const id = warrior(u, h, v), dx = 33 - h, dz = 13 + u;
    if (id !== null && onDeck(dx, dz) && h + hash(u, 4, v, 99) > 8.3) c.set(dx, BASTION + 3 + v, dz, id);
  }
}
