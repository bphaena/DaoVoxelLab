import { beforeAll, describe, expect, it } from 'vitest';
import type { BuildingLabel } from '../src/types';
import { LABEL_FAR_SHRINK, LABEL_RULES, LABEL_SCREEN_H, footprintDistance, labelAlpha, labelWorldHeight, DECLUTTER_ENTER, declutter, declutterRank, nearestTown, selectLabels, sightBlocked } from '../src/ui/labelMath';
import { groupLabel, placeLabels, regionLabels } from '../src/ui/labelSources';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion, type RegionManifest } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

/** A building 10 voxels square whose min corner is (x, z); roof at y 20. */
function box(name: string, x: number, z: number): BuildingLabel {
  return { name, min: { x, y: 9, z }, max: { x: x + 9, y: 20, z: z + 9 } };
}

/** Target alphas for a player at (x, z), starting from nothing shown. */
function pick(labels: BuildingLabel[], x: number, z: number, prev?: number[]): number[] {
  const alpha = prev ?? labels.map(() => 0);
  selectLabels(labels, x, z, alpha, labels.map(() => 0));
  return alpha;
}

describe('building labels: distance to a footprint', () => {
  const b = box('Shop', 100, 100); // covers x 100..110, z 100..110 (inclusive voxels)
  it('is 0 anywhere inside', () => {
    expect(footprintDistance(b, 105, 105)).toBe(0);
    expect(footprintDistance(b, 100, 110)).toBe(0);
  });
  it('measures from the nearest wall or corner', () => {
    expect(footprintDistance(b, 105, 118)).toBe(8);
    expect(footprintDistance(b, 92, 105)).toBe(8);
    expect(footprintDistance(b, 113, 114)).toBe(5);
  });
});

