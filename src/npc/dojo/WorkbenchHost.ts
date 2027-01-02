/**
 * The Technique Rune Workbench in the Technique Hall (plan §7.8): `E` at the bench opens the
 * panel, "Set" writes the rail to a slot through `WorldBridge.setTechniqueSlot`, and while the
 * panel is open the prop's five rune slots light in the socketed runes' family colours.
 *
 * The rules of the rail are `workbenchModel.ts`; the slots, the runes known and the capacity are
 * the realm sim's. The lights are one pooled instanced mesh placed at the pack's `runeSlots`
 * (prop cells turned into world space by the prop's own placement): it is in the scene, one draw
 * call, only while the panel is open.
 */
import * as THREE from 'three';
import { schoolDojoPack } from '../../packs/schoolDojoPack';
import { RUNES, type RuneId } from '../../sim/techniques';
import type { GameContext, MountainDojoLandmark } from '../../types';
import { mousePanelsOf, type MousePanels } from '../../ui/mousePanels';
import { getProp } from '../../voxel/props/catalog';
import { propToWorld } from '../../voxel/props/placement';
import { RUNE_FAMILY_COLOR, type WorkbenchCmd, type WorkbenchHud, type WorkbenchView } from '../../workbenchTypes';
import type { Realm } from '../realm/Realm';
import { SOCKETS, TAB_KEYS, move, place, railOf, remove, slotFor, workbenchView, type BenchState, type RailResult } from './workbenchModel';

/** How near the bench's standing spot the player must be. */
const REACH = 2.6;
/** The slot centres when the pack is gone (the catalog prop is the same prop: the same cells). */
const FALLBACK_SLOTS: readonly (readonly [number, number])[] = [[7, 2], [11, 3], [10, 6], [4, 6], [3, 3]];
/** The table top, in prop cells. */
const TOP = 4;

export class WorkbenchHost {
  readonly hud: WorkbenchHud;
  private readonly panels: MousePanels;
  private readonly state: BenchState & { rail: RuneId[] } = { open: false, serial: 0, tab: 0, rail: [], refusal: '', selected: null };
  /** What each tab's rail was when the player left it (until the panel closes). */
  private drafts: (RuneId[] | null)[] = [null, null, null];
  private view: WorkbenchView;
  private seen = '';
  /** World positions of the prop's five slots, in rail order; empty when the prop is not there. */
  readonly slots: THREE.Vector3[] = [];
  private lights: THREE.InstancedMesh | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private t = 0;

  constructor(private readonly ctx: GameContext, private readonly realm: Realm, private readonly lm: MountainDojoLandmark) {
    this.panels = mousePanelsOf(ctx);
    this.view = this.build();
    const self = this;
    this.hud = {
      get view() {
        return self.view;
      },
      dispatch: (cmd) => this.dispatch(cmd),
    };
    const prop = ctx.voxel.realm.props.byTag('technique_workbench')[0];
    if (prop) {
      const def = getProp(prop.propId), cells = schoolDojoPack()?.runeSlots ?? FALLBACK_SLOTS;
      for (const [cx, cz] of cells.slice(0, SOCKETS)) {
        const p = propToWorld(def, prop, cx + 0.5, TOP, cz + 0.5);
        this.slots.push(new THREE.Vector3(p.x, p.y + 0.03, p.z));
      }
    }
    ctx.events.on('playerDamaged', () => this.setOpen(false));
    ctx.events.on('playerRespawn', () => this.setOpen(false));
  }

  get open(): boolean {
    return this.state.open;
  }

  /** The draw calls the slot lights cost right now (1 while the panel is open, else 0). */
  get drawCalls(): number {
    return this.lights?.parent ? 1 : 0;
  }

  private get techniques() {
    return this.realm.world.state.player.techniques;
  }

  private get capacity(): number {
    return this.realm.world.runeCapacity();
  }

  private build(): WorkbenchView {
    return workbenchView(this.state, this.techniques, this.capacity);
  }

  private touch(): void {
    this.state.serial++;
    this.view = this.build();
    this.light();
  }

  inReach(): boolean {
    const s = this.lm.anchors.workbenchSpot, p = this.ctx.player.state.position;
    return Math.hypot(p.x - (s.x + 0.5), p.z - (s.z + 0.5)) < REACH && Math.abs(p.y - s.y) < 2.5;
  }

  prompt(): { key: string; text: string; detail?: string } {
    return { key: 'E', text: 'Use the Technique Rune Workbench', detail: 'Write a technique from the runes you know' };
  }

  setOpen(on: boolean): void {
    if (this.state.open === on) return;
    this.state.open = on;
    this.state.refusal = '';
    if (on) {
      this.drafts = [null, null, null];
      this.state.rail = railOf(this.techniques.slots[this.state.tab] ?? null);
    }
    this.panels.set('workbench', on);
    this.ctx.audio.play('ui', 0.6, on ? 1.2 : 0.9);
    this.touch();
  }

