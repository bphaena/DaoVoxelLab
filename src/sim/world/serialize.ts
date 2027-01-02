/** Realm save files: the world state plus every settlement's own save, as plain JSON. */
import { hashString } from '../rng';
import type { ItemKey } from '../items';
import type { SaveFile } from '../serialize';
import { emptyItems, mintStarter } from './loadout';
import type { LoadoutState } from './loadout';
import { cleanSchools } from './schools';
import { cleanTechniques, emptyTechniques } from './techniques';
import { cleanPacks, freshPacks } from './trailPacks';
import type { ItemsState, SettlementSpec, WorldState } from './types';

/** A settlement's spec without its layout (the layout rides in the settlement's own save). */
export type SavedSpec = Omit<SettlementSpec, 'layout'>;

export interface WorldSave {
  format: 'dao-world-sim';
  version: 1;
  state: WorldState;
  specs: SavedSpec[];
  sims: SaveFile[];
}

export function parseWorldSave(json: string): WorldSave {
  const file = JSON.parse(json) as WorldSave;
  if (!file || file.format !== 'dao-world-sim') throw new Error('not a realm save');
  if (file.version !== 1) throw new Error(`unsupported realm save version ${String(file.version)}`);
  if (!file.state || !Array.isArray(file.sims) || !Array.isArray(file.specs)) throw new Error('realm save is incomplete');
  if (file.sims.length !== file.state.settlements.length || file.specs.length !== file.sims.length) {
    throw new Error('realm save: settlement count mismatch');
  }
  return file;
}

/** Everything the loadout added to the realm's state: the loadout, the item counts and the forge shelves. */
function gearJson(loadout: LoadoutState, items: ItemsState, shelves: readonly (readonly ItemKey[])[]): string {
  return JSON.stringify({ loadout, items, shelves });
}

/**
 * A save from before loadouts gets the starter kit, minted into fresh item books. `swordTier` is
 * the temper tier the old save's player had reached: the starter jian keeps that material.
 */
export function migrateWorldState(state: WorldState, swordTier: number): void {
  for (let i = 0; i < state.settlements.length; i++) if (!Array.isArray(state.settlements[i].shelf)) state.settlements[i].shelf = [];
  if (!state.items || !state.player.loadout) {
    state.items = emptyItems();
    state.player.loadout = mintStarter(state.items, swordTier);
    // Whatever a half-written save had on a shelf was never counted.
    for (let i = 0; i < state.settlements.length; i++) state.settlements[i].shelf = [];
  }
  // A save from before techniques, schools and trail packs starts with none of them; one that has
  // them is read through the same door, so a hand-edited file cannot carry a rune nobody taught.
  state.player.techniques = cleanTechniques(state.player.techniques);
  state.player.schools = cleanSchools(state.player.schools);
  state.wilds = { packs: cleanPacks(state.wilds?.packs) };
}

/** Everything techniques added to the realm's state: what the player knows, their schools, the trail packs. */
function artsJson(state: WorldState): string {
  return JSON.stringify({ techniques: state.player.techniques, schools: state.player.schools, wilds: state.wilds });
}

const PRISTINE_ARTS = JSON.stringify({ techniques: emptyTechniques(), schools: {}, wilds: { packs: freshPacks() } });

/**
 * One fingerprint for the whole realm: the world state and every town's state hash.
 *
 * The loadout, the item counts and the forge shelves are hashed apart from the rest and only once
 * they differ from a new realm's (the untouched starter kit, empty shelves). So a realm whose
 * player has never touched their gear hashes exactly as it did before gear existed, and any two
 * realms that differ in gear still hash differently.
 *
 * Techniques, schools and the trail packs are hashed the same way: apart, and only once the
 * player has learned, joined or cleared something.
 */
export function hashWorld(state: WorldState, simHashes: readonly string[]): string {
  const { items, wilds: _wilds, ...rest } = state;
  const { loadout, techniques: _techniques, schools: _schools, ...player } = state.player;
  const shelves: ItemKey[][] = [];
  const settlements = state.settlements.map((rec) => {
    const { shelf, ...r } = rec;
    shelves.push(shelf);
    return r;
  });
  const base = JSON.stringify({ ...rest, settlements, player }) + '|' + simHashes.join('|');
  const gear = gearJson(loadout, items, shelves);
  const fresh = emptyItems();
  const pristine = gearJson(mintStarter(fresh), fresh, shelves.map(() => []));
  const arts = artsJson(state);
  return hashString((gear === pristine ? base : base + '|' + gear) + (arts === PRISTINE_ARTS ? '' : '|' + arts));
}
