import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { MASONRY, arch, inlay, ring, runPanel, shell } from '../kit';
import type { Rotation } from '../../prefabs/schema';
import { rotateXZ } from '../../prefabs/schema';

/** Sill of the upper arch above the floor. */
export const SHAFT_RISE = 12;

/**
 * Twelve voxels up. A three-wide stair winds once and a quarter round the walls; prows at its corners
 * let a jumper cut across, wall panels carry a runner past whole flights, and rings hang down the middle.
 */
export const towerVerticalShaft = defineTowerModule({
  id: 'tower_vertical_shaft',
  name: 'Vertical Shaft',
  role: 'traversal',
  size: [17, 17],
  height: 22,
  sockets: ['S', ['N', SHAFT_RISE]],
  build(b) {
    shell(b);

    /** Column `i` steps along a wall (0 = the corner it starts from), `t` out from the wall (0..2). Legs run W, N, E, S, W. */
    const leg = (n: number, i: number, t: number): { x: number; z: number } => rotateXZ(1 + t, 15 - i, 17, 17, (n % 4) as Rotation);
    const slab = (x: number, y: number, z: number, lip: boolean): void => {
      b.set(x, y, z, lip ? B.GoldTrim : B.RoofSlate);
      if (y > 1 && b.get(x, y - 1, z) >= 254) b.set(x, y - 1, z, MASONRY);
    };
    // Height of the tread at step i of each leg: landings at the corners, risers spread between them.
    const RISERS: readonly (readonly number[])[] = [[3, 5, 7, 9], [5, 9], [5, 9], [5, 9], [4, 7]];
    let h = 0;
    RISERS.forEach((risers, n) => {
      const from = n === 0 ? 0 : 3, last = n === 4 ? 12 : 14;
      for (let i = from; i <= last; i++) {
        if (risers.includes(i)) h++;
        if (h === 0) continue;
        for (let t = 0; t < 3; t++) {
          const c = leg(n, i, t);
          slab(c.x, h, c.z, t === 2 && i > 2 && i < 12);
        }
      }
      // ---- prow at the corner this leg ends in
      if (n < 4) {
        for (const [i, t] of [[11, 3], [11, 4], [12, 3], [10, 3]] as const) {
          const c = leg(n, i, t);
          b.set(c.x, h, c.z, B.RoofRidge);
        }
        const tip = leg(n, 11, 4);
        b.set(tip.x, h, tip.z, B.GoldTrim);
        b.grapple(`prow ${n + 1}`, tip.x, h, tip.z);
      }
    });
    // ---- the top landing, the width of the upper arch and more
    for (let x = 1; x <= 12; x++) for (let z = 1; z <= 3; z++) slab(x, SHAFT_RISE, z, z === 3);

    arch(b, 'S');
    arch(b, 'N', SHAFT_RISE);

    // ---- run panels on the walls each flight leaves bare
    runPanel(b, 'E', -5, 5, 11, 15);
    runPanel(b, 'S', -5, 5, 13, 17);
    runPanel(b, 'W', -5, 1, 5, 8);

    // ---- the well: a spirit lamp on the floor, rings on chains
    inlay(b, 8, 8, 0, 3.4, B.RoofSlate);
    inlay(b, 8, 8, 2.5, 3.4, B.GoldTrim);
    b.set(8, 0, 8, B.SpiritLantern);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.set(8 + dx, 0, 8 + dz, B.SpiritCrystal);
    ring(b, 'high ring', 8, 18, 8);
    ring(b, 'east ring', 11, 14, 7);
    ring(b, 'west ring', 6, 11, 10);
    b.set(8, 19, 8, B.Lantern); // a lamp on the long chain
    // lamps under the turns of the stair
    for (const [x, y, z] of [[1, 9, 8], [15, 10, 8], [8, 11, 15], [15, 4, 5]] as const) {
      if (b.get(x, y, z) >= 254) b.set(x, y, z, B.SpiritLantern);
    }

    b.enemy('well floor', 'melee', 10, 1, 9);
    b.enemy('north-east landing', 'ranged', 14, 7, 2);
    b.enemy('south-east landing', 'ranged', 14, 9, 14);
    b.enemy('upper landing', 'elite', 5, SHAFT_RISE + 1, 2);
    b.chest('foot of the well', 'common', 13, 1, 13, 1);
    b.chest('upper landing', 'rare', 11, SHAFT_RISE + 1, 2);
    b.prop('spirit_crystal_cluster', 4, 1, 4);
  },
});
