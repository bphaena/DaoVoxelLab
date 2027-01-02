/**
 * The townsfolk who play the life clips: 1.8 tall, feet at y = 0, facing -Z, with elbows, knees, a
 * hand that opens and a face that blinks and laughs. Pure data.
 *
 * Every joint sits where the pose layer expects it (`RIG` in `src/combat/anim/pose.ts`). A tunic or
 * robe is cut in shells that ride on the thighs and shins, so it sits down and steps with its wearer.
 */
import { RIG } from '../../combat/anim/pose';
import * as P from '../entities/palette';
import type { BoneDef, EntityDef, Sculpt, SocketDef, Vec3 } from '../entities/schema';

export const PELVIS_Y = RIG.leanY;
export const HIP_X = 0.115;
export const HIP_Y = RIG.hipY;
/** The neck's pivot, above the waist's. */
export const NECK_UP = 1.45 - RIG.waistY;
export const THIGH = 0.41;
export const SHIN = 0.37;
export const ANKLE = HIP_Y - THIGH - SHIN;
/** From the ankle forward to the ball of the foot: what a raised heel turns about. */
export const BALL = 0.12;
/** The middle of the lips, from the neck's pivot. */
export const MOUTH: [number, number, number] = [0, 0.062, -0.185];
/** Hip joint to the underside of a seated thigh, robe and all. */
export const SEAT_PAD = 0.12;

export type Hat = 'bun' | 'twin_buns' | 'kerchief' | 'headband' | 'scholar' | 'helm' | 'flat_cap';

export interface Look {
  id: string;
  name: string;
  skin: number;
  hair: number;
  cloth: number;
  shade: number;
  trim: number;
  trouser: number;
  boot: number;
  hat: Hat;
  /** The colour of the hat, kerchief, ribbon or band. */
  hatColor: number;
  sleeve: 'long' | 'rolled' | 'bare';
  /** 'tunic' ends above the knee, 'robe' at the shin. */
  hem: 'tunic' | 'robe';
  apron?: { main: number; trim: number };
  beard?: number;
  armour?: boolean;
}

const SKIN = P.SKIN, TAN = P.SKIN_TAN;
export const LOOKS: readonly Look[] = [
  { id: 'room_steward', name: 'Room Steward', skin: SKIN, hair: P.HAIR, cloth: 0x3c6c86, shade: 0x2b5067, trim: P.CREAM, trouser: 0x2c3644, boot: P.BOOT, hat: 'twin_buns', hatColor: P.SCARLET, sleeve: 'long', hem: 'robe', apron: { main: P.CREAM, trim: 0xd8a9a0 } },
  { id: 'inn_host', name: 'Inn Host', skin: SKIN, hair: P.HAIR_BROWN, cloth: 0x4f7a52, shade: 0x38583c, trim: P.GOLD, trouser: 0x3a3430, boot: P.BOOT, hat: 'kerchief', hatColor: 0x35606a, sleeve: 'rolled', hem: 'tunic', apron: { main: P.LINEN, trim: P.LINEN_DARK } },
  { id: 'villager_russet', name: 'Villager in Russet', skin: TAN, hair: P.HAIR, cloth: 0xa8502f, shade: 0x7b3520, trim: 0xe8c98a, trouser: 0x4a3b30, boot: P.LEATHER_DARK, hat: 'headband', hatColor: 0xe8c98a, sleeve: 'long', hem: 'tunic', beard: P.HAIR },
  { id: 'villager_plum', name: 'Villager in Plum', skin: SKIN, hair: P.HAIR_BROWN, cloth: 0x7a4a78, shade: 0x593458, trim: 0xf0c977, trouser: 0x3a3040, boot: P.BOOT, hat: 'bun', hatColor: P.GOLD, sleeve: 'long', hem: 'tunic' },
  { id: 'blacksmith', name: 'Blacksmith', skin: TAN, hair: P.HAIR, cloth: 0x6a5b52, shade: 0x4d413a, trim: P.RUST, trouser: 0x3a332f, boot: P.BOOT, hat: 'headband', hatColor: P.CRIMSON, sleeve: 'bare', hem: 'tunic', apron: { main: P.LEATHER, trim: P.LEATHER_LIGHT }, beard: P.HAIR },
  { id: 'carpenter', name: 'Carpenter', skin: TAN, hair: P.HAIR_GREY, cloth: 0xd9a441, shade: 0xa97a28, trim: P.CREAM, trouser: 0x4f5f4a, boot: P.LEATHER_DARK, hat: 'flat_cap', hatColor: 0x5b6f8c, sleeve: 'rolled', hem: 'tunic', beard: P.HAIR_GREY },
  { id: 'scholar', name: 'Scholar', skin: SKIN, hair: P.HAIR, cloth: P.CREAM, shade: P.CREAM_SHADE, trim: P.INDIGO, trouser: 0x35405a, boot: P.BOOT, hat: 'scholar', hatColor: P.INDIGO, sleeve: 'long', hem: 'robe' },
  { id: 'town_guard', name: 'Town Guard', skin: SKIN, hair: P.HAIR, cloth: P.CRIMSON, shade: P.CRIMSON_DARK, trim: P.BRASS, trouser: P.TROUSER, boot: P.BOOT, hat: 'helm', hatColor: P.STEEL_DARK, sleeve: 'long', hem: 'tunic', armour: true },
];

