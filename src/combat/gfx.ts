/**
 * Small shared visual helpers for the combat module: qi colours, a soft radial glow
 * texture (generated as a DataTexture so no canvas is needed), HDR colour helper and a
 * canvas-text label sprite for master name plates.
 */
import type { MartialIntent } from '../sim/techniques/intents';
import type { IntentGlyphs } from './IntentGlyphs';
import * as THREE from 'three';
import type { GameContext } from '../types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const QI_CYAN = 0x6ff2e0;
export const QI_GOLD = 0xffd36b;
export const FIRE_ORANGE = 0xff7a2a;
export const FIRE_HOT = 0xffc46a;
export const SKY_AZURE = 0x8fd0ff;
/** Deeper tints for projectiles: bright colours wash out under ACES + bloom, so start saturated. */
export const FIREBALL_COLOR = 0xff5416;
export const SKY_ORB_COLOR = 0x4aa8ff;
export const WHITE_HOT = 0xfff6e0;
/**
 * The telegraph language, one rule for every enemy: a NORMAL attack (parryable) shows a white-gold
 * glint; a HEAVY attack (the Qi Shield does not stop it) shows CRIMSON. Crimson is never used for
 * anything that can be parried, and gold belongs to the player's Perfect Parry.
 */
export const TELL_NORMAL = 0xfff0c4;
export const TELL_HEAVY = 0xe81c34;
/** Shortest wind-up each kind of attack may have (seconds). */
export const TELL_MIN = { normal: 0.4, heavy: 0.7 } as const;

/** What a telegraph may carry besides its flare. */
export interface TelegraphOptions {
  radius?: number;
  duration?: number;
  quiet?: boolean;
  /** What the art is: its glyph is drawn above the flare (see `IntentGlyphs`). */
  intent?: MartialIntent;
  /** The fighter throwing it: the glyph rides above him, and a Counter Clash takes it down. */
  by?: { position: { x: number; y: number; z: number } } | null;
  /** The second art of a feint: the flare and the glyph blink twice. */
  feint?: boolean;
  /** Where the glyph goes, when above the flare (or above a heavy's head) is the wrong place. */
  glyphAt?: { x: number; y: number; z: number };
}

let glyphs: IntentGlyphs | null = null;
const glyphAt = new THREE.Vector3();

/** The combat system's glyph pool (null outside a running game: telegraphs then carry no glyph). */
export function setTelegraphGlyphs(host: IntentGlyphs | null): void {
  glyphs = host;
}

/** Take a fighter's glyph down (his art was answered or knocked out of him). */
export function clearTelegraph(by: object): void {
  glyphs?.clear(by);
}

/** Cosine of the half-angle inside which an unlocked player is "facing" a fighter, and how far. */
const FACED = { cos: Math.cos((40 * Math.PI) / 180), reach: 18 } as const;

/**
 * Is this fighter's glyph drawn at full size? The locked target's is; with no lock, the one the
 * player is facing (yaw 0 looks down -Z). Everyone else's is drawn at half.
 */
export function glyphFull(
  by: { position: { x: number; y: number; z: number } } | null | undefined, lock: object | null | undefined,
  player: { x: number; z: number }, yaw: number,
): boolean {
  if (!by) return true;
  if (lock) return lock === by;
  const dx = by.position.x - player.x, dz = by.position.z - player.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return true;
  if (d > FACED.reach) return false;
  return (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / d >= FACED.cos;
}

/**
 * Announce an attack's wind-up. `at` is the weapon or casting hand for a normal attack, the
 * attacker's feet for a heavy one; a heavy area attack passes the `radius` of its shape and the
 * wind-up `duration`, and a crimson ring grows on the ground to exactly that size. With an
 * `intent` the art's glyph is drawn above the flare.
 */
export function telegraph(
  ctx: Pick<GameContext, 'voxel' | 'audio'> & Partial<Pick<GameContext, 'game' | 'player'>>,
  at: THREE.Vector3,
  kind: 'normal' | 'heavy',
  opts?: TelegraphOptions,
): void {
  const fx = ctx.voxel.fx;
  if (kind === 'normal') fx.flash(at, TELL_NORMAL, 0.7, 0.14);
  else {
    fx.flash(at, TELL_HEAVY, 1.5, 0.22);
    fx.shockwave(at, TELL_HEAVY, opts?.radius ?? 2.2, opts?.duration ?? TELL_MIN.heavy);
  }
  if (!opts?.quiet) ctx.audio.play('telegraph', kind === 'heavy' ? 0.6 : 0.45, kind === 'heavy' ? 0.7 : 1.3);
  if (opts?.intent && glyphs) {
    const state = ctx.player?.state;
    // A heavy's flare is the ring at his feet: its glyph goes over his head instead.
    const by = opts.by;
    const g = opts.glyphAt;
    const over = g ? glyphAt.set(g.x, g.y, g.z)
      : kind === 'heavy' && by ? glyphAt.set(by.position.x, by.position.y + 1.25, by.position.z)
        : glyphAt.set(at.x, at.y + 0.5, at.z);
    glyphs.show({
      intent: opts.intent, at: over, color: kind === 'heavy' ? TELL_HEAVY : TELL_NORMAL, by: opts.by ?? null, blink: opts.feint,
      seconds: opts.duration ?? (kind === 'heavy' ? TELL_MIN.heavy : 0.5),
      full: state ? glyphFull(opts.by, ctx.game?.lockTarget, state.position, state.yaw) : true,
    });
  }
}

/** Colour pushed above 1.0 so it reads as emissive (and feeds bloom when the renderer has it). */
export function hdr(hex: number, mult: number, out = new THREE.Color()): THREE.Color {
  return out.setHex(hex).multiplyScalar(mult);
}

let glowTex: THREE.DataTexture | null = null;

/** Shared soft radial falloff sprite texture (white, alpha = smooth radial gradient). */
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - d, 2.2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  glowTex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  glowTex.magFilter = THREE.LinearFilter;
  glowTex.minFilter = THREE.LinearFilter;
  glowTex.needsUpdate = true;
  return glowTex;
}

