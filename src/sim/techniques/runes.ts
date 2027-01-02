/**
 * The 20 starter runes (plan §7.2). A rune is a table row: its family, its capacity weight, what
 * it costs and a short list of `ops` that `compile.ts` folds over the Shape's base, left to right.
 * Nothing here knows how a technique is carried out: the executor (src/combat/techniques) only
 * ever sees the compiled `TechniqueSpec`.
 *
 * Pure data: no three.js, no DOM, no clock, no randomness.
 */

export const SHAPE_IDS = ['slash', 'thrust', 'bolt', 'wave', 'shield', 'step'] as const;
export const MOTION_IDS = ['forward', 'pierce', 'split', 'orbit', 'charge'] as const;
export const INTENT_IDS = ['force', 'lightning', 'wind', 'flame', 'ward'] as const;
export const AMPLIFIER_IDS = ['scale', 'speed', 'linger', 'overcharge'] as const;
/** Every rune, in canonical order (family, then the order of the table in the plan). */
export const RUNE_IDS = [...SHAPE_IDS, ...MOTION_IDS, ...INTENT_IDS, ...AMPLIFIER_IDS] as const;

export type ShapeId = (typeof SHAPE_IDS)[number];
export type RuneId = (typeof RUNE_IDS)[number];
export type RuneFamily = 'shape' | 'motion' | 'intent' | 'amplifier';
/** Where a rune can be learned from. `'boss'` is reserved for M3: no M2 rune carries it. */
export type RuneSource = 'manual' | 'master' | 'scroll' | 'boss';

export type TechWeight = 'light' | 'medium' | 'heavy' | 'finisher';
export type Program = 'none' | 'lunge' | 'rise-dive' | 'blink';
export type Delivery = 'cone' | 'ring' | 'projectile' | 'guard' | 'dash';
/** What a travelling emission looks like. */
export type Body = 'crescent' | 'lance' | 'orb';
export type Element = 'qi' | 'force' | 'lightning' | 'wind' | 'flame' | 'ward';

export type Rider =
  | { k: 'chain'; n: number; frac: number; range: number }
  | { k: 'pull'; v: number }
  | { k: 'burn'; frac: number; seconds: number }
  | { k: 'ward'; frac: number; seconds: number }
  | { k: 'stagger'; seconds: number }
  | { k: 'linger'; seconds: number };
export type RiderKind = Rider['k'];
/** The order riders run in, whatever order their runes were written in. */
export const RIDER_ORDER: readonly RiderKind[] = ['chain', 'pull', 'burn', 'ward', 'stagger', 'linger'];

/**
 * The fold's working state. Multipliers and additions are kept apart from the numbers they act on
 * and baked once at the end, so two runes that touch different accumulators commute. The two
 * fields where a `set` and a `mul` do meet (`sideSize`, `tickPower`) are the order-sensitive
 * pairs of §7.3, and the only ones.
 */
export interface Draft {
  /** 1 once Forward is written: the shape leaves the caster (the shape's `travel` profile). */
  travel: number;
  /** 1 once Charge is written (the shape's `charge` profile). */
  charged: number;
  /** 1 once Pierce is written. */
  pierce: number;
  /** 1 once Force is written: the only way a technique chips blocks. */
  force: number;
  orbitRadius: number;
  orbitTurns: number;
  /** Emissions beside the centre one, their fan, their damage and their size. */
  sideCount: number;
  fanDeg: number;
  sideDamage: number;
  sideSize: number;
  size: number;
  speedMul: number;
  damageMul: number;
  /** Overcharge on the first hit. */
  power: number;
  ticks: number;
  tickEvery: number;
  /** A tick's share of the un-overcharged hit. */
  tickPower: number;
  knockMul: number;
  liftAdd: number;
  windupMul: number;
  windupAdd: number;
  wardAdd: number;
}
export type DraftPath = keyof Draft;

export type NumOp = 'mul' | 'add' | 'set' | 'max';
/** One step of the fold: a numeric op on a draft field, or one of four structural ops. */
export type Op =
  | { op: NumOp; path: DraftPath; value: number }
  | { op: 'travel' }
  | { op: 'fan'; add: number; fanDeg: number; damage: number }
  | { op: 'orbit'; radius: number; turns: number }
  | { op: 'rider'; rider: Rider };

