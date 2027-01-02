/**
 * M2 A7: the Heavy payoffs (data on each art) and the air juggle: a launch, re-lifts that fade,
 * four an airtime, bosses that ignore it, and a rise that always ends under the ceiling.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JUGGLE, airBlow, clampLift, headroomOver, juggleLift } from '../src/combat/impact';
import { SCUFF, Scuffs, scuffOpacity } from '../src/combat/Scuff';
import { CLASS_STATS, type ArtFx } from '../src/combat/weapons/classes';
import { NPC_HEIGHT, NpcBody } from '../src/npc/NpcBody';
import { PathService } from '../src/npc/Pathfinder';
import { Mob } from '../src/npc/monsters/Monsters';
import { JUGGLED } from '../src/npc/realm/roadFoeMath';
import { BlockId } from '../src/voxel/blocks';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const STEP = 1 / 60;
const FLOOR = 4;

/** The highest a point thrown up at `lift` gets, stepped the way a body is (speed first, then place). */
function peak(lift: number, gravity: number = JUGGLE.gravity): number {
  let y = 0, v = lift, top = 0;
  for (let i = 0; i < 600 && (v > 0 || y > 0); i++) {
    v -= gravity * STEP;
    y += v * STEP;
    top = Math.max(top, y);
  }
  return top;
}

/** A flat floor with a slab `gap` voxels over a standing body's head (no slab when `gap` is null). */
function room(gap: number | null) {
  const world = new VoxelWorld(32, 32, 32);
  world.fill(0, 0, 0, 31, FLOOR - 1, 31, BlockId.Stone);
  // (A body is 1.8 tall: its head is 0.2 under the top of the second voxel it stands in.)
  const ceiling = gap === null ? null : FLOOR + 2 + gap;
  if (ceiling !== null) world.fill(0, ceiling, 0, 31, ceiling, 31, BlockId.Stone);
  const body = new NpcBody(world, new PathService(world, { expansionsPerUpdate: 500 }));
  body.placeAt({ x: 12, y: FLOOR, z: 12 });
  for (let i = 0; i < 20; i++) body.update(STEP);
  return { world, body, ceiling };
}

describe('the payoff of each art is a row of data', () => {
  const fx = (cls: keyof typeof CLASS_STATS): ArtFx | undefined => CLASS_STATS[cls].heavy.fx;

  it('every Heavy carries the payoff the plan gives it', () => {
    expect(fx('unarmed')).toEqual({ rings: 1, pop: 1 });
    expect(fx('jian')).toEqual({ quake: 0.06 });
    expect(fx('twin_daggers')).toBeUndefined();
    expect(fx('dao')).toEqual({ dust: 3, launch: { lift: 9, hang: 0.35 } });
    expect(fx('greatsword')).toEqual({ rings: 1, dust: 14, quake: 0.35, scuff: true });
    expect(fx('spear')).toEqual({ dust: 6 });
    expect(fx('staff')).toEqual({ vault: 4.2, rings: 2, dust: 10, pop: 2, quake: 0.18, scuff: true });
  });

  it('only the Rising Cleave launches, and the Overhead Cleave shakes hardest', () => {
    const heavies = Object.values(CLASS_STATS).map((c) => c.heavy);
    expect(heavies.filter((a) => a.fx?.launch).map((a) => a.name)).toEqual(['Rising Cleave']);
    const quakes = heavies.map((a) => a.fx?.quake ?? 0);
    expect(Math.max(...quakes)).toBe(CLASS_STATS.greatsword.heavy.fx!.quake);
    // Cross Cut is the two-hit art: the hit-stop is kept for its second cut.
    expect(CLASS_STATS.twin_daggers.heavy.hits).toBe(2);
  });

  it('a scorching art touches no block it did not already (Ground Pound: block power 0)', () => {
    expect(CLASS_STATS.staff.heavy.blockPower).toBe(0);
    for (const c of Object.values(CLASS_STATS)) if (c.dashArt) expect(c.dashArt.fx).toBeUndefined();
  });
});

