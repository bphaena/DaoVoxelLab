/**
 * combatMath — pure combat maths (three.js math classes only, no DOM / WebGL), so it is
 * unit-testable in node. Every function guards zero-length vectors and zero divisions:
 * nothing here may ever return NaN.
 */
import { Vector3 } from 'three';

const EPS = 1e-6;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** GOLD parry = the shield was raised no longer than `window` seconds ago. */
export function isParry(shieldActive: boolean, shieldTime: number, window: number): boolean {
  return shieldActive && shieldTime >= 0 && shieldTime <= window;
}

/**
 * Anti-mash rule for the GOLD parry (the Sekiro rule). Lowering the shield starts a re-arm
 * cooldown; a raise that comes before it has run out is still a perfectly good block, but it is
 * not `armed`, so nothing it touches is reflected. Mashing RMB therefore never re-arms: every
 * release restarts the cooldown.
 */
export class ParryGate {
  /** Seconds the shield has been down (starts "long ago" so the first raise is armed). */
  sinceLowered = 1e9;
  /** The current raise may GOLD parry. */
  armed = false;
  private up = false;

  /** Advance one frame with the shield up or down. Returns true on the frame it goes up. */
  step(shieldUp: boolean, dt: number, cooldown: number): boolean {
    let raised = false;
    if (shieldUp && !this.up) {
      this.armed = this.sinceLowered >= Math.max(0, cooldown) - 1e-9;
      raised = true;
    } else if (!shieldUp && this.up) {
      this.sinceLowered = 0;
      this.armed = false;
    } else if (!shieldUp) {
      this.sinceLowered += Math.max(0, dt);
    }
    this.up = shieldUp;
    return raised;
  }

  /** 0 = ready to parry again, 1 = just lowered. */
  cooldownFrac(cooldown: number): number {
    if (this.up || !(cooldown > 0)) return 0;
    return clamp01(1 - this.sinceLowered / cooldown);
  }

  reset(): void {
    this.sinceLowered = 1e9;
    this.armed = false;
    this.up = false;
  }
}

/** GOLD parry with the anti-mash gate: inside the window AND this raise was armed. */
export function isGoldParry(shieldActive: boolean, shieldTime: number, window: number, armed: boolean): boolean {
  return armed && isParry(shieldActive, shieldTime, window);
}

/** Linear 1 -> 0 falloff from the blast centre out to `maxRadius` (0 beyond it). */
export function blastFalloff(distance: number, maxRadius: number): number {
  if (!(maxRadius > EPS) || !Number.isFinite(distance)) return 0;
  return clamp01(1 - Math.max(0, distance) / maxRadius);
}

/** How far (in blast radii) the rocket-jump push reaches. */
export const ROCKET_JUMP_REACH = 1.7;
/** Fraction of the force still applied right at the edge of the reach (keeps jumps punchy). */
const ROCKET_JUMP_FLOOR = 0.3;
/** Upward bias added to the (normalised) push direction before re-normalising. */
const ROCKET_JUMP_UP_BIAS = 0.45;

/**
 * Rocket-jump impulse: pushes the body away from the blast centre, biased upward, scaled by
 * distance falloff. Writes the impulse into `out` and returns the 0..1 strength (0 = out of reach).
 */
export function rocketJumpImpulse(
  blast: Vector3,
  bodyCenter: Vector3,
  blastRadius: number,
  force: number,
  out: Vector3,
): number {
  out.set(0, 0, 0);
  const reach = blastRadius * ROCKET_JUMP_REACH;
  if (!(reach > EPS) || !Number.isFinite(force)) return 0;
  const dx = bodyCenter.x - blast.x;
  const dy = bodyCenter.y - blast.y;
  const dz = bodyCenter.z - blast.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!Number.isFinite(dist) || dist >= reach) return 0;
  if (dist > EPS) out.set(dx / dist, dy / dist, dz / dist);
  else out.set(0, 1, 0);
  out.y += ROCKET_JUMP_UP_BIAS;
  const len = out.length();
  if (len > EPS) out.multiplyScalar(1 / len);
  else out.set(0, 1, 0);
  const strength = ROCKET_JUMP_FLOOR + (1 - ROCKET_JUMP_FLOOR) * blastFalloff(dist, reach);
  out.multiplyScalar(force * strength);
  return strength;
}

/** Velocity that sends a projectile at `position` straight at `target` with the given speed. */
export function reflectVelocity(position: Vector3, target: Vector3, speed: number, out: Vector3): Vector3 {
  out.subVectors(target, position);
  const len = out.length();
  if (len > EPS) out.multiplyScalar(speed / len);
  else out.set(0, speed, 0);
  return out;
}

