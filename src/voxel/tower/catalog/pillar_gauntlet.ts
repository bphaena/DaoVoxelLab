import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { MASONRY, arch, guardian, runner, shell } from '../kit';

/** Colonnade run end to end by a seven-wide nave. Archers' ledges (feet 5) sit over the side alcoves, one stair to each. */
export const towerPillarGauntlet = defineTowerModule({
  id: 'tower_pillar_gauntlet',
  name: 'Pillar Gauntlet',
  role: 'combat',
  size: [25, 17],
  height: 10,
  sockets: ['E', 'W'],
  build(b) {
    shell(b);
    runner(b, 'W', 23, B.PlasterWarm);
    for (let x = 4; x <= 20; x += 4) b.set(x, 0, 8, B.GoldTrim);
    arch(b, 'E');
    arch(b, 'W');

    b.mirror4(0, 0, (x0, z0) => {
      const X = (x: number): number => (x0 === 0 ? x : 24 - x), Z = (z: number): number => (z0 === 0 ? z : 16 - z);
      const where = `${x0 === 0 ? 'west' : 'east'} ${z0 === 0 ? 'north' : 'south'}`;
      // ---- paired columns, 2 x 2, base to cornice
      for (const x of [3, 8]) {
        for (const i of [0, 1]) for (const k of [3, 4]) {
          b.column(X(x + i), Z(k), 1, 8, B.Vermilion);
          b.set(X(x + i), 1, Z(k), B.RoofSlate);
          for (const y of [2, 7]) b.set(X(x + i), y, Z(k), B.GoldTrim);
          b.set(X(x + i), 8, Z(k), B.RoofRidge);
        }
      }
      // ---- the ledge: along the wall behind the columns, with a prow between them
      for (let x = 4; x <= 9; x++) for (const z of [1, 2]) b.set(X(x), 4, Z(z), B.WoodPlank);
      for (let x = 5; x <= 7; x++) for (const z of [3, 4]) b.set(X(x), 4, Z(z), z === 4 ? B.GoldTrim : B.WoodPlank);
      for (const x of [5, 7]) b.set(X(x), 5, Z(4), B.RoofSlate); // merlons: cover for whoever is up there
      // ---- its stair, tucked in the corner
      for (const x of [1, 2, 3]) for (const z of [1, 2]) {
        b.column(X(x), Z(z), 1, x, MASONRY);
        b.set(X(x), x, Z(z), B.RoofSlate);
      }
      b.set(X(8), 5, Z(5), B.Lantern);
      b.set(X(8), 6, Z(5), B.RoofRidge);
      b.enemy(`ledge ${where}`, 'ranged', X(6), 5, Z(2));
      b.grapple(`column ${where}`, X(8), 8, Z(4));
    });

    // ---- middle bays: a guardian in each, watching the nave
    for (const [z, look] of [[1, 1], [15, -1]] as const) {
      b.fill(10, 1, z, 14, 1, z + look, B.RoofSlate);
      guardian(b, 12, 2, z, look);
      for (const x of [10, 14]) b.set(x, 2, z, B.SpiritLantern);
    }

    b.enemy('nave west', 'melee', 7, 1, 7);
    b.enemy('nave middle', 'elite', 12, 1, 8);
    b.enemy('nave east', 'melee', 17, 1, 9);
    b.chest('north alcove', 'common', 6, 1, 2);
    b.chest('south alcove', 'common', 18, 1, 14, 2);
    b.prop('crate_and_barrel_stack', 17, 1, 1);
    b.prop('crate_and_barrel_stack', 5, 1, 14);
  },
});
