/** The cultivator mannequin (scale reference and dress-up base) and the Phase 2 factions. */
import type { BoneDef, EntityDef, Sculpt } from '../schema';
import * as P from '../palette';
import { PERSON_SOCKETS, personBones, personGait, plainArm, plainHead, plainLeg, robePanel } from './body';

// ============================================================================ cultivator

const cultivator: EntityDef = {
  id: 'cultivator',
  name: 'Cultivator (1.8)',
  category: 'reference',
  family: 'humanoid',
  gait: personGait(2.2),
  bones: personBones({
    head: (s) => { plainHead(s, P.SKIN, P.HAIR, P.INK); },
    bun: (s) => { s.c(2, 6, 7, 0, 1, P.HAIR).c(6, 6, 6, 0, 0, P.JADE); },
    torso: (s) => {
      s.c(8, 0, 8, -2, 1, P.CREAM).c(8, 0, 1, -2, 1, P.INK);
      s.decal('-z', 0, 2, ['##..##', '.####.', '..###.', '...##.', '...##.', '...##.'], { '#': P.JADE });
    },
    arm: (s) => { plainArm(s, P.CREAM, P.JADE, P.SKIN); },
    leg: (s) => { plainLeg(s, P.TROUSER, P.BOOT); },
    skirt: (s, front) => robePanel(s, front, 6, 14, [8, 5], [10, 6], (x, y) => (y === 6 || (front && (x === 0 || x === 1)) ? P.JADE : P.CREAM)),
  }),
  sockets: PERSON_SOCKETS,
  budget: 600,
};

// ============================================================================ bandit

