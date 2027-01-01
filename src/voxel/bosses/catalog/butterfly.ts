/** The Monarch Spirit Butterfly: last body of the tree boss, always airborne. */
import { CELL, type Sculpt, type Tone } from '../../entities/schema';
import * as P from '../palette';
import { TAU, keys, lerp, loop, type ButterflyState, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, both, loft, mod, pairs, sheet, stroke } from '../shapes';

const DEG = Math.PI / 180;

/** Outline of a wing: distance from the hinge (cells) by angle (degrees from straight out, towards the edge it grows to). */
type Outline = readonly (readonly [number, number])[];
const UPPER: Outline = [[-26, 30], [-14, 43], [0, 48], [18, 52], [34, 56], [46, 55], [56, 44], [66, 24], [76, 8]];
const LOWER: Outline = [[-22, 22], [-5, 30], [15, 34], [34, 35], [50, 38], [62, 44], [70, 36], [84, 27], [98, 16], [110, 6]];
const edge = (o: Outline, deg: number): number => {
  const i = o.findIndex(([a]) => deg <= a);
  if (i <= 0) return deg === o[0][0] ? o[0][1] : 0;
  const k = (deg - o[i - 1][0]) / (o[i][0] - o[i - 1][0]);
  return lerp(o[i - 1][1], o[i][1], k * k * (3 - 2 * k));
};

/** Stained-glass wing pattern: veined panes, filigree arcs, an eye, and a beaded dark margin. */
function pattern(o: Outline, r: number, deg: number, eye: readonly [number, number], panes: number, base: readonly Tone[]): Tone | null {
  const R = edge(o, deg), k = r / R;
  if (R === 0 || k > 1) return null;
  const q = (deg - o[0][0]) / (o[o.length - 1][0] - o[0][0]), pane = mod(q * panes, 1), offVein = Math.min(pane, 1 - pane);
  const veinCells = (offVein / panes) * (o[o.length - 1][0] - o[0][0]) * DEG * r, bow = 0.07 * Math.sin(Math.PI * pane);
  if (R - r < 1.3) return P.FILIGREE;
  if (k > 0.84) return k > 0.885 && k < 0.945 && pane > 0.3 && pane < 0.7 ? P.FILIGREE_JADE : P.WING_INK;
  const ex = r * Math.cos(deg * DEG) - eye[0] * Math.cos(eye[1] * DEG), ez = r * Math.sin(deg * DEG) - eye[0] * Math.sin(eye[1] * DEG), d = Math.hypot(ex, ez);
  if (d < 6.2) return d < 1.8 ? P.CRACK : d < 3.3 ? P.FILIGREE_RED : d < 4.9 ? P.WING_INK : P.FILIGREE;
  if (veinCells < 0.75 && k > 0.16) return P.WING_INK;
  // Arcs of filigree bow outwards between the veins.
  const arc = k - bow;
  if (Math.abs(arc - 0.66) * R < 0.75) return P.FILIGREE;
  if (Math.abs(arc - 0.38) * R < 0.7) return P.FILIGREE_RED;
  return arc > 0.66 ? base[0] : arc > 0.52 ? base[1] : arc > 0.38 ? base[2] : arc > 0.2 ? base[3] : base[4];
}

/** Part of a wing between two x columns, relative to x0. `ahead` = 1 when the outline's angles open towards -z. */
const pane = (o: Outline, ahead: 1 | -1, eye: readonly [number, number], panes: number, base: readonly Tone[], x0: number, x1: number) => (s: Sculpt): void => {
  sheet(s, 0, x1 - x0, -56, 55, (i, z) => {
    const x = i + x0 + 0.5, f = -ahead * (z + 0.5);
    return pattern(o, Math.hypot(x, f), Math.atan2(f, x) / DEG, eye, panes, base);
  });
};
const UP_BASE = [P.WING_JADE, P.WING_JADE, P.WING_TEAL, P.WING_RED, P.WING_WINE] as const;
const LOW_BASE = [P.WING_RED, P.WING_RED, P.WING_WINE, P.WING_JADE, P.WING_TEAL] as const;
const SPLIT = 27;

