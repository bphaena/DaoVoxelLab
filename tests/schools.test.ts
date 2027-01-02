/**
 * Schools, technique slots and trail packs as the realm keeps them (M2 plan §§6.3, 6.4):
 * joining, standing once a day per source and only for a member, ranks, manuals and the runes
 * they teach, the three slots, the dojo skills arriving as forms, and all of it through a save.
 */
import { describe, expect, it } from 'vitest';
import { WorldBridge } from '../src/bridge';
import { TechniqueHost, slotSpecs } from '../src/npc/gear/TechniqueHost';
import { BASE_CAPACITY, LEGACY_FORM_IDS, MANUALS, RUNE_IDS, compile, compileForm } from '../src/sim/techniques';
import type { ManualDef, RuneId, TechniqueSpec } from '../src/sim/techniques';
import {
  SCHOOLS, TECHNIQUE_SLOTS, TRAIL_PACKS, TRAIL_RULES, checkSlot, createWorldSim, manualsOffered, packDue, packStep, rankFor, restoreWorldSim, slotSpec,
} from '../src/sim/world';
import type { SchoolDef, WorldSim } from '../src/sim/world';
import { cleanSchools } from '../src/sim/world/schools';
import { cleanTechniques, learnRune } from '../src/sim/world/techniques';
import { cleanPacks } from '../src/sim/world/trailPacks';

const DAY = 1440;
const CRANE = 'cloud_crane';
const realm = (seed = 5): WorldSim => createWorldSim({ seed });
const dayOf = (w: WorldSim) => Math.floor(w.state.minute / DAY) + 1;
const shen = { kind: 'master', id: 'shen' } as const;
const outer = (n: number) => ({ kind: 'outer', id: `outer${n}` }) as const;
const senior = (n: number) => ({ kind: 'senior', id: `senior${n}` }) as const;

/** Win against Master Shen once a day until the standing is reached. */
function earn(w: WorldSim, standing: number): void {
  for (let guard = 0; guard < 40 && w.state.player.schools[CRANE].standing < standing; guard++) {
    w.schoolSpar(CRANE, shen, true, 0);
    w.tick(DAY);
  }
}

describe('the school table', () => {
  it('Cloud-Crane has three ranks, rising in standing and capacity, each opening a manual of its own', () => {
    const def = SCHOOLS[CRANE];
    expect(def.ranks.map((r) => [r.id, r.standing, r.capacity, r.manual])).toEqual([
      ['outer', 0, 6, 'crane_1'], ['inner', 40, 8, 'crane_2'], ['core', 120, 10, 'crane_3'],
    ]);
    expect(def.ranks[0].capacity).toBe(BASE_CAPACITY);
    for (const r of def.ranks) expect(MANUALS[r.manual].school).toBe(CRANE);
    expect(rankFor(def, 0)).toBe(0);
    expect(rankFor(def, 39)).toBe(0);
    expect(rankFor(def, 40)).toBe(1);
    expect(rankFor(def, 119)).toBe(1);
    expect(rankFor(def, 120)).toBe(2);
    expect(rankFor(def, 9999)).toBe(2);
  });

  it('between them the three manuals teach every rune once', () => {
    const all = SCHOOLS[CRANE].ranks.flatMap((r) => MANUALS[r.manual].runes);
    expect(all.slice().sort()).toEqual([...RUNE_IDS].sort());
  });
});

describe('joining', () => {
  it('a new realm has no school, no rune, no form and three empty slots', () => {
    const w = realm();
    expect(w.state.player.schools).toEqual({});
    expect(w.state.player.techniques).toEqual({ runes: [], forms: [], slots: [null, null, null] });
    expect(w.state.wilds.packs).toHaveLength(TRAIL_PACKS.length);
    expect(w.runeCapacity()).toBe(BASE_CAPACITY);
  });

  it('joins once, as an Outer Disciple, on the day it happened', () => {
    const w = realm();
    w.tick(2 * DAY);
    expect(w.joinSchool('no_such_school')).toEqual({ ok: false, reason: 'There is no such school.' });
    expect(w.joinSchool(CRANE)).toEqual({ ok: true, reason: '' });
    expect(w.state.player.schools[CRANE]).toEqual({ joinedDay: dayOf(w), standing: 0, rank: 0, sparDay: {}, manuals: [] });
    const again = w.joinSchool(CRANE);
    expect(again.ok).toBe(false);
    expect(again.reason).toMatch(/already a disciple/);
  });
});

