/** Boss technique relics, the loot fountain and trophy plinth, and six player clips. Only `rig` needs three.js. */
export * from './schema';
export { RELICS } from './relics';
export { LOOT_SPOUT, MARTIAL_PROPS, RELIC_REST, bossTrophyPlinth, lootFountainBasin } from './props';
export { clipClock, clipLength, groundAt, groundFrame, loopSeconds, standGround, type Clip, type Ground } from './clip';
export { CLIPS, CLIP_IDS, type ClipId } from './clips';
export { MartialFigure, RelicRig, buildRelic } from './rig';
