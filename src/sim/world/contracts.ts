/**
 * Contracts (plan §6.11): paid work on each town's Notice Board.
 *
 * Every morning each town looks at what troubles it and posts work, at most `perBoard` live
 * notices a board. The reward is real coin: it leaves the paying treasury for the realm's
 * escrow the moment the notice goes up (never out of the wage money), and comes out again
 * exactly once: to the player who did the work, or back to the treasury that put it up.
 *
 *   Escort Caravan            ride with the town's cart to the far gate; it must not be robbed
 *   Clear Roadside Bandits    break up a camp (cultists likewise) before the wardens do
 *   Hunt Spirit Boar          bring the boar down
 *   Hunt Cave Threat          thin the town's cave: so many kills, or a chamber emptied
 *   Deliver Urgent Grain      carry lots from this town's yard to the neighbour that is short
 *   Deliver Urgent Iron       (posted here, paid for by the town that needs them)
 *
 * Every notice has a deadline; a lapsed one is refunded to the coin. The realm resolves them
 * all by itself: nothing waits on the player.
 */
import { dayOf, minuteOfDay } from '../clock';
import { PLAYER, TREASURY } from '../types';
import { cartTrip, embargoed, relationOf } from './caravan';
import type { WorldCore } from './core';
import { famineAt, treasuryFloor } from './core';
import { neighboursOf } from './diplomacy';
import { campById, caravanById, moveGoods, townOf, treasuryOf, worldTransfer } from './ledger';
import { postNews } from './news';
import { storeReserve, storeStock } from './prices';
import { pointAt } from './road';
import { campJurisdiction } from './threats';
import type { ActionResult, Camp, Caravan, Contract, ContractKind, SettlementId, TradeGood, WorldEvent } from './types';

const ESCROW = { k: 'escrow' } as const;
const PACK = { k: 'pack' } as const;

const nameOf = (core: WorldCore, s: SettlementId): string => core.state.settlements[s].name;
const ok = (): ActionResult => ({ ok: true, reason: '' });
const no = (reason: string): ActionResult => ({ ok: false, reason });

