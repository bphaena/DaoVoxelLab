/** Things held, worn on the head or carried on the back, plus saddle packs for the animals. */
import type { BoneDef, Sculpt, WearableDef } from '../schema';
import * as P from '../palette';
import { headBone } from './body';

// ============================================================================ hands
//
// Weapons are authored standing up (+y) with the grip at the origin and the edge facing -z. The hand
// socket points forward like the avatars' tool pivot, so the root bone lays them along -z.

const held = (id: string, sculpt: (s: Sculpt) => void, extra: Partial<BoneDef> = {}): BoneDef => ({ id, at: [0, 0, 0], rest: [-Math.PI / 2, 0, 0], odd: 'xz', sculpt, ...extra });

const curvedSaber: WearableDef = {
  id: 'curved_saber', name: 'Curved Saber', slot: 'hand', grip: 'forward', budget: 280,
  pieces: [{
    socket: 'handR',
    bones: [
      held('saber', (s) => {
        s.box(0, 0, -3, 2, 0, 0, P.LEATHER_DARK).box(0, 0, -4, -4, -1, 1, P.BRASS).c(3, 3, 3, -2, 2, P.BRASS);
        s.box(0, 0, 4, 8, 0, 1, P.STEEL_DARK).box(0, 0, 4, 8, -1, -1, P.STEEL_LIGHT);
      }),
      // Two more lengths, each tipped back: a smooth curve instead of a staircase.
      { id: 'blade2', parent: 'saber', at: [0, 0.53, 0], rest: [0.2, 0, 0], odd: 'xz', sculpt: (s) => { s.box(0, 0, 0, 5, 0, 1, P.STEEL_DARK).box(0, 0, 0, 5, -1, -1, P.STEEL_LIGHT).box(0, 0, 2, 5, -2, -2, P.STEEL_LIGHT).tint(0, 0, 2, 5, -1, -1, P.STEEL_DARK); } },
      { id: 'blade3', parent: 'blade2', at: [0, 0.36, 0], rest: [0.24, 0, 0], odd: 'xz', sculpt: (s) => { s.box(0, 0, 0, 3, -1, 1, P.STEEL_DARK).box(0, 0, 0, 3, -2, -2, P.STEEL_LIGHT).box(0, 0, 4, 4, -1, 1, P.STEEL_LIGHT).box(0, 0, 5, 5, 0, 1, P.STEEL_LIGHT).box(0, 0, 6, 6, 1, 1, P.STEEL_LIGHT); } },
      { id: 'tassel', parent: 'saber', at: [0, -0.28, 0.06], motion: { sway: [0.35, 0, 0.2], freq: 0.8 }, odd: 'xz', sculpt: (s) => { s.box(0, 0, -5, 0, 0, 0, P.SCARLET); } },
    ],
  }],
};

const ritualStaff: WearableDef = {
  id: 'ritual_staff', name: 'Ritual Staff', slot: 'hand', grip: 'upright', budget: 240,
  pieces: [{
    socket: 'handR',
    bones: [held('staff', (s) => {
      s.box(0, 0, -13, 15, 0, 0, P.TIMBER).c(3, 14, 14, -1, 1, P.GOLD);
      // Forked head cradling a red flame.
      s.pair(1, 1, 15, 16, 0, 0, P.GOLD).pair(2, 2, 16, 19, 0, 0, P.GOLD).pair(1, 1, 20, 20, 0, 0, P.GOLD);
      s.c(1, 16, 19, 0, 0, P.RUNE_RED).c(3, 17, 18, 0, 0, P.RUNE_RED).c(1, 17, 18, -1, 1, P.RUNE_RED);
    })],
  }],
};

