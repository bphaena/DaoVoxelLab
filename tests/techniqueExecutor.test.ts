import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { blastFalloff, inCone, BLOCK_POWER, CRATER } from '../src/combat/combatMath';
import { burstHit, coneHit, cosHalf, fanAngle, fanDir, lineHit, ringHit } from '../src/combat/hitVolume';
import { DOJO_FORMS, SKILL_COST, SKILL_NAMES, Skills } from '../src/combat/Skills';
import { TechniqueExecutor } from '../src/combat/techniques/TechniqueExecutor';
import { ringDamage } from '../src/combat/techniques/deliveries';
import { PROGRAM_TIME, RISE_DIVE, blinkReach, planCast } from '../src/combat/techniques/programs';
import { BURN_EVERY, burnPlan, chainTargets, staggerWeight } from '../src/combat/techniques/riders';
import {
  FORMS, LEGACY_FORM_IDS, MANUALS, MAX_CAPACITY, RUNE_IDS, SPEC_RANGE, compile, compileForm, enumerateRecipes, type Recipe, type TechniqueSpec,
} from '../src/sim/techniques';
import { fakeCombat, type FakeCombat } from './helpers/fakeCombat';
import LEGACY from './fixtures/legacySkills.json';

const DT = 1 / 60;

describe('hit volumes (lifted from Melee.strike)', () => {
  it('a cone is the old reach test and inCone, in one call', () => {
    const origin = new Vector3(1, 2, 3), dir = new Vector3(0, 0, -1);
    let n = 0;
    for (let x = -8; x <= 8; x += 1.3) for (let y = -2; y <= 2; y += 1.1) for (let z = -9; z <= 3; z += 0.9) {
      for (const [reach, deg, r] of [[3.6, 110, 0.6], [6, 30, 0.45], [4.2, 150, 1.9]] as const) {
        const p = new Vector3(origin.x + x, origin.y + y, origin.z + z);
        const to = p.clone().sub(origin);
        const old = to.length() - r <= reach && inCone(dir, to, cosHalf(deg), r + 1.2);
        expect(coneHit(origin, dir, p, r, reach, cosHalf(deg), r + 1.2), `${x},${y},${z}`).toBe(old);
        n++;
      }
    }
    expect(n).toBeGreaterThan(1000);
  });

  it('a ring reaches all round at its own height; a burst fades to its rim', () => {
    const o = { x: 0, y: 5, z: 0 };
    expect(ringHit(o, { x: -3, y: 5, z: 0 }, 0.6, 2.5)).toBe(true);
    expect(ringHit(o, { x: 0, y: 5, z: 3.2 }, 0.6, 2.5)).toBe(false);
    expect(ringHit(o, { x: 1, y: 8.5, z: 0 }, 0.6, 6)).toBe(false);
    for (const d of [0, 0.3, 2, 6.9, 7.59, 7.61, 40]) {
      expect(burstHit(o, { x: d, y: 5, z: 0 }, 0.6, 7)).toBeCloseTo(blastFalloff(Math.max(0, d - 0.6), 7), 10);
    }
    expect(burstHit(o, o, 0.6, 0)).toBe(0);
  });

  it('a dash strikes what stands beside its path, and a fan opens evenly', () => {
    const a = { x: 0, y: 1, z: 0 }, b = { x: 0, y: 1, z: -6 };
    expect(lineHit(a, b, { x: 1.5, y: 1, z: -3 }, 0.6, 1.3)).toBe(true);
    expect(lineHit(a, b, { x: 2.2, y: 1, z: -3 }, 0.6, 1.3)).toBe(false);
    expect(lineHit(a, b, { x: 0, y: 1, z: -8.2 }, 0.6, 1.3)).toBe(false);
    expect(lineHit(a, a, { x: 0.5, y: 1, z: 0 }, 0.6, 1.3)).toBe(true);
    expect([0, 1, 2].map((i) => fanAngle(i, 3, 40))).toEqual([0, 20, -20]);
    expect(fanAngle(0, 1, 40)).toBe(0);
    const d = fanDir({ x: 0, y: 0, z: -1 }, 90, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 10);
    expect(Math.abs(d.x)).toBeCloseTo(1, 10);
  });
});

