/**
 * RedstoneGorge — the forge town at the east end of the Trade Road, turned into voxels. Pure.
 *
 * WHERE everything stands is the pure layout (`src/sim/layouts/redstoneGorge.ts`): this file
 * stamps each of its buildings from the prefab catalog on its rect at its rotation, paves the
 * streets the layout names, and dresses the place as a mining town: dark slate roofs, iron
 * trim, a curtain wall at the West Gate, smoke stacks behind the forges, slag heaps, ore carts
 * on a short rail, braziers and iron lantern posts, the Great Anvil in Anvil Square.
 *
 * The terrain stage has already cut the gorge: the layout's floor is dead flat at `GROUND_Y`
 * and the east head wall rises behind `REDSTONE_FACE_X`. Nothing here moves that floor.
 */
import { Vector3 } from 'three';
import {
  REDSTONE_FACE_X,
  REDSTONE_FLOOR,
  REDSTONE_FORGE_LANE,
  REDSTONE_HALL_WALK,
  REDSTONE_INN_WALK,
  REDSTONE_MAIN_STREET,
  REDSTONE_SQUARE,
  REDSTONE_TERRACE_LANE,
} from '../sim/layouts/redstoneGorge';
import type { BuildingSite, PlaceId, RectXZ, VillageLayout } from '../sim/layoutTypes';
import type { IPrefabRegistry, Vec3i } from '../types';
import { BlockId as B, SOLID, WALKABLE } from './blocks';
import { propProblem, type FurnishExtra, type FurnishRequest } from './Furnish';
import { getAnyPrefab } from './prefabs';
import type { PaletteThemeId } from './prefabs/palette';
import { getProp } from './props';
import { barrierCells, type PropField, type PropSeed } from './props/field';
import { propBounds, rotatedFootprint, type Bounds, type PropRotation } from './props/placement';
import { lanternsIn, type RegionPlace, type SettlementManifest, type SettlementSite } from './RegionGenerator';
import type { ResourceNodes } from './ResourceNodes';
import { buildSiegeYard, siegeYardRect, type SiegeYardSpec } from './SiegeYard';
import { Sculptor, groundTop, paveForecourt, stampCell, stampSite, type StampedSite } from './SiteTools';
import { FEET, GROUND_Y, hash } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

/** PropField tags of this town's jail bars, court desk and notice board (Emerald Hollow's are untagged by town). */
export const REDSTONE_TAGS = { bars: 'jail_bars@redstone', desk: 'magistrate_desk@redstone', board: 'notice_board@redstone' } as const;

/** Everything the site stage built, for the manifest and the furniture. */
export interface RedstoneBuild {
  layout: VillageLayout;
  /** Every stamped building, by its name. */
  stamped: Map<string, StampedSite>;
  /** The building of each sim place that has one. */
  byPlace: Map<PlaceId, StampedSite>;
  /** Buildings that are not a place of their own (the layout's `extras`). */
  extras: StampedSite[];
  forecourts: Map<string, RectXZ>;
  board: { stand: Vec3i; center: Vec3i };
  /** The two cells of the jail's gate, cleared for the bar props. */
  jailGate: Vec3i[];
  /** Footprints of every building: the Trade Road leaves them alone. */
  rects: RectXZ[];
  /** The Siege Yard's four target walls (see `REDSTONE_SIEGE_YARD`). */
  siegeYard: SettlementSite[];
}

