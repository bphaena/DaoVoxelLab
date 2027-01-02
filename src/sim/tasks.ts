/** Step execution: one call per villager per sim-minute. Travel -> interrupts -> the head of the plan. */
import type { PlaceId } from './layout';
import type { Good, SimCore, Step, Villager } from './types';
import { GOODS, consume, harvestYieldOf, produce, stockTotal } from './goods';
import { advanceChop, chopNeed, woodYield } from './nodes';
import { FLAG, arrive, carryTotal, clearPlan, releaseHolds, setAction, setFlag, startTravel, usesTools } from './villagers';
import { nearestBread, planNext, planSnack } from './planner';
import { bankSurplus, issueOrders } from './economy';
import { refreshWants } from './needs';
import { chargeWood, closeJob, findJob, repairRate } from './repair';
import { tidyOne, untidyAt } from './tidy';

type WorkStep = Extract<Step, { k: 'work' }>;
type EatStep = Extract<Step, { k: 'eat' }>;

function mealFlag(v: Villager, meal: EatStep['meal']): void {
  if (meal === 'breakfast') setFlag(v, FLAG.breakfast);
  else if (meal === 'supper') setFlag(v, FLAG.supper);
}

/** Pay the treasury for one bread if the villager can; otherwise it is village relief (rule 5). */
function payForBread(sim: SimCore, v: Villager): void {
  const S = sim.state, price = sim.config.breadPrice;
  if (v.coin >= price) {
    v.coin -= price;
    S.treasury += price;
  } else {
    v.reliefMeals++;
    S.stats.reliefMeals++;
  }
}

function runEat(sim: SimCore, v: Villager, step: EatStep): boolean {
  const S = sim.state, cfg = sim.config;
  if (!step.got) {
    let ok = false;
    if (step.src === 'pantry') {
      if (v.pantryBread > 0) {
        v.pantryBread--;
        ok = true;
      }
    } else if (v.at && S.places[v.at] && S.places[v.at].bin.bread > 0) {
      S.places[v.at].bin.bread--;
      payForBread(sim, v);
      ok = true;
    }
    if (!ok) {
      // Rule 4: nothing here -> help yourself wherever bread is left (barn, bakery shelf, Inn).
      const other = step.src === 'bin' ? nearestBread(sim, v, v.at ?? undefined) : null;
      if (other) {
        const lp = sim.layout.places.find((p) => p.id === other)!;
        step.place = other;
        v.plan.unshift({ k: 'go', x: lp.x, z: lp.z, place: other, purpose: 'eat' });
        return true;
      }
      v.plan.shift();
      mealFlag(v, step.meal);
      v.breadShort = true;
      v.nextFoodCheck = S.minute + 120;
      return true;
    }
    consume(S, 'bread', 1);
    v.hunger = Math.max(0, v.hunger - cfg.breadRestores);
    v.breadShort = false;
    v.mealsEaten++;
    S.stats.meals++;
    step.got = true;
    mealFlag(v, step.meal);
  }
  setAction(sim, v, 'eat', undefined, v.at);
  if (--step.left <= 0) v.plan.shift();
  return false;
}

/** Can this action start right now? Also flips a tree into its 'chopping' form. */
function beginWork(sim: SimCore, v: Villager, step: WorkStep): boolean {
  const S = sim.state, cfg = sim.config, n = step.node;
  switch (step.action) {
    case 'harvest': return !!n && S.plots[n.id].state === 'ripe';
    case 'sow': return !!n && S.plots[n.id].state === 'fallow';
    case 'tend': return !!n && S.plots[n.id].state === 'growing';
    case 'plant': return !!n && S.trees[n.id].state === 'stump';
    case 'mine': return !!n && S.veins[n.id].ore > 0;
    case 'chop': {
      if (!n) return false;
      const t = S.trees[n.id];
      if (t.state === 'mature') {
        t.state = 'chopping';
        t.chopMin = 0;
        sim.emit({ type: 'nodeChanged', kind: 'tree', id: t.id });
      }
      return t.state === 'chopping';
    }
    case 'bake': {
      const b = S.places.bakery.bin;
      return v.at === 'bakery' && b.grain >= cfg.bakeGrain && b.wood >= cfg.bakeWood;
    }
    case 'smelt': {
      const b = S.places.forge.bin;
      return v.at === 'forge' && b.ore >= cfg.smeltOre && b.wood >= cfg.smeltWood;
    }
    case 'forge': {
      const b = S.places.forge.bin;
      return v.at === 'forge' && b.iron >= cfg.forgeIron && b.wood >= cfg.forgeWood;
    }
    default:
      return true;
  }
}

