/**
 * GhostVoxels — the repair preview. Missing blueprint voxels near the player are drawn
 * as translucent cubes with bright gold edges (one InstancedMesh). They only show while
 * the Repair Hammer is selected, fading in and out as the tool is switched.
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
varying float vFade;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #else
    vTint = vec3(1.0);
  #endif
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 cell = floor((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
  vPhase = dot(cell, vec3(0.37, 0.61, 0.23));
  vec4 mv = viewMatrix * wp;
  // Ghosts right in front of the lens fade out so they never fill the screen, and they
  // thin out toward the edge of the preview radius instead of popping.
  float dist = length(mv.xyz);
  vFade = smoothstep(1.4, 3.4, dist) * (1.0 - smoothstep(12.0, 16.5, dist));
  gl_Position = projectionMatrix * mv;
}
`;

// Plain alpha blending with colours kept below 1.0: overlapping ghosts can never stack
// up into HDR values, so they do not feed the bloom pass.
const FRAG = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform float uHammer;
varying vec2 vUv;
varying vec3 vTint;
varying float vPhase;
varying float vFade;
void main() {
  vec2 e = abs(vUv - 0.5) * 2.0;
  float edge = smoothstep(0.84, 0.97, max(e.x, e.y));
  float pulse = 0.8 + 0.2 * sin(uTime * 2.6 + vPhase * 2.0);
  vec3 glow = mix(uTintA, uTintB, uHammer);
  vec3 col = mix(vTint, glow, 0.35 + 0.45 * edge) * 0.82;
  float a = (0.3 + 0.7 * edge) * uStrength * pulse * vFade;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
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
  private readonly aim = new THREE.Vector3();
  /** Number of ghost cubes currently shown. */
  count = 0;

  constructor(private readonly ctx: GameContext, private readonly prefabs: PrefabRegistry) {
    // Inset cubes: visible gaps between neighbours, so they read as loose missing pieces.
    const geo = new THREE.BoxGeometry(0.86, 0.86, 0.86);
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
      blending: THREE.NormalBlending,
      side: THREE.FrontSide,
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

  /** Rebuild the cubes on this frame (the grid was hidden, so it may be stale). */
  private invalidateGrid(): void {
    this.lastRevision = -1;
    this.timer = 0;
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
    u.uStrength.value = 0.66 * this.hammer;
    // The rebuild grid belongs to the hammer: hidden (and not rebuilt) with any other tool.
    const show = this.hammer > 0.02;
    if (show && !this.mesh.visible) this.invalidateGrid();
    this.mesh.visible = show;

    this.timer -= dt;
    const revision = ctx.world.revision;
    const moved = this.lastPos.distanceToSquared(pos) > 2.25;
    if (show && ((revision !== this.lastRevision && this.timer <= 0.12) || (moved && this.timer <= 0))) {
      this.timer = 0.2;
      this.lastRevision = revision;
      this.lastPos.copy(pos);
      this.rebuild(pos);
    }

    this.infoTimer -= dt;
    if (this.infoTimer <= 0) {
      this.infoTimer = 0.2;
      // Prefer the prefab with the most damage around the player / under the crosshair
      // over whichever damaged prefab merely happens to be nearest.
      const aim = player ? player.getAimPoint(8, this.aim) : undefined;
      const p = this.prefabs.focusDamaged(pos.x, pos.y + 0.9, pos.z, 12, 20, aim, 5);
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
