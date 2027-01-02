/**
 * NpcBody — a physical walking body for villagers / guards / monsters. Pure logic: it only
 * touches the VoxelWorld, the PathService and the player's `moveAndSlide` collision helpers,
 * so it runs headless in Vitest.
 *
 * The body is the same AABB as the player (radius 0.3, height 1.8; position = feet centre).
 * It has gravity, slides along walls, auto-climbs 1-block steps and genuinely falls when the
 * ground is blasted from under it. It can never end an update inside a solid voxel.
 *
 * Anti-stuck (docs/MILESTONE1_PLAN.md §3.9):
 *   Rule A — the path is broken: replan; if the goal is unreachable, walk the partial path,
 *            emit `blocked` and wait (retrying every 5 s and whenever the world changes).
 *            The owner turns `blocked` into a Repair Request; the sim's travel deadline is
 *            the backstop (`hopTo`).
 *   Rule B — physically stuck: no progress for 1.5 s -> replan, 3 s -> sidestep, 6 s -> hop
 *            to the nearest standable cell that still has a path to the goal (else a fallback
 *            cell). A body trapped in a small pocket (pit, entombed doorway) counts as stuck.
 *
 * Rule C — combat agility (`agile` bodies only: fighting guards, goblin raiders). Torn-up ground
 *   must never stall a fight, so an agile body does not wait for the watchdog:
 *     - its route is a long detour around a hole it could clear in one hop (a rocket crater, a
 *       1-2 voxel gap): it hops straight across to the path cell on the far side;
 *     - it cannot walk to its goal at all (it is in a pit with 2-high walls, or the goal is
 *       across a trench): it walks as near as it can, then hops out / across to the best cell
 *       within reach, preferring one that has a route to the goal.
 *   A hop needs a clear up-over-down arc and each one must bring the body nearer its goal.
 *
 * Bodies never collide with each other or with the player.
 */
import type { Vector3 } from 'three';
import { boxFree, createMoveResult, depenetrate, moveAndSlide, type MoveOptions } from '../player/Collision';
import type { VoxelWorld } from '../voxel/VoxelWorld';
import { isStandable, nearestStandable, type Cell, type PathResult, type PathService } from './Pathfinder';

export const NPC_RADIUS = 0.3;
export const NPC_HEIGHT = 1.8;

export type BodyEvent =
  | { type: 'arrived' }
  /** The goal cannot be reached and the partial path has been walked. `trapped` = the body itself is confined to a small pocket. */
  | { type: 'blocked'; at: Cell; goal: Cell; trapped: boolean }
  | { type: 'unstuck'; kind: 'replan' | 'sidestep' | 'hop' | 'teleport'; to: Cell }
  | { type: 'fell' };

export interface GoalOptions {
  /** Horizontal distance from the goal cell centre that counts as arrived (default 0.35). */
  arriveRadius?: number;
  /** Ordered cells to fall back to when the unstuck failsafe finds nothing connected nearby. */
  fallback?: Cell[];
  /** Cells path smoothing must not skip (doors). Passed through to the pathfinder. */
  noSmooth?: (c: Cell) => boolean;
}

export interface NpcBodyOptions {
  /** Walk speed in voxels per second (default 4). */
  speed?: number;
  gravity?: number;
}

/** Minimal mutable vector (structurally what Collision.ts needs from three's Vector3). */
class Vec {
  x = 0;
  y = 0;
  z = 0;
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}

const MOVE_OPTS: MoveOptions = { stepHeight: 1.05, airStepHeight: 0, airStepMaxVy: 0, snapDown: 1.05 };

/** Horizontal distance from a cell centre that counts as "on it" (0.3 radius + 0.18 stays inside the cell). */
const WAYPOINT_TOL = 0.18;
const SAMPLE_PERIOD = 0.5;
const REPLAN_AFTER = 1.5;
const SIDESTEP_AFTER = 3;
const UNSTUCK_AFTER = 6;
const RETRY_PERIOD = 5;
const VALIDATE_PERIOD = 0.25;
const HOP_SECONDS = 0.4;
/** A failed search that explored fewer cells than this (and ran dry) means the body is in a pocket. */
const POCKET_CELLS = 1500;
const GOAL_SNAP_RADIUS = 6;
const UNSTUCK_RADIUS = 6;
const UNSTUCK_CANDIDATES = 5;
const UNSTUCK_MAX_EXPANSIONS = 6000;
const FALL_EVENT_HEIGHT = 2.5;
const KNOCK_FRICTION = 6;
/** Rule C: horizontal reach of a combat hop (clears a 2-3 voxel gap, diagonals included), and how far up / down. */
export const AGILE_HOP_REACH = 4.6;
export const AGILE_HOP_UP = 3;
export const AGILE_HOP_DOWN = 4;
const AGILE_HOP_COOLDOWN = 0.7;
/** Off the ground this long before the body counts as in the air. */
const AIR_GRACE = 0.06;
/** A hop across is worth it when it saves at least this many cells of walking (and at least half the way). */
const AGILE_SHORTCUT_SAVING = 4;
const AGILE_POCKET_CELLS = 700;
const AGILE_MAX_EXPANSIONS = 2500;

