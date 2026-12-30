import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { defineBlueprint, mix, rect } from '../../builder';

const SLATE = mix(B.RoofSlate, B.CaveStone, 0.25, 81);

/** Black mountain temple of a blood sect: ember slits, twin braziers, a ritual circle before the idol. */
export const cultistRitualTemple = defineBlueprint({
  id: 'cultist_ritual_temple',
  name: 'Cultist Ritual Temple',
  footprint: 'M_RECT',
  height: 22,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', 9)],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, SLATE);
    b.walls(rect(2, 1, 16, 9), 1, 7, {
      corner: B.RoofRidge, post: B.Vermilion, bay: 3, fill: SLATE, base: B.RoofRidge, baseRows: 2, beam: B.Vermilion, windowRows: [4, 5], window: B.OvenGlow, windowHalf: 0,
    });
    b.slab(rect(3, 2, 15, 8), 0, B.RoofRidge);
    b.carve(rect(8, 10, 10, 12), 1, 4);
    b.fill(8, 0, 9, 10, 0, 12, B.Vermilion);

    // ---- skirt roof and steep black crown edged in vermilion, horns like blades
    b.roof(rect(0, 0, 18, 12), 8, { rise: [0, 1, 1], hole: rect(5, 3, 13, 8), maxSteps: 3, horn: 3, tip: B.Vermilion });
    b.walls(rect(5, 3, 13, 8), 8, 12, {
      corner: B.Vermilion, post: B.Vermilion, bay: 2, fill: SLATE, base: SLATE, baseRows: 3, beam: B.RoofRidge, windowRows: [4], window: B.Lantern,
    });
    b.roof(rect(3, 1, 15, 10), 13, { rise: [1, 1, 1, 1], horn: 3, tile: B.RoofRidge, trim: B.Vermilion, tip: B.GoldTrim, ridge: false });
    b.meetRoof(rect(5, 3, 13, 8), 12, B.RoofRidge);
    for (let x = 7; x <= 11; x++) {
      b.fill(x, 18, 5, x, 18, 6, B.Vermilion);
      if (x % 2 === 1) b.fill(x, 19, 5, x, x === 9 ? 20 : 19, 6, B.RoofRidge); // spines
    }

    // ---- front: great pillars, banners with a gold eye, the outer braziers
    b.doorway(9, 1, 9, 'S', { jamb: B.RoofRidge, lantern: null });
    for (const x of [2, 6, 12, 16]) {
      b.set(x, 1, 11, B.RoofRidge);
      b.column(x, 11, 2, 8, B.Vermilion);
    }
    b.fill(2, 7, 11, 16, 7, 11, B.RoofRidge);
    b.fill(8, 6, 11, 10, 6, 11, B.RoofRidge); // name board
    b.set(9, 6, 11, B.GoldTrim);
    for (const x of [4, 14]) {
      b.fill(x, 3, 10, x, 7, 10, B.Vermilion);
      b.set(x, 5, 10, B.GoldTrim);
      b.set(x, 1, 12, B.RoofRidge);
      b.fill(x - 1, 2, 12, x + 1, 2, 12, B.IronBlock);
      b.set(x, 3, 12, B.OvenGlow);
      b.set(x, 4, 12, B.OvenGlow);
    }

    // ---- ritual circle let into the floor
    for (let z = 2; z <= 8; z++)
      for (let x = 5; x <= 13; x++) {
        const d = Math.hypot(x - 9, z - 6);
        if (d >= 1.8 && d < 2.6) b.set(x, 0, z, B.Vermilion);
        else if (d < 1.8) b.set(x, 0, z, B.CaveStone);
      }
    b.set(9, 0, 6, B.SpiritCrystal);
    for (const [x, z] of [[8, 5], [10, 5], [8, 7], [10, 7]]) b.set(x, 0, z, B.GoldTrim);
    b.fill(9, 0, 9, 9, 0, 9, B.Vermilion);

    // ---- altar and idol against the north wall: horned black mask, burning eyes and mouth
    b.fill(6, 1, 2, 12, 1, 3, B.CaveStone);
    b.fill(8, 2, 3, 10, 2, 3, B.RoofRidge);
    b.set(9, 2, 3, B.Vermilion);
    b.set(8, 3, 3, B.Plaster); // offerings
    b.set(10, 3, 3, B.SpiritCrystal);
    b.fill(7, 2, 2, 11, 7, 2, B.RoofRidge);
    for (const x of [8, 10]) b.set(x, 6, 2, B.OvenGlow);
    b.fill(8, 4, 2, 10, 4, 2, B.Vermilion);
    b.set(9, 4, 2, B.OvenGlow);
    for (const x of [6, 12]) {
      b.set(x, 7, 2, B.GoldTrim);
      b.set(x, 6, 2, B.RoofRidge);
      // Twin braziers.
      b.set(x, 1, 5, B.RoofRidge);
      b.set(x, 2, 5, B.IronBlock);
      b.set(x, 3, 5, B.OvenGlow);
    }
    // ---- side aisles: slate columns, chained offerings, scripture chests
    b.mirrorX((mx) => {
      for (const z of [3, 7]) {
        b.column(mx(5), z, 1, 8, B.RoofRidge);
        b.set(mx(5), 5, z, B.Vermilion);
      }
      b.fill(mx(3), 1, 2, mx(3), 3, 3, B.WoodDark);
      b.set(mx(3), 2, 3, B.Vermilion);
      b.fill(mx(3), 1, 6, mx(3), 1, 7, B.CaveStone);
      b.set(mx(3), 2, 6, B.Lantern);
      b.set(mx(3), 2, 7, B.Plaster);
    });
    // ---- iron ring of candles over the circle
    b.fill(6, 12, 6, 12, 12, 6, B.RoofRidge);
    b.column(9, 6, 9, 11, B.IronBlock);
    b.ring(rect(8, 5, 10, 7), 8, B.IronBlock);
    b.fill(8, 8, 6, 10, 8, 6, B.IronBlock);
    for (const [x, z] of [[8, 5], [10, 5], [8, 7], [10, 7]]) b.set(x, 7, z, B.Lantern);

    b.spot('ritual circle', 9, 1, 6);
    b.spot('altar', 9, 1, 4);
    b.spot('west aisle', 4, 1, 5);
    b.spot('east aisle', 14, 1, 5);
  },
});
