/**
 * Deliveries: the five ways a technique reaches what it hits. Each is written once and reads
 * nothing but the compiled spec; none knows a rune or a form.
 *
 *   cone        everything in an arc in front of the caster (a fan is three arcs)
 *   ring        everything around a point on the ground, hardest at the centre; a ring with a
 *               speed spreads outward and strikes each target as its front arrives
 *   projectile  one to three travelling bodies (`projectiles.spawn`), straight or in orbit
 *   guard       the Qi shield stands by itself for a while, behind a short shove
 *   dash        everything along the path the caster just crossed
 *
 * Blocks: a ring or a dash strikes the ground with `BLOCK_POWER[spec.blockPower]`, one melee
 * blow per voxel (`ctx.voxel.chip`). Nothing else here can mark a block.
 */
import * as THREE from 'three';
import type { SfxName } from '../../core/Audio';
import type { CombatTarget, DamageInfo } from '../../types';
import type { TechniqueSpec } from '../../sim/techniques';
import type { CombatKit } from '../kit';
import { BLOCK_POWER, CRATER, slamKnock } from '../combatMath';
import { QI_GOLD, WHITE_HOT } from '../gfx';
import { burstHit, coneHit, cosHalf, fanAngle, fanDir, lineHit } from '../hitVolume';
import { BODY_KIND, type Projectile } from '../Projectiles';
import type { Riders } from './riders';
import type { TechniqueFx } from './TechniqueFx';

type V3 = THREE.Vector3;

/** Everything one release needs. The executor fills it; a pulse re-uses the cast's own. */
export interface Release {
  kit: CombatKit;
  fx: TechniqueFx;
  riders: Riders;
  live: Emissions;
  spec: TechniqueSpec;
  /** The caster's chest, the unit aim, and the point on the ground a ring bursts from. */
  chest: V3;
  dir: V3;
  at: V3;
  /** Feet where the program began (a dash covers from here to `at`). */
  from: V3;
  /** Multipliers on the spec's damage, sizes and knock: the weapon's material, a meteor, a pulse's share. */
  damage: number;
  size: number;
  knock: number;
  /** A pulse of a lingering emission: it strikes again where it was released, and starts nothing new. */
  pulse: boolean;
  /** Raise the caster's shield for this long (the guard delivery). */
  brace(seconds: number): void;
}

/** A cone counts a target this much closer than its own radius as on the hand. */
export const CONE_POINT_BLANK = 1.4;
/** A cone this narrow (degrees) is a palm: bolts from the hand. A wider one is a cut: an arc. */
export const PALM_CONE = 80;
/** The ring's knock is the slam's (`SLAM_KNOCK`) at this knock and lift, and scales from there. */
export const RING_REF = { knock: 16, lift: 8 } as const;
/** A weapon this strong (its material multiplier) throws travelling bodies this much wider. */
export const WIDE = { from: 1.75, by: 1.3 } as const;
/** The crescent mesh is drawn for a body of this radius, and scaled for any other. */
const CRESCENT_RADIUS = 1.25;
/** A travelling body leaves the chest this far out. */
const MUZZLE = 1.2;
const UP = new THREE.Vector3(0, 1, 0);

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();

// ------------------------------------------------------------------ cone

