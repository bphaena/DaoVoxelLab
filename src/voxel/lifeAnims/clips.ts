/**
 * Twelve pieces of daily life, as poses in seconds. Pure data, baked on first use.
 *
 * The rule for all of them: wind up, go fast, stop dead, and hold the picture long enough to read.
 * Nothing sways in between. The frame is the spot the figure stands or sits on, facing -Z, its right
 * hand on +X; tables start half a unit in front of a sitter and their tops are at 0.75.
 */
import { restPose } from '../../combat/anim/pose';
import { qRot, vAdd, vNorm, type Vec3 } from '../../combat/anim/math';
import { INK_WELL, WICKS, getAccessory } from './accessories';
import { aim, bake, headPoint, heldQuat, restLife, type ClipSpec, type Key, type LifeClip } from './clip';

const UP: Vec3 = [0, 1, 0], AHEAD: Vec3 = [0, 0, -1];
type Body = Pick<Key, 'hipYaw' | 'waistYaw' | 'waistPitch' | 'waistRoll' | 'lift' | 'crouch' | 'lean' | 'look' | 'go'>;
const STRAIGHT: Required<Body> = { hipYaw: 0, waistYaw: 0, waistPitch: 0, waistRoll: 0, lift: 0, crouch: 0, lean: 0, look: [0, 0, 0], go: [0, 0] };
/** A body with everything it does not say put straight. */
const stand = (b: Body = {}): Required<Body> => ({ ...STRAIGHT, crouch: 0.012, ...b });
/** The same on a stool: thighs level on a seat half a unit high. */
const sit = (b: Body = {}): Required<Body> => ({ ...STRAIGHT, crouch: 0.235, ...b });
/** The lips of a figure in that pose, `out` in front of them. */
function lips(b: Required<Body>, out = 0): Vec3 {
  const pose = { ...restPose(), hipYaw: b.hipYaw, waistYaw: b.waistYaw, waistPitch: b.waistPitch, waistRoll: b.waistRoll, lift: b.lift, crouch: b.crouch, leanFwd: b.lean, headYaw: b.look[0] };
  return headPoint({ clip: null as unknown as LifeClip, t: 0, pose, life: { ...restLife(), go: [b.go[0], b.go[1]], nod: b.look[1], tip: b.look[2] ?? 0 } }, [0, 0.062, -0.185 - out]);
}
/** The right hand, holding `acc` with its `point` at `to`. */
const R = (acc: string, point: string, to: Vec3, up: Vec3, edge: Vec3): Key => ({ t: 0, R: aim(acc, point, to, up, edge), Rup: up, Redge: edge });
const L = (acc: string, point: string, to: Vec3, up: Vec3, edge: Vec3): Key => ({ t: 0, L: aim(acc, point, to, up, edge), Lup: up, Ledge: edge });
/** A left hand on its own: where it is, where the fingers point, where the thumb is. */
const palm = (at: Vec3, fingers: Vec3, thumb: Vec3, flat = 1): Key => ({ t: 0, L: at, Ledge: fingers, Lup: thumb, flatL: flat });
const palmR = (at: Vec3, fingers: Vec3, thumb: Vec3, flat = 1): Key => ({ t: 0, R: at, Redge: fingers, Rup: thumb, flatR: flat });
/** One pose at a time, out of pieces. */
const at = (t: number, ...parts: (Partial<Key> | 'hold')[]): Key => Object.assign({}, ...parts.map((p) => (p === 'hold' ? { ease: 'hold' } : p)), { t }) as Key;

const SEATED: Partial<Key> = { footL: [-0.15, -0.22, 0.25], footR: [0.15, -0.22, 0.25] };
const LAP_L = palm([-0.17, 0.785, -0.24], [0.2, -0.05, -1], [1, 0, 0.2]);

// ============================================================================ tavern

const CUP_HOME: Vec3 = [0.24, 0.752, -0.64], CUP_EDGE: Vec3 = [-0.45, 0, -1];
const drink = ((): ClipSpec => {
  const idle = sit({ waistPitch: 0.12, look: [0.18, 0.02] }), eye = sit({ waistPitch: 0.26, look: [-0.05, 0.22] });
  const sip = sit({ waistPitch: 0.02, look: [0, -0.1] }), gulp = sit({ waistPitch: -0.2, look: [0, -0.5] }), deep = sit({ waistPitch: -0.27, look: [0, -0.62] });
  const aah = sit({ waistPitch: 0.06, look: [0.12, -0.16, 0.1] }), wipe = sit({ waistPitch: 0.1, waistYaw: -0.12, look: [-0.28, 0.06] }), thump = sit({ waistPitch: 0.24, look: [0.1, 0.1] });
  const mouth = (b: Required<Body>, tilt: number): Key => R('tea_cup', 'rim', lips(b, 0.105), [0, Math.cos(tilt), Math.sin(tilt)], [-0.85, 0, 0.3]);
  const table = R('tea_cup', 'base', CUP_HOME, UP, CUP_EDGE), elbow: Partial<Key> = { Rpole: [0.9, -0.5, 0.1] };
  return {
    id: 'tavern_drink_cup', name: 'Drink Deep', group: 'tavern', seconds: 4.2, loop: true, seat: 0.5, look: 'villager_russet',
    props: [{ acc: 'tea_cup', holds: [{ t: 0, on: 'R' }] }],
    sets: [{ id: 'inn_stool', at: [0, 0, 0] }, { id: 'inn_table', at: [0, 0, -0.875] }],
    keys: [
      at(0, 'hold', SEATED, idle, table, LAP_L),
      at(0.34, 'hold', eye, R('tea_cup', 'base', vAdd(CUP_HOME, [0, 0, 0.02]), UP, CUP_EDGE)),
      at(0.58, sip, mouth(sip, 0.35), elbow),
      at(0.74, 'hold', gulp, mouth(gulp, 1.0)),
      at(0.98, sit({ waistPitch: -0.22, look: [0, -0.52] }), mouth(sit({ waistPitch: -0.22, look: [0, -0.52] }), 1.15)),
      at(1.2, 'hold', deep, mouth(deep, 1.35)),
      at(1.66, 'hold', deep, mouth(deep, 1.45), { eyes: 1 }),
      // Down it comes, and out goes the breath.
      at(1.9, 'hold', aah, R('tea_cup', 'base', [0.24, 1.02, -0.47], UP, [-0.7, 0, -0.7]), { mouth: 1, eyes: 1, Rpole: [0.6, -1, 0.3] }),
      at(2.22, 'hold', aah, { mouth: 1, eyes: 1 }),
      at(2.44, wipe, palm(vAdd(lips(wipe), [-0.1, 0.0, -0.16]), [1, 0.15, -0.1], [0, 1, 0], 0), { mouth: 0, eyes: 0, Lpole: [-1, -0.25, -0.3] }),
      at(2.66, 'hold', wipe, palm([0.13, 1.23, -0.43], [1, 0.22, 0.05], [0, 1, 0.07], 0), { Lpole: [-1, -0.4, -0.33] }),
      at(2.86, sit({ waistPitch: 0.02, look: [0, 0.05] }), R('tea_cup', 'base', [0.24, 1.1, -0.6], UP, CUP_EDGE), palm([-0.33, 1.0, -0.42], [0.3, -0.3, -1], [1, 0, 0.3]), { Lpole: [-0.45, -1, 0.5] }),
      at(3.0, 'hold', thump, table, LAP_L),
      at(3.3, 'hold', sit({ waistPitch: 0.15, look: [0.16, -0.04] }), { eyes: 0 }),
      at(3.8, 'hold', idle),
    ],
    cues: [{ t: 0.74, cue: 'sip' }, { t: 1.2, cue: 'sip' }, { t: 3, cue: 'set_down', at: CUP_HOME, burst: { kind: 'drop', n: 5 } }],
    story: [[0.34, 'eyes the cup'], [0.74, 'up in one'], [1.5, 'to the last drop'], [2.1, 'aah!'], [2.6, 'wipes the beard'], [3.05, 'thump']],
  };
})();

