/**
 * The blade's ribbon (`trailRing`, `TipTrail`) and the crescent's shape (`ArcFx`): the ribbon is
 * made of where the blade's own ends were, is brightest where it is newest, is gone 0.14 s after the
 * stroke and costs nothing at rest; the crescent covers the cone the class hits.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TRAIL, TRAIL_QUADS, TrailRing } from '../src/combat/trailRing';
import { TipTrail, type BladeSource } from '../src/combat/TipTrail';
import { ARC_DEFAULT, ArcFx, arcPoint, buildArcStrip, coneArc } from '../src/combat/ArcFx';
import { MOVES, MOVE_SETS, lightMove, type AnimClass } from '../src/combat/anim';
import { CLASS_STATS } from '../src/combat/weapons/classes';

const FRAME = 1 / 60;
const buffers = () => ({ pos: new Float32Array(TRAIL_QUADS * 12), fade: new Float32Array(TRAIL_QUADS * 4) });

/** A blade 1 long swung about the origin at `speed` radians a second, sampled once a frame. */
function swing(ring: TrailRing, frames: number, speed: number, from = 0, t0 = 0): number {
  let now = t0;
  for (let i = 0; i < frames; i++) {
    const a = from + speed * i * FRAME;
    ring.push(0.2 * Math.cos(a), 1, 0.2 * Math.sin(a), 1.2 * Math.cos(a), 1, 1.2 * Math.sin(a), now);
    now += FRAME;
  }
  return now - FRAME;
}

describe('the trail ring', () => {
  it('holds nothing until a blade has moved', () => {
    const ring = new TrailRing(), b = buffers();
    expect(ring.write(0, b.pos, b.fade)).toBe(0);
    ring.push(0, 1, 0, 1, 1, 0, 0);
    expect(ring.write(0, b.pos, b.fade)).toBe(0);
  });

  it('joins each frame of a stroke to the one before, newest first, through the blade\'s own ends', () => {
    const ring = new TrailRing(), b = buffers();
    const now = swing(ring, 5, 12);
    expect(ring.write(now, b.pos, b.fade)).toBe(4);
    // The first quad's newer edge is the last sample: base at 0.2, tip at 1.2 from the pivot.
    const a = 12 * 4 * FRAME;
    expect(b.pos[6]).toBeCloseTo(0.2 * Math.cos(a), 5);
    expect(b.pos[9]).toBeCloseTo(1.2 * Math.cos(a), 5);
    expect(b.pos[11]).toBeCloseTo(1.2 * Math.sin(a), 5);
    // Its older edge is the second quad's newer edge.
    for (let c = 0; c < 6; c++) expect(b.pos[c]).toBeCloseTo(b.pos[12 + 6 + c], 6);
  });

  it('is brightest at the newest edge and fades along the stroke', () => {
    const ring = new TrailRing(), b = buffers();
    const now = swing(ring, 8, 12);
    const quads = ring.write(now, b.pos, b.fade);
    expect(b.fade[2]).toBeCloseTo(1, 5);
    for (let q = 0; q < quads; q++) {
      expect(b.fade[q * 4 + 2]).toBeGreaterThanOrEqual(b.fade[q * 4]);
      if (q > 0) expect(b.fade[q * 4 + 2]).toBeLessThanOrEqual(b.fade[(q - 1) * 4 + 2]);
    }
  });

  it(`is gone ${TRAIL.fade} s after the last sample`, () => {
    const ring = new TrailRing(), b = buffers();
    const now = swing(ring, 8, 12);
    expect(ring.write(now + TRAIL.fade * 0.5, b.pos, b.fade)).toBeGreaterThan(0);
    expect(ring.write(now + TRAIL.fade, b.pos, b.fade)).toBe(0);
    expect(TrailRing.fadeAt(0)).toBe(1);
    expect(TrailRing.fadeAt(TRAIL.fade)).toBe(0);
  });

  it('never holds more than its sixteen samples', () => {
    const ring = new TrailRing(), b = buffers();
    const now = swing(ring, 200, 12);
    expect(TRAIL.samples).toBe(16);
    const quads = ring.write(now, b.pos, b.fade);
    expect(quads).toBeLessThanOrEqual(TRAIL_QUADS);
    // (At 60 frames a second the fade, not the ring, is what ends the ribbon.)
    expect(quads).toBe(Math.ceil(TRAIL.fade / FRAME) - 1);
  });

  it('a blade held still draws nothing, however long the window is open', () => {
    const ring = new TrailRing(), b = buffers();
    const now = swing(ring, 10, 0);
    ring.write(now, b.pos, b.fade);
    expect(Math.max(...b.fade)).toBe(0);
    expect(ring.write(now, b.pos, b.fade)).toBe(0);
  });

  it('a new stroke does not join on to the last one', () => {
    const ring = new TrailRing(), b = buffers();
    let now = swing(ring, 4, 12);
    ring.lift();
    now = swing(ring, 4, 12, 3, now + FRAME);
    // Three quads of each stroke, and none from the end of the first to the start of the second.
    expect(ring.write(now, b.pos, b.fade)).toBe(6);
    for (let q = 0; q < 5; q++) {
      const newerOfNext = [b.pos[(q + 1) * 12 + 9], b.pos[(q + 1) * 12 + 11]], olderOfThis = [b.pos[q * 12 + 3], b.pos[q * 12 + 5]];
      const joined = Math.hypot(newerOfNext[0] - olderOfThis[0], newerOfNext[1] - olderOfThis[1]) < 1e-5;
      expect(joined, `quad ${q}`).toBe(q !== 2);
    }
  });

  it('the same instant twice is one sample', () => {
    const ring = new TrailRing(), b = buffers();
    ring.push(0, 1, 0, 1, 1, 0, 0);
    ring.push(0, 1, 0.5, 1, 1, 0.5, FRAME);
    ring.push(0, 1, 0.9, 1, 1, 0.9, FRAME);
    expect(ring.write(FRAME, b.pos, b.fade)).toBe(1);
    expect(Number.isFinite(b.fade[2])).toBe(true);
  });
});

