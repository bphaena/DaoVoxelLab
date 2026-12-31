/**
 * The words of the realm's player-facing pages (src/npc/society/realmText.ts), built from a real
 * realm's snapshot so the lines are checked against what the sim actually posts and charges.
 */
import { describe, expect, it } from 'vitest';
import { DAY } from '../src/sim';
import { createWorldSim, defaultWorldSpec, type Contract, type RealmContractRow, type WorldEvent, type WorldSim, type WorldSpec } from '../src/sim/world';
import {
  abandonCost, boardRows, closeToast, contractAct, contractAsk, contractLines, contractOption, contractReward, debtLine, embargoLine,
  embargoPreview, freePack, gateLine, giftChoices, giftPreview, giftRegard, ledgerContract, macroLine, namesFrom, stanceLine, tariffChoices,
  tariffPreview, timeLeft,
} from '../src/npc/society/realmText';

const EMERALD = 0, REDSTONE = 1, PLAYER = -1;
const QUIET: WorldSpec['rules'] = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };

function realm(seed: number, rules?: WorldSpec['rules']): WorldSim {
  const spec = defaultWorldSpec();
  if (rules) spec.rules = rules;
  return createWorldSim({ seed, spec });
}

function standIn(w: WorldSim, s: number): void {
  const gate = w.settlement(s).sim.layout.gateRoad;
  expect(w.setPlayerPos(gate.x, gate.z)).toBe(s);
}

/** Tick until a contract of the kind is posted. */
function posted(w: WorldSim, ok: (k: Contract) => boolean, limitMin: number): Contract {
  for (let i = 0; i < limitMin; i++) {
    w.tick(1);
    for (const e of w.drainEvents() as WorldEvent[]) if (e.type === 'contractPosted' && ok(e.contract)) return e.contract;
  }
  throw new Error('no such contract was posted');
}

describe('realm text: time left', () => {
  it('reads in days and hours, hours, then minutes, always rounding down', () => {
    expect(timeLeft(2 * DAY + 6 * 60 + 59)).toBe('2 d 6 h');
    expect(timeLeft(3 * DAY + 20)).toBe('3 d');
    expect(timeLeft(DAY - 1)).toBe('23 h');
    expect(timeLeft(5 * 60 + 59)).toBe('5 h');
    expect(timeLeft(179)).toBe('2 h 55 min');
    expect(timeLeft(100)).toBe('1 h 40 min');
    expect(timeLeft(62)).toBe('1 h');
    expect(timeLeft(59)).toBe('59 min');
    expect(timeLeft(1)).toBe('1 min');
    expect(timeLeft(0)).toBe('due now');
    expect(timeLeft(-30)).toBe('due now');
  });
});

