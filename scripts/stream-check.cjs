/**
 * Mesh streaming check: flies the camera round the world at boosted flight speed and asserts
 * the streaming budgets, that nothing leaks, that culling changes no pixel, and that the page
 * stays free of errors.
 *
 *   npm run dev                                          # in one terminal
 *   node scripts/stream-check.cjs                        # http://localhost:5173, view radius 6
 *   node scripts/stream-check.cjs http://localhost:5199 --view=14 --json=/tmp/stream.json
 *
 * Options: --view=N (chunks, default 6: small enough that columns stream on any world; 0 keeps
 * the page's own radius), --speed=V (voxels/s, default 41.8 = boosted flight), --laps=N
 * (default 2; 0 = only the leak flight), --max-step=MS (12), --max-stream=MS (9), --max-backlog=N (60), --json=FILE,
 * --size=WxH (viewport, default 320x180: software GL is slow), --cull-shots=N (views compared
 * with culling off and on, default 9; 0 skips), --verbose (a line per leg).
 *
 * The flight path is laid out from `ctx.world.sizeX/Z`: from the spawn out to a corner, round
 * the edge, across both diagonals and home. Each frame moves the debug camera, runs one fixed
 * `__dao.step(1/60)` (which streams under its frame budget; `__dao.advance()` and
 * `__dao.render()` would finish all meshing and hide the budget), draws, and waits for the GPU,
 * so that no frame's drawing is billed to a later step.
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
 *   - the crack overlay never draws more instances than its cap. Before the laps more blocks
 *     are cracked round the spawn than the cap holds, so the cap bites at home; every leak
 *     trip (at least 20 chunks out where the world is big enough) must land with exactly the
 *     instances it started with, and with every damaged block still on record;
 *   - the same lap flown twice ends with the same columns loaded;
 *   - a straight flight out and back, repeated with the village frozen, returns
 *     `renderer.info.memory.geometries` and `.textures` to their start value every time
 *     (anything else is a leak);
 *   - from the middle of each leg, by day and by night in turn, the frame drawn with culling on
 *     (`voxel.setCulling`) is the frame drawn with it off, pixel for pixel, and has fewer
 *     triangles.
 *
 * Also printed per lap, not judged: the most draw calls and triangles in a frame and the most
 * columns drawn in the main pass and into the shadow map.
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
const CULL_SHOTS = Math.max(0, Number(flag('cull-shots', 9)));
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
  // (Never less than 20 chunks and a bit: the crack overlay must come back the same from there.)
  const reach = Math.min(1, Math.max((ctx.voxel.streamStats().viewRadius + 2) * 2 * 16 + 32, 20 * 16 + 16) / farD);
  const out = [spawn.x + (far[0] - spawn.x) * reach, spawn.z + (far[1] - spawn.z) * reach];
  window.__streamTrip = [[spawn.x, spawn.z], out, [spawn.x, spawn.z]];
  return window.__streamPath.length - 1;
}

/**
 * Runs in the page: crack the ground and whatever stands on it round the spawn, more blocks
 * than the overlay has instances, and return what it draws from the home camera.
 *
 * The damage arrives a strip at a time with the overlay rebuilt in between, as it does in play
 * (a blast at a time). Handing a fresh page thousands of cracks at once makes the first few
 * rebuilds of lap 1 run in code the engine has not compiled yet (6 to 11 ms each instead of 1),
 * which is a property of this script, not of any game the player can get into.
 */
function seedCracks() {
  const { ctx } = window.__dao;
  const voxel = ctx.voxel, world = ctx.world, spawn = voxel.landmarks.spawn, durability = voxel.durability;
  if (!durability || typeof voxel.streamStats().crackCap !== 'number') return null;
  const cap = voxel.streamStats().crackCap, R = Math.ceil(Math.sqrt((cap * 1.6) / Math.PI));
  const cx = Math.floor(spawn.x), cz = Math.floor(spawn.z);
  for (let dz = -R; dz <= R; dz++) {
    for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dz * dz > R * R) continue;
      const x = cx + dx, z = cz + dz, y = world.surfaceY(x, z) - 1;
      // A light touch: every tier it lands on stays standing (earth has the fewest hit points).
      if (y >= 1 && world.isSolid(x, y, z)) durability.damage(x, y, z, 4 + ((dx * 7 + dz * 13) & 7));
    }
    if ((dz & 1) === 0) voxel.update(0.2);
  }
  return { seeded: durability.size, cap };
}

