/**
 * The Crimson Eclipse Priest: the cult's high priest, hovering a hand above the temple floor in
 * obsidian and blood-red vestments. Two rune halos turn against each other behind his shoulders,
 * and a ritual staff with a smoking censer floats at his side.
 */
import { CELL, hash, type Paint, type Sculpt, type Tone, type Vec3 } from '../../entities/schema';
import { TAU, add, bump, clamp01, lerp, loop, mix3, timeline, type Key } from '../maths';
import * as P from '../palette';
import { handTo, type Frame, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, glyph, mod, pairs, stroke, tower } from '../shapes';

const FRAME: Frame = { arm: 0.44, fore: 0.42, grip: 0.16, elbow: [0.8, -0.6, 0.2] };
const BODY_Y = 1.4;

// ============================================================================ vestments

/** Straight folds down a round skirt: light on the crest, dark in the crease. */
const folds = (count: number, dark: Tone, mid: Tone, light: Tone): Paint => (x, _y, z) => {
  const f = mod(Math.floor(((Math.atan2(z + 0.5, x + 0.5) + Math.PI) / TAU) * count * 4 + 0.5), 4);
  return f === 0 ? dark : f === 2 ? light : mid;
};
const robe = folds(9, P.OBSIDIAN_DARK, P.OBSIDIAN, P.OBSIDIAN_LIGHT);

const skirt1 = (s: Sculpt): void => {
  tower(s, -8, 3, (y) => ({ w: lerp(5, 6.6, Math.max(0, -y) / 8), d: lerp(4, 5.4, Math.max(0, -y) / 8), n: 2.4 }), robe);
  // Girdle: gold plates, a blood gem in front.
  tower(s, 0, 3, () => ({ w: 5.7, d: 4.7, n: 2.6 }), (x, y) => (y === 0 || y === 3 ? P.BROCADE_DARK : mod(x, 4) === 0 ? P.GOLD_LIGHT : P.GOLD));
  s.c(4, 0, 3, -6, -5, P.GOLD_LIGHT).c(2, 1, 2, -7, -6, P.RUNE);
};
const skirt2 = (s: Sculpt): void => {
  tower(s, -6, 2, (y) => ({ w: lerp(6.4, 8.2, Math.max(0, -y) / 6), d: lerp(5.2, 6.9, Math.max(0, -y) / 6), n: 2.4 }), (x, y, z) => {
    if (y < -3) return y === -4 ? P.GOLD : mod(Math.round(Math.atan2(z + 0.5, x + 0.5) * 9), 5) === 0 && y === -6 ? P.RUNE_DEEP : P.BLOOD;
    return (robe as (x: number, y: number, z: number) => Tone)(x, y, z);
  });
};
/** The hem hangs in torn points that fade into the dark. */
const hem = (s: Sculpt): void => {
  for (let y = 0; y > -8; y--) tower(s, y, y, () => ({ w: 8.2 + y * 0.12, d: 6.9 + y * 0.12, n: 2.4 }), (x, _y, z) => {
    const a = (Math.atan2(z + 0.5, x + 0.5) + Math.PI) / TAU, tooth = Math.abs(mod(a * 11, 1) - 0.5) * 2, r = Math.hypot((x + 0.5) / 8.2, (z + 0.5) / 6.9);
    const long = 1.5 + 4.5 * (1 - tooth) * (0.6 + 0.4 * hash(Math.floor(a * 11), 2, 0, 5));
    if (-y > long || (r < 0.72 && y < -1)) return null;
    return y > -2 ? P.BLOOD_DARK : -y > long - 1.6 ? P.BLOOD_DARK : tooth < 0.35 ? P.OBSIDIAN_LIGHT : P.OBSIDIAN;
  });
};

const banner = (w: number, long: number, sigil: readonly string[] | null, pointed: boolean) => (s: Sculpt): void => {
  const h = w / 2;
  for (let y = 0; y > -long; y--) for (let x = -h; x < h; x++) {
    const in_ = Math.abs(x + 0.5), cut = pointed ? long + y - in_ * 0.9 : 9;
    if (cut < 0) continue;
    s.box(x, x, y, y, 0, 0, in_ > h - 1 || cut < 1.2 ? P.GOLD : in_ > h - 2 || cut < 2.2 ? P.BLOOD_DARK : P.BLOOD);
  }
  if (sigil) glyph(s, -long + (pointed ? 5 : 2), 0, sigil, { g: P.GOLD_LIGHT, r: P.RUNE, k: P.VOID });
};
const ECLIPSE = ['.gg.', 'gkkg', 'gkkg', '.gg.'];
const SIGIL = ['.gg.', '.gg.', 'gggg', '.gg.', '.rr.', '.rr.'];

