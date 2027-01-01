/**
 * Held weapons, Qi launchers, boss drops and swinging doors: catalog, geometry, pivots, fit and the
 * swing maths. Headless: three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, applyPose, buildEntity, cachedMesh, meshBone, sculptBone, trianglesOf, type BoneDef } from '../src/voxel/entities';
import { stepDebris } from '../src/voxel/props/shatter';
import {
  DOORS, DOOR_STYLES, GEAR, HINGE_Z, LAUNCHER_IDS, LEAF_SIDES, LEGENDARY_IDS, MATERIALS, MATERIAL_TIERS, MAX_SWING, MELEE_GEAR, OPEN_SWING, SWING_TIME, WEAPON_CLASSES,
  DoorRig, GearRig, buildDoor, buildGear, clearWidth, collisionBox, collisionBoxes, doorOrigin, gearWearable, getDoor, getGear, heldGroup, leafToWorld, leafYaw, openAngle, shatterDoor, swingAngle, wieldGear,
  type DoorPlacement, type GearDef, type WeaponClass,
} from '../src/voxel/gear';

const bonesOf = (g: GearDef): BoneDef[] => g.parts.flatMap((p) => [...p.bones]);
const gearIds = GEAR.map((g) => g.id), doorIds = DOORS.map((d) => d.id);
const MESHED: [string, BoneDef][] = [
  ...GEAR.flatMap((g) => g.parts.flatMap((p) => p.bones.map((b): [string, BoneDef] => [`${g.id}/${p.hand}/${b.id}`, b]))),
  ...DOORS.flatMap((d) => LEAF_SIDES.map((s): [string, BoneDef] => [`${d.id}/${s}`, d.leaves[s]])),
];

/** Every visible vertex in the space above `root`. */
function vertices(root: THREE.Object3D): THREE.Vector3[] {
  root.updateWorldMatrix(true, true);
  const out: THREE.Vector3[] = [];
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  });
  return out;
}
const bounds = (root: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromPoints(vertices(root));
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const melee = (c: WeaponClass): THREE.Box3 => bounds(buildGear(c, 'iron').right);
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));
/** Total emissive level of a model's cells. */
const glowOf = (bones: readonly BoneDef[]): number => bones.reduce((sum, b) => { sculptBone(b)?.forEach((_x, _y, _z, c) => { sum += c.glow; }); return sum; }, 0);

// ============================================================================ catalog

describe('gear catalog', () => {
  it('has 6 classes in 4 tiers, 3 launchers and 2 boss drops', () => {
    expect(WEAPON_CLASSES).toEqual(['jian', 'twin_daggers', 'dao', 'greatsword', 'spear', 'staff']);
    expect(MATERIAL_TIERS).toEqual(['wood_bronze', 'iron', 'spirit_steel', 'jade_gold']);
    expect(MELEE_GEAR.map((g) => g.id)).toEqual(WEAPON_CLASSES.flatMap((c) => MATERIAL_TIERS.map((m) => `${c}:${m}`)));
    expect(gearIds).toEqual(expect.arrayContaining([...LAUNCHER_IDS, ...LEGENDARY_IDS]));
    expect(new Set(gearIds).size).toBe(29);
    expect(new Set(GEAR.map((g) => g.name)).size).toBe(29);
    expect(LAUNCHER_IDS.map((id) => getGear(id).launcherTier)).toEqual([1, 2, 3]);
  });

  it('looks items up by id or by class and tier, and rejects unknown ones', () => {
    expect(getGear('jian', 'iron')).toBe(getGear('jian:iron'));
    expect(getGear('dao')).toBe(getGear('dao:wood_bronze'));
    expect(() => getGear('banana')).toThrow(/banana/);
    expect(() => getGear('jian:tin')).toThrow(/tin/);
    expect(() => getDoor('cat_flap')).toThrow(/cat_flap/);
    expect(() => getDoor('fortress_iron_gate', '4x5')).toThrow(/4x5/);
  });

  it.each(GEAR)('$id: one grip root per hand, parents first, sockets, lights and tassels resolve', (def) => {
    expect(def.parts[0].hand).toBe('R');
    for (const p of def.parts) {
      const seen = new Set<string>();
      p.bones.forEach((b, i) => {
        expect(b.parent === undefined, b.id).toBe(i === 0);
        if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
        expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
        seen.add(b.id);
      });
      for (const s of p.sockets) if (s.bone !== undefined) expect(seen.has(s.bone), s.id).toBe(true);
      const ids = p.sockets.map((s) => s.id);
      expect(ids).toEqual(expect.arrayContaining(def.kind === 'launcher' ? ['muzzle', 'base', 'offhand', 'core'] : ['tip', 'base']));
      for (const l of def.lights ?? []) expect(ids).toContain(l.socket);
    }
    for (const d of def.dangles) expect(bonesOf(def).some((b) => b.id === d), d).toBe(true);
  });

  it('keeps the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/gear/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(8);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material|renderer|index)['"]|from\s+['"]\.\.\/entities['"]|\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
    }
  });
});

