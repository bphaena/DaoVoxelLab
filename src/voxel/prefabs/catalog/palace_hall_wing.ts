import { BlockId as B } from '../../blocks';
import { SIDES, rotateXZ, socket, type Rotation } from '../schema';
import { DRESSED, defineBlueprint, rect } from '../builder';

/** Imperial hall with a covered portal on every side, so wings join into one palace. */
export const palaceHallWing = defineBlueprint({
  id: 'palace_hall_wing',
  name: 'Palace Hall Wing',
  footprint: 'L_SQ',
  height: 26,
  placement: 'surface',
  category: 'palace',
  sockets: SIDES.map((s) => socket(s, 11, 'corridor')),
  build(b) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.walls(rect(3, 3, 19, 19), 1, 7, {
      corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, windowRows: [3, 4, 5], windowHalf: 0,
    });
    b.slab(rect(4, 4, 18, 18), 0, B.PlazaTile);
    b.roof(rect(1, 1, 21, 21), 8, { rise: [0, 1, 0, 1], hole: rect(6, 6, 16, 16), maxSteps: 4, horn: 3, lantern: B.Lantern });

    // ---- clerestory on the inner colonnade, crown roof
    b.walls(rect(6, 6, 16, 16), 8, 13, {
      corner: B.Vermilion, post: B.Vermilion, bay: 3, fill: B.PlasterWarm, base: B.WoodDark, beam: B.GoldTrim, windowRows: [4, 5],
    });
    b.roof(rect(3, 3, 19, 19), 14, { rise: [0, 1, 1, 0, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });
    b.meetRoof(rect(6, 6, 16, 16), 13);

    for (const r of [0, 1, 2, 3] as Rotation[]) {
      // Authored for the north side, then turned.
      const at = (x: number, y: number, z: number, id: number) => {
        const c = rotateXZ(x, z, 23, 23, r);
        b.set(c.x, y, c.z, id);
      };
      const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number) => {
        for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) at(x, y, z, id);
      };
      // ---- portal: a covered passage from the hall to the footprint's edge
      box(10, 1, 0, 12, 4, 3, B.Air);
      box(10, 0, 0, 12, 0, 3, B.Vermilion);
      for (const x of [9, 13]) {
        box(x, 1, 0, x, 1, 3, B.Stone);
        box(x, 2, 0, x, 4, 3, B.PaperScreen);
        box(x, 2, 0, x, 4, 0, B.Vermilion);
        box(x, 2, 3, x, 4, 3, B.Vermilion);
      }
      box(9, 5, 0, 13, 5, 3, B.WoodDark);
      at(11, 5, 0, B.GoldTrim);
      at(11, 5, 3, B.GoldTrim);
      box(8, 6, 0, 14, 6, 2, B.RoofSlate);
      box(8, 6, 0, 14, 6, 0, B.RoofRidge);
      box(8, 7, 0, 8, 7, 0, B.GoldTrim);
      box(14, 7, 0, 14, 7, 0, B.GoldTrim);
      box(10, 7, 0, 12, 7, 2, B.RoofRidge);
      at(8, 3, 0, B.Lantern);
      at(14, 3, 0, B.Lantern);
      // ---- balustraded corner terrace with a lamp
      box(0, 1, 0, 6, 1, 0, B.Stone);
      box(16, 1, 0, 22, 1, 0, B.Stone);
      at(1, 1, 1, B.Stone);
      box(1, 2, 1, 1, 3, 1, B.WoodDark);
      at(1, 4, 1, B.Lantern);
      at(1, 5, 1, B.RoofRidge);
      // ---- carpet to the middle of the hall
      box(10, 0, 4, 12, 0, 9, B.Vermilion);
      box(9, 0, 4, 9, 0, 9, B.WoodDark);
      box(13, 0, 4, 13, 0, 9, B.WoodDark);
      // ---- colonnade under the clerestory
      for (const x of [6, 9, 13]) {
        at(x, 1, 6, B.Stone);
        box(x, 2, 6, x, 7, 6, B.Vermilion);
        at(x, 6, 6, B.GoldTrim);
      }
      // ---- standing lamp inside the colonnade, seats and shelves in the aisle corner
      at(8, 1, 8, B.IronBlock);
      at(8, 2, 8, B.WoodDark);
      at(8, 3, 8, B.Lantern);
      box(4, 1, 4, 4, 3, 5, B.WoodPlank);
      at(4, 2, 4, B.Crate);
      at(5, 1, 4, B.WoodPlank);
      at(6, 1, 4, B.WoodDark);
      at(6, 2, 4, B.BlossomLeaves);
      at(16, 1, 4, B.WoodDark);
      at(16, 2, 4, B.GoldTrim);
    }
    // ---- crown ridge: sets the hall apart from the lesser two-tier pavilions
    b.fill(8, 18, 11, 14, 20, 11, B.RoofRidge);
    b.fill(7, 18, 11, 15, 18, 11, B.RoofRidge);
    b.fill(8, 21, 11, 14, 21, 11, B.GoldTrim);
    for (const x of [8, 14]) b.set(x, 22, 11, B.GoldTrim);
    b.finial(11, 22, 11);

    // ---- medallion floor and chandelier
    b.slab(rect(9, 9, 13, 13), 0, B.Stone);
    b.ring(rect(9, 9, 13, 13), 0, B.GoldTrim);
    b.slab(rect(10, 10, 12, 12), 0, B.Vermilion);
    b.set(11, 0, 11, B.GoldTrim);
    b.fill(7, 13, 11, 15, 13, 11, B.WoodDark);
    b.fill(11, 13, 7, 11, 13, 15, B.WoodDark);
    b.hang(11, 12, 9, 11);
    for (const [x, z] of [[9, 11], [13, 11], [11, 9], [11, 13]]) b.hang(x, 12, 11, z);

    b.spot('audience', 11, 1, 11);
    b.spot('north aisle', 11, 1, 5);
    b.spot('gallery', 5, 1, 9);
  },
});
