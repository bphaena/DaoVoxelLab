/**
 * Talk — walk up to any villager, press E, and speak in Lego blocks.
 *
 * The conversation itself is `src/social` (through the bridge); this controller decides who can be
 * spoken to, who is within earshot (real distance), pauses the village clock while the panel is up,
 * and offers the things only this person can do for you (the job board, the forge, the law, the seat).
 */
import { PLAYER } from '../../sim';
import type { Part, Reply } from '../../social';
import type { SocietyCmd, TalkAction, TalkLine, TalkView, Tone } from '../../societyTypes';
import type { Actor } from '../VillageRuntime';
import type { Society } from './Society';

const REACH = 3.6;
const LOG_MAX = 14;

const DOING: Record<string, string> = {
  idle: 'at ease', walk: 'walking', carry: 'carrying a load', sow: 'sowing', tend: 'tending the rows', harvest: 'bringing in wheat',
  chop: 'felling timber', plant: 'planting saplings', mine: 'at the ore face', bake: 'baking bread', smelt: 'smelting ore', forge: 'at the anvil',
  serve: 'serving the room', write: 'at the ledgers', stocktake: 'counting stock', paywages: 'paying wages', inspect: 'inspecting the village',
  eat: 'eating', rest: 'resting', socialize: 'passing the evening', patrol: 'on patrol', investigate: 'looking into trouble',
  repair: 'mending', defend: 'on guard', shelter: 'sheltering', court: 'at court', jailed: 'in the cell',
};

const text = (t: string): Part[] => [{ t: 'text', text: t }];

export class Talk {
  private readonly view: TalkView;
  private vid = -1;
  private actor: Actor | null = null;
  private savedSpeed = 1;
  /** The villager was already taken over (a guard on the player's heels): hand them back as found. */
  private borrowed = false;
  private openedAt = 0;
  private frames = 0;

  constructor(private readonly soc: Society) {
    this.view = soc.hud.talk;
  }

  get open(): boolean {
    return this.view.open;
  }

  // ------------------------------------------------------------------ who can be spoken to