describe('block power of a technique', () => {
  it('has two entries: Force strikes the ground as the slam does, Qi marks nothing', () => {
    expect(BLOCK_POWER.techniqueForce).toEqual(BLOCK_POWER.slam);
    expect(BLOCK_POWER.techniqueForce).toEqual({ kind: 'melee', power: 14, radius: 2 });
    expect(BLOCK_POWER.techniqueQi.power).toBe(0);
    expect(CRATER.techniqueForce).toBe(0);
    expect(CRATER.techniqueQi).toBe(0);
  });
});

describe('planCast', () => {
  it('every valid recipe ends in bounded time with exactly one release', { timeout: 20_000 }, () => {
    let n = 0;
    const longest = SPEC_RANGE.windup.max + Math.max(...Object.values(PROGRAM_TIME));
    for (const recipe of enumerateRecipes(MAX_CAPACITY)) {
      const spec = compile(recipe);
      const plan = planCast(spec);
      n++;
      let releases = 0, pulses = 0, last = 0;
      for (const s of plan.steps) {
        if (!(Number.isFinite(s.at) && s.at >= last)) throw new Error(`${spec.key}: step ${s.phase} at ${s.at}`);
        last = s.at;
        if (s.phase === 'release') releases++;
        else if (s.phase === 'pulse') pulses++;
      }
      if (releases !== 1 || pulses !== spec.emit.ticks) throw new Error(`${spec.key}: ${releases} releases, ${pulses} pulses`);
      if (plan.steps[0].phase !== 'windup' || plan.steps[plan.steps.length - 1].phase !== 'done') throw new Error(`${spec.key}: ends`);
      if (!(plan.release <= longest + 1e-9) || !(plan.end <= 30) || !(plan.free >= plan.release) || !(plan.end >= plan.free)) {
        throw new Error(`${spec.key}: release ${plan.release}, free ${plan.free}, end ${plan.end}`);
      }
    }
    expect(n).toBeGreaterThan(40_000);
  });

  it('the three dojo forms release at once (the slam after its dive) and leave nothing behind', () => {
    const [slam, wave, palm] = LEGACY_FORM_IDS.map((id) => planCast(compileForm(id)!));
    expect(slam.release).toBeCloseTo(RISE_DIVE.rise + RISE_DIVE.cap, 10);
    expect(slam.end).toBe(slam.release);
    expect(wave.release).toBe(0);
    expect(wave.end).toBeCloseTo(28 / 40, 10);
    expect(palm.release).toBe(0);
    expect(palm.end).toBe(0);
  });
});

