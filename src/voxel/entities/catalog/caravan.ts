/** Trade road traffic: the merchant cart and the animals that pull or carry the goods. */
import { CELL, type BoneDef, type EntityDef, type Sculpt, type Vec3 } from '../schema';
import * as P from '../palette';
import { HITCH_Y, harnessSocket, quadrupedBones, quadrupedGait } from './quadruped';

// ============================================================================ cart

const REAR_D = 23, FRONT_D = 17;
const REAR_R = (REAR_D * CELL) / 2, FRONT_R = (FRONT_D * CELL) / 2;
/** Bed floor height, world units. */
const BED_Y = 0.875;

/** Rim, hub and four spokes of a wheel `d` cells across (odd), turning about x. */
const wheel = (d: number) => (s: Sculpt): void => {
  s.disc('x', -1, 0, d, P.WALNUT, d - 4.6).disc('x', -1, 0, d, P.IRON_DARK, d - 1.9);
  spokes(d)(s);
  s.disc('x', -2, 1, 3.6, P.TIMBER).box(-2, 1, 0, 0, 0, 0, P.BRASS);
};
const spokes = (d: number) => (s: Sculpt): void => {
  const r = Math.ceil(d / 2 - 2.5);
  s.box(-1, 0, -r, r, 0, 0, P.PLANK).box(-1, 0, 0, 0, -r, r, P.PLANK);
};
/** A wheel and, turned an eighth, its other four spokes: straight ones, not staircases. */
const wheelBones = (id: string, parent: string, at: Vec3, d: number): BoneDef[] => [
  { id, parent, at, role: 'wheel', radius: (d * CELL) / 2, odd: 'yz', sculpt: wheel(d) },
  { id: `${id}Spokes`, parent: id, at: [0, 0, 0], rest: [Math.PI / 4, 0, 0], odd: 'yz', scale: [0.98, 1, 1], sculpt: spokes(d) },
];

function chassis(s: Sculpt): void {
  const board = (x: number): number => ((x >> 1) & 1 ? P.PLANK : P.OAK);
  s.c(18, 0, 0, -20, 21, (x) => board(x));
  // Side beams, headboard behind the driver, tailgate.
  s.pair(9, 9, -1, 0, -20, 21, P.TIMBER).c(20, -2, -1, 8, 10, P.TIMBER).c(12, -2, -1, -16, -14, P.TIMBER);
  s.pair(9, 9, 1, 3, -20, 21, P.WALNUT).pair(9, 9, 3, 3, -20, 21, P.TIMBER).pair(9, 9, 1, 2, -20, 21, (_x, _y, z) => (z % 5 === 0 ? P.TIMBER : null));
  s.c(20, 1, 3, 21, 21, P.WALNUT).c(20, 3, 3, 21, 21, P.TIMBER).c(18, 1, 4, 2, 2, P.WALNUT).c(18, 4, 4, 2, 2, P.TIMBER);
  // Corner posts of the open bed, with brass caps.
  s.pair(9, 9, 1, 5, 21, 21, P.TIMBER).pair(9, 9, 6, 6, 21, 21, P.BRASS);
  // Driver's bench and footboard.
  s.c(18, 1, 4, -18, -17, P.WALNUT).c(18, 5, 5, -20, -16, P.OAK).c(18, 0, 0, -23, -21, P.WALNUT).c(18, 1, 2, -23, -23, P.TIMBER);
  s.decal('+z', 0, 1, ['#....#', '.#..#.'], { '#': P.BRASS });
}

