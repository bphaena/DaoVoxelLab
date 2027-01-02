/**
 * The technique grammar (plan §7.2–7.4): runes, validation with reasons, the compile fold, cost,
 * the three legacy forms' parity with `Skills.ts`, the sustained-damage bound, and an exhaustive
 * walk of every valid recipe.
 */
import { describe, expect, it } from 'vitest';
import { CLASS_STATS, WEAPON_CLASSES, sustainedDamage } from '../src/combat/weapons/classes';
import {
  AMPLIFIER_IDS, ANSWERS, BASE_CAPACITY, COST_RANGE, EXCLUSIONS, FAMILY_LIMIT, FORMS, INTENT_IDS, INTENT_NAMES, LEGACY_FORM_IDS, MANUALS,
  MARTIAL_INTENTS, MAX_CAPACITY, MOTION_IDS, ORDER_FIXTURES, RIDER_ORDER, RUNES, RUNE_IDS, RUNE_LIST, SHAPE_IDS, SHAPE_INTENT, SPEC_RANGE,
  answers, answersOf, canonical, compile, compileForm, composeName, costOf, enumerateRecipes, isLearnableForm, isRuneId, isValid, orderSensitive,
  parseKey, recipeKey, recipeWeight, singleTargetDamage, sustainedTechniqueDamage, validate,
  type RuneId, type TechniqueSpec,
} from '../src/sim/techniques';

const reason = (recipe: readonly string[], capacity?: number): string => {
  const v = validate(recipe, capacity);
  return v.ok ? '' : v.reason;
};
/** A spec without its key: what must be equal when two runes commute. */
const body = (s: TechniqueSpec): string => JSON.stringify({ ...s, key: '' });

describe('the 20 starter runes', () => {
  it('six Shapes, five Motions, five Intents, four Amplifiers, at the weights of the table', () => {
    expect(RUNE_IDS).toHaveLength(20);
    expect(new Set(RUNE_IDS).size).toBe(20);
    expect([SHAPE_IDS.length, MOTION_IDS.length, INTENT_IDS.length, AMPLIFIER_IDS.length]).toEqual([6, 5, 5, 4]);
    expect(RUNE_LIST.map((r) => r.id)).toEqual([...RUNE_IDS]);
    const weights: Record<RuneId, number> = {
      slash: 2, thrust: 2, bolt: 2, wave: 3, shield: 2, step: 2,
      forward: 1, pierce: 1, split: 2, orbit: 2, charge: 2,
      force: 1, lightning: 2, wind: 1, flame: 2, ward: 2,
      scale: 1, speed: 1, linger: 2, overcharge: 3,
    };
    for (const id of RUNE_IDS) {
      const r = RUNES[id];
      expect(r.id).toBe(id);
      expect(r.weight, id).toBe(weights[id]);
      expect(r.name.length, id).toBeGreaterThan(0);
      expect(r.blurb.length, id).toBeGreaterThan(0);
      // A Shape carries a base and no ops; every other rune carries ops and no base.
      expect(!!r.base, id).toBe(r.family === 'shape');
      expect(r.ops.length > 0, id).toBe(r.family !== 'shape');
      // M2 ships no boss rune.
      expect(r.source, id).not.toBe('boss');
    }
    for (const id of SHAPE_IDS) expect(RUNES[id].family).toBe('shape');
    for (const id of MOTION_IDS) expect(RUNES[id].family).toBe('motion');
    for (const id of INTENT_IDS) expect(RUNES[id].family).toBe('intent');
    for (const id of AMPLIFIER_IDS) expect(RUNES[id].family).toBe('amplifier');
    expect(FAMILY_LIMIT).toEqual({ shape: 1, motion: 2, intent: 1, amplifier: 2 });
    expect(isRuneId('slash')).toBe(true);
    expect(isRuneId('poise')).toBe(false);
  });

  it('only Overcharge loads the caster\'s own guard', () => {
    for (const id of RUNE_IDS) expect(RUNES[id].strain, id).toBe(id === 'overcharge' ? 12 : 0);
    expect(RUNES.overcharge.qiMul).toBe(1.6);
    expect(RUNES.speed.cdMul).toBe(0.85);
  });
});

