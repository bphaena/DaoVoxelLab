/**
 * Milestone M1, enemies: screenshots of the new telegraphs and attacks.
 *
 *   npm run dev -- --port 5182 --strictPort        # in one terminal
 *   node scripts/m1-enemy-shots.cjs                # all scenes -> docs/screenshots/m1/
 *   node scripts/m1-enemy-shots.cjs <url> a20,a24  # only some
 *
 * Every scene starts from a fresh page and is staged through window.__dao with the game paused
 * and stepped at 60 Hz, as scripts/combat-shots.cjs does (the helpers here are a cut of its own).
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5182/?shot=1';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'm1');
const onlyArg = process.argv[2] && !process.argv[2].startsWith('http') ? process.argv[2] : process.argv[3];
const ONLY = onlyArg ? onlyArg.split(',') : null;

const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const r1 = (n) => Math.round(n * 10) / 10;
  const H = {
    V, r1, dbg,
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
    until(pred, maxSeconds = 60, each) {
      let t = 0;
      while (t < maxSeconds) {
        if (pred()) return r1(t);
        H.top();
        if (each) each(t);
        __dao.step(1 / 60);
        t += 1 / 60;
      }
      return pred() ? r1(t) : -1;
    },
    run(seconds, each) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        H.top();
        if (each) each(i / 60);
        __dao.step(1 / 60);
      }
    },
    look(p, side = 0, up = 0) {
      const e = ctx.player.state.eyePosition();
      const d = V(p.x - e.x, p.y - e.y, p.z - e.z).normalize();
      ctx.player.setLook(Math.atan2(-d.x, -d.z) + side, Math.asin(Math.max(-0.99, Math.min(0.99, d.y))) + up);
      ctx.player.faceLook(1);
    },
    stand(pos, lookAt, side = 0) {
      ctx.input.releaseAll();
      ctx.player.teleport(pos, 0, 0);
      if (lookAt) H.look(lookAt, side);
    },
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
      const pts = [mid];
      for (const q of [a, b]) for (const h of [1.5, 1.0, 0.45]) pts.push(q.clone().add(V(0, h, 0)));
      let eye = null;
      for (const r of [2, 1]) for (const c of cands) if (!eye && H.roomy(c, r) && pts.every((t) => H.sees(c, t, 0.4))) eye = c;
      eye = eye ?? H.clearEye(pts.slice(0, 1).concat([a.clone().add(V(0, 1.2, 0)), b.clone().add(V(0, 1.2, 0))]), cands);
      H.cam(eye, mid);
      return eye.toArray().map(r1);
    },
    /** A view down on `c` from `dist` out and `up` above, on the clearest bearing for `pts`. */
    over(c, pts, dist, up, lift = 0.8) {
      const target = c.clone().add(V(0, lift, 0));
      const all = [target, ...pts.map((p) => V(p.x, p.y + 1, p.z))];
      const eye = H.clearEye(all, H.ring(c, [dist, dist * 0.85, dist * 1.15], [up, up + 1.5, up - 1], 16, 0.3), 0.5);
      H.cam(eye, target);
      return eye.toArray().map(r1);
    },
    feet(x, z) {
      const g = dbg.runtime.ground(x, z);
      return V(g.x + 0.5, g.y, g.z + 0.5);
    },
    place(id) { return dbg.runtime.sim.layout.places.find((p) => p.id === id); },
    chamber(id) { return dbg.runtime.manifest.cave.chambers.find((c) => c.id === id); },
    mobs(...kinds) { return dbg.monsters.mobs.filter((m) => m.alive && (!kinds.length || kinds.includes(m.kind))); },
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
      for (const dx of [0, 4, -4]) {
        let z = pl.z;
        while (z < pl.z + 14 && ctx.world.isSolid(pl.x + dx, 11, z + 1) === ctx.world.isSolid(pl.x + dx, 11, z)) z++;
        H.blast(pl.x + dx, 11, z + 0.5);
        H.run(0.6);
      }
      return H.S.crime.level;
    },
    awakeGuards() { return H.guards().filter((r) => !['sleep', 'ko'].includes(H.S.villagers[r.actor.vid].action)); },
    /** A duel for the camera: every guard but `rig` sits this one out. */
    onlyGuard(rig) {
      for (const r of H.guards()) if (r !== rig) H.S.villagers[r.actor.vid].koMinutes = 600;
      __dao.step(1 / 60);
    },
    /** Wanted in the plaza, one guard left standing, and that guard come within `within` units. */
    oneGuard(within = 6) {
      H.time(10 * 60);
      H.stand(V(128.5, 9, 140.5));
      H.wanted();
      H.stand(V(128.5, 9, 146.5));
      const near = () => H.awakeGuards().sort((a, b) => H.gpos(a).distanceTo(H.me) - H.gpos(b).distanceTo(H.me))[0];
      H.until(() => { const g = near(); return !!g && H.gpos(g).distanceTo(H.me) < 14; }, 40);
      const rig = near();
      if (!rig) return null;
      H.onlyGuard(rig);
      const aim = () => H.look(H.gpos(rig).add(V(0, 1.3, 0)));
      H.until(() => H.gpos(rig).distanceTo(H.me) < within, 40, aim);
      return { rig, aim };
    },
    /** Stand at the mouth-side edge of a cave chamber, looking in. */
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
    /** The Stone Guardian awake in its hall, the player `dist` from it; `phase2` cracks it first. */
    guardian(dist, phase2 = false) {
      H.time(10 * 60);
      H.enter('hall', 0.5);
      const boss = H.mobs('guardian')[0];
      const spot = (d) => H.feet(boss.position.x + 0.5, boss.position.z + d);
      H.stand(spot(9), boss.position.clone().add(V(0, 1.9, 0)));
      H.until(() => boss.guardian.state !== 'dormant', 20);
      if (phase2) boss.takeDamage(boss.hpMax * 0.56, { source: 'player' });
      H.stand(spot(dist), boss.position.clone().add(V(0, 1.9, 0)));
      // Hold the range whatever it does: the pattern it picks depends on it.
      const hold = () => {
        const d = V(H.me.x - boss.position.x, 0, H.me.z - boss.position.z);
        const len = d.length();
        if (Math.abs(len - dist) > 1.2 && len > 0.1) {
          d.multiplyScalar(dist / len);
          const f = H.feet(boss.position.x + d.x, boss.position.z + d.z);
          if (Math.abs(f.y - boss.body.position.y) < 2) ctx.player.teleport(f, ctx.player.state.yaw, ctx.player.state.pitch);
        }
        H.look(boss.position.clone().add(V(0, 1.9, 0)));
      };
      return { boss, hold };
    },
    // ------------------------------------------------------------ the road
    realm: ctx.voxel.realm,
    foes: dbg.foes,
    get R() { return dbg.realm.world.state; },
    /** Walk into a camp of `kind` by day and wait for its fighters to turn on the player. */
    camp(kind, off = 7) {
      const camp = H.R.camps.find((c) => c.kind === kind);
      const site = camp && H.realm.wilds.find((w) => w.name === camp.name);
      if (!site) return null;
      dbg.skipTo(11 * 60);
      const c = site.center;
      ctx.input.releaseAll();
      ctx.player.teleport(V(c.x + 0.5 + off, c.y + 0.05, c.z + 0.5 - 2), 0, -0.1);
      __dao.advance(0.4);
      ctx.voxel.finishDayNightTransition();
      const mine = () => H.foes.foes.filter((x) => x.garrison && !x.gone);
      H.until(() => mine().length >= Math.min(3, camp.strength) && mine().some((x) => x.garrison.engaged), 20);
      // Out of the tents and pillars: the nearest open, level ground from which every one of them can be seen.
      const centre = V(c.x + 0.5, c.y, c.z + 0.5);
      const spot = H.openSpot(centre, mine().map((x) => H.fpos(x)));
      if (spot) ctx.player.teleport(spot, 0, -0.1);
      __dao.advance(0.1);
      return { camp, site, mine, centre, spot };
    },
    /** Level ground with clear air over it, `radii` out from `c`, in sight of as many of `pts` as can be. */
    openSpot(c, pts, radii = [11, 13, 9, 15, 17]) {
      let best = null, bestScore = -1;
      for (const r of radii) for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const x = Math.floor(c.x + Math.sin(a) * r), z = Math.floor(c.z + Math.cos(a) * r);
        const y = ctx.world.surfaceY(x, z);
        if (Math.abs(y + 1 - c.y) > 3) continue;
        let flat = true;
        for (let dz = -3; dz <= 3 && flat; dz++) for (let dx = -3; dx <= 3 && flat; dx++) if (Math.abs(ctx.world.surfaceY(x + dx, z + dz) - y) > 0) flat = false;
        if (!flat) continue;
        const at = V(x + 0.5, y + 1.05, z + 0.5);
        let score = 0;
        for (const q of pts) if (ctx.world.lineOfSight(at.x, at.y + 1, at.z, q.x, q.y + 1.4, q.z)) score++;
        if (score > bestScore) { bestScore = score; best = at; }
        if (score === pts.length) return at;
      }
      return best;
    },
    fpos(f) { const p = f.body.position; return V(p.x, p.y, p.z); },
    /** Turn the player to the nearest foe each frame. */
    faceFoe(list) {
      let best = null, bd = 1e9;
      for (const f of list) { const d = H.fpos(f).distanceTo(H.me); if (d < bd) { bd = d; best = f; } }
      if (best) H.look(H.fpos(best).add(V(0, 1.2, 0)));
      return best;
    },
  };
  window.H = H;
  ctx.input.releaseAll();
  return true;
};

