/**
 * Six floating technique relics, one for each boss that leaves one. CELL = 1/16, front to -Z, the
 * pivot in the middle of the thing. All of them turn, so every one has a back worth seeing.
 */
import { CELL, type BoneDef, type Sculpt, type Tone } from '../entities/schema';
import * as P from './palette';
import { defineRelic, type RelicDef, type RelicId } from './schema';

const TAU = Math.PI * 2;
type At = readonly [number, number, number];

/** A cord, a knot and a silk tassel, hanging from `at`. */
const tassel = (id: string, at: At, length: number, silk: Tone, tip: Tone, phase = 0): BoneDef => ({
  id, at, odd: 'xz', scale: [0.7, 0.8, 0.7], motion: { sway: [0.16, 0, 0.13], freq: 0.5, phase },
  sculpt: (s) => { s.box(0, 0, -2, 0, 0, 0, P.GOLD).c(3, -4, -3, -1, 1, P.GOLD).c(3, -4 - length, -5, -1, 1, silk).tint(-1, 1, -4 - length, -4 - length, -1, 1, tip); },
});

/** A picture cut from rows (top first), one cell thick, its lower left cell at (x0, y0). '.' is air. */
function cutout(s: Sculpt, x0: number, y0: number, z: number, rows: readonly string[], key: Readonly<Record<string, Tone>>): void {
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') s.set(x0 + i, y0 + rows.length - 1 - r, z, key[row[i]]);
  });
}

// ============================================================================ Sky-Breaker Dragon Jade Slip

const COILS = 1.6, COIL_LOW = -7, COIL_HIGH = 5;
const coil = (k: number): At => {
  const a = -Math.PI / 2 - k * COILS * TAU;
  return [Math.cos(a) * 4.7, COIL_LOW + (COIL_HIGH - COIL_LOW) * k, Math.sin(a) * 2.8];
};
const BOLT = ['...#.', '..#..', '.##..', '..##.', '..#..', '.#...', '.##..', '..#..'];

const skyBreaker = defineRelic('sky_breaker_jade_slip', 'Sky-Breaker Dragon Jade Slip', 'Sky-Breaker Dragon', 0.5, [
  {
    id: 'slip', at: [0, 0, 0], odd: 'xz', scale: [1, 1, 0.8], fade: 0.9,
    sculpt: (s) => {
      s.c(7, -9, 9, -1, 1, P.PALE_JADE).c(5, 10, 10, -1, 1, P.PALE_JADE).c(5, -10, -10, -1, 1, P.PALE_JADE);
      s.pair(3, 3, -8, 8, -1, 1, P.PALE_JADE_SHADE);
      s.c(7, 7, 8, -1, 1, P.GOLD).c(7, -8, -8, -1, 1, P.GOLD).c(3, 11, 11, -1, 1, P.GOLD);
      // The sky, broken: one bolt down each face.
      for (const d of ['-z', '+z'] as const) s.decal(d, 0, -3, BOLT, { '#': P.SKY_QI });
    },
  },
  {
    id: 'dragon', at: [0, 0, 0], odd: 'xz',
    sculpt: (s) => {
      for (let i = 0; i <= 90; i++) {
        const k = i / 90, [x, y, z] = coil(k), X = Math.round(x), Y = Math.round(y), Z = Math.round(z);
        // Thin at the tail; belly cells below, a red mane down the last third of the back.
        if (k > 0.12) s.set(X, Y - 1, Z, P.BELLY);
        s.set(X, Y, Z, P.SCALE);
        if (k > 0.2) s.set(X, Y + 1, Z, k > 0.66 ? P.MANE : P.SCALE);
      }
      const [tx, ty, tz] = coil(0).map(Math.round);
      s.box(tx - 2, tx - 1, ty - 1, ty + 1, tz, tz, P.MANE).set(tx - 2, ty + 2, tz, P.MANE_TIP);
    },
  },
  {
    // Over the top left corner and round to look at whoever is reading.
    id: 'head', parent: 'dragon', at: [coil(1)[0] * CELL, 0.42, coil(1)[2] * CELL - 0.06], rest: [-0.1, 0.22, 0], odd: 'x', scale: [0.9, 0.9, 0.9], motion: { sway: [0.05, 0.12, 0], freq: 0.3 },
    sculpt: (s) => {
      s.c(5, -1, 2, -3, 2, P.SCALE).c(3, -1, 0, -6, -4, P.SCALE).c(3, -2, -2, -5, 0, P.BELLY);
      s.c(5, 3, 3, -2, 2, P.MANE).c(7, -1, 2, 2, 3, P.MANE);
      s.pair(2, 2, 1, 1, -3, -3, P.SKY_QI).pair(1, 1, 4, 5, 1, 1, P.HORN).pair(2, 2, 6, 7, 1, 1, P.HORN).pair(2, 3, -2, -2, -6, -6, P.MANE_TIP);
    },
  },
  {
    id: 'shards', at: [0, 0, 0], motion: { spin: [0, -1.05, 0] },
  },
  ...[0, 1, 2].map((i): BoneDef => ({
    id: `shard${i}`, parent: 'shards', at: [Math.cos((i / 3) * TAU) * 0.58, [0.3, -0.12, 0.08][i], Math.sin((i / 3) * TAU) * 0.58], rest: [0, -(i / 3) * TAU, 0.25], odd: 'xz', scale: [0.7, 0.8, 0.7],
    motion: { bob: 0.05, freq: 0.4, phase: i * 2.1 },
    sculpt: (s) => { s.box(0, 0, -2, 2, 0, 0, P.PALE_JADE).c(3, -1, 1, 0, 0, P.PALE_JADE); },
  })),
  tassel('tassel', [0, -0.66, 0], 2, P.SCARLET, P.MANE_TIP),
]);

