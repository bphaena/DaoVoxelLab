/**
 * CaveGenerator — the Hollow of the Stone Guardian, carved into the north-east massif.
 * Pure (no three.js / DOM). Deterministic.
 *
 *   mouth (faces south) -> Tunnel A -> Slime Grotto -> Tunnel B (+ ore nook) -> Raider Camp
 *   -> ramp -> Guardian's Hall (chasm + bridge, crystal pillars, dais, skylight shaft)
 *
 * Carving writes `world.data` directly, so run it before anything subscribes to the world.
 * Everything here is ordinary destructible terrain; the region registers it as `wild`
 * prefabs so the player's hammer can put it back.
 */
import { BlockId as B } from './blocks';
import { hash } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

export interface CaveCell {
  x: number;
  y: number;
  z: number;
}

export interface CaveChamber {
  id: 'grotto' | 'camp' | 'hall';
  name: string;
  /** Feet cell at the middle of the floor. */
  center: CaveCell;
  /** Horizontal radii of the chamber. */
  rx: number;
  rz: number;
  /** Clear height above the floor at the centre. */
  height: number;
  /** Standable feet cells for monsters (populated in Step 2). */
  spawns: CaveCell[];
}

export interface CaveManifest {
  /** Feet cell just outside the mouth. */
  mouth: CaveCell;
  /** Feet cell just inside the mouth. */
  entry: CaveCell;
  chambers: CaveChamber[];
  /** Ellipsoids (centre + radii) in which the camera counts as underground. */
  darkVolumes: { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number }[];
  /** Inclusive bounds of everything carved. */
  bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  /** Skylight shaft column (x, z) above the hall. */
  skylight: { x: number; z: number };
}

const FLOOR_A = 9; // feet y of the mouth, Tunnel A and the grotto (level with the town)
const FLOOR_CAMP = 12;
const FLOOR_HALL = 16;

const MOUTH_X = 206;
const GROTTO = { x: 210, z: 52, rx: 10, rz: 8, ry: 7, feet: FLOOR_A };
const CAMP = { x: 234, z: 54, rx: 12, rz: 9, ry: 8, feet: FLOOR_CAMP };
const HALL = { x: 226, z: 22, rx: 17, rz: 14, ry: 14, feet: FLOOR_HALL };

