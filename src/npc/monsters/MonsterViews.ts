/**
 * Voxel-built monster figures: jelly slimes (squash and stretch), goblin raiders (cleaver or
 * sling arm, walking legs) and the four-voxel-tall Stone Guardian with its crystal core.
 * Views only draw: the brains decide, `Monsters.ts` moves.
 */
import * as THREE from 'three';
import { TELL_NORMAL, glowMaterial, makeGlowSprite, mergeParts, tintedBox, vertexGlowMaterial, vertexLitMaterial } from '../../combat/gfx';

export interface ViewState {
  dt: number;
  time: number;
  /** Horizontal speed (walk cycle). */
  speed: number;
  /** Slime: +1 flattened .. -1 stretched. */
  squash: number;
  /** 0 = none, else 0..1 wind-up progress. */
  telegraph: number;
  telegraphKind: 'none' | 'strike' | 'slam' | 'orbs' | 'charge' | 'sweep' | 'boulder' | 'stomp';
  /** Seconds since the last strike landed (attack follow-through), large when idle. */
  sinceStrike: number;
  /** Guardian: which blow that strike was (its follow-through differs). */
  struck?: 'slam' | 'sweep' | 'boulder' | 'stomp';
  /** 0..1 white flash from a hit. */
  hitFlash: number;
  exposed: boolean;
  stunned: boolean;
  phase: 1 | 2;
  /** Guardian: mid-charge (head down, shoulders forward). */
  charging: boolean;
  /** Carrying a stolen food sack. */
  loot: boolean;
  orbs: number;
}

export interface MobView {
  readonly root: THREE.Group;
  /** Height of the name plate above the feet. */
  readonly plateY: number;
  update(s: ViewState): void;
  dispose(): void;
}

const lit = vertexLitMaterial(0.2);
const glowVC = vertexGlowMaterial();

function flashOf(mat: THREE.MeshLambertMaterial, base: number, f: number): void {
  mat.emissive.setHex(base);
  // (Capped well short of pure white: at full strength the bloom pass erased the whole figure.)
  if (f > 0) mat.emissive.lerp(WHITE, Math.min(1, f) * 0.55);
}
const WHITE = new THREE.Color(0xffffff);

// ---------------------------------------------------------------------------- slime

const SLIME_GEO = new THREE.BoxGeometry(1.1, 0.85, 1.1).translate(0, 0.425, 0);
const SLIME_CORE = new THREE.BoxGeometry(0.42, 0.36, 0.42).translate(0, 0.42, 0);
const SLIME_FACE = mergeParts([
  tintedBox(0x10241a, 0.16, 0.2, 0.06, -0.24, 0.52, -0.56),
  tintedBox(0x10241a, 0.16, 0.2, 0.06, 0.24, 0.52, -0.56),
  tintedBox(0xf4fff0, 0.06, 0.07, 0.07, -0.21, 0.57, -0.57, 1.4),
  tintedBox(0xf4fff0, 0.06, 0.07, 0.07, 0.27, 0.57, -0.57, 1.4),
]);

export class SlimeView implements MobView {
  readonly root = new THREE.Group();
  readonly plateY: number;
  private readonly jelly: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly shape = new THREE.Group();
  private readonly size: number;

  constructor(mini: boolean) {
    this.size = mini ? 0.55 : 1;
    this.plateY = mini ? 0.9 : 1.35;
    const mat = new THREE.MeshLambertMaterial({ color: mini ? 0x8fe8a8 : 0x4fd08a, transparent: true, opacity: 0.8, emissive: 0x1c6a44 });
    this.jelly = new THREE.Mesh(SLIME_GEO, mat);
    this.jelly.renderOrder = 3;
    const core = new THREE.Mesh(SLIME_CORE, glowMaterial(0xc8ffd8, 1.1));
    const face = new THREE.Mesh(SLIME_FACE, glowVC);
    this.shape.add(core, this.jelly, face);
    this.root.add(this.shape);
  }

  update(s: ViewState): void {
    const q = Math.max(-1, Math.min(1, s.squash));
    const wob = Math.sin(s.time * 5.5) * 0.035;
    // Volume-preserving-ish jelly: flatten wide, stretch thin.
    const sy = 1 - 0.38 * q + wob;
    const sxz = 1 + 0.26 * q - wob * 0.5;
    this.shape.scale.set(this.size * sxz, this.size * sy, this.size * sxz);
    flashOf(this.jelly.material, 0x1c6a44, s.hitFlash);
  }