// ============================================================================ Monarch Butterfly Silk Scroll

/** The right wings, seen from the front: dark margin, jade panes above, wine panes below. */
const WING = [
  '.......KKKKK',
  '.....KKJJGJK',
  '....KJJGJJKK',
  '...KJJJKJGJK',
  '..KJJGKJJJKK',
  '.KTTJKJJGJK.',
  'KTTGKTTJJKK.',
  'KTTKTTGTJK..',
  'KTKTTTTKK...',
  'KKRRKRKK....',
  'KWRRKRRRK...',
  '.KWRRKRGRK..',
  '.KWGRKRRRK..',
  '..KWRRKRGK..',
  '...KWRRKRK..',
  '....KKWRK...',
  '......KRK...',
  '.......KK...',
];
const WING_KEY = { K: P.WING_INK, J: P.WING_JADE, T: P.WING_TEAL, R: P.WING_RED, W: P.WING_WINE, G: P.FILIGREE };
const wing = (side: 1 | -1): BoneDef => ({
  id: side > 0 ? 'wingR' : 'wingL', at: [side * 0.13, 0.02, 0.06], rest: [0, side * -0.42, 0], odd: 'z', scale: [1, 1, 0.6],
  motion: { sway: [0, side * -0.34, 0], freq: 0.55 },
  sculpt: (s) => { cutout(s, side > 0 ? 0 : -12, -8, 0, side > 0 ? WING : WING.map((r) => [...r].reverse().join('')), WING_KEY); },
});
const monarch = defineRelic('monarch_silk_scroll', 'Monarch Butterfly Silk Scroll', 'Monarch Spirit Butterfly', 0.36, [
  {
    id: 'scroll', at: [0, 0, 0], odd: 'xz',
    sculpt: (s) => {
      // The scroll is the body: raw silk on a jade roller, belted with gold.
      s.disc('y', -7, 6, 5, P.SILK).disc('y', -4, -4, 5, P.GOLD).disc('y', 3, 3, 5, P.GOLD);
      s.disc('y', 7, 7, 5, P.JADE_DARK).disc('y', 8, 9, 3, P.JADE).disc('y', -8, -8, 5, P.JADE_DARK).disc('y', -10, -9, 3, P.JADE).c(1, 10, 10, 0, 0, P.GOLD_LIGHT);
      // Two lacquered eyes under the cap.
      s.pair(1, 1, 5, 5, -2, -2, P.WING_RED);
    },
  },
  wing(1), wing(-1),
  ...([1, -1] as const).map((side): BoneDef => ({
    id: side > 0 ? 'feelerR' : 'feelerL', at: [side * 0.05, 0.6, -0.03], rest: [-0.25, 0, side * -0.3], odd: 'xz', scale: [0.55, 0.85, 0.55], motion: { sway: [0.08, 0, 0.06], freq: 0.5, phase: side },
    sculpt: (s) => { s.box(0, 0, 0, 4, 0, 0, P.WING_INK).box(Math.min(0, side), Math.max(0, side), 5, 5, 0, 0, P.WING_INK).box(side, side, 6, 7, 0, 0, P.FILIGREE); },
  })),
  // A red ribbon, trailing from under the roll.
  {
    id: 'trail1', at: [0, -0.5, 0.1], rest: [0.3, 0, 0], odd: 'x', motion: { sway: [0.12, 0, 0.06], freq: 0.4 },
    sculpt: (s) => { s.c(3, -4, 0, 0, 0, P.WING_RED); },
  },
  {
    id: 'trail2', parent: 'trail1', at: [0, -0.25, 0], rest: [-0.45, 0, 0], odd: 'x', scale: [0.96, 1, 0.9], motion: { sway: [0.2, 0, 0.1], freq: 0.4, phase: -0.9 },
    sculpt: (s) => { s.c(3, -4, 0, 0, 0, P.WING_RED).c(3, -3, -3, 0, 0, P.GOLD).erase(0, 0, -4, -4, 0, 0); },
  },
]);

