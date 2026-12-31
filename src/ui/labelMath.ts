/**
 * Building-label maths: which labels show, how opaque, how large and where on screen.
 * Pure (no three.js, no DOM) so the rules are unit-tested headless; `BuildingLabels` draws them.
 *
 * The rule the owner set: a label stays readable right down to 6 voxels. It hides ONLY when the
 * player is closer than 6 voxels to the footprint (0 when inside it, so indoors counts) and at
 * range, where it fades out from 110 to 140 voxels. The eight nearest eligible labels show.
 */
import type { BuildingLabel } from '../types';

export interface LabelRules {
  /** Hidden when the player is closer than this to the footprint (voxels, horizontal). */
  hideWithin: number;
  /** Full strength up to here... */
  fadeFrom: number;
  /** ...and gone from here on. */
  goneAt: number;
  /** At most this many labels at once (the nearest ones). */
  maxShown: number;
  /** A label already showing keeps its place against a newcomer this much nearer (no flicker). */
  sticky: number;
  /** Voxels between the roofline (top of the bounds) and the bottom edge of the label. */
  lift: number;
}

export const LABEL_RULES: LabelRules = { hideWithin: 6, fadeFrom: 110, goneAt: 140, maxShown: 8, sticky: 3, lift: 2.5 };

/** Horizontal distance from a point to a label's footprint; 0 anywhere inside it. Bounds are inclusive voxels. */
export function footprintDistance(b: BuildingLabel, x: number, z: number): number {
  const dx = x < b.min.x ? b.min.x - x : x > b.max.x + 1 ? x - (b.max.x + 1) : 0;
  const dz = z < b.min.z ? b.min.z - z : z > b.max.z + 1 ? z - (b.max.z + 1) : 0;
  return Math.hypot(dx, dz);
}

/** 0..1 strength of a label whose footprint is `dist` voxels from the player (before the nearest-N cap). */
export function labelAlpha(dist: number, rules: LabelRules = LABEL_RULES): number {
  if (!(dist >= rules.hideWithin)) return 0;
  if (dist <= rules.fadeFrom) return 1;
  if (dist >= rules.goneAt) return 0;
  return (rules.goneAt - dist) / (rules.goneAt - rules.fadeFrom);
}

/**
 * Target alpha for every label, written into `alpha` (same length as `labels`).
 *
 * `alpha` is also read: it must hold the previous call's result (or zeros), so a label that is
 * already showing keeps its slot against an equally near newcomer. Ties break by list order, so
 * the result is stable from frame to frame. `rank` is caller-owned scratch of the same length.
 * `town` is the settlement the player is in or nearest to (see `nearestTown`): a label that
 * belongs to another town does not show at all. Returns how many labels show.
 */
export function selectLabels(
  labels: readonly BuildingLabel[],
  x: number,
  z: number,
  alpha: number[] | Float32Array,
  rank: number[] | Float32Array,
  rules: LabelRules = LABEL_RULES,
  town = -1,
): number {
  const n = labels.length;
  let eligible = 0;
  for (let i = 0; i < n; i++) {
    const d = footprintDistance(labels[i], x, z);
    // A town's buildings are named only in that town (`town` < 0: no town is known, so distance alone decides).
    const away = town >= 0 && labels[i].town !== undefined && labels[i].town !== town;
    const a = away ? 0 : labelAlpha(d, rules);
    // rank < 0 marks "not eligible"; an incumbent ranks as if it were `sticky` voxels nearer.
    rank[i] = a > 0 ? Math.max(0, d - (alpha[i] > 0 ? rules.sticky : 0)) : -1;
    alpha[i] = a;
    if (a > 0) eligible++;
  }
  if (eligible <= rules.maxShown) return eligible;
  // Keep the maxShown best ranks: drop the worst one until the cap holds (n is a few dozen).
  for (let drop = eligible - rules.maxShown; drop > 0; drop--) {
    let worst = -1;
    for (let i = 0; i < n; i++) if (rank[i] >= 0 && (worst < 0 || rank[i] >= rank[worst])) worst = i;
    rank[worst] = -1;
    alpha[worst] = 0;
  }
  return rules.maxShown;
}

