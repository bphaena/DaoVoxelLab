/**
 * fightCraft — the three things every humanoid fighter does between blows, shared by the guard
 * brain and the road-foe brain (bandits, duelists). PURE: no three.js, no world, no RNG. Choices
 * come from timers, ids and range bands only.
 *
 *   strafe   circle the opponent at 3.0 to 4.5 units. The side is the fighter's id parity; it
 *            flips every 1.8 s of circling, or at once when the step ran into a wall.
 *   block    raised when the opponent starts a swing inside reach and the block is ready
 *            (2.5 s re-arm). Held while the swings keep coming, 1.2 s at most, then dropped.
 *   heavy    the crimson blow: after two normal attacks, or at once against a held shield.
 *
 * And `bareHit`: how a body with no guard at all (a wolf, a boar, a goblin, a slime) takes a blow.
 */
import { hitOf, resolveHit, type Guard, type Outcome } from '../combat/impact';

type HitInfo = Parameters<typeof hitOf>[1];
type Point = Parameters<typeof hitOf>[2];

/** No gauge, no block. */
const BARE: Guard = { strain: 0, maxStrain: 0, blocking: false, facing: 0, committed: false, staggered: 0 };

/**
 * A blow on a fighter with no guard: it lands whole and the body answers its weight. A light
 * blow makes it flinch, unless it is `committed` to a blow of its own; anything heavier makes it
 * reel. There is no Strain to fill, so it is never Guard-Broken. `at` is the body's position.
 */
export function bareHit(amount: number, info: HitInfo, at: Point, committed: boolean, hp: number): Outcome {
  BARE.committed = committed;
  BARE.hp = hp;
  return resolveHit(hitOf(amount, info, at), BARE, at);
}

export const CRAFT = {
  /** Circling band (horizontal distance to the opponent) and how often the side flips. */
  strafeMin: 3.0, strafeMax: 4.5, strafeFlip: 1.8,
  /** Length of one step along the circle the owner asks the body to walk. */
  strafeStep: 1.7,
  /** Block: re-arm after it drops, longest hold, frontal arc and what still gets through. */
  blockRearm: 2.5, blockHold: 1.2, blockArcDeg: 120, blockFrac: 0.2,
  /** A swing this young has "just started"; the block stays up until the last swing is this old. */
  swingFresh: 0.15, swingLinger: 0.45,
  /** The opponent's blade reaches this far: only a swing inside it is worth a block. */
  blockReach: 4.8,
  /** The heavy: wind-up, recovery (the punish window), knock, and how many normals come first. */
  heavyTelegraph: 0.8, heavyRecover: 0.9, heavyKnock: 8, heavyAfter: 2,
  /** A bandit's one retreat: below this health, out to this range, for this long. */
  retreatBelow: 0.3, retreatTo: 6, retreatSeconds: 1.5,
} as const;

/** Cosine of half the frontal block arc (120 degrees across). */
export const BLOCK_ARC_COS = Math.cos((CRAFT.blockArcDeg / 2) * (Math.PI / 180));

/** The block and its re-arm clock. */
export class BlockTimer {
  up = false;
  /** Seconds until the block may be raised again. */
  cooldown = 0;
  /** Seconds the block has been held. */
  held = 0;

  /**
   * One frame. `free` = the fighter is able to block at all (not attacking, not staggered);
   * `swingAge` = seconds since the opponent's latest swing began; `inReach` = that swing can
   * reach. Returns whether the block is up after this frame.
   */
  step(dt: number, free: boolean, swingAge: number, inReach: boolean): boolean {
    if (this.up) {
      this.held += dt;
      if (!free || this.held >= CRAFT.blockHold || swingAge > CRAFT.swingLinger) this.drop();
    } else {
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (free && this.cooldown <= 0 && inReach && swingAge <= CRAFT.swingFresh) {
        this.up = true;
        this.held = 0;
      }
    }
    return this.up;
  }

  /** Lower the block now (an attack begins, a stagger lands). The re-arm clock starts. */
  drop(): void {
    if (!this.up) return;
    this.up = false;
    this.held = 0;
    this.cooldown = CRAFT.blockRearm;
  }

  reset(): void {
    this.up = false;
    this.held = 0;
    this.cooldown = 0;
  }
}

/** Which way round the fighter circles. */
export class StrafeSide {
  side: 1 | -1;
  private t = 0;

  constructor(id = 0) {
    this.side = (Math.abs(Math.floor(id)) & 1) === 1 ? 1 : -1;
  }

  /** One frame of circling. `probeFailed` = the last step had nowhere to go. */
  step(dt: number, probeFailed: boolean): 1 | -1 {
    this.t += dt;
    if (probeFailed || this.t >= CRAFT.strafeFlip) {
      this.side = this.side === 1 ? -1 : 1;
      this.t = 0;
    }
    return this.side;
  }
}

/** Keep the band: +1 = back off (too close), -1 = close in (too far), 0 = hold the range. */
export function strafeRadial(dist: number): -1 | 0 | 1 {
  return dist < CRAFT.strafeMin ? 1 : dist > CRAFT.strafeMax ? -1 : 0;
}

/**
 * Where one strafe step from (px, pz) around (tx, tz) leads: along the circle on `side`, and in
 * or out by `radial` to hold the band. Writes `out` and returns it.
 */
export function strafePoint(
  px: number, pz: number, tx: number, tz: number, side: number, radial: number, out: { x: number; z: number },
  step: number = CRAFT.strafeStep,
): { x: number; z: number } {
  let ux = px - tx, uz = pz - tz;
  const d = Math.hypot(ux, uz);
  if (d < 1e-4) {
    ux = 1;
    uz = 0;
  } else {
    ux /= d;
    uz /= d;
  }
  // Tangent to the circle (left of the outward direction for side +1), plus the radial correction.
  const sx = -uz * side + ux * radial * 0.8, sz = ux * side + uz * radial * 0.8;
  const len = Math.hypot(sx, sz) || 1;
  out.x = px + (sx / len) * step;
  out.z = pz + (sz / len) * step;
  return out;
}

/** The next attack is the heavy: two normals have been thrown, or the opponent hides behind a shield. */
export function wantsHeavy(normals: number, shielding: boolean): boolean {
  return shielding || normals >= CRAFT.heavyAfter;
}