/** Barrel-vaulted canvas over the front half, on bentwood hoops. */
function canopy(s: Sculpt): void {
  const W = 10, RISE = 9, WALL = 8, z0 = -15, z1 = 2;
  for (let z = z0; z <= z1; z++) {
    const hoop = z === z0 || z === z1 || z === -7 || z === -6;
    for (let x = -W; x < W; x++) for (let y = 0; y <= WALL + RISE; y++) {
      const u = (x + 0.5) / W, v = Math.max(0, (y + 0.5 - WALL) / RISE), r = Math.hypot(u, v);
      const inner = Math.hypot((Math.abs(x + 0.5) + 1) / W, Math.max(0, (y + 1.5 - WALL) / RISE));
      if (r > 1 || (inner <= 1 && Math.abs(x + 0.5) < W - 1)) continue;
      const stripe = z === z0 + 1 || z === z1 - 1;
      s.set(x, y, z, hoop && z !== -7 && z !== -6 ? P.CRIMSON : stripe ? P.CANVAS_SHADE : hoop ? P.CANVAS_SHADE : P.CANVAS);
    }
  }
  // Roll-up window line and the merchant's coin on both flanks.
  const coin = ['..####..', '.######.', '###..###', '##.##.##', '##.##.##', '###..###', '.######.', '..####..'].map((r) => r.replace(/\./g, ' '));
  s.decal('-x', -2, 0, coin.slice(0, 8), { '#': P.CRIMSON }).decal('+x', -2, 0, coin.slice(0, 8), { '#': P.CRIMSON });
}

const LANTERN_AT = [0, BED_Y + 1.32, -1.06] as const;

const merchantCart: EntityDef = {
  id: 'merchant_cart',
  name: 'Wooden Merchant Cart',
  category: 'caravan',
  family: 'cart',
  gait: { leg: 0, thigh: 1, swing: 0, speed: 1.6 },
  bones: [
    { id: 'lift', at: [0, 0, 0], role: 'lift' },
    { id: 'axleRear', parent: 'lift', at: [0, REAR_R, 0.6], sculpt: (s) => { s.c(24, -1, 0, -1, 0, P.TIMBER); } },
    ...wheelBones('wheelRL', 'lift', [-0.8, REAR_R, 0.6], REAR_D),
    ...wheelBones('wheelRR', 'lift', [0.8, REAR_R, 0.6], REAR_D),
    { id: 'steer', parent: 'lift', at: [0, FRONT_R, -0.95], role: 'steer', sculpt: (s) => { s.c(22, -1, 0, -1, 0, P.TIMBER).c(8, 1, 3, -4, 3, P.WALNUT); } },
    ...wheelBones('wheelFL', 'steer', [-0.76, 0, 0], FRONT_D),
    ...wheelBones('wheelFR', 'steer', [0.76, 0, 0], FRONT_D),
    {
      // Shafts slope up from the axle to the collar.
      id: 'shafts', parent: 'steer', at: [0, 0.06, -0.1], rest: [Math.atan2(HITCH_Y - FRONT_R - 0.06, 2.28), 0, 0],
      sculpt: (s) => { s.pair(8, 8, 0, 0, -38, -1, P.OAK).pair(8, 8, 0, 0, -38, -36, P.BRASS).c(18, 0, 0, -9, -8, P.WALNUT).c(18, 0, 0, -2, 0, P.TIMBER); },
    },
    { id: 'chassis', parent: 'lift', at: [0, BED_Y, 0], role: 'chassis', sculpt: chassis, fade: 0.8 },
    { id: 'canopy', parent: 'chassis', at: [0, 0, 0], shift: [0, 4, 0], sculpt: canopy, fade: 0.9 },
    {
      id: 'lantern', parent: 'chassis', at: [LANTERN_AT[0], LANTERN_AT[1] - BED_Y, LANTERN_AT[2]], motion: { sway: [0.08, 0, 0.05], freq: 0.4 },
      sculpt: (s) => { s.c(2, -1, 0, -1, 0, P.IRON_DARK).c(4, -2, -2, -2, 1, P.BRASS).rc(4, -6, -3, -2, 1, 1, P.LANTERN, 'y').c(4, -7, -7, -2, 1, P.BRASS).c(2, -9, -8, -1, 0, P.SCARLET); },
    },
  ],
  sockets: [
    { id: 'bed', bone: 'chassis', at: [0, CELL, 0.76] },
    { id: 'driver', bone: 'chassis', at: [0, 0.4, -1.13] },
    { id: 'hitch', bone: 'steer', at: [0, HITCH_Y - FRONT_R, -2.32] },
    { id: 'lantern', bone: 'lantern', at: [0, -0.28, -0.3] },
  ],
  lights: [{ socket: 'lantern', color: 0xffa348, intensity: 5, distance: 7 }],
  budget: 6000,
};