  dispose(): void {
    this.jelly.material.dispose();
  }
}

// ---------------------------------------------------------------------------- goblin

const SKIN = 0x6f9a3a, SKIN_DARK = 0x557a2a, LEATHER = 0x6a4a2e, LEATHER_DARK = 0x4a3220, BONE = 0xe8dfc8, IRON = 0xb4b8c2;

function goblinTorso(slinger: boolean): THREE.BufferGeometry {
  const hood = slinger ? 0x8a2a24 : LEATHER_DARK;
  return mergeParts([
    tintedBox(LEATHER, 0.62, 0.5, 0.4, 0, 0.82, 0), // tunic
    tintedBox(LEATHER_DARK, 0.66, 0.1, 0.44, 0, 0.6, 0), // belt
    tintedBox(BONE, 0.12, 0.12, 0.06, 0, 0.62, -0.24), // buckle
    tintedBox(SKIN, 0.56, 0.46, 0.5, 0, 1.3, 0), // head
    tintedBox(hood, 0.6, 0.14, 0.54, 0, 1.56, 0.02), // cap / hood
    tintedBox(SKIN_DARK, 0.2, 0.14, 0.1, -0.4, 1.36, 0), // ears
    tintedBox(SKIN_DARK, 0.2, 0.14, 0.1, 0.4, 1.36, 0),
    tintedBox(SKIN_DARK, 0.14, 0.12, 0.14, 0, 1.24, -0.3), // nose
    tintedBox(BONE, 0.07, 0.1, 0.05, -0.12, 1.1, -0.26), // tusks
    tintedBox(BONE, 0.07, 0.1, 0.05, 0.12, 1.1, -0.26),
    tintedBox(SKIN, 0.16, 0.44, 0.18, -0.4, 0.82, 0), // off arm
  ]);
}
const GOBLIN_EYES = mergeParts([
  tintedBox(0xff3a1a, 0.1, 0.07, 0.04, -0.14, 1.36, -0.26, 2.2),
  tintedBox(0xff3a1a, 0.1, 0.07, 0.04, 0.14, 1.36, -0.26, 2.2),
]);
const GOBLIN_LEG = mergeParts([
  tintedBox(LEATHER_DARK, 0.2, 0.34, 0.22, 0, -0.17, 0),
  tintedBox(SKIN_DARK, 0.2, 0.22, 0.26, 0, -0.44, -0.02),
]);
const CLEAVER_ARM = mergeParts([
  tintedBox(SKIN, 0.16, 0.44, 0.18, 0, -0.22, 0),
  tintedBox(LEATHER_DARK, 0.08, 0.08, 0.5, 0, -0.44, -0.2), // handle
  tintedBox(IRON, 0.06, 0.36, 0.44, 0, -0.34, -0.62, 1.15), // blade
  tintedBox(0xe8ecf2, 0.07, 0.05, 0.44, 0, -0.53, -0.62, 1.3), // edge
]);
const SLING_ARM = mergeParts([
  tintedBox(SKIN, 0.16, 0.44, 0.18, 0, -0.22, 0),
  tintedBox(LEATHER, 0.05, 0.05, 0.6, 0, -0.44, -0.3),
  tintedBox(0x9a9488, 0.2, 0.2, 0.2, 0, -0.44, -0.66),
]);
const SACK = mergeParts([
  tintedBox(0xc8a468, 0.5, 0.46, 0.34, 0, 0.98, 0.36),
  tintedBox(0x8a6a3a, 0.2, 0.12, 0.2, 0, 1.26, 0.36),
]);
const TORSO_MELEE = goblinTorso(false);
const TORSO_SLING = goblinTorso(true);

export class GoblinView implements MobView {
  readonly root = new THREE.Group();
  readonly plateY = 1.9;
  private readonly rig = new THREE.Group();
  private readonly legL: THREE.Mesh;
  private readonly legR: THREE.Mesh;
  private readonly arm: THREE.Mesh;
  private readonly sack: THREE.Mesh;
  private readonly glint: THREE.Sprite;
  private readonly mat: THREE.MeshLambertMaterial;
  private walk = 0;