function cone(x: Release): number {
  const { kit, spec, riders } = x;
  const { ctx, projectiles } = kit;
  const e = spec.emit;
  const cos = cosHalf(e.coneDeg);
  const struck = new Set<CombatTarget>();
  let hits = 0;
  for (let i = 0; i < e.count; i++) {
    const aim = fanDir(x.dir, fanAngle(i, e.count, e.fanDeg), a);
    const reach = e.range * x.size * (i === 0 ? 1 : e.sideScale);
    const share = i === 0 ? 1 : e.sideDamage;
    const flat = b.copy(aim).setY(0);
    if (flat.lengthSq() > 1e-6) flat.normalize();
    const targets = projectiles.targets;
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive || struck.has(m)) continue;
      if (!coneHit(x.chest, aim, m.position, m.hitRadius, reach, cos, m.hitRadius + CONE_POINT_BLANK)) continue;
      struck.add(m);
      riders.strike(spec, m, spec.hit.damage * x.damage * share, {
        from: x.chest, impulse: c.copy(flat).multiplyScalar(spec.hit.knock * x.knock).setY(spec.hit.lift),
      });
      hits++;
    }
    hits += projectiles.destroyEnemyInCone(x.chest, aim, reach, cos);
  }
  hits += riders.extra;

  const fx = ctx.voxel.fx, color = spec.look.color;
  const hand = a.copy(x.chest).addScaledVector(x.dir, 1.1);
  if (e.coneDeg <= PALM_CONE) {
    x.fx.bolts(b.copy(x.chest).addScaledVector(x.dir, 0.7), x.dir, e.range * x.size, color);
    fx.flash(hand, color, 2.6, 0.16);
    fx.shockwave(hand, color, 3.2, 0.28);
    fx.shockwave(b.copy(x.chest).addScaledVector(x.dir, e.range * x.size * 0.57), QI_GOLD, 2.4, 0.34);
    projectiles.emitBurst(hand, color, 30, 20, 0.32, 0.16, 0, x.dir, 0.55);
    projectiles.emitBurst(hand, WHITE_HOT, 14, 26, 0.22, 0.12, 0, x.dir, 0.3);
    ctx.audio.play('parry', 0.7, 0.55);
    ctx.audio.play('dash', 0.9, 0.8);
    ctx.player.addShake(x.pulse ? 0.12 : 0.35);
  } else {
    kit.arcs.spawn({ origin: x.chest, dir: x.dir, roll: 0.15, radius: e.range * x.size * 1.1, color, duration: 0.24, sweep: -1 }, ctx.player.state.position);
    projectiles.emitBurst(hand, color, 18, 11, 0.35, 0.16, 0, x.dir, 0.6);
    ctx.audio.play(spec.look.sound as SfxName, 1, 0.6);
    ctx.player.addShake(x.pulse ? 0.08 : 0.2);
  }
  if (hits > 0) {
    ctx.game.crosshair.hitMarker = 0.2;
    ctx.game.hitStop = Math.max(ctx.game.hitStop, 0.06);
    ctx.audio.play('hit', 1, 0.7);
  }
  return hits;
}

// ------------------------------------------------------------------ ring

/** Damage of a burst at falloff `f` (1 at the centre): the rim keeps `1 - falloff` of it. */
export function ringDamage(damage: number, falloff: number, f: number): number {
  return Math.max(1, Math.round(damage * (1 - falloff + falloff * f)));
}

/** Strike one target with the ring's blow at falloff `f`. */
function ringBlow(x: Release, at: V3, m: CombatTarget, f: number): void {
  const { spec } = x;
  const push = slamKnock(at, m.position, f, (x.knock * spec.hit.knock) / RING_REF.knock, c);
  push.y *= spec.hit.lift / RING_REF.lift;
  x.riders.strike(spec, m, ringDamage(spec.hit.damage * x.damage, spec.emit.falloff, f), { crit: f > 0.7, from: at, impulse: push });
}

/** One burst from `at`: every target inside `radius` at once. Returns how many it struck. */
function burst(x: Release, at: V3, radius: number): number {
  const targets = x.kit.projectiles.targets;
  let hits = 0;
  for (let k = targets.length - 1; k >= 0; k--) {
    const m = targets[k];
    if (!m || !m.alive) continue;
    const f = burstHit(at, m.position, m.hitRadius, radius);
    if (f <= 0) continue;
    ringBlow(x, at, m, f);
    hits++;
  }
  return hits + x.riders.extra;
}

/** Power against hardness: the ground under `feet` takes one melee blow per voxel of the ring. */
function strikeGround(x: Release, feet: V3, at: V3): void {
  const ctx = x.kit.ctx;
  const power = BLOCK_POWER[x.spec.blockPower];
  let removed = 0;
  if (power.power > 0) {
    const R = power.radius, fx0 = Math.floor(feet.x), fy0 = Math.floor(feet.y - 0.5), fz0 = Math.floor(feet.z);
    for (let dx = -R; dx <= R; dx++)
      for (let dz = -R; dz <= R; dz++)
        if (dx * dx + dz * dz <= R * R && ctx.voxel.chip(fx0 + dx, fy0, fz0 + dz, power.power).result === 'broken') removed++;
  }
  ctx.events.emit('explosion', { position: at.clone(), radius: CRATER[x.spec.blockPower], removed, source: 'player' });
}

