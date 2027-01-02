/**
 * Spirit-Peach Ridge Clearing: the Mountain White Ape's ground. A flat meadow in a bowl of terraced
 * mountain rock, seven gnarled peach trees on the ledges, stone pillars to leap between, a den
 * under the oldest tree. Everything stands outside the clearing; over it is only sky.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder } from '../prefabs/builder';
import type { LocalCell } from '../prefabs/schema';
import { STRATA, blossomPad, crag, defineArena, hangPeach, limb, put, rolling } from './kit';

const SIZE = 59, C = 29, HEIGHT = 26;
/** Nothing above the floor within this distance of the middle. */
const OPEN = 18.6;
/** Half the width of the southern way in. */
const PATH = 3;
/** Roof of the den, and half the width of the rock it is cut from. */
const DEN_TOP = 9, DEN_HALF = 7;

const reach = (x: number, z: number): number => Math.hypot(x - C, z - C);
/** Plan point at `deg` from south, positive towards the east. */
const around = (deg: number, r: number): { x: number; z: number } => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.round(C + Math.sin(a) * r), z: Math.round(C + Math.cos(a) * r) };
};
const overSky = (x: number, z: number): boolean => reach(x, z) >= OPEN + 0.6;

/** Angle from south and height of each leaping pillar. */
const PILLARS: readonly (readonly [number, number])[] = [[47, 8], [-48, 9], [85, 11], [-85, 10], [127, 13], [-127, 14]];
const perches: LocalCell[] = PILLARS.map(([deg, top]) => ({ ...around(deg, 22), y: top + 1 }));
/** Where boughs may spread: never over the clearing, never over a pillar. */
const overLedge = (x: number, z: number): boolean => overSky(x, z) && perches.every((p) => Math.hypot(x - p.x, z - p.z) > 3.2);

/** Height of the rock over a column: two walkable terraces, a cliff, then crags that fall away outside. */
function rockHeight(x: number, z: number): number {
  const dx = x - C, dz = z - C, r = Math.hypot(dx, dz);
  if (r < OPEN) return 0;
  const gate = dz > 0 ? Math.abs(dx) : Infinity;
  if (gate <= PATH) return 0;
  const north = (1 - dz / r) / 2;
  const rr = r - 1.2 * rolling(x, z, 5, 11);
  if (rr < OPEN) return 0;
  const ledge = 4 + Math.round(3 * north);
  let h = rr < 19.9 ? 1 : rr < 22.3 ? 2 : rr < 24.6 ? ledge : ledge + 1 + Math.round(crag(x, z, 4.5, 12) * (1.5 + 6.5 * north));
  // The outer face breaks off in tall blocks round a ragged circle, with fallen ones at its foot.
  const rim = 25.8 + 2 * rolling(x, z, 6, 13);
  if (r > rim + 1.8) h = crag(x, z, 3, 15) < 0.45 && r < rim + 3.4 ? 1 : 0;
  else if (r > rim) h = Math.min(h, 2 + Math.round(crag(x, z, 3.5, 14) * (1.5 + 3 * north)));
  if (r > 28.3) h = Math.min(h, 1);
  if (gate <= PATH + 2) h = Math.min(h, 1 + (gate - PATH));
  // A solid shoulder of rock for the den.
  if (Math.abs(dx) <= DEN_HALF && dz < -20 && z >= 1) h = Math.max(h, z === 1 ? 6 : DEN_TOP + (Math.abs(dx) < DEN_HALF - 1 ? 0 : -2));
  return Math.max(0, h);
}

/** Inside one of the five petals of the floor mosaic: 0 outside, 1 rim, 2 field, 3 heart. */
function petal(x: number, z: number): number {
  const dx = x - C, dz = z - C;
  if (Math.hypot(dx, dz) < 2.3) return 3;
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const px = Math.sin(a) * 5.9, pz = -Math.cos(a) * 5.9;
    best = Math.min(best, Math.hypot(dx - px, dz - pz));
  }
  return best < 3.1 ? 2 : best < 4.1 ? 1 : 0;
}