export class NpcBody {
  /** Feet centre (logical / physical position). */
  readonly position: { x: number; y: number; z: number };
  readonly velocity: { x: number; y: number; z: number };
  /** Facing. yaw = 0 looks down -Z, positive turns left (same convention as the player). */
  yaw = 0;
  onGround = false;
  /** Multiplies walk speed (carrying, jogging at x2 time...). */
  speedScale = 1;
  /** A hopping body (slime) follows its path through the air instead of landing on every waypoint. */
  airSteer = false;
  /** Set by the owner. When false ("off-screen") unstuck hops are instant. */
  visible = true;
  /** Rule C: a fighter. Hops out of pits and across craters / gaps at once instead of stalling. */
  agile = false;
  /**
   * Outcome of the latest route search (kept across `setGoal`, so a chaser that re-aims twice a
   * second still knows): can the goal be walked to, and how much longer than a straight line
   * the walk is (cells). `none` until the first answer.
   */
  planState: 'none' | 'reachable' | 'unreachable' = 'none';
  planDetour = 0;
  goal: Cell | null = null;
  state: 'idle' | 'moving' | 'waiting' = 'idle';
  /** Horizontal speed actually achieved last update (drives the walk animation). */
  walkSpeed = 0;
  /** Counters for debug / tests. */
  readonly stats = { replans: 0, sidesteps: 0, hops: 0, teleports: 0, falls: 0, blocked: 0, combatHops: 0 };

  private readonly pos = new Vec();
  private readonly vel = new Vec();
  private readonly knock = new Vec();
  /** Seconds of a launch's pause at the top still to come, and seconds off the ground so far. */
  private hang = 0;
  private airTime = 0;
  private readonly speed: number;
  private readonly gravity: number;
  private readonly move = createMoveResult();
  private readonly events: BodyEvent[] = [];

  private goalOpts: GoalOptions = {};
  /** The cell actually walked to: the goal, or the nearest standable cell when the goal is cratered. */
  private target: Cell | null = null;
  /** Knocked off its path (unplanned fall, pushed out of a solid) since the last good path. */
  private displaced = false;
  private nearStampSeen = 0;
  /** Closest the body has come to the goal on capped (unfinished) searches; see pathFinished(). */
  private bestNear = Infinity;
  private path: Cell[] | null = null;
  private pathIndex = 0;
  private pathReachable = false;
  private pathExhausted = false;
  private requestId = 0;
  private needPlan = false;
  private seenRevision = -1;
  private validateTimer = 0;
  private retryTimer = 0;
  private blockedEmitted = false;
  private trapped = false;

  // stuck watchdog
  private sampleTimer = 0;
  private stuckTime = 0;
  private sampleIndex = 0;
  private sampleDist = Infinity;
  private didReplan = false;
  private didSidestep = false;

  // fall tracking
  private airborneFromY = 0;
  private wasOnGround = true;
  private plannedDrop = false;
  private airPlanned = false;

  private agileCd = 0;

  // visual hop
  private hopT = 0;
  private hopDur = 0;
  private readonly hopFrom = new Vec();
  private readonly render = new Vec();

  constructor(private readonly world: VoxelWorld, private readonly paths: PathService, opts: NpcBodyOptions = {}) {
    this.position = this.pos;
    this.velocity = this.vel;
    this.speed = opts.speed ?? 4;
    this.gravity = opts.gravity ?? 30;
  }

  get moving(): boolean {
    return this.state === 'moving';
  }

  /** True while a hop arc is being shown. */
  get hopping(): boolean {
    return this.hopT < this.hopDur;
  }

  /**
   * Where to DRAW the body. Equal to `position` except during a hop, when it follows a
   * 0.4 s arc from the old spot to the new one (the physical body is already at the new spot).
   */
  get renderPosition(): { x: number; y: number; z: number } {
    if (!this.hopping) return this.pos;
    const t = this.hopT / this.hopDur;
    const s = t * t * (3 - 2 * t);
    const lift = 1.2 + 0.25 * Math.hypot(this.pos.x - this.hopFrom.x, this.pos.z - this.hopFrom.z);
    this.render.x = this.hopFrom.x + (this.pos.x - this.hopFrom.x) * s;
    this.render.z = this.hopFrom.z + (this.pos.z - this.hopFrom.z) * s;
    this.render.y = this.hopFrom.y + (this.pos.y - this.hopFrom.y) * s + Math.sin(Math.PI * t) * Math.min(4, lift);
    return this.render;
  }

  /** Feet cell the body currently occupies. */
  cell(): Cell {
    return { x: Math.floor(this.pos.x), y: Math.floor(this.pos.y + 1e-3), z: Math.floor(this.pos.z) };
  }

