/**
 * Block texture tiles: 16 x 16 texels a voxel face, drawn in code. Pure (no three.js, no DOM,
 * no clock, no `Math.random`): every tile comes out of a seeded generator, the way
 * `cracks/atlas.ts` draws cracks, and is the same bytes on every machine.
 *
 * A tile is not a picture of a block. It is four masks that the chunk shader lays over the
 * block's own palette colour:
 *
 *   R  detail luminance. 128 multiplies the colour by 1.0. The mean of every tile is exactly
 *      128, so at the distance where a tile has shrunk to one texel the block is its palette
 *      colour, unchanged.
 *   G  warm / cool shift, mean exactly 128 (grain, moss and rust without touching the palette).
 *   B  emissive mask, mean exactly 128. Only the paper screen draws in it: lattice bars dark,
 *      panes lit. Every other tile is flat 128.
 *   A  255 if the tile draws its own seams (boards, bricks, courses, a lattice), so that the
 *      shader leaves out its generic line along every voxel edge; 0 otherwise.
 *
 * Texel (x, y) of a tile is at u = x / 16, v = y / 16 of the face: on a wall v is up, so row 0
 * is the foot of the voxel; on a floor u is world x and v is world z.
 *
 * A family owns 1 or 4 consecutive layers of the 128-layer array (`TILE_LAYERS`); which layer
 * a face shows, and how it varies from cell to cell, is `blockTiles.ts`'s business.
 */
export const TILE_SIZE = 16;
export const TILE_TEXELS = TILE_SIZE * TILE_SIZE;
export const TILE_BYTES = TILE_TEXELS * 4;
/** Seven bits of layer index ride in the mesher's packed attribute. */
export const TILE_LAYERS = 128;
/** The byte that means "multiply by 1.0" (R), "no shift" (G) and "emit as before" (B). */
export const TILE_NEUTRAL = 128;
/**
 * What a full-scale G does to a colour: the three channels are multiplied by
 * `1 + (G - 128) / 128 * WARM_COOL`. Warm is towards straw and rust, cool towards slate and moss.
 * The chunk shader and the gallery both read it from here.
 */
export const WARM_COOL: readonly [number, number, number] = [0.42, 0.08, -0.5];

const N = TILE_SIZE;

/** Small deterministic generator (no `Math.random` in here). */
function lcg(seed: number): () => number {
  let s = (Math.imul(seed | 0, 2654435761) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** What a draw routine paints on: offsets from neutral, in bytes, before contrast and centring. */
class Canvas {
  readonly lum = new Float32Array(TILE_TEXELS);
  readonly warm = new Float32Array(TILE_TEXELS);
  readonly emis = new Float32Array(TILE_TEXELS);
  ownSeams = false;
  readonly rnd: () => number;

  constructor(seed: number) {
    this.rnd = lcg(seed);
  }

  /** Index of a texel, wrapping both ways (a tile repeats). */
  at(x: number, y: number): number {
    return (((x % N) + N) % N) + (((y % N) + N) % N) * N;
  }
  add(x: number, y: number, l: number, w = 0): void {
    const i = this.at(x, y);
    this.lum[i] += l;
    this.warm[i] += w;
  }
  set(x: number, y: number, l: number, w?: number): void {
    const i = this.at(x, y);
    this.lum[i] = l;
    if (w !== undefined) this.warm[i] = w;
  }
  /** A filled rectangle, x0..x1 and y0..y1 inclusive. */
  rect(x0: number, y0: number, x1: number, y1: number, l: number, w = 0): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.add(x, y, l, w);
  }
  /** Independent speckle on every texel. */
  speckle(l: number, w = 0): void {
    for (let i = 0; i < TILE_TEXELS; i++) {
      this.lum[i] += (this.rnd() - 0.5) * 2 * l;
      if (w) this.warm[i] += (this.rnd() - 0.5) * 2 * w;
    }
  }
  /**
   * Soft mottling that wraps: a `cells` x `cells` lattice of random values, smoothly blended.
   * Returns the field (-1..1) so a routine can also read it (moss, drifts).
   */
  mottle(cells: number, l: number, w = 0): Float32Array {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = this.rnd() * 2 - 1;
    const f = new Float32Array(TILE_TEXELS);
    const s = cells / N;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const fx = (x + 0.5) * s, fy = (y + 0.5) * s;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        let tx = fx - x0, ty = fy - y0;
        tx = tx * tx * (3 - 2 * tx);
        ty = ty * ty * (3 - 2 * ty);
        const a = g[(x0 % cells) + (y0 % cells) * cells], b = g[((x0 + 1) % cells) + (y0 % cells) * cells];
        const c = g[(x0 % cells) + ((y0 + 1) % cells) * cells], d = g[((x0 + 1) % cells) + ((y0 + 1) % cells) * cells];
        const v = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
        f[x + y * N] = v;
        this.lum[x + y * N] += v * l;
        this.warm[x + y * N] += v * w;
      }
    return f;
  }
  /**
   * Stones that wrap: `count` seeds, each texel owned by the nearest. Returns the owner of each
   * texel and how far inside its stone the texel is (0 on a joint, larger towards the middle).
   */
  stones(count: number): { owner: Int32Array; depth: Float32Array } {
    const sx: number[] = [], sy: number[] = [];
    // Seeds on a jittered grid, so no two stones start on top of each other.
    const side = Math.ceil(Math.sqrt(count));
    for (let i = 0; i < count; i++) {
      sx.push(((i % side) + 0.2 + this.rnd() * 0.6) * (N / side));
      sy.push((Math.floor(i / side) + 0.2 + this.rnd() * 0.6) * (N / Math.ceil(count / side)));
    }
    const owner = new Int32Array(TILE_TEXELS), depth = new Float32Array(TILE_TEXELS);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let best = 1e9, second = 1e9, who = 0;
        for (let i = 0; i < count; i++) {
          let dx = Math.abs(x + 0.5 - sx[i]), dy = Math.abs(y + 0.5 - sy[i]);
          if (dx > N / 2) dx = N - dx;
          if (dy > N / 2) dy = N - dy;
          const d = Math.hypot(dx, dy);
          if (d < best) { second = best; best = d; who = i; } else if (d < second) second = d;
        }
        owner[x + y * N] = who;
        depth[x + y * N] = (second - best) * 0.5;
      }
    return { owner, depth };
  }
}

