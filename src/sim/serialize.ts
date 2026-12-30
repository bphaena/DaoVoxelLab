/** Save / load / hash. The whole sim is plain data, so this is just JSON. */
import type { SimConfig, VillageState } from './types';
import type { VillageLayout } from './layout';
import { hashString } from './rng';

export interface SaveFile {
  format: 'dao-village-sim';
  version: 1;
  state: VillageState;
  config: SimConfig;
  /** Only present when the sim was created with a non-default layout. */
  layout: VillageLayout | null;
}

export function serializeSim(state: VillageState, config: SimConfig, layout: VillageLayout | null): string {
  const file: SaveFile = { format: 'dao-village-sim', version: 1, state, config, layout };
  return JSON.stringify(file);
}

export function parseSave(json: string): SaveFile {
  const file = JSON.parse(json) as SaveFile;
  if (!file || file.format !== 'dao-village-sim' || file.version !== 1 || !file.state || !file.config) {
    throw new Error('Not a village sim save (or an unsupported version)');
  }
  if (!file.state.cave || !file.state.audit.stolen || !file.state.player.loot) {
    throw new Error('This village save predates the monster cave and cannot be loaded');
  }
  return file;
}

export function hashState(state: VillageState): string {
  return hashString(JSON.stringify(state));
}
