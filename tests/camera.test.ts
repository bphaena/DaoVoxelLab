/**
 * Camera boom tests — the third-person camera among voxels, headless, on small synthetic rooms.
 */
import { describe, it, expect } from 'vitest';
import {
  CLEARANCE, EASE_RATE, GRACE, HEADROOM, MAX_FLATTEN, TIGHT_SIDE,
  boxFree, dampTo, newBoomState, resetBoom, solveBoom, springAngle, stepBoom, sweep, type AngleSpring, type BoomPose, type BoomState, type SolidFn,
} from '../src/player/cameraMath';

// ------------------------------------------------------------------------------ helpers

const DT = 1 / 60;
/** The rig's offsets on foot, and the head pivot above feet on a floor at y = 0. */
const SIDE = 1.1, UP = 0.75, BACK = 4.2, HEAD = 1.5;
/** The default run speed, voxels a second. */
const RUN = 10.5;

/** A sparse voxel set; everything below y = 0 is ground. */
class Cells {
  private readonly on = new Set<number>();
  private key(x: number, y: number, z: number): number {
    return (x + 512) + (z + 512) * 1024 + (y + 512) * 1048576;
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, solid = true): this {
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) solid ? this.on.add(this.key(x, y, z)) : this.on.delete(this.key(x, y, z));
    return this;
  }
  readonly solid: SolidFn = (x, y, z) => y < 0 || this.on.has(this.key(x, y, z));
}

const OPEN = new Cells().solid;

/**
 * A 9 x 9 room, `clear` voxels from floor to ceiling, walls one voxel thick, with a doorway
 * 3 wide and 4 tall in the middle of its +z wall (x 3..6, the wall at z 9..10).
 */
function house(clear: number): Cells {
  return new Cells().fill(-1, 0, -1, 9, clear, 9).fill(0, 0, 0, 8, clear - 1, 8, false).fill(3, 0, 9, 5, 3, 9, false);
}

/**
 * Independent of the rig's own box test: is no solid cell nearer the point than the clearance
 * sideways and the headroom up and down (each less `slack`)?
 */
function clearOf(solid: SolidFn, x: number, y: number, z: number, slack = 1e-6): boolean {
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
  for (let cy = fy - 1; cy <= fy + 1; cy++)
    for (let cz = fz - 1; cz <= fz + 1; cz++)
      for (let cx = fx - 1; cx <= fx + 1; cx++) {
        if (!solid(cx, cy, cz)) continue;
        const gx = Math.max(cx - x, x - cx - 1), gy = Math.max(cy - y, y - cy - 1), gz = Math.max(cz - z, z - cz - 1);
        if (gx < CLEARANCE - slack && gz < CLEARANCE - slack && gy < HEADROOM - slack) return false;
      }
  return true;
}

interface Stand { x: number; z: number; yaw: number; pitch: number; }

class Rig {
  readonly st: BoomState = newBoomState();
  readonly pose: BoomPose = { x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0 };
  /** Camera relative to the head, last frame and this one. */
  step = 0;
  private px = 0;
  private py = 0;
  private pz = 0;
  constructor(readonly solid: SolidFn, at: Stand) {
    this.frame(at, 0, true);
  }
  frame(at: Stand, dt = DT, instant = false): BoomPose {
    const p = solveBoom(this.solid, at.x, HEAD, at.z, at.yaw, at.pitch, SIDE, UP, BACK, this.st, dt, instant, this.pose);
    const rx = p.x - at.x, ry = p.y, rz = p.z - at.z;
    this.step = instant ? 0 : Math.hypot(rx - this.px, ry - this.py, rz - this.pz);
    this.px = rx;
    this.py = ry;
    this.pz = rz;
    return p;
  }
  /** Boom length in use, in voxels. */
  get length(): number {
    return this.st.frac * BACK;
  }
  /** Do the camera and its shoulder pivot both keep their clearance? */
  get clear(): boolean {
    return clearOf(this.solid, this.pose.x, this.pose.y, this.pose.z) && clearOf(this.solid, this.pose.sx, this.pose.sy, this.pose.sz);
  }
}

