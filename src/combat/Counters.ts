/**
 * Counter Clash (plan §7.6): the one place a technique meets an enemy art.
 *
 *   offensive   a technique's blow lands on a target whose open art it answers
 *               (`Riders.strike`, and a technique's travelling bodies)
 *   defensive   a Shield technique is up, or a Step was just taken, when an art it answers
 *               lands (`strikePlayer`, an enemy shot on the shield)
 *
 * Either way the art is cancelled through the target's own `cancelArt`, the target staggers
 * for `IMPACT.parryStagger`, and the counter chain grows. Nothing here asks what kind of enemy
 * it is: the whole contract is `openArt` / `cancelArt` (`counterMath.clash`).
 */
import * as THREE from 'three';
import type { CombatTarget, GameContext } from '../types';
import type { MartialIntent } from '../sim/techniques/intents';
import { COUNTER, CounterChain, clash, counterLabel, type OpenArt } from './counterMath';
import { clearTelegraph } from './gfx';
import { IMPACT } from './impact';

/** What a Counter Clash needs to know of the technique: nothing of how it was written. */
export interface Answering {
  key: string;
  answers: readonly MartialIntent[];
  /** What the technique itself is, when it is an attack (a fighter that reads it answers this). */
  intent?: MartialIntent | null;
}

/** Jade-white: the colour of a Counter Clash (gold stays the Perfect Parry's). */
export const COUNTER_COLOR = 0xd9ffe9;

interface Standing {
  spec: Answering;
  left: number;
}

export class Counters {
  readonly chain = new CounterChain();
  /** The last readout ("COUNTER ×1.75") and how long it has left on screen. */
  label = '';
  labelLeft = 0;
  /** Clashes landed since the last reset (for tests and the audit). */
  landed = 0;
  private brace: Standing | null = null;
  private step: Standing | null = null;
  private readonly v = new THREE.Vector3();

  constructor(private readonly ctx: GameContext, private readonly targets: () => readonly CombatTarget[]) {
    // Being hit ends the chain.
    ctx.events.on('playerDamaged', () => this.chain.reset());
    ctx.events.on('playerRespawn', () => this.reset());
  }

  // ------------------------------------------------------------------ offensive

  /**
   * A technique's blow is about to land on `target`. Returns what to multiply its damage by:
   * 1 for an ordinary hit, the counter chain for a Counter Clash, and 0 when the target had read
   * this very technique and clashes the player instead (a feint, §7.7).
   */
  offensive(spec: Answering, target: CombatTarget): number {
    const open = target.openArt?.();
    if (!open || !open.aimAtPlayer) return 1;
    if (open.reads !== undefined && open.reads === spec.key) {
      this.punished(spec, target, open);
      return 0;
    }
    const r = clash(target, spec.answers, this.chain, IMPACT.parryStagger);
    if (!r) return 1;
    this.show(spec, target, r.art, r.multiplier);
    return r.multiplier;
  }

  // ------------------------------------------------------------------ defensive

  /** A guard technique raised its brace for `seconds`. */
  braced(spec: Answering, seconds: number): void {
    this.brace = { spec, left: seconds };
  }

