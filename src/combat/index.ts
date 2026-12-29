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
import type { GameContext, ICombat } from '../types';
import { ArcFx } from './ArcFx';
import { Hammer } from './Hammer';
import { HeldItems } from './HeldItems';
import { Hotbar, SLOT_FLY, SLOT_GRAPPLE, SLOT_HAMMER, SLOT_ROCKET, SLOT_SWORD } from './Hotbar';
import { MasterManager } from './Masters';
import { ProjectileSystem } from './Projectiles';
import { Rocket } from './Rocket';
import { Shield } from './Shield';
import { Slash } from './Slash';
import type { CombatKit } from './kit';

export function createCombat(ctx: GameContext): ICombat {
  const projectiles = new ProjectileSystem(ctx);
  const masters = new MasterManager(ctx, projectiles);
  const kit: CombatKit = {
    ctx,
    projectiles,
    masters,
    arcs: new ArcFx(ctx.scene),
    held: new HeldItems(ctx),
  };
  const hotbar = new Hotbar(ctx);
  const slash = new Slash(kit);
  const shield = new Shield(kit);
  const rocket = new Rocket(kit);
  const hammer = new Hammer(kit);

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

  function resetTown(): void {
    ctx.voxel.resetTown();
    projectiles.clear();
    kit.arcs.clear();
    slash.reset();
    rocket.reset();
    hammer.reset();
    masters.reset();
    const state = ctx.player.state;
    ctx.player.heal(state.maxHp);
    state.qi = state.maxQi;
    ctx.player.unstuck();
    ctx.events.emit('townReset', {});
    ctx.audio.play('reset');
    ctx.hud.toast('TOWN RESTORED', '#ffd36b');
  }

  function handleInput(): void {
    const input = ctx.input;
    // --- hotbar: digits select (2 and 3 also quick-cast), wheel cycles.
    const digit = hotbar.digitPressed();
    if (digit >= 0) {
      selectSlot(digit);
      if (digit === SLOT_GRAPPLE) ctx.player.fireGrapple();
      else if (digit === SLOT_FLY) ctx.player.toggleFlyingSword();
    }
    const before = ctx.game.activeSlot;
    hotbar.applyWheel();
    if (ctx.game.activeSlot !== before) hammer.refreshRange();

    if (input.pressed('KeyG')) resetTown();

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

  return {
    masters: masters.masters,
    update,
    selectSlot,
    primaryFire: () => primary(false),
    setShield: (on: boolean) => shield.setForced(on),
    resetTown,
  };
}