/** A rounded rod on the leading edge, so the wing reads as built rather than cut from paper. */
const spar = (len: number, deg: number) => (s: Sculpt): void => {
  stroke(s, [[0, 0, 0], [Math.cos(deg * DEG) * len, 0, -Math.sin(deg * DEG) * len]], (k) => 3.4 - 2 * k, (k) => (mod(Math.floor(k * 12), 4) === 3 ? P.GOLD_LIGHT : P.WING_INK));
};

const bones: BossBone[] = [
  { id: 'body', at: [0, 0, 0] },
  { id: 'thorax', parent: 'body', at: [0, 0, 0], sculpt: (s) => {
    loft(s, -7, 7, (z) => ({ w: 4.6 - (z / 7) ** 2 * 1.2, y: 0, h: 4.8 - (z / 7) ** 2 * 1.2 }), (x, y, z) => (y < -2 ? P.JADE_DARK : Math.abs(x + 0.5) < 1 ? P.GOLD_LIGHT : mod(z, 4) === 0 ? P.GOLD : P.JADE));
    // A ruff of pale fur behind the head, gold pauldrons at the wing roots.
    loft(s, -9, -5, (z) => ({ w: 6.2 - Math.abs(z + 7) * 0.9, y: 0, h: 6 - Math.abs(z + 7) * 0.9 }), (x, y) => (mod(x + y, 3) === 0 ? P.SILK_SHADE : P.SILK));
    s.pair(3, 5, 2, 4, -4, 4, P.GOLD).pair(4, 5, 5, 5, -3, 3, P.GOLD_LIGHT);
  } },
  { id: 'core', parent: 'thorax', at: [0, -0.24, -0.18], scale: [0.95, 1, 1], pulse: true, sculpt: (s) => { blob(s, 0, -1, 0, 3, 2.6, 3.4, (x, y) => (y < -2 ? P.CRACK : P.FILIGREE)); } },
  { id: 'head', parent: 'thorax', at: [0, 0.06, -0.56], scale: [0.96, 0.96, 1], sculpt: (s) => {
    loft(s, -7, 1, (z) => ({ w: 3.8 - (z < -4 ? (-4 - z) * 0.5 : 0), y: 0, h: 3.9 - (z < -4 ? (-4 - z) * 0.5 : 0) }), (_x, y) => (y < -1 ? P.SILK : P.JADE_DARK));
    s.pair(2, 4, -1, 2, -6, -3, P.FILIGREE_RED).pair(4, 4, 1, 1, -5, -5, P.CRACK).c(2, 2, 4, -6, -4, P.GOLD_LIGHT).c(2, -3, -2, -8, -7, P.GOLD);
    // Horns: a slender pair rising into a crescent.
    for (const k of [1, -1]) stroke(s, [[k * 2 - (k < 0 ? 0 : 1), 3, -3], [k * 5, 8, -4], [k * 6, 13, -2], [k * 4, 17, 0]], (f) => 2.6 - 1.8 * f, (f) => (f < 0.5 ? P.GOLD : f < 0.8 ? P.GOLD_LIGHT : P.HORN));
  } },
  ...[0, 1, 2].map((i): BossBone => ({
    id: `tail${i + 1}`, parent: i ? `tail${i}` : 'thorax', at: [0, i ? 0 : -0.02, 0.4], scale: [[0.96, 0.96, 1], [0.94, 0.94, 1], [0.97, 0.97, 1]][i] as [number, number, number], sculpt: (s) => {
      const w = [4, 3.4, 2.6][i];
      loft(s, -1, i === 2 ? 9 : 7, (z) => ({ w: i === 2 && z > 4 ? w - (z - 4) * 0.42 : w + (mod(z, 3) === 2 ? 0.5 : 0), y: 0, h: i === 2 && z > 4 ? w - (z - 4) * 0.42 : w + (mod(z, 3) === 2 ? 0.5 : 0) }), (x, y, z) => (mod(z, 3) === 2 ? P.GOLD : y < -1 ? P.SILK_SHADE : Math.abs(x + 0.5) < 1 ? P.FILIGREE_JADE : P.JADE_DARK));
    },
  })),
  ...both({ id: 'legs', parent: 'thorax', at: [0.12, -0.26, 0], rest: [0, 0, 0.15], sculpt: (s) => {
    for (const z of [-5, -1, 3]) stroke(s, [[0, 0, z], [3, -4, z - 1], [2, -8, z + 2], [2, -10, z + 4]], () => 1, (k) => (k < 0.8 ? P.WING_INK : P.GOLD));
  } }),

  ...pairs([
    { id: 'wingUp', parent: 'thorax', at: [0.26, 0.2, -0.16], pulse: true, sculpt: (s) => { pane(UPPER, 1, [31, 30], 7, UP_BASE, 0, SPLIT)(s); spar(32, 52)(s); } },
    { id: 'tipUp', parent: 'wingUp*', at: [SPLIT * CELL, 0, 0], pulse: true, sculpt: (s) => { pane(UPPER, 1, [31, 30], 7, UP_BASE, SPLIT, 56)(s); } },
    { id: 'wingLow', parent: 'thorax', at: [0.24, 0.12, 0.16], pulse: true, sculpt: pane(LOWER, -1, [21, 32], 6, LOW_BASE, 0, 40) },
    // Streamers trail from the hindwings.
    ...[0, 1, 2].map((i): BossBone => ({ id: `stream${i + 1}`, parent: i ? `stream${i}*` : 'wingLow*', at: i ? [0, 0, 0.68] : [1.28, 0, 2.3], rest: i ? undefined : [0, 0.25, 0], scale: i === 1 ? [0.96, 1, 1] : undefined,
      sculpt: (s) => { sheet(s, -2, 1, 0, 11, (x, z) => (i === 2 && z > 7 && (x === -2 || x === 1) ? null : x === -2 || x === 1 ? (i === 2 ? P.FILIGREE_RED : P.FILIGREE) : i === 2 ? P.FILIGREE_RED : P.WING_RED)); } })),
    // Antennae: ribbons of spirit light.
    ...[0, 1, 2, 3, 4].map((i): BossBone => ({ id: `ribbon${i + 1}`, parent: i ? `ribbon${i}*` : 'head', at: i ? [0, 0, 0.56] : [0.1, 0.22, -0.28], rest: i ? undefined : [-0.9, 0.5, 0],
      sculpt: (s) => {
        if (i === 4) blob(s, 0, 0, 5, 2.2, 2.2, 5, (_x, _y, z) => (z > 5 ? P.FILIGREE : P.SAC_CORE));
        else s.box(-1, 0, 0, 0, 0, 9, i % 2 ? P.FILIGREE : P.FILIGREE_JADE);
      } })),
  ]),
];

