/**
 * Who saw it? The social engine never guesses: the 3D world tells it who was close enough, who
 * shared the room, and who had a clear line of sight. Pure (the world is a callback), so the
 * rules are unit-tested without a scene.
 */

export interface Onlooker {
  vid: number;
  x: number;
  y: number;
  z: number;
  /** Up, conscious and not asleep. */
  awake: boolean;
  /** Building the body is standing in, or null out of doors. */
  place: string | null;
}

export interface Scene {
  x: number;
  y: number;
  z: number;
  place: string | null;
}

export interface WitnessRules {
  /** Anyone this close notices, walls or not (noise). */
  near: number;
  /** Anyone this close with a clear line of sight notices. */
  far: number;
  /** Heard through the floor only this many blocks up or down. */
  nearHeight: number;
}

export const WITNESS: WitnessRules = { near: 8, far: 34, nearHeight: 6 };
/** Words carry less far than explosions. */
export const EARSHOT: WitnessRules = { near: 9, far: 9, nearHeight: 4 };

export type Sight = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

/** Villager ids who witnessed something at `scene`, nearest first. `skip` are never counted. */
export function pickWitnesses(scene: Scene, people: readonly Onlooker[], sight: Sight, rules: WitnessRules = WITNESS, skip: readonly number[] = []): number[] {
  const seen: { vid: number; d: number }[] = [];
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p.awake || skip.indexOf(p.vid) >= 0) continue;
    const d = Math.hypot(p.x - scene.x, p.z - scene.z), dy = Math.abs(p.y - scene.y);
    let saw = false;
    if (d <= rules.near && dy <= rules.nearHeight) saw = true;
    else if (scene.place !== null && p.place === scene.place) saw = true;
    else if (d <= rules.far && dy <= rules.far && sight(p.x, p.y + 1.5, p.z, scene.x, scene.y + 1, scene.z)) saw = true;
    if (saw) seen.push({ vid: p.vid, d });
  }
  seen.sort((a, b) => a.d - b.d || a.vid - b.vid);
  return seen.map((s) => s.vid);
}

export interface PlaceRect {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
}

/** The building a point is inside (footprint and storey), or null. */
export function placeAt(rects: readonly PlaceRect[], x: number, y: number, z: number): string | null {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x0 && x <= r.x1 + 1 && z >= r.z0 && z <= r.z1 + 1 && y >= r.y0 - 1 && y <= r.y1 + 1) return r.id;
  }
  return null;
}
