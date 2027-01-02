/**
 * A combat kit without a renderer: a real `PlayerState` under a toy physics step (gravity and a
 * flat floor), recording doubles for everything a technique can touch. Used to frame-step a cast
 * and read back exactly what it did.
 */
import * as THREE from 'three';
import { PlayerState } from '../../src/player/PlayerState';
import { DEFAULT_TUNING } from '../../src/tuning';
import type { CombatTarget, DamageInfo, GameContext } from '../../src/types';
import { Counters } from '../../src/combat/Counters';
import type { CombatKit } from '../../src/combat/kit';

export interface Dealt {
  who: string;
  amount: number;
  crit: boolean;
  impulse: [number, number, number] | null;
  from: [number, number, number] | null;
  source: string | undefined;
  weight: string | undefined;
  strain: number | undefined;
}

export interface FakeCombat {
  kit: CombatKit;
  state: PlayerState;
  floor: number;
  dealt: Dealt[];
  spawned: Record<string, unknown>[];
  chips: [number, number, number, number][];
  cuts: { range: number; cos: number }[];
  slams: { at: [number, number, number]; radius: number }[];
  explosions: { radius: number; removed: number }[];
  toasts: string[];
  plays: { move: unknown; seconds: number }[];
  braces: number[];
  teleports: [number, number, number][];
  trace: [number, number, number][];
  target(label: string, x: number, y: number, z: number, hitRadius?: number): CombatTarget;
  /** One frame: `update(dt)` of the thing under test, then the toy physics. */
  step(dt: number, update: (dt: number) => void): void;
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const v3 = (v: { x: number; y: number; z: number } | undefined | null): [number, number, number] | null => (v ? [r4(v.x), r4(v.y), r4(v.z)] : null);

export function fakeCombat(opts: { floor?: number; swordMult?: number; walls?: (x: number, y: number, z: number) => boolean } = {}): FakeCombat {
  const floor = opts.floor ?? 10;
  const state = new PlayerState();
  state.position.set(0, floor, 0);
  state.onGround = true;
  state.hp = state.maxHp;
  state.qi = state.maxQi;
  const f: FakeCombat = {
    kit: null as unknown as CombatKit, state, floor,
    dealt: [], spawned: [], chips: [], cuts: [], slams: [], explosions: [], toasts: [], plays: [], braces: [], teleports: [], trace: [],
    target(label, x, y, z, hitRadius = 0.6) {
      const t = {
        position: new THREE.Vector3(x, y, z), hitRadius, alive: true, faction: 'monster', hostile: true, label,
        takeDamage(amount: number, info?: DamageInfo) {
          f.dealt.push({
            who: label, amount: r4(amount), crit: !!info?.crit, impulse: v3(info?.impulse), from: v3(info?.from),
            source: info?.source, weight: info?.weight, strain: info?.strain,
          });
        },
      } as unknown as CombatTarget;
      targets.push(t);
      return t;
    },
    step(dt, update) {
      update(dt);
      if (!state.onGround) state.velocity.y -= 30 * dt;
      state.position.addScaledVector(state.velocity, dt);
      if (state.position.y <= floor) {
        state.position.y = floor;
        if (state.velocity.y < 0) state.velocity.y = 0;
        state.onGround = true;
      } else state.onGround = false;
      // Ground friction, so a lunge stops.
      if (state.onGround) state.velocity.multiplyScalar(Math.max(0, 1 - 8 * dt)).setY(state.velocity.y);
      f.trace.push(v3(state.position)!);
    },
  };
  const targets: CombatTarget[] = [];
  let serial = 0;
  const noop = (): void => {};
  const ctx = {
    scene: { add: noop, remove: noop },
    tuning: { ...DEFAULT_TUNING },
    game: { activeSlot: 0, crosshair: { hitMarker: 0 }, hitStop: 0, skills: { unlocked: [true, true, true], cooldown: [0, 0, 0], names: ['', '', ''] }, tunerOpen: false },
    input: { pressed: () => false },
    audio: { play: noop },
    hud: { toast: (text: string) => void f.toasts.push(text) },
    events: {
      emit: (name: string, e: { radius: number; removed: number }) => {
        if (name === 'explosion') f.explosions.push({ radius: e.radius, removed: e.removed });
      },
      on: noop,
    },
    world: { isSolidAt: (x: number, y: number, z: number) => y < floor || !!opts.walls?.(x, y, z), isSolid: (x: number, y: number, z: number) => y < floor || !!opts.walls?.(x, y, z) },
    voxel: {
      fx: { shockwave: noop, flash: noop, burst: noop },
      chip: (x: number, y: number, z: number, power: number) => {
        f.chips.push([x, y, z, power]);
        return { result: 'intact' };
      },
      loose: { slam: (at: THREE.Vector3, radius: number) => void f.slams.push({ at: v3(at)!, radius: r4(radius) }) },
    },
    player: {
      state,
      applyImpulse: (v: THREE.Vector3) => {
        state.velocity.add(v);
        if (v.y > 0) state.onGround = false;
      },
      faceLook: noop, addShake: noop, toggleFlyingSword: noop,
      teleport: (p: THREE.Vector3) => {
        state.position.copy(p);
        f.teleports.push(v3(p)!);
      },
    },
  };
  const projectiles = {
    targets,
    spawn: (o: Record<string, unknown> & { position: THREE.Vector3; velocity: THREE.Vector3; life: number }) => {
      const { position, velocity, rider, ...rest } = o;
      void rider;
      const round = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, typeof v === 'number' ? r4(v) : v]));
      f.spawned.push({ ...round, position: v3(position), velocity: v3(velocity) });
      return { active: true, serial: serial++, position: position.clone(), velocity: velocity.clone(), life: o.life };
    },
    destroyEnemyInCone: (_o: THREE.Vector3, _d: THREE.Vector3, range: number, cos: number) => {
      f.cuts.push({ range: r4(range), cos: r4(cos) });
      return 0;
    },
    emitBurst: noop,
  };
  f.kit = {
    ctx, projectiles, masters: null,
    arcs: { crescent: new THREE.BufferGeometry(), spawn: noop },
    held: { play: (move: unknown, seconds: number) => void f.plays.push({ move, seconds: r4(seconds) }) },
    counters: new Counters(ctx as unknown as GameContext, () => targets),
    swordMult: opts.swordMult ?? 1, hand: null, launcher: null,
  } as unknown as CombatKit;
  return f;
}
