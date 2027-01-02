/** Town Post House, its mail carriers and its furniture: shell, anchors, glow, repair; poses, hitboxes, budgets. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { CELL, cachedMesh, sculptBone, trianglesOf } from '../src/voxel/entities';
import { applyPose, buildEntity } from '../src/voxel/entities/rig';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import {
  COUNTER_X1, COUNTER_Z, COURIER_BARDING, HALL, LOFT, MAIL_CARRIERS, MAIL_PROPS, MID, POST_ANCHORS, POST_PROP_PLACEMENTS, STAIRS,
  clipOf, drawPostHouse, getCarrier, getPostProp, glowFlux, hiddenBones, poseCarrier, stampPostHouse, townPostHouse, type PostAnchor, type PostAnchors,
} from '../src/voxel/mailPost';
import { buildCarrier, fitBarding, type CarrierRig } from '../src/voxel/mailPost/rig';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, registerStamp, removeStamp, socketCells, worldSocket } from '../src/voxel/prefabs';
import { PropField, barrierCells } from '../src/voxel/props/field';
import { LooseProps } from '../src/voxel/props/loose';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { propBounds } from '../src/voxel/props/placement';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

// The pack is not in the shared catalog; the prop field looks props up there, so lend it ours.
vi.mock('../src/voxel/props/catalog', async (original) => {
  const real = await original<typeof import('../src/voxel/props/catalog')>();
  const { MAIL_PROPS: ours } = await import('../src/voxel/mailPost/props');
  return { ...real, PROPS: [...real.PROPS, ...ours], getProp: (id: string) => ours.find((p) => p.id === id) ?? real.getProp(id) };
});

type Cell = { x: number; y: number; z: number };
const FLOOR = 9, ORIGIN = { x: 8, y: FLOOR, z: 8 };
const g = townPostHouse.grid;
const STATES = MAIL_PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

function meadow(size = 48): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, 7, size - 1, BlockId.Dirt);
  w.fill(0, 8, 0, size - 1, 8, size - 1, BlockId.Grass);
  return w;
}
const key = (c: Cell): string => `${c.x},${c.y},${c.z}`;
const reaches = (w: VoxelWorld, a: Cell, b: Cell): boolean => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const headroom = (x: number, y: number, z: number): number => {
  let n = 0;
  while (y + n < g.h && !g.isBlock(x, y + n, z)) n++;
  return n;
};
/** Everywhere a person stands; the perches are for birds. */
const posts = (a: PostAnchors): PostAnchor[] => Object.entries(a).flatMap(([k, v]) => (k === 'loftPerchSpots' ? [] : [v as PostAnchor]));

