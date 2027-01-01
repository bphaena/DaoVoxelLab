/**
 * Master Shen — the Dojo Master (plan §4.4).
 *
 * He stands in the dojo courtyard. [E] opens his lesson board:
 *   1  Spar — a friendly bout. His staff thrusts are telegraphed and parryable (a GOLD parry
 *      staggers him), his qi bolts can be reflected, and he will leap to wherever you stand.
 *      Nobody is hurt for real: four touches and the bout is his, fill his Strain and it is yours.
 *   Skills — he teaches each Qi skill the moment the player's Combat Level allows it.
 * The ranged dojo masters stand down while the board is open or a bout is on.
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, GameContext, VillageHudState, VillageJobOption } from '../types';
import { NamePlate } from '../combat/gfx';
import { leadTarget } from '../combat/combatMath';
import { SKILL_COST, SKILL_NAMES } from '../combat/Skills';
import { martialLevel, xpForNext } from '../sim';
import { NpcBody } from './NpcBody';
import { nearestStandable, type Cell } from './Pathfinder';
import { GUARD, GuardBrain, type GuardSense } from './GuardBrain';
import type { VillageRuntime } from './VillageRuntime';
import { VillagerAvatar, type AvatarPose } from './VillagerAvatar';

const REACH = 3.6;
/** His guard: the same Strain gauge the player has. Every point of damage dealt fills it by one. */
const MAX_STRAIN = 220;
const TOUCHES = 4;
const RING = 24; // step this far from the courtyard centre and the bout is forfeit
const SKILL_KEY = ['C', 'V', 'Q'];
const SKILL_TEXT = [
  'Leap and crash down: a shockwave that hurls everything around you away. From the air it is a meteor.',
  'A wide crescent of sword qi that flies far and cuts through every foe in its path.',
  'An open palm of thunder: blasts foes back and bursts incoming projectiles. Harms no building.',
];
const BOLT_COLOR = 0xffe0a0;

export class DojoMaster implements CombatTarget {
  readonly position = new THREE.Vector3();
  readonly hitRadius = 0.8;
  readonly faction = 'master' as const;
  readonly label = 'Master Shen';
  readonly maxStrain = MAX_STRAIN;
  get hostile(): boolean {
    return this.sparring;
  }
  /** Only a sparring partner can be struck. */
  get alive(): boolean {
    return this.sparring;
  }

  /** True while his board is open (PlayerJobs leaves the shared board alone). */
  panelOpen = false;
  sparring = false;
  strain = 0;
  private touches = 0;
  private hpSeen = 100;
  private hpBefore = 100;
  private countdown = 0;
  private readonly body: NpcBody;
  private readonly avatar: VillagerAvatar;
  private readonly plate: NamePlate;
  private readonly brain = new GuardBrain();
  private readonly spot: Cell;
  private repath = 0;
  private wasTelegraph = false;
  private readonly pose: AvatarPose = { x: 0, y: 0, z: 0, yaw: 0, walkSpeed: 0, onGround: true };
  private readonly sense: GuardSense = { dt: 0, mode: 'calm', dist: 0, dy: 0, visible: true, airborne: false, onGround: true };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  constructor(private readonly ctx: GameContext, private readonly runtime: VillageRuntime, private readonly hud: VillageHudState) {
    const c = ctx.voxel.landmarks.dojoCenter;
    // Out on the open tiles west of the centre orb (the Fire Master has the east side): room to
    // circle him, and nothing between the lens and the bout.
    this.spot = nearestStandable(ctx.world, Math.round(c.x) - 8, Math.round(c.y), Math.round(c.z) + 1, 4) ?? { x: Math.round(c.x) - 8, y: Math.round(c.y), z: Math.round(c.z) + 1 };
    this.body = new NpcBody(ctx.world, runtime.paths, { speed: 4.6 });
    this.body.placeAt(this.spot);
    this.avatar = new VillagerAvatar({ id: 99, name: 'Master Shen', role: 'scribe', title: 'Dojo Master', tool: 'staff' });
    ctx.scene.add(this.avatar.root);
    this.plate = new NamePlate('MASTER SHEN', '#ffb24a');
    this.plate.sprite.visible = false;
    ctx.scene.add(this.plate.sprite);
    ctx.combat.registerTarget(this);
    ctx.events.on('playerRespawn', () => this.endSpar(false, true));
  }

