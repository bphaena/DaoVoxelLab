import { BlockId as B } from '../../../blocks';
import { SIDES, socket } from '../../schema';
import { DRESSED, defineBlueprint, rect } from '../../builder';

const ACROSS = { N: 13, E: 8, S: 13, W: 8 } as const;

/** Feasting hall for court balls: gilded eaves, four pairs of great doors, a stage under chandeliers. */
export const nobleBanquetHall = defineBlueprint({
  id: 'noble_banquet_hall',
  name: 'Noble Banquet Hall',
  footprint: 'L_RECT',
  height: 27,
  placement: 'surface',
  category: 'palace',
  sockets: SIDES.map((s) => socket(s, ACROSS[s], 'corridor')),
  build(b) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.walls(rect(2, 2, 24, 14), 1, 7, {
      corner: B.Vermilion, post: B.Vermilion, bay: 3, fill: B.PlasterWarm, base: B.WoodDark, beam: B.GoldTrim, windowRows: [3, 4, 5], window: B.PaperScreen, windowHalf: 1,
    });
    b.slab(rect(3, 3, 23, 13), 0, B.PlazaTile);

    // ---- gilded double eave
    b.roof(rect(0, 0, 26, 16), 8, { rise: [0, 1, 0, 1], hole: rect(6, 5, 20, 11), maxSteps: 4, horn: 3, trim: B.GoldTrim, tip: B.Vermilion });
    b.walls(rect(6, 5, 20, 11), 8, 14, {
      corner: B.Vermilion, post: B.Vermilion, bay: 2, fill: B.PaperScreen, base: B.WoodDark, baseRows: 3, beam: B.GoldTrim,
    });
    b.roof(rect(3, 2, 23, 14), 15, { rise: [0, 1, 1, 1, 1, 1], horn: 3, trim: B.GoldTrim, tip: B.Vermilion, lantern: B.Lantern });
    b.meetRoof(rect(6, 5, 20, 11), 14);
    b.finial(13, 21, 8, B.Lantern);

    // ---- grand double doors: gilded frames, leaves folded back flat against the wall
    const doors = [[13, 2, 'N', 1], [13, 14, 'S', -1], [2, 8, 'W', 1], [24, 8, 'E', -1]] as const;
    for (const [x, z, out, inward] of doors) {
      b.doorway(x, 1, z, out, { jamb: B.Vermilion });
      const alongX = out === 'N' || out === 'S';
      for (const t of [-3, -2, 2, 3]) {
        for (let y = 1; y <= 4; y++) {
          const id = y === 2 && Math.abs(t) === 2 ? B.GoldTrim : B.Vermilion;
          if (alongX) b.set(x + t, y, z + inward, id);
          else b.set(x + inward, y, z + t, id);
        }
      }
    }
    // Porch: colonnade at the edge, approaches kept clear.
    b.carve(rect(12, 0, 14, 1), 1, 4);
    b.carve(rect(12, 15, 14, 16), 1, 4);
    b.carve(rect(0, 7, 1, 9), 1, 4);
    b.carve(rect(25, 7, 26, 9), 1, 4);
    const post = (x: number, z: number) => {
      b.set(x, 1, z, B.Stone);
      b.column(x, z, 2, 7, B.Vermilion);
      b.set(x, 6, z, B.GoldTrim);
    };
    for (const z of [0, 16]) for (const x of [1, 6, 11, 15, 20, 25]) post(x, z);
    for (const x of [0, 26]) for (const z of [3, 6, 10, 13]) post(x, z);
    for (const z of [0, 16]) for (const x of [3, 8, 18, 23]) b.set(x, 7, z, B.Lantern);
    for (const x of [4, 9, 17, 22]) { // blossom troughs under the front eaves
      b.set(x, 1, 16, B.Brick);
      b.set(x, 2, 16, B.BlossomLeaves);
    }

    // ---- carpets from every door to the stage
    b.fill(12, 0, 0, 14, 0, 16, B.Vermilion);
    b.fill(0, 0, 7, 26, 0, 9, B.Vermilion);
    for (const x of [11, 15]) b.fill(x, 0, 3, x, 0, 13, B.GoldTrim);
    for (const z of [6, 10]) b.fill(3, 0, z, 23, 0, z, B.GoldTrim);

    // ---- stage: gold-rimmed, medallion in the middle
    b.slab(rect(10, 6, 16, 10), 1, B.PlazaTile);
    b.ring(rect(10, 6, 16, 10), 1, B.GoldTrim);
    b.slab(rect(12, 7, 14, 9), 1, B.Vermilion);
    b.set(13, 1, 8, B.GoldTrim);

    // ---- colonnade carrying the lantern storey
    for (const x of [6, 9, 17, 20]) {
      for (const z of [5, 11]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 8, B.Vermilion);
        b.set(x, 6, z, B.GoldTrim);
      }
    }

    // ---- four long tables laid for a feast, cushions let into the floor
    const DISHES = [B.GoldTrim, B.Air, B.Lantern, B.Plaster, B.Air, B.BlossomLeaves];
    for (const x0 of [4, 17]) {
      for (const z of [4, 12]) {
        for (let i = 0; i <= 5; i++) {
          b.set(x0 + i, 1, z, B.WoodDark);
          b.set(x0 + i, 2, z, DISHES[x0 === 4 ? i : 5 - i]);
          if (i % 2 === 0) for (const s of [-1, 1]) b.set(x0 + i, 0, z + s, B.BlossomLeaves);
        }
      }
    }
    // ---- sideboards with wine jars at the ends, flower stands in the corners
    for (const x of [3, 23]) {
      for (const z of [3, 13]) {
        b.set(x, 1, z, B.WoodDark);
        b.set(x, 2, z, B.BlossomLeaves);
      }
    }

    // ---- chandeliers: a great wheel over the stage, a smaller one over each wing
    b.fill(7, 14, 8, 19, 14, 8, B.WoodDark);
    const wheel = (cx: number, y: number, r: number) => {
      b.column(cx, 8, y + 1, 13, B.WoodDark);
      b.fill(cx - r, y, 8, cx + r, y, 8, B.GoldTrim);
      b.fill(cx, y, 8 - r, cx, y, 8 + r, B.GoldTrim);
      for (const [x, z] of [[cx - r, 8], [cx + r, 8], [cx, 8 - r], [cx, 8 + r]]) b.set(x, y - 1, z, B.Lantern);
      b.set(cx, y - 1, 8, B.Lantern);
    };
    wheel(13, 9, 2);
    wheel(8, 10, 1);
    wheel(18, 10, 1);

    b.spot('stage', 13, 2, 8);
    b.spot('north-west table', 6, 1, 3);
    b.spot('south-east table', 20, 1, 13);
    b.spot('dance floor west', 6, 1, 8);
    b.spot('dance floor east', 20, 1, 8);
  },
});
