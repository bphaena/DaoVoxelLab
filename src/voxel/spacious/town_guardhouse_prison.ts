import { BlockId as B } from '../blocks';
import { DRESSED, RUBBLE, rect } from '../prefabs/builder';
import { CarveAir, socket } from '../prefabs/schema';
import { banner } from '../prefabs/catalog/town/kit';
import { defineSpacious, portal, posts, stairs, type RoomKit } from './kit';

const UP = 7, U = UP + 1;
/** Middle of each cell, west to east. */
const CELLS = [4, 10, 16, 22] as const;

/** Barred front of one cell: three panels in the 3 x 4 doorway, the padlocked one in the middle. */
function bars(k: RoomKit, cx: number): void {
  for (const dx of [-1, 0, 1]) k.centre('iron_jail_bars_panel', cx + dx + 0.5, 7.5, dx === 0 ? { tag: 'jail_door' } : { variant: 'plain', tag: 'jail_bars' });
}

/**
 * Watch house and town jail: four cells of five by five behind iron, all looking onto one corridor
 * so a single guard sees every prisoner. The watch desk faces the street door, the armoury is
 * behind it, and a wide stair leads up to the parapet walk.
 */
export const townGuardhousePrison = defineSpacious({
  id: 'town_guardhouse_prison',
  name: 'Town Guardhouse & Prison',
  footprint: 'L_RECT',
  placement: 'surface',
  category: 'defense',
  sockets: [socket('S', 13)],
  build(b, k) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.fill(11, 0, 16, 15, 0, 16, B.PlazaTile);
    b.carve(rect(0, 16, 26, 16), 1, 6);
    b.walls(rect(1, 1, 25, 15), 1, 6, {
      corner: B.Stone, post: B.WoodDark, bay: 6, fill: RUBBLE, base: B.Stone, baseRows: 2, beam: B.WoodDark, windowRows: [4, 5], windowHalf: 0, window: B.IronBlock,
    });
    b.slab(rect(2, 8, 24, 14), 0, DRESSED);
    b.slab(rect(2, 2, 24, 6), 0, B.Cobble);
    b.slab(rect(2, 8, 24, 10), 0, B.PlazaTile);

    // ---- roof deck and parapet walk
    b.slab(rect(0, 0, 26, 16), UP, B.Stone);
    b.ring(rect(0, 0, 26, 16), UP, B.WoodDark);
    b.slab(rect(1, 1, 25, 15), UP, DRESSED);
    b.ring(rect(0, 0, 26, 16), U, B.Stone);
    b.ring(rect(0, 0, 26, 16), U + 1, (x, _y, z) => ((x + z) % 4 < 2 ? B.Cobble : CarveAir));
    b.carve(rect(1, 1, 25, 15), U, U + 5);

    // ---- cells: stone partitions, a standard 3 x 4 doorway in each front for the bars
    b.fill(2, 1, 7, 24, 6, 7, DRESSED);
    for (const x of [7, 13, 19]) b.fill(x, 1, 2, x, 6, 7, DRESSED);
    CELLS.forEach((cx, i) => {
      portal(b, { x: cx, z: 7, out: 'S', jamb: B.IronBlock });
      b.set(cx, 6, 1, B.WoodDark);
      b.fill(cx - 1, 4, 1, cx + 1, 5, 1, B.IronBlock);
      b.set(cx, 5, 1, B.PaperScreen);
      // Straw pallet and a slop bucket, in opposite corners.
      b.fill(cx - 2, 1, 2, cx - 2, 1, 3, B.Thatch);
      b.set(cx + 2, 1, 2, B.WoodDark);
      b.fixture(`cell ${i + 1} bars`, { x: cx - 1, y: 1, z: 7 }, { x: cx + 1, y: 4, z: 7 });
      bars(k, cx);
      k.room(`cell ${i + 1}`, 'room', rect(cx - 2, 2, cx + 2, 6));
      b.spot(`cell ${i + 1}`, cx, 1, 4, 'locked');
    });
    for (const x of [7, 13, 19]) b.set(x, 6, 8, B.Lantern);

    // ---- stair to the roof, along the front wall
    stairs(b, 17, 13, 'E', 7, 1, B.Stone);
    b.fill(24, 1, 12, 24, 6, 14, B.Stone);
    b.fill(16, U, 11, 22, U, 11, B.WoodDark);
    b.fill(16, U, 12, 16, U, 14, B.WoodDark);
    for (const [x, z] of [[16, 11], [22, 11]]) b.set(x, U + 1, z, B.Lantern);

    // ---- watch canopy at the west end of the deck, alarm drum under it
    posts(b, [[2, 4], [2, 12], [10, 4], [10, 12]], U + 5, B.Vermilion, U);
    b.ring(rect(2, 4, 10, 12), U + 6, B.WoodDark);
    b.roof(rect(1, 3, 11, 13), U + 7, { rise: [0, 1, 1, 1], horn: 2, lantern: null });
    b.hang(6, U + 9, U + 5, 8);
    b.fill(3, U + 6, 8, 9, U + 6, 8, B.WoodDark);
    b.fill(3, U, 7, 3, U + 2, 9, (_x, y, z) => (z === 8 ? B.Vermilion : y === U + 1 ? B.Vermilion : B.WoodDark));
    b.set(3, U + 1, 8, B.PlasterWarm);

    // Watch fires on the two street corners of the parapet.
    for (const x of [1, 25]) {
      b.set(x, U, 15, B.IronBlock);
      b.set(x, U + 1, 15, B.OvenGlow);
    }

    // ---- front: arch, banners, name board
    portal(b, { x: 13, z: 15, out: 'S', tall: 5, plaque: true, jamb: B.Stone, lantern: B.Lantern });
    banner(b, 3, 16, -1, 6, B.Vermilion, B.GoldTrim, 4);
    banner(b, 23, 16, 1, 6, B.Vermilion, B.GoldTrim, 4);
    b.fill(10, U, 16, 16, U + 1, 16, B.WoodDark);
    b.fill(11, U, 16, 15, U, 16, B.GoldTrim);
    // Clan cloth on the wall behind the armoury.
    b.fill(3, 3, 15, 5, 5, 15, B.Vermilion);
    b.set(4, 4, 15, B.GoldTrim);
    b.set(9, 6, 12, B.Lantern);
    b.set(4, 6, 12, B.Lantern);

    k.flush('magistrate_desk', 'W', 9, 13.125, { tag: 'watch_desk' });
    k.flush('weapon_rack', 'W', 2, 13.25);
    k.flush('weapon_rack', 'W', 2, 9.75);
    k.flush('crate_and_barrel_stack', 'N', 1, 24.625, { y: U });

    k.room('watch hall', 'hall', rect(2, 8, 24, 14));
    k.room('watch canopy', 'room', rect(3, 5, 9, 11), U);
    b.spot('watch desk', 8, 1, 13);
    b.spot('armoury', 4, 1, 11);
    b.spot('corridor west', 4, 1, 9);
    b.spot('corridor east', 22, 1, 9);
    b.spot('roof watch', 13, U, 8);
  },
});
