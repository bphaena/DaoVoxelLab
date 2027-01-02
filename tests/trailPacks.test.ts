/**
 * The beast packs on the dojo trail, on the ground (M2 plan §6.3): `TrailPacks` against a real
 * realm sim and a field of bodies that keeps `RoadFoes`' rules: one budget for every road foe,
 * and an ambush party takes what it needs first.
 */
import { describe, expect, it } from 'vitest';
import { WorldBridge } from '../src/bridge';
import type { Cell } from '../src/npc/Pathfinder';
import { FOES, ROAD_FOES } from '../src/npc/realm/roadFoeMath';
import { PACK_OUT, TrailPacks, clearText, packPosts, type PackField, type PackPost } from '../src/npc/realm/TrailPacks';
import { TRAIL_PACKS, TRAIL_RULES, createWorldSim } from '../src/sim/world';
import type { PackFoe, WorldSim } from '../src/sim/world';

const DAY = 1440;
/** A trail like the built one: 68 steps, climbing north from (270, 255). */
const TRAIL: Cell[] = Array.from({ length: 68 }, (_, i) => ({ x: 270 + (i > 30 ? 8 : Math.floor(i / 4)), y: 9, z: 255 - i }));

interface Body { pack: number; member: number; kind: PackFoe; at: Cell }

/** Bodies as `RoadFoes` keeps them: `maxFoes` in all, ambush parties counted in the same number. */
class Field implements PackField {
  bodies: Body[] = [];
  /** Bodies an ambush party has on the road. */
  party = 0;
  dismissed: number[] = [];
  free = () => ROAD_FOES.maxFoes - this.party - this.bodies.length;
  has = (pack: number, member: number) => this.bodies.some((b) => b.pack === pack && b.member === member);
  spawn = (pack: number, member: number, post: PackPost, kind: PackFoe) => {
    if (this.free() <= 0) return false;
    this.bodies.push({ pack, member, kind, at: post.stand[member % post.stand.length] });
    return true;
  };
  dismiss = (pack: number) => {
    this.dismissed.push(pack);
    this.bodies = this.bodies.filter((b) => b.pack !== pack);
  };
  /** An ambush goes live with `n` fighters: idle bodies at a post give up theirs (`RoadFoes.claim`). */
  ambush(n: number): void {
    this.party = n;
    while (this.free() < 0 && this.bodies.length > 0) this.bodies.pop();
  }
  kill(tp: TrailPacks, pack: number, member: number): void {
    this.bodies = this.bodies.filter((b) => !(b.pack === pack && b.member === member));
    tp.fell(pack, member);
  }
}

function scene(seed = 4) {
  const world: WorldSim = createWorldSim({ seed });
  const wb = new WorldBridge(world);
  const field = new Field();
  const toasts: string[] = [];
  const tp = new TrailPacks({ world: () => world, trail: TRAIL, field, cleared: (i) => wb.packCleared(i), toast: (t) => void toasts.push(t) });
  const at = (pack: number) => tp.posts[pack].center;
  /** Stand at a pack's post until nothing more appears. */
  const visit = (pack: number, passes = 8) => {
    for (let i = 0; i < passes; i++) tp.stream(at(pack).x + 0.5, at(pack).z + 0.5);
  };
  const wipe = (pack: number) => {
    for (const b of field.bodies.filter((x) => x.pack === pack)) field.kill(tp, pack, b.member);
  };
  return { world, wb, field, toasts, tp, at, visit, wipe };
}

describe('where the packs stand', () => {
  it('a third of the way, half way and twenty steps short of the gate, each with room for its members', () => {
    const posts = packPosts(TRAIL);
    expect(posts.map((p) => TRAIL.findIndex((c) => c.z === p.center.z))).toEqual([22, 34, 47]);
    for (let i = 0; i < posts.length; i++) {
      expect(posts[i].stand.length).toBeGreaterThanOrEqual(TRAIL_PACKS[i].foes.length);
      for (const s of posts[i].stand) expect(TRAIL.some((c) => c.x === s.x && c.z === s.z), 'on the trail').toBe(true);
    }
    expect(packPosts([])).toEqual([]);
  });

  it('a world without the trail has no packs and streams nothing', () => {
    const world = createWorldSim({ seed: 4 });
    const field = new Field();
    const tp = new TrailPacks({ world: () => world, trail: [], field, cleared: () => ({ cleared: false, standing: 0 }) });
    tp.stream(270, 233);
    expect(tp.posts).toEqual([]);
    expect(field.bodies).toEqual([]);
  });
});

