/** The cast, plus the small helpers every villager uses: actions, plans, claims and travel legs. */
import type { PlaceId, VillageLayout } from './layout';
import type { Action, NodeRef, Role, Shift, SimConfig, SimCore, Step, Villager, VillageState } from './types';
import { emptyStock, stockTotal } from './goods';
import { rngInt } from './rng';
import { placePos } from './places';
import { setClaim } from './nodes';

export interface CastEntry {
  name: string;
  role: Role;
  shift: Shift;
  home: PlaceId;
  work: PlaceId;
}

/** Plan §3.2: 17 named villagers. */
export const CAST: readonly CastEntry[] = [
  { name: 'Elder Bai Songhe', role: 'chief', shift: 'day', home: 'hall', work: 'hall' },
  { name: 'Steward Wen Zhu', role: 'scribe', shift: 'day', home: 'scripture', work: 'hall' },
  { name: 'Auntie Mai Xiang', role: 'baker', shift: 'day', home: 'bakery', work: 'bakery' },
  { name: 'Tie Dachui', role: 'blacksmith', shift: 'day', home: 'forge', work: 'forge' },
  { name: 'Madam Hu', role: 'innkeeper', shift: 'late', home: 'inn', work: 'inn' },
  { name: 'Tian Da', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Tian Er', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'He Miao', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Lin Fu', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Lin Song', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Shi Tou', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Liang', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Mu Jiang', role: 'builder', shift: 'day', home: 'teahouse', work: 'barn' },
  { name: 'Zhu Ping', role: 'builder', shift: 'day', home: 'teahouse', work: 'barn' },
  { name: 'Captain Yue Feng', role: 'guard', shift: 'day', home: 'barracks', work: 'guardpost' },
  { name: 'Luo Gang', role: 'guard', shift: 'late', home: 'barracks', work: 'guardpost' },
  { name: 'Han Shan', role: 'guard', shift: 'night', home: 'barracks', work: 'guardpost' },
];

export const ROLE_PLURAL: Record<Role, string> = {
  chief: 'The Chief', scribe: 'The Scribe', baker: 'The Baker', blacksmith: 'The Blacksmith', innkeeper: 'The Innkeeper',
  farmer: 'Farmers', woodcutter: 'Woodcutters', miner: 'Miners', builder: 'Builders', guard: 'Guards',
};

/** Per-day flags (cleared at midnight). */
export const FLAG = {
  breakfast: 1,
  supper: 2,
  orders: 4,
  inspect: 8,
  stockAm: 16,
  board: 32,
  stockPm: 64,
  wages: 128,
} as const;

export function hasFlag(v: Villager, f: number): boolean {
  return (v.flags & f) !== 0;
}
export function setFlag(v: Villager, f: number): void {
  v.flags |= f;
}

export function usesTools(role: Role): boolean {
  return role === 'farmer' || role === 'woodcutter' || role === 'miner' || role === 'builder';
}

export function carryTotal(v: Villager): number {
  return stockTotal(v.carry);
}

export function createVillagers(layout: VillageLayout, cfg: SimConfig, rng: { rng: number }): Villager[] {
  const out: Villager[] = [];
  for (let i = 0; i < CAST.length; i++) {
    const c = CAST[i];
    const home = placePos(layout, c.home);
    out.push({
      id: i,
      name: c.name,
      role: c.role,
      shift: c.shift,
      home: c.home,
      work: c.work,
      pos: { x: home.x, z: home.z },
      at: c.home,
      travel: null,
      plan: [],
      planKind: 'none',
      action: 'idle',
      actionNode: null,
      actionPlace: c.home,
      jobId: -1,
      claim: null,
      hunger: 48 + rngInt(rng, 10),
      energy: 100,
      hp: cfg.hpMax,
      koMinutes: 0,
      coin: cfg.walletStart,
      owedWages: 0,
      paidDay: 0,
      taxDay: 0,
      pantryBread: cfg.initialPantry,
      carry: emptyStock(),
      hasTool: usesTools(c.role),
      toolWear: usesTools(c.role) ? rngInt(rng, cfg.toolLifeDays) : 0,
      workedToday: false,
      embodied: false,
      stuckCount: 0,
      patrolIdx: (i * 2) % Math.max(1, layout.patrol.length),
      flags: 0,
      flagsDay: 1,
      breadShort: false,
      nextFoodCheck: 0,
      lastChange: cfg.startMinute,
      productive: 0,
      productiveToday: 0,
      reliefMeals: 0,
      mealsEaten: 0,
    });
  }
  return out;
}

