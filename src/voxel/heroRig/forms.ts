/**
 * Five martial forms for the hero, as poses. Fists are measured from the point between the shoulders
 * (x right, y up, z back), blades are directions, feet are spots on the ground; a positive yaw turns
 * to the left. Each combo has as many hits as its class throws (`CLASS_STATS[...].hits`).
 */
import { forge, type Form, type Strike } from './strike';

export const HERO_CLASSES = ['spear', 'staff', 'jian', 'dao', 'greatsword'] as const;
export type HeroClass = (typeof HERO_CLASSES)[number];

// ============================================================================ spear

const SPEAR: Form = {
  tip: 2.24, base: 1.45, off: { offAlong: 0.62, offSlide: [-0.55, 0.55] },
  guard: {
    hipYaw: -0.45, waistYaw: -0.39, crouch: 0.12, leanFwd: 0.04, R: [0.38, -0.39, 0.09], bladeR: [-0.32, 0.04, -0.94], edgeR: [0, -1, 0],
    footL: [-0.1, -0.3, 0.05], footR: [0.16, 0.32, -0.9],
  },
};
const spear = forge(SPEAR, [
  {
    id: 'hero_spear_1', name: 'Coiled Dragon Thrust', seconds: 0.66, stop: 0.08, line: 'thrust',
    // Sunk onto the back leg, the shaft drawn a full arm behind the hip.
    coil: { hipYaw: -0.8, waistYaw: -0.76, waistPitch: 0.12, crouch: 0.36, leanFwd: -0.12, headYaw: 0.1, R: [0.16, -0.29, 0.63], bladeR: [0.19, 0.1, -0.76], go: [0, 0.3], footL: [-0.08, -0.4, 0, 0.05, -0.35], footR: [0.18, 0.5, -1.1] },
    // The rear leg drives; the whole arm goes down the line.
    hit: { hipYaw: 0.2, waistYaw: -0.12, waistPitch: 0.16, crouch: 0.32, leanFwd: 0.3, headYaw: 0, R: [0.35, -0.15, -0.22], bladeR: [-0.15, 0.16, -1.17], go: [0, -0.72], footL: [-0.1, -1.24, 0.05], footR: [0.16, 0.06, -0.8, 0, 0.35] },
  },
  {
    id: 'hero_spear_2', name: 'Dragon Lifts Its Head', seconds: 0.7, stop: 0.07, line: 'up',
    // Torn back out with a twist, the point left low behind the right foot.
    coil: { hipYaw: -0.9, waistYaw: -0.9, waistPitch: 0.3, waistRoll: -0.1, crouch: 0.32, leanFwd: 0.08, headYaw: 0.2, R: [-0.07, -0.3, 0.45], bladeR: [0.69, -0.21, 0.22], edgeR: [-0.1, 0.9, -0.3], go: [0, -0.5], footL: [-0.12, -1.0, 0], footR: [0.2, -0.16, -1.1] },
    via: { hipYaw: -0.1, waistYaw: -0.05, waistPitch: 0.2, crouch: 0.2, leanFwd: 0.12, R: [0.2, -0.32, -0.22], bladeR: [0.1, -0.23, -0.96], edgeR: [0, 0.96, -0.22] },
    // And ripped up through the middle to the sky, up on the toes.
    hit: { hipYaw: 0.35, waistYaw: 0.36, waistPitch: -0.2, waistRoll: 0.06, crouch: 0.07, lift: 0, leanFwd: -0.06, headYaw: 0, R: [0.36, -0.2, -0.15], bladeR: [-0.19, 0.89, -0.28], edgeR: [0, 0.5, 0.86], go: [0, -0.84], footL: [-0.12, -1.16, 0.1], footR: [0.18, -0.5, -0.5, 0, 0.5] },
  },
  {
    id: 'hero_spear_3', name: 'Dragon Pierces the Sky Gate', seconds: 0.98, stop: 0.13, line: 'thrust', bow: [0.06, -0.13, -0.05],
    wind: [{ t: 0.13, hipYaw: -0.5, waistYaw: -0.48, waistPitch: 0.3, crouch: 0.36, lift: 0, leanFwd: 0.18, R: [0.55, -0.2, 0.17], bladeR: [-0.1, 0.3, -0.95], edgeR: [0, -1, 0], go: [0, -0.34], footL: [-0.12, -0.5, 0], footR: [0.16, -0.08, -0.7] }],
    // Airborne, bent back like a bow, the spear drawn back level with the shoulder.
    coil: { hipYaw: -0.22, waistYaw: -0.04, waistPitch: -0.3, crouch: 0, lift: 0, leanFwd: -0.22, rise: 0.95, R: [0.43, -0.19, 0.2], bladeR: [-0.38, 0, -0.65], grip: 0, L: [-0.1, 0.1, -0.52], go: [0, -0.9], footL: [-0.14, -1.2, 0.1, 0.36, 0.5], footR: [0.14, -0.42, -0.5, 0.3, 1.0] },
    // Down the line of the shaft, into a landing that takes the knee almost to the ground.
    hit: { hipYaw: 0.35, waistYaw: 0.69, waistPitch: 0.32, crouch: 0.38, leanFwd: 0.34, rise: 0, R: [0.14, -0.24, -0.7], bladeR: [-0.1, -0.2, -0.96], L: [-0.36, 0.02, 0.44], go: [0, -1.95], footL: [-0.12, -2.44, 0.05], footR: [0.14, -1.2, -0.5, 0, 0.7] },
    mend: { t: 0.9, hipYaw: 0.1, waistYaw: 0.3, waistPitch: 0.16, crouch: 0.3, leanFwd: 0.2, R: [0.2, -0.2, -0.5], bladeR: [-0.1, 0.05, -0.99], L: [-0.2, -0.1, -0.2] },
  },
]);

