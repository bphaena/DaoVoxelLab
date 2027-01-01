/** Every piece of trim by id, size and tint. Pure data: safe to import without three.js. */
import { ACCENTS } from './accents';
import { FESTIVAL } from './festival';
import { swatchOf, type TrimTint } from './palette';
import { SIGNS } from './signs';
import { TRIM_BUDGET, TRIM_IDS, type TrimId, type TrimPiece, type TrimSpec } from './schema';
import { WINDOWS } from './windows';

/** '2x2', '3x2': wall voxels, width x height. */
export type TrimSize = `${number}x${number}`;

const specs = new Map([...WINDOWS, ...SIGNS, ...ACCENTS, ...FESTIVAL].map((s) => [s.id, s]));
/** The 14 pieces, in TRIM_IDS order. */
export const TRIMS: readonly TrimSpec[] = TRIM_IDS.map((id) => specs.get(id)!);

export interface TrimChoice {
  /** Default: the piece's first size (2x2 for windows). */
  size?: TrimSize;
  /** Default: 'festival_crimson', the pack as drawn. */
  tint?: TrimTint;
  /** Dyes the silk (banner ground, pennants, tassels) in a faction's own sRGB colour. */
  accent?: number;
}

const pieces = new Map<string, TrimPiece>();

/**
 * `getTrim('window_circular_moon', { size: '3x2', tint: 'emerald_jade' })`, or the size in the id:
 * `getTrim('window_circular_moon:3x2')`. The same choice always returns the same object, so its
 * meshes are built once.
 */
export function getTrim(id: string, choice: TrimChoice = {}): TrimPiece {
  const [base, inline] = id.split(':'), spec = specs.get(base as TrimId);
  if (!spec) throw new Error(`unknown trim '${base}'`);
  const sizes = spec.spans.map((s) => `${s.w}x${s.h}`), size = inline ?? choice.size ?? sizes[0], span = spec.spans[sizes.indexOf(size)];
  if (!span) throw new Error(`trim '${base}' has no size '${size}' (there are ${sizes.join(', ')})`);
  const { tint = 'festival_crimson', accent } = choice, key = `${base}:${size}`, full = `${key}|${tint}|${accent ?? ''}`;
  let piece = pieces.get(full);
  if (!piece) {
    const { name, category, reach, maxGlow } = spec;
    piece = { key, id: spec.id, name, category, span, reach, maxGlow, tint, accent, bones: spec.bones(swatchOf(tint, accent), span), budget: TRIM_BUDGET };
    pieces.set(full, piece);
  }
  return piece;
}

/** Every piece in every size, in one tint. */
export const allTrim = (choice: Omit<TrimChoice, 'size'> = {}): TrimPiece[] =>
  TRIMS.flatMap((t) => t.spans.map((s) => getTrim(t.id, { ...choice, size: `${s.w}x${s.h}` })));
