/**
 * M2 Gate B: the procedural block tiles (`src/voxel/textures/`). Every block id and face has a
 * tile; every tile keeps the far field what it was (mean exactly neutral in R, G and B); the
 * generator is deterministic; the mesher's packed attribute unpacks to what went in; and the
 * directory is as headless as the sim.
 */
import { describe, expect, it } from 'vitest';
import { BLOCKS, BLOCK_COUNT, BlockId, FOLIAGE } from '../src/voxel/blocks';
import {
  BLOCK_TILES, BLOCK_TILE_PACKED, FACE_BOTTOM, FACE_SIDE, FACE_TOP, MAX_VARIANCE, PACK_BIAS, SHEET_HEIGHT, SHEET_WIDTH, TILES, TILE_BITS, TILE_BYTES,
  TILE_LAYERS, TILE_LAYERS_USED, TILE_MASK, TILE_NAMES, TILE_NEUTRAL, TILE_SAMPLING, TILE_SIZE, TILE_TEXELS, VariantMode, blockTileCode,
  buildContactSheet, buildTileAtlas, drawTile, isFlatLayer, packTile, tileAt, tileCode, unpackTile,
} from '../src/voxel/textures';

const FACES = [['side', FACE_SIDE], ['top', FACE_TOP], ['bottom', FACE_BOTTOM]] as const;
const mean = (bytes: Uint8Array, channel: number): number => {
  let sum = 0;
  for (let i = channel; i < bytes.length; i += 4) sum += bytes[i];
  return sum / (bytes.length / 4);
};

describe('the block tile table', () => {
  it('has a row for every block id, with a code for each of its three faces', () => {
    expect(BLOCK_COUNT).toBe(46);
    expect(BLOCKS.length).toBe(BLOCK_COUNT);
    expect(BLOCK_TILES.length).toBe(BLOCK_COUNT);
    for (let id = 0; id < BLOCK_COUNT; id++)
      for (const [name, face] of FACES) {
        const code = BLOCK_TILES[id][name];
        expect(Number.isInteger(code) && code >= 0 && code < 4 << TILE_BITS, `${BLOCKS[id].name} ${name}`).toBe(true);
        expect(blockTileCode(id, face)).toBe(code);
      }
  });

  it('never indexes past the last layer, and points every face at a layer its family owns', () => {
    for (let id = 0; id < BLOCK_COUNT; id++)
      for (const [name] of FACES) {
        const code = BLOCK_TILES[id][name], tile = code & TILE_MASK, mode = code >> TILE_BITS;
        expect(tile + (mode === 1 ? 3 : 0), `${BLOCKS[id].name} ${name}`).toBeLessThan(TILE_LAYERS);
        const owner = tileAt(tile);
        expect(owner, `${BLOCKS[id].name} ${name} shows a spare layer`).not.toBeNull();
        // A face starts at its family's first layer; a hashed face has all four of them to pick from.
        expect(owner!.variant).toBe(0);
        if (mode === VariantMode.Hash4) expect(TILES[owner!.name].variants, `${BLOCKS[id].name} ${name}`).toBe(4);
      }
  });

  it('keeps every variance where the packing can carry it', () => {
    for (const b of BLOCKS) {
      expect(b.variance, b.name).toBeGreaterThanOrEqual(0);
      expect(b.variance <= 0.5, b.name).toBe(true);
      expect(b.variance).toBeLessThanOrEqual(MAX_VARIANCE);
    }
    expect(PACK_BIAS + MAX_VARIANCE).toBeLessThan(1);
  });

  it('leaves what glows, grows or is not drawn without detail, and gives every other block some', () => {
    const flat = [BlockId.Air, BlockId.Lantern, BlockId.SpiritLantern, BlockId.SpiritCrystal, BlockId.OvenGlow, BlockId.Water, BlockId.Barrier];
    for (let id = 0; id < BLOCK_COUNT; id++) {
      const plain = flat.includes(id) || FOLIAGE[id] === 1;
      for (const [name] of FACES) expect((BLOCK_TILES[id][name] & TILE_MASK) === TILES.flat.layer, `${BLOCKS[id].name} ${name}`).toBe(plain);
    }
  });

  it('uses the modes the plan gives each family', () => {
    const mode = (id: BlockId, face: 'top' | 'side' | 'bottom' = 'side') => BLOCK_TILES[id][face] >> TILE_BITS;
    for (const id of [BlockId.Brick, BlockId.FortressStone, BlockId.WardedWall]) expect(mode(id)).toBe(VariantMode.RowOffset);
    for (const id of [BlockId.WoodPlank, BlockId.Crate, BlockId.Stone, BlockId.CaveStone, BlockId.Cobble, BlockId.CobbleMossy, BlockId.Plaster, BlockId.PlasterWarm, BlockId.PlazaTile]) expect(mode(id)).toBe(VariantMode.Hash4);
    for (const id of [BlockId.Dirt, BlockId.Sand, BlockId.RedSand, BlockId.RedRock, BlockId.RedRockDark, BlockId.BambooLeaves, BlockId.PineLeaves, BlockId.BlossomLeaves, BlockId.Thatch]) expect(mode(id)).toBe(VariantMode.HashMirror);
    expect(mode(BlockId.Grass, 'top')).toBe(VariantMode.HashMirror);
    expect(mode(BlockId.TilledSoil, 'top')).toBe(VariantMode.HashMirror);
    for (const id of [BlockId.RoofSlate, BlockId.RoofRidge, BlockId.PaperScreen]) expect(mode(id)).toBe(VariantMode.Single);
  });
});