// ============================================================================ bo staff

const STAFF: Form = {
  tip: 1.3, base: 0.5, off: { offAlong: 0.56, offSlide: [-0.5, 0.3] },
  guard: {
    hipYaw: -0.4, waistYaw: -0.35, crouch: 0.12, leanFwd: 0.03, R: [0.25, -0.42, -0.07], bladeR: [-0.45, 0.62, -0.64], edgeR: [0, -0.7, -0.7],
    footL: [-0.14, -0.3, 0.05], footR: [0.18, 0.3, -0.8],
  },
};
const staff = forge(STAFF, [
  {
    id: 'hero_staff_1', name: 'Plant the Mountain, Split the Sky', seconds: 0.74, stop: 0.1, line: 'down',
    wind: [{ t: 0.14, hipYaw: -0.3, waistYaw: -0.4, waistPitch: 0.15, crouch: 0.34, R: [0.28, -0.45, -0.03], bladeR: [-0.19, 0.91, -0.38], footL: [-0.3, -0.42, 0.25], footR: [0.34, 0.34, -0.8] }],
    // Hoisted to full stretch, hanging down the back.
    coil: { hipYaw: -0.15, waistYaw: -0.19, waistPitch: -0.4, crouch: 0, lift: 0.04, leanFwd: -0.12, R: [0.02, 0.42, 0.04], bladeR: [0, 0.35, 0.94], edgeR: [0, 0.94, -0.35], go: [0, 0.05], footL: [-0.2, -0.24, 0.1, 0.22, 0.2], footR: [0.26, 0.34, -0.6, 0, 0.5] },
    via: { waistYaw: -0.18, waistPitch: 0.1, crouch: 0.1, lift: 0, leanFwd: 0.1, R: [0.08, 0.32, -0.36], bladeR: [-0.06, 0.76, -0.66], edgeR: [0, -0.66, -0.75] },
    // Dead straight down with everything on top of it.
    hit: { hipYaw: 0.05, waistYaw: -0.4, waistPitch: 0.4, crouch: 0.34, leanFwd: 0.28, R: [0.29, -0.34, -0.3], bladeR: [-0.41, 0.03, -0.9], edgeR: [0, -0.97, 0.24], go: [0, -0.55], footL: [-0.26, -0.92, 0.15], footR: [0.28, 0.0, -0.6, 0, 0.3] },
    end: { waistPitch: 0.2, leanFwd: 0.1, crouch: 0.24, R: [0.35, -0.41, -0.12], bladeR: [-0.11, 0.32, -0.95], edgeR: [0, -0.95, -0.3], footR: [0.26, -0.1, -0.7] },
  },
  {
    id: 'hero_staff_2', name: 'Viper Snaps High', seconds: 0.44, stop: 0.05, line: 'down',
    // Short and close: the tip cocked back past the right ear.
    coil: { hipYaw: -0.55, waistYaw: -0.69, waistPitch: 0, crouch: 0.26, leanFwd: -0.04, R: [0.33, -0.23, 0.08], bladeR: [-0.09, 0.91, 0.37], edgeR: [0, 0.38, -0.9], go: [0, -0.5], footR: [0.24, 0.02, -0.6, 0.05, 0.4] },
    hit: { hipYaw: 0.1, waistYaw: 0.19, waistPitch: 0.12, crouch: 0.2, leanFwd: 0.14, R: [0.37, -0.19, -0.08], bladeR: [-0.29, 0.08, -1.01], edgeR: [0, -1, 0], go: [0, -0.72], footL: [-0.2, -1.05, 0.1], footR: [0.24, -0.2, -0.5, 0, 0.5] },
  },
  {
    id: 'hero_staff_3', name: 'Scorpion Lifts Its Tail', seconds: 0.44, stop: 0.05, line: 'up', butt: { tip: -0.82, base: -0.1 },
    // The other end, before the first has stopped ringing.
    coil: { hipYaw: -0.2, waistYaw: -0.24, waistPitch: 0.1, crouch: 0.28, leanFwd: 0, R: [0.48, -0.23, 0.06], bladeR: [-0.35, 0.72, -0.6], edgeR: [0, -0.6, -0.72] },
    hit: { hipYaw: 0.5, waistYaw: 0.75, waistPitch: 0, crouch: 0.16, leanFwd: 0.1, R: [-0.04, -0.08, -0.52], bladeR: [-0.3, -0.41, 0.86], edgeR: [0, 0.9, 0.42], go: [0, -0.94], footL: [-0.2, -1.1, 0.1], footR: [0.2, -0.4, -0.1, 0, 0.5] },
    end: { hipYaw: 0.1, waistYaw: 0.08, crouch: 0.28, R: [0.14, -0.28, -0.34], bladeR: [-0.39, 0.55, -0.77], edgeR: [0, -0.78, -0.55] },
  },
  {
    id: 'hero_staff_4', name: 'Vault Over the Mountain', seconds: 1.1, stop: 0.15, line: 'down',
    wind: [
      // The foot of the staff goes into the ground ahead...
      { t: 0.11, hipYaw: 0, waistYaw: 0.12, waistPitch: 0.3, crouch: 0.34, leanFwd: 0.2, R: [0.1, -0.1, -0.44], bladeR: [0.01, 0.97, -0.22], edgeR: [0, -0.22, -0.97], go: [0, -0.3], footL: [-0.18, -0.42, 0.1], footR: [0.2, -0.05, -0.2, 0, 0.3] },
      // ...and the body goes over it, heels first.
      { t: 0.23, waistPitch: 0.4, crouch: 0, leanFwd: 0.1, R: [0.08, 0, -0.48], bladeR: [0.02, 0.9, -0.42], rise: 1.05, flip: 0.5, go: [0, -0.95], footL: [-0.16, -1.05, 0, 0.34], footR: [0.16, -0.95, 0, 0.3] },
    ],
    coil: { waistPitch: -0.35, crouch: 0, leanFwd: -0.15, R: [0.07, 0.43, 0.02], bladeR: [0, 0.35, 0.94], edgeR: [0, 0.94, -0.35], rise: 1.15, flip: 0.96, go: [0, -1.5], footL: [-0.18, -1.55, 0, 0.42, 0.6], footR: [0.18, -1.35, 0, 0.36, 0.9] },
    via: { waistPitch: 0.1, leanFwd: 0.1, flip: 1, R: [0.07, 0.33, -0.32], bladeR: [-0.03, 0.75, -0.67], edgeR: [0, -0.66, -0.75] },
    hit: { waistPitch: 0.45, crouch: 0.4, leanFwd: 0.36, R: [0.24, -0.25, -0.25], bladeR: [-0.14, -0.34, -0.95], edgeR: [0, -0.95, 0.3], rise: 0, flip: 1, go: [0, -2.05], footL: [-0.3, -2.42, 0.2], footR: [0.3, -1.6, -0.5, 0, 0.5] },
  },
]);

