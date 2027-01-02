/**
 * Milestone M2 perf stations: what a whole frame costs at M1's four fixed places, each walked
 * with the same camera path for the same number of frames, so one build can be held against
 * another (and, from Gate B, texel shading off against on inside one run).
 *
 *   npm run dev                                            # the build under test, port 5173
 *   node scripts/m2-perf.cjs --out docs/perf/m2-baseline.json
 *   node scripts/m2-perf.cjs --compare docs/perf/m2-baseline.json
 *   node scripts/m2-perf.cjs --texel                       # Gate B: uTexel 0 against 1, frame by frame
 *   node scripts/m2-perf.cjs --seconds 5 --size 1280x720   # a quick look
 *
 * The page is paused and driven through window.__dao, a frame at a time: one fixed step of the
 * game, one draw, and a one-pixel read-back so the draw is paid for before the clock is read.
 *
 *   frame   step + draw, milliseconds (p50 and p95 over the path)
 *   step    the step alone: the number that is the same on any machine's GPU
 *   calls, triangles   the worst frame of the path; exact
 *   programs, textures what the renderer holds at the end of the path; exact
 *
 * Headless Chromium draws in software, so `frame` here overstates what a fragment costs and is
 * only good for comparing two runs on the same machine (about 0.6 s a frame at 1920 x 1080 in
 * the container: the recorded baseline, docs/perf/m2-baseline.json, is `--seconds 3`; the
 * default 20 s is for a machine with a GPU). `--compare` exits 2 if a station has more programs,
 * over 5 % more draw calls or triangles (the village is alive: a few per cent is who walked into
 * view), or a step p50 or p95 more than 6 % (and more than 0.05 ms) over the recording.
 * `--texel` steps every frame once and draws it with the texture off and on: it exits 2 unless
 * calls, triangles and programs are identical in every frame, textures are at most one more,
 * and frame (step + draw) p50 and p95 are within 6 %.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const URL = opt('--url', 'http://localhost:5173/?shot=1');
const OUT = opt('--out', null);
const COMPARE = opt('--compare', null);
const SECONDS = Number(opt('--seconds', 20));
const [W, Hh] = opt('--size', '1920x1080').split('x').map(Number);
const TEXEL = flag('--texel');
const LIMIT = 1.06;

/** Feet position and what to look at: M1's stations (scripts/m1-perf.cjs), so the two can be read together. */
const STATIONS = [
  { name: 'Emerald plaza', at: [128, 10, 150], look: [128, 12, 104] },
  { name: 'Redstone forge yard', at: [642, 9, 190], look: [642, 11, 180] },
  { name: 'Trade Road midpoint', at: [400, 19, 300], look: [440, 18, 305] },
  { name: "Guardian's cave", at: [221, 25, 34], look: [221, 27, 22], exact: true },
];

/** Stand at a station, settle, then walk the fixed camera path: a slow look from side to side and up and down. */
const walk = ({ station, frames }) => {
  const { ctx, THREE } = window.__dao;
  const feet = new THREE.Vector3(...station.at);
  const W = ctx.world;
  if (!station.exact) for (let y = Math.min(W.sizeY - 3, feet.y + 12); y > 1; y--) if (W.isSolid(Math.floor(feet.x), y - 1, Math.floor(feet.z)) && !W.isSolid(Math.floor(feet.x), y, Math.floor(feet.z))) { feet.y = y; break; }
  const yaw0 = Math.atan2(-(station.look[0] - feet.x), -(station.look[2] - feet.z));
  ctx.input.releaseAll();
  ctx.player.teleport(feet, yaw0, 0);
  for (let i = 0; i < 240; i++) window.__dao.step(1 / 60);
  window.__dao.render();
  const gl = ctx.renderer.getContext(), info = ctx.renderer.info;
  const frame = [], step = [], px = new Uint8Array(4);
  let calls = 0, triangles = 0;
  for (let i = 0; i < frames; i++) {
    const k = i / frames;
    ctx.player.setLook(yaw0 + Math.sin(k * Math.PI * 2) * 1.1, Math.sin(k * Math.PI * 4) * 0.25);
    const t0 = performance.now();
    window.__dao.step(1 / 60);
    const t1 = performance.now();
    window.__dao.render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the draw: finish() alone returns early
    const t2 = performance.now();
    step.push(t1 - t0);
    frame.push(t2 - t0);
    if (info.render.calls > calls) calls = info.render.calls;
    if (info.render.triangles > triangles) triangles = info.render.triangles;
  }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] * 1000) / 1000; };
  const p = ctx.player.state.position;
  return {
    at: [p.x, p.y, p.z].map(Math.round).join(','), frames,
    frameP50: q(frame, 0.5), frameP95: q(frame, 0.95), stepP50: q(step, 0.5), stepP95: q(step, 0.95),
    calls, triangles, programs: info.programs ? info.programs.length : 0, textures: info.memory.textures, geometries: info.memory.geometries,
  };
};