  /** Teleport to a cell (centre), zero velocity, no hop visual. Keeps the current goal (and replans). */
  placeAt(cell: Cell): void {
    this.pos.set(cell.x + 0.5, cell.y, cell.z + 0.5);
    this.vel.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    depenetrate(this.world, this.pos as unknown as Vector3, NPC_RADIUS, NPC_HEIGHT);
    this.hopT = this.hopDur = 0;
    this.onGround = false;
    this.wasOnGround = true;
    this.hang = this.airTime = 0;
    this.airborneFromY = this.pos.y;
    this.resetWatchdog();
    if (this.goal) this.plan();
  }

  setGoal(cell: Cell | null, opts: GoalOptions = {}): void {
    this.cancelRequest();
    this.path = null;
    this.pathIndex = 0;
    this.blockedEmitted = false;
    this.trapped = false;
    this.displaced = false;
    this.target = null;
    this.bestNear = Infinity;
    this.retryTimer = 0;
    this.resetWatchdog();
    if (!cell) {
      this.goal = null;
      this.goalOpts = {};
      this.state = 'idle';
      return;
    }
    this.goal = { x: Math.floor(cell.x), y: Math.floor(cell.y), z: Math.floor(cell.z) };
    this.goalOpts = opts;
    this.state = 'moving';
    if (this.atGoal()) {
      this.arrive();
      return;
    }
    this.plan();
  }

  /**
   * Sent up (an air juggle's launch or re-lift): `vy` takes over the vertical speed instead of
   * adding to it, and the body hangs `hang` seconds at the top of the rise before it falls.
   */
  launch(vy: number, hang = 0): void {
    if (!Number.isFinite(vy + hang)) return;
    this.vel.y = vy;
    this.hang = Math.max(0, hang);
  }

  /** In the air for more than a step's worth of time (stepping off a kerb is not a flight). */
  get inAir(): boolean {
    return this.airTime > AIR_GRACE;
  }

  /** Knockback: horizontal part decays with friction, vertical part is added to the fall velocity. */
  impulse(vx: number, vy: number, vz: number): void {
    if (!Number.isFinite(vx + vy + vz)) return;
    this.knock.x += vx;
    this.knock.z += vz;
    this.vel.y += vy;
  }

  /**
   * Qi-hop to a cell: the physical body moves there at once; `renderPosition` shows a 0.4 s
   * arc (instant when `visible` is false). Also what the owner calls on a sim `forceArrive`.
   * `seconds` stretches the arc for a long leap.
   */
  hopTo(cell: Cell, seconds = HOP_SECONDS): void {
    const target = nearestStandable(this.world, cell.x, cell.y, cell.z, 3) ?? cell;
    this.hopFrom.set(this.pos.x, this.pos.y, this.pos.z);
    this.pos.set(target.x + 0.5, target.y, target.z + 0.5);
    this.vel.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    depenetrate(this.world, this.pos as unknown as Vector3, NPC_RADIUS, NPC_HEIGHT);
    this.hopDur = this.visible ? Math.max(0.05, seconds) : 0;
    this.hopT = 0;
    this.wasOnGround = true;
    this.airborneFromY = this.pos.y;
    this.displaced = false;
    this.bestNear = Infinity;
    this.resetWatchdog();
    if (this.goal) {
      this.blockedEmitted = false;
      this.trapped = false;
      if (this.atGoal()) this.arrive();
      else {
        this.state = 'moving';
        this.plan();
      }
    }
  }

  drainEvents(): BodyEvent[] {
    if (this.events.length === 0) return [];
    return this.events.splice(0, this.events.length);
  }

  // ------------------------------------------------------------------------ update

