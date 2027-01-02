/** Cloud-Crane: a red-crowned crane big enough to carry a cultivator between its wing roots. */
import type { BoneDef, Sculpt, Tone } from '../entities/schema';
import * as E from '../entities/palette';
import * as P from './palette';
import { FLYING, astrideSockets, wave, type AddPose, type FlightFrame, type MountDef, type RiderFit } from './schema';
import { loft, stroke } from './shapes';

/** Height of the body's centre while the crane hovers on its toes. */
const PIVOT = 1.41;
const SIDES = [['L', -1], ['R', 1]] as const;

// ============================================================================ trunk and saddle

function trunk(s: Sculpt): void {
  loft(s, [[-14, 2, 0, 4, 1], [-11, 3, -3, 4, 2], [-6, 4, -5, 4, 3], [0, 5, -6, 4, 3], [6, 5, -5, 4, 3], [11, 4, -3, 4, 2], [16, 2, 0, 3, 1]], (x, y, z) => {
    if (y <= -4) return P.PLUME_BLUE;
    // Breast and flank feathers: staggered short dashes.
    return ((z + (y & 1) * 2) & 3) === 0 && Math.abs(x + 0.5) > 2 ? P.PLUME_SHADE : P.PLUME;
  });
  // Saddle cloth, dyed into the back so that it adds no bulk under the rider's thighs.
  s.dye((x, y, z) => {
    if (z < -9 || z > 3 || y < -2) return z >= -4 && z <= -3 ? E.LEATHER_DARK : null;
    if (z === -9 || z === 3 || y === -2) return E.GOLD;
    if (z === -8 || z === 2 || y === -1) return E.JADE_DARK;
    return ((z + y) & 3) === 0 && y < 4 ? E.JADE_LIGHT : E.JADE;
  });
  // Padded seat, cantle and the arched grab rail ahead of the knees.
  s.c(6, 5, 5, -5, 2, E.CRIMSON).c(6, 5, 5, -5, -5, E.GOLD);
  s.c(6, 5, 6, 3, 3, E.GOLD).c(4, 7, 7, 3, 3, E.GOLD).c(2, 6, 7, 3, 3, E.JADE_LIGHT);
  s.pair(3, 3, 4, 8, -11, -11, E.GOLD).c(8, 9, 9, -11, -11, E.JADE).pair(4, 4, 9, 9, -11, -11, E.GOLD_LIGHT).c(6, 4, 5, -11, -10, E.GOLD);
}

const tassel = (id: string, side: number): BoneDef => ({
  id, parent: 'flight', at: [side * 0.3, -0.12, -0.5], rest: [0, 0, side * 0.12], odd: 'xz', motion: { sway: [0.16, 0, 0.1], freq: 0.5, phase: side },
  sculpt: (s) => { s.box(0, 0, -2, 0, 0, 0, E.GOLD).c(3, -4, -3, -1, 1, E.JADE_LIGHT).c(3, -5, -5, -1, 1, E.GOLD).box(-1, 1, -9, -6, 0, 0, E.JADE).box(0, 0, -10, -6, -1, 1, E.JADE_DARK); },
});

// ============================================================================ wings

/** Spans of the three wing segments, in cells. */
const ARM = 14, FOREARM = 14, HAND = 9;

/** One feather row at span position `u`: where it starts and ends along z. */
const chord = (u: number): [number, number] => [Math.round(u < 14 ? 1 - u / 5 : u < 28 ? -2 + (u - 14) / 14 : -1 + (u - 28) / 5), Math.round(u < 14 ? 13 + u / 7 : 15 - (u - 14) / 6)];

