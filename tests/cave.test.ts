/**
 * Milestone 1, Piece 3 ("Put 'em up") — the cave, its monsters, raids and the martial ladder.
 * Everything here is headless: the pure monster brains, the sim's cave census / raids / XP /
 * tempering, and the cave geometry the bodies stand in. No three.js scene, no DOM.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CAVE_MOUTH, DAY, GOODS, anyNegative, auditGoods, caveActive, coinTotal, createVillageSim, martialLevel,
  restoreVillageSim, swordMult, xpForNext,
} from '../src/sim';
import type { SimEvent, VillageSim } from '../src/sim';
import {
  GOBLIN, GUARDIAN, GoblinBrain, GuardianBrain, SLIME, SLINGER, SlimeBrain, SlingerBrain, createGuardianProgress, guardianEscape,
  guardianHide, guardianPounce,
  guardianGoalY, guardianLanding, guardianLeapLift, guardianPitted, type GuardianArena, type GuardianEscapeInput, type GuardianProgress,
  type GuardianState, type Sense,
} from '../src/npc/monsters/brains';
import { CLASS_STATS, chainSeconds, weaponStats } from '../src/combat/weapons/classes';
import { NpcBody } from '../src/npc/NpcBody';
import { PathService, findPath, isStandable } from '../src/npc/Pathfinder';
import { BlockId, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion, type RegionManifest } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const DT = 1 / 60;

function sense(over: Partial<Sense> = {}): Sense {
  return { dt: DT, hasTarget: true, dist: 4, dy: 0, visible: true, hpFrac: 1, onGround: true, ...over };
}

function expectHonest(sim: VillageSim, label = ''): void {
  expect(coinTotal(sim.state), `coin total ${label}`).toBe(sim.coinExpected);
  const drift = auditGoods(sim.state);
  for (const g of GOODS) expect(drift[g], `goods audit: ${g} ${label}`).toBe(0);
  expect(anyNegative(sim.state), `negative bin ${label}`).toBe(false);
}

function events(sim: VillageSim): SimEvent[] {
  return sim.drainEvents();
}

function clear(sim: VillageSim, chamber: 'grotto' | 'camp' | 'hall'): void {
  const ch = sim.state.cave.chambers.find((c) => c.id === chamber)!;
  const kind = chamber === 'grotto' ? 'slime' : chamber === 'camp' ? 'goblin' : 'guardian';
  while (ch.alive > 0) sim.monsterSlain({ kind, chamber, byPlayer: true });
}

// ------------------------------------------------------------------ monster brains

describe('slime brain', () => {
  it('rests, crouches, then launches a ballistic hop — and squashes on the way', () => {
    const b = new SlimeBrain(0);
    let hops = 0, sawCrouch = false, sawStretch = false, t = 0, firstHopAt = -1;
    let air = 0;
    for (let i = 0; i < 60 * 4; i++, t += DT) {
      // A crude body: 0.5 s in the air after every hop.
      const it = b.step(sense({ onGround: air <= 0 }));
      air = Math.max(0, air - DT);
      if (it.squash > 0.5) sawCrouch = true;
      if (it.squash < -0.2) sawStretch = true;
      if (it.hop) {
        hops++;
        air = 0.5;
        if (firstHopAt < 0) firstHopAt = t;
      }
    }
    expect(hops).toBeGreaterThanOrEqual(3);
    expect(hops).toBeLessThanOrEqual(5);
    expect(sawCrouch).toBe(true);
    expect(sawStretch).toBe(true);
    expect(firstHopAt).toBeLessThanOrEqual(SLIME.hopEvery);
  });

  it('a group does not hop in unison, and only chases inside its aggro range', () => {
    const first = (phase: number) => {
      const b = new SlimeBrain(phase);
      for (let i = 0; i < 600; i++) if (b.step(sense()).hop) return i;
      return -1;
    };
    expect(first(0)).not.toBe(first(1));
    const b = new SlimeBrain(0);
    expect(b.step(sense({ dist: SLIME.aggro - 1 })).chase).toBe(true);
    expect(b.step(sense({ dist: SLIME.aggro + 1 })).chase).toBe(false);
    expect(b.step(sense({ hasTarget: false })).chase).toBe(false);
  });

  it('splits once: a slimelet has a fraction of the health and does not split again', () => {
    expect(SLIME.miniHp).toBeLessThan(SLIME.hp / 2);
    expect(SLIME.miniContactDamage).toBeLessThan(SLIME.contactDamage);
  });
});

describe('goblin raider brain', () => {
  it('runs in, winds the cleaver up for the telegraph, then strikes once', () => {
    const b = new GoblinBrain();
    expect(b.step(sense({ dist: 8 })).move).toBe('chase');
    let t = 0, struck = -1, sawTell = false;
    for (let i = 0; i < 120 && struck < 0; i++, t += DT) {
      const it = b.step(sense({ dist: GOBLIN.reach - 0.3 }));
      if (it.telegraph > 0) sawTell = true;
      if (it.strike) struck = t;
    }
    expect(sawTell).toBe(true);
    expect(struck).toBeGreaterThanOrEqual(GOBLIN.telegraph - 2 * DT);
    expect(struck).toBeLessThanOrEqual(GOBLIN.telegraph + 3 * DT);
    // Recovering: no second blow straight away.
    let again = false;
    for (let i = 0; i < Math.floor(GOBLIN.recover / DT) - 2; i++) if (b.step(sense({ dist: 1 })).strike) again = true;
    expect(again).toBe(false);
  });

  it('breaks and runs below a quarter health; a parry leaves it reeling', () => {
    const b = new GoblinBrain();
    const it = b.step(sense({ hpFrac: GOBLIN.fleeBelow - 0.01, dist: 1 }));
    expect(it.move).toBe('flee');
    expect(it.fleeing).toBe(true);
    const c = new GoblinBrain();
    c.stagger(1);
    let acted = false;
    for (let i = 0; i < 55; i++) {
      const o = c.step(sense({ dist: 1 }));
      if (o.strike || o.telegraph > 0 || o.move !== 'none') acted = true;
    }
    expect(acted).toBe(false);
  });
});

describe('goblin slinger brain', () => {
  it('keeps its distance and lobs a parryable stone after a telegraph', () => {
    const b = new SlingerBrain(0);
    let thrown = 0, tell = 0, t = 0, windupStart = -1, throwAt = -1;
    for (let i = 0; i < 60 * 6; i++, t += DT) {
      const it = b.step(sense({ dist: 13 }));
      expect(it.parryable).toBe(true);
      if (it.telegraph > 0) {
        tell++;
        if (windupStart < 0) windupStart = t;
      }
      if (it.throwStone) {
        thrown++;
        if (throwAt < 0) throwAt = t;
      }
    }
    expect(thrown).toBeGreaterThanOrEqual(2);
    expect(tell).toBeGreaterThan(20);
    expect(throwAt - windupStart).toBeGreaterThanOrEqual(SLINGER.telegraph - 2 * DT);
    expect(throwAt - windupStart).toBeLessThanOrEqual(SLINGER.telegraph + 3 * DT);
  });

  it('backs off when crowded, closes when too far, and holds fire without a line of sight', () => {
    const b = new SlingerBrain(1);
    expect(b.step(sense({ dist: SLINGER.holdMin - 2 })).move).toBe('retreat');
    expect(b.step(sense({ dist: SLINGER.holdMax + 3 })).move).toBe('approach');
    const c = new SlingerBrain(0);
    let thrown = false;
    for (let i = 0; i < 600; i++) if (c.step(sense({ dist: 13, visible: false })).throwStone) thrown = true;
    expect(thrown).toBe(false);
  });
});

describe('Stone Guardian brain', () => {
  /** Run until `pred` returns true; returns the seconds it took (or -1). */
  function run(b: GuardianBrain, s: () => Sense, pred: (it: ReturnType<GuardianBrain['step']>) => boolean, max = 30): number {
    let t = 0;
    for (let i = 0; i < max * 60; i++, t += DT) if (pred(b.step(s()))) return t;
    return -1;
  }

  it('sleeps until someone walks into the hall', () => {
    const b = new GuardianBrain();
    for (let i = 0; i < 300; i++) b.step(sense({ dist: GUARDIAN.wakeRange + 5 }));
    expect(b.state).toBe('dormant');
    b.step(sense({ dist: GUARDIAN.wakeRange - 1 }));
    expect(b.state).toBe('idle');
  });

  it('ground slam: 1.1 s of red-gold ring, UNBLOCKABLE, shallow crater', () => {
    const b = new GuardianBrain();
    const near = () => sense({ dist: 3 });
    expect(run(b, near, () => b.state === 'slamWindup')).toBeGreaterThanOrEqual(0);
    let frac = 0;
    const t = run(b, near, (it) => {
      if (it.telegraph === 'slam') frac = Math.max(frac, it.telegraphFrac);
      return it.slam !== null;
    });
    expect(t).toBeGreaterThanOrEqual(GUARDIAN.slamTelegraph - 3 * DT);
    expect(t).toBeLessThanOrEqual(GUARDIAN.slamTelegraph + 3 * DT);
    expect(GUARDIAN.slamTelegraph).toBeCloseTo(1.1);
    expect(frac).toBeGreaterThan(0.9);
    const b2 = new GuardianBrain();
    let slam: ReturnType<GuardianBrain['step']>['slam'] = null;
    run(b2, near, (it) => {
      if (it.slam) slam = { ...it.slam };
      return it.slam !== null;
    });
    expect(slam).toMatchObject({ unblockable: true, radius: GUARDIAN.slamRadius, damage: GUARDIAN.slamDamage });
    expect(slam!.crater).toBeGreaterThan(0);
    expect(slam!.crater).toBeLessThanOrEqual(2.5); // shallow: it scars the floor, it does not dig a pit
  });

  it('orb volley: three parryable orbs in phase 1; reflect ALL of them and the core is exposed', () => {
    const b = new GuardianBrain();
    const mid = () => sense({ dist: 10 });
    const orbs: number[] = [];
    run(b, mid, (it) => {
      if (it.orb) {
        expect(it.orb.parryable).toBe(true);
        expect(it.orb.of).toBe(GUARDIAN.volley);
        expect(it.orb.reflectDamage).toBeGreaterThan(it.orb.damage);
        orbs.push(it.orb.index);
        b.onOrbReflected();
      }
      return b.state === 'exposed';
    });
    expect(orbs).toEqual([0, 1, 2]);
    expect(b.state).toBe('exposed');
    const it = b.step(mid());
    expect(it.exposed).toBe(true);
    expect(it.stunned).toBe(true);
    expect(it.damageMult).toBe(GUARDIAN.exposedDamageMult);
    expect(it.move).toBe('none');
    // The window closes after exposedSeconds.
    const t = run(b, mid, (o) => !o.exposed);
    expect(t).toBeGreaterThan(GUARDIAN.exposedSeconds - 0.2);
    expect(t).toBeLessThan(GUARDIAN.exposedSeconds + 0.2);
  });

  it('a partial reflect does not crack the core', () => {
    const b = new GuardianBrain();
    const mid = () => sense({ dist: 10 });
    let fired = 0, exposed = false;
    run(b, mid, (it) => {
      if (it.orb) {
        fired++;
        if (fired <= 2) b.onOrbReflected();
      }
      if (it.exposed) exposed = true;
      return fired >= GUARDIAN.volley && b.state === 'idle';
    });
    expect(fired).toBe(3);
    expect(exposed).toBe(false);
    // A reflect outside a volley does nothing either.
    b.onOrbReflected();
    expect(b.state).not.toBe('exposed');
  });

  it('phase 2 at half health: enrages once, five-orb volleys, double slams', () => {
    const b = new GuardianBrain();
    b.step(sense({ dist: 10 }));
    expect(b.phase).toBe(1);
    expect(b.step(sense({ dist: 10, hpFrac: GUARDIAN.phase2At + 0.01 })).enraged).toBe(false);
    expect(b.step(sense({ dist: 10, hpFrac: GUARDIAN.phase2At })).enraged).toBe(true);
    expect(b.step(sense({ dist: 10, hpFrac: 0.4 })).enraged).toBe(false);
    expect(b.phase).toBe(2);
    expect(b.volley).toBe(GUARDIAN.volleyPhase2);
    expect(GUARDIAN.volleyPhase2).toBe(5);
    const orbs: number[] = [];
    run(b, () => sense({ dist: 10, hpFrac: 0.4 }), (it) => {
      if (it.orb) orbs.push(it.orb.index);
      return orbs.length >= 5;
    });
    expect(orbs).toEqual([0, 1, 2, 3, 4]);
    // Double slam: two rings without an idle between them.
    const c = new GuardianBrain();
    c.step(sense({ dist: 3 }));
    c.step(sense({ dist: 3, hpFrac: 0.3 }));
    let slams = 0, idleBetween = false;
    run(c, () => sense({ dist: 3, hpFrac: 0.3 }), (it) => {
      if (it.slam) slams++;
      if (slams === 1 && c.state === 'idle') idleBetween = true;
      return slams >= 2;
    });
    expect(slams).toBe(2);
    expect(idleBetween).toBe(false);
  });

  it('charges when the player hides far away or behind a wall, and stuns itself on impact', () => {
    const b = new GuardianBrain();
    const far = () => sense({ dist: GUARDIAN.chargeFrom + 4 });
    const t = run(b, far, (it) => it.telegraph === 'charge');
    expect(t).toBeGreaterThanOrEqual(0);
    expect(run(b, far, (it) => it.move === 'charge')).toBeGreaterThanOrEqual(0);
    expect(b.state).toBe('charging');
    b.onChargeImpact();
    expect(b.state).toBe('selfStun');
    const it = b.step(far());
    expect(it.stunned).toBe(true);
    expect(it.move).toBe('none');
    const hidden = new GuardianBrain();
    expect(run(hidden, () => sense({ dist: 9, visible: false }), (o) => o.telegraph === 'charge')).toBeGreaterThanOrEqual(0);
  });
});

