/** Tavern, tea house and kitchen: tables, jars, bread, the hearth pot. */
import { defineProp, type MicroGrid, type Paint } from '../schema';
import * as C from '../palette';

export const teaTableSet = defineProp({
  id: 'tea_table_set',
  name: 'Tea Table',
  category: 'tavern',
  dims: { x: 12, y: 6, z: 8 },
  // Not fixed to the floor: a kick shoves it, a Heavy or a rocket breaks it (`../loose.ts`).
  movable: { mass: 4, breaks: { blast: 1, heavy: true, bladeHits: 0 } },
  build(g) {
    for (const x of [0, 11]) for (const z of [0, 7]) g.set(x, 0, z, C.EBONY);
    g.box(0, 1, 0, 11, 1, 7, C.TIMBER).box(1, 1, 1, 10, 1, 6, C.PLANK);
    // Squat cobalt porcelain teapot: white lid, stubby spout to the right, brass bail arching over it.
    for (const y of [2, 3]) g.plan(y, 3, 2, ['.bb.', 'bbbb', '.bb.'], { b: C.COBALT });
    for (const x of [4, 5]) for (const z of [2, 3, 4]) g.face(x, 3, z, '+y', C.PORCELAIN);
    g.set(7, 3, 3, C.COBALT).set(8, 4, 3, C.COBALT);
    for (const x of [3, 6]) g.set(x, 4, 3, C.GOLD);
    g.box(3, 5, 3, 6, 5, 3, C.GOLD);
    // Two white cups of tea.
    for (const x of [3, 8]) g.set(x, 2, 6, C.PORCELAIN).face(x, 2, 6, '+y', C.TEA);
  },
});

const stool = (g: MicroGrid, x: number, z: number): void => {
  g.box(x, 0, z, x + 1, 0, z + 1, C.EBONY).box(x, 1, z, x + 1, 1, z + 1, C.OAK);
};
/** A bowl one cell across, its filling painted on top. */
const bowl = (g: MicroGrid, x: number, y: number, z: number, color: number, filling: number): void => {
  g.set(x, y, z, color).face(x, y, z, '+y', filling);
};

export const tavernBanquetTable = defineProp({
  id: 'tavern_banquet_table',
  name: 'Banquet Table',
  category: 'tavern',
  dims: { x: 14, y: 7, z: 10 },
  build(g) {
    // Trestle legs under a thick plank top at waist height.
    for (const x of [1, 12]) g.box(x, 0, 3, x, 0, 6, C.TIMBER).box(x, 1, 4, x, 1, 5, C.TIMBER);
    g.box(2, 0, 4, 11, 0, 4, C.TIMBER);
    g.box(0, 2, 3, 13, 2, 6, (x, _y, z) => (x === 0 || x === 13 ? C.TIMBER : z % 2 ? C.PLANK : C.OAK));
    for (const x of [1, 6, 11]) {
      stool(g, x, 0);
      stool(g, x, 8);
    }
    // Roast duck on a white platter: glazed body, a paler drumstick at each end.
    g.box(2, 3, 4, 5, 3, 5, C.PORCELAIN);
    g.box(3, 4, 4, 4, 4, 5, C.CRUST_DARK).set(5, 4, 5, C.CRUST_LIGHT).set(2, 4, 4, C.CRUST_LIGHT);
    // A white platter of greens and two steamed buns.
    g.box(7, 3, 5, 9, 3, 6, C.PORCELAIN).set(8, 4, 5, C.JADE).set(8, 4, 6, C.JADE_DARK);
    g.set(7, 3, 3, C.RICE).set(9, 3, 3, C.RICE);
    // Rice bowls at the places.
    bowl(g, 1, 3, 6, C.CELADON, C.RICE);
    bowl(g, 12, 3, 6, C.CELADON, C.RICE);
    bowl(g, 1, 3, 3, C.CELADON, C.BROTH);
    // Dark glazed wine flagon: fat belly, narrow neck, gold stopper.
    g.box(11, 3, 3, 12, 4, 4, C.CLAY_DARK).set(12, 5, 3, C.CLAY_DARK).set(12, 6, 3, C.GOLD);
  },
});

/** Rice-wine jar: 3 across and 3 tall, red cloth tied over the mouth, a paper label on the belly. */
const wineJar = (g: MicroGrid, x: number, y: number, glaze: number): void => {
  g.box(x, y, 1, x + 2, y, 3, glaze);
  g.plan(y + 1, x, 1, ['.b.', 'bbb', '.b.'], { b: glaze });
  // The cloth drapes from the stopper over the shoulders.
  for (const [dx, z] of [[1, 1], [0, 2], [2, 2], [1, 3]]) g.face(x + dx, y + 1, z, '+y', C.SILK_RED);
  g.set(x + 1, y + 2, 2, C.SILK_RED);
  g.face(x + 1, y, 3, '+z', C.PARCHMENT);
};

