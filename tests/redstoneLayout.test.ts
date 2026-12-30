/**
 * Redstone Gorge's layout is pure data in `src/sim/layouts/redstoneGorge.ts`; the generator
 * (`src/voxel`) stamps prefabs exactly where it says. These tests hold the two together: every
 * building rect is the real prefab footprint under its rotation, every door is on a real socket,
 * nothing overlaps, everything sits inside the town's bounds and its flat floor, and every place
 * is reachable from every other in finite sim time.
 */
import { describe, it, expect } from 'vitest';
import {
  defaultConfig, emeraldHollowLayout, inRect, rectsOverlap, travelMinutes,
} from '../src/sim';
import type { BuildingSite, PlaceId, RectXZ, VillageLayout } from '../src/sim';
import {
  REDSTONE_BOUNDS, REDSTONE_FACE_X, REDSTONE_FLOOR, REDSTONE_GATE_ROAD, REDSTONE_MAIN_STREET, REDSTONE_PLAZA,
  REDSTONE_GORGE_CAST, WORLD_SIZE, redstoneGorgeLayout,
} from '../src/sim/world';
import { getAnyPrefab, rotateSide, rotatedDims } from '../src/voxel/prefabs';
import type { Rotation } from '../src/voxel/prefabs';

interface Site { name: string; prefab: { id: string; rot: Rotation }; rect: RectXZ; door: string; x: number; z: number; underground?: boolean }

function sitesOf(layout: VillageLayout): Site[] {
  const out: Site[] = [];
  for (const p of layout.places) {
    if (p.prefab && p.rect && p.door) out.push({ name: p.name, prefab: p.prefab as Site['prefab'], rect: p.rect, door: p.door, x: p.x, z: p.z });
  }
  for (const e of (layout.extras ?? []) as BuildingSite[]) out.push({ name: e.name, prefab: e.prefab as Site['prefab'], rect: e.rect, door: e.door, x: e.x, z: e.z });
  if (layout.caravanYard && !out.some((s) => s.name === layout.caravanYard!.name)) {
    const y = layout.caravanYard;
    out.push({ name: y.name, prefab: y.prefab as Site['prefab'], rect: y.rect, door: y.door, x: y.x, z: y.z });
  }
  return out;
}

/** Distance from a point to the outside of a rect's door edge. */
function doorDistance(s: Site): number {
  const r = s.rect;
  switch (s.door) {
    case 'N': return Math.abs(s.z - r.z0) + Math.max(0, r.x0 - s.x, s.x - r.x1);
    case 'S': return Math.abs(s.z - r.z1) + Math.max(0, r.x0 - s.x, s.x - r.x1);
    case 'W': return Math.abs(s.x - r.x0) + Math.max(0, r.z0 - s.z, s.z - r.z1);
    default: return Math.abs(s.x - r.x1) + Math.max(0, r.z0 - s.z, s.z - r.z1);
  }
}

const layout = redstoneGorgeLayout();
const sites = sitesOf(layout);
const ALL_PLACES: PlaceId[] = [
  'hall', 'board', 'inn', 'barracks', 'scripture', 'teahouse', 'barn', 'bakery', 'forge', 'guardpost', 'farmstead',
  'lodge', 'bunkhouse', 'farm', 'woods', 'mine', 'plaza', 'gate',
];

