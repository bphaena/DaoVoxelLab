/**
 * Milestone 1 · Step 1 ("It's alive!") screenshots + perf probe.
 *
 *   npm run dev                                   # in one terminal
 *   node scripts/village-shots.cjs                # all scenes -> docs/screenshots/village/
 *   node scripts/village-shots.cjs <url> v03,v06  # only some
 *   node scripts/village-shots.cjs <url> perf     # perf probe only -> docs/screenshots/village/perf.json
 *
 * Scenes are staged through window.__dao (see src/main.ts) with the simulation paused and
 * stepped deterministically; the village is driven through ctx.village.debug.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5173/?shot=1';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'village');
const onlyArg = process.argv[2] && !process.argv[2].startsWith('http') ? process.argv[2] : process.argv[3];
const ONLY = onlyArg ? onlyArg.split(',') : null;

/** Installed once in the page: small staging helpers shared by every scene. */
const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const H = {
    V,
    get rt() { return dbg.runtime; },
    get sim() { return dbg.runtime.sim; },
    /** Jump the village clock to a minute of the day and finish the sky blend. */
    time(mod) {
      dbg.skipTo(mod);
      __dao.advance(0.05);
      ctx.voxel.finishDayNightTransition();
    },
    /** Fast-forward until pred() holds (returns the sim seconds spent, -1 on timeout). */
    until(pred, maxSeconds = 240, speed = 4) {
      dbg.setSpeed(speed);
      let t = 0;
      while (t < maxSeconds && !pred()) {
        for (let i = 0; i < 15; i++) __dao.step(1 / 60);
        t += 0.25;
      }
      dbg.setSpeed(1);
      const ok = pred();
      __dao.advance(0.1);
      return ok ? t : -1;
    },
    cam(eye, target) {
      document.body.classList.add('freecam');
      ctx.voxel.debugCamera(eye, target);
      ctx.voxel.finishDayNightTransition(); // also settles the underground dimming for the new viewpoint
      __dao.advance(0.05);
      __dao.advance(0.05);
    },
    actor(i) { return dbg.runtime.actors[i]; },
    villager(i) { return dbg.runtime.sim.state.villagers[i]; },
    ids(role) { return dbg.runtime.sim.state.villagers.filter((v) => v.role === role).map((v) => v.id); },
    still(i) { return dbg.runtime.actors[i].body.state === 'idle'; },
    doing(i, ...actions) { return actions.includes(dbg.runtime.actors[i].action) && H.still(i); },
    pos(i) { const p = dbg.runtime.actors[i].body.position; return V(p.x, p.y, p.z); },
    parkPlayer() {
      ctx.input.releaseAll();
      ctx.player.toggleFlyingSword?.(false);
      ctx.player.teleport(V(128.5, 9, 150.5), 0, 0);
      ctx.village.hud.ledgerOpen = false;
      dbg.jobs.debugTake(null);
    },
    /** No solid voxel within `r` cells of the point (so the lens is not jammed against a wall). */
    roomy(c, r = 1) {
      for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++)
        if (ctx.world.isSolid(Math.floor(c.x) + dx, Math.floor(c.y) + dy, Math.floor(c.z) + dz)) return false;
      return true;
    },
    sees(c, target, slack = 0.9) {
      const d = target.clone().sub(c);
      const len = d.length();
      d.normalize();
      return !ctx.world.raycast(c.x, c.y, c.z, d.x, d.y, d.z, Math.max(0.1, len - slack));
    },
    /** Camera spot with a clear line to `target` and elbow room, picked from candidate offsets. */
    clearEye(target, candidates) {
      for (const r of [1, 0]) for (const c of candidates) if (H.sees(c, target) && (r ? H.roomy(c, 1) : !ctx.world.isSolid(Math.floor(c.x), Math.floor(c.y), Math.floor(c.z)))) return c;
      return candidates[0];
    },
    /** Step to the top of a work swing (tool furthest from the thing being hit), so the tool is in plain view. */
    windup(i) {
      const a = H.actor(i), av = dbg.avatars[i];
      if (!a.focus || !av) return 0;
      const f = V(a.focus.x, a.focus.y, a.focus.z);
      let max = 0;
      for (let k = 0; k < 90; k++) { __dao.step(1 / 60); max = Math.max(max, av.handWorld.distanceTo(f)); }
      for (let k = 0; k < 120; k++) { __dao.step(1 / 60); if (av.handWorld.distanceTo(f) >= max * 0.97) break; }
      return Math.round(max * 100) / 100;
    },
    /** Three-quarter view of a villager at work: from the side, so both the worker and the thing worked on show. */
    workShot(i, dist = 4.6, height = 1.5) {
      const a = H.actor(i), p = H.pos(i);
      const f = a.focus ? V(a.focus.x, a.focus.y, a.focus.z) : null;
      const yaw = a.body.yaw;
      const dir = f ? V(f.x - p.x, 0, f.z - p.z) : V(-Math.sin(yaw), 0, -Math.cos(yaw));
      if (dir.lengthSq() < 0.01) dir.set(0, 0, -1);
      dir.normalize();
      const perp = V(-dir.z, 0, dir.x);
      const target = f ? V(p.x * 0.6 + f.x * 0.4, p.y + 1.15, p.z * 0.6 + f.z * 0.4) : V(p.x, p.y + 1.1, p.z);
      const mk = (side, back, d, h) => p.clone().addScaledVector(perp, side * d).addScaledVector(dir, -back * d).add(V(0, h, 0));
      const cands = [];
      for (const d of [dist, dist * 0.75, dist * 1.4]) for (const h of [height, height + 1])
        cands.push(mk(0.85, 0.5, d, h), mk(-0.85, 0.5, d, h), mk(0.95, -0.25, d, h), mk(-0.95, -0.25, d, h), mk(0.45, 0.9, d, h), mk(-0.45, 0.9, d, h));
      const eye = H.clearEye(target, cands);
      H.cam(eye, target);
      return eye.toArray().map((n) => Math.round(n * 10) / 10);
    },
    ring(center, radius, height, n = 16, start = 0) {
      const out = [];
      for (let k = 0; k < n; k++) {
        const a = start + (k * Math.PI * 2) / n;
        out.push(V(center.x + Math.sin(a) * radius, center.y + height, center.z + Math.cos(a) * radius));
      }
      return out;
    },
    report(i) {
      const v = H.villager(i), a = H.actor(i), p = a.body.position;
      return { name: v.name, role: v.role, action: a.action, moving: a.body.moving, at: [Math.round(p.x), Math.round(p.y), Math.round(p.z)] };
    },
  };
  window.H = H;
  return true;
};