describe('building labels: the visibility rule', () => {
  it('hides a label only when closer than 6 voxels', () => {
    expect(labelAlpha(0)).toBe(0);
    expect(labelAlpha(3)).toBe(0);
    expect(labelAlpha(5.99)).toBe(0);
    expect(labelAlpha(6)).toBe(1);
    expect(labelAlpha(8)).toBe(1);
  });
  it('is at full strength from 10 to 110 voxels', () => {
    for (const d of [10, 25, 60, 100, 110]) expect(labelAlpha(d)).toBe(1);
  });
  it('fades out between 110 and 140 and is gone beyond', () => {
    expect(labelAlpha(117.5)).toBeCloseTo(0.75, 6);
    expect(labelAlpha(125)).toBeCloseTo(0.5, 6);
    expect(labelAlpha(139)).toBeGreaterThan(0);
    expect(labelAlpha(139)).toBeLessThan(0.05);
    expect(labelAlpha(140)).toBe(0);
    expect(labelAlpha(400)).toBe(0);
    let last = 1;
    for (let d = 110; d <= 140; d += 2) {
      const a = labelAlpha(d);
      expect(a).toBeLessThanOrEqual(last);
      last = a;
    }
  });
  it('never returns a number outside 0..1, even for junk input', () => {
    for (const d of [-5, NaN, Infinity, 1e9]) {
      const a = labelAlpha(d);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });
});

describe('building labels: selection', () => {
  const shop = box('Shop', 100, 100);

  it('hides the label of the building the player is inside (indoors)', () => {
    expect(pick([shop], 105, 105)).toEqual([0]);
  });
  it('hides it in the street under 6 voxels and shows it at 8 voxels from the shop front', () => {
    expect(pick([shop], 105, 115)).toEqual([0]); // 4 from the wall
    expect(pick([shop], 105, 119)).toEqual([1]); // 8 from the wall
    expect(pick([shop], 105, 117)).toEqual([1]); // exactly 6
  });
  it('fades with range and drops out past 140', () => {
    expect(pick([shop], 105, 110 + 100)[0]).toBe(1);
    expect(pick([shop], 105, 110 + 125)[0]).toBeCloseTo(0.5, 6);
    expect(pick([shop], 105, 110 + 141)[0]).toBe(0);
  });

  it('shows at most the eight nearest', () => {
    // Twelve buildings in a row, 12 apart; the player stands 20 west of the first.
    const row = Array.from({ length: 12 }, (_, i) => box(`B${i}`, 100 + i * 12, 100));
    const alpha = pick(row, 80, 105);
    // Ten are in range (the ninth and tenth already fading), but only the nearest eight show.
    expect(row.filter((b) => labelAlpha(footprintDistance(b, 80, 105)) > 0).length).toBe(10);
    expect(alpha.filter((a) => a > 0).length).toBe(8);
    expect(alpha.slice(0, 8).every((a) => a === 1)).toBe(true);
    expect(alpha.slice(8).every((a) => a === 0)).toBe(true);
  });
  it('ignores hidden labels when it counts the eight (a building you stand in does not use a slot)', () => {
    const row = Array.from({ length: 10 }, (_, i) => box(`B${i}`, 100 + i * 14, 100));
    const alpha = pick(row, 105, 105); // inside B0
    expect(alpha[0]).toBe(0);
    expect(alpha.filter((a) => a > 0).length).toBe(8);
    expect(alpha[9]).toBe(0);
  });

  it('breaks an exact tie by list order, the same way every call', () => {
    // Nine labels on a ring, all exactly 50 from the player: only eight can show.
    const ring: BuildingLabel[] = [];
    for (let i = 0; i < 9; i++) ring.push({ name: `R${i}`, min: { x: 200 + i, y: 9, z: 50 }, max: { x: 200 + i, y: 12, z: 50 } });
    for (const b of ring) { b.min.x = b.max.x = 300; } // same footprint, so the distances are identical
    const first = pick(ring, 250, 50);
    expect(first).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0]);
    const again = pick(ring, 250, 50, first.slice());
    expect(again).toEqual(first);
    for (let k = 0; k < 20; k++) expect(pick(ring, 250, 50, again)).toEqual(first);
  });
  it('lets a showing label keep its slot against an equally near newcomer (no flicker at the cap)', () => {
    const near = Array.from({ length: 7 }, (_, i) => box(`N${i}`, 100, 100 + i)); // seven always-near labels
    const a = { name: 'A', min: { x: 158, y: 9, z: 100 }, max: { x: 158, y: 12, z: 100 } };
    const b = { name: 'B', min: { x: 40, y: 9, z: 100 }, max: { x: 49, y: 12, z: 100 } };
    const labels = [...near, a, b];
    // Player a hair nearer to A: A takes the eighth slot.
    const alpha = pick(labels, 104.4, 130);
    expect(alpha[7]).toBe(1);
    expect(alpha[8]).toBe(0);
    // One step towards B: B is now marginally nearer, but A is showing and keeps the slot...
    pick(labels, 103.6, 130, alpha);
    expect(alpha[7]).toBe(1);
    expect(alpha[8]).toBe(0);
    // ...and wobbling back and forth across the midpoint never swaps them.
    for (let k = 0; k < 30; k++) {
      pick(labels, k % 2 ? 104.4 : 103.6, 130, alpha);
      expect(alpha[7]).toBe(1);
      expect(alpha[8]).toBe(0);
    }
    // Walking clearly towards B hands the slot over.
    pick(labels, 96, 130, alpha);
    expect(alpha[7]).toBe(0);
    expect(alpha[8]).toBe(1);
  });
});