// ---------------------------------------------------------------------------- the families

type Draw = (c: Canvas, variant: number) => void;

/** Boards four texels tall running along u: a seam under each, butt joints and their nails. */
const plank: Draw = (c) => {
  c.ownSeams = true;
  for (let b = 0; b < 4; b++) {
    const y0 = b * 4, shade = (c.rnd() - 0.5) * 12, tone = (c.rnd() - 0.5) * 22;
    // Long grain: streaks that run the whole board and drift slowly.
    for (let r = 1; r < 4; r++) {
      let g = (c.rnd() - 0.5) * 8;
      for (let x = 0; x < N; x++) {
        if (c.rnd() < 0.28) g = (c.rnd() - 0.5) * 10;
        c.add(x, y0 + r, shade + g, tone + g * 0.6);
      }
    }
    c.rect(0, y0, N - 1, y0, -30, -6); // the seam under the board
    c.rect(0, y0 + 3, N - 1, y0 + 3, 5); // its upper edge catches the light
    // A butt joint on about half the boards, with a nail either side (a texel clear of the
    // joint: touching it, the three read as a cross).
    if (c.rnd() < 0.55) {
      const jx = 2 + Math.floor(c.rnd() * 12);
      c.rect(jx, y0 + 1, jx, y0 + 3, -22, -4);
      c.add(jx - 2, y0 + 2, -18);
      c.add(jx + 2, y0 + 2, -18);
    }
  }
};

/** One crate to a voxel: a frame, slats inside it and a brace that differs per variant. */
const crate: Draw = (c, variant) => {
  c.ownSeams = true;
  // Slats behind the frame, four texels wide, running up.
  for (let s = 0; s < 4; s++) {
    const shade = (c.rnd() - 0.5) * 10, tone = (c.rnd() - 0.5) * 16;
    for (let x = s * 4; x < s * 4 + 4; x++)
      for (let y = 0; y < N; y++) c.add(x, y, shade + (c.rnd() - 0.5) * 6 + (x % 4 === 0 ? -16 : 0), tone);
  }
  const frame = (x: number, y: number) => c.set(x, y, 10 + (c.rnd() - 0.5) * 6, 6);
  for (let i = 0; i < N; i++) for (const k of [1, 2, 13, 14]) { frame(i, k); frame(k, i); }
  if (variant === 0) for (let i = 3; i < 13; i++) { frame(i, i); frame(i + 1 > 12 ? i : i + 1, i); }
  else if (variant === 1) for (let i = 3; i < 13; i++) { frame(15 - i, i); frame(15 - i - 1 < 3 ? 15 - i : 15 - i - 1, i); }
  else if (variant === 2) for (let i = 3; i < 13; i++) { frame(i, 7); frame(i, 8); }
  else for (let i = 3; i < 13; i++) { frame(7, i); frame(8, i); }
  // The crate's own outline, the shadow the frame throws on the slats, and a nail in each corner.
  for (let i = 0; i < N; i++) for (const k of [0, 15]) { c.set(i, k, -32, -6); c.set(k, i, -32, -6); }
  for (let i = 3; i < 13; i++) { c.add(i, 12, -9); c.add(3, i, -6); }
  for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) c.set(x, y, -26);
};

/** Hewn dark timber: short adze marks, mostly along the grain, that suit a post and a beam alike. */
const timber: Draw = (c) => {
  c.speckle(3, 4);
  c.mottle(4, 4, 6);
  for (let i = 0; i < 16; i++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N), len = 2 + Math.floor(c.rnd() * 3);
    const up = c.rnd() < 0.62, l = c.rnd() < 0.6 ? -13 : 9;
    for (let k = 0; k < len; k++) c.add(up ? x : x + k, up ? y + k : y, l, l * 0.4);
  }
};