const BEAT = 1.25, GUST = 2.2, ALT = 3.9;

/** Roll of both wing pairs: the hindwings follow the forewings, and the tips trail the stroke. */
function flap(p: PoseBuffer, up: number, low: number, tip: number, sweep = 0): void {
  p.turnPair('wingUp', 0, -sweep, up);
  p.turnPair('tipUp', 0, 0, tip);
  p.turnPair('wingLow', 0, -sweep * 0.35, low);
}

function animate(p: PoseBuffer, { t, state }: PoseMoment): void {
  const s = state as ButterflyState, a = (t / BEAT) * TAU, rush = s === 'dive' ? 1 : 0;
  for (let i = 1; i <= 5; i++) p.turnPair(`ribbon${i}`, (i === 1 ? -0.1 + rush * 0.55 : 0.2 - 0.14 * rush) + 0.14 * Math.sin(t * 2.2 - i * 0.8), (i === 1 ? 0 : 0.06) + 0.1 * Math.sin(t * 1.6 - i * 0.7));
  for (let i = 1; i <= 3; i++) p.turnPair(`stream${i}`, 0.18 * Math.sin(t * 3 - i * 0.9), 0.08 * Math.sin(t * 2.1 - i));
  p.glow = 1 + 0.2 * Math.sin(t * 2.6);

  if (s === 'air_hover') {
    const beat = Math.sin(a);
    p.shift('body', 0, ALT - 0.13 * Math.sin(a - 0.4), 0);
    p.turn('body', 0.85 + 0.05 * Math.sin(a - 0.6), 0, 0.03 * Math.sin(t * 0.9));
    flap(p, 0.34 + 0.6 * beat, 0.24 + 0.5 * Math.sin(a - 0.5), 0.26 * Math.sin(a - 0.9));
    for (let i = 1; i <= 3; i++) p.turn(`tail${i}`, 0.1 + 0.05 * Math.sin(a - i * 0.6));
    p.turn('head', -0.5);
  } else if (s === 'wing_gust') {
    // Wings drawn together behind, then thrown forward in one clap of wind.
    const u = loop(t, GUST), draw = keys(u, [[0, 0], [0.38, 1], [0.48, 1], [0.58, -0.75], [0.72, -0.65], [1, 0]]), push = Math.max(0, -draw);
    p.shift('body', 0, ALT + 0.3 + 0.25 * Math.max(0, draw), 0.35 * push);
    p.turn('body', 1.05 + 0.18 * Math.max(0, draw) - 0.15 * push);
    flap(p, 0.25 + 1.0 * draw + 0.05 * Math.sin(t * 17) * draw, 0.2 + 0.85 * draw, -0.3 * keys(u, [[0, 0], [0.3, 0.5], [0.48, 0], [0.54, 1.3], [0.66, -0.4], [1, 0]]));
    for (let i = 1; i <= 3; i++) p.turn(`tail${i}`, 0.1 + 0.16 * push);
    p.turn('head', -0.7);
    p.glow = 1 + 0.45 * keys(u, [[0, 0], [0.45, 1], [0.6, 1], [1, 0]]);
  } else {
    p.shift('body', 0, ALT + 0.04 * Math.sin(t * 6), 0);
    p.turn('body', -0.5, 0, 0.14 * Math.sin(t * 1.8));
    flap(p, 0.62 + 0.07 * Math.sin(t * 11), 0.5 + 0.07 * Math.sin(t * 11 - 0.7), 0.16, 0.5);
    for (let i = 1; i <= 3; i++) p.turn(`tail${i}`, -0.03);
    p.turn('head', 0.15);
    p.turnPair('legs', -0.5);
  }
}