  get feet(): { x: number; y: number; z: number } {
    return this.body.position;
  }

  /** False while his town has no bodies: he is out of the scene and out of the fight. */
  present = true;

  /** The Dojo's town was hydrated / dehydrated: the master comes and goes with it. */
  setPresent(on: boolean): void {
    if (on === this.present) return;
    this.present = on;
    if (on) {
      this.body.placeAt(this.spot);
      this.ctx.scene.add(this.avatar.root);
      this.ctx.combat.registerTarget(this);
    } else {
      this.endSpar(false, true);
      if (this.panelOpen) this.close();
      this.body.setGoal(null);
      this.avatar.root.removeFromParent();
      this.plate.sprite.visible = false;
      this.ctx.combat.unregisterTarget(this);
    }
  }

  private get sim() {
    return this.runtime.sim;
  }

  /** In reach and free to talk? */
  inReach(): boolean {
    if (this.sparring || !this.present) return false;
    const p = this.ctx.player.state.position, b = this.body.position;
    return Math.hypot(p.x - b.x, p.z - b.z) < REACH && Math.abs(p.y - b.y) < 3;
  }

  prompt(): { key: string; text: string; detail?: string } {
    const P = this.sim.state.player, cfg = this.sim.config;
    const ready = cfg.skillLevels.some((lv, i) => !P.skills[i] && martialLevel(cfg, P.xp) >= lv);
    return { key: 'E', text: 'Talk to Master Shen', detail: ready ? 'He has a new skill to teach you' : 'Spar · learn Qi skills' };
  }

  // ------------------------------------------------------------------ lesson board

  open(): void {
    const learned = this.sim.playerLearnSkills();
    this.runtime.pump();
    for (const i of learned) {
      this.ctx.hud.toast(`SKILL LEARNED · ${SKILL_NAMES[i].toUpperCase()}  [${SKILL_KEY[i]}]`, '#6ff2e0');
      this.ctx.audio.play('repairComplete', 0.8, 1.1 + i * 0.12);
    }
    if (learned.length === 0) this.ctx.audio.play('ui', 0.7, 1.1);
    this.panelOpen = true;
    this.hud.board.open = true;
    this.ctx.combat.setMastersPassive(true);
    this.fill();
  }

  private close(): void {
    this.panelOpen = false;
    this.hud.board.open = false;
    if (!this.sparring) this.ctx.combat.setMastersPassive(false);
  }

  private fill(): void {
    const P = this.sim.state.player, cfg = this.sim.config, b = this.hud.board;
    const level = martialLevel(cfg, P.xp), next = xpForNext(cfg, P.xp);
    const day = Math.floor(this.sim.state.minute / 1440) + 1;
    b.title = 'Master Shen';
    b.subtitle = `"Show me your form." Combat Level ${level} · ${P.xp} XP${next > 0 ? ` (next level at ${next})` : ''} — earned by sparring, clearing the cave and defending the village.`;
    const options: VillageJobOption[] = [{
      key: '1', id: 'spar', title: 'Spar with Master Shen',
      detail: 'Fill his Strain to break his guard. Parry the staff, reflect the bolts. Four clean touches and the bout is his. Nobody is hurt.',
      pay: `${P.sparWinDay === day ? '—' : `+${cfg.xpSparWin} XP`} win · ${P.sparLossDay === day ? '—' : `+${cfg.xpSparLoss} XP`} lesson`,
      wanted: false, active: false,
    }];
    for (let i = 0; i < 3; i++) {
      const have = P.skills[i];
      options.push({
        key: SKILL_KEY[i], id: `skill${i}`, title: SKILL_NAMES[i], detail: SKILL_TEXT[i], pay: `${SKILL_COST[i]} Qi`,
        wanted: false, active: have, tag: have ? 'LEARNED' : `COMBAT LEVEL ${cfg.skillLevels[i]}`,
      });
    }
    b.options = options;
    b.footer = 'Press 1 to spar · E to close';
  }