/** Walk a path for `seconds`, asserting the clearance every frame; returns the rig for the caller's own checks. */
function walk(solid: SolidFn, seconds: number, path: (t: number) => Stand, each?: (rig: Rig, t: number) => void): Rig {
  const rig = new Rig(solid, path(0));
  for (let i = 1; i <= seconds * 60; i++) {
    rig.frame(path(i * DT));
    if (!rig.clear) throw new Error(`camera too near a voxel at t=${(i * DT).toFixed(2)} (${rig.pose.x.toFixed(2)}, ${rig.pose.y.toFixed(2)}, ${rig.pose.z.toFixed(2)})`);
    each?.(rig, i * DT);
  }
  return rig;
}

// ------------------------------------------------------------------------------ tests

describe('camera boom: swept clearance', () => {
  it('stops a clearance short of a wall, a ceiling and the ground, and runs free in open air', () => {
    const wall = new Cells().fill(-4, 0, 5, 4, 8, 5).solid;
    expect(sweep(OPEN, 0.5, 2, 0.5, 0.5, 2, 9.5)).toBe(1);
    const t = sweep(wall, 0.5, 2, 0.5, 0.5, 2, 9.5);
    expect(0.5 + 9 * t).toBeLessThanOrEqual(5 - CLEARANCE + 1e-9);
    expect(0.5 + 9 * t).toBeGreaterThan(5 - CLEARANCE - 0.02);
    const roof = new Cells().fill(-4, 5, -4, 4, 5, 4).solid;
    const u = sweep(roof, 0.5, 2, 0.5, 0.5, 8, 0.5);
    expect(2 + 6 * u).toBeLessThanOrEqual(5 - HEADROOM + 1e-9);
    expect(2 + 6 * u).toBeGreaterThan(5 - HEADROOM - 0.02);
    const d = sweep(OPEN, 0.5, 2, 0.5, 0.5, -2, 0.5);
    expect(2 - 4 * d).toBeGreaterThanOrEqual(HEADROOM - 1e-9);
    expect(2 - 4 * d).toBeLessThan(HEADROOM + 0.02);
    // From inside a voxel, or pressed against one, there is nowhere to go.
    expect(sweep(wall, 0.5, 2, 5.5, 0.5, 2, 9.5)).toBe(0);
    expect(sweep(wall, 0.5, 2, 4.9, 0.5, 2, 0.5)).toBe(0);
    expect(boxFree(wall, 0.5, 2, 5 - CLEARANCE)).toBe(true);
    expect(boxFree(wall, 0.5, 2, 5 - CLEARANCE + 0.01)).toBe(false);
    expect(boxFree(OPEN, 0.5, HEADROOM, 0.5)).toBe(true);
    expect(boxFree(OPEN, 0.5, HEADROOM - 0.01, 0.5)).toBe(false);
  });

  it('finds a diagonal boom its way past a one-voxel post only where there is room', () => {
    const post = new Cells().fill(2, 0, 2, 2, 8, 2).solid;
    let stopped = 0;
    for (let i = 0; i <= 80; i++) {
      const tx = i * 0.05, t = sweep(post, 0.5, 2, 0.5, tx, 2, 4.5);
      // Free where it stops and all the way there.
      for (let k = 0; k <= 200; k++) expect(clearOf(post, 0.5 + (tx - 0.5) * t * k / 200, 2, 0.5 + 4 * t * k / 200)).toBe(true);
      if (t === 1) continue;
      // Stopped for a reason: the post is within the clearance a hair further on.
      stopped++;
      let hit = false;
      for (let k = 1; k <= 8 && !hit; k++) hit = !clearOf(post, 0.5 + (tx - 0.5) * (t + k * 0.0005), 2, 0.5 + 4 * (t + k * 0.0005), 0);
      expect(hit).toBe(true);
    }
    expect(stopped).toBeGreaterThan(20);
    expect(stopped).toBeLessThan(60);
  });
});