describe('standing', () => {
  it('is paid for nothing at all before joining, and nothing is kept for later', () => {
    const w = realm();
    const r = w.schoolSpar(CRANE, shen, true, 3);
    expect(r.ok).toBe(false);
    expect(r.standing).toBe(0);
    expect(w.packCleared(0)).toEqual({ cleared: true, standing: 0 });
    expect(w.state.player.schools).toEqual({});
    w.joinSchool(CRANE);
    expect(w.state.player.schools[CRANE].standing).toBe(0);
    expect(w.state.player.schools[CRANE].sparDay).toEqual({});
  });

  it('a win pays by who it was against, once a day for each of them', () => {
    const w = realm();
    w.joinSchool(CRANE);
    expect(w.schoolSpar(CRANE, outer(1), true, 0).standing).toBe(3);
    expect(w.schoolSpar(CRANE, outer(1), true, 0).standing).toBe(0);
    expect(w.schoolSpar(CRANE, outer(2), true, 0).standing).toBe(3);
    expect(w.schoolSpar(CRANE, senior(1), true, 0).standing).toBe(6);
    expect(w.schoolSpar(CRANE, shen, false, 0).standing, 'a loss pays nothing').toBe(0);
    expect(w.schoolSpar(CRANE, shen, true, 0).standing).toBe(12);
    expect(w.schoolSpar(CRANE, shen, true, 0).standing).toBe(0);
    expect(w.state.player.schools[CRANE].standing).toBe(24);
    w.tick(DAY);
    expect(w.schoolSpar(CRANE, outer(1), true, 0).standing).toBe(3);
    expect(w.schoolSpar(CRANE, shen, true, 0).standing).toBe(12);
    expect(w.state.player.schools[CRANE].standing).toBe(39);
  });

  it('counters landed in a bout pay one each, three at most, win or lose', () => {
    const w = realm();
    w.joinSchool(CRANE);
    expect(w.schoolSpar(CRANE, outer(1), false, 2).standing).toBe(2);
    expect(w.schoolSpar(CRANE, outer(1), false, 3).standing, 'that opponent has paid for counters today').toBe(0);
    expect(w.schoolSpar(CRANE, senior(1), true, 9).standing).toBe(6 + 3);
    expect(w.schoolSpar(CRANE, outer(2), true, -4).standing).toBe(3);
  });

  it('rank follows standing, the bout that crosses a threshold says so, and capacity rises with it', () => {
    const w = realm();
    w.joinSchool(CRANE);
    earn(w, 36);
    const m = w.state.player.schools[CRANE];
    expect(m.standing).toBe(36);
    expect(m.rank).toBe(0);
    expect(w.runeCapacity()).toBe(6);
    const r = w.schoolSpar(CRANE, shen, true, 0);
    expect(r).toMatchObject({ ok: true, standing: 12, rank: 1, promoted: true });
    expect(w.runeCapacity()).toBe(8);
    w.tick(DAY);
    expect(w.schoolSpar(CRANE, shen, true, 0).promoted).toBe(false);
    earn(w, 120);
    expect(m.rank).toBe(2);
    expect(w.runeCapacity()).toBe(10);
  });
});

