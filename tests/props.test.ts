/**
 * Micro-voxel props: the 24-piece catalog (plus doors, loose props and the school-dojo pack's two), the quarter-scale mesher, placement and shattering.
 */
import { describe, expect, it } from 'vitest';
import { PROPS, getProp } from '../src/voxel/props/catalog';
import { AO_CURVE, meshMicroGrid, srgbToLinear, type MicroMesh } from '../src/voxel/props/mesher';
import { hangingY, propBounds, propToWorld, rotatedFootprint, type PlacedProp, type PropRotation } from '../src/voxel/props/placement';
import { MICRO, MICRO_PER_VOXEL, MicroGrid, buildGrid, footprintOf, glow, type MicroPropDef } from '../src/voxel/props/schema';
import { shatterPropsInRadius, stepDebris } from '../src/voxel/props/shatter';

const IDS = [
  'carved_bed', 'privacy_screen', 'wooden_wardrobe', 'meditation_mat', 'bonsai_stand',
  'tea_table_set', 'tavern_banquet_table', 'wine_jar_rack', 'bakery_bread_rack', 'steaming_hearth_pot',
  'blacksmith_anvil', 'weapon_rack', 'alchemy_cauldron', 'scroll_bookshelf', 'training_dummy', 'spirit_crystal_cluster',
  'magistrate_desk', 'iron_jail_bars_panel', 'notice_board_prop', 'treasury_chest', 'imperial_throne',
  'hanging_paper_lantern', 'stone_garden_lantern', 'crate_and_barrel_stack',
];

/** Every prop in every state. */
const STATES = PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

function extent(m: MicroMesh): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  m.positions.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  return { min, max };
}

/** Signed volume enclosed by the triangles (divergence theorem). */
function volume(m: MicroMesh): number {
  const p = m.positions;
  let six = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    six += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return six / 6;
}

