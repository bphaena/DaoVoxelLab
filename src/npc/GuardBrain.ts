/**
 * GuardBrain (plan §4.1) — the real-time fighting brain of a village guard. PURE: it only decides;
 * `Guards.ts` moves the body, throws the bolt and checks the player's shield.
 *
 *   calm     walk the beat (the sim drives the body)
 *   warned   run over, "Halt!", 3 s of grace, then watch
 *   hostile  spear thrust up close (0.45 s telegraph, blockable + parryable), a LED Qi bolt at
 *            range / at a roof / at a flyer (0.6 s telegraph, crater radius 0), and a qinggong
 *            leap (4 s cooldown) so rooftops and a hover are never safe
 *   raid     the same weapons, turned on the monsters at the granary
 */

export const GUARD = {
  hp: 120,
  thrustReach: 2.2, thrustTelegraph: 0.45, thrustDamage: 12, thrustRecover: 0.55, thrustVsMonster: 12,
  boltTelegraph: 0.6, boltSpeed: 30, boltDamage: 8, boltVsMonster: 7, boltMinRange: 5, boltRange: 40, boltCooldown: 1.7,
  /** Guards never wreck their own town. */
  boltCrater: 0,
  boltReflectDamage: 30,
  leapHorizontal: 14, leapUp: 8, leapCooldown: 4,
  graceSeconds: 3, haltRange: 12, parryStagger: 1.6,
  sprint: 1.6,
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
}

export interface GuardIntent {
  move: 'none' | 'approach';
  telegraph: 'none' | 'thrust' | 'bolt';
  telegraphFrac: number;
  /** Lands / leaves the hand this frame. */
  thrust: boolean;
  bolt: boolean;
  /** Jump to the target's level now. */
  leap: boolean;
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
  private grace = 0;
  private halted = false;
  private readonly out: GuardIntent = {
    move: 'none', telegraph: 'none', telegraphFrac: 0, thrust: false, bolt: false, leap: false, halt: false, graceOver: false,
  };

  /** A GOLD-parried spear leaves the guard wide open. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.timer = Math.max(this.timer, seconds);
  }

  reset(): void {
    this.state = 'idle';
    this.timer = 0;
    this.grace = 0;
    this.halted = false;
  }

  step(s: GuardSense): GuardIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 'none';
    o.telegraphFrac = 0;
    o.thrust = o.bolt = o.leap = o.halt = o.graceOver = false;
    this.leapCd = Math.max(0, this.leapCd - s.dt);
    this.boltCd = Math.max(0, this.boltCd - s.dt);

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
          this.boltCd = GUARD.boltCooldown;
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

    const high = s.dy > 1.6;
    if (s.dist <= GUARD.thrustReach && Math.abs(s.dy) <= 1.6) {
      this.state = 'thrust';
      this.timer = this.total = GUARD.thrustTelegraph;
      o.telegraph = 'thrust';
      return o;
    }
    // Qinggong: up to the roof they think is safe.
    if (high && !s.airborne && s.onGround && this.leapCd <= 0 && s.dist <= GUARD.leapHorizontal && s.dy <= GUARD.leapUp + 4) {
      this.leapCd = GUARD.leapCooldown;
      o.leap = true;
      return o;
    }
    if ((s.dist > GUARD.boltMinRange || high || s.airborne) && s.visible && s.dist <= GUARD.boltRange && this.boltCd <= 0) {
      this.state = 'bolt';
      this.timer = this.total = GUARD.boltTelegraph;
      o.telegraph = 'bolt';
      return o;
    }
    if (s.dist > GUARD.thrustReach * 0.75) o.move = 'approach';
    return o;
  }
}
