/**
 * Doors as the furniture field knows them: a shut pair of plank leaves the size of the doorway.
 *
 * The field keeps each door's books through this prop (shattered by a blast, restored by the
 * Repair Hammer or the Village Builders, listed in a save). It is never solid: a door writes no
 * Barrier cell, its leaves collide through the door field. The static prop renderer skips the
 * `door` category; these leaves are drawn only when no door art pack is installed.
 */
import { defineProp, type MicroGrid } from '../schema';
import * as C from '../palette';

/** Two plank leaves meeting in the middle: dark stiles and rails, an iron ring on each. */
const leaves = (w: number, h: number) => (g: MicroGrid): void => {
  const half = w / 2;
  g.box(0, 0, 0, w - 1, h - 1, 0, C.TIMBER);
  for (const x of [0, half - 1, half, w - 1]) g.box(x, 0, 0, x, h - 1, 0, C.WALNUT);
  for (const y of [0, Math.floor(h / 2), h - 1]) g.box(0, y, 0, w - 1, y, 0, C.WALNUT);
  for (const x of [half - 2, half + 1]) g.face(x, Math.floor(h / 2) - 2, 0, '+z', C.IRON);
  // Hinge straps at the jambs.
  for (const y of [1, h - 2]) for (const x of [0, w - 1]) g.face(x, y, 0, '+z', C.IRON_DARK);
};

export const swingDoor = defineProp({
  id: 'swing_door',
  name: 'Door',
  category: 'door',
  solid: false,
  dims: { x: 12, y: 16, z: 1 },
  build: leaves(12, 16),
});

export const swingDoorTall = defineProp({
  id: 'swing_door_tall',
  name: 'Tall Door',
  category: 'door',
  solid: false,
  dims: { x: 16, y: 20, z: 1 },
  build: leaves(16, 20),
});

export const DOOR_PROPS = [swingDoor, swingDoorTall];
