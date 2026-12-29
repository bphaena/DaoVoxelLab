// STUB — replaced by Module 2 (player). Keeps the project compiling while modules are built in parallel.
import * as THREE from 'three';
import type { GameContext, IPlayer } from '../types';
import { lookDirection } from '../types';
import { PlayerState } from './PlayerState';

export function createPlayer(ctx: GameContext): IPlayer {
  const state = new PlayerState();
  state.position.copy(ctx.voxel.landmarks.spawn);
  const object = new THREE.Object3D();
  ctx.scene.add(object);
  const dir = new THREE.Vector3();
  return {
    state, object,
    update() {
      ctx.camera.position.copy(state.eyePosition());
      ctx.camera.lookAt(state.eyePosition().add(lookDirection(state.yaw, state.pitch, dir)));
    },
    getAimRay: () => ({ origin: state.eyePosition(), direction: lookDirection(state.yaw, state.pitch, new THREE.Vector3()) }),
    getAimPoint: (maxDist, out = new THREE.Vector3()) =>
      out.copy(state.eyePosition()).addScaledVector(lookDirection(state.yaw, state.pitch, dir), maxDist),
    applyImpulse(v) { state.velocity.add(v); },
    damage(a) { state.hp = Math.max(0, state.hp - a); }, heal(a) { state.hp = Math.min(state.maxHp, state.hp + a); },
    teleport(p, yaw, pitch) { state.position.copy(p); state.velocity.set(0, 0, 0); if (yaw !== undefined) state.yaw = yaw; if (pitch !== undefined) state.pitch = pitch; },
    setLook(yaw, pitch) { state.yaw = yaw; state.pitch = pitch; },
    fireGrapple: () => false, releaseGrapple() {}, toggleFlyingSword() {}, addShake() {}, unstuck() {}, respawn() {},
  };
}
