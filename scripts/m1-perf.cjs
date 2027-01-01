/**
 * Milestone M1 perf stations: what a frame costs at four fixed places, so a branch can be held
 * against `main`.
 *
 *   npm run dev                                         # the branch, port 5173
 *   node scripts/m1-perf.cjs --out perf-branch.json
 *   node scripts/m1-perf.cjs --url http://localhost:5190/?shot=1 --out perf-main.json   # a `main` checkout
 *   node scripts/m1-perf.cjs --compare perf-main.json   # measures the branch again and prints the deltas
 *
 * The page is paused and stepped by hand, so the numbers are the cost of the work itself:
 *   logic   one fixed step of the whole game (player, combat, village, voxel, HUD), milliseconds
 *   render  one draw of the scene, milliseconds. Headless Chromium draws in software, so this is
 *           only good for comparing two builds on the same machine; draw calls and triangles are
 *           exact.
 * Each station is measured `--rounds` times (default 3) and the best round kept, which is what
 * settles a noisy shared machine. `--compare` exits 2 if logic p50 or p95 is more than 5 % (and
 * more than 0.05 ms) over the baseline at any station.
 *
 *   node scripts/m1-perf.cjs --ab http://localhost:5190/?shot=1     # the gate: branch against a live `main`
 *
 * `--ab` is the comparison to trust. Both builds are open at once, each in its own browser with
 * its frame loop stopped, and are timed in turn, nine rounds a station, so whatever else the
 * machine is doing falls on both alike. It exits 2 if the median or the p95 cost of a step is
 * more than 5 % (and more than 0.05 ms) over the baseline at any station, or if a view takes more
 * than 53 extra draw calls (M1's budget: 48 door leaves, 4 loose-prop meshes, one crack overlay).
 * Draw time is not compared: under the software renderer it measures the machine, not the build.
 */
const { chromium } = require('playwright');
const fs = require('fs');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const URL = opt('--url', 'http://localhost:5173/?shot=1');
const OUT = opt('--out', null);
const COMPARE = opt('--compare', null);
const ROUNDS = Number(opt('--rounds', 3));
const STEPS = Number(opt('--steps', 600));
const AB = opt('--ab', null);
const VERBOSE = args.includes('--verbose');

/** Feet position and what to look at. The world is generated from a fixed seed, so these stay put. */
const STATIONS = [
  { name: 'Emerald plaza', at: [128, 10, 150], look: [128, 12, 104] },
  { name: 'Redstone forge yard', at: [642, 9, 190], look: [642, 11, 180] },
  { name: 'Trade Road midpoint', at: [400, 19, 300], look: [440, 18, 305] },
  { name: "Guardian's cave", at: [221, 25, 34], look: [221, 27, 22], exact: true },
];

const measure = async (page, station, steps) => page.evaluate(({ station, steps }) => {
  const { ctx, THREE } = window.__dao;
  const feet = new THREE.Vector3(...station.at);
  // Stand on the ground under the station, whatever the terrain did.
  if (!station.exact) for (let y = Math.min(ctx.world.sizeY - 3, feet.y + 12); y > 1; y--) if (ctx.world.isSolid(Math.floor(feet.x), y - 1, Math.floor(feet.z)) && !ctx.world.isSolid(Math.floor(feet.x), y, Math.floor(feet.z)) && y <= feet.y + 12) { feet.y = y; break; }
  const dx = station.look[0] - feet.x, dz = station.look[2] - feet.z;
  ctx.player.teleport(feet, Math.atan2(-dx, -dz), 0);
  for (let i = 0; i < 180; i++) window.__dao.step(1 / 60);
  window.__dao.render();
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
  // The page clock ticks in 0.1 ms, so steps are timed ten at a time and divided.
  const logic = [];
  for (let i = 0; i < steps; i += 10) { const t = performance.now(); for (let k = 0; k < 10; k++) window.__dao.step(1 / 60); logic.push((performance.now() - t) / 10); }
  const render = [];
  for (let i = 0; i < 40; i++) { window.__dao.step(1 / 60); const t = performance.now(); window.__dao.render(); ctx.renderer.getContext().finish(); render.push(performance.now() - t); }
  const info = ctx.renderer.info.render;
  const r2 = (v) => Math.round(v * 1000) / 1000;
  const p = ctx.player.state.position;
  return { at: [Math.round(p.x), Math.round(p.y), Math.round(p.z)].join(','), logicP50: r2(q(logic, 0.5)), logicP95: r2(q(logic, 0.95)), renderP50: r2(q(render, 0.5)), renderP95: r2(q(render, 0.95)), calls: info.calls, triangles: info.triangles, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
}, { station, steps });

const run = async (url) => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-precise-memory-info'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600000);
  let errors = 0;
  page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__dao.paused = true; });
  const out = {};
  for (const s of STATIONS) {
    let best = null;
    for (let r = 0; r < ROUNDS; r++) {
      const m = await measure(page, s, STEPS);
      if (!best) best = m;
      else for (const k of ['logicP50', 'logicP95', 'renderP50', 'renderP95']) best[k] = Math.min(best[k], m[k]);
    }
    out[s.name] = best;
  }
  await browser.close();
  return { out, errors };
};