const DISH: Vec3 = [0.14, 0.752, -0.82];
const eat = ((): ClipSpec => {
  const idle = sit({ waistPitch: 0.16, look: [0.05, 0.2] }), pick = sit({ waistPitch: 0.34, look: [-0.12, 0.3] }), bite = sit({ waistPitch: 0.2, look: [0, 0.02] });
  const dive = sit({ waistPitch: 0.3, look: [0, 0.28] }), chew = sit({ waistPitch: 0.03, look: [0.2, -0.08, 0.1] });
  const bowlLow = L('rice_bowl', 'base', [-0.17, 1.0, -0.43], UP, [0.5, 0, -1]), stick = (to: Vec3, up: Vec3): Key => R('chopsticks', 'tip', to, up, [-0.6, 0.2, 0.3]);
  const ready = stick([0.02, 1.19, -0.5], [-0.55, 0.05, -0.55]);
  const face = (b: Required<Body>): Key => L('rice_bowl', 'rim', vAdd(lips(b, 0.1), [0, -0.035, 0]), [0, 1, 0.42], [0.6, 0, -0.8]);
  const shovel = (b: Required<Body>, k: number): Key => stick(vAdd(lips(b, 0.03 + k * 0.1), [0, 0.01 + k * 0.01, 0]), [-0.62, -0.42 - k * 0.12, 0.42]);
  const wide: Partial<Key> = { Rpole: [1, -0.25, 0.1], Lpole: [-0.8, -0.8, 0.1] };
  return {
    id: 'tavern_eat_bowl', name: 'Shovel the Rice', group: 'tavern', seconds: 4, loop: true, seat: 0.5, look: 'villager_plum',
    props: [{ acc: 'rice_bowl', holds: [{ t: 0, on: 'L' }] }, { acc: 'chopsticks', holds: [{ t: 0, on: 'R' }] }],
    sets: [{ id: 'inn_stool', at: [0, 0, 0] }, { id: 'inn_table', at: [0, 0, -0.875] }, { id: 'side_dish', at: DISH }],
    keys: [
      at(0, 'hold', SEATED, idle, bowlLow, ready, { Rpole: [0.8, -0.8, 0.2] }),
      at(0.3, 'hold', pick, stick(vAdd(DISH, [0, 0.1, 0]), [-0.2, -0.85, -0.45])),
      at(0.42, pick, stick(vAdd(DISH, [0, 0.14, 0]), [-0.2, -0.85, -0.45]), { fx: 1 }),
      at(0.66, 'hold', bite, stick(lips(bite, 0.05), [-0.72, 0.1, 0.5]), { mouth: 1, ...wide, fx: 1 }),
      at(0.78, 'hold', bite, { mouth: 0, fx: 0 }),
      // The bowl comes up and the rice goes in: three quick ones.
      at(1.04, 'hold', dive, face(dive), shovel(dive, 1)),
      at(1.14, dive, shovel(dive, 0), { mouth: 1 }), at(1.26, dive, shovel(dive, 1)),
      at(1.36, dive, shovel(dive, 0)), at(1.48, dive, shovel(dive, 1)),
      at(1.58, dive, shovel(dive, 0)), at(1.7, 'hold', dive, shovel(dive, 1), { mouth: 1 }),
      at(1.96, 'hold', chew, bowlLow, ready, { mouth: 0, eyes: 1, Rpole: [0.8, -0.8, 0.2], Lpole: [-0.45, -1, 0.5] }),
      at(2.14, sit({ waistPitch: 0.03, look: [0.2, 0.04, 0.1] })), at(2.3, chew), at(2.46, sit({ waistPitch: 0.03, look: [0.2, 0.04, 0.1] })), at(2.62, 'hold', chew, { eyes: 1 }),
      // Well! Chopsticks up: that was good.
      at(2.84, 'hold', sit({ waistPitch: 0.06, waistYaw: 0.16, look: [0.2, -0.06, -0.08] }), stick([0.42, 1.44, -0.52], [0.2, 0.95, -0.25]), { eyes: 0, mouth: 1 }),
      at(3.3, 'hold', sit({ waistPitch: 0.06, waistYaw: 0.16, look: [0.24, -0.04, -0.1] }), { mouth: 1 }),
      at(3.6, 'hold', idle, ready, { mouth: 0 }),
    ],
    cues: [{ t: 0.42, cue: 'pick_up', at: vAdd(DISH, [0, 0.1, 0]) }, { t: 0.72, cue: 'bite' }, { t: 1.14, cue: 'bite' }, { t: 1.36, cue: 'bite' }, { t: 1.58, cue: 'bite' }],
    story: [[0.3, 'picks a morsel'], [0.66, 'in it goes'], [1.14, 'bowl up, shovels'], [1.58, 'and again'], [2.3, 'chews, eyes shut'], [3.0, 'well, that is good']],
  };
})();

const GUEST_CUP: Vec3 = [0.18, 0.752, -0.84];
const pour = ((): ClipSpec => {
  const pot = (spout: Vec3, tilt: number): Key => R('teapot', 'spout', spout, [0, Math.cos(tilt), -Math.sin(tilt)], [0, -Math.sin(tilt), -Math.cos(tilt)]);
  const over = (h: number): Vec3 => [GUEST_CUP[0], h, GUEST_CUP[2]];
  const lid = (w = 1): Partial<Key> => ({ Lon: w, Lat: [0, 0.303, 0.003], Ledge: [0.9, -0.35, -0.25], Lup: [0.2, 0.3, -1], flatL: 1, Lpole: [-1, -0.4, 0] });
  const hip: Partial<Key> = { Lon: 0, ...palm([-0.32, 0.97, -0.03], [0.5, -0.25, -0.5], [0.3, 1, 0], 0), Lpole: [-1, 0, 0.35] };
  const calm = stand({ waistPitch: 0.08, look: [0.1, 0.12] }), bow = stand({ waistPitch: 0.42, crouch: 0.06, look: [0, 0.16] }), tall = stand({ waistPitch: 0.1, waistYaw: -0.1, lift: 0.03, look: [0, 0.34] });
  const home = pot([0.2, 1.16, -0.74], -0.08);
  return {
    id: 'tavern_pour_tea', name: 'Long-Spout Pour', group: 'tavern', seconds: 4.4, loop: true, seat: 0, look: 'inn_host',
    props: [{ acc: 'teapot', holds: [{ t: 0, on: 'R' }] }, { acc: 'tea_cup', holds: [{ t: 0, on: { at: GUEST_CUP } }] }],
    sets: [{ id: 'inn_table', at: [0, 0, -0.94] }],
    keys: [
      at(0, 'hold', calm, home, lid(), { R: [0.101, 1.058, -0.264], waistYaw: -0.087, Lpole: [-1.05, -0.33, -0.14], footL: [-0.15, -0.06], footR: [0.16, 0.1], Rpole: [1, -0.3, 0.1] }),
      at(0.32, 'hold', stand({ waistPitch: 0.02, look: [0.05, 0.05] }), pot([0.24, 1.26, -0.68], -0.22), { R: [0.12, 1.127, -0.214], Lat: [0, 0.296, -0.003], Ledge: [0.885, -0.306, -0.232], Lup: [0.275, 0.27, -0.916], Lpole: [-1.6, -0.11, 0.16], Rpole: [0.83, 0.045, 0] }),
      at(0.58, 'hold', bow, pot(over(1.0), 0.35), { R: [0.142, 1.056, -0.346], Rup: [-0.13, 0.975, -0.32], Lat: [-0.029, 0.307, 0.021], Ledge: [0.86, -0.44, -0.25], Lup: [0.2, 0.25, -1.03], Lpole: [-1.56, -0.31, -0.23], Rpole: [0.81, -0.37, 0.12] }),
      at(0.72, bow, pot(over(0.98), 0.64), { fx: 1 }, lid(0.6), { Lpole: [-1.5, -0.3, 0], Rpole: [1, -0.3, 0.1] }),
      // Up goes the pot, and the stream with it.
      at(1.25, tall, pot(over(1.42), 0.66), hip, { fx: 1, footL: [-0.15, -0.06, 0.2, 0.2], footR: [0.16, 0.1, 0.2, 0.35] }),
      at(1.85, 'hold', tall, pot(over(1.45), 0.66), { fx: 1 }),
      at(2.14, bow, pot(over(1.02), 0.54), { fx: 1, footL: [-0.15, -0.06], footR: [0.16, 0.1] }),
      at(2.24, 'hold', bow, pot([0.18, 1.08, -0.82], -0.25), { fx: 0 }),
      at(2.36, { Lon: 0, L: [-0.4, 1.05, -0.22] }),
      at(2.5, 'hold', stand({ waistPitch: 0.02, look: [0, 0.1] }), pot([0.22, 1.22, -0.72], -0.1), lid(), { R: [0.13, 1.11, -0.24], Lat: [-0.06, 0.29, 0.01], Ledge: [0.95, -0.41, -0.39], Lup: [0.1, 0.26, -1.09], Lpole: [-1.11, -0.83, -0.4] }),
      // After you.
      at(2.82, 'hold', stand({ waistPitch: 0.36, waistYaw: -0.22, crouch: 0.03, look: [0.1, -0.1, 0.1] }), pot([0.32, 1.12, -0.76], -0.08), lid(0), palm([-0.1, 1.0, -0.665], [0.35, 0.1, -1], [-0.5, 1, 0]), { Lpole: [-0.6, -1, 0.3], eyes: 1 }),
      at(3.45, 'hold', stand({ waistPitch: 0.38, waistYaw: -0.22, crouch: 0.03, look: [0.1, -0.1, 0.1] }), { eyes: 1 }),
      at(3.68, { L: [-0.22, 1.2, -0.46], Lpole: [-1, -0.5, 0] }),
      at(3.95, 'hold', calm, home, lid(), { R: [0.101, 1.058, -0.264], waistYaw: -0.087, Lpole: [-1.05, -0.33, -0.14], eyes: 0 }),
    ],
    cues: [{ t: 0.72, cue: 'pour', at: GUEST_CUP }, { t: 2.24, cue: 'set_down' }, { t: 2.82, cue: 'bow' }],
    story: [[0.32, 'pot back'], [0.7, 'bows in, low'], [1.5, 'the long pour'], [2.2, 'down and cut'], [2.5, 'not a drop'], [3.1, 'after you']],
  };
})();

