import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { CarveAir } from '../../prefabs/schema';
import { defineSetPiece, entry } from '../builder';
import { SPIRIT_GLOW, KERB, blob, vine, pine, boulder, withLanes } from '../kit';

const G = 3, CX = 11;
const FLOOR = G - 2;
const CRAG = (x: number, y: number, z: number): B => {
  if (hash(x >> 1, y >> 1, z >> 1, 441) > 0.8) return B.CobbleMossy;
  const strata = (y + Math.floor(hash(x >> 2, 0, z >> 2, 442) * 2)) % 4;
  return hash(x, y, z, 443) < 0.2 ? B.CaveStone : strata === 0 ? B.Cobble : B.Stone;
};
const YARD = (x: number, y: number, z: number): B => {
  const h = hash(x >> 1, 0, z >> 1, 445);
  return h < 0.3 ? B.CobbleMossy : h < 0.45 ? B.Grass : hash(x, y, z, 446) < 0.15 ? B.Sand : B.Dirt;
};

/** A hollow hill with a boulder for a lintel, a gnawed ribcage out front, and something large asleep in the straw. */
export const wildernessBeastDen = defineSetPiece({
  id: 'wilderness_beast_den',
  name: 'Wilderness Beast Den',
  family: 'mystic',
  category: 'underground',
  footprint: 'L_SQ',
  groundY: G,
  height: G + 20,
  biomes: ['forest', 'mountain', 'highland'],
  entries: [entry('S', CX, { width: 5, height: 5 })],
  build(b) {
    b.apron(withLanes(blob(CX, 11, 11.2, 11.2, 3, 0.05, 6), [8, 18, 14, 22], [16, 18, 20, 20]), YARD, KERB);

    // ---- the hill: a lopsided crag, highest behind the mouth
    const rise = (x: number, z: number): number => {
      const main = 10.5 * (1 - Math.pow(Math.hypot((x - 10) / 11, (z - 7) / 8.6), 2));
      const spur = 7.5 * (1 - Math.pow(Math.hypot((x - 17.5) / 5.5, (z - 9) / 7), 2));
      const shoulder = 6.5 * (1 - Math.pow(Math.hypot((x - 4) / 5, (z - 10.5) / 6.5), 2));
      return Math.max(main, spur, shoulder) + (hash(x >> 1, 7, z >> 1, 447) - 0.5) * 2.2;
    };
    for (let z = 0; z < 23; z++)
      for (let x = 0; x < 23; x++) {
        const h = Math.round(rise(x, z));
        if (h <= 0) continue;
        for (let y = 0; y <= G + h; y++) b.set(x, y, z, CRAG);
        // Turf where the crag is not too steep to hold it.
        const steep = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => Math.abs(rise(x + dx, z + dz) - rise(x, z))));
        if (steep < 1.5 || h >= 9) b.set(x, G + h, z, B.Grass);
        else if (hash(x >> 1, 9, z >> 1, 449) < 0.5) b.set(x, G + h, z, B.CobbleMossy);
      }

    // ---- the hollow: a rough dome two steps below the yard, and the throat that leads to it
    for (let y = FLOOR + 1; y <= G + 6; y++)
      for (let z = 2; z <= 18; z++)
        for (let x = 3; x <= 19; x++) {
          const rough = (hash(x >> 1, y >> 1, z >> 1, 451) - 0.5) * 0.16;
          const dome = Math.hypot((x - CX) / 6.6, (y - FLOOR - 0.6) / 6.6, (z - 7.6) / 5) + rough < 1;
          const half = y <= G + 3 ? 3 : y === G + 4 ? 2.4 : 1.2;
          const floor = z >= 14 ? G : z >= 12 ? G - 1 : FLOOR;
          const throat = z >= 9 && z <= 18 && Math.abs(x - CX) <= half && y > floor && y <= G + 5;
          if (dome || throat) b.set(x, y, z, CarveAir);
        }
    b.lineVoids(CRAG);
    // The lining also walled up the mouth: open it to the yard again.
    for (let z = 19; z <= 20; z++) for (let x = 6; x <= 16; x++) for (let y = G + 1; y <= G + 7; y++) if (b.grid.isBlock(x, y, z)) b.set(x, y, z, CarveAir);
    for (let z = 2; z <= 13; z++)
      for (let x = 3; x <= 19; x++) {
        if (z >= 12 && Math.abs(x - CX) <= 3) b.fill(x, FLOOR, z, x, G - 1, z, CRAG);
        else if (b.get(x, FLOOR + 1, z) === CarveAir) b.set(x, FLOOR, z, hash(x, 0, z, 453) < 0.4 ? B.Dirt : B.CobbleMossy);
      }
    b.fill(8, G, 14, 14, G, 18, YARD);

    // ---- boulder arch: two great shoulders and the slab that rolled across them
    boulder(b, 5.4, G + 2, 16, 2.9, 4.2, 2.6, 455, CRAG);
    boulder(b, 16.8, G + 1.8, 16, 2.7, 3.8, 2.6, 457, CRAG);
    boulder(b, 11.4, G + 7.6, 16, 6.8, 2, 2.6, 459, CRAG);
    for (let z = 14; z <= 18; z++) for (let x = 8; x <= 14; x++) for (let y = G + 1; y <= G + 5; y++) b.set(x, y, z, CarveAir);
    for (let x = 6; x <= 16; x++) if (hash(x, 1, 1, 461) < 0.6) for (let z = 19; z >= 17; z--) if (b.grid.isBlock(x, G + 7, z) && b.empty(x, G + 7, z + 1)) { vine(b, x, G + 7, z + 1, 1 + Math.floor(hash(x, 2, 1, 463) * 3)); break; }
    boulder(b, 3, G + 0.6, 19.5, 1.8, 1.6, 1.5, 465, CRAG);

    // ---- the last big meal: spine, two pairs of ribs and a horned skull
    b.fill(18, G + 4, 16, 18, G + 4, 19, B.Plaster);
    for (const z of [16, 18]) {
      // Each rib bows out from the spine and curls back in at the tip.
      for (const s of [-1, 1]) {
        b.set(18 + s, G + 4, z, B.Plaster);
        b.fill(18 + s * 2, G + 1, z, 18 + s * 2, G + 3, z, (_x, y) => (y === G + 1 ? B.PlasterWarm : B.Plaster));
      }
    }
    b.set(18, G + 3, 19, B.Plaster); // neck
    b.fill(17, G + 1, 20, 19, G + 3, 20, (x, y) => (x !== 18 && y === G + 2 ? B.RoofRidge : B.Plaster));
    for (const x of [17, 19]) b.set(x, G + 1, 20, B.PlasterWarm);
    for (const x of [16, 20]) b.fill(x, G + 3, 20, x, G + 4, 20, B.PlasterWarm);
    // Gnawed ends scattered on the way in.
    for (const [x, z] of [[7, 21], [15, 20], [6, 20]]) b.set(x, G + 1, z, B.Plaster);

    // ---- inside: straw nest, old kills, a seam of spirit crystal that drew the beast here
    for (let z = 3; z <= 7; z++)
      for (let x = 8; x <= 14; x++) {
        const d = Math.hypot(x - CX, (z - 5) * 1.3);
        if (d > 3.4 || b.get(x, FLOOR + 1, z) !== CarveAir) continue;
        b.set(x, FLOOR, z, B.Thatch);
        if (d > 2.5 && z < 6) b.set(x, FLOOR + 1, z, B.Thatch);
      }
    for (const [x, y, z] of [[4, 2, 7], [5, 2, 6], [17, 2, 6]])
      b.set(x, FLOOR - 1 + y, z, SPIRIT_GLOW);
    b.set(6, FLOOR + 1, 10, B.Plaster);
    b.set(15, FLOOR + 1, 11, B.Plaster);
    b.set(16, FLOOR + 1, 10, B.PlasterWarm);
    b.prop('spirit_crystal_cluster', 6, FLOOR + 1, 7);
    b.prop('crate_and_barrel_stack', 14, FLOOR + 1, 8, 1);

    // ---- pines holding on to the crag
    const root = (x: number, z: number, h: number, seed: number) => pine(b, x, z, h, seed, b.top(x, z) + 1);
    root(6, 6, 7, 467);
    root(14, 3, 9, 469);
    root(18, 9, 6, 471);
    b.dropLoose();

    b.enemy('yard west', 'wolf', 7, G + 1, 19);
    b.enemy('yard east', 'wolf', 14, G + 1, 19);
    b.enemy('mouth', 'wolf', 10, G + 1, 16);
    b.enemy('hollow west', 'spirit_boar', 7, FLOOR + 1, 9);
    b.enemy('hollow east', 'spirit_boar', 13, FLOOR + 1, 9);
    b.boss('nest', 'alpha_spirit_boar', CX, FLOOR + 1, 7);
    b.loot('old kills', 'rare', 13, FLOOR + 1, 10);
    b.loot('crystal seam', 'treasure', 6, FLOOR + 1, 9);
    b.loot('carcass', 'common', 15, G + 1, 19);
  },
});