describe('juggleLift and clampLift', () => {
  it('re-lifts fade by 0.7 each, from 3.2', () => {
    expect(juggleLift(0)).toBeCloseTo(3.2, 9);
    expect(juggleLift(1)).toBeCloseTo(2.24, 9);
    expect(juggleLift(3)).toBeCloseTo(3.2 * 0.7 ** 3, 9);
    expect(JUGGLE.maxHits).toBe(4);
  });

  it('for every headroom from 0 to 8 the peak of the arc stays under the ceiling', () => {
    const lifts = [juggleLift(0), juggleLift(3), 3.5, 7, 9, 12, 30];
    for (let h = 0; h <= 8 + 1e-9; h += 0.125) {
      for (const lift of lifts) {
        const got = clampLift(lift, h);
        expect(got).toBeGreaterThanOrEqual(0);
        expect(got).toBeLessThanOrEqual(lift);
        expect(peak(got), `lift ${lift} under ${h}`).toBeLessThanOrEqual(Math.max(0, h - JUGGLE.clearance) + 1e-9);
      }
    }
    // With room to spare the lift is left alone; with none there is no rise at all.
    expect(clampLift(9, 8)).toBe(9);
    expect(clampLift(9, 0)).toBe(0);
    expect(clampLift(9, 0.25)).toBe(0);
  });

  it('open sky is no cap, and a downward "lift" lifts nothing', () => {
    expect(clampLift(40, Infinity)).toBe(40);
    expect(clampLift(-3, 2)).toBe(0);
    expect(clampLift(NaN, 2)).toBe(0);
  });

  it('headroom is measured up the column, eight voxels at most', () => {
    const slab = (at: number) => (_x: number, y: number, _z: number) => y === at;
    expect(headroomOver(slab(12), 3.5, 9.8, 3.5)).toBeCloseTo(2.2, 9);
    expect(headroomOver(slab(10), 3.5, 9.8, 3.5)).toBeCloseTo(0.2, 9);
    // The head is inside the ceiling's own voxel: no room.
    expect(headroomOver(slab(9), 3.5, 9.8, 3.5)).toBe(0);
    expect(headroomOver(slab(9 + JUGGLE.scan), 3.5, 9.8, 3.5)).toBeCloseTo(JUGGLE.scan - 0.8, 9);
    expect(headroomOver(slab(10 + JUGGLE.scan), 3.5, 9.8, 3.5)).toBe(Infinity);
    expect(headroomOver(() => false, 0, 0, 0)).toBe(Infinity);
  });
});

describe('what a blow does to a target in the air', () => {
  const launch = { lift: 9, hang: 0.35 };
  const open = { headroom: Infinity };

  it('a launch takes over a standing target and holds it at the top', () => {
    expect(airBlow({ lift: 7, launch, airborne: false, hitsInAir: 0, ...open })).toEqual({ lift: 9, takeover: true, hang: 0.35, hitsInAir: 0 });
  });

  it('four re-lifts, each weaker; the fifth is an ordinary blow with nothing under it', () => {
    let n = 0;
    const lifts: number[] = [];
    for (let i = 0; i < JUGGLE.maxHits; i++) {
      const r = airBlow({ lift: 7, launch, airborne: true, hitsInAir: n, ...open });
      expect(r.takeover).toBe(true);
      expect(r.hang).toBe(0);
      lifts.push(r.lift);
      n = r.hitsInAir;
    }
    expect(n).toBe(4);
    expect(lifts).toEqual([0, 1, 2, 3].map(juggleLift));
    for (let i = 1; i < lifts.length; i++) expect(lifts[i]).toBeLessThan(lifts[i - 1]);
    // The hit's own lift (even a Rising Cleave's 7, or its launch) is not what an airborne target gets.
    expect(airBlow({ lift: 7, launch, airborne: true, hitsInAir: 4, ...open })).toEqual({ lift: 0, takeover: false, hang: 0, hitsInAir: 4 });
    expect(airBlow({ lift: 2, pop: 2, airborne: true, hitsInAir: 9, ...open }).lift).toBe(0);
  });

  it('a boss or a master (reports nothing) ignores the launch and takes the hit\'s own lift', () => {
    expect(airBlow({ lift: 7, launch, airborne: undefined, hitsInAir: 0, ...open })).toEqual({ lift: 7, takeover: false, hang: 0, hitsInAir: 0 });
    // Its own lift is not cut by a ceiling either: that stays the enemy's rule.
    expect(airBlow({ lift: 7, launch, airborne: undefined, hitsInAir: 0, headroom: 0.5 }).lift).toBe(7);
  });

  it('a pop is added to the lift and goes through the ceiling cap', () => {
    expect(airBlow({ lift: 5, pop: 2, airborne: false, hitsInAir: 0, ...open }).lift).toBe(7);
    expect(airBlow({ lift: 5, pop: 2, airborne: undefined, hitsInAir: 0, headroom: 1 }).lift).toBeCloseTo(clampLift(7, 1), 9);
    expect(airBlow({ lift: 5, pop: 2, airborne: false, hitsInAir: 0, headroom: 1 }).takeover).toBe(false);
  });

  it('under a ceiling the launch is cut down and the hang is skipped', () => {
    const low = airBlow({ lift: 7, launch, airborne: false, hitsInAir: 0, headroom: 1 });
    expect(low.lift).toBeCloseTo(clampLift(9, 1), 9);
    expect(low.lift).toBeLessThan(9);
    expect(low.hang).toBe(0);
    // Room enough: the whole launch, and the pause.
    expect(airBlow({ lift: 7, launch, airborne: false, hitsInAir: 0, headroom: 3 }).hang).toBe(0.35);
    // A re-lift is capped the same way.
    expect(airBlow({ lift: 7, airborne: true, hitsInAir: 0, headroom: 0.3 }).lift).toBeCloseTo(clampLift(juggleLift(0), 0.3), 9);
  });

  it('the Feel Tuner\'s knock scale is applied before the cap, never after', () => {
    expect(airBlow({ lift: 7, launch, airborne: false, hitsInAir: 0, scale: 2, ...open }).lift).toBe(18);
    const capped = airBlow({ lift: 7, launch, airborne: false, hitsInAir: 0, scale: 2, headroom: 1.5 });
    expect(peak(capped.lift)).toBeLessThanOrEqual(1.25 + 1e-9);
    expect(airBlow({ lift: 7, airborne: undefined, hitsInAir: 0, scale: 0.5, ...open }).lift).toBe(3.5);
  });
});