describe('camera boom: length', () => {
  it('pulls in monotonically, is there within a fifth of a second, and never past the target', () => {
    for (const target of [0, 0.1, 0.5, 0.9]) {
      let f = 1, t = 0;
      while (f > target + 1e-9) {
        const next = stepBoom(f, target, DT);
        expect(next).toBeLessThan(f);
        expect(next).toBeGreaterThanOrEqual(target);
        f = next;
        t += DT;
      }
      expect(t).toBeLessThan(0.2);
    }
    // Half the way in three frames, whatever the frame rate.
    expect(stepBoom(1, 0, 0.05)).toBeLessThan(0.5);
    expect(stepBoom(stepBoom(stepBoom(1, 0, DT), 0, DT), 0, DT)).toBeLessThan(0.5);
  });

  it('eases back out in bounded steps that only shrink', () => {
    let f = 0.1, last = Infinity, t = 0;
    while (f < 1) {
      const next = stepBoom(f, 1, DT), step = next - f;
      expect(step).toBeGreaterThan(0);
      // The last hair's breadth is closed outright, so the boom does arrive.
      expect(step).toBeLessThanOrEqual((1 - f) * (1 - Math.exp(-EASE_RATE * DT)) + 1e-4);
      if (next < 1) expect(step).toBeLessThan(last);
      last = step;
      f = next;
      t += DT;
    }
    expect(t).toBeGreaterThan(0.5);
    expect(t).toBeLessThan(2);
    expect(stepBoom(0.5, 0.5, DT)).toBe(0.5);
    expect(stepBoom(0.2, 0.25, 10)).toBe(0.25);
  });
});

describe('camera boom: open air', () => {
  it('sits exactly at head + up + right * side - look * back, at any heading and at once', () => {
    for (const offsets of [[SIDE, UP, BACK], [2.0, 1.6, 5.2]]) {
      const [side, up, back] = offsets;
      const st = newBoomState(), pose: BoomPose = { x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0 };
      for (let i = 0; i < 400; i++) {
        const yaw = i * 0.37, pitch = Math.sin(i * 0.11) * 1.5, hx = 20.3 + i * 0.013, hy = 40 + Math.sin(i), hz = -7.7;
        solveBoom(OPEN, hx, hy, hz, yaw, pitch, side, up, back, st, i % 50 === 0 ? 0 : DT, i % 50 === 0, pose);
        const cp = Math.cos(pitch);
        // look = (-sin yaw cos pitch, sin pitch, -cos yaw cos pitch); right = (cos yaw, 0, -sin yaw)
        expect(pose.x).toBeCloseTo(hx + Math.cos(yaw) * side + Math.sin(yaw) * cp * back, 9);
        expect(pose.y).toBeCloseTo(hy + up - Math.sin(pitch) * back, 9);
        expect(pose.z).toBeCloseTo(hz - Math.sin(yaw) * side + Math.cos(yaw) * cp * back, 9);
        expect(st).toEqual(newBoomState());
      }
    }
  });

  it('on flat ground with nothing near, returns to the full boom after any obstruction', () => {
    const wall = new Cells().fill(-8, 0, 5, 8, 8, 5).solid;
    // Back to a wall, then a walk away from it: the configured maximum again.
    const rig = walk(wall, 4, (t) => ({ x: 0.5, z: 4.4 - Math.max(0, t - 0.5) * RUN, yaw: 0, pitch: -0.2 }));
    expect(rig.st.frac).toBe(1);
    expect(rig.length).toBeCloseTo(BACK, 9);
    expect(rig.st).toEqual(newBoomState());
  });
});