/** The flat of the wing from u0 on, `n` cells of it. Feathers are three cells wide and overlap like shingles. */
function vane(s: Sculpt, side: number, u0: number, n: number): void {
  for (let i = -1; i < n; i++) {
    const u = u0 + i, x = side > 0 ? i : -1 - i, feather = Math.floor((u + 300) / 3), within = (u + 300) % 3;
    const [z0, z1] = chord(u), tail = z1 - (within === 2 ? 2 : within === 0 ? 0 : 0) + (feather & 1);
    for (let z = z0; z <= tail; z++) {
      const d = z - z0, back = tail - z;
      let tone: Tone = within === 2 ? P.PLUME_SHADE : P.PLUME;
      if (back < 5 - (within === 2 ? 1 : 0)) tone = within === 2 ? P.PINION_LIGHT : P.PINION;
      else if (d === 6) tone = E.GOLD;
      s.set(x, 0, z, tone);
      // Coverts lie a cell proud of the flight feathers, with a scalloped hem.
      if (d <= 4 + (within === 1 ? 1 : 0)) s.set(x, 1, z, d === 0 ? P.PLUME_SHADE : d >= 4 ? P.PLUME_BLUE : P.PLUME);
      if (d <= 1) s.set(x, -1, z, P.PLUME_SHADE);
    }
  }
}

/** The hand of the wing: a short palm and five splayed primaries. */
function primaries(s: Sculpt, side: number): void {
  vane(s, side, ARM + FOREARM, HAND);
  const X = (x: number): number => (side > 0 ? x : -1 - x);
  for (let f = 0; f < 5; f++) {
    const len = 16 - f * 2 - (f === 0 ? 2 : 0), z0 = 1 + f * 3;
    for (let i = 0; i < len; i++) {
      const z = z0 + Math.round((i * i) / (34 - f * 2)), tip = i >= len - 7;
      for (const w of [0, 1]) if (i < len - 1 || w === 0) s.set(X(HAND - 1 + i), 0, z + w, i === len - 2 && w === 0 ? P.PLUME_EYE : tip ? (w ? P.PINION_LIGHT : P.PINION) : w ? P.PLUME_SHADE : P.PLUME);
    }
  }
}

const wing = ([id, side]: (typeof SIDES)[number]): BoneDef[] => [
  { id: `arm${id}`, parent: 'flight', at: [side * 0.25, 0.2, 0.06], sculpt: (s) => vane(s, side, 0, ARM) },
  { id: `forearm${id}`, parent: `arm${id}`, at: [side * (ARM / 16), 0, 0], scale: [1, 0.94, 1], sculpt: (s) => vane(s, side, ARM, FOREARM) },
  { id: `hand${id}`, parent: `forearm${id}`, at: [side * (FOREARM / 16), 0, 0], scale: [1, 0.88, 1], sculpt: (s) => primaries(s, side) },
];

// ============================================================================ neck and head

/** Neck segments are authored pointing forward; white nape, charcoal throat. */
const neckTone = (_x: number, y: number): number => (y <= -1 ? P.PINION : P.PLUME);

const neck: readonly BoneDef[] = [
  {
    id: 'neck1', parent: 'flight', at: [0, 0.15, -0.78], rest: [0.85, 0, 0], scale: [0.98, 1, 1],
    sculpt: (s) => {
      loft(s, [[-9, 2, -2, 1, 1], [-3, 3, -3, 2, 2], [2, 3, -3, 2, 2]], (x, y, z) => (z < -5 ? neckTone(x, y) : P.PLUME));
      // Jade collar with a spirit-jade drop.
      s.rc(6, -3, 2, -7, -6, 1, E.JADE).tint(-4, 3, -4, 3, -7, -7, E.GOLD);
      s.c(2, -5, -4, -7, -6, E.GOLD).c(2, -7, -6, -7, -6, P.PLUME_EYE);
    },
  },
  { id: 'neck2', parent: 'neck1', at: [0, 0, -0.5], rest: [0.62, 0, 0], scale: [0.97, 0.97, 1], sculpt: (s) => { s.rc(4, -2, 1, -8, 1, 1, neckTone); } },
  { id: 'neck3', parent: 'neck2', at: [0, 0, -0.46], rest: [-0.42, 0, 0], scale: [0.93, 0.93, 1], sculpt: (s) => { s.rc(4, -2, 1, -7, 1, 1, neckTone); } },
  {
    id: 'head', parent: 'neck3', at: [0, 0, -0.42], rest: [-1.2, 0, 0], role: 'head',
    sculpt: (s) => {
      loft(s, [[-6, 1, -1, 1, 0], [-4, 2, -2, 2, 1], [1, 3, -2, 3, 2], [3, 2, -1, 2, 1]], P.PLUME);
      s.dye((_x, y, z) => (y >= 2 && z >= -4 ? P.CROWN_RED : y <= 0 && z <= -1 ? P.PINION : null));
      s.c(2, 4, 4, -2, 1, P.CROWN_RED).c(2, 3, 3, 2, 3, P.CROWN_RED);
      // Long straight beak with a dark gape line.
      s.c(2, 0, 1, -11, -7, P.BEAK).c(2, 0, 0, -15, -12, P.BEAK).c(2, -1, -1, -13, -7, P.BEAK_DARK);
      s.pair(2, 2, 1, 1, -3, -2, E.EYE_AMBER).pair(2, 2, 2, 2, -4, -2, P.PINION);
      // Crest plumes swept back from the crown.
      for (const k of [-1, 1]) stroke(s, [[k, 3, 2], [k * 1.5, 4, 6], [k * 2, 3.5, 10]], 1, 1, (q) => (q > 0.75 ? P.PLUME_EYE : P.PLUME_JADE));
    },
  },
];

