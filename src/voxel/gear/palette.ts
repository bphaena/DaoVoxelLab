/**
 * The four material tiers. Melee sculpts name roles, never colours, so a tier is a pure repaint: the
 * cells are the same in all four and a new class gets every tier for free.
 */
import { glow, type Tone } from '../entities/schema';
import * as P from '../entities/palette';
import type { MaterialTier } from './schema';

export interface MaterialSwatch {
  name: string;
  /** Flat of the blade, sharpened side and back. */
  body: Tone;
  edge: Tone;
  spine: Tone;
  /** Groove down the blade, and the ornaments let into it. */
  fuller: Tone;
  inlay: Tone;
  /** Cross-guards, collars, pommels and end caps. */
  guard: Tone;
  trim: Tone;
  grip: Tone;
  wrap: Tone;
  /** Pommel stone. */
  gem: Tone;
  tassel: Tone;
  tasselDark: Tone;
  /** Pole of spears and staves. */
  shaft: Tone;
  shaftBand: Tone;
}

export const MATERIALS: Readonly<Record<MaterialTier, MaterialSwatch>> = {
  wood_bronze: {
    name: 'Wood & Bronze',
    body: 0x9a7650, edge: 0xdcb765, spine: 0x66482e, fuller: 0x7d5c3c, inlay: 0xb98d3e,
    guard: 0xa98038, trim: 0xd8b05a, grip: P.LEATHER_DARK, wrap: 0xa98a58, gem: 0x66482e,
    tassel: 0xc9b184, tasselDark: 0x94794c, shaft: 0xa8865c, shaftBand: 0xc29a48,
  },
  iron: {
    name: 'Forged Iron',
    body: 0x868d98, edge: 0xc9ced4, spine: 0x565c67, fuller: 0x4b505b, inlay: 0x6a707c,
    guard: 0x3c4049, trim: 0x7b818c, grip: P.LEATHER_DARK, wrap: 0x6b3a24, gem: 0x9a2a22,
    tassel: P.SCARLET, tasselDark: P.CRIMSON_DARK, shaft: P.TIMBER, shaftBand: 0x3c4049,
  },
  spirit_steel: {
    name: 'Spirit Steel',
    body: 0x8db4e4, edge: 0xe8f4ff, spine: 0x4f76b4, fuller: glow(0x4fc4ff, 0.75), inlay: glow(0x4fc4ff, 0.75),
    guard: 0x2f4478, trim: 0xc2d6f0, grip: 0x232a52, wrap: 0x7f98cf, gem: glow(0x66e0ff, 1),
    tassel: 0x4f7fe6, tasselDark: 0x2c4c9e, shaft: 0x2b3763, shaftBand: 0xc2d6f0,
  },
  jade_gold: {
    name: 'Jade & Gold',
    body: 0xf2ead2, edge: 0xffd766, spine: 0xd99a2c, fuller: 0x2fae86, inlay: glow(0x35d69c, 0.45),
    guard: P.GOLD, trim: P.GOLD_LIGHT, grip: P.JADE_DARK, wrap: P.GOLD, gem: glow(0x35e0a4, 0.9),
    tassel: 0x3fb08c, tasselDark: 0x1f6f5c, shaft: 0x1f6f5c, shaftBand: P.GOLD,
  },
};

/** Spear tassels are crimson whatever the head is made of. */
export const HORSEHAIR = 0xc42430;
export const HORSEHAIR_DARK = 0x7f1420;

// Launchers
export const BAMBOO = 0xc9b45a;
export const BAMBOO_LIGHT = 0xe2d07c;
export const BAMBOO_NODE = 0x8f7a34;
export const BORE = 0x17130f;
export const EMBER = glow(0xff8a2c, 1.5);
export const EMBER_DEEP = glow(0xff4a1c, 1);
export const BRONZE = 0xa9763a;
export const BRONZE_LIGHT = 0xd6a257;
export const BRONZE_DARK = 0x6e4a24;
export const PATINA = 0x4f9482;
export const QI_CYAN = glow(0x35e6ee, 1.2);
export const QI_CYAN_CORE = glow(0xb4fbff, 1.5);
export const OBSIDIAN = 0x2b2735;
export const OBSIDIAN_LIGHT = 0x4a4460;
export const DRAGON_RED = 0xb8202a;
export const DRAGON_RED_DARK = 0x741019;
export const IVORY = 0xf4ead0;
export const AZURE = glow(0x38a0ff, 1.7);
export const AZURE_CORE = glow(0xc8ecff, 2.1);
export const SPIRIT_GOLD = glow(0xffc23c, 1.1);
export const DRAGON_EYE = glow(0xffd24a, 1.6);

// Legendary
export const HORN_IVORY = 0xf3e8cf;
export const HORN_SHADE = 0xcdb994;
export const CRYSTAL_CYAN = 0x7fe3ee;
export const CRYSTAL_PALE = 0xd2fbff;
export const CRYSTAL_DEEP = 0x2a8fb4;
export const VEIN = glow(0x2ff0ff, 1.3);
export const WING_RIM = 0x14463c;
export const WING_JADE = 0x1f9c78;
export const WING_TEAL = 0x35c8b4;
export const WING_LIME = 0xa8dc62;
export const WING_GOLD = 0xf4bf3e;
export const WING_VEIN = glow(0xffcf52, 0.9);
export const WING_SPOT = glow(0x74ffd8, 1.1);

// Doors
export const DOOR_PLANK = 0x9a6a3e;
export const DOOR_PLANK_LIGHT = 0xad7b4a;
export const DOOR_PLANK_DARK = 0x845732;
export const DOOR_GROOVE = 0x5a3a22;
export const DOOR_IRON = 0x4a4e58;
export const DOOR_IRON_LIGHT = 0x7d8390;
export const DOOR_IRON_DARK = 0x32353d;
export const LACQUER = 0xb52a20;
export const LACQUER_LIGHT = 0xd03c2a;
export const LACQUER_DARK = 0x7c1a16;
export const PAPER = 0xf2e4c0;
export const DARK_OAK = 0x54382a;
export const DARK_OAK_LIGHT = 0x654533;
export const DARK_OAK_DARK = 0x412a20;