// ============================================================================ White Ape Iron-Wood Sutra

const SLATS = 9;
/** A bound slat book stands open in an arc, its ends towards the reader. */
const slatZ = (i: number): number => -Math.round(((i - 4) ** 2) / 4.2);
const whiteApe = defineRelic('white_ape_sutra', 'White Ape Iron-Wood Sutra', 'Mountain White Ape', 0.4, [
  {
    id: 'book', at: [0, -0.1, 0.06], odd: 'x', fade: 0.88,
    sculpt: (s) => {
      for (let i = 0; i < SLATS; i++) {
        const x = i * 2 - 8, z = slatZ(i);
        s.box(x - 1, x, -7, 5, z, z + 1, i % 2 ? P.IRONWOOD : P.IRONWOOD_LIGHT);
        // Two cords bind every slat to the next.
        for (const y of [-5, 3]) s.box(x - 1, x, y, y, z, z, P.GOLD);
        // Burnt in and filled with lime: a column of characters on every other slat.
        if (i % 2 === 0) s.box(x - 1, x - 1, -3, 1, z, z, P.PAGE);
      }
    },
  },
  {
    // He leans over the top of it, keeping hold.
    id: 'ape', at: [0, 0.3, 0.06], rest: [-0.12, 0, 0], odd: 'x', motion: { sway: [0.05, 0.1, 0.03], freq: 0.27 },
    sculpt: (s) => {
      s.rc(11, 0, 8, -2, 4, 2, P.FUR).c(7, 9, 9, -1, 3, P.FUR).c(3, 10, 10, 0, 2, P.FUR_SHADE).c(9, -3, -1, 0, 3, P.FUR_SHADE);
      s.c(7, 1, 6, -3, -3, P.APE_SKIN).c(5, 0, 2, -4, -4, P.APE_SKIN).c(7, 5, 6, -4, -4, P.APE_BROW).erase(0, 0, 6, 6, -4, -4);
      s.pair(1, 2, 4, 4, -3, -3, P.APE_EYE).c(3, 1, 1, -4, -4, P.APE_BROW).c(1, 3, 3, -4, -4, P.APE_BROW).pair(6, 6, 3, 5, 0, 1, P.APE_SKIN);
    },
  },
  ...([1, -1] as const).map((side): BoneDef => ({
    id: side > 0 ? 'armR' : 'armL', at: [side * 0.42, 0.27, 0.0], rest: [0, side * 0.24, 0], odd: 'x',
    sculpt: (s) => { s.c(5, 0, 3, -2, 3, P.FUR).c(5, -3, 2, -3, -2, P.FUR).c(5, -3, -3, -3, -3, P.APE_SKIN).pair(2, 2, -4, -4, -3, -3, P.APE_SKIN).c(1, -4, -4, -3, -3, P.APE_SKIN); },
  })),
  { id: 'beads', at: [0, -0.22, 0], rest: [0.16, 0, 0.1], motion: { spin: [0, -0.8, 0] } },
  ...Array.from({ length: 9 }, (_, i): BoneDef => {
    const a = (i / 9) * TAU, big = i === 0;
    return {
      id: `bead${i}`, parent: 'beads', at: [Math.cos(a) * 0.74, 0, Math.sin(a) * 0.74], rest: [0, -a, 0], odd: 'xyz', scale: big ? [1, 1, 1] : [1.5, 1.5, 1.5],
      sculpt: (s) => { if (big) s.c(1, -1, 1, 0, 0, P.JADE).c(3, 0, 0, 0, 0, P.JADE).box(0, 0, 0, 0, -1, 1, P.JADE); else s.box(0, 0, 0, 0, 0, 0, i % 3 ? P.IRONWOOD_LIGHT : P.JADE_LIGHT); },
    };
  }),
  tassel('tassel', [0, -0.5, 0.08], 2, P.MANE, P.GOLD_LIGHT, 0.6),
]);

