/**
 * M1 enemies: the swordsman's craft (strafe, block, heavy) in the guard brain and the road-foe
 * brain, the duelist profile and its bout rules, the cultists' Ground Rune and blink, the Stone
 * Guardian's pattern selector and its new attacks, and beasts that react to a blow by its weight.
 * M2 readable counters, enemy side: every art carries a martial intent, is open while its tell
 * shows, and is lost when it is knocked out of the fighter.
 * Everything here is pure: no three.js scene, no world, no dice.
 */
import { describe, expect, it } from 'vitest';
import { ArtWindow, COUNTER } from '../src/combat/counterMath';
import { TELL_MIN } from '../src/combat/gfx';
import { IMPACT, Stance, hitOf } from '../src/combat/impact';
import { BLOCK_ARC_COS, BlockTimer, CRAFT, StrafeSide, bareHit, strafePoint, strafeRadial, wantsHeavy } from '../src/npc/fightCraft';
import { GUARD, GUARD_ARTS, GuardBrain, type GuardSense } from '../src/npc/GuardBrain';
import {
  GOBLIN, GUARDIAN, GUARDIAN_ARTS, GUARDIAN_PATTERNS, GoblinBrain, GuardianBrain, SLINGER, SlingerBrain, createPatternMemory, guardianBand, guardianCandidates, inAnnulus,
  inSweep, pickPattern, stompGapWidth, stompHits, stompRadius, stompSpent,
  type GuardianBand, type GuardianPattern, type Sense,
} from '../src/npc/monsters/brains';
import {
  BLINK, DUELIST, FOES, FOE_STRAFE, FoeBrain, RUNE, blinkSpots, dueRunes, foeArt, inRune, placeRune, runeFrac, runeSpot,
  type FoeSense, type RuneHazard,
} from '../src/npc/realm/roadFoeMath';
import { BOUT, boutVerdict } from '../src/npc/society/duelMath';
import { MARTIAL_INTENTS, type MartialIntent } from '../src/sim/techniques/intents';

const DT = 1 / 60;

// ------------------------------------------------------------------ the craft itself

describe('fightCraft: strafe', () => {
  it('the side comes from id parity and flips every 1.8 s of circling', () => {
    expect(new StrafeSide(3).side).toBe(1);
    expect(new StrafeSide(4).side).toBe(-1);
    const c = new StrafeSide(3);
    let flips = 0, last: number = c.side, firstFlip = -1;
    for (let i = 0, t = 0; i < 60 * 6; i++, t += DT) {
      const side = c.step(DT, false);
      if (side !== last) {
        flips++;
        if (firstFlip < 0) firstFlip = t;
        last = side;
      }
    }
    expect(CRAFT.strafeFlip).toBe(1.8);
    expect(firstFlip).toBeGreaterThan(1.8 - 3 * DT);
    expect(firstFlip).toBeLessThan(1.8 + 3 * DT);
    expect(flips).toBe(3); // 1.8, 3.6, 5.4
  });

  it('a failed wall probe flips the side at once', () => {
    const c = new StrafeSide(2);
    expect(c.step(DT, false)).toBe(-1);
    expect(c.step(DT, true)).toBe(1);
    expect(c.step(DT, false)).toBe(1);
  });

  it('holds the 3.0 to 4.5 band: backs off when too close, closes in when too far', () => {
    expect(strafeRadial(2)).toBe(1);
    expect(strafeRadial(3.0)).toBe(0);
    expect(strafeRadial(4.5)).toBe(0);
    expect(strafeRadial(6)).toBe(-1);
    // A step in the band keeps the range; the two sides go opposite ways round.
    const a = strafePoint(4, 0, 0, 0, 1, 0, { x: 0, z: 0 }), b = strafePoint(4, 0, 0, 0, -1, 0, { x: 0, z: 0 });
    expect(a.z).toBeCloseTo(-b.z, 6);
    expect(Math.abs(a.z)).toBeCloseTo(CRAFT.strafeStep, 6);
    expect(Math.hypot(strafePoint(2, 0, 0, 0, 1, 1, { x: 0, z: 0 }).x, 0)).toBeGreaterThan(2);
  });
});

describe('fightCraft: block', () => {
  it('is raised when a swing starts inside reach, and only then', () => {
    const idle = new BlockTimer();
    for (let i = 0; i < 60; i++) expect(idle.step(DT, true, 99, true)).toBe(false);
    const far = new BlockTimer();
    expect(far.step(DT, true, 0, false)).toBe(false); // a swing out of reach is not worth a block
    const busy = new BlockTimer();
    expect(busy.step(DT, false, 0, true)).toBe(false); // mid attack, staggered
    const b = new BlockTimer();
    expect(b.step(DT, true, 0, true)).toBe(true);
  });

  it('is held 1.2 s at most, then takes 2.5 s to come back', () => {
    const b = new BlockTimer();
    let held = 0, age = 0;
    // A player who never stops swinging (a fresh swing every 0.28 s).
    const swing = () => {
      age += DT;
      if (age >= 0.28) age = 0;
      return age;
    };
    expect(b.step(DT, true, 0, true)).toBe(true);
    while (b.step(DT, true, swing(), true)) held += DT;
    expect(CRAFT.blockHold).toBe(1.2);
    expect(held).toBeGreaterThan(1.2 - 3 * DT);
    expect(held).toBeLessThan(1.2 + 3 * DT);
    // Down: the swings keep coming, and it stays down for the re-arm.
    let down = 0;
    while (!b.step(DT, true, swing(), true) && down < 10) down += DT;
    expect(CRAFT.blockRearm).toBe(2.5);
    expect(down).toBeGreaterThanOrEqual(2.5 - 3 * DT);
    expect(down).toBeLessThan(2.5 + 0.28 + 3 * DT); // back up on the first fresh swing after it
  });

  it('drops when the swings stop', () => {
    const b = new BlockTimer();
    b.step(DT, true, 0, true);
    let t = 0, age = 0;
    while (b.step(DT, true, (age += DT), true)) t += DT;
    expect(t).toBeLessThan(CRAFT.swingLinger + 3 * DT);
    expect(b.cooldown).toBe(CRAFT.blockRearm);
  });

  it('covers the frontal 120 degrees: 20 % damage and x1.5 Strain in front, a clean hit from behind', () => {
    const at = { x: 0, y: 1, z: 0 };
    const make = () => {
      const s = new Stance(GUARD.maxStrain, CRAFT.blockFrac, BLOCK_ARC_COS);
      s.blocking = true;
      s.facing = 0; // looks down -Z
      return s;
    };
    const from = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180) * 3, y: 1, z: -Math.cos((deg * Math.PI) / 180) * 3 });
    const hit = (deg: number) => make().take(hitOf(20, { weight: 'medium', strain: 10, from: from(deg) }, at), at, 100);
    const front = hit(0);
    expect(front.blocked).toBe(true);
    expect(front.damage).toBeCloseTo(20 * 0.2, 6);
    expect(front.strainAfter).toBeCloseTo(10 * IMPACT.blockStrain, 6);
    expect(IMPACT.blockStrain).toBe(1.5);
    expect(hit(55).blocked).toBe(true);
    expect(hit(-55).blocked).toBe(true);
    expect(hit(65).blocked).toBe(false);
    const back = hit(180);
    expect(back.blocked).toBe(false);
    expect(back.damage).toBeCloseTo(20, 6);
    expect(back.react).toBe('reel');
  });

  it('a Guard Break follows enough blocked Strain, and a Perfect Parry adds its own', () => {
    const at = { x: 0, y: 1, z: 0 };
    const s = new Stance(GUARD.maxStrain, CRAFT.blockFrac, BLOCK_ARC_COS);
    s.blocking = true;
    let react = 'none', hits = 0;
    while (react !== 'guardBreak' && hits < 20) {
      react = s.take(hitOf(28, { weight: 'medium', strain: 14, from: { x: 0, y: 1, z: -3 } }, at), at, 100).react;
      hits++;
    }
    expect(react).toBe('guardBreak');
    expect(hits).toBe(Math.ceil(GUARD.maxStrain / (14 * IMPACT.blockStrain)));
    expect(s.staggered).toBeCloseTo(IMPACT.guardBreakStagger, 6);
    const p = new Stance(GUARD.maxStrain, CRAFT.blockFrac, BLOCK_ARC_COS);
    expect(p.parried()).toBe('stagger');
    expect(p.strain).toBe(IMPACT.parryStrain);
  });

  it('the heavy comes after two normal attacks, or at once against a held shield', () => {
    expect(wantsHeavy(0, false)).toBe(false);
    expect(wantsHeavy(1, false)).toBe(false);
    expect(wantsHeavy(2, false)).toBe(true);
    expect(wantsHeavy(0, true)).toBe(true);
  });
});

// ------------------------------------------------------------------ guards

