/**
 * WildBuilder — BlueprintBuilder plus a ground level, organic aprons and encounter anchors, and
 * `defineSetPiece`, which runs a spec through the prefab library's own `defineBlueprint`.
 */
import { BlockId as B } from '../blocks';
import type { PlacedProp, PropRotation } from '../props/placement';
import { BlueprintBuilder, defineBlueprint, type Paint } from '../prefabs/builder';
import { CarveAir, FOOTPRINTS, Unchanged, socket, type FootprintId, type PrefabCategory, type SocketSide } from '../prefabs/schema';
import type {
  CampfireSpot, CartHitchSpot, EnemyKind, EnemySpawn, LootSpot, PieceEntry, WildernessBiome, WildernessFamily, WildernessSetPiece,
} from './schema';

const LEAVES: ReadonlySet<number> = new Set([B.PineLeaves, B.BambooLeaves, B.BlossomLeaves]);

export const entry = (side: SocketSide, offset: number, opts: { width?: number; height?: number; carts?: boolean } = {}): PieceEntry => ({
  side, offset, width: opts.width ?? 3, height: opts.height ?? 4, carts: opts.carts ?? false,
});

export class WildBuilder extends BlueprintBuilder {
  readonly enemySpawns: EnemySpawn[] = [];
  readonly lootSpots: LootSpot[] = [];
  readonly campfireSpots: CampfireSpot[] = [];
  readonly cartHitchSpots: CartHitchSpot[] = [];
  readonly propPlacements: PlacedProp[] = [];
  bossSpawn: EnemySpawn | undefined;

  /** `g` is the ground layer: the block you stand on at the edge of the piece. */
  constructor(w: number, h: number, d: number, readonly g: number) {
    super(w, h, d);
  }

  empty(x: number, y: number, z: number): boolean {
    return this.grid.inside(x, y, z) && this.get(x, y, z) >= CarveAir;
  }

  /** Set only where nothing stands yet; quietly skips cells outside the grid (canopies, vines, moss). */
  grow(x: number, y: number, z: number, paint: Paint): void {
    if (this.empty(x, y, z)) this.set(x, y, z, paint);
  }

  /** Height of the highest block of a column, or -1. */
  top(x: number, z: number): number {
    for (let y = this.h - 1; y >= 0; y--) if (this.grid.isBlock(x, y, z)) return y;
    return -1;
  }

  /**
   * Ground apron: every column where `inside` holds gets a block on the ground layer, and the
   * outermost ones a stone kerb. The outline should wander; square plots read as plots.
   */
  apron(inside: (x: number, z: number) => boolean, fill: Paint, kerb: Paint): void {
    const on = (x: number, z: number) => x >= 0 && z >= 0 && x < this.w && z < this.d && inside(x, z);
    for (let z = 0; z < this.d; z++)
      for (let x = 0; x < this.w; x++) {
        if (!on(x, z)) continue;
        const edge = !on(x - 1, z) || !on(x + 1, z) || !on(x, z - 1) || !on(x, z + 1);
        this.set(x, this.g, z, edge ? kerb : fill);
      }
  }

  // ---------------------------------------------------------------- anchors (feet cells)

  enemy(name: string, kind: EnemyKind, x: number, y: number, z: number, access: EnemySpawn['access'] = 'open'): void {
    this.spot(name, x, y, z, access);
    this.enemySpawns.push({ name, kind, x, y, z, access });
  }

  boss(name: string, kind: EnemyKind, x: number, y: number, z: number): void {
    this.spot(name, x, y, z);
    this.bossSpawn = { name, kind, x, y, z, access: 'open' };
  }

  loot(name: string, tier: LootSpot['tier'], x: number, y: number, z: number, access: LootSpot['access'] = 'open'): void {
    this.spot(name, x, y, z, access);
    this.lootSpots.push({ name, tier, x, y, z, access });
  }

  hitch(name: string, x: number, z: number, facing: SocketSide): void {
    this.spot(name, x, this.g + 1, z);
    this.cartHitchSpots.push({ name, x, y: this.g + 1, z, facing, access: 'open' });
  }

