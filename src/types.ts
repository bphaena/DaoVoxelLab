/**
 * Shared interfaces — LOCKED. Every module codes against these; do not change
 * signatures without the orchestrator. Type-only three.js imports keep this file
 * free of runtime side effects.
 */
import type { Vector3, Scene, PerspectiveCamera, WebGLRenderer, Object3D, Frustum } from 'three';
import type { VoxelWorld, VoxelRecord } from './voxel/VoxelWorld';
import type { BlockId } from './voxel/blocks';
import type { PlayerState } from './player/PlayerState';
import type { Tuning } from './tuning';
import type { Input } from './core/Input';
import type { AudioSystem } from './core/Audio';
import type { EventBus } from './core/Events';
import type { RegionManifest } from './voxel/RegionGenerator';
import type { WorldManifest } from './voxel/WorldGenerator';
import type { SocietyHud } from './societyTypes';
import type { GearHud } from './gearTypes';
import type { WorkbenchHud } from './workbenchTypes';
import type { OpenArt } from './combat/counterMath';
import type { MartialIntent } from './sim/techniques/intents';
import type { PropField } from './voxel/props/field';
import type { EntityUniforms } from './voxel/entities/material';
import type { Weight } from './combat/impact';
import type { BodyPose, Move } from './combat/anim';
import type { Durability } from './voxel/Durability';
import type { DoorField } from './voxel/doors/field';
import type { StampLog, VoxelSaveData, WorldFingerprint } from './voxel/VoxelSave';
import type { LooseProps } from './voxel/props/loose';
import type { ChipResult } from './voxel/blast';
import type { TechniqueSpec } from './sim/techniques';

export type { VoxelRecord, VoxelHit } from './voxel/VoxelWorld';
export type { Tuning } from './tuning';
export type { RegionManifest, RegionPlace } from './voxel/RegionGenerator';

// ============================================================================
// Math conventions
// ============================================================================

/**
 * Unit look direction from yaw/pitch.
 * yaw = 0 -> -Z, positive yaw turns left (CCW seen from above), pitch > 0 looks up.
 */
export function lookDirection(yaw: number, pitch: number, out: Vector3): Vector3 {
  const cp = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

/** Horizontal forward (-Z at yaw 0) and right (+X at yaw 0) unit vectors. */
export function flatForward(yaw: number, out: Vector3): Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}
export function flatRight(yaw: number, out: Vector3): Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

// ============================================================================
// Global mutable game state (read by HUD, written by owners noted below)
// ============================================================================

export const HOTBAR_SLOTS = [
  { key: '1', name: 'Weapon & Qi Shield', short: 'Weapon', hint: 'LMB strike · hold for a Heavy · 1 again to change weapon · X kick · RMB shield' },
  { key: '2', name: 'Qi Grappling Hook', short: 'Grapple', hint: 'LMB / E fire · Space cancel' },
  { key: '3', name: 'Flying Sword', short: 'Fly', hint: 'LMB / F toggle · Shift boost' },
  { key: '4', name: 'Qi Launcher', short: 'Launcher', hint: 'LMB fire · aim down to rocket-jump' },
  { key: '5', name: 'Repair Hammer', short: 'Hammer', hint: 'LMB / R repair ghost voxels' },
] as const;

export interface GameState {
  /** Seconds of simulated time. (main loop) */
  time: number;
  /** Active hotbar slot 0..4. (combat) */
  activeSlot: number;
  /** Per-slot cooldown remaining as 0..1 fraction (0 = ready). (combat) */
  slotCooldown: number[];
  /** Night mode on. (voxel/environment) */
  isNight: boolean;
  /** Feel Tuner drawer is open — gameplay input is suppressed. (ui) */
  tunerOpen: boolean;
  /** True when launched with ?shot=1 — hide click-to-play overlays etc. (main) */
  screenshotMode: boolean;
  /** Crosshair hints. */
  crosshair: {
    /** A grapple-able surface is under the crosshair within range. (player) */
    grappleInRange: boolean;
    /** Damaged prefab voxels are within hammer reach of the aim point. (combat) */
    hammerInRange: boolean;
    /** Set to ~0.15 when the player lands a hit; HUD decays it. (combat) */
    hitMarker: number;
  };
  /** Name + integrity (0..1) of the nearest damaged prefab, or null. (voxel) */
  nearestDamagedPrefab: { name: string; integrity: number } | null;
  /** Smoothed frames per second. (main loop) */
  fps: number;
  /** Last frame's CPU time in ms, smoothed. (main loop) */
  frameMs: number;
  /** A village panel (job board) owns the keyboard: gameplay input is suppressed. (village) */
  modal: boolean;
  /** A mouse-driven panel (conversation, Chief's Desk) is open: the pointer is free, the click-to-enter overlay stays away. */
  mousePanel: boolean;
  /** An "[E] ..." interaction prompt is showing: E must not fire the grapple. (village) */
  interactPrompt: boolean;
  /** Launched with ?perf=1: show the perf readout. (main) */
  perfMode: boolean;
  /**
   * The technique slots C / V / Q: taught yet? + cooldown remaining as 0..1 (0 = ready) + the name
   * of the technique in each slot ('' for an empty one). (village teaches, combat fires and names)
   */
  skills: { unlocked: boolean[]; cooldown: number[]; names: string[] };
  /** Seconds of hit-stop left: the main loop crawls while this is > 0. (combat) */
  hitStop: number;
  /** What the fighter has in hand, for the hotbar's first slot ("Fists", a weapon's name). (combat) */
  handWeapon: string;
  /** The launcher on the fourth slot, or '' with none equipped. (combat) */
  handLauncher: string;
  /** Seconds since the player last started a melee swing (99 when idle): foes read it to raise a block. (combat) */
  swingAge: number;
  /** The target the camera is locked on, or null. (combat) */
  lockTarget: CombatTarget | null;
}

