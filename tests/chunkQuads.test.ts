/**
 * The mesher's output for the whole default realm, chunk by chunk, held against a recording
 * (`tests/fixtures/m2ChunkQuads.json`): the quad count and the index count of the opaque and
 * the water mesh of every chunk that has any. A change that is meant to leave geometry alone
 * (M2's texel shading packs a new attribute and must add no quad) is proven by this staying
 * green. A change that is meant to alter the world re-records it and says so in its commit:
 *
 *   M2_RECORD=1 npx vitest run tests/chunkQuads.test.ts
 */
import { describe, expect, it } from 'vitest';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { buildRealm } from './helpers/realmWorld';

const RECORDED = (import.meta.glob('./fixtures/m2ChunkQuads.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['./fixtures/m2ChunkQuads.json'];
/** Set by `M2_RECORD=1`: write what the mesher makes now instead of holding it to the file. */
const RECORD = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.M2_RECORD;

interface Recording {
  /** World size in voxels, and how many chunks have a mesh at all. */
  size: [number, number, number];
  meshed: number;
  totals: { opaqueQuads: number; opaqueIndices: number; waterQuads: number; waterIndices: number };
  /** One row per meshed chunk: `[cx, cy, cz, opaque quads, opaque indices, water quads, water indices]`. */
  chunks: number[][];
}

function record(): Recording {
  const { world } = buildRealm();
  const chunks: number[][] = [];
  const totals = { opaqueQuads: 0, opaqueIndices: 0, waterQuads: 0, waterIndices: 0 };
  for (let cy = 0; cy < world.chunksY; cy++)
    for (let cz = 0; cz < world.chunksZ; cz++)
      for (let cx = 0; cx < world.chunksX; cx++) {
        const m = meshChunk(world, cx, cy, cz);
        const row = [cx, cy, cz, m.opaque.quadCount, m.opaque.indices.length, m.water.quadCount, m.water.indices.length];
        if (row[3] + row[4] + row[5] + row[6] === 0) continue;
        chunks.push(row);
        totals.opaqueQuads += row[3];
        totals.opaqueIndices += row[4];
        totals.waterQuads += row[5];
        totals.waterIndices += row[6];
      }
  return { size: [world.sizeX, world.sizeY, world.sizeZ], meshed: chunks.length, totals, chunks };
}

describe('the realm, meshed', () => {
  it('has the recorded quad and index count in every chunk', async () => {
    const now = record();
    let was = JSON.parse(RECORDED) as Recording;
    if (RECORD) {
      const rows = now.chunks.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
      const text = `{\n  "size": ${JSON.stringify(now.size)},\n  "meshed": ${now.meshed},\n  "totals": ${JSON.stringify(now.totals)},\n  "chunks": [\n${rows}\n  ]\n}\n`;
      // The suite itself never touches the disk; only a re-record does, through Node's own module.
      const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { writeFileSync(file: string, text: string): void };
      fs.writeFileSync('tests/fixtures/m2ChunkQuads.json', text);
      was = JSON.parse(text) as Recording;
    }
    expect(now.size).toEqual(was.size);
    // Every index is one of a quad's six: the two counts can only move together.
    for (const r of now.chunks) expect(r[4] === r[3] * 6 && r[6] === r[5] * 6, `chunk ${r[0]},${r[1]},${r[2]}`).toBe(true);
    expect(now.totals).toEqual(was.totals);
    expect(now.meshed).toBe(was.meshed);
    // Chunk by chunk, naming the first few that moved instead of printing four thousand rows.
    const key = (r: number[]) => `${r[0]},${r[1]},${r[2]}`;
    const old = new Map(was.chunks.map((r) => [key(r), r.slice(3).join('/')]));
    const moved = now.chunks.filter((r) => old.get(key(r)) !== r.slice(3).join('/')).map((r) => `${key(r)}: ${old.get(key(r)) ?? 'none'} -> ${r.slice(3).join('/')}`);
    expect(moved.slice(0, 12)).toEqual([]);
  }, 20_000);
});
