/**
 * avatarParts — geometry, palettes and canvas textures for the villager avatars.
 *
 * Villagers are hinged box figures. Every limb is ONE BufferGeometry made of merged,
 * vertex-coloured boxes; `wardrobeParts` stitches the limbs into one body on a single material.
 * Geometries are cached (per role / skin / hair) and live for the lifetime of the app.
 *
 * Authoring space matches PlayerAvatar: feet at y = 0, the figure faces local -Z.
 * Nothing here touches `document` at import time; canvas textures are created lazily and
 * return null when there is no DOM (Vitest / node).
 */
import {
  BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, type Frustum, LinearFilter, type Material, MeshDepthMaterial, MeshStandardMaterial,
  SRGBColorSpace, Sphere,
} from 'three';
import type { Good, Role } from '../sim/types';

// ------------------------------------------------------------------ rig dimensions (feet-space)

export const HIP_X = 0.115;
export const HIP_Y = 0.86;
export const WAIST_Y = 0.9;
export const SHOULDER_X = 0.3;
export const SHOULDER_Y = 1.38;
export const NECK_Y = 1.45;
/** Hand centre below the shoulder pivot. */
export const HAND_Y = -0.56;
/** Where a carried load sits (feet-space). */
export const CARRY_Y = 1.02;
export const CARRY_Z = -0.34;

// ------------------------------------------------------------------ colours

const GOLD = 0xe9b949;
const STEEL = 0xb4bcc8;
const DARK_STEEL = 0x5f6672;
const IRON = 0x34373f;
const WOOD = 0x8a5a33;
const DARK_WOOD = 0x58391f;
const STRAW = 0xdcbb62;
const STRAW_DARK = 0xb58f3c;
const CREAM = 0xf0dfb8;
const WHITE = 0xf3f0e7;
const INK = 0x1b1a20;
const LEATHER = 0x3a2a20;
const RED = 0xc23a2c;

export const ROLE_COLOR: Record<Role, number> = {
  chief: 0xe0503a,
  scribe: 0x6f9bea,
  baker: 0xf3e3b8,
  blacksmith: 0xe8833c,
  innkeeper: 0x6cc078,
  farmer: 0xe2c468,
  woodcutter: 0xc9744a,
  miner: 0x9db4d2,
  builder: 0xf5c832,
  guard: 0xc9d1dc,
};

export const ROLE_LABEL: Record<Role, string> = {
  chief: 'Village Chief',
  scribe: 'Scribe',
  baker: 'Baker',
  blacksmith: 'Blacksmith',
  innkeeper: 'Innkeeper',
  farmer: 'Farmer',
  woodcutter: 'Woodcutter',
  miner: 'Miner',
  builder: 'Builder',
  guard: 'Guard',
};

export const SKIN_TONES = [0xf0cfa8, 0xe6bd94, 0xd9a877, 0xc99364, 0xf5dcc0];
export const HAIR_TONES = [0x1c1a22, 0x2b2018, 0x3b2a1c, 0x15151b, 0x4b3524];
const GREY_HAIR = 0xb9b6ae;

type Sleeve = 'robe' | 'shirt' | 'rolled' | 'bare' | 'armor';
interface Palette {
  top: number;
  trim: number;
  /** Shirt under a vest / apron. */
  under: number;
  legs: number;
  boots: number;
  sleeve: Sleeve;
}

const PAL: Record<Role, Palette> = {
  chief: { top: 0xb22e28, trim: GOLD, under: 0x7d1e1c, legs: 0x2a2530, boots: INK, sleeve: 'robe' },
  scribe: { top: 0x3f66b8, trim: 0x1f2f5c, under: WHITE, legs: 0x2a2f45, boots: INK, sleeve: 'robe' },
  baker: { top: WHITE, trim: CREAM, under: WHITE, legs: 0x8d8676, boots: 0x4a3a2a, sleeve: 'rolled' },
  blacksmith: { top: 0x75614f, trim: 0x2b221c, under: 0x75614f, legs: 0x39342f, boots: 0x1e1a18, sleeve: 'bare' },
  innkeeper: { top: 0x4c9c5b, trim: CREAM, under: 0x35743f, legs: 0x3d4a3a, boots: 0x3a2a1e, sleeve: 'robe' },
  farmer: { top: 0xcba86e, trim: 0x8a6a3a, under: 0xcba86e, legs: 0x705b3f, boots: 0x4a3a26, sleeve: 'rolled' },
  woodcutter: { top: 0x9c3f27, trim: 0x4a2a1c, under: 0xe8dcc0, legs: 0x4b4238, boots: 0x2e241c, sleeve: 'shirt' },
  miner: { top: 0x5f7a9a, trim: 0x2a323e, under: 0x5f7a9a, legs: 0x444e5e, boots: 0x22242a, sleeve: 'shirt' },
  builder: { top: 0xe37b28, trim: 0xf5c832, under: 0xeee4cb, legs: 0x5b4a3a, boots: 0x33281e, sleeve: 'rolled' },
  guard: { top: 0x8c2a26, trim: STEEL, under: 0x8c2a26, legs: 0x3b2a2c, boots: 0x26272d, sleeve: 'armor' },
};

// ------------------------------------------------------------------ box batcher

const tmpColor = new Color();

/** Merges axis-aligned boxes into one indexed, vertex-coloured BufferGeometry. */
export class BoxBatch {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];
  private readonly idx: number[] = [];

  /** `ox/oy/oz` is added to every box centre (author in feet-space, emit in pivot-space). */
  constructor(private readonly ox = 0, private readonly oy = 0, private readonly oz = 0) {}

  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number): this {
    tmpColor.setHex(color); // sRGB hex -> linear working space
    const r = tmpColor.r, g = tmpColor.g, b = tmpColor.b;
    const x0 = x + this.ox - w / 2, x1 = x0 + w;
    const y0 = y + this.oy - h / 2, y1 = y0 + h;
    const z0 = z + this.oz - d / 2, z1 = z0 + d;
    this.face(1, 0, 0, x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, r, g, b);
    this.face(-1, 0, 0, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, r, g, b);
    this.face(0, 1, 0, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, r, g, b);
    this.face(0, -1, 0, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, r, g, b);
    this.face(0, 0, 1, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, r, g, b);
    this.face(0, 0, -1, x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, r, g, b);
    return this;
  }

  /** The same box at +x and -x. */
  pair(color: number, w: number, h: number, d: number, x: number, y: number, z: number): this {
    return this.box(color, w, h, d, x, y, z).box(color, w, h, d, -x, y, z);
  }

  private face(
    nx: number, ny: number, nz: number,
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    r: number, g: number, b: number,
  ): void {
    const base = this.p.length / 3;
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    for (let i = 0; i < 4; i++) {
      this.n.push(nx, ny, nz);
      this.c.push(r, g, b);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): BufferGeometry {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    geo.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    return geo;
  }
}

