/**
 * Lock-on driver. MMB or ` toggles a hard lock on the target nearest the crosshair; while it
 * holds, the camera is pulled onto the target (the mouse can still glance a little off it), the
 * wheel moves the lock left and right, and a reticle sits on the target's chest. A Dash art takes
 * a soft aim of its own: the body steers at a foe ahead and the camera follows part of the way,
 * then gives the view back exactly as the mouse left it.
 *
 * The maths (who is picked, when the lock lets go) is lockMath.ts, which is pure.
 */
import * as THREE from 'three';
import type { CombatTarget } from '../types';
import type { CombatKit } from './kit';
import { LOCK, angleDelta, cycleTarget, pickTarget, pitchTo, shouldBreak, softAim, stepGlance, yawTo, type LockCandidate } from './lockMath';
import { lockLook } from '../player/cameraMath';

const PITCH_LIMIT = 1.5;

export class LockOn {
  target: CombatTarget | null = null;
  private lostFor = 0;
  // The look angles the pull is steering (without the glance) and what was last written, so mouse
  // movement since then can be read back out of the player's yaw and pitch.
  private baseYaw = 0;
  private basePitch = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private wroteYaw = 0;
  private wrotePitch = 0;
  // The target's bearing from the eye as last seen (for the feed-forward).
  private tracked = false;
  private seenYaw = 0;
  private seenPitch = 0;
  // Soft aim: how much yaw the assist has added so far (taken back out when it ends).
  private assistTarget: CombatTarget | null = null;
  private assistTime = 0;
  private assistAdded = 0;

  private readonly eye = new THREE.Vector3();
  private readonly look = { yaw: 0, pitch: 0 };
  private readonly cands: LockCandidate[] = [];
  private readonly refs: CombatTarget[] = [];

  constructor(private readonly kit: CombatKit) {}

  /** Everyone who could be locked, with line of sight from `from` worked out. */
  private gather(from: THREE.Vector3, range: number): void {
    const { ctx, projectiles } = this.kit;
    const cands = this.cands, refs = this.refs;
    let n = 0;
    for (const t of projectiles.targets) {
      if (!t.alive) continue;
      const p = t.position;
      const d2 = from.distanceToSquared(p);
      if (d2 > range * range) continue;
      const c = cands[n] ?? (cands[n] = { x: 0, y: 0, z: 0, alive: true, hostile: false, visible: false });
      c.x = p.x;
      c.y = p.y;
      c.z = p.z;
      c.alive = true;
      // Anything out for blood is a foe; a villager, a cart or a sparring partner at rest is not.
      c.hostile = t.hostile ?? t.faction === 'monster';
      c.visible = d2 < 2.25 || ctx.world.lineOfSight(from.x, from.y, from.z, p.x, p.y, p.z);
      refs[n] = t;
      n++;
    }
    cands.length = n;
    refs.length = n;
  }

  /** MMB / `: lock the best target, or let go of the one held. Returns true if a lock is now held. */
  toggle(): boolean {
    const { ctx } = this.kit;
    if (this.target) {
      this.release();
      ctx.audio.play('ui', 0.5, 0.8);
      return false;
    }
    const s = ctx.player.state;
    if (s.flying || s.hp <= 0) return false;
    s.eyePosition(this.eye);
    this.gather(this.eye, LOCK.range);
    const i = pickTarget(this.eye, s.yaw, s.pitch, this.cands);
    if (i < 0) {
      ctx.audio.play('ui', 0.35, 0.6);
      return false;
    }
    this.hold(this.refs[i]);
    ctx.audio.play('ui', 0.7, 1.5);
    return true;
  }

  /** Wheel while locked: the next target to the right (+1) or left (-1). */
  cycle(dir: 1 | -1): void {
    const { ctx } = this.kit;
    if (!this.target) return;
    const s = ctx.player.state;
    s.eyePosition(this.eye);
    this.gather(this.eye, LOCK.breakRange);
    const cur = this.refs.indexOf(this.target);
    if (cur < 0) return;
    // Screen order is read about the line to the held target, so a glance does not reorder it.
    const next = cycleTarget(this.eye, yawTo(this.eye, this.cands[cur]), this.cands, cur, dir);
    if (next === cur) return;
    this.hold(this.refs[next]);
    ctx.audio.play('slot', 0.8, 1.3);
  }

  private hold(t: CombatTarget): void {
    const s = this.kit.ctx.player.state;
    this.target = t;
    this.kit.ctx.game.lockTarget = t;
    this.lostFor = 0;
    this.baseYaw = this.wroteYaw = s.yaw;
    this.basePitch = this.wrotePitch = s.pitch;
    this.glanceYaw = this.glancePitch = 0;
    this.tracked = false;
  }

  release(): void {
    this.target = null;
    this.kit.ctx.player.state.moveYaw = null;
    this.kit.ctx.game.lockTarget = null;
    this.lostFor = 0;
  }