describe('camera boom: indoors', () => {
  const paths: Record<string, (pitch: number) => (t: number) => Stand> = {
    'out through the door': (pitch) => (t) => ({ x: 4.5, z: Math.min(16, 2 + RUN * t), yaw: Math.PI, pitch }),
    'in through the door': (pitch) => (t) => ({ x: 4.5, z: Math.max(2, 16 - RUN * t), yaw: 0, pitch }),
    'in along the right jamb': (pitch) => (t) => ({ x: 5.65, z: Math.max(2, 16 - RUN * t), yaw: 0, pitch }),
    'in along the left jamb': (pitch) => (t) => ({ x: 3.35, z: Math.max(2, 16 - RUN * t), yaw: 0, pitch }),
    'crabwise through the door': (pitch) => (t) => ({ x: 4.5 + Math.sin(t * 3) * 1.1, z: Math.max(2, 16 - 4 * t), yaw: Math.sin(t * 2) * 1.2, pitch }),
    'round the room, turning': (pitch) => (t) => ({ x: 4.5 + 3.6 * Math.cos(t), z: 4.5 + 3.6 * Math.sin(t), yaw: t * 2.3, pitch: pitch + 0.4 * Math.sin(t * 1.7) }),
    'along the walls, looking about': (pitch) => (t) => ({ x: 0.35 + 8.3 * Math.abs(Math.sin(t * 0.7)), z: 0.35 + 8.3 * Math.abs(Math.cos(t * 0.9)), yaw: Math.sin(t * 1.3) * 7, pitch: pitch * Math.cos(t * 2.1) }),
  };

  for (const clear of [5, 4, 3]) {
    it(`keeps its clearance from every wall, jamb, lintel and ceiling of a ${clear}-high room`, () => {
      const solid = house(clear).solid;
      for (const name of Object.keys(paths))
        for (const pitch of [0.6, 0, -0.15, -0.5, -0.9, -1.4]) {
          let seen = 0;
          walk(solid, 8, paths[name](pitch), (rig) => {
            seen++;
            // The avatar is never lost: the camera stays on its boom, behind the shoulder.
            expect(rig.length).toBeLessThanOrEqual(BACK + 1e-9);
            expect(rig.st.flat).toBeLessThanOrEqual(MAX_FLATTEN);
          });
          expect(seen).toBe(480);
        }
    });
  }

  it('gives a level look the whole boom in a room it fits in, 4 high or 5', () => {
    for (const clear of [4, 5]) {
      const rig = new Rig(house(clear).solid, { x: 4.5, z: 2.5, yaw: Math.PI, pitch: 0 });
      // Facing the door from the back of the room, the camera is behind: against the back wall.
      expect(rig.length).toBeLessThan(2.5);
      rig.frame({ x: 4.5, z: 2.5, yaw: 0, pitch: 0 }, 0, true);
      expect(rig.length).toBeCloseTo(BACK, 9);
      expect(rig.clear).toBe(true);
    }
  });

  it('slides the boom along under a ceiling instead of cutting it short', () => {
    // Looking down at 0.6 rad the boom would rise 2.4 above the shoulder: through a 4-high ceiling.
    for (const [clear, pitch] of [[4, -0.6], [5, -0.9]]) {
      const solid = house(clear).solid, at = { x: 4.5, z: 2, yaw: 0, pitch };
      const rig = new Rig(solid, at);
      expect(rig.st.flat).toBeGreaterThan(0.1);
      expect(rig.st.flat).toBeLessThanOrEqual(MAX_FLATTEN);
      expect(rig.length).toBeGreaterThan(BACK * 0.95);
      expect(rig.pose.y).toBeLessThanOrEqual(clear - HEADROOM + 1e-9);
      // No lower than it need be: within a hand of the ceiling.
      expect(rig.pose.y).toBeGreaterThan(clear - HEADROOM - 0.25);
      // Where it stands after a teleport is where it settles.
      const x = rig.pose.x, y = rig.pose.y, z = rig.pose.z;
      for (let i = 0; i < 120; i++) rig.frame(at);
      expect(Math.hypot(rig.pose.x - x, rig.pose.y - y, rig.pose.z - z)).toBeLessThan(0.02);
    }
    // A level boom under the same ceiling is left alone, and so is a boom stopped by a wall.
    const solid = house(4).solid;
    expect(new Rig(solid, { x: 4.5, z: 2, yaw: 0, pitch: -0.1 }).st.flat).toBe(0);
    expect(new Rig(solid, { x: 4.5, z: 6.5, yaw: 0, pitch: -0.3 }).st.flat).toBe(0);
  });

  it('comes smoothly in under the ceiling as the look goes down, and back up after it', () => {
    const solid = house(5).solid;
    let low = 0;
    const rig = walk(solid, 6, (t) => ({ x: 4.5, z: 2, yaw: 0, pitch: -0.55 + 0.55 * Math.cos(t * 2) }), (r) => {
      expect(r.step).toBeLessThan(0.2);
      expect(r.length).toBeGreaterThan(BACK * 0.9);
      low = Math.max(low, r.st.flat);
    });
    expect(low).toBeGreaterThan(0.3);
    for (let i = 0; i < 240; i++) rig.frame({ x: 4.5, z: 2, yaw: 0, pitch: 0 });
    expect(rig.st.flat).toBe(0);
    expect(rig.length).toBeCloseTo(BACK, 6);
  });

  it('follows through a 3 x 4 doorway on its boom, the shoulder drawn in past the jamb', () => {
    for (const clear of [4, 5])
      for (const pitch of [0, -0.15, -0.4]) {
        const solid = house(clear).solid;
        // Down the middle of the door the shoulder fits, and the boom stays all but whole under the lintel.
        walk(solid, 3, (t) => ({ x: 4.5, z: Math.max(2, 16 - RUN * t), yaw: 0, pitch }), (rig) => {
          expect(rig.st.side).toBe(1);
          expect(rig.length).toBeGreaterThan(BACK * (pitch === 0 ? 1 - 1e-9 : 0.97));
          expect(rig.step).toBeLessThan(0.2);
        });
        // Hugging the right jamb it does not: the shoulder narrows ahead of the jamb, the boom stays long.
        let narrow = 1;
        const rig = walk(solid, 4, (t) => ({ x: 5.65, z: Math.max(2, 16 - RUN * t), yaw: 0, pitch }), (r) => {
          narrow = Math.min(narrow, r.st.side);
          expect(r.length).toBeGreaterThan(BACK * 0.97);
          expect(r.step).toBeLessThan(0.2);
        });
        expect(narrow).toBeLessThan(0.15);
        expect(rig.st.side).toBeGreaterThan(0.99);
      }
  });

  it('passes under a one-voxel lintel without a start', () => {
    // A beam across the path, its underside 4 up: the top of a doorway with open sky beyond.
    const beam = new Cells().fill(-8, 4, 0, 8, 4, 0).solid;
    for (const pitch of [0.3, 0, -0.15, -0.3, -0.5]) {
      const rig = walk(beam, 3, (t) => ({ x: 0.5, z: 8 - RUN * t, yaw: 0, pitch }), (r) => {
        expect(r.length).toBeGreaterThan(BACK * 0.97);
        expect(r.step).toBeLessThan(0.2);
      });
      expect(rig.st.frac).toBe(1);
    }
    // Under a lower one (3 up) the camera ducks with the look level, still on its whole boom.
    const low = new Cells().fill(-8, 3, 0, 8, 3, 0).solid;
    walk(low, 3, (t) => ({ x: 0.5, z: 8 - RUN * t, yaw: 0, pitch: -0.2 }), (r) => {
      expect(r.length).toBeGreaterThan(BACK * 0.97);
      expect(r.step).toBeLessThan(0.2);
    });
  });

  it('sits out a clip of a frame or two, and pulls in for one that stays', () => {
    const at = { x: 0.5, z: 0.5, yaw: 0, pitch: -0.15 };
    let blocked = false;
    // A wall across the middle of the boom, there only while `blocked`.
    const solid: SolidFn = (x, y, z) => y < 0 || (blocked && z === 2 && y < 8 && x > -4 && x < 5);
    const rig = new Rig(solid, at);
    const x = rig.pose.x, y = rig.pose.y, z = rig.pose.z;
    for (let round = 0; round < 5; round++) {
      blocked = true;
      for (let i = 0; i < Math.floor(GRACE / DT); i++) rig.frame(at);
      blocked = false;
      for (let i = 0; i < 4; i++) rig.frame(at);
      expect([rig.pose.x, rig.pose.y, rig.pose.z]).toEqual([x, y, z]);
    }
    // There to stay: in monotonically, to a clearance short of the wall, within a fifth of a second.
    blocked = true;
    let frames = 0;
    for (let i = 0; i < 60; i++) {
      const before = rig.length;
      rig.frame(at);
      expect(rig.length).toBeLessThanOrEqual(before);
      if (rig.length < before) frames = i + 1;
    }
    expect(frames * DT).toBeLessThan(0.2);
    expect(rig.pose.z).toBeLessThanOrEqual(2 - CLEARANCE);
    expect(rig.pose.z).toBeGreaterThan(2 - CLEARANCE - 0.02);
    expect(rig.clear).toBe(true);
    // And eased back out when it is gone: never faster than the ease allows.
    blocked = false;
    for (let i = 0; i < 240; i++) {
      const before = rig.length;
      rig.frame(at);
      expect(rig.length).toBeGreaterThanOrEqual(before);
      expect(rig.length - before).toBeLessThanOrEqual((BACK - before) * (1 - Math.exp(-EASE_RATE * DT)) + 1e-3);
    }
    expect(rig.length).toBeCloseTo(BACK, 9);
  });

  it('steps its shoulder aside for a post beside the boom rather than pulling in', () => {
    const at = { x: 0.5, z: 0.5, yaw: 0, pitch: -0.15 };
    let blocked = false;
    // A post on the shoulder's line (x 1..2), half way along the boom.
    const solid: SolidFn = (x, y, z) => y < 0 || (blocked && x === 1 && z === 2 && y < 8);
    const rig = new Rig(solid, at);
    const x = rig.pose.x, y = rig.pose.y, z = rig.pose.z;
    // There for a frame or two (a turn past it at speed): nothing moves.
    blocked = true;
    for (let i = 0; i < Math.floor(GRACE / DT); i++) rig.frame(at);
    blocked = false;
    for (let i = 0; i < 4; i++) rig.frame(at);
    expect([rig.pose.x, rig.pose.y, rig.pose.z]).toEqual([x, y, z]);
    // There to stay: the camera keeps its distance, a clearance to the post's left.
    blocked = true;
    for (let i = 0; i < 30; i++) {
      rig.frame(at);
      expect(rig.clear).toBe(true);
    }
    expect(rig.length).toBeCloseTo(BACK, 9);
    expect(rig.pose.x).toBeCloseTo(1 - CLEARANCE, 2);
    // Gone: the shoulder eases back out.
    blocked = false;
    for (let i = 0; i < 240; i++) {
      rig.frame(at);
      expect(rig.step).toBeLessThan(0.08);
    }
    expect([rig.pose.x, rig.pose.y, rig.pose.z]).toEqual([x, y, z]);
  });

  it('never shows the inside of a wall the camera could have been left beyond', () => {
    // A turn on the spot that swings the camera from the room out through the door and back.
    const solid = house(5).solid;
    walk(solid, 10, (t) => ({ x: 4.5, z: 7.6, yaw: t * 4, pitch: -0.2 }));
    walk(solid, 10, (t) => ({ x: 4.5, z: 10.6, yaw: -t * 5, pitch: -0.4 }));
    // A snap turn of half a circle in one frame, anywhere in the room.
    for (let i = 0; i < 300; i++) {
      const at = { x: 0.4 + ((i * 0.37) % 8.2), z: 0.4 + ((i * 0.61) % 8.2), yaw: i * 1.1, pitch: -0.9 + ((i * 0.23) % 1.5) };
      const rig = new Rig(solid, at);
      expect(rig.clear).toBe(true);
      rig.frame({ ...at, yaw: at.yaw + Math.PI });
      expect(rig.clear).toBe(true);
    }
  });

  it('rides over furniture two voxels high', () => {
    // A long table (top at y = 2) to the right of and behind the player: under the shoulder, not in its way.
    const table = new Cells().fill(1, 0, -2, 3, 1, 7).solid;
    for (const pitch of [0, -0.15, -0.5]) {
      const rig = walk(table, 2, (t) => ({ x: 0.5, z: 6 - t * 2, yaw: 0, pitch }));
      expect(rig.st).toEqual(newBoomState());
      expect(rig.pose.sx).toBeCloseTo(0.5 + SIDE, 9);
    }
    // One of three voxels is in the way: the shoulder stays this side of it.
    const chest = new Cells().fill(1, 0, -2, 3, 2, 7).solid;
    const rig = walk(chest, 2, (t) => ({ x: 0.5, z: 6 - t * 2, yaw: 0, pitch: -0.15 }));
    expect(rig.pose.sx).toBeLessThanOrEqual(1 - CLEARANCE);
    expect(rig.length).toBeCloseTo(BACK, 9);
  });

  it('draws in over the head when the boom is left very short', () => {
    const wall = new Cells().fill(-8, 0, 5, 8, 8, 5).solid;
    // Back against a wall: under half a voxel of boom.
    const rig = new Rig(wall, { x: 0.5, z: 4.4, yaw: 0, pitch: -0.15 });
    expect(rig.length).toBeLessThan(0.5);
    expect(rig.st.tight).toBe(1);
    expect(rig.pose.x - 0.5).toBeCloseTo(SIDE * TIGHT_SIDE, 6);
    expect(rig.clear).toBe(true);
    // Near enough to the head for the rig's avatar fade to start (it fades inside 1.2).
    expect(Math.hypot(rig.pose.x - 0.5, rig.pose.y - HEAD, rig.pose.z - 4.4)).toBeLessThan(1.2);
    // Two voxels of boom or more, and the shoulder is where it always was.
    const far = new Rig(wall, { x: 0.5, z: 2.2, yaw: 0, pitch: -0.15 });
    expect(far.length).toBeGreaterThan(2);
    expect(far.st.tight).toBe(0);
    expect(far.pose.x - 0.5).toBeCloseTo(SIDE, 9);
    // Walking up to the wall backwards it is drawn in gradually.
    walk(wall, 3, (t) => ({ x: 0.5, z: Math.min(4.4, 0.5 + t * 3), yaw: 0, pitch: -0.15 }), (r) => expect(r.step).toBeLessThan(0.12));
  });

  it('comes to rest wherever the player stands still', () => {
    for (const clear of [3, 4, 5]) {
      const solid = house(clear).solid;
      for (let i = 0; i < 150; i++) {
        // Inside, in the doorway and just outside it; arriving from another heading.
        const at = { x: 0.4 + ((i * 0.37) % 8.2), z: i % 5 === 0 ? 8.5 + ((i * 0.13) % 3) : 0.4 + ((i * 0.61) % 8.2), yaw: i * 1.1, pitch: -1.2 + ((i * 0.23) % 1.6) };
        if (i % 5 === 0) at.x = 3.4 + ((i * 0.37) % 2.2);
        const rig = new Rig(solid, { ...at, yaw: at.yaw + 0.9, pitch: at.pitch + 0.3 });
        for (let f = 0; f < 180; f++) rig.frame(at);
        const x = rig.pose.x, y = rig.pose.y, z = rig.pose.z;
        for (let f = 0; f < 30; f++) {
          rig.frame(at);
          expect(Math.hypot(rig.pose.x - x, rig.pose.y - y, rig.pose.z - z)).toBeLessThan(0.02);
        }
      }
    }
  });

  it('forgets its smoothing on a reset', () => {
    const rig = walk(house(4).solid, 2, (t) => ({ x: 5.65, z: 12 - 4 * t, yaw: 0.4, pitch: -0.8 }));
    expect(rig.st).not.toEqual(newBoomState());
    resetBoom(rig.st);
    expect(rig.st).toEqual(newBoomState());
  });
});

