/**
 * The disciples of the Cloud-Crane school: the six at the Mountain Dojo (`Disciples`) and the
 * senior who keeps the branch in Emerald Hollow's town dojo (`TownBranch`).
 *
 * Who they are and where they stand is `roster.ts`; their bodies and bouts are `DojoFighter`;
 * what they say is `lines.ts`. This is what each offers at their board and what a bout against
 * each is worth: standing for a disciple of the school (once a day per opponent, the sim decides),
 * a place in the school for the entry bout, Combat XP for the town branch's lesson.
 */
import { dayOf, minuteOfDay } from '../../sim';
import { SCHOOLS } from '../../sim/world';
import type { GameContext, VillageHudState } from '../../types';
import type { Realm } from '../realm/Realm';
import { nearestStandable } from '../Pathfinder';
import type { VillageRuntime } from '../VillageRuntime';
import { DojoBoard, type BoardPage, type BoardRow } from './DojoBoard';
import { DojoFighter, type Arena, type BoutEnd } from './DojoFighter';
import { levelText, skillRows, skillWaiting, sparPay, teachSkills } from './lessons';
import { say, type DojoLineId } from './lines';
import { BOUTS, DISCIPLES, SEAT, TOWN_SENIOR, postOf, schoolAt, type DiscipleDef, type Post } from './roster';
import type { SchoolDeps } from './School';

const wearing = (weapon: string) => ({ wear: [{ id: weapon }] });

interface Member {
  def: DiscipleDef;
  fighter: DojoFighter;
  post: Post;
  /** The bout that is on is the entry bout. */
  entry: boolean;
  /** The "where is everything" line is showing on the board. */
  where: boolean;
}

export class Disciples {
  readonly members: Member[] = [];
  /** Counter Clashes the player landed in the bout that is on. */
  counters = 0;
  private hour = -1;

  constructor(private readonly deps: SchoolDeps, arena: Arena) {
    const { ctx, realm, lm } = deps;
    for (const def of DISCIPLES) {
      const post = this.settle(postOf(def, lm, 12));
      const fighter = new DojoFighter(ctx, realm.paths, {
        id: def.seed, name: def.name, title: def.kind === 'senior' ? 'Senior Disciple' : 'Outer Disciple', outfit: wearing(def.weapon),
        post: post.cell, idle: post.idle, rules: BOUTS[def.kind], speed: 4.3,
      }, arena, deps.ground);
      const m: Member = { def, fighter, post, entry: false, where: false };
      fighter.onEnd = (end) => this.ended(m, end);
      this.members.push(m);
    }
  }

  /** A post the roster names may be a cell off where somebody can stand (the ring's edge): the nearest one that is. */
  private settle(post: Post): Post {
    const c = post.cell, w = this.deps.ctx.world;
    const at = nearestStandable(w, c.x, c.y, c.z, 3);
    return at ? { ...post, cell: { ...at, facing: c.facing } } : post;
  }

  get sparring(): boolean {
    return this.members.some((m) => m.fighter.sparring);
  }

  setPresent(on: boolean): void {
    for (const m of this.members) m.fighter.setPresent(on);
  }

  reset(): void {
    for (const m of this.members) m.fighter.reset();
  }

  /** The member the player can talk to right now, nearest first. */
  near(): Member | null {
    let best: Member | null = null, d = Infinity;
    for (const m of this.members) {
      if (!m.fighter.inReach()) continue;
      const k = m.fighter.playerDistance();
      if (k < d) (d = k), (best = m);
    }
    return best;
  }

  prompt(m: Member): { key: string; text: string; detail?: string } {
    const member = !!this.membership();
    const detail = m.def.duty === 'gate' && !member ? 'The entry bout · join the school' : member ? 'Spar for standing' : 'A disciple of the school';
    return { key: 'E', text: `Talk to ${m.def.name}`, detail };
  }

  private membership() {
    return this.deps.realm.world.state.player.schools[this.deps.school];
  }

