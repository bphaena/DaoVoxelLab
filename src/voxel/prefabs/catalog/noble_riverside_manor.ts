import { BlockId as B } from '../../blocks';
import { CarveAir, Unchanged, socket } from '../schema';
import { DRESSED, defineBlueprint, hash, mix, rect } from '../builder';

/** Floor layer of the upper storey; feet up there are at UP + 1. */
const UP = 6;

/**
 * Two-storey estate behind a courtyard wall. Three ways in for a thief: the front gate, the
 * kitchen door in the back, or the balcony, which opens straight into the private study.
 */
export const nobleRiversideManor = defineBlueprint({
  id: 'noble_riverside_manor',
  name: 'Noble Riverside Manor',
  footprint: 'L_RECT',
  height: 21,
  placement: 'surface',
  category: 'home',
  sockets: [socket('S', 13, 'arch'), socket('N', 6)],
  build(b) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.slab(rect(2, 11, 24, 14), 0, mix(B.PlazaTile, B.Cobble, 0.08));

    // ---- ground floor
    b.walls(rect(3, 2, 23, 10), 1, 5, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 0,
    });
    b.slab(rect(4, 3, 22, 9), 0, B.WoodPlank);
    b.roof(rect(1, 0, 25, 12), UP, { rise: [1], hole: rect(3, 2, 23, 10), maxSteps: 1, lantern: B.Lantern });

    // ---- upper floor
    b.slab(rect(3, 2, 23, 10), UP, B.WoodPlank);
    b.ring(rect(3, 2, 23, 10), UP, B.WoodDark);
    b.walls(rect(3, 2, 23, 10), UP + 1, UP + 5, {
      corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.PlasterWarm, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    b.roof(rect(1, 0, 25, 12), UP + 6, { rise: [0, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });

    b.doorway(13, 1, 10, 'S');
    b.doorway(6, 1, 2, 'N', { lantern: null, plaque: false });
    b.carve(rect(5, 0, 7, 1), 1, 4);

    // ---- balcony over the front door
    b.fill(9, UP + 1, 11, 17, UP + 1, 12, CarveAir);
    b.slab(rect(9, 11, 17, 12), UP, B.WoodPlank);
    b.fill(9, UP, 12, 17, UP, 12, B.WoodDark);
    b.carve(rect(9, 11, 17, 12), UP + 1, UP + 4);
    for (const x of [9, 17]) {
      b.set(x, 1, 12, B.Stone);
      b.column(x, 12, 2, UP + 5, B.Vermilion);
      b.set(x, UP + 1, 11, B.WoodDark);
    }
    b.fill(10, UP + 1, 12, 16, UP + 1, 12, B.Vermilion);
    b.doorway(13, UP + 1, 10, 'S', { jamb: B.Vermilion });
    b.set(11, 5, 11, B.Lantern);
    b.set(15, 5, 11, B.Lantern);

    // ---- courtyard wall and gatehouse
    const wall = (x: number, z: number, post: boolean) => {
      b.set(x, 1, z, B.Stone);
      b.fill(x, 2, z, x, 3, z, post ? B.Vermilion : B.PlasterWarm);
      b.set(x, 4, z, B.RoofRidge);
    };
    for (let x = 1; x <= 25; x++) if (x < 12 || x > 14) wall(x, 15, x === 1 || x === 25 || x === 6 || x === 20);
    for (let z = 11; z <= 14; z++) for (const x of [1, 25]) wall(x, z, false);
    for (const x of [2, 24]) for (const z of [10]) wall(x, z, false);
    for (const x of [1, 25]) wall(x, 10, true);
    for (const x of [11, 15]) b.column(x, 15, 1, 5, B.Vermilion);
    b.carve(rect(12, 11, 14, 16), 1, 4);
    b.fill(12, 5, 15, 14, 5, 15, B.WoodDark);
    b.set(13, 5, 15, B.GoldTrim);
    b.roof(rect(11, 14, 15, 16), 6, { rise: [1], horn: 0, ridge: false });
    b.set(11, 4, 16, B.Lantern);
    b.set(15, 4, 16, B.Lantern);
    b.fill(12, 0, 11, 14, 0, 16, B.PlazaTile);

    // ---- garden: plum tree in the west, lotus pond in the east
    b.slab(rect(3, 12, 8, 14), 0, B.Grass);
    b.column(5, 13, 1, 7, B.WoodDark);
    b.fill(6, 5, 13, 7, 5, 13, B.WoodDark);
    // Three clumps of blossom above the eave line, leaning out over the courtyard wall.
    for (const [cx, cy, cz, r] of [[4.6, 8, 14, 2.3], [7.4, 6.4, 13.6, 1.6], [2.8, 6.8, 14.2, 1.4]]) {
      for (let y = 5; y <= 11; y++)
        for (let z = 12; z <= 16; z++)
          for (let x = 1; x <= 9; x++) {
            const d = Math.hypot(x - cx, (y - cy) * 1.3, z - cz);
            if (d < r + 0.25 - hash(x, y, z, 4) * 0.6 && b.get(x, y, z) === Unchanged) b.set(x, y, z, B.BlossomLeaves);
          }
    }
    b.slab(rect(18, 12, 23, 14), 0, B.Stone);
    b.slab(rect(19, 13, 22, 13), 0, B.Water);
    b.set(21, 0, 14, B.Water);
    b.set(20, 0, 12, B.Water);
    b.set(18, 1, 14, B.CobbleMossy);
    b.set(23, 1, 12, B.Cobble);
    b.lanternPost(10, 1, 13);
    b.lanternPost(16, 1, 13);

    // ---- kitchen (west), behind a screen wall with a wide opening
    b.fill(9, 1, 3, 9, 5, 9, (_x, y, z) => (y === 1 || y === 5 || z === 3 || z === 9 ? B.WoodDark : B.PaperScreen));
    b.carve(rect(9, 5, 9, 7), 1, 4);
    b.fill(4, 1, 7, 4, 3, 9, B.Brick);
    b.set(4, 1, 8, B.OvenGlow);
    b.set(4, 2, 8, B.OvenGlow);
    b.set(4, 1, 3, B.Crate);
    b.set(4, 2, 3, B.Crate);
    b.set(4, 1, 4, B.Crate);
    b.fill(7, 1, 9, 8, 1, 9, B.WoodDark);
    b.set(6, 5, 6, B.Lantern);

    // ---- grand hall: seat of honour on a dais, long tables, carpet from the door
    b.fill(12, 0, 4, 14, 0, 9, B.Vermilion);
    b.fill(11, 1, 3, 15, 1, 3, B.Stone);
    b.set(13, 2, 3, B.GoldTrim);
    b.fill(12, 2, 3, 12, 3, 3, B.Vermilion);
    b.fill(14, 2, 3, 14, 3, 3, B.Vermilion);
    b.fill(10, 1, 8, 11, 1, 8, B.WoodDark);
    b.fill(16, 1, 8, 18, 1, 8, B.WoodDark);
    b.set(12, 5, 6, B.Lantern);
    b.set(14, 5, 6, B.Lantern);
    b.set(20, 5, 7, B.Lantern);

    // ---- stair along the north wall, two wide, six up
    for (let i = 1; i <= 5; i++) b.fill(16 + i, 1, 3, 16 + i, i, 4, B.WoodPlank);
    b.carve(rect(19, 3, 21, 4), UP, UP + 3);
    b.fill(18, UP + 1, 5, 21, UP + 1, 5, B.WoodDark);
    b.fill(18, UP + 1, 3, 18, UP + 1, 4, B.WoodDark);

    // ---- private quarters: study (behind the balcony door), then the bedchamber
    for (const x of [8, 17]) {
      b.fill(x, UP + 1, 3, x, UP + 5, 9, (_x, y, z) => (y === UP + 1 || y === UP + 5 || z === 3 || z === 9 ? B.WoodDark : B.PaperScreen));
      b.carve(rect(x, 6, x, 8), UP + 1, UP + 4);
    }
    b.fill(18, UP + 1, 3, 18, UP + 1, 5, B.WoodDark);
    b.fill(12, UP + 1, 4, 14, UP + 1, 4, B.WoodDark);
    b.set(12, UP + 2, 4, B.Lantern);
    b.fill(10, UP + 1, 3, 10, UP + 3, 3, B.WoodPlank);
    b.fill(9, UP + 1, 3, 9, UP + 3, 3, B.Crate);
    b.fill(15, UP + 1, 3, 16, UP + 3, 3, B.WoodPlank);
    b.set(13, UP + 5, 7, B.Lantern);
    // Bed under a canopy.
    b.fill(4, UP + 1, 3, 5, UP + 1, 5, B.Vermilion);
    b.fill(4, UP + 1, 3, 5, UP + 1, 3, B.Plaster);
    for (const z of [3, 5]) b.column(6, z, UP + 1, UP + 4, B.WoodDark);
    b.fill(4, UP + 5, 3, 6, UP + 5, 5, B.Vermilion);
    b.set(6, UP + 5, 7, B.Lantern);
    b.set(4, UP + 1, 9, B.GoldTrim);
    b.fixture('strongbox', { x: 4, y: UP + 1, z: 9 }, { x: 4, y: UP + 1, z: 9 });
    b.set(5, UP + 1, 9, B.Crate);
    b.set(21, UP + 5, 7, B.Lantern);

    // Tie beams the upstairs lanterns hang from.
    for (const x of [6, 13, 21]) b.fill(x, UP + 6, 3, x, UP + 6, 9, B.WoodDark);

    b.spot('courtyard', 13, 1, 13);
    b.spot('grand hall', 13, 1, 6);
    b.spot('kitchen', 6, 1, 6);
    b.spot('landing', 20, UP + 1, 7);
    b.spot('study', 13, UP + 1, 6);
    b.spot('balcony', 13, UP + 1, 11);
    b.spot('bedchamber', 6, UP + 1, 7);
  },
});
