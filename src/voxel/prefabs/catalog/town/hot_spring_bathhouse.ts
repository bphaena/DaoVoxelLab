import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, hash, mix, rect } from '../../builder';
import { shelf } from './kit';

/** Feet height indoors, one step above the court. The pool's bed is the floor layer below. */
const T = 2;
/** Pool bed: pale tile with spirit crystal glowing up through the water. */
const BED = mix(B.PlazaTile, B.SpiritCrystal, 0.4, 13);

/**
 * Three-tiered bathhouse. Indoors a great pool lies under the lantern shaft, fed by a dragon
 * spout; in the front court a rock-rimmed spring steams behind low privacy screens.
 */
export const hotSpringBathhouse = defineBlueprint({
  id: 'hot_spring_bathhouse',
  name: 'Hot Spring Bathhouse',
  footprint: 'L_SQ',
  height: 23,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 11, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.carve(rect(0, 15, 22, 22), 1, 5);
    b.fill(1, 1, 2, 21, 1, 14, B.WoodPlank);

    // ---- bath hall
    b.walls(rect(1, 2, 21, 14), T, T + 5, {
      corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.Plaster, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    b.roof(rect(0, 1, 22, 15), 8, { rise: [0, 1, 1], hole: rect(4, 5, 18, 11), maxSteps: 3, horn: 3, lantern: null });
    // ---- second tier: paper-lit gallery
    b.walls(rect(4, 5, 18, 11), 8, 12, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.PaperScreen, base: B.WoodDark, beam: B.WoodDark,
    });
    b.roof(rect(2, 3, 20, 13), 13, { rise: [0, 1, 1], hole: rect(6, 7, 16, 9), maxSteps: 3, horn: 3, lantern: B.Lantern });
    // ---- third tier: lantern crown
    b.walls(rect(6, 7, 16, 9), 13, 17, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.PaperScreen, base: B.WoodDark, baseRows: 2, beam: B.GoldTrim,
    });
    b.roof(rect(4, 5, 18, 11), 18, { rise: [0, 1, 1], horn: 3, lantern: B.Lantern });

    // ---- the great pool, rimmed in stone
    b.slab(rect(6, 4, 16, 12), 1, B.Stone);
    b.fill(7, 1, 5, 15, 1, 11, B.Water);
    b.slab(rect(7, 5, 15, 11), 0, BED);
    for (const x of [7, 15]) for (const z of [5, 11]) b.set(x, 1, z, B.Cobble);
    // Dragon spout.
    b.fill(10, 1, 4, 12, 3, 4, B.Stone);
    b.fill(11, 4, 4, 11, 4, 5, B.Stone); // the head leans out over the water
    for (const x of [10, 12]) b.set(x, 4, 4, B.GoldTrim);
    b.set(11, 5, 4, B.GoldTrim);
    b.fill(11, 2, 5, 11, 3, 5, B.Water);
    b.set(10, 2, 5, B.CobbleMossy);
    b.set(12, 2, 5, B.CobbleMossy);
    // Bathing rock with a lamp, in the water.
    for (const [x, z] of [[8, 6], [14, 10]]) {
      b.set(x, 1, z, B.CobbleMossy);
      b.set(x, 2, z, B.Lantern);
    }

    // ---- pillars carrying the gallery, lanterns round the pool
    for (const x of [4, 18]) for (const z of [5, 11]) b.column(x, z, T, 7, B.Vermilion);
    for (const x of [6, 10, 12, 16]) for (const z of [5, 11]) b.set(x, 7, z, B.Lantern);
    for (const z of [7, 9]) for (const x of [4, 18]) b.set(x, 7, z, B.Lantern);
    // Lantern shaft: tie beams in the crown with lights strung down it.
    b.fill(7, 14, 8, 15, 14, 8, B.WoodDark);
    for (const [x, y] of [[8, 11], [11, 9], [14, 11]]) b.hang(x, 13, y, 8);

    // ---- privacy screens: changing rooms (west), washing places (east)
    for (const z of [4, 8, 12]) {
      b.fill(2, T, z, 3, T + 2, z, (_x, y) => (y === T ? B.WoodDark : B.PaperScreen));
      b.set(2, T + 3, z, B.WoodDark);
      b.set(3, T + 3, z, B.WoodDark);
    }
    b.fill(5, T, 7, 5, T + 3, 9, (_x, y, z) => (y === T || y === T + 3 || z === 7 || z === 9 ? B.WoodDark : B.PaperScreen));
    b.set(2, T, 5, B.WoodPlank);
    b.set(2, T, 9, B.WoodPlank);
    b.set(2, T + 1, 5, B.Plaster);
    b.set(2, T + 1, 9, B.BlossomLeaves);
    for (const z of [5, 7, 9]) {
      b.set(20, T, z, B.Stone);
      b.set(20, T, z + 1, B.Water);
      b.set(20, T + 1, z, B.Bamboo);
    }
    b.set(20, T, 11, B.Stone);
    b.set(19, T, 12, B.TrainingPost);
    shelf(b, 6, 3, 9, 3, T, 4, [B.Plaster, B.PaperScreen, B.Vermilion, B.Plaster], 51, B.WoodPlank);
    shelf(b, 13, 3, 16, 3, T, 4, [B.Plaster, B.BlossomLeaves, B.Crate, B.Plaster], 52, B.WoodPlank);
    // Reception desk by the door.
    b.fill(6, T, 13, 8, T, 13, B.WoodDark);
    b.set(6, T + 1, 13, B.Lantern);
    b.set(8, T + 1, 13, B.GoldTrim);
    b.set(15, T, 13, B.WoodDark);
    b.set(15, T + 1, 13, B.BlossomLeaves);

    // ---- entrance: porch step, cloth over the door, name board
    b.doorway(11, T, 14, 'S', { lantern: null });
    b.fill(1, 1, 15, 21, 1, 15, B.Stone);
    b.fill(9, 1, 15, 13, 1, 15, B.PlazaTile);
    b.carve(rect(10, 15, 12, 15), T, T + 3);
    for (const x of [1, 5, 9, 13, 17, 21]) b.column(x, 15, T, 7, B.Vermilion);
    b.fill(9, 7, 15, 13, 7, 15, B.GoldTrim);
    b.fill(10, 6, 15, 12, 6, 15, B.Vermilion);
    for (const x of [3, 7, 15, 19]) {
      b.set(x, 7, 15, B.WoodDark);
      b.set(x, 6, 15, B.Lantern);
    }

    // ---- open-air spring: raised rocks round a glowing basin
    b.slab(rect(14, 17, 20, 21), 0, B.Stone);
    b.fill(14, 1, 17, 20, 1, 21, (x, y, z) => (hash(x, y, z, 6) < 0.35 ? B.CobbleMossy : B.Stone));
    b.fill(15, 1, 18, 19, 1, 20, B.Water);
    b.slab(rect(15, 18, 19, 20), 0, BED);
    b.set(20, 2, 17, B.Cobble);
    b.set(19, 2, 17, B.CobbleMossy);
    b.set(20, 2, 18, B.CobbleMossy);
    b.set(20, 3, 17, B.Lantern);
    b.set(14, 2, 21, B.CobbleMossy);
    for (let x = 14; x <= 21; x++) b.fill(x, 1, 22, x, x % 3 === 2 ? 2 : 1, 22, x % 3 === 2 ? B.WoodDark : B.PaperScreen);
    for (let z = 17; z <= 21; z++) b.fill(21, 1, z, 21, 2, z, z % 3 === 2 ? B.WoodDark : B.PaperScreen);
    for (const [x, z] of [[14, 22], [21, 22]]) {
      b.column(x, z, 1, 3, B.WoodDark);
      b.set(x, 4, z, B.Lantern);
    }

    // ---- path and garden
    b.fill(10, 0, 16, 12, 0, 22, B.PlazaTile);
    b.lanternPost(9, 1, 21);
    b.lanternPost(13, 1, 21);
    b.slab(rect(1, 17, 7, 21), 0, B.Grass);
    b.column(4, 19, 1, 5, B.WoodDark);
    for (let y = 4; y <= 9; y++)
      for (let z = 16; z <= 22; z++)
        for (let x = 1; x <= 8; x++) {
          const d = Math.hypot(x - 4.2, (y - 6) * 1.25, z - 19.2);
          if (d < 2.9 - hash(x, y, z, 4) * 0.7 && b.get(x, y, z) >= 254 && !(z === 16 && y > 6)) b.set(x, y, z, B.BlossomLeaves);
        }
    b.fill(1, 1, 17, 1, 3, 17, B.Bamboo);
    b.fill(2, 1, 21, 2, 1, 21, B.CobbleMossy);
    b.fill(6, 1, 20, 7, 1, 20, B.WoodPlank); // bench
    for (let x = 0; x <= 8; x++) b.set(x, 1, 22, x % 4 === 0 ? B.WoodDark : B.Bamboo);
    for (let z = 16; z <= 21; z++) b.set(0, 1, z, B.Bamboo);

    // ---- service strip behind the hall
    b.fill(8, 1, 1, 14, 1, 1, B.PineTrunk);
    b.fill(9, 2, 1, 13, 2, 1, B.PineTrunk);

    b.spot('great pool', 11, 1, 8);
    b.spot('reception', 7, T, 12);
    b.spot('changing room', 3, T, 6);
    b.spot('washing place', 19, T, 8);
    b.spot('open-air spring', 17, 1, 19);
  },
});
