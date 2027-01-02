/**
 * M2 Gate B2: the mesher packs a face's tile into `aData.y` and the chunk shader samples the tile
 * array. The three shader rules of the plan (section 8.4) are held here as facts about the source
 * that is handed to three.js, since a wrong order compiles and only shows as a picture:
 *
 *  1. the derivatives are taken of the continuous uv, before modes 2 and 3 move the lookup, and
 *     the array is sampled once, with `textureGrad`;
 *  2. `voxTileEmis` is declared outside the colour chunk's block, so the emissive chunk reads it;
 *  3. tile detail multiplies after the `pow(0.86)` lift and before the night tint and the AO.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BLOCKS, BLOCK_COUNT, BlockId } from '../src/voxel/blocks';
import { TILE_FADE_END, TILE_FADE_START, VOXEL_EMISSIVE_FRAGMENT, createChunkMaterials, createTileTexture, supportsTileArray, voxelColorFragment } from '../src/voxel/ChunkMaterial';
import { meshChunk, type MeshArrays } from '../src/voxel/ChunkMesher';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { BLOCK_TILE_PACKED, FACE_BOTTOM, FACE_SIDE, FACE_TOP, blockTileCode, unpackTile } from '../src/voxel/textures/blockTiles';
import { TILE_LAYERS, TILE_SIZE } from '../src/voxel/textures/tiles';
import { DEFAULT_TUNING, TUNING_SLIDERS } from '../src/tuning';
import { buildTestWorld } from './helpers/npcWorld';

/** `aData.y` of every quad, keyed by the face it is on. */
function facesOf(m: MeshArrays): { side: Set<number>; top: Set<number>; bottom: Set<number> } {
  const out = { side: new Set<number>(), top: new Set<number>(), bottom: new Set<number>() };
  for (let q = 0; q < m.quadCount; q++) {
    const ny = m.normals[q * 12 + 1];
    (ny > 0 ? out.top : ny < 0 ? out.bottom : out.side).add(m.data[q * 12 + 1]);
  }
  return out;
}

describe('the mesher packs the tile into aData.y', () => {
  it('gives each face of a block its own tile code and the block variance, and nothing else moves', () => {
    for (const id of [BlockId.Grass, BlockId.WoodPlank, BlockId.Brick, BlockId.Plaster, BlockId.PaperScreen, BlockId.Lantern]) {
      const w = new VoxelWorld(48, 48, 48);
      w.fill(20, 20, 20, 23, 23, 23, id);
      const m = meshChunk(w, 1, 1, 1).opaque;
      expect(m.quadCount, BLOCKS[id].name).toBe(6); // one merged quad a side, as before tiles
      const f = facesOf(m);
      expect([...f.side]).toEqual([BLOCK_TILE_PACKED[id * 3 + FACE_SIDE]]);
      expect([...f.top]).toEqual([BLOCK_TILE_PACKED[id * 3 + FACE_TOP]]);
      expect([...f.bottom]).toEqual([BLOCK_TILE_PACKED[id * 3 + FACE_BOTTOM]]);
      for (const [face, y] of [[FACE_SIDE, [...f.side][0]], [FACE_TOP, [...f.top][0]], [FACE_BOTTOM, [...f.bottom][0]]] as const) {
        const u = unpackTile(y);
        expect(u.tile | (u.mode << 7)).toBe(blockTileCode(id, face));
        expect(u.variance).toBeCloseTo(BLOCKS[id].variance, 4);
      }
    }
  });

  it('writes one value to all four vertices of every quad of a town, each a real tile', () => {
    const { world } = buildTestWorld();
    const codes = new Set<number>();
    for (let id = 0; id < BLOCK_COUNT; id++) for (const face of [FACE_SIDE, FACE_TOP, FACE_BOTTOM] as const) codes.add(blockTileCode(id, face));
    let quads = 0;
    for (let cy = 0; cy < 2; cy++)
      for (let cz = 6; cz < 10; cz++)
        for (let cx = 6; cx < 10; cx++)
          for (const m of Object.values(meshChunk(world, cx, cy, cz))) {
            for (let q = 0; q < m.quadCount; q++) {
              const y = m.data[q * 12 + 1];
              for (let c = 1; c < 4; c++) if (m.data[(q * 4 + c) * 3 + 1] !== y) throw new Error('a quad with two tile codes');
              const u = unpackTile(y);
              if (!codes.has(u.tile | (u.mode << 7)) || u.variance < -1e-4 || u.variance > 0.5) throw new Error(`not a tile: ${y}`);
              quads++;
            }
          }
    expect(quads).toBeGreaterThan(2000);
  });
});

