/**
 * The three Qi launchers. Muzzle along +Y like every weapon here, sights along +Z (up once it is laid
 * forward), barrel axis four cells above the fist.
 */
import type { Sculpt, SocketDef, Tone } from '../entities/schema';
import * as C from './palette';
import { LEATHER_DARK, GOLD, GOLD_LIGHT, BRASS, ROPE, SCARLET, TIMBER, WALNUT } from '../entities/palette';
import { part, type GearDef } from './schema';

/** Barrel axis, in cells above the fist. */
const AXIS = 4;
const at = (id: string, y: number, z: number, bone?: string): SocketDef => ({ id, bone, at: [0, y / 16, z / 16] });
const tube = (s: Sculpt, y0: number, y1: number, d: number, paint: Parameters<Sculpt['disc']>[4], hole = 0): Sculpt => s.disc('y', y0, y1, d, paint, hole, 0, AXIS);
/** Octagonal slab of half-width `r` around the barrel axis. */
const oct = (s: Sculpt, y0: number, y1: number, r: number, bevel: number, paint: Parameters<Sculpt['round']>[7]): Sculpt => s.round(-r, r, y0, y1, AXIS - r, AXIS + r, bevel, paint, 'y');

// ============================================================================ tier 1

const bambooTube: GearDef = {
  id: 'qi_launcher_t1', name: 'Bamboo Fire-Tube', kind: 'launcher', launcherTier: 1, aim: 0.16, dangles: [], budget: 1200,
  parts: [{
    hand: 'R',
    bones: [
      // Peg grip and its saddle.
      part('grip', undefined, (s) => { s.c(3, -1, 1, 1, 1, TIMBER).c(1, -1, 1, -2, 0, LEATHER_DARK).c(3, -1, 1, -3, -3, WALNUT); }),
      part('barrel', 'grip', (s) => {
        // Three joints of bamboo, a pale stripe where the light catches each.
        tube(s, -7, 12, 5, (x, y, z) => (z === AXIS + 2 && x === 0 ? C.BAMBOO_LIGHT : y === -3 || y === 3 || y === 9 ? C.BAMBOO_NODE : C.BAMBOO));
        for (const y of [-3, 3, 9]) tube(s, y, y, 5.8, C.BAMBOO_NODE);
        // Bore: three cells deep, a live coal at the bottom.
        s.erase(-1, 1, 10, 12, AXIS - 1, AXIS + 1).tint(-1, 1, 9, 9, AXIS - 1, AXIS + 1, C.BORE).set(0, 9, AXIS, C.EMBER_DEEP);
        // Brass bands, rope lashing, wooden breech plug.
        tube(s, 11, 12, 7, BRASS, 4.4);
        tube(s, 6, 6, 7, BRASS);
        tube(s, -6, -6, 7, BRASS);
        tube(s, -1, 1, 5.8, (_x, y) => (y === 0 ? WALNUT : ROPE));
        tube(s, -8, -8, 3, TIMBER);
        s.c(1, 5, 7, 0, 1, TIMBER);
        // A paper charm on each flank.
        for (const side of ['+x', '-x'] as const) s.decal(side, AXIS, 4, ['YYY', 'YRY'], { Y: 0xf0d678, R: SCARLET });
      }, { at: [0, 3 / 16, 0] }),
      part('fuse', 'barrel', (s) => {
        // Twisted cord rising amidships and curling back to a spark, clear of the gunner's face.
        s.set(0, 0, 0, ROPE).set(0, 0, 1, WALNUT).set(0, -1, 2, ROPE).set(0, -2, 3, WALNUT).set(0, -3, 3, ROPE);
        s.c(1, -5, -4, 3, 3, C.EMBER).c(3, -4, -4, 3, 3, C.EMBER_DEEP).c(1, -4, -4, 2, 4, C.EMBER_DEEP);
      }, { at: [0, 2 / 16, 7 / 16], motion: { sway: [0.06, 0, 0.1], freq: 0.9 } }),
    ],
    sockets: [at('muzzle', 13, AXIS, 'barrel'), at('base', -8, AXIS, 'barrel'), at('offhand', 6, 0, 'barrel'), at('core', -4, 3, 'fuse')],
  }],
  lights: [{ socket: 'core', color: 0xff8a2c, intensity: 1.6, distance: 4 }],
};

// ============================================================================ tier 2

/** Scrolling clouds round a raised band three cells wide. */
const clouds = (main: Tone, ink: Tone) => (x: number, y: number, z: number): Tone => {
  const turn = (x + (z - AXIS) + 32) % 4, row = ((y % 3) + 3) % 3;
  return (row === 1 && turn !== 3) || (row === 2 && turn === 1) || (row === 0 && turn === 3) ? ink : main;
};

