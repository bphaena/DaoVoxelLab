import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { SPIRIT_GLOW, KERB, blob, cherry, menhir, withLanes, bamboo, oldStone } from '../kit';

const G = 1, CX = 11, CZ = 9;
const ROCK = (x: number, y: number, z: number): B => (hash(x, y, z, 481) < 0.35 ? B.CaveStone : B.RoofSlate);

/** Where a spirit vein breaks the surface: a crystal spire in its own spring, ringed by stones older than any sect. */
export const spiritVeinClearing = defineSetPiece({
  id: 'spirit_vein_clearing',
  name: 'Spirit Vein Clearing',
  family: 'mystic',
  category: 'sect',
  footprint: 'L_SQ',
  groundY: G,
  height: G + 24,
  biomes: ['forest', 'mountain', 'highland'],
  entries: [entry('S', CX, { width: 5 })],
  build(b) {
    const F = G + 1;
    const turf = (x: number, y: number, z: number): B => {
      const d = Math.hypot(x - CX, z - CZ);
      if (d < 6) return hash(x, y, z, 483) < 0.3 ? B.CobbleMossy : hash(x, y, z, 484) < 0.4 ? B.Cobble : B.Stone;
      return hash(x >> 1, 0, z >> 1, 485) < 0.72 ? B.Grass : B.CobbleMossy;
    };
    b.apron(withLanes(blob(11, 11, 11, 11, 2.7, 0.05, 7), [8, 18, 14, 22]), turf, KERB);

    // ---- spring: a ring of water with a stone lip, stepping stones on the axis
    for (let z = 0; z < 23; z++)
      for (let x = 0; x < 23; x++) {
        const d = Math.hypot(x - CX, z - CZ);
        if (d >= 5.4) continue;
        b.set(x, G - 1, z, B.CaveStone);
        if (d >= 4.4) b.set(x, G, z, B.PlazaTile);
        else if (d >= 2.4) b.set(x, G, z, B.Water);
      }
    for (const [x, z] of [[CX, CZ + 4], [CX, CZ + 3]]) b.set(x, G, z, B.PlazaTile);

    // ---- the spire: a leaning main shard and its splinters, cyan light running up dark facets
    const shard = (x0: number, z0: number, height: number, radius: number, lx: number, lz: number): void => {
      for (let y = 0; y <= height; y++) {
        const t = y / height, r = radius * Math.pow(1 - t, 0.62) * (t < 0.12 ? 0.86 : 1) + 0.12;
        const cx = x0 + lx * y, cz = z0 + lz * y;
        for (let z = Math.floor(cz - r - 1); z <= cz + r + 1; z++)
          for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
            // Octagonal section: flat facets instead of a round candle.
            const ax = Math.abs(x - cx), az = Math.abs(z - cz);
            if (Math.max(ax, az, (ax + az) * 0.75) > r || !b.grid.inside(x, G + y, z)) continue;
            // A thin seam of light winds up each face of the shard. Kept narrow and broken: the dark
            // rock beside it is what carries the cyan at night.
            const reach = Math.hypot(x - cx, z - cz), turn = (Math.atan2(z - cz, x - cx) - Math.PI / 2 + y * 0.1) / Math.PI, off = Math.abs(turn - Math.round(turn)) * Math.PI;
            const lit = t > 0.88 || (radius > 2 && off * reach < 0.5 && reach > r - 0.9 && y % 4 > 1);
            b.set(x, G + y, z, lit ? SPIRIT_GLOW : ROCK);
          }
      }
    };
    shard(CX, CZ, 20, 2.5, 0.05, -0.03);
    // The crystal itself is the heart of it: break the shell and dig.
    for (let y = 2; y <= 12; y += 2) b.set(Math.round(CX + 0.05 * y), G + y, Math.round(CZ - 0.03 * y), B.SpiritCrystal);
    shard(CX - 2, CZ + 1, 9, 1.4, -0.16, 0.08);
    shard(CX + 2, CZ, 11, 1.4, 0.15, 0.03);
    shard(CX + 1, CZ - 2, 7, 1.3, 0.05, -0.2);

    // ---- veins in the ground: pale flags with a glint of crystal, running out to the stones
    for (const a of [0.12, 0.62, 1.12, 1.62, 1.88]) {
      for (let r = 5.6; r < 9.4; r += 0.5) {
        const x = Math.round(CX + Math.cos(a * Math.PI) * r), z = Math.round(CZ + Math.sin(a * Math.PI) * r);
        if (b.grid.isBlock(x, G, z)) b.set(x, G, z, r > 7 && r < 7.6 ? SPIRIT_GLOW : B.PlazaTile);
      }
    }

    // ---- the stone circle
    const old = oldStone(G, 17);
    for (const [x, z, h] of [[2, 6, 6], [1, 11, 5], [3, 16, 6], [19, 6, 5], [20, 11, 7], [18, 16, 5], [6, 2, 5], [15, 2, 6]] as const) {
      menhir(b, x, z, h, old, 487);
      b.set(x < CX ? x + 1 : x, G + 3, z + 1, B.RoofRidge); // one worn character each
    }

    // ---- meditation dais, facing the spire across the water
    for (let z = 13; z <= 21; z++)
      for (let x = 7; x <= 15; x++) {
        const d = Math.hypot(x - CX, z - 17);
        if (d < 3.7) b.set(x, F, z, d >= 2.7 ? B.Stone : B.PlazaTile);
        if (d < 2.4) b.set(x, F + 1, z, d >= 1.5 ? B.PlazaTile : (x + z) % 2 ? B.Stone : B.PlazaTile);
      }
    // Young crystals budding on the lip of the spring.
    for (const x of [6, 15]) b.prop('spirit_crystal_cluster', x, F, 11);
    b.prop('meditation_mat', 9.5, F + 2, 16);
    for (const [x, z] of [[5, 19], [16, 19]] as const) b.prop('stone_garden_lantern', x, F, z);

    cherry(b, 4, 19, 5, [-1, 0], 489);
    bamboo(b, [[19, 2], [20, 3], [18, 1], [21, 4], [20, 1], [3, 2], [2, 3], [4, 1]], 8, 491);

    b.enemy('drawn to the light', 'restless_spirit', 7, F, 14);
    b.enemy('among the stones', 'restless_spirit', 17, F, 9);
    b.enemy('watering place', 'spirit_boar', 5, F, 9);
    b.loot('spire shards', 'treasure', CX, F, 13);
    b.loot('offering stone', 'common', 15, F, 15);
    b.spot('meditation', CX, F + 2, 18);
  },
});