describe('building labels: a name never sits on the wrong house', () => {
  // West to east along one street: a barn, a bakery behind it, and a tall pavilion behind both.
  const barn = box('Barn', 100, 100); // x 100..110, y 9..20
  const bakery = box('Bakery', 130, 100);
  const pavilion: BuildingLabel = { name: 'Pavilion', min: { x: 160, y: 9, z: 100 }, max: { x: 169, y: 60, z: 109 } };
  const street = [barn, bakery, pavilion];
  const EYE_Y = 11;

  it('shows a label with nothing in the way', () => {
    expect(sightBlocked(street, 0, 80, EYE_Y, 105)).toBe(false);
    // From across the street every house is in the clear.
    for (let i = 0; i < street.length; i++) expect(sightBlocked(street, i, 135, EYE_Y, 60)).toBe(false);
  });
  it('hides the label of a building standing behind a nearer one', () => {
    expect(sightBlocked(street, 1, 80, EYE_Y, 105)).toBe(true); // the bakery, behind the barn
  });
  it('still shows a roof that towers over the building in front', () => {
    expect(sightBlocked(street, 2, 120, EYE_Y, 105)).toBe(false); // the pavilion over the bakery
  });
  it('counts the eaves: a line that grazes a wall is still covered by the roof', () => {
    expect(sightBlocked(street, 1, 80, EYE_Y, 98.5)).toBe(true); // passes 1 voxel outside the barn's wall
    expect(sightBlocked(street, 1, 80, EYE_Y, 80)).toBe(false); // well clear of it
  });
  it('does not black out every label for a player walking along a wall', () => {
    expect(sightBlocked(street, 1, 112, EYE_Y, 105)).toBe(false); // under the barn's east eaves, looking at the bakery
  });
  it('shows no other label from indoors', () => {
    expect(sightBlocked(street, 1, 105, EYE_Y, 105)).toBe(true);
    expect(sightBlocked(street, 2, 105, EYE_Y, 105)).toBe(true);
  });
  it('treats an open compound as walls only: tall roofs read from the yard, low ones do not', () => {
    const yard: BuildingLabel = { name: 'Yard', min: { x: 100, y: 8, z: 100 }, max: { x: 131, y: 17, z: 125 }, open: true };
    const low = box('Low', 150, 108);
    const tall: BuildingLabel = { name: 'Tall', min: { x: 150, y: 9, z: 140 }, max: { x: 159, y: 70, z: 149 } };
    const all = [yard, low, tall];
    expect(sightBlocked(all, 1, 128, EYE_Y, 112)).toBe(true); // close under the yard wall: it is in the way
    expect(sightBlocked(all, 1, 102, EYE_Y, 112)).toBe(false); // from the far side of the yard the roof clears it
    expect(sightBlocked(all, 2, 125, EYE_Y, 118)).toBe(false); // over the wall
    // From outside, the yard hides what is behind its walls just the same.
    expect(sightBlocked(all, 1, 80, EYE_Y, 112)).toBe(true);
    // ...and from high above, nothing is hidden at all.
    for (let i = 0; i < all.length; i++) expect(sightBlocked(all, i, 120, 90, 200)).toBe(false);
  });
});

describe('building labels: size on screen', () => {
  const tan = Math.tan((39 * Math.PI) / 180);
  /** Height on screen as a fraction of the screen's height. */
  const apparent = (d: number): number => labelWorldHeight(d, tan) / (2 * tan * d);
  it('is the same on screen from point-blank to 14 voxels (not huge at 8)', () => {
    for (const d of [2, 6, 8, 14]) expect(apparent(d)).toBeCloseTo(LABEL_SCREEN_H, 6);
  });
  it('shrinks smoothly with range but never below the legible floor (still readable at 100)', () => {
    let last = apparent(14);
    for (let d = 16; d <= 200; d += 4) {
      const a = apparent(d);
      expect(a).toBeLessThanOrEqual(last + 1e-9);
      expect(a).toBeGreaterThanOrEqual(LABEL_SCREEN_H * LABEL_FAR_SHRINK - 1e-9);
      last = a;
    }
    expect(apparent(100)).toBeGreaterThan(LABEL_SCREEN_H * 0.6);
    expect(apparent(140)).toBeCloseTo(LABEL_SCREEN_H * LABEL_FAR_SHRINK, 6);
  });
});

