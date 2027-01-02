/**
 * The glyph a telegraph carries (plan §7.6): what the art IS, drawn small above the flare.
 *
 *   Heavy Smash      a fist
 *   Rushing Lunge    an arrow
 *   Qi Projectile    an orb
 *   Sweeping Flurry  a crescent
 *
 * The colour rule of the tells is untouched (white-gold can be parried, crimson cannot): the
 * glyph is tinted with its flare's colour. In a crowd only the locked target's glyph, or with
 * no lock the one the player is facing, is drawn at full size; the others at half.
 *
 * A small pool of sprites over four shared canvas textures; a sprite is in the scene only while
 * its glyph is up.
 */
import * as THREE from 'three';
import type { MartialIntent } from '../sim/techniques/intents';
import { COUNTER } from './counterMath';

const POOL = 10;
const SIZE = 0.9;
/** Seconds of life a glyph is held at while its fighter's art is still open (its fade-out). */
const HOLD = 0.12;
const TEX = 64;

type Draw = (g: CanvasRenderingContext2D) => void;

/** The four pictures, white on clear, in a 64 px square. */
const DRAW: Readonly<Record<MartialIntent, Draw>> = {
  heavy_smash(g) {
    // A fist: four knuckles over a block, and the thumb across it.
    g.fillRect(16, 26, 34, 24);
    for (let i = 0; i < 4; i++) g.fillRect(16 + i * 9, 16, 7, 12);
    g.fillRect(10, 34, 10, 9);
    g.clearRect(16, 36, 24, 3);
  },
  rushing_lunge(g) {
    // An arrow, left to right.
    g.fillRect(8, 28, 32, 8);
    g.beginPath();
    g.moveTo(36, 14);
    g.lineTo(58, 32);
    g.lineTo(36, 50);
    g.closePath();
    g.fill();
  },
  qi_projectile(g) {
    // An orb with a ring.
    g.beginPath();
    g.arc(32, 32, 11, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 4;
    g.beginPath();
    g.arc(32, 32, 20, 0, Math.PI * 2);
    g.stroke();
  },
  sweeping_flurry(g) {
    // A crescent.
    g.beginPath();
    g.arc(32, 32, 22, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(42, 26, 20, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
};

interface Glyph {
  sprite: THREE.Sprite;
  /** Whose it is (so a second telegraph of the same fighter replaces it), or null. */
  by: object | null;
  follow: { x: number; y: number; z: number } | null;
  dx: number;
  dy: number;
  dz: number;
  left: number;
  total: number;
  blink: number;
  full: boolean;
}

export interface GlyphRequest {
  intent: MartialIntent;
  at: THREE.Vector3;
  color: number;
  seconds: number;
  /** The fighter it belongs to: the glyph rides above him and is replaced by his next. */
  by?: { position: { x: number; y: number; z: number } } | null;
  /** Drawn at full size (the locked or faced target), else at half. */
  full: boolean;
  /** A feint: it blinks twice as it appears. */
  blink?: boolean;
}

export class IntentGlyphs {
  private readonly textures = new Map<MartialIntent, THREE.Texture>();
  private readonly glyphs: Glyph[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  private texture(intent: MartialIntent): THREE.Texture | null {
    const have = this.textures.get(intent);
    if (have) return have;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TEX;
    const g = canvas.getContext('2d');
    if (!g) return null;
    // A dark backing first, so the picture reads against a bright sky, then the picture.
    g.fillStyle = g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.save();
    g.translate(2, 2);
    DRAW[intent](g);
    g.restore();
    g.fillStyle = g.strokeStyle = '#ffffff';
    DRAW[intent](g);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.set(intent, tex);
    return tex;
  }

  /** How many glyphs are up (each is one draw call). */
  get live(): number {
    let n = 0;
    for (const g of this.glyphs) if (g.left > 0) n++;
    return n;
  }

  show(r: GlyphRequest): void {
    const tex = this.texture(r.intent);
    if (!tex) return;
    let g = r.by ? this.glyphs.find((k) => k.by === r.by && k.left > 0) : undefined;
    g ??= this.glyphs.find((k) => k.left <= 0);
    if (!g) {
      if (this.glyphs.length >= POOL) return;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }));
      sprite.renderOrder = 9;
      g = { sprite, by: null, follow: null, dx: 0, dy: 0, dz: 0, left: 0, total: 1, blink: 0, full: true };
      this.glyphs.push(g);
    }
    const m = g.sprite.material;
    m.map = tex;
    m.color.setHex(r.color);
    m.needsUpdate = true;
    g.by = r.by ?? null;
    g.follow = r.by?.position ?? null;
    g.dx = g.follow ? r.at.x - g.follow.x : r.at.x;
    g.dy = (g.follow ? r.at.y - g.follow.y : r.at.y) + 0.5;
    g.dz = g.follow ? r.at.z - g.follow.z : r.at.z;
    g.left = g.total = Math.max(0.2, r.seconds);
    g.blink = r.blink ? COUNTER.feintBlink : 0;
    g.full = r.full;
    if (!g.sprite.parent) this.scene.add(g.sprite);
    this.place(g);
  }

  /** The fighter's art is over (answered, or knocked out of him): his glyph goes. */
  clear(by: object): void {
    for (const g of this.glyphs) if (g.by === by && g.left > 0) this.drop(g);
  }

  private drop(g: Glyph): void {
    g.left = 0;
    g.by = null;
    g.follow = null;
    if (g.sprite.parent) this.scene.remove(g.sprite);
  }

  private place(g: Glyph): void {
    const f = g.follow;
    g.sprite.position.set((f ? f.x : 0) + g.dx, (f ? f.y : 0) + g.dy, (f ? f.z : 0) + g.dz);
    const age = g.total - g.left;
    // A quick pop as it appears.
    const pop = 1 + 0.35 * Math.max(0, 1 - age / 0.1);
    g.sprite.scale.setScalar(SIZE * (g.full ? 1 : 0.5) * pop);
    // Two blinks over the feint's beat; a short fade at the end.
    const blinking = g.blink > 0 && age < g.blink && Math.floor((age / g.blink) * 4) % 2 === 1;
    g.sprite.material.opacity = blinking ? 0.1 : Math.min(1, g.left / 0.12);
  }

  update(dt: number): void {
    for (const g of this.glyphs) {
      if (g.left <= 0) continue;
      g.left -= dt;
      // The glyph says "this art can be answered": it stays for as long as the fighter's art is
      // open, however long the flare under it was asked to last, and fades when the art shuts.
      if (g.left < HOLD && (g.by as { openArt?: () => unknown } | null)?.openArt?.()) g.left = HOLD;
      if (g.left <= 0) this.drop(g);
      else this.place(g);
    }
  }

  reset(): void {
    for (const g of this.glyphs) if (g.left > 0) this.drop(g);
  }

  dispose(): void {
    this.reset();
    for (const t of this.textures.values()) t.dispose();
    for (const g of this.glyphs) g.sprite.material.dispose();
  }
}
