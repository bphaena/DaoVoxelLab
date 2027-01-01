/** The Canopy Spider: prowls the trunk of the spirit tree. Eight two-part legs whose feet stay planted between steps. */
import { CELL, hash, type Sculpt } from '../../entities/schema';
import * as P from '../palette';
import { TAU, keys, loop, turnTo, reach, type PoseBuffer, type SpiderState } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, both, loft, mod, stroke } from '../shapes';

const BODY_Y = 0.56, FEMUR = 0.66, TIBIA = 0.86;
/** Hip (x, z) and resting foot (x, z) of the right-hand legs, front to back. */
const LEGS = [
  { hip: [0.26, -0.28], foot: [0.74, -1.0] }, { hip: [0.32, -0.12], foot: [1.08, -0.42] },
  { hip: [0.32, 0.06], foot: [1.08, 0.3] }, { hip: [0.26, 0.2], foot: [0.8, 0.98] },
] as const;
const HIP_Y = -0.02;

const femur = (s: Sculpt): void => {
  s.round(-1, 11, -1, 1, -1, 1, 0, P.SHELL_DARK, 'x').box(0, 8, 2, 2, -1, 1, P.SHELL).box(1, 4, 2, 3, 0, 0, P.MOSS).box(4, 7, 3, 3, -1, 0, P.MOSS_LIGHT).box(9, 11, -2, 2, -1, 1, P.SHELL_LIGHT).box(5, 5, -1, 2, -1, 1, P.SHELL_LIGHT);
};
const tibia = (s: Sculpt): void => {
  s.box(0, 8, -1, 0, -1, 0, P.SHELL).box(9, 12, -1, 0, -1, 0, P.SHELL_DEEP).box(13, 13, -1, -1, -1, -1, P.SHELL_DEEP).box(3, 4, -1, 1, -1, 1, P.SHELL_LIGHT).box(8, 8, -1, 1, -1, 1, P.VENOM).box(1, 2, 1, 1, -1, 0, P.MOSS);
};

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  { id: 'thorax', parent: 'body', at: [0, 0, 0], sculpt: (s) => {
    loft(s, -7, 5, (z) => { const k = (z + 1) / 7; return { w: 6.2 - k * k * 1.8, y: 0.5, h: 4 - k * k * 1.1, n: 2.8 }; }, (x, y, z) => {
      const ax = Math.abs(x + 0.5);
      if (y < -1) return P.SHELL_DEEP;
      return y > 2 && ax < 1 ? P.SHELL_LIGHT : mod(z + Math.floor(ax / 2), 4) === 0 ? P.SHELL_DARK : P.SHELL;
    });
    for (let x = -6; x <= 5; x++) for (let z = -3; z <= 4; z++) if (hash(x, 0, z, 11) < 0.34 && s.has(x, 3, z) && !s.has(x, 5, z)) s.set(x, s.has(x, 4, z) ? 5 : 4, z, hash(x, 1, z, 3) < 0.4 ? P.MOSS_LIGHT : P.MOSS);
  } },
  { id: 'head', parent: 'thorax', at: [0, 0.03, -0.42], scale: [0.96, 0.96, 1], sculpt: (s) => {
    loft(s, -5, 1, (z) => ({ w: 4.6 - (z < -3 ? 0.9 : 0), y: 0, h: 3.5 - (z < -3 ? 0.7 : 0), n: 3 }), (_x, y) => (y > 1 ? P.SHELL : y < -2 ? P.SHELL_DEEP : P.SHELL_DARK));
    // Eight eyes: a great pair in front, the rest climbing the brow.
    s.pair(1, 2, 0, 1, -6, -5, P.EYE_CRIMSON).pair(4, 4, 0, 0, -5, -4, P.EYE_CRIMSON).pair(0, 0, 3, 3, -5, -4, P.EYE_CRIMSON).pair(3, 3, 3, 3, -4, -3, P.EYE_CRIMSON);
    s.pair(1, 4, 2, 2, -6, -4, P.SHELL_LIGHT);
  } },
  ...both({ id: 'fang', parent: 'head', at: [0.15, -0.14, -0.26], rest: [0, 0, 0.12], sculpt: (s) => {
    s.round(-2, 1, -2, 1, -4, 1, 1, P.SHELL_LIGHT, 'z').box(-1, 0, -3, -2, -4, -3, P.SHELL_DARK).box(-1, 0, -4, -4, -3, -3, P.HORN).box(-1, -1, -5, -5, -3, -3, P.HORN).box(-1, -1, -6, -6, -2, -2, P.VENOM);
  } }),
  { id: 'abdomen', parent: 'thorax', at: [0, 0.08, 0.3], rest: [0.16, 0, 0], sculpt: (s) => {
    loft(s, 0, 17, (z) => { const w = 8.8 * Math.sin(Math.PI * (0.14 + 0.76 * (z / 17))) ** 0.7; return { w, y: 2, h: w * 0.86, n: 2.3 }; }, (x, y, z) => {
      const ax = Math.abs(x + 0.5);
      if (y < -2) return P.SHELL_DEEP;
      // Chevrons of pale shell down the back.
      if (y > 4 && mod(z + Math.floor(ax * 0.8), 5) === 0 && ax < 6) return P.SHELL_LIGHT;
      return mod(z + Math.floor(ax * 0.8), 5) < 2 ? P.SHELL_DARK : P.SHELL;
    });
    // Moss has taken hold on top.
    const { max } = s.bounds();
    for (let x = -7; x <= 6; x++) for (let z = 2; z <= 15; z++) {
      const patch = Math.hypot(Math.abs(x + 0.5) - 4, (z - 6) * 0.8) < 3.4 || Math.hypot(x + 0.5, z - 12) < 3.3;
      if (!patch || hash(x, 2, z, 9) < 0.16) continue;
      let y = max[1];
      while (y > 0 && !s.has(x, y, z)) y--;
      if (y > 2) s.set(x, y + 1, z, hash(x, 5, z, 4) < 0.34 ? P.MOSS_LIGHT : hash(x, 6, z, 4) < 0.3 ? P.MOSS_DARK : P.MOSS);
    }
    for (const [x, z] of [[-4, 5], [3, 8], [0, 12]] as const) { let y = max[1] + 2; while (!s.has(x, y, z)) y--; s.box(x, x, y + 1, y + 2, z, z, P.MOSS_DARK).set(x, y + 3, z, P.VENOM); }
    s.c(2, 0, 2, 17, 18, P.SHELL_LIGHT).pair(1, 1, 0, 0, 17, 19, P.HORN);
  } },
  { id: 'sac', parent: 'abdomen', at: [0, -0.2, 0.55], pulse: true, sculpt: (s) => { blob(s, 0, 0, 0, 4.2, 2.6, 4.6, (_x, _y, z) => (mod(z, 3) === 0 ? P.SHELL_DEEP : P.VENOM)); } },
  ...LEGS.flatMap(({ hip, foot }, i) => [
    ...both({ id: `femur${i + 1}`, parent: 'thorax', at: [hip[0], HIP_Y, hip[1]], rest: [0, Math.atan2(hip[1] - foot[1], foot[0] - hip[0]), 0], sculpt: femur }),
    ...both({ id: `tibia${i + 1}`, parent: `femur${i + 1}*`, at: [FEMUR, 0, 0], scale: [1, 0.94, 0.94], sculpt: tibia }),
  ]),
];

