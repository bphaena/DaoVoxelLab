import { describe, expect, it } from 'vitest';
import { IMPACT, Stance, blockCovers, hitOf, isClash, resolveHit, stepStrain, weightOf, type Guard, type Hit } from '../src/combat/impact';

const at = { x: 0, y: 0, z: 0 };
/** An attacker standing in front of a target at the origin that faces -Z (yaw 0). */
const front = { x: 0, y: 0, z: -3 };
const behind = { x: 0, y: 0, z: 3 };

function hit(over: Partial<Hit> = {}): Hit {
  return { damage: 20, strain: 10, knock: 4, lift: 2, weight: 'medium', from: front, ...over };
}
function guard(over: Partial<Guard> = {}): Guard {
  return { strain: 0, maxStrain: 100, blocking: false, facing: 0, committed: false, staggered: 0, ...over };
}

describe('impact: weights', () => {
  it('hit-stop and shake rise with weight', () => {
    const w = ['light', 'medium', 'heavy', 'finisher'] as const;
    for (let i = 1; i < w.length; i++) {
      expect(IMPACT.hitStop[w[i]]).toBeGreaterThan(IMPACT.hitStop[w[i - 1]]);
      expect(IMPACT.shake[w[i]]).toBeGreaterThan(IMPACT.shake[w[i - 1]]);
    }
    expect(IMPACT.hitStop.guardBreak).toBeGreaterThan(IMPACT.hitStop.finisher);
  });

  it('a light hit flinches, a medium or heavy hit reels', () => {
    expect(resolveHit(hit({ weight: 'light' }), guard(), at).react).toBe('flinch');
    expect(resolveHit(hit({ weight: 'medium' }), guard(), at).react).toBe('reel');
    const heavy = resolveHit(hit({ weight: 'heavy' }), guard(), at);
    expect(heavy.react).toBe('reel');
    expect(heavy.reactTime).toBeGreaterThan(resolveHit(hit({ weight: 'medium' }), guard(), at).reactTime);
  });

  it('a light hit does not interrupt a committed heavy attack, a medium one does', () => {
    expect(resolveHit(hit({ weight: 'light' }), guard({ committed: true }), at).react).toBe('none');
    expect(resolveHit(hit({ weight: 'medium' }), guard({ committed: true }), at).react).toBe('reel');
  });

  it('a target with no gauge never guard-breaks and carries no Strain', () => {
    const o = resolveHit(hit({ strain: 999 }), guard({ maxStrain: 0 }), at);
    expect(o.react).toBe('reel');
    expect(o.strainAfter).toBe(0);
  });

  it('weightOf keeps the old 25-damage stagger threshold', () => {
    expect(weightOf(10)).toBe('light');
    expect(weightOf(25)).toBe('medium');
    expect(weightOf(28)).toBe('medium');
    expect(weightOf(60)).toBe('heavy');
  });
});