  /**
   * Soft aim for a Dash art of the given reach: the target it steers at, or null. A held lock is
   * the answer when it is close enough; the Feel Tuner's assist at 0 turns the search off.
   */
  soft(reach: number): CombatTarget | null {
    const { ctx } = this.kit;
    const s = ctx.player.state;
    const max = reach * LOCK.softReach;
    if (this.target?.alive) {
      const p = this.target.position;
      if (Math.hypot(p.x - s.position.x, p.z - s.position.z) <= max) return this.target;
    }
    if (!(ctx.tuning.autoLockAssist > 0)) return null;
    this.eye.set(s.position.x, s.position.y + 1.15, s.position.z);
    this.gather(this.eye, max + 2);
    const i = softAim(s.position, s.yaw, this.cands, reach);
    return i >= 0 ? this.refs[i] : null;
  }

  /** Let the camera follow part of the way to `target` for `time` seconds, then hand the view back. */
  assist(target: CombatTarget, time: number): void {
    this.endAssist();
    if (this.target) return; // a hard lock is already looking at it
    this.assistTarget = target;
    this.assistTime = Math.min(LOCK.softTime, Math.max(0.05, time));
    this.assistAdded = 0;
  }

  /** Drop the soft pull in one frame: the yaw it added comes straight back out. */
  endAssist(): void {
    if (!this.assistTarget) return;
    this.kit.ctx.player.state.yaw -= this.assistAdded;
    this.assistTarget = null;
    this.assistAdded = 0;
    this.assistTime = 0;
  }

  update(dt: number): void {
    const { ctx } = this.kit;
    const s = ctx.player.state;

    if (this.assistTarget) {
      this.assistTime -= dt;
      if (this.assistTime <= 0 || !this.assistTarget.alive) this.endAssist();
      else {
        // Ease toward a point `softCamera` x assist of the way from the free look to the target.
        // (Up close the bearing swings wildly with every step: hold what has been added.)
        const free = s.yaw - this.assistAdded;
        const ap = this.assistTarget.position;
        const close = Math.hypot(ap.x - s.position.x, ap.z - s.position.z) < 2.5;
        const want = close ? this.assistAdded : angleDelta(free, yawTo(s.position, ap)) * LOCK.softCamera * Math.min(1, ctx.tuning.autoLockAssist);
        const step = (want - this.assistAdded) * (1 - Math.exp(-14 * dt));
        this.assistAdded += step;
        s.yaw += step;
      }
    }

    const t = this.target;
    if (!t) return;
    s.eyePosition(this.eye);
    const p = t.position;
    const seen = ctx.world.lineOfSight(this.eye.x, this.eye.y, this.eye.z, p.x, p.y, p.z);
    this.lostFor = seen ? 0 : this.lostFor + dt;
    const modal = ctx.game.modal || ctx.game.tunerOpen;
    if (shouldBreak({ alive: t.alive && s.hp > 0, distance: this.eye.distanceTo(p), lostFor: this.lostFor, flying: s.flying, modal })) {
      this.release();
      return;
    }
    // Whatever moved the look since the last write was the mouse: it becomes the glance.
    this.glanceYaw = stepGlance(this.glanceYaw, s.yaw - this.wroteYaw, dt);
    this.glancePitch = stepGlance(this.glancePitch, s.pitch - this.wrotePitch, dt);
    // First carry the look by however far the target's bearing moved since last frame (you strafed,
    // it stepped aside), so circling a foe does not leave the camera trailing and the circle opening
    // into a spiral. The eased pull below then only has the leftover gap to close.
    s.moveYaw = yawTo(s.position, p);
    const wantYaw = yawTo(this.eye, p), wantPitch = pitchTo(this.eye, p);
    if (this.tracked) {
      this.baseYaw += angleDelta(this.seenYaw, wantYaw);
      this.basePitch += wantPitch - this.seenPitch;
    }
    this.tracked = true;
    this.seenYaw = wantYaw;
    this.seenPitch = wantPitch;
    // The crosshair is the lens's centre, and the lens sits off the shoulder: aim from where it is,
    // so the target lands on the crosshair and not beside it (from the eye when it is on top of us).
    const lens = ctx.camera.position;
    const from = lens.distanceToSquared(p) > 9 && lens.distanceToSquared(this.eye) < 144 ? lens : this.eye;
    lockLook(this.baseYaw, this.basePitch, from, p, dt, ctx.tuning.lockHalfLife, PITCH_LIMIT, this.look);
    this.baseYaw = this.look.yaw;
    this.basePitch = this.look.pitch;
    s.yaw = this.wroteYaw = this.baseYaw + this.glanceYaw;
    s.pitch = this.wrotePitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.basePitch + this.glancePitch));
  }

  reset(): void {
    this.endAssist();
    this.release();
  }
}
