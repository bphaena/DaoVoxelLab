/**
 * Dao Voxel Lab — the village simulation (Milestone 1, Piece 2).
 *
 * A pure, deterministic, headless tycoon sim: no three.js, no DOM, no wall clock, no Math.random.
 * One tick = one sim-minute. The 3D game is a *view* of this state: it walks bodies along the
 * travel legs the sim emits and reports back what really happened in the voxel world.
 */
import type { PlaceId, VillageLayout } from './layout';
import { defaultLayout, layoutExtent, placeOf } from './layout';
import type {
  DeepPartial, FarmPlot, LedgerSnapshot, Loot, Modifiers, OreVein, PlayerJob, PlayerWorkKind, Purse, SettlementFeatures, SimConfig,
  SimCore, SimEvent, SimReport, Stock, Tree, VillageState,
} from './types';
import { makeConfig } from './config';
import { coinTotal, emptyStock, totalGoods } from './goods';
import { rngFork, rngInt } from './rng';
import { createPlaces } from './places';
import { CAST, arrive, clearPlan, createVillagers, setAction, villagerPosition } from './villagers';
import type { CastSpec } from './villagers';
import { tickNodes } from './nodes';
import { tickEconomy } from './economy';
import { stepVillager } from './tasks';
import { closeJob, findJob, chargeWood, tickJobs, upsertJob } from './repair';
import { noteUntidy, tickTidy, tidyOne } from './tidy';
import { addHeat, clearHeat, holdHeat, tickCrime, witness } from './crime';
import { createCave, endRaid, monsterSlain, raidAbandon, raidLive, raidRecover, raidSteal, startRaid, tickCave } from './cave';
import type { SlainInfo } from './cave';
import { refreshWants } from './needs';
import {
  createPlayer, jobOffers, playerBuyBread, playerCollectPay, playerDonate, playerLearnSkills, playerLoot, playerPatrolReached,
  playerRepaired, playerSpar, playerTakeJob, playerTemper, playerTurnInGoods, playerWork, temperQuote, importLoot, forgeSpare, forgeUse,
  payTemper, smithAtWork, spendCores, stockForge,
} from './player';
import type { JobOffer, PlayerWorkResult, TemperQuote } from './player';
import { checkSave, hashState, parseSave, saveFile, serializeSim } from './serialize';
import type { SaveFile, SaveMeta } from './serialize';
import { coinIn, coinOut, playerEnter, playerLeave, releaseSurplus, setModifiers, tradeAvailable, tradeIn, tradeOut } from './external';
import { makeSnapshot } from './snapshot';
import { emptySocial } from './social';
import type { CaseSpec, FineQuote } from './justice';
import {
  emptyJustice, fileCase, fineQuote, pardon, playerBreakout, playerBribe, playerCaught, playerPayFine, playerSurrender,
  resetJustice, setBars, tickJustice, transfer,
} from './justice';
import type { CommissionSpec } from './chief';
import {
  abdicate, callElection, castBallots, chiefBounty, chiefCommission, chiefPardon, chiefSentence, chiefSetTax, commissionCheck,
  emptyOffice, onConviction, onJobClosed, petitionCheck, playerPetition, playerStand, playerSupport, tickOffice,
} from './chief';
import type { ElectionReason, Good, Party } from './types';

