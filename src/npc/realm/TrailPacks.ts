/**
 * TrailPacks — the beast packs on the trail up to the mountain dojo, on the ground.
 *
 * The realm keeps only the day each pack was last cleared (`sim/world/trailPacks.ts`). This puts
 * a due pack on the trail when the player comes within `TRAIL_RULES.range` voxels of it, through
 * `RoadFoes`' own bodies, stats and brains (`FOES.wolf`, `FOES.boar`): each pack is a group that
 * stands its post and turns on the player, exactly as a camp's fighters at home do. There is no
 * camp, no cart and no ambush behind it, so a pack never goes for a caravan, carries nothing and
 * drops nothing.
 *
 * Bodies come from the same budget as every road foe (`ROAD_FOES.maxFoes`), and an ambush has
 * priority: a cart's party takes a pack's bodies if it needs them, and the pack waits for room.
 * The last member down reports the clear; the realm decides what it is worth (standing for a
 * disciple of the trail's school, nothing for anyone else). Nobody embodies a pack when the
 * player is away and nothing waits on one, so there is no headless case.
 *
 * No three.js here: `RoadFoes` is the `PackField`, and `tests/trailPacks.test.ts` runs this
 * against a real realm sim with a field of its own.
 */
import { dayOf } from '../../sim';
import { SCHOOLS, TRAIL_PACKS, TRAIL_RULES, packDue, packStep } from '../../sim/world';
import type { PackClear, PackFoe, WorldSim } from '../../sim/world';
import type { Cell } from '../Pathfinder';

/** Where a pack stands: the trail cell it holds and a few cells round it for its members. */
export interface PackPost {
  center: Cell;
  stand: Cell[];
}

/** The bodies, as `RoadFoes` provides them. */
export interface PackField {
  /** Body slots left in the budget every road foe shares. */
  free(): number;
  /** Is member `member` of pack `pack` on the ground right now? */
  has(pack: number, member: number): boolean;
  /** Put one member on the ground. False when there was no room or nowhere to stand. */
  spawn(pack: number, member: number, post: PackPost, kind: PackFoe): boolean;
  /** Take the pack's bodies away (the player left, or the realm says it is not there). */
  dismiss(pack: number): void;
}

export interface TrailPacksDeps {
  world(): WorldSim;
  /** The trail's feet cells, foot to gate (`landmarks.mountainDojo.trail`). Empty = no trail, no packs. */
  trail: readonly Cell[];
  field: PackField;
  /** Tell the realm a pack is cleared (`WorldBridge.packCleared`). */
  cleared(pack: number): PackClear;
  toast?(text: string, color: string): void;
}

/** Bodies go beyond this many voxels (further than they come, so a pack does not flicker at the edge). */
export const PACK_OUT = TRAIL_RULES.range + 20;

/** The post of each pack on a trail: its step, and the steps either side for its members to stand on. */
export function packPosts(trail: readonly Cell[]): PackPost[] {
  if (trail.length === 0) return [];
  return TRAIL_PACKS.map((def) => {
    const at = packStep(def, trail.length);
    const stand: Cell[] = [];
    for (const d of [0, 2, -2, 4, -4]) {
      const c = trail[Math.min(trail.length - 1, Math.max(0, at + d))];
      if (!stand.some((s) => s.x === c.x && s.z === c.z)) stand.push({ x: c.x, y: c.y, z: c.z });
    }
    const c = trail[at];
    return { center: { x: c.x, y: c.y, z: c.z }, stand };
  });
}

/** What the player is told when a pack is cleared. Standing is named only when some was paid. */
export function clearText(name: string, standing: number, school: string): string {
  const head = `TRAIL CLEARED · ${name.toUpperCase()}`;
  return standing > 0 ? `${head} · +${standing} STANDING · ${school.toUpperCase()}` : head;
}

export class TrailPacks {
  readonly posts: PackPost[];
  /** Per pack: is it on the trail (or waiting for room), and which members are down. */
  private readonly out: boolean[];
  private readonly down: boolean[][];
  private readonly order: number[] = [];
  private readonly dist: number[] = [];
  readonly stats = { mustered: 0, cleared: 0 };

  constructor(private readonly deps: TrailPacksDeps) {
    this.posts = packPosts(deps.trail);
    this.out = this.posts.map(() => false);
    this.down = this.posts.map((_, i) => TRAIL_PACKS[i].foes.map(() => false));
  }

  /** Is pack `i` out on the trail (bodies, or waiting for a slot)? */
  active(i: number): boolean {
    return !!this.out[i];
  }

  private stand(i: number): void {
    if (this.out[i]) this.deps.field.dismiss(i);
    this.out[i] = false;
    this.down[i].fill(false);
  }

  /**
   * Who gets a body: call a few times a second with where the player stands. One body a pass,
   * and the pack nearest the player first: the posts are close enough that all three can be in
   * range at once, and seven beasts do not fit a budget of six.
   */
  stream(px: number, pz: number): void {
    const { field } = this.deps;
    const S = this.deps.world().state, day = dayOf(S.minute);
    const order = this.order, dist = this.dist;
    for (let i = 0; i < this.posts.length; i++) {
      const c = this.posts[i].center;
      dist[i] = Math.hypot(c.x + 0.5 - px, c.z + 0.5 - pz);
      order[i] = i;
    }
    order.sort((a, b) => dist[a] - dist[b] || a - b);
    let placed = false;
    for (let k = 0; k < order.length; k++) {
      const i = order[k], def = TRAIL_PACKS[i];
      if (!packDue(S.wilds.packs, i, day) || dist[i] > (this.out[i] ? PACK_OUT : TRAIL_RULES.range)) {
        // Gone for its three days, or the player has left: a pack left half beaten has re-formed by the time they are back.
        if (this.out[i]) this.stand(i);
        continue;
      }
      if (!this.out[i]) {
        this.out[i] = true;
        this.stats.mustered++;
      }
      if (placed) continue;
      for (let m = 0; m < def.foes.length; m++) {
        if (this.down[i][m] || field.has(i, m)) continue;
        // No room: an ambush party that needed the slots took them first, and the pack waits.
        if (field.free() > 0) field.spawn(i, m, this.posts[i], def.foes[m]);
        placed = true;
        break;
      }
    }
  }

  /** A member is dead. The last one down clears the pack. */
  fell(pack: number, member: number): void {
    const down = this.down[pack];
    if (!down || !this.out[pack] || down[member]) return;
    down[member] = true;
    if (!down.every(Boolean)) return;
    this.out[pack] = false;
    down.fill(false);
    const r = this.deps.cleared(pack);
    if (!r.cleared) return;
    this.stats.cleared++;
    const school = SCHOOLS[TRAIL_RULES.school]?.name ?? '';
    this.deps.toast?.(clearText(TRAIL_PACKS[pack].name, r.standing, school), '#9be7a8');
  }

  /** A new realm: nothing is out. (`RoadFoes.reset` has taken the bodies.) */
  reset(): void {
    for (let i = 0; i < this.posts.length; i++) {
      this.out[i] = false;
      this.down[i].fill(false);
    }
  }
}
