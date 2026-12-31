/**
 * The floor assembler. `assembleTowerFloor(seed, floorNum, theme)` plans a critical path
 *
 *   Entry -> 2..4 rooms (always a fight, always somewhere to turn) -> Boss Vault -> Ascension Stair
 *
 * with an optional treasure vault and shrine off it, then searches for a layout whose footprints do not
 * overlap, and walls up every arch nobody used. Pure and deterministic: the same seed and floor number
 * give the same rooms in every theme.
 */
import type { PlacedProp, PropRotation } from '../props/placement';
import { BlueprintGrid, CarveAir, Unchanged, rotateSide, rotatedDims, type LocalCell, type Rotation } from '../prefabs/schema';
import { getTowerModule } from './catalog';
import { footprintsOverlap, moduleToFloor, sealCells, snapModule, type PlacedTowerModule } from './place';
import {
  rotateProp,
  type TowerChestSpot, type TowerEnemySpawn, type TowerGrappleAnchor, type TowerModuleId, type TowerSpot, type TowerWallRun,
} from './schema';
import { getTowerTheme, themed, type TowerThemeId } from './themes';

export interface TowerRoom extends PlacedTowerModule {
  /** Position in `floor.rooms`. */
  index: number;
  /** Room this one was snapped onto (-1 for the entry). */
  parent: number;
  /** On the way from the entry to the stair, or a side room. */
  critical: boolean;
}
/** Two arches that meet. */
export interface TowerLink {
  a: { room: number; socket: string };
  b: { room: number; socket: string };
}

export interface TowerFloor {
  seed: number;
  floorNum: number;
  theme: TowerThemeId;
  /** The critical path in order (entry first, stair last), then the side rooms. */
  rooms: readonly TowerRoom[];
  links: readonly TowerLink[];
  /** Arches walled up because nothing is behind them. */
  sealed: readonly { room: number; socket: string }[];
  /** The whole floor, themed. Cells outside every room are `Unchanged`. All anchors below are cells of this grid. */
  grid: BlueprintGrid;
  arrival: TowerSpot;
  ascent: TowerSpot;
  bossSpawn: TowerEnemySpawn;
  /** Names are prefixed with the room's index, so they are unique on the floor. */
  enemySpawns: readonly TowerEnemySpawn[];
  chestSpots: readonly TowerChestSpot[];
  grappleAnchors: readonly TowerGrappleAnchor[];
  wallRuns: readonly TowerWallRun[];
  propPlacements: readonly PlacedProp[];
}

/** Most a floor may span along x or z, in voxels. */
export const TOWER_FLOOR_MAX_SPAN = 128;
export const TOWER_FLOOR_ROOMS = { min: 6, max: 9 } as const;

// ============================================================================ rng

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mixSeed = (seed: number, floorNum: number, attempt: number): number =>
  (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((floorNum | 0) + 1, 0x85ebca6b) ^ Math.imul(attempt + 1, 0xc2b2ae35)) | 0;

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ============================================================================ planning

const FIGHTS: readonly TowerModuleId[] = ['tower_combat_arena_square', 'tower_combat_arena_tiered', 'tower_pillar_gauntlet'];
const JOURNEYS: readonly TowerModuleId[] = ['tower_chasm_bridge', 'tower_vertical_shaft', 'tower_corner_cloister', 'tower_crossroads_rotunda'];
/** Rooms with arches to spare once the path has gone through them. */
const HUBS: readonly TowerModuleId[] = ['tower_combat_arena_square', 'tower_crossroads_rotunda'];

interface Plan {
  path: TowerModuleId[];
  sides: TowerModuleId[];
}

