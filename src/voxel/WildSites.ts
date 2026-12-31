/**
 * WildSites — the camps, shrines and dens off the Trade Road. Pure.
 *
 * Each site is a small destructible set-piece on a levelled pad: catalog buildings where the
 * catalog has one (the bandits' watchtower and loot store, the cultists' temple), hand-set
 * voxels for the rest (palisade, lean-tos, a broken cart, a moon gate, a rock den, brambles).
 * Every piece registers a prefab named after its site. A trodden trail leads from the road to
 * the site's gate, so whoever lives there can walk out to the carts and back.
 *
 * WHERE the sites are is data: a list of `{ id, kind, name, x, z }`.
 */
import type { BuildingSite, RectXZ } from '../sim/layoutTypes';
import type { IPrefabRegistry, Vec3i } from '../types';
import { BlockId as B, SOLID, WALKABLE } from './blocks';
import type { FurnishExtra, FurnishRequest } from './Furnish';
import { getAnyPrefab } from './prefabs';
import type { PaletteRemap } from './prefabs/palette';
import { rotateSide, type Rotation, type SocketSide } from './prefabs/schema';
import { isRedGround, riverX } from './RealmTerrain';
import { RoomPlanner } from './RedstoneGorge';
import type { SettlementSite } from './RegionGenerator';
import { Sculptor, gradeColumn, groundTop, levelPad, stampSite, type StampedSite } from './SiteTools';
import { hash } from './TownGenerator';
import type { RoadManifest } from './TradeRoad';
import type { VoxelWorld } from './VoxelWorld';

/** Where a wilderness site goes. `kind` is one of bandits, cultists, wolves, boar (singular forms are read too). */
export interface WildCamp {
  id: number | string;
  kind: string;
  name: string;
  x: number;
  z: number;
}

/** The sites of the default realm. */
export const DEFAULT_CAMPS: readonly WildCamp[] = [
  { id: 0, kind: 'bandits', name: 'Broken Axle Camp', x: 430, z: 300 },
  { id: 1, kind: 'cultists', name: 'Hollow Moon Shrine', x: 330, z: 110 },
  { id: 2, kind: 'wolves', name: 'Wolf Den', x: 300, z: 320 },
  { id: 3, kind: 'boar', name: 'Boar Thicket', x: 460, z: 130 },
];

/** A wilderness site as built. Cells are feet cells in world coordinates. */
export interface WildSite extends WildCamp {
  /** The middle of the site's open, flat ground. */
  center: Vec3i;
  /** Radius of the levelled pad around (x, z). */
  radius: number;
  /** Clear flat cells for whoever holds the site to stand on. */
  stand: Vec3i[];
  /** Where the stash chest stands. */
  stash: Vec3i;
  /** PropField tag of the stash chest. */
  stashTag: string;
  /** The cell on the Trade Road's centre line where the trail leaves it, and how far along the road that is. */
  approach: Vec3i;
  roadS: number;
  /** The trail, from the road to the site's gate. */
  trail: Vec3i[];
  /** Names of every prefab the site registered. */
  prefabs: string[];
  /** Its catalog buildings. */
  sites: SettlementSite[];
}

export interface WildBuild {
  sites: WildSite[];
  /** Furniture for `furnish` (the stash chests). */
  furniture: FurnishExtra[];
  /** Column keys (x + z * world.sizeX) the wilds must leave clear: pads and trails. */
  footprint: Set<number>;
}

type Dir = { x: number; z: number };
const SIDE: Record<SocketSide, Dir> = { N: { x: 0, z: -1 }, S: { x: 0, z: 1 }, E: { x: 1, z: 0 }, W: { x: -1, z: 0 } };
const sideOf = (d: Dir): SocketSide => (d.z > 0 ? 'S' : d.z < 0 ? 'N' : d.x > 0 ? 'E' : 'W');