// ============================================================================ geometry

describe('geometry', () => {
  it.each(MESHED)('%s is finite, closed and faces outwards', (_name, bone) => {
    const m = cachedMesh(bone)!;
    for (const key of ['positions', 'normals', 'colors', 'emissive', 'cell'] as const) expect(firstBad(m[key]), key).toBe(-1);
    expect(m.colors.every((c) => c >= 0 && c <= 1)).toBe(true);
    // By the divergence theorem the volume matches the filled cells only if no face is missing,
    // doubled or wound inwards.
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let volume = 0;
    for (let i = 0; i < m.indices.length; i += 3) {
      a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
      volume += a.dot(b.cross(c)) / 6;
    }
    const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
    expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled).toBeCloseTo(1, 3);
  });

  it('is identical every time it is built', () => {
    for (const [name, bone] of MESHED) expect(meshBone(bone), name).toEqual(cachedMesh(bone));
  });

  it.each([...GEAR.map((g) => ({ id: g.id, budget: g.budget, bones: bonesOf(g) })), ...DOORS.map((d) => ({ id: d.id, budget: d.budget, bones: [d.leaves.left, d.leaves.right] }))])('$id stays within $budget triangles', ({ budget, bones }) => {
    const n = trianglesOf(bones);
    expect(n).toBeGreaterThan(100);
    expect(n).toBeLessThanOrEqual(budget);
  });

  it('shares buffers between copies and reports what it draws', () => {
    const a = buildGear('spear', 'iron'), b = buildGear('spear', 'iron');
    expect((a.nodes[0] as THREE.Mesh).geometry).toBe((b.nodes[0] as THREE.Mesh).geometry);
    expect(a.triangles).toBe(trianglesOf(bonesOf(a.def)));
    expect(buildDoor('lacquer_pavilion_door', '4x5').triangles).toBe(trianglesOf(Object.values(getDoor('lacquer_pavilion_door:4x5').leaves)));
  });
});

// ============================================================================ material tiers