const inRect = (r: RectXZ, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

/**
 * Redstone Gorge's Siege Yard. The Gorge has no dojo: its yard is on the open floor south of
 * the Watchtower & Jail, where the guards drill, with the gorge wall behind the targets.
 */
export const REDSTONE_SIEGE_YARD: SiegeYardSpec = {
  name: 'Gorge Siege Yard',
  x0: 596,
  z: 236,
  light: { block: B.WoodPlank, material: 'Plank' },
  medium: { block: B.Brick, material: 'Brick' },
};

/** The town's own materials for a catalog building: slate for thatch, iron for gilt, scree for lawn. */
const FORGE_TOWN: PaletteThemeId = 'redstone_slate';

/** Street paving: darker than Emerald Hollow's cobble. */
const pave = (x: number, z: number): B => {
  const h = hash(x, z, 61);
  return h < 0.8 ? B.CaveStone : h < 0.93 ? B.Stone : B.RedRockDark;
};

// ============================================================================ the site stage

export function buildRedstoneSite(world: VoxelWorld, prefabs: IPrefabRegistry, layout: VillageLayout): RedstoneBuild {
  const stamped = new Map<string, StampedSite>();
  const byPlace = new Map<PlaceId, StampedSite>();
  const extras: StampedSite[] = [];
  const rects: RectXZ[] = [];
  const floorFree = (x: number, z: number): boolean => groundTop(world, x, z) === GROUND_Y && world.getBlock(x, FEET, z) === B.Air && !prefabs.prefabAt(x, GROUND_Y, z);

  // ---------------------------------------------------------------- buildings, from the catalog
  for (const p of layout.places) {
    if (!p.prefab || !p.rect || !p.door) continue;
    const site: BuildingSite = { name: p.name, prefab: p.prefab, rect: p.rect, door: p.door, x: p.x, z: p.z, place: p.id };
    const s = stampSite(world, prefabs, site, GROUND_Y, FORGE_TOWN);
    stamped.set(p.name, s);
    byPlace.set(p.id, s);
    rects.push(p.rect);
  }
  for (const site of layout.extras ?? []) {
    const s = stampSite(world, prefabs, site, GROUND_Y, FORGE_TOWN);
    stamped.set(site.name, s);
    extras.push(s);
    rects.push(site.rect);
  }

  // ---------------------------------------------------------------- the Siege Yard (only where its ground is this town's open floor)
  let siegeYard: SettlementSite[] = [];
  {
    const r = siegeYardRect(REDSTONE_SIEGE_YARD);
    let free = true;
    for (let z = r.z0 - 4; z <= r.z1 && free; z++) for (let x = r.x0; x <= r.x1 && free; x++) if (!world.inBounds(x, FEET, z) || !floorFree(x, z)) free = false;
    if (free) {
      siegeYard = buildSiegeYard(world, prefabs, REDSTONE_SIEGE_YARD);
      rects.push(r);
    }
  }

  // ---------------------------------------------------------------- the mine: an adit through the head wall
  const mine = byPlace.get('mine');
  if (mine) {
    const d = mine.door;
    for (let x = REDSTONE_FACE_X; x < d.x; x++)
      for (let z = d.z - 1; z <= d.z + 1; z++) for (let y = FEET; y <= FEET + 3; y++) world.setBlock(x, y, z, B.Air);
  }
  const headframe = (): void => {
    if (!mine) return;
    const d = mine.door;
    const sc = new Sculptor(world, prefabs);
    const x = REDSTONE_FACE_X - 1;
    // Pit props: a timber set at the mouth, a lamp on each post.
    for (const z of [d.z - 2, d.z + 2]) {
      for (let y = FEET; y <= FEET + 4; y++) sc.set(x, y, z, B.WoodDark);
      sc.set(x - 1, FEET + 3, z, B.Lantern);
      sc.set(x - 1, FEET + 4, z, B.IronBlock);
    }
    for (let z = d.z - 3; z <= d.z + 3; z++) sc.set(x, FEET + 5, z, B.WoodDark);
    for (let z = d.z - 1; z <= d.z + 1; z++) sc.set(x, FEET + 6, z, B.WoodPlank);
    sc.register('Deep Vein Mine Headframe');
  };

  // ---------------------------------------------------------------- the ore face: a seam of grey ironstone at the foot of the head wall
  if (layout.veins.length > 0) {
    let z0 = Infinity, z1 = -Infinity;
    for (const v of layout.veins) {
      z0 = Math.min(z0, v.faceZ - 3);
      z1 = Math.max(z1, v.faceZ + 6);
    }
    for (let z = z0; z <= z1; z++)
      for (let x = REDSTONE_FACE_X; x <= REDSTONE_FACE_X + 1; x++) {
        const top = FEET + 3 + (hash(x, z, 69) < 0.45 ? 1 : 0) - (z - z0 < 2 || z1 - z < 2 ? 2 : 0);
        for (let y = FEET; y <= top; y++) {
          const id = world.getBlock(x, y, z);
          if ((id === B.RedRock || id === B.RedRockDark) && !prefabs.prefabAt(x, y, z)) world.setBlock(x, y, z, hash(x + y * 5, z, 70) < 0.55 ? B.CaveStone : B.Stone);
        }
      }
  }

  // ---------------------------------------------------------------- streets
  const paveRect = (name: string, r: RectXZ, top: (x: number, z: number) => B): void => {
    const sc = new Sculptor(world, prefabs);
    for (let z = r.z0; z <= r.z1; z++)
      for (let x = r.x0; x <= r.x1; x++) {
        if (!floorFree(x, z)) continue;
        sc.set(x, GROUND_Y, z, top(x, z));
        sc.claim(x, GROUND_Y - 1, z);
      }
    sc.register(name, 'ground');
  };
  const sq = REDSTONE_SQUARE;
  const sqx = (sq.x0 + sq.x1) / 2, sqz = (sq.z0 + sq.z1) / 2, sqr = (sq.x1 - sq.x0) / 2;
  paveRect('Anvil Square', sq, (x, z) => {
    const m = Math.max(Math.abs(x - sqx), Math.abs(z - sqz));
    if (m === sqr) return B.RedRockDark;
    if (m === sqr - 3) return B.Brick;
    return hash(x, z, 62) < 0.75 ? B.CaveStone : B.Stone;
  });
  // Main Street runs to the mouth of the adit.
  paveRect('Main Street', { ...REDSTONE_MAIN_STREET, x1: (mine?.door.x ?? REDSTONE_FACE_X) - 1 }, pave);
  headframe();
  paveRect('Forge Lane', REDSTONE_FORGE_LANE, pave);
  paveRect('Terrace Lane', REDSTONE_TERRACE_LANE, pave);
  paveRect('Hall Walk', REDSTONE_HALL_WALK, pave);
  paveRect('Inn Walk', REDSTONE_INN_WALK, pave);

  // A paved apron from every door to its street.
  const forecourts = new Map<string, RectXZ>();
  for (const s of stamped.values()) {
    if (s === mine) continue;
    const rect = paveForecourt(world, prefabs, s, pave, 10);
    if (rect) forecourts.set(s.site.name, rect);
  }

  // ---------------------------------------------------------------- the curtain wall at the West Gate
  const gate = byPlace.get('guardpost');
  if (gate) {
    const r = gate.site.rect;
    const wx = Math.round((r.x0 + r.x1) / 2) - 1;
    const wall = (name: string, from: number, step: number): void => {
      const sc = new Sculptor(world, prefabs);
      for (let z = from, n = 0; z > 2 && z < world.sizeZ - 2 && n < 160; z += step, n++) {
        // Stop where the wall has run into the cliff.
        if (groundTop(world, wx, z) >= FEET + 4 && groundTop(world, wx + 1, z) >= FEET + 4) break;
        for (let x = wx; x <= wx + 1; x++) {
          const top = groundTop(world, x, z);
          for (let y = top + 1; y <= FEET + 4; y++) {
            const h = hash(x + y * 3, z, 63);
            sc.set(x, y, z, y === FEET ? B.RedRockDark : y === FEET + 4 ? B.Stone : h < 0.55 ? B.CaveStone : h < 0.85 ? B.Stone : B.Cobble);
          }
        }
        // Merlons on the outer face, a buttress every eighth course.
        if (n % 2 === 0 && groundTop(world, wx, z) <= FEET + 4) sc.set(wx, FEET + 5, z, B.CaveStone);
        if (n % 8 === 4 && floorFree(wx - 1, z)) for (let y = FEET; y <= FEET + 2; y++) sc.set(wx - 1, y, z, y === FEET + 2 ? B.Stone : B.RedRockDark);
      }
      sc.register(name);
    };
    wall('West Wall, North Reach', r.z0 - 1, -1);
    wall('West Wall, South Reach', r.z1 + 1, 1);
  }

  // ---------------------------------------------------------------- Anvil Square: the Great Anvil and the notice board
  {
    const sc = new Sculptor(world, prefabs);
    const cx = Math.round(sqx), cz = sq.z0 + 6;
    // Plinth of two courses.
    sc.fill(cx - 3, FEET, cz - 2, cx + 3, FEET, cz + 2, B.CaveStone);
    sc.fill(cx - 2, FEET + 1, cz - 1, cx + 2, FEET + 1, cz + 1, B.RedRockDark);
    // The anvil: foot, waist, face and horn.
    sc.fill(cx - 1, FEET + 2, cz - 1, cx + 1, FEET + 2, cz + 1, B.IronBlock);
    sc.fill(cx - 1, FEET + 3, cz, cx + 1, FEET + 3, cz, B.IronBlock);
    sc.fill(cx - 2, FEET + 4, cz - 1, cx + 2, FEET + 5, cz + 1, B.IronBlock);
    sc.fill(cx + 3, FEET + 5, cz, cx + 4, FEET + 5, cz, B.IronBlock);
    sc.set(cx - 3, FEET + 5, cz, B.IronBlock);
    // Fire baskets on the plinth's corners.
    for (const [dx, dz] of [[-3, -2], [3, -2], [-3, 2], [3, 2]] as const) {
      sc.set(cx + dx, FEET + 1, cz + dz, B.IronBlock);
      sc.set(cx + dx, FEET + 2, cz + dz, B.OvenGlow);
    }
    sc.register('The Great Anvil');
  }
  const boardPlace = layout.places.find((p) => p.id === 'board')!;
  const board = { stand: { x: boardPlace.x, y: FEET, z: boardPlace.z + 1 }, center: { x: boardPlace.x, y: FEET + 2, z: boardPlace.z - 2 } };
  {
    // A roofed frame; the board itself is furniture and hangs in it.
    const sc = new Sculptor(world, prefabs);
    const x = boardPlace.x, z = boardPlace.z - 3;
    for (const dx of [-3, 3]) for (let y = FEET; y <= FEET + 3; y++) sc.set(x + dx, y, z, B.WoodDark);
    for (let dx = -4; dx <= 4; dx++) {
      sc.set(x + dx, FEET + 4, z, B.RoofSlate);
      sc.set(x + dx, FEET + 4, z + 1, B.RoofSlate);
      sc.set(x + dx, FEET + 4, z - 1, B.RoofSlate);
    }
    for (let dx = -3; dx <= 3; dx++) sc.set(x + dx, FEET + 5, z, B.RoofRidge);
    sc.set(x - 3, FEET + 3, z + 1, B.Lantern);
    sc.set(x + 3, FEET + 3, z + 1, B.Lantern);
    sc.register(boardPlace.name);
  }

  // ---------------------------------------------------------------- the terrace plots and the scrub
  if (layout.plots.length > 0) {
    const sc = new Sculptor(world, prefabs);
    for (const p of layout.plots) {
      for (let z = p.rect.z0 - 1; z <= p.rect.z1 + 1; z++)
        for (let x = p.rect.x0 - 1; x <= p.rect.x1 + 1; x++) {
          if (!floorFree(x, z)) continue;
          if (inRect(p.rect, x, z)) world.setBlock(x, GROUND_Y, z, B.TilledSoil);
          else sc.set(x, GROUND_Y, z, hash(x, z, 64) < 0.6 ? B.RedRockDark : B.Stone);
        }
      // A dry-stone retaining wall along the plot's east side: the step of the terrace.
      for (let z = p.rect.z0 - 1; z <= p.rect.z1 + 1; z++) {
        const x = p.rect.x1 + 2;
        if (!floorFree(x, z)) continue;
        sc.set(x, FEET, z, hash(x, z, 65) < 0.5 ? B.RedRock : B.RedRockDark);
        if (hash(x, z, 66) < 0.35) sc.set(x, FEET + 1, z, B.RedRock);
      }
    }
    sc.register('Terrace Walls');
  }
  // Scrub grows in pockets of soil.
  for (const t of layout.trees)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dz) === 2 && hash(t.x + dx, t.z + dz, 67) < 0.5) continue;
        if (floorFree(t.x + dx, t.z + dz)) world.setBlock(t.x + dx, GROUND_Y, t.z + dz, dx === 0 && dz === 0 ? B.Dirt : hash(t.x + dx, t.z + dz, 68) < 0.5 ? B.Dirt : B.Grass);
      }

  // ---------------------------------------------------------------- smoke stacks behind the forges and the bakery
  let stacks = 0;
  for (const s of stamped.values()) {
    const id = s.stamp.blueprint.id;
    if (id !== 'smithy_workshop' && id !== 'bakery_oven_house') continue;
    const r = s.site.rect;
    // Behind the building: the side opposite its door.
    const back = s.site.door === 'S' ? r.z0 - 2 : s.site.door === 'N' ? r.z1 + 1 : null;
    if (back === null) continue;
    const x0 = r.x1 - 4;
    let free = true;
    for (let z = back; z <= back + 1; z++) for (let x = x0; x <= x0 + 1; x++) if (!floorFree(x, z)) free = false;
    if (!free) continue;
    const sc = new Sculptor(world, prefabs);
    const height = id === 'smithy_workshop' ? 15 : 11;
    for (let k = 0; k < height; k++)
      for (let z = back; z <= back + 1; z++)
        for (let x = x0; x <= x0 + 1; x++) sc.set(x, FEET + k, z, k >= height - 2 ? B.CaveStone : k % 5 === 4 ? B.IronBlock : B.Brick);
    // A wider foot, and the glow of the flue at its mouth.
    for (let z = back - 1; z <= back + 2; z++) for (let x = x0 - 1; x <= x0 + 2; x++) if (floorFree(x, z)) sc.set(x, FEET, z, B.Brick);
    sc.set(x0, FEET + height, back, B.OvenGlow);
    sc.register(`${s.site.name} Smoke Stack`);
    stacks++;
  }
  void stacks;

  // ---------------------------------------------------------------- slag heaps
  const heaps: [number, number, number][] = [[652, 158, 71], [670, 160, 72], [694, 176, 73], [700, 202, 74], [690, 232, 75], [606, 160, 76]];
  heaps.forEach(([hx, hz, seed], n) => {
    const sc = new Sculptor(world, prefabs);
    const rad = 3 + Math.floor(hash(hx, hz, seed) * 2);
    for (let dz = -rad; dz <= rad; dz++)
      for (let dx = -rad; dx <= rad; dx++) {
        const x = hx + dx, z = hz + dz;
        const d = Math.hypot(dx, dz) + (hash(x, z, seed) - 0.5) * 1.6;
        const h = Math.round((1 - d / rad) * (rad - 0.5));
        if (h <= 0 || !floorFree(x, z)) continue;
        for (let k = 0; k < h; k++) {
          const r = hash(x + k * 7, z, seed + 1);
          sc.set(x, FEET + k, z, r < 0.5 ? B.CaveStone : r < 0.75 ? B.Stone : r < 0.92 ? B.RedRockDark : B.IronBlock);
        }
      }
    sc.register(`Slag Heap ${n + 1}`);
  });

  // ---------------------------------------------------------------- the ore rail and its carts
  {
    const z = REDSTONE_MAIN_STREET.z0 - 3, x0 = REDSTONE_FACE_X - 26, x1 = REDSTONE_FACE_X - 2;
    const sc = new Sculptor(world, prefabs);
    for (let x = x0; x <= x1; x++) {
      if (!floorFree(x, z - 1) || !floorFree(x, z) || !floorFree(x, z + 1)) continue;
      sc.set(x, GROUND_Y, z - 1, B.IronBlock);
      sc.set(x, GROUND_Y, z + 1, B.IronBlock);
      sc.set(x, GROUND_Y, z, x % 2 === 0 ? B.WoodDark : B.CaveStone);
    }
    sc.register('Ore Rail', 'ground');
    for (const [n, cx] of [x0 + 4, x0 + 13, x1 - 3].entries()) {
      const cart = new Sculptor(world, prefabs);
      for (let dx = -1; dx <= 1; dx++) {
        cart.set(cx + dx, FEET, z - 1, B.IronBlock);
        cart.set(cx + dx, FEET, z + 1, B.IronBlock);
        cart.set(cx + dx, FEET, z, B.WoodDark);
        // Heaped with ore-bearing rock.
        if (n !== 1 || dx === 0) cart.set(cx + dx, FEET + 1, z, hash(cx + dx, z, 77) < 0.5 ? B.RedRockDark : B.Stone);
      }
      cart.set(cx - 1, FEET + 1, z - 1, B.IronBlock);
      cart.set(cx + 1, FEET + 1, z + 1, B.IronBlock);
      cart.register(`Ore Cart ${n + 1}`);
    }
  }

  // ---------------------------------------------------------------- fire and iron: braziers and lantern posts
  {
    const brazier = (sc: Sculptor, x: number, z: number): void => {
      sc.set(x, FEET, z, B.RedRockDark);
      sc.set(x, FEET + 1, z, B.IronBlock);
      sc.set(x, FEET + 2, z, B.OvenGlow);
    };
    const post = (sc: Sculptor, x: number, z: number): void => {
      for (let y = FEET; y <= FEET + 2; y++) sc.set(x, y, z, B.IronBlock);
      sc.set(x, FEET + 3, z, B.Lantern);
      sc.set(x, FEET + 4, z, B.IronBlock);
    };
    const ms = REDSTONE_MAIN_STREET;
    const fires = new Sculptor(world, prefabs);
    let n = 0;
    for (let x = ms.x0 + 5; x <= ms.x1 - 8; x += 12, n++) {
      const z = n % 2 === 0 ? ms.z0 - 1 : ms.z1 + 1;
      if (inRect(sq, x, z) || !floorFree(x, z)) continue;
      if (n % 3 === 0) brazier(fires, x, z);
      else post(fires, x, z);
    }
    // The square's corners.
    for (const [x, z] of [[sq.x0, sq.z0], [sq.x1, sq.z0], [sq.x0, sq.z1], [sq.x1, sq.z1]] as const) if (world.getBlock(x, FEET, z) === B.Air) brazier(fires, x, z);
    fires.register('Main Street Fires');
    const lamps = new Sculptor(world, prefabs);
    for (const lane of [REDSTONE_FORGE_LANE, REDSTONE_TERRACE_LANE]) {
      let k = 0;
      for (let z = lane.z0 + 3; z <= lane.z1 - 2; z += 10, k++) {
        const x = k % 2 === 0 ? lane.x0 - 1 : lane.x1 + 1;
        if (floorFree(x, z)) post(lamps, x, z);
      }
    }
    lamps.register('Lane Lamp Posts');
  }

  // ---------------------------------------------------------------- the jail's gate becomes bars the hammer can mend
  const jailGate: Vec3i[] = [];
  const jail = byPlace.get('barracks');
  const gateBox = jail?.fixtures['cell-gate'];
  if (gateBox) {
    for (let z = gateBox.min.z; z <= gateBox.max.z; z++)
      for (let x = gateBox.min.x; x <= gateBox.max.x; x++) {
        for (let y = gateBox.min.y; y <= gateBox.max.y; y++) {
          prefabs.release(x, y, z);
          world.setBlock(x, y, z, B.Air);
        }
        jailGate.push({ x, y: gateBox.min.y, z });
      }
  }

  return { layout, stamped, byPlace, extras, forecourts, board, jailGate, rects, siegeYard };
}