/** A site's own axes: +lz runs out through its gate toward the road, +lx along the gate. */
class Frame {
  readonly p: Dir;
  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly g: Dir,
    /** Feet y on the pad. */
    readonly f: number,
  ) {
    this.p = { x: g.z, z: -g.x };
  }
  at(lx: number, lz: number, dy = 0): Vec3i {
    return { x: this.cx + lz * this.g.x + lx * this.p.x, y: this.f + dy, z: this.cz + lz * this.g.z + lx * this.p.z };
  }
  /** World direction of a local one. */
  dir(lx: number, lz: number): Dir {
    return { x: lz * this.g.x + lx * this.p.x, z: lz * this.g.z + lx * this.p.z };
  }
}

interface Ctx {
  world: VoxelWorld;
  prefabs: IPrefabRegistry;
  camp: WildCamp;
  F: Frame;
  /** Names registered so far. */
  names: string[];
  stamped: StampedSite[];
  requests: FurnishRequest[];
  reserved: Vec3i[];
}

interface Piece {
  radius: number;
  /** Local z of the gate: the trail starts one step outside it. */
  gate: number;
  build(c: Ctx): { center: Vec3i; stand: Vec3i[]; stash: Vec3i };
}

const tagOf = (camp: WildCamp): string => `stash@${camp.name}`;

/** Writes local-frame voxels for one prefab of a site. */
class Part {
  private sc: Sculptor;
  constructor(private c: Ctx) {
    this.sc = new Sculptor(c.world, c.prefabs);
  }
  set(lx: number, dy: number, lz: number, id: B): void {
    const w = this.c.F.at(lx, lz, dy);
    this.sc.set(w.x, w.y, w.z, id);
  }
  /** A column from the pad up. */
  column(lx: number, lz: number, height: number, id: (dy: number) => B): void {
    for (let dy = 0; dy < height; dy++) this.set(lx, dy, lz, id(dy));
  }
  /** Repaint the pad's top voxel and take it into the prefab (unless another piece already has it). */
  floor(lx: number, lz: number, id: B): void {
    const w = this.c.F.at(lx, lz, -1);
    if (!this.c.prefabs.prefabAt(w.x, w.y, w.z)) this.sc.set(w.x, w.y, w.z, id);
  }
  register(name: string, kind: 'structure' | 'ground' = 'structure'): void {
    if (this.sc.register(name, kind)) this.c.names.push(name);
  }
}

