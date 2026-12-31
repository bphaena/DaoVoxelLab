import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { arch, banner, cornerPiers, inlay, pillar, shell } from '../kit';

/** Open fighting floor round a taiji ring. Four pillars break lines of sight; five clear voxels pass behind each. */
export const towerCombatArenaSquare = defineTowerModule({
  id: 'tower_combat_arena_square',
  name: 'Four Pillar Arena',
  role: 'combat',
  size: [25, 25],
  height: 11,
  sockets: ['N', 'E', 'S', 'W'],
  build(b) {
    shell(b);
    cornerPiers(b);
    for (const s of ['N', 'E', 'S', 'W'] as const) {
      arch(b, s);
      for (const t of [-8, 8]) banner(b, s, t, 2, 6, 1);
    }

    // ---- taiji: the two halves chase each other round the middle
    inlay(b, 12, 12, 0, 5.6, (x, _y, z) => {
      const dx = x - 12, dz = z - 12, r = Math.hypot(dx, dz);
      if (r >= 4.6) return B.GoldTrim;
      if (Math.hypot(dx, dz + 2) < 0.9) return B.PlasterWarm;
      if (Math.hypot(dx, dz - 2) < 0.9) return B.RoofRidge;
      if (Math.hypot(dx, dz + 2) < 2.4) return B.RoofRidge;
      if (Math.hypot(dx, dz - 2) < 2.4) return B.PlasterWarm;
      return dx < 0 ? B.RoofRidge : B.PlasterWarm;
    });

    b.mirror4(7, 7, (x, z) => {
      pillar(b, x, z, 1, 9);
      b.landmark(`cover pillar ${x < 12 ? 'west' : 'east'} ${z < 12 ? 'north' : 'south'}`, x - 1, 1, z - 1, x + 1, 9, z + 1);
      const sx = x < 12 ? 1 : -1, sz = z < 12 ? 1 : -1;
      b.set(x + sx, 5, z + sz, B.Lantern); // tucked in the corner of the cross shaft, facing the ring
      b.grapple(`${x < 12 ? 'west' : 'east'} ${z < 12 ? 'north' : 'south'} capital`, x + sx, 9, z + sz);
      b.enemy(`flank ${x < 12 ? 'west' : 'east'} ${z < 12 ? 'north' : 'south'}`, 'melee', x < 12 ? 3 : 21, 1, z < 12 ? 10 : 14);
    });
    b.enemy('ring north', 'melee', 12, 1, 8);
    b.enemy('ring heart', 'elite', 12, 1, 12);
    b.enemy('corner archer', 'ranged', 4, 1, 4);

    b.chest('north-east corner', 'common', 20, 1, 3);
    b.chest('south-west corner', 'rare', 4, 1, 21, 2);
    b.prop('weapon_rack', 17, 1, 1);
    b.prop('weapon_rack', 3.5, 1, 23, 2);
    b.prop('training_dummy', 21, 1, 20, 1);
  },
});