// ============================================================================ furniture

/** Cells a walker can get to from `start` inside a box, stepping at most one voxel up or down. */
function walkCells(world: VoxelWorld, start: Vec3i, min: Vec3i, max: Vec3i, blocked: ReadonlySet<number>): Map<number, Vec3i> {
  const ok = (x: number, y: number, z: number): boolean =>
    x >= min.x && x <= max.x && z >= min.z && z <= max.z && y >= min.y && y <= max.y &&
    WALKABLE[world.getBlock(x, y - 1, z)] === 1 && SOLID[world.getBlock(x, y, z)] === 0 && SOLID[world.getBlock(x, y + 1, z)] === 0 &&
    !blocked.has(world.index(x, y, z)) && !blocked.has(world.index(x, y + 1, z));
  const seen = new Map<number, Vec3i>();
  if (!ok(start.x, start.y, start.z)) return seen;
  const queue: Vec3i[] = [start];
  seen.set(world.index(start.x, start.y, start.z), start);
  for (let q = 0; q < queue.length; q++) {
    const a = queue[q];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
      for (const dy of [0, 1, -1]) {
        const x = a.x + dx, y = a.y + dy, z = a.z + dz;
        if (!ok(x, y, z)) continue;
        const i = world.index(x, y, z);
        if (seen.has(i)) continue;
        const c = { x, y, z };
        seen.set(i, c);
        queue.push(c);
      }
  }
  return seen;
}