// Each scene runs inside the page and returns a small diagnostics object.
const SCENES = {
  'v01-region-day': () => {
    const { ctx } = __dao;
    H.parkPlayer();
    H.time(10 * 60);
    H.until(() => false, 6, 2);
    H.cam(H.V(62, 88, 252), H.V(140, 4, 122));
    return { clock: ctx.village.hud.clock, night: ctx.game.isNight, stats: ctx.voxel.debugStats() };
  },
  'v02-village-day-streets': () => {
    const { ctx } = __dao;
    H.cam(H.V(150, 30, 172), H.V(126, 9, 122));
    return { clock: ctx.village.hud.clock, stats: ctx.voxel.debugStats() };
  },
  'v03-farmers-in-wheat': () => {
    const farmers = H.ids('farmer');
    let t = H.until(() => farmers.some((i) => H.doing(i, 'harvest')), 300);
    if (t < 0) t = H.until(() => farmers.some((i) => H.doing(i, 'tend', 'sow')), 300);
    const i = farmers.find((f) => H.doing(f, 'harvest')) ?? farmers.find((f) => H.doing(f, 'tend', 'sow')) ?? farmers[0];
    const eye = H.workShot(i, 4.4, 2.9);
    __dao.advance(0.45);
    return { waited: t, eye, farmers: farmers.map((f) => H.report(f)) };
  },
  'v04-farm-fields-wide': () => {
    const farmers = H.ids('farmer');
    const p = H.pos(farmers[0]);
    H.cam(H.V(p.x + 22, 24, p.z + 26), H.V(p.x - 4, 9, p.z - 6));
    return { farmers: farmers.map((f) => H.report(f)) };
  },
  'v05-baker-at-the-oven': () => {
    const i = H.ids('baker')[0];
    const t = H.until(() => H.doing(i, 'bake'), 500);
    const eye = H.workShot(i, 4.2, 1.5);
    __dao.advance(0.3);
    return { waited: t, baker: H.report(i), eye, focus: H.actor(i).focus };
  },
  'v06-blacksmith-at-the-forge': () => {
    const i = H.ids('blacksmith')[0];
    const t = H.until(() => H.doing(i, 'forge'), 700);
    const eye = H.workShot(i, 4.4, 1.5);
    __dao.advance(0.42);
    return { waited: t, smith: H.report(i), eye, focus: H.actor(i).focus };
  },
  'v07-woodcutters-and-miners': () => {
    const cutters = H.ids('woodcutter'), miners = H.ids('miner');
    const t = H.until(() => cutters.some((i) => H.doing(i, 'chop')) && miners.some((i) => H.doing(i, 'mine')), 600);
    const S = H.sim.state;
    const onPine = (c) => { const n = S.villagers[c].claim; return !!n && S.trees[n.id] && S.trees[n.id].species === 'pine'; };
    H.until(() => cutters.some((c) => H.doing(c, 'chop') && onPine(c)), 240, 2);
    const i = cutters.find((c) => H.doing(c, 'chop') && onPine(c)) ?? cutters.find((c) => H.doing(c, 'chop')) ?? cutters[0];
    const eye = H.workShot(i, 4.6, 1.5);
    const reach = H.windup(i);
    return { waited: t, eye, reach, cutters: cutters.map((c) => H.report(c)), miners: miners.map((c) => H.report(c)) };
  },
  'v08-miners-at-the-ore-face': () => {
    const miners = H.ids('miner');
    const i = miners.find((c) => H.doing(c, 'mine')) ?? miners[0];
    const eye = H.workShot(i, 5.5, 1.7);
    H.windup(i);
    return { eye, miners: miners.map((c) => H.report(c)) };
  },
  'v09-builders-repair-rocket-crater': () => {
    const { ctx } = __dao;
    const place = H.rt.manifest.places.inn;
    const pf = ctx.voxel.prefabs.findByName(place.prefab);
    const a = place.arrive;
    const cx = (pf.min.x + pf.max.x) / 2, cz = (pf.min.z + pf.max.z) / 2;
    // Rocket the wall beside the door, on the street side.
    const out = H.V(a.x + 0.5 - cx, 0, a.z + 0.5 - cz);
    if (Math.abs(out.x) > Math.abs(out.z)) out.set(Math.sign(out.x), 0, 0); else out.set(0, 0, Math.sign(out.z));
    const side = H.V(-out.z, 0, out.x);
    const wall = H.V(a.x + 0.5, a.y + 2.6, a.z + 0.5).addScaledVector(out, -1.6).addScaledVector(side, 5);
    const before = ctx.voxel.prefabs.integrity(pf.id);
    ctx.voxel.explode(wall, 4.2);
    ctx.voxel.explode(wall.clone().addScaledVector(side, 2.5).add(H.V(0, 2.2, 0)), 3.6);
    ctx.voxel.explode(wall.clone().addScaledVector(side, -1.5).add(H.V(0, 4, 0)).addScaledVector(out, -1), 3.6);
    ctx.voxel.explode(wall.clone().addScaledVector(side, 1).add(H.V(0, 5.5, 0)).addScaledVector(out, -1.5), 3.2);
    __dao.advance(1.2);
    const after = ctx.voxel.prefabs.integrity(pf.id);
    const builders = H.ids('builder');
    const placed0 = H.rt.stats.voxelsPlaced;
    const working = () => builders.filter((i) => H.doing(i, 'repair')).length;
    const t = H.until(() => working() >= 1 && H.rt.stats.voxelsPlaced - placed0 >= 6, 300, 2);
    // Side-on to the builder who is hammering, hole in frame, hammer at the top of its swing.
    const b0 = builders.find((i) => H.doing(i, 'repair')) ?? builders[0];
    const eyeArr = H.workShot(b0, 6.5, 2.4);
    H.windup(b0);
    const eye = H.V(eyeArr[0], eyeArr[1], eyeArr[2]);
    return {
      waited: t, eye: eye.toArray().map(Math.round), builderFocus: H.actor(b0).focus, before, after, now: ctx.voxel.prefabs.integrity(pf.id), placed: H.rt.stats.voxelsPlaced, forced: H.rt.stats.forcedRepairs,
      jobs: H.sim.state.jobs.map((j) => [j.name, j.missing, j.builders.length]), builders: builders.map((i) => H.report(i)),
    };
  },
  'v10-chief-prompt': () => {
    const { ctx } = __dao;
    ctx.voxel.debugCamera(null);
    document.body.classList.remove('freecam');
    // Let the crew finish, then find the Chief awake and standing still outdoors.
    H.until(() => H.sim.state.jobs.length === 0, 300, 4);
    const t = H.until(() => H.still(0) && !['sleep', 'ko', 'eat'].includes(H.actor(0).action) && ctx.world.surfaceY(Math.floor(H.pos(0).x), Math.floor(H.pos(0).z)) <= 10, 400, 2);
    const c = H.pos(0);
    const head = c.clone().add(H.V(0, 1.5, 0));
    // Try stand points around the Chief until the real over-the-shoulder camera sees him head to toe.
    document.body.classList.remove('freecam');
    let stand = null, clear = false;
    ctx.village.debug.setSpeed(0); // hold the village still while the shot is lined up (the next scene's wait resumes it)
    const tries = H.ring(c, 2.8, 0, 16, 0).concat(H.ring(c, 3.4, 0, 16, 0.2));
    for (const p of tries) {
      const x = Math.floor(p.x), z = Math.floor(p.z);
      const s0 = H.V(x + 0.5, c.y, z + 0.5);
      if (!ctx.world.isSolid(x, Math.floor(c.y) - 1, z) || ctx.world.isSolid(x, Math.floor(c.y), z) || ctx.world.isSolid(x, Math.floor(c.y) + 1, z)) continue;
      const fwd = H.V(c.x - s0.x, 0, c.z - s0.z).normalize();
      for (const off of [0.42, 0.55, 0.3]) {
        ctx.player.teleport(s0, Math.atan2(-fwd.x, -fwd.z) + off, -0.04);
        __dao.advance(0.5);
        const eye = ctx.camera.position.clone();
        const cc = H.pos(0);
        if (!stand) stand = s0;
        const open = [1.7, 1.1, 0.4].every((h) => H.sees(eye, cc.clone().add(H.V(0, h, 0)), 0.45)) && [-0.5, 0.5].every((o) => H.sees(eye, cc.clone().add(H.V(-fwd.z * o, 1.2, fwd.x * o)), 0.7));
        // The player's own body must not sit on the line from the lens to the Chief.
        const seg = new __dao.THREE.Line3(eye, cc.clone().add(H.V(0, 1.2, 0))), near = H.V(0, 0, 0);
        const beside = [0.4, 1.1, 1.7].every((h) => { const q = s0.clone().add(H.V(0, h, 0)); seg.closestPointToPoint(q, true, near); return near.distanceTo(q) > 0.85; });
        if (open && beside && H.roomy(eye, 2)) { stand = s0; clear = true; break; }
      }
      if (clear) break;
    }
    if (!stand) { stand = H.V(c.x, c.y, c.z + 2.8); ctx.player.teleport(stand, 0.2, -0.06); }
    ctx.combat.selectSlot(0);
    __dao.advance(0.6);
    return { waited: t, clear, chief: H.report(0), stand: stand.toArray(), prompt: ctx.village.hud.prompt, clock: ctx.village.hud.clock };
  },
  'v11-chief-job-board': () => {
    const { ctx } = __dao;
    ctx.input.press('KeyE');
    __dao.advance(0.05);
    ctx.input.release('KeyE');
    __dao.advance(0.3);
    const b = ctx.village.hud.board;
    return { open: b.open, title: b.title, subtitle: b.subtitle, options: b.options.map((o) => [o.key, o.title, o.pay, o.wanted]), wants: ctx.village.hud.wants };
  },
  'v12-player-farm-job': () => {
    const { ctx } = __dao;
    ctx.input.press('Digit1');
    __dao.advance(0.05);
    ctx.input.release('Digit1');
    __dao.advance(0.2);
    const S = H.sim.state;
    H.until(() => S.plots.some((p) => p.state === 'ripe'), 900, 4);
    // A ripe plot if there is one, else any plot; stand in its first row.
    const plot = S.plots.find((p) => p.state === 'ripe') ?? S.plots.find((p) => p.state === 'fallow') ?? S.plots[0];
    const L = H.rt.manifest.layout.plots[plot.id];
    const stand = H.V(L.x + 0.5, 9, L.z + 0.5);
    stand.y = ctx.world.surfaceY(Math.floor(stand.x), Math.floor(stand.z));
    ctx.player.teleport(stand, 2.4, -0.2);
    __dao.advance(0.4);
    const prompt0 = ctx.village.hud.prompt;
    ctx.input.press('KeyE');
    __dao.advance(1.3);
    ctx.input.release('KeyE');
    __dao.advance(0.1);
    return { job: S.player.job, plot: [plot.id, plot.state], prompt0, prompt: ctx.village.hud.prompt, tracker: ctx.village.hud.job, carry: S.player.carry.grain, work: S.player.work };
  },
  'v13-player-turn-in-at-barn': () => {
    const { ctx } = __dao;
    const S = H.sim.state;
    // Finish cutting this plot (and another) so there is grain to sell.
    ctx.input.press('KeyE');
    __dao.advance(3.2);
    ctx.input.release('KeyE');
    const t = H.rt.manifest.turnIn;
    const out = H.V(t.x + 0.5, t.y, t.z + 0.5);
    ctx.player.teleport(H.V(out.x + 1.5, out.y, out.z + 2.5), 0.5, -0.05);
    __dao.advance(0.5);
    return { carry: S.player.carry.grain, prompt: ctx.village.hud.prompt, coin: S.player.coin, treasury: S.treasury };
  },
  'v14-village-ledger': () => {
    const { ctx } = __dao;
    // Sell the grain from the previous scene: treasury -> purse, total unchanged.
    const S = H.sim.state;
    const sale = { coin: [S.player.coin], treasury: [S.treasury], total: [H.sim.snapshot().coinTotal] };
    ctx.input.press('KeyE');
    __dao.advance(0.05);
    ctx.input.release('KeyE');
    __dao.advance(0.25);
    sale.coin.push(S.player.coin); sale.treasury.push(S.treasury); sale.total.push(H.sim.snapshot().coinTotal);
    H.parkPlayer();
    H.time(9 * 60 + 40);
    H.until(() => false, 30, 2);
    ctx.village.hud.ledgerOpen = true;
    __dao.advance(0.2);
    const s = H.sim.snapshot();
    return { sale, clock: s.clock, day: s.day, treasury: s.treasury, wallets: s.walletsTotal, player: s.playerCoin, total: s.coinTotal, expected: s.coinExpected, goodsBalanced: s.goodsBalanced, wants: s.wants.length, jobs: s.jobs.length };
  },
  'v15-cave-entrance': () => {
    const { ctx } = __dao;
    ctx.village.hud.ledgerOpen = false;
    const cave = H.rt.manifest.cave;
    const m = cave.mouth;
    H.cam(H.V(m.x - 9, m.y + 5.5, m.z + 17), H.V(m.x + 0.5, m.y + 3.5, m.z - 2));
    return { mouth: m, entry: cave.entry, bounds: cave.bounds, clock: ctx.village.hud.clock };
  },
  'v16-cave-grotto-interior': () => {
    const { ctx } = __dao;
    const cave = H.rt.manifest.cave;
    const g = cave.chambers.find((c) => c.id === 'grotto'), camp = cave.chambers.find((c) => c.id === 'camp');
    const gc = H.V(g.center.x + 0.5, g.center.y, g.center.z + 0.5);
    // Stand on the entrance side of the grotto and look across it toward the tunnel to the camp.
    const away = H.V(gc.x - (camp.center.x + 0.5), 0, gc.z - (camp.center.z + 0.5)).normalize();
    const target = gc.clone().addScaledVector(away, -g.rx * 0.5).add(H.V(0, 2.2, 0));
    const cands = [];
    for (const d of [0.55, 0.4, 0.7, 0.25]) for (const sd of [0, 2, -2, 4, -4]) for (const h of [2.4, 3.2])
      cands.push(gc.clone().addScaledVector(away, g.rx * d).add(H.V(-away.z * sd, h, away.x * sd)));
    const eye = cands.find((c) => H.roomy(c, 2) && H.sees(c, target)) ?? H.clearEye(target, cands);
    ctx.player.teleport(H.V(128.5, 9, 150.5), 0, 0);
    H.cam(eye, target);
    __dao.advance(1.2);
    return { grotto: g.center, eye: eye.toArray().map(Math.round), target: target.toArray().map(Math.round) };
  },
  'v17-cave-great-hall': () => {
    const cave = H.rt.manifest.cave;
    const hall = cave.chambers.find((c) => c.id === 'hall');
    const c = H.V(hall.center.x + 0.5, hall.center.y, hall.center.z + 0.5);
    const target = c.clone().add(H.V(0, 4, 0));
    const cands = [];
    for (const f of [0.55, 0.45, 0.65, 0.35]) for (let k = 0; k < 16; k++) for (const h of [3.5, 5, 2.5]) {
      const a = Math.PI * 0.25 + (k * Math.PI * 2) / 16;
      cands.push(H.V(c.x + Math.sin(a) * hall.rx * f, c.y + h, c.z + Math.cos(a) * hall.rz * f));
    }
    const eye = cands.find((p) => H.roomy(p, 3) && H.sees(p, target)) ?? cands.find((p) => H.roomy(p, 2) && H.sees(p, target)) ?? H.clearEye(target, cands);
    H.cam(eye, target);
    __dao.advance(1.2);
    return { hall: hall.center, skylight: cave.skylight, eye: eye.toArray().map(Math.round) };
  },
  'v18-region-night': () => {
    const { ctx } = __dao;
    H.parkPlayer();
    H.time(21 * 60 + 30);
    H.until(() => false, 8, 2);
    H.cam(H.V(62, 88, 252), H.V(140, 4, 122));
    return { clock: ctx.village.hud.clock, night: ctx.game.isNight, asleep: H.sim.state.villagers.filter((v) => v.action === 'sleep').length };
  },
  'v19-village-night-lanterns': () => {
    const { ctx } = __dao;
    H.cam(H.V(150, 30, 172), H.V(126, 9, 122));
    const guards = H.ids('guard');
    return { clock: ctx.village.hud.clock, guards: guards.map((g) => H.report(g)), lanterns: ctx.voxel.debugStats().lanterns };
  },
  'v20-night-guard-patrol': () => {
    const { ctx } = __dao;
    const guards = H.ids('guard');
    const awake = (g) => !['sleep', 'ko', 'eat', 'rest'].includes(H.sim.state.villagers[g].action);
    const outdoors = (g) => { const q = H.pos(g); return ctx.world.surfaceY(q.x, q.z) <= q.y + 0.6; };
    const onRound = (g) => awake(g) && H.actor(g).body.moving && outdoors(g);
    const t = H.until(() => guards.some(onRound), 600, 2);
    const i = guards.find(onRound) ?? guards.find((g) => awake(g) && outdoors(g)) ?? guards.find(awake) ?? guards[0];
    const p = H.pos(i), yaw = H.actor(i).body.yaw;
    const fwd = H.V(-Math.sin(yaw), 0, -Math.cos(yaw)), right = H.V(-fwd.z, 0, fwd.x);
    const target = p.clone().add(H.V(0, 1.2, 0));
    const cands = [];
    for (const d of [5, 6.5, 4]) for (const sd of [2.2, -2.2, 3.6, -3.6]) cands.push(p.clone().addScaledVector(fwd, d).addScaledVector(right, sd).add(H.V(0, 1.9, 0)));
    H.cam(H.clearEye(target, cands), target);
    __dao.advance(0.3);
    return { waited: t, guard: H.report(i) };
  },
};