let labelSight: ((x: number, y: number, z: number) => boolean) | null = null;
let labelSeed = 0;
const SIGHT_EVERY = 8;

/** Install the "can the lens see this point?" test every floating label uses. */
export function setLabelSight(fn: ((x: number, y: number, z: number) => boolean) | null): void {
  labelSight = fn;
}

/**
 * Floating labels are drawn over the world (no depth test), so a pillar or crystal in front of
 * someone never slices their name in half. Instead each label asks, a few times a second, whether
 * the lens can see its owner's head at all, and fades out when it cannot: no names through walls.
 */
export class LabelSight {
  private clear = true;
  private tick = (labelSeed++ * 3) % SIGHT_EVERY;
  private k = 1;

  /** 0..1 visibility of a label whose owner's head is at this world point. Call once a frame. */
  at(x: number, y: number, z: number): number {
    if (++this.tick >= SIGHT_EVERY) {
      this.tick = 0;
      this.clear = labelSight ? labelSight(x, y, z) : true;
    }
    this.k += ((this.clear ? 1 : 0) - this.k) * 0.3;
    return this.k < 0.02 ? 0 : this.k;
  }
}

/** Additive glow sprite (halo). */
export function makeGlowSprite(hex: number, scale: number, opacity = 1): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: hex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(scale);
  s.renderOrder = 6;
  return s;
}

/** Unlit glowing material (colour above 1 so it stays hot through tone mapping). */
export function glowMaterial(hex: number, mult = 1.25): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: hdr(hex, mult), fog: false });
  return m;
}