describe('a real body, launched', () => {
  it('rises to the arc\'s peak, hangs there for the pause, then falls', () => {
    const { body } = room(null);
    expect(body.onGround).toBe(true);
    expect(body.inAir).toBe(false);
    body.launch(9, 0.35);
    let top = 0, held = 0, landed = -1;
    for (let i = 0; i < 240 && landed < 0; i++) {
      const before = body.position.y;
      body.update(STEP);
      top = Math.max(top, body.position.y - FLOOR);
      if (body.position.y - FLOOR > 0.5 && Math.abs(body.position.y - before) < 1e-6) held += STEP;
      if (i > 5 && body.onGround) landed = (i + 1) * STEP;
    }
    expect(top).toBeGreaterThan(1.2);
    expect(top).toBeLessThanOrEqual(81 / 60 + 1e-6);
    expect(held).toBeGreaterThan(0.33);
    expect(held).toBeLessThan(0.4);
    // Up 0.3 s, held 0.35 s, down 0.3 s.
    expect(landed).toBeGreaterThan(0.85);
    expect(landed).toBeLessThan(1.1);
    expect(body.inAir).toBe(false);
  });

  it('a launch takes the vertical speed over: a falling body goes up again', () => {
    const { body } = room(null);
    body.launch(9);
    for (let i = 0; i < 30; i++) body.update(STEP); // past the top, coming down
    expect(body.velocity.y).toBeLessThan(0);
    expect(body.inAir).toBe(true);
    const y = body.position.y;
    body.launch(juggleLift(0));
    body.update(STEP);
    expect(body.velocity.y).toBeGreaterThan(2);
    expect(body.position.y).toBeGreaterThan(y);
  });

  it('under every ceiling from 0 to 8 voxels over the head, the head stops a quarter voxel short', () => {
    for (let gap = 0; gap <= 8; gap++) {
      const { world, body, ceiling } = room(gap);
      const headroom = headroomOver((x, y, z) => world.isSolid(x, y, z), body.position.x, body.position.y + NPC_HEIGHT, body.position.z);
      // (A slab past the eighth voxel up is out of sight: open sky, and far beyond any launch.)
      if (gap < JUGGLE.scan) expect(headroom).toBeCloseTo(gap + 0.2, 6);
      else expect(headroom).toBe(Infinity);
      const up = airBlow({ lift: 7, launch: { lift: 9, hang: 0.35 }, airborne: false, hitsInAir: 0, headroom });
      body.launch(up.lift, up.hang);
      let top = body.position.y;
      for (let i = 0; i < 120; i++) {
        body.update(STEP);
        top = Math.max(top, body.position.y);
        // A re-lift on the way: capped from wherever the body is now.
        if (i === 12 && body.inAir) {
          const room2 = headroomOver((x, y, z) => world.isSolid(x, y, z), body.position.x, body.position.y + NPC_HEIGHT, body.position.z);
          body.launch(airBlow({ lift: 7, airborne: true, hitsInAir: 0, headroom: room2 }).lift);
        }
      }
      // (With less than the clearance to begin with, it does not leave the ground at all.)
      expect(top - FLOOR, `ceiling ${gap} over the head`).toBeLessThanOrEqual(Math.max(0, gap + 0.2 - JUGGLE.clearance) + 1e-6);
      expect(top + NPC_HEIGHT).toBeLessThan(ceiling!);
      if (gap >= 2) expect(top - FLOOR).toBeGreaterThan(1.2);
    }
  });
});

