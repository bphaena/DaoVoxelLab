/**
 * Monster brains (plan §4.2) — small PURE state machines: `step(sense) -> intent`. No three.js,
 * no world, no randomness that is not seeded, so `tests/cave.test.ts` can check every telegraph
 * timing and flag without a renderer. `Monsters.ts` feeds them what the body perceives and turns
 * the intents into movement, strikes and projectiles.
 */

export const SLIME = {
  hp: 40, miniHp: 12, hopEvery: 0.9, crouch: 0.22, contactDamage: 6, miniContactDamage: 3,
  aggro: 18, hopSpeed: 5.2, hopLift: 8.2,
} as const;

export const GOBLIN = {
  hp: 70, speed: 6, telegraph: 0.4, damage: 10, reach: 2.1, recover: 0.65, fleeBelow: 0.25, aggro: 20,
} as const;

export const SLINGER = {
  hp: 70, speed: 4.5, holdMin: 10, holdMax: 16, telegraph: 0.55, cooldown: 2.1, damage: 9, range: 26,
  fleeBelow: 0.25, reflectDamage: 60,
} as const;

export const GUARDIAN = {
  hp: 900, speed: 2.6, wakeRange: 24,
  slamTelegraph: 1.1, slamFollowTelegraph: 0.8, slamRadius: 6, slamDamage: 30, slamRecover: 0.9, slamCrater: 2.2,
  orbTelegraph: 0.8, orbGap: 0.8, orbGapPhase2: 0.7, orbDamage: 14, orbReflectDamage: 80, orbSpeed: 15,
  volley: 3, volleyPhase2: 5, watch: 2.6,
  exposedSeconds: 4, exposedDamageMult: 2,
  chargeTelegraph: 0.7, chargeSpeed: 14, chargeMax: 2.4, chargeDamage: 22, chargeFrom: 15, selfStun: 2,
  phase2At: 0.5, idle: 1.0, idlePhase2: 0.65,
  // Crater-leap (`guardianEscape`): how it gets itself out of a rocket crater in its arena.
  pitDepth: 1.5, stallSeconds: 2.5, stallMove: 1, stallCloser: 0.5,
  leapTelegraph: 0.9, leapSeconds: 0.7, leapRadius: 5, leapCooldown: 4, leapMin: 3, leapBias: 0.5,
  // Drawing a leap out of a pit deeper than `leapArcDepth` (`guardianLeapLift`).
  leapArcDepth: 3, leapClimb: 0.35,
} as const;

/** What a body perceives this frame. */
export interface Sense {
  dt: number;
  /** An enemy it may fight is in range. */
  hasTarget: boolean;
  /** Horizontal distance to the target. */
  dist: number;
  /** Target feet height minus own feet height. */
  dy: number;
  /** Unobstructed line to the target. */
  visible: boolean;
  /** 0..1. */
  hpFrac: number;
  onGround: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ---------------------------------------------------------------------------- slime

export interface SlimeIntent {
  /** Launch a ballistic hop now. */
  hop: boolean;
  /** Hop at the target (else wander). */
  chase: boolean;
  /** Jelly deformation for the view: +1 flattened (crouch / landing) .. -1 stretched (in the air). */
  squash: number;
}

export class SlimeBrain {
  state: 'rest' | 'crouch' | 'air' = 'rest';
  private timer: number;
  private airTime = 0;
  private land = 0;
  private readonly out: SlimeIntent = { hop: false, chase: false, squash: 0 };

  /** `phase` 0..1 staggers a group so they do not hop in unison. */
  constructor(phase = 0) {
    this.timer = (SLIME.hopEvery - SLIME.crouch) * (0.3 + 0.7 * clamp01(phase));
  }

