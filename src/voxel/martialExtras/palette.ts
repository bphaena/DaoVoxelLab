/** Colours of the relics, sRGB hex: each boss's own, beside the entity pack's shared metals and cloth. */
import { glow } from '../entities/schema';

export { BRASS, GOLD, GOLD_LIGHT, HORN, INK, JADE, JADE_DARK, JADE_LIGHT, SCARLET } from '../entities/palette';

// Sky-Breaker Dragon: blue scale, pale belly, red mane, cyan qi
export const SCALE = 0x2a7aa4;
export const SCALE_DARK = 0x174a70;
export const BELLY = 0xf0dca4;
export const MANE = 0xd23b28;
export const MANE_TIP = 0xffa63a;
export const SKY_QI = glow(0x35e6ff, 0.9);
export const PALE_JADE = 0xa9e0c4;
export const PALE_JADE_SHADE = 0x74bd9c;

// Monarch Butterfly: ink-veined jade and wine panes, gold filigree, raw silk
export const SILK = 0xf2ead0;
export const SILK_SHADE = 0xcdbf94;
export const WING_INK = 0x1a1526;
export const WING_JADE = 0x25a783;
export const WING_TEAL = 0x14726a;
export const WING_RED = 0xc8323a;
export const WING_WINE = 0x7c1f3a;
export const FILIGREE = glow(0xffc640, 0.55);

// White Ape: iron-wood, bone-white fur, bare slate face
export const IRONWOOD = 0x54382a;
export const IRONWOOD_DARK = 0x38251e;
export const IRONWOOD_LIGHT = 0x7a5238;
export const FUR = 0xf4f2ea;
export const FUR_SHADE = 0xcfd2d4;
export const APE_SKIN = 0x5d6273;
export const APE_BROW = 0x3d4150;
export const APE_EYE = glow(0xffb020, 1);

// Crimson Eclipse: dried-blood leather, black sun, red corona
export const HIDE = 0x7c1822;
export const HIDE_DARK = 0x4a0e18;
export const ECLIPSE = 0x120c14;
export const CORONA = glow(0xff3a2c, 0.85);
export const WAX = 0xd22a30;
export const WAX_DARK = 0x8c141e;
export const IRON = 0x565a66;
export const IRON_DARK = 0x34363f;
export const PAGE = 0xeadcb8;
export const PAGE_SHADE = 0xbfa97c;
export const TALISMAN = 0xe9c25a;

// Jade Warlord: armour jade, old gold, field red
export const ARMOUR = 0x2f9a72;
export const ARMOUR_DARK = 0x1b624e;
export const ARMOUR_LIGHT = 0x62c698;
export const BANNER = 0xb3202c;
export const WARD = glow(0x5dffc0, 0.75);

// Thunder God: bronze, storm-blue lacquer, drum hide, lightning
export const BRONZE = 0xc08244;
export const BRONZE_DARK = 0x74491f;
export const BRONZE_LIGHT = 0xe8b064;
export const STORM = 0x2b3a86;
export const STORM_DARK = 0x1d2658;
export const CLOUD = 0x8f9dc2;
export const DRUM = 0xc62f2a;
export const SKIN = 0xeadcb8;
export const ARC = glow(0x7cc8ff, 0.95);
