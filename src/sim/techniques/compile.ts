/**
 * compile(recipe) -> TechniqueSpec (plan §7.3): start from the Shape's base and fold every later
 * rune's ops over a draft, left to right, then bake the draft into plain numbers. The spec is
 * all the executor ever sees: it names no rune.
 *
 * Because it is a fold, order is part of a recipe. The fixture of §7.3 (`ORDER_FIXTURES`) lists
 * the pairs whose order changes the result; every other pair commutes, and the tests check both.
 *
 * Pure: the same recipe gives the same spec, on any machine.
 */
import { costOf } from './cost';
import { recipeKey, validate, type Recipe } from './grammar';
import { SHAPE_INTENT, answersOf, type MartialIntent } from './intents';
import {
  RIDER_ORDER, RUNES,
  type Body, type Delivery, type Draft, type Element, type NumOp, type Op, type Program, type Rider, type RuneId, type ShapeId, type TechWeight,
} from './runes';

export interface TechniqueSpec {
  /** Canonical recipe key, e.g. "slash>forward>pierce". */
  key: string;
  /** The form this spec was compiled from, or null for a recipe written at the workbench. */
  form: string | null;
  /** A form's name, else composed from rune words: "Piercing Lightning Lance". */
  name: string;
  program: Program;
  /** Length of the program's movement (a lunge or a blink), voxels; 0 for the others. */
  distance: number;
  delivery: Delivery;
  emit: {
    /** Emissions in all: the centre one and its flanks. */
    count: number;
    fanDeg: number;
    /** A flank's damage and size as shares of the centre emission's. */
    sideDamage: number;
    sideScale: number;
    body: Body | null;
    speed: number;
    range: number;
    radius: number;
    coneDeg: number;
    pierce: boolean;
    orbit: { radius: number; turns: number } | null;
    ticks: number;
    tickEvery: number;
    tickDamage: number;
    /** Share of a ring's damage lost at its rim. */
    falloff: number;
    /** Splash of a travelling emission where it lands. */
    splash: number;
    /** Seconds a guard stands. */
    ward: number;
  };
  hit: { damage: number; strain: number; knock: number; lift: number; weight: TechWeight };
  riders: Rider[];
  windup: number;
  recovery: number;
  qi: number;
  /** Strain the cast loads onto the caster's own guard. */
  strain: number;
  cooldown: number;
  /** What this technique IS (what a master reads). */
  intent: MartialIntent | null;
  /** What it counters. */
  answers: readonly MartialIntent[];
  blockPower: 'techniqueForce' | 'techniqueQi';
  look: { element: Element; color: number; sound: string };
}

/** Ranges every compiled spec stays inside (the exhaustive test walks every valid recipe). */
export const SPEC_RANGE = {
  damage: { min: 0, max: 120 },
  windup: { min: 0, max: 1.2 },
  speed: { min: 0, max: 90 },
  range: { min: 0, max: 40 },
  radius: { min: 0, max: 14 },
  knock: { min: 0, max: 30 },
  lift: { min: 0, max: 12 },
  count: { min: 1, max: 3 },
  ticks: { min: 0, max: 3 },
  distance: { min: 0, max: 10 },
} as const;

export const ELEMENT_LOOK: Readonly<Record<Element, { color: number }>> = {
  qi: { color: 0x6ff2e0 },
  force: { color: 0xffd36b },
  lightning: { color: 0xb9a4ff },
  wind: { color: 0xbff7e6 },
  flame: { color: 0xff8a3c },
  ward: { color: 0x9fd0ff },
};

const DELIVERY_SOUND: Readonly<Record<Delivery, string>> = { cone: 'slash', ring: 'explosion', projectile: 'slash', guard: 'parry', dash: 'dash' };

const clamp = (v: number, r: { min: number; max: number }): number => Math.min(r.max, Math.max(r.min, v));
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

function freshDraft(): Draft {
  return {
    travel: 0, charged: 0, pierce: 0, force: 0, orbitRadius: 0, orbitTurns: 0,
    sideCount: 0, fanDeg: 0, sideDamage: 0, sideSize: 0, size: 1, speedMul: 1,
    damageMul: 1, power: 1, ticks: 0, tickEvery: 0, tickPower: 0,
    knockMul: 1, liftAdd: 0, windupMul: 1, windupAdd: 0, wardAdd: 0,
  };
}

export function applyNum(cur: number, op: NumOp, value: number): number {
  return op === 'mul' ? cur * value : op === 'add' ? cur + value : op === 'max' ? Math.max(cur, value) : value;
}

