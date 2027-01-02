/**
 * Camera boom maths, headless: no three.js, nothing here is drawn.
 *
 * The third-person camera hangs on a boom: head -> up -> sideways to a shoulder pivot -> back
 * along the look direction. `solveBoom` places it among voxels, one frame at a time:
 *
 *   clearance  every stage is a swept box (`sweep`: `CLEARANCE` to each side, `HEADROOM` above and
 *              below), so the camera never ends inside a voxel or closer to one than that.
 *   length     the boom follows its clear length: pulled in fast, eased back out slowly. A clip
 *              shorter than `GRACE` (a post crossing the boom) is waited out while the camera
 *              itself stands in free air.
 *   ceilings   looking down under a ceiling or a lintel, the boom is laid flatter, by the least
 *              that frees it (up to `MAX_FLATTEN`), instead of being cut short; the view angle does
 *              not change.
 *   doorways   the sideways offset is measured ahead of the head and all along the boom as well
 *              (whisker sweeps), so the shoulder narrows before a jamb arrives and stays narrow
 *              until the camera has followed through the door.
 *   close up   left on a very short boom the camera is drawn in sideways: a view from just over
 *              the head rather than from beside it.
 *
 * With nothing in the way every fraction is 1 and the camera sits exactly at
 * head + up + right * side - look * back. Cost per frame: a handful of sweeps, each O(length).
 */

/** Is the voxel cell (integer x, y, z) solid? */
export type SolidFn = (x: number, y: number, z: number) => boolean;

/**
 * Half sizes of the box kept free around the camera, sideways and up/down. It holds the near plane
 * at any look and roll, fits inside the player's own head, and from the shoulder's height (2.25) it
 * rides over furniture two voxels high.
 */
export const CLEARANCE = 0.28;
export const HEADROOM = 0.22;
/** Boom length: share of the gap closed a second when pulling in / easing out, and the slowest pull-in (boom lengths a second). */
export const PULL_RATE = 24;
export const PULL_MIN = 2.5;
export const EASE_RATE = 6;
/** An obstruction newer than this is waited out while the camera's own place is free. */
export const GRACE = 0.06;
/** Shoulder offsets: squeezed at this speed (shares a second) ahead of a jamb, released at this rate. */
export const SIDE_IN = 8;
export const SIDE_OUT = 5;
/** The sideways offset is also measured every `WHISKER` back along the boom, and `AHEAD` such steps ahead of the head. */
export const WHISKER = 0.75;
export const AHEAD = 2;
/** Most the boom is flattened under a ceiling (radians), how fast it goes down (radians a second) and the rate it comes back at. */
export const MAX_FLATTEN = 0.45;
export const FLAT_IN = 2.5;
export const FLAT_OUT = 4;
/** On a boom shorter than `TIGHT_FAR` the camera starts to draw in sideways; at `TIGHT_NEAR` it keeps `TIGHT_SIDE` of its sideways offset. */
export const TIGHT_NEAR = 0.9;
export const TIGHT_FAR = 2;
export const TIGHT_SIDE = 0.4;
export const TIGHT_RATE = 8;

const STEP = 0.14;
const REFINE = 5;
const EPS = 1e-6;
const SNAP = 1e-4;

/** The rig's memory between frames: every value is where the camera is now, not where it wants to be. */
export interface BoomState {
  /** Share (0..1) of the up offset, of the sideways offset and of the boom's length in use. */
  up: number;
  side: number;
  frac: number;
  /** Radians the boom is flattened toward level. */
  flat: number;
  /** 0..1: how far the camera is drawn in sideways, toward over the head. */
  tight: number;
  /** Seconds the boom has been obstructed short of where the camera is, and seconds something has stood within the shoulder's width of it. */
  held: number;
  beside: number;
}

export interface BoomPose {
  /** The camera. */
  x: number;
  y: number;
  z: number;
  /** The shoulder pivot its boom starts from (before the close-up draws the camera in). */
  sx: number;
  sy: number;
  sz: number;
}

export function newBoomState(): BoomState {
  return { up: 1, side: 1, frac: 1, flat: 0, tight: 0, held: 0, beside: 0 };
}

export function resetBoom(st: BoomState): void {
  st.up = st.side = st.frac = 1;
  st.flat = st.tight = st.held = st.beside = 0;
}

/** Exponential approach that arrives: within `SNAP` of the target it is the target. */
function damp(current: number, target: number, rate: number, dt: number): number {
  const next = current + (target - current) * (1 - Math.exp(-rate * dt));
  return Math.abs(target - next) < SNAP ? target : next;
}

