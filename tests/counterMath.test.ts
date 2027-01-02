/**
 * Readable counters (M2 plan §§7.6, 7.7): the answer table, the window an art is open for, the
 * counter chain, a clash through `openArt` / `cancelArt` alone, the pattern memory and the feint
 * choice; then the same clash through the real technique executor against a stub target.
 */
import { describe, expect, it } from 'vitest';
import {
  ArtWindow, COUNTER, CounterChain, PatternMemory, chainMultiplier, clash, clashable, counterLabel, feintChoice, planFeint,
  type Clashable, type Habit, type OpenArt, type OwnedArt,
} from '../src/combat/counterMath';
import { IMPACT } from '../src/combat/impact';
import { TechniqueExecutor } from '../src/combat/techniques/TechniqueExecutor';
import { GuardBrain, type GuardSense } from '../src/npc/GuardBrain';
import { SPAR_ARTS } from '../src/npc/dojo/DojoFighter';
import { DISCIPLES, READS } from '../src/npc/dojo/roster';
import { ANSWERS, INTENT_NAMES, MARTIAL_INTENTS, RUNES, RUNE_IDS, answers, answersOf, compile, validate } from '../src/sim/techniques';
import type { MartialIntent, RuneId, TechniqueSpec } from '../src/sim/techniques';
import type { CombatTarget } from '../src/types';
import { fakeCombat, type FakeCombat } from './helpers/fakeCombat';

const DT = 1 / 60;

/** A target that is nothing but the two members a clash goes through. */
function stub(intent: MartialIntent | null, over: Partial<OpenArt> = {}): Clashable & { cancelled: number[]; art: OpenArt | null } {
  const s = {
    art: intent ? ({ intent, aimAtPlayer: true, ...over } as OpenArt) : null,
    cancelled: [] as number[],
    openArt: () => s.art,
    cancelArt: (sec: number) => {
      s.cancelled.push(sec);
      s.art = null;
    },
  };
  return s;
}

describe('the answer table', () => {
  it('is the plan\'s: each rune answers exactly these', () => {
    const table = Object.fromEntries(Object.entries(ANSWERS).map(([id, row]) => [id, row!.answers]));
    expect(table).toEqual({
      thrust: ['heavy_smash'],
      step: ['heavy_smash', 'rushing_lunge'],
      wave: ['rushing_lunge'],
      slash: ['qi_projectile'],
      shield: ['qi_projectile', 'sweeping_flurry'],
      bolt: ['sweeping_flurry'],
      force: ['rushing_lunge'],
      lightning: ['heavy_smash'],
      wind: ['sweeping_flurry'],
      ward: ['qi_projectile'],
    });
  });

  it('a technique answers its Shape\'s row plus its Intent rune\'s, and every intent has an answer and a name', () => {
    expect(answersOf(['thrust', 'forward'])).toEqual(['heavy_smash']);
    expect(answersOf(['thrust', 'forward', 'force'])).toEqual(['heavy_smash', 'rushing_lunge']);
    expect(compile(['slash', 'forward']).answers).toEqual(['qi_projectile']);
    for (const intent of MARTIAL_INTENTS) {
      expect(INTENT_NAMES[intent].length).toBeGreaterThan(3);
      expect(RUNE_IDS.some((id) => ANSWERS[id]?.answers.includes(intent)), intent).toBe(true);
    }
    // Every Shape answers something.
    for (const id of RUNE_IDS) if (RUNES[id].family === 'shape') expect(ANSWERS[id]!.answers.length, id).toBeGreaterThan(0);
    expect(answers({ answers: ['heavy_smash'] }, 'heavy_smash')).toBe(true);
    expect(answers({ answers: ['heavy_smash'] }, 'qi_projectile')).toBe(false);
  });
});