// ============================================================================ jian

const JIAN: Form = {
  tip: 1.5, base: 0.3, off: null,
  guard: {
    hipYaw: 0.25, waistYaw: 0.1, crouch: 0.08, R: [0.24, -0.34, -0.3], bladeR: [-0.14, 0.5, -0.85], edgeR: [0, -0.85, -0.5],
    L: [-0.3, -0.3, 0.14], wristL: [-1.1, 0, 0], footL: [-0.16, 0.24, 0.7], footR: [0.12, -0.26, -0.05],
  },
};
const jian = forge(JIAN, [
  {
    id: 'hero_jian_1', name: 'Crane Sheds a Feather', seconds: 0.58, stop: 0.06, line: 'cut',
    // Weight back, the blade laid behind the head, two fingers on the mark.
    coil: { hipYaw: -0.5, waistYaw: -0.75, waistPitch: -0.12, waistRoll: -0.12, crouch: 0.2, leanFwd: -0.08, headYaw: 0.1, R: [0.36, 0.28, 0.24], bladeR: [0.2, 0.45, 0.87], edgeR: [0.1, 0.87, -0.47], L: [-0.14, 0.02, -0.55], go: [0, 0.14], footR: [0.14, -0.22, -0.1, 0, 0.5] },
    via: { hipYaw: 0, waistYaw: -0.1, waistPitch: 0.08, waistRoll: 0, leanFwd: 0.1, R: [0.24, 0.06, -0.5], bladeR: [0.22, 0.5, -0.84], edgeR: [-0.4, -0.72, -0.56] },
    hit: { hipYaw: 0.55, waistYaw: 0.6, waistPitch: 0.24, waistRoll: 0.1, crouch: 0.26, leanFwd: 0.2, headYaw: 0, R: [-0.16, -0.36, -0.42], bladeR: [-0.76, -0.45, -0.52], edgeR: [-0.5, -0.2, 0.84], L: [-0.44, 0.02, 0.28], go: [0, -0.5], footR: [0.12, -0.96, 0.05], footL: [-0.16, 0.12, 0.7, 0, 0.3] },
  },
  {
    id: 'hero_jian_2', name: 'Swallow Returns to the Eaves', seconds: 0.56, stop: 0.06, line: 'cut',
    // Wound the other way until the blade points behind the left hip.
    coil: { hipYaw: 0.7, waistYaw: 0.97, waistPitch: 0.24, crouch: 0.32, leanFwd: 0.06, headYaw: -0.15, R: [-0.4, -0.38, 0.02], bladeR: [-0.5, -0.2, 0.84], edgeR: [-0.84, 0, -0.5], L: [-0.3, -0.1, 0.34], go: [0, -0.42], footL: [-0.16, 0.3, 0.6, 0, 0.35] },
    via: { hipYaw: 0.1, waistYaw: 0.2, waistPitch: 0.05, crouch: 0.2, R: [0.06, -0.14, -0.55], bladeR: [-0.1, 0.05, -0.99], edgeR: [0.9, 0.4, 0] },
    hit: { hipYaw: -0.35, waistYaw: -0.55, waistPitch: -0.16, waistRoll: -0.12, crouch: 0.06, leanFwd: 0, headYaw: 0, R: [0.5, 0.14, -0.24], bladeR: [0.72, 0.64, -0.28], edgeR: [0.5, -0.7, 0.5], L: [-0.48, -0.16, -0.06], go: [0, -0.74], footR: [0.14, -0.98, -0.2], footL: [-0.16, -0.36, 0.4, 0, 0.5] },
  },
  {
    id: 'hero_jian_3', name: 'White Rainbow Pierces the Sun', seconds: 0.84, stop: 0.12, line: 'thrust',
    // On one leg, the sword drawn level behind the hip like an arrow on the string.
    coil: { hipYaw: -0.6, waistYaw: -0.84, waistPitch: -0.1, waistRoll: 0, crouch: 0.05, leanFwd: -0.1, headYaw: 0.1, R: [0.22, -0.27, 0.52], bladeR: [0.04, 0.17, -0.99], edgeR: [0, -1, 0], L: [-0.12, 0.04, -0.54], go: [0, -0.56], footL: [-0.1, -0.46, 0.3], footR: [0.12, -0.86, 0, 0.52, 0.6] },
    hit: { hipYaw: 0.5, waistYaw: 0.7, waistPitch: 0.2, crouch: 0.38, leanFwd: 0.32, headYaw: 0, R: [0.14, -0.04, -0.82], bladeR: [-0.02, -0.01, -1], L: [-0.3, 0.08, 0.46], go: [0, -1.5], footR: [0.1, -2.06, 0.05], footL: [-0.14, -0.72, 0.6, 0, 0.35] },
  },
]);

