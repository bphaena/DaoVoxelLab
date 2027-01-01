/** Windows, shop signs, eaves brackets, banners, railings and festival decor. Only `rig` needs three.js. */
export * from './schema';
export { TINTS, TRIM_TINTS, shade, swatchOf, type Swatch, type TrimTint } from './palette';
export { TRIMS, allTrim, getTrim, type TrimChoice, type TrimSize } from './catalog';
export * from './placement';
export { TrimRig, buildTrim, trimGeometry, type TrimOptions } from './rig';
