/**
 * Road foes (commit 13): the rules the 3D layer plays live ambushes, camp garrisons and the
 * outlaw raid by (`src/npc/realm/roadFoeMath.ts`, three.js-free), and the report protocol it
 * speaks, scripted end to end against a real `createWorldSim`: an ambush beaten off, one that
 * robs the cart, one walked away from and one left to the sim's backstop, a camp cleared, a cart
 * robbed by the player. The books must balance after every one.
 * M2 readable counters: every kind's art carries a martial intent, and an art knocked out of a
 * foe mid wind-up never lands.
 */
import { describe, expect, it } from 'vitest';
import { dayOf } from '../src/sim';
import { TRADE_GOODS, createWorldSim, defaultWorldSpec } from '../src/sim/world';
import { TRAIL_PACKS } from '../src/sim/world';
import type { Ambush, Camp, CampKind, Caravan, WorldEvent, WorldSim } from '../src/sim/world';
import { MARTIAL_INTENTS, type MartialIntent } from '../src/sim/techniques/intents';
import { ArtWindow, COUNTER } from '../src/combat/counterMath';
import { BellSchedule, pickAlert, type AlertChoice } from '../src/npc/alarmMath';
import {
  FOES, FoeBrain, GRAB, ROAD_FOES, foeArt, ambushLabel, ambushToast, canGoLive, carrierPhrase, fightVerdict, garrisonSize, partyKinds, pickLot, pickShadows, pickTarget,
  runnerIndex, spawnPoint, strikeBy, trailEscape, trailSpawn, verdictReport,
  type FightTally, type FoeKind, type FoeSense, type TargetChoice, type TargetSense,
} from '../src/npc/realm/roadFoeMath';
import { expectHonest } from './worldChecks';

const sense = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: 0.05, hasTarget: true, dist: 1, dy: 0, visible: true, ...over });
const target = (over: Partial<TargetSense> = {}): TargetSense => ({
  kind: 'bandit', runner: false, age: 0, carrying: false, hpFrac: 1, aggro: false, dPlayer: Infinity, dEscort: Infinity, over: false, ...over,
});
const choose = (over: Partial<TargetSense>): TargetChoice => pickTarget(target(over), { target: 'none', errand: 'fight' });
const tally = (over: Partial<FightTally> = {}): FightTally => ({ harass: false, present: 0, lootGone: 0, beaten: 0, timedOut: false, playerDist: 10, ...over });

describe('road foes: who comes down', () => {
  it('every kind has a body, a wind-up the player can read and a deadline', () => {
    for (const k of Object.keys(FOES) as FoeKind[]) {
      const s = FOES[k];
      expect(s.hp, k).toBeGreaterThan(0);
      expect(s.telegraph, `${k} telegraph`).toBeGreaterThanOrEqual(0.35);
      expect(s.hitRadius, k).toBeGreaterThan(0.4);
    }
    // The Elder's volley is the slow, big one.
    expect(FOES.elder.telegraph).toBeGreaterThan(FOES.acolyte.telegraph * 1.5);
    expect(FOES.elder.volley).toBeGreaterThan(FOES.acolyte.volley);
    // Two full parties fit (the realm sends at most three down on a cart), and no more than the brief's eight.
    expect(ROAD_FOES.maxFoes).toBeGreaterThanOrEqual(6);
    expect(ROAD_FOES.maxFoes).toBeLessThanOrEqual(8);
    expect(ROAD_FOES.shadows).toBeLessThanOrEqual(ROAD_FOES.maxFoes);
    expect(ROAD_FOES.abandon).toBeGreaterThan(ROAD_FOES.liveRange);
    expect(ROAD_FOES.garrisonOut).toBeGreaterThan(ROAD_FOES.garrisonIn);
    // A foe turned for home is gone well inside the unstuck watchdog's patience for a body.
    expect(ROAD_FOES.fleeMax).toBeLessThanOrEqual(10);
    expect(ROAD_FOES.stuckSeconds).toBeLessThan(ROAD_FOES.fightMax);
  });

  it('a party is the camp kind, with the Elder at its head', () => {
    expect(partyKinds('bandits', 3, false)).toEqual(['bandit', 'bandit', 'bandit']);
    expect(partyKinds('cultists', 3, true)).toEqual(['elder', 'acolyte', 'acolyte']);
    expect(partyKinds('cultists', 2, false)).toEqual(['acolyte', 'acolyte']);
    expect(partyKinds('wolves', 2, false)).toEqual(['wolf', 'wolf']);
    expect(partyKinds('boar', 1, false)).toEqual(['boar']);
    expect(partyKinds('bandits', 0, false)).toEqual([]);
    const out: FoeKind[] = ['wolf'];
    expect(partyKinds('boar', 1, false, out)).toBe(out);
    expect(runnerIndex('bandits', 3)).toBe(0);
    expect(runnerIndex('cultists', 3)).toBe(2);
    expect(runnerIndex('wolves', 3)).toBe(-1);
    expect(runnerIndex('boar', 1)).toBe(-1);
  });

  it('a garrison is whoever is not out on the road', () => {
    expect(garrisonSize(3, 0)).toBe(3);
    expect(garrisonSize(3, 2)).toBe(1);
    expect(garrisonSize(2, 3)).toBe(0);
    expect(garrisonSize(0, 0)).toBe(0);
  });

  it('they step out on the camp side of the cart, and off the trail', () => {
    const p = { x: 0, z: 0 };
    for (let n = 1; n <= 4; n++) {
      for (let i = 0; i < n; i++) {
        spawnPoint(i, n, 100, 100, 100, 160, 15, p);
        // Camp is at +z: every spawn is on that side, 15 to 17 voxels out.
        expect(p.z - 100).toBeGreaterThan(8);
        const d = Math.hypot(p.x - 100, p.z - 100);
        expect(d).toBeGreaterThanOrEqual(15 - 1e-9);
        expect(d).toBeLessThanOrEqual(17 + 1e-9);
      }
    }
    expect(trailSpawn(0, 80)).toBe(11);
    expect(trailSpawn(2, 80)).toBe(17);
    expect(trailSpawn(3, 10)).toBe(9);
    expect(trailEscape(80)).toBe(44);
    expect(trailEscape(20)).toBe(19);
    expect(trailEscape(80)).toBeGreaterThan(trailSpawn(3, 80));
  });

  it('an ambush gets bodies only when it can be seen, has time left and fits the cap', () => {
    const ok = { embodied: true, playerDist: 60, minutesLeft: 12, foes: 3, freeSlots: 8 };
    expect(canGoLive(ok)).toBe(true);
    expect(canGoLive({ ...ok, embodied: false })).toBe(false);
    expect(canGoLive({ ...ok, playerDist: ROAD_FOES.liveRange + 1 })).toBe(false);
    expect(canGoLive({ ...ok, minutesLeft: 2 })).toBe(false);
    expect(canGoLive({ ...ok, foes: 0 })).toBe(false);
    expect(canGoLive({ ...ok, freeSlots: 2 })).toBe(false);
  });
});