describe('the tiles', () => {
  it('fit in the 128 layers with room to spare, without overlapping', () => {
    expect(TILE_LAYERS).toBe(128);
    expect(TILE_LAYERS).toBe(1 << TILE_BITS);
    expect(TILE_LAYERS_USED).toBeLessThanOrEqual(TILE_LAYERS);
    let next = 0;
    for (const name of TILE_NAMES) {
      expect(TILES[name].layer, name).toBe(next);
      expect([1, 4]).toContain(TILES[name].variants);
      next += TILES[name].variants;
    }
    expect(next).toBe(TILE_LAYERS_USED);
    expect(TILES.flat.layer).toBe(0);
  });

  it('every tile has a mean of 128 (within 1) in R and in G, so a block far away is its palette colour', () => {
    for (let layer = 0; layer < TILE_LAYERS; layer++) {
      const bytes = drawTile(layer);
      expect(bytes.length).toBe(TILE_BYTES);
      expect(Math.abs(mean(bytes, 0) - TILE_NEUTRAL), `layer ${layer} R`).toBeLessThanOrEqual(1);
      expect(Math.abs(mean(bytes, 1) - TILE_NEUTRAL), `layer ${layer} G`).toBeLessThanOrEqual(1);
      // The generator does better than the bound: the three means are exact.
      expect(mean(bytes, 0)).toBe(TILE_NEUTRAL);
      expect(mean(bytes, 1)).toBe(TILE_NEUTRAL);
      expect(mean(bytes, 2)).toBe(TILE_NEUTRAL);
    }
  });

  it('every family draws something, and its variants differ from one another', () => {
    for (const name of TILE_NAMES) {
      if (name === 'flat') continue;
      const first = drawTile(TILES[name].layer);
      let lo = 255, hi = 0;
      for (let i = 0; i < TILE_BYTES; i += 4) { lo = Math.min(lo, first[i]); hi = Math.max(hi, first[i]); }
      expect(hi - lo, `${name} has no detail`).toBeGreaterThanOrEqual(12);
      // Detail, not damage: no texel blacks a face out or doubles its brightness.
      expect(lo, name).toBeGreaterThanOrEqual(48);
      expect(hi, name).toBeLessThanOrEqual(208);
      for (let v = 1; v < TILES[name].variants; v++) expect(drawTile(TILES[name].layer + v), `${name} variant ${v}`).not.toEqual(first);
    }
  });

  it('alpha is all or nothing across a tile (its own seams, or the generic one)', () => {
    for (let layer = 0; layer < TILE_LAYERS; layer++) {
      const bytes = drawTile(layer), a = bytes[3];
      expect([0, 255]).toContain(a);
      for (let i = 3; i < TILE_BYTES; i += 4) expect(bytes[i]).toBe(a);
    }
    for (const name of ['plank', 'brick', 'ashlar', 'roofTile', 'paper', 'plaster', 'paver', 'cobble'] as const) expect(drawTile(TILES[name].layer)[3], name).toBe(255);
    for (const name of ['flat', 'grass', 'soil', 'sand', 'strata', 'pineNeedles', 'stone'] as const) expect(drawTile(TILES[name].layer)[3], name).toBe(0);
  });

  it('only the paper screen draws in the emissive mask: bars dark, panes lit', () => {
    for (const name of TILE_NAMES) {
      const bytes = drawTile(TILES[name].layer);
      let lo = 255, hi = 0;
      for (let i = 2; i < TILE_BYTES; i += 4) { lo = Math.min(lo, bytes[i]); hi = Math.max(hi, bytes[i]); }
      if (name !== 'paper') expect([lo, hi], name).toEqual([TILE_NEUTRAL, TILE_NEUTRAL]);
      else {
        expect(lo).toBeLessThan(90);
        expect(hi).toBeGreaterThan(160);
        // A bar texel (the frame's corner) against the middle of a pane.
        const at = (x: number, y: number) => (x + y * TILE_SIZE) * 4;
        expect(bytes[at(0, 0) + 2]).toBeLessThan(bytes[at(2, 2) + 2]);
        expect(bytes[at(5, 7) + 2]).toBeLessThan(bytes[at(7, 7) + 2]);
        expect(bytes[at(0, 0)]).toBeLessThan(bytes[at(2, 2)]);
      }
    }
  });

  it('the plaster course line is at the foot of the voxel', () => {
    const bytes = drawTile(TILES.plaster.layer);
    const row = (y: number) => { let s = 0; for (let x = 0; x < TILE_SIZE; x++) s += bytes[(x + y * TILE_SIZE) * 4]; return s / TILE_SIZE; };
    for (let y = 2; y < TILE_SIZE; y++) expect(row(0), `row ${y}`).toBeLessThan(row(y));
  });

  it('is deterministic: the same bytes twice, tile by tile and as a whole', () => {
    for (let layer = 0; layer < TILE_LAYERS_USED; layer++) expect(drawTile(layer)).toEqual(drawTile(layer));
    const atlas = buildTileAtlas();
    const again = new Uint8Array(TILE_LAYERS * TILE_BYTES);
    for (let layer = 0; layer < TILE_LAYERS; layer++) again.set(drawTile(layer), layer * TILE_BYTES);
    expect(again).toEqual(atlas.data);
    // A fingerprint of the whole array: a change to any tile is a change to this number, on purpose.
    let h = 2166136261;
    for (let i = 0; i < atlas.data.length; i++) h = Math.imul(h ^ atlas.data[i], 16777619) >>> 0;
    expect(h).toBe(ATLAS_FINGERPRINT);
  });
});

