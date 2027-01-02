/**
 * Role planners: when a villager has nothing queued, pick the next short plan from a small
 * priority list. Plans are finite lists of bounded steps, so nobody can wait forever.
 */
import type { PlaceId } from './layout';
import { planJustice } from './justice';
import type { Action, NodeRef, Phase, SimConfig, SimCore, Step, Villager } from './types';
import { minuteOfDay, phaseEnd, phaseOf, todayAt } from './clock';
import { rngNext } from './rng';
import { nodePos, setClaim, woodYield } from './nodes';
import { placePos } from './places';
import { FLAG, carryTotal, distance, hasFlag, setFlag, travelMinutes, usesTools } from './villagers';
import { jobForPlace, joinJob, pickJob } from './repair';
import { planTidy } from './tidy';

// ---------------------------------------------------------------- step builders

function go(sim: SimCore, place: PlaceId, purpose: string): Step {
  const p = placePos(sim.layout, place);
  return { k: 'go', x: p.x, z: p.z, place, purpose };
}

function goNode(sim: SimCore, node: NodeRef, purpose: string): Step {
  const p = nodePos(sim.layout, node);
  return { k: 'go', x: p.x, z: p.z, node: { kind: node.kind, id: node.id }, purpose };
}

/** Action time for this villager: slower without a tool or in a wrecked workplace, +/- a little jitter. */
export function workMinutes(sim: SimCore, v: Villager, base: number): number {
  const cfg = sim.config;
  let f = 1;
  if (usesTools(v.role) && !v.hasTool) f *= cfg.noToolFactor;
  const wp = sim.state.places[v.work];
  if (wp && !wp.operational) f *= 2;
  if (cfg.workJitter > 0 && base >= 10) f *= 1 - cfg.workJitter + 2 * cfg.workJitter * rngNext(sim.state);
  return Math.max(1, Math.round(base * f));
}

function work(sim: SimCore, v: Villager, action: Action, base: number, node?: NodeRef, arg?: number): Step {
  const total = workMinutes(sim, v, base);
  return { k: 'work', action, total, left: total, node: node ? { kind: node.kind, id: node.id } : undefined, arg };
}

/** A fixed-length desk/patrol action (no tool or jitter effects). */
function act(action: Action, minutes: number, arg?: number): Step {
  const total = Math.max(1, minutes);
  return { k: 'work', action, total, left: total, arg };
}

function wait(until: number, action: Action = 'idle'): Step {
  return { k: 'wait', until, action };
}

function claim(sim: SimCore, v: Villager, node: NodeRef): void {
  v.claim = { kind: node.kind, id: node.id };
  setClaim(sim, node, v.id);
}

function phaseStart(cfg: SimConfig, v: Villager, phase: Phase): number {
  const p = cfg.schedule[v.shift].phases;
  for (let i = 0; i < p.length; i++) if (p[i][1] === phase) return p[i][0];
  return 0;
}

/** Round-trip walking time between two places: long errands are not started too close to the end of the shift. */
function roundTrip(sim: SimCore, a: PlaceId, b: PlaceId): number {
  const pa = placePos(sim.layout, a), pb = placePos(sim.layout, b);
  return 2 * travelMinutes(sim.config, distance(pa.x, pa.z, pb.x, pb.z));
}

function haul(sim: SimCore, v: Villager, purpose: string): void {
  v.planKind = 'work';
  v.plan = [go(sim, 'barn', purpose), { k: 'put', place: 'barn' }];
}

// ---------------------------------------------------------------- meals

function planSupper(sim: SimCore, v: Villager): void {
  const steps: Step[] = [];
  if ((v.role === 'farmer' || v.role === 'miner') && carryTotal(v) > 0) {
    steps.push(go(sim, 'barn', 'deposit'), { k: 'put', place: 'barn' });
  }
  steps.push(
    go(sim, 'inn', 'supper'),
    { k: 'eat', left: sim.config.mealMin, src: 'bin', place: 'inn', meal: 'supper', got: false },
    { k: 'buy', place: 'inn' },
  );
  v.planKind = 'eat';
  v.plan = steps;
}