  step(s: Sense): SlimeIntent {
    const o = this.out;
    o.hop = false;
    o.chase = s.hasTarget && s.dist <= SLIME.aggro;
    this.land = Math.max(0, this.land - s.dt);
    switch (this.state) {
      case 'rest':
        this.timer -= s.dt;
        o.squash = this.land > 0 ? this.land / 0.18 : 0;
        if (this.timer <= 0 && s.onGround) {
          this.state = 'crouch';
          this.timer = SLIME.crouch;
        }
        break;
      case 'crouch':
        this.timer -= s.dt;
        o.squash = clamp01(1 - this.timer / SLIME.crouch);
        if (this.timer <= 0) {
          this.state = 'air';
          this.airTime = 0;
          o.hop = true;
          o.squash = -1;
        }
        break;
      case 'air':
        this.airTime += s.dt;
        o.squash = -Math.max(0.25, 1 - this.airTime * 1.4);
        if ((s.onGround && this.airTime > 0.15) || this.airTime > 2.5) {
          this.state = 'rest';
          this.timer = SLIME.hopEvery - SLIME.crouch;
          this.land = 0.18;
          o.squash = 1;
        }
        break;
    }
    return o;
  }
}

// ---------------------------------------------------------------------------- goblins

export interface GoblinIntent {
  move: 'none' | 'chase' | 'flee';
  /** 0 = no telegraph, else progress 0..1 of the cleaver wind-up. */
  telegraph: number;
  /** The cleaver lands this frame (the owner checks reach and the player's shield). */
  strike: boolean;
  fleeing: boolean;
}

export class GoblinBrain {
  state: 'idle' | 'chase' | 'windup' | 'recover' | 'flee' | 'stagger' = 'idle';
  private timer = 0;
  private readonly out: GoblinIntent = { move: 'none', telegraph: 0, strike: false, fleeing: false };

  /** A parried cleaver (or a heavy hit) leaves it reeling. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.timer = Math.max(this.timer, seconds);
  }

  step(s: Sense): GoblinIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 0;
    o.strike = false;
    o.fleeing = false;
    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'idle';
    }
    if (s.hpFrac < GOBLIN.fleeBelow) {
      // Below a quarter health it runs for the dark.
      this.state = 'flee';
      o.move = 'flee';
      o.fleeing = true;
      return o;
    }
    if (!s.hasTarget) {
      this.state = 'idle';
      return o;
    }
    switch (this.state) {
      case 'windup':
        this.timer -= s.dt;
        o.telegraph = clamp01(1 - this.timer / GOBLIN.telegraph);
        if (this.timer <= 0) {
          o.strike = true;
          o.telegraph = 0;
          this.state = 'recover';
          this.timer = GOBLIN.recover;
        }
        break;
      case 'recover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.state = 'chase';
        break;
      default:
        this.state = 'chase';
        if (s.dist <= GOBLIN.reach && Math.abs(s.dy) < 1.9) {
          this.state = 'windup';
          this.timer = GOBLIN.telegraph;
          o.telegraph = 0.001;
        } else {
          o.move = 'chase';
        }
        break;
    }
    return o;
  }
}

export interface SlingerIntent {
  move: 'none' | 'approach' | 'retreat' | 'flee';
  telegraph: number;
  /** Loose a stone now: a ballistic, PARRYABLE projectile. */
  throwStone: boolean;
  parryable: true;
}

export class SlingerBrain {
  state: 'idle' | 'hold' | 'windup' | 'stagger' = 'idle';
  private timer = 0;
  private cooldown: number;
  private readonly out: SlingerIntent = { move: 'none', telegraph: 0, throwStone: false, parryable: true };

  constructor(phase = 0) {
    this.cooldown = 0.6 + clamp01(phase) * SLINGER.cooldown;
  }

  stagger(seconds: number): void {
    this.state = 'stagger';
    this.timer = Math.max(this.timer, seconds);
  }

