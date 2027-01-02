/**
 * Stage 2, the waking seed: the knoll has levelled itself into a paved court. Basalt pillars push up
 * through its edge, slabs of cut rune stone hang between them, and a summoning circle is burnt into the floor.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import type { LocalCell } from '../prefabs/schema';
import { CHAR, GRANITE, crag, defineSeed, drum, put, rolling, terrain, topOf, whorl } from './kit';
import { LAND, MID, PATH, SEED_HEIGHT, type SeedBox } from './schema';

/** The court lies one step above the land. */
const COURT = LAND + 1, HALF = 11;
const cheb = (dx: number, dz: number): number => Math.max(Math.abs(dx), Math.abs(dz));

function height(x: number, z: number): number {
  const dx = x - MID, dz = z - MID, d = cheb(dx, dz);
  if (d <= HALF + 1) return COURT;
  if (Math.abs(dx) <= PATH) return dz > 0 ? LAND : COURT;
  if (Math.abs(dx) <= PATH + 2 && dz > 0) return d <= HALF + 2 ? COURT : LAND;
  // Broken ground outside the kerb: low and open in the south, heaved up in the north.
  const north = (1 - dz / Math.hypot(dx, dz)) / 2, c = crag(x, z, 4, 61);
  if (Math.abs(dx) <= 6 && dz < 0) return COURT;
  const rise = d >= HALF + 3 && c > 0.45 ? Math.round((c - 0.45) * (4 + 9 * north)) : 0;
  return LAND + Math.round(rolling(x, z, 5, 62)) + Math.max(0, rise - (d >= 19 ? 1 : 0));
}

/** The four places where elementals step out. */
const SIGILS = [[-8, -8], [8, -8], [8, 8], [-8, 8]] as const;

function floor(x: number, y: number, z: number): B {
  const dx = x - MID, dz = z - MID, r = Math.hypot(dx, dz), d = cheb(dx, dz), h = hash(x, y, z, 63);
  if (d > HALF + 1) {
    if (dz > 0 && Math.abs(dx) <= PATH) return h < 0.5 ? B.Cobble : h < 0.8 ? B.PlazaTile : B.Stone;
    if (y > LAND + 2) return h < 0.3 ? B.CaveStone : B.Stone;
    return h < 0.2 ? B.CobbleMossy : h < 0.42 ? B.Cobble : h < 0.56 ? B.Dirt : rolling(x, z, 5, 64) > 0.5 ? B.Grass : B.Stone;
  }
  if (d === HALF + 1) return (x + z) % 5 === 0 ? B.Cobble : B.RoofSlate;
  for (const [sx, sz] of SIGILS) {
    const q = Math.hypot(dx - sx, dz - sz);
    if (q < 0.5) return B.SpiritCrystal;
    if (q < 1.5) return B.RoofRidge;
    if (q < 2.5) return B.GoldTrim;
  }
  // The circle: two bronze rings with a band of strokes between them.
  if (r >= 10.5 && r < 11.4) return B.GoldTrim;
  if (r >= 8.6 && r < 9.4) return B.RoofSlate;
  if (r >= 9.4 && r < 10.5) return Math.floor(((Math.atan2(dz, dx) / Math.PI + 1) * 16) + 0.5) % 2 ? B.PlazaTile : B.RoofRidge;
  // The whorl at the heart, three arms, and hairline bolts running out to the sigils.
  if (r < 1.2) return B.RoofRidge;
  if (r < 4.4) return whorl(dx, dz, 4.4) >= 0 ? B.PlazaTile : B.RoofRidge;
  if (r < 5.2) return B.GoldTrim;
  const along = Math.min(Math.abs(dx), Math.abs(dz)), off = Math.abs(dx) - Math.abs(dz);
  if (along > 2 && r < 8.6 && off === (along % 2 ? 0 : 1)) return B.PlazaTile;
  const flag = hash(Math.floor((x + (Math.floor(z / 2) % 2 ? 1 : 0)) / 3), 0, Math.floor(z / 2), 65);
  return h < 0.05 ? B.CobbleMossy : flag < 0.34 ? B.CaveStone : flag < 0.55 ? B.Cobble : B.Stone;
}