const elderStaff: WearableDef = {
  id: 'elder_staff', name: "Elder's Spirit Staff", slot: 'hand', grip: 'upright', budget: 540,
  pieces: [{
    socket: 'handR',
    bones: [
      held('staff', (s) => {
        s.box(0, 0, -13, 20, 0, 0, P.INDIGO_DARK).c(3, 6, 6, -1, 1, P.GOLD).c(3, 18, 18, -1, 1, P.GOLD);
        // Crescent moon around a floating crystal.
        s.pair(1, 2, 20, 20, 0, 0, P.GOLD).pair(3, 4, 21, 22, 0, 0, P.GOLD).pair(4, 5, 23, 26, 0, 0, P.GOLD).pair(3, 4, 27, 28, 0, 0, P.GOLD).pair(3, 3, 29, 29, 0, 0, P.GOLD);
      }),
      { id: 'crystal', parent: 'staff', at: [0, 1.56, 0], motion: { spin: [0, 1.2, 0], bob: 0.03, freq: 0.5 }, odd: 'xz', sculpt: (s) => { s.c(1, -4, 4, 0, 0, P.CRYSTAL).c(3, -2, 2, 0, 0, P.CRYSTAL).c(1, -2, 2, -1, 1, P.CRYSTAL).c(3, -1, 1, -1, 1, P.CRYSTAL); } },
      ...[-1, 1].map((k): BoneDef => ({ id: k < 0 ? 'ringL' : 'ringR', parent: 'staff', at: [k * 0.28, 1.28, 0], motion: { sway: [0.2, 0, 0.12], freq: 0.7, phase: k }, odd: 'xz', sculpt: (s) => { s.box(0, 0, -5, 0, 0, 0, P.SCARLET).c(1, -6, -6, 0, 0, P.GOLD); } })),
    ],
  }],
};

/** Halberds are carried blade outwards, so the axe head shows from the front. */
const BLADE_OUT = [-Math.PI / 2, -1.15, 0] as const;

const halberd: WearableDef = {
  id: 'halberd', name: 'Halberd', slot: 'hand', grip: 'upright', budget: 300,
  pieces: [{
    socket: 'handR',
    bones: [
      held('halberd', (s) => {
        s.box(0, 0, -13, 22, 0, 0, P.CRIMSON_DARK).box(0, 0, -14, -14, 0, 0, P.STEEL_DARK).c(3, 15, 16, -1, 1, P.GOLD);
        // Leaf-shaped spike.
        s.box(0, 0, 23, 30, 0, 0, P.STEEL_LIGHT).box(0, 0, 24, 27, -1, 1, P.STEEL_LIGHT);
        // Crescent axe to the front, hook behind.
        s.box(0, 0, 18, 20, -3, -1, P.STEEL_DARK).box(0, 0, 16, 22, -4, -4, P.STEEL).box(0, 0, 15, 23, -5, -5, P.STEEL_LIGHT).box(0, 0, 14, 15, -4, -4, P.STEEL_LIGHT).box(0, 0, 23, 24, -4, -4, P.STEEL_LIGHT);
        s.box(0, 0, 19, 20, 1, 3, P.STEEL_DARK).box(0, 0, 17, 19, 4, 4, P.STEEL_LIGHT);
      }, { rest: BLADE_OUT }),
      { id: 'tassel', parent: 'halberd', at: [0, 0.94, 0], motion: { sway: [0.18, 0, 0.18], freq: 0.6 }, odd: 'xz', sculpt: (s) => { s.c(3, -4, 0, -1, 1, P.SCARLET); } },
    ],
  }],
};

// ============================================================================ headgear

const douli: WearableDef = {
  id: 'bamboo_douli', name: 'Bamboo Conical Hat (Douli)', slot: 'head', hides: ['bun'], budget: 900,
  pieces: [{
    socket: 'head',
    bones: [headBone('douli', (s) => {
      const weave = (x: number, _y: number, z: number): number => (Math.abs(x + 0.5) < 1 || Math.abs(z + 0.5) < 1 || Math.abs(Math.abs(x + 0.5) - Math.abs(z + 0.5)) < 0.6 ? P.STRAW_DARK : P.STRAW);
      s.disc('y', 4, 4, 18, P.STRAW_DARK).disc('y', 5, 5, 15, weave).disc('y', 6, 6, 11, weave).disc('y', 7, 7, 8, weave).disc('y', 8, 8, 4, P.STRAW_DARK).c(2, 9, 9, -1, 0, P.CRIMSON);
      s.pair(3, 3, -1, 3, -2, -2, P.CRIMSON);
    }, { scale: [1.03, 1, 1.03] })],
  }],
};

