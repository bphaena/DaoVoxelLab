/**
 * Golden Rule #1: the village sim is a pure, headless module. This test reads every file under
 * src/sim and fails if any of them reaches for three.js, the DOM, the wall clock, an unseeded
 * random source, or a module outside src/sim.
 *
 * The same scan covers the social engine (src/social, self-contained) and the bridge between
 * the two (src/bridge, which may import src/sim and src/social and nothing else).
 */
import { describe, expect, it } from 'vitest';

// Raw source of every sim file, keyed by its path relative to this test ('../src/sim/x.ts').
const RAW = import.meta.glob('../src/sim/**/*.{ts,tsx,js,mjs}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const SIM_PREFIX = '../src/sim/';

/** Resolve `spec` against the folder of `from` (both posix, relative to this test). */
function resolveSpec(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/** Remove comments so prose such as "no Math.random here" does not trip the scan. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

const FORBIDDEN: [RegExp, string][] = [
  [/\bfrom\s+['"]three(\/[^'"]*)?['"]/, "imports 'three'"],
  [/\b(require|import)\s*\(\s*['"]three/, "requires 'three'"],
  [/\bdocument\s*[.[]/, 'touches document'],
  [/\bwindow\s*[.[]/, 'touches window'],
  [/\bglobalThis\b/, 'touches globalThis'],
  [/\bnavigator\s*\./, 'touches navigator'],
  [/\blocalStorage\b/, 'touches localStorage'],
  [/\bMath\s*\.\s*random\b/, 'uses Math.random'],
  [/\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bDate\s*\(/, 'uses Date'],
  [/\bperformance\s*\./, 'uses performance'],
  [/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/, 'uses timers'],
  [/\bfrom\s+['"]node:/, 'imports a node builtin'],
];

const files = Object.keys(RAW).sort();

describe('src/sim purity', () => {
  it('has the sim files to scan', () => {
    const names = files.map((f) => f.slice(SIM_PREFIX.length));
    expect(files.every((f) => f.startsWith(SIM_PREFIX))).toBe(true);
    expect(names).toContain('index.ts');
    expect(names).toContain('layout.ts');
    // The technique grammar (M2) is sim code like the rest.
    for (const f of ['runes', 'grammar', 'compile', 'cost', 'forms', 'intents', 'index']) expect(names).toContain(`techniques/${f}.ts`);
    // So are the player's techniques, the schools and the trail packs in the realm's state.
    for (const f of ['schools', 'techniques', 'trailPacks']) expect(names).toContain(`world/${f}.ts`);
    expect(names.length).toBeGreaterThanOrEqual(10);
  });

  for (const file of files) {
    const rel = file.slice(SIM_PREFIX.length);
    it(`${rel} is pure`, () => {
      const code = stripComments(RAW[file]);
      expect(code.length).toBeGreaterThan(0);
      for (const [re, what] of FORBIDDEN) {
        expect(re.test(code), `${rel} ${what}`).toBe(false);
      }
      // Every import / re-export must stay inside src/sim.
      const specs = [...code.matchAll(/\b(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
      specs.push(...[...code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
      specs.push(...[...code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
      for (const spec of specs) {
        expect(spec.startsWith('.'), `${rel} imports bare module '${spec}'`).toBe(true);
        const target = resolveSpec(file, spec) + '/';
        expect(target.startsWith(SIM_PREFIX), `${rel} imports '${spec}', which leaves src/sim`).toBe(true);
      }
    });
  }

  it('the scanner itself catches violations', () => {
    const bad = stripComments("import * as THREE from 'three';\nconst r = Math.random(); const t = Date.now(); // ok\n");
    const hits = FORBIDDEN.filter(([re]) => re.test(bad)).map(([, what]) => what);
    expect(hits).toEqual(expect.arrayContaining(["imports 'three'", 'uses Math.random', 'uses Date']));
    expect(stripComments('// Math.random() in a comment\nconst a = 1; /* Date.now() */')).not.toMatch(/random|Date/);
    expect(resolveSpec('../src/sim/index.ts', './types') + '/').toBe('../src/sim/types/');
    expect((resolveSpec('../src/sim/index.ts', '../voxel/blocks') + '/').startsWith(SIM_PREFIX)).toBe(false);
    expect((resolveSpec('../src/sim/index.ts', '..') + '/').startsWith(SIM_PREFIX)).toBe(false);
  });
});

// ---------------------------------------------------------------- social engine + bridge

const LAYERS: { name: string; prefix: string; raw: Record<string, string>; allowed: string[]; min: number; has: string[] }[] = [
  {
    name: 'src/social',
    prefix: '../src/social/',
    raw: import.meta.glob('../src/social/**/*.{ts,tsx,js,mjs}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
    allowed: ['../src/social/'],
    min: 10,
    // The per-town casts live one directory down: the scan must reach them.
    has: ['cast.ts', 'casts/index.ts', 'casts/emeraldHollow.ts', 'casts/redstoneGorge.ts'],
  },
  {
    name: 'src/bridge',
    prefix: '../src/bridge/',
    raw: import.meta.glob('../src/bridge/**/*.{ts,tsx,js,mjs}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
    allowed: ['../src/bridge/', '../src/sim/', '../src/social/'],
    min: 3,
    has: ['SocialBridge.ts', 'WorldBridge.ts', 'index.ts'],
  },
];

for (const layer of LAYERS) {
  describe(`${layer.name} purity`, () => {
    const names = Object.keys(layer.raw).sort();
    it('has files to scan', () => {
      expect(names.length).toBeGreaterThanOrEqual(layer.min);
      for (const rel of layer.has) expect(names, `${layer.name}/${rel} is not scanned`).toContain(layer.prefix + rel);
    });
    for (const file of names) {
      const rel = file.slice(layer.prefix.length);
      it(`${rel} is pure`, () => {
        const code = stripComments(layer.raw[file]);
        for (const [re, what] of FORBIDDEN) expect(re.test(code), `${rel} ${what}`).toBe(false);
        const specs = [...code.matchAll(/\b(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
        specs.push(...[...code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
        for (const spec of specs) {
          expect(spec.startsWith('.'), `${rel} imports bare module '${spec}'`).toBe(true);
          const target = resolveSpec(file, spec) + '/';
          expect(layer.allowed.some((a) => target.startsWith(a)), `${rel} imports '${spec}', which leaves the pure layers`).toBe(true);
        }
      });
    }
  });
}
