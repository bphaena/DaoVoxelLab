/**
 * The words of the realm's player-facing pages: the Notice Board's Contracts and Sell pages, the
 * accepted-contract lines on the HUD, the Realm page of the Chief's Desk and the Ledger's region
 * tab. Pure (no three.js, no DOM): every line is built from a realm snapshot row and the realm's
 * own rules, so it is unit-tested headless and names nothing the sim does not do.
 */
import type { Contract, RealmContractRow, RealmRelationRow, RealmRules, RealmSnapshot, SettlementId } from '../../sim/world';
import type { ContractLine, VillageJobOption } from '../../types';

const DAY_MIN = 1440;

/** "2 d 6 h", "5 h", "1 h 40 min", "25 min"; "due now" at nothing left. Rounds down: never promises time that is not there. */
export function timeLeft(minutes: number): string {
  const m = Math.floor(minutes);
  if (!(m > 0)) return 'due now';
  if (m >= DAY_MIN) {
    const d = Math.floor(m / DAY_MIN), h = Math.floor((m % DAY_MIN) / 60);
    return h > 0 ? `${d} d ${h} h` : `${d} d`;
  }
  if (m >= 180) return `${Math.floor(m / 60)} h`;
  if (m >= 60) {
    const rest = m % 60 - (m % 60) % 5;
    return rest > 0 ? `${Math.floor(m / 60)} h ${rest} min` : `${Math.floor(m / 60)} h`;
  }
  return `${m} min`;
}

/** A contract with under three hours left is urgent. */
export const URGENT_MIN = 180;

/** Names the lines need that a contract row does not carry. */
export interface ContractNames {
  town(id: SettlementId): string;
  /** A caravan's own name ("Green Banner cart"), or '' when it is not on the books. */
  cart(id: number): string;
}

export function namesFrom(snap: RealmSnapshot): ContractNames {
  return {
    town: (id) => snap.settlements[id]?.name ?? 'the next town',
    cart: (id) => {
      for (let i = 0; i < snap.caravans.length; i++) if (snap.caravans[i].id === id) return snap.caravans[i].name;
      return '';
    },
  };
}

function firstSentence(text: string): string {
  const cut = text.search(/[.;](\s|$)/);
  return cut < 0 ? text : `${text.slice(0, cut)}.`;
}

/** What a contract asks, in one line. `here` is the town whose board it is read at. */
export function contractAsk(k: Contract, names: ContractNames, here: SettlementId): string {
  const to = k.to !== undefined ? names.town(k.to) : '';
  switch (k.kind) {
    case 'escort': {
      const cart = k.caravan !== undefined ? names.cart(k.caravan) : '';
      return `Ride with ${cart ? `the ${cart}` : 'the cart'} and see it through ${to || 'the next town'}'s gate unrobbed.`;
    }
    case 'deliver':
      if (k.to === here && k.poster !== here) return `Hand the ${k.qty ?? 0} ${k.good ?? 'goods'} from ${names.town(k.poster)} to the steward here.`;
      return `Carry ${k.qty ?? 0} ${k.good ?? 'goods'} from the yard to the steward of ${to || 'the next town'}.`;
    case 'hunt':
      if (k.target === 'cave') return `Fell ${k.need ?? 0} of what lives in ${names.town(k.poster)}'s cave, or empty a chamber.`;
      return firstSentence(k.detail);
    default:
      return firstSentence(k.detail);
  }
}

/** "16 coin · +3 Standing" (and the Standing the other town adds, where it does). */
export function contractReward(k: Contract, names: ContractNames): string {
  let out = `${k.reward} coin · +${k.standing} Standing`;
  if (k.standingOther > 0 && k.to !== undefined && k.to !== k.poster) out += ` · +${k.standingOther} in ${names.town(k.to)}`;
  return out;
}

/** What the sim says of a closed contract, as a sentence. */
export function closedLine(k: Contract): string {
  if (k.state === 'done') return 'Done and paid.';
  const why = k.reason || 'expired';
  // A notice nobody had taken did not fail anyone: it lapsed, or came down for the sim's reason.
  if (!k.acceptedAt) return why === 'expired' ? 'Nobody took it in time; the reward went back to the treasury.' : `Taken down: ${why}.`;
  return `Failed: ${why}.`;
}

/** What Enter does on a contract row read at `here`, or '' when nothing. */
export type ContractAct = 'accept' | 'deliver' | '';

export function contractAct(k: Contract, here: SettlementId): ContractAct {
  if (k.state === 'open' && k.poster === here) return 'accept';
  if (k.state === 'accepted' && k.kind === 'deliver' && k.to === here) return 'deliver';
  return '';
}

/**
 * The rows of a town's Contracts page: its own board (taken first, then open, then closed), then
 * the deliveries the player carries that are addressed to this town.
 */
