/**
 * The ONE technique executor. Every technique the player casts, whatever it is written with,
 * runs this state machine on a compiled `TechniqueSpec`:
 *
 *   windup (spec.windup)
 *     → program   none | lunge | rise-dive | blink        (programs.ts)
 *     → release   cone | ring | projectile | guard | dash  (deliveries.ts)
 *                   each hit → riders in spec order         (riders.ts)
 *                   pulses  → `emit.ticks` more, `emit.tickEvery` apart
 *     → recover   (spec.recovery)
 *
 * Nothing in this directory knows a rune or a form: the spec is numbers and a handful of
 * closed enums, and `tests/techniqueExecutor.test.ts` fails the build if a rune id or a form id
 * ever appears here. The shell that spends Qi and runs cooldowns is `Skills.ts`.
 */
import * as THREE from 'three';
import { flatForward, lookDirection } from '../../types';
import type { TechniqueSpec } from '../../sim/techniques';
import type { CombatKit } from '../kit';
import { lightMove, type Move } from '../anim';
import { WHITE_HOT } from '../gfx';
import { statsOf } from '../weapons/classes';
import { DELIVERIES, Emissions, PALM_CONE, type Release } from './deliveries';
import { BLINK, LUNGE, RISE_DIVE, blinkReach } from './programs';
import { Riders } from './riders';
import { TechniqueFx } from './TechniqueFx';

export interface ExecutorHooks {
  /** Raise the player's Qi shield for this many seconds without the button held. */
  brace(seconds: number): void;
}

/** The cast move by delivery: which step of the weapon's chain, how long, and whether it is an open palm whatever is in hand. */
const CAST_MOVE: Readonly<Record<TechniqueSpec['delivery'], { step: number; seconds: number; palm: boolean }>> = {
  cone: { step: 1, seconds: 0.3, palm: false },
  ring: { step: 0, seconds: 0.42, palm: false },
  projectile: { step: 1, seconds: 0.3, palm: false },
  guard: { step: 2, seconds: 0.3, palm: true },
  dash: { step: 2, seconds: 0.3, palm: false },
};

type Stage = 'windup' | 'travel' | 'rise' | 'dive';

interface Cast {
  spec: TechniqueSpec;
  stage: Stage;
  t: number;
  /** Feet when the program began, and the highest the caster has been since. */
  from: THREE.Vector3;
  top: number;
}

interface Pulse {
  x: Release;
  at: number;
}

export class TechniqueExecutor {
  readonly fx: TechniqueFx;
  readonly riders: Riders;
  readonly live: Emissions;
  private cast: Cast | null = null;
  private recover = 0;
  private readonly pulses: Pulse[] = [];
  private readonly v = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly solid = (x: number, y: number, z: number): boolean => this.kit.ctx.world.isSolidAt(x, y, z);

  constructor(private readonly kit: CombatKit, private readonly hooks: ExecutorHooks) {
    this.fx = new TechniqueFx(kit);
    this.riders = new Riders(kit);
    this.live = new Emissions(kit);
  }

  /** A cast is between its key press and the end of its recovery: no other may start. */
  get busy(): boolean {
    return !!this.cast || this.recover > 0;
  }

  /** The caster is in the leap or the plunge of a rise-dive. */
  get diving(): boolean {
    return !!this.cast && (this.cast.stage === 'rise' || this.cast.stage === 'dive');
  }

  /** Start casting `spec`. False (and nothing happens) while another cast holds the caster. */
  begin(spec: TechniqueSpec): boolean {
    const { ctx, held } = this.kit;
    const state = ctx.player.state;
    if (this.busy || state.hp <= 0) return false;
    this.cast = { spec, stage: 'windup', t: spec.windup, from: state.position.clone(), top: state.position.y };
    const move = CAST_MOVE[spec.delivery];
    held.play(this.castMove(move.step, move.palm || (spec.delivery === 'cone' && spec.emit.coneDeg <= PALM_CONE)), move.seconds + spec.windup);
    ctx.player.faceLook((spec.program === 'rise-dive' ? 0.3 : 0.5) + spec.windup);
    if (spec.windup <= 0) this.program();
    return true;
  }

  /** The move a technique is cast with: a cut of the weapon in hand, or an open palm with anything else out. */
  private castMove(step: number, palm: boolean): Move {
    const { ctx, hand } = this.kit;
    return !palm && ctx.game.activeSlot === 0 && hand ? lightMove(statsOf(hand).cls, step) : lightMove('unarmed', 2);
  }

  // ------------------------------------------------------------------ programs