  step(s: Sense): SlingerIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 0;
    o.throwStone = false;
    this.cooldown = Math.max(0, this.cooldown - s.dt);
    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'idle';
    }
    if (!s.hasTarget) {
      this.state = 'idle';
      return o;
    }
    if (s.hpFrac < SLINGER.fleeBelow) {
      this.state = 'hold';
      o.move = 'flee';
      return o;
    }
    if (this.state === 'windup') {
      this.timer -= s.dt;
      o.telegraph = clamp01(1 - this.timer / SLINGER.telegraph);
      if (this.timer <= 0) {
        o.throwStone = true;
        o.telegraph = 0;
        this.cooldown = SLINGER.cooldown;
        this.state = 'hold';
      }
      return o;
    }
    this.state = 'hold';
    // Keep the player in the 10-16 band: too close and the cleavers are needed, too far and it misses.
    if (s.dist < SLINGER.holdMin) o.move = 'retreat';
    else if (s.dist > SLINGER.holdMax) o.move = 'approach';
    if (this.cooldown <= 0 && s.visible && s.dist <= SLINGER.range && s.dist >= 3) {
      this.state = 'windup';
      this.timer = SLINGER.telegraph;
      o.telegraph = 0.001;
      o.move = 'none';
    }
    return o;
  }
}

// ---------------------------------------------------------------------------- Stone Guardian

export type GuardianState =
  | 'dormant' | 'idle' | 'slamWindup' | 'slamRecover' | 'orbWindup' | 'volley' | 'watch'
  | 'chargeWindup' | 'charging' | 'selfStun' | 'exposed' | 'leapWindup' | 'leaping';

export interface GuardianSlam {
  /** The shield does NOTHING against the slam: dash, jump or fly out of the ring. */
  unblockable: true;
  radius: number;
  damage: number;
  /** Seconds of red-gold ring the player was given. */
  telegraph: number;
  crater: number;
}

export interface GuardianOrb {
  /** A GOLD parry sends it back. */
  parryable: true;
  index: number;
  of: number;
  damage: number;
  reflectDamage: number;
  speed: number;
}

export interface GuardianIntent {
  move: 'none' | 'approach' | 'charge';
  telegraph: 'none' | 'slam' | 'orbs' | 'charge';
  /** 0..1 progress of the current telegraph. */
  telegraphFrac: number;
  slam: GuardianSlam | null;
  orb: GuardianOrb | null;
  /** Crater-leap: true on the single frame the wind-up ends (the body hops now). */
  leap: boolean;
  /** Crater-leap: the shockwave on the frame it lands. Unblockable like the slam, but `crater` is 0. */
  landing: GuardianSlam | null;
  /** Core exposed: stunned, takes `damageMult`. */
  exposed: boolean;
  stunned: boolean;
  phase: 1 | 2;
  /** True on the single frame phase 2 begins. */
  enraged: boolean;
  damageMult: number;
}

export class GuardianBrain {
  state: GuardianState = 'dormant';
  phase: 1 | 2 = 1;
  private timer = 0;
  private telegraphTotal = 1;
  private slamsLeft = 0;
  private slamsInARow = 0;
  private volleySize = 0;
  private fired = 0;
  private reflected = 0;
  private readonly out: GuardianIntent = {
    move: 'none', telegraph: 'none', telegraphFrac: 0, slam: null, orb: null, leap: false, landing: null, exposed: false, stunned: false,
    phase: 1, enraged: false, damageMult: 1,
  };

  get volley(): number {
    return this.phase === 2 ? GUARDIAN.volleyPhase2 : GUARDIAN.volley;
  }

  /** The player GOLD-parried one orb of the current volley back at the core. */
  onOrbReflected(): void {
    if (this.state !== 'volley' && this.state !== 'watch') return;
    this.reflected++;
    // The whole volley came back: the core cracks open.
    if (this.reflected >= this.volleySize && this.fired >= this.volleySize) this.expose();
  }

  private expose(): void {
    this.state = 'exposed';
    this.timer = GUARDIAN.exposedSeconds;
  }

