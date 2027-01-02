/**
 * Grand Imperial Archive & Royal Vault (XL_RECT, 35 x 23). Pure voxel data in local blueprint space.
 *
 *   ground (feet y = 1)   door S17 -> double-height foyer, its carpet running clear to the vault gate
 *                         between two counters; west wing: copying corner and two reading alcoves;
 *                         east wing: historian's desk and two alcoves; twin stairs, three wide,
 *                         climb outward along the south wall to a quarter landing, then north
 *   mezzanine (feet y = 9) west, north and east balconies round the hall; the armillary stands on
 *                         the loge that juts out over the vault gate
 *
 * The vault is a fortress-stone strongroom, 13 x 7 inside, that runs from under the north balcony out
 * beneath the rear eaves. A lattice of iron and warded jade closes it. Its gate is the fixture `royal-vault-door`: clear those voxels to unlock it.
 */
import { BlockId as B } from '../blocks';
import { DRESSED, defineBlueprint, hash, mix, rect, type BlueprintBuilder, type Paint, type Rect } from '../prefabs/builder';
import { socket, type PrefabBlueprint, type SocketSide } from '../prefabs/schema';

/** Floor layer of the mezzanine; feet up there are at MEZZ + 1. */
export const MEZZ = 8;
/** Coffered ceiling over the mezzanine. */
const CEILING = 16;
const MID = 17;

const BOOKS = [B.PlasterWarm, B.Plaster, B.Vermilion, B.TrainingPost, B.Bamboo, B.PlasterWarm, B.Brick];
/** Built-in stacks: dark uprights and boards, a case of books in every opening. */
const STACKS: Paint = (x, y, z) => (x % 3 === 1 || y % 2 === 0 ? B.WoodDark : BOOKS[Math.floor(hash(x, y, z, 71) * BOOKS.length)]);
/** Strongroom masonry, veined with warded jade. */
const STRONG: Paint = mix(B.FortressStone, B.WardedWall, 0.1, 19);

export const ROYAL_VAULT_DOOR = 'royal-vault-door';

/** A framed paper window in every bay of a wall ring: plank jambs, dark sill and head round rows y0..y1. */
function windows(b: BlueprintBuilder, r: Rect, y0: number, y1: number): void {
  const bay = (x: number, z: number, t: number, len: number): void => {
    const e = Math.min(t, len - 1 - t);
    if (e % 5 === 0) return;
    const jamb = e % 5 === 1 || e % 5 === 4;
    for (let y = y0 - 1; y <= y1 + 1; y++) if (b.get(x, y, z) !== B.GoldTrim) b.set(x, y, z, y < y0 || y > y1 ? B.WoodDark : jamb ? B.WoodPlank : B.PaperScreen);
  };
  for (let x = r.x0; x <= r.x1; x++) for (const z of [r.z0, r.z1]) bay(x, z, x - r.x0, r.x1 - r.x0 + 1);
  for (let z = r.z0; z <= r.z1; z++) for (const x of [r.x0, r.x1]) bay(x, z, z - r.z0, r.z1 - r.z0 + 1);
}