describe('the stele', () => {
  it('offers nobody but a disciple, and a disciple exactly what their rank has opened', () => {
    const w = realm();
    expect(manualsOffered(w.state.player.schools, CRANE)).toEqual([]);
    const refused = w.readManual(CRANE, 'crane_1');
    expect(refused.ok).toBe(false);
    expect(refused.reason).toMatch(/only disciples/);
    w.joinSchool(CRANE);
    expect(manualsOffered(w.state.player.schools, CRANE)).toEqual([{ id: 'crane_1', name: 'Crane Opens Its Wings', rank: 'Outer Disciple', read: false }]);
    const early = w.readManual(CRANE, 'crane_2');
    expect(early.ok).toBe(false);
    expect(early.reason).toBe('That manual opens at the rank of Inner Disciple.');
    expect(w.readManual(CRANE, 'no_manual').ok).toBe(false);
    expect(w.state.player.techniques.runes).toEqual([]);
  });

  it('a manual teaches exactly its runes, once', () => {
    const w = realm();
    w.joinSchool(CRANE);
    const r = w.readManual(CRANE, 'crane_1');
    expect(r.ok).toBe(true);
    expect(r.runes).toEqual([...MANUALS.crane_1.runes]);
    expect(w.state.player.techniques.runes).toEqual([...MANUALS.crane_1.runes]);
    expect(manualsOffered(w.state.player.schools, CRANE)[0].read).toBe(true);
    const again = w.readManual(CRANE, 'crane_1');
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('You have already read it.');
    earn(w, 120);
    expect(manualsOffered(w.state.player.schools, CRANE).map((m) => [m.id, m.read])).toEqual([['crane_1', true], ['crane_2', false], ['crane_3', false]]);
    expect(w.readManual(CRANE, 'crane_3').runes).toEqual([...MANUALS.crane_3.runes]);
    expect(w.readManual(CRANE, 'crane_2').runes).toEqual([...MANUALS.crane_2.runes]);
    expect(w.state.player.techniques.runes.slice().sort()).toEqual([...RUNE_IDS].sort());
  });

  it('a rune is learned only from the kind of source it names', () => {
    const t = realm().state.player.techniques;
    expect(learnRune(t, 'slash', { k: 'scroll', item: 'a_scroll' })).toBe(false);
    expect(learnRune(t, 'not_a_rune', { k: 'manual', school: CRANE })).toBe(false);
    expect(learnRune(t, 'slash', { k: 'manual', school: CRANE })).toBe(true);
    expect(learnRune(t, 'slash', { k: 'manual', school: CRANE })).toBe(false);
    expect(t.runes).toEqual(['slash']);
  });
});

