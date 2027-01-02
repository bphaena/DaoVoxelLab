/** The four weapons in their five swatches. Pure data: safe to import without three.js. */
import { CELESTIAL_SWATCH, celestialLongbow } from './celestialLongbow';
import { JADE_KNIFE_SWATCH, jadeKnives } from './jadeKnives';
import { ELEMENTS, ELEMENT_SWATCHES, SIGNATURE_RANGED_IDS, type Element, type Forge, type SignatureRangedDef, type SignatureRangedId, type Swatch } from './schema';
import { SPIRIT_HORN_SWATCH, spiritHornBow } from './spiritHornBow';
import { ZHUGE_SWATCH, zhugeCrossbow } from './zhugeCrossbow';

const FORGES: Readonly<Record<SignatureRangedId, readonly [Forge, Swatch]>> = {
  spirit_horn_bow: [spiritHornBow, SPIRIT_HORN_SWATCH],
  zhuge_repeating_crossbow: [zhugeCrossbow, ZHUGE_SWATCH],
  jade_throwing_knives: [jadeKnives, JADE_KNIFE_SWATCH],
  celestial_longbow: [celestialLongbow, CELESTIAL_SWATCH],
};

const made = new Map<string, SignatureRangedDef>();

/** `getSignatureRanged('spirit_horn_bow', { element: 'frost' })`. The same definition every time. */
export function getSignatureRanged(id: SignatureRangedId, options: { element?: Element } = {}): SignatureRangedDef {
  const element = options.element ?? 'default', key = `${id}:${element}`;
  let def = made.get(key);
  if (!def) {
    const entry = FORGES[id];
    if (!entry) throw new Error(`unknown signature ranged weapon '${id}'`);
    if (!ELEMENTS.includes(element)) throw new Error(`unknown element '${element}'`);
    made.set(key, (def = entry[0](element === 'default' ? entry[1] : ELEMENT_SWATCHES[element], element)));
  }
  return def;
}

export const SIGNATURE_RANGED: readonly SignatureRangedDef[] = SIGNATURE_RANGED_IDS.map((id) => getSignatureRanged(id));