describe('prop catalog', () => {
  it('holds exactly the 24 designed props, the two doors the door field keeps its books with, the five loose props and the dojo pack\'s two', () => {
    const DOORS = ['swing_door', 'swing_door_tall'];
    const LOOSE = ['small_table', 'storage_barrel', 'wine_jar', 'wooden_crate', 'wooden_stool'];
    const DOJO = ['technique_stele', 'technique_workbench'];
    expect(PROPS.map((p) => p.id).sort()).toEqual([...IDS, ...DOORS, ...LOOSE, ...DOJO].sort());
    expect(PROPS.filter((p) => p.category === 'door').map((p) => p.id).sort()).toEqual(DOORS);
    expect(PROPS.filter((p) => p.category === 'loose').map((p) => p.id).sort()).toEqual(LOOSE);
    expect(new Set(PROPS.map((p) => p.name)).size).toBe(33);
    expect(() => getProp('ikea_shelf')).toThrow(/unknown prop/);
  });

  it.each(STATES)('$label builds deterministically and fills its declared dims', ({ def, variant }) => {
    const a = buildGrid(def, variant), b = buildGrid(def, variant);
    expect(a.cells).toEqual(b.cells);
    expect(a.glow).toEqual(b.glow);
    expect([...a.facePaint]).toEqual([...b.facePaint]);
    expect(meshMicroGrid(a)).toEqual(meshMicroGrid(b));
    expect(a.filled).toBeGreaterThan(20);
    // The model touches all six sides of its box: no hidden padding around it.
    const { min, max } = extent(meshMicroGrid(a));
    expect(min).toEqual([0, 0, 0]);
    expect(max).toEqual([a.dims.x * MICRO, a.dims.y * MICRO, a.dims.z * MICRO]);
  });

  it.each(STATES)('$label has valid quarter-scale geometry', ({ def, variant }) => {
    const grid = buildGrid(def, variant), m = meshMicroGrid(grid), verts = m.quadCount * 4;
    expect(m.quadCount).toBeGreaterThan(20);
    expect([m.positions.length, m.normals.length, m.colors.length, m.emissive.length, m.indices.length]).toEqual([verts * 3, verts * 3, verts * 3, verts, m.quadCount * 6]);
    // Every vertex sits on the 0.25 lattice.
    expect(m.positions.every((v) => Number.isInteger(v * MICRO_PER_VOXEL))).toBe(true);
    expect(m.colors.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(m.indices.every((i) => i < verts)).toBe(true);
    // A closed, outward-facing surface encloses exactly the volume of the filled cells.
    expect(volume(m)).toBeCloseTo(grid.filled * MICRO ** 3, 4);
  });

  it.each(PROPS.map((def) => ({ id: def.id, def })))('$id is furniture-sized and declares itself correctly', ({ def }) => {
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    // Nothing wider than a banquet table or taller than the dragon throne.
    expect(Math.max(def.dims.x, def.dims.z) * MICRO).toBeLessThanOrEqual(4);
    // (A door is as tall as its doorway: 4 voxels, or 5 for a hall's.)
    expect(def.dims.y * MICRO).toBeLessThanOrEqual(def.category === 'door' ? 5 : 4);
    expect(buildGrid(def).glow.some((v) => v > 0)).toBe(def.emissive === true);
    // Rich enough to read as an object, not a lump.
    const grid = buildGrid(def), colors = new Set([...grid.cells, ...grid.facePaint.values()]);
    colors.delete(-1);
    expect(colors.size).toBeGreaterThanOrEqual(4);
  });

  it('honours the two sizes fixed by the design', () => {
    expect(getProp('carved_bed').dims).toEqual({ x: 8, y: 5, z: 5 });
    expect(getProp('iron_jail_bars_panel').dims).toEqual({ x: 4, y: 12, z: 1 });
  });

  it('keeps the tall furniture in proportion to a 1.8-voxel cultivator', () => {
    // Footprints are what the furnishing places by; only the heights were trimmed (12, 12 and 13 before).
    expect(getProp('notice_board_prop').dims).toEqual({ x: 13, y: 10, z: 5 });
    expect(getProp('wooden_wardrobe').dims).toEqual({ x: 9, y: 10, z: 5 });
    expect(getProp('weapon_rack').dims).toEqual({ x: 14, y: 11, z: 3 });
    // The board's paper sits where a standing reader looks; the rack's posts stop at the chest.
    const board = buildGrid(getProp('notice_board_prop')), sheets: number[] = [];
    for (const key of board.facePaint.keys()) if (key % 6 === 4) sheets.push(Math.floor(Math.floor(key / 6) / (board.dims.x * board.dims.z)));
    expect(Math.min(...sheets) * MICRO).toBe(0.5);
    expect((Math.max(...sheets) + 1) * MICRO).toBe(1.75);
    const rack = buildGrid(getProp('weapon_rack'));
    let post = 0;
    while (rack.has(0, post, 1)) post++;
    expect(post * MICRO).toBe(1.5);
  });

  it.each(STATES)('$label has no floating solid pieces', ({ def, variant }) => {
    const grid = buildGrid(def, variant), seen = new Set<number>(), stack: [number, number, number][] = [];
    const { x: dx, y: dy, z: dz } = grid.dims;
    // Start from what holds the prop up: the floor, or the ceiling hook. Touching by an edge counts.
    const anchor = def.mount === 'ceiling' ? dy - 1 : 0;
    for (let x = 0; x < dx; x++) for (let z = 0; z < dz; z++) if (grid.has(x, anchor, z)) {
      seen.add(grid.index(x, anchor, z));
      stack.push([x, anchor, z]);
    }
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        if (Math.abs(i) + Math.abs(j) + Math.abs(k) > 2 || !grid.has(x + i, y + j, z + k)) continue;
        const n = grid.index(x + i, y + j, z + k);
        if (!seen.has(n)) {
          seen.add(n);
          stack.push([x + i, y + j, z + k]);
        }
      }
    }
    expect(seen.size).toBe(grid.filled);
  });
});