  private apply(r: RailResult): void {
    this.state.rail = r.rail;
    this.state.refusal = r.ok ? '' : r.reason;
    this.ctx.audio.play(r.ok ? 'slot' : 'ui', 0.5, r.ok ? 1.1 : 0.7);
  }

  dispatch(cmd: WorkbenchCmd): void {
    const s = this.state, cap = this.capacity;
    switch (cmd.type) {
      case 'close':
        this.setOpen(false);
        return;
      case 'tab':
        if (cmd.i === s.tab || cmd.i < 0 || cmd.i >= TAB_KEYS.length) return;
        this.drafts[s.tab] = s.rail.slice();
        s.tab = cmd.i;
        s.rail = this.drafts[cmd.i] ?? railOf(this.techniques.slots[cmd.i] ?? null);
        s.refusal = '';
        this.ctx.audio.play('ui', 0.5, 1.1);
        break;
      case 'select':
        s.selected = cmd.rune;
        break;
      case 'place':
        // The shelf holds only runes the player knows; nothing else can be placed.
        if (!this.techniques.runes.includes(cmd.rune)) {
          s.refusal = `You have not learned ${RUNES[cmd.rune]?.name ?? 'that rune'}.`;
          break;
        }
        s.selected = cmd.rune;
        this.apply(place(s.rail, cmd.rune, cmd.socket, cap));
        break;
      case 'move':
        this.apply(move(s.rail, cmd.from, cmd.to, cap));
        break;
      case 'remove':
        this.apply(remove(s.rail, cmd.socket, cap));
        break;
      case 'form':
        if (!this.techniques.forms.includes(cmd.id)) return;
        s.rail = railOf({ form: cmd.id });
        s.refusal = '';
        this.ctx.audio.play('slot', 0.5, 1.1);
        break;
      case 'clear':
        s.rail = [];
        s.refusal = '';
        break;
      case 'set': {
        const want = slotFor(s.rail, this.techniques, cap);
        const r = want.ok ? this.realm.wb.setTechniqueSlot(s.tab, want.slot) : { ok: false, reason: want.reason };
        if (!r.ok) {
          s.refusal = r.reason;
          this.ctx.audio.play('ui', 0.5, 0.7);
          break;
        }
        s.refusal = '';
        this.ctx.hud?.toast(`SLOT ${TAB_KEYS[s.tab]} · ${(this.build().readout?.name ?? 'TECHNIQUE').toUpperCase()}`, '#6ff2e0');
        this.ctx.audio.play('repairComplete', 0.7, 1.25);
        break;
      }
    }
    this.touch();
  }

  // ------------------------------------------------------------------ the prop's slot lights

  private light(): void {
    const on = this.state.open && this.slots.length > 0;
    if (!on) {
      if (this.lights?.parent) this.ctx.scene.remove(this.lights);
      return;
    }
    if (!this.lights) {
      const geo = new THREE.BoxGeometry(0.2, 0.05, 0.2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      this.lights = new THREE.InstancedMesh(geo, mat, SOCKETS);
      this.lights.frustumCulled = false;
      this.lights.renderOrder = 4;
    }
    if (!this.lights.parent) this.ctx.scene.add(this.lights);
    this.paint();
  }

  /** One instance per socketed rune, in its family's colour; an empty socket's slot stays dark. */
  private paint(): void {
    const mesh = this.lights;
    if (!mesh) return;
    const rail = this.state.rail, n = Math.min(rail.length, this.slots.length);
    const pulse = 1 + 0.12 * Math.sin(this.t * 4);
    for (let i = 0; i < n; i++) {
      this.dummy.position.copy(this.slots[i]);
      this.dummy.scale.set(pulse, 1, pulse);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      mesh.setColorAt(i, this.tint.setHex(RUNE_FAMILY_COLOR[RUNES[rail[i]].family]));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Keys and the panel's upkeep. */
  update(dt: number): void {
    if (!this.state.open) return;
    const input = this.ctx.input;
    this.t += dt;
    if (input.rawPressed('Escape') || input.rawPressed('KeyE') || !this.inReach()) {
      this.setOpen(false);
      return;
    }
    // What the sim holds changed under the panel (a loaded game, a manual read): redraw.
    const t = this.techniques;
    const seen = `${t.runes.length}|${t.forms.length}|${this.capacity}`;
    if (seen !== this.seen) {
      this.seen = seen;
      this.touch();
    } else this.paint();
  }

  /** A new realm or a loaded game. */
  reset(): void {
    this.setOpen(false);
    this.state.tab = 0;
    this.state.rail = [];
    this.state.selected = null;
    this.view = this.build();
  }
}
