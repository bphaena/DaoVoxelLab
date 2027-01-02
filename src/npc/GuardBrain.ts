/**
 * GuardBrain (plan §4.1) — the real-time fighting brain of a village guard. PURE: it only decides;
 * `Guards.ts` moves the body, throws the bolt and checks the player's shield.
 *
 *   calm     walk the beat (the sim drives the body)
 *   warned   run over, "Halt!", 3 s of grace, then watch
 *   hostile  spear thrust up close (0.45 s telegraph, blockable + parryable), a LED Qi bolt at
 *            range / at a roof / at a flyer (0.6 s telegraph, crater radius 0), and pursuit that
 *            does not let go:
 *              qinggong leap  up to a roof, roof to roof, and down off a roof - whenever the
 *                             target is above him or there is no way to WALK to it (2.2 s
 *                             cooldown, 19 voxels of reach; further than that he leaps as far
 *                             toward the target as he can and chains the next one)
 *              blitz          a short sprint burst that closes a few open metres into a thrust
 *              strafe         between blows he circles at 3.0 to 4.5 units (side by id parity,
 *                             flipped every 1.8 s or when the step meets a wall)
 *              block          raised when the target starts a swing inside reach (2.5 s re-arm,
 *                             held 1.2 s at most, frontal 120 degrees)
 *              overhead       the HEAVY: crimson, 0.80 s wind-up, cannot be blocked or parried,
 *                             0.9 s recovery. After two thrusts, or at once against a held shield
 *   raid     the same weapons, turned on the monsters at the granary (no strafe, block or heavy)
 */
import type { MartialIntent } from '../sim/techniques/intents';
import { BlockTimer, CRAFT, StrafeSide, strafeRadial, wantsHeavy } from './fightCraft';

export const GUARD = {
  hp: 120,
  thrustReach: 2.2, thrustTelegraph: 0.45, thrustDamage: 12, thrustRecover: 0.55, thrustVsMonster: 12,
  boltTelegraph: 0.6, boltSpeed: 30, boltDamage: 8, boltVsMonster: 7, boltMinRange: 5, boltRange: 40, boltCooldown: 1.7,
  /** With a way to run at the target he would rather close than stand and shoot: bolts come this far apart. */
  boltCooldownOnFoot: 3.6, boltMinRangeOnFoot: 12,
  /** Guards never wreck their own town. */
  boltCrater: 0,
  boltReflectDamage: 30,
  /** Qinggong: horizontal reach, how far up, and the cooldown between chained leaps. */
  leapHorizontal: 19, leapUp: 12, leapCooldown: 2.2,
  /** A leap to a level or lower perch is only worth it from this far (closer, he just walks). */
  leapMinDist: 3,
  /** Blitz: a burst of `blitzMult` x sprint for `blitzSeconds`, from `blitzMin`..`blitzMax` voxels on the level. */
  blitzMin: 4.5, blitzMax: 18, blitzMult: 1.9, blitzSeconds: 0.6, blitzCooldown: 2.6,
  graceSeconds: 3, haltRange: 12, parryStagger: 1.6,
  sprint: 1.9,
  /** The overhead (heavy): damage and reach. Wind-up, recovery and knock are `CRAFT`'s. */
  heavyDamage: 18, heavyReach: 2.6,
  /** One spell of circling between attacks, and how far the target may run before he gives chase. */
  strafeSeconds: 1.4, strafeLeash: 8, strafeSpeed: 1.0,
  /** The Strain a guard's block can take before a Guard Break. */
  maxStrain: 100,
} as const;

/**
 * What each of a guard's arts IS, as a master reads it (plan §7.6): the thrust is a lunge, the
 * bolt a Qi projectile, the overhead a smash. The tell shows it, and a technique that answers it
 * can cancel it.
 */
export const GUARD_ARTS: Readonly<Record<'thrust' | 'bolt' | 'heavy', MartialIntent>> = {
  thrust: 'rushing_lunge', bolt: 'qi_projectile', heavy: 'heavy_smash',
};

export type GuardMode = 'calm' | 'warned' | 'hostile' | 'raid';

