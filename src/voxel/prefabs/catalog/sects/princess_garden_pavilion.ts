import { BlockId as B } from '../../../blocks';
import { CarveAir, Unchanged, socket } from '../../schema';
import { DRESSED, defineBlueprint, hash, mix, rect } from '../../builder';

/**
 * Walled garden for two: a curtained pavilion over a koi pond, blossom hiding it from the
 * street, lanterns in the branches. One gate in, and the wall is too high to see over.
 */
export const princessGardenPavilion = defineBlueprint({
  id: 'princess_garden_pavilion',
  name: "Princess's Garden Pavilion",
  footprint: 'M_SQ',
  height: 18,
  placement: 'surface',
  category: 'palace',
  sockets: [socket('S', 7, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, DRESSED);
    b.slab(rect(1, 1, 13, 12), 0, B.Grass);
    b.carve(rect(1, 1, 13, 14), 1, 5);

    // ---- garden wall: stone foot, white plaster, tiled coping
    b.ring(rect(0, 0, 14, 13), 1, B.Stone);
    b.ring(rect(0, 0, 14, 13), 2, (x, _y, z) => ((x === 0 || x === 14) && z % 13 === 0 ? B.Vermilion : B.Plaster));
    b.ring(rect(0, 0, 14, 13), 3, B.RoofRidge);
    for (const x of [2, 3, 11, 12]) b.set(x, 2, 13, B.PaperScreen); // lattice lights
    for (const z of [3, 6, 9, 11]) for (const x of [0, 14]) b.set(x, 2, z, B.PaperScreen);
    // ---- gatehouse
    b.doorway(7, 1, 13, 'S', { jamb: B.Vermilion });
    b.roof(rect(5, 12, 9, 14), 6, { rise: [1], horn: 1 });
    b.carve(rect(6, 12, 8, 12), 1, 4);

    // ---- stepping-stone path
    b.fill(6, 0, 11, 8, 0, 14, B.PlazaTile);
    b.fill(9, 0, 10, 10, 0, 11, B.PlazaTile);

    // ---- koi pond in the west, running in under the pavilion's edge
    for (let z = 2; z <= 11; z++)
      for (let x = 1; x <= 6; x++) {
        const d = ((x - 3.1) / 2.4) ** 2 + ((z - 6.6) / 4.2) ** 2;
        if (d < 1.25) b.set(x, 0, z, d < 0.95 ? B.Water : mix(B.Cobble, B.CobbleMossy, 0.4));
      }
    for (const [x, z, id] of [[3, 5, B.Vermilion], [2, 7, B.GoldTrim], [4, 8, B.Vermilion], [3, 9, B.BambooLeaves], [2, 4, B.BambooLeaves], [4, 6, B.BambooLeaves]]) b.set(x, 0, z, id);
    b.set(2, 1, 4, B.BlossomLeaves); // lotus
    b.set(3, 1, 9, B.SpiritLantern); // a lantern set adrift
    b.set(1, 1, 7, B.CobbleMossy);
    b.set(1, 1, 8, B.Cobble);
    b.set(1, 2, 7, B.Cobble);

    // ---- pavilion: raised deck, vermilion posts, double-tier roof
    b.slab(rect(5, 1, 13, 9), 0, DRESSED);
    b.slab(rect(6, 2, 12, 8), 1, B.WoodPlank);
    b.ring(rect(6, 2, 12, 8), 1, B.WoodDark);
    b.fill(8, 1, 9, 10, 1, 9, B.Stone); // step
    b.ring(rect(6, 2, 12, 8), 7, B.WoodDark);
    for (const x of [6, 12]) for (const z of [2, 8]) {
      b.set(x, 2, z, B.Stone);
      b.column(x, z, 3, 7, B.Vermilion);
    }
    b.roof(rect(4, 0, 14, 10), 8, { rise: [0, 1, 1, 1, 1], horn: 2, lantern: B.Lantern });

    // ---- silk: drawn on the north and east, tied back at the step and the pond
    for (let y = 2; y <= 6; y++) {
      for (let t = 1; t <= 5; t++) {
        const pleat = t % 2 === 1 ? B.PaperScreen : B.BlossomLeaves;
        b.set(6 + t, y, 2, pleat);
        b.set(12, y, 2 + t, pleat);
      }
      for (const t of [1, 5]) {
        if (y >= 3 || t === 1) b.set(6 + t, y, 8, B.BlossomLeaves);
        b.set(6, y, 2 + t, B.BlossomLeaves);
      }
    }
    b.fill(7, 7, 8, 11, 7, 8, B.GoldTrim);
    b.fill(6, 7, 3, 6, 7, 7, B.GoldTrim);
    b.set(11, 2, 8, B.BlossomLeaves);

    // ---- daybed, tea table, a lantern between the beams
    b.fill(9, 2, 3, 11, 2, 4, B.Vermilion);
    b.set(11, 2, 3, B.Plaster);
    b.set(11, 2, 4, B.Plaster);
    b.set(8, 2, 3, B.WoodDark);
    b.set(8, 3, 3, B.SpiritLantern);
    b.set(11, 2, 6, B.WoodDark);
    b.set(11, 3, 6, B.GoldTrim);
    b.fill(9, 8, 3, 9, 8, 7, B.WoodDark);
    b.hang(9, 8, 6, 5);

    // ---- cherry trees; blossom only fills open air above head height
    const cherry = (x: number, z: number, h: number, clumps: readonly (readonly [number, number, number, number])[]) => {
      b.column(x, z, 1, h, B.PineTrunk);
      for (const [cx, cy, cz, r] of clumps)
        for (let y = 5; y <= 16; y++)
          for (let k = 0; k <= 14; k++)
            for (let i = 0; i <= 14; i++) {
              const d = Math.hypot(i - cx, (y - cy) * 1.25, k - cz), c = b.get(i, y, k);
              if (d < r + 0.2 - hash(i, y, k, 4) * 0.5 && (c === Unchanged || c === CarveAir)) b.set(i, y, k, B.BlossomLeaves);
            }
    };
    cherry(2, 11, 7, [[2, 8.4, 10.6, 2.3], [1.5, 7, 8.4, 1.5]]);
    cherry(12, 12, 6, [[12.4, 7.2, 12.5, 1.7]]);
    cherry(2, 2, 11, [[2, 13, 2.6, 2.5], [1.4, 11.4, 4.6, 1.5]]); // tall enough to clear the eaves
    for (const [x, z] of [[3, 11], [13, 12], [2, 3]]) {
      b.set(x, 5, z, B.WoodDark);
      b.set(x, 4, z, B.Lantern);
    }
    b.lanternPost(5, 1, 11);
    b.lanternPost(11, 1, 11, B.SpiritLantern);
    // Spirit screen inside the gate: nobody in the street can look through to the deck.
    b.fill(6, 1, 10, 9, 1, 10, B.Stone);
    b.fill(6, 2, 10, 9, 3, 10, B.Plaster);
    b.fill(7, 2, 10, 8, 3, 10, B.BlossomLeaves);
    b.fill(6, 4, 10, 9, 4, 10, B.RoofRidge);
    for (const [x, z] of [[13, 10], [10, 12], [4, 12]]) b.set(x, 1, z, B.BlossomLeaves);

    b.spot('garden path', 7, 1, 11);
    b.spot('tryst', 9, 2, 5);
    b.spot('daybed', 9, 2, 6);
    b.spot('pond edge', 7, 2, 5);
  },
});