/** Stamp a catalog building on a local rect with its door toward local (dx, dz). */
function stampLocal(c: Ctx, name: string, prefab: string, lx0: number, lz0: number, lx1: number, lz1: number, doorDir: Dir, remap?: PaletteRemap): StampedSite {
  const a = c.F.at(lx0, lz0), b = c.F.at(lx1, lz1);
  const rect: RectXZ = { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
  const door = sideOf(c.F.dir(doorDir.x, doorDir.z));
  const bp = getAnyPrefab(prefab);
  const rot = ([0, 1, 2, 3] as Rotation[]).find((r) => bp.sockets.some((s) => rotateSide(s.side, r) === door)) ?? 0;
  const mid = c.F.at(Math.round((lx0 + lx1) / 2), Math.round((lz0 + lz1) / 2));
  const site: BuildingSite = { name, prefab: { id: prefab, rot }, rect, door, x: mid.x, z: mid.z };
  const s = stampSite(c.world, c.prefabs, site, c.F.f - 1, remap);
  c.names.push(name);
  c.stamped.push(s);
  return s;
}

/** The stash chest inside a stamped building, by one of its spots. */
function chestIn(c: Ctx, s: StampedSite, spot: string): Vec3i {
  const plan = new RoomPlanner(c.world, s, null);
  const near = s.spots[spot] ?? s.door;
  plan.put('treasury_chest', near, { tag: tagOf(c.camp), radius: 3 });
  c.requests.push(...plan.requests);
  c.reserved.push(...plan.reservedCells);
  return near;
}

// ---------------------------------------------------------------------------- bandits

const BANDITS: Piece = {
  radius: 16,
  gate: 10,
  build(c) {
    const { F, camp } = c;
    // Tower and loot store first: they own their walls where the palisade would touch.
    stampLocal(c, `${camp.name} Watchtower`, 'bandit_watchtower', -11, -8, -3, 0, { x: 0, z: 1 });
    const store = stampLocal(c, `${camp.name} Loot Store`, 'bandit_loot_warehouse', 0, -8, 10, -2, { x: 0, z: 1 });
    // The store's iron-bound door has been forced: the middle leaf is gone, the jambs still stand.
    const gate = store.fixtures['front-door'];
    if (gate) {
      const gx = (gate.min.x + gate.max.x) >> 1, gz = (gate.min.z + gate.max.z) >> 1;
      for (let y = gate.min.y; y < gate.max.y; y++) {
        c.prefabs.release(gx, y, gz);
        c.world.setBlock(gx, y, gz, B.Air);
      }
    }

    const wall = new Part(c);
    const stake = (lx: number, lz: number): void => {
      const h = 3 + (hash(lx * 3 + 11, lz * 5 + 7, 81) < 0.4 ? 1 : 0);
      wall.column(lx, lz, h, (dy) => (dy === h - 1 ? B.PineTrunk : hash(lx + dy, lz, 82) < 0.7 ? B.WoodDark : B.PineTrunk));
    };
    for (let lx = -12; lx <= 12; lx++) {
      stake(lx, -9);
      if (Math.abs(lx) > 1) stake(lx, 10);
    }
    for (let lz = -8; lz <= 9; lz++) {
      stake(-12, lz);
      stake(12, lz);
    }
    // Gate posts, taller than the stakes, and a crossbar well overhead.
    for (const lx of [-2, 2]) wall.column(lx, 10, 6, () => B.WoodDark);
    for (let lx = -2; lx <= 2; lx++) wall.set(lx, 6, 10, B.WoodDark);
    wall.register(`${camp.name} Palisade`);

    const fire = new Part(c);
    fire.set(4, 0, 4, B.OvenGlow);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) fire.set(4 + dx, 0, 4 + dz, B.Cobble);
    for (const [lx, lz] of [[1, 3], [1, 4], [7, 4], [7, 5], [4, 7], [5, 7]] as const) fire.set(lx, 0, lz, B.PineTrunk);
    fire.register(`${camp.name} Campfire`);

    const lean = new Part(c);
    const leanTo = (front: number, back: number, lz0: number): void => {
      const step = Math.sign(back - front);
      for (let lz = lz0; lz <= lz0 + 3; lz++) {
        lean.set(back, 3, lz, B.Thatch);
        lean.set(back - step, 3, lz, B.Thatch);
        lean.set(front, 2, lz, B.Thatch);
        lean.set(front - step, 2, lz, B.Thatch);
      }
      for (const lz of [lz0, lz0 + 3]) {
        lean.column(front, lz, 2, () => B.WoodDark);
        lean.column(back, lz, 3, () => B.WoodDark);
      }
      // A plank pallet to sleep on.
      lean.set(back, 0, lz0 + 1, B.WoodPlank);
      lean.set(back, 0, lz0 + 2, B.WoodPlank);
    };
    leanTo(9, 11, 2);
    leanTo(-9, -11, 3);
    lean.register(`${camp.name} Lean-tos`);

    const cart = new Part(c);
    for (let lx = -6; lx <= -4; lx++)
      for (let lz = 6; lz <= 7; lz++) cart.set(lx, 0, lz, B.WoodPlank);
    cart.set(-6, 1, 6, B.WoodDark);
    cart.set(-5, 1, 6, B.WoodDark);
    cart.set(-6, 1, 7, B.WoodDark);
    cart.set(-4, 1, 7, B.Crate);
    // One wheel still stands; the other lies in the dirt beside its snapped axle.
    cart.set(-6, 0, 5, B.IronBlock);
    cart.set(-6, 1, 5, B.WoodDark);
    cart.set(-3, 0, 8, B.WoodDark);
    cart.set(-2, 0, 8, B.WoodDark);
    cart.set(-3, 0, 5, B.Crate);
    cart.register(`${camp.name} Broken Cart`);

    const stash = chestIn(c, store, 'strongbox');
    return { center: F.at(0, 3), stand: [F.at(0, 6), F.at(2, 8), F.at(-2, 2), F.at(0, 0), F.at(6, 1), F.at(-8, 4), F.at(-2, 5), F.at(8, 8)], stash };
  },
};