describe('guard brain: strafe, block, overhead', () => {
  const sense = (over: Partial<GuardSense> = {}): GuardSense => ({ dt: DT, mode: 'hostile', dist: 1.8, dy: 0, visible: true, airborne: false, onGround: true, ...over });

  /** Run for `seconds`, logging each attack as it lands and each wind-up's length. */
  function fight(b: GuardBrain, seconds: number, s: () => GuardSense) {
    const landed: string[] = [], tells: { kind: string; seconds: number }[] = [];
    let kind = 'none', tell = 0, strafed = 0, blocked = 0;
    const sides = new Set<number>();
    for (let i = 0; i < seconds * 60; i++) {
      const it = b.step(s());
      if (it.telegraph !== 'none') {
        kind = it.telegraph;
        tell += DT;
      }
      if (it.thrust || it.heavy || it.bolt) {
        landed.push(it.heavy ? 'heavy' : it.thrust ? 'thrust' : 'bolt');
        tells.push({ kind, seconds: tell });
        tell = 0;
      }
      if (it.move === 'strafe') {
        strafed += DT;
        sides.add(it.strafeSide);
      }
      if (it.block) blocked += DT;
    }
    return { landed, tells, strafed, blocked, sides };
  }

  it('two thrusts, then the crimson overhead, and round again', () => {
    const r = fight(new GuardBrain(1), 20, () => sense());
    expect(r.landed.slice(0, 6)).toEqual(['thrust', 'thrust', 'heavy', 'thrust', 'thrust', 'heavy']);
  });

  it('against a held shield the overhead comes first', () => {
    const r = fight(new GuardBrain(1), 6, () => sense({ shielding: true }));
    expect(r.landed[0]).toBe('heavy');
    expect(r.landed.every((k) => k === 'heavy')).toBe(true);
  });

  it('no wind-up is shorter than the telegraph floor: 0.45 s thrust, 0.8 s overhead, 0.6 s bolt', () => {
    const r = fight(new GuardBrain(1), 20, () => sense());
    for (const t of r.tells) {
      if (t.kind === 'heavy') {
        expect(t.seconds).toBeGreaterThanOrEqual(TELL_MIN.heavy);
        expect(t.seconds).toBeCloseTo(CRAFT.heavyTelegraph, 1);
      } else {
        expect(t.seconds).toBeGreaterThanOrEqual(TELL_MIN.normal);
        expect(t.seconds).toBeCloseTo(GUARD.thrustTelegraph, 1);
      }
    }
    expect(GUARD.thrustTelegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(GUARD.boltTelegraph).toBe(0.6);
    expect(CRAFT.heavyTelegraph).toBe(0.8);
    expect(CRAFT.heavyRecover).toBe(0.9);
    expect(CRAFT.heavyKnock).toBe(8);
    expect(GUARD.heavyDamage).toBe(18);
  });

  it('circles between blows, and changes side when the step runs into a wall', () => {
    // One spell of circling (1.4 s) after his first blow: an odd id goes one way, an even id the other.
    const open = fight(new GuardBrain(1), 12, () => sense());
    expect(open.strafed).toBeGreaterThan(2);
    expect([...fight(new GuardBrain(1), 2.2, () => sense()).sides]).toEqual([1]);
    expect([...fight(new GuardBrain(2), 2.2, () => sense()).sides]).toEqual([-1]);
    // Circling adds up over the spells: after 1.8 s of it the side has changed.
    expect(open.sides.size).toBe(2);
    const walled = fight(new GuardBrain(1), 2.2, () => sense({ strafeBlocked: true }));
    expect(walled.sides.size).toBe(2);
  });

  it('raises the block on a swing inside reach, holds it 1.2 s at most, and needs 2.5 s to raise it again', () => {
    const b = new GuardBrain(2);
    let age = 99, t = 0;
    const ups: number[] = [], downs: number[] = [];
    let up = false;
    // Out of his reach, inside the player's: he closes in while the player swings without a pause.
    for (let i = 0; i < 60 * 8; i++, t += DT) {
      age = age >= 0.28 ? 0 : age + DT;
      const it = b.step(sense({ dist: 4, swingAge: age }));
      if (it.block && !up) ups.push(t);
      if (!it.block && up) downs.push(t);
      up = it.block;
      if (it.block) {
        expect(it.move).toBe('none');
        expect(it.telegraph).toBe('none');
        expect(b.state).toBe('block');
      }
    }
    expect(ups.length).toBeGreaterThanOrEqual(2);
    expect(downs[0] - ups[0]).toBeLessThanOrEqual(CRAFT.blockHold + 3 * DT);
    expect(ups[1] - downs[0]).toBeGreaterThanOrEqual(CRAFT.blockRearm - 3 * DT);
  });

  it('no block against a swing out of reach, and none in a raid (guards against monsters keep their old drill)', () => {
    const far = fight(new GuardBrain(2), 4, () => sense({ dist: 9, swingAge: 0 }));
    expect(far.blocked).toBe(0);
    const raid = fight(new GuardBrain(2), 12, () => sense({ mode: 'raid', swingAge: 0, shielding: true }));
    expect(raid.blocked).toBe(0);
    expect(raid.strafed).toBe(0);
    expect(raid.landed).not.toContain('heavy');
    expect(raid.landed.length).toBeGreaterThan(4);
  });

  it('a reel still lets the block come up; a parry stagger or a Guard Break does not', () => {
    const a = new GuardBrain(2);
    a.step(sense({ dist: 4 }));
    a.reel(IMPACT.reactTime.medium);
    expect(a.step(sense({ dist: 4, swingAge: 0 })).block).toBe(true);
    const b = new GuardBrain(2);
    b.step(sense({ dist: 4 }));
    b.stagger(IMPACT.parryStagger);
    expect(b.step(sense({ dist: 4, swingAge: 0 })).block).toBe(false);
    expect(b.state).toBe('stagger');
  });
});

// ------------------------------------------------------------------ bandits and duelists

describe('road-foe brain: the swordsman (bandit, duelist)', () => {
  const sense = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: DT, hasTarget: true, dist: 1.6, dy: 0, visible: true, ...over });

  function fight(b: FoeBrain, seconds: number, s: (t: number) => FoeSense) {
    const landed: string[] = [], tells: { heavy: boolean; seconds: number }[] = [];
    let tell = 0, heavy = false, strafed = 0, blocked = 0, retreated = 0;
    const sides = new Set<number>();
    for (let i = 0, t = 0; i < seconds * 60; i++, t += DT) {
      const it = b.step(s(t));
      if (it.telegraph > 0) {
        tell += DT;
        heavy = it.heavyTell;
      }
      if (it.strike || it.heavy) {
        landed.push(it.heavy ? 'heavy' : 'strike');
        tells.push({ heavy, seconds: tell });
        tell = 0;
      }
      if (it.move === 'strafe') {
        strafed += DT;
        sides.add(it.strafeSide);
      }
      if (it.move === 'retreat') retreated += DT;
      if (it.block) blocked += DT;
    }
    return { landed, tells, strafed, blocked, retreated, sides };
  }

  it('bandit: two cuts, then the crimson lunge (14 damage, 0.8 s wind-up), circling in between', () => {
    const r = fight(new FoeBrain(FOES.bandit, 0, 5), 20, () => sense());
    expect(r.landed.slice(0, 6)).toEqual(['strike', 'strike', 'heavy', 'strike', 'strike', 'heavy']);
    expect(FOES.bandit.heavy).toBe(14);
    for (const t of r.tells) {
      expect(t.seconds).toBeGreaterThanOrEqual(t.heavy ? TELL_MIN.heavy : TELL_MIN.normal);
      expect(t.seconds).toBeCloseTo(t.heavy ? CRAFT.heavyTelegraph : FOES.bandit.telegraph, 1);
    }
    expect(r.strafed).toBeGreaterThan(2);
    expect(FOE_STRAFE.leash).toBeGreaterThan(CRAFT.strafeMax);
  });

  it('bandit: a held shield draws the heavy at once', () => {
    const r = fight(new FoeBrain(FOES.bandit, 0, 5), 5, () => sense({ shielding: true }));
    expect(r.landed[0]).toBe('heavy');
  });

  it('bandit: the strafe side is the id parity, flips every 1.8 s and on a blocked step', () => {
    // The first spell of circling (1.4 s) comes after the first cut.
    expect([...fight(new FoeBrain(FOES.bandit, 0, 5), 2.4, () => sense()).sides]).toEqual([1]);
    expect([...fight(new FoeBrain(FOES.bandit, 0, 6), 2.4, () => sense()).sides]).toEqual([-1]);
    expect(fight(new FoeBrain(FOES.bandit, 0, 5), 12, () => sense()).sides.size).toBe(2);
    const walled = fight(new FoeBrain(FOES.bandit, 0, 5), 2.4, () => sense({ strafeBlocked: true }));
    expect(walled.sides.size).toBe(2);
  });

  it('bandit: blocks a swing in reach, not for longer than 1.2 s, and not again for 2.5 s', () => {
    const b = new FoeBrain(FOES.bandit, 0, 5);
    let age = 99, up = false;
    const ups: number[] = [], downs: number[] = [];
    for (let i = 0, t = 0; i < 60 * 8; i++, t += DT) {
      age = age >= 0.28 ? 0 : age + DT;
      const it = b.step(sense({ dist: 4, swingAge: age }));
      if (it.block && !up) ups.push(t);
      if (!it.block && up) downs.push(t);
      up = it.block;
    }
    expect(ups.length).toBeGreaterThanOrEqual(2);
    expect(downs[0] - ups[0]).toBeLessThanOrEqual(CRAFT.blockHold + 3 * DT);
    expect(ups[1] - downs[0]).toBeGreaterThanOrEqual(CRAFT.blockRearm - 3 * DT);
    // A wolf has no craft: it never blocks, circles or throws a heavy.
    const wolf = fight(new FoeBrain(FOES.wolf, 0, 5), 12, () => sense({ dist: 1.5, swingAge: 0, shielding: true }));
    expect(wolf.blocked).toBe(0);
    expect(wolf.strafed).toBe(0);
    expect(wolf.landed).not.toContain('heavy');
  });

  it('bandit: below 30 % health he backs off to 6 units for 1.5 s, once, then comes again', () => {
    const b = new FoeBrain(FOES.bandit, 0, 5);
    fight(b, 0.2, () => sense({ dist: 3, hpFrac: 0.9 }));
    // Hurt: he gives ground.
    let retreat = 0, t = 0;
    for (; t < 4; t += DT) {
      const it = b.step(sense({ dist: 3, hpFrac: 0.25 }));
      if (b.state === 'retreat') {
        retreat += DT;
        expect(it.move).toBe('retreat'); // inside 6 units: keep backing off
        expect(it.telegraph).toBe(0);
      }
    }
    expect(CRAFT.retreatBelow).toBe(0.3);
    expect(CRAFT.retreatTo).toBe(6);
    expect(retreat).toBeGreaterThan(CRAFT.retreatSeconds - 3 * DT);
    expect(retreat).toBeLessThan(CRAFT.retreatSeconds + 3 * DT);
    // At 6 units he holds instead of running further.
    const far = new FoeBrain(FOES.bandit, 0, 5);
    far.step(sense({ dist: 3 }));
    expect(far.step(sense({ dist: 6.5, hpFrac: 0.2 })).move).toBe('none');
    expect(far.state).toBe('retreat');
    // Never a second time: he fights on to the end.
    const r = fight(b, 15, () => sense({ dist: 1.6, hpFrac: 0.1 }));
    expect(r.retreated).toBe(0);
    expect(r.landed.length).toBeGreaterThan(3);
    // A bandit at full health, and a duelist at any health, do not retreat.
    expect(fight(new FoeBrain(FOES.bandit, 0, 5), 8, () => sense({ hpFrac: 0.31 })).retreated).toBe(0);
    expect(fight(new FoeBrain(DUELIST, 0, 5), 8, () => sense({ hpFrac: 0.1 })).retreated).toBe(0);
  });

  it('every road foe and the duelist wind up for at least the telegraph floor', () => {
    for (const k of Object.keys(FOES) as (keyof typeof FOES)[]) expect(FOES[k].telegraph, k).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(DUELIST.telegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(FOES.acolyte.telegraph).toBe(0.7);
    expect(FOES.elder.telegraph).toBe(1.3);
    expect(RUNE.fuse).toBeGreaterThanOrEqual(TELL_MIN.heavy);
    expect(GOBLIN.telegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(SLINGER.telegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
  });
});

describe('duelist profile: a street bout reaches a verdict', () => {
  const sense = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: DT, hasTarget: true, dist: 2, dy: 0, visible: true, ...over });

  it('the profile keeps the bout numbers: 70 HP, 9 damage, 0.55 s tell', () => {
    expect(DUELIST.hp).toBe(70);
    expect(BOUT.hp).toBe(DUELIST.hp);
    expect(DUELIST.damage).toBe(9);
    expect(DUELIST.telegraph).toBe(0.55);
    expect(DUELIST.craft).toBe(true);
    expect(DUELIST.brain).toBe('melee');
    expect(Object.values(FOES)).not.toContain(DUELIST); // not a road foe: no camp spawns one
  });

  it('the verdict rules, in order', () => {
    expect(boutVerdict(70, false, 100, 3, 0)).toBe('none');
    expect(boutVerdict(0, false, 100, 3, 10)).toBe('won');
    expect(boutVerdict(40, true, 100, 3, 10)).toBe('won'); // knocked out cold
    expect(boutVerdict(40, false, BOUT.beatenAt, 3, 10)).toBe('beaten');
    expect(boutVerdict(40, false, 100, BOUT.ring + 1, 10)).toBe('walked');
    expect(boutVerdict(40, false, 100, 3, BOUT.seconds + 1)).toBe('timeout');
    expect(boutVerdict(0, false, 10, 99, 999)).toBe('won'); // his yield comes first
  });

  /**
   * A whole bout, headless: the duelist's brain and guard against a scripted player.
   * `swings` = the player cuts every 0.28 s while in reach (28 damage, medium, 14 Strain);
   * `shield` = the player hides behind the shield (normal strikes are blocked, the overhead is not).
   */
  function bout(swings: boolean, shield: boolean) {
    const brain = new FoeBrain(DUELIST, 0, 7), stance = new Stance(DUELIST.maxStrain ?? 0, CRAFT.blockFrac, BLOCK_ARC_COS);
    const at = { x: 0, y: 1, z: 0 }, from = { x: 0, y: 1, z: -2 };
    let hp = BOUT.hp, playerHp = 100, t = 0, age = 99, breaks = 0, blocks = 0, heavies = 0, strikes = 0;
    let verdict = boutVerdict(hp, false, playerHp, 2, t);
    const log: string[] = [];
    while (verdict === 'none' && t < BOUT.seconds + 5) {
      t += DT;
      stance.step(DT);
      if (swings) age = age >= 0.28 ? 0 : age + DT;
      const it = brain.step(sense({ swingAge: age, shielding: shield, hpFrac: hp / BOUT.hp }));
      stance.blocking = it.block;
      stance.committed = brain.committed;
      stance.facing = 0;
      if (swings && age === 0) {
        const out = stance.take(hitOf(28, { weight: 'medium', strain: 14, from }, at), at, hp);
        hp -= out.damage;
        if (out.blocked) blocks++;
        if (out.react === 'guardBreak') breaks++;
        if (out.react === 'guardBreak' || out.react === 'stagger') brain.stagger(out.reactTime);
        else if (out.react !== 'none') brain.reel(out.reactTime);
        log.push(`${t.toFixed(2)} ${out.react} ${out.damage.toFixed(1)}`);
      }
      if (it.strike) {
        strikes++;
        if (!shield) playerHp -= DUELIST.damage;
      }
      if (it.heavy) {
        heavies++;
        playerHp -= DUELIST.heavy ?? 0;
      }
      verdict = boutVerdict(hp, false, playerHp, 2, t);
    }
    return { verdict, t, hp, playerHp, breaks, blocks, heavies, strikes, log };
  }

  it('a player who keeps cutting wears him down: DUEL WON, with blocks on the way', () => {
    const r = bout(true, false);
    expect(r.verdict).toBe('won');
    expect(r.t).toBeLessThan(BOUT.seconds);
    expect(r.blocks).toBeGreaterThan(0); // he does get his guard up
    expect(r.hp).toBeLessThanOrEqual(0);
  });

  it('a player who only stands there is beaten by strikes and overheads', () => {
    const r = bout(false, false);
    expect(r.verdict).toBe('beaten');
    expect(r.strikes).toBeGreaterThan(2);
    expect(r.heavies).toBeGreaterThan(0);
    expect(r.playerHp).toBeLessThanOrEqual(BOUT.beatenAt);
  });

  it('a player who only hides behind the shield is beaten by the overhead alone', () => {
    const r = bout(false, true);
    expect(r.verdict).toBe('beaten');
    expect(r.strikes).toBe(0);
    expect(r.heavies).toBeGreaterThanOrEqual(Math.ceil((100 - BOUT.beatenAt) / (DUELIST.heavy ?? 1)));
  });

  it('is deterministic: the same bout twice is the same bout', () => {
    const a = bout(true, false), b = bout(true, false);
    expect(a.log).toEqual(b.log);
    expect(a.t).toBe(b.t);
  });
});

