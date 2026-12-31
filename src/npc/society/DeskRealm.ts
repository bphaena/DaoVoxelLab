/**
 * The Realm page of the Chief's Desk: how this town stands with each neighbour, and what its
 * Chief can do about it. Tariff at the gate (stepped through the allowed range, or back to
 * custom), a gift of treasury coin sent by courier, and closing or reopening the gate to the
 * neighbour's chartered carts.
 *
 * Every action is the realm sim's own (`setTariff`, `sendGift`, `declareEmbargo`,
 * `liftEmbargo`): the page shows what it would cost before it is confirmed and the sim's
 * `reason` after. For anyone but the Chief the page is read-only and says who decides.
 * Keyboard: ↑ ↓ row, ← → step, Enter confirm; the buttons do the same for the mouse.
 */
import { PLAYER } from '../../sim';
import type { RealmRelationRow, SettlementId, WorldSim } from '../../sim/world';
import type { DeskRow, DeskSection } from '../../societyTypes';
import { debtLine, embargoLine, embargoPreview, gateLine, giftChoices, giftPreview, stanceLine, tariffChoices, tariffPreview } from './realmText';
import type { Society } from './Society';

const INCIDENTS_SHOWN = 3;
type RowKind = 'tariff' | 'gift' | 'embargo';

interface Line {
  kind: RowKind;
  other: SettlementId;
}

export class DeskRealm {
  /** What the last action came to: the sim's reason for a refusal, a plain line for a success. */
  message = '';
  private row = 0;
  /** Per neighbour: the tariff and the gift the steppers are on (indices into the choice lists). */
  private readonly tariffAt = new Map<SettlementId, number>();
  private readonly giftAt = new Map<SettlementId, number>();
  private lines: Line[] = [];

  constructor(private readonly soc: Society) {}

  private get world(): WorldSim | null {
    return this.soc.realm?.world ?? null;
  }

  /** This town's id in the realm, or -1 when it is in none. */
  get town(): SettlementId {
    const world = this.world;
    if (!world) return -1;
    for (let i = 0; i < world.settlements.length; i++) if (world.settlements[i].sim === this.soc.runtime.sim) return world.settlements[i].id;
    return -1;
  }

  /** Does this town have a neighbour to deal with at all? */
  get any(): boolean {
    const world = this.world, me = this.town;
    return !!world && me >= 0 && world.state.relations.some((r) => r.a === me || r.b === me);
  }

  reset(): void {
    this.row = 0;
    this.message = '';
    this.tariffAt.clear();
    this.giftAt.clear();
  }

  private spare(me: SettlementId): number {
    const world = this.world;
    return world ? Math.max(0, this.soc.runtime.sim.state.treasury - world.treasuryFloor(me)) : 0;
  }

  /** The tariff choice this town's decree stands on: index 0 is "custom". */
  private decreed(me: SettlementId, other: SettlementId, choices: readonly number[]): number {
    const r = this.world?.relation(me, other);
    const pct = r ? (r.a === me ? r.decreeA : r.decreeB) : -1;
    if (pct < 0) return 0;
    let best = 1;
    for (let i = 1; i < choices.length; i++) if (Math.abs(choices[i] - pct) < Math.abs(choices[best] - pct)) best = i;
    return best;
  }

