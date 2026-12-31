/**
 * BuildingLabels — floating names over buildings ("Golden Wheat Bakery"), so a player in the
 * street can tell which house is which.
 *
 * The caller supplies a plain list of `{ name, min, max }` (see labelSources.ts); a second town,
 * caravan yards or anything else with a name and bounds is just more entries. Which labels
 * show and how strongly is decided by the pure rules in labelMath.ts:
 *   - hidden only when the player is closer than 6 voxels to the footprint (indoors = 0), and
 *     past the 110 -> 140 range fade; the eight nearest show;
 *   - a town's buildings are named only in the town the player is in or nearest to (`setTowns`).
 *
 * Drawing: a pool of 16 canvas-text sprites with the name plates' lettering (`drawPlateName`),
 * drawn over the world (no depth test or write, no fog) and anchored 2.5 voxels above the
 * roofline, centred on the footprint. Three screen-space courtesies keep them readable:
 *   - a label close overhead is held at the top of the view instead of leaving it;
 *   - where two labels' boxes would overlap, the nearer one stays and the other fades; the one
 *     showing keeps its place against a rival that is only just nearer, so a pair never flickers;
 *     one that slides under a HUD plate (`setKeepOut`) fades instead of being cut in half;
 *   - a label fades while its building is behind another labelled building (so a name never
 *     sits on the wrong house, and indoors no other name shows through the walls), and all of
 *     them fade while the lens is under rock or a roof (the cave), so none floats on a ceiling.
 * A canvas is redrawn only when a sprite takes on a new name; nothing is allocated per frame.
 */
import * as THREE from 'three';
import { drawPlateName } from '../combat/gfx';
import type { BuildingLabel, GameContext } from '../types';
import { LABEL_RULES, LABEL_TOP_NDC, declutter, declutterRank, footprintDistance, labelWorldHeight, nearestTown, selectLabels, sightBlocked, type TownRect } from './labelMath';
import { NEAR_DEPTH, toCameraSpace } from './project';

const POOL = 16;
const CANVAS_W = 512;
const CANVAS_H = 64;
const FONT_PX = 38;
/** Alpha approach rate per second (a full fade takes about a third of a second). */
const FADE_RATE = 7;
/** Frames between "is the lens under cover?" checks, and how far its five short rays reach. */
const COVER_EVERY = 8;
const COVER_REACH = 14;
/** Up, and up-and-out to the four sides. */
const COVER_RAYS: readonly (readonly [number, number, number])[] = [[0, 1, 0], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1]];
/** A held-down label never drops below this height above the building's floor (over the door, not on the step). */
const MIN_ABOVE_FLOOR = 4.5;
const MAX_KEEP_OUT = 4;
/** Further than this from the player (voxels, on the ground plane) the lens is a camera of its own. */
const LENS_LEASH = 24;

interface Slot {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  /** Index of the label this sprite shows, or -1 when free. */
  label: number;
  /** Width of the drawn text as a fraction of the canvas (for the overlap test). */
  textFrac: number;
}

export class BuildingLabels {
  /** Labels on / off (the B key). They fade rather than pop either way. */
  enabled = true;

  private readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  private labels: readonly BuildingLabel[] = [];
  /** Per label: target alpha from the rules, scratch rank, shown alpha, sight 0 / 1, sprite slot, kept its place in the last overlap pass, distance. */
  private target = new Float32Array(0);
  private rank = new Float32Array(0);
  private shown = new Float32Array(0);
  private sight = new Float32Array(0);
  private slotOf = new Int8Array(0);
  private held = new Uint8Array(0);
  private dist = new Float32Array(0);
  // Per slot, nearest first: screen boxes for the overlap pass (screen-height units).
  private readonly order = new Int8Array(POOL);
  private readonly boxX = new Float32Array(POOL);
  private readonly boxY = new Float32Array(POOL);
  private readonly boxHw = new Float32Array(POOL);
  private readonly boxHh = new Float32Array(POOL);
  private readonly boxOn = new Uint8Array(POOL);
  /** Per slot in the same order: was in the overlap pass at all, its rank there, and whether it held its place last frame. */
  private readonly inPass = new Uint8Array(POOL);
  private readonly passRank = new Float32Array(POOL);
  private readonly passHeld = new Uint8Array(POOL);
  private readonly depthOf = new Float32Array(POOL);
  /** HUD plates as boxes in the overlap pass's units: centre x, centre y, half width, half height. */
  private readonly keep = new Float32Array(MAX_KEEP_OUT * 4);
  private keepCount = 0;
  private readonly v = new THREE.Vector3();
  private frame = 0;
  private covered = false;
  /** Every town's bounds, indexed by the `town` a label carries (null: no such town). */
  private towns: readonly (TownRect | null)[] = [];