  private panelKeys(): void {
    const input = this.ctx.input;
    if (input.rawPressed('Digit1') || input.rawPressed('Numpad1')) {
      this.close();
      this.startSpar();
      return;
    }
    const p = this.ctx.player.state.position, b = this.body.position;
    if (input.rawPressed('KeyE') || input.rawPressed('Escape') || Math.hypot(p.x - b.x, p.z - b.z) > 7) {
      this.close();
      this.ctx.audio.play('ui', 0.5, 0.9);
      return;
    }
    this.fill();
  }

  // ------------------------------------------------------------------ sparring

  startSpar(): void {
    if (this.sparring) return;
    const ctx = this.ctx;
    this.sparring = true;
    this.strain = 0;
    this.touches = 0;
    this.countdown = 1.4;
    this.hpBefore = ctx.player.state.hp;
    this.brain.reset();
    this.plate.set(0);
    ctx.combat.setMastersPassive(true);
    ctx.hud.toast('SPAR · fill his Strain — parry the staff, reflect the bolts', '#ffd76a');
    ctx.audio.play('swordSummon', 0.7, 0.9);
  }

  private endSpar(won: boolean, silent = false): void {
    if (!this.sparring) return;
    const ctx = this.ctx;
    this.sparring = false;
    this.plate.sprite.visible = false;
    this.avatar.setCombat('none');
    this.body.speedScale = 1;
    this.body.setGoal(this.spot, { arriveRadius: 0.6 });
    ctx.combat.setMastersPassive(false);
    if (silent) return;
    // A lesson, not a beating: whatever it cost is given back.
    const lost = this.hpBefore - ctx.player.state.hp;
    if (lost > 0) ctx.player.heal(lost);
    const xp = this.sim.playerSpar(won);
    this.runtime.pump();
    if (won) {
      ctx.hud.toast(xp > 0 ? `BOUT WON · +${xp} XP — "Well struck."` : 'BOUT WON — "Again tomorrow."', '#9be7a8');
      ctx.audio.play('repairComplete', 0.8, 1.3);
      this.avatar.emote('happy', 3);
    } else {
      ctx.hud.toast(xp > 0 ? `BOUT LOST · +${xp} XP — "Watch the shoulder, not the spear."` : 'BOUT LOST — "Breathe. Come back tomorrow."', '#ffb45a');
      ctx.audio.play('ui', 0.7, 0.7);
    }
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    if (!this.sparring || !(amount > 0) || this.countdown > 0) return;
    const dealt = Math.round(amount);
    this.strain = Math.min(MAX_STRAIN, this.strain + dealt);
    this.plate.set(this.strain / MAX_STRAIN);
    const p = this.v3.copy(this.position);
    p.y += 1;
    this.ctx.hud.spawnDamageNumber(p, dealt, { crit: !!info?.crit });
    const imp = info?.impulse;
    if (imp) this.body.impulse(imp.x * 0.6, Math.min(5, imp.y * 0.6), imp.z * 0.6);
    if (dealt >= 30) this.brain.stagger(0.5);
    if (this.strain >= MAX_STRAIN) this.endSpar(true);
  }

  private touch(): void {
    this.touches++;
    if (this.touches >= TOUCHES || this.ctx.player.state.hp <= 20) this.endSpar(false);
    else this.ctx.hud.toast(`TOUCH ${this.touches} / ${TOUCHES}`, '#ffb45a');
  }