// ============================================================================ ox

const OX_LEG = 0.75;
const oxen: EntityDef = {
  id: 'draft_ox',
  name: 'Draft Ox',
  category: 'caravan',
  family: 'quadruped',
  gait: quadrupedGait(OX_LEG, 0.5, 1.6, 0.36),
  bones: quadrupedBones({
    leg: OX_LEG, thigh: 0.5, foreAt: [0.27, -0.62], hindAt: [0.27, 0.62],
    body: (s) => {
      s.rc(14, 10, 22, -9, 9, 3, P.OX).rc(14, 10, 23, -14, -7, 3, P.OX).rc(12, 11, 22, 8, 13, 3, P.OX).c(8, 13, 20, 14, 14, P.OX);
      s.rc(8, 22, 24, -13, -7, 1, P.OX_DARK).c(4, 23, 23, -6, 8, P.OX_DARK);
      s.c(4, 8, 11, -15, -10, P.OX_LIGHT);
      s.dye((_x, y, z, c) => (y <= 11 && c === P.OX ? P.OX_LIGHT : null));
    },
    neckAt: [0, 1.22, -0.82],
    neck: (s) => { s.rc(8, -5, 4, -7, 1, 2, P.OX).c(4, 4, 5, -6, 1, P.OX_DARK).c(4, -8, -5, -5, 0, P.OX_LIGHT); },
    headAt: [0, 0.08, -0.42], headRest: [-0.38, 0, 0],
    head: (s) => {
      s.rc(8, -4, 3, -5, 0, 1, P.OX).c(6, -4, 1, -9, -6, P.OX).c(6, -5, 0, -12, -9, P.MUZZLE);
      s.c(4, 3, 4, -5, -2, P.OX_DARK).decal('-z', 0, -3, ['#....#'], { '#': P.HOOF });
      s.pair(3, 3, 1, 1, -5, -4, P.INK);
      s.pair(4, 6, 0, 1, -2, -1, P.OX_DARK).pair(7, 7, -1, 0, -2, -1, P.OX_DARK);
      // Lyre horns: out, up, and in at the tips.
      s.pair(3, 5, 3, 4, -3, -2, P.HORN).pair(5, 8, 4, 5, -3, -2, P.HORN).pair(8, 9, 5, 8, -3, -2, P.HORN).pair(8, 9, 9, 10, -4, -3, P.HORN).pair(8, 8, 11, 12, -4, -4, P.HORN_TIP);
    },
    tailAt: [0, 1.28, 0.92], tailRest: [0.12, 0, 0],
    tail: (s) => { s.c(2, -11, 0, 0, 1, P.OX_DARK).c(4, -15, -11, -1, 2, P.MANE); },
    foreUpper: (s) => { s.c(4, -6, 1, -2, 2, P.OX).c(4, -6, -5, -2, 1, P.OX); },
    hindUpper: (s) => { s.c(4, -6, 1, -3, 3, P.OX).erase(-2, 1, -6, -4, -3, -3).erase(-2, 1, -6, -5, 3, 3); },
    foreLower: (s) => { s.c(4, -4, 0, -2, 1, P.OX_DARK).c(4, -6, -5, -2, 1, P.HOOF).c(4, -6, -6, -3, -3, P.HOOF); },
    extra: [
      {
        // Yoke beam over the hump, with bows down to the shafts.
        id: 'yoke', parent: 'body', at: [0, 0, -0.62], shift: [0, 0.12, 0],
        sculpt: (s) => {
          s.c(18, 25, 26, -1, 0, P.WALNUT).pair(8, 9, 25, 27, -2, 1, P.TIMBER).pair(8, 8, 16, 24, -1, 0, P.LEATHER_DARK).pair(8, 8, 14, 16, -2, 1, P.BRASS);
          s.c(16, 24, 24, 3, 8, P.CRIMSON).pair(7, 7, 17, 24, 3, 8, P.CRIMSON).pair(7, 7, 17, 17, 3, 8, P.GOLD);
          s.c(2, 27, 28, -1, 0, P.GOLD);
        },
      },
    ],
  }),
  sockets: [harnessSocket(-0.62)],
  budget: 2600,
};