describe('the window an art is open for', () => {
  it('opens on the first frame of the tell and shuts COUNTER.grace after the last', () => {
    const w = new ArtWindow();
    expect(w.read()).toBeNull();
    w.track('heavy_smash', DT);
    expect(w.read()).toEqual({ intent: 'heavy_smash', aimAtPlayer: true });
    for (let i = 0; i < 30; i++) w.track('heavy_smash', DT);
    expect(w.open).toBe(true);
    // Released: still open for the grace, then shut.
    w.track(null, DT);
    let open = 0;
    for (let i = 0; i < 60 && w.open; i++) {
      w.track(null, DT);
      open += DT;
    }
    expect(open).toBeGreaterThanOrEqual(COUNTER.grace - DT);
    expect(open).toBeLessThanOrEqual(COUNTER.grace + 2 * DT);
    expect(w.read()).toBeNull();
    expect(COUNTER.grace).toBe(0.15);
  });

  it('says when it is aimed at somebody else, and is gone at once when the wind-up is knocked out', () => {
    const w = new ArtWindow();
    w.track('rushing_lunge', DT, false);
    expect(w.read()!.aimAtPlayer).toBe(false);
    w.abort();
    expect(w.read()).toBeNull();
    w.track(null, DT);
    expect(w.open).toBe(false);
  });
});

describe('the counter chain', () => {
  it('is x1.5, +0.25 for each further clash, capped at x2.5', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 40].map(chainMultiplier)).toEqual([1, 1.5, 1.75, 2, 2.25, 2.5, 2.5, 2.5]);
    expect([COUNTER.base, COUNTER.step, COUNTER.cap, COUNTER.window]).toEqual([1.5, 0.25, 2.5, 6]);
    const c = new CounterChain();
    expect(c.multiplier).toBe(1);
    expect([c.land(), c.land(), c.land(), c.land(), c.land(), c.land()]).toEqual([1.5, 1.75, 2, 2.25, 2.5, 2.5]);
  });

  it('lasts six seconds from the last clash, then starts over; a hit resets it at once', () => {
    const c = new CounterChain();
    c.land();
    c.step(COUNTER.window - 0.01);
    expect(c.land()).toBe(1.75);
    c.step(COUNTER.window - 0.01);
    expect(c.steps).toBe(2);
    c.step(0.02);
    expect(c.steps).toBe(0);
    expect(c.land()).toBe(1.5);
    c.reset();
    expect(c.multiplier).toBe(1);
  });

  it('reads "COUNTER ×1.75" by the reticle', () => {
    expect(counterLabel(1.5)).toBe('COUNTER ×1.5');
    expect(counterLabel(1.75)).toBe('COUNTER ×1.75');
    expect(counterLabel(2.5)).toBe('COUNTER ×2.5');
  });

  it('IMPACT.counter is the hit-stop and shake of a clash', () => {
    expect(IMPACT.counter.hitStop).toBe(0.14);
    expect(IMPACT.counter.hitStop).toBeGreaterThan(IMPACT.hitStop.finisher);
    expect(IMPACT.counter.shake).toBeGreaterThan(IMPACT.shake.heavy);
  });
});

