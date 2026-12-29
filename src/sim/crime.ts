/** Village alarm state (plan §4.1). Heat rises with witnessed crimes and cools by 1 per sim-minute. */
import type { AlarmLevel, SimCore } from './types';
import { phaseOf } from './clock';
import { clearPlan } from './villagers';

export function alarmLevel(sim: SimCore, heat: number): AlarmLevel {
  return heat >= sim.config.crimeHostile ? 'hostile' : heat >= sim.config.crimeWarned ? 'warned' : 'calm';
}

function syncLevel(sim: SimCore): void {
  const c = sim.state.crime;
  const level = alarmLevel(sim, c.heat);
  if (level !== c.level) {
    c.level = level;
    sim.emit({ type: 'alarmChanged', level, heat: c.heat });
  }
}

export function addHeat(sim: SimCore, amount: number): void {
  const c = sim.state.crime;
  c.heat = Math.max(0, Math.min(100, c.heat + amount));
  syncLevel(sim);
}

export function tickCrime(sim: SimCore): void {
  const c = sim.state.crime;
  if (c.heat <= 0) return;
  c.heat--;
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
  for (let i = 0; i < S.villagers.length; i++) {
    const g = S.villagers[i];
    if (g.role !== 'guard' || g.koMinutes > 0 || g.planKind === 'investigate') continue;
    if (phaseOf(cfg, g.shift, S.minute) !== 'work') continue;
    clearPlan(sim, g);
    g.planKind = 'investigate';
    g.plan = [
      { k: 'go', x, z, purpose: 'investigate' },
      { k: 'work', action: 'investigate', total: cfg.investigateMin, left: cfg.investigateMin },
    ];
  }
}