function shell(b: BlueprintBuilder): void {
  b.slab(rect(0, 0, 34, 22), 0, DRESSED);
  b.ring(rect(0, 0, 34, 22), 0, B.PlazaTile);

  // ---- ground storey, then the clerestory storey one voxel in
  b.walls(rect(2, 2, 32, 20), 1, MEZZ, {
    corner: B.Vermilion, post: B.Vermilion, bay: 5, fill: B.Plaster, base: B.Stone, beam: B.WoodDark,
  });
  b.walls(rect(3, 3, 31, 19), MEZZ + 1, CEILING, {
    corner: B.Vermilion, post: B.Vermilion, bay: 5, fill: B.PlasterWarm, base: B.WoodDark, baseRows: 2, beam: B.GoldTrim,
  });
  b.ring(rect(3, 3, 31, 19), MEZZ, B.WoodDark);
  windows(b, rect(2, 2, 32, 20), 3, 6);
  windows(b, rect(3, 3, 31, 19), 13, 15);

  // ---- skirt roof, crown roof, ridge
  b.roof(rect(0, 0, 34, 22), MEZZ + 1, { rise: [0, 1], hole: rect(3, 3, 31, 19), maxSteps: 2, horn: 3, lantern: B.Lantern });
  b.roof(rect(1, 1, 33, 21), CEILING + 1, { rise: [0, 1, 0, 1, 1, 1], horn: 3, lantern: B.Lantern });
  b.meetRoof(rect(3, 3, 31, 19), CEILING);
  b.mirrorX((mx) => {
    // Ridge dragons: tails curling inward over the beam.
    b.fill(mx(11), 26, 11, mx(11), 28, 11, B.RoofRidge);
    b.set(mx(12), 28, 11, B.RoofRidge);
    b.set(mx(12), 29, 11, B.GoldTrim);
    b.set(mx(11), 27, 11, B.GoldTrim);
  });
  b.fill(MID - 1, 27, 11, MID + 1, 27, 11, B.GoldTrim);
  b.finial(MID, 28, 11);

  // ---- colonnade round the veranda
  const post = (x: number, z: number): void => {
    b.set(x, 1, z, B.Stone);
    b.column(x, z, 2, MEZZ, B.Vermilion);
    b.set(x, 7, z, B.GoldTrim);
  };
  b.carve(rect(14, 21, 20, 22), 1, 6);
  for (const z of [0, 22]) for (const x of [1, 7, 27, 33]) post(x, z);
  for (const x of [14, 20]) post(x, 22);
  for (const x of [0, 34]) for (const z of [7, 15]) post(x, z);
  b.fill(1, MEZZ, 22, 33, MEZZ, 22, B.WoodDark);
  for (const x of [10, 24]) b.set(x, 7, 22, B.Lantern);

  // ---- great door: three wide, five tall, paper sidelights, an open-book sign over the skirt roof
  b.fill(MID - 1, 1, 20, MID + 1, 5, 20, B.Air);
  for (const x of [MID - 2, MID + 2]) b.column(x, 20, 1, 6, B.Vermilion);
  for (const x of [MID - 3, MID + 3]) {
    b.column(x, 20, 1, 2, B.WoodDark);
    b.column(x, 20, 3, 5, B.PaperScreen);
    b.set(x, 6, 20, B.WoodDark);
    b.set(x, 4, 21, B.Lantern);
    b.set(x, 5, 21, B.WoodDark);
  }
  b.fill(MID - 1, 6, 20, MID + 1, 6, 20, B.GoldTrim);
  b.fill(MID - 1, 0, 20, MID + 1, 0, 22, B.Vermilion);
  // The library's sign: an open book, pages falling away from a gilt spine.
  b.fill(13, 11, 20, 21, 15, 20, B.WoodDark);
  for (const x of [13, 21]) {
    b.column(x, 20, 11, 15, B.Vermilion);
    for (const y of [11, 15]) b.set(x, y, 20, B.GoldTrim);
  }
  b.column(MID, 20, 11, 13, B.GoldTrim);
  for (const s of [-1, 1]) {
    b.column(MID + s, 20, 11, 13, B.Plaster);
    b.column(MID + 2 * s, 20, 12, 14, B.Plaster);
    b.column(MID + 3 * s, 20, 12, 14, B.Plaster);
  }
}

