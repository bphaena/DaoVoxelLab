import { BlockId as B } from '../../../blocks';
import { CarveAir, rotateXZ, socket, type Rotation } from '../../schema';
import { DRESSED, defineBlueprint, hash, mix, rect } from '../../builder';

/** Octagonal distance from the middle of the plot: rings of equal value are eight-sided. */
const oct = (x: number, z: number): number => {
  const ax = Math.abs(x - 7), az = Math.abs(z - 7);
  return Math.max(ax, az, Math.ceil(((ax + az) * 2) / 3));
};

/** Eight-sided pill hall: spirit cauldron under a paper lantern storey, shelves on every wall. */
export const alchemyFurnacePavilion = defineBlueprint({
  id: 'alchemy_furnace_pavilion',
  name: 'Alchemy Furnace Pavilion',
  footprint: 'M_SQ',
  height: 24,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', 7)],
  build(b) {
    /** Every column whose octagonal ring is in d0..d1. */
    const each = (d0: number, d1: number, fn: (x: number, z: number, d: number) => void) => {
      for (let z = 0; z < 15; z++) for (let x = 0; x < 15; x++) {
        const d = oct(x, z);
        if (d >= d0 && d <= d1) fn(x, z, d);
      }
    };
    /** Eight-sided hip roof of radius `r`; ring d sits at y + heights[r - d]. */
    const octRoof = (r: number, inner: number, y: number, heights: readonly number[]) => {
      each(inner, r, (x, z, d) => {
        const k = r - d;
        for (let h = k > 0 ? heights[k - 1] : 0; h <= heights[k]; h++) b.set(x, y + h, z, k === 0 ? B.RoofRidge : B.RoofSlate);
      });
      // Hips and horns at the eight corners.
      const c = Math.floor((r * 3) / 2) - r;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const [ax, az] of [[r, c], [c, r]]) {
        const x = 7 + sx * ax, z = 7 + sz * az;
        b.column(x, z, y + 1, y + 2, B.RoofRidge);
        b.set(x, y + 3, z, B.GoldTrim);
        b.set(ax === r ? x : x - sx, y + 1, ax === r ? z - sz : z, B.RoofRidge);
      }
    };

    b.slab(rect(0, 0, 14, 14), 0, DRESSED);
    each(0, 5, (x, z) => b.set(x, 0, z, B.WoodPlank));
    b.fill(6, 0, 12, 8, 0, 14, B.PlazaTile);

    // ---- walls: ring 6, vermilion at the corners, paper windows in the flats
    each(0, 5, (x, z) => b.fill(x, 1, z, x, 6, z, CarveAir));
    each(6, 6, (x, z) => {
      const ax = Math.abs(x - 7), az = Math.abs(z - 7), lo = Math.min(ax, az), flat = Math.max(ax, az) === 6;
      for (let y = 1; y <= 6; y++) {
        const post = flat && (lo === 3 || lo === 2);
        const id = post ? B.Vermilion : y === 1 ? B.Stone : y === 6 ? B.WoodDark : flat && lo <= 1 && y <= 4 ? B.PaperScreen : B.Plaster;
        b.set(x, y, z, id);
      }
    });
    b.doorway(7, 1, 13, 'S', { jamb: B.Vermilion });
    b.carve(rect(6, 14, 8, 14), 1, 4);

    // ---- skirt roof, lantern storey, crown
    octRoof(7, 5, 7, [0, 0, 1]);
    each(4, 4, (x, z) => {
      const lo = Math.min(Math.abs(x - 7), Math.abs(z - 7)), hi = Math.max(Math.abs(x - 7), Math.abs(z - 7));
      for (let y = 7; y <= 11; y++) b.set(x, y, z, hi === 4 && lo === 2 ? B.Vermilion : y <= 8 ? B.WoodDark : y === 11 ? B.GoldTrim : B.PaperScreen);
    });
    octRoof(6, 0, 12, [0, 0, 1, 2, 3, 4, 5]);
    b.finial(7, 18, 7);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const [ax, az] of [[7, 3], [3, 7]]) b.set(7 + sx * ax, 6, 7 + sz * az, B.Lantern);

    // ---- inner columns carry the lantern storey
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const [ax, az] of [[4, 2], [2, 4]]) {
      b.set(7 + sx * ax, 1, 7 + sz * az, B.Stone);
      b.column(7 + sx * ax, 7 + sz * az, 2, 7, B.Vermilion);
      b.set(7 + sx * ax, 6, 7 + sz * az, B.GoldTrim);
    }

    // ---- trigram floor: gold ring, dark spokes on the eight directions
    each(3, 3, (x, z) => b.set(x, 0, z, (x + z) % 2 === 0 ? B.GoldTrim : B.RoofRidge));
    each(0, 2, (x, z) => b.set(x, 0, z, mix(B.PlazaTile, B.Stone, 0.2)));

    // ---- the cauldron: iron tripod over a fire, gold rim, cyan elixir boiling over
    b.slab(rect(6, 6, 8, 8), 1, (x, _y, z) => (x !== 7 && z !== 7 ? B.IronBlock : x === 7 && z === 7 ? B.OvenGlow : CarveAir));
    b.slab(rect(6, 6, 8, 8), 2, (x, _y, z) => (x === 7 || z === 7 ? B.GoldTrim : B.IronBlock));
    b.slab(rect(6, 6, 8, 8), 3, (x, _y, z) => (x === 7 && z === 7 ? B.SpiritCrystal : x === 7 || z === 7 ? B.SpiritCrystal : B.GoldTrim));
    for (const x of [6, 8]) b.set(x, 4, 6, B.GoldTrim);
    b.set(7, 4, 7, B.SpiritCrystal);
    // Its hood hangs from the crown on an iron chain.
    b.column(7, 7, 9, 16, B.IronBlock);
    b.fill(6, 8, 7, 8, 8, 7, B.GoldTrim);
    b.fill(7, 8, 6, 7, 8, 8, B.GoldTrim);
    b.set(7, 7, 7, B.SpiritLantern);

    // ---- shelves of scrolls and gourds on the north, east and west walls
    const JARS = [B.Vermilion, B.SpiritCrystal, B.PlasterWarm, B.Bamboo, B.Brick, B.GoldTrim];
    for (const r of [0, 1, 3] as Rotation[]) {
      for (let x = 5; x <= 9; x++) {
        const c = rotateXZ(x, 2, 15, 15, r);
        const high = x === 5 || x === 9 ? 4 : 3;
        for (let y = 1; y <= high; y++) {
          b.set(c.x, y, c.z, y % 2 === 1 || x === 5 || x === 9 ? B.WoodDark : JARS[Math.floor(hash(x, y, r, 31) * JARS.length)]);
        }
        if (x === 7) b.set(c.x, 4, c.z, r === 0 ? B.GoldTrim : B.Lantern);
      }
    }
    // ---- incense braziers on the diagonals
    for (const x of [4, 10]) for (const z of [4, 10]) {
      b.set(x, 1, z, B.IronBlock);
      b.set(x, 2, z, B.OvenGlow);
    }
    // ---- garden corners: lamps in front, bamboo behind
    for (const x of [1, 13]) {
      b.lanternPost(x, 1, 13);
      for (const [dx, h] of [[0, 5], [x === 1 ? 1 : -1, 4], [x === 1 ? -1 : 1, 3]]) {
        b.set(x + dx, 0, 1, B.Grass);
        b.column(x + dx, 1, 1, h, B.Bamboo);
        b.set(x + dx, h + 1, 1, B.BambooLeaves);
      }
      b.set(x, 5, 0, B.BambooLeaves);
    }

    b.spot('furnace', 7, 1, 9);
    b.spot('scroll shelves', 7, 1, 3);
    b.spot('elixir shelves', 11, 1, 7);
    b.spot('west shelves', 3, 1, 7);
  },
});
