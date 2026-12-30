/**
 * Renders the Mahjong props with the game's own sky, lights and mesher, and photographs the playable
 * table in tmp/mahjong_playground.html.
 *
 *   node scripts/mahjong-gallery.mjs               # everything
 *   node scripts/mahjong-gallery.mjs golden-hour   # only this one (3D sheets, or `ui`)
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   mahjong-golden-hour.png        table and tile case in the evening sun, from four sides
 *   mahjong-night-lantern.png      the same corner of the Inn by lantern light
 *   mahjong-scale-comparison.png   beside a 1.8-voxel cultivator and the banquet table
 *   mahjong-shatter.png            a rocket arriving mid-hand
 *   mahjong-ui-*.png               the playground: opening, table talk, a claim, a win, the scoring sheet, a phone
 *
 * The props are not in the game's catalog yet, so this script adds them to it in memory, through a
 * Vite transform. That is the same one-line registration the game would need.
 */
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createServer } from 'vite';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tmp');
const SHEETS = ['golden-hour', 'night-lantern', 'scale-comparison', 'shatter'];
const ONLY = process.argv.slice(2);
for (const name of ONLY) if (![...SHEETS, 'ui'].includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${[...SHEETS, 'ui'].join(', ')}`);
const wanted = ONLY.length ? ONLY : [...SHEETS, 'ui'];
let failed = false;

// ============================================================================ the 3D page

const VIRTUAL = 'virtual:mahjong-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { getProp, PropRenderer, MicroDebrisPool, hangingY, propBounds, propDims, propGeometry } from '/src/voxel/props/index.ts';

const SIZE = 64, GROUND = 8, FLOOR = GROUND + 1, MID = 32, TILE_W = 1200, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, LANTERN: 17 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(TILE_W, TILE_H);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, TILE_W / TILE_H, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.resize(TILE_W, TILE_H);
const props = new PropRenderer({ uniforms: materials.uniforms });
const debris = new MicroDebrisPool((x, y, z) => world.isSolidAt(x, y, z));
scene.add(props.group, debris.mesh);

/** Blocky swordsman, exactly 1.8 units tall, feet at y = 0, facing +z. */
function makeCultivator() {
  const g = new THREE.Group();
  const box = (color, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const ROBE = 0x3f66b8, TRIM = 0xf0e6cf, SKIN = 0xf0cfa8, HAIR = 0x1c1a22, GOLD = 0xe9b949;
  for (const s of [-1, 1]) {
    box(0x26272d, 0.17, 0.12, 0.26, s * 0.12, 0, 0.03);
    box(0xe6dcc6, 0.16, 0.36, 0.18, s * 0.12, 0.12, 0);
    box(ROBE, 0.15, 0.52, 0.2, s * 0.325, 0.86, 0);
    box(TRIM, 0.17, 0.08, 0.22, s * 0.325, 0.8, 0);
    box(SKIN, 0.11, 0.1, 0.13, s * 0.325, 0.7, 0);
  }
  box(ROBE, 0.46, 0.46, 0.3, 0, 0.42, 0);
  box(TRIM, 0.06, 0.46, 0.31, 0.06, 0.42, 0.005);
  box(0xb22e28, 0.5, 0.09, 0.32, 0, 0.86, 0);
  box(ROBE, 0.48, 0.45, 0.28, 0, 0.95, 0);
  box(TRIM, 0.12, 0.45, 0.29, 0, 0.95, 0.005);
  box(SKIN, 0.32, 0.3, 0.3, 0, 1.4, 0);
  box(HAIR, 0.36, 0.1, 0.34, 0, 1.63, -0.01);
  box(HAIR, 0.36, 0.34, 0.08, 0, 1.34, -0.17);
  box(GOLD, 0.14, 0.03, 0.14, 0, 1.73, 0);
  box(HAIR, 0.1, 0.04, 0.1, 0, 1.76, 0);
  for (const s of [-1, 1]) box(HAIR, 0.045, 0.06, 0.02, s * 0.08, 1.52, 0.15);
  return g;
}
const cultivator = makeCultivator();
scene.add(cultivator);

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';

/** A paved terrace in the open, lantern posts just out of frame. */
function terrace() {
  if (stage === 'terrace') return;
  stage = 'terrace';
  world.restore(meadow);
  world.fill(MID - 7, GROUND, MID - 7, MID + 7, GROUND, MID + 7, B.TILE);
  for (const [x, z] of [[MID - 5, MID + 3], [MID + 5, MID + 2], [MID + 1, MID - 6]]) {
    world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

const INN = { x0: MID - 7, z0: MID - 5, x1: MID + 7, z1: MID + 6, h: 5 };
/** A corner of the Inn: plank floor, plaster walls on two sides, open to the south-east and the sky. */
function inn() {
  if (stage === 'inn') return;
  stage = 'inn';
  world.restore(meadow);
  const { x0, z0, x1, z1, h } = INN;
  world.fill(x0, GROUND, z0, x1, GROUND, z1, B.PLANK);
  world.fill(x0, FLOOR, z0, x1, FLOOR + h, z0, B.PLASTER);
  world.fill(x0, FLOOR, z0, x0, FLOOR + h, z1, B.PLASTER);
  for (const x of [x0, MID, x1]) world.fill(x, FLOOR, z0, x, FLOOR + h, z0, B.LACQUER);
  world.fill(x0, FLOOR, z1, x0, FLOOR + h, z1, B.LACQUER);
  world.fill(x0, FLOOR + h, z0, x1, FLOOR + h, z0, B.TIMBER);
  world.fill(x0, FLOOR + h, MID - 2, x1, FLOOR + h, MID - 2, B.TIMBER);
  env.lanterns.rescan();
  chunks.flush();
}

function furnishInn() {
  inn();
  const { x0, z0 } = INN, at = (propId, x, z, rot = 0, extra = {}) => ({ propId, x: x0 + x, y: FLOOR, z: z0 + z, rot, ...extra });
  const lantern = (x) => ({ propId: 'hanging_paper_lantern', x: x0 + x, y: hangingY(getProp('hanging_paper_lantern'), FLOOR + INN.h), z: MID - 2, rot: 0 });
  const list = [
    at('mahjong_table', 5.2, 4.2), at('mahjong_tile_case', 10.6, 3), at('wine_jar_rack', 1.2, 1.2), at('tea_table_set', 1.4, 7.6, 1), at('privacy_screen', 5.4, 1.2),
    lantern(3.4), lantern(9.8),
  ];
  const boxes = list.map((p) => [p.propId, propBounds(getProp(p.propId), p)]);
  boxes.forEach(([a, m], i) => boxes.slice(i + 1).forEach(([b, n]) => {
    if (['x', 'y', 'z'].every((k) => m.min[k] < n.max[k] && n.min[k] < m.max[k])) throw new Error(a + ' overlaps ' + b);
  }));
  props.setProps(list);
  cultivator.visible = true;
  cultivator.position.set(x0 + 10.7, FLOOR, z0 + 6.6);
  cultivator.rotation.y = -Math.PI / 2;
}

function shoot(eye, target, night, fov = 30, settle = true) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  if (settle) for (let i = 0; i < 6; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

/** Closest view from a direction that keeps the whole box in frame. */
function frame(min, max, azimuth, elevation, night, margin = 1.12, fov = 30) {
  const target = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const v = new THREE.Vector3(x, y, z).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.addScaledVector(dir, dist * margin), new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2), night, fov);
}

function solo(id, variant) {
  const def = getProp(id), { w, d } = def.footprintVoxels, p = { propId: id, variant, x: MID - w / 2, y: FLOOR, z: MID - d / 2, rot: 0 };
  props.setProps([p]);
  cultivator.visible = false;
  return propBounds(def, p);
}

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = 34, rows = Math.ceil(tiles.length / columns);
  const c = document.createElement('canvas');
  c.width = columns * tileW;
  c.height = rows * (tileH + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  tiles.forEach((t, i) => {
    const x = (i % columns) * tileW, y = Math.floor(i / columns) * (tileH + cap);
    g.drawImage(t.draw(), x, y, tileW, tileH);
    g.fillStyle = '#ecd9ab';
    g.font = '19px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + tileH + cap * 0.5, tileW - 28);
  });
  return c.toDataURL('image/png');
}

const innView = (night, settle, az = 0.4, el = 0.56, dist = 16.5) => {
  const target = new THREE.Vector3(MID + 0.1, FLOOR + 0.9, MID + 0.6);
  return shoot(target.clone().addScaledVector(dirOf(az, el), dist), target, night, 32, settle);
};
/** Leaning over the players' shoulders. */
const overTable = (night) => {
  furnishInn();
  cultivator.visible = false;
  const target = new THREE.Vector3(INN.x0 + 7.2, FLOOR + 0.6, INN.z0 + 6.2);
  return shoot(target.clone().addScaledVector(dirOf(0.35, 0.95), 8.6), target, night, 30);
};

const VIEWS = [
  ['mahjong_table', undefined, 'three-quarter', -0.5, 0.5], ['mahjong_table', undefined, 'from above', -0.22, 1.12], ['mahjong_table', 'cleared', 'before the first hand', -0.5, 0.5],
  ['mahjong_tile_case', undefined, 'three-quarter', -0.4, 0.5],
];
const studio = (night) => VIEWS.map(([id, variant, name, az, el]) => ({
  caption: getProp(id).name + ', ' + name + '  ·  ' + Object.values(propDims(getProp(id), variant)).join('x'),
  draw: () => { terrace(); const b = solo(id, variant); return frame(b.min, b.max, az, el, night); },
}));
const inInn = (night) => [
  { caption: night ? 'The Drunken Crane after dark' : 'The Drunken Crane at golden hour', draw: () => { furnishInn(); return innView(night); } },
  { caption: 'Over the players\u2019 shoulders', draw: () => overTable(night) },
];

/** Everything on one plank floor at one scale. */
function lineUp(az, el) {
  inn();
  const y = FLOOR, z = INN.z0 + 3;
  props.setProps([
    { propId: 'mahjong_table', x: MID - 5.2, y, z, rot: 0 }, { propId: 'mahjong_tile_case', x: MID + 0.7, y, z: z + 2.2, rot: 0 }, { propId: 'tavern_banquet_table', x: MID + 3.2, y, z: z + 0.6, rot: 0 },
  ]);
  cultivator.visible = true;
  cultivator.position.set(MID - 0.35, FLOOR, z + 2.6);
  cultivator.rotation.y = 0;
  const target = new THREE.Vector3(MID + 0.9, FLOOR + 0.8, z + 2);
  return shoot(target.clone().addScaledVector(dirOf(az, el), 17), target, false, 34);
}

const SHEETS = {
  'golden-hour': () => sheet(2, 1000, [...inInn(false), ...studio(false)]),
  'night-lantern': () => sheet(2, 1000, [...inInn(true), ...studio(true).slice(0, 2)]),
  'scale-comparison': () => sheet(2, 1000, [
    { caption: 'Mahjong table 4 x 4 voxels, cultivator 1.8 tall, tile case, banquet table', draw: () => lineUp(-0.12, 0.3) },
    { caption: 'The same from above', draw: () => lineUp(-0.12, 0.85) },
  ]),
  shatter: () => {
    const shots = [0, 0.1, 0.4, 1.8];
    let t = 0;
    return sheet(2, 1000, shots.map((until, i) => ({
      caption: i === 0 ? 'Mid-hand' : until.toFixed(1) + ' s after the rocket',
      draw: () => {
        if (i === 0) furnishInn();
        if (i === 1) debris.spawn(props.shatter({ x: INN.x0 + 7.2, y: FLOOR + 0.8, z: INN.z0 + 6.2 }, 2.2, { maxPiecesPerProp: 260 }).debris);
        for (; t < until; t += 1 / 60) debris.update(1 / 60);
        return innView(false, i === 0);
      },
    })));
  },
};
window.__gallery = {
  sheet: (name) => SHEETS[name](),
  triangles: ['mahjong_table', 'mahjong_tile_case'].map((id) => id + ': ' + propGeometry(getProp(id)).index.count / 3 + ' triangles'),
};
`;

/** One browser and one dev server per call, so sheets can be rendered side by side. */
async function renderSheets(names) {
  const vite = await createServer({
    root: ROOT,
    configFile: false,
    appType: 'custom',
    logLevel: 'warn',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: {
      entries: [],
      include: ['three', ...['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map((n) => `three/examples/jsm/postprocessing/${n}.js`)],
    },
    plugins: [{
      name: 'mahjong-gallery',
      enforce: 'pre',
      resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
      load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
      transform(code, id) {
        if (!id.split('?')[0].endsWith('/voxel/props/catalog/index.ts') || code.includes('MAHJONG_PROPS')) return null;
        const out = code.replace('...LIGHTING_PROPS]', '...LIGHTING_PROPS, ...MAHJONG_PROPS]');
        if (out === code) throw new Error('mahjong-gallery: the prop catalog has changed shape');
        return `import { MAHJONG_PROPS } from '../mahjong';\n${out}`;
      },
    }],
  });
  const http = createHttpServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html');
      res.end(PAGE);
    } else vite.middlewares(req, res, () => { res.statusCode = 404; res.end(); });
  });
  await new Promise((ok) => http.listen(0, '127.0.0.1', ok));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 960 } });
    page.setDefaultTimeout(300000);
    page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('[page]', m.text()); } });
    page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
    await page.goto(`http://127.0.0.1:${http.address().port}/`);
    await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
    for (const name of names) {
      const t0 = Date.now(), url = await page.evaluate((n) => __gallery.sheet(n), name);
      const file = path.join(OUT, `mahjong-${name}.png`);
      await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
    console.log((await page.evaluate(() => __gallery.triangles)).join(', '));
  } finally {
    await browser.close();
    http.close();
    await vite.close();
  }
}

