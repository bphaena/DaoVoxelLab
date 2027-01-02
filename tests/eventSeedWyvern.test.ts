/** The Wyvern Crag event seed: three stages of one plot, and the two wyverns. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { CELL, cachedMesh, sculptBone, trianglesOf } from '../src/voxel/entities';
import {
  LAND, MID, PATH, SEED_CLEAR_SPAN, SEED_GLOW_BUDGET, SEED_HEIGHT, SEED_SIZE, SEED_STAGES, WYVERNS, clipOf, evolveSeed, getSeed, getWyvern, hiddenBones,
  plantSeed, poseWyvern, seedAnchors, seedGlow, seedOriginY, wyvernGlow, type SeedBlueprint, type SeedStage, type WyvernClip, type WyvernId,
} from '../src/voxel/eventSeedWyvern';
import { buildWyvern, type WyvernRig } from '../src/voxel/eventSeedWyvern/rig';
import {
  CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, localToWorld, removeStamp, rotatedDims, socketCells, stampBlueprint, surfaceOriginY, type Rotation,
} from '../src/voxel/prefabs';

type Cell = { x: number; y: number; z: number };
const TURF = 12, EDGE = 80;
/** Level grass, top layer at y = TURF. */
function meadow(): VoxelWorld {
  const w = new VoxelWorld(EDGE, 64, EDGE);
  w.fillRaw(0, 1, 0, EDGE - 1, TURF - 1, EDGE - 1, BlockId.Dirt);
  w.fillRaw(0, TURF, 0, EDGE - 1, TURF, EDGE - 1, BlockId.Grass);
  return w;
}
const ORIGIN: Cell = { x: 18, y: seedOriginY(TURF + 1), z: 18 };
const groundSpots = (a: SeedBlueprint['anchors']): [string, Cell][] => [
  ['entrance', a.entrance], ['playerStart', a.playerStart], ['lootSpot', a.lootSpot], ['hoardSpot', a.hoardSpot], ['heart', a.heart], ...a.broodSpots.map((p, i): [string, Cell] => [`brood ${i}`, p]),
];

/** Most triangles each stage may add to the world mesh. */
const MESH_BUDGET: Record<SeedStage, number> = { 1: 9000, 2: 11000, 3: 14000 };

// ============================================================================ the plot