export function generateCave(world: VoxelWorld): CaveManifest {
  const sx = world.sizeX, sxz = world.sizeX * world.sizeZ;
  const data = world.data;
  const bounds = { x0: 999, y0: 999, z0: 999, x1: -1, y1: -1, z1: -1 };
  const idx = (x: number, y: number, z: number): number => x + z * sx + y * sxz;
  const put = (x: number, y: number, z: number, id: B): void => {
    if (x < 1 || z < 1 || y < 2 || x >= world.sizeX - 1 || z >= world.sizeZ - 1 || y >= world.sizeY) return;
    data[idx(x, y, z)] = id;
    if (x < bounds.x0) bounds.x0 = x;
    if (y < bounds.y0) bounds.y0 = y;
    if (z < bounds.z0) bounds.z0 = z;
    if (x > bounds.x1) bounds.x1 = x;
    if (y > bounds.y1) bounds.y1 = y;
    if (z > bounds.z1) bounds.z1 = z;
  };
  const get = (x: number, y: number, z: number): B => world.getBlock(x, y, z);
  const rough = (x: number, y: number, z: number): number => (hash(x * 3 + y * 7, z * 5 - y * 11, 91) - 0.5) * 0.22;

  /** Dome: ellipsoid whose equator sits 2 above the floor; nothing below `feet` is touched. */
  const dome = (c: { x: number; z: number; rx: number; rz: number; ry: number; feet: number }): void => {
    const cy = c.feet + 2;
    for (let y = c.feet; y <= cy + c.ry; y++)
      for (let z = Math.floor(c.z - c.rz - 1); z <= Math.ceil(c.z + c.rz + 1); z++)
        for (let x = Math.floor(c.x - c.rx - 1); x <= Math.ceil(c.x + c.rx + 1); x++) {
          const nx = (x + 0.5 - c.x) / c.rx, nz = (z + 0.5 - c.z) / c.rz;
          const ny = y < cy ? 0 : (y + 0.5 - cy) / c.ry;
          if (nx * nx + ny * ny + nz * nz < 1 + rough(x, y, z)) put(x, y, z, B.Air);
        }
  };

  /** Tunnel between two feet points; the floor steps from `fa` to `fb` along the way. */
  const tunnel = (ax: number, az: number, fa: number, bx: number, bz: number, fb: number, half: number, clear: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.ceil(len * 2);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      const feet = Math.round(fa + (fb - fa) * t);
      for (let z = Math.floor(pz - half); z <= Math.ceil(pz + half); z++)
        for (let x = Math.floor(px - half); x <= Math.ceil(px + half); x++) {
          const d = Math.hypot(x + 0.5 - px, z + 0.5 - pz);
          if (d > half + 0.2) continue;
          // Arched cross-section: full height in the middle, lower at the walls.
          const top = feet + clear - 1 - Math.round(Math.max(0, d - half * 0.45) * 1.1);
          for (let y = feet; y <= top; y++) put(x, y, z, B.Air);
          // Solid floor under the path (fills any gap where a ramp crosses a lower cavity).
          if (get(x, feet - 1, z) === B.Air) put(x, feet - 1, z, B.CaveStone);
        }
    }
  };

  // ---------------------------------------------------------------- chambers + tunnels
  dome(GROTTO);
  dome(CAMP);
  dome(HALL);
  tunnel(MOUTH_X, 79, FLOOR_A, MOUTH_X, 58, FLOOR_A, 2.6, 5); // A: mouth -> grotto
  tunnel(218, 52, FLOOR_A, 225, 54, FLOOR_CAMP, 2.2, 5); // B: grotto -> camp (ramp up 3)
  tunnel(220, 51, FLOOR_A + 1, 221, 46, FLOOR_A + 1, 2.4, 4); // ore nook off Tunnel B
  tunnel(234, 46, FLOOR_CAMP, 231, 37, FLOOR_HALL, 2.2, 5); // C: camp -> hall (ramp up 4)
  tunnel(231, 37, FLOOR_HALL, 229, 34, FLOOR_HALL, 2.4, 5);

  // Skylight shaft above the hall: a sun shaft and a flying-sword way in or out.
  const skyX = HALL.x, skyZ = HALL.z - 2;
  for (let y = HALL.feet + HALL.ry - 2; y < world.sizeY; y++)
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx, dz) < 2.7 + rough(skyX + dx, y, skyZ + dz)) put(skyX + dx, y, skyZ + dz, B.Air);

  // ---------------------------------------------------------------- slime grotto dressing
  // Shallow pool on the west side.
  for (let z = GROTTO.z - 5; z <= GROTTO.z + 5; z++)
    for (let x = GROTTO.x - 9; x <= GROTTO.x - 1; x++) {
      const d = Math.hypot((x - (GROTTO.x - 5)) / 4.2, (z - GROTTO.z) / 4.6) + rough(x, 0, z);
      if (d < 1 && get(x, FLOOR_A, z) === B.Air && get(x, FLOOR_A - 2, z) !== B.Air) put(x, FLOOR_A - 1, z, B.Water);
    }

  // ---------------------------------------------------------------- raider camp dressing
  // Raised ledge along the north side (slingers' perch), with a stair at its west end.
  const LEDGE = 3;
  for (let z = CAMP.z - CAMP.rz; z <= CAMP.z - 4; z++)
    for (let x = CAMP.x - CAMP.rx; x <= CAMP.x + CAMP.rx; x++) {
      if (get(x, FLOOR_CAMP, z) !== B.Air) continue;
      if (x >= 232 && x <= 236) continue; // keep the way to the hall ramp open
      for (let y = FLOOR_CAMP; y < FLOOR_CAMP + LEDGE; y++) put(x, y, z, B.CaveStone);
    }
  for (let i = 0; i < LEDGE; i++)
    for (let z = CAMP.z - 3; z <= CAMP.z - 2; z++) {
      const x = CAMP.x - 9 + i;
      if (get(x, FLOOR_CAMP, z) !== B.Air) continue;
      for (let y = FLOOR_CAMP; y < FLOOR_CAMP + LEDGE - 1 - i; y++) put(x, y, z, B.CaveStone);
    }
  for (let s = 0; s < LEDGE; s++) {
    // steps climbing north onto the ledge at x = 226..227
    for (let x = 226; x <= 227; x++)
      for (let y = FLOOR_CAMP; y <= FLOOR_CAMP + (LEDGE - 1 - s) - 1; y++) if (get(x, y, CAMP.z - 3 + s, ) === B.Air) put(x, y, CAMP.z - 3 + s, B.CaveStone);
  }
  // Campfire + loot crates on the lower floor.
  const fx = CAMP.x + 2, fz = CAMP.z + 3;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) put(fx + dx, FLOOR_CAMP, fz + dz, B.Cobble);
  put(fx, FLOOR_CAMP, fz, B.OvenGlow);
  for (const [cx, cz, h] of [[CAMP.x + 7, CAMP.z + 2, 2], [CAMP.x + 8, CAMP.z + 2, 1], [CAMP.x + 7, CAMP.z + 3, 1], [CAMP.x - 6, CAMP.z + 4, 1], [CAMP.x - 7, CAMP.z + 4, 2]] as const)
    for (let y = 0; y < h; y++) if (get(cx, FLOOR_CAMP + y, cz) === B.Air && get(cx, FLOOR_CAMP - 1, cz) !== B.Air) put(cx, FLOOR_CAMP + y, cz, B.Crate);

  // ---------------------------------------------------------------- guardian's hall dressing
  // Chasm across the southern third with a 3-wide stone bridge and a climb-out stair.
  const CH_Z0 = 31, CH_Z1 = 33, CH_DEPTH = 6;
  for (let z = CH_Z0; z <= CH_Z1; z++)
    for (let x = HALL.x - 13; x <= HALL.x + 13; x++) {
      if (get(x, FLOOR_HALL, z) !== B.Air) continue;
      const bridge = Math.abs(x - 229) <= 1;
      for (let y = FLOOR_HALL - CH_DEPTH; y < FLOOR_HALL; y++) {
        if (bridge && y === FLOOR_HALL - 1) continue;
        // climb-out stair at the west end: one step per column
        const stair = x - (HALL.x - 13);
        if (z === CH_Z1 && stair < CH_DEPTH && y < FLOOR_HALL - CH_DEPTH + (CH_DEPTH - stair)) continue;
        put(x, y, z, B.Air);
      }
    }
  // Four crystal pillars around the arena.
  for (const [dx, dz] of [[-8, -7], [8, -7], [-9, 3], [9, 3]] as const) {
    const px = HALL.x + dx, pz = HALL.z + dz;
    for (let y = FLOOR_HALL; y < FLOOR_HALL + 16; y++) {
      if (get(px, y, pz) !== B.Air && get(px + 1, y, pz + 1) !== B.Air) break;
      for (let ox = 0; ox < 2; ox++)
        for (let oz = 0; oz < 2; oz++) {
          const band = (y - FLOOR_HALL) % 4 === 2;
          put(px + ox, y, pz + oz, band && (ox + oz) % 2 === 0 ? B.SpiritCrystal : B.CaveStone);
        }
    }
  }
  // Dais at the north end where the Guardian sleeps.
  for (let z = HALL.z - 9; z <= HALL.z - 4; z++)
    for (let x = HALL.x - 3; x <= HALL.x + 3; x++) {
      if (get(x, FLOOR_HALL, z) !== B.Air) continue;
      const edge = x === HALL.x - 3 || x === HALL.x + 3 || z === HALL.z - 9 || z === HALL.z - 4;
      put(x, FLOOR_HALL, z, edge ? B.Stone : B.PlazaTile);
    }

  // ---------------------------------------------------------------- spirit crystals
  const cluster = (cx: number, cz: number, feet: number, seed: number): void => {
    // Find the floor near the requested height, then grow a 1-3 tall crystal.
    let y = feet;
    while (y > 2 && get(cx, y - 1, cz) === B.Air) y--;
    if (get(cx, y, cz) !== B.Air || get(cx, y - 1, cz) === B.Water) return;
    const h = 1 + Math.floor(hash(cx, cz, seed) * 3);
    for (let k = 0; k < h; k++) if (get(cx, y + k, cz) === B.Air) put(cx, y + k, cz, B.SpiritCrystal);
    if (hash(cz, cx, seed + 1) < 0.5 && get(cx + 1, y, cz) === B.Air && get(cx + 1, y - 1, cz) !== B.Air) put(cx + 1, y, cz, B.SpiritCrystal);
  };
  const ringClusters = (c: { x: number; z: number; rx: number; rz: number; feet: number }, count: number, seed: number): void => {
    for (let i = 0; i < count; i++) {
      const ang = ((i + hash(i, seed, 93) * 0.7) / count) * Math.PI * 2;
      const rr = 0.72 + hash(seed, i, 94) * 0.2;
      cluster(Math.round(c.x + Math.cos(ang) * c.rx * rr), Math.round(c.z + Math.sin(ang) * c.rz * rr), c.feet + 3, seed + i);
    }
  };
  ringClusters(GROTTO, 9, 110);
  ringClusters(CAMP, 5, 130);
  ringClusters(HALL, 12, 150);
  cluster(221, 46, FLOOR_A + 1, 170);
  cluster(MOUTH_X - 2, 66, FLOOR_A, 171);
  cluster(MOUTH_X + 2, 62, FLOOR_A, 172);
  // Stalactite crystals in the hall ceiling so the dome glitters.
  for (let i = 0; i < 10; i++) {
    const x = Math.round(HALL.x + (hash(i, 7, 95) - 0.5) * HALL.rx * 1.4), z = Math.round(HALL.z + (hash(7, i, 96) - 0.5) * HALL.rz * 1.4);
    let y = FLOOR_HALL + 4;
    while (y < world.sizeY - 2 && get(x, y, z) === B.Air) y++;
    if (y < world.sizeY - 2 && get(x, y, z) === B.CaveStone) for (let k = 1; k <= 1 + (i % 2); k++) if (get(x, y - k, z) === B.Air) put(x, y - k, z, B.SpiritCrystal);
  }

  // ---------------------------------------------------------------- mouth
  // Timber frame where the tunnel meets the open air, plus two spirit braziers outside.
  let mouthZ = 72;
  for (let z = 79; z >= 60; z--) {
    // first row (walking in from the south) where rock covers the tunnel
    if (get(MOUTH_X, FLOOR_A + 5, z) !== B.Air || get(MOUTH_X, FLOOR_A + 6, z) !== B.Air) {
      mouthZ = z;
      break;
    }
  }
  const frameZ = mouthZ + 1;
  for (const dx of [-3, 3]) for (let y = FLOOR_A; y <= FLOOR_A + 4; y++) put(MOUTH_X + dx, y, frameZ, B.WoodDark);
  for (let dx = -4; dx <= 4; dx++) put(MOUTH_X + dx, FLOOR_A + 5, frameZ, Math.abs(dx) <= 1 ? B.Vermilion : B.WoodDark);
  put(MOUTH_X, FLOOR_A + 6, frameZ, B.SpiritCrystal);
  for (const dx of [-5, 5]) {
    const bz = frameZ + 3;
    let y = FLOOR_A + 6;
    while (y > 2 && get(MOUTH_X + dx, y - 1, bz) === B.Air) y--;
    put(MOUTH_X + dx, y, bz, B.Stone);
    put(MOUTH_X + dx, y + 1, bz, B.Stone);
    put(MOUTH_X + dx, y + 2, bz, B.SpiritLantern);
  }

  // ---------------------------------------------------------------- manifest
  const spawnsIn = (c: { x: number; z: number; rx: number; rz: number; feet: number }, count: number, clear: number, seed: number): CaveCell[] => {
    const out: CaveCell[] = [];
    for (let i = 0; i < count * 6 && out.length < count; i++) {
      const ang = hash(i, seed, 97) * Math.PI * 2, rr = 0.15 + hash(seed, i, 98) * 0.5;
      const x = Math.round(c.x + Math.cos(ang) * c.rx * rr), z = Math.round(c.z + Math.sin(ang) * c.rz * rr);
      let y = c.feet + 4;
      while (y > 2 && get(x, y - 1, z) === B.Air) y--;
      if (y !== c.feet || get(x, y - 1, z) === B.Water || get(x, y - 1, z) === B.SpiritCrystal) continue;
      let ok = true;
      for (let k = 0; k < clear && ok; k++) for (let dx = -1; dx <= 1 && ok; dx++) for (let dz = -1; dz <= 1; dz++) if (get(x + dx, y + k, z + dz) !== B.Air) ok = false;
      if (ok && !out.some((s) => Math.abs(s.x - x) + Math.abs(s.z - z) < 3)) out.push({ x, y, z });
    }
    return out;
  };
  const chamber = (id: CaveChamber['id'], name: string, c: typeof GROTTO, spawns: CaveCell[]): CaveChamber => ({
    id, name, center: { x: c.x, y: c.feet, z: c.z }, rx: c.rx, rz: c.rz, height: c.ry + 2, spawns,
  });
  return {
    mouth: { x: MOUTH_X, y: FLOOR_A, z: frameZ + 3 },
    entry: { x: MOUTH_X, y: FLOOR_A, z: mouthZ - 2 },
    chambers: [
      chamber('grotto', 'Slime Grotto', GROTTO, spawnsIn({ ...GROTTO, x: GROTTO.x + 3 }, 6, 2, 201)),
      chamber('camp', 'Raider Camp', CAMP, spawnsIn(CAMP, 5, 2, 202)),
      chamber('hall', "Guardian's Hall", HALL, spawnsIn({ ...HALL, z: HALL.z - 6, rx: 4, rz: 3, feet: HALL.feet + 1 }, 1, 4, 203)),
    ],
    darkVolumes: [
      { cx: GROTTO.x, cy: GROTTO.feet + 3, cz: GROTTO.z, rx: GROTTO.rx + 4, ry: GROTTO.ry + 4, rz: GROTTO.rz + 4 },
      { cx: CAMP.x, cy: CAMP.feet + 3, cz: CAMP.z, rx: CAMP.rx + 4, ry: CAMP.ry + 4, rz: CAMP.rz + 4 },
      { cx: HALL.x, cy: HALL.feet + 5, cz: HALL.z, rx: HALL.rx + 4, ry: HALL.ry + 4, rz: HALL.rz + 4 },
      { cx: MOUTH_X, cy: FLOOR_A + 2, cz: 66, rx: 5, ry: 6, rz: 9 },
      { cx: 221, cy: FLOOR_A + 3, cz: 50, rx: 6, ry: 6, rz: 7 },
      { cx: 232, cy: FLOOR_CAMP + 4, cz: 41, rx: 6, ry: 8, rz: 8 },
    ],
    bounds,
    skylight: { x: skyX, z: skyZ },
  };
}
