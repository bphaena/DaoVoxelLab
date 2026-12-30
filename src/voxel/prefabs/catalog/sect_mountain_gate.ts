import { BlockId as B } from '../../blocks';
import { socket } from '../schema';
import { DRESSED, defineBlueprint, mix, rect } from '../builder';

/** Feet height on the gate terrace (two steps above the road on either side). */
const T = 3;

/** Grand paifang: three roofs over vermilion columns, guard rooms, ceremonial steps front and back. */
export const sectMountainGate = defineBlueprint({
  id: 'sect_mountain_gate',
  name: 'Sect Mountain Gate',
  footprint: 'L_RECT',
  height: 28,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('N', 13, 'arch'), socket('S', 13, 'arch')],
  build(b) {
    // ---- paving, terrace, steps
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.fill(1, 1, 2, 25, 2, 14, DRESSED);
    b.fill(9, 0, 0, 17, 0, 16, B.PlazaTile);
    b.fill(9, 1, 1, 17, 1, 1, B.PlazaTile);
    b.fill(9, 1, 15, 17, 1, 15, B.PlazaTile);
    b.fill(10, 2, 2, 16, 2, 14, mix(B.PlazaTile, B.Stone, 0.12));
    b.fill(13, 2, 2, 13, 2, 14, B.Stone);
    b.carve(rect(10, 0, 16, 0), 1, 6);
    b.carve(rect(10, 16, 16, 16), 1, 6);
    b.carve(rect(10, 1, 16, 1), 2, 6);
    b.carve(rect(10, 15, 16, 15), 2, 6);
    b.carve(rect(10, 2, 16, 14), T, T + 6);

    b.mirrorX((mx) => {
      const box = (x0: number, z0: number, x1: number, z1: number) => rect(Math.min(mx(x0), mx(x1)), z0, Math.max(mx(x0), mx(x1)), z1);
      const west = mx(0) === 0;
      // ---- great columns
      for (const z of [5, 10]) {
        b.fill(mx(8), T, z, mx(9), T, z + 1, B.Stone);
        b.fill(mx(8), T + 1, z, mx(9), 12, z + 1, B.Vermilion);
        b.fill(mx(8), T + 1, z, mx(9), T + 1, z + 1, B.GoldTrim);
        b.fill(mx(8), 10, z, mx(9), 10, z + 1, B.GoldTrim);
      }
      // ---- guard room, open to the gateway
      b.carve(box(6, 7, 9, 9), T, T + 3);
      b.walls(box(1, 5, 5, 11), T, T + 4, {
        corner: B.Vermilion, post: B.WoodDark, bay: 3, fill: B.PlasterWarm, base: B.Stone, beam: B.WoodDark, windowRows: [2, 3], windowHalf: 0,
      });
      b.doorway(mx(5), T, 8, west ? 'E' : 'W', { plaque: false });
      b.roof(box(0, 3, 6, 13), T + 5, { rise: [0, 1, 1], lantern: null });
      b.fill(mx(1), T + 5, 8, mx(5), T + 5, 8, B.WoodDark);
      b.set(mx(3), T + 4, 8, B.Lantern);
      b.fill(mx(2), T, 6, mx(3), T, 6, B.WoodPlank);
      b.fill(mx(2), T, 10, mx(3), T, 10, B.WoodDark);
      b.set(mx(2), T + 1, 10, B.IronBlock);
      b.set(mx(3), T + 1, 10, B.TrainingPost);
      // ---- balustrade and step lanterns
      for (const z of [2, 14]) {
        for (let x = 1; x <= 8; x++) b.set(mx(x), T, z, x % 2 === 1 ? B.Stone : B.Cobble);
        b.lanternPost(mx(8), T, z);
      }
      // ---- guardian lions below the steps
      for (const [zb, zh] of [[15, 16], [1, 0]]) {
        b.fill(mx(6), 1, zb, mx(7), 1, zh, B.RoofRidge); // plinth
        b.fill(mx(6), 2, zb, mx(7), 3, zb, B.Stone); // haunches and mane
        b.set(mx(6), 2, zh, B.Stone); // foreleg, the other paw on a gold ball
        b.set(mx(7), 2, zh, B.GoldTrim);
        b.fill(mx(6), 3, zh, mx(7), 4, zh, B.PlazaTile); // head, held high
      }
      // ---- pairs of lanterns in the central bay
      for (const z of [6, 10]) b.hang(mx(11), 11, 9, z);
    });

    // ---- lintels, name board, coffered ceiling
    b.fill(7, 11, 5, 19, 12, 11, B.WoodDark);
    b.carve(rect(10, 6, 16, 10), 11, 11);
    for (const z of [5, 11]) {
      b.fill(7, 11, z, 19, 11, z, B.Vermilion);
      for (let x = 7; x <= 19; x++) b.set(x, 12, z, x % 3 === 1 ? B.GoldTrim : B.PlasterWarm);
    }
    for (const z of [4, 12]) {
      b.fill(11, 10, z, 15, 12, z, B.WoodDark);
      b.fill(12, 11, z, 14, 11, z, B.GoldTrim);
    }
    b.mirrorX((mx) => {
      for (const z of [6, 10]) b.set(mx(11), 11, z, B.WoodDark);
    });

    // ---- main roof, lantern storey, crown roof
    b.fill(7, 13, 4, 19, 13, 12, B.WoodDark);
    b.roof(rect(4, 2, 22, 14), 14, { rise: [0, 1, 1], hole: rect(8, 6, 18, 10), maxSteps: 3, horn: 3, lantern: B.Lantern });
    b.walls(rect(8, 6, 18, 10), 14, 18, {
      corner: B.Vermilion, post: B.Vermilion, bay: 2, fill: B.PaperScreen, base: B.WoodDark, baseRows: 2, beam: B.GoldTrim,
    });
    b.set(13, 17, 8, B.Lantern);
    b.set(13, 18, 8, B.WoodDark);
    b.roof(rect(5, 3, 21, 13), 19, { rise: [0, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });
    b.meetRoof(rect(8, 6, 18, 10), 18);
    b.fill(9, 19, 8, 17, 19, 8, B.WoodDark);

    b.spot('gateway', 13, T, 8);
    b.spot('west guard', 3, T, 8);
    b.spot('east guard', 23, T, 8);
  },
});
