/**
 * The four regional tints. Sculpts name roles, never colours, so a tint is a pure repaint: the cells
 * are the same in all four, and so is every glow level (a tint never adds light).
 *
 * `festival_crimson` is the pack as drawn: the lacquer, gold and paper of the Lacquer Pavilion Door
 * and the planks of the Village Timber Door. The other three share their ids with the towns'
 * `PALETTE_THEMES`, so a building and its trim can be dressed from one name.
 */
import { glow, type Glow, type Tone } from '../entities/schema';
import { GOLD, GOLD_LIGHT } from '../entities/palette';
import * as G from '../gear/palette';

export const TRIM_TINTS = ['festival_crimson', 'imperial_gold', 'emerald_jade', 'redstone_slate'] as const;
export type TrimTint = (typeof TRIM_TINTS)[number];

export interface Swatch {
  name: string;
  /** Painted timber: frames, rails, bracket arms. */
  lacquer: number;
  lacquerLight: number;
  lacquerDark: number;
  /** Gilding: fillets, caps, studs. */
  trim: number;
  trimLight: number;
  trimDark: number;
  /** Bare timber: shutters, planters, sign boards. */
  wood: number;
  woodLight: number;
  woodDark: number;
  woodGroove: number;
  /** Ground of the calligraphy plaque. */
  board: number;
  /** Banners, pennants, tassels. An accent replaces these two. */
  silk: number;
  silkDark: number;
  /** The pennant beside it, and its shadow. */
  silk2: number;
  silk2Dark: number;
  /** Painted bands on the eaves bracket. */
  band: number;
  bandLight: number;
  /** Carved stone of sills and railings. */
  stone: number;
  stoneLight: number;
  stoneDark: number;
  /** The gourd over the inn door. */
  gourd: number;
  gourdLight: number;
  gourdDark: number;
  blossom: number;
  blossomLight: number;
  blossomDeep: number;
  /** Lantern silk, and the brighter light at its seams. */
  lamp: Glow;
  lampCore: Glow;
  /** Inlaid stones. */
  gem: Glow;
}

export const TINTS: Readonly<Record<TrimTint, Swatch>> = {
  festival_crimson: {
    name: 'Festival Crimson',
    lacquer: G.LACQUER, lacquerLight: G.LACQUER_LIGHT, lacquerDark: G.LACQUER_DARK,
    trim: GOLD, trimLight: GOLD_LIGHT, trimDark: 0xb07a28,
    wood: G.DOOR_PLANK, woodLight: G.DOOR_PLANK_LIGHT, woodDark: G.DOOR_PLANK_DARK, woodGroove: G.DOOR_GROOVE,
    board: 0x1d1719,
    silk: 0xc4262c, silkDark: 0x861722, silk2: 0xefb93e, silk2Dark: 0xb9822a,
    band: 0x2c7f74, bandLight: 0xf0e4c4,
    stone: 0xb4b0a4, stoneLight: 0xd0ccbf, stoneDark: 0x84827c,
    gourd: 0xb8271f, gourdLight: 0xd9432f, gourdDark: 0x7d1814,
    blossom: 0xf6a5bb, blossomLight: 0xffd3de, blossomDeep: 0xdd6f92,
    lamp: glow(0xe8452a, 0.8), lampCore: glow(0xff9a4a, 1.1), gem: glow(0x3fe0a8, 0.45),
  },
  imperial_gold: {
    name: 'Imperial Gold',
    lacquer: 0x5a2420, lacquerLight: 0x7d3526, lacquerDark: 0x34161a,
    trim: 0xf2bd3c, trimLight: 0xffe08a, trimDark: 0xb87f22,
    wood: 0x6e4630, woodLight: 0x845639, woodDark: 0x573524, woodGroove: 0x372016,
    board: 0x191513,
    silk: 0xe6a92c, silkDark: 0xa46f18, silk2: 0x8a2430, silk2Dark: 0x5a1520,
    band: 0x2b4f9a, bandLight: 0xf6ecd0,
    stone: 0xd6cdb8, stoneLight: 0xefe8d6, stoneDark: 0xa2977f,
    gourd: 0xd99a2c, gourdLight: 0xf6c658, gourdDark: 0x99661a,
    blossom: 0xf0ae4a, blossomLight: 0xffdf9c, blossomDeep: 0xc9762a,
    lamp: glow(0xf0a028, 0.8), lampCore: glow(0xffd070, 1.1), gem: glow(0xffd45a, 0.45),
  },
  emerald_jade: {
    name: 'Emerald Jade',
    lacquer: 0x1f7560, lacquerLight: 0x35967a, lacquerDark: 0x124a3e,
    trim: 0xe3c06a, trimLight: 0xf8e3a4, trimDark: 0xa5853e,
    wood: 0x8a6a46, woodLight: 0xa08058, woodDark: 0x715438, woodGroove: 0x48341f,
    board: 0x12261f,
    silk: 0x2c9c78, silkDark: 0x17614c, silk2: 0xeee2b8, silk2Dark: 0xbcab7a,
    band: 0xb3402c, bandLight: 0xf2ead0,
    stone: 0xa9b4a8, stoneLight: 0xcbd5c6, stoneDark: 0x78867a,
    gourd: 0x2f9a72, gourdLight: 0x5fc497, gourdDark: 0x1a6249,
    blossom: 0xf2b4c6, blossomLight: 0xfff0f2, blossomDeep: 0xd07f9a,
    lamp: glow(0x3fc890, 0.8), lampCore: glow(0xc8ffb0, 1.1), gem: glow(0x66f0c0, 0.45),
  },
  redstone_slate: {
    name: 'Redstone Slate',
    lacquer: 0x4e5a6a, lacquerLight: 0x69788a, lacquerDark: 0x333c49,
    trim: 0xc27a46, trimLight: 0xe2a06a, trimDark: 0x8a5230,
    wood: 0x7c6254, woodLight: 0x92766a, woodDark: 0x655044, woodGroove: 0x40322b,
    board: 0x20242c,
    silk: 0xa8452c, silkDark: 0x702b1c, silk2: 0x5c6a7c, silk2Dark: 0x3e4958,
    band: 0xa8452c, bandLight: 0xd8c4a8,
    stone: 0xa4604a, stoneLight: 0xc07c62, stoneDark: 0x774233,
    gourd: 0xb0552f, gourdLight: 0xd07a4c, gourdDark: 0x78361c,
    blossom: 0xf0946c, blossomLight: 0xffc8a4, blossomDeep: 0xcc5f40,
    lamp: glow(0xe86a2a, 0.8), lampCore: glow(0xffae5c, 1.1), gem: glow(0xff8a4a, 0.45),
  },
};