function ringLook(x: Release, at: V3, radius: number, hits: number): void {
  const { kit, spec } = x;
  const { ctx, projectiles } = kit;
  const fx = ctx.voxel.fx, color = spec.look.color;
  // How big it reads: the full slam at radius 7 and over, smaller rings quieter.
  const big = Math.min(1, radius / 7) * (x.pulse ? 0.4 : 1);
  x.fx.ground(at, radius, color);
  // Three rings: a white-hot snap, the wide Qi wave, and a slower outer swell.
  fx.shockwave(at, WHITE_HOT, radius * 0.55, 0.22);
  fx.shockwave(at, color, radius * 1.1, 0.4);
  fx.shockwave(a.set(at.x, at.y + 0.5, at.z), color, radius * 1.45, 0.55);
  // (A small, short flash: a bigger one swallowed the caster whole for a fifth of a second.)
  fx.flash(at, color, radius * 0.36, 0.13);
  // Dust and Qi sparks are thrown up in two rings around the caster and blown outward, not
  // dumped on their head (the caster has to stay readable in the middle of their own blast).
  const spokes = x.pulse ? 6 : 12;
  for (let i = 0; i < spokes; i++) {
    const ang = (i / spokes) * Math.PI * 2;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    const out = b.set(cx, 0.4, cz).normalize();
    a.set(at.x + cx * 2, at.y, at.z + cz * 2);
    fx.burst({ position: a, color: 0xcdbf9a, count: 5, speed: 10, life: 0.85, size: 0.75, gravity: 0.25, glow: false, direction: out, spread: 0.4 });
    projectiles.emitBurst(a, color, 4, 15, 0.5, 0.2, 0.2, out, 0.4);
    // Chips of light kicked straight up off the cracks further out.
    a.set(at.x + cx * radius * 0.55, at.y, at.z + cz * radius * 0.55);
    projectiles.emitBurst(a, WHITE_HOT, 3, 9, 0.45, 0.13, 1.2, UP, 0.5);
  }
  ctx.audio.play('explosion', big, x.size > 1 ? 0.7 : 0.95);
  ctx.audio.play('land', big, 0.5);
  ctx.audio.play('hit', 0.7 * big, 0.55);
  ctx.player.addShake((x.size > 1 ? 1 : 0.9) * big);
  // A beat of frozen time on every landing sells the weight; longer when it connects.
  if (!x.pulse) ctx.game.hitStop = Math.max(ctx.game.hitStop, hits > 0 ? 0.12 : 0.06);
  if (hits > 0) ctx.game.crosshair.hitMarker = 0.2;
}

function ring(x: Release): number {
  const { kit, spec } = x;
  const radius = spec.emit.radius * x.size;
  let hits = 0;
  if (spec.emit.speed > 0 && !x.pulse) x.live.spread(x, radius);
  else hits = burst(x, x.at, radius);
  kit.projectiles.destroyEnemyInCone(x.at, UP, radius, -1);
  if (!x.pulse) {
    strikeGround(x, d.set(x.at.x, x.at.y - 0.4, x.at.z), x.at);
    // Loose props in the ring (stools, tables, crates, barrels) are thrown outwards; none breaks.
    kit.ctx.voxel.loose.slam(x.at, radius);
  }
  ringLook(x, x.at, radius, hits);
  return hits;
}

// ------------------------------------------------------------------ projectile