/** Stand at a station and settle. Returns where the feet ended up. */
const place = (station) => {
  const { ctx, THREE } = window.__dao;
  const feet = new THREE.Vector3(...station.at);
  if (!station.exact) for (let y = Math.min(ctx.world.sizeY - 3, feet.y + 12); y > 1; y--) if (ctx.world.isSolid(Math.floor(feet.x), y - 1, Math.floor(feet.z)) && !ctx.world.isSolid(Math.floor(feet.x), y, Math.floor(feet.z))) { feet.y = y; break; }
  const dx = station.look[0] - feet.x, dz = station.look[2] - feet.z;
  ctx.player.teleport(feet, Math.atan2(-dx, -dz), 0);
  for (let i = 0; i < 240; i++) window.__dao.step(1 / 60);
  window.__dao.render();
  const p = ctx.player.state.position;
  return [p.x, p.y, p.z].map(Math.round).join(',');
};

/** One round: steps timed ten at a time (the page clock ticks in 0.1 ms); their median and p95. */
const round = (steps) => {
  const blocks = [];
  for (let i = 0; i < steps; i += 10) { const t = performance.now(); for (let k = 0; k < 10; k++) window.__dao.step(1 / 60); blocks.push((performance.now() - t) / 10); }
  blocks.sort((a, b) => a - b);
  return { p50: blocks[blocks.length >> 1], p95: blocks[Math.min(blocks.length - 1, Math.floor(blocks.length * 0.95))] };
};

const drawn = () => { const { ctx } = window.__dao; window.__dao.render(); return { calls: ctx.renderer.info.render.calls, triangles: ctx.renderer.info.render.triangles }; };

/** What M1 may add to a view: 48 door leaves, 4 loose-prop meshes, the crack overlay (plan §17). */
const CALL_BUDGET = 53;

const ab = async (baseUrl, url) => {
  const pages = {}, browsers = [];
  let errors = 0;
  for (const [k, u] of [['base', baseUrl], ['branch', url]]) {
    // A browser each: two tabs in one browser take turns at the front and stall each other.
    const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
    browsers.push(browser);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(600000);
    page.on('pageerror', (e) => { errors++; console.log(`[pageerror ${k}]`, e.message); });
    await page.goto(u, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    // Stop the page's own frame loop, so the software renderer is idle while steps are timed.
    await page.evaluate(() => { window.__dao.paused = true; window.requestAnimationFrame = () => 0; });
    await page.waitForTimeout(500);
    pages[k] = page;
  }
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const f = (v) => v.toFixed(3);
  const rows = {};
  let bad = errors;
  for (const s of STATIONS) {
    const at = {}, view = {};
    for (const k of ['base', 'branch']) { at[k] = await pages[k].evaluate(place, s); view[k] = await pages[k].evaluate(drawn); }
    const r = { base: [], branch: [] };
    for (let i = 0; i < 9; i++) for (const k of i % 2 ? ['branch', 'base'] : ['base', 'branch']) {
      r[k].push(await pages[k].evaluate(round, STEPS));
      if (VERBOSE) console.log(s.name, k, i, f(r[k][r[k].length - 1].p50), f(r[k][r[k].length - 1].p95));
    }
    const m = (k, key) => med(r[k].map((x) => x[key]));
    const over = (key) => m('branch', key) > m('base', key) * 1.05 && m('branch', key) - m('base', key) > 0.05;
    const same = at.base === at.branch;
    const slow = same && (over('p50') || over('p95')), busy = same && view.branch.calls - view.base.calls > CALL_BUDGET;
    if (!same || slow || busy) bad++;
    rows[s.name] = {
      at: same ? at.branch : `${at.base} / ${at.branch}`, 'step p50 ms': `${f(m('base', 'p50'))} -> ${f(m('branch', 'p50'))}`, 'step p95 ms': `${f(m('base', 'p95'))} -> ${f(m('branch', 'p95'))}`,
      calls: `${view.base.calls} -> ${view.branch.calls}`, triangles: `${view.base.triangles} -> ${view.branch.triangles}`,
      verdict: !same ? 'not the same place' : slow ? 'OVER' : busy ? 'TOO MANY CALLS' : 'ok',
    };
  }
  for (const b of browsers) await b.close();
  console.table(rows);
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(rows, null, 2));
  console.log(bad ? `${bad} problem(s)` : 'perf ok');
  if (bad) process.exit(2);
};

(async () => {
  if (AB) return ab(AB, URL);
  const { out, errors } = await run(URL);
  console.table(out);
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  let bad = errors;
  if (COMPARE) {
    const base = JSON.parse(fs.readFileSync(COMPARE, 'utf8')), rows = {};
    for (const [name, m] of Object.entries(out)) {
      const b = base[name];
      if (!b) continue;
      const pct = (k) => `${m[k] >= b[k] ? '+' : ''}${(((m[k] - b[k]) / Math.max(b[k], 1e-6)) * 100).toFixed(1)}%`;
      const over = (k) => m[k] > b[k] * 1.05 && m[k] - b[k] > 0.05;
      if (over('logicP50') || over('logicP95')) bad++;
      rows[name] = { 'logic p50': `${b.logicP50} -> ${m.logicP50} (${pct('logicP50')})`, 'logic p95': `${b.logicP95} -> ${m.logicP95} (${pct('logicP95')})`, 'render p50': `${b.renderP50} -> ${m.renderP50} (${pct('renderP50')})`, calls: `${b.calls} -> ${m.calls}`, verdict: over('logicP50') || over('logicP95') ? 'OVER' : 'ok' };
    }
    console.table(rows);
  }
  console.log(bad ? `${bad} problem(s)` : 'perf ok');
  if (bad) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
