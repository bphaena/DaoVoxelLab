import { BlockId as B } from '../../blocks';
import { CarveAir, rotateXZ, socket, type Rotation } from '../../prefabs/schema';
import { defineMega, grow, rect, type Rect } from '../builder';
import { flags } from './kit';

const S = 31, C = 15;
const sq = (r: number): Rect => rect(C - r, C - r, C + r, C + r);

/** The storeys you can climb: floor layer, half-width of the wall, of the balcony, and of the roof above. */
const STOREYS = [
  { floor: 2, wall: 8, deck: 0, eave: 12 },
  { floor: 10, wall: 7, deck: 10, eave: 11 },
  { floor: 15, wall: 6, deck: 9, eave: 10 },
  { floor: 20, wall: 5, deck: 8, eave: 8 },
] as const;
/** Closed tiers above them: half-width of the neck and of the roof, layer of the roof. */
const TIERS = [[5, 7, 26], [4, 6, 28], [3, 5, 30], [2, 4, 32], [2, 3, 34]] as const;

/**
 * Nine roofs around a spirit axis. Four storeys can be climbed by the stair that winds round the
 * core; each of the upper three opens on to a balcony that runs all the way round.
 */
export const nineTierAscensionPagoda = defineMega({
  id: 'nine_tier_ascension_pagoda',
  name: 'Nine-Tier Ascension Pagoda',
  size: { x: S, y: 38, z: S },
  placement: 'surface',
  category: 'sect',
  sockets: [socket('N', C, 'arch'), socket('E', C, 'arch'), socket('S', C, 'arch'), socket('W', C, 'arch')],
  build(b) {
    const axis = (x: number, z: number) => Math.min(Math.abs(x - C), Math.abs(z - C));

    // ---- plot and a two-step marble terrace
    b.slab(sq(C), 0, flags(B.PlazaTile, B.Stone, 5, C, C));
    b.terrace(sq(13), 1, 1, B.Stone, B.Stone, B.Stone);
    b.terrace(sq(12), 2, 2, B.Plaster, flags(B.PlazaTile, B.Stone, 4, C, C));
    b.balustrade(sq(12), 3, (x, z) => axis(x, z) <= 3);
    for (const [x, z] of [[C, 27], [C, 3], [27, C], [3, C]]) b.set(x, 2, z, B.GoldTrim);

    // ---- storeys, each under its own roof
    STOREYS.forEach((s, i) => {
      const top = i + 1 < STOREYS.length ? STOREYS[i + 1].floor : 25, wall = sq(s.wall);
      b.facade(wall, s.floor + 1, top - 1, { bay: i === 0 ? 6 : 4, dado: 1 });
      if (i === 0) b.brackets(wall, top - 2); // the balconies keep their full headroom
      if (i + 1 < STOREYS.length) {
        const deck = sq(STOREYS[i + 1].deck);
        b.grandRoof(sq(s.eave), top - 1, { rise: [0, 1], steps: 2, hole: grow(deck, 0), sweep: 2, lantern: B.Lantern, ridge: false, eave: B.Thatch });
        b.slab(deck, top, B.WoodPlank);
        b.ring(deck, top, B.WoodDark);
        b.ring(deck, top + 1, (x, _y, z) => (axis(x, z) % 4 === 0 || (Math.abs(x - C) === Math.abs(z - C)) ? B.GoldTrim : B.Vermilion));
        b.slab(grow(sq(s.wall), 1), top - 1, B.WoodDark);
        b.carve(grow(wall, -1), top - 1, top - 1);
      } else b.grandRoof(sq(s.eave), top - 1, { rise: [0, 1], steps: 4, sweep: 2, lantern: B.Lantern, ridge: false, eave: B.Thatch });
    });

    // ---- five closed tiers drawing in to the crown: lit necks between plates of tile
    for (const [neck, r, y] of TIERS) {
      b.slab(sq(neck), y - 1, (x, _y, z) => (Math.abs(x - C) === neck && Math.abs(z - C) === neck ? B.Vermilion : axis(x, z) % 2 ? B.Vermilion : B.PaperScreen));
      b.slab(sq(r), y, (x, _y, z) => {
        const corner = Math.abs(x - C) === Math.abs(z - C);
        return corner ? B.RoofRidge : axis(x, z) % 3 === 0 ? B.Crate : B.Thatch;
      });
      b.slab(sq(neck), y, B.WoodDark);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.set(C + sx * r, y + 1, C + sz * r, B.GoldTrim);
        if (r > 4) {
          b.set(C + sx * (r - 1), y + 1, C + sz * r, B.RoofRidge);
          b.set(C + sx * r, y + 1, C + sz * (r - 1), B.RoofRidge);
        }
      }
    }

    // ---- crystal crown
    b.slab(sq(1), 35, B.GoldTrim);
    b.column(C, C, 35, 37, B.SpiritCrystal);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      b.set(C + dx, 36, C + dz, B.SpiritCrystal);
      b.set(C + dx * 2, 35, C + dz * 2, B.SpiritCrystal);
    }

    // ---- floors, spirit axis and the stair that winds clockwise round it
    b.slab(sq(7), 2, flags(B.PlazaTile, B.Stone, 4, C, C));
    for (const x of [C - 1, C + 1]) for (const z of [C - 1, C + 1]) b.column(x, z, 3, 24, B.Vermilion);
    b.column(C, C, 3, 24, B.WoodDark);
    for (const [y0, y1] of [[3, 9], [11, 14], [16, 19], [21, 24]]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      b.column(C + dx, C + dz, y0, y1, B.GoldTrim);
      b.set(C + dx, y0, C + dz, B.WoodDark);
      b.set(C + dx, y0 + 2, C + dz, B.SpiritCrystal);
    }
    /** Step `i` (0..4) of the flight on side `k`; 5 is the landing on the corner after it. */
    const climb = (k: number, i: number, floor: number, top: number, ceiling: number): void => {
      for (const x of [C - 3, C - 2]) for (const z of i < 5 ? [C + 2 - i] : [C - 3]) {
        const c = rotateXZ(x, z, S, S, (k % 4) as Rotation);
        b.set(c.x, top, c.z, B.WoodPlank);
        if (top - 1 > floor) b.set(c.x, top - 1, c.z, B.WoodDark);
        if (top < ceiling) b.fill(c.x, top + 1, c.z, c.x, Math.max(ceiling, top + 3), c.z, CarveAir);
      }
    };
    for (let i = 0; i < 6; i++) climb(0, i, 2, 3 + i, 10);
    climb(1, 0, 2, 9, 10);
    climb(1, 1, 2, 10, 10);
    for (let i = 0; i < 5; i++) climb(2, i, 10, 11 + i, 15);
    for (let i = 0; i < 5; i++) climb(3, i, 15, 16 + i, 20);

    // ---- doors: a monumental one to the south, plain ones on every other side and storey
    b.grandDoor('south gate', 'S', C, 3, C + 8, 5, 5, { plaque: false });
    for (const [side, x, z] of [['N', C, C - 8], ['E', C + 8, C], ['W', C - 8, C]] as const) b.grandDoor(`${side} gate`, side, x, 3, z, 3, 4, { plaque: false, light: null });
    for (const s of STOREYS.slice(1)) for (let h = 1; h <= 3; h++) for (let t = -1; t <= 1; t++) for (const d of [-s.wall, s.wall]) {
      b.set(C + t, s.floor + h, C + d, CarveAir);
      b.set(C + d, s.floor + h, C + t, CarveAir);
    }

    // ---- furniture
    b.placePair('stone_garden_lantern', C - 5, 1, S - 1);
    b.placePair('stone_garden_lantern', C - 5, 1, 1);
    b.placePair('meditation_mat', 10, 3, 20);
    b.placePair('spirit_crystal_cluster', 9.5, 3, 9);
    b.place('scroll_bookshelf', 9.5, 11, 11, 3);
    b.place('scroll_bookshelf', 9.5, 11, 19.5, 3);
    b.place('bonsai_stand', 20, 11, 20.5, 2);
    b.place('tea_table_set', 18.5, 16, 11);
    b.place('meditation_mat', 12.8, 21, 19);

    b.hall('ground hall', 8, 3, 18, 22, 9, 22);
    b.spot('spirit axis', C, 3, C + 5);
    b.spot('sutra floor', C, 11, C + 5);
    b.spot('tea floor', C, 16, C + 5);
    b.spot('ascension chamber', C, 21, C + 4);
    for (const s of STOREYS.slice(1)) {
      const d = s.wall + 1;
      b.landing(`south balcony ${s.floor}`, C, s.floor + 1, C + d);
      b.landing(`north balcony ${s.floor}`, C, s.floor + 1, C - d);
      b.landing(`east balcony ${s.floor}`, C + d, s.floor + 1, C);
      b.landing(`west balcony ${s.floor}`, C - d, s.floor + 1, C);
    }
    b.fixture('spirit-crown', { x: C - 2, y: 35, z: C - 2 }, { x: C + 2, y: 37, z: C + 2 });
  },
});
