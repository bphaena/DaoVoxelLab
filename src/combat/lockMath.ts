/**
 * Lock-on maths: which target a toggle picks, which one the wheel moves to, when a lock lets go,
 * and the soft aim a Dash art takes. Pure: no three.js, DOM, clock or randomness. The driver
 * (LockOn.ts) feeds it candidates with line of sight already worked out.
 *
 * Angles follow the player's convention: yaw 0 faces -Z and grows turning left; pitch up is positive.
 */
import { lockLook, springAngle } from '../player/cameraMath';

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
  /**
   * The point the camera aims at follows the target's chest instead of being it: half-lives of the
   * follow on the flat and up and down, the band the chest can bob in without the aim moving, and
   * the jump in one frame (a blink) past which the aim goes straight there.
   */
  anchorHalfLife: 0.1,
  anchorVertical: 0.22,
  anchorDeadband: 0.12,
  blink: 6,
  /**
   * Free look off a locked target: how far the mouse can turn the view (yaw, pitch), how long it
   * stays there after the mouse stops, and the half-life of the swing back.
   */
  glance: 75 * RAD,
  glancePitch: 30 * RAD,
  glanceHold: 0.45,
  recenter: 0.35,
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

// ---------------------------------------------------------------------------- the aim anchor

/**
 * Where a lock aims: `x, y, z`. It follows the target's chest smoothly (`sx, sy, sz`) and, on the
 * flat, leads by the speed it is following at (`vx, vz`), so a target that runs is not trailed.
 * `tx, ty, tz` is where the target itself was last frame; `live` is false until the first step.
 */
export interface LockAnchor extends Vec3Like {
  live: boolean;
  sx: number;
  sy: number;
  sz: number;
  vx: number;
  vz: number;
  tx: number;
  ty: number;
  tz: number;
}

export function newAnchor(): LockAnchor {
  return { live: false, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, vx: 0, vz: 0, tx: 0, ty: 0, tz: 0 };
}

const halve = (halfLife: number, dt: number): number => (halfLife > 0 ? Math.pow(0.5, dt / halfLife) : 0);

/**
 * Move the anchor after `target` for one frame. Returns true when it snapped there instead: the
 * first frame of a lock, or a target that moved more than `LOCK.blink` voxels since the last one.
 *
 * On the flat the anchor closes half its gap every `halfLife` seconds and is then pushed ahead by
 * its own (smoothed) speed times the follow's time constant, which is exactly the distance a
 * steady runner gets ahead of it: the aim sits on a strafing target and still takes little of
 * its frame-to-frame jitter. The price of the lead is a small carry-on when a runner stops dead
 * (a quarter of speed x time constant: 0.29 voxel at 8 voxels a second). Up and down it is slower (`LOCK.anchorVertical`, scaled with
 * `halfLife`), does not lead, and ignores movement inside `LOCK.anchorDeadband`: a bobbing head,
 * a hop or a flinch does not nod the camera.
 */
export function stepAnchor(a: LockAnchor, target: Vec3Like, dt: number, halfLife: number = LOCK.anchorHalfLife): boolean {
  const jump = a.live ? Math.hypot(target.x - a.tx, target.y - a.ty, target.z - a.tz) : Infinity;
  a.tx = target.x;
  a.ty = target.y;
  a.tz = target.z;
  if (jump > LOCK.blink) {
    a.live = true;
    a.x = a.sx = target.x;
    a.y = a.sy = target.y;
    a.z = a.sz = target.z;
    a.vx = a.vz = 0;
    return true;
  }
  if (!(dt > 0)) return false;
  const k = halve(halfLife, dt);
  const nx = target.x + (a.sx - target.x) * k, nz = target.z + (a.sz - target.z) * k;
  // The follow's speed, smoothed at twice the pace.
  const kv = k * k;
  a.vx = (nx - a.sx) / dt + (a.vx - (nx - a.sx) / dt) * kv;
  a.vz = (nz - a.sz) / dt + (a.vz - (nz - a.sz) / dt) * kv;
  a.sx = nx;
  a.sz = nz;
  // How far behind a steady runner this follow sits, in seconds: the time constant, as this frame rate steps it.
  const lag = k < 1 ? (dt * k) / (1 - k) : 0;
  a.x = a.sx + a.vx * lag;
  a.z = a.sz + a.vz * lag;
  const gap = target.y - a.sy;
  if (Math.abs(gap) > LOCK.anchorDeadband) {
    const edge = target.y - Math.sign(gap) * LOCK.anchorDeadband;
    a.sy = edge + (a.sy - edge) * halve(halfLife * (LOCK.anchorVertical / LOCK.anchorHalfLife), dt);
  }
  a.y = a.sy;
  return false;
}