/**
 * Launch velocity for a ballistic arc from `from` that lands on `to` after `flightTime`
 * seconds under `gravity` (positive, pulls -Y).
 */
export function solveBallisticArc(
  from: Vector3,
  to: Vector3,
  gravity: number,
  flightTime: number,
  out: Vector3,
): Vector3 {
  const t = Math.max(0.05, Number.isFinite(flightTime) ? flightTime : 0.05);
  const g = Number.isFinite(gravity) ? gravity : 0;
  return out.set((to.x - from.x) / t, (to.y - from.y) / t + 0.5 * g * t, (to.z - from.z) / t);
}

/** First-order target lead: where the target will be when a shot of `speed` arrives. */
export function leadTarget(
  shooter: Vector3,
  target: Vector3,
  targetVelocity: Vector3,
  speed: number,
  leadFactor: number,
  maxLeadTime: number,
  out: Vector3,
): Vector3 {
  const dist = shooter.distanceTo(target);
  const t = speed > EPS ? Math.min(maxLeadTime, dist / speed) : 0;
  return out.copy(target).addScaledVector(targetVelocity, t * leadFactor);
}

/**
 * True when the offset `to` (from the attacker to the target) lies within the cone around the
 * unit `dir` (cosHalfAngle = cos of half the cone angle). Point-blank targets always count.
 */
export function inCone(dir: Vector3, to: Vector3, cosHalfAngle: number, pointBlank = 1.2): boolean {
  const len = to.length();
  if (len <= pointBlank) return true;
  return (dir.x * to.x + dir.y * to.y + dir.z * to.z) / len >= cosHalfAngle;
}

/**
 * First intersection of the segment p0->p1 with a sphere. Returns the segment parameter
 * t in [0,1], or -1 for a miss. A segment starting inside the sphere returns 0.
 */
export function segmentSphere(p0: Vector3, p1: Vector3, center: Vector3, radius: number): number {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const fx = p0.x - center.x, fy = p0.y - center.y, fz = p0.z - center.z;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < EPS) return -1;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/**
 * Distance from a point to the player's vertical body segment (feet + r .. feet + height - r),
 * i.e. the capsule axis. Compare against (capsule radius + projectile radius).
 */