// ============================================================================ tail and legs

/** Ribbon plumes in two lengths; each ends in a jade eye. */
const PLUMES = [[-2, 0.5], [-1, 0.22], [0, 0], [1, -0.22], [2, -0.5]] as const;
const plume = ([n, yaw]: (typeof PLUMES)[number]): BoneDef[] => {
  const long = 15 - Math.abs(n) * 2;
  return [
    {
      id: `plume${n}`, parent: 'flight', at: [n * 0.07, 0.1 - Math.abs(n) * 0.02, 0.9], rest: [-0.06 - Math.abs(n) * 0.05, -yaw, 0], odd: 'xy', scale: [1, 1 - Math.abs(n) * 0.06, 1],
      motion: { sway: [0.05, 0.03, 0], freq: 0.35, phase: n },
      sculpt: (s) => { s.box(-1, 1, 0, 0, 0, 13, (x) => (x === 0 ? E.GOLD : P.PLUME)).tint(-1, 1, 0, 0, 0, 4, P.PINION); },
    },
    {
      id: `tip${n}`, parent: `plume${n}`, at: [0, 0, 0.86], odd: 'xy', scale: [0.98, 0.9 - Math.abs(n) * 0.06, 1], motion: { sway: [0.1, 0.06, 0], freq: 0.35, phase: n - 0.9 },
      sculpt: (s) => {
        s.box(-1, 1, 0, 0, 0, long - 4, (x) => (x === 0 ? E.GOLD : P.PLUME_JADE));
        s.box(-2, 2, 0, 0, long - 5, long - 1, P.PLUME_JADE).box(-1, 1, 0, 0, long, long, P.PLUME_JADE).box(-1, 1, 0, 0, long - 4, long - 2, E.GOLD).box(0, 0, 0, 0, long - 4, long - 2, P.PLUME_EYE);
      },
    },
  ];
};

const leg = ([id, side]: (typeof SIDES)[number]): BoneDef[] => [
  { id: `thigh${id}`, parent: 'flight', at: [side * 0.16, -0.24, 0.3], odd: 'xz', sculpt: (s) => { s.c(5, -3, 1, -2, 2, P.PLUME).c(3, -6, -4, -1, 1, P.PLUME_SHADE).c(1, -9, -7, 0, 0, P.SHANK); } },
  {
    id: `shank${id}`, parent: `thigh${id}`, at: [0, -0.53, 0], odd: 'xz', scale: [1.08, 1, 1.08],
    sculpt: (s) => { s.c(1, -8, 0, 0, 0, P.SHANK).c(1, -4, -4, -1, 1, E.GOLD).c(3, -4, -4, 0, 0, E.GOLD).c(1, -9, -9, -3, 2, P.SHANK).pair(1, 1, -9, -9, -2, -1, P.SHANK).pair(2, 2, -9, -9, -3, -3, P.SHANK); },
  },
];

// ============================================================================ flight

