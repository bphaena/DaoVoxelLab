/**
 * Building ownership, access and inheritance — headless rules for the social sim and stealth.
 * No imports on purpose: `src/sim` may only depend on itself, so this file can move there as is.
 *
 * Every update returns a NEW record (the input is never mutated), so snapshots stay valid and
 * the state serialises as plain JSON.
 */

/** Same id the village sim uses for the player (villager ids are 0 and up). */
export const PLAYER_ACTOR_ID = -2;

/**
 * public      anyone, any time (inn, market, shrine)
 * residents   anyone by day; after dark only the people who live there (homes, workshops)
 * private     owner, heir, guests and the owner's faction; everyone else trespasses
 * restricted  owner and the explicit guest list only, faction or not (jail, treasury, vault)
 */
export type AccessLevel = 'public' | 'residents' | 'private' | 'restricted';

export type TransferReason = 'built' | 'bought' | 'inherited' | 'seized' | 'gifted';

export interface OwnershipEvent {
  day: number;
  from: number | null;
  to: number | null;
  /** `abandoned`: the owner died and nobody inherited. */
  reason: TransferReason | 'abandoned';
}

export interface BuildingOwnership {
  buildingId: number;
  blueprintId: string;
  /** null = unclaimed: controlled by `factionId` when there is one (the village), else by nobody. */
  ownerId: number | null;
  factionId: string | null;
  access: AccessLevel;
  /** Residents and guests the owner lets in. */
  allowedIds: number[];
  heirId: number | null;
  /** Oldest first. */
  history: OwnershipEvent[];
}

export type TrespassSeverity = 'none' | 'minor' | 'major';

export interface EntryVerdict {
  allowed: boolean;
  trespassSeverity: TrespassSeverity;
  /** Short plain sentence for barks, prompts and logs. */
  reason: string;
}

export interface OwnershipInit {
  buildingId: number;
  blueprintId: string;
  ownerId?: number | null;
  factionId?: string | null;
  access?: AccessLevel;
  allowedIds?: readonly number[];
  heirId?: number | null;
  /** Day of the opening history entry. Default 0. */
  day?: number;
}

/** Access a building starts with when nobody says otherwise. Keyed by catalog id. */
export const DEFAULT_ACCESS: Readonly<Record<string, AccessLevel>> = {
  woodland_cabin: 'residents',
  market_stall_row: 'public',
  bandit_watchtower: 'private',
  underground_crossroads: 'public',
  jail_barracks: 'restricted',
  smithy_workshop: 'residents',
  courtyard_teahouse: 'public',
  ascetic_mountain_cave: 'private',
  underground_cultivation_vault: 'restricted',
  sect_mountain_gate: 'public',
  palace_hall_wing: 'private',
  noble_riverside_manor: 'private',
};

export function createOwnership(init: OwnershipInit): BuildingOwnership {
  const ownerId = init.ownerId ?? null;
  return {
    buildingId: init.buildingId,
    blueprintId: init.blueprintId,
    ownerId,
    factionId: init.factionId ?? null,
    access: init.access ?? DEFAULT_ACCESS[init.blueprintId] ?? 'residents',
    allowedIds: [...new Set(init.allowedIds ?? [])],
    heirId: init.heirId ?? null,
    history: ownerId === null ? [] : [{ day: init.day ?? 0, from: null, to: ownerId, reason: 'built' }],
  };
}

const yes = (reason: string): EntryVerdict => ({ allowed: true, trespassSeverity: 'none', reason });
const no = (trespassSeverity: TrespassSeverity, reason: string): EntryVerdict => ({ allowed: false, trespassSeverity, reason });

/**
 * May this actor be inside right now? When not, the severity is what a witness reports:
 * `minor` gets you shouted at and shown the door, `major` is a break-in.
 */
export function canEnter(o: BuildingOwnership, actorId: number, actorFaction: string | null, isNight: boolean): EntryVerdict {
  if (o.ownerId === actorId) return yes('You own this place.');
  if (o.allowedIds.includes(actorId)) return yes('You are welcome here.');
  if (o.access === 'public') return yes('Open to everyone.');
  // Nobody holds it: an empty cave or a ruin is free to walk into.
  if (o.ownerId === null && o.factionId === null) return yes('Nobody claims this place.');

  const sameFaction = o.factionId !== null && o.factionId === actorFaction;
  const family = o.heirId === actorId;
  switch (o.access) {
    case 'residents':
      if (family) return yes('You are family here.');
      if (!isNight) return yes('Visitors are welcome by day.');
      return no(sameFaction ? 'minor' : 'major', 'The residents are asleep.');
    case 'private':
      if (family) return yes('You are family here.');
      if (sameFaction) return yes('Your faction holds this place.');
      return no(isNight ? 'major' : 'minor', isNight ? 'Breaking into a private place at night.' : 'This is private property.');
    case 'restricted':
      return no(sameFaction && !isNight ? 'minor' : 'major', 'Off limits without permission.');
  }
}

/**
 * Hand a building over. The old owner loses access, the new owner's name leaves the guest list,
 * and an heir who becomes the owner stops being the heir. Bought or seized buildings also drop
 * the old household: its guest list and heir no longer mean anything.
 */
export function transferOwnership(o: BuildingOwnership, newOwnerId: number | null, day: number, reason: TransferReason): BuildingOwnership {
  const cleanBreak = reason === 'bought' || reason === 'seized';
  return {
    ...o,
    ownerId: newOwnerId,
    allowedIds: cleanBreak ? [] : o.allowedIds.filter((id) => id !== newOwnerId && id !== o.ownerId),
    heirId: cleanBreak || o.heirId === newOwnerId ? null : o.heirId,
    history: [...o.history, { day, from: o.ownerId, to: newOwnerId, reason }],
  };
}

/**
 * The owner has died. The named heir inherits; with no heir (or an heir who is dead too) the
 * building becomes unclaimed and falls to its faction, e.g. the village.
 * `isAlive` lets the sim veto an heir who died first.
 */
export function onOwnerDeath(o: BuildingOwnership, day: number, isAlive: (id: number) => boolean = () => true): BuildingOwnership {
  if (o.ownerId === null) return o;
  if (o.heirId !== null && o.heirId !== o.ownerId && isAlive(o.heirId)) return transferOwnership(o, o.heirId, day, 'inherited');
  return {
    ...o,
    ownerId: null,
    heirId: null,
    allowedIds: o.allowedIds.filter((id) => id !== o.ownerId),
    history: [...o.history, { day, from: o.ownerId, to: null, reason: 'abandoned' }],
  };
}

/** Name (or clear) the heir. An owner cannot be their own heir. */
export function setHeir(o: BuildingOwnership, heirId: number | null): BuildingOwnership {
  return { ...o, heirId: heirId === o.ownerId ? null : heirId };
}

export function allowGuest(o: BuildingOwnership, actorId: number): BuildingOwnership {
  return o.allowedIds.includes(actorId) || o.ownerId === actorId ? o : { ...o, allowedIds: [...o.allowedIds, actorId] };
}

export function revokeGuest(o: BuildingOwnership, actorId: number): BuildingOwnership {
  return { ...o, allowedIds: o.allowedIds.filter((id) => id !== actorId) };
}