/** Perf probe: CPU cost of a simulation step (no render) and scene weight from a few vantage points. */
const PERF = () => {
  const { ctx } = __dao;
  const dbg = ctx.village.debug;
  H.parkPlayer();
  H.time(10 * 60);
  const measure = (label, eye, target, speed) => {
    dbg.setSpeed(speed);
    ctx.voxel.debugCamera(eye, target);
    __dao.advance(1);
    const times = [];
    let sim = 0, path = 0, npc = 0;
    for (let i = 0; i < 600; i++) {
      const t0 = performance.now();
      __dao.step(1 / 60);
      times.push(performance.now() - t0);
      sim += dbg.runtime.simMs;
      path += dbg.runtime.paths.lastUpdateMs;
      npc += dbg.runtime.npcMs;
    }
    times.sort((a, b) => a - b);
    __dao.render();
    const st = ctx.voxel.debugStats();
    const r3 = (n) => Math.round(n * 1000) / 1000;
    return {
      label, simSpeed: dbg.runtime.speed,
      stepMsAvg: r3(times.reduce((a, b) => a + b, 0) / times.length), stepMsP95: r3(times[Math.floor(times.length * 0.95)]), stepMsMax: r3(times[times.length - 1]),
      simMsAvg: r3(sim / 600), pathMsAvg: r3(path / 600), npcMsAvg: r3(npc / 600),
      drawCalls: st.calls, triangles: st.triangles,
    };
  };
  const out = [
    measure('plaza, ground level, x1', H.V(128, 11, 150), H.V(128, 11, 120), 1),
    measure('village overview, x1', H.V(150, 30, 172), H.V(126, 9, 122), 1),
    measure('whole region from the south-west, x1', H.V(38, 78, 268), H.V(132, 6, 132), 1),
    measure('whole region, x8 fast-forward', H.V(38, 78, 268), H.V(132, 6, 132), 4),
  ];
  dbg.setSpeed(1);
  return {
    note: 'stepMs* = full game step on the CPU (player + combat + village sim + pathfinding + 17 bodies/avatars + voxel upkeep), measured headless. GPU frame time is not measured here (the probe runs on a software renderer); drawCalls/triangles are the portable scene-weight numbers.',
    villagers: dbg.avatars.length, world: [ctx.world.sizeX, ctx.world.sizeY, ctx.world.sizeZ], runs: out, stats: dbg.runtime.stats,
  };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(600000);
  let errors = 0;
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('[console.error]', m.text()); } });
  page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__dao.paused = true; });
  await page.addStyleTag({ content: 'body.freecam .dv-xh,body.freecam .dv-pips,body.freecam .dv-hotbar,body.freecam .dv-vitals,body.freecam .dv-mode,body.freecam .dv-speed,body.freecam .dv-repair{display:none!important}' });
  await page.evaluate(`(${HELPERS.toString()})()`);

  const perfOnly = ONLY && ONLY.length === 1 && ONLY[0] === 'perf';
  if (!perfOnly) {
    for (const [name, scene] of Object.entries(SCENES)) {
      const info = await page.evaluate(`(${scene.toString()})()`);
      await page.waitForTimeout(700); // CSS transitions + a couple of real frames
      if (!ONLY || ONLY.some((o) => name.startsWith(o))) {
        const file = path.join(OUT, `${name}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 86, timeout: 300000 });
        console.log('saved', path.relative(process.cwd(), file), JSON.stringify(info));
      }
    }
  }
  if (!ONLY || ONLY.includes('perf')) {
    const perf = await page.evaluate(`(${PERF.toString()})()`);
    fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(perf, null, 2) + '\n');
    console.log('perf', JSON.stringify(perf, null, 1));
  }
  console.log(errors ? `${errors} page error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
