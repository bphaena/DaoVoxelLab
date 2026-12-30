/** Wilderness authoring kit: weathered stone, trees, boulders, stakes, tents, carts and fires. Pure logic. */
import { BlockId as B } from '../blocks';
import { hash, mix, type Paint } from '../prefabs/builder';
import type { WildBuilder } from './builder';

// ============================================================================ paints

/** A paint that is always a function, so other paints can call it. */
export type Grain = (x: number, y: number, z: number) => B;

/** Old masonry: moss in patches, thickest near `ground`. */
export const oldStone = (ground = 0, seed = 0): Grain => (x, y, z) => {
  if (hash(x >> 1, y >> 1, z >> 1, 201 + seed) + (y < ground + 4 ? 0.14 : 0) > 0.78) return B.CobbleMossy;
  return hash(x, y, z, 202 + seed) < 0.24 ? B.Cobble : B.Stone;
};
export const DARK_STONE: Paint = mix(B.RoofSlate, B.CaveStone, 0.28, 211);
export const KERB: Grain = (x, y, z) => {
  const h = hash(x, y, z, 213);
  return h < 0.3 ? B.CobbleMossy : h < 0.62 ? B.Cobble : B.Stone;
};
/** Ground worn by boots: earth with stones showing through, in patches rather than static. */
export const TRODDEN: Grain = (x, y, z) => {
  const patch = hash(x >> 1, 0, z >> 1, 215);
  if (patch < 0.2) return B.Cobble;
  return hash(x, y, z, 216) < 0.1 ? B.CobbleMossy : B.Dirt;
};
export const PAVED: Grain = (x, y, z) => {
  const h = hash(x, y, z, 217);
  return h < 0.16 ? B.CobbleMossy : h < 0.46 ? B.Cobble : B.Stone;
};
export const GRASSY: Grain = (x, y, z) => {
  const h = hash(x >> 1, 0, z >> 1, 219);
  return h < 0.62 ? B.Grass : hash(x, y, z, 220) < 0.5 ? B.CobbleMossy : B.Dirt;
};

/**
 * Cyan light for any face the player can see. Not SpiritCrystal: at emissive 1.0 it falls half inside the
 * chunk shader's paper-screen band (0.9 to 1.1), picks up the warm window tint at night and burns out white.
 */
export const SPIRIT_GLOW = B.SpiritLantern;

// ============================================================================ outlines

/** Rounded, wandering outline. n = 2 is an ellipse, 4+ a soft rectangle; `wobble` is how far it strays. */
export function blob(cx: number, cz: number, rx: number, rz: number, n: number, wobble = 0.05, seed = 0): (x: number, z: number) => boolean {
  return (x, z) => {
    const dx = x - cx, dz = z - cz, a = Math.atan2(dz, dx);
    const stray = 1 + wobble * (Math.sin(a * 3 + seed) + 0.7 * Math.sin(a * 5 + seed * 2.3));
    return Math.pow(Math.abs(dx) / rx, n) + Math.pow(Math.abs(dz) / rz, n) <= stray;
  };
}

/** Union of an outline with the rectangles where entries reach the footprint's edge. */
export const withLanes = (inside: (x: number, z: number) => boolean, ...lanes: readonly (readonly [number, number, number, number])[]) =>
  (x: number, z: number): boolean => inside(x, z) || lanes.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);

// ============================================================================ nature

/** Rough ellipsoid of rock sitting on (or sunk into) whatever is there. Only fills empty cells. */
export function boulder(b: WildBuilder, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, seed: number, paint: Paint = oldStone(b.g, seed)): void {
  for (let y = Math.max(b.g, Math.floor(cy - ry)); y <= Math.ceil(cy + ry); y++)
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz);
        if (d <= 1 - hash(x >> 1, y >> 1, z >> 1, seed) * 0.16) b.grow(x, y, z, paint);
      }
}

/** Earth under a trunk that stands clear of the apron. */
function rooted(b: WildBuilder, x: number, z: number): void {
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) if (Math.abs(dx) + Math.abs(dz) < 2 && b.empty(x + dx, b.g, z + dz)) b.set(x + dx, b.g, z + dz, B.Grass);
}

/** Ink-painting pine: flat cloud pads stepping down a bare trunk. `y0` is the first trunk voxel. */
export function pine(b: WildBuilder, x: number, z: number, height: number, seed: number, y0 = b.g + 1): void {
  if (y0 === b.g + 1) rooted(b, x, z);
  for (let y = y0; y < y0 + height; y++) b.grow(x, y, z, B.PineTrunk);
  const pads = height >= 9 ? 4 : 3;
  for (let p = 0; p < pads; p++) {
    const py = y0 + height - 1 - p * 2, radius = 1.6 + p * 0.65;
    const ox = Math.round((hash(x + p, 0, z, seed) - 0.5) * 2.2), oz = Math.round((hash(x, p, z, seed + 1) - 0.5) * 2.2);
    for (let dz = -4; dz <= 4; dz++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > radius + 0.4 * (hash(x + dx, p, z + dz, seed + 2) - 0.5)) continue;
        b.grow(x + ox + dx, py, z + oz + dz, B.PineLeaves); // one layer: the gaps between pads are what makes it a pine
      }
  }
  b.grow(x, y0 + height, z, B.PineLeaves);
}

