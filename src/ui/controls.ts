/**
 * Every control the game has, once. The click-to-play overlay and the corner hint strip render
 * from this list, and a test checks that the README's Controls table names every entry, so the
 * three can no longer drift apart. Keys are shown as the player reads them, not as key codes.
 */
export type ControlGroup = 'move' | 'fight' | 'system';

export interface Control {
  /** Key labels as the README's first column writes them (each must appear in one row there). */
  keys: readonly string[];
  /** What the overlay shows in its key column (defaults to the keys joined with " / "). */
  label?: string;
  /** Overlay text (may hold <em> asides). */
  action: string;
  group: ControlGroup;
  /** Short name on the corner strip's first row ("[Tab] Tuner"). */
  strip?: string;
  /** Phrase on the corner strip's move lines ("Shift dash"). */
  hint?: string;
}

export const CONTROLS: readonly Control[] = [
  // ---- movement
  { keys: ['W A S D'], label: 'WASD', action: 'Move', group: 'move', hint: 'WASD move' },
  { keys: ['Space'], action: 'Jump · double jump · wall-run & wall-kick', group: 'move', hint: 'Space jump/double/wall-run' },
  { keys: ['Shift'], action: 'Dash <em>(1 pip · jump out to dash-jump)</em>', group: 'move', hint: 'Shift dash' },
  { keys: ['E'], action: 'Talk to anyone / work / trade at a counter / read the Technique Stele / use the Rune Workbench when prompted · else Qi grapple <em>(Space to cancel-leap)</em>', group: 'move', hint: 'E grapple / talk' },
  { keys: ['F'], action: 'Flying sword <em>(Shift to Qi-boost)</em>', group: 'move', hint: 'F flying sword (Space up, Z down)' },
  // ---- fighting
  { keys: ['LMB'], action: 'Strike with the weapon in hand <em>(hold and release for its Heavy · click in a dash for its Dash art)</em>', group: 'fight', hint: 'LMB strike (hold: Heavy)' },
  { keys: ['RMB'], action: 'Qi shield <em>(raise it late for a Perfect Parry · held, hits become Strain)</em>', group: 'fight', hint: 'RMB shield' },
  { keys: ['X'], action: 'Kick <em>(1 pip · goes through a block, bursts doors)</em>', group: 'fight', hint: 'X kick' },
  { keys: ['MMB', '`'], label: 'MMB / `', action: 'Lock on to the target nearest the crosshair <em>(again to let go · wheel: next target)</em>', group: 'fight', hint: 'MMB lock-on' },
  { keys: ['`1`–`5` / scroll'], label: '1 again', action: 'Change weapon: Primary, Secondary, Fists', group: 'fight', hint: '1 again: change weapon' },
  { keys: ['C'], action: 'Technique slot C <em>(Qi Shockwave Slam, or the one you set at the Rune Workbench)</em>', group: 'fight', hint: 'C Shockwave Slam' },
  { keys: ['V'], action: 'Technique slot V <em>(Crescent Sword Wave, or the one you set)</em>', group: 'fight', hint: 'V Crescent Wave' },
  { keys: ['Q'], action: 'Technique slot Q <em>(Thunder Palm, or the one you set)</em>', group: 'fight', hint: 'Q Thunder Palm' },
  // ---- tools and the world
  { keys: ['R'], action: 'Quick hammer repair', group: 'system' },
  { keys: ['Tab'], action: 'Live Feel Tuner', group: 'system', strip: 'Tuner' },
  { keys: ['L'], action: 'Ledger <em>(←/→ tabs: each town&rsquo;s books · Caravans &amp; Region · Chronicle &amp; Web)</em>', group: 'system', strip: 'Ledger' },
  { keys: ['`1`–`4` / mouse'], label: '1-4', action: 'Quick replies while talking <em>(or click to build a sentence)</em>', group: 'system' },
  { keys: ['P', 'K'], action: 'When WANTED: pay the fine / surrender <em>(or blast the cell bars)</em>', group: 'system' },
  { keys: ['[', ']'], label: '[ ]', action: 'Time slower / faster', group: 'system' },
  { keys: ['B'], action: 'Building labels on / off', group: 'system', strip: 'Labels' },
  { keys: ['N'], action: 'Skip to dusk / dawn, realm-wide <em>(during a raid: settles it without you)</em>', group: 'system', strip: 'Skip to Dusk/Dawn' },
  { keys: ['G'], action: 'Restore the town you are in <em>(Shift+G: a new realm)</em>', group: 'system', strip: 'Reset Town' },
  { keys: ['Shift+G'], action: 'A new realm', group: 'system', strip: 'New Realm' },
  { keys: ['I'], action: 'Inventory: weapons, equipment and looks <em>(drag, or double-click)</em>', group: 'system' },
  { keys: ['T', 'Y'], action: 'At a forge: commission, reforge or the shelf / donate ore and shards', group: 'system', hint: 'Forge: T commission / reforge, Y donate' },
];

export const controlLabel = (c: Control): string => c.label ?? c.keys.join(' / ');

/** Overlay rows for a group: [key column, action]. */
export function overlayRows(group: ControlGroup): [string, string][] {
  // (Shift+G rides on G's row in the overlay; the Qi skills and the forge have their own lines elsewhere.)
  return CONTROLS.filter((c) => c.group === group && !(c.strip === 'New Realm') && !c.keys.includes('T') && !['C', 'V', 'Q'].includes(c.keys[0])).map((c) => [controlLabel(c), c.action]);
}

/** The corner strip's first row: [key, short name]. */
export function stripKeys(): [string, string][] {
  return CONTROLS.filter((c) => c.strip).map((c) => [`[${controlLabel(c)}]`, c.strip!]);
}

/** The corner strip's move lines, built from the hints of a group. */
export function hintLine(group: ControlGroup, only?: readonly string[]): string {
  return CONTROLS.filter((c) => c.group === group && c.hint && (!only || only.includes(c.keys[0]))).map((c) => c.hint).join(' · ');
}
