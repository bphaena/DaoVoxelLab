/**
 * Sunken Eclipse Sanctum: the Crimson Eclipse High Priest's court. An octagon of dark basalt three
 * steps below the land, an eclipse laid into its floor in blood-red jade, obelisks and hooked ribs
 * on the rim, and a great black sun standing over the altar. Nothing stands on the court itself.
 */
import { BlockId as B } from '../blocks';
import { hash, mix, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { defineArena, limb } from './kit';

const SIZE = 57, C = 28, HEIGHT = 25;
/** Octagon distance of the court's edge; then two treads of two; then the rim. */
const COURT = 18.5, TREAD = 2, RIM = 3, OUTER = 28.4;
/** Half the width of the southern gate. */
const GATE = 4;

const oct = (dx: number, dz: number): number => Math.max(Math.abs(dx), Math.abs(dz), (Math.abs(dx) + Math.abs(dz)) / Math.SQRT2);

const BASALT: Paint = mix(B.CaveStone, B.Stone, 0.1, 51);
/** Blood jade: red, veined darker. */
const BLOOD: Paint = (x, y, z) => (hash(x, y, z, 52) < 0.2 ? B.RedRockDark : B.Vermilion);

/** Floor of the court: an eclipse in the middle, the blood-jade ring, eight rays between them. */
function courtBlock(x: number, z: number): B {
  const dx = x - C, dz = z - C, r = Math.hypot(dx, dz), o = oct(dx, dz);
  const blood = (): B => (BLOOD as (x: number, y: number, z: number) => B)(x, 0, z);
  if (r < 5.3) return Math.hypot(dx - 1.5, dz + 1.5) > 4.9 ? B.GoldTrim : B.RoofRidge;
  if (r < 6.5) return blood();
  const ray = Math.min(Math.abs(dx), Math.abs(dz), Math.abs(Math.abs(dx) - Math.abs(dz)) / Math.SQRT2);
  if (r < 9.5 && ray < 0.6) return blood();
  if (r >= 12 && r < 16) return r < 12.8 || r >= 15.2 ? B.RoofRidge : blood();
  if (o > COURT - 1.2) return B.RoofSlate;
  // Big square flags, each cut from one stone.
  const tile = hash(Math.floor((x + 1) / 3), 0, Math.floor((z + 1) / 3), 53);
  return (x + 1) % 3 === 0 && (z + 1) % 3 === 0 ? B.RoofSlate : tile < 0.3 ? B.Stone : B.CaveStone;
}

const levelAt = (o: number): number => (o <= COURT ? 0 : Math.min(RIM, 1 + Math.floor((o - COURT) / TREAD)));

/** Obelisk on the rim: stepped foot, tapering shaft, a red vein and one lamp on the side facing the court. */
function obelisk(b: BlueprintBuilder, x: number, z: number, tall: number): void {
  const y0 = RIM + 1, top = y0 + tall;
  b.fill(x - 2, y0, z - 2, x + 2, y0, z + 2, BASALT);
  b.fill(x - 1, y0 + 1, z - 1, x + 1, top - 4, z + 1, (px, y, pz) => (px !== x && pz !== z ? (y % 4 === 0 ? B.Stone : B.RoofSlate) : hash(px, y, pz, 54) < 0.12 ? B.Stone : B.CaveStone));
  const dx = C - x, dz = C - z, alongX = Math.abs(dx) > Math.abs(dz);
  const fx = alongX ? x + Math.sign(dx) : x, fz = alongX ? z : z + Math.sign(dz);
  b.column(fx, fz, y0 + 1, top - 4, B.Vermilion);
  b.set(fx, y0 + 4, fz, B.Lantern);
  b.set(fx, y0 + 5, fz, B.GoldTrim);
  b.set(fx, y0 + 3, fz, B.GoldTrim);
  // Collar and point.
  for (const [cx, cz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) b.column(x + cx, z + cz, top - 3, top - 2, (_x, y) => (y === top - 3 ? B.GoldTrim : B.CaveStone));
  b.column(x, z, top - 1, top, B.RoofRidge);
}

/** A hooked rib rising from a diagonal of the rim and curling in over the steps, never over the court. */
function rib(b: BlueprintBuilder, sx: number, sz: number, broken: boolean): void {
  const at = (d: number, y: number) => ({ x: C + sx * d, y, z: C + sz * d });
  const y0 = RIM + 1;
  b.fill(C + sx * 17, y0, C + sz * 17, C + sx * 19, y0 + 1, C + sz * 19, BASALT);
  const spine = broken ? [at(18, y0 + 1), at(19, y0 + 5), at(19, y0 + 9)] : [at(18, y0 + 1), at(19, y0 + 6), at(19, y0 + 10), at(17, y0 + 15), at(15, y0 + 17)];
  // Two strands side by side, so it stays thick where it turns.
  for (const [ox, oz] of [[0, 0], [-sx, 0], [0, -sz]]) limb(b, spine.slice(0, broken ? 3 : 4).map((p) => ({ x: p.x + ox, y: p.y, z: p.z + oz })), (_x, y) => (y % 5 === 0 ? B.Vermilion : B.RoofSlate));
  if (broken) return;
  limb(b, spine.slice(3), B.RoofRidge);
  const tip = at(15, y0 + 17);
  b.set(tip.x, tip.y - 1, tip.z, B.GoldTrim);
  b.set(tip.x, tip.y - 2, tip.z, B.Lantern);
}

/** The black sun behind the altar: a disc two thick, a gold crescent on it, a red corona with eight points. */
function blackSun(b: BlueprintBuilder): void {
  const z = 2, cy = 14, R = 6.4;
  for (let y = RIM + 1; y < HEIGHT; y++)
    for (let x = C - 10; x <= C + 10; x++) {
      const dx = x - C, dy = y - cy, r = Math.hypot(dx, dy);
      const a = Math.atan2(dx, dy), spoke = Math.abs(((a / (Math.PI / 4) + 8.5) % 1) - 0.5) * r * (Math.PI / 4);
      if (r < 4.6) {
        b.fill(x, y, z, x, y, z + 1, B.RoofRidge);
        if (Math.hypot(dx - 1.5, dy - 1.2) > 4.3) b.set(x, y, z + 1, B.GoldTrim);
      } else if (r < R) b.fill(x, y, z, x, y, z + 1, r < 5.5 ? B.Vermilion : BLOOD);
      else if (r < 9.4 && spoke < (9.6 - r) * 0.42) b.set(x, y, z, r > 8.3 ? B.GoldTrim : B.Vermilion);
    }
  // Lamps in the corona, above, below and to the sides of the dark.
  for (const [dx, dy] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) b.set(C + dx, cy + dy, z + 1, B.Lantern);
  // The plinth that carries it.
  b.fill(C - 5, RIM + 1, 1, C + 5, RIM + 3, 3, BASALT);
  b.fill(C - 4, RIM + 4, 1, C + 4, RIM + 5, 3, (x, y) => (y === RIM + 5 ? B.RoofSlate : x % 2 ? B.Vermilion : B.RoofRidge));
}

/** Altar terrace on the northern rim: one step up, a block for the relic, two fire bowls. */
function altar(b: BlueprintBuilder): void {
  const y = RIM + 1;
  b.fill(C - 7, y, 1, C + 7, y, 8, (x, _y, z) => (z === 8 || Math.abs(x - C) === 7 ? B.Stone : Math.abs(x - C) <= 1 ? B.Vermilion : B.CaveStone));
  b.fill(C - 2, y + 1, 4, C + 2, y + 1, 5, (x) => (Math.abs(x - C) === 2 ? B.GoldTrim : B.RoofSlate));
  for (const dx of [-7, 7]) {
    b.column(C + dx, 6, y + 1, y + 2, B.RoofSlate);
    b.set(C + dx, y + 3, 6, B.OvenGlow);
    b.set(C + dx, y + 1, 5, B.RoofRidge);
    b.set(C + dx, y + 1, 7, B.RoofRidge);
  }
}

/** Low outer wall with merlons, fallen in places, and the gate pylons. */
function wall(b: BlueprintBuilder): void {
  const y = RIM + 1;
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      const o = oct(x - C, z - C);
      if (o > OUTER || o <= OUTER - 1.3) continue;
      if (z > C && Math.abs(x - C) <= GATE + 1) continue;
      const fallen = hash(x >> 2, 0, z >> 2, 55);
      const h = fallen < 0.16 ? 0 : fallen < 0.34 ? 1 : 2;
      if (h > 0) b.column(x, z, y, y + h - 1, BASALT);
      if (h === 2) b.set(x, y + 2, z, (x + z) % 4 < 2 ? B.Stone : B.RoofSlate);
    }
  const z = SIZE - 3;
  b.mirrorX((mx) => {
    const x = C - GATE - 2;
    b.fill(mx(x - 1), y, z - 1, mx(x + 1), y + 1, z + 1, BASALT);
    b.fill(mx(x - 1), y + 2, z, mx(x + 1), y + 8, z, (px, py) => (px === mx(x) ? (py === y + 5 ? B.GoldTrim : B.Vermilion) : B.RoofSlate));
    b.fill(mx(x), y + 2, z - 1, mx(x), y + 6, z - 1, B.CaveStone);
    b.fill(mx(x), y + 2, z + 1, mx(x), y + 4, z + 1, B.CaveStone);
    b.set(mx(x), y + 5, z + 1, B.Lantern);
    b.fill(mx(x - 3), y + 9, z, mx(x - 2), y + 9, z, B.RoofRidge);
    b.set(mx(x - 3), y + 10, z, B.GoldTrim);
  });
  // Lintel: two courses and a little black sun in the middle.
  b.fill(C - GATE - 3, y + 9, z - 1, C + GATE + 3, y + 9, z + 1, B.RoofSlate);
  b.fill(C - GATE - 3, y + 10, z, C + GATE + 3, y + 10, z, (x) => (Math.abs(x - C) <= 1 ? B.RoofRidge : B.Vermilion));
  b.fill(C - 2, y + 11, z, C + 2, y + 12, z, (x, py) => (Math.abs(x - C) === 2 ? B.GoldTrim : py === y + 12 || x === C ? B.RoofRidge : B.Vermilion));
  b.fill(C - 1, y + 13, z, C + 1, y + 13, z, B.GoldTrim);
}

/** Obelisks stand on the octagon's eight corners. */
const CORNERS: readonly (readonly [number, number, number])[] = [
  [-10, 24, 13], [10, 24, 13], [24, 10, 14], [-24, 10, 14], [24, -10, 15], [-24, -10, 15], [12, -23, 16], [-12, -23, 16],
];

export const sunkenEclipseSanctum = defineArena({
  id: 'sunken_eclipse_sanctum',
  name: 'Sunken Eclipse Sanctum',
  category: 'sect',
  size: SIZE,
  height: HEIGHT,
  groundY: RIM,
  clear: { min: { x: C - 12, y: 1, z: C - 12 }, max: { x: C + 12, y: HEIGHT - 1, z: C + 12 } },
  anchors: {
    entrance: { x: C, y: RIM + 1, z: SIZE - 1 },
    playerStart: { x: C, y: 1, z: C + 16 },
    bossSpot: { x: C, y: 1, z: C },
    lootSpot: { x: C, y: RIM + 2, z: 7 },
    // Flat ground over the court, one on every side but the gate's: the altar terrace, the rim east and west.
    perches: [{ x: C, y: RIM + 2, z: 7 }, { x: C + 24, y: RIM + 1, z: C }, { x: C - 24, y: RIM + 1, z: C }],
    hoverSpots: [[0, -9], [9, 0], [-9, 0], [0, 0]].map(([dx, dz]) => ({ x: C + dx, y: 7, z: C + dz })),
  },
  props: [
    { propId: 'boss_scroll_case', x: C - 1.5, y: RIM + 3, z: 4, rot: 0 },
    { propId: 'bronze_incense_cauldron', x: C - 6, y: RIM + 2, z: 5, rot: 0 },
    { propId: 'bronze_incense_cauldron', x: C + 4, y: RIM + 2, z: 5, rot: 0 },
  ],
  build(b) {
    for (let z = 0; z < SIZE; z++)
      for (let x = 0; x < SIZE; x++) {
        const o = oct(x - C, z - C);
        if (o > OUTER) continue;
        const h = levelAt(o);
        if (h === 0) b.set(x, 0, z, courtBlock(x, z));
        else {
          b.fill(x, 0, z, x, h - 1, z, BASALT);
          // Pale nosing on every tread, dark flags on the rim with a red line round it.
          const nose = levelAt(o - 1) < h;
          const line = o > 25.9 && o < 27 && !(z > C && Math.abs(x - C) <= GATE);
          b.set(x, h, z, nose ? B.Stone : h < RIM ? B.CaveStone : line ? B.RoofSlate : BASALT);
          if (z > C && Math.abs(x - C) <= 1) b.set(x, h, z, BLOOD);
        }
        b.fill(x, h + 1, z, x, o <= COURT + 4 ? HEIGHT - 1 : 10, z, B.Air);
      }
    wall(b);
    altar(b);
    blackSun(b);
    for (const [dx, dz, tall] of CORNERS) obelisk(b, C + dx, C + dz, tall);
    rib(b, 1, 1, false);
    rib(b, -1, 1, true);
    rib(b, 1, -1, false);
    rib(b, -1, -1, false);
    b.spot('boss', C, 1, C);
    b.spot('challenger', C, 1, C + 16);
    b.spot('altar', C, RIM + 2, 7);
  },
});
