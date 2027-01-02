import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAKE_ISSUES, CHANNEL_COUNT, MOVES, outOfLimits, qRot, sampleArray } from '../src/combat/anim';
import { createTuning } from '../src/tuning';
import { PlayerAvatar } from '../src/player/PlayerAvatar';
import { PlayerState } from '../src/player/PlayerState';
import { ENTITIES, sculptBone, trianglesOf } from '../src/voxel/entities';
import {
  CLIPS, CLIP_IDS, LOOT_SPOUT, MARTIAL_PROPS, MartialFigure, RELICS, RELIC_IDS, RELIC_REST, bossTrophyPlinth, buildRelic, clipClock, clipLength,
  groundAt, groundFrame, lootFountainBasin, loopSeconds,
} from '../src/voxel/martialExtras';
import { PROPS, propGeometry } from '../src/voxel/props';
import { buildGrid } from '../src/voxel/props/schema';

const STEPS = 240;
const ticks = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
const joints = (id: (typeof CLIP_IDS)[number], t: number): Float64Array => { const a = new Float64Array(CHANNEL_COUNT); sampleArray(CLIPS[id].move, t, a); return a; };
const furthest = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])));
const cellGlow = (id: (typeof RELIC_IDS)[number]): number => {
  let sum = 0;
  for (const b of RELICS[id].bones) sculptBone(b)?.forEach((_x, _y, _z, c) => { sum += c.glow; });
  return sum;
};

describe('boss technique relics', () => {
  it('are the six asked for, under ids nothing else uses', () => {
    expect(RELIC_IDS).toHaveLength(6);
    expect(new Set(RELIC_IDS).size).toBe(6);
    for (const id of RELIC_IDS) {
      expect(RELICS[id].id).toBe(id);
      expect(RELICS[id].boss).not.toBe('');
      expect(ENTITIES.some((e) => e.id === id)).toBe(false);
    }
  });

  it.each(RELIC_IDS)('%s stays under 1,400 triangles, glows a little, and is jointed', (id) => {
    const n = trianglesOf(RELICS[id].bones);
    expect(n).toBeGreaterThan(600);
    expect(n).toBeLessThan(1400);
    expect(cellGlow(id)).toBeLessThan(30);
    expect(RELICS[id].bones.filter((b) => b.motion).length).toBeGreaterThan(2);
  });

  it.each(RELIC_IDS)('%s hovers and turns gently, and never touches the spot under it', (id) => {
    const rig = buildRelic(id), hover = rig.root.getObjectByName('hover')!, heights: number[] = [], box = new THREE.Box3();
    expect(hover).toBeDefined();
    const facing = hover.quaternion.clone();
    let last = facing.clone();
    for (let i = 0; i <= 48; i++) {
      rig.update(i / 6);
      rig.root.updateMatrixWorld(true);
      heights.push(hover.position.y);
      expect(hover.quaternion.angleTo(last)).toBeLessThan(0.35);
      last = hover.quaternion.clone();
      box.setFromObject(rig.root, true);
      expect(box.min.y).toBeGreaterThan(0.02);
      // It fits over the plinth (2 wide) with room for its orbiting bits.
      expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)).toBeLessThan(1.4);
    }
    const bob = Math.max(...heights) - Math.min(...heights);
    expect(bob).toBeGreaterThan(0.03);
    expect(bob).toBeLessThan(0.2);
    rig.update(2);
    expect(hover.quaternion.angleTo(facing)).toBeGreaterThan(0.2);
  });

  it('puts the same relic in the same place at the same time', () => {
    const a = buildRelic('white_ape_sutra'), b = buildRelic('white_ape_sutra');
    a.update(9); a.update(3.3); b.update(3.3);
    a.root.updateMatrixWorld(true); b.root.updateMatrixWorld(true);
    const at = (r: typeof a): number[] => { const out: number[] = []; r.root.traverse((o) => out.push(...o.matrixWorld.elements)); return out; };
    expect(at(a)).toEqual(at(b));
  });
});

