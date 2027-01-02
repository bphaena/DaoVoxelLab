/**
 * The Technique Rune Workbench and the sparring dummies (M2 plan §7.8): the rail's rules, what
 * the shelf shows, what "Set" writes, the readout, and the dummy's tally and its 3 s loop.
 */
import { describe, expect, it } from 'vitest';
import { DummyTally, SHOW_EVERY, SHOW_FOR, SHOW_ORDER, ShowLoop, TALLY_GAP } from '../src/npc/dojo/dummyModel';
import {
  FAMILIES, SOCKETS, TAB_KEYS, formOn, move, place, railOf, readoutOf, remove, slotFor, workbenchView, type BenchState,
} from '../src/npc/dojo/workbenchModel';
import {
  BASE_CAPACITY, FORMS, INTENT_NAMES, MANUALS, MARTIAL_INTENTS, MAX_CAPACITY, RECIPE_MAX, RUNES, RUNE_IDS, checkPrefix, compile, validate,
} from '../src/sim/techniques';
import type { RuneId } from '../src/sim/techniques';
import { TECHNIQUE_SLOTS, createWorldSim } from '../src/sim/world';
import type { WorldSim } from '../src/sim/world';
import { schoolDojoPack } from '../src/packs/schoolDojoPack';
import { RUNE_FAMILY_COLOR } from '../src/workbenchTypes';

const CRANE = 'cloud_crane';
const bench = (over: Partial<BenchState> = {}): BenchState => ({ open: true, serial: 0, tab: 0, rail: [], refusal: '', selected: null, ...over });
/** A member of the school who has read the first manual. */
function outerDisciple(): WorldSim {
  const w = createWorldSim({ seed: 5 });
  expect(w.joinSchool(CRANE).ok).toBe(true);
  expect(w.readManual(CRANE, 'crane_1').ok).toBe(true);
  return w;
}
const reasonOf = (r: { ok: boolean; reason?: string }): string => (r.ok ? '' : r.reason ?? '');

describe('checkPrefix: the grammar, less the two-rune minimum', () => {
  it('passes an empty rail and a lone Shape, and refuses what validate refuses for every other reason', () => {
    expect(checkPrefix([]).ok).toBe(true);
    expect(checkPrefix(['slash']).ok).toBe(true);
    expect(validate(['slash']).ok).toBe(false);
    for (const bad of [['forward', 'slash'], ['slash', 'thrust'], ['slash', 'nonsense']] as string[][]) {
      const p = checkPrefix(bad), v = validate(bad);
      expect(p.ok).toBe(false);
      expect(v.ok).toBe(false);
      expect(reasonOf(p)).toBe(reasonOf(v));
    }
  });

  it('agrees with validate on every two-rune recipe', () => {
    for (const a of RUNE_IDS) for (const b of RUNE_IDS) expect(checkPrefix([a, b]).ok).toBe(validate([a, b]).ok);
  });

  it('holds the weight to the capacity given', () => {
    const heavy: RuneId[] = ['slash', 'forward', 'force', 'scale'];
    const over = RUNES.slash.weight + RUNES.forward.weight + RUNES.force.weight + RUNES.scale.weight;
    expect(checkPrefix(heavy, over).ok).toBe(true);
    expect(checkPrefix(heavy, over - 1).ok).toBe(false);
  });
});

