/** Twin Tiger Hook Swords: hooked points, crescent knuckle guards, a dagger for a pommel. */
import { part, type GearPart } from '../gear/schema';
import * as C from './palette';
import { FLAT, plate, socket, tassel, wrapped } from './sculpt';
import type { ElementSwatch } from './schema';

/** The hook's circle: its centre stands ahead of the blade. */
const HY = 17, HZ = -4;
const SWEEP = Math.PI + 0.75;
const hooked = (y: number, z: number): boolean => {
  if (Math.abs(z) <= 1 && y >= 5 && y <= HY) return true;
  // Up off the blade, over the top and down in front, narrowing to a beak.
  const dy = y - HY, dz = z - HZ, r = Math.hypot(dy, dz);
  let a = Math.atan2(dy, dz);
  if (a < -Math.PI / 2) a += Math.PI * 2;
  const u = a / SWEEP;
  return u >= 0 && u <= 1 && r >= 2.7 + 1.6 * u ** 3 && r <= 5.4;
};
/** The crescent over the knuckles: a bow of even width with its horns carried past the bars. */
const crescent = (y: number, z: number): boolean => {
  const r = Math.hypot(y + 0.5, z - 0.5);
  return z <= -2 && r >= 6.3 && r <= 7.9 - 0.5 * Math.min(1, Math.abs(y + 0.5) / 7);
};

const hook = (hand: 'R' | 'L', e: ElementSwatch): GearPart => ({
  hand,
  bones: [
    part('grip', undefined, (s) => {
      wrapped(s, -3, 2, e).c(3, -4, -4, -1, 1, e.trim).c(1, -6, -5, -1, 1, C.STEEL).c(1, -8, -5, 0, 0, C.EDGE);
      // A tiger's brow over the fist: striped cheeks, lit eyes, two fangs on the blade.
      s.c(3, 3, 5, -2, 1, e.trim).c(3, 4, 4, -2, -2, C.INK).c(3, 5, 5, 0, 0, C.INK).c(3, 3, 3, 0, 0, C.INK).c(3, 4, 4, -1, -1, e.glow).c(3, 6, 6, -1, -1, C.IVORY).c(3, 6, 6, 1, 1, C.IVORY);
      // The bars that carry the knuckle guard.
      s.box(0, 0, 3, 3, -5, -3, C.IRON).box(0, 0, -4, -4, -5, -2, C.IRON);
    }),
    part('guard', 'grip', (s) => plate(s, [-9, 8, -9, -2], crescent, (_y, z, rim) => (rim && z <= -6 ? C.EDGE : C.STEEL)), { scale: [0.7, 1, 1] }),
    part('blade', 'grip', (s) => {
      plate(s, [5, 23, -10, 2], hooked, (y, z, rim) => {
        if (!rim) return y < HY && y % 4 < 2 ? C.INK : C.STEEL_DARK;
        return y < HY - 1 && z === 1 ? C.STEEL : C.EDGE;
      });
      s.tint(-1, 1, HY - 1, HY, 0, 0, e.glow);
    }, { scale: FLAT }),
    tassel('tassel', 'grip', [0, -0.28, 0.07], 3, e, hand === 'R' ? 0 : 1.3),
  ],
  sockets: [socket('base', 0.4), socket('tip', 1.38, -0.2), socket('core', 1.05)],
});

export const hooks = (e: ElementSwatch): GearPart[] => [hook('R', e), hook('L', e)];
