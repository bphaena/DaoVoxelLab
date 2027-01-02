/**
 * Tiny typed event bus — LOCKED shared plumbing. Pure (safe in tests).
 */
import type { Vector3 } from 'three';
import type { VoxelRecord } from '../voxel/VoxelWorld';

export interface GameEvents {
  /** Any explosion (rocket, fireball). */
  explosion: { position: Vector3; radius: number; removed: number; source?: 'player' | 'enemy' };
  /** Voxels restored by the hammer. */
  repair: { voxels: readonly VoxelRecord[]; position: Vector3 };
  /** Whole town was reset (G). */
  townReset: {};
  playerDamaged: { amount: number; hp: number };
  playerRespawn: {};
  /**
   * A Counter Clash: the technique `key` answered an art of `intent`. `target` is whose art it
   * was (null when nobody could be found for a braced blow); `punished` is the other way round:
   * a fighter who read the technique clashed the player. `answers` and `own` are the technique's
   * (what it stops, and what it is itself), for a fighter who remembers how it was answered.
   */
  counterClash: { target: unknown; intent: string; key: string; answers: readonly string[]; own: string | null; multiplier: number; steps: number; punished: boolean };
  /** Successful GOLD parry reflect. */
  parry: { position: Vector3 };
  slotChanged: { slot: number };
  dayNight: { isNight: boolean };
  /** Movement moments (for HUD juice / audio): 'dash' | 'jump' | 'doubleJump' | 'dashJump' | 'wallRun' | 'wallKick' | 'grapple' | 'grappleJump' | 'flyOn' | 'flyOff' | 'land' */
  move: { kind: string };
  masterHit: { name: string; amount: number; position: Vector3 };
  /** A Qi skill fired: 0 = Slam (C), 1 = Crescent Wave (V), 2 = Thunder Palm (Q). */
  skill: { index: number };
  /** Tuner test button: send a raid pack at the village now. */
  summonRaid: {};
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
