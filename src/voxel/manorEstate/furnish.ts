/** Where the furniture stands, in local blueprint space. Pure data. */
import type { PropRotation } from '../props/placement';
import { COURT, HALL, SUITE, WING } from './plan';

/** x / z are the minimum corner of the prop's TURNED footprint, y the surface it stands on. */
export interface ManorProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  /** 0 faces south, 1 west, 2 north, 3 east. */
  rot: PropRotation;
  variant?: string;
  /** Which one it is, for gameplay lookups; absent on plain decor. */
  tag?: string;
}

const prop = (propId: string, x: number, y: number, z: number, rot: PropRotation = 0, tag?: string): ManorProp =>
  (tag === undefined ? { propId, x, y, z, rot } : { propId, x, y, z, rot, tag });
const H = HALL + 1, S = SUITE + 1, W = WING + 1;

const HALL_PROPS: readonly ManorProp[] = [
  prop('imperial_throne', 22.5, H + 1, 5, 0, 'seat_of_honour'),
  prop('bonsai_stand', 20, H + 1, 5),
  prop('bonsai_stand', 27, H + 1, 5),
  ...[14, 32].flatMap((x, side) => [6, 11].flatMap((z, i) => [
    prop('tavern_banquet_table', x, H, z, 1, `banquet_table_${side * 2 + i + 1}`),
    ...[z, z + 2].flatMap((sz) => [prop('wooden_stool', x - 1, H, sz + 0.5), prop('wooden_stool', x + 3, H, sz + 0.5)]),
  ])),
  // Service annex.
  prop('wine_jar_rack', 8, H, 4, 3),
  prop('bakery_bread_rack', 8, H, 8, 3),
  prop('storage_barrel', 8, H, 11),
  prop('small_table', 8, H, 12),
  prop('small_table', 8, H, 13),
];

const SUITE_PROPS: readonly ManorProp[] = [
  // Landing and study.
  prop('scroll_bookshelf', 30, S, 4, 3),
  prop('scroll_bookshelf', 30, S, 11, 3),
  prop('magistrate_desk', 32, S, 11, 2, 'study_desk'),
  prop('wooden_stool', 33.5, S, 13),
  // Bedchamber.
  prop('canopy_bed', 21, S, 4, 0, 'master_bed'),
  prop('wooden_wardrobe', 16, S, 4),
  prop('small_table', 19.75, S, 4),
  prop('small_table', 24.25, S, 4),
  prop('bonsai_stand', 27, S, 4),
  prop('tea_table_set', 16, S, 11.5, 0, 'tea_table'),
  prop('meditation_mat', 26, S, 11.5),
  // Dressing room.
  prop('wooden_wardrobe', 9, S, 4),
  prop('wooden_wardrobe', 12, S, 4),
  prop('treasury_chest', 9, S, 7, 3, 'strongbox'),
  prop('privacy_screen', 9, S, 13, 2),
  prop('small_table', 9, S, 10),
  prop('wooden_stool', 10, S, 10),
  // Balcony: a tea table at the sunset end.
  prop('tea_table_set', 9, S, 15),
  prop('bonsai_stand', 38, S, 15),
];

const WING_PROPS: readonly ManorProp[] = [
  // Kitchen.
  prop('kitchen_range', 3, W, 27, 3, 'kitchen_range'),
  prop('bakery_bread_rack', 8, W, 24),
  prop('small_table', 9, W, 30),
  prop('small_table', 10, W, 30),
  prop('storage_barrel', 6, W, 24),
  // Pantry.
  prop('wine_jar_rack', 3, W, 33, 3),
  prop('crate_and_barrel_stack', 3, W, 37),
  prop('wine_jar_rack', 6.5, W, 37, 0),
  prop('storage_barrel', 3, W, 32),
  prop('storage_barrel', 4, W, 32),
  prop('wooden_crate', 10, W, 32),
  prop('wooden_crate', 9, W, 32),
  prop('wooden_crate', 10, W + 1, 32),
  // Steward quarters.
  prop('bunk_bed', 44, W, 24, 1, 'bunk_1'),
  prop('bunk_bed', 44, W, 28, 1, 'bunk_2'),
  prop('wooden_wardrobe', 39, W, 24),
  prop('small_table', 41, W, 27),
  prop('wooden_stool', 42, W, 27),
  prop('wooden_stool', 41, W, 26),
  prop('wooden_crate', 45, W, 27),
  prop('small_table', 38, W, 30),
  // Armory.
  prop('weapon_rack', 45, W, 34, 1, 'weapon_rack_1'),
  prop('weapon_rack', 42, W, 38, 2, 'weapon_rack_2'),
  ...[38, 40].map((x, i) => prop('armor_stand', x, W, 37, 2, `armor_stand_${i + 1}`)),
  prop('armor_stand', 44, W, 32, 1, 'armor_stand_3'),
  prop('wooden_crate', 38, W, 32),
];

/** Everything under a roof. */
export const MANOR_INTERIOR_PROPS: readonly ManorProp[] = [...HALL_PROPS, ...SUITE_PROPS, ...WING_PROPS];
/** Everything in the open: garden, pond and street front. */
export const MANOR_GROUNDS_PROPS: readonly ManorProp[] = [
  // Pond: lanterns in its four cut corners, lotus and koi either side of the bridge.
  ...[18, 29].flatMap((x) => [27, 32].map((z) => prop('stone_garden_lantern', x, COURT + 1, z))),
  prop('koi_lotus_bed', 18, COURT, 29),
  prop('koi_lotus_bed', 27, COURT, 29, 2),
  // Street front: the lion with the ball in the east, the lioness with her cub in the west.
  { ...prop('guardian_lion', 15, 4, 45, 0, 'lion_west'), variant: 'cub' },
  prop('guardian_lion', 32, 4, 45, 0, 'lion_east'),
  prop('stone_garden_lantern', 12, 2, 45),
  prop('stone_garden_lantern', 35, 2, 45),
];
export const MANOR_PROP_PLACEMENTS: readonly ManorProp[] = [...MANOR_INTERIOR_PROPS, ...MANOR_GROUNDS_PROPS];
