/**
 * World Polish & Spatial Standard screenshots.
 *
 *   npm run dev                                   # in one terminal
 *   node scripts/polish-shots.cjs                 # all scenes -> docs/screenshots/polish/
 *   node scripts/polish-shots.cjs <url> p10,p11   # only some (they still run in order)
 *
 * Scenes are staged through window.__dao with the game paused and stepped deterministically.
 *  - p01-p08: Emerald Hollow's rebuilt interiors, each once from a free eye in a far corner and
 *    once through the player's own over-the-shoulder camera, standing in the room.
 *  - p10-p12: the "Why?" follow-up in Redstone Gorge (walk up to the Forge-Matron, press E).
 *  - p20-p23: hailing a carter from the ground beside the ox: route and cargo, the road, the word they carry.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5173';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'polish');
const onlyArg = process.argv.slice(2).find((a) => /^p\d/.test(a));
const ONLY = onlyArg ? onlyArg.split(',') : null;

const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const realm = ctx.voxel.realm;
  const solid = (x, y, z) => ctx.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
  const H = (window.H = {
    V, dbg, realm,
    town(name) { return realm.settlements.find((s) => s.name === name); },
    time(mod) { dbg.skipTo(mod); __dao.advance(0.05); ctx.voxel.finishDayNightTransition(); },
    day() { H.time(11 * 60); },
    run(s, sp = 1) { dbg.setSpeed(sp); __dao.advance(s); dbg.setSpeed(1); },
    cam(eye, target) {
      document.body.classList.add('freecam');
      ctx.input.releaseAll();
      ctx.voxel.debugCamera(eye, target);
      ctx.voxel.finishDayNightTransition();
      __dao.advance(0.05);
      __dao.advance(0.05);
      return { eye: eye.toArray().map((n) => +n.toFixed(1)), target: target.toArray().map((n) => +n.toFixed(1)) };
    },
    eyes() { document.body.classList.remove('freecam'); ctx.voxel.debugCamera(null); __dao.advance(0.05); },
    /** Put the player's body at a point, facing another. */
    stand(at, look, pitch = -0.08) {
      const yaw = Math.atan2(-(look.x - at.x), -(look.z - at.z));
      ctx.player.teleport(V(at.x + 0.5, at.y + 0.05, at.z + 0.5), yaw, pitch);
      ctx.input.releaseAll();
      __dao.advance(0.6);
      __dao.advance(0.6);
    },
    key(code) {
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      __dao.advance(0.05);
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      __dao.advance(0.12);
    },
    /** The clear height over a floor cell (how many open voxels before a ceiling), up to 12. */
    headroom(x, y, z) { let n = 0; while (n < 12 && !solid(x, y + n, z)) n++; return n; },
    /** A room's measurements, by its rect and floor: clear headroom (least and most) over its open floor cells. */
    room(r, y = 10) {
      let lo = 99, hi = 0, open = 0;
      for (let x = r.x0 + 1; x < r.x1; x++) for (let z = r.z0 + 1; z < r.z1; z++) {
        if (solid(x, y, z) || !solid(x, y - 1, z)) continue;
        const h = H.headroom(x, y, z);
        open++; lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      return `${r.x1 - r.x0 - 1}x${r.z1 - r.z0 - 1} inside, ${open} open floor cells, headroom ${lo}..${hi}`;
    },
    /** A free eye in one inside corner of a room, under the ceiling, looking at the far corner's floor. */
    corner(r, cx, cz, y = 10, up = 3.6, inset = 1.6) {
      const ex = cx > 0 ? r.x1 - inset : r.x0 + inset + 1, ez = cz > 0 ? r.z1 - inset : r.z0 + inset + 1;
      const tx = cx > 0 ? r.x0 + 4 : r.x1 - 4, tz = cz > 0 ? r.z0 + 4 : r.z1 - 4;
      return H.cam(V(ex, y + up, ez), V(tx, y + 0.6, tz));
    },
    /** The player's own camera: what it sees, and how far behind the body it sits. */
    /** The speech bubbles as drawn on screen (the DOM, not the state behind it). */
    drawn() {
      return [...document.querySelectorAll('.dv-bubble')]
        .filter((n) => getComputedStyle(n).visibility === 'visible' && +getComputedStyle(n).opacity > 0.5)
        .map((n) => `${n.children[0].textContent}: ${n.children[1].textContent}`);
    },
    own() {
      const p = ctx.player.state.position, c = ctx.camera.position;
      return `camera ${Math.hypot(c.x - p.x, c.z - p.z).toFixed(2)} behind, ${(c.y - p.y).toFixed(2)} above the feet`;
    },
    // ---- talk
    hud: ctx.village.society,
    log() { return H.hud.talk.log.slice(-4).map((l) => `${l.who}: ${l.parts.map((p) => p.text).join('')}`); },
    chips() { return H.hud.talk.followUps.map((f) => f.label); },
    prompt() { const p = ctx.village.hud.prompt; return p ? `[E] ${p.text}` : 'no prompt'; },
    /** Stand in front of a villager of the town the player is in, where [E] would talk to them (not to a board or a bench nearby). */
    face(vid, name) {
      const rt = dbg.runtime, b = rt.actors[vid].body.position;
      for (const dist of [2.0, 1.6, 2.6]) for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, x = b.x + Math.sin(a) * dist, z = b.z + Math.cos(a) * dist;
        const fy = Math.floor(b.y + 0.01);
        if (solid(x, fy, z) || solid(x, fy + 1, z) || !solid(x, fy - 1, z)) continue;
        if (!ctx.world.lineOfSight(x, fy + 1.5, z, b.x, b.y + 1.4, b.z)) continue;
        ctx.player.teleport(V(x, fy + 0.05, z), Math.atan2(-(b.x - x), -(b.z - z)), -0.05);
        ctx.input.releaseAll();
        __dao.advance(0.4);
        const p = ctx.village.hud.prompt;
        if (p && p.text === `Talk to ${name}`) return true;
      }
      return false;
    },
    click(text) {
      const want = text.toLowerCase();
      for (const node of document.querySelectorAll('.dv-chip')) {
        if (node.offsetParent === null) continue;
        if (node.textContent.trim().toLowerCase() === want) { node.click(); __dao.advance(0.2); return true; }
      }
      return false;
    },
    // ---- caravans
    cartOf(town) { return dbg.realm.world.state.caravans.find((c) => c.kind === 'cart' && c.home === town.id); },
    body(c) { return c ? dbg.caravans.view(c.id) : null; },
    roadCell(s) { const cells = realm.road.centre; return cells[Math.max(0, Math.min(cells.length - 1, Math.round(s)))]; },
  });
};

