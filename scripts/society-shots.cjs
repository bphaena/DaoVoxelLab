/**
 * Phase 1 · Step 3 ("Words to me") screenshots + perf probe.
 *
 *   npm run dev                                    # in one terminal
 *   node scripts/society-shots.cjs                 # all scenes -> docs/screenshots/society/
 *   node scripts/society-shots.cjs <url> s10,s31   # only some (the whole group still runs, in order)
 *   node scripts/society-shots.cjs <url> perf      # perf probe only -> docs/screenshots/society/perf.json
 *
 * Scenes are staged through window.__dao with the game paused and stepped deterministically.
 * Each group starts from a freshly loaded village, so a jailed or crowned player in one group
 * never leaks into the next. Conversations are opened the way a player opens them: walk up, press E.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : 'http://localhost:5173/?shot=1';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'society');
const onlyArg = process.argv[2] && !process.argv[2].startsWith('http') ? process.argv[2] : process.argv[3];
const ONLY = onlyArg ? onlyArg.split(',') : null;

/** Installed once per page load: staging helpers shared by every scene. */
const HELPERS = () => {
  const { ctx, THREE } = __dao;
  const dbg = ctx.village.debug;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const H = (window.H = {
    V,
    get rt() { return dbg.runtime; },
    get sim() { return dbg.runtime.sim; },
    get S() { return dbg.runtime.sim.state; },
    get soc() { return dbg.society; },
    get hud() { return ctx.village.society; },
    time(mod) {
      dbg.skipTo(mod);
      __dao.advance(0.3);
      ctx.voxel.finishDayNightTransition();
    },
    /** Step the game at a sim speed until pred() holds; returns seconds spent, -1 on timeout. */
    until(pred, maxSeconds = 240, speed = 2) {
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
      ctx.voxel.debugCamera(V(...eye), V(...target));
      ctx.voxel.finishDayNightTransition();
      __dao.advance(0.05);
      __dao.advance(0.3);
    },
    /** A free eye that sees every target with open air in between, as far back as the room allows. */
    frame(targets, lo = 3.5, hi = 8, look = null, from = null) {
      const pts = targets.map((t) => V(...t));
      const c = pts.reduce((a, q) => a.add(q), V(0, 0, 0)).multiplyScalar(1 / pts.length);
      const solid = (x, y, z) => ctx.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
      let best = null;
      for (let dx = -hi; dx <= hi; dx += 0.5) for (let dz = -hi; dz <= hi; dz += 0.5) for (const dy of [1.2, 1.7, 2.2]) {
        const r = Math.hypot(dx, dz);
        if (r < lo || r > hi) continue;
        const x = c.x + dx, y = c.y + dy, z = c.z + dz;
        if (solid(x, y, z) || solid(x + 0.7, y, z) || solid(x - 0.7, y, z) || solid(x, y, z + 0.7) || solid(x, y, z - 0.7) || solid(x, y + 0.6, z)) continue;
        let ok = true, spread = 0;
        for (const q of pts) {
          const d = Math.hypot(q.x - x, q.y - y, q.z - z);
          if (ctx.world.raycast(x, y, z, (q.x - x) / d, (q.y - y) / d, (q.z - z) / d, d - 1.3)) { ok = false; break; }
          const toC = Math.atan2(c.x - x, c.z - z), toQ = Math.atan2(q.x - x, q.z - z);
          spread = Math.max(spread, Math.abs(Math.atan2(Math.sin(toQ - toC), Math.cos(toQ - toC))));
        }
        if (!ok || spread > 0.6) continue;
        const score = (from ? -Math.hypot(x - from[0], z - from[1]) : r) - spread * 6 - Math.abs(dy - 1.7);
        if (!best || score > best.score) best = { x, y, z, score };
      }
      if (!best) return false;
      const at = look ? V(...look) : c;
      H.cam([best.x, best.y, best.z], [at.x, at.y + 0.3, at.z]);
      return [best.x, best.y, best.z];
    },
    /** A free eye square-on to two people, on whichever side has open air. */
    side(pa, pb, dist = 4.4, up = 1.7) {
      const m = pa.clone().add(pb).multiplyScalar(0.5);
      const n = V(-(pb.z - pa.z), 0, pb.x - pa.x).normalize();
      let pick = null;
      for (const sgn of [1, -1]) for (const d of [dist, dist * 0.75, dist * 0.55]) {
        const x = m.x + n.x * d * sgn, y = m.y + up, z = m.z + n.z * d * sgn;
        if (ctx.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
        if (ctx.world.raycast(x, y, z, -n.x * sgn, 0, -n.z * sgn, d - 0.6)) continue;
        if (!pick || d > pick.d) pick = { x, y, z, d };
      }
      if (!pick) return false;
      H.cam([pick.x, pick.y, pick.z], [m.x, m.y + 1.25, m.z]);
      return true;
    },
    /** Back to the player's own eyes. */
    eyes() { document.body.classList.remove('freecam'); ctx.voxel.debugCamera(null); },
    pos(i) { const p = dbg.runtime.actors[i].body.position; return V(p.x, p.y, p.z); },
    name(i) { return dbg.runtime.sim.state.villagers[i].name; },
    key(code) {
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      __dao.advance(0.05);
      for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      __dao.advance(0.12);
    },
    /** Click the first visible element under `scope` whose text starts with `text`. */
    click(scope, text) {
      const want = text.toLowerCase();
      for (const root of document.querySelectorAll(scope)) {
        for (const node of root.querySelectorAll('button, .dv-chip, [role=button]')) {
          if (node.offsetParent === null) continue;
          if (node.textContent.trim().toLowerCase().startsWith(want)) { node.click(); __dao.advance(0.15); return true; }
        }
      }
      return false;
    },
    /** Stand in front of a villager, looking at them, at an offset that has a clear line to them. */
    face(vid, dist = 2.3) {
      const p = H.pos(vid);
      let best = null;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = p.x + Math.sin(a) * dist, z = p.z + Math.cos(a) * dist;
        const fx = Math.floor(x), fy = Math.floor(p.y + 0.01), fz = Math.floor(z);
        if (ctx.world.isSolid(fx, fy, fz) || ctx.world.isSolid(fx, fy + 1, fz) || !ctx.world.isSolid(fx, fy - 1, fz)) continue;
        if (ctx.world.raycast(x, p.y + 1.5, z, -Math.sin(a), 0, -Math.cos(a), dist - 0.4)) continue;
        // Prefer the side the villager is facing, so the shot shows a face rather than a back.
        const yaw = dbg.runtime.actors[vid].body.yaw;
        const score = Math.cos(a - (yaw + Math.PI));
        if (!best || score > best.score) best = { a, x, z, score };
      }
      if (!best) best = { a: 0, x: p.x, z: p.z + dist };
      ctx.player.teleport(V(best.x, p.y, best.z), best.a, -0.06);
      ctx.player.heal?.(999);
      __dao.advance(0.3);
      return ctx.village.hud.prompt;
    },
    talk(vid) {
      const prompt = H.face(vid);
      H.key('KeyE');
      return { prompt, open: H.hud.talk.open, name: H.hud.talk.name };
    },
    log() { return H.hud.talk.log.map((l) => `${l.who}: ${l.parts.map((p) => p.text).join('')}`); },
    coin() {
      const S = H.S;
      let total = S.treasury + S.player.coin;
      for (const v of S.villagers) total += v.coin;
      return `${total}/${H.sim.coinExpected}`;
    },
    /** The player's own blast: the voxels go, and the combat event that carries the blame goes with them. */
    blast(at, radius) {
      const removed = ctx.voxel.explode(at, radius);
      ctx.events.emit('explosion', { position: at.clone(), radius, removed: removed.length, source: 'player' });
      return removed.length;
    },
    chronicle(n = 5) { return H.soc.debug.bridge().social.chronicle.slice(-n).map((e) => e.text); },
    /** Turn the open Ledger to its Chronicle & Web tab, which sits after the towns' books and the region. */
    chronTab(filter) { ctx.village.debug.ledger(ctx.village.hud.ledgerTabs.findIndex((t) => t.kind === 'chronicle'), filter); },
  });
};