const torso = (s: Sculpt): void => {
  tower(s, 0, 12, (y) => ({ w: lerp(4.7, 6.4, Math.min(1, y / 8)) - (y > 10 ? (y - 10) * 1.4 : 0), d: lerp(3.8, 4.6, Math.min(1, y / 7)) - (y > 10 ? (y - 10) * 0.7 : 0), n: 2.6 }), (x, y, z) => {
    if (z > -2) return (robe as (x: number, y: number, z: number) => Tone)(x, y, z);
    // Crossed lapels, blood red edged in gold.
    const d = Math.abs(x + 0.5) - (y - 1) * 0.42;
    return d < -1.2 ? P.BLOOD_DARK : d < 0 ? P.BLOOD : d < 1 ? P.GOLD : P.OBSIDIAN;
  });
};
/** Shoulder mantle: three stiff layers that end in upturned points. */
const mantle = (s: Sculpt): void => {
  tower(s, -1, 2, (y) => ({ w: 9.4 - (y + 1) * 1.5, d: 5.8 - (y + 1) * 0.6, n: 2.5 }), (_x, y, z) => (y === -1 ? P.GOLD : y === 0 ? P.BLOOD : z < -3 ? P.OBSIDIAN_LIGHT : P.OBSIDIAN));
  for (let i = 0; i < 7; i++) s.pair(7 + i, 8 + i, -1 + Math.round(i * i * 0.13), (i < 5 ? 1 : 0) + Math.round(i * i * 0.13), -3 + (i >> 1), 3 - (i >> 1), (_x, y) => (i > 4 ? P.GOLD_LIGHT : y > Math.round(i * i * 0.13) ? P.OBSIDIAN : P.GOLD));
  // Long stole down the breast.
  s.pair(3, 4, -9, 0, -6, -5, (_x, y) => (mod(y, 4) === 0 ? P.GOLD_LIGHT : P.BLOOD)).pair(3, 4, -10, -10, -6, -5, P.GOLD);
};
/** A standing collar that frames the head like a fan. */
const collar = (s: Sculpt): void => {
  for (let x = -7; x <= 6; x++) {
    const a = Math.abs(x + 0.5), top = Math.round(7.5 - a * a * 0.06 + (a > 5 ? 1.5 : 0)), z = Math.round(2 - a * a * 0.09);
    s.box(x, x, 0, top, z, z + 1, (_x, y, zz) => (y >= top - 0.5 ? P.GOLD : zz === z ? (mod(x, 3) === 0 ? P.BLOOD_DARK : P.BLOOD) : P.OBSIDIAN));
  }
};

// ============================================================================ head

const head = (s: Sculpt): void => {
  // Deep hood, a little peak at the back.
  tower(s, -1, 9, (y) => ({ w: y > 7 ? 5.2 - (y - 7) * 1.1 : 5.2, d: 5 - (y > 7 ? (y - 7) * 0.9 : 0), z: 0.6 + (y > 6 ? (y - 6) * 0.4 : 0), n: 2.8 }), folds(7, P.OBSIDIAN_DARK, P.OBSIDIAN, P.OBSIDIAN_LIGHT));
  s.erase(-4, 3, -1, 7, -6, -3).box(-4, 3, -1, 7, -2, -2, P.VOID).pair(4, 4, -1, 6, -5, -4, P.BLOOD_DARK);
  // Porcelain mask: long, calm, weeping blood.
  s.pair(0, 2, -1, 7, -4, -3, P.PORCELAIN).pair(3, 3, 1, 7, -4, -3, P.PORCELAIN).pair(3, 3, 1, 2, -4, -3, P.PORCELAIN_SHADE).pair(0, 1, -2, -2, -4, -3, P.PORCELAIN_SHADE).pair(0, 0, 2, 4, -5, -5, P.PORCELAIN).pair(0, 0, 2, 2, -5, -5, P.PORCELAIN_SHADE);
  s.pair(1, 3, 4, 5, -4, -4, P.VOID).pair(1, 2, 4, 4, -4, -4, P.RUNE_HOT).pair(3, 3, 5, 5, -4, -4, P.RUNE_HOT);
  s.pair(2, 2, 0, 3, -4, -4, P.BLOOD_LIGHT).pair(0, 0, 6, 7, -5, -4, P.BLOOD_LIGHT).pair(0, 0, 0, 0, -4, -4, P.BLOOD);
};
/** The crown: a gold band and a great crescent lying on its back. */
const crown = (s: Sculpt): void => {
  tower(s, 0, 2, () => ({ w: 6, d: 5.6, z: 0.6, n: 2.8 }), (x, y) => (y === 1 && mod(x, 3) === 0 ? P.BLOOD_LIGHT : y === 0 ? P.BROCADE_DARK : P.GOLD)).tint(-5, 4, 2, 2, -4, 5, P.OBSIDIAN);
  tower(s, 3, 5, (y) => ({ w: 4.6 - (y - 3) * 1.2, d: 4.4 - (y - 3) * 1.2, z: 1, n: 2.4 }), (x, y) => (y === 5 ? P.BLOOD : mod(x, 3) === 0 ? P.OBSIDIAN_LIGHT : P.OBSIDIAN)).box(-1, 0, 6, 8, 0, 1, P.GOLD_LIGHT);
  for (let y = 0; y <= 11; y++) for (let x = -8; x <= 7; x++) {
    const a = x + 0.5, r = Math.hypot(a, y - 5.6), inner = Math.hypot(a, y - 7.9);
    if (r > 7 || inner < 5.5 || y > 10) continue;
    s.box(x, x, y - 1, y - 1, -6, -5, inner < 6.3 ? P.RUNE : y > 8 ? P.GOLD_LIGHT : mod(x + y, 5) === 0 ? P.BROCADE_DARK : P.GOLD);
  }
  s.c(2, 0, 1, -7, -7, P.RUNE_HOT);
};
/** The swallowed sun between its horns. */
const sun = (s: Sculpt): void => {
  s.disc('z', -1, 0, 8.2, P.RUNE).disc('z', -2, 0, 6.2, P.VOID);
  s.pair(4, 4, -1, 0, -1, 0, P.RUNE_HOT).c(2, 4, 4, -1, 0, P.RUNE_HOT).c(2, -5, -5, -1, 0, P.RUNE_HOT);
};