// ------------------------------------------------------------------ followers (M2 A1)

describe('dampTo and springAngle', () => {
  const DEG = Math.PI / 180;

  it('dampTo halves the gap every half-life at any frame rate', () => {
    expect(dampTo(0, 8, 0.1, 0.1)).toBeCloseTo(4, 9);
    expect(dampTo(0, 8, 0.1, 0.3)).toBeCloseTo(7, 9);
    let a = 0, b = 0;
    for (let i = 0; i < 30; i++) a = dampTo(a, 8, 0.1, 1 / 30);
    for (let i = 0; i < 240; i++) b = dampTo(b, 8, 0.1, 1 / 240);
    expect(a).toBeCloseTo(b, 9);
    expect(dampTo(3, 8, 0, 1 / 60)).toBe(8); // no half-life: there at once
    expect(dampTo(3, 8, 0.1, 0)).toBe(3); // no time: no move
    // It never passes the target.
    let x = 0;
    for (let i = 0; i < 600; i++) {
      x = dampTo(x, 1, 0.05, 1 / 60);
      expect(x).toBeLessThanOrEqual(1);
    }
    expect(x).toBeCloseTo(1, 9);
  });

  it('springAngle closes half the gap in its half-life from rest, without a jerk and without crossing', () => {
    const s: AngleSpring = { angle: 75 * DEG, vel: 0 };
    springAngle(s, 0, 0.35, 0.35);
    expect(s.angle).toBeCloseTo(37.5 * DEG, 6);
    // It starts from rest: after one frame it has barely moved (an exponential ease would have moved 3 %).
    const soft: AngleSpring = { angle: 75 * DEG, vel: 0 };
    springAngle(soft, 0, 0.35, 1 / 60);
    expect(75 * DEG - soft.angle).toBeLessThan(0.25 * DEG);
    expect(soft.vel).toBeLessThan(0);
    // One way only, never past zero, and settled.
    const t: AngleSpring = { angle: 75 * DEG, vel: 0 };
    let prev = t.angle;
    for (let i = 0; i < 240; i++) {
      springAngle(t, 0, 0.35, 1 / 60);
      expect(t.angle).toBeLessThanOrEqual(prev + 1e-12);
      expect(t.angle).toBeGreaterThan(0);
      prev = t.angle;
    }
    expect(t.angle).toBeLessThan(0.01 * DEG);
  });

  it('springAngle is exact at any frame rate and takes the short way round', () => {
    const a: AngleSpring = { angle: 1, vel: 0 }, b: AngleSpring = { angle: 1, vel: 0 };
    for (let i = 0; i < 20; i++) springAngle(a, 0.2, 0.3, 1 / 20);
    for (let i = 0; i < 200; i++) springAngle(b, 0.2, 0.3, 1 / 200);
    expect(a.angle).toBeCloseTo(b.angle, 9);
    expect(a.vel).toBeCloseTo(b.vel, 9);
    // From 170 degrees to -170 is 20 degrees through 180, not 340 the other way.
    const w: AngleSpring = { angle: 170 * DEG, vel: 0 };
    springAngle(w, -170 * DEG, 0.2, 0.05);
    expect(w.angle).toBeLessThan(-170 * DEG);
    expect(w.angle).toBeGreaterThan(-190 * DEG);
    // No half-life: there at once, at rest. No time: untouched.
    expect(springAngle({ angle: 1, vel: 3 }, 0.5, 0, 1 / 60)).toEqual({ angle: 0.5, vel: 0 });
    expect(springAngle({ angle: 1, vel: 3 }, 0.5, 0.2, 0)).toEqual({ angle: 1, vel: 3 });
  });
});
