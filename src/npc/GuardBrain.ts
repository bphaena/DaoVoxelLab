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
 *   raid     the same weapons, turned on the monsters at the granary
 */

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
} as const;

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
}

export interface GuardIntent {
  move: 'none' | 'approach';
  telegraph: 'none' | 'thrust' | 'bolt';
  telegraphFrac: number;
  /** Lands / leaves the hand this frame. */
  thrust: boolean;
  bolt: boolean;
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
  state: 'idle' | 'approach' | 'halt' | 'thrust' | 'bolt' | 'recover' | 'stagger' = 'idle';
  private timer = 0;
  private total = 1;
  private leapCd = 0;
  private boltCd = 0;
  private blitzCd = 0;
  private blitzT = 0;
  private boltOnFoot = false;
  private grace = 0;
  private halted = false;
  private readonly out: GuardIntent = {
    move: 'none', telegraph: 'none', telegraphFrac: 0, thrust: false, bolt: false, leap: false, sprint: 1, blitz: false, halt: false, graceOver: false,
  };

  /** A GOLD-parried spear leaves the guard wide open. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.timer = Math.max(this.timer, seconds);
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
  }

  step(s: GuardSense): GuardIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 'none';
    o.telegraphFrac = 0;
    o.thrust = o.bolt = o.leap = o.blitz = o.halt = o.graceOver = false;
    o.sprint = 1;
    this.leapCd = Math.max(0, this.leapCd - s.dt);
    this.boltCd = Math.max(0, this.boltCd - s.dt);
    this.blitzCd = Math.max(0, this.blitzCd - s.dt);
    this.blitzT = Math.max(0, this.blitzT - s.dt);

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
      if (this.state === 'thrust' || this.state === 'bolt' || this.state === 'recover') this.state = 'approach';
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
          this.timer = GUARD.thrustRecover;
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
        this.state = 'approach';
        break;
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
