import { BlockId as B } from '../../../blocks';
import { CarveAir, socket } from '../../schema';
import { RUBBLE, defineBlueprint, mix, rect, type BlueprintBuilder } from '../../builder';
import { beam, gable } from './kit';

/** Covered two-wheeled trade cart, shafts to the south. `x` is its middle, `z` the tail board. */
function merchantCart(b: BlueprintBuilder, x: number, z: number): void {
  b.fill(x - 1, 2, z, x + 1, 2, z + 4, B.WoodPlank);
  // Round, spoked wheels standing proud of the bed.
  for (const wx of [x - 2, x + 2]) {
    for (const [y, dz] of [[1, 2], [3, 2], [2, 1], [2, 3]]) b.set(wx, y, z + dz, B.WoodDark);
    b.set(wx, 2, z + 2, B.GoldTrim);
  }
  for (const sx of [x - 1, x + 1]) {
    b.fill(sx, 3, z, sx, 3, z + 4, B.TrainingPost);
    b.fill(sx, 4, z, sx, 4, z + 2, (_x, _y, cz) => ((cz - z) % 2 ? B.Plaster : B.Vermilion));
    b.fill(sx, 2, z + 5, sx, 2, z + 6, B.WoodDark); // shafts
  }
  b.fill(x - 1, 5, z, x + 1, 5, z + 2, (_x, _y, cz) => ((cz - z) % 2 ? B.Plaster : B.Vermilion));
  // Cargo: crates under the hood, silks and a gold casket up front, a lamp for the road.
  b.fill(x, 3, z, x, 4, z + 1, B.Crate);
  b.set(x, 3, z + 2, B.Crate);
  b.set(x, 4, z + 2, B.Lantern);
  b.set(x, 3, z + 3, B.BlossomLeaves);
  b.set(x, 3, z + 4, B.GoldTrim);
}

/** Thatched stable: stalls with hay troughs under a hayloft, and a wide bay with a merchant's cart. */
export const stableCartShed = defineBlueprint({
  id: 'stable_cart_shed',
  name: 'Stable & Cart Shed',
  footprint: 'M_RECT',
  height: 14,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, mix(B.Dirt, B.Cobble, 0.3));
    b.slab(rect(8, 10, 10, 12), 0, RUBBLE);
    b.slab(rect(11, 2, 16, 9), 0, RUBBLE);
    b.carve(rect(0, 10, 18, 12), 1, 5);
    b.walls(rect(1, 1, 17, 9), 1, 6, {
      corner: B.PineTrunk, post: B.WoodDark, bay: 4, fill: B.WoodPlank, base: RUBBLE, beam: B.WoodDark, windowRows: [4], windowHalf: 0,
    });
    // ---- open front: one log post, the rest spanned by the beam
    b.fill(2, 1, 9, 16, 5, 9, CarveAir);
    b.column(7, 9, 1, 5, B.PineTrunk);
    b.set(9, 6, 9, B.GoldTrim);
    gable(b, rect(0, 0, 18, 10), 7, {
      along: 'x', rise: [1, 1, 0, 1, 1], ends: [1, 17], fill: B.WoodPlank, tile: B.Thatch, trim: B.WoodDark,
    });
    for (const x of [1, 17]) b.set(x, 9, 5, B.PaperScreen);

    // ---- two stalls: straw underfoot, waist-high partitions, hay heaped in the troughs
    b.slab(rect(2, 2, 7, 7), 0, mix(B.Thatch, B.Dirt, 0.25));
    for (const x of [4, 7]) {
      b.fill(x, 1, 2, x, 2, 7, (_x, y) => (y === 1 ? B.WoodPlank : B.PineTrunk));
    }
    for (const x of [2, 5]) {
      b.fill(x, 1, 2, x + 1, 1, 3, B.WoodDark);
      b.fill(x, 2, 2, x + 1, 2, 2, B.Thatch);
      b.set(x, 1, 3, B.Thatch);
      b.set(x, 3, 2, B.Thatch);
      b.set(x, 1, 7, B.TrainingPost); // half the front is a gate leaf
    }
    // Tack on the partition: saddle and blanket.
    b.set(4, 3, 5, B.IronOre);
    b.set(7, 3, 4, B.Vermilion);
    // ---- hayloft over the troughs
    b.slab(rect(2, 2, 7, 4), 6, B.WoodPlank);
    b.fill(2, 7, 2, 7, 7, 3, B.Thatch);
    b.fill(2, 8, 3, 6, 8, 4, B.Thatch);
    b.set(4, 7, 4, B.Thatch);
    b.set(3, 5, 4, B.Lantern);
    b.set(6, 5, 4, B.Lantern);

    // ---- cart, half drawn out of its bay
    merchantCart(b, 13, 6);
    beam(b, 9, 2, 9, 8, 7, [[9, 4]]);
    beam(b, 13, 2, 13, 8, 7, [[13, 3]]);
    b.fill(12, 1, 2, 13, 1, 2, B.Crate);
    b.set(12, 2, 2, B.Crate);
    b.set(16, 1, 2, B.Crate);
    b.set(10, 1, 2, B.Thatch);
    b.set(8, 1, 2, B.WoodDark);
    // Spare wheel leaning on the back wall.
    b.fill(15, 1, 2, 15, 3, 2, B.WoodDark);
    b.set(14, 2, 2, B.WoodDark);
    b.set(16, 2, 2, B.WoodDark);
    b.set(15, 2, 2, B.GoldTrim);

    // ---- yard: water trough, bales, lantern posts
    b.fill(2, 1, 11, 5, 1, 12, B.WoodDark);
    b.fill(3, 1, 11, 4, 1, 11, B.Water);
    b.fill(17, 1, 11, 18, 1, 12, B.Thatch);
    b.set(18, 2, 11, B.Thatch);
    b.lanternPost(6, 1, 12);
    b.lanternPost(16, 1, 11);

    b.spot('west stall', 3, 1, 5);
    b.spot('east stall', 6, 1, 5);
    b.spot('aisle', 9, 1, 6);
    b.spot('cart bay', 13, 1, 4);
  },
});
