/**
 * Sky-Breaker Dragon Spire: the blueprint, and everything gameplay needs to know about it. Pure.
 *
 *   const spire = stampSpire(world, spireOrigin(x, groundY, z), 0, 'crimson_sect');
 *   registerStamp(registry, world, spire.stamp);
 *   spire.breachSeals[0]  // the ceiling the dragon leaves the Vault through, as a world box
 *
 * Local positions are blueprint cells at rotation 0. `stampSpire` returns the same lists in world
 * voxels, turned with the building.
 */
import type { IPrefabRegistry, PrefabInfo, Vec3i } from '../../types';
import { EMISSIVE } from '../blocks';
import type { DoorAt, DoorSize, DoorStyle } from '../doors/doorways';
import { getProp } from '../props/catalog';
import type { PropSeed } from '../props/field';
import { rotatedFootprint, type PropRotation } from '../props/placement';
import { BlueprintBuilder, measureCost } from '../prefabs/builder';
import type { PaletteSource } from '../prefabs/palette';
import { localToWorld, registerStamp, stampBlueprint, type PlacedPrefab, type PrefabStamp } from '../prefabs/place';
import { socket, type FootprintId, type LocalCell, type PrefabBlueprint, type Rotation } from '../prefabs/schema';
import type { VoxelWorld } from '../VoxelWorld';
import { buildCrown } from './crown';
import { buildDragon } from './dragon';
import { buildTower, dressArchive, dressArmory, dressBastion, dressSkyGuard, dressTerrace } from './floors';
import { dropLoose } from './kit';
import { CROWN_Y, FLOOR_Y, GROUND, HALF, HEIGHT, MID, SEAL, SEAL_Y, SIZE } from './layout';
import { buildSeals } from './seals';
import { buildDescent, buildVault } from './vault';

export type SpireStage = 'vault' | 'gate_bastion' | 'armory_cloister' | 'jade_archive' | 'sky_guard_chamber' | 'crown';
export const SPIRE_STAGES: readonly SpireStage[] = ['vault', 'gate_bastion', 'armory_cloister', 'jade_archive', 'sky_guard_chamber', 'crown'];

/** Feet cells. */
export interface SpireAnchors {
  /** Middle of the porch's outer edge, on the terrace. */
  entrance: LocalCell;
  /** Where each of floors 1-4 musters its defenders: across the seal from where you come in. */
  floorSpawns: readonly [LocalCell, LocalCell, LocalCell, LocalCell];
  vaultBossSpot: LocalCell;
  /** The shaft's axis, at the Vault's floor. Every seal is centred over it. */
  breachShaftCenter: LocalCell;
  /** On the crown's own seal: gone once the shaft is open. */
  crownCenter: LocalCell;
  /** On the crown's deck beside the shaft, so spoils stay up top when the seal is gone. */
  lootFountainSpot: LocalCell;
}

/** Inclusive box of one breakable ceiling. `below` is the stage whose ceiling it is. */
export interface BreachSeal {
  id: string;
  below: SpireStage;
  above: SpireStage;
  min: LocalCell;
  max: LocalCell;
}

export interface SpireDoor {
  id: string;
  at: DoorAt;
  style: DoorStyle;
  size: DoorSize;
}

const at = (u: number, y: number, v: number): LocalCell => ({ x: MID + u, y, z: MID + v });

const ANCHORS: SpireAnchors = {
  entrance: at(0, GROUND + 1, MID),
  floorSpawns: [at(0, FLOOR_Y[0] + 1, -8), at(-7, FLOOR_Y[1] + 1, 0), at(0, FLOOR_Y[2] + 1, -8), at(8, FLOOR_Y[3] + 1, 0)],
  vaultBossSpot: at(0, 1, 0),
  breachShaftCenter: at(0, 1, 0),
  crownCenter: at(0, CROWN_Y + 1, 0),
  lootFountainSpot: at(0, CROWN_Y + 1, 8),
};

const SEALS: readonly BreachSeal[] = SEAL_Y.map((y, i) => ({
  id: `seal_${i + 1}`,
  below: SPIRE_STAGES[i],
  above: SPIRE_STAGES[i + 1],
  min: at(-SEAL, y, -SEAL),
  max: at(SEAL, y, SEAL),
}));

const door = (id: string, u: number, y: number, v: number, rot: DoorAt['rot'], style: DoorStyle): SpireDoor => ({ id, at: { ...at(u, y, v), rot }, style, size: '3x4' });
const DOORS: readonly SpireDoor[] = [
  door('front_gate', -1, FLOOR_Y[0] + 1, HALF[0], 0, 'fortress_iron_gate'),
  door('vault_gate', -17, FLOOR_Y[0] + 1, 11, 0, 'fortress_iron_gate'),
  door('south_balcony', -1, FLOOR_Y[3] + 1, HALF[3], 0, 'lacquer_pavilion_door'),
  door('east_balcony', HALF[3], FLOOR_Y[3] + 1, -1, 3, 'lacquer_pavilion_door'),
];