const cheer = ((): ClipSpec => {
  const idle = sit({ waistPitch: 0.12, look: [0.1, 0.02] }), coil = sit({ waistPitch: 0.4, crouch: 0.25, look: [0, -0.1] });
  const up = stand({ waistPitch: -0.12, waistYaw: 0.12, lift: 0.03, go: [0, -0.2], look: [0.05, -0.42] }), sunk = stand({ ...up, crouch: 0.03, lift: 0 });
  const cup = (to: Vec3, up_: Vec3, edge: Vec3 = [-0.6, 0, -0.8]): Key => R('tea_cup', 'base', to, up_, edge), low = cup(CUP_HOME, UP, CUP_EDGE), high = cup([0.34, 1.84, -0.43], [-0.12, 1, -0.14], [0.1, 0, -1]);
  const laugh = (k: number): Required<Body> => sit({ waistPitch: -0.2 + k * 0.13, waistRoll: 0.05, look: [0.12, -0.5 + k * 0.1, 0.1] });
  const knee = (h: number): Key => palm([-0.17, 0.79 + h, -0.27], [0.2, -0.05 - h, -1], [1, 0, 0.2]);
  const held = cup([0.34, 1.08, -0.5], [0.1, 1, 0]);
  return {
    id: 'tavern_cheer_laugh', name: 'Bottoms Up!', group: 'tavern', seconds: 4.4, loop: true, seat: 0.5, look: 'villager_russet',
    props: [{ acc: 'tea_cup', holds: [{ t: 0, on: 'R' }] }],
    sets: [{ id: 'inn_stool', at: [0, 0, 0] }, { id: 'inn_table', at: [0, 0, -0.875] }],
    keys: [
      at(0, 'hold', SEATED, idle, low, LAP_L),
      at(0.4, 'hold', coil, cup([0.24, 0.79, -0.66], UP, CUP_EDGE)),
      // Out of the seat, cup to the rafters.
      at(0.6, 'hold', up, high, palm([-0.5, 1.42, -0.2], [-0.5, 0.85, -0.2], [0.8, 0.5, 0], 0), { mouth: 1, Lpole: [-0.5, -1, 0], Rpole: [0.9, -0.4, 0.2], footL: [-0.15, -0.22, 0.25, 0.2], footR: [0.15, -0.22, 0.25, 0.2] }),
      at(0.7, 'hold', sunk, cup([0.34, 1.8, -0.43], [-0.12, 1, -0.14], [0.1, 0, -1]), { footL: [-0.15, -0.22, 0.25], footR: [0.15, -0.22, 0.25] }),
      at(1.25, 'hold', sunk, { mouth: 1 }),
      // And down again, laughing.
      at(1.56, 'hold', laugh(0), held, palm([-0.34, 1.18, -0.3], [0.1, 0.3, -1], [1, 0.2, 0]), { mouth: 1, eyes: 1, Lpole: [-0.45, -1, 0.5] }),
      at(1.68, laugh(1), held, knee(0)), at(1.8, laugh(0), knee(0.13)), at(1.92, laugh(1), knee(0)), at(2.04, laugh(0), knee(0.13)), at(2.16, laugh(1), knee(0)),
      at(2.34, 'hold', laugh(-0.3), knee(0)), at(2.46, laugh(0.6)), at(2.58, laugh(-0.3)), at(2.7, laugh(0.6)), at(2.84, 'hold', laugh(-0.1), { mouth: 1, eyes: 1 }),
      at(3.2, 'hold', sit({ waistPitch: 0.05, look: [0.12, -0.05, 0.06] }), LAP_L, { mouth: 0, eyes: 1 }),
      at(3.5, 'hold', sit({ waistPitch: 0.22, look: [0.1, 0.06] }), low, { eyes: 0 }),
      at(3.9, 'hold', idle),
    ],
    cues: [{ t: 0.6, cue: 'cheer', at: [0.28, 1.97, -0.5], burst: { kind: 'drop', n: 9 } }, { t: 1.68, cue: 'slap', at: [-0.2, 0.76, -0.3] }, { t: 1.92, cue: 'slap', at: [-0.2, 0.76, -0.3] }, { t: 2.16, cue: 'slap', at: [-0.2, 0.76, -0.3] }, { t: 3.5, cue: 'set_down', at: CUP_HOME }],
    story: [[0.4, 'sinks to spring'], [0.62, 'bottoms up!'], [1.1, 'holds the toast'], [1.68, 'drops, slaps a knee'], [2.34, 'roars'], [3.2, 'oh, dear me']],
  };
})();

// ============================================================================ stewards

