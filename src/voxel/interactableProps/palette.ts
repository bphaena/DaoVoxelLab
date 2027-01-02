/** Fixture colours: the entity pack's own, plus wax, flame, felt and tile. sRGB hex. */
import { glow } from '../entities/schema';

export * from '../entities/palette';

// Wax and flame
export const WAX = 0xf2e4c4;
export const WAX_SHADE = 0xdcc698;
export const WAX_RUN = 0xfaf1da;
export const RED_WAX = 0xc2302a;
export const RED_WAX_SHADE = 0x8f1f20;
export const RED_WAX_RUN = 0xdb5444;
export const CHAR = 0x1d1716;
/** Translucent wax around a burning wick. */
export const MELT = glow(0xffb877, 0.42);
export const RED_MELT = glow(0xf2603a, 0.42);
/** Wax further down lets less of the light through. */
export const WARM = [glow(0xf7cf9c, 0.3), glow(0xf3cf9a, 0.24), glow(0xefcb98, 0.18), glow(0xe6c494, 0.13)] as const;
export const RED_WARM = [glow(0xd8402c, 0.3), glow(0xc8352a, 0.24), glow(0xb82e26, 0.18), glow(0xa82822, 0.13)] as const;
export const FLAME_ROOT = glow(0xff7a22, 1.0);
export const FLAME = glow(0xffa53a, 1.35);
export const FLAME_TIP = glow(0xffd889, 1.5);
/** Firelight caught by a polished reflector. */
export const SHEEN = glow(0xd6983e, 0.34);
export const BRASS_DARK = 0x8a5c22;
export const BRASS_LIGHT = 0xe3b45a;

// Lacquer
export const VERMILION = 0xb02a20;
export const VERMILION_DARK = 0x7e1c18;
export const BLACK_LACQUER = 0x2a1c1c;
export const ROSEWOOD = 0x6e3424;
export const ROSEWOOD_DARK = 0x4a2219;
export const ROSEWOOD_LIGHT = 0x8c4a30;

// Mahjong
export const FELT = 0x2f7f5c;
export const FELT_DARK = 0x256a4c;
export const TILE = 0xf4ecd6;
export const TILE_SHADE = 0xe2d6b8;
export const TILE_BACK = 0x2fa06a;
export const TILE_BACK_SHADE = 0x25875a;
export const PIP_RED = 0xc8382c;
export const PIP_GREEN = 0x2f8a4c;
export const PIP_BLUE = 0x3560a8;
export const PORCELAIN = 0xf3f4ee;
export const COBALT = 0x3f6fc0;
export const TEA = 0xa8742c;