describe('Post House: shell', () => {
  it('fills a 23 x 19 plot with real, breakable blocks on an unbroken base', () => {
    expect([townPostHouse.dims.x, townPostHouse.dims.z]).toEqual([23, 19]);
    g.forEach((x, y, z, c) => {
      if (c === CarveAir || c === Unchanged) return;
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] === 1) throw new Error(`bad block ${c} at ${x},${y},${z}`);
    });
    for (let z = 0; z < 19; z++) for (let x = 0; x < 23; x++) expect(g.isBlock(x, 0, z), `base ${x},${z}`).toBe(true);
  });

  it.each([1, 2, 3] as const)('pass %i has no floating voxels', (pass) => {
    const grid = drawPostHouse(pass).grid, seen = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!grid.isBlock(x, y, z) || seen.has(grid.index(x, y, z))) return;
      seen.add(grid.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < 19; z++) for (let x = 0; x < 23; x++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
    }
    const floating: string[] = [];
    grid.forEach((x, y, z, c) => { if (grid.isBlock(x, y, z) && !seen.has(grid.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`); });
    expect(floating).toEqual([]);
  });

  it('has a 3 x 4 street door, ceilings of 5 or more, and headroom under every lamp', () => {
    for (let x = MID - 1; x <= MID + 1; x++) expect(headroom(x, HALL + 1, 12)).toBe(4);
    const typical = (y: number, x0: number, z0: number, x1: number, z1: number): number => {
      const h: number[] = [];
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (g.isBlock(x, y - 1, z) && !g.isBlock(x, y, z)) h.push(headroom(x, y, z));
      expect(Math.min(...h)).toBeGreaterThanOrEqual(3);
      return h.sort((a, b) => a - b)[Math.floor(h.length / 3)];
    };
    expect(typical(HALL + 1, 3, 4, 14, 11)).toBeGreaterThanOrEqual(5);
    expect(typical(LOFT + 1, 5, 4, 14, 10)).toBeGreaterThanOrEqual(5);
  });

  it('opens the loft to the sky on all four sides', () => {
    const open = (cells: readonly (readonly [number, number])[]): number => cells.filter(([x, z]) => [LOFT + 3, LOFT + 4].every((y) => !g.isBlock(x, y, z))).length;
    const xs = Array.from({ length: 13 }, (_, i) => 5 + i), zs = Array.from({ length: 7 }, (_, i) => 4 + i);
    for (const side of [xs.map((x) => [x, 3] as const), xs.map((x) => [x, 11] as const), zs.map((z) => [4, z] as const), zs.map((z) => [18, z] as const)]) expect(open(side)).toBeGreaterThanOrEqual(3);
  });

  it('climbs to the loft by stairs three wide', () => {
    for (let i = 1; i < LOFT - HALL; i++) for (let x = STAIRS.x0; x <= STAIRS.x1; x++) {
      expect(g.isBlock(x, HALL + i, STAIRS.foot + 1 - i), `step ${i}`).toBe(true);
      expect(headroom(x, HALL + i + 1, STAIRS.foot + 1 - i), `over step ${i}`).toBeGreaterThanOrEqual(3);
    }
    for (let x = 3; x < COUNTER_X1; x++) expect(g.isBlock(x, HALL + 1, COUNTER_Z)).toBe(true);
  });
});

describe('Post House: anchors and furniture', () => {
  it.each(ROTATIONS)('rotation %i: furnished, every anchor can be stood on and walked to and from the street', (r) => {
    const world = meadow(), m = stampPostHouse(world, ORIGIN, { rotation: r });
    new PropField(world, m.props);
    for (const c of socketCells(m.stamp, `S${MID}`)) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    const street = worldSocket(m.stamp, `S${MID}`).center;
    expect(key(m.anchors.arrival)).toBe(key(street));
    for (const a of posts(m.anchors)) {
      expect(isStandable(world, a.x, a.y, a.z), `stand ${key(a)}`).toBe(true);
      expect(reaches(world, street, a), `street -> ${key(a)}`).toBe(true);
      expect(reaches(world, a, street), `${key(a)} -> street`).toBe(true);
    }
    for (const p of m.anchors.loftPerchSpots) {
      expect(world.isSolid(p.x, p.y - 1, p.z), `perch ${key(p)}`).toBe(true);
      expect(world.isSolid(p.x, p.y, p.z)).toBe(false);
    }
  });

  it('gives the postmaster a counter to face, and the customer the other side of it', () => {
    const { postmasterSpot: a, customerSpot: b, sortingCounter: c } = POST_ANCHORS;
    expect([a.z, c.z, b.z]).toEqual([COUNTER_Z - 1, COUNTER_Z - 1, COUNTER_Z + 1]);
    expect([a.facing, b.facing]).toEqual(['S', 'N']);
    expect(POST_ANCHORS.loftPerchSpots).toHaveLength(4);
  });

  it.each(ROTATIONS)('rotation %i: every prop stands on something, clear of walls, the doorway, anchors and each other', (r) => {
    const world = meadow(), m = stampPostHouse(world, ORIGIN, { rotation: r }), eps = 1e-6;
    const spots = new Set(posts(m.anchors).flatMap((a) => [key(a), key({ ...a, y: a.y + 1 })]));
    const boxes = m.props.map((p) => propBounds(getPostProp(p.propId), p)), along = m.door.at.rot % 2 === 0;
    const doorway = new Set([0, 1, 2].flatMap((t) => [-1, 0, 1].map((s) => key({ x: m.door.at.x + (along ? t : s), y: m.door.at.y, z: m.door.at.z + (along ? s : t) }))));
    m.props.forEach((p, i) => {
      const b = boxes[i], def = getPostProp(p.propId);
      for (let z = Math.floor(b.min.z + eps); z < b.max.z - eps; z++) for (let x = Math.floor(b.min.x + eps); x < b.max.x - eps; x++) {
        expect(world.isSolid(x, b.min.y - 1, z), `${p.propId} floor ${x},${z}`).toBe(true);
        for (let y = Math.floor(b.min.y); y < b.max.y - eps; y++) expect(world.isSolid(x, y, z), `${p.propId} in a wall at ${x},${y},${z}`).toBe(false);
      }
      for (const c of barrierCells(def, p)) {
        expect(spots.has(key(c)), `${p.propId} on an anchor ${key(c)}`).toBe(false);
        expect(doorway.has(key(c)), `${p.propId} in the doorway`).toBe(false);
      }
      for (let j = 0; j < i; j++) {
        const o = boxes[j];
        const hit = (['x', 'y', 'z'] as const).every((k) => b.min[k] < o.max[k] - eps && o.min[k] < b.max[k] - eps);
        expect(hit, `${p.propId} in ${m.props[j].propId}`).toBe(false);
      }
    });
  });

  it('keeps its glow budget: at most 24 lights, lamps and glowing props together, in every palette', () => {
    for (const palette of [undefined, ...PALETTE_THEME_IDS]) {
      const m = stampPostHouse(meadow(), ORIGIN, { palette });
      const lamps = [...m.stamp.voxels.values()].filter((id) => EMISSIVE[id] >= 1).length;
      const glowing = m.props.filter((p) => buildGrid(getPostProp(p.propId), p.variant).glow.some((v) => v > 0)).length;
      expect(lamps + glowing).toBeLessThanOrEqual(24);
      expect(lamps).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('Post House: in the world', () => {
  it.each(PALETTE_THEME_IDS)('wears %s without changing its collision or adding light', (palette) => {
    const plain = stampPostHouse(meadow(), ORIGIN), themed = stampPostHouse(meadow(), ORIGIN, { palette });
    expect([...themed.stamp.voxels.keys()]).toEqual([...plain.stamp.voxels.keys()]);
    for (const [i, id] of themed.stamp.voxels) {
      const was = plain.stamp.voxels.get(i)!;
      if (SOLID[id] !== SOLID[was] || EMISSIVE[id] > EMISSIVE[was]) throw new Error(`${BLOCKS[was].name} -> ${BLOCKS[id].name}`);
    }
  });

  it('can be blasted, hammered back whole, and taken away again', () => {
    const world = meadow(), { stamp } = stampPostHouse(world, ORIGIN, { rotation: 1, palette: 'imperial_gold' });
    const registry = new PrefabRegistry(world), info = registerStamp(registry, world, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    for (const [x, y, z] of [[9, 4, 11], [9, 12, 8]]) world.carveSphere(ORIGIN.x + x, FLOOR + y, ORIGIN.z + z, 6);
    expect(registry.integrity(info.id)).toBeLessThan(1);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('room filled in');
    registry.dispose();
    const fresh = meadow(), before = fresh.snapshot();
    removeStamp(fresh, stampPostHouse(fresh, ORIGIN, { rotation: 1 }).stamp);
    expect(fresh.snapshot().every((v, i) => v === before[i])).toBe(true);
  });
});

describe('mail props', () => {
  it('are the six briefed, and all but the manor letter box furnish the Post House', () => {
    expect(MAIL_PROPS.map((p) => p.id).sort()).toEqual(['manor_letter_box', 'parcel_sorting_rack', 'tied_mailbag_stack', 'town_mailbox_post', 'wax_seal_writing_desk', 'wooden_pigeon_coop']);
    const used = new Set(POST_PROP_PLACEMENTS.map((p) => p.propId));
    expect(MAIL_PROPS.filter((p) => !used.has(p.id)).map((p) => p.id)).toEqual(['manor_letter_box']);
  });

  it.each(STATES)('$label is deterministic, fills its box, has no loose pieces and keeps its budgets', ({ def, variant }) => {
    const grid = buildGrid(def, variant), mesh = meshMicroGrid(grid), { x: dx, y: dy, z: dz } = grid.dims;
    expect(meshMicroGrid(buildGrid(def, variant))).toEqual(mesh);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    mesh.positions.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    expect(min).toEqual([0, 0, 0]);
    expect(max).toEqual([dx * MICRO, dy * MICRO, dz * MICRO]);
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    // Touching by a face or an edge counts as joined, as in the shared catalog.
    const seen = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!grid.has(x, y, z) || seen.has(grid.index(x, y, z))) return;
      seen.add(grid.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let x = 0; x < dx; x++) for (let z = 0; z < dz; z++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) push(x + i, y + j, z + k);
    }
    expect(seen.size).toBe(grid.filled);
    expect(mesh.quadCount * 2).toBeLessThanOrEqual(3000);
    const lit = [...grid.glow].filter((v) => v > 0);
    expect(lit.length > 0).toBe(def.emissive === true);
    expect(lit.length).toBeLessThanOrEqual(8);
    for (const v of lit) expect(v).toBeLessThan(1.4);
  });

  it('the letter box shows whether it holds mail: same plinth, flag and letter only when it does', () => {
    const box = getPostProp('manor_letter_box');
    expect(Object.keys(box.variants!)).toEqual(['empty', 'has_mail']);
    expect(meshMicroGrid(buildGrid(box, 'empty'))).toEqual(meshMicroGrid(buildGrid(box)));
    expect(meshMicroGrid(buildGrid(box, 'has_mail'))).not.toEqual(meshMicroGrid(buildGrid(box)));
  });

  it('the mailbags can be kicked along, and cut open in three', () => {
    const world = new VoxelWorld(32, 32, 32);
    world.fill(0, 1, 0, 31, 3, 31, BlockId.Stone);
    world.seal();
    const field = new PropField(world, [{ propId: 'tied_mailbag_stack', x: 10, y: 4, z: 10 }]), loose = new LooseProps(world, field);
    const from = { x: 9, y: 4.6, z: 11 }, east = { x: 1, y: 0, z: 0 };
    expect(loose.strike(from, east, 2.8, 'kick', { forward: 9, up: 5 })).toBe(1);
    for (let i = 0; i < 900 && loose.awakeCount > 0; i++) loose.step(1 / 60);
    expect(loose.awakeCount).toBe(0);
    expect(field.props[0].away!.pos.x).toBeGreaterThan(12);
    loose.reset();
    for (let i = 0; i < 2; i++) { loose.strike(from, east, 4, 'blade'); expect(field.props[0].shattered, `cut ${i + 1}`).toBe(false); }
    loose.strike(from, east, 4, 'blade');
    expect(field.props[0].shattered).toBe(true);
  });
});

// ============================================================================ carriers

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
function bounds(o: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3(), v = V();
  o.updateWorldMatrix(true, true);
  o.traverseVisible((m) => {
    const p = (m as THREE.Mesh).isMesh ? (m as THREE.Mesh).geometry.getAttribute('position') : undefined;
    for (let i = 0; p && i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return box;
}
const places = (r: CarrierRig, clip: string, k: number): THREE.Vector3[] => { r.act(0, { clip, k }); r.root.updateWorldMatrix(true, true); return [...r.bones.values()].map((n) => n.getWorldPosition(V())); };
const CLIPS: Record<string, string[]> = {
  carrier_pigeon: ['perch', 'wing_beat', 'glide', 'startled_flutter'],
  spirit_mail_crane: ['glide', 'bank', 'dive_deliver', 'ward_shimmer'],
  imperial_courier_barding: ['stand', 'march', 'gallop'],
};

describe('mail carriers', () => {
  it('are the three briefed', () => {
    expect(MAIL_CARRIERS.map((m) => m.id)).toEqual(Object.keys(CLIPS));
    expect(() => getCarrier('owl')).toThrow(/unknown mail carrier/);
    expect(() => clipOf(getCarrier('carrier_pigeon'), 'moult')).toThrow(/has no clip 'moult'/);
  });

  it('the birds have the briefed wingspans, and the pigeon stands on its feet', () => {
    const span = (id: string): number => { const b = bounds(buildCarrier(id).act(0, { clip: 'glide', k: 0 }).root); return b.max.x - b.min.x; };
    expect(Math.abs(span('carrier_pigeon') - 0.9)).toBeLessThan(0.12);
    expect(Math.abs(span('spirit_mail_crane') - 1.6)).toBeLessThan(0.16);
    expect(Math.abs(bounds(buildCarrier('carrier_pigeon').act(0, { clip: 'perch', k: 0 }).root).min.y)).toBeLessThan(0.05);
    expect(Math.abs(bounds(buildCarrier('imperial_courier_barding').act(0, 'stand').root).min.y)).toBeLessThan(0.06);
  });

  it('the pigeon folds its wings to perch and opens them to fly', () => {
    const def = getCarrier('carrier_pigeon');
    expect([...hiddenBones(def, 0, 'perch')].sort()).toEqual(['armL', 'armR', 'handL', 'handR']);
    expect([...hiddenBones(def, 0, 'glide')]).toEqual(['folded']);
  });

  it('the crane lets go of its slip in the dive, and wears its ward only while it shimmers', () => {
    const rig = buildCarrier('spirit_mail_crane'), { releaseAt } = clipOf(rig.carrier, 'dive_deliver'), slip = rig.bones.get('slip')!;
    rig.act(0, { clip: 'dive_deliver', k: releaseAt! - 0.01 });
    expect(slip.visible && rig.body.some((h) => h.load)).toBe(true);
    rig.act(0, { clip: 'dive_deliver', k: releaseAt! + 0.01 });
    expect(slip.visible || rig.body.some((h) => h.load)).toBe(false);
    expect(hiddenBones(rig.carrier, 0, 'glide').has('ward')).toBe(true);
    expect(hiddenBones(rig.carrier, 0, 'ward_shimmer').has('ward')).toBe(false);
    const roll = (side: number): number => { rig.act(0, { clip: 'bank', k: 0.25, side }); return Math.sign(rig.nodes[0].rotation.z); };
    expect(roll(1)).toBe(-roll(-1));
  });

  it('the barding also fits the courier horse the game has', () => {
    const horse = buildEntity('courier_horse'), item = fitBarding(horse), frame = applyPose(horse, 1, 'walk');
    item.pose(frame);
    expect(horse.worn.has('saddle')).toBe(false);
    expect(item.nodes.every((n) => { let p: THREE.Object3D | null = n; while (p && p !== horse.root) p = p.parent; return p === horse.root; })).toBe(true);
    expect(() => fitBarding(buildCarrier('carrier_pigeon'))).toThrow(/no back/);
    expect(COURIER_BARDING).toBeDefined();
  });
});

for (const def of MAIL_CARRIERS) describe(def.id, () => {
  const clips = CLIPS[def.id];

  it('has sound bones, sockets and volumes, one of them the message', () => {
    const seen = new Set<string>();
    for (const b of def.bones) {
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      seen.add(b.id);
    }
    for (const h of def.hitboxes) expect(seen.has(h.bone), h.id).toBe(true);
    for (const s of def.sockets) expect(s.bone === undefined || seen.has(s.bone), s.id).toBe(true);
    expect(def.hitboxes.filter((h) => h.load).map((h) => h.bone)).toEqual([def.load]);
    expect(Object.keys(def.clips)).toEqual(clips);
  });

  it('stays under 5,500 triangles and its glow budget', () => {
    const n = trianglesOf(def.bones), { flux, peak } = glowFlux(def.bones);
    console.info(`${def.id}: ${n} triangles, ${def.bones.length} bones, glow ${flux.toFixed(2)}`);
    expect(n).toBeLessThan(5500);
    expect(flux).toBeLessThanOrEqual(def.glowBudget);
    expect(peak).toBeLessThanOrEqual(1.4);
  });

  it('has closed bone meshes of finite numbers', () => {
    const a = V(), b = V(), c = V();
    for (const bone of def.bones) {
      const m = cachedMesh(bone);
      if (!m) continue;
      expect([m.positions, m.colors, m.emissive].every((l) => l.every(Number.isFinite)), bone.id).toBe(true);
      let volume = 0;
      for (let i = 0; i < m.indices.length; i += 3) {
        a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
        volume += a.dot(b.cross(c)) / 6;
      }
      const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
      expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled, bone.id).toBeCloseTo(1, 3);
    }
  });

  it('moves the same way every time, differently in every clip, and never moves its root', () => {
    const poses = clips.map((clip) => [...poseCarrier(def, 2.4, { clip, k: 0.4 })]);
    expect(new Set(poses.map(String)).size).toBe(clips.length);
    for (const p of poses) expect(p.every(Number.isFinite)).toBe(true);
    const a = buildCarrier(def.id), b = buildCarrier(def.id);
    for (const t of [9, 0.2, 7 * 86400]) a.act(t, clips[1]);
    a.act(2.25, clips[2]); b.act(2.25, clips[2]);
    expect([...a.pose]).toEqual([...b.pose]);
    expect(a.root.position.toArray()).toEqual([0, 0, 0]);
    expect([...poseCarrier(def, 2.4, { clip: clips[1], from: clips[0], mix: 0 })]).toEqual([...poseCarrier(def, 2.4, clips[0])]);
  });

  it('closes every loop, without a jump', () => {
    const rig = buildCarrier(def.id);
    for (const clip of clips) {
      const { seconds } = clipOf(def, clip), from = places(rig, clip, 0), to = places(rig, clip, 1);
      expect(Math.max(...from.map((v, i) => v.distanceTo(to[i]))), clip).toBeLessThan(0.02);
      const steps = Math.max(24, Math.round(seconds * 60));
      let last = from;
      for (let i = 1; i <= steps; i++) {
        const now = places(rig, clip, i / steps);
        expect(Math.max(...now.map((v, j) => v.distanceTo(last[j]))), `${clip} ${i}`).toBeLessThan(0.2);
        last = now;
      }
    }
  });

  it('can be shot down: its volumes follow the body, and a shot at the message takes the message', () => {
    const rig = buildCarrier(def.id), mid = V(), v = V();
    for (const clip of clips) for (const k of [0.1, 0.5]) {
      rig.act(0.7, { clip, k });
      rig.root.updateWorldMatrix(true, true);
      for (const h of rig.body) {
        const bone = rig.bones.get(h.bone) as THREE.Mesh, p = bone.isMesh ? bone.geometry.getAttribute('position') : undefined;
        mid.setFromMatrixPosition(rig.anchor(h));
        expect(rig.intercept(mid, mid.clone().add(V(0, 1e-4, 0))), `${clip} ${h.id}`).not.toBeNull();
        let inside = 0;
        for (let i = 0; p && i < p.count; i++) if (rig.intercept(v.fromBufferAttribute(p, i).applyMatrix4(bone.matrixWorld), v, 0.03)) inside++;
        if (p) expect(inside / p.count, `${clip} ${h.id} covered`).toBeGreaterThan(0.8);
      }
      expect(rig.intercept(V(5, 5, 5), V(6, 5, 5))).toBeNull();
    }
    rig.act(0, { clip: clips[0], k: 0 });
    const load = def.hitboxes.find((h) => h.load)!, anchor = rig.anchor(load), low = V().setFromMatrixPosition(anchor);
    const out = [V(0, -1, 0), V(0, 1, 0), V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1)].map((d) => rig.intercept(low.clone().addScaledVector(d, 3), low)?.box.id);
    expect(out).toContain(load.id);
    rig.loaded = false;
    expect(rig.body.some((h) => h.load)).toBe(false);
    rig.act(1, clips[1]);
    expect(rig.bones.get(def.load)!.visible).toBe(false);
    rig.loaded = true;
    expect(rig.bones.get(def.load)!.visible).toBe(true);
  });
});

describe('purity', () => {
  it('imports no three.js, DOM, clock or unseeded randomness outside the rig', () => {
    const files = import.meta.glob('../src/voxel/mailPost/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(12);
    for (const [name, src] of Object.entries(files)) {
      expect(src, name).not.toMatch(/Math\.random|\bDate\b|\bdocument\b|\bwindow\.[a-z]|performance\./);
      if (!name.endsWith('/rig.ts')) expect(src, name).not.toMatch(/from 'three|from '\.\/rig'|entities\/rig'/);
    }
  });
});
