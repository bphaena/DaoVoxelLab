/**
 * Chunk materials — Lambert/Phong with a few injected lines of GLSL:
 *   - per-voxel colour weathering from a hash of the voxel cell (survives greedy merging),
 *   - thin darkened seams between voxels that fade with distance (crisp, never flat),
 *   - baked per-vertex ambient occlusion,
 *   - emissive blocks (lanterns, paper screens) scaled by a day/night uniform,
 *   - gently rippling, fresnel-tinted water.
 */
import * as THREE from 'three';
import { FIELD_MAX, LANTERN_LIGHT_DECAY } from './LanternLightField';

export interface ChunkMaterials {
  opaque: THREE.MeshLambertMaterial;
  water: THREE.MeshPhongMaterial;
  /** Shared uniforms — mutate `.value`. */
  uniforms: {
    uEmissive: { value: number };
    uTime: { value: number };
    uSkyTint: { value: THREE.Color };
    uSeam: { value: number };
    /** 0 day .. 1 night. */
    uNight: { value: number };
    /** Albedo multiplier bright surfaces (plaster) fade to at night. */
    uNightTint: { value: THREE.Color };
    /** Baked lantern light (LanternLightField), 1 / world size, and its strength (0 by day). */
    uLightVol: { value: THREE.Data3DTexture };
    uLightVolInv: { value: THREE.Vector3 };
    uLantern: { value: number };
  };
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
uniform highp sampler3D uLightVol;
uniform vec3 uLightVolInv;
uniform float uLantern;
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

const VOXEL_COLOR_FRAGMENT = /* glsl */ `
{
  vec3 voxCell = floor(vVoxPos - vVoxNormal * 0.5);
  float voxN = voxHash(voxCell);
  float voxN2 = voxHash(voxCell + 31.7);
  float variance = vVoxData.y;
  // brightness weathering + a faint warm/cool drift per voxel
  // gentle lift of the darkest albedos (slate, dark timber) so they keep reading as material
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.86));
  // at night bright plaster cools and dims, so the lanterns stay the brightest warm things
  float voxLum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  diffuseColor.rgb *= mix(vec3(1.0), uNightTint, uNight * smoothstep(0.22, 0.6, voxLum) * (1.0 - step(0.2, vVoxData.x)));
  float voxDist = length(vViewPosition);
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
  vec3 voxAbsN = abs(vVoxNormal);
  vec2 voxUv = voxAbsN.x > 0.5 ? voxF.yz : (voxAbsN.y > 0.5 ? voxF.xz : voxF.xy);
  float voxEdge = min(min(voxUv.x, 1.0 - voxUv.x), min(voxUv.y, 1.0 - voxUv.y));
  float voxLine = (1.0 - smoothstep(0.0, 0.045 + voxDist * 0.0015, voxEdge)) * (1.0 - smoothstep(14.0, 52.0, voxDist));
  diffuseColor.rgb *= 1.0 - voxLine * uSeam * (0.05 + variance * 1.5);
  // baked ambient occlusion. Clamped: under MSAA a face seen edge-on is shaded at a pixel
  // centre outside the triangle, so the interpolated value overshoots 0..1 and the curve
  // below would blow up into a white-hot pixel that bloom smears into a glint.
  float voxAo = clamp(vVoxData.z, 0.0, 1.0);
  diffuseColor.rgb *= mix(0.36, 1.0, voxAo * voxAo * (3.0 - 2.0 * voxAo) * 0.6 + voxAo * 0.4);
}
`;

const VOXEL_EMISSIVE_FRAGMENT = /* glsl */ `
{
  // paper screens (weak emitters) turn into warm lit windows at night
  float voxPaper = smoothstep(0.2, 0.3, vVoxData.x) * (1.0 - smoothstep(0.9, 1.1, vVoxData.x));
  vec3 voxEmis = mix(vColor.rgb, vec3(1.0, 0.56, 0.2), voxPaper * uNight * 0.85);
  totalEmissiveRadiance += voxEmis * max(vVoxData.x, 0.0) * uEmissive * (1.0 + voxPaper * uNight * 1.0);
}
`;

/** Lantern light from the baked field, sampled a little off the face so it reads the open air. */
const VOXEL_LANTERN_FRAGMENT = /* glsl */ `
{
  vec3 lvP = (vVoxPos + vVoxNormal * 0.7) * uLightVolInv;
  vec3 lv = texture(uLightVol, lvP).rgb;
  float lvIn = step(0.0, min(min(lvP.x, lvP.y), lvP.z)) * step(max(max(lvP.x, lvP.y), lvP.z), 1.0);
  // glowing blocks already show their own light
  float lvSelf = 1.0 - smoothstep(0.5, 0.9, vVoxData.x);
  vec3 lvLit = lv * lv * (${FIELD_MAX.toFixed(1)} * uLantern * lvIn * lvSelf) * diffuseColor.rgb;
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

export function createChunkMaterials(): ChunkMaterials {
  const uniforms = {
    uEmissive: { value: 1 },
    uTime: { value: 0 },
    uSkyTint: { value: new THREE.Color(0xffd9a8) },
    uSeam: { value: 1 },
    uNight: { value: 0 },
    uNightTint: { value: new THREE.Color(0.5, 0.58, 0.78) },
    uLightVol: { value: new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1) },
    uLightVolInv: { value: new THREE.Vector3(1, 1, 1) },
    uLantern: { value: 0 },
  };
  uniforms.uLightVol.value.needsUpdate = true;

  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  opaque.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VOXEL_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${VOXEL_COLOR_FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${VOXEL_EMISSIVE_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lightsFragmentBegin())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${VOXEL_LANTERN_FRAGMENT}`);
  };
  opaque.customProgramCacheKey = () => 'dao-voxel-opaque';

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

  return { opaque, water, uniforms };
}
