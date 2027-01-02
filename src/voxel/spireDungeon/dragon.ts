/** The stone-and-lacquer dragon wound round the outside of the spire, tail on the terrace, head over the crown. Pure. */
import { BlockId as B } from '../blocks';
import type { BlueprintBuilder } from '../prefabs/builder';
import { CarveAir } from '../prefabs/schema';
import { GROUND, HEIGHT, MID, SIZE, towerHalf } from './layout';

interface Sample { u: number; y: number; v: number; r: number; s: number }

const TURNS = 1.75;
const BASE = GROUND + 2.6;
const TOP = 71.5;
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Point at `w` turns (clockwise from the south-west corner) on a rounded square of half-width `a`. */
function roundedSquare(w: number, a: number): { u: number; v: number } {
  const side = Math.floor(w * 4) % 4, f = w * 4 - Math.floor(w * 4), c = 6, span = a - c;
  // Each side: half a corner arc, the straight, half a corner arc; authored for the west side going north.
  const arc = (Math.PI / 4) * c, len = 2 * arc + 2 * span, d = f * len;
  let u: number, v: number;
  if (d < arc) {
    const q = Math.PI / 4 - d / c;
    u = -span - Math.cos(q) * c;
    v = span + Math.sin(q) * c;
  } else if (d > len - arc) {
    const q = (d - (len - arc)) / c;
    u = -span - Math.cos(q) * c;
    v = -span - Math.sin(q) * c;
  } else {
    u = -a;
    v = span - (d - arc);
  }
  for (let i = 0; i < side; i++) [u, v] = [-v, u];
  return { u, v };
}

/** Distance from the axis to the body's spine at height y: hugging each storey, swinging out over the deck. */
const reach = (y: number): number => 21.4 - (y - GROUND) / 13.5 + 2.2 * smooth((y - 58) / 9);

function spine(): Sample[] {
  const out: Sample[] = [];
  const N = 2400;
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = BASE + (TOP - BASE) * (t * 0.94 + 0.06 * smooth((t - 0.9) / 0.1)) + Math.sin(t * Math.PI * 14) * 0.7 * smooth(t * 5);
    const p = roundedSquare(t * TURNS * 0.985, Math.min(reach(y), 21.5));
    const r = 0.7 + 1.55 * smooth(t / 0.22) - 0.2 * smooth((t - 0.85) / 0.15);
    if (i > 0) s += Math.hypot(p.u - out[i - 1].u, y - out[i - 1].y, p.v - out[i - 1].v);
    out.push({ u: p.u, y, v: p.v, r, s });
  }
  return out;
}

export function buildDragon(b: BlueprintBuilder): void {
  const inside = (x: number, y: number, z: number): boolean => x >= 0 && z >= 0 && x < SIZE && z < SIZE && y > GROUND && y < HEIGHT;
  /** Never cut into a room, a doorway or a balcony. */
  const free = (u: number, y: number, v: number): boolean => inside(MID + u, y, MID + v) && Math.max(Math.abs(u), Math.abs(v)) > towerHalf(y) && b.get(MID + u, y, MID + v) !== CarveAir;
  const put = (u: number, y: number, v: number, id: B): void => {
    if (free(u, y, v)) b.set(MID + u, y, MID + v, id);
  };
  const path = spine();

  // ---- body: every cell takes its paint from the nearest point of the spine
  const near = new Map<number, { q: number; p: Sample; dy: number }>();
  for (const p of path) {
    const R = Math.ceil(p.r);
    for (let y = Math.round(p.y) - R; y <= Math.round(p.y) + R; y++)
      for (let v = Math.round(p.v) - R; v <= Math.round(p.v) + R; v++)
        for (let u = Math.round(p.u) - R; u <= Math.round(p.u) + R; u++) {
          const q = Math.hypot(u - p.u, y - p.y, v - p.v) - p.r;
          if (q > 0 || !free(u, y, v)) continue;
          const i = b.grid.index(MID + u, y, MID + v), old = near.get(i);
          if (!old || q < old.q) near.set(i, { q, p, dy: y - p.y });
        }
  }
  for (const [i, { p, dy }] of near) {
    const band = Math.floor(p.s / 1.5) % 3;
    b.grid.cells[i] = dy < -0.95 && p.r > 1.4 ? B.PlasterWarm : band === 0 ? B.Brick : B.Vermilion;
  }
  // ---- gold fins along the back
  let next = 14;
  for (const p of path) {
    if (p.s < next) continue;
    next = p.s + 3;
    const u = Math.round(p.u), v = Math.round(p.v);
    let y = Math.round(p.y);
    while (y < HEIGHT - 1 && near.has(b.grid.index(MID + u, y + 1, MID + v))) y++;
    put(u, y + 1, v, B.GoldTrim);
  }
  // ---- four legs, each gripping the wall or the tiles with three gold claws
  for (const t of [0.3, 0.47, 0.66, 0.84]) {
    const i = Math.round(t * (path.length - 1)), p = path[i], q = path[i + 12];
    const du = Math.sign(Math.round((q.u - p.u) * 3)), dv = Math.sign(Math.round((q.v - p.v) * 3));
    const u = Math.round(p.u), v = Math.round(p.v), y = Math.round(p.y) - 2;
    for (let n = 0; n <= 4; n++) for (const w of [0, 1]) put(u + du * n + w * Math.abs(dv), y - (n > 1 ? 1 : 0), v + dv * n + w * Math.abs(du), B.Vermilion);
    for (const w of [-1, 0, 1, 2]) put(u + du * 5 + w * Math.abs(dv), y - 2 + (w === 0 || w === 1 ? 1 : 0), v + dv * 5 + w * Math.abs(du), B.GoldTrim);
  }
  head(b, path[path.length - 1], put);
}