describe('one plot, three stages', () => {
  it('share extents, land level, way in and every ground anchor column', () => {
    expect(SEED_STAGES.map((s) => s.id)).toEqual(['wyvern_seed_clutch', 'wyvern_seed_roost', 'wyvern_seed_lair']);
    const column = (c: Cell): string => `${c.x},${c.z}`, first = getSeed(1);
    for (const s of SEED_STAGES) {
      expect(s.dims).toEqual({ x: 41, y: SEED_HEIGHT, z: 41 });
      expect(s.footprint).toBe(first.footprint);
      expect(s.groundY).toBe(LAND);
      expect(s.sockets).toEqual(first.sockets);
      expect(Object.keys(s.anchors).sort()).toEqual(Object.keys(first.anchors).sort());
      expect(groundSpots(s.anchors).map(([n, c]) => [n, column(c)])).toEqual(groundSpots(first.anchors).map(([n, c]) => [n, column(c)]));
      expect([s.anchors.skySpot, s.anchors.hoverSpots]).toEqual([first.anchors.skySpot, first.anchors.hoverSpots]);
      expect(s.anchors.entrance.y).toBe(LAND + 1);
      expect(s.anchors.perchSpots.map(column)).toEqual(first.anchors.perchSpots.map(column));
      expect(s.anchors.perchSpots).toHaveLength(4);
      expect(s.swappableWith).toHaveLength(2);
    }
    expect(() => getSeed(4 as SeedStage)).toThrow(/no stage 4/);
  });

  it('grows: every crag taller and the whole plot brighter at each step, its floor rising and then falling in', () => {
    const [a, b, c] = SEED_STAGES;
    a.anchors.perchSpots.forEach((p, i) => expect(p.y < b.anchors.perchSpots[i].y && b.anchors.perchSpots[i].y < c.anchors.perchSpots[i].y, `crag ${i}`).toBe(true));
    expect(seedGlow(a) < seedGlow(b) && seedGlow(b) < seedGlow(c)).toBe(true);
    expect([b.anchors.heart.y, c.anchors.heart.y]).toEqual([LAND + 2, 2]);
  });

  it.each(ROTATIONS.map((r) => [r]))('rotation %i: evolves in place through the registry, damaged or whole, and leaves no trace', (r: Rotation) => {
    const w = meadow(), before = w.snapshot(), registry = new PrefabRegistry(w);
    let seed = plantSeed(w, registry, ORIGIN, r, 'frost_stone');
    for (const stage of [2, 3] as const) {
      const old = seed;
      w.carveSphere(ORIGIN.x + 14, TURF + 4, ORIGIN.z + 22, 6);
      expect(registry.integrity(old.info.id)).toBeLessThan(1);
      seed = evolveSeed(w, registry, old);
      expect(seed.stage).toBe(stage);
      expect(seed.stamp.origin).toEqual(ORIGIN);
      expect([old.info.totalVoxels, old.info.missingVoxels]).toEqual([0, 0]);
      expect(seed.info.totalVoxels).toBe(seed.stamp.voxels.size);
      expect(registry.totalMissing()).toBe(0);
      // Exactly what the stage looks like when it is stamped on fresh ground.
      const fresh = meadow();
      stampBlueprint(fresh, getSeed(stage), ORIGIN, r, { remap: 'frost_stone' });
      expect(w.snapshot()).toEqual(fresh.snapshot());
    }
    expect(() => evolveSeed(w, registry, seed)).toThrow(/no stage 4/);
    removeStamp(w, seed.stamp, registry);
    expect(w.snapshot()).toEqual(before);
    registry.dispose();
  });
});

