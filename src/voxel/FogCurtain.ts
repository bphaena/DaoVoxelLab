/**
 * FogCurtain — the haze that hides where the meshed world ends.
 *
 * Chunk meshes exist only within the view radius (`ChunkStreamer`). Three's `FogExp2` stays as
 * the atmosphere; on top of it every fogged material gets
 *
 *     fogFactor = max(fogFactor, smoothstep(start, end, distance))
 *
 * so the scene is unchanged up to `start` and is pure fog colour from `end`, which lies inside
 * the meshed radius. The distance is the true (radial) distance from the camera, taken per
 * fragment: three's own `vFogDepth` is the depth along the view axis, which at a screen corner
 * is far shorter than the distance, so a curtain on it would open at the edges of the screen.
 *
 * The patch is made once, to `THREE.ShaderChunk`, so it reaches every built-in material and every
 * `onBeforeCompile` material built on one (chunks, water, entities, props, scenery). Custom
 * `ShaderMaterial`s that do not include the fog chunks stay unfogged, as before; so do the sky
 * dome, the clouds and the far peaks (`fog: false`), which is why they show above the curtain.
 *
 * `fogCurtain` is one shared `Float32Array`: `UniformsUtils.clone` copies it by reference, so
 * every program reads the same two numbers and a change of view radius needs no recompile.
 */
import * as THREE from 'three';
import { curtainEnd, curtainStart } from './ChunkStreamer';

/** [start distance, 1 / (end - start)]. Zeros mean "no curtain" (the state before install). */
const shared = new Float32Array(2);
let installed = false;
let startDistance = 0;
let endDistance = 0;

const MARK = '/* dao fog curtain */';

function patch(chunk: string, anchor: string, replacement: string): string | null {
  return chunk.includes(anchor) ? chunk.replace(anchor, replacement) : null;
}

/**
 * Patch three's fog chunks. Idempotent; must run before the first program compiles. Returns
 * false (and changes nothing) when this three.js build's fog chunks are not the expected ones.
 */
export function installFogCurtain(): boolean {
  if (installed) return true;
  const C = THREE.ShaderChunk;
  if (C.fog_fragment.includes(MARK)) return (installed = true);
  const parsVertex = patch(C.fog_pars_vertex, 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogPosition;');
  const vertex = patch(C.fog_vertex, 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogPosition = mvPosition.xyz;');
  const parsFragment = patch(
    C.fog_pars_fragment,
    'varying float vFogDepth;',
    'varying float vFogDepth;\n\tvarying vec3 vFogPosition;\n\tuniform vec2 fogCurtain;',
  );
  const mix = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  const fragment = patch(
    C.fog_fragment,
    mix,
    `${MARK}\n\tfloat fogCurtainT = clamp( ( length( vFogPosition ) - fogCurtain.x ) * fogCurtain.y, 0.0, 1.0 );\n` +
      `\tfogFactor = max( fogFactor, fogCurtainT * fogCurtainT * ( 3.0 - 2.0 * fogCurtainT ) );\n\t${mix}`,
  );
  if (!parsVertex || !vertex || !parsFragment || !fragment) {
    console.warn('[voxel] fog curtain: unexpected fog shader chunks, curtain disabled');
    return false;
  }
  C.fog_pars_vertex = parsVertex;
  C.fog_vertex = vertex;
  C.fog_pars_fragment = parsFragment;
  C.fog_fragment = fragment;
  // Every fogged built-in program clones its uniforms from ShaderLib (or UniformsLib.fog).
  const uniform = (): { value: Float32Array } => ({ value: shared });
  (THREE.UniformsLib.fog as Record<string, unknown>).fogCurtain = uniform();
  const lib = THREE.ShaderLib as Record<string, { uniforms?: Record<string, unknown> }>;
  for (const name of Object.keys(lib)) {
    const u = lib[name].uniforms;
    if (u && 'fogColor' in u) u.fogCurtain = uniform();
  }
  installed = true;
  return true;
}

/** Set the curtain for a view radius in chunks: opaque from `(radius - 1) * 16` voxels. */
export function setFogCurtainRadius(radius: number): void {
  setFogCurtain(curtainStart(radius), curtainEnd(radius));
}

export function setFogCurtain(start: number, end: number): void {
  startDistance = start;
  endDistance = Math.max(end, start + 1);
  shared[0] = startDistance;
  shared[1] = 1 / (endDistance - startDistance);
}

/** The shared uniform value, for a custom shader that wants the same fade: `uniform vec2 fogCurtain`. */
export function fogCurtainUniform(): { value: Float32Array } {
  return { value: shared };
}

/** Curtain distances in voxels (0, 0 before the first `setFogCurtain`). */
export function fogCurtainRange(): { start: number; end: number } {
  return { start: startDistance, end: endDistance };
}
