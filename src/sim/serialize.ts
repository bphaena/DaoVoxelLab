/** Save / load / hash. The whole sim is plain data, so this is just JSON. */
import type { SettlementFeatures, SimConfig, VillageState } from './types';
import type { VillageLayout } from './layout';
import { hashString } from './rng';

export interface SaveFile {
  format: 'dao-village-sim';
  version: 1;
  state: VillageState;
  config: SimConfig;
  /** Only present when the sim was created with a non-default layout. */
  layout: VillageLayout | null;
  /** Settlement identity. Absent in saves from before settlements (then: id 0, Emerald Hollow, with a cave). */
  meta?: SaveMeta;
}

export interface SaveMeta {
  id: number;
  name: string;
  features: SettlementFeatures;
}

export function saveFile(state: VillageState, config: SimConfig, layout: VillageLayout | null, meta: SaveMeta): SaveFile {
  return { format: 'dao-village-sim', version: 1, state, config, layout, meta };
}

export function serializeSim(state: VillageState, config: SimConfig, layout: VillageLayout | null, meta: SaveMeta): string {
  return JSON.stringify(saveFile(state, config, layout, meta));
}

export function parseSave(json: string): SaveFile {
  return checkSave(JSON.parse(json) as SaveFile);
}

export function checkSave(file: SaveFile): SaveFile {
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