/** The head looks out south over the way in, jaws open on a spirit pearl. */
function head(b: BlueprintBuilder, neck: Sample, put: (u: number, y: number, v: number, id: B) => void): void {
  const U = 20, Y = 72, V = 15;
  const box = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, id: B) => {
    for (let y = y0; y <= y1; y++) for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) put(U + u, Y + y, V + v, id);
  };
  // Neck arch down to the last of the body.
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = neck.u + (U - neck.u) * t, v = neck.v + (V - neck.v) * t, y = neck.y + (Y + 1 - neck.y) * smooth(t);
    for (let dy = -2; dy <= 2; dy++) for (let dv = -2; dv <= 2; dv++) for (let du = -2; du <= 2; du++) if (Math.hypot(du, dy, dv) <= 2.1) put(Math.round(u) + du, Math.round(y) + dy, Math.round(v) + dv, dy < -1 ? B.PlasterWarm : B.Vermilion);
  }
  box(-2, 0, 0, 2, 3, 3, B.Vermilion); // skull
  box(-1, 4, 0, 1, 4, 2, B.Vermilion); // crest
  box(0, 5, 0, 0, 5, 1, B.GoldTrim);
  box(-2, 1, 4, 2, 2, 4, B.Vermilion); // cheeks
  for (const e of [-2, 2]) {
    box(e, 2, 4, e, 2, 4, B.Lantern); // eyes under heavy brows
    box(e, 3, 3, e, 3, 4, B.GoldTrim);
  }
  box(-1, 1, 5, 1, 2, 8, B.Vermilion); // muzzle
  box(0, 3, 4, 0, 3, 6, B.Vermilion); // bridge
  for (const e of [-1, 1]) box(e, 3, 8, e, 3, 8, B.GoldTrim); // nostrils
  for (const e of [-1, 1]) {
    box(e, 0, 8, e, 0, 8, B.Plaster); // fangs
    box(e, 0, 5, e, 0, 5, B.Plaster);
    box(e, -1, 7, e, -1, 7, B.Plaster);
  }
  box(-1, -2, 1, 1, -1, 4, B.Brick); // jaw hinge and throat
  box(-1, -2, 5, 1, -2, 7, B.Vermilion); // lower jaw
  box(0, -1, 5, 0, -1, 5, B.SpiritLantern); // the pearl on its tongue
  box(0, -3, 6, 0, -3, 7, B.PlasterWarm); // beard
  box(0, -5, 7, 0, -4, 7, B.PlasterWarm);
  for (const e of [-1, 1]) {
    // Horns sweep up and back in one curve; a pale mane streams from behind the cheeks.
    box(e * 2, 4, 1, e * 2, 4, 1, B.GoldTrim);
    box(e * 2, 4, 0, e * 2, 5, 0, B.GoldTrim);
    box(e * 2, 5, -2, e * 2, 5, -1, B.GoldTrim);
    box(e * 2, 6, -3, e * 2, 6, -2, B.GoldTrim);
    box(e * 2, 7, -3, e * 2, 7, -3, B.GoldTrim);
    box(e * 3, 0, 1, e * 3, 2, 1, B.PlasterWarm);
    box(e * 3, 1, 0, e * 3, 3, 0, B.PlasterWarm);
    box(e * 3, 2, -2, e * 3, 3, -1, B.PlasterWarm);
    // Whiskers trail from the muzzle.
    box(e * 2, 1, 7, e * 2, 1, 7, B.GoldTrim);
    box(e * 2, 0, 5, e * 2, 0, 7, B.GoldTrim);
    box(e * 2, -1, 5, e * 2, -1, 5, B.GoldTrim);
  }
}