const bandit: EntityDef = {
  id: 'bandit_marauder',
  name: 'Bandit Marauder',
  category: 'faction',
  family: 'humanoid',
  gait: personGait(2.6, 0.55),
  gear: ['curved_saber'],
  bones: personBones({
    restArmL: [0.1, 0, -0.38], restArmR: [0.55, 0, 0.42], restWaist: [-0.06, 0, 0],
    head: (s) => {
      plainHead(s, P.SKIN_TAN, P.HAIR, P.INK);
      // Red scarf over nose and mouth, wrapped round the back of the neck.
      s.c(8, -1, 1, -4, 3, P.SCARLET).erase(-4, -4, -1, 1, -4, -4).erase(3, 3, -1, 1, -4, -4).erase(-4, -4, -1, 1, 3, 3).erase(3, 3, -1, 1, 3, 3);
      s.tint(-4, 3, -1, -1, -4, 3, P.CRIMSON_DARK);
      // Wild hair under a slate headband, brows drawn together.
      s.c(6, 4, 4, -3, 2, P.SLATE).c(4, 5, 5, -4, -4, P.HAIR).pair(3, 3, 2, 5, 0, 1, P.HAIR).decal('-z', 0, 3, ['##..##'], { '#': P.HAIR });
    },
    bun: (s) => { s.c(4, 6, 6, -1, 2, P.HAIR).c(2, 7, 7, 0, 1, P.SCARLET).c(2, 8, 9, 0, 2, P.HAIR).c(4, 9, 10, 1, 3, P.HAIR).c(2, 7, 9, 4, 5, P.HAIR).c(2, 5, 7, 5, 6, P.HAIR); },
    torso: (s) => {
      s.c(8, 0, 8, -2, 1, P.SKIN_TAN);
      // Ragged vest hanging open over a bare chest, pale fur at the collar.
      s.pair(2, 4, 1, 8, -3, 2, P.LEATHER_DARK).c(10, 1, 8, 2, 2, P.LEATHER_DARK).erase(-5, -5, 1, 2, -1, 0).erase(4, 4, 1, 1, 1, 2).erase(-3, -3, 1, 1, -3, -3);
      s.pair(2, 4, 7, 8, -4, 3, P.LINEN).c(10, 7, 8, 3, 3, P.LINEN).pair(2, 2, 6, 6, -4, -4, P.LINEN);
      s.c(8, 0, 1, -3, 1, P.SCARLET).decal('-z', 0, 0, ['##', '##'], { '#': P.GOLD });
      s.decal('-z', 0, 2, ['...#', '..#.', '.#..', '#...'], { '#': P.LEATHER_DARK });
    },
    arm: (s) => { plainArm(s, P.SKIN_TAN, P.LEATHER_DARK, P.SKIN_TAN).c(3, 2, 5, -1, 1, P.LEATHER_DARK).tint(-1, 1, 3, 3, -1, 1, P.LINEN).tint(-1, 1, 5, 5, -1, 1, P.LINEN); },
    armR: (s) => {
      plainArm(s, P.SKIN_TAN, P.LEATHER_DARK, P.SKIN_TAN).c(3, 2, 4, -1, 1, P.LEATHER_DARK).tint(-1, 1, 3, 3, -1, 1, P.LINEN);
      // One scavenged spiked pauldron.
      s.c(5, 9, 11, -2, 2, P.IRON).c(3, 12, 12, -1, 1, P.IRON).c(5, 8, 8, -2, 2, P.IRON_DARK).box(0, 0, 13, 14, 0, 0, P.STEEL_LIGHT).box(2, 2, 12, 13, 0, 0, P.STEEL_LIGHT).box(3, 4, 10, 10, 0, 0, P.STEEL_LIGHT);
    },
    leg: (s) => { plainLeg(s, P.SLATE, P.LEATHER_DARK, 4).c(5, 6, 9, -2, 2, P.SLATE).c(3, 4, 5, -1, 1, P.LINEN_DARK).set(0, 7, -2, P.LINEN_DARK).set(1, 7, -2, P.LINEN_DARK); },
    skirt: (s, front) => {
      robePanel(s, front, 8, 14, [8, 5], [10, 6], (_x, y) => (y > 12 ? P.SCARLET : P.LEATHER_DARK));
      // Torn hem.
      for (const x of front ? [-4, -2, 1, 3] : [-3, 0, 2, 4]) s.erase(x, x, 8, x & 1 ? 9 : 10, -4, 4);
    },
    extra: [
      // Scarf tails streaming from the nape.
      { id: 'scarf1', parent: 'waist', at: [0.12, 0.58, 0.24], rest: [-0.95, 0, 0.12], motion: { sway: [0.12, 0, 0.1], freq: 0.7, stream: -0.35 }, odd: 'x', sculpt: (s) => { s.c(3, -5, 0, 0, 0, P.SCARLET); } },
      { id: 'scarf2', parent: 'scarf1', at: [0, -0.34, 0], rest: [0.3, 0, 0], motion: { sway: [0.2, 0, 0.12], freq: 0.7, phase: -1 }, odd: 'x', sculpt: (s) => { s.c(3, -4, 0, 0, 0, P.SCARLET).c(3, -5, -5, 0, 0, P.CRIMSON_DARK).erase(0, 0, -5, -5, 0, 0); } },
    ],
  }),
  sockets: PERSON_SOCKETS,
  budget: 2200,
};

// ============================================================================ cultists

/** Pointed hood around a shadowed face with burning eyes. */
function hood(s: Sculpt, cloth: number, lining: number, eyes: typeof P.EYE_RED, peak: number): Sculpt {
  s.c(8, -1, 5, -4, 3, cloth).rc(8, 6, 6, -4, 3, 1, cloth, 'y').c(6, 7, 7, -3, 3, cloth);
  // The peak leans back.
  s.c(4, 8, 8, -2, 3, cloth).c(4, 9, 9, 0, 4, cloth).c(2, 10, 9 + peak, 2, 4, cloth).c(2, 10 + peak, 10 + peak, 3, 5, cloth);
  s.erase(-3, 2, 0, 5, -4, -4).erase(-2, 1, 0, 4, -3, -3);
  s.tint(-3, 2, -1, 6, -3, -3, lining).tint(-4, -4, -1, 5, -4, -4, lining).tint(3, 3, -1, 5, -4, -4, lining).tint(-4, 3, 6, 6, -4, -4, lining).tint(-2, 1, 0, 4, -2, -2, P.INK);
  s.set(-2, 2, -2, eyes).set(1, 2, -2, eyes);
  return s;
}

/** Paper charm: glowing slip with a red seal. Origin at its middle. */
const talisman = (s: Sculpt): void => {
  s.c(3, -3, 2, 0, 0, P.TALISMAN);
  const seal = ['#.#', '###', '.#.', '###', '.#.'];
  s.decal('-z', 0, -2, seal, { '#': P.RUNE_RED }).decal('+z', 0, -2, seal, { '#': P.RUNE_RED });
};