function projectile(x: Release): number {
  const { kit, spec, riders } = x;
  const { ctx, projectiles } = kit;
  const e = spec.emit;
  if (x.pulse) {
    // A lingering body pulses where it is (or where it ended): a small flat burst.
    const at = x.live.mark;
    const radius = Math.max(e.splash, e.radius * 2) * x.size;
    const hits = burst(x, at, radius);
    ctx.voxel.fx.shockwave(at, spec.look.color, radius, 0.3);
    if (hits > 0) ctx.game.crosshair.hitMarker = 0.15;
    return hits;
  }
  const wide = kit.swordMult >= WIDE.from ? WIDE.by : 1;
  const rider = { shape: (m: CombatTarget, info: DamageInfo) => (riders.shape(spec, m, info), riders.clash(spec, m)), after: (m: CombatTarget, dealt: number) => riders.after(spec, m, dealt) };
  const speed = Math.max(1, e.speed);
  for (let i = 0; i < e.count; i++) {
    const aim = fanDir(x.dir, fanAngle(i, e.count, e.fanDeg), a);
    const scale = (i === 0 ? 1 : e.sideScale) * wide * x.size;
    const origin = b.copy(x.chest).addScaledVector(aim, MUZZLE);
    const kind = BODY_KIND[e.body ?? 'orb'];
    const p = projectiles.spawn({
      kind, team: 'player', position: origin, velocity: c.copy(aim).multiplyScalar(speed),
      radius: e.radius * scale, damage: spec.hit.damage * x.damage * (i === 0 ? 1 : e.sideDamage),
      craterRadius: CRATER[spec.blockPower], splashRadius: e.splash, color: spec.look.color,
      life: x.live.flight(spec), pierce: e.pierce, rider,
    });
    if (i === 0) projectiles.emitBurst(origin, spec.look.color, 18, 11, 0.35, 0.16, 0, aim, 0.6);
    if (!p) continue;
    if (kind === BODY_KIND.crescent) x.fx.crescent(p, aim, (e.radius * scale) / CRESCENT_RADIUS, spec.look.color);
    x.live.track(p, i === 0, e.orbit, speed, i);
  }
  kit.arcs.spawn({ origin: x.chest, dir: x.dir, roll: 0.15, radius: 5.2, color: spec.look.color, duration: 0.24, sweep: -1 }, ctx.player.state.position);
  ctx.audio.play(spec.look.sound as SfxName, 1, 0.6);
  ctx.audio.play('boost', 0.5, 1.6);
  ctx.player.addShake(0.2);
  return 0;
}

// ------------------------------------------------------------------ guard

function guard(x: Release): number {
  if (!x.pulse) {
    x.brace(x.spec.emit.ward);
    x.kit.counters.braced(x.spec, x.spec.emit.ward);
    x.kit.ctx.voxel.fx.shockwave(x.chest, x.spec.look.color, x.spec.emit.range * 1.2, 0.3);
  }
  return cone(x);
}

// ------------------------------------------------------------------ dash

function dash(x: Release): number {
  const { kit, spec, riders } = x;
  const { ctx, projectiles } = kit;
  const e = spec.emit;
  // The path at chest height, from where the caster was to where they are.
  const p0 = a.set(x.from.x, x.from.y + 1, x.from.z), p1 = b.set(x.at.x, x.at.y + 0.6, x.at.z);
  const along = d.subVectors(p1, p0).setY(0);
  if (along.lengthSq() > 1e-6) along.normalize();
  else along.copy(x.dir).setY(0).normalize();
  let hits = 0;
  // Not being there: an art this answers, open around where the caster stood, is met by the step itself.
  if (!x.pulse) kit.counters.stepped(spec, x.from);
  const targets = projectiles.targets;
  for (let k = targets.length - 1; k >= 0; k--) {
    const m = targets[k];
    if (!m || !m.alive) continue;
    if (!lineHit(p0, p1, m.position, m.hitRadius, e.radius * x.size)) continue;
    riders.strike(spec, m, spec.hit.damage * x.damage, { from: p0, impulse: c.copy(along).multiplyScalar(spec.hit.knock * x.knock).setY(spec.hit.lift) });
    hits++;
  }
  hits += riders.extra;
  if (!x.pulse) strikeGround(x, c.set(x.at.x, x.at.y - 0.4, x.at.z), x.at);
  const fx = ctx.voxel.fx, color = spec.look.color;
  fx.shockwave(p0, color, 2.2, 0.26);
  fx.shockwave(p1, color, 2.6, 0.3);
  fx.flash(p1, color, 2, 0.12);
  projectiles.emitBurst(p0, color, 22, Math.max(6, p0.distanceTo(p1) / 0.16), 0.18, 0.14, 0, along, 0.12);
  ctx.audio.play('dash', 0.9, 1.2);
  ctx.player.addShake(0.2);
  if (hits > 0) {
    ctx.game.crosshair.hitMarker = 0.2;
    ctx.game.hitStop = Math.max(ctx.game.hitStop, 0.06);
    ctx.audio.play('hit', 1, 0.8);
  }
  return hits;
}

