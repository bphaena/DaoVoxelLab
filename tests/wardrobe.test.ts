/**
 * Wardrobe: the town/role/person table resolves to wearables the pack has, everything worn has a
 * place on the box-figure avatar, and dressing a villager adds no meshes.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VillagerAvatar } from '../src/npc/VillagerAvatar';
import { ROLE_TOOL, setVillagerMaterial, villagerHeldMaterial, villagerMaterial } from '../src/npc/avatarParts';
import {
  AVATAR_SOCKETS, PLAIN, ROLE_DEFAULTS, WARDROBES, garmentsOf, outfitKey, recut, tintWearable, townKey, wardrobeFor,
  type AvatarPart, type Outfit,
} from '../src/npc/wardrobe';
import { dressedParts } from '../src/npc/wardrobeParts';
import { GEAR } from '../src/voxel/gear/catalog';
import { EMERALD_HOLLOW_CAST } from '../src/sim/casts/emeraldHollow';
import { REDSTONE_GORGE_CAST } from '../src/sim/casts/redstoneGorge';
import type { Role } from '../src/sim/types';
import {
  SWATCHES, WEARABLES, getWearable, sculptBone, socketsFromHinges, trianglesOf,
  type BoneDef, type SocketId, type WearableDef,
} from '../src/voxel/entities';

const CASTS = [
  { town: 'Emerald Hollow', cast: EMERALD_HOLLOW_CAST },
  { town: 'Redstone Gorge', cast: REDSTONE_GORGE_CAST },
];
const PEOPLE = CASTS.flatMap(({ town, cast }) => cast.map((c) => ({ town, name: c.name, role: c.role })));
const ROLES = Object.keys(ROLE_TOOL) as Role[];
// Clothes come from the entity pack; a held weapon may come from the gear pack ('spear:iron').
const WEARABLE_IDS = new Set([...WEARABLES.map((w) => w.id), ...GEAR.map((g) => g.id)]);

/** Every outfit the table can hand out, with where it came from. */
const OUTFITS: [string, Outfit][] = [
  ...Object.entries(ROLE_DEFAULTS).map(([role, o]): [string, Outfit] => [`default/${role}`, o]),
  ...WARDROBES.flatMap((w) => [
    ...Object.entries(w.roles).map(([role, o]): [string, Outfit] => [`${w.town}/${role}`, o]),
    ...Object.entries(w.people ?? {}).map(([name, o]): [string, Outfit] => [`${w.town}/${name}`, o]),
  ]),
];

const ids = (o: Outfit): string[] => o.wear.map((g) => g.id);
const bonesOf = (w: WearableDef): BoneDef[] => w.pieces.flatMap((p) => [...p.bones]);
const trianglesIn = (w: WearableDef): number => trianglesOf(bonesOf(w));

/** Every colour painted on a wearable: cells and face paints. */
function coloursOf(w: WearableDef): Set<number> {
  const seen = new Set<number>();
  for (const bone of bonesOf(w)) {
    const s = sculptBone(bone);
    if (!s) continue;
    s.forEach((x, y, z, cell) => {
      seen.add(cell.color);
      for (let face = 0; face < 6; face++) {
        const paint = s.facePaint(x, y, z, face);
        if (paint) seen.add(paint.color);
      }
    });
  }
  return seen;
}

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};