export * from './types';
export * from './layout';
export { defaultConfig, makeConfig } from './config';
export { DAY, clockString, dayOf, minuteOfDay, phaseOf } from './clock';
export {
  GOODS, auditGoods, anyNegative, circulatingGoods, coinTotal, emptyStock, goodsBalanced, harvestYieldOf, reserveOf, totalGoods, walletsTotal,
} from './goods';
export { plotStage, plotFraction, treeStage, veinOre, nodePos, nodeLabel, nodePlace } from './nodes';
export type { TreeStage } from './nodes';
export { CAST, FLAG, villagerPosition, travelMinutes } from './villagers';
export type { CastEntry, CastSpec } from './villagers';
export { EMERALD_HOLLOW_CAST } from './casts/emeraldHollow';
export { emptyPurse } from './external';
export type { SaveFile, SaveMeta } from './serialize';
export { placeName, placePos } from './places';
export { computeWants, isWanted } from './needs';
export { describeAction, describeLocation } from './snapshot';
export { repairRate } from './repair';
export { keeperOf, staffed, untidyAt } from './tidy';
export { PAY_UNIT, SKILL_FORMS, martialLevel, skillForms, skillsAvailable, swordMult, xpForNext } from './player';
export type { CaseSpec, FineQuote } from './justice';
export type { CommissionSpec } from './chief';
export { fineFor, jailFor } from './justice';
export { partyName } from './chief';
export type { JobOffer, PlayerWorkResult, TemperQuote } from './player';
export { CAVE_MOUTH, CHAMBER_IDS, caveActive } from './cave';
export type { SlainInfo } from './cave';
export { alarmLevel } from './crime';
export type { MemoryEntry, Relation } from './social';

export interface VillageSimOptions {
  seed?: number;
  /** Absolute world coordinates. Default: Emerald Hollow. */
  layout?: VillageLayout;
  config?: DeepPartial<SimConfig>;
  /** Who lives here: any size, any role mix. Default: Emerald Hollow's 17. */
  cast?: readonly CastSpec[];
  /** Settlement id in the realm (0 for a standalone village). */
  id?: number;
  /** Display name. Default 'Emerald Hollow'. */
  name?: string;
  /** Optional systems. Default `{ cave: true }`. */
  features?: Partial<SettlementFeatures>;
}

export interface VillageSim {
  readonly state: VillageState;
  readonly config: SimConfig;
  readonly layout: VillageLayout;
  readonly id: number;
  readonly name: string;
  readonly features: SettlementFeatures;
  /**
   * treasury + wallets + player coin at creation. `coinTotal(state)` always equals
   * `coinExpected + state.audit.coinNet`; for a standalone village `coinNet` is 0.
   */
  readonly coinExpected: number;
  /** Advance the sim by whole sim-minutes (default 1). */
  tick(minutes?: number): void;
  /** Tell the sim what really happened in the voxel world. */
  report(r: SimReport): void;
  /** Returns everything emitted since the last call and clears the queue. */
  drainEvents(): SimEvent[];
  snapshot(): LedgerSnapshot;
  serialize(): string;
  /** The save as plain data (what `serialize` stringifies): lets a realm save nest its towns. */
  toSave(): SaveFile;
  hash(): string;

