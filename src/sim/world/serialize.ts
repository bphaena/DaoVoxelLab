/** Realm save files: the world state plus every settlement's own save, as plain JSON. */
import { hashString } from '../rng';
import type { SaveFile } from '../serialize';
import type { SettlementSpec, WorldState } from './types';

/** A settlement's spec without its layout (the layout rides in the settlement's own save). */
export type SavedSpec = Omit<SettlementSpec, 'layout'>;

export interface WorldSave {
  format: 'dao-world-sim';
  version: 1;
  state: WorldState;
  specs: SavedSpec[];
  sims: SaveFile[];
}

export function parseWorldSave(json: string): WorldSave {
  const file = JSON.parse(json) as WorldSave;
  if (!file || file.format !== 'dao-world-sim') throw new Error('not a realm save');
  if (file.version !== 1) throw new Error(`unsupported realm save version ${String(file.version)}`);
  if (!file.state || !Array.isArray(file.sims) || !Array.isArray(file.specs)) throw new Error('realm save is incomplete');
  if (file.sims.length !== file.state.settlements.length || file.specs.length !== file.sims.length) {
    throw new Error('realm save: settlement count mismatch');
  }
  return file;
}

/** One fingerprint for the whole realm: the world state and every town's state hash. */
export function hashWorld(state: WorldState, simHashes: readonly string[]): string {
  return hashString(JSON.stringify(state) + '|' + simHashes.join('|'));
}
