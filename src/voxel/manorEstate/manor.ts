/** The Noble Manor Estate blueprint: shell, interior and grounds drawn into one 49 x 49 prefab. */
import { BlueprintBuilder, measureCost } from '../prefabs/builder';
import { CarveAir, socket, type FootprintId, type PrefabBlueprint } from '../prefabs/schema';
import { MANOR_HEIGHT, MANOR_SIZE, MID } from './plan';
import { buildGrounds } from './grounds';
import { buildInterior } from './interior';
import { buildShell } from './shell';

/** The estate has a plot size of its own; nothing in the shared catalog swaps with it. */
export const MANOR_FOOTPRINT = `MANOR_${MANOR_SIZE}x${MANOR_SIZE}` as unknown as FootprintId;

function build(): PrefabBlueprint {
  const b = new BlueprintBuilder(MANOR_SIZE, MANOR_HEIGHT, MANOR_SIZE);
  buildShell(b);
  buildInterior(b);
  buildGrounds(b);
  const gate = socket('S', MID, 'arch');
  b.fill(MID - 1, 1, MANOR_SIZE - 1, MID + 1, 4, MANOR_SIZE - 1, CarveAir);
  b.sealVoids();
  return {
    id: 'noble_manor_estate',
    name: 'Noble Manor Estate',
    footprint: MANOR_FOOTPRINT,
    dims: { x: MANOR_SIZE, y: MANOR_HEIGHT, z: MANOR_SIZE },
    placement: 'surface',
    category: 'home',
    sockets: [gate],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
  };
}

export const nobleManorEstate: PrefabBlueprint = build();
