/**
 * The Chief's Desk — what the seat is for. Tax by decree, bounties, mercy or severity for the
 * cell, and building orders: pick a prefab from the catalog, pick a meadow, and the builders haul
 * timber and raise it through the same `construct` job they use for repairs.
 *
 * The desk only calls the sim's own `chief*` functions; it holds no power of its own.
 *
 * In a realm the desk has a second page, The Realm (DeskRealm.ts): tariffs, gifts and embargoes
 * with the neighbours. Anyone may read that page at the bench; only the Chief can act on it.
 */
import { PLAYER, clockString, type Good } from '../../sim';
import type { DeskRow, DeskSection, DeskView } from '../../societyTypes';
import { BlockId } from '../../voxel/blocks';
import { MEADOWS } from '../../voxel/Terrain';
import {
  ALL_PREFABS, CarveAir, OUTWARD, Unchanged, registerStamp, rotateSide, rotatedDims, stampBlueprint, surfaceOriginY,
  type PrefabBlueprint, type Rotation,
} from '../../voxel/prefabs';
import { findPlot, sideToward, type RectXZ } from './plots';
import { DeskRealm } from './DeskRealm';
import type { Society } from './Society';

const BOUNTY: Good[] = ['grain', 'wood', 'ore'];
/** How near a meadow a footprint must be to matter to a plot search (findPlot keeps 3 clear). */
const PLOT_REACH = 4;
/** What a village wants first: homes and trades before palaces and bandit dens. */
const CATEGORY_ORDER = ['home', 'civic', 'workshop', 'defense', 'sect', 'palace', 'bandit'];

interface CatalogEntry {
  bp: PrefabBlueprint;
  voxels: number;
}

/** Everything in the catalog a village crew can raise above ground. */
export function buildable(maxVoxels: number): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const bp of ALL_PREFABS) {
    if (bp.placement === 'underground') continue;
    let n = 0;
    bp.grid.forEach((_x: number, _y: number, _z: number, cell: number) => {
      if (cell !== Unchanged && cell !== CarveAir) n++;
    });
    if (n > 0 && n <= maxVoxels) out.push({ bp, voxels: n });
  }
  const rank = (c: string): number => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  out.sort((a, b) => rank(a.bp.category) - rank(b.bp.category) || a.voxels - b.voxels);
  return out;
}

/** The rotation that turns a blueprint's front door toward town. */
export function facing(bp: PrefabBlueprint, plot: { x: number; z: number }, town: { x: number; z: number }): Rotation {
  const door = bp.sockets.find((s) => s.kind === 'door') ?? bp.sockets[0];
  if (!door) return 0;
  const want = sideToward(plot, town);
  for (let r = 0; r < 4; r++) {
    const out = OUTWARD[rotateSide(door.side, r as Rotation)];
    if (out.x === want.x && out.z === want.z) return r as Rotation;
  }
  return 0;
}

/** A named stretch of open ground the Chief can build on. */
interface BuildSite extends RectXZ {
  name: string;
}

export class ChiefDesk {
  private readonly view: DeskView;
  /** The meadows inside this settlement's bounds, and the middle of town that front doors face. */
  private readonly sites: BuildSite[];
  private readonly town: { x: number; z: number };
  private catalog: CatalogEntry[] | null = null;
  private site = 0;
  private message = '';
  private savedSpeed = 1;
  private openedAt = 0;
  private frames = 0;
  private refreshTimer = 0;
  private readonly takenRects: RectXZ[] = [];
  private takenSeen = 0;
  /** The Realm page, and which page is up. Someone who is not the Chief only ever sees the Realm page. */
  private readonly realm: DeskRealm;
  private page: 'town' | 'realm' = 'town';

  constructor(private readonly soc: Society) {
    this.view = soc.hud.desk;
    const L = soc.runtime.manifest.layout, b = L.bounds;
    const plaza = L.places.find((p) => p.id === 'plaza') ?? L.places[0];
    this.town = { x: plaza.x, z: plaza.z };
    this.sites = MEADOWS.filter((m) => !b || (m.x0 >= b.x0 && m.x1 <= b.x1 && m.z0 >= b.z0 && m.z1 <= b.z1));
    this.realm = new DeskRealm(soc);
  }