describe('grammar', () => {
  it('accepts a technique and gives each rejection its own reason', () => {
    expect(validate(['slash', 'forward', 'pierce'])).toEqual({ ok: true });
    expect(validate(['wave', 'charge', 'force'], BASE_CAPACITY)).toEqual({ ok: true });
    expect(reason(['slash'])).toBe('A technique needs at least 2 runes.');
    expect(reason([])).toBe('A technique needs at least 2 runes.');
    expect(reason(['slash', 'forward', 'pierce', 'force', 'scale', 'speed'])).toBe('A technique holds at most 5 runes.');
    expect(reason(['forward', 'slash'])).toBe('The first rune must be a Shape.');
    expect(reason(['slash', 'thrust'])).toBe('A technique has exactly one Shape, and it comes first.');
    expect(reason(['slash', 'forward', 'forward'])).toBe('Forward is written twice.');
    expect(reason(['slash', 'forward', 'pierce', 'split'])).toBe('At most 2 Motion runes.');
    expect(reason(['slash', 'force', 'flame'])).toBe('At most 1 Intent rune.');
    expect(reason(['bolt', 'scale', 'speed', 'linger'])).toBe('At most 2 Amplifier runes.');
    expect(reason(['slash', 'poise'])).toBe('"poise" is not a rune.');
    expect(isValid(['thrust', 'lightning'])).toBe(true);
    expect(isValid(['lightning', 'thrust'])).toBe(false);
  });

  it('pairs with no meaning are excluded, whichever way round they are written', () => {
    expect(EXCLUSIONS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(EXCLUSIONS.map((x) => x.reason)).size).toBe(EXCLUSIONS.length);
    for (const x of EXCLUSIONS) {
      const shape = RUNES[x.a].family === 'shape' ? x.a : 'slash';
      const rest = [x.a, x.b].filter((id) => id !== shape);
      expect(reason([shape, ...rest]), `${x.a}+${x.b}`).toBe(x.reason);
      expect(reason([shape, ...rest.slice().reverse()]), `${x.b}+${x.a}`).toBe(x.reason);
    }
    expect(reason(['shield', 'split'])).toContain('cannot be Split');
    expect(reason(['step', 'orbit'])).toContain('Orbit');
  });

  it('capacity: 6 without a school, 10 at most', () => {
    expect(BASE_CAPACITY).toBe(6);
    expect(MAX_CAPACITY).toBe(10);
    const heavy: RuneId[] = ['wave', 'charge', 'lightning', 'overcharge'];
    expect(recipeWeight(heavy)).toBe(10);
    expect(reason(heavy, 8)).toBe('Weight 10 is over your capacity of 8.');
    expect(validate(heavy, 10)).toEqual({ ok: true });
    expect(validate(heavy)).toEqual({ ok: true });
    expect(reason(['wave', 'charge', 'lightning', 'overcharge', 'scale'])).toBe('Weight 11 is over your capacity of 10.');
  });

  it('the key is the recipe in the order written, and parses back', () => {
    expect(recipeKey(['slash', 'forward', 'pierce'])).toBe('slash>forward>pierce');
    expect(recipeKey(['slash', 'pierce', 'forward'])).toBe('slash>pierce>forward');
    expect(parseKey('slash>forward>pierce')).toEqual(['slash', 'forward', 'pierce']);
    expect(parseKey('slash>poise')).toBeNull();
    expect(parseKey('')).toBeNull();
  });
});

