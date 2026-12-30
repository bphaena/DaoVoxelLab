/**
 * Society for two towns.
 *  - one engine, any town: nothing in src/social names Emerald Hollow's people or places
 *  - Redstone Gorge: the cast the sim has, its own temper, its own words, a 100-day soak
 *  - one SocialBridge per settlement; the gift that used to launder crimes
 *  - WorldBridge: news carried by real caravans, re-minted as local facts, one player in both towns
 */
import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { Block, Fact, PersonId, SocialState } from '../src/social/index';
import { DAY, PLAYER, TREASURY, dayOf } from '../src/sim';
import type { SimEvent } from '../src/sim';
import { REDSTONE_GORGE_CAST as SIM_REDSTONE_CAST, createWorldSim, redstoneGorgeSpec, restoreWorldSim } from '../src/sim/world';
import type { WorldEvent, WorldSim } from '../src/sim/world';
import { SocialBridge, WorldBridge, personOf } from '../src/bridge';
import type { BridgeEvent } from '../src/bridge';

const ENGINE = import.meta.glob<string>('../src/social/*.ts', { query: '?raw', import: 'default', eager: true });
const CASTS = import.meta.glob<string>('../src/social/casts/*.ts', { query: '?raw', import: 'default', eager: true });

const EMERALD = 0, REDSTONE = 1;
const VOICES = ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const;
const code = (raw: string): string => raw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const id = (st: SocialState, name: string): PersonId => {
  const found = S.findPerson(st, name);
  if (found < 0) throw new Error(`no villager ${name}`);
  return found;
};
const redstone = (seed = 1): SocialState => {
  const st = S.createSociety(S.REDSTONE_GORGE_SOCIETY, seed);
  S.positionPeople(st);
  return st;
};
const said = (r: S.Reply): string => S.partsText(r.parts);
const newsBlock: Block = { verb: 'ask_about', topic: { t: 'rumor' } };
const selfBlock: Block = { verb: 'ask_about', topic: { t: 'self' } };

/** The Emerald soak's health check, word for word (tests/social.test.ts). */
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

/** Every id a state's facts and people hold points at something of that same state. */
function assertSelfContained(st: SocialState, label: string): void {
  const n = st.people.length;
  const ok = (pid: number | null): boolean => pid === null || (Number.isInteger(pid) && pid >= 0 && pid < n);
  const factIds = new Set<number>();
  for (const f of st.facts) {
    expect(factIds.has(f.id), `${label}: fact id ${f.id} twice`).toBe(false);
    factIds.add(f.id);
    expect(ok(f.subject) && ok(f.object) && ok(f.sourceId), `${label}: fact ${f.id} names a stranger`).toBe(true);
    f.knowerIds.forEach((pid) => expect(ok(pid), `${label}: fact ${f.id} known by a stranger`).toBe(true));
    if (f.place !== null) expect(st.places.some((p) => p.id === f.place), `${label}: fact ${f.id} at ${f.place}`).toBe(true);
  }
  for (const p of st.people) {
    for (const t of p.ties) expect(ok(t.to), `${label}: ${p.name} tied to a stranger`).toBe(true);
    expect(st.places.some((x) => x.id === p.at), `${label}: ${p.name} at ${p.at}`).toBe(true);
  }
  for (const e of st.chronicle) expect(ok(e.actorId) && ok(e.targetId), `${label}: chronicle names a stranger`).toBe(true);
}

// ------------------------------------------------------------------ one engine, any town

