/** Imperial Spirit-Crane: a messenger of folded paper, jade and gold, 1.6 across the wings, with a warded slip in its claws. */
import { CELL, glow, type BoneDef, type Sculpt, type Tone } from '../entities/schema';
import { BROCADE_DARK, GOLD, GOLD_LIGHT, JADE, JADE_DARK, JADE_LIGHT, SCARLET } from '../entities/palette';
import { FLYING, along, wave, type AddPose, type CarrierDef, type Frame } from './carrier';

const PAPER = 0xf6f1df;
const FOLD = 0xd9d2b8;
const CREASE = 0xb9c9b0;
/** Spirit light: soft along the pinions, brighter in the script of the ward. */
const SPIRIT = glow(0x49e0b4, 0.55);
const SCRIPT = glow(0x8dffdc, 0.95);
const WARD = glow(0x3fd8ac, 0.7);
const WARD_GOLD = glow(0xffcf5c, 0.6);

const PIVOT = 15 * CELL;
const SIDES = [['L', -1], ['R', 1]] as const;
const c = (n: number): number => n * CELL;

/** Lengths of the three wing segments, and how far each row of them reaches back. */
const ARM = 4, FOREARM = 3;
/** Feathers two cells wide, folded light and dark, hemmed in jade, gold along the leading edge. */
function vane(s: Sculpt, side: number, from: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const u = from + i, x = side > 0 ? i : -1 - i, dark = (u >> 1) & 1, back = 7 - (u >> 2) + (dark ? 0 : 1);
    for (let z = 0; z <= back; z++) {
      const tone: Tone = z === 0 ? GOLD : z === back ? JADE_DARK : z === back - 1 ? JADE : z === 3 ? CREASE : dark ? FOLD : PAPER;
      s.set(x, 0, z, tone);
    }
    s.set(x, 1, 1, PAPER);
  }
}
/** Four parted pinions, each ending in a lit tip. */
function pinions(s: Sculpt, side: number): void {
  [[0, 5], [2, 5], [4, 4], [6, 3]].forEach(([z0, len], f) => {
    for (let i = 0; i < len; i++) {
      const x = side > 0 ? i : -1 - i, z = z0 + (i > 2 ? 1 : 0), tip = i >= len - 1;
      s.set(x, 0, z, tip ? SPIRIT : f === 0 ? GOLD : i >= len - 2 ? JADE : PAPER);
      if (i < 2) s.set(x, 0, z + 1, f === 3 ? JADE_DARK : FOLD);
    }
  });
}

/** Eight talismans on a broken ring, flat across the line of flight. */
function wardRing(s: Sculpt): void {
  s.disc('z', 0, 0, 28, (x, y) => (Math.abs(Math.atan2(y, x) / (Math.PI / 4) - Math.round(Math.atan2(y, x) / (Math.PI / 4))) > 0.26 ? WARD : null), 26.4);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, x = Math.round(13.4 * Math.cos(a)), y = Math.round(13.4 * Math.sin(a));
    s.box(x - 1, x + 1, y - 2, y + 2, 0, 0, (px, py) => (px === x && Math.abs(py - y) < 2 ? SCRIPT : Math.abs(py - y) === 2 ? WARD_GOLD : JADE_LIGHT));
  }
}

const ribbon = (n: number): BoneDef[] => [
  {
    id: `ribbon${n}`, parent: 'flight', at: [c(n * 0.9), c(0.4 - Math.abs(n) * 0.3), c(6.6)], rest: [-0.05, n * 0.24, 0], odd: 'x', scale: [0.9, 1, 1],
    motion: { sway: [0.07, 0.05, 0], freq: 0.5, phase: n },
    sculpt: (s) => { s.box(0, 0, 0, 0, 0, 6, n ? JADE : GOLD); },
  },
  {
    id: `charm${n}`, parent: `ribbon${n}`, at: [0, 0, c(7)], odd: 'x', motion: { sway: [0.13, 0.08, 0], freq: 0.5, phase: n - 0.9 },
    sculpt: (s) => {
      // A paper talisman at the end of each ribbon.
      s.box(-1, 1, 0, 0, 0, n ? 4 : 6, PAPER).box(0, 0, 0, 0, 1, n ? 3 : 5, (_x, _y, z) => (z % 2 ? SCARLET : PAPER)).box(-1, 1, 0, 0, 0, 0, GOLD).box(0, 0, 0, 0, n ? 5 : 7, n ? 5 : 7, JADE);
    },
  },
];

