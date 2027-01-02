/**
 * The Technique Rune Workbench's panel: a read-only view model in, commands out
 * (`src/ui/Workbench.ts` draws it, `src/npc/dojo/WorkbenchHost.ts` owns it).
 */
import type { RuneFamily, RuneId } from './sim/techniques';

/** One colour per rune family: the shelf column, the socket on the rail and the slot lit on the prop. */
export const RUNE_FAMILY_COLOR: Readonly<Record<RuneFamily, number>> = { shape: 0xffd36b, motion: 0x6ff2e0, intent: 0xff7a5c, amplifier: 0xb48cff };

/** One rune as the panel shows it. */
export interface RuneChip {
  id: RuneId;
  name: string;
  family: RuneFamily;
  /** Capacity weight. */
  weight: number;
  blurb: string;
  /** What it answers ('' when it answers nothing). */
  answers: string;
  /** Already on the rail. */
  used: boolean;
}

export interface WorkbenchTab {
  key: string;
  /** What the slot casts now ('' when nothing is set). */
  holds: string;
  active: boolean;
}

export interface WorkbenchReadout {
  name: string;
  /** A named form: its school. */
  school: string;
  /** The delivery in words. */
  delivery: string;
  qi: number;
  /** Strain the cast loads onto the caster's own guard. */
  strain: number;
  cooldown: number;
  damage: number;
  /** "Rushing Lunge", or '' for a brace. */
  is: string;
  /** "Heavy Smash, Rushing Lunge", or ''. */
  answers: string;
  /** What else it does, one line each. */
  notes: string[];
}

export interface WorkbenchView {
  open: boolean;
  /** Changes whenever anything the panel draws does. */
  serial: number;
  tabs: WorkbenchTab[];
  /** The runes known, by family in shelf order. Unknown runes are absent. */
  shelf: { family: RuneFamily; title: string; runes: RuneChip[] }[];
  /** Named forms known: a click puts one on the rail. */
  forms: { id: string; name: string; on: boolean }[];
  /** Five sockets, left to right (the prop's Rune Array: the far slot first, then clockwise). */
  rail: (RuneChip | null)[];
  weight: number;
  capacity: number;
  readout: WorkbenchReadout | null;
  /** Why the rail is not a technique yet ('' when it is). */
  problem: string;
  /** The last refusal ('' when none). */
  refusal: string;
  /** The rune whose words are shown under the shelf. */
  selected: RuneChip | null;
  /** "Set" would change the slot. */
  canSet: boolean;
  /** The rail is what the slot already holds. */
  isSet: boolean;
}

export type WorkbenchCmd =
  | { type: 'close' }
  | { type: 'tab'; i: number }
  | { type: 'select'; rune: RuneId }
  /** Put a shelf rune on the rail: on a socket, or appended when none is named. */
  | { type: 'place'; rune: RuneId; socket?: number }
  | { type: 'move'; from: number; to: number }
  | { type: 'remove'; socket: number }
  | { type: 'form'; id: string }
  | { type: 'clear' }
  | { type: 'set' };

export interface WorkbenchHud {
  view: WorkbenchView;
  dispatch(cmd: WorkbenchCmd): void;
}
