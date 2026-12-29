/**
 * Collision — pure AABB-vs-voxel "move and slide" for the player capsule-ish box.
 *
 * The box is [x-r, x+r] x [y, y+h] x [z-r, z+r] (position = feet centre).
 *
 * Guarantees (as long as the box starts free, which `depenetrate` restores):
 *   - the box never ends a move overlapping a solid voxel (no wall clipping / tunnelling):
 *     motion is cut into sub-steps of at most MAX_SUBSTEP units per axis and each axis is
 *     resolved separately (Y, then X, then Z), snapping flush to the blocking voxel face;
 *   - grounded movers auto-climb 1-block ledges (stairs) and, optionally, snap down
 *     1-block drops so stairs feel like a ramp instead of a staircase of tiny falls;
 *   - position is clamped inside the world and every output is finite.
 *
 * No DOM, no scene access — only three math types — so it runs in Vitest.
 */
import type { Vector3 } from 'three';
import type { VoxelWorld } from '../voxel/VoxelWorld';

/** Largest distance any axis may travel in one collision sub-step (must stay < 1 voxel). */
export const MAX_SUBSTEP = 0.4;
/** Highest feet+height the player may reach while flying. */
export const FLIGHT_CEILING = 120;
/** Overlap tolerance: faces that merely touch do not count as overlapping. */
const EPS = 1e-5;
/** Gap left between the box and a wall/ceiling face after a blocked move. */
const SKIN = 1e-4;
/** Hard cap on sub-steps per call (displacement is scaled down beyond this — never reached in play). */
const MAX_SUBSTEPS = 96;

export interface MoveOptions {
  /** Max ledge height auto-climbed while grounded (0 disables). 1.05 = one voxel. */
  stepHeight: number;
  /** Max ledge height "mantled" while airborne (ledge forgiveness, 0 disables). */
  airStepHeight: number;
  /** Airborne mantle only happens while vel.y <= this (so rising jumps don't pop). */
  airStepMaxVy: number;
  /** Max drop the mover is glued down over when it walked off a ledge while grounded (0 disables). */
  snapDown: number;
}

export interface MoveResult {
  /** Standing on something solid (and not moving upward) after the move. */
  onGround: boolean;
  hitCeiling: boolean;
  /** X component of the wall normal hit this move (-1, 0, +1; points away from the wall). */
  wallX: number;
  /** Z component of the wall normal hit this move. */
  wallZ: number;
  /** Net instant vertical displacement from step-ups (+) / snap-downs (-), for visual smoothing. */
  stepOffset: number;
}

export const DEFAULT_MOVE_OPTIONS: Readonly<MoveOptions> = Object.freeze({
  stepHeight: 1.05,
  airStepHeight: 0.6,
  airStepMaxVy: 1,
  snapDown: 0,
});

export function createMoveResult(): MoveResult {
  return { onGround: false, hitCeiling: false, wallX: 0, wallZ: 0, stepOffset: 0 };
}

/** True if the player box at feet position (x, y, z) overlaps no solid voxel. */
export function boxFree(world: VoxelWorld, x: number, y: number, z: number, r: number, h: number): boolean {
  const x0 = Math.floor(x - r + EPS), x1 = Math.floor(x + r - EPS);
  const y0 = Math.floor(y + EPS), y1 = Math.floor(y + h - EPS);
  const z0 = Math.floor(z - r + EPS), z1 = Math.floor(z + r - EPS);
  for (let vy = y0; vy <= y1; vy++)
    for (let vz = z0; vz <= z1; vz++)
      for (let vx = x0; vx <= x1; vx++) if (world.isSolid(vx, vy, vz)) return false;
  return true;
}

/** True if something solid lies directly under the (free) box. */
export function probeGround(world: VoxelWorld, x: number, y: number, z: number, r: number): boolean {
  const vy = Math.floor(y - 0.03);
  if (vy === Math.floor(y + EPS)) return false; // not within reach of a voxel top
  const x0 = Math.floor(x - r + EPS), x1 = Math.floor(x + r - EPS);
  const z0 = Math.floor(z - r + EPS), z1 = Math.floor(z + r - EPS);
  for (let vz = z0; vz <= z1; vz++) for (let vx = x0; vx <= x1; vx++) if (world.isSolid(vx, vy, vz)) return true;
  return false;
}

/**
 * Keep the box inside the playable volume. X/Z outside the voxel grid is "air" in VoxelWorld,
 * so the clamp is what stops the player from running off the edge of the world.
 */
