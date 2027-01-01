/**
 * Blowing props up. Pure: decides which props a blast destroys and returns the coloured
 * quarter-size pieces to throw across the room; `stepDebris` moves them. MicroDebrisPool in
 * renderer.ts draws them.
 */
import { MICRO, buildGrid, hash, type MicroGrid, type MicroPropDef } from './schema';
import { getProp } from './catalog';
import { propBounds, propToWorld, type PlacedProp, type Vec3 } from './placement';

export interface MicroDebris {
  /** Centre of the piece. */
  position: Vec3;
  /** World units per second. */
  velocity: Vec3;
  /** Euler angles and their rates (rad, rad/s). */
  rotation: Vec3;
  spin: Vec3;
  /** Edge length: one sub-voxel. */
  size: number;
  /** sRGB hex of the sub-voxel it came from. */
  color: number;
  /** Emissive level of that sub-voxel (embers keep glowing). */
  glow: number;
  /** Seconds left. */
  life: number;
}

export interface ShatterOptions {
  /** Speed of the pieces at the heart of the blast. Default 4 + 1.2 * radius. */
  force?: number;
  /** Upper limit of pieces per prop; bigger props are sampled evenly. Default 56. */
  maxPiecesPerProp?: number;
  /**
   * Pieces for a prop that brings its own (a door, whose leaves may stand open); null or [] =
   * break its micro-grid apart as usual.
   */
  pieces?(prop: PlacedProp): MicroDebris[] | null;
}

export interface ShatterResult<P extends PlacedProp> {
  /** Props the blast missed: the new list to keep. */
  remaining: P[];
  destroyed: P[];
  debris: MicroDebris[];
}

const gridCache = new Map<string, MicroGrid>();
/** Shared, read-only grid of a prop. */
export function cachedGrid(def: MicroPropDef, variant?: string): MicroGrid {
  const key = `${def.id}:${variant ?? ''}`;
  let grid = gridCache.get(key);
  if (!grid) gridCache.set(key, (grid = buildGrid(def, variant)));
  return grid;
}

const outside = (v: number, lo: number, hi: number): number => (v < lo ? lo - v : v > hi ? v - hi : 0);

/** True when any filled sub-voxel of the prop reaches into the sphere. */
export function propTouchesSphere(p: PlacedProp, center: Vec3, radius: number): boolean {
  const def = getProp(p.propId), box = propBounds(def, p);
  const dx = outside(center.x, box.min.x, box.max.x), dy = outside(center.y, box.min.y, box.max.y), dz = outside(center.z, box.min.z, box.max.z);
  if (dx * dx + dy * dy + dz * dz > radius * radius) return false;
  const h = MICRO / 2;
  let hit = false;
  cachedGrid(def, p.variant).forEach((x, y, z) => {
    if (hit) return;
    const c = propToWorld(def, p, x + 0.5, y + 0.5, z + 0.5);
    const ex = outside(center.x, c.x - h, c.x + h), ey = outside(center.y, c.y - h, c.y + h), ez = outside(center.z, c.z - h, c.z + h);
    hit = ex * ex + ey * ey + ez * ez <= radius * radius;
  });
  return hit;
}

/**
 * Removes every prop caught in a blast and returns its pieces. A prop shatters whole: a bed with
 * a bite taken out of it would look broken in the wrong way. `props` itself is not modified.
 */
export function shatterPropsInRadius<P extends PlacedProp>(props: readonly P[], center: Vec3, radius: number, options: ShatterOptions = {}): ShatterResult<P> {
  const result: ShatterResult<P> = { remaining: [], destroyed: [], debris: [] };
  if (!(radius > 0) || !Number.isFinite(radius + center.x + center.y + center.z)) return { ...result, remaining: [...props] };
  const force = options.force ?? 4 + radius * 1.2;
  props.forEach((p, i) => {
    if (!propTouchesSphere(p, center, radius)) result.remaining.push(p);
    else {
      result.destroyed.push(p);
      const own = options.pieces?.(p);
      if (own && own.length > 0) for (const piece of own) result.debris.push(piece);
      else breakApart(p, i, center, radius, force, options.maxPiecesPerProp ?? 56, result.debris);
    }
  });
  return result;
}

