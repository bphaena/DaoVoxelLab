/**
 * Milestone 1 · Step 2 ("Put 'em up") + Step 2.5 (combat feel, scale, guard pursuit) screenshots
 * + perf probe.
 *
 *   npm run dev                                   # in one terminal
 *   node scripts/combat-shots.cjs                 # all scenes -> docs/screenshots/combat/
 *   node scripts/combat-shots.cjs <url> c01,c11   # only some
 *   node scripts/combat-shots.cjs <url> perf      # perf probe only -> docs/screenshots/combat/perf.json
 *
 * Every scene starts from a fresh page (fights leave the world in very different states) and is
 * staged through window.__dao with the game paused and stepped deterministically.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5173/?shot=1';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'combat');
const onlyArg = process.argv[2] && !process.argv[2].startsWith('http') ? process.argv[2] : process.argv[3];
const ONLY = onlyArg ? onlyArg.split(',') : null;

/** Installed once per page: staging helpers shared by every scene. */
const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const r1 = (n) => Math.round(n * 10) / 10;
  const H = {
    V, r1,
    get rt() { return dbg.runtime; },
    get sim() { return dbg.runtime.sim; },
    get S() { return dbg.runtime.sim.state; },
    get me() { return ctx.player.state.position; },
    time(mod) {
      dbg.skipTo(mod);
      __dao.advance(0.05);
      ctx.voxel.finishDayNightTransition();
    },
    /** The player is a stunt double here: never dies, never runs dry. */
    top() {
      const s = ctx.player.state;
      if (s.hp < 70) ctx.player.heal(999);
      s.qi = Math.max(s.qi, 80);
    },
    /** Step frame by frame until pred() holds. `each` runs before every frame. Returns seconds, -1 on timeout. */
    until(pred, maxSeconds = 60, each) {
      let t = 0;
      while (t < maxSeconds) {
        if (pred()) return r1(t);
        H.top();
        if (each) each();
        __dao.step(1 / 60);
        t += 1 / 60;
      }
      return pred() ? r1(t) : -1;
    },
    run(seconds, each) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        H.top();
        if (each) each();
        __dao.step(1 / 60);
      }
    },
    /** Yaw / pitch that put `p` on the crosshair (optionally swung `side` radians off it). */
    look(p, side = 0, up = 0) {
      const e = ctx.player.state.eyePosition();
      const d = V(p.x - e.x, p.y - e.y, p.z - e.z).normalize();
      ctx.player.setLook(Math.atan2(-d.x, -d.z) + side, Math.asin(Math.max(-0.99, Math.min(0.99, d.y))) + up);
      ctx.player.faceLook(1); // squared up to the target, as a fighting player is
    },
    /** A spot `dist` from the Dojo Master on the open (courtyard-centre) side, so the camera has room. */
    dojoSpot(dist) {
      const f = dbg.dojo.feet, c = ctx.voxel.landmarks.dojoCenter;
      const d = V(c.x - f.x, 0, c.z - f.z).normalize();
      return V(f.x + d.x * dist, f.y, f.z + d.z * dist);
    },
    stand(pos, lookAt, side = 0) {
      ctx.input.releaseAll();
      ctx.player.teleport(pos, 0, 0);
      if (lookAt) H.look(lookAt, side);
    },
    /** Hand the lens back to the game (over-the-shoulder, full HUD). */
    play() {
      document.body.classList.remove('freecam');
      ctx.voxel.debugCamera(null);
      ctx.voxel.finishDayNightTransition();
      __dao.render();
    },
    cam(eye, target) {
      document.body.classList.add('freecam');
      ctx.voxel.debugCamera(eye, target);
      ctx.voxel.finishDayNightTransition();
      __dao.render();
    },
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
    /** First candidate eye with elbow room and a clear line to every one of `targets`. */
    clearEye(targets, candidates, slack = 0.9) {
      const all = Array.isArray(targets) ? targets : [targets];
      for (const r of [2, 1, 0]) for (const c of candidates) {
        const free = r ? H.roomy(c, r) : !ctx.world.isSolid(Math.floor(c.x), Math.floor(c.y), Math.floor(c.z));
        if (free && all.every((t) => H.sees(c, t, slack))) return c;
      }
      for (const c of candidates) if (H.roomy(c, 1) && H.sees(c, all[0])) return c;
      return candidates[0];
    },
    ring(center, radii, heights, n = 16, start = 0) {
      const out = [];
      for (const radius of radii) for (const h of heights) for (let k = 0; k < n; k++) {
        const a = start + (k * Math.PI * 2) / n;
        out.push(V(center.x + Math.sin(a) * radius, center.y + h, center.z + Math.cos(a) * radius));
      }
      return out;
    },
    /**
     * Stand `dist` from `target` on whichever side gives the over-the-shoulder game camera a clear
     * view of both the player and the target (courtyards and caves are full of pillars).
     */
    gameStand(target, dist, side = 0.22, lift = 1.25) {
      const chest = target.clone().add(V(0, lift, 0));
      let best = null;
      for (let i = 0; i < 24 && !best; i++) {
        const a = (i / 24) * Math.PI * 2;
        const d = V(Math.sin(a), 0, Math.cos(a));
        const f = H.feet(target.x + d.x * dist, target.z + d.z * dist);
        if (!f || Math.abs(f.y - target.y) > 1.1) continue;
        const me = V(f.x, f.y + 1.2, f.z);
        // Where the rig will put the lens: behind, above and a little to the right of the player.
        const lens = V(f.x + d.x * 4.4 - d.z * 1.1, f.y + 2.5, f.z + d.z * 4.4 + d.x * 1.1);
        if (H.roomy(lens, 1) && H.sees(lens, me, 0.5) && H.sees(lens, chest, 0.5) && H.sees(me, chest, 0.5)) best = f;
      }
      const at = best ?? H.feet(target.x, target.z + dist);
      H.stand(at, chest, side);
      return { clear: !!best, at: [at.x, at.y, at.z].map(r1) };
    },
    /** A spectator's view of two things at once, from the side. */
    sideOn(a, b, dist, height, lift = 1.2) {
      const mid = a.clone().add(b).multiplyScalar(0.5).add(V(0, lift, 0));
      const d = V(b.x - a.x, 0, b.z - a.z);
      if (d.lengthSq() < 0.01) d.set(1, 0, 0);
      d.normalize();
      const perp = V(-d.z, 0, d.x);
      const cands = [];
      for (const k of [1, 0.8, 1.3, 0.6]) for (const s of [1, -1]) for (const h of [height, height + 1.5, height - 0.8]) for (const skew of [0.25, -0.25, 0])
        cands.push(mid.clone().addScaledVector(perp, s * dist * k).addScaledVector(d, skew * dist).add(V(0, h, 0)));
      // Heads, chests and knees of both, right up to the body: no waist-high wall in the way.
      const pts = [mid];
      for (const q of [a, b]) for (const h of [1.5, 1.0, 0.45]) pts.push(q.clone().add(V(0, h, 0)));
      let eye = null;
      for (const r of [2, 1]) for (const c of cands) if (!eye && H.roomy(c, r) && pts.every((t) => H.sees(c, t, 0.4))) eye = c;
      eye = eye ?? H.clearEye(pts.slice(0, 1).concat([a.clone().add(V(0, 1.2, 0)), b.clone().add(V(0, 1.2, 0))]), cands);
      H.cam(eye, mid);
      return eye.toArray().map(r1);
    },
    feet(x, z) {
      const g = dbg.runtime.ground(x, z);
      return V(g.x + 0.5, g.y, g.z + 0.5);
    },
    place(id) { return dbg.runtime.sim.layout.places.find((p) => p.id === id); },
    chamber(id) { return dbg.runtime.manifest.cave.chambers.find((c) => c.id === id); },
    mobs(...kinds) { return dbg.monsters.mobs.filter((m) => m.alive && (!kinds.length || kinds.includes(m.kind))); },
    nearest(list, p = ctx.player.state.position) {
      let best = null, bd = 1e9;
      for (const m of list) {
        const d = m.position.distanceTo(p);
        if (d < bd) (bd = d), (best = m);
      }
      return best;
    },
    guards() { return dbg.guards.rigs; },
    gpos(r) { const p = r.actor.body.position; return V(p.x, p.y, p.z); },
    blast(x, y, z, radius = 3) {
      const at = V(x, y, z);
      const rec = ctx.voxel.explode(at, radius, {});
      ctx.events.emit('explosion', { position: at, radius, removed: rec.length, source: 'player' });
      return rec.length;
    },
    /** Three blasts on the inn wall in front of witnesses: the village turns hostile. */
    wanted() {
      const pl = H.place('inn');
      const log = [];
      for (const dx of [0, 4, -4]) {
        let z = pl.z;
        while (z < pl.z + 14 && ctx.world.isSolid(pl.x + dx, 11, z + 1) === ctx.world.isSolid(pl.x + dx, 11, z)) z++;
        log.push(H.blast(pl.x + dx, 11, z + 0.5));
        H.run(0.6);
      }
      return { blasts: log, level: H.S.crime.level, heat: H.S.crime.heat };
    },
    /** Day guards only (the night guard is asleep by day). */
    awakeGuards() { return H.guards().filter((r) => !['sleep', 'ko'].includes(H.S.villagers[r.actor.vid].action)); },
    unlock() { ctx.tuning.unlockAllSkills = 1; __dao.step(1 / 60); },
    /** A duel for the camera: every guard but `rig` sits this one out (knocked down, off the roofs). */
    onlyGuard(rig) {
      for (const r of H.guards()) if (r !== rig) H.S.villagers[r.actor.vid].koMinutes = 600;
      __dao.step(1 / 60);
    },
    /** Solid voxels in the box of half-size `r` around `c`: the proof that a move carved nothing. */
    solids(c, r = 8, ry = r) {
      let n = 0;
      const cx = Math.floor(c.x), cy = Math.floor(c.y), cz = Math.floor(c.z);
      for (let y = cy - ry; y <= cy + ry; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++)
        if (ctx.world.isSolid(x, y, z)) n++;
      return n;
    },
    /**
     * Stand `dist` from the inn's street wall, squared up to a plain stretch of it (no post, no
     * door in the way). Returns the point on the wall the blade will meet.
     */
    faceWall(dist = 2.2) {
      const pl = H.place('inn');
      let z = pl.z;
      while (z < pl.z + 14 && ctx.world.isSolid(pl.x, 11, z + 1) === ctx.world.isSolid(pl.x, 11, z)) z++;
      let best = null;
      for (const dx of [0, 2, -2, 3, -3, 4, -4, 5, -5, 1, -1, 6, -6, 7, -7]) {
        const x = pl.x + dx + 0.5;
        const g = dbg.runtime.ground(x, z + 7);
        const hit = ctx.world.raycast(x, g.y + 1.15, g.z + 0.5, 0, 0, -1, 14);
        if (!hit) continue;
        // A wall, not a lamp post: solid all round the hit, and open ground between it and us.
        let wall = true;
        for (const ox of [-1, 0, 1]) for (const oy of [-1, 0, 1, 2]) if (!ctx.world.isSolid(hit.x + ox, hit.y + oy, hit.z)) wall = false;
        // ...with nothing standing beside the fighter that would fill the picture.
        const open = H.roomy(V(x + 3, g.y + 2.5, hit.pz + dist + 1.5), 1) && H.roomy(V(x - 3, g.y + 2.5, hit.pz + dist + 1.5), 1);
        if (!wall) continue;
        const score = (open ? 100 : 0) - hit.pz;
        if (!best || score > best.score) best = { x, hit, y: g.y, score, open };
      }
      if (!best) return null;
      const wall = V(best.x, best.y + 1.25, best.hit.pz);
      H.stand(V(best.x, best.y, best.hit.pz + dist), wall);
      return wall;
    },
    /** Two flat rooftops with a real street between them: Roof A to draw a guard up, Roof B to run to. */
    roofPair() {
      const roofs = H.roofs();
      let pair = null;
      const street = (a, b, d) => {
        let n = 0;
        for (let k = 1; k < d; k++) if (ctx.world.surfaceY(Math.round(a.x + ((b.x - a.x) * k) / d), Math.round(a.z + ((b.z - a.z) * k) / d)) <= 10) n++;
        return n;
      };
      for (const a of roofs) for (const b of roofs) {
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 10 || d > 16.5 || Math.abs(a.y - b.y) > 3) continue;
        const gap = street(a, b, Math.round(d));
        // Widest street first, then the shortest hop across it (both standing near their eaves).
        if (gap >= 5 && (!pair || gap > pair.street || (gap === pair.street && d < pair.d))) pair = { a, b, d, street: gap };
      }
      return pair;
    },
    /** Flat rooftops (a 3x3 of level cells well above the street), for rooftop chases. */
    roofs(x0 = 104, x1 = 154, z0 = 104, z1 = 154) {
      const out = [];
      for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) {
        const y = ctx.world.surfaceY(x, z);
        if (y < 14 || y > 22) continue;
        let flat = true;
        for (let dz = -1; dz <= 1 && flat; dz++) for (let dx = -1; dx <= 1 && flat; dx++) if (Math.abs(ctx.world.surfaceY(x + dx, z + dz) - y) > 1) flat = false;
        if (flat) out.push({ x, y, z });
      }
      return out;
    },
    hud() {
      const h = ctx.village.hud;
      return { clock: h.clock, alarm: H.S.crime.level, raid: h.alert ? h.alert.label : null, gear: h.gear, prompt: h.prompt, hp: Math.round(ctx.player.state.hp) };
    },
    /** Stand at the mouth-side edge of a chamber, looking in. */
    enter(id, inset = 0.6) {
      const cave = dbg.runtime.manifest.cave;
      const order = ['grotto', 'camp', 'hall'];
      const c = H.chamber(id);
      const prev = order.indexOf(id) > 0 ? H.chamber(order[order.indexOf(id) - 1]).center : cave.entry;
      const centre = V(c.center.x + 0.5, c.center.y, c.center.z + 0.5);
      const from = V(prev.x + 0.5 - centre.x, 0, prev.z + 0.5 - centre.z).normalize();
      for (const k of [inset, inset - 0.15, inset - 0.3, inset + 0.15, 0.2, 0]) {
        const x = centre.x + from.x * c.rx * k, z = centre.z + from.z * c.rz * k;
        const g = dbg.runtime.ground(x, z);
        if (Math.abs(g.y - c.center.y) <= 3 && Math.hypot(g.x - x, g.z - z) < 3) {
          H.stand(V(g.x + 0.5, g.y, g.z + 0.5), centre.clone().add(V(0, 1.4, 0)));
          return centre;
        }
      }
      H.stand(centre, centre.clone().add(V(0, 1.4, -4)));
      return centre;
    },
  };
  window.H = H;
  ctx.input.releaseAll();
  return true;
};

