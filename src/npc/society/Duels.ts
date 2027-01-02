/**
 * Duels — when a rivalry boils over, it happens in the street.
 *
 *   villager vs villager   the social engine already knows who wins; the two walk at each other,
 *                          trade blows for a few seconds, and the loser reels away.
 *   villager vs the player a real bout: the challenger fights with the swordsman's brain
 *                          (`FoeBrain` under the `DUELIST` profile): white-gold strikes to block
 *                          or parry, a block of his own, circling between blows and the crimson
 *                          overhead that no shield stops. You wear him down with your own blows
 *                          (they resolve through his `Stance`: Strain, Guard Break). Blows landed
 *                          in a duel are not assault. Walk away and you forfeit. The rules of the
 *                          verdict are in `duelMath`. His arts are the profile's (`DUELIST.art`,
 *                          `heavyArt`): the tell shows which, and the bout lends his target an
 *                          art port (`Guards.duelist`), so a technique that answers the open art
 *                          cancels it like anyone else's.
 */
import * as THREE from 'three';
import { ArtWindow } from '../../combat/counterMath';
import { clearTelegraph, telegraph } from '../../combat/gfx';
import { IMPACT, Stance, hitOf } from '../../combat/impact';
import { BLOCK_ARC_COS, CRAFT } from '../fightCraft';
import { showOutcome, showParried } from '../foeFx';
import { strafeCell } from '../guardPursuit';
import type { ArtPort } from '../Guards';
import { DUELIST, FOE_STRAFE, FoeBrain, foeArt, type FoeSense } from '../realm/roadFoeMath';
import type { CombatTarget } from '../../types';
import type { Actor } from '../VillageRuntime';
import { BOUT, boutVerdict } from './duelMath';
import type { Society } from './Society';

const FIGHT_SECONDS = 5.5;
const APPROACH_SECONDS = 9;
const TAUNTS = ['Take it back!', 'You always were slow.', 'Is that all?', 'Say it again - I dare you.', 'Yield, and we are done.'];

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
  maxHp: number;
  t: number;
  countdown: number;
  /** The swordsman's brain and guard for this bout. */
  brain: FoeBrain;
  stance: Stance;
  /** The art he is winding up or has just thrown; `art` is how his target reads and cancels it. */
  window: ArtWindow;
  art: ArtPort;
  /** His body in the combat registry (the tells ride on it); null if the watch has lost track of him. */
  target: CombatTarget | null;
  wasTell: boolean;
  /** The crimson ring of his overhead while it winds up (a ground mark's id, 0 for none). */
  ring: number;
  strafeFail: boolean;
  repath: number;
  /** The challenger is still on the way over (seconds spent walking). -1 = face to face. */
  approach: number;
}