  /** Nearest villager in reach who can hold a conversation, or -1. */
  private nearest(): number {
    const { runtime, ctx } = this.soc, S = runtime.sim.state, p = ctx.player.state.position;
    let best = -1, bestD = REACH;
    for (const a of runtime.actors) {
      const b = a.body.position;
      if (Math.abs(b.y - p.y) > 2.5) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d >= bestD) continue;
      // No talking through a wall: there has to be open air between the two heads.
      if (d > 1.2 && ctx.world.raycast(p.x, p.y + 1.5, p.z, (b.x - p.x) / d, 0, (b.z - p.z) / d, d - 0.5)) continue;
      // ...nor through a shut door: the door's own prompt speaks then.
      if (ctx.voxel.doors.segmentHit(p.x, p.y + 1.5, p.z, b.x, p.y + 1.5, b.z)) continue;
      const v = S.villagers[a.vid];
      if (v.koMinutes > 0 || v.action === 'ko') continue;
      bestD = d;
      best = a.vid;
    }
    return best;
  }

  private canTalk(vid: number): string {
    const { runtime, duels } = this.soc, S = runtime.sim.state, v = S.villagers[vid], a = runtime.actors[vid];
    if (v.action === 'sleep') return `${v.name} is asleep`;
    if (v.action === 'court') return `${v.name} is in court - wait for the verdict`;
    if (duels.busy(vid)) return `${v.name} has a duel to finish`;
    if (a.override && !this.parley(vid)) return `${v.name} has no time for words`;
    if (S.cave.raid && S.cave.raid.live && (v.planKind === 'defend' || v.planKind === 'shelter')) return `${v.name}: "Not now - the raid!"`;
    return '';
  }

  /** A guard who is after the player (not a raider) will stop to hear an offer: fine, surrender, or a coin. */
  private parley(vid: number): boolean {
    const S = this.soc.runtime.sim.state;
    return S.villagers[vid].role === 'guard' && S.crime.level !== 'calm' && !(S.cave.raid && S.cave.raid.live);
  }

  // ------------------------------------------------------------------ open / close

  openWith(vid: number): boolean {
    const { runtime, ctx, bridge } = this.soc, S = runtime.sim.state;
    const a = runtime.actors[vid], v = S.villagers[vid];
    if (!a || !v || this.open) return false;
    this.vid = vid;
    this.actor = a;
    this.savedSpeed = runtime.speedIndex;
    runtime.speedIndex = 0; // the village holds its breath while you talk
    this.borrowed = a.override;
    this.soc.deps.guards.parley = true;
    runtime.setOverride(a, true);
    a.body.setGoal(null);
    const p = ctx.player.state.position, b = a.body.position;
    a.body.yaw = Math.atan2(b.x - p.x, b.z - p.z);
    const V = this.view;
    V.open = true;
    V.vid = vid;
    V.name = v.name;
    V.role = bridge.social.people[vid + 1].role;
    V.private = false;
    V.log = [];
    V.followUps = [];
    this.openedAt = this.frames;
    this.refresh();
    ctx.audio.play('ui', 0.6, 1.25);
    this.soc.setMouse();
    return true;
  }

  close(note = ''): void {
    if (!this.open) return;
    const { runtime, ctx } = this.soc;
    this.view.open = false;
    this.view.serial++;
    if (this.actor && !this.borrowed && !this.soc.duels.busy(this.vid)) runtime.setOverride(this.actor, false);
    this.soc.deps.guards.parley = false;
    runtime.speedIndex = this.savedSpeed;
    this.actor = null;
    this.vid = -1;
    ctx.audio.play('ui', 0.5, 0.9);
    if (note) this.soc.toast(note, 'bad');
    this.soc.setMouse();
  }

  // ------------------------------------------------------------------ the view

  private note(t: string, tone: Tone = 'neutral'): void {
    this.push({ who: 'note', parts: text(t), badges: tone === 'neutral' ? [] : [{ label: tone === 'good' ? 'Done' : 'Refused', tone }] });
  }

  private push(line: TalkLine): void {
    const L = this.view.log;
    L.push(line);
    while (L.length > LOG_MAX) L.shift();
  }

  private refresh(): void {
    const { runtime, bridge } = this.soc, sim = runtime.sim, S = sim.state, V = this.view, vid = this.vid;
    if (vid < 0) return;
    const v = S.villagers[vid];
    const sug = bridge.suggestions(vid);
    V.quick = sug.quick.slice(0, 4);
    V.composer = sug.composer;
    V.stance = bridge.stance(vid);
    V.earshot = this.soc.earshot([vid]).map((w) => S.villagers[w].name);
    const place = sim.layout.places.find((q) => q.id === (v.at ?? ''))?.name;
    V.doing = `${DOING[v.action] ?? v.action}${place ? ` · ${place}` : ''}`;
    V.coin = S.player.coin;
    V.actions = this.actions();
    V.serial++;
  }

  private actions(): TalkAction[] {
    const { runtime, deps, bridge } = this.soc, sim = runtime.sim, S = sim.state, cfg = sim.config, vid = this.vid;
    const v = S.villagers[vid], O = S.office, q = sim.fineQuote();
    const out: TalkAction[] = [];
    if (vid === deps.jobs.chiefVid) out.push({ id: 'jobs', label: 'Town jobs', detail: 'Take work, collect your pay', enabled: true });
    if (v.role === 'blacksmith') {
      const t = deps.forge.temperLabel();
      out.push({ id: 'temper', label: t.label, detail: t.detail, enabled: t.enabled });
      const L = S.player.loot;
      out.push({ id: 'donate', label: 'Donate your pouch', detail: `${L.ore} ore + ${L.shards} shards to ${bridge.town}`, enabled: L.ore + L.shards > 0 });
    }
    if (q.wanted && (v.role === 'guard' || O.holder === vid)) {
      out.push({ id: 'pay', label: `Pay the fine (${q.fine} coin)`, detail: `To the treasury of ${bridge.town}: the watch stands down`, enabled: q.canPay, tone: 'good' });
      out.push({ id: 'surrender', label: 'Surrender', detail: `${Math.round((q.jailMin / 60) * 10) / 10} h in the cell`, enabled: true });
      if (v.role === 'guard') {
        const need = Math.max(1, Math.ceil((S.crime.heat - cfg.crimeWarned + 1) / Math.max(1, cfg.bribeHeatPerCoin)));
        const straight = /captain/i.test(bridge.social.people[vid + 1].role);
        out.push({
          id: 'bribe', label: `Bribe (${need} coin)`, tone: 'bad',
          detail: straight ? 'The Captain cannot be bought' : S.player.coin < need ? `You have ${S.player.coin} coin` : `Into ${v.name.split(' ')[0]}'s sleeve, not the treasury`,
          enabled: !straight && S.player.coin >= need,
        });
      }
    }
    if (O.holder === vid && O.holder !== PLAYER) {
      const sup = bridge.support();
      out.push({ id: 'stepdown', label: 'Ask to step down', detail: `Needs deep trust and respect · ${sup.backers}/${sup.voters} villagers would back you`, enabled: !O.election });
      const pc = sim.petitionCheck();
      out.push({ id: 'petition', label: 'Press a succession vote', detail: pc.ok ? pc.reason : pc.reason, enabled: pc.ok });
    }
    if (O.election && O.election.candidates.indexOf(PLAYER) < 0 && O.holder !== PLAYER) {
      out.push({ id: 'stand', label: 'Stand for the seat', detail: 'Add your name to the vote under way', enabled: S.crime.heat < cfg.crimeWarned });
    }
    if (O.holder === PLAYER) out.push({ id: 'desk', label: "Chief's Desk", detail: 'Tax, bounties, the cell, building orders', enabled: true });
    return out;
  }

  // ------------------------------------------------------------------ commands

  command(cmd: SocietyCmd): void {
    if (!this.open) return;
    const { bridge, runtime } = this.soc, V = this.view, vid = this.vid;
    switch (cmd.type) {
      case 'say': {
        const reply = bridge.say(vid, cmd.block, { private: V.private, witnesses: V.private ? [] : this.soc.earshot([vid]) });
        this.showReply(reply);
        runtime.pump();
        this.refresh();
        break;
      }
      case 'follow':
        V.followUps = bridge.followUps(vid, cmd.part);
        if (V.followUps.length === 0) this.note('Nothing more to ask about that.');
        V.serial++;
        break;
      case 'private':
        V.private = cmd.on;
        this.note(cmd.on ? `You draw ${V.name} aside. Nobody else will hear.` : 'You speak openly again.');
        V.serial++;
        break;
      case 'action':
        this.act(cmd.id);
        break;
    }
  }

  private showReply(r: Reply): void {
    const V = this.view;
    this.push({ who: 'you', parts: r.said, badges: [] });
    this.push({ who: 'them', parts: r.parts, badges: r.badges.map((b) => ({ label: b.label, tone: b.tone })) });
    V.followUps = r.followUps;
    if (!V.private && r.witnesses.length > 0) {
      const names = r.witnesses.slice(0, 3).map((w) => this.soc.nameOf(w - 1)).join(', ');
      this.note(`Overheard by ${names}${r.witnesses.length > 3 ? ` and ${r.witnesses.length - 3} more` : ''}.`);
    }
    const good = r.badges.some((b) => b.tone === 'good'), bad = r.badges.some((b) => b.tone === 'bad');
    this.soc.deps.avatars()[this.vid]?.emote(bad ? 'alert' : good ? 'happy' : 'question', 2.5);
    this.soc.ctx.audio.play('ui', 0.4, bad ? 0.8 : good ? 1.4 : 1.1);
  }

  private act(id: string): void {
    const soc = this.soc, { runtime, deps, bridge } = soc, sim = runtime.sim, S = sim.state, vid = this.vid, v = S.villagers[vid];
    const first = v.name.split(' ').slice(-1)[0];
    switch (id) {
      case 'jobs':
        this.close();
        deps.jobs.openBoardFrom('chief');
        return;
      case 'desk':
        this.close();
        soc.desk.openDesk();
        return;
      case 'temper':
        this.note(deps.forge.temper());
        break;
      case 'donate':
        this.note(deps.forge.donate());
        break;
      case 'pay':
        this.note(soc.payFine(), 'good');
        break;
      case 'surrender':
        this.close();
        soc.surrender();
        return;
      case 'bribe': {
        const need = Math.max(1, Math.ceil((S.crime.heat - sim.config.crimeWarned + 1) / Math.max(1, sim.config.bribeHeatPerCoin)));
        const paid = sim.playerBribe(vid, need);
        runtime.pump();
        if (paid > 0) {
          this.note(`${first} palms ${paid} coin and looks the other way. (It is his coin now - the treasury never sees it.)`, 'good');
          soc.ctx.audio.play('slot', 0.5, 0.8);
        } else this.note(`${first} will not take it.`, 'bad');
        break;
      }
      case 'stepdown': {
        const r = bridge.askStepDown();
        runtime.pump();
        this.push({ who: 'them', parts: text(r.text), badges: [{ label: r.ok ? 'The seat is yours' : 'Not yet', tone: r.ok ? 'good' : 'bad' }] });
        break;
      }
      case 'petition': {
        const r = sim.playerPetition();
        runtime.pump();
        if (r.ok) {
          const el = S.office.election;
          if (el) sim.castBallots(bridge.ballots(el));
          this.note(`You press the village for a vote. ${r.reason}. The count is in two hours - win them over.`, 'good');
        } else this.note(r.reason, 'bad');
        break;
      }
      case 'stand': {
        const ok = sim.playerStand();
        const el = S.office.election;
        if (ok && el) sim.castBallots(bridge.ballots(el));
        runtime.pump();
        this.note(ok ? 'Your name goes on the slate.' : 'You cannot stand: settle with the watch first.', ok ? 'good' : 'bad');
        break;
      }
    }
    if (this.open) this.refresh();
  }

  // ------------------------------------------------------------------ frame

  update(_dt: number): void {
    this.frames++;
    const { ctx, runtime, vhud, hud } = this.soc, input = ctx.input, S = runtime.sim.state;
    if (this.open) {
      const v = S.villagers[this.vid];
      if (!v || v.koMinutes > 0 || this.soc.distTo(this.vid) > REACH + 3 || S.justice.player.status === 'jailed') {
        this.close();
        return;
      }
      if (this.frames - this.openedAt < 2) return;
      if (input.rawPressed('Escape') || input.rawPressed('KeyE')) {
        this.close();
        return;
      }
      for (let i = 0; i < this.view.quick.length; i++) {
        if (input.rawPressed(`Digit${i + 1}`) || input.rawPressed(`Numpad${i + 1}`)) {
          this.command({ type: 'say', block: this.view.quick[i].block });
          break;
        }
      }
      return;
    }
    if (hud.desk.open || vhud.board.open || ctx.player.state.flying || S.justice.player.status === 'jailed' || this.soc.duels.inBout) return;
    // E belongs to the job / dojo prompt when one is up; next to a T / Y prompt it is still free.
    if (vhud.prompt && vhud.prompt.key === 'E') return;
    const vid = this.nearest();
    if (vid < 0) return;
    const v = S.villagers[vid], why = this.canTalk(vid);
    if (why) {
      if (!vhud.prompt) vhud.prompt = { key: '·', text: why };
      return;
    }
    const role = this.soc.bridge.social.people[vid + 1].role;
    if (vhud.prompt) vhud.prompt = { ...vhud.prompt, detail: `${vhud.prompt.detail ?? ''} · [E] Talk to ${v.name}` };
    else vhud.prompt = { key: 'E', text: `Talk to ${v.name}`, detail: `${role} · ${this.parley(vid) ? (S.crime.level === 'hostile' ? 'after you: pay, surrender or bribe' : 'watching you: settle the fine') : `${this.soc.bridge.stance(vid)} toward you`}${vid === this.soc.deps.jobs.chiefVid ? ' · town jobs' : ''}` };
    if (input.pressed('KeyE')) this.openWith(vid);
  }
}