// ============================================================================ Crimson Eclipse Blood-Seal Tome

const SIGIL = ['..#..', '#.#.#', '.###.', '#.#.#', '..#..'];
const eclipse = defineRelic('crimson_eclipse_tome', 'Crimson Eclipse Blood-Seal Tome', 'Crimson Eclipse Priest', 0.46, [
  {
    id: 'tome', at: [0, 0, 0], odd: 'xyz', fade: 0.9,
    sculpt: (s) => {
      // Boards, a rounded spine on the left, and the pages drawn in between them.
      s.box(-6, 6, -8, 8, -3, -3, P.HIDE).box(-6, 6, -8, 8, 3, 3, P.HIDE).box(-7, -6, -8, 8, -2, 2, P.HIDE_DARK);
      s.box(-5, 5, -7, 7, -2, 2, (_x, y, z) => (z & 1 ? P.PAGE_SHADE : P.PAGE));
      for (const y of [-6, 0, 6]) s.box(-8, -8, y - 1, y, -2, 2, P.IRON);
      // Iron corners and a strap with its clasp.
      for (const z of [-4, 4]) for (const y of [-8, 6]) s.box(4, 6, y, y + 2, z, z, P.IRON);
      for (const z of [-4, 4]) for (const y of [-8, 6]) s.erase(4, 4, y === 6 ? 6 : -6, y === 6 ? 6 : -6, z, z);
      s.box(7, 7, -1, 1, -3, 3, P.IRON).box(7, 7, 0, 0, -1, 1, P.WAX);
      // Front: the black sun and its corona. Back: the seal, in wax.
      s.disc('z', -4, -4, 9.4, P.CORONA, 0, -0.5).disc('z', -5, -4, 7.2, P.ECLIPSE, 0, -0.5).tint(-3, 1, -2, 2, -4, -4, P.ECLIPSE);
      s.disc('z', 4, 4, 9.4, P.WAX_DARK, 0, -0.5).disc('z', 5, 5, 7.2, P.WAX, 0, -0.5).decal('+z', 0, -2, SIGIL, { '#': P.CORONA });
    },
  },
  {
    // A thin blood moon stands behind it.
    id: 'crescent', at: [0, 0.06, 0.34], odd: 'xyz', scale: [1, 1, 0.7], rest: [0, 0, -0.5], motion: { sway: [0, 0, 0.22], freq: 0.12 },
    sculpt: (s) => {
      for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
        const r = Math.hypot(x, y), cut = Math.hypot(x - 3.2, y);
        if (r <= 12.2 && cut > 11) s.set(x, y, 0, cut < 12 && r < 11.6 ? P.WAX : P.HIDE_DARK);
      }
    },
  },
  ...[0, 1].map((i): BoneDef => ({
    id: `slip${i}`, at: [i ? 0.49 : -0.56, i ? -0.04 : 0.34, 0], odd: 'x', rest: [0, Math.PI / 2, 0], scale: [1, 1, 0.5], motion: { sway: [0.14, 0.25, 0.1], freq: 0.42, phase: i * 1.7 },
    sculpt: (s) => { s.c(3, -6 - i, 0, 0, 0, P.TALISMAN).c(1, -4, -2, 0, 0, P.WAX).c(3, 0, 0, 0, 0, P.WAX_DARK); },
  })),
]);

