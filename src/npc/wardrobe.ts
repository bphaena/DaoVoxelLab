/**
 * Wardrobe — who wears what, by town, role and (rarely) by name.
 *
 * Pure data and logic, no three.js / DOM imports. The clothes are the entity pack's wearables
 * (`src/voxel/entities/catalog`), recoloured per town through their swatches; the avatar code
 * (`wardrobeParts.ts`) merges them into a villager's own limb meshes. Clothing is cosmetic: it
 * changes nothing in the sim.
 *
 * Lookup order: the person's own entry in their town, then the town's entry for the role, then
 * the role default. A town that is not listed here gets the role defaults, so a third or a tenth
 * town is dressed the moment it exists, and gains its own look by adding one entry to `WARDROBES`.
 */
import type { Role } from '../sim/types';
import { SWATCHES, getWearable, type Swatch, type SwatchId } from '../voxel/entities/catalog';
import { BACK_AT, HAND_AT, WAIST_Y } from '../voxel/entities/catalog/body';
import * as P from '../voxel/entities/palette';
import { gearWearable, getGear } from '../voxel/gear/catalog';
import { FACES, type BoneDef, type Cell, type Sculpt, type SocketId, type Vec3, type WearableDef } from '../voxel/entities/schema';

// ============================================================================ tints

/** A recolouring: every cell painted `from` is painted `to` instead (sRGB hex). */
export type Tint = readonly (readonly [from: number, to: number])[];

/** Recut one of the pack's cloths in other colours: only the swatch entries given change. */
export function recut(cloth: SwatchId, to: Partial<Swatch>): Tint {
  const from: Swatch = SWATCHES[cloth];
  const out: [number, number][] = [];
  for (const k of Object.keys(to) as (keyof Swatch)[]) {
    const c = to[k];
    if (c !== undefined && c !== from[k]) out.push([from[k], c]);
  }
  return out;
}

const tintKey = (tint: Tint | undefined): string => (tint && tint.length ? tint.map(([a, b]) => `${a.toString(16)}>${b.toString(16)}`).join(',') : '');

const tintedBones = new WeakMap<BoneDef, Map<string, BoneDef>>();

/** The same bone with the tint applied to every cell and decal of its sculpt. Cached. */
function tintBone(bone: BoneDef, tint: Tint, key: string): BoneDef {
  const sculpt = bone.sculpt;
  if (!sculpt) return bone;
  let byTint = tintedBones.get(bone);
  if (!byTint) tintedBones.set(bone, (byTint = new Map()));
  let out = byTint.get(key);
  if (!out) {
    const map = new Map(tint);
    const dye = (cell: Cell | undefined): void => {
      if (cell) cell.color = map.get(cell.color) ?? cell.color;
    };
    out = {
      ...bone,
      sculpt: (s: Sculpt) => {
        sculpt(s);
        s.forEach((x, y, z, cell) => {
          dye(cell);
          for (let face = 0; face < FACES.length; face++) dye(s.facePaint(x, y, z, face));
        });
      },
    };
    byTint.set(key, out);
  }
  return out;
}

const tintedWearables = new Map<string, WearableDef>();

/** A wearable in another colourway: same id, slot and sockets, recoloured bones. Cached. */
export function tintWearable(def: WearableDef, tint: Tint | undefined): WearableDef {
  const key = tintKey(tint);
  if (!tint || key === '') return def;
  const id = `${def.id}|${key}`;
  let out = tintedWearables.get(id);
  if (!out) {
    out = { ...def, pieces: def.pieces.map((p) => ({ socket: p.socket, bones: p.bones.map((b) => tintBone(b, tint, key)) })) };
    tintedWearables.set(id, out);
  }
  return out;
}

// ============================================================================ outfits

/** One worn piece: a wearable id from the entity pack, optionally recoloured. */
export interface Garment {
  id: string;
  tint?: Tint;
}

/**
 * Parts of the avatar's own role costume to leave off. A head wearable always replaces the role
 * hat and an outfit always replaces the role tunic, so these are only for what gear cannot
 * decide: a face that should be clean-shaven, or a bare head.
 */
export type Strip = 'hat' | 'beard';

export interface Outfit {
  wear: readonly Garment[];
  strip?: readonly Strip[];
}

export interface TownWardrobe {
  /** The settlement's display name (`VillageSim.name`). Matched ignoring case, spaces and punctuation. */
  town: string;
  roles: Partial<Record<Role, Outfit>>;
  /** By full villager name. Replaces the role outfit whole. */
  people?: Readonly<Record<string, Outfit>>;
}

/** The avatar's own role costume, untouched. */
export const PLAIN: Outfit = { wear: [] };