// ============================================================================ halos

const RUNES = [
  ['x.x', 'xxx', '.x.', 'xxx', 'x.x'], ['.x.', 'x.x', '.x.', '.x.', 'xxx'], ['xxx', '..x', '.x.', 'x..', 'xxx'], ['x.x', 'x.x', 'xxx', '..x', '..x'],
  ['.x.', 'xxx', '.x.', 'x.x', 'x.x'], ['xx.', 'x.x', 'xx.', 'x..', 'x.x'], ['xxx', 'x.x', '.x.', 'xxx', '.x.'], ['x..', 'xx.', 'x.x', '.xx', '..x'],
] as const;

/**
 * A wheel of light around the pivot: a rim, a hairline ring, runes riding between them and prongs
 * outside. Odd lattice, so it turns about the centre of a cell.
 */
const halo = (d: number, runes: number, inner: number, rim: Tone, line: Tone, rune: Tone, prongs: number) => (s: Sculpt): void => {
  s.disc('z', 0, 0, d, rim, d - 3.2).disc('z', 0, 0, inner, line, inner - 2.2);
  const at = (a: number, r: number): [number, number] => [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)];
  for (let i = 0; i < runes; i++) {
    const a = ((i + 0.5) / runes) * TAU, [cx, cy] = at(a, (d + inner) / 4 - 0.6);
    // Each rune stands on a small clear patch, so it never fuses with the rings.
    RUNES[i % RUNES.length].forEach((row, r) => [...row].forEach((c, k) => { if (c === 'x') s.set(cx + k - 1, cy + 2 - r, 0, rune); }));
  }
  for (let i = 0; i < prongs; i++) {
    const a = (i / prongs) * TAU, big = i % 2 === 0;
    for (let r = d / 2 - 2; r < d / 2 + (big ? 3.4 : 1.4); r += 0.5) { const [x, y] = at(a, r); s.set(x, y, 0, big ? rune : rim); if (big && r < d / 2 + 1) { const [u, v] = at(a + 0.07, r), [m, n] = at(a - 0.07, r); s.set(u, v, 0, rim).set(m, n, 0, rim); } }
  }
};

// ============================================================================ staff, runes, beam

const relic = (s: Sculpt): void => {
  s.box(-1, 0, -19, 14, -1, 0, (_x, y) => (mod(y, 10) === 0 ? P.GOLD_LIGHT : mod(y, 10) === 1 || mod(y, 10) === 9 ? P.BROCADE_DARK : mod(y, 3) === 0 ? P.OBSIDIAN_LIGHT : P.OBSIDIAN));
  s.box(-2, 1, -21, -19, -2, 1, P.GOLD).box(-1, 0, -25, -21, -1, 0, P.GOLD_LIGHT).box(-2, 1, 13, 15, -2, 1, P.GOLD);
  // A crescent head holding a red star, and the arm the censer hangs from.
  for (let y = 14; y <= 27; y++) for (let x = -7; x <= 6; x++) {
    const a = x + 0.5, r = Math.hypot(a, y - 20.5), inner = Math.hypot(a, y - 22.6);
    if (r <= 6.4 && inner >= 5.1 && y < 26) s.box(x, x, y, y, -1, 0, inner < 5.9 ? P.RUNE_DEEP : P.GOLD);
  }
  blob(s, 0, 21.5, 0, 2.3, 2.3, 2.3, P.RUNE, 2).c(2, 21, 21, -2, 1, P.RUNE_HOT);
  s.box(2, 7, 13, 14, -1, 0, P.BROCADE_DARK).box(7, 8, 12, 15, -1, 0, P.GOLD);
};
const censer = (s: Sculpt): void => {
  s.box(-1, 0, -7, 0, -1, 0, (_x, y) => (mod(y, 2) ? P.GOLD_LIGHT : P.BROCADE_DARK));
  tower(s, -14, -8, (y) => ({ w: [1.6, 2.9, 3.5, 3.5, 3.1, 2.2, 1.4][y + 14], d: [1.6, 2.9, 3.5, 3.5, 3.1, 2.2, 1.4][y + 14], n: 2.2 }), (x, y, z) => (y === -11 || (y === -10 && mod(x + z, 2) === 0) ? P.EMBER : y === -12 ? P.BROCADE_DARK : P.GOLD));
  s.box(-1, 0, -16, -15, -1, 0, P.GOLD).pair(3, 3, -10, -8, -1, 0, P.GOLD_LIGHT);
};
const smoke = (s: Sculpt): void => { stroke(s, [[0, 0, 0], [1, 4, 0], [-1, 8, 1], [1, 12, 0], [0, 15, 0]], (k) => 2.4 - 1.6 * k, (k) => (k < 0.3 ? P.EMBER : k < 0.65 ? P.RUNE_DEEP : P.BLOOD_DARK)); };

