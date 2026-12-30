import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, mix, rect } from '../../builder';

/** Top layer of the duelling stage; feet on it are at STAGE + 1. */
const STAGE = 2;

/** Open-air duelling ground: raised yin-yang stage, lantern pillars, stands east and west, two gates. */
export const swordTestingArena = defineBlueprint({
  id: 'sword_testing_arena',
  name: 'Sword Testing Arena',
  footprint: 'L_SQ',
  height: 15,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('N', 11, 'arch'), socket('S', 11, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.slab(rect(4, 3, 18, 19), 0, mix(B.Sand, B.PlazaTile, 0.2));
    b.fill(10, 0, 0, 12, 0, 22, B.PlazaTile);
    b.carve(rect(0, 0, 22, 22), 1, 7);

    // ---- stage: dressed stone, gold-studded kerb, taiji in black slate and white plaster
    b.slab(rect(6, 6, 16, 16), 1, DRESSED);
    b.slab(rect(6, 6, 16, 16), STAGE, mix(B.PlazaTile, B.Stone, 0.12));
    b.ring(rect(6, 6, 16, 16), STAGE, (x, _y, z) => ((x + z) % 5 === 2 ? B.GoldTrim : B.Stone));
    for (let z = 7; z <= 15; z++)
      for (let x = 7; x <= 15; x++) {
        const dx = x - 11, dz = z - 11, d = Math.hypot(dx, dz);
        if (d > 4.3) continue;
        const head = Math.hypot(dx, dz + 2) < 2.1, tail = Math.hypot(dx, dz - 2) < 2.1;
        b.set(x, STAGE, z, head || (dx < 0 && !tail) ? B.Plaster : B.RoofRidge);
      }
    b.set(11, STAGE, 9, B.RoofRidge);
    b.set(11, STAGE, 13, B.Plaster);
    // Steps up on all four sides.
    for (const s of [5, 17]) {
      b.fill(10, 1, s, 12, 1, s, B.Stone);
      b.fill(s, 1, 10, s, 1, 12, B.Stone);
    }

    // ---- vermilion lantern pillars round the stage
    const pillar = (x: number, z: number, ix: number, iz: number) => {
      b.set(x, 1, z, B.Stone);
      b.column(x, z, 2, 7, B.Vermilion);
      b.set(x, 3, z, B.GoldTrim);
      b.set(x, 7, z, B.GoldTrim);
      b.set(x, 8, z, B.RoofRidge);
      if (ix) b.set(x + ix, 7, z, B.WoodDark);
      if (iz) b.set(x, 7, z + iz, B.WoodDark);
      if (ix) b.set(x + ix, 6, z, B.Lantern);
      if (iz) b.set(x, 6, z + iz, B.Lantern);
    };
    // Between the corners only waist-high lamps, so nothing hides the duel.
    const lamp = (x: number, z: number) => {
      b.set(x, 1, z, B.Stone);
      b.column(x, z, 2, 3, B.Vermilion);
      b.set(x, 4, z, B.Lantern);
    };
    for (const x of [5, 17]) for (const z of [5, 17]) pillar(x, z, x === 5 ? 1 : -1, z === 5 ? 1 : -1);
    for (const s of [5, 17]) for (const a of [8, 14]) {
      lamp(a, s);
      lamp(s, a);
    }

    // ---- stands: four tiers either side, plank seats on stone
    b.mirrorX((mx) => {
      for (let i = 0; i <= 3; i++) {
        b.fill(mx(3 - i), 1, 3, mx(3 - i), i + 1, 19, DRESSED);
        b.fill(mx(3 - i), i + 1, 4, mx(3 - i), i + 1, 18, (_x, _y, z) => (z % 5 === 1 ? B.Stone : B.WoodPlank));
      }
      // Corner masts with the sect's pennants.
      for (const z of [1, 21]) {
        b.fill(mx(0), 1, z - 1, mx(2), 1, z + 1, B.Stone);
        b.set(mx(1), 2, z, B.GoldTrim);
        b.column(mx(1), z, 3, 12, B.WoodDark);
        b.fill(mx(2), 7, z, mx(3), 11, z, B.Vermilion);
        b.set(mx(2), 9, z, B.GoldTrim);
        b.set(mx(1), 13, z, B.GoldTrim);
      }
      // ---- low walls and weapon racks between stands and gates
      for (const [z, inner] of [[1, 2], [21, 20]]) {
        b.fill(mx(3), 1, z, mx(8), 1, z, B.Stone);
        b.fill(mx(3), 2, z, mx(8), 2, z, B.PlasterWarm);
        b.fill(mx(3), 3, z, mx(8), 3, z, B.RoofRidge);
        b.fill(mx(5), 1, inner, mx(7), 1, inner, B.WoodDark);
        b.fill(mx(5), 2, inner, mx(5), 3, inner, B.IronBlock);
        b.fill(mx(6), 2, inner, mx(6), 3, inner, z === 1 ? B.TrainingPost : B.IronBlock);
        b.fill(mx(7), 2, inner, mx(7), 3, inner, z === 1 ? B.IronBlock : B.TrainingPost);
        b.set(mx(6), 4, inner, B.GoldTrim);
      }
    });

    // ---- gates: free-standing arches flush with the plot's north and south edges
    for (const [z, out] of [[1, 0], [21, 22]]) {
      for (const x of [9, 13]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 7, B.Vermilion);
        b.set(x, 3, out, B.Lantern);
      }
      b.fill(9, 6, z, 13, 6, z, B.Vermilion);
      b.fill(10, 7, z, 12, 7, z, B.WoodDark);
      b.set(11, 7, z, B.GoldTrim);
      b.roof(rect(8, z - 1, 14, z + 1), 8, { rise: [1], horn: 1 });
    }

    // ---- elders' box over the middle of the west stand
    for (let x = 0; x <= 3; x++) b.fill(x, 4 - x, 10, x, 4 - x, 12, B.Vermilion);
    for (const z of [9, 13]) {
      b.column(0, z, 5, 9, B.Vermilion);
      b.column(3, z, 2, 9, B.Vermilion);
    }
    b.fill(0, 5, 10, 0, 5, 12, B.WoodDark); // high seat
    b.fill(0, 6, 11, 0, 7, 11, B.Vermilion);
    b.set(0, 8, 11, B.GoldTrim);
    b.fill(0, 9, 9, 3, 9, 13, B.WoodDark);
    b.set(2, 8, 11, B.Lantern);
    b.roof(rect(0, 8, 4, 14), 10, { rise: [0, 1], horn: 1 });

    b.spot('duel north', 11, STAGE + 1, 8);
    b.spot('duel south', 11, STAGE + 1, 14);
    b.spot('elder seat', 1, 4, 11);
    b.spot('west stand', 2, 3, 15);
    b.spot('east stand', 20, 3, 11);
    b.spot('weapon rack', 6, 1, 19);
  },
});