/** Is the box from (x0, y0, z0) to (x1, y1, z1) free of solid cells? */
function regionFree(solid: SolidFn, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  const cx0 = Math.floor(x0), cz0 = Math.floor(z0), cx1 = Math.floor(x1 - EPS), cy1 = Math.floor(y1 - EPS), cz1 = Math.floor(z1 - EPS);
  for (let cy = Math.floor(y0); cy <= cy1; cy++)
    for (let cz = cz0; cz <= cz1; cz++)
      for (let cx = cx0; cx <= cx1; cx++) if (solid(cx, cy, cz)) return false;
  return true;
}

/** Is the camera's box, centred on (x, y, z), free of solid cells? */
export function boxFree(solid: SolidFn, x: number, y: number, z: number): boolean {
  return regionFree(solid, x - CLEARANCE, y - HEADROOM, z - CLEARANCE, x + CLEARANCE, y + HEADROOM, z + CLEARANCE);
}

/**
 * How much of the way (0..1) from `o` to `t` the camera's box can travel before it touches a solid
 * cell; 0 when it cannot leave. The box is free at the returned fraction and at every one short of
 * it: each step is tested as the box around its two ends, so nothing is stepped over.
 */
export function sweep(solid: SolidFn, ox: number, oy: number, oz: number, tx: number, ty: number, tz: number): number {
  if (!boxFree(solid, ox, oy, oz)) return 0;
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return 1;
  // Low and high corners of the box around the travel from fraction a to b.
  const x0 = (dx < 0 ? dx : 0), x1 = (dx < 0 ? 0 : dx), y0 = (dy < 0 ? dy : 0), y1 = (dy < 0 ? 0 : dy), z0 = (dz < 0 ? dz : 0), z1 = (dz < 0 ? 0 : dz);
  const span = (a: number, b: number): boolean => regionFree(
    solid, ox + dx * a + x0 * (b - a) - CLEARANCE, oy + dy * a + y0 * (b - a) - HEADROOM, oz + dz * a + z0 * (b - a) - CLEARANCE,
    ox + dx * a + x1 * (b - a) + CLEARANCE, oy + dy * a + y1 * (b - a) + HEADROOM, oz + dz * a + z1 * (b - a) + CLEARANCE,
  );
  const n = Math.ceil(len / STEP);
  let lo = 0;
  for (let i = 1, again = 0; i <= n; i++) {
    const t = i / n;
    if (span(lo, t)) {
      lo = t;
      again = 0;
      continue;
    }
    let hi = t;
    for (let k = 0; k < REFINE; k++) {
      const mid = (lo + hi) / 2;
      if (span(lo, mid)) lo = mid;
      else hi = mid;
    }
    // Stopped by a voxel, or (twice at most) only by the corner of a step's box: then go on from there.
    if (++again > 2 || !span(lo, hi)) return lo;
    lo = hi;
    i--;
  }
  return 1;
}

/**
 * One step of the boom's length (as a share of the whole) toward its clear share: in fast, never
 * past it, out slowly. Monotonic either way.
 */
export function stepBoom(current: number, clear: number, dt: number): number {
  if (clear < current) return Math.max(clear, current - Math.max((current - clear) * (1 - Math.exp(-PULL_RATE * dt)), PULL_MIN * dt));
  return Math.min(clear, damp(current, clear, EASE_RATE, dt));
}

/**
 * Place the camera for one frame. `h` is the head pivot, `side` / `up` / `back` the wanted
 * offsets (right, up, back along the look direction of `yaw` / `pitch`). `instant` forgets all
 * smoothing (a teleport). Writes `st` and `out`; allocates nothing.
 */
