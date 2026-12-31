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
 * The road foes (r90 on) start from a new realm and run in order too: `… <outDir> r9,r10,r11`
 * (r10 and r11 of the road come along; they change nothing these scenes use). r90–r101 are played,
 * not staged; from r102 on a camp is made to come down on a cart, and the scenes say what was arranged.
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
  const seed0 = dbg.realm.seed;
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
    /** `orbit`, on the nearest bearing with a clear sight of the point (a canopy or a roof may stand on the one asked for). */
    around(c, dx, dz, dist, up) { const q = { x: c.x + 0.5, y: c.y, z: c.z + 0.5 }; return H.fview(q, [q], dist, up, Math.atan2(dx, dz)); },
    /** A few steps in from a building's door on the way to one of its spots, looking at the spot: the room, not the door frame. */
    indoors(door, to, up = 1.7, ty = 1) {
      const dx = to.x - door.x, dz = to.z - door.z, len = Math.hypot(dx, dz) || 1;
      const at = (step) => V(door.x + 0.5 + (dx / len) * step, door.y + up, door.z + 0.5 + (dz / len) * step);
      let eye = at(Math.min(3, Math.max(0, len - 3)));
      for (const step of [3, 4, 2.5, 5, 2]) {
        const e = at(step);
        if (step > len - 2.5 || ctx.world.isSolidAt(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z))) continue;
        if (ctx.world.lineOfSight(e.x, e.y, e.z, to.x + 0.5, to.y + ty, to.z + 0.5)) { eye = e; break; }
      }
      return H.cam(eye, V(to.x + 0.5, to.y + ty, to.z + 0.5));
    },
    /** Look at one of a building's spots from the first of its other spots that has a clear line to it: a room seen from its own gallery or bar, not past the backs in the doorway. */
    overlook(site, froms, to) {
      const b = site.spots[to];
      for (const n of froms) {
        const a = site.spots[n];
        if (!a || Math.hypot(a.x - b.x, a.z - b.z) < 4) continue;
        if (ctx.world.lineOfSight(a.x + 0.5, a.y + 1.7, a.z + 0.5, b.x + 0.5, b.y + 1, b.z + 0.5)) return H.cam(V(a.x + 0.5, a.y + 1.7, a.z + 0.5), V(b.x + 0.5, b.y + 1, b.z + 0.5));
      }
      return H.indoors(site.door, b, 1.7, 0.9);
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
      const c = a.body.position;
      // The bearing asked for, unless a wall, a canopy or a lantern is in the way; closer when nothing is clear (indoors).
      H.fview(c, [c], dist, up, Math.atan2(dx, dz));
      if (H.seen < 1) H.fview(c, [c], dist * 0.55, up * 0.8, Math.atan2(dx, dz));
      return `${vs[a.vid].name} (${vs[a.vid].role}): ${vs[a.vid].action}`;
    },
    /** Stand the player in a town's plaza and let its people get to `mod` minutes of the day. */
    live(town, mod, settle = 6) { const p = town.places.plaza.arrive; H.stand({ x: p.x - 8, y: p.y, z: p.z + 3 }, -Math.PI / 2); H.time(mod); H.run(settle, 3); },
    /**
     * Toasts fade on the wall clock; keep the ones on screen until the shot is taken. A held toast
     * stays until the next scene starts (the first frame after a long scene can take many seconds
     * to draw, which a timer would not outlast); `dropHeld` clears them.
     */
    holdToasts() {
      for (const t of document.querySelectorAll('.dv-toast')) {
        const c = t.cloneNode(true);
        c.style.animation = 'none';
        c.dataset.held = '1';
        t.parentNode.appendChild(c);
        t.remove();
      }
    },
    dropHeld() { for (const t of document.querySelectorAll('.dv-toast[data-held]')) t.remove(); },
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
    // ---- road foes (r90 on): camp garrisons, live ambushes, the outlaw raid
    get S() { return dbg.realm.world.state; },
    foes: dbg.foes,
    /** The realm as a fresh page has it (Shift+G makes the next one; this asks for the first again). */
    newRealm() { H.eyes(); if (ctx.village.hud.board.open) H.key('Escape'); dbg.newRealm(seed0); __dao.advance(0.5); },
    camp(kind) { return H.S.camps.find((c) => c.kind === kind); },
    /** +1 when a caravan is rolling toward the road's far end, -1 toward its near end. */
    dirOf(c) { return (c.phase === 'outbound') === (c.dest === realm.road.road.b) ? 1 : -1; },
    roadCell(s) { return realm.road.centre[Math.max(0, Math.min(realm.road.centre.length - 1, Math.round(s)))]; },
    /** Lots on a caravan's bed, as the bed shows them. */
    nlots(c) { const lot = H.S.trade.lot; let n = 0; for (const g of Object.keys(lot)) n += Math.ceil(c.cargo[g] / lot[g]); return n; },
    coin() { return ctx.village.hud.coin; },
    pack() { return Object.entries(H.S.player.pack).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${g}`); },
    /** A key held for one frame only (a prompt answered once). */
    tap(code) {
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      __dao.advance(0.05);
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    },
    /** On the open Contracts page: put the marker on the first row whose title matches and press Enter. */
    takeRow(re) {
      const i = ctx.village.hud.board.options.findIndex((o) => re.test(o.title));
      if (i < 0) return false;
      H.keys(`Digit${i + 1}`, 'Enter'); __dao.advance(0.3);
      return true;
    },
    /** Turn the player's body to face a point, the camera in their head. */
    face(x, z, pitch = -0.05) {
      const p = ctx.player.state.position;
      ctx.player.teleport(V(p.x, p.y, p.z), Math.atan2(-(x - p.x), -(z - p.z)), pitch);
      ctx.input.releaseAll(); __dao.advance(0.05);
    },
    /** One click of the left mouse button: whatever is in the player's hand, swung once. */
    swing() { ctx.input.setMouseButton(0, true); __dao.advance(0.05); ctx.input.setMouseButton(0, false); __dao.advance(0.3); },
    /** The player `back` behind and `side` right of a cart's centre, facing it. */
    beside(v, back, side = 0, pitch = -0.2) {
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
      const x = v.x - fx * back + rx * side, z = v.z - fz * back + rz * side;
      ctx.player.teleport(V(x, v.y + 0.05, z), Math.atan2(-(v.x - x), -(v.z - z)), pitch); ctx.input.releaseAll(); __dao.advance(0.05);
    },
    /** A free camera `dist` from a body on bearing `ang` off its heading, `up` above it. */
    lookAt(v, dist, up, ang = 0.6) {
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
      return H.cam(V(v.x + (fx * Math.cos(ang) + rx * Math.sin(ang)) * dist, v.y + up, v.z + (fz * Math.cos(ang) + rz * Math.sin(ang)) * dist), V(v.x, v.y + 1, v.z));
    },
    /** A free camera `dist` from a point, `up` above it, on the bearing with the clearest sight of `pts`. */
    fview(c, pts, dist, up, prefer = 0) {
      let best = prefer, bestScore = -1e9;
      for (let k = 0; k < 16; k++) {
        const a = prefer + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 8);
        const ex = c.x + Math.sin(a) * dist, ez = c.z + Math.cos(a) * dist, ey = c.y + up;
        let score = ctx.world.isSolidAt(Math.floor(ex), Math.floor(ey), Math.floor(ez)) ? -5 : 0;
        for (const p of pts) if (ctx.world.lineOfSight(ex, ey, ez, p.x, p.y + 1.2, p.z)) score++;
        if (score > bestScore) { bestScore = score; best = a; }
      }
      H.seen = bestScore;
      return H.cam(V(c.x + Math.sin(best) * dist, c.y + up, c.z + Math.cos(best) * dist), V(c.x, c.y + 1, c.z));
    },
    /** Where the foe bodies are (and a cart's body, when given): what a camera should be able to see. */
    fpts(v) { const out = H.foes.foes.map((x) => x.body.position); if (v) out.push({ x: v.x, y: v.y, z: v.z }); return out; },
    /** Every foe body as a line, then the fights and the layer's own counts. */
    foeLines() {
      const f = H.foes, m = f.measure();
      return [
        ...f.foes.map((x) => `${x.kind}${x.runner ? ' (runner)' : ''} hp ${Math.round(x.actor.hp)}: ${x.garrison ? `at its camp${x.garrison.engaged ? ', roused' : ''}` : `${x.choice.errand} > ${x.choice.target}`}${x.carry ? `, carrying ${x.carry}` : ''}${x.shadow ? '' : ' (no shadow)'}`),
        ...f.fights.map((x) => `fight ${x.id}: ${x.age.toFixed(0)} s, ${x.tally.present} on the field, ${x.tally.beaten} beaten, ${x.tally.lootGone} away with loot`),
        `${m.foes} foes, ${m.meshes} meshes, ${m.triangles} triangles; ${f.stats.ms.toFixed(3)} ms a frame`,
        ctx.village.hud.alert ? `alert: ${ctx.village.hud.alert.kind} · ${ctx.village.hud.alert.label}` : 'no alert',
      ];
    },
    /** One beat of the player's own fight: close on the nearest foe matching `pred` and swing. False when there is none. */
    fightStep(pred = () => true) {
      const p = ctx.player.state.position; let best = null, bd = 1e9;
      for (const f of H.foes.foes) { if (f.gone || !pred(f)) continue; const d = Math.hypot(f.body.position.x - p.x, f.body.position.z - p.z); if (d < bd) { bd = d; best = f; } }
      if (!best || ctx.player.state.hp <= 0) return false;
      const q = best.body.position;
      if (bd > 2.2) { const k = (bd - 1.6) / bd; ctx.player.teleport(V(p.x + (q.x - p.x) * k, q.y + 0.05, p.z + (q.z - p.z) * k), 0, 0); }
      H.face(q.x, q.z); H.swing();
      return true;
    },
    /** Walk behind a cart as its escort, fighting whatever comes down on it, until `done(c)`. Returns the swings it took. */
    escort(c, done, each, max = 6000) {
      let fought = 0;
      for (let i = 0; i < max && !done(c); i++) {
        if (H.foes.fights.length) { dbg.setSpeed(1); if (H.fightStep((f) => !!f.fight)) fought++; else __dao.advance(0.2); continue; }
        const cell = H.behind(c, 6);
        ctx.player.teleport(V(cell.x + 0.5, cell.y + 0.05, cell.z + 0.5), 0, 0);
        dbg.setSpeed(c.ambush ? 1 : 3);
        for (let k = 0; k < 6 && !done(c); k++) __dao.advance(1 / 30);
        if (each) each(i);
      }
      dbg.setSpeed(1); __dao.advance(0.05);
      return fought;
    },
    /** Staging: only this kind of camp comes down on carts, and always ('none': nothing does). */
    threats(kind) {
      const t = H.S.rules.threats;
      for (const k of Object.keys(t.ambushPct)) t.ambushPct[k] = k === kind ? 100 : 0;
      t.quietDays = 0; t.cultDayPct = 100; t.cultDuskPct = 100;
    },
    /** Let whatever fight is on the road run out (a party's time is a minute at most). */
    quiet() { H.eyes(); for (let i = 0; i < 700 && (H.foes.fights.length || H.S.ambushes.length); i++) __dao.advance(0.1); },
    /** Skip the clock until the Emerald cart is on the road in daylight with a lot on its bed and nobody on it. */
    ladenCart(days = 10) {
      const c = H.cartOf(H.town('Emerald Hollow')), t = H.S.rules.threats, keep = { ...t.ambushPct };
      const ok = () => { const mod = H.S.minute % 1440; return (c.phase === 'outbound' || c.phase === 'inbound') && H.nlots(c) >= 1 && c.ambush === 0 && mod > 420 && mod < 960; };
      for (const k of Object.keys(t.ambushPct)) t.ambushPct[k] = 0;
      for (let d = 0; d < days * 72 && !ok(); d++) dbg.skipTo(((H.S.minute % 1440) + 20) % 1440);
      Object.assign(t.ambushPct, keep);
      __dao.advance(0.05); ctx.voxel.finishDayNightTransition();
      return ok() ? c : null;
    },
    /** Staging: the Emerald cart sent out late, so that it is on the road at dusk with a lot on its bed. */
    duskCart() {
      const S = H.S, c = H.cartOf(H.town('Emerald Hollow')), keep = S.trade.loadAt;
      S.trade.loadAt = 1110;
      let ok = false;
      for (let d = 0; d < 6 && !ok; d++) {
        const day = Math.floor(S.minute / 1440) * 1440;
        if (c.phase === 'idle') c.phaseDeadline = S.minute < day + 1110 ? day + 1110 : day + 1440 + 1110;
        dbg.skipTo(1146);
        ok = c.phase === 'outbound' && H.lots(c) > 0;
        if (!ok) dbg.skipTo(300);
      }
      S.trade.loadAt = keep;
      __dao.advance(0.05); ctx.voxel.finishDayNightTransition();
      return ok ? c : null;
    },
    /** Staging: the laden Emerald cart put just short of a camp of `kind`, the player behind it, until the camp comes down. */
    ambush(kind, { gap = 5, back = 12, escort = false, dusk = false } = {}) {
      H.eyes(); H.threats('none');
      const c = dusk ? H.duskCart() : H.ladenCart(), camp = H.camp(kind);
      if (!c || !camp) return null;
      c.delayMin = 0; c.heldUntil = 0;
      H.threats(kind);
      const d = H.dirOf(c);
      c.s = camp.roadS - d * gap; c.watchS = c.s;
      c.escort = escort ? 1 : 0;
      H.stand(H.roadCell(c.s - d * back), 0);
      dbg.caravans.snap();
      for (let i = 0; i < 240 && !H.S.ambushes.some((a) => a.caravan === c.id); i++) __dao.advance(0.05);
      if (!H.S.ambushes.some((a) => a.caravan === c.id)) return null;
      __dao.advance(0.2);
      return c;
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
  r06_road_serpent_bridge: () => { H.day(); const w = H.waypoint('Serpent Bridge'); return H.orbit(w.cell, -0.7, 1, 26, 13); },
  r07_road_serpent_bridge_deck: () => { H.day(); const b = H.realm.road.bridge; return H.cam(H.V(b.from.x - 6, b.from.y + 2.2, b.from.z + 2.5), H.V(b.to.x, b.to.y + 1, b.to.z)); },
  r08_road_milestone_wood: () => { H.day(); const w = H.waypoint('Milestone Wood'); return H.around(w.cell, -1, 0.6, 18, 7); },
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
  r18_gorge_hall_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = H.site(t, 'Red Anvil Hall'); return H.indoors(s.door, s.spots.magistrate, 1.7, 1.2); },
  r19_gorge_inn_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = H.site(t, 'Ember Kettle Inn'); const d = s.spots['dining hall']; return H.indoors(s.door, d, 1.7, 0.9); },
  r20_gorge_forge_interior: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const s = t.places.forge; return H.indoors(s.door, s.spots.anvil, 1.7, 0.8); },
  // The two night stills stand the player in the square: the HUD names the town the player is in, and the lanterns light a figure.
  r21_gorge_night: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 22 * 60, 2); const p = t.places.plaza.arrive; return H.cam(H.V(p.x - 26, p.y + 22, p.z + 8), H.V(p.x + 24, p.y, p.z - 3)); },
  r22_gorge_street_night: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 22 * 60, 2); const p = t.places.plaza.arrive; H.stand({ x: p.x - 2, y: p.y, z: p.z + 3 }, -Math.PI / 2); return H.cam(H.V(p.x - 12, p.y + 3.2, p.z + 1.5), H.V(p.x + 40, p.y + 4, p.z)); },
  r23_gorge_caravan_yard: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t || !t.caravanYard) return null; const a = t.caravanYard.arrive; return H.cam(H.V(a.x + 6, a.y + 11, a.z - 10), H.V(a.x, a.y + 1, a.z + 8)); },
  r28_gorge_forge_row: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const f = t.places.forge.arrive; return H.cam(H.V(f.x + 34, f.y + 17, f.z - 40), H.V(f.x + 4, f.y + 3, f.z - 10)); },
  r29_gorge_ore_face: () => { H.day(); const t = H.town('Redstone Gorge'); if (!t) return null; const v = t.layout.veins[2]; return H.cam(H.V(v.x - 16, 13.5, v.z + 10), H.V(v.faceX + 1, 10.5, v.faceZ + 1)); },
  // ---------------------------------------------------------------- wilderness sites
  r24_camp_broken_axle: () => { H.day(); const w = H.wild('Broken Axle Camp'); if (!w) return null; return H.orbit(w.center, -1, -0.8, 24, 12); },
  r25_camp_hollow_moon_shrine: () => { H.day(); const w = H.wild('Hollow Moon Shrine'); if (!w) return null; return H.orbit(w.center, 0.5, 1, 24, 11); },
  r26_camp_wolf_den: () => { H.day(); const w = H.realm.wilds.find((x) => x.kind.startsWith('wol')); if (!w) return null; return H.around(w.center, 1, -0.7, 20, 9); },
  r27_camp_boar_thicket: () => { H.day(); const w = H.wild('Boar Thicket'); if (!w) return null; return H.orbit(w.center, -0.8, 1, 20, 9); },
  // ---------------------------------------------------------------- the living realm (people, books, borders)
  r30_gorge_miner_at_the_face: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.action === 'mine', -1, 0.6, 9, 3.5); },
  r31_gorge_smith_at_the_forge: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.action === 'smelt' || v.action === 'forge', 0.3, 1, 5, 2); },
  r32_gorge_terrace_farmer: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 8 * 60); return H.follow(t, (v) => v.role === 'farmer', -0.6, -1, 10, 5); },
  r33_gorge_anvil_square_morning: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 7 * 60, 3); const p = t.places.plaza.arrive; const r = H.cam(H.V(p.x - 25, p.y + 17, p.z + 6), H.V(p.x + 1, p.y, p.z - 4)); H.settle(1); return r; },
  r34_gorge_supper_at_the_inn: () => { const t = H.town('Redstone Gorge'); if (!t) return null; H.live(t, 18 * 60 + 30, 8); const s = H.site(t, 'Ember Kettle Inn'); return H.overlook(s, ['balcony', 'landing', 'stage', 'bar'], 'dining hall'); },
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
    // The player waited where the cart pulls up: step out from under the ox, and frame the cart from a bearing nothing stands on.
    const v = H.body(c); H.beside(v, 6.5, 3.2);
    return [H.fview(v, [v], 8.5, 3.4, v.yaw + Math.PI + 0.65), H.brief(c), `${H.body(c).cart.rig.cargoCount} on the bed`];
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
    if (!v) return null;
    // The player behind the mule, the camera ahead of it: nobody stands between the lens and the peddler.
    H.beside(v, 5, -2.5);
    return [H.fview(v, [v], 4.6, 1.9, v.yaw + Math.PI - 0.62), H.brief(c)];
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
  // ---- the realm's papers: these run in order on one page (the desk first, then the boards, then labels).
  // They start a new realm, as r90 and r102 do: after the weeks the scenes above play through, a town
  // may be going hungry, and the council closes no gate on a hungry town.
  r60_desk_papers_not_chief: () => { H.newRealm(); H.day(); H.atBench('Redstone Gorge'); H.key('KeyE'); __dao.advance(0.3); return H.desk(); },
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
  r87_contracts_emerald_same_morning: () => { H.key('Escape'); H.atBoard('Emerald Hollow'); H.keys('KeyE', 'ArrowRight'); return H.board(); },  // ---------------------------------------------------------------- road foes (r90 on)
  // r90–r101 are one play-through on a new realm, by the player's own hand: the player is stood
  // where a player would walk and the clock is skipped as N skips it, but nothing is reported to
  // the realm from here and no rule is touched. Run them together (`r9,r10`): each leans on the last.
  r90_camp_assault_makes_it_known: () => {
    H.newRealm();
    const camp = H.camp('bandits'), site = H.wild('Broken Axle Camp');
    if (!camp || !site) return null;
    const before = camp.known, c = site.center;
    H.eyes(); H.stand({ x: c.x + 2, y: c.y, z: c.z - 3 }, 0);
    for (let i = 0; i < 160 && !camp.known; i++) __dao.advance(0.05);
    for (let i = 0; i < 80 && H.foes.foes.filter((x) => x.garrison).length < camp.strength; i++) __dao.advance(0.05);
    for (let i = 0; i < 60 && !H.foes.foes.some((x) => x.garrison && x.telegraph > 0.3); i++) __dao.advance(0.05);
    const p = __dao.ctx.player.state.position; H.holdToasts();
    H.fview({ x: p.x, y: p.y, z: p.z }, [...H.fpts(null), p], 9, 4.5, -2.3);
    return [`known before ${before}, after ${camp.known}`, `strength ${camp.strength}`, ...H.foeLines()];
  },
  r91_clear_notice_next_morning: () => {
    H.atBoard('Redstone Gorge'); H.time(5 * 60 + 20); H.run(1);
    H.keys('KeyE', 'ArrowRight'); __dao.advance(0.3);
    return H.board();
  },
  r92_clear_contract_taken: () => { const ok = H.takeRow(/Clear Roadside Bandits/); H.holdToasts(); return [`taken ${ok}`, ...H.board(), ...H.toasts()]; },
  r93_escort_contract_taken: () => {
    let k = null;
    for (let d = 0; d < 5 && !k; d++) {
      k = H.S.contracts.find((x) => x.kind === 'escort' && x.state === 'open');
      if (!k) { H.key('Escape'); H.atBoard('Redstone Gorge'); H.time(5 * 60 + 20); H.run(1); }
    }
    if (!k) return null;
    H.key('Escape'); __dao.advance(0.2);
    H.atBoard(H.realm.settlements[k.poster].name); H.keys('KeyE', 'ArrowRight'); __dao.advance(0.3);
    const ok = H.takeRow(/Escort Caravan/); H.holdToasts();
    window.__escort = k.id;
    return [`taken ${ok}`, ...H.board(), ...H.toasts()];
  },
  r94_escort_marker_follows_the_cart: () => {
    const { ctx } = __dao, k = H.S.contracts.find((x) => x.id === window.__escort);
    if (!k) return null;
    const c = H.S.caravans.find((x) => x.id === k.caravan), s0 = c.s;
    H.key('Escape'); __dao.advance(0.2); H.eyes();
    let worst = 0, n = 0;
    const mark = () => ctx.village.hud.compass.find((m) => m.kind === 'escort');
    const each = () => { const m = mark(); if (m) { worst = Math.max(worst, Math.hypot(m.x - c.x, m.z - c.z)); n++; } };
    const yard = H.realm.settlements[c.home].caravanYard.arrive;
    H.stand({ x: yard.x + 5, y: yard.y, z: yard.z + 3 }, 0);
    for (let i = 0; i < 4000 && c.phase !== 'outbound' && k.state === 'accepted'; i++) { H.dbg.setSpeed(3); __dao.advance(0.1); each(); }
    H.dbg.setSpeed(1);
    window.__fought = H.escort(c, (x) => Math.abs(x.s - s0) > 150 || x.phase !== 'outbound' || k.state !== 'accepted', each);
    const v = H.body(c); if (v) H.beside(v, 6, -2.6, -0.1);
    const m = mark();
    return [`contract ${k.state}`, H.brief(c), m ? `marker "${m.label}" at ${m.x.toFixed(1)}, ${m.z.toFixed(1)}; cart at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}` : 'no escort marker', `widest gap in ${n} looks: ${worst.toFixed(2)}`, ...[...document.querySelectorAll('.dv-compass-mk')].filter((e) => e.style.visibility === 'visible').map((e) => e.textContent || e.className)];
  },
  r95_escort_paid_at_the_gate: () => {
    const k = H.S.contracts.find((x) => x.id === window.__escort);
    if (!k) return null;
    const c = H.S.caravans.find((x) => x.id === k.caravan), coin = H.coin();
    const fought = H.escort(c, (x) => x.phase !== 'outbound' || k.state !== 'accepted') + (window.__fought || 0);
    __dao.advance(0.4); H.holdToasts();
    // The cart in its yard, from outside it (a place beside a parked cart is as often inside a shed wall).
    const v = H.body(c); if (v) { H.beside(v, 6, 3); H.fview(v, [v], 9, 3.4, v.yaw + Math.PI + 0.6); }
    return [`contract ${k.state}`, H.brief(c), `coin ${coin} > ${H.coin()}`, `swings on the way ${fought}`, ...H.toasts()];
  },
  r96_camp_cleared_contract_paid: () => {
    const camp = H.camp('bandits'), site = H.wild('Broken Axle Camp'), coin = H.coin();
    const k = H.S.contracts.find((x) => x.kind === 'clear' && x.camp === camp.id);
    const c = site.center;
    H.eyes(); H.stand({ x: c.x + 2, y: c.y, z: c.z - 3 }, 0); __dao.advance(1);
    let swings = 0;
    for (; swings < 120 && camp.strength > 0; swings++) if (!H.fightStep((f) => !!f.garrison)) __dao.advance(0.25);
    __dao.advance(0.3); H.holdToasts();
    // The empty camp, through the player's own eyes.
    H.stand({ x: c.x + 2, y: c.y, z: c.z - 3 }, 0); H.face(c.x + 0.5, c.z + 4.5); H.holdToasts();
    return [`strength ${camp.strength} after ${swings} swings`, `contract ${k ? k.state : 'none'}`, `coin ${coin} > ${H.coin()}`, ...H.toasts()];
  },
  r97_outlaw_raid_lot_leaves_the_bed: () => {
    const { ctx } = __dao; H.eyes();
    // A laden cart on its way out, still on its own town's side of the border: the far town has not heard, and has coin.
    const border = H.S.roads[0].borderS;
    let c = null;
    for (let i = 0; i < 500 && !c; i++) {
      c = H.S.caravans.find((x) => x.kind === 'cart' && x.phase === 'outbound' && H.lots(x) > 0 && x.ambush === 0 && (H.dirOf(x) > 0 ? x.s > 30 && x.s < border - 60 : x.s < 440 && x.s > border + 60)) || null;
      if (!c) H.dbg.skipTo(((H.S.minute % 1440) + 10) % 1440);
    }
    if (!c) return null;
    H.stand(H.roadCell(c.s - H.dirOf(c) * 2.6), 0); H.dbg.caravans.snap(); __dao.advance(0.3);
    const v = H.body(c); if (!v) return null;
    const was = `${H.brief(c)}; pack ${H.pack().join(', ') || 'empty'}; heat ${H.dbg.realm.hereSim.state.crime.heat} in ${H.dbg.realm.hereSim.name}`;
    for (let i = 0; i < 5 && !H.foes.heldUp.size; i++) { H.beside(v, 2.5); H.swing(); }
    // every lot but the last, then the last one in mid-air for the picture
    for (let i = 0; i < 8 && H.nlots(c) > 1; i++) { H.beside(v, 2.6, 0.9, -0.3); __dao.advance(0.05); H.tap('KeyE'); __dao.advance(0.7); }
    H.beside(v, 2.6, 0.9, -0.3); __dao.advance(0.05);
    const prompt = ctx.village.hud.prompt ? ctx.village.hud.prompt.text : 'no prompt';
    H.tap('KeyE'); __dao.advance(0.18); H.holdToasts();
    H.lookAt(v, 5.2, 2.3, 2.5);
    window.__robbed = H.dbg.realm.hereSim.name;
    return [was, `[E] ${prompt}`, `${H.brief(c)}; pack ${H.pack().join(', ')}; heat ${H.dbg.realm.hereSim.state.crime.heat}, guards ${ctx.village.hud.alarm}`, `lots in the air ${H.foes.flying.length}`, ...H.toasts()];
  },
  r98_sell_refused_where_robbed: () => {
    if (!window.__robbed) return null;
    H.eyes(); H.atBoard(window.__robbed); H.keys('KeyE', 'ArrowLeft'); __dao.advance(0.3);
    return H.board();
  },
  r99_sell_in_the_other_town: () => {
    if (!window.__robbed) return null;
    window.__other = H.realm.settlements.find((s) => s.name !== window.__robbed).name;
    H.key('Escape'); __dao.advance(0.2); H.atBoard(window.__other); H.keys('KeyE', 'ArrowLeft'); __dao.advance(0.3);
    return H.board();
  },
  r100_sold_before_the_news: () => {
    if (!window.__robbed) return null;
    const coin = H.coin(); H.key('Enter'); __dao.advance(0.3); H.holdToasts();
    const a = H.world().snapshot().audit;
    return [`coin ${coin} > ${H.coin()}`, ...H.board(), ...H.toasts(), `coin ${a.coinOk ? 'balances' : 'OFF'}, goods ${a.goodsOk ? 'balance' : 'OFF'}`];
  },
  r101_refused_once_the_news_arrives: () => {
    if (!window.__robbed) return null;
    // Asking to sell none moves nothing and says whether this town would buy (the Sell page asks the same each frame).
    const probe = () => H.world().sellPack('grain', 0).reason;
    const first = probe(), m0 = H.S.minute; let heard = '';
    H.key('Escape'); __dao.advance(0.2);
    for (let i = 0; i < 300 && heard === ''; i++) { H.dbg.skipTo(((H.S.minute % 1440) + 30) % 1440); H.atBoard(window.__other); const r = probe(); if (/heard/.test(r)) heard = r; }
    H.keys('KeyE', 'ArrowLeft'); __dao.advance(0.3);
    const a = H.world().snapshot().audit;
    return [`before: ${first}`, `after ${H.S.minute - m0} minutes: ${heard}`, ...H.board(), `coin ${a.coinOk ? 'balances' : 'OFF'}, goods ${a.goodsOk ? 'balance' : 'OFF'}`];
  },
  // Staged from here on: one kind of camp is made to come down, always, on a cart put just short of it.
  r102_bandit_ambush_on_the_trade_road: () => {
    H.newRealm();
    const c = H.ambush('bandits', { escort: true, back: 12 });
    if (!c) return null;
    __dao.advance(2.6); H.holdToasts();
    const v = H.body(c);
    H.fview(v, H.fpts(v), 10, 3.6, 2.2);
    return [H.brief(c), ...H.foeLines()];
  },
  r103_ambush_alarm_and_edge_arrow: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), v = H.body(c);
    if (!v || !H.foes.fights.length) return null;
    H.eyes(); __dao.advance(0.3);
    // The fight a quarter-turn off to one side: the plate, the compass marker and the arrow at the screen's edge.
    const p = __dao.ctx.player.state.position, a = Math.atan2(v.x - p.x, v.z - p.z) + 1.25;
    H.face(p.x + Math.sin(a) * 10, p.z + Math.cos(a) * 10);
    const alert = __dao.ctx.village.hud.alert;
    return [alert ? `${alert.kind}: ${alert.label}` : 'no alert', ...H.foeLines()];
  },
  r104_bandit_runs_with_a_lot: () => {
    if (!H.foes.fights.length) return null;
    H.eyes();
    for (let i = 0; i < 200 && !H.foes.foes.some((x) => x.carry); i++) __dao.advance(0.1);
    __dao.advance(0.5); H.holdToasts();
    const f = H.foes.foes.find((x) => x.carry);
    if (!f) return ['nobody got a hand on a lot', ...H.foeLines()];
    // From behind it, up the trail it is running.
    const p = f.body.position, hx = f.home.x + 0.5 - p.x, hz = f.home.z + 0.5 - p.z, hl = Math.hypot(hx, hz) || 1;
    H.cam(H.V(p.x - (hx / hl) * 7.5 + (hz / hl) * 3.4, p.y + 3.4, p.z - (hz / hl) * 7.5 - (hx / hl) * 3.4), H.V(p.x, p.y + 1.1, p.z));
    return H.foeLines();
  },
  r105_wolves_harry_the_ox: () => {
    H.quiet();
    const c = H.ambush('wolves', { back: 14 });
    if (!c) return null;
    for (let i = 0; i < 80 && !H.foes.foes.some((x) => x.fight && x.telegraph > 0.2 && x.choice.target === 'animal'); i++) __dao.advance(0.1);
    H.holdToasts();
    const v = H.body(c);
    H.fview(v, H.fpts(v), 9, 3, 1.6);
    return [H.brief(c), ...H.foeLines()];
  },
  r106_wolves_at_30_voxels: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), v = H.body(c);
    if (!v || !H.foes.fights.length) return null;
    __dao.advance(0.4);
    H.fview(v, H.fpts(v), 30, 5, 1.6);
    return H.foeLines();
  },
  r107_boar_charges_the_cart: () => {
    H.quiet();
    const c = H.ambush('boar', { back: 14 });
    if (!c) return null;
    for (let i = 0; i < 200 && !H.foes.foes.some((x) => x.fight && x.charging); i++) __dao.advance(0.05);
    H.holdToasts();
    const v = H.body(c);
    H.fview(v, H.fpts(v), 9, 2.6, 1.6);
    return [H.brief(c), ...H.foeLines()];
  },
  r108_boar_at_30_voxels: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), v = H.body(c);
    if (!v || !H.foes.fights.length) return null;
    H.fview(v, H.fpts(v), 30, 5, 1.6);
    return H.foeLines();
  },
  r109_ambush_walked_away: () => {
    H.quiet();
    const { ctx } = __dao, c = H.ambush('wolves', { back: 14 });
    if (!c) return null;
    __dao.advance(2.5);
    const was = `${H.foes.fights.length} fight, ${H.foes.foes.filter((x) => x.fight).length} foes on the cart, alert ${ctx.village.hud.alert ? ctx.village.hud.alert.label : 'none'}`;
    // Back down the road until the cart is out of earshot: the fight is handed back to the dice.
    const d = H.dirOf(c), far = 158;
    let cell = null;
    for (let back = 150; back < 420 && !cell; back += 10) { const q = H.roadCell(c.s - d * back); if (Math.hypot(q.x - c.x, q.z - c.z) > far) cell = q; }
    if (!cell) return [was, 'the road is not long enough to walk away on'];
    H.eyes(); H.stand(cell, 0); __dao.advance(1); H.face(c.x, c.z); H.holdToasts();
    const a = H.S.ambushes.find((x) => x.caravan === c.id), p = ctx.player.state.position;
    return [was, `${Math.hypot(c.x - p.x, c.z - p.z).toFixed(0)} voxels off: ${H.foes.fights.length} fights, ${H.foes.foes.filter((x) => x.fight).length} foes on the cart, alert ${ctx.village.hud.alert ? ctx.village.hud.alert.label : 'none'}, abandoned ${H.foes.stats.abandoned}`, a ? `ambush ${a.id} live ${a.live}, the dice fall in ${a.resolveAt - H.S.minute} min` : 'the dice have settled it', H.brief(c), ...H.toasts()];
  },
  r110_cultist_ambush_at_dusk: () => {
    H.quiet();
    const c = H.ambush('cultists', { back: 12, dusk: true });
    if (!c) return null;
    // Until the Elder has just loosed its volley (or, failing that, an acolyte its orb).
    const loosed = (kind) => H.foes.foes.find((x) => x.fight && x.kind === kind && x.age > 1 && x.sinceStrike < 0.25);
    let who = null;
    for (let i = 0; i < 240 && !(who = loosed('elder')); i++) __dao.advance(0.05);
    for (let i = 0; i < 160 && !who && !(who = loosed('acolyte')); i++) __dao.advance(0.05);
    __dao.advance(0.1); H.holdToasts();
    const v = H.body(c);
    H.fview(v, H.fpts(v), 16, 6, 0);
    return [H.brief(c), who ? `the ${who.kind} has just loosed` : 'nobody has thrown yet', ...H.foeLines()];
  },
  r111_cultists_through_the_players_eyes: () => {
    const c = H.cartOf(H.town('Emerald Hollow')), v = H.body(c);
    if (!v || !H.foes.fights.length) return null;
    H.eyes();
    const elder = H.foes.foes.find((x) => x.fight && x.kind === 'elder') || H.foes.foes.find((x) => x.fight);
    if (!elder) return null;
    for (let i = 0; i < 200 && elder.telegraph < 0.5 && !elder.gone; i++) __dao.advance(0.05);
    H.face(elder.body.position.x, elder.body.position.z); H.holdToasts();
    return [`${elder.kind} winding up: ${elder.telegraph.toFixed(2)} s`, ...H.foeLines()];
  },
  r112_outlaw_wanted_after_a_second_cart: () => {
    const { ctx } = __dao;
    H.quiet(); H.threats('none');
    // Two caravans on the road in one daylight; staging: the second is put just behind the first, so both are struck in one town's law.
    const onRoad = (x) => x.phase === 'outbound' || x.phase === 'inbound';
    let c = null, c2 = null;
    for (let i = 0; i < 600 && !c2; i++) {
      const mod = H.S.minute % 1440, on = H.S.caravans.filter(onRoad);
      if (on.length >= 2 && mod > 420 && mod < 960) { c = on.find((x) => x.kind === 'cart') || on[0]; c2 = on.find((x) => x !== c); }
      else H.dbg.skipTo((mod + 20) % 1440);
    }
    if (!c2) return null;
    __dao.advance(0.05); ctx.voxel.finishDayNightTransition();
    const strike = (x) => {
      H.eyes(); H.stand(H.roadCell(x.s - H.dirOf(x) * 2.6), 0); H.dbg.caravans.snap(); __dao.advance(0.4);
      const v = H.body(x); if (!v) return false;
      for (let i = 0; i < 5 && !H.foes.heldUp.has(x.id); i++) { H.beside(v, 2.5); H.swing(); }
      return H.foes.heldUp.has(x.id);
    };
    const one = strike(c);
    c2.s = Math.max(20, Math.min(H.realm.road.centre.length - 20, c.s - 14 * H.dirOf(c))); c2.watchS = c2.s;
    const two = strike(c2);
    __dao.advance(0.4); const v = H.body(c2); if (v) H.beside(v, 3.4, 1.2, -0.15); H.holdToasts();
    const crime = H.dbg.realm.hereSim.state.crime;
    return [`struck ${c.name}: ${one}`, `struck ${c2.name}: ${two}`, `heat ${crime.heat} in ${H.dbg.realm.hereSim.name}: ${crime.level}; the HUD says ${ctx.village.hud.alarm}`, ...H.toasts()];
  },
  r113_guards_come_for_the_outlaw: () => {
    const { ctx } = __dao, t = H.realm.settlements[H.dbg.realm.here];
    if (ctx.village.hud.alarm !== 'hostile') return null;
    const p = t.places.plaza.arrive;
    H.eyes(); H.stand({ x: p.x, y: p.y, z: p.z }, 0); __dao.advance(1.5);
    const rigs = H.dbg.view(t.id).guards.rigs;
    const dist = (r) => Math.hypot(r.actor.body.position.x - ctx.player.state.position.x, r.actor.body.position.z - ctx.player.state.position.z);
    const hp = ctx.player.state.hp;
    for (let i = 0; i < 48 && !rigs.some((r) => r.fighting && dist(r) < 9); i++) __dao.advance(0.25);
    let g = rigs[0]; for (const r of rigs) if (r.fighting && (!g.fighting || dist(r) < dist(g))) g = r;
    H.face(g.actor.body.position.x, g.actor.body.position.z); H.holdToasts();
    return [`${t.name}: ${ctx.village.hud.alarm}`, `hp ${hp} > ${ctx.player.state.hp}`, ...rigs.map((r) => `guard ${r.fighting ? 'after you' : 'at ease'} (${r.brain.state}), ${dist(r).toFixed(0)} voxels off`)];
  },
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
    await page.evaluate(() => H.dropHeld());
    const info = await page.evaluate(`(${scene.toString()})()`);
    if (info === null) { console.log('skipped', name, '(not in this world)'); continue; }
    // The stills (r01 to r29) move the camera a long way at once: let the building labels finish fading in and out.
    if (/^r[0-2]\d_/.test(name)) await page.evaluate(() => H.settle(1));
    await page.waitForTimeout(500);
    const file = path.join(OUT, `${name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 600000 });
    console.log('saved', file, JSON.stringify(info));
  }
  console.log(errors ? `${errors} page error(s)` : 'no page errors');
  await browser.close();
  process.exit(errors ? 1 : 0);
})();
