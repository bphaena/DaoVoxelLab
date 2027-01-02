/** Authoring frame: the shared BlueprintBuilder seen from the spire's axis, turnable by quarter turns. Pure. */
import { BlueprintBuilder, type Paint } from '../prefabs/builder';
import { CarveAir, Unchanged, type Rotation } from '../prefabs/schema';
import { MID } from './layout';

export interface Frame {
  put(u: number, y: number, v: number, paint: Paint): void;
  box(u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, paint: Paint): void;
  isBlock(u: number, y: number, v: number): boolean;
  /** Blueprint column of a centred position in this frame. */
  at(u: number, v: number): { x: number; z: number };
}

/** Everything drawn in the frame is turned `r` quarter turns clockwise (seen from above) about the axis. */
export function frame(b: BlueprintBuilder, r: Rotation = 0): Frame {
  const at = (u: number, v: number): { x: number; z: number } => {
    for (let i = 0; i < r; i++) [u, v] = [-v, u];
    return { x: MID + u, z: MID + v };
  };
  const put = (u: number, y: number, v: number, paint: Paint): void => {
    const c = at(u, v);
    b.set(c.x, y, c.z, paint);
  };
  return {
    at,
    put,
    box(u0, y0, v0, u1, y1, v1, paint) {
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let v = Math.min(v0, v1); v <= Math.max(v0, v1); v++) for (let u = Math.min(u0, u1); u <= Math.max(u0, u1); u++) put(u, y, v, paint);
    },
    isBlock(u, y, v) {
      const c = at(u, v);
      return b.grid.isBlock(c.x, y, c.z);
    },
  };
}

/** Square ring of half-width `h` at height y. */
export function ring(f: Frame, h: number, y: number, paint: Paint): void {
  f.box(-h, y, -h, h, y, -h, paint);
  f.box(-h, y, h, h, y, h, paint);
  f.box(-h, y, -h, -h, y, h, paint);
  f.box(h, y, -h, h, y, h, paint);
}

/** Drop every block that no longer hangs, face to face, from the ground layer up. Returns how many fell. */
export function dropLoose(b: BlueprintBuilder): number {
  const g = b.grid;
  const held = new Uint8Array(g.cells.length);
  const stack: number[] = [];
  const push = (x: number, y: number, z: number): void => {
    if (!g.isBlock(x, y, z)) return;
    const i = g.index(x, y, z);
    if (held[i]) return;
    held[i] = 1;
    stack.push(x, y, z);
  };
  for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) push(x, 0, z);
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
  }
  let fell = 0;
  for (let i = 0; i < held.length; i++) {
    if (held[i] || g.cells[i] === Unchanged || g.cells[i] === CarveAir) continue;
    g.cells[i] = Unchanged;
    fell++;
  }
  return fell;
}
