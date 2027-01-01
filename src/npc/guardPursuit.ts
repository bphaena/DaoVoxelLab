/**
 * guardPursuit — how a fighting guard keeps on his target's heels. Headless (VoxelWorld, NpcBody
 * and the pure GuardBrain only), so the whole chase runs in Vitest exactly as it does in play.
 *
 * `chaseStep` is one frame of pursuit: it senses, steps the brain, steers the body toward the
 * target (re-aiming twice a second), and performs the qinggong leap the brain asks for. `Guards.ts`
 * adds the spear, the bolt, the voice and the effects on top of the intent it returns.
 *
 * Why a guard used to stall on a roof: he only leapt at a target ABOVE him. A target on the next
 * roof (level) or down in the street (below, past a drop no body can walk) left him pathing to a
 * place his feet cannot reach. Now "no way to walk there" (`blocked`) is itself a reason to leap.
 */
import type { VoxelWorld } from '../voxel/VoxelWorld';
import { strafePoint } from './fightCraft';
import { GUARD, type GuardBrain, type GuardIntent, type GuardMode, type GuardSense } from './GuardBrain';
import type { NpcBody } from './NpcBody';
import { isStandable, nearestStandable, type Cell } from './Pathfinder';

/** A walk this much longer than the straight line (plus 1.2 x the distance) counts as "no way". */
const DETOUR_LIMIT = 14;
const REPATH_SECONDS = 0.5;

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Per-guard pursuit memory. */
export interface PursuitState {
  repath: number;
  /** Where the guard leapt to this frame (null: no leap). Read it for effects, then leave it. */
  leapTo: Cell | null;
  /** Length of that leap's arc in seconds. */
  leapSeconds: number;
  /** Leaps made since the chase began (debug / tests). */
  leaps: number;
  /** The last strafe step had nowhere to go: the brain hears of it next frame and turns round. */
  strafeFail: boolean;
}

export function createPursuit(): PursuitState {
  return { repath: 0, leapTo: null, leapSeconds: 0, leaps: 0, strafeFail: false };
}

const STRAFE_REPATH = 0.3;
const strafeTo = { x: 0, z: 0 };

/**
 * The cell one strafe step from `p` around `target` leads to, or null when a wall, a drop or a
 * ledge is in the way (the "wall probe" that flips the side).
 */
export function strafeCell(world: VoxelWorld, p: Point, target: Point, side: number, radial: number): Cell | null {
  const g = strafePoint(p.x, p.z, target.x, target.z, side, radial, strafeTo);
  if (world.isSolidAt(g.x, p.y + 1.1, g.z) || world.isSolidAt((g.x + p.x) / 2, p.y + 1.1, (g.z + p.z) / 2)) return null;
  const c = nearestStandable(world, Math.floor(g.x), Math.floor(p.y + 0.01), Math.floor(g.z), 1);
  if (!c || Math.abs(c.y - p.y) > 1.05 || Math.hypot(c.x + 0.5 - g.x, c.z + 0.5 - g.z) > 1.2) return null;
  return c;
}

export interface ChaseOptions {
  mode: GuardMode;
  dt: number;
  /** The target is flying / hovering: nothing to land on. */
  airborne: boolean;
  /** Spreads several guards around one target (any stable number per guard). */
  slot: number;
  /** Where the other guards in the fight stand: a leap never lands on one of them. */
  avoid?: readonly Point[];
  /** Divides the walk speed (the village clock's speed-up), so a sprint is the same in real time. */
  speedDiv?: number;
  /** Last resort for a goal cell when nothing near the target is standable. */
  ground?: (x: number, z: number) => Cell;
}

/** Highest standable cell in a column at or below `top`. */
function topStandable(world: VoxelWorld, x: number, z: number, top: number): Cell | null {
  for (let y = Math.min(world.sizeY - 2, top); y >= 1; y--) if (isStandable(world, x, y, z)) return { x, y, z };
  return null;
}

/** How far short of the target a leap lands (voxels): inside thrust reach, outside its boots. */
const LAND_SHORT = 1.8;
/** Two guards never choose landing spots closer together than this. */
const LAND_APART = 1.3;

/**
 * Where a leap from `from` at `target` lands. In reach: the standable cell at the target's own
 * level (its roof, its street). Out of reach: as far toward it as one leap goes, onto whatever
 * is there - the next roof along, or the street - provided that is a real gain. Null when there
 * is nowhere to land.
 */
