/** Wilderness spawns: the wolf and the spirit boar. */
import type { EntityDef } from '../schema';
import { hash } from '../schema';
import * as P from '../palette';
import { quadrupedBones, quadrupedGait } from './quadruped';

const WOLF_LEG = 0.5;
const wolf: EntityDef = {
  id: 'wilderness_wolf',
  name: 'Wilderness Wolf',
  category: 'beast',
  family: 'quadruped',
  gait: quadrupedGait(WOLF_LEG, 0.5, 2.2, 0.5),
  bones: quadrupedBones({
    leg: WOLF_LEG, thigh: 0.5, foreAt: [0.15, -0.42], hindAt: [0.15, 0.44],
    body: (s) => {
      // Deep chest, tucked waist, lean hips.
      s.rc(8, 6, 13, -11, -3, 2, P.WOLF).rc(6, 8, 13, -3, 5, 1, P.WOLF).rc(8, 7, 13, 5, 9, 2, P.WOLF);
      s.c(4, 13, 13, -10, 8, P.WOLF_DARK).c(6, 13, 14, -11, -5, P.WOLF_DARK).c(2, 14, 14, -5, 6, P.WOLF_DARK).pair(1, 2, 15, 15, -9, -9, P.WOLF_DARK).pair(1, 2, 15, 15, -6, -6, P.WOLF_DARK);
      s.dye((_x, y, _z, c) => (y <= 7 && c === P.WOLF ? P.WOLF_LIGHT : null));
    },
    neckAt: [0, 0.76, -0.56], neckRest: [0.5, 0, 0],
    neck: (s) => { s.rc(8, -4, 3, -4, 1, 2, P.WOLF).c(4, 3, 4, -4, 1, P.WOLF_DARK).c(4, -5, -4, -5, 0, P.WOLF_LIGHT).c(4, -3, -1, -5, -5, P.WOLF_LIGHT); },
    headAt: [0, 0.08, -0.28], headRest: [-0.62, 0, 0],
    head: (s) => {
      s.c(6, -2, 2, -5, 0, P.WOLF).c(4, 3, 3, -4, 0, P.WOLF_DARK).c(4, -2, -1, -10, -6, P.WOLF_LIGHT).c(2, 0, 0, -10, -6, P.WOLF).c(2, 0, 0, -11, -11, P.INK).c(2, -1, -1, -11, -11, P.WOLF_LIGHT);
      // Cheek ruffs, pricked triangular ears.
      s.pair(3, 3, -2, 0, -3, 0, P.WOLF_LIGHT).pair(1, 2, 3, 4, -2, -1, P.WOLF).pair(2, 2, 5, 6, -2, -1, P.WOLF_DARK).pair(1, 1, 5, 5, -1, -1, P.WOLF_DARK).pair(1, 1, 4, 4, -2, -2, P.MUZZLE);
      s.decal('-z', 0, 1, ['.#..#.'], { '#': P.EYE_AMBER }).pair(1, 1, -3, -3, -9, -9, P.CREAM);
      s.pair(2, 2, 1, 1, -5, -5, P.EYE_AMBER);
    },
    tailAt: [0, 0.8, 0.58], tailRest: [0.62, 0, 0], tailMotion: { sway: [0.05, 0.2, 0], freq: 0.6, stream: -0.2 },
    // Authored straight back, drooping by its rest angle.
    tail: (s) => { s.c(2, -1, 0, 0, 2, P.WOLF).rc(4, -2, 1, 3, 9, 1, P.WOLF).c(2, -1, 0, 10, 12, P.WOLF_LIGHT).tint(-2, 1, 1, 1, 0, 9, P.WOLF_DARK); },
    foreUpper: (s) => { s.pair(0, 1, -4, 1, -2, 1, P.WOLF).erase(-2, 1, -4, -3, 1, 1); },
    hindUpper: (s) => { s.pair(0, 1, -4, 2, -2, 2, P.WOLF).erase(-2, 1, -4, -3, -2, -2); },
    foreLower: (s) => { s.pair(0, 0, -4, 0, -1, 0, P.WOLF_LIGHT).pair(0, 1, -4, -4, -3, 0, P.WOLF_LIGHT).erase(1, 1, -4, -4, 0, 0).erase(-2, -2, -4, -4, 0, 0); },
    hindLower: (s) => { s.pair(0, 0, -4, 0, 0, 1, P.WOLF_LIGHT).pair(0, 1, -4, -4, -2, 0, P.WOLF_LIGHT); },
  }),
  sockets: [],
  budget: 1900,
};