  private spar(dt: number): void {
    const ctx = this.ctx, state = ctx.player.state, body = this.body, p = body.position, t = state.position;
    const c = ctx.voxel.landmarks.dojoCenter;
    if (Math.hypot(t.x - c.x, t.z - c.z) > RING) {
      ctx.hud.toast('YOU LEFT THE COURTYARD — bout forfeit', '#ffb45a');
      this.endSpar(false);
      return;
    }
    if (this.countdown > 0) {
      this.countdown -= dt;
      this.avatar.setCombat('ready');
      body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
      return;
    }
    this.repath -= dt;
    body.speedScale = 1.5;
    const s = this.sense;
    s.dt = dt;
    s.mode = 'hostile';
    s.dist = Math.hypot(t.x - p.x, t.z - p.z);
    s.dy = t.y - p.y;
    s.visible = ctx.world.lineOfSight(p.x, p.y + 1.5, p.z, t.x, t.y + 1, t.z);
    s.onGround = body.onGround;
    s.airborne = state.flying || (!state.onGround && !ctx.world.isSolidAt(t.x, t.y - 2.5, t.z));
    const it = this.brain.step(s);

    if (it.move === 'approach') {
      if (this.repath <= 0) {
        this.repath = 0.4;
        body.setGoal(nearestStandable(ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 2) ?? this.runtime.ground(t.x, t.z), { arriveRadius: 1.3 });
      }
    } else {
      if (body.goal) body.setGoal(null);
      body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    }
    if (it.telegraph !== 'none' && !this.wasTelegraph) ctx.audio.play('telegraph', 0.45, it.telegraph === 'thrust' ? 1.3 : 1.7);
    this.wasTelegraph = it.telegraph !== 'none';
    this.avatar.setCombat(it.telegraph === 'none' ? 'ready' : it.telegraph, it.telegraphFrac);

    if (it.thrust) {
      this.avatar.strike();
      ctx.audio.play('slash', 0.5, 0.9);
      if (s.dist <= GUARD.thrustReach + 0.7 && Math.abs(s.dy) <= 2) {
        const r = ctx.combat.strikePlayer(6, this.v1.set(p.x, p.y + 1.2, p.z), { knock: 6 });
        if (r === 'parry') {
          this.brain.stagger(GUARD.parryStagger);
          const d = s.dist || 1;
          body.impulse(((p.x - t.x) / d) * 7, 3, ((p.z - t.z) / d) * 7);
          this.takeDamage(25, { crit: true });
        } else if (r === 'hit') this.touch();
      }
    }
    if (it.bolt) {
      this.avatar.strike();
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      const from = this.v1.set(p.x - fx * 0.6, p.y + 1.45, p.z - fz * 0.6);
      const aim = leadTarget(from, this.v2.set(t.x, t.y + 1, t.z), state.velocity, 24, 0.6, 1, this.v3);
      ctx.combat.spawnProjectile({
        kind: 'orb', team: 'enemy', source: this, position: from, velocity: aim.sub(from).normalize().multiplyScalar(24), radius: 0.32,
        damage: 5, craterRadius: 0, color: BOLT_COLOR, life: 2, reflectDamage: 40,
      });
      ctx.audio.play('fireball', 0.35, 1.8);
    }
    if (it.leap) {
      const cell = nearestStandable(ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 3);
      if (cell && Math.abs(cell.y - t.y) < 2.5) {
        ctx.voxel.fx.shockwave(this.v1.set(p.x, p.y + 0.2, p.z), BOLT_COLOR, 2.5, 0.3);
        ctx.audio.play('doubleJump', 0.6, 0.8);
        body.hopTo(cell);
      }
    }
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    if (!this.present) return;
    const ctx = this.ctx, body = this.body;
    if (this.panelOpen) this.panelKeys();
    // A bolt that got through since last frame counts as a touch too.
    if (this.sparring && this.countdown <= 0 && ctx.player.state.hp < this.hpSeen - 0.5) this.touch();
    if (this.sparring) this.spar(dt);
    else if (!this.panelOpen && !body.goal) {
      // At rest he watches whoever comes near.
      const t = ctx.player.state.position, p = body.position;
      if (Math.hypot(t.x - p.x, t.z - p.z) < 12) body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    }
    body.update(dt);
    body.drainEvents();
    this.hpSeen = ctx.player.state.hp;
    this.position.set(body.position.x, body.position.y + 0.95, body.position.z);

    const rp = body.renderPosition, cam = ctx.voxel.viewPosition;
    const dist = Math.hypot(rp.x - cam.x, rp.y - cam.y, rp.z - cam.z);
    body.visible = dist < 110;
    const pose = this.pose;
    pose.x = rp.x;
    pose.y = rp.y;
    pose.z = rp.z;
    pose.yaw = body.yaw;
    pose.walkSpeed = body.walkSpeed;
    pose.onGround = body.onGround;
    this.avatar.setAction(body.moving && body.walkSpeed > 0.25 ? 'walk' : 'idle');
    this.avatar.update(dt, pose, ctx.camera, dist);
    if (this.sparring) {
      this.plate.sprite.position.set(rp.x, rp.y + 2.45, rp.z);
      this.plate.view(dist);
    }
  }

  /** New village / world reset. */
  reset(): void {
    this.endSpar(false, true);
    this.panelOpen = false;
    this.body.placeAt(this.spot);
    this.body.setGoal(null);
  }
}