describe('TipTrail', () => {
  /** A stand-in for the held items: a move at `t`, and a blade in the hands listed that swings as time passes. */
  function source(hands: ('R' | 'L')[]): BladeSource & { t: number; move: typeof MOVES[string] | null; clock: number } {
    const s = {
      t: 0, move: lightMove('jian', 0) as typeof MOVES[string] | null, clock: 0,
      playing: () => (s.move ? { move: s.move, t: s.t } : null),
      blade: (hand: 'R' | 'L', base: THREE.Vector3, tip: THREE.Vector3) => {
        if (!hands.includes(hand)) return false;
        const a = s.clock * 12, x = hand === 'R' ? 1 : -1;
        base.set(x * 0.2 * Math.cos(a), 1, 0.2 * Math.sin(a));
        tip.set(x * 1.2 * Math.cos(a), 1, 1.2 * Math.sin(a));
        return true;
      },
    };
    return s;
  }
  const run = (trail: TipTrail, s: ReturnType<typeof source>, frames: number): void => {
    for (let i = 0; i < frames; i++) {
      s.clock += FRAME;
      trail.update(FRAME, s);
    }
  };

  it('is two pooled strips and draws neither at rest', () => {
    const scene = new THREE.Scene(), trail = new TipTrail(scene);
    expect(scene.children.length).toBe(2);
    expect(trail.drawn).toBe(0);
    const s = source(['R']);
    s.move = null;
    run(trail, s, 10);
    expect(trail.drawn).toBe(0);
    expect(scene.children.every((c) => !c.visible)).toBe(true);
  });

  it('draws one strip for a sword and two for a pair, while the strike window is open', () => {
    for (const [hands, want] of [[['R'], 1], [['R', 'L'], 2]] as const) {
      const scene = new THREE.Scene(), trail = new TipTrail(scene), s = source([...hands]);
      s.t = 0.2;
      run(trail, s, 6);
      expect(trail.drawn).toBe(want);
      expect(scene.children.length).toBe(2);
      const mesh = scene.getObjectByName('tipTrailR') as THREE.Mesh;
      expect(mesh.geometry.drawRange.count).toBe(5 * 6);
      // One material for both strips: at most two draw calls, ever.
      expect((scene.getObjectByName('tipTrailL') as THREE.Mesh).material).toBe(mesh.material);
    }
  });

  it('stops sampling when the window closes and is gone within the fade', () => {
    const scene = new THREE.Scene(), trail = new TipTrail(scene), s = source(['R']);
    s.t = 0.2;
    run(trail, s, 6);
    s.t = s.move!.marks.strikeClose + 0.05;
    run(trail, s, 2);
    expect(trail.drawn).toBe(1);
    run(trail, s, Math.ceil(TRAIL.fade / FRAME));
    expect(trail.drawn).toBe(0);
  });

  it('draws nothing with no blade in hand (fists and kicks keep the crescent), and nothing for a move of the legs alone', () => {
    const scene = new THREE.Scene(), trail = new TipTrail(scene), bare = source([]);
    bare.t = 0.2;
    run(trail, bare, 8);
    expect(trail.drawn).toBe(0);
    const kick = source(['R']);
    kick.move = MOVES.kick;
    kick.t = 0.45;
    expect(kick.move.arms).toBe(false);
    run(trail, kick, 8);
    expect(trail.drawn).toBe(0);
  });

  it('does not sample a frozen frame (hit-stop), and clear() drops everything', () => {
    const scene = new THREE.Scene(), trail = new TipTrail(scene), s = source(['R']);
    s.t = 0.2;
    run(trail, s, 6);
    const mesh = scene.getObjectByName('tipTrailR') as THREE.Mesh;
    const before = mesh.geometry.drawRange.count;
    for (let i = 0; i < 5; i++) trail.update(0, s);
    expect(mesh.geometry.drawRange.count).toBe(before);
    trail.clear();
    expect(trail.drawn).toBe(0);
  });
});

