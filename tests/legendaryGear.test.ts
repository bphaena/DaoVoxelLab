/**
 * The six legendary boss weapons: contract with GearRig, geometry, no loose voxels, fit in the hand,
 * secondary motion, triangle and glow budgets. Headless: three.js is only used for its matrices.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, applyPose, buildEntity, cachedMesh, meshBone, sculptBone, trianglesOf, type BoneDef, type Sculpt } from '../src/voxel/entities';
import { GEAR, GearRig, WEAPON_CLASSES, buildGear, gearWearable, heldGroup, wieldGear } from '../src/voxel/gear';
import { LEGENDARY_WEAPONS, LEGENDARY_WEAPON_IDS, buildLegendaryWeapon, getLegendaryWeapon, legendaryOfClass, type LegendaryWeaponDef } from '../src/voxel/legendaryGear';

const bonesOf = (d: LegendaryWeaponDef): BoneDef[] => d.parts.flatMap((p) => [...p.bones]);
const MESHED = LEGENDARY_WEAPONS.flatMap((d) => d.parts.flatMap((p) => p.bones.filter((b) => b.sculpt).map((b): [string, BoneDef] => [`${d.id}/${p.hand}/${b.id}`, b])));

function vertices(root: THREE.Object3D): THREE.Vector3[] {
  root.updateWorldMatrix(true, true);
  const out: THREE.Vector3[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  });
  return out;
}
const bounds = (root: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromPoints(vertices(root));
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const glows = (d: LegendaryWeaponDef): number[] => bonesOf(d).flatMap((b) => { const out: number[] = []; sculptBone(b)?.forEach((_x, _y, _z, c) => { if (c.glow > 0) out.push(c.glow); }); return out; });

describe('catalog', () => {
  it('has exactly one weapon for every melee class, new to the gear pack', () => {
    expect(LEGENDARY_WEAPONS.map((d) => d.id)).toEqual([...LEGENDARY_WEAPON_IDS]);
    expect(LEGENDARY_WEAPONS.map((d) => d.weaponClass).sort()).toEqual([...WEAPON_CLASSES].sort());
    for (const c of WEAPON_CLASSES) expect(legendaryOfClass(c).weaponClass).toBe(c);
    const taken = new Set(GEAR.flatMap((g) => [g.id, g.name]));
    for (const d of LEGENDARY_WEAPONS) expect(taken.has(d.id) || taken.has(d.name), d.id).toBe(false);
    expect(() => getLegendaryWeapon('banana')).toThrow(/banana/);
  });

  it.each(LEGENDARY_WEAPONS)('$id keeps the GearRig contract', (def) => {
    expect(def.parts.map((p) => p.hand)).toEqual(def.weaponClass === 'twin_daggers' ? ['R', 'L'] : ['R']);
    for (const p of def.parts) {
      const seen = new Set<string>();
      p.bones.forEach((b, i) => {
        expect(b.parent === undefined, b.id).toBe(i === 0);
        if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
        expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
        seen.add(b.id);
      });
    }
    const rig = new GearRig(def, { lights: true }), want = ['tip', 'base', 'core'];
    if (['staff', 'spear', 'greatsword'].includes(def.weaponClass)) want.push('offhand');
    if (def.parts.length > 1) want.push('L:tip', 'L:base', 'L:core');
    expect([...rig.sockets.keys()].sort()).toEqual(want.sort());
    for (const d of def.dangles) expect(rig.nodes.some((n) => n.name === d), d).toBe(true);
    let lights = 0;
    for (const item of [rig.right, rig.left]) item?.traverse((o) => { if ((o as THREE.PointLight).isPointLight) lights++; });
    expect(lights).toBe(def.parts.length);
  });

  it('keeps every file but the rig free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/legendaryGear/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBe(9);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material|renderer|index)['"]|from\s+['"]\.\.\/(entities|gear)['"]|\bdocument\b|\bwindow\s*\.|Math\.random|\bDate\b|performance\./);
    }
  });
});

// ============================================================================ geometry

describe('geometry', () => {
  it.each(MESHED)('%s is finite, closed, faces outwards and is the same every time', (_name, bone) => {
    const m = cachedMesh(bone)!;
    for (const key of ['positions', 'normals', 'colors', 'emissive', 'cell'] as const) expect(m[key].every(Number.isFinite), key).toBe(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let volume = 0;
    for (let i = 0; i < m.indices.length; i += 3) {
      a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
      volume += a.dot(b.cross(c)) / 6;
    }
    const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
    expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled).toBeCloseTo(1, 3);
    expect(meshBone(bone)).toEqual(m);
  });

  it.each(LEGENDARY_WEAPONS)('$id has no floating voxels, at rest or in motion', (def) => {
    const rig = new GearRig(def);
    for (const t of [0, 0.7, 2.3, 9.1]) {
      rig.update(t);
      let first = 0;
      for (const [n, p] of def.parts.entries()) {
        (n === 0 ? rig.right : rig.left!).updateWorldMatrix(true, true);
        expect(looseClumps(p.bones, rig.nodes.slice(first, first + p.bones.length)), `${p.hand} at ${t}s`).toEqual([]);
        first += p.bones.length;
      }
    }
  });

  it.each(LEGENDARY_WEAPONS)('$id stays within $budget triangles and a glow of $glowBudget', (def) => {
    const n = trianglesOf(bonesOf(def)), g = glows(def), total = g.reduce((a, b) => a + b, 0);
    expect(n).toBeGreaterThan(600);
    expect(n).toBeLessThanOrEqual(def.budget);
    expect(def.budget).toBeLessThanOrEqual(3000);
    expect(new GearRig(def).triangles).toBe(n);
    expect(total).toBeGreaterThan(3);
    expect(total).toBeLessThanOrEqual(def.glowBudget);
    // No cell outshines a paper lantern (1.4), and most of the weapon is not lit at all.
    expect(Math.max(...g)).toBeLessThanOrEqual(1.1);
    expect(g.length / bonesOf(def).reduce((s, b) => s + (sculptBone(b)?.filled ?? 0), 0)).toBeLessThan(0.2);
  });
});

/** Face-connected clumps of each bone that touch nothing connected to the grip. */
function looseClumps(bones: readonly BoneDef[], nodes: readonly THREE.Object3D[]): string[] {
  type Clump = { bone: number; cells: [number, number, number][] };
  const sculpts = bones.map(sculptBone), clumps: Clump[] = [], owner: Map<string, number>[] = bones.map(() => new Map());
  sculpts.forEach((s, bone) => s?.forEach((x, y, z) => {
    if (owner[bone].has(`${x},${y},${z}`)) return;
    const cells: [number, number, number][] = [[x, y, z]], id = clumps.length;
    owner[bone].set(`${x},${y},${z}`, id);
    for (let i = 0; i < cells.length; i++) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const c: [number, number, number] = [cells[i][0] + dx, cells[i][1] + dy, cells[i][2] + dz];
      if (s.has(...c) && !owner[bone].has(c.join())) { owner[bone].set(c.join(), id); cells.push(c); }
    }
    clumps.push({ bone, cells });
  }));
  const lattice = bones.map((b, i) => {
    const s = sculpts[i], [sx, sy, sz] = b.scale ?? [1, 1, 1], odd = (o?: boolean): number => (o ? 0.5 : 0);
    return nodes[i].matrixWorld.clone().scale(new THREE.Vector3(sx, sy, sz).multiplyScalar(CELL)).multiply(new THREE.Matrix4().makeTranslation(-odd(s?.oddX), -odd(s?.oddY), -odd(s?.oddZ)));
  });
  const inverse = lattice.map((m) => m.clone().invert());
  const links = clumps.map(() => new Set<number>()), v = new THREE.Vector3(), w = new THREE.Vector3();
  clumps.forEach((c, id) => {
    for (const [x, y, z] of c.cells) for (const fx of [0.05, 0.5, 0.95]) for (const fy of [0.05, 0.5, 0.95]) for (const fz of [0.05, 0.5, 0.95]) {
      v.set(x + fx, y + fy, z + fz).applyMatrix4(lattice[c.bone]);
      for (let b = 0; b < bones.length; b++) {
        if (b === c.bone || !sculpts[b]) continue;
        w.copy(v).applyMatrix4(inverse[b]).floor();
        const other = owner[b].get(`${w.x + 0},${w.y + 0},${w.z + 0}`);
        if (other !== undefined) { links[id].add(other); links[other].add(id); }
      }
    }
  });
  const held = new Set([0]);
  for (const id of held) for (const other of links[id]) held.add(other);
  return clumps.flatMap((c, id) => (held.has(id) ? [] : [`${bones[c.bone].id}@${c.cells[0].join()}`]));
}