/** Cherry tree: a leaning trunk that forks into two or three soft crowns. `lean` is the way it bows. */
export function cherry(b: WildBuilder, x: number, z: number, height: number, lean: readonly [number, number], seed: number, y0 = b.g + 1): void {
  if (y0 === b.g + 1) rooted(b, x, z);
  const [lx, lz] = lean, mid = Math.ceil(height * 0.55);
  let tx = x, tz = z;
  for (let y = 0; y < height; y++) {
    if (y === mid) {
      if (lx) { tx += lx; b.grow(tx, y0 + y, tz, B.PineTrunk); }
      if (lz) { tz += lz; b.grow(tx, y0 + y, tz, B.PineTrunk); }
      b.grow(x, y0 + y, z, B.PineTrunk);
    }
    b.grow(tx, y0 + y, tz, B.PineTrunk);
  }
  const crown = (cx: number, cy: number, cz: number, r: number, k: number): void => {
    for (let dy = -2; dy <= 2; dy++)
      for (let dz = -4; dz <= 4; dz++)
        for (let dx = -4; dx <= 4; dx++) {
          if (Math.hypot(dx, dy * 1.7, dz) > r - hash(cx + dx, cy + dy, cz + dz, seed + k) * 0.9) continue;
          b.grow(cx + dx, cy + dy, cz + dz, B.BlossomLeaves);
        }
  };
  const top = y0 + height;
  crown(tx, top, tz, 3.1, 1);
  crown(tx + (lx || 1) * 2, top - 2, tz + lz, 2.5, 2);
  crown(x - (lx || 1), y0 + mid + 1, z - lz, 2, 3);
}

/** A few stalks of bamboo with leaves at the joints. Cells already in use are skipped. */
export function bamboo(b: WildBuilder, stalks: readonly (readonly [number, number])[], height: number, seed: number): void {
  stalks.forEach(([x, z], i) => {
    if (b.grid.isBlock(x, b.g + 1, z)) return;
    rooted(b, x, z);
    const h = height + Math.floor(hash(x, i, z, seed) * 4);
    for (let y = b.g + 1; y <= b.g + h; y++) b.grow(x, y, z, B.Bamboo);
    b.grow(x, b.g + h + 1, z, B.BambooLeaves);
    for (let y = b.g + 3; y <= b.g + h; y++)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (hash(x + dx, y, z + dz, seed + 1) < 0.14 + (0.5 * (y - b.g)) / h) b.grow(x + dx, y, z + dz, B.BambooLeaves);
  });
}

/** Leaves trailing down an open face from (x, y, z). Stops at the first thing in the way. */
export function vine(b: WildBuilder, x: number, y: number, z: number, length: number, seed = 0): void {
  for (let k = 0; k < length; k++) {
    if (y - k <= b.g || !b.empty(x, y - k, z)) return;
    b.set(x, y - k, z, hash(x, y - k, z, 231 + seed) < 0.85 ? B.PineLeaves : B.BambooLeaves);
  }
}

// ============================================================================ camp gear

/** Sharpened log. The cut tip is pale wood, so a wall of them reads as teeth against the dark. */
export function stake(b: WildBuilder, x: number, z: number, height: number, bands: readonly number[] = []): void {
  b.column(x, z, b.g + 1, b.g + height, (_x, y) => (bands.includes(y - b.g) ? B.WoodDark : B.PineTrunk));
  b.set(x, b.g + height, z, B.TrainingPost);
}

/** Fire pit: a ring of stones, crossed logs and two voxels of flame. Registers the campfire anchor. */
export function campfire(b: WildBuilder, name: string, x: number, z: number): void {
  const y = b.g;
  b.fill(x - 1, y, z - 1, x + 1, y, z + 1, B.Cobble);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) b.set(x + dx, y + 1, z + dz, dx === dz ? B.Cobble : B.CobbleMossy);
  for (const d of [-1, 1]) b.set(x + d, y + 1, z, B.PineTrunk);
  b.set(x, y + 1, z, B.OvenGlow);
  b.set(x, y + 2, z, B.OvenGlow);
  b.fire(name, x, y + 1, z);
}