function finishWork(sim: SimCore, v: Villager, step: WorkStep): void {
  const S = sim.state, cfg = sim.config, n = step.node, now = S.minute;
  v.productive++;
  v.productiveToday++;
  if (usesTools(v.role)) v.workedToday = true;
  switch (step.action) {
    case 'harvest': {
      const p = S.plots[n!.id];
      if (p.state !== 'ripe') break;
      p.state = 'fallow';
      p.grown = 0;
      const grain = harvestYieldOf(S, cfg);
      v.carry.grain += grain;
      produce(S, 'grain', grain);
      sim.emit({ type: 'nodeChanged', kind: 'plot', id: p.id });
      break;
    }
    case 'sow': {
      const p = S.plots[n!.id];
      if (p.state !== 'fallow') break;
      p.state = 'growing';
      p.grown = 0;
      p.tendedUntil = now + 1440;
      sim.emit({ type: 'nodeChanged', kind: 'plot', id: p.id });
      break;
    }
    case 'tend': {
      const p = S.plots[n!.id];
      if (p.state === 'growing') p.tendedUntil = Math.max(p.tendedUntil, now) + 1440;
      break;
    }
    case 'chop': {
      const t = S.trees[n!.id];
      if (t.state !== 'chopping') break;
      const y = woodYield(t, cfg);
      t.state = 'stump';
      t.chopMin = 0;
      t.grownMin = 0;
      v.carry.wood += y;
      produce(S, 'wood', y);
      sim.emit({ type: 'nodeChanged', kind: 'tree', id: t.id });
      break;
    }
    case 'plant': {
      const t = S.trees[n!.id];
      if (t.state !== 'stump') break;
      t.state = 'sapling';
      t.grownMin = 0;
      sim.emit({ type: 'nodeChanged', kind: 'tree', id: t.id });
      break;
    }
    case 'mine': {
      const vn = S.veins[n!.id];
      if (vn.ore <= 0) break;
      vn.ore--;
      v.carry.ore++;
      produce(S, 'ore', 1);
      sim.emit({ type: 'nodeChanged', kind: 'vein', id: vn.id });
      break;
    }
    case 'bake': {
      const b = S.places.bakery.bin;
      if (b.grain < cfg.bakeGrain || b.wood < cfg.bakeWood) break;
      b.grain -= cfg.bakeGrain;
      b.wood -= cfg.bakeWood;
      consume(S, 'grain', cfg.bakeGrain);
      consume(S, 'wood', cfg.bakeWood);
      b.bread += cfg.bakeBread;
      produce(S, 'bread', cfg.bakeBread);
      sim.emit({ type: 'stockChanged' });
      break;
    }
    case 'smelt': {
      const b = S.places.forge.bin;
      if (b.ore < cfg.smeltOre || b.wood < cfg.smeltWood) break;
      b.ore -= cfg.smeltOre;
      b.wood -= cfg.smeltWood;
      consume(S, 'ore', cfg.smeltOre);
      consume(S, 'wood', cfg.smeltWood);
      b.iron += 1;
      produce(S, 'iron', 1);
      sim.emit({ type: 'stockChanged' });
      break;
    }
    case 'forge': {
      const b = S.places.forge.bin;
      if (b.iron < cfg.forgeIron || b.wood < cfg.forgeWood) break;
      b.iron -= cfg.forgeIron;
      b.wood -= cfg.forgeWood;
      consume(S, 'iron', cfg.forgeIron);
      consume(S, 'wood', cfg.forgeWood);
      b.tools += 1;
      produce(S, 'tools', 1);
      sim.emit({ type: 'stockChanged' });
      break;
    }
    default:
      break;
  }
  // Desk-work side effects.
  switch (step.arg) {
    case 1: // Chief's morning orders
      setFlag(v, FLAG.orders);
      if (S.ordersDay !== Math.floor(now / 1440) + 1) issueOrders(sim, true);
      break;
    case 2:
      setFlag(v, FLAG.stockAm);
      break;
    case 3:
      setFlag(v, FLAG.inspect);
      break;
    case 4:
      setFlag(v, FLAG.board);
      refreshWants(sim);
      break;
    case 5: // evening stock-take + surplus banking
      setFlag(v, FLAG.stockPm);
      if (S.bankedDay !== Math.floor(now / 1440) + 1) bankSurplus(sim, true);
      break;
    case 6:
      v.patrolIdx = (v.patrolIdx + 1) % 240; // 240 = a common multiple of every round length in use
      break;
    case 7:
      setFlag(v, FLAG.wages);
      break;
    default:
      break;
  }
}