  constructor(slinger: boolean) {
    this.mat = vertexLitMaterial(0.2);
    const torso = new THREE.Mesh(slinger ? TORSO_SLING : TORSO_MELEE, this.mat);
    const eyes = new THREE.Mesh(GOBLIN_EYES, glowVC);
    this.legL = new THREE.Mesh(GOBLIN_LEG, this.mat);
    this.legR = new THREE.Mesh(GOBLIN_LEG, this.mat);
    this.legL.position.set(-0.17, 0.56, 0);
    this.legR.position.set(0.17, 0.56, 0);
    this.arm = new THREE.Mesh(slinger ? SLING_ARM : CLEAVER_ARM, this.mat);
    this.arm.position.set(0.4, 1.04, 0);
    this.sack = new THREE.Mesh(SACK, this.mat);
    this.sack.visible = false;
    // White-gold: the cleaver (and the sling stone) can be blocked and parried.
    this.glint = makeGlowSprite(TELL_NORMAL, 0.9, 0);
    this.glint.position.set(0, -0.4, -0.7);
    this.arm.add(this.glint);
    this.rig.add(torso, eyes, this.legL, this.legR, this.arm, this.sack);
    this.root.add(this.rig);
  }

  update(s: ViewState): void {
    const moving = s.speed > 0.4;
    this.walk += s.dt * (moving ? 5 + s.speed * 1.3 : 0);
    const swing = moving ? Math.sin(this.walk) * 0.8 : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.rig.position.y = moving ? Math.abs(Math.sin(this.walk)) * 0.07 : Math.sin(s.time * 2.4) * 0.015;
    this.rig.rotation.x = moving ? -0.16 : 0;
    // Weapon arm: reared back over the head through the telegraph, then a fast chop.
    let arm = moving ? -swing * 0.5 - 0.3 : -0.35 + Math.sin(s.time * 2.4) * 0.05;
    if (s.telegraph > 0) arm = 0.4 + s.telegraph * 2.3;
    else if (s.sinceStrike < 0.22) arm = 2.7 - (s.sinceStrike / 0.22) * 3.9;
    this.arm.rotation.x = arm;
    this.glint.material.opacity = s.telegraph > 0 ? 0.35 + s.telegraph * 0.65 : 0;
    this.glint.scale.setScalar(0.5 + s.telegraph * 0.9);
    this.sack.visible = s.loot;
    flashOf(this.mat, 0x000000, s.hitFlash);
    this.rig.rotation.z = s.stunned ? Math.sin(s.time * 18) * 0.12 : 0;
  }

  dispose(): void {
    this.mat.dispose();
  }
}

// ---------------------------------------------------------------------------- Stone Guardian

const STONE = 0x74717a, STONE_DARK = 0x56535c, STONE_LIGHT = 0x8e8b94, MOSS = 0x4f7050;
const CRYSTAL = 0x7fd8ff, CRYSTAL_RAGE = 0xff5a2a;

const G_BODY = mergeParts([
  tintedBox(STONE_DARK, 0.8, 1.2, 0.9, -0.55, 0.6, 0), // legs
  tintedBox(STONE_DARK, 0.8, 1.2, 0.9, 0.55, 0.6, 0),
  tintedBox(STONE, 0.95, 0.3, 1.1, -0.55, 0.15, -0.05), // feet
  tintedBox(STONE, 0.95, 0.3, 1.1, 0.55, 0.15, -0.05),
  tintedBox(STONE, 2.0, 0.5, 1.2, 0, 1.4, 0), // hips
  tintedBox(STONE_LIGHT, 2.5, 1.5, 1.5, 0, 2.4, 0), // chest
  tintedBox(STONE_DARK, 1.0, 0.9, 0.2, 0, 2.4, -0.72), // core socket
  tintedBox(STONE, 2.9, 0.5, 1.64, 0, 3.15, 0.03), // shoulders (front face proud of the chest: coplanar faces flickered)
  tintedBox(STONE, 0.95, 0.8, 0.95, 0, 3.75, -0.05), // head
  tintedBox(STONE_DARK, 0.99, 0.2, 0.3, 0, 3.6, -0.42), // jaw
  tintedBox(MOSS, 1.2, 0.12, 0.7, -0.7, 3.44, 0.3), // moss
  tintedBox(MOSS, 0.7, 0.12, 0.5, 0.2, 4.19, 0.1),
  tintedBox(MOSS, 0.5, 0.5, 0.1, 0.9, 2.1, 0.78),
]);
const G_ARM = mergeParts([
  tintedBox(STONE, 0.75, 1.1, 0.8, 0, -0.55, 0),
  tintedBox(STONE_DARK, 0.6, 0.35, 0.65, 0, -1.2, 0),
  tintedBox(STONE_LIGHT, 0.95, 0.95, 1.0, 0, -1.8, -0.05), // fist
]);
const G_SPIKES = mergeParts([
  tintedBox(0xffffff, 0.3, 0.9, 0.3, -1.2, 3.7, 0.3),
  tintedBox(0xffffff, 0.24, 0.6, 0.24, -0.85, 3.6, 0.55),
  tintedBox(0xffffff, 0.3, 1.0, 0.3, 1.2, 3.75, 0.3),
  tintedBox(0xffffff, 0.24, 0.55, 0.24, 0.9, 3.6, 0.6),
  tintedBox(0xffffff, 0.28, 0.7, 0.28, 0, 3.4, 0.85),
  tintedBox(0xffffff, 0.22, 0.09, 0.05, -0.22, 3.86, -0.54), // eyes
  tintedBox(0xffffff, 0.22, 0.09, 0.05, 0.22, 3.86, -0.54),
]);
const G_CORE = new THREE.OctahedronGeometry(0.42, 0);
const G_ORB = new THREE.OctahedronGeometry(0.26, 0);

