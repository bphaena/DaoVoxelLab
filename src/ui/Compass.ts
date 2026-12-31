/**
 * Compass — a slim bearing strip under the top plates, and the alarm pointer that goes with it.
 *
 *   Compass       N / E / S / W tape that slides with the view, with markers from a caller-supplied
 *                 list `{ id, kind, label, x, z }`: towns (neutral), the active alarm (red), an
 *                 accepted contract (gold), an escorted cart (teal). A marker outside the strip's
 *                 arc is pinned to the end on the side to turn towards. Markers on one bearing
 *                 never overprint: the higher rank (alarm, escort, contract, town) keeps the spot
 *                 and its name, the other stacks beside it, or is dropped when there is no room.
 *   AlarmPointer  while an alarm is active: an arrow on the screen edge pointing at its target
 *                 with the distance in voxels ("Harvest Barn · 84") when the target is out of
 *                 view, a small marker over the target when it is in view. Projected the same
 *                 way the speech bubbles are (project.ts).
 *
 * The maths (bearings, strip positions, edge placement) is in compassMath.ts and unit-tested.
 * Both widgets diff before touching the DOM and allocate nothing per frame.
 */
import * as THREE from 'three';
import type { CompassMarker, GameContext, VillageAlert } from '../types';
import { alarmWord, pointerCaption } from './alarmText';
import { MARKER_RANK, STRIP_HALF_ARC, arrangeMarkers, bearingTo, edgeSpot, headingOf, spotFloor, stripSpot, type EdgeInsets, type EdgeSpot, type MarkerLayout, type MarkerSlot, type StripSpot } from './compassMath';
import { el } from './dom';
import { LABEL_RULES, labelWorldHeight } from './labelMath';
import { NEAR_DEPTH, toCameraSpace } from './project';

/** Strip width in HUD pixels (authored for 720p; the HUD layer scales it). */
const STRIP_W = 340;
const PX_PER_RAD = STRIP_W / 2 / STRIP_HALF_ARC;
const MAX_MARKERS = 12;
/** A marker's name shows while it is within this of the nose (alarms always show theirs). */
const NAME_ARC = (12 * Math.PI) / 180;
/** Markers nearer than 11 px would overprint (a diamond is 8 px wide, a pinned arrow 7); two names need 90 px. */
const LAYOUT: MarkerLayout = { halfWidth: STRIP_W / 2, gap: 11, nameWithin: NAME_ARC * PX_PER_RAD, nameGap: 90 };
const POINTS: [number, string][] = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];

interface MarkerNode {
  node: HTMLElement;
  name: HTMLElement;
  id: string;
  cls: string;
  label: string;
  x: number;
  shown: boolean;
}

export class Compass {
  private readonly root: HTMLElement;
  private readonly tape: HTMLElement;
  private readonly pool: MarkerNode[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly spot: StripSpot = { x: 0, pinned: 0 };
  private readonly slots: MarkerSlot[] = [];
  private heading = 0;
  private lastTape = NaN;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    const root = (this.root = el('div', 'dv-compass', parent));
    const win = el('div', 'dv-compass-win', root);
    this.tape = el('div', 'dv-compass-tape', win);
    // One and a half turns of tape, so any heading has a full strip's worth either side.
    for (let deg = -270; deg <= 270; deg += 15) {
      const x = ((deg * Math.PI) / 180) * PX_PER_RAD;
      const point = POINTS.find((p) => p[0] === ((deg % 360) + 360) % 360);
      if (point) {
        const cardinal = point[1].length === 1;
        const t = el('span', `dv-compass-pt${cardinal ? ' is-card' : ''}${point[1] === 'N' ? ' is-n' : ''}`, this.tape, point[1]);
        t.style.left = `${x.toFixed(1)}px`;
      } else el('i', 'dv-compass-tick', this.tape).style.left = `${x.toFixed(1)}px`;
    }
    el('i', 'dv-compass-nose', root);
    const marks = el('div', 'dv-compass-marks', root);
    for (let i = 0; i < MAX_MARKERS; i++) {
      const node = el('div', 'dv-compass-mk', marks);
      el('i', '', node);
      const name = el('span', '', node);
      this.pool.push({ node, name, id: '', cls: '', label: '', x: NaN, shown: false });
      this.slots.push({ x: 0, pinned: 0, rank: 0, at: 0, shown: false, named: false });
    }
  }