describe('road foes: who casts a shadow', () => {
  it('the nearest few, bodies that are gone never, and no trading back and forth', () => {
    const out: boolean[] = [];
    expect(pickShadows([100, 4, 900, 25, 16], [false, false, false, false, false], 5, 3, out)).toEqual([false, true, false, true, true]);
    // fewer bodies than the budget: all of them
    expect(pickShadows([100, 4], [false, false], 2, 3, out).slice(0, 2)).toEqual([true, true]);
    // a body that is gone (-1) is never picked
    expect(pickShadows([-1, 4, 9, 16, 25], [true, false, false, false, false], 5, 3, out)).toEqual([false, true, true, true, false]);
    // one that casts already keeps its shadow against one a little nearer, and loses it to one much nearer
    expect(pickShadows([30, 25], [true, false], 2, 1, out).slice(0, 2)).toEqual([true, false]);
    expect(pickShadows([30, 9], [true, false], 2, 1, out).slice(0, 2)).toEqual([false, true]);
    expect(pickShadows([1, 2, 3], [false, false, false], 3, 0, out).slice(0, 3)).toEqual([false, false, false]);
  });
});

describe('road foes: brains', () => {
  /** Step until `pred`, returning the seconds it took (or -1). */
  function until(b: FoeBrain, s: FoeSense, pred: (i: ReturnType<FoeBrain['step']>) => boolean, max = 20): number {
    for (let t = 0; t < max; t += s.dt) if (pred(b.step(s))) return t + s.dt;
    return -1;
  }

  it('melee: closes, winds up for the whole telegraph, strikes once, recovers', () => {
    const b = new FoeBrain(FOES.bandit);
    expect(b.step(sense({ dist: 9 })).move).toBe('approach');
    const first = b.step(sense({ dist: 1.5 }));
    expect(first.telegraph).toBeGreaterThan(0);
    expect(first.strike).toBe(false);
    const t = until(b, sense({ dist: 1.5 }), (i) => i.strike);
    expect(t).toBeGreaterThanOrEqual(FOES.bandit.telegraph - 0.051);
    expect(t).toBeLessThanOrEqual(FOES.bandit.telegraph + 0.11);
    // No second blow before the recovery has passed.
    const again = until(b, sense({ dist: 1.5 }), (i) => i.strike);
    expect(again).toBeGreaterThanOrEqual(FOES.bandit.recover + FOES.bandit.telegraph - 0.11);
  });

  it('melee: a parry staggers it out of the wind-up', () => {
    const b = new FoeBrain(FOES.wolf);
    b.step(sense());
    b.stagger(1.6);
    let strikes = 0, stunned = 0;
    for (let t = 0; t < 1.5; t += 0.05) {
      const i = b.step(sense());
      if (i.strike) strikes++;
      if (i.stunned) stunned++;
    }
    expect(strikes).toBe(0);
    expect(stunned).toBeGreaterThan(25);
    expect(until(b, sense(), (i) => i.strike)).toBeGreaterThan(0);
  });

  it('caster: holds its band, telegraphs, looses its volley, cools down', () => {
    const a = new FoeBrain(FOES.acolyte, 0);
    expect(a.step(sense({ dist: 3 })).move).toBe('retreat');
    expect(new FoeBrain(FOES.acolyte, 0).step(sense({ dist: 22 })).move).toBe('approach');
    // Out of sight: no orb, ever.
    const blind = new FoeBrain(FOES.acolyte, 0);
    expect(until(blind, sense({ dist: 12, visible: false }), (i) => i.shot || i.telegraph > 0, 8)).toBe(-1);
    const b = new FoeBrain(FOES.acolyte, 0);
    const lit = until(b, sense({ dist: 12 }), (i) => i.telegraph > 0);
    expect(lit).toBeGreaterThan(0);
    const shot = until(b, sense({ dist: 12 }), (i) => i.shot);
    expect(shot).toBeGreaterThanOrEqual(FOES.acolyte.telegraph - 0.051);
    const next = until(b, sense({ dist: 12 }), (i) => i.shot);
    expect(next).toBeGreaterThanOrEqual(FOES.acolyte.cooldown);

    // The Elder: one long tell, then three orbs a beat apart.
    const e = new FoeBrain(FOES.elder, 0);
    until(e, sense({ dist: 14 }), (i) => i.telegraph > 0);
    let tell = 0;
    const shots: number[] = [];
    for (let t = 0; t < 4; t += 0.05) {
      const i = e.step(sense({ dist: 14 }));
      if (i.shot) shots.push(i.shotIndex);
      else if (shots.length === 0 && i.telegraph > 0) tell += 0.05;
    }
    expect(tell).toBeGreaterThanOrEqual(FOES.elder.telegraph - 0.11);
    expect(shots).toEqual([0, 1, 2]);
  });

  it('charger: paws the ground, runs straight, stands winded', () => {
    const b = new FoeBrain(FOES.boar);
    expect(b.step(sense({ dist: 30 })).move).toBe('approach');
    const paw = b.step(sense({ dist: 10 }));
    expect(paw.telegraph).toBeGreaterThan(0);
    const t = until(b, sense({ dist: 10 }), (i) => i.launch);
    expect(t).toBeGreaterThanOrEqual(FOES.boar.telegraph - 0.051);
    expect(b.state).toBe('charge');
    expect(b.step(sense({ dist: 6 })).move).toBe('charge');
    b.endCharge();
    const w = b.step(sense({ dist: 1 }));
    expect(w.stunned).toBe(true);
    expect(w.move).toBe('none');
    // Nose to nose it wants a run-up first, and takes one only for so long.
    while (b.step(sense({ dist: 1 })).stunned) { /* winded */ }
    expect(b.step(sense({ dist: 1 })).move).toBe('retreat');
    expect(b.step(sense({ dist: FOES.boar.chargeMin + 1 })).telegraph).toBeGreaterThan(0);
    const cornered = new FoeBrain(FOES.boar);
    const gaveUp = until(cornered, sense({ dist: 1 }), (i) => i.telegraph > 0);
    expect(gaveUp).toBeGreaterThan(2);
    expect(gaveUp).toBeLessThan(3.5);
    // A charge nothing stops ends by itself.
    const c = new FoeBrain(FOES.boar);
    until(c, sense({ dist: 10 }), (i) => i.launch);
    const ran = until(c, sense({ dist: 10 }), (i) => i.move !== 'charge');
    expect(ran).toBeGreaterThan(0);
    expect(ran).toBeLessThanOrEqual(FOES.boar.chargeMax + 0.11);
  });

  it('no target, no attack', () => {
    for (const k of Object.keys(FOES) as FoeKind[]) {
      const b = new FoeBrain(FOES[k]);
      for (let t = 0; t < 6; t += 0.1) {
        const i = b.step(sense({ hasTarget: false, dt: 0.1 }));
        expect(i.strike || i.shot || i.launch || i.telegraph > 0, k).toBe(false);
      }
    }
  });
});