export function sameNode(a: NodeRef | null | undefined, b: NodeRef | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && a.id === b.id;
}

/** Change the visible action; emits `activity` only when something actually changed. */
export function setAction(sim: SimCore, v: Villager, action: Action, node?: NodeRef, place?: PlaceId | null, job?: number): void {
  const n = node ?? null, p = place ?? null;
  if (v.action === action && sameNode(v.actionNode, n) && v.actionPlace === p) return;
  v.action = action;
  v.actionNode = n ? { kind: n.kind, id: n.id } : null;
  v.actionPlace = p;
  v.lastChange = sim.state.minute;
  sim.emit({ type: 'activity', vid: v.id, action, node: n ?? undefined, place: p ?? undefined, job });
}

export function findJobIndex(S: VillageState, id: number): number {
  for (let i = 0; i < S.jobs.length; i++) if (S.jobs[i].id === id) return i;
  return -1;
}

/** Give up the reserved node and step off any build job. */
export function releaseHolds(sim: SimCore, v: Villager): void {
  if (v.claim) {
    setClaim(sim, v.claim, -1);
    v.claim = null;
  }
  if (v.jobId >= 0) {
    const ji = findJobIndex(sim.state, v.jobId);
    if (ji >= 0) {
      const job = sim.state.jobs[ji];
      const bi = job.builders.indexOf(v.id);
      if (bi >= 0) job.builders.splice(bi, 1);
      if (job.builders.length === 0 && job.state === 'claimed') job.state = 'open';
    }
    v.jobId = -1;
  }
}

/** Drop the current plan (a claim dies with its task). Does not cancel a travel leg in progress. */
export function clearPlan(sim: SimCore, v: Villager): void {
  releaseHolds(sim, v);
  v.plan = [];
  v.planKind = 'none';
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Sim-minutes to walk `dist` voxels (plan §2.2: straight line x detour / speed). */
export function travelMinutes(cfg: SimConfig, dist: number): number {
  return Math.max(1, Math.ceil((dist * cfg.detour * cfg.travelScale) / cfg.walkVoxelsPerMin));
}

/** Start a travel leg. Returns false (and arrives instantly) when already there. */
export function startTravel(sim: SimCore, v: Villager, step: Extract<Step, { k: 'go' }>): boolean {
  const now = sim.state.minute;
  const dist = distance(v.pos.x, v.pos.z, step.x, step.z);
  if (dist < 0.5) {
    v.pos.x = step.x;
    v.pos.z = step.z;
    v.at = step.place ?? (step.node ? null : v.at);
    return false;
  }
  const dur = travelMinutes(sim.config, dist);
  v.travel = {
    fromX: v.pos.x,
    fromZ: v.pos.z,
    x: step.x,
    z: step.z,
    place: step.place,
    node: step.node,
    purpose: step.purpose,
    start: now,
    eta: now + dur,
    deadline: now + dur + Math.max(sim.config.minDeadlineSlack, dur),
  };
  v.at = null;
  sim.emit({
    type: 'travel', vid: v.id, x: step.x, z: step.z, place: step.place, node: step.node,
    purpose: step.purpose, eta: v.travel.eta, deadline: v.travel.deadline,
  });
  setAction(sim, v, carryTotal(v) > 0 ? 'carry' : 'walk', step.node, step.place);
  return true;
}

/** Complete the current travel leg. `forced` = the body never confirmed, so the world must snap it. */
export function arrive(sim: SimCore, v: Villager, forced: boolean): void {
  const t = v.travel;
  if (!t) return;
  v.pos.x = t.x;
  v.pos.z = t.z;
  v.at = t.place ?? null;
  v.travel = null;
  if (forced) {
    sim.state.stats.forcedArrivals++;
    sim.emit({ type: 'forceArrive', vid: v.id, x: t.x, z: t.z, place: t.place, node: t.node });
  }
}

/** Where the sim believes a villager is right now (interpolated along the current leg). */
export function villagerPosition(v: Villager, minute: number): { x: number; z: number } {
  const t = v.travel;
  if (!t) return { x: v.pos.x, z: v.pos.z };
  const span = Math.max(1, t.eta - t.start);
  const f = Math.min(1, Math.max(0, (minute - t.start) / span));
  return { x: t.fromX + (t.x - t.fromX) * f, z: t.fromZ + (t.z - t.fromZ) * f };
}
