/**
 * The monster cave, as the village sim sees it (plan §4.2 / §4.2a): how many monsters each
 * chamber still holds, when a cleared chamber refills, and the food raids that set out from the
 * cave mouth while anything lives down there.
 *
 * Pure and deterministic. A raid is resolved one of two ways:
 *   - LIVE     the 3D world claims it (`raidLive`), puts real raiders on the road and reports
 *              every theft (`raidSteal`), recovery (`raidRecover`) and kill (`monsterSlain`);
 *   - HEADLESS nobody is watching, so after `raidHeadlessMin` a guards-vs-pack dice roll decides
 *              how many raiders reach the bin. The loss is bounded either way.
 * Stolen food leaves the books through `audit.stolen`, so the goods audit still balances.
 */
import type { CaveState, ChamberId, Loot, MonsterKind, PlaceId, RaidState, SimCore } from './types';
import { DAY, dayOf, minuteOfDay } from './clock';
import { rngInt } from './rng';
import { placeName, placePos } from './places';
import { clearPlan } from './villagers';
import { shelterNear } from './crime';
import { addXp } from './player';
import { EMERALD_CAVE_MOUTH } from './layouts/emeraldHollow';

export const CHAMBER_IDS: readonly ChamberId[] = ['grotto', 'camp', 'hall'];
/** Emerald Hollow's cave mouth. Other settlements: `layout.caveMouth` (none = no cave). */
export const CAVE_MOUTH = EMERALD_CAVE_MOUTH;
const DEFAULT_RAID_TARGETS: readonly PlaceId[] = ['barn', 'bakery'];

/** True unless the settlement was founded without a monster cave. */
export function hasCave(sim: SimCore): boolean {
  return !sim.features || sim.features.cave;
}

/** A raid that never comes (JSON-safe "never"). */
export const NO_RAID = Number.MAX_SAFE_INTEGER;

/** The bins a raid may go for: layout data, minus anything this settlement does not have. */
function raidTargets(sim: SimCore): readonly PlaceId[] {
  const wanted = sim.layout.raidTargets && sim.layout.raidTargets.length > 0 ? sim.layout.raidTargets : DEFAULT_RAID_TARGETS;
  const out: PlaceId[] = [];
  for (let i = 0; i < wanted.length; i++) if (sim.state.places[wanted[i]]) out.push(wanted[i]);
  return out;
}

/** `enabled: false` (a settlement without a cave) gives an empty census and no raid, ever. */
export function createCave(sim: { config: SimCore['config'] }, startMinute: number, enabled = true): CaveState {
  const cfg = sim.config;
  if (!enabled) {
    return { chambers: [], playerInside: false, nextRaidAt: NO_RAID, raid: null, nextRaidId: 1, raids: 0, raidsRepelled: 0, kills: 0, last: null };
  }
  return {
    chambers: CHAMBER_IDS.map((id) => ({ id, total: cfg.chamberSize[id], alive: cfg.chamberSize[id], clearedAt: -1, respawns: 0 })),
    playerInside: false,
    nextRaidAt: (cfg.raidFirstDay - 1) * DAY + cfg.raidDawnAt > startMinute ? (cfg.raidFirstDay - 1) * DAY + cfg.raidDawnAt : startMinute + DAY,
    raid: null,
    nextRaidId: 1,
    raids: 0,
    raidsRepelled: 0,
    kills: 0,
    last: null,
  };
}

export function chamberOf(C: CaveState, id: ChamberId) {
  for (let i = 0; i < C.chambers.length; i++) if (C.chambers[i].id === id) return C.chambers[i];
  return null;
}

/** Raiders come from the grotto and the camp; an empty cave sends nobody. */
export function caveActive(C: CaveState): boolean {
  for (let i = 0; i < C.chambers.length; i++) if (C.chambers[i].id !== 'hall' && C.chambers[i].alive > 0) return true;
  return false;
}

function foodAt(sim: SimCore, place: PlaceId): number {
  const bin = sim.state.places[place].bin;
  return bin.bread + bin.grain;
}

function scheduleNext(sim: SimCore): void {
  const S = sim.state, cfg = sim.config, C = S.cave;
  const span = Math.max(0, cfg.raidEveryMax - cfg.raidEveryMin);
  const days = cfg.raidEveryMin + (span > 0 ? rngInt(S, span + 1) : 0);
  const at = rngInt(S, 2) === 0 ? cfg.raidDawnAt : cfg.raidDuskAt;
  C.nextRaidAt = (dayOf(S.minute) - 1 + Math.max(1, days)) * DAY + at;
}

