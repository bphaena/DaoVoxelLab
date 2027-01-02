/**
 * Cloud-Crane Mountain Dojo: the school compound, its two props, and how to place them.
 * Self-contained and three.js-free: nothing here registers itself with the prefab or prop catalogs.
 */
export * from './schema';
export { DOJO_DIMS, HALL, NAVE, RING, TIER, buildDojo } from './compound';
export { DOJO_PROPS, RUNE_SLOTS, techniqueStele, techniqueWorkbench } from './props';
export { getDojo, getDojoProp, glowCount, placeDojo, stampDojo, type PlacedDojo } from './place';
export { PALETTE_THEMES, PALETTE_THEME_IDS, type PaletteThemeId } from '../prefabs/palette';
