/** Goods that sit in a cart bed. */
import type { BoneDef, Sculpt, Vec3 } from '../schema';
import * as P from '../palette';

export type CargoKind = 'crate' | 'sack' | 'barrel';
export const CARGO_KINDS: readonly CargoKind[] = ['crate', 'sack', 'barrel'];

/** Bed positions in loading order: the floor from the headboard to the tailgate, then the top layer. */
export const CARGO_SLOTS: readonly { at: Vec3; yaw: number }[] = [
  { at: [-0.28, 0, -0.33], yaw: 0 }, { at: [0.28, 0, -0.33], yaw: 0.05 },
  { at: [0.28, 0, 0.23], yaw: -0.05 }, { at: [-0.28, 0, 0.23], yaw: 0.04 },
  { at: [-0.27, 0.5, -0.31], yaw: 0.12 }, { at: [0.27, 0.5, -0.31], yaw: -0.08 },
  { at: [0.26, 0.5, 0.2], yaw: 0.1 }, { at: [-0.26, 0.5, 0.2], yaw: -0.14 },
];
export const CARGO_CAPACITY = CARGO_SLOTS.length;

const MIX: readonly CargoKind[] = ['crate', 'barrel', 'sack', 'crate', 'sack', 'crate', 'barrel', 'sack'];

/** A mixed load filling `share` (0..1) of the bed. Anything above zero shows at least one piece. */
export function defaultLoad(share: number): CargoKind[] {
  const k = Math.min(1, Math.max(0, share || 0));
  return MIX.slice(0, Math.ceil(k * CARGO_CAPACITY - 1e-9));
}

/** All three are 8 cells (half a unit) wide and tall, so any of them stacks on any other. */
export const CARGO_BONES: Readonly<Record<CargoKind, BoneDef>> = {
  crate: {
    id: 'crate', at: [0, 0, 0], sculpt: (s: Sculpt) => {
      s.c(8, 0, 7, -4, 3, P.TIMBER);
      // Recessed planks inside a frame on every side.
      const plank = (a: number): number => (a % 2 === 0 ? P.PLANK : P.OAK);
      s.erase(-3, 2, 1, 6, -4, -4).erase(-3, 2, 1, 6, 3, 3).erase(-4, -4, 1, 6, -3, 2).erase(3, 3, 1, 6, -3, 2).erase(-3, 2, 7, 7, -3, 2);
      s.tint(-3, 2, 1, 6, -3, 2, (x, y) => plank(y));
      s.tint(-3, 2, 6, 6, -3, 2, (x) => plank(x + 8));
      s.decal('-x', 0, 3, ['##', '##'], { '#': P.CRIMSON }).decal('+x', 0, 3, ['##', '##'], { '#': P.CRIMSON });
    },
  },
  sack: {
    id: 'sack', at: [0, 0, 0], fade: 0.82, sculpt: (s: Sculpt) => {
      s.rc(8, 0, 4, -4, 3, 2, P.BURLAP, 'y').rc(6, 5, 5, -3, 2, 1, P.BURLAP, 'y').erase(-4, -4, 0, 0, -4, 3).erase(3, 3, 0, 0, -4, 3);
      s.c(4, 6, 6, -2, 1, P.CRIMSON_DARK).rc(6, 7, 7, -3, 2, 2, P.BURLAP, 'y').c(4, 7, 7, -2, 1, P.STRAW);
      s.decal('-x', 0, 1, ['#..#', '.##.', '#..#', '.##.'], { '#': P.BURLAP_DARK }).decal('+x', 0, 1, ['#..#', '.##.', '#..#', '.##.'], { '#': P.BURLAP_DARK });
      s.decal('+z', 0, 1, ['#..#', '.##.', '#..#', '.##.'], { '#': P.BURLAP_DARK });
    },
  },
  barrel: {
    id: 'barrel', at: [0, 0, 0], sculpt: (s: Sculpt) => {
      const stave = (x: number, _y: number, z: number): number => ((x + z) & 1 ? P.WALNUT : P.OAK);
      s.disc('y', 0, 7, 7, stave).disc('y', 1, 6, 8, stave);
      s.tint(-4, 3, 1, 1, -4, 3, P.IRON_DARK).tint(-4, 3, 6, 6, -4, 3, P.IRON_DARK);
      s.tint(-2, 1, 7, 7, -2, 1, P.END_GRAIN).set(0, 7, 0, P.TIMBER);
    },
  },
};