/** `n` talismans spaced around the 'halo' bone, feet towards its centre. */
const charms = (n: number, r: number): BoneDef[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return { id: `charm${i}`, parent: 'halo', at: [-Math.sin(a) * r, Math.cos(a) * r, 0.03], rest: [0, 0, a], odd: 'xz', sculpt: talisman };
});

const acolyte: EntityDef = {
  id: 'cultist_acolyte',
  name: 'Cultist Acolyte',
  category: 'faction',
  family: 'humanoid',
  gait: personGait(1.8, 0.32),
  gear: ['ritual_staff'],
  bones: personBones({
    fade: 0.8,
    restArmL: [0.8, 0, -0.12], restArmR: [0.5, 0, 0.36], restHead: [-0.08, 0, 0],
    head: (s) => { hood(s, P.INDIGO, P.INDIGO_DARK, P.EYE_RED, 1); },
    torso: (s) => {
      s.c(8, 0, 8, -2, 1, P.CRIMSON).c(8, 0, 1, -3, 2, P.INDIGO_DARK);
      // Indigo capelet.
      s.c(10, 6, 7, -3, 2, P.INDIGO).c(10, 5, 5, -3, 2, P.GOLD).c(8, 8, 8, -3, 2, P.INDIGO);
    },
    arm: (s) => {
      s.c(1, 0, 1, 0, 0, P.SKIN_SHADE).c(3, 0, 1, -1, 1, P.SKIN_SHADE).c(3, 6, 10, -1, 1, P.CRIMSON).c(5, 3, 6, -2, 2, P.CRIMSON).c(5, 2, 2, -2, 2, P.GOLD);
    },
    leg: (s) => { plainLeg(s, P.CRIMSON_DARK, P.INK); },
    skirt: (s, front) => robePanel(s, front, 1, 14, [8, 6], [14, 8], (x, y) => (y <= 2 ? P.INDIGO : front && (x === -1 || x === 0) ? P.INDIGO : P.CRIMSON)),
    extra: [
      // A small red ring behind the hood with three charms: the elder's great wheel in miniature.
      { id: 'halo', parent: 'waist', at: [0, 0.74, 0.42], motion: { spin: [0, 0, 0.6], bob: 0.02, freq: 0.4 }, sculpt: (s) => { s.disc('z', 0, 0, 12, P.RUNE_RED, 10); } },
      ...charms(3, 0.46),
    ],
  }),
  sockets: [...PERSON_SOCKETS, { id: 'halo', bone: 'halo', at: [0, 0, 0] }],
  lights: [{ socket: 'halo', color: 0xff5a6a, intensity: 1.6, distance: 3.5 }],
  budget: 2100,
};