const geoCache = new Map<string, BufferGeometry>();
function cached(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

// ------------------------------------------------------------------ shared materials

let bodyMaterial: Material | null = null;
let heldMaterial: Material | null = null;
let glowMaterial: MeshStandardMaterial | null = null;
let bodyDepthMaterial: MeshDepthMaterial | null = null;

const standard = (): Material => new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });

/** The one material every villager's body uses, clothes included. */
export function villagerMaterial(): Material {
  if (!bodyMaterial) bodyMaterial = standard();
  return bodyMaterial;
}

/**
 * The same look for the rigid things a villager holds (tool, carried load). It is a second
 * instance because the body is skinned and these are not: three keeps one program per material
 * at a time, and one material drawn in turn by both kinds would be switched, with every uniform
 * sent again, at each change.
 */
export function villagerHeldMaterial(): Material {
  if (!heldMaterial) heldMaterial = standard();
  return heldMaterial;
}

/** The shadow pass's material for the skinned bodies, apart from three's own for the same reason. */
export function villagerDepthMaterial(): MeshDepthMaterial {
  if (!bodyDepthMaterial) bodyDepthMaterial = new MeshDepthMaterial();
  return bodyDepthMaterial;
}

/**
 * Light villagers built from now on with another vertex-coloured material; null restores the
 * default. Meant for the entity pack's material bound to the chunk uniforms
 * (`createEntityMaterial(uniforms)`), under which villagers pick up the baked lantern light
 * volume and the night tint like the street they stand in. `held` is the twin for what they
 * hold (see `villagerHeldMaterial`); left out, `body` draws those too.
 */
export function setVillagerMaterial(body: Material | null, held: Material | null = body): void {
  bodyMaterial = body;
  heldMaterial = held ?? body;
}

/**
 * Is a figure inside the sphere worth drawing in the pass that culls by `frustum`?
 * (`IVoxelSystem.figureInPass`: in view, or in the sun's shadow pass, able to shade the view.)
 */
export type FigurePass = (frustum: Frustum, x: number, y: number, z: number, radius: number) => boolean;

let figurePass: FigurePass | null = null;
const figureSphere = new Sphere();

/** Let the voxel system decide which passes draw a villager; null = three's plain sphere test. */
export function setFigurePass(pass: FigurePass | null): void {
  figurePass = pass;
}

export function figureInPass(frustum: Frustum, x: number, y: number, z: number, radius: number): boolean {
  if (figurePass) return figurePass(frustum, x, y, z, radius);
  figureSphere.center.set(x, y, z);
  figureSphere.radius = radius;
  return frustum.intersectsSphere(figureSphere);
}

/** Emissive gold for the builders' hammer head (blooms a little). */
export function goldMaterial(): MeshStandardMaterial {
  if (!glowMaterial) {
    glowMaterial = new MeshStandardMaterial({
      color: GOLD, emissive: GOLD, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.45,
    });
  }
  return glowMaterial;
}

// ------------------------------------------------------------------ legs (pivot: hip)

export function legGeometry(role: Role): BufferGeometry {
  return cached(`leg:${role}`, () => {
    const pal = PAL[role];
    const b = new BoxBatch();
    b.box(pal.legs, 0.17, 0.74, 0.19, 0, -0.37, 0);
    b.box(pal.boots, 0.18, 0.16, 0.28, 0, -0.78, -0.035);
    if (role === 'guard') b.box(DARK_STEEL, 0.19, 0.3, 0.21, 0, -0.55, -0.005); // greaves
    if (role === 'miner') b.box(pal.trim, 0.185, 0.1, 0.205, 0, -0.42, -0.005); // knee pads
    if (role === 'farmer') b.box(pal.trim, 0.18, 0.06, 0.2, 0, -0.66, 0); // tied trouser cuffs
    return b.build();
  });
}

// ------------------------------------------------------------------ hips: skirts, aprons, belts (static, feet-space)