const bronzeCannon: GearDef = {
  id: 'qi_launcher_t2', name: 'Bronze Qi Cannon', kind: 'launcher', launcherTier: 2, aim: 0.12, dangles: [], budget: 1800,
  parts: [{
    hand: 'R',
    bones: [
      // Hand grip and trigger horn.
      part('grip', undefined, (s) => { s.c(1, -1, 1, -3, 0, LEATHER_DARK).c(3, -1, 1, -4, -4, C.BRONZE).c(1, 3, 3, -1, 0, C.BRONZE_LIGHT); }),
      part('barrel', 'grip', (s) => {
        oct(s, -7, 13, 3, 2, (x, _y, z) => (z === AXIS + 3 ? C.BRONZE_LIGHT : Math.abs(x) === 3 ? C.BRONZE : C.BRONZE_DARK));
        // Flared lip and two rings of cast clouds.
        oct(s, 13, 14, 4, 2, C.BRONZE_LIGHT);
        oct(s, 9, 11, 4, 2, clouds(C.BRONZE, C.PATINA));
        oct(s, -6, -4, 4, 2, clouds(C.BRONZE, C.PATINA));
        oct(s, -8, -8, 2, 1, C.BRONZE_LIGHT).set(0, -9, AXIS, C.PATINA);
        s.erase(-2, 2, 11, 14, AXIS - 1, AXIS + 1).erase(-1, 1, 11, 14, AXIS - 2, AXIS + 2);
        s.tint(-2, 2, 10, 10, AXIS - 2, AXIS + 2, C.BORE).tint(-1, 1, 10, 10, AXIS - 1, AXIS + 1, C.QI_CYAN).set(0, 10, AXIS, C.QI_CYAN_CORE);
        // Crystal chamber: the shell opens on four posts.
        s.erase(-3, 3, 1, 6, AXIS - 2, AXIS + 3);
        tube(s, 1, 6, 4, (_x, y) => (y === 3 || y === 4 ? C.QI_CYAN_CORE : C.QI_CYAN));
        s.pair(2, 2, 1, 6, AXIS - 2, AXIS - 2, C.BRONZE_LIGHT).pair(2, 2, 1, 6, AXIS + 2, AXIS + 2, C.BRONZE_LIGHT);
        // Fore-end and bead sights.
        s.c(3, 7, 8, 0, 0, TIMBER);
        s.set(0, 8, AXIS + 4, C.BRONZE_LIGHT).pair(1, 1, -3, -3, AXIS + 4, AXIS + 4, C.BRONZE_LIGHT);
      }, { at: [0, 4 / 16, 0] }),
    ],
    sockets: [at('muzzle', 15, AXIS, 'barrel'), at('base', -9, AXIS, 'barrel'), at('offhand', 7.5, -0.5, 'barrel'), at('core', 4, AXIS, 'barrel')],
  }],
  lights: [{ socket: 'core', color: 0x35e6ee, intensity: 2, distance: 5 }],
};

// ============================================================================ tier 3

