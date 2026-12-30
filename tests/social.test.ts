import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { Block, PersonId, Reply, SocialEffect, SocialState } from '../src/social/index';

// Raw source text of every file in src/social (loaded by Vite, so the tests need no filesystem access).
const SOURCES = import.meta.glob<string>('../src/social/*.ts', { query: '?raw', import: 'default', eager: true });

const badges = (r: Reply): string => r.badges.map(S.badgeText).join(' | ');
const id = (st: SocialState, name: string): PersonId => {
  const found = S.findPerson(st, name);
  if (found < 0) throw new Error(`no villager ${name}`);
  return found;
};
const village = (seed = 1): SocialState => {
  const st = S.createVillage(seed);
  S.positionPeople(st);
  return st;
};
const kinds = (fx: SocialEffect[]): string[] => fx.map((e) => e.type);

/** Every number in the state is a finite integer inside its documented range, and nothing has outgrown its cap. */
function assertHealthy(st: SocialState): void {
  for (const p of st.people) {
    expect(p.ties.length).toBeLessThanOrEqual(S.MAX_TIES);
    expect(p.memories.length).toBeLessThanOrEqual(S.MAX_MEMORIES);
    expect(p.recent.length).toBeLessThanOrEqual(48);
    expect(Number.isInteger(p.mood) && Number.isInteger(p.coin) && Number.isInteger(p.status)).toBe(true);
    expect(p.coin).toBeGreaterThanOrEqual(0);
    for (const t of p.ties) {
      for (const axis of S.TIE_AXES) {
        const v = t[axis];
        expect(Number.isInteger(v), `${p.name} ${axis} = ${v}`).toBe(true);
        const lo = axis === 'fear' || axis === 'romance' || axis === 'awkwardness' ? 0 : -100;
        expect(v).toBeGreaterThanOrEqual(lo);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
    // Strict epistemics: everything a person knows is a real fact that lists them as a knower.
    p.knownFacts.forEach((fid) => {
      const f = S.findFact(st, fid);
      expect(f, `${p.name} knows a fact that no longer exists`).not.toBeNull();
      expect(f!.knowerIds.has(p.id)).toBe(true);
    });
  }
  expect(st.facts.length).toBeLessThanOrEqual(S.MAX_FACTS);
  expect(st.chronicle.length).toBeLessThanOrEqual(S.MAX_CHRONICLE);
  expect(st.effects.length).toBeLessThanOrEqual(512);
  for (let i = 1; i < st.facts.length; i++) expect(st.facts[i].id).toBeGreaterThan(st.facts[i - 1].id);
  for (let i = 1; i < st.chronicle.length; i++) expect(st.chronicle[i].n).toBeGreaterThan(st.chronicle[i - 1].n);
}

// ------------------------------------------------------------------ purity & determinism

describe('social: purity', () => {
  const files = Object.keys(SOURCES);

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const need of ['types', 'cast', 'facts', 'legoTalk', 'voices', 'brain', 'events', 'index']) {
      expect(files.some((f) => f.endsWith(`/${need}.ts`)), need).toBe(true);
    }
  });

  it('uses no unseeded randomness, no clock, no Three.js, no DOM, no Math.pow', () => {
    const banned: [string, RegExp][] = [
      ['Math.random', /Math\s*\.\s*random/],
      ['Date', /\bDate\b/],
      ['performance', /\bperformance\b/],
      ['Math.pow', /Math\s*\.\s*pow/],
      ['exponent operator', /\*\*/],
      ['document', /\bdocument\b/],
      ['window', /\bwindow\s*[.[]/],
      ['globalThis', /\bglobalThis\b/],
      ['timers', /\b(setTimeout|setInterval|requestAnimationFrame)\b/],
      ['DOM types', /\bHTML[A-Z]\w+|\bnavigator\b|\blocalStorage\b/],
      ['three', /\bTHREE\b|['"]three['"/]/],
      ['crypto', /\bcrypto\b/],
    ];
    for (const file of files) {
      // Block comments are stripped first so prose (and the comment opener itself) cannot trip a rule.
      const code = SOURCES[file].replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [label, re] of banned) expect(re.test(code), `${file} must not use ${label}`).toBe(false);
    }
  });

  it('imports nothing from outside src/social', () => {
    for (const file of files) {
      const code = SOURCES[file];
      const specs = [
        ...code.matchAll(/\bfrom\s+['"]([^'"\n]+)['"]\s*;/g),
        ...code.matchAll(/^\s*import\s+['"]([^'"\n]+)['"]/gm),
        ...code.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]/g),
      ].map((m) => m[1]);
      expect(specs.length + (file.endsWith('/types.ts') || file.endsWith('/rng.ts') ? 1 : 0), file).toBeGreaterThan(0);
      for (const spec of specs) expect(spec.startsWith('./'), `${file} imports ${spec}`).toBe(true);
    }
  });
});

describe('social: determinism', () => {
  it('same seed gives a byte-identical 100-day chronicle and state', () => {
    const run = (seed: number) => {
      const st = village(seed);
      S.advanceDays(st, 100);
      return { text: S.chronicleText(st), hash: S.stateHash(st), day: st.day };
    };
    const a = run(42);
    const b = run(42);
    expect(a.day).toBe(101);
    expect(a.text.length).toBeGreaterThan(10000);
    expect(b.text).toBe(a.text);
    expect(b.hash).toBe(a.hash);
    const c = run(43);
    expect(c.text).not.toBe(a.text);
  });

  it('a save/load round trip continues exactly where it left off', () => {
    const a = village(9);
    S.advanceDays(a, 20);
    const b = S.deserialize(S.serialize(a));
    expect(S.serialize(b)).toBe(S.serialize(a));
    S.advanceDays(a, 20);
    S.advanceDays(b, 20);
    expect(S.stateHash(b)).toBe(S.stateHash(a));
    expect(S.chronicleText(b)).toBe(S.chronicleText(a));
  });

  it('scoring cards is a pure read: it never changes the state', () => {
    const st = village(3);
    S.advanceDays(st, 5);
    const before = S.stateHash(st);
    for (const p of st.people) {
      for (const opt of S.scoreCards(st, p.id)) {
        expect(opt.reasons.reduce((sum, r) => sum + r.delta, 0), `${p.name} ${opt.card}`).toBe(opt.score);
      }
      if (!p.isPlayer) S.suggestBlocks(st, st.playerId, p.id);
    }
    expect(S.stateHash(st)).toBe(before);
  });
});

// ------------------------------------------------------------------ cast & consistency

describe('social: cast', () => {
  it('has the 17 named villagers of the plan, in their roles', () => {
    const st = village();
    const expected: [string, string][] = [
      ['Elder Bai Songhe', 'Chief'], ['Steward Wen Zhu', 'Scribe'], ['Auntie Mai Xiang', 'Baker'], ['Tie Dachui', 'Blacksmith'],
      ['Madam Hu', 'Innkeeper'], ['Tian Da', 'Farmer'], ['Tian Er', 'Farmer'], ['He Miao', 'Farmer'], ['Lin Fu', 'Woodcutter'],
      ['Lin Song', 'Woodcutter'], ['Shi Tou', 'Miner'], ['Kuang Liang', 'Miner'], ['Mu Jiang', 'Builder'], ['Zhu Ping', 'Builder'],
      ['Captain Yue Feng', 'Guard Captain'], ['Luo Gang', 'Guard'], ['Han Shan', 'Guard'],
    ];
    expect(st.people.length).toBe(18); // the player + 17
    expect(st.people[0].isPlayer).toBe(true);
    for (const [name, role] of expected) {
      const p = st.people[id(st, name)];
      expect(p.role, name).toBe(role);
    }
    expect(st.people.filter((p) => p.isGuard).map((p) => p.name)).toEqual(['Captain Yue Feng', 'Luo Gang', 'Han Shan']);
  });

  it('has zero contradictory wants / traits / voices in the authored casts', () => {
    for (const p of S.createGhostScenario(1).state.people) expect(S.findContradictions(p), p.name).toEqual([]);
  });

  it('has zero contradictions across 200 generated NPCs', () => {
    let total = 0;
    const voices = new Set<string>();
    const wants = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      const st = S.createRandomVillage(seed * 101, 50);
      for (const p of st.people) {
        if (p.isPlayer) continue;
        total++;
        voices.add(p.voice);
        for (const w of p.wants) wants.add(w);
        expect(p.wants.length).toBeGreaterThan(0);
        expect(S.findContradictions(p), `${p.name} ${JSON.stringify(p.sliders)} ${p.wants} ${p.traits} ${p.voice}`).toEqual([]);
        for (const s of S.SLIDER_IDS) {
          expect(Number.isInteger(p.sliders[s])).toBe(true);
          expect(Math.abs(p.sliders[s])).toBeLessThanOrEqual(100);
        }
        // The two examples from the brief, spelled out.
        if (p.wants.includes('wealth')) expect(p.sliders.greed).toBeGreaterThanOrEqual(-20);
        if (p.wants.includes('safety')) expect(p.sliders.boldness).toBeLessThanOrEqual(20);
      }
    }
    expect(total).toBe(200);
    expect(voices.size).toBe(6);
    expect(wants.size).toBeGreaterThanOrEqual(10);
  });

  it('the checker really does catch contradictions', () => {
    const base = { name: 'Test', voice: 'blunt' as const, traits: [] };
    expect(S.findContradictions({ ...base, wants: ['wealth'], sliders: { greed: -30, honor: 0, boldness: 0, warmth: 0, cunning: 0 } }).length).toBe(1);
    expect(S.findContradictions({ ...base, wants: ['safety'], sliders: { greed: 0, honor: 0, boldness: 80, warmth: 0, cunning: 0 } }).length).toBe(1);
    expect(S.findContradictions({ ...base, wants: ['peace'], traits: ['greedy', 'generous'], sliders: { greed: 60, honor: 0, boldness: 0, warmth: 0, cunning: 0 } }).length).toBeGreaterThanOrEqual(1);
    expect(S.findContradictions({ ...base, wants: ['wealth'], sliders: { greed: 40, honor: 0, boldness: 0, warmth: 0, cunning: 0 } })).toEqual([]);
  });
});

