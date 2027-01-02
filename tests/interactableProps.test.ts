/**
 * The interactable props: candles, chests, stocked containers, the Mahjong table and its players.
 * Headless: three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, buildEntity, cachedMesh, meshBone, sculptBone, type BoneDef, type EntityRig, type Vec3 } from '../src/voxel/entities';
import { PROPS } from '../src/voxel/props/catalog';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';
import {
  BURN_STAGES, CARGO_GOODS, CARGO_PROPS, CHESTS, CHEST_CLEARANCE, CHEST_FILLS, CANDLES, CLIPS, FELT_Y, FIXTURES, HALF, MAHJONG_CLIPS, MAHJONG_PHASES,
  MAHJONG_ROUND, MahjongRig, ROUND_LENGTH, ROUND_TILES, SEATS, TILES_IN_SET, WALL_TILE, buildFixture, burnStage, discardAt, fixtureTriangles,
  getFixture, glowFlux, mahjongTable, meldAt, phaseAt, poseFixture, roundAt, seatedPose, visibleBones,
  type FixtureDef, type FixtureId, type FixtureRig,
} from '../src/voxel/interactableProps';

const ALL = FIXTURES as unknown as readonly FixtureDef<unknown>[];
const ids = ALL.map((f) => f.id);
const MESHED = ALL.flatMap((f) => f.bones.filter((b) => b.sculpt).map((b): [string, BoneDef] => [`${f.id}/${b.id}`, b]));
const LOOKS = ALL.flatMap((f) => f.looks.map((look): [string, FixtureDef<unknown>, unknown] => [`${f.id} ${JSON.stringify(look)}`, f, look]));
const TIMES = [0, 0.37, 1.9, 1e6 + 0.13];

const rigOf = (id: string): FixtureRig<unknown> => buildFixture(id as FixtureId) as unknown as FixtureRig<unknown>;
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));

/** World centres of a bone's cells. */
function cellsOf(bone: BoneDef, node: THREE.Object3D): THREE.Vector3[] {
  const s = sculptBone(bone);
  if (!s) return [];
  const shift = bone.shift ?? [0, 0, 0], scale = bone.scale ?? [1, 1, 1], out: THREE.Vector3[] = [];
  const half = [s.oddX ? 0 : 0.5, s.oddY ? 0 : 0.5, s.oddZ ? 0 : 0.5];
  s.forEach((x, y, z) => out.push(new THREE.Vector3(...[x, y, z].map((c, k) => (c + half[k] + shift[k]) * CELL * scale[k]) as [number, number, number]).applyMatrix4(node.matrixWorld)));
  return out;
}
function shownCells(rig: FixtureRig<unknown>): Map<string, THREE.Vector3[]> {
  rig.root.updateMatrixWorld(true);
  return new Map(rig.fixture.bones.filter((b) => b.sculpt && rig.bones.get(b.id)!.visible).map((b) => [b.id, cellsOf(b, rig.bones.get(b.id)!)]));
}
/** Which cells hang, through touching cells, from those that `holds` accepts. Returns how many do not. */
function floating(points: readonly THREE.Vector3[], holds: (p: THREE.Vector3) => boolean, step = CELL * 1.8): number {
  const grid = new Map<string, number[]>(), at = (p: THREE.Vector3): number[] => p.toArray().map((c) => Math.floor(c / step));
  points.forEach((p, i) => { const k = at(p).join(); grid.set(k, [...(grid.get(k) ?? []), i]); });
  const seen = new Set<number>(), todo = points.flatMap((p, i) => (holds(p) ? [i] : []));
  todo.forEach((i) => seen.add(i));
  while (todo.length > 0) {
    const p = points[todo.pop()!], [x, y, z] = at(p);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const n of grid.get(`${x + i},${y + j},${z + k}`) ?? []) {
      if (!seen.has(n) && points[n].distanceTo(p) < step) { seen.add(n); todo.push(n); }
    }
  }
  return points.length - seen.size;
}