  /** Is the seat the player's? (The Realm page can be read without it.) */
  private get chief(): boolean {
    return this.soc.runtime.sim.state.office.holder === PLAYER;
  }

  /** May the player read the realm papers here without holding the seat? */
  canRead(): boolean {
    return !this.chief && this.realm.any && this.soc.runtime.sim.state.justice.player.status !== 'jailed';
  }

  get open(): boolean {
    return this.view.open;
  }

  canOpen(): boolean {
    return this.soc.runtime.sim.state.office.holder === PLAYER && this.soc.runtime.sim.state.justice.player.status !== 'jailed';
  }

  openDesk(force = false, page: 'town' | 'realm' = 'town'): boolean {
    if (this.open || (!force && !this.canOpen() && !(page === 'realm' && this.canRead()))) return false;
    const { runtime, ctx } = this.soc;
    this.page = page;
    this.realm.reset();
    this.savedSpeed = runtime.speedIndex;
    runtime.speedIndex = 0;
    this.view.open = true;
    this.message = '';
    this.openedAt = this.frames;
    this.refresh();
    ctx.audio.play('ui', 0.6, 1.2);
    this.soc.setMouse();
    return true;
  }

  close(): void {
    if (!this.open) return;
    this.view.open = false;
    this.view.serial++;
    this.soc.runtime.speedIndex = this.savedSpeed;
    this.soc.ctx.audio.play('ui', 0.5, 0.9);
    this.soc.setMouse();
  }

  // ------------------------------------------------------------------ building orders

  /**
   * Footprints a new building must keep clear of: everything built on or beside a meadow.
   * Prefabs are only ever added, so the list is extended from where it stopped instead of
   * being rebuilt from every prefab in the world on each call.
   */
  private taken(): RectXZ[] {
    const prefabs = this.soc.ctx.voxel.prefabs.prefabs;
    if (this.takenSeen > prefabs.length) this.takenSeen = this.takenRects.length = 0;
    for (; this.takenSeen < prefabs.length; this.takenSeen++) {
      const p = prefabs[this.takenSeen];
      if (p.kind === 'wild') continue;
      const r = { x0: p.min.x, z0: p.min.z, x1: p.max.x, z1: p.max.z };
      if (this.sites.some((m) => r.x0 - PLOT_REACH <= m.x1 && r.x1 + PLOT_REACH >= m.x0 && r.z0 - PLOT_REACH <= m.z1 && r.z1 + PLOT_REACH >= m.z0)) this.takenRects.push(r);
    }
    return this.takenRects;
  }

  /** Where `bp` would stand in the chosen meadow (null = no room). */
  plotFor(bp: PrefabBlueprint, site = this.site): { x: number; z: number; rotation: Rotation } | null {
    const meadow = this.sites[site];
    if (!meadow) return null;
    const centre = { x: (meadow.x0 + meadow.x1) / 2, z: (meadow.z0 + meadow.z1) / 2 };
    const rotation = facing(bp, centre, this.town);
    const dims = rotatedDims(bp.dims, rotation);
    const at = findPlot(meadow, dims.x, dims.z, this.taken(), this.town);
    return at ? { ...at, rotation } : null;
  }

