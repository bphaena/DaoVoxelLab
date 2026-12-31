import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { LACQUER, defineSpacious, portal, posts, truss } from './kit';

/** Taiji on the boards round (cx, cz): 0 outside, else the block. */
function taiji(x: number, z: number, cx: number, cz: number, r: number): B {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
  if (d > r) return B.Air;
  if (d > r - 1) return B.Vermilion;
  const half = (r - 1) / 2;
  const north = Math.hypot(dx, dz + half), south = Math.hypot(dx, dz - half);
  if (north < 0.9) return B.RoofRidge;
  if (south < 0.9) return B.Plaster;
  return north < half ? B.Plaster : south < half ? B.RoofRidge : dx < 0 ? B.Plaster : B.RoofRidge;
}

/**
 * Sparring hall: seventeen by seventeen of bare boards, nothing on them and nothing hanging within
 * seven voxels. Everything a school needs stands against the walls. A clerestory crown lets the
 * light down on the ring.
 */
export const spaciousDojoHall = defineSpacious({
  id: 'spacious_dojo_hall',
  name: 'Hall of the Open Ring',
  footprint: 'L_SQ',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 11, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.fill(9, 0, 22, 13, 0, 22, B.PlazaTile);
    b.carve(rect(0, 22, 22, 22), 1, 7);
    const shell = rect(1, 1, 21, 21);
    b.walls(shell, 1, 7, { ...LACQUER, baseRows: 1, windowRows: [3, 4, 5], windowHalf: 1 });
    const crown = rect(5, 5, 17, 17);
    b.roof(rect(0, 0, 22, 22), 8, { rise: [0, 1, 1, 1], hole: crown, maxSteps: 4, horn: 3, lantern: null });
    b.walls(crown, 8, 14, { ...LACQUER, fill: B.PaperScreen, base: B.WoodDark, baseRows: 3, beam: B.GoldTrim });
    b.roof(rect(3, 3, 19, 19), 15, { rise: [0, 1, 1, 0, 1, 1, 1], horn: 3, lantern: B.Lantern });

    // ---- the floor: pale boards, dark border, the ring
    b.slab(rect(2, 2, 20, 20), 0, B.WoodDark);
    b.slab(rect(3, 4, 19, 20), 0, mix(B.TrainingPost, B.WoodPlank, 0.16, 8));
    b.ring(rect(3, 4, 19, 20), 0, B.WoodPlank);
    for (let z = 5; z <= 19; z++) for (let x = 4; x <= 18; x++) {
      const c = taiji(x, z, 11, 12, 6.3);
      if (c !== B.Air) b.set(x, 0, z, c);
    }

    portal(b, { x: 11, z: 21, out: 'S', half: 2, tall: 5, jamb: B.Vermilion, plaque: true, lantern: B.Lantern });
    posts(b, [[1, 22], [5, 22], [17, 22], [21, 22]], 7);
    b.fill(8, 7, 22, 14, 7, 22, B.WoodDark);
    b.fill(9, 7, 22, 13, 7, 22, B.GoldTrim);

    // ---- master's seat of honour: painted scroll and offering shelf in the middle of the back wall
    b.fill(10, 1, 2, 12, 1, 2, B.WoodDark);
    b.fill(10, 2, 1, 12, 5, 1, B.PaperScreen);
    b.fill(11, 3, 1, 11, 5, 1, B.RoofRidge);
    b.set(11, 2, 2, B.GoldTrim);
    for (const x of [9, 13]) b.set(x, 7, 2, B.Lantern);
    for (const x of [9, 13]) b.column(x, 1, 1, 7, B.Vermilion);
    // School colours between the windows, flat on the wall posts.
    for (const x of [1, 21]) for (const z of [5, 9, 13, 17]) b.column(x, z, 3, 6, z % 8 === 5 ? B.Vermilion : B.GoldTrim);

    // ---- trusses high under the crown, lamps well clear of flying kicks
    for (const z of [8, 11, 14]) truss(b, 'x', z, 6, 16, 11);
    for (const z of [8, 14]) for (const x of [7, 15]) k.lamp(x, z, 11);
    k.lamp(11, 11, 11);
    for (const [x, z] of [[2, 5], [2, 17], [20, 5], [20, 17]]) b.set(x, 7, z, B.Lantern);

    for (const s of [0, 1]) {
      const m = (x: number): number => (s ? 23 - x : x);
      k.flush('training_dummy', 'N', 2, m(3), { tag: 'training_dummy' });
      k.flush('weapon_rack', 'N', 2, m(7.75));
      k.flush('weapon_rack', s ? 'E' : 'W', s ? 20 : 2, 9);
      k.flush('weapon_rack', s ? 'E' : 'W', s ? 20 : 2, 14.5);
    }

    k.room('sparring floor', 'vault', rect(3, 4, 19, 20));
    k.room('perimeter', 'room', rect(2, 2, 20, 3));
    b.fixture('sparring ring', { x: 3, y: 1, z: 4 }, { x: 19, y: 7, z: 20 });
    b.spot('sparring ring', 11, 1, 12);
    b.spot('challenger', 7, 1, 13);
    b.spot('defender', 15, 1, 13);
    b.spot('master', 11, 1, 4);
    b.spot('wooden dummy', 3, 1, 5);
  },
});