function moveGoods(sim: SimCore, v: Villager, place: PlaceId, good: Good, qty: number, into: boolean): number {
  const bin = sim.state.places[place].bin;
  if (into) {
    const n = Math.min(qty, v.carry[good]);
    v.carry[good] -= n;
    bin[good] += n;
    return n;
  }
  const room = sim.config.carryCap[v.role] - carryTotal(v);
  const n = Math.max(0, Math.min(qty, bin[good], room));
  bin[good] -= n;
  v.carry[good] += n;
  return n;
}

/** Run the head step. Returns true when it took no time (so the next step may run this minute). */
function runStep(sim: SimCore, v: Villager): boolean {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const step = v.plan[0];
  switch (step.k) {
    case 'go':
      v.plan.shift();
      return !startTravel(sim, v, step);
    case 'take': {
      v.plan.shift();
      if (v.at === step.place && step.qty > 0 && moveGoods(sim, v, step.place, step.good, step.qty, false) > 0) {
        sim.emit({ type: 'stockChanged' });
      }
      return true;
    }
    case 'put': {
      v.plan.shift();
      if (v.at !== step.place) return true;
      let moved = 0;
      if (step.good) moved = moveGoods(sim, v, step.place, step.good, v.carry[step.good], true);
      else for (let i = 0; i < GOODS.length; i++) moved += moveGoods(sim, v, step.place, GOODS[i], v.carry[GOODS[i]], true);
      if (moved > 0) {
        v.productive++;
        v.productiveToday++;
        sim.emit({ type: 'stockChanged' });
      }
      return true;
    }
    case 'equip': {
      v.plan.shift();
      const barn = S.places.barn.bin;
      if (v.at === 'barn' && !v.hasTool && barn.tools > 0) {
        barn.tools--;
        consume(S, 'tools', 1); // issued = used up; the worn-out tool is simply discarded later
        v.hasTool = true;
        v.toolWear = 0;
        sim.emit({ type: 'stockChanged' });
      }
      return true;
    }
    case 'buy': {
      v.plan.shift();
      const bin = S.places[step.place].bin;
      if (v.at === step.place && v.pantryBread < 1 && bin.bread > 0) {
        bin.bread--;
        v.pantryBread++;
        payForBread(sim, v);
      }
      return true;
    }
    case 'eat':
      return runEat(sim, v, step);
    case 'sleep':
      if (now >= step.until) {
        v.plan.shift();
        return true;
      }
      setAction(sim, v, 'sleep', undefined, v.at);
      return false;
    case 'wait':
      if (now >= step.until) {
        v.plan.shift();
        return true;
      }
      setAction(sim, v, step.action, undefined, v.at);
      return false;
    case 'work': {
      if (step.left === step.total && !beginWork(sim, v, step)) {
        clearPlan(sim, v);
        return true;
      }
      setAction(sim, v, step.action, step.node, v.at);
      if (v.hunger >= cfg.hungerStarving && (now & 1) === 1) return false; // rule 11: starving = half speed
      step.left--;
      if (step.action === 'chop' && step.node) {
        const t = S.trees[step.node.id];
        advanceChop(sim, t, Math.floor(((step.total - step.left) * chopNeed(t, cfg)) / step.total));
      }
      if (step.left <= 0) {
        v.plan.shift();
        finishWork(sim, v, step);
      }
      return false;
    }
    case 'repair': {
      const job = findJob(S, step.job);
      if (!job || (now >= step.until && job.priority > 0)) {
        v.plan.shift();
        return true;
      }
      setAction(sim, v, 'repair', undefined, job.place, job.id);
      job.workedMin++;
      v.workedToday = true;
      if (!v.embodied) {
        let rate = repairRate(cfg, job.missing);
        if (v.carry.wood <= 0) rate = rate >> 1; // rule 6: no timber = half rate
        if (usesTools(v.role) && !v.hasTool) rate = Math.floor(rate / cfg.noToolFactor);
        if (v.hunger >= cfg.hungerStarving) rate = rate >> 1;
        const done = Math.min(Math.max(1, rate), job.missing);
        job.missing -= done;
        chargeWood(sim, job, done);
        if (job.missing <= 0) {
          v.productive++;
          v.productiveToday++;
          closeJob(sim, job, false);
        }
      }
      return false;
    }
    case 'tidy': {
      if (untidyAt(S, step.place) <= 0 || now >= step.until) {
        v.plan.shift();
        return true;
      }
      setAction(sim, v, 'tidy', undefined, step.place);
      // A body does it in the world and reports each one; without one the minutes are the work.
      if (!v.embodied && --step.left <= 0) {
        step.left = cfg.tidyMinPerProp;
        tidyOne(sim, step.place, v.id);
      }
      return false;
    }
  }
}