describe('a pack comes out when the player is near and it is due', () => {
  it('nothing beyond sixty voxels; inside, the whole pack, one body a pass', () => {
    const s = scene();
    const c = s.at(0);
    s.tp.stream(c.x + 0.5, c.z + 0.5 + TRAIL_RULES.range + 1);
    expect(s.field.bodies).toHaveLength(0);
    s.tp.stream(c.x + 0.5, c.z + 0.5 + TRAIL_RULES.range - 1);
    expect(s.field.bodies.filter((b) => b.pack === 0)).toHaveLength(1);
    expect(s.tp.active(0)).toBe(true);
    s.visit(0);
    expect(s.field.bodies.filter((b) => b.pack === 0).map((b) => b.kind)).toEqual(['wolf', 'wolf', 'wolf']);
    s.visit(0);
    expect(s.field.bodies.filter((b) => b.pack === 0), 'never more than the pack').toHaveLength(3);
  });

  it('the packs are wolves and boars from the road foes, the nearest pack fills first, and the budget holds', () => {
    const s = scene();
    const mid = s.at(1);
    for (let i = 0; i < 12; i++) s.tp.stream(mid.x + 0.5, mid.z + 0.5);
    expect(s.field.bodies.map((b) => `${b.pack}:${b.kind}`)).toEqual(['1:boar', '0:wolf', '0:wolf', '0:wolf', '2:wolf', '2:wolf']);
    // Seven beasts in the table, six bodies in the scene: the nearest pack first, and the last beast waits for a slot.
    expect(TRAIL_PACKS.reduce((n, p) => n + p.foes.length, 0)).toBe(7);
    expect(s.field.free()).toBe(0);
    for (const p of TRAIL_PACKS) for (const k of p.foes) expect(FOES[k].brain).toBe(k === 'wolf' ? 'melee' : 'charger');
  });

  it('walking away takes the bodies back, and a pack left half beaten has re-formed', () => {
    const s = scene();
    s.visit(0);
    s.field.kill(s.tp, 0, 1);
    const mine = () => s.field.bodies.filter((b) => b.pack === 0);
    expect(mine()).toHaveLength(2);
    const c = s.at(0);
    s.tp.stream(c.x + 0.5, c.z + 0.5 + TRAIL_RULES.range + 5);
    expect(mine(), 'still inside the outer range').toHaveLength(2);
    s.tp.stream(c.x + 0.5, c.z + 0.5 + PACK_OUT + 1);
    expect(s.field.bodies).toHaveLength(0);
    expect(s.field.dismissed).toContain(0);
    expect(s.tp.active(0)).toBe(false);
    s.visit(0);
    expect(s.field.bodies.filter((b) => b.pack === 0)).toHaveLength(3);
    expect(s.world.state.wilds.packs[0].clearedDay).toBe(-1);
  });
});

describe('clearing a pack', () => {
  it('the last one down reports it, once; the pack is gone for three days and then back', () => {
    const s = scene();
    s.visit(1);
    expect(s.field.bodies.filter((b) => b.pack === 1)).toHaveLength(1);
    s.wipe(1);
    expect(s.tp.stats.cleared).toBe(1);
    expect(s.toasts).toEqual(['TRAIL CLEARED · THE MIDDLE BEND']);
    const day = Math.floor(s.world.state.minute / DAY) + 1;
    expect(s.world.state.wilds.packs[1].clearedDay).toBe(day);
    s.tp.fell(1, 0);
    expect(s.tp.stats.cleared).toBe(1);
    // The same day and the next two: nothing at the bend, however long the player stands there.
    for (let d = 0; d < TRAIL_RULES.respawnDays; d++) {
      s.visit(1);
      expect(s.field.bodies.filter((b) => b.pack === 1), `day +${d}`).toHaveLength(0);
      s.world.tick(DAY);
    }
    // It is due again, but the other two packs came out while the player stood here and hold all six bodies.
    s.visit(1);
    expect(s.tp.active(1)).toBe(true);
    expect(s.field.free()).toBe(0);
    expect(s.field.bodies.filter((b) => b.pack === 1), 'waits for a slot').toHaveLength(0);
    s.field.kill(s.tp, 0, 0);
    s.visit(1);
    expect(s.field.bodies.filter((b) => b.pack === 1)).toHaveLength(1);
    s.wipe(1);
    expect(s.tp.stats.cleared).toBe(2);
  });

  it('two of three is not a clear', () => {
    const s = scene();
    s.visit(0, 3);
    s.field.kill(s.tp, 0, 0);
    s.field.kill(s.tp, 0, 2);
    expect(s.tp.stats.cleared).toBe(0);
    expect(s.world.state.wilds.packs[0].clearedDay).toBe(-1);
    s.field.kill(s.tp, 0, 1);
    expect(s.tp.stats.cleared).toBe(1);
  });

  it('is worth standing to a disciple of the school and nothing to anyone else, and nothing is banked', () => {
    const s = scene();
    s.visit(1);
    s.wipe(1);
    expect(s.world.state.player.schools).toEqual({});
    s.wb.joinSchool('cloud_crane');
    expect(s.world.state.player.schools.cloud_crane.standing, 'the clear before joining counts for nothing').toBe(0);
    s.visit(0, 3);
    s.wipe(0);
    expect(s.world.state.player.schools.cloud_crane.standing).toBe(TRAIL_RULES.standing);
    expect(s.toasts).toEqual(['TRAIL CLEARED · THE MIDDLE BEND', 'TRAIL CLEARED · LOWER WOOD · +2 STANDING · CLOUD-CRANE MARTIAL SCHOOL']);
    expect(clearText('Below the gate', 0, 'Cloud-Crane Martial School')).toBe('TRAIL CLEARED · BELOW THE GATE');
  });

  it('drops nothing: no coin and no goods move, and the books balance', () => {
    const s = scene();
    s.world.tick(2 * DAY);
    const before = s.world.audit();
    const pack = JSON.stringify(s.world.state.player.pack);
    for (let i = 0; i < TRAIL_PACKS.length; i++) {
      s.visit(i);
      s.wipe(i);
    }
    expect(s.tp.stats.cleared).toBe(3);
    const after = s.world.audit();
    expect(after.balanced).toBe(true);
    expect(after.coinTotal).toBe(before.coinTotal);
    expect(JSON.stringify(s.world.state.player.pack)).toBe(pack);
  });
});

