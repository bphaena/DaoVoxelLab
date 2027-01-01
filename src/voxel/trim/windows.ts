/** Carved windows, 2x2 and 3x2 wall voxels. They mount on the wall's face and bring their own "inside". */
import type { BoneDef, Sculpt, Tone } from '../entities/schema';
import * as P from './palette';
import type { Swatch } from './palette';
import { backing, bone, glaze, ring, type Span, type TrimSpec } from './schema';

const TWO: Span = { w: 2, h: 2 }, THREE: Span = { w: 3, h: 2 };
/** Half the width of a span in cells: it covers x = -half .. half - 1. */
const halfOf = (span: Span): number => span.w * 8;

// ============================================================================ lacquer lattice

/** The Lacquer Pavilion Door's nested lantern-frame lattice, over a w x h window. */
function lattice(u: number, v: number, w: number, h: number): boolean {
  const du = Math.min(u, w - 1 - u), dv = Math.min(v, h - 1 - v), inset = Math.min(du, dv), outer = 3, inner = 7;
  if (inset === outer || inset === inner) return true;
  const midU = du === Math.ceil(w / 2) - 1, midV = dv === Math.ceil(h / 2) - 1;
  if ((midU || du === outer) && dv < outer || (midV || dv === outer) && du < outer) return true;
  return (midU && dv > outer && dv < inner) || (midV && du > outer && du < inner);
}

/** The narrow side light of the wide size: a ladder whose middle bay is split by one upright. */
const ladder = (u: number, v: number, w: number, h: number): boolean => {
  const dv = Math.min(v, h - 1 - v);
  return dv === 4 || (u === (w - 1) / 2 && dv > 4);
};

function latticeWindow(c: Swatch, span: Span): BoneDef[] {
  const half = halfOf(span), top = span.h * 16 - 1;
  return [bone('window', (s) => {
    const x1 = half - 1, sashes: [number, number, boolean][] = span.w === 2 ? [[-13, 12, true]] : [[-21, -15, false], [-12, 11, true], [14, 20, false]];
    s.box(-half, x1, 0, top, 0, 0, c.lacquerDark);
    // A sash: glowing paper let into the back board, real bars over it, a gold fillet all round.
    for (const [a, b, grand] of sashes) {
      const w = b - a + 1, y0 = 4, h = top - 3 - y0;
      s.box(a, b, y0, y0 + h - 1, 0, 0, P.PAPER);
      const bar = grand ? lattice : ladder;
      s.box(a, b, y0, y0 + h - 1, 1, 1, (x, y) => (bar(x - a, y - y0, w, h) ? c.lacquerLight : null));
      ring(s, a, b, y0, y0 + h - 1, 1, 1, 2, c.trim);
      if (!grand) continue;
      // Gilded lozenge in the middle light.
      const mx = (a + b + 1) / 2, my = y0 + h / 2, far = (x: number, y: number): number => Math.abs(x + 0.5 - mx) + Math.abs(y + 0.5 - my);
      s.box(a + 8, b - 8, y0 + 8, y0 + h - 9, 1, 1, (x, y) => (Math.abs(far(x, y) - 3.5) < 0.8 ? c.trim : far(x, y) < 1.5 ? c.trimLight : null));
    }
    // Frame: posts, head and mullions around the sashes.
    s.pair(half - 3, x1, 0, top, 1, 3, c.lacquer).box(-half + 3, x1 - 3, top - 3, top, 1, 3, c.lacquer).box(-half + 3, x1 - 3, 0, 3, 1, 3, c.lacquer);
    if (span.w === 3) s.pair(12, 13, 4, top - 4, 1, 3, c.lacquer);
    // Gilded sill nosing and head moulding, the way the door has its shoe and head plates.
    s.box(-half, x1, 0, 1, 4, 5, c.trim).box(-half, x1, 2, 2, 4, 4, c.trimDark).box(-half, x1, top - 1, top, 4, 4, c.trim);
    // Corner mounts and a ruyi cloud on the head rail.
    if (span.w === 2) for (const y of [5, top - 9]) s.pair(half - 3, x1, y, y + 3, 4, 4, c.trim);
    s.box(-4, 3, top - 3, top - 2, 4, 4, c.trim).box(-1, 0, top - 3, top - 2, 5, 5, c.trimLight);
    backing(s, c.lacquerDark);
  })];
}

// ============================================================================ timber shutters