  // ---- the only doors in or out of the settlement (realm ledger)
  /** Treasury -> outside. Clamped; returns what actually left. */
  coinOut(amount: number, reason: string): number;
  /** Outside -> treasury. Returns what arrived. */
  coinIn(amount: number, reason: string): number;
  /** What could be sold right now: banked surplus + barn stock above its reserve. */
  tradeAvailable(good: Good): number;
  /** Goods -> outside, from the banked surplus first, then barn stock above its reserve. Returns what left. */
  tradeOut(good: Good, qty: number): number;
  /** Outside -> the barn. Returns what arrived. */
  tradeIn(good: Good, qty: number): number;
  /** The player walks out with coin, loot, XP, skills, sword tier and kills. */
  /** Top stores that are under their reserve back up from the banked surplus. Returns units moved. */
  releaseSurplus(): number;
  playerLeave(): Purse;
  playerEnter(purse: Purse): void;
  /** Realm pressure (Famine / Feast): scales the harvest recipe and the food reserves. */
  setModifiers(m: Partial<Modifiers>): void;
  /** Hydrate / dehydrate every villager (per-villager: set `state.villagers[i].embodied`). */
  setEmbodied(on: boolean): void;
  playerTakeJob(job: PlayerJob | null): void;
  playerWork(kind: PlayerWorkKind, nodeId: number): PlayerWorkResult;
  playerRepaired(voxels: number): void;
  playerPatrolReached(index: number): { ok: boolean; loopDone: boolean; next: number };
  playerTurnInGoods(): { paid: number; owed: number; goods: Partial<Stock> };
  playerCollectPay(): { paid: number; owed: number };
  playerBuyBread(): boolean;
  jobOffers(): JobOffer[];
  /** A monster died in the 3D world: census, XP, and the seeded drop. */
  monsterSlain(info: SlainInfo): Loot;
  /** The player picked a drop up. */
  playerLoot(loot: Partial<Loot>): void;
  /** A live raider reached the bin: takes up to 6 food out of the books. */
  raidSteal(): { bread: number; grain: number };
  /** A stolen sack was won back: the food returns to the bin. */
  raidRecover(place: PlaceId, bread: number, grain: number): void;
  /** Send a raid now (playtest / debug). */
  triggerRaid(): boolean;
  playerLearnSkills(): number[];
  playerSpar(won: boolean): number;
  temperQuote(): TemperQuote;
  playerTemper(): TemperQuote;
  playerDonate(): { ore: number; shards: number; standing: number };
  /**
   * The `imported` door: up to `qty` ore or shards from the player's pouch enter the barn (or the
   * forge bin) and are booked as imported. Returns what came in.
   */
  importLoot(good: 'ore' | 'shards', qty: number, place?: 'barn' | 'forge'): number;
  /**
   * Pay what temper `tier` (1..3) costs, unchecked: shards and cores from the pouch, iron from the
   * forge bin and then the barn, consumed. `playerTemper` is this for the sword's next tier; the
   * realm's `reforgeItem` is this for an item's next material.
   */
  payTemper(tier: number): boolean;
  /** The town's smith, and whether he is at his anvil right now (null: the town has no smith). */
  smithAtWork(): { id: number; name: string; working: boolean } | null;
  /** What the town can put into work at its forge: the forge bin plus `tradeAvailable`. */
  forgeSpare(good: Good): number;
  /**
   * Goods go up to the forge bin for a commission (no book changes). `own`: what the customer just
   * handed in at the barn; otherwise the town's own stock, never below its reserve.
   */
  stockForge(good: Good, qty: number, own?: boolean): number;
  /** A recipe uses up goods from the forge bin (`consume`). Returns what was used. */
  forgeUse(good: Good, qty: number): number;
  /** Guardian Cores leave the pouch for a piece of work (cores are outside the books). */
  spendCores(qty: number): number;

  // ---- justice (Step 3)
  /** Move coin between purses (villager id, PLAYER, TREASURY). Closed loop: returns what actually moved. */
  transfer(from: Party, to: Party, amount: number, reason: string): number;
  /** Raise (or with a negative amount, lower) the guards' heat on the player. */
  addHeat(amount: number): void;
  /** Bring a villager before the magistrate. Returns the case id (or -1). */
  fileCase(spec: CaseSpec): number;
  fineQuote(): FineQuote;
  playerPayFine(): boolean;
  playerSurrender(): boolean;
  playerBribe(vid: number, amount: number): number;
  /** The player left the cell early. `witnessed` = a guard saw it (fresh WANTED heat). */
  playerBreakout(witnessed: boolean): boolean;

  // ---- the Chief's seat (Step 3)
  petitionCheck(): { ok: boolean; reason: string };
  playerPetition(): { ok: boolean; reason: string };
  playerStand(): boolean;
  /** The sitting Chief steps down in favour of `to`. */
  abdicate(to: Party, how?: string): boolean;
  callElection(reason: ElectionReason, calledBy: Party, candidates: Party[]): boolean;
  /** Real opinions for the open vote: one candidate per villager. */
  castBallots(ballots: Party[]): boolean;
  playerSupport(reason: ElectionReason): number;
  chiefSetTax(rate: number): boolean;
  chiefBounty(good: Good, on: boolean): boolean;
  chiefPardon(vid: number): boolean;
  chiefSentence(vid: number, minutes: number): boolean;
  commissionCheck(voxels: number): { ok: boolean; reason: string };
  chiefCommission(spec: CommissionSpec): { ok: boolean; reason: string; id: number };
  /** Drop an open case / free an inmate without the seat (debug + social mercy). */
  pardon(vid: number): boolean;
}