function breakApart(p: PlacedProp, seed: number, center: Vec3, radius: number, force: number, maxPieces: number, out: MicroDebris[]): void {
  const def = getProp(p.propId), grid = cachedGrid(def, p.variant);
  const shell: { x: number; y: number; z: number; color: number; glow: number }[] = [];
  grid.forEach((x, y, z, color, glow) => {
    const buried = grid.has(x + 1, y, z) && grid.has(x - 1, y, z) && grid.has(x, y + 1, z) && grid.has(x, y - 1, z) && grid.has(x, y, z + 1) && grid.has(x, y, z - 1);
    if (!buried) shell.push({ x, y, z, color, glow });
  });
  const count = Math.min(shell.length, Math.max(1, Math.floor(maxPieces)));
  for (let k = 0; k < count; k++) {
    const v = shell[Math.floor(((k + 0.5) * shell.length) / count)];
    const rnd = (n: number): number => hash(v.x, v.y, v.z, seed * 31 + n);
    const position = propToWorld(def, p, v.x + 0.5, v.y + 0.5, v.z + 0.5);
    let dx = position.x - center.x, dy = position.y - center.y, dz = position.z - center.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 1e-4) {
      dx /= dist; dy /= dist; dz /= dist;
    } else {
      dx = 0; dy = 1; dz = 0;
    }
    // Pieces near the blast fly hardest; the far end of a long table still gets a good shove.
    const speed = force * (0.55 + 0.45 * Math.max(0, 1 - dist / (radius * 1.6))) * (0.7 + 0.6 * rnd(1));
    out.push({
      position,
      velocity: {
        x: dx * speed + (rnd(2) - 0.5) * force * 0.35,
        y: dy * speed * 0.7 + force * (0.3 + 0.35 * rnd(3)),
        z: dz * speed + (rnd(4) - 0.5) * force * 0.35,
      },
      rotation: { x: rnd(5) * Math.PI, y: rnd(6) * Math.PI, z: rnd(7) * Math.PI },
      spin: { x: (rnd(8) - 0.5) * 16, y: (rnd(9) - 0.5) * 16, z: (rnd(10) - 0.5) * 16 },
      size: MICRO,
      color: v.color,
      glow: v.glow,
      life: 2.4 + rnd(11) * 1.6,
    });
  }
}

const GRAVITY = 22;

/** Advance one piece: gravity, bounce, friction. Returns false once its life has run out. */
export function stepDebris(d: MicroDebris, dt: number, solidAt: (x: number, y: number, z: number) => boolean): boolean {
  d.life -= dt;
  if (d.life <= 0) return false;
  const { position: p, velocity: v } = d, h = d.size / 2;
  v.y -= GRAVITY * dt;
  // One axis at a time, so a piece slides along walls and floors instead of sticking to them.
  const nx = p.x + v.x * dt;
  if (solidAt(nx + Math.sign(v.x) * h, p.y, p.z)) v.x *= -0.35;
  else p.x = nx;
  const nz = p.z + v.z * dt;
  if (solidAt(p.x, p.y, nz + Math.sign(v.z) * h)) v.z *= -0.35;
  else p.z = nz;
  const ny = p.y + v.y * dt;
  if (solidAt(p.x, ny + Math.sign(v.y) * h, p.z)) {
    v.y = Math.abs(v.y) > 1.2 ? v.y * -0.35 : 0;
    const drag = Math.exp(-14 * dt);
    v.x *= drag; v.z *= drag;
    d.spin.x *= drag; d.spin.y *= drag; d.spin.z *= drag;
  } else p.y = ny;
  d.rotation.x += d.spin.x * dt; d.rotation.y += d.spin.y * dt; d.rotation.z += d.spin.z * dt;
  return true;
}