/** A pale drill post: upright grain, bound twice with rope. */
const post: Draw = (c) => {
  c.ownSeams = true;
  for (let x = 0; x < N; x++) {
    let g = (c.rnd() - 0.5) * 12;
    for (let y = 0; y < N; y++) {
      if (c.rnd() < 0.2) g = (c.rnd() - 0.5) * 12;
      c.add(x, y, g, g * 0.5);
    }
  }
  // Rope: two turns, each a light strand over a dark one, twisted one texel at a time.
  for (const y0 of [3, 10]) {
    for (let x = 0; x < N; x++) {
      c.set(x, y0 + 2, -24, -8);
      c.set(x, y0 + 1, (x + y0) % 2 ? 16 : 2, 12);
      c.set(x, y0, (x + y0) % 2 ? -2 : 12, 10);
      c.add(x, y0 - 1, -12);
    }
  }
};

/** Pine bark: three deep furrows that wander between fixed feet, so one voxel runs into the next. */
const bark: Draw = (c) => {
  c.ownSeams = true;
  c.speckle(5, 5);
  for (let x = 0; x < N; x++) {
    const ridge = (c.rnd() - 0.5) * 10;
    for (let y = 0; y < N; y++) c.add(x, y, ridge);
  }
  for (const home of [2, 7, 12]) {
    let x = home;
    for (let y = 0; y < N; y++) {
      // Out and back: every furrow leaves a voxel where it came in.
      if (y > 1 && y < 13 && c.rnd() < 0.35) x = home + Math.floor(c.rnd() * 3) - 1;
      if (y >= 14) x = home;
      c.set(x, y, -34, -10);
      c.add(x + 1, y, 9, 6);
      // A plate edge now and then: a short crack across the ridge.
      if (c.rnd() < 0.16) { c.add(x + 2, y, -16); c.add(x + 3, y, -10); }
    }
  }
};

/** A stand of canes, four to a voxel, each round and ringed at its own height. */
const bamboo: Draw = (c) => {
  c.ownSeams = true;
  const round = [-26, 4, 14, -4];
  for (let k = 0; k < 4; k++) {
    const tone = (c.rnd() - 0.5) * 20, node = 2 + Math.floor(c.rnd() * 12);
    for (let y = 0; y < N; y++)
      for (let i = 0; i < 4; i++) {
        let l = round[i] + (c.rnd() - 0.5) * 4;
        if (y === node) l -= 22;
        else if (y === node + 1) l += 10;
        c.add(k * 4 + i, y, l, tone);
      }
  }
};

/** The sawn end of a trunk or post: rings about the heart, a check or two across them. */
const endGrain: Draw = (c) => {
  c.ownSeams = true;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x - 7.5 + 0.8, y - 7.5 - 0.5);
      const ring = Math.floor(r / 1.7) % 2 ? -12 : 8;
      c.add(x, y, r > 8.2 ? -26 : ring + (c.rnd() - 0.5) * 5, r > 8.2 ? -8 : ring * 0.5);
    }
  for (let k = 1; k < 6; k++) c.add(7 + k, 8 + Math.floor(k / 3), -18);
  c.set(7, 8, -24, -6);
};

/** Cut canes seen from above: four rings, each hollow. */
const bambooTop: Draw = (c) => {
  c.ownSeams = true;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = Math.hypot((x % 8) - 3.5, (y % 8) - 3.5);
      c.add(x, y, r < 1.3 ? -36 : r < 3.4 ? 12 + (c.rnd() - 0.5) * 6 : -24, r < 3.4 ? 8 : -6);
    }
};

/** Rock in irregular blocks: a few faces, each its own shade, with a dark joint between them. */
const masonry = (count: number, joint: number, grit: number): Draw => (c) => {
  const { owner, depth } = c.stones(count);
  const shade: number[] = [], tone: number[] = [];
  for (let i = 0; i < count; i++) { shade.push((c.rnd() - 0.5) * 22); tone.push((c.rnd() - 0.5) * 18); }
  for (let i = 0; i < TILE_TEXELS; i++) {
    const edge = depth[i] < 0.5;
    c.lum[i] += edge ? joint : shade[owner[i]] + Math.min(depth[i], 2) * 2.5;
    c.warm[i] += edge ? -8 : tone[owner[i]];
  }
  c.speckle(grit, grit * 0.6);
};