function mezzanine(b: BlueprintBuilder): void {
  // ---- coffered underside, plank floor
  const deck = (x0: number, z0: number, x1: number, z1: number): void => {
    b.fill(x0, MEZZ, z0, x1, MEZZ, z1, B.WoodPlank);
    b.fill(x0, 7, z0, x1, 7, z1, (x, _y, z) => {
      const across = Math.min(x, 34 - x) % 3 === 0, along = z % 3 === 0;
      return across && along ? B.WoodDark : across || along ? B.WoodPlank : B.Air;
    });
  };
  deck(3, 3, 9, 15);
  deck(25, 3, 31, 15);
  deck(10, 3, 24, 8);
  deck(13, 9, 21, 10);
  b.ring(rect(3, 3, 31, 19), MEZZ, B.WoodDark);

  // ---- balustrade: lacquer rail, gold caps on its posts
  const rail = (x: number, z: number): void => {
    b.set(x, MEZZ, z, B.WoodDark);
    b.set(x, MEZZ + 1, z, B.Vermilion);
  };
  const cap = (x: number, z: number): void => {
    b.set(x, MEZZ + 1, z, B.WoodDark);
    b.set(x, MEZZ + 2, z, B.GoldTrim);
  };
  b.mirrorX((mx) => {
    for (let z = 8; z <= 15; z++) rail(mx(9), z);
    for (let x = 7; x <= 9; x++) rail(mx(x), 15);
    for (let x = 9; x <= 13; x++) rail(mx(x), 8);
    for (let z = 8; z <= 10; z++) rail(mx(13), z);
    for (let x = 13; x <= MID; x++) rail(mx(x), 10);
    for (const [x, z] of [[9, 15], [9, 8], [13, 8], [13, 10], [7, 15]]) cap(mx(x), z);

    // ---- stairs, three wide: five steps outward, a quarter landing, two steps north on to the
    //      mezzanine; bookstacks built into their flank
    for (let i = 1; i <= 5; i++) {
      const x = mx(12 - i);
      b.fill(x, 1, 16, x, i, 18, B.WoodPlank);
      b.set(x, i, 17, B.Vermilion);
      b.column(x, 15, 1, i, STACKS);
      if (i <= 4) b.set(x, i + 1, 15, B.Vermilion);
      b.column(x, 19, 1, 7, STACKS);
    }
    b.set(mx(12), 1, 15, B.GoldTrim);
    b.fill(mx(3), 6, 16, mx(6), 6, 19, B.WoodPlank);
    b.fill(mx(5), 6, 16, mx(5), 6, 17, B.Vermilion);
    b.fill(mx(3), 7, 19, mx(6), 7, 19, B.WoodDark);
    b.fill(mx(3), 7, 15, mx(3), 7, 18, B.WoodDark);
    b.fill(mx(4), 7, 15, mx(6), 8, 15, B.Air);
    b.fill(mx(4), 7, 15, mx(6), 7, 15, B.WoodPlank);
    b.set(mx(5), 7, 15, B.Vermilion);
  });
}

