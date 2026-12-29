/** Time helpers. 1 tick = 1 sim-minute, 1 day = 1440 minutes, day 1 starts at minute 0. */
import type { Phase, Shift, SimConfig } from './types';

export const DAY = 1440;

export function dayOf(minute: number): number {
  return Math.floor(minute / DAY) + 1;
}

export function minuteOfDay(minute: number): number {
  return ((minute % DAY) + DAY) % DAY;
}

export function clockString(minute: number): string {
  const m = minuteOfDay(minute);
  const h = Math.floor(m / 60), mm = m % 60;
  return `${h < 10 ? '0' : ''}${h}:${mm < 10 ? '0' : ''}${mm}`;
}

/** Index of the schedule entry covering minute-of-day `m`. */
function phaseIndex(cfg: SimConfig, shift: Shift, m: number): number {
  const p = cfg.schedule[shift].phases;
  let idx = p.length - 1; // before the first start = the wrapped last entry
  for (let i = 0; i < p.length; i++) if (p[i][0] <= m) idx = i;
  return idx;
}

export function phaseOf(cfg: SimConfig, shift: Shift, minute: number): Phase {
  const p = cfg.schedule[shift].phases;
  return p[phaseIndex(cfg, shift, minuteOfDay(minute))][1];
}

/** Absolute minute at which the phase covering `minute` ends. */
export function phaseEnd(cfg: SimConfig, shift: Shift, minute: number): number {
  const p = cfg.schedule[shift].phases;
  const m = minuteOfDay(minute);
  const idx = phaseIndex(cfg, shift, m);
  const nextStart = p[(idx + 1) % p.length][0];
  let delta = nextStart - m;
  if (delta <= 0) delta += DAY;
  return minute + delta;
}

/** Next absolute minute (strictly after `minute`) whose minute-of-day equals `mod`. */
export function nextAt(minute: number, mod: number): number {
  let delta = mod - minuteOfDay(minute);
  if (delta <= 0) delta += DAY;
  return minute + delta;
}

/** Absolute minute of `mod` on the same day as `minute`. */
export function todayAt(minute: number, mod: number): number {
  return minute - minuteOfDay(minute) + mod;
}