// ============================================================================
// Module 1 — voxel system (src/voxel/*)
// ============================================================================

/** Inclusive voxel columns `x0..x1`, `z0..z1`: the ground one `resetTown` restores. */
export interface ResetArea {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** What this ground is called, for the banner ("Redstone Gorge"). */
  label?: string;
}

export interface Vec3i {
  x: number;
  y: number;
  z: number;
}

/**
 * What a prefab is, for the village: `structure` and `ground` are maintained by the
 * Builders (damage raises a build job); `wild` terrain (mountain, cave, far meadow) is
 * only repaired by the player's hammer.
 */
export type PrefabKind = 'structure' | 'ground' | 'wild';

export interface PrefabInfo {
  id: number;
  name: string;
  kind: PrefabKind;
  /** Inclusive voxel-space bounds of the blueprint. */
  min: Vec3i;
  max: Vec3i;
  /** Number of non-air voxels in the original blueprint. */
  totalVoxels: number;
  /** Blueprint voxels currently missing / different from the blueprint. */
  missingVoxels: number;
}

/** Pure-logic prefab blueprint registry (must work in Vitest — no three.js scene access). */
export interface IPrefabRegistry {
  readonly prefabs: readonly PrefabInfo[];
  /**
   * Snapshot the CURRENT world contents inside the inclusive bounds as a prefab's
   * original blueprint. Call after generating the building.
   */
  register(name: string, min: Vec3i, max: Vec3i, kind?: PrefabKind): PrefabInfo;
  /** Give up ownership of one voxel (resource nodes: ore, crops). No-op when unowned. */
  release(x: number, y: number, z: number): void;
  /** Restore up to `maxVoxels` missing voxels of ONE prefab, lowest first. */
  repairPrefab(
    prefabId: number,
    maxVoxels: number,
    avoid?: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number },
  ): VoxelRecord[];
  /** Missing voxel of the prefab nearest to the point, or null when it is intact. */
  nearestMissing(prefabId: number, x: number, y: number, z: number): Vec3i | null;
  /** 0..1 fraction of blueprint voxels currently intact. */
  integrity(prefabId: number): number;
  /** All missing blueprint voxels within `radius` of the world-space point. `id` = blueprint block. */
  missingNear(x: number, y: number, z: number, radius: number, limit?: number): VoxelRecord[];
  /**
   * Restore up to `maxVoxels` missing blueprint voxels within `radius` of the point,
   * nearest / lowest first (so buildings regrow from supported pieces). Skips voxels that
   * would overlap the optional `avoid` AABB (the player). Returns the voxels restored.
   */
  repairNear(
    x: number,
    y: number,
    z: number,
    radius: number,
    maxVoxels: number,
    avoid?: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number },
  ): VoxelRecord[];
  /** Restore every prefab to its blueprint. Returns number of voxels restored. */
  repairAll(): number;
  /** Prefab with missing voxels nearest to the point within maxDist, or null. */
  nearestDamaged(x: number, y: number, z: number, maxDist: number): PrefabInfo | null;
  /** Prefab that owns the voxel, or null. */
  prefabAt(x: number, y: number, z: number): PrefabInfo | null;
  /** Blueprint block id at a voxel (0 = Air when unowned). */
  blueprintAt(x: number, y: number, z: number): number;
}

export interface BurstOptions {
  position: Vector3;
  /** sRGB hex colour. */
  color: number;
  count: number;
  /** Initial speed (units/s); particles get random directions unless `direction` given. */
  speed: number;
  /** Lifetime seconds. */
  life: number;
  /** World-space size of each particle. */
  size: number;
  /** Gravity multiplier (0 = floaty embers/qi, 1 = dust falls). Default 0.3. */
  gravity?: number;
  /** Additive glowing particles (embers, qi sparks) vs. opaque dust. Default true. */
  glow?: boolean;
  /** Optional bias direction (unit) and cone spread 0..1 (1 = full sphere). */
  direction?: Vector3;
  spread?: number;
}