  /** The page: one section per neighbour, then what has passed between the two lately. */
  sections(): DeskSection[] {
    const world = this.world, me = this.town, soc = this.soc;
    const out: DeskSection[] = [];
    this.lines = [];
    if (!world || me < 0) return out;
    const snap = world.snapshot(), rules = world.state.rules, d = rules.diplomacy;
    const chief = world.playerIsChief(me);
    const mine = snap.settlements[me]?.name ?? soc.bridge.town;
    const gate = soc.runtime.manifest.places.gate?.name ?? 'gate';
    const choices = tariffChoices(d.tariffMax);
    const spare = this.spare(me);

    if (!chief) {
      const office = soc.runtime.sim.state.office;
      const who = office.holder === PLAYER ? '' : soc.runtime.sim.state.villagers[office.holder as number]?.name ?? '';
      out.push({
        cap: 'WHO DECIDES',
        note: who
          ? `${who}, Chief of ${mine}, sets the tariff at the ${gate}, sends the gifts and closes the gates. You can read the papers; only the Chief signs them.`
          : `${mine}'s seat is empty: nobody sets the tariff, sends gifts or closes the gates until a Chief sits.`,
        rows: [],
      });
    }

    const rel: RealmRelationRow[] = snap.relations.filter((r) => r.a === me || r.b === me);
    for (const r of rel) {
      const other = r.a === me ? r.b : r.a, name = r.a === me ? r.names[1] : r.names[0];
      const myGate = r.a === me ? r.tariffAtA : r.tariffAtB;
      const rows: DeskRow[] = [];
      const facts = [stanceLine(r), `custom for that is ${r.tariff}%`, gateLine(r)];
      const debt = debtLine(r), shut = embargoLine(r);
      if (shut) facts.push(shut);
      facts.push(debt || 'no debt either way');

      if (chief) {
        // --- tariff
        const stood = this.decreed(me, other, choices);
        if (!this.tariffAt.has(other)) this.tariffAt.set(other, stood);
        const at = Math.max(0, Math.min(choices.length - 1, this.tariffAt.get(other) ?? stood));
        const pct = choices[at];
        const index = this.lines.length;
        this.lines.push({ kind: 'tariff', other });
        rows.push({
          label: `Tariff at the ${gate}`, selected: this.row === index,
          detail: at === stood
            ? `${myGate}% of every sale ${name}'s carts make here${stood === 0 ? ', by custom' : ', by your decree'}. Step to change it.`
            : tariffPreview(pct, myGate, r.tariff, name, d.tariff.cordial),
          buttons: [
            { label: '◀', cmd: `realm:step:${index}:-1`, enabled: at > 0, title: 'Lower' },
            { label: pct < 0 ? `Custom (${r.tariff}%)` : `${pct}%`, cmd: `realm:row:${index}`, enabled: true, active: at === stood },
            { label: '▶', cmd: `realm:step:${index}:1`, enabled: at < choices.length - 1, title: 'Higher' },
            { label: 'Decree', cmd: `realm:do:${index}`, enabled: at !== stood, title: at === stood ? 'This is what the gate charges now' : 'Set the tariff' },
          ],
        });

        // --- gift
        const gifts = giftChoices(rules, spare);
        if (!this.giftAt.has(other)) this.giftAt.set(other, Math.min(1, Math.max(0, gifts.length - 1)));
        const gi = Math.max(0, Math.min(gifts.length - 1, this.giftAt.get(other) ?? 0));
        const giftIndex = this.lines.length;
        this.lines.push({ kind: 'gift', other });
        rows.push({
          label: `Gift to ${name}`, selected: this.row === giftIndex,
          detail: gifts.length
            ? `${giftPreview(rules, gifts[gi], name)} The treasury can spare ${spare}.`
            : `A gift is at least ${d.giftMin} coin, and the treasury can spare only ${spare} above its wage money.`,
          buttons: gifts.length ? [
            { label: '◀', cmd: `realm:step:${giftIndex}:-1`, enabled: gi > 0, title: 'Less' },
            { label: `${gifts[gi]} coin`, cmd: `realm:row:${giftIndex}`, enabled: true },
            { label: '▶', cmd: `realm:step:${giftIndex}:1`, enabled: gi < gifts.length - 1, title: 'More' },
            { label: 'Send', cmd: `realm:do:${giftIndex}`, enabled: true, title: 'Send the courier' },
          ] : [{ label: 'Send', cmd: `realm:do:${giftIndex}`, enabled: false, title: 'The treasury cannot spare a gift' }],
        });

        // --- embargo
        const embIndex = this.lines.length;
        this.lines.push({ kind: 'embargo', other });
        const ours = r.embargo && r.embargoBy === me;
        rows.push({
          label: r.embargo ? 'Embargo' : `Embargo on ${name}`, selected: this.row === embIndex,
          detail: !r.embargo
            ? `${embargoPreview(rules, name)} Once it ends the council waits ${d.embargoRestDays} days before another.`
            : ours
              ? `${shut}. Lifting it reopens both gates at once; the council waits ${d.embargoRestDays} days before another.`
              : `${shut}. It is ${name}'s to lift.`,
          buttons: [r.embargo
            ? { label: 'Lift', cmd: `realm:do:${embIndex}`, enabled: ours, title: ours ? 'Reopen the gates' : `Only ${name} can lift it` }
            : { label: 'Close the gates', cmd: `realm:do:${embIndex}`, enabled: true, title: 'Declare the embargo' }],
        });
      } else {
        rows.push({ label: `Tariff at the ${gate}`, detail: `${myGate}% of every sale ${name}'s carts make here. ${name} charges ${mine}'s carts ${r.a === me ? r.tariffAtB : r.tariffAtA}%.`, buttons: [] });
        rows.push({ label: 'Embargo', detail: shut ? `${shut}.` : `None. Chartered carts pass between ${mine} and ${name}.`, buttons: [] });
      }
      out.push({ cap: name.toUpperCase(), note: `${facts.join(' · ')}.`, rows });

      const inc = r.incidents.slice(-INCIDENTS_SHOWN).reverse();
      out.push({
        cap: `LATELY, WITH ${name.toUpperCase()}`,
        note: inc.length ? undefined : 'Nothing worth writing down has passed between the two towns.',
        rows: inc.map((x) => ({ label: `Day ${x.day}`, detail: `${x.text}${x.delta ? ` (regard ${x.delta > 0 ? '+' : ''}${x.delta})` : ''}`, buttons: [] })),
      });
    }
    if (rel.length === 0) out.push({ cap: 'NEIGHBOURS', note: `No road joins ${mine} to another town yet.`, rows: [] });
    if (this.row >= this.lines.length) this.row = Math.max(0, this.lines.length - 1);
    return out;
  }