export function contractById(core: WorldCore, id: number): Contract | null {
  const list = core.state.contracts;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

const live = (k: Contract): boolean => k.state === 'open' || k.state === 'accepted';

/** Notices still up (open or accepted) on a town's board. */
export function liveOnBoard(core: WorldCore, s: SettlementId): number {
  const list = core.state.contracts;
  let n = 0;
  for (let i = 0; i < list.length; i++) if (list[i].poster === s && live(list[i])) n++;
  return n;
}

function acceptedCount(core: WorldCore): number {
  const list = core.state.contracts;
  let n = 0;
  for (let i = 0; i < list.length; i++) if (list[i].state === 'accepted') n++;
  return n;
}

/** Every kill the player has made, wherever their purse is now. */
function playerKills(core: WorldCore): number {
  let n = 0;
  for (let i = 0; i < core.sims.length; i++) n += core.sims[i].state.player.kills;
  return n;
}

function playerBeside(core: WorldCore, x: number, z: number): boolean {
  const P = core.state.player, near = core.state.rules.threats.nearDist;
  const dx = P.x - x, dz = P.z - z;
  return dx * dx + dz * dz <= near * near;
}

/** Where the work is (the cart, the camp, the cave mouth, the far gate). */
export function contractSite(core: WorldCore, k: Contract): { x: number; z: number } {
  const S = core.state;
  if (k.kind === 'escort' && k.caravan !== undefined) {
    const c = caravanById(core, k.caravan);
    if (c) return { x: c.x, z: c.z };
  }
  if (k.camp !== undefined) {
    const camp = campById(core, k.camp);
    if (camp) {
      const road = S.roads[camp.road];
      return k.kind === 'clear' || !road ? { x: camp.site.x, z: camp.site.z } : camp.kind === 'boar' ? { x: camp.site.x, z: camp.site.z } : pointAt(road, camp.roadS);
    }
  }
  if (k.kind === 'deliver' && k.to !== undefined && core.sims[k.to]) {
    const g = core.sims[k.to].layout.gateRoad;
    return { x: g.x, z: g.z };
  }
  if (k.target === 'cave' && core.sims[k.poster]) {
    const m = core.sims[k.poster].layout.caveMouth;
    if (m) return { x: m.x, z: m.z };
  }
  const g = core.sims[k.poster].layout.gateRoad;
  return { x: g.x, z: g.z };
}

// ---------------------------------------------------------------------------- settling

function standingFor(core: WorldCore, s: SettlementId, n: number): number {
  if (!core.sims[s] || n === 0) return 0;
  const P = core.sims[s].state.player;
  const before = P.standing;
  P.standing = Math.max(0, P.standing + n);
  return P.standing - before;
}

function close(core: WorldCore, k: Contract, state: 'done' | 'failed', reason: string): void {
  k.state = state;
  k.reason = reason;
  k.closedDay = dayOf(core.state.minute);
}

/** The work is done: the reward leaves escrow for the player's hand, Standing where it was earned. */
function complete(core: WorldCore, k: Contract, deed: string, deedAt: SettlementId): void {
  const S = core.state, at = S.player.settlement;
  let paid = 0;
  if (core.sims[at]) {
    // Escrow -> the books of the town the player stands in -> their own purse.
    paid = worldTransfer(core, ESCROW, treasuryOf(at), k.reward, 'contract reward');
    core.sims[at].transfer(TREASURY, PLAYER, paid, 'contract');
  }
  S.stats.escrowPaid += paid;
  S.stats.contractsDone++;
  let standing = standingFor(core, k.poster, k.standing);
  const other = k.kind === 'deliver' || k.kind === 'escort' ? k.to : undefined;
  if (other !== undefined && other !== k.poster) standing += standingFor(core, other, k.standingOther);
  close(core, k, 'done', '');
  core.emit({ type: 'contractDone', id: k.id, paid, standing });
  // Told as tidings of the town whose notice it was ("The road brought word that ...").
  if (deed && core.sims[deedAt]) postNews(core, deedAt, { kind: 'contract', about: nameOf(core, k.poster), weight: 3, detail: deed });
}

/** The work lapsed or went wrong: the reward goes back to the treasury that put it up. */
function fail(core: WorldCore, k: Contract, reason: string): void {
  const S = core.state;
  const refunded = worldTransfer(core, ESCROW, treasuryOf(k.payer), k.reward, 'contract refund');
  S.stats.escrowRefunded += refunded;
  const wasAccepted = k.state === 'accepted';
  // A notice nobody took, or one that ran out of time, lapsed; work taken and botched failed.
  if (!wasAccepted || reason === 'expired') S.stats.contractsExpired++;
  else S.stats.contractsFailed++;
  close(core, k, 'failed', reason);
  if (wasAccepted && k.kind === 'deliver') undelivered(core, k);
  core.emit({ type: 'contractFailed', id: k.id, reason, refunded });
}

/**
 * A delivery that will not be made. Standing in the poster's town, the player hands the lots
 * back; anywhere else they have walked off with the town's goods, and the town says so.
 */
function undelivered(core: WorldCore, k: Contract): void {
  const S = core.state;
  if (k.good === undefined || !k.carried) return;
  if (S.player.settlement === k.poster) {
    k.carried -= moveGoods(core, PACK, townOf(k.poster), k.good, k.carried, 'delivery handed back');
  }
  if (k.carried > 0 && core.sims[k.poster]) {
    core.sims[k.poster].addHeat(S.rules.contracts.undeliveredHeat);
    postNews(core, k.poster, {
      kind: 'stole_from', about: 'player', weight: 4,
      // "You stole from ...".
      detail: `${nameOf(core, k.poster)}, keeping the ${k.good} it sent for ${k.to !== undefined ? nameOf(core, k.to) : 'a neighbour'}`,
    });
  }
  k.carried = 0;
}

// ---------------------------------------------------------------------------- posting

function sameJob(a: Contract, kind: ContractKind, poster: SettlementId, key: { camp?: number; caravan?: number; to?: SettlementId; good?: string; target?: string }): boolean {
  return a.kind === kind && a.poster === poster && a.camp === key.camp && a.caravan === key.caravan && a.to === key.to && a.good === key.good && a.target === key.target;
}

interface Draft {
  kind: ContractKind;
  title: string;
  detail: string;
  deadline: number;
  payer?: SettlementId;
  camp?: number;
  caravan?: number;
  to?: SettlementId;
  good?: TradeGood;
  qty?: number;
  target?: 'cave' | 'boar';
  need?: number;
}

/** Put a notice up: the reward goes into escrow now, or the notice does not go up. */
function post(core: WorldCore, poster: SettlementId, d: Draft): Contract | null {
  const S = core.state, r = S.rules.contracts, day = dayOf(S.minute);
  if (liveOnBoard(core, poster) >= r.perBoard) return null;
  const key = { camp: d.camp, caravan: d.caravan, to: d.to, good: d.good, target: d.target };
  // Not while the same job is still up, or was settled too lately.
  for (let i = 0; i < S.contracts.length; i++) if (sameJob(S.contracts[i], d.kind, poster, key)) return null;
  const payer = d.payer ?? poster;
  const reward = r.reward[d.kind];
  const spare = core.sims[payer].state.treasury - treasuryFloor(core, payer);
  if (reward <= 0 || spare < r.spareMult * reward) return null;
  let out = reward;
  for (let i = 0; i < S.contracts.length; i++) if (live(S.contracts[i]) && S.contracts[i].payer === payer) out += S.contracts[i].reward;
  if (out > r.escrowMax) return null;
  const held = worldTransfer(core, treasuryOf(payer), ESCROW, reward, 'contract escrow');
  if (held < reward) {
    worldTransfer(core, ESCROW, treasuryOf(payer), held, 'contract refund');
    return null;
  }
  const other = d.to;
  let standingOther = 0;
  if (other !== undefined && other !== poster) {
    const rel = relationOf(S, poster, other);
    const cut = rel && (rel.stance === 'tense' || rel.stance === 'feud');
    standingOther = cut ? Math.floor((r.standing[d.kind] * r.tenseStandingPct) / 100) : r.standing[d.kind];
  }
  const k: Contract = {
    id: S.nextContractId++, kind: d.kind, poster, title: d.title, reward, standing: r.standing[d.kind], postedDay: day,
    deadline: d.deadline, state: 'open', payer, detail: d.detail, standingOther, acceptedAt: 0, closedDay: 0, reason: '',
  };
  if (d.camp !== undefined) k.camp = d.camp;
  if (d.caravan !== undefined) k.caravan = d.caravan;
  if (d.to !== undefined) k.to = d.to;
  if (d.good !== undefined) k.good = d.good;
  if (d.qty !== undefined) k.qty = d.qty;
  if (d.target !== undefined) k.target = d.target;
  if (d.need !== undefined) k.need = d.need;
  S.contracts.push(k);
  S.stats.contractsPosted++;
  S.stats.escrowed += reward;
  core.emit({ type: 'contractPosted', contract: { ...k } });
  return k;
}

function robbers(camp: Camp): boolean {
  return camp.kind === 'bandits' || camp.kind === 'cultists';
}

function townCart(core: WorldCore, s: SettlementId): Caravan | null {
  const list = core.state.caravans;
  for (let i = 0; i < list.length; i++) if (list[i].kind === 'cart' && list[i].home === s) return list[i];
  return null;
}

/** The morning round for one board, most pressing first. */
function postFor(core: WorldCore, s: SettlementId): void {
  const S = core.state, r = S.rules.contracts, now = S.minute, day = dayOf(now), tc = S.trade;
  const sim = core.sims[s], name = nameOf(core, s);
  const near = neighboursOf(core, s);

  // 1. A neighbour is short of something this yard has to spare: carry it over.
  for (let i = 0; i < near.length; i++) {
    const to = near[i];
    if (embargoed(core, s, to)) continue;
    const goods: TradeGood[] = ['grain', 'iron'];
    for (let g = 0; g < goods.length; g++) {
      const good = goods[g], qty = r.deliverLots * tc.lot[good];
      const reserve = storeReserve(core.sims[to], good);
      const short = good === 'grain'
        ? famineAt(S, to) || storeStock(core.sims[to], 'grain') * 100 < reserve * r.deliverShortPct
        : reserve > 0 && storeStock(core.sims[to], 'iron') * 100 < reserve * r.deliverShortPct;
      if (!short || sim.tradeAvailable(good) < qty || famineAt(S, s)) continue;
      post(core, s, {
        kind: 'deliver', title: good === 'grain' ? 'Deliver Urgent Grain' : 'Deliver Urgent Iron', payer: to, to, good, qty,
        detail: `Carry ${qty} ${good} from ${name}'s yard to the steward of ${nameOf(core, to)}, who is short of it.`,
        deadline: now + r.deadlineMin.deliver,
      });
    }
  }

  // 2. Camps on this town's side of the border.
  for (let i = 0; i < S.camps.length; i++) {
    const camp = S.camps[i];
    if (!camp.known || camp.strength <= 0 || campJurisdiction(core, camp) !== s) continue;
    const road = S.roads[camp.road];
    if (robbers(camp)) {
      if (camp.strength < r.clearMinStrength && !(camp.robbedDay > 0 && day - camp.robbedDay <= r.clearRobbedDays)) continue;
      post(core, s, {
        kind: 'clear', title: camp.kind === 'bandits' ? 'Clear Roadside Bandits' : 'Clear Roadside Cultists', camp: camp.id,
        detail: `Break up ${camp.name} beside the ${road.name}. What they took goes back to its owners.`,
        deadline: now + r.deadlineMin.clear,
      });
    } else if (camp.kind === 'boar') {
      post(core, s, {
        kind: 'hunt', title: 'Hunt Spirit Boar', camp: camp.id, target: 'boar',
        detail: `Bring down the spirit boar of ${camp.name}; it has been at the carts on the ${road.name}.`,
        deadline: now + r.deadlineMin.hunt,
      });
    }
  }

  // 3. The town's own cave.
  if (core.specs[s].features.cave) {
    const cave = sim.state.cave;
    let alive = 0, total = 0;
    for (let i = 0; i < cave.chambers.length; i++) {
      alive += cave.chambers[i].alive;
      total += cave.chambers[i].total;
    }
    const full = total > 0 && alive * 100 >= total * r.caveCensusPct;
    const raided = S.settlements[s].raidLossDay > 0 && day - S.settlements[s].raidLossDay <= r.caveRaidDays;
    if (alive > 0 && (full || raided)) {
      post(core, s, {
        kind: 'hunt', title: 'Hunt Cave Threat', target: 'cave', need: Math.min(r.caveKills, alive),
        detail: raided
          ? `Raiders from the cave got into ${name}'s stores. Fell ${Math.min(r.caveKills, alive)} of what lives there, or empty a chamber.`
          : `${name}'s cave is full again. Fell ${Math.min(r.caveKills, alive)} of what lives there, or empty a chamber.`,
        deadline: now + r.deadlineMin.hunt,
      });
    }
  }

  // 4. Today's cart, when it has a trip to make and robbers are known on the road it will take.
  const cart = townCart(core, s);
  const trip = cart && cart.phase === 'idle' && day >= cart.restUntilDay ? cartTrip(core, cart) : null;
  if (cart && trip) {
    const road = trip.road, to = road.a === s ? road.b : road.a;
    let danger: Camp | null = null;
    for (let i = 0; i < S.camps.length; i++) {
      const camp = S.camps[i];
      if (camp.road !== road.id || !camp.known || !robbers(camp) || camp.strength < r.escortMinStrength) continue;
      if (!danger || camp.strength > danger.strength) danger = camp;
    }
    if (danger) {
      post(core, s, {
        kind: 'escort', title: 'Escort Caravan', caravan: cart.id, to,
        detail: `Ride with the ${cart.name} when it leaves the yard this morning and see it through ${nameOf(core, to)}'s gate unrobbed. ${danger.name} is watching the ${road.name}.`,
        // Until the evening: a cart that stays in after all needs no escort.
        deadline: now - minuteOfDay(now) + 22 * 60,
      });
    }
  }
}

// ---------------------------------------------------------------------------- the player's side

export function acceptContract(core: WorldCore, id: number): ActionResult {
  const S = core.state, r = S.rules.contracts;
  const k = contractById(core, id);
  if (!k || k.state !== 'open') return no('That notice is no longer up');
  if (S.minute >= k.deadline) return no('That notice has lapsed');
  if (S.player.settlement !== k.poster) return no(`Take it from the Notice Board in ${nameOf(core, k.poster)}`);
  if (acceptedCount(core) >= r.maxAccepted) return no(`You already carry ${r.maxAccepted} contracts`);
  if (k.kind === 'deliver') {
    if (k.good === undefined || k.to === undefined) return no('That notice is no longer up');
    const got = moveGoods(core, townOf(k.poster), PACK, k.good, k.qty ?? 0, 'delivery loaded');
    if (got <= 0) return no('The yard has none to spare this morning');
    k.carried = got;
    k.qty = got;
  }
  if (k.kind === 'hunt' && k.target === 'cave') k.baseline = playerKills(core);
  if (k.kind === 'escort') {
    const c = k.caravan !== undefined ? caravanById(core, k.caravan) : null;
    if (!c || (c.phase !== 'idle' && c.phase !== 'loading' && c.phase !== 'outbound')) return no('The cart has already gone through');
    k.missed = false;
  }
  k.state = 'accepted';
  k.acceptedAt = S.minute;
  core.emit({ type: 'contractAccepted', id: k.id });
  return ok();
}

/** Walk away from accepted work: a point of Standing, and the notice goes back up (a delivery's lots go back to the yard). */
export function abandonContract(core: WorldCore, id: number): ActionResult {
  const S = core.state, r = S.rules.contracts;
  const k = contractById(core, id);
  if (!k || k.state !== 'accepted') return no('You hold no such contract');
  standingFor(core, k.poster, -r.abandonStanding);
  core.emit({ type: 'contractAbandoned', id: k.id });
  if (k.kind === 'deliver' && k.carried) {
    if (S.player.settlement === k.poster && k.good !== undefined) {
      k.carried -= moveGoods(core, PACK, townOf(k.poster), k.good, k.carried, 'delivery handed back');
    }
    // Lots that did not come back: the notice comes down and the town calls it theft.
    if (k.carried > 0) {
      fail(core, k, 'abandoned with the goods');
      return ok();
    }
  }
  k.state = 'open';
  k.acceptedAt = 0;
  delete k.baseline;
  delete k.missed;
  return ok();
}

/** Hand a delivery to the steward of the town it was meant for (the player must stand in that town). */
export function deliverContract(core: WorldCore, id: number): ActionResult & { delivered: number } {
  const S = core.state;
  const k = contractById(core, id);
  if (!k || k.state !== 'accepted' || k.kind !== 'deliver' || k.to === undefined || k.good === undefined) return { ...no('You hold no such delivery'), delivered: 0 };
  if (S.player.settlement !== k.to) return { ...no(`The lots are for ${nameOf(core, k.to)}`), delivered: 0 };
  const want = k.carried ?? 0;
  if (S.player.pack[k.good] < want) return { ...no(`You no longer carry all ${want} ${k.good}`), delivered: 0 };
  const good = k.good as TradeGood;
  const delivered = moveGoods(core, PACK, townOf(k.to), k.good, want, 'delivered');
  k.carried = want - delivered;
  // The receiving steward pays the yard the lots came from, at its posted price, out of spare coin.
  const price = S.settlements[k.poster].prices[good];
  const spare = Math.max(0, core.sims[k.to].state.treasury - treasuryFloor(core, k.to));
  const cost = worldTransfer(core, treasuryOf(k.to), treasuryOf(k.poster), Math.min(delivered * price, spare), 'delivery paid');
  const from = S.settlements[k.poster], to = S.settlements[k.to];
  from.today.exports[good] += delivered; from.total.exports[good] += delivered;
  from.today.earned += cost; from.total.earned += cost;
  to.today.imports[good] += delivered; to.total.imports[good] += delivered;
  to.today.spent += cost; to.total.spent += cost;
  complete(core, k, `a cultivator answered ${nameOf(core, k.poster)}'s notice and carried ${delivered} ${k.good} to ${nameOf(core, k.to)} when it was short`, k.to);
  return { ...ok(), delivered };
}

// ---------------------------------------------------------------------------- progress

export function contractsOnEvent(core: WorldCore, e: WorldEvent): void {
  const S = core.state, list = S.contracts;
  switch (e.type) {
    case 'campCleared': {
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (!live(k) || k.camp !== e.camp || (k.kind !== 'clear' && k.kind !== 'hunt')) continue;
        if (k.state === 'accepted' && e.by === 'player') complete(core, k, '', k.poster); // `clearCamp` tells the deed itself
        else fail(core, k, e.by === 'wardens' ? 'the wardens got there first' : 'cleared before the notice was taken');
      }
      return;
    }
    case 'ambushStarted': {
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (k.state !== 'accepted' || k.kind !== 'escort' || k.caravan !== e.caravan) continue;
        if (!playerBeside(core, e.x, e.z)) k.missed = true;
      }
      return;
    }
    case 'ambushEnded': {
      if (!e.robbed) return;
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (live(k) && k.kind === 'escort' && k.caravan === e.caravan) fail(core, k, 'the cart was robbed');
      }
      return;
    }
    case 'caravanRobbed': {
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (live(k) && k.kind === 'escort' && k.caravan === e.id) fail(core, k, 'the cart was robbed');
      }
      return;
    }
    case 'caravanArrived': {
      const c = caravanById(core, e.id);
      if (!c || e.at !== c.dest || e.at === c.home) return;
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (!live(k) || k.kind !== 'escort' || k.caravan !== e.id) continue;
        if (k.state === 'open') fail(core, k, 'the cart went without an escort');
        else if (e.turnedBack) fail(core, k, 'the cart was turned back at the gate');
        else if (k.missed || !playerBeside(core, c.x, c.z)) fail(core, k, 'you were not with the cart');
        else complete(core, k, `a cultivator answered ${nameOf(core, k.poster)}'s notice, rode with the ${c.name} caravan and saw it safe through the gate`, e.at);
      }
      return;
    }
    case 'caravanReturned': {
      // Home again (or limped home) with the notice still up: the trip is over.
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        if (live(k) && k.kind === 'escort' && k.caravan === e.id) fail(core, k, 'the cart came home early');
      }
      return;
    }
    default:
      return;
  }
}