/** Rounded cobbles with dark gaps; `moss` grows a cool, dark drift over them and into the gaps. */
const cobble = (moss: boolean): Draw => (c) => {
  c.ownSeams = true;
  const count = 9;
  const { owner, depth } = c.stones(count);
  const shade: number[] = [], tone: number[] = [];
  for (let i = 0; i < count; i++) { shade.push((c.rnd() - 0.5) * 20); tone.push((c.rnd() - 0.5) * 20); }
  for (let i = 0; i < TILE_TEXELS; i++) {
    const d = depth[i];
    c.lum[i] += d < 0.55 ? -40 : shade[owner[i]] + Math.min(d, 2.2) * 8 - 6;
    c.warm[i] += d < 0.55 ? -10 : tone[owner[i]];
  }
  c.speckle(4);
  if (moss) {
    const drift = c.mottle(3, 0);
    for (let i = 0; i < TILE_TEXELS; i++) {
      const m = Math.max(0, drift[i] + 0.15) * (depth[i] < 0.9 ? 1.6 : 1);
      c.lum[i] -= m * 20;
      c.warm[i] -= m * 34;
    }
  }
};

/** Kiln brick, 8 x 4 texels, laid in running bond inside the tile; every brick its own firing. */
const brick: Draw = (c) => {
  c.ownSeams = true;
  for (let course = 0; course < 4; course++) {
    const y0 = course * 4, off = course % 2 ? 4 : 0;
    for (let b = 0; b < 2; b++) {
      const x0 = off + b * 8, shade = (c.rnd() - 0.5) * 30, tone = (c.rnd() - 0.5) * 44;
      for (let y = y0 + 1; y < y0 + 4; y++)
        for (let x = x0 + 1; x < x0 + 8; x++) c.add(x, y, shade + (c.rnd() - 0.5) * 9 + (y === y0 + 3 ? 6 : 0), tone);
      for (let y = y0 + 1; y < y0 + 4; y++) c.add(x0, y, -36, -26); // the upright joint
      if (c.rnd() < 0.35) c.add(x0 + 2 + Math.floor(c.rnd() * 5), y0 + 1 + Math.floor(c.rnd() * 3), -20); // a chip
    }
    c.rect(0, y0, N - 1, y0, -36, -26); // the bed joint
  }
};

/**
 * Dressed ashlar in two courses: a long block below, a short and a long one above. The upright
 * joints (0 below; 5 and 11 above) sit evenly either side of the half-tile shift that the
 * running-bond mode gives every other row of voxels, so no two ever stack.
 * `veined` threads the pale stone of a warded wall with jade.
 */
const ashlar = (veined: boolean): Draw => (c) => {
  c.ownSeams = true;
  const block = (x0: number, x1: number, y0: number) => {
    const shade = (c.rnd() - 0.5) * 16, tone = (c.rnd() - 0.5) * 14;
    for (let y = y0 + 1; y < y0 + 8; y++)
      for (let x = x0 + 1; x <= x1; x++) {
        // A drafted margin round a pecked face: chiselled edges, light above and dark below.
        const margin = x === x0 + 1 || x === x1 || y === y0 + 1 || y === y0 + 7;
        let l = shade + (margin ? 0 : (c.rnd() - 0.5) * 8 + (c.rnd() < 0.14 ? -14 : 0));
        if (y === y0 + 7) l += 11;
        if (y === y0 + 1) l -= 9;
        if (x === x0 + 1) l += 5;
        c.add(x, y, l, tone);
      }
    for (let y = y0 + 1; y < y0 + 8; y++) c.add(x0, y, -40, -10);
  };
  block(0, 15, 0);
  block(5, 10, 8);
  block(11, 20, 8);
  c.rect(0, 0, N - 1, 0, -40, -10);
  c.rect(0, 8, N - 1, 8, -40, -10);
  if (veined) {
    // Two hair veins that climb across the courses and leave the tile where they entered it.
    for (const [x0, step] of [[3, 1], [12, -1]] as const) {
      let x = x0;
      for (let y = 0; y < N; y++) {
        if (y % 8 !== 0) c.add(x, y, 12, -64);
        if (y < 6 ? c.rnd() < 0.5 : y > 9 && x !== x0) x += y < 6 ? step : -step;
      }
    }
  }
};

/** Roof tiles: a half-round rib every four texels, each course lapping the one below with a shadow. */
const roofTile: Draw = (c) => {
  c.ownSeams = true;
  const rib = [-22, 6, 15, 1];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const lap = y % 8;
      c.add(x, y, rib[x % 4] + (lap === 7 ? -24 : lap === 6 ? 8 : lap === 0 ? 4 : 0) + (c.rnd() - 0.5) * 6, (c.rnd() - 0.5) * 10);
    }
  // A few tiles weathered lighter or darker than their neighbours.
  for (let k = 0; k < 5; k++) {
    const tx = Math.floor(c.rnd() * 4) * 4, ty = Math.floor(c.rnd() * 2) * 8, l = (c.rnd() - 0.5) * 16;
    c.rect(tx + 1, ty, tx + 3, ty + 6, l, l);
  }
};

