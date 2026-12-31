import { BlockId as B } from '../blocks';
import { DRESSED, hash, mix, rect } from '../prefabs/builder';
import { banner } from '../prefabs/catalog/town/kit';
import { CarveAir, socket } from '../prefabs/schema';
import { LACQUER, TIMBER, carpet, defineSpacious, portal, posts, rail, stairs, truss } from './kit';

const UP = 7, U = UP + 1;

/**
 * Guild house: one hall two storeys high with a fire to lounge at. Under the back gallery stand
 * the reception desk and, in its own alcove, a wall of contracts; the guildmaster's study above
 * looks out over everybody.
 */
export const adventurersGuildHall = defineSpacious({
  id: 'adventurers_guild_hall',
  name: "Adventurers' Guild Hall",
  footprint: 'L_SQ',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 11, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.fill(8, 0, 20, 14, 0, 22, B.PlazaTile);
    b.carve(rect(0, 20, 22, 22), 1, UP - 1);

    // ---- one tall shell: stone-footed below, lacquered above a skirt of tiles
    const shell = rect(1, 1, 21, 19);
    b.walls(shell, 1, UP - 1, TIMBER);
    b.walls(shell, UP, U + 6, { ...LACQUER, fill: B.PlasterWarm, base: B.WoodDark, windowRows: [4, 5, 6] });
    b.roof(rect(0, 0, 22, 21), UP, { rise: [1], hole: shell, maxSteps: 1, horn: 2, lantern: B.Lantern });
    const top = b.roof(rect(0, 0, 22, 20), U + 7, { rise: [0, 1, 1, 0, 1, 1, 1], horn: 3, lantern: null, ridge: false });
    b.finial(11, top + 1, 10);
    b.meetRoof(shell, U + 6);
    b.slab(rect(2, 2, 20, 18), 0, mix(B.WoodPlank, B.TrainingPost, 0.1, 2));
    portal(b, { x: 11, z: 19, out: 'S', half: 2, tall: 5, jamb: B.Vermilion, plaque: true, lantern: B.Lantern });
    posts(b, [[2, 21], [6, 21], [16, 21], [20, 21]], UP - 1);

    // ---- guild crest over the door: crossed blades on a gilded board
    b.fill(7, U + 1, 20, 15, U + 5, 20, B.WoodDark);
    b.fill(8, U + 2, 20, 14, U + 4, 20, B.Vermilion);
    for (const [x, y] of [[9, 2], [10, 3], [11, 4], [13, 2], [12, 3]]) b.set(x, U + y, 20, B.GoldTrim);
    for (const [x, y] of [[9, 4], [13, 4]]) b.set(x, U + y, 20, B.GoldTrim);

    // ---- back gallery: the study, reached by the stair on the east wall
    b.slab(rect(2, 2, 20, 8), UP, B.WoodPlank);
    b.fill(2, UP, 8, 20, UP, 8, B.WoodDark);
    stairs(b, 19, 15, 'N', 7);
    rail(b, 2, 8, 17, 8, U);
    for (const x of [6, 11, 16]) b.column(x, 8, U, U + 5, B.Vermilion);
    b.fill(2, U + 5, 8, 20, U + 5, 8, B.WoodDark);
    for (const x of [4, 9, 13]) b.set(x, 6, 7, B.Lantern);
    b.set(16, 6, 6, B.Lantern);

    // ---- contract board: seven wide, papers pinned in rows, set in its own bay
    b.fill(2, 1, 2, 9, 6, 2, B.WoodDark);
    b.fill(3, 2, 2, 9, 5, 2, (x, y, z) => {
      const h = hash(x, y, z, 21);
      return h < 0.42 ? B.PaperScreen : h < 0.62 ? B.PlasterWarm : h < 0.72 ? B.Vermilion : B.WoodPlank;
    });
    b.fill(3, 6, 2, 9, 6, 2, B.GoldTrim);
    b.fill(10, 1, 2, 10, 6, 3, (_x, y, z) => (z === 3 ? B.Vermilion : y === 1 ? B.WoodDark : B.Plaster));
    carpet(b, rect(3, 3, 9, 6), 0, B.RoofSlate);

    // ---- reception desk, ledgers behind
    b.fill(12, 1, 5, 17, 1, 5, B.WoodDark);
    b.fill(13, 1, 5, 16, 1, 5, B.Vermilion);
    b.set(15, 2, 5, B.PaperScreen);

    // ---- hearth on the west wall, chimney up through the roof
    b.fill(2, 1, 10, 3, 5, 14, B.Brick);
    b.fill(2, 5, 10, 3, 5, 14, B.Stone);
    b.fill(2, 1, 11, 3, 2, 13, B.OvenGlow);
    b.set(2, 2, 11, B.PineTrunk); // logs stacked to either side of the flames
    b.set(2, 2, 13, B.PineTrunk);
    b.fill(3, 2, 11, 3, 3, 13, CarveAir);
    b.fill(2, 3, 11, 2, 3, 13, B.CaveStone);
    b.fill(3, 4, 10, 3, 4, 14, B.WoodDark); // mantel
    b.set(3, 5, 11, B.GoldTrim);
    b.set(3, 5, 13, B.BlossomLeaves);
    b.fill(2, 6, 11, 3, U + 13, 13, B.Brick);
    b.fill(2, U + 14, 11, 3, U + 14, 13, B.Stone);
    b.set(3, 6, 12, B.GoldTrim);
    carpet(b, rect(5, 9, 9, 15), 0, B.RedRockDark);
    carpet(b, rect(10, 9, 12, 18), 0, B.Vermilion);

    for (const z of [5, 11, 15]) truss(b, 'x', z, 2, 20, U + 7);
    for (const z of [11, 15]) for (const x of [6, 16]) k.lamp(x, z, U + 7);
    for (const [x, z] of [[4, 5], [18, 5]]) b.set(x, U + 6, z, B.Lantern);

    banner(b, 1, 22, -1, 10, B.Vermilion, B.GoldTrim, 5);
    banner(b, 21, 22, 1, 10, B.Vermilion, B.GoldTrim, 5);

    k.flush('scroll_bookshelf', 'N', 2, 12.375);
    k.flush('scroll_bookshelf', 'N', 2, 15.125);
    k.centre('tea_table_set', 7, 12.5, { rot: 1 });
    k.flush('tea_table_set', 'S', 18, 6);
    k.flush('weapon_rack', 'W', 2, 4.75);
    k.flush('weapon_rack', 'E', 20, 4);
    k.centre('magistrate_desk', 9.5, 4.875, { y: U, tag: 'guildmaster_desk' });
    k.flush('scroll_bookshelf', 'N', 2, 3.375, { y: U });
    k.flush('scroll_bookshelf', 'N', 2, 14.375, { y: U });
    k.flush('treasury_chest', 'E', 20, 2.875, { y: U });

    k.room('great hall', 'hall', rect(2, 9, 20, 18));
    k.room('contract alcove', 'room', rect(2, 2, 10, 8));
    k.room('reception', 'room', rect(11, 2, 20, 8));
    k.room("guildmaster's study", 'room', rect(2, 2, 20, 8), U);
    b.spot('reception', 14, 1, 3);
    b.spot('contract board', 6, 1, 4);
    b.spot('hearth', 5, 1, 12);
    b.spot('hall', 13, 1, 13);
    b.spot('guildmaster', 9, U, 3);
  },
});
