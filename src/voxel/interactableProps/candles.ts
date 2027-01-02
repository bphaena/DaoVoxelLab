/**
 * Candles that burn down. Four stages: 'tall', 'half' and 'stub' burn; 'unlit' is the cold puddle of
 * wax that is left, waiting for somebody to put in new candles.
 *
 * Each stage has its own wax (the candles of one candelabrum never burn quite evenly); the flames
 * are two hinged bones each and ride down with it.
 */
import { CELL, type BoneDef, type Paint, type Sculpt, type Tone } from '../entities/schema';
import * as P from './palette';
import { FURNITURE, TAU, cells, clamp01, wave, type AddPose, type FixtureDef } from './schema';

export const BURN_STAGES = ['tall', 'half', 'stub', 'unlit'] as const;
export type BurnStage = (typeof BURN_STAGES)[number];

export interface CandleState {
  burn: BurnStage;
  /** Offsets the flicker so a row of candles does not dance in step. */
  seed?: number;
}

/** The stage for a share of wax left: 1 = just refilled, 0 = burnt out. */
export const burnStage = (wax: number): BurnStage => (wax <= 0 ? 'unlit' : wax <= 0.25 ? 'stub' : wax <= 0.6 ? 'half' : 'tall');

interface Candle {
  /** Centre of the wick, in cells from the fixture's origin. */
  x: number;
  z: number;
  /** Cell row the wax stands on. */
  y: number;
  /** Wax height in cells per stage. */
  wax: Readonly<Record<BurnStage, number>>;
}

interface Wax {
  main: number;
  shade: number;
  run: number;
  melt: Tone;
  /** Lit rows under the melt, brightest first. */
  warm: readonly Tone[];
}
const IVORY: Wax = { main: P.WAX, shade: P.WAX_SHADE, run: P.WAX_RUN, melt: P.MELT, warm: P.WARM };
const RED: Wax = { main: P.RED_WAX, shade: P.RED_WAX_SHADE, run: P.RED_WAX_RUN, melt: P.RED_MELT, warm: P.RED_WARM };

/** A run of wax down the side, lit through like the wax behind it. `top` is the candle's top row. */
const runAt = (w: Wax, top: number) => (_x: number, y: number): Tone => w.warm[top - y - 1] ?? w.run;
/** Wax colour `down` rows below the burning top. */
const waxAt = (w: Wax, down: number, foot: boolean): Tone => (down === 0 ? w.melt : w.warm[down - 1] ?? (foot ? w.shade : w.main));

type Shape = (s: Sculpt, c: Candle, stage: BurnStage) => void;

const TILT = 0.1;
const FLAME_BOB = 0.012;

/** Flame bones: a body, and a tip hinged on top of it that leans further. */
function flameBones(candles: readonly Candle[], size: number): BoneDef[] {
  return candles.flatMap((c, i): BoneDef[] => [
    {
      id: `flame${i}`, at: cells(c.x, c.y + c.wax.tall, c.z), odd: 'xz', scale: [size, size, size],
      sculpt: (s) => { s.box(0, 0, 0, 0, 0, 0, P.FLAME_ROOT).box(-1, 1, 1, 2, 0, 0, P.FLAME).box(0, 0, 1, 2, -1, 1, P.FLAME); },
    },
    { id: `tip${i}`, parent: `flame${i}`, at: [0, 3 * CELL * size, 0], odd: 'xz', scale: [size, size, size], sculpt: (s) => { s.box(0, 0, 0, 1, 0, 0, P.FLAME_TIP); } },
  ]);
}

interface FixtureParts {
  id: string;
  name: string;
  mount?: 'wall';
  body: BoneDef;
  /** Lattice of the wax bones. */
  odd: string;
  candles: readonly Candle[];
  shape: Shape;
  /** Scale of the flames. */
  flame: number;
  /** Shown only while burning. */
  lit?: BoneDef;
  light: { intensity: number; distance: number };
  budget: number;
  glowBudget: number;
}