  /** Stake the blueprint out as an empty lot and hand the builders the order. */
  commission(id: string, site = this.site): { ok: boolean; reason: string } {
    const { ctx, runtime } = this.soc, sim = runtime.sim, world = ctx.world;
    const entry = this.entries().find((e) => e.bp.id === id);
    if (!entry) return { ok: false, reason: 'No such plan in the catalog' };
    const check = sim.commissionCheck(entry.voxels);
    if (!check.ok) return check;
    const plot = this.plotFor(entry.bp, site);
    if (!plot) return { ok: false, reason: this.sites[site] ? `No room left on the ${this.sites[site].name}` : 'This town has no open ground to build on' };
    const y = surfaceOriginY(world, entry.bp, plot.x, plot.z, plot.rotation);
    // A commission is built in its town's own materials, like every building generation gave it.
    const palette = runtime.manifest.palette;
    let stamp;
    try {
      stamp = stampBlueprint(world, entry.bp, { x: plot.x, y, z: plot.z }, plot.rotation, palette ? { remap: palette } : {});
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'It will not fit there' };
    }
    const info = registerStamp(ctx.voxel.prefabs, world, stamp, entry.bp.name);
    ctx.voxel.stamps.record({ blueprint: entry.bp.id, origin: [plot.x, y, plot.z], rot: plot.rotation, name: entry.bp.name, ...(palette ? { remap: palette } : {}) });
    // The registry now knows the finished building. Take the blocks away again: what is left is a
    // staked lot, every voxel of it "missing" - exactly what a builder's hammer puts back.
    const layer = world.sizeX * world.sizeZ;
    for (const i of stamp.voxels.keys()) {
      const vy = Math.floor(i / layer), rem = i - vy * layer, vz = Math.floor(rem / world.sizeX);
      world.setBlock(rem - vz * world.sizeX, vy, vz, BlockId.Air);
    }
    const dims = rotatedDims(entry.bp.dims, plot.rotation);
    const r = sim.chiefCommission({
      prefabId: info.id, name: entry.bp.name, x: plot.x + dims.x / 2, z: plot.z + dims.z / 2, voxels: info.missingVoxels > 0 ? info.missingVoxels : stamp.voxels.size,
    });
    runtime.pump();
    return { ok: r.ok, reason: r.ok ? `The builders are told: raise the ${entry.bp.name} on the ${this.sites[site].name}` : r.reason };
  }

  private entries(): CatalogEntry[] {
    if (!this.catalog) this.catalog = buildable(this.soc.runtime.sim.config.commissionMaxVoxels);
    return this.catalog;
  }

  // ------------------------------------------------------------------ the view

  private refresh(): void {
    const { runtime, bridge } = this.soc, sim = runtime.sim, S = sim.state, O = S.office, J = S.justice, V = this.view;
    const cfg = sim.config;
    const chief = this.chief, realm = this.realm.any;
    if (!chief || !realm) this.page = chief ? 'town' : 'realm';
    V.tabs = chief && realm
      ? [{ label: '1 · The Town', cmd: 'page:town', active: this.page === 'town' }, { label: '2 · The Realm', cmd: 'page:realm', active: this.page === 'realm' }]
      : undefined;
    if (this.page === 'realm') {
      const who = chief ? 'you hold the seat' : O.holder === PLAYER || !S.villagers[O.holder as number] ? 'the seat is empty' : `${S.villagers[O.holder as number].name} holds the seat`;
      V.title = "THE CHIEF'S DESK";
      V.subtitle = `${bridge.placeName('hall')} · ${who} · ${sim.name} and its neighbours`;
      V.sections = this.realm.sections();
      V.footer = this.realm.message || (chief ? 'Nothing is signed until you confirm it.' : 'Read only.');
      V.keys = `${chief ? `${this.realm.keys} · ` : ''}${V.tabs ? '1 2 page · ' : ''}Esc close`;
      V.serial++;
      return;
    }
    const sections: DeskSection[] = [];

    const tax: DeskRow = { label: 'Daily head tax', detail: O.taxOverride < 0 ? 'By custom: the Steward sets it from the treasury' : `By your decree: ${O.taxOverride} coin a head`, buttons: [] };
    tax.buttons.push({ label: 'Custom', cmd: 'tax:-1', enabled: true, active: O.taxOverride < 0 });
    for (let r = 0; r <= cfg.taxDecreeMax; r++) tax.buttons.push({ label: String(r), cmd: `tax:${r}`, enabled: true, active: O.taxOverride === r });
    sections.push({ cap: 'THE PURSE', note: `Treasury ${S.treasury} coin · every coin of tax comes out of a villager's pocket`, rows: [tax] });

    const bounty: DeskRow = { label: 'Bounties', detail: 'Goods the treasury pays the wanted rate for', buttons: [] };
    for (const g of BOUNTY) {
      const on = O.bounties.indexOf(g) >= 0;
      bounty.buttons.push({ label: `${g[0].toUpperCase()}${g.slice(1)}`, cmd: `bounty:${g}`, enabled: true, active: on, title: on ? 'Withdraw the bounty' : 'Post a bounty' });
    }
    sections.push({ cap: 'WANTS & BOUNTIES', rows: [bounty] });

    const law: DeskRow[] = [];
    for (const m of J.inmates) {
      law.push({
        label: `${S.villagers[m.vid].name} — in the cell`, detail: `${m.charge} · until ${clockString(m.until)}`,
        buttons: [{ label: 'Pardon', cmd: `pardon:${m.vid}`, enabled: true }, { label: '+2 h', cmd: `sentence:${m.vid}`, enabled: true, title: 'Add two hours to the sentence' }],
      });
    }
    for (const c of J.cases) {
      if (c.state !== 'pending' && c.state !== 'summoned') continue;
      law.push({
        label: `${S.villagers[c.suspect].name} — charged`, detail: `${c.label} · hearing ${clockString(c.hearingAt)}`,
        buttons: [{ label: 'Dismiss', cmd: `pardon:${c.suspect}`, enabled: true, title: 'Throw the case out before it is heard' }],
      });
    }
    sections.push({ cap: 'THE CELL & THE COURT', note: law.length === 0 ? 'Nobody is held and no case is waiting.' : undefined, rows: law });

    const active = O.commissions.find((c) => c.state === 'building');
    const job = active ? S.jobs.find((j) => j.prefabId === active.prefabId) : undefined;
    const sites: DeskRow = { label: 'Site', detail: this.sites.length ? 'Open meadow the builders can reach' : 'No open ground inside the bounds of this town: nothing can be raised here', buttons: this.sites.map((m, i) => ({ label: m.name, cmd: `site:${i}`, enabled: true, active: i === this.site })) };
    const rows: DeskRow[] = [sites];
    const check = sim.commissionCheck(1);
    for (const e of this.entries()) {
      const dims = e.bp.dims;
      const fits = check.ok ? this.plotFor(e.bp) !== null : false;
      rows.push({
        label: e.bp.name, detail: `${e.bp.category} · ${dims.x}×${dims.z} · ${e.voxels} blocks`,
        buttons: [{ label: 'Raise', cmd: `build:${e.bp.id}`, enabled: check.ok && fits, title: !check.ok ? check.reason : fits ? `Raise it on the ${this.sites[this.site]?.name ?? 'site'}` : 'No room on this meadow' }],
      });
    }
    sections.push({
      cap: 'COMMISSION A BUILDING',
      note: active
        ? `Being raised: ${active.name}${job ? ` · ${Math.max(0, Math.round(100 - (100 * job.missing) / Math.max(1, active.voxels)))}% · ${job.builders.length === 1 ? '1 builder' : `${job.builders.length} builders`} on it` : ''}`
        : `${this.entries().length} plans in the catalog · the builders haul timber and raise it block by block`,
      rows, scroll: true,
    });

    const sup = bridge.support();
    V.title = "THE CHIEF'S DESK";
    V.subtitle = `${bridge.placeName('hall')} · you hold the seat · ${sup.backers}/${sup.voters} villagers stand behind you`;
    V.sections = sections;
    V.footer = this.message || 'Esc to close';
    V.keys = V.tabs ? '1 2 page' : undefined;
    V.serial++;
  }

  command(cmd: string): void {
    if (!this.open) return;
    const { runtime } = this.soc, sim = runtime.sim;
    const [verb, arg] = cmd.split(':');
    let ok = true;
    if (verb === 'page') {
      this.page = arg === 'realm' ? 'realm' : 'town';
      this.message = '';
      this.realm.message = '';
      this.soc.ctx.audio.play('ui', 0.5, 1.1);
      this.refresh();
      return;
    }
    if (verb === 'realm') {
      // realm:<row|step|do>:<row index>[:<±1>]
      const rest = cmd.split(':');
      if (this.page === 'realm' && this.realm.command(rest[1] ?? '', rest.slice(2).join(':'))) {
        runtime.pump();
        this.soc.ctx.audio.play('ui', 0.5, 1.2);
        this.refresh();
      }
      return;
    }
    switch (verb) {
      case 'tax':
        ok = sim.chiefSetTax(Number(arg));
        this.message = ok ? (Number(arg) < 0 ? 'The tax returns to custom.' : `Decreed: ${arg} coin a head, every morning.`) : 'Only the Chief sets the tax.';
        break;
      case 'bounty': {
        const g = arg as Good, on = sim.state.office.bounties.indexOf(g) < 0;
        ok = sim.chiefBounty(g, on);
        this.message = ok ? (on ? `A bounty is posted on ${g}.` : `The bounty on ${g} is withdrawn.`) : 'That cannot carry a bounty.';
        break;
      }
      case 'pardon':
        ok = sim.chiefPardon(Number(arg));
        this.message = ok ? `${sim.state.villagers[Number(arg)].name} is pardoned.` : 'Nothing to pardon.';
        break;
      case 'sentence':
        ok = sim.chiefSentence(Number(arg), 120);
        this.message = ok ? `${sim.state.villagers[Number(arg)].name} stays two hours longer.` : 'Not held.';
        break;
      case 'site':
        this.site = Number(arg) | 0;
        this.message = `Site: ${this.sites[this.site]?.name ?? '?'}`;
        break;
      case 'build': {
        const r = this.commission(arg);
        ok = r.ok;
        this.message = r.reason;
        break;
      }
    }
    runtime.pump();
    this.soc.ctx.audio.play('ui', 0.5, ok ? 1.3 : 0.7);
    this.refresh();
  }

  update(dt: number): void {
    this.frames++;
    const { ctx, vhud, runtime } = this.soc, input = ctx.input;
    if (this.open) {
      // Lost the seat with the Town page up: the desk is no longer yours to sit at.
      if (!this.canOpen() && this.frames - this.openedAt > 2 && !this.chief && this.page === 'town') {
        this.close();
        return;
      }
      if (this.frames - this.openedAt > 1 && (input.rawPressed('Escape') || input.rawPressed('KeyO') || (!this.chief && input.rawPressed('KeyE')))) {
        this.close();
        return;
      }
      if (this.view.tabs) {
        if (input.rawPressed('Digit1') || input.rawPressed('Numpad1')) this.command('page:town');
        else if (input.rawPressed('Digit2') || input.rawPressed('Numpad2')) this.command('page:realm');
      }
      if (this.page === 'realm' && this.chief && this.realm.readKeys((code) => input.rawPressed(code))) {
        runtime.pump();
        ctx.audio.play('ui', 0.4, 1.25);
        this.refreshTimer = 2;
        this.refresh();
        return;
      }
      this.refreshTimer -= dt;
      if (this.refreshTimer <= 0) {
        this.refreshTimer = 2;
        this.refresh();
      }
      return;
    }
    const sit = this.canOpen(), read = !sit && this.canRead();
    if ((!sit && !read) || this.soc.hud.talk.open || vhud.board.open || vhud.prompt) return;
    const p = ctx.player.state.position;
    if (this.soc.placeAt(p.x, p.y, p.z) !== 'hall') return;
    const bench = this.soc.runtime.manifest.court.bench;
    if (Math.hypot(bench.x + 0.5 - p.x, bench.z + 0.5 - p.z) > 6) return;
    vhud.prompt = sit
      ? { key: 'E', text: "Sit at the Chief's Desk", detail: this.realm.any ? 'Tax, bounties, the cell, building orders, the realm' : 'Tax, bounties, the cell, building orders' }
      : { key: 'E', text: "Read the papers on the Chief's Desk", detail: 'Tariffs, gifts and embargoes with the neighbours' };
    if (input.pressed('KeyE')) this.openDesk(false, sit ? 'town' : 'realm');
  }
}
