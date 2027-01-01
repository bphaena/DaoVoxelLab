/**
 * foeFx — what a resolved hit looks and sounds like on a foe that holds a guard: the spark off a
 * block, the burst of a Guard Break. One place, so a guard, a bandit, a duelist and Master Shen
 * all answer a blow the same way.
 */
import type * as THREE from 'three';
import type { GameContext } from '../types';
import { TELL_NORMAL } from '../combat/gfx';
import type { Outcome } from '../combat/impact';

/** Strain's colour (the amber line on a name plate). */
export const STRAIN_AMBER = 0xffb24a;

/** Show `out` at `at` (the foe's chest). `label` names the foe in the Guard Break toast. */
export function showOutcome(ctx: GameContext, at: THREE.Vector3, out: Outcome, label = ''): void {
  const fx = ctx.voxel.fx;
  if (out.react === 'guardBreak') {
    fx.shockwave(at, STRAIN_AMBER, 2.6, 0.3);
    fx.flash(at, STRAIN_AMBER, 2.2, 0.18);
    fx.burst({ position: at, color: STRAIN_AMBER, count: 14, speed: 7, life: 0.4, size: 0.16, gravity: 0.5 });
    ctx.audio.play('shieldBlock', 0.8, 0.6);
    ctx.hud.toast(label ? `GUARD BREAK: ${label.toUpperCase()}` : 'GUARD BREAK', '#ffd36b');
    ctx.game.hitStop = Math.max(ctx.game.hitStop, out.hitStop * ctx.tuning.hitStopScale);
    ctx.player.addShake(out.shake);
  } else if (out.blocked) {
    fx.flash(at, TELL_NORMAL, 0.9, 0.1);
    fx.burst({ position: at, color: TELL_NORMAL, count: 6, speed: 6, life: 0.2, size: 0.1, gravity: 0.4 });
    ctx.audio.play('shieldBlock', 0.45, 1.3);
  }
}

/** The Perfect Parry landed on a foe's blow: the same burst when it also breaks the guard. */
export function showParried(ctx: GameContext, at: THREE.Vector3, broke: boolean, label = ''): void {
  if (!broke) return;
  const fx = ctx.voxel.fx;
  fx.shockwave(at, STRAIN_AMBER, 2.6, 0.3);
  fx.burst({ position: at, color: STRAIN_AMBER, count: 14, speed: 7, life: 0.4, size: 0.16, gravity: 0.5 });
  ctx.hud.toast(label ? `GUARD BREAK: ${label.toUpperCase()}` : 'GUARD BREAK', '#ffd36b');
}
