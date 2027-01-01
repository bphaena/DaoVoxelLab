/** The Bomber Wasp: guards the cocoon in phase 2 and carries a live charge in its abdomen. */
import type { Sculpt } from '../../entities/schema';
import * as P from '../palette';
import { TAU, clamp01, loop, type PoseBuffer, type WaspState } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, both, loft, mod, sheet, stroke } from '../shapes';

/** See-through wing: a dark leading vein and a lattice over clear film. */
const wing = (len: number, deep: number) => (s: Sculpt): void => {
  sheet(s, 0, len, -1, deep, (x, z) => {
    const k = x / len, back = deep * Math.sin(Math.PI * (0.16 + 0.72 * k)) ** 0.8;
    if (z > back) return null;
    return z <= -1 || (x + z * 2) % 6 === 0 || z > back - 1 ? P.WASP_VEIN : P.WASP_WING;
  });
};

const bones: BossBone[] = [
  { id: 'body', at: [0, 1.15, 0] },
  { id: 'thorax', parent: 'body', at: [0, 0, 0], sculpt: (s) => {
    loft(s, -3, 2, (z) => { const w = z === -3 || z === 2 ? 2.2 : 3; return { w, y: 0, h: w }; }, (x, y, z) => (y > 1 && Math.abs(x + 0.5) < 1 ? P.WASP_LIGHT : z === -1 || z === 2 ? P.WASP : P.WASP_DARK));
    // The wasp waist.
    s.c(2, -1, 0, 3, 4, P.WASP_DARK);
  } },
  { id: 'head', parent: 'thorax', at: [0, 0.02, -0.19], sculpt: (s) => {
    s.rc(6, -2, 1, -3, -1, 1, P.WASP, 'z').c(4, -2, 1, -4, 0, P.WASP).c(4, 2, 2, -3, -1, P.WASP_DARK);
    s.pair(2, 2, -1, 1, -4, -2, P.VOLATILE_DEEP).pair(3, 3, 0, 1, -3, -2, P.VOLATILE_DEEP).pair(3, 3, 1, 1, -3, -3, P.VOLATILE_CORE);
    s.c(2, 0, 1, -5, -5, P.WASP_LIGHT).pair(0, 1, -3, -3, -4, -3, P.WASP_DARK).pair(0, 0, -4, -3, -5, -5, P.WASP_DARK);
  } },
  ...both({ id: 'feeler', parent: 'head', at: [0.06, 0.16, -0.19], rest: [0.4, -0.45, 0], scale: [0.6, 0.6, 1], sculpt: (s) => { s.box(0, 0, 0, 0, -3, 0, P.WASP_DARK).box(0, 0, -1, 0, -5, -4, P.WASP); } }),
  // The charge: glowing amber ribs between dark hoops, drawn out to a sting.
  { id: 'abdomen', parent: 'thorax', at: [0, -0.01, 0.26], rest: [0.28, 0, 0], pulse: true, sculpt: (s) => {
    loft(s, 0, 9, (z) => { const w = [1.6, 2.7, 3.3, 3.3, 3.6, 3.3, 3.1, 2.6, 2.1, 1.3][z]; return { w, y: 0, h: w }; },
      (x, y, z) => (mod(z, 3) === 0 ? P.WASP_DARK : y > 1 && Math.abs(x + 0.5) < 1 ? P.WASP : y < -1 && z < 6 ? P.VOLATILE_CORE : z > 6 ? P.VOLATILE_DEEP : P.VOLATILE));
    s.c(2, -1, -1, 10, 11, P.WASP_LIGHT);
  } },
  ...both({ id: 'wingFore', parent: 'thorax', at: [0.08, 0.19, -0.06], rest: [0, -0.3, 0], veil: 0.55, sculpt: wing(12, 4) }),
  ...both({ id: 'wingHind', parent: 'thorax', at: [0.08, 0.16, 0.08], rest: [0, -0.75, 0], veil: 0.55, sculpt: wing(8, 3) }),
  ...[-2, 0, 2].flatMap((z, i) => both({ id: `leg${i + 1}`, parent: 'thorax', at: [0.1, -0.14, z / 16], scale: [0.8, 1, 0.8], sculpt: (s) => {
    stroke(s, [[0, 0, 0], [2, -1, i - 1], [3, -4, i], [2, -6, i + 1]], () => 1, (k) => (k > 0.35 && k < 0.6 ? P.WASP : P.WASP_DARK));
  } })),
];

/** Seconds from arming to detonation. */
const FUSE = 2.4;

function animate(p: PoseBuffer, { t, state }: PoseMoment): void {
  const armed = (state as WaspState) === 'armed', u = armed ? loop(t, FUSE) : 0;
  const stroke1 = Math.sin(t * TAU * 22), stroke2 = Math.sin(t * TAU * 22 - 0.7);
  p.turnPair('wingFore', 0, 0, 0.3 + 0.62 * stroke1);
  p.turnPair('wingHind', 0, 0, 0.22 + 0.55 * stroke2);
  p.turnPair('feeler', 0.1 * Math.sin(t * 5), 0.1 * Math.sin(t * 4));
  if (armed) {
    // The pulse climbs from 2 to 12 beats a second as the fuse runs down.
    const beat = 0.5 - 0.5 * Math.cos(TAU * (2 * u + 5 * u * u) * FUSE);
    p.glow = 0.8 + 0.3 * u + (0.5 + 0.5 * u) * beat;
    p.stretch('abdomen', 1 + 0.14 * u + 0.1 * beat);
    p.shift('body', 0.02 * u * Math.sin(t * 61), 0.02 * u * Math.sin(t * 53), 0);
    // Curls up to lead with the stinger.
    p.turn('body', 0.35 * clamp01(u * 4));
    p.turn('abdomen', 0.55 * clamp01(u * 4));
    p.turn('head', -0.3 * clamp01(u * 4));
    for (let i = 1; i <= 3; i++) p.turnPair(`leg${i}`, 0.3, 0, 0.35 * u);
  } else {
    p.glow = 0.75 + 0.15 * Math.sin(t * TAU * 0.9);
    p.stretch('abdomen', 1 + 0.025 * Math.sin(t * TAU * 0.9));
    p.shift('body', 0.05 * Math.sin(t * 1.9), 0.07 * Math.sin(t * 2.7), 0);
    p.turn('body', 0.08 * Math.sin(t * 2.1), 0, 0.07 * Math.sin(t * 1.9 + 1));
    p.turn('abdomen', 0.08 * Math.sin(t * 2.4));
    for (let i = 1; i <= 3; i++) p.turnPair(`leg${i}`, 0.12 * Math.sin(t * 2.2 - i * 0.7));
  }
}

export const wasp = defineBoss({
  id: 'bomber_wasp',
  name: 'Bomber Wasp',
  bones,
  speed: 4,
  states: { buzz: { phase: 2, period: 0 }, armed: { phase: 2, period: FUSE, strikeAt: FUSE } },
  sockets: [{ id: 'core', bone: 'abdomen', at: [0, 0, 0.28] }, { id: 'stinger', bone: 'abdomen', at: [0, -0.03, 0.75] }],
  weakPoints: [{ socket: 'core', radius: 0.27 }],
  hitBoxes: [{ id: 'head', bone: 'head' }, { id: 'thorax', bone: 'thorax' }, { id: 'abdomen', bone: 'abdomen' }],
  lights: [{ socket: 'core', color: 0xff6a24, intensity: 1.8, distance: 4 }],
  budget: 2200,
  animate,
});
