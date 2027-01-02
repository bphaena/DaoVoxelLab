/**
 * Riders: what a technique's hit carries besides its damage. Six of them, each written once and
 * run in the order the spec lists them; a rider is data (`{ k, … }`), never a rune.
 *
 *   chain     the hit jumps to the nearest other targets for a share of its damage
 *   pull      the target is drawn toward the caster instead of thrown away
 *   burn      a share of the hit again, spread over a few seconds
 *   ward      the caster takes less damage for a few seconds (on the cast, hit or miss)
 *   stagger   the blow lands at least as heavy as it takes to stop the target that long
 *   linger    the emission stays: its pulses are scheduled by the executor from `emit.ticks`
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo } from '../../types';
import type { Rider, TechniqueSpec } from '../../sim/techniques';
import type { CombatKit } from '../kit';
import { WHITE_HOT } from '../gfx';
import { IMPACT, type Weight } from '../impact';

type Kind = Rider['k'];
type Of<K extends Kind> = Extract<Rider, { k: K }>;
type Table<A extends unknown[]> = { [K in Kind]?: (self: Riders, r: Of<K>, ...a: A) => void };

/** Seconds between two bites of a burn. */
export const BURN_EVERY = 0.5;
const WEIGHTS: readonly Weight[] = ['light', 'medium', 'heavy', 'finisher'];

/** The lightest weight whose reaction lasts `seconds`, never lighter than `base`. */
export function staggerWeight(base: Weight, seconds: number): Weight {
  let i = WEIGHTS.indexOf(base);
  while (i < WEIGHTS.length - 1 && IMPACT.reactTime[WEIGHTS[i]] < seconds) i++;
  return WEIGHTS[i];
}

/** A burn's bites: how many, and how much each, for a hit of `damage`. */
export function burnPlan(damage: number, frac: number, seconds: number): { bites: number; each: number } {
  const bites = Math.max(1, Math.round(seconds / BURN_EVERY));
  return { bites, each: (damage * frac) / bites };
}

/** The `n` nearest of `targets` within `range` of `from`, nearest first, skipping `skip`. */
export function chainTargets<T extends { position: { x: number; y: number; z: number }; alive: boolean }>(
  targets: readonly T[], from: T, n: number, range: number, skip: ReadonlySet<T>,
): T[] {
  const near: { t: T; d: number }[] = [];
  for (const t of targets) {
    if (!t || !t.alive || t === from || skip.has(t)) continue;
    const d = Math.hypot(t.position.x - from.position.x, t.position.y - from.position.y, t.position.z - from.position.z);
    if (d <= range) near.push({ t, d });
  }
  near.sort((a, b) => a.d - b.d);
  return near.slice(0, Math.max(0, n)).map((k) => k.t);
}

interface Burn {
  target: CombatTarget;
  each: number;
  bites: number;
  clock: number;
}

/** On the cast itself, hit or miss. */
const ON_CAST: Table<[]> = {
  ward(self, r) {
    const state = self.kit.ctx.player.state;
    state.ward = Math.max(state.wardTime > 0 ? state.ward : 0, r.frac);
    state.wardTime = Math.max(state.wardTime, r.seconds);
  },
};

/** Before the blow lands: what it is. */
const SHAPE: Table<[CombatTarget, DamageInfo]> = {
  pull(self, r, target, info) {
    const state = self.kit.ctx.player.state;
    const v = self.pullV.set(state.position.x - target.position.x, 0, state.position.z - target.position.z);
    const l = v.length();
    // Drawn in, and never past the caster.
    if (l > 1e-3) v.multiplyScalar(Math.min(r.v, l * 4) / l);
    v.y = Math.min(info.impulse?.y ?? 0, 3);
    info.impulse = v;
  },
  stagger(_self, r, _target, info) {
    info.weight = staggerWeight(info.weight ?? 'medium', r.seconds);
  },
};