/** How much of a building's height counts as solid when it stands in front of another label (roofs taper). */
const SOLID_HEIGHT = 0.8;
/** Eaves overhang the walls, and a label is wider than a line: a building in the way counts this much wider. */
const EAVES = 2;

/**
 * Is label `i` behind another building? True when the straight line from the eye to its anchor
 * passes through the box of any other label (a lens inside such a box, i.e. indoors, therefore
 * sees no other label at all). Of an `open` compound only the outer walls count: the line is
 * blocked where it crosses the perimeter below the wall top, so from inside a walled yard the
 * tall roofs beyond still read. Analytic, so a lantern post or a tree never makes a label blink.
 * A roofed box is widened by its eaves, except for a lens standing under them.
 */
export function sightBlocked(labels: readonly BuildingLabel[], i: number, ex: number, ey: number, ez: number, rules: LabelRules = LABEL_RULES): boolean {
  const b = labels[i];
  const dx = (b.min.x + b.max.x + 1) / 2 - ex;
  const dy = b.max.y + 1 + rules.lift - ey;
  const dz = (b.min.z + b.max.z + 1) / 2 - ez;
  for (let j = 0; j < labels.length; j++) {
    const o = labels[j];
    if (j === i) continue;
    const x0 = o.min.x, x1 = o.max.x + 1, z0 = o.min.z, z1 = o.max.z + 1;
    const top = o.min.y + (o.max.y + 1 - o.min.y) * SOLID_HEIGHT;
    slabLo = 0;
    slabHi = 1;
    if (o.open) {
      if (!slab(ex, dx, x0, x1) || !slab(ez, dz, z0, z1)) continue;
      // slabLo / slabHi: where the line enters and leaves the footprint (0 / 1 = it starts / ends inside).
      if ((slabLo > 0 && ey + dy * slabLo < top) || (slabHi < 1 && ey + dy * slabHi < top)) return true;
      continue;
    }
    const inWalls = ex >= x0 && ex <= x1 && ez >= z0 && ez <= z1;
    const underEaves = !inWalls && ex >= x0 - EAVES && ex <= x1 + EAVES && ez >= z0 - EAVES && ez <= z1 + EAVES;
    const pad = underEaves ? 0 : EAVES;
    // Slab test of the segment eye + t * d (t in 0..1) against o's box.
    if (slab(ex, dx, x0 - pad, x1 + pad) && slab(ey, dy, o.min.y, top) && slab(ez, dz, z0 - pad, z1 + pad)) return true;
  }
  return false;
}

let slabLo = 0, slabHi = 1;
/** Narrow [slabLo, slabHi] to where origin + t * dir lies in lo..hi; false once it is empty. */
function slab(origin: number, dir: number, lo: number, hi: number): boolean {
  if (Math.abs(dir) < 1e-9) return origin >= lo && origin <= hi;
  const a = (lo - origin) / dir, c = (hi - origin) / dir;
  const near = a < c ? a : c, far = a < c ? c : a;
  if (near > slabLo) slabLo = near;
  if (far < slabHi) slabHi = far;
  return slabLo <= slabHi;
}

/** Tallest a label ever gets on screen, as a fraction of the screen's height (its canvas, not the glyphs). */
export const LABEL_SCREEN_H = 0.042;
/** Farthest shrink: at 110+ voxels a label is this fraction of its near size. */
export const LABEL_FAR_SHRINK = 0.62;

/**
 * World-space height of a label `depth` voxels from the lens with a vertical half-FOV tangent of
 * `tanHalfFov`. Apparent size is clamped both ways: constant (never looming) from point-blank to
 * 14 voxels, then easing down to LABEL_FAR_SHRINK of that by 110, where it is still legible.
 */