const FRAMED = (targets, lo, hi, look = null, from = null, mod = 12 * 60) => `() => { H.time(${mod}); const eye = H.frame(${JSON.stringify(targets)}, ${lo}, ${hi}, ${JSON.stringify(look)}, ${JSON.stringify(from)}); return { eye, props: __dao.ctx.voxel.props.props.length }; }`;
const ROOM = (eye, target, mod = 12 * 60) => `() => { H.time(${mod}); H.cam(${JSON.stringify(eye)}, ${JSON.stringify(target)}); return { props: __dao.ctx.voxel.props.props.length }; }`;

const GROUPS = [
  // ------------------------------------------------------------------ furnished village
  {
    name: 'rooms',
    scenes: {
      's01-jade-cloud-pavilion-court': ROOM([128.5, 11.5, 100.5], [128.5, 11.3, 91]),
      's02-drunken-crane-inn': ROOM([94.5, 12.8, 113.5], [84, 10.6, 104], 19 * 60),
      's03-golden-wheat-bakery': ROOM([146.5, 12.4, 173.5], [142.5, 10.8, 168.5]),
      's04-iron-crane-forge': ROOM([168.0, 12.4, 174.0], [164, 10.8, 169]),
      's05-dojo-wooden-dummies': FRAMED([[161, 10.9, 110], [165, 10.9, 110], [173.4, 10.9, 108.4]], 5, 11, [166, 10.4, 109.5], [156.5, 112.5]),
      's06-cottage-bed-and-tea-table': FRAMED([[113.0, 10.6, 214.6], [114.1, 11.5, 219.4]], 2, 4.4),
      's07-village-notice-board': ROOM([139.5, 11.5, 112], [139.5, 10.5, 107]),
      's08-watchtower-jail-cell-bars': ROOM([104.5, 12.0, 84.5], [104.5, 11.2, 78]),
      's09-cave-spirit-crystal': ROOM([224, 28, 26], [230, 26, 20]),
    },
  },
  // ------------------------------------------------------------------ talking
  {
    name: 'talk',
    scenes: {
      's10-walk-up-press-e': () => {
        H.time(10 * 60);
        const prompt = H.face(2);
        const p = __dao.ctx.player.state.position;
        const side = H.side(H.pos(2), H.V(p.x, p.y, p.z), 4.2, 1.6);
        return { prompt, side };
      },
      's11-lego-conversation-quick-replies': () => {
        H.eyes();
        H.key('KeyE');
        H.key('Digit1');
        H.key('Digit2');
        return { open: H.hud.talk.open, earshot: H.hud.talk.earshot, quick: H.hud.talk.quick.map((q) => q.label), log: H.log() };
      },
      's12-lego-composer-tell-about': () => {
        const ok = H.click('.dv-talk-verbs', 'Tell');
        return { ok };
      },
      's13-pull-aside-and-follow-ups': () => {
        const aside = H.click('.dv-talk-ear', 'Pull aside');
        H.click('.dv-talk-verbs', 'Flatter');
        const said = H.click('.dv-talk-options .dv-talk-row:last-child', '');
        const follow = H.hud.talk.followUps.map((f) => f.label);
        return { aside, said, private: H.hud.talk.private, follow, log: H.log().slice(-3) };
      },
      's14-elder-business-in-the-dialog': () => {
        H.key('Escape');
        const t = H.talk(0);
        return { ...t, actions: H.hud.talk.actions.map((a) => `${a.label}${a.enabled ? '' : ' (off)'}`) };
      },
      's15-job-board-from-the-dialog': () => {
        const ok = H.click('.dv-talk', 'Town jobs');
        return { ok, board: __dao.ctx.village.hud.board.open, title: __dao.ctx.village.hud.board.title };
      },
      's16-blacksmith-temper-and-donate': () => {
        H.key('Escape');
        // A pouch worth donating, so the forge's buttons are live.
        H.S.player.loot.ore = 5; H.S.player.loot.shards = 6;
        const t = H.talk(3);
        return { ...t, actions: H.hud.talk.actions.map((a) => `${a.label}${a.enabled ? '' : ' (off)'}`) };
      },
      's17-villagers-talk-among-themselves': () => {
        H.key('Escape');
        const { ctx } = __dao;
        H.time(19 * 60 + 20); // supper at the inn: half the village in one room
        ctx.player.teleport(H.V(90.5, 10, 116.5), 0, 0);
        H.cam([94.5, 12.8, 113.5], [84, 10.6, 104]);
        const t = H.until(() => H.hud.bubbles.length >= 2 && H.hud.bubbles.every((b) => b.left > 1.8), 300, 1);
        const b = H.hud.bubbles[0];
        if (b) {
          const others = H.hud.bubbles.slice(1);
          const m = others.reduce((a, q) => a.add(H.V(q.x, q.y, q.z)), H.V(b.x, b.y, b.z)).multiplyScalar(1 / (others.length + 1));
          const out = H.V(94.5 - m.x, 0, 113.5 - m.z).normalize();
          H.cam([m.x + out.x * 5.2, m.y + 0.5, m.z + out.z * 5.2], [m.x, m.y - 1.1, m.z]);
        }
        return { t, bubbles: H.hud.bubbles.map((q) => `${q.name}: ${q.text}`) };
      },
      's18-rivals-duel-in-the-street': () => {
        const { ctx } = __dao;
        H.eyes();
        H.time(15 * 60);
        // The two awake neighbours standing nearest each other out of doors: a rivalry boiling over where it stands.
        const awake = H.S.villagers.filter((v) => v.role !== 'guard' && v.id > 1 && v.action !== 'sleep' && !v.at).map((v) => v.id);
        let pair = null;
        for (const a of awake) for (const b of awake) {
          if (a >= b) continue;
          const d = H.pos(a).distanceTo(H.pos(b));
          if (d > 2 && (!pair || d < pair.d)) pair = { a, b, d };
        }
        const { a, b } = pair;
        const m0 = H.pos(a).add(H.pos(b)).multiplyScalar(0.5);
        ctx.player.teleport(H.V(m0.x + 7, ctx.world.surfaceY(m0.x + 7, m0.z + 7), m0.z + 7), 0, 0);
        H.cam([m0.x + 5, m0.y + 3, m0.z + 6], [m0.x, m0.y + 1, m0.z]);
        H.soc.duels.stage(a, b, a);
        const staged = () => H.soc.duels.staged[0];
        const t = H.until(() => !staged() || staged().phase === 'fight', 60, 1);
        const side = H.side(H.pos(a), H.pos(b), 5, 1.7);
        for (let i = 0; i < 400 && staged() && staged().turn < 2; i++) __dao.step(1 / 60);
        for (let i = 0; i < 30; i++) __dao.step(1 / 60);
        return { t, side, turn: staged() && staged().turn, apart: +pair.d.toFixed(1), a: H.name(a), b: H.name(b), phase: staged() && staged().phase, bubbles: H.hud.bubbles.map((q) => `${q.name}: ${q.text}`) };
      },
      's19-ledger-chronicle-and-web': () => {
        H.eyes();
        __dao.advance(8);
        __dao.ctx.player.teleport(H.V(128.5, 9, 150.5), 0, 0);
        H.key('KeyL');
        H.chronTab(2);
        __dao.advance(0.2);
        return { tab: H.hud.ledgerTab, lines: H.hud.chronicle.lines.length, bonds: H.hud.chronicle.bonds.length, rumors: H.hud.chronicle.rumors.length };
      },
    },
  },
  // ------------------------------------------------------------------ crime, the cell, the way out
  {
    name: 'crime',
    scenes: {
      's20-rocket-shatters-the-magistrates-desk': () => {
        const { ctx } = __dao;
        H.time(10 * 60);
        const court = ctx.voxel.manifest.court;
        ctx.player.teleport(H.V(court.dock.x + 0.5, court.dock.y, court.dock.z + 5.5), 0, 0);
        __dao.advance(0.4);
        const c = ctx.voxel.props.centerOf(court.deskId);
        const before = ctx.voxel.props.shatteredCount();
        const removed = H.blast(H.V(c.x, c.y, c.z), 3.2);
        H.cam([128.5, 12.6, 101.5], [128.5, 11, 91]);
        __dao.advance(0.35);
        return { removed, shattered: [before, ctx.voxel.props.shatteredCount()], heat: H.S.crime.heat, bubbles: H.hud.bubbles.map((q) => `${q.name}: ${q.text}`) };
      },
      's21-witnessed-heat-and-gossip': () => {
        H.eyes();
        __dao.advance(1.5);
        H.key('KeyL');
        H.chronTab(1);
        __dao.advance(0.2);
        return { heat: H.S.crime.heat, level: H.S.crime.level, chronicle: H.chronicle(4) };
      },
      's22-repair-hammer-restores-furniture': () => {
        const { ctx } = __dao;
        H.key('KeyL');
        const court = ctx.voxel.manifest.court;
        const c = ctx.voxel.props.centerOf(court.deskId);
        ctx.player.teleport(H.V(court.dock.x + 0.5, court.dock.y, court.dock.z + 1.5), 0, -0.25);
        ctx.combat.selectSlot(4);
        const d = H.V(c.x, c.y, c.z).sub(ctx.player.state.eyePosition()).normalize();
        ctx.player.setLook(Math.atan2(-d.x, -d.z), Math.asin(d.y));
        __dao.advance(1.2);
        const before = ctx.voxel.props.shatteredCount();
        let swings = 0;
        while (ctx.voxel.props.shatteredCount() > Math.max(0, before - 2) && swings < 12) { ctx.combat.primaryFire(); __dao.advance(0.5); swings++; }
        ctx.combat.primaryFire();
        __dao.advance(0.1);
        return { swings, shattered: [before, ctx.voxel.props.shatteredCount()], chronicle: H.chronicle(2) };
      },
      's23-guard-fine-surrender-bribe': () => {
        const { ctx } = __dao;
        ctx.combat.selectSlot(0);
        // A purse earned on village jobs (treasury -> player, so the books stay closed).
        H.sim.transfer(-2, -1, 30, 'wages'); H.rt.pump();
        // The watch has been told (heat from the smashed court). A guard on your heels still hears an offer.
        const guard = H.S.villagers.filter((v) => v.role === 'guard').map((v) => v.id)[1];
        const t = H.talk(guard);
        return { ...t, heat: H.S.crime.heat, level: H.S.crime.level, fine: H.sim.fineQuote(), actions: H.hud.talk.actions.map((a) => `${a.label}${a.enabled ? '' : ' (off)'} - ${a.detail}`) };
      },
      's24-wanted-the-watch-closes-in': () => {
        H.key('Escape');
        // A second outrage tips the watch over: WANTED, and the guards come running.
        H.sim.addHeat(60); H.rt.pump();
        const guard = H.S.villagers.filter((v) => v.role === 'guard').map((v) => v.id)[1];
        H.face(guard, 5.5);
        __dao.advance(0.6);
        return { heat: H.S.crime.heat, level: H.S.crime.level, law: H.hud.law, prompt: __dao.ctx.village.hud.prompt };
      },
      's24b-surrendered-in-the-cell': () => {
        const guard = H.S.villagers.filter((v) => v.role === 'guard').map((v) => v.id)[1];
        const t = H.talk(guard);
        const ok = H.click('.dv-talk', 'Surrender');
        __dao.advance(1.2);
        const p = __dao.ctx.player.state.position;
        return { ...t, ok, status: H.S.justice.player.status, at: [p.x, p.y, p.z].map((n) => +n.toFixed(1)), law: H.hud.law, coin: H.coin() };
      },
      's25-blast-the-cell-bars': () => {
        const { ctx } = __dao;
        const jail = ctx.voxel.manifest.jail;
        const bars = jail.barIds.map((id) => ctx.voxel.props.centerOf(id));
        const mid = bars.reduce((a, b) => a.add(H.V(b.x, b.y, b.z)), H.V(0, 0, 0)).multiplyScalar(1 / bars.length);
        H.cam([jail.front.x + 0.5, jail.front.y + 2, jail.front.z + 5.5], [jail.cell.x + 0.5, jail.cell.y + 1.2, jail.cell.z + 0.5]);
        const removed = H.blast(mid, 2.4);
        __dao.advance(0.45);
        return { removed, barsBroken: H.S.justice.barsBroken, law: H.hud.law };
      },
      's26-broke-out-fresh-heat': () => {
        const { ctx } = __dao;
        const jail = ctx.voxel.manifest.jail;
        const heat0 = H.S.crime.heat;
        H.eyes();
        ctx.player.teleport(H.V(jail.front.x + 0.5, jail.front.y, jail.front.z + 2.5), 0, 0.05);
        __dao.advance(0.8);
        return { status: H.S.justice.player.status, escapes: H.S.justice.player.escapes, heat: [heat0, H.S.crime.heat], law: H.hud.law, chronicle: H.chronicle(2), coin: H.coin() };
      },
    },
  },
  // ------------------------------------------------------------------ the court
  {
    name: 'court',
    scenes: {
      's30-court-summons': () => {
        const { ctx } = __dao;
        H.time(9 * 60 + 20);
        // The accusation the Report verb files when the evidence is strong: the steward and the purse.
        const id = H.sim.fileCase({ suspect: 1, charge: 'embezzlement', label: 'skimming the treasury', severity: 80, evidence: 90, reporter: -1, restitution: 4 });
        H.rt.pump();
        const court = ctx.voxel.manifest.court;
        ctx.player.teleport(H.V(court.dock.x + 4.5, court.dock.y, court.dock.z + 3.5), 0.7, 0);
        __dao.advance(0.6);
        window.__case = id;
        const t = H.until(() => H.S.justice.cases[0].state === 'summoned', 300, 2);
        for (let i = 0; i < 60 * 5; i++) __dao.step(1 / 60);
        const b = court.bench, d = court.dock;
        H.cam([d.x + 5.5, d.y + 3.2, d.z + 5], [b.x + 0.5, b.y + 1.2, b.z + 1]);
        return { id, t, state: H.S.justice.cases[0].state, law: H.hud.law, bailiff: H.name(H.S.justice.cases[0].bailiff) };
      },
      's31-magistrate-court-hearing': () => {
        const { ctx } = __dao;
        const c = () => H.S.justice.cases.find((q) => q.id === window.__case);
        const t = H.until(() => c().state === 'hearing', 400, 2);
        for (let i = 0; i < 60 * 7; i++) __dao.step(1 / 60);
        const b = ctx.voxel.manifest.court.bench, d = ctx.voxel.manifest.court.dock;
        H.cam([d.x + 5.5, d.y + 3.2, d.z + 5], [b.x + 0.5, b.y + 1.2, b.z + 1]);
        return { t, case: c(), law: H.hud.law, bubbles: H.hud.bubbles.map((q) => `${q.name}: ${q.text}`) };
      },
      's32-guilty-marched-to-the-cell': () => {
        const { ctx } = __dao;
        const c = () => H.S.justice.cases.find((q) => q.id === window.__case);
        const t = H.until(() => c().state === 'closed' && (H.S.justice.inmates.length === 0 || (H.S.villagers[1].action === 'jailed' && H.rt.actors[1].body.state === 'idle')), 600, 2);
        const j = ctx.voxel.manifest.jail;
        H.cam([j.front.x + 1.4, j.front.y + 1.9, j.front.z + 4.6], [j.cell.x + 0.5, j.cell.y + 1.1, j.cell.z + 0.5]);
        return { t, verdict: c().verdict, fine: c().fine, inmates: H.S.justice.inmates, coin: H.coin(), chronicle: H.chronicle(3) };
      },
      's33-chronicle-records-the-trial': () => {
        H.eyes();
        __dao.ctx.player.teleport(H.V(128.5, 9, 150.5), 0, 0);
        H.key('KeyL');
        H.chronTab(0);
        __dao.advance(0.2);
        return { lines: H.hud.chronicle.lines.slice(0, 4).map((l) => l.text), court: H.hud.chronicle.court };
      },
    },
  },
  // ------------------------------------------------------------------ the seat
  {
    name: 'chief',
    scenes: {
      's40-donate-then-press-a-vote': () => {
        H.time(10 * 60);
        // Standing the honest way: a pouch of ore and shards handed to the blacksmith.
        H.S.player.loot.ore = 6; H.S.player.loot.shards = 3;
        H.talk(3);
        const gave = H.click('.dv-talk', 'Donate');
        H.key('Escape');
        // Staging: weeks of good deeds (raids fought off, repairs, gifts) compressed into a standing the village respects.
        const br = H.soc.debug.bridge();
        while (br.support().backers < 11 && H.S.player.standing < 90) H.S.player.standing += 2;
        const t = H.talk(0);
        return { ...t, gave, standing: H.S.player.standing, check: H.sim.petitionCheck(), actions: H.hud.talk.actions.map((a) => `${a.label}${a.enabled ? '' : ' (off)'} - ${a.detail}`) };
      },
      's41-succession-vote-called': () => {
        const ok = H.click('.dv-talk', 'Press a succession vote');
        __dao.advance(0.6);
        const e = H.S.office.election;
        return { ok, election: e && { reason: e.reason, candidates: e.candidates, closes: e.closes }, law: H.hud.law, support: H.soc.debug.bridge().support() };
      },
      's42-the-village-votes': () => {
        H.key('Escape');
        const t = H.until(() => !H.S.office.election, 900, 4);
        __dao.advance(0.5);
        H.key('KeyL');
        H.chronTab(2);
        __dao.advance(0.2);
        return { t, holder: H.S.office.holder, seat: H.hud.chronicle.seat, chronicle: H.chronicle(3) };
      },
      's43-chiefs-desk': () => {
        const { ctx } = __dao;
        H.key('KeyL');
        // Staging: the seat changes hands the way it does when the Elder agrees to step down.
        const won = H.S.office.holder === -1;
        if (!won) { H.sim.abdicate(-1, 'stepdown'); H.rt.pump(); }
        H.time(9 * 60);
        const bench = ctx.voxel.manifest.court.bench;
        ctx.player.teleport(H.V(bench.x + 0.5, bench.y, bench.z + 2.5), 0, 0);
        __dao.advance(3.2);
        const prompt = ctx.village.hud.prompt;
        H.key('KeyE');
        H.hud.dispatch({ type: 'desk', cmd: 'tax:3' });
        H.hud.dispatch({ type: 'desk', cmd: 'bounty:wood' });
        __dao.advance(0.2);
        return { prompt, open: H.hud.desk.open, wonTheVote: won, holder: H.S.office.holder, tax: H.S.office.taxOverride, bounties: H.S.office.bounties, sections: H.hud.desk.sections.map((s) => `${s.cap}: ${s.rows.length}`) };
      },
      's44-commission-a-building': () => {
        const rows = H.hud.desk.sections[3].rows.filter((r) => r.buttons[0] && /^build:/.test(r.buttons[0].cmd) && r.buttons[0].enabled);
        const pick = rows.find((r) => /tea|shrine|cottage|house|pavilion/i.test(r.label)) ?? rows[0];
        H.hud.dispatch({ type: 'desk', cmd: pick.buttons[0].cmd });
        __dao.advance(0.3);
        const body = document.querySelector('.dv-desk-body');
        if (body) body.scrollTop = body.scrollHeight;
        window.__pick = pick.label;
        return { pick: pick.label, choices: rows.length, footer: H.hud.desk.footer, commissions: H.S.office.commissions, coin: H.coin() };
      },
      's45-builders-raise-the-staked-lot': () => {
        const { ctx } = __dao;
        H.key('Escape');
        const c = H.S.office.commissions[0];
        ctx.player.teleport(H.V(c.x - 12, ctx.world.surfaceY(c.x - 12, c.z + 12), c.z + 12), 0, 0);
        const job = () => H.S.jobs.find((q) => q.prefabId === c.prefabId);
        const total = job() ? job().missing : 0;
        const builders = H.S.villagers.filter((v) => v.role === 'builder').map((v) => v.id);
        const t = H.until(() => !job() || (job().missing < total * 0.6 && builders.some((i) => H.rt.actors[i].action === 'repair' && H.rt.actors[i].body.state === 'idle')), 900, 4);
        H.cam([c.x - 11, ctx.world.surfaceY(c.x, c.z) + 9, c.z + 13], [c.x, ctx.world.surfaceY(c.x, c.z) + 2.5, c.z]);
        return { t, name: window.__pick, missing: job() ? [job().missing, total] : 'done', state: c.state };
      },
      's46-the-commission-stands': () => {
        const { ctx } = __dao;
        const c = H.S.office.commissions[0];
        const t = H.until(() => c.state === 'done', 2400, 4);
        H.time(16 * 60);
        // Walk-up height, from whichever side stands lowest (the open meadow rather than the hill).
        const base = ctx.world.surfaceY(c.x + 9, c.z);
        let eye = null;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, x = c.x + Math.sin(a) * 11, z = c.z + Math.cos(a) * 11, g = ctx.world.surfaceY(x, z);
          if (!eye || g < eye.g) eye = { x, z, g };
        }
        ctx.player.teleport(H.V(c.x + (eye.x - c.x) * 0.55, ctx.world.surfaceY(c.x + (eye.x - c.x) * 0.55, c.z + (eye.z - c.z) * 0.55), c.z + (eye.z - c.z) * 0.55), Math.atan2(eye.x - c.x, eye.z - c.z), 0);
        __dao.advance(0.4);
        H.cam([eye.x, eye.g + 2.6, eye.z], [c.x, Math.max(base, eye.g) + 2.4, c.z]);
        return { t, name: window.__pick, state: c.state, coin: H.coin(), chronicle: H.chronicle(2) };
      },
    },
  },
];