// ---------------------------------------------------------------------------- free look

/** A glance off the locked target: the two offsets, how fast each is swinging back, and how long the mouse has been still. */
export interface Glance {
  yaw: number;
  pitch: number;
  yawVel: number;
  pitchVel: number;
  still: number;
}

export function newGlance(): Glance {
  return { yaw: 0, pitch: 0, yawVel: 0, pitchVel: 0, still: 0 };
}

export interface GlanceTuning {
  /** Furthest the view turns off the target, radians of yaw (pitch keeps the same share of `LOCK.glancePitch`). */
  leash: number;
  /** Seconds the glance stays put after the mouse last moved. */
  hold: number;
  /** Half-life of the swing back, seconds. */
  recenter: number;
}

const GLANCE: GlanceTuning = { leash: LOCK.glance, hold: LOCK.glanceHold, recenter: LOCK.recenter };
const spring = { angle: 0, vel: 0 };

/**
 * One frame of free look. Mouse movement (`dYaw`, `dPitch`, radians) turns the view off the
 * target up to the leash and restarts the hold; once the mouse has been still for `hold` seconds
 * the view swings back as a critically damped spring, which neither jerks away nor swings past.
 */
export function stepGlance(g: Glance, dYaw: number, dPitch: number, dt: number, t: GlanceTuning = GLANCE): Glance {
  const leash = Math.max(0, t.leash), pitchLeash = leash * (LOCK.glancePitch / LOCK.glance);
  if (Math.abs(dYaw) + Math.abs(dPitch) > 1e-6) {
    g.yaw = Math.max(-leash, Math.min(leash, g.yaw + dYaw));
    g.pitch = Math.max(-pitchLeash, Math.min(pitchLeash, g.pitch + dPitch));
    g.yawVel = g.pitchVel = 0;
    g.still = 0;
    return g;
  }
  // The frame the hold runs out in swings back for the part of it that is left over.
  g.still += Math.max(0, dt);
  const swing = Math.min(Math.max(0, dt), g.still - t.hold);
  if (!(swing > 0)) return g;
  spring.angle = g.yaw;
  spring.vel = g.yawVel;
  springAngle(spring, 0, t.recenter, swing);
  g.yaw = spring.angle;
  g.yawVel = spring.vel;
  spring.angle = g.pitch;
  spring.vel = g.pitchVel;
  springAngle(spring, 0, t.recenter, swing);
  g.pitch = spring.angle;
  g.pitchVel = spring.vel;
  return g;
}

/**
 * Where the lens would be without the glance. The lens hangs off the shoulder on a boom that
 * turns with the look, so a wide glance carries it round the player; the lock must aim from where
 * it sits when the view is centred, or the glance would drag the aim along with it. `lens` is
 * swung back about `eye`: by `-glanceYaw` about the vertical, then by `-glancePitch` about the
 * axis to the right of `yaw` (the look without the glance). Writes `out`.
 */
export function unglance(eye: Vec3Like, lens: Vec3Like, yaw: number, glanceYaw: number, glancePitch: number, out: Vec3Like): Vec3Like {
  const dx = lens.x - eye.x, dy = lens.y - eye.y, dz = lens.z - eye.z;
  // Turning a flat vector by `a` of yaw: x' = x cos a + z sin a, z' = z cos a - x sin a.
  const cy = Math.cos(-glanceYaw), sy = Math.sin(-glanceYaw);
  const x = dx * cy + dz * sy, z = dz * cy - dx * sy;
  // In the frame of the un-glanced look: forward f, right r, up.
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const along = x * fx + z * fz, side = x * rx + z * rz;
  const cp = Math.cos(-glancePitch), sp = Math.sin(-glancePitch);
  const a2 = along * cp - dy * sp, up = along * sp + dy * cp;
  out.x = eye.x + fx * a2 + rx * side;
  out.y = eye.y + up;
  out.z = eye.z + fz * a2 + rz * side;
  return out;
}

