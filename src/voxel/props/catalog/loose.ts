/**
 * Loose props: the small things in a town that are not fixed to the floor. A kick or a blast sends
 * them flying (`../loose.ts`); `movable` says how heavy each is and what breaks it. Two pieces of
 * furniture are movable as well and keep their own files: the tea table (`tavern.ts`, mass 4, any
 * rocket, a Heavy) and the bonsai (`home.ts`, mass 1.5, any rocket, a Heavy, two sword hits).
 *
 * | Prop           | Size (voxels)   | Solid | Mass | Breaks at                              |
 * | wooden_stool   | 0.75 0.75 0.75  | no    | 1    | a rocket within its inner radius       |
 * | small_table    | 1    0.75 1     | yes   | 3    | any rocket, a Heavy attack             |
 * | wooden_crate   | 1    1    1     | yes   | 2    | any rocket, three sword hits           |
 * | storage_barrel | 1    1.25 1     | yes   | 2.5  | any rocket, a Heavy attack             |
 * | wine_jar       | 0.75 1    0.75  | yes   | 1.5  | any rocket, a Heavy attack, two sword hits |
 */
import { BLAST_CORE } from '../../hardness';
import { defineProp } from '../schema';
import * as C from '../palette';

export const woodenStool = defineProp({
  id: 'wooden_stool',
  name: 'Wooden Stool',
  category: 'loose',
  dims: { x: 3, y: 3, z: 3 },
  solid: false,
  movable: { mass: 1, breaks: { blast: BLAST_CORE, heavy: false, bladeHits: 0 } },
  build(g) {
    // Four splayed legs tied by stretchers, under a square seat with a woven rush middle.
    for (const x of [0, 2]) for (const z of [0, 2]) g.box(x, 0, z, x, 1, z, C.EBONY);
    g.set(1, 1, 0, C.TIMBER).set(1, 1, 2, C.TIMBER).set(0, 1, 1, C.TIMBER).set(2, 1, 1, C.TIMBER);
    g.box(0, 2, 0, 2, 2, 2, C.OAK);
    g.face(1, 2, 1, '+y', C.STRAW);
  },
});

export const smallTable = defineProp({
  id: 'small_table',
  name: 'Small Table',
  category: 'loose',
  dims: { x: 4, y: 3, z: 4 },
  movable: { mass: 3, breaks: { blast: 1, heavy: true, bladeHits: 0 } },
  build(g) {
    // Square legs at the corners, a plank top with a dark rim.
    for (const x of [0, 3]) for (const z of [0, 3]) g.box(x, 0, z, x, 1, z, C.EBONY);
    g.box(0, 2, 0, 3, 2, 3, C.TIMBER);
    g.box(1, 2, 1, 2, 2, 2, (x) => (x % 2 ? C.PLANK : C.OAK));
    // Aprons under the top, front and back.
    g.box(1, 1, 0, 2, 1, 0, C.WALNUT).box(1, 1, 3, 2, 1, 3, C.WALNUT);
  },
});

export const woodenCrate = defineProp({
  id: 'wooden_crate',
  name: 'Wooden Crate',
  category: 'loose',
  dims: { x: 4, y: 4, z: 4 },
  movable: { mass: 2, breaks: { blast: 1, heavy: false, bladeHits: 3 } },
  build(g) {
    // Plank panels inside a darker frame along every edge.
    g.box(0, 0, 0, 3, 3, 3, (x, y, z) => {
      const edges = Number(x === 0 || x === 3) + Number(y === 0 || y === 3) + Number(z === 0 || z === 3);
      return edges >= 2 ? C.TIMBER : (x + y + z) % 2 ? C.PLANK : C.OAK;
    });
    // Iron corner caps on the lid and a paper label on the front.
    for (const x of [0, 3]) for (const z of [0, 3]) g.face(x, 3, z, '+y', C.IRON);
    g.face(1, 2, 3, '+z', C.PARCHMENT).face(2, 2, 3, '+z', C.PARCHMENT);
  },
});

export const storageBarrel = defineProp({
  id: 'storage_barrel',
  name: 'Storage Barrel',
  category: 'loose',
  dims: { x: 4, y: 5, z: 4 },
  movable: { mass: 2.5, breaks: { blast: 1, heavy: true, bladeHits: 0 } },
  build(g) {
    // Upright staves, two iron hoops, a pale lid with a bung.
    g.disc(0, 0, 0, 4, 4, (x, y, z) => (y === 1 || y === 3 ? C.IRON : (x + z) % 2 ? C.WALNUT : C.OAK));
    for (const x of [1, 2]) for (const z of [1, 2]) g.face(x, 4, z, '+y', C.END_GRAIN);
    g.face(1, 4, 1, '+y', C.IRON_DARK);
  },
});

export const wineJar = defineProp({
  id: 'wine_jar',
  name: 'Rice Wine Jar',
  category: 'loose',
  dims: { x: 3, y: 4, z: 3 },
  movable: { mass: 1.5, breaks: { blast: 1, heavy: true, bladeHits: 2 } },
  build(g) {
    // A floor jar, a size up from the ones on the rack: foot, belly, shoulders, red cloth tied over the mouth.
    g.plan(0, 0, 0, ['.b.', 'bbb', '.b.'], { b: C.CLAY_DARK });
    g.box(0, 1, 0, 2, 2, 2, (x, _y, z) => (x === 1 || z === 1 ? C.CLAY : C.CLAY_DARK));
    g.plan(3, 0, 0, ['.b.', 'bbb', '.b.'], { b: C.CLAY_DARK });
    for (const [x, z] of [[1, 0], [0, 1], [2, 1], [1, 2]]) g.face(x, 3, z, '+y', C.SILK_RED);
    g.face(1, 3, 1, '+y', C.SILK_RED);
    // The maker's paper label on the belly, and the cloth's tie hanging beside it.
    g.face(1, 2, 2, '+z', C.PARCHMENT).face(1, 1, 2, '+z', C.PARCHMENT);
    g.face(0, 2, 2, '+z', C.SILK_RED);
  },
});

export const LOOSE_PROPS = [woodenStool, smallTable, woodenCrate, storageBarrel, wineJar];