describe('the crescent (ArcFx)', () => {
  it('is one unit strip for every weapon, bent in the shader', () => {
    const geo = buildArcStrip(28), pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i)).toBeGreaterThanOrEqual(0);
      expect(pos.getX(i)).toBeLessThanOrEqual(1);
      expect([0, 1]).toContain(pos.getY(i));
      expect([-1, 0, 1]).toContain(pos.getZ(i));
    }
    const scene = new THREE.Scene(), fx = new ArcFx(scene);
    const meshes = scene.children as THREE.Mesh[];
    expect(new Set(meshes.map((m) => m.geometry)).size).toBe(1);
    expect(fx.crescent).toBe(meshes[0].geometry);
  });

  it('pools eight', () => {
    const scene = new THREE.Scene(), fx = new ArcFx(scene);
    expect(fx.size).toBe(8);
    expect(scene.children.length).toBe(8);
  });

  it('with no arc or band given is the crescent the game always had', () => {
    const { arc, inner, outer } = ARC_DEFAULT;
    // The old geometry: outer radius 1, thickness 0.46 at the middle, 2.3 radians, bulging toward -Z.
    expect(arcPoint(0.5, 1, 0, arc, inner, outer)).toEqual([0, 0, -1]);
    expect(arcPoint(0.5, 0, 0, arc, inner, outer)[2]).toBeCloseTo(-0.54, 9);
    const end = arcPoint(1, 1, 0, arc, inner, outer);
    expect(end[0]).toBeCloseTo(Math.sin(1.15), 9);
    expect(end[2]).toBeCloseTo(-Math.cos(1.15), 9);
    // It tapers to a point at both ends.
    expect(arcPoint(0, 0, 0, arc, inner, outer)[2]).toBeCloseTo(arcPoint(0, 1, 0, arc, inner, outer)[2], 2);
    // The rim's ribbon stands 0.15 either side at the middle.
    expect(arcPoint(0.5, 1, 1, arc, inner, outer)[1]).toBeCloseTo(0.15, 9);
    expect(arcPoint(0.5, 1, -1, arc, inner, outer)[1]).toBeCloseTo(-0.15, 9);
  });

  it('spawn sets the arc, the band and the strength asked for', () => {
    const scene = new THREE.Scene(), fx = new ArcFx(scene);
    const at = new THREE.Vector3(), dir = new THREE.Vector3(0, 0, -1);
    fx.spawn({ origin: at, dir, roll: 0, radius: 4, color: 0xffffff, duration: 0.2, sweep: 1 }, at);
    fx.spawn({ origin: at, dir, roll: 0, radius: 4, color: 0xffffff, duration: 0.2, sweep: 1, arc: 0.9, band: [0.7, 1], opacity: 0.5 }, at);
    const [plain, shaped] = (scene.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]).map((m) => m.material.uniforms);
    expect(plain.uArc.value).toBe(ARC_DEFAULT.arc);
    expect((plain.uBand.value as THREE.Vector2).toArray()).toEqual([ARC_DEFAULT.inner, ARC_DEFAULT.outer]);
    expect(plain.uOpacity.value).toBe(1);
    expect(shaped.uArc.value).toBe(0.9);
    expect((shaped.uBand.value as THREE.Vector2).x).toBeCloseTo(0.7, 6);
    expect(shaped.uOpacity.value).toBe(0.5);
    fx.update(0.1, at);
    expect(shaped.uOpacity.value).toBeLessThan(0.5);
    expect(shaped.uOpacity.value).toBeGreaterThan(0.4);
  });

  it('a crescent covers the cone its class hits: a spear\'s is a sliver, a staff\'s a wide sweep', () => {
    const arcs = Object.fromEntries((Object.keys(MOVE_SETS) as AnimClass[]).map((c) => [c, coneArc(CLASS_STATS[c].cone)]));
    expect(arcs.spear).toBeCloseTo((50 * Math.PI) / 180, 9);
    expect(arcs.staff).toBeCloseTo((150 * Math.PI) / 180, 9);
    expect(arcs.spear).toBeLessThan(arcs.jian);
    expect(arcs.jian).toBeLessThan(arcs.dao);
    expect(arcs.dao).toBeLessThan(arcs.greatsword);
    // Never a degenerate sliver, never past a half circle.
    expect(coneArc(5)).toBe(0.5);
    expect(coneArc(360)).toBe(3);
  });
});