/** Shared particle / debris effects. Implemented by Module 1, used by everyone. */
export interface IEffects {
  /** Flying physical debris cubes (gravity + bounce off voxels) for carved voxels. */
  spawnDebris(voxels: readonly VoxelRecord[], origin: Vector3, force: number): void;
  /** Generic particle burst (dust, embers, qi sparks, repair pops). */
  burst(opts: BurstOptions): void;
  /** Brief point-light flash + expanding glow sphere (explosions, parries). */
  flash(position: Vector3, color: number, radius: number, duration: number): void;
  /** Expanding ground/air shock ring. */
  shockwave(position: Vector3, color: number, radius: number, duration: number): void;
  update(dt: number): void;
}

/** A standable feet cell and the way somebody standing on it looks (N is -Z, E is +X). */
export interface FacedCell extends Vec3i {
  facing: 'N' | 'E' | 'S' | 'W';
}

/**
 * The Cloud-Crane Mountain Dojo as the game reads it, in world space. Declared structurally: the
 * school-dojo pack's `placeDojo` fills `anchors` as they are, and so does the catalog fallback.
 */
export interface MountainDojoLandmark {
  /** Minimum x / z corner of the compound's footprint; `y` is its gate plaza's floor layer, read from the terrain. */
  origin: Vec3i;
  /** Quarter turns clockwise from above; 0 puts the gate on the south side. */
  rotation: 0 | 1 | 2 | 3;
  /** Every one is a free feet cell that can be walked to from the gate. */
  anchors: {
    /** Under the gate, looking up the steps. */
    gateEntry: FacedCell;
    /** The master's place on the dais. */
    masterSpot: FacedCell;
    discipleSpots: readonly [FacedCell, FacedCell, FacedCell, FacedCell];
    /** In front of each wooden dummy; `dummySpots[i]` goes with the prop tagged `dojo_dummy_<i>`. */
    dummySpots: readonly [FacedCell, FacedCell, FacedCell];
    /** In front of the prop tagged `technique_workbench`. */
    workbenchSpot: FacedCell;
    /** In front of the prop tagged `technique_stele`. */
    steleSpot: FacedCell;
    meditationSpot: FacedCell;
    /** The middle of the sparring ring. */
    sparringCenter: FacedCell;
  };
  /** The sparring ring: an inclusive box of feet-and-up cells, level and open to the sky. */
  ring: { min: Vec3i; max: Vec3i };
  /** The trail's feet cells in walking order: `trail[0]` on the Trade Road, the last one outside the gate. */
  trail: Vec3i[];
}

export interface TownLandmarks {
  /** The Mountain Dojo east of the ridge. Only the realm has one: the standalone region is too small for it. */
  mountainDojo?: MountainDojoLandmark;
  /** Player spawn (feet position) + facing yaw. */
  spawn: Vector3;
  spawnYaw: number;
  /** Centre of the central plaza (ground level, feet height). */
  plazaCenter: Vector3;
  /** Centre of the dojo training courtyard (ground level, feet height). */
  dojoCenter: Vector3;
  /** Half extents of the dojo courtyard out to the outer face of its walls (the masters' ring). */
  dojoHalf: { x: number; z: number };
  /** Feet positions where the three training masters stand / hover. */
  orbSpot: Vector3;
  fireMasterSpot: Vector3;
  skyMasterSpot: Vector3;
  /** A good elevated point (e.g. watchtower roof) for overview cameras. */
  overviewEye: Vector3;
  /** Feet position on a runnable rooftop. */
  rooftopSpot: Vector3;
  /** Name + centre of the main pavilion (demo destruction target). */
  mainPavilionCenter: Vector3;
}