function fold(d: Draft, riders: Rider[], op: Op): void {
  switch (op.op) {
    case 'travel':
      d.travel = 1;
      break;
    case 'fan':
      d.sideCount += op.add;
      d.fanDeg = Math.max(d.fanDeg, op.fanDeg);
      d.sideDamage = op.damage;
      // The flanks are born at base size: a Scale written after this grows them, one written before does not.
      d.sideSize = 1;
      break;
    case 'orbit':
      d.orbitRadius = op.radius;
      d.orbitTurns = op.turns;
      break;
    case 'rider':
      riders.push({ ...op.rider });
      break;
    default:
      d[op.path] = applyNum(d[op.path], op.op, op.value);
  }
}

const ADJ_ORDER: readonly RuneId[] = ['overcharge', 'linger', 'scale', 'speed', 'charge', 'split', 'orbit', 'pierce', 'force', 'lightning', 'wind', 'flame', 'ward'];

/** A name from the rune words, in one fixed word order whatever order the runes were written in. */
export function composeName(recipe: Recipe): string {
  const base = RUNES[recipe[0]].base!;
  const words: string[] = [];
  for (const id of ADJ_ORDER) if (recipe.includes(id) && RUNES[id].word) words.push(RUNES[id].word);
  const leaves = base.travel !== null && (recipe.includes('forward') || recipe.includes('orbit'));
  words.push(leaves ? base.travelNoun : base.noun);
  return words.join(' ');
}

/** Spec fields a form's `trim` may touch, after the fold. */
export type TrimPath =
  | 'hit.damage' | 'hit.strain' | 'hit.knock' | 'hit.lift'
  | 'emit.coneDeg' | 'emit.range' | 'emit.radius' | 'emit.speed' | 'emit.splash' | 'emit.falloff' | 'emit.tickDamage'
  | 'windup' | 'recovery' | 'qi' | 'strain' | 'cooldown' | 'distance';
export interface TrimOp { op: NumOp; path: TrimPath; value: number }

function trim(spec: TechniqueSpec, t: TrimOp): void {
  const dot = t.path.indexOf('.');
  if (dot < 0) {
    const k = t.path as 'windup' | 'recovery' | 'qi' | 'strain' | 'cooldown' | 'distance';
    spec[k] = applyNum(spec[k], t.op, t.value);
    return;
  }
  const group = spec[t.path.slice(0, dot) as 'hit' | 'emit'] as unknown as Record<string, number>;
  const k = t.path.slice(dot + 1);
  group[k] = applyNum(group[k], t.op, t.value);
}

export interface CompileOptions {
  /** A form's id, name and trims (see forms.ts). */
  form?: { id: string; name: string; trim?: readonly TrimOp[]; color?: number };
}

/**
 * Compile a recipe. The recipe must be valid (at any capacity): an invalid one throws, with the
 * grammar's reason, so a caller that takes recipes from outside validates first.
 */