describe('impact: Strain and guard', () => {
  it('an unblocked hit loads its Strain and its full damage', () => {
    const o = resolveHit(hit(), guard({ strain: 30 }), at);
    expect(o.damage).toBe(20);
    expect(o.strainAfter).toBe(40);
    expect(o.blocked).toBe(false);
  });

  it('a block takes 1.5x the Strain and only the block fraction of the damage', () => {
    const o = resolveHit(hit(), guard({ blocking: true, blockFrac: 0.2, blockArcCos: 0.5 }), at);
    expect(o.blocked).toBe(true);
    expect(o.damage).toBeCloseTo(4);
    expect(o.strainAfter).toBeCloseTo(15);
    expect(o.react).toBe('none');
    // The push is cut down on a block.
    expect(Math.hypot(o.knock.x, o.knock.z)).toBeCloseTo(4 * IMPACT.blockKnock);
    expect(o.knock.y).toBeCloseTo(2 * IMPACT.blockKnock);
  });

  it("the player's shield (block fraction 0) loses no health on an absorbed hit", () => {
    const o = resolveHit(hit({ damage: 18, strain: 18 }), guard({ blocking: true, blockFrac: 0 }), at);
    expect(o.damage).toBe(0);
    expect(o.strainAfter).toBeCloseTo(27);
  });

  it('a block only covers its arc: a blow from behind lands', () => {
    const g = guard({ blocking: true, blockFrac: 0.2, blockArcCos: Math.cos(Math.PI / 3) });
    expect(blockCovers(g, front, at)).toBe(true);
    expect(blockCovers(g, behind, at)).toBe(false);
    expect(resolveHit(hit({ from: behind }), g, at).blocked).toBe(false);
    // Turned around, the same blow is covered.
    expect(blockCovers({ ...g, facing: Math.PI }, behind, at)).toBe(true);
  });

  it('an unblockable hit goes through a block and adds Strain for holding it', () => {
    const o = resolveHit(hit({ unblockable: true }), guard({ blocking: true, blockFrac: 0 }), at);
    expect(o.blocked).toBe(false);
    expect(o.damage).toBe(20);
    expect(o.strainAfter).toBe(10 + IMPACT.unblockableStrain);
  });

  it('a full gauge is a Guard Break: long stagger, gauge restarts at half', () => {
    const o = resolveHit(hit({ strain: 40 }), guard({ strain: 70 }), at);
    expect(o.react).toBe('guardBreak');
    expect(o.reactTime).toBe(IMPACT.guardBreakStagger);
    expect(o.strainAfter).toBe(50);
    expect(o.hitStop).toBe(IMPACT.hitStop.guardBreak);
    // A block that fills the gauge breaks too, with the guard's own stagger length.
    const b = resolveHit(hit({ strain: 40 }), guard({ strain: 50, blocking: true, breakTime: 0.9 }), at);
    expect(b.react).toBe('guardBreak');
    expect(b.reactTime).toBe(0.9);
  });

  it('a staggered target takes 1.5x damage', () => {
    expect(resolveHit(hit(), guard({ staggered: 1 }), at).damage).toBe(30);
  });

  it('Strain holds for 1.2 s after a hit and then drains at 18 a second', () => {
    expect(stepStrain(60, 0.5, 0.1)).toBe(60);
    expect(stepStrain(60, 1.2, 0.5)).toBeCloseTo(51);
    expect(stepStrain(3, 5, 1)).toBe(0);
  });
});

describe('impact: knock', () => {
  it('runs from the attacker through the target', () => {
    const o = resolveHit(hit(), guard(), at);
    expect(o.knock.x).toBeCloseTo(0);
    expect(o.knock.z).toBeCloseTo(4);
    expect(o.knock.y).toBe(2);
  });

  it('a swing carries the victim sideways by up to 25 degrees, opposite ways for opposite swings', () => {
    const l = resolveHit(hit({ side: -1 }), guard(), at).knock;
    const r = resolveHit(hit({ side: 1 }), guard(), at).knock;
    expect(Math.hypot(l.x, l.z)).toBeCloseTo(4);
    expect(Math.abs(Math.atan2(l.x, l.z))).toBeCloseTo((25 * Math.PI) / 180);
    expect(Math.sign(l.x)).toBe(-Math.sign(r.x));
  });

  it('a killing blow throws the body twice as hard', () => {
    const o = resolveHit(hit({ damage: 20 }), guard({ hp: 15 }), at);
    expect(o.kill).toBe(true);
    expect(o.knock.z).toBeCloseTo(8);
    expect(resolveHit(hit({ damage: 20 }), guard({ hp: 50 }), at).kill).toBe(false);
  });

  it('an attacker on the very spot gives lift but no direction', () => {
    const o = resolveHit(hit({ from: at }), guard(), at);
    expect(o.knock.x).toBe(0);
    expect(o.knock.z).toBe(0);
    expect(Number.isFinite(o.knock.y)).toBe(true);
  });
});

