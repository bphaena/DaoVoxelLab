/**
 * PlayerJobs — the player steps into the village economy (plan §3.11a).
 *
 * Walk up to the Chief or the Needs Board, press E, pick a job (1-5). Then do the work in
 * the world: scythe ripe wheat / sow bare plots, chop pines, mine the ore face (E at the node,
 * hold to keep swinging), hammer damaged buildings, or walk the guard patrol beacons. Goods are
 * turned in at the Harvest Barn, work credit at the Chief / Needs Board. Every coin comes out
 * of the village treasury: `treasury + wallets + player.coin` never changes.
 */
import { AdditiveBlending, CylinderGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import type { GameContext, VillageHudState, VillageJobOption } from '../types';
import { PAY_UNIT, isWanted, type Good, type PlayerJob, type PlayerWorkKind } from '../sim';
import type { VillageRuntime } from './VillageRuntime';
import type { VillagerAvatar } from './VillagerAvatar';

const JOB_ORDER: readonly PlayerJob[] = ['farm', 'chop', 'mine', 'repair', 'patrol'];
const JOB_TITLE: Record<PlayerJob, string> = {
  farm: 'Farm Wheat', chop: 'Chop Wood', mine: 'Mine Iron', repair: 'Repair Buildings', patrol: 'Patrol',
};
const JOB_DETAIL: Record<PlayerJob, string> = {
  farm: 'Scythe ripe wheat and sow bare plots in the south fields. Carry the grain to the Harvest Barn.',
  chop: 'Fell grown pines and bamboo in the west woods. Carry the timber to the Harvest Barn.',
  mine: 'Break ore from the iron face in the east quarry. Carry it to the Harvest Barn.',
  repair: 'Mend damaged buildings and streets with the Repair Hammer [5]. Collect your pay here.',
  patrol: 'Walk the guard round: follow the gold beacons post to post. Collect your pay here.',
};
const GOOD_NAME: Record<string, string> = { grain: 'grain', wood: 'wood', ore: 'ore' };
const SELL: readonly Good[] = ['grain', 'wood', 'ore'];
const SWING_COOLDOWN = 0.38;
const REACH = 3.4;

type Target =
  | { kind: 'chief' | 'board' }
  | { kind: 'turnIn' }
  | { kind: 'bread' }
  | { kind: 'work'; work: PlayerWorkKind; id: number; x: number; y: number; z: number };

/**
 * More pages for the Notice Board (the realm's contracts, selling from the pack). The board
 * itself stays here; a page set only fills the shared panel and reads its own keys.
 */
export interface BoardPages {
  /** The board has just been opened at the Notice Board: start on the Needs page. */
  open(): void;
  /**
   * Read the page-turning keys. True while one of its own pages is up: it has then read that
   * page's keys and filled the panel, and the Needs page must leave both alone.
   */
  update(board: VillageHudState['board']): boolean;
  /** Dress the Needs page: the tab strip, and how to turn the page. */
  needs(board: VillageHudState['board']): void;
}

export class PlayerJobs {
  /** Set by the realm layer: what else is pinned to this town's Notice Board. */
  pages: BoardPages | null = null;
  private target: Target | null = null;
  /** Someone else (the Dojo Master) has the shared board open: leave it and the E key alone. */
  external = false;
  /** False while this is not the town the player is in: no prompt, no board, no beacon, no credit. */
  active = true;
  private readonly offRepair: () => void;
  private swingTimer = 0;
  private boardSource: 'chief' | 'board' = 'chief';
  private readonly beacon: Mesh;
  private readonly beaconAt = new Vector3();
  private beaconOn = false;
  private time = 0;
  private readonly v = new Vector3();

  constructor(
    private readonly ctx: GameContext,
    private readonly runtime: VillageRuntime,
    private readonly hud: VillageHudState,
  ) {
    const geo = new CylinderGeometry(0.55, 0.55, 30, 10, 1, true);
    geo.translate(0, 15, 0);
    this.beacon = new Mesh(geo, new MeshBasicMaterial({
      color: 0xffd36b, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false,
    }));
    this.beacon.visible = false;
    this.beacon.renderOrder = 5;
    ctx.scene.add(this.beacon);
    // Hammer work counts toward the Repair job, whoever's building it is.
    this.offRepair = ctx.events.on('repair', (e) => {
      const n = e.voxels.length;
      if (n > 0 && this.active) this.runtime.sim.playerRepaired(n);
    });
  }

  dispose(): void {
    this.offRepair();
    this.beacon.removeFromParent();
    this.beacon.geometry.dispose();
    (this.beacon.material as MeshBasicMaterial).dispose();
  }

  /** This town stops being where the player is: put the board and the beacon away. */
  sleep(): void {
    this.target = null;
    this.beacon.visible = false;
  }

  /** The villager who hands out the town's jobs: its Chief (villager 0 in a town founded without one). */
  get chiefVid(): number {
    const V = this.sim.state.villagers;
    for (let i = 0; i < V.length; i++) if (V[i].role === 'chief') return i;
    return 0;
  }

  /** Street level here: the level the fields, the quarry floor and a job's crater are marked at. */
  private get streetY(): number {
    return this.runtime.feetY;
  }

  /** What this town calls the place goods are turned in at. */
  private get barn(): string {
    return this.runtime.manifest.places.barn?.name ?? 'granary';
  }

  private get boardName(): string {
    return this.runtime.manifest.places.board?.name ?? 'Notice Board';
  }

  reset(): void {
    this.hud.board.open = false;
    this.target = null;
  }

  private get sim() {
    return this.runtime.sim;
  }

  // ------------------------------------------------------------------ pay

  /** Whole coins the player would get right now for work credit (not goods). */
  private payDue(): number {
    const P = this.sim.state.player, cfg = this.sim.config;
    const units = P.payFrac + P.repairCredit * cfg.payPerVoxel + P.patrolCredit * cfg.payPerPatrolLoop;
    return Math.floor(units / PAY_UNIT) + P.owedToPlayer;
  }

  private goodsValue(): { coins: number; text: string } {
    const P = this.sim.state.player, cfg = this.sim.config;
    let units = P.payFrac;
    const parts: string[] = [];
    for (const g of SELL) {
      const n = P.carry[g];
      if (n <= 0) continue;
      const base = g === 'grain' ? cfg.payPerGrain : g === 'wood' ? cfg.payPerWood : cfg.payPerOre;
      units += n * (isWanted({ state: this.sim.state, config: cfg, layout: this.sim.layout, emit() {} }, g) ? Math.floor((base * cfg.bountyNum) / cfg.bountyDen) : base);
      parts.push(`${n} ${GOOD_NAME[g]}`);
    }
    return { coins: Math.floor(units / PAY_UNIT), text: parts.join(' + ') };
  }

  private paid(r: { paid: number; owed: number }, what: string): void {
    const hud = this.ctx.hud;
    if (r.paid > 0) {
      hud.toast(`+${r.paid} COIN · ${what}`, '#ffd36b');
      this.ctx.audio.play('repairComplete', 0.7, 1.25);
    } else if (r.owed > 0) hud.toast(`THE TREASURY IS EMPTY · ${r.owed} COIN OWED`, '#ff9d88');
    else hud.toast(what.toUpperCase(), '#f5f0e4');
    if (r.paid > 0 && r.owed > 0) hud.toast(`${r.owed} COIN STILL OWED`, '#ff9d88');
  }

  // ------------------------------------------------------------------ board

  private openBoard(source: 'chief' | 'board'): void {
    this.boardSource = source;
    const due = this.payDue();
    if (due > 0) this.paid(this.sim.playerCollectPay(), 'pay collected');
    this.hud.board.open = true;
    this.ctx.audio.play('ui', 0.7, 1.1);
    if (source === 'board') this.pages?.open();
    this.fillBoard();
  }

  private fillBoard(): void {
    const S = this.sim.state, b = this.hud.board;
    const chief = S.villagers[this.chiefVid];
    b.title = this.boardSource === 'chief' ? chief.name : this.boardName;
    const top = S.wants.slice().sort((x, y) => y.severity - x.severity)[0];
    b.subtitle = top
      ? `"${top.text}." Lend a hand and the treasury pays — ${S.treasury} coin in the chest.`
      : `"${this.sim.name} is well supplied — but honest work is always paid." ${S.treasury} coin in the chest.`;
    const offers = this.sim.jobOffers();
    const options: VillageJobOption[] = [];
    for (let i = 0; i < JOB_ORDER.length; i++) {
      const job = JOB_ORDER[i];
      const offer = offers.find((o) => o.job === job);
      options.push({
        key: String(i + 1), id: job, title: JOB_TITLE[job], detail: JOB_DETAIL[job],
        pay: (offer?.pay ?? '').replace(/\s*\(wanted.*\)/, ''), wanted: !!offer?.bounty, active: S.player.job === job,
      });
    }
    b.options = options;
    b.footer = S.player.job ? 'Press 1–5 to switch job · X to quit your job · E to close' : 'Press 1–5 to take a job · E to close';
    b.tabs = undefined;
    b.empty = undefined;
    if (this.boardSource === 'board') this.pages?.needs(b);
  }

  private boardKeys(): void {
    const input = this.ctx.input, S = this.sim.state;
    // Another page of the Notice Board is up: it has the keys, bar the ones that close the board.
    if (this.boardSource === 'board' && this.pages?.update(this.hud.board)) {
      if (input.rawPressed('KeyE') || input.rawPressed('Escape') || input.rawPressed('KeyQ') || !this.nearBoardSource()) {
        this.hud.board.open = false;
        this.ctx.audio.play('ui', 0.5, 0.9);
      }
      return;
    }
    for (let i = 0; i < JOB_ORDER.length; i++) {
      if (!input.rawPressed(`Digit${i + 1}`) && !input.rawPressed(`Numpad${i + 1}`)) continue;
      const job = JOB_ORDER[i];
      this.sim.playerTakeJob(job);
      this.hud.board.open = false;
      this.ctx.hud.toast(`JOB TAKEN · ${JOB_TITLE[job].toUpperCase()}`, '#ffd36b');
      this.ctx.audio.play('slot', 0.8, 1.2);
      return;
    }
    if (input.rawPressed('KeyX') && S.player.job) {
      this.sim.playerTakeJob(null);
      this.hud.board.open = false;
      this.ctx.hud.toast('JOB LEFT', '#f5f0e4');
      return;
    }
    if (input.rawPressed('KeyE') || input.rawPressed('Escape') || input.rawPressed('KeyQ') || !this.nearBoardSource()) {
      this.hud.board.open = false;
      this.ctx.audio.play('ui', 0.5, 0.9);
      return;
    }
    this.fillBoard();
  }

  private chiefPos(): { x: number; y: number; z: number } {
    return (this.runtime.actors[this.chiefVid] ?? this.runtime.actors[0]).body.position;
  }

  private nearBoardSource(): boolean {
    const p = this.ctx.player.state.position;
    if (this.boardSource === 'chief') {
      const c = this.chiefPos();
      return Math.hypot(c.x - p.x, c.z - p.z) < 7;
    }
    const b = this.runtime.manifest.board.center;
    return Math.hypot(b.x + 0.5 - p.x, b.z + 0.5 - p.z) < 7;
  }

  // ------------------------------------------------------------------ what is in reach

  private findTarget(): Target | null {
    const p = this.ctx.player.state.position, M = this.runtime.manifest, S = this.sim.state, P = S.player;
    const N = M.nodes;
    // 1. work at a node
    if (P.job === 'farm') {
      const id = N.nearest('plot', p.x, p.z, 1.6);
      if (id >= 0 && Math.abs(p.y - this.streetY) < 3) {
        const st = S.plots[id].state;
        if (st === 'ripe' || st === 'fallow') return { kind: 'work', work: st === 'ripe' ? 'harvest' : 'sow', id, x: p.x, y: p.y + 0.4, z: p.z };
      }
    } else if (P.job === 'chop') {
      const id = N.nearest('tree', p.x, p.z, REACH);
      if (id >= 0) {
        const t = S.trees[id], b = N.treeBase(id);
        if ((t.state === 'mature' || t.state === 'chopping') && Math.abs(p.y - b.y) < 4) return { kind: 'work', work: 'chop', id, x: b.x + 0.5, y: b.y + 1.1, z: b.z + 0.5 };
      }
    } else if (P.job === 'mine') {
      const id = N.nearest('vein', p.x, p.z, REACH + 0.6);
      if (id >= 0 && S.veins[id].ore > 0) {
        const f = N.veinFace(id);
        return { kind: 'work', work: 'mine', id, x: f.x + 0.2, y: f.y, z: f.z + 0.5 };
      }
    }
    // 2. the granary
    const t = M.turnIn;
    if (Math.hypot(t.x + 0.5 - p.x, t.z + 0.5 - p.z) < 4.2 && Math.abs(p.y - t.y) < 4) {
      if (SELL.some((g) => P.carry[g] > 0)) return { kind: 'turnIn' };
    }
    // 3. the board (the Elder's job list is an action inside his conversation: see society/Talk.ts)
    const b = M.board.center;
    if (Math.hypot(b.x + 0.5 - p.x, b.z + 0.5 - p.z) < 4 && Math.abs(p.y - M.board.stand.y) < 3) return { kind: 'board' };
    // 4. bread at the inn
    const inn = M.places.inn?.arrive;
    if (inn && Math.hypot(inn.x + 0.5 - p.x, inn.z + 0.5 - p.z) < 3.5 && Math.abs(p.y - inn.y) < 3 && this.ctx.player.state.hp < 100) return { kind: 'bread' };
    return null;
  }

  private promptFor(t: Target): { key: string; text: string; detail?: string } {
    const S = this.sim.state, P = S.player, cfg = this.sim.config;
    switch (t.kind) {
      case 'chief': {
        const due = this.payDue();
        return { key: 'E', text: `Talk to ${S.villagers[this.chiefVid].name}`, detail: due > 0 ? `Collect ${due} coin and see the town jobs` : 'Town jobs — paid from the treasury' };
      }
      case 'board': {
        const due = this.payDue();
        return { key: 'E', text: `Read the ${this.boardName}`, detail: due > 0 ? `Collect ${due} coin and see the town jobs` : 'Town jobs — paid from the treasury' };
      }
      case 'turnIn': {
        const v = this.goodsValue();
        return { key: 'E', text: `Turn in goods at the ${this.barn}`, detail: `${v.text} → ${v.coins} coin` };
      }
      case 'bread':
        return { key: 'E', text: `Buy bread — ${cfg.breadPrice} coin`, detail: P.coin < cfg.breadPrice ? 'Not enough coin: take a town job' : 'Restores 30 health' };
      case 'work': {
        const w = P.work && P.work.kind === t.work && P.work.id === t.id ? P.work.progress : 0;
        const need = t.work === 'harvest' ? cfg.swingsHarvest : t.work === 'sow' ? cfg.swingsSow : t.work === 'mine' ? cfg.swingsMine
          : S.trees[t.id].species === 'pine' ? cfg.swingsChopPine : cfg.swingsChopBamboo;
        const label = t.work === 'harvest' ? 'Scythe the wheat' : t.work === 'sow' ? 'Sow this plot' : t.work === 'chop' ? 'Chop the tree' : 'Mine the ore';
        return { key: 'E', text: `${label}  ${w}/${need}`, detail: 'Hold E to keep working' };
      }
    }
  }

  // ------------------------------------------------------------------ doing things

  private swing(t: Extract<Target, { kind: 'work' }>): void {
    const { ctx } = this;
    const r = this.sim.playerWork(t.work, t.id);
    if (!r.ok) {
      if (r.reason === 'pack full') ctx.hud.toast(`PACK FULL · TURN IN AT THE ${this.barn.toUpperCase()}`, '#ffd36b');
      this.swingTimer = 0.8;
      return;
    }
    const at = this.v.set(t.x, t.y, t.z);
    const wood = t.work === 'chop', ore = t.work === 'mine';
    ctx.voxel.fx.burst({
      position: at, color: ore ? 0xc9ccd6 : wood ? 0xb98a55 : t.work === 'harvest' ? 0xe6c65a : 0x7a5a3a,
      count: 8, speed: 2.6, life: 0.5, size: 0.13, gravity: 1, glow: false,
    });
    if (ore) ctx.voxel.fx.burst({ position: at, color: 0xffa24a, count: 4, speed: 3.5, life: 0.3, size: 0.07, gravity: 0.4, glow: true });
    ctx.audio.play(t.work === 'harvest' ? 'slash' : 'hit', 0.55, ore ? 1.25 : wood ? 0.7 : 1.3);
    if (r.done) {
      ctx.audio.play('repairPop', 0.7, 1.1);
      if (r.gained) ctx.hud.toast(`+${r.gained.qty} ${GOOD_NAME[r.gained.good]?.toUpperCase() ?? r.gained.good}`, '#f5f0e4');
      else ctx.hud.toast('PLOT SOWN', '#f5f0e4');
    }
  }

  private interact(t: Target): void {
    const { ctx } = this;
    switch (t.kind) {
      case 'chief':
      case 'board':
        this.openBoard(t.kind);
        break;
      case 'turnIn': {
        const r = this.sim.playerTurnInGoods();
        const what = SELL.filter((g) => r.goods[g]).map((g) => `${r.goods[g]} ${GOOD_NAME[g]}`).join(' + ');
        this.paid(r, `${what} delivered`);
        break;
      }
      case 'bread':
        if (this.sim.playerBuyBread()) {
          ctx.player.heal(30);
          ctx.hud.toast('BREAD · +30 HEALTH', '#9be7a8');
          ctx.audio.play('repairPop', 0.6, 1.4);
        } else ctx.hud.toast(this.sim.state.player.coin < this.sim.config.breadPrice ? 'NOT ENOUGH COIN' : 'THE INN IS OUT OF BREAD', '#ff9d88');
        break;
      case 'work':
        break;
    }
  }

  // ------------------------------------------------------------------ patrol + beacon + tracker

  private patrol(): void {
    const P = this.sim.state.player, posts = this.runtime.manifest.patrol;
    if (P.job !== 'patrol' || posts.length === 0) return;
    const next = posts[P.patrolNext % posts.length];
    const p = this.ctx.player.state.position;
    if (Math.hypot(next.cell.x + 0.5 - p.x, next.cell.z + 0.5 - p.z) < 3.2 && Math.abs(p.y - next.cell.y) < 5) {
      const r = this.sim.playerPatrolReached(P.patrolNext);
      if (!r.ok) return;
      this.ctx.audio.play('slot', 0.7, 1 + 0.08 * P.patrolNext);
      if (r.loopDone) this.ctx.hud.toast('PATROL LOOP DONE · COLLECT YOUR PAY', '#ffd36b');
      else this.ctx.hud.toast(`POST CHECKED · ${next.name.toUpperCase()}`, '#f5f0e4');
    }
  }

  private setBeacon(x: number, y: number, z: number): void {
    this.beaconOn = true;
    this.beaconAt.set(x, y, z);
  }

  private tracker(): void {
    const S = this.sim.state, P = S.player, cfg = this.sim.config, M = this.runtime.manifest, N = M.nodes;
    this.beaconOn = false;
    if (!P.job) {
      this.hud.job = null;
      return;
    }
    const p = this.ctx.player.state.position;
    const lines: string[] = [];
    const per = (u: number) => Math.round(PAY_UNIT / u);
    const pack = SELL.reduce((n, g) => n + P.carry[g], 0);
    const packLine = (g: Good) => `Pack: ${P.carry[g]} / ${cfg.playerCarryCap} ${GOOD_NAME[g]}`;
    const toBarn = () => this.setBeacon(M.turnIn.x + 0.5, M.turnIn.y, M.turnIn.z + 0.5);
    const full = (g: Good) => P.carry[g] + (g === 'grain' ? cfg.harvestYield : g === 'wood' ? cfg.pineWood : 1) > cfg.playerCarryCap;
    if (P.job === 'farm') {
      const ripe = S.plots.filter((q) => q.state === 'ripe').length, bare = S.plots.filter((q) => q.state === 'fallow').length;
      lines.push(ripe + bare > 0 ? `${ripe} ${ripe === 1 ? 'plot' : 'plots'} ripe · ${bare} bare — E in the field` : 'The wheat is still growing — nothing to cut yet');
      lines.push(packLine('grain'), `${this.barn} pays 1 coin per ${per(cfg.payPerGrain)} grain`);
      if (full('grain') || (pack > 0 && ripe + bare === 0)) toBarn();
      else {
        let best = -1, bd = Infinity;
        for (const q of S.plots) {
          if (q.state !== 'ripe' && q.state !== 'fallow') continue;
          const L = M.layout.plots[q.id];
          const d = Math.hypot(L.x - p.x, L.z - p.z);
          if (d < bd) (bd = d), (best = q.id);
        }
        if (best >= 0 && bd > 8) this.setBeacon(M.layout.plots[best].x + 0.5, this.streetY, M.layout.plots[best].z + 0.5);
      }
    } else if (P.job === 'chop') {
      const grown = S.trees.filter((t) => t.state === 'mature' || t.state === 'chopping').length;
      lines.push(`${grown} trees ready to fell — E at a trunk`, packLine('wood'), `${this.barn} pays 1 coin per ${per(cfg.payPerWood)} wood`);
      if (full('wood')) toBarn();
      else {
        let best = -1, bd = Infinity;
        for (const t of S.trees) {
          if (t.state !== 'mature' && t.state !== 'chopping') continue;
          const b = N.treeBase(t.id);
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d < bd) (bd = d), (best = t.id);
        }
        if (best >= 0 && bd > 8) {
          const b = N.treeBase(best);
          this.setBeacon(b.x + 0.5, b.y, b.z + 0.5);
        }
      }
    } else if (P.job === 'mine') {
      const ore = S.veins.reduce((n, v) => n + v.ore, 0);
      lines.push(ore > 0 ? `${ore} ore in the rock face — E at the ore` : 'The veins are spent — they refill by morning', packLine('ore'), `${this.barn} pays 1 coin per ${per(cfg.payPerOre)} ore`);
      if (full('ore') || (pack > 0 && ore === 0)) toBarn();
      else {
        let best = -1, bd = Infinity;
        for (const v of S.veins) {
          if (v.ore <= 0) continue;
          const L = M.layout.veins[v.id];
          const d = Math.hypot(L.x - p.x, L.z - p.z);
          if (d < bd) (bd = d), (best = v.id);
        }
        if (best >= 0 && bd > 8) {
          const f = N.veinFace(best);
          this.setBeacon(f.x + 0.5, f.y - 1, f.z + 0.5);
        }
      }
    } else if (P.job === 'repair') {
      const open = S.jobs.length;
      lines.push(open > 0 ? `${open} damaged — hammer [5] the nearest: ${S.jobs[0].name}` : 'Nothing is damaged right now');
      lines.push(`Credit: ${P.repairCredit} blocks (${per(cfg.payPerVoxel)} = 1 coin)`, `Collect pay from the Chief or the ${this.boardName}`);
      if (open > 0) {
        const j = S.jobs[0];
        if (Math.hypot(j.x - p.x, j.z - p.z) > 10) this.setBeacon(j.x + 0.5, this.streetY, j.z + 0.5);
      } else if (this.payDue() > 0) this.setBeacon(M.board.stand.x + 0.5, M.board.stand.y, M.board.stand.z + 0.5);
    } else {
      const posts = M.patrol, next = posts[P.patrolNext % Math.max(1, posts.length)];
      if (next) {
        lines.push(`Next post: ${next.name} (${P.patrolNext + 1}/${posts.length})`);
        this.setBeacon(next.cell.x + 0.5, next.cell.y, next.cell.z + 0.5);
      }
      lines.push(`Loops walked: ${P.patrolLoops} · ${Math.round(cfg.payPerPatrolLoop / PAY_UNIT)} coin each`, `Collect pay from the Chief or the ${this.boardName}`);
    }
    const due = this.payDue();
    if (due > 0) lines.push(`Pay waiting: ${due} coin`);
    this.hud.job = { title: JOB_TITLE[P.job], lines };
  }

  // ------------------------------------------------------------------ frame

  update(dt: number, _avatars: readonly VillagerAvatar[]): void {
    const { ctx, hud } = this;
    const input = ctx.input;
    this.time += dt;
    this.swingTimer -= dt;
    if (!this.active) {
      this.beacon.visible = false;
      return;
    }

    if (this.external) {
      hud.prompt = null;
      this.target = null;
    } else if (hud.board.open) {
      hud.prompt = null;
      this.boardKeys();
    } else {
      const state = ctx.player.state;
      this.target = state.flying ? null : this.findTarget();
      hud.prompt = this.target ? this.promptFor(this.target) : null;
      const t = this.target;
      if (t) {
        if (t.kind === 'work') {
          if ((input.pressed('KeyE') || input.down('KeyE')) && this.swingTimer <= 0) {
            this.swingTimer = SWING_COOLDOWN;
            this.swing(t);
          }
        } else if (input.pressed('KeyE')) this.interact(t);
      }
      this.patrol();
    }
    this.tracker();

    this.beacon.visible = this.beaconOn && !hud.board.open;
    if (this.beacon.visible) {
      this.beacon.position.copy(this.beaconAt);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
      (this.beacon.material as MeshBasicMaterial).opacity = 0.14 + 0.12 * pulse;
      this.beacon.scale.set(1 + 0.15 * pulse, 1, 1 + 0.15 * pulse);
    }
  }

  // ------------------------------------------------------------------ debug / screenshots

  /** Open the job list from a conversation (the Elder's "Village jobs"). */
  openBoardFrom(source: 'chief' | 'board'): void {
    this.openBoard(source);
  }

  debugOpenBoard(source: 'chief' | 'board' = 'chief'): void {
    this.openBoard(source);
  }

  debugTake(job: PlayerJob | null): void {
    this.sim.playerTakeJob(job);
    this.hud.board.open = false;
  }
}