const tablet = (i: number) => (s: Sculpt): void => {
  const hot = i % 2 === 0, edge = hot ? P.RUNE : P.CYAN;
  s.round(-3, 3, -5, 5, 0, 0, 1, P.VOID).box(-3, 3, -5, 5, 0, 0, (x, y) => (Math.abs(x) === 3 && Math.abs(y) < 5 ? edge : Math.abs(y) === 5 && Math.abs(x) < 3 ? edge : null));
  RUNES[i % RUNES.length].forEach((row, r) => [...row].forEach((c, k) => { if (c === 'x') s.set(k - 1, 2 - r, 0, hot ? P.RUNE_HOT : P.CYAN_HOT); }));
};
const TABLETS = 6;

const orb = (s: Sculpt): void => {
  // A black sun in a burning ring; it grows out of nothing between the hands.
  blob(s, 0, 0, 0, 3.6, 3.6, 3.6, P.VOID, 2.2);
  s.disc('z', -1, 0, 12, (x, y) => (mod(Math.round(Math.atan2(y + 0.5, x + 0.5) * 5), 3) === 0 ? P.RUNE_HOT : P.RUNE), 8.2);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; for (let r = 5; r < (i % 2 ? 7 : 8.5); r++) s.set(Math.floor(Math.cos(a) * r), Math.floor(Math.sin(a) * r), 0, P.RUNE_HOT); }
};
const BEAM = 48;
const beam = (s: Sculpt): void => {
  s.box(-1, 0, -1, 0, -BEAM, 0, P.RUNE_HOT);
  for (let z = -BEAM; z <= -2; z++) {
    // Two spirals, crimson and cyan, wound about the white-hot core.
    const a = z * 0.42;
    for (const [o, tone] of [[0, P.RUNE], [Math.PI, P.CYAN]] as const) for (const w of [0, 0.35, 0.7]) s.set(Math.floor(Math.cos(a + o + w) * 2.6), Math.floor(Math.sin(a + o + w) * 2.6), z, tone);
  }
};

// ============================================================================ skeleton