describe('micro mesher', () => {
  const RED = 0xff0000, BLUE = 0x0000ff;

  it('meshes one cell as a quarter-unit cube', () => {
    const m = meshMicroGrid(new MicroGrid({ x: 1, y: 1, z: 1 }).set(0, 0, 0, RED));
    expect(m.quadCount).toBe(6);
    expect(extent(m)).toEqual({ min: [0, 0, 0], max: [0.25, 0.25, 0.25] });
  });

  it('culls the faces between touching cells', () => {
    expect(meshMicroGrid(new MicroGrid({ x: 2, y: 1, z: 1 }).box(0, 0, 0, 1, 0, 0, RED)).quadCount).toBe(10);
    expect(meshMicroGrid(new MicroGrid({ x: 3, y: 3, z: 3 }).box(0, 0, 0, 2, 2, 2, RED)).quadCount).toBe(54);
  });

  it('winds every triangle towards its normal', () => {
    const m = meshMicroGrid(buildGrid(getProp('bonsai_stand'))), p = m.positions;
    for (let i = 0; i < m.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => m.indices[i + k] * 3);
      const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(n[0] * m.normals[a] + n[1] * m.normals[a + 1] + n[2] * m.normals[a + 2]).toBeGreaterThan(0);
    }
  });

  it('darkens corners that are tucked in, and only those', () => {
    const grid = new MicroGrid({ x: 2, y: 2, z: 1 }).box(0, 0, 0, 1, 0, 0, RED).set(1, 1, 0, RED);
    const m = meshMicroGrid(grid, { jitter: 0, grounded: false });
    // Top face of the lower-left cell: the two corners against the step are occluded.
    const reds: Record<string, number> = {};
    for (let v = 0; v < m.positions.length / 3; v++) {
      if (m.normals[v * 3 + 1] === 1 && m.positions[v * 3 + 1] === 0.25) reds[`${m.positions[v * 3]},${m.positions[v * 3 + 2]}`] = m.colors[v * 3];
    }
    expect(reds['0,0']).toBeCloseTo(1);
    expect(reds['0.25,0']).toBeCloseTo(AO_CURVE[2]);
    expect(reds['0.25,0.25']).toBeCloseTo(AO_CURVE[2]);
  });

  it('keeps glowing cells bright and spills a little light on their neighbours', () => {
    const grid = new MicroGrid({ x: 2, y: 1, z: 1 }).set(0, 0, 0, glow(BLUE, 1.5)).set(1, 0, 0, RED);
    const m = meshMicroGrid(grid, { jitter: 0 });
    const own = [...m.emissive].filter((_, v) => m.colors[v * 3 + 2] > 0);
    expect(own.every((e) => e === 1.5)).toBe(true);
    const beside = new MicroGrid({ x: 2, y: 2, z: 1 }).box(0, 0, 0, 1, 0, 0, RED).set(1, 1, 0, glow(BLUE, 1.5));
    const lit = meshMicroGrid(beside).emissive.filter((e) => e > 0 && e < 1.5);
    expect(lit.length).toBeGreaterThan(0);
  });

  it('paints single faces without adding geometry', () => {
    const grid = new MicroGrid({ x: 1, y: 1, z: 1 }).set(0, 0, 0, RED).face(0, 0, 0, '+z', 0x00ff00);
    const m = meshMicroGrid(grid, { jitter: 0, grounded: false });
    expect(m.quadCount).toBe(6);
    for (let v = 0; v < 24; v++) {
      const front = m.normals[v * 3 + 2] === 1;
      expect([m.colors[v * 3], m.colors[v * 3 + 1]]).toEqual(front ? [0, 1] : [1, 0]);
    }
    expect(srgbToLinear(1)).toBeCloseTo(1);
  });

  it('refuses to draw outside the grid', () => {
    const grid = new MicroGrid({ x: 2, y: 2, z: 2 });
    expect(() => grid.set(2, 0, 0, RED)).toThrow(/outside/);
    expect(() => grid.face(0, 0, 0, '+y', RED)).toThrow(/empty/);
    expect(() => grid.plan(0, 0, 0, ['q'], {})).toThrow(/no paint/);
  });
});

