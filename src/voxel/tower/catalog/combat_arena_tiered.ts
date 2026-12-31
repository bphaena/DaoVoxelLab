import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { MASONRY, arch, inlay, post, ring, shell, steps } from '../kit';

/**
 * Three levels. Terraces (feet 4) flank the floor on wide stairs; from them, stairs climb to galleries
 * (feet 8) over both arches, each broken by a five-voxel jump. Beams with grapple rings cross it all.
 */
export const towerCombatArenaTiered = defineTowerModule({
  id: 'tower_combat_arena_tiered',
  name: 'Tiered Battle Hall',
  role: 'combat',
  size: [25, 25],
  height: 13,
  sockets: ['N', 'S'],
  build(b) {
    shell(b);
    arch(b, 'N');
    arch(b, 'S');
    const M = (x: number): number => 24 - x;

    for (const mx of [(x: number) => x, M]) {
      // ---- terrace, with a gilded lip and jade tiles let into its face
      for (let z = 1; z <= 23; z++)
        for (let x = 1; x <= 6; x++) {
          b.column(mx(x), z, 1, 2, x === 6 && z % 4 === 0 ? B.CobbleMossy : MASONRY);
          b.set(mx(x), 3, z, x === 6 ? B.GoldTrim : x === 1 || z === 1 || z === 23 ? B.RoofSlate : x % 4 === 3 && z % 4 === 2 ? B.CobbleMossy : B.PlazaTile);
        }
      // floor -> terrace: two treads, five wide
      steps(b, 2, 2, 1, (i, t) => [mx(8 - i), 12 + t], 1);
      for (let t = -2; t <= 2; t++) b.set(mx(6), 3, 12 + t, B.RoofSlate);
      // terrace -> galleries, along the outer wall
      for (const mz of [(z: number) => z, M]) {
        for (let i = 0; i < 3; i++)
          for (let x = 1; x <= 3; x++) {
            b.column(mx(x), mz(7 - i), 4, 4 + i, MASONRY);
            b.set(mx(x), 4 + i, mz(7 - i), x === 3 ? B.GoldTrim : B.RoofSlate);
          }
      }
    }

    // ---- galleries: slabs from the walls to the edge of the jump
    b.mirror4(1, 1, (sx, sz) => {
      const dx = sx < 12 ? 1 : -1, dz = sz < 12 ? 1 : -1;
      for (let i = 0; i <= 8; i++) for (let k = 0; k <= 3; k++) b.set(sx + dx * i, 7, sz + dz * k, i === 8 || k === 3 ? B.GoldTrim : i % 4 === 3 ? B.RoofRidge : B.WoodPlank);
      for (const i of [5, 8]) {
        const x = sx + dx * i, z = sz + dz * 3;
        b.column(x, z, b.get(x, 3, z) < 254 ? 4 : 1, 6, B.Vermilion);
        b.set(x, 6, z, B.RoofRidge);
      }
      // The inner posts hold a lamp out over the floor.
      const x = sx + dx * 8, z = sz + dz * 3;
      b.enemy(`gallery ${sx < 12 ? 'west' : 'east'} ${sz < 12 ? 'north' : 'south'}`, 'ranged', sx + dx * 6, 8, sz + dz);
      b.set(x, 5, z + dz, B.Lantern);
      b.set(x, 6, z + dz, B.RoofRidge);
      b.grapple(`gallery lip ${sx < 12 ? 'west' : 'east'} ${sz < 12 ? 'north' : 'south'}`, x, 7, z);
      post(b, sx, sz, 8, 11);
    });

    // ---- tie beams overhead
    for (const z of [8, 12, 16]) {
      b.fill(1, 10, z, 23, 10, z, B.WoodDark);
      for (const x of [1, 7, 17, 23]) b.set(x, 10, z, B.GoldTrim);
      ring(b, `beam ring ${z === 8 ? 'north' : z === 12 ? 'middle' : 'south'}`, 12, 9, z, 9);
    }

    inlay(b, 12, 12, 2.5, 3.5, B.GoldTrim);
    inlay(b, 12, 12, 0, 1.5, B.CobbleMossy);

    b.enemy('floor heart', 'elite', 12, 1, 12);
    b.enemy('floor north', 'melee', 10, 1, 8);
    b.enemy('floor south', 'melee', 14, 1, 16);
    b.enemy('west terrace', 'melee', 4, 4, 14);
    b.enemy('east terrace', 'melee', 20, 4, 10);
    b.chest('under the north-west gallery', 'common', 2, 4, 2);
    b.chest('under the south-east gallery', 'rare', 22, 4, 22, 2);
    b.prop('crate_and_barrel_stack', 4, 4, 17);
    b.prop('weapon_rack', 1, 4, 10, 3);
    b.prop('weapon_rack', 23, 4, 10, 1);
  },
});