// Emerald Hollow's rooms (the rects of `src/sim/layouts/emeraldHollow.ts`).
const ROOMS = {
  inn: { x0: 72, z0: 98, x1: 100, z1: 114 },
  hall: { x0: 116, z0: 84, x1: 140, z1: 104 },
  forge: { x0: 158, z0: 167, x1: 174, z1: 177 },
  bakery: { x0: 138, z0: 167, x1: 152, z1: 177 },
  tower: { x0: 90, z0: 70, x1: 108, z1: 88 },
  farmstead: { x0: 108, z0: 211, x1: 118, z1: 221 },
};

const SCENES = {
  // ---------------------------------------------------------------- interiors, free eye
  p01_inn_interior: (R) => { H.day(); return [H.corner(R.inn, 1, 1, 10, 3.4), H.room(R.inn)]; },
  p02_pavilion_interior: (R) => { H.day(); return [H.corner(R.hall, -1, 1, 10, 3.4), H.room(R.hall)]; },
  p03_forge_interior: (R) => { H.day(); return [H.corner(R.forge, 1, 1, 10, 3.6, 1.4), H.room(R.forge)]; },
  p04_bakery_interior: (R) => { H.day(); return [H.corner(R.bakery, -1, 1, 10, 3.6, 1.4), H.room(R.bakery)]; },
  p05_watchtower_and_jail: (R) => { H.day(); return [H.corner(R.tower, 1, 1, 10, 3.4), H.room(R.tower)]; },
  p06_farmstead_cottage: (R) => { H.day(); return [H.corner(R.farmstead, -1, 1, 10, 3.6, 1.4), H.room(R.farmstead)]; },
  // ---------------------------------------------------------------- interiors, the player's own camera
  p07_inn_own_camera: (R) => {
    H.day(); H.eyes();
    H.stand({ x: R.inn.x0 + 20, y: 10, z: R.inn.z0 + 11 }, { x: R.inn.x0 + 6, z: R.inn.z0 + 6 });
    return H.own();
  },
  p08_pavilion_own_camera: (R) => {
    H.eyes();
    H.stand({ x: R.hall.x0 + 12, y: 10, z: R.hall.z1 - 5 }, { x: R.hall.x0 + 12, z: R.hall.z0 + 3 });
    return H.own();
  },
  p09_forge_own_camera: (R) => {
    H.eyes();
    H.stand({ x: R.forge.x1 - 7, y: 10, z: R.forge.z0 + 6 }, { x: R.forge.x0 + 2, z: R.forge.z0 + 4 });
    return H.own();
  },
  p09b_bakery_own_camera: (R) => {
    H.eyes();
    H.stand({ x: R.bakery.x1 - 6, y: 10, z: R.bakery.z0 + 6 }, { x: R.bakery.x0 + 2, z: R.bakery.z0 + 4 });
    return H.own();
  },
  // ---------------------------------------------------------------- "Why?"
  p10_vow_mentioned_why_offered: () => {
    const t = H.town('Redstone Gorge');
    const p = t.places.plaza.arrive;
    H.eyes();
    H.stand({ x: p.x - 4, y: p.y, z: p.z + 2 }, { x: p.x + 10, z: p.z });
    H.time(10 * 60); H.run(3, 2);
    const soc = H.dbg.society, st = soc.bridge.social;
    const vow = st.facts.find((f) => f.against === 'Emerald Hollow');
    const who = st.people.find((q) => q.name === 'Forge-Matron Lei Hongyu');
    if (!vow || !who) return null;
    // She may be at the notice board or her bench: let the morning run until [E] would talk to her.
    let met = false;
    for (let i = 0; i < 40 && !met; i++) { met = H.face(who.id - 1, who.name); if (!met) H.run(2, 2); }
    if (!met) return ['could not get the Forge-Matron alone'];
    const prompt = H.prompt();
    H.key('KeyE');
    __dao.advance(0.3);
    if (!H.hud.talk.open) return [prompt, 'talk did not open'];
    H.hud.dispatch({ type: 'say', block: { verb: 'ask_about', topic: { t: 'fact', id: vow.id } } });
    __dao.advance(0.3);
    window.__vow = vow.id;
    return [prompt, ...H.log(), `chips: ${H.chips().join(' | ')}`];
  },
  p11_why_answered: () => {
    if (!H.hud.talk.open) return null;
    const ok = H.click('Why?');
    __dao.advance(0.3);
    return [`clicked ${ok}`, ...H.log(), `chips: ${H.chips().join(' | ')}`];
  },
  p12_why_after_a_tariff: () => {
    // The player, Chief of Emerald Hollow for the picture, sets a gate tariff: the old vow now cites it.
    const w = H.dbg.realm.world, emerald = H.town('Emerald Hollow').id, gorge = H.town('Redstone Gorge').id;
    if (!H.hud.talk.open) return null;
    H.dbg.society.talk.close();
    __dao.advance(0.3);
    w.settlement(emerald).sim.state.office.holder = -1; // PLAYER
    const res = w.setTariff(emerald, gorge, 40);
    // The talk paused the clock: let the realm's word of it reach the Gorge before asking again.
    H.run(2, 1);
    const who = H.dbg.society.bridge.social.people.find((q) => q.name === 'Forge-Matron Lei Hongyu');
    // She keeps her rounds: hold the clock while walking up, and try again if she has moved on.
    let met = false;
    for (let i = 0; i < 40 && !met; i++) {
      H.dbg.setSpeed(0);
      if (H.face(who.id - 1, who.name)) { H.key('KeyE'); __dao.advance(0.3); met = H.hud.talk.open; }
      H.dbg.setSpeed(1);
      if (!met) H.run(2, 2);
    }
    if (!met) return [`tariff set: ${res.ok}`, 'could not get the Forge-Matron alone again'];
    H.hud.dispatch({ type: 'say', block: { verb: 'ask_about', topic: { t: 'fact', id: window.__vow } } });
    __dao.advance(0.3);
    H.click('Why?');
    __dao.advance(0.3);
    return [`tariff set: ${res.ok}`, ...H.log()];
  },
  // ---------------------------------------------------------------- hail the carter
  p20_hail_prompt_beside_the_ox: () => {
    if (H.hud.talk.open) H.key('Escape');
    __dao.advance(0.2);
    const t = H.town('Emerald Hollow'), c = H.cartOf(t);
    // Wait for the cart to be out on the road, then stand on the ground beside its ox.
    for (let i = 0; i < 3000 && !(c.phase === 'outbound' && c.s > 60); i++) H.dbg.skipTo(((H.dbg.realm.world.state.minute % 1440) + 5) % 1440);
    if (c.phase !== 'outbound') return [`cart is ${c.phase}`];
    const cell = H.roadCell(c.s);
    H.eyes();
    __dao.ctx.player.teleport(H.V(cell.x + 0.5, cell.y + 1.05, cell.z + 3.5), 0, -0.1);
    H.dbg.caravans.snap();
    __dao.advance(0.4);
    const v = H.body(c);
    if (!v) return ['the cart has no body here'];
    // Beside the ox at the front of the rig, on the ground: well away from the driver's bench.
    // (A rig's forward is (-sin yaw, -cos yaw), its right (cos yaw, -sin yaw).)
    const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw), along = v.lead + 0.8, lat = 2.6;
    const at = { x: v.x - sin * along + cos * lat, z: v.z - cos * along - sin * lat };
    const look = { x: v.x - sin * (v.lead - 1.5), z: v.z - cos * (v.lead - 1.5) };
    __dao.ctx.player.teleport(H.V(at.x, v.y + 0.05, at.z), Math.atan2(-(look.x - at.x), -(look.z - at.z)), -0.1);
    __dao.ctx.input.releaseAll();
    H.dbg.setSpeed(0);
    __dao.advance(0.5);
    const p = v.driver.pose, me = __dao.ctx.player.state.position;
    return [H.prompt(), `player ${Math.hypot(me.x - p.x, me.z - p.z).toFixed(2)} from the driver across the ground, ${(p.y - me.y).toFixed(2)} below the bench`, `${c.name}: ${c.phase} at s=${c.s.toFixed(0)}`];
  },
  p21_hailed_route_and_cargo: () => { H.key('KeyE'); __dao.advance(0.3); return [H.prompt(), ...H.drawn()]; },
  p22_hailed_again_the_road: () => { H.key('KeyE'); __dao.advance(0.3); return H.drawn(); },
  p23_hailed_again_the_word_they_carry: () => { H.key('KeyE'); __dao.advance(0.3); const r = H.drawn(); H.dbg.setSpeed(1); return r; },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(900000);
  let errors = 0;
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('[console.error]', m.text()); } });
  page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
  const t0 = Date.now();
  await page.goto(`${BASE.replace(/\/$/, '')}/?shot=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 600000 });
  await page.waitForTimeout(1500);
  console.log('booted in', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await page.evaluate(() => { window.__dao.paused = true; });
  await page.evaluate(HELPERS);
  const report = {};
  for (const [name, scene] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const info = await page.evaluate(`(${scene.toString()})(${JSON.stringify(ROOMS)})`);
    await page.evaluate(() => { __dao.advance(0.05); });
    await page.waitForTimeout(350);
    const file = path.join(OUT, `${name.replace(/_/g, '-')}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
    report[name] = info;
    console.log(name, JSON.stringify(info));
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(errors === 0 ? 'no console errors' : `${errors} console errors`);
  await browser.close();
  process.exit(errors === 0 ? 0 : 1);
})();