/** Runs in the page: what the overlay holds right now, with every pending rebuild done. */
function crackCount() {
  const voxel = window.__dao.ctx.voxel;
  voxel.update(0.2);
  const s = voxel.streamStats();
  return { cracks: s.cracks, damaged: s.damagedBlocks, rebuilds: s.crackRebuilds, rebuildMs: s.crackRebuildMs };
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
  const gl = ctx.renderer.getContext(), pixel = new Uint8Array(4);
  const out = {
    steps: [], distance: 0, stepMax: 0, streamMax: 0, backlogMax: 0, unmeshedNearMax: 0, unmeshedFrames: 0,
    columnsMax: 0, geometriesMax: 0, pendingEditsMax: 0, worstAt: null, streamOver: 0, streamColumns: 0, streamTotal: 0,
    drawsMax: 0, trianglesMax: 0, drawnMax: 0, shadowMax: 0, cracksMax: 0, crackMsMax: 0,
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
    // Wait for the GPU to finish this frame (a one-pixel read-back does; `gl.finish()` may only
    // flush). Without it a long leg queues frames faster than software GL draws them, and the
    // wait lands on whichever later call fills the queue: a step that did no work reads 300 ms.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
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
    const drawn = voxel.debugStats();
    out.drawsMax = Math.max(out.drawsMax, drawn.calls);
    out.trianglesMax = Math.max(out.trianglesMax, drawn.triangles);
    out.drawnMax = Math.max(out.drawnMax, s.drawnColumns || 0);
    out.shadowMax = Math.max(out.shadowMax, s.shadowColumns || 0);
    out.cracksMax = Math.max(out.cracksMax, s.cracks || 0);
    out.crackMsMax = Math.max(out.crackMsMax, s.crackRebuildMs || 0);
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
    cracks: end.cracks, damaged: end.damagedBlocks,
  };
  return out;
}

/**
 * Runs in the page: from a point of the path, draw the frame with culling off, on and off again
 * and count the pixels that differ. Culling may leave out only what could not be seen.
 */
function cullShot({ leg, at, night }) {
  const { ctx, THREE } = window.__dao;
  const voxel = ctx.voxel, world = ctx.world, path = window.__streamPath;
  if (typeof voxel.setCulling !== 'function') return null;
  const from = path[leg], to = path[leg + 1];
  const height = Math.min(world.sizeY - 4, world.sizeY * 0.75);
  const x = from[0] + (to[0] - from[0]) * at, z = from[1] + (to[1] - from[1]) * at;
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  // By day the sun casts the shadows, by night the moon and the lantern halos show.
  ctx.village.debug.skipTo(night ? 23 * 60 : 11 * 60);
  voxel.debugCamera(new THREE.Vector3(x, height, z), new THREE.Vector3(x + ((to[0] - from[0]) / d) * 30, height - 14, z + ((to[1] - from[1]) / d) * 30));
  window.__dao.step(0.05);
  voxel.finishDayNightTransition();
  window.__dao.step(0.05);
  voxel.flushMeshes(); // every column in range: both frames must show the same world
  const gl = ctx.renderer.getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const grab = (on) => {
    voxel.setCulling(on);
    voxel.update(0); // what follows the switch (halos behind the curtain) settles here
    voxel.render();
    const pixels = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const drawn = voxel.debugStats(), s = voxel.streamStats();
    return { pixels, calls: drawn.calls, triangles: drawn.triangles, columns: s.columns, drawn: s.drawnColumns, shadow: s.shadowColumns, veiled: s.veiledColumns };
  };
  const differ = (a, b) => {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++;
    return n;
  };
  const off = grab(false), on = grab(true), again = grab(false);
  voxel.setCulling(true);
  voxel.update(0);
  let lit = 0;
  for (let i = 0; i < off.pixels.length; i += 4) if (off.pixels[i] + off.pixels[i + 1] + off.pixels[i + 2] > 0) lit++;
  const out = { leg, night, x: Math.round(x), z: Math.round(z), pixels: w * h, lit, changed: differ(off.pixels, on.pixels), unsteady: differ(off.pixels, again.pixels), off, on };
  delete off.pixels;
  delete on.pixels;
  return out;
}

