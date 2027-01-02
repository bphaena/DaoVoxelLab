/**
 * Slot 1 — the weapon in hand. One driver for every class (fists, jian, twin daggers, dao,
 * zhanmadao, spear, staff): the class's numbers come from `weapons/classes.ts`, the swing from here.
 *
 *   LMB tap      the combo: each click is a hit, the last one is the finisher (the jian's also
 *                launches a short crescent wave)
 *   LMB hold     charge, release for the class's Heavy (8 Qi)
 *   LMB in a dash  the class's Dash art (10 Qi on top of the dash's stamina pip)
 *   X            kick, with any weapon: short, heavy, goes through a block stance (1 stamina pip)
 *
 * Every hit goes out with a weight and Strain (see impact.ts); hit-stop and shake follow the
 * weight. A chain ends in its finisher's recovery pause. A blade's Heavy cuts enemy projectiles
 * out of the air; its light hits do not.
 *
 * Destruction is power against hardness (see BLOCK_POWER in combatMath): a blade that meets a wall
 * throws sparks, dust and an impact ring, and chips it by the weapon's block power.
 */
import * as THREE from 'three';
import { flatForward, lookDirection } from '../types';
import type { CombatTarget } from '../types';
import { LOCK, steerYaw, yawTo } from './lockMath';
import type { CombatKit } from './kit';
import { aimQuaternion, coneArc, makeArcMaterial } from './ArcFx';
import type { Projectile } from './Projectiles';
import { CRATER, inCone } from './combatMath';
import { QI_CYAN, WHITE_HOT } from './gfx';
import { IMPACT, airBlow, headroomOver, type Weight } from './impact';
import { Scuffs } from './Scuff';
import { CLASS_STATS, DASH_ART_QI, DASH_ART_WINDOW, HEAVY_QI, KICK, statsOf, type ArtStats, type ResolvedStats } from './weapons/classes';
import { dashMove, heavyMove, kickMove, lightMove } from './anim';
import { ART_RECOVERY, DASH_ART_TIME, HEAVY_WINDUP, MULTI_HIT_GAP, dashTiming, heavyTiming, kickTiming, lightTiming } from './strikeTiming';

const COMBO_RESET = 0.9;
const ARC_TIME = 0.18;
const WAVE_SPEED = 36;
const WAVE_LIFE = 0.42;
/** A click this long before the cooldown ends still counts (so a combo never eats an input). */
const BUFFER = 0.18;
/** Pale steel for a bare-handed blow (Qi cyan belongs to blades). */
const FIST_COLOR = 0xf2ead8;
/** The crescent's inner edge by the weight of the blow: a dagger's is a sliver, a zhanmadao's a slab. */
const ARC_BAND: Record<Weight, readonly [number, number]> = { light: [0.7, 1], medium: [0.54, 1], heavy: [0.42, 1], finisher: [0.34, 1] };
/** A blade draws its own ribbon (`TipTrail`): its crescent is the quieter of the two. */
const BLADE_ARC_OPACITY = 0.55;
const cosHalf = (degrees: number): number => Math.cos((Math.min(360, degrees) / 2) * (Math.PI / 180));

/** What one strike does, whatever threw it. */
interface Strike {
  reach: number;
  cone: number;
  ring?: boolean;
  damage: number;
  strain: number;
  knock: number;
  lift: number;
  weight: Weight;
  unblockable?: boolean;
  crit?: boolean;
  side: 1 | -1;
  blockPower: number;
  backstab?: number;
  /** An art's payoff on the ones it hits: extra lift, a launch, dust under whoever it sends up. */
  pop?: number;
  launch?: { lift: number; hang: number };
  dustUnder?: number;
  /** Lands without hit-stop (the first of a two-hit art: the stop belongs to the second). */
  quiet?: boolean;
}

/** Stone dust. */
const DUST = 0xb8b0a4;
/** Seconds between an art's shockwave rings. */
const RING_GAP = 0.06;
/** How far below the chest the ground is looked for under an art's dust and rings. */
const GROUND_SCAN = 5;

interface QueuedRing {
  t: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: number;
}

/** A strike that lands a moment after it was thrown (kick, Heavy, a Dash art's arrival). */
interface Pending {
  t: number;
  kind: 'kick' | 'heavy' | 'art';
  art: ArtStats | null;
  hitsLeft: number;
}

/** Scars of light a blade leaves on stone (drawn on the surface, fading; the stone is untouched). */
const SCARS = 6;
const SCAR_LIFE = 0.6;
/** A long thin diamond in the XY plane, 1 x 1: scaled to the length and width of the cut. */
const SCAR_GEO = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0, -0.5, 0, 0.5, 0, 0, 0, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
})();

interface Scar {
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  life: number;
}

