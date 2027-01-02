/**
 * The shell around the technique executor: the three technique slots on C / V / Q. It reads the
 * keys, looks up the slot, checks Qi and cooldown, and hands the slot's compiled spec to
 * `TechniqueExecutor` (`techniques/`), which is the only thing that casts.
 *
 * A fresh cultivator's slots hold the three forms Master Shen teaches:
 *
 *   C  Qi Shockwave Slam   a snap leap, then the slam: a radial shock (r 7) that pops everything
 *                          around the caster into the air and hurls it outward, with hit-stop, a
 *                          screen thump and glowing cracks across the ground. From the air or the
 *                          flying sword it is a meteor dive.
 *   V  Crescent Sword Wave a wide piercing crescent that cuts through everything on its line.
 *   Q  Thunder Palm        a short cone of force: light damage, huge knockback, and a bolt that
 *                          jumps to the two nearest others for half damage.
 *
 * Destruction: a technique strikes blocks as `BLOCK_POWER.techniqueForce` (the slam's ring on
 * the ground) or `techniqueQi` (nothing); see `combatMath.ts`.
 *
 * `ctx.game.skills.unlocked` is written by the village (Master Shen teaches them); the Feel
 * Tuner's "Unlock All Skills" switch overrides it for sandbox testing.
 */
import { FORMS, LEGACY_FORM_IDS, compileForm, type TechniqueSpec } from '../sim/techniques';
import type { CombatKit } from './kit';
import { TechniqueExecutor, type ExecutorHooks } from './techniques/TechniqueExecutor';

export const SKILL_KEYS = ['KeyC', 'KeyV', 'KeyQ'] as const;
export const SKILL_SLOTS = SKILL_KEYS.length;

/** The three forms of the dojo, compiled: what the slots hold until the player's own are pushed in. */
export const DOJO_FORMS: readonly TechniqueSpec[] = LEGACY_FORM_IDS.map((id) => compileForm(id)!);
/** Name and Qi cost of the form Master Shen teaches into each slot (his lesson panel reads these). */
export const SKILL_NAMES: readonly string[] = LEGACY_FORM_IDS.map((id) => FORMS[id].name);
export const SKILL_COST: readonly number[] = DOJO_FORMS.map((s) => s.qi);

export class Skills {
  readonly executor: TechniqueExecutor;
  private readonly specs: (TechniqueSpec | null)[] = [...DOJO_FORMS];
  private readonly cd = [0, 0, 0];
  private lockedToast = 0;

  constructor(private readonly kit: CombatKit, hooks: ExecutorHooks) {
    this.executor = new TechniqueExecutor(kit, hooks);
    this.publish();
  }

  /** Put compiled techniques in the slots (null empties one). Cooldowns already running keep running. */
  setTechniques(specs: readonly (TechniqueSpec | null)[]): void {
    for (let i = 0; i < SKILL_SLOTS; i++) this.specs[i] = specs[i] ?? null;
    this.publish();
  }

  private publish(): void {
    const names = this.kit.ctx.game.skills.names;
    for (let i = 0; i < SKILL_SLOTS; i++) names[i] = this.specs[i]?.name ?? '';
  }

  unlocked(i: number): boolean {
    const ctx = this.kit.ctx;
    return !!this.specs[i] && (ctx.tuning.unlockAllSkills >= 0.5 || !!ctx.game.skills.unlocked[i]);
  }

  /** Try to cast the technique in slot `i` (0 C, 1 V, 2 Q). Returns true if it started. */
  cast(i: number): boolean {
    const ctx = this.kit.ctx, state = ctx.player.state;
    if (state.hp <= 0 || i < 0 || i >= SKILL_SLOTS) return false;
    const spec = this.specs[i];
    if (!spec || !this.unlocked(i)) {
      if (this.lockedToast <= 0) {
        this.lockedToast = 2.5;
        ctx.hud.toast(`${(spec?.name ?? SKILL_NAMES[i]).toUpperCase()} · LEARN IT FROM MASTER SHEN AT THE DOJO`, '#c9c2b0');
        ctx.audio.play('ui', 0.6, 0.6);
      }
      return false;
    }
    if (this.cd[i] > 0 || this.executor.busy) return false;
    if (state.qi < spec.qi) {
      if (this.lockedToast <= 0) {
        this.lockedToast = 1.5;
        ctx.hud.toast('NOT ENOUGH QI', '#8fd8ff');
      }
      return false;
    }
    if (!this.executor.begin(spec)) return false;
    state.qi -= spec.qi;
    state.qiRegenCooldown = 0.8;
    this.cd[i] = spec.cooldown;
    ctx.events.emit('skill', { index: i });
    return true;
  }

  /** The caster is in the leap or the plunge of a slam. */
  get slamming(): boolean {
    return this.executor.diving;
  }

  update(dt: number, allowInput: boolean): void {
    const ctx = this.kit.ctx;
    this.lockedToast = Math.max(0, this.lockedToast - dt);
    for (let i = 0; i < SKILL_SLOTS; i++) {
      this.cd[i] = Math.max(0, this.cd[i] - dt);
      const total = this.specs[i]?.cooldown ?? 0;
      ctx.game.skills.cooldown[i] = total > 0 ? Math.min(1, this.cd[i] / total) : 0;
    }
    if (allowInput) for (let i = 0; i < SKILL_SLOTS; i++) if (ctx.input.pressed(SKILL_KEYS[i])) this.cast(i);
    this.executor.update(dt);
  }

  reset(): void {
    this.cd.fill(0);
    this.executor.reset();
  }
}
