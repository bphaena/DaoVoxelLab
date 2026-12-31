/**
 * Realm screenshots: the two towns, the Trade Road between them and the wilderness sites.
 *
 *   npm run dev                                              # in one terminal
 *   node scripts/realm-shots.cjs <url> [outDir] [r01,r07]    # all scenes, or only some
 *
 * e.g. node scripts/realm-shots.cjs http://localhost:5173 docs/screenshots/realm
 *
 * Every scene is a free camera posed from the generated manifest (`ctx.voxel.realm`), with the
 * simulation paused; night scenes skip the village clock to after dusk. The caravan scenes
 * (r50 on) follow one cart from its yard to the other town's, so they run in order. The scenes from
 * r60 on (the Chief's Desk, the Notice Boards, the labels) are taken through the player's own eyes
 * and keys, and also run in order: `node scripts/realm-shots.cjs <url> <outDir> r6,r7,r8`.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5173';
const OUT = path.resolve(process.argv[3] && !process.argv[3].includes(',') && !/^r\d/.test(process.argv[3]) ? process.argv[3] : path.join(__dirname, '..', 'docs', 'screenshots', 'realm'));
const onlyArg = process.argv.slice(3).find((a) => /^r\d/.test(a));
const ONLY = onlyArg ? onlyArg.split(',') : null;

const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const realm = ctx.voxel.realm;
  const H = {
    V,
    realm,
    dbg,
    town(name) { return realm.settlements.find((s) => s.name === name); },
    waypoint(name) { return realm.road.waypoints.find((w) => w.name === name); },
    wild(name) { return realm.wilds.find((w) => w.name === name); },
    /** A building of a town by its name: one of its places, or one of its other sites. */
    site(town, name) { return [...Object.values(town.places), ...town.sites, town.caravanYard].find((s) => s && s.name === name && s.spots); },
    time(mod) {
      dbg.skipTo(mod);
      __dao.advance(0.05);
      ctx.voxel.finishDayNightTransition();
    },
    day() { H.time(11 * 60); },
    night() { H.time(22 * 60); },
    cam(eye, target) {
      document.body.classList.add('freecam');
      ctx.input.releaseAll();
      ctx.voxel.debugCamera(eye, target);
      ctx.voxel.finishDayNightTransition();
      __dao.advance(0.05);
      __dao.advance(0.05);
      return { eye: eye.toArray().map((n) => +n.toFixed(1)), target: target.toArray().map((n) => +n.toFixed(1)) };
    },
    /** Eye height over the walkable ground at a column. */
    eye(x, z, up = 1.7) { return V(x + 0.5, ctx.world.surfaceY(Math.floor(x), Math.floor(z)) + up, z + 0.5); },
    /** Look at a point from `dist` away on compass bearing (dx, dz), `up` above it. */
    orbit(c, dx, dz, dist, up) {
      const len = Math.hypot(dx, dz) || 1;
      return H.cam(V(c.x + 0.5 + (dx / len) * dist, c.y + up, c.z + 0.5 + (dz / len) * dist), V(c.x + 0.5, c.y + 1, c.z + 0.5));
    },
    /** Stand inside a building at one of its spots and look at another. */
    inside(site, from, to) {
      const a = site.spots[from], b = site.spots[to];
      return H.cam(V(a.x + 0.5, a.y + 1.6, a.z + 0.5), V(b.x + 0.5, b.y + 1.0, b.z + 0.5));
    },
    // ---- the living realm: the player's body decides which town is embodied (the free camera counts too)
    /** Run the game for `s` real seconds at speed index `sp`, then back to normal speed. */
    run(s, sp = 1) { dbg.setSpeed(sp); __dao.advance(s); dbg.setSpeed(1); },
    /** Put the player's body at a cell; the realm follows it (jurisdiction, HUD, Ledger). */
    stand(p, yaw = 0) { ctx.player.teleport(V(p.x + 0.5, p.y + 0.05, p.z + 0.5), yaw, -0.1); ctx.input.releaseAll(); __dao.advance(0.3); },
    /** Back to the player's own eyes. */
    eyes() { document.body.classList.remove('freecam'); ctx.voxel.debugCamera(null); __dao.advance(0.05); },
    key(code) {
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      __dao.advance(0.05);
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      __dao.advance(0.12);
    },
    /** The first embodied villager of a town matching `pred`, framed from bearing (dx, dz). */
    follow(town, pred, dx, dz, dist, up) {
      const view = dbg.view(town.id);
      if (!view) return null;
      const rt = view.runtime, vs = rt.sim.state.villagers;
      const a = rt.actors.find((x) => pred(vs[x.vid]));
      if (!a) return null;
      const c = a.body.position, len = Math.hypot(dx, dz) || 1;
      H.cam(V(c.x + (dx / len) * dist, c.y + up, c.z + (dz / len) * dist), V(c.x, c.y + 1.1, c.z));
      return `${vs[a.vid].name} (${vs[a.vid].role}): ${vs[a.vid].action}`;
    },
    /** Stand the player in a town's plaza and let its people get to `mod` minutes of the day. */
    live(town, mod, settle = 6) { const p = town.places.plaza.arrive; H.stand({ x: p.x - 8, y: p.y, z: p.z + 3 }, -Math.PI / 2); H.time(mod); H.run(settle, 3); },
    /** Toasts fade on the wall clock; keep the ones on screen until the shot is taken. */
    holdToasts() {
      for (const t of document.querySelectorAll('.dv-toast')) {
        const c = t.cloneNode(true);
        c.style.animation = 'none';
        t.parentNode.appendChild(c);
        t.remove();
        setTimeout(() => c.remove(), 8000);
      }
    },
    ledger(tab) { H.eyes(); dbg.ledger(tab); __dao.advance(1.2); return `tab ${tab}`; },
    // ---- caravans: the sim drives them, so a scene waits for the sim and rides along
    /** A town's own cart (the realm's caravan, not its body). */
    cartOf(town) { return dbg.realm.world.state.caravans.find((c) => c.kind === 'cart' && c.home === town.id); },
    peddler() { return dbg.realm.world.state.caravans.find((c) => c.kind === 'peddler'); },
    /** A caravan's body, when the player is near enough for it to have one. */
    body(c) { return c ? dbg.caravans.view(c.id) : null; },
    lots(c) { return Object.values(c.cargo).reduce((a, b) => a + b, 0); },
    brief(c) { return `${c.name}: ${c.phase} at ${c.s.toFixed(0)}, ${Object.entries(c.cargo).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${g}`).join(', ') || 'empty'}`; },
    /** The road cell `back` voxels behind a travelling caravan (where the player walks to keep it embodied). */
    behind(c, back = 7) {
      const road = realm.road, dir = (c.phase === 'outbound') === (c.dest === road.road.b) ? 1 : -1;
      return road.centre[Math.max(0, Math.min(road.centre.length - 1, Math.round(c.s - dir * back)))];
    },
    /** Walk the player along behind a caravan, the game running at speed index `sp`, until `done(c)`. */
    ride(c, done, sp = 3, max = 4000) {
      for (let i = 0; i < max && !done(c); i++) {
        const cell = H.behind(c);
        ctx.player.teleport(V(cell.x + 0.5, cell.y + 0.05, cell.z + 0.5), 0, 0);
        dbg.setSpeed(sp);
        for (let k = 0; k < 6 && !done(c); k++) __dao.advance(1 / 30);
      }
      dbg.setSpeed(1);
      __dao.advance(0.05);
      return done(c);
    },
    /** Frame a body from its own heading: `ahead` and `side` (right) of it, `up` above; look `lead` ahead of it. */
    frame(v, ahead, side, up, lead = 0, ty = 1) {
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
      return H.cam(V(v.x + fx * ahead + rx * side, v.y + up, v.z + fz * ahead + rz * side), V(v.x + fx * lead, v.y + ty, v.z + fz * lead));
    },
    /** Stand in a town's caravan yard on mornings until its cart is loading something (it may first go out empty, to buy). */
    loadingDay(town, days = 14) {
      const c = H.cartOf(town), yard = town.caravanYard.arrive, trade = dbg.realm.world.state.trade;
      for (let d = 0; d < days; d++) {
        H.eyes();
        H.stand({ x: yard.x + 7, y: yard.y, z: yard.z + 4 }, 0);
        H.time(trade.loadAt - 3);
        H.run(2.5);
        if (c.phase === 'loading' && H.lots(c) > 0 && H.body(c)) return c;
      }
      return null;
    },
    // ---- the realm's papers (r60 on): the Notice Boards, the Chief's Desk, labels
    world() { return dbg.realm.world; },
    keys(...codes) { for (const c of codes) H.key(c); },
    /** Stand at a town's notice board, in the player's own eyes. */
    atBoard(name) { const b = H.town(name).board.stand; H.eyes(); H.stand({ x: b.x, y: b.y, z: b.z }, 0); },
    /** Stand a few steps before the Chief's bench in a town's court. */
    atBench(name) { const b = H.town(name).court.bench; H.eyes(); H.stand({ x: b.x, y: b.y, z: b.z + 4 }, 0); __dao.advance(0.6); },
    /** The open board page, as text. */
    board() {
      const B = ctx.village.hud.board;
      return [B.title, (B.tabs || []).map((t) => `${t.label}${t.active ? '*' : ''}`).join(' '), ...B.options.map((o) => `${o.selected ? '> ' : ''}${o.title} [${o.tag || ''}] ${o.pay} · ${o.due || ''}`), B.empty || '', B.footer];
    },
    /** The open desk page, as text. */
    desk() {
      const D = dbg.society.hud.desk;
      return [D.title, (D.tabs || []).map((t) => `${t.label}${t.active ? '*' : ''}`).join(' '), ...D.sections.flatMap((x) => x.rows.map((r) => `${r.selected ? '> ' : ''}${r.label}: ${r.detail}`)), D.footer];
    },
    toasts() { return [...document.querySelectorAll('.dv-toast')].map((t) => t.textContent); },
    /** Building labels on screen: name, opacity, distance in voxels. */
    labels() {
      const L = ctx.hud.labels;
      return L.labels.map((b, i) => [b.name, +L.shown[i].toFixed(2), Math.round(L.dist[i])]).filter((x) => x[1] > 0.02).map((x) => x.join(' '));
    },
    /** Let label fades settle, the game running. */
    settle(s = 2.5) { for (let i = 0; i < s * 20; i++) __dao.advance(0.05); },
    /** Stand `off` voxels out from the wall of a labelled building on its (ox, oz) side, facing it. */
    front(name, off, ox, oz) {
      const b = ctx.hud.labels.labels.find((x) => x.name === name);
      if (!b) return null;
      const px = Math.round(ox > 0 ? b.max.x + off : ox < 0 ? b.min.x - off : (b.min.x + b.max.x) / 2);
      const pz = Math.round(oz > 0 ? b.max.z + off : oz < 0 ? b.min.z - off : (b.min.z + b.max.z) / 2);
      H.eyes();
      H.stand({ x: px, y: ctx.world.surfaceY(px, pz), z: pz }, Math.atan2(ox, oz));
      H.settle();
      return [`${off} voxels from ${name}`, ...H.labels()];
    },
  };
  window.H = H;
};

const SCENES = {
  // ---------------------------------------------------------------- Emerald Hollow (unchanged) and its yard
  r01_emerald_overview: () => { H.day(); return H.cam(H.V(128.5, 62, 222), H.V(128.5, 9, 128)); },
  r02_emerald_plaza: () => { H.day(); return H.cam(H.V(128.5, 12.5, 152), H.V(128.5, 12, 124)); },
  r03_emerald_caravan_yard: () => { H.day(); const y = H.town('Emerald Hollow').caravanYard; return H.orbit(y.arrive, -1, 0.9, 20, 9); },
  // ---------------------------------------------------------------- the Trade Road
  r04_road_fields_end: () => { H.day(); const w = H.waypoint("Field's End"); return H.orbit(w.cell, -0.4, -1, 16, 6); },
  r05_road_border_stone: () => { H.day(); const w = H.waypoint('Border Stone'); return H.orbit(w.cell, -1, 0.5, 18, 6); },
  r06_road_serpent_bridge: () => { H.day(); const w = H.waypoint('Serpent Bridge'); return H.orbit(w.cell, -0.7, 1, 26, 9); },
  r07_road_serpent_bridge_deck: () => { H.day(); const b = H.realm.road.bridge; return H.cam(H.V(b.from.x - 6, b.from.y + 2.2, b.from.z + 2.5), H.V(b.to.x, b.to.y + 1, b.to.z)); },
  r08_road_milestone_wood: () => { H.day(); const w = H.waypoint('Milestone Wood'); return H.orbit(w.cell, -1, 0.6, 18, 7); },
  r09_road_gorge_mouth: () => { H.day(); const w = H.waypoint('Gorge Mouth'); return H.cam(H.V(w.cell.x - 26, w.cell.y + 5, w.cell.z + 3), H.V(w.cell.x + 20, w.cell.y + 4, w.cell.z)); },
  r10_valley_overview: () => { H.day(); return H.cam(H.V(300, 60, 330), H.V(400, 8, 200)); },
  r11_road_night: () => { H.night(); const w = H.waypoint('Serpent Bridge'); return H.orbit(w.cell, -1, 0.4, 24, 7); },
  // ---------------------------------------------------------------- Redstone Gorge
  r12_gorge_west_gate: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const g = t.layout.gateRoad; return H.cam(H.V(g.x - 20, 11.2, g.z + 0.5), H.V(g.x + 30, 13, g.z + 0.5)); },
  r13_gorge_anvil_square: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 25, p.y + 17, p.z + 6), H.V(p.x + 1, p.y, p.z - 4)); },
  r14_gorge_main_street: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.plaza.arrive; return H.cam(H.V(p.x + 16, p.y + 2.2, p.z + 0.5), H.V(p.x + 120, p.y + 6, p.z + 0.5)); },
  r15_gorge_overview: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 30, 60, p.z + 76), H.V(p.x + 70, 8, p.z - 2)); },
  r16_gorge_mine_face: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.mine.arrive; return H.cam(H.V(p.x - 19, p.y + 6, p.z + 7), H.V(p.x + 4, p.y + 3, p.z - 2)); },
  r17_gorge_terraces: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.layout.plots[1]; return H.cam(H.V(p.x - 9, 20, p.z - 17), H.V(p.x + 9, 9, p.z + 2)); },
  r18_gorge_hall_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = H.site(t, 'Red Anvil Hall'); return H.cam(H.V(s.door.x + 0.5, s.door.y + 1.7, s.door.z - 1.5), H.V(s.spots.magistrate.x + 0.5, s.spots.magistrate.y + 1.2, s.spots.magistrate.z + 0.5)); },
  r19_gorge_inn_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = H.site(t, 'Ember Kettle Inn'); const d = s.spots['dining hall']; return H.cam(H.V(s.door.x + 0.5, s.door.y + 1.7, s.door.z + 1.5), H.V(d.x + 0.5, d.y + 0.9, d.z + 0.5)); },
  r20_gorge_forge_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = t.places.forge; return H.cam(H.V(s.door.x + 0.5, s.door.y + 1.7, s.door.z + 0.5), H.V(s.spots.anvil.x + 0.5, s.spots.anvil.y + 0.8, s.spots.anvil.z + 0.5)); },
  r21_gorge_night: () => { H.night(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 26, p.y + 22, p.z + 8), H.V(p.x + 24, p.y, p.z - 3)); },
  r22_gorge_street_night: () => { H.night(); const t = H.town('Redstone Gorge'); if (!t) return null; const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 22, p.y + 2.4, p.z + 1.5), H.V(p.x + 40, p.y + 4, p.z)); },
  r23_gorge_caravan_yard: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t || !t.caravanYard) return null; const a = t.caravanYard.arrive; return H.cam(H.V(a.x + 6, a.y + 11, a.z - 10), H.V(a.x, a.y + 1, a.z + 8)); },
  r28_gorge_forge_row: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const f = t.places.forge.arrive; return H.cam(H.V(f.x + 34, f.y + 17, f.z - 40), H.V(f.x + 4, f.y + 3, f.z - 10)); },
  r29_gorge_ore_face: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const v = t.layout.veins[2]; return H.cam(H.V(v.x - 16, 13.5, v.z + 10), H.V(v.faceX + 1, 10.5, v.faceZ + 1)); },
  // ---------------------------------------------------------------- wilderness sites
  r24_camp_broken_axle: () => { H.day(); const w = H.wild('Broken Axle Camp'); if (!w) return null; return H.orbit(w.center, -1, -0.8, 24, 12); },
  r25_camp_hollow_moon_shrine: () => { H.day(); const w = H.wild('Hollow Moon Shrine'); if (!w) return null; return H.orbit(w.center, 0.5, 1, 24, 11); },
  r26_camp_wolf_den: () => { H.day(); const w = H.realm.wilds.find((x) => x.kind.startsWith('wol')); if (!w) return null; return H.orbit(w.center, 1, -0.7, 20, 9); },
  r27_camp_boar_thicket: () => { H.day(); const w = H.wild('Boar Thicket'); if (!w) return null; return H.orbit(w.center, -0.8, 1, 20, 9); },
  // ---------------------------------------------------------------- the living realm (people, books, borders)
  r30_gorge_miner_at_the_face: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.action === 'mine', -1, 0.6, 9, 3.5); },
  r31_gorge_smith_at_the_forge: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.action === 'smelt' || v.action === 'forge', 0.3, 1, 5, 2); },
  r32_gorge_terrace_farmer: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.role === 'farmer', -0.6, -1, 10, 5); },
  r33_gorge_anvil_square_morning: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 7 * 60, 3); const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 25, p.y + 17, p.z + 6), H.V(p.x + 1, p.y, p.z - 4)); },
  r34_gorge_supper_at_the_inn: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 18 * 60 + 30, 8); const s = H.site(t, 'Ember Kettle Inn'); const d = s.spots['dining hall']; return H.cam(H.V(s.door.x + 0.5, s.door.y + 1.9, s.door.z + 1.5), H.V(d.x + 0.5, d.y + 0.9, d.z + 0.5)); },
  r35_gorge_asleep: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 23 * 60); return H.follow(t, (v) => v.action === 'sleep', 0.4, 1, 5, 2.2); },
  r36_gorge_night_watch: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 23 * 60); return H.follow(t, (v) => v.role === 'guard' && v.action !== 'sleep', -1, 0.7, 9, 3); },
  r37_emerald_morning: () => { const t = H.town('Emerald Hollow'); H.live(t, 9 * 60); const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 22, p.y + 16, p.z + 14), H.V(p.x + 2, p.y, p.z - 2)); },
  r38_ledger_books_here: () => { H.live(H.town('Emerald Hollow'), 10 * 60, 2); return H.ledger(0); },
  r39_ledger_books_other_town: () => H.ledger(1),
  r40_ledger_caravans_and_region: () => H.ledger(2),
  r41_ledger_chronicle: () => { const out = H.ledger(3); return out; },
  r42_border_stone_crossing: () => { if (__dao.ctx.village.hud.ledgerOpen) H.key('KeyL'); const w = H.waypoint('Border Stone'); H.stand({ x: w.cell.x - 14, y: w.cell.y + 1, z: w.cell.z }, Math.PI / 2); H.stand({ x: w.cell.x + 14, y: w.cell.y + 1, z: w.cell.z }, Math.PI / 2); H.holdToasts(); return __dao.ctx.village.hud.settlement; },
  // ---- caravans in 3D. These run in order: one cart is followed from its yard to the other town's.
  r50_cart_loading_in_emerald_yard: () => {
    const c = H.loadingDay(H.town('Emerald Hollow'));
    if (!c) return null;
    H.holdToasts();
    H.run(9);
    return [H.frame(H.body(c), -4.5, 5.5, 2.4, 0), H.brief(c), `${H.body(c).cart.rig.cargoCount} on the bed`];
  },
  r51_hail_the_driver: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), v = H.body(c);
    if (!v || !v.standing) return null;
    H.eyes();
    const p = v.driver.pose;
    __dao.ctx.player.teleport(H.V(p.x - 2.3, v.y, p.z - 0.6), -Math.PI / 2, 0.02);
    __dao.advance(0.3);
    H.key('KeyE');
    __dao.advance(0.15);
    return __dao.ctx.village.society.bubbles.map((b) => `${b.name}: ${b.text}`);
  },
  r52_cart_on_the_trade_road: () => {
    const c = H.cartOf(H.town('Emerald Hollow'));
    if (c.phase !== 'loading' && c.phase !== 'outbound') return null;
    if (!H.ride(c, (x) => x.phase === 'outbound' && x.s > 74, 2) || !H.body(c)) return null;
    return [H.frame(H.body(c), 7, 3.4, 2.1, 0), H.brief(c)];
  },
  r53_cart_stopped_by_a_crater: () => {
    const c = H.cartOf(H.town('Emerald Hollow'));
    // Past the Border Stone, in nobody's town: a rocket crater in the road ahead of the cart.
    const cells = H.realm.road.centre, stone = H.waypoint('Border Stone');
    let from = Math.ceil(stone ? stone.s : 0) + 8;
    const level = (i) => { for (let k = -4; k <= 26; k++) if (!cells[i + k] || cells[i + k].y !== cells[i].y) return false; return true; };
    while (from < cells.length - 60 && !level(from)) from++;
    if (c.phase !== 'outbound' || c.s > from || !level(from) || !H.ride(c, (x) => x.s > from, 3)) return null;
    const at = cells[Math.round(c.s) + 22];
    __dao.ctx.voxel.explode(H.V(at.x + 0.5, at.y - 0.5, at.z + 0.5), 4);
    if (!H.ride(c, (x) => x.blocked, 1, 600) || !H.body(c)) return null;
    H.run(0.4);
    H.holdToasts();
    H.run(0.8);
    return [H.frame(H.body(c), -8, 1.5, 8, 9, 0), H.brief(c), `blocked ${c.blockedMin} min`];
  },
  r54_crew_lay_planks_and_drive_on: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), views = H.dbg.caravans;
    if (!c.blocked || !H.body(c)) return null;
    const before = views.stats.planks;
    // The realm holds a blocked cart for two hours at most; then it goes through, and its crew mend the road.
    for (let i = 0; i < 600 && views.stats.planks === before; i++) { H.dbg.setSpeed(4); __dao.advance(0.2); }
    H.dbg.setSpeed(1);
    __dao.advance(0.05);
    if (views.stats.planks === before || !H.body(c)) return null;
    H.run(0.4);
    H.holdToasts();
    return [H.frame(H.body(c), -8, 1.5, 8, 9, 0), H.brief(c)];
  },
  r55_cart_on_serpent_bridge: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), bridge = H.realm.road.bridge;
    if (c.phase !== 'outbound' || !bridge || !H.ride(c, (x) => x.s > (bridge.s0 + bridge.s1) / 2, 3) || !H.body(c)) return null;
    return [H.frame(H.body(c), 7.5, 0.9, 1.9, 0), H.brief(c)];
  },
  r56_cart_arriving_at_gorge_mouth: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), w = H.waypoint('Gorge Mouth');
    if (c.phase !== 'outbound' || !w || !H.ride(c, (x) => x.s > w.s + 9, 3) || !H.body(c)) return null;
    return [H.frame(H.body(c), 6.5, -2.4, 2.0, 0), H.brief(c)];
  },
  r57_cart_in_redstone_yard: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), t = H.town('Redstone Gorge');
    if (c.phase !== 'outbound' || !t) return null;
    const yard = t.caravanYard.arrive;
    H.stand({ x: yard.x - 4, y: yard.y, z: yard.z - 2 }, 0);
    for (let i = 0; i < 3000; i++) {
      __dao.advance(1 / 30);
      const v = H.body(c);
      if (v && c.phase === 'trading' && v.standing && Math.abs(v.speed) < 0.01 && Math.abs(v.turn) < 0.01) break;
    }
    if (c.phase !== 'trading' || !H.body(c)) return null;
    H.run(10);
    return [H.frame(H.body(c), 5.5, -4.2, 2.6, 0), H.brief(c), `${H.body(c).cart.rig.cargoCount} on the bed`];
  },
  r58_peddler_and_mule: () => {
    const c = H.peddler();
    if (!c) return null;
    // Wherever the realm has the peddler: in a yard, or on the road.
    const road = H.realm.road, cell = c.phase === 'outbound' ? H.behind(c, 5) : road.centre[Math.max(0, Math.min(road.centre.length - 1, Math.round(c.s)))];
    const yard = H.realm.settlements[c.home].caravanYard.arrive;
    H.stand(c.phase === 'outbound' ? cell : { x: yard.x - 3, y: yard.y, z: yard.z - 3 }, 0);
    H.run(1.5);
    const v = H.body(c);
    return v ? [H.frame(v, 3.6, 2.6, 1.7, 0, 0.9), H.brief(c)] : null;
  },
  r59_road_guard_beside_the_cart: () => {
    // The realm details a guard to a cart for a few days after it is robbed; this scene sets that flag to see him.
    const c = H.cartOf(H.town('Emerald Hollow'));
    if (c.phase !== 'trading') return null;
    c.escort = 1;
    const t = H.town('Redstone Gorge'), yard = t.caravanYard.arrive;
    H.stand({ x: yard.x - 14, y: yard.y, z: yard.z - 1 }, 0);
    if (!H.ride(c, (x) => x.phase === 'inbound' && x.s < H.realm.road.road.length - 60, 2) || !H.body(c)) return null;
    return [H.frame(H.body(c), 6.5, -3.4, 2.2, 0), H.brief(c), `escort ${!!H.body(c).escort}`];
  },
  // ---- the realm's papers: these run in order on one page (the desk first, then the boards, then labels)
  r60_desk_papers_not_chief: () => { H.day(); H.atBench('Redstone Gorge'); H.key('KeyE'); __dao.advance(0.3); return H.desk(); },
  r61_desk_town_page_as_chief: () => {
    H.key('Escape');
    H.atBench('Emerald Hollow');
    // Staging, as scripts/society-shots.cjs does it: the seat changes hands the way it does when the Elder agrees to step down.
    const v = H.dbg.view(H.town('Emerald Hollow').id);
    v.runtime.sim.abdicate(-1, 'stepdown');
    v.runtime.pump();
    __dao.advance(0.6);
    H.key('KeyE');
    __dao.advance(0.3);
    return [`player is Chief: ${H.world().playerIsChief(H.town('Emerald Hollow').id)}`, ...H.desk()];
  },
  r62_desk_realm_page: () => { H.key('Digit2'); return H.desk(); },
  r63_desk_tariff_preview: () => { H.keys('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'); return H.desk(); },
  r64_desk_tariff_decreed: () => { H.key('Enter'); return H.desk(); },
  r65_desk_gift_preview: () => { H.keys('ArrowDown', 'ArrowRight', 'ArrowRight'); return H.desk(); },
  r66_desk_gift_sent: () => { H.key('Enter'); return [...H.desk(), ...H.world().state.caravans.filter((c) => c.kind === 'courier' && c.phase !== 'idle').map((c) => `${c.name}: ${c.phase}, purse ${c.purse}`)]; },
  r67_desk_embargo_preview: () => { H.key('ArrowDown'); return H.desk(); },
  r68_desk_embargo_declared: () => { H.key('Enter'); return H.desk(); },
  r69_desk_embargo_lifted: () => { H.key('Enter'); return H.desk(); },
  r70_contracts_emerald: () => {
    H.key('Escape');
    const w = H.world();
    // Staging: the realm is told of every camp, as it is when one is fought, and a Famine is called
    // in the Gorge, so that both boards have work the next morning.
    for (const camp of w.state.camps) w.report({ type: 'campAssaulted', camp: camp.id });
    w.triggerMacro('famine', H.town('Redstone Gorge').id, 3);
    H.atBoard('Emerald Hollow');
    H.time(5 * 60 + 20);
    H.run(1);
    H.keys('KeyE', 'ArrowRight');
    return H.board();
  },
  r71_contract_taken: () => { H.key('Enter'); H.holdToasts(); return [...H.board(), ...H.toasts()]; },
  r72_contract_abandon_asked: () => { H.key('KeyX'); return H.board(); },
  r73_hud_contract_and_compass: () => {
    H.key('Escape');
    // West of the plaza, looking east: both towns and the delivery's town lie ahead.
    const p = H.town('Emerald Hollow').places.plaza.arrive;
    H.stand({ x: p.x - 40, y: __dao.ctx.world.surfaceY(p.x - 40, p.z), z: p.z }, -Math.PI / 2);
    __dao.advance(0.6);
    return [__dao.ctx.village.hud.contracts.map((k) => `${k.title} · ${k.left}`), [...document.querySelectorAll('.dv-compass-mk')].filter((e) => e.style.visibility === 'visible').map((e) => e.textContent || e.className)];
  },
  r74_ledger_region_famine: () => H.ledger(__dao.ctx.village.hud.ledgerTabs.findIndex((t) => t.label === 'Caravans & Region')),
  r75_contracts_gorge_delivery_due: () => {
    if (__dao.ctx.village.hud.ledgerOpen) H.key('KeyL');
    H.atBoard('Redstone Gorge');
    H.keys('KeyE', 'ArrowRight');
    return H.board();
  },
  r76_delivery_handed_over: () => {
    const B = __dao.ctx.village.hud.board, i = B.options.findIndex((o) => /HAND OVER/.test(o.tag));
    if (i < 0) return null;
    H.keys(`Digit${i + 1}`, 'Enter');
    __dao.advance(0.4);
    H.holdToasts();
    return [...H.board(), ...H.toasts()];
  },
  r77_sell_refused_where_robbed: () => {
    H.key('Escape');
    const t = H.town('Redstone Gorge'), c = H.loadingDay(t), w = H.world();
    if (!c) return null;
    // Staging: what the realm is told when the player strikes a laden cart and lifts its lots.
    w.report({ type: 'caravanStruck', id: c.id, by: 'player' });
    for (const g of Object.keys(c.cargo)) if (c.cargo[g] > 0) w.report({ type: 'cargoGrabbed', caravan: c.id, good: g, qty: c.cargo[g], by: 'player' });
    H.atBoard('Redstone Gorge');
    H.keys('KeyE', 'ArrowLeft');
    return H.board();
  },
  r78_sell_offer_other_town: () => { H.key('Escape'); H.atBoard('Emerald Hollow'); H.keys('KeyE', 'ArrowLeft'); return H.board(); },
  r79_sell_sold: () => { H.key('Enter'); H.holdToasts(); const a = H.world().snapshot().audit; return [...H.board(), ...H.toasts(), `coin ${a.coinOk ? 'balances' : 'OFF'}, goods ${a.goodsOk ? 'balance' : 'OFF'}`]; },
  r80_anvil_square_labels: () => {
    H.key('Escape');
    const t = H.town('Redstone Gorge'), p = t.places.plaza.arrive;
    H.live(t, 7 * 60, 3);
    H.cam(H.V(p.x - 25, p.y + 17, p.z + 6), H.V(p.x + 1, p.y, p.z - 4));
    H.settle();
    return H.labels();
  },
  r81_anvil_square_from_the_street: () => { const p = H.town('Redstone Gorge').places.plaza.arrive; H.eyes(); H.stand({ x: p.x - 8, y: p.y, z: p.z + 3 }, -Math.PI / 2); H.settle(); return H.labels(); },
  r82_gorge_inn_at_8_voxels: () => H.front('Ember Kettle Inn', 8, 0, -1),
  r83_emerald_plaza_labels: () => {
    const t = H.town('Emerald Hollow'), p = t.places.plaza.arrive;
    H.live(t, 9 * 60, 3);
    H.cam(H.V(p.x - 22, p.y + 16, p.z + 14), H.V(p.x + 2, p.y, p.z - 2));
    H.settle();
    return H.labels();
  },
  r84_emerald_plaza_from_the_street: () => { const p = H.town('Emerald Hollow').places.plaza.arrive; H.eyes(); H.stand({ x: p.x - 8, y: p.y, z: p.z + 3 }, -Math.PI / 2); H.settle(); return H.labels(); },
  r85_emerald_bakery_at_8_voxels: () => H.front('Golden Wheat Bakery', 8, 0, -1),
  r86_contracts_gorge_full_board: () => {
    const w = H.world(), gorge = H.town('Redstone Gorge').id;
    // Staging: a Famine is called in Emerald Hollow, so the Gorge's board also asks for food to be carried west.
    w.triggerMacro('famine', H.town('Emerald Hollow').id, 5);
    H.atBoard('Redstone Gorge');
    for (let d = 0; d < 6; d++) {
      H.time(5 * 60 + 20);
      H.run(1);
      if (w.snapshot().boards[gorge].contracts.length >= w.state.rules.contracts.perBoard) break;
    }
    H.keys('KeyE', 'ArrowRight');
    return H.board();
  },
  r87_contracts_emerald_same_morning: () => { H.key('Escape'); H.atBoard('Emerald Hollow'); H.keys('KeyE', 'ArrowRight'); return H.board(); },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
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
  await page.addStyleTag({ content: 'body.freecam .dv-xh,body.freecam .dv-pips,body.freecam .dv-hotbar,body.freecam .dv-vitals,body.freecam .dv-mode,body.freecam .dv-speed,body.freecam .dv-repair,body.freecam .dv-prompt{display:none!important}' });
  await page.evaluate(`(${HELPERS.toString()})()`);

  for (const [name, scene] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const info = await page.evaluate(`(${scene.toString()})()`);
    if (info === null) { console.log('skipped', name, '(not in this world)'); continue; }
    await page.waitForTimeout(500);
    const file = path.join(OUT, `${name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 600000 });
    console.log('saved', file, JSON.stringify(info));
  }
  console.log(errors ? `${errors} page error(s)` : 'no page errors');
  await browser.close();
  process.exit(errors ? 1 : 0);
})();
