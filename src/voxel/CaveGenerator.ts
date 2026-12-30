/**
 * CaveGenerator — the Hollow of the Stone Guardian, carved into the north-east massif.
 * Pure (no three.js / DOM). Deterministic.
 *
 *   mouth (faces south) -> Tunnel A -> Slime Grotto -> Tunnel B (+ ore nook) -> Raider Camp
 *   -> the Ascent (a broad ramp) -> Guardian's Hall
 *
 * The hall has twice its old floor (more than both lower chambers put together), so it sits
 * one storey ABOVE them (its floor is rock over the grotto's and the camp's north rims). The
 * Ascent climbs west under the hall's south rim and comes up through its floor in the
 * south-west corner, leaving the whole middle of the hall as one flat, open fighting floor:
 * crystal pillars stand out toward the rim, the dais is at the north end, a narrow crevasse
 * runs along the east wall and a skylight shaft opens the crown of the vault.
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
  /** Feet cells at the foot of each hall pillar (south-west corner of its 2 x 2 base). */
  pillars: CaveCell[];
  /** The hall's open fighting floor: every cell within `radius` of the centre is flat and clear. */
  arena: { x: number; y: number; z: number; radius: number };
  /** Feet cell at the top of the Ascent, where the ramp reaches the hall floor. */
  hallEntry: CaveCell;
  /** The three passages, as centre-line feet cells with their nominal width and clear height. */
  corridors: { id: 'entry' | 'link' | 'ascent'; from: CaveCell; to: CaveCell; width: number; clear: number }[];
}

const FLOOR_A = 9; // feet y of the mouth, Tunnel A and the grotto (level with the town)
const FLOOR_CAMP = 12;
const FLOOR_HALL = 25; // one storey up: the hall's floor roofs the north rims of the lower chambers

const MOUTH_X = 206;
const GROTTO = { x: 204, z: 54, rx: 13, rz: 10, ry: 8, feet: FLOOR_A };
const CAMP = { x: 234, z: 52, rx: 14, rz: 11, ry: 8, feet: FLOOR_CAMP };
/** 24 x 20 (was 17 x 14): twice the floor, under a vault 14 clear at the crown. */
const HALL = { x: 220, z: 31, rx: 24, rz: 20, ry: 12, feet: FLOOR_HALL };
/** The hall is not carved north of this: the massif's north slope is only a few blocks beyond. */
const HALL_MIN_Z = 12;
/** Radius of the hall floor that is guaranteed flat and empty (pillars and props stay outside it). */
export const HALL_ARENA_RADIUS = 12;

// Corridors: half-width and clear height. All are 6-7 wide (the old ones were 5).
const TUNNEL_A = { half: 3.6, clear: 6 };
const TUNNEL_B = { half: 3.4, clear: 7 };
const ASCENT = { ax: 230, az: 51, bx: 203, bz: 44, half: 3.7, clear: 7 };