/** What a Shape is before any other rune touches it. */
export interface ShapeBase {
  delivery: Delivery;
  program: Program;
  /** Length of the shape's own movement (a Step's blink), voxels. */
  distance: number;
  coneDeg: number;
  range: number;
  radius: number;
  /** Damage at the rim of a ring as a share lost: damage x (1 - falloff + falloff x f). */
  falloff: number;
  /** Seconds a guard stands. */
  ward: number;
  damage: number;
  strain: number;
  knock: number;
  lift: number;
  weight: TechWeight;
  windup: number;
  recovery: number;
  qi: number;
  cooldown: number;
  riders: readonly Rider[];
  /** What Forward (or Orbit) turns the shape into; null for a shape that cannot leave the caster. */
  travel: { delivery: Delivery; body: Body; speed: number; range: number; radius: number; splash: number; rangeMul: number } | null;
  /** What Charge does to this shape beyond the longer wind-up and the harder hit. */
  charge: { program: Program; distance: number; radiusMul: number };
  noun: string;
  travelNoun: string;
}

export interface RuneDef {
  id: RuneId;
  family: RuneFamily;
  name: string;
  /** The word the rune adds to a composed technique name ('' for a Shape: it gives the noun). */
  word: string;
  /** Capacity weight. */
  weight: number;
  qiMul: number;
  cdMul: number;
  /** Strain the cast loads onto the caster's own guard. */
  strain: number;
  source: RuneSource;
  blurb: string;
  ops: readonly Op[];
  base?: ShapeBase;
}

const NO_CHARGE = { program: 'none', distance: 0, radiusMul: 1 } as const;
const LUNGE = { program: 'lunge', distance: 3, radiusMul: 1 } as const;

function shape(id: ShapeId, name: string, weight: number, blurb: string, base: ShapeBase): RuneDef {
  return { id, family: 'shape', name, word: '', weight, qiMul: 1, cdMul: 1, strain: 0, source: 'manual', blurb, ops: [], base };
}

function rune(
  id: RuneId, family: RuneFamily, name: string, word: string, weight: number,
  cost: { qi?: number; cd?: number; strain?: number }, blurb: string, ops: readonly Op[],
): RuneDef {
  return { id, family, name, word, weight, qiMul: cost.qi ?? 1, cdMul: cost.cd ?? 1, strain: cost.strain ?? 0, source: 'manual', blurb, ops };
}