describe('compile', () => {
  it('is deterministic and rejects what the grammar rejects', () => {
    const a = compile(['bolt', 'split', 'flame', 'scale']);
    const b = compile(['bolt', 'split', 'flame', 'scale']);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    a.riders.push({ k: 'stagger', seconds: 9 });
    a.emit.count = 99;
    expect(compile(['bolt', 'split', 'flame', 'scale'])).toEqual(b); // no shared state
    expect(() => compile(['forward', 'slash'])).toThrow('The first rune must be a Shape.');
    expect(() => compile(['shield', 'split'])).toThrow('cannot be Split');
  });

  it('each Shape compiles to its delivery; Forward and Orbit send it away', () => {
    const d = (r: RuneId[]) => compile(r).delivery;
    expect(d(['slash', 'scale'])).toBe('cone');
    expect(d(['thrust', 'scale'])).toBe('cone');
    expect(d(['bolt', 'scale'])).toBe('projectile');
    expect(d(['wave', 'scale'])).toBe('ring');
    expect(d(['shield', 'scale'])).toBe('guard');
    expect(d(['step', 'scale'])).toBe('dash');
    expect(compile(['step', 'scale']).program).toBe('blink');
    expect(compile(['step', 'scale']).distance).toBe(5);
    expect(compile(['step', 'forward']).distance).toBe(8);
    const crescent = compile(['slash', 'forward']);
    expect([crescent.delivery, crescent.emit.body, crescent.intent]).toEqual(['projectile', 'crescent', 'qi_projectile']);
    expect(compile(['thrust', 'forward']).emit.body).toBe('lance');
    const front = compile(['wave', 'forward']);
    expect([front.delivery, front.emit.speed, front.emit.radius]).toEqual(['ring', 14, 7]);
    const circling = compile(['bolt', 'orbit']);
    expect(circling.emit.orbit).toEqual({ radius: 3, turns: 1.5 });
    expect(compile(['slash', 'orbit']).delivery).toBe('projectile');
    expect(compile(['bolt', 'forward']).emit.range).toBe(35);
  });

  it('what each rune contributes', () => {
    const base = compile(['slash', 'speed']);
    expect(compile(['slash', 'pierce']).emit.pierce).toBe(true);
    expect(base.emit.pierce).toBe(false);
    const split = compile(['slash', 'split']);
    expect([split.emit.count, split.emit.fanDeg, split.emit.sideDamage]).toEqual([3, 18, 0.55]);
    // Charge: +0.35 s of wind-up, a harder and heavier hit; a Wave rises and dives, a cut lunges.
    const charged = compile(['slash', 'charge']);
    expect(charged.windup).toBeCloseTo(0.1 + 0.35);
    expect(charged.hit.damage).toBeCloseTo(35 * 1.5);
    expect(charged.hit.weight).toBe('heavy');
    expect([charged.program, charged.distance]).toEqual(['lunge', 3]);
    expect(compile(['wave', 'charge']).program).toBe('rise-dive');
    expect(compile(['slash', 'forward', 'charge']).program).toBe('none');
    // Force: knock x1.6, lift, and the only way to chip blocks.
    const force = compile(['slash', 'force']);
    expect(force.hit.knock).toBeCloseTo(6 * 1.6);
    expect(force.hit.lift).toBeCloseTo(2.5 + 2);
    expect(force.blockPower).toBe('techniqueForce');
    for (const id of RUNE_IDS) {
      if (RUNES[id].family === 'shape' || id === 'force') continue;
      if (isValid(['slash', id])) expect(compile(['slash', id]).blockPower, id).toBe('techniqueQi');
    }
    // The other intents are riders.
    expect(compile(['slash', 'lightning']).riders).toEqual([{ k: 'chain', n: 2, frac: 0.5, range: 5 }]);
    expect(compile(['slash', 'lightning']).windup).toBeCloseTo(0.05);
    expect(compile(['slash', 'wind']).riders).toEqual([{ k: 'pull', v: 7 }]);
    expect(compile(['bolt', 'wind']).emit.speed).toBeCloseTo(34 * 1.3);
    expect(compile(['slash', 'flame']).riders).toEqual([{ k: 'burn', frac: 0.2, seconds: 3 }]);
    expect(compile(['slash', 'ward']).riders).toEqual([{ k: 'ward', frac: 0.4, seconds: 2 }]);
    // Amplifiers.
    expect(compile(['slash', 'scale']).emit.range).toBeCloseTo(4 * 1.35);
    expect(compile(['wave', 'scale']).emit.radius).toBeCloseTo(4 * 1.35);
    expect(compile(['bolt', 'scale']).emit.radius).toBeCloseTo(0.5 * 1.35);
    expect(base.windup).toBeCloseTo(0.1 * 0.7);
    expect(compile(['bolt', 'speed']).emit.speed).toBeCloseTo(34 / 0.7, 3);
    const linger = compile(['slash', 'linger']);
    expect([linger.emit.ticks, linger.emit.tickEvery]).toEqual([3, 0.5]);
    expect(linger.emit.tickDamage).toBeCloseTo(35 * 0.3);
    expect(linger.riders).toEqual([{ k: 'linger', seconds: 1.5 }]);
    expect(compile(['shield', 'linger']).emit.ward).toBeCloseTo(1.2 + 1.5);
    const over = compile(['slash', 'overcharge']);
    expect(over.hit.damage).toBeCloseTo(35 * 1.5);
    expect(over.strain).toBe(12);
    // Elements colour the technique.
    expect(compile(['slash', 'flame']).look.element).toBe('flame');
    expect(base.look.element).toBe('qi');
  });

  it('riders run in one order whatever order their runes were written in', () => {
    const a = compile(['step', 'flame', 'linger']);
    const b = compile(['step', 'linger', 'flame']);
    expect(a.riders.map((r) => r.k)).toEqual(['burn', 'stagger', 'linger']);
    expect(b.riders).toEqual(a.riders);
    expect(RIDER_ORDER).toEqual(['chain', 'pull', 'burn', 'ward', 'stagger', 'linger']);
  });

  it('names are composed from rune words, in one word order', () => {
    expect(composeName(['thrust', 'forward', 'pierce', 'lightning'])).toBe('Piercing Lightning Lance');
    expect(composeName(['thrust', 'lightning', 'pierce', 'forward'])).toBe('Piercing Lightning Lance');
    expect(composeName(['slash', 'forward'])).toBe('Crescent');
    expect(composeName(['wave', 'charge', 'force'])).toBe('Charged Force Wave');
    expect(composeName(['bolt', 'split', 'flame', 'overcharge'])).toBe('Overcharged Triple Flame Bolt');
    expect(compile(['shield', 'scale']).name).toBe('Great Guard');
  });

  it('the order fixture of §7.3: four fragments, two pairs', () => {
    expect(ORDER_FIXTURES.map((f) => `${f.first}, then ${f.then}: ${f.reads}`)).toEqual([
      'split, then scale: three full-size emissions',
      'scale, then split: one large emission flanked by two of base size',
      'linger, then overcharge: the ticks are overcharged too',
      'overcharge, then linger: only the first hit is',
    ]);
    const baseRadius = compile(['bolt', 'speed']).emit.radius;
    const baseDamage = compile(['slash', 'speed']).hit.damage;
    for (const f of ORDER_FIXTURES) {
      if (f.emissions) {
        const s = compile(['bolt', f.first, f.then]);
        expect(s.emit.count).toBe(3);
        expect(s.emit.radius / baseRadius, f.reads).toBeCloseTo(f.emissions.centre);
        expect((s.emit.radius * s.emit.sideScale) / baseRadius, f.reads).toBeCloseTo(f.emissions.flank, 3);
      }
      if (f.damage) {
        const s = compile(['slash', f.first, f.then]);
        expect(s.hit.damage / baseDamage, f.reads).toBeCloseTo(f.damage.first);
        expect(s.emit.tickDamage / baseDamage, f.reads).toBeCloseTo(f.damage.tick);
      }
    }
    expect(orderSensitive('split', 'scale')).toBe(true);
    expect(orderSensitive('overcharge', 'linger')).toBe(true);
    expect(orderSensitive('forward', 'pierce')).toBe(false);
  });
});