const wear = (...items: (string | Garment)[]): Outfit => ({ wear: items.map((g) => (typeof g === 'string' ? { id: g } : g)) });
const dyed = (id: string, tint: Tint): Garment => ({ id, tint });
const linen = (to: Partial<Swatch>): Garment => dyed('peasant_linen', recut('peasant_linen', to));
const apron = (to: Partial<Swatch>, more: Tint = []): Garment => dyed('blacksmith_apron', [...recut('blacksmith_apron', to), ...more]);

// ---------------------------------------------------------------------------- colourways

/** Emerald Hollow: undyed linen and straw; each trade keeps its own colour in the cloth. */
const RUSSET_LINEN = linen({ main: 0xa5492d, shade: 0x77301e, lining: 0xe8dcc0, accent: 0x8a5a33 });
const SLATE_LINEN = linen({ main: 0x5f7a9a, shade: 0x435a76, trim: 0x2a323e, lining: 0xd8c27a, accent: 0x7890ad });
const OCHRE_LINEN = linen({ main: 0xe0862e, shade: 0xb5651c, trim: 0xf5c832, lining: 0xeee4cb, accent: 0xf0a04a });

/** Redstone Gorge: soot, ash, iron and rust. */
const SOOT = 0x3d3a3c;
const SOOT_DARK = 0x29272a;
const ASH = 0x8f8a80;
const OXBLOOD = 0x7c1f1c;
const EMBER = 0xe8833c;

const SOOT_LINEN = linen({ main: SOOT, shade: SOOT_DARK, trim: 0x1e1c1f, lining: 0xa8452c, accent: 0x57514d });
const CLAY_LINEN = linen({ main: 0x8a6a50, shade: 0x664c39, trim: 0x3a2e28, lining: ASH, accent: 0x6e5a4a });
const CHAR_LINEN = linen({ main: 0x5e4a3e, shade: 0x43342b, trim: 0x2a221e, lining: ASH, accent: 0x7a4a34 });
/** Scorched black leather with iron rivets. */
const FORGE_APRON = apron({ main: 0x40322b, shade: 0x261d19, trim: 0x5d4b40, lining: 0x6e6a62, accent: P.STEEL });
/** A mason's canvas apron, grey with stone dust. */
const MASON_APRON = apron({ main: 0x8c8478, shade: 0x6a645a, trim: 0xa8a094, lining: 0x5a5550, accent: P.IRON });
/** The innkeeper's green, gone dull in the smoke, as a taproom apron. */
const TAPROOM_APRON = apron({ main: 0x4f6a52, shade: 0x38503c, trim: 0x6f8a70, lining: ASH, accent: P.IRON });
/** The Forge-Matron's coat: oxblood, hemmed in iron, with a steel rank badge where the Elder wears gold. */
const IRON_COAT = dyed('magistrate_coat', [
  ...recut('magistrate_coat', { main: OXBLOOD, trim: P.IRON_DARK, lining: ASH, accent: P.STEEL }),
  [P.JADE_LIGHT, EMBER],
]);
/** Her hair, dressed high and pinned with iron instead of gold. */
const IRON_PINS = dyed('princess_crown', [
  [P.HAIR, 0xb9b6ae], [P.GOLD, P.IRON], [P.GOLD_LIGHT, P.STEEL], [P.SCARLET, P.RUST], [0xffb0c4, EMBER], [P.JADE_LIGHT, P.STEEL_LIGHT],
]);
const SOOT_CLOAK = dyed('sect_cloak', [[P.JADE_DARK, SOOT], [P.CREAM, P.IRON], [P.JADE_LIGHT, P.RUST], [P.GOLD, P.STEEL]]);
const OXBLOOD_CLOAK = dyed('sect_cloak', [[P.JADE_DARK, OXBLOOD], [P.CREAM, P.IRON_DARK], [P.JADE_LIGHT, P.STEEL], [P.GOLD, P.STEEL]]);
const GORGE_WATCH: readonly Garment[] = [{ id: 'iron_guard_helm' }, { id: 'halberd' }];

/** Weapons of the gear pack, held as a look: what a villager does with one is still their brain's. */
const WATCH_SPEAR = 'spear:iron';
/** Master Shen's Bo Staff. */
export const DOJO_MASTER: Outfit = wear('staff:wood_bronze');

// ---------------------------------------------------------------------------- the table

/** What a role wears in a town with no entry of its own. */
export const ROLE_DEFAULTS: Partial<Record<Role, Outfit>> = {
  chief: wear('magistrate_coat'),
  blacksmith: wear('blacksmith_apron'),
  farmer: wear('bamboo_douli', 'peasant_linen'),
  woodcutter: wear('peasant_linen'),
  miner: wear('peasant_linen'),
  builder: wear('peasant_linen'),
};