export class Melee {
  /** Seconds until the next swing may start. */
  cooldown = 0;
  /** Seconds until the next kick. */
  kickCooldown = 0;
  /** 0..1 while a Heavy is being charged (the hand glows), else 0. */
  charge = 0;
  private combo = 0;
  private sinceSlash = 99;
  private buffered = 0;
  private holdTime = 0;
  private pending: Pending | null = null;
  private lastCadence = 0.28;
  /** Picks a target for a Dash art to steer at (set by the lock-on module). */
  softAim: ((reach: number) => CombatTarget | null) | null = null;
  /** The camera follows a soft-aimed art part of the way for `time` seconds, then lets go. */
  onAssist: ((target: CombatTarget, time: number) => void) | null = null;
  onAssistEnd: (() => void) | null = null;
  /**
   * What a kick or a weapon does to the world beyond voxels (doors, loose props): `'blade'` is one
   * light hit of a weapon, `'heavy'` its Heavy. Returns true if it struck something.
   */
  onWorldStrike: ((from: THREE.Vector3, dir: THREE.Vector3, reach: number, kind: 'kick' | 'blade' | 'heavy', power: number) => boolean) | null = null;
  /** Something that is not a voxel stands between the two points and stops a blow (a shut door). */
  screen: ((from: THREE.Vector3, to: THREE.Vector3) => boolean) | null = null;
  /** While > 0 a Heavy's live arc keeps cutting projectiles that fly into it. */
  private cutTimer = 0;
  private readonly cutDir = new THREE.Vector3();
  private cutRange = 4.8;
  private cutCos = 0.57;

  private readonly scars: Scar[] = [];
  /** Scorch marks on the ground, and the rings an art still has to throw. */
  readonly scuffs: Scuffs;
  private readonly ringQueue: QueuedRing[] = [];
  /** Re-lifts each target has taken this airtime (air juggle); forgotten when it lands. */
  private readonly juggled = new Map<CombatTarget, number>();
  private scarCursor = 0;
  private readonly scarX = new THREE.Vector3();
  private readonly scarY = new THREE.Vector3();
  private readonly scarBasis = new THREE.Matrix4();
  private readonly scarAlong = new THREE.Vector3();
  private readonly scarPos = new THREE.Vector3();

  private readonly dir = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  // Crescent wave visual riding on its projectile.
  private readonly waveMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private wave: Projectile | null = null;
  private waveSerial = 0;