function maybeInterrupt(sim: SimCore, v: Villager): void {
  const cfg = sim.config, now = sim.state.minute;
  if (v.hunger < cfg.hungerUrgent || now < v.nextFoodCheck || v.planKind === 'eat') return;
  if (v.planKind === 'jailed' || v.planKind === 'court') return; // nobody walks out of a cell or a hearing for a bun
  const head = v.plan[0];
  if (head && head.k === 'sleep' && v.hunger < cfg.hungerWake) return;
  if (v.pantryBread <= 0 && !nearestBread(sim, v)) {
    // Famine (rule 4): no bread anywhere. Nobody downs tools to search; work goes on, hungry.
    v.breadShort = true;
    v.nextFoodCheck = now + 30;
    return;
  }
  clearPlan(sim, v);
  v.nextFoodCheck = now + 120;
  planSnack(sim, v);
}

/** Advance one villager by one sim-minute. */
export function stepVillager(sim: SimCore, v: Villager): void {
  const S = sim.state, cfg = sim.config, now = S.minute;
  if ((now + v.id * 5) % cfg.hungerEvery === 0 && v.hunger < cfg.hungerMax) v.hunger++;
  if (v.hunger > S.stats.maxHunger) S.stats.maxHunger = v.hunger;
  if (v.hunger >= cfg.hungerStarving) S.stats.starvingMinutes++;
  if (v.hp < cfg.hpMax && v.koMinutes === 0 && now % 10 === 0) v.hp++;

  if (v.koMinutes > 0) {
    if (--v.koMinutes === 0) {
      v.hp = cfg.hpMax;
      setAction(sim, v, 'idle', undefined, v.at);
    }
    return;
  }
  if (v.travel) {
    if (!v.embodied && now >= v.travel.eta) arrive(sim, v, false);
    else if (now >= v.travel.deadline) arrive(sim, v, true);
    else return;
  }
  maybeInterrupt(sim, v);
  for (let guard = 0; guard < 16; guard++) {
    if (v.plan.length === 0) {
      releaseHolds(sim, v);
      planNext(sim, v);
    }
    if (!runStep(sim, v)) return;
  }
  // Too many instant steps in one minute: stand still until the next tick.
  setAction(sim, v, 'idle', undefined, v.at);
}

export { stockTotal };