// Each scene runs inside a fresh page and returns a small diagnostics object.
const SCENES = {
  // ------------------------------------------------------------------ guards
  'c01-guards-wanted-spear-thrust': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    const crime = H.wanted();
    let rig = null;
    const aim = () => {
      const g = H.awakeGuards().sort((a, b) => H.gpos(a).distanceTo(H.me) - H.gpos(b).distanceTo(H.me))[0];
      if (g) H.look(H.gpos(g).add(H.V(0, 1.3, 0)));
    };
    // Two thirds of the way through the wind-up: spear drawn back, the tell at its brightest.
    const t = H.until(() => {
      rig = H.awakeGuards().find((r) => r.brain.state === 'thrust' && r.brain.timer <= 0.2 && H.gpos(r).distanceTo(H.me) < 3.2);
      return !!rig;
    }, 60, aim);
    const eye = H.sideOn(H.me.clone(), rig ? H.gpos(rig) : H.me.clone(), 5.2, 0.5, 1.1);
    return { crime, waited: t, engaged: ctx.village.debug.guards.engaged, state: rig?.brain.state, eye, ...H.hud() };
  },
  'c02-guards-qi-bolt': () => {
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    const crime = H.wanted();
    H.stand(H.V(128.5, 9, 150.5));
    let rig = null;
    const chest = (p) => p.clone().add(H.V(0, 1.2, 0));
    const t = H.until(() => {
      rig = H.awakeGuards().find((r) => r.brain.state === 'bolt' && H.gpos(r).distanceTo(H.me) > 7 && H.gpos(r).distanceTo(H.me) < 20 && H.sees(chest(H.gpos(r)), chest(H.me)));
      return !!rig;
    }, 60, () => rig || H.awakeGuards()[0] && H.look(chest(H.gpos(H.awakeGuards()[0]))));
    // Let the telegraph finish and the bolt travel part of the way.
    const t2 = H.until(() => rig && rig.brain.state !== 'bolt', 2);
    H.run(0.14);
    const g = rig ? H.gpos(rig) : H.me.clone();
    const me = H.me.clone();
    const mid = me.clone().add(g).multiplyScalar(0.5).add(H.V(0, 1.2, 0));
    const along = (k) => me.clone().lerp(g, k).add(H.V(0, 1.2, 0));
    const span = g.distanceTo(me);
    const eyeV = H.clearEye([mid, chest(g), chest(me), g.clone().add(H.V(0, 0.3, 0)), along(0.25), along(0.75)],
      H.ring(mid, [span * 0.75, span * 0.9, span * 0.6, span * 1.1], [2.2, 3.6, 5.5], 20, 0.3));
    H.cam(eyeV, mid);
    return { crime, waited: t, fired: t2, dist: H.r1(span), eye: eyeV.toArray().map(H.r1), ...H.hud() };
  },
  'c03-guard-qinggong-rooftop-leap': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    const crime = H.wanted();
    H.run(4);
    // The tallest roof near the plaza: "they can't reach me up here".
    let best = null;
    for (let x = 110; x < 150; x++) for (let z = 110; z < 150; z++) {
      const y = ctx.world.surfaceY(x, z);
      if (y >= 15 && y < 22 && (!best || y > best.y)) best = { x, y, z };
    }
    H.stand(H.V(best.x + 0.5, best.y + 1, best.z + 0.5));
    let rig = null;
    const t = H.until(() => {
      // The leap is a 0.4 s qinggong arc from the street to the roof.
      rig = H.awakeGuards().find((r) => r.actor.body.hopT < r.actor.body.hopDur && r.actor.body.position.y > 14 && r.actor.body.hopFrom.y < 12);
      return !!rig;
    }, 60);
    H.run(0.17);
    const b = rig?.actor.body;
    const from = b ? H.V(b.hopFrom.x, b.hopFrom.y, b.hopFrom.z) : H.me.clone();
    const air = b ? H.V(b.renderPosition.x, b.renderPosition.y, b.renderPosition.z) : from;
    // From the street, looking up the wall: the guard in mid-air between the ground and the roof edge.
    const mid = air.clone().add(H.me).multiplyScalar(0.5);
    const out = H.V(from.x - H.me.x, 0, from.z - H.me.z).normalize();
    const perp = H.V(-out.z, 0, out.x);
    const cands = [];
    for (const k of [9, 11, 7, 13]) for (const s of [1, -1]) for (const h of [1.6, 3, 5]) for (const back of [0.6, 0.3, 0.9])
      cands.push(from.clone().addScaledVector(perp, s * k).addScaledVector(out, back * k * 0.5).add(H.V(0, h, 0)));
    const eyeV = H.clearEye([air.clone().add(H.V(0, 1, 0)), H.me.clone().add(H.V(0, 1.2, 0)), from.clone().add(H.V(0, 1, 0))], cands);
    H.cam(eyeV, mid);
    const eye = eyeV.toArray().map(H.r1);
    return { crime, roof: best, waited: t, from: from.toArray().map(H.r1), to: b ? [b.position.x, b.position.y, b.position.z].map(H.r1) : null, eye, ...H.hud() };
  },
  'c04-gold-parry-staggers-the-guard': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    const crime = H.wanted();
    let rig = null;
    const aim = () => {
      const g = H.awakeGuards().sort((a, b) => H.gpos(a).distanceTo(H.me) - H.gpos(b).distanceTo(H.me))[0];
      if (g) H.look(H.gpos(g).add(H.V(0, 1.3, 0)));
    };
    // Raise the shield in the last tenth of his telegraph: a GOLD parry.
    const t = H.until(() => {
      rig = H.awakeGuards().find((r) => r.brain.state === 'thrust' && r.brain.timer <= 0.1 && H.gpos(r).distanceTo(H.me) < 3);
      return !!rig;
    }, 60, aim);
    ctx.combat.setShield(true);
    const t2 = H.until(() => rig && rig.brain.state === 'stagger', 1, aim);
    H.run(0.1, aim);
    const eye = H.sideOn(H.me.clone(), rig ? H.gpos(rig) : H.me.clone(), 5.6, 0.7, 1.1);
    return { crime, waited: t, parried: t2, state: rig?.brain.state, shield: ctx.player.state.shieldActive, eye, ...H.hud() };
  },

  // ------------------------------------------------------------------ raids
  'c05-raid-pack-leaves-the-cave': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 150.5));
    const ok = ctx.village.debug.summonRaid();
    const mouth = H.rt.manifest.cave.mouth;
    const far = () => H.mobs().filter((m) => m.raid);
    const t = H.until(() => far().length > 0 && far().every((m) => Math.hypot(m.position.x - mouth.x, m.position.z - mouth.z) > 9), 40);
    const pack = far();
    const c = pack.reduce((a, m) => a.add(m.position), H.V(0, 0, 0)).multiplyScalar(1 / Math.max(1, pack.length));
    const lead = pack.slice().sort((a, b) => b.position.z - a.position.z)[0]?.position ?? c;
    const cands = H.ring(c, [9, 11, 7], [3, 4.5, 2], 16, Math.PI * 0.75).filter((p) => p.z > c.z + 2);
    const eye = H.clearEye([c.clone().add(H.V(0, 1, 0)), lead.clone().add(H.V(0, 1, 0))], cands);
    H.cam(eye, c.clone().add(H.V(0, 1.2, 0)));
    return { ok, waited: t, pack: pack.map((m) => `${m.kind}${m.runner ? '(runner)' : ''}`), eye: eye.toArray().map(H.r1), ...H.hud() };
  },
  'c06-raid-guards-defend-the-food': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 150.5));
    const ok = ctx.village.debug.summonRaid();
    const raiders = () => H.mobs().filter((m) => m.raid);
    const close = () => {
      for (const r of H.awakeGuards()) for (const m of raiders()) if (H.gpos(r).distanceTo(m.position) < 3.2 && (r.brain.state === 'thrust' || r.brain.state === 'recover')) return [r, m];
      return null;
    };
    const t = H.until(() => !!close(), 150);
    const pair = close();
    const g = pair ? H.gpos(pair[0]) : H.V(128, 9, 178), m = pair ? pair[1].position.clone() : H.V(130, 9, 180);
    const eye = H.sideOn(g, m, 6, 1.2);
    return { ok, waited: t, raiders: raiders().map((x) => `${x.kind}:${Math.round(x.hp)}`), engaged: ctx.village.debug.guards.engaged, eye, ...H.hud() };
  },
  'c07-raid-wide-at-the-gate': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 150.5));
    const ok = ctx.village.debug.summonRaid();
    const raiders = () => H.mobs().filter((m) => m.raid);
    const fights = () => H.awakeGuards().filter((r) => raiders().some((m) => H.gpos(r).distanceTo(m.position) < 6)).length;
    // The brawl: the fighters (either side) within a few strides of the first guard to close.
    const near = (o) => raiders().filter((m) => m.kind !== 'mini' && m.position.distanceTo(o) < 8);
    const brawl = () => {
      // The guard with the most raiders around him is the middle of it.
      const lead = H.awakeGuards().map((r) => [r, near(H.gpos(r)).length]).sort((a, b) => b[1] - a[1])[0];
      if (!lead || lead[1] < 1) return [];
      const o = H.gpos(lead[0]);
      return near(o).map((m) => m.position.clone()).concat(H.awakeGuards().map((r) => H.gpos(r)).filter((p) => p.distanceTo(o) < 8));
    };
    const foes = () => { const l = H.awakeGuards().map((r) => near(H.gpos(r)).length); return Math.max(0, ...l); };
    // Hold out a few seconds for a big knot of fighters, then settle for whatever is going on.
    let clock = 0;
    const t = H.until(() => {
      clock += 1 / 60;
      const n = brawl().length, f = fights();
      return (foes() >= 3 && n >= 5) || (clock > 22 && foes() >= 2 && n >= 4) || (clock > 30 && foes() >= 2 && f >= 1);
    }, 90);
    const t1 = clock;
    const pts = brawl();
    const c = pts.reduce((a, p) => a.add(p), H.V(0, 0, 0)).multiplyScalar(1 / Math.max(1, pts.length));
    const target = c.clone().add(H.V(0, 1.2, 0));
    const chests = pts.map((p) => p.clone().add(H.V(0, 1.2, 0)));
    const ringC = H.ring(c, [8, 9.5, 7, 11], [3.4, 4.6, 6], 16, 0.4);
    const eye = ringC.map((e) => [e, chests.filter((p) => H.sees(e, p)).length - (H.roomy(e, 1) ? 0 : 99)]).sort((a, b) => b[1] - a[1])[0][0];
    H.cam(eye, target);
    return { ok, waited: t, fallback: H.r1(t1), fights: fights(), foes: foes(), shown: raiders().filter((m) => m.view.root.visible && m.position.distanceTo(c) < 9).map((m) => m.kind), raiders: raiders().length, seen: chests.filter((p) => H.sees(eye, p)).length, of: chests.length, centre: c.toArray().map(Math.round), eye: eye.toArray().map(H.r1), ...H.hud() };
  },
  'c08-raid-player-joins-the-defence': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 150.5));
    H.unlock();
    const ok = ctx.village.debug.summonRaid();
    const raiders = () => H.mobs().filter((m) => m.raid);
    const t = H.until(() => H.awakeGuards().some((r) => raiders().some((m) => H.gpos(r).distanceTo(m.position) < 5)), 150);
    const m = H.nearest(raiders(), H.gpos(H.awakeGuards()[0]));
    const to = m ? m.position.clone() : H.V(128, 9, 178);
    // Arrive from the village side, seven paces out, and send a crescent wave down the lane.
    const from = H.feet(to.x - 1, to.z - 7);
    H.stand(from, to.clone().add(H.V(0, 1, 0)), 0.2);
    H.play();
    const aim = () => m && m.alive && H.look(m.position.clone().add(H.V(0, 1, 0)), 0.2);
    H.run(0.3, aim);
    const cast = ctx.combat.castSkill(1);
    H.run(0.16, aim);
    return { ok, waited: t, cast, target: m?.kind, dist: H.r1(to.distanceTo(H.me)), ...H.hud() };
  },

  // ------------------------------------------------------------------ cave
  'c09-cave-grotto-slimes': () => {
    H.time(10 * 60);
    H.enter('grotto', 0.3);
    H.play();
    const slimes = () => H.mobs('slime');
    const aim = () => { const s = H.nearest(slimes()); if (s) H.look(s.position.clone().add(H.V(0, 0.6, 0)), 0.1); };
    const t = H.until(() => slimes().filter((s) => s.position.distanceTo(H.me) < 9).length >= 3 && slimes().some((s) => s.slime.state === 'air' && s.position.distanceTo(H.me) < 6 && s.position.distanceTo(H.me) > 2.5), 30, aim);
    return { waited: t, slimes: slimes().map((s) => `${s.slime.state}@${H.r1(s.position.distanceTo(H.me))}`), ...H.hud() };
  },
  'c10-slime-split-and-voxel-drops': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const centre = H.enter('grotto', 0.4);
    const slimes = () => H.mobs('slime');
    H.until(() => slimes().filter((s) => s.position.distanceTo(H.me) < 8).length >= 2, 20);
    const hit = slimes().sort((a, b) => a.position.distanceTo(H.me) - b.position.distanceTo(H.me)).slice(0, 2);
    const at = hit[0].position.clone();
    for (const s of hit) s.takeDamage(45, { source: 'player' });
    for (const s of slimes()) s.takeDamage(999, {}); // the rest are cleared off-camera, so the frame is about the split
    // The three kinds of drop side by side (slimes alone only ever leave a shard or nothing).
    const P = ctx.village.debug.pickups;
    const me = H.me.clone();
    const away = H.V(at.x - me.x, 0, at.z - me.z).normalize();
    const row = at.clone().addScaledVector(away, 1.5);
    const sideV = H.V(-away.z, 0, away.x);
    P.drop({ x: row.x - sideV.x * 1.6, y: at.y + 0.4, z: row.z - sideV.z * 1.6 }, 'ore', 2);
    P.drop({ x: row.x, y: at.y + 0.4, z: row.z }, 'shard', 1);
    P.drop({ x: row.x + sideV.x * 1.6, y: at.y + 0.4, z: row.z + sideV.z * 1.6 }, 'core', 1);
    // Step back out of magnet range (monsters only draw while the player is in the cave).
    H.stand(H.feet(at.x - away.x * 7, at.z - away.z * 7), at);
    H.run(1.1);
    const minis = H.mobs('mini');
    const pts = minis.map((m) => m.position.clone().add(H.V(0, 0.4, 0)));
    const target = row.clone().add(H.V(0, 0.6, 0));
    const eye = H.clearEye([target, ...pts], H.ring(row, [4.5, 5.5, 3.6], [1.8, 2.6, 1.2], 16));
    H.cam(eye, target);
    return { killed: hit.length, minis: minis.length, minisSeen: pts.filter((p) => H.sees(eye, p)).length, pickups: P.list?.length ?? null, centre: centre.toArray().map(Math.round), eye: eye.toArray().map(H.r1), ...H.hud() };
  },
  'c11-goblin-raider-camp': () => {
    H.time(10 * 60);
    const centre = H.enter('camp', 0.95);
    const c = H.chamber('camp');
    H.run(0.35); // they have just noticed the intruder in the tunnel mouth
    const gob = H.mobs('goblin'), sl = H.mobs('slinger');
    const pts = sl.concat(gob).map((m) => m.position.clone().add(H.V(0, 1, 0)));
    const target = centre.clone().add(H.V(0, 2, 0));
    const cands = H.ring(centre, [c.rx * 0.7, c.rx * 0.55, c.rx * 0.85, c.rx * 0.4], [3.2, 4.4, 2.2], 20);
    const eye = cands.filter((e) => H.roomy(e, 1)).map((e) => [e, pts.filter((p) => H.sees(e, p)).length]).sort((a, b) => b[1] - a[1])[0][0];
    H.cam(eye, target);
    return { goblins: gob.length, slingers: sl.map((m) => m.position.toArray().map(Math.round)), perched: sl.filter((m) => m.perch).length, eye: eye.toArray().map(H.r1), seen: pts.filter((p) => H.sees(eye, p)).length, of: pts.length, visible: gob.concat(sl).filter((m) => m.view.root.visible).length };
  },
  'c12-goblin-cleaver-telegraph': () => {
    H.time(10 * 60);
    H.enter('camp', 0.6);
    const gob = () => H.mobs('goblin');
    const keep = H.nearest(gob());
    for (const o of gob()) if (o !== keep) o.takeDamage(999, {});
    H.run(1.2);
    const aim = () => { const g = H.nearest(gob()); if (g) H.look(g.position.clone().add(H.V(0, 1, 0))); };
    let g = null;
    const t = H.until(() => { g = gob().find((m) => m.goblin.state === 'windup' && m.position.distanceTo(H.me) < 3.2); return !!g; }, 40, aim);
    H.run(0.26, aim); // cleaver right back over the shoulder
    const eye = H.sideOn(H.me.clone(), g ? g.position.clone() : H.me.clone(), 4.8, 0.4, 1.0);
    return { waited: t, goblin: g ? { state: g.goblin.state, telegraph: H.r1(g.vs.telegraph), dist: H.r1(g.position.distanceTo(H.me)) } : null, slingers: H.mobs('slinger').map((m) => m.slinger.state), eye, ...H.hud() };
  },
  'c13-ledge-slingers-lob-stones': () => {
    H.time(10 * 60);
    H.enter('camp', 0.45);
    for (const g of H.mobs('goblin')) g.takeDamage(999, { source: 'player' });
    H.run(0.5);
    const sl = () => H.mobs('slinger');
    let s = null;
    const aim = () => { const q = s ?? H.nearest(sl()); if (q) H.look(q.position.clone().add(H.V(0, 0.8, 0))); };
    const t = H.until(() => { s = sl().find((m) => m.slinger.state === 'windup'); return !!s; }, 40, aim);
    const t2 = H.until(() => s && s.slinger.state !== 'windup', 2, aim);
    H.run(0.22, aim);
    const from = s ? s.position.clone() : H.me.clone();
    const eye = H.sideOn(H.me.clone(), from, Math.max(6, from.distanceTo(H.me) * 0.7), 2.2, 1.6);
    return { waited: t, lobbed: t2, perched: sl().filter((m) => m.perch).length, slingerY: H.r1(from.y), meY: H.r1(H.me.y), dist: H.r1(from.distanceTo(H.me)), eye, ...H.hud() };
  },

  // ------------------------------------------------------------------ Stone Guardian
  'c14-stone-guardian-slam-telegraph': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.enter('hall', 0.5);
    H.play();
    const boss = H.mobs('guardian')[0];
    // Just inside the rim of the ring, so the red edge runs across the floor in front of the lens.
    const aim = () => H.look(boss.position.clone().add(H.V(0, 1.9, 0)), 0.3);
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 5.3), boss.position.clone().add(H.V(0, 1.9, 0)), 0.3);
    const t = H.until(() => boss.guardian.state === 'slamWindup', 40, aim);
    const out = H.V(H.me.x - boss.position.x, 0, H.me.z - boss.position.z).normalize();
    H.stand(H.feet(boss.position.x + out.x * 8.2, boss.position.z + out.z * 8.2), boss.position.clone().add(H.V(0, 1.2, 0)), 0.16);
    const aim2 = () => H.look(boss.position.clone().add(H.V(0, 1.2, 0)), 0.16);
    H.until(() => boss.vs.telegraph >= 0.66 || boss.guardian.state !== 'slamWindup', 3, aim2);
    return { waited: t, state: boss.guardian.state, telegraph: H.r1(boss.vs.telegraph), kind: boss.vs.telegraphKind, dist: H.r1(boss.position.distanceTo(H.me)), ringY: H.r1(ctx.village.debug.monsters.ring.position.y), meY: H.r1(H.me.y), ...H.hud() };
  },
  'c15-stone-guardian-slam-ring-from-above': () => {
    H.time(10 * 60);
    H.enter('hall', 0.5);
    const boss = H.mobs('guardian')[0];
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 4.6));
    const t = H.until(() => boss.guardian.state === 'slamWindup' && boss.vs.telegraph >= 0.55, 40);
    const c = boss.position.clone();
    const target = c.clone().add(H.V(0, 1.2, 0));
    const eye = H.clearEye([target, H.me.clone().add(H.V(0, 1, 0))], H.ring(c, [9, 10.5, 7.5], [7, 8.5, 5.5], 16, 0.3));
    H.cam(eye, target);
    return { waited: t, state: boss.guardian.state, telegraph: H.r1(boss.vs.telegraph), eye: eye.toArray().map(H.r1) };
  },
  'c16-stone-guardian-slam-crater': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.enter('hall', 0.5);
    const boss = H.mobs('guardian')[0];
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 4.6));
    H.until(() => boss.guardian.state === 'slamWindup', 40);
    let removed = 0;
    const off = ctx.events.on('explosion', (e) => { if (e.source === 'enemy') removed += e.removed; });
    const t = H.until(() => boss.guardian.state === 'slamRecover', 3);
    H.run(1.9); // the dust has settled: the two bowls are plain to see
    if (typeof off === 'function') off();
    const feet = boss.body.position;
    const fwd = H.V(-Math.sin(boss.body.yaw), 0, -Math.cos(boss.body.yaw));
    const pit = H.V(feet.x + fwd.x * 2.5, feet.y, feet.z + fwd.z * 2.5);
    const target = pit.clone().add(H.V(0, 0.4, 0));
    const cands = [];
    for (const k of [7, 8.5, 6]) for (const h of [5, 6.5, 4]) for (const s of [0.5, -0.5, 0.9, -0.9, 0])
      cands.push(pit.clone().addScaledVector(fwd, k).add(H.V(-fwd.z * s * k, h, fwd.x * s * k)));
    const eye = H.clearEye([target, boss.position.clone()], cands);
    H.cam(eye, target);
    return { slammed: t, state: boss.guardian.state, removed, bossFeetY: H.r1(feet.y), eye: eye.toArray().map(H.r1), hp: Math.round(ctx.player.state.hp) };
  },
  'c17-stone-guardian-orb-volley': () => {
    H.time(10 * 60);
    H.enter('hall', 0.5);
    H.play();
    const boss = H.mobs('guardian')[0];
    const aim = () => H.look(boss.position.clone().add(H.V(0, 2.4, 0)), 0.2);
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 11), boss.position.clone().add(H.V(0, 2.4, 0)), 0.2);
    const t = H.until(() => boss.guardian.state === 'volley', 40, aim);
    H.run(0.8, aim); // first orb nearly here, the second on its way, the last still over its shoulder
    const eye = H.sideOn(H.me.clone(), H.V(boss.body.position.x, boss.body.position.y, boss.body.position.z), 9.5, 1.6, 1.8);
    return { waited: t, state: boss.guardian.state, orbs: boss.vs.orbs, dist: H.r1(boss.position.distanceTo(H.me)), eye, ...H.hud() };
  },
  'c18-stone-guardian-core-exposed': () => {
    H.time(10 * 60);
    H.enter('hall', 0.5);
    const boss = H.mobs('guardian')[0];
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 9), boss.position.clone().add(H.V(0, 2, 0)), 0.14);
    const t = H.until(() => boss.guardian.state === 'watch', 40);
    // Every orb of the volley sent back: the core cracks open.
    for (let i = 0; i < 5; i++) boss.guardian.onOrbReflected();
    H.run(0.5);
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 6.5), boss.position.clone().add(H.V(0, 2, 0)), 0.3);
    H.play();
    H.run(0.25, () => H.look(boss.position.clone().add(H.V(0, 2, 0)), 0.3));
    return { waited: t, state: boss.guardian.state, exposed: boss.vs.exposed, stunned: boss.vs.stunned, ...H.hud() };
  },
  'c19-stone-guardian-phase-two-charge': () => {
    H.time(10 * 60);
    H.enter('hall', 0.5);
    const boss = H.mobs('guardian')[0];
    H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 9));
    H.until(() => boss.guardian.state !== 'dormant', 20);
    boss.takeDamage(boss.hpMax * 0.56, { source: 'player' });
    const hall = H.chamber('hall');
    // Back off to the far wall so it has to come through.
    const dir = H.V(H.me.x - boss.position.x, 0, H.me.z - boss.position.z).normalize();
    H.stand(H.feet(boss.position.x + dir.x * Math.min(17, hall.rz * 0.95), boss.position.z + dir.z * Math.min(17, hall.rz * 0.95)));
    const t = H.until(() => boss.guardian.state === 'charging', 40);
    H.run(0.35);
    const ahead = boss.position.clone().addScaledVector(boss.chargeDir, 7);
    const eye = H.sideOn(boss.position.clone(), ahead, 9, 1.4, 2.2);
    return { waited: t, state: boss.guardian.state, phase: boss.guardian.phase, hp: Math.round(boss.hp), dist: H.r1(boss.position.distanceTo(H.me)), eye };
  },

  // ------------------------------------------------------------------ Dojo Master
  'c20-dojo-master-prompt': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const f = ctx.village.debug.dojo.feet;
    const m = H.V(f.x, f.y, f.z);
    const stand = H.gameStand(m, 2.7);
    H.run(0.6);
    const eye = H.sideOn(H.me.clone(), m, 4.6, 0.5, 1.1);
    return { stand, eye, master: m.toArray().map(H.r1), me: H.me.toArray().map(H.r1), inReach: ctx.village.debug.dojo.inReach(), ...H.hud() };
  },
  'c21-dojo-master-teaching-board': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const f = ctx.village.debug.dojo.feet;
    const m = H.V(f.x, f.y, f.z);
    H.stand(H.dojoSpot(2.6), m.clone().add(H.V(0, 1.25, 0)), 0.22);
    H.play();
    H.run(0.4);
    ctx.village.debug.dojo.open();
    H.run(0.4);
    const b = ctx.village.hud.board;
    return { open: b.open, title: b.title, options: b.options?.map((o) => `${o.label ?? o.title} [${o.tag ?? ''}]`), skills: H.S.player.skills, ...H.hud() };
  },
  'c22-dojo-master-sparring': () => {
    const { ctx } = __dao;
    const dojo = ctx.village.debug.dojo;
    H.time(10 * 60);
    const f = dojo.feet;
    const m0 = H.V(f.x, f.y, f.z);
    const stand = H.gameStand(m0, 4.5);
    H.run(0.3);
    dojo.startSpar();
    const at = () => H.V(dojo.feet.x, dojo.feet.y + 1.25, dojo.feet.z);
    const aim = () => H.look(at(), 0.3);
    const t = H.until(() => dojo.sparring && dojo.brain.state === 'thrust' && dojo.brain.timer < 0.16 && at().distanceTo(H.me) < 3.4, 30, aim);
    const eye = H.sideOn(H.me.clone(), H.V(dojo.feet.x, dojo.feet.y, dojo.feet.z), 5.4, 0.6, 1.1);
    return { waited: t, stand, eye, sparring: dojo.sparring, state: dojo.brain.state, board: ctx.village.hud.board.open, ...H.hud() };
  },

  // ------------------------------------------------------------------ Qi skills
  'c23-skill-qi-shockwave-slam': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.unlock();
    H.enter('grotto', 0.3);
    const slimes = () => H.mobs('slime');
    H.run(0.4);
    // A ring of slimes closing in, none of them on top of the player yet (they would hide the caster).
    const ringed = () => { const d = slimes().map((s) => s.position.distanceTo(H.me)); return d.filter((x) => x < 6.5).length >= 3 && Math.min(...d) > 2.4; };
    if (H.until(ringed, 12) < 0) H.until(() => slimes().filter((s) => s.position.distanceTo(H.me) < 6).length >= 3, 20);
    H.until(() => ctx.player.state.onGround, 2);
    const y0 = H.me.y;
    const at = H.me.clone();
    const solidBefore = H.solids(at, 10, 5);
    let carved = 0;
    const off = ctx.events.on('explosion', (e) => { carved += e.removed; });
    const hpBefore = slimes().concat(H.mobs('mini')).reduce((a, m) => a + m.hp, 0);
    const cast = ctx.combat.castSkill(0);
    let peak = y0;
    H.until(() => { peak = Math.max(peak, H.me.y); return peak > y0 + 0.8 && H.me.y <= y0 + 0.08; }, 3);
    H.run(0.34); // past the hit-stop: the ground wave is near its edge, the cracks glow, the slimes are in the air
    if (typeof off === 'function') off();
    const c = H.me.clone();
    const lifted = H.mobs().filter((m) => m.position.distanceTo(c) < 12 && m.position.y > c.y + 0.6).length;
    const target = c.clone().add(H.V(0, 1.1, 0));
    // Low enough that a slime in the air is seen above the floor, high enough to read the ring.
    const eye = H.clearEye([target, c.clone().add(H.V(0, 1.6, 0))], H.ring(c, [10.5, 9.5, 11.5, 8.5], [4.6, 5.4, 3.8, 6.2], 16, 0.6));
    H.cam(eye, target);
    return {
      cast, floorVoxelsBefore: solidBefore, floorVoxelsAfter: H.solids(at, 10, 5), carved, lifted,
      damageDealt: Math.round(hpBefore - H.mobs().filter((m) => m.kind === 'slime' || m.kind === 'mini').reduce((a, m) => a + m.hp, 0)),
      meY: H.r1(c.y), y0: H.r1(y0), peak: H.r1(peak - y0), slimes: slimes().length, minis: H.mobs('mini').length, cooldown: H.r1(ctx.game.skills.cooldown[0]), eye: eye.toArray().map(H.r1),
    };
  },
  'c24-skill-crescent-sword-wave': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.unlock();
    H.enter('camp', 0.7);
    H.play();
    const gob = () => H.mobs('goblin');
    const aim = () => { const g = H.nearest(gob()); if (g) H.look(g.position.clone().add(H.V(0, 1, 0)), 0.06); };
    const t = H.until(() => gob().some((g) => g.position.distanceTo(H.me) < 9 && g.position.distanceTo(H.me) > 5), 30, aim);
    const cast = ctx.combat.castSkill(1);
    H.run(0.14, aim);
    return { waited: t, cast, cooldown: H.r1(ctx.game.skills.cooldown[1]), nearest: H.r1(H.nearest(gob())?.position.distanceTo(H.me) ?? -1), ...H.hud() };
  },
  'c25-skill-thunder-palm': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.unlock();
    H.enter('camp', 0.6);
    H.play();
    const gob = () => H.mobs('goblin');
    const aim = () => { const g = H.nearest(gob()); if (g) H.look(g.position.clone().add(H.V(0, 1, 0)), 0.3); };
    const t = H.until(() => gob().some((g) => g.position.distanceTo(H.me) < 2.8), 30, aim);
    const cast = ctx.combat.castSkill(2);
    H.run(0.07, aim);
    return { waited: t, cast, cooldown: H.r1(ctx.game.skills.cooldown[2]), ...H.hud() };
  },

  // ------------------------------------------------------------------ step 2.5: feel, scale, pursuit
  'c28-sword-finisher-sparks-off-the-wall': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    // The inn's street wall at arm's length: the whole 3-hit combo lands on it.
    const wall = H.faceWall(2.3);
    if (!wall) return { error: 'no plain wall found' };
    const home = H.me.clone();
    const aim = () => { ctx.player.teleport(home, ctx.player.state.yaw, ctx.player.state.pitch); H.look(wall, 0.0); };
    H.run(0.3, aim);
    const before = H.solids(wall, 7);
    let carved = 0, blasts = 0;
    const off = ctx.events.on('explosion', (e) => { carved += e.removed; blasts++; });
    const fired = [];
    for (let i = 0; i < 3; i++) {
      fired.push(ctx.combat.primaryFire() !== false);
      H.run(i < 2 ? 0.3 : 0.13, aim); // the finisher: its cut glowing on the stone, sparks still flying
    }
    if (typeof off === 'function') off();
    // Along the wall, close to it: the swordsman side-on, and the cut he left lying on the face of the stone.
    const me = H.me.clone();
    const cands = [];
    for (const dx of [4.6, -4.6, 5.6, -5.6, 3.8, -3.8]) for (const h of [1.9, 2.5, 1.4]) for (const dz of [1.3, 1.7, 1.0, 2.1]) cands.push(H.V(wall.x + dx, me.y + h, wall.z + dz));
    const eye = H.clearEye([wall.clone().add(H.V(0, 0, 0.15)), me.clone().add(H.V(0, 1.3, 0)), wall.clone().add(H.V(0, -1, 0.15)), me.clone().add(H.V(0, 0.3, 0))], cands, 0.2);
    H.cam(eye, H.V(wall.x, me.y + 1.25, wall.z + 0.9));
    return { wallAt: wall.toArray().map(H.r1), dist: H.r1(H.me.z - wall.z), fired, eye: eye.toArray().map(H.r1), wallVoxelsBefore: before, wallVoxelsAtImpact: H.solids(wall, 7), carved, blasts, alarm: H.S.crime.level, ...H.hud() };
  },
  'c29-sword-combo-wall-still-whole': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const wall = H.faceWall(2.3);
    if (!wall) return { error: 'no plain wall found' };
    const home = H.me.clone();
    const aim = () => { ctx.player.teleport(home, ctx.player.state.yaw, ctx.player.state.pitch); H.look(wall, 0.0); };
    const before = H.solids(wall, 7);
    let carved = 0;
    const off = ctx.events.on('explosion', (e) => { carved += e.removed; });
    // Four full combos (12 swings, 4 finishers and their waves), then V and Q, into the same wall.
    let swings = 0;
    for (let i = 0; i < 12; i++) { ctx.combat.primaryFire(); swings++; H.run(0.3, aim); }
    H.unlock();
    ctx.combat.castSkill(1); // V crescent wave, point blank
    H.run(0.6, aim);
    ctx.combat.castSkill(2); // Q thunder palm
    H.run(0.5, aim);
    ctx.combat.primaryFire();
    H.run(0.08, aim); // one more cut for the picture
    if (typeof off === 'function') off();
    const after = H.solids(wall, 7);
    // Side-on and close: the swordsman, the blade's arc, and the wall he has been hacking at.
    const me = H.me.clone();
    const mid = H.V(me.x, me.y + 1.3, (me.z + wall.z) / 2);
    const cands = [];
    for (const dx of [5.5, -5.5, 4.5, -4.5, 6.5, -6.5]) for (const h of [1.2, 2, 0.6]) for (const dz of [1.6, 2.6, 0.6]) cands.push(H.V(me.x + dx, me.y + 1.3 + h, me.z + dz));
    const eye = H.clearEye([mid, me.clone().add(H.V(0, 1.3, 0)), wall], cands, 0.6);
    H.cam(eye, mid);
    return { swings, skills: ['V', 'Q'], wallVoxelsBefore: before, wallVoxelsAfter: after, carved, alarm: H.S.crime.level, eye: eye.toArray().map(H.r1) };
  },
  'c30-guard-roof-to-roof-blitz': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    const crime = H.wanted();
    H.run(3);
    const pair = H.roofPair();
    if (!pair) return { error: 'no roof pair' };
    const A = H.V(pair.a.x + 0.5, pair.a.y + 1, pair.a.z + 0.5), B = H.V(pair.b.x + 0.5, pair.b.y + 1, pair.b.z + 0.5);
    H.stand(A);
    // A guard makes it onto Roof A beside the player.
    let rig = null;
    const up = H.until(() => {
      rig = H.awakeGuards().find((r) => !r.actor.body.hopping && Math.abs(r.actor.body.position.y - H.me.y) < 1.6 && H.gpos(r).distanceTo(H.me) < 7);
      return !!rig;
    }, 60);
    if (!rig) return { error: 'no guard reached roof A', crime, A: A.toArray().map(H.r1) };
    H.onlyGuard(rig);
    // "They can't follow me over there": hop to Roof B.
    H.stand(B, H.gpos(rig).add(H.V(0, 1, 0)));
    const leapsBefore = rig.pursuit.leaps;
    const b = rig.actor.body;
    let t = 0, launched = -1, from = null, air = null;
    while (t < 8 && !air) {
      H.top();
      H.look(H.gpos(rig).add(H.V(0, 1, 0)));
      __dao.step(1 / 60);
      t += 1 / 60;
      if (launched < 0 && rig.pursuit.leaps > leapsBefore) { launched = t; from = H.V(b.hopFrom.x, b.hopFrom.y, b.hopFrom.z); }
      // Freeze at the top of the arc, over the street.
      if (launched >= 0 && b.hopT / b.hopDur >= 0.5) air = H.V(b.renderPosition.x, b.renderPosition.y, b.renderPosition.z);
    }
    const to = H.V(b.position.x, b.position.y, b.position.z);
    // (the body is already at its landing spot; the arc is what is still being drawn)
    const lands = launched >= 0 ? H.r1(launched + b.hopDur) : -1;
    const res = { secondsFromPlayersHopToGuardOnRoofB: lands, crime, roofA: pair.a, roofB: pair.b, gap: H.r1(pair.d), streetWidth: pair.street, guardOnRoofAAfter: up, launchedAfter: H.r1(launched), from: from?.toArray().map(H.r1), landsAt: to.toArray().map(H.r1), landsFromPlayer: H.r1(to.distanceTo(H.me)) };
    if (!air) return { ...res, error: 'no leap within 8 s' };
    // Search all round for a lens that sees the whole story: the guard head to toe, open air under
    // him, the roof he left, and the player waiting on the other one. Side-on views first.
    const along = H.V(to.x - from.x, 0, to.z - from.z).normalize();
    const base = Math.atan2(along.x, along.z) + Math.PI / 2;
    const need = [
      air.clone().add(H.V(0, 1.5, 0)), air.clone().add(H.V(0, 0.1, 0)), air.clone().add(H.V(0, -2.5, 0)), air.clone().add(H.V(0, -5, 0)),
      H.me.clone().add(H.V(0, 1.4, 0)), H.me.clone().add(H.V(0, 0.2, 0)), from.clone().add(H.V(0, 0.3, 0)), to.clone().add(H.V(0, 0.3, 0)),
    ];
    let eye = null, bestSeen = -1;
    for (const el of [0.12, 0.25, 0.02, 0.4, 0.55]) for (const r of [10, 12, 14, 17]) for (const da of [0, Math.PI, 0.3, -0.3, Math.PI + 0.3, Math.PI - 0.3, 0.6, -0.6, Math.PI + 0.6, Math.PI - 0.6, 0.9, -0.9, Math.PI + 0.9, Math.PI - 0.9]) {
      const a = base + da;
      const c = H.V(air.x + Math.sin(a) * Math.cos(el) * r, air.y - 1 + Math.sin(el) * r, air.z + Math.cos(a) * Math.cos(el) * r);
      if (!H.roomy(c, 1)) continue;
      const seen = need.filter((q) => H.sees(c, q, 0.3)).length;
      if (seen > bestSeen) (bestSeen = seen), (eye = c);
    }
    H.cam(eye, H.V((air.x + H.me.x) / 2, air.y - 2, (air.z + H.me.z) / 2));
    res.cameraSees = bestSeen + '/' + need.length;
    return { ...res, air: air.toArray().map(H.r1), aboveStreet: H.r1(air.y - ctx.world.surfaceY(Math.floor(air.x), Math.floor(air.z))), eye: eye.toArray().map(H.r1), ...H.hud() };
  },
  'c31-guardian-hall-vaulted-vista': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const centre = H.enter('hall', 0.5);
    const c = H.chamber('hall');
    const boss = H.mobs('guardian')[0];
    // Measure the room as built: floor run through the centre both ways, and the vault above it.
    const air = (x, y, z) => !ctx.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
    const fy = c.center.y + 1.5;
    const span = (dx, dz) => { let n = 0; while (n < 80 && air(centre.x + dx * (n + 1), fy, centre.z + dz * (n + 1))) n++; return n; };
    // Clear height over the arena, measured away from the skylight shaft.
    let vault = 99;
    for (const [ox, oz] of [[3, 4], [-3, 4], [4, -6], [-4, -6], [0, 5]]) {
      let n = 0;
      while (n < 40 && air(centre.x + ox, c.center.y + 0.5 + n, centre.z + oz)) n++;
      vault = Math.min(vault, n);
    }
    const size = { floorX: span(1, 0) + span(-1, 0) + 1, floorZ: span(0, 1) + span(0, -1) + 1, vault, rx: c.rx, rz: c.rz };
    // The player on the arena, the Guardian just woken on its dais at the far end.
    const b0 = boss.position.clone();
    const away = H.V(centre.x - b0.x, 0, centre.z - b0.z).normalize();
    const me = H.V(Math.floor(b0.x + away.x * 21.5) + 0.5, c.center.y, Math.floor(b0.z + away.z * 21.5) + 0.5);
    H.stand(me, b0.clone().add(H.V(0, 2, 0)));
    const aim = () => { ctx.player.teleport(me, ctx.player.state.yaw, 0); H.look(boss.position.clone().add(H.V(0, 2, 0))); };
    const woke = H.until(() => boss.guardian.state !== 'dormant', 4, aim);
    H.run(0.7, aim);
    // From the back of the hall, a little above head height: floor, pillars, dais, vault.
    const side = H.V(-away.z, 0, away.x);
    const cands = [];
    for (const k of [10, 8.5, 11.5, 7, 13]) for (const h of [3.4, 4.2, 2.6, 5]) for (const sx of [2.5, -2.5, 4, -4, 0])
      cands.push(me.clone().addScaledVector(away, k).addScaledVector(side, sx).add(H.V(0, h, 0)));
    const tgt = me.clone().add(boss.position).multiplyScalar(0.5).add(H.V(0, 4.4, 0));
    const eye = H.clearEye([tgt, me.clone().add(H.V(0, 1.4, 0)), me.clone().add(H.V(0, 0.3, 0)), boss.position.clone().add(H.V(0, 2, 0))], cands, 0.4);
    H.cam(eye, tgt);
    return { size, centre: centre.toArray().map(H.r1), player: me.toArray().map(H.r1), boss: boss.position.toArray().map(H.r1), bossToPlayer: H.r1(boss.position.distanceTo(me)), woke, bossState: boss.guardian.state, eye: eye.toArray().map(H.r1) };
  },
  'c32-guardian-hall-from-the-vault': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    const centre = H.enter('hall', 0.5);
    const c = H.chamber('hall');
    const boss = H.mobs('guardian')[0];
    // The player on the medallion's edge, squared up to the Guardian.
    const me = H.V(centre.x - 3, c.center.y, centre.z + 4);
    H.stand(me, boss.position.clone().add(H.V(0, 2, 0)));
    const aim = () => { ctx.player.teleport(me, ctx.player.state.yaw, 0); H.look(boss.position.clone().add(H.V(0, 2, 0))); };
    H.run(0.5, aim);
    // High under the ceiling on the south side, looking down the hall at both of them.
    const tgt = centre.clone().add(H.V(0, 0.5, -3));
    const cands = [];
    for (const h of [10.5, 9.5, 8.5, 7.5, 6.5]) for (const f of [0.62, 0.5, 0.72, 0.4]) for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05])
      cands.push(H.V(centre.x + Math.sin(a) * c.rx * f, c.center.y + h, centre.z + Math.cos(a) * c.rz * f));
    const eye = H.clearEye([tgt, me.clone().add(H.V(0, 1.2, 0)), me.clone().add(H.V(0, 0.3, 0)), boss.position.clone().add(H.V(0, 2, 0))], cands, 0.4);
    H.cam(eye, tgt);
    return { rx: c.rx, rz: c.rz, eyeAboveFloor: H.r1(eye.y - c.center.y), bossToPlayer: H.r1(boss.position.distanceTo(H.me)), bossState: boss.guardian.state, eye: eye.toArray().map(H.r1) };
  },
  'c33-guards-cross-torn-up-ground': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 140.5));
    H.wanted();
    H.run(2.5);
    // The guards are hunting the player across open ground; three rocket craters are torn in their way.
    const rig = H.nearest(H.awakeGuards().map((r) => ({ r, position: H.gpos(r) })))?.r;
    if (!rig) return { error: 'no guard awake' };
    const g = H.gpos(rig);
    const dir = H.V(H.me.x - g.x, 0, H.me.z - g.z);
    const d0 = dir.length();
    dir.normalize();
    const perp = H.V(-dir.z, 0, dir.x);
    const holes = [];
    for (const sx of [0, 6.5, -6.5]) {
      const x = g.x + dir.x * d0 * 0.5 + perp.x * sx, z = g.z + dir.z * d0 * 0.5 + perp.z * sx;
      const y = ctx.world.surfaceY(Math.floor(x), Math.floor(z));
      if (y > 12) continue; // not through a house
      ctx.voxel.explode(H.V(x, y + 0.3, z), 3.6, {});
      holes.push([x, y, z].map(H.r1));
    }
    const hunters = H.awakeGuards();
    const hops0 = hunters.map((r) => r.actor.body.stats.combatHops), leaps0 = hunters.map((r) => r.pursuit.leaps);
    const home = H.me.clone();
    let worst = 0, still = 0, last = H.gpos(rig);
    const hold = () => {
      ctx.player.teleport(home, ctx.player.state.yaw, 0);
      const p = H.gpos(rig);
      if (p.distanceTo(last) < 0.01 && !rig.actor.body.hopping && rig.brain.state === 'approach') still += 1 / 60; else still = 0;
      worst = Math.max(worst, still);
      last = p;
    };
    const t = H.until(() => H.gpos(rig).distanceTo(H.me) < 3, 14, hold);
    // Give the rest of the watch a moment to arrive as well.
    const all = H.until(() => hunters.every((r) => H.gpos(r).distanceTo(H.me) < 5), 5, hold);
    const mid = H.V(holes[0]?.[0] ?? g.x, (holes[0]?.[1] ?? g.y) - 0.5, holes[0]?.[2] ?? g.z);
    // From behind the player: the fight in front, the craters they came across behind it.
    const tgt = home.clone().add(mid).multiplyScalar(0.5).add(H.V(0, 0.6, 0));
    const cands = [];
    for (const k of [8, 10, 6.5, 12]) for (const h of [6.5, 8, 5, 9.5]) for (const sx of [0, 3, -3, 5, -5]) cands.push(home.clone().addScaledVector(dir, k).addScaledVector(perp, sx).add(H.V(0, h, 0)));
    const eye = H.clearEye([tgt, home.clone().add(H.V(0, 1.2, 0)), mid, H.gpos(rig).add(H.V(0, 1.2, 0))], cands, 0.5);
    H.cam(eye, tgt);
    return {
      start: H.r1(d0), holes, firstGuardReachedPlayerAfter: t, allReachedAfter: all, longestStandstill: H.r1(worst),
      guards: hunters.map((r, i) => ({ dist: H.r1(H.gpos(r).distanceTo(H.me)), combatHops: r.actor.body.stats.combatHops - hops0[i], leaps: r.pursuit.leaps - leaps0[i] })),
      eye: eye.toArray().map(H.r1),
    };
  },

  // ------------------------------------------------------------------ forge + tuner
  'c26-forge-temper-and-donate': () => {
    const { ctx } = __dao;
    H.time(11 * 60);
    H.sim.playerLoot({ ore: 5, shards: 8, cores: 0 });
    const f = H.place('forge');
    const smith = H.S.villagers.find((v) => v.role === 'blacksmith');
    const sp = H.rt.actors[smith.id].body.position;
    H.stand(H.feet(f.x, f.z + 6), H.V(sp.x, sp.y + 1.2, sp.z), 0.16);
    H.play();
    H.run(0.6);
    return { smith: smith.action, quote: H.sim.temperQuote(), ...H.hud() };
  },
  'c27-feel-tuner-combat-toggles': () => {
    const { ctx } = __dao;
    H.time(10 * 60);
    H.stand(H.V(128.5, 9, 150.5), H.V(128.5, 10, 130));
    H.play();
    ctx.tuning.unlockAllSkills = 1;
    H.run(0.3);
    ctx.hud.setTunerOpen(true);
    H.run(0.1);
    const btn = document.querySelector('.dv-tn-raid');
    // Scroll only the drawer's own list (scrollIntoView would drag the whole HUD with it).
    let sc = btn?.parentElement ?? null;
    while (sc && !(sc.scrollHeight > sc.clientHeight + 4 && getComputedStyle(sc).overflowY !== 'visible' && getComputedStyle(sc).overflowY !== 'hidden')) sc = sc.parentElement;
    if (sc && btn) sc.scrollTop += btn.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight * 0.55;
    H.run(0.4);
    const row = [...document.querySelectorAll('.dv-tr')].find((r) => /parry.*(cooldown|re-arm)/i.test(r.textContent ?? ''));
    return { tuner: ctx.game.tunerOpen, scroller: sc?.className ?? null, pageScroll: [window.scrollX, window.scrollY, document.querySelector('.dv-root')?.scrollTop ?? 0], raidButton: !!btn, parryRow: row?.textContent?.trim().slice(0, 60) ?? null, toggle: document.querySelector('.dv-tr-switch')?.textContent };
  },
};

