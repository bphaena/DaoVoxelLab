/**
 * Duels — when a rivalry boils over, it happens in the street.
 *
 *   villager vs villager   the social engine already knows who wins; the two walk at each other,
 *                          trade blows for a few seconds, and the loser reels away.
 *   villager vs the player a real bout: the challenger comes at you with telegraphed strikes
 *                          (block / parry them), you wear him down with your own. Blows landed in
 *                          a duel are not assault. Walk away and you forfeit.
 */
import * as THREE from 'three';
import type { Actor } from '../VillageRuntime';
import type { Society } from './Society';

const FIGHT_SECONDS = 5.5;
const APPROACH_SECONDS = 9;
const TAUNTS = ['Take it back!', 'You always were slow.', 'Is that all?', 'Say it again - I dare you.', 'Yield, and we are done.'];
const BOUT_HP = 70;
const BOUT_SECONDS = 75;
const RING = 28;
const REACH = 2.5;
const TELL = 0.55;

interface Staged {
  a: Actor;
  b: Actor;
  winner: number;
  phase: 'approach' | 'fight';
  t: number;
  next: number;
  turn: number;
}

interface Bout {
  vid: number;
  actor: Actor;
  hp: number;
  t: number;
  countdown: number;
  cooldown: number;
  tell: number;
  stagger: number;
  repath: number;
  /** The challenger is still on the way over (seconds spent walking). -1 = face to face. */
  approach: number;
}

export class Duels {
  private staged: Staged[] = [];
  private bout: Bout | null = null;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(private readonly soc: Society) {}

  get inBout(): boolean {
    return this.bout !== null;
  }

  busy(vid: number): boolean {
    if (this.bout && this.bout.vid === vid) return true;
    for (const s of this.staged) if (s.a.vid === vid || s.b.vid === vid) return true;
    return false;
  }

  reset(): void {
    for (const s of this.staged) this.release(s.a), this.release(s.b);
    this.staged.length = 0;
    if (this.bout) this.release(this.bout.actor);
    this.bout = null;
  }

  private release(a: Actor): void {
    this.soc.runtime.setOverride(a, false);
    a.body.speedScale = 1;
    this.soc.deps.avatars()[a.vid]?.setCombat('none');
  }

  private able(vid: number): boolean {
    const v = this.soc.runtime.sim.state.villagers[vid], a = this.soc.runtime.actors[vid];
    return !!v && !!a && v.koMinutes === 0 && v.action !== 'sleep' && v.action !== 'jailed' && v.action !== 'court' && !a.override;
  }

  private face(a: Actor, x: number, z: number): void {
    const p = a.body.position;
    a.body.yaw = Math.atan2(p.x - x, p.z - z);
  }

  // ------------------------------------------------------------------ villager vs villager

  /** Two villagers settle it. Shown only if they can actually reach each other and someone is near to see. */
  stage(a: number, b: number, winner: number): void {
    const soc = this.soc, A = soc.runtime.actors[a], B = soc.runtime.actors[b];
    if (!A || !B || !this.able(a) || !this.able(b) || this.busy(a) || this.busy(b)) return;
    const pa = A.body.position, pb = B.body.position;
    const apart = Math.hypot(pa.x - pb.x, pa.z - pb.z);
    if (apart > 40 || Math.abs(pa.y - pb.y) > 4 || Math.min(soc.distTo(a), soc.distTo(b)) > 90) {
      // Out of sight: the village hears about it afterwards.
      soc.toast(`${soc.nameOf(winner)} bested ${soc.nameOf(winner === a ? b : a)} in a duel`, 'neutral');
      return;
    }
    soc.runtime.setOverride(A, true);
    soc.runtime.setOverride(B, true);
    const mx = (pa.x + pb.x) / 2, mz = (pa.z + pb.z) / 2;
    const dx = apart > 0.1 ? (pb.x - pa.x) / apart : 1, dz = apart > 0.1 ? (pb.z - pa.z) / apart : 0;
    A.body.setGoal(soc.runtime.ground(mx - dx * 1.1, mz - dz * 1.1), { arriveRadius: 0.5 });
    B.body.setGoal(soc.runtime.ground(mx + dx * 1.1, mz + dz * 1.1), { arriveRadius: 0.5 });
    this.staged.push({ a: A, b: B, winner, phase: 'approach', t: 0, next: 0.4, turn: 0 });
    soc.say(a, `${soc.nameOf(b).split(' ').slice(-1)[0]}! Draw - we settle this now.`, 'bad');
    soc.say(b, 'Then come.', 'bad', 1.4);
    soc.toast(`DUEL · ${soc.nameOf(a)} and ${soc.nameOf(b)} are going to settle it`, 'bad');
  }

