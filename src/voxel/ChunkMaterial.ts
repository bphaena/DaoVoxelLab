/**
 * Chunk materials — Lambert/Phong with a few injected lines of GLSL:
 *   - per-voxel colour weathering from a hash of the voxel cell (survives greedy merging),
 *   - thin darkened seams between voxels that fade with distance (crisp, never flat),
 *   - baked per-vertex ambient occlusion,
 *   - emissive blocks (lanterns, paper screens) scaled by a day/night uniform,
 *   - 16x16 block tiles from one array texture (`textures/`): detail, warm / cool drift, the
 *     paper screens' lattice and each tile's own seams, at no extra vertex, quad or draw call,
 *   - gently rippling, fresnel-tinted water.
 */
import * as THREE from 'three';
import { FIELD_MAX, LANTERN_LIGHT_DECAY, LIGHT_VOLUME_PARS_FRAGMENT, createLightVolumeUniforms, type LightVolumeUniforms } from './LanternLightField';
import { TILE_SAMPLING, buildTileAtlas } from './textures/atlas';
import { TILE_LAYERS, TILE_NEUTRAL, TILE_SIZE, WARM_COOL } from './textures/tiles';

export interface ChunkMaterials {
  opaque: THREE.MeshLambertMaterial;
  water: THREE.MeshPhongMaterial;
  /** The block tiles (16 x 16 x 128, RGBA8), or null where array textures are not to be had. */
  tiles: THREE.DataArrayTexture | null;
  /** Shared uniforms — mutate `.value`. The lantern light volume's are in `LightVolumeUniforms`. */
  uniforms: LightVolumeUniforms & {
    uEmissive: { value: number };
    uTime: { value: number };
    uSkyTint: { value: THREE.Color };
    uSeam: { value: number };
    /** 0 day .. 1 night. */
    uNight: { value: number };
    /** Albedo multiplier bright surfaces (plaster) fade to at night. */
    uNightTint: { value: THREE.Color };
    /** Block tile strength, 0 (flat colour, the look before tiles) .. 1. The Tuner's "Block texture". */
    uTexel: { value: number };
    uTiles: { value: THREE.DataArrayTexture | null };
  };
}

export interface ChunkMaterialOptions {
  /** The renderer the materials will draw with: its context is asked whether it can hold the tile array. */
  renderer?: THREE.WebGLRenderer;
  /** Force the tiles off (the shader is then compiled without the sampler). */
  tiles?: boolean;
}

const VOXEL_PARS_VERTEX = /* glsl */ `
attribute vec3 aData;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
centroid varying vec3 vVoxData;
`;

const VOXEL_VERTEX = /* glsl */ `
vVoxPos = position;
vVoxNormal = normal;
vVoxData = aData;
`;

const VOXEL_PARS_FRAGMENT = /* glsl */ `
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
centroid varying vec3 vVoxData;
uniform float uEmissive;
uniform float uTime;
uniform vec3 uSkyTint;
uniform float uSeam;
uniform float uNight;
uniform vec3 uNightTint;
${LIGHT_VOLUME_PARS_FRAGMENT}
float voxHash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float voxNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(voxHash2(i), voxHash2(i + vec2(1.0, 0.0)), f.x), mix(voxHash2(i + vec2(0.0, 1.0)), voxHash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float voxHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
`;

/** The opaque pass only: the water material's shader source is what it was before tiles. */
const VOXEL_TILE_PARS_FRAGMENT = /* glsl */ `
uniform mediump sampler2DArray uTiles;
uniform float uTexel;
`;
const VOXEL_NO_TILE_PARS_FRAGMENT = /* glsl */ `
uniform float uTexel;
`;

/** A tile byte as a multiplier: 128 is exactly 1.0 (`texel * 255 / 128`). */
const TILE_GAIN = (255 / TILE_NEUTRAL).toFixed(7);
const TILE_FLAT = (TILE_NEUTRAL / 255).toFixed(7);
/**
 * The tiles fade out with distance, as the per-voxel checker and the seams already do: full
 * inside `TILE_FADE_START` voxels, gone by `TILE_FADE_END`. Out there a voxel is a handful of
 * pixels, so a tile can only add crawl; the far field stays the picture it was without tiles.
 */
export const TILE_FADE_START = 48;
export const TILE_FADE_END = 112;
const glslVec3 = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