// ============================================================================ Jade Warlord Formation Tablet

/** Heaven, water, earth and fire on the four sides, inner line first: 1 is whole, 0 is broken. */
const TRIGRAMS = [[1, 1, 1], [0, 1, 0], [0, 0, 0], [1, 0, 1]];
const YIN = ['..JJ..', '.JJJJ.', 'JJDJJD', 'JDDDDD', '.DDJD.', '..DD..'];
const YIN_SMALL = ['.JJ.', 'JJJD', 'JDDD', '.DD.'];
function bagua(s: Sculpt, z: number): void {
  s.disc('z', z, z, 15.5, P.ARMOUR_DARK);
  TRIGRAMS.forEach((lines, side) => lines.forEach((whole, n) => {
    const r = 3 + n * 2;
    for (let c = -3; c <= 2; c++) {
      if (!whole && (c === -1 || c === 0)) continue;
      const [x, y] = [[c, r], [r, c], [c, -1 - r], [-1 - r, c]][side];
      s.tint(x, x, y, y, z, z, P.GOLD_LIGHT);
    }
  }));
}
const warlord = defineRelic('jade_warlord_tablet', 'Jade Warlord Formation Tablet', 'Jade Warlord', 0.42, [
  {
    id: 'tablet', at: [0, -0.04, 0], odd: 'z', fade: 0.9,
    sculpt: (s) => {
      s.rc(18, -9, 8, -1, 1, 2, P.ARMOUR).tint(-9, 8, -9, -9, -1, 1, P.GOLD);
      bagua(s, -2);
      // Its back: the army's seal, a yin and yang on dark jade.
      s.disc('z', 2, 2, 11.5, P.ARMOUR_DARK);
      s.decal('-z', 0, -2, YIN_SMALL, { J: P.PALE_JADE, D: P.INK }).decal('+z', 0, -3, YIN, { J: P.PALE_JADE, D: P.INK });
      s.pair(8, 8, -1, 0, -2, -2, P.WARD);
    },
  },
  {
    // The general's helm for a crest.
    id: 'helm', at: [0, 0.5, 0], odd: 'xz',
    sculpt: (s) => {
      s.c(9, 0, 2, -3, 3, P.ARMOUR).c(7, 3, 4, -2, 2, P.ARMOUR_LIGHT).c(9, 0, 0, -4, -3, P.GOLD).c(3, 1, 2, -4, -4, P.WARD);
      s.pair(4, 5, -2, 0, -2, 3, P.ARMOUR_DARK).pair(3, 3, 3, 6, -3, -3, P.GOLD_LIGHT);
    },
  },
  { id: 'plume', parent: 'helm', at: [0, 0.31, 0], odd: 'x', rest: [-0.15, 0, 0], motion: { sway: [0.12, 0, 0.06], freq: 0.5 }, sculpt: (s) => { s.c(1, 0, 5, -1, 1, P.BANNER).c(1, 2, 5, 2, 3, P.BANNER).c(1, 1, 3, 4, 4, P.MANE_TIP); } },
  ...([1, -1] as const).map((side): BoneDef => ({
    id: side > 0 ? 'guardR' : 'guardL', at: [side * 0.54, 0.34, 0], rest: [0, 0, side * 0.3], odd: 'xz',
    sculpt: (s) => { for (let i = 0; i < 3; i++) s.c(5, -2 - i * 3, -i * 3, -3, 3, i % 2 ? P.ARMOUR : P.ARMOUR_LIGHT).c(5, -2 - i * 3, -2 - i * 3, -3, 3, P.GOLD); },
  })),
  // The formation: six banners keep their stations round it.
  { id: 'ranks', at: [0, -0.28, 0], motion: { spin: [0, -0.75, 0] } },
  ...Array.from({ length: 6 }, (_, i): BoneDef => {
    const a = (i / 6) * TAU, tall = i % 2 === 0;
    return {
      id: `banner${i}`, parent: 'ranks', at: [Math.sin(a) * 0.82, tall ? 0.04 : -0.06, Math.cos(a) * 0.82], rest: [0, a, 0], odd: 'xz', scale: [0.75, 0.75, 0.6], motion: { bob: 0.025, freq: 0.3, phase: i },
      sculpt: (s) => { s.box(0, 0, -4, 5, 0, 0, P.GOLD).box(1, 4, tall ? 1 : 2, 4, 0, 0, tall ? P.BANNER : P.ARMOUR_DARK); },
    };
  }),
]);