  open(m: Member): void {
    m.where = false;
    this.deps.ctx.audio.play('ui', 0.7, 1.1);
    this.deps.board.open(() => this.page(m), () => m.fighter.feet);
  }

  private page(m: Member): BoardPage {
    const { school, board } = this.deps, def = SCHOOLS[school], mem = this.membership();
    const venue = m.post.venue, rows: BoardRow[] = [];
    let line: DojoLineId;
    if (m.def.duty === 'gate') line = m.where ? 'gate_where' : mem ? 'gate_greet_member' : 'gate_greet_stranger';
    else if (!mem) line = venue === 'dojo_hall' ? 'hall_mat_stranger' : 'court_stranger';
    else line = venue === 'dojo_hall' ? 'hall_mat' : m.post.idle === 'drill' ? 'court_drill' : 'court_spar_offer';
    const rules = BOUTS[m.def.kind];
    if (mem) {
      const paid = mem.sparDay[`spar:${m.def.id}`] === dayOf(this.deps.realm.world.state.minute);
      rows.push({
        key: '1', id: 'spar', title: `Spar with ${m.def.name}`,
        detail: `Fought in the Yin-Yang ring. Fill ${m.def.name.split(' ').pop()}'s Strain to break the guard; ${rules.touches} touches and the bout is lost. Nobody is hurt.`,
        pay: paid ? 'Standing paid today' : `+${def.spar[m.def.kind]} standing for a win, once a day`,
        wanted: false, active: false,
        run: () => {
          board.close(true);
          this.startSpar(m, false);
        },
      });
    } else if (m.def.duty === 'gate') {
      rows.push({
        key: '1', id: 'entry', title: 'The entry bout',
        detail: `First to one touch, in the Yin-Yang ring beyond the gate. Land one clean blow before you are touched and you are ${def.ranks[0].name === 'Outer Disciple' ? 'an' : 'a'} ${def.ranks[0].name} of the ${def.name}. It costs nothing and may be asked for again.`,
        pay: def.ranks[0].name, wanted: false, active: false,
        run: () => {
          board.close(true);
          this.startSpar(m, true);
        },
      });
    }
    if (m.def.duty === 'gate') {
      rows.push({
        key: '2', id: 'where', title: 'Where is everything?', detail: 'The court, the hall, the workbench and the stele.', pay: '', wanted: false, active: m.where,
        run: () => {
          m.where = true;
        },
      });
    }
    const rank = mem ? def.ranks[mem.rank].name : '';
    return {
      title: m.def.name,
      subtitle: `"${say(line, venue, { rank })}"${mem ? ` ${rank} · ${mem.standing} standing.` : ''}`,
      rows,
      footer: rows.length ? `${rows.filter((r) => r.run).map((r) => r.key).join(' / ')} to choose · E to close` : 'E to close',
    };
  }

  startSpar(m: Member, entry: boolean): void {
    if (this.deps.busy()) return;
    m.entry = entry;
    this.counters = 0;
    m.fighter.startSpar(entry ? BOUTS.entry : BOUTS[m.def.kind]);
    this.deps.ctx.hud.toast(entry ? 'ENTRY BOUT · to the Yin-Yang ring. First to one touch' : 'SPAR · to the Yin-Yang ring. Fill the Strain gauge before the touches run out', '#ffd76a');
  }