export function distanceToBodyAxis(point: Vector3, feet: Vector3, height: number, radius: number): number {
  const lo = feet.y + radius;
  const hi = Math.max(lo, feet.y + height - radius);
  const cy = point.y < lo ? lo : point.y > hi ? hi : point.y;
  const dx = point.x - feet.x, dy = point.y - cy, dz = point.z - feet.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Frame-rate independent exponential approach factor (0..1) for rate `k` 1/s. */
/**
 * Is a point inside a courtyard "ring": within the half extents of its centre on x / z, and
 * from a little below its floor up to `ceiling` above it (so the rooftops and the air over
 * the yard count, the street outside the wall does not).
 */
export function inRing(point: Vector3, center: Vector3, halfX: number, halfZ: number, ceiling = 40): boolean {
  const dy = point.y - center.y;
  return Math.abs(point.x - center.x) <= halfX && Math.abs(point.z - center.z) <= halfZ && dy >= -4 && dy <= ceiling;
}

/**
 * Do the dojo's training masters fight the player right now? Sparring is by consent: a master
 * only answers a player who has STRUCK it. Once struck it keeps the bout going for as long as the
 * player stays in the dojo ring (and for `provoked` seconds wherever they are nearby). Walking
 * into the Dojo to speak with Master Shen never starts a fight.
 */
export function sparEngagement(
  playerAlive: boolean,
  passive: boolean,
  insideRing: boolean,
  nearDojo: boolean,
  provoked: number,
  sparring: boolean,
): { engaged: boolean; sparring: boolean } {
  if (!playerAlive || passive) return { engaged: false, sparring: false };
  if (provoked > 0 && (insideRing || nearDojo)) return { engaged: true, sparring: true };
  if (sparring && insideRing) return { engaged: true, sparring: true };
  return { engaged: false, sparring: false };
}

export function damp(k: number, dt: number): number {
  return 1 - Math.exp(-Math.max(0, k) * Math.max(0, dt));
}

/** Number of physics sub-steps so no step moves further than `maxStep` or lasts longer than `maxDt`. */
export function subSteps(speed: number, dt: number, maxStep: number, maxDt: number): number {
  if (!(dt > 0)) return 1;
  const n = Math.ceil(Math.max((Math.abs(speed) * dt) / Math.max(EPS, maxStep), dt / Math.max(EPS, maxDt)));
  return Math.max(1, Math.min(64, Number.isFinite(n) ? n : 1));
}

/** One source of block damage: how it strikes, how hard, and how far it reaches (in voxels). */
export interface BlockPower {
  readonly kind: 'melee' | 'blast';
  readonly power: number;
  readonly radius: number;
}

const NO_BLOCK_POWER: BlockPower = { kind: 'melee', power: 0, radius: 0 };

/**
 * Destruction is power against hardness: every source of block damage has an entry here, every
 * block has a tier in `src/voxel/hardness.ts`, and `effective(power, tier, kind)` decides what
 * gets through.
 *
 *   melee   fists, feet and blades strike one voxel at a time (`voxel.chip`). They chip Light
 *           blocks, barely mark Medium ones and never touch earth, Heavy or Warded blocks.
 *   blast   launchers and the Stone Guardian carve a sphere (`voxel.explode`): full power out
 *           to 70 % of the radius, 35 % at the edge. Only these breach Medium and above.
 *   power 0 the sword's crescent, the Qi skills' projectiles and every sparring or guard shot:
 *           sparks, dust and rings off stone; walls and floors stay whole.
 */
export const BLOCK_POWER = {
  punch: { kind: 'melee', power: 2, radius: 1 },
  /** The voxel struck, and its four face neighbours at half power. */
  kick: { kind: 'melee', power: 12, radius: 1 },
  /** The Wood & Bronze jian's light attack; weapon classes and materials scale it. */
  swordCombo: { kind: 'melee', power: 6, radius: 1 },
  /** C slam: a ring of radius 2 on the ground. */
  slam: { kind: 'melee', power: 14, radius: 2 },
  swordWave: NO_BLOCK_POWER,
  crescentWave: NO_BLOCK_POWER,
  thunderPalm: NO_BLOCK_POWER,
  /**
   * Every technique strikes blocks as one of these two, whatever runes it is written with
   * (an amplifier rune never scales block power). A technique with Force in it strikes the
   * ground as the slam does: a ring of radius 2 under a ring or a dash.
   */
  techniqueForce: { kind: 'melee', power: 14, radius: 2 },
  /** Every other technique: Qi alone marks no block. */
  techniqueQi: NO_BLOCK_POWER,
  guardBolt: NO_BLOCK_POWER,
  masterFireball: NO_BLOCK_POWER,
  masterSkyOrb: NO_BLOCK_POWER,
  cultRune: NO_BLOCK_POWER,
  stompRipple: NO_BLOCK_POWER,
  leapLanding: NO_BLOCK_POWER,
  launcherT1: { kind: 'blast', power: 60, radius: 4.2 },
  launcherT2: { kind: 'blast', power: 90, radius: 5.0 },
  launcherT3: { kind: 'blast', power: 420, radius: 6.0 },
  guardianSlam: { kind: 'blast', power: 200, radius: 2.2 },
  guardianCharge: { kind: 'blast', power: 200, radius: 2.9 },
  guardianBoulder: { kind: 'blast', power: 200, radius: 3.0 },
} as const satisfies Record<string, BlockPower>;

export type BlockPowerSource = keyof typeof BLOCK_POWER;

/**
 * The crater radius each source may carve: its blast radius, or 0 for everything that is not a
 * blast. Derived from `BLOCK_POWER` and read-only; kept so older imports still work.
 */
export const CRATER: Readonly<Record<BlockPowerSource, number>> = Object.freeze(
  Object.fromEntries(Object.entries(BLOCK_POWER).map(([k, v]) => [k, v.kind === 'blast' ? v.radius : 0])) as Record<BlockPowerSource, number>,
);

/** Knockback of the C slam at full strength: horizontal speed (hurl) and vertical speed (pop). */
export const SLAM_KNOCK = { out: 20, outBonus: 16, up: 7.5, upBonus: 4.5 } as const;

/**
 * The slam's knockback on a target: straight out from the impact point, with a strong upward
 * pop. `f` is the 0..1 blast falloff (1 at the centre). A target standing on the impact point
 * goes straight up. Never NaN.
 */
export function slamKnock(at: Vector3, target: Vector3, f: number, scale = 1, out = new Vector3()): Vector3 {
  const k = clamp01(f);
  out.set(target.x - at.x, 0, target.z - at.z);
  const l = out.length();
  if (l > 1e-3 && Number.isFinite(l)) out.multiplyScalar(((SLAM_KNOCK.out + SLAM_KNOCK.outBonus * k) * scale) / l);
  else out.set(0, 0, 0);
  out.y = (SLAM_KNOCK.up + SLAM_KNOCK.upBonus * k) * scale;
  return out;
}