/** Where bread can be had right now: the nearest of the Inn, the barn and the bakery shelf. */
export function nearestBread(sim: SimCore, v: Villager, not?: PlaceId): PlaceId | null {
  const S = sim.state;
  let best: PlaceId | null = null, bestD = 1e9;
  for (const id of ['inn', 'barn', 'bakery'] as const) {
    if (id === not || S.places[id].bin.bread <= 0) continue;
    const lp = placePos(sim.layout, id);
    const d = distance(v.pos.x, v.pos.z, lp.x, lp.z);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/**
 * Hunger interrupt (rule 11): eat whatever is nearest — pantry, then wherever bread is on a shelf.
 * Returns false when the village has no bread at all: then nobody walks anywhere, they keep working.
 */
export function planSnack(sim: SimCore, v: Villager): boolean {
  const cfg = sim.config;
  if (v.pantryBread > 0) {
    v.planKind = 'eat';
    v.plan = [{ k: 'eat', left: cfg.mealMin, src: 'pantry', meal: 'snack', got: false }];
    return true;
  }
  const at = nearestBread(sim, v);
  if (!at) return false;
  v.planKind = 'eat';
  v.plan = [go(sim, at, 'eat'), { k: 'eat', left: cfg.mealMin, src: 'bin', place: at, meal: 'snack', got: false }];
  return true;
}

// ---------------------------------------------------------------- workers

function planFarmer(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  if (v.carry.grain > 0 && v.carry.grain + cfg.harvestYield > cfg.carryCap.farmer) return haul(sim, v, 'haul grain');
  if (end - now < 15) {
    if (v.carry.grain > 0) return haul(sim, v, 'haul grain');
    v.plan = [wait(end)];
    return;
  }
  let best = -1, bestScore = 1e9, bestKind = 0;
  for (let i = 0; i < S.plots.length; i++) {
    const p = S.plots[i];
    if (p.claimedBy !== -1) continue;
    let kind: number;
    if (p.state === 'ripe') kind = 1;
    else if (p.state === 'fallow') kind = 2;
    else if (p.tendedUntil - now < 120) kind = 0;
    else if (p.tendedUntil - now < cfg.tendLeadMin) kind = 3;
    else continue;
    const lp = sim.layout.plots[i];
    const score = kind * 10000 + distance(v.pos.x, v.pos.z, lp.x, lp.z);
    if (score < bestScore) {
      bestScore = score;
      best = i;
      bestKind = kind;
    }
  }
  if (best < 0) {
    if (v.carry.grain > 0) return haul(sim, v, 'haul grain');
    v.plan = [go(sim, 'farm', 'work'), wait(Math.min(end, now + 20))];
    return;
  }
  const node: NodeRef = { kind: 'plot', id: best };
  claim(sim, v, node);
  v.planKind = 'work';
  if (bestKind === 1) {
    v.plan = [goNode(sim, node, 'harvest'), work(sim, v, 'harvest', cfg.harvestMin, node), work(sim, v, 'sow', cfg.sowMin, node)];
  } else if (bestKind === 2) {
    v.plan = [goNode(sim, node, 'sow'), work(sim, v, 'sow', cfg.sowMin, node)];
  } else {
    v.plan = [goNode(sim, node, 'tend'), work(sim, v, 'tend', cfg.tendMin, node)];
  }
}

function planWoodcutter(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const room = cfg.carryCap.woodcutter - v.carry.wood;
  const quotaMet = S.today.produced.wood >= S.quotas.wood;
  let stump = -1, stumpD = 1e9, tree = -1, treeD = 1e9;
  for (let i = 0; i < S.trees.length; i++) {
    const t = S.trees[i];
    if (t.claimedBy !== -1) continue;
    const lt = sim.layout.trees[i];
    const d = distance(v.pos.x, v.pos.z, lt.x, lt.z);
    if (t.state === 'stump') {
      if (d < stumpD) {
        stumpD = d;
        stump = i;
      }
    } else if ((t.state === 'mature' || t.state === 'chopping') && woodYield(t, cfg) <= room) {
      if (d < treeD) {
        treeD = d;
        tree = i;
      }
    }
  }
  v.planKind = 'work';
  if (stump >= 0) {
    const node: NodeRef = { kind: 'tree', id: stump };
    claim(sim, v, node);
    v.plan = [goNode(sim, node, 'plant'), work(sim, v, 'plant', cfg.plantMin, node)];
    return;
  }
  if (!quotaMet && tree >= 0 && end - now >= 15) {
    const node: NodeRef = { kind: 'tree', id: tree };
    const t = S.trees[tree];
    claim(sim, v, node);
    const chopBase = t.species === 'pine' ? cfg.chopPineMin : cfg.chopBambooMin;
    v.plan = [goNode(sim, node, 'chop'), work(sim, v, 'chop', chopBase, node), work(sim, v, 'plant', cfg.plantMin, node)];
    return;
  }
  if (v.carry.wood > 0 && (quotaMet || tree < 0) && end - now >= 15) return haul(sim, v, 'haul wood');
  v.planKind = 'none';
  v.plan = [go(sim, 'woods', 'work'), wait(Math.min(end, now + 30))];
}

function planMiner(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  let quotaLeft = S.quotas.ore - S.today.produced.ore;
  for (let i = 0; i < S.villagers.length; i++) {
    const o = S.villagers[i];
    if (o.role !== 'miner' || o.id === v.id) continue;
    for (let k = 0; k < o.plan.length; k++) {
      const st = o.plan[k];
      if (st.k === 'work' && st.action === 'mine') quotaLeft--; // ore the other miner is already digging
    }
  }
  const room = cfg.carryCap.miner - v.carry.ore;
  if (v.carry.ore >= cfg.minerHaulAt || room <= 0 || (quotaLeft <= 0 && v.carry.ore > 0)) return haul(sim, v, 'haul ore');
  let best = -1, bestOre = 0;
  if (quotaLeft > 0 && end - now >= 15) {
    for (let i = 0; i < S.veins.length; i++) {
      const vn = S.veins[i];
      if (vn.claimedBy !== -1 || vn.ore <= bestOre) continue;
      bestOre = vn.ore;
      best = i;
    }
  }
  if (best < 0) {
    if (v.carry.ore > 0 && end - now >= 15) return haul(sim, v, 'haul ore');
    v.plan = [go(sim, 'mine', 'work'), wait(Math.min(end, now + 30))];
    return;
  }
  const node: NodeRef = { kind: 'vein', id: best };
  claim(sim, v, node);
  v.planKind = 'work';
  const n = Math.max(1, Math.min(4, bestOre, quotaLeft, room));
  const steps: Step[] = [goNode(sim, node, 'mine')];
  for (let i = 0; i < n; i++) steps.push(work(sim, v, 'mine', cfg.mineMin, node));
  v.plan = steps;
}

function planBaker(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const bin = S.places.bakery.bin, barn = S.places.barn.bin;
  v.planKind = 'work';
  if (v.carry.bread > 0) {
    v.plan = [go(sim, 'barn', 'deliver bread'), { k: 'put', place: 'barn' }];
    return;
  }
  if (carryTotal(v) > 0) {
    v.plan = [go(sim, 'bakery', 'stock the bakery'), { k: 'put', place: 'bakery' }];
    return;
  }
  const batchesLeft = Math.max(0, Math.ceil((S.quotas.bread - S.today.produced.bread) / cfg.bakeBread));
  if (batchesLeft > 0 && bin.grain >= cfg.bakeGrain && bin.wood >= cfg.bakeWood) {
    v.plan = [go(sim, 'bakery', 'bake'), work(sim, v, 'bake', cfg.bakeMin)];
    return;
  }
  const barnHasInputs = barn.grain >= cfg.bakeGrain && barn.wood + bin.wood >= cfg.bakeWood;
  if (end - now >= roundTrip(sim, 'bakery', 'barn') && ((batchesLeft > 0 && barnHasInputs) || bin.bread > 0)) {
    const batches = Math.min(4, Math.max(batchesLeft, 2));
    const grain = Math.max(0, batches * cfg.bakeGrain - bin.grain);
    const wood = Math.max(0, batches * cfg.bakeWood - bin.wood);
    v.plan = [
      go(sim, 'bakery', 'fetch bread'),
      { k: 'take', place: 'bakery', good: 'bread', qty: cfg.carryCap.baker },
      go(sim, 'barn', 'deliver bread'),
      { k: 'put', place: 'barn' },
      { k: 'take', place: 'barn', good: 'wood', qty: wood },
      { k: 'take', place: 'barn', good: 'grain', qty: grain },
      go(sim, 'bakery', 'bring grain'),
      { k: 'put', place: 'bakery' },
    ];
    return;
  }
  v.planKind = 'none';
  v.plan = [go(sim, 'bakery', 'work'), wait(Math.min(end, now + 30))];
}

function planSmith(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const bin = S.places.forge.bin, barn = S.places.barn.bin;
  v.planKind = 'work';
  if (v.carry.tools > 0 || v.carry.iron > 0) {
    v.plan = [go(sim, 'barn', 'deliver ironwork'), { k: 'put', place: 'barn' }];
    return;
  }
  if (carryTotal(v) > 0) {
    v.plan = [go(sim, 'forge', 'stock the forge'), { k: 'put', place: 'forge' }];
    return;
  }
  const toolsLeft = S.quotas.tools - S.today.produced.tools;
  const ironLeft = S.quotas.iron - S.today.produced.iron;
  if (toolsLeft > 0 && bin.iron >= cfg.forgeIron && bin.wood >= cfg.forgeWood) {
    v.plan = [go(sim, 'forge', 'forge'), work(sim, v, 'forge', cfg.forgeMin)];
    return;
  }
  if (ironLeft > 0 && bin.ore >= cfg.smeltOre && bin.wood >= cfg.smeltWood) {
    v.plan = [go(sim, 'forge', 'smelt'), work(sim, v, 'smelt', cfg.smeltMin)];
    return;
  }
  // A town that imports iron (it lands in the barn) lets the smith carry bars up to the forge.
  const ironShort = cfg.forgeDrawsBarnIron && toolsLeft > 0 ? Math.max(0, toolsLeft * cfg.forgeIron - bin.iron) : 0;
  const ironIn = Math.min(ironShort, barn.iron);
  const needIron = ironIn > 0 && bin.iron < cfg.forgeIron;
  const ironOut = ironIn > 0 ? 0 : Math.max(0, bin.iron - cfg.forgeIronKeep);
  const doneForDay = toolsLeft <= 0 && ironLeft <= 0;
  let toolsWanted = false;
  for (let i = 0; i < S.wants.length; i++) if (S.wants[i].kind === 'tools') toolsWanted = true;
  const needOre = ironLeft > 0 && bin.ore < cfg.smeltOre && barn.ore >= cfg.smeltOre;
  const needWood = (ironLeft > 0 || toolsLeft > 0) && bin.wood < 1 && barn.wood >= 1;
  if (needIron && v.at === 'barn' && end - now >= 20) {
    // Already at the barn (just delivered): take the bars straight back.
    v.plan = [{ k: 'take', place: 'barn', good: 'iron', qty: ironIn }, go(sim, 'forge', 'bring iron'), { k: 'put', place: 'forge' }];
    return;
  }
  const outputs = bin.tools > 0 || ironOut > 0;
  if (end - now >= roundTrip(sim, 'forge', 'barn') && (needOre || needWood || needIron || (outputs && (doneForDay || toolsWanted || bin.tools >= 2)))) {
    const smelts = Math.max(0, Math.min(8, ironLeft > 0 ? ironLeft : cfg.quotas.iron));
    const ore = Math.max(0, smelts * cfg.smeltOre - bin.ore);
    const forges = toolsLeft > 0 ? toolsLeft : cfg.quotas.tools;
    const wood = Math.max(0, Math.min(14, smelts * cfg.smeltWood + forges * cfg.forgeWood + 1) - bin.wood);
    v.plan = [
      go(sim, 'forge', 'fetch ironwork'),
      { k: 'take', place: 'forge', good: 'tools', qty: 99 },
      { k: 'take', place: 'forge', good: 'iron', qty: ironOut },
      go(sim, 'barn', 'deliver ironwork'),
      { k: 'put', place: 'barn' },
      { k: 'take', place: 'barn', good: 'wood', qty: wood },
      { k: 'take', place: 'barn', good: 'ore', qty: ore },
      { k: 'take', place: 'barn', good: 'iron', qty: ironIn },
      go(sim, 'forge', 'bring ore'),
      { k: 'put', place: 'forge' },
    ];
    return;
  }
  v.planKind = 'none';
  v.plan = [go(sim, 'forge', 'work'), wait(Math.min(end, now + 30))];
}

function planInnkeeper(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const inn = S.places.inn.bin, barn = S.places.barn.bin;
  v.planKind = 'work';
  if (carryTotal(v) > 0) {
    v.plan = [go(sim, 'inn', 'stock the inn'), { k: 'put', place: 'inn' }];
    return;
  }
  const needBread = inn.bread < cfg.innBreadLow && barn.bread > 0;
  const needWood = inn.wood < cfg.hearthWood && barn.wood > 0;
  if ((needBread || needWood) && end - now >= roundTrip(sim, 'inn', 'barn')) {
    v.plan = [
      go(sim, 'barn', 'cart run'),
      { k: 'take', place: 'barn', good: 'wood', qty: Math.max(0, cfg.hearthWood * 3 - inn.wood) },
      { k: 'take', place: 'barn', good: 'bread', qty: Math.max(0, cfg.innBreadTarget - inn.bread) },
      go(sim, 'inn', 'cart run'),
      { k: 'put', place: 'inn' },
    ];
    return;
  }
  v.plan = [go(sim, 'inn', 'work'), act('serve', Math.min(30, Math.max(1, end - now)))];
}

const BUILDER_ROUND: readonly PlaceId[] = ['barn', 'gate', 'bakery', 'forge', 'plaza', 'teahouse', 'barn', 'guardpost'];

function planBuilder(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const job = pickJob(S, cfg.maxBuildersPerJob);
  if (!job) {
    // Nothing broken: walk the maintenance round so damage is found early.
    const round = BUILDER_ROUND[v.patrolIdx % BUILDER_ROUND.length];
    v.planKind = 'routine';
    v.plan = [go(sim, round, 'maintenance round'), act('inspect', Math.min(20, Math.max(1, end - now)), 6)];
    return;
  }
  joinJob(sim, v, job);
  v.planKind = 'repair';
  const steps: Step[] = [];
  const woodNeed = Math.min(cfg.carryCap.builder, Math.ceil(job.missing / cfg.repairVoxelsPerWood)) - v.carry.wood;
  if (woodNeed > 0 && S.places.barn.bin.wood > 0) {
    steps.push(go(sim, 'barn', 'fetch timber'), { k: 'take', place: 'barn', good: 'wood', qty: woodNeed });
  }
  steps.push(
    { k: 'go', x: job.x, z: job.z, place: job.place ?? undefined, purpose: job.mode === 'construct' ? 'build' : 'repair' },
    { k: 'repair', job: job.id, until: end },
  );
  v.plan = steps;
}

function planChief(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const mod = minuteOfDay(now);
  v.planKind = 'routine';
  if (!hasFlag(v, FLAG.orders)) {
    v.plan = [go(sim, 'hall', 'morning orders'), wait(todayAt(now, cfg.ordersFrom), 'idle'), act('write', 20, 1)];
    return;
  }
  if (!hasFlag(v, FLAG.inspect)) {
    v.plan = [
      go(sim, 'barn', 'inspection'), act('inspect', 15),
      go(sim, 'bakery', 'inspection'), act('inspect', 10),
      go(sim, 'forge', 'inspection'), act('inspect', 10),
      go(sim, 'gate', 'inspection'), act('inspect', 10),
      go(sim, 'plaza', 'inspection'), act('inspect', 15, 3),
    ];
    return;
  }
  if (mod < 900) {
    v.plan = [go(sim, 'hall', 'desk work'), act('write', Math.min(60, Math.max(1, end - now)))];
    return;
  }
  v.plan = [go(sim, 'teahouse', 'tea'), wait(Math.min(end, now + 60))];
}

function planScribe(sim: SimCore, v: Villager, end: number): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const mod = minuteOfDay(now);
  v.planKind = 'routine';
  if (!hasFlag(v, FLAG.stockAm)) {
    v.plan = [go(sim, 'barn', 'stock-take'), wait(todayAt(now, cfg.stocktakeMorningAt), 'idle'), act('stocktake', 30, 2)];
    return;
  }
  if (!hasFlag(v, FLAG.board)) {
    v.plan = [go(sim, 'board', 'post the Needs Board'), act('write', 10, 4)];
    return;
  }
  if (!hasFlag(v, FLAG.stockPm)) {
    const barn = placePos(sim.layout, 'barn');
    const walk = travelMinutes(cfg, distance(v.pos.x, v.pos.z, barn.x, barn.z));
    if (mod + walk + 5 >= cfg.stocktakeEveningAt) {
      v.plan = [go(sim, 'barn', 'stock-take'), wait(todayAt(now, cfg.stocktakeEveningAt), 'idle'), act('stocktake', 30, 5)];
      return;
    }
  }
  if (hasFlag(v, FLAG.stockPm) || mod >= cfg.bankFallbackAt) {
    // Books closed for the day: set up the wage table at the Inn.
    v.plan = [go(sim, 'inn', 'wage table'), wait(Math.min(end, now + 30))];
    return;
  }
  v.plan = [go(sim, 'hall', 'desk work'), act('write', Math.min(30, Math.max(1, end - now)))];
}

function planGuard(sim: SimCore, v: Villager): void {
  const pts = sim.layout.patrol;
  v.planKind = 'work';
  if (pts.length === 0) {
    v.plan = [go(sim, 'guardpost', 'guard'), act('patrol', 30)];
    return;
  }
  const p = pts[v.patrolIdx % pts.length];
  v.plan = [{ k: 'go', x: p.x, z: p.z, purpose: 'patrol' }, act('patrol', sim.config.patrolPauseMin, 6)];
}

function planWork(sim: SimCore, v: Villager): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const end = phaseEnd(cfg, v.shift, now);
  // Rule 7: a wrecked workplace comes first, and its own craftsman helps rebuild it.
  if (v.role !== 'builder' && v.role !== 'guard') {
    const wp = S.places[v.work];
    if (wp && !wp.operational) {
      const job = jobForPlace(S, v.work);
      if (job) {
        joinJob(sim, v, job);
        v.planKind = 'repair';
        v.plan = [{ k: 'go', x: job.x, z: job.z, place: job.place ?? undefined, purpose: 'repair' }, { k: 'repair', job: job.id, until: end }];
        return;
      }
    }
  }
  // Rule 7b: the keeper of a place rights its loose props before the day's own work.
  if (v.role !== 'builder' && v.role !== 'guard' && planTidy(sim, v, end)) return;
  // Rule 6: a worker without a tool draws one from the barn if there is one (else works slower).
  if (usesTools(v.role) && !v.hasTool && S.places.barn.bin.tools > 0) {
    v.planKind = 'work';
    v.plan = [go(sim, 'barn', 'fetch a tool')];
    if (v.role !== 'builder' && carryTotal(v) > 0) v.plan.push({ k: 'put', place: 'barn' });
    v.plan.push({ k: 'equip' });
    return;
  }
  switch (v.role) {
    case 'farmer': return planFarmer(sim, v, end);
    case 'woodcutter': return planWoodcutter(sim, v, end);
    case 'miner': return planMiner(sim, v, end);
    case 'baker': return planBaker(sim, v, end);
    case 'blacksmith': return planSmith(sim, v, end);
    case 'innkeeper': return planInnkeeper(sim, v, end);
    case 'builder': return planBuilder(sim, v, end);
    case 'chief': return planChief(sim, v, end);
    case 'scribe': return planScribe(sim, v, end);
    case 'guard': return planGuard(sim, v);
  }
}

