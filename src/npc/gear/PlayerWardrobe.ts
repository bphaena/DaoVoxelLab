/**
 * The wardrobe on the player's avatar: the looks in `loadout.looks` (a hat, a back piece, a robe)
 * hung on the avatar's joints as the entity pack's wearables. Cosmetic: nothing here is read by
 * the sim or by combat.
 *
 * The starter look (`STARTER_KIT.look`) is the robe the avatar is built in, so wearing it, or
 * nothing, shows the avatar's own clothes.
 */
import type { Object3D } from 'three';
import type { PlayerWardrobeSeam } from '../../types';
import { STARTER_KIT, type LookSlot } from '../../sim/world';
import { WornItem, getWearable, socketsFromHinges, type PoseFrame } from '../../voxel/entities';
import type { SocketSet } from '../../voxel/entities/rig';

const SLOTS: readonly LookSlot[] = ['head', 'back', 'outfit'];

/** True when the look is drawn by the avatar itself rather than hung on it. */
export const isOwnRobe = (id: string | null): boolean => !id || id === STARTER_KIT.look;

export class PlayerWardrobe {
  private readonly sockets: SocketSet;
  private readonly items: Record<LookSlot, WornItem | null> = { head: null, back: null, outfit: null };
  /** What is on the avatar now, by slot. */
  readonly on: Record<LookSlot, string | null> = { head: null, back: null, outfit: null };
  private readonly frame: PoseFrame = { time: 0, clip: 'idle', pace: 0, phase: 0, swing: 0, bend: 0, distance: 0, steer: 0, drop: 0 };

  constructor(private readonly seam: PlayerWardrobeSeam) {
    this.sockets = socketsFromHinges(seam.hinges);
  }

  /** Put on exactly these looks. Returns true if anything changed. */
  apply(looks: Readonly<Record<LookSlot, string | null>>): boolean {
    let changed = false;
    for (const slot of SLOTS) {
      const want = slot === 'outfit' && isOwnRobe(looks[slot]) ? null : looks[slot];
      if (want === this.on[slot]) continue;
      changed = true;
      const old = this.items[slot];
      if (old) {
        for (const n of old.nodes) {
          const at = this.seam.worn.indexOf(n);
          if (at >= 0) this.seam.worn.splice(at, 1);
        }
        old.remove();
      }
      this.items[slot] = null;
      this.on[slot] = null;
      if (!want) continue;
      let item: WornItem;
      try {
        item = new WornItem(getWearable(want), this.sockets);
      } catch {
        continue; // a look this build cannot draw stays off; the sim still counts it as worn
      }
      this.items[slot] = item;
      this.on[slot] = want;
      for (const n of item.nodes) this.seam.worn.push(n as Object3D);
    }
    if (changed) this.seam.dress({ hat: !!this.on.head, back: !!this.on.back, robe: !!this.on.outfit });
    return changed;
  }

  /** Cloth sway: `speed` is the player's ground speed, `dt` the frame. */
  update(dt: number, time: number, speed: number): void {
    const f = this.frame;
    const moving = speed > 0.6;
    f.time = time;
    f.clip = moving ? 'walk' : 'idle';
    f.pace = Math.min(1.25, speed / 5);
    f.distance += speed * dt;
    f.phase = f.distance * 2.2;
    for (const slot of SLOTS) this.items[slot]?.pose(f);
  }
}