// ============================================================================ dao

const DAO: Form = {
  tip: 1.56, base: 0.3, off: null,
  guard: {
    hipYaw: 0.3, waistYaw: 0.15, crouch: 0.14, leanFwd: 0.04, R: [0.28, -0.36, -0.22], bladeR: [-0.2, 0.55, -0.81], edgeR: [0, -0.81, -0.55],
    L: [-0.16, -0.14, -0.3], wristL: [0, 0, 0], footL: [-0.2, 0.26, 0.7], footR: [0.14, -0.28, -0.05],
  },
};
const dao = forge(DAO, [
  {
    id: 'hero_dao_1', name: 'Tiger Comes Down the Mountain', seconds: 0.62, stop: 0.09, line: 'down',
    // Hauled right over the shoulder until the back of the blade lies along the spine.
    coil: { hipYaw: -0.6, waistYaw: -0.85, waistPitch: -0.2, waistRoll: -0.16, crouch: 0.22, leanFwd: -0.12, headYaw: 0.15, R: [0.28, 0.34, 0.24], bladeR: [0.1, -0.1, 0.99], edgeR: [0.2, 0.97, 0.1], L: [-0.2, -0.1, -0.5], go: [0, 0.18], footR: [0.16, -0.3, -0.05, 0.12, 0.3] },
    via: { hipYaw: 0.1, waistYaw: -0.1, waistPitch: 0.1, waistRoll: 0, leanFwd: 0.12, R: [0.22, 0.24, -0.46], bladeR: [0.1, 0.72, -0.68], edgeR: [-0.2, -0.66, -0.72] },
    hit: { hipYaw: 0.6, waistYaw: 0.55, waistPitch: 0.4, waistRoll: 0.12, crouch: 0.36, leanFwd: 0.28, headYaw: 0, R: [0.09, -0.42, -0.36], bladeR: [-0.22, -0.32, -0.79], edgeR: [-0.3, -0.62, 0.72], L: [-0.46, -0.02, 0.24], go: [0, -0.62], footR: [0.16, -1.1, 0.1], footL: [-0.22, 0.04, 0.8, 0, 0.25] },
  },
  {
    id: 'hero_dao_2', name: 'Whirlwind Parts the Reeds', seconds: 0.74, stop: 0.08, line: 'cut',
    // Off the ground with the blade wrapped round the left side, the whole body one wound spring.
    coil: { hipYaw: 0.7, waistYaw: 0.95, waistPitch: 0.1, waistRoll: 0, crouch: 0.16, leanFwd: 0, headYaw: -0.2, R: [-0.37, -0.14, 0], bladeR: [-0.43, 0.1, 0.89], edgeR: [-0.88, 0, -0.45], L: [-0.36, -0.1, 0.1], rise: 0.3, turn: -0.42, go: [0, -0.8], footR: [0.14, -0.98, 0.1, 0.16, 0.5], footL: [-0.16, -0.52, 0.5, 0.2, 0.8] },
    // The turn comes round and the cut comes out of it, backhand, at the height of a man's chest.
    hit: { hipYaw: -0.45, waistYaw: -0.6, waistPitch: 0.1, crouch: 0.28, leanFwd: 0.08, headYaw: 0.1, R: [0.57, -0.1, -0.17], bladeR: [0.8, 0.02, -0.6], edgeR: [0.6, 0, 0.8], L: [-0.5, -0.06, -0.14], rise: 0, turn: -1, go: [0, -1.3], footR: [0.24, -1.62, -0.3], footL: [-0.26, -0.84, 0.5, 0, 0.35] },
  },
  {
    id: 'hero_dao_3', name: 'Tiger Breaks the Altar', seconds: 0.92, stop: 0.14, line: 'down',
    wind: [{ t: 0.12, hipYaw: 0.1, waistYaw: -0.2, waistPitch: 0.3, crouch: 0.38, leanFwd: 0.16, headYaw: 0, R: [0.34, -0.42, 0.08], bladeR: [0.2, -0.3, -0.93], edgeR: [0, -0.9, 0.3], L: [-0.4, -0.3, 0.14], go: [0, -0.34] }],
    // Both knees up, both arms up: a bow bent backward in the air.
    coil: { hipYaw: -0.3, waistYaw: -0.4, waistPitch: -0.45, crouch: 0, leanFwd: -0.2, rise: 0.8, R: [0.2, 0.46, 0.16], bladeR: [0.05, 0.1, 0.99], edgeR: [0, 0.99, -0.1], L: [-0.24, 0.4, -0.2], go: [0, -0.9], footR: [0.16, -0.96, 0, 0.42, 0.5], footL: [-0.16, -0.5, 0.2, 0.34, 1.1] },
    via: { hipYaw: 0, waistYaw: 0, waistPitch: 0.1, leanFwd: 0.14, R: [0.16, 0.3, -0.42], bladeR: [0.02, 0.7, -0.71], edgeR: [0, -0.71, -0.7], L: [-0.34, 0.16, -0.24] },
    hit: { hipYaw: 0.3, waistYaw: 0.35, waistPitch: 0.5, crouch: 0.4, leanFwd: 0.4, rise: 0, R: [0.07, -0.42, -0.38], bladeR: [-0.14, -0.31, -0.95], edgeR: [0, -0.95, 0.31], L: [-0.44, 0.0, 0.3], go: [0, -1.6], footR: [0.18, -2.04, 0.05], footL: [-0.22, -1.1, 0.5, 0, 0.7] },
  },
]);