const STAND_AT: Vec3 = [0, 0, -0.9];
const light = ((): ClipSpec => {
  const wick = (i: number): Vec3 => vAdd(vAdd(STAND_AT, WICKS[i]), [0, 0.05, 0.02]);
  const reach: Vec3 = [-0.12, 0.42, -0.9], first: Vec3 = [-0.145, 0.392, -0.812], third: Vec3 = [-0.18, 0.46, -0.94];
  const taper = (to: Vec3, up: Vec3): Key => R('candle_taper', 'tip', to, up, [-0.5, 0, -0.4]);
  const guard = (w = 1): Partial<Key> => ({ Lon: w, Lat: [-0.11, 0.4, 0], Ledge: [0.45, 0.35, -0.85], Lup: [0.2, 1, 0.3], flatL: 1, Lpole: [-1, -0.5, 0] });
  const calm = stand({ waistPitch: 0.04, look: [0, 0.06] }), home = taper([0.13, 1.56, -0.5], [-0.05, 0.96, -0.28]);
  const lean = (x: number, y: number): Required<Body> => stand({ waistPitch: 0.26, waistYaw: -x * 0.5, lift: y, go: [x * 0.25, -0.05], look: [-x * 0.5, 0.0 - y] });
  const puff = stand({ waistPitch: 0.16, look: [0, 0.1] }), draw = stand({ waistPitch: -0.1, look: [0, -0.06] }), blown: Vec3 = [-0.02, 0.93, -0.36];
  const feet: Partial<Key> = { footL: [-0.13, -0.05], footR: [0.13, 0.03] }, toes: Partial<Key> = { footL: [-0.13, -0.05, 0.2, 0.28], footR: [0.13, 0.03, 0.2, 0.34] };
  return {
    id: 'steward_light_candle', name: 'Light the Candles', group: 'steward', seconds: 5.2, loop: true, seat: 0, look: 'room_steward',
    props: [{ acc: 'candle_taper', holds: [{ t: 0, on: 'R' }] }],
    sets: [{ id: 'brass_candle_stand', at: STAND_AT }],
    keys: [
      at(0, 'hold', feet, calm, home, guard(), { Rpole: [1, -0.6, 0.1] }),
      at(0.35, 'hold', stand({ waistPitch: -0.04, look: [-0.1, 0] }), taper([0.2, 1.58, -0.42], [0, 0.98, -0.2])),
      at(0.62, 'hold', lean(0.24, 0), taper(wick(0), first), { waistYaw: -0.123, go: [0.088, -0.078], Lpole: [-1.13, -0.41, -0.03], Lat: [-0.141, 0.379, -0.014], Ledge: [0.55, 0.28, -0.83], Lup: [0.1, 1.05, 0.25], Rpole: [0.98, -0.3, 0.18] }), at(0.95, 'hold', lean(0.24, 0), taper(vAdd(wick(0), [0, -0.01, 0]), first), { waistYaw: -0.123, go: [0.088, -0.078] }),
      at(1.1, lean(0.12, 0.02), taper([0.13, 1.45, -0.84], reach), guard(), { Rpole: [1, -0.6, 0.1] }, { footL: [-0.13, -0.05, 0.2, 0.14], footR: [0.13, 0.03, 0.2, 0.17] }),
      at(1.28, 'hold', toes, lean(0, 0.045), taper(wick(1), reach)), at(1.62, 'hold', lean(0, 0.045), taper(vAdd(wick(1), [0, -0.01, 0]), reach)),
      at(1.78, lean(-0.12, 0.02), taper([-0.12, 1.45, -0.84], [-0.176, 0.436, -0.858]), { waistYaw: 0.1, Rpole: [1, -0.4, 0.12], Lpole: [-0.8, -0.43, 0.05] }, { footL: [-0.13, -0.05, 0.2, 0.14], footR: [0.13, 0.03, 0.2, 0.17] }),
      at(1.96, 'hold', feet, lean(-0.24, 0), taper(wick(2), third), { waistYaw: 0.21, Rpole: [1.05, -0.27, 0.07], Lpole: [-1.24, -0.4, 0], Lat: [-0.134, 0.397, -0.014] }), at(2.3, 'hold', lean(-0.24, 0), taper(vAdd(wick(2), [0, -0.01, 0]), third), { waistYaw: 0.21 }),
      // Draws breath, and out with the taper.
      at(2.66, 'hold', draw, taper(vAdd(lips(puff, 0.2), [0, -0.01, 0.06]), blown), { R: [0.02, 0.96, -0.23] }, guard(0), palm([-0.14, 1.2, -0.34], [0.75, 0.35, -0.3], [0.3, 1, 0.1])),
      at(2.9, 'hold', draw), at(3.0, 'hold', puff, taper(vAdd(lips(puff, 0.2), [0, -0.02, 0]), blown), { mouth: 0.8 }), at(3.22, 'hold', puff, { mouth: 0.8 }),
      // There. Is that not pretty?
      at(3.6, 'hold', stand({ waistPitch: -0.03, waistRoll: 0.07, hipYaw: 0.1, go: [-0.04, 0.05], look: [0.05, 0.02, 0.2] }), taper([0.16, 1.5, -0.38], [0.1, 0.97, -0.2]), { R: [0.1, 1.0, -0.28] }, palm([-0.03, 1.15, -0.31], [0.9, 0.3, -0.2], [-0.2, 1, 0]), { mouth: 0, eyes: 0 }),
      at(4.05, 'hold', { eyes: 1 }), at(4.55, 'hold', { eyes: 1 }),
      at(4.95, 'hold', calm, home, guard(), { eyes: 0 }),
    ],
    cues: [{ t: 0.86, cue: 'light', at: wick(0) }, { t: 1.54, cue: 'light', at: wick(1) }, { t: 2.22, cue: 'light', at: wick(2) }, { t: 3.04, cue: 'blow_out', at: vAdd(lips(puff, 0.28), [0, 0.03, 0]), burst: { kind: 'smoke', n: 5 } }],
    story: [[0.35, 'shields the flame'], [0.92, 'one'], [1.58, 'on tiptoe, two'], [2.26, 'three'], [3.06, 'puff'], [4.2, 'admires them']],
  };
})();

const sweep = ((): ClipSpec => {
  /** A swept pose: the body, where the straw is, which way the shaft runs, how it lies in the palm, and the elbows. */
  const pose = (b: Body, tip: Vec3, dir: Vec3, roll: readonly [number, number], Rpole: Vec3, Lpole: Vec3, Ledge: Vec3): Key => {
    const d = vNorm(dir);
    return { ...stand(b), ...R('broom', 'tip', tip, d, vNorm([1, roll[1], roll[0]])), Lon: 1, Lat: getAccessory('broom').points.top, Lup: [-d[0], -d[1], -d[2]], Ledge, flatL: 0, Rpole, Lpole };
  };
  const right = (x = 0): Key => pose({ hipYaw: -0.14, waistYaw: -0.06, waistPitch: 0.27, crouch: 0.08, go: [0.13, -0.08], look: [-0.1, 0.18] }, [0.57 + x, 0.03, -0.86], [0.32, -0.89, -0.33], [0.23, 0.09], [0.6, -0.54, 0.04], [-0.92, 0.03, 0.02], [0.6, -0.09, -0.79]);
  const mid = pose({ hipYaw: 0.03, waistYaw: 0.02, waistPitch: 0.31, crouch: 0.1, go: [0, -0.08], look: [0, 0.18] }, [-0.05, 0.02, -0.92], [-0.04, -0.95, -0.29], [0.12, 0.08], [0.9, -0.5, -0.11], [-1.12, -0.24, -0.03], [0.56, -0.07, -0.97]);
  const left = (x = 0): Key => pose({ hipYaw: 0.19, waistYaw: 0.2, waistPitch: 0.32, crouch: 0.08, go: [-0.12, -0.1], look: [0.1, 0.2] }, [-0.59 - x, 0.03, -0.88], [-0.355, -0.907, -0.258], [0.25, -0.28], [0.7, -0.8, 0.31], [-1.44, -0.22, 0.04], [0.51, -0.25, -1.04]);
  const lifted = pose({ waistPitch: 0.21, crouch: 0.05, go: [-0.027, -0.07], look: [0, 0.3] }, [0, 0.1, -1.0], [-0.004, -0.854, -0.424], [-0.2, -0.31], [1.05, -0.77, -0.07], [-1.07, -0.02, -0.17], [0.46, 0.04, -0.98]);
  const flick = pose({ hipYaw: 0.19, waistYaw: 0.245, waistPitch: 0.245, crouch: 0.08, go: [-0.1, -0.1], look: [0.1, 0.22] }, [-0.76, 0.2, -0.86], [-0.626, -1.092, -0.36], [0.45, -0.13], [0.7, -1.23, -0.09], [-0.47, -0.46, -0.46], [0.56, 0.25, -0.95]);
  const stroke = (t: number, x = 0): Key[] => [at(t, mid), at(t + 0.11, 'hold', left(x))];
  const V: Vec3 = [0.0, -1, -0.03], rest = stand({ waistPitch: 0.02, waistYaw: -0.08, go: [0.06, 0], look: [0.1, -0.08, -0.06] });
  const upright: Key = { ...R('broom', 'tip', [0.34, 0.01, -0.37], V, [0.95, -0.06, 0.01]), Lpole: [-1, -0.05, -0.18], t: 0 };
  return {
    id: 'steward_sweep_broom', name: 'Sweep the Floor', group: 'steward', seconds: 4.2, loop: true, seat: 0, look: 'room_steward',
    props: [{ acc: 'broom', holds: [{ t: 0, on: 'R' }] }],
    sets: [],
    keys: [
      at(0, 'hold', right(), { footL: [-0.23, -0.12, 0.3], footR: [0.24, 0.1, 0.3] }),
      at(0.24, 'hold', right(0.02)), ...stroke(0.35), at(0.68, 'hold', left(0.02)),
      at(0.86, lifted), at(1.06, 'hold', right()), at(1.2, 'hold', right(0.02)), ...stroke(1.31), at(1.64, 'hold', left(0.02)),
      // One last flick for the corner.
      at(1.8, lifted), at(1.98, 'hold', right(0.02)), ...stroke(2.07), at(2.27, 'hold', flick), at(2.5, 'hold', { fx: 0 }),
      // Phew.
      at(2.58, { Lon: 0, L: [-0.4, 1.42, -0.52], Lpole: [-1, -0.5, -0.3] }),
      at(2.82, 'hold', rest, upright, { Rpole: [0.85, -0.81, 0.25] }, { Lon: 0, ...palm(vAdd(lips(rest), [-0.16, 0.2, -0.14]), [0.9, 0.25, -0.25], [-0.2, 0.6, -0.5], 0), Lpole: [-1.09, -0.15, -0.2], eyes: 1 }),
      at(3.06, 'hold', palm([0.09, 1.725, -0.34], [0.9, 0.3, 0.05], [-0.2, 0.6, -0.5], 0), { eyes: 1 }),
      at(3.19, { L: [-0.38, 1.4, -0.42] }),
      at(3.3, 'hold', { Rpole: [0.75, -0.54, 0.2] }, palm([-0.34, 0.95, -0.1], [0.5, -0.1, -0.6], [0.3, 1, 0], 0), { Lpole: [-1, 0, 0.35], eyes: 0 }), at(3.6, 'hold', { mouth: 0 }),
      at(3.82, { Lon: 0, L: [-0.25, 1.13, -0.42] }),
      at(4.02, 'hold', right()),
    ],
    cues: [{ t: 0.38, cue: 'sweep', at: [-0.3, 0.04, -0.85], burst: { kind: 'dust', n: 7 } }, { t: 1.34, cue: 'sweep', at: [-0.3, 0.04, -0.85], burst: { kind: 'dust', n: 7 } }, { t: 2.12, cue: 'sweep', at: [-0.5, 0.06, -0.8], burst: { kind: 'dust', n: 10 } }],
    story: [[0.22, 'winds to the right'], [0.36, 'hips first'], [0.5, 'snap, dust flies'], [0.86, 'lifts back'], [2.3, 'flicks the corner'], [3.02, 'phew']],
  };
})();