describe('Stone Guardian crater-leap', () => {
  const ARENA: GuardianArena = { x: 32, y: 12, z: 32, radius: 12 };
  const BUSY: GuardianState[] = ['dormant', 'slamWindup', 'slamRecover', 'orbWindup', 'volley', 'watch', 'chargeWindup', 'charging', 'selfStun', 'exposed', 'leapWindup', 'leaping'];

  /** Idle on sound arena floor, closing in on a target 10 away: nothing wrong yet. */
  function input(over: Partial<GuardianEscapeInput> = {}): GuardianEscapeInput {
    return { dt: DT, state: 'idle', hopping: false, x: 30.5, y: ARENA.y, z: 30.5, arena: ARENA, seeking: true, unreachable: false, dist: 10, ...over };
  }

  /** Step until it decides to leap; returns the seconds it took (or -1). */
  function until(p: GuardianProgress, i: (t: number) => GuardianEscapeInput, max = 10): number {
    let t = 0;
    for (let k = 0; k < max * 60; k++, t += DT) if (guardianEscape(i(t), p) === 'leap') return t;
    return -1;
  }

  /** A flat stone arena with one rocket-sized crater in it, west of centre. */
  function pitArena() {
    const world = new VoxelWorld(64, 32, 64);
    world.fill(0, 0, 0, 63, ARENA.y - 1, 63, BlockId.Stone);
    const crater = { x: 28.5, y: ARENA.y - 0.5, z: 30.5, r: 4 };
    world.carveSphere(crater.x, crater.y, crater.z, crater.r);
    let feet = ARENA.y;
    while (!world.isSolid(28, feet - 1, 30)) feet--;
    const standable = (x: number, y: number, z: number): boolean => isStandable(world, x, y, z);
    return { world, crater, standable, bottom: { x: 28, y: feet, z: 30 }, from: { x: 28.5, z: 30.5 } };
  }

  function worldHash(world: VoxelWorld): number {
    let h = 2166136261;
    for (let y = 0; y < world.sizeY; y++) for (let z = 0; z < world.sizeZ; z++) for (let x = 0; x < world.sizeX; x++) h = Math.imul(h ^ world.getBlock(x, y, z), 16777619);
    return h >>> 0;
  }

  it('pitted: feet more than 1.5 below the arena floor, inside the ring, and it leaps at once', () => {
    expect(GUARDIAN.pitDepth).toBe(1.5);
    expect(guardianPitted(30.5, ARENA.y - 1.5, 30.5, ARENA)).toBe(false);
    expect(guardianPitted(30.5, ARENA.y - 1.6, 30.5, ARENA)).toBe(true);
    // Even with the player right beside the crater (nothing to walk toward).
    expect(guardianEscape(input({ y: ARENA.y - 3, seeking: false, dist: 2 }), createGuardianProgress())).toBe('leap');
    // On the floor, or up on its dais: not pitted.
    expect(until(createGuardianProgress(), () => input({ seeking: false }), 5)).toBe(-1);
    expect(until(createGuardianProgress(), () => input({ y: ARENA.y + 1, seeking: false }), 5)).toBe(-1);
    // Low but outside the ring is the Ascent, not a crater: it walked down there.
    expect(guardianPitted(ARENA.x + ARENA.radius + 5, ARENA.y - 6, ARENA.z, ARENA)).toBe(false);
    expect(until(createGuardianProgress(), () => input({ x: ARENA.x + ARENA.radius + 5, y: ARENA.y - 6, seeking: false }), 5)).toBe(-1);
  });

  it('unreachable: no route to the target while it is closing in, and it leaps at once', () => {
    expect(guardianEscape(input({ unreachable: true }), createGuardianProgress())).toBe('leap');
    // A stale answer while it is not trying to get anywhere means nothing.
    expect(until(createGuardianProgress(), () => input({ unreachable: true, seeking: false }), 5)).toBe(-1);
  });

  it('stalled: 2.5 s of closing in without getting anywhere, on its own timer', () => {
    expect(GUARDIAN.stallSeconds).toBe(2.5);
    const t = until(createGuardianProgress(), () => input());
    expect(t).toBeGreaterThanOrEqual(GUARDIAN.stallSeconds - 3 * DT);
    expect(t).toBeLessThanOrEqual(GUARDIAN.stallSeconds + 3 * DT);
    // Walking (at its own 2.6 a second) is progress, even after a player who keeps the same distance.
    expect(until(createGuardianProgress(), (s) => input({ x: 30.5 + GUARDIAN.speed * s }))).toBe(-1);
    // So is the gap closing.
    expect(until(createGuardianProgress(), (s) => input({ dist: 40 - s }))).toBe(-1);
    // Shuffling on the spot is not.
    expect(until(createGuardianProgress(), (s) => input({ x: 30.5 + 0.3 * Math.sin(s * 9) }))).toBeGreaterThan(0);
    // Standing where it meant to stand (arrived, or not closing in at all) is not a stall.
    expect(until(createGuardianProgress(), () => input({ seeking: false }))).toBe(-1);
  });

  it('the stall timer is held through its attacks, not reset by them', () => {
    // Its idles are only a second long: 1 s idle, a volley, 1 s idle, a slam, then the last 0.5 s.
    const p = createGuardianProgress();
    const script = (s: number): GuardianState => (s < 1 ? 'idle' : s < 3 ? 'volley' : s < 4 ? 'idle' : s < 6 ? 'slamWindup' : 'idle');
    const t = until(p, (s) => input({ state: script(s) }));
    expect(t).toBeGreaterThanOrEqual(6.5 - 4 * DT);
    expect(t).toBeLessThanOrEqual(6.5 + 4 * DT);
  });

  it('never during a wind-up, an attack, a charge, a stun or a leap already in progress', () => {
    for (const state of BUSY) {
      const p = createGuardianProgress();
      expect(until(p, () => input({ state, y: ARENA.y - 3, unreachable: true }), 6), state).toBe(-1);
      // ... and the moment it is idle again, it goes.
      expect(guardianEscape(input({ y: ARENA.y - 3 }), p), state).toBe('leap');
    }
    // The hop arc is still playing on the body.
    expect(until(createGuardianProgress(), () => input({ hopping: true, y: ARENA.y - 3, unreachable: true }), 6)).toBe(-1);
  });

  it('cannot chain leaps: 4 s must pass after it lands', () => {
    expect(GUARDIAN.leapCooldown).toBe(4);
    const p = createGuardianProgress();
    const pit = () => input({ y: ARENA.y - 3, unreachable: true });
    expect(guardianEscape(pit(), p)).toBe('leap');
    // The leap itself (wind-up + arc) does not run the cooldown down.
    for (let k = 0; k < 2 * 60; k++) expect(guardianEscape({ ...pit(), state: k < 60 ? 'leapWindup' : 'leaping' }, p)).toBe('none');
    // It does run through the second of recovery after the landing, and then 3 more of being stuck.
    for (let k = 0; k < 60; k++) expect(guardianEscape({ ...pit(), state: 'slamRecover' }, p)).toBe('none');
    const t = until(p, pit);
    expect(t).toBeGreaterThanOrEqual(GUARDIAN.leapCooldown - 1 - 3 * DT);
    expect(t).toBeLessThanOrEqual(GUARDIAN.leapCooldown - 1 + 3 * DT);
    // Straight after that second leap it is on cooldown again.
    expect(until(p, pit, 3.9)).toBe(-1);
  });

  it('brain: 0.9 s of slam ring, the hop, then an unblockable landing that carves nothing', () => {
    const b = new GuardianBrain();
    const far = () => sense({ dist: 10 });
    expect(b.beginLeap()).toBe(false); // dormant
    b.step(far());
    expect(b.state).toBe('idle');
    expect(b.beginLeap()).toBe(true);
    expect(b.state).toBe('leapWindup');
    expect(b.beginLeap()).toBe(false); // one at a time
    let t = 0, frac = 0, hops = 0, slams = 0, hopAt = -1, landAt = -1;
    let landing: ReturnType<GuardianBrain['step']>['landing'] = null;
    for (let i = 0; i < 4 * 60 && landAt < 0; i++, t += DT) {
      const it = b.step(far());
      if (it.slam || it.orb || it.move !== 'none') slams++;
      if (hopAt < 0) {
        expect(it.telegraph).toBe('slam'); // the slam's ring and raised fists
        frac = Math.max(frac, it.telegraphFrac);
      }
      if (it.leap) {
        hops++;
        hopAt = t;
        expect(b.state).toBe('leaping');
      }
      if (it.landing) {
        landing = { ...it.landing };
        landAt = t;
      }
    }
    expect(GUARDIAN.leapTelegraph).toBeCloseTo(0.9);
    expect(hopAt).toBeGreaterThanOrEqual(GUARDIAN.leapTelegraph - 3 * DT);
    expect(hopAt).toBeLessThanOrEqual(GUARDIAN.leapTelegraph + 3 * DT);
    expect(frac).toBeGreaterThan(0.9);
    expect(hops).toBe(1);
    expect(slams).toBe(0);
    expect(landAt - hopAt).toBeGreaterThanOrEqual(GUARDIAN.leapSeconds - 3 * DT);
    expect(landAt - hopAt).toBeLessThanOrEqual(GUARDIAN.leapSeconds + 3 * DT);
    expect(landing).toEqual({ unblockable: true, radius: GUARDIAN.leapRadius, damage: GUARDIAN.slamDamage, telegraph: GUARDIAN.leapTelegraph, crater: 0 });
    expect(GUARDIAN.leapRadius).toBeCloseTo(5);
    // It recovers like after a slam, then carries on with the fight.
    expect(b.state).toBe('slamRecover');
    expect(b.beginLeap()).toBe(false);
    for (let i = 0; i < 2 * 60 && b.state !== 'idle'; i++) b.step(far());
    expect(b.state).toBe('idle');
    // Not out of a wind-up either.
    const c = new GuardianBrain();
    for (let i = 0; i < 10 * 60 && c.state !== 'slamWindup'; i++) c.step(sense({ dist: 3 }));
    expect(c.state).toBe('slamWindup');
    expect(c.beginLeap()).toBe(false);
    expect(c.state).toBe('slamWindup');
  });

  it('lands on sound arena floor beside the crater, on the side its target is on', () => {
    const t = pitArena();
    expect(guardianPitted(t.from.x, t.bottom.y, t.from.z, ARENA)).toBe(true);
    expect(isStandable(t.world, t.bottom.x, ARENA.y, t.bottom.z)).toBe(false); // nothing to stand on at floor level
    for (const side of [1, -1]) {
      const toward = { x: t.from.x + side * 9, z: t.from.z + 2 };
      const cell = guardianLanding(ARENA, t.from, toward, t.standable)!;
      expect(cell, `side ${side}`).not.toBeNull();
      expect(cell.y).toBe(ARENA.y);
      expect(isStandable(t.world, cell.x, cell.y, cell.z)).toBe(true);
      expect(Math.hypot(cell.x + 0.5 - ARENA.x, cell.z + 0.5 - ARENA.z)).toBeLessThanOrEqual(ARENA.radius);
      // Not in the crater, nor on its lip: the whole 3 x 3 footing is floor, with room above it.
      expect(Math.hypot(cell.x + 0.5 - t.crater.x, cell.z + 0.5 - t.crater.z)).toBeGreaterThan(t.crater.r);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        expect(SOLID[t.world.getBlock(cell.x + dx, ARENA.y - 1, cell.z + dz)], `floor ${dx},${dz}`).toBe(1);
        expect(SOLID[t.world.getBlock(cell.x + dx, ARENA.y, cell.z + dz)], `feet ${dx},${dz}`).toBe(0);
      }
      // The nearest such floor, on the target's side of the crater.
      expect(Math.sign(cell.x + 0.5 - t.from.x)).toBe(side);
      expect(Math.hypot(cell.x + 0.5 - t.from.x, cell.z + 0.5 - t.from.z)).toBeLessThan(t.crater.r + 3);
      expect(Math.hypot(cell.x + 0.5 - toward.x, cell.z + 0.5 - toward.z)).toBeLessThan(Math.hypot(t.from.x - toward.x, t.from.z - toward.z));
    }
    // A target outside the ring does not pull the landing out of it.
    const out = guardianLanding(ARENA, t.from, { x: ARENA.x - 40, z: ARENA.z }, t.standable)!;
    expect(Math.hypot(out.x + 0.5 - ARENA.x, out.z + 0.5 - ARENA.z)).toBeLessThanOrEqual(ARENA.radius);
    // From sound floor (a stall) the leap still goes somewhere.
    const on = guardianLanding(ARENA, { x: 38.5, z: 36.5 }, { x: 30.5, z: 36.5 }, t.standable)!;
    expect(Math.hypot(on.x + 0.5 - 38.5, on.z + 0.5 - 36.5)).toBeGreaterThanOrEqual(GUARDIAN.leapMin);
    // No floor left at all: no landing (the live Guardian falls back to its dais).
    expect(guardianLanding(ARENA, t.from, { x: 40, z: 30 }, () => false)).toBeNull();
  });

  it('the approach aims at the arena floor, not at the bottom of the crater it stands in', () => {
    const t = pitArena();
    expect(t.bottom.y).toBeLessThan(ARENA.y - GUARDIAN.pitDepth);
    expect(guardianGoalY(t.from.x, t.bottom.y, t.from.z, ARENA)).toBe(ARENA.y);
    expect(guardianGoalY(t.from.x, ARENA.y, t.from.z, ARENA)).toBe(ARENA.y);
    expect(guardianGoalY(t.from.x, ARENA.y + 1, t.from.z, ARENA)).toBe(ARENA.y); // on its dais
    // Down the Ascent after the player (low, outside the ring) it keeps aiming at its own level.
    expect(guardianGoalY(ARENA.x + ARENA.radius + 6, ARENA.y - 7, ARENA.z, ARENA)).toBe(ARENA.y - 7);
  });

  it('the leap puts a body from the crater floor onto the arena floor and removes no voxel', () => {
    const t = pitArena();
    const paths = new PathService(t.world, { expansionsPerUpdate: 4000 });
    const body = new NpcBody(t.world, paths, { speed: GUARDIAN.speed });
    body.placeAt(t.bottom);
    for (let i = 0; i < 30; i++) body.update(DT);
    expect(body.position.y).toBeLessThan(ARENA.y - GUARDIAN.pitDepth);
    // It cannot walk out: this is the pit the leap exists for.
    const cell = guardianLanding(ARENA, body.position, { x: 44.5, z: 30.5 }, t.standable)!;
    expect(paths.solveSync(body.cell(), cell).reachable).toBe(false);
    const before = worldHash(t.world), revision = t.world.revision;
    body.hopTo(cell, GUARDIAN.leapSeconds);
    expect(body.hopping).toBe(true);
    for (let i = 0; i < 90; i++) {
      paths.update();
      body.update(DT);
    }
    expect(body.hopping).toBe(false);
    expect(body.cell()).toEqual(cell);
    expect(body.position.y).toBeCloseTo(ARENA.y, 3);
    expect(body.onGround).toBe(true);
    expect(guardianPitted(body.position.x, body.position.y, body.position.z, ARENA)).toBe(false);
    expect(t.world.revision).toBe(revision);
    expect(worldHash(t.world)).toBe(before);
  });

  it('out of a deep shaft the leap is drawn up the hole and over the rim, not through the rock', () => {
    // A rocket crater is drawn exactly as the body's own hop arc: nothing added.
    for (const across of [0, 0.2, 0.5, 0.9, 1]) {
      expect(guardianLeapLift(GUARDIAN.leapArcDepth, across)).toBe(0);
      expect(guardianLeapLift(2, across)).toBe(0);
      expect(guardianLeapLift(-4, across)).toBe(0); // a leap down off its dais
    }
    // Deeper: take-off and landing stay put, and the rest is only ever lifted.
    expect(guardianLeapLift(12, 0)).toBe(0);
    expect(guardianLeapLift(12, 1)).toBeCloseTo(0, 9);
    for (let across = 0; across <= 1.0001; across += 0.05) expect(guardianLeapLift(12, across)).toBeGreaterThanOrEqual(0);

    // A shaft 12 deep in the arena floor, three voxels across each way, and the real hop out of it.
    const arena: GuardianArena = { ...ARENA, y: 20 };
    const world = new VoxelWorld(64, 48, 64);
    world.fill(0, 0, 0, 63, arena.y - 1, 63, BlockId.Stone);
    const depth = 12, shaft = { x: 28, z: 30 };
    for (let y = arena.y - depth; y < arena.y; y++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      if (Math.hypot(dx, dz) <= 3) world.setBlock(shaft.x + dx, y, shaft.z + dz, BlockId.Air);
    }
    const standable = (x: number, y: number, z: number): boolean => isStandable(world, x, y, z);
    const paths = new PathService(world, { expansionsPerUpdate: 4000 });
    const body = new NpcBody(world, paths, { speed: GUARDIAN.speed });
    body.placeAt({ x: shaft.x, y: arena.y - depth, z: shaft.z });
    for (let i = 0; i < 30; i++) body.update(DT);
    expect(body.position.y).toBeCloseTo(arena.y - depth, 3);
    const from = { x: body.position.x, y: body.position.y, z: body.position.z };
    const cell = guardianLanding(arena, from, { x: from.x + 9, z: from.z }, standable)!;
    body.hopTo(cell, GUARDIAN.leapSeconds);
    const rise = body.position.y - from.y, span = Math.hypot(body.position.x - from.x, body.position.z - from.z);
    expect(rise).toBeCloseTo(depth, 3);
    expect(span).toBeGreaterThanOrEqual(GUARDIAN.leapMin);
    // Three probes up the middle of the figure, as drawn: how many frames have one inside rock?
    const inRock = (x: number, y: number, z: number): boolean => [0.6, 1.6, 2.6].some((h) => world.isSolid(Math.floor(x), Math.floor(y + h), Math.floor(z)));
    let plain = 0, lifted = 0, frames = 0, top = -Infinity, last = from.y;
    while (body.hopping) {
      const rp = body.renderPosition;
      const y = rp.y + guardianLeapLift(rise, 1 - Math.hypot(rp.x - body.position.x, rp.z - body.position.z) / span);
      if (inRock(rp.x, rp.y, rp.z)) plain++;
      if (inRock(rp.x, y, rp.z)) lifted++;
      // One continuous flight: a fast launch (12 voxels up in a third of the leap), never a jump cut.
      expect(Math.abs(y - last)).toBeLessThan(1.5);
      last = y;
      top = Math.max(top, y);
      frames++;
      body.update(DT);
    }
    expect(frames).toBeGreaterThan(30);
    expect(plain, 'control: the bare hop arc cuts through the rim').toBeGreaterThanOrEqual(3);
    expect(lifted).toBe(0);
    // It clears the floor, and does not fly off into the hall's roof to do it.
    expect(top).toBeGreaterThan(arena.y + 0.5);
    expect(top).toBeLessThan(arena.y + 5);
    expect(body.position.y).toBeCloseTo(arena.y, 3);
    expect(body.renderPosition.y).toBeCloseTo(arena.y, 3);
  });

  it('the live leap and its landing never call a voxel-removing function', () => {
    const raw = import.meta.glob('../src/npc/monsters/Monsters.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw)).toHaveLength(1);
    const src = Object.values(raw)[0];
    // `stepGuardianLeap` is the last method of the file: everything the leap does is in it.
    const start = src.indexOf('private stepGuardianLeap(');
    expect(start).toBeGreaterThan(0);
    const leap = src.slice(start);
    for (const call of ['guardianEscape(', 'guardianLanding(', 'hopTo(', 'it.landing', 'strikePlayer(', 'unblockable: true', 'addShake(']) expect(leap, call).toContain(call);
    expect(/\n  (private |public |protected )?\w+\(/.test(leap.slice(1)), 'still the last method').toBe(false);
    expect(/\.explode\(|carveSphere\(|setBlock\(|emit\('explosion'/.test(leap)).toBe(false);
    // Control: the same scan does see the slam's and the charge's craters above it.
    expect(src.slice(0, start).match(/\.explode\(/g)!.length).toBeGreaterThanOrEqual(2);
    // And the Guardian is routed through it every frame it has someone to fight.
    expect(src.slice(0, start)).toContain('this.stepGuardianLeap(m, s, it, t)');
  });
});

// ------------------------------------------------------------------ cave census, respawn, loot

describe('Stone Guardian against a poker', () => {
  type Out = ReturnType<GuardianBrain['step']>;
  const awake = (): GuardianBrain => {
    const b = new GuardianBrain();
    b.step(sense({ dist: 10 }));
    expect(b.state).toBe('idle');
    return b;
  };
  /** Step until `pred`; the seconds it took, or -1. */
  function until(b: GuardianBrain, dist: number, pred: (it: Out) => boolean, max = 8): number {
    let t = 0;
    for (let i = 0; i < max * 60; i++, t += DT) if (pred(b.step(sense({ dist })))) return t;
    return -1;
  }
  const idle = (b: GuardianBrain, dist: number): void => {
    for (let i = 0; i < 30 * 60 && b.state !== 'idle'; i++) b.step(sense({ dist }));
    expect(b.state).toBe('idle');
  };

  it('has 1200 health and a stone hide that only Heavies, finishers and an open core get through', () => {
    expect(GUARDIAN.hp).toBe(1200);
    expect(guardianHide('light', false)).toBe(0.5);
    expect(guardianHide('medium', false)).toBe(0.65);
    expect(guardianHide('heavy', false)).toBe(1);
    expect(guardianHide('finisher', false)).toBe(1);
    for (const w of ['light', 'medium', 'heavy', 'finisher'] as const) expect(guardianHide(w, true)).toBe(1);
    const b = awake();
    expect(b.open).toBe(false);
    b.onChargeImpact();
    expect(b.state).toBe('idle'); // only a charge can hit a wall
  });

  it('held LMB with a spear takes more than twice as long as it did, and from inside the slam ring', () => {
    // Seconds of an uninterrupted chain against the hide: plain hits through the hide, the finisher in full.
    const seconds = (id: 'wood_bronze' | 'jade_gold'): number => {
      const s = weaponStats('spear', id);
      const chain = s.damage * ((s.hits - 1) * guardianHide(s.weight, false) + s.finisher.damage * guardianHide(s.finisher.weight, false));
      return GUARDIAN.hp / (chain / chainSeconds(s));
    };
    expect(seconds('wood_bronze')).toBeGreaterThan(20);
    expect(seconds('jade_gold')).toBeGreaterThan(12);
    // No blade kills it in under 14 s of perfect, unanswered bronze chains (8 s in jade and gold);
    // the zhanmadao, whose every hit is heavy, is the fastest: the hide does nothing to it.
    for (const c of ['jian', 'twin_daggers', 'dao', 'greatsword', 'spear', 'staff'] as const)
      for (const [tier, floor] of [['wood_bronze', 14], ['jade_gold', 8]] as const) {
        const s = weaponStats(c, tier);
        const chain = s.damage * ((s.hits - 1) * guardianHide(s.weight, false) + s.finisher.damage * guardianHide(s.finisher.weight, false));
        expect(GUARDIAN.hp / (chain / chainSeconds(s)), `${c} ${tier}`).toBeGreaterThan(floor);
      }
    // And the spear's tip no longer reaches it from outside the slam: the blade plus the body's
    // hit radius (1.9) is inside the ring the slam covers.
    expect(CLASS_STATS.spear.reach + 1.9).toBeLessThanOrEqual(GUARDIAN.slamRadius + 0.5);
  });

  it('three pokes from out of reach: it pounces at once, 0.8 s of ring, and lands an unblockable shockwave', () => {
    const b = awake();
    expect(GUARDIAN.pokeLimit).toBe(3);
    b.onPoked(6);
    b.onPoked(6);
    expect(b.step(sense({ dist: 6 })).pounce).toBe(false);
    b.onPoked(6);
    const it = b.step(sense({ dist: 6 }));
    expect(it.pounce).toBe(true);
    expect(b.state).toBe('leapWindup');
    expect(b.poked).toBe(0);
    let hopAt = -1, landAt = -1, pounces = 0, t = 0;
    let landing: Out['landing'] = null;
    for (let i = 0; i < 4 * 60 && landAt < 0; i++, t += DT) {
      const o = b.step(sense({ dist: 6 }));
      if (o.pounce) pounces++;
      if (hopAt < 0) expect(o.telegraph).toBe('slam');
      if (o.leap) hopAt = t;
      if (o.landing) {
        landing = { ...o.landing };
        landAt = t;
      }
    }
    expect(pounces).toBe(0); // the flag is one frame long
    expect(GUARDIAN.pounceTelegraph).toBeCloseTo(0.8);
    expect(hopAt).toBeGreaterThanOrEqual(GUARDIAN.pounceTelegraph - 3 * DT);
    expect(hopAt).toBeLessThanOrEqual(GUARDIAN.pounceTelegraph + 3 * DT);
    expect(landAt - hopAt).toBeLessThanOrEqual(GUARDIAN.leapSeconds + 3 * DT);
    expect(landing).toEqual({ unblockable: true, radius: GUARDIAN.leapRadius, damage: GUARDIAN.slamDamage, telegraph: GUARDIAN.pounceTelegraph, crater: 0 });
  });

  it('alternates pounce and charge, so neither answer can be camped', () => {
    const b = awake();
    const closers: string[] = [];
    for (let round = 0; round < 4; round++) {
      idle(b, 6);
      for (let i = 0; i < 3; i++) b.onPoked(6);
      const it = b.step(sense({ dist: 6 }));
      closers.push(it.pounce ? 'pounce' : b.state === 'chargeWindup' ? 'charge' : b.state);
      if (b.state === 'chargeWindup') {
        expect(until(b, 6, (o) => o.move === 'charge')).toBeGreaterThanOrEqual(0);
        b.onChargeImpact();
      }
    }
    expect(closers).toEqual(['pounce', 'charge', 'pounce', 'charge']);
    // Out of sight it cannot aim a pounce: it charges.
    const blind = awake();
    for (let i = 0; i < 3; i++) blind.onPoked(8);
    const it = blind.step(sense({ dist: 8, visible: false }));
    expect(it.pounce).toBe(false);
    expect(blind.state).toBe('chargeWindup');
  });

  it('close hits, old pokes and hits on an open core build no pressure', () => {
    const b = awake();
    for (let i = 0; i < 10; i++) b.onPoked(GUARDIAN.pokeFrom); // toe to toe
    expect(b.poked).toBe(0);
    // Two pokes, then three seconds of nothing: the third poke is a first poke again.
    expect(GUARDIAN.pokeMemory).toBe(3);
    b.onPoked(6);
    b.onPoked(6);
    for (let i = 0; i < 2.5 * 60; i++) b.step(sense({ dist: 3 }));
    expect(b.poked).toBe(2);
    for (let i = 0; i < 0.6 * 60; i++) b.step(sense({ dist: 3 }));
    expect(b.poked).toBe(0);
    b.onPoked(6);
    expect(b.poked).toBe(1);
    // Never more than the limit banked.
    for (let i = 0; i < 20; i++) b.onPoked(6);
    expect(b.poked).toBe(GUARDIAN.pokeLimit);
    // A poker who then stands inside its reach is answered by the ordinary close patterns.
    const c = awake();
    for (let i = 0; i < 3; i++) c.onPoked(6);
    expect(c.step(sense({ dist: GUARDIAN.pounceFrom - 0.5 })).pounce).toBe(false);
    expect(c.state).not.toBe('leapWindup');
    // Reeling from its own charge it is open, and hits on it are not pokes.
    const d = awake();
    expect(until(d, GUARDIAN.chargeFrom + 4, (o) => o.move === 'charge', 30)).toBeGreaterThanOrEqual(0);
    d.onChargeImpact();
    expect(d.open).toBe(true);
    for (let i = 0; i < 5; i++) d.onPoked(8);
    expect(d.poked).toBe(0);
    // Asleep, nothing counts; reset forgets everything.
    const e = new GuardianBrain();
    e.onPoked(8);
    expect(e.poked).toBe(0);
    b.reset();
    expect(b.poked).toBe(0);
  });

  it('a pounce lands two voxels short of its target on sound 3 x 3 footing, or not at all', () => {
    const flat = (_x: number, y: number, _z: number): boolean => y === 10;
    const at = guardianPounce({ x: 0.5, z: 0.5 }, { x: 10.5, y: 10, z: 0.5 }, flat)!;
    expect(at).toEqual({ x: 8, y: 10, z: 0 });
    expect(Math.hypot(at.x + 0.5 - 10.5, at.z + 0.5 - 0.5)).toBeCloseTo(GUARDIAN.pounceShort, 5);
    // The target on a ledge one up or in a dip: it lands at their height.
    expect(guardianPounce({ x: 0.5, z: 0.5 }, { x: 10.5, y: 12, z: 0.5 }, (_x, y) => y === 12)!.y).toBe(12);
    expect(guardianPounce({ x: 0.5, z: 0.5 }, { x: 10.5, y: 12.4, z: 0.5 }, (_x, y) => y === 10)!.y).toBe(10);
    // A hole where it would land: the nearest sound footing instead, still within two cells.
    const holed = (x: number, y: number, z: number): boolean => y === 10 && !(x >= 7 && x <= 9 && z === 0);
    const beside = guardianPounce({ x: 0.5, z: 0.5 }, { x: 10.5, y: 10, z: 0.5 }, holed)!;
    expect(beside).not.toBeNull();
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) expect(holed(beside.x + dx, beside.y, beside.z + dz)).toBe(true);
    expect(Math.hypot(beside.x + 0.5 - 8.5, beside.z + 0.5 - 0.5)).toBeLessThanOrEqual(3);
    // No floor at all: no pounce point (the caller slams where it stands).
    expect(guardianPounce({ x: 0.5, z: 0.5 }, { x: 10.5, y: 10, z: 0.5 }, () => false)).toBeNull();
    // Standing on top of it: it comes straight down where it is.
    expect(guardianPounce({ x: 4.5, z: 4.5 }, { x: 4.5, y: 10, z: 4.5 }, flat)).toEqual({ x: 4, y: 10, z: 4 });
  });
});

describe('cave sim: census and respawn', () => {
  it('starts full: 6 slimes, 5 goblins, one Guardian', () => {
    const sim = createVillageSim({ seed: 1 });
    expect(sim.state.cave.chambers.map((c) => [c.id, c.alive, c.total])).toEqual([['grotto', 6, 6], ['camp', 5, 5], ['hall', 1, 1]]);
    expect(caveActive(sim.state.cave)).toBe(true);
    expect(sim.snapshot().cave.chambers.every((c) => c.respawnInMin === 0)).toBe(true);
  });

  it('a cleared chamber refills after 2 sim-days, the boss after 4', () => {
    const sim = createVillageSim({ seed: 1, config: { raidsEnabled: false } });
    const S = sim.state;
    clear(sim, 'grotto');
    clear(sim, 'hall');
    const ev = events(sim);
    expect(ev.filter((e) => e.type === 'chamberCleared').map((e) => e.type === 'chamberCleared' && e.chamber)).toEqual(['grotto', 'hall']);
    expect(sim.snapshot().cave.chambers[0].respawnInMin).toBe(2 * DAY);
    expect(sim.snapshot().cave.chambers[2].respawnInMin).toBe(4 * DAY);
    sim.tick(2 * DAY - 1);
    expect(S.cave.chambers[0].alive).toBe(0);
    sim.tick(2);
    expect(S.cave.chambers[0].alive).toBe(6);
    expect(S.cave.chambers[2].alive).toBe(0);
    expect(events(sim).some((e) => e.type === 'caveRespawn' && e.chamber === 'grotto')).toBe(true);
    sim.tick(2 * DAY);
    expect(S.cave.chambers[2].alive).toBe(1);
    expect(S.cave.chambers[2].respawns).toBe(1);
  });

  it('never refills while the player is inside', () => {
    const sim = createVillageSim({ seed: 1, config: { raidsEnabled: false } });
    const S = sim.state;
    clear(sim, 'camp');
    sim.report({ type: 'playerInCave', inside: true });
    sim.tick(5 * DAY);
    expect(S.cave.chambers[1].alive).toBe(0);
    sim.report({ type: 'playerInCave', inside: false });
    sim.tick(1);
    expect(S.cave.chambers[1].alive).toBe(5);
  });

  it('drops are seeded: the same kills in the same order drop the same loot', () => {
    const roll = (seed: number) => {
      const sim = createVillageSim({ seed });
      const out: number[] = [];
      for (let i = 0; i < 6; i++) {
        const l = sim.monsterSlain({ kind: 'slime', chamber: 'grotto', byPlayer: true });
        out.push(l.ore, l.shards, l.cores);
      }
      for (let i = 0; i < 5; i++) {
        const l = sim.monsterSlain({ kind: i < 3 ? 'goblin' : 'slinger', chamber: 'camp', byPlayer: true });
        out.push(l.ore, l.shards, l.cores);
      }
      const boss = sim.monsterSlain({ kind: 'guardian', chamber: 'hall', byPlayer: true });
      out.push(boss.ore, boss.shards, boss.cores);
      return out;
    };
    expect(roll(7)).toEqual(roll(7));
    const a = roll(7);
    // Goblins always carry ore and a shard; the Guardian always drops its core.
    for (let i = 6; i < 11; i++) {
      expect(a[i * 3]).toBeGreaterThanOrEqual(1);
      expect(a[i * 3 + 1]).toBe(1);
    }
    expect(a.slice(-3)).toEqual([0, 12, 1]);
    // Slimelets drop nothing and are not in the census.
    const sim = createVillageSim({ seed: 7 });
    expect(sim.monsterSlain({ kind: 'mini', byPlayer: true })).toEqual({ ore: 0, shards: 0, cores: 0 });
    expect(sim.state.cave.chambers[0].alive).toBe(6);
  });

  it('survives save / load mid-respawn', () => {
    const sim = createVillageSim({ seed: 3, config: { raidsEnabled: false } });
    clear(sim, 'grotto');
    sim.playerLoot({ ore: 4, shards: 9, cores: 1 });
    sim.tick(DAY);
    const copy = restoreVillageSim(sim.serialize());
    expect(copy.hash()).toBe(sim.hash());
    sim.tick(DAY + 5);
    copy.tick(DAY + 5);
    expect(copy.state.cave.chambers[0].alive).toBe(6);
    expect(copy.hash()).toBe(sim.hash());
    expect(copy.state.player.loot).toEqual({ ore: 4, shards: 9, cores: 1 });
  });
});

// ------------------------------------------------------------------ XP, skills, tempering

describe('martial progress', () => {
  it('level 2 at 40 XP, level 3 at 120 XP', () => {
    const cfg = createVillageSim({ seed: 1 }).config;
    expect(martialLevel(cfg, 0)).toBe(1);
    expect(martialLevel(cfg, 39)).toBe(1);
    expect(martialLevel(cfg, 40)).toBe(2);
    expect(martialLevel(cfg, 119)).toBe(2);
    expect(martialLevel(cfg, 120)).toBe(3);
    expect(xpForNext(cfg, 0)).toBe(40);
    expect(xpForNext(cfg, 40)).toBe(120);
    expect(cfg.skillLevels).toEqual([1, 2, 3]);
  });

  it('Master Shen teaches the Slam at once, the Wave at level 2, the Palm at level 3', () => {
    const sim = createVillageSim({ seed: 1 });
    const P = sim.state.player;
    expect(P.skills).toEqual([false, false, false]);
    expect(sim.playerLearnSkills()).toEqual([0]);
    expect(sim.playerLearnSkills()).toEqual([]);
    // Cave kills: 5 XP a slime, 12 a goblin.
    for (let i = 0; i < 6; i++) sim.monsterSlain({ kind: 'slime', chamber: 'grotto', byPlayer: true });
    expect(P.xp).toBe(30);
    expect(sim.playerLearnSkills()).toEqual([]);
    sim.monsterSlain({ kind: 'goblin', chamber: 'camp', byPlayer: true });
    expect(P.xp).toBe(42);
    const leveled = events(sim).filter((e) => e.type === 'xpGained' && e.leveled);
    expect(leveled.length).toBe(1);
    expect(sim.playerLearnSkills()).toEqual([1]);
    // Sparring pays once a day for the lesson and once for the win.
    expect(sim.playerSpar(false)).toBe(20);
    expect(sim.playerSpar(false)).toBe(0);
    expect(sim.playerSpar(true)).toBe(50);
    expect(sim.playerSpar(true)).toBe(0);
    expect(P.xp).toBe(112);
    sim.monsterSlain({ kind: 'slinger', chamber: 'camp', byPlayer: true });
    expect(martialLevel(sim.config, P.xp)).toBe(3);
    expect(sim.playerLearnSkills()).toEqual([2]);
    expect(P.skills).toEqual([true, true, true]);
    sim.tick(DAY);
    expect(sim.playerSpar(true)).toBe(50);
    expect(sim.snapshot().gear).toMatchObject({ level: 3, skills: [true, true, true] });
  });

  it("someone else's kill pays no XP", () => {
    const sim = createVillageSim({ seed: 1 });
    sim.monsterSlain({ kind: 'goblin', chamber: 'camp', byPlayer: false });
    expect(sim.state.player.xp).toBe(0);
    expect(sim.state.player.kills).toBe(0);
    expect(sim.state.cave.chambers[1].alive).toBe(4);
  });
});

describe('blacksmith tempering and donations', () => {
  it('tempering spends the player\'s shards and REAL village iron; the books still balance', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    sim.tick(3 * DAY); // let the smith smelt some bars
    const iron = () => S.places.forge.bin.iron + S.places.barn.bin.iron;
    expect(iron()).toBeGreaterThanOrEqual(3);
    let q = sim.temperQuote();
    expect(q).toMatchObject({ tier: 1, shards: 6, iron: 3, cores: 0, ok: false });
    expect(q.reason).toContain('spirit shards');
    expect(sim.playerTemper().ok).toBe(false);
    expect(S.player.swordTier).toBe(0);

    sim.playerLoot({ shards: 20 });
    const before = iron(), consumed = S.audit.consumed.iron;
    q = sim.playerTemper();
    expect(q).toMatchObject({ tier: 1, ok: true, mult: 1.25 });
    expect(S.player.swordTier).toBe(1);
    expect(S.player.loot.shards).toBe(14);
    expect(iron()).toBe(before - 3);
    expect(S.audit.consumed.iron).toBe(consumed + 3);
    expect(swordMult(sim.config, 1)).toBe(1.25);
    expectHonest(sim, 'after tier 1');

    // Tier 2 wants a Guardian Core.
    q = sim.temperQuote();
    expect(q).toMatchObject({ tier: 2, shards: 14, iron: 6, cores: 1, ok: false });
    expect(q.reason).toContain('Guardian Core');
    sim.playerLoot({ cores: 1 });
    if (iron() < 6) sim.tick(3 * DAY);
    expect(sim.playerTemper()).toMatchObject({ tier: 2, ok: true, mult: 1.5 });
    expect(S.player.loot).toMatchObject({ shards: 0, cores: 0 });
    expectHonest(sim, 'after tier 2');

    // Tier 3: 30 shards, 10 iron, 2 cores — and then the blade can take no more.
    sim.playerLoot({ shards: 30, cores: 2 });
    for (let d = 0; d < 20 && iron() < 10; d++) sim.tick(DAY);
    expect(sim.playerTemper()).toMatchObject({ tier: 3, ok: true, mult: 1.8 });
    expect(sim.temperQuote()).toMatchObject({ tier: 0, ok: false });
    expect(sim.playerTemper().ok).toBe(false);
    expect(S.player.swordTier).toBe(3);
    expect(swordMult(sim.config, 3)).toBe(1.8);
    expect(swordMult(sim.config, 0)).toBe(1);
    expectHonest(sim, 'after tier 3');
  });

  it('an empty smithy cannot temper: no iron, no deal', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    S.audit.consumed.iron += S.places.forge.bin.iron + S.places.barn.bin.iron;
    S.places.forge.bin.iron = 0;
    S.places.barn.bin.iron = 0;
    sim.playerLoot({ shards: 6 });
    const q = sim.playerTemper();
    expect(q.ok).toBe(false);
    expect(q.reason).toContain('iron');
    expect(S.player.loot.shards).toBe(6);
  });

  it('donating puts ore and shards into the barn and earns Standing (cores are kept)', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    expect(sim.playerDonate()).toEqual({ ore: 0, shards: 0, standing: 0 });
    sim.playerLoot({ ore: 7, shards: 4, cores: 1 });
    const ore = S.places.barn.bin.ore;
    expect(sim.playerDonate()).toEqual({ ore: 7, shards: 4, standing: 15 });
    expect(S.places.barn.bin.ore).toBe(ore + 7);
    expect(S.places.barn.bin.shards).toBe(4);
    expect(S.player.loot).toEqual({ ore: 0, shards: 0, cores: 1 });
    expect(S.player.standing).toBe(15);
    expectHonest(sim, 'after donating');
    sim.tick(2 * DAY);
    expectHonest(sim, 'two days after donating');
    expect(sim.snapshot().gear).toMatchObject({ standing: 15, cores: 1 });
  });
});

// ------------------------------------------------------------------ raids

describe('monster food raids', () => {
  const food = (sim: VillageSim) => {
    const P = sim.state.places;
    return P.barn.bin.bread + P.barn.bin.grain + P.bakery.bin.bread + P.bakery.bin.grain;
  };

  it('the first pack leaves on day 2, then one every 2-3 days while the cave is alive', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    const days: number[] = [];
    for (let d = 1; d <= 30; d++) {
      sim.tick(DAY);
      for (const e of events(sim)) if (e.type === 'raidStarted') days.push(d);
    }
    expect(days[0]).toBe(2);
    expect(days.length).toBeGreaterThanOrEqual(9);
    expect(days.length).toBeLessThanOrEqual(15);
    for (let i = 1; i < days.length; i++) {
      expect(days[i] - days[i - 1]).toBeGreaterThanOrEqual(2);
      expect(days[i] - days[i - 1]).toBeLessThanOrEqual(3);
    }
    expect(S.cave.raids).toBe(days.length);
    expectHonest(sim);
  });

  it('a pack is 3-5 strong, goes for the fuller food store, and the guards answer the bell', () => {
    const sim = createVillageSim({ seed: 2 });
    const S = sim.state;
    sim.tick(4 * 60);
    events(sim);
    expect(sim.triggerRaid()).toBe(true);
    expect(sim.triggerRaid()).toBe(false); // one at a time
    const ev = events(sim).find((e) => e.type === 'raidStarted');
    expect(ev && ev.type === 'raidStarted').toBe(true);
    if (!ev || ev.type !== 'raidStarted') return;
    expect(ev.goblins + ev.slimes).toBeGreaterThanOrEqual(3);
    expect(ev.goblins + ev.slimes).toBeLessThanOrEqual(5);
    expect(ev.goblins).toBeGreaterThanOrEqual(1);
    expect(ev.slimes).toBeGreaterThanOrEqual(1);
    expect(['barn', 'bakery']).toContain(ev.target);
    const other = ev.target === 'barn' ? 'bakery' : 'barn';
    const stock = (p: 'barn' | 'bakery') => S.places[p].bin.bread + S.places[p].bin.grain;
    expect(stock(ev.target as 'barn' | 'bakery')).toBeGreaterThanOrEqual(stock(other));
    const guards = S.villagers.filter((v) => v.role === 'guard');
    expect(guards.length).toBe(3);
    expect(guards.every((g) => g.planKind === 'defend')).toBe(true);
    expect(sim.snapshot().cave.raid).toMatchObject({ target: ev.target, live: false, stolen: 0 });
    // Nobody is watching: it resolves by the roll within the hour and the guards go back to work.
    sim.tick(sim.config.raidHeadlessMin + 1);
    expect(S.cave.raid).toBeNull();
    expect(guards.every((g) => g.planKind !== 'defend')).toBe(true);
    const end = events(sim).find((e) => e.type === 'raidEnded');
    expect(end && end.type === 'raidEnded' && end.live).toBe(false);
    expect(S.cave.last).toMatchObject({ target: ev.target });
    expectHonest(sim);
  });

  it('with the guards down the raiders really carry food off — and the books say so', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    sim.tick(4 * 60);
    for (const g of S.villagers) if (g.role === 'guard') sim.report({ type: 'villagerHit', vid: g.id, dmg: 500, by: 'monster' });
    expect(S.crime.heat).toBe(0); // a monster's blow is nobody's crime
    const before = food(sim);
    sim.triggerRaid();
    const size = S.cave.raid!.goblins + S.cave.raid!.slimes;
    sim.tick(sim.config.raidHeadlessMin + 1);
    const last = S.cave.last!;
    expect(last.repelled).toBe(false);
    expect(last.stolen).toBe(Math.min(before, size * sim.config.raidStealPer));
    expect(S.audit.stolen.bread + S.audit.stolen.grain).toBe(last.stolen);
    expect(S.stats.stolenFood).toBe(last.stolen);
    expect(S.cave.raidsRepelled).toBe(0);
    expectHonest(sim, 'after a successful raid');
  });

  it('a live raid: the 3D world decides — steal, recover, and the last raider ends it', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    sim.tick(4 * 60);
    sim.triggerRaid();
    const raid = S.cave.raid!;
    sim.report({ type: 'raidLive', id: raid.id });
    expect(raid.live).toBe(true);
    sim.tick(sim.config.raidHeadlessMin + 30);
    expect(S.cave.raid, 'a live raid is not settled by the roll').not.toBeNull();

    const bin = S.places[raid.target].bin;
    const b0 = bin.bread, g0 = bin.grain;
    const got = sim.raidSteal();
    expect(got.bread + got.grain).toBe(sim.config.raidStealPer);
    expect(bin.bread + bin.grain).toBe(b0 + g0 - 6);
    expectHonest(sim, 'sack on the road');
    // The player cuts the carrier down: the sack goes back.
    sim.raidRecover(raid.target, got.bread, got.grain);
    expect(bin.bread).toBe(b0);
    expect(bin.grain).toBe(g0);
    expect(S.audit.stolen.bread + S.audit.stolen.grain).toBe(0);
    // You cannot "recover" food that was never stolen.
    sim.raidRecover(raid.target, 50, 50);
    expect(bin.bread).toBe(b0);
    expectHonest(sim, 'sack recovered');

    const size = raid.goblins + raid.slimes;
    const xp0 = S.player.xp;
    for (let i = 0; i < size; i++) sim.monsterSlain({ kind: i < raid.goblins ? 'goblin' : 'slime', raid: true, byPlayer: i === 0 });
    // Raiders are not the cave's garrison: the census is untouched.
    expect(S.cave.chambers.map((c) => c.alive)).toEqual([6, 5, 1]);
    expect(S.player.xp).toBe(xp0 + sim.config.xpKill.goblin + sim.config.xpRaidKillBonus);
    sim.report({ type: 'raidOver', id: raid.id });
    expect(S.cave.raid).toBeNull();
    expect(S.cave.last).toMatchObject({ slain: size, stolen: 0, repelled: true, live: true });
    expect(S.cave.raidsRepelled).toBe(1);
    // Fighting for the village is noticed.
    expect(S.player.standing).toBe(4);
    expect(S.player.xp).toBe(xp0 + sim.config.xpKill.goblin + sim.config.xpRaidKillBonus + sim.config.xpRaidRepelled);
    expectHonest(sim, 'raid repelled');
  });

  it('a time skip mid-raid hands the survivors back to the roll; a stale live raid times out', () => {
    const sim = createVillageSim({ seed: 4 });
    const S = sim.state;
    sim.tick(4 * 60);
    sim.triggerRaid();
    const id = S.cave.raid!.id;
    sim.report({ type: 'raidLive', id });
    sim.report({ type: 'raidAbandon', id, remaining: 2 });
    expect(S.cave.raid).toBeNull();
    expect(S.cave.last!.id).toBe(id);
    expectHonest(sim);

    sim.tick(10);
    sim.triggerRaid();
    const id2 = S.cave.raid!.id;
    sim.report({ type: 'raidLive', id: id2 });
    sim.report({ type: 'raidOver', id: id }); // a stale id is ignored
    expect(S.cave.raid).not.toBeNull();
    sim.tick(sim.config.raidLiveMaxMin + 1);
    expect(S.cave.raid).toBeNull();
    expectHonest(sim);
  });

  it('an emptied cave sends nobody; raids resume once it refills', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    clear(sim, 'grotto');
    clear(sim, 'camp');
    expect(caveActive(S.cave)).toBe(false);
    sim.report({ type: 'playerInCave', inside: true }); // stand guard inside: nothing refills
    sim.tick(10 * DAY);
    expect(S.cave.raids).toBe(0);
    sim.report({ type: 'playerInCave', inside: false });
    sim.tick(10 * DAY);
    expect(caveActive(S.cave)).toBe(true);
    expect(S.cave.raids).toBeGreaterThanOrEqual(2);
    expectHonest(sim);
  });

  it('civilians near the store shelter indoors and come back out when it is over', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    sim.tick(5 * 60 + 30); // 11:00 — the farmers are at the barn end of the fields, the baker is baking
    events(sim);
    sim.triggerRaid();
    const sheltering = S.villagers.filter((v) => v.planKind === 'shelter');
    expect(sheltering.length).toBeGreaterThanOrEqual(1);
    expect(sheltering.every((v) => v.role !== 'guard')).toBe(true);
    sim.tick(sim.config.raidHeadlessMin + 1);
    expect(S.villagers.some((v) => v.planKind === 'shelter')).toBe(false);
    expect(S.stats.shelterMinutes).toBeGreaterThan(0);
    sim.tick(DAY);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ the cave the bodies stand in

describe('cave geometry for the monsters', () => {
  let world: VoxelWorld;
  let m: RegionManifest;

  beforeAll(() => {
    world = new VoxelWorld(256, 64, 256);
    m = generateRegion(world, new PrefabRegistry(world));
  });

  it('is deterministic and matches the sim: chamber sizes and the mouth the raids leave by', () => {
    const w2 = new VoxelWorld(256, 64, 256);
    const m2 = generateRegion(w2, new PrefabRegistry(w2));
    expect(m2.cave).toEqual(m.cave);
    const cfg = createVillageSim({ seed: 1 }).config;
    expect(m.cave.chambers.map((c) => c.id)).toEqual(['grotto', 'camp', 'hall']);
    for (const c of m.cave.chambers) expect(c.spawns.length, `${c.id} spawns`).toBeGreaterThanOrEqual(cfg.chamberSize[c.id]);
    // The sim's idea of the mouth is the tunnel's threshold; the manifest cell is just outside it.
    expect(Math.abs(m.cave.mouth.x - CAVE_MOUTH.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(m.cave.mouth.z - CAVE_MOUTH.z)).toBeLessThanOrEqual(8);
  });

  it('every spawn is standable, and the Guardian has room for a 4-voxel body', () => {
    for (const c of m.cave.chambers) for (const s of c.spawns) expect(isStandable(world, s.x, s.y, s.z), `${c.id} spawn ${s.x},${s.y},${s.z}`).toBe(true);
    const b = m.cave.chambers[2].spawns[0];
    for (let dy = 0; dy < 5; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      expect(SOLID[world.getBlock(b.x + dx, b.y + dy, b.z + dz)], `boss clearance ${dx},${dy},${dz}`).toBe(0);
    }
  });

  it('the hall is a boss arena: a 4-voxel body fits across the whole fighting floor', () => {
    const a = m.cave.arena, hall = m.cave.chambers[2], boss = hall.spawns[0];
    // Twice the old 17 x 14 floor.
    expect(hall.rx * hall.rz).toBeGreaterThanOrEqual(1.9 * 17 * 14);
    for (let dz = -a.radius + 1; dz <= a.radius - 1; dz++)
      for (let dx = -a.radius + 1; dx <= a.radius - 1; dx++) {
        if (Math.hypot(dx, dz) > a.radius - 1) continue;
        for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
          const x = a.x + dx + ox, z = a.z + dz + oz;
          expect(SOLID[world.getBlock(x, a.y - 1, z)], `floor ${x},${z}`).toBe(1);
          for (let dy = 0; dy < 5; dy++) expect(SOLID[world.getBlock(x, a.y + dy, z)], `room ${x},${a.y + dy},${z}`).toBe(0);
        }
      }
    // Room for its moves: a charge runway across the ring, and slams that do not fill the floor.
    expect(a.radius * 2).toBeGreaterThanOrEqual(GUARDIAN.chargeFrom + GUARDIAN.slamRadius);
    expect(a.radius).toBeGreaterThanOrEqual(GUARDIAN.slamRadius * 2);
    // It sleeps on the dais, and stepping off the stairs does not wake it: you walk in first.
    const top = m.cave.hallEntry;
    expect(Math.hypot(top.x - boss.x, top.z - boss.z)).toBeGreaterThan(GUARDIAN.wakeRange);
    expect(Math.hypot(a.x - boss.x, a.z - boss.z)).toBeLessThan(GUARDIAN.wakeRange);
    expect(findPath(world, top, boss, { maxExpansions: 60000 }).reachable).toBe(true);
    // Pillars for cover and grappling stand clear of the ring.
    expect(m.cave.pillars.length).toBeGreaterThanOrEqual(6);
    for (const p of m.cave.pillars) expect(Math.hypot(p.x + 1 - a.x, p.z + 1 - a.z)).toBeGreaterThan(a.radius + 2);
  });

  it('the camp keeps a raised ledge with two perches for the slingers', () => {
    const camp = m.cave.chambers[1], c = camp.center;
    const perches: { x: number; z: number }[] = [];
    for (let dz = -camp.rz; dz <= 0; dz++)
      for (let dx = -camp.rx; dx <= camp.rx; dx++) {
        const x = c.x + dx, z = c.z + dz;
        if (isStandable(world, x, c.y + 3, z) && !perches.some((p) => Math.abs(p.x - x) < 4)) perches.push({ x, z });
      }
    expect(perches.length).toBeGreaterThanOrEqual(2);
    // And the floor below it is still the bigger part of the chamber.
    let floor = 0;
    for (let dz = -camp.rz; dz <= camp.rz; dz++) for (let dx = -camp.rx; dx <= camp.rx; dx++) if (isStandable(world, c.x + dx, c.y, c.z + dz)) floor++;
    expect(floor).toBeGreaterThan(240);
  });

  it('a raid pack can walk from the cave mouth to both food stores', () => {
    const layout = createVillageSim({ seed: 1 }).layout;
    for (const id of ['barn', 'bakery'] as const) {
      const p = layout.places.find((q) => q.id === id)!;
      let goal = null;
      for (let r = 0; r < 8 && !goal; r++) for (let y = 4; y < 20 && !goal; y++) {
        for (const [dx, dz] of [[0, r], [0, -r], [r, 0], [-r, 0]]) if (isStandable(world, p.x + dx, y, p.z + dz)) goal = { x: p.x + dx, y, z: p.z + dz };
      }
      expect(goal, `${id} has ground to stand on`).not.toBeNull();
      const path = findPath(world, m.cave.mouth, goal!, { maxExpansions: 60000 });
      expect(path.reachable, `mouth -> ${id}`).toBe(true);
    }
  });
});