// ---------------------------------------------------------------------------- cultists

const CULTISTS: Piece = {
  radius: 15,
  gate: 10,
  build(c) {
    const { F, camp } = c;
    // The temple, its lamps long out: only a few still burn.
    const glow = (id: B): boolean => id === B.Lantern || id === B.SpiritLantern || id === B.SpiritCrystal || id === B.OvenGlow;
    const temple = stampLocal(c, camp.name, 'cultist_ritual_temple', -9, -10, 9, 2, { x: 0, z: 1 }, (id, x, y, z) => {
      if (glow(id)) return hash(x * 7 + y * 13, z * 5 + y, 83) < 0.16 ? id : B.CaveStone;
      if (id === B.Cobble && hash(x + y, z, 84) < 0.5) return B.CobbleMossy;
      return id;
    });

    const gate = new Part(c);
    const stone = (lx: number, dy: number): B => (hash(lx + 9, dy + 3, 86) < 0.3 ? B.CobbleMossy : B.Stone);
    // A round gate, its crown fallen in on one side.
    for (let dy = -1; dy <= 7; dy++)
      for (let lx = -4; lx <= 4; lx++) {
        const r = Math.hypot(lx, dy - 3);
        if (r < 3.5 || r >= 4.7) continue;
        if (lx >= 1 && dy >= 6) continue;
        if (dy < 0) gate.floor(lx, 10, stone(lx, dy));
        else gate.set(lx, dy, 10, stone(lx, dy));
      }
    for (const s of [-1, 1]) {
      gate.column(s * 5, 10, s < 0 ? 4 : 2, (dy) => stone(s * 5, dy));
      gate.column(s * 6, 10, s < 0 ? 3 : 1, (dy) => stone(s * 6, dy));
      gate.column(s * 7, 10, s < 0 ? 2 : 1, (dy) => stone(s * 7, dy));
    }
    // What fell.
    gate.set(3, 0, 11, B.Stone);
    gate.set(4, 0, 12, B.CobbleMossy);
    gate.set(4, 0, 11, B.Stone);
    gate.set(4, 1, 11, B.CobbleMossy);
    gate.register(`${camp.name} Moon Gate`);

    const court = new Part(c);
    for (let lz = 3; lz <= 11; lz++)
      for (let lx = -6; lx <= 6; lx++) {
        const h = hash(lx + 40, lz + 40, 85);
        if (h < 0.72 || lx === 0) court.floor(lx, lz, h < 0.3 ? B.CobbleMossy : h < 0.55 ? B.Stone : B.CaveStone);
      }
    court.register(`${camp.name} Forecourt`, 'ground');

    const fires = new Part(c);
    for (const [lx, lz] of [[-5, 4], [5, 4], [-5, 8], [5, 8]] as const) {
      fires.set(lx, 0, lz, B.CaveStone);
      fires.set(lx, 1, lz, B.IronBlock);
      fires.set(lx, 2, lz, B.OvenGlow);
    }
    fires.register(`${camp.name} Braziers`);

    const pillars = new Part(c);
    for (const [lx, lz, h] of [[-8, 5, 5], [8, 5, 2], [-9, 8, 3], [9, 8, 4]] as const) pillars.column(lx, lz, h, (dy) => (dy === h - 1 ? B.CobbleMossy : B.Stone));
    // The drums of the short ones lie where they dropped.
    pillars.set(9, 0, 6, B.Stone);
    pillars.set(10, 0, 6, B.Stone);
    pillars.set(-10, 0, 9, B.Stone);
    pillars.register(`${camp.name} Fallen Pillars`);

    const stash = chestIn(c, temple, 'altar');
    const inside = ['ritual circle', 'west aisle', 'east aisle'].map((n) => temple.spots[n]).filter((s): s is Vec3i => !!s);
    return { center: F.at(0, 6), stand: [F.at(0, 6), F.at(-3, 5), F.at(3, 7), F.at(0, 8), F.at(-3, 8), ...inside], stash };
  },
};