const arms: BossBone[] = pairs([
  { id: 'arm', parent: 'chest', at: [0.42, 0.6, 0], sculpt: (s) => tower(s, -7, 2, (y) => ({ w: 3.2 + (y < 0 ? 0.35 : 0), d: 3.4, n: 2.6 }), folds(5, P.OBSIDIAN_DARK, P.OBSIDIAN, P.OBSIDIAN_LIGHT)) },
  { id: 'fore', parent: 'arm*', at: [0, -FRAME.arm, 0], sculpt: (s) => {
    tower(s, -6, 2, (y) => ({ w: lerp(3, 4.3, clamp01(-y / 6)), d: lerp(3.1, 4.5, clamp01(-y / 6)), n: 2.8 }), (x, y, z) => (y === -6 ? P.GOLD : y > -6 && y < -3 ? P.BLOOD : (folds(5, P.OBSIDIAN_DARK, P.OBSIDIAN, P.OBSIDIAN_LIGHT) as (x: number, y: number, z: number) => Tone)(x, y, z)));
    s.erase(-3, 2, -6, -6, -3, 2).box(-3, 2, -5, -5, -3, 2, P.VOID);
  } },
  // The long hanging mouth of the sleeve. Poses keep it plumb whatever the arm does.
  { id: 'sleeve', parent: 'fore*', at: [0, -0.2, 0.06], sculpt: (s) => {
    for (let y = 0; y > -15; y--) {
      const k = -y / 14, depth = Math.round(lerp(4, 6, Math.min(1, k * 1.5)) * (k > 0.72 ? 1 - (k - 0.72) * 2.2 : 1)), w = k > 0.85 ? 1 : 2;
      s.box(-w, w - 1, y, y, -depth, depth - 1, (x, _y, z) => {
        const edge = z <= -depth + 0 || z >= depth - 1 || k > 0.92;
        return edge ? (k > 0.55 ? P.GOLD : P.BLOOD_DARK) : Math.abs(z + 0.5) > depth - 2.2 || k > 0.8 ? P.BLOOD : mod(z + (x < 0 ? 1 : 0), 4) === 0 ? P.OBSIDIAN_LIGHT : P.OBSIDIAN;
      });
    }
  } },
  { id: 'hand', parent: 'fore*', at: [0, -FRAME.fore, 0], sculpt: (s) => {
    s.box(-2, 1, -3, 1, -1, 0, P.ASHEN).box(-2, 1, -2, -1, -2, -2, P.ASHEN_DARK);
    for (const [x, l] of [[-2, 2], [-1, 3], [0, 3], [1, 2]] as const) s.box(x, x, -3 - l, -4, -1, -1, P.ASHEN).box(x, x, -5 - l, -4 - l, -1, -1, P.GOLD_LIGHT);
    s.box(-3, -3, -3, -1, -2, -1, P.ASHEN).box(-3, -3, -4, -4, -2, -2, P.GOLD_LIGHT);
  } },
]);

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  { id: 'skirt1', parent: 'body', at: [0, 0, 0], fade: 0.85, motion: { sway: [0.02, 0, 0.02], freq: 0.3 }, sculpt: skirt1 },
  { id: 'skirt2', parent: 'skirt1', at: [0, -0.44, 0], motion: { sway: [0.035, 0, 0.03], freq: 0.3, phase: -0.8 }, sculpt: skirt2 },
  { id: 'hem', parent: 'skirt2', at: [0, -0.36, 0], motion: { sway: [0.06, 0, 0.05], freq: 0.3, phase: -1.6 }, sculpt: hem },
  { id: 'tabard', parent: 'skirt1', at: [0, 0, -0.35], rest: [0.13, 0, 0], motion: { sway: [0.03, 0, 0.01], freq: 0.35 }, sculpt: banner(6, 9, ECLIPSE, false) },
  { id: 'tabard2', parent: 'tabard', at: [0, -0.56, 0], scale: [0.98, 1, 0.9], motion: { sway: [0.06, 0, 0.02], freq: 0.35, phase: -1 }, sculpt: banner(6, 11, SIGIL, true) },
  { id: 'chest', parent: 'body', at: [0, 0.12, 0], sculpt: torso },
  { id: 'mantle', parent: 'chest', at: [0, 0.64, 0], sculpt: mantle },
  { id: 'collar', parent: 'chest', at: [0, 0.72, 0.16], rest: [-0.12, 0, 0], sculpt: collar },
  { id: 'coreRing', parent: 'chest', at: [0, 0.42, -0.3], sculpt: (s) => { s.disc('z', -1, 0, 7, P.GOLD).disc('z', -2, -2, 7, P.GOLD_LIGHT, 5); } },
  { id: 'core', parent: 'coreRing', at: [0, 0, -0.09], pulse: true, sculpt: (s) => { s.disc('z', -2, 0, 4.6, (x) => (x < 0 ? P.RUNE : P.CYAN)).c(2, -1, 0, -3, -3, P.CYAN_HOT); } },
  { id: 'head', parent: 'chest', at: [0, 0.77, -0.06], sculpt: head },
  { id: 'crown', parent: 'head', at: [0, 0.42, 0], scale: [1.02, 1, 1.02], pulse: true, sculpt: crown },
  { id: 'sun', parent: 'crown', at: [0, 0.41, -0.34], pulse: true, motion: { sway: [0, 0, 0.12], bob: 0.012, freq: 0.3 }, sculpt: sun },
  ...arms,
  // Halos on one bare mount, so poses can open, tilt and throw them as a pair.
  { id: 'halos', parent: 'chest', at: [0, 0.56, 0.5], motion: { sway: [0.03, 0.05, 0], freq: 0.17, bob: 0.025 } },
  { id: 'haloRed', parent: 'halos', at: [0, 0, 0.07], odd: 'xyz', effect: true, pulse: true, motion: { spin: [0, 0, 0.5] }, sculpt: halo(45, 10, 33, P.RUNE, P.RUNE_DEEP, P.RUNE_HOT, 16) },
  { id: 'haloCyan', parent: 'halos', at: [0, 0, -0.07], odd: 'xyz', effect: true, pulse: true, motion: { spin: [0, 0, -0.8] }, sculpt: halo(31, 8, 19, P.CYAN, P.CYAN_DEEP, P.CYAN_HOT, 8) },
  // His staff answers to no hand: it floats in the model's space, not the body's.
  { id: 'relic', at: [1.12, 1.72, -0.2], pulse: true, motion: { bob: 0.05, freq: 0.23, phase: 1 }, sculpt: relic },
  { id: 'censer', parent: 'relic', at: [0.46, 0.8, 0], pulse: true, motion: { sway: [0.18, 0, 0.1], freq: 0.35 }, sculpt: censer },
  { id: 'smoke', parent: 'censer', at: [0, -0.5, 0.02], effect: true, pulse: true, veil: 0.5, motion: { sway: [0.05, 0, 0.06], freq: 0.5, spin: [0, 0.9, 0] }, sculpt: smoke },
  ...Array.from({ length: TABLETS }, (_, i): BossBone => ({ id: `rune${i}`, at: [0, 2, 0], odd: 'xyz', effect: true, pulse: true, sculpt: tablet(i) })),
  { id: 'orb', at: [0, 2.2, -1], effect: true, pulse: true, motion: { spin: [0, 0, 2.2] }, sculpt: orb },
  { id: 'beam', at: [0, 2.2, -1], effect: true, pulse: true, motion: { spin: [0, 0, -7] }, sculpt: beam },
];

// ============================================================================ movement

interface PriestStance extends Record<string, readonly number[]> {
  body: readonly number[];
  lean: readonly number[];
  chest: readonly number[];
  head: readonly number[];
  handR: readonly number[];
  handL: readonly number[];
  /** Shift of the floating staff, and how far it leans forward and sideways. */
  relic: readonly number[];
  tilt: readonly number[];
  /** Halo size, how far they stand apart, extra turns of each. */
  halo: readonly number[];
  /** Rune tablets: size, radius of their circle, height, turn. */
  runes: readonly number[];
  orb: readonly number[];
  /** Thickness and length of the beam. */
  beam: readonly number[];
  /** Blink: 1 = drawn out to a thread. */
  thin: readonly number[];
  /** Cloth blown back. */
  wind: readonly number[];
  glow: readonly number[];
}