const scholarCap: WearableDef = {
  id: 'scholar_cap', name: 'Scholar Topknot Cap', slot: 'head', hides: ['bun'], budget: 400,
  pieces: [{
    socket: 'head',
    bones: [
      headBone('cap', (s) => {
        // Black gauze: a low front, a tall back, and two stiff wings.
        s.c(8, 4, 6, -4, 3, P.INK).c(8, 4, 4, -4, 3, P.INDIGO_DARK).c(6, 7, 10, 0, 3, P.INK).c(6, 10, 10, 0, 3, P.INDIGO_DARK);
        s.c(2, 5, 6, -5, -5, P.JADE_LIGHT).pair(4, 9, 6, 6, 2, 3, P.INK).pair(10, 11, 5, 7, 2, 3, P.INK).pair(11, 11, 6, 6, 2, 3, P.JADE);
        s.c(8, 8, 8, 1, 1, P.JADE);
      }),
      { id: 'ribbons', at: [0, 0.28, 0.27], rest: [-0.08, 0, 0], motion: { sway: [0.08, 0, 0.06], freq: 0.45, stream: -0.5 }, sculpt: (s) => { s.pair(1, 2, -9, 0, 0, 0, P.INDIGO).pair(1, 2, -9, -9, 0, 0, P.JADE); } },
    ],
  }],
};

const guardHelm: WearableDef = {
  id: 'iron_guard_helm', name: 'Iron Guard Helm', slot: 'head', hides: ['bun'], budget: 600,
  pieces: [{
    socket: 'head',
    bones: [headBone('helm', (s) => {
      s.c(8, 4, 5, -4, 3, P.STEEL_DARK).rc(8, 6, 6, -4, 3, 1, P.STEEL_DARK, 'y').rc(6, 7, 7, -3, 2, 1, P.STEEL_DARK, 'y').c(2, 4, 8, -4, 3, P.STEEL);
      // Riveted brow band, visor lip, cheek and neck guards.
      s.c(8, 3, 3, -4, 3, P.IRON_DARK).erase(-3, 2, 3, 3, -3, 2).c(10, 4, 4, -5, 3, P.IRON).decal('-z', 0, 4, ['#..##..#'], { '#': P.BRASS });
      s.erase(-3, 2, 3, 3, -4, -4).pair(3, 3, 0, 3, -3, 2, P.IRON).c(8, 0, 3, 3, 3, P.IRON).c(10, -1, 0, 3, 4, P.IRON_DARK);
      s.c(2, 9, 9, -1, 0, P.BRASS).c(2, 10, 13, -1, 0, P.SCARLET).c(2, 11, 13, 1, 2, P.SCARLET).c(2, 9, 12, 3, 3, P.SCARLET);
    }, { fade: 0.85 })],
  }],
};

