import { BlockId as B } from '../../blocks';
import { hash, rect, type BlueprintBuilder } from '../../prefabs/builder';
import { gable } from '../../prefabs/catalog/town/kit';
import { defineSetPiece, entry } from '../builder';
import { KERB, TRODDEN, campfire, oxCart, stake, withLanes } from '../kit';

const DECK = 12;
/** Footing of the winding stair inside the tower; step i tops out at y = i + 1. */
const STAIR: readonly [number, number][] = [[2, 6], [2, 5], [2, 4], [2, 3], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [6, 3], [6, 4]];

const inside = (x: number, z: number): boolean => x >= 1 && x <= 21 && z >= 1 && z <= 20 && Math.abs(x - 11) + Math.abs(z - 10.5) <= 17.5;
const isWall = (x: number, z: number): boolean => {
  if (!inside(x, z)) return false;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (!inside(x + dx, z + dz)) return true;
  return false;
};

/** Log watchtower on a 9 x 9 plot with a covered fighting deck. Its open side faces south. */
function tower(b: BlueprintBuilder, ox: number, oz: number): void {
  const X = (x: number) => ox + x, Z = (z: number) => oz + z;
  b.slab(rect(X(2), Z(2), X(6), Z(6)), 0, B.WoodPlank);
  b.carve(rect(X(2), Z(2), X(6), Z(6)), 1, DECK - 1);
  for (const y of [5, 9]) b.ring(rect(X(1), Z(1), X(7), Z(7)), y, B.WoodDark);
  for (let t = 1; t <= 5; t++) {
    const up = t <= 3 ? t : 3;
    b.fill(X(1 + t), 5 + up, Z(7), X(1 + t), 6 + up, Z(7), B.WoodDark);
    b.fill(X(7), 5 + up, Z(7 - t), X(7), 6 + up, Z(7 - t), B.WoodDark);
    b.fill(X(1), 5 + up, Z(1 + t), X(1), 6 + up, Z(1 + t), B.WoodDark);
  }
  b.slab(rect(X(0), Z(0), X(8), Z(8)), DECK, B.WoodPlank);
  b.ring(rect(X(0), Z(0), X(8), Z(8)), DECK, B.WoodDark);
  STAIR.forEach(([x, z], i) => {
    b.fill(X(x), Math.max(1, i), Z(z), X(x), i + 1, Z(z), B.WoodPlank);
    if (i + 4 >= DECK) b.set(X(x), DECK, Z(z), B.Air);
  });
  b.set(X(6), DECK - 1, Z(5), B.WoodPlank);
  b.carve(rect(X(1), Z(1), X(7), Z(7)), DECK + 1, 17);
  b.ring(rect(X(0), Z(0), X(8), Z(8)), DECK + 1, B.PineTrunk);
  b.ring(rect(X(0), Z(0), X(8), Z(8)), DECK + 2, (x, _y, z) => ((x + z) % 2 === 0 ? B.TrainingPost : B.Air));
  for (const x of [1, 7]) for (const z of [1, 7]) b.column(X(x), Z(z), 0, 17, B.PineTrunk);
  b.roof(rect(X(0), Z(0), X(8), Z(8)), 18, { rise: [1, 1, 1, 1], horn: 1, tile: B.Thatch, trim: B.WoodDark, tip: B.Vermilion, ridge: false });
  b.column(X(4), Z(4), 23, 27, B.WoodDark);
  b.fill(X(5), 25, Z(4), X(7), 27, Z(4), B.Vermilion);
  b.set(X(7), 26, Z(4), B.Air);
  // War banner under the deck, and one lamp over the way in.
  b.fill(X(3), 8, Z(8), X(5), 11, Z(8), B.Vermilion);
  b.set(X(4), 10, Z(8), B.GoldTrim);
  b.set(X(4), 7, Z(8), B.Vermilion);
  b.set(X(2), 4, Z(7), B.Lantern);
  b.set(X(2), 16, Z(7), B.Lantern);
}