/**
 * A bundle of basalt columns, each 2 x 2, the tallest carved: a bronze band, a dark channel and one lit
 * rune facing the court. Rubble lies where it broke the ground.
 */
function pillar(b: BlueprintBuilder, dx: number, dz: number, tall: number, seed: number): LocalCell {
  const x = MID + dx, z = MID + dz, ix = -Math.sign(dx), iz = -Math.sign(dz);
  const shade = (k: number): Paint => (px, y, pz) => {
    if ((y + k * 2) % 5 === 0) return B.RoofSlate;
    return hash(px, y, pz, seed + 70) < 0.14 ? B.Cobble : k % 2 ? B.CaveStone : B.Stone;
  };
  const column = (cx: number, cz: number, to: number, k: number): void => {
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const px = cx + i, pz = cz + j;
      // Broken across at a slant.
      const top = COURT + to - (hash(i, k, j, seed) < 0.5 ? 1 : 0);
      for (let y = Math.min(top, topOf(b, px, pz) + 1); y <= top; y++) if (Math.max(Math.abs(px - MID), Math.abs(pz - MID)) > HALF + 1) put(b, px, y, pz, shade(k));
    }
  };
  // Two or three lesser columns lean on the tall one from outside and along the edge.
  const side = Math.abs(dx) > Math.abs(dz) ? [0, 1] : [1, 0], s = hash(seed, 1, 0, 71) < 0.5 ? 1 : -1;
  column(x + side[0] * 2 * s, z + side[1] * 2 * s, Math.round(tall * 0.62), 1);
  column(x - side[0] * 2 * s, z - side[1] * 2 * s, Math.round(tall * 0.34), 2);
  const ox = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0, oz = ox ? 0 : Math.sign(dz);
  column(x + ox * 2, z + oz * 2, Math.round(tall * 0.78), 3);
  column(x, z, tall, 0);
  const top = COURT + tall;
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) b.set(x + i, top - 2, z + j, B.GoldTrim);
  // The rune on the side that looks at the court.
  const face = Math.abs(dx) > Math.abs(dz) ? { x: ix > 0 ? x + 1 : x, z: dz > 0 ? z : z + 1 } : { x: dx > 0 ? x : x + 1, z: iz > 0 ? z + 1 : z };
  for (let y = COURT + 3; y < top - 3; y++) b.set(face.x, y, face.z, B.RoofRidge);
  b.set(face.x, COURT + Math.round(tall * 0.55), face.z, tall > 12 ? B.SpiritLantern : B.SpiritCrystal);
  for (let i = 0; i < 7; i++) {
    const px = x + Math.round(hash(i, 1, seed, 72) * 6) - 2, pz = z + Math.round(hash(i, 2, seed, 72) * 6) - 2;
    if (cheb(px - MID, pz - MID) <= HALF + 1 || Math.abs(px - MID) <= PATH + 1) continue;
    const y = topOf(b, px, pz) + 1;
    if (y <= COURT + 2) put(b, px, y, pz, GRANITE);
  }
  return { x, y: topOf(b, x, z), z };
}

const GLYPHS: readonly (readonly string[])[] = [
  ['.###.', '..#..', '.#*#.', '#.#.#', '..#..'],
  ['#.#.#', '#.#.#', '..*..', '.###.', '...#.'],
  ['####.', '...#.', '.#*#.', '.#...', '.####'],
];

/**
 * A slab of cut stone hanging in the air, cracked through, with a corner broken off and hovering beside it.
 * `facing` is the side its rune is cut into. Returns the box it and its splinters fill.
 */