export function clampToWorld(world: VoxelWorld, pos: Vector3, vel: Vector3, r: number, h: number): void {
  const maxX = world.sizeX - r - SKIN, maxZ = world.sizeZ - r - SKIN, minXZ = r + SKIN;
  if (pos.x < minXZ) { pos.x = minXZ; if (vel.x < 0) vel.x = 0; }
  else if (pos.x > maxX) { pos.x = maxX; if (vel.x > 0) vel.x = 0; }
  if (pos.z < minXZ) { pos.z = minXZ; if (vel.z < 0) vel.z = 0; }
  else if (pos.z > maxZ) { pos.z = maxZ; if (vel.z > 0) vel.z = 0; }
  if (pos.y < 1) { pos.y = 1; if (vel.y < 0) vel.y = 0; } // layer 0 is permanent bedrock
  else if (pos.y > FLIGHT_CEILING - h) { pos.y = FLIGHT_CEILING - h; if (vel.y > 0) vel.y = 0; }
}

/**
 * If the box overlaps solid voxels (town reset / hammer repair rebuilt a wall on top of the
 * player), move it to the nearest free spot: straight up first (a few voxels), then small
 * sideways nudges, finally all the way up. Returns true if the position changed.
 */
export function depenetrate(world: VoxelWorld, pos: Vector3, r: number, h: number): boolean {
  if (!Number.isFinite(pos.x + pos.y + pos.z)) {
    pos.set(world.sizeX * 0.5, world.sizeY, world.sizeZ * 0.5);
  }
  if (boxFree(world, pos.x, pos.y, pos.z, r, h)) return false;
  const baseY = Math.floor(pos.y + EPS);
  // 1) pop up to 3 voxels
  for (let i = 1; i <= 3; i++) {
    if (boxFree(world, pos.x, baseY + i, pos.z, r, h)) { pos.y = baseY + i; return true; }
  }
  // 2) nudge sideways (same height or one up) — handles being embedded in a thick wall
  for (let d = 1; d <= 2; d++) {
    for (let k = 0; k < 8; k++) {
      const ox = (k === 0 || k === 4 || k === 5 ? 1 : k === 1 || k === 6 || k === 7 ? -1 : 0) * d;
      const oz = (k === 2 || k === 4 || k === 6 ? 1 : k === 3 || k === 5 || k === 7 ? -1 : 0) * d;
      for (let up = 0; up <= 1; up++) {
        if (boxFree(world, pos.x + ox, baseY + up, pos.z + oz, r, h)) {
          pos.x += ox; pos.z += oz; pos.y = baseY + up;
          return true;
        }
      }
    }
  }
  // 3) straight up until free (y >= sizeY is always air)
  for (let y = baseY + 4; y <= world.sizeY + 1; y++) {
    if (boxFree(world, pos.x, y, pos.z, r, h)) { pos.y = y; return true; }
  }
  pos.y = world.sizeY + 1;
  return true;
}

/**
 * Try to climb the ledge that blocked a horizontal move. `nx`/`nz` is the wanted position.
 * Returns the height climbed (> 0) and moves `pos`, or 0 if no step was possible.
 */
function tryStep(
  world: VoxelWorld, pos: Vector3, vel: Vector3, nx: number, nz: number, r: number, h: number, opts: MoveOptions,
): number {
  const grounded = vel.y <= 0 && probeGround(world, pos.x, pos.y, pos.z, r);
  let maxRise = 0;
  if (grounded) maxRise = opts.stepHeight;
  else if (vel.y <= opts.airStepMaxVy) maxRise = opts.airStepHeight;
  if (maxRise <= 0) return 0;
  const targetY = Math.floor(pos.y + SKIN) + 1;
  const rise = targetY - pos.y;
  if (rise <= 0 || rise > maxRise + 1e-3) return 0;
  // Need headroom where we stand and room on top of the ledge.
  if (!boxFree(world, pos.x, targetY, pos.z, r, h)) return 0;
  if (!boxFree(world, nx, targetY, nz, r, h)) return 0;
  pos.x = nx;
  pos.z = nz;
  pos.y = targetY;
  if (vel.y < 0) vel.y = 0;
  return rise;
}

/**
 * Move the box by `vel * dt`, sliding along voxels. Mutates `pos` and `vel` (blocked velocity
 * components are zeroed). `out` receives the contact report and is returned.
 */
