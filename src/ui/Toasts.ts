/** Short centre-top banners ("TOWN RESET", "GOLD PARRY!"). At most three stacked; CSS does the animation. */
import { el } from './dom';

const MAX_TOASTS = 3;
const LIFE_MS = 1600;

export class Toasts {
  private readonly root: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'dv-toasts', parent);
  }

  show(text: string, color?: string): void {
    while (this.root.childElementCount >= MAX_TOASTS) this.root.firstElementChild?.remove();
    const node = el('div', 'dv-toast', this.root, String(text));
    if (color) node.style.setProperty('--c', color);
    const remove = () => node.remove();
    node.addEventListener('animationend', remove);
    // Fallback if animations are disabled (prefers-reduced-motion overrides, background tabs…).
    window.setTimeout(remove, LIFE_MS + 400);
  }
}