// ============================================================================ in the hand

describe('grip and reach', () => {
  it.each(LEGENDARY_WEAPONS)('$id is gripped at the origin, points along +Y and has its tip socket at the tip', (def) => {
    const rig = new GearRig(def);
    for (const [hand, prefix, part] of [[rig.right, '', def.parts[0]], [rig.left, 'L:', def.parts[1]]] as const) {
      if (!hand) continue;
      const box = bounds(hand), root: Sculpt = sculptBone(part.bones[0])!;
      expect(root.has(0, 0, 0)).toBe(true);
      // The fist closes on nothing thicker than itself, and the knuckles have room around it.
      for (const p of vertices(hand)) if (Math.abs(p.y) < 0.11) {
        const r = Math.max(Math.abs(p.x), Math.abs(p.z));
        expect(r < 0.11 || r > 0.2, `${r} from the grip`).toBe(true);
      }
      expect(box.max.y).toBeGreaterThan(-box.min.y);
      const tip = worldPos(rig.sockets.get(`${prefix}tip`)!), base = worldPos(rig.sockets.get(`${prefix}base`)!);
      expect(tip.y).toBeGreaterThan(base.y);
      expect(Math.abs(tip.y - box.max.y)).toBeLessThan(0.06);
      expect(Math.min(...vertices(hand).map((p) => p.distanceTo(tip)))).toBeLessThan(0.08);
      expect(box.min.x).toBeCloseTo(-box.max.x, 5);
    }
  });

  it.each(LEGENDARY_WEAPONS)('$id outreaches the forged weapon of its class without leaving the class', (def) => {
    const own = bounds(new GearRig(def).right).max.y, forged = bounds(buildGear(def.weaponClass, 'iron').right).max.y;
    expect(own).toBeGreaterThan(forged);
    expect(own).toBeLessThan(forged + 0.52);
  });

  it('two-handers put the second hand on the pole or the grip', () => {
    for (const c of ['staff', 'spear', 'greatsword'] as const) {
      const def = legendaryOfClass(c), at = def.parts[0].sockets.find((s) => s.id === 'offhand')!.at;
      expect(sculptBone(def.parts[0].bones[0])!.has(0, Math.floor(at[1] / CELL), 0), c).toBe(true);
      expect(Math.abs(at[1])).toBeGreaterThan(0.35);
      expect(Math.abs(at[1])).toBeLessThan(0.75);
    }
  });

  it.each(LEGENDARY_WEAPONS)('$id sits in the 1.8 cultivator\'s hands, points ahead and clears the ground', (def) => {
    const body = buildEntity('cultivator', { gear: [] });
    wieldGear(body, def);
    for (const [clip, t] of [['idle', 0.4], ['walk', 0.35], ['walk', 0.8]] as const) {
      applyPose(body, t, clip);
      const item = body.worn.get('hand')!;
      def.parts.forEach((p, n) => {
        const grip = item.nodes[n === 0 ? 0 : def.parts[0].bones.length];
        expect(worldPos(grip).distanceTo(worldPos(body.sockets.get(`hand${p.hand}`)!))).toBeLessThan(1e-6);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(grip.getWorldQuaternion(new THREE.Quaternion()));
        expect(up.z, 'forward is -Z').toBeLessThan(-0.25);
        expect(bounds(grip).min.y, clip).toBeGreaterThan(0);
      });
    }
    expect(gearWearable(def).pieces.map((p) => p.socket)).toEqual(def.parts.map((p) => `hand${p.hand}`));
    expect(heldGroup(new GearRig(def)).rotation.x).toBe(def.aim);
  });
});

