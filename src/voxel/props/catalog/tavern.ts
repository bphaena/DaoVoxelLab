/** Tavern, tea house and kitchen: tables, jars, bread, the hearth pot. */
import { defineProp, type MicroGrid, type Paint } from '../schema';
import * as C from '../palette';

export const teaTableSet = defineProp({
  id: 'tea_table_set',
  name: 'Tea Table',
  category: 'tavern',
  dims: { x: 9, y: 5, z: 6 },
  build(g) {
    for (const x of [0, 8]) for (const z of [0, 5]) g.set(x, 0, z, C.EBONY);
    g.box(0, 1, 0, 8, 1, 5, C.TIMBER).box(1, 1, 1, 7, 1, 4, C.WALNUT);
    for (const x of [0, 8]) for (const z of [0, 5]) g.set(x, 1, z, C.GOLD);
    for (const x of [2, 4, 6]) g.face(x, 1, 5, '+z', C.GOLD);
    // Bamboo tray, inlaid flush with the table top.
    for (let x = 2; x <= 7; x++) for (let z = 1; z <= 3; z++) g.face(x, 1, z, '+y', (x + z) % 2 ? C.STRAW : C.STRAW_DARK);
    // Teapot: round body, lid with a gold knob, spout to the right, handle to the left.
    g.box(4, 2, 1, 5, 2, 2, C.PORCELAIN);
    g.face(4, 2, 2, '+z', C.COBALT).face(5, 2, 2, '+z', C.COBALT).face(4, 2, 1, '-z', C.COBALT);
    g.box(4, 3, 1, 5, 3, 2, C.PORCELAIN);
    g.set(4, 4, 2, C.COBALT);
    g.set(6, 3, 2, C.PORCELAIN);
    g.set(3, 3, 1, C.COBALT);
    // Two cups of tea.
    for (const [x, z] of [[2, 4], [7, 4]]) g.set(x, 2, z, C.CELADON).face(x, 2, z, '+y', C.TEA);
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
  dims: { x: 14, y: 6, z: 10 },
  build(g) {
    // Trestle legs under a thick plank top at waist height.
    for (const x of [1, 12]) g.box(x, 0, 3, x, 0, 6, C.TIMBER).box(x, 1, 4, x, 1, 5, C.TIMBER);
    g.box(2, 0, 4, 11, 0, 4, C.TIMBER);
    g.box(0, 2, 3, 13, 2, 6, (x, _y, z) => (x === 0 || x === 13 ? C.TIMBER : z % 2 ? C.PLANK : C.OAK));
    for (const x of [1, 6, 11]) {
      stool(g, x, 0);
      stool(g, x, 8);
    }
    // Red runner under the centre dishes.
    for (let x = 4; x <= 9; x++) for (const z of [4, 5]) g.face(x, 2, z, '+y', C.SILK_RED);
    // Roast fowl on a porcelain platter.
    g.box(5, 3, 4, 8, 3, 5, C.PORCELAIN);
    g.box(6, 4, 4, 7, 4, 5, C.CRUST).set(6, 5, 4, C.CRUST).set(8, 4, 5, C.CRUST_DARK).set(5, 4, 4, C.CRUST_DARK);
    // Bowls: rice, broth, greens.
    bowl(g, 2, 3, 3, C.PORCELAIN, C.RICE);
    bowl(g, 2, 3, 6, C.COBALT, C.RICE);
    bowl(g, 7, 3, 6, C.CELADON, C.BROTH);
    bowl(g, 11, 3, 6, C.COBALT, C.RICE);
    bowl(g, 12, 3, 4, C.PORCELAIN, C.JADE);
    // Clay wine flagon with a red stopper.
    g.set(10, 3, 4, C.CLAY).set(10, 4, 4, C.CLAY_DARK).set(10, 5, 4, C.SILK_RED);
    g.face(10, 3, 4, '+z', C.PARCHMENT);
    // Chopsticks beside the front bowls.
    g.face(3, 2, 6, '+y', C.EBONY).face(12, 2, 6, '+y', C.EBONY);
  },
});

/** Rice-wine amphora: 3 across, 3 tall plus the red cloth seal. */
const wineJar = (g: MicroGrid, x: number, y: number, body: number, shade: number): void => {
  g.plan(y, x, 1, ['.b.', 'bbb', '.b.'], { b: shade });
  g.box(x, y + 1, 1, x + 2, y + 1, 3, body);
  g.plan(y + 2, x, 1, ['.r.', 'rrr', '.r.'], { r: C.SILK_RED });
  g.face(x + 1, y + 2, 2, '+y', C.SILK_DEEP);
  // Paper label with a brushed character.
  g.face(x + 1, y + 1, 3, '+z', C.PARCHMENT).face(x + 1, y, 3, '+z', C.INK);
};

export const wineJarRack = defineProp({
  id: 'wine_jar_rack',
  name: 'Rice Wine Rack',
  category: 'tavern',
  dims: { x: 13, y: 9, z: 5 },
  build(g) {
    for (const x of [0, 12]) for (const z of [0, 4]) g.box(x, 0, z, x, 8, z, C.TIMBER);
    for (const y of [0, 4]) g.box(0, y, 0, 12, y, 4, (_x, _y, z) => (z === 4 || z === 0 ? C.WALNUT : C.PLANK));
    for (const x of [0, 12]) for (const z of [0, 4]) g.set(x, 0, z, C.EBONY).set(x, 8, z, C.EBONY);
    g.box(1, 8, 0, 11, 8, 0, C.TIMBER);
    for (const x of [0, 12]) g.box(x, 8, 1, x, 8, 3, C.TIMBER);
    [1, 5, 9].forEach((x, i) => {
      wineJar(g, x, 1, i === 1 ? 0x8c5a3c : C.CLAY, C.CLAY_DARK);
      wineJar(g, x, 5, i === 1 ? C.CLAY : 0x8c5a3c, C.CLAY_DARK);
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
    // Middle: long loaves on a white cloth.
    for (let x = 1; x <= 9; x++) g.face(x, 4, 3, '+z', x % 3 ? C.LINEN : C.SILK_RED);
    loaf(1, 5, 1, 4);
    loaf(6, 5, 1, 4);
    // Top: a row of round sesame buns.
    for (const x of [1, 3, 5, 7, 9]) g.set(x, 8, 1, C.CRUST).face(x, 8, 1, '+y', C.CRUST_LIGHT);
  },
});

export const steamingHearthPot = defineProp({
  id: 'steaming_hearth_pot',
  name: 'Hearth Cauldron',
  category: 'tavern',
  dims: { x: 10, y: 10, z: 8 },
  emissive: true,
  build(g) {
    // Ring of hearth stones around burning logs.
    g.disc(1, 0, 0, 0, 8, (x, _y, z) => ((x * 3 + z) % 3 ? C.STONE_DARK : C.STONE));
    g.disc(2, 1, 0, 0, 6, (x, _y, z) => ((x + z * 2) % 3 === 0 ? C.EMBER_DEEP : C.EMBER));
    g.box(3, 0, 4, 6, 0, 4, C.EBONY).box(5, 0, 2, 5, 0, 5, C.EBONY);
    g.set(3, 1, 2, C.FLAME).set(6, 1, 4, C.FLAME).set(4, 1, 5, C.EMBER).set(6, 1, 2, C.EMBER);
    // Timber gantry with an iron hook.
    for (const x of [0, 9]) g.box(x, 0, 3, x, 9, 3, C.TIMBER).set(x, 0, 2, C.TIMBER).set(x, 0, 4, C.TIMBER);
    g.box(0, 9, 3, 9, 9, 3, C.WALNUT);
    // Round-bellied iron pot, brim-full of stew, hanging by its bail.
    g.disc(3, 2, 2, 2, 4, C.IRON_DARK);
    g.disc(2, 1, 3, 4, 6, C.IRON);
    for (let x = 2; x <= 7; x++) g.face(x, 4, x === 2 || x === 7 ? 5 : 6, '+z', C.IRON_LIGHT);
    for (let x = 3; x <= 6; x++) for (let z = 2; z <= 5; z++) g.face(x, 4, z, '+y', (x + z) % 4 === 0 ? C.JADE : (x * 2 + z) % 5 === 0 ? C.CRUST_LIGHT : C.BROTH);
    g.set(2, 5, 3, C.IRON_DARK).set(7, 5, 3, C.IRON_DARK).set(2, 6, 3, C.IRON_DARK).set(7, 6, 3, C.IRON_DARK);
    g.box(3, 7, 3, 6, 7, 3, C.IRON_DARK).set(4, 8, 3, C.IRON);
    // Steam.
    g.set(4, 5, 4, C.STEAM).set(5, 6, 4, C.STEAM).set(5, 7, 5, C.STEAM_THIN).set(3, 6, 4, C.STEAM_THIN).set(6, 8, 5, C.STEAM_THIN);
  },
});

export const TAVERN_PROPS = [teaTableSet, tavernBanquetTable, wineJarRack, bakeryBreadRack, steamingHearthPot];