// ============================================================================ greatsword

const GREATSWORD: Form = {
  tip: 1.9, base: 0.45, off: { offAlong: -0.44, offSlide: [-0.3, 0.3] },
  guard: {
    hipYaw: -0.3, waistYaw: -0.18, crouch: 0.16, R: [0.15, -0.28, -0.35], bladeR: [0.16, 0.74, -0.38], edgeR: [0, -0.66, -0.75],
    footL: [-0.2, -0.28, 0.1], footR: [0.24, 0.32, -0.8],
  },
};
const greatsword = forge(GREATSWORD, [
  {
    id: 'hero_greatsword_1', name: 'Avalanche', seconds: 0.96, stop: 0.13, line: 'down',
    wind: [{ t: 0.13, hipYaw: -0.6, waistYaw: -0.6, waistPitch: 0.2, crouch: 0.3, R: [0.25, -0.4, -0.06], bladeR: [0.4, 0.51, 0.21], edgeR: [-0.3, 0.3, -0.9] }],
    // The slab goes up and over and hangs down the back; the body bends under it.
    coil: { hipYaw: -0.4, waistYaw: -0.4, waistPitch: -0.45, waistRoll: -0.1, crouch: 0.04, leanFwd: -0.16, R: [0.14, 0.4, 0.06], bladeR: [0.05, 0.05, 1], edgeR: [0, 1, -0.05], go: [0, 0.16], footL: [-0.18, -0.28, 0.1, 0.2, 0.2], footR: [0.24, 0.36, -0.8] },
    via: { hipYaw: 0, waistYaw: 0.01, waistPitch: 0.05, waistRoll: 0, leanFwd: 0.14, R: [0.21, 0.34, -0.34], bladeR: [-0.02, 0.8, -0.6], edgeR: [0, -0.6, -0.8] },
    hit: { hipYaw: 0.25, waistYaw: 0.02, waistPitch: 0.45, crouch: 0.36, leanFwd: 0.34, R: [0.22, -0.19, -0.46], bladeR: [-0.18, -0.34, -0.93], edgeR: [0, -0.93, 0.34], go: [0, -0.62], footL: [-0.24, -1.1, 0.1], footR: [0.26, 0.0, -0.7, 0, 0.3] },
    end: { waistYaw: 0.15, waistPitch: 0.36, crouch: 0.3, leanFwd: 0.25, R: [0.24, -0.28, -0.44], bladeR: [-0.1, 0, -0.99], edgeR: [0, -1, 0] },
  },
  {
    id: 'hero_greatsword_2', name: 'The River Turns Back', seconds: 1.0, stop: 0.13, line: 'up',
    // Dragged round behind the right heel, the edge turned up.
    coil: { hipYaw: -0.85, waistYaw: -0.95, waistPitch: 0.34, waistRoll: -0.14, crouch: 0.38, leanFwd: 0.04, headYaw: 0.3, R: [0.4, -0.43, 0.14], bladeR: [0.27, -0.29, 0.82], edgeR: [0.1, 0.9, 0.3], go: [0, -0.4], footL: [-0.2, -0.86, 0], footR: [0.28, -0.06, -1.2] },
    via: { hipYaw: -0.1, waistYaw: -0.1, waistPitch: 0.2, waistRoll: 0, crouch: 0.24, leanFwd: 0.12, headYaw: 0, R: [0.25, -0.4, -0.4], bladeR: [0.18, -0.31, -0.94], edgeR: [0, 0.95, -0.3] },
    // And thrown up through the line with the legs, over the left shoulder.
    hit: { hipYaw: 0.55, waistYaw: 0.64, waistPitch: -0.3, waistRoll: 0.12, crouch: 0.1, lift: 0, leanFwd: -0.12, R: [0.19, 0.27, -0.44], bladeR: [-0.29, 0.9, -0.64], edgeR: [0, 0.3, 0.95], go: [0, -0.9], footL: [-0.22, -1.2, 0.2], footR: [0.26, -0.5, -0.3, 0, 0.7] },
    mend: { t: 0.91, hipYaw: 0.15, waistYaw: 0.15, waistPitch: -0.1, waistRoll: 0.04, crouch: 0.1, leanFwd: -0.04, R: [0.1, -0.06, -0.42], bladeR: [0, 0.84, -0.5] },
  },
]);

export const HERO_COMBOS: Readonly<Record<HeroClass, readonly Strike[]>> = { spear, staff, jian, dao, greatsword };
export const HERO_FORMS: Readonly<Record<HeroClass, Form>> = { spear: SPEAR, staff: STAFF, jian: JIAN, dao: DAO, greatsword: GREATSWORD };
export const STRIKES: readonly Strike[] = HERO_CLASSES.flatMap((c) => HERO_COMBOS[c]);
