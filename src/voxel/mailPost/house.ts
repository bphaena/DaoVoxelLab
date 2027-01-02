/** The Post House blueprint: shell, interior and grounds drawn into one 23 x 19 prefab. */
import { BlueprintBuilder, measureCost } from '../prefabs/builder';
import { socket, type FootprintId, type PrefabBlueprint } from '../prefabs/schema';
import { buildGrounds } from './grounds';
import { buildInterior } from './interior';
import { MID, POST_D, POST_HEIGHT, POST_W } from './plan';
import { buildShell } from './shell';

/** The Post House has a plot size of its own; nothing in the shared catalog swaps with it. */
export const POST_FOOTPRINT = `POST_${POST_W}x${POST_D}` as unknown as FootprintId;

/** 1 = bare structure, 2 = with what is built into the rooms, 3 = finished. */
export type PostPass = 1 | 2 | 3;

export function drawPostHouse(pass: PostPass = 3): PrefabBlueprint {
  const b = new BlueprintBuilder(POST_W, POST_HEIGHT, POST_D);
  buildShell(b);
  if (pass >= 2) buildInterior(b);
  if (pass >= 3) buildGrounds(b);
  b.sealVoids();
  return {
    id: 'town_post_house',
    name: 'Town Post House',
    footprint: POST_FOOTPRINT,
    dims: { x: POST_W, y: POST_HEIGHT, z: POST_D },
    placement: 'surface',
    category: 'civic',
    sockets: [socket('S', MID, 'arch')],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
  };
}

export const townPostHouse: PrefabBlueprint = drawPostHouse();
