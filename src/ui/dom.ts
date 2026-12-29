/** Tiny DOM helpers shared by the HUD widgets (no framework). */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  parent?: HTMLElement | null,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.appendChild(node);
  return node;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Number that is safe to print / use in CSS (NaN and infinities collapse to the fallback). */
export function finite(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

/** One-shot Web-Animations helper: no class juggling, no forced reflow. */
export function animate(
  node: HTMLElement,
  keyframes: Keyframe[],
  duration: number,
  easing = 'cubic-bezier(.2,.8,.2,1)',
): void {
  if (typeof node.animate !== 'function') return;
  try {
    node.animate(keyframes, { duration, easing });
  } catch {
    /* animation is pure juice — never let it break the HUD */
  }
}