describe('placement', () => {
  it('keeps every rotated prop inside its voxel footprint', () => {
    for (const def of PROPS) for (const rot of [0, 1, 2, 3] as PropRotation[]) {
      const p: PlacedProp = { propId: def.id, x: 10, y: 5, z: 20, rot };
      const { min, max } = propBounds(def, p), { w, d } = rotatedFootprint(def, rot);
      expect(min.x).toBeGreaterThanOrEqual(10);
      expect(max.x).toBeLessThanOrEqual(10 + w);
      expect(min.z).toBeGreaterThanOrEqual(20);
      expect(max.z).toBeLessThanOrEqual(20 + d);
      expect(max.y - min.y).toBe(def.dims.y * 0.25);
    }
  });

  it('turns clockwise seen from above, like the town prefabs', () => {
    const def = getProp('carved_bed'), at = (rot: PropRotation) => propToWorld(def, { propId: def.id, x: 0, y: 0, z: 0, rot }, 0, 0, 2.5);
    // The headboard starts at the west end; a quarter turn sends it north.
    expect(at(0)).toEqual({ x: 0, y: 0, z: 1 });
    expect(at(1).x).toBeCloseTo(1);
    expect(at(1).z).toBeCloseTo(0);
    expect(at(2).x).toBeCloseTo(2);
    expect(at(3).z).toBeCloseTo(2);
  });

  it('hangs ceiling props by their top', () => {
    const def = getProp('hanging_paper_lantern');
    expect(hangingY(def, 6) + def.dims.y * 0.25).toBe(6);
  });
});

