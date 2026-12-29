/**
 * LanternLightField — the light every lantern, crystal and fire throws on the voxels around it,
 * baked into one low-resolution 3D texture that the chunk shader samples by world position.
 *
 * A pool of real PointLights can only cover the few lanterns nearest the camera, so the ground
 * under every other lantern stayed dark until the player walked up and the light "switched on".
 * The field has no such limit: all lanterns light their surroundings at any distance, and it
 * only changes when a lantern is placed or destroyed.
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

export class LanternLightField {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly texture: THREE.Data3DTexture;
  /** Linear light sums, rgb per texel. */
  private readonly sum: Float32Array;
  /** Encoded texels (rgba8): sqrt of the saturated light, so dim light keeps its precision. */
  private readonly bytes: Uint8Array;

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

  clear(): void {
    this.sum.fill(0);
    this.bytes.fill(0);
    this.texture.needsUpdate = true;
  }

  /** Add (sign 1) or remove (sign -1) one light at a world position. */
  add(x: number, y: number, z: number, r: number, g: number, b: number, sign = 1): void {
    const C = FIELD_CELL, R = LIGHT_RADIUS;
    const i0 = Math.max(0, Math.floor((x - R) / C)), i1 = Math.min(this.nx - 1, Math.floor((x + R) / C));
    const j0 = Math.max(0, Math.floor((y - R) / C)), j1 = Math.min(this.ny - 1, Math.floor((y + R) / C));
    const k0 = Math.max(0, Math.floor((z - R) / C)), k1 = Math.min(this.nz - 1, Math.floor((z + R) / C));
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
    const i = Math.floor(x / FIELD_CELL), j = Math.floor(y / FIELD_CELL), k = Math.floor(z / FIELD_CELL);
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