  private ended(m: Member, end: BoutEnd): void {
    const { ctx, realm, school } = this.deps, def = SCHOOLS[school];
    const won = end === 'won';
    if (m.entry) {
      m.entry = false;
      if (won) {
        const r = realm.wb.joinSchool(school);
        if (r.ok) {
          ctx.hud.toast(`ENTRY BOUT WON · ${def.ranks[0].name.toUpperCase()} OF THE ${def.name.toUpperCase()} — "${say('court_entry_won', 'dojo_court')}"`, '#9be7a8');
          ctx.audio.play('repairComplete', 0.8, 1.3);
        } else ctx.hud.toast(r.reason, '#ffb45a');
      } else {
        ctx.hud.toast(`ENTRY BOUT LOST — "${say(end === 'forfeit' ? 'court_forfeit' : 'court_entry_lost', 'dojo_court')}"`, '#ffb45a');
        ctx.audio.play('ui', 0.7, 0.7);
      }
      return;
    }
    const r = realm.wb.schoolSpar(school, { kind: m.def.kind, id: m.def.id }, won, this.counters);
    const gain = r.ok && r.standing > 0 ? ` · +${r.standing} STANDING` : '';
    if (won) {
      ctx.hud.toast(`BOUT WON${gain} — "${say(gain ? 'court_spar_won' : 'court_spar_won_again', 'dojo_court')}"`, '#9be7a8');
      ctx.audio.play('repairComplete', 0.8, 1.3);
    } else {
      ctx.hud.toast(`BOUT LOST${gain} — "${say(end === 'forfeit' ? 'court_forfeit' : 'court_spar_lost', 'dojo_court')}"`, '#ffb45a');
      ctx.audio.play('ui', 0.7, 0.7);
    }
    if (r.ok && r.promoted) this.deps.promoted(r.rank);
  }

  update(dt: number): void {
    // On the hour the outer disciples change between their mats and the dummies.
    const hour = Math.floor(minuteOfDay(this.deps.realm.world.state.minute) / 60);
    if (hour !== this.hour) {
      const first = this.hour < 0;
      this.hour = hour;
      for (const m of this.members) {
        const post = this.settle(postOf(m.def, this.deps.lm, hour));
        const moved = post.cell.x !== m.post.cell.x || post.cell.z !== m.post.cell.z;
        m.post = post;
        m.fighter.assign(post.cell, post.idle, first || !m.fighter.present);
        if (moved && !first) m.where = false;
      }
    }
    for (const m of this.members) m.fighter.update(dt);
  }
}

// ---------------------------------------------------------------------------- the town branch

/**
 * The senior disciple in Emerald Hollow's dojo courtyard, where Master Shen used to stand: the
 * lesson bout (Combat XP, once a day), the three Qi skills by Combat Level, and the way to the
 * Mountain Dojo. A player who never climbs the trail keeps the game they had.
 */
export class TownBranch {
  readonly fighter: DojoFighter;
  private readonly board: DojoBoard;
  private readonly school = schoolAt(SEAT);
  private where = false;

  constructor(private readonly ctx: GameContext, private readonly runtime: VillageRuntime, hud: VillageHudState, private readonly realm: Realm) {
    const c = ctx.voxel.landmarks.dojoCenter, cx = Math.round(c.x), cy = Math.round(c.y), cz = Math.round(c.z);
    // Out on the open tiles west of the centre orb (the Fire Master has the east side).
    const spot = nearestStandable(ctx.world, cx - 8, cy, cz + 1, 4) ?? { x: cx - 8, y: cy, z: cz + 1 };
    const arena: Arena = { center: spot, holds: (x, z) => Math.hypot(x - c.x, z - c.z) <= 24, name: 'THE COURTYARD' };
    this.fighter = new DojoFighter(ctx, runtime.paths, {
      id: TOWN_SENIOR.seed, name: TOWN_SENIOR.name, title: 'Senior Disciple', outfit: wearing(TOWN_SENIOR.weapon),
      post: { ...spot, facing: 'S' }, idle: 'stand', rules: BOUTS.senior,
    }, arena, (x, z) => runtime.ground(x, z));
    this.fighter.onEnd = (end) => this.ended(end);
    this.board = new DojoBoard(ctx, hud);
  }

