/**
 * The Jade-Armoured Warlord's proving ground. Fortress walls round a square plot; inside them a
 * dead-flat octagon 31 across with a jade dragon in its floor, stone steps for a watching army on
 * three sides, the command dais on the north and the War-Gate on the south. Nothing stands on the
 * floor or on the margin round it, and the sky over it is open.
 */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, measureCost } from '../prefabs/builder';
import { socket, type LocalCell } from '../prefabs/schema';
import { DAIS_HALF, dais } from './dais';
import { floorBlock } from './floor';
import { TOWER, warGate } from './gate';
import { ASHLAR, Centred, FOOTING, banner, pruneFloating } from './kit';
import { DAIS, FLOOR_EDGE, GATE_HALF, MARGIN_EDGE, MID, PLOT, WARLORD_FOOTPRINT, octagon, type WarlordArenaBlueprint } from './schema';
import { BASTION, statues } from './statues';

const HEIGHT = 28;
/** Tiers are two deep and one high; the wall-walk behind the top one runs out to WALK. */
const TREAD = 2, WALK = 25.5;
/** The parapet stands on this ring, the buttresses one further out. */
const RING = 26;
/** Banners along the east and west walls. */
const WALL_BANNERS = [-8, 0, 8];
const BUTTRESSES = [0, 8, 14, 20, 26];

/** Layer a visitor walks on, by distance from the middle. */
function deckAt(dx: number, dz: number): number {
  const o = octagon(dx, dz);
  if (o <= MARGIN_EDGE) return 0;
  return o > WALK && Math.abs(dx) < RING && Math.abs(dz) < RING ? BASTION : Math.min(DAIS, 1 + Math.floor((o - MARGIN_EDGE) / TREAD));
}

function ground(c: Centred): void {
  for (let dz = -MID; dz <= MID; dz++) for (let dx = -MID; dx <= MID; dx++) {
    const ax = Math.abs(dx), az = Math.abs(dz), edge = Math.max(ax, az);
    const way = dz > 0 && ax <= GATE_HALF && octagon(dx, dz) > FLOOR_EDGE;
    const y = way || edge > RING ? 0 : deckAt(dx, dz);
    if (way) c.set(dx, 0, dz, ax <= 1 ? (dz % 3 === 0 ? B.GoldTrim : B.Vermilion) : ax === 2 ? B.CaveStone : B.PlazaTile);
    else if (edge > RING) c.set(dx, 0, dz, FOOTING);
    else if (y === 0) c.set(dx, 0, dz, floorBlock(dx, dz));
    else {
      c.box(dx, 0, dz, dx, y - 1, dz, B.FortressStone);
      // Pale nosing at the front of every step, darker stone behind it; a pale aisle up each side.
      const nose = deckAt(dx - Math.sign(dx) * (ax >= az ? 1 : 0), dz - Math.sign(dz) * (az >= ax ? 1 : 0)) < y || octagon(dx, dz) - MARGIN_EDGE - (y - 1) * TREAD < 0.9;
      const aisle = az <= 1 || Math.abs(ax - az) <= 1;
      c.set(dx, y, dz, y === BASTION ? (((dx + 60) % 3) && ((dz + 60) % 3) ? B.Stone : B.CaveStone) : aisle || nose ? B.PlazaTile : y === DAIS ? B.CaveStone : B.Stone);
    }
    // Keep the whole court open to the sky, and the walls free of whatever grew there.
    c.box(dx, y + 1, dz, dx, octagon(dx, dz) <= WALK ? HEIGHT - 1 : 12, dz, B.Air);
  }
}

/** Parapet, merlons and buttresses on all four sides; the gate and the dais are drawn over them. */
function walls(c: Centred): void {
  for (let t = -RING; t <= RING; t++) for (const side of [-1, 1]) for (const alongX of [true, false]) {
    const at = (y0: number, y1: number, paint: Parameters<Centred['set']>[3], out = 0): void => {
      const e = side * (RING + out);
      if (alongX) c.box(t, y0, e, t, y1, e, paint);
      else c.box(e, y0, t, e, y1, t, paint);
    };
    if (alongX && Math.abs(t) <= (side > 0 ? TOWER : DAIS_HALF)) continue;
    const corner = Math.abs(t) > 10, top = corner ? BASTION + 1 : DAIS + 1;
    at(1, top, (x, y, z) => (y <= 1 ? FOOTING(x, y, z) : ASHLAR(x, y, z)));
    if ((Math.abs(t) + 1) % 4 < 2) at(top + 1, top + 1, B.PlazaTile);
    at(1, 1, B.CaveStone, 1);
    if (BUTTRESSES.includes(Math.abs(t))) at(1, top - 1, ASHLAR, 1);
  }
}

/** Lamps set flush into the face of the lowest step: light for the floor, nothing to trip on. */
const STEP_LAMPS: readonly (readonly [number, number])[] = [
  [18, 0], [-18, 0], [18, 7], [-18, 7], [18, -7], [-18, -7],
  [13, 12], [-13, 12], [13, -12], [-13, -12],
];

const at = (dx: number, y: number, dz: number): LocalCell => ({ x: MID + dx, y, z: MID + dz });

function build(): WarlordArenaBlueprint {
  const b = new BlueprintBuilder(PLOT, HEIGHT, PLOT), c = new Centred(b);
  ground(c);
  walls(c);
  for (const [dx, dz] of STEP_LAMPS) c.set(dx, 1, dz, B.Lantern);
  for (const dz of WALL_BANNERS) for (const s of [-1, 1]) banner(c, s * RING, dz, 18, { x: s, z: 0 }, 1);
  for (const s of [-1, 1]) banner(c, s * 14, -RING, 18, { x: 0, z: -1 }, 1);
  dais(c);
  warGate(c);
  statues(c);
  pruneFloating(b);

  const anchors = {
    entrance: at(0, 1, MID),
    playerStart: at(0, 1, 13),
    bossSpot: at(0, 1, 0),
    commandSpot: at(0, DAIS + 1, -23),
    lootSpot: at(0, DAIS + 1, -21),
    bannerSpots: [
      ...WALL_BANNERS.flatMap((dz) => [at(-25, DAIS + 1, dz), at(25, DAIS + 1, dz)]),
      at(-14, BASTION + 1, -25), at(14, BASTION + 1, -25),
      at(-9, 2, 18), at(9, 2, 18),
      at(-9, 1, MID), at(9, 1, MID),
    ],
  };
  b.spot('boss', anchors.bossSpot.x, anchors.bossSpot.y, anchors.bossSpot.z);
  b.spot('challenger', anchors.playerStart.x, anchors.playerStart.y, anchors.playerStart.z);
  b.spot('command', anchors.commandSpot.x, anchors.commandSpot.y, anchors.commandSpot.z);
  b.spot('loot', anchors.lootSpot.x, anchors.lootSpot.y, anchors.lootSpot.z);
  return {
    id: 'warlord_proving_ground',
    name: "Jade Warlord's Proving Ground",
    footprint: WARLORD_FOOTPRINT,
    dims: { x: PLOT, y: HEIGHT, z: PLOT },
    placement: 'surface',
    category: 'defense',
    sockets: [socket('S', MID, 'arch')],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
    groundY: 0,
    anchors,
  };
}

export const WARLORD_ARENA: WarlordArenaBlueprint = build();