  update(dt: number): void {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (dt > 0.1) dt = 0.1;
    const world = this.world;

    if (this.agileCd > 0) this.agileCd -= dt;
    // A hop in progress: the body is parked at its destination until the arc has played.
    if (this.hopping) {
      this.hopT += dt;
      this.walkSpeed = 0;
      this.settle(dt, 0, 0);
      return;
    }

    // ---- world changed? validate the remaining path / retry a blocked goal
    this.validateTimer -= dt;
    if (this.validateTimer <= 0 && world.revision !== this.seenRevision) {
      this.validateTimer = VALIDATE_PERIOD;
      this.seenRevision = world.revision;
      if (this.state === 'waiting') {
        // Something changed near the body or its goal (a repair?): retry soon instead of in 5 s.
        if (this.nearStamp() !== this.nearStampSeen) this.retryTimer = Math.min(this.retryTimer, 0.5);
      } else if (this.state === 'moving' && this.path && !this.paths.pathStillValid(this.path, Math.max(0, this.pathIndex - 1))) {
        // Stop following a broken path; stand still until the new one arrives.
        this.path = null;
        this.needPlan = true;
      }
    }

    // ---- steering
    let wantX = 0, wantZ = 0;
    this.plannedDrop = false;
    // (loop: a waypoint reached this frame hands straight over to the next one, so the walk never stutters)
    for (let hops = 0; hops < 4 && this.state === 'moving' && this.path && this.pathIndex < this.path.length; hops++) {
      const wp: Cell = this.path[this.pathIndex];
      const tx = wp.x + 0.5 - this.pos.x, tz = wp.z + 0.5 - this.pos.z;
      const dist = Math.hypot(tx, tz);
      const dy = this.pos.y - wp.y;
      this.plannedDrop = dy > 0.5;
      if (dist > WAYPOINT_TOL) {
        const sp = Math.min(this.speed * this.speedScale, dist / dt);
        wantX = (tx / dist) * sp;
        wantZ = (tz / dist) * sp;
        this.turnToward(tx, tz, dt);
        break;
      }
      if (!this.onGround && !(this.airSteer && dy > -0.4)) break; // still dropping onto it
      if (this.onGround && Math.abs(dy) >= 0.6) {
        // Standing on the waypoint column but on the wrong level: the world changed under the path.
        this.needPlan = true;
        break;
      }
      this.pathIndex++;
      if (this.pathIndex >= this.path.length) this.pathFinished();
    }
    if (this.state === 'moving' && this.goal && (this.goalOpts.arriveRadius ?? 0) > WAYPOINT_TOL && this.atGoal()) {
      this.arrive();
      wantX = wantZ = 0;
    }

    const px = this.pos.x, pz = this.pos.z;
    this.settle(dt, wantX, wantZ);
    this.walkSpeed = Math.hypot(this.pos.x - px, this.pos.z - pz) / dt;

    // ---- (re)planning — only from solid ground, so the start cell is meaningful
    if (this.state === 'moving' && !this.path && this.requestId === 0) this.needPlan = true;
    // (a search already in flight is left to finish; its result is re-validated in onPath).
    if (this.needPlan && this.onGround && this.state === 'moving' && this.requestId === 0) this.plan();

    // ---- blocked: wait and retry
    if (this.state === 'waiting') {
      this.retryTimer -= dt;
      if (this.retryTimer <= 0 && this.onGround) {
        this.retryTimer = RETRY_PERIOD;
        this.plan();
      }
    }

    // ---- stuck watchdog (also covers a trapped body that is waiting)
    if (this.goal && (this.state === 'moving' || (this.state === 'waiting' && this.trapped))) this.watchdog(dt);
  }

  // ------------------------------------------------------------------------ internals

  /** Gravity + collision for one step. */
  private settle(dt: number, wantX: number, wantZ: number): void {
    const world = this.world;
    const k = Math.exp(-KNOCK_FRICTION * dt);
    this.knock.x *= k;
    this.knock.z *= k;
    if (this.knock.x !== 0 || this.knock.z !== 0) {
      if (Math.abs(this.knock.x) + Math.abs(this.knock.z) < 0.05) {
        this.knock.set(0, 0, 0);
        if (this.state === 'moving') this.needPlan = true; // pushed off the path line: re-route from here
      }
    }
    this.vel.x = wantX + this.knock.x;
    this.vel.z = wantZ + this.knock.z;
    const vy = this.vel.y - this.gravity * dt;
    if (this.hang > 0 && vy <= 0) {
      // The top of a launch: held there a moment.
      this.hang -= dt;
      this.vel.y = 0;
    } else this.vel.y = vy;
    if (this.vel.y < -50) this.vel.y = -50;
    // A voxel was placed on top of the body (repair, construction): rise out of it.
    if (depenetrate(world, this.pos as unknown as Vector3, NPC_RADIUS, NPC_HEIGHT)) {
      this.displaced = true;
      this.vel.y = 0;
      if (this.state === 'moving') this.needPlan = true;
    }
    moveAndSlide(world, this.pos as unknown as Vector3, this.vel as unknown as Vector3, dt, NPC_RADIUS, NPC_HEIGHT, MOVE_OPTS, this.move);
    this.onGround = this.move.onGround;
    this.airTime = this.onGround ? 0 : this.airTime + dt;
    if (this.onGround && this.vel.y <= 0) this.hang = 0;

    if (this.onGround) {
      if (!this.wasOnGround) {
        const fell = this.airborneFromY - this.pos.y;
        if (fell >= 1.5 && !this.airPlanned) {
          this.displaced = true;
          if (this.state === 'moving') this.needPlan = true;
          if (fell >= FALL_EVENT_HEIGHT) {
            this.stats.falls++;
            this.events.push({ type: 'fell' });
          }
        }
      }
      this.airborneFromY = this.pos.y;
    } else if (this.wasOnGround) {
      this.airborneFromY = this.pos.y;
      this.airPlanned = this.plannedDrop;
    } else if (this.pos.y > this.airborneFromY) {
      this.airborneFromY = this.pos.y;
    }
    this.wasOnGround = this.onGround;
  }

  private turnToward(dx: number, dz: number, dt: number): void {
    const target = Math.atan2(-dx, -dz);
    let d = target - this.yaw;
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    const max = 10 * dt;
    this.yaw += d > max ? max : d < -max ? -max : d;
  }

