/**
 * Chunk materials — Lambert/Phong with a few injected lines of GLSL:
 *   - per-voxel colour weathering from a hash of the voxel cell (survives greedy merging),
 *   - thin darkened seams between voxels that fade with distance (crisp, never flat),
 *   - baked per-vertex ambient occlusion,
 *   - emissive blocks (lanterns, paper screens) scaled by a day/night uniform,
 *   - gently rippling, fresnel-tinted water.
 */
import * as THREE from 'three';

export interface ChunkMaterials {
  opaque: THREE.MeshLambertMaterial;
  water: THREE.MeshPhongMaterial;
  /** Shared uniforms — mutate `.value`. */
  uniforms: {
    uEmissive: { value: number };
    uTime: { value: number };
    uSkyTint: { value: THREE.Color };
    uSeam: { value: number };
  };
}

const VOXEL_PARS_VERTEX = /* glsl */ `
attribute vec3 aData;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying vec3 vVoxData;
`;

const VOXEL_VERTEX = /* glsl */ `
vVoxPos = position;
vVoxNormal = normal;
vVoxData = aData;
`;

const VOXEL_PARS_FRAGMENT = /* glsl */ `
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying vec3 vVoxData;
uniform float uEmissive;
uniform float uTime;
uniform vec3 uSkyTint;
uniform float uSeam;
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
  diffuseColor.rgb *= 1.0 + (voxN - 0.5) * variance * 2.8;
  diffuseColor.rgb *= mix(vec3(1.0 + variance * 0.5, 1.0, 1.0 - variance * 0.5), vec3(1.0 - variance * 0.5, 1.0, 1.0 + variance * 0.5), voxN2);
  // seams between voxels (fade out with distance so they never shimmer)
  vec3 voxF = fract(vVoxPos);
  vec3 voxAbsN = abs(vVoxNormal);
  vec2 voxUv = voxAbsN.x > 0.5 ? voxF.yz : (voxAbsN.y > 0.5 ? voxF.xz : voxF.xy);
  float voxEdge = min(min(voxUv.x, 1.0 - voxUv.x), min(voxUv.y, 1.0 - voxUv.y));
  float voxDist = length(vViewPosition);
  float voxLine = (1.0 - smoothstep(0.0, 0.045 + voxDist * 0.0015, voxEdge)) * (1.0 - smoothstep(14.0, 52.0, voxDist));
  diffuseColor.rgb *= 1.0 - voxLine * uSeam * (0.05 + variance * 1.5);
  // baked ambient occlusion
  float voxAo = vVoxData.z;
  diffuseColor.rgb *= mix(0.36, 1.0, voxAo * voxAo * (3.0 - 2.0 * voxAo) * 0.6 + voxAo * 0.4);
}
`;

const VOXEL_EMISSIVE_FRAGMENT = /* glsl */ `
totalEmissiveRadiance += vColor.rgb * vVoxData.x * uEmissive;
`;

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
  };

  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  opaque.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VOXEL_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${VOXEL_COLOR_FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${VOXEL_EMISSIVE_FRAGMENT}`);
  };
  opaque.customProgramCacheKey = () => 'dao-voxel-opaque';

  const water = new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    shininess: 90,
    specular: new THREE.Color(0xfff0d0),
    depthWrite: false,
  });
  water.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VOXEL_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${VOXEL_PARS_FRAGMENT}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${WATER_NORMAL_FRAGMENT}`);
  };
  water.customProgramCacheKey = () => 'dao-voxel-water';

  return { opaque, water, uniforms };
}
