import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { LACQUER, TIMBER, carpet, defineSpacious, portal, posts, rail, stairs, truss } from './kit';

/** Floor layer of the upper storey; feet up there are at U. */
const UP = 7, U = UP + 1;

/**
 * Coaching inn round a two-storey drinking hall. The stair climbs the back wall to a gallery that
 * looks down on the tables; a guest room and two suites open off it, and a balcony runs the whole
 * front. The south-east of the hall is kept clear for a Mahjong table and its onlookers.
 */
export const spaciousCourtyardInn = defineSpacious({
  id: 'spacious_courtyard_inn',
  name: 'Spacious Courtyard Inn',
  footprint: 'L_RECT',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 13, 'arch'), socket('N', 22)],
  build(b, k) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.fill(11, 0, 14, 15, 0, 16, B.PlazaTile);
    b.carve(rect(0, 14, 26, 16), 1, UP - 1);
    b.carve(rect(20, 0, 24, 0), 1, 5);

    // ---- ground floor, six clear
    b.walls(rect(1, 1, 25, 13), 1, 6, { ...TIMBER, fill: B.PlasterWarm });
    b.slab(rect(2, 2, 24, 12), 0, mix(B.WoodPlank, B.TrainingPost, 0.12, 4));
    // ---- upper floor, balcony, one great roof
    b.slab(rect(1, 1, 25, 16), UP, B.WoodPlank);
    b.ring(rect(1, 1, 25, 16), UP, B.WoodDark);
    b.walls(rect(1, 1, 25, 13), U, U + 5, { ...LACQUER, base: B.WoodDark });
    b.carve(rect(1, 14, 25, 16), U, U + 5);
    b.carve(rect(12, 2, 18, 8), UP, UP); // the hall is open to the rafters
    b.roof(rect(0, 0, 26, 16), U + 6, { rise: [0, 1, 1, 0, 1, 1, 1], horn: 3, lantern: null });
    b.meetRoof(rect(1, 1, 25, 13), U + 5);
    posts(b, [1, 5, 9, 17, 21, 25].map((x) => [x, 16] as const), U + 5);
    rail(b, 1, 16, 25, 16, U);
    rail(b, 1, 14, 1, 15, U);
    rail(b, 25, 14, 25, 15, U);
    for (const x of [1, 5, 9, 17, 21, 25]) b.column(x, 16, U, U + 5, B.Vermilion);
    b.fill(1, U + 5, 16, 25, U + 5, 16, B.WoodDark);
    for (const x of [7, 19]) b.set(x, U + 5, 16, B.Lantern);
    // Name board on the balcony rail.
    b.fill(10, UP, 16, 16, U + 1, 16, B.WoodDark);
    b.fill(11, U, 16, 15, U, 16, B.GoldTrim);

    portal(b, { x: 13, z: 13, out: 'S', half: 2, tall: 5, jamb: B.Vermilion, plaque: true, lantern: B.Lantern });
    portal(b, { x: 22, z: 1, out: 'N' });
    portal(b, { x: 13, z: 13, y: U, out: 'S', jamb: B.Vermilion });
    portal(b, { x: 4, z: 13, y: U, out: 'S', jamb: B.Vermilion });
    portal(b, { x: 22, z: 13, y: U, out: 'S', jamb: B.Vermilion });

    // ---- stair along the back wall, up to the west gallery
    stairs(b, 17, 3, 'W', 7);
    rail(b, 11, 5, 11, 9, U);
    rail(b, 11, 9, 18, 9, U);

    // ---- bar: counter with the barkeep behind it, wine along the wall
    b.fill(6, 1, 3, 6, 1, 8, (_x, _y, z) => (z % 2 ? B.WoodDark : B.Vermilion));
    b.set(6, 2, 4, B.PlasterWarm);
    b.set(6, 2, 7, B.IronOre);
    for (const z of [3, 8]) b.set(7, 6, z, B.Lantern);
    b.fill(4, 0, 2, 4, 0, 8, B.WoodDark);

    // ---- dining hall floor: long carpet up to the tables; marked-out Mahjong corner
    carpet(b, rect(8, 6, 16, 10), 0, B.Vermilion);
    carpet(b, rect(18, 6, 23, 11), 0, B.PineLeaves);
    b.fixture('mahjong corner', { x: 19, y: 1, z: 7 }, { x: 22, y: 3, z: 10 });
    for (const [x, z] of [[20, 5], [22, 12], [9, 12], [17, 12]]) b.set(x, 6, z, B.Lantern);

    // ---- upstairs: party walls, open above head height so every room shares the rafters
    const panel = (x: number, y: number, z: number): number => (y === U || y === U + 5 || (x + z) % 4 === 3 ? B.WoodDark : y === U + 4 ? B.PaperScreen : B.Plaster);
    b.fill(7, U, 2, 7, U + 5, 12, panel);
    b.fill(2, U, 7, 6, U + 5, 7, panel);
    b.fill(19, U, 2, 19, U + 5, 12, panel);
    portal(b, { x: 7, z: 4, y: U, out: 'E', plaque: true });
    portal(b, { x: 7, z: 10, y: U, out: 'E', plaque: true });
    portal(b, { x: 19, z: 11, y: U, out: 'W', plaque: true });
    for (const z of [5, 9]) truss(b, 'x', z, 2, 24, U + 6);
    for (const [x, z] of [[4, 5], [4, 9], [22, 5], [22, 9]]) b.set(x, U + 5, z, B.Lantern);
    for (const x of [13, 17]) k.lamp(x, 5, U + 6);
    for (const r of [rect(3, 3, 6, 5), rect(3, 9, 6, 11), rect(20, 4, 22, 11)]) carpet(b, r, UP, r.x0 === 20 ? B.BlossomLeaves : B.PlasterWarm, B.Vermilion);

    // ---- furniture
    k.flush('steaming_hearth_pot', 'W', 2, 3.125);
    k.flush('wine_jar_rack', 'W', 2, 5.875);
    k.flush('tea_table_set', 'S', 12, 4);
    k.centre('tavern_banquet_table', 10.75, 8.25);
    k.centre('tavern_banquet_table', 14.25, 8.25);
    k.flush('wine_jar_rack', 'N', 2, 9.375);
    k.flush('carved_bed', 'W', 2, 3, { y: U });
    k.flush('wooden_wardrobe', 'S', 6, 3.125, { y: U });
    k.flush('carved_bed', 'W', 2, 9, { y: U });
    k.flush('wooden_wardrobe', 'N', 8, 5.875, { y: U });
    k.flush('carved_bed', 'W', 20, 3, { y: U });
    k.flush('wooden_wardrobe', 'E', 24, 3.125, { y: U });
    k.flush('tea_table_set', 'E', 24, 7.5, { y: U });

    k.room('great hall', 'hall', rect(2, 2, 24, 12));
    k.room('west guest room', 'room', rect(2, 2, 6, 6), U);
    k.room('west suite', 'room', rect(2, 8, 6, 12), U);
    k.room('east suite', 'room', rect(20, 2, 24, 12), U);
    k.room('gallery', 'room', rect(8, 2, 18, 12), U);
    b.spot('hall', 13, 1, 11);
    b.spot('bar', 4, 1, 6);
    b.spot('mahjong table', 17, 1, 8);
    b.spot('landing', 9, U, 3);
    b.spot('west guest room', 5, U, 4);
    b.spot('west suite', 4, U, 11);
    b.spot('east suite', 21, U, 8);
    b.spot('balcony', 13, U, 15);
  },
});