  private atGoal(): boolean {
    const g = this.target ?? this.goal;
    if (!g) return false;
    const r = Math.max(this.goalOpts.arriveRadius ?? 0.35, WAYPOINT_TOL);
    const dx = g.x + 0.5 - this.pos.x, dz = g.z + 0.5 - this.pos.z;
    if (dx * dx + dz * dz > r * r) return false;
    return Math.abs(this.pos.y - g.y) <= (r > 0.5 ? 1.5 : 0.6);
  }

  private arrive(): void {
    this.cancelRequest();
    this.path = null;
    this.state = 'idle';
    this.goal = null;
    this.target = null;
    this.blockedEmitted = false;
    this.trapped = false;
    this.displaced = false;
    this.events.push({ type: 'arrived' });
  }

  private cancelRequest(): void {
    if (this.requestId !== 0) {
      this.paths.cancel(this.requestId);
      this.requestId = 0;
    }
    this.needPlan = false;
  }

  private plan(): void {
    if (!this.goal) return;
    this.cancelRequest();
    const goal = this.goal;
    // A cratered goal: aim for the nearest place one can still stand.
    const target = isStandable(this.world, goal.x, goal.y, goal.z)
      ? goal
      : nearestStandable(this.world, goal.x, goal.y, goal.z, GOAL_SNAP_RADIUS) ?? goal;
    this.target = target;
    const id = this.paths.request(this.cell(), target, (r) => {
      if (this.requestId !== id) return;
      this.requestId = 0;
      this.onPath(r, goal);
    }, { noSmooth: this.goalOpts.noSmooth });
    this.requestId = id;
  }