/** Put one foot on a spot given in root space, however the trunk has moved. */
function plant(p: PoseBuffer, i: number, side: 'R' | 'L', trunk: { y: number; z: number; pitch: number }, x: number, y: number, z: number): void {
  const { hip, foot } = LEGS[i], c = Math.cos(trunk.pitch), n = Math.sin(trunk.pitch);
  const ry = y - BODY_Y - trunk.y, rz = z - trunk.z;
  const dx = x - hip[0], dy = ry * c + rz * n - HIP_Y, dz = -ry * n + rz * c - hip[1];
  const flat = Math.hypot(dx, dz), r = reach(FEMUR, TIBIA, Math.hypot(flat, dy));
  const rest = Math.atan2(hip[1] - foot[1], foot[0] - hip[0]), yaw = turnTo(rest, Math.atan2(-dz, dx)), s = side === 'R' ? 1 : -1;
  p.turn(`femur${i + 1}${side}`, 0, s * yaw, s * (Math.atan2(dy, flat) + r.lift));
  p.turn(`tibia${i + 1}${side}`, 0, 0, -s * r.fold);
}

const STRIDE = 0.46, LUNGE = 1.5;

function animate(p: PoseBuffer, { t, state, distance }: PoseMoment): void {
  const s = state as SpiderState, trunk = { y: 0.03, z: 0, pitch: 0 }, breath = Math.sin(t * 2);
  const u = loop(t, LUNGE), rear = s === 'lunge' ? keys(u, [[0, 0], [0.36, 1], [0.5, 1], [0.62, 0], [1, 0]]) : 0, hit = s === 'lunge' ? keys(u, [[0, 0], [0.5, 0], [0.62, 1], [0.74, 1], [1, 0]]) : 0;
  const phase = (distance / (2 * STRIDE)) * TAU;
  if (s === 'walk') { trunk.y += 0.025 * Math.sin(phase * 2); trunk.pitch = 0.03 * Math.sin(phase); }
  else if (s === 'idle') trunk.y += 0.02 * breath;
  else { trunk.y += 0.16 * rear - 0.03 * hit; trunk.z = 0.2 * rear - 0.34 * hit; trunk.pitch = 0.42 * rear - 0.06 * hit; }
  p.shift('body', 0, trunk.y, trunk.z);
  p.turn('body', trunk.pitch);

  LEGS.forEach(({ foot: [fx, fz] }, i) => (['R', 'L'] as const).forEach((side, k) => {
    let x: number = fx, y = 0.03, z: number = fz;
    if (s === 'walk') {
      // Alternating fours: 1R 2L 3R 4L step while the others hold, then they swap.
      const a = loop(phase + ((i + k) % 2) * Math.PI, TAU);
      if (a < 0.5) z += -STRIDE / 2 + STRIDE * a * 2;
      else { const q = (a - 0.5) * 2; z += STRIDE / 2 - STRIDE * (q * q * (3 - 2 * q)); y += 0.24 * Math.sin(Math.PI * q); x += 0.05 * Math.sin(Math.PI * q); }
    } else if (s === 'idle') {
      // Now and then a forefoot taps the bark.
      if (i === 0) y += 0.14 * Math.max(0, Math.sin(t * 1.3 + k * 2.4)) ** 6;
    } else if (i === 0) { y += 1.3 * rear + 0.1 * hit; z += 0.2 * rear - 0.3 * hit; x += 0.4 * rear - 0.25 * hit; }
    else if (i === 1) { y += 0.35 * rear; z += -0.2 * rear - 0.15 * hit; }
    plant(p, i, side, trunk, x, y, z);
  }));

  p.turn('head', s === 'lunge' ? -0.2 * rear + 0.1 * hit : 0.05 * breath, s === 'idle' ? 0.14 * Math.sin(t * 0.8) : 0);
  p.turnPair('fang', 0.55 * rear - 0.35 * hit + 0.08 * Math.sin(t * 3), 0, 0.28 * rear);
  p.turn('abdomen', 0.03 * breath - 0.2 * rear + 0.15 * hit, 0.06 * Math.sin(phase));
  p.stretch('sac', 1 + 0.05 * breath);
  p.glow = 1 + 0.2 * breath + 0.7 * rear;
}