const elder: EntityDef = {
  id: 'cultist_elder',
  name: 'Cultist Elder',
  category: 'faction',
  family: 'humanoid',
  scale: 1.14,
  gait: personGait(1.5, 0.28),
  gear: ['elder_staff'],
  bones: personBones({
    fade: 0.78,
    restArmL: [0.5, 0, -0.55], restArmR: [0.5, 0, 0.42],
    head: (s) => {
      hood(s, P.CRIMSON, P.GOLD, P.EYE_RED, 2);
      // A long grey beard spills out of the shadow.
      s.c(4, -1, 0, -4, -3, P.HAIR_GREY).c(4, -4, -2, -4, -4, P.HAIR_GREY).c(2, -7, -5, -4, -4, P.HAIR_GREY);
      s.c(2, 6, 7, -5, -5, P.RUNE_RED);
    },
    torso: (s) => {
      s.c(8, 0, 8, -2, 1, P.INDIGO).c(8, 0, 1, -3, 2, P.GOLD);
      // Winged mantle: rises to points beyond the shoulders.
      s.c(12, 6, 7, -3, 2, P.CRIMSON).c(12, 5, 5, -3, 2, P.GOLD).pair(6, 7, 7, 8, -2, 1, P.CRIMSON).pair(8, 8, 8, 9, -2, 1, P.CRIMSON).pair(9, 9, 10, 10, -1, 0, P.GOLD);
      s.c(8, 8, 10, 2, 3, P.CRIMSON).c(8, 11, 11, 2, 3, P.GOLD);
      s.c(2, 2, 6, -3, -3, P.CRIMSON);
    },
    arm: (s) => {
      s.c(3, 0, 1, -1, 1, P.SKIN_SHADE).c(3, 7, 10, -1, 1, P.INDIGO).c(5, 3, 7, -2, 2, P.INDIGO).c(7, 1, 4, -2, 3, P.INDIGO).c(7, 1, 1, -2, 3, P.GOLD).erase(-2, 2, 1, 1, -1, 2);
    },
    leg: (s) => { plainLeg(s, P.INDIGO_DARK, P.INK); },
    skirt: (s, front) => robePanel(s, front, 0, 14, [8, 6], [16, 10], (x, y) => (y <= 1 ? P.GOLD : front && x >= -2 && x <= 1 ? (x === -2 || x === 1 ? P.GOLD : P.CRIMSON) : P.INDIGO)),
    extra: [
      // Great halo behind the head: a violet ring carrying eight charms, turning like a wheel.
      { id: 'halo', parent: 'waist', at: [0, 0.78, 0.34], motion: { spin: [0, 0, 0.45], bob: 0.02, freq: 0.3 }, odd: '', sculpt: (s) => { s.disc('z', 0, 0, 16, P.RUNE_VIOLET, 14); } },
      ...charms(8, 0.68),
    ],
  }),
  sockets: [...PERSON_SOCKETS, { id: 'halo', bone: 'halo', at: [0, 0, -0.1] }],
  lights: [{ socket: 'halo', color: 0xb060ff, intensity: 2.4, distance: 4.5 }],
  budget: 3600,
};

// ============================================================================ royal guard

interface Livery {
  cloth: number;
  clothDark: number;
  plate: number;
  plateDark: number;
  trim: number;
  plume: number;
}

/** Lamellar over a royal-blue tabard. */
function soldierTorso(s: Sculpt, l: Livery): Sculpt {
  s.c(8, 0, 8, -2, 1, l.cloth).c(8, 2, 7, -3, 2, (x, y) => ((y & 1) === 0 ? l.plateDark : l.plate));
  s.c(8, 0, 1, -3, 2, P.LEATHER_DARK).decal('-z', 0, 0, ['##', '##'], { '#': P.GOLD });
  return s.c(8, 8, 8, -3, 2, l.trim);
}

function crestHelm(s: Sculpt, l: Livery): Sculpt {
  plainHead(s, P.SKIN, P.HAIR, P.INK);
  s.c(8, 4, 5, -4, 3, l.plate).rc(8, 6, 6, -4, 3, 1, l.plate, 'y').rc(6, 7, 7, -3, 2, 1, l.plate, 'y').c(8, 3, 3, -4, 3, l.trim).erase(-3, 2, 3, 3, -4, -4);
  // Cheek plates and neck guard.
  s.pair(3, 3, 0, 3, -3, 1, l.plateDark).c(8, -1, 3, 3, 3, l.plateDark).c(10, -1, 0, 3, 4, l.plateDark);
  return s.c(2, 4, 7, -5, -4, l.trim);
}

function pauldron(s: Sculpt, l: Livery, big: boolean): Sculpt {
  plainArm(s, l.cloth, l.trim, P.SKIN).c(3, 2, 5, -1, 1, l.plateDark).c(3, 5, 5, -1, 1, l.trim);
  s.c(5, 8, 10, -2, 2, l.plate).c(5, 7, 7, -2, 2, l.trim).c(3, 11, 11, -1, 1, l.plate);
  return big ? s.c(7, 9, 11, -3, 3, l.plate).c(7, 8, 8, -3, 3, l.trim).c(5, 12, 12, -2, 2, l.trim) : s;
}

const greave = (l: Livery) => (s: Sculpt): void => { plainLeg(s, l.clothDark, P.BOOT).c(3, 3, 7, -2, 1, l.plateDark).c(3, 7, 7, -2, 1, l.trim); };

/** Blue skirt under hanging armour plates. */
const tassets = (l: Livery, hem: number) => (s: Sculpt, front: boolean): void => {
  robePanel(s, front, hem, 14, [8, 6], [10, 6], (_x, y) => (y === hem ? l.trim : l.cloth));
  if (front) for (const x of [-4, 1]) s.box(x, x + 2, hem + 2, 13, -4, -4, (_x, y) => ((y & 1) === 0 ? l.plateDark : l.plate));
};

