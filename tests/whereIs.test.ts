/**
 * "Where is X?" is answered honestly (M2 plan, section 9.2; src/social/whereabouts.ts).
 *
 *  - The Elder Bai case: asked in Jade Cloud Pavilion while he is out, nobody says "check Jade
 *    Cloud Pavilion".
 *  - Over thirty days of both towns: no answer names the place the speaker is standing in unless
 *    the person is there; "I saw them leave" comes only from someone who did, that day, and it
 *    still leads to them; every answer is a sentence in the speaker's own voice.
 *  - The same seed gives the same answers.
 */
import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { SocialState, Where } from '../src/social/index';
import { DAY, nodePlace } from '../src/sim';
import type { Villager } from '../src/sim';
import { createWorldSim } from '../src/sim/world';
import { SocialBridge, WorldBridge } from '../src/bridge';
import { WHERE_LINES } from '../src/social/stanceLines';

const VOICES = ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const;
const id = (st: SocialState, name: string): number => st.people.find((p) => p.name === name)!.id;
const placeName = (st: SocialState, pid: string): string => st.places.find((p) => p.id === pid)!.name;
const where = (st: SocialState, speaker: number, about: number, salt = 7): string => S.partsText(S.voiceWhere(st, speaker, about, salt));
const h = (s: string, x = 2166136261): number => {
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
};

