/**
 * Twin Wind-Fire Moon Wheels: bladed rings held by a bar across the inside. The bar is the grip (+Y)
 * and the ring stands out ahead of the knuckles (-Z), open at the back where the wrist comes in.
 */
import { part, type GearPart } from '../gear/schema';
import * as C from './palette';
import { FLAT, plate, socket, tassel } from './sculpt';
import type { ElementSwatch } from './schema';

const CZ = -3, INNER = 5.4, RING = 7.5, TEETH = 7;
const polar = (y: number, z: number): [number, number] => [Math.hypot(y, z - CZ), Math.atan2(y, -(z - CZ))];
/** Flame teeth: each rises along the rim and breaks off short, all licking the same way round. */
const rim = (a: number): number => {
  const u = (((a / (Math.PI * 2)) * TEETH + 0.5) % 1 + 1) % 1;
  return RING + 3.2 * u ** 1.8;
};
const wheel = (y: number, z: number): boolean => {
  const [r, a] = polar(y, z);
  if (z > 0 && Math.abs(y) <= 4) return false;
  return r >= INNER && r <= (z > 0 ? RING : rim(a));
};

const ring = (hand: 'R' | 'L', e: ElementSwatch): GearPart => ({
  hand,
  bones: [
    part('grip', undefined, (s) => {
      s.box(0, 0, -6, 6, 0, 0, (_x, y) => (Math.abs(y) > 3 ? e.trim : y & 1 ? e.accent : C.INK)).c(3, -4, -4, -1, 0, e.trim).c(3, 4, 4, -1, 0, e.trim);
    }),
    part('ring', 'grip', (s) => plate(s, [-12, 12, -15, 6], wheel, (y, z, edge) => {
      const [r, a] = polar(y, z), u = (((a / (Math.PI * 2)) * TEETH + 0.5) % 1 + 1) % 1;
      if (r < INNER + 1) return e.trim;
      if (r < RING) return u > 0.8 && !edge ? e.glow : e.accent;
      return edge ? C.EDGE : C.STEEL;
    }), { scale: FLAT }),
    tassel('tassel', 'grip', [0, -0.4, 0.05], 3, e, hand === 'R' ? 0 : 1.3),
  ],
  sockets: [socket('base', 0, -0.2), socket('tip', 0, -0.78), socket('core', 0, -0.22)],
});

export const wheels = (e: ElementSwatch): GearPart[] => [ring('R', e), ring('L', e)];