export const wineJarRack = defineProp({
  id: 'wine_jar_rack',
  name: 'Rice Wine Rack',
  category: 'tavern',
  dims: { x: 13, y: 9, z: 5 },
  build(g) {
    for (const x of [0, 12]) for (const z of [0, 4]) g.box(x, 0, z, x, 8, z, C.TIMBER);
    for (const y of [0, 4]) g.box(0, y, 0, 12, y, 4, (_x, _y, z) => (z === 4 || z === 0 ? C.OAK : C.PLANK));
    g.box(1, 8, 0, 11, 8, 0, C.TIMBER);
    for (const x of [0, 12]) g.box(x, 8, 1, x, 8, 3, C.TIMBER);
    [1, 5, 9].forEach((x, i) => {
      wineJar(g, x, 1, i === 1 ? C.CLAY : C.CLAY_DARK);
      wineJar(g, x, 5, i === 1 ? C.CLAY_DARK : C.CLAY);
    });
  },
});

export const bakeryBreadRack = defineProp({
  id: 'bakery_bread_rack',
  name: 'Bread Rack',
  category: 'tavern',
  dims: { x: 11, y: 9, z: 5 },
  build(g) {
    const slats: Paint = (x) => (x % 2 ? C.TIMBER : C.WALNUT);
    for (const x of [0, 10]) g.box(x, 0, 0, x, 8, 0, C.EBONY).box(x, 0, 4, x, 4, 4, C.EBONY);
    // Stepped shelves so every loaf shows from the front.
    g.box(0, 1, 0, 10, 1, 4, slats).box(0, 4, 0, 10, 4, 3, slats).box(0, 7, 0, 10, 7, 2, slats);
    for (const x of [0, 10]) g.box(x, 4, 1, x, 4, 4, C.EBONY);
    const loaf = (x: number, y: number, z: number, w: number): void => {
      g.box(x, y, z, x + w - 1, y, z + 1, C.CRUST);
      for (let i = 0; i < w; i++) {
        if (i % 2 === 1) g.face(x + i, y, z, '+y', C.CRUST_LIGHT).face(x + i, y, z + 1, '+y', C.CRUST_LIGHT);
        g.face(x + i, y, z + 1, '+z', i % 2 ? C.CRUST : C.CRUST_DARK);
      }
    };
    // Bottom: big country loaves, one stacked on two.
    loaf(1, 2, 2, 3);
    loaf(5, 2, 2, 5);
    g.box(6, 3, 2, 8, 3, 3, C.CRUST).face(7, 3, 2, '+y', C.CRUST_LIGHT).face(7, 3, 3, '+y', C.CRUST_LIGHT).face(7, 3, 3, '+z', C.CRUST_LIGHT);
    // Middle: long loaves.
    loaf(1, 5, 1, 4);
    loaf(6, 5, 1, 4);
    // Top: two scored rounds with a bun between them.
    loaf(1, 8, 0, 3);
    loaf(7, 8, 0, 3);
    loaf(5, 8, 0, 1);
  },
});

export const steamingHearthPot = defineProp({
  id: 'steaming_hearth_pot',
  name: 'Hearth Cauldron',
  category: 'tavern',
  dims: { x: 9, y: 10, z: 7 },
  emissive: true,
  build(g) {
    // Ring of hearth stones around a bed of embers and two charred logs.
    g.disc(1, 0, 0, 0, 7, (x, _y, z) => ((x * 3 + z) % 3 ? C.STONE : C.STONE_LIGHT));
    g.disc(2, 1, 0, 0, 5, (x, _y, z) => ((x + z * 2) % 3 === 0 ? C.EMBER_DEEP : C.EMBER));
    g.box(3, 0, 4, 5, 0, 4, C.EBONY);
    g.set(3, 1, 4, C.FLAME).set(5, 1, 4, C.EMBER).set(5, 1, 2, C.FLAME);
    // Timber gantry.
    for (const x of [0, 8]) g.box(x, 0, 3, x, 9, 3, C.WALNUT).set(x, 0, 2, C.WALNUT).set(x, 0, 4, C.WALNUT);
    g.box(0, 9, 3, 8, 9, 3, C.OAK);
    // Iron pot with a pale rim, brim-full of broth, hung from the beam on two chains.
    g.box(3, 2, 2, 5, 2, 4, C.IRON_DARK).disc(2, 1, 3, 3, 5, C.IRON).disc(2, 1, 4, 4, 5, C.IRON_LIGHT);
    for (let x = 3; x <= 5; x++) for (let z = 2; z <= 4; z++) g.face(x, 4, z, '+y', C.BROTH);
    g.face(3, 4, 4, '+y', C.CRUST_LIGHT).face(5, 4, 3, '+y', C.JADE);
    for (const x of [2, 6]) g.box(x, 5, 3, x, 8, 3, (_x, y) => (y % 2 ? C.IRON_DARK : C.IRON_LIGHT));
    // Steam curling up between the chains, stopping short of the beam.
    g.set(4, 5, 3, C.STEAM).set(3, 6, 3, C.STEAM).set(4, 7, 3, C.STEAM);
  },
});

export const TAVERN_PROPS = [teaTableSet, tavernBanquetTable, wineJarRack, bakeryBreadRack, steamingHearthPot];