// ============================================================================ mule and horse

/** Half the trunk width both pack animals share, so one set of saddlebags fits both. */
const PACK_HALF = 5;
const MULE_LEG = 0.6875;
/** The knee sits on a whole cell, so the hooves reach the ground exactly. */
const MULE_THIGH = 6 / 11;

const mule: EntityDef = {
  id: 'pack_mule',
  name: 'Pack Mule',
  category: 'caravan',
  family: 'quadruped',
  gait: quadrupedGait(MULE_LEG, MULE_THIGH, 1.8, 0.4),
  gear: ['mule_panniers'],
  bones: quadrupedBones({
    leg: MULE_LEG, thigh: MULE_THIGH, foreAt: [0.19, -0.52], hindAt: [0.19, 0.52],
    body: (s) => {
      s.rc(PACK_HALF * 2, 10, 19, -12, 11, 2, P.MULE).rc(8, 10, 20, -13, -8, 2, P.MULE).c(6, 13, 18, 12, 12, P.MULE);
      s.c(2, 19, 20, -8, 11, P.MULE_DARK).dye((_x, y, _z, c) => (y <= 11 && c === P.MULE ? P.MULE_LIGHT : null));
    },
    neckAt: [0, 1.08, -0.68], neckRest: [0.72, 0, 0],
    neck: (s) => { s.rc(6, -4, 3, -9, 1, 1, P.MULE).c(2, 4, 5, -9, 1, P.MULE_DARK); },
    headAt: [0, 0.06, -0.52], headRest: [-1.12, 0, 0],
    head: (s) => {
      s.rc(6, -3, 3, -5, 1, 1, P.MULE).c(4, -3, 1, -9, -5, P.MULE).c(4, -4, 1, -11, -9, P.MULE_LIGHT);
      s.decal('-z', 0, -2, ['#..#'], { '#': P.HOOF }).pair(2, 2, 1, 1, -4, -3, P.INK);
      // Ears long enough to name the animal from across a field.
      s.pair(1, 2, 4, 9, -1, 0, P.MULE).pair(1, 2, 10, 10, 0, 0, P.MULE_DARK).pair(1, 2, 5, 8, -1, -1, P.MUZZLE);
      s.c(2, 4, 5, -3, -2, P.MULE_DARK);
    },
    tailAt: [0, 1.16, 0.78], tailRest: [0.14, 0, 0],
    tail: (s) => { s.c(2, -8, 0, 0, 1, P.MULE).c(4, -13, -8, -1, 2, P.MULE_DARK); },
    legOdd: 'xz',
    foreUpper: (s) => { s.c(3, -5, 1, -1, 1, P.MULE); },
    hindUpper: (s) => { s.c(3, -5, 2, -1, 2, P.MULE).erase(-1, 1, -5, -4, 2, 2); },
    foreLower: (s) => { s.c(3, -4, 0, -1, 1, P.MULE_DARK).c(3, -5, -5, -1, 1, P.HOOF).c(3, -5, -5, -2, -2, P.HOOF); },
    extra: [{
      id: 'collar', parent: 'body', at: [0, 0, -0.62],
      sculpt: (s) => { s.pair(5, 5, 11, 20, -1, 0, P.LEATHER_DARK).c(10, 21, 21, -1, 0, P.LEATHER_DARK).pair(6, 8, 15, 16, -1, 0, P.BRASS); },
    }],
  }),
  sockets: [harnessSocket(-0.62), { id: 'saddle', bone: 'body', at: [0, 1.25, 0.02] }],
  budget: 2700,
};