const phoenixCrown: WearableDef = {
  id: 'princess_crown', name: 'Princess Hairpin Crown', slot: 'head', hides: ['bun'], budget: 700,
  pieces: [{
    socket: 'head',
    bones: [
      headBone('crown', (s) => {
        // High looped coiffure behind a golden phoenix diadem.
        s.c(6, 6, 7, -1, 2, P.HAIR).pair(1, 3, 8, 11, 0, 1, P.HAIR).erase(2, 2, 9, 10, 0, 1).erase(-3, -3, 9, 10, 0, 1).c(2, 8, 8, 0, 1, P.HAIR);
        s.c(8, 4, 4, -4, 0, P.GOLD).erase(-3, 2, 4, 4, -3, 0).c(6, 5, 5, -4, -4, P.GOLD).c(4, 6, 6, -4, -4, P.GOLD_LIGHT).c(2, 7, 9, -4, -4, P.GOLD_LIGHT);
        s.pair(3, 3, 5, 7, -4, -4, P.GOLD).pair(4, 4, 6, 8, -4, -4, P.GOLD_LIGHT).set(-1, 5, -5, P.SCARLET).set(0, 5, -5, P.SCARLET);
        // Long pins with coral ends, and a blossom.
        s.pair(3, 6, 7, 7, 0, 0, P.GOLD).pair(7, 7, 7, 7, 0, 0, P.SCARLET).box(3, 4, 4, 5, -3, -2, 0xffb0c4).set(4, 5, -2, P.GOLD_LIGHT);
      }),
      ...[-1, 1].map((k): BoneDef => ({ id: k < 0 ? 'beadsL' : 'beadsR', at: [k * 0.34, 0.44, 0.03], motion: { sway: [0.16, 0, 0.12], freq: 0.7, phase: k }, odd: 'xz', sculpt: (s) => { s.box(0, 0, -5, 0, 0, 0, (_x, y) => (y & 1 ? P.GOLD_LIGHT : P.JADE_LIGHT)).set(0, -6, 0, P.SCARLET); } })),
    ],
  }],
};

// ============================================================================ backs
//
// The back socket sits just behind the shoulder blades: author from z = 0 outwards.

const clothPack: WearableDef = {
  id: 'cloth_pack', name: 'Small Cloth Pack', slot: 'back', budget: 700,
  pieces: [
    {
      socket: 'back',
      bones: [{
        id: 'bundle', at: [0, -0.02, 0], fade: 0.8, sculpt: (s) => {
          // A knotted furoshiki bundle.
          s.rc(8, -4, 2, 0, 4, 2, P.INDIGO_LIGHT).rc(6, -3, 1, 5, 5, 1, P.INDIGO_LIGHT);
          s.c(2, 3, 3, 1, 3, P.CREAM).pair(1, 2, 3, 4, 1, 2, P.INDIGO_LIGHT).pair(3, 3, 4, 5, 1, 2, P.INDIGO_LIGHT);
          s.decal('+z', 0, -3, ['.#..#.', '#.##.#', '.#..#.', '#.##.#', '.#..#.'], { '#': P.CREAM });
        },
      }],
    },
    { socket: 'torso', bones: [{ id: 'strap', at: [0, 0, 0], scale: [1.05, 1, 1.32], sculpt: (s) => { for (let i = 0; i < 9; i++) s.box(3 - i, Math.min(3, 4 - i), i, i, -2, -2, P.INDIGO).box(3 - i, Math.min(3, 4 - i), i, i, 1, 1, P.INDIGO); s.box(-5, -5, 8, 8, -2, 1, P.INDIGO).box(-5, -4, 9, 9, -2, 1, P.INDIGO); } }] },
  ],
};