describe('catalog', () => {
  it('has the whole order', () => {
    expect(ids).toEqual(['brass_candelabra', 'wall_candle_sconce', 'pillar_wax_candle', 'ironbound_storage_chest', 'lacquer_wardrobe_chest', 'mahjong_table']);
    expect(CARGO_PROPS.map((p) => p.id)).toEqual(['display_market_crate', 'display_open_barrel', 'display_grain_sack']);
    expect(BURN_STAGES).toEqual(['tall', 'half', 'stub', 'unlit']);
    expect(CHEST_FILLS).toEqual(['empty', 'coin_hoard', 'silk_clothes', 'weapons']);
    expect(MAHJONG_CLIPS).toEqual(['draw_tile', 'ponder_chin', 'discard_flick', 'meld_push', 'hu_slam_celebrate']);
    expect(MAHJONG_PHASES).toEqual(['start', 'mid', 'endgame']);
    expect(() => getFixture('disco_ball' as FixtureId)).toThrow(/disco_ball/);
  });

  it('clashes with nothing already in the town catalog', () => {
    const taken = new Set(PROPS.flatMap((p) => [p.id, p.name]));
    for (const p of CARGO_PROPS) expect(taken.has(p.id) || taken.has(p.name), p.id).toBe(false);
  });

  it.each(ALL.map((f) => [f.id, f] as const))('%s: bones, sockets and lights resolve', (_id, def) => {
    const seen = new Set<string>();
    for (const b of def.bones) {
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      seen.add(b.id);
    }
    const sockets = new Set(def.sockets.map((s) => s.id));
    expect(sockets.size).toBe(def.sockets.length);
    for (const s of def.sockets) if (s.bone !== undefined) expect(seen.has(s.bone), s.id).toBe(true);
    for (const l of def.lights ?? []) expect(sockets.has(l.socket)).toBe(true);
  });

  it('keeps everything but rig.ts free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/interactableProps/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(9);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material|entities|props)['"]|\bdocument\b|\bwindow\b|Math\.random|\bDate\b|performance\./);
    }
  });
});

describe('fixture geometry', () => {
  it.each(MESHED)('%s is finite, closed and rebuilds identically', (_name, bone) => {
    const m = cachedMesh(bone)!;
    for (const key of ['positions', 'normals', 'colors', 'emissive'] as const) expect(firstBad(m[key]), key).toBe(-1);
    // Divergence theorem: the volume only matches the filled cells if no face is missing or flipped.
    const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
    let volume = 0;
    for (let i = 0; i < m.indices.length; i += 3) volume += a.fromArray(m.positions, m.indices[i] * 3).dot(b.fromArray(m.positions, m.indices[i + 1] * 3).cross(c.fromArray(m.positions, m.indices[i + 2] * 3))) / 6;
    const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
    expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled).toBeCloseTo(1, 3);
    expect(meshBone(bone)).toEqual(m);
  });

  it.each(LOOKS)('%s has no floating cells', (_name, def, look) => {
    const rig = rigOf(def.id).show(0, look), points = [...shownCells(rig).values()].flat();
    const held = def.mount === 'wall' ? (p: THREE.Vector3) => p.z > -CELL : (p: THREE.Vector3) => p.y < CELL;
    expect(floating(points, held)).toBe(0);
    // Nothing sinks into the floor or the wall.
    for (const p of points) expect(def.mount === 'wall' ? -p.z : p.y).toBeGreaterThan(0);
  });

  it.each(LOOKS)('%s stays inside its triangle and glow budgets', (_name, def, look) => {
    const tris = fixtureTriangles(def, look);
    expect(tris).toBeGreaterThan(100);
    expect(tris).toBeLessThanOrEqual(def.budget);
    expect(rigOf(def.id).show(0, look).triangles).toBe(tris);
    expect(glowFlux(def, look)).toBeLessThanOrEqual(def.glowBudget);
  });

  it('keeps the budgets themselves modest', () => {
    for (const c of CANDLES) {
      expect(c.budget).toBeLessThanOrEqual(2000);
      // The brightest fixture is a fifth of one lantern block (6 faces at 1.4).
      expect(c.glowBudget).toBeLessThanOrEqual(8.4 / 5);
    }
    for (const c of CHESTS) { expect(c.budget).toBeLessThanOrEqual(4200); expect(c.glowBudget).toBe(0); }
    expect(mahjongTable.budget).toBeLessThanOrEqual(6000);
    expect(mahjongTable.glowBudget).toBe(0);
  });

  it.each(LOOKS)('%s is a pure function of time and state', (_name, def, look) => {
    for (const t of TIMES) {
      const a = poseFixture(def, t, look);
      expect(firstBad(a)).toBe(-1);
      poseFixture(def, t + 5, look);
      expect(poseFixture(def, t, look)).toEqual(a);
    }
  });
});