// ============================================================================ motion and character

describe('secondary motion', () => {
  it.each(LEGENDARY_WEAPONS)('$id moves a little with time, never the blade, and replays exactly', (def) => {
    const rig = buildLegendaryWeapon(def.id), pose = (t: number): number[][] => { rig.update(t); return rig.nodes.map((n) => [...n.quaternion.toArray(), ...n.position.toArray()]); };
    const a = pose(0.2), b = pose(0.9);
    const moved = rig.nodes.filter((_n, i) => a[i].some((v, k) => Math.abs(v - b[i][k]) > 1e-3)).map((n) => n.name);
    expect(moved.length).toBeGreaterThanOrEqual(2);
    for (const rigid of ['grip', 'blade', 'belly', 'point', 'head', 'guard', 'fox', 'ape', 'phoenix', 'moon']) expect(moved).not.toContain(rigid);
    expect(pose(0.2)).toEqual(a);
  });

  it('hanging parts hang straight down however the weapon is held', () => {
    for (const def of LEGENDARY_WEAPONS) {
      const rig = new GearRig(def);
      for (const [x, z] of [[0, 0], [-1.2, 0], [2.2, 0.7]]) {
        rig.right.rotation.set(x, 0.4, z);
        rig.update(0.37);
        for (const n of rig.nodes.filter((o) => def.dangles.includes(o.name))) expect(new THREE.Vector3(0, -1, 0).applyQuaternion(n.getWorldQuaternion(new THREE.Quaternion())).y, def.id).toBeLessThan(-0.95);
      }
    }
  });
});