/** The same in every tint: paper, iron, ink, leaves and what lies behind a window. */
export const PAPER = glow(0xf5d592, 0.42);
export const PAPER_DIM = glow(0xddb26c, 0.3);
export const DARK_ROOM: Tone = 0x1c1512;
export const BRAZIER = glow(0x8a3a18, 0.45);
export const BRAZIER_DIM = glow(0x45200f, 0.35);
export const IRON = G.DOOR_IRON;
export const IRON_LIGHT = G.DOOR_IRON_LIGHT;
export const IRON_DARK = G.DOOR_IRON_DARK;
export const EMBER = glow(0xff8a3c, 0.9);
export const JADE = 0x3aa57e;
export const JADE_DARK = 0x237257;
export const CREAM = 0xf3ead2;
export const PORCELAIN = 0xeeeade;
export const PORCELAIN_SHADE = 0xc4bfae;
export const BARK = 0x5f3d2b;
export const LEAF = 0x4f9a4c;
export const LEAF_LIGHT = 0x86c266;
export const LEAF_DARK = 0x2f6a3a;
export const SPIRIT_LEAF = glow(0x4fe0b0, 0.55);
export const SOIL = 0x4a3426;
/** Leaf gold on the plaque: bright enough to be read by night, no more. */
export const GILT = glow(0xf0c050, 0.3);

/** An sRGB hex darkened to a share `k` (0..1) of its brightness. */
export function shade(hex: number, k: number): number {
  const ch = (shift: number): number => Math.round(((hex >> shift) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** A tint's colours, with the silk dyed in a faction's own colour if one is given. */
export function swatchOf(tint: TrimTint, accent?: number): Swatch {
  const base = TINTS[tint];
  if (!base) throw new Error(`unknown trim tint '${tint}' (there are ${TRIM_TINTS.join(', ')})`);
  if (accent === undefined) return base;
  if (!Number.isInteger(accent) || accent < 0 || accent > 0xffffff) throw new Error(`accent ${accent} is not an sRGB hex`);
  return { ...base, silk: accent, silkDark: shade(accent, 0.64) };
}