const explorerPack: WearableDef = {
  id: 'explorer_backpack', name: 'Large Explorer Backpack', slot: 'back', budget: 1000,
  pieces: [
    {
      socket: 'back',
      bones: [
        {
          id: 'pack', at: [0, 0, 0], fade: 0.8, sculpt: (s) => {
            // Bamboo frame rising over the head, stuffed leather body, bedroll on top.
            s.pair(4, 4, -9, 10, 0, 0, P.STRAW_DARK).c(10, 8, 8, 0, 0, P.STRAW_DARK).c(10, -9, -9, 0, 0, P.STRAW_DARK);
            s.rc(10, -8, 4, 1, 6, 1, P.LEATHER, 'y').c(10, 2, 4, 1, 7, P.LEATHER_DARK).c(6, -7, -2, 7, 8, P.LEATHER_LIGHT).c(6, -3, -2, 7, 8, P.LEATHER_DARK);
            s.pair(5, 6, -7, -3, 2, 5, P.LEATHER_LIGHT).pair(5, 6, -3, -3, 2, 5, P.LEATHER_DARK).decal('+z', 0, -3, ['##'], { '#': P.BRASS });
            s.pair(2, 2, 0, 4, 7, 7, P.LEATHER_LIGHT).pair(2, 2, 1, 1, 7, 7, P.BRASS);
          },
        },
        { id: 'bedroll', parent: 'pack', at: [0, 0.44, 0.25], sculpt: (s) => { s.disc('x', -8, 7, 6, P.JADE).disc('x', -8, -8, 4, P.CREAM).disc('x', 7, 7, 4, P.CREAM).pair(3, 4, -3, 2, -3, 2, (x, y, z) => (s.has(x, y, z) ? P.LEATHER_DARK : null)); } },
        { id: 'pan', parent: 'pack', at: [0.47, -0.02, 0.22], motion: { sway: [0.1, 0, 0.05], freq: 0.6 }, sculpt: (s) => { s.disc('x', 0, 0, 6, P.IRON, 0, -5, 0).box(0, 0, -2, 1, -1, 0, P.IRON_DARK); } },
      ],
    },
    { socket: 'torso', bones: [{ id: 'straps', at: [0, 0, 0], scale: [1, 1.02, 1.32], sculpt: (s) => { s.pair(2, 2, 1, 8, -2, -2, P.LEATHER_DARK).pair(2, 2, 9, 9, -2, 1, P.LEATHER_DARK).c(4, 5, 5, -2, -2, P.LEATHER_DARK).pair(2, 2, 5, 5, -2, -2, P.BRASS); } }] },
  ],
};

const swordScabbard: WearableDef = {
  id: 'sword_scabbard', name: 'Flying-Sword Scabbard', slot: 'back', budget: 420,
  pieces: [
    {
      socket: 'back',
      bones: [{
        // Slung across the back, hilt over the right shoulder.
        id: 'scabbard', at: [0, 0, 0.08], rest: [0, 0, -0.62], odd: 'x', sculpt: (s) => {
          s.c(3, -13, 8, 0, 1, P.ROYAL_DARK).c(3, -14, -12, 0, 1, P.GOLD).c(3, 7, 8, 0, 1, P.GOLD).c(3, -3, -2, 0, 1, P.GOLD);
          s.c(1, -10, -5, 1, 1, P.SPIRIT).c(1, 0, 5, 1, 1, P.SPIRIT);
          s.c(7, 9, 9, 0, 1, P.GOLD).pair(3, 3, 10, 10, 0, 1, P.GOLD).c(1, 10, 14, 0, 1, P.CREAM).c(3, 15, 16, 0, 1, P.GOLD).c(1, 15, 16, 0, 1, P.SPIRIT);
        },
      },
      { id: 'tassel', parent: 'scabbard', at: [0, 1.02, 0.06], rest: [0, 0, 0.62], motion: { sway: [0.1, 0, 0.25], freq: 0.6, stream: -0.5 }, odd: 'xz', sculpt: (s) => { s.box(0, 0, -6, 0, 0, 0, P.SCARLET).c(3, -6, -5, 0, 0, P.SCARLET); } }],
    },
    { socket: 'torso', bones: [{ id: 'strap', at: [0, 0, 0], scale: [1.05, 1, 1.32], sculpt: (s) => { for (let i = 0; i < 9; i++) s.box(3 - i, Math.min(3, 4 - i), 8 - i, 8 - i, -2, -2, P.LEATHER_DARK); s.box(3, 3, 9, 9, -2, 1, P.LEATHER_DARK); } }] },
  ],
};