type Sculptor = (s: Sculpt) => void;
const mixHex = (a: number, b: number, k: number): number => [16, 8, 0].reduce((n, sh) => n | (Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k) << sh), 0);

// ============================================================================ head

const HEAD_SCALE: Vec3 = [0.7, 0.71, 0.7];

const head = (l: Look): Sculptor => (s) => {
  const { skin, hair } = l, shade = mixHex(skin, 0x8a4a30, 0.3);
  s.c(4, -2, -1, -2, 1, shade);
  s.c(6, 0, 0, -4, 2, skin).c(8, 1, 5, -4, 3, skin).pair(4, 4, 2, 3, -1, 0, skin);
  // Hair: a cap down to the nape, and a fringe off the brow.
  s.rc(8, 6, 6, -4, 3, 1, hair, 'y').rc(8, 7, 7, -4, 3, 2, hair, 'y').c(8, 4, 5, 0, 3, hair).c(6, 1, 6, 3, 4, hair).c(6, 0, 0, 2, 3, hair);
  s.pair(2, 3, 5, 6, -5, -5, hair).c(8, 6, 6, -5, -5, hair).pair(3, 3, 4, 5, -4, -3, hair);
  s.decal('-z', 0, 1, ['##..##', 'w#..#w', '......'], { '#': P.INK, w: 0xfbf7ee });
  // A little colour in the cheeks, and the mouth.
  const blush = mixHex(skin, 0xe0705c, 0.35);
  s.decal('-z', 0, 1, ['b..mm..b'], { b: blush, m: 0xb5604a });
  if (l.beard !== undefined) {
    s.c(6, -1, 0, -5, -4, l.beard).c(4, -2, -2, -5, -4, l.beard).pair(3, 3, 0, 2, -4, -2, l.beard).pair(1, 2, 1, 1, -5, -5, l.beard);
  }
};

