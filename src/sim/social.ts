/**
 * Milestone 2 hook (plan §3.9): villagers will remember what they saw and form opinions.
 * Interfaces only — nothing in Milestone 1 reads or writes this beyond creating the empty state.
 */
import type { SocialState } from './types';

export interface MemoryEntry {
  minute: number;
  kind: string;
  a: number;
  b: number;
  note: string;
}

export interface Relation {
  a: number;
  b: number;
  affinity: number;
}

export function emptySocial(): SocialState {
  return { memory: [], relations: [] };
}