/** Furnishes one stamped building: each prop goes where it fits and leaves every spot reachable. */
export class RoomPlanner {
  readonly requests: FurnishRequest[] = [];
  readonly reservedCells: Vec3i[] = [];
  private reserved = new Set<number>();
  private blocked = new Set<number>();
  private boxes: Bounds[] = [];
  private must: Vec3i[] = [];
  private min: Vec3i;
  private max: Vec3i;

  constructor(
    private world: VoxelWorld,
    readonly s: StampedSite,
    private place: string | null,
  ) {
    this.min = { x: s.stamp.min.x - 1, y: s.stamp.min.y, z: s.stamp.min.z - 1 };
    this.max = { x: s.stamp.max.x + 1, y: s.stamp.max.y, z: s.stamp.max.z + 1 };
    const keep = [s.door, s.outside, ...Object.values(s.spots)];
    for (const c of keep) this.reserve(c);
    // The way in: two cells inside the door stay clear as well.
    const inward = { x: s.door.x - (s.outside.x - s.door.x), y: s.door.y, z: s.door.z - (s.outside.z - s.door.z) };
    this.reserve(inward);
    const base = this.reach();
    this.must = keep.filter((c) => base.has(world.index(c.x, c.y, c.z)));
  }

  private reserve(c: Vec3i): void {
    this.reservedCells.push(c);
    this.reserved.add(this.world.index(c.x, c.y, c.z));
    this.reserved.add(this.world.index(c.x, c.y + 1, c.z));
  }

