/**
 * Which move a fighter plays: class x (combo step | Heavy | Dash art | kick) -> a move id in
 * `tracks.ts`. The driver (Melee) supplies the timing; these only name the motion.
 */
import { CARRIES, MOVES, type Carry } from './tracks';
import type { Move } from './sample';

/** The combat classes, as `weapons/classes.ts` names them (kept as strings: this folder imports nothing outside itself). */
export type AnimClass = 'unarmed' | 'jian' | 'twin_daggers' | 'dao' | 'greatsword' | 'spear' | 'staff';

interface MoveSet {
  /** The combo, in order; the last is the finisher. */
  light: readonly string[];
  heavy: string;
  dash: string | null;
  carry: string | null;
}

const JIAN: MoveSet = { light: ['jian_1', 'jian_2', 'jian_3'], heavy: 'jian_heavy', dash: 'jian_dash', carry: 'jian' };

export const MOVE_SETS: Record<AnimClass, MoveSet> = {
  unarmed: { light: ['fist_1', 'fist_2', 'fist_3', 'fist_4'], heavy: 'fist_heavy', dash: 'fist_dash', carry: null },
  jian: JIAN,
  // (The other five classes borrow the jian's form until their own move sets land.)
  twin_daggers: JIAN,
  dao: JIAN,
  greatsword: JIAN,
  spear: JIAN,
  staff: JIAN,
};

const must = (id: string): Move => {
  const m = MOVES[id];
  if (!m) throw new Error(`no move '${id}'`);
  return m;
};

/** Hit `step` (0-based) of the class's combo. */
export function lightMove(cls: AnimClass, step: number): Move {
  const set = MOVE_SETS[cls].light;
  return must(set[((step % set.length) + set.length) % set.length]);
}
export const heavyMove = (cls: AnimClass): Move => must(MOVE_SETS[cls].heavy);
export const dashMove = (cls: AnimClass): Move | null => (MOVE_SETS[cls].dash ? must(MOVE_SETS[cls].dash!) : null);
export const kickMove = (): Move => must('kick');
export const toolMove = (id: 'hammer' | 'recoil'): Move => must(id);

/** How the class's weapon is carried between moves (null: empty hands). */
export const carryOf = (cls: AnimClass): Carry | null => (MOVE_SETS[cls].carry ? CARRIES[MOVE_SETS[cls].carry!] : null);
export const toolCarry = (id: 'hammer' | 'launcher' | 'bracer' | 'talisman'): Carry => CARRIES[id];
