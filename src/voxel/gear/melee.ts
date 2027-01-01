/** The six melee classes, each a function of a material swatch. */
import type { BoneDef, Sculpt, SocketDef } from '../entities/schema';
import * as C from './palette';
import type { MaterialSwatch } from './palette';
import { part, type GearPart, type WeaponClass } from './schema';

/** Blades are three cells thick squeezed flat: a raised ridge over a thin, crisp edge. */
const FLAT = [0.42, 1, 1] as const;
const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });

export interface MeleeModel {
  name: string;
  parts: (m: MaterialSwatch) => GearPart[];
  aim: number;
  dangles?: readonly string[];
  budget: number;
}

/** Cord-wrapped grip, one cell thick, spanning y0..y1. */
const wrapped = (s: Sculpt, y0: number, y1: number, m: MaterialSwatch, z0 = 0, z1 = 0): Sculpt => s.box(0, 0, y0, y1, z0, z1, (_x, y) => ((y - y0) % 3 === 2 ? m.wrap : m.grip));

const tassel = (parent: string, y: number, z: number, length: number, m: MaterialSwatch): BoneDef =>
  part('tassel', parent, (s) => {
    s.box(0, 0, -2, 0, 0, 0, m.wrap).c(1, -3, -3, -1, 1, m.gem).c(3, -3, -3, 0, 0, m.gem);
    s.c(3, -3 - length, -4, 0, 0, m.tassel).c(1, -3 - length, -4, -1, 1, m.tassel).tint(-1, 1, -3 - length, -3 - length, -1, 1, m.tasselDark);
  }, { at: [0, y, z], scale: [0.62, 0.8, 0.62], motion: { sway: [0.16, 0, 0.1], freq: 0.55 } });

// ============================================================================ jian

const jian = (m: MaterialSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -3, 2, m).c(3, -5, -4, -1, 1, m.guard).c(1, -6, -6, 0, 0, m.trim).tint(-1, 1, -5, -5, 0, 0, m.gem);
      // Swept cloud guard.
      s.c(3, 3, 3, -2, 2, m.guard).box(0, 0, 4, 4, -3, -2, m.trim).box(0, 0, 4, 4, 2, 3, m.trim).box(0, 0, 5, 5, -3, -3, m.trim).box(0, 0, 5, 5, 3, 3, m.trim).c(3, 4, 4, 0, 0, m.gem);
    }),
    part('blade', 'grip', (s) => {
      s.c(1, 4, 20, -1, 1, m.edge).c(3, 4, 19, 0, 0, m.body).c(1, 21, 23, 0, 0, m.edge);
      s.tint(-1, 1, 5, 14, 0, 0, m.fuller).tint(-1, 1, 6, 6, 0, 0, m.inlay);
    }, { scale: [0.42, 1, 0.82] }),
    tassel('grip', -0.36, 0, 5, m),
  ],
  sockets: [socket('base', 0.28), socket('tip', 1.5)],
}];

// ============================================================================ twin daggers

const dagger = (m: MaterialSwatch, hand: 'R' | 'L'): GearPart => ({
  hand,
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -2, 2, m).c(3, -3, -3, -1, 1, m.guard).c(1, -4, -4, 0, 0, m.gem);
      // A hooked knuckle guard in front, a thumb rest behind.
      s.c(3, 3, 3, -1, 1, m.guard).box(0, 0, 3, 3, -3, -2, m.trim).box(0, 0, 2, 2, -3, -3, m.trim).box(0, 0, 4, 4, 2, 2, m.trim);
    }),
    part('blade', 'grip', (s) => {
      s.c(1, 0, 3, -1, 1, m.edge).c(3, 0, 3, 0, 0, m.fuller).c(1, 0, 3, 1, 1, m.spine).c(1, 3, 3, -2, -2, m.edge);
    }, { at: [0, 0.25, 0], scale: FLAT }),
    part('point', 'blade', (s) => {
      s.c(1, 0, 2, -1, 0, m.edge).c(1, 0, 1, -2, -2, m.edge).c(3, 0, 1, 0, 0, m.inlay).c(1, 0, 3, 1, 1, m.spine).c(1, 3, 3, 0, 0, m.edge).c(1, 4, 5, 1, 1, m.edge);
    }, { at: [0, 0.235, 0.01], rest: [0.32, 0, 0], scale: FLAT }),
  ],
  sockets: [socket('base', 0.25), socket('tip', 0.36, 0.06, 'point')],
});

