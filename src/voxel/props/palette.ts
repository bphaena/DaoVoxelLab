/**
 * Prop colours, sRGB hex. The town blocks supply the anchors (dark timber, vermilion lacquer,
 * gold trim, lantern paper, spirit crystal) and the rest are tuned to sit beside them.
 */
import { BLOCKS, BlockId } from '../blocks';
import { glow } from './schema';

const block = (id: BlockId): number => BLOCKS[id].color;

// Timber and lacquer
export const EBONY = 0x3a2620;
export const TIMBER = 0x5c3d2a;
export const WALNUT = 0x7a4e30;
export const PLANK = block(BlockId.WoodPlank);
export const OAK = 0xb9834c;
export const PALE_WOOD = block(BlockId.TrainingPost);
export const END_GRAIN = 0xe3c48c;
export const LACQUER = block(BlockId.Vermilion);
export const LACQUER_DEEP = 0x7e2018;

// Metal
export const GOLD = 0xe8b440;
export const GOLD_LIGHT = 0xffd870;
export const BRASS = 0xc98f34;
export const BRONZE = 0x9a6a36;
export const BRONZE_LIGHT = 0xc08a48;
export const BRONZE_DARK = 0x6a4526;
export const VERDIGRIS = 0x5f9c82;
export const IRON = 0x4c505a;
export const IRON_DARK = 0x31343c;
export const IRON_LIGHT = 0x757b88;
export const STEEL = 0xcfd8e2;
export const STEEL_SHADE = 0x98a4b4;

// Cloth, paper, porcelain
export const SILK_RED = 0xd0332a;
export const SILK_DEEP = 0x9c1f22;
export const SILK_PINK = 0xf08a80;
export const INDIGO = 0x34508e;
export const LINEN = 0xf4ead2;
export const PARCHMENT = 0xf0dcae;
export const PARCHMENT_SHADE = 0xd9bd86;
export const INK = 0x2a2428;
export const PORCELAIN = 0xf8f7f0;
export const COBALT = 0x3f6fc0;
export const CELADON = 0x9fd0b4;
export const JADE = 0x3fa878;
export const JADE_DARK = 0x267654;
export const TEA = 0xa8742c;
export const STRAW = 0xdcbc6a;
export const STRAW_DARK = 0xb8923f;
export const BURLAP = 0xc8a570;
export const BURLAP_DARK = 0x9c7a4a;

// Stone and earth
export const STONE = 0x9a9a98;
export const STONE_LIGHT = 0xb8b5aa;
export const STONE_DARK = 0x72747a;
export const MOSS = 0x7f9c56;
export const CLAY = 0xa85c38;
export const CLAY_DARK = 0x7d4028;
export const SOIL = block(BlockId.TilledSoil);
export const SLATE = 0x4d5868;
export const SLATE_DARK = 0x38414f;

// Living things and food
export const BLOSSOM = block(BlockId.BlossomLeaves);
export const BLOSSOM_LIGHT = 0xffd0da;
export const BLOSSOM_DEEP = 0xe07c98;
export const BARK = 0x6b4732;
export const CRUST = 0xd88a36;
export const CRUST_DARK = 0xb0642a;
export const CRUST_LIGHT = 0xf6cd84;
export const RICE = 0xfbf6e6;
export const BROTH = 0xd9762e;

// Light
export const EMBER = glow(block(BlockId.OvenGlow), 1.7);
export const EMBER_DEEP = glow(0xe0431a, 1.1);
export const FLAME = glow(0xffc04a, 1.9);
export const HOT_METAL = glow(0xffa030, 1.8);
export const LANTERN_RED = glow(0xff5a2c, 1.15);
export const LANTERN_RIB = glow(0xd83a1e, 0.8);
export const LANTERN_CORE = glow(block(BlockId.Lantern), 1.4);
export const QI_CYAN = glow(0x46e6e6, 1.35);
export const QI_GOLD = glow(0xffd05a, 1.5);
export const CRYSTAL = glow(block(BlockId.SpiritCrystal), 0.85);
export const CRYSTAL_DEEP = glow(0x1f8fbc, 0.6);
export const CRYSTAL_TIP = glow(0x9ff4fa, 1.15);
export const STEAM = 0xf2eee6;
export const STEAM_THIN = 0xd6d6da;