export const spider = defineBoss({
  id: 'canopy_spider',
  name: 'Canopy Spider',
  bones,
  speed: 2.4,
  states: { idle: { phase: 1, period: 0 }, walk: { phase: 1, period: 0 }, lunge: { phase: 1, period: LUNGE, strikeAt: LUNGE * 0.62 } },
  sockets: [
    { id: 'core', bone: 'sac', at: [0, 0, 0] },
    { id: 'eyes', bone: 'head', at: [0, 0.06, -0.36] },
    { id: 'mouth', bone: 'head', at: [0, -0.3, -0.45] },
    { id: 'spinneret', bone: 'abdomen', at: [0, 0.06, 19 * CELL] },
  ],
  weakPoints: [{ socket: 'eyes', radius: 0.26 }, { socket: 'core', radius: 0.3 }],
  hitBoxes: [
    { id: 'head', bone: 'head' }, { id: 'thorax', bone: 'thorax' }, { id: 'abdomen', bone: 'abdomen' },
    ...[1, 2, 3, 4].flatMap((i) => ['L', 'R'].flatMap((k) => [{ id: `femur${i}${k}`, bone: `femur${i}${k}` }, { id: `tibia${i}${k}`, bone: `tibia${i}${k}` }])),
  ],
  lights: [{ socket: 'core', color: 0x9bff4a, intensity: 1.5, distance: 3 }],
  budget: 6000,
  animate,
});