/** FNV-1a of the 131,072 atlas bytes. Re-record it (the failing test prints the new value) when a tile is retuned. */
const ATLAS_FINGERPRINT = 1296823675;

describe('the atlas', () => {
  it('is 128 layers of 16 x 16 RGBA8, sampled as the plan says', () => {
    const atlas = buildTileAtlas();
    expect([atlas.width, atlas.height, atlas.depth]).toEqual([16, 16, 128]);
    expect(atlas.data.length).toBe(16 * 16 * 128 * 4);
    expect(TILE_TEXELS).toBe(256);
    expect(TILE_SAMPLING).toEqual({ wrap: 'repeat', magFilter: 'nearest', minFilter: 'nearest-mipmap-linear', generateMipmaps: true });
    expect(buildTileAtlas()).toBe(atlas);
  });

  it('layer 0 and every spare layer are flat 128', () => {
    const atlas = buildTileAtlas();
    expect(isFlatLayer(atlas, 0)).toBe(true);
    for (let layer = 1; layer < TILE_LAYERS; layer++) expect(isFlatLayer(atlas, layer), `layer ${layer}`).toBe(layer >= TILE_LAYERS_USED);
  });

  it('the contact sheet is 256 x 128 and holds every layer, the right way up', () => {
    const atlas = buildTileAtlas(), sheet = buildContactSheet(atlas);
    expect([SHEET_WIDTH, SHEET_HEIGHT]).toEqual([256, 128]);
    expect(sheet.length).toBe(256 * 128 * 4);
    for (let layer = 0; layer < TILE_LAYERS; layer++) {
      const ox = (layer % 16) * 16, oy = Math.floor(layer / 16) * 16;
      for (const [x, y] of [[0, 0], [15, 0], [3, 9], [15, 15]]) {
        const from = layer * TILE_BYTES + (x + y * 16) * 4, to = (ox + x + (oy + 15 - y) * 256) * 4;
        for (let c = 0; c < 4; c++) expect(sheet[to + c]).toBe(atlas.data[from + c]);
      }
    }
  });
});

