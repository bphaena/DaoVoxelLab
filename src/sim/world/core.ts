/** The handle the realm's modules pass around: plain state, the towns' sims, and the event queue. */
import type { VillageSim } from '../index';
import { PLAYER } from '../types';
import type { MacroEvent, SettlementId, SettlementSpec, WorldEvent, WorldState } from './types';

export interface WorldCore {
  state: WorldState;
  /** One sim per settlement, indexed by `SettlementId` (same order as `state.settlements`). */
  sims: VillageSim[];
  specs: SettlementSpec[];
  emit(e: WorldEvent): void;
}

/** A town's daily wage bill: what its treasury must always be able to pay. */
export function wageReserve(sim: VillageSim): number {
  return sim.state.villagers.length * sim.config.wage;
}

/** The level trade never takes a treasury below. */
export function treasuryFloor(core: WorldCore, s: number): number {
  return Math.ceil(wageReserve(core.sims[s]) * core.state.trade.floorMult);
}

/** The Famine or Feast running in a town right now, if any. */
export function activeMacro(state: WorldState, s: SettlementId): MacroEvent | null {
  const list = state.macro;
  for (let i = 0; i < list.length; i++) if (list[i].active && list[i].settlement === s) return list[i];
  return null;
}

export function famineAt(state: WorldState, s: SettlementId): boolean {
  const m = activeMacro(state, s);
  return !!m && m.kind === 'famine';
}

/** The player holds the Chief's seat of this town (the only time the Chief Desk's realm actions are legal). */
export function playerIsChief(core: WorldCore, s: SettlementId): boolean {
  return !!core.sims[s] && core.sims[s].state.office.holder === PLAYER;
}

/** Bread and grain a town's stores hold, and what it means to keep. */
export function foodStock(sim: VillageSim): number {
  const S = sim.state;
  return S.places.barn.bin.bread + S.surplus.bread + S.places.barn.bin.grain + S.surplus.grain;
}

/** The town's ordinary food reserve (not one a Famine has raised). */
export function foodReserve(sim: VillageSim): number {
  return sim.config.reserve.bread + sim.config.reserve.grain;
}

/**
 * A town is hungry when a Famine grips it or its stores hold less than `relief.needPct` of its
 * food reserve. A hungry town is sold food on credit and no embargo is held against it.
 */
export function hungry(core: WorldCore, s: SettlementId): boolean {
  if (famineAt(core.state, s)) return true;
  const sim = core.sims[s];
  return foodStock(sim) * 100 < foodReserve(sim) * core.state.rules.relief.needPct;
}