describe('the three slots', () => {
  it('take a recipe of known runes within capacity, and refuse the rest with a reason', () => {
    const w = realm();
    w.joinSchool(CRANE);
    expect(w.setTechniqueSlot(0, { runes: ['slash', 'force'] }).reason).toBe('You have not learned Slash.');
    w.readManual(CRANE, 'crane_1');
    expect(w.setTechniqueSlot(3, { runes: ['slash', 'force'] }).ok).toBe(false);
    expect(w.setTechniqueSlot(0, { runes: ['force', 'slash'] }).ok, 'the grammar still rules').toBe(false);
    expect(w.setTechniqueSlot(0, { form: 'thunder_palm' }).reason).toBe('You have not learned that form.');
    expect(w.setTechniqueSlot(1, { runes: ['slash', 'force'] })).toEqual({ ok: true, reason: '' });
    expect(w.state.player.techniques.slots).toEqual([null, { runes: ['slash', 'force'] }, null]);
    expect(slotSpec(w.state.player.techniques.slots[1])!.key).toBe('slash>force');
    expect(slotSpec(null)).toBeNull();
    expect(TECHNIQUE_SLOTS).toBe(3);
  });

  it('a recipe heavier than the capacity is refused by weight', () => {
    const w = realm();
    w.joinSchool(CRANE);
    earn(w, 120);
    for (const r of SCHOOLS[CRANE].ranks) w.readManual(CRANE, r.manual);
    const t = w.state.player.techniques;
    const heavy = { runes: ['bolt', 'split', 'orbit', 'overcharge'] as RuneId[] }; // 2 + 2 + 2 + 3
    expect(checkSlot(t, heavy, 8).ok).toBe(false);
    expect(checkSlot(t, heavy, 10).ok).toBe(true);
    expect(w.setTechniqueSlot(0, heavy).ok, 'a Core Disciple carries ten').toBe(true);
  });

  it('the dojo skills arrive as forms, each in its own slot, and a slot already set is left alone', () => {
    const w = realm();
    const town = w.settlement(w.state.player.settlement).sim;
    expect(w.learnSkillForms()).toEqual([]);
    town.state.player.skills[0] = true;
    expect(w.learnSkillForms()).toEqual([LEGACY_FORM_IDS[0]]);
    expect(w.learnSkillForms(), 'granted once').toEqual([]);
    expect(w.state.player.techniques.slots).toEqual([{ form: LEGACY_FORM_IDS[0] }, null, null]);
    expect(slotSpec(w.state.player.techniques.slots[0])).toEqual(compileForm(LEGACY_FORM_IDS[0]));
    // Slot V is taken by a recipe before the Crescent is taught: the form is known, the slot keeps what was set.
    w.joinSchool(CRANE);
    w.readManual(CRANE, 'crane_1');
    w.setTechniqueSlot(1, { runes: ['thrust', 'force'] });
    town.state.player.skills[1] = true;
    town.state.player.skills[2] = true;
    w.tick(1);
    expect(w.state.player.techniques.forms).toEqual([...LEGACY_FORM_IDS]);
    expect(w.state.player.techniques.slots).toEqual([{ form: LEGACY_FORM_IDS[0] }, { runes: ['thrust', 'force'] }, { form: LEGACY_FORM_IDS[2] }]);
    expect(w.setTechniqueSlot(1, { form: LEGACY_FORM_IDS[1] }).ok).toBe(true);
  });

  it('a skill taught by Master Shen at level is a form by the next tick, with no school joined', () => {
    const w = realm();
    const town = w.settlement(w.state.player.settlement).sim;
    town.state.player.xp = 100_000;
    expect(town.playerLearnSkills()).toEqual([0, 1, 2]);
    w.tick(1);
    expect(w.state.player.techniques.slots).toEqual(LEGACY_FORM_IDS.map((form) => ({ form })));
    expect(w.state.player.schools).toEqual({});
  });
});

describe('trail packs in the realm', () => {
  it('three packs stand a third of the way, half way and twenty steps short of the gate', () => {
    expect(TRAIL_PACKS.map((p) => [p.name, p.foes.join(' ')])).toEqual([
      ['Lower wood', 'wolf wolf wolf'], ['The middle bend', 'boar'], ['Below the gate', 'wolf wolf boar'],
    ]);
    expect(TRAIL_PACKS.map((p) => packStep(p, 68))).toEqual([22, 34, 47]);
    expect(TRAIL_PACKS.map((p) => packStep(p, 10))).toEqual([3, 5, 0]);
    expect(packStep(TRAIL_PACKS[0], 0)).toBe(0);
  });

  it('a pack is due from the start, gone for three days after a clear, and cannot be cleared twice', () => {
    const w = realm();
    const packs = w.state.wilds.packs;
    const day = dayOf(w);
    expect(packs.map((_, i) => packDue(packs, i, day))).toEqual([true, true, true]);
    expect(w.packCleared(1)).toEqual({ cleared: true, standing: 0 });
    expect(w.packCleared(1)).toEqual({ cleared: false, standing: 0 });
    expect(w.packCleared(7)).toEqual({ cleared: false, standing: 0 });
    expect(packDue(packs, 1, day)).toBe(false);
    expect(packDue(packs, 1, day + TRAIL_RULES.respawnDays - 1)).toBe(false);
    expect(packDue(packs, 1, day + TRAIL_RULES.respawnDays)).toBe(true);
    expect(packDue(packs, 0, day)).toBe(true);
  });

  it('a clear is worth standing to a disciple of the school, once each time the pack comes back', () => {
    const w = realm();
    w.joinSchool(CRANE);
    expect(w.packCleared(0)).toEqual({ cleared: true, standing: 2 });
    expect(w.packCleared(2)).toEqual({ cleared: true, standing: 2 });
    expect(w.packCleared(0).standing).toBe(0);
    w.tick(TRAIL_RULES.respawnDays * DAY);
    expect(w.packCleared(0)).toEqual({ cleared: true, standing: 2 });
    expect(w.state.player.schools[CRANE].standing).toBe(6);
  });

  it('a clear moves no coin and no goods', () => {
    const w = realm();
    w.joinSchool(CRANE);
    const before = w.audit();
    for (let i = 0; i < TRAIL_PACKS.length; i++) w.packCleared(i);
    const after = w.audit();
    expect(after.balanced).toBe(true);
    expect(after.coinTotal).toBe(before.coinTotal);
    expect(after.coinDrift).toBe(0);
  });
});

