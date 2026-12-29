/**
 * ResourceNodes — the voxels of the village's renewable resources: wheat plots, trees and
 * iron veins. Pure (no three.js / DOM).
 *
 * Nodes are NOT prefabs: the sim owns their state (stage / remaining) and this class only
 * draws it into the voxel grid, so the repair hammer never "repairs" a harvested field.
 * It also watches the grid: when something other than this class destroys a node's voxels
 * (a rocket, a qi blast) the loss is queued for the sim via `drainDamage()`.
 */
import type { VillageLayout } from '../sim/layout';
import type { IPrefabRegistry } from '../types';
import type { VoxelWorld } from './VoxelWorld';
import { BlockId as B } from './blocks';
import { FEET, GROUND_Y, hash } from './TownGenerator';

export type NodeKind = 'plot' | 'tree' | 'vein';

export interface NodeDamage {
  kind: NodeKind;
  id: number;
  /** Voxels lost in this batch / voxels the node had before it. */
  lost: number;
  total: number;
  /** Tree: the trunk was cut through. */
  felled?: boolean;
}

/** 0 fallow (bare soil) · 1 sprouts · 2 green · 3 ripe. */
export type PlotStage = 0 | 1 | 2 | 3;
/** 0 stump · 1 sapling · 2 young · 3 grown. */
export type TreeStage = 0 | 1 | 2 | 3;

interface Cell {
  x: number;
  y: number;
  z: number;
  id: B;
}

interface PlotNode {
  id: number;
  /** Wheat cells (feet level) in harvest order: row by row, alternating direction. */
  cells: { x: number; z: number }[];
  stage: PlotStage;
  /** Leading cells already harvested (bare). */
  cleared: number;
  dirty: boolean;
}

interface TreeNode {
  id: number;
  species: 'pine' | 'bamboo';
  x: number;
  z: number;
  /** Feet y of the base. */
  y: number;
  shapes: Cell[][];
  stage: TreeStage;
}

interface VeinNode {
  id: number;
  cells: Cell[];
  shown: number;
}

const WHEAT: B[] = [B.Air, B.WheatSprout, B.WheatGreen, B.WheatRipe];
const isWheat = (id: number): boolean => id === B.WheatSprout || id === B.WheatGreen || id === B.WheatRipe;
const TREE_BLOCKS = new Set<number>([B.PineTrunk, B.PineLeaves, B.Bamboo, B.BambooLeaves, B.Sapling]);

function pineShape(x: number, y0: number, z: number, seed: number, stage: TreeStage): Cell[] {
  if (stage === 0) return [{ x, y: y0, z, id: B.PineTrunk }];
  if (stage === 1) return [{ x, y: y0, z, id: B.Sapling }];
  const out: Cell[] = [];
  const height = stage === 2 ? 4 : 8 + Math.floor(hash(x, z, seed) * 3);
  for (let y = 0; y < height; y++) out.push({ x, y: y0 + y, z, id: B.PineTrunk });
  const pads = stage === 2 ? 1 : 3;
  for (let p = 0; p < pads; p++) {
    const py = y0 + height - 1 - p * 2;
    const radius = stage === 2 ? 1.5 : 1.5 + p * 0.8;
    const ox = stage === 2 ? 0 : Math.round((hash(x + p, z, seed + 2) - 0.5) * 2.2);
    const oz = stage === 2 ? 0 : Math.round((hash(x, z + p, seed + 3) - 0.5) * 2.2);
    const ri = Math.ceil(radius);
    for (let dz = -ri; dz <= ri; dz++)
      for (let dx = -ri; dx <= ri; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > radius + 0.3 * (hash(x + dx, z + dz, seed + p) - 0.5)) continue;
        if (ox + dx === 0 && oz + dz === 0) continue; // the trunk
        out.push({ x: x + ox + dx, y: py, z: z + oz + dz, id: B.PineLeaves });
        if (d < radius - 1.2) out.push({ x: x + ox + dx, y: py + 1, z: z + oz + dz, id: B.PineLeaves });
      }
  }
  out.push({ x, y: y0 + height, z, id: B.PineLeaves });
  return out;
}