  /**
   * A Step was taken from `from`: every art it answers that is open within reach is met at once
   * (the caster is no longer where it was aimed), and one that lands in the next moment too.
   */
  stepped(spec: Answering, from: { x: number; y: number; z: number }): void {
    this.step = { spec, left: COUNTER.stepWindow };
    const targets = this.targets();
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive || !m.openArt) continue;
      if (Math.hypot(m.position.x - from.x, m.position.y - from.y, m.position.z - from.z) > COUNTER.stepRange) continue;
      const open = m.openArt();
      if (open && open.aimAtPlayer && open.reads === spec.key) {
        // He was waiting for exactly this Step.
        this.punished(spec, m, open);
        continue;
      }
      const r = clash(m, spec.answers, this.chain, IMPACT.parryStagger);
      if (r) this.show(spec, m, r.art, r.multiplier);
    }
  }

  private standing(intent: MartialIntent): Answering | null {
    const state = this.ctx.player.state;
    if (this.brace && this.brace.left > 0 && state.shieldActive && this.brace.spec.answers.includes(intent)) return this.brace.spec;
    if (this.step && this.step.left > 0 && this.step.spec.answers.includes(intent)) return this.step.spec;
    return null;
  }

  /**
   * A blow of `intent` thrown from `from` is landing on the player. True when a standing answer
   * meets it: the blow is cancelled (the caller deals nothing), and whoever threw it staggers.
   */
  defend(intent: MartialIntent, from: { x: number; y: number; z: number }): boolean {
    const spec = this.standing(intent);
    if (!spec) return false;
    // Whose blow it was: the nearest fighter to where it came from with that art still open.
    let who: CombatTarget | null = null, best = 6;
    const targets = this.targets();
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive || !m.cancelArt) continue;
      const open = m.openArt?.();
      if (!open || !open.aimAtPlayer || open.intent !== intent) continue;
      // A brace he has read meets nothing: the blow lands as any other would.
      if (open.reads === spec.key) return false;
      const d = Math.hypot(m.position.x - from.x, m.position.y - from.y, m.position.z - from.z);
      if (d < best) {
        best = d;
        who = m;
      }
    }
    return this.met(spec, who, intent);
  }

  /** An enemy shot touched the raised shield. True when a standing answer to Qi Projectile unmakes it. */
  defendShot(source: CombatTarget | null | undefined): boolean {
    const spec = this.standing('qi_projectile');
    if (!spec) return false;
    return this.met(spec, source && source.alive && source.cancelArt ? source : null, 'qi_projectile');
  }

  private met(spec: Answering, who: CombatTarget | null, intent: MartialIntent): boolean {
    let chained = false;
    if (who) {
      chained = !!who.openArt?.()?.chained;
      who.cancelArt!(IMPACT.parryStagger);
    }
    const multiplier = this.chain.land(chained ? COUNTER.chainedSteps : 1);
    this.show(spec, who, { intent, aimAtPlayer: true, chained }, multiplier);
    return true;
  }

  // ------------------------------------------------------------------ what it looks like

  private show(spec: Answering, target: CombatTarget | null, art: OpenArt, multiplier: number): void {
    const ctx = this.ctx, state = ctx.player.state, fx = ctx.voxel.fx;
    this.landed++;
    this.label = counterLabel(multiplier);
    this.labelLeft = 1.4;
    const at = target ? this.v.copy(target.position) : state.centerPosition(this.v);
    if (target) clearTelegraph(target);
    fx.flash(at, COUNTER_COLOR, 2.4, 0.16);
    fx.shockwave(at, COUNTER_COLOR, 2.8, 0.32);
    fx.shockwave(at, 0xffffff, 1.5, 0.2);
    ctx.audio.play('parry', 0.8, 1.25);
    ctx.player.addShake(IMPACT.counter.shake);
    ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.counter.hitStop * ctx.tuning.hitStopScale);
    ctx.game.crosshair.hitMarker = 0.25;
    ctx.events.emit('counterClash', { target, intent: art.intent, key: spec.key, answers: spec.answers, own: spec.intent ?? null, multiplier, steps: this.chain.steps, punished: false });
  }

  /** The fighter had read this technique: it is the player who is clashed. */
  private punished(spec: Answering, target: CombatTarget, art: OpenArt): void {
    const ctx = this.ctx, state = ctx.player.state, fx = ctx.voxel.fx;
    this.chain.reset();
    state.strain = Math.min(state.maxStrain - 1, state.strain + COUNTER.feintStrain);
    state.strainIdle = 0;
    state.stagger = Math.max(state.stagger, COUNTER.feintStagger);
    this.label = 'READ';
    this.labelLeft = 1.4;
    fx.flash(state.centerPosition(this.v), 0xff5a4a, 2, 0.16);
    fx.shockwave(this.v, 0xff5a4a, 2.2, 0.28);
    ctx.audio.play('parry', 0.7, 0.7);
    ctx.player.addShake(IMPACT.counter.shake);
    ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.counter.hitStop * ctx.tuning.hitStopScale);
    ctx.events.emit('counterClash', { target, intent: art.intent, key: spec.key, answers: spec.answers, own: spec.intent ?? null, multiplier: 0, steps: 0, punished: true });
  }

  update(dt: number): void {
    this.chain.step(dt);
    if (this.labelLeft > 0) this.labelLeft = Math.max(0, this.labelLeft - dt);
    if (this.brace && (this.brace.left -= dt) <= 0) this.brace = null;
    if (this.step && (this.step.left -= dt) <= 0) this.step = null;
  }

  reset(): void {
    this.chain.reset();
    this.brace = this.step = null;
    this.label = '';
    this.labelLeft = 0;
  }
}