// ============================================================================ dao

const dao = (m: MaterialSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -4, 2, m).disc('y', 3, 3, 5, m.guard).c(1, 3, 3, -3, 3, m.trim);
      // Ring pommel.
      s.disc('x', 0, 0, 5, m.trim, 3, -6.5, 0).set(0, -5, 0, m.guard);
    }),
    part('blade', 'grip', (s) => { s.c(3, 0, 8, 0, 0, m.body).c(1, 0, 8, -1, -1, m.edge).c(3, 0, 8, 1, 1, m.spine).tint(-1, 1, 1, 8, 0, 0, m.fuller); }, { at: [0, 0.25, 0], scale: FLAT }),
    part('belly', 'blade', (s) => {
      s.c(3, 0, 6, -1, 0, m.body).c(1, 0, 6, -2, -2, m.edge).c(1, 2, 6, -3, -3, m.edge).c(3, 2, 6, -2, -2, m.body).c(3, 0, 6, 1, 1, m.spine).tint(-1, 1, 0, 4, 0, 0, m.fuller);
    }, { at: [0, 0.53, 0], rest: [0.17, 0, 0], scale: FLAT }),
    part('point', 'belly', (s) => {
      s.c(3, 0, 3, -1, 0, m.body).c(1, 0, 2, -3, -2, m.edge).c(1, 3, 3, -2, -2, m.edge).c(1, 4, 4, -1, 0, m.edge).c(3, 0, 4, 1, 1, m.spine).c(1, 5, 5, 0, 1, m.edge).c(1, 6, 7, 1, 1, m.edge).tint(-1, 1, 1, 1, 0, 0, m.inlay);
    }, { at: [0, 0.41, 0], rest: [0.2, 0, 0], scale: FLAT }),
    tassel('grip', -0.56, 0, 3, m),
  ],
  sockets: [socket('base', 0.28), socket('tip', 0.48, 0.06, 'point')],
}];

// ============================================================================ greatsword

const greatsword = (m: MaterialSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -10, 2, m).c(3, -12, -11, -1, 1, m.guard).c(1, -13, -13, 0, 0, m.trim).c(3, -4, -4, 0, 0, m.trim).c(1, -4, -4, -1, 1, m.trim);
      // Beast-browed block guard.
      s.c(3, 3, 4, -3, 3, m.guard).c(3, 5, 5, -2, 2, m.guard).c(3, 3, 3, -4, -4, m.trim).c(3, 3, 3, 4, 4, m.trim).c(3, 4, 4, -1, 1, m.trim).c(3, 4, 4, 0, 0, m.gem);
    }),
    part('blade', 'grip', (s) => {
      // The point is one clean slant from the edge up to the back.
      for (let z = -3; z <= 2; z++) {
        const top = 27 + z + (z === 2 ? 1 : 0), ground = z < -1;
        s.c(1, z === -3 ? 8 : 5, top, z, z, m.edge);
        if (!ground) s.c(3, 5, top - 2, z, z, z === 2 ? m.spine : m.body);
      }
      // Weight-saving groove, three ring holes along the back.
      s.tint(-1, 1, 8, 22, 1, 1, m.fuller).tint(-1, 1, 7, 7, 0, 1, m.inlay).tint(-1, 1, 24, 24, 0, 1, m.inlay);
    }, { scale: [0.62, 1, 1] }),
    part('rings', 'grip', (s) => { for (const y of [13, 18, 23]) s.box(-1, 1, y, y + 1, 3, 3, m.trim).erase(0, 0, y, y, 3, 3); }),
  ],
  sockets: [socket('base', 0.4), socket('tip', 1.9, 0.12), socket('offhand', -0.44)],
}];

