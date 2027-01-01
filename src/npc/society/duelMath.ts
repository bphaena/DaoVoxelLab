/**
 * The rules of a street bout with the player, as pure numbers (no three.js, no world, no dice).
 * The challenger fights with the road-foe brain under the `DUELIST` profile (`roadFoeMath`); this
 * file only says when the bout is over and who has it.
 */

export const BOUT = {
  /** The challenger's bout health: he yields when it is gone. */
  hp: 70,
  /** The bout is lost if it is not finished in this many seconds. */
  seconds: 75,
  /** Walk further than this from the challenger and the bout is forfeit. */
  ring: 28,
  /** The player is beaten when their HP falls to this. */
  beatenAt: 30,
  /** A Perfect Parry costs the challenger this much bout health on top of the stagger. */
  parryCost: 12,
} as const;

export type BoutVerdict = 'none' | 'won' | 'beaten' | 'walked' | 'timeout';

/**
 * Checked every frame once the bout is on, in this order: the challenger is out of bout health
 * (or knocked out), the player is beaten, the player has left the ring, time has run out.
 */
export function boutVerdict(foeHp: number, foeDown: boolean, playerHp: number, dist: number, seconds: number): BoutVerdict {
  if (foeDown || foeHp <= 0) return 'won';
  if (playerHp <= BOUT.beatenAt) return 'beaten';
  if (dist > BOUT.ring) return 'walked';
  if (seconds > BOUT.seconds) return 'timeout';
  return 'none';
}