// ---------------------------------------------------------------------------- wolves

const WOLVES: Piece = {
  radius: 13,
  gate: 8,
  build(c) {
    const { F, camp } = c;
    const den = new Part(c);
    const mz = -3; // the mound's middle
    for (let lz = mz - 9; lz <= mz + 9; lz++)
      for (let lx = -9; lx <= 9; lx++) {
        const dz = lz - mz;
        const d = Math.hypot(lx, dz) + (hash(lx + 30, lz + 30, 87) - 0.5) * 1.2;
        // The mouth opens toward the trail.
        const mouth = dz > 0 && Math.abs(lx) <= 1 + dz * 0.35;
        let h = 0;
        if (d >= 3.6 && d < 6.2) h = 4 + (hash(lx + 31, lz + 31, 88) < 0.45 ? 1 : 0);
        else if (d >= 6.2 && d < 9) h = Math.round(((9 - d) / 2.8) * 4);
        if (mouth) h = 0;
        const rock = (dy: number): B => {
          const r = hash(lx * 3 + dy, lz * 3 - dy, 89);
          return r < 0.5 ? B.Stone : r < 0.78 ? B.CaveStone : B.CobbleMossy;
        };
        den.column(lx, lz, h, rock);
        // A slab roof over the back of the hollow.
        if (h === 0 && d < 3.6 && dz <= 1) {
          den.set(lx, 3, lz, rock(3));
          if (d < 2.4) den.set(lx, 4, lz, rock(4));
        }
        // Trampled earth in the hollow and its mouth.
        if (h === 0 && d < 6.2 && hash(lx + 32, lz + 32, 90) < 0.8) den.floor(lx, lz, B.Dirt);
      }
    den.register(camp.name);

    const snags = new Part(c);
    for (const [lx, lz, h] of [[-10, 5, 4], [10, 3, 3], [8, 8, 5]] as const) snags.column(lx, lz, h, () => B.PineTrunk);
    snags.set(9, 3, 8, B.PineTrunk);
    snags.set(-10, 2, 6, B.PineTrunk);
    snags.register(`${camp.name} Snags`);

    const back = F.at(0, mz - 2);
    c.requests.push({ prop: 'treasury_chest', at: [back, F.at(-1, mz - 2), F.at(0, mz - 1), F.at(-1, mz - 1), F.at(1, mz - 1)], tag: tagOf(camp), place: null, prefab: camp.name });
    const stand = [F.at(0, 4), F.at(-3, 6), F.at(3, 6), F.at(0, 7), F.at(-6, 7), F.at(6, 7), F.at(0, mz + 2)];
    return { center: F.at(0, 5), stand, stash: back };
  },
};

// ---------------------------------------------------------------------------- the boar

const BOAR: Piece = {
  radius: 13,
  gate: 10,
  build(c) {
    const { F, camp } = c;
    const brush = new Part(c);
    for (let lz = -11; lz <= 11; lz++)
      for (let lx = -11; lx <= 11; lx++) {
        const d = Math.hypot(lx, lz) + (hash(lx + 50, lz + 50, 91) - 0.5) * 2;
        if (d < 7 || d > 10.5) continue;
        // Two runs through the brambles: one toward the trail, one out the back.
        if (lz > 0 && Math.abs(lx) <= 1) continue;
        if (lz < 0 && Math.abs(lx + lz * 0.6) <= 1.2) continue;
        const r = hash(lx + 51, lz + 51, 92);
        if (r > 0.78) continue;
        const h = r < 0.3 ? 2 : 1;
        brush.column(lx, lz, h, (dy) => (hash(lx + dy, lz - dy, 93) < 0.72 ? B.PineLeaves : B.BambooLeaves));
        if (r < 0.06) brush.set(lx, 2, lz, B.BlossomLeaves);
      }
    brush.register(camp.name);

    const dead = new Part(c);
    for (let lx = -5; lx <= -2; lx++) dead.set(lx, 0, 3, B.PineTrunk);
    for (let lz = -5; lz <= -3; lz++) dead.set(3, 0, lz, B.PineTrunk);
    dead.column(5, 2, 2, () => B.PineTrunk);
    dead.set(-4, 0, -3, B.Stone);
    dead.set(-5, 0, -3, B.CobbleMossy);
    dead.set(-4, 1, -3, B.CobbleMossy);
    // The wallow: churned mud in the middle.
    for (let lz = -2; lz <= 2; lz++)
      for (let lx = -2; lx <= 2; lx++) if (Math.hypot(lx, lz) < 2.6 && hash(lx + 52, lz + 52, 94) < 0.85) dead.floor(lx, lz, B.Dirt);
    dead.register(`${camp.name} Deadfall`);

    const at = F.at(4, -1);
    c.requests.push({ prop: 'treasury_chest', at: [at, F.at(5, -1), F.at(4, 0), F.at(-4, -1)], tag: tagOf(camp), place: null, prefab: camp.name });
    return { center: F.at(0, 0), stand: [F.at(0, 0), F.at(2, 2), F.at(-2, -2), F.at(-3, 1), F.at(0, 5), F.at(1, -3)], stash: at };
  },
};