// ============================================================================ spear

const spear = (m: MaterialSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      s.box(0, 0, -11, 23, 0, 0, m.shaft).box(0, 0, -2, 2, 0, 0, (_x, y) => (y % 2 === 0 ? m.wrap : m.grip));
      for (const y of [-7, 9, 16]) s.set(0, y, 0, m.shaftBand);
      s.c(3, -12, -11, 0, 0, m.guard).c(1, -12, -11, -1, 1, m.guard).c(1, -13, -13, 0, 0, m.trim);
      s.c(3, 23, 24, 0, 0, m.guard).c(1, 23, 24, -1, 1, m.guard).c(1, 25, 25, 0, 0, m.trim).tint(-1, 1, 24, 24, -1, 1, m.inlay);
    }),
    part('head', 'grip', (s) => {
      // Willow leaf with a standing midrib.
      s.c(1, 25, 26, -1, 1, m.edge).c(1, 27, 30, -2, 2, m.edge).c(1, 31, 32, -1, 1, m.edge).c(1, 33, 35, 0, 0, m.edge);
      s.c(1, 26, 31, -1, 1, m.body).c(3, 25, 32, 0, 0, m.spine).tint(-1, 1, 27, 30, 0, 0, m.fuller);
    }, { scale: [0.55, 1, 0.9] }),
    part('horsehair', 'grip', (s) => {
      s.disc('y', -1, 0, 3, C.HORSEHAIR).disc('y', -4, -2, 4.3, (x, y, z) => ((x + z + y) & 1 ? C.HORSEHAIR : C.HORSEHAIR_DARK), 1.1);
      for (const [x, z] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) s.set(x, -5, z, C.HORSEHAIR_DARK);
    }, { at: [0, 1.4, 0], motion: { sway: [0.07, 0, 0.07], freq: 0.6 } }),
  ],
  sockets: [socket('base', 1.56), socket('tip', 2.24), socket('offhand', 0.62)],
}];

// ============================================================================ staff

const staff = (m: MaterialSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      s.box(0, 0, -11, 18, 0, 0, m.shaft).box(0, 0, -2, 2, 0, 0, (_x, y) => (y % 2 === 0 ? m.wrap : m.grip)).box(0, 0, 7, 11, 0, 0, (_x, y) => (y % 2 === 0 ? m.wrap : m.grip));
      // Iron-shod ends: a stepped cap with a collar and a stud.
      for (const [cap, inner, tip] of [[-12, -10, -13], [19, 17, 20]]) {
        s.disc('y', Math.min(cap, inner), Math.max(cap, inner), 3.3, m.guard).set(0, tip, 0, m.trim);
        s.disc('y', inner, inner, 3.3, m.trim).tint(-1, 1, cap, cap, -1, 1, m.trim).tint(-1, 1, (cap + inner) / 2, (cap + inner) / 2, 0, 0, m.gem).tint(0, 0, (cap + inner) / 2, (cap + inner) / 2, -1, 1, m.gem);
      }
      for (const y of [-6, 14]) s.set(0, y, 0, m.shaftBand);
    }, { scale: [1.1, 1, 1.1] }),
  ],
  sockets: [socket('base', 1.06), socket('tip', 1.3), socket('offhand', 0.56)],
}];

export const MELEE: Readonly<Record<WeaponClass, MeleeModel>> = {
  jian: { name: 'Jian', parts: jian, aim: 0.72, dangles: ['tassel'], budget: 620 },
  twin_daggers: { name: 'Twin Spirit Daggers', parts: (m) => [dagger(m, 'R'), dagger(m, 'L')], aim: 0.5, budget: 800 },
  dao: { name: 'Ring-Guard Dao', parts: dao, aim: 0.8, dangles: ['tassel'], budget: 800 },
  greatsword: { name: 'Zhanmadao', parts: greatsword, aim: 0.95, budget: 700 },
  spear: { name: 'Red-Tassel Spear', parts: spear, aim: 1.25, budget: 700 },
  staff: { name: 'Bo Staff', parts: staff, aim: 1.25, budget: 600 },
};
