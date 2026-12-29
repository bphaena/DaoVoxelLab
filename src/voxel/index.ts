// STUB — replaced by Module 1 (voxel). Keeps the project compiling while modules are built in parallel.
import * as THREE from 'three';
import type { GameContext, IVoxelSystem, IPrefabRegistry, IEffects, TownLandmarks } from '../types';
import { BlockId } from './blocks';

export function createVoxelSystem(ctx: GameContext): IVoxelSystem {
  ctx.world.fill(0, 1, 0, ctx.world.sizeX - 1, 8, ctx.world.sizeZ - 1, BlockId.Stone);
  const prefabs: IPrefabRegistry = {
    prefabs: [],
    register: (name, min, max) => ({ id: 0, name, min, max, totalVoxels: 0, missingVoxels: 0 }),
    integrity: () => 1,
    missingNear: () => [],
    repairNear: () => [],
    repairAll: () => 0,
    nearestDamaged: () => null,
  };
  const fx: IEffects = { spawnDebris() {}, burst() {}, flash() {}, shockwave() {}, update() {} };
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const landmarks: TownLandmarks = {
    spawn: p(64, 9, 80), spawnYaw: 0, plazaCenter: p(64, 9, 64), dojoCenter: p(64, 9, 40),
    orbSpot: p(64, 9, 40), fireMasterSpot: p(56, 9, 34), skyMasterSpot: p(72, 9, 34),
    overviewEye: p(30, 40, 100), rooftopSpot: p(64, 9, 64), mainPavilionCenter: p(64, 12, 64),
  };
  ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
  return {
    prefabs, fx, landmarks,
    update() {}, render() { ctx.renderer.render(ctx.scene, ctx.camera); }, resize() {},
    resetTown() {}, setNight(n) { ctx.game.isNight = n; }, toggleDayNight() { ctx.game.isNight = !ctx.game.isNight; },
    explode: (pos, r) => ctx.world.carveSphere(pos.x, pos.y, pos.z, r), flushMeshes() {},
  };
}
