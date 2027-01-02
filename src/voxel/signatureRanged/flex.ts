/**
 * The mechanics of a drawn bow, pure: limbs are chains of hinged segments, the string does not
 * stretch, so how far the limbs bend follows from how far the string is pulled.
 *
 * Everything lies in one plane: `y` is the line of the shot (forward positive), `w` runs out along the
 * limbs (up and down for a bow, sideways for a crossbow).
 */
export interface Segment {
  length: number;
  /** Turn from the segment before it, radians: positive sweeps the limb back toward the archer. */
  rest: number;
  /** This joint's share of the bend. */
  flex: number;
}

export interface LimbGeometry {
  /** Which way along `w` it runs. */
  side: 1 | -1;
  /** Hinge at the riser, `[y, |w|]`. */
  root: readonly [number, number];
  segments: readonly Segment[];
  /** Where the string is tied, in the last segment's frame: `[y, outward]`. */
  tie: readonly [number, number];
  /** Bone names, root first. */
  bones: readonly string[];
  string: string;
}

export interface BowGeometry {
  /** 'z': limbs up and down (a bow). 'x': sideways (a crossbow). */
  plane: 'x' | 'z';
  limbs: readonly [LimbGeometry, LimbGeometry];
  /** Where along `w` the arrow lies, and how high (`z`) the plane of a crossbow's string is. */
  nockW: number;
  level: number;
  /** The string's rest behind the fist's plane, as a `y` (negative: behind). */
  braceY: number;
  /** Full draw, world units behind the brace. */
  maxDraw: number;
}

/** The joint angles and the string's tie point of one limb at `bend` radians. */
export function limbAt(l: LimbGeometry, bend: number): { joints: number[]; tie: [number, number] } {
  let y = l.root[0], w = l.root[1], a = 0;
  const joints: number[] = [];
  l.segments.forEach((s, i) => {
    const turn = s.rest + bend * s.flex;
    joints.push(turn);
    a += turn;
    const [ty, tw] = i === l.segments.length - 1 ? l.tie : [0, s.length];
    y += ty * Math.cos(a) - tw * Math.sin(a);
    w += ty * Math.sin(a) + tw * Math.cos(a);
  });
  return { joints, tie: [y, l.side * w] };
}

/** Where the string passes the arrow's line when nobody pulls it. */
export function braceOf(limbs: readonly [LimbGeometry, LimbGeometry], nockW: number): number {
  const [y0, w0] = limbAt(limbs[0], 0).tie, [y1, w1] = limbAt(limbs[1], 0).tie;
  return y0 + ((y1 - y0) * (nockW - w0)) / (w1 - w0);
}

export const makeBow = (g: Omit<BowGeometry, 'braceY'>): BowGeometry => ({ ...g, braceY: braceOf(g.limbs, g.nockW) });

/** Length of one half of the string. */
export function stringLength(g: BowGeometry, l: LimbGeometry): number {
  const [y, w] = limbAt(l, 0).tie;
  return Math.hypot(y - g.braceY, w - g.nockW);
}

const MAX_BEND = 1.6;

/** The bend that lets this limb's half of the string reach a nock pulled `draw` back. */
export function bendFor(g: BowGeometry, l: LimbGeometry, draw: number): number {
  if (draw <= 0) return 0;
  const want = stringLength(g, l), y = g.braceY - draw;
  const slack = (bend: number): number => {
    const t = limbAt(l, bend).tie;
    return Math.hypot(t[0] - y, t[1] - g.nockW) - want;
  };
  let lo = 0, hi = MAX_BEND;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (slack(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The Euler angle a limb's joint takes about its hinge (x for a bow, z for a crossbow). */
export const jointSign = (plane: 'x' | 'z', side: 1 | -1): number => (plane === 'z' ? side : -side);

/** A half string's turn about the same hinge: its own +Y runs from the nock to the tie. */
export function stringAngle(g: BowGeometry, l: LimbGeometry, draw: number, bend: number): number {
  const t = limbAt(l, bend).tie, dy = t[0] - (g.braceY - draw), dw = t[1] - g.nockW;
  return g.plane === 'z' ? Math.atan2(dw, dy) : Math.atan2(-dw, dy);
}