/** Send the pack out. Returns false when the cave is empty or a raid is already on the road. */
export function startRaid(sim: SimCore, forced = false): boolean {
  const S = sim.state, cfg = sim.config, C = S.cave;
  if (!hasCave(sim)) return false;
  if (C.raid) return false;
  if (!forced && !caveActive(C)) return false;
  const targets = raidTargets(sim);
  if (targets.length === 0) return false;
  const span = Math.max(0, cfg.raidSizeMax - cfg.raidSizeMin);
  const size = cfg.raidSizeMin + (span > 0 ? rngInt(S, span + 1) : 0);
  const slimes = Math.min(size - 1, 1 + rngInt(S, 2));
  let target = targets[0];
  for (let i = 1; i < targets.length; i++) if (foodAt(sim, targets[i]) > foodAt(sim, target)) target = targets[i];
  const raid: RaidState = {
    id: C.nextRaidId++, startedAt: S.minute, target, goblins: size - slimes, slimes, live: false,
    resolveAt: S.minute + cfg.raidHeadlessMin, slain: 0, playerKills: 0, stolenBread: 0, stolenGrain: 0,
  };
  C.raid = raid;
  C.raids++;
  const at = placePos(sim.layout, target);
  const until = S.minute + cfg.raidLiveMaxMin;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.koMinutes > 0 || v.role !== 'guard') continue;
    {
      // Every guard answers the bell, on shift or not.
      clearPlan(sim, v);
      v.planKind = 'defend';
      v.plan = [{ k: 'go', x: at.x, z: at.z, purpose: 'defend' }, { k: 'wait', until, action: 'investigate' }];
    }
  }
  // Civilians near the granary run home and bar the door until it is over (their work pauses).
  shelterNear(sim, at.x, at.z, cfg.raidShelterRadius, until, target);
  sim.emit({ type: 'raidStarted', id: raid.id, target, goblins: raid.goblins, slimes: raid.slimes, x: at.x, z: at.z });
  return true;
}

/** One raider reaches the bin: up to `raidStealPer` bread, then grain, leaves the books. */
export function raidSteal(sim: SimCore): { bread: number; grain: number } {
  const S = sim.state, raid = S.cave.raid;
  if (!raid) return { bread: 0, grain: 0 };
  const bin = S.places[raid.target].bin;
  let room = sim.config.raidStealPer;
  const bread = Math.min(room, bin.bread);
  room -= bread;
  const grain = Math.min(room, bin.grain);
  if (bread + grain <= 0) return { bread: 0, grain: 0 };
  bin.bread -= bread;
  bin.grain -= grain;
  S.audit.stolen.bread += bread;
  S.audit.stolen.grain += grain;
  raid.stolenBread += bread;
  raid.stolenGrain += grain;
  S.stats.stolenFood += bread + grain;
  sim.emit({ type: 'stockChanged' });
  return { bread, grain };
}

/** A sack was won back before it reached the cave: the food returns to the bin it came from. */
export function raidRecover(sim: SimCore, place: PlaceId, bread: number, grain: number): void {
  const S = sim.state, a = S.audit.stolen;
  const b = Math.max(0, Math.min(Math.floor(bread), a.bread));
  const g = Math.max(0, Math.min(Math.floor(grain), a.grain));
  if (b + g <= 0) return;
  const bin = (S.places[place] ?? S.places.barn).bin;
  bin.bread += b;
  bin.grain += g;
  a.bread -= b;
  a.grain -= g;
  S.stats.stolenFood -= b + g;
  const raid = S.cave.raid;
  if (raid) {
    raid.stolenBread = Math.max(0, raid.stolenBread - b);
    raid.stolenGrain = Math.max(0, raid.stolenGrain - g);
  }
  sim.emit({ type: 'stockChanged' });
}

/** Nobody is watching: guards on their feet each stop one or two raiders; the rest reach the bin. */
function resolveHeadless(sim: SimCore, raid: RaidState, remaining: number): void {
  const S = sim.state;
  let stopped = 0;
  for (let i = 0; i < S.villagers.length; i++) {
    const g = S.villagers[i];
    if (g.role !== 'guard' || g.koMinutes > 0) continue;
    stopped += 1 + rngInt(S, 2);
    // A scuffle costs a little blood, never a life.
    g.hp = Math.max(20, g.hp - rngInt(S, 30));
  }
  stopped = Math.min(remaining, stopped);
  raid.slain += stopped;
  for (let k = stopped; k < remaining; k++) raidSteal(sim);
}

export function endRaid(sim: SimCore): void {
  const S = sim.state, C = S.cave, raid = C.raid;
  if (!raid) return;
  const size = raid.goblins + raid.slimes;
  const stolen = raid.stolenBread + raid.stolenGrain;
  const repelled = stolen === 0;
  if (repelled) C.raidsRepelled++;
  C.last = { id: raid.id, day: dayOf(S.minute), target: raid.target, size, slain: raid.slain, stolen, repelled, live: raid.live };
  C.raid = null;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.planKind === 'defend' || (v.planKind === 'shelter' && S.crime.level !== 'hostile')) clearPlan(sim, v);
  }
  if (raid.playerKills > 0) {
    S.player.standing += repelled ? 4 : 2;
    addXp(sim, sim.config.xpRaidRepelled, repelled ? 'raid repelled' : 'raid defence');
  }
  scheduleNext(sim);
  sim.emit({
    type: 'raidEnded', id: raid.id, target: raid.target, size, slain: raid.slain, stolen,
    stolenBread: raid.stolenBread, stolenGrain: raid.stolenGrain, repelled, live: raid.live,
  });
}