describe('the chunk shader', () => {
  const src = voxelColorFragment(true);
  const at = (needle: string, from = src): number => {
    const i = from.indexOf(needle);
    expect(i, `missing: ${needle}`).toBeGreaterThanOrEqual(0);
    return i;
  };

  it('rule 1: takes the derivatives of the continuous uv before any mode moves the lookup, and samples once', () => {
    const base = at('vec2 baseUv =');
    const dux = at('vec2 dux = dFdx(baseUv);');
    const duy = at('vec2 duy = dFdy(baseUv);');
    const mode2 = at('voxMode == 2.0');
    const mode3 = at('voxMode == 3.0');
    // The mip comes from those derivatives and nothing else: an explicit level, never an implicit one.
    const lod = at('float voxLod = 0.5 * log2(max(max(dot(dux, dux), dot(duy, duy)) * 256.0, 1e-8));');
    const sample = at('textureLod(uTiles, vec3(tuv, voxTile), voxLod)');
    expect(TILE_SIZE * TILE_SIZE).toBe(256);
    expect(duy).toBeLessThan(lod);
    expect(lod).toBeLessThan(sample);
    expect(base).toBeLessThan(dux);
    expect(dux).toBeLessThan(duy);
    expect(duy).toBeLessThan(mode2);
    expect(mode2).toBeLessThan(mode3);
    expect(mode3).toBeLessThan(sample);
    // The modes move `tuv`, never `baseUv`.
    expect(src).not.toMatch(/\bbaseUv(\.[xy]+)?\s*[+\-*/]=/);
    expect(src.split('baseUv =').length - 1).toBe(1);
    // One sample of the array per fragment, at an explicit level: no implicit-derivative lookup.
    expect(src.split('uTiles').length - 1).toBe(1);
    expect(src).not.toMatch(/\btexture\s*\(/);
    expect(VOXEL_EMISSIVE_FRAGMENT).not.toContain('uTiles');
  });

  it('rule 2: declares voxTileEmis outside the block, for the emissive chunk', () => {
    const decl = at('float voxTileEmis = 1.0;');
    expect(decl).toBeLessThan(src.indexOf('{'));
    // Inside the block it is assigned, not declared again (that would shadow the outer one).
    expect(src.split('float voxTileEmis').length - 1).toBe(1);
    expect(at('voxTileEmis = mix(1.0, voxT.b')).toBeGreaterThan(src.indexOf('{'));
    expect(VOXEL_EMISSIVE_FRAGMENT).toContain('mix(1.0, voxTileEmis, voxPaper)');
    // The block is balanced, so nothing else leaks into main().
    expect(src.split('{').length).toBe(src.split('}').length);
  });

  it('rule 3: multiplies tile detail after the lift and before the night tint and the AO', () => {
    const lift = at('diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.86));');
    const detail = at('diffuseColor.rgb *= mix(1.0, voxDetail.r, voxTexel);');
    const warm = at('(voxDetail.g - 1.0)');
    const lum = at('float voxLum =');
    const tint = at('uNightTint');
    const ao = at('float voxAo =');
    expect(lift).toBeLessThan(detail);
    expect(detail).toBeLessThan(warm);
    expect(warm).toBeLessThan(lum);
    expect(lum).toBeLessThan(tint);
    expect(tint).toBeLessThan(ao);
    // A tile with its own joints takes the generic seam away before the seam is applied.
    expect(at('voxLine *= 1.0 - voxT.a * voxTexel;')).toBeLessThan(at('diffuseColor.rgb *= 1.0 - voxLine * uSeam'));
  });

  it('fades the tiles out with distance and skips the sample where they do nothing', () => {
    expect(TILE_FADE_START).toBeGreaterThanOrEqual(40);
    expect(TILE_FADE_END).toBeGreaterThan(TILE_FADE_START + 32);
    const dist = at('float voxDist = length(vViewPosition);');
    const fade = at(`float voxTexel = uTexel * (1.0 - smoothstep(${TILE_FADE_START.toFixed(1)}, ${TILE_FADE_END.toFixed(1)}, voxDist));`);
    const branch = at('if (voxTexel > 0.0) {');
    expect(src.split('float voxDist').length - 1).toBe(1);
    expect(dist).toBeLessThan(fade);
    expect(fade).toBeLessThan(branch);
    // The derivatives are taken outside the branch: inside it they would be undefined.
    expect(at('vec2 duy = dFdy(baseUv);')).toBeLessThan(branch);
    expect(branch).toBeLessThan(at('textureLod('));
    // `uTexel` reaches the picture only through the faded value: at 0 the shader is the flat one.
    expect(src.split('uTexel').length - 1).toBe(1);
    expect(voxelColorFragment(false)).not.toContain('if (voxTexel');
  });

  it('reads the variance back out of the packed float', () => {
    expect(src).toContain('float voxCode = floor(vVoxData.y);');
    expect(src).toContain('float variance = fract(vVoxData.y) - 0.25;');
    expect(src).toContain(`floor(voxCode / ${TILE_LAYERS.toFixed(1)})`);
  });

  it('compiles without the sampler where the array is not to be had', () => {
    const flat = voxelColorFragment(false);
    expect(flat).not.toContain('uTiles');
    expect(flat).not.toContain('textureLod');
    expect(flat).toContain('float voxTileEmis = 1.0;');
    expect(flat).toContain('float variance = fract(vVoxData.y) - 0.25;');
  });
});

describe('createChunkMaterials', () => {
  const compile = (material: THREE.Material, lib: { vertexShader: string; fragmentShader: string }) => {
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
    (material.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    return shader;
  };

  it('builds the 16 x 16 x 128 array with the sampling the atlas asks for', () => {
    const t = createTileTexture();
    expect(t.isDataArrayTexture).toBe(true);
    expect([t.image.width, t.image.height, t.image.depth]).toEqual([TILE_SIZE, TILE_SIZE, TILE_LAYERS]);
    expect((t.image.data as Uint8Array).length).toBe(TILE_SIZE * TILE_SIZE * 4 * TILE_LAYERS);
    expect(t.format).toBe(THREE.RGBAFormat);
    expect(t.type).toBe(THREE.UnsignedByteType);
    expect(t.colorSpace).toBe(THREE.NoColorSpace);
    expect([t.wrapS, t.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    expect(t.magFilter).toBe(THREE.NearestFilter);
    expect(t.minFilter).toBe(THREE.NearestMipmapLinearFilter);
    expect(t.generateMipmaps).toBe(true);
  });

  it('adds the tiles to the opaque program alone, under a new cache key', () => {
    const m = createChunkMaterials();
    expect(m.tiles).not.toBeNull();
    expect(m.uniforms.uTiles.value).toBe(m.tiles);
    expect(m.uniforms.uTexel.value).toBe(1);
    expect(m.opaque.customProgramCacheKey()).toBe('dao-voxel-opaque-2');
    expect(m.opaque.userData.uTexel).toBe(m.uniforms.uTexel);
    const opaque = compile(m.opaque, THREE.ShaderLib.lambert);
    expect(opaque.fragmentShader).toContain('uniform mediump sampler2DArray uTiles;');
    expect(opaque.fragmentShader.split('textureLod(uTiles').length - 1).toBe(1);
    expect(opaque.fragmentShader.indexOf('float voxTileEmis = 1.0;')).toBeLessThan(opaque.fragmentShader.indexOf('mix(1.0, voxTileEmis, voxPaper)'));
    expect(opaque.uniforms.uTexel).toBe(m.uniforms.uTexel);
    // No new attribute: the vertex stage is what it was.
    expect(opaque.vertexShader.split('attribute ').length - 1).toBe(1);

    // The water material is untouched: same key, and not a word about tiles in its source.
    expect(m.water.customProgramCacheKey()).toBe('dao-voxel-water');
    const water = compile(m.water, THREE.ShaderLib.phong);
    expect(water.fragmentShader).not.toContain('uTiles');
    expect(water.fragmentShader).not.toContain('uTexel');
    expect(water.fragmentShader).not.toContain('voxTileEmis');
  });

  it('falls back to flat colour, with the strength held at 0, when the array is refused', () => {
    const m = createChunkMaterials({ tiles: false });
    expect(m.tiles).toBeNull();
    expect(m.uniforms.uTexel.value).toBe(0);
    expect(m.opaque.customProgramCacheKey()).toBe('dao-voxel-opaque-2-flat');
    const opaque = compile(m.opaque, THREE.ShaderLib.lambert);
    expect(opaque.fragmentShader).not.toContain('sampler2DArray');
    expect(opaque.fragmentShader).toContain('uniform float uTexel;');

    // A context that is not WebGL2, or one that throws, is a no; no renderer at all is a yes
    // (three only draws on WebGL2, which promises 256 layers).
    expect(supportsTileArray(undefined)).toBe(true);
    expect(supportsTileArray({ getContext: () => ({}) } as unknown as THREE.WebGLRenderer)).toBe(false);
    expect(supportsTileArray({ getContext: () => { throw new Error('lost'); } } as unknown as THREE.WebGLRenderer)).toBe(false);
  });

  it('has a Tuner slider named "Block texture", 0 to 1, on by default', () => {
    const row = TUNING_SLIDERS.find((s) => s.key === 'blockTexture');
    expect(row).toMatchObject({ label: 'Block texture', min: 0, max: 1 });
    expect(DEFAULT_TUNING.blockTexture).toBe(1);
  });
});
