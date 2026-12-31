import { BlockId as B } from '../../blocks';
import { getProp } from '../../props/catalog';
import { hangingY } from '../../props/placement';
import { defineTowerModule } from '../builder';
import { arch, inlay, octagon, post, shell, vaultStep } from '../kit';

/** Four ways meet under a stepped vault, round a brazier of spirit fire set in an eight-spoked wheel. */
export const towerCrossroadsRotunda = defineTowerModule({
  id: 'tower_crossroads_rotunda',
  name: 'Crossroads Rotunda',
  role: 'hub',
  size: [21, 21],
  height: 12,
  sockets: ['N', 'E', 'S', 'W'],
  build(b) {
    shell(b, octagon(b, 14));

    // ---- the wheel
    inlay(b, 10, 10, 0, 7.5, (x, _y, z) => {
      const dx = x - 10, dz = z - 10, r = Math.hypot(dx, dz);
      if (r >= 6.5) return B.GoldTrim;
      if (dx === 0 || dz === 0 || Math.abs(dx) === Math.abs(dz)) return B.RoofRidge;
      return r < 4 ? B.CobbleMossy : (Math.abs(dx) > Math.abs(dz)) === (dx * dz > 0) ? B.PlasterWarm : B.RoofSlate;
    });
    for (const s of ['N', 'E', 'S', 'W'] as const) arch(b, s);

    // ---- eight columns standing either side of the arches, and the vault they carry
    for (const [x, z] of [[4, 2], [16, 2], [4, 18], [16, 18], [2, 4], [2, 16], [18, 4], [18, 16]] as const) {
      post(b, x, z, 1, 8);
      b.set(x, 9, z, B.RoofRidge);
    }
    vaultStep(b, 9, (x, z) => Math.hypot(x - 10, z - 10) < 8.6);
    vaultStep(b, 10, (x, z) => Math.hypot(x - 10, z - 10) < 6.6);

    // ---- the brazier
    b.fill(9, 1, 9, 11, 1, 11, B.RoofSlate);
    for (const x of [9, 11]) for (const z of [9, 11]) b.set(x, 1, z, B.GoldTrim);
    b.set(10, 2, 10, B.IronBlock);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.set(10 + dx, 2, 10 + dz, B.RoofRidge);
    b.set(10, 3, 10, B.SpiritLantern);
    b.set(10, 4, 10, B.SpiritCrystal);
    // its twin, hung from the crown
    b.set(10, 10, 10, B.GoldTrim);
    b.set(10, 9, 10, B.IronBlock);
    b.grapple('crown boss', 10, 9, 10);
    for (const [x, z, name] of [[4, 2, 'north-west'], [16, 18, 'south-east']] as const) b.grapple(`${name} column`, x, 8, z);

    b.enemy('north-west quarter', 'melee', 6, 1, 6);
    b.enemy('north-east quarter', 'melee', 14, 1, 6);
    b.enemy('south-west quarter', 'melee', 6, 1, 14);
    b.enemy('south-east quarter', 'elite', 14, 1, 14);
    b.chest('north-east niche', 'common', 15, 1, 4, 0);
    // paper lanterns under the first step of the vault, one to a corner
    for (const x of [3, 16]) for (const z of [3, 16]) b.prop('hanging_paper_lantern', x, hangingY(getProp('hanging_paper_lantern'), 9), z);
  },
});