  constructor(private readonly kit: CombatKit) {
    this.scuffs = new Scuffs(kit.ctx.scene);
    this.waveMesh = new THREE.Mesh(kit.arcs.crescent, makeArcMaterial(QI_CYAN));
    this.waveMesh.visible = false;
    this.waveMesh.frustumCulled = false;
    this.waveMesh.renderOrder = 7;
    this.waveMesh.material.uniforms.uProgress.value = 0.6; // whole crescent lit
    kit.ctx.scene.add(this.waveMesh);

    const scarMesh = (hex: number) => {
      const m = new THREE.Mesh(SCAR_GEO, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 7;
      kit.ctx.scene.add(m);
      return m;
    };
    for (let i = 0; i < SCARS; i++) this.scars.push({ core: scarMesh(0xffffff), glow: scarMesh(QI_CYAN), life: 0 });
  }

  /** Lay a fading line of light on the surface at `at` (normal `n`), along the stroke `along`. */
  private scar(at: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, length: number): void {
    // The stroke's direction flattened onto the surface; any in-plane direction if it met it head on.
    const x = this.scarX.copy(along).addScaledVector(n, -along.dot(n));
    if (x.lengthSq() < 1e-4) x.set(n.y, n.z, n.x).addScaledVector(n, -(n.y * n.x + n.z * n.y + n.x * n.z));
    if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
    x.normalize();
    const y = this.scarY.crossVectors(n, x).normalize();
    this.scarBasis.makeBasis(x, y, n);
    const sc = this.scars[this.scarCursor];
    this.scarCursor = (this.scarCursor + 1) % SCARS;
    sc.life = SCAR_LIFE;
    for (const m of [sc.core, sc.glow]) {
      m.quaternion.setFromRotationMatrix(this.scarBasis);
      m.position.copy(at).addScaledVector(n, m === sc.core ? 0.03 : 0.02);
      m.visible = true;
    }
    sc.core.scale.set(length, 0.14, 1);
    sc.glow.scale.set(length * 1.15, 0.55, 1);
    sc.core.material.opacity = 1;
    sc.glow.material.opacity = 0.55;
  }

  cooldownFraction(): number {
    return Math.max(0, Math.min(1, this.cooldown / Math.max(0.05, this.lastCadence)));
  }

  /** The numbers of whatever is in hand right now (the Feel Tuner's damage and scales applied). */
  stats(): ResolvedStats {
    const t = this.kit.ctx.tuning;
    const s = statsOf(this.kit.hand);
    const base = { unarmed: t.fistDamage, jian: t.slashDamage, twin_daggers: t.daggerDamage, dao: t.daoDamage, greatsword: t.greatswordDamage, spear: t.spearDamage, staff: t.staffDamage }[s.cls];
    s.damage = base * s.mult;
    s.cadence *= Math.max(0.2, t.weaponCadenceScale);
    s.reach *= Math.max(0.2, t.weaponReachScale);
    return s;
  }

  private busy(): boolean {
    const state = this.kit.ctx.player.state;
    return state.hp <= 0 || state.stagger > 0 || this.pending !== null;
  }

  /**
   * LMB on the weapon slot. `pressed` = clicked this frame, `down` = held. A tap swings at once;
   * holding past the charge time and letting go throws the class's Heavy; a click in the first
   * moments of a dash throws the Dash art.
   */
  /** A click: the Dash art inside a dash, else the next hit of the combo (buffered if a swing is still out). */
  press(): void {
    const state = this.kit.ctx.player.state;
    if (!this.busy()) {
      const art = this.stats().dashArt;
      if (art && (state.mode === 'dash' || state.timeSinceDash < DASH_ART_WINDOW) && !state.flying) {
        if (this.tryDashArt(art)) return;
      }
    }
    if (!this.tryFire()) this.buffered = BUFFER;
  }

  input(pressed: boolean, down: boolean, dt: number): void {
    const { ctx } = this.kit;
    const chargeTime = Math.max(0.12, ctx.tuning.heavyChargeTime);
    if (pressed) {
      this.holdTime = 0;
      this.press();
      return;
    }
    if (down) {
      this.holdTime += dt;
      const was = this.charge;
      this.charge = this.busy() ? 0 : Math.max(0, Math.min(1, (this.holdTime - chargeTime * 0.4) / (chargeTime * 0.6)));
      // The body coils for the Heavy as the charge builds.
      if (this.charge > 0) {
        const coil = heavyMove(this.stats().cls);
        this.kit.held.hold(coil, coil.marks.anticipate * this.charge);
      } else this.kit.held.hold(null);
      if (this.charge >= 1 && was < 1) {
        // Charged: a glint and a rising note say "let go".
        ctx.audio.play('telegraph', 0.35, 1.9);
        ctx.voxel.fx.flash(this.hand(this.v), this.kit.hand ? QI_CYAN : FIST_COLOR, 0.9, 0.12);
      }
      return;
    }
    // Released.
    if (!(this.charge >= 1 && this.holdTime >= chargeTime && this.tryHeavy())) this.kit.held.hold(null);
    this.charge = 0;
    this.holdTime = 0;
  }

  /** Roughly where the weapon hand is (for glints). */
  private hand(out: THREE.Vector3): THREE.Vector3 {
    const state = this.kit.ctx.player.state;
    lookDirection(state.yaw, 0, out);
    return out.multiplyScalar(0.5).add(state.position).setY(state.position.y + 1.15);
  }

  private aim(): void {
    const state = this.kit.ctx.player.state;
    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
  }

  /** Try to swing now. Returns true if a swing started. */
  tryFire(): boolean {
    if (this.cooldown > 0 || this.busy()) return false;
    const { ctx, arcs, held, projectiles } = this.kit;
    const state = ctx.player.state;
    const st = this.stats();
    const fists = st.cls === 'unarmed';

    if (this.sinceSlash > COMBO_RESET) this.combo = 0;
    const step = this.combo % st.hits;
    const finisher = step === st.hits - 1;
    this.combo = (step + 1) % st.hits;
    this.sinceSlash = 0;
    // The chain's last hit is followed by its recovery: the next chain cannot start until it is over.
    this.cooldown = this.lastCadence = st.cadence + (finisher ? st.finisher.recovery * Math.max(0.2, ctx.tuning.weaponCadenceScale) : 0);
    this.buffered = 0;
    ctx.game.swingAge = 0;

    this.aim();
    const side: 1 | -1 = step % 2 === 1 ? -1 : 1;
    const color = fists ? FIST_COLOR : QI_CYAN;

    // --- visual: a crescent for a cut, a tight upright sliver for a thrust or a punch.
    const pokes = st.swing === 'thrust' || st.swing === 'punch';
    const big = finisher && !pokes;
    arcs.spawn(
      {
        origin: this.chest,
        dir: this.dir,
        roll: big ? Math.PI / 2 - 0.2 : pokes ? Math.PI / 2 + side * 0.25 : side * 0.62,
        radius: st.reach * (pokes ? 0.62 : big ? 0.96 : 0.77),
        color,
        duration: big ? ARC_TIME * 1.25 : Math.min(ARC_TIME, st.cadence * 0.8),
        sweep: side,
        arc: coneArc(st.cone),
        band: ARC_BAND[st.weight],
        opacity: fists ? 1 : BLADE_ARC_OPACITY,
      },
      state.position,
    );
    // The body throws the hit: this step of the class's form.
    held.play(lightMove(st.cls, step), lightTiming(st.cadence).duration);
    ctx.audio.play('slash', fists ? 0.55 : 1, (finisher ? 0.8 : 1 + (step % 3) * 0.12) * (fists ? 1.5 : st.weight === 'heavy' ? 0.72 : 1));
    ctx.player.addShake(finisher ? 0.14 : 0.06);

    // Sparks thrown off the blade along the stroke.
    this.v.copy(this.chest).addScaledVector(this.dir, st.reach * 0.45);
    if (!fists) projectiles.emitBurst(this.v, color, finisher ? 16 : 9, 9, 0.28, 0.13, 0.1, this.dir, 0.7);

    // --- light forward lunge on the ground.
    if (state.onGround && !state.flying) {
      ctx.player.applyImpulse(flatForward(state.yaw, this.fwd).multiplyScalar(st.lunge));
    }

    const f = st.finisher;
    const hits = this.strike({
      reach: st.reach, cone: st.cone,
      damage: st.damage * (finisher ? f.damage : 1),
      strain: st.strain * (finisher ? f.strain : 1),
      knock: st.knock * (finisher ? f.knock : 1),
      lift: finisher ? f.lift : st.lift,
      weight: finisher ? f.weight : st.weight,
      crit: finisher, side, blockPower: st.blockPower,
    }, false);
    // A weapon's cut lands on a loose prop before it lands on the wall behind it.
    const world = !fists && (this.onWorldStrike?.(this.chest, this.dir, st.reach * 0.75, 'blade', st.blockPower) ?? false);
    if (!world) this.strikeWall(big, big ? Math.PI / 2 - 0.2 : side * 0.62, st.reach * 0.75, fists ? 'fist' : pokes ? 'point' : 'edge', st.blockPower);
    void hits;

    if (finisher && f.wave) this.launchWave(st);
    return true;
  }

  /**
   * Resolve one strike from the chest along the aim: every living target in reach and arc is hit.
   * Returns how many things it struck (targets, and shots cut from the air when `cuts`).
   */
  private strike(o: Strike, cuts: boolean): number {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const cos = cosHalf(o.cone);
    let hits = 0;
    const targets = projectiles.targets;
    for (let i = targets.length - 1; i >= 0; i--) {
      const m = targets[i];
      if (!m || !m.alive) continue;
      const to = this.v.subVectors(m.position, this.chest);
      const dist = to.length();
      if (dist - m.hitRadius > o.reach) continue;
      if (o.ring) {
        if (Math.abs(to.y) > 3) continue;
      } else if (!inCone(this.dir, to, cos, m.hitRadius + 1.2)) continue;
      if (this.screen?.(this.chest, m.position)) continue;
      // Knock: along the stroke for a cut, outward for a ring.
      if (o.ring) this.fwd.set(to.x, 0, to.z);
      else this.fwd.copy(this.dir).setY(0);
      if (this.fwd.lengthSq() > 1e-6) this.fwd.normalize();
      else flatForward(state.yaw, this.fwd);
      let dmg = o.damage;
      let crit = !!o.crit;
      // A blow in the back (the target faces away from the one who struck it).
      if (o.backstab && m.yaw !== undefined && -Math.sin(m.yaw) * -this.fwd.x + -Math.cos(m.yaw) * -this.fwd.z < -0.2) {
        dmg *= o.backstab;
        crit = true;
      }
      const k = ctx.tuning.knockScale;
      // The upward part: a launch, a re-lift of one already in the air, or the hit's own lift.
      const inAir = m.airborne;
      const up = airBlow({
        lift: o.lift, pop: o.pop, launch: o.launch, airborne: inAir, hitsInAir: this.juggled.get(m) ?? 0, scale: k,
        headroom: inAir !== undefined || o.pop ? headroomOver(this.solid, m.position.x, m.position.y + Math.max(0.9, m.hitRadius), m.position.z) : Infinity,
      });
      if (up.takeover) this.juggled.set(m, up.hitsInAir);
      if (up.takeover && !inAir && o.dustUnder) this.puffs(m.position.x, m.position.y, m.position.z, o.dustUnder, 0.45);
      this.fwd.multiplyScalar(o.knock * k).setY(up.lift);
      m.takeDamage(dmg, {
        crit, from: this.chest, impulse: this.fwd, source: 'player', weight: o.weight, strain: o.strain, unblockable: o.unblockable, side: o.side,
        air: up.takeover ? { hang: up.hang } : undefined,
      });
      ctx.voxel.fx.flash(m.position, WHITE_HOT, 1.4, 0.12);
      hits++;
    }
    if (cuts) hits += projectiles.destroyEnemyInCone(this.chest, this.dir, o.reach, cos);
    if (hits > 0) {
      this.onHit(o.weight, o.quiet);
    }
    return hits;
  }

  private readonly solid = (x: number, y: number, z: number): boolean => this.kit.ctx.world.isSolid(x, y, z);

  /** The top of the ground under a point (looked for from `y` down), or null over a pit or inside a wall. */
  private groundUnder(x: number, y: number, z: number): number | null {
    const w = this.kit.ctx.world, cx = Math.floor(x), cz = Math.floor(z), y0 = Math.floor(y);
    if (w.isSolid(cx, y0, cz)) return null;
    for (let i = 1; i <= GROUND_SCAN; i++) if (w.isSolid(cx, y0 - i, cz)) return y0 - i + 1;
    return null;
  }

  /** `count` puffs of dust in a circle of `radius` around a point, each on the ground under it. */
  private puffs(x: number, y: number, z: number, count: number, radius: number, from = 0, span = Math.PI * 2, spread = 0): void {
    const fx = this.kit.ctx.voxel.fx;
    for (let i = 0; i < count; i++) {
      const a = from + span * (span >= Math.PI * 2 - 1e-6 ? i / count : count > 1 ? i / (count - 1) : 0.5);
      // (A fan's puffs stand at three depths; an arc's and a circle's on one line.)
      const r = radius * (1 - spread * ((i * 2) % 3) * 0.5);
      const px = x - Math.sin(a) * r, pz = z - Math.cos(a) * r;
      const g = this.groundUnder(px, y, pz);
      if (g === null) continue;
      fx.burst({ position: this.puffAt.set(px, g + 0.12, pz), color: DUST, count: 2, speed: 2.4, life: 0.75, size: 0.5, gravity: 0.25, glow: false });
    }
  }
  private readonly puffAt = new THREE.Vector3();

  // ------------------------------------------------------------------ kick

  /** `X`: a short, heavy boot. Goes through a block stance and loads the guard with Strain. */
  tryKick(): boolean {
    if (this.kickCooldown > 0 || this.busy()) return false;
    const { ctx, held } = this.kit;
    const state = ctx.player.state;
    if (state.flying) return false;
    if (state.stamina < KICK.staminaPips - 1e-6) {
      ctx.hud.toast('Out of stamina', '#ffb3a1');
      return false;
    }
    state.stamina = Math.max(0, state.stamina - KICK.staminaPips);
    state.staminaRegenCooldown = Math.max(state.staminaRegenCooldown, ctx.tuning.staminaRegenDelay);
    this.kickCooldown = KICK.cooldown;
    this.cooldown = Math.max(this.cooldown, KICK.windup + 0.16);
    this.pending = { t: KICK.windup, kind: 'kick', art: null, hitsLeft: 1 };
    ctx.player.faceLook(0.5);
    ctx.game.swingAge = 0;
    held.play(kickMove(), kickTiming().duration);
    ctx.audio.play('dash', 0.5, 1.5);
    return true;
  }

  private landKick(): void {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    this.aim();
    // A kick goes out level, at belt height, whatever the camera looks at.
    flatForward(state.yaw, this.dir);
    this.chest.y = state.position.y + 0.9;
    const t = ctx.tuning;
    const hits = this.strike({
      reach: KICK.reach, cone: KICK.cone, damage: t.kickDamage, strain: KICK.strain, knock: t.kickKnock, lift: KICK.lift,
      weight: KICK.weight, unblockable: true, side: 1, blockPower: KICK.blockPower,
    }, false);
    this.v.copy(this.chest).addScaledVector(this.dir, 1.2);
    projectiles.emitBurst(this.v, FIST_COLOR, hits ? 14 : 6, 7, 0.26, 0.12, 0.2, this.dir, 0.6);
    ctx.audio.play('slash', 0.7, 0.6);
    const world = this.onWorldStrike?.(this.chest, this.dir, KICK.reach, 'kick', KICK.blockPower) ?? false;
    if (!hits && !world) this.strikeWall(false, 0, KICK.reach, 'fist', KICK.blockPower, true);
  }

  // ------------------------------------------------------------------ heavy and dash arts

  private artStrike(st: ResolvedStats, art: ArtStats, side: 1 | -1): Strike {
    return {
      reach: art.reach * Math.max(0.2, this.kit.ctx.tuning.weaponReachScale), cone: art.cone, ring: art.shape === 'ring',
      damage: st.damage * art.damage, strain: st.strain * art.strain, knock: art.knock * (st.knock / CLASS_STATS[st.cls].knock),
      lift: art.lift, weight: art.weight, unblockable: true, crit: true, side,
      blockPower: st.blockPower * (art.blockPower ?? art.damage), backstab: art.backstab,
    };
  }

  private spendQi(cost: number): boolean {
    const { ctx } = this.kit;
    const state = ctx.player.state;
    if (state.qi < cost) {
      ctx.hud.toast('Not enough Qi', '#ffb3a1');
      ctx.audio.play('ui', 0.5, 0.6);
      return false;
    }
    state.qi -= cost;
    state.qiRegenCooldown = Math.max(state.qiRegenCooldown, 0.8);
    return true;
  }

  /** The class's Heavy: a short wind-up, then one big strike that goes through a block stance. */
  tryHeavy(): boolean {
    if (this.busy()) return false;
    const { ctx, held } = this.kit;
    const st = this.stats();
    const art = st.heavy;
    if (!this.spendQi(HEAVY_QI)) return false;
    this.pending = { t: HEAVY_WINDUP, kind: 'heavy', art, hitsLeft: art.hits ?? 1 };
    this.cooldown = HEAVY_WINDUP + ART_RECOVERY;
    this.lastCadence = this.cooldown;
    this.combo = 0;
    ctx.game.swingAge = 0;
    ctx.player.faceLook(0.6);
    // (Released from the coil the charge was held in.)
    const move = heavyMove(st.cls), timing = heavyTiming(move.marks.anticipate, art.hits ?? 1);
    held.play(move, timing.duration, timing.from);
    // Ground Pound: a hop as the staff comes up.
    const vault = art.fx?.vault ?? 0;
    if (vault > 0 && ctx.player.state.onGround && !ctx.player.state.flying) ctx.player.applyImpulse(this.v.set(0, vault, 0));
    ctx.audio.play('slash', 1, 0.62);
    ctx.hud.toast(art.name, '#bfe9ff');
    return true;
  }

  /** The class's Dash art: carried forward by the dash, it strikes as it arrives. */
  private tryDashArt(art: ArtStats): boolean {
    const { ctx, held } = this.kit;
    const state = ctx.player.state;
    if (!this.spendQi(DASH_ART_QI)) return false;
    // Steer at a target ahead if there is one; else go where the dash was going.
    const travel = art.travel ?? 5;
    const target = this.softAim?.(Math.max(art.reach, travel) * 1.5) ?? null;
    // (The body turns to it, capped, in update(); the camera follows part of the way and is handed back.)
    flatForward(state.yaw, state.dashDirection);
    this.softTarget = target;
    const time = DASH_ART_TIME;
    if (target) this.onAssist?.(target, time + 0.13 * ((art.hits ?? 1) - 1) + 0.05);
    // Shadow Step ends on the far side of its target; the rest stop in front of it.
    const past = art.backstab && target ? Math.hypot(target.position.x - state.position.x, target.position.z - state.position.z) + target.hitRadius + 1.1 : travel;
    let go = Math.min(travel * 1.4, Math.max(2, past));
    // A soft-aimed art pulls up in front of its target instead of running through it.
    if (target && !art.backstab) {
      const gap = Math.hypot(target.position.x - state.position.x, target.position.z - state.position.z) - target.hitRadius - Math.min(1.6, art.reach * 0.45);
      go = Math.max(0.5, Math.min(go, gap));
    }
    state.velocity.set(state.dashDirection.x * (go / time), Math.max(0, state.velocity.y), state.dashDirection.z * (go / time));
    state.dashTimer = Math.max(state.dashTimer, time);
    state.mode = 'dash';
    this.steer(1);
    this.pending = { t: time, kind: 'art', art, hitsLeft: art.hits ?? 1 };
    this.cooldown = time + ART_RECOVERY * 0.7;
    this.lastCadence = this.cooldown;
    this.combo = 0;
    this.buffered = 0;
    ctx.game.swingAge = 0;
    ctx.player.faceLook(0.6);
    const move = dashMove(this.stats().cls);
    if (move) held.play(move, dashTiming(art.hits ?? 1).duration);
    ctx.audio.play('dash', 0.7, 1.25);
    ctx.hud.toast(art.name, '#bfe9ff');
    if (art.backstab && target) this.artTarget = target;
    return true;
  }
  private artTarget: CombatTarget | null = null;
  /** The one a Dash art is steering at (soft aim), until its strike resolves. */
  private softTarget: CombatTarget | null = null;

  /** Turn the dash toward the soft-aim target: all the way (`frac` 1) or at the capped turn rate. */
  private steer(frac: number, dt = 0): void {
    const t = this.softTarget;
    const { ctx } = this.kit;
    const state = ctx.player.state;
    if (!t || !t.alive) return;
    const d = state.dashDirection;
    const have = Math.atan2(-d.x, -d.z);
    const want = yawTo(state.position, t.position);
    const yaw = frac >= 1 ? steerYaw(have, want, LOCK.softTurn, LOCK.softTime * 0.25) : steerYaw(have, want, LOCK.softTurn, dt);
    const speed = Math.hypot(state.velocity.x, state.velocity.z);
    d.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (state.mode === 'dash' && speed > 0.5) {
      state.velocity.x = d.x * speed;
      state.velocity.z = d.z * speed;
    }
    ctx.player.faceYaw(yaw, 0.35);
  }

  private landArt(p: Pending): void {
    const { ctx, arcs, projectiles } = this.kit;
    const state = ctx.player.state;
    const st = this.stats();
    const art = p.art!;
    // Shadow Step: turn to face the one just passed.
    if (this.artTarget && this.artTarget.alive) {
      const dx = this.artTarget.position.x - state.position.x, dz = this.artTarget.position.z - state.position.z;
      if (Math.hypot(dx, dz) > 1e-3) ctx.player.setLook(Math.atan2(-dx, -dz), 0);
      state.velocity.x *= 0.15;
      state.velocity.z *= 0.15;
    }
    this.artTarget = null;
    this.aim();
    // Soft aim: the strike goes at the one the art steered for, wherever the camera is looking.
    const soft = this.softTarget;
    if (soft && soft.alive) {
      this.v.set(soft.position.x - this.chest.x, Math.max(-1.5, Math.min(1.5, soft.position.y - this.chest.y)), soft.position.z - this.chest.z);
      if (this.v.lengthSq() > 1e-4) this.dir.copy(this.v).normalize();
    }
    if (p.hitsLeft <= 1) {
      this.softTarget = null;
      this.onAssistEnd?.();
    }
    const ring = art.shape === 'ring';
    const side: 1 | -1 = (art.hits ?? 1) - p.hitsLeft === 1 ? -1 : 1;
    const color = st.cls === 'unarmed' ? FIST_COLOR : QI_CYAN;
    const thrust = art.swing === 'thrust' || art.swing === 'punch' || art.swing === 'kick';
    if (ring) {
      // Ground Pound: the strike is a ring around the feet. (The hop comes down with the staff.)
      if (art.fx?.vault && !state.onGround && !state.flying) state.velocity.y = Math.min(state.velocity.y, -art.fx.vault * 3);
      this.chest.y = state.position.y + 0.6;
      ctx.audio.play('hit', 0.9, 0.55);
    } else {
      arcs.spawn({
        origin: this.chest, dir: this.dir,
        roll: thrust ? Math.PI / 2 : art.lift > 5 ? Math.PI / 2 - 0.15 : side * 0.3,
        radius: art.reach * (thrust ? 0.7 : 0.9), color, duration: ARC_TIME * 1.35, sweep: side,
        arc: coneArc(art.cone), band: ARC_BAND[art.weight],
        opacity: st.cls === 'unarmed' || art.swing === 'kick' ? 1 : BLADE_ARC_OPACITY,
      }, state.position);
      this.v.copy(this.chest).addScaledVector(this.dir, art.reach * 0.5);
      projectiles.emitBurst(this.v, color, 18, 11, 0.32, 0.14, 0.1, this.dir, 0.6);
    }
    const o = this.artStrike(st, art, side);
    // Two hits: the stop belongs to the second.
    o.quiet = p.hitsLeft > 1;
    // The art's payoff, read off its row: rings, dust, pop, launch, quake, scuff. Adding an art is adding data.
    const fx = art.fx;
    if (fx) {
      const yaw = Math.atan2(-this.dir.x, -this.dir.z);
      const px = state.position.x, pz = state.position.z;
      // Where it lands: around the feet, out along a thrust at chest height, or on the ground ahead of a cut.
      const ahead = ring ? 0 : art.reach * 0.45;
      const ix = px + this.dir.x * ahead, iz = pz + this.dir.z * ahead;
      const floor = this.groundUnder(ix, this.chest.y + 0.4, iz);
      const iy = thrust ? this.chest.y + this.dir.y * ahead : floor === null ? null : floor + 0.1;
      if (fx.rings && iy !== null) {
        const radius = art.reach * (ring ? 1 : thrust ? 0.5 : 0.45);
        for (let i = 0; i < fx.rings; i++) this.ringQueue.push({ t: i * RING_GAP, x: ix, y: iy, z: iz, radius, color });
      }
      if (fx.dust) {
        const half = (Math.min(360, art.cone) / 2) * (Math.PI / 180);
        // Under whoever a launch sends up; in a circle round a ring; along a wide sweep; in a fan ahead of a chop.
        if (fx.launch) o.dustUnder = fx.dust;
        else if (ring) this.puffs(px, this.chest.y + 0.4, pz, fx.dust, art.reach * 0.7);
        else if (art.cone >= 120) this.puffs(px, this.chest.y + 0.4, pz, fx.dust, art.reach * 0.75, yaw - half, half * 2);
        else this.puffs(px, this.chest.y + 0.4, pz, fx.dust, art.reach * 0.85, yaw - half, half * 2, 0.55);
      }
      if (fx.pop) o.pop = fx.pop;
      if (fx.launch) o.launch = fx.launch;
      if (fx.quake) ctx.player.addShake(fx.quake);
      if (fx.scuff && floor !== null) this.scuffs.add(this.v.set(ix, floor, iz), ring ? art.reach * 0.6 : 1.5);
    }
    // A blade's Heavy cuts shots out of the air, and keeps cutting what flies into the arc while it
    // lives. (A light hit does not: nothing is deleted by mashing. A Dash art is busy arriving.)
    const cuts = p.kind === 'heavy' && st.cls !== 'unarmed' && !ring;
    const hits = this.strike(o, cuts);
    if (cuts) {
      this.cutTimer = ARC_TIME;
      this.cutDir.copy(this.dir);
      this.cutRange = o.reach;
      this.cutCos = cosHalf(o.cone);
    }
    ctx.player.addShake(IMPACT.shake[art.weight] * 0.8);
    if (!ring) {
      // A kicking art is a kick; a weapon's Heavy is a Heavy and its Dash art one more cut.
      const blow = art.swing === 'kick' ? 'kick' : st.cls === 'unarmed' ? null : p.kind === 'heavy' ? 'heavy' : 'blade';
      const world = blow ? (this.onWorldStrike?.(this.chest, this.dir, art.reach, blow, o.blockPower) ?? false) : false;
      if (!hits && !world) this.strikeWall(true, Math.PI / 2 - 0.2, art.reach * 0.8, st.cls === 'unarmed' || art.swing === 'kick' ? 'fist' : 'edge', o.blockPower, art.swing === 'kick');
    }
  }

  /** The player's strike and a blow arriving from `from` went active together: they cancel. */
  clashes(from: THREE.Vector3): boolean {
    const { ctx } = this.kit;
    if (ctx.game.swingAge > IMPACT.clashWindow || ctx.game.activeSlot !== 0) return false;
    const st = this.stats();
    this.aim();
    const to = this.v.subVectors(from, this.chest);
    if (to.length() > st.reach + 1) return false;
    return inCone(this.dir, to, cosHalf(st.cone), 1.2);
  }

  /** The blade meets stone: sparks off the surface, a puff of dust and a ring. Nothing is carved. */
  private strikeWall(finisher: boolean, roll: number, reach: number, how: 'edge' | 'point' | 'fist', power: number, spread = false): void {
    const { ctx, projectiles } = this.kit;
    const c = this.chest, d = this.dir;
    const hit = ctx.world.raycast(c.x, c.y, c.z, d.x, d.y, d.z, reach);
    if (!hit) return;
    this.wallHit.set(hit.x, hit.y, hit.z);
    this.wallNormal.set(hit.nx, hit.ny, hit.nz);
    const n = this.fwd.set(hit.nx, hit.ny, hit.nz);
    if (n.lengthSq() < 1e-6) n.copy(d).negate();
    const at = this.v.set(hit.px, hit.py, hit.pz).addScaledVector(n, 0.12);
    // The cut itself: a line of light across the face of the stone, lying the way the blade swept.
    const right = this.scarAlong.set(-d.z, 0, d.x);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize().multiplyScalar(Math.cos(roll));
    right.y += Math.sin(roll);
    // (`at` floats a little off the stone for the sparks; the cut sits on the face itself.)
    if (how === 'edge') this.scar(this.scarPos.set(hit.px, hit.py, hit.pz), n, right, finisher ? 2.6 : 1.9);
    // Sparks skitter off the surface and back at the swordsman; a puff of stone dust hangs on it.
    projectiles.emitBurst(at, WHITE_HOT, finisher ? 22 : 12, finisher ? 14 : 10, 0.34, 0.11, 0.8, n, 1.1);
    if (how !== 'fist') projectiles.emitBurst(at, QI_CYAN, finisher ? 10 : 5, 7, 0.28, 0.13, 0.3, n, 0.8);
    const fx = ctx.voxel.fx;
    fx.burst({ position: at, color: 0xb8b0a4, count: finisher ? 9 : 5, speed: 2, life: 0.7, size: 0.45, gravity: 0.1, glow: false });
    // (A small flash: a big one hid the wall it was meant to show being struck.)
    fx.flash(at, WHITE_HOT, finisher ? 0.9 : 0.6, 0.08);
    if (finisher) fx.shockwave(at, QI_CYAN, 2.2, 0.25);
    ctx.audio.play('hit', finisher ? 0.5 : 0.35, how === 'fist' ? 0.9 : 1.7);
    ctx.player.addShake(finisher ? 0.12 : 0.06);
    this.onWallStrike?.(this.wallHit, this.wallNormal, power, spread);
  }
  private readonly wallHit = new THREE.Vector3();
  private readonly wallNormal = new THREE.Vector3();
  /**
   * A blow of this block power met the voxel `at` (integer coordinates) on the face `normal`.
   * `spread`: a kick, which also shakes the four voxels around it in the wall's plane.
   */
  onWallStrike: ((at: THREE.Vector3, normal: THREE.Vector3, power: number, spread: boolean) => void) | null = null;

  /** Something was struck: hit marker, the thud, and hit-stop and shake by the blow's weight. */
  private onHit(weight: Weight, quiet = false): void {
    const ctx = this.kit.ctx;
    ctx.game.crosshair.hitMarker = 0.15;
    ctx.audio.play('hit', 1, weight === 'light' ? 1.15 : weight === 'medium' ? 1 : 0.85);
    ctx.player.addShake(IMPACT.shake[weight]);
    if (!quiet) ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop[weight] * ctx.tuning.hitStopScale);
  }