describe('road foes: readable counters', () => {
  const PARRY = 1.6;
  const fires = (i: ReturnType<FoeBrain['step']>): boolean => i.strike || i.heavy || i.shot || i.rune || i.launch || i.move === 'charge';
  /** Step to the first frame `pred` holds; false if it never does. */
  function reach(b: FoeBrain, s: FoeSense, pred: (i: ReturnType<FoeBrain['step']>) => boolean, max = 40): boolean {
    for (let t = 0; t < max; t += s.dt) if (pred(b.step(s))) return true;
    return false;
  }

  it('every kind`s art is one of the four intents, by the plan`s table', () => {
    const want: Record<FoeKind, { art: MartialIntent; heavyArt?: MartialIntent }> = {
      bandit: { art: 'sweeping_flurry', heavyArt: 'heavy_smash' },
      acolyte: { art: 'qi_projectile', heavyArt: 'heavy_smash' },
      elder: { art: 'qi_projectile', heavyArt: 'heavy_smash' },
      wolf: { art: 'rushing_lunge' },
      boar: { art: 'rushing_lunge' },
    };
    expect(Object.keys(FOES).sort()).toEqual(Object.keys(want).sort());
    for (const k of Object.keys(FOES) as FoeKind[]) {
      const st = FOES[k];
      expect(MARTIAL_INTENTS, k).toContain(st.art);
      expect(st.art, k).toBe(want[k].art);
      expect(st.heavyArt, k).toBe(want[k].heavyArt);
      // A second art only where there is a second, crimson tell: the overhead, the Ground Rune.
      expect(st.heavyArt !== undefined, k).toBe((st.heavy ?? 0) > 0 || (st.runeEvery ?? 0) > 0);
    }
  });

  it('what is open follows the tell: the orb volley to its last orb, the rune cast, the whole of a boar`s run', () => {
    // An acolyte's third cast is the rune; the ones before are orbs. The art is up from the first lit frame.
    const a = new FoeBrain(FOES.acolyte, 0);
    const seen: MartialIntent[] = [];
    let cur: MartialIntent | null = null;
    for (let t = 0; t < 30 && seen.length < 3; t += 0.05) {
      const i = a.step(sense({ dist: 12 }));
      const art = foeArt(FOES.acolyte, i);
      expect(art !== null).toBe(i.telegraph > 0);
      if (art && !cur) seen.push(art);
      if (i.rune) expect(cur).toBe('heavy_smash');
      if (i.shot && i.telegraph > 0) expect(art).toBe('qi_projectile');
      cur = art;
    }
    expect(seen).toEqual(['qi_projectile', 'qi_projectile', 'heavy_smash']);
    // The Elder's volley: open across all three orbs (the last one leaves inside the grace).
    const e = new FoeBrain(FOES.elder, 0), w = new ArtWindow();
    let orbs = 0;
    for (let t = 0; t < 4; t += 0.05) {
      const i = e.step(sense({ dist: 14 }));
      w.track(foeArt(FOES.elder, i), 0.05);
      if (i.shot) {
        orbs++;
        expect(w.read()?.intent).toBe('qi_projectile');
      }
    }
    expect(orbs).toBe(3);
    // The boar: pawing, then the run itself, then nothing once it stands winded.
    const b = new FoeBrain(FOES.boar), bw = new ArtWindow();
    expect(foeArt(FOES.boar, b.step(sense({ dist: 30 })))).toBeNull();
    expect(foeArt(FOES.boar, b.step(sense({ dist: 10 })))).toBe('rushing_lunge');
    expect(reach(b, sense({ dist: 10 }), (i) => i.launch)).toBe(true);
    for (let t = 0; t < 0.5; t += 0.05) {
      const i = b.step(sense({ dist: 6 }));
      expect(i.move).toBe('charge');
      expect(foeArt(FOES.boar, i)).toBe('rushing_lunge');
      bw.track(foeArt(FOES.boar, i), 0.05);
      expect(bw.read()?.intent).toBe('rushing_lunge');
    }
    b.endCharge();
    let after = 0;
    for (; bw.read() && after < 2; after += 0.05) {
      const i = b.step(sense({ dist: 1 }));
      expect(foeArt(FOES.boar, i)).toBeNull();
      bw.track(null, 0.05);
    }
    expect(after).toBeLessThanOrEqual(COUNTER.grace + 0.051);
  });

  it('staggered out of its wind-up, no kind`s blow, orb, rune or charge follows', () => {
    const at: Record<FoeKind, FoeSense> = {
      bandit: sense({ dist: 1.5 }), wolf: sense({ dist: 1 }), boar: sense({ dist: 10 }), acolyte: sense({ dist: 12 }), elder: sense({ dist: 14 }),
    };
    for (const k of Object.keys(FOES) as FoeKind[]) {
      const st = FOES[k], s = at[k];
      const b = new FoeBrain(st, 0), w = new ArtWindow();
      expect(reach(b, s, (i) => i.telegraph > 0.4 && i.telegraph < 1), k).toBe(true);
      w.track(st.art, s.dt);
      expect(w.read()?.intent, k).toBe(st.art);
      // What `cancelArt` does to it.
      w.abort();
      b.stagger(PARRY);
      expect(w.read(), k).toBeNull();
      let stunned = 0;
      for (let t = 0; t < PARRY - 0.051; t += s.dt) {
        const i = b.step(s);
        w.track(foeArt(st, i), s.dt);
        expect(fires(i) || i.telegraph > 0, `${k} at ${t.toFixed(2)}`).toBe(false);
        expect(w.read(), k).toBeNull();
        if (i.stunned) stunned += s.dt;
      }
      expect(stunned, k).toBeGreaterThan(PARRY - 0.11);
      // It comes round and starts a NEW wind-up from the beginning.
      let first = -1;
      expect(reach(b, s, (i) => {
        if (first < 0 && i.telegraph > 0) first = i.telegraph;
        return fires(i);
      }), k).toBe(true);
      expect(first, k).toBeGreaterThan(0);
      expect(first, k).toBeLessThan(0.2);
    }
  });

  it('the crimson ones too: a bandit`s overhead and a rune cast are lost, and a volley stops at the orb it is on', () => {
    // The bandit's third blow is the overhead.
    const b = new FoeBrain(FOES.bandit, 0);
    expect(reach(b, sense({ dist: 1.5 }), (i) => i.heavyTell && i.telegraph > 0.4)).toBe(true);
    expect(b.committed).toBe(true);
    expect(foeArt(FOES.bandit, b.step(sense({ dist: 1.5 })))).toBe('heavy_smash');
    b.stagger(PARRY);
    expect(b.committed).toBe(false);
    for (let t = 0; t < PARRY - 0.051; t += 0.05) expect(fires(b.step(sense({ dist: 1.5 })))).toBe(false);
    // The acolyte's rune cast.
    const a = new FoeBrain(FOES.acolyte, 0);
    expect(reach(a, sense({ dist: 12 }), (i) => i.heavyTell && i.telegraph > 0.4)).toBe(true);
    a.stagger(PARRY);
    for (let t = 0; t < PARRY - 0.051; t += 0.05) expect(fires(a.step(sense({ dist: 12 })))).toBe(false);
    // The Elder, one orb into three: the other two never leave the staff.
    const e = new FoeBrain(FOES.elder, 0);
    expect(reach(e, sense({ dist: 14 }), (i) => i.shot)).toBe(true);
    e.stagger(PARRY);
    let more = 0;
    for (let t = 0; t < PARRY - 0.051; t += 0.05) if (e.step(sense({ dist: 14 })).shot) more++;
    expect(more).toBe(0);
    // And its next volley is a whole one again, from orb 0.
    const next: number[] = [];
    for (let t = 0; t < 12 && next.length < 3; t += 0.05) {
      const i = e.step(sense({ dist: 14 }));
      if (i.shot) next.push(i.shotIndex);
    }
    expect(next).toEqual([0, 1, 2]);
    // A boar stopped mid run does not run on.
    const r = new FoeBrain(FOES.boar);
    expect(reach(r, sense({ dist: 10 }), (i) => i.launch)).toBe(true);
    expect(r.step(sense({ dist: 8 })).move).toBe('charge');
    r.stagger(PARRY);
    const i = r.step(sense({ dist: 8 }));
    expect(i.move).toBe('none');
    expect(i.stunned).toBe(true);
  });
});