export function compile(recipe: Recipe, opts: CompileOptions = {}): TechniqueSpec {
  const v = validate(recipe, Infinity);
  if (!v.ok) throw new Error(`compile: ${v.reason}`);
  const shapeId = recipe[0] as ShapeId;
  const b = RUNES[shapeId].base!;
  const d = freshDraft();
  const riders: Rider[] = b.riders.map((r) => ({ ...r }));
  let element: Element = 'qi';
  for (let i = 1; i < recipe.length; i++) {
    const r = RUNES[recipe[i]];
    if (r.family === 'intent') element = r.id as Element;
    for (const op of r.ops) fold(d, riders, op);
  }

  // ---- bake
  const orbiting = d.orbitTurns > 0;
  const t = b.travel !== null && (d.travel === 1 || orbiting || b.delivery === 'projectile') ? b.travel : null;
  const delivery: Delivery = t ? t.delivery : b.delivery;
  const charged = d.charged === 1;
  const size = d.size;
  const baseDamage = b.damage * d.damageMul;
  let range = b.range, radius = b.radius, speed = 0;
  if (delivery === 'cone' || delivery === 'guard') range = b.range * size;
  else if (delivery === 'ring') radius = (t ? t.radius : b.radius) * (charged ? b.charge.radiusMul : 1) * size;
  else if (delivery === 'projectile') {
    range = t!.range * (d.travel === 1 ? t!.rangeMul : 1);
    radius = t!.radius * size;
  } else {
    range = t ? t.range : b.range;
    radius = b.radius * size;
  }
  if (t) speed = t.speed * d.speedMul;
  const fans = delivery === 'cone' || delivery === 'projectile';
  const sideCount = fans ? d.sideCount : 0;
  const ticks = delivery === 'guard' ? 0 : d.ticks;
  let program: Program = b.program;
  let distance = b.program === 'blink' ? range : 0;
  if (charged && b.charge.program !== 'none' && !(b.charge.program === 'lunge' && delivery !== 'cone')) {
    program = b.charge.program;
    distance = b.charge.distance;
  }
  const weight: TechWeight = charged && (b.weight === 'light' || b.weight === 'medium') ? 'heavy' : b.weight;
  const cost = costOf(recipe);
  riders.sort((x, y) => RIDER_ORDER.indexOf(x.k) - RIDER_ORDER.indexOf(y.k));

  const spec: TechniqueSpec = {
    key: recipeKey(recipe),
    form: opts.form?.id ?? null,
    name: opts.form?.name ?? composeName(recipe),
    program,
    distance: r4(clamp(distance, SPEC_RANGE.distance)),
    delivery,
    emit: {
      count: clamp(1 + sideCount, SPEC_RANGE.count),
      fanDeg: sideCount ? d.fanDeg : 0,
      sideDamage: sideCount ? d.sideDamage : 0,
      sideScale: sideCount ? r4(d.sideSize / size) : 1,
      body: delivery === 'projectile' ? t!.body : null,
      speed: r4(clamp(speed, SPEC_RANGE.speed)),
      range: r4(clamp(range, SPEC_RANGE.range)),
      radius: r4(clamp(radius, SPEC_RANGE.radius)),
      coneDeg: delivery === 'cone' || delivery === 'guard' ? b.coneDeg : delivery === 'ring' ? 360 : 0,
      pierce: d.pierce === 1,
      orbit: orbiting && delivery === 'projectile' ? { radius: d.orbitRadius, turns: d.orbitTurns } : null,
      ticks: clamp(ticks, SPEC_RANGE.ticks),
      tickEvery: ticks ? d.tickEvery : 0,
      tickDamage: ticks ? r4(baseDamage * d.tickPower) : 0,
      falloff: delivery === 'ring' ? b.falloff : 0,
      splash: delivery === 'projectile' ? t!.splash : 0,
      ward: delivery === 'guard' ? r4(b.ward + d.wardAdd) : 0,
    },
    hit: {
      damage: r4(clamp(baseDamage * d.power, SPEC_RANGE.damage)),
      strain: b.strain,
      knock: r4(clamp(b.knock * d.knockMul, SPEC_RANGE.knock)),
      lift: r4(clamp(b.lift + d.liftAdd, SPEC_RANGE.lift)),
      weight,
    },
    riders,
    windup: r4(clamp(b.windup * d.windupMul + d.windupAdd, SPEC_RANGE.windup)),
    recovery: b.recovery,
    qi: cost.qi,
    strain: cost.strain,
    cooldown: cost.cooldown,
    intent: delivery === 'projectile' ? 'qi_projectile' : SHAPE_INTENT[shapeId],
    answers: answersOf(recipe),
    blockPower: d.force === 1 ? 'techniqueForce' : 'techniqueQi',
    look: { element, color: ELEMENT_LOOK[element].color, sound: DELIVERY_SOUND[delivery] },
  };
  for (const op of opts.form?.trim ?? []) trim(spec, op);
  if (opts.form?.color !== undefined) spec.look.color = opts.form.color;
  return spec;
}

/** Damage one cast can put on ONE target: the centre hit, its flanks, its ticks and its burn. */
export function singleTargetDamage(spec: TechniqueSpec): number {
  const share = 1 + (spec.emit.count - 1) * spec.emit.sideDamage;
  let burn = 0;
  for (const r of spec.riders) if (r.k === 'burn') burn += r.frac;
  return (spec.hit.damage * (1 + burn) + spec.emit.ticks * spec.emit.tickDamage) * share;
}

/** That damage per second of cooldown: what holding the key is worth, Qi permitting. */
export function sustainedTechniqueDamage(spec: TechniqueSpec): number {
  return singleTargetDamage(spec) / Math.max(spec.cooldown, spec.windup + spec.recovery, 1e-3);
}

/**
 * The order fixture of §7.3: the fragments whose order changes the spec, and what each gives.
 * `emissions` are the sizes of the centre emission and a flank, as multiples of base size;
 * `first` and `tick` are the first hit's and a tick's damage as multiples of the shape's.
 */
export const ORDER_FIXTURES: readonly {
  first: RuneId; then: RuneId; reads: string;
  emissions?: { centre: number; flank: number };
  damage?: { first: number; tick: number };
}[] = [
  { first: 'split', then: 'scale', reads: 'three full-size emissions', emissions: { centre: 1.35, flank: 1.35 } },
  { first: 'scale', then: 'split', reads: 'one large emission flanked by two of base size', emissions: { centre: 1.35, flank: 1 } },
  { first: 'linger', then: 'overcharge', reads: 'the ticks are overcharged too', damage: { first: 1.5, tick: 0.45 } },
  { first: 'overcharge', then: 'linger', reads: 'only the first hit is', damage: { first: 1.5, tick: 0.3 } },
];

/** Are these two runes one of the pairs whose order matters? */
export function orderSensitive(a: RuneId, b: RuneId): boolean {
  return ORDER_FIXTURES.some((f) => (f.first === a && f.then === b) || (f.first === b && f.then === a));
}
