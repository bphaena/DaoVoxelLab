import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { CarveAir } from '../../prefabs/schema';
import { defineTowerModule } from '../builder';
import { MASONRY, PIT_ROCK, arch, ring, runPanel, shell } from '../kit';

const F = 9;

/**
 * A five-wide bridge with no rail over a nine-deep pit. A stone pillar stands off either flank, a hop or
 * a knockback away; rings hang above them. Whoever falls can climb out by the stairs in two corners.
 */
export const towerChasmBridge = defineTowerModule({
  id: 'tower_chasm_bridge',
  name: 'Chasm Bridge',
  role: 'traversal',
  size: [25, 17],
  height: 12,
  pit: F,
  sockets: ['E', 'W'],
  build(b) {
    shell(b);
    arch(b, 'E');
    arch(b, 'W');

    // ---- the pit: ragged rock walls that lean in as they go down
    for (let z = 1; z <= 15; z++)
      for (let x = 6; x <= 18; x++)
        for (let y = 1; y <= F; y++) {
          const edge = Math.min(x - 6, 18 - x, z - 1, 15 - z);
          const rock = edge === 0 && y <= 5 && hash(x >> 1, y >> 1, z >> 1, 421) < 0.62 - y * 0.09;
          b.set(x, y, z, rock ? PIT_ROCK : CarveAir);
        }
    for (let z = 1; z <= 15; z++) for (const x of [5, 19]) b.set(x, F, z, B.GoldTrim);
    // spirit veins glimmering at the bottom
    for (const [x, z] of [[8, 4], [9, 4], [9, 5], [15, 11], [16, 11], [15, 12], [12, 8], [16, 4], [8, 12], [10, 8], [7, 6], [17, 9], [14, 7]] as const) b.set(x, 0, z, B.SpiritCrystal);
    for (const [x, z, h] of [[9, 3, 2], [16, 12, 3], [15, 4, 1], [8, 11, 1]] as const) {
      b.column(x, z, 1, h, PIT_ROCK);
      b.set(x, h, z, B.SpiritCrystal);
    }

    // ---- the bridge: an arch of masonry, thin in the middle
    for (let x = 6; x <= 18; x++) {
      const d = Math.abs(x - 12), under = F - 1 - Math.round((d * d) / 7);
      for (let z = 6; z <= 10; z++) {
        for (let y = under; y < F; y++) b.set(x, y, z, z === 6 || z === 10 ? B.RoofSlate : MASONRY);
        b.set(x, F, z, z === 6 || z === 10 ? (d % 3 === 0 ? B.GoldTrim : B.RoofRidge) : z === 8 && d % 3 === 0 ? B.CobbleMossy : B.PlazaTile);
      }
    }
    // lamp standards on corbels, clear of the roadway
    b.mirror4(8, 5, (x, z) => {
      b.set(x, F, z, B.RoofRidge);
      b.column(x, z, F + 1, F + 2, B.Vermilion);
      b.set(x, F + 3, z, B.Lantern);
      b.set(x, F + 4, z, B.RoofRidge);
      b.set(x, F - 1, z, B.RoofRidge);
    });

    // ---- the two pillars
    for (const [z, name] of [[3, 'north'], [13, 'south']] as const) {
      b.fill(11, 1, z - 1, 13, F + 1, z + 1, (x, y, zz) => (y === F + 1 ? (x === 12 && zz === z ? B.CobbleMossy : B.GoldTrim) : y >= F - 1 ? B.RoofSlate : PIT_ROCK(x, y, zz)));
      ring(b, `${name} ring`, 12, F + 8, z);
      b.grapple(`${name} pillar`, 12, F + 1, z + (z < 8 ? 1 : -1));
      b.enemy(`${name} pillar`, 'ranged', 12, F + 2, z);
      b.landmark(`${name} pillar`, 11, 1, z - 1, 13, F + 1, z + 1);
    }

    // ---- ways out: a stair up the south-west corner, and its twin in the north-east
    for (let i = 0; i < 8; i++) for (const k of [0, 1]) for (const twin of [false, true]) {
      const x = twin ? 18 - i : 6 + i, z = twin ? 1 + k : 15 - k, top = F - 1 - i;
      if (x >= 11 && x <= 13 && k === 1) continue; // the pillar's foot
      b.column(x, z, 1, top, PIT_ROCK);
      b.set(x, top, z, B.RoofSlate);
      for (let y = top + 1; y <= F; y++) b.set(x, y, z, CarveAir);
    }

    // ---- both long walls are run-ups across the gap
    runPanel(b, 'N', -7, 7, F + 1, F + 5);
    runPanel(b, 'S', -7, 7, F + 1, F + 5);
    ring(b, 'crown ring', 12, F + 9, 8);

    b.enemy('west bank', 'melee', 4, F + 1, 5);
    b.enemy('east bank', 'melee', 20, F + 1, 11);
    b.enemy('mid-span', 'elite', 12, F + 1, 8);
    b.chest('west bank', 'common', 3, F + 1, 2);
    b.chest('pit floor', 'rare', 12, 1, 6);
    b.prop('crate_and_barrel_stack', 20, F + 1, 1);
    b.prop('stone_garden_lantern', 2, F + 1, 13);
  },
});
