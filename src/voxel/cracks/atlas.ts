/**
 * The crack atlas: 4 variants x 3 stages of 16 x 16 tiles, drawn in code. Pure (no three.js).
 *
 * Sixteen texels across a voxel face is the 1/16 entity sculpt scale, so a crack is a crisp
 * pixel line. Each stage is drawn on top of the one before it, so a block's cracks only ever
 * grow: stage 1 is a hairline fork, stage 2 a branching web, stage 3 a shattered web whose
 * chips are darkened.
 *
 * Layout (RGBA, row 0 first): variant `v` and stage `s` (1..3) own the tile whose first texel
 * is (v * 16, (s - 1) * 16). RGB is the colour the face is multiplied by; alpha is 255 on a
 * crack texel and 0 elsewhere (the overlay discards on it).
 */
export const CRACK_TILE = 16;
export const CRACK_VARIANTS = 4;
export const CRACK_STAGES = 3;
export const CRACK_ATLAS_WIDTH = CRACK_TILE * CRACK_VARIANTS;
export const CRACK_ATLAS_HEIGHT = CRACK_TILE * CRACK_STAGES;

const NONE = 0, CHIP = 1, LINE = 2;
/** What a crack line multiplies the face by, per stage (deeper as the block fails)... */
const LINE_SHADE: readonly (readonly [number, number, number])[] = [[112, 104, 98], [78, 71, 66], [52, 46, 43]];
/** ...and a chip: a shallow spall, lighter than the line beside it. */
const CHIP_SHADE: readonly [number, number, number] = [150, 141, 133];

/** Small deterministic generator (no `Math.random` in here). */
function lcg(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Point {
  x: number;
  y: number;
  heading: number;
}

/**
 * Walk a one-texel crack from a point; returns the texels it laid, in order. A crack runs
 * nearly straight and kinks now and then: the heading jitters about a bearing that only turns
 * at a kink, so a line never curls back on itself.
 */
function walk(mask: Uint8Array, from: Point, steps: number, wander: number, rnd: () => number): Point[] {
  const laid: Point[] = [];
  let { x, y } = from;
  let bearing = from.heading, untilKink = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < steps; i++) {
    if (--untilKink <= 0) {
      bearing += (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.45);
      untilKink = 2 + Math.floor(rnd() * 4);
    }
    const heading = bearing + (rnd() - 0.5) * wander;
    x += Math.cos(heading);
    y += Math.sin(heading);
    const px = Math.round(x), py = Math.round(y);
    if (px < 0 || py < 0 || px >= CRACK_TILE || py >= CRACK_TILE) break;
    mask[px + py * CRACK_TILE] = LINE;
    laid.push({ x, y, heading: bearing });
  }
  return laid;
}

/** A side branch off a laid line, turned away from it. */
function branch(mask: Uint8Array, line: readonly Point[], at: number, steps: number, rnd: () => number): Point[] {
  if (line.length === 0) return [];
  const p = line[Math.min(line.length - 1, Math.max(0, Math.floor(at * line.length)))];
  const turn = (0.7 + rnd() * 0.6) * (rnd() < 0.5 ? -1 : 1);
  return walk(mask, { x: p.x, y: p.y, heading: p.heading + turn }, steps, 0.32, rnd);
}

/** A spall beside a line: a few texels, never over the line itself. */
function chipAt(mask: Uint8Array, p: Point, rnd: () => number): void {
  const side = p.heading + (rnd() < 0.5 ? 1 : -1) * Math.PI * 0.5;
  const cx = Math.round(p.x + Math.cos(side) * 1.2), cy = Math.round(p.y + Math.sin(side) * 1.2);
  const cells = [[0, 0], [1, 0], [0, 1], rnd() < 0.5 ? [1, 1] : [-1, 0], rnd() < 0.5 ? [0, -1] : [1, -1]];
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n && i < cells.length; i++) {
    const x = cx + cells[i][0], y = cy + cells[i][1];
    if (x < 0 || y < 0 || x >= CRACK_TILE || y >= CRACK_TILE) continue;
    if (mask[x + y * CRACK_TILE] === NONE) mask[x + y * CRACK_TILE] = CHIP;
  }
}

