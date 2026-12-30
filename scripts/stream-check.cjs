/**
 * Mesh streaming check: flies the camera round the world at boosted flight speed and asserts
 * the streaming budgets, that nothing leaks, and that the page stays free of errors.
 *
 *   npm run dev                                          # in one terminal
 *   node scripts/stream-check.cjs                        # http://localhost:5173, view radius 6
 *   node scripts/stream-check.cjs http://localhost:5199 --view=14 --json=/tmp/stream.json
 *
 * Options: --view=N (chunks, default 6: small enough that columns stream on any world; 0 keeps
 * the page's own radius), --speed=V (voxels/s, default 41.8 = boosted flight), --laps=N
 * (default 2; 0 = only the leak flight), --max-step=MS (12), --max-stream=MS (9), --max-backlog=N (60), --json=FILE,
 * --size=WxH (viewport, default 320x180: software GL is slow), --verbose (a line per leg).
 *
 * The flight path is laid out from `ctx.world.sizeX/Z`: from the spawn out to a corner, round
 * the edge, across both diagonals and home. Each frame moves the debug camera, runs one fixed
 * `__dao.step(1/60)` (which streams under its frame budget; `__dao.advance()` and
 * `__dao.render()` would finish all meshing and hide the budget) and draws.
 *
 * Asserts, per lap and overall:
 *   - no page error and no console error;
 *   - no column closer than the fog curtain's start distance is ever unmeshed;
 *   - the stream backlog (columns in range waiting for a mesh, at its worst inside a frame)
 *     stays under --max-backlog columns;
 *   - streaming work in one frame stays under --max-stream ms (the budget is 3 ms a frame, and
 *     8 ms while a column inside the curtain's start is missing, plus the column that crosses
 *     it), and no step takes longer than --max-step ms. Both are wall time, so a frame over
 *     the limit counts when another lap is slow at the same place, or a lap has more than three
 *     of them; a single one that no other lap repeats is printed as a note (a busy machine);
 *   - never more than the streamer's own bound of columns loaded;
 *   - the same lap flown twice ends with the same columns loaded;
 *   - a straight flight out and back, repeated with the village frozen, returns
 *     `renderer.info.memory.geometries` and `.textures` to their start value every time
 *     (anything else is a leak).
 *
 * Exits 0 when everything holds, 1 otherwise.
 */
const { chromium } = require('playwright');
const fs = require('fs');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const base = args.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const VIEW = Number(flag('view', 6));
const SPEED = Number(flag('speed', 41.8));
const LAPS = Math.max(0, Number(flag('laps', 2)));
const MAX_STEP_MS = Number(flag('max-step', 12));
const MAX_STREAM_MS = Number(flag('max-stream', 9));
/** Slow frames a lap may have that no other lap repeats (see the judging below). */
const SPIKE_ALLOWANCE = 3;
const MAX_BACKLOG = Number(flag('max-backlog', 60));
const JSON_OUT = flag('json', '');
const SIZE = flag('size', '320x180').split('x').map(Number);
const VERBOSE = args.includes('--verbose');

function pageUrl() {
  const u = new URL(base);
  u.searchParams.set('shot', '1');
  if (VIEW > 0) u.searchParams.set('view', String(VIEW));
  return u.toString();
}

/** Runs in the page: the flight path, laid out from the world's size. */
function layPath() {
  const { ctx } = window.__dao;
  const sx = ctx.world.sizeX, sz = ctx.world.sizeZ, spawn = ctx.voxel.landmarks.spawn;
  const m = Math.max(8, Math.min(24, Math.min(sx, sz) / 8));
  // Spawn -> corner -> round the edge -> both diagonals -> home.
  window.__streamPath = [
    [spawn.x, spawn.z], [m, m], [sx - m, m], [sx - m, sz - m], [m, sz - m], [m, m],
    [sx - m, sz - m], [sx - m, m], [m, sz - m], [spawn.x, spawn.z],
  ];
  // The leak flight: straight out towards the farthest corner, far enough that home unloads
  // where the world is big enough, and straight back.
  const corners = [[m, m], [sx - m, m], [sx - m, sz - m], [m, sz - m]];
  let far = corners[0], farD = 0;
  for (const c of corners) {
    const d = Math.hypot(c[0] - spawn.x, c[1] - spawn.z);
    if (d > farD) (farD = d), (far = c);
  }
  const reach = Math.min(1, ((ctx.voxel.streamStats().viewRadius + 2) * 2 * 16 + 32) / farD);
  const out = [spawn.x + (far[0] - spawn.x) * reach, spawn.z + (far[1] - spawn.z) * reach];
  window.__streamTrip = [[spawn.x, spawn.z], out, [spawn.x, spawn.z]];
  return window.__streamPath.length - 1;
}