describe('candles', () => {
  it.each(CANDLES.map((c) => [c.id, c] as const))('%s burns down and goes out', (_id, def) => {
    const top = BURN_STAGES.map((burn) => Math.max(...[...shownCells(rigOf(def.id).show(0, { burn }))].filter(([b]) => b.startsWith('wax')).flatMap(([, c]) => c.map((p) => p.y))));
    expect(top[0]).toBeGreaterThan(top[1]);
    expect(top[1]).toBeGreaterThan(top[2]);
    expect(top[2]).toBeGreaterThanOrEqual(top[3]);
    for (const burn of BURN_STAGES) {
      const shown = visibleBones(def, { burn }).map((b) => b.id), lit = burn !== 'unlit';
      expect(shown.filter((b) => b.startsWith('wax_'))).toEqual([`wax_${burn}`]);
      expect(shown.some((b) => b.startsWith('flame'))).toBe(lit);
      expect(glowFlux(def, { burn }) > 0).toBe(lit);
      expect(def.light!(0.3, { burn }) > 0).toBe(lit);
    }
  });

  it.each(CANDLES.map((c) => [c.id, c] as const))('%s: flames sit on their wicks and only flicker gently', (_id, def) => {
    for (const burn of ['tall', 'half', 'stub'] as const) {
      const rig = rigOf(def.id), flames = def.bones.filter((b) => b.id.startsWith('flame')), low = flames.map(() => Infinity), high = flames.map(() => -Infinity);
      for (let t = 0; t < 12; t += 0.11) {
        rig.show(t, { burn });
        flames.forEach((f, i) => {
          const n = rig.bones.get(f.id)!;
          low[i] = Math.min(low[i], n.position.y); high[i] = Math.max(high[i], n.position.y);
          expect(Math.abs(n.rotation.x) + Math.abs(n.rotation.z)).toBeLessThan(0.25);
        });
      }
      rig.show(0, { burn });
      const wax = [...shownCells(rig)].find(([b]) => b.startsWith('wax'))![1];
      flames.forEach((f, i) => {
        expect(high[i] - low[i]).toBeGreaterThan(0.004);
        expect(high[i] - low[i]).toBeLessThan(CELL / 2);
        const under = wax.filter((p) => Math.hypot(p.x - f.at[0], p.z - f.at[2]) < CELL).map((p) => p.y + CELL / 2);
        expect(Math.abs(Math.max(...under) - low[i]), `${f.id} ${burn}`).toBeLessThan(CELL / 2);
      });
    }
  });

  it('maps a share of wax to a stage, and dims the real light with it', () => {
    expect([1, 0.7, 0.5, 0.2, 0].map(burnStage)).toEqual(['tall', 'tall', 'half', 'stub', 'unlit']);
    const rig = buildFixture('pillar_wax_candle', { lights: true }), lamp = rig.sockets.get('light')!.children[0] as THREE.PointLight;
    const at = BURN_STAGES.map((burn) => rig.show(0, { burn }) && lamp.intensity);
    expect(at[0]).toBeGreaterThan(at[2]);
    expect(at[3]).toBe(0);
  });
});