function floorBlock(x: number, z: number): B {
  const r = reach(x, z), h = hash(x, 0, z, 21);
  if (z > C && Math.abs(x - C) <= PATH && r > 14) return Math.abs(x - C) === PATH ? (h < 0.5 ? B.CobbleMossy : B.Cobble) : h < 0.6 ? B.PlazaTile : h < 0.85 ? B.Cobble : B.Grass;
  const p = petal(x, z);
  // Old inlay, a stone lost here and there.
  if (p > 0 && h > 0.06) return p === 3 ? (Math.abs(x - C) + Math.abs(z - C) < 2 ? B.Vermilion : B.Sand) : p === 2 ? B.PlazaTile : B.Stone;
  if (r >= 12.4 && r < 13.6 && h < 0.72) return h < 0.3 ? B.CobbleMossy : B.Cobble;
  // Petals drifted under the trees.
  if (r > 14 && rolling(x, z, 4, 22) > 0.62 && h < 0.5) return B.BlossomLeaves;
  return B.Grass;
}

/** Ledges the hero can stand on are turf with stones showing; the high crags are bare with moss caps. */
function topBlock(x: number, y: number, z: number): B {
  const h = hash(x, y, z, 23);
  // The lowest step is a course of laid stone, a kerb round the whole clearing.
  if (y === 1 && reach(x, z) < 21.5) return h < 0.45 ? B.Cobble : h < 0.7 ? B.CobbleMossy : B.Stone;
  if (y <= 2) return h < 0.14 ? B.CobbleMossy : h < 0.22 && rolling(x, z, 4, 22) > 0.5 ? B.BlossomLeaves : B.Grass;
  return rolling(x, z, 6, 24) > 0.4 ? (h < 0.12 ? B.CobbleMossy : B.Grass) : h < 0.35 ? B.CobbleMossy : B.Stone;
}

/** Stone pillar: a waisted stack of beds under a flat cap, turf on top. Returns the perch on it. */
function pillar(b: BlueprintBuilder, deg: number, top: number): LocalCell {
  const { x, z } = around(deg, 22);
  for (let y = 1; y <= top; y++) {
    const t = y / top, r = y >= top - 1 ? 2.3 : t < 0.25 ? 2.3 : 1.5 + (hash(0, y >> 1, deg, 31) < 0.4 ? 0.6 : 0);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.hypot(dx, dz) > r || !overSky(x + dx, z + dz)) continue;
      put(b, x + dx, y, z + dz, y === top ? (hash(dx, y, dz, 32) < 0.25 ? B.CobbleMossy : B.Grass) : y === top - 1 ? B.Cobble : STRATA);
    }
  }
  return { x, y: top + 1, z };
}

interface Tree {
  deg: number;
  r: number;
  /** Sideways lean along the ring, and how tall the trunk stands. */
  lean: number;
  tall: number;
  pad: number;
}
const TREES: readonly Tree[] = [
  { deg: 29, r: 24, lean: 2, tall: 8, pad: 3.2 },
  { deg: -30, r: 24, lean: -2, tall: 9, pad: 3.3 },
  { deg: 65, r: 24.2, lean: -2, tall: 9, pad: 3.6 },
  { deg: -66, r: 24, lean: 3, tall: 8, pad: 3.5 },
  { deg: 104, r: 24.2, lean: 2, tall: 8, pad: 3.5 },
  { deg: -105, r: 24.2, lean: -2, tall: 9, pad: 3.5 },
];