const HOVER: PriestStance = {
  body: [0, 0, 0], lean: [-0.06, 0, 0], chest: [-0.04, 0, 0], head: [0.02, 0, 0],
  handR: [0.66, 1.44, -0.5], handL: [-0.66, 1.44, -0.5], relic: [0, 0, 0], tilt: [0, 0], halo: [1, 1, 0], runes: [0, 0.7, 0, 0], orb: [0], beam: [0, 0.05], thin: [0], wind: [0], glow: [1],
};

const CAST: readonly Key<PriestStance>[] = [
  [0, HOVER],
  // Gathers the dark in, then throws his arms wide and hangs there blazing.
  [0.25, { body: [0, -0.08, 0.05], lean: [-0.2, 0, 0], chest: [-0.15, 0, 0], head: [-0.2, 0, 0], handR: [0.16, 1.52, -0.66], handL: [-0.16, 1.52, -0.66], halo: [0.72, 0.4, 0.4], orb: [0.4], wind: [-0.2], glow: [0.75] }],
  [0.5, { body: [0, 0.34, 0.06], lean: [0.12, 0, 0], chest: [0.16, 0, 0], head: [0.24, 0, 0], handR: [1.12, 2.57, -0.28], handL: [-1.12, 2.57, -0.28], relic: [0.42, 0.2, 0.2], tilt: [0, -0.2], halo: [1.16, 1.8, 1.6], orb: [0], wind: [0.35], glow: [1.55] }],
  [0.72, { body: [0, 0.4, 0.06], handR: [1.16, 2.64, -0.22], handL: [-1.16, 2.64, -0.22], halo: [1.2, 2, 2.9], glow: [1.75] }],
  // The release.
  [0.8, { body: [0, 0.12, -0.16], lean: [-0.28, 0, 0], chest: [-0.2, 0, 0], head: [0.12, 0, 0], handR: [0.42, 1.87, -0.98], handL: [-0.42, 1.87, -0.98], halo: [1.15, 1.2, 3.4], wind: [0.5], glow: [1.7] }],
  [1, { ...HOVER, halo: [1, 1, TAU] }],
];

const BEAM_KEYS: readonly Key<PriestStance>[] = [
  [0, HOVER],
  [0.14, { body: [0, 0.04, 0.14], lean: [-0.02, 0.1, 0], chest: [0.04, 0.08, 0], handR: [0.28, 1.92, -0.5], handL: [-0.3, 1.76, -0.5], relic: [0.24, 0.05, 0.1], halo: [0.86, 0.6, 0.6], orb: [0.55], glow: [1.1] }],
  [0.3, { handR: [0.36, 1.96, -0.56], handL: [-0.38, 1.74, -0.56], halo: [1.1, 1.5, 2], orb: [1], wind: [0.1], glow: [1.5] }],
  // The sun goes black and the light comes out of it.
  [0.35, { body: [0, 0, 0.26], lean: [0.05, 0, 0], chest: [0.1, 0, 0], handR: [0.4, 1.98, -0.66], handL: [-0.42, 1.74, -0.66], orb: [1.35], beam: [1, 1], wind: [0.55], glow: [1.6], halo: [1.12, 2, 3] }],
  [0.7, { body: [0, 0, 0.3], orb: [1.2], beam: [0.9, 1.15], halo: [1.12, 2, 6] }],
  [0.78, { orb: [0.5], beam: [0.1, 1.2], glow: [1.1], wind: [0.1] }],
  [0.86, { orb: [0], beam: [0, 1.2] }],
  [1, { ...HOVER, halo: [1, 1, TAU], beam: [0, 1.2] }],
];

const SUMMON: readonly Key<PriestStance>[] = [
  [0, HOVER],
  // Left hand sinks, right hand climbs, and the tablets rise around him in a ring.
  [0.2, { lean: [-0.1, 0, 0], handR: [0.5, 1.72, -0.62], handL: [-0.5, 1.12, -0.55], runes: [0.25, 0.5, -0.6, 1], halo: [0.9, 0.8, 0.5], glow: [1.1] }],
  [0.45, { body: [0, 0.2, 0], lean: [0.04, 0, 0], chest: [0.08, 0, 0], head: [0.14, 0, 0], handR: [0.5, 2.62, -0.5], handL: [-0.84, 1.6, -0.55], relic: [0.5, 0.3, 0.1], runes: [1, 1.5, 0.05, 2.9], halo: [1.15, 1.4, 1.8], wind: [0.2], glow: [1.5] }],
  [0.74, { body: [0, 0.24, 0], runes: [1.05, 1.62, 0.15, 5.2], glow: [1.55] }],
  [0.84, { body: [0, 0, -0.08], lean: [-0.18, 0, 0], chest: [-0.12, 0, 0], head: [0.06, 0, 0], handR: [0.36, 1.82, -1.02], handL: [-0.7, 1.52, -0.6], runes: [0.8, 2.3, -0.1, 5.9], halo: [1.05, 1, 3], glow: [1.5] }],
  [0.95, { runes: [0, 3, -0.3, 6.1] }],
  [1, { ...HOVER, halo: [1, 1, TAU], runes: [0, 3, -0.3, 6.2] }],
];