function createState(seed: number, layout: VillageLayout, cfg: SimConfig, cast: readonly CastSpec[], features: SettlementFeatures): VillageState {
  const init = rngFork(seed, 'init');
  const ripeAt = cfg.growMin * 2;
  const plots: FarmPlot[] = layout.plots.map((p, i) => {
    const slot = (i + (seed & 3)) % 4;
    if (slot === 0) return { id: p.id, state: 'ripe', grown: ripeAt, tendedUntil: 0, claimedBy: -1 };
    const grown = Math.floor((ripeAt * slot) / 4) + rngInt(init, 400);
    return { id: p.id, state: 'growing', grown, tendedUntil: cfg.startMinute + 500 + rngInt(init, 700), claimedBy: -1 };
  });
  const trees: Tree[] = layout.trees.map((t, i) => {
    if (t.species === 'pine' && i % 6 === 5) {
      return { id: t.id, species: t.species, state: 'young', grownMin: 3000 + rngInt(init, 3000), chopMin: 0, claimedBy: -1 };
    }
    return { id: t.id, species: t.species, state: 'mature', grownMin: 0, chopMin: 0, claimedBy: -1 };
  });
  const veins: OreVein[] = layout.veins.map((v) => ({
    id: v.id, ore: cfg.depletedVeins.indexOf(v.id) >= 0 ? 0 : cfg.veinCap, regenMin: 0, claimedBy: -1,
  }));
  const state: VillageState = {
    version: 1,
    seed,
    rng: rngFork(seed, 'village').rng,
    minute: cfg.startMinute,
    places: createPlaces(layout, cfg),
    villagers: createVillagers(layout, cfg, init, cast),
    plots,
    trees,
    veins,
    treasury: cfg.treasuryStart,
    taxRate: cfg.taxRates[1],
    surplus: emptyStock(),
    audit: {
      initial: emptyStock(), produced: emptyStock(), consumed: emptyStock(), imported: emptyStock(), stolen: emptyStock(),
      coinNet: 0, tradeIn: emptyStock(), tradeOut: emptyStock(),
    },
    today: { produced: emptyStock(), consumed: emptyStock() },
    quotas: { ...cfg.quotas },
    ordersDay: 0,
    bankedDay: 0,
    wagesDay: 0,
    jobs: [],
    nextJobId: 1,
    wants: [],
    crime: { heat: 0, level: 'calm', lastCrimeMinute: -1, x: 0, z: 0, incidents: 0, holdUntil: 0 },
    cave: createCave({ config: cfg }, cfg.startMinute, features.cave),
    player: createPlayer(),
    social: emptySocial(),
    justice: emptyJustice(),
    office: emptyOffice(0, cfg),
    stats: {
      reliefMeals: 0, meals: 0, forcedArrivals: 0, forcedRepairs: 0, jobsOpened: 0, jobsClosed: 0, maxJobAgeMin: 0,
      wagesPaid: 0, taxCollected: 0, ordersByChief: 0, ordersAuto: 0, bankedByScribe: 0, bankedAuto: 0,
      maxHunger: 0, starvingMinutes: 0, stolenFood: 0, shelterMinutes: 0,
    },
    modifiers: { harvestMult: 1, reserveMult: 1 },
  };
  for (let i = 0; i < state.villagers.length; i++) if (state.villagers[i].role === 'chief') state.office.holder = i;
  state.office.history[0].holder = state.office.holder;
  state.audit.initial = totalGoods(state);
  return state;
}