function runeStone(b: BlueprintBuilder, x: number, y: number, z: number, facing: 'x+' | 'x-' | 'z+' | 'z-', glyph: number, seed: number): SeedBox {
  const alongX = facing[0] === 'z', out = facing[1] === '+' ? 1 : -1;
  const at = (u: number, v: number, w: number, p: Paint): void => (alongX ? put(b, x + u, y + v, z + w * out, p) : put(b, x + w * out, y + v, z + u, p));
  const rows = GLYPHS[glyph];
  const stone: Paint = (px, py, pz) => (hash(px, py, pz, seed + 80) < 0.22 ? B.Cobble : B.Stone);
  for (let v = -4; v <= 4; v++) for (let u = -3; u <= 3; u++) {
    const edge = Math.abs(u) === 3 || Math.abs(v) === 4;
    // Shouldered top, pointed foot, one upper corner gone.
    if (Math.abs(u) === 3 && Math.abs(v) >= 3) continue;
    if (v === -4 && Math.abs(u) > 1) continue;
    if (u - v <= -5 && seed % 2 === 0) continue;
    if (u + v >= 5 && seed % 2 === 1) continue;
    const ch = Math.abs(u) <= 2 && Math.abs(v) <= 2 ? rows[2 - v][u + 2] : '.';
    // The same rune is worn into the back, unlit.
    at(u, v, -1, ch !== '.' ? B.RoofRidge : edge ? B.CaveStone : stone);
    at(u, v, 0, ch === '*' ? B.SpiritLantern : ch === '#' ? B.GoldTrim : edge ? B.RoofSlate : stone);
  }
  // The crack: a slanting line of dark from the broken shoulder to the far edge.
  for (let u = -3; u <= 3; u++) {
    const v = Math.round((seed % 2 ? 1 : -1) * u * 0.7) + (u % 2 ? -3 : -2);
    if (Math.abs(v) <= 3 && Math.abs(u) + Math.abs(v) < 6) at(u, v, 0, CHAR);
  }
  // Splinters still held by whatever holds the slab.
  const s = seed % 2 ? 1 : -1;
  at(3 * s, 4, 0, stone); at(3 * s, 5, 0, B.CaveStone); at(2 * s, 5, 0, stone);
  at(s, -6, 0, B.CaveStone); at(0, -6, 0, stone); at(-s, -8, 0, stone);
  const hw = 3, t0 = Math.min(0, -out), t1 = Math.max(0, -out);
  return alongX
    ? { min: { x: x - hw, y: y - 8, z: z + t0 }, max: { x: x + hw, y: y + 5, z: z + t1 } }
    : { min: { x: x + t0, y: y - 8, z: z - hw }, max: { x: x + t1, y: y + 5, z: z + hw } };
}

/** The altar under the north stone: two steps, a bronze-footed thunder drum on a frame, offerings of iron. */
function altar(b: BlueprintBuilder): void {
  const y = COURT + 1, z = MID - 18;
  b.fill(MID - 5, y, z - 1, MID + 5, y, z + 1, (x) => (Math.abs(x - MID) === 5 ? B.RoofSlate : B.CaveStone));
  b.fill(MID - 4, y + 1, z - 1, MID + 4, y + 1, z, (x) => (Math.abs(x - MID) === 4 ? B.GoldTrim : B.RoofSlate));
  for (const s of [-1, 1]) {
    b.column(MID + s * 4, z, y + 2, y + 7, B.WoodDark);
    b.set(MID + s * 4, y + 8, z, B.GoldTrim);
  }
  drum(b, MID, y + 5, z, 3.3, 2);
  b.set(MID, y + 5, z, B.RoofRidge);
}

const PILLARS: readonly (readonly [number, number, number])[] = [
  [-15, -15, 17], [14, -15, 20], [15, 14, 11], [-15, 14, 13], [-16, 0, 9], [15, -1, 12], [-9, -16, 12], [8, -16, 10], [-7, 15, 8], [6, 15, 7],
];

export const thunderSeedShrine = defineSeed({
  id: 'thunder_seed_shrine',
  name: 'Thunder Peak: Waking Shrine',
  stage: 2,
  clear: { min: { x: MID - HALF, y: COURT + 1, z: MID - HALF }, max: { x: MID + HALF, y: SEED_HEIGHT - 1, z: MID + HALF } },
  build(b) {
    terrain(b, height, floor);
    altar(b);
    const strikePoints = PILLARS.map(([dx, dz, tall], i) => pillar(b, dx, dz, tall, i + 1));
    const floating = [
      runeStone(b, MID, 21, 2, 'z+', 0, 1),
      runeStone(b, 3, 18, MID - 8, 'x+', 1, 2), runeStone(b, 37, 22, MID - 8, 'x-', 2, 3),
      runeStone(b, 3, 20, MID + 7, 'x+', 2, 4), runeStone(b, 37, 17, MID + 7, 'x-', 1, 5),
      runeStone(b, MID, 24, 37, 'z-', 2, 6),
    ];
    return { strikePoints, floating };
  },
});
