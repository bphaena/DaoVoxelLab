/** The few words the HUD says about an alarm. Pure, so the wording is unit-tested. */
import type { VillageAlert } from '../types';

/** What N does while an alarm is active: the village plate's skip hint reads "N: skip — settles the raid without you". */
export function skipHint(kind: VillageAlert['kind']): string {
  return `skip — settles the ${kind} without you`;
}

/** The alarm word on the village plate and over an on-screen target. */
export function alarmWord(kind: VillageAlert['kind']): string {
  return kind === 'ambush' ? 'AMBUSH' : 'RAID';
}

/** Edge-arrow caption: the target and how far it is in voxels ("Harvest Barn · 84"). */
export function pointerCaption(label: string, distance: number): string {
  return `${label} · ${Math.max(0, Math.round(distance))}`;
}