/** A wind-bent peach: kinked trunk on spread roots, two boughs, three pads of blossom. */
function peachTree(b: BlueprintBuilder, t: Tree): void {
  const foot = around(t.deg, t.r), y0 = rockHeight(foot.x, foot.z);
  const tx = Math.cos((t.deg * Math.PI) / 180), tz = -Math.sin((t.deg * Math.PI) / 180); // along the ring
  const ox = Math.sin((t.deg * Math.PI) / 180), oz = Math.cos((t.deg * Math.PI) / 180); // outwards
  const at = (along: number, out: number, up: number): LocalCell => ({ x: Math.round(foot.x + tx * along + ox * out), y: y0 + up, z: Math.round(foot.z + tz * along + oz * out) });
  const s = Math.sign(t.lean);
  const elbow = at(-s, 0.6, 3), crown = at(t.lean, 0.4, t.tall);
  limb(b, [at(0, 0, 0), elbow, crown]);
  // Thicker below the elbow, with roots gripping the rock.
  limb(b, [at(s, 0, 0), at(0, 0.6, 2), elbow]);
  for (const [a, o] of [[2 * s, 0], [0, 1.6], [-2 * s, 0.6]]) {
    const root = at(a, o, 0);
    const ground = b.grid.inside(root.x, 0, root.z) ? rockHeight(root.x, root.z) : 0;
    if (Math.abs(ground - y0) <= 2) limb(b, [{ x: root.x, y: ground + 1, z: root.z }, at(0, 0, 1)]);
  }
  const low = at(-3.8 * s, 1, t.tall - 3), side = at(t.lean + 3 * s, -0.6, t.tall - 2);
  limb(b, [elbow, low]);
  limb(b, [at(0, 0.6, 4), side]);
  blossomPad(b, crown, t.pad, 4, overLedge);
  blossomPad(b, low, t.pad - 0.7, 3, overLedge);
  blossomPad(b, side, t.pad - 0.9, 3, overLedge);
  const fruit = at(-4 * s, 0, 0);
  hangPeach(b, fruit.x, fruit.z, y0 + 2);
}

/** The oldest tree on the den's roof: a double trunk, roots down the cliff, a canopy in five pads. */
function eldestPeach(b: BlueprintBuilder): void {
  const y0 = DEN_TOP, x = C + 1, z = 5;
  for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) limb(b, [{ x: x + dx, y: y0, z: z + dz }, { x: x - 1 + dx, y: y0 + 4, z: z + dz }]);
  limb(b, [{ x: x - 1, y: y0 + 4, z }, { x: x + 1, y: y0 + 8, z }, { x, y: y0 + 11, z }]);
  limb(b, [{ x, y: y0 + 4, z: z + 1 }, { x: x + 2, y: y0 + 7, z: z + 1 }]);
  limb(b, [{ x: x - 1, y: y0 + 4, z: z + 1 }, { x: x - 6, y: y0 + 7, z: z + 1 }]);
  limb(b, [{ x: x + 1, y: y0 + 6, z }, { x: x + 7, y: y0 + 8, z: z + 1 }]);
  limb(b, [{ x: x - 1, y: y0 + 4, z: z + 1 }, { x: x - 1, y: y0 + 7, z: z + 3 }]);
  // Roots: along the roof, and two that reach over the lip beside the den's mouth.
  for (const [rx, rz] of [[-4, 0], [5, 1], [-2, -2], [3, -2]]) limb(b, [{ x: x + rx, y: y0 + 1, z: z + rz }, { x, y: y0 + 1, z }]);
  blossomPad(b, { x, y: y0 + 10, z: z + 1 }, 5.2, 5, overLedge);
  blossomPad(b, { x: x - 6, y: y0 + 7, z: z + 1 }, 4.2, 4, overLedge);
  blossomPad(b, { x: x + 7, y: y0 + 8, z: z + 1 }, 4.2, 4, overLedge);
  blossomPad(b, { x: x - 1, y: y0 + 7, z: z + 3 }, 3, 3, overLedge);
  for (const [dx, dz] of [[-8, 1], [-4, 3], [9, 2], [5, 2], [-5, -1]]) hangPeach(b, x + dx, z + dz, y0 + 3);
}

