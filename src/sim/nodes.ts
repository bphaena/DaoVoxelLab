/** Resource nodes: farm plots, trees, ore veins. Integer state machines advanced once per sim-minute. */
import type { FarmPlot, NodeRef, OreVein, SimConfig, SimCore, Tree } from './types';
import type { PlaceId, VillageLayout } from './layout';

/** 0 fallow · 1 sprout · 2 green · 3 ripe. */
export function plotStage(plot: FarmPlot, cfg: SimConfig): 0 | 1 | 2 | 3 {
  if (plot.state === 'ripe') return 3;
  if (plot.state === 'fallow') return 0;
  return plot.grown * 5 < cfg.growMin * 2 * 2 ? 1 : 2; // sprout for the first 40 %
}

export function plotFraction(plot: FarmPlot, cfg: SimConfig): number {
  if (plot.state === 'ripe') return 1;
  if (plot.state === 'fallow') return 0;
  return Math.min(1, plot.grown / (cfg.growMin * 2));
}

export function chopNeed(tree: Tree, cfg: SimConfig): number {
  return tree.species === 'pine' ? cfg.chopPineMin : cfg.chopBambooMin;
}

export function regrowNeed(tree: Tree, cfg: SimConfig): number {
  return tree.species === 'pine' ? cfg.pineRegrowMin : cfg.bambooRegrowMin;
}

export function woodYield(tree: Tree, cfg: SimConfig): number {
  return tree.species === 'pine' ? cfg.pineWood : cfg.bambooWood;
}

export interface TreeStage {
  form: 'mature' | 'chopping' | 'stump' | 'sapling' | 'young';
  /** mature 1 · chopping = fraction still standing (1 -> 0) · sapling/young = growth 0 -> 1 · stump 0. */
  frac: number;
}

export function treeStage(tree: Tree, cfg: SimConfig): TreeStage {
  switch (tree.state) {
    case 'mature':
      return { form: 'mature', frac: 1 };
    case 'chopping':
      return { form: 'chopping', frac: Math.max(0, 1 - tree.chopMin / chopNeed(tree, cfg)) };
    case 'stump':
      return { form: 'stump', frac: 0 };
    default:
      return { form: tree.state, frac: Math.min(1, tree.grownMin / regrowNeed(tree, cfg)) };
  }
}

export function veinOre(vein: OreVein): number {
  return vein.ore;
}

/** Quarter-step bucket used to decide when a growing/chopped tree is worth a `nodeChanged`. */
function treeBucket(tree: Tree, cfg: SimConfig): number {
  const s = treeStage(tree, cfg);
  return Math.floor(s.frac * 4);
}

/** Advance passive growth by one minute. */
export function tickNodes(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  const ripeAt = cfg.growMin * 2;
  const depleted = cfg.depletedVeins;
  for (let i = 0; i < S.plots.length; i++) {
    const p = S.plots[i];
    if (p.state !== 'growing') continue;
    const before = plotStage(p, cfg);
    p.grown += S.minute < p.tendedUntil ? 2 : 1;
    if (p.grown >= ripeAt) {
      p.grown = ripeAt;
      p.state = 'ripe';
    }
    if (plotStage(p, cfg) !== before) sim.emit({ type: 'nodeChanged', kind: 'plot', id: p.id });
  }
  for (let i = 0; i < S.trees.length; i++) {
    const t = S.trees[i];
    if (t.state !== 'sapling' && t.state !== 'young') continue;
    const need = regrowNeed(t, cfg);
    const before = treeBucket(t, cfg);
    const formBefore = t.state;
    t.grownMin++;
    if (t.grownMin >= need) {
      t.state = 'mature';
      t.grownMin = 0;
      t.chopMin = 0;
    } else if (t.grownMin * 10 >= need * 3) {
      t.state = 'young';
    }
    if (t.state !== formBefore || treeBucket(t, cfg) !== before) sim.emit({ type: 'nodeChanged', kind: 'tree', id: t.id });
  }
  for (let i = 0; i < S.veins.length; i++) {
    const v = S.veins[i];
    if (depleted.length > 0 && depleted.indexOf(v.id) >= 0) continue; // worked out: never regrows
    if (v.ore >= cfg.veinCap) {
      v.regenMin = 0;
      continue;
    }
    if (++v.regenMin >= cfg.veinRegenMin) {
      v.regenMin = 0;
      v.ore++;
      sim.emit({ type: 'nodeChanged', kind: 'vein', id: v.id });
    }
  }
}

/** Add chopping progress and emit a visual update every quarter. */
export function advanceChop(sim: SimCore, tree: Tree, chopMin: number): void {
  const before = treeBucket(tree, sim.config);
  tree.chopMin = Math.max(tree.chopMin, chopMin);
  if (treeBucket(tree, sim.config) !== before) sim.emit({ type: 'nodeChanged', kind: 'tree', id: tree.id });
}

export function nodePos(layout: VillageLayout, ref: NodeRef): { x: number; z: number } {
  if (ref.kind === 'plot') return layout.plots[ref.id];
  if (ref.kind === 'tree') return layout.trees[ref.id];
  return layout.veins[ref.id];
}

export function nodePlace(ref: NodeRef): PlaceId {
  return ref.kind === 'plot' ? 'farm' : ref.kind === 'tree' ? 'woods' : 'mine';
}

export function nodeLabel(ref: NodeRef): string {
  return ref.kind === 'plot' ? `plot ${ref.id + 1}` : ref.kind === 'tree' ? `tree ${ref.id + 1}` : `vein ${ref.id + 1}`;
}

export function claimOf(sim: SimCore, ref: NodeRef): number {
  const S = sim.state;
  return ref.kind === 'plot' ? S.plots[ref.id].claimedBy : ref.kind === 'tree' ? S.trees[ref.id].claimedBy : S.veins[ref.id].claimedBy;
}

export function setClaim(sim: SimCore, ref: NodeRef, who: number): void {
  const S = sim.state;
  if (ref.kind === 'plot') S.plots[ref.id].claimedBy = who;
  else if (ref.kind === 'tree') S.trees[ref.id].claimedBy = who;
  else S.veins[ref.id].claimedBy = who;
}