export function hipsGeometry(role: Role): BufferGeometry {
  return cached(`hips:${role}`, () => {
    const pal = PAL[role];
    const b = new BoxBatch();
    switch (role) {
      case 'chief':
      case 'scribe':
        b.box(pal.top, 0.48, 0.26, 0.31, 0, 0.8, 0);
        b.box(pal.top, 0.54, 0.3, 0.36, 0, 0.53, 0);
        b.box(pal.trim, 0.56, 0.06, 0.375, 0, 0.36, 0);
        b.box(pal.trim, 0.1, 0.5, 0.02, 0.03, 0.62, -0.185); // front seam
        break;
      case 'innkeeper':
        b.box(pal.top, 0.48, 0.26, 0.31, 0, 0.8, 0);
        b.box(pal.top, 0.53, 0.26, 0.35, 0, 0.55, 0);
        b.box(pal.under, 0.55, 0.05, 0.365, 0, 0.41, 0);
        b.box(CREAM, 0.34, 0.5, 0.03, 0, 0.66, -0.19); // apron
        break;
      case 'baker':
        b.box(pal.top, 0.48, 0.2, 0.3, 0, 0.84, 0);
        b.box(CREAM, 0.38, 0.52, 0.03, 0, 0.67, -0.165);
        b.box(0xd9c79c, 0.38, 0.04, 0.035, 0, 0.42, -0.165);
        break;
      case 'blacksmith':
        b.box(pal.top, 0.48, 0.18, 0.3, 0, 0.85, 0);
        b.box(pal.trim, 0.4, 0.58, 0.035, 0, 0.64, -0.165); // leather apron
        b.box(LEATHER, 0.5, 0.07, 0.31, 0, 0.93, 0);
        break;
      case 'farmer':
        b.box(pal.top, 0.5, 0.22, 0.31, 0, 0.83, 0);
        b.box(pal.trim, 0.51, 0.04, 0.315, 0, 0.73, 0);
        break;
      case 'woodcutter':
        b.box(pal.top, 0.5, 0.2, 0.31, 0, 0.84, 0);
        b.box(LEATHER, 0.51, 0.08, 0.32, 0, 0.93, 0);
        b.box(GOLD, 0.08, 0.08, 0.02, 0, 0.93, -0.165);
        break;
      case 'miner':
        b.box(pal.top, 0.49, 0.18, 0.3, 0, 0.85, 0);
        b.box(pal.trim, 0.5, 0.08, 0.31, 0, 0.93, 0);
        break;
      case 'builder':
        b.box(pal.top, 0.49, 0.18, 0.3, 0, 0.85, 0);
        b.box(LEATHER, 0.52, 0.09, 0.33, 0, 0.93, 0); // tool belt
        b.box(0x6a4a2c, 0.1, 0.17, 0.12, -0.27, 0.84, -0.02); // pouches
        b.box(0x6a4a2c, 0.1, 0.15, 0.12, 0.27, 0.85, 0.03);
        b.box(pal.trim, 0.08, 0.08, 0.02, 0, 0.93, -0.17);
        break;
      case 'guard':
        b.box(pal.top, 0.5, 0.28, 0.32, 0, 0.8, 0);
        b.box(DARK_STEEL, 0.2, 0.26, 0.03, -0.13, 0.8, -0.17); // tassets
        b.box(DARK_STEEL, 0.2, 0.26, 0.03, 0.13, 0.8, -0.17);
        b.box(STEEL, 0.46, 0.04, 0.035, 0, 0.7, -0.17);
        b.box(LEATHER, 0.52, 0.07, 0.33, 0, 0.94, 0);
        break;
    }
    return b.build();
  });
}

/** The seat of the trousers: all that is left of the hips under a worn outfit, which brings its own skirt. */
export function underHipsGeometry(role: Role): BufferGeometry {
  return cached(`underhips:${role}`, () => new BoxBatch().box(PAL[role].legs, 0.44, 0.2, 0.27, 0, 0.84, 0).build());
}

// ------------------------------------------------------------------ torso (pivot: waist)

export function torsoGeometry(role: Role): BufferGeometry {
  return cached(`torso:${role}`, () => {
    const pal = PAL[role];
    const b = new BoxBatch(0, -WAIST_Y, 0);
    const chestY = 1.18, front = -0.14;
    switch (role) {
      case 'chief':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(pal.trim, 0.12, 0.5, 0.03, 0.03, chestY, front); // gold lapel
        b.box(pal.trim, 0.54, 0.07, 0.31, 0, 1.41, 0); // mantle
        b.box(pal.trim, 0.49, 0.1, 0.3, 0, 0.96, 0); // sash
        b.box(0x2f8f6b, 0.09, 0.09, 0.04, -0.1, 0.96, -0.16); // jade seal
        break;
      case 'scribe':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(pal.under, 0.14, 0.4, 0.03, 0.02, 1.23, front); // white collar
        b.box(pal.trim, 0.49, 0.1, 0.3, 0, 0.96, 0);
        b.box(CREAM, 0.07, 0.07, 0.3, 0.26, 0.98, 0); // scroll tucked in the sash
        b.box(RED, 0.075, 0.075, 0.05, 0.26, 0.98, 0);
        break;
      case 'baker':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(CREAM, 0.3, 0.38, 0.03, 0, 1.16, front);
        b.box(CREAM, 0.05, 0.14, 0.28, -0.13, 1.39, 0); // straps
        b.box(CREAM, 0.05, 0.14, 0.28, 0.13, 1.39, 0);
        b.box(0xd9c79c, 0.49, 0.07, 0.3, 0, 0.96, 0);
        break;
      case 'blacksmith':
        b.box(pal.top, 0.48, 0.5, 0.28, 0, chestY, 0);
        b.box(pal.trim, 0.32, 0.4, 0.035, 0, 1.15, front - 0.005);
        b.box(pal.trim, 0.05, 0.16, 0.29, -0.14, 1.38, 0);
        b.box(pal.trim, 0.05, 0.16, 0.29, 0.14, 1.38, 0);
        break;
      case 'innkeeper':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(pal.under, 0.12, 0.3, 0.03, 0.02, 1.29, front);
        b.box(CREAM, 0.3, 0.26, 0.03, 0, 1.08, front - 0.005);
        b.box(CREAM, 0.49, 0.08, 0.3, 0, 0.96, 0);
        break;
      case 'farmer':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(pal.trim, 0.1, 0.28, 0.03, 0, 1.3, front); // open collar
        b.box(0x9a7a4a, 0.49, 0.06, 0.3, 0, 0.96, 0); // rope belt
        b.box(0xb08a52, 0.12, 0.12, 0.02, -0.12, 1.08, front); // patch
        break;
      case 'woodcutter':
        b.box(pal.under, 0.44, 0.5, 0.26, 0, chestY, 0);
        b.box(pal.top, 0.17, 0.5, 0.29, -0.155, chestY, 0); // vest panels
        b.box(pal.top, 0.17, 0.5, 0.29, 0.155, chestY, 0);
        b.box(pal.top, 0.46, 0.5, 0.05, 0, chestY, 0.12);
        b.box(pal.trim, 0.03, 0.5, 0.3, -0.07, chestY, 0);
        b.box(pal.trim, 0.03, 0.5, 0.3, 0.07, chestY, 0);
        break;
      case 'miner':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        b.box(pal.trim, 0.06, 0.5, 0.285, -0.12, chestY, 0); // braces
        b.box(pal.trim, 0.06, 0.5, 0.285, 0.12, chestY, 0);
        b.box(0xd8c27a, 0.1, 0.1, 0.02, 0, 1.25, front); // kerchief knot
        break;
      case 'builder':
        b.box(pal.under, 0.44, 0.5, 0.26, 0, chestY, 0);
        b.box(pal.top, 0.17, 0.5, 0.29, -0.155, chestY, 0);
        b.box(pal.top, 0.17, 0.5, 0.29, 0.155, chestY, 0);
        b.box(pal.top, 0.46, 0.5, 0.05, 0, chestY, 0.12);
        b.box(pal.trim, 0.47, 0.05, 0.295, 0, 1.03, 0); // hi-vis band
        break;
      case 'guard':
        b.box(pal.top, 0.46, 0.5, 0.27, 0, chestY, 0);
        for (let i = 0; i < 3; i++) b.box(i === 1 ? STEEL : DARK_STEEL, 0.48, 0.11, 0.29, 0, 1.03 + i * 0.15, 0); // lamellar rows
        b.box(STEEL, 0.22, 0.1, 0.32, -0.3, 1.43, 0); // pauldrons
        b.box(STEEL, 0.22, 0.1, 0.32, 0.3, 1.43, 0);
        b.box(RED, 0.3, 0.06, 0.28, 0, 1.44, 0); // neck scarf
        break;
    }
    return b.build();
  });
}