export class GuardianView implements MobView {
  readonly root = new THREE.Group();
  readonly plateY = 4.55;
  private readonly rig = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly spikes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly halo: THREE.Sprite;
  private readonly orbs: THREE.Mesh[] = [];
  private readonly mat: THREE.MeshLambertMaterial;
  private readonly tint = new THREE.Color();
  private walk = 0;

  constructor() {
    this.mat = vertexLitMaterial(0.22);
    const body = new THREE.Mesh(G_BODY, this.mat);
    this.armL = new THREE.Mesh(G_ARM, this.mat);
    this.armR = new THREE.Mesh(G_ARM, this.mat);
    this.armL.position.set(-1.72, 3.1, 0);
    this.armR.position.set(1.72, 3.1, 0);
    this.core = new THREE.Mesh(G_CORE, glowMaterial(CRYSTAL, 2));
    this.core.position.set(0, 2.4, -0.82);
    this.spikes = new THREE.Mesh(G_SPIKES, glowMaterial(CRYSTAL, 1.5));
    this.halo = makeGlowSprite(CRYSTAL, 3.2, 0.55);
    this.halo.position.copy(this.core.position);
    for (let i = 0; i < 5; i++) {
      const o = new THREE.Mesh(G_ORB, glowMaterial(0xa890ff, 2));
      o.visible = false;
      this.orbs.push(o);
      this.rig.add(o);
    }
    this.rig.add(body, this.armL, this.armR, this.core, this.spikes, this.halo);
    this.root.add(this.rig);
  }