/**
 * The one array-texture sample of a fragment. Three things keep it honest:
 *  - `dux` / `duy` are the derivatives of the CONTINUOUS face uv, taken before modes 2 and 3
 *    move the lookup. A uv that jumps at a cell edge has a spike for a derivative; implicit
 *    mip selection would take the smallest mip there and draw a flat line along every row.
 *    The mip is worked out from them here (log2 of the longer footprint axis, in texels: what
 *    `textureGrad` does with the same two vectors on a sampler without anisotropy) and handed
 *    to `textureLod`. A software rasteriser runs `textureGrad` several times slower than that
 *    (+7.7 % of a frame against +2.2 % at the Emerald plaza); on a GPU the two cost the same.
 *  - Mode 1 changes the layer and not the uv, so it needs nothing more.
 *  - `voxTexel` is `uTexel` faded by distance. At `uTexel` 0 it is 0 everywhere and the sample
 *    is skipped, which makes 0 against 1 a fair measure of what the tiles cost; past the fade
 *    it is skipped too. The derivatives are taken outside the branch, so that is well defined.
 */
const VOXEL_TILE_SAMPLE = /* glsl */ `
  if (voxTexel > 0.0) {
    float voxMode = floor(voxCode / ${TILE_LAYERS.toFixed(1)});
    float voxTile = voxCode - voxMode * ${TILE_LAYERS.toFixed(1)};
    vec2 tuv = baseUv;
    if (voxMode == 1.0) voxTile += floor(voxN * 4.0);
    else if (voxMode == 2.0) tuv.x += 0.5 * mod(floor(baseUv.y), 2.0);
    else if (voxMode == 3.0) tuv = mix(tuv, -tuv, step(0.5, vec2(voxN, voxN2)));
    float voxLod = 0.5 * log2(max(max(dot(dux, dux), dot(duy, duy)) * ${(TILE_SIZE * TILE_SIZE).toFixed(1)}, 1e-8));
    voxT = textureLod(uTiles, vec3(tuv, voxTile), voxLod);
  }
`;

/**
 * Spliced into `main()` after `<color_fragment>`. `voxTileEmis` is declared OUTSIDE the block so
 * the emissive chunk further down the same `main()` can read the tile's emissive mask without
 * sampling the array a second time.
 */