function vault(b: BlueprintBuilder): void {
  // ---- strongroom: masonry on three sides and overhead, its back wall out at the plot's edge
  b.fill(10, 0, 0, 24, 0, 8, B.FortressStone);
  b.fill(10, 7, 0, 24, 7, 8, B.FortressStone);
  b.fill(10, MEZZ, 0, 24, MEZZ, 1, B.FortressStone);
  b.fill(10, 1, 0, 24, 6, 0, B.FortressStone);
  for (const x of [10, 24]) {
    b.fill(x, 1, 0, x, 6, 1, B.FortressStone);
    b.fill(x, 1, 2, x, 6, 8, STRONG);
  }
  b.carve(rect(11, 1, 23, 7), 1, 6);
  // From behind it belongs to the veranda: same plinth, beam and lacquer posts, only at the corners.
  b.fill(10, 0, 0, 24, 0, 0, B.PlazaTile);
  b.fill(10, MEZZ, 0, 24, MEZZ, 0, B.WoodDark);
  for (const x of [10, 24]) {
    b.set(x, 1, 0, B.Stone);
    b.column(x, 0, 2, MEZZ, B.Vermilion);
    b.set(x, 7, 0, B.GoldTrim);
  }
  // The strongroom cuts a window bay short on either side: close what is left with planks.
  for (const x of [9, 25]) b.column(x, 2, 3, 6, B.WoodPlank);
  // Jade niches behind the three pedestals, headed in gold.
  for (const x of [13, MID, 21]) {
    b.fill(x - 1, 2, 0, x + 1, 5, 0, B.WardedWall);
    b.set(x, 6, 0, B.GoldTrim);
    b.fill(x - 1, 0, 1, x + 1, 0, 2, B.WardedWall);
  }
  // Ceremonial carpet: a runner in from the gate, meeting a gold-hemmed cross aisle before the manuals.
  b.fill(11, 0, 3, 23, 0, 6, B.GoldTrim);
  b.fill(12, 0, 4, 22, 0, 5, B.Vermilion);
  b.fill(15, 0, 6, 19, 0, 8, B.GoldTrim);
  b.fill(16, 0, 4, 18, 0, 8, B.Vermilion);
  // Warm sconces on gold brackets in the two far corners; the rest of the room stays clear.
  for (const x of [11, 23]) {
    b.set(x, 3, 1, B.GoldTrim);
    b.set(x, 4, 1, B.Lantern);
  }

  // ---- ward lattice: every opening is one voxel, far too small for a body
  b.fill(11, 1, 8, 23, 6, 8, (x, y) => {
    if (x % 2 === 0) return B.IronBlock;
    return y % 2 === 1 ? B.WardedWall : B.Air;
  });
  for (const x of [10, 15, 19, 24]) b.column(x, 8, 1, 6, B.WardedWall);
  for (const x of [15, 19]) b.set(x, 5, 8, B.SpiritCrystal); // the ward's two jade eyes
  b.fill(16, 5, 8, 18, 6, 8, B.IronBlock);
  b.set(MID, 5, 8, B.GoldTrim);
  // ---- the gate: 3 x 4, iron leaves round a gold lock
  b.fill(16, 1, 8, 18, 4, 8, B.IronBlock);
  b.set(MID, 2, 8, B.Air);
  b.set(MID, 3, 8, B.GoldTrim);
  b.set(MID, 4, 8, B.WardedWall);
  b.fixture(ROYAL_VAULT_DOOR, { x: 16, y: 1, z: 8 }, { x: 18, y: 4, z: 8 });
}

function hall(b: BlueprintBuilder): void {
  // ---- floors: planks in the wings, tile and carpet down the middle
  b.slab(rect(3, 3, 9, 19), 0, B.WoodPlank);
  b.slab(rect(25, 3, 31, 19), 0, B.WoodPlank);
  b.slab(rect(10, 9, 24, 19), 0, B.PlazaTile);
  b.fill(15, 0, 9, 19, 0, 19, B.GoldTrim);
  b.fill(16, 0, 9, 18, 0, 19, B.Vermilion);

  // ---- twin counters either side of the carpet, so nothing stands between the door and the gate
  for (const x0 of [10, 21]) {
    b.fill(x0, 1, 10, x0 + 3, 1, 10, B.Vermilion);
    for (const x of [x0, x0 + 3]) b.set(x, 1, 10, B.WoodDark);
  }

  // ---- ceiling: dark grid over warm panels, rising to a stepped caisson above the hall
  const well = rect(12, 7, 22, 15);
  for (let z = 4; z <= 18; z++) for (let x = 4; x <= 30; x++) {
    if (x >= well.x0 && x <= well.x1 && z >= well.z0 && z <= well.z1) continue;
    b.set(x, CEILING, z, Math.abs(x - MID) % 3 === 2 || Math.abs(z - 11) % 3 === 2 ? B.WoodDark : B.PlasterWarm);
  }
  const tier = (n: number, paint: Paint): void => {
    const y = CEILING + 1 + n;
    b.ring(rect(11 + n, 6 + n, 23 - n, 16 - n), y, B.WoodDark);
    b.ring(rect(12 + n, 7 + n, 22 - n, 15 - n), y, paint);
  };
  b.ring(rect(11, 6, 23, 16), CEILING, B.Vermilion);
  tier(0, B.GoldTrim);
  tier(1, B.Vermilion);
  tier(2, B.GoldTrim);
  b.slab(rect(13, 8, 21, 14), CEILING + 4, B.PlasterWarm);
  b.slab(rect(15, 10, 19, 12), CEILING + 4, B.WardedWall);

  // ---- lights: one wheel in the caisson, recessed lamps under the mezzanine, lamps above it
  b.column(MID, 11, CEILING, CEILING + 3, B.WoodDark);
  b.fill(MID - 3, CEILING, 11, MID + 3, CEILING, 11, B.GoldTrim);
  b.fill(MID, CEILING, 8, MID, CEILING, 14, B.GoldTrim);
  for (const [dx, dz] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) b.set(MID + dx, CEILING - 1, 11 + dz, B.Lantern);
  b.set(MID, CEILING - 1, 11, B.GoldTrim);
  b.mirrorX((mx) => {
    for (const z of [5, 11]) b.set(mx(7), 7, z, B.Lantern);
    for (const z of [7, 14]) b.set(mx(7), CEILING - 1, z, B.Lantern);
  });

  // ---- dais for the armillary sphere, on the loge over the vault gate
  b.slab(rect(15, 4, 19, 6), MEZZ + 1, B.PlazaTile);
  for (const x of [15, 19]) b.set(x, MEZZ + 1, 6, B.GoldTrim);
}

