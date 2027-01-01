/**
 * Road threats (plan §6.10): camps beside the roads, and what they do to the carts.
 *
 * A camp is plain data: a kind, a site, the stretch of road it preys on, a head-count
 * (`strength`) and a stash. Bandits and cultists rob carts; wolves and the spirit boar only harry
 * (they hold a cart up and strike at it). When a cart passes a camp's stretch the world RNG
 * decides whether it comes down to the road. From there an ambush is the cave raid over again:
 *
 *   - LIVE      the 3D layer claims it (`ambushLive`), puts real foes on the road and reports
 *               every lot carried off (`cargoGrabbed`), every lot won back (`cargoRecovered`),
 *               every kill (`foeSlain`) and the end (`ambushOver`); a backstop ends it after
 *               `ambushLiveMaxMin` whatever happens;
 *   - HEADLESS  nobody embodies it, so after `ambushHeadlessMin` a dice roll decides.
 *
 * Nothing a camp takes leaves the books: lots go cargo -> stash, coin goes purse -> stash, and the
 * stash remembers whose they were. The towns' wardens ride out every few days (dice against the
 * camp's strength); a camp that is cleared, by them or by the player, gives everything back.
 *
 * The outlaw player can rob a cart too: lots into their pack, the strongbox into their purse,
 * heat at once where the law saw it and in the cart's home town when the news gets there.
 */
import { dayOf, minuteOfDay } from '../clock';
import { GOODS, cloneStock, emptyStock } from '../goods';
import { rngInt } from '../rng';
import { PLAYER, TREASURY } from '../types';
import type { Good, Stock } from '../types';
import { relationOf } from './caravan';
import type { WorldCore } from './core';
import { treasuryFloor } from './core';
import { shiftRegard, urgentNews } from './diplomacy';
import { campById, caravanById, cargoOf, moveGoods, purseOf, townOf, treasuryOf, worldTransfer } from './ledger';
import { postNews } from './news';
import { TRADE_GOODS, isTradeGood } from './prices';
import { endS, otherEnd, projectOnto } from './road';
import type { ActionResult, Ambush, Camp, CampSpec, Caravan, SettlementId, WorldReport } from './types';

const stashOf = (camp: number) => ({ k: 'stash', camp } as const);
const PACK = { k: 'pack' } as const;

const nameOf = (core: WorldCore, s: SettlementId): string => core.state.settlements[s].name;