// ------------------------------------------------------------------ arms (pivot: shoulder; symmetric so both sides share it)

export function armGeometry(role: Role, skin: number): BufferGeometry {
  return cached(`arm:${role}:${skin}`, () => {
    const pal = PAL[role];
    const tone = SKIN_TONES[skin];
    const b = new BoxBatch();
    switch (pal.sleeve) {
      case 'robe':
        b.box(pal.top, 0.15, 0.34, 0.17, 0, -0.14, 0);
        b.box(pal.top, 0.19, 0.24, 0.23, 0, -0.38, 0.01);
        b.box(pal.trim, 0.195, 0.045, 0.235, 0, -0.5, 0.01);
        break;
      case 'shirt':
        b.box(pal.under, 0.15, 0.34, 0.17, 0, -0.14, 0);
        b.box(pal.under, 0.14, 0.2, 0.16, 0, -0.4, 0);
        b.box(pal.trim, 0.15, 0.05, 0.17, 0, -0.5, 0);
        break;
      case 'rolled':
        b.box(pal.under, 0.15, 0.3, 0.17, 0, -0.12, 0);
        b.box(pal.under, 0.165, 0.06, 0.185, 0, -0.28, 0); // rolled cuff
        b.box(tone, 0.11, 0.22, 0.12, 0, -0.42, 0);
        break;
      case 'bare':
        b.box(pal.top, 0.16, 0.18, 0.18, 0, -0.06, 0);
        b.box(tone, 0.13, 0.36, 0.14, 0, -0.33, 0);
        b.box(LEATHER, 0.14, 0.07, 0.15, 0, -0.47, 0); // wrist wraps
        break;
      case 'armor':
        b.box(pal.top, 0.15, 0.3, 0.17, 0, -0.14, 0);
        b.box(DARK_STEEL, 0.16, 0.22, 0.18, 0, -0.39, 0); // bracer
        break;
    }
    b.box(tone, 0.1, 0.1, 0.1, 0, HAND_Y, 0);
    return b.build();
  });
}

/** A bare arm and hand, for under the sleeves of a worn outfit. Smiths keep their wrist wraps. */
export function bareArmGeometry(role: Role, skin: number): BufferGeometry {
  return cached(`barearm:${role === 'blacksmith'}:${skin}`, () => {
    const tone = SKIN_TONES[skin];
    const b = new BoxBatch();
    b.box(tone, 0.13, 0.5, 0.14, 0, -0.26, 0);
    if (role === 'blacksmith') b.box(LEATHER, 0.14, 0.07, 0.15, 0, -0.47, 0);
    b.box(tone, 0.1, 0.1, 0.1, 0, HAND_Y, 0);
    return b.build();
  });
}

// ------------------------------------------------------------------ head + hat (pivot: neck)

/** Height of the top of the hat above the neck pivot (for name plate placement). */
export const HAT_TOP: Record<Role, number> = {
  chief: 0.62, scribe: 0.5, baker: 0.64, blacksmith: 0.4, innkeeper: 0.52, farmer: 0.58,
  woodcutter: 0.45, miner: 0.5, builder: 0.4, guard: 0.72,
};

/** Parts of the role's head to leave off: the hat (bare hair instead, e.g. under worn headgear) and the beard. */
export interface HeadBare {
  hat?: boolean;
  beard?: boolean;
}