describe('wardrobe table', () => {
  it('knows both towns by their sim names, however they are written', () => {
    for (const { town } of CASTS) expect(WARDROBES.some((w) => townKey(w.town) === townKey(town)), town).toBe(true);
    expect(townKey('Emerald Hollow')).toBe(townKey('emerald-hollow'));
    expect(wardrobeFor('redstoneGorge', 'miner')).toBe(wardrobeFor('Redstone Gorge', 'miner'));
  });

  it('resolves every villager of both casts to wearables the pack has', () => {
    expect(PEOPLE.length).toBe(EMERALD_HOLLOW_CAST.length + REDSTONE_GORGE_CAST.length);
    for (const p of PEOPLE) {
      const outfit = wardrobeFor(p.town, p.role, p.name);
      for (const id of ids(outfit)) expect(WEARABLE_IDS.has(id), `${p.town}/${p.name}: ${id}`).toBe(true);
      expect(() => garmentsOf(outfit), `${p.town}/${p.name}`).not.toThrow();
    }
  });

  it('resolves every role in every town, listed or not, without throwing', () => {
    for (const town of [...CASTS.map((c) => c.town), 'Third Town', '', undefined]) {
      for (const role of ROLES) {
        const outfit = wardrobeFor(town, role);
        expect(Array.isArray(outfit.wear), `${town}/${role}`).toBe(true);
        expect(() => garmentsOf(outfit), `${town}/${role}`).not.toThrow();
      }
    }
  });

  it('names no wearable the pack does not have, and nothing for a pack animal', () => {
    for (const [where, outfit] of OUTFITS) {
      for (const id of ids(outfit)) {
        expect(WEARABLE_IDS.has(id), `${where}: ${id}`).toBe(true);
        if (!id.includes(':')) expect(getWearable(id).slot, `${where}: ${id}`).not.toBe('saddle');
      }
    }
  });

  it('puts at most one thing in a slot', () => {
    for (const [where, outfit] of OUTFITS) {
      const slots = garmentsOf(outfit).map((w) => w.slot);
      expect(new Set(slots).size, where).toBe(slots.length);
    }
  });

  it('only lists people who are in that town\'s cast', () => {
    for (const w of WARDROBES) {
      const cast = CASTS.find((c) => townKey(c.town) === townKey(w.town))?.cast ?? [];
      for (const name of Object.keys(w.people ?? {})) expect(cast.some((c) => c.name === name), `${w.town}/${name}`).toBe(true);
    }
  });

  it('lets a per-person entry win over the role', () => {
    const role = wardrobeFor('Redstone Gorge', 'guard');
    const captain = wardrobeFor('Redstone Gorge', 'guard', 'Captain Iron-Brow Shan');
    expect(captain).not.toBe(role);
    expect(ids(captain)).toContain('sect_cloak');
    expect(ids(role)).not.toContain('sect_cloak');
    // Someone without an entry, and the same name in another town, get the role outfit.
    expect(wardrobeFor('Redstone Gorge', 'guard', 'Tong Zhu')).toBe(role);
    expect(wardrobeFor('Emerald Hollow', 'guard', 'Captain Iron-Brow Shan')).toBe(wardrobeFor('Emerald Hollow', 'guard'));
    expect(ids(wardrobeFor('Emerald Hollow', 'guard', 'Captain Yue Feng'))).toEqual(['sect_cloak', 'spear:iron']);
    expect(ids(wardrobeFor('Redstone Gorge', 'chief', 'Forge-Matron Lei Hongyu'))).toEqual(['magistrate_coat', 'princess_crown']);
  });

  it('falls back to the role defaults in a town it has never heard of', () => {
    for (const role of ROLES) {
      expect(wardrobeFor('Jade Ford', role), role).toBe(ROLE_DEFAULTS[role] ?? PLAIN);
      expect(wardrobeFor('Jade Ford', role, 'Captain Iron-Brow Shan'), role).toBe(ROLE_DEFAULTS[role] ?? PLAIN);
      expect(wardrobeFor(undefined, role), role).toBe(ROLE_DEFAULTS[role] ?? PLAIN);
    }
    // A listed town that says nothing about a role uses the default too.
    expect(wardrobeFor('Redstone Gorge', 'baker')).toBe(ROLE_DEFAULTS.baker ?? PLAIN);
  });

  it('dresses the two towns as the plan asks', () => {
    const worn = (town: string, role: Role, name?: string): string[] => ids(wardrobeFor(town, role, name));
    expect(worn('Emerald Hollow', 'blacksmith')).toEqual(['blacksmith_apron']);
    expect(worn('Emerald Hollow', 'chief')).toContain('magistrate_coat');
    expect(worn('Emerald Hollow', 'farmer')).toContain('bamboo_douli');
    for (const role of ['farmer', 'woodcutter', 'miner', 'builder'] as const) expect(worn('Emerald Hollow', role), role).toContain('peasant_linen');
    expect(worn('Emerald Hollow', 'guard')).toEqual(['spear:iron']);

    for (const g of REDSTONE_GORGE_CAST.filter((c) => c.role === 'guard')) {
      expect(worn('Redstone Gorge', 'guard', g.name), g.name).toEqual(expect.arrayContaining(['iron_guard_helm', 'halberd']));
    }
    for (const s of REDSTONE_GORGE_CAST.filter((c) => c.role === 'blacksmith')) expect(worn('Redstone Gorge', 'blacksmith', s.name), s.name).toEqual(['blacksmith_apron']);
    expect(REDSTONE_GORGE_CAST.filter((c) => c.role === 'miner').length).toBe(4);
    expect(worn('Redstone Gorge', 'miner')).toEqual(['peasant_linen']);
    expect(worn('Redstone Gorge', 'chief', 'Forge-Matron Lei Hongyu')).toContain('magistrate_coat');
  });

  it('gives the two towns different looks for the roles they share', () => {
    for (const role of ['chief', 'blacksmith', 'woodcutter', 'miner', 'builder', 'guard'] as const) {
      expect(outfitKey(wardrobeFor('Emerald Hollow', role)), role).not.toBe(outfitKey(wardrobeFor('Redstone Gorge', role)));
    }
  });

  it('imports no three.js, DOM, clock or randomness', () => {
    const raw = import.meta.glob('../src/npc/wardrobe.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const [src] = Object.values(raw);
    expect(src.length).toBeGreaterThan(1000);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
    expect(code).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material)['"]|\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
  });
});

describe('tints', () => {
  it('recuts a cloth swatch entry by entry', () => {
    const s = SWATCHES.peasant_linen;
    expect(recut('peasant_linen', {})).toEqual([]);
    expect(recut('peasant_linen', { main: s.main })).toEqual([]);
    expect(recut('peasant_linen', { main: 0x112233, lining: 0x445566 })).toEqual([[s.main, 0x112233], [s.lining, 0x445566]]);
  });

  it('changes colours only: same id, slot, sockets and triangles', () => {
    const plain = getWearable('magistrate_coat');
    expect(tintWearable(plain, undefined)).toBe(plain);
    expect(tintWearable(plain, [])).toBe(plain);
    const tint = recut('magistrate_coat', { main: 0x7c1f1c });
    const dyed = tintWearable(plain, tint);
    expect(dyed).not.toBe(plain);
    expect(tintWearable(plain, tint)).toBe(dyed);
    expect([dyed.id, dyed.slot, dyed.grip, dyed.pieces.map((p) => p.socket)]).toEqual([plain.id, plain.slot, plain.grip, plain.pieces.map((p) => p.socket)]);
    expect(trianglesIn(dyed)).toBe(trianglesIn(plain));
    expect(coloursOf(plain).has(SWATCHES.magistrate_coat.main)).toBe(true);
    expect(coloursOf(dyed).has(SWATCHES.magistrate_coat.main)).toBe(false);
    expect(coloursOf(dyed).has(0x7c1f1c)).toBe(true);
    // The pack's own coat is untouched.
    expect(coloursOf(getWearable('magistrate_coat')).has(0x7c1f1c)).toBe(false);
  });

  it('only recolours colours the wearable is really painted in', () => {
    for (const [where, outfit] of OUTFITS) {
      for (const g of outfit.wear) {
        if (!g.tint) continue;
        const painted = coloursOf(getWearable(g.id));
        for (const [from] of g.tint) expect(painted.has(from), `${where}: ${g.id} has no 0x${from.toString(16)}`).toBe(true);
      }
    }
  });
});

describe('wearables on the villager avatar', () => {
  it('has a socket for everything anyone wears', () => {
    for (const [where, outfit] of OUTFITS) {
      for (const w of garmentsOf(outfit)) {
        for (const piece of w.pieces) expect(AVATAR_SOCKETS[piece.socket], `${where}: ${w.id} needs '${piece.socket}'`).toBeDefined();
      }
    }
    // Every person-wearable in the pack could be worn, not just today's table.
    for (const w of WEARABLES.filter((x) => x.slot !== 'saddle')) {
      for (const piece of w.pieces) expect(AVATAR_SOCKETS[piece.socket], `${w.id} needs '${piece.socket}'`).toBeDefined();
    }
  });

  it('places its sockets where socketsFromHinges puts them on a real avatar', () => {
    const avatar = new VillagerAvatar({ id: 3, name: 'Tian Da', role: 'farmer' });
    const hinges = avatar.hinges;
    const sockets = socketsFromHinges(hinges);
    const hingeOf: Record<AvatarPart, THREE.Object3D | undefined> = {
      head: hinges.head, torso: hinges.waist, hips: hinges.lift, armL: hinges.armL, armR: hinges.armR,
      legL: hinges.legL, legR: hinges.legR, tool: hinges.toolPivot,
    };
    for (const [id, place] of Object.entries(AVATAR_SOCKETS) as [SocketId, { part: AvatarPart; at: readonly number[] }][]) {
      const socket = sockets[id as keyof typeof sockets] as THREE.Object3D | undefined;
      const hinge = hingeOf[place.part];
      expect(socket, id).toBeDefined();
      expect(hinge, id).toBeDefined();
      if (socket === hinge) expect(place.at, id).toEqual([0, 0, 0]);
      else {
        expect(socket!.parent, id).toBe(hinge);
        expect(socket!.position.toArray(), id).toEqual([...place.at]);
      }
    }
    expect(Object.keys(AVATAR_SOCKETS).sort()).toEqual(Object.keys(sockets).sort());
  });

  it('hands back the plain cached limbs when nothing is worn', () => {
    const a = dressedParts('guard', 0, 0, PLAIN);
    expect(dressedParts('guard', 0, 0, { wear: [] })).toBe(a);
    expect(a.tool).toBeNull();
    // The Hollow's scribe wears and holds what scribes always have.
    const bare = new VillagerAvatar({ id: 15, name: 'Luo Gang', role: 'scribe' });
    const emerald = new VillagerAvatar({ id: 15, name: 'Luo Gang', role: 'scribe', town: 'Emerald Hollow' });
    const geos = (v: VillagerAvatar): THREE.BufferGeometry[] => meshesOf(v.root).map((m) => m.geometry);
    expect(geos(emerald)).toEqual(geos(bare));
  });

  it('adds no meshes and no materials: clothes are merged into the limbs', () => {
    for (const p of PEOPLE) {
      const id = PEOPLE.indexOf(p);
      const bare = meshesOf(new VillagerAvatar({ id, name: p.name, role: p.role }).root);
      const dressed = meshesOf(new VillagerAvatar({ id, name: p.name, role: p.role, town: p.town }).root);
      // A hand weapon from the wardrobe replaces the role tool and its separate glow mesh, if any.
      expect(dressed.length, `${p.town}/${p.name}`).toBeLessThanOrEqual(bare.length);
      // The body is one skinned mesh on the villager material; what the hands hold is on its rigid twin.
      for (const m of dressed) {
        if (!m.geometry.getAttribute('aCell')) continue;
        expect(m.material, `${p.town}/${p.name}`).toBe((m as THREE.SkinnedMesh).isSkinnedMesh ? villagerMaterial() : villagerHeldMaterial());
      }
      expect(dressed.filter((m) => (m as THREE.SkinnedMesh).isSkinnedMesh).length, `${p.town}/${p.name}`).toBe(1);
    }
  });

  it('keeps every dressed villager within a triangle budget', () => {
    const tris = (v: VillagerAvatar): number => meshesOf(v.root).filter((m) => m.visible).reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0);
    for (const { town, cast } of CASTS) {
      let total = 0;
      cast.forEach((c, id) => {
        const n = tris(new VillagerAvatar({ id, name: c.name, role: c.role, town }));
        expect(n, `${town}/${c.name}`).toBeLessThan(2000);
        total += n;
      });
      expect(total, town).toBeLessThan(16000);
    }
  });

  it('builds limbs with the attributes both the avatar and the entity material read', () => {
    const parts = dressedParts('chief', 1, 2, wardrobeFor('Redstone Gorge', 'chief', 'Forge-Matron Lei Hongyu'));
    for (const geo of [parts.head, parts.torso, parts.hips, parts.armL, parts.armR]) {
      const n = geo.getAttribute('position').count;
      for (const name of ['normal', 'color', 'aEmissive', 'aCell']) expect(geo.getAttribute(name)?.count, name).toBe(n);
      const pos = geo.getAttribute('position').array as Float32Array;
      expect(pos.every(Number.isFinite)).toBe(true);
      expect(Math.max(...(geo.index!.array as ArrayLike<number> as number[]))).toBeLessThan(n);
    }
  });

  it('keeps the clothes on the body: a dressed villager is still about 1.8 tall and a body wide', () => {
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const p of PEOPLE) {
      const avatar = new VillagerAvatar({ id: 0, name: p.name, role: p.role, town: p.town });
      avatar.root.updateWorldMatrix(true, true);
      box.makeEmpty();
      for (const m of meshesOf(avatar.root)) {
        if (!m.visible || !m.geometry.getAttribute('aCell')) continue;
        const pos = m.geometry.getAttribute('position');
        // A body vertex stands where the hinge of its limb puts it.
        const bones = (m as THREE.SkinnedMesh).isSkinnedMesh ? (m as THREE.SkinnedMesh).skeleton.bones : null;
        const hinge = m.geometry.getAttribute('skinIndex');
        for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(bones ? bones[hinge.getX(i)].matrixWorld : m.matrixWorld));
      }
      const where = `${p.town}/${p.name}`;
      // A grounded halberd butt and a cloak hem may brush the paving.
      expect(box.min.y, where).toBeGreaterThan(-0.1);
      // Hats and helm plumes stand above the 1.8 of the bare head; a halberd is taller still, and
      // the watch's Red-Tassel Spear, grounded, is the tallest thing anyone carries.
      expect(box.max.y, where).toBeLessThan(3.3);
      expect(box.max.x - box.min.x, where).toBeLessThan(1.7);
    }
  });

  it('lets a caller dress an avatar by hand, and pick the material villagers are built with', () => {
    const outfit: Outfit = { wear: [{ id: 'iron_guard_helm' }] };
    const a = new VillagerAvatar({ id: 1, name: 'Nobody', role: 'guard', outfit });
    const b = new VillagerAvatar({ id: 1, name: 'Nobody', role: 'guard' });
    const body = (v: VillagerAvatar): THREE.Mesh => meshesOf(v.root).find((m) => (m as THREE.SkinnedMesh).isSkinnedMesh)!;
    expect(body(a).geometry).not.toBe(body(b).geometry);
    expect(body(a).geometry.getAttribute('position').count).toBeGreaterThan(body(b).geometry.getAttribute('position').count);

    const other = new THREE.MeshLambertMaterial({ vertexColors: true });
    try {
      setVillagerMaterial(other);
      const c = new VillagerAvatar({ id: 1, name: 'Nobody', role: 'guard', outfit });
      for (const m of meshesOf(c.root)) if (m.geometry.getAttribute('color')) expect(m.material).toBe(other);
      // A twin for what the hands hold can be handed over with it.
      const twin = new THREE.MeshLambertMaterial({ vertexColors: true });
      setVillagerMaterial(other, twin);
      const d = new VillagerAvatar({ id: 1, name: 'Nobody', role: 'guard', outfit });
      expect(body(d).material).toBe(other);
      expect(meshesOf(d.root).some((m) => m.material === twin)).toBe(true);
    } finally {
      setVillagerMaterial(null);
    }
    expect(villagerMaterial()).not.toBe(other);
    expect(villagerHeldMaterial()).not.toBe(villagerMaterial());
  });
});
