/**
 * Boss surfaces: the shared entity material, plus copies of it whose glow can pulse and panels that
 * let light through. A copy keeps the entity shader (and follows the same world uniforms); it only
 * multiplies the self-lit term by the rig's own `uPulse`.
 */
import * as THREE from 'three';

const GLOW_TERM = 'max(vEntGlow, 0.0) * uEmissive';

export interface SurfaceOptions {
  /** Brightness of the glowing cells; the rig changes `value` every pose. */
  pulse: { value: number };
  /** Below 1 the surface is a see-through panel. */
  opacity?: number;
}

export function createPulseSurface(base: THREE.Material, { pulse, opacity = 1 }: SurfaceOptions): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = 'dao-boss-pulse';
  if (opacity < 1) Object.assign(mat, { transparent: true, opacity, depthWrite: false });
  mat.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.uPulse = pulse;
    if (!shader.fragmentShader.includes(GLOW_TERM)) throw new Error('boss surfaces need the entity material underneath');
    shader.fragmentShader = `uniform float uPulse;\n${shader.fragmentShader.replace(GLOW_TERM, `${GLOW_TERM} * uPulse`)}`;
  };
  mat.customProgramCacheKey = () => 'dao-boss-pulse';
  return mat;
}