/** What the ambush camp becomes when no one burns it down: a closed stockade with a tower, a strongroom and a gate for loot carts. */
export const banditStockadeFort = defineSetPiece({
  id: 'bandit_stockade_fort',
  name: 'Bandit Stockade Fort',
  family: 'outlaw',
  category: 'bandit',
  footprint: 'L_SQ',
  height: 30,
  biomes: ['roadside', 'forest', 'highland'],
  entries: [entry('S', 11, { width: 5, height: 5, carts: true })],
  build(b) {
    const plot = (x: number, z: number) => Math.abs(x - 11) <= 11 && Math.abs(z - 10.5) <= 11 && Math.abs(x - 11) + Math.abs(z - 10.5) <= 19;
    b.apron(withLanes(plot, [7, 18, 15, 22]), TRODDEN, KERB);

    // ---- stockade: double-lashed logs, every third one a full head taller
    for (let z = 1; z <= 20; z++)
      for (let x = 1; x <= 21; x++)
        if (isWall(x, z)) stake(b, x, z, 6 + ((x + z) % 3 === 0 ? 1 : 0) + (hash(x, 2, z, 321) < 0.12 ? 1 : 0), [2, 5]);

    // ---- wall walk over the gate, stair up its west end
    b.fill(5, 6, 19, 17, 6, 19, B.WoodPlank);
    for (const x of [5, 8, 14, 17]) b.column(x, 19, 1, 5, B.PineTrunk);
    for (let i = 0; i < 5; i++) b.fill(5, Math.max(1, i), 14 + i, 5, i + 1, 14 + i, B.WoodPlank);
    for (let x = 6; x <= 16; x++) b.column(x, 20, 7, x % 2 ? 7 : 8, x % 2 ? B.PineTrunk : B.TrainingPost);

    // ---- gate: 5 wide and 5 high under a crossbeam, leaves thrown open outside
    b.carve(rect(9, 17, 13, 22), 1, 5);
    b.fill(7, 6, 20, 15, 6, 20, B.WoodDark);
    for (const x of [8, 14]) {
      b.column(x, 20, 1, 10, B.PineTrunk);
      b.column(x, 21, 1, 2, B.Cobble);
      b.set(x, 11, 20, B.TrainingPost);
      b.fill(x, 8, 21, x, 10, 21, B.Vermilion);
      b.set(x, 7, 21, B.Vermilion);
      b.set(x, 9, 21, B.GoldTrim);
    }
    for (const [x, d] of [[7, -1], [15, 1]] as const) {
      b.fill(x, 1, 21, x + d, 5, 21, (_x, y) => (y === 2 || y === 4 ? B.IronBlock : B.WoodPlank));
      b.set(x, 5, 22, B.Lantern);
    }
    // Horned skull on the crossbeam.
    b.fill(10, 7, 21, 12, 8, 21, B.Plaster);
    b.fill(10, 6, 21, 12, 6, 21, B.WoodDark);
    for (const x of [10, 12]) b.set(x, 8, 21, B.RoofRidge);
    for (const x of [9, 13]) b.column(x, 21, 8, 9, B.Plaster);

    // ---- storehouse: log walls, one barred door, everything worth stealing twice
    const hut = rect(2, 5, 8, 12);
    b.slab(hut, 0, B.WoodPlank);
    b.walls(hut, 1, 5, { corner: B.PineTrunk, post: B.PineTrunk, bay: 3, fill: B.WoodPlank, base: B.Cobble, beam: B.WoodDark });
    gable(b, rect(1, 4, 9, 13), 6, { along: 'z', rise: [1, 1, 1, 1], ends: [5, 12], fill: B.WoodPlank, tile: B.Thatch, trim: B.WoodDark, tip: B.TrainingPost });
    b.doorway(8, 1, 9, 'E', { lantern: null, plaque: false });
    b.fill(8, 1, 8, 8, 4, 10, (_x, y, z) => (y === 2 || y === 4 || z === 9 ? B.IronBlock : B.WoodPlank));
    b.set(8, 3, 9, B.GoldTrim); // padlock
    b.fixture('storehouse-door', { x: 8, y: 1, z: 8 }, { x: 8, y: 4, z: 10 });
    b.fill(3, 1, 6, 4, 2, 6, B.Crate);
    b.set(3, 3, 6, B.Crate);
    b.set(5, 1, 6, B.Crate);
    b.prop('treasury_chest', 3, 1, 8, 1);
    b.prop('wine_jar_rack', 4, 1, 10, 2);
    b.set(5, 6, 9, B.WoodDark);
    b.fill(3, 6, 9, 7, 6, 9, B.WoodDark);
    b.set(5, 5, 9, B.Lantern);

    tower(b, 12, 1);

    // ---- the chief's seat: a stolen throne on a dais, under a stolen sail
    b.fill(9, 1, 2, 12, 1, 5, B.WoodPlank);
    b.fill(9, 1, 5, 12, 1, 5, B.WoodDark);
    for (const x of [9, 12]) b.column(x, 6, 1, 5, B.PineTrunk); // the back of the sail is lashed to the tower
    for (let z = 2; z <= 6; z++) b.fill(9, z < 5 ? 7 : 6, z, 12, z === 4 ? 7 : z < 4 ? 7 : 6, z, z % 2 ? B.PlasterWarm : B.Vermilion);
    b.fill(9, 6, 4, 12, 6, 4, B.Vermilion);
    b.prop('imperial_throne', 9, 2, 2);

    // ---- yard: fire, arms, practice, and the cart being emptied
    campfire(b, 'yard fire', 12, 13);
    b.fill(15, 1, 12, 15, 1, 14, B.PineTrunk);
    b.prop('weapon_rack', 14, 1, 10);
    b.prop('training_dummy', 6, 1, 16);
    oxCart(b, 18, 15, { heads: 'N', hood: [B.Vermilion, B.PlasterWarm] });
    b.fill(14, 1, 17, 15, 1, 17, B.Crate);
    b.set(15, 2, 17, B.Crate);
    b.prop('crate_and_barrel_stack', 6, 1, 14);

    b.enemy('gate guard west', 'bandit', 8, 1, 17);
    b.enemy('gate guard east', 'bandit', 13, 1, 16);
    b.enemy('wall walk', 'bandit_archer', 12, 7, 19);
    b.enemy('tower deck', 'bandit_archer', 14, DECK + 1, 6);
    b.enemy('yard', 'bandit', 10, 1, 13);
    b.enemy('storehouse guard', 'bandit', 10, 1, 9);
    b.boss('throne steps', 'bandit_chief', 11, 1, 7);
    b.loot('storehouse strongbox', 'treasure', 6, 1, 8, 'locked');
    b.loot('storehouse crates', 'rare', 5, 1, 7, 'locked');
    b.loot('loot cart', 'common', 15, 1, 16);
    b.hitch('gate yard', 11, 16, 'N');
  },
});
