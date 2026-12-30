/**
 * Pickups — floating voxel drops (plan §4.3): ore chunks, spirit shards, a Guardian Core. They
 * pop out of a dead monster, settle to a slow bob, and fly to the player inside the magnet radius.
 */
import * as THREE from 'three';
import type { GameContext } from '../types';
import { glowMaterial, makeGlowSprite, vertexLitMaterial, tintedBox, mergeParts } from '../combat/gfx';

export type PickupKind = 'ore' | 'shard' | 'core' | 'food';

const MAGNET = 3;
const COLLECT = 0.7;
const LIFE = 240;
const COLOR: Record<PickupKind, number> = { ore: 0xb9a48a, shard: 0x8f7bff, core: 0xffb347, food: 0xe6c65a };

interface Pickup {
  kind: PickupKind;
  count: number;
  mesh: THREE.Mesh;
  glow: THREE.Sprite;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  rest: number;
  active: boolean;
}

export class Pickups {
  onCollect: ((kind: PickupKind, count: number) => void) | null = null;
  private readonly list: Pickup[] = [];
  private readonly geo: Record<PickupKind, THREE.BufferGeometry>;
  private readonly mat: Record<PickupKind, THREE.Material>;
  private readonly v = new THREE.Vector3();

  constructor(private readonly ctx: GameContext) {
    const ore = mergeParts([
      tintedBox(0x8a7a68, 0.34, 0.3, 0.34, 0, 0, 0),
      tintedBox(0xd8b98a, 0.14, 0.14, 0.14, 0.12, 0.1, 0.1),
      tintedBox(0xc9a276, 0.12, 0.12, 0.12, -0.12, -0.06, 0.12),
    ]);
    const shard = new THREE.OctahedronGeometry(0.24, 0);
    shard.scale(0.7, 1.5, 0.7);
    const core = new THREE.OctahedronGeometry(0.42, 0);
    const food = mergeParts([
      tintedBox(0xc8a468, 0.44, 0.4, 0.36, 0, 0, 0),
      tintedBox(0x8a6a3a, 0.2, 0.12, 0.2, 0, 0.26, 0),
    ]);
    this.geo = { ore, shard, core, food };
    this.mat = { ore: vertexLitMaterial(0.35), shard: glowMaterial(COLOR.shard, 1.6), core: glowMaterial(COLOR.core, 2.2), food: vertexLitMaterial(0.35) };
  }

  get count(): number {
    let n = 0;
    for (const p of this.list) if (p.active) n++;
    return n;
  }

  drop(at: { x: number; y: number; z: number }, kind: PickupKind, count: number): void {
    if (!(count > 0)) return;
    // One visible piece per unit up to a handful; the rest ride along on the last piece.
    const pieces = kind === 'core' || kind === 'food' ? 1 : Math.min(count, 5);
    let left = count;
    for (let i = 0; i < pieces; i++) {
      const n = i === pieces - 1 ? left : 1;
      left -= n;
      let p = this.list.find((q) => !q.active);
      if (!p) {
        const mesh = new THREE.Mesh(this.geo[kind], this.mat[kind]);
        const glow = makeGlowSprite(COLOR[kind], 1.5, 0.5);
        this.ctx.scene.add(mesh, glow);
        p = { kind, count: 0, mesh, glow, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, rest: 0, active: false };
        this.list.push(p);
      }
      p.kind = kind;
      p.count = n;
      p.mesh.geometry = this.geo[kind];
      p.mesh.material = this.mat[kind];
      p.glow.material.color.setHex(COLOR[kind]);
      p.glow.scale.setScalar(kind === 'core' ? 2.6 : 1.4);
      p.pos.set(at.x, at.y + 0.6, at.z);
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
      p.vel.set(Math.cos(a) * s, 5 + Math.random() * 2.5, Math.sin(a) * s);
      p.age = 0;
      p.rest = 0;
      p.active = true;
      p.mesh.visible = p.glow.visible = true;
    }
  }

  clear(): void {
    for (const p of this.list) {
      p.active = false;
      p.mesh.visible = p.glow.visible = false;
    }
  }

  update(dt: number): void {
    const world = this.ctx.world, state = this.ctx.player.state;
    const chest = this.v.set(state.position.x, state.position.y + 1, state.position.z);
    for (const p of this.list) {
      if (!p.active) continue;
      p.age += dt;
      const d = p.pos.distanceTo(chest);
      if (p.age > 0.35 && state.hp > 0 && d < MAGNET) {
        // Magnet: fly to the player, faster the closer it is.
        const pull = 9 + (MAGNET - d) * 9;
        p.vel.set((chest.x - p.pos.x) / Math.max(d, 0.01) * pull, (chest.y - p.pos.y) / Math.max(d, 0.01) * pull, (chest.z - p.pos.z) / Math.max(d, 0.01) * pull);
        p.pos.addScaledVector(p.vel, dt);
        if (d < COLLECT) {
          p.active = false;
          p.mesh.visible = p.glow.visible = false;
          this.onCollect?.(p.kind, p.count);
          continue;
        }
      } else {
        // Pop out, fall, then hover just above the floor.
        p.vel.y -= 22 * dt;
        const nx = p.pos.x + p.vel.x * dt, nz = p.pos.z + p.vel.z * dt;
        if (!world.isSolidAt(nx, p.pos.y, nz)) {
          p.pos.x = nx;
          p.pos.z = nz;
        } else {
          p.vel.x = p.vel.z = 0;
        }
        const ny = p.pos.y + p.vel.y * dt;
        if (p.vel.y < 0 && world.isSolidAt(p.pos.x, ny - 0.45, p.pos.z)) {
          p.vel.set(0, 0, 0);
          p.rest += dt;
        } else if (p.vel.y > 0 && world.isSolidAt(p.pos.x, ny + 0.3, p.pos.z)) {
          p.vel.y = 0;
        } else {
          p.pos.y = ny;
        }
        if (p.pos.y < 1) p.pos.y = 1;
      }
      if (p.age > LIFE) {
        p.active = false;
        p.mesh.visible = p.glow.visible = false;
        continue;
      }
      const bob = Math.sin(p.age * 3 + p.pos.x) * 0.1;
      p.mesh.position.set(p.pos.x, p.pos.y + bob, p.pos.z);
      p.mesh.rotation.y = p.age * 2.2;
      p.mesh.rotation.x = p.kind === 'ore' || p.kind === 'food' ? 0 : 0.3;
      p.glow.position.copy(p.mesh.position);
      // Blink for the last 10 s so nothing vanishes without warning.
      const blink = p.age > LIFE - 10 ? (Math.sin(p.age * 14) > 0 ? 1 : 0.2) : 1;
      p.glow.material.opacity = 0.45 * blink;
    }
  }
}
