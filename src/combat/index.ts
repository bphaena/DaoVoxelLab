/**
 * Module 3 — destruction toys, combat and the training masters.
 *
 * createCombat wires the hotbar + input to the five toys:
 *   1 the weapon in hand (LMB; press 1 again to cycle Primary, Secondary, Fists)
 *     + Qi shield (RMB, on every slot) + kick (X, on every slot)
 *   2 grapple   3 flying sword   4 the Qi launcher   5 repair hammer (LMB / R)
 * and owns the pooled projectile system and the three training masters in the dojo.
 *
 * Everything also works when driven programmatically (selectSlot / primaryFire / setShield /
 * masters[i].forceAttack) — screenshots are staged that way, with no pointer lock.
 */
import { Counters } from './Counters';
import { IntentGlyphs } from './IntentGlyphs';
import { setTelegraphGlyphs } from './gfx';
import type { CombatLoadout, CombatTarget, GameContext, ICombat, ProjectileSpec, StrikeOptions } from '../types';
import { Vector3 as THREE_Vector3, type Vector3 } from 'three';
import { ArcFx } from './ArcFx';
import { TipTrail } from './TipTrail';
import { Hammer } from './Hammer';
import { setLabelSight } from './gfx';
import { HeldItems } from './HeldItems';
import { IMPACT } from './impact';
import { Hotbar, SLOT_FLY, SLOT_GRAPPLE, SLOT_HAMMER, SLOT_ROCKET, SLOT_SWORD } from './Hotbar';
import { MasterManager } from './Masters';
import { ProjectileSystem } from './Projectiles';
import { Rocket } from './Rocket';
import { Shield } from './Shield';
import { Skills } from './Skills';
import { Melee } from './Melee';
import { LockOn } from './LockOn';
import { KICK, LAUNCHER_STATS, gearName, isLauncher, parseWeapon, statsOf } from './weapons/classes';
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
    counters: new Counters(ctx, () => projectiles.targets),
    swordMult: 1,
    hand: null,
    launcher: null,
  };
  const glyphs = new IntentGlyphs(ctx.scene);
  setTelegraphGlyphs(glyphs);
  projectiles.bodyHandler = (p) => !ctx.player.state.shieldActive && kit.counters.defendShot(p.source);
  const trail = new TipTrail(ctx.scene);
  const hotbar = new Hotbar(ctx);
  const slash = new Melee(kit);
  const lock = new LockOn(kit);
  slash.softAim = (reach) => lock.soft(reach);
  slash.onAssist = (target, time) => lock.assist(target, time);
  slash.onAssistEnd = () => lock.endAssist();
  // A kick at a door: from the front it bursts inwards and knocks whoever stands behind it; from
  // inside it only rattles (the leaves open inwards).
  const doorEnd = new THREE_Vector3(), doorKnock = new THREE_Vector3();
  const DOOR_KICK_HEIGHTS = [0, 0.9] as const;
  // No blow lands through a shut door.
  slash.screen = (from, to) => ctx.voxel.doors.segmentHit(from.x, from.y, from.z, to.x, to.y, to.z) !== null;
  const KICK_PUNT = { forward: KICK.propForward, up: KICK.propUp };
  slash.onWorldStrike = (from, dir, reach, kind) => {
    const doors = ctx.voxel.doors;
    // Loose props first (stools, tables, crates, barrels): a kick throws them, a weapon's Heavy
    // throws or breaks them, a light cut counts against a crate. Never through a shut door.
    doorEnd.copy(from).addScaledVector(dir, reach);
    const shut = doors.segmentHit(from.x, from.y, from.z, doorEnd.x, doorEnd.y, doorEnd.z);
    const struck = ctx.voxel.loose.strike(from, dir, shut ? shut.t * reach : reach, kind, kind === 'kick' ? KICK_PUNT : undefined) > 0;
    if (struck && kind !== 'blade') ctx.player.addShake(0.08);
    if (kind !== 'kick') return struck;
    // At belt height, or else a step higher: a door often stands one step up from the street.
    let hit: ReturnType<typeof doors.segmentHit> = null;
    for (const up of DOOR_KICK_HEIGHTS) {
      const y = from.y + up;
      doorEnd.copy(from).addScaledVector(dir, reach);
      const h = doors.segmentHit(from.x, y, from.z, doorEnd.x, y, doorEnd.z);
      if (!h) continue;
      const wall = ctx.world.raycast(from.x, y, from.z, dir.x, 0, dir.z, reach);
      if (wall && wall.distance < h.t * reach) continue;
      hit = h;
      break;
    }
    if (!hit) return struck;
    const door = doors.doors[hit.id], front = doors.inFront(hit.id, from.x, from.z);
    const result = doors.kick(hit.id, front);
    if (!result) return struck;
    doorEnd.set(hit.x, hit.y, hit.z);
    ctx.voxel.fx.burst({ position: doorEnd, color: 0xb8a890, count: result === 'burst' ? 10 : 4, speed: 2.4, life: 0.6, size: 0.4, gravity: 0.2, glow: false });
    ctx.player.addShake(result === 'burst' ? 0.16 : 0.07);
    if (result !== 'burst') return true;
    // Whoever stood behind it takes the leaf in the face: the kick's knock at half strength.
    const targets = projectiles.targets;
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive || Math.abs(m.position.y - door.center.y) > 2.5) continue;
      const dx = m.position.x - door.center.x, dz = m.position.z - door.center.z;
      if (dx * dx + dz * dz > 2.6 * 2.6 || doors.inFront(hit.id, m.position.x, m.position.z)) continue;
      doorKnock.set(dir.x, 0, dir.z).normalize().multiplyScalar(KICK.knock / 2).setY(KICK.lift / 2);
      m.takeDamage(Math.round(KICK.damage / 2), { from, impulse: doorKnock, source: 'player' });
    }
    return true;
  };
  // Power against hardness: a blow that meets a wall chips the voxel it landed on.
  slash.onWallStrike = (at, normal, power, spread) => {
    if (!(power > 0)) return;
    ctx.voxel.chip(at.x, at.y, at.z, power);
    if (!spread) return;
    // A kick: the four voxels around it in the plane of the face, at half power.
    const ax = Math.abs(normal.x) > 0.5 ? 0 : 1, ay = Math.abs(normal.y) > 0.5 ? 0 : 1, az = Math.abs(normal.z) > 0.5 ? 0 : 1;
    if (ax + ay + az !== 2) return;
    for (const s of [-1, 1]) {
      if (ax) ctx.voxel.chip(at.x + s, at.y, at.z, power / 2);
      if (ay) ctx.voxel.chip(at.x, at.y + s, at.z, power / 2);
      if (az && !(ax && ay)) ctx.voxel.chip(at.x, at.y, at.z + s, power / 2);
    }
  };
  const shield = new Shield(kit);
  const rocket = new Rocket(kit);
  const hammer = new Hammer(kit);
  const skills = new Skills(kit, { brace: (seconds) => shield.brace(seconds) });

  /** Grapple slot primary: fire, or let go if already hooked. */
  function grapplePrimary(): void {
    if (ctx.player.state.grappleActive) ctx.player.releaseGrapple();
    else ctx.player.fireGrapple();
  }

  /** The active slot's primary action. `held` = auto-repeat from a held button (no edge). */
  function primary(held: boolean): void {
    switch (ctx.game.activeSlot) {
      case SLOT_SWORD:
        if (!held) slash.press();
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

  // ---- what the fighter carries: two weapons and a launcher; `hand` says which weapon is out.
  const loadout: CombatLoadout = { primary: null, secondary: null, launcher: null, hand: 'primary' };
  let onHand: ((hand: CombatLoadout['hand']) => void) | null = null;

  function applyLoadout(): void {
    const key = loadout.hand === 'primary' ? loadout.primary : loadout.hand === 'secondary' ? loadout.secondary : null;
    kit.hand = parseWeapon(key) ? key : null;
    kit.launcher = isLauncher(loadout.launcher) ? loadout.launcher : null;
    kit.swordMult = statsOf(kit.hand).mult;
    kit.held.setHand(kit.hand);
    kit.held.setLauncher(kit.launcher);
    ctx.game.handWeapon = gearName(kit.hand);
    ctx.game.handLauncher = kit.launcher ? LAUNCHER_STATS[kit.launcher as keyof typeof LAUNCHER_STATS].name : '';
  }

  function setLoadout(next: Partial<CombatLoadout>): void {
    const p = next.primary === undefined ? loadout.primary : next.primary;
    const s = next.secondary === undefined ? loadout.secondary : next.secondary;
    const l = next.launcher === undefined ? loadout.launcher : next.launcher;
    let h = next.hand ?? loadout.hand;
    // An empty hand slot cannot be drawn: fall through to what there is.
    if (h === 'primary' && !p) h = s ? 'secondary' : 'fists';
    else if (h === 'secondary' && !s) h = p ? 'primary' : 'fists';
    if (p === loadout.primary && s === loadout.secondary && l === loadout.launcher && h === loadout.hand) return;
    loadout.primary = p;
    loadout.secondary = s;
    loadout.launcher = l;
    loadout.hand = h;
    slash.reset();
    applyLoadout();
  }

  /** `1` again: Primary -> Secondary -> Fists -> Primary, skipping an empty slot. */
  function cycleHand(): void {
    const order: CombatLoadout['hand'][] = ['primary', 'secondary', 'fists'];
    let i = order.indexOf(loadout.hand);
    for (let n = 0; n < 3; n++) {
      i = (i + 1) % 3;
      const h = order[i];
      if (h === 'fists' || (h === 'primary' ? loadout.primary : loadout.secondary)) break;
    }
    if (order[i] === loadout.hand) return;
    setLoadout({ hand: order[i] });
    ctx.audio.play('slot', 1, 1.2);
    ctx.hud.toast(ctx.game.handWeapon, '#ffe9b0');
    onHand?.(loadout.hand);
  }
  setLoadout({ primary: 'jian:wood_bronze', launcher: 'qi_launcher_t1' });
  applyLoadout();

  /** G: put the settlement the player stands in back as it was generated (everything else keeps its scars). */
  function resetTown(): void {
    const area = ctx.village?.resetBounds?.();
    ctx.voxel.resetTown(area);
    projectiles.clear();
    kit.arcs.clear();
    trail.clear();
    slash.reset();
    // (A change of weapon leaves the scorch marks where they are; putting the town back does not.)
    slash.scuffs.clear();
    lock.reset();
    rocket.reset();
    hammer.reset();
    skills.reset();
    shield.gate.reset();
    masters.reset();
    const state = ctx.player.state;
    ctx.player.heal(state.maxHp);
    state.qi = state.maxQi;
    state.strain = 0;
    state.stagger = 0;
    state.shieldLock = 0;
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
      // `1` while the weapon slot is already out: draw the next weapon.
      if (digit === SLOT_SWORD && ctx.game.activeSlot === SLOT_SWORD) cycleHand();
      selectSlot(digit);
      if (digit === SLOT_GRAPPLE) grapplePrimary();
      else if (digit === SLOT_FLY) ctx.player.toggleFlyingSword();
    }
    const before = ctx.game.activeSlot;
    // --- MMB / `: lock-on. While a lock is held the wheel moves it; otherwise it turns the hotbar.
    if (input.mousePressed(1) || input.pressed('Backquote')) lock.toggle();
    if (lock.target) {
      if (input.wheelSteps !== 0) lock.cycle(input.wheelSteps > 0 ? 1 : -1);
    } else hotbar.applyWheel();
    if (ctx.game.activeSlot !== before) hammer.refreshRange();

    // Shift+G is the realm's (a new realm restores the whole world itself).
    if (input.pressed('KeyG') && !(ctx.village && (input.down('ShiftLeft') || input.down('ShiftRight')))) resetTown();

    // --- R: jump to the hammer and swing (hold to keep swinging).
    if (input.pressed('KeyR')) selectSlot(SLOT_HAMMER);
    if (input.down('KeyR') && ctx.game.activeSlot === SLOT_HAMMER) hammer.trySwing();

    // --- LMB: edge-triggered action; sword / rocket / hammer auto-repeat while held.
    // (Staggered by a Guard Break: nothing answers.)
    if (ctx.player.state.stagger > 0) return;
    // --- X: kick (any slot).
    if (input.pressed('KeyX')) slash.tryKick();
    // The weapon slot reads the button itself: tap, hold to charge a Heavy, a click in a dash.
    if (ctx.game.activeSlot === SLOT_SWORD) return;
    if (input.mousePressed(0)) primary(false);
    else if (input.mouseDown(0)) primary(true);
  }

  function update(dt: number): void {
    const game = ctx.game;
    if (!game.tunerOpen) handleInput();

    ctx.game.swingAge = Math.min(99, ctx.game.swingAge + dt);
    shield.update(dt, ctx.input.mouseDown(2));
    const armed = !game.tunerOpen && game.activeSlot === SLOT_SWORD;
    slash.input(armed && ctx.input.mousePressed(0), armed && ctx.input.mouseDown(0), dt);
    slash.update(dt);
    lock.update(dt);
    rocket.update(dt);
    hammer.update(dt);
    skills.update(dt, !game.tunerOpen && ctx.player.state.stagger <= 0);
    kit.counters.update(dt);
    glyphs.update(dt);
    masters.update(dt);
    projectiles.update(dt);
    kit.arcs.update(dt, ctx.player.state.position);
    kit.held.update(dt);
    trail.update(dt, kit.held);

    const cd = game.slotCooldown;
    cd[SLOT_SWORD] = slash.cooldownFraction();
    cd[SLOT_GRAPPLE] = 0;
    cd[SLOT_FLY] = 0;
    cd[SLOT_ROCKET] = rocket.cooldownFraction();
    cd[SLOT_HAMMER] = hammer.cooldownFraction();
  }

  // A fresh life should not start inside a barrage that was already in the air.
  ctx.events.on('playerRespawn', () => projectiles.clear());

  /**
   * A melee blow at the player. A normal blow meets the raised shield: a Perfect Parry inside the
   * window, else it is absorbed as Strain (and a full gauge breaks the guard). A heavy blow
   * (`unblockable`) ignores the shield; holding it up into one only adds Strain.
   */
  function strikePlayer(damage: number, from: Vector3, opts?: StrikeOptions): 'hit' | 'block' | 'parry' | 'miss' {
    const state = ctx.player.state;
    if (state.hp <= 0) return 'miss';
    const heavy = !!opts?.unblockable;
    const weight = opts?.weight ?? (heavy ? 'heavy' : 'medium');
    const push = (opts?.knock ?? 0) * ctx.tuning.knockScale;
    const lift = opts?.lift ?? push * 0.45;
    // The player's own strike went active as this one did: the blades meet and both are thrown back.
    // A technique that answers this art is up (a brace, or a Step just taken): a Counter Clash.
    if (opts?.intent && kit.counters.defend(opts.intent, from)) return 'block';
    if (!heavy && slash.clashes(from)) {
      const dx = state.position.x - from.x, dz = state.position.z - from.z;
      const l = Math.hypot(dx, dz) || 1;
      ctx.player.applyImpulse(knock.set((dx / l) * IMPACT.clashPush, 0, (dz / l) * IMPACT.clashPush));
      state.strain = Math.min(state.maxStrain - 1, state.strain + IMPACT.clashStrain);
      state.strainIdle = 0;
      ctx.voxel.fx.flash(knock.set((from.x + state.position.x) / 2, from.y, (from.z + state.position.z) / 2), 0xffffff, 1.6, 0.1);
      projectiles.emitBurst(knock, 0xffffff, 18, 9, 0.3, 0.12, 0.4, null, 1);
      ctx.audio.play('parry', 0.6, 1.5);
      ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop.medium * ctx.tuning.hitStopScale);
      ctx.hud.toast('CLASH', '#ffffff');
      return 'block';
    }
    if (!heavy && state.shieldActive) {
      if (shield.canParry()) {
        shield.parry(from);
        return 'parry';
      }
      const o = shield.absorb(from, { damage, strain: opts?.strain ?? damage, knock: push, lift: 0, weight, from });
      if (state.hp > 0) ctx.player.applyImpulse(knock.set(o.knock.x, 0, o.knock.z));
      return 'block';
    }
    if (state.hurtTimer > 0) return 'miss';
    if (heavy) shield.strainFromHeavy();
    ctx.player.damage(damage, from);
    ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop[weight] * ctx.tuning.hitStopScale);
    ctx.player.addShake(IMPACT.shake[weight]);
    if (push && state.hp > 0) {
      const dx = state.position.x - from.x, dz = state.position.z - from.z;
      const l = Math.hypot(dx, dz) || 1;
      knock.set((dx / l) * push, lift, (dz / l) * push);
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
    get loadout() {
      return loadout;
    },
    setLoadout,
    cycleHand,
    set onHandChange(fn: ((hand: CombatLoadout['hand']) => void) | null) {
      onHand = fn;
    },
    lockOn: () => lock.toggle(),
    lockCycle: (dir: 1 | -1) => lock.cycle(dir),
    kick: () => slash.tryKick(),
    heavy: () => slash.tryHeavy(),
    setMastersPassive: (on: boolean) => masters.setPassive(on),
    castSkill: (i: number) => skills.cast(i),
    setTechniques: (specs) => skills.setTechniques(specs),
    update,
    selectSlot,
    primaryFire: () => primary(false),
    setShield: (on: boolean) => shield.setForced(on),
    resetTown,
  };
}
