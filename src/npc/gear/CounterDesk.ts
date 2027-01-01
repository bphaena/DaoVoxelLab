/**
 * The host of the counters: the `E` prompt in front of the Inn, the Forge and the Market stalls,
 * and the Trade panel it opens.
 *
 * The vendor table is the sim's (`world.vendors()`): where a counter stands, what it trades and
 * when it is open all come from there. This only decides whether the player is standing at one,
 * words the prompt for the venue and the town, and passes the panel's clicks to the model.
 */
import type { GameContext, VillageHudState } from '../../types';
import type { CounterKindId, CounterTabId, GearCmd } from '../../gearTypes';
import { vendorOpen, type Vendor } from '../../sim/world';
import type { MousePanels } from '../../ui/mousePanels';
import type { Realm } from '../realm/Realm';
import { counterPrompt, shutPrompt } from './counterLines';
import { CounterModel, type CounterOutcome } from './counterModel';

/** How near a counter's standing point the player must be for its prompt. */
export const COUNTER_REACH: Readonly<Record<CounterKindId, number>> = { inn: 3.5, forge: 4.5, market: 4.5 };
/** Walking this much further than the reach shuts the panel. */
const LEAVE_EXTRA = 2.5;
/** A villager this close, and closer than the counter, keeps `E` for talking. */
const TALK_YIELD = 2;

/** What the desk reads of the town view that asks it for a prompt. */
export interface CounterSite {
  readonly id: number;
  readonly runtime: {
    readonly actors: readonly { body: { position: { x: number; y: number; z: number } } }[];
    pump(): void;
    readonly manifest: { places: Partial<Record<string, { arrive: { x: number; y: number; z: number } }>> };
  };
}

export const isCounterCmd = (cmd: GearCmd): boolean =>
  cmd.type === 'leave' || cmd.type === 'tab' || cmd.type === 'buy' || cmd.type === 'sell' || cmd.type === 'meal' || cmd.type === 'spoils' || cmd.type === 'unlock';

export class CounterDesk {
  readonly model: CounterModel;
  private site: CounterSite | null = null;
  private frames = 0;
  private openedAt = 0;
  private world: Realm['world'];

  constructor(private readonly ctx: GameContext, private readonly realm: Realm, private readonly panels: MousePanels) {
    this.world = realm.world;
    this.model = new CounterModel(realm.world);
    // A blow shuts the counter: the world does not wait while you haggle.
    ctx.events.on('playerDamaged', () => this.close());
    ctx.events.on('playerRespawn', () => this.close());
  }

  get open(): boolean {
    return this.model.hud.open;
  }

  /** The counter of this town the player is standing at, if any. */
  near(site: CounterSite): Vendor | null {
    const p = this.ctx.player.state.position;
    let best: Vendor | null = null, bestD = Infinity;
    for (const v of this.realm.world.vendors()) {
      if (v.settlement !== site.id) continue;
      const d = Math.hypot(v.at.x + 0.5 - p.x, v.at.z + 0.5 - p.z);
      if (d > COUNTER_REACH[v.kind] || d >= bestD) continue;
      // The Inn and the Forge are buildings with a doorstep: be on it, not on the roof.
      const step = site.runtime.manifest.places[v.kind]?.arrive;
      if (step && Math.abs(p.y - step.y) > 4) continue;
      best = v;
      bestD = d;
    }
    return best;
  }

  private dist(v: Vendor): number {
    const p = this.ctx.player.state.position;
    return Math.hypot(v.at.x + 0.5 - p.x, v.at.z + 0.5 - p.z);
  }

  /** Somebody stands right by the player, nearer than the counter: `E` is theirs (Talk). */
  private talkerNearer(site: CounterSite, counterDist: number): boolean {
    const p = this.ctx.player.state.position;
    const reach = Math.min(TALK_YIELD, counterDist);
    for (const a of site.runtime.actors) {
      const b = a.body.position;
      if (Math.abs(b.y - p.y) <= 2.5 && Math.hypot(b.x - p.x, b.z - p.z) < reach) return true;
    }
    return false;
  }

