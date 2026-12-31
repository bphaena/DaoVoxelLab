/**
 * Alarm maths with no scene in it (unit-tested headless): how loud the alarm bell is at a
 * distance, when it tolls again, and the words for a raid the player skipped past.
 */

/** The bell tolls when the alarm starts and `repeats` more times, `gap` real seconds apart, while it is still active. */
export const BELL = { gap: 12, repeats: 2, near: 30, far: 170, loud: 1, floor: 0.4 };

/** Bell volume for a listener `distance` voxels from the alarm's target: loud nearby, quieter far off, never silent. */
export function bellVolume(distance: number): number {
  if (!(distance > BELL.near)) return BELL.loud;
  if (distance >= BELL.far) return BELL.floor;
  return BELL.loud + ((BELL.floor - BELL.loud) * (distance - BELL.near)) / (BELL.far - BELL.near);
}

/**
 * When to toll. Feed it the active alarm's id (or null) once a frame; it answers true on the
 * frames a toll is due: at once for a new alarm, then every `gap` seconds for `repeats` more,
 * and never again once the alarm has ended.
 */
export class BellSchedule {
  private id: number | null = null;
  private left = 0;
  private timer = 0;

  update(dt: number, activeId: number | null): boolean {
    if (activeId === null) {
      this.id = null;
      return false;
    }
    if (activeId !== this.id) {
      this.id = activeId;
      this.left = BELL.repeats;
      this.timer = BELL.gap;
      return true;
    }
    if (this.left <= 0) return false;
    this.timer -= dt;
    if (this.timer > 0) return false;
    this.timer += BELL.gap;
    this.left--;
    return true;
  }
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "2 raiders slain, 6 bread lost": the two facts of a settled raid, from the sim's own numbers. */
export function raidOutcome(slain: number, bread: number, grain: number): string {
  const killed = slain > 0 ? `${count(slain, 'raider', 'raiders')} slain` : 'no raiders slain';
  const lost = bread > 0 && grain > 0 ? `${bread} bread and ${grain} grain lost` : bread > 0 ? `${bread} bread lost` : grain > 0 ? `${grain} grain lost` : 'nothing lost';
  return `${killed}, ${lost}`;
}

/** The Chronicle line for a raid a time skip settled. */
export function raidSettledLine(place: string, slain: number, bread: number, grain: number): string {
  return `The raid on the ${place} was settled without you: ${raidOutcome(slain, bread, grain)}`;
}

/** The same result as a banner. */
export function raidSettledToast(slain: number, bread: number, grain: number): string {
  return `RAID SETTLED WITHOUT YOU · ${raidOutcome(slain, bread, grain)}`;
}

/** One alarm that wants the HUD: a raid on a town, or a live ambush on a road. */
export interface AlertChoice {
  kind: 'raid' | 'ambush';
  /** A raid on the town the player is standing in. */
  here: boolean;
  /** The player's distance from it, in voxels. */
  distance: number;
  /** When it began (any clock, as long as later is larger). */
  since: number;
}

/**
 * The HUD shows one alarm at a time: a raid on the town you stand in before anything else,
 * otherwise the nearest, and of two as near as each other the one that began last.
 * Returns the index of the winner in `list`, or -1 for an empty list.
 */
export function pickAlert(list: readonly AlertChoice[]): number {
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    if (best < 0) {
      best = i;
      continue;
    }
    const a = list[i], b = list[best];
    const ah = a.kind === 'raid' && a.here, bh = b.kind === 'raid' && b.here;
    if (ah !== bh) {
      if (ah) best = i;
      continue;
    }
    if (a.distance < b.distance || (a.distance === b.distance && a.since > b.since)) best = i;
  }
  return best;
}
