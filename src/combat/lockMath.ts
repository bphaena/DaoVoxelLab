/**
 * Lock-on maths: which target a toggle picks, which one the wheel moves to, when a lock lets go,
 * and the soft aim a Dash art takes. Pure: no three.js, DOM, clock or randomness. The driver
 * (LockOn.ts) feeds it candidates with line of sight already worked out.
 *
 * Angles follow the player's convention: yaw 0 faces -Z and grows turning left; pitch up is positive.
 */
const RAD = Math.PI / 180;

export const LOCK = {
  /** A toggle picks inside this range... */
  range: 32,
  /** ...the target nearest the crosshair, if one is within this angle of it... */
  cone: 35 * RAD,
  /** ...and otherwise the nearest one this close, wherever it stands. */
  near: 12,
  /** A lock lets go past this distance... */
  breakRange: 40,
  /** ...or after this long without line of sight. */
  lostSight: 1.5,
  /** Half-life of the camera's pull onto the target, seconds. */
  halfLife: 0.12,
  /** How far the mouse can glance off a locked target, and how fast the glance comes back (1/s). */
  glance: 25 * RAD,
  glanceDecay: 2.5,
  /** Soft aim (Dash arts): full cone, reach factor, turn-rate cap, how far the camera follows, longest pull. */
  softCone: 50 * RAD,
  softReach: 1.5,
  softTurn: 540 * RAD,
  softCamera: 0.35,
  softTime: 0.45,
} as const;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface LockCandidate extends Vec3Like {
  alive: boolean;
  /** Out to hurt the player: picked before anyone peaceful. */
  hostile: boolean;
  /** Voxel line of sight from the eye. */
  visible: boolean;
}

/** Shortest signed turn from angle `a` to angle `b`, in -PI..PI. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The yaw that looks from `from` at `to`. */
export function yawTo(from: Vec3Like, to: Vec3Like): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

/** The pitch that looks from `from` at `to`. */
export function pitchTo(from: Vec3Like, to: Vec3Like): number {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  return len < 1e-6 ? 0 : Math.asin(Math.max(-1, Math.min(1, dy / len)));
}

/** Angle between the look direction and the line from `eye` to `p`, radians. */
export function angleOff(eye: Vec3Like, yaw: number, pitch: number, p: Vec3Like): number {
  const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return 0;
  const cp = Math.cos(pitch);
  const dot = (-Math.sin(yaw) * cp * dx + Math.sin(pitch) * dy - Math.cos(yaw) * cp * dz) / len;
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

const dist = (a: Vec3Like, b: Vec3Like): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/**
 * The index a lock-on toggle picks, or -1. Among live, visible candidates within range: the one
 * nearest the crosshair inside the cone; failing that, the nearest one close by. Anyone hostile
 * outranks anyone who is not: a villager is picked only when no foe qualifies.
 */
export function pickTarget(eye: Vec3Like, yaw: number, pitch: number, cands: readonly LockCandidate[]): number {
  for (const wantHostile of [true, false]) {
    let best = -1, bestAngle: number = LOCK.cone;
    let near = -1, nearDist: number = LOCK.near;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (!c.alive || !c.visible || c.hostile !== wantHostile) continue;
      const d = dist(eye, c);
      if (d > LOCK.range) continue;
      const a = angleOff(eye, yaw, pitch, c);
      if (a <= bestAngle) {
        bestAngle = a;
        best = i;
      }
      if (d <= nearDist) {
        nearDist = d;
        near = i;
      }
    }
    if (best >= 0) return best;
    if (near >= 0) return near;
  }
  return -1;
}

/**
 * The index the wheel moves the lock to: the next candidate to the right (`dir` +1) or to the left
 * (-1) in screen order, wrapping round. Candidates behind the camera, out of range or out of sight
 * are skipped; while any foe is in the running, only foes are.
 */
export function cycleTarget(eye: Vec3Like, yaw: number, cands: readonly LockCandidate[], current: number, dir: 1 | -1): number {
  const pool: { i: number; bearing: number }[] = [];
  let anyHostile = false;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    if (i !== current && (!c.alive || !c.visible || dist(eye, c) > LOCK.range)) continue;
    // Screen x grows to the right, which is a negative turn.
    const bearing = -angleDelta(yaw, yawTo(eye, c));
    if (i !== current && Math.abs(bearing) > Math.PI / 2) continue;
    if (i !== current && c.hostile) anyHostile = true;
    pool.push({ i, bearing });
  }
  const others = pool.filter((p) => p.i !== current && (!anyHostile || cands[p.i].hostile));
  if (others.length === 0) return current;
  const here = pool.find((p) => p.i === current)?.bearing ?? 0;
  others.sort((a, b) => a.bearing - b.bearing || a.i - b.i);
  if (dir > 0) return (others.find((p) => p.bearing > here) ?? others[0]).i;
  for (let k = others.length - 1; k >= 0; k--) if (others[k].bearing < here) return others[k].i;
  return others[others.length - 1].i;
}

export interface LockState {
  alive: boolean;
  distance: number;
  /** Seconds the target has been out of sight. */
  lostFor: number;
  flying: boolean;
  /** A modal or a mouse panel is open. */
  modal: boolean;
}

/** Whether a held lock lets go this frame. */
export function shouldBreak(s: LockState): boolean {
  return !s.alive || s.modal || s.flying || s.distance > LOCK.breakRange || s.lostFor >= LOCK.lostSight;
}

/**
 * Soft aim for a Dash art: the candidate the art steers at, or -1. Foes first, then anyone, inside
 * the soft cone around the body's yaw and within `reach` x softReach on the flat; nearest the
 * centre line wins.
 */
export function softAim(from: Vec3Like, yaw: number, cands: readonly LockCandidate[], reach: number): number {
  const max = reach * LOCK.softReach;
  for (const wantHostile of [true, false]) {
    let best = -1, bestOff: number = LOCK.softCone / 2;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (!c.alive || !c.visible || c.hostile !== wantHostile) continue;
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      if (d > max || d < 1e-3 || Math.abs(c.y - from.y) > 6) continue;
      const off = Math.abs(angleDelta(yaw, yawTo(from, c)));
      if (off <= bestOff) {
        bestOff = off;
        best = i;
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** Turn `yaw` toward `want` by at most `rate` x dt. */
export function steerYaw(yaw: number, want: number, rate: number, dt: number): number {
  const d = angleDelta(yaw, want);
  const step = Math.max(0, rate * dt);
  return yaw + Math.max(-step, Math.min(step, d));
}

/** Add `delta` to a glance offset, keep it inside the glance limit and let it decay back to zero. */
export function stepGlance(glance: number, delta: number, dt: number): number {
  const g = Math.max(-LOCK.glance, Math.min(LOCK.glance, glance + delta));
  return g * Math.exp(-LOCK.glanceDecay * Math.max(0, dt));
}
