/**
 * Tiny typed event bus — LOCKED shared plumbing. Pure (safe in tests).
 */
import type { Vector3 } from 'three';
import type { VoxelRecord } from '../voxel/VoxelWorld';

export interface GameEvents {
  /** Any explosion (rocket, fireball). */
  explosion: { position: Vector3; radius: number; removed: number };
  /** Voxels restored by the hammer. */
  repair: { voxels: readonly VoxelRecord[]; position: Vector3 };
  /** Whole town was reset (G). */
  townReset: {};
  playerDamaged: { amount: number; hp: number };
  playerRespawn: {};
  /** Successful GOLD parry reflect. */
  parry: { position: Vector3 };
  slotChanged: { slot: number };
  dayNight: { isNight: boolean };
  /** Movement moments (for HUD juice / audio): 'dash' | 'jump' | 'doubleJump' | 'dashJump' | 'wallRun' | 'wallKick' | 'grapple' | 'grappleJump' | 'flyOn' | 'flyOff' | 'land' */
  move: { kind: string };
  masterHit: { name: string; amount: number; position: Vector3 };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<string, Handler<any>[]>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let list = this.handlers.get(type);
    if (!list) this.handlers.set(type, (list = []));
    list.push(fn);
    return () => {
      const i = list!.indexOf(fn);
      if (i >= 0) list!.splice(i, 1);
    };
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](payload);
  }
}