const ROYAL_LIVERY: Livery = { cloth: P.ROYAL, clothDark: P.ROYAL_DARK, plate: P.STEEL, plateDark: P.STEEL_DARK, trim: P.GOLD, plume: P.SCARLET };
const CAPTAIN_LIVERY: Livery = { cloth: P.CRIMSON, clothDark: P.CRIMSON_DARK, plate: P.BROCADE, plateDark: P.BROCADE_DARK, trim: P.STEEL_LIGHT, plume: P.CREAM };

const soldier: EntityDef = {
  id: 'royal_soldier',
  name: 'Armored Royal Soldier',
  category: 'faction',
  family: 'humanoid',
  gait: personGait(2.2, 0.48),
  gear: ['halberd'],
  bones: personBones({
    restArmL: [0, 0, -0.12], restArmR: [0.4, 0, 0.32],
    head: (s) => {
      crestHelm(s, ROYAL_LIVERY);
      // Horsehair plume.
      s.c(2, 8, 9, -1, 0, P.GOLD).c(2, 10, 12, -2, 2, P.SCARLET).c(2, 8, 11, 2, 4, P.SCARLET).c(2, 5, 9, 4, 5, P.SCARLET);
    },
    torso: (s) => { soldierTorso(s, ROYAL_LIVERY); },
    arm: (s) => { pauldron(s, ROYAL_LIVERY, false); },
    leg: greave(ROYAL_LIVERY),
    skirt: tassets(ROYAL_LIVERY, 7),
  }),
  sockets: PERSON_SOCKETS,
  budget: 1800,
};

const captain: EntityDef = {
  id: 'guard_captain',
  name: 'Guard Captain',
  category: 'faction',
  family: 'humanoid',
  scale: 1.08,
  gait: personGait(2.2, 0.45),
  gear: ['halberd'],
  bones: personBones({
    restArmL: [-0.1, 0, -0.34], restArmR: [0.4, 0, 0.36],
    head: (s) => {
      crestHelm(s, CAPTAIN_LIVERY).decal('-z', 0, 0, ['#....#', '######'], { '#': P.HAIR });
      // Fore-and-aft fan crest, the tallest thing on the field.
      s.c(2, 8, 8, -4, 4, P.STEEL_LIGHT);
      for (let z = -5; z <= 6; z++) s.c(2, z > 4 ? 6 : 9, z > 4 ? 9 : 12 - Math.max(0, -3 - z), z, z, z & 1 ? P.CREAM : P.SCARLET);
    },
    torso: (s) => {
      soldierTorso(s, CAPTAIN_LIVERY);
      s.decal('-z', 0, 3, ['.##.', '####', '####', '.##.'], { '#': P.STEEL_LIGHT }).decal('-z', 0, 4, ['##', '##'], { '#': P.SCARLET });
    },
    arm: (s) => { pauldron(s, CAPTAIN_LIVERY, true); },
    leg: greave(CAPTAIN_LIVERY),
    skirt: tassets(CAPTAIN_LIVERY, 5),
    extra: [
      { id: 'cape1', parent: 'waist', at: [0, 0.52, 0.22], rest: [-0.12, 0, 0], motion: { sway: [0.03, 0, 0.02], freq: 0.35, stream: -0.25 }, fade: 0.85, sculpt: (s) => { s.c(10, -9, 0, 0, 0, P.ROYAL).c(10, 0, 1, -1, 0, P.STEEL_LIGHT); } },
      { id: 'cape2', parent: 'cape1', at: [0, -0.5625, 0], rest: [-0.05, 0, 0], motion: { sway: [0.06, 0, 0.02], freq: 0.35, phase: -0.9, stream: -0.15 }, fade: 0.8, sculpt: (s) => { s.c(12, -9, -1, 0, 0, P.ROYAL).c(12, -10, -10, 0, 0, P.STEEL_LIGHT); } },
    ],
  }),
  sockets: PERSON_SOCKETS,
  budget: 2000,
};

export const PEOPLE: readonly EntityDef[] = [cultivator, bandit, acolyte, elder, soldier, captain];