function build(state: VillageState, config: SimConfig, layout: VillageLayout, customLayout: boolean, meta: SaveMeta): VillageSim {
  let events: SimEvent[] = [];
  const core: SimCore = {
    state,
    config,
    layout,
    id: meta.id,
    name: meta.name,
    features: meta.features,
    emit(e: SimEvent) {
      events.push(e);
      // Two facts cross module lines: a conviction shakes the Chief's seat, a finished job may be his order.
      if (e.type === 'verdict' && e.verdict === 'guilty') onConviction(core, e.suspect, e.reporter);
      else if (e.type === 'jobClosed') onJobClosed(core, e.job.prefabId, e.job.mode);
      // A headless soak never drains: keep only the newest `eventCap` events.
      if (events.length > config.eventCap * 2) events = events.slice(events.length - config.eventCap);
    },
  };
  const coinExpected = config.treasuryStart + state.villagers.length * config.walletStart;

  function tickOnce(): void {
    state.minute++;
    tickNodes(core);
    tickCrime(core);
    tickCave(core);
    tickEconomy(core);
    tickJobs(core);
    tickTidy(core);
    tickJustice(core);
    tickOffice(core);
    for (let i = 0; i < state.villagers.length; i++) stepVillager(core, state.villagers[i]);
  }

  function report(r: SimReport): void {
    switch (r.type) {
      case 'arrived': {
        const v = state.villagers[r.vid];
        if (v && v.travel) arrive(core, v, false);
        break;
      }
      case 'stuck': {
        // The body cannot get there: complete the leg now and have the world snap it (anti-stuck guarantee).
        const v = state.villagers[r.vid];
        if (!v) break;
        v.stuckCount++;
        if (v.travel) arrive(core, v, true);
        break;
      }
      case 'pathBlocked': {
        const v = state.villagers[r.vid];
        upsertJobForBlock(r.prefabId, r.name, r.x, r.z);
        if (v) {
          core.emit({ type: 'shout', vid: v.id, kind: 'blocked', x: r.x, z: r.z });
          if (v.travel) setAction(core, v, 'wait', v.travel.node, v.travel.place);
        }
        break;
      }
      case 'damage':
        upsertJob(core, {
          mode: 'repair', prefabId: r.prefabId, name: r.name, kind: r.kind, place: r.place ?? null,
          x: r.x, z: r.z, missing: r.missing,
        });
        break;
      case 'blueprint':
        upsertJob(core, {
          mode: 'construct', prefabId: r.prefabId, name: r.name, kind: 'structure', place: r.place ?? null,
          x: r.x, z: r.z, missing: r.missing, priority: 2,
        });
        break;
      case 'repairProgress': {
        const job = findJob(state, r.jobId);
        if (!job) break;
        const next = Math.max(0, Math.floor(r.missing));
        if (next < job.missing) chargeWood(core, job, job.missing - next);
        job.missing = next;
        if (next <= 0) closeJob(core, job, false);
        break;
      }
      case 'untidy':
        noteUntidy(core, r);
        break;
      case 'tidied':
        tidyOne(core, r.place, r.vid);
        break;
      case 'placeIntegrity': {
        const p = state.places[r.place];
        if (!p) break;
        p.integrity = Math.max(0, Math.min(1000, Math.round(r.integrity)));
        p.operational = p.integrity >= config.operationalIntegrity;
        if (!p.operational) {
          for (let i = 0; i < state.jobs.length; i++) {
            const j = state.jobs[i];
            if (j.place === r.place && j.kind === 'structure') j.priority = 0;
          }
        }
        break;
      }
      case 'nodeDamaged': {
        if (r.kind === 'plot') {
          const p = state.plots[r.id];
          if (!p) break;
          p.state = 'fallow'; // ruined: a normal sow revives it
          p.grown = 0;
        } else if (r.kind === 'tree') {
          const t = state.trees[r.id];
          if (!t) break;
          t.state = 'stump';
          t.chopMin = 0;
          t.grownMin = 0;
        } else {
          const v = state.veins[r.id];
          if (!v) break;
          v.ore = Math.max(0, Math.min(v.ore, Math.floor(r.remaining ?? 0)));
        }
        core.emit({ type: 'nodeChanged', kind: r.kind, id: r.id });
        break;
      }
      case 'witness':
        witness(core, r.crime, r.x, r.z, r.vid);
        break;
      case 'villagerHit': {
        const v = state.villagers[r.vid];
        if (!v || v.koMinutes > 0) break;
        v.hp -= Math.max(0, r.dmg);
        const pos = villagerPosition(v, state.minute);
        core.emit({ type: 'shout', vid: v.id, kind: 'hurt', x: pos.x, z: pos.z });
        if (v.hp <= 0) {
          // Rule 10: nobody dies. Knocked out for an hour, then back to the routine.
          v.hp = 0;
          v.koMinutes = config.koMinutes;
          clearPlan(core, v);
          if (v.travel) {
            v.pos.x = pos.x;
            v.pos.z = pos.z;
            v.travel = null;
            v.at = null;
          }
          setAction(core, v, 'ko', undefined, v.at);
          // Only the player's violence is a crime; a raider's cleaver is not.
          if (r.by !== 'monster') addHeat(core, config.crimeKo);
        }
        break;
      }
      case 'crimeHold':
        holdHeat(core, r.minutes);
        break;
      case 'playerDown':
        clearHeat(core);
        break;
      case 'playerInCave':
        state.cave.playerInside = !!r.inside;
        break;
      case 'raidLive':
        raidLive(core, r.id);
        break;
      case 'raidOver':
        if (state.cave.raid && state.cave.raid.id === r.id) endRaid(core);
        break;
      case 'raidAbandon':
        raidAbandon(core, r.id, r.remaining);
        break;
      case 'jailBars':
        setBars(core, r.intact);
        break;
      case 'playerCaught':
        if (!playerCaught(core)) clearHeat(core);
        break;
      case 'worldReset': {
        while (state.jobs.length > 0) closeJob(core, state.jobs[0], false);
        for (const key in state.places) delete state.places[key].untidy;
        resetJustice(core);
        for (const key in state.places) {
          state.places[key].integrity = 1000;
          state.places[key].operational = true;
        }
        clearHeat(core);
        for (let i = 0; i < state.villagers.length; i++) {
          const v = state.villagers[i];
          v.hp = config.hpMax;
          if (v.koMinutes > 0) {
            v.koMinutes = 0;
            setAction(core, v, 'idle', undefined, v.at);
          }
        }
        refreshWants(core);
        break;
      }
    }
  }

  /** A block is in someone's way: make it the builders' top job (rule 1 + §2.4). */
  function upsertJobForBlock(prefabId: number | undefined, name: string | undefined, x: number, z: number): void {
    const pid = prefabId ?? -1;
    for (let i = 0; i < state.jobs.length; i++) {
      const j = state.jobs[i];
      const near = Math.abs(j.x - x) <= 3 && Math.abs(j.z - z) <= 3;
      if ((pid >= 0 && j.prefabId === pid) || (pid < 0 && j.prefabId < 0 && near)) {
        j.priority = 0;
        return;
      }
    }
    upsertJob(core, {
      mode: 'repair', prefabId: pid, name: name ?? 'Blocked path', kind: pid >= 0 ? 'structure' : 'ground',
      place: null, x, z, missing: 40, priority: 0,
    });
  }

  return {
    state,
    config,
    layout,
    id: meta.id,
    name: meta.name,
    features: meta.features,
    coinExpected,
    tick(minutes = 1) {
      const n = Math.max(0, Math.floor(minutes));
      for (let i = 0; i < n; i++) tickOnce();
    },
    report,
    drainEvents() {
      const out = events;
      events = [];
      return out;
    },
    snapshot: () => makeSnapshot(core, coinExpected),
    serialize: () => serializeSim(state, config, customLayout ? layout : null, meta),
    toSave: () => saveFile(state, config, customLayout ? layout : null, meta),
    hash: () => hashState(state),
    coinOut: (amount, reason) => coinOut(core, amount, reason),
    coinIn: (amount, reason) => coinIn(core, amount, reason),
    tradeAvailable: (good) => tradeAvailable(core, good),
    tradeOut: (good, qty) => tradeOut(core, good, qty),
    tradeIn: (good, qty) => tradeIn(core, good, qty),
    releaseSurplus: () => releaseSurplus(core),
    playerLeave: () => playerLeave(core),
    playerEnter: (purse) => playerEnter(core, purse),
    setModifiers: (m) => setModifiers(core, m),
    setEmbodied(on: boolean) {
      for (let i = 0; i < state.villagers.length; i++) state.villagers[i].embodied = on;
    },
    playerTakeJob: (job) => playerTakeJob(core, job),
    playerWork: (kind, nodeId) => playerWork(core, kind, nodeId),
    playerRepaired: (voxels) => playerRepaired(core, voxels),
    playerPatrolReached: (index) => playerPatrolReached(core, index),
    playerTurnInGoods: () => playerTurnInGoods(core),
    playerCollectPay: () => playerCollectPay(core),
    playerBuyBread: () => playerBuyBread(core),
    jobOffers: () => jobOffers(core),
    monsterSlain: (info) => monsterSlain(core, info),
    playerLoot: (loot) => playerLoot(core, loot),
    raidSteal: () => raidSteal(core),
    raidRecover: (place, bread, grain) => raidRecover(core, place, bread, grain),
    triggerRaid: () => startRaid(core, true),
    playerLearnSkills: () => playerLearnSkills(core),
    playerSpar: (won) => playerSpar(core, won),
    temperQuote: () => temperQuote(core),
    playerTemper: () => playerTemper(core),
    playerDonate: () => playerDonate(core),
    importLoot: (good, qty, place) => importLoot(core, good, qty, place),
    payTemper: (tier) => {
      const paid = payTemper(core, tier);
      if (paid) core.emit({ type: 'stockChanged' });
      return paid;
    },
    smithAtWork: () => smithAtWork(core),
    forgeSpare: (good) => forgeSpare(core, good),
    stockForge: (good, qty, own) => stockForge(core, good, qty, own),
    forgeUse: (good, qty) => forgeUse(core, good, qty),
    spendCores: (qty) => spendCores(core, qty),
    transfer: (from, to, amount, reason) => transfer(core, from, to, amount, reason),
    addHeat: (amount) => addHeat(core, amount),
    fileCase: (spec) => fileCase(core, spec),
    fineQuote: () => fineQuote(core),
    playerPayFine: () => playerPayFine(core),
    playerSurrender: () => playerSurrender(core),
    playerBribe: (vid, amount) => playerBribe(core, vid, amount),
    playerBreakout: (witnessed) => playerBreakout(core, witnessed),
    petitionCheck: () => petitionCheck(core),
    playerPetition: () => playerPetition(core),
    playerStand: () => playerStand(core),
    abdicate: (to, how) => abdicate(core, to, how),
    callElection: (reason, calledBy, candidates) => !!callElection(core, reason, calledBy, candidates),
    castBallots: (ballots) => castBallots(core, ballots),
    playerSupport: (reason) => playerSupport(core, reason),
    chiefSetTax: (rate) => chiefSetTax(core, rate),
    chiefBounty: (good, on) => chiefBounty(core, good, on),
    chiefPardon: (vid) => chiefPardon(core, vid),
    chiefSentence: (vid, minutes) => chiefSentence(core, vid, minutes),
    commissionCheck: (voxels) => commissionCheck(core, voxels),
    chiefCommission: (spec) => chiefCommission(core, spec),
    pardon: (vid) => pardon(core, vid),
  };
}