const SCENES = {
  // ------------------------------------------------------------------ guards
  'a20-guard-block': () => {
    const { ctx } = __dao;
    const g = H.oneGuard(5);
    if (!g) return { error: 'no guard' };
    const { rig, aim } = g;
    // Keep cutting at him as he comes: he raises the spear across his chest.
    let next = 0;
    const cut = (t) => { aim(); if (t >= next && H.gpos(rig).distanceTo(H.me) < 4.6) { ctx.combat.primaryFire(); next = t + 0.3; } };
    const t = H.until(() => rig.brain.state === 'block' && rig.target.stance.blocking, 30, cut);
    H.run(0.12, (s) => cut(100 + s));
    const eye = H.sideOn(H.me.clone(), H.gpos(rig), 5.0, 0.6, 1.1);
    return { waited: t, state: rig.brain.state, blocking: rig.target.stance.blocking, strain: H.r1(rig.target.strain), dist: H.r1(H.gpos(rig).distanceTo(H.me)), eye };
  },
  'a21-guard-heavy-crimson': () => {
    const { ctx } = __dao;
    const g = H.oneGuard(7);
    if (!g) return { error: 'no guard' };
    const { rig, aim } = g;
    // Hide behind the shield: he answers with the overhead no shield stops.
    ctx.combat.setShield(true);
    const t = H.until(() => rig.brain.state === 'heavy' && rig.brain.timer <= 0.3 && H.gpos(rig).distanceTo(H.me) < 3.4, 40, aim);
    const eye = H.sideOn(H.me.clone(), H.gpos(rig), 5.2, 0.7, 1.1);
    return { waited: t, state: rig.brain.state, timer: H.r1(rig.brain.timer), shield: ctx.player.state.shieldActive, dist: H.r1(H.gpos(rig).distanceTo(H.me)), eye };
  },

  // ------------------------------------------------------------------ the road
  'a22-bandit-strafe': () => {
    const c = H.camp('bandits');
    if (!c) return { error: 'no bandit camp' };
    const list = c.mine;
    let who = null;
    // Two of them circling at once, a few steps out, the player in the middle.
    const t = H.until(() => {
      const s = list().filter((x) => x.brain.state === 'strafe' && H.fpos(x).distanceTo(H.me) < 5.5);
      who = s[0] ?? null;
      return s.length >= 2;
    }, 30, () => H.faceFoe(list()));
    if (!who) H.until(() => !!(who = list().find((x) => x.brain.state === 'strafe')), 20, () => H.faceFoe(list()));
    H.run(0.25, () => H.faceFoe(list()));
    const eye = H.over(H.me.clone(), list().map((x) => H.fpos(x)), 7.5, 3.6, 1);
    return { waited: t, states: list().map((x) => `${x.kind} ${x.brain.state} ${H.r1(H.fpos(x).distanceTo(H.me))}`), eye };
  },
  'a23-cultist-rune': () => {
    const c = H.camp('cultists', 9);
    if (!c) return { error: 'no cultist camp' };
    const list = c.mine;
    // The Elder's three runes burning on the ground around the player, the first about to go off.
    let t = H.until(() => H.foes.runes.length >= 3, 40, () => H.faceFoe(list()));
    if (t < 0) t = H.until(() => H.foes.runes.length >= 1, 40, () => H.faceFoe(list()));
    H.run(0.08, () => H.faceFoe(list()));
    const runes = H.foes.runes.map((r) => ({ x: H.r1(r.x), z: H.r1(r.z), y: H.r1(r.y) }));
    const eye = H.over(H.me.clone(), list().map((x) => H.fpos(x)), 9, 6, 0.4);
    return { waited: t, runes, live: H.foes.runes.length, kinds: list().map((x) => `${x.kind} ${x.brain.state}`), eye };
  },

  // ------------------------------------------------------------------ Stone Guardian
  'a24-guardian-sweep': () => {
    const { boss, hold } = H.guardian(4.2);
    const t = H.until(() => boss.guardian.state === 'sweepWindup' && boss.vs.telegraph >= 0.6, 60, hold);
    const c = boss.position.clone();
    const eye = H.over(V0(boss), [H.me.clone()], 10.5, 8, 0.6);
    function V0(b) { return H.V(b.body.position.x, b.body.position.y, b.body.position.z); }
    return { waited: t, state: boss.guardian.state, telegraph: H.r1(boss.vs.telegraph), kind: boss.vs.telegraphKind, dist: H.r1(c.distanceTo(H.me)), eye };
  },
  'a25-guardian-boulder': () => {
    const { boss, hold } = H.guardian(11, true);
    const mon = H.dbg.monsters;
    // The rock half way along its arc, the crimson circle waiting where it will come down.
    const t = H.until(() => mon.boulders.length > 0 && mon.boulders[0].t >= mon.boulders[0].flight * 0.45, 90, hold);
    const b = mon.boulders[0];
    const land = b ? H.V(b.to.x, b.to.y, b.to.z) : H.me.clone();
    const eye = H.sideOn(H.V(boss.body.position.x, boss.body.position.y, boss.body.position.z), land, 12, 3.2, 2.4);
    return { waited: t, state: boss.guardian.state, phase: boss.guardian.phase, boulders: mon.boulders.length, at: b ? [b.mesh.position.x, b.mesh.position.y, b.mesh.position.z].map(H.r1) : null, land: land.toArray().map(H.r1), eye };
  },
  'a26-guardian-ripple': () => {
    const { boss, hold } = H.guardian(4.5, true);
    const mon = H.dbg.monsters;
    // All three rings out on the floor: the first wide, the last just leaving its foot.
    const t = H.until(() => mon.rings.length >= 3 && mon.rings[mon.rings.length - 1].age >= 0.12, 90, hold);
    const c = H.V(boss.body.position.x, boss.body.position.y, boss.body.position.z);
    const eye = H.over(c, [H.me.clone()], 13, 11, 0.2);
    return { waited: t, state: boss.guardian.state, phase: boss.guardian.phase, rings: mon.rings.map((r) => H.r1(r.age)), eye };
  },

  // ------------------------------------------------------------------ Master Shen
  'a27-shen-strain-plate': () => {
    const { ctx } = __dao;
    const dojo = H.dbg.dojo;
    H.time(10 * 60);
    const f = dojo.feet;
    const c = ctx.voxel.landmarks.dojoCenter;
    const d = H.V(c.x - f.x, 0, c.z - f.z).normalize();
    H.stand(H.V(f.x + d.x * 4.5, f.y, f.z + d.z * 4.5), H.V(f.x, f.y + 1.25, f.z));
    H.run(0.3);
    dojo.startSpar();
    const at = () => H.V(dojo.feet.x, dojo.feet.y + 1.25, dojo.feet.z);
    // Fight him: step in and cut whenever he is in reach, until his Strain is well up the bar.
    let next = 0;
    const fight = (t) => {
      const p = at();
      const gap = H.V(H.me.x - p.x, 0, H.me.z - p.z);
      const len = gap.length();
      if (len > 2.6 && len > 0.1) {
        gap.multiplyScalar(2.3 / len);
        ctx.player.teleport(H.V(p.x + gap.x, H.me.y, p.z + gap.z), ctx.player.state.yaw, ctx.player.state.pitch);
      }
      H.look(p);
      if (t >= next) { ctx.combat.primaryFire(); next = t + 0.3; }
    };
    const t = H.until(() => !dojo.sparring || dojo.strain >= 90, 60, fight);
    // Blade down for a moment so the numbers clear, then a spectator's view of the two and his plate.
    H.run(0.9, () => H.look(at()));
    const eye = H.sideOn(H.me.clone(), H.V(dojo.feet.x, dojo.feet.y, dojo.feet.z), 4.8, 0.7, 1.45);
    return { waited: t, eye, sparring: dojo.sparring, strain: Math.round(dojo.strain), max: dojo.maxStrain, state: dojo.brain.state, label: dojo.label, hp: Math.round(ctx.player.state.hp) };
  },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  let errors = 0;
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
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
  for (const [name, scene] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const page = await open();
    try {
      const info = await page.evaluate(`(${scene.toString()})()`);
      await page.waitForTimeout(500);
      const file = path.join(OUT, `${name}.jpg`);
      await page.screenshot({ path: file, type: "jpeg", quality: 86, timeout: 300000 });
      console.log('saved', path.relative(process.cwd(), file), JSON.stringify(info));
    } catch (e) {
      errors++;
      console.log('FAILED', name, String(e.message).split('\n').slice(0, 3).join(' | '));
    }
    await page.close();
  }
  console.log(errors ? `${errors} error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
