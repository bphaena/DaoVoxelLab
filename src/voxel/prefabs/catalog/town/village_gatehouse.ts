import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, RUBBLE, defineBlueprint, mix, rect } from '../../builder';
import { beam } from './kit';

/** Floor layer of the guard walk; feet up there are at UP + 1. */
const UP = 7;

/** Village entrance: two rubble towers, a timber-roofed guard walk across the arch, a watch fire in an iron basket. */
export const villageGatehouse = defineBlueprint({
  id: 'village_gatehouse',
  name: 'Village Gatehouse',
  footprint: 'M_RECT',
  height: 20,
  placement: 'surface',
  category: 'defense',
  sockets: [socket('N', 9, 'arch'), socket('S', 9, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, RUBBLE);
    b.slab(rect(7, 0, 11, 12), 0, mix(B.PlazaTile, B.Cobble, 0.2));
    b.carve(rect(7, 0, 11, 12), 1, 6);
    b.carve(rect(0, 0, 18, 1), 1, 5);
    b.carve(rect(0, 11, 18, 12), 1, 5);

    b.mirrorX((mx) => {
      const west = mx(0) === 0;
      const box = (x0: number, z0: number, x1: number, z1: number) => rect(Math.min(mx(x0), mx(x1)), z0, Math.max(mx(x0), mx(x1)), z1);
      // ---- tower: battered stone, arrow slits, a guard room entered from the gateway
      b.walls(box(1, 2, 6, 10), 1, UP - 1, {
        corner: B.Stone, post: B.Cobble, bay: 4, fill: RUBBLE, base: B.Stone, baseRows: 2, beam: B.Stone, windowRows: [4], window: B.PaperScreen, windowHalf: 0,
      });
      b.slab(box(2, 3, 5, 9), 0, B.WoodPlank);
      for (const z of [1, 11]) for (const x of [1, 6]) b.fill(mx(x), 1, z, mx(x), 3, z, B.Stone);
      b.doorway(mx(6), 1, 6, west ? 'E' : 'W', { lantern: null, plaque: false });
      // Stub where the village wall ties in.
      b.fill(mx(0), 1, 5, mx(0), 5, 7, RUBBLE);
      b.fill(mx(0), 6, 5, mx(0), 6, 7, B.RoofRidge);
      // ---- gate leaves standing open against the tower, iron-studded
      for (const z of [2, 10]) b.fill(mx(7), 1, z, mx(7), 5, z + (z === 2 ? 1 : -1), (_x, y) => (y === 3 ? B.IronBlock : B.WoodDark));
      // ---- war banners and lanterns either side of the arch, both faces
      for (const z of [1, 11]) {
        b.fill(mx(3), 3, z, mx(4), 6, z, B.Vermilion);
        b.fill(mx(3), 6, z, mx(4), 6, z, B.WoodDark);
        b.set(mx(3), 4, z, B.GoldTrim);
        b.set(mx(4), 4, z, B.GoldTrim);
        b.set(mx(6), 4, z, B.Lantern);
      }
    });

    // ---- arch: deck beams over the road, corners rounded, a name board on each face
    b.slab(rect(1, 2, 17, 10), UP, B.WoodPlank);
    b.ring(rect(1, 2, 17, 10), UP, B.WoodDark);
    for (const z of [2, 10]) {
      b.fill(7, 6, z, 11, 6, z, B.Stone);
      for (const x of [7, 11]) b.set(x, 5, z, B.Stone);
      b.fill(8, 6, z === 2 ? 1 : 11, 10, 7, z === 2 ? 1 : 11, B.WoodDark);
      b.set(9, 6, z === 2 ? 1 : 11, B.GoldTrim);
      b.set(9, 7, z === 2 ? 1 : 11, B.GoldTrim);
    }
    for (const x of [7, 11]) b.fill(x, 6, 2, x, 6, 10, B.WoodDark);
    beam(b, 8, 6, 10, 6, 6, [[9, 6]]);

    // ---- guard walk: crenellated parapet, vermilion posts, hipped roof
    b.carve(rect(1, 2, 17, 10), UP + 1, UP + 5);
    for (let x = 1; x <= 17; x++) for (const z of [2, 10]) b.fill(x, UP + 1, z, x, UP + (x % 2 ? 2 : 1), z, B.Stone);
    for (let z = 3; z <= 9; z++) for (const x of [1, 17]) b.fill(x, UP + 1, z, x, UP + (z % 2 ? 1 : 2), z, B.Stone);
    for (const x of [1, 5, 9, 13, 17]) for (const z of [2, 10]) b.column(x, z, UP + 2, UP + 5, B.Vermilion);
    for (const x of [1, 17]) b.column(x, 6, UP + 2, UP + 5, B.Vermilion);
    b.ring(rect(1, 2, 17, 10), UP + 6, B.WoodDark);
    b.roof(rect(0, 1, 18, 11), UP + 7, { rise: [0, 1, 1, 0, 1], horn: 3, lantern: null });
    for (const x of [3, 7, 11, 15]) for (const z of [2, 10]) b.set(x, UP + 5, z, B.Lantern);
    // The tower ends are walled in, with a lookout under each lamp.
    b.mirrorX((mx) => {
      for (const z of [2, 10]) b.fill(mx(1), UP + 1, z, mx(5), UP + 2, z, DRESSED);
      b.fill(mx(1), UP + 1, 2, mx(1), UP + 2, 10, DRESSED);
      for (const z of [2, 10]) {
        b.fill(mx(2), UP + 3, z, mx(4), UP + 4, z, B.PlasterWarm);
        b.set(mx(3), UP + 4, z, B.Air); // lookout
      }
    });
    // Watch fire.
    b.set(15, UP + 1, 6, B.IronBlock);
    b.set(15, UP + 2, 6, B.OvenGlow);
    beam(b, 9, 3, 9, 9, UP + 6, [[9, 6]]);
    b.fill(7, UP + 1, 3, 8, UP + 1, 3, B.Crate);
    b.set(12, UP + 1, 3, B.TrainingPost);
    b.set(12, UP + 2, 3, B.IronBlock);

    // ---- west tower: stair up to the walk
    for (let i = 1; i < UP; i++) b.fill(2, 1, 10 - i, 3, i, 10 - i, B.WoodPlank);
    b.carve(rect(2, 4, 3, 7), UP, UP + 3);
    b.fill(4, UP + 1, 4, 4, UP + 1, 8, B.WoodDark);
    b.fill(2, UP + 1, 8, 3, UP + 1, 8, B.WoodDark);
    b.set(5, 6, 4, B.Lantern);
    b.set(5, 1, 3, B.Crate);
    b.set(5, 1, 9, B.TrainingPost);
    b.set(5, 2, 9, B.IronBlock);
    // ---- east tower: guard room
    b.fill(15, 1, 3, 16, 1, 3, B.Vermilion);
    b.set(16, 1, 3, B.Plaster);
    b.fill(15, 3, 3, 16, 3, 3, B.Vermilion);
    b.set(16, 3, 3, B.Plaster);
    b.set(14, 6, 5, B.Lantern);
    b.fill(16, 1, 5, 16, 1, 6, B.WoodDark);
    b.set(16, 2, 6, B.Lantern);
    b.fill(13, 1, 9, 16, 1, 9, B.WoodDark);
    b.set(14, 2, 9, B.IronBlock);
    b.set(15, 2, 9, B.TrainingPost);
    b.set(16, 2, 9, B.IronBlock);
    b.set(16, 3, 9, B.GoldTrim);

    b.spot('gateway', 9, 1, 6);
    b.spot('guard room', 14, 1, 6);
    b.spot('stair foot', 4, 1, 7);
    b.spot('guard walk', 9, UP + 1, 6);
    b.spot('watch fire', 14, UP + 1, 6);
  },
});