describe('shatterPropsInRadius', () => {
  const room: PlacedProp[] = [
    { propId: 'carved_bed', x: 0, y: 1, z: 0 },
    { propId: 'tea_table_set', x: 3, y: 1, z: 0, rot: 1 },
    { propId: 'imperial_throne', x: 30, y: 1, z: 30 },
  ];

  it('removes props in the blast, spares the rest and leaves the input alone', () => {
    const before = structuredClone(room);
    const r = shatterPropsInRadius(room, { x: 2.5, y: 1.5, z: 1 }, 2);
    expect(r.destroyed.map((p) => p.propId)).toEqual(['carved_bed', 'tea_table_set']);
    expect(r.remaining).toEqual([room[2]]);
    expect(r.remaining[0]).toBe(room[2]);
    expect(room).toEqual(before);
  });

  it('throws coloured quarter-size pieces away from the blast', () => {
    const center = { x: 1, y: 1.2, z: 3 };
    const { debris } = shatterPropsInRadius([room[0]], center, 3);
    expect(debris.length).toBeGreaterThan(20);
    expect(debris.length).toBeLessThanOrEqual(56);
    const palette = new Set(buildGrid(getProp('carved_bed')).cells);
    expect(new Set(debris.map((d) => d.color)).size).toBeGreaterThanOrEqual(4);
    const box = propBounds(getProp('carved_bed'), room[0]);
    for (const d of debris) {
      expect(d.size).toBe(0.25);
      expect(palette.has(d.color)).toBe(true);
      expect(d.position.x).toBeGreaterThan(box.min.x);
      expect(d.position.x).toBeLessThan(box.max.x);
      expect(d.life).toBeGreaterThan(1);
      expect(Object.values(d.velocity).every(Number.isFinite)).toBe(true);
    }
    // On average the pieces fly up and away from the centre (which is in front, at +z).
    const mean = (f: (d: (typeof debris)[number]) => number): number => debris.reduce((s, d) => s + f(d), 0) / debris.length;
    expect(mean((d) => d.velocity.z)).toBeLessThan(-2);
    expect(mean((d) => d.velocity.y)).toBeGreaterThan(1);
  });

  it('is deterministic and respects the piece limit', () => {
    const c = { x: 1, y: 1.2, z: 1 };
    expect(shatterPropsInRadius(room, c, 2)).toEqual(shatterPropsInRadius(room, c, 2));
    expect(shatterPropsInRadius([room[0]], c, 2, { maxPiecesPerProp: 10 }).debris).toHaveLength(10);
  });

  it('tests the actual sub-voxels, not just the bounding box', () => {
    // Under the banquet table, between the stools: inside the box but touching nothing.
    const table: PlacedProp = { propId: 'tavern_banquet_table', x: 0, y: 0, z: 0 };
    const gap = propToWorld(getProp(table.propId), table, 4.5, 1.2, 1);
    expect(shatterPropsInRadius([table], gap, 0.2).destroyed).toHaveLength(0);
    expect(shatterPropsInRadius([table], gap, 0.6).destroyed).toHaveLength(1);
  });

  it('shatters every prop in the catalog, in every state', () => {
    for (const { def, variant } of STATES) {
      const p: PlacedProp = { propId: def.id, x: 0, y: 0, z: 0, variant };
      expect(shatterPropsInRadius([p], { x: 0.5, y: 0.5, z: 0.5 }, 4).debris.length).toBeGreaterThanOrEqual(20);
    }
  });

  it('ignores a dud', () => {
    for (const radius of [0, -1, NaN, Infinity]) expect(shatterPropsInRadius(room, { x: 0, y: 0, z: 0 }, radius)).toEqual({ remaining: room, destroyed: [], debris: [] });
  });

  it('pieces fall, bounce, come to rest on the floor and expire', () => {
    const { debris } = shatterPropsInRadius([room[0]], { x: 1, y: 1.2, z: 1 }, 2);
    const solid = (_x: number, y: number): boolean => y < 1;
    for (let t = 0; t < 2; t += 1 / 60) for (const d of debris) expect(stepDebris(d, 1 / 60, solid)).toBe(true);
    for (const d of debris) {
      expect(d.position.y).toBeGreaterThanOrEqual(1);
      expect(d.position.y).toBeLessThan(1.6);
    }
    expect(debris.every((d) => !stepDebris(d, 5, solid))).toBe(true);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob('../src/voxel/props/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const files = Object.entries(RAW).filter(([path]) => !/\/props\/(renderer|index|DynamicProps)\.ts$/.test(path));

  it('scans the engine and the whole catalog', () => {
    const names = files.map(([path]) => path.split('/').pop());
    expect(names).toEqual(expect.arrayContaining(['schema.ts', 'mesher.ts', 'shatter.ts', 'placement.ts', 'palette.ts', 'craft.ts']));
  });

  it.each(files)('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    expect(code).not.toMatch(/from\s+['"][^'"]*renderer['"]|from\s+['"]\.\.?['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });

  // The durability tier: what is left of each block, how damage reaches it, and which cracks are drawn.
  const DURABILITY = Object.entries(
    import.meta.glob(['../src/voxel/{hardness,Durability,blast}.ts', '../src/voxel/cracks/{pick,atlas}.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
  );

  it('scans the durability core', () => {
    expect(DURABILITY.map(([path]) => path.split('/').pop()).sort()).toEqual(['Durability.ts', 'atlas.ts', 'blast.ts', 'hardness.ts', 'pick.ts']);
  });

  it.each(DURABILITY)('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    expect(code).not.toMatch(/from\s+['"][^'"]*(renderer|Effects|Environment|ChunkRenderer|ChunkMaterial)['"]|from\s+['"]\.\.?['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