// ---------------------------------------------------------------- top level

/** Fill `v.plan` with the next thing to do. Always leaves at least one step queued. */
export function planNext(sim: SimCore, v: Villager): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const mod = minuteOfDay(now);
  const phase = phaseOf(cfg, v.shift, now);
  v.planKind = 'none';
  v.plan = [];
  if (planJustice(sim, v)) return; // the cell and the court come before breakfast

  const supperFrom = phaseStart(cfg, v, 'supper');
  const breakfastFrom = phaseStart(cfg, v, 'breakfast');
  if (!hasFlag(v, FLAG.supper) && mod >= supperFrom) {
    planSupper(sim, v);
    return;
  }
  if (!hasFlag(v, FLAG.breakfast) && mod >= breakfastFrom && mod < supperFrom) {
    if (v.pantryBread > 0) {
      v.planKind = 'eat';
      v.plan = [{ k: 'eat', left: cfg.mealMin, src: 'pantry', meal: 'breakfast', got: false }];
      return;
    }
    if (phase === 'breakfast') {
      v.planKind = 'eat';
      v.plan = [go(sim, 'inn', 'breakfast'), { k: 'eat', left: cfg.mealMin, src: 'bin', place: 'inn', meal: 'breakfast', got: false }];
      return;
    }
    setFlag(v, FLAG.breakfast); // missed it; the hunger interrupt covers the rest
  }

  const end = phaseEnd(cfg, v.shift, now);
  switch (phase) {
    case 'sleep':
      v.planKind = 'sleep';
      v.plan = [go(sim, v.home, 'home'), { k: 'sleep', until: end }];
      break;
    case 'home':
      v.plan = [go(sim, v.home, 'home'), wait(end)];
      break;
    case 'breakfast':
      v.plan = [go(sim, v.shift === 'night' ? v.home : v.work, v.shift === 'night' ? 'home' : 'work'), wait(end)];
      break;
    case 'supper':
    case 'leisure':
      if (v.role === 'scribe' && !hasFlag(v, FLAG.wages) && mod < cfg.wageTableUntil && mod >= supperFrom) {
        const from = Math.max(now, todayAt(now, cfg.wageTableAt));
        const until = todayAt(now, cfg.wageTableUntil);
        v.planKind = 'routine';
        v.plan = [go(sim, 'inn', 'wage table'), wait(from, 'idle'), act('paywages', Math.max(1, until - from), 7)];
      } else if (v.role === 'innkeeper' && mod >= supperFrom) {
        v.planKind = 'work';
        v.plan = [go(sim, 'inn', 'serve'), act('serve', Math.min(30, Math.max(1, end - now)))];
      } else {
        v.plan = [wait(end)];
      }
      break;
    case 'work':
      planWork(sim, v);
      break;
  }
  if (v.plan.length === 0) v.plan = [wait(now + 10)];
}