describe('road foes: who goes for what', () => {
  it('bandits: the runner goes for the bed, the others for the guard and whoever comes at them', () => {
    expect(choose({ kind: 'bandit', runner: true })).toEqual({ target: 'cart', errand: 'grab' });
    expect(choose({ kind: 'bandit', runner: true, dEscort: 8 })).toEqual({ target: 'cart', errand: 'grab' });
    // The guard at its elbow does not stop it: the other two are there to hold him.
    expect(choose({ kind: 'bandit', runner: true, dEscort: 1.5 })).toEqual({ target: 'cart', errand: 'grab' });
    expect(choose({ kind: 'bandit', runner: true, dPlayer: 3 })).toEqual({ target: 'player', errand: 'fight' });
    expect(choose({ kind: 'bandit', dEscort: 8 })).toEqual({ target: 'escort', errand: 'fight' });
    expect(choose({ kind: 'bandit', dPlayer: 10 })).toEqual({ target: 'player', errand: 'fight' });
    expect(choose({ kind: 'bandit', dPlayer: 26, aggro: true })).toEqual({ target: 'player', errand: 'fight' });
    // Nobody to fight: they all help themselves.
    expect(choose({ kind: 'bandit', dPlayer: 40 })).toEqual({ target: 'cart', errand: 'grab' });
  });

  it('cultists throw at whoever is in range; one acolyte walks in for a lot after the first volleys', () => {
    expect(choose({ kind: 'acolyte', dPlayer: 20 })).toEqual({ target: 'player', errand: 'fight' });
    expect(choose({ kind: 'acolyte', dEscort: 15 })).toEqual({ target: 'escort', errand: 'fight' });
    expect(choose({ kind: 'acolyte' })).toEqual({ target: 'driver', errand: 'fight' });
    expect(choose({ kind: 'elder' })).toEqual({ target: 'cart', errand: 'fight' });
    expect(choose({ kind: 'acolyte', runner: true, age: 2 })).toEqual({ target: 'driver', errand: 'fight' });
    expect(choose({ kind: 'acolyte', runner: true, age: ROAD_FOES.runnerDelay + 1 })).toEqual({ target: 'cart', errand: 'grab' });
    // The Elder does not run from a fight.
    expect(choose({ kind: 'elder', hpFrac: 0.05, dPlayer: 10 }).errand).toBe('fight');
  });

  it('wolves and the boar only harry: never a grab', () => {
    expect(choose({ kind: 'wolf' })).toEqual({ target: 'animal', errand: 'harry' });
    expect(choose({ kind: 'wolf', dPlayer: 12, aggro: true })).toEqual({ target: 'player', errand: 'fight' });
    expect(choose({ kind: 'wolf', dEscort: 3 })).toEqual({ target: 'escort', errand: 'fight' });
    expect(choose({ kind: 'boar' })).toEqual({ target: 'cart', errand: 'harry' });
    expect(choose({ kind: 'boar', dPlayer: 12, aggro: true })).toEqual({ target: 'player', errand: 'fight' });
    for (const kind of ['wolf', 'boar'] as const) {
      for (const runner of [false, true]) {
        for (const age of [0, 30]) {
          for (const dPlayer of [2, 20, Infinity]) expect(choose({ kind, runner, age, dPlayer }).errand).not.toBe('grab');
        }
      }
    }
  });

  it('anyone carrying, badly hurt or out of time turns for home', () => {
    for (const kind of Object.keys(FOES) as FoeKind[]) {
      expect(choose({ kind, carrying: true, dPlayer: 2 }).errand, kind).toBe('flee');
      expect(choose({ kind, over: true, dPlayer: 2 }).errand, kind).toBe('flee');
    }
    expect(choose({ kind: 'bandit', hpFrac: 0.2, dPlayer: 2 }).errand).toBe('flee');
    expect(choose({ kind: 'wolf', hpFrac: 0.3, dPlayer: 2 }).errand).toBe('flee');
    expect(choose({ kind: 'boar', hpFrac: 0.05, dPlayer: 2, aggro: true }).errand).toBe('fight');
  });

  it('a hand closes on the dearest lot on the bed, one lot at a time', () => {
    const lot = { grain: 12, bread: 12, wood: 12, ore: 12, iron: 4, tools: 2 };
    const cargo = { grain: 30, bread: 0, wood: 5, ore: 0, iron: 3, tools: 0 } as never;
    const out = { good: 'grain' as const, qty: 0 };
    expect(pickLot(cargo, lot, TRADE_GOODS, out)).toBe(true);
    expect(out).toEqual({ good: TRADE_GOODS.filter((g) => (cargo as Record<string, number>)[g] > 0).pop(), qty: 3 });
    expect(pickLot({ grain: 30, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0 } as never, lot, TRADE_GOODS, out)).toBe(true);
    expect(out).toEqual({ good: 'grain', qty: 12 });
    expect(pickLot({ grain: 0, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0 } as never, lot, TRADE_GOODS, out)).toBe(false);
    expect(GRAB.seconds).toBeGreaterThan(0.5);
  });
});