const BLINK: readonly Key<PriestStance>[] = [
  [0, HOVER],
  [0.14, { body: [0, 0.06, 0], lean: [-0.15, 0.3, 0], handR: [0.2, 1.62, -0.6], handL: [-0.2, 1.72, -0.6], halo: [0.6, 0.3, 0.6], runes: [0.5, 0.5, -0.3, 0.6], glow: [1.5] }],
  // Gone: a thread of light where he stood. The caller moves the root now.
  [0.3, { thin: [1], orb: [1], halo: [0.15, 0.2, 2], runes: [0.9, 1.1, 0.1, 2], glow: [2.6], relic: [-0.5, 0, 0.1] }],
  [0.36, {}],
  // Back, reeling from it.
  [0.52, { thin: [0], orb: [0], body: [0, 0.16, 0.24], lean: [0.3, -0.2, 0.08], chest: [0.2, -0.1, 0], head: [-0.25, 0.1, 0], handR: [0.92, 2.0, -0.14], handL: [-0.94, 1.9, -0.2], halo: [1.2, 1.7, 4], runes: [0.5, 1.7, 0.1, 3], relic: [0.3, 0.1, 0.2], tilt: [0.25, -0.2], wind: [-0.5], glow: [1.5] }],
  [0.7, { body: [0, 0.06, 0.14], lean: [0.08, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], handR: [0.8, 1.52, -0.5], handL: [-0.8, 1.52, -0.5], runes: [0, 2, 0, 3.6], wind: [0.2], glow: [1.1] }],
  [1, { ...HOVER, halo: [1, 1, TAU], runes: [0, 2, 0, 4] }],
];

const REEL: readonly Key<PriestStance>[] = [
  [0, HOVER],
  [0.12, { body: [0, -0.06, 0.28], lean: [0.34, 0.25, 0.14], chest: [0.28, 0.2, 0.06], head: [0.35, -0.2, 0.2], handR: [0.95, 2.2, 0], handL: [-0.92, 1.95, 0], relic: [0.3, -0.2, 0.3], tilt: [0.5, -0.45], halo: [0.85, 2.2, -0.5], wind: [-0.7], glow: [0.45] }],
  // Sinks towards the floor, folded over the wound; the halos stutter.
  [0.34, { body: [0, -0.1, 0.2], lean: [-0.26, -0.25, -0.12], chest: [-0.24, -0.15, 0], head: [-0.16, -0.1, -0.16], handR: [0.1, 1.57, -0.62], handL: [-0.74, 0.92, -0.3], relic: [0.2, -0.2, 0.2], tilt: [0.2, -0.5], halo: [0.7, 0.8, -0.2], wind: [0.1], glow: [0.3] }],
  [0.66, { body: [0, -0.1, 0.18], head: [-0.2, 0.2, 0.1], tilt: [0.1, -0.3], halo: [0.78, 1, -0.1], glow: [0.45] }],
  [1, HOVER],
];
const IDLE: readonly Key<PriestStance>[] = [[0, HOVER], [1, HOVER]];

