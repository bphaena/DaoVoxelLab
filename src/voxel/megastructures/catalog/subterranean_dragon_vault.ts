import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../../prefabs/schema';
import { ROCK, hash, mix } from '../../prefabs/builder';
import { defineMega } from '../builder';
import { flags } from './kit';

const S = 35, MX = 17, CZ = 16;
/** Cavern floor layer, and the threshold of the stair that comes down to it. */
const FLOOR = 6, F = FLOOR + 1, SILL = 16;

/** Horns, brow, slanted eye sockets with a spirit fire in each, a tapering snout and fangs. */
const SKULL = [
  'B.....................B',
  'BB...................BB',
  '.BB.................BB.',
  '.BBB...............BBB.',
  '..BBBB..B..B..B..BBBB..',
  '...BBBBBBBBBBBBBBBBB...',
  '....OOBBBBBBBBBBBOO....',
  '....BOEOBBBNBBBOEOB....',
  '.....BOOOBNNNBOOOB.....',
  '......BBBBNNNBBBB......',
  '.......BBNNNNNBB.......',
  '........BONNNOB........',
  '........BNNNNNB........',
  '........T.T.T.T........',
  '........T.....T........',
] as const;

/** Highest open cell over a column, or 0 outside the cavern. */
function ceiling(x: number, z: number): number {
  const u = Math.abs(x - MX) / 15.4, v = Math.abs(z - CZ) / 14.6;
  const r = (u ** 2.8 + v ** 2.8) ** (1 / 2.8);
  if (r > 1) return 0;
  return Math.round(FLOOR + 9 + 9 * Math.sqrt(1 - r * r) + (hash(x >> 1, 0, z >> 1, 31) - 0.5) * 1.4);
}

/**
 * A dragon lies here: its ribs are the arches of the cavern and its skull is the north wall. A
 * grand stair comes down out of the rock, a bridge crosses the chasm, and the hoard waits on the dais.
 */
