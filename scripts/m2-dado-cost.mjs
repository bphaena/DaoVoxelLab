/**
 * M2 Gate B, decision 12: what would a true plaster dado cost in triangles?
 *
 *   node scripts/m2-dado-cost.mjs            # prints the table
 *   node scripts/m2-dado-cost.mjs --out docs/perf/m2-dado-cost.json
 *
 * A measurement, not a feature: nothing here is shipped. The dado would be one more bit in the
 * greedy mesher's merge key, set on the SIDE faces of a plaster voxel whose block below is not
 * plaster (the foot row of a wall), so those faces take a darker tile. Faces whose keys differ
 * cannot merge, so the foot row splits off every wall quad it used to share.
 *
 * The bit is emulated without touching the mesher, one chunk at a time (quads never merge
 * across chunks): the chunk's foot-row voxels are swapped for a stand-in opaque block that the
 * chunk does not hold (one for Plaster, one for PlasterWarm), the chunk is meshed, and the voxels
 * are put back. Opacity, and with it face culling and AO, is unchanged; only the id in the key
 * differs, which is exactly what the extra bit would do to a side face. Top and bottom faces
 * would not carry the bit, so their counts are taken from the untouched chunk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : null;

const server = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { buildRealm } = await server.ssrLoadModule('/tests/helpers/realmWorld.ts');
  const { meshChunk } = await server.ssrLoadModule('/src/voxel/ChunkMesher.ts');
  const { BlockId, BLOCK_COUNT, OPAQUE, FOLIAGE } = await server.ssrLoadModule('/src/voxel/blocks.ts');

  const { world } = buildRealm();

  /** Opaque quads of one chunk: `[side, topAndBottom]`. */
  const count = (cx, cy, cz) => {
    const m = meshChunk(world, cx, cy, cz).opaque;
    let side = 0, flat = 0;
    // Four vertices to a quad, all with the quad's normal: read the first one's y.
    for (let q = 0; q < m.quadCount; q++) (m.normals[q * 12 + 1] !== 0 ? flat++ : side++);
    return [side, flat];
  };

  const isPlaster = (id) => id === BlockId.Plaster || id === BlockId.PlasterWarm;
  let plaster = 0, footVoxels = 0, quadsBefore = 0, quadsAfter = 0, chunksSplit = 0;
  const held = new Uint32Array(BLOCK_COUNT);
  for (let cy = 0; cy < world.chunksY; cy++)
    for (let cz = 0; cz < world.chunksZ; cz++)
      for (let cx = 0; cx < world.chunksX; cx++) {
        const [side, flat] = count(cx, cy, cz);
        quadsBefore += side + flat;
        // The chunk's foot row, and what the chunk holds (to find two opaque blocks it does not).
        held.fill(0);
        const foot = [];
        for (let y = cy * 16; y < cy * 16 + 16; y++)
          for (let z = cz * 16; z < cz * 16 + 16; z++)
            for (let x = cx * 16; x < cx * 16 + 16; x++) {
              const id = world.getBlock(x, y, z);
              held[id]++;
              if (!isPlaster(id)) continue;
              plaster++;
              if (!isPlaster(world.getBlock(x, y - 1, z))) foot.push([x, y, z, id]);
            }
        if (!foot.length) {
          quadsAfter += side + flat;
          continue;
        }
        const spare = [];
        for (let id = 1; id < BLOCK_COUNT && spare.length < 2; id++) if (held[id] === 0 && OPAQUE[id] === 1 && FOLIAGE[id] === 0) spare.push(id);
        if (spare.length < 2) throw new Error(`chunk ${cx},${cy},${cz} holds every opaque block: no stand-in for the dado bit`);
        for (const [x, y, z, id] of foot) world.setBlock(x, y, z, id === BlockId.Plaster ? spare[0] : spare[1]);
        const [sideSplit] = count(cx, cy, cz);
        for (const [x, y, z, id] of foot) world.setBlock(x, y, z, id);
        quadsAfter += sideSplit + flat;
        footVoxels += foot.length;
        if (sideSplit !== side) chunksSplit++;
      }

  const extra = quadsAfter - quadsBefore;
  const result = {
    realm: `${world.sizeX}x${world.sizeY}x${world.sizeZ}`,
    plasterVoxels: plaster,
    footRowVoxels: footVoxels,
    chunksWithMoreQuads: chunksSplit,
    opaqueQuads: { now: quadsBefore, withDado: quadsAfter, extra, percent: Math.round((extra / quadsBefore) * 10000) / 100 },
    triangles: { now: quadsBefore * 2, withDado: quadsAfter * 2, extra: extra * 2 },
    vertices: { extra: extra * 4 },
  };
  console.table({
    'plaster voxels': { value: plaster },
    'foot-row voxels': { value: footVoxels },
    'chunks that gain quads': { value: chunksSplit },
    'opaque quads now': { value: quadsBefore },
    'opaque quads with the dado': { value: quadsAfter },
    'extra quads': { value: extra },
    'extra triangles': { value: extra * 2 },
    'extra, % of the realm': { value: result.opaqueQuads.percent },
  });
  if (OUT) {
    fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
  }
} finally {
  await server.close();
}
