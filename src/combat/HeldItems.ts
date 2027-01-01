/**
 * HeldItems — small boxy tool meshes with emissive accents for the active hotbar slot,
 * parented to the player avatar root (contract in types.ts: the root's only rotation is
 * body yaw and the avatar faces local -Z; held weapon sits near local (0.38, 1.05, -0.35)).
 *
 * Slots: 0 the weapon in hand (nothing for fists) · 1 grapple bracer · 2 flying sword (talisman
 * glow; hidden while the sword is under your feet) · 3 the Qi launcher · 4 repair hammer.
 * Slots 0 and 3 show the model of whatever is equipped (`setHand`, `setLauncher`).
 */
import * as THREE from 'three';
import type { GameContext } from '../types';
import { QI_CYAN, QI_GOLD, glowMaterial, makeGlowSprite } from './gfx';
import { heldModel } from './weapons/models';
import type { HeldModel } from '../packs/weaponDoorPack';

export type SwingStyle = 'slash' | 'hammer' | 'recoil' | 'thrust' | 'punch' | 'kick' | 'heavy';
const SLOT_HAND = 0, SLOT_LAUNCHER = 3;

const HOLD = new THREE.Vector3(0.38, 1.05, -0.35);

function box(
  parent: THREE.Object3D,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

export class HeldItems {
  private readonly root = new THREE.Group();
  private readonly items: (THREE.Group | null)[] = [];
  /** What slots 0 and 3 hold: the item key and its model. */
  private readonly keys: (string | null)[] = [null, null, null, null, null];
  private readonly models: (HeldModel | null)[] = [null, null, null, null, null];
  private readonly world = new THREE.Vector3();
  private shown = -1;
  /** 1 -> 0 swing animation timer and its style. */
  private swingT = 0;
  private swingDur = 0.2;
  private swingSide = 1;
  private swingKind: SwingStyle = 'slash';

  constructor(private readonly ctx: GameContext) {
    this.root.position.copy(HOLD);
    ctx.player.object.add(this.root);

    const dark = new THREE.MeshLambertMaterial({ color: 0x241c1c, emissive: 0x241c1c, emissiveIntensity: 0.1 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4226, emissive: 0x6b4226, emissiveIntensity: 0.1 });
    const steel = new THREE.MeshLambertMaterial({ color: 0xbfd6d8, emissive: 0x6fd8cc, emissiveIntensity: 0.5 });
    const gold = new THREE.MeshLambertMaterial({ color: 0xe9b548, emissive: 0xe9b548, emissiveIntensity: 0.4 });
    const cyanGlow = glowMaterial(QI_CYAN, 1.32);
    const goldGlow = glowMaterial(QI_GOLD, 1.32);

    // --- 0: the weapon in hand (set by `setHand`).
    this.items.push(null);

    // --- 1: grapple bracer — chunky forearm guard with a glowing hook emitter.
    const bracer = new THREE.Group();
    box(bracer, dark, 0.22, 0.2, 0.42, 0, 0, -0.05);
    box(bracer, gold, 0.24, 0.06, 0.08, 0, 0.1, -0.2);
    box(bracer, gold, 0.24, 0.06, 0.08, 0, 0.1, 0.08);
    box(bracer, cyanGlow, 0.1, 0.1, 0.12, 0, 0.04, -0.3).castShadow = false;
    box(bracer, steel, 0.04, 0.04, 0.2, 0.07, 0.04, -0.4);
    box(bracer, steel, 0.04, 0.04, 0.2, -0.07, 0.04, -0.4);
    const bracerGlow = makeGlowSprite(QI_CYAN, 0.6, 0.7);
    bracerGlow.position.set(0, 0.04, -0.34);
    bracer.add(bracerGlow);
    this.items.push(bracer);

    // --- 2: flying sword talisman — a small hovering glow while the blade is not yet summoned.
    const talisman = new THREE.Group();
    box(talisman, gold, 0.16, 0.24, 0.02, 0, 0.1, -0.1);
    box(talisman, cyanGlow, 0.08, 0.14, 0.03, 0, 0.1, -0.1).castShadow = false;
    const talGlow = makeGlowSprite(QI_CYAN, 0.9, 0.6);
    talGlow.position.set(0, 0.1, -0.1);
    talisman.add(talGlow);
    this.items.push(talisman);

    // --- 3: the Qi launcher (set by `setLauncher`).
    this.items.push(null);

    // --- 4: repair hammer — chunky head with glowing gold faces.
    const hammer = new THREE.Group();
    box(hammer, wood, 0.08, 0.95, 0.08, 0, 0.3, 0);
    box(hammer, dark, 0.3, 0.3, 0.52, 0, 0.78, 0);
    box(hammer, gold, 0.33, 0.33, 0.08, 0, 0.78, -0.2);
    box(hammer, gold, 0.33, 0.33, 0.08, 0, 0.78, 0.2);
    box(hammer, goldGlow, 0.24, 0.24, 0.04, 0, 0.78, -0.275).castShadow = false;
    box(hammer, goldGlow, 0.24, 0.24, 0.04, 0, 0.78, 0.275).castShadow = false;
    const hammerGlow = makeGlowSprite(QI_GOLD, 1.1, 0.6);
    hammerGlow.position.set(0, 0.78, -0.3);
    hammer.add(hammerGlow);
    hammer.rotation.x = -0.35;
    this.items.push(hammer);

    for (const it of this.items) {
      if (!it) continue;
      it.visible = false;
      it.userData.baseRotX = it.rotation.x;
      this.root.add(it);
    }
  }

  /** The weapon slot 1 shows: an item key such as 'dao:iron', or null for fists. */
  setHand(key: string | null): void {
    this.setModel(SLOT_HAND, key);
  }

  /** The launcher slot 4 shows, or null with none equipped. */
  setLauncher(key: string | null): void {
    this.setModel(SLOT_LAUNCHER, key);
  }

  private setModel(slot: number, key: string | null): void {
    if (this.keys[slot] === key) return;
    this.keys[slot] = key;
    const old = this.items[slot];
    if (old) old.visible = false;
    const model = heldModel(key);
    this.models[slot] = model;
    const group = model?.group ?? null;
    if (group) {
      if (group.parent !== this.root) {
        group.userData.baseRotX = group.rotation.x;
        this.root.add(group);
      }
      group.visible = this.shown === slot;
    }
    this.items[slot] = group;
  }

  /** World position of the launcher's muzzle, or null when it has no model. */
  muzzle(out: THREE.Vector3): THREE.Vector3 | null {
    const m = this.models[SLOT_LAUNCHER]?.muzzle;
    if (!m || this.shown !== SLOT_LAUNCHER) return null;
    return m.getWorldPosition(out);
  }

  /** World position of the blade's tip, or null (fists, or a model without one). */
  tip(out: THREE.Vector3): THREE.Vector3 | null {
    const t = this.models[SLOT_HAND]?.tip;
    if (!t || this.shown !== SLOT_HAND) return null;
    return t.getWorldPosition(out);
  }

  /** Kick off a swing / recoil animation on the visible item. */
  swing(kind: SwingStyle, side = 1, duration = 0.2): void {
    this.swingKind = kind;
    this.swingSide = side;
    this.swingDur = Math.max(0.05, duration);
    this.swingT = 1;
  }

  update(dt: number): void {
    const game = this.ctx.game;
    const state = this.ctx.player.state;
    let want = game.activeSlot;
    // The flying-sword slot shows nothing while you are actually riding the blade.
    if (want === 2 && state.flying) want = -1;
    if (state.hp <= 0) want = -1;
    if (want !== this.shown) {
      const was = this.shown >= 0 ? this.items[this.shown] : null;
      if (was) was.visible = false;
      this.shown = want;
      this.swingT = 0;
    }
    if (this.shown < 0) return;
    const item = this.items[this.shown];
    // (Fists, or no launcher: the slot shows an empty hand.)
    if (!item) return;
    item.visible = true;
    this.models[this.shown]?.update(game.time);
    const base = item.userData.baseRotX as number;

    this.swingT = Math.max(0, this.swingT - dt / this.swingDur);
    const k = this.swingT; // 1 at swing start -> 0 at rest
    const arc = Math.sin((1 - k) * Math.PI); // 0 -> 1 -> 0
    const t = game.time;
    // Idle: a gentle breathing bob so the tool never looks glued on.
    item.position.set(0, Math.sin(t * 2.2) * 0.012, 0);
    item.rotation.set(base, 0, 0);
    if (k > 0) {
      if (this.swingKind === 'slash') {
        item.rotation.y = this.swingSide * (1.3 - 2.6 * (1 - k));
        item.rotation.x = base - 0.5 * arc;
        item.position.z = -0.25 * arc;
      } else if (this.swingKind === 'hammer') {
        // Raise, then slam forward.
        item.rotation.x = base + 0.9 * k - 1.5 * arc;
        item.position.z = -0.2 * arc;
        item.position.y += 0.1 * arc;
      } else if (this.swingKind === 'thrust') {
        // Level the point and drive it forward.
        item.rotation.x = base * (1 - arc);
        item.position.z = -0.6 * arc;
        item.rotation.y = this.swingSide * 0.12 * arc;
      } else if (this.swingKind === 'heavy') {
        // Hauled up over the shoulder, then brought down through the target.
        item.rotation.x = base + 1.0 * k - 1.9 * arc;
        item.rotation.y = this.swingSide * 0.35 * k;
        item.position.z = -0.3 * arc;
        item.position.y += 0.14 * arc;
      } else if (this.swingKind === 'punch' || this.swingKind === 'kick') {
        // The body does the work: the weapon is drawn back out of the way.
        item.position.z = 0.12 * arc;
        item.rotation.x = base + 0.3 * arc;
      } else {
        item.position.z = 0.16 * k;
        item.rotation.x = base + 0.22 * k;
      }
    }
    if (this.shown === 2) {
      item.rotation.y = t * 1.5;
      item.position.y = 0.12 + Math.sin(t * 3) * 0.05;
    }
  }
}