describe('chests', () => {
  const cases = CHESTS.map((c) => [c.id, c] as const);

  it.each(cases)('%s: the lid swings up and back on its hinge', (id) => {
    const rig = rigOf(id);
    let last = -1;
    for (const open of [0, 0.25, 0.5, 0.75, 1]) {
      const lid = rig.show(0, { open, fill: 'empty' }).bones.get('lid')!;
      expect(lid.rotation.x).toBeGreaterThan(last);
      last = lid.rotation.x;
    }
    // Past upright, so that it stays open by itself, and clear of whatever is behind by the stated margin.
    expect(last).toBeGreaterThan(Math.PI / 2);
    const cells = shownCells(rig), back = Math.max(...cells.get('body')!.map((p) => p.z)), lidBack = Math.max(...cells.get('lid')!.map((p) => p.z));
    expect(lidBack - back).toBeLessThan(CHEST_CLEARANCE);
    // Out-of-range input is clamped.
    expect(rig.show(0, { open: 7, fill: 'empty' }).bones.get('lid')!.rotation.x).toBe(last);
  });

  it.each(cases)('%s: neither the lid nor the contents ever pass through the box', (id) => {
    const rig = rigOf(id), key = (p: THREE.Vector3): string => p.toArray().map((c) => Math.round(c / CELL - 0.5)).join();
    for (const fill of CHEST_FILLS) {
      rig.show(0, { open: 1e-9, fill });
      const cells = shownCells(rig), solid = new Set([...cells.get('body')!, ...cells.get('lid')!].map(key));
      expect(solid.size).toBe(cells.get('body')!.length + cells.get('lid')!.length);
      for (const p of cells.get(`fill_${fill}`) ?? []) expect(solid.has(key(p)), `${fill} ${key(p)}`).toBe(false);
    }
    rig.show(0, { open: 0, fill: 'empty' });
    const box = new Set(shownCells(rig).get('body')!.map(key));
    for (let open = 0.05; open <= 1; open += 0.05) for (const p of shownCells(rig.show(0, { open, fill: 'empty' })).get('lid')!) expect(box.has(key(p)), `open ${open.toFixed(2)}`).toBe(false);
  });

  it.each(cases)('%s: shows one fill at a time, and none while shut', (_id, def) => {
    for (const fill of CHEST_FILLS) {
      const fills = (open: number): string[] => visibleBones(def, { open, fill }).map((b) => b.id).filter((b) => b.startsWith('fill_'));
      expect(fills(0)).toEqual([]);
      expect(fills(0.5)).toEqual(fill === 'empty' ? [] : [`fill_${fill}`]);
    }
  });
});

