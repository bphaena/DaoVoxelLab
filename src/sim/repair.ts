/**
 * Build jobs. One job per damaged prefab (`mode: 'repair'`) or per blueprint (`mode: 'construct'`,
 * the Phase 2 hook) — both run through exactly the same pipeline: claim -> fetch wood -> walk -> place blocks.
 */
import type { PlaceId } from './layout';
import type { BuildJob, SimConfig, SimCore, Villager, VillageState } from './types';
import { consume } from './goods';
import { findJobIndex } from './villagers';

export function findJob(S: VillageState, id: number): BuildJob | null {
  const i = findJobIndex(S, id);
  return i >= 0 ? S.jobs[i] : null;
}

function findJobByPrefab(S: VillageState, prefabId: number): BuildJob | null {
  if (prefabId < 0) return null;
  for (let i = 0; i < S.jobs.length; i++) if (S.jobs[i].prefabId === prefabId) return S.jobs[i];
  return null;
}

function isWorkplace(S: VillageState, place: PlaceId): boolean {
  for (let i = 0; i < S.villagers.length; i++) if (S.villagers[i].work === place) return true;
  return false;
}

function basePriority(S: VillageState, kind: 'structure' | 'ground', place: PlaceId | null): 0 | 1 | 2 | 3 {
  if (kind === 'ground') return 3;
  if (place && isWorkplace(S, place)) return S.places[place] && !S.places[place].operational ? 0 : 1;
  return 2;
}

export interface JobSpec {
  mode: 'repair' | 'construct';
  prefabId: number;
  name: string;
  kind: 'structure' | 'ground';
  place: PlaceId | null;
  x: number;
  z: number;
  missing: number;
  priority?: 0 | 1 | 2 | 3;
}

/** Open a job, or update the existing one for the same prefab. `missing <= 0` closes it. */
export function upsertJob(sim: SimCore, spec: JobSpec): BuildJob | null {
  const S = sim.state;
  const missing = Math.max(0, Math.floor(spec.missing));
  const existing = findJobByPrefab(S, spec.prefabId);
  if (existing) {
    existing.missing = missing;
    if (spec.priority !== undefined && spec.priority < existing.priority) existing.priority = spec.priority;
    if (missing <= 0) closeJob(sim, existing, false);
    return existing;
  }
  if (missing <= 0) return null;
  const job: BuildJob = {
    id: S.nextJobId++,
    mode: spec.mode,
    prefabId: spec.prefabId,
    name: spec.name,
    kind: spec.kind,
    place: spec.place,
    x: spec.x,
    z: spec.z,
    missing,
    priority: spec.priority ?? basePriority(S, spec.kind, spec.place),
    state: 'open',
    builders: [],
    openedAt: S.minute,
    claimedAt: -1,
    workedMin: 0,
    woodAcc: 0,
  };
  S.jobs.push(job);
  S.stats.jobsOpened++;
  sim.emit({ type: 'jobOpened', job: cloneJob(job) });
  return job;
}

export function cloneJob(job: BuildJob): BuildJob {
  return { ...job, builders: job.builders.slice() };
}

export function closeJob(sim: SimCore, job: BuildJob, forced: boolean): void {
  const S = sim.state;
  const idx = findJobIndex(S, job.id);
  if (idx < 0) return;
  job.state = 'done';
  job.missing = 0;
  for (let i = 0; i < job.builders.length; i++) {
    const v = S.villagers[job.builders[i]];
    if (v && v.jobId === job.id) v.jobId = -1;
  }
  S.jobs.splice(idx, 1);
  S.stats.jobsClosed++;
  const age = S.minute - job.openedAt;
  if (age > S.stats.maxJobAgeMin) S.stats.maxJobAgeMin = age;
  if (forced) S.stats.forcedRepairs++;
  // Nothing left to fix at this place: it is whole again (the world re-reports if that is wrong).
  if (job.place && S.places[job.place] && !jobForPlace(S, job.place)) {
    S.places[job.place].integrity = 1000;
    S.places[job.place].operational = true;
  }
  sim.emit({ type: 'jobClosed', job: cloneJob(job), forced });
}

/** The job a free builder should take: lowest priority number, then oldest. */
export function pickJob(S: VillageState, maxBuilders: number): BuildJob | null {
  let best: BuildJob | null = null;
  for (let i = 0; i < S.jobs.length; i++) {
    const j = S.jobs[i];
    if (j.state === 'done' || j.builders.length >= maxBuilders) continue;
    if (!best || j.priority < best.priority || (j.priority === best.priority && j.openedAt < best.openedAt)) best = j;
  }
  return best;
}

export function jobForPlace(S: VillageState, place: PlaceId): BuildJob | null {
  for (let i = 0; i < S.jobs.length; i++) if (S.jobs[i].place === place && S.jobs[i].state !== 'done') return S.jobs[i];
  return null;
}

export function joinJob(sim: SimCore, v: Villager, job: BuildJob): void {
  if (job.builders.indexOf(v.id) < 0) job.builders.push(v.id);
  job.state = 'claimed';
  if (job.claimedAt < 0) job.claimedAt = sim.state.minute;
  v.jobId = job.id;
}

/** Charge wood for `voxels` placed: 1 wood per `repairVoxelsPerWood`, taken from builders on the job. Never blocks. */
export function chargeWood(sim: SimCore, job: BuildJob, voxels: number): void {
  const S = sim.state, per = sim.config.repairVoxelsPerWood;
  job.woodAcc += voxels;
  while (job.woodAcc >= per) {
    let payer: Villager | null = null;
    for (let i = 0; i < job.builders.length; i++) {
      const b = S.villagers[job.builders[i]];
      if (b && b.carry.wood > 0) {
        payer = b;
        break;
      }
    }
    if (!payer) {
      job.woodAcc = per - 1; // patched with scraps: slower (half rate), never stuck
      break;
    }
    payer.carry.wood--;
    consume(S, 'wood', 1);
    job.woodAcc -= per;
  }
}

/** Per-minute backstop (plan §3.7 rule 9): no job outlives 3 hours of builder attention, or a day unattended. */
export function tickJobs(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  for (let i = S.jobs.length - 1; i >= 0; i--) {
    const j = S.jobs[i];
    const slow = j.claimedAt >= 0 && S.minute - j.claimedAt >= cfg.repairBackstopMin;
    const stale = S.minute - j.openedAt >= cfg.jobMaxAgeMin;
    if (slow || stale) {
      sim.emit({ type: 'forceRepair', jobId: j.id, prefabId: j.prefabId });
      closeJob(sim, j, true);
    }
  }
}

/**
 * Voxels per minute one builder lays on a wound with `missing` voxels left: full speed on
 * rubble, slowing to careful finishing work (integer, so the headless sim and the embodied
 * builders agree).
 */
export function repairRate(cfg: SimConfig, missing: number): number {
  const ramp = Math.floor(missing / cfg.repairRampVoxels);
  return Math.max(cfg.repairFinishVoxelsPerMin, Math.min(cfg.repairVoxelsPerMin, ramp));
}
