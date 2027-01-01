/**
 * MasterBase — shared behaviour of the three training masters: HP, hit flash + wobble,
 * billboarded name / HP plate, floating damage numbers, bursting into qi at 0 HP and
 * reforming a few seconds later. Masters hover (no physics), so cratered ground under
 * them never matters.
 */
import * as THREE from 'three';
import type { DamageInfo, GameContext, IMaster, MasterKind } from '../types';
import type { CombatTarget, ProjectileSystem } from './Projectiles';
import { NamePlate, WHITE_HOT, makeGlowSprite } from './gfx';
import { inRing, sparEngagement } from './combatMath';

const DORMANT_TIME = 3;
/**
 * The masters are sparring partners, not sentries: they never attack first. Striking a master
 * starts a bout with THAT master, which lasts while the player stays inside the dojo ring (the
 * courtyard, its walls, the air above it), or for PROVOKED_SECONDS after the last blow when the
 * player is outside it but within ENGAGE_RANGE of the dojo centre.
 */
export const ENGAGE_RANGE = 28;
export const PROVOKED_SECONDS = 8;

export abstract class MasterBase implements IMaster, CombatTarget {
  abstract readonly kind: MasterKind;
  /** Body centre: aim point for the player, hit-test centre for projectiles. */
  readonly position = new THREE.Vector3();
  hp: number;
  hitRadius = 1.3;
  readonly faction = 'master' as const;
  /** Stood down by the Dojo Master: no attacks, no damage. */
  passive = false;

  /** Outer group: world position only (never rotated) — carries the name plate. */
  readonly group = new THREE.Group();
  /** Inner group: yaw, wobble and hit-pop scale. */
  readonly body = new THREE.Group();

  protected readonly home = new THREE.Vector3();
  protected dormant = 0;
  protected hitFlash = 0;
  protected wobble = 0;
  protected age = Math.random() * 10;
  /** Height of the body centre above the group origin. */
  protected centerHeight = 1.6;
  /** Height of the name plate's bottom edge above the group origin (just over the head). */
  protected plateHeight = 3.4;
  protected readonly plate: NamePlate;
  private readonly flashSprite: THREE.Sprite;
  private readonly tmp = new THREE.Vector3();

  constructor(
    protected readonly ctx: GameContext,
    protected readonly projectiles: ProjectileSystem,
    readonly name: string,
    readonly maxHp: number,
    spot: THREE.Vector3,
    protected readonly qiColor: number,
    plateColor: string,
  ) {
    this.hp = maxHp;
    this.home.copy(spot);
    this.group.position.copy(spot);
    this.group.add(this.body);
    this.plate = new NamePlate(name, plateColor);
    this.group.add(this.plate.sprite);
    this.flashSprite = makeGlowSprite(WHITE_HOT, 5, 0);
    this.flashSprite.visible = false;
    this.group.add(this.flashSprite);
  }

  /** What the target lock calls this master (`hp` and `maxHp` are fields above). */
  get label(): string {
    return this.name;
  }

  /** In a bout with the player right now. */
  get hostile(): boolean {
    return this.sparring && !this.passive;
  }

  /** Seconds this master stays willing to fight a player who is outside the ring (set by taking a hit). */
  protected provoked = 0;
  /** The player struck this master and has not left the ring since: the bout is on. */
  protected sparring = false;

  get alive(): boolean {
    return this.dormant <= 0;
  }

  /** Per-frame behaviour while alive (movement, attacks). */
  protected abstract tick(dt: number): void;
  /** Hide telegraph props etc. when dying / resetting. */
  protected abstract resetBehaviour(): void;

  forceAttack(): void {
    /* passive by default */
  }

  takeDamage(amount: number, opts?: DamageInfo): void {
    if (!this.alive || !(amount > 0) || this.passive) return;
    this.provoked = PROVOKED_SECONDS;
    this.sparring = true;
    const dealt = Math.round(amount);
    this.hp = Math.max(0, this.hp - dealt);
    this.hitFlash = 0.16;
    this.wobble = Math.min(1.4, this.wobble + 0.55 + dealt / 120);
    this.plate.set(this.hp / this.maxHp);

    const ctx = this.ctx;
    const numPos = this.tmp.copy(this.position);
    numPos.x += (Math.random() - 0.5) * 0.9;
    numPos.y += this.hitRadius * 0.7 + Math.random() * 0.5;
    numPos.z += (Math.random() - 0.5) * 0.9;
    ctx.hud.spawnDamageNumber(numPos, dealt, { crit: !!opts?.crit });
    ctx.events.emit('masterHit', { name: this.name, amount: dealt, position: this.position.clone() });
    this.projectiles.emitBurst(this.position, this.qiColor, opts?.crit ? 16 : 8, 6, 0.4, 0.16, 0.3, null, 1);

    if (this.hp <= 0) this.shatter();
  }

