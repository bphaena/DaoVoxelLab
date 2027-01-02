/** Colours of the two wyverns, sRGB hex, beside the entity pack's own palette. */
import { glow } from '../entities/schema';

// The young: burnt sienna over sand, wings of amber hide
export const HIDE = 0xa8532f;
export const HIDE_DARK = 0x743626;
export const HIDE_LIGHT = 0xcd7a45;
export const BELLY = 0xe6c48e;
export const BELLY_SEAM = 0xc09a66;
export const AMBER_WEB = 0xe09a45;
export const AMBER_WEB_DARK = 0xb4632f;
export const AMBER_WEB_EDGE = 0xf2c675;

// The broodmother: obsidian with the fire showing through
export const OBSIDIAN = 0x4a4353;
export const OBSIDIAN_DARK = 0x2f2a37;
export const OBSIDIAN_LIGHT = 0x766c80;
export const PLATE = 0x8c3b2c;
export const PLATE_SEAM = 0x54242a;
export const CRIMSON_WEB = 0xa8302a;
export const CRIMSON_WEB_DARK = 0x6a1f2b;
export const CRIMSON_WEB_EDGE = 0xd9662f;

export const TALON = 0xe9dcbc;
export const TALON_DARK = 0x2a2428;
export const GUM = 0x7c2a2a;

// Fire
export const EMBER = glow(0xff6a24, 1.1);
export const EMBER_DEEP = glow(0xd63c14, 0.7);
export const FIRE = glow(0xff8a2c, 1.2);
export const FIRE_HOT = glow(0xffd070, 1.3);
export const FIRE_RED = glow(0xe8401c, 0.9);