export const DELIVERIES: Readonly<Record<TechniqueSpec['delivery'], (x: Release) => number>> = { cone, ring, projectile, guard, dash };

// ------------------------------------------------------------------ what stays in the world

interface Spread {
  x: Release;
  at: V3;
  r: number;
  radius: number;
  struck: Set<CombatTarget>;
}

interface Orbiter {
  p: Projectile;
  serial: number;
  angle: number;
  radius: number;
  speed: number;
}

/**
 * Emissions that outlive their release: a ring still spreading, a body in orbit, and the place
 * a lingering body pulses from.
 */
export class Emissions {
  /** Where the centre body of the last projectile release is (or was last seen). */
  readonly mark = new THREE.Vector3();
  private lead: Projectile | null = null;
  private leadSerial = -1;
  private readonly spreads: Spread[] = [];
  private readonly orbiters: Orbiter[] = [];
  private readonly v = new THREE.Vector3();

  constructor(private readonly kit: CombatKit) {}

  /** Seconds a spec's travelling body lives: its range, or its turns around the caster. */
  flight(spec: TechniqueSpec): number {
    const e = spec.emit, speed = Math.max(1, e.speed);
    return e.orbit ? (e.orbit.turns * 2 * Math.PI * e.orbit.radius) / speed : e.range / speed;
  }

  /** A ring that travels: its front runs out to `radius` at the spec's speed. */
  spread(x: Release, radius: number): void {
    this.spreads.push({ x: { ...x, chest: x.chest.clone(), dir: x.dir.clone(), at: x.at.clone(), from: x.from.clone() }, at: x.at.clone(), r: 0, radius, struck: new Set() });
  }

  track(p: Projectile, lead: boolean, orbit: { radius: number; turns: number } | null, speed: number, index: number): void {
    if (lead) {
      this.lead = p;
      this.leadSerial = p.serial;
      this.mark.copy(p.position);
    }
    if (orbit) this.orbiters.push({ p, serial: p.serial, angle: Math.atan2(p.velocity.z, p.velocity.x) + index * 2.1, radius: orbit.radius, speed });
  }

  update(dt: number): void {
    if (this.lead && this.lead.active && this.lead.serial === this.leadSerial) this.mark.copy(this.lead.position);
    else this.lead = null;

    for (let i = this.spreads.length - 1; i >= 0; i--) {
      const s = this.spreads[i];
      s.r = Math.min(s.radius, s.r + s.x.spec.emit.speed * dt);
      s.x.riders.extra = 0;
      const targets = this.kit.projectiles.targets;
      for (let k = targets.length - 1; k >= 0; k--) {
        const m = targets[k];
        if (!m || !m.alive || s.struck.has(m)) continue;
        const f = burstHit(s.at, m.position, m.hitRadius, s.radius);
        // The front has reached it once the ring is as wide as the target is far.
        if (f <= 0 || (1 - f) * s.radius > s.r) continue;
        s.struck.add(m);
        ringBlow(s.x, s.at, m, f);
        this.kit.ctx.game.crosshair.hitMarker = 0.2;
      }
      if (s.r >= s.radius) this.spreads.splice(i, 1);
    }

    // A body in orbit is carried around the caster's chest; its own flight is overwritten.
    const state = this.kit.ctx.player.state;
    for (let i = this.orbiters.length - 1; i >= 0; i--) {
      const o = this.orbiters[i];
      if (!o.p.active || o.p.serial !== o.serial) {
        this.orbiters.splice(i, 1);
        continue;
      }
      o.angle += (o.speed / Math.max(0.5, o.radius)) * dt;
      const cx = Math.cos(o.angle), cz = Math.sin(o.angle);
      o.p.position.set(state.position.x + cx * o.radius, state.position.y + 1.15, state.position.z + cz * o.radius);
      o.p.velocity.copy(this.v.set(-cz, 0, cx).multiplyScalar(o.speed));
    }
  }

  reset(): void {
    this.spreads.length = 0;
    this.orbiters.length = 0;
    this.lead = null;
  }
}