  /** The charge ran into a wall, the player, or out of room. */
  onChargeImpact(): void {
    if (this.state !== 'charging') return;
    this.state = 'selfStun';
    this.timer = GUARDIAN.selfStun;
  }

  /**
   * Start a crater-leap (`guardianEscape` said so): 0.9 s of ring at the landing spot, the hop,
   * then a shockwave that carves nothing. Only out of `idle`; returns false when it is busy.
   */
  beginLeap(): boolean {
    if (this.state !== 'idle') return false;
    this.slamsInARow = 0;
    this.state = 'leapWindup';
    this.timer = this.telegraphTotal = GUARDIAN.leapTelegraph;
    return true;
  }

  reset(): void {
    this.state = 'dormant';
    this.phase = 1;
    this.timer = 0;
    this.slamsInARow = 0;
  }

  private toIdle(): void {
    this.state = 'idle';
    this.timer = this.phase === 2 ? GUARDIAN.idlePhase2 : GUARDIAN.idle;
  }

  private beginSlam(telegraph: number): void {
    this.state = 'slamWindup';
    this.timer = this.telegraphTotal = telegraph;
  }

  step(s: Sense): GuardianIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 'none';
    o.telegraphFrac = 0;
    o.slam = null;
    o.orb = null;
    o.leap = false;
    o.landing = null;
    o.enraged = false;
    if (this.phase === 1 && s.hpFrac <= GUARDIAN.phase2At && this.state !== 'dormant') {
      this.phase = 2;
      o.enraged = true;
    }
    switch (this.state) {
      case 'dormant':
        if (s.hasTarget && s.dist <= GUARDIAN.wakeRange) this.toIdle();
        break;
      case 'idle':
        if (!s.hasTarget) {
          this.state = 'dormant';
          break;
        }
        this.timer -= s.dt;
        if (s.dist > 3.5) o.move = 'approach';
        if (this.timer > 0) break;
        if (s.dist <= GUARDIAN.slamRadius + 0.5 && this.slamsInARow < 2) {
          this.slamsInARow++;
          this.slamsLeft = this.phase === 2 ? 1 : 0;
          this.beginSlam(GUARDIAN.slamTelegraph);
        } else if (s.dist >= GUARDIAN.chargeFrom || !s.visible) {
          this.slamsInARow = 0;
          this.state = 'chargeWindup';
          this.timer = this.telegraphTotal = GUARDIAN.chargeTelegraph;
        } else {
          this.slamsInARow = 0;
          this.state = 'orbWindup';
          this.timer = this.telegraphTotal = GUARDIAN.orbTelegraph;
        }
        break;
      case 'slamWindup':
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          o.slam = {
            unblockable: true, radius: GUARDIAN.slamRadius, damage: GUARDIAN.slamDamage,
            telegraph: this.telegraphTotal, crater: GUARDIAN.slamCrater,
          };
          o.telegraph = 'none';
          if (this.slamsLeft > 0) {
            // Phase 2: a second ring straight after the first.
            this.slamsLeft--;
            this.beginSlam(GUARDIAN.slamFollowTelegraph);
          } else {
            this.state = 'slamRecover';
            this.timer = GUARDIAN.slamRecover;
          }
        }
        break;
      case 'slamRecover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'orbWindup':
        this.timer -= s.dt;
        o.telegraph = 'orbs';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          this.state = 'volley';
          this.volleySize = this.volley;
          this.fired = 0;
          this.reflected = 0;
          this.timer = 0;
        }
        break;
      case 'volley':
        this.timer -= s.dt;
        o.telegraph = 'orbs';
        o.telegraphFrac = 1;
        if (this.timer <= 0) {
          o.orb = {
            parryable: true, index: this.fired, of: this.volleySize, damage: GUARDIAN.orbDamage,
            reflectDamage: GUARDIAN.orbReflectDamage, speed: GUARDIAN.orbSpeed,
          };
          this.fired++;
          this.timer = this.phase === 2 ? GUARDIAN.orbGapPhase2 : GUARDIAN.orbGap;
          if (this.fired >= this.volleySize) {
            this.state = 'watch';
            this.timer = GUARDIAN.watch;
          }
        }
        break;
      case 'watch':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'chargeWindup':
        this.timer -= s.dt;
        o.telegraph = 'charge';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          this.state = 'charging';
          this.timer = GUARDIAN.chargeMax;
        }
        break;
      case 'charging':
        this.timer -= s.dt;
        o.move = 'charge';
        if (this.timer <= 0) this.onChargeImpact();
        break;
      case 'selfStun':
      case 'exposed':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'leapWindup':
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          o.leap = true;
          this.state = 'leaping';
          this.timer = GUARDIAN.leapSeconds;
        }
        break;
      case 'leaping':
        // Fists stay overhead through the arc; the ring stays on the floor where it comes down.
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = 1;
        if (this.timer <= 0) {
          o.telegraph = 'none';
          o.landing = {
            unblockable: true, radius: GUARDIAN.leapRadius, damage: GUARDIAN.slamDamage,
            telegraph: GUARDIAN.leapTelegraph, crater: 0,
          };
          this.state = 'slamRecover';
          this.timer = GUARDIAN.slamRecover;
        }
        break;
    }
    o.exposed = this.state === 'exposed';
    o.stunned = this.state === 'exposed' || this.state === 'selfStun';
    o.phase = this.phase;
    o.damageMult = o.exposed ? GUARDIAN.exposedDamageMult : 1;
    return o;
  }
}