/** After it landed. */
const AFTER: Table<[TechniqueSpec, CombatTarget, number]> = {
  chain(self, r, spec, target, damage) {
    const { ctx, projectiles } = self.kit;
    const skip = self.chained;
    skip.add(target);
    for (const m of chainTargets(projectiles.targets, target, r.n, r.range, skip)) {
      skip.add(m);
      m.takeDamage(Math.max(1, Math.round(damage * r.frac)), { from: target.position, source: 'player', weight: 'light', strain: spec.hit.strain * r.frac });
      ctx.voxel.fx.flash(m.position, spec.look.color, 1.6, 0.14);
      const to = self.pullV.subVectors(m.position, target.position);
      if (to.lengthSq() > 1e-6) projectiles.emitBurst(target.position, spec.look.color, 8, to.length() / 0.12, 0.12, 0.12, 0, to.normalize(), 0.05);
      self.extra++;
    }
  },
  burn(self, r, _spec, target, damage) {
    const plan = burnPlan(damage, r.frac, r.seconds);
    const old = self.burns.find((b) => b.target === target);
    // One fire on a target: a fresh burn replaces what is left of the old one.
    if (old) Object.assign(old, { each: plan.each, bites: plan.bites, clock: BURN_EVERY });
    else self.burns.push({ target, each: plan.each, bites: plan.bites, clock: BURN_EVERY });
  },
};

const run = <A extends unknown[]>(table: Table<A>, self: Riders, r: Rider, ...a: A): void =>
  (table[r.k] as ((self: Riders, r: Rider, ...a: A) => void) | undefined)?.(self, r, ...a);

export class Riders {
  readonly burns: Burn[] = [];
  /** Targets the current release has chained to already (a chain never returns to one). */
  readonly chained = new Set<CombatTarget>();
  readonly pullV = new THREE.Vector3();
  /** Targets struck by chains since `begin` (they count as hits). */
  extra = 0;

  constructor(readonly kit: CombatKit) {}

  /** A release (or a pulse of one) starts: the chain memory is cleared; on the cast itself the cast-time riders run. */
  begin(spec: TechniqueSpec, cast: boolean): void {
    this.chained.clear();
    this.extra = 0;
    if (cast) for (const r of spec.riders) run(ON_CAST, this, r);
  }

  /** Give a blow the spec's weight and Strain, then let the riders shape it. */
  shape(spec: TechniqueSpec, target: CombatTarget, info: DamageInfo): DamageInfo {
    info.weight = spec.hit.weight;
    info.strain = spec.hit.strain;
    info.source = 'player';
    for (const r of spec.riders) run(SHAPE, this, r, target, info);
    return info;
  }

  after(spec: TechniqueSpec, target: CombatTarget, damage: number): void {
    for (const r of spec.riders) run(AFTER, this, r, spec, target, damage);
  }

  /**
   * Counter Clash (§7.6), the one place it is asked: what this blow's damage is multiplied by on
   * `target`. 1 for an ordinary hit; the counter chain when the technique answers the art the
   * target has open (the art is cancelled and the target staggered); 0 when the target had read
   * the technique and it is the caster who is clashed.
   */
  clash(spec: TechniqueSpec, target: CombatTarget): number {
    return this.kit.counters.offensive(spec, target);
  }

  /** One whole blow: met, shaped, dealt, followed. */
  strike(spec: TechniqueSpec, target: CombatTarget, damage: number, info: DamageInfo): void {
    const k = this.clash(spec, target);
    if (k <= 0) return;
    damage *= k;
    if (k > 1) info.crit = true;
    target.takeDamage(damage, this.shape(spec, target, info));
    this.kit.ctx.voxel.fx.flash(target.position, WHITE_HOT, 1.5, 0.12);
    this.after(spec, target, damage);
  }

  update(dt: number): void {
    const state = this.kit.ctx.player.state;
    if (state.wardTime > 0) {
      state.wardTime = Math.max(0, state.wardTime - dt);
      if (state.wardTime <= 0) state.ward = 0;
    }
    for (let i = this.burns.length - 1; i >= 0; i--) {
      const b = this.burns[i];
      if (!b.target.alive) {
        this.burns.splice(i, 1);
        continue;
      }
      b.clock -= dt;
      if (b.clock > 0) continue;
      b.clock += BURN_EVERY;
      b.target.takeDamage(Math.max(1, Math.round(b.each)), { source: 'player', weight: 'light', strain: 0 });
      if (--b.bites <= 0) this.burns.splice(i, 1);
    }
  }

  reset(): void {
    this.burns.length = 0;
    this.chained.clear();
    const state = this.kit.ctx.player.state;
    state.ward = 0;
    state.wardTime = 0;
  }
}
