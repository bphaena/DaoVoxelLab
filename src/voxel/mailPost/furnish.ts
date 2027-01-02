/** Where the furniture stands, in local blueprint space. Pure data. */
import type { PropRotation } from '../props/placement';
import { APRON, HALL, LOFT } from './plan';

/** x / z are the minimum corner of the prop's TURNED footprint, y the surface it stands on. */
export interface PostProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  /** 0 faces south, 1 west, 2 north, 3 east. */
  rot: PropRotation;
  variant?: string;
  /** Which one it is, for gameplay lookups; absent on plain decor. */
  tag?: string;
  /** Building pass that brought it in. */
  pass: 2 | 3;
}

const placer = (pass: 2 | 3) => (propId: string, x: number, y: number, z: number, rot: PropRotation = 0, tag?: string): PostProp =>
  (tag === undefined ? { propId, x, y, z, rot, pass } : { propId, x, y, z, rot, tag, pass });
const inside = placer(2), outside = placer(3);
const H = HALL + 1, L = LOFT + 1, A = APRON + 1;

export const POST_PROP_PLACEMENTS: readonly PostProp[] = [
  // Behind the counter: a wall of letter racks, the sealing desk under the west window.
  ...[3, 6, 9, 12].map((x, i) => inside('parcel_sorting_rack', x, H, 3, 0, `parcel_rack_${i + 1}`)),
  inside('wax_seal_writing_desk', 3, H, 5, 3, 'sealing_desk'),
  inside('wooden_stool', 5, H, 6),
  // On the counter and in the lobby.
  inside('wooden_crate', 4, H + 1, 8),
  inside('tied_mailbag_stack', 3, H, 10, 0, 'mailbags_lobby'),
  // Courier nook.
  inside('carved_bed', 18, H, 3, 0, 'courier_cot'),
  inside('small_table', 19, H, 5),
  inside('storage_barrel', 19, H, 8),
  // Pigeon loft: three coops with their backs to the north wall, grain and a sack of outgoing post.
  ...[5, 8, 11].map((x, i) => inside('wooden_pigeon_coop', x, L, 4, 0, `coop_${i + 1}`)),
  inside('storage_barrel', 5, L, 10, 0, 'grain'),
  inside('wooden_crate', 17, L, 10),
  // Veranda and apron.
  outside('town_mailbox_post', 14, A, 18, 0, 'mailbox'),
  outside('tied_mailbag_stack', 3, H, 13, 0, 'mailbags_outgoing'),
  outside('wooden_crate', 6, H, 13),
  outside('notice_board_prop', 15, H, 13, 0, 'notice_board'),
];
