/**
 * QiBall — the look of every glowing ball of qi in the module (fireballs, sky orbs, rockets,
 * charge-up orbs). One tiny shader does both parts:
 *
 *  - the ball: white-hot centre shading to a saturated shell at the silhouette, drawn
 *    opaque so it keeps its hue against bright plaster and sand in full daylight (a purely
 *    additive glow simply disappears there), and
 *  - an optional comet tail: a wobbling, alpha-fading cone several ball-radii long behind it.
 *
 * Geometry convention: the ball has unit radius at the origin and flies toward local +Z; the
 * tail trails off toward -Z. `aTail` is -1 on the ball and 0 (head) .. 1 (tip) along the tail.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WHITE_HOT } from './gfx';

/** Tail length in ball radii. */
export const TAIL_LENGTH = 7;

const VERT = /* glsl */ `
attribute float aTail;
uniform float uTime;
uniform float uSeed;
varying float vTail;
varying float vNdv;
void main() {
  vec3 p = position;
  // Flame flutter: the further down the tail, the more it whips about.
  float w = max(aTail, 0.0);
  w *= w;
  p.x += sin(uTime * 23.0 + position.z * 1.7 + uSeed) * 0.34 * w;
  p.y += cos(uTime * 19.0 + position.z * 2.1 + uSeed * 1.3) * 0.34 * w;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNdv = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  vTail = aTail;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uShell;
uniform float uOpacity;
varying float vTail;
varying float vNdv;
void main() {
  vec3 col;
  float a;
  if (vTail < -0.5) {
    // Ball: white-hot heart, saturated shell toward the rim.
    col = mix(uHot, uShell, smoothstep(0.03, 0.5, 1.0 - vNdv));
    a = 1.0;
  } else {
    // Tail: bright at the head, darker and thinner toward the tip, soft silhouette.
    float k = 1.0 - vTail;
    col = mix(uShell * 0.7, mix(uShell, uHot, 0.3), k * k);
    a = pow(k, 1.15) * smoothstep(0.0, 0.38, vNdv) * 0.96;
  }
  gl_FragColor = vec4(col, a * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function withTail(geo: THREE.BufferGeometry, tailAt: (z: number) => number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const tail = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) tail[i] = tailAt(pos.getZ(i));
  geo.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
  return geo;
}

let ballGeo: THREE.BufferGeometry | null = null;
let cometGeo: THREE.BufferGeometry | null = null;

/** Unit ball only (charge-up orbs). Shared. */
export function qiBallGeometry(): THREE.BufferGeometry {
  if (!ballGeo) ballGeo = withTail(new THREE.SphereGeometry(1, 18, 12), () => -1);
  return ballGeo;
}

/** Unit ball + comet tail toward -Z (projectiles). Shared. */
export function qiCometGeometry(): THREE.BufferGeometry {
  if (cometGeo) return cometGeo;
  // Cone: wide end hugging the back of the ball, tip TAIL_LENGTH radii behind it.
  const cone = new THREE.ConeGeometry(0.94, TAIL_LENGTH, 10, 5, true);
  cone.rotateX(-Math.PI / 2); // apex toward -Z
  cone.translate(0, 0, -TAIL_LENGTH / 2);
  withTail(cone, (z) => Math.min(1, Math.max(0, -z / TAIL_LENGTH)));
  const ball = withTail(new THREE.SphereGeometry(1, 18, 12), () => -1);
  // Tail first so the ball is drawn over it (no depth writes).
  cometGeo = mergeGeometries([cone, ball], false) ?? ball;
  cometGeo.computeBoundingSphere();
  return cometGeo;
}

export type QiBallMaterial = THREE.ShaderMaterial;

export function makeQiBallMaterial(shellHex = 0xffffff): QiBallMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uHot: { value: new THREE.Color() },
      uShell: { value: new THREE.Color() },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uSeed: { value: 0 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
  });
  setQiBallColor(mat, shellHex);
  return mat;
}

const _white = new THREE.Color();

/**
 * Shell = the saturated qi colour (kept near 1.0 so ACES does not bleach it); heart = the
 * same hue pushed most of the way to white-hot and above 1.0 so it blooms.
 */
export function setQiBallColor(mat: QiBallMaterial, shellHex: number, shellMult = 1.1, hotMult = 1.3): void {
  const shell = mat.uniforms.uShell.value as THREE.Color;
  const hot = mat.uniforms.uHot.value as THREE.Color;
  shell.setHex(shellHex).multiplyScalar(shellMult);
  hot.setHex(shellHex).lerp(_white.setHex(WHITE_HOT), 0.6).multiplyScalar(hotMult);
}
