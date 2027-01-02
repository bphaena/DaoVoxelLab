/**
 * The school's use of the shared lesson board (`VillageHudState.board`): rows with a key each, a
 * handler behind the key, closed by E / Esc or by walking away. One at a time, like every board.
 */
import type { GameContext, VillageHudState, VillageJobOption } from '../../types';

export interface BoardRow extends VillageJobOption {
  /** What the row's key does. A row without one is read, not pressed. */
  run?: () => void;
}

export interface BoardPage {
  title: string;
  subtitle: string;
  rows: BoardRow[];
  footer: string;
}

const CODES: Record<string, readonly string[]> = {
  '1': ['Digit1', 'Numpad1'], '2': ['Digit2', 'Numpad2'], '3': ['Digit3', 'Numpad3'], '4': ['Digit4', 'Numpad4'], '5': ['Digit5', 'Numpad5'],
};

export class DojoBoard {
  isOpen = false;
  private page: (() => BoardPage) | null = null;
  private at: (() => { x: number; z: number }) | null = null;
  private rows: BoardRow[] = [];

  constructor(private readonly ctx: GameContext, private readonly hud: VillageHudState) {}

  /** Open on a page that is rebuilt every frame (`page`), anchored to whoever or whatever it belongs to. */
  open(page: () => BoardPage, at: () => { x: number; z: number }): void {
    this.page = page;
    this.at = at;
    this.isOpen = true;
    this.hud.board.open = true;
    this.hud.prompt = null;
    this.ctx.combat.setMastersPassive(true);
    this.fill();
  }

  close(quiet = false): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.page = null;
    this.hud.board.open = false;
    this.hud.board.tabs = undefined;
    this.hud.board.empty = undefined;
    this.ctx.combat.setMastersPassive(false);
    if (!quiet) this.ctx.audio.play('ui', 0.5, 0.9);
  }

  private fill(): void {
    if (!this.page) return;
    const p = this.page(), b = this.hud.board;
    this.rows = p.rows;
    b.title = p.title;
    b.subtitle = p.subtitle;
    b.options = p.rows;
    b.footer = p.footer;
    b.tabs = undefined;
    b.empty = undefined;
  }

  /** Keys, and the page kept fresh. */
  update(): void {
    if (!this.isOpen) return;
    const input = this.ctx.input;
    for (const row of this.rows) {
      if (!row.run) continue;
      const codes = CODES[row.key];
      if (codes && codes.some((c) => input.rawPressed(c))) {
        row.run();
        if (this.isOpen) this.fill();
        return;
      }
    }
    const p = this.ctx.player.state.position, a = this.at?.();
    if (input.rawPressed('KeyE') || input.rawPressed('Escape') || (a && Math.hypot(p.x - a.x, p.z - a.z) > 7)) {
      this.close();
      return;
    }
    this.fill();
  }
}