/**
 * Gate B's own walk: the same path, but every frame is stepped once and then drawn four times,
 * twice with the block texture off and twice with it on (which goes first alternates, so neither
 * always draws into a warm cache), and the faster draw of each state is the one timed. The draws
 * are of one frozen moment: calls and triangles must agree frame by frame, and the only
 * difference in time is what the tiles cost.
 */
const walkTexel = ({ station, frames }) => {
  const { ctx, THREE } = window.__dao;
  const feet = new THREE.Vector3(...station.at);
  const W = ctx.world;
  if (!station.exact) for (let y = Math.min(W.sizeY - 3, feet.y + 12); y > 1; y--) if (W.isSolid(Math.floor(feet.x), y - 1, Math.floor(feet.z)) && !W.isSolid(Math.floor(feet.x), y, Math.floor(feet.z))) { feet.y = y; break; }
  const yaw0 = Math.atan2(-(station.look[0] - feet.x), -(station.look[2] - feet.z));
  ctx.input.releaseAll();
  ctx.player.teleport(feet, yaw0, 0);
  for (let i = 0; i < 240; i++) window.__dao.step(1 / 60);
  const uniforms = new Set();
  ctx.scene.traverse((o) => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (m.userData && m.userData.uTexel) uniforms.add(m.userData.uTexel); });
  const gl = ctx.renderer.getContext(), info = ctx.renderer.info, px = new Uint8Array(4);
  const draw = (v) => {
    ctx.tuning.blockTexture = v;
    for (const u of uniforms) u.value = v;
    const t0 = performance.now();
    window.__dao.render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the draw: finish() alone returns early
    return { ms: performance.now() - t0, calls: info.render.calls, triangles: info.render.triangles, programs: info.programs ? info.programs.length : 0, textures: info.memory.textures };
  };
  draw(0); draw(1); // both states compiled and uploaded before the clock matters
  const side = () => ({ frame: [], draw: [], calls: 0, triangles: 0, programs: 0, textures: 0 });
  const off = side(), on = side(), step = [];
  let differing = 0;
  for (let i = 0; i < frames; i++) {
    const k = i / frames;
    ctx.player.setLook(yaw0 + Math.sin(k * Math.PI * 2) * 1.1, Math.sin(k * Math.PI * 4) * 0.25);
    const t0 = performance.now();
    window.__dao.step(1 / 60);
    const st = performance.now() - t0;
    step.push(st);
    // Off, on, on, off (and the other way round on odd frames), keeping the faster of each pair:
    // a draw that the machine interrupted is not what the tiles cost.
    const first = i % 2 ? 1 : 0, a = draw(first), b = draw(1 - first), b2 = draw(1 - first), a2 = draw(first);
    if (a2.ms < a.ms) a.ms = a2.ms;
    if (b2.ms < b.ms) b.ms = b2.ms;
    const d0 = first ? b : a, d1 = first ? a : b;
    if (d0.calls !== d1.calls || d0.triangles !== d1.triangles || d0.programs !== d1.programs) differing++;
    for (const [to, d] of [[off, d0], [on, d1]]) {
      to.frame.push(st + d.ms); to.draw.push(d.ms);
      to.calls = Math.max(to.calls, d.calls); to.triangles = Math.max(to.triangles, d.triangles);
      to.programs = Math.max(to.programs, d.programs); to.textures = Math.max(to.textures, d.textures);
    }
  }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] * 1000) / 1000; };
  const sum = (t) => ({ frames, frameP50: q(t.frame, 0.5), frameP95: q(t.frame, 0.95), drawP50: q(t.draw, 0.5), drawP95: q(t.draw, 0.95), stepP50: q(step, 0.5), stepP95: q(step, 0.95), calls: t.calls, triangles: t.triangles, programs: t.programs, textures: t.textures });
  const p = ctx.player.state.position;
  return { at: [p.x, p.y, p.z].map(Math.round).join(','), framesDrawnDifferently: differing, off: sum(off), on: sum(on) };
};

