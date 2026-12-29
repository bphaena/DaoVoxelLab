import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { POINT_LIGHT_MARKER } from '../src/voxel/ChunkMaterial';
import { FIELD_MAX, LIGHT_RADIUS, LanternLightField, lanternFalloff } from '../src/voxel/LanternLightField';

describe('lantern light field', () => {
  it('lights the voxels around a lantern and nothing beyond its reach', () => {
    const f = new LanternLightField(64, 32, 64);
    f.add(32.5, 12.5, 32.5, 1, 0.4, 0.1);
    const near = f.sample(34, 10, 32);
    const mid = f.sample(39, 9, 32);
    expect(near[0]).toBeGreaterThan(0.1);
    expect(near[0]).toBeGreaterThan(near[1]); // keeps the lantern's warm colour
    expect(mid[0]).toBeGreaterThan(0);
    expect(mid[0]).toBeLessThan(near[0]);
    expect(f.sample(32.5 + LIGHT_RADIUS + 3, 12, 32)[0]).toBe(0);
  });

  it('goes fully dark again when the lantern is destroyed', () => {
    const f = new LanternLightField(64, 32, 64);
    f.add(20.5, 10.5, 20.5, 1, 0.4, 0.1);
    f.add(26.5, 10.5, 20.5, 0.2, 0.9, 0.8);
    f.add(20.5, 10.5, 20.5, 1, 0.4, 0.1, -1);
    f.add(26.5, 10.5, 20.5, 0.2, 0.9, 0.8, -1);
    let lit = 0;
    for (let x = 1; x < 64; x += 2) for (let y = 1; y < 32; y += 2) for (let z = 1; z < 64; z += 2) if (f.sample(x, y, z).some((v) => v > 0)) lit++;
    expect(lit).toBe(0);
  });

  it('saturates where many lights overlap instead of blowing out', () => {
    const f = new LanternLightField(64, 32, 64);
    for (let i = 0; i < 40; i++) f.add(30.5 + (i % 4), 12.5, 30.5 + Math.floor(i / 4) * 0.5, 1, 1, 1);
    expect(f.sample(31, 12, 31)[0]).toBeLessThanOrEqual(FIELD_MAX);
    expect(lanternFalloff(LIGHT_RADIUS)).toBe(0);
    expect(lanternFalloff(2)).toBeGreaterThan(lanternFalloff(6));
  });

  it("can still find three's point-light loop to exclude the pooled lantern lights", () => {
    expect(THREE.ShaderChunk.lights_fragment_begin).toContain(POINT_LIGHT_MARKER);
  });
});