  // What the town's view and the shot scripts read.
  get panelOpen(): boolean {
    return this.board.isOpen;
  }
  get sparring(): boolean {
    return this.fighter.sparring;
  }
  get feet(): { x: number; y: number; z: number } {
    return this.fighter.feet;
  }
  get brain() {
    return this.fighter.brain;
  }
  get strain(): number {
    return this.fighter.strain;
  }
  get maxStrain(): number {
    return this.fighter.maxStrain;
  }
  get label(): string {
    return this.fighter.label;
  }
  get present(): boolean {
    return this.fighter.present;
  }

  setPresent(on: boolean): void {
    if (!on) this.board.close(true);
    this.fighter.setPresent(on);
  }

  inReach(): boolean {
    return this.fighter.inReach();
  }

  prompt(): { key: string; text: string; detail?: string } {
    return { key: 'E', text: `Talk to ${this.label}`, detail: skillWaiting(this.runtime.sim) ? 'She has a new skill to teach you' : 'Spar · learn Qi skills · the way to the Mountain Dojo' };
  }

  open(): void {
    if (teachSkills(this.ctx, this.runtime.sim) === 0) this.ctx.audio.play('ui', 0.7, 1.1);
    this.runtime.pump();
    this.where = false;
    this.board.open(() => this.page(), () => this.fighter.feet);
  }

  private page(): BoardPage {
    const sim = this.runtime.sim, rules = BOUTS.senior;
    return {
      title: this.label,
      subtitle: `"${say(this.where ? 'town_where' : 'town_greet', 'town_dojo')}" ${levelText(sim)} — earned by sparring, clearing the cave and defending the village.`,
      rows: [
        {
          key: '1', id: 'spar', title: `Spar with ${this.label}`,
          detail: `Fill her Strain to break her guard. Parry the blade, reflect the bolts. Her crimson overhead cannot be blocked: step away from it. ${rules.touches} clean touches and the bout is hers. Nobody is hurt.`,
          pay: sparPay(sim), wanted: false, active: false,
          run: () => {
            this.board.close(true);
            this.startSpar();
          },
        },
        {
          key: '2', id: 'where', title: 'Where is the Mountain Dojo?', detail: 'Master Shen, the school, its Technique Stele and its workbench are up there.', pay: '', wanted: false, active: this.where,
          run: () => {
            this.where = true;
          },
        },
        ...skillRows(sim),
      ],
      footer: 'Press 1 to spar · 2 for the way · E to close',
    };
  }

  startSpar(): void {
    if (this.fighter.sparring) return;
    this.fighter.startSpar();
    this.ctx.hud.toast('SPAR · fill her Strain. Parry the blade, reflect the bolts, step out of the crimson overhead', '#ffd76a');
  }

  private ended(end: BoutEnd): void {
    const ctx = this.ctx, won = end === 'won';
    const xp = this.runtime.sim.playerSpar(won);
    this.runtime.pump();
    const r = this.school ? this.realm.wb.schoolSpar(this.school, { kind: 'senior', id: TOWN_SENIOR.id }, won, 0) : null;
    const gains = [xp > 0 ? `+${xp} XP` : '', r && r.ok && r.standing > 0 ? `+${r.standing} STANDING` : ''].filter(Boolean).join(' · ');
    if (won) {
      ctx.hud.toast(`BOUT WON${gains ? ` · ${gains}` : ''} — "${say(gains ? 'town_spar_won' : 'town_spar_won_again', 'town_dojo')}"`, '#9be7a8');
      ctx.audio.play('repairComplete', 0.8, 1.3);
    } else {
      const line = end === 'forfeit' ? 'town_forfeit' : gains ? 'town_spar_lost' : 'town_spar_lost_again';
      ctx.hud.toast(`BOUT LOST${gains ? ` · ${gains}` : ''} — "${say(line, 'town_dojo')}"`, '#ffb45a');
      ctx.audio.play('ui', 0.7, 0.7);
    }
  }

  update(dt: number): void {
    if (!this.fighter.present) return;
    this.board.update();
    this.fighter.update(dt);
  }

  reset(): void {
    this.board.close(true);
    this.fighter.reset();
  }
}