describe('society: one engine, any town', () => {
  it('the engine names nobody and nowhere of Emerald Hollow: its cast is a spec like any other', () => {
    const files = Object.keys(ENGINE);
    expect(files.length).toBeGreaterThanOrEqual(10);
    const names = ['Emerald Hollow', ...S.villagePlaces().map((p) => p.name), ...S.VILLAGE_CAST.map((p) => p.name)];
    expect(names.length).toBeGreaterThan(30);
    for (const file of files) {
      const src = code(ENGINE[file]);
      for (const name of names) expect(src.includes(name), `${file} hard-codes "${name}"`).toBe(false);
    }
    // The casts are where the names live.
    expect(Object.keys(CASTS).map((f) => f.split('/').pop()).sort()).toEqual(['emeraldHollow.ts', 'index.ts', 'redstoneGorge.ts']);
    expect(S.SOCIETIES.map((s) => s.town)).toEqual(['Emerald Hollow', 'Redstone Gorge']);
    expect(S.societyOf('Redstone Gorge')).toBe(S.REDSTONE_GORGE_SOCIETY);
    expect(S.societyOf('Nowhere')).toBeNull();
  });

  it('the cast files are as pure as the engine', () => {
    const banned: [string, RegExp][] = [
      ['Math.random', /Math\s*\.\s*random/], ['Date', /\bDate\b/], ['Math.pow', /Math\s*\.\s*pow/], ['exponent operator', /\*\*/],
      ['performance', /\bperformance\b/], ['document', /\bdocument\b/], ['three', /\bTHREE\b|['"]three['"/]/],
    ];
    for (const file of Object.keys(CASTS)) {
      const src = CASTS[file].replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [label, re] of banned) expect(re.test(src), `${file} must not use ${label}`).toBe(false);
    }
  });

  it('a town with no words of its own speaks the lines as written', () => {
    expect(S.createVillage(1).words).toBeUndefined();
    expect(S.inTownWords(undefined, 'A seat nearer the Elder than the door.')).toBe('A seat nearer the Elder than the door.');
  });
});

// ------------------------------------------------------------------ Redstone Gorge

describe('Redstone Gorge: the cast', () => {
  it('is the 16 people of the sim cast, in order, in their roles, and the bridge aligns', () => {
    const st = redstone();
    expect(st.people.length).toBe(17);
    expect(st.people[0].isPlayer).toBe(true);
    expect(st.people.slice(1).map((p) => p.name)).toEqual(SIM_REDSTONE_CAST.map((c) => c.name));
    const expected: [string, string][] = [
      ['Forge-Matron Lei Hongyu', 'Chief'], ['Assayer Qian Suan', 'Scribe'], ['Granny Dou', 'Baker'], ['Lei Tiezhu', 'Blacksmith'],
      ['Hammer-Sister Yan', 'Blacksmith'], ['Old Ma', 'Innkeeper'], ['Gu Tian', 'Farmer'], ['Chai Laosan', 'Woodcutter'], ['Shi Dali', 'Miner'],
      ['Shi Erniu', 'Miner'], ['Kuang Hei', 'Miner'], ['Pickhand Luo', 'Miner'], ['Mason Tu', 'Builder'],
      ['Captain Iron-Brow Shan', 'Guard Captain'], ['Tong Zhu', 'Guard'], ['Xia Lian', 'Guard'],
    ];
    for (const [name, role] of expected) expect(st.people[id(st, name)].role, name).toBe(role);
    expect(st.people.filter((p) => p.isGuard).map((p) => p.name)).toEqual(['Captain Iron-Brow Shan', 'Tong Zhu', 'Xia Lian']);
    for (let i = 0; i < SIM_REDSTONE_CAST.length; i++) {
      expect(st.people[i + 1].home, SIM_REDSTONE_CAST[i].name).toBe(SIM_REDSTONE_CAST[i].home);
      expect(st.people[i + 1].work, SIM_REDSTONE_CAST[i].name).toBe(SIM_REDSTONE_CAST[i].work);
    }

    // align() throws on any mismatch of count, name or role; the bridge finds the society by the sim's name.
    const w = createWorldSim({ seed: 3 });
    const sim = w.settlement(REDSTONE).sim;
    const b = new SocialBridge(sim);
    expect(b.town).toBe('Redstone Gorge');
    expect(b.social.words?.court).toBe('Red Anvil Hall');
    expect(b.social.people.length).toBe(sim.state.villagers.length + 1);
    // ...and refuses the wrong town's people.
    expect(() => new SocialBridge(sim, S.EMERALD_HOLLOW_SOCIETY)).toThrow();
    expect(() => new SocialBridge(w.settlement(EMERALD).sim, S.REDSTONE_GORGE_SOCIETY)).toThrow();
  });

  it('has no contradictory wants, traits, voices or role lines, and all six voices', () => {
    const st = redstone();
    for (const p of st.people) {
      expect(S.findContradictions(p), p.name).toEqual([]);
      if (p.isPlayer) continue;
      expect(S.roleLineIssues(p), `${p.name} (${p.role})`).toEqual([]);
      expect(S.roleClassOf(p.role, p.isGuard), p.name).not.toBe('common');
    }
    expect(new Set(st.people.filter((p) => !p.isPlayer).map((p) => p.voice)).size).toBe(6);
  });

  it('is a harder, prouder town than Emerald Hollow, by the same knobs', () => {
    const R = redstone().people.filter((p) => !p.isPlayer), E = S.createVillage(1).people.filter((p) => !p.isPlayer);
    const share = (cast: typeof R, f: (p: (typeof R)[number]) => boolean): number => cast.filter(f).length / cast.length;
    const mean = (cast: typeof R, f: (p: (typeof R)[number]) => number): number => cast.reduce((a, p) => a + f(p), 0) / cast.length;
    expect(share(R, (p) => p.traits.includes('proud'))).toBeGreaterThan(share(E, (p) => p.traits.includes('proud')) + 0.1);
    expect(mean(R, (p) => p.sliders.warmth)).toBeLessThan(mean(E, (p) => p.sliders.warmth) - 5);
    expect(mean(R, (p) => p.sliders.boldness)).toBeGreaterThan(mean(E, (p) => p.sliders.boldness) + 5);
    expect(share(R, (p) => p.voice === 'blunt' || p.voice === 'hothead')).toBeGreaterThan(share(E, (p) => p.voice === 'blunt' || p.voice === 'hothead'));
    // Only traits, wants and voices the engine already has.
    const traits = new Set(E.flatMap((p) => p.traits).concat(S.createRandomVillage(5, 60).people.flatMap((p) => p.traits)));
    for (const p of R) for (const t of p.traits) expect(traits.has(t), `${p.name}: ${t}`).toBe(true);
    const chief = R.find((p) => p.role === 'Chief')!;
    expect(chief.traits).toContain('proud');
  });

  it('stands in the places the sim layout names', () => {
    const w = createWorldSim({ seed: 1 });
    const sim = w.settlement(REDSTONE).sim;
    const b = new SocialBridge(sim);
    let matched = 0;
    for (const place of b.social.places) {
      const there = sim.layout.places.find((p) => p.id === place.id);
      if (!there) continue;
      matched++;
      expect(place.name, place.id).toBe(there.name);
    }
    expect(matched).toBeGreaterThanOrEqual(15);
    expect(b.placeName('hall')).toBe('Red Anvil Hall');
    expect(b.placeName('inn')).toBe('Ember Kettle Inn');
    expect(b.placeName('teahouse')).toBe('Slag-Heap Teahouse');
    expect(b.placeName('plaza')).toBe('Anvil Square');
    expect(b.placeName('mine')).toBe('Deep Vein Mine');
    expect(b.placeName('gate')).toBe('West Gate');
    const E = new SocialBridge(w.settlement(EMERALD).sim);
    expect(E.placeName('hall')).toBe('Jade Cloud Pavilion');
    expect(E.placeName('gate')).toBe('South Gate');
    const inn = b.social.places.find((p) => p.id === 'inn')!;
    expect(b.social.people[inn.ownerId!].name).toBe('Old Ma');
  });

  it('starts with its own drama: a bent Captain, a feud at the forge, a secret blame, an oath against the Elder down the road', () => {
    const st = redstone();
    const skims = st.facts.find((f) => f.verb === 'skims')!;
    expect(st.people[skims.subject].name).toBe('Captain Iron-Brow Shan');
    expect(skims.secret).toBe(true);
    expect([...skims.knowerIds].map((p) => st.people[p].name).sort()).toEqual(['Captain Iron-Brow Shan', 'Old Ma']);
    expect(S.hasKin(st, id(st, 'Lei Tiezhu'), id(st, 'Hammer-Sister Yan'), 'rival')).toBe(true);
    expect(S.hasKin(st, id(st, 'Chai Laosan'), id(st, 'Kuang Hei'), 'rival')).toBe(true);
    expect(S.hasKin(st, id(st, 'Shi Dali'), id(st, 'Shi Erniu'), 'sibling')).toBe(true);
    expect(S.peekTie(st, id(st, 'Tong Zhu'), id(st, 'Hammer-Sister Yan')).romance).toBeGreaterThanOrEqual(50);
    const crucible = st.facts.find((f) => /crucible/.test(f.tpl))!;
    expect(crucible.secret).toBe(true);
    expect(crucible.knowerIds.size).toBe(2);
    const oath = st.facts.find((f) => /Anvil Square/.test(f.tpl))!;
    expect(oath.secret).toBe(false);
    expect(oath.knowerIds.size).toBe(16); // every villager; the stranger at the gate has not heard it
    expect(S.factText(st, oath)).toBe('Forge-Matron Lei Hongyu swore in Anvil Square that Elder Bai Songhe of Emerald Hollow would never again buy Redstone iron cheap');
    // Every seed of drama is a fact kind and a tie the engine already had.
    for (const f of st.facts) expect(Object.keys(S.VERBS)).toContain(f.verb);
  });

  it('says the stock lines its own way: no Elder, no cave, no valley, no raiders in a gorge town', () => {
    const words = S.REDSTONE_GORGE_SOCIETY.words!;
    const idioms = ['three valleys over', 'the next valley', 'Another valley, another sky.'];
    const banned = /the Elder|Elder's|\bcave\b|raiders|[Pp]avilion|tree line|in the river|harvest count/;
    let lines = 0, reworded = 0;
    for (const file of Object.keys(ENGINE)) {
      if (!/\/(voices|stanceLines)\.ts$/.test(file)) continue;
      for (const m of code(ENGINE[file]).matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) {
        const lit = (m[1] ?? m[2] ?? '').replace(/\\'/g, "'");
        if (lit.length < 12) continue;
        lines++;
        const out = S.inTownWords(words, lit);
        if (out !== lit) reworded++;
        expect(banned.test(out), `Redstone would say: ${out}`).toBe(false);
        if (/valley/i.test(out)) expect(idioms.some((x) => out.includes(x)), `Redstone would say: ${out}`).toBe(true);
      }
    }
    expect(lines).toBeGreaterThan(1000);
    expect(reworded).toBeGreaterThanOrEqual(12);
    expect(S.inTownWords(words, 'A seat nearer the Elder than the door.')).toBe('A seat nearer the Forge-Matron than the door.');
    // The literal tables are untouched: Emerald Hollow still says them as written.
    expect(S.wantLine('common', 'status')).toBe('A seat nearer the Elder than the door.');
  });

  it('a month of talk and a hundred days of chronicle never name an Emerald Hollow place', () => {
    const st = redstone(2);
    const me = st.playerId;
    const emerald = S.villagePlaces().map((p) => p.name).concat(S.VILLAGE_CAST.map((p) => p.name).filter((n) => n !== 'Elder Bai Songhe'));
    const stock = /the Elder\b(?! Bai)|\bcave\b|\braiders\b|in this valley|the whole valley|the pavilion/;
    let heard = 0;
    for (let day = 0; day < 30; day++) {
      for (const p of st.people) {
        if (p.isPlayer || !p.alive) continue;
        for (const block of [selfBlock, newsBlock, { verb: 'ask_about', topic: { t: 'need' } } as Block]) {
          const line = said(S.speak(st, me, p.id, block, { private: true }));
          heard++;
          expect(stock.test(line), `${p.name}: ${line}`).toBe(false);
          for (const name of emerald) expect(line.includes(name), `${p.name}: ${line}`).toBe(false);
        }
      }
      S.advanceDays(st, 1);
    }
    expect(heard).toBeGreaterThan(1200);
    S.advanceDays(st, 70);
    for (const e of st.chronicle) {
      expect(stock.test(e.text), e.text).toBe(false);
      for (const name of emerald) expect(e.text.includes(name), e.text).toBe(false);
    }
  });
});

describe('Redstone Gorge: 100-day autonomous soak on the 16 villagers', () => {
  it('produces friendships, rivalries, romances and spreading gossip, with no NaN and no bloat', () => {
    for (const seed of [1, 2, 3]) {
      const st = redstone(seed);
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
      assertSelfContained(st, `seed ${seed}`);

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

      // Gossip really spread: the Captain's secret started with two knowers.
      const skims = st.facts.find((f) => f.verb === 'skims' && f.truth && f.sourceId === null)!;
      expect(skims.knowerIds.size, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      // ...and a watch that hears of a crime acts on it, even when the crime is its own Captain's.
      expect(st.stats.reports).toBeGreaterThanOrEqual(1);

      expect(st.facts.length).toBeGreaterThan(seededFacts);
      expect(st.facts.length).toBeLessThan(S.MAX_FACTS);
      for (const e of st.chronicle) {
        expect(e.text).not.toMatch(/NaN|undefined|Infinity|\[object/);
        expect(e.actorId).not.toBe(e.targetId);
      }
      for (const p of st.people) {
        if (p.isPlayer) continue;
        expect(p.alive).toBe(true);
        expect(st.chronicle.some((e) => e.actorId === p.id), p.name).toBe(true);
      }
    }
  });

  it('is deterministic and survives a save', () => {
    const a = redstone(4), b = redstone(4);
    S.advanceDays(a, 40);
    S.advanceDays(b, 20);
    const c = S.deserialize(S.serialize(b));
    S.advanceDays(c, 20);
    expect(S.stateHash(c)).toBe(S.stateHash(a));
    expect(S.chronicleText(c)).toBe(S.chronicleText(a));
    expect(c.words).toEqual(S.REDSTONE_GORGE_SOCIETY.words);
    expect(S.stateHash(redstone(5))).not.toBe(S.stateHash(redstone(4)));
  });
});

// ------------------------------------------------------------------ new verbs

describe('society: exposed, rose_to_chief and tidings', () => {
  it('follow the recipe: a template, a reaction on learning, a place among the crises', () => {
    for (const verb of ['exposed', 'rose_to_chief', 'tidings'] as const) {
      const v = S.VERBS[verb];
      expect(v.tpl, verb).toMatch(/\[[^\]]+\]/);
      expect(v.weight, verb).toBeGreaterThanOrEqual(40);
    }
    expect(S.VERBS.tidings.communal).toBe(true);
    expect(S.VERBS.tidings.valence).toBe(0);
    // None of them is a crime: no guard acts on good news.
    for (const verb of ['exposed', 'rose_to_chief', 'tidings'] as const) {
      const st = redstone();
      const f = S.addFact(st, { verb, subject: st.playerId, detail: 'x', valence: -80, knowers: [1] });
      expect(S.isCrime(f), verb).toBe(false);
    }
  });

  it('exposed: the lawful respect it, the crooked grow wary, and the one exposed does not give thanks', () => {
    const st = redstone();
    const me = st.playerId;
    const chai = id(st, 'Chai Laosan'), xia = id(st, 'Xia Lian'), kuang = id(st, 'Kuang Hei'), tu = id(st, 'Mason Tu'), erniu = id(st, 'Shi Erniu');
    const f = S.addFact(st, { verb: 'exposed', subject: me, object: chai, knowers: [me] });
    expect(S.factText(st, f)).toBe('You exposed Chai Laosan before the court');
    for (const pid of [xia, kuang, tu, erniu, chai]) if (S.learnFact(st, pid, f.id, -1)) S.onLearn(st, pid, f, -1);
    // The watch and the honourable respect whoever brings a true charge...
    expect(S.peekTie(st, xia, me).respect).toBeGreaterThanOrEqual(15);
    expect(S.peekTie(st, xia, me).trust).toBeGreaterThan(0);
    expect(S.peekTie(st, tu, me).respect).toBeGreaterThanOrEqual(15);
    expect(S.peekTie(st, erniu, me).respect).toBeGreaterThan(0);
    // ...the crooked mark them and keep their distance...
    const wary = S.peekTie(st, kuang, me);
    expect(wary.trust).toBeLessThan(0);
    expect(wary.fear).toBeGreaterThan(0);
    // ...and the one exposed does not forget.
    const sore = S.peekTie(st, chai, me);
    expect(sore.affection).toBeLessThanOrEqual(-20);
    expect(sore.trust).toBeLessThanOrEqual(-15);
    // Asked how he is, the exposed man blames; a lawful guard is glad of it.
    const blame = S.speak(st, me, chai, selfBlock, { private: true });
    expect(blame.lead).toBe('blame');
    expect(said(blame)).toMatch(/[Yy]ou exposed me before the court/);
    const glad = S.speak(st, me, xia, selfBlock, { private: true });
    expect(glad.lead).toMatch(/thanks|crisis_good/);
    expect(said(glad)).toMatch(/you exposed Chai Laosan before the court/i);
  });

  it('rose_to_chief: the town looks up, and a proud Chief measures a rival', () => {
    const st = redstone();
    const me = st.playerId;
    const matron = id(st, 'Forge-Matron Lei Hongyu'), tong = id(st, 'Tong Zhu');
    const f = S.addFact(st, { verb: 'rose_to_chief', subject: me, detail: 'Emerald Hollow', afar: true, communal: false, knowers: [me] });
    expect(S.factText(st, f)).toBe('You rose to Chief of Emerald Hollow');
    for (const pid of [matron, tong]) if (S.learnFact(st, pid, f.id, -1)) S.onLearn(st, pid, f, -1);
    const rival = S.peekTie(st, matron, me);
    expect(rival.respect).toBeGreaterThanOrEqual(10);
    expect(rival.trust).toBeLessThan(0);
    expect(rival.affection).toBeLessThan(0);
    const fan = S.peekTie(st, tong, me);
    expect(fan.respect).toBeGreaterThanOrEqual(8);
    expect(fan.trust).toBe(0);
    // The rivalry runs both ways: the Elder of Emerald Hollow is proud too. A Chief without that pride greets a peer.
    for (const humble of [false, true]) {
      const em = S.createVillage(1);
      const bai = id(em, 'Elder Bai Songhe');
      if (humble) em.people[bai].traits = em.people[bai].traits.filter((t) => t !== 'proud');
      const g = S.addFact(em, { verb: 'rose_to_chief', subject: em.playerId, detail: 'Redstone Gorge', afar: true, communal: false, knowers: [em.playerId] });
      S.learnFact(em, bai, g.id, -1);
      S.onLearn(em, bai, g, -1);
      const t = S.peekTie(em, bai, em.playerId);
      expect(t.respect).toBeGreaterThanOrEqual(10);
      if (humble) expect(t.trust).toBeGreaterThan(0);
      else expect(t.trust).toBeLessThan(0);
    }
    // Good to hear, but nobody thanks you for it, and the Forge-Matron does not cheer.
    expect(S.speak(st, me, tong, selfBlock, { private: true }).lead).toBe('crisis_good');
    expect(S.speak(st, me, matron, selfBlock, { private: true }).lead).not.toBe('crisis_good');
  });

  it('tidings: nobody is to blame, moods move, and it is the answer to "Any news?"', () => {
    const st = redstone();
    const me = st.playerId;
    const ma = id(st, 'Old Ma'), matron = id(st, 'Forge-Matron Lei Hongyu'), gu = id(st, 'Gu Tian');
    const before = st.people.map((p) => JSON.stringify(p.ties));
    const moods = [st.people[matron].mood, st.people[gu].mood];
    const f = S.addFact(st, { verb: 'tidings', subject: ma, detail: 'famine has struck Emerald Hollow', valence: -40, weight: 70, afar: true, knowers: [ma] });
    expect(f.communal).toBe(true);
    expect(S.impersonal(f)).toBe(true);
    expect(S.factText(st, f)).toBe('The road brought word that famine has struck Emerald Hollow');
    for (const pid of [matron, gu]) if (S.learnFact(st, pid, f.id, ma)) S.onLearn(st, pid, f, ma);
    // No tie moved: not toward the innkeeper who is its nominal subject, not toward anyone.
    expect(st.people.map((p) => JSON.stringify(p.ties))).toEqual(before);
    // Moods sank, hardest for the one who answers for the town.
    expect(st.people[matron].mood - moods[0]).toBeLessThan(st.people[gu].mood - moods[1]);
    expect(st.people[gu].mood).toBeLessThan(moods[1]);
    const r = S.speak(st, me, matron, newsBlock, { private: true });
    expect(r.lead).toBe('crisis_bad');
    expect(said(r)).toMatch(/famine has struck Emerald Hollow/);
    // The innkeeper says it as news, never as something he did.
    const own = S.speak(st, me, ma, newsBlock, { private: true });
    expect(own.lead).toBe('crisis_bad');
    expect(said(own)).not.toMatch(/\bI brought word\b/);
    // Idle word (no weal or woe in it) is gossip, not a crisis.
    const st2 = redstone();
    const dull = S.addFact(st2, { verb: 'tidings', subject: ma, detail: 'a peddler has a new mule', afar: true, knowers: [ma, matron] });
    expect(dull.valence).toBe(0);
    expect(S.speak(st2, st2.playerId, matron, newsBlock, { private: true }).lead).not.toMatch(/crisis/);
  });

  it('every new verb is speakable in all six voices, in both towns', () => {
    for (const spec of S.SOCIETIES) {
      for (const voice of VOICES) {
        const st = S.createSociety(spec, 3);
        S.positionPeople(st);
        const me = st.playerId;
        const speaker = st.people.find((p) => !p.isPlayer && p.voice === voice && p.role !== 'Chief');
        expect(speaker, `${spec.town} has no ${voice} voice`).toBeDefined();
        const sp = speaker!.id;
        const other = st.people.find((p) => !p.isPlayer && p.id !== sp)!.id;
        const third = st.people.find((p) => !p.isPlayer && p.id !== sp && p.id !== other && p.role !== 'Chief')!.id;
        const cases: [Fact, RegExp][] = [
          [S.addFact(st, { verb: 'exposed', subject: me, object: third, knowers: [me, sp] }), new RegExp(`exposed ${st.people[third].name} before the court`)],
          [S.addFact(st, { verb: 'rose_to_chief', subject: me, detail: spec.town, knowers: [me, sp] }), new RegExp(`rose to Chief of ${spec.town}`)],
          [S.addFact(st, { verb: 'tidings', subject: sp, detail: 'a caravan was ambushed on the road', valence: -35, weight: 60, afar: true, knowers: [sp] }), /brought word that a caravan was ambushed on the road/],
        ];
        for (const [f, re] of cases) {
          // As the first thing out of their mouth...
          const st1 = S.deserialize(S.serialize(st));
          for (const g of st1.facts) if (g.id !== f.id && cases.some(([c]) => c.id === g.id)) g.day = -20;
          const lead = S.speak(st1, me, sp, newsBlock, { private: true });
          expect(lead.lead, `${spec.town} ${voice} ${f.verb}: ${said(lead)}`).toMatch(/crisis|thanks/);
          expect(said(lead), `${spec.town} ${voice} ${f.verb}`).toMatch(re);
          expect(said(lead)).not.toMatch(/\{|\}|undefined|\[|\]/);
          // ...told to a neighbour as gossip...
          const told = S.speak(st, sp, other, { verb: 'tell_about', factId: f.id }, { private: true });
          expect(S.partsText(told.said), `${spec.town} ${voice} ${f.verb}`).toMatch(re);
          expect(S.partsText(told.said)).not.toMatch(/\{|\}|undefined/);
          expect(S.knows(st, other, f.id) || st.people[other].unsure.has(f.id), `${spec.town} ${voice} ${f.verb}: ${told.outcome}`).toBe(true);
          // ...and accounted for when asked how they know.
          const how = S.speak(st, me, sp, { verb: 'ask_about', topic: { t: 'fact', id: f.id } }, { private: true });
          expect(said(how).length, `${spec.town} ${voice} ${f.verb}`).toBeGreaterThan(8);
          if (f.afar) expect(said(how)).toMatch(/carrier off the road/);
        }
      }
    }
  });
});

// ------------------------------------------------------------------ one bridge per settlement

function runTown(b: SocialBridge, minutes: number): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let i = 0; i < minutes; i++) {
    b.sim.tick(1);
    const ev = b.sim.drainEvents();
    for (const e of ev) seen.push(e);
    b.ingest(ev);
    b.sync();
  }
  return seen;
}

describe('bridge: one per settlement', () => {
  it('takes a sim and a society: a spec, a state someone else raised, or a save', () => {
    const w = createWorldSim({ seed: 2 });
    const sim = w.settlement(REDSTONE).sim;
    const bySpec = new SocialBridge(sim, S.REDSTONE_GORGE_SOCIETY);
    const byState = new SocialBridge(w.settlement(REDSTONE).sim, S.createSociety(S.REDSTONE_GORGE_SOCIETY, sim.state.seed));
    const byName = new SocialBridge(sim);
    expect(byState.hash()).toBe(bySpec.hash());
    expect(byName.hash()).toBe(bySpec.hash());
    const again = new SocialBridge(sim, bySpec.serialize());
    expect(again.hash()).toBe(bySpec.hash());
    // Two bridges share nothing: what one town learns the other does not.
    const E = new SocialBridge(w.settlement(EMERALD).sim);
    const n = bySpec.social.facts.length;
    E.monsterSlain('the Stone Guardian', [0, 1, 2]);
    expect(bySpec.social.facts.length).toBe(n);
    expect(E.social).not.toBe(bySpec.social);
  });

  it('a gift does not launder a crime: only the fine closes it', () => {
    const b = new SocialBridge(createWorldSim({ seed: 1 }).settlement(EMERALD).sim);
    const sim = b.sim, st = sim.state;
    const BAKER = 2, LUO = 15;
    runTown(b, 600 - (st.minute % DAY));
    sim.transfer(TREASURY, PLAYER, 80, 'test purse');
    sim.drainEvents();
    b.placeDamaged('bakery', 80, [BAKER, LUO]);
    const open = (): number => b.social.facts.filter((f) => f.subject === 0 && !f.resolved && f.verb === 'blew_up').length;
    expect(open()).toBe(1);
    const heat = st.crime.heat;
    expect(heat).toBeGreaterThan(0);

    const purse = st.player.coin, chest = st.treasury;
    b.say(4, { verb: 'offer', what: 'gift' }, { witnesses: [] });
    const moved = sim.drainEvents();
    b.ingest(moved);
    b.sync();
    // The gift went to the village chest, booked as what it is.
    const toChest = moved.filter((e) => e.type === 'coinMoved' && e.from === PLAYER && e.to === TREASURY);
    expect(toChest.length).toBe(1);
    expect(toChest[0]).toMatchObject({ amount: 5, reason: 'gift' });
    expect(st.player.coin).toBe(purse - 5);
    expect(st.treasury).toBe(chest + 5);
    // ...and the crime is exactly as open as it was.
    expect(open()).toBe(1);
    expect(st.crime.heat).toBe(heat);

    expect(sim.playerPayFine()).toBe(true);
    const paid = sim.drainEvents();
    expect(paid.some((e) => e.type === 'coinMoved' && e.reason === 'fine')).toBe(true);
    b.ingest(paid);
    expect(open()).toBe(0);
    expect(st.crime.heat).toBe(0);
  });

  it('exposing a thief and taking the seat are real facts the town can gossip about', () => {
    const b = new SocialBridge(createWorldSim({ seed: 1 }).settlement(EMERALD).sim);
    const sim = b.sim;
    const WEN = 1, HU = 4, CAPTAIN = 14;
    runTown(b, 540 - (sim.state.minute % DAY));
    const skim = b.social.facts.find((f) => f.verb === 'skims' && f.subject === personOf(WEN))!;
    S.learnFact(b.social, 0, skim.id, personOf(HU));
    S.adjustTie(b.social, personOf(CAPTAIN), 0, { trust: 60, respect: 40 });
    b.say(CAPTAIN, { verb: 'report', factId: skim.id }, { witnesses: [] });
    expect(b.social.facts.some((f) => f.verb === 'exposed')).toBe(false);
    let verdict: SimEvent | undefined;
    for (let i = 0; i < 20 && !verdict; i++) verdict = runTown(b, 30).find((e) => e.type === 'verdict');
    if (!verdict || verdict.type !== 'verdict') throw new Error('no verdict');
    expect(verdict.verdict).toBe('guilty');
    const exposed = b.social.facts.find((f) => f.verb === 'exposed')!;
    expect(S.factText(b.social, exposed)).toBe('You exposed Steward Wen Zhu before the court');
    expect(exposed.subject).toBe(b.social.playerId);
    expect(exposed.object).toBe(personOf(WEN));
    expect(exposed.knowerIds.size).toBeGreaterThanOrEqual(15);
    expect(b.social.chronicle.some((e) => e.card === 'Scandal' && /The Chief's own steward had his hand in the chest/.test(e.text))).toBe(true);

    expect(b.social.facts.some((f) => f.verb === 'rose_to_chief')).toBe(false);
    sim.abdicate(PLAYER, 'the Elder stepped down');
    b.ingest(sim.drainEvents());
    const rose = b.social.facts.find((f) => f.verb === 'rose_to_chief')!;
    expect(S.factText(b.social, rose)).toBe('You rose to Chief of Emerald Hollow');
    expect(rose.knowerIds.size).toBe(b.social.people.length);
    // A villager brings it up unprompted.
    const lines: string[] = [];
    for (let vid = 2; vid < 12; vid++) lines.push(said(b.say(vid, selfBlock, { private: true })));
    expect(lines.some((l) => /exposed Steward Wen Zhu|rose to Chief of Emerald Hollow/.test(l)), lines.join(' | ')).toBe(true);
  });
});

// ------------------------------------------------------------------ the realm

interface Run {
  w: WorldSim;
  wb: WorldBridge;
  /** Realm events, stamped with the minute they were seen. */
  events: { minute: number; e: WorldEvent }[];
  /** Bridge events per town, stamped the same way. */
  town: { minute: number; e: BridgeEvent }[][];
  /** Minute -> what the run noted there. */
  marks: Record<string, number>;
  audits: number;
  w0: number;
  /** Who held Emerald Hollow's seat right after the deeds. */
  seated: number;
}

const ROBBERY = { kind: 'robbery', about: 'player', weight: 4, detail: 'the Red Anvil caravan on the Trade Road' };

function start(seed: number): Run {
  const w = createWorldSim({ seed });
  const wb = new WorldBridge(w);
  return { w, wb, events: [], town: [[], []], marks: {}, audits: 0, w0: w.audit().w0, seated: -9 };
}

function step(r: Run, minutes: number): void {
  for (let i = 0; i < minutes; i++) {
    const ev = r.wb.advance(1);
    const now = r.w.state.minute;
    for (const e of ev) r.events.push({ minute: now, e });
    for (let t = 0; t < 2; t++) for (const e of r.wb.bridge(t).drain()) if (e.type === 'heat' || e.type === 'crimeReport') r.town[t].push({ minute: now, e });
    if (now % DAY === 0) {
      // Midnight: the realm's books, with both societies attached.
      const a = r.w.audit();
      expect(a.balanced, `realm audit, day ${dayOf(now)}`).toBe(true);
      expect(a.coinDrift).toBe(0);
      expect(a.negative).toBe(false);
      expect(a.w0, 'no coin was founded or minted').toBe(r.w0);
      for (let t = 0; t < 2; t++) {
        const b = r.wb.bridge(t), st = b.sim.state;
        b.suggestions(0); // any social call mirrors first
        expect(b.social.people[0].coin).toBe(st.player.coin);
        for (let v = 0; v < st.villagers.length; v++) expect(b.social.people[v + 1].coin, st.villagers[v].name).toBe(st.villagers[v].coin);
      }
      r.audits++;
    }
  }
}

/** The scripted 64 days every realm test reads from. */
function scripted(seed: number, days = 64, upTo = 99): Run {
  const r = start(seed);
  const E = r.wb.bridge(EMERALD);
  step(r, 9 * DAY + 600);
  r.marks.before = r.w.state.minute;
  if (upTo < 1) return r;
  // Day 10, mid-morning, Emerald Hollow: a great deed, a blow struck in front of a crowd, and a seat taken.
  const guards = E.sim.state.villagers.filter((v) => v.role === 'guard').map((v) => v.id);
  E.monsterSlain('the Stone Guardian', guards);
  E.assault(3, [2, 4, 5, 6, 15]);
  E.sim.abdicate(PLAYER, 'the Elder stepped down');
  r.seated = E.sim.state.office.holder;
  // ...and, the same hour, word that they robbed Redstone's own cart on the road (the realm posts this itself).
  r.w.postNews(EMERALD, ROBBERY);
  r.marks.deeds = r.w.state.minute;
  step(r, DAY);
  // The same story again, from a second mouth, and a famine and an oddity out of Redstone.
  r.w.postNews(EMERALD, ROBBERY);
  r.w.postNews(REDSTONE, { kind: 'famine', about: 'Redstone Gorge', weight: 5 });
  r.w.postNews(REDSTONE, { kind: 'eclipse', about: 'the sky', weight: 3, detail: 'the sun went dark over the gorge at noon' });
  r.marks.second = r.w.state.minute;
  step(r, 9 * DAY);
  // Day 20: the player walks to Redstone Gorge.
  r.marks.walk = r.w.state.minute;
  r.w.setPlayerPos(600, 180);
  step(r, (days - 19) * DAY - 600);
  return r;
}

let shared: Run | null = null;
let sharedMs = 0;
/** The shared run as it stood when it finished, before any test poked at it. */
let sharedHash = '', sharedChronicle = '';
function realm(): Run {
  if (!shared) {
    const t0 = performance.now();
    shared = scripted(1);
    sharedMs = performance.now() - t0;
    sharedHash = shared.wb.hash();
    sharedChronicle = shared.wb.chronicleText(1);
  }
  return shared;
}

const afar = (st: SocialState, re: RegExp): Fact | undefined => st.facts.find((f) => f.afar === true && re.test(S.factText(st, f)));
const arrivals = (r: Run, at: number, kind: string): { minute: number; e: Extract<WorldEvent, { type: 'newsArrived' }> }[] =>
  r.events.filter((x) => x.e.type === 'newsArrived' && x.e.at === at && x.e.item.kind === kind) as { minute: number; e: Extract<WorldEvent, { type: 'newsArrived' }> }[];

describe('world bridge: two towns, one realm', () => {
  it('runs 64 days with both societies alive and the realm books balanced every midnight', () => {
    const r = realm();
    expect(r.w.state.minute).toBe(r.w.settlement(EMERALD).sim.config.startMinute + 64 * DAY);
    expect(r.audits).toBe(64);
    for (const t of [EMERALD, REDSTONE]) {
      const b = r.wb.bridge(t), soc = r.wb.society(t);
      expect(soc).toBe(b.social);
      expect(soc.day).toBe(65);
      expect(soc.stats.conversations, b.town).toBeGreaterThan(600);
      expect(b.stats.turnsTaken, b.town).toBeGreaterThan(64 * 15);
      assertHealthy(soc);
      for (const e of soc.chronicle) expect(e.text).not.toMatch(/NaN|undefined|Infinity|\[object/);
      // The economy under it still works.
      expect(b.sim.state.stats.starvingMinutes, b.town).toBeLessThan(3000);
    }
    expect(r.wb.count).toBe(2);
    expect(r.w.state.stats.trips).toBeGreaterThan(60);
    expect(r.wb.stats.posted).toBeGreaterThan(8);
    expect(r.wb.stats.delivered).toBeGreaterThan(8);
    // The bridges moved coin only inside their own town, through the sim: the world ledger never noticed them.
    const a = r.w.audit();
    expect(a.coin.net + a.coin.purses + a.coin.escrow + a.coin.stashes).toBe(0);
  });

  it('a deed done in Emerald Hollow on day 10 reaches the Ember Kettle Inn by carrier, and not before', () => {
    const r = realm();
    const R = r.wb.society(REDSTONE);
    const road = r.w.state.roads[0];
    const classes = r.w.state.trade.classes;
    const came = arrivals(r, REDSTONE, 'slew');
    expect(came.length).toBe(1);
    const { minute, e } = came[0];
    expect(e.item).toMatchObject({ origin: EMERALD, about: 'player', detail: 'the Stone Guardian at Emerald Hollow' });
    // No sooner than whoever carried it could have covered the road after the deed...
    const leg = Math.floor(road.length / classes[e.carrierKind].speed);
    expect(leg).toBeGreaterThan(100);
    expect(minute - r.marks.deeds).toBeGreaterThanOrEqual(leg);
    // ...and while it was still news: inside four days (the plan: done on day 10, known there by day 14).
    expect(minute - r.marks.deeds).toBeLessThanOrEqual(4 * DAY);
    expect(e.item.day).toBeGreaterThanOrEqual(10); // posted when the next carrier loaded
    expect(e.item.day).toBeLessThanOrEqual(dayOf(minute));
    const f = afar(R, /slew the Stone Guardian at Emerald Hollow/)!;
    expect(f).toBeDefined();
    expect(f.verb).toBe('slew');
    expect(f.subject).toBe(R.playerId);
    expect(f.day).toBe(dayOf(minute));
    expect(f.day).toBeLessThanOrEqual(14);
    expect(S.factText(R, f)).toBe('You slew the Stone Guardian at Emerald Hollow');
    // The innkeeper had it from the carrier; from there it was the town's own gossip.
    expect(f.knowerIds.has(id(R, 'Old Ma'))).toBe(true);
    expect(f.knowerIds.size).toBeGreaterThanOrEqual(4);
    const news = R.chronicle.find((c) => c.card === 'News' && /slew the Stone Guardian/.test(c.text))!;
    expect(news.text).toMatch(/brought word to Old Ma: You slew the Stone Guardian at Emerald Hollow\.$/);
    expect(news.day).toBe(dayOf(minute));
    expect(R.chronicle.some((c) => c.card === 'GossipFact' && c.day >= news.day)).toBe(true);
    // Your fame precedes you: people who have never seen you think well of you for it.
    const knowers = [...f.knowerIds].filter((p) => p !== R.playerId && S.believes(R, p, f.id));
    expect(knowers.some((p) => S.peekTie(R, p, R.playerId).respect > 0)).toBe(true);
  });

  it('before the carrier came, Redstone Gorge had never heard of the player', () => {
    const fresh = scripted(1, 20, 0);
    const R = fresh.wb.society(REDSTONE), me = R.playerId;
    expect(fresh.wb.playerTown).toBe(EMERALD);
    expect(fresh.wb.bridge(REDSTONE).playerHere).toBe(false);
    expect(fresh.wb.bridge(EMERALD).playerHere).toBe(true);
    expect(fresh.wb.here).toBe(fresh.wb.bridge(EMERALD));
    expect(R.facts.filter((f) => f.subject === me).length).toBe(0);
    for (const p of R.people) {
      if (p.isPlayer) continue;
      const t = S.peekTie(R, p.id, me);
      expect(t.trust === 0 && t.respect === 0 && t.affection === 0 && t.fear === 0, p.name).toBe(true);
      expect(p.at).not.toBe(R.people[me].at);
    }
    expect(fresh.wb.bridge(REDSTONE).sim.state.crime.heat).toBe(0);
    // Nobody approached someone who was not there.
    expect(R.chronicle.some((c) => c.targetId === me || (c.actorId === me && c.card !== 'Realm'))).toBe(false);
    // The same run to the same minute is the shared run's past: nothing here depends on what comes later.
    const twin = scripted(1, 20, 0);
    expect(twin.wb.hash()).toBe(fresh.wb.hash());
  });

  it('a crime in one town is a known crime in the other only once the news arrives: then the watch reacts', () => {
    const r = realm();
    const R = r.wb.society(REDSTONE), me = R.playerId;
    const assault = arrivals(r, REDSTONE, 'assaulted');
    const robbery = arrivals(r, REDSTONE, 'robbery');
    expect(assault.length).toBe(1);
    expect(robbery.length).toBe(2);
    const first = Math.min(assault[0].minute, robbery[0].minute);
    expect(first).toBeGreaterThan(r.marks.deeds);
    // Emerald Hollow's watch acted on the day; Redstone's knew nothing until a carrier came in.
    const heatE = r.town[EMERALD].filter((x) => x.e.type === 'heat');
    const heatR = r.town[REDSTONE].filter((x) => x.e.type === 'heat');
    expect(heatE.length).toBeGreaterThanOrEqual(1);
    expect(heatE[0].minute).toBeLessThan(first);
    expect(heatR.length).toBeGreaterThanOrEqual(1);
    for (const h of heatR) expect(h.minute).toBeGreaterThanOrEqual(first);
    expect(heatR[0].minute - first).toBeLessThanOrEqual(2 * DAY);
    const reports = r.town[REDSTONE].filter((x) => x.e.type === 'crimeReport' && x.e.suspect === PLAYER);
    expect(reports.length).toBeGreaterThanOrEqual(1);
    for (const rep of reports) {
      expect(rep.minute).toBeGreaterThanOrEqual(first);
      // The existing justice hook: heat for the player, never a court case of Redstone's own.
      if (rep.e.type === 'crimeReport') expect(rep.e.caseId).toBe(-1);
    }

    const robbed = afar(R, /robbed the Red Anvil caravan on the Trade Road/)!;
    expect(robbed.verb).toBe('stole_from');
    expect(robbed.subject).toBe(me);
    expect(robbed.object).toBeNull();
    expect(S.isCrime(robbed)).toBe(true);
    expect(S.factText(R, robbed)).toBe('You robbed the Red Anvil caravan on the Trade Road');
    const struck = afar(R, /attacked Tie Dachui of Emerald Hollow/)!;
    expect(struck.verb).toBe('assaulted');
    expect(S.isCrime(struck)).toBe(true);
    // The guards know, and they do not think well of it.
    const guards = R.people.filter((p) => p.isGuard);
    expect(guards.some((g) => g.knownFacts.has(robbed.id) || g.knownFacts.has(struck.id))).toBe(true);
    expect(guards.some((g) => S.peekTie(R, g.id, me).trust < 0)).toBe(true);
    // In Emerald Hollow the assault is its own fact, with its own ids: the victim is a person there, a name here.
    const E = r.wb.society(EMERALD);
    const local = E.facts.find((f) => f.verb === 'assaulted' && f.subject === E.playerId)!;
    expect(local.afar).toBeUndefined();
    expect(E.people[local.object!].name).toBe('Tie Dachui');
    expect(struck.detail).toBe('Tie Dachui of Emerald Hollow');
  });

  it('the same story from a second carrier adds support, never a second fact', () => {
    const r = realm();
    const R = r.wb.society(REDSTONE);
    const robbery = arrivals(r, REDSTONE, 'robbery');
    expect(robbery[0].e.item.id).not.toBe(robbery[1].e.item.id);
    expect(robbery[1].minute).toBeGreaterThan(robbery[0].minute);
    expect(R.facts.filter((f) => /robbed the Red Anvil caravan/.test(S.factText(R, f))).length).toBe(1);
    expect(r.wb.stats.supported).toBeGreaterThanOrEqual(1);
    expect(r.wb.stats.minted + r.wb.stats.supported).toBe(r.wb.stats.delivered);
    const again = R.chronicle.filter((c) => c.card === 'News' && /brought the same word again: You robbed the Red Anvil caravan/.test(c.text));
    expect(again.length).toBe(1);
    // Asked directly, the bridge is idempotent too.
    const b = r.wb.bridge(REDSTONE);
    const n = R.facts.length;
    const t = { key: 'test:feast', verb: 'tidings' as const, aboutPlayer: false, detail: 'there is a feast at Emerald Hollow, and food to spare', valence: 40, weight: 60, carrier: 'A courier from Emerald Hollow' };
    const one = b.hearTidings(t);
    const two = b.hearTidings(t);
    const three = b.hearTidings(t);
    expect(one.fresh).toBe(true);
    expect(two.fresh).toBe(false);
    expect(three.fresh).toBe(false);
    expect(two.factId).toBe(one.factId);
    expect(three.factId).toBe(one.factId);
    expect(R.facts.length).toBe(n + 1);
    expect(b.heardFact('test:feast')!.id).toBe(one.factId);
  });

  it('famine, and news nobody has a name for, arrive as tidings: crisis talk, no blame', () => {
    const r = realm();
    const E = r.wb.society(EMERALD);
    const famine = afar(E, /famine has struck Redstone Gorge/)!;
    expect(famine.verb).toBe('tidings');
    expect(famine.valence).toBeLessThan(0);
    expect(E.people[famine.subject].name).toBe('Madam Hu');
    expect(S.factText(E, famine)).toBe('The road brought word that famine has struck Redstone Gorge');
    const odd = afar(E, /the sun went dark over the gorge at noon/)!;
    expect(odd.verb).toBe('tidings');
    expect(odd.valence).toBe(0);
    expect(famine.knowerIds.size).toBeGreaterThanOrEqual(4);
    // Nobody held it against the innkeeper who passed it on.
    expect(E.chronicle.some((c) => c.card === 'News' && /brought word to Madam Hu: The road brought word that famine has struck Redstone Gorge\.$/.test(c.text))).toBe(true);
    // Ordinary life crossed too, as hearsay about people who are only names here.
    const hearsay = E.facts.filter((f) => f.afar && f.verb === 'tidings' && /over in Redstone Gorge$/.test(f.detail ?? ''));
    expect(hearsay.length).toBeGreaterThanOrEqual(2);
    const back = r.wb.society(REDSTONE).facts.filter((f) => f.afar && f.verb === 'tidings' && /over in Emerald Hollow$/.test(f.detail ?? ''));
    expect(back.length).toBeGreaterThanOrEqual(2);
    // Word that came by road is never sent back down it.
    for (const x of r.events) if (x.e.type === 'newsArrived') expect(x.e.item.detail).not.toMatch(/brought word/);
  });

  it('no id of one society ever appears in the other: foreign people are names in the text', () => {
    const r = realm();
    const E = r.wb.society(EMERALD), R = r.wb.society(REDSTONE);
    assertSelfContained(E, 'Emerald Hollow');
    assertSelfContained(R, 'Redstone Gorge');
    const namesE = E.people.filter((p) => !p.isPlayer).map((p) => p.name), namesR = R.people.filter((p) => !p.isPlayer).map((p) => p.name);
    for (const n of namesE) expect(namesR).not.toContain(n);
    for (const [soc, foreign] of [[E, namesR], [R, namesE]] as [SocialState, string[]][]) {
      let named = 0;
      for (const f of soc.facts) {
        if (!f.afar) continue;
        // A carried fact points at nobody but the teller or the player, and at no place.
        expect(f.object).toBeNull();
        expect(f.place).toBeNull();
        expect(f.subject === soc.playerId || !soc.people[f.subject].isPlayer).toBe(true);
        if (foreign.some((n) => (f.detail ?? '').includes(n))) named++;
      }
      expect(named).toBeGreaterThanOrEqual(1);
      // Nobody in this town is tied to, or remembers, a person of the other.
      for (const p of soc.people) for (const m of p.memories) expect(m.aboutId).toBeLessThan(soc.people.length);
    }
    // Facts are counted separately: the two states were never one list.
    expect(E.facts.some((f) => R.facts.some((g) => g === f))).toBe(false);
  });

  it('the player is one person with two reputations, and stands in one town at a time', () => {
    const r = realm();
    const E = r.wb.bridge(EMERALD), R = r.wb.bridge(REDSTONE);
    const crossing = r.events.filter((x) => x.e.type === 'playerJurisdiction');
    expect(crossing.length).toBe(1);
    expect(crossing[0].e).toMatchObject({ from: EMERALD, to: REDSTONE });
    expect(crossing[0].minute).toBe(r.marks.walk + 1);
    expect(r.wb.playerTown).toBe(REDSTONE);
    expect(r.wb.here).toBe(R);
    expect(R.playerHere).toBe(true);
    expect(E.playerHere).toBe(false);
    expect(E.social.playerAway).toBe(true);
    expect(R.social.playerAway).toBeUndefined();
    expect(E.social.people[0].at).toBe('afar');
    expect(R.social.places.some((p) => p.id === R.social.people[0].at)).toBe(true);
    // Chief in one town, a stranger with a record in the other.
    expect(r.seated).toBe(PLAYER);
    expect(R.sim.state.office.holder).not.toBe(PLAYER);
    expect(R.social.people[0].status).toBe(75);
    expect(E.support().rows.length).toBe(17);
    expect(R.support().rows.length).toBe(16);
    const rose = afar(R.social, /rose to Chief of Emerald Hollow/)!;
    expect(rose.verb).toBe('rose_to_chief');
    const matron = id(R.social, 'Forge-Matron Lei Hongyu');
    if (rose.knowerIds.has(matron)) expect(S.peekTie(R.social, matron, 0).trust).toBeLessThan(0);
    // What Emerald Hollow thinks of its Chief did not travel: Redstone's ties are its own.
    const tiesE = E.social.people.slice(1).map((p) => S.peekTie(E.social, p.id, 0).respect);
    const tiesR = R.social.people.slice(1).map((p) => S.peekTie(R.social, p.id, 0).respect);
    expect(tiesE).not.toEqual(tiesR.concat([0]).slice(0, tiesE.length));
    // Nobody in Emerald Hollow went looking for someone who had left.
    const leftDay = dayOf(r.marks.walk);
    expect(E.social.chronicle.some((c) => c.day > leftDay && c.targetId === 0 && c.card !== 'Arrest')).toBe(false);
    // Both chronicles say so, each from its own side.
    expect(E.social.chronicle.some((c) => c.card === 'Realm' && c.text === 'You left Emerald Hollow for Redstone Gorge.')).toBe(true);
    expect(R.social.chronicle.some((c) => c.card === 'Realm' && c.text === 'You crossed into the jurisdiction of Redstone Gorge.')).toBe(true);
    // A rumor about a Chief colours how the other town sees the Chief's town.
    const nudges = r.wb.drainRegard();
    expect(nudges.length).toBeGreaterThanOrEqual(1);
    for (const n of nudges) expect(n).toMatchObject({ of: REDSTONE, toward: EMERALD });
    expect(nudges.some((n) => n.delta < 0)).toBe(true);
    expect(r.wb.drainRegard()).toEqual([]);
  });

  it('realm events are written into both chronicles, each in its own words', () => {
    const r = realm();
    const E = r.wb.society(EMERALD), R = r.wb.society(REDSTONE);
    const realmE = E.chronicle.filter((c) => c.card === 'Realm').map((c) => c.text);
    const realmR = R.chronicle.filter((c) => c.card === 'Realm').map((c) => c.text);
    expect(realmE.some((t) => t === 'The Green Banner caravan left by the South Gate for Redstone Gorge.')).toBe(true);
    expect(realmR.some((t) => t === 'The Green Banner caravan came in by the West Gate from Emerald Hollow.')).toBe(true);
    expect(realmR.some((t) => t === 'The Red Anvil caravan left by the West Gate for Emerald Hollow.')).toBe(true);
    expect(realmE.some((t) => t === 'The Red Anvil caravan came in by the South Gate from Redstone Gorge.')).toBe(true);
    expect(realmE.some((t) => /^Old Pan the Peddler came in by the South Gate\.$/.test(t))).toBe(true);
    for (const t of realmE) expect(t).not.toMatch(/West Gate|Anvil Square|Red Anvil Hall/);
    for (const t of realmR) expect(t).not.toMatch(/South Gate|Central Plaza|Jade Cloud/);
    // The combined feed is both chronicles in order, each line under its town.
    const feed = r.wb.chronicleFeed(60);
    expect(feed.length).toBe(E.chronicle.filter((c) => c.day >= 60).length + R.chronicle.filter((c) => c.day >= 60).length);
    for (let i = 1; i < feed.length; i++) expect(feed[i].entry.day).toBeGreaterThanOrEqual(feed[i - 1].entry.day);
    expect(new Set(feed.map((x) => x.town))).toEqual(new Set(['Emerald Hollow', 'Redstone Gorge']));
    expect(r.wb.chronicleText(64).split('\n')[0]).toMatch(/^(Emerald Hollow|Redstone Gorge): \[Day 64/);
    expect(r.wb.feed().length).toBeGreaterThan(100);

    // Famine, feast, ambush and a change of tariff are the realm's to announce; the bridge words them for each town.
    const w = createWorldSim({ seed: 6 });
    const wb = new WorldBridge(w);
    wb.advance(30);
    const camp = w.state.camps[0];
    const cart = w.state.caravans.find((c) => c.kind === 'cart' && c.home === REDSTONE)!;
    const events: WorldEvent[] = [
      { type: 'macroStarted', id: 1, kind: 'famine', settlement: REDSTONE, endDay: 9 },
      { type: 'macroEnded', id: 1, kind: 'famine', settlement: REDSTONE },
      { type: 'macroStarted', id: 2, kind: 'feast', settlement: EMERALD, endDay: 9 },
      { type: 'relationChanged', a: EMERALD, b: REDSTONE, regard: -40, stance: 'feud', tariff: 30, embargoUntil: 0, reason: 'test' },
      { type: 'relationChanged', a: EMERALD, b: REDSTONE, regard: -41, stance: 'feud', tariff: 30, embargoUntil: 0, reason: 'a trade' },
    ];
    if (camp) events.push({ type: 'ambushEnded', id: 1, camp: camp.id, caravan: cart.id, robbed: true, coin: 12, goods: { ...w.state.player.pack }, live: false });
    wb.ingestWorld(events);
    const lines = (t: number): string[] => wb.society(t).chronicle.filter((c) => c.card === 'Realm').map((c) => c.text);
    expect(lines(REDSTONE)).toContain('Famine has come to Redstone Gorge.');
    expect(lines(EMERALD)).toContain('Famine has struck Redstone Gorge, down the Trade Road.');
    expect(lines(EMERALD)).toContain('The famine in Redstone Gorge is over.');
    expect(lines(EMERALD)).toContain('A feast has begun in Emerald Hollow.');
    expect(lines(REDSTONE)).toContain('Emerald Hollow, down the Trade Road, is feasting.');
    expect(lines(EMERALD)).toContain('Our standing with Redstone Gorge is now feud: 30% of every sale is taken at the gate.');
    expect(lines(REDSTONE)).toContain('Our standing with Emerald Hollow is now feud: 30% of every sale is taken at the gate.');
    // Regard drifting with a trade is not a line.
    expect(lines(EMERALD).filter((t) => /Our standing/.test(t)).length).toBe(1);
    if (camp) for (const t of [EMERALD, REDSTONE]) expect(lines(t).some((x) => /^The Red Anvil caravan was ambushed on the Trade Road by .+ and robbed of 12 coin\.$/.test(x)), lines(t).join(' | ')).toBe(true);
    for (const t of [EMERALD, REDSTONE]) for (const x of lines(t)) expect(x).not.toMatch(/undefined|NaN/);
  });

  it('a courier sent with the news outruns the cart', () => {
    const w = createWorldSim({ seed: 4 });
    const wb = new WorldBridge(w);
    wb.advance(2 * DAY + 400);
    const E = wb.bridge(EMERALD);
    E.monsterSlain('the Stone Guardian', E.sim.state.villagers.filter((v) => v.role === 'guard').map((v) => v.id));
    const sent = w.state.minute;
    const rider = wb.sendCourier(EMERALD, REDSTONE);
    expect(rider).toBeGreaterThanOrEqual(0);
    let arrived = -1, by = '';
    for (let i = 0; i < DAY && arrived < 0; i++) {
      for (const e of wb.advance(1)) if (e.type === 'newsArrived' && e.at === REDSTONE && e.item.kind === 'slew') { arrived = w.state.minute; by = e.carrierKind; }
    }
    const road = w.state.roads[0], classes = w.state.trade.classes;
    expect(by).toBe('courier');
    expect(arrived - sent).toBeGreaterThanOrEqual(Math.floor(road.length / classes.courier.speed));
    expect(arrived - sent).toBeLessThan(Math.floor(road.length / classes.cart.speed));
    const R = wb.society(REDSTONE);
    expect(R.chronicle.some((c) => c.card === 'News' && /^A courier from Emerald Hollow brought word to Old Ma: You slew the Stone Guardian at Emerald Hollow\.$/.test(c.text))).toBe(true);
    expect(w.audit().balanced).toBe(true);
  });

  it('is deterministic, resumes from a save, and does not care who drains the towns', () => {
    realm();
    const again = scripted(1);
    expect(again.wb.hash()).toBe(sharedHash);
    expect(again.wb.chronicleText(1)).toBe(sharedChronicle);
    const other = scripted(2, 22);
    const same = scripted(2, 22);
    expect(other.wb.hash()).toBe(same.wb.hash());
    expect(other.wb.hash()).not.toBe(scripted(1, 22).wb.hash());

    // Save at day 22, resume, and both futures agree.
    const savedWorld = other.w.serialize(), savedBridge = JSON.stringify(other.wb.serialize());
    const w2 = restoreWorldSim(savedWorld);
    const wb2 = new WorldBridge(w2, { saved: JSON.parse(savedBridge) });
    expect(wb2.hash()).toBe(other.wb.hash());
    expect(wb2.playerTown).toBe(REDSTONE);
    other.wb.advance(5 * DAY);
    wb2.advance(5 * DAY);
    expect(wb2.hash()).toBe(other.wb.hash());
    expect(wb2.chronicleText(20)).toBe(other.wb.chronicleText(20));

    // The 3D game drains the embodied town's events itself and hands them over.
    const a = new WorldBridge(createWorldSim({ seed: 5 }));
    const wB = createWorldSim({ seed: 5 });
    const b = new WorldBridge(wB);
    a.advance(4 * DAY);
    for (let i = 0; i < 4 * DAY; i++) {
      wB.tick(1);
      const realmEvents = wB.drainEvents();
      b.ingestTown(EMERALD, wB.settlement(EMERALD).sim.drainEvents());
      b.sync([EMERALD]);
      b.ingestWorld(realmEvents);
    }
    expect(b.hash()).toBe(a.hash());
  });

  it('assumes no number of towns: one alone, and a third with no society written for it', () => {
    const alone = createWorldSim({ seed: 4, spec: { size: { ...createWorldSim({ seed: 4 }).state.size }, settlements: [redstoneGorgeSpec()], roads: [] } });
    const one = new WorldBridge(alone);
    expect(one.count).toBe(1);
    expect(one.bridge(0).town).toBe('Redstone Gorge');
    one.advance(3 * DAY);
    expect(one.stats.posted).toBe(0);
    expect(one.society(0).stats.conversations).toBeGreaterThan(30);
    expect(alone.audit().balanced).toBe(true);

    const w = createWorldSim({ seed: 4 });
    const wb = new WorldBridge(w);
    wb.advance(DAY);
    const spec = redstoneGorgeSpec();
    w.foundSettlement({ ...spec, name: 'Third Ford' });
    wb.advance(DAY);
    expect(wb.count).toBe(3);
    expect(wb.has(2)).toBe(false);
    expect(() => wb.bridge(2)).toThrow(/no society/);
    expect(wb.has(EMERALD) && wb.has(REDSTONE)).toBe(true);
    // A caller can supply one.
    const w3 = createWorldSim({ seed: 4 });
    w3.foundSettlement({ ...spec, name: 'Third Ford' });
    const wb3 = new WorldBridge(w3, { society: (town) => S.societyOf(town) ?? { ...S.REDSTONE_GORGE_SOCIETY, town } });
    expect(wb3.has(2)).toBe(true);
    expect(wb3.bridge(2).town).toBe('Third Ford');
    expect(wb3.bridge(2).playerHere).toBe(false);
    wb3.advance(DAY);
    expect(w3.audit().balanced).toBe(true);
  });

  it('the whole 64-day, two-society realm runs inside its time budget', () => {
    realm();
    // Measured at ~1.3 s on the build machine (two full village sims, two societies and the realm,
    // 92,160 one-minute ticks). 15 s leaves room for a slow CI box and still catches an O(n^2) slip.
    expect(sharedMs).toBeGreaterThan(0);
    expect(sharedMs).toBeLessThan(15_000);
  });
});
