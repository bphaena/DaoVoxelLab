import { describe, expect, it } from 'vitest';
import { CONTROLS, controlLabel, hintLine, overlayRows, stripKeys } from '../src/ui/controls';
import { HOTBAR_SLOTS } from '../src/types';

const README = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];

/** First-column cells of the README's Controls table. */
function readmeKeys(): { cells: string[]; tokens: Set<string> } {
  const from = README.indexOf('## Controls');
  const to = README.indexOf('### Hotbar', from);
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const cells = README.slice(from, to).split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split(' | ')[0].slice(2).trim());
  const tokens = new Set<string>();
  for (const c of cells) for (const m of c.matchAll(/`` (.+?) ``|`([^`]+)`/g)) tokens.add(m[1] ?? m[2]);
  return { cells, tokens };
}

describe('controls: one table for the overlay, the corner strip and the README', () => {
  it('every control is in the README\'s Controls table', () => {
    const { cells, tokens } = readmeKeys();
    expect(cells.length).toBeGreaterThan(20);
    for (const c of CONTROLS) {
      for (const k of c.keys) {
        if (k.length > 1 && k.startsWith('`')) expect(cells, k).toContain(k);
        else expect(tokens.has(k), `README Controls has no \`${k}\` (${c.action})`).toBe(true);
      }
    }
  });

  it('the new fighting keys are bound once each and documented', () => {
    const { tokens } = readmeKeys();
    for (const k of ['LMB', 'RMB', 'X', 'MMB', '`']) {
      expect(CONTROLS.filter((c) => c.group !== 'system' && c.keys.includes(k)), k).toHaveLength(1);
      expect(tokens.has(k)).toBe(true);
    }
    // Tab stays the Feel Tuner.
    expect(CONTROLS.find((c) => c.keys.includes('Tab'))!.strip).toBe('Tuner');
  });

  it('no gameplay key is listed twice', () => {
    const seen = new Map<string, string>();
    for (const c of CONTROLS) {
      for (const k of c.keys) {
        expect(seen.has(k), `${k}: ${seen.get(k)} and ${c.action}`).toBe(false);
        seen.set(k, c.action);
      }
    }
  });

  it('the overlay and the strip render from it', () => {
    expect(overlayRows('move').map((r) => r[0])).toEqual(['WASD', 'Space', 'Shift', 'E', 'F']);
    expect(overlayRows('fight').map((r) => r[0])).toEqual(['LMB', 'RMB', 'X', 'MMB / `', '1 again']);
    expect(overlayRows('system').map((r) => r[0])).toEqual(['R', 'Tab', 'L', '1-4', 'P / K', '[ ]', 'B', 'N', 'G', 'I']);
    expect(stripKeys()).toEqual([['[Tab]', 'Tuner'], ['[L]', 'Ledger'], ['[B]', 'Labels'], ['[N]', 'Skip to Dusk/Dawn'], ['[G]', 'Reset Town'], ['[Shift+G]', 'New Realm']]);
    expect(hintLine('move')).toBe('WASD move · Space jump/double/wall-run · Shift dash · E grapple / talk · F flying sword (Space up, Z down)');
    expect(hintLine('fight', ['C', 'V', 'Q'])).toBe('C Shockwave Slam · V Crescent Wave · Q Thunder Palm');
    for (const c of CONTROLS) expect(controlLabel(c).length).toBeGreaterThan(0);
  });

  it('the hotbar names in the README are the hotbar\'s', () => {
    const from = README.indexOf('### Hotbar');
    const lines = README.slice(from, README.indexOf('###', from + 5)).split('\n').filter((l) => /^\d\. \*\*/.test(l));
    expect(lines).toHaveLength(HOTBAR_SLOTS.length);
    HOTBAR_SLOTS.forEach((s, i) => expect(lines[i], s.name).toContain(`**${s.short === 'Weapon' || s.short === 'Launcher' ? s.name.replace(' & Qi Shield', '') : lines[i].match(/\*\*(.+?)\*\*/)![1]}**`));
  });
});
