/**
 * GhostVoxels — the repair preview. Missing blueprint voxels near the player are drawn
 * as faint translucent cubes with bright edges (one InstancedMesh). They are always
 * faintly visible near damage and turn bright gold while the Repair Hammer is selected.
 */
import * as THREE from 'three';
import type { GameContext } from '../types';
import { BLOCKS } from './blocks';
import type { PrefabRegistry } from './PrefabRegistry';

const MAX_GHOSTS = 1500;
const GHOST_RADIUS = 16;
const HAMMER_SLOT = 4;

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vTint;
varying float vPhase;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #else
    vTint = vec3(1.0);
  #endif
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vPhase = dot(floor(wp.xyz), vec3(0.37, 0.61, 0.23));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform float uHammer;
varying vec2 vUv;
varying vec3 vTint;
varying float vPhase;
void main() {
  vec2 e = abs(vUv - 0.5) * 2.0;
  float edge = smoothstep(0.78, 0.98, max(e.x, e.y));
  float pulse = 0.72 + 0.28 * sin(uTime * 3.2 + vPhase * 2.0);
  vec3 glow = mix(uTintA, uTintB, uHammer);
  vec3 col = mix(vTint, glow, 0.55 + 0.25 * edge);
  float a = (0.13 + 0.87 * edge) * uStrength * pulse;
  gl_FragColor = vec4(col * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class GhostVoxels {
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private timer = 0;
  private lastRevision = -1;
  private readonly lastPos = new THREE.Vector3(1e9, 0, 0);
  private infoTimer = 0;
  private hammer = 0;
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  /** Number of ghost cubes currently shown. */
  count = 0;

  constructor(private readonly ctx: GameContext, private readonly prefabs: PrefabRegistry) {
    const geo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0.3 },
        uHammer: { value: 0 },
        uTintA: { value: new THREE.Color(0x9ff6ff) },
        uTintB: { value: new THREE.Color(0xffd36b) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, MAX_GHOSTS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.set(0xffffff));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.name = 'ghost-voxels';
  }

  /** Force a rebuild on the next update (town reset, etc.). */
  invalidate(): void {
    this.lastRevision = -1;
    this.timer = 0;
    this.infoTimer = 0;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    // The player module is created after us, so it may not exist during the very first frames.
    const player = ctx.player as GameContext['player'] | undefined;
    const pos = player ? player.state.position : ctx.camera.position;

    const hammerOn = ctx.game.activeSlot === HAMMER_SLOT ? 1 : 0;
    this.hammer += (hammerOn - this.hammer) * Math.min(1, dt * 10);
    const u = this.material.uniforms;
    u.uTime.value = ctx.game.time;
    u.uHammer.value = this.hammer;
    u.uStrength.value = 0.2 + 0.62 * this.hammer;

    this.timer -= dt;
    const revision = ctx.world.revision;
    const moved = this.lastPos.distanceToSquared(pos) > 2.25;
    if ((revision !== this.lastRevision && this.timer <= 0.12) || (moved && this.timer <= 0)) {
      this.timer = 0.2;
      this.lastRevision = revision;
      this.lastPos.copy(pos);
      this.rebuild(pos);
    }

    this.infoTimer -= dt;
    if (this.infoTimer <= 0) {
      this.infoTimer = 0.2;
      const p = this.prefabs.nearestDamaged(pos.x, pos.y + 0.9, pos.z, 20);
      const cur = ctx.game.nearestDamagedPrefab;
      if (!p) {
        ctx.game.nearestDamagedPrefab = null;
      } else {
        const integrity = this.prefabs.integrity(p.id);
        if (cur) {
          cur.name = p.name;
          cur.integrity = integrity;
        } else {
          ctx.game.nearestDamagedPrefab = { name: p.name, integrity };
        }
      }
    }
  }

  private rebuild(pos: THREE.Vector3): void {
    const list = this.prefabs.totalMissing() === 0 ? [] : this.prefabs.missingNear(pos.x, pos.y + 0.9, pos.z, GHOST_RADIUS, MAX_GHOSTS);
    const n = Math.min(list.length, MAX_GHOSTS);
    for (let i = 0; i < n; i++) {
      const v = list[i];
      this.m.makeTranslation(v.x + 0.5, v.y + 0.5, v.z + 0.5);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.c.set(BLOCKS[v.id]?.color ?? 0xffffff));
    }
    this.mesh.count = n;
    this.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
