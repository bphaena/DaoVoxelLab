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
  | 'chargeWindup' | 'charging' | 'selfStun' | 'exposed';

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
    move: 'none', telegraph: 'none', telegraphFrac: 0, slam: null, orb: null, exposed: false, stunned: false,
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
    }
    o.exposed = this.state === 'exposed';
    o.stunned = this.state === 'exposed' || this.state === 'selfStun';
    o.phase = this.phase;
    o.damageMult = o.exposed ? GUARDIAN.exposedDamageMult : 1;
    return o;
  }
}