/**
 * Runs in the page: fly one leg of the path frame by frame (leg -1 = stand at home for a
 * second, so the tail of the queue drains under the same budget) and return what was measured.
 */
function flyLeg({ leg, speed, trip, maxStep = Infinity, maxStream = Infinity }) {
  const { ctx, THREE } = window.__dao;
  const voxel = ctx.voxel, world = ctx.world, info = ctx.renderer.info, path = trip ? window.__streamTrip : window.__streamPath;
  const height = Math.min(world.sizeY - 4, world.sizeY * 0.75);
  const from = leg < 0 ? path[path.length - 1] : path[leg], to = leg < 0 ? from : path[leg + 1];
  const pos = new THREE.Vector3(from[0], height, from[1]);
  const target = new THREE.Vector3();
  const dt = 1 / 60, stride = speed * dt;
  const out = {
    steps: [], distance: 0, stepMax: 0, streamMax: 0, backlogMax: 0, unmeshedNearMax: 0, unmeshedFrames: 0,
    columnsMax: 0, geometriesMax: 0, pendingEditsMax: 0, worstAt: null, streamOver: 0, streamColumns: 0, streamTotal: 0,
    slow: [],
  };
  const frame = (dx, dz) => {
    target.set(pos.x + dx * 30, height - 14, pos.z + dz * 30);
    voxel.debugCamera(pos, target);
    const t0 = performance.now();
    // The leak flight freezes the village (only the voxel system runs), so that the one thing
    // that changes between two trips is which columns are loaded.
    if (trip) voxel.update(dt);
    else window.__dao.step(dt);
    const ms = performance.now() - t0;
    voxel.render();
    const s = voxel.streamStats();
    if (ms > out.stepMax) {
      out.stepMax = ms;
      out.worstAt = { leg, frame: out.steps.length, x: Math.round(pos.x), z: Math.round(pos.z), streamMs: s.streamMs, streamColumns: s.streamColumns };
    }
    if ((ms > maxStep || s.streamMs > maxStream) && out.slow.length < 64) {
      out.slow.push({ leg, frame: out.steps.length, x: Math.round(pos.x), z: Math.round(pos.z), ms, streamMs: s.streamMs, streamColumns: s.streamColumns });
    }
    out.steps.push(Math.round(ms * 100) / 100);
    out.streamMax = Math.max(out.streamMax, s.streamMs);
    if (s.streamMs > 4) out.streamOver++; // the 3 ms budget and a millisecond of grace
    out.streamColumns += s.streamColumns;
    out.streamTotal += s.streamMs;
    out.backlogMax = Math.max(out.backlogMax, s.backlog);
    out.pendingEditsMax = Math.max(out.pendingEditsMax, s.pendingEdits);
    out.unmeshedNearMax = Math.max(out.unmeshedNearMax, s.unmeshedNear);
    if (s.unmeshedNear > 0) out.unmeshedFrames++;
    out.columnsMax = Math.max(out.columnsMax, s.columns);
    out.geometriesMax = Math.max(out.geometriesMax, info.memory.geometries);
  };
  if (leg < 0) {
    for (let i = 0; i < 60; i++) frame(0, 1);
  } else {
    for (;;) {
      const dx = to[0] - pos.x, dz = to[1] - pos.z, d = Math.hypot(dx, dz);
      if (d <= stride) break;
      pos.x += (dx / d) * stride;
      pos.z += (dz / d) * stride;
      out.distance += stride;
      frame(dx / d, dz / d);
    }
  }
  const end = voxel.streamStats();
  out.end = {
    columns: end.columns, backlog: end.backlog, geometries: info.memory.geometries, textures: info.memory.textures,
    queuedPeak: end.backlogMax, loads: end.loads, unloads: end.unloads, halos: end.halos, halosDropped: end.halosDropped, lightRebakes: end.lightRebakes,
  };
  return out;
}

