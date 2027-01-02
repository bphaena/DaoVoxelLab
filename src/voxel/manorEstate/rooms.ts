/**
 * The manor's rooms and what a steward does in each. Pure data in local blueprint space; `place.ts`
 * turns it with the building. Anchors are positions only: who serves, and when, belongs to the game.
 */
import type { LocalCell, SocketSide } from '../prefabs/schema';
import { COURT, HALL, MID, SUITE, WING } from './plan';

/** A feet cell and the way whoever stands on it faces (rotation 0). */
export interface ManorAnchor extends LocalCell {
  facing: SocketSide;
}
/** Where a steward stands to light a lamp, and the lamp itself. */
export interface CandleSpot extends ManorAnchor {
  lamp: LocalCell;
}
/** An inclusive box of cells. */
export interface ManorBox {
  min: LocalCell;
  max: LocalCell;
}

export interface StewardAnchors {
  /** One per lamp in the room. */
  candleSpots: readonly CandleSpot[];
  /** Beside each table, facing it. */
  diningServiceSpots: readonly ManorAnchor[];
  /** Feet cells to sweep: some of them hold furniture. */
  tidyZone: ManorBox;
  /** Beside each berth, facing it. */
  bedSpots: readonly ManorAnchor[];
  /** In front of the hearth oven; null where there is none. */
  hearthSpot: ManorAnchor | null;
}

export type ManorZone = 'reception_hall' | 'master_suite' | 'kitchen_wing' | 'steward_wing' | 'gatehouse_court';
export type ManorRoomId =
  | 'grand_hall' | 'service_annex' | 'stair_hall' | 'master_bedchamber' | 'master_study' | 'dressing_room' | 'balcony'
  | 'kitchen' | 'pantry' | 'steward_quarters' | 'armory' | 'gatehouse' | 'courtyard';

export interface ManorRoom {
  id: ManorRoomId;
  name: string;
  zone: ManorZone;
  /** Inside the walls, from the floor's feet cells up to the last clear layer under the ceiling or its beams. */
  bounds: ManorBox;
  /** Where somebody sent to this room should arrive. */
  enter: ManorAnchor;
  stewardAnchors: StewardAnchors;
}

const H = HALL + 1, S = SUITE + 1, W = WING + 1, C = COURT + 1;
const at = (x: number, y: number, z: number, facing: SocketSide): ManorAnchor => ({ x, y, z, facing });
/** Standing right under a hanging lamp, or one step aside where a table is in the way. */
const lamp = (x: number, y: number, z: number, lampY: number, facing: SocketSide = 'N', dz = 0): CandleSpot => ({ x, y, z: z + dz, facing, lamp: { x, y: lampY, z } });
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): ManorBox => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });

/** `bounds` doubles as the tidy zone's floor plan; `work` lists what the room has. */
function room(id: ManorRoomId, name: string, zone: ManorZone, bounds: ManorBox, enter: ManorAnchor, work: Partial<Omit<StewardAnchors, 'tidyZone'>>): ManorRoom {
  const { min, max } = bounds;
  return {
    id, name, zone, bounds, enter,
    stewardAnchors: {
      candleSpots: work.candleSpots ?? [],
      diningServiceSpots: work.diningServiceSpots ?? [],
      tidyZone: { min, max: { x: max.x, y: min.y, z: max.z } },
      bedSpots: work.bedSpots ?? [],
      hearthSpot: work.hearthSpot ?? null,
    },
  };
}

