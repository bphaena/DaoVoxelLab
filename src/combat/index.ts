/**
 * Module 3 — destruction toys, combat and the training masters.
 *
 * createCombat wires the hotbar + input to the five toys:
 *   1 sword slash (LMB) + Qi shield (RMB, on every slot)   2 grapple   3 flying sword
 *   4 qi rocket launcher                                    5 repair hammer (LMB / R)
 * and owns the pooled projectile system and the three training masters in the dojo.
 *
 * Everything also works when driven programmatically (selectSlot / primaryFire / setShield /
 * masters[i].forceAttack) — screenshots are staged that way, with no pointer lock.
 */
import type { CombatTarget, GameContext, ICombat, ProjectileSpec } from '../types';
import { Vector3 as THREE_Vector3, type Vector3 } from 'three';
import { ArcFx } from './ArcFx';
import { Hammer } from './Hammer';
import { setLabelSight } from './gfx';
import { HeldItems } from './HeldItems';
import { Hotbar, SLOT_FLY, SLOT_GRAPPLE, SLOT_HAMMER, SLOT_ROCKET, SLOT_SWORD } from './Hotbar';
import { MasterManager } from './Masters';
import { ProjectileSystem } from './Projectiles';
import { Rocket } from './Rocket';
import { Shield } from './Shield';
import { Skills } from './Skills';
import { Slash } from './Slash';
import type { CombatKit } from './kit';