/** Two rough posts and a doubled beam with a straw rope: the last thing anyone built up here. */
function gate(b: BlueprintBuilder): void {
  const z = C + 23;
  b.mirrorX((mx) => {
    const x = C - PATH - 1;
    b.fill(mx(x - 1), 1, z - 1, mx(x), 2, z + 1, STRATA);
    b.column(mx(x), z, 1, 9, B.WoodDark);
    b.set(mx(x), 3, z, B.Vermilion);
    b.fill(mx(x - 2), 10, z, mx(x - 2), 10, z, B.RoofRidge);
    b.set(mx(x - 3), 10, z, B.RoofRidge);
    b.set(mx(x - 3), 11, z, B.GoldTrim);
    // Lamps hang outside the posts, clear of the way through.
    b.set(mx(x - 1), 7, z, B.WoodDark);
    b.set(mx(x - 1), 6, z, B.Lantern);
  });
  b.fill(C - PATH - 2, 8, z, C + PATH + 2, 8, z, B.WoodDark);
  b.fill(C - PATH - 2, 9, z, C + PATH + 2, 9, z, (x) => (x === C ? B.GoldTrim : Math.abs(x - C) <= PATH ? B.Thatch : B.WoodDark));
  b.fill(C - PATH - 2, 10, z, C + PATH + 2, 10, z, B.Vermilion);
  b.fill(C - PATH - 2, 11, z, C + PATH + 2, 11, z, B.RoofRidge);
}

export const spiritPeachRidgeClearing = defineArena({
  id: 'spirit_peach_ridge_clearing',
  name: 'Spirit-Peach Ridge Clearing',
  category: 'sect',
  size: SIZE,
  height: HEIGHT,
  groundY: 0,
  clear: { min: { x: C - 12, y: 1, z: C - 12 }, max: { x: C + 12, y: HEIGHT - 1, z: C + 12 } },
  anchors: {
    entrance: { x: C, y: 1, z: SIZE - 1 },
    playerStart: { x: C, y: 1, z: C + 15 },
    bossSpot: { x: C, y: 1, z: C },
    lootSpot: { x: C, y: 1, z: 6 },
    perches,
    hoverSpots: [[-8, -8], [8, -8], [0, 8]].map(([dx, dz]) => ({ x: C + dx, y: 9, z: C + dz })),
  },
  props: [
    { propId: 'overflowing_treasure_chest', x: C - 1.5, y: 1, z: 3, rot: 0 },
    { propId: 'ripening_spirit_crystal', x: C + 1, y: 1, z: 4, rot: 0 },
  ],
  build(b) {
    for (let z = 0; z < SIZE; z++)
      for (let x = 0; x < SIZE; x++) {
        const h = rockHeight(x, z), r = reach(x, z);
        const path = z > C && Math.abs(x - C) <= PATH;
        if (h === 0 && r > 28 && !path) continue; // the land outside stays as it is
        b.set(x, 0, z, h > 0 ? B.Stone : floorBlock(x, z));
        for (let y = 1; y < h; y++) b.set(x, y, z, STRATA);
        if (h > 0) b.set(x, h, z, topBlock(x, h, z));
        // Cut the bowl out of whatever hill it is set in.
        if (r < OPEN) b.fill(x, 1, z, x, HEIGHT - 1, z, B.Air);
        else if (path) b.fill(x, 1, z, x, 7, z, B.Air);
      }
    // Den: seven wide, six high, a worn floor and a rough arch.
    for (let z = 3; z <= 11; z++)
      for (let x = C - 3; x <= C + 3; x++) {
        const shoulder = Math.abs(x - C) === 3;
        b.fill(x, 1, z, x, shoulder ? 5 : 6, z, B.Air);
        b.set(x, 0, z, hash(x, 0, z, 25) < 0.45 ? B.Cobble : hash(x, 0, z, 26) < 0.3 ? B.Sand : B.Stone);
      }
    PILLARS.forEach(([deg, top]) => pillar(b, deg, top));
    TREES.forEach((t) => peachTree(b, t));
    eldestPeach(b);
    gate(b);
    b.spot('boss', C, 1, C);
    b.spot('challenger', C, 1, C + 15);
    b.spot('den', C, 1, 6);
  },
});