for (const s of SEED_STAGES) describe(s.id, () => {
  const g = s.grid;

  it('is open to the sky over a dead-flat fighting floor', () => {
    const span = SEED_CLEAR_SPAN[s.stage];
    if (span === 0) return expect(s.clear).toBeNull();
    const { min, max } = s.clear!;
    expect([max.x - min.x + 1, max.z - min.z + 1]).toEqual([span, span]);
    expect(max.y).toBe(SEED_HEIGHT - 1);
    for (let z = min.z; z <= max.z; z++) for (let x = min.x; x <= max.x; x++) {
      expect(g.isBlock(x, min.y - 1, z) && SOLID[g.get(x, min.y - 1, z)] === 1, `floor ${x},${z}`).toBe(true);
      // Carved, not merely left alone: it stays open when the plot is cut into a hillside.
      for (let y = min.y; y <= max.y; y++) if (g.get(x, y, z) !== CarveAir) throw new Error(`${x},${y},${z} is not clear`);
    }
  });

  it('uses only destructible blocks, all joined face to face to the ground', () => {
    const seen = new Set<number>(), stack: number[][] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      visit(x + 1, y, z); visit(x - 1, y, z); visit(x, y + 1, z); visit(x, y - 1, z); visit(x, y, z + 1); visit(x, y, z - 1);
    }
    const loose: string[] = [], bad: string[] = [];
    g.forEach((x, y, z, c) => {
      if (c === CarveAir || c === Unchanged) return;
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c]) bad.push(`${c}@${x},${y},${z}`);
      if (!seen.has(g.index(x, y, z))) loose.push(`${BLOCKS[c].name}@${x},${y},${z}`);
    });
    expect(loose.slice(0, 20)).toEqual([]);
    expect(bad).toEqual([]);
  });

  it('stays inside its halo budget in every palette', () => {
    const n = seedGlow(s);
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(SEED_GLOW_BUDGET[s.stage]);
    for (const theme of PALETTE_THEME_IDS) {
      const stamp = stampBlueprint(meadow(), s, ORIGIN, 0, { remap: theme });
      expect([...stamp.voxels.values()].filter((id) => EMISSIVE[id] >= 1).length, theme).toBe(n);
    }
  });

  it('stays inside its triangle budget', () => {
    const count = (w: VoxelWorld): number => {
      let quads = 0;
      for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < EDGE / 16; cz++) for (let cx = 0; cx < EDGE / 16; cx++) quads += meshChunk(w, cx, cy, cz).opaque.quadCount;
      return quads * 2;
    };
    const w = meadow(), bare = count(w);
    stampBlueprint(w, s, ORIGIN);
    const added = count(w) - bare;
    console.info(`${s.id}: ${added} triangles, ${seedGlow(s)} halo blocks`);
    expect(added).toBeLessThanOrEqual(MESH_BUDGET[s.stage]);
  });

  it.each(ROTATIONS.map((r) => [r]))('rotation %i: a wide way in leads to every anchor on foot', (r: Rotation) => {
    const w = meadow(), registry = new PrefabRegistry(w), seed = plantSeed(w, registry, ORIGIN, r, undefined, s.stage), { stamp } = seed;
    const dims = rotatedDims(s.dims, r);
    expect(stamp.min.x >= ORIGIN.x && stamp.max.x < ORIGIN.x + dims.x && stamp.min.z >= ORIGIN.z && stamp.max.z < ORIGIN.z + dims.z).toBe(true);
    for (const c of socketCells(stamp, s.sockets[0])) expect(w.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    const a = seedAnchors(seed);
    expect(a.entrance).toEqual(localToWorld(stamp, MID, LAND + 1, SEED_SIZE - 1));
    for (const [name, c] of groundSpots(a)) {
      expect(isStandable(w, c.x, c.y, c.z), name).toBe(true);
      for (const [from, to] of [[a.entrance, c], [c, a.entrance]]) expect(findPath(w, from, to, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable, name).toBe(true);
    }
    for (const h of [a.skySpot, ...(s.clear ? a.hoverSpots : [])]) for (let d = -2; d <= 2; d++) expect(w.isSolid(h.x + d, h.y, h.z) || w.isSolid(h.x, h.y + d, h.z) || w.isSolid(h.x, h.y, h.z + d)).toBe(false);
    registry.dispose();
  });

  it('offers four crags with a flat top and room to open a pair of wings', () => {
    for (const p of s.anchors.perchSpots) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        expect(g.isBlock(p.x + dx, p.y - 1, p.z + dz), `${p.x + dx},${p.z + dz}`).toBe(true);
        for (let y = p.y; y < Math.min(SEED_HEIGHT, p.y + 6); y++) expect(g.isBlock(p.x + dx, y, p.z + dz), `${p.x + dx},${y},${p.z + dz}`).toBe(false);
      }
      // Nothing beside it stands as high as a wyvern's shoulder.
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) expect(g.isBlock(p.x + dx, p.y + 2, p.z + dz), `beside ${p.x + dx},${p.z + dz}`).toBe(false);
    }
  });

  it('has a way in five wide and six high, in single steps', () => {
    let last = -1;
    for (let z = SEED_SIZE - 1; z >= s.anchors.playerStart.z; z--) for (let x = MID - PATH; x <= MID + PATH; x++) {
      let floor = s.clear || s.stage === 1 ? 12 : 0;
      while (!g.isBlock(x, floor, z)) floor--;
      for (let y = floor + 1; y <= floor + 6; y++) expect(g.isBlock(x, y, z), `${x},${y},${z}`).toBe(false);
      if (x !== MID) continue;
      if (last >= 0) expect(Math.abs(floor - last)).toBeLessThanOrEqual(1);
      last = floor;
    }
  });

  it('comes down under a blast and the hammer puts every block back', () => {
    const w = meadow(), registry = new PrefabRegistry(w), { stamp, info } = plantSeed(w, registry, ORIGIN, 1, undefined, s.stage);
    for (const [x, y, z] of [[20, 4, 20], [36, 8, 36], [38, 14, 20], [20, 20, 2]]) w.carveSphere(ORIGIN.x + x, ORIGIN.y + y, ORIGIN.z + z, 6);
    expect(registry.integrity(info.id)).toBeLessThan(0.97);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (w.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (w.getBlockByIndex(i) !== BlockId.Air) throw new Error('open space was filled in');
    registry.dispose();
  });

  it('sets itself into the turf of a real plot', () => {
    const w = meadow();
    expect(seedOriginY(surfaceOriginY(w, s, 18, 18)) + LAND).toBe(TURF);
  });
});