export const butterfly = defineBoss({
  id: 'monarch_spirit_butterfly',
  name: 'Monarch Spirit Butterfly',
  bones,
  speed: 5,
  states: { air_hover: { phase: 3, period: 0 }, wing_gust: { phase: 3, period: GUST, strikeAt: GUST * 0.56 }, dive: { phase: 3, period: 0 } },
  sockets: [
    { id: 'core', bone: 'core', at: [0, -0.08, 0] },
    { id: 'eyeL', bone: 'tipUpL', at: [-0.02, 0, -0.97] },
    { id: 'eyeR', bone: 'tipUpR', at: [0.02, 0, -0.97] },
    { id: 'mouth', bone: 'head', at: [0, -0.12, -0.5] },
    { id: 'dustL', bone: 'wingLowL', at: [-1.3, 0, 1.6] },
    { id: 'dustR', bone: 'wingLowR', at: [1.3, 0, 1.6] },
  ],
  weakPoints: [{ socket: 'core', radius: 0.5 }],
  hitBoxes: [
    { id: 'thorax', bone: 'thorax' }, { id: 'head', bone: 'head', at: [0, 0.05, -0.2], size: [0.6, 0.65, 0.6] }, ...[1, 2, 3].map((i) => ({ id: `tail${i}`, bone: `tail${i}` })),
    ...['L', 'R'].flatMap((k) => ['wingUp', 'tipUp', 'wingLow'].map((w) => ({ id: w + k, bone: w + k }))),
  ],
  lights: [{ socket: 'core', color: 0xffc640, intensity: 5, distance: 9 }],
  budget: 16000,
  animate,
});