// ============================================================================ Thunder God Brass Drum-Scroll

const TOMOE = ['.##.', '#..#', '#.##', '.#..'];
/** One of the god's own small drums, its painted face to the front. */
function smallDrum(s: Sculpt): void {
  s.disc('z', -2, 1, 6.5, P.DRUM).disc('z', -2, -2, 6.5, P.BRONZE_LIGHT).disc('z', 1, 1, 6.5, P.BRONZE_LIGHT).tint(-2, 1, -2, 1, -2, -2, P.SKIN);
  s.decal('-z', 0, -2, TOMOE, { '#': P.STORM_DARK });
}
const STORM_BOLT = ['....#.', '...##.', '..##..', '.#####', '...##.', '..##..', '..#...', '.#....'];
const thunder = defineRelic('thunder_drum_scroll', 'Thunder God Brass Drum-Scroll', 'Wrathful Thunder God', 0.38, [
  {
    id: 'roller', at: [0, 0.12, -0.02], odd: 'yz',
    sculpt: (s) => {
      // The roller's two knobs are drums: brass shells, hide heads, a tomoe on each.
      s.disc('x', -6, 5, 5, P.STORM).disc('x', -6, -6, 5, P.BRONZE_LIGHT).disc('x', 5, 5, 5, P.BRONZE_LIGHT);
      for (const [a, b, head] of [[6, 10, 10], [-11, -7, -11]] as const) {
        s.disc('x', a, b, 9, P.BRONZE).disc('x', head, head, 9, P.BRONZE_LIGHT).disc('x', head, head, 6.4, P.SKIN);
        s.decal(head > 0 ? '+x' : '-x', 0, -1, ['##.', '.##', '##.'], { '#': P.STORM_DARK });
      }
    },
  },
  {
    id: 'sheet', at: [0, 0, -0.02], odd: 'z', scale: [1, 1, 0.6], motion: { sway: [0.06, 0, 0], freq: 0.4 },
    sculpt: (s) => {
      s.c(12, -12, 0, 0, 0, P.STORM_DARK).pair(5, 5, -12, 0, 0, 0, P.BRONZE_LIGHT);
      s.c(10, -12, -11, 0, 0, P.CLOUD);
      for (const d of ['-z', '+z'] as const) s.decal(d, 0, -9, STORM_BOLT, { '#': P.ARC });
    },
  },
  { id: 'rod', parent: 'sheet', at: [0, -0.78, 0], odd: 'yz', scale: [1, 0.8, 1.4], sculpt: (s) => { s.c(14, 0, 0, -1, 1, P.BRONZE); } },
  {
    // The hoop of drums he carries on his back.
    id: 'hoop', at: [0, 0.16, 0.24], odd: 'z', scale: [1, 1, 0.8], motion: { sway: [0, 0, 0.07], freq: 0.3 },
    sculpt: (s) => { s.disc('z', 0, 0, 20, P.BRONZE_DARK, 17.6).erase(-12, 11, -12, 0, 0, 0); },
  },
  ...[-2, -1, 0, 1, 2].map((i): BoneDef => {
    const a = i * 0.8;
    return { id: `drum${i + 2}`, parent: 'hoop', at: [Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0], rest: [0, 0, -a], sculpt: smallDrum };
  }),
]);

export const RELICS: Readonly<Record<RelicId, RelicDef>> = {
  sky_breaker_jade_slip: skyBreaker, monarch_silk_scroll: monarch, white_ape_sutra: whiteApe,
  crimson_eclipse_tome: eclipse, jade_warlord_tablet: warlord, thunder_drum_scroll: thunder,
};