describe('the rail', () => {
  it('has five sockets, one for each of the bench\'s RUNE_SLOTS, and three tabs C V Q', () => {
    expect(SOCKETS).toBe(RECIPE_MAX);
    expect(SOCKETS).toBe(5);
    expect(schoolDojoPack()?.runeSlots.length).toBe(SOCKETS);
    expect(TAB_KEYS).toEqual(['C', 'V', 'Q']);
    expect(TAB_KEYS.length).toBe(TECHNIQUE_SLOTS);
  });

  it('takes only a Shape in the first socket, and says why in the grammar\'s words', () => {
    for (const id of RUNE_IDS) {
      const r = place([], id, undefined, MAX_CAPACITY);
      expect(r.ok, id).toBe(RUNES[id].family === 'shape');
      if (!r.ok) {
        expect(r.rail).toEqual([]);
        expect(r.reason).toBe(reasonOf(validate([id, id])) || r.reason);
        expect(r.reason).toBe(reasonOf(checkPrefix([id])));
      }
    }
  });

  it('refuses a drop the grammar refuses, leaves the rail as it was, and hands back the reason', () => {
    const rail: RuneId[] = ['slash', 'forward'];
    const second = place(rail, 'thrust', undefined, MAX_CAPACITY);
    expect(second.ok).toBe(false);
    expect(second.rail).toEqual(rail);
    expect(reasonOf(second)).toBe(reasonOf(validate(['slash', 'forward', 'thrust'])));
    expect(reasonOf(second).length).toBeGreaterThan(8);
    // Over the capacity.
    const tight = place(['slash', 'forward', 'force'], 'scale', undefined, BASE_CAPACITY - 2);
    expect(tight.ok).toBe(false);
    expect(reasonOf(tight)).toBe(reasonOf(checkPrefix(['slash', 'forward', 'force', 'scale'], BASE_CAPACITY - 2)));
  });

  it('appends, replaces a filled socket, removes and reorders, each through the grammar', () => {
    let r = place([], 'slash', undefined, MAX_CAPACITY);
    r = place(r.rail, 'forward', undefined, MAX_CAPACITY);
    r = place(r.rail, 'force', 4, MAX_CAPACITY); // past the end: appended
    expect(r.rail).toEqual(['slash', 'forward', 'force']);
    r = place(r.rail, 'thrust', 0, MAX_CAPACITY); // a Shape over the Shape
    expect(r.ok).toBe(true);
    expect(r.rail).toEqual(['thrust', 'forward', 'force']);
    const swap = move(r.rail, 1, 2, MAX_CAPACITY);
    expect(swap.ok).toBe(true);
    expect(swap.rail).toEqual(['thrust', 'force', 'forward']);
    // The Shape cannot leave the first socket while others stand behind it.
    const bad = move(r.rail, 0, 2, MAX_CAPACITY);
    expect(bad.ok).toBe(false);
    expect(bad.rail).toEqual(r.rail);
    const pull = remove(r.rail, 0, MAX_CAPACITY);
    expect(pull.ok).toBe(false);
    expect(pull.rail).toEqual(r.rail);
    const drop = remove(r.rail, 2, MAX_CAPACITY);
    expect(drop.ok).toBe(true);
    expect(drop.rail).toEqual(['thrust', 'forward']);
  });

  it('never holds more than five runes', () => {
    let rail: RuneId[] = [];
    for (const id of ['slash', 'forward', 'pierce', 'force', 'scale'] as RuneId[]) rail = place(rail, id, undefined, Infinity).rail;
    expect(rail.length).toBeLessThanOrEqual(SOCKETS);
    const full: RuneId[] = ['slash', 'forward', 'force', 'scale', 'speed'];
    if (checkPrefix(full, Infinity).ok) expect(place(full, 'wind', undefined, Infinity).ok).toBe(false);
  });
});

describe('the shelf', () => {
  it('shows four families and only the runes the player knows', () => {
    const fresh = createWorldSim({ seed: 5 });
    const empty = workbenchView(bench(), fresh.state.player.techniques, fresh.runeCapacity());
    expect(empty.shelf.map((s) => s.family)).toEqual(FAMILIES);
    expect(empty.shelf.flatMap((s) => s.runes)).toEqual([]);

    const w = outerDisciple();
    const v = workbenchView(bench(), w.state.player.techniques, w.runeCapacity());
    const shown = v.shelf.flatMap((s) => s.runes.map((r) => r.id)).sort();
    expect(shown).toEqual([...MANUALS.crane_1.runes].sort());
    for (const s of v.shelf) for (const r of s.runes) expect(r.family).toBe(s.family);
    // Nothing of a manual not yet read is named anywhere in the view.
    const text = JSON.stringify(v);
    for (const id of MANUALS.crane_3.runes) if (!MANUALS.crane_1.runes.includes(id)) expect(text).not.toContain(`"${RUNES[id].name}"`);
  });

  it('marks the runes on the rail, and a colour for every family', () => {
    const w = outerDisciple();
    const v = workbenchView(bench({ rail: ['slash', 'forward'] }), w.state.player.techniques, w.runeCapacity());
    const used = v.shelf.flatMap((s) => s.runes.filter((r) => r.used).map((r) => r.id)).sort();
    expect(used).toEqual(['forward', 'slash']);
    expect(v.rail.length).toBe(SOCKETS);
    expect(v.rail.filter(Boolean).length).toBe(2);
    expect(v.weight).toBe(RUNES.slash.weight + RUNES.forward.weight);
    expect(v.capacity).toBe(w.runeCapacity());
    for (const f of FAMILIES) expect(RUNE_FAMILY_COLOR[f]).toBeGreaterThan(0);
  });
});