export interface IVoxelSystem {
  readonly prefabs: IPrefabRegistry;
  readonly fx: IEffects;
  readonly landmarks: TownLandmarks;
  /**
   * Places, resource nodes, patrol route and the cave of the settlement the game embodies
   * (Emerald Hollow): the same object as `realm.home`.
   */
  readonly manifest: RegionManifest;
  /** The whole generated realm: every settlement, the Trade Road, the wilds. */
  readonly realm: WorldManifest;
  /**
   * The micro-prop furniture (same object as `manifest.props`). Props shatter only inside
   * `explode`; the hammer and the village builders restore them; `resetTown` restores all.
   */
  readonly props: PropField;
  /** Where the frame is drawn from (the camera; a debug camera in screenshots). */
  readonly viewPosition: Vector3;
  /** Pose the camera as the frame will be drawn, for screen-space UI that projects before the render. */
  aimView(): void;
  /** Remesh dirty chunks (budgeted), tick fx / lanterns / water / ghost voxels / day-night. */
  update(dt: number): void;
  /** Render the frame (owns tone mapping + any post-processing such as bloom). */
  render(): void;
  /** Call on window resize. */
  resize(width: number, height: number): void;
  /**
   * Instantly restore the generated state (all voxels, not just prefabs): of the whole world, or
   * with `area` of the chunks those voxel columns touch (one settlement).
   */
  resetTown(area?: ResetArea): void;
  /** Run `fn` after every `resetTown` (the village re-syncs crops, trees and bodies), with the chunk-aligned area that was restored (none = everything). */
  onReset(fn: (area?: ResetArea) => void): void;
  setNight(night: boolean): void;
  toggleDayNight(): void;
  /**
   * Explosion helper used by rockets/fireballs: damage the blocks in a sphere, carve those
   * that break, record prefab damage, spawn debris + dust/embers + flash. Returns the removed
   * voxels. `opts.power` is the source's `BLOCK_POWER` (default 200: breaches Medium blocks).
   */
  explode(position: Vector3, radius: number, opts?: { color?: number; debrisForce?: number; power?: number }): VoxelRecord[];
  /**
   * What is left of every damaged block (see `src/voxel/Durability.ts`). Data tier: it outlives
   * mesh streaming, and only a repair, a reset or the voxel itself changing removes an entry.
   */
  readonly durability: Durability;
  /** Every hinged door and how far each stands open (see `src/voxel/doors/field.ts`). */
  readonly doors: DoorField;
  /** The buildings commissioned since generation, in order: whoever stamps one on the sealed world records it here. */
  readonly stamps: StampLog;
  /** The voxel half of a save file: what differs from the generated world (see `src/voxel/VoxelSave.ts`). */
  exportSave(): VoxelSaveData;
  /** Why this voxel save cannot be loaded here, or null. */
  checkSave(data: unknown): string | null;
  /**
   * Make the world what the file says. `onReset` listeners are not told: the caller replaces the
   * sims too. Run `checkSave` first.
   */
  importSave(data: VoxelSaveData): void;
  /** Which generated world this is (a save from another is refused). */
  fingerprint(): WorldFingerprint;
  /** Loose props in motion: the stools, tables, crates and barrels a kick or a blast sends flying. Pure (no three.js). */
  readonly loose: LooseProps;
  /**
   * One melee blow of `power` (a `BLOCK_POWER` melee entry) on the voxel at integer coordinates.
   * Says what happened so the caller can spark; a block that breaks drops a few debris cubes.
   */
  chip(x: number, y: number, z: number, power: number): ChipResult;
  /** Force all pending chunk remeshes to finish now (screenshots / tests). */
  flushMeshes(): void;
  /**
   * The uniforms the world is drawn with (day / night, the lantern light volume): hand them to
   * `createEntityMaterial` or `lanternLit` and a figure stands in the same light as the street.
   */
  readonly entityUniforms: EntityUniforms;
  /**
   * For a figure's `Object3D.intersectsFrustum`: does the pass that culls by `frustum` need what
   * lies inside this sphere? In the sun's shadow pass only while a shadow thrown from the sphere
   * can land where the frame about to be drawn can see it (the rule the chunk columns cast by);
   * in any other pass, when the sphere touches the frustum.
   */
  figureInPass(frustum: Frustum, x: number, y: number, z: number, radius: number): boolean;
}

// ============================================================================
// Module 2 — player (src/player/*)
// ============================================================================

export interface AimRay {
  origin: Vector3;
  direction: Vector3;
}

/** The avatar's joints and own clothes, for whoever dresses it (the wardrobe's worn looks). */
export interface PlayerWardrobeSeam {
  /** Pivots at the neck, waist, shoulders and hips, and the feet-space body that carries them. */
  readonly hinges: { head: Object3D; waist: Object3D; armL: Object3D; armR: Object3D; legL: Object3D; legR: Object3D; lift: Object3D };
  /** Objects hung on the hinges: the avatar hides them with itself when the camera closes in. */
  readonly worn: Object3D[];
  /** Which of the avatar's own parts a worn look stands in for. */
  dress(on: { hat: boolean; back: boolean; robe: boolean }): void;
}

/**
 * The avatar's hands and the poses laid over its stride (`src/combat/anim`), for whoever arms it:
 * what is held is parented to a grip socket, and the arms are told how to carry it and what move to throw.
 */
export interface PlayerRigSeam {
  /** The grip sockets: fist at the origin, what is held points along -Z with its edge to -Y. */
  readonly gripR: Object3D;
  readonly gripL: Object3D;
  /**
   * How the arms hold what is in hand between moves (null: empty hands). `left`: the pose is for the
   * left arm too. `aim`: the right grip looks down the aim (a launcher). `offhand`: the held
   * model's off-hand socket, for a pose that grips with both hands.
   */
  carry(pose: BodyPose | null, how?: { left?: boolean; aim?: boolean; offhand?: Object3D | null }): void;
  /** Throw a move over `duration` seconds, from the normalised time `from`. */
  play(move: Move, duration: number, from?: number): void;
  /** Stand in `move` at normalised time `t` until told otherwise (a charge). Null lets go. */
  hold(move: Move | null, t?: number): void;
  /** The move being thrown and how far through it is (0..1), or null once it has ended. */
  playing(): { move: Move; t: number } | null;
}

