/** Dragon-Coil Iron War Fan: nine pleats of silk on iron ribs, a gold dragon coiled across them. */
import type { BoneDef, Tone } from '../entities/schema';
import { part, type GearPart } from '../gear/schema';
import * as C from './palette';
import { socket, tassel } from './sculpt';
import type { ElementSwatch } from './schema';

const PLEATS = 9;
/** Radians between neighbouring ribs. */
const STEP = 0.27;
/** The rivet the ribs turn on, above the fist. */
const RIVET = 2.5 / 16;

/** The coil: how far out the dragon's body lies at the angle `a` from the fan's middle. */
const coil = (a: number): number => 8.2 + 1.5 * Math.sin(a * 5.2);

function pleat(i: number, e: ElementSwatch): BoneDef {
  const k = i - (PLEATS - 1) / 2, outer = Math.abs(k) === (PLEATS - 1) / 2;
  return part(`pleat${i}`, 'grip', (s) => {
    for (let y = 3; y <= 13; y++) {
      const half = y < 5 ? 0 : y < 10 ? 1 : 2;
      for (let z = -half; z <= half; z++) {
        if (outer && Math.sign(z) === Math.sign(k)) continue;
        // (The pleats lie fanned out about the rivet, so the picture is drawn in the fan's own polar grid.)
        const a = k * STEP + Math.atan2(z, y), r = Math.hypot(y, z), off = r - coil(a);
        let tone: Tone = (i & 1) === 0 ? e.accent : e.accentDark;
        if (y >= 13) tone = e.trim;
        else if (y === 12 && z !== 0) tone = e.glow;
        else if (Math.abs(off) < 0.75) tone = e.trim;
        // The head, at the end of the coil: a blunt muzzle and one lit eye.
        if (i === PLEATS - 2 && y >= 7 && y <= 10 && Math.abs(z) <= 1) tone = y === 9 && z === 0 ? e.glow : e.trim;
        s.set(0, y, z, tone);
      }
    }
    // The rib shows on both faces below the silk's picture and ends in a ground point.
    s.c(3, 1, 5, 0, 0, outer ? C.IRON : C.STEEL_DARK);
    if (outer) s.c(3, 1, 12, 0, 0, C.IRON).c(3, 4, 4, 0, 0, e.trim).c(3, 9, 9, 0, 0, e.trim);
    s.c(3, 13, 13, 0, 0, C.STEEL).c(1, 14, outer ? 16 : 15, 0, 0, C.EDGE);
  }, { at: [(i & 1 ? 0.5 : -0.5) / 32, RIVET, 0], rest: [k * STEP, 0, 0], scale: [0.4, 1, 1] });
}

export const fan = (e: ElementSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      // The two guard sticks, closed in the fist, with the rivet they turn on.
      s.c(1, -4, -3, -1, 1, C.IRON_DARK).c(1, 2, 3, -1, 1, C.IRON_DARK).c(3, -4, -3, 0, 0, C.LACQUER).c(3, 2, 2, 0, 0, C.LACQUER).c(1, -2, 1, 0, 0, (_x, y) => (y % 2 === 0 ? C.LACQUER : e.accentDark)).c(3, -5, -5, -1, 1, e.trim).c(3, 3, 3, -1, 1, e.trim).c(1, -6, -6, 0, 0, e.trim);
      s.tint(-1, 1, 3, 3, 0, 0, e.glow);
    }, { scale: [0.9, 1, 1] }),
    ...Array.from({ length: PLEATS }, (_, i) => pleat(i, e)),
    tassel('tassel', 'grip', [0, -0.36, 0], 4, e),
  ],
  sockets: [socket('base', 0.4), socket('tip', 1.12), socket('core', 0.7)],
}];