export function boardRows(snap: RealmSnapshot, here: SettlementId): RealmContractRow[] {
  const out: RealmContractRow[] = [];
  const own = snap.boards[here]?.contracts ?? [];
  for (let i = 0; i < own.length; i++) out.push(own[i]);
  for (let b = 0; b < snap.boards.length; b++) {
    if (snap.boards[b].settlement === here) continue;
    const rows = snap.boards[b].contracts;
    for (let i = 0; i < rows.length; i++) if (contractAct(rows[i], here) === 'deliver') out.unshift(rows[i]);
  }
  return out;
}

/** One Contracts-page row as the board panel draws it. */
export function contractOption(k: RealmContractRow, index: number, names: ContractNames, here: SettlementId, selected: boolean): VillageJobOption {
  const act = contractAct(k, here);
  const closed = k.state === 'done' || k.state === 'failed';
  const tag = k.state === 'open' ? 'OPEN' : k.state === 'accepted' ? (act === 'deliver' ? 'HAND OVER HERE' : 'TAKEN') : k.state === 'done' ? 'DONE' : k.acceptedAt ? 'FAILED' : 'LAPSED';
  return {
    key: String(index + 1), id: String(k.id), title: k.title,
    detail: closed ? closedLine(k) : contractAsk(k, names, here),
    pay: contractReward(k, names),
    due: closed ? '' : `${timeLeft(k.minutesLeft)} left${k.distance >= 1 && act !== 'deliver' ? ` · ${Math.round(k.distance)} voxels off` : ''}`,
    wanted: false, active: k.state === 'accepted', tag,
    tone: k.state === 'done' ? 'good' : k.state === 'failed' ? (k.acceptedAt ? 'bad' : 'dim') : k.state === 'open' ? 'dim' : undefined,
    selected,
  };
}

/** What abandoning costs, said before the second press. */
export function abandonCost(k: Contract, names: ContractNames, here: SettlementId, rules: RealmRules): string {
  const cost = `${rules.contracts.abandonStanding} Standing in ${names.town(k.poster)}`;
  if (k.kind === 'deliver' && (k.carried ?? 0) > 0 && here !== k.poster) {
    return `Abandoning ${k.title} here, with the ${k.good ?? 'goods'} still in your pack, is theft: the contract fails, it costs ${cost} and ${names.town(k.poster)} will hear of it.`;
  }
  return `Abandoning ${k.title} costs ${cost}; the notice goes back up.`;
}

/** The accepted contracts for the HUD: soonest deadline first, three at most. */
export function contractLines(snap: RealmSnapshot, max = 3): ContractLine[] {
  const out: ContractLine[] = [];
  for (let b = 0; b < snap.boards.length; b++) {
    const rows = snap.boards[b].contracts;
    for (let i = 0; i < rows.length; i++) {
      const k = rows[i];
      if (k.state === 'accepted') out.push({ id: k.id, title: k.title, left: timeLeft(k.minutesLeft), urgent: k.minutesLeft < URGENT_MIN });
    }
  }
  const left = (id: number): number => {
    for (let b = 0; b < snap.boards.length; b++) for (const k of snap.boards[b].contracts) if (k.id === id) return k.minutesLeft;
    return 0;
  };
  out.sort((x, y) => left(x.id) - left(y.id) || x.id - y.id);
  if (out.length > max) out.length = max;
  return out;
}

/** The toast for a contract that has just closed, in the sim's own words. */
export function closeToast(k: Contract | null, e: { type: 'contractDone'; paid: number; standing: number } | { type: 'contractFailed'; reason: string }): string {
  const title = k ? k.title : 'Contract';
  if (e.type === 'contractDone') {
    // The sim reports one figure; for a delivery or an escort it is the Standing earned in both towns.
    const both = !!k && k.standingOther > 0 && k.to !== undefined && k.to !== k.poster;
    return `${title} done · +${e.paid} coin${e.standing > 0 ? ` · +${e.standing} Standing${both ? ' across both towns' : ''}` : ''}`;
  }
  return `${title} failed · ${e.reason}`;
}

// ---------------------------------------------------------------------------- the pack

/** Goods in the pack that are the player's to sell: everything but the lots carried for an accepted delivery. */
export function freePack(pack: Readonly<Record<string, number>>, contracts: readonly Contract[]): { good: string; qty: number }[] {
  const out: { good: string; qty: number }[] = [];
  for (const good in pack) {
    let free = pack[good];
    for (let i = 0; i < contracts.length; i++) {
      const k = contracts[i];
      if (k.state === 'accepted' && k.kind === 'deliver' && k.good === good) free -= k.carried ?? 0;
    }
    if (free > 0) out.push({ good, qty: free });
  }
  return out;
}

// ---------------------------------------------------------------------------- the Chief's Desk, Realm page

/** The tariffs a Chief can decree: back to custom (-1), then 0 up to the cap in steps of 5. */
export function tariffChoices(max: number): number[] {
  const out = [-1];
  for (let p = 0; p <= max; p += 5) out.push(p);
  if (out[out.length - 1] !== max) out.push(max);
  return out;
}

