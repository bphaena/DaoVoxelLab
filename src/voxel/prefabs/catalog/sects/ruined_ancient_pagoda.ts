import { BlockId as B } from '../../../blocks';
import { CarveAir, Unchanged, socket } from '../../schema';
import { RUBBLE, defineBlueprint, hash, mix, rect } from '../../builder';

const OLD: (x: number, y: number, z: number) => number = (x, y, z) => {
  // Moss grows in patches, thickest near the ground.
  if (hash(x >> 1, y >> 1, z >> 1, 51) + (y < 4 ? 0.15 : 0) > 0.75) return B.CobbleMossy;
  return hash(x, y, z, 52) < 0.25 ? B.Cobble : B.Stone;
};
const MOSS = mix(B.CobbleMossy, B.PineLeaves, 0.3, 53);

/** Three stone storeys, the south-east corner long fallen in. Something still glows behind the rubble. */
export const ruinedAncientPagoda = defineBlueprint({
  id: 'ruined_ancient_pagoda',
  name: 'Ruined Ancient Pagoda',
  footprint: 'M_SQ',
  height: 26,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', 7)],
  build(b) {
    // ---- the pagoda as it once stood
    b.slab(rect(0, 0, 14, 14), 0, mix(B.CobbleMossy, B.Grass, 0.45, 55));
    b.slab(rect(2, 2, 12, 12), 0, RUBBLE);
    const storey = (r: number, y0: number, y1: number) =>
      b.walls(rect(7 - r, 7 - r, 7 + r, 7 + r), y0, y1, {
        corner: B.Stone, post: B.Cobble, bay: r === 5 ? 3 : 2, fill: OLD, base: MOSS, beam: B.Stone, windowRows: [3], window: B.Air, windowHalf: 0,
      });
    storey(5, 1, 6);
    b.roof(rect(0, 0, 14, 14), 7, { rise: [0, 1], hole: rect(3, 3, 11, 11), maxSteps: 2, horn: 2, tip: B.CobbleMossy });
    storey(4, 7, 11);
    b.roof(rect(1, 1, 13, 13), 12, { rise: [0, 1], hole: rect(4, 4, 10, 10), maxSteps: 2, horn: 2, tip: B.CobbleMossy });
    storey(3, 12, 16);
    b.roof(rect(2, 2, 12, 12), 17, { rise: [0, 1, 1, 1, 1], horn: 2, tip: B.GoldTrim });
    b.slab(rect(4, 4, 10, 10), 0, mix(B.PlazaTile, B.CobbleMossy, 0.35, 57));
    // The upper floors are gone; only their edges still cling to the walls.
    b.ring(rect(4, 4, 10, 10), 7, B.WoodDark);
    b.ring(rect(5, 5, 9, 9), 12, B.WoodDark);
    b.fill(4, 7, 5, 10, 7, 5, B.WoodDark);
    b.fill(5, 12, 7, 9, 12, 7, B.WoodDark);
    b.set(6, 6, 5, B.SpiritLantern);

    // ---- the collapse: a ragged bite out of the south-east, wider toward the top
    const g = b.grid;
    for (let y = 9; y < g.h; y++)
      for (let z = 0; z < 15; z++)
        for (let x = 0; x < 15; x++) {
          const reach = Math.min(8.8, 6.4 + (y - 7) * 0.32) + hash(x, y >> 1, z, 59) * 1.3;
          if (Math.hypot(x - 14.5, z - 14.5) < reach && y > 9 + hash(x, 0, z, 61) * 2) b.set(x, y, z, Unchanged);
        }
    b.set(7, 23, 7, B.CobbleMossy); // the spire's lamp died long ago
    // Moss and missing tiles on what is left of the roofs.
    g.forEach((x, y, z, c) => {
      if (c === B.RoofSlate || c === B.RoofRidge) {
        const h = hash(x, y, z, 63);
        if (h < 0.2) b.set(x, y, z, B.CobbleMossy);
        else if (h < 0.27) b.set(x, y, z, B.PineLeaves);
      }
    });
    // Rooms stay clear even when a hillside has slid over the ruin.
    b.carve(rect(6, 11, 8, 14), 1, 4);
    b.fill(5, 5, 11, 9, 5, 11, B.Stone);
    b.set(7, 5, 11, B.CobbleMossy);
    for (const x of [5, 9]) b.column(x, 11, 1, 4, B.Stone);

    // ---- fallen masonry: a spill outside the corner and a heap within
    const heap = (cx: number, cz: number, r: number, top: number) => {
      for (let z = 0; z < 15; z++)
        for (let x = 0; x < 15; x++) {
          const h = Math.round(top * (1 - Math.hypot(x - cx, z - cz) / r) + hash(x, 1, z, 65) * 0.9);
          for (let y = 1; y <= h; y++) {
            if (z >= 11 && x >= 5 && x <= 9) continue; // keep the doorway open
            const c = b.get(x, y, z);
            if (c === Unchanged || c === CarveAir) b.set(x, y, z, hash(x, y, z, 67) < 0.16 ? B.RoofSlate : RUBBLE);
          }
        }
    };
    heap(13, 12.6, 3.4, 3.4);
    heap(10.4, 9.6, 2.4, 2.6);
    b.fill(11, 1, 13, 11, 1, 14, B.RoofRidge); // a horn of the roof, upside down in the grass
    b.set(11, 2, 14, B.GoldTrim);

    // ---- the hidden niche: behind a broken screen wall in the north-west corner
    b.fill(6, 1, 4, 6, 3, 5, OLD);
    b.set(6, 3, 5, CarveAir);
    b.carve(rect(4, 3, 5, 3), 1, 3);
    b.fill(4, 1, 2, 5, 3, 2, OLD);
    b.fill(4, 1, 3, 5, 1, 3, B.Stone);
    b.set(4, 2, 3, B.GoldTrim);
    b.set(5, 2, 3, B.SpiritCrystal);
    b.set(4, 3, 3, B.SpiritCrystal);
    b.set(5, 3, 3, B.SpiritLantern);
    b.fixture('treasure', { x: 4, y: 2, z: 3 }, { x: 5, y: 3, z: 3 });
    b.set(4, 0, 4, B.SpiritCrystal);
    // Toppled guardian and a cold altar.
    b.fill(8, 1, 4, 9, 1, 4, B.Stone);
    b.set(8, 2, 4, B.CobbleMossy);

    // ---- stone lanterns along the path, still lit by something
    for (const [x, light] of [[4, B.SpiritLantern], [10, B.SpiritLantern]] as const) {
      b.set(x, 1, 13, B.Stone);
      b.set(x, 2, 13, B.CobbleMossy);
      b.set(x, 3, 13, light);
      b.set(x, 4, 13, B.RoofRidge);
    }

    // ---- vines trailing from every surviving eave and sill
    const vine = (x: number, z: number, y0: number, len: number) => {
      for (let y = y0; y > y0 - len && y >= 1; y--) {
        const c = b.get(x, y, z);
        if (c !== Unchanged && c !== CarveAir) break;
        b.set(x, y, z, hash(x, y, z, 69) < 0.7 ? B.PineLeaves : B.BambooLeaves);
      }
    };
    for (let t = 1; t <= 13; t++) {
      for (const [x, z] of [[t, 0], [0, t], [t, 14], [14, t]]) {
        const open = z === 14 && t >= 5 && t <= 9;
        if (!open && b.grid.isBlock(x, 7, z) && hash(x, 7, z, 71) < 0.26) vine(x, z, 6, 1 + Math.floor(hash(x, 8, z, 73) * 4));
      }
      if (t < 2 || t > 12) continue;
      for (const [x, z] of [[t, 1], [1, t], [t, 13], [13, t]]) {
        if (b.grid.isBlock(x, 12, z) && hash(x, 12, z, 75) < 0.3) vine(x, z, 11, 1 + Math.floor(hash(x, 13, z, 77) * 3));
      }
    }
    // ---- a young pine rooted among the tiles of the lowest eave
    b.column(12, 9, 9, 11, B.PineTrunk);
    for (let y = 11; y <= 13; y++)
      for (let z = 7; z <= 11; z++)
        for (let x = 12; x <= 14; x++)
          if (b.get(x, y, z) === Unchanged && Math.abs(x - 12) + Math.abs(z - 9) <= 13 - y) b.set(x, y, z, B.PineLeaves);
    // Spirit lights that settled in the broken storeys.
    b.set(10, 6, 8, B.SpiritLantern);
    b.set(8, 11, 7, B.SpiritLantern);

    // ---- nothing hangs in the air: drop whatever the collapse cut loose
    const held = new Set<number>();
    const stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number) => {
      if (!g.isBlock(x, y, z) || held.has(g.index(x, y, z))) return;
      held.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < 15; z++) for (let x = 0; x < 15; x++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
    }
    g.forEach((x, y, z) => {
      if (g.isBlock(x, y, z) && !held.has(g.index(x, y, z))) b.set(x, y, z, Unchanged);
    });

    b.spot('fallen hall', 7, 1, 8);
    b.spot('altar', 8, 1, 6);
    b.spot('hidden niche', 4, 1, 5);
  },
});
