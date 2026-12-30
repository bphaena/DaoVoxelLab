/**
 * Famine and Feast (plan §6.8): the seasons, one settlement at a time.
 *
 *   Famine  3 - 5 days   the harvest gives about a third, and the steward keeps half as much
 *                        again in the granary (`setModifiers`): food is dearer there at once, so
 *                        the carts haul grain and bread to it before anything else;
 *   Feast   2 - 3 days   the harvest doubles: the glut fills the barn, food is cheap and the
 *                        cart carries the surplus over the border. Meals go through the town's
 *                        ordinary meal path, so a Feast moves no coin (see below).
 *
 * Each town has its next event planned ahead in `SettlementRecord.nextMacro`. The first Famine of
 * a realm is guaranteed inside days 6 - 10, in the town with the least land under the plough per
 * mouth (the one a blight hurts), and the first Feast follows in another town. An event always
 * has an end day and ends on it; a Famine never starts while another town is still in one. Both
 * are told as news and sent ahead by courier.
 *
 * No coin treat. A treasury handing every villager the price of a feast-day meal looks harmless,
 * but a villager's wage less the head tax is exactly two meals, so coin given to wallets never
 * comes back: measured over a 100-day soak it drained a treasury to its trade floor, the town
 * could no longer buy its neighbour's goods, and the neighbour starved. So a Feast is goods only.
 */
import { dayOf, minuteOfDay } from '../clock';
import { rngInt } from '../rng';
import type { WorldCore } from './core';
import { activeMacro } from './core';
import { urgentNews } from './diplomacy';
import { postNews } from './news';
import { computePrices } from './prices';
import type { ActionResult, MacroEvent, MacroKind, SettlementId } from './types';

/** Ended events the realm keeps for the Ledger. */
const KEPT = 12;

function between(core: WorldCore, range: [number, number]): number {
  const lo = Math.min(range[0], range[1]), hi = Math.max(range[0], range[1]);
  return lo + rngInt(core.state, hi - lo + 1);
}

/** Plan the next event for a town, `gapDays` after `fromDay`. */
function planNext(core: WorldCore, s: SettlementId, fromDay: number): void {
  const m = core.state.rules.macro;
  const kind: MacroKind = rngInt(core.state, 100) < m.faminePct ? 'famine' : 'feast';
  core.state.settlements[s].nextMacro = {
    kind, startDay: fromDay + between(core, m.gapDays), days: between(core, kind === 'famine' ? m.famineDays : m.feastDays),
  };
}

/**
 * The seasons of a new realm: one town is promised the first Famine (day 6 - 10), another the
 * first Feast; every other town waits its ordinary gap.
 */
export function planFirstMacros(core: WorldCore): void {
  const S = core.state, m = S.rules.macro, n = core.sims.length;
  if (!m.auto || n === 0) return;
  // The first blight falls where there is the least land under the plough for each mouth.
  let famine = 0;
  const land = (i: number): number => core.sims[i].layout.plots.length / Math.max(1, core.sims[i].state.villagers.length);
  for (let i = 1; i < n; i++) if (land(i) < land(famine)) famine = i;
  const feast = n > 1 ? (famine + 1 + rngInt(S, n - 1)) % n : -1;
  for (let i = 0; i < n; i++) {
    if (i === famine) {
      S.settlements[i].nextMacro = { kind: 'famine', startDay: m.firstFamineDay + rngInt(S, Math.max(1, m.firstFamineSpan)), days: between(core, m.famineDays) };
    } else if (i === feast) {
      S.settlements[i].nextMacro = { kind: 'feast', startDay: m.firstFeastDay + rngInt(S, Math.max(1, m.firstFeastSpan)), days: between(core, m.feastDays) };
    } else {
      planNext(core, i, dayOf(S.minute));
    }
  }
}

/** A town founded later joins the seasons after an ordinary gap. */
export function planMacroFor(core: WorldCore, s: SettlementId): void {
  if (core.state.rules.macro.auto) planNext(core, s, dayOf(core.state.minute));
}

/** Prices follow the granary at once (not counted as a stock-take). */
function repost(core: WorldCore, s: SettlementId): void {
  core.state.settlements[s].prices = computePrices(core, s);
}

