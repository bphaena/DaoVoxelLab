/**
 * School — the Cloud-Crane Mountain Dojo, alive: Master Shen on his dais, the six disciples on
 * their anchors, the Technique Stele on the waterfall terrace.
 *
 * Everyone stands on `landmarks.mountainDojo.anchors` and exists while the player is within the
 * dojo's radius, as a wild site's garrison does. One bout at a time, fought in the Yin-Yang ring
 * (`landmarks.mountainDojo.ring`). The school's own state (membership, standing, rank, the
 * manuals read) is the realm sim's; everything here goes through `WorldBridge`.
 */
import { RUNES, isRuneId, MANUALS } from '../../sim/techniques';
import { SCHOOLS, manualsOffered } from '../../sim/world';
import type { GameContext, MountainDojoLandmark, VillageHudState } from '../../types';
import { DojoMaster } from '../DojoMaster';
import type { Cell } from '../Pathfinder';
import { nearestStandable } from '../Pathfinder';
import type { Realm } from '../realm/Realm';
import { rectDistance } from '../realm/Realm';
import { DojoBoard, type BoardPage, type BoardRow } from './DojoBoard';
import type { Arena } from './DojoFighter';
import { Disciples } from './Disciples';
import { say } from './lines';
import { SEAT, inRing, schoolAt } from './roster';
import { sparDummies, type SparDummy } from './SparDummy';
import { WorkbenchHost } from './WorkbenchHost';

/** Bodies appear within this many voxels of the compound, and go beyond the second. */
export const SCHOOL_IN = 120;
export const SCHOOL_OUT = 150;
/** How near the stele the player must stand to read it. */
const STELE_REACH = 3.2;

/** What the school's people share. */
export interface SchoolDeps {
  ctx: GameContext;
  realm: Realm;
  hud: VillageHudState;
  board: DojoBoard;
  /** The school's id in `SCHOOLS`. */
  school: string;
  lm: MountainDojoLandmark;
  ground(x: number, z: number): Cell;
  /** Let the town the player is in hear what its sim just did. */
  pump(): void;
  /** Somebody of the school is in a bout. */
  busy(): boolean;
  /** A bout raised the player to rank `rank`. */
  promoted(rank: number): void;
}

export class School {
  readonly master: DojoMaster;
  readonly disciples: Disciples;
  readonly board: DojoBoard;
  readonly bench: WorkbenchHost;
  /** The three dummies of the court (`dojo_dummy_0..2`); the centre one is the player's. */
  readonly dummies: SparDummy[];
  readonly id: string;
  present = false;
  private readonly lm: MountainDojoLandmark;
  private readonly rect: { x0: number; z0: number; x1: number; z1: number };
  private prompt: VillageHudState['prompt'] = null;

  constructor(private readonly ctx: GameContext, private readonly realm: Realm, private readonly hud: VillageHudState) {
    const dojo = ctx.voxel.realm.mountainDojo!;
    const lm = (this.lm = dojo.landmark);
    this.rect = dojo.rect;
    this.id = schoolAt(SEAT)!;
    this.board = new DojoBoard(ctx, hud);
    const arena: Arena = { center: lm.anchors.sparringCenter, holds: (x, z) => inRing(lm, x, z, 1.5), name: 'THE COURT' };
    const deps: SchoolDeps = {
      ctx, realm, hud, board: this.board, school: this.id, lm,
      ground: (x, z) => nearestStandable(ctx.world, Math.round(x), lm.anchors.sparringCenter.y, Math.round(z), 4) ?? lm.anchors.sparringCenter,
      pump: () => realm.town(realm.here)?.runtime.pump(),
      busy: () => this.sparring,
      promoted: (rank) => {
        const def = SCHOOLS[this.id];
        ctx.hud.toast(`RANK RAISED · ${def.ranks[rank].name.toUpperCase()} · a new manual is open at the Technique Stele`, '#ffd36b');
      },
    };
    this.bench = new WorkbenchHost(ctx, realm, lm);
    this.dummies = sparDummies(ctx, lm);
    this.master = new DojoMaster(deps, arena);
    this.disciples = new Disciples(deps, arena);
    this.present = true;
    this.setPresent(false);
  }

  /** The school exists in this realm: it has a seat and a row in `SCHOOLS`. */
  static seated(ctx: GameContext): boolean {
    return !!ctx.voxel.realm.mountainDojo && !!schoolAt(SEAT);
  }

  get sparring(): boolean {
    return this.master.fighter.sparring || this.disciples.sparring;
  }

  get panelOpen(): boolean {
    return this.board.isOpen;
  }

  /** Counter Clashes count for whoever's bout is on (at most `counter.max` are paid, the sim caps it). */
  counted(): void {
    if (this.master.fighter.sparring) this.master.counters++;
    else if (this.disciples.sparring) this.disciples.counters++;
  }

  private setPresent(on: boolean): void {
    if (on === this.present) return;
    this.present = on;
    if (!on) this.board.close(true);
    this.master.fighter.setPresent(on);
    this.disciples.setPresent(on);
    for (const d of this.dummies) d.setPresent(on);
  }

  /** A new realm, or a loaded one: nobody is mid-bout, everybody is at their post. */
  reset(): void {
    this.board.close(true);
    this.bench.reset();
    for (const d of this.dummies) d.reset();
    this.master.fighter.reset();
    this.disciples.reset();
  }

