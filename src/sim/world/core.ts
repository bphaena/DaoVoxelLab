/** The handle the realm's modules pass around: plain state, the towns' sims, and the event queue. */
import type { VillageSim } from '../index';
import type { SettlementSpec, WorldEvent, WorldState } from './types';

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