// ------------------------------------------------------------------ the dialogue pipe

describe('social: lego dialogue', () => {
  it('offers 3-4 one-click prompts plus a composer, and every prompt is a valid block', () => {
    const st = village();
    const me = st.playerId;
    for (const p of st.people) {
      if (p.isPlayer) continue;
      const sug = S.suggestBlocks(st, me, p.id);
      expect(sug.quick.length, p.name).toBeGreaterThanOrEqual(3);
      expect(sug.quick.length, p.name).toBeLessThanOrEqual(4);
      expect(sug.composer.askPeople.length).toBeGreaterThan(0);
      expect(sug.composer.flatterTargets.length).toBe(5);
      expect(sug.composer.moves).toEqual(['touch', 'hug', 'kiss', 'confess']);
      expect(sug.composer.mockTargets.length).toBe(5);
    }
    const sug = S.suggestBlocks(st, me, id(st, 'Madam Hu'));
    for (const q of sug.quick) {
      const r = S.speak(st, me, id(st, 'Madam Hu'), q.block);
      expect(r.outcome, q.label).not.toBe('invalid');
      expect(S.partsText(r.parts).length, q.label).toBeGreaterThan(0);
    }
  });

  it('answers with clickable people, places and facts that generate follow-up questions', () => {
    const st = village();
    const me = st.playerId;
    const mai = id(st, 'Auntie Mai Xiang');
    const r = S.speak(st, me, mai, { verb: 'ask_about', topic: { t: 'person', id: id(st, 'Madam Hu') } });
    expect(r.parts.some((p) => p.t === 'person')).toBe(true);
    const labels = r.followUps.map((f) => f.label);
    expect(labels).toContain('Where is Madam Hu?');
    expect(labels).toContain('What is Madam Hu like?');
    expect(labels).toContain('What is Madam Hu to you?');
    const where = S.speak(st, me, mai, { verb: 'ask_about', topic: { t: 'person', id: id(st, 'Madam Hu'), aspect: 'where' } });
    expect(where.parts.some((p) => p.t === 'place')).toBe(true);
    const place = where.parts.find((p) => p.t === 'place')!;
    expect(S.followUps(st, me, mai, place).length).toBeGreaterThan(0);
    // Replies are short: one or two sentences, never a wall of text.
    for (const reply of [r, where]) expect(S.partsText(reply.parts).length).toBeLessThan(260);
  });

  it('speaks in six distinct voices', () => {
    const lines = new Set<string>();
    for (const v of ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const) lines.add(S.say(v, 'weirded', 0));
    expect(lines.size).toBe(6);
  });

  it('never lets anyone talk about a fact they do not know (strict epistemic rule)', () => {
    const st = village();
    const me = st.playerId;
    const skims = st.facts.find((f) => f.verb === 'skims')!;
    const hu = id(st, 'Madam Hu');
    const mai = id(st, 'Auntie Mai Xiang');
    expect(S.knows(st, hu, skims.id)).toBe(true);
    expect(S.knows(st, mai, skims.id)).toBe(false);
    expect(S.knows(st, me, skims.id)).toBe(false);
    // The player cannot tell, report or cite it.
    expect(S.speak(st, me, mai, { verb: 'tell_about', factId: skims.id }).outcome).toBe('invalid');
    expect(S.speak(st, me, id(st, 'Captain Yue Feng'), { verb: 'report', factId: skims.id }).outcome).toBe('invalid');
    // Auntie Mai adores the player but cannot reveal what she never heard.
    S.adjustTie(st, mai, me, { trust: 90, affection: 90 });
    const fromMai = S.speak(st, me, mai, { verb: 'ask_about', topic: { t: 'person', id: skims.subject } }, { private: true });
    expect(fromMai.parts.some((p) => p.t === 'fact' && p.id === skims.id)).toBe(false);
    expect(S.knows(st, me, skims.id)).toBe(false);
    // Madam Hu knows it, but will not share a secret with a stranger...
    const guarded = S.speak(st, me, hu, { verb: 'ask_about', topic: { t: 'person', id: skims.subject } }, { private: true });
    expect(badges(guarded)).toMatch(/Guarded \(needs Trust \d+, has \d+\)/);
    expect(S.knows(st, me, skims.id)).toBe(false);
    // ...until she trusts them.
    S.adjustTie(st, hu, me, { trust: 70, affection: 40 });
    const told = S.speak(st, me, hu, { verb: 'ask_about', topic: { t: 'person', id: skims.subject } }, { private: true });
    expect(told.parts.some((p) => p.t === 'fact' && p.id === skims.id)).toBe(true);
    expect(S.knows(st, me, skims.id)).toBe(true);
    expect(S.speak(st, me, mai, { verb: 'tell_about', factId: skims.id }).outcome).toBe('believed');
  });

  it('flattery works on the vain, is seen through by the shrewd, and wears thin when repeated', () => {
    const st = village();
    const me = st.playerId;
    const zhu = id(st, 'Zhu Ping');
    const first = S.speak(st, me, zhu, { verb: 'flatter', target: 'craft', tone: 'subtle' });
    expect(first.badges.length).toBeGreaterThan(0);
    expect(first.badges[0].tone).toBe('good');
    const wen = S.speak(st, me, id(st, 'Steward Wen Zhu'), { verb: 'flatter', target: 'honor', tone: 'bold' });
    expect(wen.outcome).toBe('sees_through');
    let last = first;
    for (let i = 0; i < 4; i++) last = S.speak(st, me, zhu, { verb: 'flatter', target: 'craft', tone: 'subtle' });
    expect(last.badges[0].tone).not.toBe('good');
  });

  it('public mockery humiliates, makes rivals and can end in a duel', () => {
    const st = village();
    const me = st.playerId;
    S.advancePhase(st); // supper: the whole village is at the inn
    const miao = id(st, 'He Miao');
    const shy = S.speak(st, me, miao, { verb: 'mock', target: 'cowardice', publicly: true });
    expect(shy.witnesses.length).toBeGreaterThan(5);
    expect(shy.outcome).toBe('humiliated');
    expect(badges(shy)).toMatch(/Publicly Humiliated.*Respect/);
    expect(S.peekTie(st, miao, me).affection).toBeLessThan(-15);
    S.drainEffects(st);
    const fu = id(st, 'Lin Fu');
    const hot = S.speak(st, me, fu, { verb: 'mock', target: 'cowardice', publicly: true });
    expect(hot.outcome).toBe('duel');
    expect(badges(hot)).toMatch(/Duel Challenge!.*Rival!/);
    expect(S.hasKin(st, fu, me, 'rival')).toBe(true);
    const fx = S.drainEffects(st);
    expect(fx).toContainEqual({ type: 'duel_challenge', challengerId: fu, targetId: me });
    // The game resolves the fight and reports back.
    const duel = S.applyWorldEvent(st, { type: 'duel_result', winnerId: me, loserId: fu })!;
    expect(duel.verb).toBe('bested');
    expect(duel.knowerIds.size).toBeGreaterThan(5);
    expect(S.peekTie(st, fu, me).fear).toBeGreaterThan(0);
  });

  it('telling a victim a lie about themselves is caught on the spot and remembered', () => {
    const st = village();
    const me = st.playerId;
    const shi = id(st, 'Shi Tou');
    const before = S.peekTie(st, shi, me).trust;
    const r = S.speak(st, me, shi, { verb: 'tell_about', claim: { verb: 'stole_from', subject: id(st, 'Lin Fu'), object: shi } });
    expect(r.outcome).toBe('caught_lying');
    expect(badges(r)).toMatch(/Caught Lying! \(-\d+ Trust/);
    expect(S.peekTie(st, shi, me).trust).toBeLessThan(before - 15);
    expect(S.recalls(st, shi, me, 'lied_to', 1)).toBe(true);
    // Once bitten: the next story from the same mouth starts in a hole.
    const fact = S.addFact(st, { verb: 'repaired', subject: me, place: 'forge', knowers: [me] });
    const v = S.verifyClaim(st, me, shi, fact, null);
    expect(v.reasons.some((x) => x.label === 'Has caught them lying before' && x.delta < 0)).toBe(true);
  });

  it('a rival can be framed to someone who already wants to believe the worst of them', () => {
    const st = village();
    const me = st.playerId;
    const shi = id(st, 'Shi Tou'); // Lin Fu's sworn rival
    const fu = id(st, 'Lin Fu');
    S.adjustTie(st, shi, me, { trust: 20 });
    const r = S.speak(st, me, shi, { verb: 'tell_about', claim: { verb: 'stole_from', subject: fu, object: id(st, 'Madam Hu') } }, { private: true });
    expect(r.outcome).toBe('believed');
    expect(r.reasons.some((x) => x.label.startsWith('Eager to believe the worst of'))).toBe(true);
    const lie = S.factOf(st, r.newFactIds[0]);
    expect(lie.truth).toBe(false);
    expect(lie.sourceId).toBe(me);
    // The supposed victim knows it never happened: when the tale reaches her she blames the inventor, not the messenger.
    const hu = id(st, 'Madam Hu');
    const trustInShi = S.peekTie(st, hu, shi).trust;
    const trustInMe = S.peekTie(st, hu, me).trust;
    const passed = S.speak(st, shi, hu, { verb: 'tell_about', factId: lie.id });
    expect(passed.outcome).toBe('seen_through');
    expect(S.peekTie(st, hu, me).trust).toBeLessThan(trustInMe);
    expect(S.peekTie(st, hu, shi).trust).toBeGreaterThanOrEqual(trustInShi);
  });

  it('blackmail with a real, still-secret crime makes a coward pay; an empty threat makes an enemy', () => {
    const st = village();
    const me = st.playerId;
    const wen = id(st, 'Steward Wen Zhu');
    const skims = st.facts.find((f) => f.verb === 'skims')!;
    S.learnFact(st, me, skims.id, id(st, 'Madam Hu'));
    const coinBefore = st.people[me].coin;
    const r = S.speak(st, me, wen, { verb: 'request', what: 'coin', leverageFactId: skims.id }, { private: true });
    expect(r.outcome).toBe('yielded');
    expect(badges(r)).toMatch(/Yielded \(paid \d+ coin\).*Fear/);
    expect(st.people[me].coin).toBeGreaterThan(coinBefore);
    expect(S.peekTie(st, wen, me).fear).toBeGreaterThan(15);
    // Leverage must actually be about the target.
    const bad = S.speak(st, me, id(st, 'Tie Dachui'), { verb: 'request', what: 'coin', leverageFactId: skims.id });
    expect(bad.outcome).toBe('invalid');
  });

  it('exposing an affair to the wronged spouse lands as a betrayal', () => {
    const st = village();
    const me = st.playerId;
    const hu = id(st, 'Madam Hu');
    const dachui = id(st, 'Tie Dachui');
    const fu = id(st, 'Lin Fu');
    S.wed(st, hu, dachui);
    const affair = S.makeLovers(st, hu, fu, [])!;
    expect(affair.verb).toBe('affair_with');
    expect(affair.secret).toBe(true);
    expect(S.knows(st, dachui, affair.id)).toBe(false);
    S.learnFact(st, me, affair.id, -1);
    S.adjustTie(st, dachui, me, { trust: 40 });
    const before = S.peekTie(st, dachui, hu).trust;
    const r = S.speak(st, me, dachui, { verb: 'tell_about', factId: affair.id }, { private: true });
    expect(r.outcome).toBe('believed');
    expect(badges(r)).toContain('Betrayed by Madam Hu');
    expect(S.peekTie(st, dachui, hu).trust).toBeLessThan(before - 30);
    expect(S.hasKin(st, dachui, fu, 'rival')).toBe(true);
  });
});

// ------------------------------------------------------------------ scenario 1

describe("scenario 1: the Dead Husband's Ghost", () => {
  const ghost = (g: S.GhostScenario, withProof: boolean): Block => ({
    verb: 'tell_about',
    claim: { verb: 'saw_ghost', subject: g.state.playerId, object: g.husbandId },
    ...(withProof ? { supportFactId: g.secretFactId } : {}),
  });

  it('starts with the secret known only to the widow, her twin and the dead man', () => {
    const g = S.createGhostScenario(1);
    const secret = S.factOf(g.state, g.secretFactId);
    expect(secret.secret).toBe(true);
    expect([...secret.knowerIds].sort((a, b) => a - b)).toEqual([g.widowId, g.twinId, g.husbandId].sort((a, b) => a - b));
    expect(g.state.people[g.husbandId].alive).toBe(false);
    expect(S.hasKin(g.state, g.widowId, g.twinId, 'sibling')).toBe(true);
    expect(S.knows(g.state, g.state.playerId, g.secretFactId)).toBe(false);
  });

  it('without the secret fact, the widow rejects the ghost story', () => {
    const g = S.createGhostScenario(1);
    const st = g.state;
    const r = S.speak(st, st.playerId, g.widowId, ghost(g, false), { private: true });
    expect(r.outcome).toBe('doubted');
    expect(badges(r)).toMatch(/^Doubted \(\d+\/50\)/);
    const claim = S.factOf(st, r.newFactIds[0]);
    expect(S.believes(st, g.widowId, claim.id)).toBe(false);
    // The player cannot bluff the proof either: they do not know it yet.
    const bluff = S.speak(st, st.playerId, g.widowId, ghost(g, true), { private: true });
    expect(bluff.outcome).toBe('invalid');
  });

  it('the player learns the secret from the twin, and with it the widow believes', () => {
    const g = S.createGhostScenario(1);
    const st = g.state;
    const me = st.playerId;

    // The twin is guarded at first, and says exactly how much trust is missing.
    const first = S.speak(st, me, g.twinId, { verb: 'ask_about', topic: { t: 'person', id: g.husbandId } }, { private: true });
    expect(badges(first)).toMatch(/Guarded \(needs Trust \d+, has \d+\)/);
    expect(S.knows(st, me, g.secretFactId)).toBe(false);

    // One small kindness later she shares the memory, as a clickable fact.
    expect(S.speak(st, me, g.twinId, { verb: 'offer', what: 'gift' }).outcome).toBe('accepted');
    const second = S.speak(st, me, g.twinId, { verb: 'ask_about', topic: { t: 'person', id: g.husbandId } }, { private: true });
    expect(second.parts.some((p) => p.t === 'fact' && p.id === g.secretFactId)).toBe(true);
    expect(badges(second)).toContain('Secret Learned');
    expect(S.knows(st, me, g.secretFactId)).toBe(true);
    expect(st.facts.some((f) => f.verb === 'confided' && f.subject === g.twinId && f.object === me && f.aboutId === g.secretFactId)).toBe(true);

    // The con is now offered as a one-click prompt, and as [claim] + [supporting fact] in the composer.
    const sug = S.suggestBlocks(st, me, g.widowId);
    expect(sug.quick[0].label).toContain('I saw the ghost of Jiang He');
    expect(sug.composer.claims.some((c) => c.value.verb === 'saw_ghost')).toBe(true);
    expect(sug.composer.supports.some((s) => s.value === g.secretFactId)).toBe(true);

    const trustBefore = S.peekTie(st, g.widowId, me).trust;
    const r = S.speak(st, me, g.widowId, sug.quick[0].block, { private: true });
    expect(r.outcome).toBe('believed');
    expect(badges(r)).toMatch(/Believed! \(\+\d+ Trust/);
    expect(S.peekTie(st, g.widowId, me).trust).toBeGreaterThanOrEqual(trustBefore + 15);
    // Transparent reasoning: the private truth is what tipped it.
    const proof = r.reasons.find((x) => x.label.startsWith('A private truth only'));
    expect(proof && proof.delta).toBeGreaterThanOrEqual(40);
    const total = r.reasons.reduce((sum, x) => sum + x.delta, 0);
    expect(total).toBeGreaterThanOrEqual(S.BELIEF_THRESHOLD);
    expect(total - proof!.delta).toBeLessThan(S.BELIEF_THRESHOLD);
    const claim = S.factOf(st, r.newFactIds[0]);
    expect(claim.truth).toBe(false);
    expect(S.believes(st, g.widowId, claim.id)).toBe(true);
  });

  it('the con can come undone: the twin knows exactly how the player learned that memory', () => {
    const g = S.createGhostScenario(1);
    const st = g.state;
    const me = st.playerId;
    S.speak(st, me, g.twinId, { verb: 'offer', what: 'gift' });
    S.speak(st, me, g.twinId, { verb: 'ask_about', topic: { t: 'person', id: g.husbandId } }, { private: true });
    const told = S.speak(st, me, g.widowId, ghost(g, true), { private: true });
    expect(told.outcome).toBe('believed');
    const claim = S.factOf(st, told.newFactIds[0]);
    const trusted = S.peekTie(st, g.widowId, me).trust;

    // The widow shares the wonderful news with her sister, who sees straight through it.
    const passed = S.speak(st, g.widowId, g.twinId, { verb: 'tell_about', factId: claim.id });
    expect(passed.outcome).toBe('seen_through');
    expect(S.believes(st, g.widowId, claim.id)).toBe(false);
    expect(S.peekTie(st, g.widowId, me).trust).toBeLessThan(trusted - 30);
    expect(S.recalls(st, g.widowId, me, 'lied_to', 1)).toBe(true);
    expect(st.chronicle.some((e) => e.card === 'Betrayal')).toBe(true);
  });
});

// ------------------------------------------------------------------ scenario 2

describe('scenario 2: the weirded-out friend and the public scandal', () => {
  it('kissing a platonic friend spikes awkwardness and costs trust', () => {
    const st = village();
    const me = st.playerId;
    const friend = id(st, 'Mu Jiang');
    S.adjustTie(st, friend, me, { affection: 60, trust: 50, respect: 30 });
    S.addKin(st, friend, me, 'friend');
    const before = { ...S.peekTie(st, friend, me) };
    // A hug between friends is welcome...
    expect(S.speak(st, me, friend, { verb: 'escalate', move: 'hug' }, { private: true }).badges[0].tone).toBe('good');
    const mid = { ...S.peekTie(st, friend, me) };
    expect(mid.awkwardness).toBe(before.awkwardness);
    // ...a kiss is not. Nothing locked the option; the friend just reacts like a person.
    const r = S.speak(st, me, friend, { verb: 'escalate', move: 'kiss' }, { private: true });
    expect(r.outcome).toBe('weirded_out');
    expect(badges(r)).toMatch(/^Weirded Out \(.*-\d+ Trust.*\+\d+ Awkward\)/);
    const after = S.peekTie(st, friend, me);
    expect(after.awkwardness - mid.awkwardness).toBeGreaterThanOrEqual(20);
    expect(after.trust - mid.trust).toBeLessThanOrEqual(-10);
    expect(S.hasKin(st, friend, me, 'lover')).toBe(false);
    expect(S.stanceOf(st, friend, me)).not.toBe('devoted');
  });

  it('kissing a sibling is far worse (and works the same NPC to NPC)', () => {
    const st = village();
    const da = id(st, 'Tian Da');
    const er = id(st, 'Tian Er');
    const before = { ...S.peekTie(st, er, da) };
    const r = S.speak(st, da, er, { verb: 'escalate', move: 'kiss' }, { private: true });
    expect(r.outcome).toBe('weirded_out');
    const after = S.peekTie(st, er, da);
    expect(after.awkwardness - before.awkwardness).toBeGreaterThanOrEqual(40);
    expect(after.trust - before.trust).toBeLessThanOrEqual(-20);
    expect(after.respect).toBeLessThan(before.respect);
  });

  it('a returned kiss with a married notable in public becomes a scandal that spreads at the inn', () => {
    const st = village();
    const me = st.playerId;
    const hu = id(st, 'Madam Hu');
    const dachui = id(st, 'Tie Dachui');
    S.wed(st, hu, dachui);
    S.adjustTie(st, hu, me, { romance: 90, affection: 70, trust: 50 });
    S.advancePhase(st); // supper at the Drunken Crane
    expect(st.phase).toBe('evening');
    expect(st.people[hu].at).toBe('inn');
    S.drainEffects(st);

    // Dachui, another villager and the Elder are at her table.
    const table = [dachui, id(st, 'Auntie Mai Xiang'), id(st, 'Elder Bai Songhe')];
    const r = S.speak(st, me, hu, { verb: 'escalate', move: 'kiss' }, { witnesses: table });
    expect(r.outcome).toBe('scandal');
    expect(badges(r)).toContain('Public Scandal! (3 saw it)');
    const scandal = r.newFactIds.map((f) => S.factOf(st, f)).find((f) => f.kind === 'witnessed_scandal')!;
    expect(scandal.verb).toBe('kissed');
    expect(scandal.secret).toBe(false);
    for (const w of table) expect(S.knows(st, w, scandal.id)).toBe(true);
    const fx = S.drainEffects(st);
    expect(fx).toContainEqual({ type: 'scandal', factId: scandal.id, a: me, b: hu });
    expect(kinds(fx)).toContain('relationship');
    // The husband saw it.
    expect(S.hasKin(st, dachui, me, 'rival')).toBe(true);
    expect(S.peekTie(st, dachui, hu).trust).toBeLessThan(0);
    expect(S.stanceOf(st, dachui, me)).toBe('hostile');

    const knewAtFirst = scandal.knowerIds.size;
    S.advanceDays(st, 4);
    expect(scandal.knowerIds.size).toBeGreaterThanOrEqual(knewAtFirst + 6);
    const told = st.chronicle.filter((e) => e.text.includes('kissed Madam Hu') && e.tags.includes('tell_about'));
    expect(told.length).toBeGreaterThanOrEqual(4);
    expect(told.some((e) => e.place === 'inn')).toBe(true);
    // Reputation cost: people who heard think less of both of them.
    const heard = st.people.filter((p) => !p.isPlayer && p.id !== hu && S.believes(st, p.id, scandal.id));
    expect(heard.filter((p) => S.peekTie(st, p.id, me).respect < 0).length).toBeGreaterThanOrEqual(5);
  });

  it('the same kiss in private starts a secret affair instead', () => {
    const st = village();
    const me = st.playerId;
    const hu = id(st, 'Madam Hu');
    S.wed(st, hu, id(st, 'Tie Dachui'));
    S.adjustTie(st, hu, me, { romance: 90, affection: 70, trust: 50 });
    const r = S.speak(st, me, hu, { verb: 'escalate', move: 'kiss' }, { private: true });
    expect(r.outcome).toBe('romance_started');
    const affair = S.factOf(st, r.newFactIds[0]);
    expect(affair.verb).toBe('affair_with');
    expect(affair.secret).toBe(true);
    expect([...affair.knowerIds].sort((a, b) => a - b)).toEqual([me, hu].sort((a, b) => a - b));
    expect(st.facts.some((f) => f.kind === 'witnessed_scandal')).toBe(false);
  });
});

// ------------------------------------------------------------------ scenario 3

describe('scenario 3: the bakery explosion witness chain', () => {
  function blast(seed = 1) {
    const st = village(seed);
    const me = st.playerId;
    const mai = id(st, 'Auntie Mai Xiang');
    const captain = id(st, 'Captain Yue Feng');
    S.applyWorldEvent(st, { type: 'moved', personId: mai, place: 'bakery' });
    S.drainEffects(st);
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: me, place: 'bakery', witnesses: [mai] })!;
    return { st, me, mai, captain, crime };
  }

  it('creates a witnessed_crime fact known only to the culprit and the witness', () => {
    const { st, me, mai, captain, crime } = blast();
    expect(crime.kind).toBe('witnessed_crime');
    expect(crime.verb).toBe('blew_up');
    expect(S.isCrime(crime)).toBe(true);
    expect([...crime.knowerIds].sort((a, b) => a - b)).toEqual([me, mai].sort((a, b) => a - b));
    expect(S.knows(st, captain, crime.id)).toBe(false);
    expect(S.peekTie(st, mai, me).trust).toBeLessThan(-15);
    expect(S.stanceOf(st, mai, me)).not.toBe('neutral');
    // Nobody has told the watch yet.
    expect(kinds(S.drainEffects(st))).not.toContain('crime_reported');
    expect(st.heat[me] ?? 0).toBe(0);
    // The baker now has a need the player can ask about.
    const need = S.speak(st, me, mai, { verb: 'ask_about', topic: { t: 'need' } });
    expect(S.partsText(need.parts)).toContain('Golden Wheat Bakery');
  });

  it('the witness autonomously reports to Captain Yue Feng, and the watch and the village react', () => {
    for (const seed of [1, 2, 3]) {
      const { st, me, mai, captain, crime } = blast(seed);
      // Reporting is her top-scored card, for reasons she can state.
      const top = S.scoreCards(st, mai)[0];
      expect(top.card).toBe('ReportCrime');
      expect(top.targetId).toBe(captain);
      expect(top.reasons.map((r) => r.label)).toContain('A crime should be answered');

      S.advanceDay(st);
      const fx = S.drainEffects(st);
      const report = fx.find((e) => e.type === 'crime_reported' && e.factId === crime.id);
      expect(report, `seed ${seed}`).toMatchObject({ suspectId: me, reporterId: mai, guardId: captain });
      expect(fx.some((e) => e.type === 'heat' && e.suspectId === me && e.amount > 0)).toBe(true);
      expect(st.heat[me]).toBeGreaterThan(20);
      expect(st.chronicle.some((e) => e.card === 'ReportCrime' && e.actorId === mai && e.targetId === captain)).toBe(true);
      // The whole watch is briefed and thinks the worse of the player.
      for (const g of st.people.filter((p) => p.isGuard)) {
        expect(S.believes(st, g.id, crime.id), g.name).toBe(true);
        expect(S.peekTie(st, g.id, me).trust, g.name).toBeLessThan(0);
      }

      S.advanceDays(st, 5);
      const believers = st.people.filter((p) => !p.isPlayer && S.believes(st, p.id, crime.id));
      expect(believers.length, `seed ${seed}`).toBeGreaterThanOrEqual(9);
      for (const p of believers) expect(S.peekTie(st, p.id, me).trust, p.name).toBeLessThan(0);
      // Heat cools with time but has not vanished.
      expect(st.heat[me]).toBeGreaterThan(0);
    }
  });

  it('a guard who sees it acts at once', () => {
    const st = village();
    const me = st.playerId;
    const luo = id(st, 'Luo Gang');
    S.drainEffects(st);
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: me, place: 'bakery', witnesses: [luo] })!;
    const fx = S.drainEffects(st);
    expect(fx).toContainEqual(expect.objectContaining({ type: 'crime_reported', factId: crime.id, reporterId: luo, guardId: luo }));
    expect(S.knows(st, id(st, 'Captain Yue Feng'), crime.id)).toBe(true);
  });

  it('with no witness there is a ruined bakery, but no accusation', () => {
    const st = village();
    const me = st.playerId;
    const mai = id(st, 'Auntie Mai Xiang');
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: me, place: 'bakery', witnesses: [] })!;
    expect([...crime.knowerIds]).toEqual([me]);
    const need = st.facts.find((f) => f.verb === 'needs_repair' && f.place === 'bakery')!;
    expect(S.knows(st, mai, need.id)).toBe(true);
    expect(S.knows(st, mai, crime.id)).toBe(false);
    S.advanceDays(st, 5);
    expect(crime.knowerIds.size).toBe(1);
    expect(st.heat[me] ?? 0).toBe(0);
    expect(S.peekTie(st, mai, me).trust).toBeGreaterThanOrEqual(0);
  });

  it('good deeds travel the same way: repairs and monster-slaying earn thanks and respect', () => {
    const st = village();
    const me = st.playerId;
    const bai = id(st, 'Elder Bai Songhe');
    S.applyWorldEvent(st, { type: 'place_damaged', actorId: id(st, 'Lin Fu'), place: 'hall', severity: 40, witnesses: [] });
    const need = st.facts.find((f) => f.verb === 'needs_repair' && f.place === 'hall')!;
    expect(need.resolved).toBe(false);
    const repair = S.applyWorldEvent(st, { type: 'place_repaired', actorId: me, place: 'hall' })!;
    expect(need.resolved).toBe(true);
    expect(S.knows(st, bai, repair.id)).toBe(true);
    expect(S.peekTie(st, bai, me).trust).toBeGreaterThan(5);
    const ogre = S.applyWorldEvent(st, { type: 'monster_slain', actorId: me, what: 'the Cave Ogre' })!;
    expect(S.factText(st, ogre)).toBe('You slew the Cave Ogre');
    expect(S.peekTie(st, id(st, 'Captain Yue Feng'), me).respect).toBeGreaterThan(10);
    S.drainEffects(st);
    S.advanceDays(st, 3);
    const barks = S.drainEffects(st).filter((e) => e.type === 'bark');
    expect(st.chronicle.some((e) => e.card === 'ThankBenefactor' && e.targetId === me)).toBe(true);
    expect(barks.length).toBeGreaterThan(0);
    expect(ogre.knowerIds.size).toBeGreaterThan(6);
  });
});

