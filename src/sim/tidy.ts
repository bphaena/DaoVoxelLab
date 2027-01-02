/**
 * Tidying. A loose prop knocked off its spot and still whole is untidy, not broken: the keeper
 * of the place rights it in shift time, with no wood and no coin. Only when nobody does within
 * `tidyDeadlineMin` does it become repair work for the builders, as a broken prop always is.
 *
 * The world (VillageRuntime) reports how many whole props of a place lie away; the tally lives
 * on the place (`PlaceState.untidy`) only while there is something to right, so a town nobody
 * has kicked a stool in keeps the state it always had.
 */
import type { PlaceId } from './layout';
import type { SimCore, SimReport, Untidy, Villager, VillageState } from './types';
import { inmateOf } from './justice';
import { placePos } from './places';
import { upsertJob } from './repair';

const keeps = (v: Villager, place: PlaceId): boolean => v.work === place && v.role !== 'builder' && v.role !== 'guard';

/** Whether anybody's work is keeping this place at all (in the cell or not). */
export function staffed(S: VillageState, place: PlaceId): boolean {
  for (let i = 0; i < S.villagers.length; i++) if (keeps(S.villagers[i], place)) return true;
  return false;
}

/** The keeper of a place: the first villager, by id, who works there, is no builder or guard and is not in the cell. */
export function keeperOf(S: VillageState, place: PlaceId): Villager | null {
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (keeps(v, place) && !inmateOf(S, v.id)) return v;
  }
  return null;
}

/** Whole props of this place waiting for its keeper. */
export function untidyAt(S: VillageState, place: PlaceId): number {
  return S.places[place]?.untidy?.count ?? 0;
}

/**
 * The world's count of untidy props at a place changed. A place nobody keeps takes no tally:
 * its props are the builders' from the start (the world counts whatever the tally does not).
 */
export function noteUntidy(sim: SimCore, r: Extract<SimReport, { type: 'untidy' }>): void {
  const S = sim.state, p = S.places[r.place];
  if (!p) return;
  const count = Math.max(0, Math.floor(r.count));
  if (count === 0) {
    delete p.untidy;
    return;
  }
  if (p.untidy) {
    p.untidy.count = count;
    return;
  }
  if (!staffed(S, r.place)) return;
  p.untidy = { count, since: S.minute, prefabId: r.prefabId, name: r.name, x: r.x, z: r.z, cost: Math.max(1, Math.floor(r.cost)) };
}

/** One prop is back on its spot. */
export function tidyOne(sim: SimCore, place: PlaceId, vid: number): void {
  const p = sim.state.places[place], u = p?.untidy;
  if (!p || !u) return;
  p.tidied = (p.tidied ?? 0) + 1;
  if (--u.count <= 0) delete p.untidy;
  const v = sim.state.villagers[vid];
  if (v) {
    v.productive++;
    v.productiveToday++;
  }
  sim.emit({ type: 'tidied', vid, place, left: p.untidy ? p.untidy.count : 0 });
}

/** What is left of a tally becomes repair work on the place's building: today's path, builders and all. */
function handOver(sim: SimCore, place: PlaceId, u: Untidy): void {
  const S = sim.state;
  delete S.places[place].untidy;
  let open = 0;
  for (let i = 0; i < S.jobs.length; i++) if (S.jobs[i].prefabId === u.prefabId) open = S.jobs[i].missing;
  upsertJob(sim, { mode: 'repair', prefabId: u.prefabId, name: u.name, kind: 'structure', place, x: u.x, z: u.z, missing: open + u.count * u.cost });
  sim.emit({ type: 'tidyHandedOver', place, prefabId: u.prefabId, count: u.count });
}

/** Per minute: nothing waits on a keeper for longer than `tidyDeadlineMin`. */
export function tickTidy(sim: SimCore): void {
  const S = sim.state, limit = sim.config.tidyDeadlineMin;
  for (const key in S.places) {
    const u = S.places[key].untidy;
    if (u && S.minute - u.since > limit) handOver(sim, key as PlaceId, u);
  }
}

/** Rule 7b: the keeper of an untidy place, on shift, puts it straight before the day's own work. */
export function planTidy(sim: SimCore, v: Villager, end: number): boolean {
  const S = sim.state;
  if (untidyAt(S, v.work) <= 0 || keeperOf(S, v.work) !== v) return false;
  const at = placePos(sim.layout, v.work);
  v.planKind = 'work';
  v.plan = [
    { k: 'go', x: at.x, z: at.z, place: v.work, purpose: 'tidy up' },
    { k: 'tidy', place: v.work, left: sim.config.tidyMinPerProp, until: end },
  ];
  return true;
}
