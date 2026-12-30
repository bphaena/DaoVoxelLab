import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, hash, rect } from '../../builder';

const SCROLLS = [B.Plaster, B.PlasterWarm, B.TrainingPost, B.Vermilion];
const RACK = (x: number, y: number, z: number): number =>
  (x + z) % 3 === 0 || y % 2 === 0 ? B.WoodDark : SCROLLS[Math.floor(hash(x, y, z, 91) * SCROLLS.length)];

/**
 * County court. The magistrate looks down the axis of the hall from a raised bench; accuser and
 * accused kneel on their stones between two files of guards. Archive west, deliberation room east.
 */
export const magistrateCourtroomYamen = defineBlueprint({
  id: 'magistrate_courtroom_yamen',
  name: 'Magistrate Courtroom (Yamen)',
  footprint: 'L_RECT',
  height: 23,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 13)],
  build(b) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.walls(rect(1, 1, 25, 12), 1, 7, {
      corner: B.Vermilion, post: B.WoodDark, bay: 3, fill: B.Plaster, base: B.Stone, baseRows: 2, beam: B.WoodDark, windowRows: [3, 4, 5], windowHalf: 0,
    });
    b.slab(rect(8, 2, 18, 11), 0, B.PlazaTile);
    b.slab(rect(2, 2, 6, 11), 0, B.WoodPlank);
    b.slab(rect(20, 2, 24, 11), 0, B.WoodPlank);

    // ---- wide skirt roof, clerestory and a high crown over the court itself
    b.roof(rect(0, 0, 26, 14), 8, { rise: [0, 1, 0, 1], hole: rect(6, 4, 20, 10), maxSteps: 4, horn: 3, lantern: null });
    b.walls(rect(6, 4, 20, 10), 8, 13, {
      corner: B.Vermilion, post: B.Vermilion, bay: 2, fill: B.PaperScreen, base: B.WoodDark, baseRows: 3, beam: B.WoodDark,
    });
    b.roof(rect(3, 1, 23, 13), 14, { rise: [0, 1, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });
    b.meetRoof(rect(6, 4, 20, 10), 13);
    b.fill(9, 20, 7, 17, 20, 7, B.RoofRidge);
    b.set(13, 21, 7, B.GoldTrim);

    // ---- partitions with a doorway to each side room
    for (const [x, out] of [[7, 'W'], [19, 'E']] as const) {
      b.fill(x, 1, 2, x, 7, 11, (_x, y, z) => (z % 3 === 2 || y === 7 ? B.WoodDark : y === 1 ? B.Stone : B.PlasterWarm));
      b.doorway(x, 1, 9, out, { lantern: null });
    }

    // ---- front: veranda of vermilion columns, name board, grievance drum, stone lions
    b.doorway(13, 1, 12, 'S', { jamb: B.Vermilion });
    b.carve(rect(1, 13, 25, 16), 1, 6);
    b.fill(12, 0, 12, 14, 0, 16, B.PlazaTile);
    b.fill(2, 7, 14, 24, 7, 14, B.WoodDark);
    for (const x of [2, 6, 10, 16, 20, 24]) {
      b.set(x, 1, 14, B.Stone);
      b.column(x, 14, 2, 7, B.Vermilion);
      b.set(x, 6, 14, B.GoldTrim);
    }
    b.fill(11, 6, 14, 15, 7, 14, B.WoodDark);
    b.fill(12, 6, 14, 14, 6, 14, B.GoldTrim);
    for (const x of [4, 8, 18, 22]) b.set(x, 6, 14, B.Lantern);
    b.fill(3, 1, 14, 4, 1, 14, B.WoodDark); // drum the wronged may beat
    b.fill(3, 2, 14, 4, 3, 14, B.Vermilion);
    b.set(4, 4, 14, B.GoldTrim);
    b.mirrorX((mx) => {
      b.fill(mx(9), 1, 15, mx(10), 1, 16, B.RoofRidge); // plinth
      b.fill(mx(9), 2, 15, mx(10), 3, 15, B.Stone); // haunches and mane
      b.set(mx(9), 2, 16, B.Stone);
      b.set(mx(10), 2, 16, B.GoldTrim);
      b.fill(mx(9), 3, 16, mx(10), 4, 16, B.Plaster); // head
      b.lanternPost(mx(6), 1, 16);
    });

    // ---- the bench: dais, draped table, chair, sea-and-sun screen, hanging board
    b.fill(9, 1, 2, 17, 1, 5, B.WoodDark);
    b.fill(12, 1, 5, 14, 1, 5, B.Vermilion);
    b.fill(9, 1, 5, 9, 1, 5, B.GoldTrim);
    b.set(17, 1, 5, B.GoldTrim);
    b.fill(11, 2, 5, 15, 2, 5, B.WoodDark);
    b.fill(12, 2, 5, 14, 2, 5, B.Vermilion);
    b.set(11, 3, 5, B.Lantern);
    b.set(15, 3, 5, B.GoldTrim); // seal
    b.fill(10, 2, 2, 16, 6, 2, B.RoofSlate);
    b.fill(11, 4, 2, 15, 6, 2, B.PlasterWarm);
    b.fill(12, 5, 2, 14, 6, 2, B.Vermilion);
    b.set(13, 6, 2, B.GoldTrim);
    b.set(11, 3, 2, B.Plaster);
    b.set(14, 3, 2, B.Plaster);
    b.fill(10, 7, 2, 16, 7, 2, B.GoldTrim);
    b.set(13, 2, 3, B.Vermilion); // chair
    b.set(13, 3, 3, B.Vermilion);
    b.fill(10, 9, 4, 16, 10, 4, B.WoodDark); // "clear mirror on high"
    b.fill(11, 9, 5, 15, 10, 5, B.WoodDark);
    b.fill(12, 9, 5, 14, 9, 5, B.GoldTrim);

    // ---- twin ceremonial banners beside the dais
    b.mirrorX((mx) => {
      b.fill(mx(8), 7, 5, mx(10), 7, 5, B.WoodDark); // crossbar
      b.fill(mx(8), 3, 5, mx(9), 6, 5, B.Vermilion);
      b.fill(mx(8), 3, 5, mx(9), 3, 5, B.GoldTrim);
      b.set(mx(8), 5, 5, B.GoldTrim);
    });
    // ---- guard colonnade: posts with staves of office and a lamp on each
    for (const x of [9, 17]) {
      for (const z of [7, 10]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 7, B.Vermilion);
        b.set(x, 6, z, B.GoldTrim);
      }
      b.fill(x, 8, 5, x, 8, 10, B.WoodDark);
      b.column(x, 10, 7, 8, B.Vermilion);
      b.set(x === 9 ? 10 : 16, 4, 7, B.Lantern);
      b.set(x === 9 ? 10 : 16, 4, 10, B.Lantern);
    }
    // ---- witness floor: the axis, and kneeling stones for accuser and accused
    b.fill(12, 0, 6, 14, 0, 11, B.Stone);
    b.fill(13, 0, 6, 13, 0, 11, B.RoofSlate);
    b.fill(11, 0, 8, 11, 0, 9, B.RoofRidge);
    b.fill(15, 0, 8, 15, 0, 9, B.Vermilion);
    b.ring(rect(11, 7, 15, 10), 0, (x, _y, z) => ((x === 11 || x === 15) && z >= 8 && z <= 9 ? (x === 11 ? B.RoofRidge : B.Vermilion) : B.Cobble));
    // ---- lantern wheel in the clerestory
    b.fill(7, 13, 7, 19, 13, 7, B.WoodDark);
    for (const x of [10, 16]) b.hang(x, 12, 9, 7);
    b.hang(13, 12, 8, 7);

    // ---- archive (west): case files floor to ceiling, evidence crates, clerk's desk
    b.fill(2, 1, 2, 2, 6, 7, RACK);
    b.fill(3, 1, 2, 6, 6, 2, RACK);
    b.fill(5, 1, 5, 6, 1, 5, B.WoodDark);
    b.set(6, 2, 5, B.Lantern);
    b.fill(2, 1, 10, 3, 1, 11, B.Crate);
    b.set(2, 2, 11, B.Crate);
    b.set(4, 1, 11, B.IronBlock);
    b.set(4, 7, 8, B.Lantern);
    // ---- deliberation room (east): round table, tea stand, screen
    b.fill(21, 1, 5, 23, 1, 6, B.WoodDark);
    b.set(22, 2, 5, B.Lantern);
    for (const [x, z] of [[20, 5], [24, 6], [21, 4], [23, 4], [22, 7]]) b.set(x, 0, z, B.Vermilion);
    b.fill(21, 1, 2, 23, 1, 2, B.WoodPlank);
    b.set(21, 2, 2, B.BlossomLeaves);
    b.set(23, 2, 2, B.GoldTrim);
    b.fill(24, 1, 10, 24, 3, 11, RACK);
    b.set(22, 7, 8, B.Lantern);
    // Ceiling joists the side-room lanterns hang from.
    b.fill(2, 8, 8, 5, 8, 8, B.WoodDark);
    b.fill(21, 8, 8, 24, 8, 8, B.WoodDark);

    b.spot('magistrate', 13, 2, 4);
    b.spot('accused', 11, 1, 8);
    b.spot('accuser', 15, 1, 8);
    b.spot('witness', 13, 1, 9);
    b.spot('west guard', 10, 1, 8);
    b.spot('east guard', 16, 1, 8);
    b.spot('clerk', 5, 1, 6);
    b.spot('deliberation', 22, 1, 8);
    b.spot('grievance drum', 4, 1, 15);
  },
});