const sectCloak: WearableDef = {
  id: 'sect_cloak', name: 'Flowing Sect Cloak', slot: 'back', budget: 320,
  pieces: [
    {
      socket: 'back',
      bones: [
        { id: 'cloak1', at: [0, 0.2, 0.03], rest: [-0.12, 0, 0], motion: { sway: [0.03, 0, 0.02], freq: 0.32, stream: -0.28 }, sculpt: (s) => { s.c(10, -6, 0, 0, 0, P.JADE_DARK).pair(4, 4, -6, 0, 0, 0, P.CREAM); } },
        { id: 'cloak2', parent: 'cloak1', at: [0, -0.375, 0], rest: [-0.1, 0, 0], motion: { sway: [0.05, 0, 0.02], freq: 0.32, phase: -0.8, stream: -0.18 }, sculpt: (s) => {
          s.c(12, -7, -1, 0, 0, P.JADE_DARK).pair(5, 5, -7, -1, 0, 0, P.CREAM);
          // Sect sigil: a cloud-ringed mountain.
          s.decal('+z', 0, -6, ['..##..', '.####.', '##..##', '#....#', '.####.'], { '#': P.JADE_LIGHT });
        } },
        { id: 'cloak3', parent: 'cloak2', at: [0, -0.4375, 0], rest: [-0.12, 0, 0], motion: { sway: [0.08, 0, 0.03], freq: 0.32, phase: -1.6, stream: 0.12 }, sculpt: (s) => { s.c(14, -7, -1, 0, 0, P.JADE_DARK).pair(6, 6, -7, -1, 0, 0, P.CREAM).c(14, -8, -8, 0, 0, P.CREAM); } },
      ],
    },
    {
      // Collar with a jade clasp, resting on the shoulders.
      socket: 'torso', bones: [{ id: 'collar', at: [0, 0, 0], sculpt: (s) => { s.c(10, 8, 9, -3, 3, P.CREAM).erase(-3, 2, 8, 9, -2, 2).c(2, 7, 8, -4, -3, P.GOLD).decal('-z', 0, 7, ['##'], { '#': P.JADE_LIGHT }); } }],
    },
  ],
};

// ============================================================================ saddle packs

const courierSaddlebags: WearableDef = {
  id: 'courier_saddlebags', name: 'Courier Saddlebags', slot: 'saddle', budget: 1050,
  pieces: [{
    socket: 'saddle',
    bones: [
      {
        id: 'saddle', at: [0, 0, 0], shift: [0, 0.12, 0], sculpt: (s) => {
          // Red blanket, leather seat with pommel and cantle.
          s.c(12, 0, 0, -6, 9, P.CRIMSON).pair(5, 5, -5, -1, -6, 9, P.CRIMSON).pair(5, 5, -6, -6, -6, 9, P.GOLD);
          s.c(8, 1, 1, -5, 3, P.LEATHER).c(6, 2, 3, -6, -5, P.LEATHER_DARK).c(8, 2, 3, 3, 4, P.LEATHER_DARK).pair(6, 6, -8, -1, -2, -1, P.LEATHER_DARK).pair(6, 6, -9, -9, -3, 0, P.BRASS);
        },
      },
      ...[-1, 1].map((k): BoneDef => ({
        id: k < 0 ? 'bagL' : 'bagR', parent: 'saddle', at: [k * 0.375, -0.02, 0.4], rest: [0, k > 0 ? 0 : Math.PI, 0], motion: { sway: [0.02, 0, 0.02], freq: 0.7, phase: k },
        sculpt: (s) => {
          // Buckled mail satchel with letters poking out.
          s.box(0, 3, -7, -1, -4, 3, P.LEATHER_LIGHT).box(4, 4, -4, -1, -4, 3, P.LEATHER).box(0, 3, 0, 0, -4, 3, P.LEATHER);
          s.box(4, 4, -5, -5, -3, -2, P.BRASS).box(4, 4, -5, -5, 1, 2, P.BRASS).box(4, 4, -3, -2, -1, 0, P.CRIMSON);
          s.box(1, 1, 1, 2, -3, -1, P.CREAM).box(2, 2, 1, 1, 0, 2, P.CREAM).box(2, 3, 1, 2, k > 0 ? 1 : -4, k > 0 ? 2 : -3, P.CREAM);
        },
      })),
      {
        // Courier pennon: how the road knows to make way.
        id: 'pole', parent: 'saddle', at: [0.2, 0.1, 0.52], rest: [-0.12, 0, 0], odd: 'xz', sculpt: (s) => { s.box(0, 0, 0, 20, 0, 0, P.TIMBER).box(0, 0, 21, 21, 0, 0, P.GOLD); },
      },
      { id: 'pennon1', parent: 'pole', at: [0, 1.28, 0.03], motion: { sway: [0, 0.18, 0], freq: 0.7, phase: 0 }, odd: 'xy', scale: [0.8, 1, 1], sculpt: (s) => { s.box(0, 0, -7, 0, 0, 5, P.BROCADE).box(0, 0, -7, -7, 0, 5, P.CRIMSON).box(0, 0, 0, 0, 0, 5, P.CRIMSON); } },
      { id: 'pennon2', parent: 'pennon1', at: [0, 0, 0.375], motion: { sway: [0, 0.3, 0], freq: 0.7, phase: -1.1 }, odd: 'xy', scale: [0.8, 1, 1], sculpt: (s) => { for (let z = 0; z < 6; z++) s.box(0, 0, -7 + (z >> 1), -(z >> 1), z, z, (_x, y) => (y === -7 + (z >> 1) || y === -(z >> 1) ? P.CRIMSON : P.BROCADE)); } },
    ],
  }],
};