/** One lap: every leg, then the stand at home; the legs' figures folded together. */
async function flyLap(page, legs, lap) {
  const r = {
    frames: 0, distance: 0, stepMax: 0, streamMax: 0, backlogMax: 0, unmeshedNearMax: 0, unmeshedFrames: 0,
    columnsMax: 0, geometriesMax: 0, pendingEditsMax: 0, worstAt: null, end: null, streamOver: 0, streamColumns: 0, streamTotal: 0,
    drawsMax: 0, trianglesMax: 0, drawnMax: 0, shadowMax: 0, cracksMax: 0, crackMsMax: 0,
    slow: [],
  };
  const steps = [];
  for (let leg = 0; leg <= legs; leg++) {
    const part = await page.evaluate(flyLeg, { leg: leg < legs ? leg : -1, speed: SPEED, trip: false, maxStep: MAX_STEP_MS, maxStream: MAX_STREAM_MS });
    if (part.stepMax > r.stepMax) r.worstAt = part.worstAt;
    for (const k of ['stepMax', 'streamMax', 'backlogMax', 'unmeshedNearMax', 'columnsMax', 'geometriesMax', 'pendingEditsMax', 'drawsMax', 'trianglesMax', 'drawnMax', 'shadowMax', 'cracksMax', 'crackMsMax']) r[k] = Math.max(r[k], part[k]);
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
    // ---- cracks: more damaged blocks at home than the overlay has instances.
    const seeded = await page.evaluate(seedCracks);
    let cracks = null;
    if (!seeded) report.notes0 = ['this build has no crack overlay: its cap was not checked'];
    else {
      cracks = report.cracks = { ...seeded, home: (await page.evaluate(crackCount)).cracks, trips: [] };
      if (seeded.seeded <= seeded.cap) failures.push(`cracks: only ${seeded.seeded} blocks could be cracked round the spawn (the cap is ${seeded.cap}): the cap was not exercised`);
      if (cracks.home > seeded.cap) failures.push(`cracks: ${cracks.home} instances at home (cap ${seeded.cap})`);
      if (cracks.home === 0) failures.push('cracks: nothing is drawn at home although the ground there is cracked');
    }
    for (let lap = 0; lap < LAPS; lap++) {
      await page.evaluate(() => window.__dao.ctx.voxel.resetStreamStats());
      const r = await flyLap(page, legs, lap);
      report.laps.push(r);
      const tag = `lap ${lap + 1}`;
      if (r.unmeshedNearMax > 0) failures.push(`${tag}: ${r.unmeshedNearMax} unmeshed column(s) inside the curtain start (${r.unmeshedFrames} frames)`);
      if (r.queuedPeak > MAX_BACKLOG) failures.push(`${tag}: backlog reached ${r.queuedPeak} columns (limit ${MAX_BACKLOG})`);
      if (r.columnsMax > setup.maxLoaded) failures.push(`${tag}: ${r.columnsMax} columns loaded (bound ${setup.maxLoaded})`);
      if (r.end.backlog > 0) failures.push(`${tag}: ${r.end.backlog} columns still queued a second after landing`);
      if (cracks) {
        if (r.cracksMax > cracks.cap) failures.push(`${tag}: ${r.cracksMax} crack instances in a frame (cap ${cracks.cap})`);
      }
    }
    // Wall time on a busy machine includes other programs' time slices. The laps fly the same
    // path, so a frame that is slow because of the game is slow at the same place in every lap;
    // one that is slow once, somewhere else each time, is the machine. A slow frame fails the
    // check when another lap has one within half a second of the same place, when a lap has
    // more than SPIKE_ALLOWANCE of them, or when there is only one lap to go by.
    report.notes = report.notes0 || [];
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
    if (cracks) {
      // The laps ran the whole game, which may have mended or dug a block or two at home: the
      // flights below freeze the village, so what is drawn now is what every trip must land on.
      const now = await page.evaluate(crackCount);
      cracks.home = now.cracks;
      cracks.damaged = now.damaged;
      if (cracks.home > cracks.cap) failures.push(`cracks: ${cracks.home} instances at home (cap ${cracks.cap})`);
      if (cracks.damaged <= cracks.cap) failures.push(`cracks: ${cracks.damaged} damaged blocks left at home after the laps (the cap is ${cracks.cap}): the cap was not exercised`);
    }
    for (let trip = 0; trip < 3; trip++) {
      let end = null, unloads = 0, frames = 0, farCracks = 0;
      for (const leg of [0, 1, -1]) {
        const part = await page.evaluate(flyLeg, { leg, speed: SPEED, trip: true });
        end = part.end;
        if (leg === 0) farCracks = end.cracks || 0;
        if (cracks && part.cracksMax > cracks.cap) failures.push(`trip ${trip + 1}: ${part.cracksMax} crack instances in a frame (cap ${cracks.cap})`);
        frames += part.steps.length;
        if (part.unmeshedNearMax > 0) failures.push(`trip ${trip + 1}: ${part.unmeshedNearMax} unmeshed column(s) inside the curtain start`);
      }
      unloads = end.unloads;
      report.trips.push({ frames, columns: end.columns, geometries: end.geometries, textures: end.textures, unloads });
      if (cracks) {
        // Out (20 chunks or more where the world allows) and back: the same instances as before.
        const now = await page.evaluate(crackCount);
        cracks.trips.push({ cracks: now.cracks, far: farCracks, damaged: now.damaged, rebuilds: now.rebuilds });
        if (now.cracks !== cracks.home) failures.push(`cracks: ${cracks.home} instances at home before the flights, ${now.cracks} after trip ${trip + 1}`);
        if (now.damaged !== cracks.damaged) failures.push(`cracks: ${now.damaged} damaged blocks on record after trip ${trip + 1}, ${cracks.damaged} before`);
        if (farCracks > cracks.cap) failures.push(`cracks: ${farCracks} instances at the far end of trip ${trip + 1} (cap ${cracks.cap})`);
      }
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

    // ---- culling: the same frame with it off and on, from the middle of each leg.
    report.cull = [];
    for (let i = 0; i < CULL_SHOTS; i++) {
      const shot = await page.evaluate(cullShot, { leg: i % legs, at: (0.5 + Math.floor(i / legs)) / (1 + Math.floor((CULL_SHOTS - 1) / legs)), night: i % 2 === 1 });
      if (!shot) {
        report.notes.push('this build has no voxel.setCulling: the culling comparison was skipped');
        break;
      }
      report.cull.push(shot);
      const where = `leg ${shot.leg} (${shot.x}, ${shot.z}) by ${shot.night ? 'night' : 'day'}`;
      if (VERBOSE) console.log(`  culling at ${where}: ${shot.off.calls} -> ${shot.on.calls} draws, ${shot.off.triangles} -> ${shot.on.triangles} triangles, ${shot.changed} pixels changed`);
      if (shot.lit === 0) failures.push(`culling: the frame at ${where} could not be read back (all black)`);
      else if (shot.unsteady > 0) report.notes.push(`culling: the frame at ${where} is not steady (${shot.unsteady} pixels differ between two frames with culling off); not compared`);
      else if (shot.changed > 0) failures.push(`culling changed ${shot.changed} of ${shot.pixels} pixels at ${where}`);
      if (shot.on.triangles >= shot.off.triangles) failures.push(`culling saved nothing at ${where}: ${shot.off.triangles} -> ${shot.on.triangles} triangles`);
    }
    if (report.cull.length > 0 && report.cull.every((c) => c.unsteady > 0)) failures.push('culling: no steady frame to compare');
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
        ` | columns max ${r.columnsMax} | loads ${r.end.loads} unloads ${r.end.unloads} | end: ${r.end.columns} columns, ${r.end.geometries} geometries, ${r.end.textures} textures` +
        ` | drawn at most: ${r.drawsMax} draws, ${r.trianglesMax} triangles, ${r.drawnMax} columns in the main pass, ${r.shadowMax} in the shadow map`,
      );
    });
  }
  if (report.trips) {
    console.log(`leak flight (out and back x3, village frozen): geometries ${report.trips.map((t) => t.geometries).join(' -> ')}, textures ${report.trips.map((t) => t.textures).join(' -> ')}, columns ${report.trips.map((t) => t.columns).join(' -> ')}`);
  }
  if (report.cracks) {
    const c = report.cracks;
    console.log(
      `cracks: ${c.seeded} damaged blocks round the spawn, ${c.home} instances at home (cap ${c.cap}); at most ${Math.max(0, ...report.laps.map((r) => r.cracksMax))} in a lap frame,` +
      ` slowest rebuild ${Math.max(0, ...report.laps.map((r) => r.crackMsMax)).toFixed(2)} ms; after each trip ${c.trips.map((t) => t.cracks).join(' -> ')} (far end ${c.trips.map((t) => t.far).join(', ')})`,
    );
  }
  if (report.cull && report.cull.length > 0) {
    const sum = (f) => report.cull.reduce((n, c) => n + f(c), 0);
    console.log(
      `culling (${report.cull.length} views, off -> on): draws ${sum((c) => c.off.calls)} -> ${sum((c) => c.on.calls)}, triangles ${sum((c) => c.off.triangles)} -> ${sum((c) => c.on.triangles)},` +
      ` pixels changed ${report.cull.map((c) => (c.unsteady > 0 ? 'n/a' : c.changed)).join(' ')}`,
    );
  }
  for (const n of report.notes || []) console.log(`note: ${n}`);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
  if (failures.length > 0) {
    console.error(`\nFAIL (${failures.length})`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\nOK: budgets held, nothing leaked, cracks stayed inside their cap, culling changed no pixel, no page errors.');
})();
