/**
 * The host of the player's gear: the `I` key and the Inventory panel, the sim loadout pushed into
 * combat, and the worn looks on the avatar.
 *
 * The realm sim's `LoadoutState` is the single source of truth. Whenever its weapons or the hand
 * change they are pushed to `ctx.combat.setLoadout`; the `1` key's weapon change comes back through
 * `combat.onHandChange` and is walked on the sim's own `cycleHand`, so the two always agree.
 */
import type { GameContext } from '../../types';
import type { GearCmd, GearHud } from '../../gearTypes';
import type { LoadoutState } from '../../sim/world';
import { mousePanelsOf, type MousePanels } from '../../ui/mousePanels';
import type { Realm } from '../realm/Realm';
import { CounterDesk, isCounterCmd } from './CounterDesk';
import { GearModel, type GearOutcome } from './gearModel';
import { PlayerWardrobe } from './PlayerWardrobe';

/** What of a loadout combat is told: the three slots and the hand. */
export const combatKey = (L: LoadoutState): string => `${L.primary}|${L.secondary}|${L.launcher}|${L.hand}`;

export class GearHost {
  readonly model: GearModel;
  readonly hud: GearHud;
  readonly panels: MousePanels;
  /** The Inn, Forge and Market counters: their prompt and the Trade panel. */
  readonly counter: CounterDesk;
  private wardrobe: PlayerWardrobe | null = null;
  private world: Realm['world'];
  private pushed = '';
  private looks = '';
  private hooked = false;

  constructor(private readonly ctx: GameContext, private readonly realm: Realm) {
    this.world = realm.world;
    this.model = new GearModel(this.world);
    this.panels = mousePanelsOf(ctx);
    this.counter = new CounterDesk(ctx, realm, this.panels);
    this.hud = { inventory: this.model.hud, counter: this.counter.model.hud, dispatch: (cmd) => this.dispatch(cmd) };
    // A blow closes the bag: the world does not wait while it is open.
    ctx.events.on('playerDamaged', () => this.setOpen(false));
    ctx.events.on('playerRespawn', () => this.setOpen(false));
  }

  get open(): boolean {
    return this.model.hud.open;
  }

  setOpen(on: boolean): void {
    if (this.model.hud.open === on) return;
    this.model.setOpen(on);
    this.panels.set('inventory', on);
    this.ctx.audio.play('ui', 0.6, on ? 1.2 : 0.9);
  }

  dispatch(cmd: GearCmd): GearOutcome {
    if (isCounterCmd(cmd)) {
      const out = this.counter.dispatch(cmd);
      this.model.refresh(true);
      this.sync();
      return out;
    }
    if (cmd.type === 'open' || cmd.type === 'close') {
      this.setOpen(cmd.type === 'open');
      return { ok: true, text: '' };
    }
    if (cmd.type === 'exportSave' || cmd.type === 'importSave') return this.saveFile(cmd.type === 'exportSave');
    const out = this.model.dispatch(cmd);
    if (!out.ok && out.text) {
      this.ctx.hud?.toast(out.text, '#ff9d88');
      this.ctx.audio.play('ui', 0.5, 0.7);
    } else if (cmd.type !== 'select') this.ctx.audio.play('slot', 0.5, 1.1);
    this.sync();
    return out;
  }

  /** The Inventory's two save buttons. Both answer with a toast; a refusal says why and changes nothing. */
  private saveFile(write: boolean): GearOutcome {
    const save = this.ctx.village?.save;
    if (!save) return { ok: false, text: '' };
    const say = (r: { ok: boolean; reason: string }): void => {
      if (r.reason) this.ctx.hud?.toast(r.reason, r.ok ? '#9be8c4' : '#ff9d88');
      this.ctx.audio.play('ui', 0.6, r.ok ? 1.2 : 0.7);
      this.sync(); // a loaded file is another sim: rebind before redrawing
      this.model.refresh(true);
    };
    if (write) {
      const r = save.exportFile();
      say(r);
      return { ok: r.ok, text: r.reason };
    }
    const blocked = save.blocked();
    if (blocked) {
      say({ ok: false, reason: blocked });
      return { ok: false, text: blocked };
    }
    void save.importFile().then(say);
    return { ok: true, text: '' };
  }

  /** Push the sim's loadout to combat and the looks to the avatar, if they changed. */
  sync(): void {
    const ctx = this.ctx;
    if (this.realm.world !== this.world) {
      // A new realm: a new sim, a new starting kit.
      this.world = this.realm.world;
      this.model.rebind(this.world);
      this.pushed = '';
      this.looks = '';
    }
    const L = this.world.state.player.loadout;
    if (!this.hooked && ctx.combat) {
      this.hooked = true;
      ctx.combat.onHandChange = (hand) => {
        // The `1` key changed the weapon in combat: walk the sim's hand to the same place.
        const own = this.world.state.player.loadout;
        for (let i = 0; i < 3 && own.hand !== hand; i++) this.world.cycleHand();
        this.sync();
      };
    }
    const key = combatKey(L);
    if (key !== this.pushed && ctx.combat) {
      this.pushed = key;
      ctx.combat.setLoadout({ primary: L.primary, secondary: L.secondary, launcher: L.launcher, hand: L.hand });
    }
    const looks = `${L.looks.head}|${L.looks.back}|${L.looks.outfit}`;
    if (looks !== this.looks) {
      this.looks = looks;
      const seam = ctx.player.wardrobe;
      if (seam && !this.wardrobe) this.wardrobe = new PlayerWardrobe(seam);
      this.wardrobe?.apply(L.looks);
    }
  }

  /** Keys, the sync, the model. `busy` = another panel has the keyboard (board, talk, desk). */
  update(dt: number, busy: boolean): void {
    const { ctx } = this, input = ctx.input;
    if (this.open) {
      if (input.rawPressed('KeyI') || input.rawPressed('Escape')) this.setOpen(false);
    } else if (!busy && !this.counter.open && !ctx.game.tunerOpen && input.pressed('KeyI')) this.setOpen(true);
    this.counter.update();
    this.sync();
    if (this.open || this.counter.open) this.model.refresh();
    const v = ctx.player.state.velocity;
    this.wardrobe?.update(dt, ctx.game.time, Math.hypot(v.x, v.z));
  }
}