  fire(name: string, x: number, y: number, z: number): void {
    this.campfireSpots.push({ name, x, y, z });
  }

  /** (x, z) is the minimum corner of the rotated footprint, as in PlacedProp. */
  prop(propId: string, x: number, y: number, z: number, rot: PropRotation = 0, variant?: string): void {
    this.propPlacements.push(variant === undefined ? { propId, x, y, z, rot } : { propId, x, y, z, rot, variant });
  }

  // ---------------------------------------------------------------- finishing

  private held(): Set<number> {
    const g = this.grid, held = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || held.has(g.index(x, y, z))) return;
      held.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let y = 0; y <= this.g; y++) for (let z = 0; z < this.d; z++) for (let x = 0; x < this.w; x++) push(x, y, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
    }
    return held;
  }

  /** Remove whatever hangs in the air. Ruins call it after a collapse; loose leaves always go. */
  dropLoose(which: (block: number) => boolean = () => true): void {
    const held = this.held();
    this.grid.forEach((x, y, z, c) => {
      if (c < CarveAir && which(c) && !held.has(this.grid.index(x, y, z))) this.set(x, y, z, Unchanged);
    });
  }

  finish(): void {
    this.dropLoose((c) => LEAVES.has(c));
    // Over its apron the piece owns the whole column, so no hillside or stray branch pokes in.
    for (let z = 0; z < this.d; z++)
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, this.g, z) === Unchanged) continue;
        for (let y = this.g + 1; y < this.h; y++) if (this.get(x, y, z) === Unchanged) this.set(x, y, z, CarveAir);
      }
  }
}

export interface SetPieceSpec {
  id: string;
  name: string;
  family: WildernessFamily;
  category: PrefabCategory;
  footprint: FootprintId;
  /** Layers below ground. The world's ground is y = 8, so at most 7. Default 0. */
  groundY?: number;
  /** Room to build in; the finished grid is trimmed to one layer above the highest voxel. */
  height: number;
  biomes: readonly WildernessBiome[];
  entries: readonly PieceEntry[];
  upgradeTo?: string;
  build(b: WildBuilder): void;
}

/** Everything but `swappableWith`, which only the whole catalog can answer. */
export type DraftSetPiece = Omit<WildernessSetPiece, 'swappableWith'>;

export function defineSetPiece(spec: SetPieceSpec): DraftSetPiece {
  const f = FOOTPRINTS[spec.footprint], groundY = spec.groundY ?? 0;
  const w = new WildBuilder(f.w, spec.height, f.d, groundY);
  spec.build(w);
  w.finish();
  // Declared height is only headroom to build in: trim the sky off, keeping one clear layer.
  let top = 0;
  w.grid.forEach((x, y, z) => { if (w.grid.isBlock(x, y, z)) top = y; });
  const height = Math.min(spec.height, top + 2);
  const base = defineBlueprint({
    id: spec.id,
    name: spec.name,
    footprint: spec.footprint,
    height,
    placement: 'surface',
    category: spec.category,
    // The middle 3 x 4 of every entry is a standard socket, so roads and prefabs snap to it.
    sockets: spec.entries.map((e) => socket(e.side, e.offset, 'arch', groundY + 1)),
    build(b) {
      b.grid.cells.set(w.grid.cells.subarray(0, b.grid.cells.length));
      b.spots.push(...w.spots);
      b.fixtures.push(...w.fixtures);
    },
  });
  return {
    ...base,
    family: spec.family,
    groundY,
    biomes: spec.biomes,
    entries: spec.entries,
    enemySpawns: w.enemySpawns,
    ...(w.bossSpawn ? { bossSpawn: w.bossSpawn } : {}),
    lootSpots: w.lootSpots,
    campfireSpots: w.campfireSpots,
    cartHitchSpots: w.cartHitchSpots,
    propPlacements: w.propPlacements,
    ...(spec.upgradeTo ? { upgradeTo: spec.upgradeTo } : {}),
  };
}