export function tickCave(sim: SimCore): void {
  if (!hasCave(sim)) return; // no cave: no census, no respawns, no raids
  const S = sim.state, cfg = sim.config, C = S.cave;
  // Chambers refill behind the player's back, never in front of them.
  if (!C.playerInside) {
    for (let i = 0; i < C.chambers.length; i++) {
      const ch = C.chambers[i];
      if (ch.alive > 0 || ch.clearedAt < 0) continue;
      const days = ch.id === 'hall' ? cfg.bossRespawnDays : cfg.chamberRespawnDays;
      if (S.minute - ch.clearedAt < days * DAY) continue;
      ch.alive = ch.total;
      ch.clearedAt = -1;
      ch.respawns++;
      sim.emit({ type: 'caveRespawn', chamber: ch.id });
    }
  }
  const raid = C.raid;
  if (raid) {
    for (let i = 0; i < S.villagers.length; i++) if (S.villagers[i].planKind === 'shelter') S.stats.shelterMinutes++;
    if (!raid.live && S.minute >= raid.resolveAt) {
      resolveHeadless(sim, raid, raid.goblins + raid.slimes - raid.slain);
      endRaid(sim);
    } else if (raid.live && S.minute >= raid.resolveAt) {
      endRaid(sim);
    }
    return;
  }
  if (!cfg.raidsEnabled || S.minute < C.nextRaidAt) return;
  if (!startRaid(sim)) scheduleNext(sim); // the cave is empty: nobody to send, try again later
}

/** The 3D world has real raiders on the road: no dice roll, only the backstop. */
export function raidLive(sim: SimCore, id: number): void {
  const S = sim.state, raid = S.cave.raid;
  if (!raid || raid.id !== id) return;
  raid.live = true;
  raid.resolveAt = raid.startedAt + sim.config.raidLiveMaxMin;
}

/** The 3D world stopped watching mid-raid (time skip): the survivors are settled by the roll. */
export function raidAbandon(sim: SimCore, id: number, remaining: number): void {
  const raid = sim.state.cave.raid;
  if (!raid || raid.id !== id) return;
  raid.live = false;
  resolveHeadless(sim, raid, Math.max(0, Math.min(raid.goblins + raid.slimes, Math.floor(remaining))));
  endRaid(sim);
}

export interface SlainInfo {
  kind: MonsterKind;
  /** Chamber the monster belonged to; omit for raiders and split-off minis. */
  chamber?: ChamberId;
  raid?: boolean;
  byPlayer: boolean;
}

/**
 * A monster died in the 3D world. Updates the chamber census, pays martial XP for the player's
 * kills and rolls the drop (seeded: the same kills in the same order drop the same loot).
 */
export function monsterSlain(sim: SimCore, info: SlainInfo): Loot {
  const S = sim.state, cfg = sim.config, C = S.cave;
  C.kills++;
  if (info.chamber) {
    const ch = chamberOf(C, info.chamber);
    if (ch && ch.alive > 0) {
      ch.alive--;
      if (ch.alive === 0) {
        ch.clearedAt = S.minute;
        sim.emit({ type: 'chamberCleared', chamber: ch.id });
      }
    }
  }
  const raid = C.raid;
  if (info.raid && raid) {
    raid.slain++;
    if (info.byPlayer) raid.playerKills++;
  }
  const loot: Loot = { ore: 0, shards: 0, cores: 0 };
  switch (info.kind) {
    case 'slime':
      loot.shards = rngInt(S, 2);
      break;
    case 'mini':
      break;
    case 'goblin':
    case 'slinger':
      loot.shards = 1;
      loot.ore = 1 + rngInt(S, 3);
      break;
    case 'guardian':
      loot.shards = 12;
      loot.cores = 1;
      break;
  }
  if (info.byPlayer) {
    S.player.kills++;
    const xp = cfg.xpKill[info.kind] + (info.raid ? cfg.xpRaidKillBonus : 0);
    if (xp > 0) addXp(sim, xp, info.kind === 'guardian' ? 'Stone Guardian felled' : 'kill');
  }
  return loot;
}

/** Ledger text helpers. */
export function raidTargetName(sim: SimCore, raid: RaidState): string {
  return placeName(sim.layout, raid.target);
}

export function respawnInMin(sim: SimCore, id: ChamberId): number {
  const ch = chamberOf(sim.state.cave, id);
  if (!ch || ch.alive > 0 || ch.clearedAt < 0) return 0;
  const days = id === 'hall' ? sim.config.bossRespawnDays : sim.config.chamberRespawnDays;
  return Math.max(0, ch.clearedAt + days * DAY - sim.state.minute);
}

export { minuteOfDay };