export function leapCell(
  world: VoxelWorld, from: Point, target: Point, reach: number = GUARD.leapHorizontal, slot = 0, avoid?: readonly Point[],
): Cell | null {
  const dx = target.x - from.x, dz = target.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d <= reach) {
    // Land a spear's length short of the target, facing it - not on its head, and not on a
    // comrade's: each guard comes down on his own side (`slot`), and never where one stands.
    const turn = Math.sin(slot * 2.1) * 0.9;
    let fallback: Cell | null = null;
    const tries: [number, number][] = d > LAND_SHORT + 1 ? [[LAND_SHORT, turn], [LAND_SHORT, -turn], [LAND_SHORT, 0], [LAND_SHORT + 1, turn * 1.6], [0, 0]] : [[0, 0]];
    for (const [short, ang] of tries) {
      const ux = dx / d, uz = dz / d, cs = Math.cos(ang), sn = Math.sin(ang);
      const tx = target.x - (ux * cs - uz * sn) * short, tz = target.z - (ux * sn + uz * cs) * short;
      const c = nearestStandable(world, Math.floor(tx), Math.floor(target.y + 0.01), Math.floor(tz), short ? 1 : 3);
      if (!c || Math.abs(c.y - target.y) >= (short ? 1.1 : 2.5) || c.y - from.y > GUARD.leapUp) continue;
      if (Math.hypot(c.x + 0.5 - from.x, c.z + 0.5 - from.z) < 1.5 && Math.abs(c.y - from.y) < 1) continue;
      fallback ??= c;
      if (avoid?.some((a) => Math.hypot(a.x - (c.x + 0.5), a.z - (c.z + 0.5)) < LAND_APART && Math.abs(a.y - c.y) < 2)) continue;
      return c;
    }
    return fallback;
  }
  const top = Math.ceil(Math.max(from.y, target.y)) + 6;
  for (const f of [0.95, 0.8, 0.65]) {
    const x = Math.floor(from.x + (dx / d) * reach * f), z = Math.floor(from.z + (dz / d) * reach * f);
    let c = topStandable(world, x, z, top);
    for (let r = 1; r <= 2 && !c; r++)
      for (let oz = -r; oz <= r && !c; oz++)
        for (let ox = -r; ox <= r && !c; ox++) if (Math.max(Math.abs(ox), Math.abs(oz)) === r) c = topStandable(world, x + ox, z + oz, top);
    if (!c || c.y - from.y > GUARD.leapUp) continue;
    if (Math.hypot(target.x - (c.x + 0.5), target.z - (c.z + 0.5)) <= d - 4) return c;
  }
  return null;
}

/** Arc time of a leap: a short hop is quick, a long roof-to-roof bound hangs in the air a moment. */
export function leapSeconds(from: Point, to: Cell): number {
  const d = Math.hypot(to.x + 0.5 - from.x, to.z + 0.5 - from.z) + Math.abs(to.y - from.y) * 0.5;
  return Math.min(0.85, 0.4 + Math.max(0, d - 4) * 0.03);
}

/** Fill `s` with what the guard can tell about its target this frame. */
export function senseChase(world: VoxelWorld, body: NpcBody, target: Point, o: ChaseOptions, s: GuardSense): GuardSense {
  const p = body.position;
  s.dt = o.dt;
  s.mode = o.mode;
  s.dist = Math.hypot(target.x - p.x, target.z - p.z);
  s.dy = target.y - p.y;
  s.visible = world.lineOfSight(p.x, p.y + 1.5, p.z, target.x, target.y + 1, target.z);
  s.onGround = body.onGround;
  s.airborne = o.airborne;
  s.midLeap = body.hopping;
  s.blocked = body.planState === 'unreachable'
    || (body.planState === 'reachable' && body.planDetour > DETOUR_LIMIT + s.dist * 1.2);
  return s;
}

/**
 * One frame of pursuit. Mutates the body (goal, facing, speed, the leap itself) and `st`;
 * returns the brain's intent so the caller can strike, shoot and draw.
 */
export function chaseStep(
  world: VoxelWorld, body: NpcBody, brain: GuardBrain, st: PursuitState, target: Point, o: ChaseOptions, s: GuardSense,
): GuardIntent {
  const p = body.position;
  st.repath -= o.dt;
  st.leapTo = null;
  body.agile = true;
  senseChase(world, body, target, o, s);
  s.strafeBlocked = st.strafeFail;
  st.strafeFail = false;
  const it = brain.step(s);
  body.speedScale = ((it.move === 'strafe' ? GUARD.strafeSpeed : GUARD.sprint) * it.sprint) / Math.max(1, o.speedDiv ?? 1);

  if (it.move === 'approach') {
    if (st.repath <= 0 || it.blitz) {
      st.repath = REPATH_SECONDS;
      const ang = o.slot * 2.1;
      const c = nearestStandable(world, Math.round(target.x + Math.cos(ang) * 1.1), Math.round(target.y), Math.round(target.z + Math.sin(ang) * 1.1), 2)
        ?? o.ground?.(target.x, target.z) ?? null;
      if (c) body.setGoal(c, { arriveRadius: o.mode === 'warned' ? 3.5 : 1.3 });
    }
  } else if (it.move === 'strafe' && !body.hopping) {
    // Circle the target, eyes (and the block) on it the whole way round.
    if (st.repath <= 0 || !body.goal) {
      st.repath = STRAFE_REPATH;
      const c = strafeCell(world, p, target, it.strafeSide, it.radial);
      if (c) body.setGoal(c, { arriveRadius: 0.45 });
      else {
        st.strafeFail = true;
        if (body.goal) body.setGoal(null);
      }
    }
    const dx = target.x - p.x, dz = target.z - p.z;
    if (dx * dx + dz * dz > 1e-3) body.yaw = Math.atan2(-dx, -dz);
  } else if (!body.hopping) {
    if (body.goal) body.setGoal(null);
    const dx = target.x - p.x, dz = target.z - p.z;
    if (dx * dx + dz * dz > 1e-3) body.yaw = Math.atan2(-dx, -dz);
  }

  if (it.leap) {
    const c = leapCell(world, p, target, GUARD.leapHorizontal, o.slot, o.avoid);
    if (c) {
      const seconds = leapSeconds(p, c);
      // Face the leap before taking it (the arc is drawn from here).
      const dx = c.x + 0.5 - p.x, dz = c.z + 0.5 - p.z;
      if (dx * dx + dz * dz > 1e-3) body.yaw = Math.atan2(-dx, -dz);
      body.hopTo(c, seconds);
      st.leapTo = c;
      st.leapSeconds = seconds;
      st.leaps++;
      st.repath = 0;
    } else brain.cancelLeap();
  }
  return it;
}
