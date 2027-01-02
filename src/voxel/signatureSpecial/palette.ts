/** Metals every variant shares, and the element swatches: five rows, no geometry. */
import { glow } from '../entities/schema';
import { GOLD, GOLD_LIGHT } from '../entities/palette';
import type { Element, ElementSwatch, SpecialId } from './schema';

export const EDGE = 0xdde5ec;
export const STEEL = 0x98a3b0;
export const STEEL_DARK = 0x626c7a;
export const IRON = 0x474c57;
export const IRON_DARK = 0x2e323b;
export const LACQUER = 0x3a2220;
export const IVORY = 0xf3e8cf;
export const INK = 0x1f1c24;

/** Each weapon's own colours: its 'default' row. */
const OWN: Readonly<Record<SpecialId, ElementSwatch>> = {
  iron_war_fan: { accent: 0x4a48a4, accentDark: 0x383680, trim: GOLD, glow: glow(0xffd58a, 0.55) },
  twin_hook_swords: { accent: 0xd5832a, accentDark: 0x8a4a18, trim: GOLD, glow: glow(0xffb43c, 0.7) },
  dragon_kwan_dao: { accent: 0xc42430, accentDark: 0x7f1420, trim: GOLD, glow: glow(0x58e8c0, 0.6) },
  wind_fire_wheels: { accent: 0xc8452c, accentDark: 0x842418, trim: GOLD_LIGHT, glow: glow(0x62dcd8, 0.6) },
};

/** The other four rows are the same for every weapon. */
const ROWS: Readonly<Record<Exclude<Element, 'default'>, ElementSwatch>> = {
  flame: { accent: 0xc63a1c, accentDark: 0x7a1c10, trim: 0xf0a23a, glow: glow(0xff7628, 0.7) },
  frost: { accent: 0x5c9ad2, accentDark: 0x2c5488, trim: 0xd4eaf6, glow: glow(0x8ce0ff, 0.55) },
  lightning: { accent: 0x6a48b8, accentDark: 0x39246e, trim: 0xead65e, glow: glow(0xb492ff, 0.7) },
  jade: { accent: 0x2f9e78, accentDark: 0x1a5a48, trim: 0xe6dca4, glow: glow(0x50e0a0, 0.55) },
};

export const swatchOf = (weapon: SpecialId, element: Element): ElementSwatch => (element === 'default' ? OWN[weapon] : ROWS[element]);