/**
 * What decreeing `pct` (-1 = custom) would do, said before it is done. `now` is what this gate
 * charges today, `custom` the stance's customary rate, `answered` the rate above which the other
 * Chief answers in kind (custom, and never less than the cordial rate: see `diplomacy.ts`).
 */
export function tariffPreview(pct: number, now: number, custom: number, other: string, answered = custom): string {
  const after = pct < 0 ? custom : pct;
  const what = pct < 0 ? `Back to custom (${custom}%)` : `${pct}% at your gate`;
  if (after > now) {
    const cost = Math.ceil((after - now) / 5);
    return `${what}: costs ${cost} regard with ${other} at once${after > Math.max(custom, answered) ? `, and its Chief answers a tariff above custom in kind` : ''}.`;
  }
  if (after < now) return `${what}: ${other} takes it kindly, +1 regard.`;
  return `${what}: what the gate charges now.`;
}

/** The gift sizes a Chief can step through: from the least gift up to what buys the most regard, never more than the treasury can spare. */
export function giftChoices(rules: RealmRules, spare: number): number[] {
  const d = rules.diplomacy, step = Math.max(1, d.giftCoinPerRegard) * 2, top = d.giftMaxRegard * d.giftCoinPerRegard;
  const out: number[] = [];
  for (let n = d.giftMin; n <= top; n += step) if (n <= spare) out.push(n);
  if (top <= spare && out[out.length - 1] !== top) out.push(top);
  return out;
}

/** Regard a gift of `amount` coin buys when the courier hands it over. */
export function giftRegard(rules: RealmRules, amount: number): number {
  const d = rules.diplomacy;
  return Math.min(d.giftMaxRegard, Math.floor(amount / Math.max(1, d.giftCoinPerRegard)));
}

export function giftPreview(rules: RealmRules, amount: number, other: string): string {
  return `${amount} coin from the treasury: a courier carries it to ${other}, and it buys ${giftRegard(rules, amount)} regard when it is handed over.`;
}

export function embargoPreview(rules: RealmRules, other: string): string {
  const d = rules.diplomacy;
  return `No chartered cart passes between the two towns for ${d.embargoDays} days: costs ${d.embargoRegard} regard with ${other}. The peddler and the couriers still pass.`;
}

/** "cordial · regard +29" with the stance spelled for people. */
export function stanceLine(r: RealmRelationRow): string {
  return `${r.stance[0].toUpperCase()}${r.stance.slice(1)} · regard ${r.regard > 0 ? '+' : ''}${r.regard}`;
}

/** Who owes whom for food sent on credit, or '' when nobody does. */
export function debtLine(r: RealmRelationRow): string {
  if (r.debt === 0) return '';
  const debtor = r.debt > 0 ? r.names[0] : r.names[1], creditor = r.debt > 0 ? r.names[1] : r.names[0];
  return `${debtor} owes ${creditor} ${Math.abs(r.debt)} coin for food sent on credit`;
}

/** "Gates closed by Redstone Gorge · 1 d 4 h left", or '' with no embargo. */
export function embargoLine(r: RealmRelationRow): string {
  if (!r.embargo) return '';
  const by = r.embargoBy === r.a ? r.names[0] : r.embargoBy === r.b ? r.names[1] : '';
  return `Gates closed to chartered carts${by ? ` by ${by}` : ''} · ${timeLeft(r.embargoMin)} left`;
}

/** What each gate charges the other town's carts: "Emerald Hollow's gate 5% · Redstone Gorge's gate 15%". */
export function gateLine(r: RealmRelationRow): string {
  return `${r.names[0]}'s gate ${r.tariffAtA}% · ${r.names[1]}'s gate ${r.tariffAtB}%`;
}

// ---------------------------------------------------------------------------- the Ledger

/** "Famine in Redstone Gorge · 3 days left" for a running Famine or Feast. */
export function macroLine(m: RealmSnapshot['macro'][number]): string {
  const left = m.daysLeft ?? 0;
  const word = m.kind === 'famine' ? 'Famine' : 'Feast';
  return `${word} in ${m.name} · ${left <= 0 ? 'ends tonight' : left === 1 ? '1 day left' : `${left} days left`}`;
}

/** A Ledger contract row: board, what, reward, time left, whether the player has taken it. */
export function ledgerContract(k: RealmContractRow): { title: string; board: string; reward: string; left: string; mark: string } {
  return {
    title: k.title, board: k.posterName, reward: `${k.reward} coin · +${k.standing} Standing`,
    left: k.state === 'open' || k.state === 'accepted' ? timeLeft(k.minutesLeft) : k.state === 'done' ? 'done' : k.acceptedAt ? 'failed' : 'lapsed',
    mark: k.state === 'accepted' ? 'TAKEN' : '',
  };
}
