/** Stage 1, the Dragon Vault: an octagonal cavern hall under the spire, eight treasure alcoves round it. Pure. */
import { BlockId as B } from '../blocks';
import { ROCK, hash, mix, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { CarveAir, type Rotation } from '../prefabs/schema';
import { frame, type Frame } from './kit';
import { GROUND, MID, SEAL, VAULT_CLEAR, VAULT_R, oct } from './layout';

/** Coins with a few gems and lacquer boxes in them. */
const HOARD: Paint = (x, y, z) => {
  const h = hash(x, y, z, 211);
  return h < 0.05 ? B.Vermilion : h < 0.1 ? B.PlasterWarm : B.GoldTrim;
};

function mosaic(u: number, v: number): B {
  const d = Math.hypot(u, v), o = oct(u, v), n = hash(u + 50, 0, v + 50, 213);
  if (o > 18.4) return n < 0.3 ? B.CaveStone : B.Stone;
  if (o > 17.2) return B.RoofRidge;
  // A serpent of red tile winds once round the hall, its back picked out in gold.
  const a = Math.atan2(v, u), body = 11.6 + Math.sin(a * 6) * 1.7;
  if (Math.abs(d - body) < 0.55 && Math.floor((a + Math.PI) * 6) % 3 === 0) return B.GoldTrim;
  if (Math.abs(d - body) < 1.5) return B.Vermilion;
  if (Math.abs(d - 7.4) < 0.5) return B.RoofRidge;
  if (d < 6.9) {
    if (Math.abs(d - 5.4) < 0.55) return B.GoldTrim;
    if (d < 2.3) return d < 0.5 ? B.GoldTrim : B.Vermilion;
    return n < 0.14 ? B.Cobble : B.PlazaTile;
  }
  return n < 0.2 ? B.Cobble : n < 0.32 ? B.Stone : B.PlazaTile;
}

export function buildVault(b: BlueprintBuilder): void {
  const k = frame(b);
  // ---- the hill the spire stands on: one solid plinth, then everything else is dug out of it
  k.box(-MID, 0, -MID, MID, GROUND - 1, MID, ROCK);
  for (let v = -MID; v <= MID; v++)
    for (let u = -MID; u <= MID; u++) {
      const o = oct(u, v);
      if (o > VAULT_R) continue;
      b.set(MID + u, 0, MID + v, mosaic(u, v));
      for (let y = 1; y < GROUND - 1; y++) k.put(u, y, v, CarveAir);
      // Rock ceiling with the oculus recessed in it, ribbed from the rim out to the corners.
      if (Math.max(Math.abs(u), Math.abs(v)) <= SEAL) k.put(u, GROUND - 1, v, CarveAir);
      else if (Math.abs(u) === Math.abs(v) || Math.abs(o - 12) < 0.5 || o > 19) k.put(u, GROUND - 1, v, B.RoofRidge);
    }

  for (const r of [0, 1, 2, 3] as Rotation[]) {
    const s = frame(b, r);
    // Light that takes no room: a lamp let into each ceiling rib, crystal studs let into the floor.
    s.put(11, GROUND - 1, -11, B.Lantern);
    for (const a of [-3, 3]) s.put(a, 0, -7, B.SpiritCrystal);
    cardinalAlcove(s, r);
    cornerAlcove(s, r);
    // ---- engaged piers either side of the alcoves; the west wall leaves room behind the great stair
    if (r !== 3)
      for (const a of [-6, 6]) {
        s.box(a, 1, -20, a + Math.sign(a), 1, -19, B.RoofRidge);
        s.box(a, 2, -20, a + Math.sign(a), 12, -19, mix(B.Stone, B.Cobble, 0.25, 217));
        s.box(a, 4, -19, a + Math.sign(a), 4, -19, B.GoldTrim);
        s.box(a, 10, -19, a + Math.sign(a), 10, -19, B.Vermilion);
        s.put(a, 6, -18, B.WoodDark);
        s.put(a, 5, -18, B.Lantern);
      }
  }
}

/** Seven wide and six high in the middle of each long wall. */
function cardinalAlcove(s: Frame, r: Rotation): void {
  s.box(-3, 0, -23, 3, 0, -21, B.PlazaTile);
  s.box(-3, 1, -23, 3, 6, -21, CarveAir);
  for (const a of [-3, 3]) s.box(a, 6, -23, a, 6, -21, B.Stone);
  // Lacquered frame, flush with the wall.
  for (const a of [-4, 4]) s.box(a, 1, -21, a, 7, -21, B.Vermilion);
  s.box(-4, 7, -21, 4, 7, -21, B.Vermilion);
  s.box(-1, 7, -21, 1, 8, -21, B.GoldTrim);
  heap(s, r % 2 === 0 ? -2 : 2, -23, 3.2, 3.4, -3, 3, -23, -21);
  s.put(r % 2 === 0 ? 2 : -2, 1, -23, B.Stone);
  s.put(r % 2 === 0 ? 2 : -2, 2, -23, B.SpiritCrystal);
}

/** A rough eight-by-eight grotto behind each slanting wall. */
function cornerAlcove(s: Frame, r: Rotation): void {
  const floor = mix(B.CaveStone, B.Stone, 0.35, 219);
  for (let v = -20; v <= -13; v++)
    for (let u = 13; u <= 20; u++) {
      if (oct(u, v) <= VAULT_R) continue;
      s.put(u, 0, v, floor);
      const top = 7 - Math.round(Math.max(0, u - v - 36) * 0.75);
      for (let y = 1; y <= top; y++) s.put(u, y, v, CarveAir);
    }
  heap(s, 20, -20, 5, 3.6, 15, 20, -20, -15);
  // Crystals grown out of the rock above the hoard, and a broken pillar at the mouth.
  s.box(20, 4, -18, 20, 5, -18, B.SpiritCrystal);
  s.put(18, 5, -20, B.SpiritCrystal);
  if (r !== 2) {
    s.box(11, 1, -16, 11, 2 + r, -16, B.Stone);
    s.put(11, 3 + r, -16, B.Cobble);
  }
}

/** A cone of treasure spilling from (u0, v0), kept inside the given box. */
function heap(s: Frame, u0: number, v0: number, radius: number, top: number, uMin: number, uMax: number, vMin: number, vMax: number): void {
  for (let v = vMin; v <= vMax; v++)
    for (let u = uMin; u <= uMax; u++) {
      const h = Math.round(top * (1 - Math.hypot(u - u0, v - v0) / radius));
      for (let y = 1; y <= h; y++) if (!s.isBlock(u, y, v)) s.put(u, y, v, HOARD);
    }
}

/** Steps k = 1..13 of the great stair: from the Bastion's west side down into the hall. Lane u = -18..-16. */
export const DESCENT = { u0: -18, u1: -16, rail: -15, top: 10 } as const;

/** Cut after the Bastion's floor is laid: the way down runs along the west wall, outside the clear square. */
export function buildDescent(b: BlueprintBuilder): void {
  const k = frame(b), { u0, u1, rail, top } = DESCENT;
  for (let i = 1; i < GROUND; i++) {
    const v = top - i, y = GROUND - i;
    k.box(u0, y + 1, v, u1, i <= 6 ? GROUND : Math.min(GROUND - 1, y + 6), v, CarveAir);
    k.box(u0, Math.max(1, y - 1), v, u1, y, v, i % 4 === 0 ? B.PlazaTile : B.Stone);
    k.box(rail, Math.max(1, y - 1), v, rail, y + (i % 4 === 1 ? 2 : 1), v, i % 4 === 1 ? B.Vermilion : B.WoodDark);
    if (i % 4 === 1 && i > 8) k.put(rail, y + 3, v, B.Lantern);
    // Piers under the flight: you can walk round behind it to the western alcove.
    if (i % 4 === 1 && y > 2) {
      k.box(rail, 1, v, rail, y - 2, v, B.Stone);
      k.box(u0, 1, v, u0, y - 2, v, B.Stone);
    }
  }
  if (Math.abs(rail) <= VAULT_CLEAR) throw new Error('the great stair stands in the arena');
}