export class Duels {
  private staged: Staged[] = [];
  private bout: Bout | null = null;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly sense: FoeSense = { dt: 0, hasTarget: true, dist: 0, dy: 0, visible: true };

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
    if (this.bout && this.bout.actor === a) this.soc.deps.guards.dropRing(this.bout.ring);
    this.soc.deps.guards.duelist(a.vid, null);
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
    const window = new ArtWindow();
    const bout: Bout = {
      vid, actor: a, hp: BOUT.hp, maxHp: BOUT.hp, t: 0, countdown: 2.5, repath: 0, approach: far ? 0 : -1,
      brain: new FoeBrain(DUELIST, 0, vid),
      stance: new Stance(DUELIST.maxStrain ?? 0, CRAFT.blockFrac, BLOCK_ARC_COS),
      window, art: { read: () => window.read(), cancel: (sec) => this.knockOut(bout, sec) }, target: null,
      wasTell: false, strafeFail: false, ring: 0,
    };
    this.bout = bout;
    // The bout's own health, Strain and arts show on his target while it lasts.
    bout.target = soc.deps.guards.duelist(vid, bout);
    if (far) soc.toast(`${soc.nameOf(vid).toUpperCase()} IS COMING FOR YOU · a duel`, 'bad');
    else this.announce(vid, byPlayer);
  }

  private announce(vid: number, byPlayer: boolean): void {
    const soc = this.soc;
    soc.say(vid, byPlayer ? 'So be it. Blades out.' : 'You and me. Now.', 'bad');
    soc.toast(`DUEL · ${soc.nameOf(vid).toUpperCase()}: wear them down. Block or parry the strikes, step away from the crimson overhead. Walk away and you forfeit`, 'bad');
    soc.ctx.audio.play('telegraph', 0.7, 0.9);
  }

  /**
   * His art is answered (a Counter Clash): the wind-up is lost, so neither the strike nor the
   * overhead lands; the crimson ring and the glyph go; and he staggers like one whose blade was
   * parried, with no Strain loaded and no bout health taken.
   */
  private knockOut(b: Bout, seconds: number): void {
    b.window.abort();
    b.brain.stagger(seconds);
    b.stance.staggered = Math.max(b.stance.staggered, seconds);
    b.stance.blocking = b.stance.committed = false;
    this.soc.deps.guards.dropRing(b.ring);
    b.ring = 0;
    if (b.target) clearTelegraph(b.target);
  }

  /** A blow of the player's landed on a villager. True = it was a duel blow (no crime). */
  playerStruck(vid: number, amount: number): boolean {
    const b = this.bout;
    if (!b || b.vid !== vid) return false;
    if (b.approach >= 0 || b.countdown > 0) return true;
    // The blow meets his guard: blocked in front, a flinch or a reel by weight, a Guard Break when
    // his Strain fills.
    const soc = this.soc, ctx = soc.ctx, body = b.actor.body, p = body.position;
    const info = soc.deps.guards.struckInfo;
    const at = this.v2.set(p.x, p.y + 0.95, p.z);
    const out = b.stance.take(hitOf(amount, info, at), at, b.hp);
    b.hp -= out.damage;
    if (out.react === 'guardBreak' || out.react === 'stagger') b.brain.stagger(out.reactTime);
    else if (out.react !== 'none') b.brain.reel(out.reactTime);
    // The wind-up went with it: the art is no longer open.
    if (b.brain.state === 'stagger') b.window.abort();
    const k = out.knock;
    if (k.x !== 0 || k.y !== 0 || k.z !== 0) body.impulse(k.x, Math.min(7, k.y), k.z);
    showOutcome(ctx, at, out, soc.nameOf(vid));
    const dealt = Math.round(out.damage);
    if (dealt > 0) ctx.hud?.spawnDamageNumber(this.v1.set(p.x, p.y + 1.9, p.z), dealt, { crit: !!info?.crit });
    ctx.voxel.fx.burst({ position: this.v1.set(p.x, p.y + 1.9, p.z), color: 0xfff0c0, count: 6, speed: 4, life: 0.25, size: 0.14, gravity: 0.6 });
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
    b.window.abort();
    const p = b.actor.body.position;
    const seen = soc.witnesses(p.x, p.y, p.z, undefined, [b.vid]);
    soc.bridge.duelResult(playerWon, seen);
    soc.runtime.pump();
    this.release(b.actor);
    const avatar = soc.deps.avatars()[b.vid];
    avatar?.emote(playerWon ? 'hurt' : 'happy', 4);
    soc.say(b.vid, playerWon ? 'I yield! ...Well fought.' : 'Know your place.', playerWon ? 'neutral' : 'bad');
    soc.toast(playerWon ? `DUEL WON · ${soc.nameOf(b.vid)} yields${seen.length ? ` · ${seen.length} saw it` : ''}` : `DUEL LOST${line ? ` · ${line}` : ''}`, playerWon ? 'good' : 'bad');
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
    const verdict = boutVerdict(b.hp, false, state.hp, dist, b.t);
    if (verdict === 'won') return this.finish(true, '');
    if (verdict === 'beaten') return this.finish(false, 'You are beaten.');
    if (verdict === 'walked') return this.finish(false, 'You walked away.');
    if (verdict === 'timeout') return this.finish(false, 'You could not finish it.');

    // The swordsman's brain decides; this only moves the body and lands the blows.
    const st = DUELIST, stance = b.stance, brain = b.brain, s = this.sense;
    stance.step(dt);
    s.dt = dt;
    s.dist = dist;
    s.dy = t.y - p.y;
    s.swingAge = ctx.game.swingAge;
    s.shielding = state.shieldActive;
    s.strafeBlocked = b.strafeFail;
    b.strafeFail = false;
    s.hpFrac = b.hp / b.maxHp;
    const it = brain.step(s);
    stance.blocking = it.block;
    stance.committed = brain.committed;
    stance.facing = body.yaw;
    // The art is open from the first frame of its tell (a bout is always at the player).
    b.window.track(foeArt(st, it), dt, true);

    b.repath -= dt;
    if (it.move === 'approach') {
      if (b.repath <= 0) {
        b.repath = 0.35;
        body.speedScale = 1.25;
        body.setGoal(soc.runtime.ground(t.x, t.z), { arriveRadius: 1.4 });
      }
    } else if (it.move === 'strafe') {
      // Circling between blows, eyes on you.
      body.speedScale = FOE_STRAFE.speed + 0.25;
      if (b.repath <= 0 || !body.goal) {
        b.repath = 0.3;
        const c = strafeCell(ctx.world, p, t, it.strafeSide, it.radial);
        if (c) body.setGoal(c, { arriveRadius: 0.45 });
        else {
          b.strafeFail = true;
          if (body.goal) body.setGoal(null);
        }
      }
    } else if (body.goal) body.setGoal(null);

    const chest = this.v2.set(p.x, p.y + 1.2, p.z);
    if (it.telegraph > 0 && !b.wasTell) {
      // White-gold for the strike you may block or parry, crimson for the overhead.
      const intent = foeArt(st, it) ?? st.art, by = b.target;
      if (it.heavyTell) {
        telegraph(ctx, this.v1.set(p.x, p.y + 0.15, p.z), 'heavy', { radius: st.reach + 0.9, duration: CRAFT.heavyTelegraph, intent, by });
        b.ring = soc.deps.guards.heavyRing(p.x, p.y, p.z, st.reach + 0.9, CRAFT.heavyTelegraph);
      } else telegraph(ctx, this.v1.set(p.x - Math.sin(body.yaw) * 0.7, p.y + 1.3, p.z - Math.cos(body.yaw) * 0.7), 'normal', { intent, by });
    }
    // The crimson ring stays under him for the whole wind-up, and goes if the blow is knocked out of him.
    if (it.telegraph > 0 && it.heavyTell) soc.deps.guards.moveRing(b.ring, p.x, p.y, p.z);
    else if (b.ring && !it.heavy) {
      soc.deps.guards.dropRing(b.ring);
      b.ring = 0;
    }
    b.wasTell = it.telegraph > 0;
    avatar?.setCombat(it.block ? 'block' : it.telegraph > 0 ? (it.heavyTell ? 'heavy' : 'thrust') : 'ready', it.telegraph);

    const inReach = Math.abs(s.dy) <= 2;
    if (it.strike) {
      avatar?.strike();
      ctx.audio.play('slash', 0.5, 0.95);
      if (dist <= st.reach + 0.6 && inReach && ctx.combat.strikePlayer(st.damage, chest, { knock: st.knock, weight: 'medium', intent: st.art }) === 'parry') {
        // A Perfect Parry: he staggers, his Strain jumps, and it costs him bout health.
        const broke = stance.parried() === 'guardBreak';
        brain.stagger(Math.max(IMPACT.parryStagger, stance.staggered));
        b.window.abort();
        b.hp -= BOUT.parryCost;
        const d = dist || 1;
        body.impulse(((p.x - t.x) / d) * 6, 3, ((p.z - t.z) / d) * 6);
        avatar?.emote('hurt', 1.2);
        showParried(ctx, chest, broke, soc.nameOf(b.vid));
      }
    }
    if (it.heavy) {
      avatar?.strike(true);
      ctx.audio.play('slash', 0.6, 0.6);
      const at = this.v1.set(p.x - Math.sin(body.yaw) * 1.3, p.y + 0.15, p.z - Math.cos(body.yaw) * 1.3);
      ctx.voxel.fx.burst({ position: at, color: 0xcdbf9a, count: 8, speed: 3.5, life: 0.45, size: 0.35, gravity: 0.3, glow: false });
      if (dist <= st.reach + 0.9 && inReach) ctx.combat.strikePlayer(st.heavy ?? st.damage, chest, { unblockable: true, knock: CRAFT.heavyKnock, weight: 'heavy', intent: st.heavyArt ?? st.art });
    }
  }

  update(dt: number): void {
    if (this.staged.length > 0) this.updateStaged(dt);
    if (this.bout) this.updateBout(dt);
  }
}