const mulePanniers: WearableDef = {
  id: 'mule_panniers', name: 'Pack Panniers', slot: 'saddle', budget: 1350,
  pieces: [{
    socket: 'saddle',
    bones: [
      { id: 'frame', at: [0, 0, 0], shift: [0, 0.12, 0], sculpt: (s) => { s.c(12, 0, 0, -6, 6, P.INDIGO_LIGHT).pair(5, 5, -5, -1, -6, 6, P.INDIGO_LIGHT).pair(5, 5, -6, -6, -6, 6, P.CREAM).c(8, 1, 2, -4, -3, P.TIMBER).c(8, 1, 2, 3, 4, P.TIMBER); } },
      ...[-1, 1].map((k): BoneDef => ({
        id: k < 0 ? 'basketL' : 'basketR', parent: 'frame', at: [k * 0.375, 0.06, 0], motion: { sway: [0.015, 0, 0.02], freq: 0.7, phase: k }, rest: [0, k > 0 ? 0 : Math.PI, 0],
        sculpt: (s) => {
          // Woven basket heaped with produce.
          s.round(0, 5, -8, 0, -5, 4, 1, (_x, y) => (y & 1 ? P.STRAW_DARK : P.STRAW), 'y').box(0, 5, 0, 0, -4, 3, P.WALNUT).tint(0, 5, -5, -5, -5, 4, P.WALNUT);
          s.round(1, 4, 1, 1, -4, 3, 1, k > 0 ? 0x9fbf5a : 0xd8643a, 'y').round(1, 3, 2, 2, -2, 1, 1, k > 0 ? 0xb8d470 : 0xe88a4a, 'y');
        },
      })),
      { id: 'roll', parent: 'frame', at: [0, 0.32, 0], sculpt: (s) => { s.disc('x', -7, 6, 7, P.CANVAS).disc('x', -7, -7, 4, P.CANVAS_SHADE).disc('x', 6, 6, 4, P.CANVAS_SHADE).pair(3, 3, -4, 3, -4, 3, (x, y, z) => (s.has(x, y, z) ? P.CRIMSON : null)); } },
    ],
  }],
};

export const HAND_GEAR = [curvedSaber, ritualStaff, elderStaff, halberd] as const;
export const HEAD_GEAR = [douli, scholarCap, guardHelm, phoenixCrown] as const;
export const BACK_GEAR = [clothPack, explorerPack, swordScabbard, sectCloak] as const;
export const SADDLE_GEAR = [courierSaddlebags, mulePanniers] as const;
