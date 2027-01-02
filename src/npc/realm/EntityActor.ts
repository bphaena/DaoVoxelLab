/**
 * EntityActor — a figure from the entity pack standing in the world: an `EntityRig` (the bones),
 * a kinematic body (where its feet are, which way it faces) and a `CombatTarget` (it can be hit).
 *
 * It has no brain and no physics of its own: whoever owns it says where it stands each frame
 * (`place`) and how it moves (`pose`). The caravans drive theirs along the road; road foes get a
 * brain on top of the same three parts. An actor is `mortal` or not: one that is not (a cart,
 * an ox) takes the blow, flinches and stands; a mortal one loses `hp` and calls `onDeath` once.
 * A mortal actor's blows go through the impact model (`resolveHit`): one that holds a `stance`
 * (a humanoid) can block, gains Strain and can be Guard-Broken; one without (a beast) has no
 * gauge and reacts by the blow's weight alone. `outcome` is how the last blow was resolved.
 *
 * Rigs are built here and thrown away by `dispose()`. Geometry belongs to the pack's cache and
 * the material to whoever passed it in, so neither is disposed with the actor.
 */
import { Vector3, type Material, type Object3D } from 'three';
import { hitOf, type Outcome, type Stance } from '../../combat/impact';
import { bareHit } from '../fightCraft';
import type { CombatTarget, DamageInfo, ICombat } from '../../types';
import { applyPose, buildEntity, type EntityRig, type PoseInput } from '../../voxel/entities';

export interface EntityActorOptions {
  /** One shared entity material for everything the owner builds. */
  material: Material;
  /** Replaces the entity's default gear. */
  gear?: readonly string[];
  faction: NonNullable<CombatTarget['faction']>;
  /** Height of the hit point above the feet, and its radius. */
  centreY: number;
  hitRadius: number;
  /** Hit points; omitted = it cannot be killed (it only flinches). */
  hp?: number;
}

const FLINCH = 0.3;

export class EntityActor implements CombatTarget {
  readonly rig: EntityRig;
  /** Body centre: the aim and hit point. Kept in step by `place` / `follow`. */
  readonly position = new Vector3();
  readonly hitRadius: number;
  readonly faction: NonNullable<CombatTarget['faction']>;
  readonly mortal: boolean;
  readonly maxHp: number;
  hp: number;
  alive = true;
  /** What a lock-on plate calls it, and whether it is after the player right now (the owner says). */
  label?: string;
  hostile = false;
  /** A humanoid's guard: block, Strain, Guard Break. Null = no gauge (a beast, a cart). */
  stance: Stance | null = null;
  /** Mid heavy attack (a beast's charge): a light blow does not make it flinch. The owner says. */
  committed = false;
  /** How the last blow on a mortal actor was resolved (null before the first, and for a cart). */
  outcome: Outcome | null = null;
  /** Blows taken since it was built. */
  hits = 0;
  /** Called on every blow that lands (after `hp` is taken off a mortal actor). */
  onHit: ((actor: EntityActor, amount: number, info?: DamageInfo) => void) | null = null;
  /** Off the ground (air juggle); left undefined by whoever owns an actor that cannot be sent up. */
  airborne: boolean | undefined = undefined;
  /** Called once when a mortal actor's `hp` runs out. */
  onDeath: ((actor: EntityActor, info?: DamageInfo) => void) | null = null;

  private readonly centreY: number;
  private flinch = 0;
  private registered: ICombat | null = null;

  constructor(readonly entity: string, opts: EntityActorOptions) {
    this.rig = buildEntity(entity, { material: opts.material, gear: opts.gear });
    this.rig.root.rotation.order = 'YXZ';
    this.faction = opts.faction;
    this.centreY = opts.centreY;
    this.hitRadius = opts.hitRadius;
    this.mortal = opts.hp !== undefined;
    this.maxHp = opts.hp ?? Infinity;
    this.hp = this.maxHp;
  }

  get root(): Object3D {
    return this.rig.root;
  }

  get strain(): number | undefined {
    return this.stance?.strain;
  }

  get maxStrain(): number | undefined {
    return this.stance?.maxStrain;
  }

  /** Put it in the scene and make it hittable. */
  spawn(scene: Object3D, combat: ICombat): void {
    scene.add(this.rig.root);
    if (!this.registered) {
      combat.registerTarget(this);
      this.registered = combat;
    }
  }

  /** Which way a fighter with a guard faces (0 looks down -Z); a beast or a cart gives none. */
  get yaw(): number | undefined {
    return this.stance ? this.rig.root.rotation.y : undefined;
  }

  /** Feet at (x, y, z), facing `yaw` (0 = -Z), nose up by `pitch`. */
  place(x: number, y: number, z: number, yaw: number, pitch = 0): void {
    const r = this.rig.root;
    r.position.set(x, y, z);
    r.rotation.y = yaw;
    r.rotation.x = pitch;
    this.position.set(x, y + this.centreY, z);
  }

  /** The root was moved by someone else (`hitch`): bring the hit point along, on ground at `y`. */
  follow(y: number): void {
    const p = this.rig.root.position;
    p.y = y;
    this.position.set(p.x, y + this.centreY, p.z);
  }

  /** Pose the bones (absolute: a function of `t` and `state`). */
  pose(t: number, state: PoseInput): void {
    applyPose(this.rig, t, state);
  }

  /** Per frame: the flinch after a blow (a short shudder; it never moves the feet). */
  update(dt: number): void {
    if (this.flinch <= 0) return;
    this.flinch = Math.max(0, this.flinch - dt);
    const k = this.flinch / FLINCH;
    this.rig.root.rotation.z = Math.sin(this.flinch * 46) * 0.07 * k;
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    if (!this.alive) return;
    this.hits++;
    this.flinch = FLINCH;
    if (this.mortal) {
      if (this.stance) this.outcome = this.stance.take(hitOf(amount, info, this.position), this.position, this.hp);
      else this.outcome = bareHit(amount, info, this.position, this.committed, this.hp);
      amount = this.outcome.damage;
      this.hp -= amount;
      if (this.hp <= 0) {
        this.hp = 0;
        this.alive = false;
      }
    }
    this.onHit?.(this, amount, info);
    if (!this.alive) this.onDeath?.(this, info);
  }

  dispose(): void {
    this.registered?.unregisterTarget(this);
    this.registered = null;
    this.alive = false;
    this.onHit = null;
    this.onDeath = null;
    this.rig.root.removeFromParent();
  }
}