  update(s: ViewState): void {
    const moving = s.speed > 0.3;
    this.walk += s.dt * (moving ? 2.6 + s.speed * 0.5 : 0);
    const stomp = moving ? Math.sin(this.walk) : 0;
    this.rig.position.y = moving ? Math.abs(stomp) * 0.12 : 0;
    this.rig.rotation.z = stomp * 0.05 + (s.stunned ? Math.sin(s.time * 3) * 0.05 : 0);

    // Arms: hanging; raised overhead through the slam telegraph; hammered down after.
    let arms = stomp * 0.25;
    let lean = 0;
    // The sweep: the right arm is drawn out wide and the trunk wound up behind it, then both whip round.
    let armR = NaN, spread = 0.08, twist = 0, lift = 0;
    const struck = s.struck ?? 'slam';
    if ((s.telegraphKind === 'slam' || s.telegraphKind === 'boulder') && s.telegraph > 0) {
      arms = Math.min(1, s.telegraph * 1.4) * 2.9;
      lean = 0.12 * s.telegraph;
      this.rig.position.x = Math.sin(s.time * 60) * 0.03 * s.telegraph;
    } else if (s.telegraphKind === 'sweep' && s.telegraph > 0) {
      const w = Math.min(1, s.telegraph * 1.5);
      twist = -0.9 * w;
      armR = 0.5 * w;
      spread = 0.08 + 1.25 * w;
      this.rig.position.x = 0;
    } else if (s.telegraphKind === 'stomp' && s.telegraph > 0) {
      // One great foot comes up: the whole body rises on the other leg.
      lift = 0.55 * Math.min(1, s.telegraph * 1.3);
      lean = 0.1 * s.telegraph;
      arms = 0.6 * s.telegraph;
      this.rig.position.x = Math.sin(s.time * 60) * 0.03 * s.telegraph;
    } else {
      this.rig.position.x = 0;
      if (struck === 'sweep') {
        if (s.sinceStrike < 0.28) {
          const f = s.sinceStrike / 0.28;
          twist = -0.9 + 2.5 * f;
          armR = 0.5;
          spread = 1.33;
        } else if (s.sinceStrike < 0.7) {
          const f = (s.sinceStrike - 0.28) / 0.42;
          twist = 1.6 * (1 - f);
          armR = 0.5 * (1 - f);
          spread = 0.08 + 1.25 * (1 - f);
        }
      } else if (struck === 'stomp') {
        if (s.sinceStrike < 0.16) lift = -0.16 * (1 - s.sinceStrike / 0.16);
      } else if (s.sinceStrike < 0.3) arms = 2.9 - (s.sinceStrike / 0.3) * 3.6;
      else if (s.sinceStrike < 0.8) arms = -0.7 * (1 - (s.sinceStrike - 0.3) / 0.5);
    }
    this.rig.position.y += lift;
    this.rig.rotation.y = twist;
    if (s.telegraphKind === 'charge') lean = -0.3 * Math.max(0.3, s.telegraph);
    if (s.charging) {
      lean = -0.5;
      arms = -0.9; // fists trailing behind the shoulders
    }
    if (s.exposed) lean = -0.42; // slumped forward, core open
    else if (s.stunned) lean = -0.2;
    this.armL.rotation.x = arms;
    this.armR.rotation.x = Number.isNaN(armR) ? arms : armR;
    this.armL.rotation.z = -0.08;
    this.armR.rotation.z = spread;
    this.rig.rotation.x = lean;

    // Core: calm cyan, molten in phase 2, white-gold and swollen while exposed.
    const base = s.exposed ? 0xfff0b0 : s.phase === 2 ? CRYSTAL_RAGE : CRYSTAL;
    const pulse = 0.85 + Math.sin(s.time * (s.exposed ? 14 : 3.2)) * 0.15 + (s.telegraphKind === 'orbs' ? s.telegraph * 0.8 : 0);
    this.tint.setHex(base).multiplyScalar(2 * pulse + s.hitFlash * 2);
    this.core.material.color.copy(this.tint);
    this.core.scale.setScalar((s.exposed ? 1.7 : 1) * (0.92 + pulse * 0.12));
    this.core.rotation.y = s.time * 1.6;
    this.halo.material.color.setHex(base);
    // (Kept tight even when exposed: a bigger halo blooms the whole golem out of sight.)
    this.halo.material.opacity = s.exposed ? 0.7 : 0.4 + 0.2 * pulse;
    this.halo.scale.setScalar(s.exposed ? 3.9 : 3.2);
    this.tint.setHex(s.phase === 2 ? CRYSTAL_RAGE : CRYSTAL).multiplyScalar(s.telegraphKind === 'slam' ? 1.5 + s.telegraph * 2 : 1.5);
    this.spikes.material.color.copy(this.tint);
    // Phase two: the stone itself smoulders.
    flashOf(this.mat, s.phase === 2 ? 0x5c1608 : 0x000000, s.hitFlash * 0.7);

    // Crystal orbs gather over the shoulders through the volley telegraph.
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      o.visible = i < s.orbs;
      if (!o.visible) continue;
      const a = s.time * 2.2 + (i / Math.max(1, s.orbs)) * Math.PI * 2;
      o.position.set(Math.cos(a) * 1.9, 4.6 + Math.sin(s.time * 3 + i) * 0.15, Math.sin(a) * 1.9);
      o.rotation.y = s.time * 4;
      o.scale.setScalar(s.telegraphKind === 'orbs' ? 0.4 + 0.6 * s.telegraph : 1);
    }
  }

  dispose(): void {
    this.mat.dispose();
    this.core.material.dispose();
    this.spikes.material.dispose();
  }
}
