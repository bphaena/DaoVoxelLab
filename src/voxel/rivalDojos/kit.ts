/** What both compounds are drawn with: signs, posts, plants, water, and the final bake. Pure logic. */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, hash, measureCost, type Paint } from '../prefabs/builder';
import { socket, type GridCell, type LocalCell } from '../prefabs/schema';
import { AXIS, DOJO_D, DOJO_FOOTPRINT, DOJO_W, LAND, type DojoBlueprint } from './schema';

export const cell = (x: number, y: number, z: number): LocalCell => ({ x, y, z });

/** Evaluate a paint at one voxel. */
export const at = (p: Paint, x: number, y: number, z: number): GridCell => (typeof p === 'function' ? p(x, y, z) : p);

/** `set` that ignores cells outside the plot and cells something already stands in. */
export function grow1(b: BlueprintBuilder, x: number, y: number, z: number, paint: Paint): void {
  if (b.grid.inside(x, y, z) && !b.grid.isBlock(x, y, z)) b.set(x, y, z, paint);
}

/** A picture laid on a plane: rows run top to bottom, characters pick a paint, '.' leaves the cell alone. */
export function picture(rows: readonly string[], key: Readonly<Record<string, Paint>>, put: (column: number, row: number, paint: Paint) => void): void {
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') put(c, r, key[ch]); }));
}

/** 3 x 3 inlaid pad around a feet cell: a dark frame line, a pale field, one marked stone in the middle. */
export function pad(b: BlueprintBuilder, feet: LocalCell, frame: B, field: B, mark: B): void {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    b.set(feet.x + dx, feet.y - 1, feet.z + dz, dx === 0 && dz === 0 ? mark : dx !== 0 && dz !== 0 ? frame : field);
  }
}

/** Fire bowl: a stone post of `tall` blocks, a cross of iron, one live coal on it. */
export function brazier(b: BlueprintBuilder, x: number, y: number, z: number, tall: number, post: Paint): void {
  b.column(x, z, y, y + tall - 1, post);
  for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) b.set(x + dx, y + tall, z + dz, B.IronBlock);
  b.set(x, y + tall + 1, z, B.OvenGlow);
}

/** One bamboo cane: bare to above head height, then thin sprays that turn round the stem. */
export function cane(b: BlueprintBuilder, x: number, y: number, z: number, tall: number): void {
  for (let k = 0; k < tall; k++) grow1(b, x, y + k, z, B.Bamboo);
  const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const, turn = Math.floor(hash(x, 1, z, 31) * 4);
  for (let k = Math.max(5, Math.floor(tall * 0.5)); k < tall; k++) {
    const full = k >= tall - 2;
    for (let i = 0; i < 4; i++) {
      if (!full && (i + k + turn) % 4 > 1) continue;
      if (hash(x + i, k, z, 34) < 0.25) continue;
      const [dx, dz] = DIR[i];
      grow1(b, x + dx, y + k, z + dz, B.BambooLeaves);
      if (k < tall - 1 && hash(x + i, k, z, 32) < 0.3) grow1(b, x + dx * 2, y + k, z + dz * 2, B.BambooLeaves);
    }
  }
  grow1(b, x, y + tall, z, B.BambooLeaves);
}

/** Flat-bottomed cushion of leaves, domed on top. */
export function cushion(b: BlueprintBuilder, x: number, y: number, z: number, r: number, h: number, leaf: B): void {
  for (let dy = 0; dy < h; dy++)
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++)
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const reach = r * Math.sqrt(1 - (dy / h) ** 2) + hash(x + dx, y + dy, z + dz, 33) * 0.6 - 0.3;
        if (Math.hypot(dx, dz) <= reach) grow1(b, x + dx, y + dy, z + dz, leaf);
      }
}

/** Every block that does not hang together, face to face, down to the floor layer. */
export function floating(b: BlueprintBuilder): string[] {
  const g = b.grid, seen = new Uint8Array(g.cells.length), stack: number[] = [];
  const visit = (x: number, y: number, z: number): void => {
    if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
    seen[g.index(x, y, z)] = 1;
    stack.push(x, y, z);
  };
  for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    visit(x + 1, y, z); visit(x - 1, y, z);
    visit(x, y + 1, z); visit(x, y - 1, z);
    visit(x, y, z + 1); visit(x, y, z - 1);
  }
  const loose: string[] = [];
  g.forEach((x, y, z) => { if (g.isBlock(x, y, z) && !seen[g.index(x, y, z)]) loose.push(`${x},${y},${z}`); });
  return loose;
}

/** The three steps from the land up to the yard, and the cheeks either side of them. */
export function gateSteps(b: BlueprintBuilder, half: number, tread: Paint, cheek: Paint): void {
  for (const [z, h] of [[DOJO_D - 1, LAND], [DOJO_D - 2, LAND + 1], [DOJO_D - 3, LAND + 2]] as const) {
    b.fill(AXIS - half, 0, z, AXIS + half, h, z, tread);
    for (const x of [AXIS - half - 1, AXIS + half + 1]) b.column(x, z, 0, h + 1, cheek);
  }
}

/** Posts along the edge of `r` at the given places, each on a stone foot. */
export function posts(b: BlueprintBuilder, cells: readonly (readonly [number, number])[], y0: number, y1: number, shaft: Paint, foot: Paint): void {
  for (const [x, z] of cells) {
    b.column(x, z, y0, y1, shaft);
    b.set(x, y0, z, foot);
  }
}

export type DojoSpec = Pick<DojoBlueprint, 'id' | 'name' | 'palette' | 'sparring' | 'hall' | 'anchors' | 'propPlacements'> & {
  height: number;
  build(b: BlueprintBuilder): void;
};

/** Draw the compound and read its bill of materials off the finished voxels. */
export function defineDojo(spec: DojoSpec): DojoBlueprint {
  const { height, build, ...rest } = spec;
  const b = new BlueprintBuilder(DOJO_W, height, DOJO_D);
  build(b);
  const loose = floating(b);
  if (loose.length) throw new Error(`${spec.id}: ${loose.length} floating blocks, the first at ${loose.slice(0, 12).join(' ')}`);
  const a = spec.anchors;
  const named: [string, LocalCell][] = [
    ['gate', a.gateEntry], ['master', a.masterSpot], ['workbench', a.workbenchSpot], ['stele', a.steleSpot], ['meditation', a.meditationSpot], ['sparring', a.sparringCenter],
    ...a.discipleSpots.map((c, i): [string, LocalCell] => [`disciple ${i + 1}`, c]), ...a.dummySpots.map((c, i): [string, LocalCell] => [`dummy ${i + 1}`, c]),
  ];
  for (const [name, c] of named) b.spot(name, c.x, c.y, c.z);
  return {
    ...rest,
    footprint: DOJO_FOOTPRINT,
    dims: { x: DOJO_W, y: height, z: DOJO_D },
    placement: 'surface',
    category: 'sect',
    groundY: LAND,
    sockets: [socket('S', a.gateEntry.x, 'arch', a.gateEntry.y)],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
  };
}