  /** How the page is driven, for the footer. */
  get keys(): string {
    return this.lines.length ? '↑ ↓ row · ← → step · Enter confirm' : '';
  }

  /** ↑ ↓ ← → Enter. True when something changed and the page should be drawn again. */
  readKeys(pressed: (code: string) => boolean): boolean {
    const n = this.lines.length;
    if (n === 0) return false;
    if (pressed('ArrowDown')) return this.command('row', String((this.row + 1) % n));
    if (pressed('ArrowUp')) return this.command('row', String((this.row + n - 1) % n));
    if (pressed('ArrowRight')) return this.command('step', `${this.row}:1`);
    if (pressed('ArrowLeft')) return this.command('step', `${this.row}:-1`);
    if (pressed('Enter') || pressed('NumpadEnter')) return this.command('do', String(this.row));
    return false;
  }

  /** `row:<i>`, `step:<i>:<±1>`, `do:<i>`. Returns true when it did something (the caller redraws). */
  command(verb: string, arg: string): boolean {
    const world = this.world, me = this.town;
    if (!world || me < 0) return false;
    const parts = arg.split(':');
    const index = Number(parts[0]) | 0, line = this.lines[index];
    if (!line) return false;
    const rules = world.state.rules, d = rules.diplomacy;
    const name = world.settlements[line.other]?.sim.name ?? 'the neighbour';
    this.row = index;
    if (verb === 'row') {
      this.message = '';
      return true;
    }
    if (verb === 'step') {
      const by = Number(parts[1]) < 0 ? -1 : 1;
      this.message = '';
      if (line.kind === 'tariff') {
        const n = tariffChoices(d.tariffMax).length;
        this.tariffAt.set(line.other, Math.max(0, Math.min(n - 1, (this.tariffAt.get(line.other) ?? 0) + by)));
      } else if (line.kind === 'gift') {
        const n = giftChoices(rules, this.spare(me)).length;
        this.giftAt.set(line.other, Math.max(0, Math.min(Math.max(0, n - 1), (this.giftAt.get(line.other) ?? 0) + by)));
      }
      return true;
    }
    if (verb !== 'do') return false;
    if (line.kind === 'tariff') {
      const choices = tariffChoices(d.tariffMax);
      const at = this.tariffAt.get(line.other) ?? 0, pct = choices[Math.max(0, Math.min(choices.length - 1, at))];
      if (at === this.decreed(me, line.other, choices)) {
        this.message = 'That is what the gate charges now.';
        return true;
      }
      const r = world.setTariff(me, line.other, pct);
      this.message = r.ok
        ? (pct < 0 ? `The gate goes back to custom for ${name}'s carts.` : `Decreed: ${pct}% of every sale ${name}'s carts make here.`)
        : `${r.reason}.`;
      this.tariffAt.delete(line.other);
    } else if (line.kind === 'gift') {
      const gifts = giftChoices(rules, this.spare(me));
      const amount = gifts[Math.max(0, Math.min(gifts.length - 1, this.giftAt.get(line.other) ?? 0))] ?? d.giftMin;
      const r = world.sendGift(me, line.other, amount);
      this.message = r.ok ? `A courier rides for ${name} with ${amount} coin from the treasury.` : `${r.reason}.`;
    } else {
      const rel = world.relation(me, line.other);
      const running = !!rel && rel.embargoUntil > world.state.minute;
      const r = running ? world.liftEmbargo(me, line.other) : world.declareEmbargo(me, line.other);
      this.message = r.ok
        ? (running ? `The gates are open again: chartered carts pass between here and ${name}.` : `The gates are closed: no chartered cart passes between here and ${name} for ${d.embargoDays} days.`)
        : `${r.reason}.`;
    }
    return true;
  }
}