describe('packing a tile into aData.y', () => {
  it('round-trips tile, mode and variance for every combination the table can hold', () => {
    const f32 = new Float32Array(1);
    for (let tile = 0; tile < TILE_LAYERS; tile++)
      for (const mode of [0, 1, 2, 3] as const)
        for (const variance of [0, 0.02, 0.05, 0.1, 0.14, 0.2, MAX_VARIANCE]) {
          // Through a float32, as the vertex buffer stores it.
          f32[0] = packTile(tileCode(tile, mode), variance);
          const back = unpackTile(f32[0]);
          expect(back.tile).toBe(tile);
          expect(back.mode).toBe(mode);
          expect(Math.abs(back.variance - variance)).toBeLessThan(1e-4);
        }
    expect(packTile(tileCode(127, 3), MAX_VARIANCE)).toBe(511.75);
  });

  it('survives the little an interpolator may move it', () => {
    for (const nudge of [-1e-3, 1e-3]) {
      const back = unpackTile(packTile(tileCode(91, 2), 0) + nudge);
      expect([back.tile, back.mode]).toEqual([91, 2]);
      const top = unpackTile(packTile(tileCode(91, 2), MAX_VARIANCE) + nudge);
      expect([top.tile, top.mode]).toEqual([91, 2]);
    }
  });

  it('the packed table the mesher reads is the block table and the palette variance', () => {
    expect(BLOCK_TILE_PACKED.length).toBe(BLOCK_COUNT * 3);
    for (let id = 0; id < BLOCK_COUNT; id++)
      for (const [name, face] of FACES) {
        const back = unpackTile(BLOCK_TILE_PACKED[id * 3 + face]);
        expect(back.tile | (back.mode << TILE_BITS), `${BLOCKS[id].name} ${name}`).toBe(BLOCK_TILES[id][name]);
        expect(Math.abs(back.variance - BLOCKS[id].variance)).toBeLessThan(1e-4);
      }
  });
});

describe('purity', () => {
  const RAW = import.meta.glob('../src/voxel/textures/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const FORBIDDEN: [RegExp, string][] = [
    [/\bfrom\s+['"]three(\/[^'"]*)?['"]/, "imports 'three'"],
    [/\b(require|import)\s*\(\s*['"]three/, "requires 'three'"],
    [/\bTHREE\s*\./, 'uses THREE'],
    [/\bdocument\s*[.[]/, 'touches document'],
    [/\bwindow\s*[.[]/, 'touches window'],
    [/\bglobalThis\b/, 'touches globalThis'],
    [/\bnavigator\s*\./, 'touches navigator'],
    [/\b(HTMLCanvasElement|OffscreenCanvas|ImageData|WebGL\w*RenderingContext)\b/, 'touches a canvas'],
    [/\bMath\s*\.\s*random\b/, 'uses Math.random'],
    [/\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bDate\s*\(/, 'uses Date'],
    [/\bperformance\s*\./, 'uses performance'],
    [/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/, 'uses timers'],
    [/\bfrom\s+['"]node:/, 'imports a node builtin'],
  ];

  it('has the four files to scan', () => {
    expect(Object.keys(RAW).map((f) => f.split('/').pop()).sort()).toEqual(['atlas.ts', 'blockTiles.ts', 'index.ts', 'tiles.ts']);
  });

  for (const [file, src] of Object.entries(RAW)) {
    it(`${file.split('/').pop()} is headless`, () => {
      const code = strip(src);
      for (const [re, what] of FORBIDDEN) expect(re.test(code), `${file} ${what}`).toBe(false);
      // It may import its own directory and the block palette, and nothing else.
      for (const m of code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) expect(['./tiles', './blockTiles', './atlas', '../blocks'], `${file} imports ${m[1]}`).toContain(m[1]);
    });
  }
});