export const MANOR_ROOMS: readonly ManorRoom[] = [
  room('grand_hall', 'Grand Reception & Dining Hall', 'reception_hall', box(13, H, 5, 35, 11, 16), at(MID, H, 15, 'N'), {
    candleSpots: [lamp(21, H + 1, 8, 11), lamp(27, H + 1, 8, 11), lamp(21, H, 13, 11), lamp(27, H, 13, 11), lamp(15, H, 10, 11), lamp(33, H, 10, 11)],
    diningServiceSpots: [at(15, H, 5, 'S'), at(15, H, 15, 'N'), at(33, H, 5, 'S'), at(33, H, 15, 'N'), at(MID, H + 1, 8, 'N')],
  }),
  room('service_annex', 'Service Annex', 'reception_hall', box(8, H, 4, 11, 12, 16), at(10, H, 15, 'N'), { candleSpots: [lamp(10, H, 8, 11)] }),
  room('stair_hall', 'Stair Hall', 'reception_hall', box(37, H, 4, 39, 13, 16), at(38, H, 16, 'N'), { candleSpots: [lamp(38, H, 15, 12)] }),
  room('master_bedchamber', 'Master Bedchamber', 'master_suite', box(16, S, 4, 28, 20, 13), at(26, S, 9, 'W'), {
    candleSpots: [lamp(18, S, 8, 19), lamp(27, S, 8, 19)],
    diningServiceSpots: [at(19, S, 12, 'W')],
    bedSpots: [at(20, S, 6, 'E'), at(24, S, 6, 'W')],
  }),
  room('master_study', 'Landing & Study', 'master_suite', box(30, S, 4, 35, 20, 13), at(34, S, 5, 'S'), { candleSpots: [lamp(33, S, 8, 19)] }),
  room('dressing_room', 'Dressing Room', 'master_suite', box(9, S, 4, 14, 20, 13), at(13, S, 9, 'W'), { candleSpots: [lamp(12, S, 8, 19)] }),
  room('balcony', 'Private Balcony', 'master_suite', box(9, S, 15, 39, 20, 16), at(MID, S, 16, 'S'), {
    candleSpots: [lamp(18, S, 16, 19, 'S'), lamp(30, S, 16, 19, 'S')],
    diningServiceSpots: [at(12, S, 15, 'W')],
  }),
  room('kitchen', 'Estate Kitchen', 'kitchen_wing', box(3, W, 24, 10, 9, 30), at(9, W, 27, 'W'), {
    candleSpots: [lamp(7, W, 28, 8)],
    hearthSpot: at(4, W, 26, 'N'),
  }),
  room('pantry', 'Pantry', 'kitchen_wing', box(3, W, 32, 10, 9, 38), at(9, W, 35, 'W'), { candleSpots: [lamp(7, W, 35, 8)] }),
  room('steward_quarters', 'Steward Quarters', 'steward_wing', box(38, W, 24, 45, 9, 30), at(39, W, 27, 'E'), {
    candleSpots: [lamp(41, W, 27, 8, 'N', 1)],
    diningServiceSpots: [at(41, W, 28, 'N')],
    bedSpots: [at(43, W, 25, 'E'), at(43, W, 29, 'E')],
  }),
  room('armory', 'Armory', 'steward_wing', box(38, W, 32, 45, 9, 38), at(39, W, 35, 'E'), { candleSpots: [lamp(41, W, 35, 8)] }),
  room('gatehouse', 'South Gatehouse', 'gatehouse_court', box(18, W, 39, 30, 9, 45), at(MID, W, 44, 'N'), {
    candleSpots: [lamp(MID, W, 41, 9), lamp(20, W, 45, 9, 'S'), lamp(28, W, 45, 9, 'S')],
  }),
  room('courtyard', 'Lotus Courtyard', 'gatehouse_court', box(15, C, 22, 33, 31, 38), at(MID, C, 37, 'N'), {}),
];

export interface ManorAnchors<A = ManorAnchor> {
  /** On the lowest step, in the street. */
  arrival: A;
  gate: A;
  /** Crown of the arched bridge. */
  bridge: A;
  /** On the terrace before the hall's great door. */
  hallDoor: A;
  /** Before the seat of honour, where a guest is received. */
  audience: A;
  /** Foot of the private stairs. */
  stairs: A;
  /** At the balcony rail, over the court. */
  balcony: A;
  /** Four posts for household staff with nothing to do. */
  attendants: readonly A[];
}

export const MANOR_ANCHORS: ManorAnchors = {
  arrival: at(MID, 1, 48, 'N'),
  gate: at(MID, W, 43, 'N'),
  bridge: at(MID, 5, 30, 'N'),
  hallDoor: at(MID, H, 19, 'N'),
  audience: at(MID, H, 11, 'N'),
  stairs: at(38, H, 16, 'N'),
  balcony: at(MID, S, 16, 'S'),
  attendants: [at(13, H, 19, 'S'), at(35, H, 19, 'S'), at(13, W, 31, 'E'), at(35, W, 31, 'W')],
};

/** A doorway to hang a door in, seen from outside: the feet cell in it and the way in. */
export interface ManorDoorway extends LocalCell {
  id: string;
  /** Facing inward. */
  inward: SocketSide;
  style: 'village_timber_door' | 'lacquer_pavilion_door' | 'fortress_iron_gate';
}

const door = (id: string, x: number, y: number, z: number, inward: SocketSide, style: ManorDoorway['style'] = 'lacquer_pavilion_door'): ManorDoorway => ({ id, x, y, z, inward, style });
/** Every framed doorway. The gate and the hall's middle bay are five wide and stand open. */
export const MANOR_DOORWAYS: readonly ManorDoorway[] = [
  door('hall_west', 16, H, 17, 'N'), door('hall_east', 32, H, 17, 'N'),
  door('service', 10, H, 17, 'N'), door('residence', 38, H, 17, 'N'),
  door('balcony', MID, S, 14, 'N'), door('bedchamber', 29, S, 9, 'W'), door('dressing_room', 15, S, 9, 'W'),
  door('kitchen', 11, W, 27, 'W', 'village_timber_door'), door('pantry', 11, W, 35, 'W', 'village_timber_door'), door('kitchen_pantry', 7, W, 31, 'S', 'village_timber_door'),
  door('steward_quarters', 37, W, 27, 'E', 'village_timber_door'), door('armory', 37, W, 35, 'E', 'fortress_iron_gate'), door('steward_armory', 41, W, 31, 'S', 'fortress_iron_gate'),
];
