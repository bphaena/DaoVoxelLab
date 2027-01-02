/**
 * The three wooden dummies along the north wall of the Yin-Yang court (plan §7.8).
 *
 * Each is the compound's own `training_dummy` prop (tags `dojo_dummy_0..2`) wrapped as a
 * `CombatTarget` that cannot die and shows what it was hit for. The outer two are plain practice
 * targets (the outer disciples drill at them). The centre one, `dojo_dummy_1`, is the player's:
 * it carries a plate that reads the last technique's total damage and Strain, and on `E` it
 * starts showing an art on a three-second loop (nothing, or each of the four intents in turn).
 * Its art deals no damage: it is there to be answered, and it is a real art (`openArt` /
 * `cancelArt`), so the right technique shows a real Counter Clash.
 */
import * as THREE from 'three';
import { ArtWindow, type OpenArt } from '../../combat/counterMath';
import { clearTelegraph, telegraph } from '../../combat/gfx';
import type { CombatTarget, DamageInfo, GameContext, MountainDojoLandmark } from '../../types';
import type { MartialIntent } from '../../sim/techniques';
import type { FieldProp } from '../../voxel/props/field';
import { getProp } from '../../voxel/props/catalog';
import { propBounds, propToWorld } from '../../voxel/props/placement';
import { DummyTally, SHOW_FOR, ShowLoop } from './dummyModel';

const REACH = 2.8;
const PLATE_W = 512, PLATE_H = 112;

/** A two-line billboard: redrawn only when its text changes. */
class Plate {
  readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: THREE.CanvasTexture;
  private last = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = PLATE_W;
    this.canvas.height = PLATE_H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.sprite.center.set(0.5, 0);
    this.sprite.scale.set(3.4, 3.4 * (PLATE_H / PLATE_W), 1);
    this.sprite.renderOrder = 8;
  }

  set(top: string, bottom: string, accent: string): void {
    const key = `${top}|${bottom}|${accent}`;
    if (key === this.last) return;
    this.last = key;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, PLATE_W, PLATE_H);
    g.fillStyle = 'rgba(12,10,8,0.82)';
    g.fillRect(0, 0, PLATE_W, PLATE_H);
    g.fillStyle = accent;
    g.fillRect(0, 0, PLATE_W, 5);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 34px system-ui, sans-serif';
    g.fillStyle = accent;
    g.fillText(top, PLATE_W / 2, 40, PLATE_W - 24);
    g.font = '600 26px system-ui, sans-serif';
    g.fillStyle = '#f5f0e4';
    g.fillText(bottom, PLATE_W / 2, 82, PLATE_W - 24);
    this.texture.needsUpdate = true;
  }

  view(distance: number): void {
    const fade = Math.max(0, Math.min(1, (34 - distance) / 8));
    this.sprite.material.opacity = fade;
    this.sprite.visible = fade > 0.01;
  }

  dispose(): void {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}

export class SparDummy implements CombatTarget {
  readonly position = new THREE.Vector3();
  hitRadius = 0.6;
  readonly label: string;
  readonly maxHp = 100;
  readonly hp = 100;
  readonly tally = new DummyTally();
  /** The centre dummy's loop (null on the plain ones). */
  readonly show: ShowLoop | null;
  private readonly plate: Plate | null;
  private readonly top: number;
  private readonly at = new THREE.Vector3();
  private registered = false;
  private readonly glyph = new THREE.Vector3();
  /** The art the centre dummy is showing, open to a Counter Clash like any fighter's. */
  private readonly art = new ArtWindow();
  /** Counter Clashes landed on it (for the audit). */
  clashes = 0;
  readonly openArt?: () => OpenArt | null;
  readonly cancelArt?: (staggerSec: number) => void;