// ============================================================================ anchors & furniture

/** A feet cell with the way its user faces at rotation 0. */
export interface LibraryAnchor {
  x: number;
  y: number;
  z: number;
  facing: SocketSide;
}

export interface LibraryAnchors<A = LibraryAnchor> {
  /** Just inside the great door. */
  entrance: A;
  /** Behind the west counter, beside the vault gate. */
  librarianDesk: A;
  /** Where the historian writes, behind the chronicle desk. */
  historianDesk: A;
  /** In front of each reading alcove: two in the west wing, two in the east. */
  readingSpots: readonly [A, A, A, A];
  /** Outside the gate, at the lock (the gate itself is the `royal-vault-door` fixture). */
  royalVaultDoor: A;
  /** Inside the vault, one in front of each manual. Shut in until the gate opens. */
  royalManualPedestals: readonly [A, A, A];
  /** At the copying press. */
  copyingCorner: A;
  /** On the loge, beside the armillary sphere. */
  observatory: A;
}

const at = (x: number, y: number, z: number, facing: SocketSide): LibraryAnchor => ({ x, y, z, facing });

export const LIBRARY_ANCHORS: LibraryAnchors = {
  entrance: at(MID, 1, 18, 'N'),
  librarianDesk: at(12, 1, 9, 'S'),
  historianDesk: at(28, 1, 6, 'S'),
  readingSpots: [at(5, 1, 11, 'W'), at(5, 1, 14, 'W'), at(29, 1, 11, 'E'), at(29, 1, 14, 'E')],
  royalVaultDoor: at(MID, 1, 9, 'N'),
  royalManualPedestals: [at(13, 1, 4, 'N'), at(MID, 1, 4, 'N'), at(21, 1, 4, 'N')],
  copyingCorner: at(5, 1, 7, 'W'),
  observatory: at(MID, MEZZ + 1, 8, 'N'),
};

/** One prop: x / z are the minimum corner of its turned footprint, y the surface it stands on. */
export interface LibraryProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot: 0 | 1 | 2 | 3;
  /** Which one it is, for gameplay lookups (`royal_manual_1`); absent on plain decor. */
  tag?: string;
}

const prop = (propId: string, x: number, y: number, z: number, rot: LibraryProp['rot'] = 0, tag?: string): LibraryProp =>
  (tag === undefined ? { propId, x, y, z, rot } : { propId, x, y, z, rot, tag });
