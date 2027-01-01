/**
 * Wall trim: catalog, geometry, the flush wall anchor, triangle budgets, tints, glow and placement on
 * all four sides of a wall. Headless: three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cachedMesh, meshBone, sculptBone, trianglesOf } from '../src/voxel/entities';
import { DOORS, doorYaw } from '../src/voxel/gear';
import {
  FACINGS, TINTS, TRIMS, TRIM_BUDGET, TRIM_IDS, TRIM_TINTS,
  TrimRig, allTrim, attachToWall, buildTrim, getTrim, glowOf, mountToWorld, trimBounds, trimGeometry,
  type Facing, type TrimPiece,
} from '../src/voxel/trim';

const PIECES = allTrim();
const named = PIECES.map((p): [string, TrimPiece] => [p.key, p]);
const EPS = 1e-6;
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));

interface Corner { p: THREE.Vector3; n: THREE.Vector3 }
/** Every mesh vertex in world space, with its normal. */
function corners(root: THREE.Object3D): Corner[] {
  root.updateWorldMatrix(true, true);
  const out: Corner[] = [], turn = new THREE.Matrix3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position'), nor = mesh.geometry.getAttribute('normal');
    turn.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) out.push({ p: new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld), n: new THREE.Vector3().fromBufferAttribute(nor, i).applyMatrix3(turn).normalize() });
  });
  return out;
}
const boxOf = (root: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromPoints(corners(root).map((c) => c.p));
const expectPoint = (got: THREE.Vector3 | { x: number; y: number; z: number }, want: { x: number; y: number; z: number }): void => {
  for (const k of ['x', 'y', 'z'] as const) expect(got[k], k).toBeCloseTo(want[k], 5);
};

// ============================================================================ catalog

describe('trim catalog', () => {
  it('has the 14 pieces: 4 windows, 4 signs, 3 accents, 3 festival decorations', () => {
    expect(TRIMS.map((t) => t.id)).toEqual([...TRIM_IDS]);
    expect(new Set(TRIM_IDS).size).toBe(14);
    const count = (c: string): number => TRIMS.filter((t) => t.category === c).length;
    expect([count('window'), count('sign'), count('accent'), count('festival')]).toEqual([4, 4, 3, 3]);
    expect(new Set(TRIMS.map((t) => t.name)).size).toBe(14);
  });

  it('offers every window for 2x2 and 3x2 walls', () => {
    for (const t of TRIMS.filter((s) => s.category === 'window')) expect(t.spans, t.id).toEqual([{ w: 2, h: 2 }, { w: 3, h: 2 }]);
    expect(PIECES.length).toBe(18);
  });

  it('hands out one shared object per choice and rejects unknown ones', () => {
    expect(getTrim('window_circular_moon:3x2')).toBe(getTrim('window_circular_moon', { size: '3x2' }));
    expect(getTrim('window_circular_moon')).toBe(getTrim('window_circular_moon', { size: '2x2', tint: 'festival_crimson' }));
    expect(() => getTrim('window_porthole')).toThrow(/window_porthole/);
    expect(() => getTrim('window_circular_moon', { size: '9x9' })).toThrow(/9x9/);
    expect(() => getTrim('sign_hall_plaque', { tint: 'mauve' as never })).toThrow(/mauve/);
    expect(() => getTrim('wall_scroll_banner', { accent: -1 })).toThrow(/accent/);
  });

  it('keeps the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/trim/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(8);
    for (const [file, text] of Object.entries(raw)) expect(text, file).not.toMatch(/from 'three|\b(document|window|performance|Date)\.\w|Math\.random|new Date/);
  });
});

// ============================================================================ geometry

describe.each(named)('%s', (_key, piece) => {
  const rig = new TrimRig(piece), rest = corners(rig.root), box = new THREE.Box3().setFromPoints(rest.map((c) => c.p));

  it('meshes to finite, in-range numbers', () => {
    for (const b of piece.bones) {
      const m = cachedMesh(b)!;
      for (const k of ['positions', 'normals', 'colors', 'emissive', 'cell'] as const) expect(firstBad(m[k]), `${b.id} ${k}`).toBe(-1);
      expect(m.positions.length, b.id).toBeGreaterThan(0);
      expect(Math.min(...m.colors), b.id).toBeGreaterThanOrEqual(0);
      expect(Math.max(...m.colors), b.id).toBeLessThanOrEqual(1);
      expect(Math.max(...m.indices), b.id).toBeLessThan(m.positions.length / 3);
    }
  });

  it('is deterministic: a second build gives the same bytes', () => {
    const spec = TRIMS.find((t) => t.id === piece.id)!, again = spec.bones(TINTS.festival_crimson, piece.span);
    expect(again.map((b) => b.id)).toEqual(piece.bones.map((b) => b.id));
    again.forEach((b, i) => {
      const fresh = meshBone(b)!, first = cachedMesh(piece.bones[i])!;
      for (const k of ['positions', 'colors', 'emissive', 'indices'] as const) {
        const a: ArrayLike<number> = fresh[k], c: ArrayLike<number> = first[k];
        expect(a.length, `${b.id} ${k}`).toBe(c.length);
        expect(Array.prototype.every.call(a, (v: number, n: number) => v === c[n]), `${b.id} ${k}`).toBe(true);
      }
    });
  });

  it(`stays within ${TRIM_BUDGET} triangles`, () => {
    expect(piece.budget).toBe(TRIM_BUDGET);
    expect(rig.triangles).toBe(trianglesOf(piece.bones));
    expect(rig.triangles).toBeLessThanOrEqual(TRIM_BUDGET);
    expect(rig.triangles).toBeGreaterThan(200);
  });

  it('sits flush on the wall, inside its span and its reach', () => {
    expect(box.min.z).toBeCloseTo(0, 6);
    expect(box.max.z).toBeLessThanOrEqual(piece.reach + EPS);
    expect(box.min.x).toBeGreaterThanOrEqual(-piece.span.w / 2 - EPS);
    expect(box.max.x).toBeLessThanOrEqual(piece.span.w / 2 + EPS);
    expect(box.min.y).toBeGreaterThanOrEqual(-EPS);
    expect(box.max.y).toBeLessThanOrEqual(piece.span.h + EPS);
  });

  it('cannot z-fight: every face on the wall plane looks into the wall', () => {
    let touching = 0;
    for (let i = 0; i < rest.length; i += 4) {
      if (!rest.slice(i, i + 4).every((c) => Math.abs(c.p.z) < EPS)) continue;
      touching++;
      expect(rest[i].n.z).toBeCloseTo(-1, 5);
    }
    expect(touching, 'something has to touch the wall').toBeGreaterThan(0);
  });

  it('never swings into the wall or off its span', () => {
    for (let t = 0; t < 40; t += 2.37) {
      rig.update(t);
      const b = boxOf(rig.root);
      expect(b.min.z, `t ${t}`).toBeGreaterThanOrEqual(-EPS);
      expect(Math.max(-b.min.x, b.max.x), `t ${t}`).toBeLessThanOrEqual(piece.span.w / 2 + 0.1);
    }
  });

  it('has the same bounds in the pure helper, the live rig and the still mesh', () => {
    const pure = trimBounds(piece), still = trimGeometry(piece).boundingBox!;
    for (const b of [box, still]) { expectPoint(b.min, pure.min); expectPoint(b.max, pure.max); }
    expect(new TrimRig(piece, { still: true }).triangles).toBe(rig.triangles);
  });

  it('glows within its limit', () => {
    expect(glowOf(piece.bones).max).toBeLessThanOrEqual(piece.maxGlow);
  });
});

it('keeps the night glow subtle: only lanterns and the forge billet come near a lantern block', () => {
  const bright = PIECES.filter((p) => glowOf(p.bones).max > 0.6).map((p) => p.id);
  expect(new Set(bright)).toEqual(new Set(['sign_forge_anvil', 'festival_lantern_garland']));
  for (const p of PIECES) expect(glowOf(p.bones).max, p.key).toBeLessThan(1.4);
});

it('lines up where pieces repeat: railings, garlands and eaves brackets fill their span edge to edge', () => {
  for (const id of ['stone_balustrade_rail', 'festival_lantern_garland', 'eaves_dougong_bracket']) {
    const p = getTrim(id), b = trimBounds(p);
    expect([b.min.x, b.max.x], id).toEqual([-p.span.w / 2, p.span.w / 2]);
  }
  expect(trimBounds(getTrim('eaves_dougong_bracket')).max.y).toBe(1);
  expect(trimBounds(getTrim('stone_balustrade_rail')).min.y).toBe(0);
});

// ============================================================================ tints

describe('tints', () => {
  it('matches the Lacquer Pavilion Door in its native colours', () => {
    const door = new Set<number>(), leaf = DOORS.find((d) => d.style === 'lacquer_pavilion_door')!.leaves.left;
    sculptBone(leaf)!.forEach((_x, _y, _z, c) => door.add(c.color));
    const { lacquer, lacquerLight, lacquerDark, trim } = TINTS.festival_crimson;
    for (const c of [lacquer, lacquerLight, lacquerDark, trim]) expect(door.has(c), c.toString(16)).toBe(true);
  });

  it.each(named)('%s: four different looks over the same cells and the same light', (_key, piece) => {
    const size = `${piece.span.w}x${piece.span.h}` as const, looks = new Set<string>();
    const cellsOf = (p: TrimPiece): { shape: string; colours: string } => {
      const shape: string[] = [], colours: string[] = [];
      for (const b of p.bones) sculptBone(b)!.forEach((x, y, z, c) => { shape.push(`${b.id}:${x},${y},${z}:${c.glow}`); colours.push(c.color.toString(16)); });
      return { shape: shape.join(' '), colours: colours.join(' ') };
    };
    const native = cellsOf(piece).shape;
    for (const tint of TRIM_TINTS) {
      const p = getTrim(piece.id, { size, tint }), c = cellsOf(p);
      expect(c.shape === native, tint).toBe(true);
      expect(trianglesOf(p.bones), tint).toBeLessThanOrEqual(TRIM_BUDGET);
      looks.add(c.colours);
    }
    expect(looks.size).toBe(TRIM_TINTS.length);
  });

  it('dyes the banner in any faction colour and leaves the rest of it alone', () => {
    const has = (p: TrimPiece, hex: number): boolean => p.bones.some((b) => { let hit = false; sculptBone(b)!.forEach((_x, _y, _z, c) => { hit ||= c.color === hex; }); return hit; });
    const plain = getTrim('wall_scroll_banner'), dyed = getTrim('wall_scroll_banner', { accent: 0x35307e });
    expect(dyed).not.toBe(plain);
    expect([has(plain, 0x35307e), has(dyed, 0x35307e)]).toEqual([false, true]);
    expect(has(dyed, TINTS.festival_crimson.silk)).toBe(false);
    expect(has(dyed, TINTS.festival_crimson.trim)).toBe(true);
  });
});

// ============================================================================ placement

describe('attachToWall', () => {
  const WALL = { x: 10, y: 4, z: 20 };
  const OUT: Record<Facing, [number, number]> = { S: [0, 1], W: [-1, 0], N: [0, -1], E: [1, 0] };
  /** The plane of the wall block's face on each side, and the axis it is on. */
  const PLANE: Record<Facing, ['x' | 'z', number]> = { S: ['z', 21], N: ['z', 20], E: ['x', 11], W: ['x', 10] };

  it.each(FACINGS.flatMap((f) => PIECES.map((p): [Facing, string, TrimPiece] => [f, p.key, p])))('%s face, %s: flush, in front and over its own voxels', (facing, _key, piece) => {
    const rig = new TrimRig(piece).attach(WALL, facing), m = rig.mount!, box = boxOf(rig.root), [axis, plane] = PLANE[facing];
    const sign = OUT[facing][0] + OUT[facing][1], along = axis === 'x' ? 'z' : 'x';
    expect([m.normal.x, m.normal.y, m.normal.z]).toEqual([OUT[facing][0], 0, OUT[facing][1]]);
    // The back is on the block's face and everything else is outside the wall.
    expect(sign > 0 ? box.min[axis] : box.max[axis]).toBeCloseTo(plane, 5);
    expect(Math.abs((sign > 0 ? box.max[axis] : box.min[axis]) - plane)).toBeLessThanOrEqual(piece.reach + EPS);
    // It covers the voxels from wallPos on, and no others.
    expect(box.min[along]).toBeGreaterThanOrEqual(WALL[along] - 1e-5);
    expect(box.max[along]).toBeLessThanOrEqual(WALL[along] + piece.span.w + 1e-5);
    expect(box.min.y).toBeGreaterThanOrEqual(WALL.y - 1e-5);
    expect(box.max.y).toBeLessThanOrEqual(WALL.y + piece.span.h + 1e-5);
    expectPoint(box.min, m.bounds.min);
    expectPoint(box.max, m.bounds.max);
    expect(m.voxels.length).toBe(piece.span.w * piece.span.h);
    for (const v of m.voxels) expect(v[axis]).toBe(WALL[axis]);
    expect(new Set(m.voxels.map((v) => `${v.x},${v.y},${v.z}`)).size).toBe(m.voxels.length);
  });

  it('turns the front to the facing, the way doors and props turn', () => {
    FACINGS.forEach((facing, rot) => {
      const rig = buildTrim('window_lacquer_lattice').attach(WALL, facing), m = rig.mount!;
      expect(m.yaw).toBe(doorYaw({ x: 0, y: 0, z: 0, rot: rot as 0 | 1 | 2 | 3 }));
      rig.root.updateWorldMatrix(true, false);
      expectPoint(new THREE.Vector3(0, 0, 1).transformDirection(rig.root.matrixWorld), m.normal);
      expectPoint(rig.root.localToWorld(new THREE.Vector3(0.4, 1.2, 0.3)), mountToWorld(m, 0.4, 1.2, 0.3));
    });
  });

  it('takes half steps and refuses nonsense', () => {
    const p = getTrim('sign_hall_plaque');
    expect(attachToWall(p, { x: 1.5, y: 2.25, z: 3 }, 'S').position).toEqual({ x: 3, y: 2.25, z: 4 });
    expect(attachToWall(p, { x: 1, y: 2, z: 3 }, 'W').position).toEqual({ x: 1, y: 2, z: 4.5 });
    expect(() => attachToWall(p, { x: NaN, y: 0, z: 0 }, 'S')).toThrow(/bad wall position/);
    expect(() => attachToWall(p, WALL, 'up' as never)).toThrow(/up/);
  });
});