export interface IPlayer {
  readonly state: PlayerState;
  /** Where worn looks are hung (cosmetic). */
  readonly wardrobe?: PlayerWardrobeSeam;
  /** The hands and the pose layer (absent on a player without a body, as in headless tests). */
  readonly rig?: PlayerRigSeam;
  /**
   * Root visual object of the player avatar. Contract: its position is the feet position
   * and its ONLY rotation is rotation.y = body facing yaw (avatar faces local -Z). Banking /
   * leaning is applied to inner child groups, so other modules may parent things here
   * (held weapon near local (0.38, 1.05, -0.35), shield sphere centred at local (0, 0.95, 0)).
   */
  readonly object: Object3D;
  /** Reads ctx.input, steps physics, updates camera + avatar visuals. */
  update(dt: number): void;
  /** Ray from the camera through the crosshair (what the player is aiming at). */
  getAimRay(): AimRay;
  /**
   * World point the crosshair is aiming at: first solid voxel hit along the aim ray
   * within maxDist, else the point at maxDist. Projectiles should fly from the
   * player's chest toward this point so shots land on the crosshair.
   */
  getAimPoint(maxDist: number, out?: Vector3): Vector3;
  /** Instant velocity change (rocket jump, knockback). Leaves ground state appropriately. */
  applyImpulse(impulse: Vector3): void;
  /** Deal damage (ignored while hurtTimer > 0). Handles hp, hurt flash, respawn at 0 hp. */
  damage(amount: number, from?: Vector3): void;
  heal(amount: number): void;
  /** Teleport feet to position, zero velocity, optionally set look angles. */
  teleport(position: Vector3, yaw?: number, pitch?: number): void;
  setLook(yaw: number, pitch: number): void;
  /** Turn the body to the look direction for a moment (an attack or cast that is not a mouse button). */
  faceLook(seconds?: number): void;
  /** Turn the body to a yaw of its own for a moment, whatever the camera looks at (a soft-aimed art). */
  faceYaw(yaw: number, seconds?: number): void;
  /** Fire the Qi grapple along the aim ray. Returns true if it latched. */
  fireGrapple(): boolean;
  releaseGrapple(): void;
  /** Toggle (or force) flying-sword mode. */
  toggleFlyingSword(force?: boolean): void;
  /** Camera shake impulse, 0..1. */
  addShake(amount: number): void;
  /** If the AABB is inside solid voxels (after repair / town reset), move up until free. */
  unstuck(): void;
  respawn(): void;
}

// ============================================================================
// Module 3 — combat (src/combat/*)
// ============================================================================

export type MasterKind = 'orb' | 'fire' | 'sky';

export interface IMaster {
  readonly kind: MasterKind;
  readonly name: string;
  readonly position: Vector3;
  hp: number;
  readonly maxHp: number;
  /** Immediately begin a telegraphed attack (debug / screenshots). */
  forceAttack(): void;
}

/** Who dealt a hit (crime attribution: only 'player' hits are ever a crime). */
export type DamageSource = 'player' | 'guard' | 'monster' | 'world';

export interface DamageInfo {
  crit?: boolean;
  /** World point the hit came from (knockback direction when no `impulse` is given). */
  from?: Vector3;
  /** Knockback velocity to add to the victim (voxels / second). */
  impulse?: Vector3;
  source?: DamageSource;
  /** How heavy the blow is: hit-stop, shake and the victim's reaction (default: from the damage). */
  weight?: Weight;
  /** Strain the blow loads onto the victim's guard (default: half the damage). */
  strain?: number;
  /** Goes through a block stance (kicks, class Heavies). */
  unblockable?: boolean;
  /** Which way the swing travels, -1 .. +1: turns the knock sideways. */
  side?: number;
  /**
   * Air juggle (a launch or a re-lift): `impulse.y` takes over the victim's vertical speed
   * instead of adding to it, and the victim hangs `hang` seconds at the top of the rise. Sent
   * only to a target that reports `airborne`.
   */
  air?: { hang: number };
}