// ============================================================================ the playable table

/** Play on until `when(match, view, M)` (source text) is true on your move. */
const playUntil = async (page, when) => {
  const found = await page.evaluate((code) => {
    const { ui, M, view, skipTo } = window.__mahjong, test = new Function('m', 'v', 'M', code);
    return skipTo(() => test(ui.table.match, view(), M), M.styleOf({ greed: 20, honor: 0, boldness: 30, warmth: 0, cunning: 50 }));
  }, when);
  if (!found) throw new Error(`the game ended before: ${when}`);
};

async function photographTable() {
  await promisify(execFile)(process.execPath, [path.join(ROOT, 'scripts/mahjong-playground.mjs')], { cwd: ROOT });
  const url = pathToFileURL(path.join(OUT, 'mahjong_playground.html')).href;
  const browser = await chromium.launch();
  const open = async (hash, options = { viewport: { width: 1360, height: 820 }, deviceScaleFactor: 2 }) => {
    const page = await browser.newPage(options);
    page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('[ui]', m.text()); } });
    page.on('pageerror', (e) => { failed = true; console.log('[ui error]', e.message); });
    page.setDefaultTimeout(20000);
    await page.goto(url + hash);
    return page;
  };
  const save = async (page, name) => {
    await page.screenshot({ path: path.join(OUT, `mahjong-ui-${name}.png`) });
    console.log(`saved tmp/mahjong-ui-${name}.png`);
    await page.close();
  };
  const quiet = (page) => page.evaluate(() => { __mahjong.ui.bubbles = {}; __mahjong.render(); });
  const LATE = "return v.phase === 'act' && m.turnNo > 40 && m.seats[0].bonus.length > 0 && v.drawn !== null && m.seats.some((s, i) => i && s.melds.length)";
  const SHOTS = {
    opening: async () => { const p = await open(''); await p.waitForTimeout(400); await save(p, 'opening'); },
    talk: async () => {
      const p = await open('#seed=11&sit=1');
      await playUntil(p, LATE);
      await quiet(p);
      await p.waitForTimeout(2500);
      await quiet(p);
      await p.click('#ask button');
      await p.waitForTimeout(1700);
      await save(p, 'talk');
    },
    claim: async () => {
      const p = await open('#seed=23&sit=1');
      await playUntil(p, "return v.phase === 'claim' && m.turnNo > 12 && v.legal.some((x) => x.type === 'pong')");
      await quiet(p);
      await p.waitForTimeout(1400);
      await save(p, 'claim');
    },
    win: async () => {
      const p = await open('#seed=5&sit=1');
      await playUntil(p, "return v.legal.some((x) => x.type === 'hu') && v.score.faan >= 5");
      await quiet(p);
      await p.click('.call.hu');
      await p.waitForTimeout(620);
      await p.screenshot({ path: path.join(OUT, 'mahjong-ui-hu.png') });
      console.log('saved tmp/mahjong-ui-hu.png');
      await p.waitForFunction(() => __mahjong.ui.sheet === 'score');
      await p.waitForTimeout(1900);
      await save(p, 'score');
    },
    people: async () => {
      const p = await open('#seed=11&sit=1');
      await p.click('#tabs button:nth-child(2)');
      await p.waitForFunction(() => !__mahjong.ui.busy);
      await p.hover('.hand-tile');
      await p.waitForTimeout(300);
      await save(p, 'people');
    },
    rules: async () => {
      const p = await open('#seed=11&sit=1');
      for (const [tab, name] of [['faan', 'rules-faan'], ['pay', 'rules-payouts']]) {
        await p.evaluate((t) => { const { ui, render } = __mahjong; ui.sheet = 'rules'; ui.rules = t; render(); }, tab);
        await p.waitForTimeout(400);
        await p.screenshot({ path: path.join(OUT, `mahjong-ui-${name}.png`) });
        console.log(`saved tmp/mahjong-ui-${name}.png`);
      }
      await p.close();
    },
    phone: async () => {
      const p = await open('#seed=11&sit=1', devices['iPhone 13']);
      await playUntil(p, LATE);
      await quiet(p);
      await p.waitForTimeout(400);
      await save(p, 'phone');
    },
  };
  const done = await Promise.allSettled(Object.values(SHOTS).map((f) => f()));
  await browser.close();
  for (const d of done) if (d.status === 'rejected') throw d.reason;
}

// ============================================================================ driver

try {
  await mkdir(OUT, { recursive: true });
  const sheets = wanted.filter((n) => n !== 'ui');
  await Promise.all([sheets.length ? renderSheets(sheets) : null, wanted.includes('ui') ? photographTable() : null]);
} catch (err) {
  failed = true;
  console.error(err);
}
process.exit(failed ? 1 : 0);