const serve = ((): ClipSpec => {
  const PUT: Vec3 = [0.2, 0.752, -0.74], under = getAccessory('tea_tray').points.under, seatOn = getAccessory('tea_tray').points.seat;
  const tray = (c: Vec3, tilt = 0): Key => { const up: Vec3 = [0, Math.cos(tilt), Math.sin(tilt)]; return { t: 0, L: vAdd(c, qRot(heldQuat(up, AHEAD), under)), Lup: up, Ledge: AHEAD }; };
  const rim = (w: number): Partial<Key> => ({ Ron: w, Rat: [0.33, 0.02, 0.02], ...(w > 0 ? { Rup: UP, Redge: [-0.35, 0, -1] as Vec3 } : {}) });
  const cupAt = (to: Vec3): Key => R('tea_cup', 'base', to, UP, [-0.3, 0, -1]);
  const T0: Vec3 = [-0.1, 1.055, -0.425], T1: Vec3 = [-0.2, 1.06, -0.5], on = (c: Vec3): Vec3 => vAdd(c, seatOn);
  const proud = stand({ waistPitch: -0.03, look: [0, -0.02] }), give = stand({ waistPitch: 0.4, waistYaw: 0.18, crouch: 0.07, go: [0.02, -0.04], look: [-0.12, 0.14] });
  const HUG: Vec3 = [-0.02, 1.08, -0.28], deep = stand({ waistPitch: 0.62, lean: 0.18, crouch: 0.05, go: [0, 0.2], look: [0, 0.3] });
  const step: Partial<Key> = { footL: [-0.13, 0.12], footR: [0.13, 0.14] };
  return {
    id: 'steward_serve_tray', name: 'Serve the Tea', group: 'steward', seconds: 4.6, loop: false, seat: 0, look: 'room_steward',
    props: [{ acc: 'tea_tray', holds: [{ t: 0, on: 'L', grip: under }] }, { acc: 'tea_cup', holds: [{ t: 0, on: { prop: 0, at: seatOn } }, { t: 1, on: 'R' }, { t: 1.52, on: { at: PUT, yaw: 0.29 } }] }],
    sets: [{ id: 'inn_table', at: [0, 0, -0.94] }],
    keys: [
      at(0, 'hold', proud, tray(T0), rim(1), { L: [-0.105, 1.015, -0.4] }, { footL: [-0.11, -0.03], footR: [0.11, 0.02], Lpole: [-0.38, -0.88, 0.12], R: [0.3, 1.12, -0.4], Rpole: [1, -0.5, 0.2] }),
      at(0.3, 'hold', stand({ waistPitch: 0.1, crouch: 0.02, look: [0, 0.05] }), tray([-0.1, 1.035, -0.425])),
      at(0.6, 'hold', stand({ waistPitch: 0.12, look: [-0.1, 0.24] }), tray(T1), rim(1)),
      at(0.8, rim(0), { R: [0.3, 1.24, -0.38] }),
      at(1, 'hold', stand({ waistPitch: 0.12, look: [-0.12, 0.26] }), tray(T1), cupAt(on(T1))),
      at(1.18, stand({ waistPitch: 0.16, look: [-0.1, 0.18] }), cupAt([0.1, 1.24, -0.58])),
      at(1.45, 'hold', give, tray([-0.24, 1.06, -0.56]), cupAt(PUT)),
      at(1.66, 'hold', give, cupAt(PUT)),
      at(1.9, stand({ waistPitch: 0.2, waistYaw: 0.1, look: [-0.05, 0.1] }), tray(T1), { R: [0.3, 1.05, -0.5], Redge: [0, 0, -1] }),
      at(2.2, 'hold', proud, tray(T0), rim(1), { L: [-0.105, 1.015, -0.4] }),
      // A step back, and down she goes.
      at(2.36, stand({ waistPitch: 0.02, go: [0, 0.1], look: [0, 0] }), tray(vAdd(T0, [0.04, -0.02, 0.09])), { L: [-0.085, 1.025, -0.3] }, { footL: [-0.13, 0.05, 0.2, 0.3, 0.05] }),
      at(2.5, 'hold', stand({ waistPitch: -0.05, go: [0, 0.18], look: [0, -0.05] }), step, tray(HUG), { L: [-0.05, 1.04, -0.2] }),
      at(2.78, 'hold', deep, tray([-0.02, 0.89, -0.46], 0), { eyes: 1 }), at(3.5, 'hold', deep, { eyes: 1 }),
      at(3.95, 'hold', stand({ waistPitch: 0, go: [0, 0.18], look: [0.04, 0, 0.1] }), tray(HUG), { L: [-0.05, 1.04, -0.2] }, { eyes: 0 }),
    ],
    cues: [{ t: 1, cue: 'pick_up' }, { t: 1.45, cue: 'set_down', at: PUT }, { t: 2.5, cue: 'step' }, { t: 2.78, cue: 'bow' }],
    story: [[0.1, 'arrives with the tray'], [1.0, 'takes the cup'], [1.5, 'sets it before you'], [2.2, 'both hands again'], [3.1, 'bows deep'], [4.1, 'will that be all?']],
  };
})();