/** One louvered leaf, hinged on x = 0 and growing towards +x (or -x when `right`). */
function shutter(c: Swatch, w: number, h: number, right: boolean): (s: Sculpt) => void {
  return (s) => {
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, t: Tone): Sculpt =>
      (right ? s.box(-1 - x1, -1 - x0, y0, y1, z0, z1, t) : s.box(x0, x1, y0, y1, z0, z1, t));
    const mid = Math.floor(h / 2) - 1;
    box(0, w - 1, 0, h - 1, 0, 0, c.woodGroove);
    box(0, 1, 0, h - 1, 0, 1, c.woodLight);
    box(w - 2, w - 1, 0, h - 1, 0, 1, c.woodLight);
    for (const y of [0, mid, h - 3]) box(2, w - 3, y, y + 2, 0, 1, c.wood);
    // Slats: two cells of wood, one of shadow, tipped so the lower edge stands proud.
    for (const [a, b] of [[3, mid - 1], [mid + 3, h - 4]]) for (let y = a; y + 1 <= b; y += 3) {
      box(2, w - 3, y + 1, y + 1, 1, 1, c.wood);
      box(2, w - 3, y, y, 1, 2, c.woodLight);
    }
    // Strap hinges ending in a spear point, a stud each, and a pull on the meeting stile.
    for (const y of [0, h - 3]) {
      box(0, w - 6, y + 1, y + 1, 2, 2, P.IRON); box(0, 1, y, y + 2, 2, 2, P.IRON);
      box(w - 5, w - 5, y, y + 2, 2, 2, P.IRON);
    }
    box(w - 2, w - 1, mid, mid + 2, 2, 2, P.IRON_LIGHT);
  };
}

function shutterWindow(c: Swatch, span: Span): BoneDef[] {
  const half = halfOf(span), top = span.h * 16 - 1, post = span.w === 2 ? 3 : 4, open = half - post, leaf = span.w === 2 ? 13 : 17, y0 = 4, y1 = top - 4;
  const frame = bone('frame', (s) => {
    s.box(-half, half - 1, 0, top, 0, 0, c.woodGroove);
    // Lamp-lit paper behind a plain cross of muntins.
    s.box(-open, open - 1, y0, y1, 0, 0, (_x, y) => (y > y1 - 4 ? P.PAPER_DIM : P.PAPER));
    const muntins = span.w === 2 ? [-1, 0] : [-7, -6, 5, 6];
    for (const x of muntins) s.box(x, x, y0, y1, 1, 1, c.woodDark);
    for (const y of span.w === 2 ? [y0 + 8, y0 + 16] : [y0 + 12]) s.box(-open, open - 1, y, y, 1, 1, c.woodDark);
    // Posts of two planks each, a heavy lintel with sawn ends, a sill on two corbels.
    s.pair(open, half - 1, y0, y1, 1, 2, c.woodDark).pair(half - 1, half - 1, y0, y1, 1, 1, c.woodGroove);
    s.box(-half, half - 1, y1 + 1, top, 1, 3, c.wood).box(-half, half - 1, top - 1, top, 4, 4, c.woodLight);
    s.box(-half, half - 1, 1, 3, 1, 5, c.woodLight).box(-half + 2, half - 3, 0, 0, 1, 3, c.woodDark);
    // Iron nails in the lintel and the region's painted wedge in its middle.
    s.pair(half - 4, half - 3, y1 + 1, y1 + 2, 4, 4, P.IRON_LIGHT);
    s.box(-3, 2, y1 + 1, y1 + 2, 4, 4, c.silk).box(-1, 0, y1 + 1, y1 + 2, 5, 5, c.trim);
    backing(s, c.woodGroove);
  });
  // Half open: about the hinge at the outer edge of the opening, clear of the frame's front.
  const swing = 0.92, h = y1 - y0 - 1;
  return [
    frame,
    bone('shutterL', shutter(c, leaf, h, false), { at: [-open / 16, (y0 + 0.5) / 16, 3 / 16], rest: [0, -swing, 0], fade: 0.9 }),
    bone('shutterR', shutter(c, leaf, h, true), { at: [open / 16, (y0 + 0.5) / 16, 3 / 16], rest: [0, swing, 0], fade: 0.9 }),
  ];
}

// ============================================================================ moon window

/** The old plum in the moon: limbs two cells thick, twigs of one, all in long square-cut runs. [x0, x1, y0, y1] from its centre. */
const PLUM = [
  [-11, -7, -6, -5], [-8, -4, -4, -3], [-5, -1, -2, -1], [-2, 2, 0, 1], [1, 4, 2, 3], [4, 5, 4, 6],
  [-6, -6, -2, 4], [3, 8, 0, 0], [8, 8, -2, -1], [-2, -2, -7, -3], [-1, 1, -7, -7],
] as const;
const BLOSSOMS = [[5, 8], [-5, 6], [8, -4], [3, -8], [-1, 1]] as const;
const BUDS = [[-10, -4], [2, 5], [-7, 1], [-4, -6]] as const;