// ------------------------------------------------------------------ cultists

describe('cultists: Ground Rune', () => {
  it('a rune is a circle of radius 2.6 with a 1.1 s fuse that carves nothing', () => {
    expect(RUNE).toMatchObject({ radius: 2.6, fuse: 1.1, damage: 14, lift: 6, max: 3, crater: 0 });
    const live: RuneHazard[] = [];
    const r = placeRune(live, 10, 5, 20, 100)!;
    expect(r).toMatchObject({ x: 10, z: 20, r: 2.6, t0: 100, fuse: 1.1 });
    expect(live).toHaveLength(1);
  });

  it('catches who stands inside the circle, not who stepped out of it or jumped clear above it', () => {
    const r = placeRune([], 10, 5, 20, 0)!;
    expect(inRune(r, 10, 5, 20)).toBe(true);
    expect(inRune(r, 12.5, 5, 20)).toBe(true);
    expect(inRune(r, 12.7, 5, 20)).toBe(false);
    expect(inRune(r, 10 + 1.9, 5, 20 + 1.9)).toBe(false); // the corner of the square is outside the circle
    expect(inRune(r, 10, 5 + RUNE.reach + 0.1, 20)).toBe(false);
    expect(inRune(r, 10, 5 + 1, 20)).toBe(true);
  });

  it('goes off when the fuse has burned, once', () => {
    const live: RuneHazard[] = [];
    placeRune(live, 0, 0, 0, 10);
    expect(dueRunes(live, 10.5)).toHaveLength(0);
    expect(runeFrac(live[0], 10.55)).toBeCloseTo(0.5, 6);
    expect(dueRunes(live, 11.09)).toHaveLength(0);
    const due = dueRunes(live, 11.1 + 1e-9);
    expect(due).toHaveLength(1);
    expect(live).toHaveLength(0);
    expect(dueRunes(live, 12)).toHaveLength(0);
  });

  it('at most three burn at once; a fourth is not marked until one has gone off', () => {
    const live: RuneHazard[] = [];
    expect(placeRune(live, 0, 0, 0, 0)).not.toBeNull();
    expect(placeRune(live, 5, 0, 0, 0.45)).not.toBeNull();
    expect(placeRune(live, 9, 0, 0, 0.9)).not.toBeNull();
    expect(placeRune(live, 14, 0, 0, 1.0)).toBeNull();
    expect(live).toHaveLength(3);
    expect(dueRunes(live, 1.2).map((r) => r.x)).toEqual([0]);
    expect(placeRune(live, 14, 0, 0, 1.2)).not.toBeNull();
    expect(live).toHaveLength(3);
  });

  it('a second rune is not stacked on the first: it goes beside it, left and right by turns', () => {
    const live: RuneHazard[] = [];
    // The caster stands 12 units north (-Z) of a player who does not move.
    const mark = (x: number, z: number, now: number) => {
      const at = runeSpot(live, x, z, 0, -12);
      return placeRune(live, at.x, 0, at.z, now)!;
    };
    const a = mark(0, 0, 0), b = mark(0, 0, 0.45), c = mark(0, 0, 0.9);
    expect([a.x, a.z]).toEqual([0, 0]);
    expect(b.z).toBeCloseTo(0, 6);
    expect(c.z).toBeCloseTo(0, 6);
    expect(Math.abs(b.x)).toBeCloseTo(RUNE.radius * RUNE.beside, 6);
    expect(c.x).toBeCloseTo(-b.x, 6);
    // Standing still costs one rune, not three.
    expect([a, b, c].filter((r) => inRune(r, 0, 0, 0))).toHaveLength(1);
    // A target that has walked on is marked where it stands now.
    const moved = runeSpot(live, 2, 2, 0, -12);
    expect([moved.x, moved.z]).toEqual([2, 2]);
    expect(runeSpot([], 5, 5, 0, 0)).toEqual({ x: 5, z: 5 });
  });

  const sense = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: DT, hasTarget: true, dist: 12, dy: 0, visible: true, ...over });

  /** Each cast as it completes: 'orb' or 'rune', how many left the hand, and the wind-up's length and colour. */
  function casts(b: FoeBrain, seconds: number, s: () => FoeSense) {
    const out: { kind: string; count: number; tell: number; crimson: boolean }[] = [];
    let tell = 0, crimson = false, open: { kind: string; count: number; tell: number; crimson: boolean } | null = null;
    for (let i = 0; i < seconds * 60; i++) {
      const it = b.step(s());
      if (b.state === 'windup') {
        tell += DT;
        crimson = it.heavyTell;
        open = null;
      }
      if (it.shot || it.rune) {
        if (!open) {
          open = { kind: it.rune ? 'rune' : 'orb', count: 0, tell, crimson };
          out.push(open);
          tell = 0;
        }
        open.count++;
      }
    }
    return out;
  }

  it('the Acolyte marks a rune every third cast; its orbs stay white-gold and its wind-up is 0.7 s', () => {
    const c = casts(new FoeBrain(FOES.acolyte), 30, () => sense());
    expect(c.slice(0, 6).map((k) => k.kind)).toEqual(['orb', 'orb', 'rune', 'orb', 'orb', 'rune']);
    for (const k of c) {
      expect(k.count).toBe(1);
      expect(k.crimson).toBe(k.kind === 'rune');
      expect(k.tell).toBeCloseTo(0.7, 1);
    }
  });

  it('the Elder turns between a three-orb volley and three runes, 1.3 s of circle each time', () => {
    const c = casts(new FoeBrain(FOES.elder), 40, () => sense({ dist: 14 }));
    expect(c.slice(0, 4).map((k) => `${k.kind}x${k.count}`)).toEqual(['orbx3', 'runex3', 'orbx3', 'runex3']);
    for (const k of c) expect(k.tell).toBeCloseTo(1.3, 1);
  });

  it('with three runes already burning the cast is an orb volley instead', () => {
    const c = casts(new FoeBrain(FOES.elder), 40, () => sense({ dist: 14, runesLive: RUNE.max }));
    expect(c.length).toBeGreaterThan(2);
    expect(c.every((k) => k.kind === 'orb')).toBe(true);
  });
});