describe('in the save', () => {
  const busy = (): WorldSim => {
    const w = realm(8);
    w.tick(DAY + 300);
    w.joinSchool(CRANE);
    w.readManual(CRANE, 'crane_1');
    w.schoolSpar(CRANE, shen, true, 2);
    w.setTechniqueSlot(2, { runes: ['thrust', 'forward'] });
    w.settlement(w.state.player.settlement).sim.state.player.skills[0] = true;
    w.packCleared(1);
    w.tick(30);
    return w;
  };

  it('techniques, schools and packs round-trip, and the realm carries on the same', () => {
    const w = busy();
    const r = restoreWorldSim(w.serialize());
    expect(r.state.player.techniques).toEqual(w.state.player.techniques);
    expect(r.state.player.schools).toEqual(w.state.player.schools);
    expect(r.state.wilds).toEqual(w.state.wilds);
    expect(r.serialize()).toBe(w.serialize());
    expect(r.hash()).toBe(w.hash());
    w.tick(2 * DAY);
    r.tick(2 * DAY);
    expect(r.schoolSpar(CRANE, shen, true, 0)).toEqual(w.schoolSpar(CRANE, shen, true, 0));
    expect(r.hash()).toBe(w.hash());
  });

  it('the fingerprint covers each of the three, and an untouched realm hashes as it did before them', () => {
    const plain = realm(8), twin = realm(8);
    expect(twin.hash()).toBe(plain.hash());
    const joined = realm(8);
    joined.joinSchool(CRANE);
    expect(joined.hash()).not.toBe(plain.hash());
    const read = realm(8);
    read.joinSchool(CRANE);
    read.readManual(CRANE, 'crane_1');
    expect(read.hash()).not.toBe(joined.hash());
    const slotted = realm(8);
    slotted.joinSchool(CRANE);
    slotted.readManual(CRANE, 'crane_1');
    slotted.setTechniqueSlot(0, { runes: ['slash', 'force'] });
    expect(slotted.hash()).not.toBe(read.hash());
    const cleared = realm(8);
    cleared.packCleared(0);
    expect(cleared.hash()).not.toBe(plain.hash());
    // What a realm hashed to before there were techniques: the same state without the three fields.
    const old = JSON.parse(plain.serialize());
    delete old.state.player.techniques;
    delete old.state.player.schools;
    delete old.state.wilds;
    expect(restoreWorldSim(JSON.stringify(old)).hash()).toBe(plain.hash());
  });

  it('a save from before techniques loads with none, and keeps the skills it had as forms', () => {
    const w = realm(8);
    w.tick(200);
    w.settlement(w.state.player.settlement).sim.state.player.skills[1] = true;
    const old = JSON.parse(w.serialize());
    delete old.state.player.techniques;
    delete old.state.player.schools;
    delete old.state.wilds;
    const r = restoreWorldSim(JSON.stringify(old));
    expect(r.state.player.techniques).toEqual({ runes: [], forms: [], slots: [null, null, null] });
    expect(r.state.player.schools).toEqual({});
    expect(r.state.wilds.packs.map((p) => p.clearedDay)).toEqual([-1, -1, -1]);
    r.tick(1);
    expect(r.state.player.techniques.slots).toEqual([null, { form: LEGACY_FORM_IDS[1] }, null]);
  });

  it('a file cannot carry a rune nobody taught, a form nobody can learn or a rank its standing has not earned', () => {
    expect(cleanTechniques({ runes: ['slash', 'moon', 'slash'], forms: ['thunder_palm', 'nope'], slots: [{ runes: ['slash', 'bolt'] }, { form: 'nope' }, { form: 'thunder_palm' }, { form: 'thunder_palm' }] }))
      .toEqual({ runes: ['slash'], forms: ['thunder_palm'], slots: [null, null, { form: 'thunder_palm' }] });
    expect(cleanTechniques(null)).toEqual({ runes: [], forms: [], slots: [null, null, null] });
    expect(cleanSchools({ cloud_crane: { joinedDay: 2, standing: 41.9, rank: 2, sparDay: { 'spar:shen': 3, x: 'y' }, manuals: ['crane_1', 'crane_1', 'secret'] }, ghost: { standing: 500 } }))
      .toEqual({ cloud_crane: { joinedDay: 2, standing: 41, rank: 1, sparDay: { 'spar:shen': 3 }, manuals: ['crane_1'] } });
    expect(cleanPacks([{ clearedDay: 4 }, { clearedDay: 'x' }])).toEqual([{ clearedDay: 4 }, { clearedDay: -1 }, { clearedDay: -1 }]);
  });
});