const hats: Record<Hat, (l: Look) => Sculptor> = {
  bun: (l) => (s) => { s.c(4, 8, 8, -1, 2, l.hatColor).c(4, 9, 11, -1, 2, l.hair).c(2, 12, 12, 0, 1, l.hair).box(-5, 4, 10, 10, 0, 0, l.hatColor); },
  twin_buns: (l) => (s) => { s.pair(2, 5, 7, 9, 0, 3, l.hair).pair(3, 4, 10, 10, 1, 2, l.hair).pair(2, 5, 7, 7, -1, -1, l.hatColor).pair(5, 5, 3, 6, 1, 1, l.hatColor).pair(5, 5, 4, 4, 2, 2, l.hatColor); },
  kerchief: (l) => (s) => { s.rc(10, 6, 7, -5, 4, 1, l.hatColor, 'y').rc(8, 8, 8, -4, 3, 1, l.hatColor, 'y').c(10, 5, 5, 0, 4, l.hatColor).c(4, 3, 5, 5, 5, l.hatColor).pair(1, 2, 1, 2, 5, 5, l.hatColor); },
  headband: (l) => (s) => { s.rc(10, 5, 5, -6, 4, 1, l.hatColor, 'y').pair(1, 1, 2, 4, 5, 5, l.hatColor).c(4, 8, 9, 0, 3, l.hair).c(2, 10, 10, 1, 2, l.hair); },
  scholar: (l) => (s) => { s.rc(10, 6, 8, -5, 4, 1, l.hatColor, 'y').c(8, 9, 11, -1, 3, l.hatColor).c(8, 9, 9, -3, -2, l.hatColor).c(2, 7, 7, -6, -6, P.JADE_LIGHT).pair(2, 3, -1, 6, 5, 5, l.hatColor).pair(2, 3, -1, -1, 5, 5, P.JADE); },
  helm: (l) => (s) => {
    s.rc(10, 6, 7, -5, 4, 1, l.hatColor, 'y').rc(8, 8, 9, -4, 3, 1, l.hatColor, 'y').c(4, 10, 10, -2, 1, l.hatColor).rc(12, 5, 5, -6, 5, 1, P.BRASS, 'y');
    s.pair(5, 5, 0, 4, -2, 4, l.hatColor).c(10, 0, 4, 5, 5, l.hatColor).c(2, 11, 11, -1, 0, P.BRASS).c(2, 12, 15, -1, 0, P.SCARLET).c(2, 13, 15, 1, 2, P.SCARLET);
  },
  flat_cap: (l) => (s) => { s.rc(10, 6, 7, -5, 4, 1, l.hatColor, 'y').rc(8, 8, 8, -4, 3, 1, l.hatColor, 'y').c(8, 5, 5, -7, -5, mixHex(l.hatColor, 0, 0.25)).c(2, 9, 9, -1, 0, P.CREAM); },
};

/** Plates a hair's breadth off the face: closed eyes, and an open mouth. */
const lids = (l: Look): Sculptor => (s) => { s.pair(1, 2, 3, 3, 0, 0, l.skin).pair(1, 2, 2, 2, 0, 0, P.INK); };
const openMouth: Sculptor = (s) => { s.c(4, 1, 1, 0, 0, 0xfbf7ee).c(4, 0, 0, 0, 0, 0x7a1f22).c(2, -1, -1, 0, 0, 0xd8605c); };

// ============================================================================ trunk

const torso = (l: Look): Sculptor => (s) => {
  for (const [w, y0, y1, z0, z1] of [[8, 0, 4, -2, 2], [10, 5, 8, -3, 2], [8, 9, 9, -2, 2]] as const) s.rc(w, y0, y1, z0, z1, 1, l.cloth, 'y');
  s.c(6, 10, 10, -2, 2, l.trim).c(4, 10, 10, -1, 1, l.skin);
  // Left lapel over the right, down to the belt.
  s.decal('-z', 0, 0, ['tt...t', '.tt..t', '..tt.t', '...tt.', '....tt', '....t.', '....t.', '....t.'], { t: l.trim });
  if (l.armour) {
    s.rc(10, 2, 8, -4, 3, 1, P.STEEL_DARK, 'y').pair(3, 4, 9, 9, -3, 2, P.BRASS).c(8, 1, 1, -3, 2, P.BRASS);
    for (const y of [3, 5, 7]) s.tint(-5, 4, y, y, -4, 3, P.STEEL);
    s.decal('-z', 0, 4, ['.gg.', 'gGGg', 'gGGg', '.gg.'], { g: P.BRASS, G: P.GOLD_LIGHT });
  }
  if (l.apron) {
    s.c(6, 0, 7, -4, -4, l.apron.main).tint(-3, 2, 7, 7, -4, -4, l.apron.trim).pair(2, 2, 8, 9, -4, -3, l.apron.trim);
    s.pair(1, 2, 8, 9, 3, 3, l.apron.trim).c(4, 0, 2, 3, 3, l.apron.trim);
  }
};
const belt = (l: Look): Sculptor => (s) => {
  s.rc(10, -2, 0, -4, 3, 1, l.apron ? l.apron.trim : l.trim, 'y');
  if (!l.apron) s.box(-4, -3, -3, 0, -5, -5, l.trim);
};
const hips = (l: Look): Sculptor => (s) => { s.rc(10, -3, 1, -3, 2, 1, l.shade, 'y'); };

// ============================================================================ limbs

