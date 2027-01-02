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
import { LockReticle } from './LockReticle';
import { CounterReadout } from './CounterReadout';
import { Hotbar } from './Hotbar';
import { ControlsHint, RepairPlate, Speedometer } from './Readouts';
import { Toasts } from './Toasts';
import { DamageNumbers } from './DamageNumbers';
import { ScreenFx } from './ScreenFx';
import { Overlay } from './Overlay';
import { Tuner } from './Tuner';
import { Bubbles, DeskPanel, LawPlateView, TalkPanel } from './Society';
import { InventoryPanel } from './Inventory';
import { WorkbenchPanel } from './Workbench';
import { TradePanel } from './Trade';
import { ContractTracker, JobBoard, JobTracker, Ledger, PerfPlate, PromptPlate, VillagePlate } from './Village';
import { BuildingLabels } from './BuildingLabels';
import { AlarmPointer, Compass } from './Compass';
import { placeLabels, regionLabels } from './labelSources';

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
  private readonly vilContracts: ContractTracker;
  private readonly vilBoard: JobBoard;
  private readonly vilLedger: Ledger;
  private readonly perf: PerfPlate;
  private readonly bubbles: Bubbles;
  private readonly lock: LockReticle;
  private readonly counter: CounterReadout;
  private readonly law: LawPlateView;
  private readonly talk: TalkPanel;
  private readonly desk: DeskPanel;
  private readonly inventory: InventoryPanel;
  private readonly workbench: WorkbenchPanel;
  private readonly trade: TradePanel;
  private readonly compass: Compass;
  private readonly pointer: AlarmPointer;
  /** Public extra: the floating building names (B toggles them; `setLabels` takes any list). */
  readonly labels: BuildingLabels;
  /** The two top plates the labels keep clear of, and the countdown to the next look at where they are. */
  private readonly plates: HTMLElement[] = [];
  private platesIn = 0;
  /** Public extra: the Feel Tuner (e.g. `ctx.hud.tuner.open`). */
  readonly tuner: Tuner;
  private errorLogged = false;

  constructor(private readonly ctx: GameContext) {
    injectStyles();
    const root = (this.root = el('div', 'dv-root', ctx.uiRoot));

    this.fx = new ScreenFx(root, ctx);
    this.numbers = new DamageNumbers(root, ctx);
    this.bubbles = new Bubbles(root, ctx);
    this.lock = new LockReticle(root, ctx);
    this.counter = new CounterReadout(root, ctx);
    this.pointer = new AlarmPointer(root, ctx);
    // Names over the buildings, from the region's own data (a second town is more list entries).
    this.labels = new BuildingLabels(ctx);
    // Every town's buildings: the home town's places, then each other town's, then the buildings
    // that are no sim place (caravan yards, market, bank, bathhouse).
    const boxes = ctx.voxel.prefabs.prefabs;
    const home = ctx.voxel.manifest.id;
    this.labels.setLabels([
      ...regionLabels(ctx.voxel.manifest, boxes).map((l) => ({ ...l, town: home })),
      ...ctx.voxel.realm.settlements.flatMap((s) => [
        ...(s.id === home ? [] : placeLabels(s.layout.places, boxes)),
        ...placeLabels(s.sites.map((b) => ({ id: b.name, name: b.name, rect: b.rect })), boxes),
      ].map((l) => ({ ...l, town: s.id }))),
    ]);
    // A town's names show only in that town: each label carries its settlement, and these are their bounds.
    const towns: ({ x0: number; z0: number; x1: number; z1: number } | null)[] = [];
    for (const s of ctx.voxel.realm.settlements) {
      while (towns.length <= s.id) towns.push(null);
      towns[s.id] = s.layout.bounds ?? null;
    }
    this.labels.setTowns(towns);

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
    this.compass = new Compass(hud, ctx);
    this.vilPlate = new VillagePlate(hud);
    this.vilJob = new JobTracker(hud);
    this.vilContracts = new ContractTracker(hud, hud.querySelector<HTMLElement>('.dv-job')!);
    this.vilPrompt = new PromptPlate(hud);
    this.perf = new PerfPlate(hud);
    this.vilLedger = new Ledger(hud);
    this.vilBoard = new JobBoard(hud);
    this.law = new LawPlateView(hud);
    this.talk = new TalkPanel(hud);
    this.desk = new DeskPanel(hud);
    this.inventory = new InventoryPanel(hud);
    this.workbench = new WorkbenchPanel(hud);
    this.trade = new TradePanel(hud);

    this.overlay = new Overlay(root, ctx);
    this.tuner = new Tuner(root, ctx, (open) => root.classList.toggle('is-tuner', open));

    for (const sel of ['.dv-vil', '.dv-hint', '.dv-contracts']) {
      const plate = hud.querySelector<HTMLElement>(sel);
      if (plate) this.plates.push(plate);
    }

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
    this.lock.setViewport(w, h, k);
    this.pointer.setViewport(w, h, k);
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
      this.lock.update();
      this.counter.update(step);
      this.overlay.update();
      this.tuner.update(step);
      const vil = ctx.village?.hud;
      if (vil) {
        this.root.classList.toggle('is-ledger', vil.ledgerOpen);
        this.vilPlate.update(vil);
        this.vilJob.update(vil);
        this.vilContracts.update(vil);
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
        const gear = ctx.village?.gear;
        if (gear) {
          this.root.classList.toggle('is-gear', gear.inventory.open || gear.counter.open);
          this.inventory.update(gear);
          this.trade.update(gear);
        }
        const bench = ctx.village?.workbench;
        this.root.classList.toggle('is-bench', !!bench?.view.open);
        this.workbench.update(bench);
        this.perf.update(step, vil.perf, game.perfMode);
        const modal = vil.board.open || !!soc?.mouse;
        // B: building labels on / off (not while a panel has the keys).
        if (!modal && ctx.input.pressed('KeyB')) {
          const on = this.labels.toggle();
          this.toasts.show(on ? 'BUILDING LABELS ON' : 'BUILDING LABELS OFF', on ? '#ffd36b' : '#f5f0e4');
          ctx.audio.play('ui', 0.6, on ? 1.2 : 0.9);
        }
        this.compass.update(vil.compass);
        this.pointer.setLeftColumn(this.vilContracts.bottom);
        this.pointer.update(vil.alert, modal || vil.ledgerOpen || game.tunerOpen);
      }
      // Twice a second (the plate grows with the Chief's wants): where the top plates are, so no name slides under them.
      if ((this.platesIn -= step) <= 0) {
        this.platesIn = 0.5;
        // The contracts plate only counts while it shows.
        this.labels.setKeepOut(this.plates.filter((p) => !p.classList.contains('dv-contracts') || p.classList.contains('is-on')).map((p) => p.getBoundingClientRect()), window.innerWidth || 1280, window.innerHeight || 720);
      }
      this.labels.update(step);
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