describe('building labels: overlap declutter', () => {
  const hw = [0.1, 0.1, 0.1], hh = [0.02, 0.02, 0.02];
  it('leaves separate labels alone', () => {
    const on = [1, 1];
    expect(declutter(2, [-0.3, 0.3], [0.2, 0.2], hw, hh, on, [20, 30], [0, 0])).toBe(2);
    expect(on).toEqual([1, 1]);
  });
  it('keeps the nearer of two overlapping labels and puts the other out, without moving either', () => {
    const cx = [0, 0.05], cy = [0.2, 0.21];
    const on = [1, 1];
    expect(declutter(2, cx, cy, hw, hh, on, [30, 12], [0, 0])).toBe(1);
    expect(on).toEqual([0, 1]);
    expect(cx).toEqual([0, 0.05]);
    expect(cy).toEqual([0.2, 0.21]);
  });
  it('lets a label through that the loser of an earlier clash was covering', () => {
    // 0 (nearest) covers 1; 1 covered 2; with 1 out, 2 is clear of 0 and shows.
    const on = [1, 1, 1];
    expect(declutter(3, [0, 0.15, 0.3], [0.2, 0.2, 0.2], hw, hh, on, [10, 20, 30], [0, 0, 0])).toBe(2);
    expect(on).toEqual([1, 0, 1]);
  });
  it('is sticky: the label that holds a spot keeps it until the other is clearly nearer', () => {
    // Walking between two shopfronts: the distances cross, and the kept label does not flip at the crossing.
    const cx = [0, 0.05], cy = [0.2, 0.2];
    const held = [1, 0];
    const run = (d0: number, d1: number): number[] => {
      const on = [1, 1];
      declutter(2, cx, cy, hw, hh, on, [declutterRank(d0, !!held[0]), declutterRank(d1, !!held[1])], held);
      held[0] = on[0];
      held[1] = on[1];
      return on;
    };
    expect(run(20, 22)).toEqual([1, 0]);
    expect(run(21, 20)).toEqual([1, 0]); // the other is a voxel nearer: not enough
    expect(run(22, 19)).toEqual([1, 0]);
    expect(run(26, 19)).toEqual([0, 1]); // clearly nearer now: it takes the spot
    expect(run(24, 21)).toEqual([0, 1]); // and holds it on the way back
    expect(run(20, 22)).toEqual([0, 1]);
  });
  it('makes a hidden label wait for clear room before it comes back, so it does not flicker at the edge of a box', () => {
    const gap = 0.006;
    const touching = 0.2 + gap + DECLUTTER_ENTER * 0.5; // clear of the box, inside the entry margin
    const on = [1, 1];
    declutter(2, [0, touching], [0.2, 0.2], hw, hh, on, [10, 20], [1, 0], gap);
    expect(on).toEqual([1, 0]);
    const held = [1, 1]; // the same boxes, with the second already showing: it stays
    const on2 = [1, 1];
    declutter(2, [0, touching], [0.2, 0.2], hw, hh, on2, [10, 20], held, gap);
    expect(on2).toEqual([1, 1]);
    const on3 = [1, 1];
    declutter(2, [0, 0.2 + gap + DECLUTTER_ENTER * 1.5], [0.2, 0.2], hw, hh, on3, [10, 20], [1, 0], gap);
    expect(on3).toEqual([1, 1]);
  });
  it('skips boxes that are not waiting', () => {
    const on = [1, 0, 1];
    expect(declutter(3, [0, 0, 0.5], [0.2, 0.2, 0.2], hw, hh, on, [10, 5, 30], [0, 0, 0])).toBe(2);
    expect(on).toEqual([1, 0, 1]);
  });
});

describe('building labels: only the town the player is in or near', () => {
  const towns = [{ x0: 0, x1: 255, z0: 0, z1: 255 }, null, { x0: 512, x1: 735, z0: 96, z1: 288 }];
  it('finds the town a point is in, or the nearest one from the wilds', () => {
    expect(nearestTown(towns, 100, 100)).toBe(0);
    expect(nearestTown(towns, 600, 200)).toBe(2);
    expect(nearestTown(towns, 300, 150)).toBe(0); // 44 voxels past the first town's wall, 212 short of the other
    expect(nearestTown(towns, 480, 150)).toBe(2);
    expect(nearestTown([], 0, 0)).toBe(-1);
  });
  it('shows no label of another town, however close its building is', () => {
    const labels: BuildingLabel[] = [
      { ...box('Harvest Barn', 240, 100), town: 0 },
      { ...box('Gorge Watchtower', 262, 100), town: 2 },
      box('Old Shrine', 250, 120), // belongs to no town: shows for whoever is near
    ];
    const alpha = [0, 0, 0];
    selectLabels(labels, 252, 80, alpha, [0, 0, 0], LABEL_RULES, 0);
    expect(alpha[0]).toBe(1);
    expect(alpha[1]).toBe(0);
    expect(alpha[2]).toBe(1);
    selectLabels(labels, 252, 80, alpha, [0, 0, 0], LABEL_RULES, 2);
    expect(alpha).toEqual([0, 1, 1]);
    // With no town given, the old behaviour: distance alone decides.
    selectLabels(labels, 252, 80, alpha, [0, 0, 0]);
    expect(alpha).toEqual([1, 1, 1]);
  });
});