describe('cultists: blink', () => {
  const sense = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: DT, hasTarget: true, dist: 12, dy: 0, visible: true, ...over });

  it('blinks when the player gets within 3 units, then not again for 8 s', () => {
    const b = new FoeBrain(FOES.acolyte);
    for (let i = 0; i < 30; i++) expect(b.step(sense()).blink).toBe(false);
    const blinks: number[] = [];
    for (let i = 0, t = 0; i < 60 * 20; i++, t += DT) if (b.step(sense({ dist: 2 })).blink) blinks.push(t);
    expect(BLINK).toMatchObject({ within: 3, back: 6, seconds: 0.35, cooldown: 8 });
    expect(blinks).toHaveLength(3); // 0, 8, 16
    expect(blinks[1] - blinks[0]).toBeGreaterThanOrEqual(BLINK.cooldown - 2 * DT);
    expect(blinks[1] - blinks[0]).toBeLessThan(BLINK.cooldown + 0.5);
  });

  it('does nothing else for the 0.35 s of the blink', () => {
    const b = new FoeBrain(FOES.elder);
    expect(b.step(sense({ dist: 2.5 })).blink).toBe(true);
    let t = 0;
    while (b.state === 'blink' && t < 2) {
      const it = b.step(sense({ dist: 8 }));
      if (b.state === 'blink') expect(it.move).toBe('none');
      t += DT;
    }
    expect(t).toBeGreaterThan(BLINK.seconds - 3 * DT);
    expect(t).toBeLessThan(BLINK.seconds + 3 * DT);
  });

  it('a blink with nowhere to go is given back quickly, not after the full cooldown', () => {
    const b = new FoeBrain(FOES.acolyte);
    expect(b.step(sense({ dist: 2 })).blink).toBe(true);
    b.blinkFailed();
    let t = 0;
    while (!b.step(sense({ dist: 2 })).blink && t < 10) t += DT;
    expect(t).toBeLessThan(2);
  });

  it('the spots are 6 units off, straight back first, then swinging out to either side', () => {
    const spots = blinkSpots(0, 0, 0, -2, 1, []);
    expect(spots).toHaveLength(5);
    expect(spots[0].x).toBeCloseTo(0, 6);
    expect(spots[0].z).toBeCloseTo(BLINK.back, 6);
    for (const s of spots) expect(Math.hypot(s.x, s.z)).toBeCloseTo(BLINK.back, 6);
    expect(Math.sign(spots[1].x)).toBe(-Math.sign(spots[2].x));
    // The other side is tried first for the other parity.
    expect(blinkSpots(0, 0, 0, -2, -1, [])[1].x).toBeCloseTo(spots[2].x, 6);
  });

  it('a wolf, a boar and a bandit never blink', () => {
    for (const k of ['wolf', 'boar', 'bandit'] as const) {
      const b = new FoeBrain(FOES[k]);
      for (let i = 0; i < 600; i++) expect(b.step(sense({ dist: 2 })).blink, k).toBe(false);
    }
  });
});

// ------------------------------------------------------------------ Stone Guardian