  private program(): void {
    const c = this.cast;
    if (!c) return;
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const spec = c.spec;
    c.from.copy(state.position);
    c.top = state.position.y;
    switch (spec.program) {
      case 'none':
        this.release(1, 1, 1);
        return;
      case 'lunge':
        ctx.player.applyImpulse(flatForward(state.yaw, this.v).multiplyScalar(spec.distance * LUNGE.speedPerVoxel));
        ctx.audio.play('dash', 0.7, 1.1);
        c.stage = 'travel';
        c.t = LUNGE.time;
        return;
      case 'blink': {
        const f = flatForward(state.yaw, this.v);
        const reach = blinkReach(this.solid, state.position.x, state.position.y, state.position.z, f.x, f.z, spec.distance);
        ctx.voxel.fx.flash(state.centerPosition(this.chest), spec.look.color, 2.2, 0.14);
        if (state.flying) ctx.player.toggleFlyingSword(false);
        if (reach > 0) ctx.player.teleport(this.at.set(state.position.x + f.x * reach, state.position.y, state.position.z + f.z * reach));
        c.stage = 'travel';
        c.t = BLINK.time;
        return;
      }
      case 'rise-dive':
        ctx.audio.play('boost', 0.9, 1.5);
        if (state.flying) ctx.player.toggleFlyingSword(false);
        if (state.onGround) {
          // A snap leap straight up (momentum killed, so it reads as a windup): the release is the landing.
          ctx.player.applyImpulse(this.v.set(-state.velocity.x * 0.7, RISE_DIVE.leap - state.velocity.y, -state.velocity.z * 0.7));
          c.stage = 'rise';
          c.t = RISE_DIVE.rise;
          ctx.voxel.fx.shockwave(state.position, spec.look.color, 2.6, 0.2);
          ctx.voxel.fx.shockwave(state.position, WHITE_HOT, 1.4, 0.14);
          projectiles.emitBurst(state.position, spec.look.color, 14, 7, 0.3, 0.16, 0, this.up, 0.9);
          ctx.player.addShake(0.12);
        } else {
          this.dive(c);
        }
        return;
    }
  }

  private dive(c: Cast): void {
    const ctx = this.kit.ctx, state = ctx.player.state;
    c.stage = 'dive';
    c.t = RISE_DIVE.cap;
    c.top = Math.max(c.top, state.position.y);
    ctx.player.applyImpulse(this.v.set(-state.velocity.x * 0.6, -RISE_DIVE.dive - state.velocity.y, -state.velocity.z * 0.6));
    ctx.audio.play('dash', 0.8, 0.7);
  }

  private land(c: Cast): void {
    const ctx = this.kit.ctx, state = ctx.player.state;
    const meteor = Math.max(0, c.top - state.position.y) > RISE_DIVE.meteorFall;
    // The caster sticks the landing.
    this.release(meteor ? RISE_DIVE.meteorDamage : 1, meteor ? RISE_DIVE.meteorRadius : 1, meteor ? RISE_DIVE.meteorKnock : 1);
    ctx.player.applyImpulse(this.v.set(-state.velocity.x, 0, -state.velocity.z));
    if (meteor) ctx.hud.toast('METEOR SLAM!', '#6ff2e0');
  }

  // ------------------------------------------------------------------ release

  private release(damage: number, size: number, knock: number): void {
    const c = this.cast;
    if (!c) return;
    const { kit } = this;
    const state = kit.ctx.player.state;
    const spec = c.spec;
    this.cast = null;
    this.recover = spec.recovery;
    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
    this.at.set(state.position.x, state.position.y + 0.4, state.position.z);
    const x: Release = {
      kit, fx: this.fx, riders: this.riders, live: this.live, spec,
      chest: this.chest, dir: this.dir, at: this.at, from: c.from,
      damage: damage * kit.swordMult, size, knock, pulse: false, brace: this.hooks.brace,
    };
    // The cast loads the caster's own guard (never enough by itself to break it).
    if (spec.strain > 0) {
      state.strain = Math.min(state.maxStrain - 1, state.strain + spec.strain);
      state.strainIdle = 0;
    }
    this.riders.begin(spec, true);
    DELIVERIES[spec.delivery](x);
    if (spec.emit.ticks > 0) {
      // A lingering emission strikes again where it was released, each pulse a share of the hit.
      const kept: Release = { ...x, chest: this.chest.clone(), dir: this.dir.clone(), at: this.at.clone(), from: c.from.clone(), damage: x.damage * spec.emit.tickDamage, pulse: true };
      for (let i = 1; i <= spec.emit.ticks; i++) this.pulses.push({ x: kept, at: i * spec.emit.tickEvery });
    }
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    this.recover = Math.max(0, this.recover - dt);
    const c = this.cast;
    if (c) {
      c.t -= dt;
      if (state.hp <= 0) this.cast = null;
      else if (c.stage === 'windup') {
        if (c.t <= 0) this.program();
      } else if (c.stage === 'travel') {
        if (c.t <= 0) this.release(1, 1, 1);
      } else if (c.stage === 'rise') {
        c.top = Math.max(c.top, state.position.y);
        if (c.t <= 0 || state.velocity.y <= 0.5) this.dive(c);
      } else {
        // dive: a comet trail, and keep the plunge honest if something slowed it
        state.centerPosition(this.chest);
        projectiles.emitBurst(this.chest, c.spec.look.color, 3, 3, 0.3, 0.16, 0, this.up, 0.5);
        if (state.flying) ctx.player.toggleFlyingSword(false);
        if (!state.onGround && state.velocity.y > -RISE_DIVE.dive * 0.7) ctx.player.applyImpulse(this.v.set(0, -RISE_DIVE.dive - state.velocity.y, 0));
        if (state.onGround || c.t <= 0) this.land(c);
      }
    }

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.at -= dt;
      if (p.at > 0) continue;
      this.pulses.splice(i, 1);
      this.riders.begin(p.x.spec, false);
      DELIVERIES[p.x.spec.delivery](p.x);
    }

    this.live.update(dt);
    this.riders.update(dt);
    this.fx.update(dt);
  }

  reset(): void {
    this.cast = null;
    this.recover = 0;
    this.pulses.length = 0;
    this.live.reset();
    this.riders.reset();
    this.fx.reset();
  }
}