describe('realm text: the Contracts page, from a real board', () => {
  /** Day 4, a Famine in Redstone Gorge: Emerald Hollow's board asks for grain to be carried over. */
  function hungry(): { w: WorldSim; k: Contract } {
    const w = realm(2, QUIET);
    w.tick(3 * DAY + 600 - w.state.minute);
    w.drainEvents();
    expect(w.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
    for (const camp of w.state.camps) w.report({ type: 'campAssaulted', camp: camp.id });
    // The event carries a copy; the board's own record is the one that changes when it is taken.
    const k = w.contract(posted(w, (c) => c.kind === 'deliver' && c.good === 'grain', 3 * DAY).id)!;
    return { w, k };
  }

  it('lists a board with what is asked, the reward, the time left and the state; Enter accepts only at the poster', () => {
    const { w, k } = hungry();
    standIn(w, EMERALD);
    const snap = w.snapshot(), names = namesFrom(snap), C = w.state.rules.contracts;
    const rows = boardRows(snap, EMERALD);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(C.perBoard);
    const row = rows.find((r) => r.id === k.id)!;
    const o = contractOption(row, rows.indexOf(row), names, EMERALD, true);
    expect(o).toMatchObject({
      key: String(rows.indexOf(row) + 1), id: String(k.id), title: 'Deliver Urgent Grain',
      detail: `Carry ${k.qty} grain from the yard to the steward of Redstone Gorge.`,
      pay: `${C.reward.deliver} coin · +${C.standing.deliver} Standing${k.standingOther > 0 ? ` · +${k.standingOther} in Redstone Gorge` : ''}`,
      tag: 'OPEN', tone: 'dim', active: false, selected: true,
    });
    expect(o.due).toMatch(/^1 d 1[12] h left · \d+ voxels off$/);
    expect(contractAct(row, EMERALD)).toBe('accept');
    expect(contractAct(row, REDSTONE)).toBe('');
    // Every line on both boards is one sentence that names its own town or road, and says nothing of Poise.
    for (const b of snap.boards) for (const r of b.contracts) {
      const line = contractAsk(r, names, b.settlement);
      expect(line.length).toBeGreaterThan(20);
      expect(line.length).toBeLessThan(110);
      expect(line.endsWith('.')).toBe(true);
      expect(contractReward(r, names)).toContain(`${r.reward} coin`);
    }
    // Redstone Gorge's own board does not list Emerald's delivery until it is being carried.
    expect(boardRows(snap, REDSTONE).some((r) => r.id === k.id)).toBe(false);
  });

  it('a taken delivery: on the HUD, off the Sell page, first row at the receiving board, and the cost of dropping it', () => {
    const { w, k } = hungry();
    standIn(w, EMERALD);
    expect(w.acceptContract(k.id).ok).toBe(true);
    let snap = w.snapshot();
    const names = namesFrom(snap), R = w.state.rules;
    expect(contractLines(snap)).toEqual([{ id: k.id, title: 'Deliver Urgent Grain', left: timeLeft(k.deadline - w.state.minute), urgent: false }]);
    expect(contractOption(boardRows(snap, EMERALD).find((r) => r.id === k.id)!, 0, names, EMERALD, false)).toMatchObject({ tag: 'TAKEN', active: true, tone: undefined });
    // The lots in the pack are the contract's, not the player's to sell.
    expect(snap.player.pack.grain).toBe(k.carried);
    expect(freePack(snap.player.pack, snap.contracts)).toEqual([]);
    expect(freePack({ ...snap.player.pack, grain: k.carried! + 2, bread: 1 }, snap.contracts)).toEqual([{ good: 'grain', qty: 2 }, { good: 'bread', qty: 1 }]);
    expect(abandonCost(k, names, EMERALD, R)).toBe(`Abandoning Deliver Urgent Grain costs ${R.contracts.abandonStanding} Standing in Emerald Hollow; the notice goes back up.`);
    expect(abandonCost(k, names, REDSTONE, R)).toContain('is theft');
    // Over the border: it heads Redstone Gorge's page, ready to hand over.
    standIn(w, REDSTONE);
    snap = w.snapshot();
    const there = boardRows(snap, REDSTONE);
    expect(there[0].id).toBe(k.id);
    expect(contractAct(there[0], REDSTONE)).toBe('deliver');
    expect(contractOption(there[0], 0, names, REDSTONE, true)).toMatchObject({
      tag: 'HAND OVER HERE', active: true, detail: `Hand the ${k.qty} grain from Emerald Hollow to the steward here.`,
    });
    expect(contractOption(there[0], 0, names, REDSTONE, true).due).toMatch(/ left$/);
    // Handed over: the sim's own event makes the toast.
    expect(w.deliverContract(k.id).ok).toBe(true);
    const done = (w.drainEvents() as WorldEvent[]).find((e) => e.type === 'contractDone')!;
    expect(done.type === 'contractDone' && closeToast(w.contract(k.id), done)).toBe(`Deliver Urgent Grain done · +${k.reward} coin · +${R.contracts.standing.deliver + k.standingOther} Standing across both towns`);
    expect(contractLines(w.snapshot())).toEqual([]);
    const closed = w.snapshot().boards[EMERALD].contracts.find((r) => r.id === k.id);
    if (closed) expect(contractOption(closed, 0, names, EMERALD, false)).toMatchObject({ tag: 'DONE', tone: 'good', detail: 'Done and paid.', due: '' });
  });

  it('shows at most three held contracts, the soonest deadline first, and marks the urgent', () => {
    const { w } = hungry();
    const snap = w.snapshot();
    const row = (id: number, minutesLeft: number): RealmContractRow => ({ ...snap.boards[EMERALD].contracts[0], id, title: `Notice ${id}`, state: 'accepted', minutesLeft });
    const fake = { ...snap, boards: [{ ...snap.boards[EMERALD], contracts: [row(1, 3000), row(2, 90), row(3, 700)] }, { ...snap.boards[REDSTONE], contracts: [row(4, 200)] }] };
    expect(contractLines(fake)).toEqual([
      { id: 2, title: 'Notice 2', left: '1 h 30 min', urgent: true },
      { id: 4, title: 'Notice 4', left: '3 h', urgent: false },
      { id: 3, title: 'Notice 3', left: '11 h', urgent: false },
    ]);
  });

  it('tells a notice nobody took (lapsed) from work that was taken and failed', () => {
    const { w, k } = hungry();
    const names = namesFrom(w.snapshot());
    const row = w.snapshot().boards[EMERALD].contracts.find((r) => r.id === k.id)!;
    const untaken: RealmContractRow = { ...row, state: 'failed', reason: 'expired', minutesLeft: 0 };
    expect(contractOption(untaken, 0, names, EMERALD, false)).toMatchObject({ tag: 'LAPSED', tone: 'dim', detail: 'Nobody took it in time; the reward went back to the treasury.' });
    expect(contractOption({ ...untaken, reason: 'the wardens got there first' }, 0, names, EMERALD, false).detail).toBe('Taken down: the wardens got there first.');
    expect(ledgerContract(untaken).left).toBe('lapsed');
    const taken: RealmContractRow = { ...untaken, acceptedAt: 400 };
    expect(contractOption(taken, 0, names, EMERALD, false)).toMatchObject({ tag: 'FAILED', tone: 'bad', detail: 'Failed: expired.' });
    expect(ledgerContract(taken).left).toBe('failed');
  });

  it('words a failure with the sim\'s reason, and a Ledger row with board, reward, time left and the taken mark', () => {
    const { w, k } = hungry();
    expect(closeToast(k, { type: 'contractFailed', reason: 'the deadline passed' })).toBe('Deliver Urgent Grain failed · the deadline passed');
    standIn(w, EMERALD);
    let row = w.snapshot().boards[EMERALD].contracts.find((r) => r.id === k.id)!;
    expect(ledgerContract(row)).toEqual({ title: 'Deliver Urgent Grain', board: 'Emerald Hollow', reward: `${k.reward} coin · +${k.standing} Standing`, left: timeLeft(row.minutesLeft), mark: '' });
    w.acceptContract(k.id);
    row = w.snapshot().boards[EMERALD].contracts.find((r) => r.id === k.id)!;
    expect(ledgerContract(row).mark).toBe('TAKEN');
    // The Famine that asked for it, with its days left.
    const m = w.snapshot().macro[0];
    expect(macroLine(m)).toBe(`Famine in Redstone Gorge · ${m.daysLeft === 1 ? '1 day left' : `${m.daysLeft} days left`}`);
    expect(macroLine({ ...m, kind: 'feast', name: 'Emerald Hollow', daysLeft: 0 })).toBe('Feast in Emerald Hollow · ends tonight');
  });
});

describe('realm text: the Chief\'s Desk, Realm page', () => {
  it('steps tariffs from custom through the cap and says what each change costs, as the sim then charges it', () => {
    const w = realm(1, QUIET);
    const D = w.state.rules.diplomacy;
    expect(tariffChoices(D.tariffMax)).toEqual([-1, 0, 5, 10, 15, 20, 25, 30, 35, 40]);
    const before = w.snapshot().relations[0];
    expect(stanceLine(before)).toBe(`Cordial · regard +${D.startRegard}`);
    expect(gateLine(before)).toBe("Emerald Hollow's gate 5% · Redstone Gorge's gate 5%");
    expect(tariffPreview(20, before.tariffAtA, before.tariff, 'Redstone Gorge')).toBe('20% at your gate: costs 3 regard with Redstone Gorge at once, and its Chief answers a tariff above custom in kind.');
    w.settlement(EMERALD).sim.state.office.holder = PLAYER;
    expect(w.setTariff(EMERALD, REDSTONE, 20).ok).toBe(true);
    const after = w.snapshot().relations[0];
    expect(after.regard).toBe(before.regard - 3);
    expect(after.tariffAtA).toBe(20);
    expect(tariffPreview(-1, after.tariffAtA, after.tariff, 'Redstone Gorge')).toBe(`Back to custom (${after.tariff}%): Redstone Gorge takes it kindly, +1 regard.`);
    expect(tariffPreview(20, 20, after.tariff, 'Redstone Gorge')).toBe('20% at your gate: what the gate charges now.');
    // Allies charge nothing by custom, and a Chief lets 5% pass unanswered: the page must not promise an answer.
    expect(tariffPreview(5, 0, 0, 'Redstone Gorge', D.tariff.cordial)).toBe('5% at your gate: costs 1 regard with Redstone Gorge at once.');
    expect(tariffPreview(10, 0, 0, 'Redstone Gorge', D.tariff.cordial)).toBe('10% at your gate: costs 2 regard with Redstone Gorge at once, and its Chief answers a tariff above custom in kind.');
    expect(w.setTariff(EMERALD, REDSTONE, -1).ok).toBe(true);
    expect(w.snapshot().relations[0].regard).toBe(after.regard + 1);
  });

  it('steps gifts within the rules and the treasury, and promises the regard the courier then delivers', () => {
    const w = realm(1, QUIET);
    const R = w.state.rules, D = R.diplomacy;
    const top = D.giftMaxRegard * D.giftCoinPerRegard;
    const all = giftChoices(R, 1000);
    expect(all[0]).toBe(D.giftMin);
    expect(all[all.length - 1]).toBe(top);
    for (let i = 1; i < all.length; i++) expect(all[i]).toBeGreaterThan(all[i - 1]);
    expect(giftChoices(R, 20).every((n) => n <= 20)).toBe(true);
    expect(giftChoices(R, D.giftMin - 1)).toEqual([]);
    expect(giftRegard(R, 30)).toBe(Math.floor(30 / D.giftCoinPerRegard));
    expect(giftRegard(R, 10000)).toBe(D.giftMaxRegard);
    expect(giftPreview(R, 30, 'Redstone Gorge')).toBe(`30 coin from the treasury: a courier carries it to Redstone Gorge, and it buys ${giftRegard(R, 30)} regard when it is handed over.`);
    // The sim agrees.
    w.settlement(EMERALD).sim.state.office.holder = PLAYER;
    const before = w.snapshot().relations[0].regard;
    expect(w.sendGift(EMERALD, REDSTONE, 30)).toMatchObject({ ok: true });
    let got = 0;
    for (let i = 0; i < 2 * DAY && !got; i++) {
      w.tick(1);
      for (const e of w.drainEvents() as WorldEvent[]) if (e.type === 'giftDelivered') got = 1;
    }
    expect(got).toBe(1);
    expect(w.snapshot().relations[0].regard).toBeGreaterThanOrEqual(before + giftRegard(R, 30) - 1);
  });

  it('says what an embargo costs before it is declared, and reads one that is running', () => {
    const w = realm(1, QUIET);
    const R = w.state.rules, D = R.diplomacy;
    expect(embargoPreview(R, 'Redstone Gorge')).toBe(`No chartered cart passes between the two towns for ${D.embargoDays} days: costs ${D.embargoRegard} regard with Redstone Gorge. The peddler and the couriers still pass.`);
    expect(embargoLine(w.snapshot().relations[0])).toBe('');
    w.settlement(EMERALD).sim.state.office.holder = PLAYER;
    const before = w.snapshot().relations[0].regard;
    expect(w.declareEmbargo(EMERALD, REDSTONE).ok).toBe(true);
    const r = w.snapshot().relations[0];
    expect(r.regard).toBe(before - D.embargoRegard);
    expect(embargoLine(r)).toBe(`Gates closed to chartered carts by Emerald Hollow · ${timeLeft(r.embargoMin)} left`);
    expect(debtLine(r)).toBe('');
    expect(debtLine({ ...r, debt: 14 })).toBe('Emerald Hollow owes Redstone Gorge 14 coin for food sent on credit');
    expect(debtLine({ ...r, debt: -9 })).toBe('Redstone Gorge owes Emerald Hollow 9 coin for food sent on credit');
  });
});
