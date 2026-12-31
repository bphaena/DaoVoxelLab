/**
 * Compass and edge-arrow maths. Pure (no three.js, no DOM) so it is unit-tested headless.
 *
 * World convention: +X is east, +Z is south, so north is -Z. A heading or bearing is an angle in
 * radians, clockwise from north when seen from above: 0 = north, +PI/2 = east, PI = south,
 * -PI/2 = west. (The player's yaw turns the other way: yaw 0 looks north, positive yaw turns
 * left, so heading = -yaw; `headingOf` works from the view direction and needs no such care.)
 */

const TAU = Math.PI * 2;

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = ((a % TAU) + TAU) % TAU;
  return a > Math.PI ? a - TAU : a;
}

/** Heading of a horizontal direction (dx east, dz south). */
export function headingOf(dx: number, dz: number): number {
  return Math.atan2(dx, -dz);
}

/** Bearing from one ground point to another. */
export function bearingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return headingOf(toX - fromX, toZ - fromZ);
}

/** Half of the arc the strip shows: a marker this far off the nose sits on the strip's end. */
export const STRIP_HALF_ARC = Math.PI / 2;

export interface StripSpot {
  /** Offset from the strip's centre, in the same unit as `halfWidth` (right is positive). */
  x: number;
  /** -1 / +1 when the marker is beyond the strip's left / right end (pinned there), else 0. */
  pinned: -1 | 0 | 1;
}

/**
 * Where a marker at `bearing` sits on a strip centred on `heading`. A marker outside the arc is
 * pinned to the end on the side that is the shorter turn; dead astern counts as a right turn.
 */
export function stripSpot(bearing: number, heading: number, halfWidth: number, out: StripSpot, halfArc = STRIP_HALF_ARC): StripSpot {
  const rel = wrapAngle(bearing - heading);
  if (rel > halfArc) {
    out.x = halfWidth;
    out.pinned = 1;
  } else if (rel < -halfArc) {
    out.x = -halfWidth;
    out.pinned = -1;
  } else {
    out.x = (rel / halfArc) * halfWidth;
    out.pinned = 0;
  }
  return out;
}

/**
 * How high a marker drawn on its target may sit at screen `x`. Under the compass strip (within
 * `half` of `centre`) it stays at `low`, below the strip and the name the strip prints under an
 * alarm; `ramp` further out it is back at `high`, the ordinary top of the view, and it slides
 * between the two so the marker does not jump as the player turns. Screen y grows downward.
 */
export function spotFloor(x: number, centre: number, half: number, ramp: number, high: number, low: number): number {
  const d = Math.abs(x - centre);
  if (d <= half) return low;
  if (d >= half + ramp) return high;
  return low + ((high - low) * (d - half)) / ramp;
}

/** Who keeps a place on the strip when two markers share a bearing: the lower number wins. */
export const MARKER_RANK: Readonly<Record<'alarm' | 'escort' | 'contract' | 'town', number>> = { alarm: 0, escort: 1, contract: 2, town: 3 };

/** One marker on the strip: `x`, `pinned` and `rank` go in; `at`, `shown` and `named` come out. */
export interface MarkerSlot {
  /** Where its bearing puts it (see `stripSpot`). */
  x: number;
  pinned: -1 | 0 | 1;
  /** `MARKER_RANK` of its kind. */
  rank: number;
  /** Where it is drawn: `x`, or one or two places to the side when a higher rank holds that spot. */
  at: number;
  /** False when its spot and the places beside it are all taken by higher ranks. */
  shown: boolean;
  /** Whether its name is printed under it. */
  named: boolean;
}

export interface MarkerLayout {
  /** Half the strip's width, in the unit of `x`. */
  halfWidth: number;
  /** Two markers nearer than this would overprint. */
  gap: number;
  /** A marker is named while it is within this of the nose (an alarm always is)... */
  nameWithin: number;
  /** ...and no higher-ranked name is printed within this of it. */
  nameGap: number;
}

/**
 * Lay the first `n` markers out so none overprints another. Markers are placed in rank order
 * (alarm, escort, contract, town; list order within a rank). One whose spot is taken stacks
 * beside the marker that holds it, on the side its own bearing lies (inward at a strip end);
 * with no free place within two steps it is dropped. Only a marker on its true spot is named,
 * and never under a higher-ranked name. Allocates nothing.
 */