describe('the Hoard Alcove', () => {
  const s = getSeed(3), { hoardSpot: h, lootSpot: l } = s.anchors;

  it('is a roofed vault, at least six clear over the lane to the hoard and seven wide at the mouth', () => {
    for (let z = h.z; z <= 8; z++) for (let dx = -1; dx <= 1; dx++) for (let y = h.y; y < h.y + 6; y++) expect(s.grid.isBlock(MID + dx, y, z), `${dx},${y},${z}`).toBe(false);
    for (let dx = -3; dx <= 3; dx++) for (let y = l.y; y < l.y + 5; y++) expect(s.grid.isBlock(MID + dx, y, 8), `mouth ${dx},${y}`).toBe(false);
    let roof = h.y;
    while (roof < SEED_HEIGHT && !s.grid.isBlock(h.x, roof, h.z)) roof++;
    expect(roof).toBeLessThan(14);
  });

  it('is heaped with gold', () => {
    let gold = 0;
    for (let y = 2; y <= 6; y++) for (let z = 1; z <= 7; z++) for (let x = MID - 7; x <= MID + 7; x++) if (s.grid.get(x, y, z) === BlockId.GoldTrim) gold++;
    expect(gold).toBeGreaterThan(60);
  });
});

// ============================================================================ creatures

const IDS = WYVERNS.map((d) => d.id as WyvernId);
/** Triangle limit, wingspan, clips, as briefed. */
const SPEC: Record<WyvernId, { tris: number; span: number; clips: WyvernClip[] }> = {
  cliff_wyvern: { tris: 6000, span: 3.6, clips: ['perch', 'hover', 'dive_swoop', 'tail_whip', 'stagger'] },
  brood_wyvern: { tris: 11000, span: 6.4, clips: ['perch', 'hover', 'wing_gust', 'fire_breath', 'claw_rake', 'stagger'] },
};
/** Box round everything that shows. */
function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return box;
}
const rest = (rig: WyvernRig): void => rig.nodes.forEach((n, i) => { n.rotation.set(...(rig.wyvern.bones[i].rest ?? [0, 0, 0])); n.position.set(...rig.wyvern.bones[i].at); });
const centre = (rig: WyvernRig, part: Parameters<WyvernRig['anchor']>[0]): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(rig.anchor(part));