  /** Burst into qi motes and go dormant; reforms at full HP after a few seconds. */
  private shatter(): void {
    const fx = this.ctx.voxel.fx;
    this.dormant = DORMANT_TIME;
    this.group.visible = false;
    this.resetBehaviour();
    this.projectiles.emitBurst(this.position, this.qiColor, 70, 11, 1.1, 0.24, 0.15, null, 1);
    this.projectiles.emitBurst(this.position, WHITE_HOT, 24, 6, 0.7, 0.18, 0, null, 1);
    fx.flash(this.position, this.qiColor, 4.5, 0.35);
    fx.shockwave(this.position, this.qiColor, 5, 0.45);
    this.ctx.player.addShake(0.3);
    this.ctx.audio.play('explosion', 0.35, 1.8);
  }

  private reform(): void {
    this.dormant = 0;
    this.hp = this.maxHp;
    this.plate.set(1);
    this.group.visible = true;
    this.hitFlash = 0.3;
    this.wobble = 0.6;
    this.ctx.voxel.fx.shockwave(this.position, this.qiColor, 3, 0.4);
    this.projectiles.emitBurst(this.position, this.qiColor, 30, 4, 0.7, 0.18, -0.2, null, 1);
  }

  /** Full reset (G key): back home at full HP, attack timers cleared. */
  reset(): void {
    this.dormant = 0;
    this.provoked = 0;
    this.sparring = false;
    this.hp = this.maxHp;
    this.hitFlash = 0;
    this.wobble = 0;
    this.plate.set(1);
    this.group.visible = true;
    this.resetBehaviour();
    this.update(0);
  }

  update(dt: number): void {
    this.age += dt;
    if (this.dormant > 0) {
      this.dormant -= dt;
      if (this.dormant <= 0) this.reform();
      else return;
    }
    this.provoked = Math.max(0, this.provoked - dt);
    this.tick(dt);

    // Hit feedback: squash-pop, shiver and a white flash that decay in a blink.
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.wobble = Math.max(0, this.wobble - dt * 3.2);
    const pop = 1 + (this.hitFlash / 0.16) * 0.14;
    this.body.scale.setScalar(pop);
    this.body.rotation.z = Math.sin(this.age * 46) * this.wobble * 0.12;
    this.body.rotation.x = Math.cos(this.age * 39) * this.wobble * 0.1;
    const flash = this.flashSprite;
    flash.visible = this.hitFlash > 0;
    (flash.material as THREE.SpriteMaterial).opacity = Math.min(1, this.hitFlash / 0.16) * 0.85;

    this.position.copy(this.group.position);
    this.position.y += this.centerHeight;
    flash.position.set(0, this.centerHeight, 0);
    this.plate.sprite.position.set(0, this.plateHeight, 0);
    const cam = this.ctx.camera.position;
    this.plate.view(
      Math.hypot(
        cam.x - this.group.position.x,
        cam.y - (this.group.position.y + this.plateHeight),
        cam.z - this.group.position.z,
      ),
    );
  }

  /**
   * Is this master fighting the player? Only once the player has struck it: see `sparEngagement`.
   * Entering the dojo ring alone never draws fire.
   */
  protected playerEngaged(): boolean {
    const s = this.ctx.player.state;
    const lm = this.ctx.voxel.landmarks;
    const r = sparEngagement(
      s.hp > 0,
      this.passive,
      inRing(s.position, lm.dojoCenter, lm.dojoHalf.x, lm.dojoHalf.z),
      s.position.distanceTo(lm.dojoCenter) < ENGAGE_RANGE,
      this.provoked,
      this.sparring,
    );
    this.sparring = r.sparring;
    return r.engaged;
  }

  /** Distance-attenuated volume for a master's sounds. */
  protected volumeAtPlayer(maxDist = 70): number {
    const d = this.ctx.player.state.position.distanceTo(this.position);
    return Math.max(0, Math.min(1, 1.1 - d / maxDist));
  }
}