describe('Stone Guardian: pattern selector', () => {
  const BANDS: { band: GuardianBand; phase: 1 | 2; visible: boolean }[] = [];
  for (const band of ['close', 'mid', 'far'] as const) for (const phase of [1, 2] as const) BANDS.push({ band, phase, visible: true });
  BANDS.push({ band: 'far', phase: 2, visible: false });

  it('range bands: inside the slam ring, a charge away (or out of sight), and between', () => {
    expect(guardianBand(3, true)).toBe('close');
    expect(guardianBand(GUARDIAN.slamRadius + 0.5, true)).toBe('close');
    expect(guardianBand(10, true)).toBe('mid');
    expect(guardianBand(GUARDIAN.chargeFrom, true)).toBe('far');
    expect(guardianBand(10, false)).toBe('far');
    expect(guardianBand(3, false)).toBe('close');
  });

  it('candidates: the sweep joins the slam up close; phase 2 adds the boulder and the stomp', () => {
    expect(guardianCandidates('close', 1)).toEqual(['slam', 'sweep']);
    expect(guardianCandidates('close', 2)).toEqual(['slam', 'sweep', 'stomp']);
    expect(guardianCandidates('mid', 1)).toEqual(['orbs']);
    expect(guardianCandidates('mid', 2)).toEqual(['orbs', 'boulder', 'stomp']);
    expect(guardianCandidates('far', 1)).toEqual(['charge']);
    expect(guardianCandidates('far', 2)).toEqual(['charge', 'boulder']);
    expect(guardianCandidates('far', 2, false)).toEqual(['charge']); // it cannot throw at what it cannot see
    for (const k of GUARDIAN_PATTERNS) expect(BANDS.some((b) => guardianCandidates(b.band, b.phase, b.visible).includes(k)), k).toBe(true);
  });

  it('coverage: every pattern of a band appears within 12 picks', () => {
    for (const b of BANDS) {
      const c = guardianCandidates(b.band, b.phase, b.visible), m = createPatternMemory();
      const seen = new Set<GuardianPattern>();
      for (let i = 0; i < 12; i++) seen.add(pickPattern(c, m));
      expect([...seen].sort(), `${b.band} ${b.phase}`).toEqual([...c].sort());
    }
  });

  it('no repeat: never the same pattern twice in a row while the band offers another', () => {
    for (const b of BANDS) {
      const c = guardianCandidates(b.band, b.phase, b.visible), m = createPatternMemory();
      let last: GuardianPattern | null = null;
      for (let i = 0; i < 60; i++) {
        const k = pickPattern(c, m);
        expect(c).toContain(k);
        if (c.length > 1) expect(k, `${b.band} ${b.phase} pick ${i}`).not.toBe(last);
        last = k;
      }
    }
  });

  it('no repeat and coverage hold when the player moves between bands mid-fight', () => {
    const m = createPatternMemory();
    const walk: GuardianBand[] = ['close', 'mid', 'close', 'far', 'mid', 'mid', 'close', 'close', 'far', 'mid', 'close', 'mid'];
    const seen = new Set<GuardianPattern>();
    let last: GuardianPattern | null = null;
    for (let i = 0; i < 48; i++) {
      const c = guardianCandidates(walk[i % walk.length], 2);
      const k = pickPattern(c, m);
      expect(k).not.toBe(last);
      seen.add(k);
      last = k;
    }
    expect(seen.size).toBe(GUARDIAN_PATTERNS.length);
  });

  it('least recently used: the pattern that has waited longest goes next; ties go to the first listed', () => {
    const m = createPatternMemory();
    const c = guardianCandidates('mid', 2);
    expect([0, 1, 2, 3, 4, 5].map(() => pickPattern(c, m))).toEqual(['orbs', 'boulder', 'stomp', 'orbs', 'boulder', 'stomp']);
    // The stomp was just used at mid range: up close it is the slam's turn, then the sweep's.
    const close = guardianCandidates('close', 2);
    expect(pickPattern(close, m)).toBe('slam');
    expect(pickPattern(close, m)).toBe('sweep');
    expect(pickPattern(close, m)).toBe('stomp');
  });

  it('is deterministic: no dice', () => {
    const run = () => {
      const m = createPatternMemory(), out: string[] = [];
      for (let i = 0; i < 30; i++) out.push(pickPattern(guardianCandidates(i % 3 === 0 ? 'close' : 'mid', 2), m));
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe('Stone Guardian: sweep, boulder, stomp', () => {
  const sense = (over: Partial<Sense> = {}): Sense => ({ dt: DT, hasTarget: true, dist: 3, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over });

  /** The attacks as they land, in order, over `seconds`. */
  function attacks(b: GuardianBrain, seconds: number, s: () => Sense, onStep?: (it: ReturnType<GuardianBrain['step']>, t: number) => void): string[] {
    const out: string[] = [];
    for (let i = 0, t = 0; i < seconds * 60; i++, t += DT) {
      const it = b.step(s());
      if (it.slam) out.push('slam');
      if (it.sweep) out.push('sweep');
      if (it.boulder) out.push('boulder');
      if (it.stomp) out.push(`stomp${it.stomp.index}`);
      if (it.orb && it.orb.index === 0) out.push('orbs');
      if (it.move === 'charge' && out[out.length - 1] !== 'charge') out.push('charge');
      onStep?.(it, t);
    }
    return out;
  }

  it('up close in phase 1 it turns between the slam and the sweep', () => {
    const a = attacks(new GuardianBrain(), 20, () => sense());
    expect(a.slice(0, 5)).toEqual(['slam', 'sweep', 'slam', 'sweep', 'slam']);
  });

  it('the wind-ups: white-gold 0.7 s sweep; crimson slam, boulder and stomp, none under the floor', () => {
    expect(GUARDIAN.sweepTelegraph).toBe(0.7);
    expect(GUARDIAN.sweepTelegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(GUARDIAN.orbTelegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    expect(GUARDIAN.chargeTelegraph).toBeGreaterThanOrEqual(TELL_MIN.normal);
    for (const k of ['slamTelegraph', 'slamFollowTelegraph', 'leapTelegraph', 'boulderTelegraph', 'stompTelegraph'] as const) expect(GUARDIAN[k], k).toBeGreaterThanOrEqual(TELL_MIN.heavy);
    const heavy = new Map<string, boolean>(), shown = new Map<string, number>();
    const b = new GuardianBrain();
    b.step(sense({ dist: 5 }));
    attacks(b, 60, () => sense({ dist: 5, hpFrac: 0.4 }), (it) => {
      if (it.telegraph === 'none') return;
      heavy.set(it.telegraph, it.heavy);
      shown.set(it.telegraph, (shown.get(it.telegraph) ?? 0) + DT);
    });
    expect(heavy.get('sweep')).toBe(false);
    expect(heavy.get('slam')).toBe(true);
    expect(heavy.get('stomp')).toBe(true);
    const mid = new GuardianBrain();
    mid.step(sense({ dist: 10 }));
    attacks(mid, 60, () => sense({ dist: 10, hpFrac: 0.4 }), (it) => {
      if (it.telegraph !== 'none') heavy.set(it.telegraph, it.heavy);
    });
    expect(heavy.get('boulder')).toBe(true);
    expect(heavy.get('orbs')).toBe(false);
  });

  it('the sweep: 18 damage, knock 9, reach 5 over 270 degrees, 0.7 s after the arm goes back', () => {
    const b = new GuardianBrain();
    let start = -1, land = -1, sweep: ReturnType<GuardianBrain['step']>['sweep'] = null;
    attacks(b, 20, () => sense(), (it, t) => {
      if (it.telegraph === 'sweep' && start < 0) start = t;
      if (it.sweep && land < 0) {
        land = t;
        sweep = { ...it.sweep };
      }
    });
    expect(land - start).toBeGreaterThan(0.7 - 3 * DT);
    expect(land - start).toBeLessThan(0.7 + 3 * DT);
    expect(sweep).toEqual({ parryable: true, reach: 5, arcDeg: 270, damage: 18, knock: 9 });
  });

  it('sweep arc geometry: everything within 5 but the 90 degree wedge behind it', () => {
    // Facing yaw 0 = looking down -Z, standing at the origin.
    const at = (deg: number, d: number) => inSweep(0, 0, 0, Math.sin((deg * Math.PI) / 180) * d, -Math.cos((deg * Math.PI) / 180) * d);
    expect(at(0, 4)).toBe(true); // dead ahead
    expect(at(90, 4)).toBe(true); // either flank
    expect(at(-90, 4)).toBe(true);
    expect(at(130, 4)).toBe(true); // 135 each side = 270 in all
    expect(at(-134, 4)).toBe(true);
    expect(at(136, 4)).toBe(false);
    expect(at(180, 4)).toBe(false); // behind it: the safe place
    expect(at(-140, 2)).toBe(false);
    expect(at(0, 5)).toBe(true);
    expect(at(0, 5.1)).toBe(false); // out of reach
    expect(at(90, 6)).toBe(false);
    // It turns with the Guardian: facing +X (yaw -90 degrees), +X is in front and -X behind.
    expect(inSweep(10, 10, -Math.PI / 2, 14, 10)).toBe(true);
    expect(inSweep(10, 10, -Math.PI / 2, 6, 10)).toBe(false);
    // The swept share of a circle sampled all the way round is three quarters.
    let inside = 0;
    for (let d = 0; d < 360; d++) if (at(d + 0.5, 3)) inside++;
    expect(inside).toBe(270);
  });

  it('a Perfect Parry on the sweep staggers it for 1.0 s', () => {
    const b = new GuardianBrain();
    let parried = false, stunned = 0;
    attacks(b, 8, () => sense(), (it) => {
      if (it.sweep && !parried) {
        parried = true;
        b.onSweepParried();
      } else if (parried && it.stunned) stunned += DT;
    });
    expect(parried).toBe(true);
    expect(GUARDIAN.sweepStagger).toBe(1.0);
    expect(stunned).toBeGreaterThan(1.0 - 3 * DT);
    expect(stunned).toBeLessThan(1.0 + 3 * DT);
    // Only the sweep can be parried into a stagger: the call does nothing at any other time.
    const c = new GuardianBrain();
    c.step(sense());
    c.onSweepParried();
    expect(c.state).toBe('idle');
  });

  it('boulder and stomp are phase 2 only', () => {
    const p1 = [...attacks(new GuardianBrain(), 60, () => sense()), ...attacks(new GuardianBrain(), 60, () => sense({ dist: 10 })), ...attacks(new GuardianBrain(), 40, () => sense({ dist: 20 }))];
    expect(p1.some((k) => k === 'boulder' || k.startsWith('stomp'))).toBe(false);
    const mid = new GuardianBrain();
    mid.step(sense({ dist: 10 }));
    const p2 = attacks(mid, 60, () => sense({ dist: 10, hpFrac: 0.4 })).filter((k) => !/stomp[12]/.test(k));
    expect(p2.slice(0, 6)).toEqual(['orbs', 'boulder', 'stomp0', 'orbs', 'boulder', 'stomp0']);
  });

  it('the boulder: 20 damage in a circle of 3, shown for the whole flight', () => {
    const b = new GuardianBrain();
    b.step(sense({ dist: 10 }));
    let boulder: ReturnType<GuardianBrain['step']>['boulder'] = null;
    attacks(b, 30, () => sense({ dist: 10, hpFrac: 0.4 }), (it) => {
      if (it.boulder && !boulder) boulder = { ...it.boulder };
    });
    expect(boulder).toMatchObject({ unblockable: true, radius: 3, damage: 20 });
    expect(boulder!.flight).toBeGreaterThanOrEqual(TELL_MIN.heavy); // the landing circle is its real warning
  });

  it('the stomp: three rings 0.5 s apart, 12 damage each', () => {
    const b = new GuardianBrain();
    b.step(sense());
    const rings: number[] = [];
    attacks(b, 30, () => sense({ hpFrac: 0.4 }), (it, t) => {
      if (it.stomp && rings.length < 3) {
        expect(it.stomp).toMatchObject({ unblockable: true, index: rings.length, of: 3, damage: 12 });
        rings.push(t);
      }
    });
    expect(rings).toHaveLength(3);
    expect(rings[1] - rings[0]).toBeCloseTo(0.5, 1);
    expect(rings[2] - rings[1]).toBeCloseTo(0.5, 1);
  });

  it('stomp rings: someone who stands still is caught by each ring once, with safe floor between them', () => {
    const dist = 8;
    // Sample the three rings (born at 0, 0.5, 1.0 s) over the ripple's life.
    let spans = 0, was = false, safeBetween = 0, first = -1, lastHit = -1;
    for (let t = 0; t < 4; t += 1 / 240) {
      let hit = false;
      for (let k = 0; k < GUARDIAN.stompRings; k++) if (stompHits(t - k * GUARDIAN.stompGap, dist, 0, 0, 0, 0)) hit = true;
      if (hit && !was) spans++;
      if (hit) {
        if (first < 0) first = t;
        lastHit = t;
      } else if (first >= 0 && t < first + GUARDIAN.stompGap * (GUARDIAN.stompRings - 1)) safeBetween += 1 / 240;
      was = hit;
    }
    expect(spans).toBe(3);
    expect(lastHit - first).toBeGreaterThan(2 * GUARDIAN.stompGap - 0.02);
    // Between two rings the floor is clear for most of the half second.
    expect(safeBetween).toBeGreaterThan(2 * (GUARDIAN.stompGap - GUARDIAN.stompWidth / GUARDIAN.stompSpeed) - 0.03);
  });

  it('stomp ring gaps are passable: wider than the rings themselves, and a jump clears a ring', () => {
    expect(stompGapWidth()).toBeCloseTo(GUARDIAN.stompGap * GUARDIAN.stompSpeed - GUARDIAN.stompWidth, 9);
    expect(stompGapWidth()).toBeGreaterThan(2); // room to stand, and to be carried along in
    expect(stompGapWidth()).toBeGreaterThan(GUARDIAN.stompWidth);
    // A ring front at radius r: on it is hit, half a gap behind it is clear.
    const age = 1, r = stompRadius(age);
    expect(r).toBeCloseTo(GUARDIAN.stompFrom + GUARDIAN.stompSpeed, 9);
    expect(stompHits(age, r, 0, 0, 0, 0)).toBe(true);
    expect(stompHits(age, 0, r + GUARDIAN.stompWidth / 2 - 0.01, 0, 0, 0)).toBe(true);
    expect(stompHits(age, r - GUARDIAN.stompWidth / 2 - 0.05, 0, 0, 0, 0)).toBe(false);
    expect(stompHits(age, r - 2, 0, 0, 0, 0)).toBe(false);
    expect(stompHits(age, r + 2, 0, 0, 0, 0)).toBe(false);
    // In the air over it: clear. A hop too low is not.
    expect(stompHits(age, r, 0, 0, 0, GUARDIAN.stompClear + 0.05)).toBe(false);
    expect(stompHits(age, r, 0, 0, 0, GUARDIAN.stompClear - 0.05)).toBe(true);
    // The time a ring takes to pass a standing player is well inside one jump.
    expect(GUARDIAN.stompWidth / GUARDIAN.stompSpeed).toBeLessThan(0.25);
    // The ring is centred where the foot came down, wherever that is.
    expect(stompHits(age, 40 + r, 7, 40, 7, 0)).toBe(true);
    // Spent at the edge of its reach: it cannot catch anyone beyond it.
    expect(stompSpent((GUARDIAN.stompReach - GUARDIAN.stompFrom) / GUARDIAN.stompSpeed + 0.01)).toBe(true);
    expect(stompHits(3, stompRadius(3), 0, 0, 0, 0)).toBe(false);
    expect(inAnnulus(5, 0, 0, 0, 4, 6)).toBe(true);
    expect(inAnnulus(3, 0, 0, 0, 4, 6)).toBe(false);
    expect(inAnnulus(7, 0, 0, 0, 4, 6)).toBe(false);
  });

  it('the slam keeps its numbers', () => {
    expect(GUARDIAN).toMatchObject({ slamTelegraph: 1.1, slamFollowTelegraph: 0.8, slamRadius: 6, slamDamage: 30, slamCrater: 2.2 });
  });
});

// ------------------------------------------------------------------ beasts and slimes

describe('beasts and slimes react by weight', () => {
  const at = { x: 0, y: 0.6, z: 0 }, from = { x: 0, y: 0.6, z: -2 };

  it('a light blow makes it flinch; a medium or heavy one makes it reel for longer', () => {
    const light = bareHit(8, { weight: 'light', from }, at, false, 45);
    const medium = bareHit(20, { weight: 'medium', from }, at, false, 45);
    const heavy = bareHit(20, { weight: 'heavy', from }, at, false, 45);
    expect(light.react).toBe('flinch');
    expect(light.reactTime).toBe(IMPACT.reactTime.light);
    expect(medium.react).toBe('reel');
    expect(medium.reactTime).toBe(IMPACT.reactTime.medium);
    expect(heavy.react).toBe('reel');
    expect(heavy.reactTime).toBe(IMPACT.reactTime.heavy);
    expect(heavy.reactTime).toBeGreaterThan(medium.reactTime);
    expect(medium.reactTime).toBeGreaterThan(light.reactTime);
  });

  it('it is the weight that counts, not a 25-damage threshold', () => {
    // A medium sword cut for 20 used to do nothing to a goblin's wind-up; a light tick for 30 used to stop it.
    expect(bareHit(20, { weight: 'medium', from }, at, false, 60).react).toBe('reel');
    expect(bareHit(30, { weight: 'light', from }, at, true, 60).react).toBe('none');
  });

  it('a committed beast (mid charge, mid wind-up) shrugs off a light blow but not a heavier one', () => {
    expect(bareHit(8, { weight: 'light', from }, at, true, 240).react).toBe('none');
    expect(bareHit(20, { weight: 'medium', from }, at, true, 240).react).toBe('reel');
  });

  it('no guard: the blow lands whole, nothing is blocked, and there is no Strain to break', () => {
    for (let i = 0; i < 30; i++) {
      const out = bareHit(28, { weight: 'medium', strain: 14, from }, at, false, 900);
      expect(out.damage).toBe(28);
      expect(out.blocked).toBe(false);
      expect(out.strainAfter).toBe(0);
      expect(out.react).toBe('reel');
    }
  });

  it('the killing blow is flagged', () => {
    expect(bareHit(50, { weight: 'medium', from }, at, false, 45).kill).toBe(true);
    expect(bareHit(10, { weight: 'medium', from }, at, false, 45).kill).toBe(false);
  });

  it('a goblin that reels loses its wind-up; its parried cleaver costs it the full parry stagger', () => {
    const sense = (): Sense => ({ dt: DT, hasTarget: true, dist: 1.5, dy: 0, visible: true, hpFrac: 1, onGround: true });
    const b = new GoblinBrain();
    b.step(sense());
    expect(b.state).toBe('windup');
    expect(b.committed).toBe(true);
    const out = bareHit(20, { weight: 'medium', from }, at, b.committed, 60);
    b.stagger(out.reactTime);
    let t = 0, struck = false;
    while (b.state === 'stagger' && t < 3) {
      if (b.step(sense()).strike) struck = true;
      t += DT;
    }
    expect(struck).toBe(false);
    expect(t).toBeGreaterThan(IMPACT.reactTime.medium - 3 * DT);
    expect(t).toBeLessThan(IMPACT.reactTime.medium + 3 * DT);
    // A light blow mid wind-up does not stop the cleaver.
    const c = new GoblinBrain();
    c.step(sense());
    expect(bareHit(6, { weight: 'light', from }, at, c.committed, 60).react).toBe('none');
    expect(IMPACT.parryStagger).toBe(1.6);
  });
});

// ------------------------------------------------------------------ readable counters: the enemy side (M2 plan §7.6)

const NPC_SOURCES = import.meta.glob('../src/npc/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Every `telegraph(...)` call in a source file, whole (up to its closing bracket). */
function telegraphCalls(src: string): string[] {
  const out: string[] = [];
  const re = /(?<![\w.'`])telegraph\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 0, end = m.index;
    for (let i = m.index + m[0].length - 1; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    out.push(src.slice(m.index, end));
  }
  return out;
}

describe('readable counters: every enemy art carries a martial intent', () => {
  it('the plan`s table: guards and duelists, bandits, beasts, cultists, the Stone Guardian', () => {
    // Guards, duelists: thrust, bolt, heavy overhead.
    expect(GUARD_ARTS).toEqual({ thrust: 'rushing_lunge', bolt: 'qi_projectile', heavy: 'heavy_smash' });
    expect(DUELIST.art).toBe('rushing_lunge');
    expect(DUELIST.heavyArt).toBe('heavy_smash');
    // Bandits: the strike chain. Wolves and the boar: the bite, the charge.
    expect(FOES.bandit.art).toBe('sweeping_flurry');
    expect(FOES.wolf.art).toBe('rushing_lunge');
    expect(FOES.boar.art).toBe('rushing_lunge');
    // Acolytes and the Elder: the orb volley, the Ground Rune.
    for (const k of ['acolyte', 'elder'] as const) {
      expect(FOES[k].art, k).toBe('qi_projectile');
      expect(FOES[k].heavyArt, k).toBe('heavy_smash');
    }
    // The Stone Guardian: slam / sweep / orbs.
    expect(GUARDIAN_ARTS.slam).toBe('heavy_smash');
    expect(GUARDIAN_ARTS.sweep).toBe('sweeping_flurry');
    expect(GUARDIAN_ARTS.orbs).toBe('qi_projectile');
  });

  it('the arts the table does not name follow the same reading: crimson is a smash, a run-in a lunge, a throw a projectile', () => {
    expect(FOES.bandit.heavyArt).toBe('heavy_smash');
    expect(GOBLIN.art).toBe('rushing_lunge');
    expect(SLINGER.art).toBe('qi_projectile');
    expect(GUARDIAN_ARTS.charge).toBe('rushing_lunge');
    expect(GUARDIAN_ARTS.boulder).toBe('heavy_smash');
    expect(GUARDIAN_ARTS.stomp).toBe('heavy_smash');
  });

  it('every art of every family is one of the four intents, and whoever has a heavy has an intent for it', () => {
    const arts: (MartialIntent | undefined)[] = [...Object.values(GUARD_ARTS), ...Object.values(GUARDIAN_ARTS), GOBLIN.art, SLINGER.art];
    for (const st of [...Object.values(FOES), DUELIST]) {
      arts.push(st.art);
      const heavy = (st.heavy ?? 0) > 0 || (st.runeEvery ?? 0) > 0;
      expect(st.heavyArt !== undefined, st.label).toBe(heavy);
      if (heavy) arts.push(st.heavyArt);
    }
    expect(arts.length).toBe(3 + 6 + 2 + 6 + 4);
    for (const a of arts) expect(MARTIAL_INTENTS).toContain(a);
    // Between them the enemies throw all four, so every answer has something to answer.
    expect(new Set(arts).size).toBe(MARTIAL_INTENTS.length);
  });

  it('every tell the Guardian can show has a row, in both phases and every range band', () => {
    const sense = (over: Partial<Sense>): Sense => ({ dt: DT, hasTarget: true, dist: 3, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over });
    const shown = new Set<string>();
    for (const hpFrac of [1, 0.4]) for (const dist of [3, 10, 20]) {
      const b = new GuardianBrain();
      for (let i = 0; i < 60 * 40; i++) {
        const it = b.step(sense({ hpFrac, dist }));
        if (it.telegraph === 'none') continue;
        shown.add(it.telegraph);
        expect(MARTIAL_INTENTS).toContain(GUARDIAN_ARTS[it.telegraph]);
        // The colour rule is untouched: what reads as a smash is what shows crimson.
        expect(GUARDIAN_ARTS[it.telegraph] === 'heavy_smash', it.telegraph).toBe(it.heavy);
      }
    }
    expect([...shown].sort()).toEqual(Object.keys(GUARDIAN_ARTS).sort());
  });
});

describe('readable counters: an art is open while its tell shows', () => {
  const sense = (over: Partial<GuardSense> = {}): GuardSense => ({ dt: DT, mode: 'hostile', dist: 1.8, dy: 0, visible: true, airborne: false, onGround: true, ...over });

  it('a guard: open from the first frame of the tell until 0.15 s after the blow, and it says which art', () => {
    const b = new GuardBrain(1), art = new ArtWindow();
    const thrown: MartialIntent[] = [];
    let after = 0, lastOpen = false;
    expect(art.read()).toBeNull();
    for (let i = 0; i < 60 * 8; i++) {
      const it = b.step(sense());
      art.track(it.telegraph === 'none' ? null : GUARD_ARTS[it.telegraph], DT);
      const open = art.read();
      if (it.telegraph !== 'none') {
        // Open on the very frame the tell starts, with the art the tell shows.
        expect(open?.intent).toBe(GUARD_ARTS[it.telegraph]);
        expect(open?.aimAtPlayer).toBe(true);
        after = 0;
      } else if (open) after += DT;
      if (it.thrust || it.heavy) {
        // Still open on the frame it lands: an answer that is up then meets it.
        expect(open?.intent).toBe(it.heavy ? 'heavy_smash' : 'rushing_lunge');
        thrown.push(open!.intent);
      }
      if (lastOpen && !open) {
        expect(after).toBeGreaterThan(COUNTER.grace - 2 * DT);
        expect(after).toBeLessThan(COUNTER.grace + 2 * DT);
      }
      lastOpen = !!open;
    }
    expect(thrown.slice(0, 3)).toEqual(['rushing_lunge', 'rushing_lunge', 'heavy_smash']);
    // At range it is the bolt, and a bolt thrown at a raider is not the player's to answer.
    const far = new GuardBrain(1), shot = new ArtWindow();
    let seen: MartialIntent | null = null;
    for (let i = 0; i < 60 && !seen; i++) {
      const it = far.step(sense({ dist: 20, mode: 'raid' }));
      shot.track(it.telegraph === 'none' ? null : GUARD_ARTS[it.telegraph], DT, false);
      seen = shot.read()?.intent ?? null;
    }
    expect(seen).toBe('qi_projectile');
    expect(shot.read()?.aimAtPlayer).toBe(false);
  });

  it('a road foe shows its heavy while the tell is crimson and its own art otherwise', () => {
    const fs = (over: Partial<FoeSense> = {}): FoeSense => ({ dt: DT, hasTarget: true, dist: 1.6, dy: 0, visible: true, ...over });
    for (const st of [FOES.bandit, DUELIST]) {
      const b = new FoeBrain(st, 0, 1);
      const thrown: (MartialIntent | null)[] = [];
      let last: MartialIntent | null = null;
      for (let i = 0; i < 60 * 12; i++) {
        const it = b.step(fs());
        const a = foeArt(st, it);
        expect(a !== null, st.label).toBe(it.telegraph > 0);
        if (a) last = a;
        if (it.strike || it.heavy) thrown.push(last);
      }
      expect(thrown.slice(0, 3), st.label).toEqual([st.art, st.art, 'heavy_smash']);
    }
    // Nothing showing, nothing open.
    expect(foeArt(FOES.bandit, new FoeBrain(FOES.bandit).step(fs({ dist: 9 })))).toBeNull();
  });
});

describe('readable counters: an art knocked out of a fighter never lands', () => {
  const STAGGER = IMPACT.parryStagger;

  it('a guard: the thrust, the overhead and the bolt are each lost, and he fights on afterwards', () => {
    const sense = (over: Partial<GuardSense> = {}): GuardSense => ({ dt: DT, mode: 'hostile', dist: 1.8, dy: 0, visible: true, airborne: false, onGround: true, ...over });
    const cases: { art: 'thrust' | 'heavy' | 'bolt'; s: GuardSense }[] = [
      { art: 'thrust', s: sense() }, { art: 'heavy', s: sense({ shielding: true }) }, { art: 'bolt', s: sense({ dist: 20 }) },
    ];
    for (const c of cases) {
      const b = new GuardBrain(1), art = new ArtWindow();
      let it = b.step(c.s);
      for (let i = 0; i < 600 && !(it.telegraph === c.art && it.telegraphFrac > 0.5); i++) it = b.step(c.s);
      expect(it.telegraph, c.art).toBe(c.art);
      art.track(GUARD_ARTS[c.art], DT);
      // What `cancelArt` does: the window is closed and the parry stagger takes the wind-up.
      art.abort();
      b.stagger(STAGGER);
      expect(art.read(), c.art).toBeNull();
      let t = 0;
      for (; t < STAGGER - 2 * DT; t += DT) {
        it = b.step(c.s);
        art.track(it.telegraph === 'none' ? null : GUARD_ARTS[it.telegraph], DT);
        expect(it.thrust || it.heavy || it.bolt || it.block || it.telegraph !== 'none', `${c.art} at ${t.toFixed(2)}`).toBe(false);
        expect(art.read(), c.art).toBeNull();
      }
      // Then a NEW wind-up, from its start: the lost one is not resumed.
      let fresh = -1, landed = false;
      for (let i = 0; i < 600 && !landed; i++) {
        it = b.step(c.s);
        if (fresh < 0 && it.telegraph !== 'none') fresh = it.telegraphFrac;
        landed = it.thrust || it.heavy || it.bolt;
      }
      expect(fresh, c.art).toBeGreaterThanOrEqual(0);
      expect(fresh, c.art).toBeLessThan(0.1);
      expect(landed, c.art).toBe(true);
    }
  });

  it('a goblin`s cleaver and a slinger`s stone are lost the same way', () => {
    const sense = (over: Partial<Sense> = {}): Sense => ({ dt: DT, hasTarget: true, dist: 1.5, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over });
    const g = new GoblinBrain();
    let gi = g.step(sense());
    while (gi.telegraph < 0.5) gi = g.step(sense());
    g.stagger(STAGGER);
    let struck = false, told = false, t = 0;
    for (; g.state === 'stagger' && t < 5; t += DT) {
      gi = g.step(sense());
      struck ||= gi.strike;
      told ||= gi.telegraph > 0;
    }
    expect(struck).toBe(false);
    expect(t).toBeGreaterThan(STAGGER - 3 * DT);
    expect(t).toBeLessThan(STAGGER + 3 * DT);
    // It winds up again from the start and only then cuts.
    let again = 0;
    for (; !gi.strike && again < 5; again += DT) gi = g.step(sense());
    expect(again).toBeGreaterThan(GOBLIN.telegraph - 3 * DT);

    const s = new SlingerBrain(0);
    let si = s.step(sense({ dist: 12 }));
    for (let i = 0; i < 600 && si.telegraph < 0.5; i++) si = s.step(sense({ dist: 12 }));
    expect(si.telegraph).toBeGreaterThanOrEqual(0.5);
    s.stagger(STAGGER);
    let thrown = false;
    for (t = 0; s.state === 'stagger' && t < 5; t += DT) thrown ||= s.step(sense({ dist: 12 })).throwStone;
    expect(thrown).toBe(false);
    expect(t).toBeGreaterThan(STAGGER - 3 * DT);
    for (again = 0; !si.throwStone && again < 5; again += DT) si = s.step(sense({ dist: 12 }));
    expect(again).toBeGreaterThan(SLINGER.telegraph - 3 * DT);
    expect(again).toBeLessThan(5);
  });

  it('the Stone Guardian: interrupted in any wind-up it throws nothing, reels for the time given, then fights on', () => {
    const sense = (over: Partial<Sense> = {}): Sense => ({ dt: DT, hasTarget: true, dist: 3, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over });
    const threw = (it: ReturnType<GuardianBrain['step']>): boolean =>
      !!(it.slam || it.sweep || it.orb || it.boulder || it.stomp || it.landing) || it.leap || it.move === 'charge' || it.telegraph !== 'none';
    // Where each tell comes up: health (phase) and range.
    const where: Record<keyof typeof GUARDIAN_ARTS, Partial<Sense>> = {
      slam: {}, sweep: {}, orbs: { dist: 10 }, charge: { dist: 20 }, boulder: { dist: 10, hpFrac: 0.4 }, stomp: { dist: 3, hpFrac: 0.4 },
    };
    for (const tell of Object.keys(GUARDIAN_ARTS) as (keyof typeof GUARDIAN_ARTS)[]) {
      const s = sense(where[tell]);
      const b = new GuardianBrain();
      let it = b.step(s);
      for (let i = 0; i < 60 * 40 && !(it.telegraph === tell && it.telegraphFrac > 0.5); i++) it = b.step(s);
      expect(it.telegraph, tell).toBe(tell);
      b.interrupt(STAGGER);
      expect(b.state, tell).toBe('selfStun');
      let t = 0;
      for (; t < STAGGER - 2 * DT; t += DT) {
        it = b.step(s);
        expect(threw(it), `${tell} at ${t.toFixed(2)}`).toBe(false);
        expect(it.stunned, tell).toBe(true);
      }
      // It comes out of the reel into `idle` and picks its next pattern as ever.
      let next = false;
      for (let i = 0; i < 60 * 6 && !next; i++) next = b.step(s).telegraph !== 'none';
      expect(next, tell).toBe(true);
    }
  });

  it('the Stone Guardian: a volley, a charge, a leap and a double slam are cut short where they are', () => {
    const sense = (over: Partial<Sense> = {}): Sense => ({ dt: DT, hasTarget: true, dist: 3, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over });
    // Mid volley: the orbs still to come never leave.
    const v = new GuardianBrain();
    let orbs = 0, it = v.step(sense({ dist: 10 }));
    for (let i = 0; i < 600 && !it.orb; i++) it = v.step(sense({ dist: 10 }));
    expect(it.orb?.index).toBe(0);
    v.interrupt(1);
    for (let t = 0; t < 1 - 2 * DT; t += DT) if (v.step(sense({ dist: 10 })).orb) orbs++;
    expect(orbs).toBe(0);
    // Mid charge: it stops running.
    const c = new GuardianBrain();
    it = c.step(sense({ dist: 20 }));
    for (let i = 0; i < 600 && it.move !== 'charge'; i++) it = c.step(sense({ dist: 20 }));
    expect(it.move).toBe('charge');
    c.interrupt(1);
    expect(c.step(sense({ dist: 20 })).move).toBe('none');
    // Mid leap wind-up: no hop, and no landing shockwave.
    const l = new GuardianBrain();
    l.step(sense());
    expect(l.beginLeap()).toBe(true);
    l.step(sense());
    l.interrupt(1);
    let hopped = false;
    for (let t = 0; t < 3; t += DT) {
      it = l.step(sense({ dist: 30, hasTarget: true }));
      hopped ||= it.leap || !!it.landing;
      if (it.telegraph !== 'none') break;
    }
    expect(hopped).toBe(false);
    // Phase 2, first slam of two: the second ring does not follow.
    const d = new GuardianBrain();
    it = d.step(sense({ hpFrac: 0.4 }));
    for (let i = 0; i < 600 && it.telegraph !== 'slam'; i++) it = d.step(sense({ hpFrac: 0.4 }));
    d.interrupt(1);
    let slams = 0;
    for (let t = 0; t < 1 - 2 * DT; t += DT) if (d.step(sense({ hpFrac: 0.4 })).slam) slams++;
    expect(slams).toBe(0);
    // Asleep, or with its core already open, it is not moved; a longer reel is not cut short.
    const z = new GuardianBrain();
    z.interrupt(1);
    expect(z.state).toBe('dormant');
    const r = new GuardianBrain();
    r.step(sense());
    r.interrupt(2);
    r.interrupt(0.5);
    let reel = 0;
    while (r.step(sense()).stunned && reel < 5) reel += DT;
    expect(reel).toBeGreaterThan(2 - 3 * DT);
    expect(reel).toBeLessThan(2 + 3 * DT);
  });

  it('is deterministic: the same interruption twice is the same fight', () => {
    const sense = (): Sense => ({ dt: DT, hasTarget: true, dist: 3, dy: 0, visible: true, hpFrac: 0.4, onGround: true });
    const run = (): string => {
      const b = new GuardianBrain(), log: string[] = [];
      for (let i = 0; i < 60 * 30; i++) {
        const it = b.step(sense());
        if (i % 240 === 100) b.interrupt(0.8);
        log.push(`${b.state}:${it.telegraph}`);
      }
      return log.join('|');
    };
    expect(run()).toBe(run());
  });
});

describe('readable counters: the tells and the targets in the source', () => {
  const FILES = ['../src/npc/Guards.ts', '../src/npc/society/Duels.ts', '../src/npc/realm/RoadFoes.ts', '../src/npc/monsters/Monsters.ts'] as const;

  it('every telegraph in Guards, Duels, RoadFoes and Monsters says what the art is', () => {
    const counts: Record<string, number> = {};
    for (const f of FILES) {
      const src = NPC_SOURCES[f];
      expect(src, f).toBeTruthy();
      const calls = telegraphCalls(src);
      counts[f] = calls.length;
      for (const call of calls) {
        expect(call, f).toMatch(/\bintent\b/);
        // It rides on the fighter who throws it; only a Ground Rune, marked on the ground, belongs to no body.
        if (!/\br\.fuse\b/.test(call)) expect(call, f).toMatch(/\bby\b/);
      }
    }
    // The scan really found them (two per swordsman, a caster's three and its rune, a goblin's, a slinger's, the Guardian's two).
    expect(counts).toEqual({ [FILES[0]]: 2, [FILES[1]]: 2, [FILES[2]]: 4, [FILES[3]]: 4 });
  });

  it('every blow at the player from those files carries the art`s intent', () => {
    for (const f of FILES) {
      const src = NPC_SOURCES[f];
      const blows = src.split('\n').filter((l) => l.includes('strikePlayer('));
      expect(blows.length, f).toBeGreaterThan(0);
      for (const l of blows) expect(l, f).toMatch(/\bintent\b/);
    }
  });

  it('every fighter that telegraphs can be read and cancelled; a cart, an ox and a villager at peace cannot', () => {
    const guards = NPC_SOURCES[FILES[0]], duels = NPC_SOURCES[FILES[1]], foes = NPC_SOURCES[FILES[2]], monsters = NPC_SOURCES[FILES[3]];
    // A `CombatTarget` with both members: the villager (through its art port), a road foe's actor, a cave mob.
    for (const src of [guards, foes, monsters]) {
      expect(src).toMatch(/\n  openArt\(\): OpenArt \| null \{/);
      expect(src).toMatch(/\n  cancelArt\(staggerSec: number\): void \{/);
      expect(src).toMatch(/\.art\.track\(|\bart\.track\(/);
      expect(src).toContain('clearTelegraph(');
    }
    // The port is null for a villager who is neither a guard nor in a bout: nothing to read.
    expect(guards).toContain('art: ArtPort | null = null;');
    expect(guards).toContain('return this.art && this.alive ? this.art.read() : null;');
    // A duelist has no target of his own: the bout lends its port to the villager's through `Guards.duelist`.
    expect(duels).not.toMatch(/\n  openArt\(/);
    expect(duels).toMatch(/art: \{ read: \(\) => window\.read\(\), cancel: \(sec\) => this\.knockOut\(bout, sec\) \}/);
    expect(duels).toContain('guards.duelist(vid, bout)');
    expect(duels).toContain('b.window.track(foeArt(st, it), dt, true);');
    expect(guards).toContain('t.art = bout?.art ??');
    // Cancelling goes through the fighter's own parry stagger (the Guardian: its reel).
    expect(guards).toContain('rig.brain.stagger(seconds);');
    expect(duels).toContain('b.brain.stagger(seconds);');
    expect(foes).toContain('foe.brain.stagger(seconds);');
    expect(monsters).toContain('m.goblin?.stagger(seconds);');
    expect(monsters).toContain('m.slinger?.stagger(seconds);');
    expect(monsters).toContain('m.guardian.interrupt(seconds);');
    // What only rolls, pulls or is led has no art: the plain actor of a cart or an ox says nothing.
    const actor = NPC_SOURCES['../src/npc/realm/EntityActor.ts'];
    expect(actor).toBeTruthy();
    expect(actor).not.toContain('openArt');
    expect(actor).not.toContain('cancelArt');
    // An art aimed at someone else is not the player's to answer.
    expect(guards).toMatch(/rig\.art\.track\([^\n]*, dt, !mob\);/);
    expect(foes).toMatch(/foe\.actor\.art\.track\(intent, dt, onPlayer\);/);
    expect((monsters.match(/m\.art\.track\([^\n]*, dt, foe\?\.kind === 'player'\);/g) ?? []).length).toBe(3);
  });
});