  /** Compass heading of the view in radians (0 = north, clockwise). */
  get viewHeading(): number {
    return this.heading;
  }

  update(markers: readonly CompassMarker[]): void {
    const ctx = this.ctx;
    ctx.voxel.aimView();
    const d = ctx.camera.getWorldDirection(this.dir);
    // Looking straight up or down has no heading: keep the last one.
    if (Math.hypot(d.x, d.z) > 0.02) this.heading = headingOf(d.x, d.z);
    const tapeX = Math.round(-this.heading * PX_PER_RAD * 4) / 4;
    if (tapeX !== this.lastTape) {
      this.lastTape = tapeX;
      this.tape.style.transform = `translate3d(${tapeX}px,0,0)`;
    }

    const eye = ctx.voxel.viewPosition;
    const count = Math.min(markers.length, MAX_MARKERS);
    for (let i = 0; i < count; i++) {
      const m = markers[i], slot = this.slots[i];
      const s = stripSpot(bearingTo(eye.x, eye.z, m.x, m.z), this.heading, STRIP_W / 2, this.spot);
      slot.x = s.x;
      slot.pinned = s.pinned;
      slot.rank = MARKER_RANK[m.kind] ?? MARKER_RANK.town;
    }
    arrangeMarkers(this.slots, count, LAYOUT);
    for (let i = 0; i < MAX_MARKERS; i++) {
      const slot = this.pool[i], m = i < count ? markers[i] : null, s = this.slots[i];
      if (!m || !s.shown) {
        if (slot.shown) {
          slot.shown = false;
          slot.id = '';
          slot.node.style.visibility = 'hidden';
        }
        continue;
      }
      const named = s.named;
      const cls = `dv-compass-mk is-${m.kind}${s.pinned < 0 ? ' is-left' : s.pinned > 0 ? ' is-right' : ''}${named ? ' is-named' : ''}`;
      if (slot.cls !== cls) {
        slot.cls = cls;
        slot.node.className = cls;
      }
      if (slot.id !== m.id || slot.label !== m.label) {
        slot.id = m.id;
        slot.label = m.label;
        slot.name.textContent = m.label;
      }
      const x = Math.round(s.at * 2) / 2;
      if (x !== slot.x) {
        slot.x = x;
        slot.node.style.transform = `translate3d(${x}px,0,0)`;
      }
      if (!slot.shown) {
        slot.shown = true;
        slot.node.style.visibility = 'visible';
      }
    }
  }
}

/** Screen space the pointer keeps clear, in HUD pixels: the loose one decides "in view", the safe one holds the arrow. */
const IN_VIEW: EdgeInsets = { left: 36, right: 36, top: 104, bottom: 96 };
const SAFE: EdgeInsets = { left: 56, right: 56, top: 132, bottom: 132 };
/** Where a marker on its target gives way to the compass, in HUD pixels: half the strip plus half a caption, and the line under the strip's own caption. */
const SPOT_CLEAR = { half: 225, ramp: 40, low: 149 };

