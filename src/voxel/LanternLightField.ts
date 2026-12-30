/**
 * LanternLightField — the light every lantern, crystal and fire throws on the voxels around it,
 * baked into one low-resolution 3D texture that the chunk shader samples by world position.
 *
 * A pool of real PointLights can only cover the few lanterns nearest the camera, so the ground
 * under every other lantern stayed dark until the player walked up and the light "switched on".
 * The field has no such limit: all lanterns light their surroundings at any distance, and it
 * only changes when a lantern is placed or destroyed.
 *
 * A field covers a box of the world (`origin` + size). In a world no larger than
 * LIGHT_WINDOW that box is the whole world; in a larger one it is a window that follows the
 * camera (see LanternGlow), so the texture never grows with the world.
 */
import * as THREE from 'three';

/** World blocks per field texel. */
export const FIELD_CELL = 2;
/** Light (per channel) the field saturates toward where many lanterns overlap. */
export const FIELD_MAX = 2;
/** Reach of one lantern, in blocks. */
export const LIGHT_RADIUS = 10;
/**
 * Decay exponent that marks the pooled lantern PointLights. The chunk shader ignores point lights
 * with this decay (the field already lights the voxels); avatars and props still receive them.
 */
export const LANTERN_LIGHT_DECAY = 1.5;

/** Distance falloff of one lantern: inverse-power, windowed to reach zero at LIGHT_RADIUS. */
export function lanternFalloff(d: number): number {
  if (d >= LIGHT_RADIUS) return 0;
  const w = 1 - (d / LIGHT_RADIUS) ** 4;
  return (w * w) / Math.max(d, 1) ** 1.5;
}

/** Largest box one field covers, in voxels (X, Y, Z). Smaller worlds are covered whole. */
export const LIGHT_WINDOW: readonly [number, number, number] = [320, 64, 320];
/** Where a window is smaller than the world its light fades out over this many voxels at the faces. */
export const LIGHT_WINDOW_FADE = 16;

/** Uniforms every reader of the light volume shares. Mutate `.value`, never replace the objects. */
export interface LightVolumeUniforms {
  /** Baked lantern light (LanternLightField) of the current window. */
  uLightVol: { value: THREE.Data3DTexture };
  /** World position of the window's minimum corner, and 1 / its size. */
  uLightVolOrigin: { value: THREE.Vector3 };
  uLightVolInv: { value: THREE.Vector3 };
  /** Per axis: how fast the light fades in from a face (in window fractions; huge = hard edge). */
  uLightVolEdge: { value: THREE.Vector3 };
  /** The window being faded out after a re-bake, and how far the cross-fade is (1 = done). */
  uLightVolPrev: { value: THREE.Data3DTexture };
  uLightVolPrevOrigin: { value: THREE.Vector3 };
  uLightVolBlend: { value: number };
  /** Strength of the lantern light (0 by day). */
  uLantern: { value: number };
}

export const LIGHT_VOLUME_KEYS = [
  'uLightVol', 'uLightVolOrigin', 'uLightVolInv', 'uLightVolEdge', 'uLightVolPrev', 'uLightVolPrevOrigin', 'uLightVolBlend', 'uLantern',
] as const satisfies readonly (keyof LightVolumeUniforms)[];

/** A 1-texel dark volume: valid defaults for a material used without a world. */
export function createLightVolumeUniforms(): LightVolumeUniforms {
  const vol = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  vol.needsUpdate = true;
  return {
    uLightVol: { value: vol },
    uLightVolOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uLightVolInv: { value: new THREE.Vector3(1, 1, 1) },
    uLightVolEdge: { value: new THREE.Vector3(1e6, 1e6, 1e6) },
    uLightVolPrev: { value: vol },
    uLightVolPrevOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uLightVolBlend: { value: 1 },
    uLantern: { value: 0 },
  };
}

/** The light-volume uniform objects of a larger uniform set, for `Object.assign(shader.uniforms, ...)`. */
export function pickLightVolumeUniforms(u: LightVolumeUniforms): LightVolumeUniforms {
  const out = {} as Record<string, unknown>;
  for (const k of LIGHT_VOLUME_KEYS) out[k] = u[k];
  return out as unknown as LightVolumeUniforms;
}

/**
 * Fragment declarations: `lanternVolume(worldPos)` is the decoded light (0..1 per channel,
 * multiply by FIELD_MAX * uLantern). While a re-baked window fades in, the old one fades out.
 */
export const LIGHT_VOLUME_PARS_FRAGMENT = /* glsl */ `
uniform highp sampler3D uLightVol;
uniform highp sampler3D uLightVolPrev;
uniform vec3 uLightVolOrigin;
uniform vec3 uLightVolPrevOrigin;
uniform vec3 uLightVolInv;
uniform vec3 uLightVolEdge;
uniform float uLightVolBlend;
uniform float uLantern;
vec3 lanternVolumeAt(highp sampler3D vol, vec3 p) {
  vec3 lvE = clamp(min(p, 1.0 - p) * uLightVolEdge, 0.0, 1.0);
  vec3 lvC = texture(vol, p).rgb;
  return lvC * lvC * (lvE.x * lvE.y * lvE.z);
}
vec3 lanternVolume(vec3 worldPos) {
  vec3 lvA = lanternVolumeAt(uLightVol, (worldPos - uLightVolOrigin) * uLightVolInv);
  if (uLightVolBlend < 1.0) lvA = mix(lanternVolumeAt(uLightVolPrev, (worldPos - uLightVolPrevOrigin) * uLightVolInv), lvA, uLightVolBlend);
  return lvA;
}
`;