describe('a second school', () => {
  it('is a row in the table and a manual: no code knows Cloud-Crane by name', () => {
    const schools = SCHOOLS as Record<string, SchoolDef>;
    const manuals = MANUALS as Record<string, ManualDef>;
    schools.iron_ox = {
      name: 'Iron Ox Hall', master: 'Master Gao', seat: 'ox_yard',
      ranks: [
        { id: 'novice', name: 'Novice', standing: 0, capacity: 7, manual: 'ox_1' },
        { id: 'adept', name: 'Adept', standing: 10, capacity: 9, manual: 'ox_2' },
      ],
      spar: { outer: 5, senior: 5, master: 10 },
      counter: { standing: 2, max: 1 },
    };
    manuals.ox_1 = { id: 'ox_1', name: 'Ox Lowers Its Horns', school: 'iron_ox', runes: ['thrust', 'charge'] };
    manuals.ox_2 = { id: 'ox_2', name: 'Ox Turns the Millstone', school: 'iron_ox', runes: ['wave', 'force'] };
    try {
      const w = realm();
      const wb = new WorldBridge(w);
      expect(wb.joinSchool('iron_ox').ok).toBe(true);
      expect(w.runeCapacity()).toBe(7);
      expect(wb.readManual('iron_ox', 'ox_1').runes).toEqual(['thrust', 'charge']);
      expect(wb.readManual('iron_ox', 'crane_1').ok, "another school's manual is not on this stele").toBe(false);
      const bout = wb.schoolSpar('iron_ox', { kind: 'master', id: 'gao' }, true, 5);
      expect(bout).toMatchObject({ standing: 12, rank: 1, promoted: true });
      expect(w.runeCapacity()).toBe(9);
      expect(manualsOffered(w.state.player.schools, 'iron_ox').map((m) => m.id)).toEqual(['ox_1', 'ox_2']);
      // A clear on the Crane trail is nothing to an Ox disciple.
      expect(wb.packCleared(0)).toEqual({ cleared: true, standing: 0 });
      expect(w.state.player.schools.cloud_crane).toBeUndefined();
      const r = restoreWorldSim(w.serialize());
      expect(r.state.player.schools).toEqual(w.state.player.schools);
      expect(wb.feed().map((l) => l.text)).toEqual([
        'The player joined the Iron Ox Hall at the rank of Novice.',
        'The player read Ox Lowers Its Horns at the stele: Thrust, Charge.',
        'The Iron Ox Hall raised the player to the rank of Adept.',
        'The player cleared the beasts on the dojo trail (lower wood).',
      ]);
    } finally {
      delete schools.iron_ox;
      delete manuals.ox_1;
      delete manuals.ox_2;
    }
  });
});