describe('road foes: how it ends', () => {
  it('judges a fight', () => {
    expect(fightVerdict(tally({ present: 2 }))).toBe('fight');
    expect(fightVerdict(tally({ present: 2, playerDist: ROAD_FOES.abandon + 1 }))).toBe('abandon');
    expect(fightVerdict(tally({ beaten: 3 }))).toBe('repelled');
    expect(fightVerdict(tally({ beaten: 2, lootGone: 1 }))).toBe('robbed');
    expect(fightVerdict(tally({ lootGone: 1, timedOut: true }))).toBe('robbed');
    // They broke off untouched and empty-handed: what nobody stopped is the dice's to decide.
    expect(fightVerdict(tally({ timedOut: true }))).toBe('abandon');
    expect(fightVerdict(tally({ timedOut: true, beaten: 1 }))).toBe('repelled');
    expect(fightVerdict(tally({ harass: true, timedOut: true }))).toBe('harried');
    expect(fightVerdict(tally({ harass: true, beaten: 1 }))).toBe('repelled');
    expect(fightVerdict(tally({ harass: true, timedOut: true, beaten: 1 }))).toBe('repelled');
  });

  it('says it to the realm in the realm\'s words', () => {
    expect(verdictReport(7, 'fight')).toBeNull();
    expect(verdictReport(7, 'repelled')).toEqual({ type: 'ambushOver', id: 7, repelled: true });
    expect(verdictReport(7, 'robbed')).toEqual({ type: 'ambushOver', id: 7, repelled: false });
    expect(verdictReport(7, 'harried')).toEqual({ type: 'ambushOver', id: 7, repelled: false });
    expect(verdictReport(7, 'abandon')).toEqual({ type: 'ambushAbandon', id: 7 });
  });

  it('lays a blow on a cart to the right hand', () => {
    expect(strikeBy('monster')).toBe('foe');
    expect(strikeBy('player')).toBe('player');
    expect(strikeBy(undefined)).toBe('player');
    expect(strikeBy('guard')).toBeNull();
    expect(strikeBy('world')).toBeNull();
  });

  it('labels the alarm by what is on which road', () => {
    expect(ambushLabel('bandits', 'Trade Road')).toBe('Ambush on the Trade Road');
    expect(ambushLabel('cultists', 'Trade Road')).toBe('Ambush on the Trade Road');
    expect(ambushLabel('wolves', 'Ford Track')).toBe('Wolves on the Ford Track');
    expect(ambushLabel('boar', '')).toBe('Boar on the road');
    expect(ambushToast('bandits', 3, carrierPhrase('cart', 'Green Banner'), 'Trade Road')).toBe('AMBUSH ON THE TRADE ROAD · 3 bandits on the Green Banner');
    expect(ambushToast('wolves', 1, carrierPhrase('cart', 'Red Anvil'), 'Trade Road')).toBe('WOLVES ON THE TRADE ROAD · 1 wolf on the Red Anvil');
    // A man is not a cart's banner: no article before the peddler's name.
    expect(ambushToast('boar', 1, carrierPhrase('peddler', 'Old Pan the Peddler'), 'Trade Road')).toBe('BOAR ON THE TRADE ROAD · a spirit boar on Old Pan the Peddler');
    expect(carrierPhrase('courier', 'Emerald Hollow Courier')).toBe('the Emerald Hollow Courier');
    expect(carrierPhrase(undefined, undefined)).toBe('the cart');
  });

  it('one alert at a time: a raid where you stand, else the nearest, else the latest', () => {
    const raid = (here: boolean, distance: number, since = 0): AlertChoice => ({ kind: 'raid', here, distance, since });
    const amb = (distance: number, since = 0): AlertChoice => ({ kind: 'ambush', here: false, distance, since });
    expect(pickAlert([])).toBe(-1);
    expect(pickAlert([amb(40)])).toBe(0);
    expect(pickAlert([raid(true, 90), amb(20)])).toBe(0);
    expect(pickAlert([amb(20), raid(true, 90)])).toBe(1);
    // A raid on some other town is weighed by distance like anything else.
    expect(pickAlert([raid(false, 300), amb(60)])).toBe(1);
    expect(pickAlert([raid(false, 50), amb(60)])).toBe(0);
    expect(pickAlert([amb(80, 1), amb(30, 0)])).toBe(1);
    expect(pickAlert([amb(30, 1), amb(30, 5)])).toBe(1);
    // The bell tolls at once for a new ambush and falls silent with it.
    const bell = new BellSchedule();
    expect(bell.update(0.016, null)).toBe(false);
    expect(bell.update(0.016, 3)).toBe(true);
    expect(bell.update(0.016, 3)).toBe(false);
    expect(bell.update(0.016, null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------- the protocol, against the real sim

type Ended = Extract<WorldEvent, { type: 'ambushEnded' }>;

/** A realm where the road is rough for one kind of camp only, run until that kind has a cart held. */
function ambushed(kind: CampKind, seed = 21): { w: WorldSim; a: Ambush; c: Caravan; camp: Camp } {
  const spec = defaultWorldSpec();
  const pct = { bandits: 0, cultists: 0, wolves: 0, boar: 0 };
  pct[kind] = 60;
  spec.rules = { threats: { ambushPct: pct, quietDays: 0 } };
  const w = createWorldSim({ seed, spec });
  const S = w.state;
  // One on a cart with something on its bed (an empty cart going home is ambushed too).
  const laden = (): Ambush | undefined => S.ambushes.find((x) => TRADE_GOODS.some((g) => (S.caravans.find((k) => k.id === x.caravan)?.cargo[g] ?? 0) > 0));
  for (let m = 0; m < 20 * 1440 && !laden(); m++) w.tick(1);
  const a = laden()!;
  expect(a, `a ${kind} ambush on a laden cart within twenty days`).toBeTruthy();
  const c = S.caravans.find((x) => x.id === a.caravan)!;
  const camp = S.camps.find((x) => x.id === a.camp)!;
  expect(camp.kind).toBe(kind);
  // The player is standing at the cart.
  w.setPlayerPos(a.x, a.z);
  w.drainEvents();
  expectHonest(w, 'at the ambush');
  return { w, a, c, camp };
}

const cargoOf = (c: Caravan): number => TRADE_GOODS.reduce((n, g) => n + c.cargo[g], 0);
const stashOf = (camp: Camp): number => TRADE_GOODS.reduce((n, g) => n + camp.stash.goods[g], 0);
function ended(w: WorldSim, id: number): Ended | undefined {
  return w.drainEvents().find((e): e is Ended => e.type === 'ambushEnded' && e.id === id);
}

/** The layer's own judgement of a finished fight, sent as it would send it. */
function conclude(w: WorldSim, id: number, t: Partial<FightTally>): void {
  const r = verdictReport(id, fightVerdict(tally(t)));
  expect(r).not.toBeNull();
  w.report(r!);
}

describe('road foes: a live ambush, scripted through the reports', () => {
  it('repelled: every bandit cut down, nothing lost, the cart drives on', () => {
    const { w, a, c, camp } = ambushed('bandits');
    const S = w.state, load = cargoOf(c), purse = c.purse, strength = camp.strength, foes = a.foes;
    w.report({ type: 'ambushLive', id: a.id });
    expect(a.live).toBe(true);
    expect(a.resolveAt).toBeGreaterThan(S.minute + 60);
    // The fight runs a minute or two of realm time; one falls, then another...
    for (let i = 0; i < foes; i++) {
      w.tick(1);
      expect(S.ambushes.includes(a), `still on before foe ${i}`).toBe(true);
      w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true, ambush: a.id });
    }
    // The last one down ends it in the sim (or clears the camp, which ends it too).
    expect(S.ambushes.includes(a)).toBe(false);
    const e = ended(w, a.id);
    expect(e).toBeTruthy();
    expect(e!.robbed).toBe(false);
    expect(e!.live).toBe(true);
    expect(cargoOf(c)).toBe(load);
    expect(c.purse).toBe(purse);
    expect(camp.strength).toBe(strength - foes);
    expectHonest(w, 'repelled');
    // A report that comes late (the layer had not heard yet) changes nothing.
    w.report({ type: 'ambushOver', id: a.id, repelled: true });
    w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
    expectHonest(w, 'repelled, late reports');
    expect(c.ambush).toBe(0);
    for (let m = 0; m < 600; m++) w.tick(1);
    expectHonest(w, 'repelled, ten hours on');
  });

  it('repelled by driving them off: the layer\'s verdict ends it, and what was grabbed and won back is back', () => {
    const { w, a, c, camp } = ambushed('bandits', 22);
    const S = w.state, load = cargoOf(c), stash = stashOf(camp);
    w.report({ type: 'ambushLive', id: a.id });
    const lot = { good: 'grain' as (typeof TRADE_GOODS)[number], qty: 0 };
    expect(pickLot(c.cargo, S.trade.lot, TRADE_GOODS, lot), 'the cart carries something').toBe(true);
    w.report({ type: 'cargoGrabbed', caravan: c.id, good: lot.good, qty: lot.qty, by: 'foe', camp: camp.id });
    expect(cargoOf(c)).toBe(load - lot.qty);
    expect(stashOf(camp)).toBe(stash + lot.qty);
    expectHonest(w, 'a lot on a bandit\'s back');
    // The carrier is cut down: the lot goes back on the bed.
    w.report({ type: 'cargoRecovered', caravan: c.id, good: lot.good, qty: lot.qty, camp: camp.id });
    expect(cargoOf(c)).toBe(load);
    expect(stashOf(camp)).toBe(stash);
    if (a.foes > 1) {
      w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true, ambush: a.id });
      expect(S.ambushes.includes(a)).toBe(true);
      // The rest ran hurt.
      conclude(w, a.id, { beaten: a.foes });
    } else w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true, ambush: a.id });
    expect(S.ambushes.includes(a)).toBe(false);
    const e = ended(w, a.id)!;
    expect(e.robbed).toBe(false);
    expect(cargoOf(c)).toBe(load);
    expectHonest(w, 'driven off');
  });

  it('robbed: a lot carried off stands as the robbery, and the purse pays its share', () => {
    const { w, a, c, camp } = ambushed('bandits', 23);
    const S = w.state, load = cargoOf(c), purse = c.purse, stashGoods = stashOf(camp), stashCoin = camp.stash.coin, strength = camp.strength;
    w.report({ type: 'ambushLive', id: a.id });
    const lot = { good: 'grain' as (typeof TRADE_GOODS)[number], qty: 0 };
    expect(pickLot(c.cargo, S.trade.lot, TRADE_GOODS, lot)).toBe(true);
    w.report({ type: 'cargoGrabbed', caravan: c.id, good: lot.good, qty: lot.qty, by: 'foe', camp: camp.id });
    w.tick(1);
    // The carrier got away up the trail; the others broke off when their time ran out.
    conclude(w, a.id, { lootGone: 1, timedOut: true });
    expect(S.ambushes.includes(a)).toBe(false);
    const e = ended(w, a.id)!;
    expect(e.robbed).toBe(true);
    expect(e.goods[lot.good]).toBe(lot.qty);
    // Only what a hand closed on left the bed: the dice took no second helping.
    expect(cargoOf(c)).toBe(load - lot.qty);
    expect(stashOf(camp)).toBe(stashGoods + lot.qty);
    expect(c.purse).toBe(purse - e.coin);
    expect(camp.stash.coin).toBe(stashCoin + e.coin);
    expect(e.coin).toBeLessThanOrEqual(S.rules.threats.robCoinMax);
    expect(camp.strength).toBe(strength);
    expectHonest(w, 'robbed');
    // Too late to win it back on the road; the camp's stash is where it is now.
    for (let m = 0; m < 300; m++) w.tick(1);
    expectHonest(w, 'robbed, five hours on');
  });

  it('abandoned: the player walks away and the dice decide within a minute', () => {
    const { w, a, c } = ambushed('bandits', 24);
    const S = w.state;
    w.report({ type: 'ambushLive', id: a.id });
    w.tick(3);
    expect(S.ambushes.includes(a)).toBe(true);
    conclude(w, a.id, { present: 3, playerDist: ROAD_FOES.abandon + 5 });
    expect(a.live).toBe(false);
    w.drainEvents();
    w.tick(2);
    expect(S.ambushes.includes(a)).toBe(false);
    const e = ended(w, a.id)!;
    expect(e.live).toBe(false);
    expectHonest(w, 'abandoned');
    expect(c.ambush).toBe(0);
    for (let m = 0; m < 300; m++) w.tick(1);
    expectHonest(w, 'abandoned, five hours on');
  });

  it('backstop: a live fight nobody reports on is ended by the sim', () => {
    const { w, a, c } = ambushed('bandits', 25);
    const S = w.state, load = cargoOf(c), max = S.rules.threats.ambushLiveMaxMin;
    w.report({ type: 'ambushLive', id: a.id });
    let seen: Ended | undefined;
    for (let m = 0; m <= max + 2 && !seen; m++) {
      w.tick(1);
      seen = ended(w, a.id);
    }
    expect(seen, 'ended inside the live limit').toBeTruthy();
    expect(S.ambushes.includes(a)).toBe(false);
    // Nothing was grabbed, so nothing was lost.
    expect(seen!.robbed).toBe(false);
    expect(cargoOf(c)).toBe(load);
    expectHonest(w, 'backstop');
    // The verdict the layer would have sent a frame later falls on deaf ears.
    w.report({ type: 'ambushOver', id: a.id, repelled: false });
    w.report({ type: 'ambushAbandon', id: a.id });
    expect(cargoOf(c)).toBe(load);
    expectHonest(w, 'backstop, late reports');
  });

  it('wolves harry: the cart is held, nothing is taken, a grab is refused', () => {
    const { w, a, c, camp } = ambushed('wolves', 26);
    const S = w.state, load = cargoOf(c), purse = c.purse;
    expect(a.harass).toBe(true);
    w.report({ type: 'ambushLive', id: a.id });
    // A wolf has no hands: the sim refuses what the layer never sends.
    const lot = { good: 'grain' as (typeof TRADE_GOODS)[number], qty: 0 };
    if (pickLot(c.cargo, S.trade.lot, TRADE_GOODS, lot)) w.report({ type: 'cargoGrabbed', caravan: c.id, good: lot.good, qty: lot.qty, by: 'foe', camp: camp.id });
    expect(cargoOf(c)).toBe(load);
    w.report({ type: 'caravanStruck', id: c.id, by: 'foe' });
    w.tick(1);
    conclude(w, a.id, { harass: true, timedOut: true });
    expect(S.ambushes.includes(a)).toBe(false);
    const e = ended(w, a.id)!;
    expect(e.robbed).toBe(false);
    expect(cargoOf(c)).toBe(load);
    expect(c.purse).toBe(purse);
    expect(c.heldUntil).toBeGreaterThan(S.minute);
    expectHonest(w, 'harried');
    // The cart is let go again inside the realm's own limit.
    for (let m = 0; m < S.rules.threats.maxDelayMin + S.rules.threats.harassDelayMin + 5; m++) w.tick(1);
    expect(c.heldUntil).toBeLessThanOrEqual(S.minute);
    expectHonest(w, 'harried, on its way');
  });

  it('a camp assault: the garrison falls, the camp is cleared and its stash goes home', () => {
    const { w, a, c, camp } = ambushed('bandits', 27);
    const S = w.state;
    // Let this ambush rob the cart first, so there is a stash worth the walk.
    w.report({ type: 'ambushLive', id: a.id });
    const lot = { good: 'grain' as (typeof TRADE_GOODS)[number], qty: 0 };
    expect(pickLot(c.cargo, S.trade.lot, TRADE_GOODS, lot)).toBe(true);
    w.report({ type: 'cargoGrabbed', caravan: c.id, good: lot.good, qty: lot.qty, by: 'foe', camp: camp.id });
    conclude(w, a.id, { lootGone: 1, timedOut: true });
    expect(stashOf(camp)).toBeGreaterThan(0);
    w.drainEvents();
    w.setPlayerPos(camp.site.x, camp.site.z);
    w.report({ type: 'campAssaulted', camp: camp.id });
    expect(camp.known).toBe(true);
    expect(camp.assaultUntil).toBeGreaterThan(S.minute);
    const garrison = garrisonSize(camp.strength, 0);
    expect(garrison).toBeGreaterThan(0);
    for (let i = 0; i < garrison; i++) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
    expect(camp.strength).toBe(0);
    const cleared = w.drainEvents().find((e): e is Extract<WorldEvent, { type: 'campCleared' }> => e.type === 'campCleared');
    expect(cleared).toBeTruthy();
    expect(cleared!.by).toBe('player');
    expect(cleared!.returnedGoods[lot.good]).toBe(lot.qty);
    // It went home to its owners, not into the player's pack.
    expect(stashOf(camp)).toBe(0);
    expect(camp.stash.coin).toBe(0);
    expect(TRADE_GOODS.reduce((n, g) => n + S.player.pack[g], 0)).toBe(0);
    expectHonest(w, 'camp cleared');
    // One more body than the sim had fighters changes nothing.
    w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
    expect(camp.strength).toBe(0);
    expectHonest(w, 'camp cleared, one report too many');
  });
});