export function arrangeMarkers(slots: MarkerSlot[], n: number, layout: MarkerLayout): void {
  const { halfWidth, gap } = layout;
  for (let i = 0; i < n; i++) {
    slots[i].shown = false;
    slots[i].named = false;
    slots[i].at = slots[i].x;
  }
  for (let rank = 0; rank <= 3; rank++) {
    for (let i = 0; i < n; i++) {
      const m = slots[i];
      if (m.rank !== rank && !(rank === 3 && m.rank > 3)) continue;
      // The marker in the way, if any (the nearest one).
      let hit = -1;
      for (let j = 0; j < n; j++) {
        if (j !== i && slots[j].shown && Math.abs(slots[j].at - m.x) < gap && (hit < 0 || Math.abs(slots[j].at - m.x) < Math.abs(slots[hit].at - m.x))) hit = j;
      }
      if (hit < 0) {
        m.shown = true;
        m.at = m.x;
      } else {
        const side = m.pinned > 0 ? -1 : m.pinned < 0 ? 1 : m.x >= slots[hit].at ? 1 : -1;
        const base = slots[hit].at;
        for (let step = 1; step <= 4 && !m.shown; step++) {
          // Its own side first, then the other, then a second step out each way.
          const at = base + (step % 2 === 1 ? side : -side) * gap * (step <= 2 ? 1 : 2);
          if (at < -halfWidth - 1e-6 || at > halfWidth + 1e-6) continue;
          if (m.pinned !== 0 && (at - base) * side < 0) continue;
          let free = true;
          for (let j = 0; j < n && free; j++) if (j !== i && slots[j].shown && Math.abs(slots[j].at - at) < gap - 1e-6) free = false;
          if (free) {
            m.shown = true;
            m.at = at;
          }
        }
      }
      if (!m.shown) continue;
      let named = m.rank === MARKER_RANK.alarm || (m.pinned === 0 && m.at === m.x && Math.abs(m.x) < layout.nameWithin);
      for (let j = 0; j < n && named && m.rank !== MARKER_RANK.alarm; j++) {
        if (j !== i && slots[j].named && Math.abs(slots[j].at - m.at) < layout.nameGap) named = false;
      }
      m.named = named;
    }
  }
}

/** 8-point name of a heading ("N", "NE", ...). */
export function compassPoint(heading: number): string {
  const i = Math.round((wrapAngle(heading) + TAU) / (Math.PI / 4)) % 8;
  return POINTS[i];
}
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export interface EdgeSpot {
  /** True when the target is in view: (x, y) is then where it is on screen. */
  onScreen: boolean;
  /** Screen position in pixels (origin top-left, y down). */
  x: number;
  y: number;
  /** Screen direction of the arrow in radians (0 = pointing right, PI/2 = pointing down). */
  angle: number;
}

/** Safe area the arrow lives in: pixels kept clear at each screen edge. */
export interface EdgeInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Place an "it is over there" pointer for a target given in CAMERA space (x right, y up, the lens
 * looks down -z, so `-cz` is the depth in front of it).
 *
 *  - In front and inside the safe area: on-screen, at its projected position.
 *  - In front but off to a side, above or below: on the safe area's edge, along the line from
 *    the screen centre to where it would be.
 *  - Behind: on the edge at the side to turn towards, sinking to the bottom edge the more
 *    squarely it is behind (dead astern = bottom centre, pointing down).
 */
export function edgeSpot(
  cx: number, cy: number, cz: number,
  tanHalfFov: number, aspect: number,
  width: number, height: number, insets: EdgeInsets,
  out: EdgeSpot,
): EdgeSpot {
  const depth = -cz;
  const midX = width / 2, midY = height / 2;
  let dx: number, dy: number; // screen-space direction from the centre, pixels, y down
  if (depth > 0.3) {
    dx = (cx / (depth * tanHalfFov * aspect)) * midX;
    dy = (-cy / (depth * tanHalfFov)) * midY;
    const px = midX + dx, py = midY + dy;
    if (px >= insets.left && px <= width - insets.right && py >= insets.top && py <= height - insets.bottom) {
      out.onScreen = true;
      out.x = px;
      out.y = py;
      out.angle = Math.PI / 2;
      return out;
    }
  } else {
    // Behind the lens the projection flips, so steer by the camera-space offset itself.
    const side = Math.abs(cx) > 1e-6 ? cx : 0;
    dx = side;
    dy = Math.max(0.05, -depth) * 0.6 + Math.abs(side) * 0.02;
  }
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) dy = 1;
  // Scale the direction until it touches the safe rectangle.
  const roomX = dx > 0 ? width - insets.right - midX : midX - insets.left;
  const roomY = dy > 0 ? height - insets.bottom - midY : midY - insets.top;
  const t = Math.min(Math.abs(dx) > 1e-6 ? roomX / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? roomY / Math.abs(dy) : Infinity);
  out.onScreen = false;
  out.x = midX + dx * t;
  out.y = midY + dy * t;
  out.angle = Math.atan2(dy, dx);
  return out;
}