describe('material tiers', () => {
  const cells = (g: GearDef): string[] => g.parts.flatMap((p) => p.bones.flatMap((b) => { const out: string[] = []; sculptBone(b)!.forEach((x, y, z) => out.push(`${p.hand}/${b.id}/${x},${y},${z}`)); return out; })).sort();
  const colours = (g: GearDef): string => JSON.stringify(bonesOf(g).map((b) => { const out: number[] = []; sculptBone(b)!.forEach((_x, _y, _z, c) => out.push(c.color, c.glow)); return out; }));

  it.each(WEAPON_CLASSES)('%s is the same sculpt in every tier, repainted', (c) => {
    const [first, ...rest] = MATERIAL_TIERS.map((m) => getGear(c, m));
    for (const g of rest) {
      expect(cells(g)).toEqual(cells(first));
      expect(g.parts.map((p) => p.sockets)).toEqual(first.parts.map((p) => p.sockets));
    }
    expect(new Set(MATERIAL_TIERS.map((m) => colours(getGear(c, m)))).size).toBe(4);
  });

  it('only the two spirit tiers glow', () => {
    for (const c of WEAPON_CLASSES) {
      expect(glowOf(bonesOf(getGear(c, 'wood_bronze'))), c).toBe(0);
      expect(glowOf(bonesOf(getGear(c, 'iron'))), c).toBe(0);
      expect(glowOf(bonesOf(getGear(c, 'spirit_steel'))), c).toBeGreaterThan(0);
      expect(glowOf(bonesOf(getGear(c, 'jade_gold'))), c).toBeGreaterThan(0);
    }
    expect(Object.keys(MATERIALS)).toEqual([...MATERIAL_TIERS]);
  });
});

// ============================================================================ grip and hands