describe('the bridge', () => {
  it('passes each action through and writes what happened in the realm log', () => {
    const w = realm();
    const wb = new WorldBridge(w);
    expect(wb.schoolSpar(CRANE, shen, true, 0).ok).toBe(false);
    expect(wb.readManual(CRANE, 'crane_1').ok).toBe(false);
    expect(wb.feed()).toHaveLength(0);
    expect(wb.joinSchool(CRANE).ok).toBe(true);
    expect(wb.joinSchool(CRANE).ok).toBe(false);
    expect(wb.readManual(CRANE, 'crane_1').ok).toBe(true);
    expect(wb.setTechniqueSlot(0, { runes: ['slash', 'scale'] }).ok).toBe(true);
    expect(wb.packCleared(2)).toEqual({ cleared: true, standing: 2 });
    expect(wb.packCleared(2).cleared).toBe(false);
    expect(wb.feed().map((l) => l.text)).toEqual([
      'The player joined the Cloud-Crane Martial School at the rank of Outer Disciple.',
      'The player read Crane Opens Its Wings at the stele: Slash, Thrust, Forward, Force, Scale.',
      'The player cleared the beasts on the dojo trail (below the gate).',
    ]);
    const a = w.audit();
    expect(a.balanced).toBe(true);
  });
});

describe('from the realm to the hotbar', () => {
  const host = (w: WorldSim) => {
    const pushed: (string | null)[][] = [];
    const game = { skills: { unlocked: [false, false, false], cooldown: [0, 0, 0], names: ['', '', ''] } };
    const combat = { setTechniques: (specs: readonly (TechniqueSpec | null)[]) => void pushed.push(specs.map((s) => s?.name ?? null)) };
    const realm = { world: w };
    const h = new TechniqueHost({ combat, game } as unknown as ConstructorParameters<typeof TechniqueHost>[0], realm);
    return { h, pushed, game, realm };
  };

  it('an untaught slot shows the dojo skill that waits there, locked; a taught one unlocks', () => {
    const w = realm();
    const { h, pushed, game } = host(w);
    h.sync();
    expect(pushed).toEqual([['Qi Shockwave Slam', 'Crescent Sword Wave', 'Thunder Palm']]);
    expect(game.skills.unlocked).toEqual([false, false, false]);
    h.sync();
    expect(pushed, 'nothing changed: nothing pushed').toHaveLength(1);
    w.settlement(w.state.player.settlement).sim.state.player.skills[1] = true;
    h.sync();
    expect(game.skills.unlocked).toEqual([false, true, false]);
    expect(pushed).toHaveLength(2);
  });

  it('a recipe set in a slot is what combat is given, and a loaded realm is pushed afresh', () => {
    const w = realm();
    const { h, pushed, game, realm: holder } = host(w);
    w.joinSchool(CRANE);
    w.readManual(CRANE, 'crane_1');
    w.setTechniqueSlot(2, { runes: ['thrust', 'force'] });
    h.sync();
    expect(pushed[0]).toEqual(['Qi Shockwave Slam', 'Crescent Sword Wave', compile(['thrust', 'force']).name]);
    expect(game.skills.unlocked).toEqual([false, false, true]);
    expect(slotSpecs(w.state.player.techniques, [null, null, null]).map((s) => s?.key ?? null)).toEqual([null, null, 'thrust>force']);
    holder.world = restoreWorldSim(w.serialize());
    h.sync();
    expect(pushed).toHaveLength(2);
    expect(pushed[1]).toEqual(pushed[0]);
  });
});
