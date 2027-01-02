/** Named places in and around the Post House. Pure data in local blueprint space; `place.ts` turns it with the building. */
import type { LocalCell, SocketSide } from '../prefabs/schema';
import { APRON, HALL, LOFT, MID } from './plan';

/** A feet cell and the way whoever stands on it faces (rotation 0). */
export interface PostAnchor extends LocalCell {
  facing: SocketSide;
}

/** Positions only: who stands there, and when, belongs to the game. */
export interface PostAnchors<A = PostAnchor> {
  /** In the street, at the foot of the path. */
  arrival: A;
  /** On the veranda, before the door. */
  entrance: A;
  /** At the counter, on the public's side. */
  customerSpot: A;
  /** Behind the counter, facing whoever comes in. */
  postmasterSpot: A;
  /** Behind the counter's other half, where post is sorted. */
  sortingCounter: A;
  /** In front of the letter racks. */
  parcelShelf: A;
  /** On the stool at the sealing desk. */
  sealingDesk: A;
  /** In the couriers' nook, beside the cot. */
  courierNook: A;
  /** Foot of the stairs, and their head in the loft. */
  stairsFoot: A;
  loftLanding: A;
  /** Where birds sit: two on the long perch in the loft, two on the ledges outside its hatches. Nobody walks there. */
  loftPerchSpots: readonly [A, A, A, A];
  /** A horse's place: under its saddle, nose to the rail. */
  hitchingPost: A;
}

const H = HALL + 1, L = LOFT + 1, A = APRON + 1;
const at = (x: number, y: number, z: number, facing: SocketSide): PostAnchor => ({ x, y, z, facing });

export const POST_ANCHORS: PostAnchors = {
  arrival: at(MID, A, 18, 'N'),
  entrance: at(MID, H, 14, 'N'),
  customerSpot: at(8, H, 9, 'N'),
  postmasterSpot: at(8, H, 7, 'S'),
  sortingCounter: at(6, H, 7, 'S'),
  parcelShelf: at(8, H, 4, 'N'),
  sealingDesk: at(5, H, 6, 'W'),
  courierNook: at(18, H, 6, 'N'),
  stairsFoot: at(16, H, 11, 'N'),
  loftLanding: at(14, L, 4, 'W'),
  loftPerchSpots: [at(7, LOFT + 5, 9, 'S'), at(11, LOFT + 5, 9, 'S'), at(6, 11, 12, 'S'), at(16, 11, 12, 'S')],
  hitchingPost: at(5, A, 18, 'N'),
};

/** The same anchors after `turn`. */
export const mapAnchors = (a: PostAnchors, turn: (p: PostAnchor) => PostAnchor): PostAnchors => {
  const [p, q, r, s] = a.loftPerchSpots;
  return {
    arrival: turn(a.arrival), entrance: turn(a.entrance), customerSpot: turn(a.customerSpot), postmasterSpot: turn(a.postmasterSpot),
    sortingCounter: turn(a.sortingCounter), parcelShelf: turn(a.parcelShelf), sealingDesk: turn(a.sealingDesk), courierNook: turn(a.courierNook),
    stairsFoot: turn(a.stairsFoot), loftLanding: turn(a.loftLanding), loftPerchSpots: [turn(p), turn(q), turn(r), turn(s)], hitchingPost: turn(a.hitchingPost),
  };
};