const tidy = ((): ClipSpec => {
  const FLOOR: Vec3 = [0, 0, -0.44], SHELF: Vec3 = [0, 0.752, -0.92];
  const both: Partial<Key> = { Lon: 1, Lat: getAccessory('linen_basket').points.left, Lup: [0, 1, 0], Ledge: [0.15, 0, -1] };
  const hold = (c: Vec3): Key => R('linen_basket', 'base', c, UP, AHEAD);
  const down = stand({ waistPitch: 0.72, lean: 0.36, crouch: 0.4, go: [0, 0.06], look: [0, -0.1] }), back = stand({ waistPitch: -0.16, crouch: 0.05, go: [0, 0.06], look: [0, 0.05] });
  const place = stand({ waistPitch: 0.42, crouch: 0.07, go: [0, -0.3], look: [0, 0.16] }), near = stand({ waistPitch: 0.4, go: [0, -0.28], look: [0, 0.26] });
  const squat: Partial<Key> = { footL: [-0.3, 0.07, 0.75, 0.3], footR: [0.3, 0.07, 0.75, 0.3] }, wide: Partial<Key> = { footL: [-0.2, 0.02, 0.35], footR: [0.2, 0.02, 0.35] };
  const front: Partial<Key> = { footL: [-0.14, -0.38], footR: [0.15, -0.1, 0.25, 0.25] }, closeUp: Partial<Key> = { footL: [-0.13, -0.38], footR: [0.13, -0.32] };
  const pat = (h: number): Key => palmR([0.07, 1.14 + h, -0.86], [-0.1, -0.05 - h, -1], [-1, 0, 0.1]), patL = palm([-0.27, 0.98, -0.72], [0.4, -0.3, -0.9], [0.5, 1, 0.1]);
  const akimbo: Partial<Key> = { ...palm([-0.34, 0.95, -0.36], [0.5, -0.3, -0.5], [0.3, 1, 0], 0), R: [0.34, 0.95, -0.36], Redge: [-0.5, -0.3, -0.5], Rup: [-0.3, 1, 0], flatR: 0, Rpole: [1, 0, 0.35], Lpole: [-1, 0, 0.35] };
  return {
    id: 'steward_tidy_lift', name: 'Lift and Tidy', group: 'steward', seconds: 4.6, loop: false, seat: 0, look: 'room_steward',
    props: [{ acc: 'linen_basket', holds: [{ t: 0, on: { at: FLOOR } }, { t: 0.62, on: 'R' }, { t: 1.95, on: { at: SHELF } }] }],
    sets: [{ id: 'inn_table', at: [0, 0, -1.1] }],
    keys: [
      at(0, 'hold', stand({ look: [0, 0.3] }), wide, { R: [0.38, 0.88, -0.1], L: [-0.38, 0.88, -0.1], Rup: [0, 0.35, -1], Lup: [0, 0.35, -1] }),
      at(0.28, stand({ waistPitch: 0.3, crouch: 0.16, look: [0, 0.2] }), { R: [0.4, 0.7, -0.26], L: [-0.4, 0.7, -0.26] }),
      at(0.4, stand({ waistPitch: 0.52, lean: 0.19, crouch: 0.29, go: [0, 0.03], look: [0, 0.05] }), { R: [0.36, 0.48, -0.4], L: [-0.36, 0.48, -0.4] }),
      at(0.52, 'hold', down, squat, hold(FLOOR), { L: [-0.235, 0.2, -0.44], Lup: [0, 1, 0], Ledge: [0.15, 0, -1], Rpole: [0.95, 0.3, 0.03], Lpole: [-0.92, 0.75, 0] }),
      at(0.62, 'hold', down, both), at(0.86, 'hold', stand({ ...down, go: [0, 0.075], crouch: 0.4, waistPitch: 0.78, look: [0, -0.16] }), { eyes: 1, Rpole: [0.95, 0.3, 0.03], Lpole: [-1.1, 0.46, 0.05] }),
      // With the legs, and up.
      at(1.12, 'hold', wide, back, hold([0, 0.84, -0.33]), { eyes: 0, Rpole: [0.9, -0.7, 0.3], Lpole: [-0.9, -0.7, 0.3] }),
      at(1.34, 'hold', stand({ waistPitch: -0.1, crouch: 0.03, go: [0, 0.04], look: [0, 0.05] }), hold([0, 0.86, -0.34])),
      at(1.56, stand({ waistPitch: 0.04, go: [0, -0.14], look: [0, 0.1] }), hold([0, 0.93, -0.58]), { footL: [-0.17, -0.2, 0.2, 0, 0.09] }),
      at(1.76, 'hold', place, front, hold(SHELF), both, { L: [-0.235, 0.952, -0.92] }), at(1.95, 'hold', place),
      at(2.16, near, closeUp, { Lon: 0 }, patL, pat(0.16)),
      at(2.28, near, pat(0)), at(2.4, near, pat(0.14)), at(2.52, 'hold', stand({ ...near, waistPitch: 0.43 }), pat(0)), at(2.72, 'hold', near),
      // Dusts off her hands, twice, and that is that.
      at(2.94, stand({ waistPitch: 0.02, go: [0, -0.3], look: [0, 0.14] }), palmR([0.06, 1.2, -0.68], [-0.2, 0.55, -0.8], [-0.8, 0.5, 0.2]), palm([-0.06, 1.1, -0.68], [0.2, 0.55, -0.8], [0.8, 0.5, 0.2])),
      at(3.04, { R: [0.05, 1.1, -0.68], L: [-0.05, 1.2, -0.68] }), at(3.14, { R: [0.05, 1.2, -0.68], L: [-0.05, 1.1, -0.68] }), at(3.24, { R: [0.05, 1.1, -0.68], L: [-0.05, 1.2, -0.68] }),
      at(3.56, 'hold', akimbo, stand({ waistPitch: -0.06, hipYaw: -0.12, go: [0.04, -0.32], look: [0.12, 0.04, 0.12] })),
      at(3.8, 'hold', stand({ waistPitch: -0.02, hipYaw: -0.12, go: [0.04, -0.32], look: [0.12, 0.2, 0.12] })), at(4, 'hold', stand({ waistPitch: -0.06, hipYaw: -0.12, go: [0.04, -0.32], look: [0.12, 0.02, 0.12] }), { eyes: 1 }),
    ],
    cues: [{ t: 0.62, cue: 'pick_up' }, { t: 0.86, cue: 'grunt' }, { t: 1.56, cue: 'step' }, { t: 1.76, cue: 'set_down', at: SHELF, burst: { kind: 'dust', n: 5 } }, { t: 2.28, cue: 'pat' }, { t: 2.52, cue: 'pat' }],
    story: [[0.55, 'down to it'], [0.86, 'takes the weight'], [1.2, 'up with the legs'], [1.8, 'onto the table'], [2.52, 'pat, pat'], [4.1, 'that is that']],
  };
})();

// ============================================================================ craftsmen, scholars and guards