  /** Cells reachable from the street with the furniture planned so far (plus `extra`). */
  reach(extra?: ReadonlySet<number>): Map<number, Vec3i> {
    let blocked: ReadonlySet<number> = this.blocked;
    if (extra) blocked = new Set([...this.blocked, ...extra]);
    return walkCells(this.world, this.s.outside, this.min, this.max, blocked);
  }

  /**
   * Stand `prop` as near `near` as it fits, against a wall when it can and facing into the
   * room. Returns false when the room has no place for it.
   */
  put(prop: string, near: Vec3i | undefined, o: { tag?: string; radius?: number; freestanding?: boolean } = {}): boolean {
    if (!near) return false;
    const { world } = this;
    const def = getProp(prop);
    const radius = o.radius ?? 4;
    const solid = (x: number, z: number): boolean => SOLID[world.getBlock(x, near.y, z)] === 1 || SOLID[world.getBlock(x, near.y + 1, z)] === 1;
    const options: { seed: PropSeed; score: number }[] = [];
    for (const rot of [0, 1, 2, 3] as PropRotation[]) {
      const foot = rotatedFootprint(def, rot);
      for (let z = near.z - radius; z <= near.z + radius; z++)
        for (let x = near.x - radius; x <= near.x + radius; x++) {
          const x1 = x + foot.w - 1, z1 = z + foot.d - 1;
          // The wall behind it: rot 0 faces south, 1 west, 2 north, 3 east.
          let behind = 0, span = 0;
          if (rot === 0 || rot === 2) for (let cx = x; cx <= x1; cx++, span++) behind += solid(cx, rot === 0 ? z - 1 : z1 + 1) ? 1 : 0;
          else for (let cz = z; cz <= z1; cz++, span++) behind += solid(rot === 1 ? x1 + 1 : x - 1, cz) ? 1 : 0;
          const walled = behind * 2 >= span;
          const d = Math.hypot((x + x1) / 2 - near.x, (z + z1) / 2 - near.z);
          const score = d + (o.freestanding ? (walled ? 1 : 0) : walled ? 0 : 3) + rot * 0.01;
          options.push({ seed: { propId: prop, x, y: near.y, z, rot, tag: o.tag ?? '', place: this.place }, score });
        }
    }
    options.sort((a, b) => a.score - b.score || a.seed.x - b.seed.x || a.seed.z - b.seed.z);
    for (const { seed } of options) {
      if (propProblem(world, seed, false, this.reserved, this.boxes) !== null) continue;
      // A prop that blocks nothing (a stool) still keeps off the cells people stand on.
      if (def.solid === false && this.reserved.has(world.index(seed.x, seed.y, seed.z))) continue;
      const cells = barrierCells(def, seed);
      const extra = new Set(cells.map((c) => world.index(c.x, c.y, c.z)));
      const reach = this.reach(extra);
      if (!this.must.every((c) => reach.has(world.index(c.x, c.y, c.z)))) continue;
      for (const i of extra) this.blocked.add(i);
      this.boxes.push(propBounds(def, seed));
      const req: FurnishRequest = { prop, at: [{ x: seed.x, y: seed.y, z: seed.z }], rot: seed.rot ?? 0, place: this.place, prefab: this.s.site.name };
      if (o.tag) req.tag = o.tag;
      this.requests.push(req);
      return true;
    }
    return false;
  }
}

