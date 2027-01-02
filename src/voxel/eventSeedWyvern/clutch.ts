/**
 * Stage 1, the sleeping seed: a burnt knoll where something has laid its eggs in the warmth of the vents.
 * A ring of dragged pines holds the clutch; what the mother ate lies round about.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder } from '../prefabs/builder';
import { PERCHES, beastSkull, crackLine, cragHeight, defineSeed, egg, groundCrack, limb, nestRing, onPlot, put, ribcage, rolling, slabOf, snag, terrain, topOf, BONE, CHAR } from './kit';
import { HEART_Z, LAND, MID, PATH } from './schema';

const SUMMIT = LAND + 4;
const reach = (x: number, z: number): number => Math.hypot(x - MID, z - HEART_Z);
const CRAGS = [LAND + 9, LAND + 7, LAND + 5, LAND + 6] as const;

/** A knoll that climbs in single steps to a shallow bowl, crags at its corners and low teeth of rock along the north. */
function height(x: number, z: number): number {
  const r = reach(x, z), dx = x - MID;
  const onWay = Math.abs(dx) <= PATH + 1;
  const k = Math.min(1, Math.max(0, (17.5 - r + (onWay ? 0 : 1.4 * (rolling(x, z, 6, 41) - 0.5))) / 10.5));
  const knoll = r < 4.2 ? SUMMIT - 1 : LAND + Math.round((SUMMIT - LAND) * k * (2 - k));
  let h = knoll;
  PERCHES.forEach((p, i) => { h = Math.max(h, cragHeight(x, z, p, CRAGS[i], LAND, i < 2 ? 5.6 : 4.6)); });
  // Teeth of rock between the two northern crags, with a gap in the middle.
  if (z <= 3 && Math.abs(dx) > 4) h = Math.max(h, LAND + Math.round(1 + 4 * hash(x >> 1, 0, z >> 1, 42)) - (z === 0 ? 1 : 0));
  return h;
}

/** Burnt black round the nest, ash and bare rock further out, scorched grass only along the edge. */
function ground(x: number, y: number, z: number): B {
  const r = reach(x, z) + 5 * (rolling(x, z, 4, 43) - 0.5), h = hash(x, y, z, 44);
  const q = slabOf(x, z, 1);
  if (y > SUMMIT + 1) return q < 0.6 ? B.Stone : B.CaveStone;
  if (z > HEART_Z + 6 && Math.abs(x - MID) <= 1) return q < 0.5 ? B.Cobble : h < 0.15 ? B.Dirt : B.Stone;
  if (r < 6.5) return q < 0.62 ? B.RoofRidge : B.RoofSlate;
  if (r < 11) return h < 0.06 ? B.RoofRidge : q < 0.45 ? B.RoofSlate : B.CaveStone;
  if (r < 15.5) return q < 0.4 ? B.CaveStone : q < 0.72 ? B.Stone : h < 0.3 ? B.Dirt : B.Cobble;
  return q < 0.34 ? B.Dirt : q < 0.5 ? B.Stone : B.Grass;
}

/** A little cone with a burning throat. */
function vent(b: BlueprintBuilder, x: number, z: number, tall: number): void {
  const y = topOf(b, x, z);
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const d = Math.hypot(dx, dz), px = x + dx, pz = z + dz;
    if (d > 3.3 || !onPlot(px, pz)) continue;
    const top = y + Math.round(tall - Math.max(0, d - 1) * (tall / 2.6) - (hash(px, 0, pz, 45) < 0.3 && d > 1.2 ? 1 : 0));
    for (let yy = topOf(b, px, pz) + 1; yy <= top; yy++) b.set(px, yy, pz, d < 1.6 && yy === top ? B.RedRock : d < 1.6 && yy === top - 1 ? B.RedRockDark : CHAR);
  }
  b.set(x, y + tall, z, B.Air);
  b.set(x, y + tall - 1, z, B.OvenGlow);
  // One lip of the throat has broken out to the south.
  b.set(x, y + tall, z + 1, B.Air);
}

export const wyvernSeedClutch = defineSeed({
  id: 'wyvern_seed_clutch',
  name: 'Wyvern Crag: Sleeping Clutch',
  stage: 1,
  clear: null,
  build(b) {
    terrain(b, height, ground);
    // The vents crack the ground between them; all cracks run towards the warmth under the nest.
    groundCrack(b, crackLine(11, 17, 62, 7, 1)); groundCrack(b, crackLine(9, 15, 190, 7, 2));
    groundCrack(b, crackLine(31, 20, -80, 6, 3)); groundCrack(b, crackLine(32, 22, 40, 7, 4));
    groundCrack(b, crackLine(12, 30, 140, 6, 5), [3]); groundCrack(b, crackLine(25, 11, 20, 8, 6), [4]);
    vent(b, 9, 16, 4); vent(b, 32, 20, 3); vent(b, 26, 9, 3);

    const floor = SUMMIT - 1;
    nestRing(b, MID, HEART_Z, floor, 5, [[0, 24]], 46);
    for (const [x, z] of [[17, 20], [23, 21], [20, 24], [18, 23]]) put(b, x, floor, z, B.RedRockDark);
    egg(b, MID, floor + 1, HEART_Z - 3, 'great', [[1, 0], [3, 1]], 47);
    egg(b, MID - 3, floor + 1, HEART_Z - 1, 'egg', [[2, 0]], 48);
    egg(b, MID + 3, floor + 1, HEART_Z - 1, 'egg', [[1, 0]], 49);
    egg(b, MID + 2, floor + 1, HEART_Z + 2, 'small', [[1, 0]], 50);

    ribcage(b, 29, 29, 'x', [3, 5, 5, 4]);
    beastSkull(b, 11, 33);
    limb(b, [[8, topOf(b, 8, 22) + 1, 22], [8, topOf(b, 8, 22) + 1, 25]], BONE);
    for (const [x, z, t, l] of [[6, 35, 7, 1], [37, 15, 9, -1], [3, 17, 10, 1], [14, 6, 8, 1]]) snag(b, x, z, t, l);
    return {};
  },
});
