/**
 * Hud — owns every HUD widget and the Feel Tuner. Implements IHud.
 *
 * Layers (all under ctx.uiRoot, pointer-events: none unless noted):
 *   .dv-root
 *     screen fx (vignettes, speed streaks)      full-screen, unscaled
 *     damage numbers                            projected world -> screen, unscaled
 *     .dv-hud                                   the in-game HUD, laid out for 720p and zoomed
 *     click-to-play overlay                     pointer-events: auto
 *     Feel Tuner drawer                         pointer-events: auto
 */
import type { Vector3 } from 'three';
import type { GameContext, IHud } from '../types';
import { el } from './dom';
import { injectStyles } from './styles';
import { Crosshair } from './Crosshair';
import { StaminaPips } from './StaminaPips';
import { Vitals } from './Vitals';
import { Hotbar } from './Hotbar';
import { ControlsHint, RepairPlate, Speedometer } from './Readouts';
import { Toasts } from './Toasts';
import { DamageNumbers } from './DamageNumbers';
import { ScreenFx } from './ScreenFx';
import { Overlay } from './Overlay';
import { Tuner } from './Tuner';
import { Bubbles, DeskPanel, LawPlateView, TalkPanel } from './Society';
import { JobBoard, JobTracker, Ledger, PerfPlate, PromptPlate, VillagePlate } from './Village';

export class Hud implements IHud {
  private readonly root: HTMLElement;
  private readonly fx: ScreenFx;
  private readonly numbers: DamageNumbers;
  private readonly crosshair: Crosshair;
  private readonly pips: StaminaPips;
  private readonly vitals: Vitals;
  private readonly hotbar: Hotbar;
  private readonly speed: Speedometer;
  private readonly repair: RepairPlate;
  private readonly hint: ControlsHint;
  private readonly toasts: Toasts;
  private readonly overlay: Overlay;
  private readonly vilPlate: VillagePlate;
  private readonly vilPrompt: PromptPlate;
  private readonly vilJob: JobTracker;
  private readonly vilBoard: JobBoard;
  private readonly vilLedger: Ledger;
  private readonly perf: PerfPlate;
  private readonly bubbles: Bubbles;
  private readonly law: LawPlateView;
  private readonly talk: TalkPanel;
  private readonly desk: DeskPanel;
  /** Public extra: the Feel Tuner (e.g. `ctx.hud.tuner.open`). */
  readonly tuner: Tuner;
  private errorLogged = false;

  constructor(private readonly ctx: GameContext) {
    injectStyles();
    const root = (this.root = el('div', 'dv-root', ctx.uiRoot));

    this.fx = new ScreenFx(root, ctx);
    this.numbers = new DamageNumbers(root, ctx);
    this.bubbles = new Bubbles(root, ctx);

    const hud = el('div', 'dv-hud', root);
    this.crosshair = new Crosshair(hud);
    this.pips = new StaminaPips(hud, ctx);
    this.vitals = new Vitals(hud);
    this.hotbar = new Hotbar(hud);
    this.speed = new Speedometer(hud);
    const top = el('div', 'dv-top', hud);
    this.repair = new RepairPlate(top);
    this.toasts = new Toasts(top);
    this.hint = new ControlsHint(hud);
    this.vilPlate = new VillagePlate(hud);
    this.vilJob = new JobTracker(hud);
    this.vilPrompt = new PromptPlate(hud);
    this.perf = new PerfPlate(hud);
    this.vilLedger = new Ledger(hud);
    this.vilBoard = new JobBoard(hud);
    this.law = new LawPlateView(hud);
    this.talk = new TalkPanel(hud);
    this.desk = new DeskPanel(hud);

    this.overlay = new Overlay(root, ctx);
    this.tuner = new Tuner(root, ctx, (open) => root.classList.toggle('is-tuner', open));

    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    this.onResize();

    // Honour a tuner flag set before the HUD existed.
    if (ctx.game.tunerOpen) this.tuner.setOpen(true);
    this.overlay.update();
  }

  /** HUD is authored for 1280x720; scale it (damped) with the viewport so it holds up at 1080p+. */
  private onResize(): void {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const raw = Math.min(w / 1280, h / 720);
    const k = Math.round(Math.max(0.8, Math.min(1.8, 1 + (raw - 1) * 0.8)) * 20) / 20;
    this.root.style.setProperty('--dv-k', String(k));
    this.numbers.setViewport(w, h, k);
    this.bubbles.setViewport(w, h, k);
  }

  update(dt: number): void {
    // A HUD exception must never kill the game loop.
    try {
      const ctx = this.ctx;
      const game = ctx.game;
      const state = ctx.player.state;
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;

      this.crosshair.update(step, game, state);
      this.pips.update(step, state);
      this.vitals.update(state);
      this.hotbar.update(game, this.ctx.tuning.unlockAllSkills >= 0.5);
      this.speed.update(step, state);
      this.repair.update(game);
      this.hint.update(step, game);
      this.fx.update(state, this.vitals.isLow);
      this.numbers.update(step);
      this.overlay.update();
      this.tuner.update(step);
      const vil = ctx.village?.hud;
      if (vil) {
        this.root.classList.toggle('is-ledger', vil.ledgerOpen);
        this.vilPlate.update(vil);
        this.vilJob.update(vil);
        this.vilPrompt.update(vil);
        this.vilBoard.update(vil);
        const soc = ctx.village?.society ?? null;
        this.vilLedger.update(vil, soc);
        if (soc) {
          this.root.classList.toggle('is-mouse', soc.mouse);
          this.bubbles.update(game.screenshotMode && !soc.bubbles.length ? [] : soc.bubbles);
          this.law.update(soc, vil.ledgerOpen || soc.mouse || vil.board.open);
          this.talk.update(soc);
          this.desk.update(soc);
        }
        this.perf.update(step, vil.perf, game.perfMode);
      }
    } catch (err) {
      if (!this.errorLogged) {
        this.errorLogged = true;
        console.error('[hud] update failed', err);
      }
    }
  }

  setTunerOpen(open: boolean): void {
    try {
      this.tuner.setOpen(open);
    } catch (err) {
      this.ctx.game.tunerOpen = !!open;
      console.error('[hud] setTunerOpen failed', err);
    }
  }

  spawnDamageNumber(position: Vector3, amount: number, opts?: { crit?: boolean; color?: string }): void {
    try {
      this.numbers.spawn(position, amount, opts);
    } catch {
      /* cosmetic */
    }
  }

  toast(text: string, color?: string): void {
    try {
      this.toasts.show(text, color);
    } catch {
      /* cosmetic */
    }
  }
}