/** Ridge caps: fat half-rounds along the ridge, butted every eight texels. */
const roofRidge: Draw = (c) => {
  c.ownSeams = true;
  const round = [-26, -8, 6, 14, 16, 10, -2, -18];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const band = Math.floor(y / 8), along = (x + band * 4) % 8;
      c.add(x, y, round[y % 8] + (along === 0 ? -22 : along === 1 ? 6 : 0) + (c.rnd() - 0.5) * 5);
    }
};

/**
 * A paper screen: one framed panel to a voxel, its lattice a bar every five texels (panes of
 * four), the frame doubled where two panels meet. The emissive mask is what makes it a window
 * at night: the bars stay dark against the lit panes.
 */
const paper: Draw = (c) => {
  c.ownSeams = true;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const bar = x % 5 === 0 || y % 5 === 0;
      const i = x + y * N;
      if (bar) {
        c.lum[i] = -52 + (c.rnd() - 0.5) * 6;
        c.warm[i] = 26;
        c.emis[i] = -100;
      } else {
        // Paper: a little fibre, and the shadow of the bar above and beside each pane.
        c.lum[i] = (c.rnd() - 0.5) * 5 + (y % 5 === 4 ? -6 : 0) + (x % 5 === 1 ? -3 : 0);
        c.warm[i] = -4 + (c.rnd() - 0.5) * 6;
        c.emis[i] = y % 5 === 4 || x % 5 === 1 ? -6 : 4;
      }
    }
};

/** Plaster: trowel mottling and, when `course`, the soft stucco line at the foot of each voxel. */
const plaster = (course: boolean): Draw => (c) => {
  c.ownSeams = course;
  c.mottle(3, 5, 6);
  c.mottle(5, 3, 3);
  c.speckle(1.6);
  // A few trowel drags: short, faint, a little off level.
  for (let k = 0; k < 4; k++) {
    const x = Math.floor(c.rnd() * N), y = 3 + Math.floor(c.rnd() * 11), len = 3 + Math.floor(c.rnd() * 4), l = c.rnd() < 0.5 ? -5 : 4;
    for (let i = 0; i < len; i++) c.add(x + i, y + (i > len / 2 ? 1 : 0), l);
  }
  if (course) {
    c.rect(0, 0, N - 1, 0, -15, -4);
    c.rect(0, 1, N - 1, 1, -6);
    c.rect(0, 15, N - 1, 15, 3);
  }
};

/** Square pavers, four to a voxel, scored corner to corner so four of them make a diamond. */
const paver: Draw = (c) => {
  c.ownSeams = true;
  for (let py = 0; py < 2; py++)
    for (let px = 0; px < 2; px++) {
      const shade = (c.rnd() - 0.5) * 16, tone = (c.rnd() - 0.5) * 16, rising = (px + py) % 2 === 0;
      for (let y = 1; y < 8; y++)
        for (let x = 1; x < 8; x++) {
          const on = rising ? x === y : x === 8 - y;
          c.add(px * 8 + x, py * 8 + y, shade + (on ? -11 : 0) + (c.rnd() - 0.5) * 6 + (y === 7 ? 5 : 0), tone);
        }
      for (let i = 0; i < 8; i++) { c.add(px * 8 + i, py * 8, -32, -8); c.add(px * 8, py * 8 + i, i ? -32 : 0, i ? -8 : 0); }
      // A chipped corner or a pit on some.
      if (c.rnd() < 0.5) c.add(px * 8 + 1 + Math.floor(c.rnd() * 7), py * 8 + 1 + Math.floor(c.rnd() * 7), -22);
    }
};

/** Turf from above: blade flecks, light and dark, over soft drifts of yellower and bluer green. */
const grass: Draw = (c) => {
  c.mottle(3, 6, 16);
  c.speckle(4, 6);
  for (let k = 0; k < 26; k++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N), l = c.rnd() < 0.55 ? 17 : -15, w = (c.rnd() - 0.5) * 30;
    c.add(x, y, l, w);
    c.add(x, y + 1, l * 0.7, w);
    if (c.rnd() < 0.3) c.add(x, y + 2, l * 0.4, w);
  }
};

/** Soil: crumbs and the odd pale pebble. */
const soil: Draw = (c) => {
  c.mottle(4, 5, 8);
  c.speckle(7, 6);
  for (let k = 0; k < 7; k++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N);
    c.add(x, y, 16, -8);
    c.add(x + 1, y, 10, -8);
    c.add(x, y - 1, -10);
    c.add(x + 1, y - 1, -10);
  }
};

/** The cut bank under turf: soil, with a ragged dark fringe of roots hanging from the top edge. */
const turfBank: Draw = (c) => {
  soil(c, 0);
  for (let x = 0; x < N; x++) {
    const deep = 1 + Math.floor(c.rnd() * 3);
    for (let k = 0; k < deep; k++) c.add(x, 15 - k, -22 + k * 5, -14);
    if (c.rnd() < 0.22) c.add(x, 15 - deep - 1, -12, -8);
  }
};