/** One sim-minute: deadlines, the cave hunts, and at dawn the boards. */
export function tickContracts(core: WorldCore): void {
  const S = core.state, r = S.rules.contracts, now = S.minute, list = S.contracts;
  for (let i = 0; i < list.length; i++) {
    const k = list[i];
    if (!live(k)) continue;
    if (k.state === 'accepted' && k.kind === 'hunt' && k.target === 'cave' && core.sims[k.poster]) {
      const cave = core.sims[k.poster].state.cave;
      let emptied = false;
      for (let c = 0; c < cave.chambers.length; c++) if (cave.chambers[c].clearedAt > k.acceptedAt) emptied = true;
      if (emptied || playerKills(core) - (k.baseline ?? 0) >= (k.need ?? r.caveKills)) {
        complete(core, k, `a cultivator answered ${nameOf(core, k.poster)}'s notice and thinned the cave that raids the town`, k.poster);
        continue;
      }
    }
    if (now >= k.deadline) fail(core, k, 'expired');
  }
  // A raid that got away with food is remembered (the realm polls; it never drains a town's events).
  for (let s = 0; s < core.sims.length; s++) {
    const last = core.sims[s].state.cave.last, rec = S.settlements[s];
    if (last && last.id !== rec.seen.raidId) {
      rec.seen.raidId = last.id;
      if (last.stolen > 0) rec.raidLossDay = last.day;
    }
  }
  if (minuteOfDay(now) !== r.postAt) return;
  // Dawn: yesterday's settled notices come down, then each board is looked over.
  const day = dayOf(now);
  for (let i = list.length - 1; i >= 0; i--) {
    if (!live(list[i]) && day - list[i].closedDay >= Math.max(1, r.repostDays)) list.splice(i, 1);
  }
  for (let s = 0; s < core.sims.length; s++) postFor(core, s);
}