/** The three cumulative masks of one variant (values NONE / CHIP / LINE). */
function drawVariant(variant: number): Uint8Array[] {
  const rnd = lcg(variant * 7919 + 17);
  const mask = new Uint8Array(CRACK_TILE * CRACK_TILE);
  const origin: Point = { x: 5.5 + rnd() * 5, y: 5.5 + rnd() * 5, heading: rnd() * Math.PI * 2 };
  mask[Math.round(origin.x) + Math.round(origin.y) * CRACK_TILE] = LINE;

  // Stage 1: a hairline with one short fork.
  const armA = walk(mask, origin, 5, 0.3, rnd);
  const armB = walk(mask, { ...origin, heading: origin.heading + Math.PI + (rnd() - 0.5) * 0.7 }, 4, 0.3, rnd);
  const fork = branch(mask, armA, 0.5, 3, rnd);
  const stage1 = mask.slice();

  // Stage 2: the arms run on to the edges and branch into a web.
  const lines: Point[][] = [armA, armB, fork];
  const tipA = armA[armA.length - 1] ?? origin, tipB = armB[armB.length - 1] ?? origin;
  lines.push(walk(mask, tipA, 12, 0.34, rnd));
  lines.push(walk(mask, tipB, 12, 0.34, rnd));
  lines.push(walk(mask, { ...origin, heading: origin.heading + Math.PI * 0.5 + (rnd() - 0.5) * 0.6 }, 7, 0.34, rnd));
  lines.push(branch(mask, lines[3], 0.4, 5, rnd));
  lines.push(branch(mask, lines[4], 0.5, 4, rnd));
  const stage2 = mask.slice();

  // Stage 3: cross-links shatter the face, and chips spall off beside the lines.
  lines.push(walk(mask, { ...origin, heading: origin.heading - Math.PI * 0.5 + (rnd() - 0.5) * 0.6 }, 9, 0.36, rnd));
  for (let i = 0; i < 4; i++) {
    const from = lines[(i * 2 + 3) % lines.length];
    lines.push(branch(mask, from.length ? from : armA, 0.25 + rnd() * 0.6, 5 + Math.floor(rnd() * 3), rnd));
  }
  const junctions = lines.filter((l) => l.length > 1).map((l) => l[Math.floor(l.length * (0.3 + rnd() * 0.5))]);
  for (let i = 0; i < 5 && junctions.length > 0; i++) chipAt(mask, junctions[Math.floor(rnd() * junctions.length)], rnd);
  return [stage1, stage2, mask];
}

/** The whole atlas as RGBA bytes, `CRACK_ATLAS_WIDTH` x `CRACK_ATLAS_HEIGHT`. Deterministic. */
export function buildCrackAtlas(): Uint8Array {
  const data = new Uint8Array(CRACK_ATLAS_WIDTH * CRACK_ATLAS_HEIGHT * 4);
  for (let v = 0; v < CRACK_VARIANTS; v++) {
    const stages = drawVariant(v);
    for (let s = 0; s < CRACK_STAGES; s++) {
      for (let y = 0; y < CRACK_TILE; y++)
        for (let x = 0; x < CRACK_TILE; x++) {
          const kind = stages[s][x + y * CRACK_TILE];
          if (kind === NONE) continue;
          const shade = kind === LINE ? LINE_SHADE[s] : CHIP_SHADE;
          const o = (v * CRACK_TILE + x + (s * CRACK_TILE + y) * CRACK_ATLAS_WIDTH) * 4;
          data[o] = shade[0];
          data[o + 1] = shade[1];
          data[o + 2] = shade[2];
          data[o + 3] = 255;
        }
    }
  }
  return data;
}

/** Is the texel (x, y) of a variant's tile part of the crack at `stage` (1..3)? */
export function crackTexel(atlas: Uint8Array, variant: number, stage: number, x: number, y: number): boolean {
  return atlas[(variant * CRACK_TILE + x + ((stage - 1) * CRACK_TILE + y) * CRACK_ATLAS_WIDTH) * 4 + 3] === 255;
}
