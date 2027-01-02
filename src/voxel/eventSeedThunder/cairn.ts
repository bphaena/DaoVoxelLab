/**
 * Stage 1, the sleeping seed: a wayfarers' cairn on a bald knoll, struck so often that its stones have
 * split and something blue shows in the cracks. Around it stand the pines the lightning took first.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import type { LocalCell } from '../prefabs/schema';
import { CHAR, GRANITE, crag, defineSeed, limb, put, rolling, terrain, topOf } from './kit';
import { LAND, MID, PATH } from './schema';

const SUMMIT = LAND + 4;
const reach = (x: number, z: number): number => Math.hypot(x - MID, z - MID);

/** Plan point at `deg` from south, positive towards the east. */
const around = (deg: number, r: number): { x: number; z: number } => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.round(MID + Math.sin(a) * r), z: Math.round(MID + Math.cos(a) * r) };
};

/** A knoll that climbs in single steps, with outcrops of rock behind and beside the cairn. */
function height(x: number, z: number): number {
  const r = reach(x, z), dx = x - MID, dz = z - MID;
  const onWay = Math.abs(dx) <= PATH;
  const k = Math.min(1, Math.max(0, (18.5 - r + (onWay ? 0 : 1.6 * (rolling(x, z, 6, 41) - 0.5))) / 12));
  const knoll = LAND + Math.round((SUMMIT - LAND) * k * (2 - k));
  if (onWay || (dz > 0 && Math.abs(dx) <= PATH + 2)) return knoll;
  // Outcrops: a broken crown, highest in the north, never on a summon spot or the way round.
  const north = (1 - dz / Math.max(1, r)) / 2, c = crag(x, z, 4.4, 42);
  if (r > 13.6 && r < 19.4 && c > 0.56 && !(Math.abs(dx) <= 3 && dz < 0)) return knoll + 1 + Math.round((c - 0.56) * (4 + 11 * north) * (r > 18 ? 0.5 : 1));
  return knoll;
}

/** Scorch marks run out from the cairn and fork like the bolts that left them. */
function scorches(): Set<number> {
  const marks = new Set<number>();
  const run = (x: number, z: number, a: number, n: number, seed: number): void => {
    for (let i = 0; i < n; i++) {
      a += (hash(i, seed, 1, 43) - 0.5) * 1.3;
      x += Math.cos(a) * 0.9; z += Math.sin(a) * 0.9;
      marks.add(Math.round(x) + Math.round(z) * 64);
      if (i % 4 === 3 && n > 5) run(x, z, a + (hash(i, seed, 2, 43) < 0.5 ? 0.9 : -0.9), n >> 1, seed * 7 + i);
    }
  };
  for (let i = 0; i < 7; i++) run(MID + Math.cos(i * 0.9 + 0.3) * 4, MID + Math.sin(i * 0.9 + 0.3) * 4, i * 0.9 + 0.3, 12, i + 1);
  return marks;
}

function ground(marks: Set<number>): (x: number, y: number, z: number) => B {
  return (x, y, z) => {
    const r = reach(x, z), h = hash(x, y, z, 44);
    if (marks.has(x + z * 64)) return h < 0.3 ? B.RoofSlate : B.RoofRidge;
    if (r < 5.2) return h < 0.5 ? B.CaveStone : h < 0.8 ? B.RoofSlate : B.Stone;
    if (z > MID && Math.abs(x - MID) <= 1) return h < 0.45 ? B.Cobble : h < 0.7 ? B.Stone : h < 0.85 ? B.CobbleMossy : B.Dirt;
    const bare = rolling(x, z, 5, 45);
    if (y > SUMMIT + 1) return h < 0.4 ? B.CobbleMossy : h < 0.55 ? B.Cobble : B.Stone;
    if (bare > 0.6) return h < 0.3 ? B.Cobble : h < 0.45 ? B.CobbleMossy : B.Stone;
    return h < 0.1 ? B.CobbleMossy : h < 0.2 ? B.Dirt : B.Grass;
  };
}