export interface GuardSense {
  dt: number;
  mode: GuardMode;
  /** Horizontal distance to the target. */
  dist: number;
  /** Target feet height minus own feet height. */
  dy: number;
  visible: boolean;
  /** The target is flying / hovering (no ground under it to walk to). */
  airborne: boolean;
  onGround: boolean;
  /**
   * There is no way to walk to the target (it is on another roof, down in the street below a
   * drop, across a gap), or only a very long way round.
   */
  blocked?: boolean;
  /** The guard is in the middle of a leap (its arc is still playing). */
  midLeap?: boolean;
  /** Seconds since the target began its latest swing (0 on the frame it starts; omit = none). */
  swingAge?: number;
  /** The target is holding a shield up. */
  shielding?: boolean;
  /** The last strafe step had nowhere to go (a wall, a drop). */
  strafeBlocked?: boolean;
}

export interface GuardIntent {
  move: 'none' | 'approach' | 'strafe';
  /** While strafing: which way round (+1 / -1), and +1 back off / -1 close in / 0 hold the range. */
  strafeSide: 1 | -1;
  radial: -1 | 0 | 1;
  /** The block is up this frame. */
  block: boolean;
  telegraph: 'none' | 'thrust' | 'bolt' | 'heavy';
  telegraphFrac: number;
  /** Lands / leaves the hand this frame. */
  thrust: boolean;
  bolt: boolean;
  heavy: boolean;
  /** Leap now: onto the target's perch if it is in reach, else as far toward it as he can. */
  leap: boolean;
  /** Speed multiplier on top of the sprint (1, or `GUARD.blitzMult` during a blitz). */
  sprint: number;
  /** A blitz starts this frame. */
  blitz: boolean;
  /** Shout "Halt!" now (once per warning). */
  halt: boolean;
  /** The 3 s of grace are over and the culprit is still here. */
  graceOver: boolean;
}

export class GuardBrain {
  state: 'idle' | 'approach' | 'halt' | 'thrust' | 'bolt' | 'heavy' | 'recover' | 'strafe' | 'block' | 'stagger' = 'idle';
  private timer = 0;
  private total = 1;
  private leapCd = 0;
  private boltCd = 0;
  private blitzCd = 0;
  private blitzT = 0;
  private boltOnFoot = false;
  private grace = 0;
  private halted = false;
  /** A flinch or a reel (he may still get his block up), as opposed to a parry or a Guard Break. */
  private soft = false;
  /** Normal attacks thrown since the last heavy. */
  private normals = 0;
  private strafeT = 0;
  /** The attack he is recovering from was a blow (not a bolt): he circles next. */
  private melee = false;
  /** Seconds after his own attack in which he cannot block: the punish window. */
  private open = 0;
  private readonly guard = new BlockTimer();
  private readonly circle: StrafeSide;
  private readonly out: GuardIntent = {
    move: 'none', strafeSide: 1, radial: 0, block: false, telegraph: 'none', telegraphFrac: 0, thrust: false, bolt: false, heavy: false,
    leap: false, sprint: 1, blitz: false, halt: false, graceOver: false,
  };

  /** `id` picks the side he circles on (parity), so two guards do not mirror each other by chance. */
  constructor(id = 0) {
    this.circle = new StrafeSide(id);
  }

  /** Mid wind-up of the heavy: a light hit does not stop it. */
  get committed(): boolean {
    return this.state === 'heavy';
  }

  /** A GOLD-parried spear or a Guard Break leaves the guard wide open. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.soft = false;
    this.timer = Math.max(this.timer, seconds);
    this.guard.drop();
  }

  /** A blow that got through: the attack he was winding up is lost and he reels for `seconds`. */
  reel(seconds: number): void {
    if (this.state === 'stagger' && !this.soft) return;
    this.timer = this.state === 'stagger' ? Math.max(this.timer, seconds) : seconds;
    this.state = 'stagger';
    this.soft = true;
  }

