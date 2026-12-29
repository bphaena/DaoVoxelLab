/**
 * Floating damage numbers: a fixed pool of DOM nodes projected from world space every frame.
 * Only active numbers touch the DOM (one transform + one opacity write each).
 */
import { Vector3 } from 'three';
import type { GameContext } from '../types';
import { el, finite } from './dom';

const POOL = 40;
const LIFE = 0.8;
const LIFE_CRIT = 1.0;

interface Num {
  node: HTMLElement;
  active: boolean;
  age: number;
  life: number;
  pos: Vector3;
  driftX: number;
  crit: boolean;
  visible: boolean;
  order: number;
}

export class DamageNumbers {
  private readonly pool: Num[] = [];
  private readonly scratch = new Vector3();
  private activeCount = 0;
  private counter = 0;
  private width = 1280;
  private height = 720;
  private scale = 1;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    const layer = el('div', 'dv-dmg-layer', parent);
    for (let i = 0; i < POOL; i++) {
      this.pool.push({
        node: el('div', 'dv-dmg', layer),
        active: false,
        age: 0,
        life: LIFE,
        pos: new Vector3(),
        driftX: 0,
        crit: false,
        visible: false,
        order: 0,
      });
    }
  }

  /** Viewport size in CSS px + HUD scale (called on resize, so update() never reads layout). */
  setViewport(width: number, height: number, scale: number): void {
    this.width = width;
    this.height = height;
    this.scale = scale;
  }

  spawn(position: Vector3, amount: number, opts?: { crit?: boolean; color?: string }): void {
    if (!position || !Number.isFinite(position.x + position.y + position.z)) return;
    // Free slot, else recycle the oldest.
    let slot: Num | null = null;
    for (const n of this.pool) {
      if (!n.active) {
        slot = n;
        break;
      }
      if (!slot || n.order < slot.order) slot = n;
    }
    if (!slot) return;
    if (!slot.active) this.activeCount++;

    const crit = !!opts?.crit;
    slot.active = true;
    slot.age = 0;
    slot.life = crit ? LIFE_CRIT : LIFE;
    slot.pos.copy(position);
    slot.driftX = (Math.random() * 2 - 1) * 26;
    slot.order = ++this.counter;
    slot.node.textContent = String(Math.max(0, Math.round(Math.abs(finite(amount)))));
    slot.node.style.color = opts?.color ?? '';
    if (crit !== slot.crit) {
      slot.crit = crit;
      slot.node.classList.toggle('is-crit', crit);
    }
  }

  update(dt: number): void {
    if (this.activeCount === 0) return;
    const camera = this.ctx.camera;
    camera.updateMatrixWorld(); // also refreshes matrixWorldInverse (player moved the camera this frame)
    const v = this.scratch;
    const halfW = this.width * 0.5;
    const halfH = this.height * 0.5;

    for (const n of this.pool) {
      if (!n.active) continue;
      n.age += dt;
      if (n.age >= n.life) {
        n.active = false;
        this.activeCount--;
        this.setVisible(n, false);
        continue;
      }

      v.copy(n.pos).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v.z;
      if (!(depth > 0.15)) {
        this.setVisible(n, false); // behind the camera
        continue;
      }
      v.applyMatrix4(camera.projectionMatrix);
      if (!Number.isFinite(v.x + v.y) || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3) {
        this.setVisible(n, false);
        continue;
      }

      const t = n.age / n.life;
      const rise = 1 - (1 - t) * (1 - t); // ease-out drift
      const pop = t < 0.1 ? 0.55 + (t / 0.1) * 0.8 : t < 0.26 ? 1.35 - ((t - 0.1) / 0.16) * 0.35 : 1;
      const distScale = Math.max(0.72, Math.min(1.15, 14 / (depth + 6) + 0.45));
      const k = this.scale;
      const x = halfW + v.x * halfW + n.driftX * rise * k;
      const y = halfH - v.y * halfH - (18 + 46 * rise) * k;
      const s = pop * distScale * (n.crit ? 1 + 0.12 * Math.max(0, 1 - t * 4) : 1);

      n.node.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-50%) scale(${s.toFixed(3)})`;
      n.node.style.opacity = t > 0.62 ? ((1 - t) / 0.38).toFixed(2) : '1';
      this.setVisible(n, true);
    }
  }

  private setVisible(n: Num, visible: boolean): void {
    if (n.visible === visible) return;
    n.visible = visible;
    n.node.style.visibility = visible ? 'visible' : 'hidden';
  }
}