export const subterraneanDragonVault = defineMega({
  id: 'subterranean_dragon_vault',
  name: 'Subterranean Dragon Vault',
  size: { x: S, y: 27, z: S },
  placement: 'underground',
  category: 'underground',
  groundY: SILL,
  sockets: [socket('S', MX, 'corridor', SILL + 1)],
  build(b) {
    // ---- the cavern
    for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) {
      const top = ceiling(x, z);
      if (top) b.fill(x, F, z, x, Math.min(top, 25), z, CarveAir);
    }
    for (let z = 1; z < S - 1; z++) for (let x = 1; x < S - 1; x++) if (ceiling(x, z)) b.set(x, FLOOR, z, flags(B.Stone, B.Cobble, 4, MX, CZ));

    // ---- chasm with water and crystal at the bottom
    const chasm = (x: number, z: number) => z >= 13 + (hash(x, 0, 0, 8) < 0.35 ? 1 : 0) && z <= 18 - (hash(x, 1, 0, 8) < 0.35 ? 1 : 0) && ceiling(x, z) > 0;
    for (let z = 12; z <= 19; z++) for (let x = 1; x < S - 1; x++) if (chasm(x, z)) {
      b.fill(x, 2, z, x, FLOOR, z, CarveAir);
      b.set(x, 1, z, B.Water);
    }
    for (const [x, z, h] of [[5, 15, 3], [6, 16, 1], [10, 16, 2], [25, 15, 3], [24, 16, 1], [29, 16, 2]]) b.column(x, z, 1, h, B.SpiritCrystal);

    // ---- grand stair out of the rock
    b.fill(MX - 4, SILL, 30, MX + 4, SILL + 7, S - 1, CarveAir);
    b.fill(MX - 4, 1, 24, MX + 4, SILL, S - 1, mix(B.Stone, B.Cobble, 0.25, 3));
    for (let i = 0; i <= 9; i++) {
      const z = 23 + i, y = FLOOR + i; // z 23 is still the floor
      const head = Math.min(25, Math.max(SILL + 6, y + 8));
      b.fill(MX - 3, y + 1, z, MX + 3, head, z, CarveAir);
      b.fill(MX - 3, y, z, MX + 3, y, z, i ? B.PlazaTile : B.Stone);
      for (const s of [-4, 4]) {
        b.fill(MX + s, y + 2, z, MX + s, head, z, CarveAir);
        if (i) b.fill(MX + s, FLOOR, z, MX + s, y + 1, z, B.Plaster);
      }
      if (i) for (const s of [-1, 0, 1]) b.set(MX + s, y, z, B.Vermilion);
    }
    b.fill(MX - 3, SILL, 33, MX + 3, SILL, S - 1, B.PlazaTile);
    b.fill(MX - 3, SILL + 1, 33, MX + 3, SILL + 6, S - 1, CarveAir);
    for (const s of [-3, 3]) {
      b.fill(MX + s, SILL + 1, S - 1, MX + s, SILL + 6, S - 1, B.Plaster);
      b.set(MX + s, SILL + 4, S - 2, B.Lantern);
    }
    for (const s of [-4, 4]) b.fill(MX + s, SILL + 1, S - 1, MX + s, SILL + 7, S - 1, B.Stone);
    b.fill(MX - 3, SILL + 7, S - 1, MX + 3, SILL + 7, S - 1, (x) => (Math.abs(x - MX) <= 1 ? B.GoldTrim : B.Plaster));
    b.entrance('vault mouth', 'S', MX, SILL + 1, S - 1, 5, 6);

    // ---- the dragon's ribs and spine carry the vault
    /** Highest open cell as cut: over the stair the passage is taller than the cavern. */
    const vault = (x: number, z: number): number => {
      let top = ceiling(x, z);
      while (top && b.grid.get(x, top + 1, z) === CarveAir) top++;
      return top;
    };
    for (const z of [8, 11, 20, 23, 26]) for (let x = 2; x < S - 2; x++) {
      const top = vault(x, z);
      if (!top) continue;
      const side = Math.min(ceiling(x - 1, z) || F, ceiling(x + 1, z) || F);
      for (let y = Math.max(F, Math.min(top, side)); y <= top; y++) b.set(x, y, z, B.Plaster);
    }
    for (let z = 5; z <= 28; z++) {
      const top = vault(MX, z);
      b.set(MX, top, z, B.Plaster);
      if (z % 3 === 2) b.set(MX, top - 1, z, B.Plaster);
    }

    // ---- bridge
    const arch = [6, 7, 8, 8, 8, 8, 7, 6];
    arch.forEach((y, i) => {
      const z = 12 + i;
      b.fill(MX - 3, Math.max(5, y - 1), z, MX + 3, y, z, B.Stone);
      b.fill(MX - 2, y, z, MX + 2, y, z, B.PlazaTile);
      for (const s of [-3, 3]) b.set(MX + s, y + 1, z, i === 0 || i === 7 ? B.GoldTrim : B.Plaster);
    });
    for (const s of [-3, 3]) for (const z of [12, 19]) {
      b.set(MX + s, 8, z, B.IronBlock);
      b.set(MX + s, 9, z, B.Lantern);
    }

    // ---- boss dais with the hoard
    for (let z = 2; z <= 12; z++) for (let x = 6; x <= 28; x++) {
      const d = Math.hypot(x - MX, z - 5);
      const y = d <= 4.3 ? 9 : d <= 5.6 ? 8 : d <= 6.9 ? 7 : 0;
      if (!y || !ceiling(x, z)) continue;
      b.fill(x, F, z, x, y, z, B.Stone);
      b.set(x, y, z, (d > 3.4 && d <= 4.3) || (d > 6 && d <= 6.9) ? B.GoldTrim : d <= 4.3 ? B.Vermilion : B.PlazaTile);
    }
    for (const [cx, cz, r] of [[9, 7, 2.4], [25, 7, 2.4], [7, 10, 1.5], [27, 10, 1.5]]) for (let z = 3; z <= 12; z++) for (let x = 3; x <= 31; x++) {
      const h = Math.round((r - Math.hypot(x - cx, z - cz)) * 1.2 + hash(x, 0, z, 4) * 0.6);
      if (h > 0 && ceiling(x, z)) for (let y = F; y < F + h; y++) b.dab(x, y, z, B.GoldTrim);
    }

    // ---- the skull, set into the north wall over the throne
    SKULL.forEach((row, i) => { // its niche first: horns and all stand clear of the rock
      const y = 11 + SKULL.length - 1 - i;
      for (let k = 0; k < row.length; k++) if (row[k] !== '.') for (let dx = -1; dx <= 1; dx++) b.fill(MX - (row.length >> 1) + k + dx, Math.max(y, 11), 3, MX - (row.length >> 1) + k + dx, Math.min(y + 1, 25), 7, CarveAir);
    });
    SKULL.forEach((row, i) => {
      const y = 11 + SKULL.length - 1 - i;
      for (let k = 0; k < row.length; k++) {
        const x = MX - (row.length >> 1) + k, c = row[k];
        if (c === '.') continue;
        const depth = c === 'O' || c === 'E' ? 2 : c === 'N' ? (i === 10 || i === 11 ? 5 : 4) : c === 'T' ? 4 : 3;
        for (let z = 1; z <= depth; z++) b.set(x, y, z, c === 'E' ? B.SpiritCrystal : c === 'O' ? B.RoofRidge : B.Plaster);
      }
    });

    // ---- crystal pillars
    for (const [px, pz] of [[7, 22], [27, 22], [10, 27], [24, 27], [6, 11], [28, 11]]) {
      const top = ceiling(px, pz);
      for (let y = F; y <= top; y++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const core = dx === 0 || dz === 0, flare = y <= F || y >= top - 1;
        if (!core && !flare) continue;
        if (y > Math.min(25, ceiling(px + dx, pz + dz) + 1)) continue;
        const vein = core && !(dx === 0 && dz === 0) && !flare && y - F >= 3 && y - F <= 5 && (dx + dz > 0 ? dz : dx) !== 0;
        b.set(px + dx, y, pz + dz, vein && (y + dx + dz) % 2 === 0 ? B.SpiritCrystal : y === F + 1 || y === top - 2 ? B.GoldTrim : B.Stone);
      }
    }

    b.lineVoids(ROCK);
    // Dark rock behind the bone, and a fire on either side of the throne to see it by.
    for (let z = 0; z <= 6; z++) for (let y = F; y < 27; y++) for (let x = 3; x < S - 3; x++) if (b.grid.get(x, y, z) === B.Stone && y > 10) b.set(x, y, z, B.CaveStone);
    for (const s of [-4, 4]) b.brazier(MX + s, 10, 4);

    // ---- furniture
    b.place('imperial_throne', MX + 0.5, 10, 6.5, 0, { tag: 'boss_throne' });
    b.placePair('treasury_chest', MX - 2.7, 10, 6.5, 0, { variant: 'open' });
    b.placePair('spirit_crystal_cluster', 11, F, 21);
    b.placePair('stone_garden_lantern', 5, F, 25);
    b.placePair('weapon_rack', 4.5, F, 21, 3);

    b.hall('cavern', 11, 10, 9, 23, 19, 19);
    b.hall('great floor', 9, F, 20, 25, 18, 22);
    b.spot('boss dais', MX, 10, 8);
    b.spot('foot of the stair', MX, F, 21);
    b.spot('bridge', MX, 9, 15);
    b.spot('west hall', 6, F, 25);
    b.spot('east hall', S - 7, F, 25);
    b.fixture('dragon-hoard', { x: 7, y: F, z: 5 }, { x: 11, y: F + 2, z: 9 });
  },
});