const HORSE_LEG = 0.875;
const horse: EntityDef = {
  id: 'courier_horse',
  name: 'Courier Pack-Horse',
  category: 'caravan',
  family: 'quadruped',
  gait: quadrupedGait(HORSE_LEG, 0.5, 2.6, 0.45),
  gear: ['courier_saddlebags'],
  bones: quadrupedBones({
    leg: HORSE_LEG, thigh: 0.5, foreAt: [0.19, -0.6], hindAt: [0.19, 0.6],
    body: (s) => {
      s.rc(PACK_HALF * 2, 13, 22, -13, 13, 2, P.BAY).rc(8, 12, 23, -15, -9, 2, P.BAY).rc(8, 14, 23, 7, 14, 2, P.BAY);
    },
    neckAt: [0, 1.3, -0.72], neckRest: [0.95, 0, 0],
    neck: (s) => { s.rc(6, -5, 3, -5, 1, 1, P.BAY).rc(6, -3, 3, -12, -5, 1, P.BAY).c(2, 4, 5, -13, 0, P.MANE).pair(1, 1, 3, 4, -12, -1, P.MANE); },
    headAt: [0, 0.03, -0.68], headRest: [-1.4, 0, 0],
    head: (s) => {
      s.rc(6, -3, 3, -5, 1, 1, P.BAY).c(4, -3, 1, -10, -5, P.BAY).c(4, -4, 1, -12, -10, P.BAY_DARK);
      s.tint(-1, 0, 1, 3, -12, -5, P.CREAM).decal('-z', 0, -2, ['#..#'], { '#': P.INK }).pair(2, 2, 1, 1, -4, -3, P.INK);
      s.pair(1, 2, 4, 6, -1, 0, P.BAY).pair(1, 1, 7, 7, -1, 0, P.BAY_DARK).c(2, 4, 5, -4, 0, P.MANE).c(2, 3, 4, -6, -5, P.MANE);
      // Bridle.
      s.tint(-3, 2, -3, 3, -5, -5, P.CRIMSON).tint(-2, 1, -4, 1, -9, -9, P.CRIMSON);
    },
    tailAt: [0, 1.4, 0.9], tailRest: [0.35, 0, 0], tailMotion: { sway: [0.08, 0, 0.16], freq: 0.4, stream: 0.3 },
    tail: (s) => { s.c(2, -4, 0, 0, 1, P.MANE).c(4, -14, -3, -1, 2, P.MANE).c(2, -17, -15, 0, 1, P.MANE); },
    legOdd: 'xz',
    foreUpper: (s) => { s.c(3, -7, 1, -1, 1, P.BAY); },
    hindUpper: (s) => { s.c(3, -7, 2, -1, 3, P.BAY).erase(-1, 1, -7, -4, 2, 3).erase(-1, 1, -3, -2, 3, 3); },
    foreLower: (s) => { s.c(3, -4, 0, -1, 1, P.BAY_DARK).c(3, -5, -4, -1, 1, P.CREAM).c(3, -7, -6, -1, 1, P.HOOF).c(3, -7, -7, -2, -2, P.HOOF); },
  }),
  sockets: [harnessSocket(-0.62), { id: 'saddle', bone: 'body', at: [0, 1.4375, 0.02] }],
  budget: 2600,
};

export const CARAVAN: readonly EntityDef[] = [merchantCart, oxen, mule, horse];