/** Anything a slash, skill or projectile can hurt: masters, villagers, guards, monsters. */
export interface CombatTarget {
  /** Body centre (aim + hit point). */
  readonly position: Vector3;
  readonly hitRadius: number;
  readonly alive: boolean;
  /**
   * 'monster' targets are fair game for guards; 'villager' hits by the player are crimes;
   * 'caravan' is a cart, its animal and its crew on the road: they can be hit, and no guard or
   * villager ever goes for them.
   */
  readonly faction?: 'master' | 'villager' | 'monster' | 'caravan';
  /** Out to hurt the player right now: lock-on picks these before anyone peaceful. */
  readonly hostile?: boolean;
  /** What a lock-on plate calls it. */
  readonly label?: string;
  /** Health and Strain as the lock-on plate shows them (a gauge-less target has no Strain). */
  readonly hp?: number;
  readonly maxHp?: number;
  readonly strain?: number;
  readonly maxStrain?: number;
  /** Body yaw (yaw 0 faces -Z), for a blow in the back. */
  readonly yaw?: number;
  /**
   * Off the ground right now. Only a target that can be juggled reports it: the Stone Guardian,
   * the masters and anything that takes no knock leave it undefined and ignore a launch.
   */
  readonly airborne?: boolean;
  /**
   * The art this target has open right now (from the start of its telegraph until a moment after
   * it releases), or null. A technique that answers its intent and connects meanwhile is a
   * Counter Clash. A target without it cannot be Counter-Clashed.
   */
  openArt?: () => OpenArt | null;
  /** Cancel the open art (it deals no damage and no Strain) and stagger for `staggerSec`. */
  cancelArt?: (staggerSec: number) => void;
  takeDamage(amount: number, info?: DamageInfo): void;
}

export type ProjectileKindName = 'rocket' | 'wave' | 'fireball' | 'skyOrb' | 'orb';

/** What other modules need to fire a projectile (see combat/Projectiles.ts for the full system). */
export interface ProjectileSpec {
  kind: ProjectileKindName;
  /**
   * 'enemy' hits the player (shield / parry apply) and, when a monster threw it, any villager or
   * caravan in its way; 'player' hits every target; 'ally' (guards) hits monsters only.
   */
  team: 'player' | 'enemy' | 'ally';
  source?: CombatTarget | null;
  position: Vector3;
  velocity: Vector3;
  gravity?: number;
  radius: number;
  damage: number;
  craterRadius: number;
  /** Block power of the blast it carves with (a `BLOCK_POWER` entry's `power`; default: the voxel system's). */
  blockPower?: number;
  /** Blast reach on impact for shots that carve nothing (default: 1.6 x the crater radius). */
  splashRadius?: number;
  color: number;
  life: number;
  explodeOnExpire?: boolean;
  target?: Vector3;
  airburst?: boolean;
  flightTime?: number;
  /** Damage a GOLD-parried shot does when it lands back on its source (default 90). */
  reflectDamage?: number;
  /** Passes through targets (hits each once) instead of stopping at the first. */
  pierce?: boolean;
  /** Called once when the player GOLD-parries this shot. */
  onReflect?: () => void;
}

/** The fighter's weapons by item key ('dao:iron', 'qi_launcher_t2'); null = an empty slot. */
export interface CombatLoadout {
  primary: string | null;
  secondary: string | null;
  launcher: string | null;
  hand: 'primary' | 'secondary' | 'fists';
}

/** How a melee blow at the player lands. */
export interface StrikeOptions {
  /** A heavy (crimson) attack: the Qi Shield does not stop it. */
  unblockable?: boolean;
  /** Horizontal knock speed. */
  knock?: number;
  /** Upward part of the knock (default: 0.45 x the knock). */
  lift?: number;
  /** Default: 'medium', or 'heavy' when unblockable. */
  weight?: Weight;
  /** Strain loaded onto the player's guard (default: the damage). */
  strain?: number;
  /** What the art is: a technique that answers it, up when it lands, turns it into a Counter Clash. */
  intent?: MartialIntent;
}

