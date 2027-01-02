/** three.js side: build a sword, and turn the player's figure through a move's spin. */
import type { Object3D } from 'three';
import { GearRig, type GearOptions } from '../gear/rig';
import type { Element, SignatureMove, SignatureSwordId } from './schema';
import { signatureSword } from './swords';
import { turnAt } from './track';

export interface SwordOptions extends GearOptions {
  /** Repaints the accents, trim and glow. Looks only. */
  element?: Element;
}

/** `buildSignatureSword('thunder_jade_jian', { element: 'frost' })`: sockets `tip`, `base`, `offhand` (two-hander), `L:tip`, `L:base` (pair). */
export const buildSignatureSword = (id: SignatureSwordId, { element, ...options }: SwordOptions = {}): GearRig => new GearRig(signatureSword(id, element), options);

/**
 * Face the whole figure where `move` has it at `t` (null: forward again). Call it right before
 * `PlayerAvatar.update`. It turns the group that carries the body, not `root`, whose `rotation.y`
 * stays the body yaw and nothing else.
 */
export function spinFigure(avatar: { readonly root: Object3D; readonly hinges: { readonly lift: Object3D } }, move: SignatureMove | null, t = 0): void {
  let o = avatar.hinges.lift;
  while (o.parent && o.parent !== avatar.root) o = o.parent;
  o.rotation.y = move ? turnAt(move, t) : 0;
}