function bambooShape(x: number, y0: number, z: number, seed: number, stage: TreeStage): Cell[] {
  if (stage === 0) return [{ x, y: y0, z, id: B.Bamboo }];
  if (stage === 1) return [{ x, y: y0, z, id: B.Sapling }];
  const out: Cell[] = [];
  const stalks: [number, number][] = stage === 2 ? [[0, 0], [1, 1]] : [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  stalks.forEach(([dx, dz], i) => {
    const height = stage === 2 ? 3 + (i % 2) : 6 + Math.floor(hash(x + dx, z + dz, seed + i) * 4);
    for (let y = 0; y < height; y++) out.push({ x: x + dx, y: y0 + y, z: z + dz, id: B.Bamboo });
    out.push({ x: x + dx, y: y0 + height, z: z + dz, id: B.BambooLeaves });
    if (stage === 3) {
      const side = i % 2 === 0 ? 1 : -1;
      out.push({ x: x + dx + side, y: y0 + height - 1, z: z + dz, id: B.BambooLeaves });
      out.push({ x: x + dx, y: y0 + height - 2, z: z + dz - side, id: B.BambooLeaves });
    }
  });
  // Later entries never overwrite a stalk cell of an earlier one.
  const seen = new Set<string>();
  return out.filter((c) => {
    const k = `${c.x},${c.y},${c.z}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export class ResourceNodes {
  readonly plots: PlotNode[] = [];
  readonly trees: TreeNode[] = [];
  readonly veins: VeinNode[] = [];

  private writing = false;
  private damage: NodeDamage[] = [];
  /** cell index -> node reference (kind * 4096 + id), for the change listener. */
  private owner = new Map<number, number>();
  private unsubscribe: (() => void) | null = null;
  private sx: number;
  private sxz: number;

  constructor(
    private world: VoxelWorld,
    readonly layout: VillageLayout,
  ) {
    this.sx = world.sizeX;
    this.sxz = world.sizeX * world.sizeZ;

    for (const p of layout.plots) {
      const cells: { x: number; z: number }[] = [];
      for (let z = p.rect.z0, row = 0; z <= p.rect.z1; z++, row++) {
        if (row % 2 === 0) for (let x = p.rect.x0; x <= p.rect.x1; x++) cells.push({ x, z });
        else for (let x = p.rect.x1; x >= p.rect.x0; x--) cells.push({ x, z });
      }
      this.plots.push({ id: p.id, cells, stage: 0, cleared: 0, dirty: false });
    }
    for (const t of layout.trees) {
      const y = world.surfaceY(t.x, t.z);
      const shape = t.species === 'pine' ? pineShape : bambooShape;
      const shapes = [0, 1, 2, 3].map((s) => shape(t.x, y, t.z, t.seed, s as TreeStage));
      this.trees.push({ id: t.id, species: t.species, x: t.x, z: t.z, y, shapes, stage: 0 });
    }
    for (const v of layout.veins) {
      const cells: Cell[] = [];
      // Three rows up the face, four columns along it; a few cells stay plain rock.
      for (let dy = 0; dy < 3; dy++)
        for (let dz = 0; dz < 4; dz++) {
          const skip = hash(v.faceZ + dz, dy, 400 + v.id) < 0.22 && !(dy === 1 && (dz === 1 || dz === 2));
          if (!skip) cells.push({ x: v.faceX, y: FEET + dy, z: v.faceZ + dz, id: B.IronOre });
        }
      // Mine from the top row down so the face erodes like a real working.
      cells.sort((a, b) => a.y - b.y || hash(a.z, a.y, 401) - hash(b.z, b.y, 401));
      this.veins.push({ id: v.id, cells, shown: 0 });
    }
  }

  // ------------------------------------------------------------------ setup

  /**
   * First placement (world generation): wheat at staggered stages, every tree grown, every
   * vein full. Ore replaces cliff rock, so those cells are released from their ground tile.
   */
  build(prefabs: IPrefabRegistry): void {
    this.writing = true;
    for (const v of this.veins) {
      for (const c of v.cells) {
        prefabs.release(c.x, c.y, c.z);
        this.world.setBlock(c.x, c.y, c.z, B.IronOre);
        // Always back the ore with rock so a mined-out face is a notch, not a hole.
        if (this.world.getBlock(c.x + 1, c.y, c.z) === B.Air) this.world.setBlock(c.x + 1, c.y, c.z, B.Stone);
      }
      v.shown = v.cells.length;
    }
    this.writing = false;
    for (const p of this.plots) this.setPlot(p.id, ([3, 2, 1, 3, 2, 0] as PlotStage[])[p.id % 6]);
    for (const t of this.trees) this.setTree(t.id, 3);
    this.index();
  }

  private index(): void {
    this.owner.clear();
    const key = (x: number, y: number, z: number): number => x + z * this.sx + y * this.sxz;
    for (const p of this.plots)
      for (const c of p.cells) {
        this.owner.set(key(c.x, FEET, c.z), 0 * 4096 + p.id);
        this.owner.set(key(c.x, GROUND_Y, c.z), 0 * 4096 + p.id);
      }
    for (const t of this.trees) for (const s of t.shapes) for (const c of s) this.owner.set(key(c.x, c.y, c.z), 1 * 4096 + t.id);
    for (const v of this.veins) for (const c of v.cells) this.owner.set(key(c.x, c.y, c.z), 2 * 4096 + v.id);
  }

  /** Start watching the world for outside damage. */
  watch(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.world.onChange((x, y, z, oldId, newId) => {
      if (this.writing) return;
      const ref = this.owner.get(x + z * this.sx + y * this.sxz);
      if (ref === undefined) return;
      this.onOutsideChange(ref >> 12, ref & 4095, x, y, z, oldId, newId);
    });
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  // ------------------------------------------------------------------ drawing

  setPlot(id: number, stage: PlotStage, cleared = 0): void {
    const p = this.plots[id];
    if (!p) return;
    p.stage = stage;
    p.cleared = Math.max(0, Math.min(p.cells.length, Math.round(cleared * p.cells.length)));
    this.drawPlot(p);
  }

  private drawPlot(p: PlotNode): void {
    this.writing = true;
    p.dirty = false;
    for (let i = 0; i < p.cells.length; i++) {
      const c = p.cells[i];
      const cur = this.world.getBlock(c.x, FEET, c.z);
      if (cur !== B.Air && !isWheat(cur)) continue; // rubble or a repair in the way
      const soil = this.world.getBlock(c.x, GROUND_Y, c.z) === B.TilledSoil;
      if (!soil) p.dirty = true;
      const want = soil && i >= p.cleared ? WHEAT[p.stage] : B.Air;
      if (cur !== want) this.world.setBlock(c.x, FEET, c.z, want);
    }
    this.writing = false;
  }

  setTree(id: number, stage: TreeStage): void {
    const t = this.trees[id];
    if (!t) return;
    this.writing = true;
    // Clear whatever any stage of this tree may have left, then draw the new one.
    for (const shape of t.shapes)
      for (const c of shape) if (TREE_BLOCKS.has(this.world.getBlock(c.x, c.y, c.z))) this.world.setBlock(c.x, c.y, c.z, B.Air);
    t.stage = stage;
    for (const c of t.shapes[stage]) if (this.world.getBlock(c.x, c.y, c.z) === B.Air) this.world.setBlock(c.x, c.y, c.z, c.id);
    this.writing = false;
  }

  /** Show `fraction` (0..1) of a vein's ore; mined cells become a notch in the face. */
  setVein(id: number, fraction: number): void {
    const v = this.veins[id];
    if (!v) return;
    const show = Math.max(0, Math.min(v.cells.length, Math.ceil(fraction * v.cells.length - 1e-6)));
    this.writing = true;
    for (let i = 0; i < v.cells.length; i++) {
      const c = v.cells[i];
      const cur = this.world.getBlock(c.x, c.y, c.z);
      if (i < show) {
        if (cur === B.Air) this.world.setBlock(c.x, c.y, c.z, B.IronOre);
      } else if (cur === B.IronOre) this.world.setBlock(c.x, c.y, c.z, B.Air);
    }
    v.shown = show;
    this.writing = false;
  }

  /** Redraw every node from its stored state (after a world restore, which bypasses listeners). */
  reapplyAll(): void {
    for (const p of this.plots) this.drawPlot(p);
    for (const t of this.trees) this.setTree(t.id, t.stage);
    for (const v of this.veins) {
      const show = v.shown;
      this.writing = true;
      for (let i = 0; i < v.cells.length; i++) {
        const c = v.cells[i];
        const cur = this.world.getBlock(c.x, c.y, c.z);
        const want = i < show ? B.IronOre : B.Air;
        if (cur !== want && (cur === B.Air || cur === B.IronOre)) this.world.setBlock(c.x, c.y, c.z, want);
      }
      this.writing = false;
    }
    this.damage.length = 0;
  }

  /** Cheap periodic upkeep: regrow wheat on soil the builders have just repaired. */
  tick(): void {
    for (const p of this.plots) if (p.dirty) this.drawPlot(p);
  }

  // ------------------------------------------------------------------ queries

  plotStage(id: number): PlotStage {
    return this.plots[id]?.stage ?? 0;
  }

  treeStage(id: number): TreeStage {
    return this.trees[id]?.stage ?? 0;
  }

  /** Feet cell a worker stands on for the k-th step of work on a plot (wraps). */
  plotCell(id: number, k: number): { x: number; y: number; z: number } {
    const p = this.plots[id];
    const c = p.cells[((k % p.cells.length) + p.cells.length) % p.cells.length];
    return { x: c.x, y: FEET, z: c.z };
  }

  /** Base cell of a tree (the trunk); workers stand next to it. */
  treeBase(id: number): { x: number; y: number; z: number } {
    const t = this.trees[id];
    return { x: t.x, y: t.y, z: t.z };
  }

  /** Centre of a vein's ore, for facing / effects. */
  veinFace(id: number): { x: number; y: number; z: number } {
    const v = this.layout.veins[id];
    return { x: v.faceX, y: FEET + 1, z: v.faceZ + 2 };
  }

  /** Nearest node of a kind within `radius` of a point (player work prompts). */
  nearest(kind: NodeKind, x: number, z: number, radius: number): number {
    let best = -1, bestD = radius;
    if (kind === 'plot') {
      for (const p of this.layout.plots) {
        const dx = x < p.rect.x0 ? p.rect.x0 - x : x > p.rect.x1 + 1 ? x - p.rect.x1 - 1 : 0;
        const dz = z < p.rect.z0 ? p.rect.z0 - z : z > p.rect.z1 + 1 ? z - p.rect.z1 - 1 : 0;
        const d = Math.hypot(dx, dz);
        if (d < bestD) (bestD = d), (best = p.id);
      }
    } else if (kind === 'tree') {
      for (const t of this.trees) {
        const d = Math.hypot(t.x + 0.5 - x, t.z + 0.5 - z);
        if (d < bestD) (bestD = d), (best = t.id);
      }
    } else {
      for (const v of this.layout.veins) {
        const dz = z < v.faceZ ? v.faceZ - z : z > v.faceZ + 4 ? z - v.faceZ - 4 : 0;
        const d = Math.hypot(v.faceX - x, dz);
        if (d < bestD) (bestD = d), (best = v.id);
      }
    }
    return best;
  }

  drainDamage(): NodeDamage[] {
    if (this.damage.length === 0) return this.damage;
    const out = this.damage;
    this.damage = [];
    return out;
  }

  // ------------------------------------------------------------------ outside damage

  private push(d: NodeDamage): void {
    for (const e of this.damage)
      if (e.kind === d.kind && e.id === d.id) {
        e.lost += d.lost;
        e.felled = e.felled || d.felled;
        return;
      }
    this.damage.push(d);
  }

  private onOutsideChange(kind: number, id: number, x: number, y: number, z: number, oldId: number, newId: number): void {
    if (kind === 0) {
      const p = this.plots[id];
      if (y === FEET) {
        if (isWheat(oldId) && !isWheat(newId)) this.push({ kind: 'plot', id, lost: 1, total: p.cells.length });
      } else if (oldId === B.TilledSoil && newId !== B.TilledSoil) {
        // The soil went: the wheat on it goes too.
        p.dirty = true;
        if (isWheat(this.world.getBlock(x, FEET, z))) {
          this.writing = true;
          this.world.setBlock(x, FEET, z, B.Air);
          this.writing = false;
          this.push({ kind: 'plot', id, lost: 1, total: p.cells.length });
        }
      } else if (newId === B.TilledSoil) p.dirty = true; // repaired: regrow on the next tick
    } else if (kind === 1) {
      const t = this.trees[id];
      if (!TREE_BLOCKS.has(oldId) || newId !== B.Air) return;
      const trunk = x === t.x && z === t.z && (oldId === B.PineTrunk || oldId === B.Bamboo || oldId === B.Sapling);
      if (trunk && t.stage > 0) {
        // Cut through: the whole tree comes down to a stump-less gap.
        const total = t.shapes[t.stage].length;
        this.writing = true;
        for (const c of t.shapes[t.stage]) if (TREE_BLOCKS.has(this.world.getBlock(c.x, c.y, c.z))) this.world.setBlock(c.x, c.y, c.z, B.Air);
        this.writing = false;
        t.stage = 0;
        this.setTree(id, 0);
        this.push({ kind: 'tree', id, lost: total, total, felled: true });
      }
    } else {
      const v = this.veins[id];
      if (oldId === B.IronOre && newId !== B.IronOre) {
        const total = Math.max(1, v.shown);
        this.push({ kind: 'vein', id, lost: 1, total });
      }
    }
  }
}
