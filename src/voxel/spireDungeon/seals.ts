/** The five breakable seals over the breach shaft: inlaid medallions of light and medium blocks in a heavy rim. Pure. */
import { BlockId as B } from '../blocks';
import type { BlueprintBuilder } from '../prefabs/builder';
import { frame, ring } from './kit';
import { SEAL, SEAL_Y } from './layout';

type Motif = (u: number, v: number) => B;
const diamond = (u: number, v: number): number => Math.abs(u) + Math.abs(v);

/** One motif per seal, bottom to top. Seen as a floor medallion from above and a ceiling boss from below. */
const MOTIFS: readonly Motif[] = [
  // The dragon's eye: gold iris round a slit pupil.
  (u, v) => {
    const d = Math.hypot(u * 0.8, v * 1.25);
    if (Math.abs(u) === 0 && Math.abs(v) <= 2) return B.RoofRidge;
    return d < 2.6 ? B.GoldTrim : d < 4 ? B.Vermilion : B.Brick;
  },
  // Crossed blades on a shield.
  (u, v) => (Math.abs(u) === Math.abs(v) ? (Math.abs(u) === 3 ? B.GoldTrim : B.Plaster) : diamond(u, v) <= 5 ? B.Vermilion : B.RoofSlate),
  // Taiji in moss jade and pale stone.
  (u, v) => {
    const d = Math.hypot(u, v);
    if (d > 4.6) return B.PlazaTile;
    if (u === 0 && Math.abs(v) === 2) return v < 0 ? B.Plaster : B.CobbleMossy;
    const head = Math.hypot(u, v + 2) < 2.3, tail = Math.hypot(u, v - 2) < 2.3;
    return head || (u < 0 && !tail) ? B.CobbleMossy : B.Plaster;
  },
  // Eight-pointed star of the night watch.
  (u, v) => (diamond(u, v) <= 1 ? B.GoldTrim : u === 0 || v === 0 || Math.abs(u) === Math.abs(v) ? B.PlasterWarm : diamond(u, v) <= 4 ? B.Vermilion : B.RoofSlate),
  // The broken sun.
  (u, v) => {
    const d = Math.hypot(u, v);
    return d < 2.3 ? B.GoldTrim : d < 3.4 ? B.Brick : Math.round(Math.atan2(v, u) * 2.55) % 2 === 0 ? B.PlasterWarm : B.PlazaTile;
  },
];

export function buildSeals(b: BlueprintBuilder): void {
  const k = frame(b);
  SEAL_Y.forEach((y, i) => {
    for (let v = -SEAL; v <= SEAL; v++)
      for (let u = -SEAL; u <= SEAL; u++) {
        const edge = Math.max(Math.abs(u), Math.abs(v)) === SEAL;
        const corner = Math.abs(u) === SEAL && Math.abs(v) === SEAL;
        // Four small crystals pin each seal: the only light the shaft gives off.
        k.put(u, y, v, corner ? B.SpiritCrystal : edge ? ((Math.abs(u) + Math.abs(v)) % 3 === 2 ? B.GoldTrim : B.RoofRidge) : MOTIFS[i](u, v));
      }
    // The rim outlives the seal: wrought iron and keep stone, in the floor and as a beam below it.
    for (const dy of [0, -1]) ring(k, SEAL + 1, y + dy, B.FortressStone);
    for (const su of [-1, 1]) for (const sv of [-1, 1]) for (const dy of [0, -1]) k.put(su * (SEAL + 1), y + dy, sv * (SEAL + 1), B.IronBlock);
  });
}
