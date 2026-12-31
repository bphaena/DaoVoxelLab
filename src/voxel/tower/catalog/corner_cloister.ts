import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { defineTowerModule } from '../builder';
import { arch, banner, guardian, post, ring, runPanel, shell } from '../kit';

/** A right-angle turn round a walled cherry tree, watched by a guardian in the nook across from it. */
export const towerCornerCloister = defineTowerModule({
  id: 'tower_corner_cloister',
  name: 'Corner Cloister',
  role: 'traversal',
  size: [17, 17],
  height: 10,
  sockets: ['E', 'S'],
  build(b) {
    shell(b);
    // ---- the turn, drawn in warm paving from arch to arch
    for (let z = 6; z <= 15; z++) for (let x = 6; x <= 10; x++) b.set(x, 0, z, x === 6 || x === 10 ? B.RoofSlate : B.PlasterWarm);
    for (let x = 6; x <= 15; x++) for (let z = 6; z <= 10; z++) b.set(x, 0, z, (z === 6 || (z === 10 && x >= 10) || x === 6) ? B.RoofSlate : B.PlasterWarm);
    b.set(8, 0, 8, B.GoldTrim);
    arch(b, 'E');
    arch(b, 'S');

    // ---- cloister columns along the outside of the turn
    for (const [x, z] of [[4, 9], [4, 13], [9, 4], [13, 4]] as const) post(b, x, z, 1, 8);

    // ---- the nook: a stepped plinth, the guardian, spirit lamps
    b.fill(1, 1, 1, 5, 1, 5, (x, _y, z) => (x === 5 || z === 5 ? B.GoldTrim : B.RoofSlate));
    guardian(b, 3, 2, 2);
    for (const [x, z] of [[1, 4], [5, 1]] as const) {
      b.set(x, 2, z, B.IronBlock);
      b.set(x, 3, z, B.SpiritLantern);
    }

    // ---- the cherry tree in its kerb
    b.fill(12, 1, 12, 15, 1, 15, (x, _y, z) => (x === 12 || z === 12 ? B.RoofRidge : B.Grass));
    b.set(12, 1, 12, B.GoldTrim);
    b.column(14, 14, 2, 5, B.PineTrunk);
    b.set(13, 5, 14, B.PineTrunk);
    for (let y = 5; y <= 8; y++)
      for (let z = 11; z <= 15; z++)
        for (let x = 11; x <= 15; x++) {
          const r = Math.hypot(x - 13.7, (y - 6.4) * 1.5, z - 13.7);
          if (r < 2.9 - hash(x, y, z, 431) * 0.8 && b.get(x, y, z) >= 254) b.set(x, y, z, B.BlossomLeaves);
        }

    runPanel(b, 'N', 1, 6, 2, 5);
    runPanel(b, 'W', 1, 6, 2, 5);
    banner(b, 'N', -5, 3, 6, 1);
    ring(b, 'turn ring', 8, 8, 8, 8);
    b.grapple('west column', 4, 8, 9);

    b.enemy('nook watcher', 'elite', 7, 1, 6);
    b.enemy('outer walk west', 'melee', 2, 1, 11);
    b.enemy('outer walk north', 'ranged', 12, 1, 2);
    b.chest('end of the west walk', 'common', 2, 1, 14, 2);
    b.prop('bonsai_stand', 14, 1, 2);
  },
});