/** What stands in each catalog building of the town: [prop, the spot it goes by, options]. */
const ROOM_PROPS: Record<string, readonly (readonly [string, string, { freestanding?: boolean; radius?: number }?])[]> = {
  magistrate_courtroom_yamen: [['treasury_chest', 'clerk'], ['scroll_bookshelf', 'clerk'], ['scroll_bookshelf', 'deliberation'], ['bonsai_stand', 'deliberation'], ['bonsai_stand', 'west guard']],
  grand_two_story_inn: [
    ['tavern_banquet_table', 'dining hall', { freestanding: true }], ['tea_table_set', 'stage', { freestanding: true }], ['tea_table_set', 'dining hall', { freestanding: true, radius: 6 }],
    ['wine_jar_rack', 'bar'], ['crate_and_barrel_stack', 'bar'], ['carved_bed', 'guest room 1'], ['carved_bed', 'guest room 2'], ['carved_bed', 'guest room 3'], ['privacy_screen', 'landing'],
    ['wooden_stool', 'dining hall', { freestanding: true }], ['wooden_stool', 'dining hall', { freestanding: true }], ['wooden_stool', 'stage', { freestanding: true }], ['storage_barrel', 'bar'],
  ],
  jail_barracks: [['weapon_rack', 'guard post'], ['carved_bed', 'bunk'], ['wooden_wardrobe', 'officer'], ['crate_and_barrel_stack', 'interrogation']],
  village_shrine: [['meditation_mat', 'steps', { freestanding: true }], ['bonsai_stand', 'altar']],
  courtyard_teahouse: [['tea_table_set', '*', { freestanding: true }], ['tea_table_set', '*', { freestanding: true, radius: 6 }], ['privacy_screen', '*'], ['bonsai_stand', '*'], ['wooden_stool', '*', { freestanding: true }], ['wooden_stool', '*', { freestanding: true }]],
  village_granary_v2: [['crate_and_barrel_stack', 'loading deck'], ['crate_and_barrel_stack', 'bins'], ['wooden_crate', 'loading deck'], ['storage_barrel', 'bins']],
  bakery_oven_house: [['bakery_bread_rack', 'bread counter'], ['steaming_hearth_pot', 'kneading table'], ['crate_and_barrel_stack', 'oven']],
  smithy_workshop: [['blacksmith_anvil', 'anvil', { freestanding: true, radius: 2 }], ['weapon_rack', 'trough'], ['crate_and_barrel_stack', 'forge'], ['wooden_crate', 'forge'], ['storage_barrel', 'trough']],
  village_gatehouse: [['weapon_rack', 'guard room'], ['crate_and_barrel_stack', 'stair foot']],
  peasant_cottage_rect: [['carved_bed', 'bed'], ['wooden_wardrobe', 'hearth']],
  carpenter_lumber_mill: [['crate_and_barrel_stack', 'drying shed'], ['weapon_rack', 'joiner']],
  woodland_cabin: [['carved_bed', 'bed'], ['wooden_wardrobe', 'table']],
  ascetic_mountain_cave: [['crate_and_barrel_stack', 'spring'], ['crate_and_barrel_stack', 'bed'], ['carved_bed', 'bed']],
  stable_cart_shed: [['crate_and_barrel_stack', 'cart bay'], ['crate_and_barrel_stack', 'aisle'], ['storage_barrel', 'cart bay']],
  market_stall_row: [['bakery_bread_rack', '*'], ['wine_jar_rack', '*'], ['crate_and_barrel_stack', '*'], ['wooden_crate', '*'], ['storage_barrel', '*']],
  pawnshop_bank: [['treasury_chest', 'teller'], ['scroll_bookshelf', 'clerk'], ['bonsai_stand', 'customer']],
  hot_spring_bathhouse: [['privacy_screen', '*'], ['privacy_screen', '*', { radius: 6 }], ['bonsai_stand', '*'], ['wooden_wardrobe', '*', { radius: 6 }]],
  lantern_shop: [['crate_and_barrel_stack', '*'], ['scroll_bookshelf', '*']],
  bandit_watchtower: [['weapon_rack', 'camp'], ['crate_and_barrel_stack', 'camp']],
};

/** The town's furniture, to hand to `furnish`. Also returns each building's planner, for its free cells. */
export function planRedstoneFurniture(world: VoxelWorld, build: RedstoneBuild): { extra: FurnishExtra; planners: Map<string, RoomPlanner> } {
  const reserved: Vec3i[] = [];
  const requests: FurnishRequest[] = [];
  const planners = new Map<string, RoomPlanner>();
  for (const s of build.stamped.values()) {
    const place = s.site.place ?? null;
    const plan = new RoomPlanner(world, s, place);
    planners.set(s.site.name, plan);
    const first = Object.values(s.spots)[0] ?? s.door;
    const id = s.stamp.blueprint.id;
    // The court's desk stands on the floor before the dais, between the magistrate and the dock.
    if (id === 'magistrate_courtroom_yamen') plan.put('magistrate_desk', stampCell(s.stamp, 13, 1, 6), { tag: REDSTONE_TAGS.desk, freestanding: true, radius: 2 });
    for (const [prop, spot, o] of ROOM_PROPS[id] ?? []) plan.put(prop, spot === '*' ? first : s.spots[spot], o);
    reserved.push(...plan.reservedCells);
    requests.push(...plan.requests);
  }
  // The jail's bars: one panel per gate cell, across the opening.
  const jail = build.byPlace.get('barracks');
  if (jail && build.jailGate.length > 0) {
    const alongX = build.jailGate.every((c) => c.z === build.jailGate[0].z);
    for (const c of build.jailGate) requests.push({ prop: 'iron_jail_bars_panel', at: [c], rot: alongX ? 0 : 1, tag: REDSTONE_TAGS.bars, place: 'barracks', prefab: jail.site.name });
  }
  // Out of doors: the notice in its frame, a stone lantern by the hall and the inn, the watch's dummy.
  const b = build.board;
  reserved.push(b.stand);
  const boardName = build.layout.places.find((p) => p.id === 'board')!.name;
  requests.push({ prop: 'notice_board_prop', at: [{ x: b.center.x - 1, y: FEET, z: b.center.z - 1 }, { x: b.center.x - 2, y: FEET, z: b.center.z - 1 }], tag: REDSTONE_TAGS.board, place: 'board', prefab: boardName });
  const beside = (x: number, z: number): Vec3i[] => [{ x, y: FEET, z }, { x: x + 1, y: FEET, z }, { x, y: FEET, z: z + 1 }, { x: x - 1, y: FEET, z }];
  const hw = REDSTONE_HALL_WALK, iw = REDSTONE_INN_WALK;
  for (const [x, z] of [[hw.x0 - 3, hw.z1], [hw.x1 + 2, hw.z1], [iw.x0 - 3, iw.z0], [iw.x1 + 2, iw.z0]] as const) requests.push({ prop: 'stone_garden_lantern', at: beside(x, z), place: null, prefab: null });
  const tower = build.stamped.get('Gorge Watchtower');
  if (tower) requests.push({ prop: 'training_dummy', at: beside(tower.site.rect.x1 + 3, tower.site.rect.z1 - 2), place: null, prefab: null });
  const barn = build.byPlace.get('barn');
  if (barn) requests.push({ prop: 'crate_and_barrel_stack', at: beside(barn.site.rect.x1 + 2, barn.site.rect.z1 - 2), place: null, prefab: null });
  // More to kick (M2), after everything above so the props before them keep their ids: three
  // floor jars and two stools by every wine rack, two crates by the notice board.
  for (const s of build.stamped.values()) {
    const rack = (ROOM_PROPS[s.stamp.blueprint.id] ?? []).find(([prop]) => prop === 'wine_jar_rack');
    const plan = planners.get(s.site.name);
    if (!rack || !plan) continue;
    const near = rack[1] === '*' ? Object.values(s.spots)[0] ?? s.door : s.spots[rack[1]];
    const before = plan.requests.length;
    for (let i = 0; i < 3; i++) plan.put('wine_jar', near, { radius: 5 });
    for (let i = 0; i < 2; i++) plan.put('wooden_stool', near, { freestanding: true, radius: 5 });
    requests.push(...plan.requests.slice(before));
  }
  for (const dx of [4, 5]) requests.push({ prop: 'wooden_crate', at: [{ x: b.center.x + dx, y: FEET, z: b.center.z - 1 }, { x: b.center.x - dx, y: FEET, z: b.center.z - 1 }], place: 'board', prefab: boardName });
  return { extra: { reserved, requests }, planners };
}