export const RUNES: Readonly<Record<RuneId, RuneDef>> = {
  // ---------------------------------------------------------------- Shape (exactly one, first)
  slash: shape('slash', 'Slash', 2, 'A wide cut at melee reach.', {
    delivery: 'cone', program: 'none', distance: 0, coneDeg: 110, range: 4, radius: 0, falloff: 0, ward: 0,
    damage: 35, strain: 18, knock: 6, lift: 2.5, weight: 'medium', windup: 0.1, recovery: 0.25, qi: 16, cooldown: 2, riders: [],
    travel: { delivery: 'projectile', body: 'crescent', speed: 40, range: 28, radius: 1.25, splash: 2.7, rangeMul: 1 },
    charge: LUNGE, noun: 'Slash', travelNoun: 'Crescent',
  }),
  thrust: shape('thrust', 'Thrust', 2, 'A narrow, long stop-hit.', {
    delivery: 'cone', program: 'none', distance: 0, coneDeg: 30, range: 6, radius: 0, falloff: 0, ward: 0,
    damage: 24, strain: 22, knock: 12, lift: 4, weight: 'medium', windup: 0.06, recovery: 0.3, qi: 12, cooldown: 3.2, riders: [],
    travel: { delivery: 'projectile', body: 'lance', speed: 55, range: 24, radius: 0.6, splash: 0, rangeMul: 1 },
    charge: LUNGE, noun: 'Thrust', travelNoun: 'Lance',
  }),
  bolt: shape('bolt', 'Bolt', 2, 'An orb of Qi on a straight line.', {
    delivery: 'projectile', program: 'none', distance: 0, coneDeg: 0, range: 28, radius: 0.5, falloff: 0, ward: 0,
    damage: 28, strain: 14, knock: 5, lift: 1.5, weight: 'medium', windup: 0.12, recovery: 0.2, qi: 14, cooldown: 1.8, riders: [],
    travel: { delivery: 'projectile', body: 'orb', speed: 34, range: 28, radius: 0.5, splash: 0, rangeMul: 1.25 },
    charge: NO_CHARGE, noun: 'Bolt', travelNoun: 'Bolt',
  }),
  wave: shape('wave', 'Wave', 3, 'A ring on the ground around the caster.', {
    delivery: 'ring', program: 'none', distance: 0, coneDeg: 360, range: 0, radius: 4, falloff: 0.55, ward: 0,
    damage: 40, strain: 24, knock: 10, lift: 6, weight: 'heavy', windup: 0.18, recovery: 0.3, qi: 20, cooldown: 4, riders: [],
    travel: { delivery: 'ring', body: 'crescent', speed: 14, range: 0, radius: 7, splash: 0, rangeMul: 1 },
    charge: { program: 'rise-dive', distance: 0, radiusMul: 1.75 }, noun: 'Wave', travelNoun: 'Front',
  }),
  shield: shape('shield', 'Shield', 2, 'A ward in front of the caster that soaks hits as Strain.', {
    delivery: 'guard', program: 'none', distance: 0, coneDeg: 120, range: 2.5, radius: 0, falloff: 0, ward: 1.2,
    damage: 8, strain: 20, knock: 7, lift: 1.5, weight: 'medium', windup: 0.05, recovery: 0.15, qi: 12, cooldown: 5, riders: [],
    travel: null, charge: NO_CHARGE, noun: 'Guard', travelNoun: 'Guard',
  }),
  step: shape('step', 'Step', 2, 'A blink along the aim that strikes what it passes.', {
    delivery: 'dash', program: 'blink', distance: 5, coneDeg: 0, range: 5, radius: 1.3, falloff: 0, ward: 0,
    damage: 22, strain: 16, knock: 5, lift: 2, weight: 'medium', windup: 0.05, recovery: 0.2, qi: 12, cooldown: 3,
    riders: [{ k: 'stagger', seconds: 0.3 }],
    travel: { delivery: 'dash', body: 'lance', speed: 0, range: 8, radius: 1.3, splash: 0, rangeMul: 1 },
    charge: NO_CHARGE, noun: 'Step', travelNoun: 'Step',
  }),

  // ---------------------------------------------------------------- Motion (up to two)
  forward: rune('forward', 'motion', 'Forward', '', 1, { qi: 1.1, cd: 1.25 },
    'The shape travels: a Slash becomes a flying crescent, a Thrust a lance, a Wave a rolling front.', [{ op: 'travel' }]),
  pierce: rune('pierce', 'motion', 'Pierce', 'Piercing', 1, { qi: 1.15 },
    'Passes through targets, and through a raised block.', [{ op: 'set', path: 'pierce', value: 1 }]),
  split: rune('split', 'motion', 'Split', 'Triple', 2, { qi: 1.3, cd: 1.2 },
    'Two more emissions fanned 18 degrees to each side, each at 55 % damage.', [{ op: 'fan', add: 2, fanDeg: 18, damage: 0.55 }]),
  orbit: rune('orbit', 'motion', 'Orbit', 'Circling', 2, { qi: 1.2, cd: 1.2 },
    'The emission circles the caster (1.5 turns, radius 3) instead of leaving.', [{ op: 'orbit', radius: 3, turns: 1.5 }]),
  charge: rune('charge', 'motion', 'Charge', 'Charged', 2, { qi: 1.25, cd: 1.5 },
    'A longer wind-up and a harder hit; with a ground shape the caster rises and dives.', [
      { op: 'set', path: 'charged', value: 1 },
      { op: 'add', path: 'windupAdd', value: 0.35 },
      { op: 'mul', path: 'damageMul', value: 1.5 },
    ]),

  // ---------------------------------------------------------------- Intent (at most one)
  force: rune('force', 'intent', 'Force', 'Force', 1, { qi: 1.2 },
    'More knock and lift; the only intent that can chip blocks.', [
      { op: 'set', path: 'force', value: 1 },
      { op: 'mul', path: 'knockMul', value: 1.6 },
      { op: 'add', path: 'liftAdd', value: 2 },
    ]),
  lightning: rune('lightning', 'intent', 'Lightning', 'Lightning', 2, { qi: 1.25, cd: 1.25 },
    'Chains to 2 more targets within 5 at half damage; the fastest wind-up.', [
      { op: 'rider', rider: { k: 'chain', n: 2, frac: 0.5, range: 5 } },
      { op: 'mul', path: 'windupMul', value: 0.5 },
    ]),
  wind: rune('wind', 'intent', 'Wind', 'Wind', 1, { qi: 1.1 },
    'Pulls targets toward the strike line; the shape travels 30 % faster.', [
      { op: 'rider', rider: { k: 'pull', v: 7 } },
      { op: 'mul', path: 'speedMul', value: 1.3 },
    ]),
  flame: rune('flame', 'intent', 'Flame', 'Flame', 2, { qi: 1.2 },
    'Burn: 20 % of the hit again over 3 s.', [{ op: 'rider', rider: { k: 'burn', frac: 0.2, seconds: 3 } }]),
  ward: rune('ward', 'intent', 'Ward', 'Warding', 2, { qi: 1.25, cd: 1.1 },
    'The technique also shields the caster: 40 % of its damage as a ward for 2 s.', [{ op: 'rider', rider: { k: 'ward', frac: 0.4, seconds: 2 } }]),

  // ---------------------------------------------------------------- Amplifier (up to two)
  scale: rune('scale', 'amplifier', 'Scale', 'Great', 1, { qi: 1.15 },
    'Size x1.35: cone reach, ring radius, orb radius.', [
      { op: 'mul', path: 'size', value: 1.35 },
      { op: 'mul', path: 'sideSize', value: 1.35 },
    ]),
  speed: rune('speed', 'amplifier', 'Speed', 'Swift', 1, { qi: 1.1, cd: 0.85 },
    'Wind-up and travel time x0.7, cooldown x0.85.', [
      { op: 'mul', path: 'windupMul', value: 0.7 },
      { op: 'mul', path: 'speedMul', value: 1 / 0.7 },
    ]),
  linger: rune('linger', 'amplifier', 'Linger', 'Lingering', 2, { qi: 1.3, cd: 1.2 },
    'The hit volume stays 1.5 s, ticking 3 times at 30 %.', [
      { op: 'rider', rider: { k: 'linger', seconds: 1.5 } },
      { op: 'add', path: 'ticks', value: 3 },
      { op: 'set', path: 'tickEvery', value: 0.5 },
      { op: 'set', path: 'tickPower', value: 0.3 },
      { op: 'add', path: 'wardAdd', value: 1.5 },
    ]),
  overcharge: rune('overcharge', 'amplifier', 'Overcharge', 'Overcharged', 3, { qi: 1.6, cd: 1.1, strain: 12 },
    'Damage x1.5, Qi x1.6, and 12 Strain on the caster.', [
      { op: 'mul', path: 'power', value: 1.5 },
      { op: 'mul', path: 'tickPower', value: 1.5 },
    ]),
};

export const RUNE_LIST: readonly RuneDef[] = RUNE_IDS.map((id) => RUNES[id]);

/** Most runes of a family in one recipe. */
export const FAMILY_LIMIT: Readonly<Record<RuneFamily, number>> = { shape: 1, motion: 2, intent: 1, amplifier: 2 };

export function isRuneId(x: unknown): x is RuneId {
  return typeof x === 'string' && (RUNE_IDS as readonly string[]).includes(x);
}

/** A rune's place in canonical order. */
export function runeRank(id: RuneId): number {
  return RUNE_IDS.indexOf(id);
}