/** Every `uTexel` uniform in the scene (Gate B's shading strength), set to `v`. Returns how many there were. */
const setTexel = (v) => {
  const { ctx } = window.__dao;
  const seen = new Set();
  // The game copies the Tuner's value onto the uniform every frame, so the Tuner is set too.
  if (ctx.tuning && 'blockTexture' in ctx.tuning) ctx.tuning.blockTexture = v;
  ctx.scene.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      const u = (m.uniforms && m.uniforms.uTexel) || (m.userData && m.userData.shader && m.userData.shader.uniforms && m.userData.shader.uniforms.uTexel) || (m.userData && m.userData.uTexel);
      if (u && !seen.has(u)) { u.value = v; seen.add(u); }
    }
  });
  return seen.size;
};

const open = async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-precise-memory-info'] });
  const page = await browser.newPage({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(1800000);
  let errors = 0;
  page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  // The page's own frame loop is stopped: every frame below is one this script asked for.
  await page.evaluate(() => { window.__dao.paused = true; window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(500);
  return { browser, page, errors: () => errors };
};

const over = (now, was, floor = 0.05) => now > was * LIMIT && now - was > floor;

(async () => {
  const { browser, page, errors } = await open();
  const frames = Math.max(60, Math.round(SECONDS * 60));
  const out = {};
  let bad = 0;
  if (TEXEL) {
    const found = await page.evaluate(setTexel, 0);
    if (!found) { console.log('this build has no uTexel uniform: texel shading arrives with Gate B'); await browser.close(); process.exit(1); }
    const rows = {};
    for (const s of STATIONS) {
      const r = await page.evaluate(walkTexel, { station: s, frames });
      const { off, on } = r;
      const same = r.framesDrawnDifferently === 0 && on.calls === off.calls && on.triangles === off.triangles && on.programs === off.programs && on.textures - off.textures <= 1;
      const slow = over(on.frameP50, off.frameP50) || over(on.frameP95, off.frameP95);
      if (!same || slow) bad++;
      out[s.name] = r;
      const pc = (a, b) => `${a} -> ${b} (${b >= a ? '+' : ''}${(((b - a) / a) * 100).toFixed(1)} %)`;
      rows[s.name] = { 'frame p50': pc(off.frameP50, on.frameP50), 'frame p95': pc(off.frameP95, on.frameP95), calls: `${off.calls} -> ${on.calls}`, triangles: `${off.triangles} -> ${on.triangles}`, programs: `${off.programs} -> ${on.programs}`, textures: `${off.textures} -> ${on.textures}`, verdict: !same ? 'NOT THE SAME DRAW' : slow ? 'OVER' : 'ok' };
    }
    console.table(rows);
  } else {
    for (const s of STATIONS) out[s.name] = await page.evaluate(walk, { station: s, frames });
    console.table(out);
    if (COMPARE) {
      const base = JSON.parse(fs.readFileSync(COMPARE, 'utf8')).stations, rows = {};
      for (const [name, m] of Object.entries(out)) {
        const b = base[name];
        if (!b) continue;
        // Villagers walk in and out of view between two runs: a few per cent of calls and triangles is them.
        const more = m.calls > b.calls * 1.05 || m.triangles > b.triangles * 1.05 || m.programs > b.programs;
        const slow = over(m.stepP50, b.stepP50) || over(m.stepP95, b.stepP95);
        if (more || slow) bad++;
        rows[name] = { 'step p50': `${b.stepP50} -> ${m.stepP50}`, 'step p95': `${b.stepP95} -> ${m.stepP95}`, 'frame p50': `${b.frameP50} -> ${m.frameP50}`, calls: `${b.calls} -> ${m.calls}`, triangles: `${b.triangles} -> ${m.triangles}`, programs: `${b.programs} -> ${m.programs}`, textures: `${b.textures} -> ${m.textures}`, at: m.at === b.at ? m.at : `${b.at} / ${m.at}`, verdict: more ? 'MORE TO DRAW' : slow ? 'OVER' : 'ok' };
      }
      console.table(rows);
    }
  }
  bad += errors();
  await browser.close();
  if (OUT) {
    fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ size: `${W}x${Hh}`, seconds: SECONDS, renderer: 'headless Chromium, SwiftShader (software)', texel: TEXEL, stations: out }, null, 2) + '\n');
  }
  console.log(bad ? `${bad} problem(s)` : 'perf ok');
  if (bad) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
