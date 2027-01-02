/** Colours. A sword is sculpted once; its element only swaps the three tones of one swatch row. */
import { glow, type Glow } from '../entities/schema';
import type { Element, SignatureSwordId } from './schema';

export interface ElementSwatch {
  /** Silk, cord, petals. */
  accent: number;
  /** Fittings and borders. */
  trim: number;
  /** Self-lit inlay. Kept under 1 so the night bloom is a gleam, not a lamp. */
  glow: Glow;
}

const ELEMENTAL: Readonly<Record<Exclude<Element, 'default'>, ElementSwatch>> = {
  flame: { accent: 0xd6451f, trim: 0xf2a33c, glow: glow(0xff6a1e, 0.75) },
  frost: { accent: 0x86c8ec, trim: 0xdcefff, glow: glow(0x66d4ff, 0.6) },
  lightning: { accent: 0x6b48d6, trim: 0xf6dc74, glow: glow(0xb084ff, 0.75) },
  jade: { accent: 0x1c8a5c, trim: 0xa9e6bf, glow: glow(0x2bdc7c, 0.6) },
};

/** What each sword looks like before any element is asked for. */
const OWN: Readonly<Record<SignatureSwordId, ElementSwatch>> = {
  cloud_swallow_sabers: { accent: 0x2f4a92, trim: 0xe6cf98, glow: glow(0xcfe2ff, 0.4) },
  thunder_jade_jian: { accent: 0x58c2ae, trim: 0xe9b949, glow: glow(0x74f0dc, 0.6) },
  crimson_lotus_dao: { accent: 0xc4223c, trim: 0xe9b949, glow: glow(0xff4f80, 0.6) },
  obsidian_greatsword: { accent: 0x7a2f1e, trim: 0xe2ab3c, glow: glow(0xffb02e, 0.7) },
};

export const swatchOf = (id: SignatureSwordId, element: Element = 'default'): ElementSwatch => (element === 'default' ? OWN[id] : ELEMENTAL[element]);

// Steel, stone and grips: the same whatever the element.
export const STEEL = 0xaab6c6;
export const STEEL_EDGE = 0xeaf1f7;
export const STEEL_SPINE = 0x6c788c;
export const STEEL_GROOVE = 0x7f8ca0;
export const JADE_PALE = 0xdcefe2;
export const JADE_MILK = 0xb4dcc8;
export const JADE_EDGE = 0xf6fdf8;
export const LOTUS_STEEL = 0xb9b2b4;
export const LOTUS_EDGE = 0xf3e9e4;
export const LOTUS_SPINE = 0x5e2a32;
export const LOTUS_GROOVE = 0x8d6a6e;
export const PETAL_TIP = 0xf7ebe0;
export const SEED_POD = 0xd9c27a;
export const OBSIDIAN = 0x2a2833;
export const OBSIDIAN_DARK = 0x1e1c26;
export const OBSIDIAN_FACET = 0x403d50;
export const OBSIDIAN_EDGE = 0x77738c;
export const GOLD = 0xe2ab3c;
export const GOLD_LIGHT = 0xf7d774;
export const GOLD_DARK = 0xa8741f;
export const INK = 0x1b1a20;
export const RAYSKIN = 0xe8e0cc;
export const WALNUT = 0x4a2c20;
