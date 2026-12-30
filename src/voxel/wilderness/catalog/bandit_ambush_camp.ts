import { BlockId as B } from '../../blocks';
import { hash, rect } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { KERB, TRODDEN, blob, boulder, campfire, oxCart, pine, stake, withLanes } from '../kit';

/** Back half of a palisade bent around a fire, a lookout on stilts, and yesterday's caravan still being unpacked. */
export const banditAmbushCamp = defineSetPiece({
  id: 'bandit_ambush_camp',
  name: 'Bandit Ambush Camp',
  family: 'outlaw',
  category: 'bandit',
  footprint: 'L_SQ',
  height: 24,
  biomes: ['roadside', 'forest'],
  entries: [entry('S', 11, { width: 5, height: 5, carts: true })],
  upgradeTo: 'bandit_stockade_fort',
  build(b) {
    b.apron(withLanes(blob(11, 11, 10.7, 10.7, 2.5, 0.05, 1), [8, 17, 14, 22]), TRODDEN, KERB);

    // ---- palisade: ragged teeth in a half circle, lashed together at chest height
    for (let z = 0; z <= 12; z++)
      for (let x = 0; x < 23; x++) {
        const r = Math.hypot(x - 11, z - 11.4);
        if (r < 9.2 || r >= 10.4 || !b.grid.isBlock(x, 0, z)) continue;
        stake(b, x, z, ((x + z) % 2 ? 4 : 5) + (hash(x, 1, z, 301) < 0.3 ? 1 : 0), [3]);
      }
    // End posts: twice the height, a pennant and a warning.
    for (const [x, d] of [[1, 1], [21, -1]] as const) {
      b.column(x, 13, 0, 8, B.PineTrunk);
      b.set(x, 9, 13, B.TrainingPost);
      b.fill(x + d, 7, 13, x + d, 8, 13, B.Vermilion);
      b.set(x + d * 2, 8, 13, B.Vermilion);
      b.set(x, 5, 14, B.Plaster); // skull
    }

    // ---- lookout on stilts over the north-east wall, with a log stair along its back
    const legs = [[14, 4], [18, 4], [14, 8], [18, 8]] as const;
    b.slab(rect(13, 3, 19, 9), 7, B.WoodPlank);
    b.ring(rect(13, 3, 19, 9), 7, B.WoodDark);
    b.ring(rect(13, 3, 19, 9), 8, B.PineTrunk);
    b.ring(rect(13, 3, 19, 9), 9, (x, _y, z) => ((x + z) % 2 ? B.Air : B.TrainingPost));
    for (const [x, z] of legs) b.column(x, z, 0, 13, B.PineTrunk);
    for (let i = 0; i < 6; i++) {
      const x = 7 + i;
      b.fill(x, Math.max(1, i), 6, x, i + 1, 6, B.WoodPlank);
      if (i === 3 || i === 5) b.column(x, 6, 1, i, B.PineTrunk);
    }
    b.fill(13, 8, 6, 13, 9, 6, B.Air);
    // Raking braces under the deck.
    for (let k = 0; k < 3; k++) {
      b.fill(15 + k, 3 + k, 8, 15 + k, 4 + k, 8, B.WoodDark);
      b.fill(18, 3 + k, 7 - k, 18, 4 + k, 7 - k, B.WoodDark);
    }
    b.roof(rect(12, 2, 20, 10), 13, { rise: [1, 1, 1, 1], horn: 0, tile: B.Thatch, trim: B.WoodDark, tip: B.TrainingPost, ridge: false });
    b.column(16, 6, 18, 20, B.WoodDark);
    b.fill(17, 19, 6, 18, 20, 6, B.Vermilion);
    b.set(14, 11, 9, B.Lantern);

    // ---- awning: patched sailcloth pitched over the loot against the west wall
    const pitch = [3, 4, 4, 5, 5];
    for (let z = 8; z <= 14; z++)
      for (let i = 0; i < 5; i++) {
        const x = 3 + i;
        if ((i === 4 && (z === 10 || z === 13)) || (i === 0 && z === 14)) continue; // torn hem
        b.fill(x, Math.max(3, pitch[Math.max(0, i - 1)]), z, x, pitch[i], z, z % 3 === 0 ? B.PlasterWarm : B.Vermilion);
      }
    for (const z of [8, 14]) {
      b.column(7, z, 1, 6, B.PineTrunk);
      b.column(4, z, 1, 3, B.PineTrunk);
    }
    b.fill(3, 1, 9, 3, 1, 10, B.Thatch); // bedrolls
    b.fill(5, 1, 8, 5, 1, 8, B.Thatch);
    b.prop('treasury_chest', 3, 1, 11, 1);
    b.prop('crate_and_barrel_stack', 5, 1, 12);

    // ---- fire pit with split-log seats
    campfire(b, 'fire pit', 11, 12);
    b.fill(8, 1, 11, 8, 1, 13, B.PineTrunk);
    b.fill(14, 1, 11, 14, 1, 13, B.PineTrunk);
    b.prop('steaming_hearth_pot', 10, 1, 8);

    // ---- stolen freight stacked against the east wall, and the cart it came on
    b.fill(18, 1, 11, 19, 1, 13, B.Crate);
    b.fill(19, 2, 11, 19, 2, 12, B.Crate);
    b.set(19, 3, 11, B.Crate);
    b.set(18, 2, 12, B.WoodPlank);
    b.prop('wine_jar_rack', 14, 1, 10 - 1, 0);
    oxCart(b, 17, 17, { heads: 'S', hood: [B.Plaster, B.PlasterWarm], wrecked: true });
    b.set(20, 1, 17, B.WoodDark); // the lost wheel
    b.set(20, 1, 18, B.WoodDark);

    // ---- boulders and pines that hide the crew from the road
    boulder(b, 4, 1.4, 18, 2.7, 2.6, 2.2, 303);
    boulder(b, 6.6, 0.8, 19.6, 1.7, 1.7, 1.5, 305);
    for (const [x, z] of [[2, 17], [3, 16], [6, 18]]) b.grow(x, b.top(x, z) + 1, z, B.PineLeaves);
    pine(b, 2, 3, 11, 307);
    pine(b, 5, 1, 8, 309);

    b.enemy('fireside west', 'bandit', 9, 1, 12);
    b.enemy('fireside east', 'bandit', 13, 1, 12);
    b.enemy('lookout', 'bandit_archer', 16, 8, 6);
    b.enemy('behind the boulders', 'bandit', 6, 1, 16);
    b.enemy('behind the cart', 'bandit', 17, 1, 14);
    b.boss('awning', 'bandit_chief', 6, 1, 11);
    b.loot('strongbox', 'rare', 5, 1, 11);
    b.loot('stolen freight', 'common', 17, 1, 12);
    b.loot('cart load', 'common', 14, 1, 16);
    b.hitch('cart stand', 11, 18, 'N');
  },
});