export function solveBoom(
  solid: SolidFn, hx: number, hy: number, hz: number, yaw: number, pitch: number,
  side: number, up: number, back: number, st: BoomState, dt: number, instant: boolean, out: BoomPose,
): BoomPose {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);

  // ---- pivot height: under a low ceiling the shoulder comes down with it
  const upClear = sweep(solid, hx, hy, hz, hx, hy + up, hz);
  st.up = instant || upClear < st.up ? upClear : Math.min(upClear, damp(st.up, upClear, SIDE_OUT, dt));
  const sy = hy + up * st.up;

  // ---- ceiling: a boom that rises behind a downward look into a ceiling or over a lintel is laid
  // flatter, by the least that frees it. Judged on the line straight back from over the head, as
  // not from the shoulder: it does not depend on where the shoulder is, and the shoulder does, so they settle.
  let room = reach(solid, hx, sy, hz, sin, cos, pitch + st.flat, back);
  let need = 0;
  if (pitch < 0) {
    const steep = st.flat > 0 ? reach(solid, hx, sy, hz, sin, cos, pitch, back) : room;
    const top = Math.min(MAX_FLATTEN, -pitch);
    const best = steep < 1 ? reach(solid, hx, sy, hz, sin, cos, pitch + top, back) : 0;
    // Against a wall a flatter boom is no longer; one already flattened is not let go for a hair.
    if (best > steep + (st.flat > 0 ? 0.02 : 0.04)) {
      let lo = 0;
      need = top;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + need) / 2;
        if (reach(solid, hx, sy, hz, sin, cos, pitch + mid, back) >= best - 0.01) need = mid;
        else lo = mid;
      }
    }
  }
  const was = st.flat;
  if (instant) st.flat = need;
  else if (need > st.flat) st.flat = Math.min(need, st.flat + FLAT_IN * dt);
  else if (st.flat > need) {
    // Back up only where the steeper boom is as free as this one: it never rises into a beam.
    const next = damp(st.flat, need, FLAT_OUT, dt);
    if (reach(solid, hx, sy, hz, sin, cos, pitch + next, back) >= room) st.flat = next;
  }
  // Never past level, however fast the look comes up.
  st.flat = Math.min(st.flat, Math.max(0, -pitch));
  if (st.flat !== was) room = reach(solid, hx, sy, hz, sin, cos, pitch + st.flat, back);

  // ---- shoulder: sideways (flat right is (cos, -sin))
  const rx = cos * side, rz = -sin * side;
  const sideClear = sweep(solid, hx, sy, hz, hx + rx, sy, hz + rz);
  // The same sweep a step or two ahead of the head (flat forward is (-sin, -cos)) and at every step
  // back along the boom, as far as it runs free over the head: a jamb is felt before it arrives,
  // and the boom is kept off what stands beside it.
  let want = sideClear;
  for (let i = 1; i <= AHEAD; i++) {
    const ax = hx - sin * WHISKER * i, az = hz - cos * WHISKER * i;
    if (!boxFree(solid, ax, sy, az)) break;
    want = Math.min(want, sweep(solid, ax, sy, az, ax + rx, sy, az + rz));
  }
  let beside = 1;
  const bp = pitch + st.flat, wh = Math.cos(bp), wv = -Math.sin(bp);
  for (let d = WHISKER, end = back * room, last = end <= 0; !last; d += WHISKER) {
    if (d >= end) {
      d = end;
      last = true;
    }
    const wx = hx + sin * wh * d, wy = sy + wv * d, wz = hz + cos * wh * d;
    beside = Math.min(beside, sweep(solid, wx, wy, wz, wx + rx, wy, wz + rz));
  }
  // What newly stands beside the boom, and would move it, is given the same grace as what crosses it.
  st.beside = beside < 1 ? st.beside + dt : 0;
  if (instant || st.beside > GRACE || beside > st.side - 0.02) want = Math.min(want, beside);
  if (instant) st.side = want;
  else if (want < st.side) st.side = Math.max(want, st.side - SIDE_IN * dt);
  else st.side = Math.min(want, damp(st.side, want, SIDE_OUT, dt));
  if (st.side > sideClear) st.side = sideClear;
  let sx = hx + rx * st.side, sz = hz + rz * st.side;

  // ---- length: in fast, out slowly
  let clear = reach(solid, sx, sy, sz, sin, cos, pitch + st.flat, back);
  const cut = clear < st.frac - 1e-4;
  st.held = cut ? st.held + dt : 0;
  if (instant) {
    st.frac = clear;
    st.held = st.beside = 0;
  } else if (!cut) st.frac = stepBoom(st.frac, clear, dt);
  else {
    // A clip is sat out while it is new, and while the shoulder and the flattening are still on
    // their way to where the boom is free: if the camera itself stands in free air.
    const nx = hx + rx * Math.min(want, st.side), nz = hz + rz * Math.min(want, st.side);
    let wait = free(solid, sx, sy, sz, sin, cos, pitch + st.flat, back * st.frac);
    if (wait && st.held > GRACE) wait = (st.side > want || need > st.flat) && reach(solid, nx, sy, nz, sin, cos, pitch + Math.max(need, st.flat), back) > st.frac - 1e-4;
    if (!wait) {
      // Otherwise they finish at once where that frees more of it, and the camera pulls in for the rest.
      if (st.side > want) {
        const c = reach(solid, nx, sy, nz, sin, cos, pitch + st.flat, back);
        if (c > clear) {
          st.side = want;
          sx = nx;
          sz = nz;
          clear = c;
        }
      }
      if (clear < st.frac && need > st.flat) {
        const c = reach(solid, sx, sy, sz, sin, cos, pitch + need, back);
        if (c > clear) {
          st.flat = need;
          clear = c;
        }
      }
      st.frac = stepBoom(st.frac, clear, dt);
    }
  }
  // On its way in the camera may pass through free air beyond what stopped the boom, never through a voxel.
  if (st.frac > clear && !free(solid, sx, sy, sz, sin, cos, pitch + st.flat, back * st.frac)) st.frac = clear;

  const len = back * st.frac, flat = Math.cos(pitch + st.flat) * len;
  out.x = sx + sin * flat;
  out.y = sy - Math.sin(pitch + st.flat) * len;
  out.z = sz + cos * flat;
  out.sx = sx;
  out.sy = sy;
  out.sz = sz;

  // ---- close up: left on a very short boom, the camera is drawn in sideways toward over the head
  const k = Math.max(0, Math.min(1, (len - TIGHT_NEAR) / (TIGHT_FAR - TIGHT_NEAR)));
  const tight = 1 - k * k * (3 - 2 * k);
  st.tight = instant ? tight : damp(st.tight, tight, TIGHT_RATE, dt);
  if (st.tight > 0) {
    const in_ = st.side * st.tight * (1 - TIGHT_SIDE), tx = out.x - rx * in_, tz = out.z - rz * in_;
    const t = sweep(solid, out.x, out.y, out.z, tx, out.y, tz);
    out.x += (tx - out.x) * t;
    out.z += (tz - out.z) * t;
  }
  return out;
}