  /** Third combo hit: a flying qi crescent. It cuts foes and bursts into sparks on stone (no crater). */
  private launchWave(st: ResolvedStats): void {
    const { ctx, projectiles } = this.kit;
    this.v.copy(this.chest).addScaledVector(this.dir, 1.0);
    const vel = this.fwd.copy(this.dir).multiplyScalar(WAVE_SPEED);
    const p = projectiles.spawn({
      kind: 'wave',
      team: 'player',
      position: this.v,
      velocity: vel,
      radius: 0.5,
      damage: st.damage * 0.5,
      craterRadius: CRATER.swordWave,
      splashRadius: 2.4,
      color: QI_CYAN,
      life: WAVE_LIFE,
    });
    if (!p) return;
    this.wave = p;
    this.waveSerial = p.serial;
    aimQuaternion(this.dir, Math.PI / 2 - 0.2, this.waveMesh.quaternion);
    this.waveMesh.scale.setScalar(1.9);
    this.waveMesh.visible = true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.sinceSlash += dt;
    const state = this.kit.ctx.player.state;
    // A click just before the cooldown ended.
    if (this.buffered > 0) {
      this.buffered -= dt;
      if (this.cooldown <= 0 && this.tryFire()) this.buffered = 0;
    }
    const p = this.pending;
    if (p) {
      if (p.kind === 'art' && this.softTarget) this.steer(0, dt);
      if (state.hp <= 0 || state.stagger > 0) {
        this.pending = null;
        this.softTarget = null;
        this.onAssistEnd?.();
      } else if ((p.t -= dt) <= 0) {
        if (p.kind === 'kick') this.landKick();
        else this.landArt(p);
        if (--p.hitsLeft > 0) p.t = MULTI_HIT_GAP;
        else this.pending = null;
      }
    }

    if (this.cutTimer > 0) {
      this.cutTimer -= dt;
      this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
      if (this.kit.projectiles.destroyEnemyInCone(this.chest, this.cutDir, this.cutRange, this.cutCos) > 0) {
        this.onHit('light');
      }
    }

    // An art's rings go out one after another.
    for (let i = this.ringQueue.length - 1; i >= 0; i--) {
      const r = this.ringQueue[i];
      if ((r.t -= dt) > 0) continue;
      this.kit.ctx.voxel.fx.shockwave(this.v.set(r.x, r.y, r.z), r.color, r.radius, 0.32);
      this.ringQueue.splice(i, 1);
    }
    this.scuffs.update(dt);
    // Air juggle: a target that has landed (or died) starts its count again.
    for (const m of this.juggled.keys()) if (!m.alive || !m.airborne) this.juggled.delete(m);

    for (const sc of this.scars) {
      if (sc.life <= 0) continue;
      sc.life -= dt;
      if (sc.life <= 0) sc.core.visible = sc.glow.visible = false;
      else {
        const k = sc.life / SCAR_LIFE;
        sc.core.material.opacity = Math.min(1, k * k * 2.5);
        sc.glow.material.opacity = 0.55 * k;
      }
    }

    // Crescent wave mesh follows its projectile; the arc sits ahead of the core, bulging forward.
    const w = this.wave;
    if (w && w.active && w.serial === this.waveSerial) {
      this.v.copy(w.velocity);
      if (this.v.lengthSq() > 1e-6) this.v.normalize();
      this.waveMesh.position.copy(w.position).addScaledVector(this.v, -1.5);
      this.waveMesh.material.uniforms.uOpacity.value = Math.min(1, w.life / 0.12 + 0.25);
    } else if (this.waveMesh.visible) {
      this.waveMesh.visible = false;
      this.wave = null;
    }
  }

  reset(): void {
    this.cooldown = 0;
    this.kickCooldown = 0;
    this.combo = 0;
    this.cutTimer = 0;
    this.charge = 0;
    this.holdTime = 0;
    this.buffered = 0;
    this.pending = null;
    this.artTarget = null;
    this.ringQueue.length = 0;
    this.juggled.clear();
    this.waveMesh.visible = false;
    this.wave = null;
    for (const sc of this.scars) {
      sc.life = 0;
      sc.core.visible = sc.glow.visible = false;
    }
  }
}