function pieceOf(kind: string): Piece {
  const k = kind.toLowerCase();
  if (k.startsWith('bandit')) return BANDITS;
  if (k.startsWith('cult')) return CULTISTS;
  if (k.startsWith('wol')) return WOLVES;
  return BOAR;
}

// ---------------------------------------------------------------------------- pads and trails

/** Where the trail to a camp leaves the road: the nearest stretch it can reach without fording the river. */
function approachOf(camp: WildCamp, road: RoadManifest, avoid: readonly RectXZ[]): number {
  let best = -1, bestD = Infinity;
  for (let i = 4; i < road.centre.length - 4; i++) {
    const a = road.centre[i];
    const d = Math.hypot(a.x - camp.x, a.z - camp.z);
    if (d >= bestD) continue;
    if (road.bridge && i > road.bridge.s0 - 10 && i < road.bridge.s1 + 10) continue;
    if (avoid.some((r) => a.x >= r.x0 - 8 && a.x <= r.x1 + 8 && a.z >= r.z0 - 8 && a.z <= r.z1 + 8)) continue;
    let dry = true;
    for (let t = 0; t <= 24 && dry; t++) {
      const x = camp.x + ((a.x - camp.x) * t) / 24, z = camp.z + ((a.z - camp.z) * t) / 24;
      if (Math.abs(x - riverX(z)) < 12) dry = false;
    }
    if (!dry) continue;
    best = i;
    bestD = d;
  }
  return best;
}

/** A three-wide trodden trail from `from` (on the pad, ground at `padY`) to the road cell `to`. */
function cutTrail(world: VoxelWorld, prefabs: IPrefabRegistry, from: { x: number; z: number }, padY: number, to: Vec3i, taken: (x: number, z: number) => boolean, mark: (x: number, z: number) => void): Vec3i[] {
  const dx = to.x - from.x, dz = to.z - from.z;
  const n = Math.max(Math.abs(dx), Math.abs(dz));
  if (n === 0) return [];
  const alongZ = Math.abs(dz) >= Math.abs(dx);
  const line: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) line.push({ x: Math.round(from.x + (dx * i) / n), z: Math.round(from.z + (dz * i) / n) });
  // The gentlest profile under the natural ground that still meets both ends: one voxel a step.
  const a = padY, b = to.y - 1;
  const p = line.map((c, i) => (i === 0 ? a : i === n ? b : groundTop(world, c.x, c.z)));
  for (let i = 1; i <= n; i++) p[i] = Math.min(p[i], p[i - 1] + 1);
  for (let i = n - 1; i >= 0; i--) p[i] = Math.min(p[i], p[i + 1] + 1);
  for (let i = 0; i <= n; i++) p[i] = Math.max(p[i], a - i, b - (n - i));
  const out: Vec3i[] = [];
  for (let i = 0; i <= n; i++) {
    const c = line[i];
    for (let t = -1; t <= 1; t++) {
      const x = alongZ ? c.x + t : c.x, z = alongZ ? c.z : c.z + t;
      for (let m = -2; m <= 2; m++) mark(alongZ ? c.x + m : c.x, alongZ ? c.z : c.z + m);
      if (taken(x, z) || prefabs.prefabAt(x, groundTop(world, x, z), z)) continue;
      const h = hash(x, z, 95);
      const top = isRedGround(x, z) ? (h < 0.6 ? B.RedSand : B.RedRockDark) : t === 0 || h < 0.7 ? B.Dirt : B.Grass;
      gradeColumn(world, x, z, p[i], top);
    }
    out.push({ x: c.x, y: p[i] + 1, z: c.z });
  }
  return out;
}