export function labelWorldHeight(depth: number, tanHalfFov: number): number {
  const d = Math.max(0.5, depth);
  const t = Math.max(0, Math.min(1, (d - 14) / (110 - 14)));
  const ease = t * t * (3 - 2 * t);
  return 2 * tanHalfFov * d * LABEL_SCREEN_H * (1 - (1 - LABEL_FAR_SHRINK) * ease);
}

/** A label close overhead would sit above the top of the view: its top edge is held at this NDC height instead. */
export const LABEL_TOP_NDC = 0.62;

/** Inclusive bounds of a town on the ground. */
export interface TownRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Index of the town whose bounds are nearest to a point (0 inside them); -1 with no towns. A null entry is skipped. */
export function nearestTown(bounds: readonly (TownRect | null)[], x: number, z: number): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < bounds.length; i++) {
    const b = bounds[i];
    if (!b) continue;
    const dx = x < b.x0 ? b.x0 - x : x > b.x1 + 1 ? x - (b.x1 + 1) : 0;
    const dz = z < b.z0 ? b.z0 - z : z > b.z1 + 1 ? z - (b.z1 + 1) : 0;
    const d = Math.hypot(dx, dz);
    if (d < bd) (bd = d), (best = i);
  }
  return best;
}

/** A label that held its place last frame counts as this much nearer than it is (a fraction of its distance, and at least `DECLUTTER_STICKY_MIN` voxels). */
export const DECLUTTER_STICKY = 0.2;
export const DECLUTTER_STICKY_MIN = 4;
/** A newcomer must clear a held label by this much more than the held label needs to stay (screen heights). */
export const DECLUTTER_ENTER = 0.012;

/** The order two overlapping labels are decided in: the distance, less a bonus for the one already showing. */
export function declutterRank(dist: number, held: boolean): number {
  return held ? dist - Math.max(DECLUTTER_STICKY_MIN, dist * DECLUTTER_STICKY) : dist;
}

/**
 * Screen-space declutter: where two labels' boxes would overlap, the nearer one stays and the
 * other is switched off (the caller fades it).
 *
 * Boxes are in screen-height units (x right, y up, both centred on the box): `cx[i]`, `cy[i]`,
 * half sizes `hw[i]`, `hh[i]`; `on[i]` is 1 for a label that is in play, and is set to 0 for one
 * that loses. `rank[i]` decides who wins (lower first; ties go to the lower index): pass
 * `declutterRank`, so a label that is showing is not displaced by one that is only just nearer
 * and the pair cannot flicker. `held[i]` is 1 for a label that kept its place last frame: it
 * stays until a box really touches it, while a newcomer needs `enter` more clearance to come in,
 * so a label on the edge of another does not blink either. Returns the count kept.
 */
export function declutter(
  n: number,
  cx: ArrayLike<number>,
  cy: ArrayLike<number>,
  hw: ArrayLike<number>,
  hh: ArrayLike<number>,
  on: number[] | Uint8Array,
  rank: ArrayLike<number>,
  held: ArrayLike<number>,
  gap = 0.006,
  enter = DECLUTTER_ENTER,
): number {
  // on: 1 = waiting, 2 = kept, 0 = out. Take the best-ranked waiting box each round.
  let kept = 0;
  for (let round = 0; round < n; round++) {
    let i = -1;
    for (let k = 0; k < n; k++) if (on[k] === 1 && (i < 0 || rank[k] < rank[i])) i = k;
    if (i < 0) break;
    const pad = gap + (held[i] ? 0 : enter);
    let clear = true;
    for (let j = 0; j < n && clear; j++) {
      if (on[j] !== 2) continue;
      if (Math.abs(cx[j] - cx[i]) < hw[j] + hw[i] + pad && Math.abs(cy[j] - cy[i]) < hh[j] + hh[i] + pad) clear = false;
    }
    on[i] = clear ? 2 : 0;
    if (clear) kept++;
  }
  for (let k = 0; k < n; k++) if (on[k] === 2) on[k] = 1;
  return kept;
}