describe('impact: clash and hitOf', () => {
  it('two strikes within 0.08 s of each other clash', () => {
    expect(isClash(1, 1.05)).toBe(true);
    expect(isClash(1, 1.2)).toBe(false);
  });

  it('hitOf reads weight, Strain and knock off a plain takeDamage call', () => {
    const h = hitOf(28, { from: front, impulse: { x: 3, y: 2, z: 4 } }, at);
    expect(h.weight).toBe('medium');
    expect(h.strain).toBe(14);
    expect(h.knock).toBeCloseTo(5);
    expect(h.lift).toBe(2);
    const named = hitOf(10, { weight: 'heavy', strain: 40, unblockable: true }, at);
    expect(named.weight).toBe('heavy');
    expect(named.strain).toBe(40);
    expect(named.unblockable).toBe(true);
    expect(hitOf(5, undefined, at).from).toEqual(at);
  });
});

describe('impact: Stance', () => {
  it('fills under hits, breaks, then drains once left alone', () => {
    const s = new Stance(60);
    let broke = 0;
    for (let i = 0; i < 6 && !broke; i++) {
      if (s.take(hit({ strain: 14 }), at).react === 'guardBreak') broke = i + 1;
    }
    expect(broke).toBe(5);
    expect(s.staggered).toBe(IMPACT.guardBreakStagger);
    expect(s.strain).toBe(30);
    // Nothing drains during the stagger; afterwards it does.
    s.step(1);
    expect(s.strain).toBe(30);
    for (let i = 0; i < 40; i++) s.step(0.1);
    expect(s.staggered).toBe(0);
    expect(s.strain).toBe(0);
  });

  it('a Perfect Parry staggers it for 1.6 s and loads 40 Strain; enough of them break the guard', () => {
    const s = new Stance(100);
    s.blocking = true;
    expect(s.parried()).toBe('stagger');
    expect(s.staggered).toBe(IMPACT.parryStagger);
    expect(s.strain).toBe(40);
    expect(s.blocking).toBe(false);
    expect(s.parried()).toBe('stagger');
    expect(s.parried()).toBe('guardBreak');
    expect(s.strain).toBe(50);
  });

  it('a blocking stance facing its attacker takes chip damage only, and a kick goes through', () => {
    const s = new Stance(100);
    s.blocking = true;
    const o = s.take(hit(), at);
    expect(o.blocked).toBe(true);
    expect(o.damage).toBeCloseTo(4);
    const kick = s.take(hit({ unblockable: true, weight: 'heavy' }), at);
    expect(kick.blocked).toBe(false);
    expect(kick.react).toBe('reel');
  });
});

// ---------------------------------------------------------------------------------------------
// No undocumented mechanics: "Poise" was never a stat. The one defensive gauge is Strain.
// ---------------------------------------------------------------------------------------------

const SRC = import.meta.glob('../src/**/*.{ts,css,html}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const README = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];

describe('the gauges the game names', () => {
  it('no source file mentions Poise', () => {
    expect(Object.keys(SRC).length).toBeGreaterThan(100);
    const hits = Object.keys(SRC).filter((f) => /poise/i.test(SRC[f]));
    expect(hits).toEqual([]);
  });

  it('the README has a gauges table naming HP, Qi, Stamina and Strain, and no Poise', () => {
    const readme = README;
    expect(/poise/i.test(readme)).toBe(false);
    const start = readme.indexOf('### Gauges');
    expect(start).toBeGreaterThan(-1);
    const end = readme.indexOf('\n#', start + 5);
    const table = readme.slice(start, end < 0 ? undefined : end);
    const rows = table.split('\n').filter((l: string) => l.startsWith('| **')).map((l: string) => l.split('|')[1].trim().replace(/\*/g, ''));
    expect(rows).toEqual(['HP', 'Qi', 'Stamina', 'Strain']);
  });
});