describe('the readout', () => {
  it('names the technique, its delivery, costs and what it is and answers', () => {
    const w = outerDisciple();
    const rail: RuneId[] = ['thrust', 'forward', 'force'];
    const spec = compile(rail);
    const r = readoutOf(rail, w.state.player.techniques)!;
    expect(r.name).toBe(spec.name);
    expect(r.qi).toBe(spec.qi);
    expect(r.strain).toBe(spec.strain);
    expect(r.cooldown).toBe(spec.cooldown);
    expect(r.delivery.length).toBeGreaterThan(3);
    expect(r.is).toBe(spec.intent ? INTENT_NAMES[spec.intent] : '');
    expect(r.answers).toBe(spec.answers.map((i) => INTENT_NAMES[i]).join(', '));
    expect(r.school).toBe('');
  });

  it('is empty until the rail is a whole technique', () => {
    const w = outerDisciple();
    expect(readoutOf([], w.state.player.techniques)).toBeNull();
    expect(readoutOf(['slash'], w.state.player.techniques)).toBeNull();
    const v = workbenchView(bench({ rail: ['slash'] }), w.state.player.techniques, w.runeCapacity());
    expect(v.readout).toBeNull();
    expect(v.canSet).toBe(false);
    expect(v.problem.length).toBeGreaterThan(0);
  });

  it('every two- and three-rune technique a Core Disciple can write has a readout with an intent name or none, never a raw id', () => {
    const ids = new Set<string>(MARTIAL_INTENTS);
    let seen = 0;
    for (const a of RUNE_IDS) for (const b of RUNE_IDS) {
      if (!validate([a, b]).ok) continue;
      const r = readoutOf([a, b], { forms: [] })!;
      seen++;
      expect(ids.has(r.is)).toBe(false);
      for (const id of ids) expect(r.answers).not.toContain(id);
      expect(r.name.length).toBeGreaterThan(2);
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe('named forms on the rail', () => {
  it('a known form is recognised by its runes in order, carries its school, and is written as the form', () => {
    const w = outerDisciple();
    const t = w.state.player.techniques;
    const id = Object.keys(FORMS).find((f) => FORMS[f].school === CRANE && !t.forms.includes(f)) ?? Object.keys(FORMS)[0];
    const known = { ...t, forms: [...t.forms, id], runes: [...RUNE_IDS] };
    const rail = railOf({ form: id });
    expect(rail).toEqual(FORMS[id].recipe);
    expect(formOn(rail, known)).toBe(id);
    expect(formOn(rail, { forms: [] })).toBeNull();
    expect(formOn(rail.slice().reverse(), known)).toBeNull();
    expect(slotFor(rail, known, MAX_CAPACITY)).toEqual({ ok: true, slot: { form: id } });
    expect(readoutOf(rail, known)!.school).toContain('Cloud-Crane');
    expect(readoutOf(rail, { forms: [] })!.school).toBe('');
  });
});

describe('"Set" writes what the sim accepts', () => {
  it('a valid rail of known runes lands in the chosen slot through the world sim', () => {
    const w = outerDisciple();
    const t = w.state.player.techniques;
    const rail: RuneId[] = ['slash', 'forward'];
    const want = slotFor(rail, t, w.runeCapacity());
    expect(want).toEqual({ ok: true, slot: { runes: rail } });
    if (!want.ok) return;
    for (let i = 0; i < TECHNIQUE_SLOTS; i++) {
      expect(w.setTechniqueSlot(i, want.slot).ok).toBe(true);
      expect(railOf(t.slots[i])).toEqual(rail);
    }
    const v = workbenchView(bench({ rail, tab: 1 }), t, w.runeCapacity());
    expect(v.isSet).toBe(true);
    expect(v.tabs.map((x) => x.active)).toEqual([false, true, false]);
    expect(v.tabs[1].holds.length).toBeGreaterThan(0);
  });

  it('refuses a rune not learned and a rail the grammar refuses, with a reason', () => {
    const w = outerDisciple();
    const t = w.state.player.techniques;
    const unknown = slotFor(['bolt', 'forward'], t, MAX_CAPACITY);
    expect(unknown.ok).toBe(false);
    expect(reasonOf(unknown)).toContain(RUNES.bolt.name);
    const short = slotFor(['slash'], t, MAX_CAPACITY);
    expect(short.ok).toBe(false);
    expect(reasonOf(short)).toBe(reasonOf(validate(['slash'])));
    // What the model would write is what the sim would take: never one without the other.
    for (const a of t.runes) for (const b of t.runes) {
      const s = slotFor([a, b], t, w.runeCapacity());
      if (s.ok) expect(w.setTechniqueSlot(2, s.slot).ok, `${a}+${b}`).toBe(true);
    }
  });
});

describe('the sparring dummy', () => {
  it('adds the hits of one technique and starts over for the next', () => {
    const t = new DummyTally();
    expect(t.text()).toMatch(/Strike it/);
    t.add(10, 5);
    t.step(0.5);
    t.add(4, 2);
    expect([t.damage, t.strain, t.hits]).toEqual([14, 7, 2]);
    expect(t.text()).toBe('Last: 14 damage · 7 Strain · 2 hits');
    t.step(TALLY_GAP + 0.1);
    expect(t.damage).toBe(14); // still shown until the next blow
    t.add(9.25, 3);
    expect([t.damage, t.strain, t.hits]).toEqual([9.25, 3, 1]);
    expect(t.text()).toBe('Last: 9.3 damage · 3 Strain');
    t.clear();
    expect(t.hits).toBe(0);
  });

  it('cycles nothing and then each of the four intents', () => {
    expect(SHOW_ORDER).toEqual([null, ...MARTIAL_INTENTS]);
    const s = new ShowLoop();
    expect(s.intent).toBeNull();
    expect(s.label()).toBe('Nothing');
    const seen: (string | null)[] = [];
    for (let i = 0; i < SHOW_ORDER.length; i++) seen.push(s.cycle());
    expect(seen).toEqual([...MARTIAL_INTENTS, null]);
  });

  it('shows nothing while set to nothing, and otherwise opens its art every 3 s and lets it go', () => {
    const s = new ShowLoop();
    for (let i = 0; i < 400; i++) expect(s.step(0.05)).toBeNull();
    s.cycle();
    expect(s.label()).toBe(INTENT_NAMES[MARTIAL_INTENTS[0]]);
    const events: [number, string][] = [];
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 11; i++) {
      const ev = s.step(dt);
      if (ev) events.push([Math.round(i * dt * 10) / 10, ev]);
    }
    const opens = events.filter((e) => e[1] === 'open').map((e) => e[0]);
    const releases = events.filter((e) => e[1] === 'release').map((e) => e[0]);
    expect(opens.length).toBe(4);
    expect(releases.length).toBe(4);
    for (let i = 1; i < opens.length; i++) expect(opens[i] - opens[i - 1]).toBeCloseTo(SHOW_EVERY, 1);
    for (let i = 0; i < releases.length; i++) expect(releases[i] - opens[i]).toBeCloseTo(SHOW_FOR, 1);
  });

  it('an answered art is over for the turn: no release, and the next one opens on time', () => {
    const s = new ShowLoop();
    s.cycle();
    expect(s.step(0.016)).toBe('open');
    expect(s.showing).toBe(true);
    s.cancel();
    expect(s.showing).toBe(false);
    let next: string | null = null, t = 0;
    while (!next && t < 5) {
      next = s.step(0.05);
      t += 0.05;
    }
    expect(next).toBe('open');
    expect(t).toBeGreaterThan(SHOW_EVERY - 0.2);
  });
});