/** `u`, `v` is the min corner of the prop's turned footprint. */
const prop = (propId: string, u: number, y: number, v: number, rot: PropRotation = 0, variant?: string): PropSeed => ({ propId, ...at(u, y, v), rot, ...(variant ? { variant } : {}) });
const [F1, F2, F3, F4] = FLOOR_Y.map((y) => y + 1);
const PROPS: readonly PropSeed[] = [
  // ---- Vault
  prop('treasury_chest', 0, 1, -21, 0, 'open'), prop('treasury_chest', -1, 1, 20, 2), prop('treasury_chest', 20, 1, -1, 1),
  prop('treasury_chest', 14, 1, -17, 0), prop('treasury_chest', -15, 1, 16, 2, 'open'),
  prop('spirit_crystal_cluster', -14, 1, -18, 0), prop('spirit_crystal_cluster', 13, 1, 16, 2),
  // ---- Gate Bastion
  prop('weapon_rack', -11, F1, -18, 0), prop('weapon_rack', -4, F1, -18, 0),
  prop('crate_and_barrel_stack', 8, F1, 16, 2), prop('storage_barrel', -13, F1, 17), prop('storage_barrel', -12, F1, 17), prop('wooden_crate', -13, F1, 16),
  prop('storage_barrel', 11, F1, 17), prop('wooden_stool', -6, F1, 16), prop('small_table', -8, F1, 16),
  // ---- Armory Cloister
  prop('weapon_rack', -15, F2, -13, 3), prop('training_dummy', -14, F2, 10, 3), prop('blacksmith_anvil', -13, F2, -1, 3),
  prop('weapon_rack', -4, F2, -11, 0), prop('weapon_rack', 1, F2, -11, 0), prop('wooden_crate', -16, F2, 16), prop('wooden_crate', -15, F2, 16),
  // ---- Jade Archive
  prop('scroll_bookshelf', 11, F3, -8, 1), prop('scroll_bookshelf', 11, F3, -4, 1), prop('tea_table_set', -2, F3, -13, 0),
  prop('meditation_mat', -1, F3, 7, 2), prop('bonsai_stand', 5, F3, 9, 0), prop('bonsai_stand', -6, F3, 9, 0),
  // ---- Sky-Guard Chamber
  prop('imperial_throne', -2, F4, -10, 0), prop('weapon_rack', 10, F4, 12, 2), prop('meditation_mat', 7, F4, -4, 1), prop('meditation_mat', 7, F4, 2, 1),
];

// ============================================================================ blueprint

export interface SpireDefinition {
  /** Ready for `stampBlueprint`. Not in the catalog: its plot is bigger than any `FOOTPRINTS` entry. */
  blueprint: PrefabBlueprint;
  anchors: SpireAnchors;
  breachSeals: readonly BreachSeal[];
  doorPlacements: readonly SpireDoor[];
  propPlacements: readonly PropSeed[];
  /** Blocks that shine (emissive >= 1) per stage: between its floor layer and the next, eaves and dragon included. */
  glowCounts: Readonly<Record<SpireStage, number>>;
}

/** The stage a blueprint height belongs to. A floor layer counts with the room above it. */
export function stageAt(y: number): SpireStage {
  let i = 0;
  while (i < SEAL_Y.length && y >= SEAL_Y[i]) i++;
  return SPIRE_STAGES[i];
}

function author(): SpireDefinition {
  const b = new BlueprintBuilder(SIZE, HEIGHT, SIZE);
  buildVault(b);
  buildTower(b);
  buildDescent(b);
  dressTerrace(b);
  dressBastion(b);
  dressArmory(b);
  dressArchive(b);
  dressSkyGuard(b);
  buildCrown(b);
  buildSeals(b);
  buildDragon(b);
  dropLoose(b);
  b.sealVoids();

  b.spot('entrance', ANCHORS.entrance.x, ANCHORS.entrance.y, ANCHORS.entrance.z);
  ANCHORS.floorSpawns.forEach((c, i) => b.spot(`floor ${i + 1}`, c.x, c.y, c.z));
  b.spot('dragon', ANCHORS.vaultBossSpot.x, ANCHORS.vaultBossSpot.y, ANCHORS.vaultBossSpot.z);
  b.spot('crown', ANCHORS.crownCenter.x, ANCHORS.crownCenter.y, ANCHORS.crownCenter.z);
  b.spot('loot fountain', ANCHORS.lootFountainSpot.x, ANCHORS.lootFountainSpot.y, ANCHORS.lootFountainSpot.z);
  for (const s of SEALS) b.fixture(s.id, s.min, s.max);

  const glowCounts = Object.fromEntries(SPIRE_STAGES.map((s) => [s, 0])) as Record<SpireStage, number>;
  b.grid.forEach((_x, y, _z, c) => {
    if (c < EMISSIVE.length && EMISSIVE[c] >= 1) glowCounts[stageAt(y)]++;
  });
  return {
    blueprint: {
      id: 'sky_breaker_dragon_spire',
      name: 'Sky-Breaker Dragon Spire',
      // A plot of its own. The shared table stops at 31 x 31, and under this name `swapBlueprint`
      // refuses to put any catalog building on the spire's 49 x 49 plot (or the spire on theirs).
      footprint: 'SPIRE' as string as FootprintId,
      dims: { x: SIZE, y: HEIGHT, z: SIZE },
      placement: 'surface',
      category: 'sect',
      sockets: [socket('S', MID, 'arch', GROUND + 1)],
      materialCost: measureCost(b.grid),
      spots: b.spots,
      fixtures: b.fixtures,
      swappableWith: [],
      grid: b.grid,
    },
    anchors: ANCHORS,
    breachSeals: SEALS,
    doorPlacements: DOORS,
    propPlacements: PROPS,
    glowCounts,
  };
}

