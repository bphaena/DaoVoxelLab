/**
 * HeldItems — what the player's hands hold for the active hotbar slot, riding the avatar's grip
 * sockets (`ctx.player.rig`): the arms carry it, and a swing is a martial move thrown by the whole
 * body (`src/combat/anim`), not a turn of the item.
 *
 * Slots: 0 the weapon in hand (nothing for fists; a pair is one item per hand) · 1 grapple bracer ·
 * 2 flying sword (talisman glow; hidden while the sword is under your feet) · 3 the Qi launcher ·
 * 4 repair hammer. Slots 0 and 3 show the model of whatever is equipped (`setHand`, `setLauncher`).
 */
import * as THREE from 'three';
import type { GameContext, PlayerRigSeam } from '../types';
import { QI_CYAN, QI_GOLD, glowMaterial, makeGlowSprite } from './gfx';
import { heldModel } from './weapons/models';
import { parseWeapon } from './weapons/classes';
import { carryOf, toolCarry, type Carry, type Move } from './anim';
import type { HeldModel } from '../packs/weaponDoorPack';

const SLOT_HAND = 0, SLOT_BRACER = 1, SLOT_TALISMAN = 2, SLOT_LAUNCHER = 3, SLOT_HAMMER = 4;

/** Where the hands are on a player without a body to pose (the old fixed hold). */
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
  private readonly rig: PlayerRigSeam | null;
  /** The right and the left grip socket. */
  private readonly right: THREE.Object3D;
  private readonly left: THREE.Object3D;
  private readonly items: (THREE.Object3D | null)[] = [];
  /** The left-hand item of a pair, by slot. */
  private readonly lefts: (THREE.Object3D | null)[] = [null, null, null, null, null];
  /** What slots 0 and 3 hold: the item key and its model. */
  private readonly keys: (string | null)[] = [null, null, null, null, null];
  private readonly models: (HeldModel | null)[] = [null, null, null, null, null];
  private shown = -1;

  constructor(private readonly ctx: GameContext) {
    this.rig = ctx.player.rig ?? null;
    if (this.rig) {
      this.right = this.rig.gripR;
      this.left = this.rig.gripL;
    } else {
      this.right = new THREE.Group();
      this.right.position.copy(HOLD);
      this.left = new THREE.Group();
      this.left.position.set(-HOLD.x, HOLD.y, HOLD.z);
      ctx.player.object.add(this.right, this.left);
    }

    const dark = new THREE.MeshLambertMaterial({ color: 0x241c1c, emissive: 0x241c1c, emissiveIntensity: 0.1 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4226, emissive: 0x6b4226, emissiveIntensity: 0.1 });
    const steel = new THREE.MeshLambertMaterial({ color: 0xbfd6d8, emissive: 0x6fd8cc, emissiveIntensity: 0.5 });
    const gold = new THREE.MeshLambertMaterial({ color: 0xe9b548, emissive: 0xe9b548, emissiveIntensity: 0.4 });
    const cyanGlow = glowMaterial(QI_CYAN, 1.32);
    const goldGlow = glowMaterial(QI_GOLD, 1.32);

    // --- 0: the weapon in hand (set by `setHand`).
    this.items.push(null);

    // --- 1: grapple bracer — chunky forearm guard with a glowing hook emitter.
    // (It lies along the forearm: the fist is at the origin, the elbow behind it along +Z.)
    const bracer = new THREE.Group();
    bracer.position.set(0, 0, 0.2);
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
    this.items.push(hammer);

    for (const it of this.items) {
      if (!it) continue;
      it.visible = false;
      this.right.add(it);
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
    for (const old of [this.items[slot], this.lefts[slot]]) if (old) old.visible = false;
    const model = heldModel(key);
    this.models[slot] = model;
    const group = model?.group ?? null, leftGroup = model?.leftGroup ?? null;
    for (const [item, grip] of [[group, this.right], [leftGroup, this.left]] as const) {
      if (!item) continue;
      if (item.parent !== grip) {
        // A weapon points where the wrist points it; a launcher keeps its own cant over the aim.
        if (slot === SLOT_HAND && this.rig) item.rotation.x = 0;
        grip.add(item);
      }
      item.visible = this.shown === slot;
    }
    this.items[slot] = group;
    this.lefts[slot] = leftGroup;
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

  /** World positions of the ends of the blade in `hand` (for its trail), or false with none in it. */
  blade(hand: 'R' | 'L', base: THREE.Vector3, tip: THREE.Vector3): boolean {
    const m = this.shown === SLOT_HAND ? this.models[SLOT_HAND] : null;
    const b = hand === 'R' ? m?.base : m?.leftBase, t = hand === 'R' ? m?.tip : m?.leftTip;
    if (!b || !t) return false;
    b.getWorldPosition(base);
    t.getWorldPosition(tip);
    return true;
  }

  /** Throw a move with the whole body, over `duration` seconds, from the normalised time `from`. */
  play(move: Move, duration: number, from = 0): void {
    this.rig?.play(move, duration, from);
  }

  /** Stand in `move` at the normalised time `t` (charging); null lets go. */
  hold(move: Move | null, t = 0): void {
    this.rig?.hold(move, t);
  }

  /** The move being thrown and how far through it is, or null. */
  playing(): { move: Move; t: number } | null {
    return this.rig?.playing() ?? null;
  }

  /** How the arms carry what the slot shows. */
  private carryFor(slot: number): Carry | null {
    if (slot === SLOT_HAND) {
      const w = this.keys[SLOT_HAND] ? parseWeapon(this.keys[SLOT_HAND]!) : null;
      return w ? carryOf(w.cls) : null;
    }
    if (slot === SLOT_BRACER) return toolCarry('bracer');
    if (slot === SLOT_TALISMAN) return toolCarry('talisman');
    if (slot === SLOT_LAUNCHER) return this.items[SLOT_LAUNCHER] ? toolCarry('launcher') : null;
    if (slot === SLOT_HAMMER) return toolCarry('hammer');
    return null;
  }

  update(_dt: number): void {
    const game = this.ctx.game;
    const state = this.ctx.player.state;
    let want = game.activeSlot;
    // The flying-sword slot shows nothing while you are actually riding the blade.
    if (want === SLOT_TALISMAN && state.flying) want = -1;
    if (state.hp <= 0) want = -1;
    if (want !== this.shown) {
      for (const was of this.shown >= 0 ? [this.items[this.shown], this.lefts[this.shown]] : []) if (was) was.visible = false;
      this.shown = want;
      this.rig?.hold(null);
    }
    const carry = this.carryFor(this.shown);
    this.rig?.carry(carry?.pose ?? null, { left: carry?.left, aim: this.shown === SLOT_LAUNCHER, offhand: this.models[this.shown]?.offhand ?? null });
    if (this.shown < 0) return;
    const item = this.items[this.shown];
    // (Fists, or no launcher: the slot shows an empty hand.)
    if (!item) return;
    item.visible = true;
    const left = this.lefts[this.shown];
    if (left) left.visible = true;
    this.models[this.shown]?.update(game.time);
    if (this.shown === SLOT_TALISMAN) {
      // The talisman turns and bobs over the open hand.
      const t = game.time;
      item.rotation.y = t * 1.5;
      item.position.y = 0.12 + Math.sin(t * 3) * 0.05;
    }
  }
}
