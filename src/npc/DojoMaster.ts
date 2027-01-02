/**
 * Master Shen — master of the Cloud-Crane Martial School.
 *
 * He sits the dais of the Technique Hall at the Mountain Dojo (`anchors.masterSpot`), facing the
 * hall's front doors. [E] opens his lesson board:
 *   1  Spar — the bout he has always given, fought in the Yin-Yang ring: he walks out to it and
 *      the count starts when the player stands on the court. His staff thrusts are telegraphed
 *      and parryable, his qi bolts can be reflected, he leaps to wherever you stand, blocks a
 *      swing from the front and brings down the crimson overhead no shield stops. Four touches
 *      and the bout is his; fill his Strain and it is yours. Nobody is hurt.
 *   Skills — he teaches each Qi skill the moment the player's Combat Level allows it.
 *   The stele — for a disciple, what the next rank asks; for anyone else, where to join.
 *
 * The body and the bout are `dojo/DojoFighter`; this is what he says and what his bout is worth.
 */
import { SCHOOLS, manualsOffered } from '../sim/world';
import type { BoardPage, BoardRow } from './dojo/DojoBoard';
import { DojoFighter, type Arena, type BoutEnd } from './dojo/DojoFighter';
import { levelText, skillRows, skillWaiting, sparPay, teachSkills } from './dojo/lessons';
import { say } from './dojo/lines';
import { BOUTS } from './dojo/roster';
import type { SchoolDeps } from './dojo/School';
import { DOJO_MASTER } from './wardrobe';

export class DojoMaster {
  readonly fighter: DojoFighter;
  /** Counter Clashes the player landed in the bout that is on. */
  counters = 0;

  constructor(private readonly deps: SchoolDeps, arena: Arena) {
    const { ctx, realm, lm } = deps;
    this.fighter = new DojoFighter(ctx, realm.paths, {
      id: 99, name: SCHOOLS[deps.school].master, title: 'Master of the School', outfit: DOJO_MASTER,
      post: lm.anchors.masterSpot, idle: 'stand', rules: BOUTS.master,
    }, arena, deps.ground);
    this.fighter.onEnd = (end) => this.ended(end);
  }

  get name(): string {
    return this.fighter.label;
  }

  prompt(): { key: string; text: string; detail?: string } {
    return { key: 'E', text: `Talk to ${this.name}`, detail: skillWaiting(this.deps.realm.hereSim) ? 'He has a new skill to teach you' : 'Spar · learn Qi skills' };
  }

  /** [E]: he teaches what is due, then the board. */
  open(): void {
    const { ctx, realm, board } = this.deps;
    if (teachSkills(ctx, realm.hereSim) === 0) ctx.audio.play('ui', 0.7, 1.1);
    this.deps.pump();
    board.open(() => this.page(), () => this.fighter.feet);
  }

  private page(): BoardPage {
    const { realm, school, board } = this.deps;
    const sim = realm.hereSim, def = SCHOOLS[school], m = realm.world.state.player.schools[school];
    const rows: BoardRow[] = [{
      key: '1', id: 'spar', title: `Spar with ${this.name}`,
      detail: 'Fought in the Yin-Yang ring: he walks out with you. Fill his Strain to break his guard. Parry the staff, reflect the bolts. His crimson overhead cannot be blocked: step away from it. Four clean touches and the bout is his. Nobody is hurt.',
      pay: m ? `${sparPay(sim)} · +${def.spar.master} standing for a win, once a day` : sparPay(sim),
      wanted: false, active: false,
      run: () => {
        board.close(true);
        this.startSpar();
      },
    }, ...skillRows(sim)];
    if (m) {
      const next = def.ranks[m.rank + 1];
      const unread = manualsOffered(realm.world.state.player.schools, school).filter((o) => !o.read).length;
      rows.push({
        key: '·', id: 'stele', title: 'Read the stele',
        detail: `You are ${article(def.ranks[m.rank].name)} with ${m.standing} standing. The Technique Stele on the waterfall terrace, out of the south door, holds the manuals your rank opens${unread ? `: ${unread} unread` : ''}. Standing comes from bouts won here, Counter Clashes landed in them and beast packs cleared off the trail.`,
        pay: next ? `${next.name} at ${next.standing} standing` : 'The highest rank',
        wanted: false, active: false, tag: def.ranks[m.rank].name.toUpperCase(),
      });
    } else {
      rows.push({
        key: '·', id: 'join', title: `Join the ${def.name}`,
        detail: 'The senior disciple at the gate gives the entry bout: first to one touch, in the ring. Disciples read the Technique Stele and set their own techniques at the workbench.',
        pay: '', wanted: false, active: false, tag: 'AT THE GATE', tone: 'dim',
      });
    }
    return {
      title: this.name,
      subtitle: `"${say(m ? 'hall_master_greet' : 'hall_master_stranger', 'dojo_hall')}" ${levelText(sim)} — earned by sparring, clearing the cave and defending the village.`,
      rows,
      footer: 'Press 1 to spar · E to close',
    };
  }

  startSpar(): void {
    if (this.deps.busy()) return;
    this.counters = 0;
    this.fighter.startSpar();
    this.deps.ctx.hud.toast('SPAR · to the Yin-Yang ring. Fill his Strain: parry the staff, reflect the bolts, step out of the crimson overhead', '#ffd76a');
  }

  private ended(end: BoutEnd): void {
    const { ctx, realm, school } = this.deps;
    const won = end === 'won';
    const xp = realm.hereSim.playerSpar(won);
    this.deps.pump();
    const r = realm.wb.schoolSpar(school, { kind: 'master', id: 'master' }, won, this.counters);
    const gains = [xp > 0 ? `+${xp} XP` : '', r.ok && r.standing > 0 ? `+${r.standing} STANDING` : ''].filter(Boolean).join(' · ');
    const fresh = xp > 0 || (r.ok && r.standing > 0);
    if (won) {
      ctx.hud.toast(`BOUT WON${gains ? ` · ${gains}` : ''} — "${say(fresh ? 'court_master_won' : 'court_master_won_again', 'dojo_court')}"`, '#9be7a8');
      ctx.audio.play('repairComplete', 0.8, 1.3);
    } else {
      const line = end === 'forfeit' ? 'court_forfeit' : fresh ? 'court_master_lost' : 'court_master_lost_again';
      ctx.hud.toast(`BOUT LOST${gains ? ` · ${gains}` : ''} — "${say(line, 'dojo_court')}"`, '#ffb45a');
      ctx.audio.play('ui', 0.7, 0.7);
    }
    if (r.ok && r.promoted) this.deps.promoted(r.rank);
  }
}

const article = (name: string): string => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