/** Hall pillars (offsets of the 2 x 2 base from the hall centre), all outside the arena circle. */
const PILLARS: readonly (readonly [number, number])[] = [
  [-17, 1], [17, 1], [-14, -9], [14, -9], [-7, -15], [7, -15], [5, 15], [14, 10],
];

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
  const dome = (c: { x: number; z: number; rx: number; rz: number; ry: number; feet: number }, minZ = 0): void => {
    const cy = c.feet + 2;
    for (let y = c.feet; y <= cy + c.ry; y++)
      for (let z = Math.max(minZ, Math.floor(c.z - c.rz - 1)); z <= Math.ceil(c.z + c.rz + 1); z++)
        for (let x = Math.floor(c.x - c.rx - 1); x <= Math.ceil(c.x + c.rx + 1); x++) {
          const nx = (x + 0.5 - c.x) / c.rx, nz = (z + 0.5 - c.z) / c.rz;
          const ny = y < cy ? 0 : (y + 0.5 - cy) / c.ry;
          if (nx * nx + ny * ny + nz * nz < 1 + rough(x, y, z)) put(x, y, z, B.Air);
        }
  };

  /**
   * Tunnel between two feet points; the floor steps from `fa` to `fb` along the way and is solid
   * all the way down (a ramp that leaves a chamber is a stair, not a plank). With `openTo`, a
   * column whose arch comes within 2 of that floor level, under open air, is cut right through:
   * that is how the Ascent comes up through the hall floor as a clean stairwell.
   */
  const tunnel = (ax: number, az: number, fa: number, bx: number, bz: number, fb: number, half: number, clear: number, openTo = -1): void => {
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
          let top = feet + clear - 1 - Math.round(Math.max(0, d - half * 0.45) * 1.1);
          if (openTo > 0 && top >= openTo - 3 && get(x, openTo, z) === B.Air) top = openTo - 1;
          for (let y = feet; y <= top; y++) put(x, y, z, B.Air);
          for (let y = feet - 1; y > 2 && get(x, y, z) === B.Air; y--) put(x, y, z, B.CaveStone);
        }
    }
  };

  // ---------------------------------------------------------------- chambers + tunnels
  dome(GROTTO);
  dome(CAMP);
  dome(HALL, HALL_MIN_Z);
  tunnel(MOUTH_X, 79, FLOOR_A, MOUTH_X, 62, FLOOR_A, TUNNEL_A.half, TUNNEL_A.clear); // A: mouth -> grotto
  // The ore nook goes in before Tunnel B so B's ramp keeps its full width where they meet.
  tunnel(218, 58, FLOOR_A + 1, 219, 64, FLOOR_A + 1, 2.6, 4); // ore nook off Tunnel B
  tunnel(213, 55, FLOOR_A, 225, 57, FLOOR_CAMP, TUNNEL_B.half, TUNNEL_B.clear); // B: grotto -> camp (ramp up 3)
  // C, the Ascent: camp -> hall, up 13 along the hall's south wall.
  tunnel(ASCENT.ax, ASCENT.az, FLOOR_CAMP, ASCENT.bx, ASCENT.bz, FLOOR_HALL, ASCENT.half, ASCENT.clear, FLOOR_HALL);
  const ascentDistance = (x: number, z: number): number => {
    const dx = ASCENT.bx - ASCENT.ax, dz = ASCENT.bz - ASCENT.az;
    const t = Math.max(0, Math.min(1, ((x + 0.5 - ASCENT.ax) * dx + (z + 0.5 - ASCENT.az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x + 0.5 - (ASCENT.ax + dx * t), z + 0.5 - (ASCENT.az + dz * t));
  };

  // Skylight shaft above the hall: a sun shaft and a flying-sword way in or out.
  const skyX = HALL.x, skyZ = HALL.z - 2;
  for (let y = HALL.feet + HALL.ry - 2; y < world.sizeY; y++)
    for (let dz = -4; dz <= 4; dz++)
      for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) < 3.1 + rough(skyX + dx, y, skyZ + dz)) put(skyX + dx, y, skyZ + dz, B.Air);

  // ---------------------------------------------------------------- slime grotto dressing
  // Shallow pool on the west side.
  for (let z = GROTTO.z - 6; z <= GROTTO.z + 6; z++)
    for (let x = GROTTO.x - 12; x <= GROTTO.x - 3; x++) {
      const d = Math.hypot((x - (GROTTO.x - 8)) / 4.2, (z - GROTTO.z) / 5.4) + rough(x, 0, z);
      if (d < 1 && get(x, FLOOR_A, z) === B.Air && get(x, FLOOR_A - 2, z) !== B.Air) put(x, FLOOR_A - 1, z, B.Water);
    }

  // ---------------------------------------------------------------- raider camp dressing
  // Raised ledge along the north side (slingers' perch); the Ascent leaves through its west end.
  const LEDGE = 3;
  const ledgeZ = CAMP.z - 6;
  for (let z = CAMP.z - CAMP.rz; z <= ledgeZ; z++)
    for (let x = CAMP.x - CAMP.rx; x <= CAMP.x + CAMP.rx; x++) {
      if (get(x, FLOOR_CAMP, z) !== B.Air || get(x, FLOOR_CAMP - 1, z) === B.Air) continue;
      if (ascentDistance(x, z) < ASCENT.half + 1.6) continue; // keep the foot of the Ascent open
      for (let y = FLOOR_CAMP; y < FLOOR_CAMP + LEDGE; y++) put(x, y, z, B.CaveStone);
    }
  // Three-wide steps climbing north onto the ledge, east of the middle.
  for (let s = 0; s < LEDGE - 1; s++)
    for (let x = CAMP.x + 5; x <= CAMP.x + 7; x++)
      for (let y = FLOOR_CAMP; y < FLOOR_CAMP + (LEDGE - 1 - s); y++) if (get(x, y, ledgeZ + 1 + s) === B.Air) put(x, y, ledgeZ + 1 + s, B.CaveStone);
  // Campfire + loot crates on the lower floor.
  const fx = CAMP.x + 1, fz = CAMP.z + 4;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) put(fx + dx, FLOOR_CAMP, fz + dz, B.Cobble);
  put(fx, FLOOR_CAMP, fz, B.OvenGlow);
  for (const [cx, cz, h] of [[CAMP.x + 9, CAMP.z + 3, 2], [CAMP.x + 10, CAMP.z + 3, 1], [CAMP.x + 9, CAMP.z + 4, 1], [CAMP.x - 5, CAMP.z + 7, 1], [CAMP.x - 6, CAMP.z + 7, 2]] as const)
    for (let y = 0; y < h; y++) if (get(cx, FLOOR_CAMP + y, cz) === B.Air && get(cx, FLOOR_CAMP - 1, cz) !== B.Air) put(cx, FLOOR_CAMP + y, cz, B.Crate);

  // ---------------------------------------------------------------- guardian's hall dressing
  const onHallFloor = (x: number, z: number): boolean => get(x, FLOOR_HALL, z) === B.Air && get(x, FLOOR_HALL - 1, z) !== B.Air;
  // Arena markings: a centre medallion and a ring at the edge of the open floor.
  for (let z = HALL.z - HALL_ARENA_RADIUS - 1; z <= HALL.z + HALL_ARENA_RADIUS + 1; z++)
    for (let x = HALL.x - HALL_ARENA_RADIUS - 1; x <= HALL.x + HALL_ARENA_RADIUS + 1; x++) {
      if (!onHallFloor(x, z)) continue;
      const r = Math.hypot(x + 0.5 - HALL.x, z + 0.5 - HALL.z);
      if (r < 2.6) put(x, FLOOR_HALL - 1, z, B.PlazaTile);
      else if (r >= HALL_ARENA_RADIUS - 0.5 && r < HALL_ARENA_RADIUS + 0.5) put(x, FLOOR_HALL - 1, z, hash(x, z, 99) < 0.2 ? B.CobbleMossy : B.Stone);
    }
  // A narrow crevasse along the east wall (too narrow for the Guardian to fall into), with a
  // climb-out stair at its north end. Nothing lies beneath it.
  const CR_X0 = HALL.x + 19, CR_X1 = HALL.x + 21, CR_Z0 = HALL.z - 8, CR_Z1 = HALL.z + 6, CR_DEPTH = 6;
  for (let x = CR_X0; x <= CR_X1; x++)
    for (let z = CR_Z0; z <= CR_Z1; z++) {
      if (!onHallFloor(x, z)) continue;
      for (let y = FLOOR_HALL - CR_DEPTH; y < FLOOR_HALL; y++) {
        // climb-out stair on the wall side: one step down per row from the north end
        if (x === CR_X1 && z - CR_Z0 < CR_DEPTH && y < FLOOR_HALL - (z - CR_Z0)) continue;
        put(x, y, z, B.Air);
      }
    }
  // Crystal pillars from floor to vault, out toward the rim: cover from the orbs, anchors for the grapple.
  const pillars: CaveCell[] = [];
  for (const [dx, dz] of PILLARS) {
    const px = HALL.x + dx, pz = HALL.z + dz;
    if (!onHallFloor(px, pz) || !onHallFloor(px + 1, pz + 1)) continue;
    pillars.push({ x: px, y: FLOOR_HALL, z: pz });
    for (let y = FLOOR_HALL; y < FLOOR_HALL + HALL.ry + 4; y++) {
      if (get(px, y, pz) !== B.Air && get(px + 1, y, pz + 1) !== B.Air) break;
      for (let ox = 0; ox < 2; ox++)
        for (let oz = 0; oz < 2; oz++) {
          const band = (y - FLOOR_HALL) % 4 === 2;
          put(px + ox, y, pz + oz, band && (ox + oz) % 2 === 0 ? B.SpiritCrystal : B.CaveStone);
        }
    }
  }
  // Dais at the north end where the Guardian sleeps.
  const DAIS = { x0: HALL.x - 4, x1: HALL.x + 4, z0: HALL.z - 17, z1: HALL.z - 13 };
  for (let z = DAIS.z0; z <= DAIS.z1; z++)
    for (let x = DAIS.x0; x <= DAIS.x1; x++) {
      if (get(x, FLOOR_HALL, z) !== B.Air) continue;
      const edge = x === DAIS.x0 || x === DAIS.x1 || z === DAIS.z0 || z === DAIS.z1;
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
  ringClusters(GROTTO, 11, 110);
  ringClusters(CAMP, 7, 130);
  ringClusters(HALL, 18, 150);
  cluster(220, 63, FLOOR_A + 1, 170);
  cluster(MOUTH_X - 3, 66, FLOOR_A, 171);
  cluster(MOUTH_X + 3, 63, FLOOR_A, 172);
  // Stalactite crystals in the hall ceiling so the dome glitters.
  for (let i = 0; i < 18; i++) {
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
    if (get(MOUTH_X, FLOOR_A + TUNNEL_A.clear, z) !== B.Air || get(MOUTH_X, FLOOR_A + TUNNEL_A.clear + 1, z) !== B.Air) {
      mouthZ = z;
      break;
    }
  }
  const frameZ = mouthZ + 1;
  for (const dx of [-4, 4]) for (let y = FLOOR_A; y <= FLOOR_A + 5; y++) put(MOUTH_X + dx, y, frameZ, B.WoodDark);
  for (let dx = -5; dx <= 5; dx++) put(MOUTH_X + dx, FLOOR_A + 6, frameZ, Math.abs(dx) <= 1 ? B.Vermilion : B.WoodDark);
  put(MOUTH_X, FLOOR_A + 7, frameZ, B.SpiritCrystal);
  for (const dx of [-6, 6]) {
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
  // The stairhead: the first roomy floor cell from the top of the ramp toward the arena.
  const hallEntry: CaveCell = { x: ASCENT.bx, y: FLOOR_HALL, z: ASCENT.bz };
  for (let k = 0; k < 12; k++) {
    const x = Math.round(ASCENT.bx + ((HALL.x - ASCENT.bx) * k) / 20), z = Math.round(ASCENT.bz + ((HALL.z - ASCENT.bz) * k) / 20);
    let clear = 0;
    while (clear < 5 && get(x, FLOOR_HALL + clear, z) === B.Air) clear++;
    if (clear < 5 || get(x, FLOOR_HALL - 1, z) === B.Air) continue;
    hallEntry.x = x;
    hallEntry.z = z;
    break;
  }
  const chamber = (id: CaveChamber['id'], name: string, c: typeof GROTTO, spawns: CaveCell[]): CaveChamber => ({
    id, name, center: { x: c.x, y: c.feet, z: c.z }, rx: c.rx, rz: c.rz, height: c.ry + 2, spawns,
  });
  return {
    mouth: { x: MOUTH_X, y: FLOOR_A, z: frameZ + 3 },
    entry: { x: MOUTH_X, y: FLOOR_A, z: mouthZ - 2 },
    chambers: [
      chamber('grotto', 'Slime Grotto', GROTTO, spawnsIn({ ...GROTTO, x: GROTTO.x + 3 }, 6, 2, 201)),
      chamber('camp', 'Raider Camp', CAMP, spawnsIn(CAMP, 5, 2, 202)),
      chamber('hall', "Guardian's Hall", HALL, spawnsIn({ ...HALL, z: HALL.z - 15, rx: 3, rz: 1.2, feet: HALL.feet + 1 }, 1, 5, 203)),
    ],
    darkVolumes: [
      { cx: GROTTO.x, cy: GROTTO.feet + 3, cz: GROTTO.z, rx: GROTTO.rx + 4, ry: GROTTO.ry + 4, rz: GROTTO.rz + 4 },
      { cx: CAMP.x, cy: CAMP.feet + 3, cz: CAMP.z, rx: CAMP.rx + 4, ry: CAMP.ry + 4, rz: CAMP.rz + 4 },
      // Tighter than the others: the hall's rim and crown are close under the massif's slopes
      // and summit, which must stay in daylight.
      { cx: HALL.x, cy: HALL.feet + 3, cz: HALL.z, rx: HALL.rx + 2, ry: HALL.ry + 1, rz: HALL.rz + 1.5 },
      { cx: MOUTH_X, cy: FLOOR_A + 2, cz: 66, rx: 6, ry: 7, rz: 9 }, // Tunnel A
      { cx: 219, cy: FLOOR_A + 3, cz: 58, rx: 8, ry: 7, rz: 9 }, // Tunnel B + ore nook
      { cx: 224, cy: FLOOR_CAMP + 6, cz: 49, rx: 9, ry: 9, rz: 7 }, // the Ascent, lower half
      { cx: 211, cy: FLOOR_HALL - 2, cz: 46, rx: 10, ry: 9, rz: 7 }, // the Ascent, upper half
    ],
    bounds,
    skylight: { x: skyX, z: skyZ },
    pillars,
    arena: { x: HALL.x, y: FLOOR_HALL, z: HALL.z, radius: HALL_ARENA_RADIUS },
    hallEntry,
    corridors: [
      { id: 'entry', from: { x: MOUTH_X, y: FLOOR_A, z: mouthZ - 1 }, to: { x: MOUTH_X, y: FLOOR_A, z: 62 }, width: Math.floor(TUNNEL_A.half * 2), clear: TUNNEL_A.clear },
      { id: 'link', from: { x: 213, y: FLOOR_A, z: 55 }, to: { x: 225, y: FLOOR_CAMP, z: 57 }, width: Math.floor(TUNNEL_B.half * 2), clear: TUNNEL_B.clear },
      { id: 'ascent', from: { x: ASCENT.ax, y: FLOOR_CAMP, z: ASCENT.az }, to: { x: ASCENT.bx, y: FLOOR_HALL, z: ASCENT.bz }, width: Math.floor(ASCENT.half * 2), clear: ASCENT.clear },
    ],
  };
}