// ---------------------------------------------------------------------------- Stone Guardian: crater-leap

/** The hall's open fighting floor (`manifest.cave.arena`): centre, feet height of the floor, radius. */
export interface GuardianArena {
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** The Guardian's own stall timer. The body's unstuck watchdog cannot serve: every re-aim resets it. */
export interface GuardianProgress {
  /** Seconds until it may leap again. */
  cooldown: number;
  /** Seconds it has wanted to close in without getting anywhere (held, not reset, through its attacks). */
  stalled: number;
  /** Closest it has been to its target since the timer last restarted. */
  best: number;
  /** Where it stood when the timer last restarted. */
  ax: number;
  az: number;
}

export function createGuardianProgress(): GuardianProgress {
  return { cooldown: 0, stalled: 0, best: Infinity, ax: 0, az: 0 };
}

export interface GuardianEscapeInput {
  dt: number;
  state: GuardianState;
  /** A hop arc is still playing on the body. */
  hopping: boolean;
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  arena: GuardianArena;
  /** It is trying to close in on its target and has not arrived. */
  seeking: boolean;
  /** The latest route search for that approach found no way (`NpcBody.planState`). */
  unreachable: boolean;
  /** Horizontal distance to the target. */
  dist: number;
}

/** Standing in a hole in the arena floor: feet more than `pitDepth` below it, inside the ring. */
export function guardianPitted(x: number, y: number, z: number, arena: GuardianArena): boolean {
  return y < arena.y - GUARDIAN.pitDepth && Math.hypot(x - arena.x, z - arena.z) <= arena.radius;
}

/**
 * Feet height the approach aims for: the arena floor, never its own pit level. Only a Guardian
 * that has walked down out of the hall (low, and outside the ring) aims at its own level.
 */
export function guardianGoalY(x: number, y: number, z: number, arena: GuardianArena): number {
  return y >= arena.y - GUARDIAN.pitDepth || guardianPitted(x, y, z, arena) ? arena.y : y;
}

function restartProgress(p: GuardianProgress, i: GuardianEscapeInput): void {
  p.stalled = 0;
  p.best = i.dist;
  p.ax = i.x;
  p.az = i.z;
}

/**
 * Should the Guardian leap out? Call once a frame. It is stuck when it stands in a pit in the
 * arena floor, or (while closing in) when no route exists or it has got nowhere for
 * `stallSeconds`: neither `stallCloser` nearer its target nor `stallMove` from where it stood.
 * Only ever out of `idle`, so never during a wind-up, an attack, a charge, a stun or a leap, and
 * not within `leapCooldown` of the last landing.
 */
export function guardianEscape(i: GuardianEscapeInput, p: GuardianProgress): 'none' | 'leap' {
  const leaping = i.state === 'leapWindup' || i.state === 'leaping' || i.hopping;
  if (!leaping && p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - i.dt);
  if (i.state !== 'idle' || i.hopping) return 'none';
  let stuck = guardianPitted(i.x, i.y, i.z, i.arena);
  if (!i.seeking) restartProgress(p, i);
  else {
    if (i.dist <= p.best - GUARDIAN.stallCloser || Math.hypot(i.x - p.ax, i.z - p.az) >= GUARDIAN.stallMove) restartProgress(p, i);
    else p.stalled += i.dt;
    if (i.unreachable || p.stalled >= GUARDIAN.stallSeconds) stuck = true;
  }
  if (!stuck || p.cooldown > 0) return 'none';
  p.cooldown = GUARDIAN.leapCooldown;
  restartProgress(p, i);
  return 'leap';
}

/**
 * Where a crater-leap comes down: the arena-floor cell nearest the Guardian (at least `leapMin`
 * away, so the leap goes somewhere), leaning toward its target, whose whole 3 x 3 footing is
 * standable at the arena floor height — so never in a crater or on its crumbling lip. Null when
 * no such floor is left. `standable` is `Pathfinder.isStandable` on the live world.
 */
export function guardianLanding(
  arena: GuardianArena,
  from: { x: number; z: number },
  toward: { x: number; z: number },
  standable: (x: number, y: number, z: number) => boolean,
): { x: number; y: number; z: number } | null {
  const reach = arena.radius - 1.5; // the footing stays inside the ring
  const x0 = Math.floor(arena.x - reach), x1 = Math.ceil(arena.x + reach);
  const z0 = Math.floor(arena.z - reach), z1 = Math.ceil(arena.z + reach);
  let best: { x: number; y: number; z: number } | null = null;
  let bestScore = Infinity;
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cz = z + 0.5;
      if (Math.hypot(cx - arena.x, cz - arena.z) > reach) continue;
      const far = Math.hypot(cx - from.x, cz - from.z);
      if (far < GUARDIAN.leapMin) continue;
      const score = far + GUARDIAN.leapBias * Math.hypot(cx - toward.x, cz - toward.z);
      if (score >= bestScore) continue;
      let sound = true;
      for (let dz = -1; dz <= 1 && sound; dz++) for (let dx = -1; dx <= 1; dx++) if (!standable(x + dx, arena.y, z + dz)) {
        sound = false;
        break;
      }
      if (!sound) continue;
      bestScore = score;
      best = { x, y: arena.y, z };
    }
  return best;
}

/**
 * Extra height to DRAW a crater-leap at, on top of the body's hop arc (`NpcBody.renderPosition`).
 * That arc ramps straight from take-off to landing, which is right for a rocket crater but, out
 * of a pit deeper than `leapArcDepth`, runs through the rock under the rim. The depth beyond
 * `leapArcDepth` is climbed in the first `leapClimb` of the way across instead, so the Guardian
 * comes up out of the hole before it travels. `rise` = landing height minus take-off height,
 * `across` = 0..1 of the horizontal way. Zero at both ends: take-off and landing do not move.
 */
export function guardianLeapLift(rise: number, across: number): number {
  const extra = rise - GUARDIAN.leapArcDepth;
  if (!(extra > 0)) return 0;
  const s = Math.min(1, Math.max(0, across));
  const left = 1 - Math.min(1, s / GUARDIAN.leapClimb);
  return extra * (1 - left * left - s);
}