describe('grip pivots', () => {
  it.each(GEAR)('$id is gripped at the origin with its business end along +Y', (def) => {
    const rig = new GearRig(def);
    for (const [hand, prefix] of [[rig.right, ''], [rig.left, 'L:']] as const) {
      if (!hand) continue;
      const box = bounds(hand), root = sculptBone(def.parts[hand === rig.right ? 0 : 1].bones[0])!;
      // The fist closes on something solid and no thicker than the fist (three cells) across.
      expect(root.has(0, 0, 0)).toBe(true);
      expect(root.has(2, 0, 0) || root.has(-2, 0, 0)).toBe(false);
      expect(box.max.y).toBeGreaterThan(-box.min.y);
      const end = worldPos(rig.sockets.get(prefix + (def.kind === 'launcher' ? 'muzzle' : 'tip'))!), base = worldPos(rig.sockets.get(`${prefix}base`)!);
      expect(end.y).toBeGreaterThan(base.y);
      expect(Math.abs(end.y - box.max.y), 'tip socket at the tip').toBeLessThan(0.2);
      // Flat-sided and symmetric, so either hand can carry it. The fans fold: see their own test.
      if (def.id !== 'monarch_wing_blades') expect(box.min.x).toBeCloseTo(-box.max.x, 5);
    }
  });

  it('pairs fill both hands, everything else one', () => {
    expect(GEAR.filter((g) => g.parts.length === 2).map((g) => g.weaponClass ?? g.id)).toEqual([...MATERIAL_TIERS.map(() => 'twin_daggers'), 'monarch_wing_blades']);
  });

  it('each class has its own reach', () => {
    const reach = Object.fromEntries(WEAPON_CLASSES.map((c) => [c, melee(c).max.y]));
    const length = Object.fromEntries(WEAPON_CLASSES.map((c) => [c, melee(c).max.y - melee(c).min.y]));
    expect(reach.twin_daggers).toBeLessThan(reach.jian);
    expect(reach.jian).toBeLessThan(reach.greatsword);
    expect(reach.greatsword).toBeLessThan(reach.spear);
    expect(length.twin_daggers).toBeLessThan(1.1);
    expect(length.staff).toBeGreaterThan(1.8);
    expect(length.spear).toBeGreaterThan(2.3);
    // The edge of a single-edged blade faces -Z.
    for (const c of ['dao', 'greatsword'] as const) {
      const s = sculptBone(getGear(c, 'iron').parts[0].bones.find((b) => b.id === 'blade')!)!, { min, max } = s.bounds();
      expect([s.get(0, 8, min[2])?.color, s.get(0, 8, max[2])?.color], c).toEqual([MATERIALS.iron.edge, MATERIALS.iron.spine]);
    }
  });

  it.each(GEAR)('$id sits in the 1.8 cultivator\'s hand, points ahead and clears the ground', (def) => {
    const body = buildEntity('cultivator', { gear: [] });
    wieldGear(body, def);
    applyPose(body, 0.4);
    const item = body.worn.get('hand')!;
    def.parts.forEach((p, n) => {
      const grip = item.nodes[n === 0 ? 0 : def.parts[0].bones.length];
      expect(worldPos(grip).distanceTo(worldPos(body.sockets.get(`hand${p.hand}`)!))).toBeLessThan(1e-6);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(grip.getWorldQuaternion(new THREE.Quaternion()));
      expect(up.z, 'forward is -Z').toBeLessThan(-0.25);
      expect(Math.asin(up.y)).toBeCloseTo(def.aim, 1);
      // Exact vertices of this one item: stays off the floor.
      expect(bounds(grip).min.y).toBeGreaterThan(0);
    });
    body.takeOff('hand');
    expect(body.worn.size).toBe(0);
    expect(vertices(body.root).length).toBe(vertices(buildEntity('cultivator', { gear: [] }).root).length);
  });

  it('switching from a pair to a single weapon frees the left hand', () => {
    const body = buildEntity('cultivator', { gear: [] });
    wieldGear(body, getGear('twin_daggers', 'iron'));
    expect(body.mods.aimL).toBeDefined();
    wieldGear(body, getGear('jian', 'iron'));
    expect(body.mods.aimL).toBeUndefined();
    expect(body.sockets.get('handL')!.children).toHaveLength(0);
  });

  it('heldGroup lays an item along -Z for figures without sockets, pitched by rotation.x alone', () => {
    const rig = buildGear('greatsword', 'iron'), g = heldGroup(rig);
    expect([g.rotation.x, g.rotation.y, g.rotation.z]).toEqual([rig.def.aim, 0, 0]);
    g.rotation.x = 0;
    const tip = worldPos(rig.sockets.get('tip')!), box = bounds(g);
    expect(tip.z).toBeLessThan(-1.8);
    expect(box.min.y).toBeLessThan(-0.15); // edge down
    const pair = buildGear('monarch_wing_blades');
    heldGroup(pair);
    expect(pair.left!.position.x).toBeLessThan(-0.5);
  });

  it('the wearable form keeps its budget, hands and sculpts', () => {
    for (const def of GEAR) {
      const w = gearWearable(def);
      expect(w).toBe(gearWearable(def));
      expect(w.pieces.map((p) => p.socket)).toEqual(def.parts.map((p) => `hand${p.hand}`));
      w.pieces.forEach((p, i) => p.bones.forEach((b, k) => expect(b.sculpt).toBe(def.parts[i].bones[k].sculpt)));
    }
  });

  it('tassels hang straight down however the weapon is held', () => {
    const rig = buildGear('jian', 'iron');
    for (const [x, z] of [[0, 0], [-1.2, 0], [2.2, 0.7]]) {
      rig.right.rotation.set(x, 0.4, z);
      for (const t of [0, 0.37, 5]) {
        rig.update(t);
        const tassel = rig.nodes.find((n) => n.name === 'tassel')!;
        const down = new THREE.Vector3(0, -1, 0).applyQuaternion(tassel.getWorldQuaternion(new THREE.Quaternion()));
        expect(down.y).toBeLessThan(-0.95);
      }
    }
  });
});

// ============================================================================ launchers and boss drops