export function headGeometry(role: Role, skin: number, hair: number, bare: HeadBare = {}): BufferGeometry {
  const hat = !bare.hat, beard = !bare.beard;
  return cached(`head:${role}:${skin}:${hair}:${hat ? '' : 'h'}${beard ? '' : 'b'}`, () => {
    const tone = SKIN_TONES[skin];
    const hairC = role === 'chief' ? GREY_HAIR : HAIR_TONES[hair];
    const b = new BoxBatch();
    b.box(tone, 0.3, 0.3, 0.3, 0, 0.17, 0);
    b.pair(INK, 0.05, 0.035, 0.02, 0.075, 0.19, -0.155); // eyes
    b.box(hairC, 0.34, 0.3, 0.09, 0, 0.19, 0.14); // back hair
    b.pair(hairC, 0.05, 0.2, 0.2, 0.165, 0.21, 0.06); // side locks
    if (!hat) b.box(hairC, 0.34, 0.08, 0.34, 0, 0.3, 0.005); // bare crown
    switch (role) {
      case 'chief':
        if (hat) {
          b.box(hairC, 0.34, 0.08, 0.34, 0, 0.3, 0.005);
          b.box(INK, 0.33, 0.16, 0.33, 0, 0.4, 0); // official hat: low front
          b.box(INK, 0.3, 0.16, 0.16, 0, 0.54, 0.08); // tall back
          b.pair(INK, 0.3, 0.035, 0.09, 0.31, 0.37, 0.1); // long side wings
          b.box(GOLD, 0.08, 0.08, 0.02, 0, 0.4, -0.17);
        }
        if (beard) {
          b.box(hairC, 0.2, 0.2, 0.06, 0, 0.0, -0.15); // beard
          b.box(hairC, 0.12, 0.12, 0.05, 0, -0.13, -0.14);
          b.box(hairC, 0.22, 0.04, 0.03, 0, 0.1, -0.16); // moustache
        }
        break;
      case 'scribe':
        if (!hat) break;
        b.box(hairC, 0.34, 0.08, 0.34, 0, 0.3, 0.005);
        b.box(0x1f2f5c, 0.3, 0.12, 0.3, 0, 0.39, 0); // scholar cap
        b.box(0x1f2f5c, 0.42, 0.03, 0.42, 0, 0.465, 0); // flat board
        b.pair(0x1f2f5c, 0.05, 0.26, 0.02, 0.08, 0.26, 0.2); // ribbons
        b.box(GOLD, 0.05, 0.05, 0.05, 0, 0.5, 0);
        break;
      case 'baker':
        if (!hat) break;
        b.box(WHITE, 0.33, 0.1, 0.33, 0, 0.36, 0); // toque band
        b.box(WHITE, 0.42, 0.2, 0.42, 0, 0.51, 0); // puffed crown
        b.box(0xe4e0d4, 0.3, 0.04, 0.3, 0, 0.62, 0);
        break;
      case 'blacksmith':
        if (hat) {
          b.box(hairC, 0.34, 0.1, 0.34, 0, 0.34, 0.005);
          b.box(0x8f2a22, 0.35, 0.09, 0.35, 0, 0.29, 0); // bandana
          b.box(0x8f2a22, 0.1, 0.1, 0.06, 0.06, 0.28, 0.2);
          b.box(0x8f2a22, 0.06, 0.16, 0.03, 0.08, 0.18, 0.21);
        }
        if (beard) b.box(hairC, 0.24, 0.1, 0.05, 0, 0.05, -0.15); // short beard
        break;
      case 'innkeeper':
        if (!hat) break;
        b.box(hairC, 0.34, 0.13, 0.34, 0, 0.31, 0.005);
        b.box(hairC, 0.16, 0.14, 0.16, 0, 0.44, 0.03); // bun
        b.box(0x4fbf9c, 0.36, 0.035, 0.035, 0, 0.44, 0.03); // jade pin
        b.box(0xd9452e, 0.05, 0.05, 0.05, 0.17, 0.44, 0.03);
        break;
      case 'farmer':
        if (!hat) break;
        b.box(STRAW_DARK, 0.78, 0.035, 0.78, 0, 0.355, 0); // conical straw hat, stepped
        b.box(STRAW, 0.62, 0.05, 0.62, 0, 0.395, 0);
        b.box(STRAW, 0.44, 0.05, 0.44, 0, 0.445, 0);
        b.box(STRAW, 0.26, 0.05, 0.26, 0, 0.495, 0);
        b.box(STRAW_DARK, 0.1, 0.05, 0.1, 0, 0.545, 0);
        b.box(LEATHER, 0.02, 0.26, 0.02, -0.16, 0.2, -0.1); // chin cord
        b.box(LEATHER, 0.02, 0.26, 0.02, 0.16, 0.2, -0.1);
        break;
      case 'woodcutter':
        if (hat) {
          b.box(0x6b4a30, 0.36, 0.13, 0.36, 0, 0.375, 0); // fur cap
          b.box(0xc9b596, 0.39, 0.08, 0.39, 0, 0.3, 0); // fur trim
          b.pair(0xc9b596, 0.06, 0.16, 0.16, 0.185, 0.2, 0.04); // ear flaps
        }
        if (beard) b.box(hairC, 0.2, 0.08, 0.05, 0, 0.05, -0.15);
        break;
      case 'miner':
        if (!hat) break;
        b.box(0xc9a83a, 0.36, 0.11, 0.36, 0, 0.36, 0); // helmet
        b.box(0xc9a83a, 0.28, 0.08, 0.28, 0, 0.45, 0);
        b.box(0xa88a2c, 0.4, 0.03, 0.14, 0, 0.31, -0.2); // brim
        b.box(INK, 0.1, 0.1, 0.05, 0, 0.39, -0.19); // lamp housing
        b.box(0xfff3b0, 0.07, 0.07, 0.03, 0, 0.39, -0.22); // lamp
        break;
      case 'builder':
        if (!hat) break;
        b.box(hairC, 0.34, 0.13, 0.34, 0, 0.32, 0.005);
        b.box(0xf5c832, 0.35, 0.075, 0.35, 0, 0.285, 0); // yellow headband
        b.box(0xf5c832, 0.1, 0.09, 0.05, -0.06, 0.28, 0.2);
        b.box(0xf5c832, 0.05, 0.2, 0.025, -0.1, 0.16, 0.21); // tails
        b.box(0xf5c832, 0.05, 0.15, 0.025, -0.03, 0.18, 0.215);
        break;
      case 'guard':
        if (!hat) break;
        b.box(STEEL, 0.36, 0.13, 0.36, 0, 0.365, 0); // helmet
        b.box(STEEL, 0.26, 0.08, 0.26, 0, 0.46, 0);
        b.box(DARK_STEEL, 0.38, 0.035, 0.38, 0, 0.3, 0);
        b.box(DARK_STEEL, 0.36, 0.18, 0.05, 0, 0.16, 0.19); // neck guard
        b.pair(DARK_STEEL, 0.04, 0.16, 0.14, 0.175, 0.17, -0.02); // cheek guards
        b.box(RED, 0.06, 0.2, 0.28, 0, 0.6, 0.02); // crest
        b.box(RED, 0.06, 0.1, 0.1, 0, 0.56, 0.2);
        break;
    }
    return b.build();
  });
}

// ------------------------------------------------------------------ tools (pivot: right hand; shaft along Z, head toward -Z)

export interface ToolSpec {
  geometry: BufferGeometry;
  /** Extra emissive-gold mesh (builders' hammer head), or null. */
  glow: BufferGeometry | null;
  /** Long tools (staff, spear, hoe, peel) are held vertical at rest. */
  upright: boolean;
  /** Distance from the grip to the working end along -Z. */
  tip: number;
}

export type ToolKind =
  | 'staff' | 'brush' | 'peel' | 'smithHammer' | 'ladle' | 'hoe' | 'scythe' | 'axe' | 'pick' | 'goldHammer' | 'spear';