describe('road foes: the beasts on the dojo trail belong to no camp', () => {
  it('are the road`s own wolf and boar', () => {
    const kinds = new Set(TRAIL_PACKS.flatMap((p) => p.foes));
    expect([...kinds].sort()).toEqual(['boar', 'wolf']);
    expect(FOES.wolf.brain).toBe('melee');
    expect(FOES.boar.brain).toBe('charger');
    expect(TRAIL_PACKS.reduce((n, p) => n + p.foes.length, 0)).toBeGreaterThan(ROAD_FOES.maxFoes);
    for (const p of TRAIL_PACKS) expect(p.foes.length).toBeLessThanOrEqual(ROAD_FOES.maxFoes);
  });

  it('a kill reported for no camp moves no coin, no goods, no camp and no ambush', () => {
    const { w, a, c, camp } = ambushed('wolves');
    const S = w.state;
    w.report({ type: 'ambushLive', id: a.id });
    w.drainEvents();
    const all = (): string => JSON.stringify({ camps: S.camps, ambushes: S.ambushes, caravans: S.caravans, player: S.player, wilds: S.wilds });
    const before = all(), load = cargoOf(c), strength = camp.strength;
    for (let i = 0; i < 7; i++) w.report({ type: 'foeSlain', camp: -1, byPlayer: true });
    expect(all()).toBe(before);
    expect(cargoOf(c)).toBe(load);
    expect(camp.strength).toBe(strength);
    expect(w.drainEvents()).toEqual([]);
    expect(S.ambushes.includes(a)).toBe(true);
    expectHonest(w, 'pack beasts cut down beside a live ambush');
  });
});