/** Perf probe: CPU cost of a full game step with the society layer live, plus scene weight. */
const PERF = () => {
  const { ctx } = __dao;
  const dbg = ctx.village.debug;
  ctx.player.teleport(H.V(128.5, 9, 150.5), 0, 0);
  H.time(10 * 60);
  const measure = (label, eye, target, speed) => {
    dbg.setSpeed(speed);
    ctx.voxel.debugCamera(H.V(...eye), H.V(...target));
    __dao.advance(1);
    const turns0 = H.soc.debug.bridge().stats.turnsTaken, bubbles0 = H.soc.stats.bubbles;
    const times = [];
    let sim = 0, npc = 0;
    for (let i = 0; i < 900; i++) {
      const t0 = performance.now();
      __dao.step(1 / 60);
      times.push(performance.now() - t0);
      sim += dbg.runtime.simMs;
      npc += dbg.runtime.npcMs;
    }
    times.sort((a, b) => a - b);
    __dao.render();
    const st = ctx.voxel.debugStats();
    const r3 = (n) => Math.round(n * 1000) / 1000;
    return {
      label, simSpeed: dbg.runtime.speed,
      stepMsAvg: r3(times.reduce((a, b) => a + b, 0) / times.length), stepMsP95: r3(times[Math.floor(times.length * 0.95)]), stepMsMax: r3(times[times.length - 1]),
      simMsAvg: r3(sim / 900), npcMsAvg: r3(npc / 900),
      socialTurns: H.soc.debug.bridge().stats.turnsTaken - turns0, bubbles: H.soc.stats.bubbles - bubbles0,
      drawCalls: st.calls, triangles: st.triangles,
    };
  };
  const runs = [
    measure('plaza, ground level, x1', [128, 11, 150], [128, 11, 120], 1),
    measure('inside the furnished Jade Cloud Pavilion, x1', [128.5, 12.6, 101.5], [128.5, 11, 91], 1),
    measure('village overview, x1', [150, 30, 172], [126, 9, 122], 1),
    measure('whole region, x8 fast-forward', [38, 78, 268], [132, 6, 132], 4),
  ];
  dbg.setSpeed(1);
  return {
    note: 'stepMs* = full game step on the CPU (player + combat + village sim + social engine + bridge + pathfinding + 17 bodies/avatars + props + voxel upkeep), measured headless over 900 steps. GPU frame time is not measured here (the probe runs on a software renderer); drawCalls/triangles are the portable scene-weight numbers.',
    villagers: dbg.avatars.length, props: ctx.voxel.props.props.length, world: [ctx.world.sizeX, ctx.world.sizeY, ctx.world.sizeZ], runs, coin: H.coin(), stats: dbg.runtime.stats,
  };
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
  const load = async () => {
    await page.goto(URL, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__dao && !!window.__dao.ctx.village, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__dao.paused = true; });
    await page.addStyleTag({ content: 'body.freecam .dv-xh,body.freecam .dv-pips,body.freecam .dv-hotbar,body.freecam .dv-vitals,body.freecam .dv-mode,body.freecam .dv-speed,body.freecam .dv-repair{display:none!important}' });
    await page.evaluate(`(${HELPERS.toString()})()`);
  };
  const wants = (name) => !ONLY || ONLY.some((o) => name.startsWith(o));
  const perfOnly = ONLY && ONLY.length === 1 && ONLY[0] === 'perf';
  if (!perfOnly) {
    for (const group of GROUPS) {
      if (!Object.keys(group.scenes).some(wants)) continue;
      await load();
      for (const [name, scene] of Object.entries(group.scenes)) {
        const info = await page.evaluate(`(${scene.toString()})()`);
        await page.waitForTimeout(700); // CSS transitions + a couple of real frames
        if (wants(name)) {
          const file = path.join(OUT, `${name}.jpg`);
          await page.screenshot({ path: file, type: 'jpeg', quality: 86, timeout: 300000 });
          console.log('saved', path.relative(process.cwd(), file), JSON.stringify(info));
        }
      }
    }
  }
  if (!ONLY || ONLY.includes('perf')) {
    await load();
    const perf = await page.evaluate(`(${PERF.toString()})()`);
    fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(perf, null, 2) + '\n');
    console.log('perf', JSON.stringify(perf, null, 1));
  }
  console.log(errors ? `${errors} page error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