export const ROLE_TOOL: Record<Role, ToolKind> = {
  chief: 'staff', scribe: 'brush', baker: 'peel', blacksmith: 'smithHammer', innkeeper: 'ladle', farmer: 'hoe',
  woodcutter: 'axe', miner: 'pick', builder: 'goldHammer', guard: 'spear',
};

const toolCache = new Map<ToolKind, ToolSpec>();

/** A shaft from z = back (behind the grip) to z = -front. */
function shaft(b: BoxBatch, color: number, thick: number, back: number, front: number): void {
  b.box(color, thick, thick, back + front, 0, 0, (back - front) / 2);
}

export function toolSpec(kind: ToolKind): ToolSpec {
  let spec = toolCache.get(kind);
  if (spec) return spec;
  const b = new BoxBatch();
  let glow: BufferGeometry | null = null;
  let upright = false;
  let tip = 0.5;
  switch (kind) {
    case 'staff':
      shaft(b, DARK_WOOD, 0.05, 0.8, 0.95);
      b.box(GOLD, 0.1, 0.1, 0.1, 0, 0, -1.0);
      b.box(0x2f8f6b, 0.07, 0.07, 0.07, 0, 0, -1.08);
      b.box(RED, 0.04, 0.04, 0.16, 0.05, -0.03, -0.86);
      upright = true;
      tip = 1.05;
      break;
    case 'brush':
      shaft(b, DARK_WOOD, 0.03, 0.06, 0.22);
      b.box(INK, 0.04, 0.04, 0.07, 0, 0, -0.25);
      tip = 0.28;
      break;
    case 'peel':
      shaft(b, WOOD, 0.045, 0.45, 0.85);
      b.box(0xb98a55, 0.3, 0.03, 0.34, 0, 0, -1.0);
      upright = true;
      tip = 1.1;
      break;
    case 'smithHammer':
      shaft(b, DARK_WOOD, 0.05, 0.1, 0.42);
      b.box(IRON, 0.14, 0.26, 0.14, 0, 0, -0.45);
      b.box(DARK_STEEL, 0.145, 0.05, 0.145, 0, -0.12, -0.45);
      tip = 0.48;
      break;
    case 'ladle':
      shaft(b, WOOD, 0.035, 0.05, 0.38);
      b.box(DARK_WOOD, 0.11, 0.08, 0.11, 0, -0.03, -0.42);
      tip = 0.45;
      break;
    case 'hoe':
      shaft(b, WOOD, 0.045, 0.6, 1.0);
      b.box(DARK_STEEL, 0.22, 0.2, 0.04, 0, -0.1, -1.0);
      upright = true;
      tip = 1.0;
      break;
    case 'scythe':
      shaft(b, WOOD, 0.045, 0.5, 0.9);
      b.box(WOOD, 0.045, 0.12, 0.045, 0, -0.06, 0.1); // grip peg
      b.box(STEEL, 0.34, 0.03, 0.1, -0.17, -0.02, -0.9); // blade sweeps to the left
      b.box(STEEL, 0.2, 0.03, 0.07, -0.42, -0.02, -0.86);
      b.box(0xdfe5ec, 0.12, 0.03, 0.05, -0.56, -0.02, -0.82);
      upright = true;
      tip = 0.9;
      break;
    case 'axe':
      shaft(b, WOOD, 0.05, 0.15, 0.62);
      b.box(DARK_STEEL, 0.24, 0.09, 0.2, -0.12, 0, -0.55);
      b.box(0xdfe5ec, 0.06, 0.1, 0.28, -0.26, 0, -0.55); // bright edge, leading the swing
      b.box(DARK_STEEL, 0.08, 0.09, 0.12, 0.04, 0, -0.55);
      tip = 0.58;
      break;
    case 'pick':
      shaft(b, WOOD, 0.05, 0.15, 0.66);
      b.box(DARK_STEEL, 0.07, 0.36, 0.07, 0, 0, -0.62);
      b.box(DARK_STEEL, 0.05, 0.14, 0.055, 0, 0.24, -0.6);
      b.box(DARK_STEEL, 0.05, 0.14, 0.055, 0, -0.24, -0.6);
      b.box(STEEL, 0.035, 0.08, 0.04, 0, 0.34, -0.585);
      b.box(STEEL, 0.035, 0.08, 0.04, 0, -0.34, -0.585);
      tip = 0.66;
      break;
    case 'goldHammer': {
      shaft(b, DARK_WOOD, 0.05, 0.1, 0.46);
      b.box(LEATHER, 0.06, 0.06, 0.14, 0, 0, 0.0);
      const g = new BoxBatch();
      g.box(GOLD, 0.16, 0.3, 0.16, 0, 0, -0.5);
      g.box(GOLD, 0.19, 0.06, 0.19, 0, 0.13, -0.5);
      g.box(GOLD, 0.19, 0.06, 0.19, 0, -0.13, -0.5);
      glow = g.build();
      tip = 0.52;
      break;
    }
    case 'spear':
      shaft(b, DARK_WOOD, 0.045, 0.8, 1.12);
      b.box(STEEL, 0.07, 0.03, 0.26, 0, 0, -1.24);
      b.box(0xdfe5ec, 0.035, 0.03, 0.1, 0, 0, -1.4);
      b.box(RED, 0.1, 0.1, 0.1, 0, 0, -1.07);
      b.box(RED, 0.06, 0.06, 0.12, 0, -0.05, -0.98);
      upright = true;
      tip = 1.4;
      break;
  }
  spec = { geometry: b.build(), glow, upright, tip };
  toolCache.set(kind, spec);
  return spec;
}

// ------------------------------------------------------------------ carried loads (pivot: load centre)

