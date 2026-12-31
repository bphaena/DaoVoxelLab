import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { CarveAir, socket } from '../prefabs/schema';
import { LACQUER, carpet, defineSpacious, pendant, portal, posts, truss } from './kit';

/**
 * Hall of the ancestors: a forecourt with fire bowls, then a single high room. Spirit tablets rise
 * in tiers behind the incense altar, mats lie in rows before it, and a door in each flank lets the
 * branches of the clan file in from either side.
 */
export const clanAncestralHall = defineSpacious({
  id: 'clan_ancestral_hall',
  name: 'Clan Ancestral Hall',
  footprint: 'L_SQ',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 11, 'arch'), socket('E', 9), socket('W', 9)],
  build(b, k) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.slab(rect(2, 17, 20, 22), 0, mix(B.PlazaTile, B.Cobble, 0.12, 6));
    b.carve(rect(0, 16, 22, 22), 1, 8);
    b.carve(rect(0, 0, 1, 15), 1, 8);
    b.carve(rect(21, 0, 22, 15), 1, 8);
    const shell = rect(2, 1, 20, 15), crown = rect(6, 5, 16, 11);
    b.walls(shell, 1, 8, { ...LACQUER, baseRows: 1, windowRows: [3, 4, 5, 6], windowHalf: 1 });
    b.roof(rect(0, 0, 22, 17), 9, { rise: [0, 1, 1, 1], hole: crown, maxSteps: 4, horn: 3, lantern: B.Lantern });
    b.walls(crown, 9, 15, { ...LACQUER, bay: 5, fill: B.PaperScreen, base: B.WoodDark, baseRows: 3, beam: B.GoldTrim });
    b.roof(rect(4, 3, 18, 13), 16, { rise: [0, 1, 1, 1, 1], horn: 2, lantern: null });
    b.slab(rect(3, 2, 19, 14), 0, mix(B.CaveStone, B.Stone, 0.2, 3));

    portal(b, { x: 11, z: 15, out: 'S', half: 2, tall: 6, jamb: B.Vermilion, plaque: true, lantern: B.Lantern });
    portal(b, { x: 20, z: 9, out: 'E', jamb: B.Vermilion, plaque: true });
    portal(b, { x: 2, z: 9, out: 'W', jamb: B.Vermilion, plaque: true });
    posts(b, [[2, 17], [7, 17], [15, 17], [20, 17]], 8);

    // ---- dais with three tiers of spirit tablets
    b.slab(rect(4, 2, 18, 6), 1, B.Stone);
    b.fill(4, 1, 6, 18, 1, 6, B.PlazaTile);
    const tablet = (x: number, y: number, top: number): number => (y === top ? B.GoldTrim : x % 2 ? B.Vermilion : B.WoodDark);
    b.fill(6, 2, 3, 16, 2, 3, B.WoodDark);
    b.fill(6, 2, 2, 16, 4, 2, B.WoodDark);
    for (let x = 6; x <= 16; x += 2) b.fill(x, 5, 2, x, 6, 2, (px, y) => tablet(px + 1, y, 6));
    for (let x = 7; x <= 15; x += 2) b.fill(x, 3, 3, x, 4, 3, (px, y) => tablet(px, y, 4));
    b.fill(11, 5, 2, 11, 7, 2, (_x, y) => (y === 7 ? B.GoldTrim : B.Vermilion)); // the founder
    for (const x of [5, 17]) {
      b.column(x, 2, 2, 4, B.WoodDark);
      b.set(x, 5, 2, B.Lantern);
    }

    // ---- incense altar at the lip of the dais
    b.fill(9, 2, 5, 13, 2, 5, B.WoodDark);
    b.set(11, 3, 5, B.OvenGlow);
    b.set(10, 3, 5, B.GoldTrim);
    b.set(12, 3, 5, B.GoldTrim);
    b.set(9, 3, 5, B.BlossomLeaves);
    b.set(13, 3, 5, B.BlossomLeaves);
    carpet(b, rect(9, 7, 13, 14), 0, B.Vermilion);

    // ---- pillars carrying the crown, clan banners between them
    for (const x of [6, 16]) for (const z of [7, 11]) {
      b.set(x, 1, z, B.Stone);
      b.column(x, z, 2, 8, B.Vermilion);
    }
    for (const x of [6, 16]) b.fill(x, 8, 5, x, 8, 11, B.WoodDark);
    for (const z of [7, 9]) truss(b, 'x', z, 7, 15, 13);
    k.lamp(9, 7, 13);
    k.lamp(13, 7, 13);
    k.lamp(11, 9, 13);
    for (const [x, z] of [[4, 13], [18, 13], [4, 7], [18, 7]]) pendant(b, x, z, 8);

    // ---- forecourt: bronze fire bowls either side of the way
    for (const x of [6, 16]) {
      b.set(x, 1, 20, B.Stone);
      b.set(x, 2, 20, B.IronBlock);
      b.set(x, 3, 20, B.OvenGlow);
    }
    b.fill(9, 0, 16, 13, 0, 22, B.PlazaTile);
    for (const [x0, x1] of [[0, 1], [21, 22]]) {
      b.fill(x0, 0, 18, x1, 0, 22, B.Grass);
      b.fill(x0, 1, 18, x1, 1, 22, B.PineLeaves);
    }
    b.fill(9, 1, 7, 13, 1, 7, CarveAir);

    for (const z of [9, 11.75]) for (const x of [9.625, 13.375]) k.centre('meditation_mat', x, z, { rot: 2 });
    k.flush('bonsai_stand', 'S', 14, 4);
    k.flush('bonsai_stand', 'S', 14, 19);
    for (const x of [3, 20]) k.centre('stone_garden_lantern', x, 20.5);

    k.room('ceremonial hall', 'vault', rect(3, 2, 19, 14));
    b.spot('altar', 11, 2, 6);
    b.spot('mourner', 11, 1, 10);
    b.spot('west door', 4, 1, 9);
    b.spot('east door', 18, 1, 9);
    b.spot('forecourt', 11, 1, 19);
  },
});