  /**
   * A feint (M2 plan §7.7): the art he is winding up becomes `art`, thrown `seconds` from now.
   * No dice are drawn and no cooldown moves. False when he is not winding anything up.
   */
  feintTo(art: 'thrust' | 'bolt' | 'heavy', seconds: number): boolean {
    if (this.state !== 'thrust' && this.state !== 'bolt' && this.state !== 'heavy') return false;
    this.state = art;
    this.timer = this.total = seconds;
    return true;
  }

  /** The leap he just decided on had nowhere to land: try again in a moment, not a full cooldown. */
  cancelLeap(): void {
    this.leapCd = Math.min(this.leapCd, 0.4);
  }

  reset(): void {
    this.state = 'idle';
    this.timer = 0;
    this.grace = 0;
    this.halted = false;
    this.blitzT = 0;
    this.normals = 0;
    this.strafeT = 0;
    this.melee = false;
    this.open = 0;
    this.soft = false;
    this.guard.reset();
  }

  step(s: GuardSense): GuardIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 'none';
    o.telegraphFrac = 0;
    o.thrust = o.bolt = o.heavy = o.leap = o.blitz = o.halt = o.graceOver = o.block = false;
    o.sprint = 1;
    o.radial = 0;
    o.strafeSide = this.circle.side;
    this.leapCd = Math.max(0, this.leapCd - s.dt);
    this.boltCd = Math.max(0, this.boltCd - s.dt);
    this.blitzCd = Math.max(0, this.blitzCd - s.dt);
    this.blitzT = Math.max(0, this.blitzT - s.dt);
    this.open = Math.max(0, this.open - s.dt);