const upperArm = (l: Look): Sculptor => (s) => {
  const bare = l.sleeve === 'bare';
  s.c(3, -7, 1, -1, 1, bare ? l.skin : l.cloth);
  if (bare) s.disc('y', -5, -3, 5, l.skin);
  s.disc('y', -2, 0, 5, l.cloth).tint(-2, 2, -2, -2, -2, 2, l.trim);
  if (l.armour) s.disc('y', -2, 1, 5, P.STEEL_DARK).tint(-2, 2, -2, -2, -2, 2, P.BRASS);
};
const foreArm = (l: Look): Sculptor => (s) => {
  if (l.sleeve === 'long') {
    s.c(3, -2, 1, -1, 1, l.cloth).disc('y', -5, -2, 5, l.cloth).disc('y', -6, -6, 5, l.trim).c(3, -7, -7, -1, 1, l.skin);
    if (l.armour) s.disc('y', -6, -2, 5, P.STEEL_DARK).tint(-2, 2, -6, -6, -2, 2, P.BRASS).tint(-2, 2, -2, -2, -2, 2, P.BRASS);
  } else {
    s.c(3, -7, 1, -1, 1, l.skin);
    if (l.sleeve === 'rolled') s.disc('y', -2, 0, 5, l.trim);
    else s.c(3, -7, -5, -1, 1, P.LEATHER_DARK);
  }
};
/** A closed hand round something that runs along z. */
const fist = (l: Look, side: 1 | -1): Sculptor => (s) => {
  const line = mixHex(l.skin, 0x8a4a30, 0.25);
  s.box(-1, 1, -2, 1, -2, 1, l.skin).tint(-1, 1, -2, -1, -1, -1, line).tint(-1, 1, -2, -1, 1, 1, line);
  s.box(-2 * side, -2 * side, -1, 0, -2, -1, l.skin);
};
/** The same hand laid open: fingers straight on from the arm, thumb up. */
const palm = (l: Look, side: 1 | -1): Sculptor => (s) => {
  const line = mixHex(l.skin, 0x8a4a30, 0.25);
  s.box(-1, 0, -5, 1, -2, 1, l.skin).tint(-1, 0, -5, -3, -1, -1, line).tint(-1, 0, -5, -3, 1, 1, line).box(-1, 0, -2, 0, -3, -3, l.skin);
  if (side < 0) s.box(1, 1, -1, 1, -1, 0, l.skin);
};

const thigh = (l: Look): Sculptor => (s) => {
  s.c(3, -9, 0, -1, 1, l.trouser);
  // The robe's shell, down to the knee and over it.
  s.c(5, -8, 1, -2, 2, l.cloth);
  if (l.hem === 'tunic') s.tint(-2, 2, -8, -8, -2, 2, l.trim).erase(-2, 2, -8, -8, -1, 1).c(3, -8, -8, -1, 1, l.trouser);
  if (l.apron) s.c(5, -7, 1, -3, -3, l.apron.main).tint(-2, 2, -7, -7, -3, -3, l.apron.trim);
  if (l.armour) { s.c(5, -5, 1, -3, -3, P.STEEL_DARK); for (const y of [-5, -2]) s.tint(-2, 2, y, y, -3, -3, P.BRASS); }
};
const shin = (l: Look): Sculptor => (s) => {
  s.c(3, -3, 1, -1, 1, l.trouser).disc('y', -4, -2, 5, l.trouser).c(3, -8, -5, -1, 1, l.boot);
  if (l.hem === 'robe') s.c(5, -5, 0, -2, 2, l.cloth).tint(-2, 2, -5, -5, -2, 2, l.trim).c(3, 1, 1, -1, 1, l.cloth);
};
const shoe = (l: Look): Sculptor => (s) => { s.c(3, -1, 0, -2, 1, l.boot).c(3, -1, -1, -5, -3, l.boot).c(3, -2, -2, -5, 1, P.INK).c(1, 0, 0, -3, -3, l.trim); };

// ============================================================================ the figure

const LIMB: Vec3 = [0.72, 0.76, 0.74], HAND: Vec3 = [0.74, 0.62, 0.68], PALM: Vec3 = [0.62, 0.62, 0.68];

