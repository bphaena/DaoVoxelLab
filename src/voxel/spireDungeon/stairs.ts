/** The wrap-around stair of one floor, and the cut it makes in the floor above. Pure. */
import { BlockId as B } from '../blocks';
import type { BlueprintBuilder, Paint } from '../prefabs/builder';
import { CarveAir, type Rotation } from '../prefabs/schema';
import { frame } from './kit';
import { PITCH, laneOf } from './layout';

export interface StairStyle {
  tread: Paint;
  mass: Paint;
  rail: B;
  post: B;
  lamp: B;
}

/** Treads are two deep. Six rise along one wall to a corner landing, five more along the next, then the floor above. */
const TREAD = 2;
const LANDING = 7;

/**
 * Authored climbing north along the east wall, then west along the north wall; `r` turns it.
 * `floor` is the floor layer it starts from, `h` the half-width of that storey.
 */
export function buildStair(b: BlueprintBuilder, floor: number, h: number, r: Rotation, s: StairStyle): void {
  const k = frame(b, r), a = laneOf(h), out = h - 1;
  // ---- first leg: solid masonry
  for (let i = 1; i < LANDING; i++) {
    const v = -a + 1 + TREAD * (LANDING - 1 - i), y = floor + i;
    k.box(a, floor + 1, v, out - 1, y - 1, v + 1, s.mass);
    k.box(a, y, v, out - 1, y, v + 1, s.tread);
    k.box(out, floor + 1, v, out, y + 1, v + 1, s.mass);
    k.box(a - 1, floor + 1, v, a - 1, y, v + 1, s.mass);
    k.box(a - 1, y + 1, v, a - 1, y + 1, v + 1, s.rail);
    if (i === 1 || i === 4) {
      k.box(a - 1, y + 1, v + 1, a - 1, y + 2, v + 1, s.post);
      k.put(a - 1, y + 3, v + 1, i === 1 ? s.lamp : B.GoldTrim);
    }
  }
  // ---- corner landing
  const top = floor + LANDING;
  k.box(a - 1, floor + 1, -out, out, top - 1, -a, s.mass);
  k.box(a, top, -out + 1, out - 1, top, -a, s.tread);
  k.box(a, top, -out, out, top + 1, -out, s.mass);
  k.box(out, top, -out, out, top + 1, -a, s.mass);
  k.box(a - 1, top, -out, a - 1, top, -a, s.mass);
  k.box(a - 1, top, -a + 1, a - 1, top + 2, -a + 1, s.post);
  k.put(a - 1, top + 3, -a + 1, B.GoldTrim);
  // ---- second leg: a flying flight on posts, open underneath
  for (let i = LANDING + 1; i < PITCH; i++) {
    const u = a - 1 - TREAD * (i - LANDING - 1), y = floor + i;
    k.box(u - 1, y + 1, -out + 1, u, floor + PITCH, -a, CarveAir);
    k.box(u - 1, y, -out + 1, u, y, -a, s.tread);
    k.box(u - 1, y - 1, -out, u, y - 1, -a + 1, s.mass);
    k.box(u - 1, y, -out, u, y + 1, -out, s.mass);
    k.box(u - 1, y, -a + 1, u, y + 1, -a + 1, s.rail);
    if (i % 2 === 0) {
      k.box(u - 1, floor + 1, -a + 1, u - 1, y - 2, -a + 1, s.post);
      k.put(u - 1, floor + 1, -a + 1, B.Stone);
      k.put(u - 1, y + 1, -a + 1, s.post);
    }
  }
  // ---- the well in the floor above: kerbed rail on the room side and at the blind end
  const deck = floor + PITCH, u0 = a - 1 - TREAD * (PITCH - 1 - LANDING) + 1;
  k.box(u0, deck + 1, -a + 1, a, deck + 1, -a + 1, s.rail);
  k.box(a, deck + 1, -out + 1, a, deck + 1, -a + 1, s.rail);
  for (const u of [u0, a]) {
    k.box(u, deck + 1, -a + 1, u, deck + 2, -a + 1, s.post);
    k.put(u, deck + 3, -a + 1, u === u0 ? s.lamp : B.GoldTrim);
  }
}