describe('reward props', () => {
  it('are the two asked for, under ids nothing else uses', () => {
    expect(MARTIAL_PROPS.map((p) => p.id)).toEqual(['loot_fountain_basin', 'boss_trophy_plinth']);
    for (const p of MARTIAL_PROPS) expect(PROPS.some((q) => q.id === p.id)).toBe(false);
  });

  it.each(MARTIAL_PROPS.map((p) => [p.id, p] as const))('%s fills its box, builds the same twice, and glows only a little', (_id, def) => {
    const g = buildGrid(def), { x: w, y: h, z: d } = g.dims, lo = [w, h, d], hi = [-1, -1, -1];
    for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      if (g.cells[x + w * (z + d * y)] < 0) continue;
      [x, y, z].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
    }
    expect(lo).toEqual([0, 0, 0]);
    expect(hi).toEqual([w - 1, h - 1, d - 1]);
    expect(buildGrid(def).cells).toEqual(g.cells);
    const lit = g.glow.filter((v) => v > 0).length;
    expect(lit > 0).toBe(def.emissive === true);
    expect(lit).toBeLessThan(24);
    const tris = propGeometry(def).index!.count / 3;
    expect(tris).toBeGreaterThan(50);
    expect(tris).toBeLessThan(4000);
  });

  it('puts the spent fountain out without moving a stone', () => {
    const awake = buildGrid(lootFountainBasin), spent = buildGrid(lootFountainBasin, 'spent');
    expect(spent.dims).toEqual(awake.dims);
    expect(spent.glow.some((v) => v > 0)).toBe(false);
  });

  it('leaves the spout and the relic rest open to the sky', () => {
    for (const [def, at] of [[lootFountainBasin, LOOT_SPOUT], [bossTrophyPlinth, RELIC_REST]] as const) {
      const g = buildGrid(def);
      for (let y = at.y; y < g.dims.y; y++) expect(g.cells[at.x + g.dims.x * (at.z + g.dims.z * y)]).toBe(-1);
      expect(g.cells[at.x + g.dims.x * (at.z + g.dims.z * (at.y - 1))]).not.toBe(-1);
    }
  });
});

describe('martial and cultivation clips', () => {
  it('bake the six asked for without one issue', () => {
    expect(CLIP_IDS).toEqual(['meditate_lotus', 'breakthrough_surge', 'grapple_slingshot', 'kinetic_slash_peak', 'martial_salute_fist_palm', 'victory_flourish']);
    expect(BAKE_ISSUES).toEqual([]);
    for (const id of CLIP_IDS) expect(Object.keys(MOVES)).not.toContain(id);
  });

  it.each(CLIP_IDS)('%s keeps every joint in its limits and every foot in reach', (id) => {
    for (const t of ticks) {
      expect(outOfLimits(joints(id, t), 1e-6)).toEqual([]);
      const g = groundAt(CLIPS[id], t);
      expect(g.rise).toBeGreaterThanOrEqual(0);
      for (const f of [g.footL, g.footR]) expect(f.y).toBeGreaterThanOrEqual(0);
    }
  });

  it.each(CLIP_IDS)('%s moves without a jump, in position or in speed', (id) => {
    const c = CLIPS[id], e = 1e-6;
    for (const k of c.move.times.slice(1, -1)) {
      const a = joints(id, k - e), m = joints(id, k), b = joints(id, k + e);
      expect(furthest(a, b)).toBeLessThan(1e-3);
      a.forEach((_, i) => expect(Math.abs((b[i] - m[i]) - (m[i] - a[i])) / e).toBeLessThan(0.05));
    }
  });

  it('snaps into the contact and then holds it', () => {
    for (const id of ['breakthrough_surge', 'kinetic_slash_peak', 'martial_salute_fist_palm', 'victory_flourish'] as const) {
      const c = CLIPS[id], back = (s: number): number => furthest(joints(id, c.contact), joints(id, c.contact + s / c.seconds));
      expect(back(-0.05), `${id} in the last 50 ms`).toBeGreaterThan(0.5);
      expect(back(0.15), `${id} 150 ms on`).toBeLessThan(0.25);
      expect(c.stop).toBeGreaterThan(0.05);
    }
  });

  it('closes its loops, and ends the others where the body can be let go', () => {
    for (const id of CLIP_IDS) {
      const c = CLIPS[id];
      if (c.loop) {
        expect(furthest(joints(id, c.loop[0]), joints(id, c.loop[1])), id).toBeLessThan(1e-6);
        const a = groundAt(c, c.loop[0]), b = groundAt(c, c.loop[1]);
        expect(b.rise).toBeCloseTo(a.rise, 6);
        expect(b.turn).toBeCloseTo(a.turn, 6);
      }
      const end = groundAt(c, 1);
      expect(end.rise).toBeCloseTo(0, 6);
      expect(Math.abs(Math.sin(end.turn / 2)) + Math.abs(Math.sin(end.flip / 2))).toBeLessThan(1e-6);
    }
    expect(CLIP_IDS.filter((id) => CLIPS[id].loop)).toEqual(['meditate_lotus', 'grapple_slingshot']);
  });

  it('stands still at the contact for the length of the stop, and goes round its loop', () => {
    const slash = CLIPS.kinetic_slash_peak, at = slash.contact * slash.seconds;
    expect(clipClock(slash, at - 0.01).frozen).toBe(false);
    for (const s of [0.01, slash.stop / 2, slash.stop - 0.01]) expect(clipClock(slash, at + s)).toEqual({ t: slash.contact, frozen: true });
    expect(clipClock(slash, clipLength(slash)).t).toBe(1);
    for (const id of CLIP_IDS) for (const rounds of [1, 3]) {
      const c = CLIPS[id], long = clipLength(c, rounds);
      let steps = 0, last = 0;
      for (let s = 0; s < long; s += 1 / 120) { const { t } = clipClock(c, s, rounds); if (t < last) steps++; last = t; }
      expect(steps, `${id} x${rounds}`).toBe(c.loop ? rounds - 1 : 0);
      expect(clipClock(c, long, rounds).t).toBeCloseTo(1, 6);
      expect(long - clipLength(c)).toBeCloseTo((rounds - 1) * loopSeconds(c), 9);
    }
  });

  it('goes where it says: the surge and the lotus rise, the slash travels, the salute stays put', () => {
    const high = (id: (typeof CLIP_IDS)[number]): number => Math.max(...ticks.map((t) => groundAt(CLIPS[id], t).rise));
    expect(high('meditate_lotus')).toBeGreaterThan(0.2);
    expect(high('breakthrough_surge')).toBeGreaterThan(0.8);
    expect(groundAt(CLIPS.kinetic_slash_peak, 1).go[1]).toBeCloseTo(-1.7, 6);
    expect(high('martial_salute_fist_palm')).toBe(0);
    expect(groundAt(CLIPS.martial_salute_fist_palm, 1).go).toEqual([0, 0]);
  });
});

