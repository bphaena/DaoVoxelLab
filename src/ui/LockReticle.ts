/**
 * Lock-on reticle: a ring on the locked target's chest and, above it, a small plate with the
 * target's name, health and Strain (only the gauges it has). Read from game.lockTarget each frame.
 */
import { Vector3 } from 'three';
import type { GameContext } from '../types';
import { clamp01, el, finite } from './dom';
import { NEAR_DEPTH, projectPoint } from './project';

export class LockReticle {
  private readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly hpRow: HTMLElement;
  private readonly hp: HTMLElement;
  private readonly strainRow: HTMLElement;
  private readonly strain: HTMLElement;
  private readonly v = new Vector3();
  private shown = false;
  private lastName = '';
  private lastHp = -2;
  private lastStrain = -2;
  private width = 1280;
  private height = 720;
  private k = 1;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    const root = (this.root = el('div', 'dv-lock', parent));
    const plate = el('div', 'dv-lock-plate', root);
    this.name = el('b', '', plate);
    this.hpRow = el('i', 'dv-lock-bar is-hp', plate);
    this.hp = el('u', '', this.hpRow);
    this.strainRow = el('i', 'dv-lock-bar is-strain', plate);
    this.strain = el('u', '', this.strainRow);
    el('div', 'dv-lock-ring', root);
  }

  setViewport(w: number, h: number, k: number): void {
    this.width = w;
    this.height = h;
    this.k = k;
  }

  update(): void {
    const t = this.ctx.game.lockTarget;
    let show = false;
    if (t && t.alive) {
      const camera = this.ctx.camera, v = this.v;
      this.ctx.voxel.aimView();
      camera.updateMatrixWorld();
      const p = t.position;
      const depth = projectPoint(camera, p.x, p.y, p.z, v);
      if (depth > NEAR_DEPTH && Number.isFinite(v.x + v.y) && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05) {
        show = true;
        const x = this.width * 0.5 * (1 + v.x), y = this.height * 0.5 * (1 - v.y);
        // The ring shrinks with distance but never below a readable size.
        const s = Math.max(0.55, Math.min(1.5, (t.hitRadius * 9) / (depth + 2) + 0.35)) * this.k;
        this.root.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(3)})`;
        const name = t.label ?? '';
        if (name !== this.lastName) {
          this.lastName = name;
          this.name.textContent = name;
          this.name.style.display = name ? '' : 'none';
        }
        const hp = t.hp !== undefined && t.maxHp ? Math.round(clamp01(finite(t.hp) / t.maxHp) * 100) : -1;
        if (hp !== this.lastHp) {
          this.lastHp = hp;
          this.hpRow.style.display = hp < 0 ? 'none' : '';
          this.hp.style.width = `${Math.max(0, hp)}%`;
        }
        const st = t.strain !== undefined && t.maxStrain ? Math.round(clamp01(finite(t.strain) / t.maxStrain) * 100) : -1;
        if (st !== this.lastStrain) {
          this.lastStrain = st;
          this.strainRow.style.display = st < 0 ? 'none' : '';
          this.strain.style.width = `${Math.max(0, st)}%`;
        }
      }
    }
    if (show !== this.shown) {
      this.shown = show;
      this.root.style.visibility = show ? 'visible' : 'hidden';
    }
  }
}
