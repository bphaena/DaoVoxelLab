/**
 * RaidAlerts — the player-facing side of an alarm: the structured alert the HUD draws its
 * compass marker and edge arrow from, the alarm bell, and the note left when a time skip
 * settles a raid the player walked away from.
 *
 * Reads the sim, never changes it. Shaped for more than today's one town: an alert is
 * `{ kind, label, x, y, z }` and the compass takes a list, so a road ambush or a second town is
 * another entry, not another code path.
 */
import type { CompassMarker, GameContext, VillageAlert, VillageHudState } from '../types';
import type { RaidState, SimEvent } from '../sim';
import type { VillageRuntime } from './VillageRuntime';
import { BellSchedule, bellVolume, raidSettledLine, raidSettledToast } from './alarmMath';

export class RaidAlerts {
  private readonly bell = new BellSchedule();
  /** The raid under way, held by reference: once it ends, its final tallies are still on it. */
  private raid: RaidState | null = null;
  private readonly alert: VillageAlert = { kind: 'raid', label: '', x: 0, y: 0, z: 0 };
  private readonly alarm: CompassMarker = { id: 'alarm', kind: 'alarm', label: '', x: 0, z: 0 };
  private readonly spots = new Map<string, { x: number; y: number; z: number }>();

  constructor(
    private readonly ctx: GameContext,
    private readonly runtime: VillageRuntime,
    /** `alert` is this town's own; `compass` may be the list every town's markers share. */
    private readonly hud: Pick<VillageHudState, 'alert' | 'compass'>,
    /** Write one line into the Chronicle. */
    private readonly chronicle: (text: string, lost: boolean) => void,
    /** False in a realm, which puts every settlement on the compass itself. */
    townMarker = true,
  ) {
    this.alarm.id = `alarm:${runtime.manifest.id}`;
    // The town itself is always on the compass: its plaza, under the layout's own name for it.
    const plaza = runtime.sim.layout.places.find((p) => p.id === 'plaza');
    if (plaza && townMarker) hud.compass.push({ id: 'town', kind: 'town', label: plaza.name, x: plaza.x + 0.5, z: plaza.z + 0.5 });
  }

  /** The realm was rerolled: whatever raid was under way is gone with the old sim. */
  reset(): void {
    this.raid = null;
    this.hud.alert = null;
    const at = this.hud.compass.indexOf(this.alarm);
    if (at >= 0) this.hud.compass.splice(at, 1);
  }

  /** Once a frame: keep `hud.alert` / `hud.compass` in step with the sim and toll the bell. */
  update(dt: number): void {
    const hud = this.hud;
    const raid = this.runtime.sim.state.cave.raid;
    if (raid !== this.raid) {
      this.raid = raid;
      const at = hud.compass.indexOf(this.alarm);
      if (!raid) {
        hud.alert = null;
        if (at >= 0) hud.compass.splice(at, 1);
      } else {
        const place = this.runtime.sim.layout.places.find((p) => p.id === raid.target);
        const spot = this.spotOf(raid.target);
        const a = this.alert;
        a.kind = 'raid';
        a.label = place?.name ?? 'granary';
        a.x = spot.x;
        a.y = spot.y;
        a.z = spot.z;
        hud.alert = a;
        this.alarm.label = a.label;
        this.alarm.x = a.x;
        this.alarm.z = a.z;
        if (at < 0) hud.compass.push(this.alarm);
      }
    }
    if (this.bell.update(dt, raid ? raid.id : null)) {
      const p = this.ctx.player.state.position, a = this.alert;
      this.ctx.audio.play('alarmBell', bellVolume(Math.hypot(p.x - a.x, p.z - a.z)));
    }
  }

  /**
   * A raid ended during a time skip. If it is the one that was under way when the player pressed
   * N, say how it went (banner + Chronicle line, from the sim's own tallies) and return true;
   * otherwise leave it to the usual banners.
   */
  settled(e: Extract<SimEvent, { type: 'raidEnded' }>): boolean {
    const raid = this.raid;
    if (!raid || raid.id !== e.id) return false;
    const place = this.runtime.sim.layout.places.find((p) => p.id === e.target)?.name ?? 'granary';
    const lost = e.stolen > 0;
    this.ctx.hud?.toast(raidSettledToast(e.slain, raid.stolenBread, raid.stolenGrain), lost ? '#ff9d88' : '#9be7a8');
    this.chronicle(raidSettledLine(place, e.slain, raid.stolenBread, raid.stolenGrain), lost);
    return true;
  }

  /** Where an alarm on this place points: the middle of its footprint, at the roofline. */
  private spotOf(id: string): { x: number; y: number; z: number } {
    let spot = this.spots.get(id);
    if (spot) return spot;
    const place = this.runtime.sim.layout.places.find((p) => p.id === id);
    const prefab = place ? this.ctx.voxel.prefabs.prefabs.find((q) => q.kind === 'structure' && q.name === place.name) : undefined;
    if (place?.rect && prefab) spot = { x: (place.rect.x0 + place.rect.x1 + 1) / 2, y: prefab.max.y + 1, z: (place.rect.z0 + place.rect.z1 + 1) / 2 };
    else if (place) spot = { x: place.x + 0.5, y: this.ctx.world.surfaceY(place.x, place.z) + 3, z: place.z + 0.5 };
    else spot = { x: 0, y: 0, z: 0 };
    this.spots.set(id, spot);
    return spot;
  }
}
