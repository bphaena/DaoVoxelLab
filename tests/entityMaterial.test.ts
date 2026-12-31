/**
 * Entities and villagers in the street's lantern light: which uniforms a material follows, and
 * what `lanternLit` adds to a three material (and what it leaves alone).
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createChunkMaterials } from '../src/voxel/ChunkMaterial';
import { LIGHT_VOLUME_KEYS } from '../src/voxel/LanternLightField';
import { bindEntityUniforms, createEntityMaterial, lanternLit } from '../src/voxel/entities/material';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };

/** What three hands `onBeforeCompile`: the library shader of the material's type. */
function compile(material: THREE.Material, lib: 'lambert' | 'standard'): Shader {
  const source = THREE.ShaderLib[lib];
  const shader: Shader = { uniforms: THREE.UniformsUtils.clone(source.uniforms), vertexShader: source.vertexShader, fragmentShader: source.fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}

afterEach(() => bindEntityUniforms(null));

describe('the uniforms an entity material follows', () => {
  it('are its own without a world, and the bound world\'s from then on', () => {
    const alone = compile(createEntityMaterial(), 'lambert');
    const world = createChunkMaterials().uniforms;
    bindEntityUniforms(world);
    const bound = compile(createEntityMaterial(), 'lambert');
    for (const name of ['uEmissive', 'uNight', 'uNightTint', ...LIGHT_VOLUME_KEYS] as const) {
      expect(bound.uniforms[name], name).toBe(world[name]);
      expect(alone.uniforms[name], name).not.toBe(world[name]);
    }
    // Given uniforms win over the bound ones.
    const other = createChunkMaterials().uniforms;
    expect(compile(createEntityMaterial(other), 'lambert').uniforms.uLantern).toBe(other.uLantern);
    bindEntityUniforms(null);
    expect(compile(createEntityMaterial(), 'lambert').uniforms.uLantern).not.toBe(world.uLantern);
  });

  it('reads the light volume where the vertex is drawn, after skinning', () => {
    const { vertexShader } = compile(createEntityMaterial(), 'lambert');
    const world = vertexShader.indexOf('vEntWorld = (modelMatrix * vec4(transformed, 1.0)).xyz');
    expect(world).toBeGreaterThan(vertexShader.indexOf('#include <skinning_vertex>'));
    expect(world).toBeLessThan(vertexShader.indexOf('#include <project_vertex>'));
    expect(vertexShader).toContain('normalize(mat3(modelMatrix) * objectNormal)');
  });
});

describe('lanternLit', () => {
  it('adds the light volume to a standard material and nothing else', () => {
    const world = createChunkMaterials().uniforms;
    const plain = THREE.ShaderLib.standard;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    expect(lanternLit(material, world)).toBe(material);
    const shader = compile(material, 'standard');

    for (const name of LIGHT_VOLUME_KEYS) expect(shader.uniforms[name], name).toBe(world[name]);
    // None of the entity look: no night tint, no emissive of its own, no albedo lift.
    for (const name of ['uEmissive', 'uNight', 'uNightTint']) expect(shader.uniforms[name], name).toBeUndefined();
    expect(shader.fragmentShader).not.toContain('pow(diffuseColor.rgb');

    // The vertex shader gains the world position, after skinning; the fragment shader the volume
    // term, scaled by uLantern (0 by day: it then adds exactly nothing).
    expect(shader.vertexShader.replace(/\s+/g, ' ')).toContain('#include <skinning_vertex> vEntWorld = (modelMatrix * vec4(transformed, 1.0)).xyz');
    const term = shader.fragmentShader.indexOf('lanternVolume(vEntWorld) * (');
    expect(term).toBeGreaterThan(shader.fragmentShader.indexOf('#include <lights_fragment_end>'));
    expect(shader.fragmentShader.slice(term, term + 80)).toContain('* uLantern)');
    expect(shader.fragmentShader).toContain('reflectedLight.indirectDiffuse += lvLit');

    // The pooled lantern lights are dropped (the volume holds them); no other light is touched.
    expect(shader.fragmentShader).not.toContain('#include <lights_fragment_begin>');
    expect(shader.fragmentShader).toContain('directLight.color = vec3( 0.0 );');
    expect(shader.fragmentShader).not.toContain('min( directLight.color');

    // Everything else is three's own shader.
    const strip = (s: string): string => s.replace(/\s+/g, '');
    expect(shader.vertexShader.length).toBeLessThan(plain.vertexShader.length + 400);
    expect(strip(shader.vertexShader)).toContain(strip(plain.vertexShader.slice(plain.vertexShader.indexOf('#include <skinning_vertex>') + 30)));
  });

  it('gives its programs a key of their own and asks for a recompile', () => {
    const material = new THREE.MeshLambertMaterial();
    const version = material.version;
    lanternLit(material, createChunkMaterials().uniforms);
    expect(material.customProgramCacheKey()).toBe('dao-lantern-lit');
    expect(material.customProgramCacheKey()).not.toBe(createEntityMaterial().customProgramCacheKey());
    expect(material.version).toBeGreaterThan(version);
  });

  it('follows the bound world when given no uniforms', () => {
    const world = createChunkMaterials().uniforms;
    bindEntityUniforms(world);
    const shader = compile(lanternLit(new THREE.MeshStandardMaterial()), 'standard');
    expect(shader.uniforms.uLantern).toBe(world.uLantern);
    expect(shader.uniforms.uLightVol).toBe(world.uLightVol);
  });
});