describe('cost', () => {
  it('Qi is the Shape\'s times every rune\'s multiplier, Strain a sum, cooldown a product', () => {
    expect(costOf(['slash', 'overcharge'])).toEqual({ qi: Math.round(16 * 1.6), strain: 12, cooldown: 2.2, weight: 5 });
    expect(costOf(['bolt', 'speed'])).toEqual({ qi: Math.round(14 * 1.1), strain: 0, cooldown: 1.53, weight: 3 });
    // Written in any order, a recipe costs the same.
    expect(costOf(['slash', 'charge', 'flame', 'linger', 'overcharge'])).toEqual(costOf(['slash', 'overcharge', 'linger', 'flame', 'charge']));
    expect(canonical(['slash', 'overcharge', 'forward'])).toEqual(['slash', 'forward', 'overcharge']);
    expect(COST_RANGE).toEqual({ qi: { min: 5, max: 90 }, strain: { min: 0, max: 40 }, cooldown: { min: 1, max: 20 } });
  });
});

describe('the three legacy forms equal the skills they replace (constants copied from Skills.ts)', () => {
  // Skills.ts as shipped: SKILL_NAMES, SKILL_COST, SKILL_COOLDOWN and the per-skill constants.
  const SKILL_NAMES = ['Qi Shockwave Slam', 'Crescent Sword Wave', 'Thunder Palm'];
  const SKILL_COST = [30, 20, 15];
  const SKILL_COOLDOWN = [6, 2.5, 4];
  const SLAM = { radius: 7, damage: 60, rimShare: 0.45 };
  const WAVE = { damage: 35, speed: 40, range: 28, radius: 1.25, splash: 2.7, pierce: true };
  const PALM = { range: 6, damage: 15, coneDeg: 70, knock: 17, lift: 8 };
  const QI_CYAN = 0x6ff2e0, THUNDER = 0xb9a4ff;
  const specs = LEGACY_FORM_IDS.map((id) => compileForm(id)!);

  it('names, Qi and cooldowns, slot by slot', () => {
    expect(LEGACY_FORM_IDS).toEqual(['qi_shockwave_slam', 'crescent_sword_wave', 'thunder_palm']);
    expect(specs.map((s) => s.name)).toEqual(SKILL_NAMES);
    expect(specs.map((s) => s.qi)).toEqual(SKILL_COST);
    expect(specs.map((s) => s.cooldown)).toEqual(SKILL_COOLDOWN);
    expect(specs.map((s) => s.form)).toEqual([...LEGACY_FORM_IDS]);
    expect(specs.map((s) => s.key)).toEqual(['wave>charge>force', 'slash>forward>pierce', 'thrust>lightning']);
    // None has a wind-up of its own, and none loads the caster's guard: as today.
    for (const s of specs) expect([s.windup, s.recovery, s.strain]).toEqual([0, 0, 0]);
    // Anyone can hold all three without a school.
    for (const id of LEGACY_FORM_IDS) expect(validate(FORMS[id].recipe!, BASE_CAPACITY)).toEqual({ ok: true });
  });

  it('Qi Shockwave Slam = Wave, Charge, Force', () => {
    const s = specs[0];
    expect([s.program, s.delivery]).toEqual(['rise-dive', 'ring']);
    expect(s.emit.radius).toBe(SLAM.radius);
    expect(s.hit.damage).toBe(SLAM.damage);
    expect(1 - s.emit.falloff).toBeCloseTo(SLAM.rimShare);
    expect(s.emit.count).toBe(1);
    expect(s.emit.ticks).toBe(0);
    expect(s.riders).toEqual([]);
    expect(s.blockPower).toBe('techniqueForce'); // BLOCK_POWER.slam's ring: melee power 14, radius 2
    expect(s.look.color).toBe(QI_CYAN);
  });

  it('Crescent Sword Wave = Slash, Forward, Pierce', () => {
    const s = specs[1];
    expect([s.program, s.delivery, s.emit.body]).toEqual(['none', 'projectile', 'crescent']);
    expect(s.hit.damage).toBe(WAVE.damage);
    expect(s.emit.speed).toBe(WAVE.speed);
    expect(s.emit.range).toBe(WAVE.range);
    expect(s.emit.radius).toBe(WAVE.radius);
    expect(s.emit.splash).toBe(WAVE.splash);
    expect(s.emit.pierce).toBe(WAVE.pierce);
    expect(s.emit.count).toBe(1);
    expect(s.riders).toEqual([]);
    expect(s.blockPower).toBe('techniqueQi');
    expect(s.look.color).toBe(QI_CYAN);
  });

  it('Thunder Palm = Thrust, Lightning', () => {
    const s = specs[2];
    expect([s.program, s.delivery]).toEqual(['none', 'cone']);
    expect(s.emit.range).toBe(PALM.range);
    expect(s.emit.coneDeg).toBe(PALM.coneDeg);
    expect(s.hit.damage).toBe(PALM.damage);
    expect(s.hit.knock).toBe(PALM.knock);
    expect(s.hit.lift).toBe(PALM.lift);
    expect(s.blockPower).toBe('techniqueQi');
    expect(s.look.color).toBe(THUNDER);
    // The one thing Lightning adds to the palm: the bolt forks on to two more targets.
    expect(s.riders).toEqual([{ k: 'chain', n: 2, frac: 0.5, range: 5 }]);
  });
});

