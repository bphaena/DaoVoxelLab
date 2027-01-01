/**
 * realmSave: the realm half of a save file. Pure: imports only src/sim and src/bridge.
 *
 * A realm is three things that already know how to write themselves: the `WorldSim` (every
 * town's own sim nested in it: purse, pack, loadout, skills, Standing, jobs, heat, jail, the
 * carts on the road), the `WorldBridge` (the news between towns) and one `SocialBridge` per
 * town with a society (its facts, memories and feuds). This file packs the three into plain
 * data and stands them up again; the tests require the restored realm to run on to the same
 * hash as the one that was saved.
 */
import { restoreWorldSim, type WorldSim } from '../sim/world';
import { WorldBridge, type SavedWorldBridge, type WorldBridgeOptions } from './WorldBridge';

export interface RealmSaveData {
  /** `WorldSim.serialize()`, as data. */
  world: unknown;
  /** `WorldBridge.serialize()`, as data: the realm's news state and each town's society (null without one). */
  bridge: { state: unknown; towns: ({ social: unknown; bridge: unknown } | null)[] };
  /** The few things the host holds that the sims do not: the seed it rolled and how far into the minute the clock is. */
  host: { seed: number; acc: number };
}

export function saveRealm(world: WorldSim, wb: WorldBridge, host: { seed: number; acc: number }): RealmSaveData {
  const b = wb.serialize();
  return {
    world: JSON.parse(world.serialize()) as unknown,
    bridge: {
      state: JSON.parse(b.state) as unknown,
      towns: b.towns.map((t) => (t ? { social: JSON.parse(t.social) as unknown, bridge: JSON.parse(t.bridge) as unknown } : null)),
    },
    host: { seed: host.seed, acc: host.acc },
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Why this cannot be a realm save, or null. The sims check their own content when they are restored. */
export function checkRealmSave(data: unknown): string | null {
  if (!isObject(data)) return 'the realm section is missing';
  if (!isObject(data.world)) return 'the realm has no world';
  const b = data.bridge;
  if (!isObject(b) || !isObject(b.state) || !Array.isArray(b.towns)) return 'the realm has no news between its towns';
  for (const t of b.towns) if (t !== null && (!isObject(t) || !isObject(t.social) || !isObject(t.bridge))) return 'a town has lost its society';
  const h = data.host;
  if (!isObject(h) || typeof h.seed !== 'number' || !Number.isFinite(h.seed) || typeof h.acc !== 'number' || !(h.acc >= 0 && h.acc < 1)) return 'the realm has lost its clock';
  return null;
}

/**
 * A new `WorldSim` and `WorldBridge` exactly as saved. Nothing of the running realm is touched:
 * a save that cannot be restored throws here, before the caller has let go of anything.
 */
export function loadRealm(data: RealmSaveData, opts: Pick<WorldBridgeOptions, 'society'> = {}): { world: WorldSim; wb: WorldBridge } {
  const world = restoreWorldSim(JSON.stringify(data.world));
  const saved: SavedWorldBridge = {
    state: JSON.stringify(data.bridge.state),
    towns: data.bridge.towns.map((t) => (t ? { social: JSON.stringify(t.social), bridge: JSON.stringify(t.bridge) } : null)),
  };
  if (saved.towns.length !== world.settlements.length) throw new Error('the save has a society for a town that is not in its world');
  return { world, wb: new WorldBridge(world, { society: opts.society, saved }) };
}
