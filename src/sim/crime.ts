/** Village alarm state (plan §4.1). Heat rises with witnessed crimes and cools by 1 per sim-minute. */
import type { AlarmLevel, PlaceId, SimCore } from './types';
import { phaseOf } from './clock';
import { placePos } from './places';
import { clearPlan, distance, villagerPosition } from './villagers';

export function alarmLevel(sim: SimCore, heat: number): AlarmLevel {
  return heat >= sim.config.crimeHostile ? 'hostile' : heat >= sim.config.crimeWarned ? 'warned' : 'calm';
}

function syncLevel(sim: SimCore): void {
  const c = sim.state.crime;
  const level = alarmLevel(sim, c.heat);
  if (level !== c.level) {
    c.level = level;
    sim.emit({ type: 'alarmChanged', level, heat: c.heat });
    // All clear: anyone who ran indoors from the fight comes back out (a raid keeps them in).
    if (level === 'calm' && !sim.state.cave.raid) endShelter(sim);
  }
}

/**
 * Civilians (never guards) within `radius` of a danger point - or at / bound for `place` - run
 * home and bar the door until `until`. Their work stops: violence costs the village real output.
 */
export function shelterNear(sim: SimCore, x: number, z: number, radius: number, until: number, place?: PlaceId): number {
  const S = sim.state;
  let n = 0;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.role === 'guard' || v.koMinutes > 0 || v.action === 'sleep' || v.planKind === 'shelter' || v.planKind === 'jailed') continue;
    const p = villagerPosition(v, S.minute);
    const near = distance(p.x, p.z, x, z) <= radius;
    const bound = !!place && (v.at === place || (!!v.travel && v.travel.place === place));
    if (!near && !bound) continue;
    const home = placePos(sim.layout, v.home);
    clearPlan(sim, v);
    v.planKind = 'shelter';
    v.plan = [{ k: 'go', x: home.x, z: home.z, place: v.home, purpose: 'shelter' }, { k: 'wait', until, action: 'idle' }];
    n++;
  }
  return n;
}

export function endShelter(sim: SimCore): void {
  const S = sim.state;
  for (let i = 0; i < S.villagers.length; i++) if (S.villagers[i].planKind === 'shelter') clearPlan(sim, S.villagers[i]);
}

export function addHeat(sim: SimCore, amount: number): void {
  const c = sim.state.crime;
  c.heat = Math.max(0, Math.min(100, c.heat + amount));
  syncLevel(sim);
}

export function tickCrime(sim: SimCore): void {
  const S = sim.state, c = S.crime;
  if (c.heat <= 0 || S.minute < c.holdUntil) return;
  if (S.minute % Math.max(1, sim.config.crimeCoolEvery) !== 0) return;
  // Standing (donations, raid defence) buys forgiveness: the village cools down faster.
  const per = sim.config.standingPerCool;
  const cool = 1 + (per > 0 ? Math.min(3, Math.floor(S.player.standing / per)) : 0);
  c.heat = Math.max(0, c.heat - cool);
  syncLevel(sim);
}

/** The guards can still see the culprit: heat does not cool for `minutes`. */
export function holdHeat(sim: SimCore, minutes: number): void {
  const S = sim.state;
  if (S.crime.heat <= 0) return;
  S.crime.holdUntil = Math.max(S.crime.holdUntil, S.minute + Math.max(0, Math.min(120, Math.floor(minutes))));
}

/** The culprit has been dealt with (knocked down, or the world was reset): all is forgiven. */
export function clearHeat(sim: SimCore): void {
  const c = sim.state.crime;
  c.heat = 0;
  c.holdUntil = 0;
  syncLevel(sim);
}

/** A villager saw a crime: heat goes up and every guard on duty walks over to look. */
export function witness(sim: SimCore, crime: 'vandalism' | 'assault', x: number, z: number, vid?: number): void {
  const S = sim.state, cfg = sim.config, c = S.crime;
  c.lastCrimeMinute = S.minute;
  c.x = x;
  c.z = z;
  c.incidents++;
  if (vid !== undefined && S.villagers[vid]) sim.emit({ type: 'shout', vid, kind: 'alarm', x, z });
  addHeat(sim, crime === 'assault' ? cfg.crimeAssault : cfg.crimeVandalism);
  // A real fight in the street: the neighbours get indoors.
  if (c.level === 'hostile') shelterNear(sim, x, z, cfg.raidShelterRadius, S.minute + cfg.shelterMin);
  for (let i = 0; i < S.villagers.length; i++) {
    const g = S.villagers[i];
    if (g.role !== 'guard' || g.koMinutes > 0 || g.planKind === 'investigate' || g.planKind === 'defend') continue;
    if (phaseOf(cfg, g.shift, S.minute) !== 'work') continue;
    clearPlan(sim, g);
    g.planKind = 'investigate';
    g.plan = [
      { k: 'go', x, z, purpose: 'investigate' },
      { k: 'work', action: 'investigate', total: cfg.investigateMin, left: cfg.investigateMin },
    ];
  }
}