export interface ICombat {
  readonly masters: readonly IMaster[];
  /** Live list of everything that can be hit. */
  readonly targets: readonly CombatTarget[];
  registerTarget(t: CombatTarget): void;
  unregisterTarget(t: CombatTarget): void;
  /** Fire a projectile through the shared pooled system (null when the pool is full). */
  spawnProjectile(spec: ProjectileSpec): unknown;
  /**
   * A melee blow aimed at the player. With the shield up it is blocked (or GOLD-parried inside the
   * parry window) and no damage lands: an absorbed blow loads Strain onto the guard instead, and a
   * full gauge is a Guard Break. Otherwise the player takes `damage`. `unblockable` skips the shield.
   */
  strikePlayer(damage: number, from: Vector3, opts?: StrikeOptions): 'hit' | 'block' | 'parry' | 'miss';
  /** Material multiplier of the weapon in hand (fists 1), applied to its own damage and to the Qi skills. */
  readonly swordMult: number;
  /** What the fighter carries and which weapon is out. */
  readonly loadout: Readonly<CombatLoadout>;
  /** Change any part of the loadout (the sim's loadout is pushed in through this). */
  setLoadout(next: Partial<CombatLoadout>): void;
  /** Draw the next weapon: Primary, Secondary, Fists (the `1` key on the weapon slot). */
  cycleHand(): void;
  /** Called when the player changes hand with the `1` key. */
  onHandChange: ((hand: CombatLoadout['hand']) => void) | null;
  /** Kick (the `X` key). Returns true if one started. */
  kick(): boolean;
  /** Throw the class Heavy of the weapon in hand (hold and release LMB). */
  heavy(): boolean;
  /** Toggle lock-on (MMB / `). Returns true if a target is now held. */
  lockOn(): boolean;
  /** Move a held lock to the next target right (+1) or left (-1), as the wheel does. */
  lockCycle(dir: 1 | -1): void;
  /** Stand the dojo's ranged masters down (sparring, lesson panel). */
  setMastersPassive(on: boolean): void;
  /** Cast the technique in slot 0 (C) / 1 (V) / 2 (Q) as if its key was pressed. */
  castSkill(index: number): boolean;
  /** Put compiled techniques in the three slots (null empties one). The hotbar names them from `GameState.skills.names`. */
  setTechniques(specs: readonly (TechniqueSpec | null)[]): void;
  /** Reads ctx.input (hotbar keys, LMB/RMB, scroll, R, G), ticks weapons, projectiles, masters. */
  update(dt: number): void;
  selectSlot(slot: number): void;
  /** Trigger the active slot's primary action (as if LMB pressed). */
  primaryFire(): void;
  /** Force the Qi shield on/off (as if RMB held). */
  setShield(on: boolean): void;
  /** G key: rebuild town + reset masters + heal player. */
  resetTown(): void;
}

// ============================================================================
// Module 5 — village (src/npc/*, driving the pure sim in src/sim/*)
// ============================================================================

/** One line of the job board the Chief / Needs Board offers. */
export interface VillageJobOption {
  /** Key to press ("1".."5"). */
  key: string;
  id: string;
  title: string;
  detail: string;
  pay: string;
  /** The village is short of this: bounty pay. */
  wanted: boolean;
  /** The job the player currently holds. */
  active: boolean;
  /** Extra tag after the title (e.g. "LEARNED"). */
  tag?: string;
  /** How the tag reads: gold (default), `dim` for a closed or locked row, `bad` for a failure, `good` for a success. */
  tone?: 'dim' | 'bad' | 'good';
  /** A second line under the pay (a contract's time left). */
  due?: string;
  /** The row the arrow keys are on (pages that are walked with ↑ ↓). */
  selected?: boolean;
}

/** One accepted contract on the HUD: its title and how long is left. */
export interface ContractLine {
  id: number;
  title: string;
  left: string;
  /** Under three hours left. */
  urgent: boolean;
}

/** Perf probe numbers (shown with ?perf=1, read by scripts/screenshots.cjs). */
export interface VillagePerf {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  simMs: number;
  pathMs: number;
  npcMs: number;
  villagers: number;
  pathQueue: number;
}

/** An alarm the player can answer: a raid on a building today, a road ambush later. */
export interface VillageAlert {
  kind: 'raid' | 'ambush';
  /** Display name of the target ("Harvest Barn"). */
  label: string;
  /** World position of the target: footprint centre, at its roofline. */
  x: number;
  y: number;
  z: number;
}

/** One marker on the HUD compass strip. `id` is stable for as long as the marker lives. */
export interface CompassMarker {
  id: string;
  kind: 'town' | 'alarm' | 'contract' | 'escort';
  label: string;
  x: number;
  z: number;
}

/** A floating name over a building: its display name and inclusive voxel bounds (roof included). */
export interface BuildingLabel {
  name: string;
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
  /** An open-air compound or a frame (a walled yard, a cave mouth): only its outer walls hide what is behind them. */
  open?: boolean;
  /** The settlement it belongs to: it shows only while that is the town the player is in or nearest to. */
  town?: number;
}

/** One tab of the Ledger: a settlement's books, the realm's caravans and books, or the town's chronicle. */
export interface LedgerTab {
  kind: 'books' | 'region' | 'chronicle';
  label: string;
  /** `books`: the settlement whose ledger this tab shows. */
  settlement?: number;
}