describe('road foes: the outlaw raid, scripted through the reports', () => {
  it('a struck cart makes an outlaw once a day; lots go to the pack, the purse to the player', () => {
    const spec = defaultWorldSpec();
    spec.rules = { threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
    const w = createWorldSim({ seed: 31, spec });
    const S = w.state;
    let c: Caravan | undefined;
    for (let m = 0; m < 6 * 1440 && !c; m++) {
      w.tick(1);
      c = S.caravans.find((x) => x.phase !== 'idle' && x.purse > 0 && cargoOf(x) > 0 && x.boxTrip !== x.tripStart);
    }
    expect(c, 'a loaded cart on the road').toBeTruthy();
    const cart = c!;
    w.setPlayerPos(cart.x, cart.z);
    w.drainEvents();
    const town = w.settlements[S.player.settlement].sim.state;
    const heat0 = town.crime.heat, robberies0 = S.stats.playerRobberies;
    // The layer reports the first blow of the day, and only that one.
    const struck = new Map<number, number>();
    const strike = (): void => {
      const day = dayOf(S.minute);
      if (struck.get(cart.id) === day) return;
      struck.set(cart.id, day);
      w.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
    };
    strike();
    strike();
    strike();
    expect(S.stats.playerRobberies).toBe(robberies0 + 1);
    expect(town.crime.heat).toBe(heat0 + S.rules.threats.robHeat);
    expect(cart.outlawDay).toBe(dayOf(S.minute));
    // One lot per interaction, dearest first, until the bed is bare.
    const lot = { good: 'grain' as (typeof TRADE_GOODS)[number], qty: 0 };
    const load = cargoOf(cart);
    let lifted = 0, hands = 0;
    while (pickLot(cart.cargo, S.trade.lot, TRADE_GOODS, lot) && hands < 40) {
      const before = S.player.pack[lot.good];
      w.report({ type: 'cargoGrabbed', caravan: cart.id, good: lot.good, qty: lot.qty, by: 'player' });
      expect(S.player.pack[lot.good]).toBe(before + lot.qty);
      lifted += lot.qty;
      hands++;
    }
    expect(lifted).toBe(load);
    expect(cargoOf(cart)).toBe(0);
    // Robbing the same cart again that day adds no second count of heat.
    expect(town.crime.heat).toBe(heat0 + S.rules.threats.robHeat);
    const coin0 = town.player.coin, purse0 = cart.purse;
    w.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
    const took = purse0 - cart.purse;
    expect(took).toBeGreaterThan(0);
    expect(took).toBeLessThanOrEqual(S.rules.threats.robCoinMax);
    expect(town.player.coin).toBe(coin0 + took);
    // The purse opens once a trip.
    w.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
    expect(cart.purse).toBe(purse0 - took);
    const robbed = w.drainEvents().filter((e) => e.type === 'caravanRobbed');
    expect(robbed.length).toBe(hands + 1);
    expectHonest(w, 'the player robbed a cart');
    for (let m = 0; m < 2 * 1440; m++) w.tick(1);
    expectHonest(w, 'two days after the robbery');
  });
});
