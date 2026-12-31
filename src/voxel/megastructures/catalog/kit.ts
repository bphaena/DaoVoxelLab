/** Set pieces shared by several mega-structures. */
import { BlockId as B } from '../../blocks';
import type { Paint } from '../../prefabs/builder';
import type { MegaBuilder } from '../builder';

/** Big square flagstones with a darker joint every `n` voxels, centred on (cx, cz). */
export const flags = (main: B, joint: B, n: number, cx: number, cz: number): Paint => (x, _y, z) => (Math.abs(x - cx) % n === 0 || Math.abs(z - cz) % n === 0 ? joint : main);

/** Paint an ASCII picture on the plane z = `z`; the last row sits at `y0`, '.' leaves the wall alone. */
export function mural(b: MegaBuilder, cx: number, y0: number, z: number, rows: readonly string[], key: Readonly<Record<string, B>>): void {
  rows.forEach((row, i) => {
    const x0 = cx - (row.length >> 1), y = y0 + rows.length - 1 - i;
    for (let k = 0; k < row.length; k++) if (row[k] in key) b.set(x0 + k, y, z, key[row[k]]);
  });
}

/** A dragon seen from the front: horns, brow, burning eyes, fangs and whiskers. 13 x 9. */
export const DRAGON_FACE = [
  'G...........G',
  'GG..G...G..GG',
  '.GGGG.G.GGGG.',
  '..GGGGGGGGG..',
  '.GGEGGGGGEGG.',
  '..GGGG.GGGG..',
  'G..GGGGGGG..G',
  'GG.T.T.T.T.GG',
  '.GGG.....GGG.',
] as const;

/** Guardian lion sitting on a plinth, facing south. (x, z) is the middle of its 3 x 4 plinth. */
export function guardian(b: MegaBuilder, x: number, y: number, z: number, body: B = B.GoldTrim): void {
  b.fill(x - 1, y, z - 2, x + 1, y, z + 1, B.Plaster);
  b.fill(x - 1, y + 1, z - 2, x + 1, y + 1, z - 1, body); // haunches
  b.fill(x - 1, y + 2, z - 2, x + 1, y + 2, z - 1, body);
  b.fill(x, y + 1, z, x, y + 3, z, body); // chest
  b.fill(x - 1, y + 3, z - 1, x + 1, y + 3, z - 1, body);
  for (const s of [-1, 1]) b.fill(x + s, y + 1, z, x + s, y + 2, z, body); // forelegs
  b.fill(x - 1, y + 4, z - 1, x + 1, y + 5, z, B.Crate); // mane
  b.fill(x, y + 4, z + 1, x, y + 4, z + 1, body); // muzzle
  b.set(x, y + 5, z, body);
  for (const s of [-1, 1]) b.set(x + s, y + 6, z - 1, body); // ears
  b.fill(x, y + 1, z + 1, x, y + 1, z + 1, body); // the ball under its paw
}

/** Yin-yang laid into a floor: radius `r` around (cx, cz). */
export function taiji(b: MegaBuilder, cx: number, y: number, cz: number, r: number, light: B = B.Plaster, dark: B = B.RoofRidge, rim: B = B.GoldTrim): void {
  for (let z = -r - 1; z <= r + 1; z++) for (let x = -r - 1; x <= r + 1; x++) {
    const d = Math.hypot(x, z);
    if (d > r + 0.9) continue;
    const h = r / 2;
    let p = x < 0 ? light : dark;
    if (Math.hypot(x, z + h) <= h) p = light;
    if (Math.hypot(x, z - h) <= h) p = dark;
    if (Math.hypot(x, z + h) <= Math.max(0.6, h / 3)) p = dark;
    if (Math.hypot(x, z - h) <= Math.max(0.6, h / 3)) p = light;
    b.set(cx + x, y, cz + z, d > r - 0.1 ? rim : p);
  }
}