describe('who can be sent up', () => {
  // (A monster carries a name plate drawn on a canvas: a blank one will do here.)
  beforeAll(() => {
    const ctx2d = new Proxy({}, { get: (_t, key) => (key === 'measureText' ? () => ({ width: 0 }) : () => undefined), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
  });
  afterAll(() => vi.unstubAllGlobals());

  const mob = (kind: 'goblin' | 'slime' | 'guardian') => {
    const { world, body } = room(null);
    void world;
    return new Mob(1, kind, body, { x: 12, y: FLOOR, z: 12 }, 0);
  };

  it('the Stone Guardian never reports being airborne; a goblin and a slime do', () => {
    expect(mob('guardian').airborne).toBeUndefined();
    expect(mob('goblin').airborne).toBe(false);
    expect(mob('slime').airborne).toBe(false);
  });

  it('a launch sends a goblin up and leaves the Guardian where it stands', () => {
    const up = new THREE.Vector3(0, 9, 0);
    const g = mob('goblin');
    g.takeDamage(10, { impulse: up, air: { hang: 0.35 }, weight: 'heavy', source: 'player' });
    for (let i = 0; i < 12; i++) g.body.update(STEP);
    expect(g.airborne).toBe(true);
    expect(g.body.position.y).toBeGreaterThan(FLOOR + 0.9);
    const boss = mob('guardian');
    boss.takeDamage(10, { impulse: up, air: { hang: 0.35 }, weight: 'heavy', source: 'player' });
    for (let i = 0; i < 12; i++) boss.body.update(STEP);
    expect(boss.body.position.y).toBeCloseTo(FLOOR, 3);
  });

  it('on the road: the rank and file, not the boar or the elder', () => {
    expect(JUGGLED).toEqual({ bandit: true, acolyte: true, wolf: true, elder: false, boar: false });
  });
});

describe('scorch marks', () => {
  it('lie on the ground, fade over their last seconds and are gone by the end', () => {
    const scene = new THREE.Scene();
    const s = new Scuffs(scene);
    expect(scene.children.length).toBe(SCUFF.pool);
    expect(s.live).toBe(0);
    s.add(new THREE.Vector3(10, 5, 10), 1.5);
    expect(s.live).toBe(1);
    const m = scene.children.find((c) => c.visible) as THREE.Mesh;
    expect(m.position.y).toBeGreaterThan(5);
    expect(m.position.y).toBeLessThan(5.1);
    expect(m.scale.x).toBe(1.5);
    s.update(SCUFF.life - SCUFF.fade);
    expect(s.live).toBe(1);
    s.update(SCUFF.fade / 2);
    expect((m.material as THREE.ShaderMaterial).uniforms.uOpacity.value).toBeCloseTo(SCUFF.opacity / 2, 6);
    s.update(SCUFF.fade);
    expect(s.live).toBe(0);
  });

  it('the pool is bounded: a seventh mark takes the oldest, and clear() wipes them', () => {
    const s = new Scuffs(new THREE.Scene());
    for (let i = 0; i < SCUFF.pool + 3; i++) s.add(new THREE.Vector3(i, 5, 0), 1);
    expect(s.live).toBe(SCUFF.pool);
    s.clear();
    expect(s.live).toBe(0);
    expect(scuffOpacity(0)).toBe(SCUFF.opacity);
    expect(scuffOpacity(SCUFF.life)).toBe(0);
    expect(scuffOpacity(-1)).toBe(0);
  });
});