export function carryGeometry(good: Good): BufferGeometry {
  return cached(`carry:${good}`, () => {
    const b = new BoxBatch();
    switch (good) {
      case 'grain': // wheat sack
        b.box(0xc9ad74, 0.36, 0.3, 0.26, 0, 0, 0);
        b.box(0xb4975f, 0.16, 0.08, 0.16, 0, 0.18, 0);
        b.box(0x8a6a3a, 0.18, 0.03, 0.18, 0, 0.14, 0);
        b.box(0xe9c94f, 0.05, 0.12, 0.05, -0.05, 0.27, 0.02); // ears of wheat
        b.box(0xe9c94f, 0.05, 0.1, 0.05, 0.05, 0.26, -0.03);
        break;
      case 'bread': // basket of loaves
        b.box(0x9a6b3a, 0.4, 0.14, 0.3, 0, -0.05, 0);
        b.box(0x7c5229, 0.42, 0.03, 0.32, 0, 0.02, 0);
        b.box(0xdba24f, 0.16, 0.1, 0.22, -0.1, 0.07, 0);
        b.box(0xe6b25c, 0.16, 0.1, 0.22, 0.09, 0.08, 0.01);
        b.box(0xc98d3e, 0.14, 0.08, 0.14, 0, 0.14, -0.02);
        break;
      case 'wood': // log bundle
        for (let i = 0; i < 3; i++) {
          const x = 0, y = i === 2 ? 0.07 : -0.05, z = i === 0 ? -0.07 : i === 1 ? 0.07 : 0;
          b.box(0x6d4526, 0.54, 0.13, 0.13, x, y, z);
          b.box(0xd9b98a, 0.02, 0.1, 0.1, 0.275, y, z);
          b.box(0xd9b98a, 0.02, 0.1, 0.1, -0.275, y, z);
        }
        b.box(0x9a7a4a, 0.04, 0.3, 0.3, -0.12, 0, 0); // rope
        b.box(0x9a7a4a, 0.04, 0.3, 0.3, 0.12, 0, 0);
        break;
      case 'ore': // crate of ore
        b.box(0x5a4028, 0.38, 0.2, 0.28, 0, -0.04, 0);
        b.box(0x3d2c1c, 0.4, 0.04, 0.3, 0, 0.05, 0);
        b.box(0x4a4a52, 0.14, 0.12, 0.14, -0.1, 0.1, 0.02);
        b.box(0x3a3a42, 0.16, 0.14, 0.14, 0.08, 0.11, -0.02);
        b.box(0xb5673a, 0.06, 0.06, 0.06, -0.04, 0.17, 0.05); // rust flecks
        b.box(0xb5673a, 0.05, 0.05, 0.05, 0.12, 0.19, -0.04);
        break;
      case 'iron': // ingots
        b.box(0x8f97a4, 0.34, 0.08, 0.14, 0, -0.06, -0.08);
        b.box(0x8f97a4, 0.34, 0.08, 0.14, 0, -0.06, 0.08);
        b.box(0xb4bcc8, 0.34, 0.08, 0.14, 0, 0.03, 0);
        break;
      case 'tools': // wrapped bundle of tools
        b.box(0x8a7a5a, 0.3, 0.2, 0.22, 0, 0, 0);
        b.box(0x5c4f38, 0.32, 0.04, 0.24, 0, 0, 0);
        b.box(WOOD, 0.05, 0.05, 0.5, -0.08, 0.1, 0);
        b.box(WOOD, 0.05, 0.05, 0.46, 0.07, 0.1, 0);
        b.box(DARK_STEEL, 0.14, 0.05, 0.12, -0.08, 0.1, -0.24);
        b.box(DARK_STEEL, 0.05, 0.16, 0.06, 0.07, 0.1, -0.22);
        break;
      case 'shards': // tray of spirit shards
        b.box(0x5a4028, 0.32, 0.1, 0.24, 0, -0.06, 0);
        b.box(0x7fe9f0, 0.08, 0.16, 0.08, -0.08, 0.06, 0);
        b.box(0xa8f4ff, 0.07, 0.22, 0.07, 0.04, 0.09, 0.03);
        b.box(0x5fd0e0, 0.06, 0.12, 0.06, 0.1, 0.04, -0.05);
        break;
    }
    return b.build();
  });
}

// ------------------------------------------------------------------ canvas textures (lazy; null without a DOM)

function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  return g ? { canvas, g } : null;
}

function finish(canvas: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  return tex;
}

export const PLATE_ASPECT = 320 / 96;
const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const plateCache = new Map<string, CanvasTexture>();

/** Name plate: bold name, small-caps role, dark pill with a role-coloured accent. */
export function plateTexture(name: string, role: Role, title?: string): CanvasTexture | null {
  const key = `${role}|${name}|${title ?? ''}`;
  const hit = plateCache.get(key);
  if (hit) return hit;
  const made = makeCanvas(320, 96);
  if (!made) return null;
  const { canvas, g } = made;
  const accent = hex(ROLE_COLOR[role]);
  roundRect(g, 4, 6, 312, 84, 22);
  g.fillStyle = 'rgba(12, 14, 20, 0.76)';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  g.stroke();
  // accent: a bar under the name
  g.fillStyle = accent;
  roundRect(g, 110, 51, 100, 3, 1.5);
  g.fill();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 34;
  g.font = `700 ${size}px ${FONT}`;
  while (size > 18 && g.measureText(name).width > 284) {
    size -= 2;
    g.font = `700 ${size}px ${FONT}`;
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.6)';
  g.fillText(name, 160, 32);
  g.fillStyle = '#f6f2e8';
  g.fillText(name, 160, 30);

  // role in spaced small caps
  const label = (title ?? ROLE_LABEL[role]).toUpperCase();
  g.font = `700 17px ${FONT}`;
  const gap = 2.6;
  let width = 0;
  for (let i = 0; i < label.length; i++) width += g.measureText(label[i]).width + gap;
  let x = 160 - (width - gap) / 2;
  g.textAlign = 'left';
  g.fillStyle = accent;
  for (let i = 0; i < label.length; i++) {
    g.fillText(label[i], x, 71);
    x += g.measureText(label[i]).width + gap;
  }

  const tex = finish(canvas);
  plateCache.set(key, tex);
  return tex;
}

export type EmoteKind =
  | 'zzz' | 'alert' | 'blocked' | 'hungry' | 'bread' | 'coin' | 'hammer' | 'tool' | 'hurt' | 'happy' | 'question';

const emoteCache = new Map<EmoteKind, CanvasTexture>();