describe('launchers', () => {
  it('grow with every tier and glow brighter', () => {
    const size = LAUNCHER_IDS.map((id) => bounds(buildGear(id).right).getSize(new THREE.Vector3()));
    const glows = LAUNCHER_IDS.map((id) => glowOf(bonesOf(getGear(id))));
    for (const i of [1, 2]) {
      expect(size[i].y).toBeGreaterThan(size[i - 1].y);
      expect(size[i].x).toBeGreaterThan(size[i - 1].x);
      expect(glows[i]).toBeGreaterThan(glows[i - 1]);
    }
    expect(glows[0]).toBeGreaterThan(0);
  });

  it.each(LAUNCHER_IDS)('%s has an open bore in front of its charge and a short breech', (id) => {
    const rig = buildGear(id), muzzle = worldPos(rig.sockets.get('muzzle')!);
    // Shoot a ray back into the barrel: it must travel into the bore before it meets the charge.
    const ray = new THREE.Raycaster(muzzle.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(rig.right, true)[0];
    expect(hit.distance).toBeGreaterThan(0.18);
    expect(hit.distance).toBeLessThan(0.9);
    // Behind the fist there is room for no more than a forearm.
    expect(bounds(rig.right).min.y).toBeGreaterThan(-0.45);
  });
});

describe('boss drops', () => {
  it.each(LEGENDARY_IDS)('%s glows, asks for a light and has parts that no melee class has', (id) => {
    const def = getGear(id);
    expect(glowOf(bonesOf(def))).toBeGreaterThan(20);
    const lit = new GearRig(def, { lights: true }), lights: THREE.Object3D[] = [];
    lit.right.traverse((o) => { if ((o as THREE.PointLight).isPointLight) lights.push(o); });
    expect(lights).toHaveLength(1);
  });

  it('the Dragonfang is serrated on both sides and longer than the greatsword', () => {
    expect(bounds(buildGear('dragonfang_blade').right).max.y).toBeGreaterThan(melee('greatsword').max.y);
    const s = sculptBone(getGear('dragonfang_blade').parts[0].bones.find((b) => b.id === 'blade')!)!;
    const front = Array.from({ length: 11 }, (_, y) => { let z = 0; while (s.has(0, y, z - 1)) z--; return z; });
    const turns = front.filter((z, y) => y > 1 && Math.sign(z - front[y - 1]) !== 0).length;
    expect(turns).toBeGreaterThanOrEqual(5);
  });

  it('the Monarch fans beat their wings', () => {
    const rig = buildGear('monarch_wing_blades');
    rig.update(0);
    const before = rig.nodes.map((n) => n.rotation.y);
    rig.update(0.5);
    expect(rig.nodes.filter((n, i) => Math.abs(n.rotation.y - before[i]) > 0.02)).toHaveLength(8);
    // Front and back wing mirror each other about the spine, and the left fan mirrors the right.
    const fresh = buildGear('monarch_wing_blades'), r = bounds(fresh.right), l = bounds(fresh.left!);
    expect(r.min.z).toBeCloseTo(-r.max.z, 5);
    expect(l.min.x).toBeCloseTo(-r.max.x, 5);
    expect(l.max.x).toBeCloseTo(-r.min.x, 5);
  });
});

// ============================================================================ doors

const AT: DoorPlacement = { x: 10, y: 9, z: 20 };
const ANGLES = Array.from({ length: 23 }, (_, i) => (i * 5 * Math.PI) / 180);

describe('door fit', () => {
  it('has three styles, the pavilion door in both sizes', () => {
    expect(doorIds).toEqual(['village_timber_door:3x4', 'lacquer_pavilion_door:3x4', 'lacquer_pavilion_door:4x5', 'fortress_iron_gate:3x4']);
    expect(DOOR_STYLES).toHaveLength(3);
    expect(getDoor('lacquer_pavilion_door', '4x5').name).not.toBe(getDoor('lacquer_pavilion_door').name);
  });

  it.each(DOORS)('$id fills its doorway exactly and stays inside a wall one voxel thick', (def) => {
    const box = bounds(new DoorRig(def).root);
    expect([def.width, def.height]).toEqual(def.size.split('x').map(Number));
    expect(box.min.x).toBeCloseTo(-def.width / 2, 6);
    expect(box.max.x).toBeCloseTo(def.width / 2, 6);
    expect(box.min.y).toBeCloseTo(0, 6);
    expect(box.max.y).toBeCloseTo(def.height, 6);
    expect(box.min.z).toBeCloseTo(HINGE_Z, 6);
    expect(box.max.z).toBeLessThan(0.5);
  });

  it.each(DOORS)('$id: each leaf is half the doorway, hinged on its bottom outer corner', (def) => {
    const rig = new DoorRig(def);
    for (const side of LEAF_SIDES) {
      const leaf = rig.leaves[side], k = side === 'left' ? -1 : 1, box = new THREE.Box3().copy(leaf.geometry.boundingBox!);
      expect(leaf.position.toArray()).toEqual([(k * def.width) / 2, 0, HINGE_Z]);
      expect(Math.min(Math.abs(box.min.x), Math.abs(box.max.x))).toBe(0);
      expect(box.max.x - box.min.x).toBeCloseTo(def.width / 2, 6);
      expect(box.min.y).toBe(0);
      expect(box.min.z).toBe(0);
      expect(box.max.z).toBeGreaterThan(def.thickness);
    }
  });

  it.each(DOORS)('$id swings through 110 degrees without cutting into the jambs, the sill or the lintel', (def) => {
    const rig = new DoorRig(def);
    for (const angle of ANGLES) {
      rig.angle = angle;
      let worst = 0;
      for (const v of vertices(rig.root)) {
        if (v.z > HINGE_Z + 1e-6) worst = Math.max(worst, Math.abs(v.x) - def.width / 2);
        worst = Math.max(worst, -v.y, v.y - def.height);
      }
      expect(worst, `${Math.round((angle * 180) / Math.PI)} degrees`).toBeLessThan(1e-5);
    }
  });

  it.each(DOORS)('$id: the leaves do not run into each other', (def) => {
    for (const angle of ANGLES) for (const side of LEAF_SIDES) {
      const box = collisionBox(def, { x: -def.width / 2, y: 0, z: 0 }, side, angle);
      expect(side === 'left' ? box.max.x : -box.min.x).toBeLessThan(0.02);
    }
  });
});

describe('door swing', () => {
  it('openAngle runs from shut to 110 degrees and survives bad input', () => {
    expect(openAngle(0)).toBe(0);
    expect(openAngle(1)).toBeCloseTo((110 * Math.PI) / 180, 12);
    expect(openAngle(0.5)).toBeCloseTo(MAX_SWING / 2, 12);
    for (const [bad, want] of [[-1, 0], [7, MAX_SWING], [NaN, 0]]) expect(openAngle(bad)).toBe(want);
  });

  it('the leaves mirror each other and both open inwards', () => {
    const rig = buildDoor('village_timber_door');
    rig.angle = 1;
    expect(rig.leaves.left.rotation.y).toBe(1);
    expect(rig.leaves.right.rotation.y).toBe(-1);
    expect(leafYaw('left', 0.3)).toBe(-leafYaw('right', 0.3));
    rig.angle = Math.PI / 2;
    const box = bounds(rig.root);
    expect(box.max.z).toBeLessThan(HINGE_Z + 1e-6);
    expect(box.min.z).toBeCloseTo(HINGE_Z - 1.5, 5);
    rig.angle = 99;
    expect(rig.angle).toBe(MAX_SWING);
    rig.angle = NaN;
    expect(rig.angle).toBe(0);
  });

  it('E eases open and shut; a kick is faster, goes further and rebounds without passing the stop', () => {
    const run = (style: 'open' | 'kick' | 'shut'): number[] => Array.from({ length: 101 }, (_, i) => swingAngle((i / 100) * SWING_TIME[style], style));
    const open = run('open'), shut = run('shut'), kick = run('kick');
    for (let i = 1; i <= 100; i++) {
      expect(open[i]).toBeGreaterThanOrEqual(open[i - 1]);
      expect(shut[i]).toBeLessThanOrEqual(shut[i - 1]);
    }
    expect([open[0], open[100], shut[0], shut[100], kick[0], kick[100]]).toEqual([0, OPEN_SWING, OPEN_SWING, 0, 0, MAX_SWING]);
    expect(Math.max(...kick)).toBeLessThanOrEqual(MAX_SWING);
    expect(kick.some((a, i) => i > 0 && a < kick[i - 1] - 0.01), 'rebound').toBe(true);
    expect(swingAngle(0.15, 'kick')).toBeGreaterThan(3 * swingAngle(0.15, 'open'));
  });

  it('carries on smoothly from wherever the door stands', () => {
    const rig = buildDoor('fortress_iron_gate');
    const play = (style: 'open' | 'kick' | 'shut', seconds = 5): void => {
      rig.swing(style);
      for (let t = 0, last = rig.angle; t < seconds; t += 1 / 120) {
        rig.update(1 / 120);
        expect(Math.abs(rig.angle - last), style).toBeLessThan(0.3);
        last = rig.angle;
      }
    };
    play('open'); expect(rig.angle).toBe(OPEN_SWING);
    play('kick'); expect(rig.angle).toBe(MAX_SWING);
    play('open'); expect(rig.angle).toBe(MAX_SWING);
    play('shut', 0.2); expect(rig.angle).toBeGreaterThan(0.3);
    play('open'); expect(rig.angle).toBe(OPEN_SWING);
    play('shut'); expect(rig.angle).toBe(0);
    expect(rig.update(1)).toBe(false);
  });
});

describe('door collision', () => {
  const inside = (b: { min: THREE.Vector3Like; max: THREE.Vector3Like }, p: THREE.Vector3Like, e = 1e-6): boolean => p.x >= b.min.x - e && p.x <= b.max.x + e && p.y >= b.min.y - e && p.y <= b.max.y + e && p.z >= b.min.z - e && p.z <= b.max.z + e;

  it.each([0, 1, 2, 3] as const)('leafToWorld agrees with the three.js door at rot %i, which stands in its doorway', (rot) => {
    for (const def of DOORS) {
      const at = { ...AT, rot }, rig = new DoorRig(def).place(at), v = new THREE.Vector3();
      for (const angle of [0, 0.8, MAX_SWING]) for (const side of LEAF_SIDES) {
        rig.angle = angle;
        rig.root.updateWorldMatrix(true, true);
        const x = side === 'left' ? 1.2 : -1.2;
        expect(rig.leaves[side].localToWorld(v.set(x, 2, 0.1)).distanceTo(leafToWorld(def, at, side, angle, x, 2, 0.1) as THREE.Vector3)).toBeLessThan(1e-6);
      }
      rig.angle = 0;
      const box = bounds(rig.root), [w, d] = rot % 2 ? [1, def.width] : [def.width, 1];
      expect(box.min.x).toBeGreaterThan(at.x - 1e-5); expect(box.max.x).toBeLessThan(at.x + w + 1e-5);
      expect(box.min.z).toBeGreaterThan(at.z - 1e-5); expect(box.max.z).toBeLessThan(at.z + d + 1e-5);
    }
  });

  it('shut, the boxes wall off the whole doorway; wide open, they leave it free', () => {
    for (const def of DOORS) {
      const shut = collisionBoxes(def, AT, 0);
      expect(shut).toHaveLength(12);
      for (let x = 0.05; x < def.width; x += 0.1) for (const y of [0.1, def.height - 0.1]) expect(shut.some((b) => inside(b, { x: AT.x + x, y: AT.y + y, z: AT.z + 0.1 }))).toBe(true);
      const open = collisionBoxes(def, AT, MAX_SWING);
      for (let x = 0.05; x < def.width; x += 0.1) for (let z = 0.05; z < 1; z += 0.1) expect(open.some((b) => inside(b, { x: AT.x + x, y: AT.y + 1, z: AT.z + z }, 0)), `${x},${z}`).toBe(false);
      expect(clearWidth(def, 0)).toBe(0);
      expect(clearWidth(def, MAX_SWING)).toBeCloseTo(def.width - 2 * def.thickness, 9);
      expect(clearWidth(def, 0.8)).toBeGreaterThan(0);
      expect(clearWidth(def, 0.8)).toBeLessThan(clearWidth(def, 1.2));
    }
  });

  it('the boxes hold the slab at every angle and hug it when sliced', () => {
    const def = getDoor('lacquer_pavilion_door', '4x5'), at = { ...AT, rot: 3 as const }, w = def.width / 2;
    const volume = (bs: { min: { x: number; z: number }; max: { x: number; z: number } }[]): number => bs.reduce((n, b) => n + (b.max.x - b.min.x) * (b.max.z - b.min.z), 0);
    for (const angle of ANGLES) {
      const boxes = collisionBoxes(def, at, angle);
      for (const side of LEAF_SIDES) for (let u = 0; u <= 1; u += 0.1) for (const lz of [0, def.thickness]) {
        const p = leafToWorld(def, at, side, angle, (side === 'left' ? 1 : -1) * u * w, 1, lz);
        expect(inside(collisionBox(def, at, side, angle), p)).toBe(true);
        expect(boxes.some((b) => inside(b, p))).toBe(true);
      }
    }
    expect(volume(collisionBoxes(def, at, Math.PI / 4, 8))).toBeLessThan(0.4 * volume(collisionBoxes(def, at, Math.PI / 4, 1)));
  });
});

describe('door splinters', () => {
  it.each(DOORS)('$id breaks the same way every time, from its own cells and colours', (def) => {
    const debris = shatterDoor(def, AT, 0.5, { pieces: 50, seed: 4 });
    expect(debris).toEqual(shatterDoor(def, AT, 0.5, { pieces: 50, seed: 4 }));
    expect(debris).not.toEqual(shatterDoor(def, AT, 0.5, { pieces: 50, seed: 5 }));
    expect(debris).toHaveLength(100);
    const palette = new Set<number>();
    for (const s of LEAF_SIDES) sculptBone(def.leaves[s])!.forEach((_x, _y, _z, c) => palette.add(c.color));
    for (const d of debris) {
      expect(firstBad([...Object.values(d.position), ...Object.values(d.velocity), ...Object.values(d.rotation), ...Object.values(d.spin), d.size, d.life])).toBe(-1);
      expect(palette.has(d.color)).toBe(true);
      expect(d.size).toBeLessThan(0.25);
      expect(d.position.y).toBeGreaterThan(AT.y);
      expect(d.position.y).toBeLessThan(AT.y + def.height);
    }
    expect(new Set(debris.map((d) => d.color)).size).toBeGreaterThan(3);
  });

  it.each([0, 1, 2, 3] as const)('flies inwards, away from a blast in front, at rot %i', (rot) => {
    const def = getDoor('fortress_iron_gate'), at = { ...AT, rot }, o = doorOrigin(def, at);
    const debris = shatterDoor(def, at), inward = leafToWorld(def, at, 'left', Math.PI / 2, 1, 0, 0);
    const out = debris.reduce((n, d) => n + d.velocity.x * Math.sign(Math.round(inward.x - o.x) * (rot % 2)) + d.velocity.z * Math.sign(Math.round(inward.z - o.z) * (1 - (rot % 2))), 0) / debris.length;
    expect(out).toBeGreaterThan(1);
  });

  it('moves and dies with the prop debris stepper', () => {
    let debris = shatterDoor(getDoor('village_timber_door'), AT);
    for (let t = 0; t < 5; t += 1 / 30) debris = debris.filter((d) => stepDebris(d, 1 / 30, (_x, y) => y < AT.y));
    expect(debris).toHaveLength(0);
    expect(shatterDoor(getDoor('village_timber_door'), AT, 0, { pieces: 0 })).toEqual([]);
  });
});
