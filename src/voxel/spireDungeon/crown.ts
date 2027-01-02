/** The Ruined Crown: what is left of the dome over the spire's top, open to the sky. Pure. */
import { BlockId as B } from '../blocks';
import { hash, mix, type BlueprintBuilder } from '../prefabs/builder';
import { Unchanged, type Rotation } from '../prefabs/schema';
import { frame } from './kit';
import { CROWN_Y, DECK_HALF, HEIGHT, MID, laneOf, HALF } from './layout';

const RIBS = 12;
/** Radius of the dome's shell `t` voxels above the deck. */
const shell = (t: number): number => 17.4 - 6.2 * (t / 13) ** 2;

export function buildCrown(b: BlueprintBuilder): void {
  const k = frame(b), y0 = CROWN_Y;
  // ---- parapet, broken toward the south where the dome fell outward
  for (const r of [0, 1, 2, 3] as Rotation[]) {
    const t = frame(b, r);
    for (let a = -DECK_HALF; a <= DECK_HALF; a++) {
      const n = hash(a + 40, r, 7, 261);
      if (r === 2 && Math.abs(a) < 13 && n < 0.45) continue;
      t.put(a, y0 + 1, -DECK_HALF, n < 0.3 ? B.CobbleMossy : B.Stone);
      if ((a + DECK_HALF) % 4 === 0 && n > 0.2) t.put(a, y0 + 2, -DECK_HALF, B.Stone);
    }
    // Dragon-claw pinnacles on the corners; the coiling dragon has taken the south-east one.
    if (r === 1) continue;
    const claw = (out: number, lo: number, hi: number, wide: number, paint: B) => t.box(DECK_HALF - out, y0 + lo, -DECK_HALF + out, DECK_HALF - out + wide, y0 + hi, -DECK_HALF + out - wide, paint);
    claw(2, 1, 3, 2, B.Stone);
    claw(1, 4, 4, 1, B.GoldTrim);
    claw(1, 5, 7, 1, B.Vermilion);
    claw(1, 8, 9, 0, B.Vermilion);
    t.box(DECK_HALF - 2, y0 + 9, -DECK_HALF + 1, DECK_HALF - 2, y0 + 10, -DECK_HALF + 1, B.Vermilion);
    t.box(DECK_HALF - 2, y0 + 10, -DECK_HALF + 2, DECK_HALF - 2, y0 + 11, -DECK_HALF + 2, B.GoldTrim);
    t.put(DECK_HALF - 2, y0 + 4, -DECK_HALF + 2, B.Lantern);
  }

  // ---- dome: twelve ribs, tallest at the back, with torn panels still hanging between them
  const lane = laneOf(HALF[3]), stone = mix(B.Stone, B.Cobble, 0.25, 263);
  for (let t = 1; y0 + t < HEIGHT; t++) {
    const R = shell(t);
    for (let v = -DECK_HALF; v <= DECK_HALF; v++)
      for (let u = -DECK_HALF; u <= DECK_HALF; u++) {
        const d = Math.hypot(u, v);
        if (d > R + 0.75 || d < R - 0.95) continue;
        // The stair comes up along the west side.
        if (u <= -lane + 1 && v >= -lane && v <= 2 && t <= 5) continue;
        const turn = ((Math.atan2(u, -v) / (Math.PI * 2)) * RIBS + RIBS) % RIBS; // 0 = north, clockwise
        const i = Math.round(turn) % RIBS, off = Math.abs(turn - Math.round(turn)) * ((Math.PI * 2) / RIBS) * d;
        const back = (1 + Math.cos((turn / RIBS) * Math.PI * 2)) / 2; // 1 north, 0 south
        const ribTop = Math.round(3 + back * 9 + hash(i, 1, 2, 265) * 3), panelTop = back * 11.5 - 1.5 + hash(Math.floor(turn * 3), 3, 4, 267) * 3.2;
        if (off < 0.95 && t <= ribTop) b.set(MID + u, y0 + t, MID + v, t === ribTop || t === 4 ? B.GoldTrim : t < 4 ? stone : B.Vermilion);
        else if (off >= 0.95 && t <= panelTop) {
          const n = hash(MID + u, y0 + t, MID + v, 269);
          const open = t >= 4 && t <= 6 && off > 1.9;
          if (open || (t > panelTop - 2 && n < 0.3)) continue;
          b.set(MID + u, y0 + t, MID + v, t === 7 ? B.GoldTrim : t > 7 ? (n < 0.12 ? B.CobbleMossy : B.RoofSlate) : n < 0.2 ? B.CobbleMossy : n < 0.45 ? B.Cobble : B.Stone);
        }
      }
  }
  // ---- fallen pieces, all outside the fighting circle
  for (const [u, v, h] of [[9, 12, 1], [10, 12, 2], [11, 12, 1], [11, 11, 1], [-9, 13, 1], [-8, 13, 1], [-9, 14, 2], [13, -9, 1], [13, -8, 1]] as const)
    k.box(u, y0 + 1, v, u, y0 + h, v, hash(u + 30, h, v + 30, 271) < 0.4 ? B.RoofSlate : B.Cobble);
  for (const [u, v] of [[-14, 9], [14, 4], [0, 14]] as const) {
    k.put(u, y0 + 1, v, B.Stone);
    k.put(u, y0 + 2, v, B.SpiritCrystal);
  }
  // Stone that hangs over the clear circle would be a snag: take it off.
  for (let y = y0 + 1; y < HEIGHT; y++) for (let v = -10; v <= 10; v++) for (let u = -10; u <= 10; u++) if (Math.hypot(u, v) <= 10 && b.grid.isBlock(MID + u, y, MID + v)) b.set(MID + u, y, MID + v, Unchanged);
  // ---- air over the deck stays air, whatever the spire is built into
  for (let y = y0 + 1; y < HEIGHT; y++) for (let v = -DECK_HALF; v <= DECK_HALF; v++) for (let u = -DECK_HALF; u <= DECK_HALF; u++) if (!b.grid.isBlock(MID + u, y, MID + v) && Math.hypot(u, v) < 17) b.set(MID + u, y, MID + v, B.Air);
}