/** Additive translucent unlit material. */
export function additiveMaterial(hex: number, opacity: number, mult = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: hdr(hex, mult),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/** Normal-blended soft sprite: a coloured aura that still reads against bright daylight. */
export function makeAuraSprite(hex: number, scale: number, opacity = 0.9): THREE.Sprite {
  const s = makeGlowSprite(hex, scale, opacity);
  (s.material as THREE.SpriteMaterial).blending = THREE.NormalBlending;
  s.renderOrder = 5;
  return s;
}

const _tint = new THREE.Color();

/** Paint a whole geometry one colour (linear, may exceed 1 for glow) via a vertex colour attribute. */
export function tintGeometry<T extends THREE.BufferGeometry>(geo: T, hex: number, mult = 1): T {
  _tint.setHex(hex).multiplyScalar(mult);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = _tint.r;
    col[i * 3 + 1] = _tint.g;
    col[i * 3 + 2] = _tint.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A tinted box at a position (building block for merged, single-draw-call props). */
export function tintedBox(
  hex: number,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mult = 1,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return tintGeometry(g, hex, mult);
}

/** Merge tinted parts into one geometry (and free the parts). */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('combat: mergeParts failed');
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Lit material for merged, vertex-coloured props. A little of the vertex colour is added as
 * emissive so the prop keeps its hue in shadow / at night (per-part emissive is not possible
 * on a merged mesh).
 */
export function vertexLitMaterial(emissive = 0.14): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * ${emissive.toFixed(3)};`,
    );
  };
  mat.customProgramCacheKey = () => `combat-vertex-lit-${emissive.toFixed(3)}`;
  return mat;
}

/** Unlit glowing material for merged, vertex-coloured props (colours may exceed 1). */
export function vertexGlowMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
}

/**
 * The lettering every floating label shares (name plates over heads, building labels over
 * roofs): bold cream text with an ink outline so it reads against sky and walls alike, centred
 * on a canvas `width` wide at height `cy`. Long names shrink to fit instead of being cut off.
 */
export function drawPlateName(g: CanvasRenderingContext2D, label: string, width: number, cy: number, px = 26): void {
  const face = '"Segoe UI", system-ui, sans-serif';
  const pad = Math.round(px * 0.27) * 2;
  g.font = `700 ${px}px ${face}`;
  const wide = g.measureText(label).width;
  if (wide > width - pad) g.font = `700 ${Math.max(Math.round(px * 0.54), Math.floor((px * (width - pad)) / wide))}px ${face}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = (px * 5) / 26;
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(12,8,6,0.92)';
  g.strokeText(label, width / 2, cy);
  g.fillStyle = '#fff3d6';
  g.fillText(label, width / 2, cy);
}

/** World size of a name plate at the reference camera distance. */
const PLATE_W = 2.2;
const PLATE_CANVAS_W = 200;
const PLATE_CANVAS_H = 56;
const PLATE_H = (PLATE_W * PLATE_CANVAS_H) / PLATE_CANVAS_W;
const PLATE_REF_DIST = 14;
const PLATE_AT = new THREE.Vector3();

/**
 * Billboarded name + HP bar plate (canvas texture), with a thin Strain bar under it for a
 * fighter that has a guard. The canvas is only redrawn when a displayed fraction changes, so it
 * costs nothing per frame.
 */
export class NamePlate {
  readonly sprite: THREE.Sprite;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D | null;
  private texture: THREE.CanvasTexture;
  private lastFrac = -1;
  private lastStrain = -2;
  private readonly sight = new LabelSight();

  constructor(
    private readonly label: string,
    private readonly barColor: string,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = PLATE_CANVAS_W;
    this.canvas.height = PLATE_CANVAS_H;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.sprite = new THREE.Sprite(mat);
    // Anchored at its bottom edge so it can sit tight above a head at any size.
    this.sprite.center.set(0.5, 0);
    this.sprite.scale.set(PLATE_W, PLATE_H, 1);
    this.sprite.renderOrder = 8;
    this.set(1);
  }

  /**
   * Size + fade for the current camera distance: compact up close (never looms over the
   * screen), roughly constant on screen at fighting range, shrinking and fading out far away.
   */
  view(distance: number): void {
    const k = Math.max(0.3, Math.min(1.5, distance / PLATE_REF_DIST));
    this.sprite.scale.set(PLATE_W * k, PLATE_H * k, 1);
    let fade = Math.max(0, Math.min(1, (75 - distance) / 30));
    if (fade > 0.01) {
      const p = this.sprite.getWorldPosition(PLATE_AT);
      fade *= this.sight.at(p.x, p.y - 0.35, p.z);
    }
    this.sprite.material.opacity = fade;
    this.sprite.visible = fade > 0.01;
  }

  /** `frac` = the main bar, 0..1. `strain` = the guard's Strain 0..1 (omit for a fighter without a gauge). */
  set(frac: number, strain = -1): void {
    const f = Math.round(Math.max(0, Math.min(1, frac)) * 100) / 100;
    const st = strain < 0 ? -1 : Math.round(Math.min(1, strain) * 50) / 50;
    if (f === this.lastFrac && st === this.lastStrain) return;
    this.lastFrac = f;
    this.lastStrain = st;
    const g = this.g;
    if (!g) return;
    const W = PLATE_CANVAS_W;
    g.clearRect(0, 0, W, PLATE_CANVAS_H);
    drawPlateName(g, this.label, W, 18);
    // HP bar: ink frame, dark trough, coloured fill, gold end caps.
    const x0 = 14, bw = W - 28;
    const gauge = st >= 0;
    const h = gauge ? 7 : 10;
    g.fillStyle = 'rgba(12,8,6,0.88)';
    g.fillRect(x0 - 3, 36, bw + 6, 16);
    g.fillStyle = 'rgba(70,52,40,0.9)';
    g.fillRect(x0, 39, bw, h);
    g.fillStyle = this.barColor;
    g.fillRect(x0, 39, bw * f, h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(x0, 39, bw * f, 3);
    if (gauge) {
      // Strain: a thin amber line under the health that fills toward a Guard Break.
      g.fillStyle = 'rgba(40,30,24,0.95)';
      g.fillRect(x0, 47, bw, 3);
      g.fillStyle = '#ffb24a';
      g.fillRect(x0, 47, bw * st, 3);
    }
    g.fillStyle = '#ffd36b';
    g.fillRect(x0 - 5, 34, 4, 20);
    g.fillRect(x0 + bw + 1, 34, 4, 20);
    this.texture.needsUpdate = true;
  }
}