const smith = ((): ClipSpec => {
  const HIT: Vec3 = [0.02, 0.806, -0.78], bar = (y = 0, x = 0): Key => L('smith_tongs', 'bar', [0.02 + x, 0.784 + y, -0.755], [0.42, -0.3, -0.86], [0.1, -1, 0]);
  const DOWN: Vec3 = [0, -1, 0], face = (to: Vec3, up: Vec3, edge: Vec3): Key => R('smith_hammer', 'face', to, up, edge), flat: Vec3 = [-0.26, 0.01, -0.95];
  const hit: Key = { ...face(HIT, flat, DOWN), Rpole: [1, -0.2, -0.2] }, bounce = (h: number): Key => face(vAdd(HIT, [0.02, h, 0.02]), [-0.21, 0.33, -0.92], [-0.01, -0.94, -0.3]);
  const high = (k: number): Key => ({ t: 0, R: [0.36 + 0.06 * k, 1.45 + 0.3 * k, -0.16 + 0.22 * k], Rup: vNorm([0.1, 0.92, -0.5 + 0.77 * k]), Redge: vNorm([0, 0.28 * k, -1]), Rpole: [0.92, -0.2, -0.18], L: [-0.168, 0.924, -0.398] });
  const over: Key = { t: 0, R: [0.28, 1.52, -0.4], Rup: [-0.1, 0.72, -0.68], Redge: [0, -0.68, -0.72] };
  const work = stand({ waistPitch: 0.34, crouch: 0.07, waistYaw: 0.06, go: [0, -0.06], look: [0, 0.14] }), struck = stand({ waistPitch: 0.46, crouch: 0.12, waistYaw: 0.16, go: [0, -0.06], look: [-0.06, 0.06] });
  const wind = (k: number): Required<Body> => stand({ waistPitch: 0.14 - 0.24 * k, crouch: 0.03, lift: 0.03 * k, hipYaw: -0.14 * k, waistYaw: -0.34 * k, go: [0.04 * k, 0.04 * k], look: [0.22 * k, 0.22] });
  const feet: Partial<Key> = { footL: [-0.2, -0.16, 0.3], footR: [0.22, 0.16, 0.35] }, toes: Partial<Key> = { footR: [0.22, 0.16, 0.35, 0.2] };
  return {
    id: 'craft_smith_hammer', name: 'Strike the Iron', group: 'craft', seconds: 3, loop: true, seat: 0, look: 'blacksmith',
    props: [{ acc: 'smith_hammer', holds: [{ t: 0, on: 'R' }] }, { acc: 'smith_tongs', holds: [{ t: 0, on: 'L' }] }],
    sets: [{ id: 'forge_anvil', at: [0.04, 0, -0.78] }],
    keys: [
      at(0, 'hold', feet, work, bounce(0.1), bar(), { Rpole: [0.95, -0.08, -0.24], Lpole: [-0.8, -0.8, 0.3] }),
      at(0.17, { R: [0.3, 1.12, -0.46], Rup: [-0.05, 0.65, -0.75], Redge: [0, -0.7, -0.7] }),
      at(0.36, wind(0.9), toes, high(0.9)), at(0.5, 'hold', wind(1), high(1)),
      at(0.57, stand({ waistPitch: 0.2, crouch: 0.06, waistYaw: -0.05, hipYaw: 0.08, look: [0.05, 0.2] }), over, { footR: [0.22, 0.16, 0.35] }),
      at(0.63, 'hold', struck, hit), at(0.69, 'hold', struck, hit), at(0.8, 'hold', work, bounce(0.09)),
      // A lighter one to true it up, the iron turned under it.
      at(0.98, 'hold', wind(0.35), high(0.35), bar(0.03, 0.01)), at(1.1, 'hold', work, hit, bar()), at(1.15, 'hold', hit), at(1.24, 'hold', bounce(0.06)),
      at(1.36, 'hold', hit), at(1.46, 'hold', bounce(0.07)), at(1.6, wind(0.2), { R: [0.25, 1.1, -0.42], Rup: [-0.05, 0.65, -0.75], Redge: [0, -0.7, -0.7], L: [-0.168, 0.915, -0.405] }),
      // And the big one.
      at(1.84, wind(1.05), toes, high(1.1)), at(2.02, 'hold', wind(1.25), high(1.2), { R: [0.418, 1.81, 0.1], Rup: [0.084, 0.915, 0.386], Rpole: [0.84, -0.27, -0.22], footL: [-0.2, -0.16, 0.3, 0.15], footR: [0.22, 0.16, 0.35, 0.35] }),
      at(2.09, stand({ waistPitch: 0.2, crouch: 0.06, waistYaw: -0.05, hipYaw: 0.1, look: [0.05, 0.2] }), over, feet),
      at(2.15, 'hold', stand({ ...struck, waistPitch: 0.52, crouch: 0.15 }), hit, { mouth: 1, eyes: 1 }), at(2.24, 'hold', hit, { mouth: 1, eyes: 1 }),
      at(2.42, 'hold', stand({ ...work, look: [0.05, 0.1] }), bounce(0.1), { mouth: 0, eyes: 0 }),
    ],
    cues: [{ t: 0.63, cue: 'strike', at: HIT, burst: { kind: 'spark', n: 10 } }, { t: 1.1, cue: 'tap', at: HIT, burst: { kind: 'spark', n: 4 } }, { t: 1.36, cue: 'tap', at: HIT, burst: { kind: 'spark', n: 4 } }, { t: 2.15, cue: 'strike', at: HIT, burst: { kind: 'spark', n: 14 } }],
    story: [[0.48, 'winds up'], [0.56, 'over'], [0.7, 'clang'], [1.1, 'tap, tap'], [2.02, 'up on the toes'], [2.22, 'the big one']],
  };
})();

const plane = ((): ClipSpec => {
  const Z = -0.5, TOP = 0.8135, LEFT: Vec3 = [-1, 0, 0];
  const body_ = (x: number, lift = 0, tilt = 0): Key => R('wood_plane', 'sole', [x, TOP + lift, Z], [tilt, 1, 0], LEFT);
  const two: Partial<Key> = { Lon: 1, Lat: [0, 0.135, -0.135], Lup: UP, Ledge: [-0.25, 0, -1], Lpole: [-0.9, -0.6, 0.3], Rpole: [0.9, -0.4, 0.5] };
  const back = stand({ hipYaw: -0.2, waistYaw: -0.18, waistPitch: 0.4, crouch: 0.1, go: [0.19, 0.0], look: [-0.1, 0.16] }), ahead = stand({ hipYaw: 0.3, waistYaw: 0.34, waistPitch: 0.42, crouch: 0.17, go: [-0.24, 0], look: [0.1, 0.12] });
  const mid = stand({ hipYaw: 0.12, waistYaw: -0.08, waistPitch: 0.42, crouch: 0.13, go: [-0.02, 0], look: [0, 0.14] }), feet: Partial<Key> = { footL: [-0.34, -0.03, 0.5], footR: [0.3, 0.08, 0.35] };
  const look_ = stand({ waistPitch: 0.42, waistYaw: -0.08, crouch: 0.05, go: [0.1, 0], look: [0.1, 0.24, 0.16] });
  const pass = (t: number): Key[] => [
    at(t, 'hold', back, body_(0.33)), at(t + 0.13, mid, body_(0.06), { footR: [0.3, 0.08, 0.35, 0.15] }), at(t + 0.28, 'hold', ahead, body_(-0.4), { footR: [0.3, 0.08, 0.35, 0.45] }), at(t + 0.5, 'hold', ahead, body_(-0.41)),
  ];
  const home = (t: number): Key[] => [at(t, stand({ ...mid, crouch: 0.06, waistPitch: 0.34 }), body_(-0.05, 0.09, 0.08), { footR: [0.3, 0.08, 0.35, 0.1] }), at(t + 0.2, back, body_(0.31, 0.03), { footR: [0.3, 0.08, 0.35] })];
  return {
    id: 'craft_carpenter_plane', name: 'Plane the Board', group: 'craft', seconds: 4.2, loop: true, seat: 0, look: 'carpenter',
    props: [{ acc: 'wood_plane', holds: [{ t: 0, on: 'R' }] }],
    sets: [{ id: 'planing_bench', at: [0, 0, Z], yaw: Math.PI / 2 }],
    keys: [
      at(0, 'hold', feet, back, body_(0.3), two), ...pass(0.3), ...home(1), ...pass(1.38), ...home(2.06),
      // Runs a palm down it, and likes what he feels.
      at(2.5, 'hold', look_, body_(0.34), { Lon: 0 }, palm([0.06, 0.862, -0.5], [-0.1, -0.05, -1], [1, 0, -0.1])),
      at(2.95, 'hold', stand({ ...look_, waistYaw: 0.1, go: [0.04, 0] }), palm([-0.34, 0.862, -0.5], [-0.35, -0.05, -1], [1, 0, -0.35])),
      at(3.25, 'hold', stand({ waistPitch: 0.22, go: [0.12, 0], look: [0.1, 0.05, 0.1] }), palm([-0.36, 1.02, -0.42], [0, 0.2, -1], [1, 0.3, 0]), { eyes: 1 }),
      at(3.6, 'hold', { eyes: 1 }),
      at(4.0, 'hold', back, body_(0.3), two, { eyes: 0 }),
    ],
    cues: [{ t: 0.42, cue: 'shave', at: [0, 0.9, Z], burst: { kind: 'shaving', n: 6 } }, { t: 1.5, cue: 'shave', at: [0, 0.9, Z], burst: { kind: 'shaving', n: 6 } }, { t: 2.95, cue: 'pat' }],
    story: [[0.28, 'weight on the back foot'], [0.44, 'drives through'], [0.62, 'full stretch'], [1.05, 'lifts it home'], [2.75, 'feels the grain'], [3.4, 'smooth as silk']],
  };
})();