/** 6 to 9 rooms; deeper floors lean towards the longer ones. */
function drawPlan(random: () => number, floorNum: number): Plan {
  const depth = Math.min(1, Math.max(0, floorNum - 1) / 10);
  const { min, max } = TOWER_FLOOR_ROOMS;
  const count = Math.min(max, min + Math.floor(random() * (max - min + 1) * (1 + depth * 0.6)));
  const spare = count - 3; // entry, boss vault and stair are always there
  const sideCount = Math.min(2, Math.max(spare - 4, Math.floor(random() * Math.min(3, spare - 1))));
  const sides = shuffled<TowerModuleId>(['tower_treasure_vault', 'tower_meditation_shrine'], random).slice(0, sideCount);
  const between = spare - sideCount;
  const picked: TowerModuleId[] = [];
  const take = (pool: readonly TowerModuleId[]): void => {
    const next = shuffled(pool, random).find((id) => !picked.includes(id));
    if (next) picked.push(next);
  };
  // Side rooms need an arch to hang from, so a hub comes first; then a fight; then anything new.
  if (sideCount > 0) take(HUBS);
  if (!picked.some((id) => FIGHTS.includes(id))) take(FIGHTS);
  if (picked.length < between) take(JOURNEYS);
  while (picked.length < between) take([...FIGHTS, ...JOURNEYS]);
  return { path: ['tower_entry_sanctum', ...shuffled(picked, random), 'tower_boss_vault', 'tower_ascension_stair'], sides };
}

// ============================================================================ layout

interface Layout {
  rooms: { placed: PlacedTowerModule; parent: number }[];
  links: TowerLink[];
}

const span = (rooms: readonly { placed: PlacedTowerModule }[]): { x0: number; z0: number; x1: number; z1: number } => {
  const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const { placed: p } of rooms) {
    const d = rotatedDims(p.module.dims, p.rotation);
    b.x0 = Math.min(b.x0, p.origin.x);
    b.z0 = Math.min(b.z0, p.origin.z);
    b.x1 = Math.max(b.x1, p.origin.x + d.x);
    b.z1 = Math.max(b.z1, p.origin.z + d.z);
  }
  return b;
};

/** Which sockets a room may be entered by. One-way rooms (the shaft, the boss vault) run in socket order. */
function wayIn(id: TowerModuleId): readonly string[] {
  const m = getTowerModule(id);
  if (id === 'tower_vertical_shaft' || id === 'tower_boss_vault') return ['S'];
  return m.sockets.map((s) => s.id);
}

/** Depth-first search over arch choices and turns: rooms one by one along the path, then the side rooms. */
function layOut(plan: Plan, random: () => number): Layout | null {
  const ids = [...plan.path, ...plan.sides];
  const rooms: Layout['rooms'] = [{ placed: { module: getTowerModule(ids[0]), origin: { x: 0, y: 0, z: 0 }, rotation: Math.floor(random() * 4) as Rotation }, parent: -1 }];
  const links: TowerLink[] = [];
  const used = new Set<string>();
  let budget = 4000;

  const place = (i: number): boolean => {
    if (i === ids.length) return true;
    const next = getTowerModule(ids[i]);
    const onPath = i < plan.path.length;
    const parents = onPath ? [i - 1] : shuffled(plan.path.map((_, k) => k).filter((k) => HUBS.includes(ids[k])), random);
    for (const p of parents) {
      const from = rooms[p].placed;
      for (const out of shuffled(from.module.sockets, random)) {
        if (used.has(`${p}:${out.id}`)) continue;
        for (const into of shuffled(wayIn(ids[i]), random)) {
          if (budget-- <= 0) return false;
          const placed = snapModule(from, out.id, next, into);
          if (rooms.some((r) => footprintsOverlap(r.placed, placed))) continue;
          rooms.push({ placed, parent: p });
          const b = span(rooms);
          if (b.x1 - b.x0 <= TOWER_FLOOR_MAX_SPAN && b.z1 - b.z0 <= TOWER_FLOOR_MAX_SPAN) {
            used.add(`${p}:${out.id}`).add(`${i}:${into}`);
            links.push({ a: { room: p, socket: out.id }, b: { room: i, socket: into } });
            if (place(i + 1)) return true;
            links.pop();
            used.delete(`${p}:${out.id}`);
            used.delete(`${i}:${into}`);
          }
          rooms.pop();
        }
      }
    }
    return false;
  };
  return place(1) ? { rooms, links } : null;
}

// ============================================================================ assembly