/**
 * Build every site of `camps`: pad, trail, set-piece. Run after the Trade Road and before the
 * wilds are planted and the ground tiles registered.
 */
export function buildWildSites(world: VoxelWorld, prefabs: IPrefabRegistry, camps: readonly WildCamp[], road: RoadManifest, avoid: readonly RectXZ[] = []): WildBuild {
  const sx = world.sizeX;
  const footprint = new Set<number>();
  const mark = (x: number, z: number): void => {
    if (x >= 0 && z >= 0 && x < sx && z < world.sizeZ) footprint.add(x + z * sx);
  };
  const sites: WildSite[] = [];
  const furniture: FurnishExtra[] = [];
  for (const camp of camps) {
    const piece = pieceOf(camp.kind);
    const R = piece.radius;
    const s = approachOf(camp, road, avoid);
    const approach = road.centre[Math.max(s, 0)];
    // The gate faces the road.
    const ax = approach.x - camp.x, az = approach.z - camp.z;
    const g: Dir = Math.abs(az) >= Math.abs(ax) ? { x: 0, z: Math.sign(az) || 1 } : { x: Math.sign(ax), z: 0 };

    // Level ground at the height most of it already has.
    const heights: number[] = [];
    for (let dz = -R; dz <= R; dz += 2) for (let dx = -R; dx <= R; dx += 2) if (Math.hypot(dx, dz) <= R) heights.push(groundTop(world, camp.x + dx, camp.z + dz));
    heights.sort((p, q) => p - q);
    const padY = heights[heights.length >> 1];
    levelPad(world, camp.x, camp.z, R, padY, (_x, _z, old) => old);
    for (let dz = -R - 3; dz <= R + 3; dz++) for (let dx = -R - 3; dx <= R + 3; dx++) if (Math.hypot(dx, dz) <= R + 3) mark(camp.x + dx, camp.z + dz);

    const F = new Frame(camp.x, camp.z, g, padY + 1);
    const start = F.at(0, piece.gate + 1);
    const trail = s >= 0 ? cutTrail(world, prefabs, start, padY, approach, (x, z) => road.footprint.has(x + z * sx), mark) : [];

    const c: Ctx = { world, prefabs, camp, F, names: [], stamped: [], requests: [], reserved: [] };
    const built = piece.build(c);
    const free = (p: Vec3i): boolean => WALKABLE[world.getBlock(p.x, p.y - 1, p.z)] === 1 && SOLID[world.getBlock(p.x, p.y, p.z)] === 0 && SOLID[world.getBlock(p.x, p.y + 1, p.z)] === 0;
    const stand = built.stand.filter(free);
    furniture.push({ reserved: [...c.reserved, ...stand, built.center], requests: c.requests });
    sites.push({
      ...camp,
      center: built.center,
      radius: R,
      stand,
      stash: built.stash,
      stashTag: tagOf(camp),
      approach,
      roadS: Math.max(s, 0),
      trail: trail.reverse(),
      prefabs: c.names,
      sites: c.stamped.map((st) => {
        const site: SettlementSite = { name: st.site.name, blueprint: st.stamp.blueprint.id, rect: { ...st.site.rect }, arrive: st.outside, door: st.door, spots: st.spots };
        return site;
      }),
    });
  }
  return { sites, furniture, footprint };
}