describe('the clips on the game\'s own avatar', () => {
  const stage = (): { avatar: PlayerAvatar; figure: MartialFigure; before: string[] } => {
    const state = new PlayerState();
    state.onGround = true;
    state.mode = 'ground';
    const avatar = new PlayerAvatar({ scene: new THREE.Scene(), tuning: createTuning(), voxel: { fx: { burst() {} } } } as never, state);
    // (The avatar splits its own sleeves at the elbow the first time anything is held.)
    const look = { dt: 1 / 60, time: 0, visualYOffset: 0, fade: 1, facingLook: false, steering: false, cameraRoll: 0 };
    for (const m of [CLIPS.martial_salute_fist_palm.move, null]) { avatar.hold(m, 0); for (let i = 0; i < 40; i++) avatar.update(look); }
    const before = tree(avatar);
    return { avatar, figure: new MartialFigure(avatar, { scabbard: true }), before };
  };
  const tree = (a: PlayerAvatar): string[] => { const out: string[] = []; a.root.traverse((o) => out.push(`${o.type}:${o.visible}:${o.children.length}`)); return out; };
  const frame = (a: PlayerAvatar, f: MartialFigure): void => {
    a.update({ dt: 1 / 60, time: 0, visualYOffset: 0, fade: 1, facingLook: false, steering: false, cameraRoll: 0 });
    f.settle();
  };

  it('plants the feet where the ground track says', () => {
    const { avatar, figure } = stage(), box = new THREE.Box3();
    for (const id of CLIP_IDS) {
      const c = CLIPS[id];
      for (const t of [0, c.contact, 1]) {
        figure.stand(c, t);
        for (let i = 0; i < 40; i++) { figure.stand(c, t); frame(avatar, figure); }
        const g = groundAt(c, t), f = groundFrame(g);
        for (const [hip, foot] of [[avatar.hinges.legL, g.footL], [avatar.hinges.legR, g.footR]] as const) {
          const want = new THREE.Vector3(...qRot(f.q, [foot.x, foot.y, foot.z])).add(new THREE.Vector3(...f.at));
          box.setFromObject(hip.children.at(2)!.children.at(-1) ?? hip, true);
          expect(box.distanceToPoint(avatar.root.localToWorld(want)), `${id} at ${t}`).toBeLessThan(0.14);
        }
      }
    }
  });

  it('puts the sword away at the end of the flourish, and takes it out again', () => {
    const { avatar, figure } = stage(), sword = new THREE.Group();
    avatar.gripR.add(sword);
    const c = CLIPS.victory_flourish;
    for (let i = 0; i < 40; i++) { figure.stand(c, c.sheathe! - 1e-4); frame(avatar, figure); }
    expect(sword.parent).toBe(avatar.gripR);
    const held = sword.getWorldPosition(new THREE.Vector3());
    figure.stand(c, c.sheathe! + 1e-4); frame(avatar, figure);
    expect(sword.parent).not.toBe(avatar.gripR);
    expect(held.distanceTo(sword.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.6);
    figure.stand(c, 0); frame(avatar, figure);
    expect(sword.parent).toBe(avatar.gripR);
  });

  it('plays to the end, lets go, and gives the avatar its own body back', () => {
    const { avatar, figure, before } = stage();
    figure.play(CLIPS.martial_salute_fist_palm);
    let n = 0;
    while (figure.advance(1 / 60)) { frame(avatar, figure); if (++n > 600) break; }
    expect(n / 60).toBeCloseTo(clipLength(CLIPS.martial_salute_fist_palm), 1);
    expect(figure.playing).toBeNull();
    for (let i = 0; i < 40; i++) frame(avatar, figure);
    figure.dispose();
    expect(tree(avatar)).toEqual(before);
  });
});

describe('purity', () => {
  it('only the rig touches three.js, and nothing touches the clock, the dice or the page', () => {
    const files = import.meta.glob('../src/voxel/martialExtras/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(6);
    for (const [file, text] of Object.entries(files)) {
      if (!file.endsWith('/rig.ts')) expect(text, file).not.toMatch(/from 'three'/);
      expect(text, file).not.toMatch(/Math\.random|Date\.now|performance\.|document\.|window\./);
    }
  });
});