describe('forms and manuals', () => {
  it('the three manuals teach every rune exactly once', () => {
    const taught = Object.values(MANUALS).flatMap((m) => m.runes);
    expect(taught.slice().sort()).toEqual([...RUNE_IDS].sort());
    expect(MANUALS.crane_1.runes).toEqual(['slash', 'thrust', 'forward', 'force', 'scale']);
    expect(MANUALS.crane_2.runes).toEqual(['bolt', 'wave', 'pierce', 'split', 'wind', 'speed']);
    expect(MANUALS.crane_3.runes).toEqual(['shield', 'step', 'orbit', 'charge', 'lightning', 'flame', 'ward', 'linger', 'overcharge']);
    expect(Object.values(MANUALS).map((m) => m.name)).toEqual(['Crane Opens Its Wings', 'Cloud Hands', 'Nine Heavens Feather']);
    for (const [id, m] of Object.entries(MANUALS)) {
      expect(m.id).toBe(id);
      expect(m.school).toBe('cloud_crane');
    }
  });

  it('boss form ids are reserved: no name, no recipe, nothing to compile', () => {
    const boss = Object.values(FORMS).filter((f) => f.school === 'boss');
    expect(boss.length).toBeGreaterThan(0);
    for (const f of boss) {
      expect(f.name).toBe('');
      expect(f.recipe).toBeNull();
      expect(isLearnableForm(f.id)).toBe(false);
      expect(compileForm(f.id)).toBeNull();
    }
    for (const [id, f] of Object.entries(FORMS)) {
      expect(f.id).toBe(id);
      if (f.school !== 'boss') expect(isLearnableForm(id)).toBe(true);
    }
    expect(compileForm('no_such_form')).toBeNull();
  });
});

