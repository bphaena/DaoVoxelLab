/** Every articulated fixture of the pack by id. Pure data. */
import { CANDLES, type CandleState } from './candles';
import { CHESTS, type ChestState } from './chests';
import { mahjongTable, type MahjongState } from './mahjongTable';
import type { FixtureDef } from './schema';

export const FIXTURES = [...CANDLES, ...CHESTS, mahjongTable] as const;
/** State type of each fixture, by id. */
export interface FixtureStates {
  brass_candelabra: CandleState;
  wall_candle_sconce: CandleState;
  pillar_wax_candle: CandleState;
  ironbound_storage_chest: ChestState;
  lacquer_wardrobe_chest: ChestState;
  mahjong_table: MahjongState;
}
export type FixtureId = keyof FixtureStates;

export function getFixture<K extends FixtureId>(id: K): FixtureDef<FixtureStates[K]> {
  const def = FIXTURES.find((f) => f.id === id);
  if (!def) throw new Error(`unknown fixture '${id}'`);
  return def as unknown as FixtureDef<FixtureStates[K]>;
}