describe('what makes each one itself', () => {
  const ids = (id: string): string[] => bonesOf(getLegendaryWeapon(id)).map((b) => b.id);
  it('nine tails in all, five and four', () => {
    expect(getLegendaryWeapon('nine_tails_daggers').parts.map((p) => p.bones.filter((b) => /^tail\d$/.test(b.id)).length)).toEqual([5, 4]);
  });
  it('five rings along the back of the dao, each higher than the last', () => {
    const rig = buildLegendaryWeapon('phoenix_ring_dao'), rings = rig.nodes.filter((n) => /^ring\d$/.test(n.name)).map(worldPos);
    expect(rings).toHaveLength(5);
    for (let i = 1; i < 5; i++) expect(rings[i].y - rings[i - 1].y).toBeGreaterThan(0.2);
    for (const r of rings) expect(r.z).toBeGreaterThan(0);
  });
  it('the eclipse turns inside its crescent', () => {
    expect(ids('blood_moon_jian')).toEqual(expect.arrayContaining(['moon', 'sun', 'corona']));
  });
  it('the halberd\'s front moon is the bigger one', () => {
    const { min, max } = sculptBone(bonesOf(getLegendaryWeapon('sky_piercing_halberd')).find((b) => b.id === 'head')!)!.bounds();
    expect(-min[2]).toBeGreaterThan(max[2]);
  });
  it('single edges face -Z: gold in front, basalt or brass behind', () => {
    for (const id of ['mountain_cleaver', 'phoenix_ring_dao']) {
      const s = sculptBone(bonesOf(getLegendaryWeapon(id)).find((b) => b.id === 'blade')!)!, { min, max } = s.bounds(), y = Math.round((min[1] + max[1]) / 2);
      let front = min[2], back = max[2];
      while (!s.has(0, y, front)) front++;
      while (!s.has(0, y, back)) back--;
      expect(s.has(1, y, front), `${id} edge is thin`).toBe(false);
      const lum = (c: number): number => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
      expect(lum(s.get(0, y, front)!.color)).toBeGreaterThan(lum(s.get(0, y, back)!.color));
    }
  });
});