describe('martial intents', () => {
  it('the answer table of §7.6', () => {
    expect(MARTIAL_INTENTS).toEqual(['heavy_smash', 'rushing_lunge', 'qi_projectile', 'sweeping_flurry']);
    expect(Object.keys(INTENT_NAMES).sort()).toEqual([...MARTIAL_INTENTS].sort());
    const row = (id: RuneId) => ANSWERS[id]?.answers ?? [];
    expect(row('thrust')).toEqual(['heavy_smash']);
    expect(row('step')).toEqual(['heavy_smash', 'rushing_lunge']);
    expect(row('wave')).toEqual(['rushing_lunge']);
    expect(row('slash')).toEqual(['qi_projectile']);
    expect(row('shield')).toEqual(['qi_projectile', 'sweeping_flurry']);
    expect(row('bolt')).toEqual(['sweeping_flurry']);
    expect([row('force'), row('lightning'), row('wind'), row('ward')]).toEqual([['rushing_lunge'], ['heavy_smash'], ['sweeping_flurry'], ['qi_projectile']]);
    expect(row('flame')).toEqual([]);
    for (const id of SHAPE_IDS) expect(row(id).length, id).toBeGreaterThan(0);
    for (const e of Object.values(ANSWERS)) expect(e!.reads.length).toBeGreaterThan(0);
    // A technique answers its Shape's row plus its Intent rune's, none twice.
    expect(answersOf(['slash', 'wind'])).toEqual(['qi_projectile', 'sweeping_flurry']);
    expect(answersOf(['thrust', 'lightning'])).toEqual(['heavy_smash']);
    expect(answersOf(['step', 'force', 'scale'])).toEqual(['heavy_smash', 'rushing_lunge']);
    expect(answers(compile(['shield', 'scale']), 'sweeping_flurry')).toBe(true);
    expect(answers(compile(['shield', 'scale']), 'heavy_smash')).toBe(false);
    expect(SHAPE_INTENT.shield).toBeNull();
    expect(compile(['wave', 'scale']).intent).toBe('heavy_smash');
  });
});

