import { BlockId as B } from '../../../blocks';
import { CarveAir, rotateXZ, socket, type Rotation } from '../../schema';
import { ROCK, defineBlueprint, hash, mix, rect } from '../../builder';

/** Rails between the corner posts; every gap is one voxel high, so no body fits. */
const BARS = (_x: number, y: number): number => (y % 2 === 0 ? B.Air : B.IronBlock);
const DARK = mix(B.RoofSlate, B.CaveStone, 0.35, 13);
const OBSIDIAN = mix(B.RoofRidge, B.RoofSlate, 0.15, 17);

/** Forbidden laboratory: obsidian altar in a crystal circle, cages to the west, potions to the east. */
export const undergroundDarkMageLab = defineBlueprint({
  id: 'underground_dark_mage_lab',
  name: 'Dark Mage Laboratory',
  footprint: 'M_SQ',
  height: 11,
  placement: 'underground',
  category: 'underground',
  sockets: [socket('S', 7, 'corridor'), socket('N', 7, 'corridor')],
  build(b) {
    b.fill(0, 0, 0, 14, 10, 14, ROCK);
    b.fill(0, 0, 0, 14, 7, 14, DARK);
    b.carve(rect(1, 1, 13, 13), 1, 6);
    b.carve(rect(2, 2, 12, 12), 7, 7);
    b.carve(rect(4, 4, 10, 10), 8, 8);
    b.slab(rect(1, 1, 13, 13), 0, mix(B.CaveStone, B.RoofSlate, 0.3, 19));

    for (const r of [0, 1, 2, 3] as Rotation[]) {
      const put = (x: number, y: number, z: number, id: number) => {
        const c = rotateXZ(x, z, 15, 15, r);
        b.set(c.x, y, c.z, id);
      };
      // ---- obsidian doorways north and south; blind arches with a crystal seam east and west
      const door = r % 2 === 0;
      for (let y = 1; y <= 4; y++) {
        put(5, y, 0, B.RoofRidge);
        put(9, y, 0, B.RoofRidge);
        for (let x = 6; x <= 8; x++) put(x, y, 0, door ? B.Air : x === 7 ? B.SpiritCrystal : B.RoofSlate);
      }
      for (let x = 5; x <= 9; x++) put(x, 5, 0, x === 7 ? B.SpiritCrystal : B.RoofRidge);
      // ---- leaning corner piers that become ribs
      for (let y = 1; y <= 6; y++) put(1, y, 1, B.RoofRidge);
      put(2, 6, 1, B.RoofRidge); put(1, 6, 2, B.RoofRidge);
      put(2, 6, 2, B.RoofRidge); put(2, 7, 2, B.RoofRidge); put(3, 7, 3, B.RoofRidge);
      put(3, 7, 2, B.RoofRidge); put(2, 7, 3, B.RoofRidge); put(4, 8, 4, B.RoofRidge);
      put(4, 7, 4, B.SpiritLantern);
    }

    // ---- summoning circle: crystal points in an obsidian ring, a channel to each door
    for (let z = 1; z <= 13; z++)
      for (let x = 1; x <= 13; x++) {
        const d = Math.hypot(x - 7, z - 7);
        if (d >= 3.6 && d < 4.6) b.set(x, 0, z, B.RoofRidge);
        else if (d < 3.6) b.set(x, 0, z, B.CaveStone);
      }
    for (const [x, z] of [[7, 3], [7, 11], [3, 7], [11, 7]]) b.set(x, 0, z, B.SpiritCrystal);
    for (const z of [1, 2, 12, 13]) b.set(7, 0, z, B.Vermilion);

    // ---- altar: two steps of obsidian, a stained slab, crystals at the horns
    b.slab(rect(5, 5, 9, 9), 1, OBSIDIAN);
    for (const x of [5, 9]) {
      b.set(x, 1, 5, B.SpiritCrystal);
      b.set(x, 1, 9, B.IronBlock); // fires that make the slab run red
      b.set(x, 2, 9, B.OvenGlow);
    }
    b.fill(6, 2, 7, 8, 2, 7, B.RoofRidge);
    b.set(7, 2, 7, B.Vermilion);
    b.set(7, 1, 8, B.Vermilion);
    b.set(7, 1, 9, B.Vermilion);
    for (const x of [6, 8]) b.set(x, 3, 7, B.SpiritCrystal);
    // The great shard hangs point down over it.
    b.slab(rect(6, 6, 8, 8), 8, (x, _y, z) => (x === 7 || z === 7 ? B.SpiritCrystal : B.RoofRidge));
    b.set(7, 7, 7, B.SpiritCrystal);
    b.set(7, 6, 7, B.SpiritLantern);

    // ---- cages on the west side
    for (const [n, z0] of [[1, 2], [2, 9]]) {
      b.carve(rect(1, z0, 3, z0 + 3), 1, 4);
      b.fill(1, 1, z0, 4, 4, z0, BARS);
      b.fill(1, 1, z0 + 3, 4, 4, z0 + 3, BARS);
      b.fill(4, 1, z0, 4, 4, z0 + 3, BARS);
      for (const z of [z0, z0 + 3]) b.column(4, z, 1, 4, B.IronBlock);
      b.ring(rect(1, z0, 4, z0 + 3), 5, B.IronBlock); // open top, too high to climb
      b.set(1, 1, z0 + 1, B.Thatch);
      b.set(1, 1, z0 + 2, B.Thatch);
      b.set(3, 1, z0 + 2, B.Plaster); // what is left of the last one
      b.column(1, z0 + 2, 3, 4, n === 1 ? B.Vermilion : B.IronBlock);
      b.fixture(`cage-door-${n}`, { x: 4, y: 1, z: z0 + 1 }, { x: 4, y: 3, z: z0 + 2 });
      b.spot(`test subject ${n}`, 2, 1, z0 + 1, 'locked');
    }

    // ---- potion racks on the east wall, bench between them
    const POTIONS = [B.SpiritCrystal, B.Vermilion, B.Bamboo, B.BlossomLeaves, B.GoldTrim, B.SpiritLantern, B.Plaster];
    for (const z0 of [2, 9]) {
      b.fill(13, 1, z0, 13, 5, z0 + 3, (x, y, z) =>
        y % 2 === 1 || z === z0 || z === z0 + 3 ? B.WoodDark : POTIONS[Math.floor(hash(x, y, z, 23) * POTIONS.length)]);
    }
    b.fill(12, 1, 6, 12, 1, 8, B.WoodDark);
    b.set(12, 2, 6, B.SpiritLantern);
    b.set(12, 2, 8, B.Bamboo);
    // ---- wild crystal breaking through the floor
    for (const [x, z, h] of [[12, 1, 3], [11, 1, 1], [12, 13, 2], [2, 13, 2]]) b.column(x, z, 1, h, B.SpiritCrystal);
    // ---- grimoire on a lectern facing the altar
    b.set(10, 1, 11, CarveAir);
    b.set(10, 1, 12, B.RoofRidge);
    b.set(10, 2, 12, B.PlasterWarm);

    b.spot('altar', 7, 2, 6);
    b.spot('potion bench', 11, 1, 7);
    b.spot('lectern', 10, 1, 11);
  },
});