function animate({ t, clip, bank }: FlightFrame, add: AddPose): void {
  const beat = { hover: 0.85, cruise: 0.75, sprint: 1.5, rear: 1.1 }[clip], reach = { hover: 0.42, cruise: 0.52, sprint: 0.06, rear: 0.3 }[clip];
  const lag = (phase: number): number => wave(t, beat, -phase);
  const sprint = clip === 'sprint', rear = clip === 'rear', airborne = clip === 'cruise' || sprint;

  // The body sinks as the wings rise and is thrown up by the downstroke.
  add('flight', sprint ? -0.42 : rear ? 0.42 : clip === 'hover' ? 0.06 : 0, 0.18 * bank, 0.55 * bank, 0, (sprint ? 0.02 : 0.075) * wave(t, beat, -2.2));
  for (const [id, side] of SIDES) {
    // Banking: the low wing reaches out, the high wing cups the air.
    const high = -side * bank, lift = sprint ? 0.1 : rear ? 0.42 : 0.13;
    const z = (v: number): number => side * v;
    add(`arm${id}`, sprint ? 0.06 : 0, z(sprint ? -0.5 : rear ? 0.12 : 0), z(lift + reach * lag(0) + 0.1 * high));
    add(`forearm${id}`, 0, z(sprint ? -0.42 : rear ? 0.08 : 0), z((sprint ? -0.06 : -0.05) + reach * 0.75 * lag(0.8) - 0.16 * Math.max(0, high)));
    add(`hand${id}`, 0, z(sprint ? -0.3 : -0.06), z((sprint ? -0.04 : 0.02) + reach * 0.9 * lag(1.5) + 0.12 * Math.max(0, high)));
    add(`thigh${id}`, airborne ? -1.32 : rear ? 0.35 : -0.18, 0, airborne ? 0 : -0.08 * bank);
    add(`shank${id}`, airborne ? -0.14 : rear ? -0.5 : 0.16 + 0.05 * wave(t, 0.4, side));
  }
  // The neck uncoils as the crane gathers speed and looks into the turn.
  const reachOut = sprint ? 1 : clip === 'cruise' ? 0.45 : rear ? -0.12 : 0;
  add('neck1', -0.72 * reachOut + 0.03 * lag(1), 0.16 * bank);
  add('neck2', -0.5 * reachOut, 0.16 * bank);
  add('neck3', 0.3 * reachOut, 0.1 * bank);
  add('head', 0.95 * reachOut - 0.03 * lag(1) - (rear ? 0.25 : 0), 0.1 * bank);
  for (const [n] of PLUMES) {
    add(`plume${n}`, (sprint ? 0.08 : rear ? -0.3 : 0) - 0.06 * lag(1.8), -0.2 * bank + (sprint ? n * 0.06 : 0));
    add(`tip${n}`, (rear ? -0.25 : 0) - 0.09 * lag(2.6), -0.22 * bank);
  }
}

const RIDER: RiderFit = { stance: 'astride', pitch: 0.85, splay: 0.76 };

export const CRANE: MountDef = {
  ...FLYING,
  id: 'spirit_crane_mount',
  name: 'Cloud-Crane Spirit Mount',
  kind: 'beast',
  rider: RIDER,
  bones: [
    { id: 'flight', at: [0, PIVOT, 0], sculpt: trunk },
    tassel('tasselL', -1), tassel('tasselR', 1),
    ...SIDES.flatMap(wing), ...neck, ...PLUMES.flatMap(plume), ...SIDES.flatMap(leg),
  ],
  sockets: [
    ...astrideSockets('flight', [0, 0.52, -0.08], RIDER),
    { id: 'rail', bone: 'flight', at: [0, 0.6, -0.66] },
    { id: 'trailL', bone: 'handL', at: [-1.3, 0, 0.35] },
    { id: 'trailR', bone: 'handR', at: [1.3, 0, 0.35] },
    { id: 'trailTail', bone: 'tip0', at: [0, 0, 0.95] },
    { id: 'core', bone: 'neck1', at: [0, -0.37, -0.37] },
  ],
  lights: [{ socket: 'core', color: 0x5ff0c0, intensity: 1.4, distance: 4 }],
  poses: {
    hover: { clip: 'hover' }, 'wing-beat': { clip: 'cruise' }, 'bank left': { clip: 'cruise', bank: 1 }, 'bank right': { clip: 'cruise', bank: -1 }, 'diving sprint': { clip: 'sprint' }, flare: { clip: 'rear' },
  },
  animate,
  budget: 8000,
  glowBudget: 1,
};