/** Goods and coin as a sentence lists them: "12 grain, 12 wood and 9 coin" ('' when there is nothing). */
function lootText(s: Stock, coin: number): string {
  const parts: string[] = [];
  for (let i = 0; i < GOODS.length; i++) if (s[GOODS[i]] > 0) parts.push(`${s[GOODS[i]]} ${GOODS[i]}`);
  if (coin > 0) parts.push(`${coin} coin`);
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function stockUnits(s: Stock): number {
  let n = 0;
  for (let i = 0; i < GOODS.length; i++) n += s[GOODS[i]];
  return n;
}

const FOES: Record<Camp['kind'], string> = { bandits: 'bandits', cultists: 'cultists', wolves: 'wolves', boar: 'the spirit boar' };

function roadName(core: WorldCore, c: Caravan): string {
  const road = core.state.roads[c.road];
  return road ? road.name : 'road';
}

/** A carrier as a sentence names it: "the Green Banner caravan", but "Old Pan the Peddler" (a man, not a cart's banner). */
export function carrierTitle(c: Caravan): string {
  return c.kind === 'cart' ? `the ${c.name} caravan` : c.kind === 'peddler' ? c.name : `the ${c.name}`;
}

/** Wolves and the boar harry; they do not rob. */
export function harasses(kind: Camp['kind']): boolean {
  return kind === 'wolves' || kind === 'boar';
}

// ---------------------------------------------------------------------------- camps

/** Tie a camp to the road it lies nearest (within reach); a camp near no road troubles nobody. */
function linkCamp(core: WorldCore, camp: Camp, wanted: number): void {
  const S = core.state;
  camp.road = -1;
  camp.roadS = 0;
  camp.reach = 0;
  let best = S.rules.threats.reachMax;
  for (let i = 0; i < S.roads.length; i++) {
    const p = projectOnto(S.roads[i], camp.site.x, camp.site.z);
    if (wanted === i || (wanted < 0 && p.dist <= best)) {
      best = p.dist;
      camp.road = i;
      camp.roadS = p.s;
      camp.reach = Math.round(p.dist);
      if (wanted === i) return;
    }
  }
}

export function addCamp(core: WorldCore, spec: CampSpec): Camp {
  const S = core.state;
  const cap = Math.max(1, Math.floor(spec.cap));
  const camp: Camp = {
    id: S.nextCampId++, kind: spec.kind, name: spec.name, site: { x: spec.site.x, z: spec.site.z },
    road: -1, roadS: 0, strength: Math.max(0, Math.min(cap, Math.floor(spec.strength))), cap,
    stash: { coin: 0, goods: emptyStock(), owners: [] }, regrowDay: dayOf(S.minute) + S.rules.threats.regrowDays,
    elder: !!spec.elder, reach: 0, known: false, robbedDay: 0, sightedDay: 0, clearedDay: 0, assaultUntil: 0,
    recovered: null, ambushes: 0, robberies: 0,
  };
  linkCamp(core, camp, spec.road ?? -1);
  S.camps.push(camp);
  return camp;
}

/** A road was added: camps that lay near no road may lie near this one. */
export function relinkCamps(core: WorldCore): void {
  const list = core.state.camps;
  for (let i = 0; i < list.length; i++) if (list[i].road < 0) linkCamp(core, list[i], -1);
}

/** Whose law runs on a camp's stretch of road (-1 for a camp near no road). */
export function campJurisdiction(core: WorldCore, camp: Camp): SettlementId {
  const road = core.state.roads[camp.road];
  if (!road) return -1;
  return camp.roadS < road.borderS ? road.a : road.b;
}

function owner(camp: Camp, s: SettlementId): Camp['stash']['owners'][number] {
  const list = camp.stash.owners;
  for (let i = 0; i < list.length; i++) if (list[i].settlement === s) return list[i];
  const o = { settlement: s, coin: 0, goods: emptyStock() };
  list.push(o);
  return o;
}

function stashEmpty(camp: Camp): boolean {
  return camp.stash.coin === 0 && stockUnits(camp.stash.goods) === 0;
}

/**
 * A camp falls (strength 0): everything in its stash goes back to the towns it was taken from,
 * and whatever nobody can claim goes to the town that cleared it. It regroups after `respawnDays`.
 */
export function clearCamp(core: WorldCore, camp: Camp, by: 'player' | 'wardens', town: SettlementId): void {
  const S = core.state, day = dayOf(S.minute);
  const back = emptyStock();
  let coin = 0;
  const owners = camp.stash.owners;
  for (let i = 0; i < owners.length; i++) {
    const o = owners[i];
    if (!core.sims[o.settlement]) continue;
    coin += worldTransfer(core, stashOf(camp.id), treasuryOf(o.settlement), o.coin, 'stash returned');
    for (let g = 0; g < GOODS.length; g++) {
      back[GOODS[g]] += moveGoods(core, stashOf(camp.id), townOf(o.settlement), GOODS[g], o.goods[GOODS[g]], 'stash returned');
    }
  }
  // Loot nobody can claim is the clearing town's.
  const heir = core.sims[town] ? town : campJurisdiction(core, camp);
  if (core.sims[heir]) {
    coin += worldTransfer(core, stashOf(camp.id), treasuryOf(heir), camp.stash.coin, 'stash claimed');
    for (let g = 0; g < GOODS.length; g++) {
      back[GOODS[g]] += moveGoods(core, stashOf(camp.id), townOf(heir), GOODS[g], camp.stash.goods[GOODS[g]], 'stash claimed');
    }
  }
  camp.stash.owners = [];
  camp.strength = 0;
  camp.known = true;
  camp.clearedDay = day;
  camp.regrowDay = day + S.rules.threats.respawnDays;
  camp.assaultUntil = 0;
  camp.recovered = { day, by, coin, goods: cloneStock(back) };
  S.stats.campsCleared++;
  S.stats.returnedCoin += coin;
  S.stats.returnedGoods += stockUnits(back);
  // Its raiding party has nobody to go back to.
  for (let i = S.ambushes.length - 1; i >= 0; i--) {
    const a = S.ambushes[i];
    if (a.camp !== camp.id) continue;
    // What its runners were carrying off went back with the rest of the stash.
    S.stats.stashedGoods += stockUnits(a.grabbed);
    a.grabbed = emptyStock();
    endAmbush(core, a, true, false);
  }
  core.emit({ type: 'campCleared', camp: camp.id, by, returnedCoin: coin, returnedGoods: back, town: heir });
  const loot = coin > 0 || stockUnits(back) > 0 ? `; ${lootText(back, coin)} went back to their owners` : '';
  if (core.sims[heir]) {
    if (by === 'player') {
      // "You slew ...": the object of the verb, nothing more.
      urgentNews(core, heir, { kind: 'slew', about: 'player', weight: 4, detail: `${camp.kind === 'boar' ? '' : 'the '}${FOES[camp.kind]} of ${camp.name}` });
    } else {
      postNews(core, heir, {
        kind: 'sweep', about: nameOf(core, heir), weight: 3, detail: `${nameOf(core, heir)}'s wardens cleared ${camp.name}${loot}`,
        cause: camp.robberies > 0 ? `${camp.name} had robbed ${camp.robberies === 1 ? 'a cart' : `${camp.robberies} carts`} on the road`
          : camp.ambushes > 0 ? `${camp.name} had been harrying carts on the road` : `${camp.name} had shown itself by the road`,
      });
    }
  }
  if (by === 'wardens' && core.sims[heir]) {
    const road = S.roads[camp.road];
    if (road) shiftRegard(core, road.a, road.b, S.rules.diplomacy.sweepRegard, `${nameOf(core, heir)}'s wardens cleared ${camp.name}`);
  }
}

// ---------------------------------------------------------------------------- ambushes

function ambushById(core: WorldCore, id: number): Ambush | null {
  const list = core.state.ambushes;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

function ambushOn(core: WorldCore, caravan: number): Ambush | null {
  const list = core.state.ambushes;
  for (let i = 0; i < list.length; i++) if (list[i].caravan === caravan) return list[i];
  return null;
}

/** Let an ambush or a beast hold a cart `want` more minutes on this leg; the leg's deadline grows by what is granted. */
function grantDelay(core: WorldCore, c: Caravan, want: number): number {
  const n = Math.max(0, Math.min(Math.floor(want), core.state.rules.threats.maxDelayMin - c.delayMin));
  c.delayMin += n;
  c.phaseDeadline += n;
  return n;
}

function playerBeside(core: WorldCore, c: Caravan): boolean {
  const P = core.state.player;
  const dx = P.x - c.x, dz = P.z - c.z;
  const near = core.state.rules.threats.nearDist;
  return dx * dx + dz * dz <= near * near;
}

function startAmbush(core: WorldCore, camp: Camp, c: Caravan): void {
  const S = core.state, t = S.rules.threats;
  const granted = grantDelay(core, c, t.ambushHeadlessMin);
  const a: Ambush = {
    id: S.nextAmbushId++, camp: camp.id, caravan: c.id, x: c.x, z: c.z, startedAt: S.minute, live: false,
    resolveAt: S.minute + granted, foes: Math.max(1, Math.min(camp.strength, t.partyMax)), slain: 0,
    grabbed: emptyStock(), harass: harasses(camp.kind), playerNear: playerBeside(core, c),
  };
  S.ambushes.push(a);
  c.ambush = a.id;
  camp.known = true;
  camp.ambushes++;
  if (a.harass) camp.sightedDay = dayOf(S.minute);
  S.stats.ambushes++;
  core.emit({
    type: 'ambushStarted', id: a.id, camp: camp.id, caravan: c.id, x: a.x, z: a.z, foes: a.foes, live: false,
    kind: camp.kind, harass: a.harass, elder: camp.elder && camp.strength > 0, resolveAt: a.resolveAt,
  });
}

/** The robbers' share: lots off the cart and coin out of its purse, into the stash, owners recorded. */
function rob(core: WorldCore, a: Ambush, camp: Camp, c: Caravan, lots: boolean): { coin: number; goods: Stock } {
  const S = core.state, t = S.rules.threats, tc = S.trade;
  const goods = emptyStock();
  const who = owner(camp, c.home);
  if (lots) {
    const have: number[] = [];
    let total = 0;
    for (let i = 0; i < TRADE_GOODS.length; i++) {
      have[i] = Math.ceil(c.cargo[TRADE_GOODS[i]] / tc.lot[TRADE_GOODS[i]]);
      total += have[i];
    }
    let want = Math.ceil((total * t.robLotsPct) / 100);
    // The dearest lots first: tools, iron, then the sacks.
    for (let i = TRADE_GOODS.length - 1; i >= 0 && want > 0; i--) {
      const g = TRADE_GOODS[i];
      const n = Math.min(want, Math.ceil((have[i] * t.robLotsPct) / 100));
      if (n <= 0) continue;
      const moved = moveGoods(core, cargoOf(c.id), stashOf(camp.id), g, n * tc.lot[g], 'robbed');
      goods[g] += moved;
      who.goods[g] += moved;
      want -= n;
    }
  }
  const share = Math.min(Math.floor((c.purse * t.robCoinPct) / 100), t.robCoinMax, Math.max(0, t.stashCoinMax - camp.stash.coin));
  const coin = worldTransfer(core, purseOf(c.id), stashOf(camp.id), share, 'robbed');
  who.coin += coin;
  return { coin, goods };
}

/**
 * Close an ambush. `repelled`: the foes were driven off. `robNow`: they won and take their share
 * on the spot (the dice, or a live fight nobody reported any theft from).
 */
function endAmbush(core: WorldCore, a: Ambush, repelled: boolean, robNow: boolean, delayed = 0): void {
  const S = core.state, t = S.rules.threats, day = dayOf(S.minute);
  const at = S.ambushes.indexOf(a);
  if (at < 0) return;
  S.ambushes.splice(at, 1);
  const camp = campById(core, a.camp), c = caravanById(core, a.caravan);
  if (c && c.ambush === a.id) c.ambush = 0;
  const goods = cloneStock(a.grabbed);
  let coin = 0;
  if (camp && c && !a.harass && !repelled && (robNow || stockUnits(a.grabbed) > 0)) {
    const took = rob(core, a, camp, c, robNow && stockUnits(a.grabbed) === 0);
    coin = took.coin;
    for (let g = 0; g < GOODS.length; g++) goods[GOODS[g]] += took.goods[GOODS[g]];
  }
  const robbed = !a.harass && (coin > 0 || stockUnits(goods) > 0);
  if (robbed) {
    S.stats.robberies++;
    S.stats.stashedCoin += coin;
    S.stats.stashedGoods += stockUnits(goods);
  } else if (a.harass && !repelled) S.stats.harried++;
  else S.stats.repelled++;
  core.emit({
    type: 'ambushEnded', id: a.id, camp: a.camp, caravan: a.caravan, robbed, coin, goods, live: a.live,
    repelled: repelled && !robbed, slain: a.slain, delayed,
  });
  if (!camp || !c) return;
  const j = campJurisdiction(core, camp);
  if (robbed) {
    camp.robbedDay = day;
    camp.robberies++;
    c.robbed++;
    c.lostCoin += coin;
    // The Guard Captain details a guard to the cart for the next few days.
    c.escortUntilDay = day + t.escortDays;
    if (core.sims[j]) {
      const loot = lootText(goods, coin);
      urgentNews(core, j, {
        kind: 'ambush', about: c.name, weight: 4,
        detail: `${carrierTitle(c)} was robbed on the ${roadName(core, c)} by ${FOES[camp.kind]} from ${camp.name}${loot === '' ? '' : ` and lost ${loot}`}`,
        cause: `${camp.name} has not been cleared off ${nameOf(core, j)}'s stretch of road`,
      }, j === c.home ? undefined : [c.home]);
      // A cart robbed on the neighbour's side of the border: their wardens are blamed.
      if (j !== c.home && relationOf(S, j, c.home)) {
        shiftRegard(core, j, c.home, -S.rules.diplomacy.robBlame, `The ${c.name} was robbed on ${nameOf(core, j)}'s stretch of road`, j);
      }
    }
  } else if (core.sims[j]) {
    if (a.harass) {
      if (!repelled) postNews(core, j, { kind: 'ambush', about: c.name, weight: 2, detail: `${FOES[camp.kind]} of ${camp.name} harried ${carrierTitle(c)} on the ${roadName(core, c)}` });
    } else {
      postNews(core, j, { kind: 'ambush', about: c.name, weight: 3, detail: `${carrierTitle(c)} drove off ${FOES[camp.kind]} from ${camp.name} on the ${roadName(core, c)}` });
    }
  }
}

/** Nobody embodies it: guards-and-driver against the camp, one roll each (the cave raid's dice). */
function resolveHeadless(core: WorldCore, a: Ambush): void {
  const S = core.state, t = S.rules.threats;
  const camp = campById(core, a.camp), c = caravanById(core, a.caravan);
  if (!camp || !c) return endAmbush(core, a, true, false);
  const escort = c.escort + (a.playerNear ? 1 : 0);
  const attack = camp.strength + rngInt(S, 6);
  const defend = 2 + 2 * escort + rngInt(S, 6);
  if (defend >= attack) {
    // Driven off: one of them does not come back (a camp is never emptied by a carter; the boar only withdraws).
    if (camp.kind !== 'boar' && camp.strength > 1) {
      camp.strength--;
      a.slain++;
    }
    return endAmbush(core, a, true, false);
  }
  if (a.harass) {
    // The beasts get in among the oxen: the cart loses more time.
    const held = grantDelay(core, c, t.harassDelayMin);
    c.heldUntil = S.minute + held;
    return endAmbush(core, a, false, false, held);
  }
  endAmbush(core, a, false, true);
}

/** The whole party is down: whatever they were carrying off lies by the cart and goes back onto it. */
function handBack(core: WorldCore, a: Ambush, camp: Camp): void {
  const c = caravanById(core, a.caravan);
  if (!c) return;
  const who = owner(camp, c.home);
  for (let g = 0; g < GOODS.length; g++) {
    const good = GOODS[g];
    const moved = moveGoods(core, stashOf(camp.id), cargoOf(c.id), good, Math.min(a.grabbed[good], who.goods[good]), 'recovered');
    who.goods[good] -= moved;
    a.grabbed[good] -= moved;
  }
}

/** A camp's fighter fell (live): the head-count drops, and an emptied camp is cleared. */
function foeDown(core: WorldCore, camp: Camp, byPlayer: boolean, a: Ambush | null): void {
  const S = core.state;
  if (camp.strength <= 0) return;
  camp.strength--;
  camp.known = true;
  if (a) {
    a.slain++;
    if (a.slain >= a.foes) {
      // Nobody is left to run for the camp.
      handBack(core, a, camp);
      if (camp.strength > 0) endAmbush(core, a, true, false);
    }
  }
  if (camp.strength === 0) {
    const player = byPlayer || camp.assaultUntil > S.minute;
    const j = campJurisdiction(core, camp);
    clearCamp(core, camp, player ? 'player' : 'wardens', player && core.sims[S.player.settlement] ? S.player.settlement : j);
  }
}

// ---------------------------------------------------------------------------- the outlaw player

/** The hue and cry: heat where the law saw it, and a `stole_from` item that will reach the cart's home. */
function outlaw(core: WorldCore, c: Caravan): SettlementId {
  const S = core.state, day = dayOf(S.minute);
  const at = S.player.settlement;
  if (c.outlawDay === day) return at;
  c.outlawDay = day;
  S.stats.playerRobberies++;
  if (core.sims[at]) {
    core.sims[at].addHeat(S.rules.threats.robHeat);
    // Told in the town whose road it was; the next cart or courier carries it to the cart's home.
    urgentNews(core, at, {
      kind: 'stole_from', about: 'player', weight: 5,
      detail: `${carrierTitle(c)}${c.kind === 'courier' ? '' : ` of ${nameOf(core, c.home)}`}, on the ${roadName(core, c)}`,
    }, at === c.home ? undefined : [c.home]);
  }
  return at;
}

function playerGrab(core: WorldCore, c: Caravan, good: Good, qty: number): void {
  const moved = moveGoods(core, cargoOf(c.id), PACK, good, qty, 'robbed by the player');
  if (moved <= 0) return;
  const at = outlaw(core, c);
  const goods = emptyStock();
  goods[good] = moved;
  c.robbed++;
  core.emit({ type: 'caravanRobbed', id: c.id, by: 'player', coin: 0, goods, at });
}

function playerStrongbox(core: WorldCore, c: Caravan): void {
  const S = core.state, t = S.rules.threats;
  if (c.phase === 'idle' || c.boxTrip === c.tripStart || c.purse <= 0) return;
  const at = outlaw(core, c);
  if (!core.sims[at]) return;
  c.boxTrip = c.tripStart;
  // Out of the purse into the books of the town the player stands in, then into their own hand.
  const coin = worldTransfer(core, purseOf(c.id), treasuryOf(at), Math.min(Math.ceil((c.purse * t.robCoinPct) / 100), t.robCoinMax), 'robbed by the player');
  core.sims[at].transfer(TREASURY, PLAYER, coin, 'robbery');
  c.lostCoin += coin;
  core.emit({ type: 'caravanRobbed', id: c.id, by: 'player', coin, goods: emptyStock(), at });
}

/** A town that has heard the player robs carts buys nothing from their pack for `fenceDays`. */
export function knownRobber(core: WorldCore, s: SettlementId): boolean {
  const S = core.state, day = dayOf(S.minute);
  for (let i = S.news.length - 1; i >= 0; i--) {
    const n = S.news[i];
    if (n.kind === 'stole_from' && n.about === 'player' && day - n.day <= S.rules.threats.fenceDays && n.known.indexOf(s) >= 0) return true;
  }
  return false;
}

/**
 * How much of a good in the pack is the player's to sell: everything but the lots carried for an
 * accepted delivery, which belong to the town that is waiting for them.
 */
export function freePack(core: WorldCore, good: Good): number {
  const S = core.state;
  let free = S.player.pack[good] ?? 0;
  for (let i = 0; i < S.contracts.length; i++) {
    const k = S.contracts[i];
    if (k.state === 'accepted' && k.kind === 'deliver' && k.good === good) free -= k.carried ?? 0;
  }
  return Math.max(0, free);
}

/**
 * The player sells goods out of their pack to the town they stand in, at its posted price and
 * out of its spare coin. Refused where word of a robbery has already arrived. Lots carried for a
 * delivery are not for sale.
 */
export function sellPack(core: WorldCore, good: Good, qty: number): ActionResult & { sold: number; paid: number } {
  const S = core.state, at = S.player.settlement, sim = core.sims[at];
  const fail = (reason: string) => ({ ok: false, reason, sold: 0, paid: 0 });
  if (!sim || !isTradeGood(good)) return fail('Nobody here buys that');
  if (knownRobber(core, at)) return fail(`${nameOf(core, at)} has heard whose goods these are`);
  const price = S.settlements[at].prices[good];
  const spare = Math.max(0, sim.state.treasury - treasuryFloor(core, at));
  const free = freePack(core, good);
  const want = Math.min(Number.isFinite(qty) ? Math.floor(qty) : 0, free, price > 0 ? Math.floor(spare / price) : 0);
  if (want <= 0) {
    if (S.player.pack[good] <= 0) return fail(`No ${good} in your pack`);
    return fail(free <= 0 ? `That ${good} is promised to a delivery` : 'The steward has no coin to spare');
  }
  const sold = moveGoods(core, PACK, townOf(at), good, want, 'sold from the pack');
  const paid = sim.transfer(TREASURY, PLAYER, sold * price, 'trade');
  const rec = S.settlements[at];
  rec.today.imports[good] += sold;
  rec.total.imports[good] += sold;
  rec.today.spent += paid;
  rec.total.spent += paid;
  return { ok: true, reason: '', sold, paid };
}

// ---------------------------------------------------------------------------- reports from the 3D layer

/** Returns true when the report was one of the threat reports. */
export function threatsOnReport(core: WorldCore, r: WorldReport): boolean {
  const S = core.state, t = S.rules.threats;
  switch (r.type) {
    case 'ambushLive': {
      const a = ambushById(core, r.id);
      if (!a || a.live) return true;
      const c = caravanById(core, a.caravan);
      a.live = true;
      a.playerNear = true;
      S.stats.ambushesLive++;
      // No dice now: only the backstop, as far as the leg's delay budget allows.
      const more = c ? grantDelay(core, c, a.startedAt + t.ambushLiveMaxMin - a.resolveAt) : 0;
      a.resolveAt = Math.max(S.minute + 1, a.resolveAt + more);
      return true;
    }
    case 'ambushAbandon': {
      const a = ambushById(core, r.id);
      if (a && a.live) {
        a.live = false;
        a.resolveAt = S.minute;
      }
      return true;
    }
    case 'ambushOver': {
      const a = ambushById(core, r.id);
      if (!a) return true;
      const camp = campById(core, a.camp);
      // Driven off without a kill reported: one of them still thinks better of it.
      if (r.repelled && camp && a.slain === 0 && camp.kind !== 'boar' && camp.strength > 1) camp.strength--;
      if (!r.repelled && a.harass) {
        const c = caravanById(core, a.caravan);
        const held = c ? grantDelay(core, c, t.harassDelayMin) : 0;
        if (c) c.heldUntil = S.minute + held;
        endAmbush(core, a, false, false, held);
      } else {
        endAmbush(core, a, r.repelled, !r.repelled);
      }
      return true;
    }
    case 'cargoGrabbed': {
      const c = caravanById(core, r.caravan);
      if (!c) return true;
      if (r.by === 'player') {
        playerGrab(core, c, r.good, r.qty);
        return true;
      }
      const a = ambushOn(core, c.id);
      const camp = a ? campById(core, a.camp) : r.camp !== undefined ? campById(core, r.camp) : null;
      if (!camp || harasses(camp.kind)) return true;
      const moved = moveGoods(core, cargoOf(c.id), stashOf(camp.id), r.good, r.qty, 'grabbed');
      owner(camp, c.home).goods[r.good] += moved;
      if (a) a.grabbed[r.good] += moved;
      else S.stats.stashedGoods += moved;
      return true;
    }
    case 'cargoRecovered': {
      const c = caravanById(core, r.caravan);
      if (!c) return true;
      const a = ambushOn(core, c.id);
      const camp = a ? campById(core, a.camp) : r.camp !== undefined ? campById(core, r.camp) : null;
      if (!camp) return true;
      const who = owner(camp, c.home);
      const want = Math.min(Math.max(0, Math.floor(r.qty)), who.goods[r.good], a ? a.grabbed[r.good] : who.goods[r.good]);
      // Back onto the cart while the fight is on; afterwards, straight to the owner's barn.
      const moved = a
        ? moveGoods(core, stashOf(camp.id), cargoOf(c.id), r.good, want, 'recovered')
        : moveGoods(core, stashOf(camp.id), townOf(c.home), r.good, want, 'recovered');
      who.goods[r.good] -= moved;
      if (a) a.grabbed[r.good] -= moved;
      if (!a) {
        S.stats.returnedGoods += moved;
      }
      return true;
    }
    case 'foeSlain': {
      const camp = campById(core, r.camp);
      if (!camp) return true;
      const a = r.ambush !== undefined ? ambushById(core, r.ambush) : null;
      foeDown(core, camp, r.byPlayer, a && a.camp === camp.id ? a : null);
      return true;
    }
    case 'campAssaulted': {
      const camp = campById(core, r.camp);
      if (camp) {
        camp.assaultUntil = S.minute + t.assaultMin;
        camp.known = true;
      }
      return true;
    }
    case 'caravanStruck': {
      const c = caravanById(core, r.id);
      if (!c || c.phase === 'idle') return true;
      if (r.by === 'player') {
        outlaw(core, c);
      } else if (c.phase === 'outbound' || c.phase === 'inbound') {
        // A beast or a bandit got a blow in: the oxen baulk.
        const held = grantDelay(core, c, t.strikeDelayMin);
        c.heldUntil = Math.max(S.minute, c.heldUntil) + held;
      }
      return true;
    }
    case 'purseGrabbed': {
      const c = caravanById(core, r.caravan);
      if (c) playerStrongbox(core, c);
      return true;
    }
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------- the minute and the day

/** Does this camp come down to the road for this caravan? (One roll per pass.) */
function comesDown(core: WorldCore, camp: Camp, c: Caravan): boolean {
  const S = core.state, t = S.rules.threats;
  if (camp.strength <= 0 || c.kind === 'courier') return false;
  const harass = harasses(camp.kind);
  if (!harass) {
    // Robbers want a cart with something on it.
    if (c.kind !== 'cart') return false;
    if (c.purse <= 0 && stockUnits(c.cargo) <= 0) return false;
  }
  const need = harass ? t.ambushHeadlessMin : t.ambushHeadlessMin;
  if (c.delayMin + need > t.maxDelayMin) return false;
  let pct = t.ambushPct[camp.kind] * camp.strength;
  if (camp.kind === 'cultists') {
    const m = minuteOfDay(S.minute);
    pct = (pct * (m >= t.duskFrom || m < 300 ? t.cultDuskPct : t.cultDayPct)) / 100;
  }
  for (let i = 0; i < c.escort; i++) pct = (pct * t.escortPct) / 100;
  return rngInt(S, 1000) < Math.round(pct * 10);
}

function watchRoads(core: WorldCore): void {
  const S = core.state;
  for (let i = 0; i < S.caravans.length; i++) {
    const c = S.caravans[i];
    if (c.phase !== 'outbound' && c.phase !== 'inbound') continue;
    const road = S.roads[c.road];
    if (!road) continue;
    if (c.watchLeg !== c.phaseSince) {
      c.watchLeg = c.phaseSince;
      c.watchS = endS(road, c.phase === 'outbound' ? c.home : c.dest);
    }
    if (c.watchS === c.s) continue;
    const lo = Math.min(c.watchS, c.s), hi = Math.max(c.watchS, c.s);
    c.watchS = c.s;
    if (c.ambush !== 0) continue;
    for (let k = 0; k < S.camps.length; k++) {
      const camp = S.camps[k];
      if (camp.road !== c.road || camp.roadS <= lo || camp.roadS > hi) continue;
      if (comesDown(core, camp, c)) {
        startAmbush(core, camp, c);
        break;
      }
    }
  }
}

function guardsOf(core: WorldCore, s: SettlementId): number {
  const v = core.sims[s].state.villagers;
  let n = 0;
  for (let i = 0; i < v.length; i++) if (v[i].role === 'guard') n++;
  return n;
}

/** A town's wardens ride against the worst known camp on its side of the border (an ally's wardens ride with them): dice against its strength. */
function sweep(core: WorldCore, town: SettlementId): void {
  const S = core.state, t = S.rules.threats, day = dayOf(S.minute);
  const rec = S.settlements[town];
  if (day - rec.sweepDay < t.sweepEveryDays) return;
  const guards = guardsOf(core, town);
  if (guards <= 0) return;
  let target: Camp | null = null;
  for (let i = 0; i < S.camps.length; i++) {
    const camp = S.camps[i], road = S.roads[camp.road];
    if (!road || !camp.known || camp.strength <= 0 || camp.kind === 'boar') continue;
    if (campJurisdiction(core, camp) !== town) continue;
    if (!target) target = camp;
    else {
      // The camp sitting on stolen goods first, then the one nearest to breaking.
      const a = stashEmpty(camp) ? 0 : 1, b = stashEmpty(target) ? 0 : 1;
      if (a > b || (a === b && camp.strength < target.strength)) target = camp;
    }
  }
  if (!target) return;
  rec.sweepDay = day;
  S.stats.sweeps++;
  const road = S.roads[target.road];
  const rel = relationOf(S, town, otherEnd(road, town));
  const bonus = t.sweepBonus + (rel && rel.stance === 'allied' ? t.alliedSweepBonus : 0);
  const attack = guards + bonus + rngInt(S, 6);
  const defend = target.strength + rngInt(S, 6);
  const won = attack >= defend;
  const slain = won ? Math.min(target.strength, attack - defend >= 3 ? 2 : 1) : 0;
  target.strength -= slain;
  if (slain > 0) target.regrowDay = Math.max(target.regrowDay, day + t.regrowDays); // a beaten camp licks its wounds
  core.emit({ type: 'wardenSweep', camp: target.id, town, won, slain, strength: target.strength });
  if (won && target.strength === 0) clearCamp(core, target, 'wardens', town);
}

/** One sim-minute of the roads. */
export function tickThreats(core: WorldCore): void {
  const S = core.state, t = S.rules.threats, now = S.minute;
  // 1. ambushes under way
  for (let i = S.ambushes.length - 1; i >= 0; i--) {
    const a = S.ambushes[i];
    const c = caravanById(core, a.caravan);
    if (!c || c.ambush !== a.id || (c.phase !== 'outbound' && c.phase !== 'inbound')) {
      // The cart is gone (forced on by its deadline, or brought home through the ledger).
      endAmbush(core, a, true, false);
    } else if (now >= a.resolveAt) {
      if (a.live) endAmbush(core, a, stockUnits(a.grabbed) === 0, false); // the backstop: whatever was taken stands
      else resolveHeadless(core, a);
    }
  }
  if (S.camps.length === 0) return;
  // 2. carts passing a camp's stretch of road
  if (dayOf(now) > t.quietDays) watchRoads(core);
  const m = minuteOfDay(now);
  // 3. camps regroup at midnight
  if (m === 0) {
    const day = dayOf(now);
    for (let i = 0; i < S.camps.length; i++) {
      const camp = S.camps[i];
      if (camp.strength >= camp.cap || day < camp.regrowDay) continue;
      if (camp.strength <= 0) {
        // A cleared camp is back: fewer of them, and nobody knows it until they show themselves.
        camp.strength = Math.max(1, Math.min(camp.cap, t.respawnStrength));
        camp.known = false;
      } else {
        camp.strength++;
      }
      camp.regrowDay = day + t.regrowDays;
    }
  }
  // 4. the wardens ride after the midday meal
  if (m === t.sweepAt) for (let i = 0; i < core.sims.length; i++) sweep(core, i);
}