const bones: readonly BoneDef[] = [
  {
    id: 'flight', at: [0, PIVOT, 0],
    sculpt: (s) => {
      // Folded-paper hull: sharp keel, flat back.
      s.rc(4, -2, 2, -5, 3, 1, PAPER).c(2, -3, -3, -3, 1, FOLD).c(2, -1, 2, 4, 6, PAPER).pair(1, 1, 1, 2, 4, 5, FOLD).c(2, 0, 2, -6, -6, PAPER);
      // Jade mantle edged with gold, a seal of light on the back.
      s.dye((_x, y, z) => (y >= 0 && z >= -3 && z <= 2 ? (z === -3 || z === 2 ? GOLD : y === 0 ? BROCADE_DARK : JADE) : null));
      s.decal('+y', 0, 0, ['ss', 'ss'], { s: SCRIPT });
    },
  },
  {
    id: 'neck1', parent: 'flight', at: [0, c(0.8), c(-5.4)], rest: [0.5, 0, 0], scale: [0.96, 0.96, 1],
    sculpt: (s) => { s.c(2, -1, 1, -4, 1, PAPER).c(2, -2, 1, -3, -3, GOLD).c(2, -2, -2, -2, 0, FOLD); },
  },
  { id: 'neck2', parent: 'neck1', at: [0, 0, c(-4)], rest: [-0.2, 0, 0], sculpt: (s) => { s.c(2, -1, 0, -5, 0, (_x, y) => (y < 0 ? JADE_DARK : PAPER)); } },
  {
    id: 'head', parent: 'neck2', at: [0, 0, c(-4.8)], rest: [-0.35, 0, 0], odd: 'x',
    sculpt: (s) => {
      s.c(3, -1, 1, -3, 0, PAPER).c(3, 2, 2, -2, 0, SCARLET).c(1, 2, 2, -3, -3, SCARLET).c(1, 0, 0, -8, -4, GOLD).c(1, -1, -1, -5, -4, BROCADE_DARK);
      s.pair(1, 1, 0, 0, -2, -2, SCRIPT).c(1, 1, 1, 1, 4, GOLD_LIGHT).c(1, 2, 2, 3, 5, JADE);
    },
  },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `arm${id}`, parent: 'flight', at: [c(side * 1.5), c(1), c(-4)], sculpt: (s) => vane(s, side, 0, ARM) },
    { id: `forearm${id}`, parent: `arm${id}`, at: [c(side * ARM), 0, 0], scale: [1, 0.92, 1], sculpt: (s) => vane(s, side, ARM, FOREARM) },
    { id: `hand${id}`, parent: `forearm${id}`, at: [c(side * FOREARM), 0, 0], scale: [1, 0.84, 1], sculpt: (s) => pinions(s, side) },
  ]),
  ...[-1, 0, 1].flatMap(ribbon),
  ...SIDES.map(([id, side]): BoneDef => ({
    id: `leg${id}`, parent: 'flight', at: [c(side * 0.9), c(-2), c(1)], odd: 'xz',
    sculpt: (s) => { s.box(0, 0, -5, 0, 0, 0, BROCADE_DARK).box(0, 0, -6, -6, -1, 1, GOLD); },
  })),
  {
    // The warded slip: jade in a gold frame, hung on a red cord, lit script on both faces.
    id: 'slip', parent: 'flight', at: [0, c(-7.4), c(1)], odd: 'xz', motion: { sway: [0.07, 0, 0.05], freq: 0.6 },
    sculpt: (s) => {
      s.c(3, 0, 0, 0, 0, SCARLET).c(5, -8, -1, 0, 0, (x, y) => (Math.abs(x) === 2 || y === -1 || y === -8 ? GOLD : JADE));
      s.c(1, -10, -9, 0, 0, SCARLET);
      for (const face of ['-z', '+z'] as const) s.decal(face, 0, -7, ['s.s', '.s.', 'sss', '.s.', 's.s'], { s: SCRIPT });
    },
  },
  { id: 'ward', parent: 'flight', at: [0, c(-1), c(-1)], odd: 'xyz', sculpt: wardRing },
];

function wings(add: AddPose, lift: number, mid: number, tip: number, sweep = 0): void {
  for (const [id, side] of SIDES) {
    add(`arm${id}`, 0, -side * sweep, side * lift);
    add(`forearm${id}`, 0, -side * sweep * 0.7, side * mid);
    add(`hand${id}`, 0, -side * sweep * 0.6, side * tip);
  }
}
const legs = (add: AddPose, a: number): void => { for (const [id] of SIDES) add(`leg${id}`, a); };

