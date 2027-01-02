/**
 * The bold sweep a snap leaves behind: one tapering ribbon from where the blade has been to where it
 * is, read straight off the strike's own track, so it is whole at any frame rate. A hot line along
 * the cutting end, a veil behind it. At most one draw call, none outside the snap and its echo.
 */
import * as THREE from 'three';
import { BEAT, bladeAt, type Strike } from './strike';

const N = 40;
/** Share of the strike the ribbon reaches back, and how much later it has faded out. */
const REACH = 0.13, ECHO = 0.16;

const VERT = /* glsl */ `
attribute vec2 aAt;
varying vec2 vAt;
void main() {
  vAt = aAt;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFade;
uniform float uLine;
varying vec2 vAt;
void main() {
  // (Clamped: multisampling reads a varying past its ends on a ribbon seen edge-on.)
  float along = clamp(vAt.x, 0.0, 1.0), across = clamp(vAt.y, 0.0, 1.0);
  // (A thrust has no flat to sweep: its streak is hot down the middle instead.)
  across = mix(across, 1.0 - abs(2.0 * across - 1.0), uLine);
  float rim = smoothstep(0.78, 0.97, across);
  float body = across * (0.35 + 0.65 * along);
  float a = uFade * smoothstep(0.0, 0.25, along) * (1.1 * body + 0.9 * rim * (0.35 + 0.65 * along));
  vec3 col = mix(uColor, vec3(1.0), rim * 0.55);
  gl_FragColor = vec4(col, min(a, 0.94));
  #include <colorspace_fragment>
}`;

export class StrikeArc {
  /** Add it to whatever the hero's root stands in, at the same place and turn. */
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly positions: THREE.BufferAttribute;

  constructor(color: THREE.ColorRepresentation = 0x38d6c0) {
    const g = new THREE.BufferGeometry(), at = new Float32Array((N + 1) * 4), index: number[] = [];
    for (let i = 0; i <= N; i++) {
      at.set([i / N, 0, i / N, 1], i * 4);
      if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.positions = new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.positions);
    g.setAttribute('aAt', new THREE.BufferAttribute(at, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uFade: { value: 1 }, uLine: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.name = 'strikeArc';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }

  /** Draw the arc as it is at `t` of strike `s`; null hides it. */
  update(s: Strike | null, t = 0): void {
    const open = s ? s.move.marks.strikeOpen - 0.02 : 0, head = Math.min(t, BEAT.hit + 0.02);
    const fade = 1 - (t - BEAT.hit - 0.02) / ECHO;
    this.mesh.visible = s !== null && t > open && fade > 0;
    if (!s || !this.mesh.visible) return;
    const from = Math.max(open, head - REACH), a = this.positions.array as Float32Array;
    const line = s.line === 'thrust', start = bladeAt(s, from, s.tip), end = bladeAt(s, head, s.tip);
    for (let i = 0; i <= N; i++) {
      const k = i / N;
      if (line) {
        // One straight streak from where the point left to where it is.
        const w = 0.2 * k;
        for (let c = 0; c < 3; c++) { const at = start[c] + (end[c] - start[c]) * k, off = c < 2 ? w : 0; a[i * 6 + c] = at - off; a[i * 6 + 3 + c] = at + off; }
      } else {
        const at = from + (head - from) * k;
        a.set(bladeAt(s, at, s.base + (s.tip - s.base) * 0.35), i * 6);
        a.set(bladeAt(s, at, s.tip), i * 6 + 3);
      }
    }
    this.mesh.material.uniforms.uLine.value = s.line === 'thrust' ? 1 : 0;
    this.positions.needsUpdate = true;
    this.mesh.material.uniforms.uFade.value = Math.min(1, fade * 1.15);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