/** Ploughed ground: a furrow every four texels, running along x as the crops are planted. */
const furrows: Draw = (c) => {
  const row = [-20, 4, 12, 4];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) c.add(x, y, row[y % 4] + (c.rnd() - 0.5) * 9, (c.rnd() - 0.5) * 8);
};

/** Wind ripples (`waves` of them to a voxel); `grit` scatters scree on top. */
const ripples = (waves: number, swell: number, grit: number): Draw => (c) => {
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const phase = ((y + 1.4 * Math.sin((x / N) * Math.PI * 2)) / N) * waves * Math.PI * 2;
      c.add(x, y, Math.sin(phase) * swell, Math.sin(phase) * swell * 0.5);
    }
  c.speckle(3, 3);
  for (let k = 0; k < grit; k++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N), l = c.rnd() < 0.5 ? 15 : -14;
    c.add(x, y, l, -l * 0.4);
    if (c.rnd() < 0.5) c.add(x + 1, y, l * 0.7);
  }
};

/** Sandstone strata: level bands one to three texels deep, parted by thin dark bedding lines. */
const strata = (depth: number): Draw => (c) => {
  let y = 0;
  while (y < N) {
    const h = Math.min(N - y, 1 + Math.floor(c.rnd() * 3)), shade = (c.rnd() - 0.5) * depth, tone = (c.rnd() - 0.5) * depth * 1.2;
    for (let k = 0; k < h; k++) for (let x = 0; x < N; x++) c.add(x, y + k, shade + (c.rnd() - 0.5) * 6, tone);
    // The bedding line under a band breaks here and there.
    if (c.rnd() < 0.7) for (let x = 0; x < N; x++) if (c.rnd() < 0.8) c.add(x, y, -depth * 0.6, -6);
    y += h;
  }
  // A weathered pocket or two.
  for (let k = 0; k < 3; k++) {
    const x = Math.floor(c.rnd() * N), yy = Math.floor(c.rnd() * N);
    c.add(x, yy, -14);
    c.add(x + 1, yy, -10);
  }
};

/** Bare rock underfoot: grain, and a couple of cracks that stop short of the edge. */
const rockTop: Draw = (c) => {
  c.mottle(3, 7, 8);
  c.speckle(6, 5);
  for (let k = 0; k < 2; k++) {
    let x = 3 + Math.floor(c.rnd() * 10), y = 3 + Math.floor(c.rnd() * 6);
    for (let i = 0; i < 4 + k * 2; i++) {
      c.add(x, y, -15, -6);
      x += c.rnd() < 0.5 ? 1 : c.rnd() < 0.5 ? -1 : 0;
      y += 1;
    }
  }
};

/** Foliage: leaf shapes, light, over the dark between them. `shape` picks the leaf. */
const leaves = (shape: 'blade' | 'needle' | 'petal'): Draw => (c) => {
  for (let i = 0; i < TILE_TEXELS; i++) { c.lum[i] = -13 + (c.rnd() - 0.5) * 8; c.warm[i] = -8; }
  const count = shape === 'petal' ? 15 : shape === 'needle' ? 24 : 15;
  for (let k = 0; k < count; k++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N), l = 18 + c.rnd() * 14, w = (c.rnd() - 0.3) * 34;
    if (shape === 'blade') {
      // A lance leaf: three or four texels on a slant.
      const dx = c.rnd() < 0.5 ? 1 : -1;
      for (let i = 0; i < 4; i++) c.set(x + dx * Math.floor(i / 2), y - i, l - i * 3, w);
      c.set(x + dx, y, l * 0.5, w);
    } else if (shape === 'needle') {
      // A spray of needles: a short stroke, any way round.
      const dx = Math.floor(c.rnd() * 3) - 1, dy = dx === 0 ? 1 : c.rnd() < 0.5 ? 1 : 0;
      for (let i = 0; i < 3; i++) c.set(x + dx * i, y + dy * i, l - i * 4, w);
    } else {
      // A blossom: a two-by-two of petals with a darker heart beside it.
      c.set(x, y, l, w); c.set(x + 1, y, l * 0.8, w); c.set(x, y + 1, l * 0.8, w); c.set(x + 1, y + 1, l * 0.55, w);
      if (c.rnd() < 0.4) c.set(x + 2, y + 1, -20, 18);
    }
  }
};

/** Thatch: straw hanging in strands, tied down by a cord twice in a voxel. */
const thatch: Draw = (c) => {
  for (let x = 0; x < N; x++) {
    let l = (c.rnd() - 0.5) * 26, w = (c.rnd() - 0.5) * 20;
    for (let y = N - 1; y >= 0; y--) {
      if (c.rnd() < 0.16) { l = (c.rnd() - 0.5) * 26; w = (c.rnd() - 0.5) * 20; c.add(x, y, -14); }
      c.add(x, y, l, w);
    }
  }
  for (const y of [4, 12]) for (let x = 0; x < N; x++) { c.add(x, y, -16, -8); c.add(x, y + 1, 6); }
};

