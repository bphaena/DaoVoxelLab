/** The South War-Gate: two stone towers, a passage seven wide with its iron raised, and a roofed fighting deck over it. */
import { BlockId as B } from '../blocks';
import { rect } from '../prefabs/builder';
import { ASHLAR, FOOTING, banner, type Centred } from './kit';
import { GATE_CLEAR, GATE_HALF, MID } from './schema';

/** Towers: from the passage wall to TOWER, and from row BACK (inside) to row FACE (outside). */
export const TOWER = 12;
const BACK = 20, FACE = 26, TOP = 12;

export function warGate(c: Centred): void {
  const wall = GATE_HALF + 1, arch = GATE_CLEAR + 1;
  c.pair(wall, 1, BACK, TOWER, TOP, FACE, (x, y, z) => (y <= 2 ? FOOTING(x, y, z) : y === TOP - 3 ? B.PlazaTile : ASHLAR(x, y, z)));
  // The deck that joins them.
  c.box(-GATE_HALF, arch, BACK, GATE_HALF, TOP, FACE, (x, y, z) => (y === TOP - 3 ? B.PlazaTile : ASHLAR(x, y, z)));
  // Arch ring in pale stone on both faces, a jade keystone.
  for (const dz of [BACK, FACE]) {
    c.pair(wall, 1, dz, wall, arch, dz, (_x, y) => (y % 3 === 0 ? B.Stone : B.PlazaTile));
    c.box(-wall, arch, dz, wall, arch, dz, (x) => (Math.abs(x - MID) % 3 === 0 ? B.Stone : B.PlazaTile));
    c.box(-1, arch, dz, 1, arch + 1, dz, B.WardedWall);
    c.set(0, arch + 1, dz, B.GoldTrim);
  }
  // Iron teeth drawn up into the arch. They stay above the clear height.
  for (let dx = -GATE_HALF; dx <= GATE_HALF; dx++) c.set(dx, arch, FACE - 2, B.IronBlock);
  // War doors folded back flush into the passage walls: dark timber, iron bands, bronze studs.
  c.pair(wall, 1, BACK + 1, wall, GATE_CLEAR, FACE - 3, (_x, y, z) => (y === 2 || y === 6 ? B.IronBlock : y === 4 && (z - MID) % 2 === 0 ? B.GoldTrim : B.WoodDark));

  // ---- battlements
  for (let dx = wall + 5; dx <= TOWER; dx++) for (const dz of [BACK, FACE]) c.pair(dx, TOP + 1, dz, dx, TOP + ((dx - wall) % 2 ? 2 : 1), dz, ASHLAR);
  c.pair(TOWER, TOP + 1, BACK, TOWER, TOP + 1, FACE, ASHLAR);
  for (const dz of [BACK, BACK + 2, BACK + 4, FACE]) c.pair(TOWER, TOP + 2, dz, TOWER, TOP + 2, dz, B.FortressStone);

  // ---- the roofed deck: lacquer posts, paper screens, a curved slate roof
  const room = rect(MID - 7, MID + BACK + 1, MID + 7, MID + FACE - 1);
  c.b.walls(room, TOP + 1, TOP + 4, { corner: B.Vermilion, post: B.Vermilion, bay: 3, fill: B.WoodDark, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3], window: B.PaperScreen });
  c.b.roof(rect(MID - 9, MID + BACK - 1, MID + 9, MID + FACE + 1), TOP + 5, { rise: [0, 1, 1, 1], horn: 2 });
  // Name board over the arch, outside and in.
  for (const dz of [BACK - 1, FACE + 1]) {
    c.box(-3, TOP - 2, dz, 3, TOP, dz, (x, y) => (Math.abs(x - MID) === 3 || y !== TOP - 1 ? B.GoldTrim : Math.abs(x - MID) % 2 ? B.Vermilion : B.RoofRidge));
  }

  // ---- lanterns on iron brackets, outside and in, over head height and clear of the way
  for (const dz of [BACK - 1, FACE + 1]) {
    c.pair(wall, 6, dz, wall, 6, dz, B.Lantern);
    c.pair(wall, 7, dz, wall, 7, dz, B.IronBlock);
  }
  // ---- crimson on the towers, both faces
  for (const s of [-1, 1]) {
    banner(c, s * 9, BACK - 1, TOP + 1, { x: 0, z: 1 });
    banner(c, s * 9, FACE + 1, TOP + 1, { x: 0, z: -1 });
  }
}