/** Each course of the cairn: radius, offset, thickness. Flat boulders, none quite over the one below. */
const COURSES: readonly (readonly [r: number, dx: number, dz: number, h: number])[] = [
  [5.3, 0, 0, 1], [4.8, 0.2, -0.2, 2], [4.1, -0.4, 0.2, 2], [3.2, 0.4, 0, 1], [3.8, 0, -0.3, 2], [2.6, -0.4, 0.2, 2], [3.3, 0.2, 0, 2], [1.9, 0, 0, 2], [2.5, 0, 0, 1],
];
const TONES: readonly Paint[] = [
  GRANITE,
  (x, y, z) => (hash(x, y, z, 46) < 0.2 ? B.Stone : B.CaveStone),
  (x, y, z) => (hash(x, y, z, 47) < 0.25 ? B.CobbleMossy : B.Cobble),
];

function cairn(b: BlueprintBuilder): LocalCell {
  let y = SUMMIT + 1;
  const first = y;
  COURSES.forEach(([r, ox, oz, h], i) => {
    for (let k = 0; k < h; k++, y++) {
      for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
        const d = ((Math.abs(dx - ox) ** 2.6 + Math.abs(dz - oz) ** 2.6) ** (1 / 2.6)) + 0.5 * hash(dx, i, dz, 48);
        if (d <= r) b.set(MID + dx, y, MID + dz, TONES[(i * 2) % 3]);
      }
    }
  });
  const top = y - 1;
  // The split: a jagged seam down the south face and one down the north, dark inside, lit at the heart.
  const seam = (side: 1 | -1, offsets: readonly number[], lit: readonly number[]): void => {
    for (let k = 0; first + k <= top - 2; k++) {
      const x = MID + offsets[Math.min(offsets.length - 1, k >> 1)], yy = first + k;
      let z = MID + side * 7;
      while (Math.abs(z - MID) > 0 && !b.grid.isBlock(x, yy, z)) z -= side;
      if (Math.abs(z - MID) < 1) continue;
      if (k > 0) b.set(x, yy, z, B.Air);
      b.set(x, yy, z - side, lit.includes(k) ? (k === lit[1] ? B.SpiritLantern : B.SpiritCrystal) : B.RoofRidge);
    }
  };
  seam(1, [0, -1, -1, 0, 1, 0], [2, 3, 6, 10]);
  seam(-1, [1, 1, 0, -1, 0], [3, 7]);
  // An old rope round the waist stone, with paper charms: somebody tried to keep it asleep.
  const rope = first + 6;
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const x = MID + dx, z = MID + dz;
    if (b.grid.isBlock(x, rope, z) || Math.abs(dx) <= 1 && dz > 0) continue;
    const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, k]) => b.grid.isBlock(x + i, rope, z + k) && b.get(x + i, rope, z + k) !== B.Vermilion && b.get(x + i, rope, z + k) !== B.PaperScreen);
    if (!beside) continue;
    b.set(x, rope, z, B.Vermilion);
    if ((dx + dz * 2 + 20) % 4 === 0) { put(b, x, rope - 1, z, B.PaperScreen); }
  }
  return { x: MID, y: top, z: MID };
}

interface Pine { deg: number; r: number; tall: number; lean: number; kind: 'split' | 'snapped' | 'spike' }
const PINES: readonly Pine[] = [
  { deg: 34, r: 15.5, tall: 8, lean: 1, kind: 'snapped' }, { deg: -38, r: 15.5, tall: 11, lean: -1, kind: 'split' },
  { deg: 74, r: 15.6, tall: 13, lean: 1, kind: 'split' }, { deg: -80, r: 15.5, tall: 9, lean: 1, kind: 'spike' },
  { deg: 116, r: 15.6, tall: 10, lean: -1, kind: 'spike' }, { deg: -122, r: 15.8, tall: 14, lean: -1, kind: 'split' },
  { deg: 154, r: 16, tall: 12, lean: 1, kind: 'split' }, { deg: -158, r: 16, tall: 7, lean: 1, kind: 'snapped' },
];