describe('where is Elder Bai?', () => {
  const setup = (): { st: SocialState; bai: number; wen: number; mai: number } => {
    const st = S.createVillage(1);
    const bai = id(st, 'Elder Bai Songhe'), wen = id(st, 'Steward Wen Zhu'), mai = id(st, 'Auntie Mai Xiang');
    // Noon in Jade Cloud Pavilion: the Steward and the wanderer are in it, the Elder is not.
    for (const p of st.people) { p.at = p.work; p.group = 50 + p.id; }
    st.people[wen].at = 'hall';
    st.people[st.playerId].at = 'hall';
    st.people[bai].at = 'inn';
    return { st, bai, wen, mai };
  };

  it('asked in Jade Cloud Pavilion while he is out, nobody sends you to Jade Cloud Pavilion', () => {
    for (const phase of ['day', 'evening'] as const) {
      for (const voice of VOICES) {
        const { st, bai, wen } = setup();
        st.phase = phase;
        st.people[wen].voice = voice;
        expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'absent_here', tryPlace: null }); // he lives and works there
        const line = where(st, wen, bai);
        expect(line, `${voice}, ${phase}`).not.toContain('Jade Cloud Pavilion');
        expect(line, `${voice}, ${phase}`).toContain('Elder Bai');
        // Through the talk panel's own door, too.
        const r = S.speak(st, st.playerId, wen, { verb: 'ask_about', topic: { t: 'person', id: bai, aspect: 'where' } });
        expect(S.partsText(r.parts)).not.toContain('Jade Cloud Pavilion');
      }
    }
  });

  it('whoever watched him go says where he said he was going, and nobody else does', () => {
    const { st, bai, wen, mai } = setup();
    st.people[bai].at = 'hall';
    S.applyWorldEvent(st, { type: 'moved', personId: bai, place: 'inn', said: 'inn' });
    expect(st.sightings[bai]).toMatchObject({ left: 'hall', said: 'inn', day: st.day });
    expect(st.sightings[bai].witnesses).toContain(wen);
    expect(st.sightings[bai].witnesses).not.toContain(mai);
    expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'saw_leave', said: 'inn' });
    for (const voice of VOICES) {
      st.people[wen].voice = voice;
      const line = where(st, wen, bai);
      expect(line, voice).toContain('Drunken Crane Inn');
      expect(line, voice).not.toContain('Jade Cloud Pavilion');
    }
    // Auntie Mai was at her oven: she can only give his habits, and by day that is his work.
    expect(S.whereKnowledge(st, mai, bai)).toEqual({ k: 'routine', now: 'hall', later: null });
    expect(where(st, mai, bai)).toContain('Jade Cloud Pavilion');

    // He said nothing on the way out: the witness says so rather than guess.
    const b = setup();
    b.st.people[b.bai].at = 'hall';
    S.applyWorldEvent(b.st, { type: 'moved', personId: b.bai, place: 'inn' });
    expect(S.whereKnowledge(b.st, b.wen, b.bai)).toEqual({ k: 'saw_leave', said: null });
    expect(where(b.st, b.wen, b.bai)).not.toMatch(/Inn|Pavilion/);
  });

  it('what was seen stops being said once it no longer leads to him', () => {
    const { st, bai, wen } = setup();
    st.people[bai].at = 'hall';
    S.applyWorldEvent(st, { type: 'moved', personId: bai, place: 'inn', said: 'inn' });
    // He went on somewhere else unseen (no host told the engine): "bound for the inn" would be wrong now.
    st.people[bai].at = 'bakery';
    expect(S.whereKnowledge(st, wen, bai).k).toBe('absent_here');
    // He came back, and the Steward has gone to the forge: the Steward saw nothing that helps.
    st.people[bai].at = 'hall';
    st.people[wen].at = 'forge';
    expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'routine', now: 'hall', later: null });
    // The next day it is old news.
    st.people[bai].at = 'inn';
    st.people[wen].at = 'hall';
    expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'saw_leave', said: 'inn' });
    st.day++;
    expect(S.whereKnowledge(st, wen, bai).k).toBe('absent_here');
    // Said he was coming to where the speaker now stands, and is not there: the speaker does not name it.
    const c = setup();
    c.st.people[c.bai].at = 'hall';
    S.applyWorldEvent(c.st, { type: 'moved', personId: c.bai, place: 'scripture', said: 'inn' });
    c.st.people[c.wen].at = 'inn';
    expect(S.placesNamed(S.whereKnowledge(c.st, c.wen, c.bai))).not.toContain('inn');
  });

  it('"here" is said for the room or for the open air, whichever it is', () => {
    const { st, bai, wen } = setup();
    st.people[bai].at = 'hall';
    st.people[bai].group = st.people[wen].group;
    expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'here', near: true });
    st.people[bai].group = 99;
    expect(S.whereKnowledge(st, wen, bai)).toEqual({ k: 'here', near: false });
    const indoors = /roof|room|wall|door/i, outdoors = /open|sky|plain (view|sight)/i;
    for (const voice of VOICES) {
      st.people[wen].voice = voice;
      st.people[bai].at = st.people[wen].at = 'hall';
      expect(where(st, wen, bai), voice).not.toMatch(outdoors);
      st.people[bai].at = st.people[wen].at = 'farm'; // the Wheat Fields
      expect(where(st, wen, bai), voice).toMatch(outdoors);
      expect(where(st, wen, bai), voice).not.toMatch(indoors);
    }
    // The rows themselves: nothing a square has and a field lacks (a well, an anvil), and no roof out of doors.
    for (const voice of VOICES) {
      for (const line of WHERE_LINES.here_out[voice]) expect(line).not.toMatch(/roof|room|wall|door|well|anvil|board|gate|street|square/i);
      for (const line of WHERE_LINES.here_in[voice]) expect(line).not.toMatch(/sky|open|street|square|sun|lantern/i);
    }
  });

  it('a routine is given in the order of the hour', () => {
    const { st, mai } = setup();
    const lin = id(st, 'Lin Fu'); // works in the wood, sleeps at the lodge
    expect(S.whereKnowledge(st, mai, lin)).toEqual({ k: 'routine', now: 'woods', later: 'lodge' });
    st.people[lin].at = 'inn';
    const byDay = where(st, mai, lin);
    expect(byDay.indexOf('Whispering Pine Wood')).toBeGreaterThanOrEqual(0);
    expect(byDay.indexOf('Whispering Pine Wood')).toBeLessThan(byDay.indexOf("Woodcutters' Lodge"));
    st.phase = 'evening';
    expect(S.whereKnowledge(st, mai, lin)).toEqual({ k: 'routine', now: 'lodge', later: 'woods' });
    for (const voice of VOICES) {
      st.people[mai].voice = voice;
      const atNight = where(st, mai, lin);
      expect(atNight.indexOf("Woodcutters' Lodge"), voice).toBeGreaterThanOrEqual(0);
      expect(atNight.indexOf("Woodcutters' Lodge"), voice).toBeLessThan(atNight.indexOf('Whispering Pine Wood'));
    }
    // Asked at his lodge by day: his work is named and the lodge is not.
    st.phase = 'day';
    st.people[mai].at = 'lodge';
    expect(S.whereKnowledge(st, mai, lin)).toEqual({ k: 'routine', now: 'woods', later: null });
    expect(where(st, mai, lin)).not.toContain("Woodcutters' Lodge");
    // Asked in the wood by day: he ought to be here; try the lodge.
    st.people[mai].at = 'woods';
    expect(S.whereKnowledge(st, mai, lin)).toEqual({ k: 'absent_here', tryPlace: 'lodge' });
    expect(where(st, mai, lin)).not.toContain('Whispering Pine Wood');
    // The dead are where they are.
    st.people[lin].alive = false;
    expect(S.whereKnowledge(st, mai, lin)).toEqual({ k: 'dead' });
  });

  it('someone out among the plots is in the fields, not gone', () => {
    const { st, mai } = setup();
    const da = id(st, 'Tian Da'), er = id(st, 'Tian Er');
    // The host has both farmers on the roads (no door to be "at") and says they are in the Wheat Fields.
    for (const f of [da, er]) { st.people[f].at = 'barn'; st.people[f].group = -1 - f; st.afield[f] = 'farm'; }
    expect(S.standingAt(st, da)).toBe('farm');
    expect(S.whereKnowledge(st, da, er)).toEqual({ k: 'here', near: false });
    expect(where(st, da, er)).toMatch(/open|sky|plain (view|sight)/);
    // Someone standing at the field's edge sees them too; someone elsewhere gives the routine, which is true.
    st.people[mai].at = 'farm';
    expect(S.whereKnowledge(st, mai, er).k).toBe('here');
    st.people[mai].at = 'bakery';
    expect(S.whereKnowledge(st, mai, er)).toEqual({ k: 'routine', now: 'farm', later: 'farmstead' });
    // And asked in the fields about someone who works there and is not there: the fields are not named.
    delete st.afield[er];
    st.people[er].at = 'inn';
    expect(S.whereKnowledge(st, da, er)).toEqual({ k: 'absent_here', tryPlace: 'farmstead' });
  });

  it('every row is written in all six voices and fills cleanly', () => {
    const { st, bai, wen } = setup();
    for (const key of Object.keys(WHERE_LINES) as (keyof typeof WHERE_LINES)[]) {
      for (const voice of VOICES) {
        expect(WHERE_LINES[key][voice].length, `${key} ${voice}`).toBeGreaterThan(0);
        for (const line of WHERE_LINES[key][voice]) {
          expect(line).toContain('{n}');
          // A row names a place only through a slot, so it can never name one the town lacks.
          for (const p of st.places) expect(line.includes(p.name), `${key} ${voice}: ${line}`).toBe(false);
        }
      }
    }
    expect(where(st, wen, bai)).not.toMatch(/[{}]|somewhere\b.*somewhere|undefined/);
  });

  it('in the game: a villager crossing the Pavilion, asked there, does not send you to the Pavilion', () => {
    const b = new SocialBridge(createWorldSim({ seed: 3 }).settlements[0].sim);
    const S0 = b.sim.state, bai = S0.villagers.findIndex((v) => v.name === 'Elder Bai Songhe');
    // The first daytime minute with the Elder out of his hall and somebody else on their feet between places.
    let walker = -1;
    for (let m = 0; m < DAY * 3 && walker < 0; m++) {
      b.advance(1);
      if (b.social.phase !== 'day' || S0.villagers[bai].at === 'hall') continue;
      walker = S0.villagers.findIndex((v, i) => i !== bai && v.at === null && v.travel !== null && v.koMinutes === 0 && !v.travel.node);
    }
    expect(walker).toBeGreaterThanOrEqual(0);
    const ask = { verb: 'ask_about', topic: { t: 'person', id: bai + 1, aspect: 'where' } } as const;
    // Met in the street, the same villager gives the Elder's habits, and those are the Pavilion.
    b.setPlayerPlace(null);
    const inStreet = S.partsText(b.say(walker, ask, { private: true }).parts);
    b.setPlayerPlace('hall');
    const inHall = b.say(walker, ask, { private: true });
    expect(S.partsText(inHall.parts)).not.toContain('Jade Cloud Pavilion');
    expect(inHall.parts.some((p) => p.t === 'place' && p.id === 'hall')).toBe(false);
    expect(S.partsText(inHall.parts)).toContain('Elder Bai');
    expect(inStreet === S.partsText(inHall.parts)).toBe(false);
  });

  it('a save from before whereabouts loads with no sightings and the town\'s open places marked', () => {
    const b = new SocialBridge(createWorldSim({ seed: 3 }).settlements[0].sim);
    b.advance(600);
    const saved = b.serialize();
    const old = JSON.parse(saved.social) as { places: Record<string, unknown>[]; sightings?: unknown };
    delete old.sightings;
    for (const p of old.places) { delete p.open; delete p.way; }
    const again = new SocialBridge(createWorldSim({ seed: 3 }).settlements[0].sim, { ...saved, social: JSON.stringify(old) });
    expect(again.social.sightings).toEqual({});
    const open = (st: SocialState): string => st.places.filter((p) => p.open).map((p) => p.id).sort().join(' ');
    expect(open(again.social)).toBe(open(b.social));
    expect(open(again.social)).toBe('farm gate mine plaza road woods');
    expect(again.social.places.filter((p) => p.way).map((p) => p.id)).toEqual(['road']);
  });
});