describe('the executor knows no rune and no form', () => {
  const raw = import.meta.glob('../src/combat/techniques/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it('reads the four files of the executor (and whatever else lives beside them)', () => {
    const names = Object.keys(raw).map((k) => k.split('/').pop());
    for (const f of ['TechniqueExecutor.ts', 'programs.ts', 'deliveries.ts', 'riders.ts']) expect(names).toContain(f);
  });

  it('no rune id, form id or manual id appears as a string literal', () => {
    const ids = [...RUNE_IDS, ...Object.keys(FORMS), ...Object.keys(MANUALS)];
    expect(ids.length).toBeGreaterThan(25);
    for (const [file, src] of Object.entries(raw)) {
      for (const id of ids) {
        expect(new RegExp(`(['"\`])${id}\\1`).test(src), `${file} names '${id}'`).toBe(false);
      }
      // Nor a recipe written out ("slash>forward").
      expect(/['"`][a-z_]+(>[a-z_]+)+['"`]/.test(src), file).toBe(false);
    }
  });

  it('only types cross from src/sim/techniques', () => {
    for (const [file, src] of Object.entries(raw)) {
      for (const m of src.matchAll(/^\s*(import|export)\s+([^;]*?)from\s+['"]([^'"]*sim\/techniques[^'"]*)['"]/gm)) {
        expect(/^type\s/.test(m[2]), `${file}: ${m[0].trim()}`).toBe(true);
      }
      expect(/import\(['"][^'"]*sim\/techniques/.test(src), file).toBe(false);
    }
  });
});

describe('riders', () => {
  it('a stagger lands at least as heavy as it takes; a burn is the share, in bites', () => {
    expect(staggerWeight('light', 0.3)).toBe('medium');
    expect(staggerWeight('medium', 0.3)).toBe('medium');
    expect(staggerWeight('light', 0.4)).toBe('heavy');
    expect(staggerWeight('heavy', 0.1)).toBe('heavy');
    expect(staggerWeight('light', 5)).toBe('finisher');
    const b = burnPlan(40, 0.2, 3);
    expect(b.bites).toBe(3 / BURN_EVERY);
    expect(b.bites * b.each).toBeCloseTo(8, 10);
  });

  it('a chain takes the nearest others in range, never the one struck', () => {
    const t = (x: number) => ({ position: { x, y: 0, z: 0 }, alive: true });
    const a = t(0), b = t(2), c = t(4), d = t(9), dead = { ...t(1), alive: false };
    expect(chainTargets([a, b, c, d, dead], a, 2, 5, new Set())).toEqual([b, c]);
    expect(chainTargets([a, b, c, d], a, 2, 5, new Set([b]))).toEqual([c]);
    expect(chainTargets([a, b, c, d], a, 0, 5, new Set())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Frame-stepped parity. `fixtures/legacySkills.json` is what the three dojo skills did when
// Skills.ts still fired each with code of its own (startSlam / fireWave / firePalm), recorded in
// this scene frame by frame before that code was deleted. The same three, as compiled forms run
// by the executor, must do the same.

type Caster = { cast(i: number): boolean; update(dt: number): void };

function scene(f: FakeCombat): void {
  f.target('near', 2, f.floor, 0);
  f.target('front', 0, f.floor, -5);
  f.target('rim', 6.9, f.floor, 0.5);
  f.target('far', 0, f.floor, -9.5);
  f.target('side', 3, f.floor, -3);
  f.target('big', -4, f.floor, -2, 1.9);
  f.target('above', 0.5, f.floor + 5, -1);
}

function shell(f: FakeCombat): Caster {
  const s = new Skills(f.kit, { brace: (k) => void f.braces.push(k) });
  return { cast: (i) => s.cast(i), update: (dt) => s.update(dt, false) };
}

function executor(f: FakeCombat): Caster {
  const ex = new TechniqueExecutor(f.kit, { brace: (s) => void f.braces.push(s) });
  const specs = LEGACY_FORM_IDS.map((id) => compileForm(id)!);
  return { cast: (i) => ex.begin(specs[i]), update: (dt) => ex.update(dt) };
}

interface Run { name: string; skill: number; swordMult: number; airborne: number; yaw: number; pitch: number }
const RUNS: Run[] = [
  { name: 'slam from the ground', skill: 0, swordMult: 1, airborne: 0, yaw: 0, pitch: 0 },
  { name: 'slam from the ground, spirit steel', skill: 0, swordMult: 1.5, airborne: 0, yaw: 0.4, pitch: 0 },
  { name: 'meteor slam from 12 up', skill: 0, swordMult: 1.25, airborne: 12, yaw: 0, pitch: -0.3 },
  { name: 'crescent', skill: 1, swordMult: 1, airborne: 0, yaw: 0.7, pitch: 0.2 },
  { name: 'crescent, jade and gold (wide)', skill: 1, swordMult: 1.8, airborne: 0, yaw: -1.1, pitch: 0 },
  { name: 'palm', skill: 2, swordMult: 1, airborne: 0, yaw: 0, pitch: 0 },
  { name: 'palm, iron, turned', skill: 2, swordMult: 1.25, airborne: 0, yaw: -0.75, pitch: 0.1 },
];

function record(make: (f: FakeCombat) => Caster, run: Run) {
  const f = fakeCombat({ swordMult: run.swordMult });
  scene(f);
  f.state.yaw = run.yaw;
  f.state.pitch = run.pitch;
  if (run.airborne) {
    f.state.position.y += run.airborne;
    f.state.onGround = false;
  }
  const c = make(f);
  expect(c.cast(run.skill)).toBe(true);
  for (let i = 0; i < 150; i++) f.step(DT, (dt) => c.update(dt));
  return f;
}

/** What a cast did, as Skills.ts would have logged it: blows without the fields it never set. */
function legacyView(f: FakeCombat, chain: boolean) {
  const blows = f.dealt.filter((d) => chain || d.weight !== 'light').map(({ who, amount, crit, impulse, from, source }) => ({ who, amount, crit, impulse, from, source }));
  return {
    blows, spawned: f.spawned, chips: f.chips, cuts: f.cuts, slams: f.slams, explosions: f.explosions, toasts: f.toasts,
    plays: f.plays.map((p) => p.seconds), hitStop: f.kit.ctx.game.hitStop, hitMarker: f.kit.ctx.game.crosshair.hitMarker,
    // Every tenth frame of the caster's own flight.
    trace: f.trace.filter((_, i) => i % 10 === 0),
  };
}

describe('parity with the three dojo skills', () => {
  const fixture = LEGACY as unknown as Record<string, ReturnType<typeof legacyView>>;

  for (const run of RUNS) {
    it(`${run.name}: the C / V / Q shell casts what the skill always cast`, () => {
      expect(JSON.parse(JSON.stringify(legacyView(record(shell, run), false)))).toEqual(fixture[run.name]);
    });

    it(`${run.name}: the executor casts the same thing, frame for frame`, () => {
      const f = record(executor, run);
      // Thunder Palm is written with Lightning: its chain (light blows to those nearby) is the one addition.
      expect(JSON.parse(JSON.stringify(legacyView(f, false)))).toEqual(fixture[run.name]);
      const spec = compileForm(LEGACY_FORM_IDS[run.skill])!;
      for (const d of f.dealt.filter((k) => k.weight !== 'light')) {
        expect(d.weight).toBe(spec.hit.weight);
        expect(d.strain).toBe(spec.hit.strain);
      }
    });
  }

  it('the recorded casts are real: each hit something or threw something', () => {
    for (const run of RUNS) {
      const v = fixture[run.name];
      expect(v.blows.length + v.spawned.length, run.name).toBeGreaterThan(0);
    }
    expect(fixture['meteor slam from 12 up'].toasts).toEqual(['METEOR SLAM!']);
    expect(fixture['slam from the ground'].chips).toHaveLength(13);
  });
});

// ---------------------------------------------------------------------------------------------

function castOnce(recipe: Recipe, setup?: (f: FakeCombat) => void, frames = 240): { f: FakeCombat; spec: TechniqueSpec } {
  const f = fakeCombat();
  setup?.(f);
  const ex = new TechniqueExecutor(f.kit, { brace: (s) => void f.braces.push(s) });
  const spec = compile(recipe);
  expect(ex.begin(spec), spec.key).toBe(true);
  expect(ex.begin(spec), 'a second cast while the first holds the caster').toBe(false);
  for (let i = 0; i < frames; i++) f.step(DT, (dt) => ex.update(dt));
  expect(ex.busy, spec.key).toBe(false);
  return { f, spec };
}

describe('the C / V / Q shell', () => {
  const make = () => {
    const f = fakeCombat();
    const skills = new Skills(f.kit, { brace: () => {} });
    return { f, skills, game: f.kit.ctx.game };
  };

  it('names its slots for the three dojo forms and charges their Qi and cooldowns', () => {
    const { f, skills, game } = make();
    expect(game.skills.names).toEqual(['Qi Shockwave Slam', 'Crescent Sword Wave', 'Thunder Palm']);
    expect(SKILL_NAMES).toEqual(game.skills.names);
    expect(SKILL_COST).toEqual([30, 20, 15]);
    expect(skills.cast(1)).toBe(true);
    expect(f.state.qi).toBe(f.state.maxQi - 20);
    expect(f.spawned).toHaveLength(1);
    skills.update(DT, false);
    expect(game.skills.cooldown[1]).toBeCloseTo((2.5 - DT) / 2.5, 6);
    expect(skills.cast(1), 'on cooldown').toBe(false);
    expect(skills.cast(2)).toBe(true);
    expect(f.state.qi).toBe(f.state.maxQi - 35);
  });

  it('holds every other slot while a slam is in the air, and spends nothing for a refused cast', () => {
    const { f, skills } = make();
    expect(skills.cast(0)).toBe(true);
    expect(skills.slamming).toBe(true);
    const qi = f.state.qi;
    expect(skills.cast(1)).toBe(false);
    expect(f.state.qi).toBe(qi);
    for (let i = 0; i < 90; i++) f.step(DT, (dt) => skills.update(dt, false));
    expect(skills.slamming).toBe(false);
    expect(skills.cast(1)).toBe(true);
    f.state.qi = 5;
    expect(skills.cast(2)).toBe(false);
    expect(f.toasts).toContain('NOT ENOUGH QI');
  });

  it('a slot not yet taught names what to learn; an emptied slot casts nothing', () => {
    const { f, skills, game } = make();
    game.skills.unlocked[2] = false;
    expect(skills.cast(2)).toBe(false);
    expect(f.toasts[0]).toBe('THUNDER PALM · LEARN IT FROM MASTER SHEN AT THE DOJO');
    f.kit.ctx.tuning.unlockAllSkills = 1;
    expect(skills.cast(2)).toBe(true);
    skills.setTechniques([DOJO_FORMS[0], null, compile(['bolt', 'split'])]);
    expect(game.skills.names).toEqual(['Qi Shockwave Slam', '', compile(['bolt', 'split']).name]);
    expect(skills.cast(1)).toBe(false);
    expect(skills.unlocked(1)).toBe(false);
  });
});

describe('the executor, on recipes no form was written for', () => {
  it('a Thunder Palm chains to the two nearest others at half damage', () => {
    const f = record(executor, RUNS[5]);
    const primary = f.dealt.filter((d) => d.weight !== 'light');
    const chained = f.dealt.filter((d) => d.weight === 'light');
    expect(primary.map((d) => d.who)).toContain('front');
    expect(chained.length).toBeGreaterThan(0);
    expect(chained.length).toBeLessThanOrEqual(2 * primary.length);
    for (const c of chained) expect(c.amount).toBe(8); // half of 15, rounded
    expect(new Set(f.dealt.map((d) => d.who)).size).toBe(f.dealt.length);
  });

  it('a split fan throws three bodies, the flanks smaller and weaker', () => {
    const { f, spec } = castOnce(['bolt', 'split']);
    expect(spec.emit.count).toBe(3);
    expect(f.spawned).toHaveLength(3);
    const [mid, right, left] = f.spawned as { damage: number; radius: number; velocity: number[] }[];
    expect(right.damage).toBeCloseTo(mid.damage * spec.emit.sideDamage, 3);
    expect(left.radius).toBeCloseTo(mid.radius * spec.emit.sideScale, 3);
    expect(right.velocity[0]).toBeCloseTo(-left.velocity[0], 3);
    for (const s of f.spawned) expect(s.craterRadius).toBe(0);
  });

  it('a lingering ring pulses after its release, each pulse a share of the hit', () => {
    const { f, spec } = castOnce(['wave', 'linger'], (k) => void k.target('a', 1, k.floor, 0));
    expect(spec.emit.ticks).toBeGreaterThan(0);
    expect(f.dealt).toHaveLength(1 + spec.emit.ticks);
    const f1 = burstHit({ x: 0, y: f.floor + 0.4, z: 0 }, { x: 1, y: f.floor, z: 0 }, 0.6, spec.emit.radius);
    expect(f.dealt[0].amount).toBe(ringDamage(spec.hit.damage, spec.emit.falloff, f1));
    for (const d of f.dealt.slice(1)) expect(d.amount).toBe(ringDamage(spec.hit.damage * spec.emit.tickDamage, spec.emit.falloff, f1));
    // Only the release strikes the ground and throws loose props.
    expect(f.slams).toHaveLength(1);
    expect(f.explosions).toHaveLength(1);
  });

  it('only a technique with Force chips the ground, and only under a ring or a dash', () => {
    expect(castOnce(['wave', 'scale']).f.chips).toHaveLength(0);
    const forced = castOnce(['wave', 'force']);
    expect(forced.spec.blockPower).toBe('techniqueForce');
    expect(forced.f.chips).toHaveLength(13);
    for (const c of forced.f.chips) expect(c[3]).toBe(BLOCK_POWER.techniqueForce.power);
    // Amplifiers never scale block power.
    for (const c of castOnce(['wave', 'force', 'overcharge', 'scale']).f.chips) expect(c[3]).toBe(BLOCK_POWER.techniqueForce.power);
    expect(castOnce(['slash', 'force'], (k) => void k.target('a', 0, k.floor, -2)).f.chips).toHaveLength(0);
    expect(castOnce(['step', 'force']).f.chips).toHaveLength(13);
  });

  it('a blink stops at a wall, and its dash strikes what it passed', () => {
    const open = castOnce(['step', 'speed'], (k) => {
      k.target('passed', 0.8, k.floor, -3);
      k.target('wide', 4, k.floor, -3);
    });
    expect(open.f.teleports).toEqual([[0, open.f.floor, -open.spec.distance]]);
    expect(open.f.dealt.map((d) => d.who)).toEqual(['passed']);
    expect(open.f.dealt[0].weight).toBe(staggerWeight(open.spec.hit.weight, 0.3));
    const solid = (x: number, y: number, z: number) => y < 10 || z < -2.6;
    expect(blinkReach(solid, 0, 10, 0, 0, -1, 5)).toBe(2.5);
    expect(blinkReach(solid, 0, 10, -2.4, 0, -1, 5)).toBe(0);
  });

  it('a guard raises the shield for its ward; a pull draws the target in; a ward covers the caster', () => {
    const g = castOnce(['shield', 'scale']);
    expect(g.f.braces).toEqual([g.spec.emit.ward]);
    const pulled = castOnce(['slash', 'wind'], (k) => void k.target('a', 0, k.floor + 1, -3));
    expect(pulled.f.dealt[0].impulse![2]).toBeGreaterThan(0); // toward the caster at z 0
    const f = fakeCombat();
    const ex = new TechniqueExecutor(f.kit, { brace: () => {} });
    ex.begin(compile(['slash', 'ward']));
    for (let i = 0; i < 10; i++) f.step(DT, (dt) => ex.update(dt));
    expect(f.state.ward).toBeCloseTo(0.4, 10);
    expect(f.state.wardTime).toBeGreaterThan(1.8);
    for (let i = 0; i < 130; i++) f.step(DT, (dt) => ex.update(dt));
    expect(f.state.ward).toBe(0);
  });

  it('a burn bites after the hit and stops', () => {
    const { f, spec } = castOnce(['thrust', 'flame'], (k) => void k.target('a', 0, k.floor + 1, -3), 300);
    const burn = spec.riders.find((r) => r.k === 'burn')!;
    expect(burn).toBeDefined();
    const bites = f.dealt.slice(1);
    expect(bites.length).toBe(burnPlan(1, 1, (burn as { seconds: number }).seconds).bites);
    expect(bites.reduce((s, d) => s + d.amount, 0)).toBeGreaterThan(0);
    expect(bites.reduce((s, d) => s + d.amount, 0)).toBeLessThanOrEqual(Math.ceil(f.dealt[0].amount * (burn as { frac: number }).frac) + bites.length);
  });

  it('every shape casts, with every single rune after it, and always ends', () => {
    let n = 0;
    for (const recipe of enumerateRecipes(6)) {
      if (recipe.length > 2) continue;
      const { f } = castOnce(recipe, (k) => scene(k), 420);
      for (const d of f.dealt) expect(Number.isFinite(d.amount) && d.amount > 0, recipe.join('>')).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(40);
  });
});