/** Iron bowl on a dark post, burning ember; spirit light gets a tiled cap, which also keeps it from burning out white at night. */
export function brazier(b: WildBuilder, x: number, y: number, z: number, light: B = B.OvenGlow): void {
  b.set(x, y, z, B.RoofRidge);
  b.set(x, y + 1, z, B.IronBlock);
  b.set(x, y + 2, z, light);
  if (light === B.SpiritLantern) b.set(x, y + 3, z, B.RoofRidge);
}

/** Ridge tent, 7 wide and 5 tall, open at both ends. `tatter` is the share of cloth torn away. */
export function ridgeTent(b: WildBuilder, cx: number, z0: number, z1: number, cloth: Paint, tatter = 0, seed = 0): void {
  const y = b.g;
  for (let z = z0; z <= z1; z++)
    for (let d = -3; d <= 3; d++) {
      const top = 5 - Math.abs(d);
      for (let h = top - 1; h <= top; h++) {
        // Tears start at the hem and the ends, never at the ridge that holds the rest up.
        const frayed = Math.abs(d) >= 2 && hash(cx + d, h, z, 241 + seed) < tatter * (z === z0 || z === z1 ? 2 : 1);
        if (!frayed) b.set(cx + d, y + h, z, cloth);
      }
    }
  for (const z of [z0, z1]) {
    b.column(cx, z, y + 4, y + 6, B.WoodDark); // ridge pole, clear of the doorway
    for (const d of [-3, 3]) b.set(cx + d, y + 1, z, B.WoodDark); // pegs
  }
}

export interface CartOptions {
  /** Which way the shafts point. */
  heads: 'N' | 'S' | 'E' | 'W';
  hood?: readonly [B, B];
  /** Knock a wheel off and tip the load out. */
  wrecked?: boolean;
}

/**
 * Two-wheeled ox cart, 5 wide over the wheels and 7 long with its shafts. (x, z) is the middle of
 * the axle, on the ground.
 */
export function oxCart(b: WildBuilder, x: number, z: number, o: CartOptions): void {
  const y = b.g;
  // Local axes: u across, v towards the ox.
  const put = (u: number, h: number, v: number, p: Paint): void => {
    const [dx, dz] = o.heads === 'S' ? [u, v] : o.heads === 'N' ? [-u, -v] : o.heads === 'E' ? [v, -u] : [-v, u];
    b.set(x + dx, y + h, z + dz, p);
  };
  for (let v = -2; v <= 2; v++) for (let u = -1; u <= 1; u++) put(u, 2, v, B.WoodPlank);
  for (const u of [-1, 1]) for (let v = -2; v <= 2; v++) put(u, 3, v, B.TrainingPost);
  for (const u of [-2, 2]) {
    if (o.wrecked && u === 2) continue;
    for (const [h, v] of [[1, 0], [3, 0], [2, -1], [2, 1]]) put(u, h, v, B.WoodDark);
    put(u, 2, 0, B.IronBlock);
  }
  put(0, 1, 0, B.WoodDark);
  for (const u of [-1, 1]) for (const v of [3, 4]) put(u, 2, v, B.WoodDark);
  if (o.hood) {
    const [a, c] = o.hood;
    for (let v = -2; v <= 1; v++) {
      if (o.wrecked && v === 1) continue;
      const cloth = v % 2 ? c : a;
      for (const u of [-1, 1]) put(u, 4, v, cloth);
      for (const u of [-1, 0, 1]) put(u, 5, v, cloth);
    }
  }
  put(0, 3, -1, B.Crate);
  put(0, 3, 0, B.Crate);
  if (!o.hood) put(0, 4, -1, B.Crate);
}

// ============================================================================ stonework

/** Four-sided obelisk on a square foot: cross-shaped shaft, single-voxel needle, one lit cap. */
export function obelisk(b: WildBuilder, x: number, z: number, y0: number, height: number, stone: Paint, band: B, light: B): void {
  b.fill(x - 1, y0, z - 1, x + 1, y0, z + 1, stone);
  const shoulder = y0 + Math.round(height * 0.6);
  for (let y = y0 + 1; y <= shoulder; y++) for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) b.set(x + dx, y, z + dz, y === shoulder - 1 ? band : stone);
  b.column(x, z, shoulder + 1, y0 + height - 2, stone);
  b.set(x, y0 + height - 1, z, light);
  b.set(x, y0 + height, z, stone);
}

/** Crossed-over 2 x 2 standing stone with a ragged head. Returns the height it reached. */
export function menhir(b: WildBuilder, x: number, z: number, height: number, stone: Paint, seed: number): number {
  let best = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dx = 0; dx < 2; dx++) {
      const h = height - Math.floor(hash(x + dx, 0, z + dz, seed) * 2.6);
      b.column(x + dx, z + dz, b.g, b.g + h, stone);
      best = Math.max(best, h);
    }
  return best;
}