let built: SpireDefinition | null = null;
/** The spire, authored once on first use. */
export function getSpire(): SpireDefinition {
  return (built ??= author());
}

// ============================================================================ placing it

/** World origin that puts the spire's axis at (x, z) and its terrace flush with the ground layer `groundY`. */
export function spireOrigin(x: number, groundY: number, z: number): Vec3i {
  return { x: x - MID, y: groundY - GROUND, z: z - MID };
}

export interface StampedSpire {
  stamp: PrefabStamp;
  /** All in world voxels. */
  anchors: SpireAnchors;
  breachSeals: readonly BreachSeal[];
  doorPlacements: readonly SpireDoor[];
  propPlacements: readonly PropSeed[];
  glowCounts: SpireDefinition['glowCounts'];
}

/**
 * Write the spire. `origin` is the min corner of the plot at the VAULT's floor layer, so the ground
 * must lie `GROUND` (14) higher: `spireOrigin` does the sum. Doors and props are returned, not placed.
 */
export function stampSpire(world: VoxelWorld, origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): StampedSpire {
  const def = getSpire();
  const stamp = stampBlueprint(world, def.blueprint, origin, rotation, palette === undefined ? {} : { remap: palette });
  return { stamp, ...spireInWorld(stamp), glowCounts: def.glowCounts };
}

/** Anchors, seals, doors and props of a spire standing at a placement. */
export function spireInWorld(p: PlacedPrefab): Omit<StampedSpire, 'stamp' | 'glowCounts'> {
  const def = getSpire();
  const w = (c: LocalCell): Vec3i => localToWorld(p, c.x, c.y, c.z);
  /** Min / max corners of a turned box. */
  const box = (a: LocalCell, c: LocalCell): { min: Vec3i; max: Vec3i } => {
    const q = w(a), r = w(c);
    return {
      min: { x: Math.min(q.x, r.x), y: Math.min(q.y, r.y), z: Math.min(q.z, r.z) },
      max: { x: Math.max(q.x, r.x), y: Math.max(q.y, r.y), z: Math.max(q.z, r.z) },
    };
  };
  const turn = (r: number): Rotation => ((r + p.rotation) % 4) as Rotation;
  const a = def.anchors;
  return {
    anchors: {
      entrance: w(a.entrance),
      floorSpawns: [w(a.floorSpawns[0]), w(a.floorSpawns[1]), w(a.floorSpawns[2]), w(a.floorSpawns[3])],
      vaultBossSpot: w(a.vaultBossSpot),
      breachShaftCenter: w(a.breachShaftCenter),
      crownCenter: w(a.crownCenter),
      lootFountainSpot: w(a.lootFountainSpot),
    },
    breachSeals: def.breachSeals.map((s) => ({ ...s, ...box(s.min, s.max) })),
    doorPlacements: def.doorPlacements.map((d) => {
      const across = d.at.rot % 2 === 1;
      const { min } = box(d.at, { x: d.at.x + (across ? 0 : 2), y: d.at.y, z: d.at.z + (across ? 2 : 0) });
      return { ...d, at: { ...min, rot: turn(d.at.rot) } };
    }),
    propPlacements: def.propPlacements.map((s) => {
      const f = rotatedFootprint(getProp(s.propId), s.rot);
      const { min } = box(s, { x: s.x + f.w - 1, y: s.y, z: s.z + f.d - 1 });
      return { ...s, ...min, rot: turn(s.rot ?? 0) };
    }),
  };
}

/** One repairable prefab, seals included. */
export function registerSpire(registry: IPrefabRegistry, world: VoxelWorld, spire: StampedSpire, name?: string): PrefabInfo {
  return registerStamp(registry, world, spire.stamp, name);
}

/** Cells of a seal, for whoever breaks it. */
export function sealCells(s: BreachSeal): Vec3i[] {
  const out: Vec3i[] = [];
  for (let y = s.min.y; y <= s.max.y; y++) for (let z = s.min.z; z <= s.max.z; z++) for (let x = s.min.x; x <= s.max.x; x++) out.push({ x, y, z });
  return out;
}