const DEFAULT_NAME = 'Emerald Hollow';

/** Every role the planners and the court rely on must be seated, and every place a villager uses must exist. */
function checkCast(cast: readonly CastSpec[], layout: VillageLayout): void {
  if (cast.length === 0) throw new Error('village sim: a settlement needs at least one villager');
  for (let i = 0; i < cast.length; i++) {
    placeOf(layout, cast[i].home);
    placeOf(layout, cast[i].work);
  }
}

export function createVillageSim(opts: VillageSimOptions = {}): VillageSim {
  const config = makeConfig(opts.config);
  const layout = opts.layout ?? defaultLayout();
  const cast = opts.cast ?? CAST;
  checkCast(cast, layout);
  // The treasury holds one day's wages back before it pays the player; follow the cast unless told otherwise.
  if (opts.config?.playerPayReserve === undefined) config.playerPayReserve = cast.length * config.wage;
  const meta: SaveMeta = {
    id: opts.id ?? 0,
    name: opts.name ?? DEFAULT_NAME,
    features: { cave: opts.features?.cave ?? true },
  };
  const seed = (opts.seed ?? 1) | 0;
  const sim = build(createState(seed, layout, config, cast, meta.features), config, layout, !!opts.layout, meta);
  if (coinTotal(sim.state) !== sim.coinExpected) throw new Error('village sim: coin ledger does not balance at creation');
  return sim;
}