    // ---- block: only against the culprit, only on his feet, never mid attack or wide open
    const duel = s.mode === 'hostile';
    const st = this.state;
    const free = duel && this.open <= 0 && !s.midLeap && Math.abs(s.dy) <= 1.6
      && (st === 'approach' || st === 'strafe' || st === 'block' || st === 'idle' || (st === 'stagger' && this.soft));
    if (this.guard.step(s.dt, free, s.swingAge ?? 99, s.dist <= CRAFT.blockReach)) {
      this.state = 'block';
      this.blitzT = 0;
      o.block = true;
      return o;
    }
    if (this.state === 'block') this.state = 'approach';

    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'idle';
    }
    if (s.mode === 'calm') {
      this.reset();
      return o;
    }
    if (s.mode === 'warned') {
      // Run over, shout, give them a moment. No blows while it is only a warning.
      if (this.state === 'thrust' || this.state === 'bolt' || this.state === 'heavy' || this.state === 'recover' || this.state === 'strafe') this.state = 'approach';
      if (s.dist > 4.5) o.move = 'approach';
      if (!this.halted && s.dist <= GUARD.haltRange && s.visible) {
        this.halted = true;
        this.grace = GUARD.graceSeconds;
        o.halt = true;
        this.state = 'halt';
      } else if (this.halted && this.grace > 0) {
        this.grace -= s.dt;
        if (this.grace <= 0) o.graceOver = true;
      }
      return o;
    }

    // ---- hostile / raid: fight
    this.halted = true;
    switch (this.state) {
      case 'thrust':
        this.timer -= s.dt;
        o.telegraph = 'thrust';
        o.telegraphFrac = Math.min(1, 1 - this.timer / this.total);
        if (this.timer <= 0) {
          o.thrust = true;
          o.telegraph = 'none';
          this.state = 'recover';
          this.timer = this.open = GUARD.thrustRecover;
          this.normals++;
          this.melee = true;
        }
        return o;
      case 'heavy':
        this.timer -= s.dt;
        o.telegraph = 'heavy';
        o.telegraphFrac = Math.min(1, 1 - this.timer / this.total);
        if (this.timer <= 0) {
          o.heavy = true;
          o.telegraph = 'none';
          this.state = 'recover';
          this.timer = this.open = CRAFT.heavyRecover;
          this.normals = 0;
          this.melee = true;
        }
        return o;
      case 'bolt':
        this.timer -= s.dt;
        o.telegraph = 'bolt';
        o.telegraphFrac = Math.min(1, 1 - this.timer / this.total);
        if (this.timer <= 0) {
          o.bolt = true;
          o.telegraph = 'none';
          this.boltCd = this.boltOnFoot ? GUARD.boltCooldownOnFoot : GUARD.boltCooldown;
          this.state = 'recover';
          this.timer = 0.35;
        }
        return o;
      case 'recover':
        this.timer -= s.dt;
        if (this.timer > 0) return o;
        // Between blows he circles (the culprit only: a raider is simply speared again).
        if (duel && this.melee && s.visible && !s.airborne && !s.blocked && Math.abs(s.dy) <= 1.6 && s.dist <= GUARD.strafeLeash) {
          this.melee = false;
          this.state = 'strafe';
          this.strafeT = GUARD.strafeSeconds;
          o.move = 'strafe';
          o.radial = strafeRadial(s.dist);
          return o;
        }
        this.melee = false;
        this.state = 'approach';
        break;
      case 'strafe':
        this.strafeT -= s.dt;
        if (!duel || this.strafeT <= 0 || !s.visible || s.airborne || s.blocked || Math.abs(s.dy) > 1.6 || s.dist > GUARD.strafeLeash) {
          this.strafeT = 0;
          this.state = 'approach';
          break;
        }
        o.move = 'strafe';
        o.strafeSide = this.circle.step(s.dt, !!s.strafeBlocked);
        o.radial = strafeRadial(s.dist);
        return o;
      default:
        this.state = 'approach';
        break;
    }

    // Still in the air from a leap: land first.
    if (s.midLeap) return o;

    const high = s.dy > 1.6;
    const level = Math.abs(s.dy) <= 1.6;
    if (s.dist <= GUARD.thrustReach && level) {
      this.blitzT = 0;
      if (duel && wantsHeavy(this.normals, !!s.shielding)) {
        this.state = 'heavy';
        this.timer = this.total = CRAFT.heavyTelegraph;
        o.telegraph = 'heavy';
        return o;
      }
      this.state = 'thrust';
      this.timer = this.total = GUARD.thrustTelegraph;
      o.telegraph = 'thrust';
      return o;
    }
    // Qinggong: up to the roof they think is safe, across to the next roof, down into the street.
    // Above him he always leaps; level or below only when his feet cannot take him there.
    const noWay = !!s.blocked && (s.dist > GUARD.leapMinDist || !level);
    if ((high || noWay) && !s.airborne && s.onGround && this.leapCd <= 0 && s.dy <= GUARD.leapUp
      && (s.dist <= GUARD.leapHorizontal || noWay)) {
      this.leapCd = GUARD.leapCooldown;
      this.blitzT = 0;
      o.leap = true;
      return o;
    }
    // Blitz: open ground between them, a way to run it - close it in a burst and arrive thrusting.
    if (this.blitzT > 0) {
      o.sprint = GUARD.blitzMult;
      if (s.dist > GUARD.thrustReach * 0.75) o.move = 'approach';
      return o;
    }
    if (level && !s.blocked && !s.airborne && s.onGround && s.visible && this.blitzCd <= 0
      && s.dist >= GUARD.blitzMin && s.dist <= GUARD.blitzMax) {
      this.blitzCd = GUARD.blitzCooldown;
      this.blitzT = GUARD.blitzSeconds;
      o.blitz = true;
      o.sprint = GUARD.blitzMult;
      o.move = 'approach';
      return o;
    }
    // Nothing between them but ground he can run: a bolt is a shot on the way in from afar, not a
    // siege. Inside `boltMinRangeOnFoot` he keeps running instead of stopping to aim.
    const onFoot = level && !s.blocked && !s.airborne;
    if ((s.dist > (onFoot ? GUARD.boltMinRangeOnFoot : GUARD.boltMinRange) || high || s.airborne)
      && s.visible && s.dist <= GUARD.boltRange && this.boltCd <= 0) {
      this.state = 'bolt';
      this.timer = this.total = GUARD.boltTelegraph;
      this.boltOnFoot = onFoot;
      o.telegraph = 'bolt';
      return o;
    }
    if (s.dist > GUARD.thrustReach * 0.75) o.move = 'approach';
    return o;
  }
}