export function assembleTowerFloor(seed: number, floorNum: number, theme: TowerThemeId): TowerFloor {
  const look = getTowerTheme(theme);
  let plan: Plan | null = null, layout: Layout | null = null;
  // A plan that cannot be laid out inside the span is redrawn; in practice the first or second fits.
  for (let attempt = 0; attempt < 64 && !layout; attempt++) {
    const random = rng(mixSeed(seed, floorNum, attempt));
    plan = drawPlan(random, floorNum);
    layout = layOut(plan, random);
  }
  if (!plan || !layout) throw new Error(`tower floor ${floorNum} (seed ${seed}) has no layout`);

  // ---- shift everything so the floor's own grid starts at 0, 0, 0
  const s = span(layout.rooms);
  let low = Infinity, high = -Infinity;
  for (const { placed: p } of layout.rooms) {
    low = Math.min(low, p.origin.y - p.module.floorY);
    high = Math.max(high, p.origin.y + p.module.dims.y);
  }
  const pathLength = plan.path.length;
  const rooms: TowerRoom[] = layout.rooms.map(({ placed: p, parent }, index) => ({
    ...p, index, parent, critical: index < pathLength, origin: { x: p.origin.x - s.x0, y: p.origin.y - low, z: p.origin.z - s.z0 },
  }));

  // ---- voxels
  const grid = new BlueprintGrid(s.x1 - s.x0, high - low, s.z1 - s.z0);
  for (const r of rooms) r.module.grid.forEach((x, y, z, cell) => {
    if (cell === Unchanged) return;
    const c = moduleToFloor(r, { x, y, z });
    grid.set(c.x, c.y, c.z, cell === CarveAir ? CarveAir : themed(cell, look));
  });
  const joined = new Set(layout.links.flatMap((l) => [`${l.a.room}:${l.a.socket}`, `${l.b.room}:${l.b.socket}`]));
  const sealed = rooms.flatMap((r) => r.module.sockets.filter((q) => !joined.has(`${r.index}:${q.id}`)).map((q) => ({ room: r.index, socket: q.id })));
  for (const q of sealed) for (const c of sealCells(rooms[q.room].module, q.socket)) {
    const p = moduleToFloor(rooms[q.room], c);
    grid.set(p.x, p.y, p.z, themed(c.block, look));
  }

  // ---- anchors
  const lift = <T extends LocalCell & { name: string }>(r: TowerRoom, a: T): T => ({ ...a, ...moduleToFloor(r, a), name: `${r.index}: ${a.name}` });
  const entry = rooms[0], stair = rooms[pathLength - 1], vault = rooms[pathLength - 2];
  return {
    seed, floorNum, theme, rooms, links: layout.links, sealed, grid,
    arrival: lift(entry, entry.module.arrival!),
    ascent: lift(stair, stair.module.ascent!),
    bossSpawn: lift(vault, vault.module.bossSpawn!),
    enemySpawns: rooms.flatMap((r) => r.module.enemySpawns.map((a) => lift(r, a))),
    chestSpots: rooms.flatMap((r) => r.module.chestSpots.map((a) => ({ ...lift(r, a), rot: ((a.rot + r.rotation) % 4) as PropRotation }))),
    grappleAnchors: rooms.flatMap((r) => r.module.grappleAnchors.map((a) => lift(r, a))),
    wallRuns: rooms.flatMap((r) => r.module.wallRuns.map((w) => {
      const p = moduleToFloor(r, w.min), q = moduleToFloor(r, w.max);
      return {
        side: rotateSide(w.side, r.rotation),
        min: { x: Math.min(p.x, q.x), y: p.y, z: Math.min(p.z, q.z) }, max: { x: Math.max(p.x, q.x), y: q.y, z: Math.max(p.z, q.z) },
      };
    })),
    propPlacements: rooms.flatMap((r) => r.module.propPlacements.map((p) => {
      const t = rotateProp(p, r.module.dims, r.rotation);
      return { ...t, x: t.x + r.origin.x, y: t.y + r.origin.y - r.module.floorY, z: t.z + r.origin.z };
    })),
  };
}