function candleFixture(p: FixtureParts): FixtureDef<CandleState> {
  const drop = (c: Candle, burn: BurnStage): number => (c.wax[burn] - c.wax.tall) * CELL;
  const centre = (k: 'x' | 'z'): number => p.candles.reduce((n, c) => n + c[k], 0) / p.candles.length;
  const top = Math.max(...p.candles.map((c) => c.y + c.wax.tall));
  return {
    ...FURNITURE,
    id: p.id, name: p.name, mount: p.mount ?? 'floor',
    looks: BURN_STAGES.map((burn) => ({ burn })),
    bones: [
      p.body,
      ...BURN_STAGES.map((stage): BoneDef => ({ id: `wax_${stage}`, at: [0, 0, 0], odd: p.odd, sculpt: (s) => { for (const c of p.candles) p.shape(s, c, stage); } })),
      ...(p.lit ? [p.lit] : []),
      ...flameBones(p.candles, p.flame),
    ],
    sockets: [{ id: 'light', at: cells(centre('x'), top + 2, centre('z')) }],
    lights: [{ socket: 'light', color: 0xffb066, ...p.light }],
    budget: p.budget, glowBudget: p.glowBudget,
    shows(bone, { burn }) {
      if (bone.startsWith('wax_')) return bone === `wax_${burn}`;
      return bone === p.body.id || burn !== 'unlit';
    },
    animate(t, { burn, seed = 0 }, add: AddPose) {
      if (burn === 'unlit') return;
      p.candles.forEach((c, i) => {
        // Slow lean shared by the whole fixture (a draught), a quicker one of each flame's own.
        const own = i * 2.1 + seed * 1.7, draught = wave(t, 0.23, seed);
        const lean = TILT * (0.45 * draught + 0.4 * wave(t, 0.9, own) + 0.15 * wave(t, 2.7, own * 1.9));
        const nod = TILT * (0.6 * wave(t, 0.7, own + 1) + 0.25 * wave(t, 2.2, own));
        add(`flame${i}`, [nod, 0, lean], [0, drop(c, burn) + FLAME_BOB * (0.5 + 0.5 * wave(t, 1.6, own)), 0]);
        add(`tip${i}`, [nod * 1.4, 0, lean * 1.8], [0, FLAME_BOB * wave(t, 3.1, own + 0.5), 0]);
      });
    },
    light: (t, { burn, seed = 0 }) => (burn === 'unlit' ? 0 : clamp01((burn === 'stub' ? 0.7 : 0.94) + 0.04 * wave(t, 1.6, seed) + 0.02 * wave(t, 3.7, seed + 1))),
  };
}

// ============================================================================ brass_candelabra

/** Cell `r` out from the stem along arm 0..3, `w` = -1 | 0 across it. */
const along = (arm: number, r: number, w: number): [number, number] => (arm === 0 ? [r, w] : arm === 1 ? [w, r] : arm === 2 ? [-1 - r, w] : [w, -1 - r]);

const SLIM = { tall: 6, half: 4, stub: 2, unlit: 1 } as const;
const slim = (by: number): Candle['wax'] => ({ tall: SLIM.tall - (by > 0 ? 1 : 0), half: SLIM.half - (by > 1 ? 1 : 0), stub: SLIM.stub, unlit: SLIM.unlit });
const ARM = 6;

/** A taper two cells thick with a run of wax down one side. */
const taper: Shape = (s, c, stage) => {
  const h = c.wax[stage], x = c.x, z = c.z, side = (Math.abs(x) + z) % 4 === 0 ? 1 : -2;
  const w = IVORY;
  if (stage === 'unlit') {
    s.box(x - 1, x, c.y, c.y, z - 1, z, w.shade).set(x - 1, c.y + 1, z, P.CHAR);
    s.set(x + side, c.y, z, w.main).set(x, c.y, z + 1, w.shade);
    return;
  }
  s.box(x - 1, x, c.y, c.y + h - 1, z - 1, z, (_x, y) => waxAt(w, c.y + h - 1 - y, y === c.y));
  const run = runAt(w, c.y + h - 1);
  s.box(x + side, x + side, c.y + Math.max(0, h - 4), c.y + h - 2, z, z, run);
  if (stage !== 'tall') s.set(x, c.y, z + 1, run).set(x - 1, c.y, z - 2, run);
};

