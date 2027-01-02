/** Puts the manor in a world: voxels, then its furniture turned to match. Pure logic. */
import type { Vec3i } from '../../types';
import { frameAt, type DoorAt, type DoorSize, type DoorStyle } from '../doors/doorways';
import { OUTWARD, localToWorld, stampBlueprint, type PlacedPrefab, type PrefabStamp, type StampOptions } from '../prefabs/place';
import type { PaletteSource } from '../prefabs/palette';
import { rotateSide, type LocalCell, type PrefabBlueprint, type Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import type { PlacedProp, PropRotation } from '../props/placement';
import type { MicroPropDef } from '../props/schema';
import { MANOR_PROP_PLACEMENTS, type ManorProp } from './furnish';
import { nobleManorEstate } from './manor';
import { MANOR_PROPS } from './props';
import { MANOR_ANCHORS, MANOR_DOORWAYS, MANOR_ROOMS, type ManorAnchor, type ManorAnchors, type ManorBox, type ManorRoom } from './rooms';

/** A world-space prop seed: `PropField` takes it as it is once the pack's own props are in the catalog. */
export type PlacedManorProp = PlacedProp & { tag: string };

/** A door for the door field: pass `at` on as it is. */
export interface ManorDoor {
  id: string;
  at: DoorAt;
  size: DoorSize;
  style: DoorStyle;
}

export interface ManorStamp {
  stamp: PrefabStamp;
  /** In world space, facings turned with the building. */
  anchors: ManorAnchors;
  rooms: ManorRoom[];
  doors: ManorDoor[];
  props: PlacedManorProp[];
}

export const getManor = (): PrefabBlueprint => nobleManorEstate;

const OWN = new Map(MANOR_PROPS.map((p) => [p.id, p]));
/** A prop used in the manor: one of the pack's own, or the shared catalog's. */
export const getManorProp = (id: string): MicroPropDef => OWN.get(id) ?? getProp(id);

/** Turn and shift a prop placed in local blueprint space. */
function propToWorldSeed(placed: PlacedPrefab, p: ManorProp): PlacedManorProp {
  const { w: fw, d: fd } = getManorProp(p.propId).footprintVoxels;
  const w = p.rot % 2 === 0 ? fw : fd, d = p.rot % 2 === 0 ? fd : fw;
  const { x: W, z: D } = placed.blueprint.dims;
  const [x, z] = [
    [p.x, p.z],
    [D - p.z - d, p.x],
    [W - p.x - w, D - p.z - d],
    [p.z, W - p.x - w],
  ][placed.rotation];
  const seed: PlacedManorProp = {
    propId: p.propId,
    x: placed.origin.x + x,
    y: placed.origin.y + p.y,
    z: placed.origin.z + z,
    rot: ((p.rot + placed.rotation) % 4) as PropRotation,
    tag: p.tag ?? '',
  };
  if (p.variant !== undefined) seed.variant = p.variant;
  return seed;
}

export const manorProps = (placed: PlacedPrefab): PlacedManorProp[] => MANOR_PROP_PLACEMENTS.map((p) => propToWorldSeed(placed, p));

const turnCell = (placed: PlacedPrefab, c: LocalCell): LocalCell => localToWorld(placed, c.x, c.y, c.z);
const turn = <A extends ManorAnchor>(placed: PlacedPrefab, a: A): A => ({ ...a, ...turnCell(placed, a), facing: rotateSide(a.facing, placed.rotation) });
function turnBox(placed: PlacedPrefab, b: ManorBox): ManorBox {
  const p = turnCell(placed, b.min), q = turnCell(placed, b.max);
  return { min: { x: Math.min(p.x, q.x), y: p.y, z: Math.min(p.z, q.z) }, max: { x: Math.max(p.x, q.x), y: q.y, z: Math.max(p.z, q.z) } };
}

export function manorAnchors(placed: PlacedPrefab): ManorAnchors {
  const A = MANOR_ANCHORS, t = (a: ManorAnchor): ManorAnchor => turn(placed, a);
  return { arrival: t(A.arrival), gate: t(A.gate), bridge: t(A.bridge), hallDoor: t(A.hallDoor), audience: t(A.audience), stairs: t(A.stairs), balcony: t(A.balcony), attendants: A.attendants.map(t) };
}

export function manorRooms(placed: PlacedPrefab): ManorRoom[] {
  return MANOR_ROOMS.map((r) => {
    const s = r.stewardAnchors;
    return {
      ...r,
      bounds: turnBox(placed, r.bounds),
      enter: turn(placed, r.enter),
      stewardAnchors: {
        candleSpots: s.candleSpots.map((c) => ({ ...turn(placed, c), lamp: turnCell(placed, c.lamp) })),
        diningServiceSpots: s.diningServiceSpots.map((c) => turn(placed, c)),
        tidyZone: turnBox(placed, s.tidyZone),
        bedSpots: s.bedSpots.map((c) => turn(placed, c)),
        hearthSpot: s.hearthSpot && turn(placed, s.hearthSpot),
      },
    };
  });
}

/** The doors the manor's framed doorways take, measured off the stamped voxels. */
function manorDoors(world: Parameters<typeof stampBlueprint>[0], placed: PlacedPrefab): ManorDoor[] {
  return MANOR_DOORWAYS.map((d) => {
    const c = turnCell(placed, d), step = OUTWARD[rotateSide(d.inward, placed.rotation)];
    const f = frameAt(world, c.x, c.y, c.z, step.x, step.z);
    if (!f) throw new Error(`the manor's doorway '${d.id}' is not framed`);
    return { id: d.id, at: { x: f.x, y: f.y, z: f.z, rot: f.rot }, size: f.width === 3 ? '3x4' : '4x5', style: d.style };
  });
}

/**
 * Stamp the manor with its lowest step at `origin.y`, optionally in a region's palette. Register the
 * result with `registerStamp(registry, world, manor.stamp)` to make it hammer-repairable.
 */
export function stampManor(world: Parameters<typeof stampBlueprint>[0], origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): ManorStamp {
  const opts: StampOptions = palette === undefined ? {} : { remap: palette };
  const stamp = stampBlueprint(world, nobleManorEstate, origin, rotation, opts);
  return { stamp, anchors: manorAnchors(stamp), rooms: manorRooms(stamp), doors: manorDoors(world, stamp), props: manorProps(stamp) };
}