export const WARDROBES: readonly TownWardrobe[] = [
  {
    town: 'Emerald Hollow',
    roles: {
      chief: wear('magistrate_coat', 'scholar_cap'),
      blacksmith: wear('blacksmith_apron'),
      farmer: wear('bamboo_douli', 'peasant_linen'),
      woodcutter: wear(RUSSET_LINEN),
      miner: wear(SLATE_LINEN),
      builder: wear(OCHRE_LINEN),
      // The Hollow's watch carries the Forge's own work: a Forged Iron Red-Tassel Spear.
      guard: wear(WATCH_SPEAR),
      // Scribe, baker and innkeeper keep the costume they have always worn.
    },
    people: {
      'Captain Yue Feng': wear('sect_cloak', WATCH_SPEAR),
    },
  },
  {
    town: 'Redstone Gorge',
    roles: {
      chief: wear(IRON_COAT),
      scribe: wear(SOOT_CLOAK),
      blacksmith: wear(FORGE_APRON),
      farmer: wear('bamboo_douli', CLAY_LINEN),
      woodcutter: wear(CHAR_LINEN),
      miner: wear(SOOT_LINEN),
      builder: wear(MASON_APRON),
      guard: wear(...GORGE_WATCH),
    },
    people: {
      'Forge-Matron Lei Hongyu': { ...wear(IRON_COAT, IRON_PINS), strip: ['beard'] },
      'Hammer-Sister Yan': { ...wear(FORGE_APRON), strip: ['beard'] },
      'Old Ma': { ...wear(TAPROOM_APRON), strip: ['hat'] },
      'Captain Iron-Brow Shan': wear(...GORGE_WATCH, OXBLOOD_CLOAK),
    },
  },
];

/** 'Emerald Hollow', 'emerald-hollow' and 'emeraldHollow' are one town. */
export const townKey = (town: string): string => town.toLowerCase().replace(/[^a-z0-9]/g, '');

const byTown = new Map(WARDROBES.map((w) => [townKey(w.town), w]));
if (byTown.size !== WARDROBES.length) throw new Error('wardrobe: duplicate town');

/** What this villager wears. Never throws: an unknown town or role falls back to the role default, then to `PLAIN`. */
export function wardrobeFor(town: string | undefined, role: Role, name?: string): Outfit {
  const t = town === undefined ? undefined : byTown.get(townKey(town));
  return (name !== undefined ? t?.people?.[name] : undefined) ?? t?.roles[role] ?? ROLE_DEFAULTS[role] ?? PLAIN;
}

/** Stable identity of an outfit, for caching the geometry built from it. */
export function outfitKey(outfit: Outfit): string {
  return `${outfit.wear.map((g) => `${g.id}[${tintKey(g.tint)}]`).join('+')}/${[...(outfit.strip ?? [])].sort().join('')}`;
}

// ============================================================================ where gear sits on an avatar

/** The limb meshes of a VillagerAvatar. 'tool' is the mesh in the right hand. */
export type AvatarPart = 'head' | 'torso' | 'hips' | 'armL' | 'armR' | 'legL' | 'legR' | 'tool';

/**
 * The pack's sockets on the box-figure avatar: which limb mesh a piece is merged into, and where
 * the socket sits in that mesh's space. The same anchors `socketsFromHinges` makes (a test holds
 * the two together); 'saddle' is for pack animals and has no place on a person.
 */
export const AVATAR_SOCKETS: Readonly<Partial<Record<SocketId, { part: AvatarPart; at: Vec3 }>>> = {
  head: { part: 'head', at: [0, 0, 0] },
  torso: { part: 'torso', at: [0, 0, 0] },
  back: { part: 'torso', at: BACK_AT },
  // The hips mesh is authored in feet space under the lift.
  hips: { part: 'hips', at: [0, WAIST_Y, 0] },
  armL: { part: 'armL', at: [0, 0, 0] },
  armR: { part: 'armR', at: [0, 0, 0] },
  legL: { part: 'legL', at: [0, 0, 0] },
  legR: { part: 'legR', at: [0, 0, 0] },
  handL: { part: 'armL', at: HAND_AT },
  handR: { part: 'tool', at: [0, 0, 0] },
};

/** A garment id is an entity-pack wearable, or a weapon of the gear pack by its id ('spear:iron'). */
function wearableOf(id: string): WearableDef {
  return id.includes(':') ? gearWearable(getGear(id)) : getWearable(id);
}

/** The outfit's wearables, recoloured, in wearing order. Throws on an id neither pack has. */
export function garmentsOf(outfit: Outfit): WearableDef[] {
  return outfit.wear.map((g) => tintWearable(wearableOf(g.id), g.tint));
}