/** Everything the HUD needs from the village, rebuilt by the village module (the HUD only reads). */
export interface VillageHudState {
  /** The town the player is in (whose coin, law, wants and Ledger the HUD shows). */
  settlement: string;
  /** A named place under that town's law the player stands in (the Mountain Dojo): the plate shows it in the town's place. */
  place?: string | null;
  day: number;
  clock: string;
  /** Sim speed multiplier (1 = 2 sim-minutes per second). 0 = frozen. */
  speed: number;
  coin: number;
  /** Coins the treasury still owes the player. */
  owed: number;
  alarm: 'calm' | 'warned' | 'hostile';
  /** A raid (or, later, a road ambush) is under way: what it is, where it is headed and how far; else null. */
  alert: VillageAlert | null;
  /** Compass markers (towns, the active alarm, accepted contracts, escorted carts). The HUD only reads. */
  compass: CompassMarker[];
  /** Monster loot, sword tier, standing and martial level (plan §4.3). */
  gear: { ore: number; shards: number; cores: number; swordTier: number; standing: number; level: number; xp: number; xpNext: number };
  /** Chief's wants, most urgent first. */
  wants: { text: string; severity: number }[];
  /** "[E] Talk to Chief Wen" style prompt for whatever is in reach, or null. */
  prompt: { key: string; text: string; detail?: string } | null;
  board: {
    open: boolean; title: string; subtitle: string; options: VillageJobOption[]; footer: string;
    /** The pages of a board that has more than one (the Notice Board: Needs, Contracts, Sell), left to right. */
    tabs?: { label: string; active: boolean }[];
    /** Shown in place of the rows when a page has none. */
    empty?: string;
  };
  /** The contracts the player has accepted (three at most), soonest deadline first. */
  contracts?: ContractLine[];
  /** Tracker for the job the player holds, or null. */
  job: { title: string; lines: string[] } | null;
  ledgerOpen: boolean;
  /** Fresh snapshot while the Ledger is open (refreshed a few times a second), else the last one. */
  ledger: import('./sim/types').LedgerSnapshot | null;
  /** The Ledger's tabs, left to right; `SocietyHud.ledgerTab` indexes them. */
  ledgerTabs: LedgerTab[];
  /** The whole realm (every settlement's books, the caravans, the realm's own audit) while the Ledger is open. */
  realm: import('./sim/world/types').RealmSnapshot | null;
  perf: VillagePerf | null;
}

/** Result of a save or load: `reason` is the line to show ('' when the player just closed the file picker). */
export interface SaveResult {
  ok: boolean;
  reason: string;
}

/**
 * Save and load. A save is one JSON file the player keeps (`src/save/SaveGame.ts`): the realm's
 * sims and societies, what differs from the generated world, and where the player stands.
 */
export interface ISaveHost {
  /** Why the game cannot be saved or loaded right now (a spar, a duel, the watch, a raid), or null. */
  blocked(): string | null;
  /** The session as a save object (tests, tools). */
  compose(): unknown;
  /** Load a save file's text. A refused or failed file leaves the session as it was. */
  load(text: string): SaveResult;
  /** Download the session as `daovoxellab-day-N.json`. */
  exportFile(): SaveResult;
  /** Ask for a file and load it. */
  importFile(): Promise<SaveResult>;
}

export interface IVillageSystem {
  update(dt: number): void;
  /**
   * The ground G restores: the bounds of the settlement the player stands in, or out in the
   * wilds a patch around them (no settlement's sim hears of that).
   */
  resetBounds?(): ResetArea;
  /** Save and load (absent in a build without the realm). */
  readonly save?: ISaveHost;
  readonly hud: VillageHudState;
  /** The social layer's view models: conversation, speech bubbles, chronicle, the law, the Chief's Desk. */
  readonly society: SocietyHud;
  /** The Inventory's view model and its commands. */
  readonly gear?: GearHud;
  /** The Technique Rune Workbench's view model and its commands (absent in a realm without the Mountain Dojo). */
  readonly workbench?: WorkbenchHud;
  /** Debug / screenshot / test handle (sim, runtime, avatars). */
  readonly debug: Record<string, unknown>;
}

// ============================================================================
// Module 4 — UI (src/ui/*)
// ============================================================================

export interface IHud {
  update(dt: number): void;
  setTunerOpen(open: boolean): void;
  /** Floating world-space damage number (projected to screen by the HUD). */
  spawnDamageNumber(position: Vector3, amount: number, opts?: { crit?: boolean; color?: string }): void;
  /** Short centre-screen toast ("TOWN RESET", "GOLD PARRY!"). */
  toast(text: string, color?: string): void;
}

// ============================================================================
// Game context — the one object every module receives
// ============================================================================

export interface GameContext {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly world: VoxelWorld;
  readonly tuning: Tuning;
  readonly input: Input;
  readonly audio: AudioSystem;
  readonly events: EventBus;
  readonly game: GameState;
  /** Root element for HUD DOM (pointer-events: none; children opt in). */
  readonly uiRoot: HTMLElement;
  // Filled in by main.ts in creation order: voxel -> player -> combat -> hud.
  // A module's factory may only touch modules created BEFORE it; anything later
  // must be accessed lazily inside update() / callbacks.
  voxel: IVoxelSystem;
  player: IPlayer;
  combat: ICombat;
  /** The living village (created after combat, before the HUD). */
  village: IVillageSystem;
  hud: IHud;
}

/** Convenience aliases some modules like. */
export type { BlockId };