describe('building labels: the generated region', () => {
  let m: RegionManifest;
  let prefabs: PrefabRegistry;
  let labels: BuildingLabel[];
  beforeAll(() => {
    const world = new VoxelWorld(256, 64, 256);
    prefabs = new PrefabRegistry(world);
    m = generateRegion(world, prefabs);
    labels = regionLabels(m, prefabs.prefabs);
  });

  it('labels every building of the layout by its own place name', () => {
    const buildings = m.layout.places.filter((p) => p.rect);
    expect(buildings.length).toBeGreaterThanOrEqual(12);
    for (const p of buildings) {
      const l = labels.find((q) => q.name === p.name);
      expect(l, p.name).toBeTruthy();
      expect(l!.min.x).toBe(p.rect!.x0);
      expect(l!.max.z).toBe(p.rect!.z1);
      // The top of the bounds is the roofline: nothing of the building stands above it.
      const pf = prefabs.findByName(p.name)!;
      expect(l!.max.y).toBe(pf.max.y);
      expect(l!.max.y - l!.min.y).toBeGreaterThanOrEqual(6);
    }
  });
  it('adds the Dojo, the quarry (under whatever the layout calls it) and the cave mouth', () => {
    const dojo = labels.find((l) => l.name === 'Dojo')!;
    expect(dojo).toBeTruthy();
    const c = m.landmarks.dojoCenter;
    expect(footprintDistance(dojo, c.x, c.z)).toBe(0);
    const mine = m.layout.places.find((p) => p.id === 'mine')!;
    const quarry = labels.find((l) => l.name === mine.name)!;
    expect(quarry).toBeTruthy();
    expect(footprintDistance(quarry, mine.x, mine.z)).toBeLessThan(12);
    const cave = labels[labels.length - 1];
    expect(prefabs.prefabs.some((p) => p.kind !== 'structure' && p.name.startsWith(cave.name))).toBe(true);
    expect(cave.name).not.toMatch(/#\d/);
    expect(footprintDistance(cave, m.cave.mouth.x, m.cave.mouth.z)).toBeLessThan(6);
  });
  it('invents no names and repeats none', () => {
    const known = new Set<string>([...m.layout.places.map((p) => p.name), ...prefabs.prefabs.map((p) => p.name.replace(/\s+#\d+$/, '')), 'Dojo']);
    for (const l of labels) expect(known.has(l.name), l.name).toBe(true);
    expect(new Set(labels.map((l) => l.name)).size).toBe(labels.length);
    // "Dojo" itself is the prefix every dojo prefab carries.
    expect(prefabs.prefabs.filter((p) => p.name.startsWith('Dojo ')).length).toBeGreaterThan(3);
  });
  it('shows the street-facing shops from the plaza and hides the one you walk into', () => {
    const alpha = labels.map(() => 0), rank = labels.map(() => 0);
    const plaza = m.landmarks.plazaCenter;
    expect(selectLabels(labels, plaza.x, plaza.z, alpha, rank)).toBe(LABEL_RULES.maxShown);
    const bakery = labels.findIndex((l) => l.name === 'Golden Wheat Bakery');
    expect(alpha[bakery]).toBe(1);
    // Eight voxels out from the bakery's north wall, in the street: readable.
    const b = labels[bakery];
    selectLabels(labels, (b.min.x + b.max.x + 1) / 2, b.min.z - 8, alpha, rank);
    expect(alpha[bakery]).toBe(1);
    // Inside it: hidden.
    selectLabels(labels, (b.min.x + b.max.x + 1) / 2, (b.min.z + b.max.z + 1) / 2, alpha, rank);
    expect(alpha[bakery]).toBe(0);
  });
  it('builds a second town the same way: more places and prefabs, nothing special-cased', () => {
    const other = placeLabels(
      [{ id: 'yard', name: 'Caravan Yard', rect: { x0: 600, z0: 300, x1: 620, z1: 312 } }, { id: 'road', name: 'Trade Road' }],
      [{ name: 'Caravan Yard', kind: 'structure', min: { x: 598, y: 9, z: 298 }, max: { x: 622, y: 21, z: 314 } }],
    );
    expect(other).toEqual([{ name: 'Caravan Yard', min: { x: 600, y: 9, z: 300 }, max: { x: 620, y: 21, z: 312 } }]);
    expect(groupLabel('Nothing', [], () => true)).toBeNull();
  });
});