export class LanternLightField {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly texture: THREE.Data3DTexture;
  /** World position of texel (0, 0, 0)'s minimum corner. Multiples of FIELD_CELL. */
  originX = 0;
  originY = 0;
  originZ = 0;
  /** Linear light sums, rgb per texel. */
  private readonly sum: Float32Array;
  /** Encoded texels (rgba8): sqrt of the saturated light, so dim light keeps its precision. */
  private readonly bytes: Uint8Array;

  /** A field covering `size` voxels from `origin` (default: from the world origin). */
  constructor(sizeX: number, sizeY: number, sizeZ: number) {
    this.nx = Math.ceil(sizeX / FIELD_CELL);
    this.ny = Math.ceil(sizeY / FIELD_CELL);
    this.nz = Math.ceil(sizeZ / FIELD_CELL);
    const n = this.nx * this.ny * this.nz;
    this.sum = new Float32Array(n * 3);
    this.bytes = new Uint8Array(n * 4);
    this.texture = new THREE.Data3DTexture(this.bytes, this.nx, this.ny, this.nz);
    this.texture.format = THREE.RGBAFormat;
    this.texture.type = THREE.UnsignedByteType;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = this.texture.wrapR = THREE.ClampToEdgeWrapping;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  /** Voxels covered along each axis. */
  get sizeX(): number {
    return this.nx * FIELD_CELL;
  }

  get sizeY(): number {
    return this.ny * FIELD_CELL;
  }

  get sizeZ(): number {
    return this.nz * FIELD_CELL;
  }

  /** Empty the field and move it. The caller adds the lights of the new box. */
  reset(originX = 0, originY = 0, originZ = 0): void {
    this.originX = originX;
    this.originY = originY;
    this.originZ = originZ;
    this.clear();
  }

  clear(): void {
    this.sum.fill(0);
    this.bytes.fill(0);
    this.texture.needsUpdate = true;
  }

  /** Can a light at this world position reach any texel of the field? */
  reaches(x: number, y: number, z: number): boolean {
    const R = LIGHT_RADIUS;
    const lx = x - this.originX, ly = y - this.originY, lz = z - this.originZ;
    return lx > -R && ly > -R && lz > -R && lx < this.sizeX + R && ly < this.sizeY + R && lz < this.sizeZ + R;
  }

  /** Add (sign 1) or remove (sign -1) one light at a world position. */
  add(x: number, y: number, z: number, r: number, g: number, b: number, sign = 1): void {
    const C = FIELD_CELL, R = LIGHT_RADIUS;
    x -= this.originX;
    y -= this.originY;
    z -= this.originZ;
    const i0 = Math.max(0, Math.floor((x - R) / C)), i1 = Math.min(this.nx - 1, Math.floor((x + R) / C));
    const j0 = Math.max(0, Math.floor((y - R) / C)), j1 = Math.min(this.ny - 1, Math.floor((y + R) / C));
    const k0 = Math.max(0, Math.floor((z - R) / C)), k1 = Math.min(this.nz - 1, Math.floor((z + R) / C));
    if (i0 > i1 || j0 > j1 || k0 > k1) return;
    const sum = this.sum, bytes = this.bytes;
    for (let k = k0; k <= k1; k++) {
      const dz = (k + 0.5) * C - z;
      for (let j = j0; j <= j1; j++) {
        const dy = (j + 0.5) * C - y;
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * C - x;
          const f = lanternFalloff(Math.sqrt(dx * dx + dy * dy + dz * dz)) * sign;
          if (f === 0) continue;
          const t = i + this.nx * (j + this.ny * k);
          for (let c = 0; c < 3; c++) {
            let v = sum[t * 3 + c] + f * (c === 0 ? r : c === 1 ? g : b);
            if (v < 1e-4) v = 0; // removing a light must leave true darkness, not float residue
            sum[t * 3 + c] = v;
            bytes[t * 4 + c] = Math.round(Math.sqrt(1 - Math.exp(-v / FIELD_MAX)) * 255);
          }
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  /** Decoded light at the texel containing a world position (what the shader sees, unfiltered). */
  sample(x: number, y: number, z: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
    const i = Math.floor((x - this.originX) / FIELD_CELL), j = Math.floor((y - this.originY) / FIELD_CELL), k = Math.floor((z - this.originZ) / FIELD_CELL);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return (out[0] = out[1] = out[2] = 0), out;
    const t = (i + this.nx * (j + this.ny * k)) * 4;
    for (let c = 0; c < 3; c++) {
      const e = this.bytes[t + c] / 255;
      out[c] = e * e * FIELD_MAX;
    }
    return out;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
