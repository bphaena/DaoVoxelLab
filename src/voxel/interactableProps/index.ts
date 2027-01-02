/** Candles, chests, stocked containers and the Mahjong table. Only `rig` needs three.js. */
export * from './schema';
export * from './candles';
export * from './chests';
export * from './cargo';
export * from './mahjongLayout';
export * from './mahjongPose';
export * from './mahjongTable';
export * from './catalog';
export { FixtureRig, MahjongRig, applySeatedPose, buildFixture, type FixtureOptions } from './rig';