export class AlarmPointer {
  private readonly root: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly text: HTMLElement;
  private readonly v = new THREE.Vector3();
  private readonly spot: EdgeSpot = { onScreen: false, x: 0, y: 0, angle: 0 };
  private readonly loose: EdgeInsets = { left: 0, right: 0, top: 0, bottom: 0 };
  private readonly safe: EdgeInsets = { left: 0, right: 0, top: 0, bottom: 0 };
  private width = 1280;
  private height = 720;
  private k = 1;
  private leftBottom = 300;
  private shown = false;
  private mode = '';
  private caption = '';
  private textW = 0;
  private lastT = '';
  private lastA = '';
  private lastC = '';

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    this.root = el('div', 'dv-alarm-ptr', parent);
    this.arrow = el('i', 'dv-alarm-arrow', this.root);
    this.text = el('span', 'dv-alarm-text', this.root);
  }

  /** Where the left column of plates (village plate, job, contracts) ends, in HUD pixels: an edge arrow slides along under it. */
  setLeftColumn(bottom: number): void {
    this.leftBottom = Math.max(300, bottom + 24);
  }

  setViewport(w: number, h: number, k: number): void {
    this.width = w;
    this.height = h;
    this.k = k;
    for (const key of ['left', 'right', 'top', 'bottom'] as const) {
      this.loose[key] = IN_VIEW[key] * k;
      this.safe[key] = SAFE[key] * k;
    }
  }

  update(alert: VillageAlert | null, hidden: boolean): void {
    const on = !!alert && !hidden;
    if (on !== this.shown) {
      this.shown = on;
      this.root.style.visibility = on ? 'visible' : 'hidden';
    }
    if (!alert || !on) return;
    const ctx = this.ctx, camera = ctx.camera, v = this.v, k = this.k;
    ctx.voxel.aimView();
    camera.updateMatrixWorld();
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const p = ctx.player.state.position;
    const distance = Math.hypot(alert.x - p.x, alert.z - p.z);

    // Aim at the same point the building's label hangs from, so the marker sits right above the name.
    const ty = alert.y + LABEL_RULES.lift;
    const depth = toCameraSpace(camera, alert.x, ty, alert.z, v);
    const cx = v.x, cy = v.y, cz = v.z;
    let s = edgeSpot(cx, cy, cz, tan, camera.aspect, this.width, this.height, this.loose, this.spot);
    let y = s.y;
    if (s.onScreen) {
      // Clear of the label's own height.
      y -= (labelWorldHeight(depth, tan) / (2 * tan * depth)) * this.height + 4 * k;
    } else if (depth > NEAR_DEPTH && s.x >= this.loose.left && s.x <= this.width - this.loose.right) {
      // The roofline is above the view but the building itself is in it (the player is close):
      // hold the marker at the top of the view over it rather than calling it "off-screen".
      const baseDepth = toCameraSpace(camera, alert.x, alert.y - 9, alert.z, v);
      const baseY = baseDepth > NEAR_DEPTH ? this.height * 0.5 * (1 + -v.y / (baseDepth * tan)) : -1;
      const px = this.width * 0.5 * (1 + cx / (depth * tan * camera.aspect));
      if (baseY > this.loose.top && baseY < this.height && px >= this.loose.left && px <= this.width - this.loose.right && cy > 0) {
        s.onScreen = true;
        s.x = px;
        y = this.loose.top;
      }
    }
    let mode: string, caption: string, angle = 90;
    if (s.onScreen) {
      mode = 'is-spot';
      caption = pointerCaption(alarmWord(alert.kind), distance);
      // Dead ahead and high, the marker would sit on the compass and overprint the name the strip gives the alarm: hold it below both.
      y = Math.max(spotFloor(s.x, this.width / 2, SPOT_CLEAR.half * k, SPOT_CLEAR.ramp * k, this.loose.top - 14 * k, SPOT_CLEAR.low * k), y);
    } else {
      s = edgeSpot(cx, cy, cz, tan, camera.aspect, this.width, this.height, this.safe, this.spot);
      y = s.y;
      // The top-left corner belongs to the village plate, the job tracker and the contracts: slide along under them.
      if (s.x < 280 * k && y < this.leftBottom * k) y = this.leftBottom * k;
      mode = 'is-edge';
      caption = pointerCaption(alert.label, distance);
      angle = Math.round((s.angle * 180) / Math.PI);
    }
    if (mode !== this.mode) {
      this.mode = mode;
      this.root.className = `dv-alarm-ptr ${mode} is-${alert.kind}`;
    }
    if (caption !== this.caption) {
      this.caption = caption;
      this.text.textContent = caption;
      this.textW = this.text.offsetWidth;
    }
    const t = `translate3d(${s.x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${k})`;
    if (t !== this.lastT) {
      this.lastT = t;
      this.root.style.transform = t;
    }
    const a = `rotate(${angle - 90}deg)`;
    if (a !== this.lastA) {
      this.lastA = a;
      this.arrow.style.transform = a;
    }
    // Caption: over an on-screen marker; beside an edge arrow on its inward side, kept on screen.
    let c: string;
    if (s.onScreen) c = 'translate(-50%,-31px)';
    else {
      const half = this.textW / 2 + 6;
      const room = Math.max(0, Math.min(s.x, this.width - s.x) / k - 8);
      const shift = Math.max(0, half - room) * (s.x < this.width / 2 ? 1 : -1);
      const below = y < this.height * 0.5;
      c = `translate(-50%,0) translate(${shift.toFixed(0)}px,${below ? 16 : -32}px)`;
    }
    if (c !== this.lastC) {
      this.lastC = c;
      this.text.style.transform = c;
    }
  }
}
