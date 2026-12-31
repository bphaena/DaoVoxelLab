import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../../prefabs/schema';
import { defineMega, grow, rect } from '../builder';
import { flags, taiji } from './kit';

const W = 43, D = 31, MX = 21;
const FLOOR = 4, F = FLOOR + 1;
const SLATE = { tile: B.RoofSlate, rib: B.Stone, trim: B.RoofRidge } as const;

/**
 * A mountain sect's seat: ceremonial arch, sunlit court with the yin-yang, a broad stair, and a
 * double-eaved lecture hall. Scripture and alchemy towers flank the court; the flying disciples
 * use their open upper floors and the side terraces for meditation.
 */
export const grandSectCitadel = defineMega({
  id: 'grand_sect_citadel',
  name: 'Grand Sect Citadel',
  size: { x: W, y: 32, z: D },
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', MX, 'arch')],
  build(b) {
    const hall = rect(6, 2, W - 7, 13);
    b.slab(rect(0, 0, W - 1, D - 1), 0, flags(B.PlazaTile, B.Stone, 5, MX, 24));

    // ---- high platform and the broad stair
    b.terrace(rect(0, 0, W - 1, 16), 1, FLOOR, B.Cobble, B.PlazaTile);
    b.ring(rect(0, 0, W - 1, 16), 1, B.Stone);
    for (let x = 0; x < W; x += 3) b.column(x, 16, 1, FLOOR - 1, B.Stone);
    b.balustrade(rect(0, 0, W - 1, 16), F, (x, z) => z === 16 && (Math.abs(x - MX) <= 7 || (x >= 1 && x <= 5) || (x >= W - 6 && x <= W - 2)));
    b.stairsNorth(MX - 6, MX + 6, 20, 1, 4);
    for (let i = 0; i < 4; i++) for (const s of [-3, 3]) b.set(MX + s, 1 + i, 20 - i, B.GoldTrim);

    // ---- lecture hall
    b.facade(hall, F, 18, { bay: 5, dado: 2 });
    b.slab(grow(hall, -1), FLOOR, flags(B.WoodPlank, B.WoodDark, 4, MX, 8));
    b.fill(MX - 7, F, 2, MX + 7, 18, 2, B.PlasterWarm);
    for (const x of [MX - 7, MX + 7]) b.column(x, 2, F, 18, B.Vermilion);
    b.fill(MX - 6, 18, 2, MX + 6, 18, 2, B.GoldTrim);
    // The sect's crest: a great sword standing through a ring of gold.
    for (let y = 7; y <= 17; y++) for (let x = MX - 5; x <= MX + 5; x++) if (Math.abs(Math.hypot(x - MX, y - 12) - 5) < 0.55) b.set(x, y, 2, B.GoldTrim);
    b.fill(MX, 10, 2, MX, 17, 2, B.RoofSlate);
    b.fill(MX - 2, 9, 2, MX + 2, 9, 2, B.GoldTrim);
    b.fill(MX, 7, 2, MX, 8, 2, B.Vermilion);
    b.fill(MX - 6, F, 3, MX + 6, F, 6, B.WoodDark); // lecture dais
    b.fill(MX - 5, F, 3, MX + 5, F, 5, B.Vermilion);
    b.fill(MX - 1, FLOOR, 7, MX + 1, FLOOR, 15, B.Vermilion);

    // ---- portico and the two roofs
    b.mirrorX((m) => {
      for (const x of [5, 8, 13, 18]) b.pillar(m(x), 15, F, 11);
    });
    b.fill(5, 11, 15, W - 6, 11, 15, (x) => (Math.abs(x - MX) % 3 === 0 ? B.GoldTrim : B.WoodDark));
    b.brackets(hall, 11);
    b.grandRoof(rect(3, 0, W - 4, 16), 12, { rise: [0, 1, 1], steps: 3, hole: hall, sweep: 3, lantern: B.Lantern, ...SLATE });
    b.brackets(hall, 17);
    b.grandRoof(rect(3, 0, W - 4, 16), 19, { rise: [0, 1, 0, 1, 1, 1, 1, 1], gable: 4, sweep: 4, lantern: B.SpiritLantern, lining: grow(hall, -1), gablePaint: B.PlasterWarm, ...SLATE });
    b.grandDoor('hall door', 'S', MX, F, hall.z1, 5, 6);
    for (const s of [-1, 1]) b.grandDoor(s < 0 ? 'west hall door' : 'east hall door', 'S', MX + s * 10, F, hall.z1, 3, 4, { light: null, plaque: false });
    b.mirrorX((m) => {
      b.fill(m(12), 18, 3, m(12), 18, 12, B.WoodDark);
      b.fill(m(17), 18, 3, m(17), 18, 12, B.WoodDark);
      b.hangLantern(m(12), 18, 17, 9);
      b.hangLantern(m(17), 18, 17, 9);
      for (const z of [5, 10]) b.set(m(7), 9, z, B.Lantern);
      b.set(m(MX - 7), 10, 3, B.SpiritLantern);
    });

    // ---- side doors of the hall lead out to the meditation terraces
    b.mirrorX((m) => {
      for (let h = 0; h < 4; h++) for (let t = -1; t <= 1; t++) b.set(m(6), F + h, 8 + t, CarveAir);
      b.fill(m(6), F + 4, 6, m(6), F + 4, 10, B.WoodDark);
      b.tree(m(2), F, 2, 6, 2, B.PineLeaves);
      // Steps from the terrace up to the tower's open floor.
      for (let i = 0; i < 3; i++) b.fill(m(2), F, 14 + i, m(4), F + i, 14 + i, B.Stone);
      b.fill(m(2), 1, 17, m(4), 7, 18, B.Stone);
    });

    // ---- scripture tower (west) and alchemy tower (east)
    b.mirrorX((m) => {
      const x0 = Math.min(m(2), m(8)), x1 = Math.max(m(2), m(8)), t = rect(x0, 19, x1, 25);
      b.facade(t, 1, 6, { bay: 3, dado: 1 });
      b.slab(grow(t, -1), 0, B.WoodPlank);
      b.slab(grow(t, 1), 7, B.WoodPlank);
      b.ring(grow(t, 1), 7, B.WoodDark);
      b.brackets(t, 5);
      const steps = (x: number) => x >= Math.min(m(2), m(4)) && x <= Math.max(m(2), m(4));
      b.balustrade(grow(t, 1), 8, (x, z) => z === 18 && steps(x), B.Vermilion);
      for (const x of [x0, x1]) for (const z of [19, 25]) b.pillar(x, z, 8, 12);
      b.ring(t, 12, (x, _y, z) => ((x + z) % 2 ? B.GoldTrim : B.WoodDark));
      b.grandRoof(grow(t, 2), 13, { rise: [0, 1, 1, 1, 2], sweep: 1, lantern: B.Lantern, lining: t, ...SLATE });
    });
    b.grandDoor('scripture alcove', 'E', 8, 1, 22, 3, 4, { light: null, plaque: false });
    b.grandDoor('alchemy alcove', 'W', W - 9, 1, 22, 3, 4, { light: null, plaque: false });

    // ---- ceremonial arch and the precinct wall, kept low so the hall towers over it
    b.fill(0, 1, 28, W - 1, 3, 28, (_x, y) => (y === 1 ? B.Stone : B.PlasterWarm));
    b.fill(0, 4, 27, W - 1, 4, 29, B.RoofSlate);
    b.fill(0, 5, 28, W - 1, 5, 28, B.RoofRidge);
    for (const x of [0, W - 1]) b.fill(x, 4, 27, x, 4, 29, B.GoldTrim);
    b.fill(MX - 8, 1, 26, MX + 8, 15, 30, CarveAir);
    const post = (x: number, top: number) => {
      b.fill(x, 1, 27, x, 1, 29, B.Plaster);
      b.fill(x, 2, 27, x, 2, 29, B.Stone);
      b.column(x, 28, 1, top, B.Vermilion);
      b.set(x, top - 1, 28, B.GoldTrim);
    };
    for (const s of [-1, 1]) {
      post(MX + s * 4, 12);
      post(MX + s * 8, 7);
      b.fill(MX + s * 5, 6, 28, MX + s * 9, 6, 28, B.WoodDark);
      b.fill(MX + s * 5, 7, 28, MX + s * 9, 7, 28, B.Vermilion);
      b.fill(MX + s * 5, 8, 27, MX + s * 9, 8, 29, B.RoofSlate);
      b.fill(MX + s * 5, 9, 28, MX + s * 9, 9, 28, B.RoofRidge);
      b.set(MX + s * 10, 8, 28, B.RoofRidge);
      b.set(MX + s * 10, 9, 28, B.GoldTrim);
      b.set(MX + s * 4, 7, 29, B.WoodDark);
      b.set(MX + s * 4, 6, 29, B.Lantern);
    }
    b.fill(MX - 3, 9, 28, MX + 3, 9, 28, B.WoodDark);
    b.fill(MX - 3, 10, 28, MX + 3, 10, 28, (x) => (Math.abs(x - MX) <= 1 ? B.GoldTrim : B.Vermilion));
    b.fill(MX - 5, 11, 28, MX + 5, 11, 28, B.WoodDark);
    for (let x = MX - 5; x <= MX + 5; x++) for (const z of [27, 29]) b.set(x, 11, z, x % 2 ? B.Vermilion : B.WoodDark);
    b.fill(MX - 6, 12, 26, MX + 6, 12, 30, (x, _y, z) => (z === 26 || z === 30 || Math.abs(x - MX) === 6 ? B.RoofRidge : (x - MX) % 3 === 0 ? B.Stone : B.RoofSlate));
    b.fill(MX - 5, 13, 27, MX + 5, 13, 29, (x) => ((x - MX) % 3 === 0 ? B.Stone : B.RoofSlate));
    b.fill(MX - 5, 14, 28, MX + 5, 14, 28, B.RoofRidge);
    for (const s of [-6, 6]) for (const z of [26, 30]) b.set(MX + s, 13, z, B.GoldTrim);
    for (const s of [-5, 5]) b.set(MX + s, 15, 28, B.GoldTrim);
    b.set(MX, 15, 28, B.SpiritLantern);
    b.set(MX, 16, 28, B.GoldTrim);
    b.entrance('ceremonial arch', 'S', MX, 1, 28, 7, 8);

    // ---- the court
    taiji(b, MX, 0, 24, 3);
    b.mirrorX((m) => {
      b.brazier(m(12), 1, 21, B.Lantern);
      b.tree(m(10), 1, 18, 5, 2);
    });

    // ---- furniture
    b.place('magistrate_desk', MX + 0.5, F + 1, 5, 0, { tag: 'lectern' });
    b.placePair('bonsai_stand', MX - 5, F + 1, 4);
    for (const x of [12.5, 16.5]) for (const z of [8.5, 11]) b.placePair('meditation_mat', x, F, z);
    b.placePair('scroll_bookshelf', 9.5, F, 3.5);
    b.placePair('weapon_rack', 7.5, F, 5, 3);
    b.place('scroll_bookshelf', 4.5, 1, 20.5);
    b.place('scroll_bookshelf', 3.5, 1, 23.5, 3);
    b.place('tea_table_set', 6, 1, 24);
    b.place('alchemy_cauldron', W - 5, 1, 21, 0, { tag: 'pill_furnace' });
    b.place('spirit_crystal_cluster', W - 4, 1, 24);
    b.placePair('meditation_mat', 5.5, 8, 22);
    b.placePair('meditation_mat', 3.5, F, 6);
    b.placePair('stone_garden_lantern', 2, F, 11);
    b.placePair('training_dummy', 14, 1, 24);

    b.hall('lecture hall', 8, F, 7, W - 9, 16, 12);
    b.spot('lecture dais', MX, F + 1, 6);
    b.spot('lecture floor', MX, F, 10);
    b.spot('court', MX, 1, 24);
    b.spot('scripture alcove', 6, 1, 22);
    b.spot('alchemy alcove', W - 7, 1, 23);
    b.landing('west meditation terrace', 2, F, 8);
    b.landing('east meditation terrace', W - 3, F, 8);
    b.landing('west tower terrace', 7, 8, 24);
    b.landing('east tower terrace', W - 8, 8, 24);
  },
});