describe('Redstone Gorge layout', () => {
  it('has every place the sim knows, with the names of the plan', () => {
    for (const id of ALL_PLACES) expect(layout.places.some((p) => p.id === id), id).toBe(true);
    expect(layout.places.length).toBe(ALL_PLACES.length);
    const name = (id: PlaceId) => layout.places.find((p) => p.id === id)!.name;
    expect(name('hall')).toBe('Red Anvil Hall');
    expect(name('forge')).toBe('Great Redstone Forge');
    expect(name('mine')).toBe('Deep Vein Mine');
    expect(name('inn')).toBe('Ember Kettle Inn');
    expect(name('gate')).toBe('West Gate');
  });

  it('every building rect is exactly its prefab footprint under its rotation, with the door on a real socket', () => {
    expect(sites.length).toBeGreaterThanOrEqual(19);
    for (const s of sites) {
      const bp = getAnyPrefab(s.prefab.id);
      const dims = rotatedDims({ x: bp.dims.x, z: bp.dims.z }, s.prefab.rot);
      expect(s.rect.x1 - s.rect.x0 + 1, `${s.name} width`).toBe(dims.x);
      expect(s.rect.z1 - s.rect.z0 + 1, `${s.name} depth`).toBe(dims.z);
      const sides = bp.sockets.map((k) => rotateSide(k.side, s.prefab.rot));
      expect(sides, `${s.name} door ${s.door}`).toContain(s.door);
    }
  });

  it('keeps at least four voxels between any two buildings', () => {
    for (let i = 0; i < sites.length; i++)
      for (let j = i + 1; j < sites.length; j++) {
        expect(rectsOverlap(sites[i].rect, sites[j].rect, 4), `${sites[i].name} / ${sites[j].name}`).toBe(false);
      }
  });

  it('puts every arrival point outside every building, right at its own door', () => {
    for (const s of sites) {
      for (const o of sites) expect(inRect(o.rect, s.x, s.z), `${s.name} arrival inside ${o.name}`).toBe(false);
      expect(doorDistance(s), `${s.name} arrival is at its door`).toBeLessThanOrEqual(4);
    }
    for (const p of layout.places) {
      for (const o of sites) expect(inRect(o.rect, p.x, p.z), `${p.name} inside ${o.name}`).toBe(false);
    }
  });

  it('sits inside its bounds, on its flat floor, inside the world, and clear of Emerald Hollow', () => {
    const b = layout.bounds;
    expect(b).toEqual(REDSTONE_BOUNDS);
    expect(b.x0).toBeGreaterThanOrEqual(512);
    expect(b.x1).toBeLessThanOrEqual(735);
    expect(b.z0).toBeGreaterThanOrEqual(96);
    expect(b.z1).toBeLessThanOrEqual(288);
    expect(b.x1).toBeLessThan(WORLD_SIZE.x);
    expect(b.z1).toBeLessThan(WORLD_SIZE.z);
    expect(rectsOverlap(b, emeraldHollowLayout().bounds, 0)).toBe(false);
    const within = (outer: RectXZ, r: RectXZ) => r.x0 >= outer.x0 && r.x1 <= outer.x1 && r.z0 >= outer.z0 && r.z1 <= outer.z1;
    for (const s of sites) {
      expect(within(b, s.rect), `${s.name} in bounds`).toBe(true);
      // Only the mine adit is dug into the cliff; everything else stands on the floor.
      if (s.prefab.id !== 'ascetic_mountain_cave') expect(within(REDSTONE_FLOOR, s.rect), `${s.name} on the floor`).toBe(true);
      else expect(s.rect.x0).toBeGreaterThan(REDSTONE_FACE_X);
    }
    for (const p of layout.places) expect(inRect(REDSTONE_FLOOR, p.x, p.z), `${p.name} on the floor`).toBe(true);
    for (const p of layout.plots) expect(within(REDSTONE_FLOOR, p.rect), `plot ${p.id}`).toBe(true);
    for (const t of layout.trees) expect(inRect(REDSTONE_FLOOR, t.x, t.z), `tree ${t.id}`).toBe(true);
    for (const w of layout.patrol) expect(inRect(REDSTONE_FLOOR, w.x, w.z), w.name).toBe(true);
  });

  it('has the plaza, the gate and the main street where the plan puts them', () => {
    expect(REDSTONE_PLAZA).toEqual({ x: 568, z: 188 });
    expect(layout.gateRoad).toEqual(REDSTONE_GATE_ROAD);
    expect(REDSTONE_GATE_ROAD).toEqual({ x: 528, z: 188 });
    const plaza = layout.places.find((p) => p.id === 'plaza')!;
    expect({ x: plaza.x, z: plaza.z }).toEqual(REDSTONE_PLAZA);
    // The main street runs from the gate to the mine and no building stands on it.
    expect(REDSTONE_MAIN_STREET.x1).toBeGreaterThanOrEqual(REDSTONE_FACE_X - 1);
    for (const s of sites) {
      if (s.prefab.id === 'village_gatehouse') continue; // the street passes through its arch
      expect(rectsOverlap(s.rect, REDSTONE_MAIN_STREET, 0), `${s.name} on the street`).toBe(false);
    }
    expect(layout.caveMouth).toBeUndefined();
    expect(layout.raidTargets ?? []).toEqual([]);
    expect(layout.caravanYard!.prefab.id).toBe('stable_cart_shed');
  });

  it('has ten veins on a cliff face with normal -x, three terrace plots and ten scrub pines', () => {
    expect(layout.veins.length).toBe(10);
    for (const v of layout.veins) {
      expect(v.faceX).toBe(REDSTONE_FACE_X);
      expect(v.x).toBe(REDSTONE_FACE_X - 1); // the miner stands west of the face
      expect(Math.abs(v.z - v.faceZ)).toBeLessThanOrEqual(1);
      for (const s of sites) expect(inRect(s.rect, v.faceX, v.faceZ), `vein ${v.id} behind ${s.name}`).toBe(false);
    }
    expect(new Set(layout.veins.map((v) => v.faceZ)).size).toBe(10);
    expect(layout.plots.length).toBe(3);
    expect(layout.trees.length).toBe(10);
    for (const t of layout.trees) expect(t.species).toBe('pine');
    for (const p of layout.plots) for (const s of sites) expect(rectsOverlap(p.rect, s.rect, 2), `plot ${p.id} / ${s.name}`).toBe(false);
    for (const t of layout.trees) {
      for (const s of sites) expect(rectsOverlap({ x0: t.x, z0: t.z, x1: t.x, z1: t.z }, s.rect, 2), `tree ${t.id} / ${s.name}`).toBe(false);
      for (const p of layout.plots) expect(inRect(p.rect, t.x, t.z), `tree ${t.id} in plot ${p.id}`).toBe(false);
    }
  });

  it('every place can be walked to from every other in finite sim time', () => {
    const cfg = defaultConfig();
    let longest = 0;
    for (const a of layout.places)
      for (const b of layout.places) {
        if (a === b) continue;
        const m = travelMinutes(cfg, Math.hypot(a.x - b.x, a.z - b.z));
        expect(Number.isFinite(m), `${a.name} -> ${b.name}`).toBe(true);
        expect(m).toBeGreaterThan(0);
        longest = Math.max(longest, m);
      }
    // No walk inside the town eats a meaningful part of a working day.
    expect(longest).toBeLessThan(120);
  });

  it('houses and employs the cast only at places it has', () => {
    expect(REDSTONE_GORGE_CAST.length).toBe(16);
    const ids = new Set(layout.places.map((p) => p.id));
    for (const c of REDSTONE_GORGE_CAST) {
      expect(ids.has(c.home), `${c.name} home`).toBe(true);
      expect(ids.has(c.work), `${c.name} work`).toBe(true);
    }
    expect(new Set(REDSTONE_GORGE_CAST.map((c) => c.name)).size).toBe(16);
    expect(REDSTONE_GORGE_CAST.filter((c) => c.role === 'blacksmith').length).toBe(2);
    expect(REDSTONE_GORGE_CAST.filter((c) => c.role === 'miner').length).toBe(4);
  });
});