  private updateStaged(dt: number): void {
    const soc = this.soc, avatars = soc.deps.avatars(), fx = soc.ctx.voxel.fx;
    for (let i = this.staged.length - 1; i >= 0; i--) {
      const s = this.staged[i], pa = s.a.body.position, pb = s.b.body.position;
      const S = soc.runtime.sim.state;
      const down = S.villagers[s.a.vid].koMinutes > 0 || S.villagers[s.b.vid].koMinutes > 0;
      s.t += dt;
      const apart = Math.hypot(pa.x - pb.x, pa.z - pb.z);
      if (s.phase === 'approach') {
        if (apart < 3 || s.t > APPROACH_SECONDS || down) {
          s.phase = 'fight';
          s.t = 0;
          s.a.body.setGoal(null);
          s.b.body.setGoal(null);
        }
        continue;
      }
      this.face(s.a, pb.x, pb.z);
      this.face(s.b, pa.x, pa.z);
      s.next -= dt;
      const striker = s.turn % 2 === 0 ? s.a : s.b, other = striker === s.a ? s.b : s.a;
      avatars[striker.vid]?.setCombat('thrust', Math.max(0, 1 - s.next / 0.7));
      avatars[other.vid]?.setCombat('ready');
      if (s.next <= 0 && apart < 4.5) {
        s.next = 0.7;
        s.turn++;
        avatars[striker.vid]?.strike();
        if (s.turn === 2 || s.turn === 5) soc.say(striker.vid, TAUNTS[(striker.vid + s.turn) % TAUNTS.length], 'bad', 0, 2.6);
        const mid = this.v1.set((pa.x + pb.x) / 2, pa.y + 1.2, (pa.z + pb.z) / 2);
        if (soc.distTo(striker.vid) < 50) {
          soc.ctx.audio.play('slash', 0.35, 0.9 + Math.random() * 0.3);
          fx.burst({ position: mid, color: 0xfff0c0, count: 8, speed: 4, life: 0.25, size: 0.12, gravity: 0.5 });
        }
        const op = other.body.position, sp = striker.body.position, d = Math.hypot(op.x - sp.x, op.z - sp.z) || 1;
        other.body.impulse(((op.x - sp.x) / d) * 1.6, 1.2, ((op.z - sp.z) / d) * 1.6);
      }
      if (s.t > FIGHT_SECONDS || down || apart > 12) {
        const win = s.a.vid === s.winner ? s.a : s.b, lose = win === s.a ? s.b : s.a;
        const wp = win.body.position, lp = lose.body.position, d = Math.hypot(lp.x - wp.x, lp.z - wp.z) || 1;
        lose.body.impulse(((lp.x - wp.x) / d) * 5, 3.5, ((lp.z - wp.z) / d) * 5);
        avatars[lose.vid]?.emote('hurt', 4);
        avatars[win.vid]?.emote('happy', 4);
        soc.say(lose.vid, 'Enough! ...You have it.', 'bad');
        soc.say(win.vid, 'Remember this.', 'good', 1.2);
        this.release(s.a);
        this.release(s.b);
        this.staged.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ villager vs the player

  /** A duel with the player in it has been agreed (either side asked). */
  challenge(vid: number, byPlayer: boolean): void {
    const soc = this.soc, a = soc.runtime.actors[vid];
    if (!a || this.bout || this.busy(vid) || soc.runtime.sim.state.justice.player.status === 'jailed') return;
    if (!byPlayer && !this.able(vid)) return;
    if (soc.talk.open) soc.talk.close();
    soc.runtime.setOverride(a, true);
    a.body.setGoal(null);
    const far = soc.distTo(vid) > 6;
    this.bout = { vid, actor: a, hp: BOUT_HP, t: 0, countdown: 2.5, cooldown: 1, tell: 0, stagger: 0, repath: 0, approach: far ? 0 : -1 };
    if (far) soc.toast(`${soc.nameOf(vid).toUpperCase()} IS COMING FOR YOU · a duel`, 'bad');
    else this.announce(vid, byPlayer);
  }

  private announce(vid: number, byPlayer: boolean): void {
    const soc = this.soc;
    soc.say(vid, byPlayer ? 'So be it. Blades out.' : 'You and me. Now.', 'bad');
    soc.toast(`DUEL · ${soc.nameOf(vid).toUpperCase()} — wear them down; block or parry the strikes. Walk away = forfeit`, 'bad');
    soc.ctx.audio.play('telegraph', 0.7, 0.9);
  }

  /** A blow of the player's landed on a villager. True = it was a duel blow (no crime). */
  playerStruck(vid: number, amount: number): boolean {
    const b = this.bout;
    if (!b || b.vid !== vid) return false;
    if (b.approach >= 0 || b.countdown > 0) return true;
    b.hp -= amount;
    const p = b.actor.body.position;
    this.soc.ctx.hud?.spawnDamageNumber(this.v1.set(p.x, p.y + 1.9, p.z), Math.round(amount), {});
    this.soc.ctx.voxel.fx.burst({ position: this.v1, color: 0xfff0c0, count: 6, speed: 4, life: 0.25, size: 0.14, gravity: 0.6 });
    b.stagger = Math.max(b.stagger, 0.25);
    return true;
  }

  playerFell(): void {
    if (this.bout) this.finish(false, 'You are beaten.');
  }

  forfeit(): void {
    if (this.bout) this.finish(false, '');
  }

  private finish(playerWon: boolean, line: string): void {
    const b = this.bout, soc = this.soc;
    if (!b) return;
    this.bout = null;
    const p = b.actor.body.position;
    const seen = soc.witnesses(p.x, p.y, p.z, undefined, [b.vid]);
    soc.bridge.duelResult(playerWon, seen);
    soc.runtime.pump();
    this.release(b.actor);
    const avatar = soc.deps.avatars()[b.vid];
    avatar?.emote(playerWon ? 'hurt' : 'happy', 4);
    soc.say(b.vid, playerWon ? 'I yield! ...Well fought.' : 'Know your place.', playerWon ? 'neutral' : 'bad');
    soc.toast(playerWon ? `DUEL WON · ${soc.nameOf(b.vid)} yields${seen.length ? ` — ${seen.length} saw it` : ''}` : `DUEL LOST${line ? ` · ${line}` : ''}`, playerWon ? 'good' : 'bad');
    soc.ctx.audio.play(playerWon ? 'repairComplete' : 'telegraph', 0.7, playerWon ? 1.3 : 0.6);
  }

  private updateBout(dt: number): void {
    const b = this.bout, soc = this.soc;
    if (!b) return;
    const ctx = soc.ctx, state = ctx.player.state, body = b.actor.body, p = body.position, t = state.position;
    const avatar = soc.deps.avatars()[b.vid];
    const v = soc.runtime.sim.state.villagers[b.vid];
    if (v.koMinutes > 0) return this.finish(true, '');
    const dist = Math.hypot(t.x - p.x, t.z - p.z), dy = Math.abs(t.y - p.y);
    if (b.approach >= 0) {
      // Still crossing the village to reach you: no blows, no forfeit, and it lapses if he cannot get there.
      b.approach += dt;
      b.repath -= dt;
      if (dist < 5 && dy < 3) {
        b.approach = -1;
        body.setGoal(null);
        this.announce(b.vid, false);
      } else if (b.approach > 30 || dist > 90) {
        this.bout = null;
        this.release(b.actor);
        soc.toast(`${soc.nameOf(b.vid)} could not reach you - the duel waits`, 'neutral');
      } else if (b.repath <= 0) {
        b.repath = 0.6;
        body.speedScale = 1.3;
        body.setGoal(soc.runtime.ground(t.x, t.z), { arriveRadius: 2.5 });
      }
      return;
    }
    this.face(b.actor, t.x, t.z);
    if (b.countdown > 0) {
      b.countdown -= dt;
      avatar?.setCombat('ready');
      return;
    }
    b.t += dt;
    if (b.hp <= 0) return this.finish(true, '');
    if (state.hp <= 30) return this.finish(false, 'You are beaten.');
    if (dist > RING) return this.finish(false, 'You walked away.');
    if (b.t > BOUT_SECONDS) return this.finish(false, 'You could not finish it.');

    if (b.stagger > 0) {
      b.stagger -= dt;
      avatar?.setCombat('ready');
      return;
    }
    // close the distance
    b.repath -= dt;
    if (dist > REACH - 0.4 && b.tell <= 0) {
      if (b.repath <= 0) {
        b.repath = 0.35;
        body.speedScale = 1.25;
        body.setGoal(soc.runtime.ground(t.x, t.z), { arriveRadius: 1.4 });
      }
    } else if (b.tell <= 0) body.setGoal(null);

    b.cooldown -= dt;
    if (b.tell > 0) {
      b.tell -= dt;
      avatar?.setCombat('thrust', 1 - Math.max(0, b.tell) / TELL);
      if (b.tell <= 0) {
        avatar?.strike();
        ctx.audio.play('slash', 0.5, 0.95);
        b.cooldown = 1.1 + Math.random() * 0.6;
        if (dist <= REACH + 0.6 && dy <= 2) {
          const chest = this.v2.set(p.x, p.y + 1.2, p.z);
          if (ctx.combat.strikePlayer(9, chest, { knock: 4 }) === 'parry') {
            b.stagger = 1.3;
            b.hp -= 12;
            const d = dist || 1;
            body.impulse(((p.x - t.x) / d) * 6, 3, ((p.z - t.z) / d) * 6);
            avatar?.emote('hurt', 1.2);
          }
        }
      }
    } else {
      avatar?.setCombat('ready');
      if (b.cooldown <= 0 && dist <= REACH && dy <= 2) {
        b.tell = TELL;
        ctx.audio.play('telegraph', 0.4, 1.3);
      }
    }
  }

  update(dt: number): void {
    if (this.staged.length > 0) this.updateStaged(dt);
    if (this.bout) this.updateBout(dt);
  }
}