  constructor(private readonly ctx: GameContext) {
    this.group.name = 'building-labels';
    this.group.visible = false;
    for (let i = 0; i < POOL; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = CANVAS_W;
      canvas.height = CANVAS_H;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      // Same material recipe as the name plates: over the world, no depth-write holes, never fogged.
      const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0);
      sprite.renderOrder = 7; // just under the name plates (8): a villager's name wins over a roof's
      sprite.visible = false;
      this.group.add(sprite);
      this.slots.push({ sprite, canvas, g: canvas.getContext('2d'), texture, label: -1, textFrac: 1 });
    }
    ctx.scene.add(this.group);
  }

  /** Replace the whole list (any length; only the nearest eight ever show). */
  setLabels(list: readonly BuildingLabel[]): void {
    this.labels = list;
    const n = list.length;
    this.target = new Float32Array(n);
    this.rank = new Float32Array(n);
    this.shown = new Float32Array(n);
    this.sight = new Float32Array(n).fill(1);
    this.slotOf = new Int8Array(n).fill(-1);
    this.held = new Uint8Array(n);
    this.dist = new Float32Array(n);
    for (const s of this.slots) {
      s.label = -1;
      s.sprite.visible = false;
    }
    this.group.visible = false;
  }

  /** The bounds of each settlement, by id: a label with a `town` shows only while that town is the nearest. */
  setTowns(bounds: readonly (TownRect | null)[]): void {
    this.towns = bounds;
  }

  /**
   * HUD plates no label may slide under: up to four rectangles in CSS pixels of a `width` x `height`
   * viewport (a DOMRect fits). A label that touches one fades out until it is clear again.
   */
  setKeepOut(rects: readonly { left: number; top: number; right: number; bottom: number }[], width: number, height: number): void {
    const n = (this.keepCount = Math.min(rects.length, MAX_KEEP_OUT));
    for (let r = 0; r < n; r++) {
      const q = rects[r];
      this.keep[r * 4] = ((q.left + q.right) / 2 - width / 2) / height;
      this.keep[r * 4 + 1] = (height / 2 - (q.top + q.bottom) / 2) / height;
      this.keep[r * 4 + 2] = (q.right - q.left) / 2 / height;
      this.keep[r * 4 + 3] = (q.bottom - q.top) / 2 / height;
    }
  }

  /** Flip labels on / off; returns the new state. */
  toggle(): boolean {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  /** How many labels are on screen right now (tests / screenshots). */
  get visibleCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.label >= 0 && s.sprite.visible) n++;
    return n;
  }

  update(dt: number): void {
    const labels = this.labels, n = labels.length;
    if (!n) return;
    const ctx = this.ctx, camera = ctx.camera;
    const eye = ctx.voxel.viewPosition;
    // Distances are the player's, as long as the lens is with them. A lens that has left the
    // player (a posed camera looking at another town) measures from itself: otherwise the far
    // town shows the labels of the one the player stands in and none of its own.
    const body = ctx.player.state.position;
    const p = Math.hypot(eye.x - body.x, eye.z - body.z) > LENS_LEASH ? eye : body;
    const { target, rank, shown, sight, slotOf, held, dist } = this;

    // 1. The rules: who is in play, and how strongly.
    if (this.enabled) selectLabels(labels, p.x, p.z, target, rank, LABEL_RULES, nearestTown(this.towns, p.x, p.z));
    else target.fill(0);

    let alive = false;
    for (let i = 0; i < n; i++) if (target[i] > 0 || shown[i] > 0) alive = true;
    if (!alive) {
      if (this.group.visible) this.group.visible = false;
      return;
    }
    if (!this.group.visible) this.group.visible = true;

    ctx.voxel.aimView();
    camera.updateMatrixWorld();
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const aspect = camera.aspect;
    const v = this.v;
    const k = 1 - Math.exp(-dt * FADE_RATE);
    if (this.frame++ % COVER_EVERY === 0) this.covered = this.underCover(eye);

    // 2. Sight + sprite slots.
    for (let i = 0; i < n; i++) {
      if (target[i] <= 0 && shown[i] <= 0) continue;
      const b = labels[i];
      dist[i] = footprintDistance(b, p.x, p.z);
      sight[i] = this.covered || sightBlocked(labels, i, eye.x, eye.y, eye.z) ? 0 : 1;
      if (slotOf[i] < 0 && target[i] > 0) this.claim(i);
    }

    // 3. Screen boxes, nearest label first.
    let m = 0;
    for (let s = 0; s < POOL; s++) if (this.slots[s].label >= 0) this.order[m++] = s;
    for (let a = 1; a < m; a++) {
      const s = this.order[a], d = dist[this.slots[s].label];
      let j = a - 1;
      while (j >= 0 && dist[this.slots[this.order[j]].label] > d) {
        this.order[j + 1] = this.order[j];
        j--;
      }
      this.order[j + 1] = s;
    }
    for (let a = 0; a < m; a++) {
      const slot = this.slots[this.order[a]], i = slot.label, b = labels[i];
      const cx = (b.min.x + b.max.x + 1) / 2, cz = (b.min.z + b.max.z + 1) / 2;
      const top = b.max.y + 1 + LABEL_RULES.lift;
      const depth = toCameraSpace(camera, cx, top, cz, v);
      this.depthOf[a] = depth;
      this.boxOn[a] = 0;
      this.inPass[a] = 0;
      if (depth <= NEAR_DEPTH) continue;
      const hNdc = labelWorldHeight(depth, tan) / (depth * tan); // label height in NDC (screen = 2)
      const ndcX = v.x / (depth * tan * aspect);
      let ndcY = v.y / (depth * tan);
      // Close overhead: hold the label's top edge inside the view, but never below the door.
      if (ndcY + hNdc > LABEL_TOP_NDC && Math.abs(ndcX) < 1.15) {
        const floorDepth = toCameraSpace(camera, cx, b.min.y + MIN_ABOVE_FLOOR, cz, v);
        const lowY = floorDepth > NEAR_DEPTH ? v.y / (floorDepth * tan) : ndcY;
        ndcY = Math.min(ndcY, Math.max(LABEL_TOP_NDC - hNdc, lowY));
      }
      this.boxX[a] = (ndcX * aspect) / 2;
      this.boxY[a] = (ndcY + hNdc / 2) / 2;
      this.boxHh[a] = hNdc / 4;
      this.boxHw[a] = (hNdc / 4) * (CANVAS_W / CANVAS_H) * slot.textFrac;
      // Only labels that are in play AND in view take part in the overlap pass (one a HUD plate hides is in nobody's way).
      this.boxOn[a] = this.inPass[a] = target[i] > 0 && sight[i] > 0 && Math.abs(ndcX) < 1.4 && ndcY < 1.2 && ndcY > -1.2 && !this.underPlate(a) ? 1 : 0;
      this.passHeld[a] = this.inPass[a] && held[i] ? 1 : 0;
      this.passRank[a] = declutterRank(dist[i], this.passHeld[a] === 1);
    }
    declutter(m, this.boxX, this.boxY, this.boxHw, this.boxHh, this.boxOn, this.passRank, this.passHeld);

    // 4. Fade, place and size each sprite.
    for (let a = 0; a < m; a++) {
      const slot = this.slots[this.order[a]], i = slot.label, sprite = slot.sprite;
      const depth = this.depthOf[a];
      const inView = depth > NEAR_DEPTH;
      // Lost the overlap pass: a nearer label holds this patch of screen, so this one fades.
      const crowded = this.inPass[a] === 1 && this.boxOn[a] === 0;
      held[i] = this.inPass[a] === 1 && this.boxOn[a] === 1 ? 1 : 0;
      const want = crowded || this.underPlate(a) ? 0 : target[i] * sight[i];
      shown[i] = Math.abs(want - shown[i]) < 0.01 ? want : shown[i] + (want - shown[i]) * k;
      if (shown[i] <= 0 && target[i] <= 0) {
        // Faded right out and no longer wanted: hand the sprite back.
        sprite.visible = false;
        slot.label = -1;
        slotOf[i] = -1;
        held[i] = 0;
        continue;
      }
      if (!inView || shown[i] <= 0.01) {
        sprite.visible = false;
        continue;
      }
      const h = labelWorldHeight(depth, tan);
      // Back from screen space to the world, in the label's own depth plane.
      const bottomNdcY = this.boxY[a] * 2 - h / (depth * tan) / 2;
      v.set(this.boxX[a] * 2 * depth * tan, bottomNdcY * depth * tan, -depth).applyMatrix4(camera.matrixWorld);
      sprite.position.copy(v);
      sprite.scale.set((h * CANVAS_W) / CANVAS_H, h, 1);
      sprite.material.opacity = shown[i];
      sprite.visible = true;
    }
  }

  /** Does the screen box of the label in ordered slot `a` touch a HUD plate? */
  private underPlate(a: number): boolean {
    const keep = this.keep;
    for (let r = 0; r < this.keepCount; r++) {
      if (
        Math.abs(this.boxX[a] - keep[r * 4]) < this.boxHw[a] + keep[r * 4 + 2] &&
        Math.abs(this.boxY[a] - keep[r * 4 + 1]) < this.boxHh[a] + keep[r * 4 + 3]
      ) return true;
    }
    return false;
  }

  /** Give label `i` a free sprite and letter it. */
  private claim(i: number): void {
    for (let s = 0; s < POOL; s++) {
      const slot = this.slots[s];
      if (slot.label >= 0) continue;
      slot.label = i;
      this.slotOf[i] = s;
      this.shown[i] = 0;
      this.held[i] = 0;
      const g = slot.g;
      if (g) {
        g.clearRect(0, 0, CANVAS_W, CANVAS_H);
        drawPlateName(g, this.labels[i].name, CANVAS_W, CANVAS_H / 2, FONT_PX);
        slot.textFrac = Math.min(1, (g.measureText(this.labels[i].name).width + FONT_PX * 0.5) / CANVAS_W);
        slot.texture.needsUpdate = true;
      }
      return;
    }
  }

  /**
   * Is the lens under rock or a roof? Five short rays: straight up and up-and-out to the four
   * sides. Under cover means the sky is shut out overhead and nearly all round (a cave, a hall);
   * one tree, a gate arch or the eaves of a wall beside the lens leave most of them open.
   */
  private underCover(eye: THREE.Vector3): boolean {
    const world = this.ctx.world;
    let up = false, sides = 0;
    for (let r = 0; r < COVER_RAYS.length; r++) {
      const d = COVER_RAYS[r];
      const hit = world.raycast(eye.x, eye.y, eye.z, d[0], d[1], d[2], COVER_REACH) !== null;
      if (r === 0) up = hit;
      else if (hit) sides++;
    }
    return up && sides >= 3;
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const s of this.slots) {
      s.texture.dispose();
      s.sprite.material.dispose();
    }
  }
}