/**
 * Is where the engine would look for a villager (`standingAt`) where the sim has them? Worked out
 * here from the sim alone. Null = yes; else what is wrong.
 */
function mislaid(b: SocialBridge, v: Villager): string | null {
  const at = S.standingAt(b.social, v.id + 1);
  if (v.at) return at === b.place(v.at) ? null : `the sim has them in ${v.at}, the engine at ${at}`;
  if (v.travel) {
    // Walking: on the road, unless it is from one row to the next of the field they are working.
    const field = v.travel.node ? b.place(nodePlace(v.travel.node)) : 'road';
    return at === 'road' || at === field ? null : `the sim has them walking, the engine at ${at}`;
  }
  const spot = v.actionNode ? b.place(nodePlace(v.actionNode)) : 'road';
  return at === spot ? null : `the sim has them at a ${v.actionNode ? v.actionNode.kind : 'point on the road'}, the engine at ${at}`;
}

/**
 * Thirty days of both towns, asked of everyone about everyone every 97 minutes. Returns what was
 * answered and every answer that broke a rule (plain checks: this runs a third of a million times).
 */
function soak(seed: number): { tally: Record<string, number>; hash: number; asked: number; bad: string[]; afield: number } {
  const wb = new WorldBridge(createWorldSim({ seed }));
  const tally: Record<string, number> = {};
  const bad: string[] = [];
  let hash = 2166136261, asked = 0, afield = 0;
  for (let minute = 0; minute < DAY * 30; minute += 97) {
    wb.advance(97);
    for (let t = 0; t < wb.count; t++) {
      const b = wb.bridge(t), st = b.social, sim = b.sim.state;
      (b as unknown as { mirror(): void }).mirror(); // what the engine sees when someone is asked
      for (const me of st.people) {
        if (me.isPlayer || !me.alive) continue;
        for (const X of st.people) {
          if (X.isPlayer || X.id === me.id) continue;
          const w: Where = S.whereKnowledge(st, me.id, X.id);
          const parts = S.voiceWhere(st, me.id, X.id, minute + me.id), line = S.partsText(parts);
          const fail = (why: string): void => { bad.push(`${b.town}, day ${st.day}: ${me.name} (in ${placeName(st, me.at)}) about ${X.name}: ${why}: "${line}"`); };
          const key = w.k === 'saw_leave' && w.said === null ? 'left_unsaid' : w.k;
          tally[key] = (tally[key] ?? 0) + 1;
          asked++;
          const named = S.placesNamed(w);
          // Never the place the speaker is standing in: if X were there the answer would be "here".
          if (named.indexOf(me.at) >= 0 || named.indexOf(S.standingAt(st, me.id)) >= 0) fail('names where the speaker stands');
          const v = sim.villagers[X.id - 1];
          const lost = mislaid(b, v);
          if (lost !== null) fail(lost);
          const truly = S.standingAt(st, X.id), mine = S.standingAt(st, me.id);
          if (w.k === 'here' && truly !== mine) fail(`"here", but they are at ${truly}`);
          if (w.k === 'dead' && X.alive) fail('"dead", but they live');
          if (w.k === 'here' && v.at === null) afield++;
          if (w.k === 'saw_leave') {
            const s = st.sightings[X.id];
            if (s.witnesses.indexOf(me.id) < 0) fail('"I saw them leave" from someone who did not');
            if (s.day !== st.day) fail('an old sighting');
            if (truly === s.left) fail('they are back where they left from');
            // "Bound for the forge" is only said while it leads to them: on the way, or there.
            if (w.said !== null && truly !== 'road' && truly !== w.said) fail(`said ${w.said}, but they are at ${truly}`);
          }
          if (w.k === 'road' && (v.at !== null || !S.isWay(st, truly))) fail(`"on the road", but they are at ${truly}`);
          if (/[{}]|undefined/.test(line)) fail('a slot was left unfilled');
          // The sentence as spoken: every place it links to is one the answer named, and none is where they stand.
          for (const p of parts) {
            if (p.t !== 'place') continue;
            if (p.id === me.at || p.id === S.standingAt(st, me.id)) fail('the sentence names where the speaker stands');
            if (named.indexOf(p.id) < 0) fail(`the sentence names ${p.id}, which the answer did not`);
          }
          hash = h(`${w.k}|${line}`, hash);
        }
      }
    }
  }
  return { tally, hash, asked, bad, afield };
}

describe('where is anyone? thirty days, both towns', () => {
  it('no answer names where the speaker stands, "I saw them leave" is a witness\'s, and a seed answers the same twice', () => {
    const a = soak(11);
    expect(a.bad.slice(0, 5)).toEqual([]);
    expect(a.asked).toBeGreaterThan(150_000);
    expect(a.afield).toBeGreaterThan(500); // farmers among the plots, miners at the veins: found, not "gone"
    for (const k of ['here', 'saw_leave', 'left_unsaid', 'absent_here', 'road', 'routine']) expect(a.tally[k] ?? 0, `${k}: ${JSON.stringify(a.tally)}`).toBeGreaterThan(50);
    const b = soak(11);
    expect(b.tally).toEqual(a.tally);
    expect(b.hash).toBe(a.hash);
  }, 20_000);
});