describe('a clash goes through openArt / cancelArt alone', () => {
  it('cancels the art, staggers for the time given and returns the chain', () => {
    const chain = new CounterChain();
    const t = stub('heavy_smash');
    const r = clash(t, ['heavy_smash', 'rushing_lunge'], chain, IMPACT.parryStagger)!;
    expect(r.multiplier).toBe(1.5);
    expect(r.art.intent).toBe('heavy_smash');
    expect(t.cancelled).toEqual([IMPACT.parryStagger]);
    // The art is over: the same technique lands as an ordinary blow now.
    expect(clash(t, ['heavy_smash'], chain, IMPACT.parryStagger)).toBeNull();
    expect(chain.steps).toBe(1);
  });

  it('is nothing without an open art, with one the technique does not answer, or one aimed elsewhere', () => {
    const chain = new CounterChain();
    for (const t of [stub(null), stub('qi_projectile'), stub('heavy_smash', { aimAtPlayer: false })]) {
      expect(clashable(t, ['heavy_smash'])).toBeNull();
      expect(clash(t, ['heavy_smash'], chain, 1)).toBeNull();
      expect(t.cancelled).toEqual([]);
    }
    expect(chain.steps).toBe(0);
  });

  it('a target without the two members is never clashed', () => {
    const chain = new CounterChain();
    const plain: Clashable = {};
    const reader: Clashable = { openArt: () => ({ intent: 'heavy_smash', aimAtPlayer: true }) }; // no cancelArt
    const canceller: Clashable = { cancelArt: () => { throw new Error('cancelled an art that was never open'); } };
    for (const t of [plain, reader, canceller]) expect(clash(t, [...MARTIAL_INTENTS], chain, 1)).toBeNull();
    expect(chain.steps).toBe(0);
  });

  it('the second art of a feint is two steps at once', () => {
    const chain = new CounterChain();
    expect(clash(stub('heavy_smash', { chained: true }), ['heavy_smash'], chain, 1)!.multiplier).toBe(1.75);
    expect(chain.steps).toBe(COUNTER.chainedSteps);
    expect(clash(stub('heavy_smash'), ['heavy_smash'], chain, 1)!.multiplier).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------
// The executor: one branch, no per-enemy code.

function cast(f: FakeCombat, spec: TechniqueSpec): void {
  const ex = new TechniqueExecutor(f.kit, { brace: () => {} });
  expect(ex.begin(spec)).toBe(true);
  for (let i = 0; i < 90; i++) f.step(DT, (dt) => ex.update(dt));
}
/** A target right in front of the caster (yaw 0 looks down -Z) that has an art open. */
function foe(f: FakeCombat, label: string, intent: MartialIntent | null, over: Partial<OpenArt> = {}): CombatTarget & { cancelled: number[] } {
  const t = f.target(label, 0, f.floor + 0.9, -2) as CombatTarget & { cancelled: number[]; art: OpenArt | null };
  t.cancelled = [];
  t.art = intent ? { intent, aimAtPlayer: true, ...over } : null;
  t.openArt = () => t.art;
  t.cancelArt = (sec) => {
    t.cancelled.push(sec);
    t.art = null;
  };
  return t;
}
/** A Wave let go around the caster: a direct blow (no travelling body), which answers a Rushing Lunge. */
const WAVE: RuneId[] = ['wave', 'charge'];
const MEETS: MartialIntent = 'rushing_lunge';

describe('a Counter Clash through the technique executor', () => {
  it('a technique that answers the open art cancels it and lands for x1.5', () => {
    const spec = compile(WAVE);
    expect(spec.answers).toContain(MEETS);
    expect(spec.delivery).toBe('ring');
    const plain = fakeCombat();
    foe(plain, 'foe', null);
    cast(plain, spec);
    const base = plain.dealt.find((d) => d.who === 'foe')!.amount;
    expect(base).toBeGreaterThan(0);

    const f = fakeCombat();
    const t = foe(f, 'foe', MEETS);
    cast(f, spec);
    const hit = f.dealt.find((d) => d.who === 'foe')!;
    expect(hit.amount).toBeCloseTo(base * 1.5, 3);
    expect(hit.crit).toBe(true);
    expect(t.cancelled).toEqual([IMPACT.parryStagger]);
    expect(f.kit.counters.chain.steps).toBe(1);
    expect(f.kit.counters.label).toBe('COUNTER ×1.5');
    expect(f.kit.ctx.game.hitStop).toBeGreaterThanOrEqual(IMPACT.counter.hitStop * f.kit.ctx.tuning.hitStopScale - 1e-9);
  });

  it('the chain carries from one cast to the next, up to x2.5', () => {
    const spec = compile(WAVE);
    const f = fakeCombat();
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      const t = foe(f, `foe${i}`, MEETS);
      cast(f, spec);
      f.state.position.set(0, f.floor, 0);
      f.state.velocity.set(0, 0, 0);
      (t as unknown as { alive: boolean }).alive = false;
      seen.push(f.kit.counters.chain.multiplier);
    }
    expect(seen).toEqual([1.5, 1.75, 2, 2.25, 2.5, 2.5]);
  });

  it('an art it does not answer, one aimed elsewhere, and a target with no art are ordinary hits', () => {
    const spec = compile(WAVE);
    const amounts: number[] = [];
    for (const make of [
      (f: FakeCombat) => foe(f, 'foe', null),
      (f: FakeCombat) => foe(f, 'foe', 'qi_projectile'),
      (f: FakeCombat) => foe(f, 'foe', MEETS, { aimAtPlayer: false }),
      (f: FakeCombat) => f.target('foe', 0, f.floor + 0.9, -2),
    ]) {
      const f = fakeCombat();
      const t = make(f) as CombatTarget & { cancelled?: number[] };
      cast(f, spec);
      amounts.push(f.dealt.find((d) => d.who === 'foe')!.amount);
      expect(t.cancelled ?? []).toEqual([]);
      expect(f.kit.counters.chain.steps).toBe(0);
    }
    expect(new Set(amounts).size).toBe(1);
  });

  it('a technique the fighter has read is the one that is clashed: no damage, Strain and a stagger on the caster', () => {
    const spec = compile(WAVE);
    const f = fakeCombat();
    f.kit.counters.chain.land();
    const t = foe(f, 'foe', 'qi_projectile', { reads: spec.key });
    const before = f.state.strain;
    cast(f, spec);
    expect(f.dealt.filter((d) => d.who === 'foe')).toEqual([]);
    expect(t.cancelled).toEqual([]);
    expect(f.state.strain - before).toBeGreaterThanOrEqual(COUNTER.feintStrain - 1e-9);
    expect(f.state.stagger).toBeGreaterThan(0);
    expect(f.kit.counters.chain.steps).toBe(0);
    // Another technique thrown into the same art is not read.
    const g = fakeCombat();
    const t2 = foe(g, 'foe', MEETS, { reads: 'some-other-technique' });
    cast(g, spec);
    expect(g.dealt.filter((d) => d.who === 'foe').length).toBe(1);
    expect(t2.cancelled.length).toBe(1);
    expect(g.kit.counters.chain.steps).toBe(1);
  });
});

describe('a standing answer: the brace and the step', () => {
  it('a brace that answers the art meets the blow; one that does not lets it through', () => {
    const f = fakeCombat();
    const c = f.kit.counters;
    const t = foe(f, 'foe', 'sweeping_flurry');
    f.state.shieldActive = true;
    c.braced({ key: 'k', answers: ['qi_projectile', 'sweeping_flurry'] }, 2);
    expect(c.defend('heavy_smash', t.position)).toBe(false);
    expect(c.defend('sweeping_flurry', t.position)).toBe(true);
    expect(t.cancelled).toEqual([IMPACT.parryStagger]);
    expect(c.chain.multiplier).toBe(1.5);
    // The brace ends with its seconds, and needs the shield up.
    c.update(2.1);
    expect(c.defend('sweeping_flurry', t.position)).toBe(false);
    c.braced({ key: 'k', answers: ['sweeping_flurry'] }, 2);
    f.state.shieldActive = false;
    expect(c.defend('sweeping_flurry', t.position)).toBe(false);
  });

  it('a braced answer to a Qi Projectile unmakes the shot and staggers whoever threw it', () => {
    const f = fakeCombat();
    const c = f.kit.counters;
    const t = foe(f, 'foe', null);
    expect(c.defendShot(t)).toBe(false);
    f.state.shieldActive = true;
    c.braced({ key: 'k', answers: ['qi_projectile'] }, 1);
    expect(c.defendShot(t)).toBe(true);
    expect(t.cancelled).toEqual([IMPACT.parryStagger]);
    expect(c.defendShot(null)).toBe(true);
    expect(c.chain.steps).toBe(2);
  });

  it('a Step meets every art it answers that is open within reach, at once', () => {
    const f = fakeCombat();
    const c = f.kit.counters;
    const near = foe(f, 'near', 'heavy_smash');
    const wrong = foe(f, 'wrong', 'qi_projectile');
    const far = foe(f, 'far', 'heavy_smash');
    far.position.set(0, f.floor, -(COUNTER.stepRange + 3));
    c.stepped({ key: 's', answers: ['heavy_smash', 'rushing_lunge'] }, f.state.position);
    expect(near.cancelled.length).toBe(1);
    expect(wrong.cancelled).toEqual([]);
    expect(far.cancelled).toEqual([]);
    // For a moment after, a blow it answers that still lands is met too.
    expect(c.defend('rushing_lunge', near.position)).toBe(true);
    c.update(COUNTER.stepWindow + 0.01);
    expect(c.defend('rushing_lunge', near.position)).toBe(false);
  });
});

describe('a standing answer he has read', () => {
  it('a read Step is the one that is clashed; a read brace meets nothing', () => {
    const f = fakeCombat();
    const c = f.kit.counters;
    const t = foe(f, 'foe', 'heavy_smash', { reads: 's' });
    c.chain.land();
    c.stepped({ key: 's', answers: ['heavy_smash', 'rushing_lunge'] }, f.state.position);
    expect(t.cancelled).toEqual([]);
    expect(f.state.strain).toBeGreaterThanOrEqual(COUNTER.feintStrain);
    expect(c.chain.steps).toBe(0);
    const g = fakeCombat();
    const u = foe(g, 'foe', 'sweeping_flurry', { reads: 'k' });
    g.state.shieldActive = true;
    g.kit.counters.braced({ key: 'k', answers: ['sweeping_flurry'] }, 2);
    expect(g.kit.counters.defend('sweeping_flurry', u.position)).toBe(false);
    expect(u.cancelled).toEqual([]);
  });
});

describe('PatternMemory', () => {
  it('reads an intent once the same answer met it in two of its last three appearances', () => {
    const m = new PatternMemory();
    expect(m.reads('heavy_smash')).toBe(false);
    m.note('heavy_smash', 'a');
    expect(m.reads('heavy_smash')).toBe(false);
    m.note('heavy_smash', 'b');
    expect(m.reads('heavy_smash')).toBe(false);
    m.note('heavy_smash', 'a');
    expect(m.habit('heavy_smash')).toBe('a');
    // Other intents in between do not count for or against.
    m.note('qi_projectile', 'z');
    expect(m.reads('heavy_smash')).toBe(true);
    expect(m.reads('qi_projectile')).toBe(false);
    // Vary the answer and he stops reading it.
    m.note('heavy_smash', 'c');
    expect(m.habit('heavy_smash')).toBeNull();
  });

  it('a senior needs three of four', () => {
    const m = new PatternMemory(3, 4);
    for (const k of ['a', 'a']) m.note('rushing_lunge', k);
    expect(m.reads('rushing_lunge')).toBe(false);
    m.note('rushing_lunge', 'b');
    expect(m.reads('rushing_lunge')).toBe(false);
    m.note('rushing_lunge', 'a');
    expect(m.habit('rushing_lunge')).toBe('a');
  });

  it('keeps the last six pairs and forgets on clear', () => {
    const m = new PatternMemory();
    for (let i = 0; i < 20; i++) m.note('heavy_smash', `k${i}`);
    expect(m.size).toBe(COUNTER.memory);
    expect(COUNTER.memory).toBe(6);
    m.note('heavy_smash', 'k19');
    expect(m.habit('heavy_smash')).toBe('k19');
    m.clear();
    expect(m.size).toBe(0);
    expect(m.reads('heavy_smash')).toBe(false);
  });

  it('is a function of what it was told: the same notes, the same reading', () => {
    const run = (): (string | null)[] => {
      const m = new PatternMemory();
      const out: (string | null)[] = [];
      const keys = ['a', 'b', 'a', 'a', 'c', 'b', 'b', 'a', 'a'];
      keys.forEach((k, i) => {
        m.note(MARTIAL_INTENTS[i % 2], k);
        out.push(m.habit('heavy_smash'), m.habit('rushing_lunge'));
      });
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe('the feint choice', () => {
  const arts = SPAR_ARTS as readonly OwnedArt<'thrust' | 'bolt' | 'heavy'>[];

  it('a sparring partner owns three arts, each of a different intent', () => {
    expect(arts.map((a) => [a.id, a.intent])).toEqual([['thrust', 'rushing_lunge'], ['bolt', 'qi_projectile'], ['heavy', 'heavy_smash']]);
  });

  it('never picks an art the habitual technique answers, nor the art being thrown', () => {
    let feints = 0;
    for (const a of RUNE_IDS) for (const b of RUNE_IDS) {
      if (!validate([a, b]).ok) continue;
      const spec = compile([a, b]);
      for (const current of arts) {
        const pick = feintChoice(arts, current.id, spec);
        if (pick === null) {
          // Only when every other art would be answered too.
          expect(arts.filter((x) => x.id !== current.id).every((x) => spec.answers.includes(x.intent))).toBe(true);
          continue;
        }
        feints++;
        expect(pick).not.toBe(current.id);
        expect(spec.answers).not.toContain(arts.find((x) => x.id === pick)!.intent);
      }
    }
    expect(feints).toBeGreaterThan(50);
  });

  it('prefers the art that answers the technique\'s own intent', () => {
    // A habit that answers his thrust and is itself a Heavy Smash: both other arts are free, and
    // he throws the one that stops a Heavy Smash (his thrust is taken, so: none does; the first free).
    expect(feintChoice(arts, 'thrust', { answers: ['rushing_lunge'], intent: 'heavy_smash' })).toBe('bolt');
    // A habit that answers his overhead and is itself a Sweeping Flurry: the bolt stops a flurry,
    // though the thrust comes first in his order.
    expect(feintChoice(arts, 'heavy', { answers: ['heavy_smash'], intent: 'sweeping_flurry' })).toBe('bolt');
    // The same habit, were it a Rushing Lunge: nothing free stops a lunge, so the first free art.
    expect(feintChoice(arts, 'heavy', { answers: ['heavy_smash'], intent: 'rushing_lunge' })).toBe('thrust');
    // A technique with no intent of its own (a Shield): the first free art.
    expect(feintChoice(arts, 'bolt', { answers: ['qi_projectile', 'sweeping_flurry'], intent: null })).toBe('thrust');
    // One that answers everything else he has: no feint.
    expect(feintChoice(arts, 'bolt', { answers: ['rushing_lunge', 'heavy_smash'], intent: null })).toBeNull();
  });

  it('has no dice in it', () => {
    const spec = compile(['slash', 'forward']);
    const picks = Array.from({ length: 20 }, () => feintChoice(arts, 'bolt', spec));
    expect(new Set(picks).size).toBe(1);
  });
});

describe('the feint, from memory to the art thrown', () => {
  const arts = SPAR_ARTS as readonly OwnedArt<'thrust' | 'bolt' | 'heavy'>[];
  const lance = compile(['thrust', 'forward']); // answers a Heavy Smash
  const known = new Map<string, Habit>([[lance.key, { answers: lance.answers, intent: lance.intent }]]);

  it('Master Shen reads two of three, the seniors three of four, nobody else', () => {
    expect(READS).toEqual({ master: { need: 2, of: 3 }, senior: { need: 3, of: 4 } });
    expect(DISCIPLES.filter((d) => d.kind === 'senior').map((d) => d.id)).toEqual(['ru', 'kang']);
  });

  it('no bait until the habit is read; then the overhead is a bait for the art the lance does not answer', () => {
    const m = new PatternMemory(READS.master.need, READS.master.of);
    expect(planFeint(m, known, arts, 'heavy')).toBeNull();
    m.note('heavy_smash', lance.key);
    expect(planFeint(m, known, arts, 'heavy')).toBeNull();
    m.note('heavy_smash', lance.key);
    const plan = planFeint(m, known, arts, 'heavy')!;
    expect(plan.key).toBe(lance.key);
    expect(plan.to).not.toBe('heavy');
    expect(lance.answers).not.toContain(arts.find((a) => a.id === plan.to)!.intent);
    // His other arts are not baits: nobody has answered them.
    expect(planFeint(m, known, arts, 'thrust')).toBeNull();
    expect(planFeint(m, known, arts, 'bolt')).toBeNull();
    // A technique he has not met cannot be planned around.
    expect(planFeint(m, new Map(), arts, 'heavy')).toBeNull();
    // Vary the answer and the bait is gone.
    m.note('heavy_smash', 'another');
    m.note('heavy_smash', 'a-third');
    expect(planFeint(m, known, arts, 'heavy')).toBeNull();
  });

  it('a senior needs the habit shown three times in four', () => {
    const m = new PatternMemory(READS.senior.need, READS.senior.of);
    m.note('heavy_smash', lance.key);
    m.note('heavy_smash', lance.key);
    expect(planFeint(m, known, arts, 'heavy')).toBeNull();
    m.note('heavy_smash', lance.key);
    expect(planFeint(m, known, arts, 'heavy')).not.toBeNull();
  });

  /** A brain stepped at 60 Hz against somebody standing in reach, until it winds up `want`. */
  function windUp(want: 'thrust' | 'heavy'): { brain: GuardBrain; sense: GuardSense } {
    const brain = new GuardBrain(99);
    const sense = { dt: DT, mode: 'hostile', dist: 2, dy: 0, visible: true, onGround: true, airborne: false, swingAge: 99, shielding: want === 'heavy' } as GuardSense;
    for (let i = 0; i < 600; i++) {
      const it = brain.step(sense);
      if (it.telegraph === want) return { brain, sense };
    }
    throw new Error(`the brain never wound up a ${want}`);
  }

  function feinted(): string[] {
    const { brain, sense } = windUp('thrust');
    const log: string[] = [];
    let swapped = false;
    for (let i = 0; i < 200; i++) {
      const it = brain.step(sense);
      if (!swapped && it.telegraph === 'thrust' && it.telegraphFrac >= COUNTER.feintAt) {
        expect(brain.feintTo('heavy', COUNTER.feintBlink + 0.7)).toBe(true);
        swapped = true;
        log.push(`swap@${i}`);
        continue;
      }
      if (it.thrust) log.push(`thrust@${i}`);
      if (it.heavy) log.push(`heavy@${i}`);
      if (swapped && it.telegraph === 'none' && log.length > 1) break;
    }
    return log;
  }

  it('the brain throws the second art after its shortened tell, and never the first', () => {
    const log = feinted();
    expect(log.length).toBe(2);
    expect(log[0]).toMatch(/^swap@/);
    expect(log[1]).toMatch(/^heavy@/);
    const at = (s: string): number => Number(s.split('@')[1]);
    // 0.25 s of blink plus 0.7 s of tell, to the frame.
    expect((at(log[1]) - at(log[0])) * DT).toBeCloseTo(COUNTER.feintBlink + 0.7, 1);
    expect(COUNTER.feintAt).toBe(0.6);
    expect(COUNTER.feintBlink).toBe(0.25);
    expect(COUNTER.feintStrain).toBe(25);
  });

  it('is deterministic, and a brain that is winding nothing up cannot feint', () => {
    expect(feinted()).toEqual(feinted());
    const idle = new GuardBrain(99);
    expect(idle.feintTo('heavy', 1)).toBe(false);
    const { brain } = windUp('heavy');
    expect(brain.committed).toBe(true);
    expect(brain.feintTo('thrust', 0.65)).toBe(true);
    expect(brain.committed).toBe(false);
  });
});

describe('purity', () => {
  const raw = import.meta.glob('../src/combat/counterMath.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('counterMath.ts has no three.js, DOM, clock or dice, and imports only the intent type', () => {
    const code = Object.values(raw)[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code.length).toBeGreaterThan(500);
    for (const re of [/from\s+['"]three/, /\bdocument\b/, /\bwindow\./, /Math\.random/, /Date\.now|performance\.now|new Date/]) expect(re.test(code), String(re)).toBe(false);
    const imports = [...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(imports).toEqual(['../sim/techniques/intents']);
    expect(/import\s+type\b/.test(code)).toBe(true);
    expect(/import\s+(?!type\b)/.test(code)).toBe(false);
  });
});