  private onPath(r: PathResult, goal: Cell): void {
    if (this.goal !== goal) return;
    if (this.world.revision !== this.seenRevision) {
      // The world changed while the search was queued: make sure the answer still holds.
      this.seenRevision = this.world.revision;
      if (!this.paths.pathStillValid(r.cells, 0)) {
        this.path = null;
        this.needPlan = true;
        return;
      }
    }
    this.path = r.cells;
    if (!r.reachable) {
      // Walking toward a goal we cannot reach: never take a one-way drop on the way.
      for (let i = 1; i < r.cells.length; i++)
        if (r.cells[i].y <= r.cells[i - 1].y - 2) {
          this.path = r.cells.slice(0, i);
          break;
        }
    }
    const cells = this.path;
    this.pathReachable = r.reachable;
    this.pathExhausted = r.exhausted;
    this.pathIndex = 0;
    this.planState = r.reachable ? 'reachable' : 'unreachable';
    if (r.reachable && cells.length > 0) {
      const a = cells[0], b = cells[cells.length - 1];
      const dx = Math.abs(b.x - a.x), dz = Math.abs(b.z - a.z);
      this.planDetour = Math.max(0, r.cost - (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)));
    } else this.planDetour = 0;
    // Skip the first cell when we are already (nearly) on it, so a replan never backtracks.
    if (cells.length > 1) {
      const c = cells[0];
      if (Math.hypot(c.x + 0.5 - this.pos.x, c.z + 0.5 - this.pos.z) < 0.45 && Math.abs(c.y - this.pos.y) < 0.6) this.pathIndex = 1;
    }
    if (r.reachable) {
      this.state = 'moving';
      this.blockedEmitted = false;
      this.trapped = false;
      this.displaced = false;
      this.bestNear = Infinity;
      // The goal may have been snapped to a nearby standable cell: walk to that one.
      if (cells.length > 0) this.target = cells[cells.length - 1];
      if (this.pathIndex >= cells.length) this.pathFinished();
      else if (this.agile && this.shortcutHop()) return;
    } else {
      // Stuck for real (Rule B) when the body is confined to a small pocket, or when it was
      // knocked off its path (fell into a pit, popped out of a solid) and cannot get back.
      // Otherwise the way is merely broken (Rule A): wait for repairs.
      this.trapped = this.displaced || (r.exhausted && r.expansions < POCKET_CELLS);
      this.nearStampSeen = this.nearStamp();
      this.state = 'moving'; // walk the partial path first
      if (this.pathIndex >= cells.length) this.pathFinished();
    }
  }

  /** Reached the end of the current path (complete or partial). */
  private pathFinished(): void {
    if (this.pathReachable) {
      if (this.atGoal() || !this.goal) {
        this.arrive();
      } else {
        // Reached the last cell but not within tolerance (pushed around): try again.
        this.needPlan = true;
      }
      return;
    }
    this.path = null;
    if (!this.pathExhausted && this.state === 'moving') {
      // The search hit its expansion cap: the goal may just be far away. As long as each
      // partial path brings the body closer, keep going instead of calling it blocked.
      const near = this.nearMetric();
      if (near < this.bestNear - 1) {
        this.bestNear = near;
        this.needPlan = true;
        return;
      }
    }
    // Rule C: a fighter at the end of what it can walk hops out of the pit / across the gap.
    if (this.agile && this.state === 'moving' && this.escapeHop()) return;
    this.state = 'waiting';
    this.retryTimer = RETRY_PERIOD;
    if (!this.blockedEmitted && this.goal) {
      this.blockedEmitted = true;
      this.stats.blocked++;
      this.events.push({ type: 'blocked', at: this.cell(), goal: this.goal, trapped: this.trapped });
    }
  }

  // ------------------------------------------------------------------------ Rule C: combat hops

  /**
   * Is there room to hop from the body's feet to `to`: straight up, across at the apex, and down
   * onto the cell? (Conservative: an arc that would clip a lip or a ceiling is refused.)
   */
  private hopClear(to: Cell): boolean {
    const world = this.world;
    const x0 = this.pos.x, z0 = this.pos.z, x1 = to.x + 0.5, z1 = to.z + 0.5;
    const apex = Math.max(this.pos.y, to.y) + 1;
    if (!boxFree(world, x0, this.pos.y + 0.05, z0, NPC_RADIUS, apex + NPC_HEIGHT - this.pos.y - 0.05)) return false;
    if (!boxFree(world, x1, to.y, z1, NPC_RADIUS, apex + NPC_HEIGHT - to.y)) return false;
    const d = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(d / 0.45));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!boxFree(world, x0 + (x1 - x0) * t, apex, z0 + (z1 - z0) * t, NPC_RADIUS, NPC_HEIGHT)) return false;
    }
    return true;
  }

  private inHopRange(c: Cell): boolean {
    const d = Math.hypot(c.x + 0.5 - this.pos.x, c.z + 0.5 - this.pos.z);
    const dy = c.y - this.pos.y;
    return d <= AGILE_HOP_REACH && dy <= AGILE_HOP_UP + 0.01 && dy >= -AGILE_HOP_DOWN - 0.01;
  }

  private combatHop(to: Cell): void {
    this.agileCd = AGILE_HOP_COOLDOWN;
    this.stats.combatHops++;
    this.events.push({ type: 'unstuck', kind: 'hop', to });
    this.hopTo(to);
  }

  /**
   * The route is fine but winds around a hole (crater, gap, pit rim) that one hop clears: jump
   * to the path cell on the far side. Called with a fresh reachable path.
   */
  private shortcutHop(): boolean {
    const path = this.path;
    if (!path || this.agileCd > 0 || !this.onGround) return false;
    let walked = 0, best = -1;
    let px = this.pos.x, pz = this.pos.z;
    for (let i = this.pathIndex; i < path.length; i++) {
      const c = path[i];
      walked += Math.hypot(c.x + 0.5 - px, c.z + 0.5 - pz);
      px = c.x + 0.5;
      pz = c.z + 0.5;
      if (walked > AGILE_HOP_REACH * 6) break;
      const d = Math.hypot(px - this.pos.x, pz - this.pos.z);
      if (d < 1.9 || !this.inHopRange(c)) continue;
      if (walked - d >= AGILE_SHORTCUT_SAVING && walked >= d * 2) best = i;
    }
    // Furthest worthwhile cell first; settle for a nearer one if the arc to it is blocked.
    for (let i = best; i >= this.pathIndex && i >= 0; i--) {
      const c = path[i];
      const d = Math.hypot(c.x + 0.5 - this.pos.x, c.z + 0.5 - this.pos.z);
      if (d < 1.9 || !this.inHopRange(c) || !this.hopClear(c)) continue;
      this.combatHop(c);
      return true;
    }
    return false;
  }

  /**
   * The goal cannot be walked to and the body stands as near as its feet will take it: hop to
   * the best cell in reach that it could NOT have walked to (up out of the pit, over the gap).
   * A cell with a route to the goal wins; failing that, the one nearest the goal, as long as it
   * is a real gain. Returns false when no hop helps (the owner / watchdog take over).
   */
  private escapeHop(): boolean {
    const goal = this.target ?? this.goal;
    if (!goal || this.agileCd > 0 || !this.onGround) return false;
    const world = this.world;
    const here = this.cell();
    const sx = world.sizeX, sxz = world.sizeX * world.sizeZ;
    const pocket = this.flood(here, AGILE_POCKET_CELLS);
    const metric = (x: number, y: number, z: number): number => {
      const dx = Math.abs(goal.x - x), dz = Math.abs(goal.z - z);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz) + Math.abs(goal.y - y) * 0.9;
    };
    const now = metric(here.x, here.y, here.z);
    const cands: { c: Cell; m: number }[] = [];
    const R = Math.ceil(AGILE_HOP_REACH);
    for (let dy = -AGILE_HOP_DOWN; dy <= AGILE_HOP_UP; dy++)
      for (let dz = -R; dz <= R; dz++)
        for (let dx = -R; dx <= R; dx++) {
          const c = { x: here.x + dx, y: here.y + dy, z: here.z + dz };
          if (!isStandable(world, c.x, c.y, c.z) || pocket.has(c.x + c.z * sx + c.y * sxz) || !this.inHopRange(c)) continue;
          const m = metric(c.x, c.y, c.z);
          // Out of a pit any way is a gain; otherwise the hop must close the distance.
          if (m > now - 1 && !this.trapped) continue;
          cands.push({ c, m });
        }
    if (cands.length === 0) return false;
    cands.sort((a, b) => a.m - b.m || a.c.y - b.c.y || a.c.x - b.c.x || a.c.z - b.c.z);
    let fallback: Cell | null = null;
    let tries = 0;
    for (let i = 0; i < cands.length && tries < 4; i++) {
      const c = cands[i].c;
      if (!this.hopClear(c)) continue;
      tries++;
      if (!fallback && cands[i].m <= now - 1) fallback = c;
      if (this.paths.solveSync(c, goal, { maxExpansions: AGILE_MAX_EXPANSIONS, cache: false }).reachable) {
        this.combatHop(c);
        return true;
      }
    }
    if (!fallback) return false;
    this.combatHop(fallback);
    return true;
  }

  /** Distance-to-goal measure used by the pathfinder for partial results (octile + height). */
  private nearMetric(): number {
    const g = this.target ?? this.goal;
    if (!g) return 0;
    const dx = Math.abs(g.x + 0.5 - this.pos.x), dz = Math.abs(g.z + 0.5 - this.pos.z);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz) + Math.abs(g.y - this.pos.y) * 0.9;
  }

  /** Changes whenever a voxel changes in the chunk columns around the body or around its goal. */
  private nearStamp(): number {
    let sum = 0;
    const g = this.goal;
    for (let dz = -16; dz <= 16; dz += 16)
      for (let dx = -16; dx <= 16; dx += 16) {
        sum += this.paths.columnStamp(this.pos.x + dx, this.pos.z + dz);
        if (g) sum += this.paths.columnStamp(g.x + dx, g.z + dz);
      }
    return sum;
  }

  private resetWatchdog(): void {
    this.sampleTimer = 0;
    this.stuckTime = 0;
    this.sampleIndex = -1;
    this.sampleDist = Infinity;
    this.didReplan = false;
    this.didSidestep = false;
  }

  private watchdog(dt: number): void {
    this.sampleTimer += dt;
    if (this.sampleTimer < SAMPLE_PERIOD) return;
    const elapsed = this.sampleTimer;
    this.sampleTimer = 0;

    let progressed = false;
    if (this.state === 'moving' && this.path && this.pathIndex < this.path.length) {
      const wp = this.path[this.pathIndex];
      const dist = Math.hypot(wp.x + 0.5 - this.pos.x, wp.z + 0.5 - this.pos.z) + Math.abs(wp.y - this.pos.y);
      // The first sample after a reset only records the baseline.
      if (this.sampleIndex >= 0 && (this.pathIndex > this.sampleIndex || dist < this.sampleDist - 0.25)) progressed = true;
      // A partial path leads nowhere useful for a trapped body: that is not progress.
      if (!this.pathReachable && this.trapped) progressed = false;
      if (progressed || this.pathIndex !== this.sampleIndex) {
        this.sampleIndex = this.pathIndex;
        this.sampleDist = dist;
      }
    }
    if (progressed) {
      this.stuckTime = 0;
      this.didReplan = false;
      this.didSidestep = false;
      return;
    }
    this.stuckTime += elapsed;

    if (this.stuckTime >= UNSTUCK_AFTER) {
      this.unstuck();
      return;
    }
    if (this.state !== 'moving' || (this.trapped && !this.pathReachable)) return;
    if (this.stuckTime >= SIDESTEP_AFTER && !this.didSidestep) {
      this.didSidestep = true;
      this.sidestep();
      return;
    }
    if (this.stuckTime >= REPLAN_AFTER && !this.didReplan && this.requestId === 0) {
      this.didReplan = true;
      this.stats.replans++;
      this.events.push({ type: 'unstuck', kind: 'replan', to: this.cell() });
      this.needPlan = true;
    }
  }

  /** Re-centre on the nearest standable cell (most physical snags are an off-centre box) and replan. */
  private sidestep(): void {
    const c = this.cell();
    const near = nearestStandable(this.world, c.x, c.y, c.z, 1);
    if (near && boxFree(this.world, near.x + 0.5, near.y, near.z + 0.5, NPC_RADIUS, NPC_HEIGHT)) {
      this.pos.set(near.x + 0.5, near.y, near.z + 0.5);
      this.vel.set(0, 0, 0);
      this.stats.sidesteps++;
      this.events.push({ type: 'unstuck', kind: 'sidestep', to: near });
    }
    this.needPlan = true;
  }

  /**
   * The 6-second failsafe. Rise out of any solid, then hop to the nearest standable cell
   * that still has a path to the goal; failing that, to a fallback cell / the goal itself.
   */
  private unstuck(): void {
    const world = this.world;
    const goal = this.target ?? this.goal;
    if (!goal) return;
    depenetrate(world, this.pos as unknown as Vector3, NPC_RADIUS, NPC_HEIGHT);
    const here = this.cell();

    // Cells the body can already walk to are no help (that is why it is stuck) — unless the
    // path itself was fine and the body was merely snagged, in which case hop along the path.
    const pocket = this.pathReachable ? new Set<number>() : this.flood(here, POCKET_CELLS);
    const sx = world.sizeX, sxz = world.sizeX * world.sizeZ;
    const keyOf = (c: Cell) => c.x + c.z * sx + c.y * sxz;

    let target: Cell | null = null;
    if (this.pathReachable && this.path) {
      // Snagged on a valid path: skip two cells ahead.
      const ahead = this.path[Math.min(this.path.length - 1, this.pathIndex + 1)];
      if (ahead && isStandable(world, ahead.x, ahead.y, ahead.z)) target = ahead;
    }
    if (!target) {
      const cands: { c: Cell; d: number }[] = [];
      for (let dy = -UNSTUCK_RADIUS; dy <= UNSTUCK_RADIUS; dy++)
        for (let dz = -UNSTUCK_RADIUS; dz <= UNSTUCK_RADIUS; dz++)
          for (let dx = -UNSTUCK_RADIUS; dx <= UNSTUCK_RADIUS; dx++) {
            const c = { x: here.x + dx, y: here.y + dy, z: here.z + dz };
            if ((dx === 0 && dy === 0 && dz === 0) || !isStandable(world, c.x, c.y, c.z)) continue;
            if (pocket.has(keyOf(c))) continue;
            cands.push({ c, d: dx * dx + dz * dz + dy * dy * 1.5 });
          }
      cands.sort((a, b) => a.d - b.d || keyOf(a.c) - keyOf(b.c));
      const failed = new Set<number>();
      let tries = 0;
      for (let i = 0; i < cands.length && tries < UNSTUCK_CANDIDATES; i++) {
        const c = cands[i].c;
        if (failed.has(keyOf(c))) continue;
        tries++;
        const r = this.paths.solveSync(c, goal, { maxExpansions: UNSTUCK_MAX_EXPANSIONS, cache: false });
        if (r.reachable) {
          target = c;
          break;
        }
        // Everything walkable from this candidate is just as useless.
        for (const k of this.flood(c, POCKET_CELLS)) failed.add(k);
      }
    }

    let kind: 'hop' | 'teleport' = 'hop';
    if (!target) {
      kind = 'teleport';
      const fallback = this.goalOpts.fallback;
      if (fallback && fallback.length > 0) {
        for (const f of fallback) {
          const s = nearestStandable(world, f.x, f.y, f.z, 2);
          if (s && !pocket.has(keyOf(s))) {
            target = s;
            break;
          }
        }
      } else {
        target = nearestStandable(world, goal.x, goal.y, goal.z, 8)
          ?? nearestStandable(world, goal.x, world.surfaceY(goal.x, goal.z), goal.z, 8);
      }
      if (!target || pocket.has(keyOf(target))) {
        // Nowhere better to be: stop struggling and wait for repairs / the owner's deadline.
        this.trapped = false;
        this.displaced = false;
        this.resetWatchdog();
        return;
      }
    }
    if (kind === 'hop') this.stats.hops++;
    else this.stats.teleports++;
    this.events.push({ type: 'unstuck', kind, to: target });
    this.hopTo(target);
  }

  /** Keys of every cell walkable from `from` (search rules), up to `limit` cells. */
  private flood(from: Cell, limit: number): Set<number> {
    const world = this.world;
    const sx = world.sizeX, sxz = world.sizeX * world.sizeZ;
    const seen = new Set<number>();
    const start = nearestStandable(world, from.x, from.y, from.z, 1);
    if (!start) return seen;
    const queue: Cell[] = [start];
    seen.add(start.x + start.z * sx + start.y * sxz);
    for (let head = 0; head < queue.length && seen.size < limit; head++) {
      const c = queue[head];
      for (let d = 0; d < 4; d++) {
        const nx = c.x + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = c.z + (d === 2 ? 1 : d === 3 ? -1 : 0);
        let ny = -1;
        if (isStandable(world, nx, c.y, nz)) ny = c.y;
        else if (isStandable(world, nx, c.y + 1, nz) && !world.isSolid(c.x, c.y + 2, c.z)) ny = c.y + 1;
        else if (!world.isSolid(nx, c.y, nz) && !world.isSolid(nx, c.y + 1, nz)) {
          for (let k = 1; k <= 3; k++) {
            if (world.isSolid(nx, c.y - k, nz)) break;
            if (isStandable(world, nx, c.y - k, nz)) {
              ny = c.y - k;
              break;
            }
          }
        }
        if (ny < 0) continue;
        const key = nx + nz * sx + ny * sxz;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ x: nx, y: ny, z: nz });
      }
    }
    return seen;
  }
}
