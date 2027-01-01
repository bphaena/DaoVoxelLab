/**
 * The mouse panels' arbiter: the one place that decides whether the pointer is free.
 *
 * A mouse panel (the conversation, the Chief's Desk, the Inventory, a counter's Trade panel, the
 * Forge) registers under a name and says when it opens and closes. While any of them is open the
 * pointer lock is released and `game.mousePanel` is set, so the click-to-enter overlay stays away;
 * when the last one closes the pointer is captured again. Opening a second panel while one is open,
 * or closing one of two, changes nothing for the pointer.
 *
 * Pure: no DOM, no three.js. One arbiter per game (`mousePanelsOf`).
 */

/** What the arbiter drives: the game's flag and the input's pointer lock. */
export interface MousePanelHost {
  game: { mousePanel: boolean };
  input: { exitLock(): void; requestLock(): void };
}

export class MousePanels {
  private readonly open = new Set<string>();

  constructor(private readonly host: MousePanelHost) {}

  /** True while any panel is open. */
  get any(): boolean {
    return this.open.size > 0;
  }

  isOpen(id: string): boolean {
    return this.open.has(id);
  }

  /** The names of the open panels, in the order they opened. */
  get names(): string[] {
    return [...this.open];
  }

  /** A panel opened or closed. Returns true if that freed or re-captured the pointer. */
  set(id: string, on: boolean): boolean {
    const was = this.any;
    if (on) this.open.add(id);
    else this.open.delete(id);
    const now = this.any;
    if (now === was) return false;
    this.host.game.mousePanel = now;
    if (now) this.host.input.exitLock();
    else this.host.input.requestLock();
    return true;
  }
}

const arbiters = new WeakMap<object, MousePanels>();

/** The game's one arbiter (made on first use, keyed by its `game` state object). */
export function mousePanelsOf(host: MousePanelHost): MousePanels {
  let a = arbiters.get(host.game);
  if (!a) arbiters.set(host.game, (a = new MousePanels(host)));
  return a;
}