describe('stocked containers', () => {
  const STATES = CARGO_PROPS.flatMap((def) => CARGO_GOODS.map((good) => [`${def.id}:${good}`, def, good] as const));

  it.each(CARGO_PROPS.map((p) => [p.id, p] as const))('%s is a loose, unlit prop whose default is empty', (_id, def) => {
    expect(Object.keys(def.variants!)).toEqual([...CARGO_GOODS]);
    expect(def.movable).toBeDefined();
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    expect(buildGrid(def).cells).toEqual(buildGrid(def, 'empty').cells);
    // Restocking never changes the floor it takes up.
    for (const v of Object.values(def.variants!)) expect([v.dims.x, v.dims.z]).toEqual([def.dims.x, def.dims.z]);
  });

  it.each(STATES)('%s is sound', (_name, def, good) => {
    const grid = buildGrid(def, good), m = meshMicroGrid(grid), top = [0, 0, 0];
    expect(buildGrid(def, good).cells).toEqual(grid.cells);
    m.positions.forEach((v, i) => { top[i % 3] = Math.max(top[i % 3], v); });
    expect(top).toEqual([grid.dims.x * MICRO, grid.dims.y * MICRO, grid.dims.z * MICRO]);
    expect(m.quadCount * 2).toBeLessThanOrEqual(450);
    expect(grid.glow.every((g) => g === 0)).toBe(true);
    // Every cell hangs together from the floor by faces or edges.
    const left = new Set<string>(), todo: number[][] = [];
    grid.forEach((x, y, z) => { if (y === 0) todo.push([x, y, z]); else left.add(`${x},${y},${z}`); });
    while (todo.length > 0) {
      const [x, y, z] = todo.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2 && left.delete(`${x + i},${y + j},${z + k}`)) todo.push([x + i, y + j, z + k]);
    }
    expect([...left]).toEqual([]);
  });

  it.each(CARGO_PROPS.map((p) => [p.id, p] as const))('%s looks different from above with every cargo', (_id, def) => {
    const seen = CARGO_GOODS.map((good) => {
      const g = buildGrid(def, good), out: number[] = [];
      for (let z = 0; z < g.dims.z; z++) for (let x = 0; x < g.dims.x; x++) for (let y = g.dims.y - 1; y >= 0; y--) if (g.has(x, y, z)) { out.push(g.facePaint.get(g.index(x, y, z) * 6 + 2) ?? g.cells[g.index(x, y, z)]); break; }
      return out;
    });
    for (let a = 0; a < seen.length; a++) for (let b = a + 1; b < seen.length; b++) expect(seen[a].filter((c, i) => c !== seen[b][i]).length, `${CARGO_GOODS[a]} / ${CARGO_GOODS[b]}`).toBeGreaterThanOrEqual(7);
  });
});

describe('the Mahjong round', () => {
  it('accounts for all 144 tiles in every phase, and hands are always thirteen with their sets', () => {
    let wall = Infinity;
    for (const phase of MAHJONG_PHASES) {
      const sides = ROUND_TILES[phase], sum = (k: 'wall' | 'hand' | 'melds' | 'discards'): number => sides.reduce((n, s) => n + s[k], 0);
      expect(sum('wall') + sum('hand') + 3 * sum('melds') + sum('discards')).toBe(TILES_IN_SET);
      for (const s of sides) { expect(s.hand + 3 * s.melds).toBe(13); expect(s.discards).toBeLessThan(18); }
      expect(sum('wall')).toBeLessThan(wall);
      wall = sum('wall');
      // The sculpts hold what the numbers say: every tile is two cells.
      SEATS.forEach((i) => {
        const filled = (kind: string): number => { const b = mahjongTable.bones.find((d) => d.id === `${kind}${i}_${phase}`); return b ? sculptBone(b)!.filled / 2 : 0; };
        expect([filled('wall'), filled('hand'), filled('melds'), filled('discards')]).toEqual([sides[i].wall, sides[i].hand, 3 * sides[i].melds, sides[i].discards]);
      });
    }
    expect([0, 0.5, 1].map(phaseAt)).toEqual(['start', 'mid', 'endgame']);
  });

  it.each(MAHJONG_PHASES)('%s: no two things on the table share a cell', (phase) => {
    const cells = shownCells(rigOf('mahjong_table').show(0, { phase })), seen = new Map<string, string>();
    for (const [bone, points] of cells) if (!bone.startsWith('die')) for (const p of points) {
      const k = p.toArray().map((c) => Math.round(c / CELL - 0.5)).join();
      expect(seen.get(k), `${bone} at ${k}`).toBeUndefined();
      seen.set(k, bone);
    }
  });
});