export const brassCandelabra = candleFixture({
  id: 'brass_candelabra',
  name: 'Brass Candelabra',
  odd: '', flame: 0.76, shape: taper,
  candles: [
    { x: 0, z: 0, y: 10, wax: slim(0) },
    { x: ARM, z: 0, y: 8, wax: slim(1) },
    { x: 0, z: ARM, y: 8, wax: slim(0) },
    { x: -ARM, z: 0, y: 8, wax: slim(2) },
    { x: 0, z: -ARM, y: 8, wax: slim(0) },
  ],
  light: { intensity: 5, distance: 9 },
  budget: 1900, glowBudget: 1.6,
  body: {
    id: 'body', at: [0, 0, 0], fade: 0.82,
    sculpt(s) {
      // Stepped foot, lotus knop, baluster stem.
      s.disc('y', 0, 0, 10, P.BRASS_DARK).disc('y', 1, 1, 8, (x, _y, z) => ((x + z) & 1 ? P.BRASS : P.BRASS_LIGHT)).disc('y', 2, 2, 4, P.BRASS);
      s.c(2, 3, 9, -1, 0, P.BRASS).disc('y', 4, 4, 4, P.BRASS_LIGHT).disc('y', 7, 7, 4, P.GOLD);
      for (let arm = 0; arm < 4; arm++) for (const w of [-1, 0]) {
        const at = (r: number, y: number, tone: number): void => { const [x, z] = along(arm, r, w); s.set(x, y, z, tone); };
        // The arm leaves the knop, dips and sweeps up into its cup.
        at(2, 6, P.BRASS); at(3, 5, P.BRASS); at(3, 6, P.BRASS_LIGHT); at(4, 5, P.BRASS); at(5, 5, P.BRASS_LIGHT); at(6, 5, P.BRASS); at(5, 6, P.BRASS); at(6, 6, P.BRASS);
        // A curl under the elbow.
        at(4, 4, P.BRASS_DARK);
      }
      // Drip pans: a dark bowl with a bright lip.
      const pan = (cx: number, y: number, cz: number): void => { s.disc('y', y, y, 6, (x, _y, z) => (Math.max(Math.abs(x + 0.5 - cx), Math.abs(z + 0.5 - cz)) > 2 ? P.GOLD : P.BRASS), 0, cx, cz); };
      pan(0, 9, 0);
      for (const [x, z] of [[ARM, 0], [0, ARM], [-ARM, 0], [0, -ARM]]) pan(x, 7, z);
    },
  },
});

// ============================================================================ wall_candle_sconce

/** Cell centre of the candle, out from the wall (the z axis is even there, x is odd). */
const OUT = -5;
/** A plump candle, three cells across with its corners off. */
const plump = (w: Wax): Shape => (s, c, stage) => {
  const h = c.wax[stage], z = Math.floor(c.z), y0 = c.y;
  const ring = (y: number, paint: Paint): void => { s.box(-1, 1, y, y, z, z, paint).box(0, 0, y, y, z - 1, z + 1, paint); };
  for (let y = y0; y < y0 + h; y++) ring(y, stage === 'unlit' ? w.shade : waxAt(w, y0 + h - 1 - y, y === y0));
  if (stage === 'unlit') { s.set(0, y0 + h, z, P.CHAR).set(-1, y0, z + 1, w.main).set(1, y0, z - 1, w.shade); return; }
  // Runs of wax in the corners.
  const run = runAt(w, y0 + h - 1);
  s.box(1, 1, y0 + Math.max(0, h - 5), y0 + h - 2, z - 1, z - 1, run).box(-1, -1, y0 + Math.max(0, h - 3), y0 + h - 2, z + 1, z + 1, run);
  if (stage !== 'tall') s.set(-1, y0, z - 1, run);
};