const dragonMaw: GearDef = {
  id: 'qi_launcher_t3', name: 'Dragon-Maw Siege Launcher', kind: 'launcher', launcherTier: 3, aim: 0.1, dangles: [], budget: 3200,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => { s.c(3, -2, 2, 0, 0, C.OBSIDIAN).c(1, -1, 1, -3, -1, C.DRAGON_RED_DARK).c(3, -1, 1, -4, -4, GOLD).c(1, 3, 3, -1, 0, GOLD_LIGHT); }),
      part('barrel', 'grip', (s) => {
        oct(s, -8, 12, 3, 2, (x, y, z) => (z === AXIS + 3 || (Math.abs(x) === 3 && z === AXIS) ? C.OBSIDIAN_LIGHT : (y & 3) === 0 && Math.abs(x) === 3 ? C.OBSIDIAN_LIGHT : C.OBSIDIAN));
        for (const y of [-7, 1, 11]) oct(s, y, y, 4, 2, GOLD);
        oct(s, -9, -9, 2, 1, GOLD).set(0, -10, AXIS, C.SPIRIT_GOLD);
        // Crimson dorsal fins down the breech.
        for (const y of [-5, -2]) s.c(1, y, y + 2, AXIS + 4, AXIS + 4, C.DRAGON_RED).c(1, y, y + 1, AXIS + 5, AXIS + 5, C.DRAGON_RED).set(0, y, AXIS + 6, GOLD);
        for (const y of [-5, -3, -1]) s.pair(4, 4, y, y, AXIS - 1, AXIS + 1, C.DRAGON_RED).pair(4, 4, y - 1, y - 1, AXIS, AXIS, C.DRAGON_RED_DARK);
        // Spirit Core: a burning pearl in four gilded claws.
        s.erase(-3, 3, 3, 9, AXIS - 2, AXIS + 3);
        for (let y = 3; y <= 9; y++) tube(s, y, y, [3, 5, 5.8, 5.8, 5.8, 5, 3][y - 3], y >= 5 && y <= 7 ? C.AZURE_CORE : C.AZURE);
        for (const z of [AXIS - 2, AXIS + 2]) s.pair(3, 3, 3, 9, z, z, GOLD);
        s.c(1, 3, 4, AXIS + 3, AXIS + 3, GOLD).c(1, 8, 9, AXIS + 3, AXIS + 3, GOLD).pair(3, 3, 3, 3, AXIS, AXIS, GOLD).pair(3, 3, 9, 9, AXIS, AXIS, GOLD);
        // Fore-end.
        s.c(3, 5, 9, 0, 0, C.OBSIDIAN_LIGHT).tint(-1, 1, 5, 5, 0, 0, GOLD).tint(-1, 1, 9, 9, 0, 0, GOLD);
      }, { at: [0, 4 / 16, 0] }),
      part('head', 'barrel', (s) => {
        // Skull and cheeks.
        s.c(7, 0, 4, 1, 3, C.DRAGON_RED).c(5, 0, 5, 4, 4, C.DRAGON_RED).c(7, 0, 1, -2, 0, C.DRAGON_RED_DARK);
        // Snout, flaring at the nose.
        s.c(5, 5, 9, 1, 2, C.DRAGON_RED).c(3, 5, 7, 3, 3, C.DRAGON_RED_DARK).c(5, 8, 9, 3, 3, GOLD).pair(1, 1, 9, 9, 4, 4, GOLD_LIGHT).c(3, 10, 10, 1, 2, GOLD);
        // Gilded lip and teeth.
        s.pair(3, 3, 5, 8, 1, 1, GOLD).pair(3, 3, 2, 4, 0, 0, GOLD);
        s.pair(2, 2, 9, 9, -1, 0, C.IVORY).pair(2, 2, 7, 7, 0, 0, C.IVORY).pair(2, 2, 5, 5, 0, 0, C.IVORY);
        // Brows over burning eyes.
        s.pair(3, 3, 3, 4, 3, 3, C.DRAGON_EYE).pair(3, 4, 2, 4, 4, 4, GOLD).pair(3, 3, 5, 5, 4, 4, GOLD).pair(4, 4, 1, 1, 4, 5, GOLD);
        // Mane plates sweeping back from the cheeks.
        s.pair(4, 4, -2, 1, 1, 2, C.DRAGON_RED).pair(5, 5, -3, -1, 1, 2, C.DRAGON_RED_DARK).pair(4, 4, -1, 1, -1, -1, C.DRAGON_RED).pair(5, 5, -2, -1, -1, -1, GOLD);
        // Whiskers.
        s.pair(3, 3, 9, 9, 2, 2, GOLD_LIGHT).pair(4, 4, 8, 8, 2, 2, GOLD_LIGHT).pair(5, 5, 6, 7, 2, 2, GOLD_LIGHT);
        // Throat.
        s.c(5, 0, 1, -2, 0, C.BORE).c(3, 1, 2, -1, 0, C.AZURE).set(0, 2, 0, C.AZURE_CORE).set(0, 2, -1, C.AZURE_CORE);
      }, { at: [0, 12 / 16, AXIS / 16] }),
      part('jaw', 'head', (s) => {
        s.c(5, 0, 8, -1, 0, C.DRAGON_RED_DARK).c(3, 9, 9, -1, 0, GOLD).pair(2, 2, 1, 8, 0, 0, GOLD).c(3, 1, 8, 0, 0, C.BORE).c(1, 2, 7, 0, 0, C.DRAGON_RED);
        s.pair(2, 2, 8, 8, 1, 2, C.IVORY).pair(2, 2, 6, 6, 1, 1, C.IVORY).pair(2, 2, 4, 4, 1, 1, C.IVORY);
        // Goatee.
        s.c(1, 6, 8, -2, -2, GOLD).c(1, 5, 7, -3, -3, GOLD_LIGHT);
      }, { at: [0, 0, -2 / 16], rest: [-0.34, 0, 0], motion: { sway: [0.03, 0, 0], freq: 0.35 } }),
      ...([-1, 1] as const).map((k) => part(k < 0 ? 'hornL' : 'hornR', 'head', (s) => {
        // Gilded antler: back along the barrel with one tine.
        s.c(1, -5, 0, 0, 0, GOLD).c(1, -8, -5, 1, 1, GOLD).c(1, -10, -8, 2, 2, GOLD_LIGHT).c(1, -3, -2, 1, 1, GOLD_LIGHT).c(1, -4, -3, 2, 2, GOLD_LIGHT);
      }, { at: [(k * 2) / 16, 2 / 16, 5 / 16], rest: [0.28, 0, k * 0.3], scale: [1.2, 1, 1.2] })),
      part('halo', 'barrel', (s) => {
        // A gold ring turning slowly round the pearl.
        s.disc('y', 0, 0, 13, (x, _y, z) => (x === 0 || z === 0 ? C.SPIRIT_GOLD : GOLD), 11);
      }, { at: [0, 6.5 / 16, AXIS / 16], scale: [0.78, 0.6, 0.78], motion: { spin: [0, 1.1, 0] } }),
    ],
    sockets: [at('muzzle', 22, AXIS, 'barrel'), at('base', -10, AXIS, 'barrel'), at('offhand', 7, -0.5, 'barrel'), at('core', 6.5, AXIS, 'barrel')],
  }],
  lights: [{ socket: 'core', color: 0x58a8ff, intensity: 2.4, distance: 6 }],
};

export const LAUNCHERS: readonly GearDef[] = [bambooTube, bronzeCannon, dragonMaw];