/** Lacquer: a broad soft sheen that rolls across the face, and one bright hair line in it. */
const lacquer: Draw = (c) => {
  c.ownSeams = true;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const s = Math.sin(((x + 0.5) / N) * Math.PI * 2);
      c.add(x, y, s * 6 + (x === 4 ? 8 : 0) + (c.rnd() - 0.5) * 3, s * 6);
    }
};

/** Beaten gold: a quilt of small dimples, each with a glint on its shoulder. */
const beaten: Draw = (c) => {
  c.ownSeams = true;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = x % 4, dy = (y + (Math.floor(x / 4) % 2) * 2) % 4;
      const l = dx === 1 && dy === 2 ? 24 : dx === 2 && dy === 1 ? -16 : dx === 0 || dy === 0 ? -7 : 5;
      c.add(x, y, l + (c.rnd() - 0.5) * 5, l * 0.5);
    }
};

/** Wrought iron: one plate to a voxel, its edge rolled, a rivet in each corner, hammer marks between. */
const ironPlate: Draw = (c) => {
  c.ownSeams = true;
  c.mottle(4, 7, 6);
  c.speckle(3);
  for (let i = 0; i < N; i++) for (const k of [0, 15]) { c.set(i, k, -26); c.set(k, i, -26); }
  for (let i = 1; i < 15; i++) { c.add(i, 14, 9); c.add(1, i, 6); c.add(i, 1, -7); }
  for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) { c.set(x, y, 26); c.set(x + 1, y, 6); c.set(x, y - 1, -22); c.set(x + 1, y - 1, -22); }
};

/** Ore: the country rock, with rusty knots of metal bedded in it. */
const ore: Draw = (c) => {
  masonry(5, -18, 5)(c, 0);
  for (let k = 0; k < 7; k++) {
    const x = Math.floor(c.rnd() * N), y = Math.floor(c.rnd() * N);
    c.set(x, y, 30, 70); c.set(x + 1, y, 18, 60); c.set(x, y + 1, 14, 50);
    if (c.rnd() < 0.5) c.set(x + 1, y + 1, 26, 64);
    c.add(x, y - 1, -16); c.add(x + 1, y - 1, -12);
  }
};

/** Bedrock: coarse two-texel blocks of dark and darker. */
const bedrock: Draw = (c) => {
  for (let y = 0; y < N; y += 2)
    for (let x = 0; x < N; x += 2) {
      const l = (c.rnd() - 0.5) * 28, w = (c.rnd() - 0.5) * 12;
      c.rect(x, y, x + 1, y + 1, l, w);
    }
  c.speckle(4);
};

// ---------------------------------------------------------------------------- the layer table

export interface TileFamily {
  /** First layer of the family in the array. */
  readonly layer: number;
  /** How many consecutive layers it owns: 1, or 4 for a family picked per cell by hash. */
  readonly variants: 1 | 4;
}

interface FamilySpec {
  variants: 1 | 4;
  draw: Draw;
  /**
   * Multiplier on what the routine painted in R: the knob B3 turns when a surface reads noisy or
   * flat. Turned down after the Gate B sheets for the surfaces that were busy at 12 voxels
   * (cobble and pavers over a whole plaza, roof laps, lattice bars by day, needle and leaf sprays).
   */
  contrast: number;
}

/**
 * Every family, in layer order. Layer 0 is `flat` (no detail): glowing blocks, crops, water and
 * the Barrier show it, and so does every layer nothing owns.
 */
