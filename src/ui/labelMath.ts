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
 * Returns how many labels show.
 */
export function selectLabels(
  labels: readonly BuildingLabel[],
  x: number,
  z: number,
  alpha: number[] | Float32Array,
  rank: number[] | Float32Array,
  rules: LabelRules = LABEL_RULES,
): number {
  const n = labels.length;
  let eligible = 0;
  for (let i = 0; i < n; i++) {
    const d = footprintDistance(labels[i], x, z);
    const a = labelAlpha(d, rules);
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

/**
 * Screen-space tidy-up so labels never pile on top of each other.
 *
 * Boxes are given nearest first, in screen-height units (x right, y up, both centred on the box):
 * `cx[i]`, `cy[i]`, half sizes `hw[i]`, `hh[i]`; `on[i]` is 1 for a label that is in play.
 * A box that overlaps a nearer one rides up above it; one that would have to climb more than
 * `maxShift` is dropped instead (`on[i]` = 0). `cy` is updated in place. Returns the count kept.
 */
export function resolveOverlaps(
  n: number,
  cx: ArrayLike<number>,
  cy: number[] | Float32Array,
  hw: ArrayLike<number>,
  hh: ArrayLike<number>,
  on: number[] | Uint8Array,
  gap = 0.006,
  maxShift = 0.09,
): number {
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (!on[i]) continue;
    const y0 = cy[i];
    let y = y0;
    // Each pass can only push up past one more placed box, so n passes always settle.
    for (let pass = 0; pass < n; pass++) {
      let moved = false;
      for (let j = 0; j < i; j++) {
        if (!on[j]) continue;
        if (Math.abs(cx[j] - cx[i]) < hw[j] + hw[i] + gap && Math.abs(cy[j] - y) < hh[j] + hh[i] + gap) {
          y = cy[j] + hh[j] + hh[i] + gap;
          moved = true;
        }
      }
      if (!moved) break;
    }
    if (y - y0 > maxShift) {
      on[i] = 0;
      continue;
    }
    cy[i] = y;
    kept++;
  }
  return kept;
}