/** Fill in whatever a save from before settlements does not have, so it loads as the village it was. */
function migrate(file: SaveFile): SaveFile {
  const S = file.state, cfg = file.config;
  // Saves from before Step 3 have no court and no seat: give them the founding defaults.
  if (!S.justice) S.justice = emptyJustice();
  if (!S.office) {
    S.office = emptyOffice(0, cfg);
    for (let i = 0; i < S.villagers.length; i++) if (S.villagers[i].role === 'chief') S.office.holder = i;
    S.office.history[0].holder = S.office.holder;
  }
  // Saves from before the realm: nothing has ever crossed the town line.
  if (typeof S.audit.coinNet !== 'number') S.audit.coinNet = 0;
  if (!S.audit.tradeIn) S.audit.tradeIn = emptyStock();
  if (!S.audit.tradeOut) S.audit.tradeOut = emptyStock();
  if (!S.modifiers) S.modifiers = { harvestMult: 1, reserveMult: 1 };
  if (!Array.isArray(cfg.depletedVeins)) cfg.depletedVeins = [];
  if (typeof cfg.forgeDrawsBarnIron !== 'boolean') cfg.forgeDrawsBarnIron = false;
  // Saves from before keepers tidied.
  if (typeof cfg.tidyMinPerProp !== 'number') cfg.tidyMinPerProp = 4;
  if (typeof cfg.tidyDeadlineMin !== 'number') cfg.tidyDeadlineMin = 480;
  if (file.layout) {
    if (!file.layout.bounds) file.layout.bounds = layoutExtent(file.layout);
    if (!file.layout.gateRoad) {
      const gate = placeOf(file.layout, 'gate');
      file.layout.gateRoad = { x: gate.x, z: gate.z };
    }
  }
  if (!file.meta) file.meta = { id: 0, name: DEFAULT_NAME, features: { cave: true } };
  return file;
}

function restore(file: SaveFile): VillageSim {
  migrate(file);
  return build(file.state, file.config, file.layout ?? defaultLayout(), !!file.layout, file.meta!);
}

export function restoreVillageSim(json: string): VillageSim {
  return restore(parseSave(json));
}

/** Restore from the plain-data form (`toSave()`), e.g. a town nested in a realm save. The object is adopted, not copied. */
export function restoreVillageSimFromSave(file: SaveFile): VillageSim {
  return restore(checkSave(file));
}

export type { PlaceId };