/** One lap: every leg, then the stand at home; the legs' figures folded together. */
async function flyLap(page, legs, lap) {
  const r = {
    frames: 0, distance: 0, stepMax: 0, streamMax: 0, backlogMax: 0, unmeshedNearMax: 0, unmeshedFrames: 0,
    columnsMax: 0, geometriesMax: 0, pendingEditsMax: 0, worstAt: null, end: null, streamOver: 0, streamColumns: 0, streamTotal: 0,
    slow: [],
  };
  const steps = [];
  for (let leg = 0; leg <= legs; leg++) {
    const part = await page.evaluate(flyLeg, { leg: leg < legs ? leg : -1, speed: SPEED, trip: false, maxStep: MAX_STEP_MS, maxStream: MAX_STREAM_MS });
    if (part.stepMax > r.stepMax) r.worstAt = part.worstAt;
    for (const k of ['stepMax', 'streamMax', 'backlogMax', 'unmeshedNearMax', 'columnsMax', 'geometriesMax', 'pendingEditsMax']) r[k] = Math.max(r[k], part[k]);
    for (const k of ['unmeshedFrames', 'streamOver', 'streamColumns', 'streamTotal']) r[k] += part[k];
    for (const f of part.slow) r.slow.push(f);
    r.distance += part.distance;
    r.queuedPeak = Math.max(r.queuedPeak || 0, part.end.queuedPeak);
    r.end = part.end;
    for (const v of part.steps) steps.push(v);
    if (VERBOSE) console.log(`  lap ${lap + 1} leg ${leg < legs ? leg + 1 : 'home'}: ${part.steps.length} frames, worst step ${part.stepMax.toFixed(2)} ms, backlog max ${part.backlogMax}, ${part.end.columns} columns, ${part.end.geometries} geometries`);
  }
  steps.sort((a, b) => a - b);
  r.frames = steps.length;
  r.stepMedian = steps[steps.length >> 1];
  r.stepP99 = steps[Math.floor(steps.length * 0.99)];
  r.stepsOver8 = steps.filter((v) => v > 8).length;
  return r;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  const failures = [];
  const report = { url: pageUrl(), speed: SPEED, laps: [] };
  try {
    await page.goto(report.url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__dao && window.__dao.ctx && window.__dao.ctx.voxel, null, { timeout: 120000 });
    report.setup = await page.evaluate(() => {
      const { ctx } = window.__dao;
      window.__dao.paused = true;
      const s = ctx.voxel.streamStats();
      return {
        world: [ctx.world.sizeX, ctx.world.sizeY, ctx.world.sizeZ],
        columnsTotal: ctx.world.chunksX * ctx.world.chunksZ,
        viewRadius: s.viewRadius,
        curtainStart: s.curtainStart,
        columns: s.columns,
        maxLoaded: s.maxColumns,
        geometries: ctx.renderer.info.memory.geometries,
        textures: ctx.renderer.info.memory.textures,
      };
    });
    const setup = report.setup;
    if (VIEW > 0 && setup.viewRadius !== VIEW) failures.push(`?view=${VIEW} was not applied (radius is ${setup.viewRadius})`);
    if (setup.columns >= setup.columnsTotal) {
      console.warn(`note: all ${setup.columnsTotal} columns fit inside view radius ${setup.viewRadius}; nothing streams. Use a smaller --view.`);
    }
    const legs = await page.evaluate(layPath);
    for (let lap = 0; lap < LAPS; lap++) {
      await page.evaluate(() => window.__dao.ctx.voxel.resetStreamStats());
      const r = await flyLap(page, legs, lap);
      report.laps.push(r);
      const tag = `lap ${lap + 1}`;
      if (r.unmeshedNearMax > 0) failures.push(`${tag}: ${r.unmeshedNearMax} unmeshed column(s) inside the curtain start (${r.unmeshedFrames} frames)`);
      if (r.queuedPeak > MAX_BACKLOG) failures.push(`${tag}: backlog reached ${r.queuedPeak} columns (limit ${MAX_BACKLOG})`);
      if (r.columnsMax > setup.maxLoaded) failures.push(`${tag}: ${r.columnsMax} columns loaded (bound ${setup.maxLoaded})`);
      if (r.end.backlog > 0) failures.push(`${tag}: ${r.end.backlog} columns still queued a second after landing`);
    }
    // Wall time on a busy machine includes other programs' time slices. The laps fly the same
    // path, so a frame that is slow because of the game is slow at the same place in every lap;
    // one that is slow once, somewhere else each time, is the machine. A slow frame fails the
    // check when another lap has one within half a second of the same place, when a lap has
    // more than SPIKE_ALLOWANCE of them, or when there is only one lap to go by.
    report.notes = [];
    report.laps.forEach((r, lap) => {
      const tag = `lap ${lap + 1}`;
      const describe = (f) =>
        f.streamMs > MAX_STREAM_MS
          ? `streaming took ${f.streamMs.toFixed(2)} ms in one frame (limit ${MAX_STREAM_MS}, ${f.streamColumns} columns) at leg ${f.leg} frame ${f.frame} (${f.x}, ${f.z})`
          : `a step took ${f.ms.toFixed(2)} ms (limit ${MAX_STEP_MS}, ${f.streamMs.toFixed(2)} ms of it streaming) at leg ${f.leg} frame ${f.frame} (${f.x}, ${f.z})`;
      const repeats = (f) =>
        report.laps.some((other, i) => i !== lap && other.slow.some((g) => g.leg === f.leg && Math.abs(g.frame - f.frame) <= 30));
      const many = r.slow.length > SPIKE_ALLOWANCE;
      for (const f of r.slow) {
        if (LAPS < 2 || many || repeats(f)) failures.push(`${tag}: ${describe(f)}${many ? ` (${r.slow.length} slow frames this lap)` : ''}`);
        else report.notes.push(`${tag}: ${describe(f)}; not slow there in any other lap, so counted as the machine`);
      }
    });
    const first = LAPS > 0 ? report.laps[0].end : null, last = LAPS > 0 ? report.laps[LAPS - 1].end : null;
    if (LAPS > 1 && last.columns !== first.columns) failures.push(`loaded columns: ${first.columns} after lap 1, ${last.columns} after lap ${LAPS}`);

    // ---- leak: out and back three times with the village frozen. Trip 1 sets the start value.
    report.trips = [];
    for (let trip = 0; trip < 3; trip++) {
      let end = null, unloads = 0, frames = 0;
      for (const leg of [0, 1, -1]) {
        const part = await page.evaluate(flyLeg, { leg, speed: SPEED, trip: true });
        end = part.end;
        frames += part.steps.length;
        if (part.unmeshedNearMax > 0) failures.push(`trip ${trip + 1}: ${part.unmeshedNearMax} unmeshed column(s) inside the curtain start`);
      }
      unloads = end.unloads;
      report.trips.push({ frames, columns: end.columns, geometries: end.geometries, textures: end.textures, unloads });
      if (VERBOSE) console.log(`  trip ${trip + 1}: ${frames} frames, ${end.columns} columns, ${end.geometries} geometries, ${end.textures} textures`);
    }
    const start = report.trips[0];
    report.trips.slice(1).forEach((t, i) => {
      if (t.geometries !== start.geometries) failures.push(`geometries: ${start.geometries} after trip 1, ${t.geometries} after trip ${i + 2} (leak)`);
      if (t.textures !== start.textures) failures.push(`textures: ${start.textures} after trip 1, ${t.textures} after trip ${i + 2} (leak)`);
      if (t.columns !== start.columns) failures.push(`loaded columns: ${start.columns} after trip 1, ${t.columns} after trip ${i + 2}`);
    });
    if (setup.columns < setup.columnsTotal && report.trips[2].unloads === report.trips[0].unloads) failures.push('the leak flight unloaded nothing');
    if (LAPS > 0 && setup.columns < setup.columnsTotal && report.laps[0].end.unloads === 0) failures.push('nothing was unloaded: the flight did not exercise streaming');
  } catch (e) {
    failures.push(`script: ${e.message}`);
  }
  await browser.close();
  for (const e of errors) failures.push(e);
  report.errors = errors;
  report.failures = failures;

  const s = report.setup;
  if (s) {
    console.log(`${report.url}`);
    console.log(`world ${s.world.join('x')}, view radius ${s.viewRadius} (curtain starts at ${s.curtainStart.toFixed(0)}), ${s.columns}/${s.columnsTotal} columns at boot, ${s.geometries} geometries`);
    report.laps.forEach((r, i) => {
      console.log(
        `lap ${i + 1}: ${r.frames} frames, ${r.distance.toFixed(0)} voxels | step median ${r.stepMedian.toFixed(2)} p99 ${r.stepP99.toFixed(2)} worst ${r.stepMax.toFixed(2)} ms` +
        ` | stream worst ${r.streamMax.toFixed(2)} ms (${r.streamOver} frames over 4 ms, ${(r.streamTotal / Math.max(1, r.streamColumns)).toFixed(2)} ms a column) | backlog max ${r.queuedPeak} (${r.backlogMax} left at a frame's end) | unmeshed near max ${r.unmeshedNearMax}` +
        ` | columns max ${r.columnsMax} | loads ${r.end.loads} unloads ${r.end.unloads} | end: ${r.end.columns} columns, ${r.end.geometries} geometries, ${r.end.textures} textures`,
      );
    });
  }
  if (report.trips) {
    console.log(`leak flight (out and back x3, village frozen): geometries ${report.trips.map((t) => t.geometries).join(' -> ')}, textures ${report.trips.map((t) => t.textures).join(' -> ')}, columns ${report.trips.map((t) => t.columns).join(' -> ')}`);
  }
  for (const n of report.notes || []) console.log(`note: ${n}`);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
  if (failures.length > 0) {
    console.error(`\nFAIL (${failures.length})`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\nOK: budgets held, nothing leaked, no page errors.');
})();
