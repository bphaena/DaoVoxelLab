/** Puts the four zones together and hangs the encounter anchors on them. */
import { measureCost } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { ANCHORS } from './anchors';
import { buildCrown, buildGate, buildTreasury, dressCrown, growCrown } from './crown';
import { buildGauntlet, dressGauntlet, growGauntlet } from './gauntlet';
import { TreeBuilder, squircle } from './kit';
import { BOUGH_TOP } from './paint';
import { TREE_CENTER as C, TREE_DIMS, TREE_FOOTPRINT, TREE_ZONES, type TreeDungeon } from './schema';
import { dressTrunk, furnishTrunk, growTrunk, hollowTrunk } from './trunk';

/** Grow the tree from nothing. Always the same voxels; `getTreeDungeon` keeps one. */
export function buildTreeDungeon(): TreeDungeon {
  const t = new TreeBuilder();
  // Wood, then hollows, then ways through them, then dressing: see kit.ts.
  growTrunk(t);
  growGauntlet(t);
  growCrown(t);
  hollowTrunk(t);
  furnishTrunk(t);
  buildCrown(t);
  buildTreasury(t);
  buildGauntlet(t);
  buildGate(t);
  t.curb(62, (x, z) => squircle(x, z) <= 18, BOUGH_TOP);
  dressTrunk(t);
  dressGauntlet(t);
  dressCrown(t);
  t.pruneFloating();
  t.sealVoids();
  return {
    id: 'giant_hollow_spirit_tree',
    name: 'Giant Hollow Spirit-Tree',
    footprint: TREE_FOOTPRINT,
    dims: { ...TREE_DIMS },
    placement: 'surface',
    category: 'underground', // the prefab library's word for a dungeon
    sockets: [socket('S', C, 'arch'), socket('E', C, 'arch'), socket('W', C, 'arch')],
    materialCost: measureCost(t.grid),
    spots: [],
    fixtures: ANCHORS.lootChests.map((c) => ({ name: c.id, min: { x: c.x, y: c.y, z: c.z }, max: { x: c.x + 1, y: c.y + 1, z: c.z + 1 } })),
    swappableWith: [],
    grid: t.grid,
    zones: TREE_ZONES,
    ...ANCHORS,
  };
}

let grown: TreeDungeon | undefined;
/** The one shared tree. Treat it as read-only. */
export function getTreeDungeon(): TreeDungeon {
  return (grown ??= buildTreeDungeon());
}
