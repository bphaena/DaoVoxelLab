import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { CarveAir } from '../../prefabs/schema';
import { defineSetPiece, entry } from '../builder';
import { GRASSY, KERB, SPIRIT_GLOW, PAVED, blob, brazier, oldStone, pine, vine, withLanes } from '../kit';

const C = 7, OUTER = 5.7, INNER = 4.3, LOFT = 8, TOP = 16;
const OLD = oldStone(0, 13);
/** Angle from the collapsed side, 0 (fallen, south-east) .. 1 (whole, north-west). */
const sound = (x: number, z: number): number => {
  let a = Math.abs(Math.atan2(z - C, x - C) - Math.PI * 0.2);
  if (a > Math.PI) a = 2 * Math.PI - a;
  return a / Math.PI;
};

/** Half a beacon tower: the south-east side lies in the grass, the stair stops at the loft, and one wall sounds hollow. */
export const ruinedWatchtower = defineSetPiece({
  id: 'ruined_watchtower',
  name: 'Ruined Watchtower',
  family: 'roadside',
  category: 'defense',
  footprint: 'M_SQ',
  height: 26,
  biomes: ['roadside', 'forest', 'mountain', 'highland'],
  entries: [entry('S', C)],
  build(b) {
    b.apron(withLanes(blob(C, C, 7.4, 7.4, 2.6, 0.05, 5), [5, 11, 9, 14], [2, 12, 4, 14]), GRASSY, KERB);

    // ---- round shell, sheared off along the collapse
    for (let z = 0; z < 15; z++)
      for (let x = 0; x < 15; x++) {
        const r = Math.hypot(x - C, z - C), s = sound(x, z);
        if (r <= INNER) {
          b.set(x, 0, z, PAVED);
          continue;
        }
        if (r > 6.7) continue;
        // Whole to the battlements on the sound side, then stepping down in broken courses.
        const course = Math.floor(s * 9);
        const crown = s > 0.6 ? TOP : 3 + (TOP - 4) * Math.pow(s / 0.6, 1.3) + (hash(course, 0, z > C ? 1 : 0, 421) - 0.5) * 2;
        const top = r <= OUTER ? Math.round(crown) : Math.min(2, Math.round(crown * 0.5));
        b.column(x, z, 0, top, OLD);
        // Corbelled fighting platform with what is left of its merlons.
        if (s <= 0.66 || r < 4.9) continue;
        b.fill(x, TOP - 1, z, x, TOP, z, B.Stone);
        if (r > OUTER) b.fill(x, TOP - 2, z, x, TOP + 1, z, (_x, y) => (y === TOP - 2 ? B.Cobble : OLD(x, y, z)));
        if (r > OUTER && (x + z) % 3 !== 0 && hash(x, 9, z, 422) > 0.15) b.set(x, TOP + 2, z, OLD);
      }
    // A string course ties the shell together at the old floors.
    b.grid.forEach((x, y, z, c) => {
      const r = Math.hypot(x - C, z - C);
      if (c < CarveAir && y === LOFT && r > 5 && r <= OUTER) b.set(x, y, z, B.Stone);
    });
    // Window slits.
    for (const [x0, x1, z0, z1] of [[1, 3, 7, 7], [7, 7, 1, 3], [2, 4, 3, 5]]) for (const y of [11, 12]) {
      if (x0 === 2) { for (let k = 0; k < 3; k++) for (const j of [0, 1]) if (b.grid.inside(3 + k - j, y, 3 + k)) b.set(3 + k - j, y, 3 + k, B.Air); }
      else b.fill(x0, y, z0, x1, y, z1, B.Air);
    }

    // ---- doorway
    b.fill(6, 1, 10, 8, 4, 14, B.Air);
    for (const x of [5, 9]) b.column(x, 12, 1, 4, B.Stone);
    b.fill(5, 5, 12, 9, 5, 12, B.Stone);
    b.set(7, 5, 12, B.CobbleMossy);

    // ---- stair up the straight west side of the shell, solid behind, to the loft in the north
    for (let z = 10; z >= 4; z--) {
      const top = 11 - z;
      b.fill(4, 1, z, 4, top, z, (_x, y) => (y === top ? (z % 3 ? B.Stone : B.CobbleMossy) : OLD(4, y, z)));
      if (z >= 6 && z <= 8) b.fill(3, 1, z, 3, LOFT + 2, z, OLD);
    }
    // Loft: what is left of the plank floor, ending in splinters.
    for (let z = 2; z <= 8; z++)
      for (let x = 2; x <= 12; x++) {
        const r = Math.hypot(x - C, z - C);
        if (r > INNER + 0.3 || z > 5 + hash(x, 0, 0, 423) * 1.2) continue;
        if (x <= 4 && z >= 4) continue; // stairwell
        if (b.empty(x, LOFT, z)) b.set(x, LOFT, z, (x + 1) % 3 === 0 ? B.WoodDark : B.WoodPlank);
      }
    for (const x of [5, 8, 11]) for (let z = 3; z <= (x === 8 ? 8 : 6); z++) if (Math.hypot(x - C, z - C) <= INNER + 1) b.set(x, LOFT, z, B.WoodDark);
    // Two orphaned steps on the far side show where the stair once went on.
    b.fill(11, 9, 5, 11, 9, 6, B.Stone);
    b.fill(11, 10, 7, 11, 10, 7, B.Stone);
    b.set(11, 9, 7, B.Stone);
    // Joists of the vanished top floor.
    for (const z of [4, 6]) for (let x = 2; x <= 6 - (z === 6 ? 1 : 0); x++) if (b.empty(x, 15, z)) b.set(x, 15, z, B.WoodDark);

    // ---- treasure alcove under the loft, walled up with the wrong brick
    b.fill(5, 1, 5, 9, 4, 5, OLD);
    b.fill(5, 4, 3, 9, 4, 5, OLD);
    b.fill(5, 1, 3, 5, 3, 4, OLD);
    b.carve({ x0: 6, z0: 3, x1: 8, z1: 4 }, 1, 3);
    b.fill(9, 1, 3, 9, 3, 4, OLD);
    b.fill(6, 1, 5, 8, 3, 5, B.Brick);
    b.set(7, 3, 5, B.Air); // one brick gone: something glints
    b.fixture('hollow-wall', { x: 6, y: 1, z: 5 }, { x: 8, y: 3, z: 5 });
    b.set(8, 3, 3, SPIRIT_GLOW);
    b.set(6, 3, 3, SPIRIT_GLOW);
    b.prop('treasury_chest', 6, 1, 3);

    // ---- cold beacon: the bowl still holds a spark, up where nobody can reach it
    brazier(b, 3, TOP + 1, 3, B.SpiritLantern);

    // ---- the fallen quarter: a spill of masonry with a tilted slab of wall in it
    for (let z = 5; z < 15; z++)
      for (let x = 8; x < 15; x++) {
        if (!b.grid.isBlock(x, 0, z) || (x <= 9 && z >= 9)) continue;
        const h = Math.round(3.4 * (1 - Math.hypot(x - 12, z - 10.5) / 4.4) + (hash(x, 1, z, 425) - 0.4) * 1.6);
        for (let y = 1; y <= h; y++) b.grow(x, y, z, OLD);
      }
    b.fill(13, 1, 12, 13, 3, 12, OLD);
    b.fill(12, 1, 13, 12, 2, 13, B.WoodDark);
    b.fill(10, 1, 13, 11, 1, 13, B.WoodDark);

    // ---- ivy, a pine that has moved in, a lamp somebody left
    for (let x = 0; x < 15; x++)
      for (let z = 0; z < 15; z++) {
        const r = Math.hypot(x - C, z - C);
        if (r <= OUTER || r > 6.7 || (z > 11 && x > 4 && x < 10)) continue;
        if (hash(x, 5, z, 427) < 0.34) for (let y = 16; y > 4; y--) {
          const touching = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => b.grid.isBlock(x + dx, y, z + dz));
          if (touching && b.empty(x, y, z)) { vine(b, x, y, z, 3 + Math.floor(hash(x, 6, z, 429) * 6)); break; }
        }
      }
    pine(b, 13, 1, 9, 431);
    b.dropLoose();
    b.prop('stone_garden_lantern', 3, 1, 13);

    b.enemy('fallen hall', 'restless_spirit', 8, 1, 8);
    b.enemy('loft', 'restless_spirit', 6, LOFT + 1, 4);
    b.enemy('rubble', 'wolf', 9, 1, 9);
    b.loot('walled alcove', 'treasure', 8, 1, 4, 'locked');
    b.loot('loft cache', 'common', 8, LOFT + 1, 5);
    b.spot('hollow wall', 7, 1, 6);
  },
});