// ============================================================================ the manifest

/** Which of a blueprint's spots the place's people use, by catalog id. */
const ROLES: Record<string, { work?: string[]; seats?: string[]; beds?: string[]; stations?: Record<string, string> }> = {
  magistrate_courtroom_yamen: { work: ['magistrate', 'clerk'], seats: ['deliberation', 'witness'] },
  grand_two_story_inn: { work: ['bar', 'dining hall'], seats: ['dining hall', 'stage', 'balcony', 'landing'], beds: ['guest room 1', 'guest room 2', 'guest room 3'] },
  jail_barracks: { work: ['guard post', 'officer'], beds: ['bunk'] },
  village_shrine: { work: ['altar'], seats: ['steps'] },
  village_granary_v2: { work: ['tally desk', 'loading deck'] },
  bakery_oven_house: { work: ['oven', 'kneading table'], stations: { bake: 'oven' } },
  smithy_workshop: { work: ['anvil', 'forge'], stations: { forge: 'anvil', smelt: 'forge' } },
  village_gatehouse: { work: ['guard room', 'gateway', 'guard walk'] },
  peasant_cottage_rect: { work: ['hearth'], beds: ['bed'] },
  carpenter_lumber_mill: { work: ['saw bench', 'joiner'] },
  woodland_cabin: { work: ['table'], beds: ['bed'], seats: ['hearth'] },
};

/** What a worker at `stand` faces: the nearest piece of the room's own furniture, fire first. */
function lookFrom(world: VoxelWorld, stand: Vec3i): Vec3i {
  let best: Vec3i | null = null, bestScore = Infinity;
  for (let dy = 0; dy <= 1; dy++)
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0) continue;
        const id = world.getBlock(stand.x + dx, stand.y + dy, stand.z + dz);
        if (SOLID[id] !== 1) continue;
        const score = Math.hypot(dx, dz) + dy * 0.5 - (id === B.OvenGlow ? 2 : id === B.IronBlock ? 1 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = { x: stand.x + dx, y: stand.y + dy, z: stand.z + dz };
        }
      }
  return best ?? { x: stand.x, y: stand.y + 1, z: stand.z + 1 };
}

/** Nearest outdoor cell of the flat floor to (x, z): street level, open sky enough to stand. */
function streetCell(world: VoxelWorld, x: number, z: number, taken?: (x: number, z: number) => boolean): Vec3i {
  for (let r = 0; r <= 8; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = x + dx, cz = z + dz;
        if (taken?.(cx, cz)) continue;
        if (WALKABLE[world.getBlock(cx, GROUND_Y, cz)] === 1 && SOLID[world.getBlock(cx, FEET, cz)] === 0 && SOLID[world.getBlock(cx, FEET + 1, cz)] === 0 && world.getBlock(cx, FEET, cz) !== B.Water) return { x: cx, y: FEET, z: cz };
      }
  return { x, y: world.surfaceY(x, z), z };
}

/** Up to `count` cells of `cells`, spread out, ground floor and nearest `from` first. */
function spread(cells: Iterable<Vec3i>, from: Vec3i, count: number, skip: (c: Vec3i) => boolean): Vec3i[] {
  const list = [...cells].filter((c) => !skip(c));
  const d = (c: Vec3i): number => Math.hypot(c.x - from.x, c.z - from.z) + Math.abs(c.y - from.y) * 6;
  list.sort((a, b) => d(a) - d(b) || a.x - b.x || a.z - b.z || a.y - b.y);
  const out: Vec3i[] = [];
  for (const c of list) {
    if (out.length >= count) break;
    if (Math.hypot(c.x - from.x, c.z - from.z) < 2.5 && c.y === from.y) continue; // keep the doorway clear
    if (out.every((o) => Math.abs(o.x - c.x) + Math.abs(o.z - c.z) + Math.abs(o.y - c.y) * 3 >= 3)) out.push(c);
  }
  return out;
}

/** A stamped building as the manifest lists it. */
function siteEntry(world: VoxelWorld, s: StampedSite, forecourt?: RectXZ): SettlementSite {
  const site: SettlementSite = { name: s.site.name, blueprint: s.stamp.blueprint.id, rect: { ...s.site.rect }, arrive: streetCell(world, s.site.x, s.site.z), door: s.door, spots: s.spots };
  if (s.site.place) site.place = s.site.place;
  if (forecourt) site.forecourt = forecourt;
  return site;
}

/**
 * Redstone Gorge's manifest. Run after the node stage and `furnish` (the bar and desk props
 * exist, and `inside` cells are the ones the furniture left free).
 */