export const wallCandleSconce = candleFixture({
  id: 'wall_candle_sconce',
  name: 'Wall Candle Sconce',
  mount: 'wall', odd: 'x', flame: 1, shape: plump(IVORY),
  candles: [{ x: 0, z: OUT + 0.5, y: 5, wax: { tall: 6, half: 4, stub: 2, unlit: 1 } }],
  light: { intensity: 3.6, distance: 8 },
  budget: 900, glowBudget: 0.6,
  lit: { id: 'sheen', at: [0, 0, 0], odd: 'x', sculpt: (s) => { s.disc('z', -2, -2, 5, P.SHEEN, 0, 0, 12.5); } },
  body: {
    id: 'body', at: [0, 0, 0], odd: 'x', fade: 0.9,
    sculpt(s) {
      // Lacquered back board with a cloud-shaped head and foot.
      s.c(7, 2, 16, -1, -1, P.VERMILION).c(5, 1, 17, -1, -1, P.VERMILION).c(3, 0, 18, -1, -1, P.VERMILION).pair(4, 4, 12, 15, -1, -1, P.VERMILION).pair(4, 4, 3, 5, -1, -1, P.VERMILION);
      s.tint(-3, 3, 16, 16, -1, -1, P.VERMILION_DARK).tint(-4, 4, 3, 3, -1, -1, P.VERMILION_DARK);
      s.set(0, 18, -1, P.GOLD).set(0, 0, -1, P.GOLD).pair(4, 4, 15, 15, -1, -1, P.GOLD).pair(4, 4, 3, 3, -1, -1, P.GOLD);
      // Polished reflector behind the flame.
      s.disc('z', -2, -2, 7, P.BRASS, 0, 0, 12.5).disc('z', -2, -2, 7, P.GOLD, 5.4, 0, 12.5);
      // Bracket: rooted in a boss, sweeping down and out to the cup.
      s.c(3, 3, 5, -2, -2, P.BRASS).c(1, 3, 3, -4, -3, P.BRASS).c(1, 2, 2, -5, -3, P.BRASS_DARK).c(1, 2, 3, -5, -5, P.BRASS).set(0, 1, -4, P.BRASS_DARK);
      s.disc('y', 4, 4, 5, (x, _y, z) => (Math.abs(x) === 2 || Math.abs(z - OUT) === 2 ? P.GOLD : P.BRASS), 0, 0, OUT + 0.5);
      // Little tassel under the cup.
      s.box(0, 0, 0, 1, OUT, OUT, P.CRIMSON);
    },
  },
});

// ============================================================================ pillar_wax_candle

const pillar: Shape = (s, c, stage) => {
  const h = c.wax[stage], y0 = c.y, top = y0 + h - 1, w = RED;
  s.disc('y', y0, top, 5, (_x, y) => (stage === 'unlit' || top - y > 4 ? (y === y0 ? w.shade : w.main) : y === top ? w.warm[0] : waxAt(w, top - y, false)));
  if (stage === 'unlit') {
    // A cold puddle with the wick's end in it.
    s.disc('y', y0, y0, 7, (x, _y, z) => ((x + z) & 1 ? w.main : w.shade)).set(0, y0 + h, 0, P.CHAR).set(1, y0 + h, 0, P.CHAR);
    return;
  }
  // The flame has eaten a glowing hollow into the top; the rim stands a cell proud, broken in front.
  s.disc('y', top, top, 3, w.melt);
  s.erase(-1, 0, top, top, -2, -2).tint(-1, 0, top - 1, top - 1, -2, -2, w.melt);
  const runs: readonly [number, number, number][] = [[-1, -3, 3], [0, -3, 2], [3, 1, 5], [-3, 0, 3], [1, 3, 4]];
  const run = runAt(w, top);
  for (const [x, z, n] of runs) s.box(x, x, Math.max(y0, top - n), top - 1, z, z, run);
  if (stage !== 'tall') s.set(2, y0, -2, run).set(-2, y0, 2, run).set(3, y0, 0, run).set(-3, y0, 1, run);
  // A band of gold paper round the foot, as long as there is wax to carry it.
  if (h >= 6) s.disc('y', y0 + 1, y0 + 2, 5, (x, y, z) => (y === y0 + 2 || (x + z) % 2 === 0 ? P.GOLD : P.BRASS));
};

export const pillarWaxCandle = candleFixture({
  id: 'pillar_wax_candle',
  name: 'Pillar Wax Candle',
  odd: 'xz', flame: 1, shape: pillar,
  candles: [{ x: 0, z: 0, y: 2, wax: { tall: 9, half: 6, stub: 3, unlit: 1 } }],
  light: { intensity: 3.6, distance: 8 },
  budget: 900, glowBudget: 0.6,
  body: {
    id: 'body', at: [0, 0, 0], odd: 'xz',
    sculpt(s) {
      // Bronze dish on a low foot, with a finger ring.
      s.disc('y', 0, 0, 7, P.BRASS_DARK).disc('y', 1, 1, 11, P.BRASS).disc('y', 2, 2, 11, P.BRASS_LIGHT, 9);
      s.box(6, 7, 1, 1, -1, -1, P.BRASS).box(6, 7, 1, 1, 1, 1, P.BRASS).box(8, 8, 1, 1, -1, 1, P.BRASS_LIGHT);
    },
  },
});

export const CANDLES = [brassCandelabra, wallCandleSconce, pillarWaxCandle] as const;
