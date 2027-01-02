/**
 * Lock-on driver. MMB or ` toggles a hard lock on the target nearest the crosshair; while it
 * holds, the camera is pulled onto a smooth anchor that follows the target (the mouse can still
 * look well off it for a moment, and the view then swings back), the wheel moves the lock left
 * and right, and a reticle sits on the target's chest or, when that is off screen, at the edge. A Dash art takes
 * a soft aim of its own: the body steers at a foe ahead and the camera follows part of the way,
 * then gives the view back exactly as the mouse left it.
 *
 * The maths (who is picked, when the lock lets go) is lockMath.ts, which is pure.
 */
import * as THREE from 'three';
import type { CombatTarget } from '../types';
import type { CombatKit } from './kit';
import { LOCK, angleDelta, cycleTarget, newLockCamera, pickTarget, shouldBreak, softAim, stepLockCamera, unglance, yawTo, type LockCamera, type LockCameraTuning, type LockCandidate } from './lockMath';

const PITCH_LIMIT = 1.5;

export class LockOn {
  target: CombatTarget | null = null;
  private lostFor = 0;
  // The pull, the aim anchor and the glance (lockMath's LockCamera), and the look as last written,
  // so mouse movement since then can be read back out of the player's yaw and pitch.
  private readonly cam: LockCamera = newLockCamera();
  private wroteYaw = 0;
  private wrotePitch = 0;
  // Soft aim: how much yaw the assist has added so far (taken back out when it ends).
  private assistTarget: CombatTarget | null = null;
  private assistTime = 0;
  private assistAdded = 0;

  private readonly eye = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly look = { yaw: 0, pitch: 0 };
  private readonly tune: LockCameraTuning = { pull: LOCK.halfLife, anchor: LOCK.anchorHalfLife, leash: LOCK.glance, hold: LOCK.glanceHold, recenter: LOCK.recenter, pitchLimit: PITCH_LIMIT };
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
    // A new lock starts from where the view is: the anchor snaps to the target on its first step
    // and the pull closes the gap from here.
    const c = this.cam;
    c.baseYaw = this.wroteYaw = s.yaw;
    c.basePitch = this.wrotePitch = s.pitch;
    c.tracked = false;
    c.anchor.live = false;
    c.glance.yaw = c.glance.pitch = c.glance.yawVel = c.glance.pitchVel = c.glance.still = 0;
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
    // The body squares up to the target itself; the camera aims at the anchor that follows it.
    s.moveYaw = yawTo(s.position, p);
    // The crosshair is the lens's centre, and the lens sits off the shoulder: aim from where it is,
    // so the target lands on the crosshair and not beside it (from the eye when it is on top of us).
    // And from where it sits with the view centred: a glance swings the boom round the player, and
    // aiming from there would let the glance drag the lock off its target.
    const lens = ctx.camera.position, c = this.cam;
    const useLens = lens.distanceToSquared(p) > 9 && lens.distanceToSquared(this.eye) < 144;
    const from = useLens ? unglance(this.eye, lens, c.baseYaw, c.glance.yaw, c.glance.pitch, this.from) : this.eye;
    const T = ctx.tuning, tune = this.tune;
    tune.pull = T.lockHalfLife;
    tune.anchor = T.lockAnchorHalfLife;
    tune.leash = T.lockGlanceLeash * (Math.PI / 180);
    tune.hold = T.lockGlanceHold;
    tune.recenter = T.lockRecenter;
    // Whatever moved the look since the last write was the mouse: it becomes the glance.
    stepLockCamera(this.cam, this.eye, from, p, s.yaw - this.wroteYaw, s.pitch - this.wrotePitch, dt, tune, this.look);
    s.yaw = this.wroteYaw = this.look.yaw;
    s.pitch = this.wrotePitch = this.look.pitch;
  }

  reset(): void {
    this.endAssist();
    this.release();
  }
}