describe('the players', () => {
  it('tiles they set down never land in another tile', () => {
    const ends = [['draw_tile', 2.5], ['discard_flick', 1.8], ['meld_push', 2.2], ['hu_slam_celebrate', 2.5]] as const;
    const table = new MahjongRig();
    SEATS.forEach((i) => table.seat(i, buildEntity('cultivator')));
    for (const phase of MAHJONG_PHASES) for (const [clip, at] of ends) {
      table.play(0, phase, SEATS.map(() => ({ clip, at })));
      const cells = [...shownCells(table as unknown as FixtureRig<unknown>)], rest = cells.filter(([b]) => /^(wall|hand|melds|discards|cup|body)/.test(b)).flatMap(([, p]) => p);
      const live = cells.filter(([b]) => /^(tile|set)\d/.test(b));
      expect(live.length).toBe(4);
      for (const [bone, points] of live) for (const p of points) expect(rest.some((q) => p.distanceTo(q) < CELL * 0.7), `${phase} ${clip} ${bone}`).toBe(false);
    }
  });

  const sample = (clip: (typeof MAHJONG_CLIPS)[number], n = 60): number[] => Array.from({ length: n + 1 }, (_, i) => (i / n) * CLIPS[clip].length);
  const near = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  it.each(MAHJONG_CLIPS)('%s starts and ends at rest and never jumps', (clip) => {
    const rest = seatedPose(0, { clip: 'ponder_chin', at: 0 }), flat = (p: typeof rest): number[] => [...p.lift, ...p.palmL, ...p.palmR, ...Object.values(p.joints).flat()];
    for (const at of [0, CLIPS[clip].length]) flat(seatedPose(0, { clip, at })).forEach((v, i) => expect(v).toBeCloseTo(flat(rest)[i], 6));
    let last = flat(seatedPose(0, { clip, at: 0 }));
    for (let at = 1 / 60; at <= CLIPS[clip].length; at += 1 / 60) {
      const now = flat(seatedPose(0, { clip, at }));
      expect(firstBad(now)).toBe(-1);
      expect(Math.max(...now.map((v, i) => Math.abs(v - last[i]))), `at ${at.toFixed(2)}`).toBeLessThan(0.34);
      last = now;
    }
    // Looping wraps, holding does not.
    expect(seatedPose(0, { clip, at: CLIPS[clip].length + 0.5, loop: true })).toEqual(seatedPose(0, { clip, at: 0.5 }));
    expect(seatedPose(0, { clip, at: 99 })).toEqual(seatedPose(0, { clip, at: CLIPS[clip].length }));
  });

  it('hands go where the tiles are', () => {
    const draw = seatedPose(0, { clip: 'draw_tile', at: 0.85 });
    expect(near(draw.tile!.at, WALL_TILE)).toBeLessThan(CELL);
    for (const slot of [0, 8, 17]) expect(seatedPose(0, { clip: 'discard_flick', at: 1.6 }, { discard: slot, meld: 0 }).tile!.at).toEqual(discardAt(slot));
    for (const meld of [0, 1, 2]) for (const at of [0.7, 1, 1.2, 1.5]) {
      const p = seatedPose(0, { clip: 'meld_push', at }, { discard: 0, meld });
      if (at === 1.5) expect(near(p.tile!.at, meldAt(meld))).toBeLessThan(1e-6);
      expect(Math.abs(p.palmR[1] - p.tile!.at[1])).toBeLessThan(0.17);
      expect(Math.hypot(p.palmR[0] - p.tile!.at[0], p.palmR[2] - p.tile!.at[2]), `push at ${at}`).toBeLessThan(0.16);
    }
    const win = seatedPose(0, { clip: 'hu_slam_celebrate', at: 1.9 });
    expect(win.palmL[1]).toBeGreaterThan(1.45);
    expect(win.palmR[1]).toBeGreaterThan(1.45);
    expect(win.reveal).toBe(1);
  });

  it('a live tile moves smoothly while it is in play', () => {
    for (const clip of MAHJONG_CLIPS) {
      let last: Vec3 | null = null;
      for (let at = 0; at <= CLIPS[clip].length; at += 1 / 60) {
        const now: Vec3 | null = seatedPose(0, { clip, at }, { discard: 4, meld: 1 }).tile?.at ?? null;
        if (now && last) expect(near(now, last), `${clip} at ${at.toFixed(2)}`).toBeLessThan(0.26);
        if (now) expect(now[1]).toBeGreaterThan(FELT_Y);
        last = now;
      }
    }
  });

  it('the rig agrees with the arithmetic: palms, seat and feet are where the pose says', () => {
    const table = new MahjongRig(), people = SEATS.map(() => buildEntity('cultivator'));
    people.forEach((p, i) => table.seat(i, p));
    for (const clip of MAHJONG_CLIPS) for (const at of sample(clip, 12)) {
      table.play(3, 'mid', SEATS.map(() => ({ clip, at })));
      table.root.updateMatrixWorld(true);
      SEATS.forEach((i) => {
        const pose = seatedPose(3, { clip, at }, { discard: 0, meld: ROUND_TILES.mid[i].melds });
        const side = table.bones.get(`side${i}`)!, hand = (id: string): THREE.Vector3 => side.worldToLocal(people[i].sockets.get(id)!.getWorldPosition(new THREE.Vector3()));
        expect(hand('handR').distanceTo(new THREE.Vector3(...pose.palmR))).toBeLessThan(1e-4);
        expect(hand('handL').distanceTo(new THREE.Vector3(...pose.palmL))).toBeLessThan(1e-4);
      });
      const soles = lowest(people[0], ['legL', 'legR']);
      expect(soles, `${clip} ${at.toFixed(2)}`).toBeGreaterThan(-0.06);
      expect(soles).toBeLessThan(0.1);
    }
  });

  it.each(MAHJONG_CLIPS)('%s: nobody sinks into the table', (clip) => {
    const table = new MahjongRig(), one = buildEntity('cultivator'), half = HALF * CELL;
    table.seat(0, one);
    for (const at of sample(clip, 40)) {
      table.play(0, 'mid', [{ clip, at }]);
      table.root.updateMatrixWorld(true);
      let inside = 0, deepest = 0;
      one.def.bones.forEach((b, i) => {
        for (const p of cellsOf(b, one.nodes[i])) if (Math.abs(p.x) < half && Math.abs(p.z) < half && p.y < FELT_Y && p.y > FELT_Y - 2 * CELL) { inside++; deepest = Math.max(deepest, FELT_Y - p.y); }
      });
      expect(inside, `${clip} at ${at.toFixed(2)}, ${deepest.toFixed(3)} deep`).toBeLessThanOrEqual(6);
    }
  });

  it('an endless game gives every seat its turn, passes to the right, and has a winner', () => {
    const acted = new Set(MAHJONG_ROUND.map((b) => b.seat));
    expect([...acted].sort()).toEqual([0, 1, 2, 3]);
    expect(MAHJONG_ROUND.at(-1)!.clip).toBe('hu_slam_celebrate');
    let last = roundAt(0).seats.map((s, i) => seatedPose(0, s).palmR.concat(seatedPose(0, s).joints.head, i));
    for (let t = 1 / 30; t < ROUND_LENGTH * 2; t += 1 / 30) {
      const { active, seats } = roundAt(t);
      seats.forEach((s, i) => expect(s.clip === 'ponder_chin').toBe(i !== active));
      const now = seats.map((s, i) => seatedPose(0, s).palmR.concat(seatedPose(0, s).joints.head, i));
      now.forEach((v, i) => v.forEach((c, k) => expect(Math.abs(c - last[i][k]), `seat ${i} at ${t.toFixed(2)}`).toBeLessThan(0.62)));
      last = now;
    }
  });
});

function lowest(rig: EntityRig, bones: readonly string[]): number {
  return Math.min(...bones.flatMap((id) => cellsOf(rig.def.bones.find((b) => b.id === id)!, rig.bones.get(id)!).map((p) => p.y)));
}