  // ------------------------------------------------------------------ the stele

  private steleInReach(): boolean {
    const s = this.lm.anchors.steleSpot, p = this.ctx.player.state.position;
    return Math.hypot(p.x - (s.x + 0.5), p.z - (s.z + 0.5)) < STELE_REACH && Math.abs(p.y - s.y) < 3;
  }

  openStele(): void {
    const s = this.lm.anchors.steleSpot;
    this.ctx.audio.play('ui', 0.7, 1.1);
    this.board.open(() => this.stelePage(), () => ({ x: s.x + 0.5, z: s.z + 0.5 }));
  }

  private stelePage(): BoardPage {
    const { realm, id } = this, def = SCHOOLS[id];
    const schools = realm.world.state.player.schools, m = schools[id];
    const rows: BoardRow[] = [];
    const runes = (manual: string): string => (MANUALS[manual]?.runes ?? []).map((r) => (isRuneId(r) ? RUNES[r].name : r)).join(', ');
    if (m) {
      const offered = manualsOffered(schools, id);
      offered.forEach((o, i) => {
        rows.push({
          key: String(i + 1), id: o.id, title: o.name, detail: `Teaches the runes ${runes(o.id)}.`, pay: o.rank,
          wanted: false, active: o.read, tag: o.read ? 'READ' : 'UNREAD', tone: o.read ? 'dim' : 'good',
          run: o.read ? undefined : () => this.read(o.id),
        });
      });
      // What the ranks above hold, so the next one is something to work for.
      for (let r = m.rank + 1; r < def.ranks.length; r++) {
        const rank = def.ranks[r], book = MANUALS[rank.manual];
        if (!book) continue;
        rows.push({
          key: '·', id: book.id, title: book.name, detail: `Teaches the runes ${runes(book.id)}.`, pay: rank.name,
          wanted: false, active: false, tag: `${rank.name.toUpperCase()} · ${rank.standing} STANDING`, tone: 'dim',
        });
      }
    }
    const unread = rows.some((r) => r.run);
    return {
      title: 'Technique Stele',
      subtitle: m
        ? `${say(unread ? 'terrace_stele_member' : 'terrace_stele_done', 'dojo_terrace')} ${def.ranks[m.rank].name} · ${m.standing} standing.`
        : say('terrace_stele_stranger', 'dojo_terrace'),
      rows,
      footer: unread ? 'Press a number to read a manual · E to close' : 'E to close',
    };
  }

  private read(manual: string): void {
    const ctx = this.ctx, r = this.realm.wb.readManual(this.id, manual);
    if (!r.ok) {
      ctx.hud.toast(r.reason, '#ffb45a');
      ctx.audio.play('ui', 0.5, 0.7);
      return;
    }
    const n = r.runes.length;
    ctx.hud.toast(`MANUAL READ · ${(MANUALS[manual]?.name ?? manual).toUpperCase()} · ${n} RUNE${n === 1 ? '' : 'S'} LEARNED`, '#6ff2e0');
    ctx.audio.play('repairComplete', 0.8, 1.2);
  }

  // ------------------------------------------------------------------ frame

  /** Bodies in the world. */
  update(dt: number): void {
    const p = this.ctx.player.state.position, lens = this.ctx.voxel.viewPosition;
    const d = Math.min(rectDistance(this.rect, p.x, p.z), rectDistance(this.rect, lens.x, lens.z));
    if (!this.present && d <= SCHOOL_IN) this.setPresent(true);
    else if (this.present && d > SCHOOL_OUT) this.setPresent(false);
    this.bench.update(dt);
    if (!this.present) return;
    this.board.update();
    this.master.fighter.update(dt);
    this.disciples.update(dt);
    for (const d of this.dummies) d.update(dt);
  }

  /** The prompt pass: call after the town's own, so a nearer job or counter speaks first. */
  interact(): void {
    const { hud, ctx } = this;
    if (this.prompt && hud.prompt === this.prompt) hud.prompt = null;
    this.prompt = null;
    if (!this.present || hud.board.open || hud.prompt || ctx.game.mousePanel || ctx.player.state.flying || this.sparring) return;
    const E = ctx.input.pressed('KeyE');
    if (this.master.fighter.inReach()) {
      hud.prompt = this.prompt = this.master.prompt();
      if (E) this.master.open();
      return;
    }
    const m = this.disciples.near();
    if (m) {
      hud.prompt = this.prompt = this.disciples.prompt(m);
      if (E) this.disciples.open(m);
      return;
    }
    if (this.bench.inReach()) {
      hud.prompt = this.prompt = this.bench.prompt();
      if (E) this.bench.setOpen(true);
      return;
    }
    const dummy = this.dummies.find((d) => d.inReach());
    if (dummy) {
      hud.prompt = this.prompt = dummy.prompt();
      if (E) dummy.cycle();
      return;
    }
    if (this.steleInReach()) {
      const member = !!this.realm.world.state.player.schools[this.id];
      hud.prompt = this.prompt = { key: 'E', text: 'Read the Technique Stele', detail: member ? 'The manuals your rank opens' : 'Cut for disciples of the school' };
      if (E) this.openStele();
    }
  }
}