export function voxelColorFragment(tiles: boolean): string {
  return /* glsl */ `
float voxTileEmis = 1.0;
{
  vec3 voxCell = floor(vVoxPos - vVoxNormal * 0.5);
  float voxN = voxHash(voxCell);
  float voxN2 = voxHash(voxCell + 31.7);
  // aData.y = tileCode + 0.25 + variance (textures/blockTiles.ts): the quarter keeps floor() exact
  float voxCode = floor(vVoxData.y);
  float variance = fract(vVoxData.y) - 0.25;
  // The face's continuous uv (v is up on a wall) and its derivatives, before any per-cell change.
  vec3 voxAbsN = abs(vVoxNormal);
  vec2 baseUv = voxAbsN.x > 0.5 ? vVoxPos.zy : (voxAbsN.y > 0.5 ? vVoxPos.xz : vVoxPos.xy);
  vec2 dux = dFdx(baseUv);
  vec2 duy = dFdy(baseUv);
  vec4 voxT = vec4(vec3(${TILE_FLAT}), 0.0);
  float voxDist = length(vViewPosition);
  float voxTexel = uTexel * (1.0 - smoothstep(${TILE_FADE_START.toFixed(1)}, ${TILE_FADE_END.toFixed(1)}, voxDist));
${tiles ? VOXEL_TILE_SAMPLE : ''}
  // brightness weathering + a faint warm/cool drift per voxel
  // gentle lift of the darkest albedos (slate, dark timber) so they keep reading as material
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.86));
  // Tile detail goes exactly here. After the lift: a mean-1.0 multiply keeps the far-field colour
  // only when it is applied to the colour the eye gets. Before the night tint and the AO: the
  // tint is driven by voxLum, so mortar and lattice bars are not cooled as if they were plaster.
  vec3 voxDetail = voxT.rgb * ${TILE_GAIN};
  diffuseColor.rgb *= mix(1.0, voxDetail.r, voxTexel);
  diffuseColor.rgb *= 1.0 + (voxDetail.g - 1.0) * ${glslVec3(WARM_COOL)} * voxTexel;
  // at night bright plaster cools and dims, so the lanterns stay the brightest warm things
  float voxLum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  diffuseColor.rgb *= mix(vec3(1.0), uNightTint, uNight * smoothstep(0.22, 0.6, voxLum) * (1.0 - step(0.2, vVoxData.x)));
  // the per-voxel checker fades out with distance; far ground keeps only soft patches
  float voxNear = 1.0 - smoothstep(34.0, 100.0, voxDist);
  diffuseColor.rgb *= 1.0 + (voxN - 0.5) * variance * 2.8 * voxNear;
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.0 + variance * 0.5, 1.0, 1.0 - variance * 0.5), vec3(1.0 - variance * 0.5, 1.0, 1.0 + variance * 0.5), voxN2), voxNear);
  // large soft weathering patches (meadow drifts, worn paving) at every distance
  vec2 voxPp = vVoxPos.xz + vVoxPos.y * 0.37;
  float voxPatch = voxNoise(voxPp * 0.05) * 0.55 + voxNoise(voxPp * 0.013 + 7.3) * 0.45;
  diffuseColor.rgb *= 1.0 + (voxPatch - 0.5) * variance * 3.4;
  diffuseColor.rgb *= mix(vec3(1.0 + variance * 0.9, 1.0, 1.0 - variance * 1.2), vec3(1.0 - variance * 0.6, 1.0, 1.0 + variance * 0.5), voxNoise(voxPp * 0.021 + 3.1));
  // seams between voxels (fade out with distance so they never shimmer)
  vec3 voxF = fract(vVoxPos);
  vec2 voxUv = voxAbsN.x > 0.5 ? voxF.yz : (voxAbsN.y > 0.5 ? voxF.xz : voxF.xy);
  float voxEdge = min(min(voxUv.x, 1.0 - voxUv.x), min(voxUv.y, 1.0 - voxUv.y));
  float voxLine = (1.0 - smoothstep(0.0, 0.045 + voxDist * 0.0015, voxEdge)) * (1.0 - smoothstep(14.0, 52.0, voxDist));
  // a tile that draws its own joints (planks, brick, masonry) replaces the generic line
  voxLine *= 1.0 - voxT.a * voxTexel;
  diffuseColor.rgb *= 1.0 - voxLine * uSeam * (0.05 + variance * 1.5);
  // baked ambient occlusion. Clamped: under MSAA a face seen edge-on is shaded at a pixel
  // centre outside the triangle, so the interpolated value overshoots 0..1 and the curve
  // below would blow up into a white-hot pixel that bloom smears into a glint.
  float voxAo = clamp(vVoxData.z, 0.0, 1.0);
  diffuseColor.rgb *= mix(0.36, 1.0, voxAo * voxAo * (3.0 - 2.0 * voxAo) * 0.6 + voxAo * 0.4);
  voxTileEmis = mix(1.0, voxT.b * ${TILE_GAIN}, voxTexel);
}
`;
}

/** Reads `voxTileEmis` from the colour chunk above: the lattice bars of a paper screen stay dark. */
export const VOXEL_EMISSIVE_FRAGMENT = /* glsl */ `
{
  // paper screens (weak emitters) turn into warm lit windows at night
  float voxPaper = smoothstep(0.2, 0.3, vVoxData.x) * (1.0 - smoothstep(0.9, 1.1, vVoxData.x));
  vec3 voxEmis = mix(vColor.rgb, vec3(1.0, 0.56, 0.2), voxPaper * uNight * 0.85);
  totalEmissiveRadiance += voxEmis * max(vVoxData.x, 0.0) * uEmissive * (1.0 + voxPaper * uNight * 1.0) * mix(1.0, voxTileEmis, voxPaper);
}
`;

/** Lantern light from the baked field, sampled a little off the face so it reads the open air. */
const VOXEL_LANTERN_FRAGMENT = /* glsl */ `
{
  vec3 lv = lanternVolume(vVoxPos + vVoxNormal * 0.7);
  // glowing blocks already show their own light
  float lvSelf = 1.0 - smoothstep(0.5, 0.9, vVoxData.x);
  vec3 lvLit = lv * (${FIELD_MAX.toFixed(1)} * uLantern * lvSelf) * diffuseColor.rgb;
  // roll off the strongest channel so vermilion pillars beside a lantern never turn neon
  reflectedLight.indirectDiffuse += lvLit / (1.0 + 0.7 * max(lvLit.r, max(lvLit.g, lvLit.b)));
}
`;

/** three's point-light loop, with the pooled lantern lights skipped: the field above replaces them. */
export const POINT_LIGHT_MARKER = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
function lightsFragmentBegin(): string {
  return THREE.ShaderChunk.lights_fragment_begin.replace(
    POINT_LIGHT_MARKER,
    `${POINT_LIGHT_MARKER}\n\t\tif ( abs( pointLight.decay - ${LANTERN_LIGHT_DECAY.toFixed(2)} ) < 0.005 ) directLight.color = vec3( 0.0 );`,
  );
}