export function redstoneManifest(
  world: VoxelWorld,
  id: number,
  name: string,
  build: RedstoneBuild,
  planners: ReadonlyMap<string, RoomPlanner>,
  nodes: ResourceNodes,
  props: PropField,
): SettlementManifest {
  const { layout } = build;
  const inBuilding = (x: number, z: number): boolean => build.rects.some((r) => inRect(r, x, z));
  const street = (x: number, z: number): Vec3i => streetCell(world, x, z, inBuilding);
  const ring = (x: number, z: number, radius: number, count: number): Vec3i[] => {
    const out: Vec3i[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const c = street(Math.round(x + Math.cos(a) * radius), Math.round(z + Math.sin(a) * radius));
      if (!out.some((o) => o.x === c.x && o.z === c.z)) out.push(c);
    }
    return out;
  };

  const places = {} as Record<PlaceId, RegionPlace>;
  for (const p of layout.places) {
    const arrive = street(p.x, p.z);
    const place: RegionPlace = { id: p.id, name: p.name, arrive, inside: [], work: [] };
    const s = build.byPlace.get(p.id);
    if (s) {
      const bp = getAnyPrefab(s.stamp.blueprint.id);
      const open = new Set(bp.spots.filter((q) => q.access === 'open').map((q) => q.name));
      const reach = planners.get(s.site.name)!.reach();
      const reachable = (c: Vec3i | undefined): c is Vec3i => !!c && reach.has(world.index(c.x, c.y, c.z));
      const spot = (n: string): Vec3i | undefined => (open.has(n) && reachable(s.spots[n]) ? s.spots[n] : undefined);
      const named = (names: string[] | undefined): Vec3i[] => (names ?? []).map(spot).filter((c): c is Vec3i => !!c);
      const roles = ROLES[bp.id] ?? {};
      place.prefab = p.name;
      place.door = s.door;
      place.spots = s.spots;
      // Indoors only: the cells the furniture left free, never the forecourt.
      place.inside = spread(reach.values(), s.door, 8, (c) => !inRect(s.site.rect, c.x, c.z) || (c.x === s.door.x && c.z === s.door.z));
      place.work = named(roles.work);
      if (place.work.length === 0) place.work = [...bp.spots].filter((q) => open.has(q.name)).map((q) => s.spots[q.name]).filter(reachable).slice(0, 2);
      const seats = named(roles.seats), beds = named(roles.beds);
      if (seats.length) place.seats = seats;
      if (beds.length) place.beds = beds;
      if (roles.stations) {
        place.stations = {};
        for (const [action, n] of Object.entries(roles.stations)) {
          const stand = spot(n);
          if (stand) place.stations[action] = { stand, look: lookFrom(world, stand) };
        }
      }
      if (place.work[0]) place.look = lookFrom(world, place.work[0]);
    } else {
      place.inside = ring(p.x, p.z, p.id === 'plaza' ? 7 : 3, p.id === 'plaza' ? 10 : 6);
    }
    if (place.inside.length === 0) place.inside = [arrive];
    if (place.work.length === 0) place.work = [place.inside[0]];
    places[p.id] = place;
  }
  // The mine's workers stand at the ore faces; the gate's either side of the passage.
  places.mine.work = layout.veins.map((v) => street(v.x, v.z));
  const g = layout.gateRoad;
  const gateRect = build.byPlace.get('guardpost')?.site.rect;
  if (gateRect) places.gate.work = [street(gateRect.x1 + 2, g.z - 3), street(gateRect.x1 + 2, g.z + 3)];
  places.board.look = build.board.center;

  const hall = build.byPlace.get('hall'), jail = build.byPlace.get('barracks');
  const plaza = places.plaza.arrive;
  const b = layout.bounds;
  const hallRect = hall?.site.rect ?? REDSTONE_SQUARE;
  const sites = [...build.extras.map((s) => siteEntry(world, s, build.forecourts.get(s.site.name))), ...build.siegeYard];
  const gateFront = jail?.spots['interrogation'] ?? jail?.spots['guard post'];
  const cell = jail?.spots['prisoner'];
  return {
    id,
    name,
    layout,
    landmarks: {
      spawn: new Vector3((gateRect?.x1 ?? g.x) + 5.5, FEET, g.z + 0.5),
      spawnYaw: -Math.PI / 2,
      plazaCenter: new Vector3(plaza.x + 0.5, FEET, plaza.z + 0.5),
      overviewEye: new Vector3(b.x0 + 16, 50, REDSTONE_FLOOR.z1 + 20),
      mainPavilionCenter: new Vector3((hallRect.x0 + hallRect.x1) / 2 + 0.5, FEET + 6, (hallRect.z0 + hallRect.z1) / 2 + 0.5),
    },
    places,
    patrol: layout.patrol.map((p) => ({ name: p.name, cell: street(p.x, p.z) })),
    cave: null,
    nodes,
    board: build.board,
    chiefSpot: street(REDSTONE_HALL_WALK.x0 - 1, REDSTONE_HALL_WALK.z1 + 2),
    turnIn: places.barn.arrive,
    jail: {
      cell: cell ?? places.barracks.inside[0],
      // Just outside the bars.
      front: build.jailGate.length > 0 && cell ? frontOf(build.jailGate, cell) : gateFront ?? places.barracks.arrive,
      barIds: props.byTag(REDSTONE_TAGS.bars).map((p) => p.id),
      barTag: REDSTONE_TAGS.bars,
    },
    court: {
      bench: hall?.spots['magistrate'] ?? places.hall.arrive,
      dock: hall?.spots['accused'] ?? places.hall.arrive,
      deskId: props.byTag(REDSTONE_TAGS.desk)[0]?.id ?? -1,
    },
    sites,
    caravanYard: sites.find((s) => s.name === layout.caravanYard?.name) ?? null,
    lanterns: lanternsIn(world, layout.bounds),
    palette: FORGE_TOWN,
  };
}

/** The feet cell on the far side of the gate from the prisoner. */
function frontOf(gate: readonly Vec3i[], cell: Vec3i): Vec3i {
  const gx = gate.reduce((n, c) => n + c.x, 0) / gate.length, gz = gate.reduce((n, c) => n + c.z, 0) / gate.length;
  const alongX = gate.every((c) => c.z === gate[0].z);
  return alongX ? { x: Math.round(gx - 0.01), y: gate[0].y, z: gate[0].z + Math.sign(gz - cell.z) } : { x: gate[0].x + Math.sign(gx - cell.x), y: gate[0].y, z: Math.round(gz - 0.01) };
}
