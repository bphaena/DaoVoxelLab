/**
 * The one material every entity and wearable uses.
 *
 * It follows the chunk material (dark-albedo lift, night tint, the baked lantern light field), so a
 * caravan sits in the same light as the street it drives down. Pass `materials.uniforms` from
 * createChunkMaterials() and day / night just follows along; without them it follows the world
 * the voxel system bound (`bindEntityUniforms`), and with no world at all it is lit by the scene.
 *
 * `lanternLit` gives a three material of another look (the villagers' standard one) the lantern
 * light alone.
 */
import * as THREE from 'three';
import { POINT_LIGHT_MARKER, type ChunkMaterials } from '../ChunkMaterial';
import { FIELD_MAX, LANTERN_LIGHT_DECAY, LIGHT_VOLUME_PARS_FRAGMENT, createLightVolumeUniforms, pickLightVolumeUniforms, type LightVolumeUniforms } from '../LanternLightField';

export type EntityUniforms = Pick<ChunkMaterials['uniforms'], 'uEmissive' | 'uNight' | 'uNightTint'> & LightVolumeUniforms;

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
}
`;

/** Where the light volume is read: after skinning, so a limb of a skinned figure is where it is drawn. */
const WORLD_VERTEX = /* glsl */ `
vEntWorld = (modelMatrix * vec4(transformed, 1.0)).xyz + normalize(mat3(modelMatrix) * objectNormal) * 0.3;
`;

const PARS_FRAGMENT = /* glsl */ `
varying float vEntGlow;
varying vec3 vEntCell;
varying vec3 vEntWorld;
uniform float uEmissive;
uniform float uNight;
uniform vec3 uNightTint;
${LIGHT_VOLUME_PARS_FRAGMENT}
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
  vec3 lvLit = lanternVolume(vEntWorld) * (${FIELD_MAX.toFixed(1)} * uLantern * (1.0 - smoothstep(0.5, 0.9, vEntGlow))) * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += lvLit / (1.0 + 0.7 * max(lvLit.r, max(lvLit.g, lvLit.b)));
}
`;

function defaultUniforms(): EntityUniforms {
  return {
    uEmissive: { value: 0.6 },
    uNight: { value: 0 },
    uNightTint: { value: new THREE.Color(0.5, 0.58, 0.78) },
    ...createLightVolumeUniforms(),
  };
}

let worldUniforms: EntityUniforms | null = null;

/**
 * The uniforms of the world on screen (the voxel system binds its chunk uniforms): what an entity
 * material made without uniforms of its own follows from then on. Null unbinds.
 */
export function bindEntityUniforms(uniforms: EntityUniforms | null): void {
  worldUniforms = uniforms;
}

/** three's point-light loop without the pooled lantern lights: the light field already covers them. */
const lightsWithoutLanternPool = (extra = ''): string =>
  THREE.ShaderChunk.lights_fragment_begin.replace(
    POINT_LIGHT_MARKER,
    `${POINT_LIGHT_MARKER}\n\t\tif ( abs( pointLight.decay - ${LANTERN_LIGHT_DECAY.toFixed(2)} ) < 0.005 ) directLight.color = vec3( 0.0 );${extra}`,
  );

/** Share one per scene. Make a second one for a figure that must flash or tint on its own. */
export function createEntityMaterial(uniforms: EntityUniforms = worldUniforms ?? defaultUniforms()): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = 'dao-entity';
  mat.onBeforeCompile = (shader) => {
    const { uEmissive, uNight, uNightTint } = uniforms;
    Object.assign(shader.uniforms, { uEmissive, uNight, uNightTint }, pickLightVolumeUniforms(uniforms));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MAIN_VERTEX}`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${WORLD_VERTEX}`);
    const lights = lightsWithoutLanternPool('\n\t\tdirectLight.color = min( directLight.color, vec3( 2.6 ) );');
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

const LIT_PARS_VERTEX = /* glsl */ `
varying vec3 vEntWorld;
`;

const LIT_PARS_FRAGMENT = /* glsl */ `
varying vec3 vEntWorld;
${LIGHT_VOLUME_PARS_FRAGMENT}
`;

const LIT_FRAGMENT = /* glsl */ `
{
  vec3 lvLit = lanternVolume(vEntWorld) * (${FIELD_MAX.toFixed(1)} * uLantern) * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += lvLit / (1.0 + 0.7 * max(lvLit.r, max(lvLit.g, lvLit.b)));
}
`;

/**
 * Stand a lit three material (Lambert, Phong, Standard) in the street's lantern light and leave
 * the rest of its look alone: the baked light volume is added to its diffuse light and, as on the
 * chunks, takes the place of the pooled lantern lights. Both are worth nothing while `uLantern`
 * is 0 (by day, above ground), so the daylight picture is the material's own. Works on skinned
 * meshes. Patches `material` in place and returns it; call it before the material is first drawn.
 */
export function lanternLit<T extends THREE.Material>(material: T, uniforms: LightVolumeUniforms = worldUniforms ?? createLightVolumeUniforms()): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, pickLightVolumeUniforms(uniforms));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LIT_PARS_VERTEX}`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LIT_PARS_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lightsWithoutLanternPool())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LIT_FRAGMENT}`);
  };
  material.customProgramCacheKey = () => 'dao-lantern-lit';
  material.needsUpdate = true;
  return material;
}