const UP = MEZZ + 1;

export const LIBRARY_PROP_PLACEMENTS: readonly LibraryProp[] = [
  // Vault.
  prop('royal_manual_pedestal', 12.5, 1, 1, 0, 'royal_manual_1'),
  prop('royal_manual_pedestal', 16.5, 1, 1, 0, 'royal_manual_2'),
  prop('royal_manual_pedestal', 20.5, 1, 1, 0, 'royal_manual_3'),
  // West wing: copying corner, then the alcoves.
  prop('tall_ladder_bookshelf', 3, 1, 3),
  prop('seal_stamp_cabinet', 7, 1, 3),
  prop('book_copying_press', 3, 1, 6, 3, 'copying_press'),
  prop('hanging_scroll_rack', 9, 1, 5, 1),
  prop('wax_sealed_tome_stack', 3, 1, 9),
  prop('reading_alcove_table', 3, 1, 10, 3),
  prop('reading_alcove_table', 3, 1, 13, 3),
  prop('scholar_lantern_stand', 3, 1, 17),
  // East wing: the historian's office, then the alcoves.
  prop('tall_ladder_bookshelf', 28, 1, 3),
  prop('scholar_lantern_stand', 25, 1, 3),
  prop('historian_chronicle_desk', 27, 1, 7, 0, 'historian_desk'),
  prop('wax_sealed_tome_stack', 31, 1, 5),
  prop('reading_alcove_table', 30, 1, 10, 1),
  prop('reading_alcove_table', 30, 1, 13, 1),
  prop('scholar_lantern_stand', 30, 1, 17),
  // On the counters.
  prop('wax_sealed_tome_stack', 10, 2, 10, 1),
  prop('wax_sealed_tome_stack', 24, 2, 10),
  // Mezzanine: stacks along the walls, the armillary on its dais.
  prop('celestial_armillary_sphere', 16, UP + 1, 4),
  prop('tall_ladder_bookshelf', 4, UP, 4),
  prop('tall_ladder_bookshelf', 8, UP, 4),
  prop('tall_ladder_bookshelf', 23, UP, 4),
  prop('tall_ladder_bookshelf', 27, UP, 4),
  prop('tall_ladder_bookshelf', 4, UP, 7, 3),
  prop('hanging_scroll_rack', 4, UP, 11, 3),
  prop('tall_ladder_bookshelf', 29, UP, 7, 1),
  prop('hanging_scroll_rack', 30, UP, 11, 1),
  prop('scholar_lantern_stand', 12.5, UP, 4),
  prop('scholar_lantern_stand', 20.5, UP, 4),
  prop('wax_sealed_tome_stack', 14, UP, 9, 1),
  prop('wax_sealed_tome_stack', 20, UP, 9),
];

export const grandImperialArchive: PrefabBlueprint = {
  ...defineBlueprint({
    id: 'grand_imperial_archive',
    name: 'Grand Imperial Archive',
    footprint: 'XL_RECT',
    height: 33,
    placement: 'surface',
    category: 'palace',
    sockets: [socket('S', MID)],
    build(b) {
      shell(b);
      mezzanine(b);
      vault(b);
      hall(b);
      const A = LIBRARY_ANCHORS;
      const spot = (name: string, a: LibraryAnchor, access: 'open' | 'locked' = 'open'): void => b.spot(name, a.x, a.y, a.z, access);
      spot('entrance', A.entrance);
      spot('librarian desk', A.librarianDesk);
      spot('historian desk', A.historianDesk);
      A.readingSpots.forEach((a, i) => spot(`reading spot ${i + 1}`, a));
      spot('vault door', A.royalVaultDoor);
      A.royalManualPedestals.forEach((a, i) => spot(`royal manual ${i + 1}`, a, 'locked'));
      spot('copying corner', A.copyingCorner);
      spot('observatory', A.observatory);
    },
  }),
  swappableWith: [],
};