function moonWindow(c: Swatch, span: Span): BoneDef[] {
  return [bone('moon', (s) => {
    const cy = 16;
    /** Inside a circle of diameter `d`, its edge cut in steps of `grid` cells. */
    const within = (x: number, y: number, d: number, grid = 1): boolean => {
      const mid = (v: number): number => (Math.floor(v / grid) + 0.5) * grid;
      return Math.hypot(mid(x), mid(y)) < d / 2;
    };
    const ground = (x: number, y: number): Tone | null => (within(x, y - cy, 26) ? c.trim : within(x, y - cy, 32, 2) ? c.lacquer : null);
    // The wide size sets the moon in a panel with a side light either side of it.
    if (span.w === 3) {
      s.box(-24, 23, 5, 26, 0, 3, c.lacquer);
      for (const y of [5, 26]) s.box(-24, 23, y, y, 0, 3, c.trim);
      s.erase(18, 21, 8, 23, 3, 3).erase(-22, -19, 8, 23, 3, 3).pair(18, 21, 8, 23, 2, 2, P.PAPER);
      for (const y of [11, 20]) s.pair(18, 21, y, y, 3, 3, c.trim);
    }
    // The moon: a deep lacquer ring, a gold fillet, lamp-lit paper, gilded clasps.
    s.box(-16, 15, 0, 31, 0, 3, ground);
    for (let y = 0; y < 32; y++) for (let x = -16; x < 16; x++) if (within(x, y - cy, 23.5)) s.erase(x, x, y, y, 2, 3).box(x, x, y, y, 0, 1, P.PAPER);
    s.box(-3, 2, 29, 31, 4, 4, c.trim).box(-3, 2, 0, 2, 4, 4, c.trim);
    if (span.w === 2) s.pair(13, 15, 13, 18, 4, 4, c.trim);
    // The plum tree stands out from the paper, level with the ring.
    for (const [x0, x1, y0, y1] of PLUM) s.box(x0, x1, cy + y0, cy + y1, 2, 2, P.BARK);
    for (const [x, y] of BLOSSOMS) {
      s.round(x - 2, x + 2, cy + y - 2, cy + y + 2, 2, 2, 1, c.blossomLight).box(x - 1, x + 1, cy + y - 1, cy + y + 1, 2, 2, c.blossom).set(x, cy + y, 2, c.trim);
    }
    for (const [x, y] of BUDS) s.box(x, x + 1, cy + y, cy + y, 2, 2, c.blossomDeep);
    backing(s, c.lacquerDark);
  })];
}

// ============================================================================ iron grate

function barredWindow(c: Swatch, span: Span): BoneDef[] {
  return [bone('grate', (s) => {
    const half = halfOf(span), top = span.h * 16 - 1, x0 = -half + 4, x1 = half - 5;
    // A dark room with the last of a brazier's light on its floor.
    s.box(-half, half - 1, 0, top, 0, 0, P.DARK_ROOM).box(x0, x1, 4, 7, 0, 0, P.BRAZIER).box(x0, x1, 8, 13, 0, 0, P.BRAZIER_DIM);
    // Stone sill and lintel, iron stiles between them.
    s.box(-half, half - 1, 0, 3, 1, 5, c.stone).box(-half, half - 1, 3, 3, 5, 5, c.stoneLight).box(-half, half - 1, top - 3, top, 1, 4, c.stone);
    s.pair(half - 4, half - 1, 4, top - 4, 1, 3, P.IRON);
    s.box(-half + 4, half - 5, 4, 4, 1, 3, P.IRON_DARK).box(-half + 4, half - 5, top - 4, top - 4, 1, 3, P.IRON_DARK);
    // Square bars, three cells from the next, threaded through two flat bands.
    const step = span.w === 2 ? 5 : 6, n = span.w === 2 ? 2 : 3, first = 2;
    for (let i = 0; i < n; i++) s.pair(first + i * step, first + 1 + i * step, 5, top - 5, 1, 2, P.IRON_LIGHT);
    for (const y of [10, 20]) {
      s.box(x0, x1, y, y + 2, 4, 4, P.IRON);
    }
    // Rivets down the stiles; the ward's colours on a plate where the bands are locked.
    for (const y of [5, 25]) s.pair(half - 3, half - 2, y, y + 1, 4, 4, P.IRON_LIGHT);
    s.box(-3, 2, 13, 18, 4, 4, P.IRON_DARK).box(-2, 1, 14, 17, 5, 5, c.silk).box(-1, 0, 15, 16, 6, 6, c.trim);
    // Chisel marks on the stone.
    glaze(s, '+z', -half, half - 1, top - 3, top, (x) => ((x + half) % 16 === 0 && x > -half ? c.stoneDark : null));
    // Painted rivets where every bar passes behind a band.
    for (const y of [11, 21]) glaze(s, '+z', x0, x1, y, y, (x) => { const u = (x < 0 ? -1 - x : x) - first; return u >= 0 && u % step === 0 && u < n * step ? P.IRON_LIGHT : null; });
    backing(s, P.DARK_ROOM);
  })];
}

export const WINDOWS: readonly TrimSpec[] = [
  { id: 'window_lacquer_lattice', name: 'Lacquer Lattice Window', category: 'window', spans: [TWO, THREE], reach: 0.4, maxGlow: 0.42, bones: latticeWindow },
  { id: 'window_timber_shutter', name: 'Timber Shutter Window', category: 'window', spans: [TWO, THREE], reach: 1.2, maxGlow: 0.42, bones: shutterWindow },
  { id: 'window_circular_moon', name: 'Plum-Branch Moon Window', category: 'window', spans: [TWO, THREE], reach: 0.35, maxGlow: 0.42, bones: moonWindow },
  { id: 'window_iron_barred', name: 'Iron Barred Window', category: 'window', spans: [TWO, THREE], reach: 0.45, maxGlow: 0.45, bones: barredWindow },
];