function start(core: WorldCore, kind: MacroKind, s: SettlementId, days: number): MacroEvent {
  const S = core.state, m = S.rules.macro, day = dayOf(S.minute), sim = core.sims[s];
  const name = S.settlements[s].name;
  const e: MacroEvent = { id: S.nextMacroId++, kind, settlement: s, startDay: day, endDay: day + Math.max(1, Math.floor(days)), active: true };
  const was = { ...S.settlements[s].prices };
  S.macro.push(e);
  if (kind === 'famine') {
    S.stats.famines++;
    sim.setModifiers({ harvestMult: m.famineHarvest, reserveMult: m.famineReserve });
    repost(core, s);
    core.emit({ type: 'macroStarted', id: e.id, kind, settlement: s, endDay: e.endDay, was, now: { ...S.settlements[s].prices } });
    urgentNews(core, s, { kind: 'famine', about: name, weight: 5, detail: `famine has struck ${name}: its harvest is failing and the granary is rationed until day ${e.endDay}` });
  } else {
    S.stats.feasts++;
    sim.setModifiers({ harvestMult: m.feastHarvest, reserveMult: 1 });
    repost(core, s);
    core.emit({ type: 'macroStarted', id: e.id, kind, settlement: s, endDay: e.endDay, was, now: { ...S.settlements[s].prices } });
    urgentNews(core, s, { kind: 'feast', about: name, weight: 4, detail: `${name} is keeping a Feast until day ${e.endDay}: a bumper harvest, with bread to spare` });
  }
  return e;
}

function end(core: WorldCore, e: MacroEvent): void {
  const S = core.state, name = S.settlements[e.settlement].name;
  e.active = false;
  core.sims[e.settlement].setModifiers({ harvestMult: 1, reserveMult: 1 });
  repost(core, e.settlement);
  core.emit({ type: 'macroEnded', id: e.id, kind: e.kind, settlement: e.settlement });
  postNews(core, e.settlement, {
    kind: e.kind === 'famine' ? 'famine_over' : 'feast_over', about: name, weight: 2,
    detail: e.kind === 'famine' ? `the Famine in ${name} is over: its fields are bearing again` : `the Feast in ${name} is over`,
  });
  if (S.rules.macro.auto && !S.settlements[e.settlement].nextMacro) planNext(core, e.settlement, dayOf(S.minute));
  // Keep the running events and the last few ended ones.
  let ended = 0;
  for (let i = S.macro.length - 1; i >= 0; i--) {
    if (S.macro[i].active) continue;
    ended++;
    if (ended > KEPT) S.macro.splice(i, 1);
  }
}

function famineElsewhere(core: WorldCore, s: SettlementId): boolean {
  const list = core.state.macro;
  for (let i = 0; i < list.length; i++) if (list[i].active && list[i].kind === 'famine' && list[i].settlement !== s) return true;
  return false;
}

/** Start a Famine or a Feast by hand (tests, the playtest console). Refused while the town is already in one. */
export function triggerMacro(core: WorldCore, kind: MacroKind, s: SettlementId, days?: number): ActionResult & { id: number } {
  if (!core.sims[s]) return { ok: false, reason: 'No such town', id: 0 };
  if (activeMacro(core.state, s)) return { ok: false, reason: `${core.state.settlements[s].name} is already in a ${activeMacro(core.state, s)!.kind === 'famine' ? 'Famine' : 'Feast'}`, id: 0 };
  const m = core.state.rules.macro;
  const range = kind === 'famine' ? m.famineDays : m.feastDays;
  const e = start(core, kind, s, days !== undefined && Number.isFinite(days) ? Math.max(1, Math.min(10, Math.floor(days))) : range[0]);
  return { ok: true, reason: '', id: e.id };
}

/** Once a day, at midnight: events that have run their days end, events that are due begin. */
export function tickMacro(core: WorldCore): void {
  const S = core.state;
  if (minuteOfDay(S.minute) !== 0) return;
  const day = dayOf(S.minute);
  for (let i = S.macro.length - 1; i >= 0; i--) {
    const e = S.macro[i];
    if (e.active && day >= e.endDay) end(core, e);
  }
  if (!S.rules.macro.auto) return;
  for (let s = 0; s < core.sims.length; s++) {
    const next = S.settlements[s].nextMacro;
    if (!next || day < next.startDay || activeMacro(S, s)) continue;
    // One Famine at a time: the realm must always have a granary to buy from.
    if (next.kind === 'famine' && famineElsewhere(core, s)) continue;
    S.settlements[s].nextMacro = null;
    start(core, next.kind, s, next.days);
  }
}