const BOAR_LEG = 0.4375;
const boar: EntityDef = {
  id: 'spirit_boar',
  name: 'Spirit Boar',
  category: 'beast',
  family: 'quadruped',
  gait: quadrupedGait(BOAR_LEG, 0.45, 2.0, 0.55),
  scale: 1.1,
  bones: quadrupedBones({
    leg: BOAR_LEG, thigh: 0.45, foreAt: [0.24, -0.38], hindAt: [0.2, 0.5],
    body: (s) => {
      // All shoulder: a wedge that falls away to narrow hips.
      s.rc(12, 5, 17, -11, -1, 3, P.BOAR).rc(12, 5, 15, -1, 5, 3, P.BOAR).rc(10, 6, 13, 5, 11, 2, P.BOAR);
      s.dye((x, y, z, c) => (c === P.BOAR && y <= 7 ? P.BOAR_LIGHT : c === P.BOAR && hash(x, y, z >> 1, 3) < 0.05 ? P.BOAR_DARK : null));
      // Spirit script burning through the flanks.
      const rune = ['.####.', '#....#', '#.##.#', '#.#..#', '...##.'];
      for (const side of ['-x', '+x'] as const) s.decal(side, -5, 8, rune, { '#': P.SPIRIT }).decal(side, 4, 8, ['#..#', '.##.', '#..#'], { '#': P.SPIRIT });
    },
    neckAt: [0, 0.68, -0.6],
    neck: (s) => { s.rc(10, -5, 5, -4, 1, 2, P.BOAR); },
    headAt: [0, -0.04, -0.2], headRest: [-0.3, 0, 0],
    head: (s) => {
      s.rc(8, -4, 4, -5, 0, 1, P.BOAR).c(6, -4, 2, -9, -5, P.BOAR).c(4, -3, 1, -12, -9, P.BOAR_LIGHT).c(4, -3, 0, -13, -13, P.SNOUT);
      s.decal('-z', 0, -2, ['#..#'], { '#': P.INK });
      s.pair(3, 4, 4, 6, -2, -1, P.BOAR_DARK).pair(4, 4, 7, 7, -1, -1, P.BOAR_DARK).pair(2, 2, 2, 2, -6, -6, P.SPIRIT).pair(3, 3, 2, 2, -5, -5, P.SPIRIT);
      // Tusks sweep out and up past the snout.
      s.pair(2, 4, -4, -3, -11, -10, P.HORN).pair(4, 5, -3, 0, -12, -11, P.HORN).pair(5, 5, 1, 2, -13, -12, P.HORN);
    },
    tailAt: [0, 0.78, 0.74], tailRest: [0.25, 0, 0], tailMotion: { sway: [0, 0, 0.35], freq: 0.9 },
    tail: (s) => { s.c(2, -6, 0, 0, 0, P.BOAR_DARK).c(2, -8, -7, 0, 1, P.SPIRIT); },
    legOdd: 'xz',
    foreUpper: (s) => { s.c(5, -3, 1, -2, 2, P.BOAR); },
    hindUpper: (s) => { s.c(5, -3, 2, -2, 2, P.BOAR); },
    foreLower: (s) => { s.c(3, -3, 0, -1, 1, P.BOAR_DARK).c(3, -4, -4, -1, 1, P.HOOF).c(3, -4, -4, -2, -2, P.HOOF); },
    extra: [{
      // The mane: dark bristles tipped with spirit fire, tallest over the shoulders.
      id: 'mane', parent: 'body', at: [0, 0, 0], shift: [0, 0.12, 0.12],
      sculpt: (s) => {
        // A ragged comb of spirit fire: separate spines, leaning back, tallest over the shoulders.
        const spines = [[-13, 2], [-11, 4], [-9, 6], [-7, 5], [-5, 7], [-3, 5], [-1, 5], [1, 3], [3, 4], [5, 2]] as const;
        for (const [z, h] of spines) {
          const base = z < -1 ? 17 : 15;
          for (let i = 0; i <= h; i++) s.c(2, base + i, base + i, z + (i >> 1), z + (i >> 1), i > h - 2 ? P.SPIRIT : i === h - 2 ? P.SPIRIT_DEEP : P.BOAR_DARK);
        }
        s.c(2, 17, 17, -12, 0, P.BOAR_DARK);
      },
    }],
  }),
  sockets: [{ id: 'aura', bone: 'body', at: [0, 1.25, -0.2] }],
  lights: [{ socket: 'aura', color: 0x3df0c0, intensity: 2.2, distance: 4 }],
  budget: 2600,
};

export const BEASTS: readonly EntityDef[] = [wolf, boar];