const WATER_NORMAL_FRAGMENT = /* glsl */ `
{
  float wt = uTime;
  vec2 wp = vVoxPos.xz;
  vec3 ripple = vec3(
    sin(wp.x * 2.1 + wt * 1.3) * 0.06 + sin((wp.x + wp.y) * 3.7 - wt * 1.9) * 0.045,
    0.0,
    cos(wp.y * 2.4 - wt * 1.1) * 0.06 + sin((wp.x - wp.y) * 3.1 + wt * 1.6) * 0.045
  );
  if (vVoxNormal.y > 0.5) normal = normalize(normal + (viewMatrix * vec4(ripple, 0.0)).xyz);
  float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkyTint, fres * 0.65);
  diffuseColor.a = mix(0.7, 0.95, fres);
}
`;

const TILE_WRAP = { repeat: THREE.RepeatWrapping } as const;
const TILE_FILTER = { nearest: THREE.NearestFilter, 'nearest-mipmap-linear': THREE.NearestMipmapLinearFilter } as const;

/** The tile atlas of `textures/atlas.ts` as one array texture: every layer mipmaps on its own. */
export function createTileTexture(): THREE.DataArrayTexture {
  const atlas = buildTileAtlas();
  const texture = new THREE.DataArrayTexture(atlas.data, atlas.width, atlas.height, atlas.depth);
  texture.name = 'block-tiles';
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  // Multipliers and masks, not colours: no sRGB decode.
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = TILE_WRAP[TILE_SAMPLING.wrap];
  texture.magFilter = TILE_FILTER[TILE_SAMPLING.magFilter];
  texture.minFilter = TILE_FILTER[TILE_SAMPLING.minFilter];
  texture.generateMipmaps = TILE_SAMPLING.generateMipmaps;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Can this renderer hold the tile array? three draws on WebGL2 alone, and WebGL2 promises 256
 * layers, so this is expected to say yes; a context that says no gets flat colour, not a crash.
 */
export function supportsTileArray(renderer: THREE.WebGLRenderer | undefined): boolean {
  if (!renderer) return true;
  try {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) return false;
    return Number(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)) >= TILE_LAYERS;
  } catch {
    return false;
  }
}

export function createChunkMaterials(options: ChunkMaterialOptions = {}): ChunkMaterials {
  let tiles: THREE.DataArrayTexture | null = null;
  if (options.tiles !== false) {
    if (supportsTileArray(options.renderer)) {
      try {
        tiles = createTileTexture();
      } catch (err) {
        console.warn('[ChunkMaterial] the block tile array could not be built; blocks stay flat-coloured.', err);
      }
    } else {
      console.warn(`[ChunkMaterial] no WebGL2 array texture of ${TILE_LAYERS} layers here; blocks stay flat-coloured.`);
    }
  }
  const uniforms = {
    uEmissive: { value: 1 },
    uTime: { value: 0 },
    uSkyTint: { value: new THREE.Color(0xffd9a8) },
    uSeam: { value: 1 },
    uNight: { value: 0 },
    uNightTint: { value: new THREE.Color(0.5, 0.58, 0.78) },
    uTexel: { value: tiles ? 1 : 0 },
    uTiles: { value: tiles },
    ...createLightVolumeUniforms(),
  };
  const tilePars = tiles ? VOXEL_TILE_PARS_FRAGMENT : VOXEL_NO_TILE_PARS_FRAGMENT;
  const colorFragment = voxelColorFragment(tiles !== null);

  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  opaque.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VOXEL_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_FRAGMENT}${tilePars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colorFragment}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${VOXEL_EMISSIVE_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lightsFragmentBegin())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${VOXEL_LANTERN_FRAGMENT}`);
  };
  // '-2': the tile shader. A context without the array compiles another source, so another key.
  opaque.customProgramCacheKey = () => (tiles ? 'dao-voxel-opaque-2' : 'dao-voxel-opaque-2-flat');
  // For the scripts (`m2-perf.cjs --texel`, the Gate B shots): the shared strength uniform.
  opaque.userData.uTexel = uniforms.uTexel;

  const water = new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    shininess: 48,
    specular: new THREE.Color(0x4a4030),
    depthWrite: false,
  });
  water.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VOXEL_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_FRAGMENT}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${WATER_NORMAL_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lightsFragmentBegin())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${VOXEL_LANTERN_FRAGMENT}`);
  };
  water.customProgramCacheKey = () => 'dao-voxel-water';

  return { opaque, water, tiles, uniforms };
}