  /**
   * The prompt pass of the town the player is in (after the job and dojo prompts, before Talk).
   * A prompt the forge desk already put up keeps its own key: it moves into the detail line.
   */
  prompt(site: CounterSite, hud: VillageHudState): void {
    const { ctx, realm } = this;
    if (this.open || this.panels.any || hud.board.open || ctx.player.state.flying || site.id !== realm.here) return;
    const prior = hud.prompt;
    if (prior && prior.key === 'E') return;
    const v = this.near(site);
    if (!v || this.talkerNearer(site, this.dist(v))) return;
    const town = realm.world.state.settlements[v.settlement]?.name ?? '';
    if (!vendorOpen(v, realm.world.state.minute)) {
      if (!prior) hud.prompt = shutPrompt(town, v.name);
      return;
    }
    const own = counterPrompt(town, v.kind, v.name);
    hud.prompt = prior && prior.key !== '·' ? { ...own, detail: `[${prior.key}] ${prior.text}` } : own;
    if (ctx.input.pressed('KeyE')) this.openAt(v, site);
  }

  openAt(v: Vendor, site: CounterSite, tab: CounterTabId = 'counter'): void {
    if (this.open) return;
    this.site = site;
    this.model.hurt = this.hurt();
    this.model.openAt(v, tab);
    this.openedAt = this.frames;
    this.panels.set('counter', true);
    this.ctx.audio.play('ui', 0.6, 1.2);
  }

  close(): void {
    if (!this.open) return;
    this.model.close();
    this.site = null;
    this.panels.set('counter', false);
    this.ctx.audio.play('ui', 0.6, 0.9);
  }

  private hurt(): boolean {
    const s = this.ctx.player.state;
    return s.hp < s.maxHp;
  }

  dispatch(cmd: GearCmd): CounterOutcome {
    const { ctx } = this;
    if (cmd.type === 'leave') {
      this.close();
      return { ok: true, text: '', heal: 0 };
    }
    this.model.hurt = this.hurt();
    const out = this.model.dispatch(cmd);
    // The town's own events (stock moved, coin moved) reach the society and the HUD now.
    this.site?.runtime.pump();
    if (out.heal > 0) {
      ctx.player.heal(out.heal);
      this.model.hurt = this.hurt();
      this.model.refresh(true);
    }
    if (!out.ok && out.text) {
      ctx.hud?.toast(out.text, '#ff9d88');
      ctx.audio.play('ui', 0.5, 0.7);
    } else if (out.ok && out.text) {
      ctx.hud?.toast(out.text, out.heal > 0 ? '#9be7a8' : '#ffd36b');
      ctx.audio.play(out.heal > 0 ? 'repairPop' : 'repairComplete', 0.6, 1.25);
    } else if (cmd.type === 'tab') ctx.audio.play('slot', 0.5, 1.1);
    return out;
  }

  /** Keys and the walk-away check while the panel is open. */
  update(): void {
    this.frames++;
    const { ctx, realm, model } = this;
    if (realm.world !== this.world) {
      this.world = realm.world;
      model.rebind(this.world);
      this.site = null;
      this.panels.set('counter', false);
    }
    if (!this.open) {
      // The model shut itself (the player left the town): the arbiter follows.
      if (this.panels.isOpen('counter')) this.panels.set('counter', false);
      return;
    }
    const v = model.vendor;
    if (!v || v.settlement !== realm.here || this.dist(v) > COUNTER_REACH[v.kind] + LEAVE_EXTRA) {
      this.close();
      return;
    }
    if (this.frames - this.openedAt >= 2 && (ctx.input.rawPressed('Escape') || ctx.input.rawPressed('KeyE'))) {
      this.close();
      return;
    }
    model.hurt = this.hurt();
    model.refresh();
  }
}