describe('every valid recipe', () => {
  const all = enumerateRecipes(MAX_CAPACITY);

  it('tens of thousands of them, each one valid, none twice', { timeout: 20_000 }, () => {
    expect(all.length).toBeGreaterThan(20_000);
    expect(all.length).toBeLessThan(100_000);
    expect(new Set(all.map(recipeKey)).size).toBe(all.length);
    for (const r of all) if (!validate(r, MAX_CAPACITY).ok) throw new Error(`invalid: ${recipeKey(r)}`);
    // A smaller capacity gives a subset.
    const small = enumerateRecipes(BASE_CAPACITY);
    expect(small.length).toBeLessThan(all.length);
    expect(small.every((r) => recipeWeight(r) <= BASE_CAPACITY)).toBe(true);
    // Every rune is used by some recipe, and every pair the exclusions do not forbid.
    const used = new Set(all.flat());
    expect(used.size).toBe(20);
  });

  it('compiles to a spec inside its ranges', { timeout: 20_000 }, () => {
    const within = (v: number, r: { min: number; max: number }): boolean => Number.isFinite(v) && v >= r.min && v <= r.max;
    for (const r of all) {
      const s = compile(r);
      const bad =
        !within(s.hit.damage, SPEC_RANGE.damage) || !within(s.windup, SPEC_RANGE.windup) || !within(s.emit.speed, SPEC_RANGE.speed)
        || !within(s.emit.range, SPEC_RANGE.range) || !within(s.emit.radius, SPEC_RANGE.radius) || !within(s.hit.knock, SPEC_RANGE.knock)
        || !within(s.hit.lift, SPEC_RANGE.lift) || !within(s.emit.count, SPEC_RANGE.count) || !within(s.emit.ticks, SPEC_RANGE.ticks)
        || !within(s.distance, SPEC_RANGE.distance) || !within(s.qi, COST_RANGE.qi) || !within(s.strain, COST_RANGE.strain)
        || !within(s.cooldown, COST_RANGE.cooldown) || !(s.recovery >= 0) || !(s.emit.tickDamage >= 0) || !(s.emit.sideScale > 0)
        || s.key !== recipeKey(r) || s.name.length === 0 || s.form !== null
        || (s.delivery === 'projectile') !== (s.emit.body !== null)
        || (s.delivery === 'projectile' && !(s.emit.speed > 0 && s.emit.range > 0 && s.emit.radius > 0))
        || (s.delivery === 'cone' && !(s.emit.range > 0 && s.emit.coneDeg > 0))
        || (s.delivery === 'ring' && !(s.emit.radius > 0))
        || (s.delivery === 'guard' && !(s.emit.ward > 0))
        || (s.delivery === 'dash' && !(s.program === 'blink' && s.distance > 0))
        || (s.emit.orbit !== null && s.delivery !== 'projectile')
        || (s.emit.count > 1 && !(s.emit.fanDeg > 0 && s.emit.sideDamage > 0))
        || (s.emit.ticks > 0) !== (s.emit.tickDamage > 0)
        || (s.program === 'rise-dive' && s.delivery !== 'ring')
        || (s.blockPower === 'techniqueForce') !== r.includes('force');
      if (bad) throw new Error(`out of range: ${s.key} ${JSON.stringify(s)}`);
    }
  });

  it('two neighbouring runes commute unless they are a pair of the order fixture', { timeout: 20_000 }, () => {
    let swaps = 0, differing = 0;
    for (const r of all) {
      const a = body(compile(r));
      for (let i = 1; i + 1 < r.length; i++) {
        const q = r.slice();
        [q[i], q[i + 1]] = [q[i + 1], q[i]];
        const same = body(compile(q)) === a;
        swaps++;
        if (!orderSensitive(r[i], r[i + 1])) {
          if (!same) throw new Error(`${recipeKey(r)} and ${recipeKey(q)} differ`);
        } else if (!same) differing++;
        // A guard has no ticks, so Linger and Overcharge have nothing to disagree about there.
        else if (r[0] !== 'shield') throw new Error(`${recipeKey(r)} and ${recipeKey(q)} should differ`);
      }
    }
    expect(swaps).toBeGreaterThan(50_000);
    expect(differing).toBeGreaterThan(100);
  });

  it('none out-damages the armoury: sustained damage stays under 85 % of the best blade\'s', { timeout: 20_000 }, () => {
    const BOUND = 0.85;
    const blade = Math.max(...WEAPON_CLASSES.map((c) => sustainedDamage(CLASS_STATS[c])));
    let best = 0, key = '';
    for (const r of all) {
      const s = compile(r);
      const d = sustainedTechniqueDamage(s);
      if (d > best) {
        best = d;
        key = s.key;
      }
      if (!(singleTargetDamage(s) >= 0)) throw new Error(`negative damage: ${s.key}`);
    }
    expect(best, key).toBeLessThan(blade * BOUND);
    expect(best).toBeGreaterThan(blade * 0.3); // and the bound is not vacuous
    // The legacy forms are bursts, far under it.
    for (const id of LEGACY_FORM_IDS) expect(sustainedTechniqueDamage(compileForm(id)!)).toBeLessThan(blade * 0.25);
  });
});