export function moveAndSlide(
  world: VoxelWorld,
  pos: Vector3,
  vel: Vector3,
  dt: number,
  r: number,
  h: number,
  opts: MoveOptions,
  out: MoveResult,
): MoveResult {
  out.onGround = false;
  out.hitCeiling = false;
  out.wallX = 0;
  out.wallZ = 0;
  out.stepOffset = 0;

  // NaN / infinity firewall: garbage in never becomes garbage position out.
  if (!Number.isFinite(vel.x)) vel.x = 0;
  if (!Number.isFinite(vel.y)) vel.y = 0;
  if (!Number.isFinite(vel.z)) vel.z = 0;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;

  depenetrate(world, pos, r, h);

  const startGrounded = vel.y <= 0 && probeGround(world, pos.x, pos.y, pos.z, r);
  const startY = pos.y;

  let dx = vel.x * dt, dy = vel.y * dt, dz = vel.z * dt;
  const maxAbs = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  let n = Math.max(1, Math.ceil(maxAbs / MAX_SUBSTEP));
  if (n > MAX_SUBSTEPS) {
    const s = (MAX_SUBSTEPS * MAX_SUBSTEP) / maxAbs;
    dx *= s; dy *= s; dz *= s;
    n = MAX_SUBSTEPS;
  }
  let sx = dx / n, sy = dy / n, sz = dz / n;

  for (let i = 0; i < n; i++) {
    // ---- Y
    if (sy !== 0) {
      const ny = pos.y + sy;
      if (boxFree(world, pos.x, ny, pos.z, r, h)) {
        pos.y = ny;
      } else if (sy < 0) {
        // Landed: sit exactly on top of the voxel row we sank into.
        pos.y = Math.floor(ny + EPS) + 1;
        vel.y = 0;
        sy = 0;
      } else {
        // Bonked a ceiling.
        pos.y = Math.floor(ny + h - EPS) - h - SKIN;
        vel.y = 0;
        sy = 0;
        out.hitCeiling = true;
      }
    }
    // ---- X
    if (sx !== 0) {
      const nx = pos.x + sx;
      if (boxFree(world, nx, pos.y, pos.z, r, h)) {
        pos.x = nx;
      } else {
        const rise = tryStep(world, pos, vel, nx, pos.z, r, h, opts);
        if (rise > 0) {
          out.stepOffset += rise;
          if (sy < 0) sy = 0;
        } else {
          pos.x = sx > 0 ? Math.floor(nx + r - EPS) - r - SKIN : Math.floor(nx - r + EPS) + 1 + r + SKIN;
          out.wallX = sx > 0 ? -1 : 1;
          vel.x = 0;
          sx = 0;
        }
      }
    }
    // ---- Z
    if (sz !== 0) {
      const nz = pos.z + sz;
      if (boxFree(world, pos.x, pos.y, nz, r, h)) {
        pos.z = nz;
      } else {
        const rise = tryStep(world, pos, vel, pos.x, nz, r, h, opts);
        if (rise > 0) {
          out.stepOffset += rise;
          if (sy < 0) sy = 0;
        } else {
          pos.z = sz > 0 ? Math.floor(nz + r - EPS) - r - SKIN : Math.floor(nz - r + EPS) + 1 + r + SKIN;
          out.wallZ = sz > 0 ? -1 : 1;
          vel.z = 0;
          sz = 0;
        }
      }
    }
    if (sx === 0 && sy === 0 && sz === 0) break;
  }

  let onGround = vel.y <= 0 && probeGround(world, pos.x, pos.y, pos.z, r);

  // Glue to the ground when walking down a 1-block step (keeps stairs smooth both ways).
  if (!onGround && startGrounded && vel.y <= 0 && opts.snapDown > 0 && out.stepOffset === 0) {
    const targetY = Math.ceil(startY - SKIN) - 1;
    const drop = pos.y - targetY;
    if (
      drop > 0 && drop <= opts.snapDown &&
      boxFree(world, pos.x, targetY, pos.z, r, h) &&
      probeGround(world, pos.x, targetY, pos.z, r)
    ) {
      out.stepOffset -= drop;
      pos.y = targetY;
      vel.y = 0;
      onGround = true;
    }
  }

  if (onGround) {
    // The ground probe reaches 0.03 below the feet: settle exactly onto the voxel top.
    pos.y = Math.floor(pos.y + EPS);
    vel.y = 0;
  }

  clampToWorld(world, pos, vel, r, h);
  out.onGround = onGround;
  return out;
}

/**
 * Distance from the side of the box to a vertical wall face in the axis direction (dx, dz)
 * (exactly one of them is +-1), or -1 if there is no wall within `maxDist`.
 * `y0`/`y1` are the two world heights that must BOTH be solid (pass the same value twice to
 * require only one).
 */
export function probeWall(
  world: VoxelWorld, x: number, z: number, r: number, dx: number, dz: number, maxDist: number, y0: number, y1: number,
): number {
  const vy0 = Math.floor(y0), vy1 = Math.floor(y1);
  if (dx !== 0) {
    const edge = x + dx * r;
    const cx = Math.floor(edge + dx * maxDist);
    const cz = Math.floor(z);
    if (!world.isSolid(cx, vy0, cz) || !world.isSolid(cx, vy1, cz)) return -1;
    const gap = dx > 0 ? cx - edge : edge - (cx + 1);
    return gap < 0 ? 0 : gap;
  }
  const edge = z + dz * r;
  const cz = Math.floor(edge + dz * maxDist);
  const cx = Math.floor(x);
  if (!world.isSolid(cx, vy0, cz) || !world.isSolid(cx, vy1, cz)) return -1;
  const gap = dz > 0 ? cz - edge : edge - (cz + 1);
  return gap < 0 ? 0 : gap;
}