/** Perf probe: CPU cost of a game step in the middle of each kind of fight. */
const PERF = () => {
  const { ctx } = __dao;
  const dbg = ctx.village.debug;
  const r3 = (n) => Math.round(n * 1000) / 1000;
  const measure = (label, frames = 600, each) => {
    const times = [];
    for (let i = 0; i < frames; i++) {
      H.top();
      if (each) each();
      const t0 = performance.now();
      __dao.step(1 / 60);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    __dao.render();
    const st = ctx.voxel.debugStats();
    return {
      label,
      stepMsAvg: r3(times.reduce((a, b) => a + b, 0) / times.length), stepMsP95: r3(times[Math.floor(times.length * 0.95)]), stepMsMax: r3(times[times.length - 1]),
      drawCalls: st.calls, triangles: st.triangles, monsters: H.mobs().length, raiders: H.mobs().filter((m) => m.raid).length, guardsFighting: dbg.guards.engaged,
    };
  };
  const out = [];
  H.time(10 * 60);
  H.stand(H.V(128.5, 9, 140.5), H.V(128.5, 10, 120));
  H.play();
  H.run(1);
  out.push(measure('plaza, calm (baseline: village + 12 idle cave monsters)'));
  // A live raid with the guards in it.
  dbg.summonRaid();
  H.until(() => H.awakeGuards().some((r) => H.mobs().some((m) => m.raid && H.gpos(r).distanceTo(m.position) < 6)), 150);
  const fight = H.mobs().find((m) => m.raid);
  if (fight) H.stand(H.feet(fight.position.x, fight.position.z - 8), fight.position.clone().add(H.V(0, 1, 0)));
  out.push(measure('live food raid: pack vs guards at the gate', 600, () => { if (!H.S.cave.raid) dbg.summonRaid(); }));
  // Wanted: guards on the player.
  H.stand(H.V(128.5, 9, 140.5));
  H.wanted();
  out.push(measure('WANTED: guards chasing the player (thrusts, bolts, leaps)', 600, () => { if (H.S.crime.level !== 'hostile') H.sim.report({ type: 'witness', crime: 'assault', x: 128, z: 140 }); }));
  H.sim.report({ type: 'playerDown' });
  dbg.runtime.pump();
  // Cave fights.
  H.enter('grotto', 0.3);
  H.run(1);
  out.push(measure('slime grotto: 6 slimes hopping on the player'));
  H.enter('camp', 0.5);
  H.run(1);
  out.push(measure('raider camp: cleavers + ledge slingers'));
  H.enter('hall', 0.5);
  const boss = H.mobs('guardian')[0];
  if (boss) H.stand(H.feet(boss.position.x + 0.5, boss.position.z + 8), boss.position.clone().add(H.V(0, 2, 0)));
  H.run(1);
  out.push(measure('Stone Guardian in the 2x hall: slams (voxel craters), orb volleys, charges', 900));
  return {
    note: 'stepMs* = full game step on the CPU (player + combat + monsters + guards + village sim + pathfinding + voxel upkeep), measured headless at 60 Hz. GPU frame time is not measured here (the probe runs on a software renderer); drawCalls/triangles are the portable scene-weight numbers.',
    world: [ctx.world.sizeX, ctx.world.sizeY, ctx.world.sizeZ], villagers: dbg.avatars.length, runs: out,
  };
};

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  let errors = 0;
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(600000);
    page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('[console.error]', m.text()); } });
    page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
    await page.goto(URL, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { window.__dao.paused = true; });
    await page.addStyleTag({ content: 'body.freecam .dv-xh,body.freecam .dv-pips,body.freecam .dv-hotbar,body.freecam .dv-vitals,body.freecam .dv-mode,body.freecam .dv-speed,body.freecam .dv-repair,body.freecam .dv-hint{display:none!important}' });
    await page.evaluate(`(${HELPERS.toString()})()`);
    return page;
  };

  const perfOnly = ONLY && ONLY.length === 1 && ONLY[0] === 'perf';
  if (!perfOnly) {
    for (const [name, scene] of Object.entries(SCENES)) {
      if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
      const page = await open();
      try {
        const info = await page.evaluate(`(${scene.toString()})()`);
        await page.waitForTimeout(500); // CSS transitions + a couple of real frames
        const file = path.join(OUT, `${name}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 86, timeout: 300000 });
        console.log('saved', path.relative(process.cwd(), file), JSON.stringify(info));
      } catch (e) {
        errors++;
        console.log('FAILED', name, String(e.message).split('\n')[0]);
      }
      await page.close();
    }
  }
  if (!ONLY || ONLY.includes('perf')) {
    const page = await open();
    const perf = await page.evaluate(`(${PERF.toString()})()`);
    fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(perf, null, 2) + '\n');
    console.log('perf', JSON.stringify(perf, null, 1));
    await page.close();
  }
  console.log(errors ? `${errors} error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
};

// (scripts/m1-shots.cjs stages its scenes with the same helpers.)
module.exports = { HELPERS };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
