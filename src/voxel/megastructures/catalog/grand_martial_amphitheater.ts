import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../../prefabs/schema';
import { defineMega, rect } from '../builder';
import { taiji } from './kit';

const S = 39, C = 19;
/** The land outside is level with this layer; the fighting floor lies GROUND below it. */
const GROUND = 4, G = GROUND + 1;
/** Rings counted inward from the outer wall: top layer of each. Ring 8 is the podium wall over the sand. */
const TOP = [8, 7, 7, 7, 6, 5, 4, 3, 4];
const WALK = 7;

/**
 * Sunken tournament ground: a 21 x 21 fighting floor under the open sky, stands on all four sides
 * with a roofed gallery along the rim, fighters' gates east and west, the judges' pavilion north.
 */
export const grandMartialAmphitheater = defineMega({
  id: 'grand_martial_amphitheater',
  name: 'Grand Martial Amphitheater',
  size: { x: S, y: 27, z: S },
  placement: 'surface',
  category: 'sect',
  groundY: GROUND,
  sockets: [socket('E', C, 'arch', G), socket('S', C, 'arch', G), socket('W', C, 'arch', G)],
  build(b) {
    const ring = (x: number, z: number) => Math.min(x, z, S - 1 - x, S - 1 - z);

    // ---- bowl
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
      const k = ring(x, z);
      if (k > 8) continue;
      const top = TOP[k];
      b.fill(x, 0, z, x, top, z, B.Stone);
      const t = Math.abs((k === z || k === S - 1 - z ? x : z) - C);
      if (k === 0) b.fill(x, G, z, x, top, z, (_x, y) => (y === top ? B.Plaster : t % 4 === 0 ? B.Vermilion : B.Brick));
      else if (k < 4) b.set(x, top, z, B.PlazaTile);
      else if (k < 8) b.set(x, top, z, t % 6 === 3 ? B.Plaster : k % 2 ? B.WoodPlank : B.Vermilion); // benches, with aisles of steps
      else {
        b.fill(x, 1, z, x, top, z, (_x, y) => (y === top ? B.Plaster : y === 1 ? B.Stone : t % 6 <= 1 ? B.Vermilion : B.Brick));
        if (t % 6 === 0) b.set(x, 2, z, B.GoldTrim);
      }
    }
    // ---- fighting floor
    b.slab(rect(9, 9, 29, 29), 0, (x, _y, z) => {
      const d = Math.max(Math.abs(x - C), Math.abs(z - C));
      return d === 10 ? B.Stone : d === 8 ? B.Vermilion : (x + z) % 2 ? B.PlazaTile : d % 4 === 1 ? B.Stone : B.PlazaTile;
    });
    taiji(b, C, 0, C, 5);
    b.carve(rect(9, 9, 29, 29), 1, 20);

    // ---- roofed gallery along the rim, open where the pavilion and the gatehouses stand
    const roofed = (x: number, z: number) => !(z <= 4 && x >= 10 && x <= 28) && !((x <= 4 || x >= S - 5) && z >= 14 && z <= 24);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
      const k = ring(x, z);
      if (k > 4 || !roofed(x, z)) continue;
      const t = Math.abs((k === z || k === S - 1 - z ? x : z) - C), corner = (x < 5 || x > S - 6) && (z < 5 || z > S - 6);
      const lift = corner && k === 0 ? Math.max(0, 2 - Math.min(Math.abs(x < 5 ? x : S - 1 - x) + Math.abs(z < 5 ? z : S - 1 - z), 4) / 2) : 0;
      const y = 13 + [0, 1, 2, 1, 0][k] + Math.round(lift);
      const p = k === 2 || k === 0 || k === 4 ? B.RoofRidge : t % 3 === 0 ? B.Crate : B.Thatch;
      for (let q = 13 + [0, 0, 1, 1, 0][k]; q <= y; q++) b.set(x, q, z, p);
      if (k === 2) b.set(x, y + 1, z, t % 6 === 0 ? B.GoldTrim : B.RoofRidge);
    }
    const posts = [2, 7, 12, 16, 22, 26, 31, 36];
    for (const a of posts) for (const [k, foot] of [[1, 8], [3, 8]] as const) for (const [x, z] of [[a, k], [a, S - 1 - k], [k, a], [S - 1 - k, a]]) {
      if (!roofed(x, z) || ring(x, z) !== k) continue;
      b.column(x, z, foot, 12, B.Vermilion);
      b.set(x, foot, z, B.Stone);
      b.set(x, 12, z, B.GoldTrim);
      if (k === 3 && a !== 16 && a !== 22) b.set(x, 13, z, B.WoodDark);
    }
    for (const x of [3, S - 4]) for (const z of [3, S - 4]) {
      b.column(x, z, 8, 13, B.Vermilion);
      b.set(x, 11, z + (z < C ? 1 : -1), B.Lantern);
    }

    // ---- spectators' stair, south
    b.fill(C - 2, G, S - 4, C + 2, 12, S - 1, CarveAir);
    for (let i = 0; i < 4; i++) b.fill(C - 2, GROUND + i, S - 1 - i, C + 2, GROUND + i, S - 1 - i, i ? B.Stone : B.PlazaTile);
    for (const s of [-3, 3]) {
      b.fill(C + s, G, S - 1, C + s, 12, S - 1, B.Vermilion);
      b.set(C + s, 11, S - 1, B.GoldTrim);
      b.set(C + s, 10, S - 2, B.Lantern);
      b.fill(C + s, 8, S - 3, C + s, 8, S - 2, B.Plaster);
    }
    b.fill(C - 3, 12, S - 1, C + 3, 12, S - 1, (x) => (Math.abs(x - C) <= 1 ? B.GoldTrim : B.WoodDark));
    b.entrance('spectators stair', 'S', C, G, S - 1, 5, 7);

    // ---- fighters' gates, east and west: down from the street, under the walk, on to the floor
    b.mirrorX((m) => {
      const floor = [4, 4, 3, 2, 1, 0, 0, 0, 0];
      for (const z of [C - 3, C + 3]) for (let x = 0; x <= 8; x++) b.fill(m(x), 0, z, m(x), x <= 4 ? 10 : 6, z, (_x, y) => (y === (x <= 4 ? 10 : 6) ? B.Plaster : B.Brick));
      floor.forEach((y, x) => {
        b.fill(m(x), y + 1, C - 2, m(x), 9, C + 2, CarveAir);
        b.fill(m(x), 0, C - 2, m(x), y, C + 2, x >= 2 && x <= 4 ? B.Stone : B.PlazaTile);
      });
      // Landing over the inner mouth, and the raised walk over the outer one.
      b.fill(m(5), 6, C - 3, m(8), 6, C + 3, B.WoodPlank);
      b.fill(m(8), 6, C - 3, m(8), 7, C + 3, B.Vermilion);
      b.fill(m(8), 7, C - 1, m(8), 7, C + 1, B.GoldTrim);
      b.fill(m(0), 10, C - 3, m(4), 10, C + 3, B.WoodPlank);
      b.fill(m(0), 10, C - 3, m(0), 11, C + 3, B.Vermilion);
      b.fill(m(4), 10, C - 3, m(4), 11, C + 3, B.Vermilion);
      b.fill(m(0), 10, C - 1, m(0), 11, C + 1, B.GoldTrim);
      for (const s of [-1, 1]) {
        for (const [i, y] of [[4, 10], [5, 9], [6, 8]]) b.fill(m(1), WALK, C + s * i, m(3), y, C + s * i, B.Stone);
        for (const x of [0, 4]) {
          b.column(m(x), C + s * 3, 11, 15, B.Vermilion);
          b.set(m(x), 14, C + s * 3, B.GoldTrim);
        }
        b.set(m(1), 14, C + s * 3, B.Lantern);
        b.set(m(8), 5, C + s * 3, B.GoldTrim);
        b.set(m(8), 8, C + s * 3, B.Lantern); // over the fighters' mouth
      }
      b.fill(m(0), 15, C - 3, m(0), 15, C + 3, B.WoodDark);
      b.fill(m(4), 15, C - 3, m(4), 15, C + 3, B.WoodDark);
      const a = Math.min(m(0), m(4)), e = Math.max(m(0), m(4));
      b.grandRoof(rect(a, C - 6, e, C + 6), 16, { rise: [1, 1], sweep: 2, axis: 'z', ridge: 'small' });
    });
    b.entrance('west fighters gate', 'W', 0, G, C, 5, 5, 2);
    b.entrance('east fighters gate', 'E', S - 1, G, C, 5, 5, 2);

    // ---- judges' pavilion, north
    const deck = rect(12, 1, 26, 8);
    b.fill(deck.x0, 1, deck.z0, deck.x1, 8, deck.z1, B.Brick);
    b.fill(deck.x0, 8, 0, deck.x1, 8, 0, B.Brick);
    b.slab(deck, 9, B.WoodPlank);
    b.ring(deck, 9, B.Plaster);
    b.fill(deck.x0, 9, 0, deck.x1, 9, 0, B.Plaster);
    b.fill(deck.x0 + 1, 2, 8, deck.x1 - 1, 7, 8, (x, y) => (Math.abs(x - C) <= 2 ? (Math.abs(x - C) === 2 || y === 2 || y === 7 ? B.GoldTrim : B.Vermilion) : (Math.abs(x - C) - 2) % 4 === 0 ? B.Vermilion : B.Brick));
    for (const s of [-1, 1]) {
      b.fill(C + s * 9, WALK, 1, C + s * 9, WALK, 3, B.PlazaTile);
      b.fill(C + s * 8, WALK, 1, C + s * 8, 8, 3, B.Stone);
      b.fill(C + s * 8, 8, 4, C + s * 8, 8, 4, B.Stone);
    }
    b.fill(deck.x0, 10, 0, deck.x1, 14, 0, (x, y) => ((x - deck.x0) % 7 === 0 ? B.Vermilion : y === 14 ? B.WoodDark : (x - C) % 2 ? B.PaperScreen : B.WoodDark));
    b.balustrade(rect(deck.x0, 1, deck.x1, 8), 10, (x, z) => z < 5 || Math.abs(x - C) <= 2, B.Vermilion); // open in front of the chief judge
    b.fill(C - 2, 10, 1, C + 2, 10, 6, (x, _y, z) => (Math.abs(x - C) === 2 || z === 6 ? B.GoldTrim : B.Vermilion));
    for (const x of [12, 16, 22, 26]) b.pillar(x, 8, 10, 15);
    for (const x of [12, 26]) b.pillar(x, 4, 10, 15);
    b.fill(12, 15, 8, 26, 15, 8, (x) => (Math.abs(x - C) % 2 ? B.WoodDark : B.GoldTrim));
    for (const x of [12, 26]) b.fill(x, 15, 1, x, 15, 7, B.WoodDark);
    b.fill(12, 15, 0, 26, 15, 0, B.WoodDark);
    for (const x of [14, 24]) b.set(x, 14, 8, B.Lantern);
    for (const x of [C - 3, C + 3]) {
      b.fill(x, 15, 1, x, 15, 7, B.WoodDark);
      b.hangLantern(x, 15, 15, 6);
    }
    b.grandRoof(rect(9, 0, 29, 10), 16, { rise: [0, 1, 1, 1, 1], gable: 3, sweep: 3, lantern: B.SpiritLantern, lining: rect(12, 0, 26, 8) });

    // ---- lights along the podium
    for (const [x, z] of [[8, 8], [30, 8], [8, 30], [30, 30]]) {
      b.set(x, 5, z, B.WoodDark);
      b.set(x, 6, z, B.Lantern);
    }

    // ---- furniture
    b.place('imperial_throne', C + 0.5, 11, 2.5, 0, { tag: 'chief_judge' });
    b.placePair('tea_table_set', 15, 10, 3);
    b.placePair('weapon_rack', 5, 8, 1.5);
    b.placePair('stone_garden_lantern', 5, 8, S - 2);

    b.hall('fighting floor', 9, 1, 9, 29, 15, 29);
    b.spot('duel west', C - 5, 1, C);
    b.spot('duel east', C + 5, 1, C);
    b.spot('chief judge', C, 11, 6);
    b.spot('south stand', C, 6, S - 6);
    b.spot('west gate', 1, G, C);
    b.spot('east gate', S - 2, G, C);
    b.landing('fighting floor', C, 1, C);
    b.landing('north west stand', 7, 4, 12);
    b.landing('north east stand', S - 8, 4, 12);
  },
});