const scholar = ((): ClipSpec => {
  const DESK: Vec3 = [0, 0, -0.815], BOOK: Vec3 = [0.02, 0.752, -0.65], well = vAdd(DESK, INK_WELL);
  const tip = (to: Vec3, up: Vec3 = [0.14, 0.95, 0.24]): Key => R('ink_brush', 'tip', to, up, [-0.5, 0, -0.8]);
  const line = (i: number, k: number, h = 0): Vec3 => [BOOK[0] + 0.13 - i * 0.048, 0.792 + h, BOOK[2] - 0.14 + k * 0.22];
  const write_ = sit({ waistPitch: 0.47, waistYaw: 0.08, look: [-0.05, 0.28] }), dipAt = sit({ waistPitch: 0.4, waistYaw: 0.02, look: [-0.3, 0.2] }), muse = sit({ waistPitch: -0.04, waistYaw: 0.05, look: [0.42, -0.22, 0.14] });
  const page = palm([-0.17, 0.825, -0.54], [0.43, -0.022, -0.99], [1, 0.023, 0.4]);
  const stroke = (t: number, i: number): Key[] => [
    at(t, line0(i), { fx: i }), at(t + 0.22, 'hold', sit({ waistPitch: 0.49, waistYaw: 0.08, look: [-0.05, 0.33] }), tip(line(i, 1)), { fx: i + 1 }), at(t + 0.34, write_, tip(line(i, 0.95, 0.09)), { fx: i + 1 }),
  ];
  function line0(i: number): Key { return { ...write_, ...tip(line(i, 0)), t: 0 }; }
  return {
    id: 'scholar_write_brush', name: 'Keep the Ledger', group: 'craft', seconds: 5.2, loop: true, seat: 0.5, look: 'scholar',
    props: [{ acc: 'ink_brush', holds: [{ t: 0, on: 'R' }] }, { acc: 'ledger', holds: [{ t: 0, on: { at: BOOK } }] }],
    sets: [{ id: 'inn_stool', at: [0, 0, 0] }, { id: 'writing_desk', at: DESK }],
    keys: [
      at(0, 'hold', SEATED, sit({ waistPitch: 0.2, look: [-0.1, 0.2] }), tip([0.22, 0.98, -0.66]), page, { Rpole: [1, -0.5, 0.2] }),
      at(0.3, 'hold', dipAt, tip(vAdd(well, [0, 0.01, 0]))), at(0.42, dipAt, tip(vAdd(well, [-0.03, 0.03, 0.02]))), at(0.54, 'hold', dipAt, tip(vAdd(well, [0, 0.01, 0]))),
      at(0.78, write_, tip(line(0, -0.15, 0.12))), ...stroke(0.94, 0), ...stroke(1.42, 1), ...stroke(1.9, 2),
      // What was the price of millet?
      at(2.66, 'hold', muse, R('ink_brush', 'tail', vAdd(lips(muse), [0.05, -0.02, -0.04]), [-0.35, 0.85, 0.35], [-0.7, 0, -0.7]), LAP_L),
      at(3.5, 'hold', sit({ waistPitch: -0.04, waistYaw: 0.05, look: [0.46, -0.26, 0.18] }), { eyes: 0 }),
      // Of course!
      at(3.66, 'hold', sit({ waistPitch: -0.08, look: [0, -0.1] }), tip([0.5, 1.3, -0.26], [0.1, 0.98, -0.1]), { mouth: 1 }), at(4.1, 'hold', { mouth: 1 }),
      at(4.5, 'hold', sit({ waistPitch: 0.26, look: [-0.04, 0.3] }), tip([0.16, 0.95, -0.72]), page, { mouth: 0, eyes: 1, fx: 3 }), at(4.78, 'hold', { eyes: 0, fx: 3 }),
      at(5.06, 'hold', sit({ waistPitch: 0.2, look: [-0.1, 0.2] }), tip([0.22, 0.98, -0.66]), { fx: 0 }),
    ],
    cues: [{ t: 0.3, cue: 'dip', at: well }, { t: 0.94, cue: 'write' }, { t: 1.42, cue: 'write' }, { t: 1.9, cue: 'write' }],
    story: [[0.3, 'dips, twice'], [0.94, 'brush down'], [1.16, 'one clean stroke'], [2.12, 'column three'], [3.1, 'the price of millet?'], [3.8, 'of course!']],
  };
})();

const guard = ((): ClipSpec => {
  const AT: Vec3 = [0.43, 0, -0.2], pole = (h: number, tilt = 0, x = 0): Key => R('guard_halberd', 'butt', [AT[0] + x, h, AT[2]], [-tilt * 0.3, 1, -tilt], AHEAD);
  const tall = stand({ waistPitch: -0.04, look: [0, 0] }), scanL = stand({ waistPitch: -0.03, waistYaw: 0.16, look: [0.72, 0.02] }), scanR = stand({ waistPitch: -0.03, waistYaw: -0.14, look: [-0.72, 0.02] });
  const belt: Partial<Key> = { ...palm([-0.37, 0.94, -0.1], [0.45, -0.3, -0.7], [0.3, 1, 0], 0), Lpole: [-1, -0.1, 0.5] };
  const chest: Partial<Key> = { ...palm([0.07, 1.235, -0.35], [1, 0.05, 0.05], [0, 1, -0.1], 0), Lpole: [-1, 0, -0.15] };
  const feet: Partial<Key> = { footL: [-0.17, 0, 0.4], footR: [0.17, 0, 0.4] }, heels: Partial<Key> = { footL: [-0.1, 0, 0.35], footR: [0.1, 0, 0.35] };
  return {
    id: 'guard_salute_watch', name: 'Stand Watch, Salute', group: 'craft', seconds: 5, loop: true, seat: 0, look: 'town_guard',
    props: [{ acc: 'guard_halberd', holds: [{ t: 0, on: 'R' }] }],
    sets: [],
    keys: [
      at(0, 'hold', feet, tall, pole(0), belt, { Rpole: [0.8, -1, 0.3] }),
      at(0.3, 'hold', tall), at(0.5, 'hold', scanL), at(1.05, 'hold', scanL), at(1.13, { eyes: 1 }), at(1.28, 'hold', scanR, { eyes: 0 }), at(1.85, 'hold', scanR),
      at(2.02, 'hold', stand({ waistPitch: 0.02, look: [0, 0.03] })),
      // Somebody worth a salute: heels, halberd, fist.
      at(2.2, 'hold', stand({ waistPitch: 0.1, crouch: 0.06, look: [0, 0.04] }), pole(0.03), palm([-0.42, 0.98, -0.3], [0.3, 0.1, -1], [0.6, 0.8, 0], 0), { footL: [-0.15, 0, 0.35, 0, 0.05] }),
      at(2.34, stand({ waistPitch: -0.06, lift: 0.02, look: [0, -0.06] }), pole(0.2), heels),
      at(2.44, 'hold', stand({ waistPitch: -0.1, look: [0, -0.1] }), pole(0), chest), at(2.56, 'hold', stand({ waistPitch: -0.06, look: [0, -0.06] }), pole(0), chest),
      at(3.3, 'hold', stand({ waistPitch: -0.06, look: [0, -0.06] })),
      at(3.5, 'hold', stand({ waistPitch: 0.2, look: [0, 0.16] })), at(3.72, 'hold', stand({ waistPitch: 0.2, look: [0, 0.16] })), at(3.92, 'hold', stand({ waistPitch: -0.06, look: [0, -0.04] }), chest),
      at(4.14, { footL: [-0.14, 0, 0.35, 0, 0.05] }), at(4.3, 'hold', feet, tall, pole(0), belt),
    ],
    cues: [{ t: 2.44, cue: 'thump', at: [AT[0], 0.02, AT[2]], burst: { kind: 'dust', n: 6 } }, { t: 2.46, cue: 'salute' }],
    story: [[0.7, 'eyes left'], [1.5, 'eyes right'], [2.2, 'somebody comes'], [2.34, 'halberd up'], [2.6, 'thump, salute'], [3.6, 'my lord']],
  };
})();

// ============================================================================ the list

export const CLIP_SPECS: readonly ClipSpec[] = [drink, eat, pour, cheer, light, sweep, serve, tidy, smith, plane, scholar, guard];
export const CLIP_IDS: readonly string[] = CLIP_SPECS.map((c) => c.id);

const baked = new Map<string, LifeClip>();
/** A clip by id, baked the first time it is asked for. */
export function lifeClip(id: string): LifeClip {
  let c = baked.get(id);
  if (!c) {
    const spec = CLIP_SPECS.find((s) => s.id === id);
    if (!spec) throw new Error(`no such clip '${id}'`);
    baked.set(id, (c = bake(spec)));
  }
  return c;
}