  constructor(private readonly ctx: GameContext, readonly prop: FieldProp, readonly index: number, private readonly spot: { x: number; y: number; z: number }) {
    const def = getProp(prop.propId), b = propBounds(def, prop);
    // The post's chest height (prop cells), over the middle of the cells the post stands in. Those
    // cells stop a shot as a wall does, so the hit sphere reaches a little past them on every
    // side: a bolt or a lance meets the dummy before it meets the cells.
    const chest = propToWorld(def, prop, 3.5, 5.5, 2.5);
    const cx = Math.floor(chest.x), cz = Math.floor(chest.z);
    let x0 = cx, x1 = cx + 1, z0 = cz, z1 = cz + 1;
    for (const c of prop.cells) {
      // The post's own column and the cells that touch it (the arms' posts stand apart).
      if (Math.abs(c.x - cx) > 1 || Math.abs(c.z - cz) > 1) continue;
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x + 1);
      z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z + 1);
    }
    this.position.set((x0 + x1) / 2, chest.y, (z0 + z1) / 2);
    this.hitRadius = Math.max(x1 - x0, z1 - z0) / 2 + 0.15;
    // The glyph hangs in front of the post's chest, clear of the plate over its head.
    this.glyph.set(this.position.x, chest.y + 0.1, z1 + 0.35);
    this.top = b.max.y;
    const centre = index === 1;
    this.label = centre ? 'Sparring Dummy' : 'Training Dummy';
    this.show = centre ? new ShowLoop() : null;
    this.plate = centre ? new Plate() : null;
    if (this.plate) this.plate.sprite.position.set(this.position.x, this.top + 0.35, this.position.z);
    if (this.show) {
      // Only the centre dummy telegraphs, so only it can be Counter-Clashed.
      this.openArt = () => (this.alive ? this.art.read() : null);
      this.cancelArt = () => {
        this.art.abort();
        this.show?.cancel();
        this.clashes++;
        clearTelegraph(this);
      };
    }
  }

  /** Standing: a shattered dummy is not there until it is hammered back. */
  get alive(): boolean {
    return this.registered && !this.prop.shattered && !this.prop.away;
  }

  get intent(): MartialIntent | null {
    return this.show?.intent ?? null;
  }

  setPresent(on: boolean): void {
    if (on === this.registered) return;
    this.registered = on;
    if (on) {
      this.ctx.combat.registerTarget(this);
      if (this.plate) this.ctx.scene.add(this.plate.sprite);
    } else {
      this.ctx.combat.unregisterTarget(this);
      if (this.plate) this.ctx.scene.remove(this.plate.sprite);
      this.tally.clear();
    }
  }

  /** It cannot die: the blow is counted and shown. */
  takeDamage(amount: number, info?: DamageInfo): void {
    if (amount <= 0) return;
    this.tally.add(amount, info?.strain ?? amount * 0.5);
    this.ctx.hud?.spawnDamageNumber(this.at.copy(this.position).setY(this.top + 0.1), amount, { crit: info?.crit });
    this.ctx.voxel.fx.flash(this.position, 0xfff0c4, 0.5, 0.1);
  }

  inReach(): boolean {
    const p = this.ctx.player.state.position, s = this.spot;
    return !!this.show && this.alive && Math.hypot(p.x - (s.x + 0.5), p.z - (s.z + 0.5)) < REACH && Math.abs(p.y - s.y) < 2.5;
  }

  prompt(): { key: string; text: string; detail?: string } {
    return { key: 'E', text: 'Change what the dummy shows', detail: `Showing: ${this.show?.label() ?? 'Nothing'} · every 3 s, and it never strikes` };
  }

  /** [E]: the next art. */
  cycle(): void {
    if (!this.show) return;
    this.show.cycle();
    this.ctx.audio.play('ui', 0.6, 1.15);
    this.ctx.hud?.toast(`THE DUMMY SHOWS · ${this.show.label().toUpperCase()}`, '#ffd76a');
  }

  update(dt: number): void {
    if (!this.registered) return;
    this.tally.step(dt);
    const show = this.show;
    if (show && this.alive) {
      const ev = show.step(dt);
      if (ev === 'open') this.tell(show.intent!);
      else if (ev === 'release') this.release(show.intent!);
      this.art.track(show.showing ? show.intent : null, dt);
    } else this.art.abort();
    if (this.plate) {
      const showing = show?.intent ?? null;
      this.plate.sprite.visible = this.alive;
      if (this.alive) {
        this.plate.set(showing ? `Shows: ${show!.label()}` : 'Sparring Dummy', this.tally.text(), show?.showing ? '#ff5a4a' : '#ffd36b');
        this.plate.view(this.ctx.player.state.position.distanceTo(this.position));
      }
    }
  }

  /** The art's wind-up: the same cue a fighter gives (pale at the hand, or the crimson ring of a heavy). */
  private tell(intent: MartialIntent): void {
    const p = this.position;
    if (intent === 'heavy_smash') telegraph(this.ctx, this.at.set(p.x, this.spot.y + 0.15, p.z + 0.4), 'heavy', { radius: 2.6, duration: SHOW_FOR, intent, by: this, glyphAt: this.glyph });
    else telegraph(this.ctx, this.at.set(p.x, p.y + 0.35, p.z + 0.55), 'normal', { duration: SHOW_FOR, intent, by: this, glyphAt: this.glyph });
  }

  /**
   * The art is let go. It never hurts; but a guard that is up when it would have landed is met
   * by it, so a brace that answers the art can be practised here too (a plain shield blocks it
   * as it would any blow, for no damage and no Strain).
   */
  private release(intent: MartialIntent): void {
    const state = this.ctx.player.state, p = this.position;
    if (!state.shieldActive || Math.hypot(state.position.x - p.x, state.position.z - p.z) > REACH + 1.5) return;
    this.ctx.combat.strikePlayer(0, this.at.set(p.x, p.y, p.z), { intent, weight: 'light', strain: 0 });
  }

  reset(): void {
    this.tally.clear();
    this.art.abort();
    this.clashes = 0;
    if (this.show) {
      this.show.index = 0;
      this.show.t = 0;
      this.show.showing = false;
    }
  }

  dispose(): void {
    this.setPresent(false);
    this.plate?.dispose();
  }
}

/** The three dummies of the court, in tag order; fewer when a prop is missing. */
export function sparDummies(ctx: GameContext, lm: MountainDojoLandmark): SparDummy[] {
  const out: SparDummy[] = [];
  for (let i = 0; i < 3; i++) {
    const prop = ctx.voxel.realm.props.byTag(`dojo_dummy_${i}`)[0];
    if (prop) out.push(new SparDummy(ctx, prop, i, lm.anchors.dummySpots[i]));
  }
  return out;
}