// ------------------------------------------------------------------ autonomous soak

describe('social: 100-day autonomous soak on the 17 villagers', () => {
  it('produces friendships, rivalries, romances and spreading gossip, with no NaN and no bloat', () => {
    for (const seed of [1, 2, 3]) {
      const st = village(seed);
      const seededFacts = st.facts.length;
      let guard = 0;
      while (st.day <= 100) {
        S.advancePhase(st);
        expect(++guard).toBeLessThan(400);
        if (st.day % 10 === 0 && st.phase === 'day') {
          assertHealthy(st);
          S.drainEffects(st);
        }
      }
      expect(st.day).toBe(101);
      assertHealthy(st);

      // Genuine social life, all of it from the brains.
      expect(st.stats.friendships, `seed ${seed} friendships`).toBeGreaterThanOrEqual(3);
      expect(st.stats.romances, `seed ${seed} romances`).toBeGreaterThanOrEqual(1);
      expect(st.stats.gossip, `seed ${seed} gossip`).toBeGreaterThanOrEqual(40);
      expect(st.stats.conversations).toBeGreaterThan(1500);
      const web = S.relationshipWeb(st);
      expect(web.some((e) => e.bond === 'friend')).toBe(true);
      expect(web.some((e) => e.bond === 'rival') || st.stats.rivalries > 0).toBe(true);
      expect(web.some((e) => e.bond === 'lover' || e.bond === 'spouse')).toBe(true);
      const cards = new Set(st.chronicle.map((e) => e.card));
      for (const c of ['Chat', 'AskNews', 'GossipFact', 'Flirt', 'GiftFriend', 'InsultRival', 'ReportCrime', 'Duel', 'Friendship', 'Romance']) {
        expect(cards.has(c), `seed ${seed} never played ${c}`).toBe(true);
      }
      expect(cards.size).toBeGreaterThanOrEqual(14);

      // Gossip really spread: the steward's secret started with two knowers.
      const skims = st.facts.find((f) => f.verb === 'skims' && f.truth && f.sourceId === null)!;
      expect(skims.knowerIds.size, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      // ...and a watch that hears of a crime acts on it without the player lifting a finger.
      expect(st.stats.reports).toBeGreaterThanOrEqual(1);

      // Bounded: the fact graph is nowhere near its cap, and nobody talks to the dead or to themselves.
      expect(st.facts.length).toBeGreaterThan(seededFacts);
      expect(st.facts.length).toBeLessThan(S.MAX_FACTS);
      for (const e of st.chronicle) {
        expect(e.text).not.toMatch(/NaN|undefined|Infinity|\[object/);
        expect(e.actorId).not.toBe(e.targetId);
      }
      // Every villager is still alive and took part.
      for (const p of st.people) {
        if (p.isPlayer) continue;
        expect(p.alive).toBe(true);
        expect(st.chronicle.some((e) => e.actorId === p.id), p.name).toBe(true);
      }
    }
  });

  it('stays bounded over a full year', () => {
    const st = village(5);
    S.advanceDays(st, 365);
    assertHealthy(st);
    expect(st.day).toBe(366);
    expect(st.facts.length).toBeLessThanOrEqual(S.MAX_FACTS);
    expect(st.chronicle.length).toBeLessThanOrEqual(S.MAX_CHRONICLE);
    expect(st.chronicleCount).toBeGreaterThan(st.chronicle.length);
    expect(S.serialize(st).length).toBeLessThan(3_000_000);
    // Still lively at the end, not frozen and not a brawl.
    const lastMonth = st.chronicle.filter((e) => e.day > 335);
    expect(lastMonth.length).toBeGreaterThan(300);
    expect(lastMonth.filter((e) => e.card === 'Duel').length).toBeLessThan(30);
  });

  it('every autonomous action goes through the same speak() pipe as the player', () => {
    const st = village(2);
    S.advanceDays(st, 10);
    const spoken = st.chronicle.filter((e) => S.ALL_CARDS.includes(e.card as S.CardId) && e.card !== 'Arrest');
    expect(spoken.length).toBeGreaterThan(100);
    // speak() stamps its block verb as the first tag on every line it logs.
    const verbs = ['ask_about', 'tell_about', 'flatter', 'escalate', 'mock', 'request', 'report', 'offer'];
    for (const e of spoken) expect(verbs, `${e.card}: ${e.text}`).toContain(e.tags[0]);
    expect(st.stats.conversations).toBeGreaterThanOrEqual(spoken.length);
  });
});

// ------------------------------------------------------------------ small talk that is about something

const selfBlock: Block = { verb: 'ask_about', topic: { t: 'self' } };
const newsBlock: Block = { verb: 'ask_about', topic: { t: 'rumor' } };
const words = (r: Reply): string => S.partsText(r.parts);

describe('social: context-first small talk', () => {
  it('leads with who is standing within earshot, once, and not at all in private', () => {
    const st = village();
    const me = st.playerId;
    const fu = id(st, 'Lin Fu');
    const shi = id(st, 'Shi Tou');
    const first = S.speak(st, me, fu, selfBlock, { witnesses: [shi] });
    expect(first.lead).toBe('hush');
    expect(words(first)).toContain('Shi Tou');
    expect(badges(first)).toContain('Shi Tou is within earshot');
    // Said once; the second time they move on to the feud itself.
    const second = S.speak(st, me, fu, selfBlock, { witnesses: [shi] });
    expect(second.lead).toBe('rival');
    expect(words(second)).toContain('Shi Tou');
    // Nobody is hushed about a rival who is not there.
    const other = village();
    expect(S.speak(other, other.playerId, fu, selfBlock, { private: true }).lead).toBe('rival');
  });

  it('will not gossip about someone who can hear it, and says why', () => {
    const st = village();
    const me = st.playerId;
    const tie = id(st, 'Tie Dachui');
    const wen = id(st, 'Steward Wen Zhu');
    const secret = S.addFact(st, { verb: 'skims', subject: wen, knowers: [wen, tie] });
    S.adjustTie(st, tie, me, { trust: 70 });
    expect(S.waryOf(st, tie, wen).secret).toBe(true);
    const hush = S.speak(st, me, tie, newsBlock, { witnesses: [wen] });
    expect(hush.lead).toBe('hush_secret');
    expect(hush.outcome).toBe('guarded');
    expect(words(hush)).toContain('Steward Wen Zhu');
    const held = S.speak(st, me, tie, newsBlock, { witnesses: [wen] });
    expect(held.lead).toBe('withheld');
    expect(badges(held)).toContain('Holding back: Steward Wen Zhu is within earshot');
    expect(S.knows(st, me, secret.id)).toBe(false);
    // Pulled aside, the same question gets the secret.
    const told = S.speak(st, me, tie, newsBlock, { private: true });
    expect(told.outcome).toBe('shared');
    expect(told.newFactIds).toContain(secret.id);
    expect(S.knows(st, me, secret.id)).toBe(true);
  });

  it('vents a fresh crime at the culprit, then the ruin it left, and only then goes quiet', () => {
    const st = village();
    const me = st.playerId;
    const mai = id(st, 'Auntie Mai Xiang');
    S.applyWorldEvent(st, { type: 'moved', personId: mai, place: 'bakery' });
    S.applyWorldEvent(st, { type: 'place_damaged', actorId: me, place: 'bakery', witnesses: [mai] });
    const blame = S.speak(st, me, mai, selfBlock, { private: true });
    expect(blame.lead).toBe('blame');
    expect(words(blame)).toContain('You blew up the Golden Wheat Bakery');
    expect(badges(blame)).not.toContain('Pleasant Chat');
    const need = S.speak(st, me, mai, selfBlock, { private: true });
    expect(need.lead).toBe('need');
    expect(words(need)).toContain('Golden Wheat Bakery still lies in ruins');
    const after = S.speak(st, me, mai, selfBlock, { private: true });
    expect(after.lead).toBe('quiet');
    // "Any news?" does not pretend the week was quiet.
    expect(words(S.speak(st, me, mai, newsBlock, { private: true }))).toBe(S.say('pious', 'news_known', 0));
    // The repair is the first thing she says next.
    S.applyWorldEvent(st, { type: 'place_repaired', actorId: me, place: 'bakery', witnesses: [mai] });
    const thanks = S.speak(st, me, mai, selfBlock, { private: true });
    expect(thanks.lead).toBe('thanks');
    expect(words(thanks)).toContain('You repaired the Golden Wheat Bakery');
  });

  it("a witness blurts out someone else's crime, and the asker learns it (but never with the culprit listening)", () => {
    const st = village(3);
    const me = st.playerId;
    const fu = id(st, 'Lin Fu');
    const da = id(st, 'Tian Da');
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: fu, place: 'bakery', witnesses: [da] })!;
    expect(S.knows(st, me, crime.id)).toBe(false);
    // With the culprit in earshot the witness is wary instead.
    const wary = S.speak(st, me, da, selfBlock, { witnesses: [fu] });
    expect(wary.lead).toBe('hush_secret');
    expect(S.knows(st, me, crime.id)).toBe(false);
    const vent = S.speak(st, me, da, selfBlock, { private: true });
    expect(vent.lead).toBe('crisis_bad');
    expect(words(vent)).toContain('Lin Fu blew up the Golden Wheat Bakery');
    expect(vent.newFactIds).toContain(crime.id);
    expect(S.knows(st, me, crime.id)).toBe(true);
    // A great deed by the asker is thanked the same way.
    S.applyWorldEvent(st, { type: 'monster_slain', actorId: me, what: 'the Cave Ogre', witnesses: [da] });
    const thanks = S.speak(st, me, da, selfBlock, { private: true });
    expect(thanks.lead).toBe('thanks');
    expect(words(thanks)).toContain('slew the Cave Ogre');
  });

  it('brings up personal drama: a rival, a grief', () => {
    const st = village();
    const shi = S.speak(st, st.playerId, id(st, 'Shi Tou'), selfBlock, { private: true });
    expect(shi.lead).toBe('rival');
    expect(words(shi)).toContain('Lin Fu');
    const g = S.createGhostScenario(1);
    S.positionPeople(g.state);
    const widow = S.speak(g.state, g.state.playerId, g.widowId, selfBlock, { private: true });
    expect(widow.lead).toBe('grief');
    expect(words(widow)).toContain('Jiang He');
  });

  it('only when life is quiet falls back to mood and a want, and never recites an address', () => {
    const st = village();
    const me = st.playerId;
    const elder = id(st, 'Elder Bai Songhe');
    const first = S.speak(st, me, elder, selfBlock, { private: true });
    expect(first.lead).toBe('quiet');
    const chiefWants = st.people[elder].wants.map((w) => S.wantLine('chief', w));
    expect(chiefWants.some((line) => words(first).includes(line))).toBe(true);
    // Asked again the same day: no second recital of the want.
    const again = S.speak(st, me, elder, selfBlock, { private: true });
    expect(chiefWants.some((line) => words(again).includes(line))).toBe(false);
    expect(words(again)).not.toBe(words(first));

    // Across the whole cast and three weeks of village life.
    const seen = new Set<string>();
    for (let day = 0; day < 21; day++) {
      for (const p of st.people) {
        if (p.isPlayer || !p.alive) continue;
        for (const block of [selfBlock, selfBlock, newsBlock]) {
          const r = S.speak(st, me, p.id, block);
          const text = words(r);
          expect(text.length, p.name).toBeGreaterThan(0);
          expect(text, p.name).not.toContain('Find me at');
          expect(text, p.name).not.toContain('{x}');
          if (r.lead) seen.add(r.lead);
        }
      }
      S.advanceDays(st, 1);
      S.positionPeople(st);
    }
    assertHealthy(st);
    for (const p of st.people) expect(Object.keys(p.aired).length, p.name).toBeLessThanOrEqual(S.MAX_AIRED);
    // Not one canned answer: several different things were on people's minds.
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  it('loads saves from before villagers remembered what they had aired', () => {
    const st = village();
    S.speak(st, st.playerId, id(st, 'Shi Tou'), selfBlock, { private: true });
    expect(Object.keys(st.people[id(st, 'Shi Tou')].aired).length).toBeGreaterThan(0);
    const plain = JSON.parse(S.serialize(st)) as { people: Record<string, unknown>[] };
    for (const p of plain.people) delete p.aired;
    const old = S.deserialize(JSON.stringify(plain));
    for (const p of old.people) expect(p.aired).toEqual({});
    expect(S.speak(old, old.playerId, id(old, 'Shi Tou'), selfBlock, { private: true }).lead).toBe('rival');
  });
});

describe('social: role-aware wants', () => {
  it('has zero role / want-line contradictions across the full cast', () => {
    const casts = [village().people, S.createGhostScenario(1).state.people];
    for (let seed = 1; seed <= 4; seed++) casts.push(S.createRandomVillage(seed * 101, 50).people);
    let checked = 0;
    for (const cast of casts) {
      for (const p of cast) {
        if (p.isPlayer) continue;
        checked++;
        expect(S.roleLineIssues(p), `${p.name} (${p.role})`).toEqual([]);
        // Everyone has a world of their own to speak from.
        expect(S.roleClassOf(p.role, p.isGuard), `${p.name} (${p.role})`).not.toBe('common');
      }
    }
    expect(checked).toBeGreaterThanOrEqual(17 + 19 + 200);
  });

  it('holds for every role and every want, not only the pairs the cast happens to use', () => {
    for (const rc of S.ROLE_CLASSES) {
      for (const want of Object.keys(S.WANT_LINES) as (keyof typeof S.WANT_LINES)[]) {
        const line = S.wantLine(rc, want);
        expect(line.length, `${rc} ${want}`).toBeGreaterThan(0);
        for (const banned of S.ROLE_FORBIDDEN[rc]) expect(line, `${rc} ${want}`).not.toContain(banned);
      }
      for (const line of S.DAY_LINES[rc]) for (const banned of S.ROLE_FORBIDDEN[rc]) expect(line, rc).not.toContain(banned);
    }
  });

  it('the Elder never longs for a seat nearer the Elder; guards and crafters speak from their own posts', () => {
    const st = village();
    const elder = st.people[id(st, 'Elder Bai Songhe')];
    expect(S.roleClassOf(elder.role)).toBe('chief');
    expect(elder.wants).toContain('status');
    for (const w of elder.wants) expect(S.wantLine('chief', w)).not.toMatch(/Elder|Chief/);
    expect(S.wantLine('chief', 'peace')).toBe('To hold this village together when trouble comes.');
    expect(S.wantLine('chief', 'craft')).toBe('To see the granary full before winter.');
    expect(S.roleClassOf('Guard Captain', true)).toBe('captain');
    expect(S.roleClassOf('Guard', true)).toBe('guard');
    expect(S.roleClassOf('Blacksmith')).toBe('crafter');
    expect(S.roleClassOf('Innkeeper')).toBe('innkeeper');
    expect(S.wantLine('guard', 'status')).not.toBe(S.wantLine('crafter', 'status'));
    expect(S.wantLine('innkeeper', 'wealth')).not.toBe(S.wantLine('common', 'wealth'));
    // In the mouth of the actual pipe, over a month.
    const me = st.playerId;
    const captain = id(st, 'Captain Yue Feng');
    for (let day = 0; day < 30; day++) {
      for (const block of [selfBlock, { verb: 'ask_about', topic: { t: 'need' } } as Block]) {
        expect(words(S.speak(st, me, elder.id, block, { private: true }))).not.toMatch(/nearer the Elder|the Chief/);
        expect(words(S.speak(st, me, captain, block, { private: true }))).not.toMatch(/the Captain|quiet life/);
      }
      S.advanceDays(st, 1);
    }
  });

  it('the checker really does catch role contradictions', () => {
    // The line that started this: fine for a farmer, impossible for the Chief.
    const old = S.WANT_LINES.status.common;
    expect(old).toContain('nearer the Elder');
    expect(S.ROLE_FORBIDDEN.chief.some((banned) => old.includes(banned))).toBe(true);
    expect(S.roleLineIssues({ name: 'A farmer', role: 'Farmer', isGuard: false, status: 30, wants: ['status'] })).toEqual([]);
    // A guard whose role reads as something else is flagged.
    expect(S.roleLineIssues({ name: 'Odd', role: 'Baker', isGuard: true, status: 40, wants: ['craft'] }).length).toBe(1);
    // Someone at the very top who falls back to the commoner's status line is flagged.
    expect(S.roleLineIssues({ name: 'Queen', role: 'Empress', isGuard: false, status: 99, wants: ['status'] }).length).toBe(1);
  });
});

describe('social: curated "Ask about" chips', () => {
  it('offers 3-5 relevant people and 1-3 places for every villager, each with a reason', () => {
    const st = village();
    const me = st.playerId;
    S.advanceDays(st, 12);
    S.positionPeople(st);
    for (const p of st.people) {
      if (p.isPlayer) continue;
      const comp = S.suggestBlocks(st, me, p.id).composer;
      expect(comp.askPeople.length).toBeGreaterThanOrEqual(16);
      expect(comp.relevantPeople.length, p.name).toBeGreaterThanOrEqual(3);
      expect(comp.relevantPeople.length, p.name).toBeLessThanOrEqual(5);
      expect(comp.relevantPlaces.length, p.name).toBeGreaterThanOrEqual(1);
      expect(comp.relevantPlaces.length, p.name).toBeLessThanOrEqual(3);
      const ids = comp.relevantPeople.map((o) => o.value);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).not.toContain(me);
      expect(ids).not.toContain(p.id);
      const all = comp.askPeople.map((o) => o.value);
      for (const o of comp.relevantPeople) {
        expect(all).toContain(o.value);
        expect(o.why.length, `${p.name} -> ${o.label}`).toBeGreaterThan(0);
      }
      for (const o of comp.relevantPlaces) expect(o.why.length).toBeGreaterThan(0);
      // Their workplace is always one of the places.
      expect(comp.relevantPlaces.map((o) => o.value)).toContain(p.work);
    }
  });

  it('picks kin and rivals, whoever is in earshot, and the people and places in the news', () => {
    const st = village();
    const me = st.playerId;
    const fu = id(st, 'Lin Fu');
    const why = (targetId: PersonId, name: string): string | undefined =>
      S.relevantAskTopics(st, me, targetId).people.find((o) => o.value === id(st, name))?.why;
    expect(why(fu, 'Shi Tou')).toBe('their rival');
    expect(why(fu, 'Lin Song')).toBe('their sibling');
    // Earshot: at most three chips are there only for standing near, and they are really near.
    const elder = id(st, 'Elder Bai Songhe');
    const near = S.overhearers(st, me, elder, false);
    const nearChips = S.relevantAskTopics(st, me, elder).people.filter((o) => o.why === 'within earshot');
    expect(nearChips.length).toBe(Math.min(3, near.length));
    for (const o of nearChips) expect(near).toContain(o.value);
    // News the asker knows pulls in its people and its place.
    const mai = id(st, 'Auntie Mai Xiang');
    const tie = id(st, 'Tie Dachui');
    expect(why(tie, 'Auntie Mai Xiang')).toBeUndefined();
    S.applyWorldEvent(st, { type: 'place_damaged', actorId: me, place: 'bakery', witnesses: [mai] });
    expect(why(tie, 'Auntie Mai Xiang')).toBe('in the latest news');
    const bakery = S.relevantAskTopics(st, me, tie).places.find((o) => o.value === 'bakery');
    expect(bakery?.why).toBe('in the latest news');
    // The dead are still worth asking about.
    const g = S.createGhostScenario(1);
    S.positionPeople(g.state);
    const husband = S.relevantAskTopics(g.state, g.state.playerId, g.widowId).people.find((o) => o.value === g.husbandId);
    expect(husband?.why).toBe('their late spouse');
    expect(husband?.label).toContain('(dead)');
  });

  it('never gives away a secret affair the asker has not learned of', () => {
    const st = village();
    const me = st.playerId;
    const hu = id(st, 'Madam Hu');
    const tie = id(st, 'Tie Dachui');
    S.addKin(st, hu, tie, 'lover');
    const affair = S.addFact(st, { verb: 'affair_with', subject: hu, object: tie, knowers: [hu, tie] });
    const lover = (): string | undefined => S.relevantAskTopics(st, me, hu).people.find((o) => o.value === tie)?.why;
    expect(lover()).not.toBe('their lover');
    S.learnFact(st, me, affair.id, hu);
    expect(lover()).toBe('their lover');
  });
});

// ------------------------------------------------------------------ one stance, one thought

describe('social: prose coherence fuzz (300 days)', () => {
  type Ctx = { name: string; opts: S.SpeakCtx };
  const CRIMES = ['blew_up', 'damaged', 'assaulted', 'stole_from', 'skims'];
  /** Read straight off the raw state: these oracles share no code with the stance evaluator. */
  const crimesHeld = (st: S.SocialState, a: number, b: number): S.Fact[] =>
    st.facts.filter((f) => f.subject === b && CRIMES.includes(f.verb) && !f.resolved && st.people[a].knownFacts.has(f.id) && !st.people[a].disbelieved.has(f.id));
  const kin = (st: S.SocialState, a: number, b: number): string[] => st.people[a].kin.filter((k) => k.to === b).map((k) => k.kind);
  const close = (st: S.SocialState, w: number, b: number): boolean => kin(st, w, b).some((k) => k !== 'rival');

  const DISTANT = /a neighbor|stranger to me|never said two words|don't really know|only by reputation|no goods on|blank page|unopened letter|introduced|by not testing it|progressed beyond a bow|never spoken to|just a neighbor|no quarrel with/i;
  const TRUSTING = /trust (them|him|her) with|with (my|your) purse|honest|good soul|good heart|good company|excellent company|good sort|one of the good ones|word holds|true friend|best friend|'s sound|the real thing|decent|alone with your dinner|a friend\b|soft spot|fond of|good value/i;
  const CONTEMPT = /can't stand|snake|rotten|improves enormously with distance|no use for|up my nose|dirt|worse than a bow|clean: /i;
  const AMOROUS = /\blove\b|lovers|sweetheart|my heart belongs|we're together|in secret|I go to /i;

  function lint(text: string, where: string): void {
    expect(text.trim().length, where).toBeGreaterThan(8);
    expect(text, where).not.toMatch(/[{}[\]]|undefined|null|NaN/);
    expect(text, where).not.toMatch(/(^|[^.])\.\.([^.]|$)|\?\.|!\.|!!|\?\?|,,|;;|,\.|\.,| [.,!?;:]| {2}/);
    expect(text, where).toMatch(/^["“]?[A-Z]/);
    expect(text, where).toMatch(/[.!?]$/);
    // No sentence starts in lower case, and pronouns agree with their verbs.
    expect(text, where).not.toMatch(/[.!?] [a-z]/);
    expect(text, where).not.toMatch(/\b(he|she) (have|are|were|do)\b|\bthey (has|is|was|does)\b|\bme's\b|\bI's\b|\byou's\b|\b(I|people|they) heard I\b/i);
    expect(text, where).not.toMatch(/And this:|There is more:|Sharp, maybe too sharp|A neighbor, no more/);
  }

  /** Ask `a` about `b` and hold the answer against what `a` really feels and knows. */
  function check(st: S.SocialState, seed: number, a: number, b: number, ctx: Ctx, aspect?: 'like' | 'to_you'): string {
    const me = st.playerId;
    const crimes = crimesHeld(st, a, b);
    const bonds = kin(st, a, b);
    const tie = S.peekTie(st, a, me);
    const refuses = tie.affection <= -50 || tie.trust <= -60;
    const knewBefore = new Map(st.facts.map((f) => [f.id, new Set(f.knowerIds)]));
    const r = S.speak(st, me, a, { verb: 'ask_about', topic: { t: 'person', id: b, ...(aspect ? { aspect } : {}) } }, ctx.opts);
    const text = S.partsText(r.parts);
    const where = `seed ${seed} day ${st.day} ${ctx.name}${aspect ? '/' + aspect : ''}: ${st.people[a].name} on ${st.people[b].name} [${bonds}] <${r.stance?.kind}/${r.stance?.delivery}>: ${text}`;
    lint(text, where);
    if (refuses) { expect(r.outcome, where).toBe('hostile'); return ''; }
    expect(r.stance, where).toBeDefined();
    const stance = r.stance!;
    if (b !== me) expect(r.parts.some((p) => p.t === 'person' && p.id === b), where).toBe(true);

    // 1. Nobody close, and no enemy, is ever "a neighbor".
    if (b !== me && bonds.length > 0) {
      expect(text, where).not.toMatch(DISTANT);
      expect(['stranger', 'acquaintance', 'warm_acquaintance', 'wary_acquaintance', 'late_neighbor'], where).not.toContain(stance.kind);
    }
    // 2. No kind word about the honesty of someone they believe to be a crook.
    if (crimes.length > 0) {
      expect(S.peekTie(st, a, b).trust, where).toBeLessThan(0);
      expect(text, where).not.toMatch(TRUSTING);
      if (st.people[b].alive && !AMOROUS.test(text) && stance.kind !== 'secret_lover') expect(['cold', 'mixed', 'wary'], where).toContain(stance.tone);
      if (st.people[b].alive && r.outcome !== 'guarded' && stance.kind !== 'secret_lover' && b !== me) {
        // Said openly, the crime itself is a link in the sentence.
        expect(r.parts.some((p) => p.t === 'fact' && crimes.some((f) => f.id === p.id)), where).toBe(true);
      }
    }
    // 3. Nothing secret or damaging in front of the wrong ears.
    const near = r.witnesses;
    const aired = [...r.parts.flatMap((p) => (p.t === 'fact' ? [p.id] : [])), ...r.newFactIds].map((fid) => S.factOf(st, fid));
    for (const f of aired) {
      expect(st.people[a].knownFacts.has(f.id), where).toBe(true);
      for (const w of near) {
        const touches = f.subject === w || f.object === w;
        if (f.secret) {
          expect(touches, `${where} | leaked to ${st.people[w].name}`).toBe(false);
          expect(knewBefore.get(f.id)!.has(w), `${where} | ${st.people[w].name} learned a secret`).toBe(true);
        }
        if (f.valence < 0) expect(touches || close(st, w, f.subject), `${where} | said in front of ${st.people[w].name}`).toBe(false);
      }
    }
    const hidden = bonds.includes('lover') && st.facts.some((f) => f.verb === 'affair_with' && [f.subject, f.object].includes(a) && [f.subject, f.object].includes(b));
    if (hidden && near.length > 0) {
      expect(text, where).not.toMatch(AMOROUS);
      expect(stance.delivery, where).toBe('hushed');
    }
    if (crimes.length > 0 && near.includes(b)) expect(stance.delivery, where).toBe('hushed');
    // 4. One mood per reply.
    expect(TRUSTING.test(text) && CONTEMPT.test(text), where).toBe(false);
    if (stance.tone === 'cold') expect(text, where).not.toMatch(TRUSTING);
    if (stance.tone === 'warm' && b !== me) expect(text, where).not.toMatch(CONTEMPT);
    return text;
  }

  /** Stir the pot: everything the owner's playtest had, all at once. */
  function trouble(st: S.SocialState, seed: number): void {
    const v = (k: number): number => 1 + ((k + seed) % (st.people.length - 1));
    const living = st.people.filter((p) => p.alive && !p.isPlayer).map((p) => p.id);
    S.applyWorldEvent(st, { type: 'place_damaged', actorId: seed % 2 === 0 ? st.playerId : v(9), place: 'bakery', witnesses: [v(2), v(5), v(11)] });
    const theft = S.addFact(st, { verb: 'skims', subject: v(3), knowers: [v(3), v(7), v(8)] });
    for (const w of [v(7), v(8)]) S.onLearn(st, w, theft, -1);
    S.applyWorldEvent(st, { type: 'theft', actorId: v(6), victimId: v(12), witnesses: [v(12), v(1)] });
    S.applyWorldEvent(st, { type: 'assault', actorId: v(4), victimId: v(10), witnesses: [v(0)] });
    S.applyWorldEvent(st, { type: 'monster_slain', actorId: v(13), what: 'the Cave Ogre', witnesses: living });
    S.makeRivals(st, v(3), v(7), 'an old score', true);
    S.makeRivals(st, v(2), v(14), 'a fence', true);
    // A secret affair, with a wronged spouse to hide it from.
    for (const a of living) {
      const sp = S.spouseOf(st, a);
      const c = living.find((x) => x !== a && x !== sp && kin(st, a, x).length === 0);
      if (sp === null || c === undefined || st.people[a].kin.some((k) => k.kind === 'lover')) continue;
      S.makeLovers(st, a, c, []);
      break;
    }
  }

  function interrogate(st: S.SocialState, seed: number, trust: number): number {
    const me = st.playerId;
    const all = st.people.filter((p) => !p.isPlayer).map((p) => p.id);
    let asked = 0;
    const contexts = (a: number, b: number): Ctx[] => {
      const others = all.filter((x) => x !== a && x !== b && st.people[x].alive);
      const out: Ctx[] = [{ name: 'private', opts: { private: true } }];
      if (st.people[b].alive) out.push({ name: 'target listening', opts: { witnesses: [b] } });
      const touchy = others.find((w) => close(st, w, b)) ?? others[0];
      out.push({ name: `${st.people[touchy].name} listening`, opts: { witnesses: [touchy] } });
      const wronged = others.find((w) => kin(st, w, a).includes('spouse')) ?? others[(a + b) % others.length];
      out.push({ name: `${st.people[wronged].name} listening`, opts: { witnesses: [wronged] } });
      out.push({ name: 'a full table', opts: { witnesses: others.slice((a * 3) % 9, ((a * 3) % 9) + 3).concat(st.people[b].alive ? [b] : []) } });
      return out;
    };
    const modes = contexts(all[0], all[1]).length;
    for (let m = 0; m < modes; m++) {
      // A fresh copy per context, so what the player learned in one does not blunt the next.
      const copy = S.deserialize(S.serialize(st));
      for (const p of copy.people) for (const t of p.ties) if (t.to === me && t.trust > -60 && t.trust < trust) t.trust = crimesHeld(copy, p.id, me).length > 0 ? t.trust : trust;
      for (const a of all) {
        if (!copy.people[a].alive) continue;
        for (const b of all) {
          if (a === b) continue;
          const ctx = contexts(a, b)[m];
          if (!ctx) continue;
          check(copy, seed, a, b, ctx, [undefined, undefined, 'like', 'to_you'][(a + b + m) % 4] as 'like' | 'to_you' | undefined);
          asked++;
        }
        check(copy, seed, a, me, contexts(a, all.find((x) => x !== a)!)[m]);
        asked++;
      }
    }
    return asked;
  }

  for (const seed of [1, 2, 3, 5, 8]) {
    it(`every villager on every other villager stays coherent (seed ${seed})`, { timeout: 120_000 }, () => {
      const st = village(seed);
      S.positionPeople(st);
      for (const p of st.people) if (!p.isPlayer) S.tieOf(st, p.id, st.playerId);
      let asked = interrogate(st, seed, 0);
      trouble(st, seed);
      asked += interrogate(st, seed, 60);
      for (const day of [100, 200, 300]) {
        while (st.day < day) { S.advanceDay(st); S.drainEffects(st); }
        asked += interrogate(st, seed, 0);
        if (day === 200) S.applyWorldEvent(st, { type: 'death', personId: 1 + (seed % 16) });
        trouble(st, seed + day);
        asked += interrogate(st, seed, 60);
      }
      expect(asked).toBeGreaterThan(8000);
    });
  }

  it("answers the Day 311 case: Elder Bai on the rival who skimmed the treasury", () => {
    const st = village();
    const bai = id(st, 'Elder Bai Songhe');
    const wen = id(st, 'Steward Wen Zhu');
    const skims = st.facts.find((f) => f.verb === 'skims')!;
    expect(S.peekTie(st, bai, wen).trust).toBeGreaterThanOrEqual(40);
    S.learnFact(st, bai, skims.id, -1);
    S.onLearn(st, bai, skims, -1);
    S.makeRivals(st, bai, wen, 'the ledgers');
    expect(S.personStanceOf(st, bai, wen).kind).toBe('crook_rival');
    skims.secret = false;
    const r = S.speak(st, st.playerId, bai, { verb: 'ask_about', topic: { t: 'person', id: wen } }, { private: true });
    expect(r.stance).toEqual({ kind: 'crook_rival', tone: 'cold', delivery: 'open' });
    expect(r.parts.some((p) => p.t === 'person' && p.id === wen)).toBe(true);
    expect(r.parts.some((p) => p.t === 'fact' && p.id === skims.id)).toBe(true);
    expect(S.knows(st, st.playerId, skims.id)).toBe(true);
    expect(words(r)).not.toMatch(TRUSTING);
    // With Wen Zhu at the table he holds his tongue, and names the reason.
    const near = S.speak(st, st.playerId, bai, { verb: 'ask_about', topic: { t: 'person', id: wen } }, { witnesses: [wen] });
    expect(near.stance!.delivery).toBe('hushed');
    expect(near.parts.some((p) => p.t === 'fact')).toBe(false);
    expect(badges(near)).toContain('Steward Wen Zhu is within earshot');
  });

  it('keeps a secret lover secret until you are alone and trusted', () => {
    const st = village();
    const me = st.playerId;
    const dachui = id(st, 'Tie Dachui');
    const hu = id(st, 'Madam Hu');
    S.addKin(st, dachui, id(st, 'Auntie Mai Xiang'), 'spouse');
    const affair = S.makeLovers(st, dachui, hu, [])!;
    const ask: Block = { verb: 'ask_about', topic: { t: 'person', id: hu } };
    const public_ = S.speak(st, me, dachui, ask, { witnesses: [id(st, 'Tian Da')] });
    expect(public_.stance).toMatchObject({ kind: 'secret_lover', delivery: 'hushed' });
    const alone = S.speak(st, me, dachui, ask, { private: true });
    expect(alone.stance!.delivery).toBe('denied');
    expect(badges(alone)).toMatch(/Guarded \(needs Trust \d+, has \d+\)/);
    expect(S.knows(st, me, affair.id)).toBe(false);
    S.tieOf(st, dachui, me).trust = 95;
    const trusted = S.speak(st, me, dachui, ask, { private: true });
    expect(trusted.stance!.delivery).toBe('open');
    expect(trusted.newFactIds).toContain(affair.id);
    expect(badges(trusted)).toContain('Secret Learned');
  });

  it('five villagers give five different takes on the same person', () => {
    for (const day of [0, 60]) {
      const st = village(4);
      S.advanceDays(st, day);
      for (const target of ['Steward Wen Zhu', 'Lin Fu', 'Captain Yue Feng', 'Madam Hu']) {
        const t = id(st, target);
        const said = st.people.filter((p) => !p.isPlayer && p.id !== t)
          .map((p) => words(S.speak(st, st.playerId, p.id, { verb: 'ask_about', topic: { t: 'person', id: t } }, { private: true })));
        expect(new Set(said).size / said.length, `day ${day} on ${target}:\n${said.join('\n')}`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('every written line fills its slots, in every voice', () => {
    const tables: [string, Record<string, readonly string[]>][] = [];
    const add = (name: string, t: object): void => { for (const [k, v] of Object.entries(t)) tables.push([`${name}.${k}`, v as Record<string, readonly string[]>]); };
    add('stance', S.STANCE_LINES);
    add('story', S.STORY_LINES);
    add('you', S.YOU_LINES);
    for (const [name, t] of tables) {
      const seen = new Set<string>();
      for (const v of ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy']) {
        expect(t[v]?.length, `${name}.${v}`).toBeGreaterThanOrEqual(1);
        for (const line of t[v]) {
          expect(seen.has(line), `${name}.${v} repeats: ${line}`).toBe(false);
          seen.add(line);
          expect(line, `${name}.${v}`).toMatch(/[.!?]$/);
          expect((line.match(/[[{]/g) ?? []).length, line).toBe((line.match(/[\]}]/g) ?? []).length);
          if (name.startsWith('stance.')) expect(line, `${name}.${v}`).toMatch(/\{n\}/);
        }
      }
    }
  });
});

describe('social: crime, trust and duels over 300 days', () => {
  it('news of the skimming craters trust, hardest for the Chief', () => {
    const st = village();
    const wen = id(st, 'Steward Wen Zhu');
    const skims = st.facts.find((f) => f.verb === 'skims')!;
    for (const who of ['Elder Bai Songhe', 'Luo Gang', 'Lin Song']) {
      const p = id(st, who);
      const before = S.peekTie(st, p, wen).trust;
      S.learnFact(st, p, skims.id, -1);
      S.onLearn(st, p, skims, -1);
      expect(before - S.peekTie(st, p, wen).trust, who).toBeGreaterThanOrEqual(30);
      expect(S.peekTie(st, p, wen).trust, who).toBeLessThanOrEqual(-15);
    }
    // No flattery or gift lifts it back above the line while the crime stands.
    const bai = id(st, 'Elder Bai Songhe');
    for (let i = 0; i < 40; i++) S.adjustTie(st, bai, wen, { trust: 20 });
    expect(S.peekTie(st, bai, wen).trust).toBeLessThanOrEqual(-25);
    // Made good, it can heal.
    skims.resolved = true;
    S.adjustTie(st, bai, wen, { trust: 40 });
    expect(S.peekTie(st, bai, wen).trust).toBeGreaterThan(0);
  });

  it('clears the name of someone who was slandered', () => {
    const st = village();
    const bai = id(st, 'Elder Bai Songhe');
    const shi = id(st, 'Shi Tou');
    const before = S.peekTie(st, bai, shi).trust;
    const lie = S.addFact(st, { verb: 'skims', subject: shi, truth: false, kind: 'rumor', sourceId: id(st, 'Lin Fu'), knowers: [id(st, 'Lin Fu')] });
    S.learnFact(st, bai, lie.id, id(st, 'Lin Fu'));
    S.onLearn(st, bai, lie, id(st, 'Lin Fu'));
    expect(S.peekTie(st, bai, shi).trust).toBeLessThan(-20);
    S.debunk(st, bai, lie);
    expect(S.peekTie(st, bai, shi).trust).toBeGreaterThanOrEqual(before - 5);
  });

  it('repairing what you blew up makes the crime good', () => {
    const st = village();
    const mai = id(st, 'Auntie Mai Xiang');
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: st.playerId, place: 'bakery', witnesses: [mai] })!;
    expect(S.trustCap(st, mai, st.playerId)).toBeLessThan(0);
    S.applyWorldEvent(st, { type: 'place_repaired', actorId: st.playerId, place: 'bakery', witnesses: [mai] });
    expect(crime.resolved).toBe(true);
    expect(S.trustCap(st, mai, st.playerId)).toBeNull();
  });

  for (const seed of [1, 2, 3, 5, 7]) {
    it(`reports crimes, spares the woodcutter and never trusts the embezzler (seed ${seed})`, { timeout: 60_000 }, () => {
      const st = village(seed);
      const wen = id(st, 'Steward Wen Zhu');
      const bai = id(st, 'Elder Bai Songhe');
      let mostRivals = 0;
      for (let d = 0; d < 300; d++) {
        S.advanceDay(st);
        S.drainEffects(st);
        for (const p of st.people) mostRivals = Math.max(mostRivals, p.kin.filter((k) => k.kind === 'rival').length);
        expect(S.peekTie(st, bai, wen).trust, `day ${st.day}`).toBeLessThan(0);
      }
      expect(st.stats.reports).toBeGreaterThanOrEqual(4);
      expect(st.stats.reports).toBeLessThanOrEqual(30);
      expect(st.stats.duels).toBeGreaterThanOrEqual(5);
      expect(st.stats.duels).toBeLessThanOrEqual(35);
      expect(mostRivals).toBeLessThanOrEqual(3);
      for (const p of st.people) {
        if (p.isPlayer || !p.alive) continue;
        for (const f of st.facts) {
          if (f.subject === p.id || !S.isCrime(f) || f.resolved || !S.believes(st, p.id, f.id)) continue;
          expect(S.peekTie(st, p.id, f.subject).trust, `${p.name} on ${st.people[f.subject].name}`).toBeLessThan(0);
        }
      }
    });
  }
});
