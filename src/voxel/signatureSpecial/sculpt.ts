/** Shapes the four weapons share. */
import type { BoneDef, Sculpt, SocketDef, Tone } from '../entities/schema';
import { part } from '../gear/schema';
import { INK } from './palette';
import type { ElementSwatch } from './schema';

/** Blades are three cells thick at the core and one at the rim, squeezed flat. */
export const FLAT = [0.42, 1, 1] as const;

export const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });

/**
 * A blade cut from an outline in the y-z plane: cells with open air on any side are its ground rim
 * (one cell thick), the rest its body (three). `paint` is told which, and may refuse a cell (null).
 */
export function plate(s: Sculpt, [y0, y1, z0, z1]: readonly [number, number, number, number], inside: (y: number, z: number) => boolean, paint: (y: number, z: number, rim: boolean) => Tone): Sculpt {
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    if (!inside(y, z)) continue;
    const rim = !inside(y - 1, z) || !inside(y + 1, z) || !inside(y, z - 1) || !inside(y, z + 1), tone = paint(y, z, rim);
    s.set(0, y, z, tone);
    if (!rim) s.set(-1, y, z, tone).set(1, y, z, tone);
  }
  return s;
}

/** Cord-wrapped grip, one cell thick, spanning y0..y1. */
export const wrapped = (s: Sculpt, y0: number, y1: number, e: ElementSwatch): Sculpt => s.box(0, 0, y0, y1, 0, 0, (_x, y) => ((y - y0) % 3 === 2 ? e.accent : INK));

/** A knotted silk tassel. List its id in `dangles` and it hangs straight down. */
export const tassel = (id: string, parent: string, at: readonly [number, number, number], length: number, e: ElementSwatch, phase = 0): BoneDef =>
  part(id, parent, (s) => {
    s.box(0, 0, -2, 0, 0, 0, e.accentDark).c(1, -3, -3, -1, 1, e.trim).c(3, -3, -3, 0, 0, e.trim);
    s.c(3, -3 - length, -4, 0, 0, e.accent).c(1, -3 - length, -4, -1, 1, e.accent).tint(-1, 1, -3 - length, -3 - length, -1, 1, e.accentDark);
  }, { at, scale: [0.62, 0.8, 0.62], motion: { sway: [0.16, 0, 0.1], freq: 0.55, phase } });