function side(l: Look, k: 1 | -1): BoneDef[] {
  const S = k > 0 ? 'R' : 'L';
  return [
    { id: `arm${S}`, parent: 'waist', at: [k * RIG.shoulderX, RIG.shoulderY, 0], odd: 'xz', scale: LIMB, sculpt: upperArm(l), fade: 0.92 },
    { id: `fore${S}`, parent: `arm${S}`, at: [0, -RIG.upperArm, 0], odd: 'xz', scale: [0.72, 0.66, 0.72], sculpt: foreArm(l) },
    { id: `hand${S}`, parent: `fore${S}`, at: [0, -RIG.foreArm, 0] },
    { id: `fist${S}`, parent: `hand${S}`, at: [0, 0, 0], odd: 'x', scale: HAND, sculpt: fist(l, k) },
    { id: `palm${S}`, parent: `hand${S}`, at: [0, 0, 0], scale: PALM, sculpt: palm(l, k) },
  ];
}
function leg(l: Look, k: 1 | -1): BoneDef[] {
  const S = k > 0 ? 'R' : 'L';
  return [
    { id: `leg${S}`, parent: 'pelvis', at: [k * HIP_X, HIP_Y - PELVIS_Y, 0], odd: 'xz', scale: [0.735, 0.76, 0.74], sculpt: thigh(l), fade: 0.9 },
    { id: `shin${S}`, parent: `leg${S}`, at: [0, -THIGH, 0], odd: 'xz', scale: [0.7, 0.76, 0.7], sculpt: shin(l), fade: 0.92 },
    { id: `foot${S}`, parent: `shin${S}`, at: [0, -SHIN, 0], odd: 'xz', shift: [0, 0.2, 0], scale: [0.76, 0.76, 0.76], sculpt: shoe(l) },
  ];
}

export function folkBones(l: Look): BoneDef[] {
  return [
    { id: 'pelvis', at: [0, PELVIS_Y, 0], scale: [0.72, 0.72, 0.78], sculpt: hips(l) },
    ...leg(l, -1), ...leg(l, 1),
    { id: 'waist', parent: 'pelvis', at: [0, RIG.waistY - PELVIS_Y, 0], scale: [0.76, 0.75, 0.76], sculpt: torso(l), fade: 0.92 },
    { id: 'belt', parent: 'waist', at: [0, 0.005, 0], scale: [0.67, 0.68, 0.68], sculpt: belt(l) },
    ...side(l, -1), ...side(l, 1),
    { id: 'head', parent: 'waist', at: [0, NECK_UP, 0], scale: HEAD_SCALE, sculpt: head(l) },
    { id: 'hat', parent: 'head', at: [0, 0, 0], scale: [HEAD_SCALE[0] * 1.01, HEAD_SCALE[1], HEAD_SCALE[2] * 1.01], sculpt: hats[l.hat](l) },
    { id: 'lids', parent: 'head', at: [0, 0, -0.179], odd: 'z', scale: [0.7, 0.71, 0.12], sculpt: lids(l) },
    { id: 'mouth', parent: 'head', at: [0, 0.03, l.beard === undefined ? -0.179 : -0.222], odd: 'z', scale: [0.6, 0.6, 0.12], sculpt: openMouth },
  ];
}

const SOCKETS: readonly SocketDef[] = [
  { id: 'head', bone: 'head', at: [0, 0, 0] },
  { id: 'torso', bone: 'waist', at: [0, 0.9 - RIG.waistY, 0] },
  { id: 'back', bone: 'waist', at: [0, 1.2 - RIG.waistY, 0.16] },
  { id: 'handL', bone: 'handL', at: [0, 0, 0] },
  { id: 'handR', bone: 'handR', at: [0, 0, 0] },
];

export const FOLK: readonly EntityDef[] = LOOKS.map((l): EntityDef => ({
  id: l.id, name: l.name, category: 'reference', family: 'humanoid',
  gait: { leg: HIP_Y, thigh: THIGH / HIP_Y, swing: 0.5, speed: 1.6 },
  bones: folkBones(l), sockets: SOCKETS, budget: 3200,
}));
export function getFolk(id: string): EntityDef {
  const d = FOLK.find((f) => f.id === id);
  if (!d) throw new Error(`no such townsperson '${id}'`);
  return d;
}