function animate(p: PoseBuffer, { t, state }: PoseMoment): void {
  const { period } = STATES[state], u = period ? loop(t, period) : 0;
  const st = timeline(u, state === 'cast_windup' ? CAST : state === 'eclipse_beam' ? BEAM_KEYS : state === 'summon_runes' ? SUMMON : state === 'blink_recoil' ? BLINK : state === 'stagger' ? REEL : IDLE);
  const float = Math.sin(t * 1.4), calm = state === 'hover_idle' ? 1 : 0;
  st.body[1] += (0.05 + 0.03 * calm) * float;
  st.body[0] += 0.06 * calm * Math.sin(t * 0.7);
  st.lean[2] += 0.03 * calm * Math.sin(t * 0.7 + 0.6);
  st.head[1] += 0.16 * calm * Math.sin(t * 0.5);
  if (calm) {
    // Hands weave slowly in front of him, as if turning the wheels.
    st.handR = add(st.handR, [0.07 * Math.cos(t * 1.1), 0.1 * Math.sin(t * 1.1) + 0.08 * float, 0]);
    st.handL = add(st.handL, [0.07 * Math.cos(t * 1.1 + 2.4), 0.1 * Math.sin(t * 1.1 + 2.4) + 0.08 * float, 0]);
    st.glow[0] += 0.16 * Math.sin(t * 2.1);
  } else { st.handR[1] += 0.05 * float; st.handL[1] += 0.05 * float; }

  p.shift('body', st.body[0], st.body[1], st.body[2]);
  p.turn('body', st.lean[0], st.lean[1], st.lean[2]);
  p.turn('chest', st.chest[0], st.chest[1], st.chest[2]);
  p.turn('head', st.head[0], st.head[1], st.head[2]);
  // The skirt stays under him and trails behind what he does.
  const [wind] = st.wind;
  p.turn('skirt1', -0.75 * st.lean[0] - 0.12 * wind, 0, -0.7 * st.lean[2]);
  p.turn('skirt2', -0.2 * wind - 0.15 * st.lean[0]); p.turn('hem', -0.3 * wind - 0.2 * st.lean[0]);
  p.turn('tabard', 0.14 * Math.max(0, -wind)); p.turn('tabard2', -0.15 * wind);

  for (const side of ['R', 'L'] as const) {
    handTo(p, FRAME, side, side === 'R' ? st.handR : st.handL);
    p.hang(`sleeve${side}`, 0.9);
    p.turn(`hand${side}`, 0.35);
  }

  const [size, apart, turned] = st.halo;
  p.stretch('halos', size);
  p.shift('haloRed', 0, 0, 0.06 * (apart - 1)); p.shift('haloCyan', 0, 0, -0.05 * (apart - 1));
  p.turn('haloRed', 0, 0, turned); p.turn('haloCyan', 0, 0, -turned);
  const stutter = state === 'stagger' ? bump(u, 0.1, 0.9) : 0;
  p.turn('haloRed', 0.1 * stutter * Math.sin(t * 9), 0.16 * stutter); p.turn('haloCyan', -0.2 * stutter, -0.12 * stutter * Math.sin(t * 11));

  p.shift('relic', st.relic[0], st.relic[1], st.relic[2]);
  p.turn('relic', st.tilt[0], 0, st.tilt[1] + 0.03 * Math.sin(t * 0.9));
  p.hang('censer', 0.6);

  const [grown, radius, height, round] = st.runes;
  for (let i = 0; i < TABLETS; i++) {
    const a = (i / TABLETS) * TAU + round + 0.4 * t * (grown > 0 ? 1 : 0), id = `rune${i}`;
    p.stretch(id, grown);
    p.shift(id, Math.sin(a) * radius, height + 0.08 * Math.sin(t * 2 + i * 2.1), -Math.cos(a) * radius);
    p.turn(id, 0, -a);
  }

  const focus = state === 'blink_recoil' ? add(p.point('chest', [0, 0.3, 0]), [0, 0, 0.3]) : mix3(p.point('handR', [0, -0.2, 0]), p.point('handL', [0, -0.2, 0]), 0.5);
  const at: Vec3 = [focus[0], focus[1], focus[2] - 0.3];
  p.stretch('orb', st.orb[0]);
  p.shift('orb', at[0], at[1] - 2.2, at[2] + 1);
  const [thick, long] = st.beam, flicker = 1 + 0.12 * Math.sin(t * 47) * Math.sin(t * 31);
  p.stretch('beam', thick * flicker, thick * flicker, thick > 0.01 ? long : 0);
  p.shift('beam', at[0], at[1] - 2.2, at[2] + 0.9);

  const [thin] = st.thin;
  if (thin > 0) { p.stretch('body', lerp(1, 0.05, thin), lerp(1, 1.22, thin), lerp(1, 0.05, thin)); p.stretch('relic', lerp(1, 0.05, thin), lerp(1, 1.1, thin), lerp(1, 0.05, thin)); }
  p.glow = st.glow[0];
}

const STATES: Readonly<Record<string, { period: number; strikes?: readonly number[]; airborne?: boolean }>> = {
  hover_idle: { period: 0, airborne: true },
  cast_windup: { period: 2.4, strikes: [1.92], airborne: true },
  eclipse_beam: { period: 3.4, strikes: [1.19], airborne: true },
  summon_runes: { period: 3, strikes: [2.52], airborne: true },
  blink_recoil: { period: 1.4, strikes: [0.46], airborne: true },
  stagger: { period: 1.8, airborne: true },
};

export const CRIMSON_ECLIPSE_PRIEST = defineBoss({
  id: 'crimson_eclipse_priest',
  name: 'Crimson Eclipse Priest',
  bones,
  sockets: [
    { id: 'core', bone: 'core', at: [0, 0, -0.1] },
    { id: 'head', bone: 'head', at: [0, 0.25, 0] },
    { id: 'crown', bone: 'sun', at: [0, 0, 0] },
    { id: 'handR', bone: 'handR', at: [0, -FRAME.grip, 0] },
    { id: 'handL', bone: 'handL', at: [0, -FRAME.grip, 0] },
    { id: 'halos', bone: 'halos', at: [0, 0, 0] },
    { id: 'censer', bone: 'censer', at: [0, -0.66, 0] },
    { id: 'staffTip', bone: 'relic', at: [0, 21.5 * CELL, 0] },
    { id: 'cast', bone: 'orb', at: [0, 0, 0] },
    { id: 'beamEnd', bone: 'beam', at: [0, 0, -BEAM * CELL] },
  ],
  lights: [{ socket: 'halos', color: 0xff3a50, intensity: 3.2, distance: 6 }, { socket: 'core', color: 0x3fdcff, intensity: 1.4, distance: 4 }],
  budget: 18000,
  speed: 2.4,
  states: STATES,
  hitBoxes: [
    ...['head', 'chest', 'mantle', 'skirt1', 'skirt2', 'hem', 'crown'].map((b) => ({ id: b, bone: b })),
    ...['R', 'L'].flatMap((k) => ['arm', 'fore', 'hand'].map((b) => ({ id: b + k, bone: b + k }))),
  ],
  weakPoints: [{ socket: 'core', radius: 0.26 }, { socket: 'cast', radius: 0.5, states: ['eclipse_beam'] }, { socket: 'head', radius: 0.4, states: ['stagger'] }],
  animate,
});