/** A dead pine: bark on the lee side, charcoal where the bolt ran, splinters for a crown. */
function pine(b: BlueprintBuilder, p: Pine, lit: boolean): LocalCell {
  const { x, z } = around(p.deg, p.r), y0 = topOf(b, x, z) + 1, top = y0 + p.tall - 1;
  const ix = Math.sign(MID - x) || 1, iz = Math.sign(MID - z) || 1; // towards the cairn: the burnt side
  const bark: Paint = (px, y, pz) => ((px - x) * ix + (pz - z) * iz > (y > y0 + p.tall * 0.5 ? -2 : 0) && hash(px, y, pz, 51) < 0.85 ? (hash(px, y, pz, 55) < 0.25 ? B.RoofSlate : B.RoofRidge) : hash(px, y, pz, 52) < 0.45 ? B.WoodDark : B.PineTrunk);
  const grounded = (px: number, pz: number, to: number): void => { for (let y = Math.min(topOf(b, px, pz) + 1, to); y <= to; y++) put(b, px, y, pz, bark); };
  // Root flare and a trunk two thick.
  for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) grounded(x + dx, z + dz, y0 + Math.round(p.tall * 0.55) + (dx ^ dz));
  for (const [dx, dz, h] of [[-1, 0, 1], [2, 1, 0], [0, 2, 1], [1, -1, 0]]) grounded(x + dx, z + dz, y0 + h);
  const fork = y0 + Math.round(p.tall * 0.55);
  let tip: LocalCell = { x, y: top, z };
  if (p.kind === 'split') {
    // Two halves torn apart; the gap between them still smoulders.
    limb(b, [{ x, y: fork, z }, { x: x - 1, y: fork + 2, z }, { x: x - 1, y: top, z }], bark);
    limb(b, [{ x: x + 1, y: fork, z: z + 1 }, { x: x + 2, y: fork + 1, z: z + 1 }, { x: x + 2, y: top - 3, z: z + 1 }], bark);
    b.set(x, fork + 1, z, CHAR);
    if (lit) b.set(x + 1, fork + 1, z, B.SpiritCrystal);
    tip = { x: x - 1, y: top, z };
  } else if (p.kind === 'spike') {
    limb(b, [{ x, y: fork, z }, { x, y: top, z }], bark);
    put(b, x + 1, fork + 1, z, bark);
  } else {
    // Snapped through: the crown lies where it fell, pointing away.
    tip = { x, y: fork, z };
    const dir = { x: -ix, z: 0 };
    for (let i = 2; i < 7; i++) {
      const lx = x + dir.x * i, lz = z + iz * 2;
      const ly = topOf(b, lx, lz) + 1;
      if (ly > SUMMIT + 4) break;
      for (let y = ly; y <= Math.max(ly, y0); y++) put(b, lx, y, lz, i === 2 ? CHAR : B.PineTrunk);
      if (i >= 4) for (const s of [-1, 1]) { const ny = Math.max(ly, y0); if (hash(i, s, p.deg, 53) < 0.75) put(b, lx, ny, lz + s, B.PineLeaves); }
      if (i >= 5) put(b, lx, Math.max(ly, y0) + 1, lz, B.PineLeaves);
    }
  }
  // Boughs on the lee side only; the living ones keep a tuft of needles.
  const boughs = p.kind === 'snapped' ? 1 : 3;
  for (let i = 0; i < boughs; i++) {
    const y = y0 + 3 + i * 2 + (p.tall > 11 ? 1 : 0), len = 3 - (i === 2 ? 1 : 0), alongX = (i + (p.deg > 0 ? 0 : 1)) % 2 === 0;
    const sx = alongX ? -ix : 0, sz = alongX ? 0 : -iz, bx = alongX && sx > 0 ? x + 1 : x, bz = !alongX && sz > 0 ? z + 1 : z;
    const end = { x: bx + sx * len, y: y + 1, z: bz + sz * len };
    if (y >= fork && p.kind !== 'spike') continue;
    limb(b, [{ x: bx, y, z: bz }, { x: bx + sx * (len - 1), y, z: bz + sz * (len - 1) }, end], B.PineTrunk);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy <= 1; dy++) {
      const q = { x: end.x + dx, y: end.y + dy, z: end.z + dz };
      if (Math.abs(dx) + Math.abs(dz) + dy <= 1 + (hash(q.x, q.y, q.z, 54) < 0.45 ? 1 : 0) && b.grid.inside(q.x, q.y, q.z) && !b.grid.isBlock(q.x, q.y, q.z)) b.set(q.x, q.y, q.z, B.PineLeaves);
    }
  }
  return tip;
}

export const thunderSeedCairn = defineSeed({
  id: 'thunder_seed_cairn',
  name: 'Thunder Peak: Dormant Cairn',
  stage: 1,
  clear: null,
  build(b) {
    terrain(b, height, ground(scorches()));
    const crown = cairn(b);
    const tips = PINES.map((p, i) => pine(b, p, i === 1 || i === 2 || i === 5));
    return { strikePoints: [crown, ...tips] };
  },
});