const SPECS = {
  flat: { variants: 1, draw: () => {}, contrast: 1 },
  plank: { variants: 4, draw: plank, contrast: 1 },
  crate: { variants: 4, draw: crate, contrast: 1 },
  timber: { variants: 4, draw: timber, contrast: 1 },
  post: { variants: 4, draw: post, contrast: 1 },
  bark: { variants: 4, draw: bark, contrast: 1 },
  bamboo: { variants: 4, draw: bamboo, contrast: 1 },
  endGrain: { variants: 1, draw: endGrain, contrast: 1 },
  bambooTop: { variants: 1, draw: bambooTop, contrast: 1 },
  stone: { variants: 4, draw: masonry(5, -26, 4), contrast: 1 },
  caveStone: { variants: 4, draw: masonry(4, -30, 7), contrast: 1 },
  cobble: { variants: 4, draw: cobble(false), contrast: 0.7 },
  cobbleMossy: { variants: 4, draw: cobble(true), contrast: 0.7 },
  brick: { variants: 1, draw: brick, contrast: 1 },
  ashlar: { variants: 1, draw: ashlar(false), contrast: 1 },
  ashlarWarded: { variants: 1, draw: ashlar(true), contrast: 1 },
  roofTile: { variants: 1, draw: roofTile, contrast: 0.8 },
  roofRidge: { variants: 1, draw: roofRidge, contrast: 1 },
  paper: { variants: 1, draw: paper, contrast: 0.75 },
  plaster: { variants: 4, draw: plaster(true), contrast: 1 },
  plasterPlain: { variants: 1, draw: plaster(false), contrast: 1 },
  paver: { variants: 4, draw: paver, contrast: 0.7 },
  grass: { variants: 1, draw: grass, contrast: 1 },
  turfBank: { variants: 4, draw: turfBank, contrast: 1 },
  soil: { variants: 1, draw: soil, contrast: 1 },
  furrows: { variants: 1, draw: furrows, contrast: 1 },
  sand: { variants: 1, draw: ripples(3, 7, 0), contrast: 1 },
  scree: { variants: 1, draw: ripples(2, 4, 12), contrast: 1 },
  strata: { variants: 1, draw: strata(26), contrast: 1 },
  strataDark: { variants: 1, draw: strata(34), contrast: 1 },
  rockTop: { variants: 1, draw: rockTop, contrast: 1 },
  bambooLeaves: { variants: 1, draw: leaves('blade'), contrast: 0.8 },
  pineNeedles: { variants: 1, draw: leaves('needle'), contrast: 0.75 },
  blossom: { variants: 1, draw: leaves('petal'), contrast: 1 },
  thatch: { variants: 1, draw: thatch, contrast: 1 },
  lacquer: { variants: 1, draw: lacquer, contrast: 1 },
  beaten: { variants: 1, draw: beaten, contrast: 1 },
  ironPlate: { variants: 1, draw: ironPlate, contrast: 1 },
  ore: { variants: 1, draw: ore, contrast: 1 },
  bedrock: { variants: 1, draw: bedrock, contrast: 1 },
} satisfies Record<string, FamilySpec>;

export type TileName = keyof typeof SPECS;

export const TILE_NAMES = Object.keys(SPECS) as TileName[];

/** Where each family sits in the array. */
export const TILES: Readonly<Record<TileName, TileFamily>> = (() => {
  const out = {} as Record<TileName, TileFamily>;
  let layer = 0;
  for (const name of TILE_NAMES) {
    out[name] = { layer, variants: SPECS[name].variants };
    layer += SPECS[name].variants;
  }
  return out;
})();

/** Layers that some family owns; the rest of the 128 are flat. */
export const TILE_LAYERS_USED = TILE_NAMES.reduce((n, name) => n + SPECS[name].variants, 0);

// ---------------------------------------------------------------------------- bytes

/**
 * One channel of a tile as bytes whose mean is exactly `TILE_NEUTRAL`: the offsets are centred,
 * rounded, and the few units the rounding left over are handed out one texel at a time.
 */
function centred(offsets: Float32Array, scale: number, out: Uint8Array, channel: number): void {
  let mean = 0;
  for (let i = 0; i < TILE_TEXELS; i++) mean += offsets[i];
  mean /= TILE_TEXELS;
  const lo = 16, hi = 240;
  let sum = 0;
  for (let i = 0; i < TILE_TEXELS; i++) {
    const v = Math.max(lo, Math.min(hi, Math.round(TILE_NEUTRAL + (offsets[i] - mean) * scale)));
    out[i * 4 + channel] = v;
    sum += v;
  }
  // 97 is coprime to 256: the walk visits every texel before it repeats.
  let owed = TILE_NEUTRAL * TILE_TEXELS - sum;
  for (let k = 0, i = 0; owed !== 0 && k < TILE_TEXELS * 64; k++, i = (i + 97) % TILE_TEXELS) {
    const o = i * 4 + channel, step = owed > 0 ? 1 : -1;
    if (out[o] + step < lo || out[o] + step > hi) continue;
    out[o] += step;
    owed -= step;
  }
}

/** The RGBA bytes of one layer (`TILE_BYTES` of them). A layer no family owns is flat. */
export function drawTile(layer: number): Uint8Array {
  const out = new Uint8Array(TILE_BYTES);
  let name: TileName = 'flat', variant = 0;
  for (const n of TILE_NAMES) if (layer >= TILES[n].layer && layer < TILES[n].layer + TILES[n].variants) { name = n; variant = layer - TILES[n].layer; }
  const spec: FamilySpec = SPECS[name];
  const canvas = new Canvas(TILES[name].layer * 131 + variant * 7919 + 17);
  spec.draw(canvas, variant);
  centred(canvas.lum, spec.contrast, out, 0);
  centred(canvas.warm, 1, out, 1);
  centred(canvas.emis, 1, out, 2);
  const a = canvas.ownSeams ? 255 : 0;
  for (let i = 0; i < TILE_TEXELS; i++) out[i * 4 + 3] = a;
  return out;
}

/** Which family owns a layer, and which of its variants the layer is; `null` for a spare layer. */
export function tileAt(layer: number): { name: TileName; variant: number } | null {
  for (const n of TILE_NAMES) if (layer >= TILES[n].layer && layer < TILES[n].layer + TILES[n].variants) return { name: n, variant: layer - TILES[n].layer };
  return null;
}
