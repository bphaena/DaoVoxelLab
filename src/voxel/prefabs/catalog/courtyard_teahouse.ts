import { BlockId as B } from '../../blocks';
import { socket } from '../schema';
import { DRESSED, defineBlueprint, rect } from '../builder';

/** Two-tier tea pavilion: lantern veranda all the way round, paper-screen room, open rafters. */
export const courtyardTeahouse = defineBlueprint({
  id: 'courtyard_teahouse',
  name: 'Courtyard Teahouse',
  footprint: 'M_SQ',
  height: 20,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('N', 7), socket('S', 7)],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, B.WoodPlank);
    b.ring(rect(0, 0, 14, 14), 0, DRESSED);
    b.carve(rect(0, 0, 14, 14), 1, 4);

    // ---- veranda: vermilion posts, beam, a paper lantern in every side bay
    b.ring(rect(1, 1, 13, 13), 5, B.WoodDark);
    for (const x of [1, 5, 9, 13]) {
      for (const z of [1, 5, 9, 13]) {
        if (x !== 1 && x !== 13 && z !== 1 && z !== 13) continue;
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 5, B.Vermilion);
      }
    }
    for (const a of [3, 11]) {
      for (const s of [1, 13]) {
        b.set(a, 4, s, B.Lantern);
        b.set(s, 4, a, B.Lantern);
      }
    }

    // ---- tea room
    b.walls(rect(3, 3, 11, 11), 1, 6, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.Plaster, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3, 4], window: B.PaperScreen,
    });
    b.slab(rect(4, 4, 10, 10), 0, B.WoodPlank);
    b.doorway(7, 1, 11, 'S', { lantern: null });
    b.doorway(7, 1, 3, 'N', { lantern: null });

    // ---- lower roof, clerestory, upper roof
    b.roof(rect(0, 0, 14, 14), 6, { rise: [0, 1, 1], hole: rect(4, 4, 10, 10), maxSteps: 3 });
    for (const x of [0, 14]) for (const z of [0, 14]) b.set(x, 5, z, B.Lantern);
    b.walls(rect(4, 4, 10, 10), 7, 9, {
      corner: B.Vermilion, post: B.Vermilion, bay: 3, fill: B.PaperScreen, base: B.WoodDark, beam: B.PaperScreen,
    });
    b.roof(rect(2, 2, 12, 12), 10, { rise: [0, 1, 1, 1, 1], lantern: B.Lantern });

    // ---- rafters and lantern cluster
    b.fill(5, 7, 7, 9, 7, 7, B.WoodDark);
    b.fill(7, 7, 5, 7, 7, 9, B.WoodDark);
    for (const [x, z] of [[7, 7], [5, 7], [9, 7]]) b.set(x, 6, z, B.Lantern);

    // ---- four low tea tables with cushions let into the floor
    for (const x of [5, 9]) {
      for (const z of [5, 9]) {
        b.set(x, 1, z, B.WoodDark);
        b.set(x === 5 ? 4 : 10, 0, z, B.Vermilion);
        b.set(x, 0, z + 1, B.Vermilion);
        b.set(x, 0, z - 1, B.Vermilion);
      }
    }
    b.fill(6, 0, 7, 8, 0, 7, B.PlazaTile);
    // ---- plum bonsai on side stands
    for (const x of [4, 10]) {
      b.set(x, 1, 7, B.WoodDark);
      b.set(x, 2, 7, B.BlossomLeaves);
    }

    b.spot('tea room', 7, 1, 7);
    b.spot('window table', 4, 1, 5);
    b.spot('garden table', 10, 1, 9);
    b.spot('veranda', 2, 1, 7);
  },
});