/** A speech bubble with a simple hand-drawn pictogram (no emoji fonts, no assets). */
export function emoteTexture(kind: EmoteKind): CanvasTexture | null {
  const hit = emoteCache.get(kind);
  if (hit) return hit;
  const made = makeCanvas(96, 96);
  if (!made) return null;
  const { canvas, g } = made;
  const cx = 48, cy = 42;

  // bubble + tail
  g.fillStyle = kind === 'alert' || kind === 'hurt' ? '#fff4d6' : '#fbf8f0';
  g.strokeStyle = '#1b1a20';
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(38, 74);
  g.lineTo(48, 92);
  g.lineTo(58, 74);
  g.closePath();
  g.stroke();
  g.fill();
  g.beginPath();
  g.arc(cx, cy, 37, 0, Math.PI * 2);
  g.stroke();
  g.fill();
  g.beginPath(); // hide the seam between tail and bubble
  g.moveTo(40, 72);
  g.lineTo(48, 88);
  g.lineTo(56, 72);
  g.closePath();
  g.fill();

  g.lineCap = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  switch (kind) {
    case 'zzz':
      g.fillStyle = '#4a78c8';
      g.font = `800 30px ${FONT}`;
      g.fillText('Z', cx + 10, cy - 12);
      g.font = `800 22px ${FONT}`;
      g.fillText('z', cx - 4, cy + 6);
      g.font = `800 16px ${FONT}`;
      g.fillText('z', cx - 16, cy + 18);
      break;
    case 'alert':
      g.fillStyle = '#d9342a';
      roundRect(g, cx - 6, cy - 26, 12, 34, 5);
      g.fill();
      g.beginPath();
      g.arc(cx, cy + 20, 7, 0, Math.PI * 2);
      g.fill();
      break;
    case 'question':
      g.fillStyle = '#3a6fd0';
      g.font = `800 52px ${FONT}`;
      g.fillText('?', cx, cy + 3);
      break;
    case 'blocked': // no-entry sign over a little wall
      g.fillStyle = '#9a6b4a';
      g.fillRect(cx - 18, cy - 4, 36, 18);
      g.strokeStyle = '#5a3a22';
      g.lineWidth = 2;
      g.strokeRect(cx - 18, cy - 4, 36, 18);
      g.beginPath();
      g.moveTo(cx - 18, cy + 5);
      g.lineTo(cx + 18, cy + 5);
      g.moveTo(cx, cy - 4);
      g.lineTo(cx, cy + 5);
      g.moveTo(cx - 9, cy + 5);
      g.lineTo(cx - 9, cy + 14);
      g.moveTo(cx + 9, cy + 5);
      g.lineTo(cx + 9, cy + 14);
      g.stroke();
      g.strokeStyle = '#d9342a';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(cx, cy, 25, 0, Math.PI * 2);
      g.moveTo(cx - 18, cy - 18);
      g.lineTo(cx + 18, cy + 18);
      g.stroke();
      break;
    case 'hungry': // empty bowl + chopsticks
      g.strokeStyle = '#7a5a3a';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(cx - 6, cy - 26);
      g.lineTo(cx + 10, cy - 2);
      g.moveTo(cx + 4, cy - 28);
      g.lineTo(cx + 16, cy - 4);
      g.stroke();
      g.fillStyle = '#e8e2d4';
      g.strokeStyle = '#1b1a20';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, 24, 0, Math.PI);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#4a78c8';
      g.fillRect(cx - 24, cy + 3, 48, 4);
      g.fillStyle = '#1b1a20';
      g.fillRect(cx - 9, cy + 23, 18, 4);
      break;
    case 'bread': // loaf with score marks
      g.fillStyle = '#d99a45';
      g.strokeStyle = '#8a5a22';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(cx, cy + 2, 27, 17, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = '#f3d08a';
      g.lineWidth = 4;
      for (let i = -1; i <= 1; i++) {
        g.beginPath();
        g.moveTo(cx + i * 13 - 4, cy - 7);
        g.lineTo(cx + i * 13 + 4, cy + 7);
        g.stroke();
      }
      break;
    case 'coin': // cash coin with a square hole
      g.fillStyle = '#e9b949';
      g.strokeStyle = '#8a6a14';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, 23, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = '#f8e08a';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, 17, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#fbf8f0';
      g.strokeStyle = '#8a6a14';
      g.lineWidth = 3;
      g.fillRect(cx - 7, cy - 7, 14, 14);
      g.strokeRect(cx - 7, cy - 7, 14, 14);
      break;
    case 'hammer':
    case 'tool': {
      g.save();
      g.translate(cx, cy);
      g.rotate(-Math.PI / 4);
      g.fillStyle = '#8a5a33';
      g.strokeStyle = '#1b1a20';
      g.lineWidth = 2.5;
      g.fillRect(-4, -12, 8, 40);
      g.strokeRect(-4, -12, 8, 40);
      if (kind === 'hammer') {
        g.fillStyle = '#e9b949';
        g.fillRect(-19, -26, 38, 18);
        g.strokeRect(-19, -26, 38, 18);
      } else {
        // axe head
        g.fillStyle = '#9aa3b0';
        g.beginPath();
        g.moveTo(-4, -24);
        g.lineTo(-22, -30);
        g.lineTo(-26, -14);
        g.lineTo(-22, 0);
        g.lineTo(-4, -6);
        g.closePath();
        g.fill();
        g.stroke();
      }
      g.restore();
      if (kind === 'tool') {
        g.fillStyle = '#d9342a';
        g.font = `800 26px ${FONT}`;
        g.fillText('?', cx + 20, cy + 18);
      }
      break;
    }
    case 'hurt': { // jagged burst
      g.fillStyle = '#d9342a';
      g.strokeStyle = '#7a1410';
      g.lineWidth = 2.5;
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? 27 : 12;
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#fff4d6';
      g.fillRect(cx - 3, cy - 10, 6, 12);
      g.fillRect(cx - 3, cy + 5, 6, 6);
      break;
    }
    case 'happy':
      g.fillStyle = '#f2c230';
      g.strokeStyle = '#8a6a14';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, 24, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#1b1a20';
      g.fillRect(cx - 12, cy - 9, 6, 8);
      g.fillRect(cx + 6, cy - 9, 6, 8);
      g.strokeStyle = '#1b1a20';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy + 2, 13, Math.PI * 0.15, Math.PI * 0.85);
      g.stroke();
      break;
  }

  const tex = finish(canvas);
  emoteCache.set(kind, tex);
  return tex;
}