describe('the budget is shared with ambushes, and an ambush goes first', () => {
  it('a party on the road leaves a pack only the slots it does not use', () => {
    const s = scene();
    s.field.ambush(5);
    s.visit(0);
    expect(s.field.bodies).toHaveLength(1);
    expect(s.tp.active(0), 'the pack is out, waiting for room').toBe(true);
    s.field.ambush(0);
    s.visit(0);
    expect(s.field.bodies.filter((b) => b.pack === 0)).toHaveLength(3);
  });

  it('an ambush going live takes a pack\'s bodies; the pack comes back when the fight is over, less its dead', () => {
    const s = scene();
    s.visit(0);
    s.field.kill(s.tp, 0, 0);
    expect(s.field.bodies.filter((b) => b.pack === 0)).toHaveLength(2);
    s.field.ambush(ROAD_FOES.maxFoes);
    expect(s.field.bodies).toHaveLength(0);
    s.visit(0);
    expect(s.field.bodies, 'no room while the party fights').toHaveLength(0);
    expect(s.tp.stats.cleared, 'a body taken away is not a kill').toBe(0);
    s.field.ambush(0);
    s.visit(0);
    expect(s.field.bodies.filter((b) => b.pack === 0).map((b) => b.member).sort()).toEqual([1, 2]);
    s.wipe(0);
    expect(s.tp.stats.cleared).toBe(1);
  });
});

describe('a pack never touches a cart', () => {
  it('a realm whose packs are cleared every time they come back runs its roads exactly as one where nobody goes near', () => {
    const quiet = createWorldSim({ seed: 6 });
    const s = scene(6);
    for (let d = 0; d < 30; d++) {
      quiet.tick(DAY);
      s.world.tick(DAY);
      for (let i = 0; i < TRAIL_PACKS.length; i++) {
        s.visit(i);
        s.wipe(i);
      }
    }
    expect(s.tp.stats.cleared).toBe(30);
    expect(JSON.stringify(s.world.state.caravans)).toBe(JSON.stringify(quiet.state.caravans));
    expect(JSON.stringify(s.world.state.camps)).toBe(JSON.stringify(quiet.state.camps));
    expect(JSON.stringify(s.world.state.ambushes)).toBe(JSON.stringify(quiet.state.ambushes));
    expect(s.world.state.stats).toEqual(quiet.state.stats);
    expect(s.world.hash(), 'only the packs\' own record differs').not.toBe(quiet.hash());
  });

  it('in the scene a pack is a group at its post: it fights the player, tells no camp, and an ambush may take its bodies', () => {
    const raw = import.meta.glob('../src/npc/realm/{RoadFoes,TrailPacks}.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const foes = raw['../src/npc/realm/RoadFoes.ts'], packs = raw['../src/npc/realm/TrailPacks.ts'];
    // The pack's bodies are garrison bodies with no camp...
    expect(foes).toMatch(/new Garrison\(-1, post, pack\)/);
    expect(foes).toMatch(/const foe = this\.spawn\(kind, -1, null, cell\);\s+foe\.garrison = g;/);
    // ...a garrison engages the player and nothing else...
    const step = foes.slice(foes.indexOf('private stepGarrison('), foes.indexOf('// ------------------------------------------------------------------ one foe, one frame'));
    expect([...step.matchAll(/this\.engage\(foe, '(\w+)'/g)].map((m) => m[1])).toEqual(['player']);
    expect(step).toMatch(/if \(g\.camp >= 0\) this\.realm\.world\.report\(\{ type: 'campAssaulted'/);
    // ...a live ambush evicts garrison bodies to make room...
    const claim = foes.slice(foes.indexOf('private claim('), foes.indexOf('private begin('));
    expect(claim).toMatch(/if \(x\.garrison && !x\.garrison\.engaged\) this\.remove\(x\);/);
    // ...a dead pack beast is reported to the pack, not to the realm's camps...
    const fell = foes.slice(foes.indexOf('private fell('), foes.indexOf('// ------------------------------------------------------------------ streaming'));
    expect(fell.indexOf('this.onPackFoeDown?.(')).toBeGreaterThan(0);
    expect(fell.indexOf('this.onPackFoeDown?.(')).toBeLessThan(fell.indexOf("type: 'foeSlain'"));
    // ...and the pack's own file knows no cart, no caravan view and no renderer.
    expect(packs).not.toMatch(/from 'three'|CaravanView|caravans\b/);
  });
});