// ---------------------------------------------------------------------------- the whole camera step

/** What the lock camera remembers between frames. */
export interface LockCamera {
  /** The look the pull is steering, without the glance. */
  baseYaw: number;
  basePitch: number;
  /** The anchor's bearing from the eye as last seen (for the feed-forward); `tracked` is false on a fresh lock. */
  tracked: boolean;
  seenYaw: number;
  seenPitch: number;
  anchor: LockAnchor;
  glance: Glance;
}

export function newLockCamera(yaw = 0, pitch = 0): LockCamera {
  return { baseYaw: yaw, basePitch: pitch, tracked: false, seenYaw: 0, seenPitch: 0, anchor: newAnchor(), glance: newGlance() };
}

export interface LockCameraTuning extends GlanceTuning {
  /** Half-life of the pull onto the aim point, seconds. */
  pull: number;
  /** Half-life of the aim point's follow on the flat, seconds. */
  anchor: number;
  pitchLimit: number;
}

/**
 * One frame of the lock camera. `eye` is the player's eye, `from` the point the crosshair looks
 * from (the lens, off the shoulder, as `unglance` gives it), `target` the locked chest, `mouseYaw` / `mousePitch` what the
 * mouse turned the look by since the last frame. Writes the look to `out`.
 *
 *   1. The aim anchor follows the target (`stepAnchor`).
 *   2. Feed-forward: the base look is carried by however far the anchor's bearing moved since last
 *      frame, so circling a foe keeps it centred instead of trailing behind. The anchor is smooth,
 *      so this no longer passes a target's every twitch to the camera.
 *   3. The pull eases the leftover gap shut (half-life `pull`).
 *   4. The glance rides on top.
 */
export function stepLockCamera(
  c: LockCamera, eye: Vec3Like, from: Vec3Like, target: Vec3Like, mouseYaw: number, mousePitch: number, dt: number, t: LockCameraTuning,
  out: { yaw: number; pitch: number },
): { yaw: number; pitch: number } {
  stepGlance(c.glance, mouseYaw, mousePitch, dt, t);
  const a = c.anchor;
  stepAnchor(a, target, dt, t.anchor);
  const wantYaw = yawTo(eye, a), wantPitch = pitchTo(eye, a);
  if (c.tracked) {
    c.baseYaw += angleDelta(c.seenYaw, wantYaw);
    c.basePitch += wantPitch - c.seenPitch;
  }
  c.tracked = true;
  c.seenYaw = wantYaw;
  c.seenPitch = wantPitch;
  lockLook(c.baseYaw, c.basePitch, from, a, dt, t.pull, t.pitchLimit, out);
  c.baseYaw = out.yaw;
  c.basePitch = out.pitch;
  out.yaw = c.baseYaw + c.glance.yaw;
  out.pitch = Math.max(-t.pitchLimit, Math.min(t.pitchLimit, c.basePitch + c.glance.pitch));
  return out;
}

// ---------------------------------------------------------------------------- the reticle

/**
 * Where a marker for a point goes on screen, in NDC (-1..1), given the point's projection
 * (`x`, `y`) or, when it is behind the lens (`inFront` false), its camera-space x and y. A point
 * in view keeps its place. One that is off screen (a wide glance) or behind is pinned to the edge
 * of the `margin` box, on the side it lies to. `pinned` says which.
 */
export function pinToScreen(x: number, y: number, inFront: boolean, margin: number, out: { x: number; y: number; pinned: boolean }): { x: number; y: number; pinned: boolean } {
  const m = Math.max(0.05, Math.min(1, margin));
  if (inFront && Number.isFinite(x + y) && Math.abs(x) <= m && Math.abs(y) <= m) {
    out.x = x;
    out.y = y;
    out.pinned = false;
    return out;
  }
  let dx = Number.isFinite(x) ? x : 0, dy = Number.isFinite(y) ? y : 0;
  // Behind the lens the side is still right (camera space), and it can never be "up the middle".
  if (!inFront && Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) dy = -1;
  const k = m / Math.max(Math.abs(dx), Math.abs(dy), 1e-9);
  out.x = Math.max(-m, Math.min(m, dx * k));
  out.y = Math.max(-m, Math.min(m, dy * k));
  out.pinned = true;
  return out;
}