/** Clear share of a boom of length `back` from (x, y, z), pitched `bp`, behind the heading (`sin`, `cos` of the yaw). */
function reach(solid: SolidFn, x: number, y: number, z: number, sin: number, cos: number, bp: number, back: number): number {
  const flat = Math.cos(bp) * back;
  return sweep(solid, x, y, z, x + sin * flat, y - Math.sin(bp) * back, z + cos * flat);
}

/** Is the camera's own place, `len` along the boom, free? */
function free(solid: SolidFn, sx: number, sy: number, sz: number, sin: number, cos: number, bp: number, len: number): boolean {
  const flat = Math.cos(bp) * len;
  return boxFree(solid, sx + sin * flat, sy - Math.sin(bp) * len, sz + cos * flat);
}

/**
 * Lock-on pull: ease the look angles toward the ones that put `target` on the crosshair, as a
 * damped spring with the given half-life (the gap halves every `halfLife` seconds). Yaw takes the
 * short way round. Writes `out.yaw` / `out.pitch`.
 */
export function lockLook(
  yaw: number, pitch: number,
  eye: { x: number; y: number; z: number }, target: { x: number; y: number; z: number },
  dt: number, halfLife: number, pitchLimit: number,
  out: { yaw: number; pitch: number },
): { yaw: number; pitch: number } {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4 || !(dt > 0)) {
    out.yaw = yaw;
    out.pitch = pitch;
    return out;
  }
  const wantYaw = Math.atan2(-dx, -dz);
  const wantPitch = Math.max(-pitchLimit, Math.min(pitchLimit, Math.asin(Math.max(-1, Math.min(1, dy / len)))));
  const k = halfLife > 0 ? 1 - Math.pow(0.5, dt / halfLife) : 1;
  let d = (wantYaw - yaw) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  out.yaw = yaw + d * k;
  out.pitch = pitch + (wantPitch - pitch) * k;
  return out;
}

// ---------------------------------------------------------------------------- followers

/**
 * Ease `current` toward `target` so the gap halves every `halfLife` seconds, whatever the frame
 * rate. A half-life of zero (or less) arrives at once; a step of zero does nothing.
 */
export function dampTo(current: number, target: number, halfLife: number, dt: number): number {
  if (!(dt > 0)) return current;
  if (!(halfLife > 0)) return target;
  return target + (current - target) * Math.pow(0.5, dt / halfLife);
}

/** An angle with the speed it is turning at: what `springAngle` steps. */
export interface AngleSpring {
  angle: number;
  vel: number;
}

/** omega x t at which a critically damped spring released at rest has closed half its gap: (1 + wt) e^-wt = 1/2. */
const CRITICAL_HALF = 1.6783469900166605;

/**
 * Step a critically damped spring toward `target` (the short way round): it starts moving
 * without a jerk, never crosses the target from rest and, let go at rest, has closed half the gap
 * after `halfLife` seconds. The step is the spring's exact solution, so the path does not depend
 * on the frame rate. Mutates and returns `state`.
 */
export function springAngle(state: AngleSpring, target: number, halfLife: number, dt: number): AngleSpring {
  if (!(dt > 0)) return state;
  let gap = (state.angle - target) % (Math.PI * 2);
  if (gap > Math.PI) gap -= Math.PI * 2;
  else if (gap < -Math.PI) gap += Math.PI * 2;
  if (!(halfLife > 0)) {
    state.angle = target;
    state.vel = 0;
    return state;
  }
  const w = CRITICAL_HALF / halfLife;
  const c = state.vel + w * gap;
  const e = Math.exp(-w * dt);
  state.angle = target + (gap + c * dt) * e;
  state.vel = (state.vel - c * w * dt) * e;
  return state;
}
