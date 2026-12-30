/**
 * The one material every entity and wearable uses.
 *
 * It follows the chunk material (dark-albedo lift, night tint, the baked lantern light field), so a
 * caravan sits in the same light as the street it drives down. Pass `materials.uniforms` from
 * createChunkMaterials() and day / night just follows along; without them it is lit by the scene.
 */
import * as THREE from 'three';
import { POINT_LIGHT_MARKER, type ChunkMaterials } from '../ChunkMaterial';
import { FIELD_MAX, LANTERN_LIGHT_DECAY } from '../LanternLightField';

export type EntityUniforms = Pick<ChunkMaterials['uniforms'], 'uEmissive' | 'uNight' | 'uNightTint' | 'uLightVol' | 'uLightVolInv' | 'uLantern'>;

const PARS_VERTEX = /* glsl */ `
attribute float aEmissive;
attribute vec3 aCell;
varying float vEntGlow;
varying vec3 vEntCell;
varying vec3 vEntWorld;
`;

const MAIN_VERTEX = /* glsl */ `
{
  vEntGlow = aEmissive;
  vEntCell = aCell - normal * 0.5;
  vEntWorld = (modelMatrix * vec4(position, 1.0)).xyz + normalize(mat3(modelMatrix) * normal) * 0.3;
}
`;

const PARS_FRAGMENT = /* glsl */ `
varying float vEntGlow;
varying vec3 vEntCell;
varying vec3 vEntWorld;
uniform float uEmissive;
uniform float uNight;
uniform vec3 uNightTint;
uniform highp sampler3D uLightVol;
uniform vec3 uLightVolInv;
uniform float uLantern;
`;

const COLOR_FRAGMENT = /* glsl */ `
{
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(mix(0.88, 0.8, uNight)));
  float entLum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  diffuseColor.rgb *= mix(vec3(1.0), uNightTint, uNight * 0.35 * smoothstep(0.22, 0.6, entLum) * (1.0 - step(0.2, vEntGlow)));
  // A little brightness per cell keeps large merged faces reading as voxels up close.
  vec3 entP = fract(floor(vEntCell + 0.001) * vec3(0.1031, 0.1130, 0.0973) + 0.37);
  entP += dot(entP, entP.yzx + 33.33);
  float entGrain = fract((entP.x + entP.y) * entP.z) - 0.5;
  float entNear = 1.0 - smoothstep(7.0, 22.0, length(vViewPosition));
  diffuseColor.rgb *= 1.0 + entGrain * 0.11 * entNear * (1.0 - step(0.2, vEntGlow));
}
`;

const EMISSIVE_FRAGMENT = /* glsl */ `
totalEmissiveRadiance += vColor.rgb * max(vEntGlow, 0.0) * uEmissive;
`;

const LANTERN_FRAGMENT = /* glsl */ `
{
  vec3 lvP = vEntWorld * uLightVolInv;
  vec3 lv = texture(uLightVol, lvP).rgb;
  float lvIn = step(0.0, min(min(lvP.x, lvP.y), lvP.z)) * step(max(max(lvP.x, lvP.y), lvP.z), 1.0);
  vec3 lvLit = lv * lv * (${FIELD_MAX.toFixed(1)} * uLantern * lvIn * (1.0 - smoothstep(0.5, 0.9, vEntGlow))) * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += lvLit / (1.0 + 0.7 * max(lvLit.r, max(lvLit.g, lvLit.b)));
}
`;

function defaultUniforms(): EntityUniforms {
  const vol = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  vol.needsUpdate = true;
  return {
    uEmissive: { value: 0.6 },
    uNight: { value: 0 },
    uNightTint: { value: new THREE.Color(0.5, 0.58, 0.78) },
    uLightVol: { value: vol },
    uLightVolInv: { value: new THREE.Vector3(1, 1, 1) },
    uLantern: { value: 0 },
  };
}

/** Share one per scene. Make a second one for a figure that must flash or tint on its own. */
export function createEntityMaterial(uniforms: EntityUniforms = defaultUniforms()): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = 'dao-entity';
  mat.onBeforeCompile = (shader) => {
    const { uEmissive, uNight, uNightTint, uLightVol, uLightVolInv, uLantern } = uniforms;
    Object.assign(shader.uniforms, { uEmissive, uNight, uNightTint, uLightVol, uLightVolInv, uLantern });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MAIN_VERTEX}`);
    // Pooled lantern lights are skipped, as on the chunks: the light field already covers them.
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      POINT_LIGHT_MARKER,
      `${POINT_LIGHT_MARKER}\n\t\tif ( abs( pointLight.decay - ${LANTERN_LIGHT_DECAY.toFixed(2)} ) < 0.005 ) directLight.color = vec3( 0.0 );\n\t\tdirectLight.color = min( directLight.color, vec3( 2.6 ) );`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOR_FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${EMISSIVE_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LANTERN_FRAGMENT}`);
  };
  mat.customProgramCacheKey = () => 'dao-entity';
  return mat;
}