export function createCombat(ctx: GameContext): ICombat {
  // Name plates draw over the world; this is how each one knows whether the lens can see its owner.
  setLabelSight((x, y, z) => {
    const e = ctx.voxel.viewPosition;
    const dx = x - e.x, dy = y - e.y, dz = z - e.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1.5) return true;
    return ctx.world.raycast(e.x, e.y, e.z, dx / len, dy / len, dz / len, len - 0.8) === null;
  });
  const projectiles = new ProjectileSystem(ctx);
  const masters = new MasterManager(ctx, projectiles);
  const kit: CombatKit = {
    ctx,
    projectiles,
    masters,
    arcs: new ArcFx(ctx.scene),
    held: new HeldItems(ctx),
    swordMult: 1,
  };
  const hotbar = new Hotbar(ctx);
  const slash = new Slash(kit);
  const shield = new Shield(kit);
  const rocket = new Rocket(kit);
  const hammer = new Hammer(kit);
  const skills = new Skills(kit);

  /** Grapple slot primary: fire, or let go if already hooked. */
  function grapplePrimary(): void {
    if (ctx.player.state.grappleActive) ctx.player.releaseGrapple();
    else ctx.player.fireGrapple();
  }

  /** The active slot's primary action. `held` = auto-repeat from a held button (no edge). */
  function primary(held: boolean): void {
    switch (ctx.game.activeSlot) {
      case SLOT_SWORD:
        slash.tryFire();
        break;
      case SLOT_GRAPPLE:
        if (!held) grapplePrimary();
        break;
      case SLOT_FLY:
        if (!held) ctx.player.toggleFlyingSword();
        break;
      case SLOT_ROCKET:
        rocket.tryFire();
        break;
      case SLOT_HAMMER:
        hammer.trySwing();
        break;
    }
  }

  function selectSlot(slot: number): void {
    if (hotbar.select(slot)) hammer.refreshRange();
  }

  /** G: put the settlement the player stands in back as it was generated (everything else keeps its scars). */
  function resetTown(): void {
    const area = ctx.village?.resetBounds?.();
    ctx.voxel.resetTown(area);
    projectiles.clear();
    kit.arcs.clear();
    slash.reset();
    rocket.reset();
    hammer.reset();
    skills.reset();
    shield.gate.reset();
    masters.reset();
    const state = ctx.player.state;
    ctx.player.heal(state.maxHp);
    state.qi = state.maxQi;
    ctx.player.unstuck();
    ctx.events.emit('townReset', {});
    ctx.audio.play('reset');
    ctx.hud.toast(area?.label ? `${area.label.toUpperCase()} RESTORED` : 'TOWN RESTORED', '#ffd36b');
  }

  function handleInput(): void {
    const input = ctx.input;
    // --- hotbar: digits select (2 and 3 also quick-cast), wheel cycles.
    const digit = hotbar.digitPressed();
    if (digit >= 0) {
      selectSlot(digit);
      if (digit === SLOT_GRAPPLE) grapplePrimary();
      else if (digit === SLOT_FLY) ctx.player.toggleFlyingSword();
    }
    const before = ctx.game.activeSlot;
    hotbar.applyWheel();
    if (ctx.game.activeSlot !== before) hammer.refreshRange();

    // Shift+G is the realm's (a new realm restores the whole world itself).
    if (input.pressed('KeyG') && !(ctx.village && (input.down('ShiftLeft') || input.down('ShiftRight')))) resetTown();

    // --- R: jump to the hammer and swing (hold to keep swinging).
    if (input.pressed('KeyR')) selectSlot(SLOT_HAMMER);
    if (input.down('KeyR') && ctx.game.activeSlot === SLOT_HAMMER) hammer.trySwing();

    // --- LMB: edge-triggered action; sword / rocket / hammer auto-repeat while held.
    if (input.mousePressed(0)) primary(false);
    else if (input.mouseDown(0)) primary(true);
  }

  function update(dt: number): void {
    const game = ctx.game;
    if (!game.tunerOpen) handleInput();

    shield.update(dt, ctx.input.mouseDown(2));
    slash.update(dt);
    rocket.update(dt);
    hammer.update(dt);
    skills.update(dt, !game.tunerOpen);
    masters.update(dt);
    projectiles.update(dt);
    kit.arcs.update(dt, ctx.player.state.position);
    kit.held.update(dt);

    const cd = game.slotCooldown;
    cd[SLOT_SWORD] = slash.cooldownFraction();
    cd[SLOT_GRAPPLE] = 0;
    cd[SLOT_FLY] = 0;
    cd[SLOT_ROCKET] = rocket.cooldownFraction();
    cd[SLOT_HAMMER] = hammer.cooldownFraction();
  }

  // A fresh life should not start inside a barrage that was already in the air.
  ctx.events.on('playerRespawn', () => projectiles.clear());

  /** A melee blow at the player: the raised shield blocks or GOLD-parries it. */
  function strikePlayer(damage: number, from: Vector3, opts?: { unblockable?: boolean; knock?: number }): 'hit' | 'block' | 'parry' | 'miss' {
    const state = ctx.player.state;
    if (state.hp <= 0) return 'miss';
    if (!opts?.unblockable) {
      const verdict = shield.onMelee(from);
      if (verdict) return verdict;
    }
    if (state.hurtTimer > 0) return 'miss';
    ctx.player.damage(damage, from);
    if (opts?.knock && state.hp > 0) {
      const dx = state.position.x - from.x, dz = state.position.z - from.z;
      const l = Math.hypot(dx, dz) || 1;
      knock.set((dx / l) * opts.knock, opts.knock * 0.45, (dz / l) * opts.knock);
      ctx.player.applyImpulse(knock);
    }
    return 'hit';
  }
  const knock = new THREE_Vector3();

  return {
    masters: masters.masters,
    targets: projectiles.targets,
    registerTarget: (t: CombatTarget) => projectiles.register(t),
    unregisterTarget: (t: CombatTarget) => projectiles.unregister(t),
    spawnProjectile: (spec: ProjectileSpec) => projectiles.spawn(spec),
    strikePlayer,
    get swordMult() {
      return kit.swordMult;
    },
    set swordMult(v: number) {
      kit.swordMult = Number.isFinite(v) && v > 0 ? v : 1;
    },
    setMastersPassive: (on: boolean) => masters.setPassive(on),
    castSkill: (i: number) => skills.cast(i),
    update,
    selectSlot,
    primaryFire: () => primary(false),
    setShield: (on: boolean) => shield.setForced(on),
    resetTown,
  };
}