describe('wyverns', () => {
  it('are the two that were asked for', () => {
    expect(IDS).toEqual(['cliff_wyvern', 'brood_wyvern']);
    expect(() => getWyvern('rain_goblin' as never)).toThrow(/unknown wyvern/);
    expect(() => clipOf(getWyvern('cliff_wyvern'), 'fire_breath')).toThrow(/has no clip 'fire_breath'/);
  });

  for (const id of IDS) describe(id, () => {
    const def = getWyvern(id), spec = SPEC[id];

    it('has sound bones, sockets, lights, hit volumes and weak points', () => {
      const seen = new Set<string>();
      for (const b of def.bones) {
        if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
        expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
        seen.add(b.id);
      }
      for (const p of [...def.sockets, ...def.hitboxes, ...def.weakPoints]) expect(seen.has(p.bone!), p.id).toBe(true);
      const sockets = new Set(def.sockets.map((s) => s.id));
      for (const l of def.lights ?? []) expect(sockets.has(l.socket)).toBe(true);
      expect(Object.keys(def.clips).sort()).toEqual([...spec.clips].sort());
      expect(def.weakPoints.length).toBeGreaterThan(0);
      for (const w of def.weakPoints) expect(w.openIn.every((c) => c in def.clips) && w.openIn.includes('stagger')).toBe(true);
      for (const list of [def.hitboxes, def.weakPoints]) expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    });

    it('stays under its triangle limit and its glow budget', () => {
      // Every bone counts, the fire of the breath too.
      const n = trianglesOf(def.bones), { body, effects, peak } = wyvernGlow(def);
      console.info(`${id}: ${n} triangles, glow ${body.toFixed(2)} of ${def.glowBudget.body}, with effects ${effects.toFixed(2)} of ${def.glowBudget.effects}`);
      expect(def.budget).toBe(spec.tris);
      expect(n).toBeLessThan(spec.tris);
      expect(body).toBeGreaterThan(0.05);
      expect(body).toBeLessThanOrEqual(def.glowBudget.body);
      expect(effects).toBeLessThanOrEqual(def.glowBudget.effects);
      expect(peak).toBeLessThanOrEqual(1.4); // a paper lantern
    });

    it('has closed bone meshes of finite numbers', () => {
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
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

    it('has the briefed wingspan, standing on the floor', () => {
      const rig = buildWyvern(id);
      rest(rig);
      const box = bounds(rig.root);
      expect(def.wingspan).toBe(spec.span);
      expect(box.max.x - box.min.x).toBeCloseTo(spec.span, 1);
      expect(Math.abs(bounds(rig.bones.get('footL')!).min.y)).toBeLessThan(0.05);
    });

    it('never sinks into the floor, in any clip', () => {
      const rig = buildWyvern(id);
      for (const clip of spec.clips) for (let i = 0; i <= 20; i++) {
        rig.act(3.1 + i * 0.37, { clip, k: i / 20 });
        expect(bounds(rig.root).min.y, `${clip} ${i / 20}`).toBeGreaterThan(-0.13);
      }
    });

    it('perches with its wings folded narrow and its feet planted', () => {
      const rig = buildWyvern(id);
      rig.act(1, { clip: 'perch', k: 0 });
      const box = bounds(rig.root);
      expect(box.max.x - box.min.x).toBeLessThan(spec.span * 0.55);
      for (const f of ['footL', 'footR']) expect(Math.abs(bounds(rig.bones.get(f)!).min.y)).toBeLessThan(0.06);
    });

    it('moves the same way every time, and differently in every clip', () => {
      const poses = spec.clips.map((clip) => [...poseWyvern(def, 2.4, { clip, k: 0.4 })]);
      expect(new Set(poses.map(String)).size).toBe(spec.clips.length);
      for (const p of poses) expect(p.every(Number.isFinite)).toBe(true);
      const a = buildWyvern(id), b = buildWyvern(id);
      for (const t of [9, 0.2, 7 * 86400]) a.act(t, spec.clips[1]);
      a.act(2.25, { clip: spec.clips[2], k: 0.3 }); b.act(2.25, { clip: spec.clips[2], k: 0.3 });
      expect([...a.pose]).toEqual([...b.pose]);
      expect(a.root.position.toArray()).toEqual([0, 0, 0]);
    });

    it('actions begin and end in the loop they belong to, and clips blend without a jump', () => {
      for (const clip of spec.clips) {
        const info = clipOf(def, clip), base = poseWyvern(def, 5, { clip: info.base, k: 0 });
        const gap = (p: Float32Array): number => Math.max(...p.map((v, i) => Math.abs(v - base[i])));
        if (!info.loop) for (const k of [0, 1]) expect(gap(poseWyvern(def, 5, { clip, k })), `${clip} ${k}`).toBeLessThan(1e-5);
        expect([...poseWyvern(def, 5, { clip, k: 0.5, from: info.base, mix: 0 })]).toEqual([...base]);
        expect([...poseWyvern(def, 5, { clip, k: 0.5, from: info.base, mix: 1 })]).toEqual([...poseWyvern(def, 5, { clip, k: 0.5 })]);
        if (!info.loop && clip !== 'stagger') expect(info.hitAt).toBeGreaterThan(0.3);
      }
    });

    it('never jumps from one frame to the next', () => {
      for (const clip of spec.clips) {
        const { seconds } = clipOf(def, clip);
        let last = poseWyvern(def, 5, { clip, k: 0 });
        for (let i = 1; i <= 120; i++) {
          const next = poseWyvern(def, 5 + (i / 120) * seconds, { clip, k: i / 120 });
          next.forEach((v, j) => { if (Math.abs(v - last[j]) > 0.35) throw new Error(`${clip} jumps at ${i / 120}: ${def.bones[Math.floor(j / 6)].id}`); });
          last = next;
        }
      }
    });

    it('its hit volumes cover the body, and follow it', () => {
      const rig = buildWyvern(id), v = new THREE.Vector3();
      for (const clip of spec.clips) {
        rig.act(1.3, { clip, k: 0.5 });
        rig.root.updateWorldMatrix(true, true);
        // Every solid trunk, head and limb: most of its surface lies inside some volume.
        let inside = 0, all = 0;
        for (const h of def.hitboxes.filter((q) => !q.id.startsWith('wing'))) {
          const mesh = rig.bones.get(h.bone) as THREE.Mesh, p = mesh.geometry.getAttribute('position');
          for (let i = 0; i < p.count; i += 9) { all++; if (rig.hitAt(v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld))) inside++; }
        }
        expect(inside / all, clip).toBeGreaterThan(0.85);
      }
      expect(rig.hitAt(new THREE.Vector3(9, 9, 9))).toBeNull();
    });
  });

  const at = (r: WyvernRig, socket: string): THREE.Vector3 => { r.root.updateWorldMatrix(true, true); return r.sockets.get(socket)!.getWorldPosition(new THREE.Vector3()); };

  it('the dive folds the wings, then strikes talons first near the ground', () => {
    const r = buildWyvern('cliff_wyvern'), { hitAt } = clipOf(r.wyvern, 'dive_swoop');
    r.act(1, { clip: 'dive_swoop', k: 0.5 });
    const stoop = { head: at(r, 'muzzle').y, tail: at(r, 'tailTip').y, span: at(r, 'wingTipR').x - at(r, 'wingTipL').x };
    r.act(1, { clip: 'dive_swoop', k: hitAt! });
    expect(stoop.head).toBeLessThan(stoop.tail - 1);
    expect(stoop.span).toBeLessThan((at(r, 'wingTipR').x - at(r, 'wingTipL').x) * 0.75);
    expect(at(r, 'talonR').y).toBeLessThan(1.1);
    expect(at(r, 'talonR').z).toBeLessThan(-0.6);
  });

  it('the tail whip carries the barb from one side of the body right round to the other', () => {
    const r = buildWyvern('cliff_wyvern');
    r.act(1, { clip: 'tail_whip', k: 0.38 });
    const before = at(r, 'tailTip').x;
    r.act(1, { clip: 'tail_whip', k: 0.66 });
    expect(before).toBeLessThan(-1);
    expect(at(r, 'tailTip').x).toBeGreaterThan(1);
  });

  it('the gust throws both wings from high behind to low in front', () => {
    const r = buildWyvern('brood_wyvern');
    r.act(1, { clip: 'wing_gust', k: 0.37 });
    const up = at(r, 'wingTipR');
    r.act(1, { clip: 'wing_gust', k: 0.55 });
    const down = at(r, 'wingTipR');
    expect(up.y - down.y).toBeGreaterThan(2);
    expect(up.z - down.z).toBeGreaterThan(1);
  });

  it('breathes fire only while the breath lasts, out of an open mouth', () => {
    const d = getWyvern('brood_wyvern'), r = buildWyvern('brood_wyvern'), [fx] = d.effects;
    const shown = (): boolean => fx.bones.every((b) => r.bones.get(b)!.visible);
    expect(fx.from).toBe(clipOf(d, 'fire_breath').hitAt);
    expect(shown()).toBe(false);
    for (const clip of SPEC.brood_wyvern.clips) for (let i = 0; i < 20; i++) {
      const k = i / 20, on = clip === 'fire_breath' && k >= fx.from && k < fx.to;
      r.act(1, { clip, k });
      expect(shown(), `${clip} ${k}`).toBe(on);
      expect(hiddenBones(d, 1, { clip, k }).size).toBe(on ? 0 : fx.bones.length);
    }
  });

  it('the rake strikes with the right foot, then with the left', () => {
    const r = buildWyvern('brood_wyvern');
    r.act(1, { clip: 'claw_rake', k: 0.24 });
    expect(at(r, 'talonR').y).toBeGreaterThan(at(r, 'talonL').y + 0.3);
    r.act(1, { clip: 'claw_rake', k: 0.5 });
    expect(at(r, 'talonL').y).toBeGreaterThan(at(r, 'talonR').y + 0.3);
  });

  it('a stagger brings the breast within reach of a standing cultivator', () => {
    for (const [id, part] of [['cliff_wyvern', 'crop'], ['brood_wyvern', 'furnace']] as const) {
      const r = buildWyvern(id);
      r.act(1, { clip: 'stagger', k: 0.4 });
      expect(centre(r, r.wyvern.weakPoints.find((w) => w.id === part)!).y, id).toBeLessThan(1.9);
    }
  });
});

// ============================================================================ flicker

describe('overlapping bones', () => {
  /** Differently coloured faces of two bones in one plane flicker as the camera moves. Shared area in cells per pair, in the rest pose. */
  it.each(IDS)('%s does not flicker', (id) => {
    const rig = buildWyvern(id);
    rest(rig);
    rig.root.updateWorldMatrix(true, true);
    interface Quad { bone: string; axis: number; min: number[]; max: number[]; rgb: number[] }
    const planes = new Map<string, Quad[]>(), v = new THREE.Vector3(), n = new THREE.Vector3();
    rig.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const { position, normal, color } = (o as THREE.Mesh).geometry.attributes;
      for (let q = 0; q < position.count; q += 4) {
        n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
        const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
        if (axis < 0 || n.y < -0.5) continue;
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < 4; i++) v.fromBufferAttribute(position, q + i).applyMatrix4(o.matrixWorld).toArray().forEach((c, k) => { min[k] = Math.min(min[k], c); max[k] = Math.max(max[k], c); });
        const key = `${axis}${Math.sign(n.getComponent(axis))}:${Math.round(min[axis] * 2000)}`;
        planes.set(key, [...(planes.get(key) ?? []), { bone: o.name, axis, min, max, rgb: [color.getX(q), color.getY(q), color.getZ(q)] }]);
      }
    });
    const shared = new Map<string, number>();
    for (const list of planes.values()) list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (a.bone === b.bone || a.rgb.every((c, k) => Math.abs(c - b.rgb[k]) < 0.02)) return;
      let cells = 1;
      for (let k = 0; k < 3; k++) if (k !== a.axis) cells *= Math.max(0, Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])) / CELL;
      const pair = [a.bone, b.bone].sort().join(' x ');
      shared.set(pair, (shared.get(pair) ?? 0) + cells);
    }));
    expect([...shared].filter(([, cells]) => cells > 4).map(([pair, cells]) => `${pair}: ${cells.toFixed(1)}`)).toEqual([]);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob(['../src/voxel/eventSeedWyvern/*.ts', '!**/rig.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
    // The packs' index files pull their renderers in: this pack goes to the headless modules directly.
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(|from\s+['"][^'"]*(\/rig|\/material|\/renderer|entities|entities\/index|prefabs)['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
