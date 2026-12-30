/**
 * Dao Voxel Lab — the village simulation (Milestone 1, Piece 2).
 *
 * A pure, deterministic, headless tycoon sim: no three.js, no DOM, no wall clock, no Math.random.
 * One tick = one sim-minute. The 3D game is a *view* of this state: it walks bodies along the
 * travel legs the sim emits and reports back what really happened in the voxel world.
 */
import type { PlaceId, VillageLayout } from './layout';
import { defaultLayout } from './layout';
import type {
  DeepPartial, FarmPlot, LedgerSnapshot, Loot, OreVein, PlayerJob, PlayerWorkKind, SimConfig, SimCore, SimEvent,
  SimReport, Stock, Tree, VillageState,
} from './types';
import { makeConfig } from './config';
import { coinTotal, emptyStock, totalGoods } from './goods';
import { rngFork, rngInt } from './rng';
import { createPlaces } from './places';
import { arrive, clearPlan, createVillagers, setAction, villagerPosition } from './villagers';
import { tickNodes } from './nodes';
import { tickEconomy } from './economy';
import { stepVillager } from './tasks';
import { closeJob, findJob, chargeWood, tickJobs, upsertJob } from './repair';
import { addHeat, clearHeat, holdHeat, tickCrime, witness } from './crime';
import { createCave, endRaid, monsterSlain, raidAbandon, raidLive, raidRecover, raidSteal, startRaid, tickCave } from './cave';
import type { SlainInfo } from './cave';
import { refreshWants } from './needs';
import {
  createPlayer, jobOffers, playerBuyBread, playerCollectPay, playerDonate, playerLearnSkills, playerLoot, playerPatrolReached,
  playerRepaired, playerSpar, playerTakeJob, playerTemper, playerTurnInGoods, playerWork, temperQuote,
} from './player';
import type { JobOffer, PlayerWorkResult, TemperQuote } from './player';
import { hashState, parseSave, serializeSim } from './serialize';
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
export { GOODS, auditGoods, anyNegative, circulatingGoods, coinTotal, emptyStock, goodsBalanced, totalGoods, walletsTotal } from './goods';
export { plotStage, plotFraction, treeStage, veinOre, nodePos, nodeLabel } from './nodes';
export type { TreeStage } from './nodes';
export { CAST, FLAG, villagerPosition, travelMinutes } from './villagers';
export { placeName, placePos } from './places';
export { computeWants, isWanted } from './needs';
export { describeAction, describeLocation } from './snapshot';
export { repairRate } from './repair';
export { PAY_UNIT, martialLevel, skillsAvailable, swordMult, xpForNext } from './player';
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
  layout?: VillageLayout;
  config?: DeepPartial<SimConfig>;
}

export interface VillageSim {
  readonly state: VillageState;
  readonly config: SimConfig;
  readonly layout: VillageLayout;
  /** treasury + wallets + player coin at creation; `coinTotal(state)` must always equal this. */
  readonly coinExpected: number;
  /** Advance the sim by whole sim-minutes (default 1). */
  tick(minutes?: number): void;
  /** Tell the sim what really happened in the voxel world. */
  report(r: SimReport): void;
  /** Returns everything emitted since the last call and clears the queue. */
  drainEvents(): SimEvent[];
  snapshot(): LedgerSnapshot;
  serialize(): string;
  hash(): string;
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

function createState(seed: number, layout: VillageLayout, cfg: SimConfig): VillageState {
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
  const veins: OreVein[] = layout.veins.map((v) => ({ id: v.id, ore: cfg.veinCap, regenMin: 0, claimedBy: -1 }));
  const state: VillageState = {
    version: 1,
    seed,
    rng: rngFork(seed, 'village').rng,
    minute: cfg.startMinute,
    places: createPlaces(layout, cfg),
    villagers: createVillagers(layout, cfg, init),
    plots,
    trees,
    veins,
    treasury: cfg.treasuryStart,
    taxRate: cfg.taxRates[1],
    surplus: emptyStock(),
    audit: { initial: emptyStock(), produced: emptyStock(), consumed: emptyStock(), imported: emptyStock(), stolen: emptyStock() },
    today: { produced: emptyStock(), consumed: emptyStock() },
    quotas: { ...cfg.quotas },
    ordersDay: 0,
    bankedDay: 0,
    wagesDay: 0,
    jobs: [],
    nextJobId: 1,
    wants: [],
    crime: { heat: 0, level: 'calm', lastCrimeMinute: -1, x: 0, z: 0, incidents: 0, holdUntil: 0 },
    cave: createCave({ config: cfg }, cfg.startMinute),
    player: createPlayer(),
    social: emptySocial(),
    justice: emptyJustice(),
    office: emptyOffice(0, cfg),
    stats: {
      reliefMeals: 0, meals: 0, forcedArrivals: 0, forcedRepairs: 0, jobsOpened: 0, jobsClosed: 0, maxJobAgeMin: 0,
      wagesPaid: 0, taxCollected: 0, ordersByChief: 0, ordersAuto: 0, bankedByScribe: 0, bankedAuto: 0,
      maxHunger: 0, starvingMinutes: 0, stolenFood: 0, shelterMinutes: 0,
    },
  };
  for (let i = 0; i < state.villagers.length; i++) if (state.villagers[i].role === 'chief') state.office.holder = i;
  state.office.history[0].holder = state.office.holder;
  state.audit.initial = totalGoods(state);
  return state;
}

function build(state: VillageState, config: SimConfig, layout: VillageLayout, customLayout: boolean): VillageSim {
  let events: SimEvent[] = [];
  const core: SimCore = {
    state,
    config,
    layout,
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
    serialize: () => serializeSim(state, config, customLayout ? layout : null),
    hash: () => hashState(state),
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

export function createVillageSim(opts: VillageSimOptions = {}): VillageSim {
  const config = makeConfig(opts.config);
  const layout = opts.layout ?? defaultLayout();
  const seed = (opts.seed ?? 1) | 0;
  const sim = build(createState(seed, layout, config), config, layout, !!opts.layout);
  if (coinTotal(sim.state) !== sim.coinExpected) throw new Error('village sim: coin ledger does not balance at creation');
  return sim;
}

export function restoreVillageSim(json: string): VillageSim {
  const file = parseSave(json);
  // Saves from before Step 3 have no court and no seat: give them the founding defaults.
  if (!file.state.justice) file.state.justice = emptyJustice();
  if (!file.state.office) {
    file.state.office = emptyOffice(0, file.config);
    for (let i = 0; i < file.state.villagers.length; i++) if (file.state.villagers[i].role === 'chief') file.state.office.holder = i;
    file.state.office.history[0].holder = file.state.office.holder;
  }
  return build(file.state, file.config, file.layout ?? defaultLayout(), !!file.layout);
}

export type { PlaceId };