function animate({ t, clip, k, side }: Frame, add: AddPose): void {
  const breath = wave(t, 0.4), lag = wave(t, 0.4, -0.9);
  if (clip === 'glide') {
    add('flight', 0.02 * breath, 0, 0, 0, 0.6 * breath);
    wings(add, 0.14 + 0.07 * breath, -0.05 + 0.06 * lag, -0.06 + 0.09 * lag, 0.06);
    legs(add, -0.25);
    add('slip', -0.18, 0, 0, 0, 0.3, 1.4);
  } else if (clip === 'bank') {
    // Rolled over onto the turning side, head looking through the curve; the slip swings wide.
    add('flight', 0.1, 0.12 * side, (0.72 + 0.04 * breath) * side, 0, 0.4 * breath);
    for (const [id, s] of SIDES) {
      const high = -s * side;
      add(`arm${id}`, 0, -s * 0.04, s * (0.1 + 0.16 * high + 0.03 * breath));
      add(`forearm${id}`, 0, 0, s * (-0.04 - 0.12 * high));
      add(`hand${id}`, 0, 0, s * (0.04 + 0.2 * high + 0.05 * lag));
    }
    add('neck1', 0, 0.2 * side);
    add('neck2', 0, 0.24 * side);
    add('head', 0, 0.16 * side, -0.25 * side);
    for (const n of [-1, 0, 1]) { add(`ribbon${n}`, 0, -0.22 * side); add(`charm${n}`, 0, -0.2 * side); }
    legs(add, -0.25);
    add('slip', -0.1, 0, -0.34 * side, 0, 0.3, 1.4);
  } else if (clip === 'dive_deliver') {
    // Gathers, folds and falls; throws its wings open at the bottom, lets the slip go, and climbs away.
    const pitch = along(k, [[0, 0], [0.14, 0.3], [0.3, -1.05], [0.5, -1.05], [0.62, 0.62], [0.74, 0.5], [1, 0]]);
    const lift = along(k, [[0, 0.14], [0.14, 0.95], [0.3, 0.25], [0.5, 0.3], [0.62, 0.85], [0.72, 0.5], [0.8, -0.45], [0.9, 0.5], [1, 0.14]]);
    const sweep = along(k, [[0, 0.06], [0.14, -0.1], [0.3, 0.72], [0.5, 0.78], [0.6, -0.14], [1, 0.06]]);
    const open = along(k, [[0, 0], [0.5, 0], [0.62, 1], [0.76, 1], [1, 0]]);
    add('flight', pitch, 0, 0, 0, along(k, [[0, 0], [0.14, 2], [0.5, -2], [0.66, 0], [1, 0]]));
    wings(add, lift, lift * 0.35 - 0.1, lift * 0.45 - 0.12, sweep);
    add('neck1', -0.35 * sweep - 0.3 * open);
    add('head', 0.3 * sweep - 0.45 * open);
    for (const n of [-1, 0, 1]) { add(`ribbon${n}`, -0.4 * open, n * 0.3 * open); add(`charm${n}`, -0.3 * open); }
    // The claws swing forward under it and hold the slip upright to whoever receives it.
    legs(add, -0.25 - 0.9 * sweep + 0.5 * open);
    add('slip', -0.18 - 0.5 * sweep - 0.45 * open, 0, 0, 0, 0.3 - 0.6 * open, 1.4 + 2 * sweep - 4.2 * open);
  } else {
    // ward_shimmer: hangs on raised wings while the ring of talismans turns about it.
    const pulse = wave(t, 0.8);
    add('flight', 0.3, 0, 0, 0, 0.5 * breath);
    wings(add, 0.42 + 0.06 * pulse, 0.1 + 0.05 * pulse, 0.14 + 0.06 * pulse, -0.04);
    add('ward', -0.3, 0, (k * Math.PI) / 2, 0, 0, 0);
    add('neck1', 0.12);
    add('head', -0.4);
    for (const n of [-1, 0, 1]) add(`ribbon${n}`, 0.2, n * 0.14);
    legs(add, -0.35);
    add('slip', -0.3, 0, 0, 0, 0.3, 1.9);
  }
}

const RELEASE = 0.7;

export const SPIRIT_MAIL_CRANE: CarrierDef = {
  ...FLYING,
  id: 'spirit_mail_crane',
  name: 'Imperial Spirit-Crane Messenger',
  bones,
  sockets: [{ id: 'slip', bone: 'slip', at: [0, c(-4.5), 0] }, { id: 'trailL', bone: 'handL', at: [c(-5), 0, c(1)] }, { id: 'trailR', bone: 'handR', at: [c(5), 0, c(1)] }],
  lights: [{ socket: 'slip', color: 0x5ff0c0, intensity: 1.2, distance: 4 }],
  clips: {
    glide: { seconds: 2.5, loop: true, speed: 9 },
    bank: { seconds: 2.5, loop: true, speed: 9 },
    dive_deliver: { seconds: 2.4, loop: false, releaseAt: RELEASE },
    // A quarter turn of an eightfold ring looks the same: the loop closes.
    ward_shimmer: { seconds: 2.5, loop: true },
  },
  animate,
  hides: ({ clip, k }) => [...(clip === 'ward_shimmer' ? [] : ['ward']), ...(clip === 'dive_deliver' && k >= RELEASE ? ['slip'] : [])],
  hitboxes: [
    { id: 'body', bone: 'flight', at: [0, 0, c(0.5)], half: [c(2.8), c(3.2), c(7)] },
    { id: 'neck', bone: 'neck2', at: [0, 0, c(-2)], half: [c(1.8), c(2), c(4)] },
    { id: 'head', bone: 'head', at: [0, c(0.5), c(-3)], half: [c(2.2), c(2.2), c(5)] },
    ...SIDES.map(([id, side]) => ({ id: `wing${id}`, bone: `arm${id}`, at: [c(side * 5.5), c(0.5), c(4)] as const, half: [c(5.8), c(1.4), c(4.6)] as const })),
    { id: 'slip', bone: 'slip', at: [0, c(-4.5), 0], half: [c(3), c(5.2), c(1.4)], load: true },
  ],
  load: 'slip',
  budget: 5500,
  glowBudget: 2.5,
};
