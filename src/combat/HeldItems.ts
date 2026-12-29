/**
 * HeldItems — small boxy tool meshes with emissive accents for the active hotbar slot,
 * parented to the player avatar root (contract in types.ts: the root's only rotation is
 * body yaw and the avatar faces local -Z; held weapon sits near local (0.38, 1.05, -0.35)).
 *
 * Slots: 0 sword · 1 grapple bracer · 2 flying sword (talisman glow; hidden while the sword
 * is under your feet) · 3 qi rocket tube · 4 repair hammer.
 */
import * as THREE from 'three';
import type { GameContext } from '../types';
import { QI_CYAN, QI_GOLD, glowMaterial, makeGlowSprite } from './gfx';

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
  private readonly items: THREE.Group[] = [];
  private shown = -1;
  /** 1 -> 0 swing animation timer and its style. */
  private swingT = 0;
  private swingDur = 0.2;
  private swingSide = 1;
  private swingKind: 'slash' | 'hammer' | 'recoil' = 'slash';

  constructor(private readonly ctx: GameContext) {
    this.root.position.copy(HOLD);
    ctx.player.object.add(this.root);

    const dark = new THREE.MeshLambertMaterial({ color: 0x241c1c, emissive: 0x241c1c, emissiveIntensity: 0.1 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4226, emissive: 0x6b4226, emissiveIntensity: 0.1 });
    const steel = new THREE.MeshLambertMaterial({ color: 0xbfd6d8, emissive: 0x6fd8cc, emissiveIntensity: 0.5 });
    const gold = new THREE.MeshLambertMaterial({ color: 0xe9b548, emissive: 0xe9b548, emissiveIntensity: 0.4 });
    const cyanGlow = glowMaterial(QI_CYAN, 1.32);
    const goldGlow = glowMaterial(QI_GOLD, 1.32);

    // --- 0: jian sword — blade points forward-up out of the hand.
    const sword = new THREE.Group();
    box(sword, wood, 0.07, 0.07, 0.26, 0, 0, 0.1);
    box(sword, gold, 0.26, 0.07, 0.06, 0, 0, -0.05);
    box(sword, steel, 0.1, 0.025, 1.05, 0, 0, -0.6);
    box(sword, cyanGlow, 0.04, 0.05, 1.02, 0, 0, -0.6).castShadow = false;
    box(sword, gold, 0.09, 0.09, 0.07, 0, 0, 0.26);
    sword.rotation.x = 0.5;
    this.items.push(sword);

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

    // --- 3: qi rocket tube.
    const tube = new THREE.Group();
    box(tube, dark, 0.24, 0.24, 0.95, 0, 0.08, -0.2);
    box(tube, gold, 0.27, 0.27, 0.08, 0, 0.08, -0.62);
    box(tube, gold, 0.27, 0.27, 0.08, 0, 0.08, 0.12);
    box(tube, wood, 0.08, 0.2, 0.1, 0, -0.1, -0.05);
    box(tube, cyanGlow, 0.16, 0.16, 0.05, 0, 0.08, -0.69).castShadow = false;
    box(tube, cyanGlow, 0.04, 0.04, 0.5, 0, 0.215, -0.2).castShadow = false;
    const tubeGlow = makeGlowSprite(QI_CYAN, 0.8, 0.7);
    tubeGlow.position.set(0, 0.08, -0.74);
    tube.add(tubeGlow);
    this.items.push(tube);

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
      it.visible = false;
      it.userData.baseRotX = it.rotation.x;
      this.root.add(it);
    }
  }

  /** Kick off a swing / recoil animation on the visible item. */
  swing(kind: 'slash' | 'hammer' | 'recoil', side = 1, duration = 0.2): void {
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
      if (this.shown >= 0) this.items[this.shown].visible = false;
      if (want >= 0 && this.items[want]) this.items[want].visible = true;
      this.shown = want;
      this.swingT = 0;
    }
    if (this.shown < 0) return;
    const item = this.items[this.shown];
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
