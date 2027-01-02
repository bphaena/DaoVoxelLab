/**
 * Milestone M2 (dojo, schools, technique workbench, combat polish, block textures): staged
 * screenshots, one gate at a time.
 *
 *   npm run dev                                  # in one terminal
 *   node scripts/m2-shots.cjs --gate base        # the four perf stations as they stood before M2
 *   node scripts/m2-shots.cjs --gate a           # Gate A scenes -> docs/screenshots/m2-gate-a/*.jpg
 *   node scripts/m2-shots.cjs --gate a a05,a11   # only some
 *   node scripts/m2-shots.cjs --url http://localhost:5181/?shot=1 --gate a
 *
 * Every scene runs in a fresh page, paused and stepped through window.__dao (`ctx`, `paused`,
 * `advance`, `step`, `render`), at device scale 2. A scene is either
 *
 *   a string             one picture: the script is evaluated, then the page is shot
 *   { page }             a page of its own, with no game in it (Gate B's tile contact sheet)
 *   { setup, strip }     a motion strip: `setup` is evaluated once, then `strip.each` before each
 *                        of `strip.frames` pictures (six unless said), which are laid out on one
 *                        sheet, left to right and top to bottom, each with its frame number
 *
 * and returns a small diagnostics object that is printed beside the file name. A scene that
 * returns `fail` (a string) counts as an error, as does anything the page logs to console.error.
 * In a strip the last frame's diagnostics are the scene's.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { HELPERS } = require('./combat-shots.cjs');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const URL = opt('--url', 'http://localhost:5173/?shot=1');
const GATE = opt('--gate', 'a');
const ONLY = args[0] ? args[0].split(',') : null;
const DIRS = { base: 'm2-baseline', a: 'm2-gate-a', b: 'm2-gate-b', c: 'm2-gate-c' };
const VIEW = { width: 1280, height: 720 };

/** Installed after the shared helpers: what the M2 scenes add. */
const M2 = () => {
  const { ctx, THREE } = __dao;
  const H = window.H;
  /** A practice post: takes hits, records them, shows on the lock-on plate. */
  H.post = (pos, o = {}) => {
    const t = {
      position: pos.clone(), hitRadius: 0.6, alive: true, hostile: true, label: 'Practice Post', hp: 400, maxHp: 400, strain: 0, maxStrain: 100, log: [],
      takeDamage(a, info) { this.log.push([Math.round(a * 10) / 10, info && info.weight]); this.hp = Math.max(1, this.hp - a); this.strain = Math.min(100, this.strain + ((info && info.strain) ?? a * 0.5)); },
      ...o,
    };
    ctx.combat.registerTarget(t);
    // Something to see: a wooden post with a straw-bound head, standing where the target is.
    const body = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), straw = new THREE.MeshLambertMaterial({ color: 0xc9a968 });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.1, 0.2), wood); shaft.position.y = -0.75;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.62, 0.38), straw); head.position.y = 0.05;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), wood); band.position.y = 0.05;
    for (const m of [shaft, head, band]) { m.castShadow = true; body.add(m); }
    body.position.copy(t.position);
    t.position = body.position;
    ctx.scene.add(body);
    return t;
  };
  /**
   * The open courtyard in front of Master Shen: where the player stands, the way they face, and a
   * post `dist` ahead at chest height. Melee scenes are staged here, in daylight, in the clear.
   */
  H.arena = (dist, key, o, shift = 0) => {
    const dojo = ctx.village.debug.dojo;
    const at = H.dojoSpot(8);
    const fwd = H.V(dojo.feet.x - at.x, 0, dojo.feet.z - at.z).normalize();
    const right = H.V(-fwd.z, 0, fwd.x);
    // (`shift` to the right of the usual spot, or to its left if negative: onto plain pale flags, where a mark on the ground shows.)
    at.addScaledVector(right, shift);
    const post = H.post(H.V(at.x + fwd.x * dist, at.y + 1, at.z + fwd.z * dist), o);
    const A = { at, fwd, right, post, face: () => { H.stand(at, post.position); ctx.game.activeSlot = 0; } };
    if (key !== undefined) ctx.combat.setLoadout(key ? { primary: key, hand: 'primary' } : { hand: 'fists' });
    A.face();
    return A;
  };
  /** A free camera beside the arena: `side` voxels to the player's right, `back` behind, `up` above the feet. */
  H.armCam = (A, side, back, up, lookUp = 1.1) => {
    const mid = A.at.clone().addScaledVector(A.fwd, 1.1);
    H.cam(mid.clone().addScaledVector(A.right, side).addScaledVector(A.fwd, -back).add(H.V(0, up, 0)), mid.clone().add(H.V(0, lookUp, 0)));
  };
  /**
   * A form, thrown in the arena with `key` in hand ('' for fists) and seen from the front quarter
   * (`o.side` to the player's right, `o.front` ahead of them, `o.up` above their feet).
   * `H.form(i, plan)` plays frame `i` of a strip: `plan[i]` is `[act, t]` — `act` is 'light', 'heavy',
   * 'dash', 'kick' or '' (carry on with the move in hand) and `t` how far into the move to stop.
   */
  H.formSetup = (key, o = {}) => {
    H.time(o.time ?? 10 * 60);
    const A = H.arena(o.dist ?? 1.7, key, o.post, o.shift ?? 0);
    const mid = A.at.clone().addScaledVector(A.fwd, o.ahead ?? 0.35);
    H.cam(mid.clone().addScaledVector(A.right, o.side ?? 2.0).addScaledVector(A.fwd, o.front ?? 1.5).add(H.V(0, o.up ?? 1.45, 0)), mid.clone().add(H.V(0, o.lookUp ?? 1.0, 0)));
    H.run(0.6); A.face();
    // (A pose strip is read for the body: the crescent that would cover it is left out unless asked for.)
    window.S = { A, seen: [], hits: 0, plain: o.fx !== true };
    return { hand: ctx.combat.loadout.hand };
  };
  H.form = (i, plan) => {
    const S = window.S, [act, t] = plan[i], rig = ctx.player.rig;
    const st = ctx.player.state;
    if (act) {
      // Let the last move and its cooldown run out, then throw the next on a clean frame.
      for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
      S.A.face();
      const before = S.A.post.log.length;
      let ok = true;
      if (act === 'light') { for (let k = 0; k < 90 && S.A.post.log.length === before; k++) { ctx.combat.primaryFire(); if (S.A.post.log.length === before && !rig.playing()) __dao.step(1 / 120); else break; } }
      else if (act === 'heavy') {
        // The real way in: the button held until the charge is full (the body coils), then let go.
        st.qi = st.maxQi;
        const input = ctx.input, down = input.mouseDown;
        input.mouseDown = (b) => b === 0 || down.call(input, b);
        for (let k = 0; k < 90; k++) __dao.step(1 / 120);
        input.mouseDown = down;
        __dao.step(1 / 240);
        ok = /heavy/.test(rig.playing()?.move.id ?? '');
      }
      else if (act === 'kick') ok = ctx.combat.kick();
      // (A Dash art is the click inside a dash: the scene says the dash has just begun.)
      else if (act === 'dash') { st.qi = st.maxQi; st.timeSinceDash = 0; ctx.combat.primaryFire(); ok = !!rig.playing(); }
      S.last = act; S.ok = ok;
    }
    for (let k = 0; k < 400; k++) { const p = rig.playing(); if (!p || p.t >= t) break; __dao.step(1 / 240); }
    if (S.plain) ctx.scene.traverse((o) => { if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uProgress) o.visible = false; });
    const p = rig.playing();
    S.seen.push(p ? `${p.move.id}@${p.t.toFixed(2)}` : 'rest');
    return { moves: S.seen.slice(), hits: S.A.post.log.length, fail: act && S.ok === false ? `${act} was refused` : undefined };
  };
  /** One Dash art per frame, a different weapon each time: `list` rows are [loadout key, t]. */
  H.dashArts = (i, list) => {
    const [key, t] = list[i], rig = ctx.player.rig;
    for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
    ctx.combat.setLoadout(key ? { primary: key, hand: 'primary' } : { hand: 'fists' });
    H.run(0.5); window.S.A.face();
    const S = window.S, at = ctx.player.state.position.clone();
    const r = H.form(0, [['dash', t]]);
    // (A Dash art carries its owner off: the camera goes the same way.)
    const by = ctx.player.state.position.clone().sub(at); by.y = 0;
    if (!S.eye) { S.eye = ctx.camera.position.clone(); S.aimAt = S.eye.clone().add(ctx.camera.getWorldDirection(H.V(0, 0, 0)).multiplyScalar(3)); }
    H.cam(S.eye.clone().add(by), S.aimAt.clone().add(by));
    return r;
  };
  /** Ribbons of the long weapons, one sheet: two zhanmadao frames, two spear, two staff. */
  H.trailTour = (i) => {
    const rig = ctx.player.rig;
    const swap = (key) => {
      for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
      ctx.combat.setLoadout({ primary: key, hand: 'primary' });
      H.run(0.5); window.S.A.face();
    };
    if (i === 2) swap('spear:wood_bronze');
    if (i === 4) swap('staff:wood_bronze');
    return H.form(0, [[['light', .5], ['heavy', .34], ['light', .36], ['heavy', .34], ['light', .4], ['heavy', .34]][i]]);
  };
  /** A two-handed weapon at rest, then part-way through its first light strike (`t` of the move). */
  H.gripTour = (i, list) => {
    const [key, t] = list[i], rig = ctx.player.rig;
    for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
    ctx.combat.setLoadout({ primary: key, hand: 'primary' });
    ctx.game.activeSlot = 0;
    H.run(0.7); window.S.A.face();
    if (t > 0) return H.form(0, [['light', t]]);
    H.run(0.3);
    return { hold: key };
  };
  /** The launcher aimed level, up and down; then two worn looks mid-cut with the jian; then the plain robe. */
  H.holdTour = (i) => {
    const S = window.S, A = S.A, rig = ctx.player.rig, dbg = ctx.village.debug;
    const L = dbg.realm.world.state.player.loadout;
    for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
    if (i < 3) {
      ctx.game.activeSlot = 3;
      const up = [0, 0.5, -0.45][i];
      const aim = A.at.clone().addScaledVector(A.fwd, 6).add(H.V(0, 1.5 + Math.tan(up) * 6, 0));
      H.stand(A.at, aim); H.run(0.5, () => H.look(aim));
      return { slot: 'launcher', pitch: Math.round(ctx.player.state.pitch * 100) / 100 };
    }
    ctx.game.activeSlot = 0;
    const look = [null, null, null, 'jade_sect_robes', 'royal_brocade', 'blacksmith_apron'][i];
    if (!L.unlocked.includes(look)) { L.unlocked.push(look); L.unlocked.sort(); }
    dbg.gear.dispatch({ type: 'look', id: look });
    H.run(0.5); A.face();
    const r = H.form(0, [['light', 0.42]]);
    return { ...r, outfit: L.looks.outfit, fail: L.looks.outfit === look ? undefined : 'the look is not worn' };
  };
  /** Every Heavy's payoff on one sheet: [loadout key, t] per frame, the crescent and the ribbons left in. */
  H.payoffTour = (i, list) => {
    const [key, t] = list[i], rig = ctx.player.rig;
    for (let k = 0; k < 240 && rig.playing(); k++) __dao.step(1 / 120);
    ctx.combat.setLoadout(key ? { primary: key, hand: 'primary' } : { hand: 'fists' });
    H.run(0.5); window.S.A.face();
    return H.form(0, [['heavy', t]]);
  };
  // ------------------------------------------------------------------ talk
  const solid = (x, y, z) => ctx.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
  H.talkHud = () => ctx.village.society;
  H.talkLog = (n = 3) => H.talkHud().talk.log.slice(-n).map((l) => `${l.who}: ${l.parts.map((q) => q.text).join('')}`);
  H.key = (code) => {
    for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    __dao.advance(0.05);
    for (const t of [window, document]) t.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    __dao.advance(0.12);
  };
  /** Stand in front of a villager where [E] would talk to them (not to a board or a bench nearby). */
  H.faceVillager = (vid, name) => {
    const b = ctx.village.debug.runtime.actors[vid].body.position;
    for (const dist of [2.0, 1.6, 2.6]) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = b.x + Math.sin(a) * dist, z = b.z + Math.cos(a) * dist;
      const fy = Math.floor(b.y + 0.01);
      if (solid(x, fy, z) || solid(x, fy + 1, z) || !solid(x, fy - 1, z)) continue;
      if (!ctx.world.lineOfSight(x, fy + 1.5, z, b.x, b.y + 1.4, b.z)) continue;
      ctx.player.teleport(H.V(x, fy + 0.05, z), Math.atan2(-(b.x - x), -(b.z - z)), -0.05);
      ctx.input.releaseAll();
      __dao.advance(0.4);
      const pr = ctx.village.hud.prompt;
      if (pr && pr.text === `Talk to ${name}`) return true;
    }
    return false;
  };
  /**
   * "Where is `about`?", asked of the first villager who stands where `pick(place)` says (and is
   * not `about`), at `mod` minutes into the day. The talk panel is left open for the picture.
   */
  H.askWhere = (about, mod, pick) => {
    const dbg = ctx.village.debug, st = dbg.society.bridge.social;
    H.play();
    H.time(mod); H.run(3);
    const X = st.people.find((q) => q.name === about);
    const placeOf = (id) => { const at = st.afield[id] ?? st.people.find((q) => q.id === id).at; return st.places.find((pl) => pl.id === at); };
    const xAt = placeOf(X.id);
    const folk = st.people.filter((q) => q.alive && q.id !== X.id && dbg.runtime.actors[q.id - 1]).filter((q) => { const pl = placeOf(q.id); return pl && pick(pl, q); });
    for (const who of folk) {
      if (!H.faceVillager(who.id - 1, who.name)) continue;
      const here = placeOf(who.id);
      H.key('KeyE'); __dao.advance(0.3);
      if (!H.talkHud().talk.open) continue;
      H.talkHud().dispatch({ type: 'say', block: { verb: 'ask_about', topic: { t: 'person', id: X.id, aspect: 'where' } } });
      __dao.advance(0.4);
      const lines = H.talkLog(3), answer = lines.filter((l) => l.startsWith('them:')).pop() ?? '';
      return { asked: who.name, standingIn: here.name, open: here.open, about: `${about} is at ${xAt ? xAt.name : '?'}`, lines, answer, here: here.name };
    }
    return { fail: 'nobody there would talk' };
  };
  // ------------------------------------------------------------------ the inn, its stools and its keeper
  const INN = { x0: 72, z0: 98, x1: 100, z1: 114 };
  const inInn = (q) => q.x >= INN.x0 && q.x <= INN.x1 && q.z >= INN.z0 && q.z <= INN.z1;
  /** Kick over up to `n` stools of the Drunken Crane Inn, walking up to each as a brawler would. */
  H.innBrawl = (n = 3) => {
    const F = ctx.voxel.props, W = ctx.world;
    const free = (x, y, z) => !W.isSolid(Math.floor(x), Math.floor(y), Math.floor(z)) && !W.isSolid(Math.floor(x), Math.floor(y) + 1, Math.floor(z)) && W.isSolid(Math.floor(x), Math.floor(y) - 1, Math.floor(z));
    const kicked = [];
    const stools = F.props.filter((q) => q.propId === 'wooden_stool' && !q.shattered && !q.away && inInn(q));
    for (const q of stools) {
      if (kicked.length >= n) break;
      const at = H.V(q.x + 0.5, q.y, q.z + 0.5);
      let best = null;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        // Room to stand on one side and for the stool to fly on the other.
        let ok = free(at.x + dx * 1.4, at.y, at.z + dz * 1.4);
        for (let k = 1; k <= 3 && ok; k++) ok = free(at.x - dx * k, at.y, at.z - dz * k);
        if (ok) { best = [dx, dz]; break; }
      }
      if (!best) continue;
      ctx.player.teleport(H.V(at.x + best[0] * 1.4, at.y + 0.05, at.z + best[1] * 1.4), 0, 0);
      H.look(at.clone().add(H.V(0, 0.5, 0))); H.run(0.3);
      ctx.player.state.stamina = 9;
      H.look(at.clone().add(H.V(0, 0.5, 0)));
      if (ctx.combat.kick()) { H.run(0.5); if (q.away) kicked.push(q); }
    }
    return kicked;
  };
  /** The inn's prefab id, its keeper's villager id and what the sim has her doing. */
  H.innKeeper = () => {
    const rt = ctx.village.debug.runtime, S = rt.sim.state;
    const st = ctx.village.debug.society.bridge.social;
    const who = st.people.find((q) => q.name === 'Madam Hu');
    const v = S.villagers[who.id - 1];
    return { vid: who.id - 1, v, body: rt.actors[who.id - 1].body, name: who.name };
  };
  // ------------------------------------------------------------------ air juggle
  /** A lone bandit at its camp, by day: the one the Rising Cleave is shown on. */
  H.banditAtCamp = () => {
    const dbg = ctx.village.debug, R = dbg.realm.world.state;
    const camp = R.camps.find((c) => c.kind === 'bandits');
    const site = camp && ctx.voxel.realm.wilds.find((w) => w.name === camp.name);
    if (!site) return null;
    dbg.skipTo(11 * 60);
    const c = site.center;
    ctx.input.releaseAll();
    ctx.player.teleport(H.V(c.x + 7.5, c.y + 0.05, c.z - 1.5), 0, -0.1);
    __dao.advance(0.4);
    ctx.voxel.finishDayNightTransition();
    const mine = () => dbg.foes.foes.filter((x) => x.garrison && !x.gone);
    H.until(() => mine().some((x) => x.kind === 'bandit'), 20);
    const foe = mine().find((x) => x.kind === 'bandit');
    if (!foe) return null;
    // (Alone for the picture, and out of the tents onto level ground.)
    for (const o of mine()) if (o !== foe) dbg.foes.remove(o);
    foe.actor.hp = 5000;
    let pin = null;
    for (const r of [11, 13, 9, 15, 17]) for (let k = 0; k < 24 && !pin; k++) {
      const a = (k / 24) * Math.PI * 2, x = Math.floor(c.x + Math.sin(a) * r), z = Math.floor(c.z + Math.cos(a) * r);
      const y = ctx.world.surfaceY(x, z);
      if (Math.abs(y + 1 - c.y) > 3) continue;
      let flat = true;
      for (let dz = -4; dz <= 4 && flat; dz++) for (let dx = -4; dx <= 4 && flat; dx++) if (ctx.world.surfaceY(x + dx, z + dz) !== y) flat = false;
      if (flat) pin = { x, y: y + 1, z };
    }
    return { body: foe.body, who: foe.actor, name: foe.stats.label, pin, hold: () => foe.brain.stagger(1.5) };
  };
  /** A raiding goblin stood at a cell of the town (the inn's common room, its bar counter). */
  H.goblinAt = (x, y, z) => {
    const dbg = ctx.village.debug;
    H.time(20 * 60);
    dbg.summonRaid();
    H.until(() => H.mobs('goblin').some((m) => m.raid), 30);
    const g = H.mobs('goblin').find((m) => m.raid);
    if (!g) return null;
    for (const o of H.mobs()) if (o !== g && o.raid) o.takeDamage(99999, {});
    g.hp = 5000;
    g.body.setGoal(null);
    g.body.placeAt({ x, y, z });
    // (The watch is kept out of the picture: its Qi bolts would knock the goblin about mid-strip.)
    const watch = () => { for (const r of dbg.guards?.rigs ?? []) r.brain.stagger(1.5); };
    return { body: g.body, who: g, name: 'Goblin Raider', pin: { x, y, z }, hold: () => { g.goblin.stagger(1.5); watch(); } };
  };
  /** The dao in hand, 2.3 from the foe on the side `from`, and a side-on camera that stays with the pair. */
  H.juggleStage = (foe, o = {}) => {
    const st = ctx.player.state;
    if (!foe) return { fail: 'no foe to launch' };
    ctx.combat.setLoadout({ primary: 'dao:wood_bronze', hand: 'primary' });
    ctx.game.activeSlot = 0;
    const from = o.from ?? H.V(1, 0, 0), view = o.view ?? H.V(-from.z, 0, from.x);
    const S = window.S = { foe, rows: [], top: 0, relifts: 0, y0: 0, capped: null };
    S.aim = () => { const p = foe.body.position; H.look(H.V(p.x, p.y + 1, p.z)); };
    S.near = () => { const p = foe.body.position; ctx.player.teleport(H.V(p.x + from.x * 2.3, o.feetY ?? p.y, p.z + from.z * 2.3), st.yaw, 0); S.aim(); };
    S.cam = () => {
      const p = foe.body.position, m = st.position;
      // (Indoors the camera stays where it was set: following the pair would carry it into a wall.)
      const mid = o.fixed && S.mid ? S.mid : H.V((p.x + m.x) / 2, Math.min(S.y0, m.y) + (o.lookUp ?? 1.7), (p.z + m.z) / 2);
      S.mid = mid;
      H.cam(mid.clone().addScaledVector(view, o.dist ?? 6.5).add(H.V(0, o.up ?? 0.7, 0)), mid);
    };
    // (Held still for the strip: a dazed foe stands where it is, as after a Guard Break.)
    foe.hold();
    if (foe.pin) { foe.body.placeAt(foe.pin); foe.body.setGoal(null); }
    H.run(0.25, foe.hold); if (foe.pin) foe.body.placeAt(foe.pin);
    S.near(); H.run(0.4, () => { foe.hold(); S.aim(); }); S.near();
    S.y0 = foe.body.position.y;
    // What the launch will be allowed: the free space over its head, as the strike measures it.
    const head = foe.who.position.y + Math.max(0.9, foe.who.hitRadius);
    let room = Infinity;
    for (let k = 0; k <= 8; k++) if (ctx.world.isSolid(Math.floor(foe.who.position.x), Math.floor(head) + k, Math.floor(foe.who.position.z))) { room = Math.floor(head) + k - head; break; }
    S.room = room;
    S.cam();
    return { foe: foe.name, headroom: room === Infinity ? 'open sky' : Math.round(room * 100) / 100 };
  };
  /** Frame 1 the charged coil, 2 the launch, 3 the top of the rise, 4 and 5 re-lifts by light hits, 6 down again. */
  H.juggle = (i) => {
    const S = window.S, foe = S.foe, b = foe.body, st = ctx.player.state, input = ctx.input;
    const h = () => b.position.y - S.y0;
    const step = (n = 1) => {
      for (let k = 0; k < n; k++) {
        foe.hold();
        // The player keeps up with it, as one chasing a juggle does.
        if (Math.hypot(b.position.x - st.position.x, b.position.z - st.position.z) > 3.1) S.near(); else S.aim();
        st.hp = st.maxHp;
        __dao.step(1 / 120);
        S.top = Math.max(S.top, h());
      }
    };
    const until = (pred, max) => { let k = 0; while (k < max && !pred()) { step(); k++; } return k / 120; };
    let note = '';
    if (i === 0) {
      st.qi = st.maxQi;
      S.down = input.mouseDown;
      input.mouseDown = (btn) => btn === 0 || S.down.call(input, btn);
      step(88);
      note = 'charged';
    } else if (i === 1) {
      step(2);
      S.y0 = b.position.y; S.top = 0;
      input.mouseDown = S.down;
      until(() => b.velocity.y > 0.5, 60);
      S.lift = b.velocity.y;
      step(9);
      note = `launched at ${S.lift.toFixed(2)}`;
    } else if (i === 2) {
      until(() => b.velocity.y <= 0.01, 90);
      const t0 = h();
      step(5);
      S.hung = Math.abs(h() - t0) < 1e-3 && !b.onGround;
      note = S.hung ? 'hanging at the top' : 'no pause (the ceiling cut the launch)';
    } else if (i === 3 || i === 4) {
      let got = false;
      for (let k = 0; k < 150 && !got && (foe.who.airborne || k < 8); k++) {
        const v = b.velocity.y;
        ctx.combat.primaryFire();
        // (A click inside the last swing's recovery is buffered: the blow may land in the step.)
        if (!(b.velocity.y > v + 0.5)) step();
        if (b.velocity.y > v + 0.5 && b.velocity.y > 0.5) { got = true; S.relifts++; note = `re-lift ${S.relifts} at ${b.velocity.y.toFixed(2)}`; }
      }
      if (!got) note = 'it had landed';
      step(7);
    } else {
      until(() => b.onGround && !foe.who.airborne, 300);
      step(24);
      note = 'down';
    }
    S.cam();
    S.rows.push(`${note} (height ${h().toFixed(2)})`);
    const done = i === 5;
    const fail = done && !(S.top > 0.5) ? 'the foe never left the ground' : done && S.room === Infinity && !(S.relifts >= 1) ? 'no re-lift landed' : undefined;
    return { rows: S.rows.slice(), top: Math.round(S.top * 100) / 100, headTop: Math.round((S.top + (foe.who.position.y - b.position.y) + Math.max(0.9, foe.who.hitRadius)) * 100) / 100, relifts: S.relifts, hung: S.hung, fail };
  };
  /** Stand on the ground at (x, z), looking at `look`. */
  H.station = (x, z, look) => {
    const f = H.feet(x, z) || H.V(x, 12, z);
    H.stand(f, H.V(look[0], look[1], look[2]));
    H.run(1.5);
    __dao.render();
    return [f.x, f.y, f.z].map(Math.round).join(',');
  };
  return true;
};

/**
 * Gate B's contact sheet: the 256 x 128 sheet of all 128 layers, once per channel (R detail, G warm /
 * cool, B emissive mask, A own seams), and under it every textured block as the shader will shade
 * it: its palette colour times R, shifted by G, side face then top face, 3 x 3 voxels each with the
 * block's own variant mode (hash of four, running bond, mirror).
 */
async function tileSheet(page, file, origin) {
  await page.setViewportSize({ width: 1600, height: 1410 });
  await page.goto(origin + '/package.json', { waitUntil: 'load' });
  const info = await page.evaluate(async () => {
    const T = await import('/src/voxel/textures/index.ts');
    const { BLOCKS, BLOCK_COUNT } = await import('/src/voxel/blocks.ts');
    const { BLOCK_LINEAR, BLOCK_TOP_LINEAR } = await import('/src/voxel/ChunkMesher.ts');
    const atlas = T.buildTileAtlas(), sheet = T.buildContactSheet(atlas);
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:#141311;color:#e8e2d0;font:600 13px system-ui;padding:10px;width:1580px';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,780px);gap:6px 12px';
    document.body.appendChild(grid);
    const panel = (title, px) => {
      const box = document.createElement('div');
      box.innerHTML = `<div style="height:20px">${title}</div>`;
      const c = document.createElement('canvas');
      c.width = T.SHEET_WIDTH; c.height = T.SHEET_HEIGHT;
      c.style.cssText = 'width:768px;height:384px;image-rendering:pixelated;display:block;border:1px solid #333';
      const g = c.getContext('2d'), img = g.createImageData(T.SHEET_WIDTH, T.SHEET_HEIGHT);
      for (let i = 0; i < sheet.length; i += 4) { const [r, gg, b] = px(sheet[i], sheet[i + 1], sheet[i + 2], sheet[i + 3]); img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255; }
      g.putImageData(img, 0, 0);
      box.appendChild(c); grid.appendChild(box);
    };
    panel(`R · detail luminance (128 = x1.0) · ${T.TILE_LAYERS_USED} of ${T.TILE_LAYERS} layers drawn, the rest flat`, (r) => [r, r, r]);
    panel('G · warm (amber) / cool (blue) shift, 128 = none', (r, g) => { const w = (g - 128) / 128; return [128 + w * 340, 128 + w * 60, 128 - w * 380].map((v) => Math.max(0, Math.min(255, v))); });
    panel('B · emissive mask (only the paper screen: bars dark, panes lit)', (r, g, b) => [b, b * 0.8, b * 0.45]);
    panel('A · white where a tile draws its own seams (the generic voxel seam is left out there)', (r, g, b, a) => [a * 0.85 + 20, a * 0.85 + 20, a * 0.85 + 20]);
    // ---- every textured block, shaded the way the fragment shader does it
    const title = document.createElement('div');
    title.style.cssText = 'margin:10px 0 4px';
    title.textContent = 'Every textured block: side face | top face, 3 x 3 voxels, palette colour x R, shifted by G, with its variant mode (H hash of four, R running bond, M mirror)';
    document.body.appendChild(title);
    const blocks = document.createElement('div');
    blocks.style.cssText = 'display:grid;grid-template-columns:repeat(7,1fr);gap:6px';
    document.body.appendChild(blocks);
    const hash = (x, y, s) => { let h = Math.imul(x * 374761393 + y * 668265263 + s * 974711, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h >>> 0) % 4096) / 4096; };
    const srgb = (c) => { c = Math.max(0, Math.min(1, c)); return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055); };
    const V = 3, S = 16, MODES = ['', 'H', 'R', 'M'];
    let shown = 0;
    for (let id = 1; id < BLOCK_COUNT; id++) {
      const row = T.BLOCK_TILES[id];
      if (!(row.side & T.TILE_MASK) && !(row.top & T.TILE_MASK)) continue;
      shown++;
      const box = document.createElement('div');
      const c = document.createElement('canvas');
      c.width = V * S * 2 + 4; c.height = V * S;
      c.style.cssText = 'width:100%;image-rendering:pixelated;display:block';
      const g = c.getContext('2d'), img = g.createImageData(c.width, c.height);
      [['side', BLOCK_LINEAR], ['top', BLOCK_TOP_LINEAR]].forEach(([face, lin], f) => {
        const code = row[face], mode = code >> T.TILE_BITS;
        for (let py = 0; py < V * S; py++)
          for (let px = 0; px < V * S; px++) {
            const cx = Math.floor(px / S), cy = Math.floor((V * S - 1 - py) / S);
            let tile = code & T.TILE_MASK, tx = px % S, ty = (V * S - 1 - py) % S;
            const n1 = hash(cx, cy, 1 + id), n2 = hash(cx, cy, 2 + id);
            if (mode === 1) tile += Math.floor(n1 * 4);
            else if (mode === 2) tx = (tx + (cy % 2) * 8) % S;
            else if (mode === 3) { if (n1 >= 0.5) tx = S - 1 - tx; if (n2 >= 0.5) ty = S - 1 - ty; }
            const o = tile * T.TILE_BYTES + (tx + ty * S) * 4, w = (atlas.data[o + 1] - 128) / 128;
            const at = (f * (V * S + 4) + px + py * c.width) * 4;
            for (let k = 0; k < 3; k++) img.data[at + k] = srgb(Math.pow(lin[id * 3 + k], 0.86) * (atlas.data[o] / 128) * (1 + w * T.WARM_COOL[k]) * 0.82);
            img.data[at + 3] = 255;
          }
      });
      g.putImageData(img, 0, 0);
      box.appendChild(c);
      const cap = document.createElement('div');
      cap.style.cssText = 'font-weight:500;font-size:12px;white-space:nowrap;overflow:hidden';
      cap.textContent = `${id} ${BLOCKS[id].name} · ${MODES[row.side >> T.TILE_BITS] || 'S'}|${MODES[row.top >> T.TILE_BITS] || 'S'}`;
      box.appendChild(cap);
      blocks.appendChild(box);
    }
    return { layers: T.TILE_LAYERS, used: T.TILE_LAYERS_USED, sheet: `${T.SHEET_WIDTH}x${T.SHEET_HEIGHT}`, blocks: shown, height: document.body.scrollHeight };
  });
  await page.waitForTimeout(150);
  await page.screenshot({ path: file, type: 'jpeg', quality: 93, fullPage: true });
  return info;
}

const GATES = {
  // The four perf stations at noon, before M2 touches anything: the "before" of every later pair.
  base: {
    'base01-emerald-plaza': `(() => { H.time(12 * 60); return { at: H.station(128, 150, [128, 12, 104]) }; })()`,
    'base02-redstone-forge-yard': `(() => { H.time(12 * 60); return { at: H.station(642, 190, [642, 11, 180]) }; })()`,
    'base03-trade-road-midpoint': `(() => { H.time(12 * 60); return { at: H.station(400, 300, [440, 18, 305]) }; })()`,
    'base04-guardians-cave': `(() => { const { ctx, THREE } = __dao; H.time(12 * 60); H.stand(new THREE.Vector3(221, 25, 34), new THREE.Vector3(221, 27, 22)); H.run(0.5); __dao.render(); const p = ctx.player.state.position; return { at: [p.x, p.y, p.z].map(Math.round).join(',') }; })()`,
  },
  a: {
    // ---------------------------------------------------------------- A1 silky lock-on
    // A post bobbing 0.35 voxel at 3 Hz: six frames across one bob. The view must not nod with it.
    'a01-lock-bobbing-target': {
      setup: `(() => {
        const { ctx } = __dao;
        H.time(9 * 60);
        const A = H.arena(6, 'jian:wood_bronze', undefined, -2.5); H.play();
        H.run(0.5); A.face();
        const ok = ctx.combat.lockOn();
        window.S = { A, y0: A.post.position.y, t: 0, lo: 9, hi: -9 };
        H.run(1.5);
        return { ok };
      })()`,
      strip: { frames: 6, label: 'target bobs ±0.35 at 3 Hz', each: `(() => {
        const { ctx } = __dao; const S = window.S;
        for (let k = 0; k < 4; k++) {
          S.t += 1 / 60;
          S.A.post.position.y = S.y0 + 0.35 * Math.sin(2 * Math.PI * 3 * S.t);
          __dao.step(1 / 60);
          const p = ctx.player.state.pitch; S.lo = Math.min(S.lo, p); S.hi = Math.max(S.hi, p);
        }
        const nod = (S.hi - S.lo) * 180 / Math.PI, raw = 2 * Math.atan(0.35 / 6) * 180 / Math.PI;
        return { locked: ctx.game.lockTarget === S.A.post, nodDeg: Math.round(nod * 100) / 100, rawDeg: Math.round(raw * 100) / 100, fail: ctx.game.lockTarget === S.A.post && nod < raw / 6 ? undefined : 'the camera nods with the target' };
      })()` },
    },
    // A 75 degree flick of the mouse: held 0.45 s (the ring waits at the screen edge), then the swing back.
    'a02-lock-glance-and-recentre': {
      setup: `(() => {
        const { ctx } = __dao;
        H.time(9 * 60);
        const A = H.arena(6, 'jian:wood_bronze', undefined, -2.5); H.play();
        H.run(0.5); A.face();
        const ok = ctx.combat.lockOn();
        H.run(1.2);
        window.S = { A, yaw0: ctx.player.state.yaw, n: 0, seen: [] };
        return { ok };
      })()`,
      strip: { frames: 6, label: 'flick 75°, hold 0.45 s, swing back', each: `(() => {
        const { ctx } = __dao; const S = window.S, s = ctx.player.state;
        // Frame 1: locked. 2: just after the flick. 3: 0.40 s (still held). 4: 0.8 s. 5: 1.2 s. 6: 1.6 s.
        const at = [0, 0.02, 0.4, 0.8, 1.2, 1.6][i], prev = i ? [0, 0.02, 0.4, 0.8, 1.2, 1.6][i - 1] : 0;
        if (i === 1) s.yaw += 75 * Math.PI / 180; // what the mouse does: the driver reads it back as a glance
        for (let k = 0; k < Math.round((at - prev) * 60); k++) __dao.step(1 / 60);
        const off = ((s.yaw - S.yaw0) * 180 / Math.PI);
        S.seen.push(Math.round(off * 10) / 10);
        const edge = document.querySelector('.dv-lock').classList.contains('is-edge');
        const ok = i < 5 || (Math.abs(S.seen[2] - 75) < 1.5 && Math.abs(S.seen[5]) < 2.5 && S.seen[5] > -0.5 && S.seen[3] < S.seen[2] && S.seen[4] < S.seen[3]);
        return { offDeg: S.seen.slice(), edge, locked: ctx.game.lockTarget === S.A.post, fail: ok ? undefined : 'the glance did not hold and swing back' };
      })()` },
    },

    // ---------------------------------------------------------------- A4 / A5 forms
    'a10-form-fists': {
      setup: `H.formSetup('', { side: 2.7, front: 0.5 })`,
      strip: { label: 'fists: jab, cross, palm, front kick', each: `H.form(i, [['light', .3], ['light', .3], ['light', .34], ['light', .2], ['', .42], ['', .8]])` },
    },
    'a11-form-jian': {
      setup: `H.formSetup('jian:wood_bronze')`,
      strip: { label: 'jian: cut, backhand cut, thrust', each: `H.form(i, [['light', .12], ['', .4], ['light', .12], ['', .4], ['light', .18], ['', .42]])` },
    },
    'a13-form-twin-daggers': {
      setup: `H.formSetup('twin_daggers:wood_bronze')`,
      strip: { label: 'twin daggers: right, left, right, left, double cross', each: `H.form(i, [['light', .5], ['light', .5], ['light', .5], ['light', .5], ['light', .26], ['', .55]])` },
    },
    'a14-form-dao': {
      setup: `H.formSetup('dao:wood_bronze')`,
      strip: { label: 'dao: sweep, backhand sweep, overhead', each: `H.form(i, [['light', .17], ['', .5], ['light', .42], ['', .62], ['light', .22], ['', .47]])` },
    },
    'a15-form-greatsword': {
      setup: `H.formSetup('greatsword:wood_bronze', { side: 2.4, front: 1.8 })`,
      strip: { label: 'greatsword: two-hand arc and return', each: `H.form(i, [['light', .23], ['', .45], ['', .63], ['light', .3], ['', .58], ['', .97]])` },
    },
    'a16-form-spear': {
      setup: `H.formSetup('spear:wood_bronze', { side: 2.8, front: 1.2 })`,
      strip: { label: 'spear: thrust, high thrust, butt-end sweep', each: `H.form(i, [['light', .15], ['', .4], ['light', .43], ['light', .23], ['', .47], ['', .97]])` },
    },
    'a17-form-staff': {
      setup: `H.formSetup('staff:wood_bronze', { side: 2.6, front: 1.4 })`,
      strip: { label: 'bo staff: top end, butt end, spin, overhead', each: `H.form(i, [['light', .43], ['light', .45], ['light', .34], ['', .71], ['light', .23], ['', .47]])` },
    },
    'a12-heavy-jian-piercing-thrust': {
      setup: `H.formSetup('jian:wood_bronze')`,
      strip: { label: 'jian Heavy: Piercing Thrust', each: `H.form(i, [['heavy', .17], ['', .26], ['', .34], ['', .45], ['', .7], ['', .97]])` },
    },
    'a18-heavy-daggers-cross-cut': {
      setup: `H.formSetup('twin_daggers:wood_bronze')`,
      strip: { label: 'twin daggers Heavy: Cross Cut', each: `H.form(i, [['heavy', .16], ['', .25], ['', .33], ['', .44], ['', .52], ['', .97]])` },
    },
    'a19-heavy-dao-rising-cleave': {
      setup: `H.formSetup('dao:wood_bronze')`,
      strip: { label: 'dao Heavy: Rising Cleave', each: `H.form(i, [['heavy', .16], ['', .22], ['', .27], ['', .36], ['', .7], ['', .97]])` },
    },
    'a20-heavy-greatsword-overhead-cleave': {
      setup: `H.formSetup('greatsword:wood_bronze', { side: 2.6, front: 1.6, up: 1.7 })`,
      strip: { label: 'greatsword Heavy: Overhead Cleave', each: `H.form(i, [['heavy', .16], ['', .24], ['', .3], ['', .36], ['', .44], ['', .8]])` },
    },
    'a21-heavy-spear-sweeping-arc': {
      setup: `H.formSetup('spear:wood_bronze', { side: 2.8, front: 2.0, up: 2.2 })`,
      strip: { label: 'spear Heavy: Sweeping Arc', each: `H.form(i, [['heavy', .16], ['', .22], ['', .27], ['', .31], ['', .37], ['', .8]])` },
    },
    'a22-heavy-staff-ground-pound': {
      setup: `H.formSetup('staff:wood_bronze', { side: 2.6, front: 1.4 })`,
      strip: { label: 'bo staff Heavy: Ground Pound', each: `H.form(i, [['heavy', .16], ['', .22], ['', .28], ['', .37], ['', .7], ['', .97]])` },
    },
    'a24-trail-jian': {
      setup: `H.formSetup('jian:wood_bronze', { fx: true })`,
      strip: { label: 'jian: the ribbon is where the blade was (the arc ahead is the crescent)', each: `H.form(i, [['light', .3], ['', .5], ['light', .3], ['', .5], ['light', .3], ['', .5]])` },
    },
    'a25-trail-twin-daggers': {
      setup: `H.formSetup('twin_daggers:wood_bronze', { fx: true, side: 1.7, front: 1.3 })`,
      strip: { label: 'twin daggers: a ribbon on each hand (the arc ahead is the crescent)', each: `H.form(i, [['light', .5], ['light', .5], ['light', .5], ['light', .5], ['light', .4], ['heavy', .46]])` },
    },
    'a26-trail-heavies': {
      setup: `H.formSetup('greatsword:wood_bronze', { fx: true, side: 2.6, front: 1.8, up: 1.7 })`,
      strip: { label: 'ribbons: zhanmadao arc, Overhead Cleave, then the spear and the staff', each: `H.trailTour(i)` },
    },
    // ---------------------------------------------------------------- A2 "Where is X?"
    // Asked under the Pavilion's own roof while the Elder is out: the answer must not send the
    // asker to the Jade Cloud Pavilion, and must not say he is "here".
    'a03-where-is-elder-bai-asked-in-his-pavilion': `(() => {
      const r = H.askWhere('Elder Bai Songhe', 9 * 60 + 20, (pl) => pl.name === 'Jade Cloud Pavilion');
      if (r.fail) return r;
      const bad = /Jade Cloud Pavilion/.test(r.answer.replace(/^[^:]*:/, ''));
      return { ...r, fail: /is at Jade Cloud Pavilion/.test(r.about) ? 'the Elder was in after all' : bad ? 'the answer names the room the speaker stands in' : undefined };
    })()`,
    // The same question out of doors: no "under this roof", no "in this very room".
    'a04-where-is-elder-bai-asked-out-of-doors': `(() => {
      const r = H.askWhere('Elder Bai Songhe', 9 * 60 + 20, (pl) => pl.open && !pl.way);
      if (r.fail) return r;
      const bad = /this (very )?room|this roof|these walls/i.test(r.answer);
      return { ...r, fail: !r.open ? 'the speaker was indoors' : bad ? 'an indoor line was said under the sky' : undefined };
    })()`,
    // ---------------------------------------------------------------- A3 kicked props and the keeper
    'a05-inn-brawl-stools-kicked-across-the-room': `(() => {
      const { ctx } = __dao;
      H.play();
      H.time(9 * 60 + 30); H.run(2);
      const rt = ctx.village.debug.runtime;
      const kicked = H.innBrawl(3);
      if (kicked.length === 0) return { fail: 'no stool could be kicked' };
      const K = H.innKeeper();
      const c = kicked.reduce((a, q) => a.add(H.V(q.away.pos.x, q.away.pos.y, q.away.pos.z)), H.V(0, 0, 0)).multiplyScalar(1 / kicked.length);
      H.cam(H.V(Math.min(98, c.x + 6.5), 13.6, Math.max(100, Math.min(112, c.z + 4.5))), H.V(c.x, 10.6, c.z));
      window.S = { kicked, K, c };
      return { kicked: kicked.length, away: ctx.voxel.props.props.filter((q) => q.away).length, keeper: K.name, action: K.v.action, builds: rt.sim.state.jobs ? rt.sim.state.jobs.filter((j) => j.kind === 'repair').length : 0 };
    })()`,
    'a06-innkeeper-tidies-a-kicked-stool': `(() => {
      const { ctx } = __dao;
      H.play();
      H.time(9 * 60 + 30); H.run(2);
      const kicked = H.innBrawl(3);
      if (kicked.length === 0) return { fail: 'no stool could be kicked' };
      const K = H.innKeeper(), F = ctx.voxel.props;
      const away = () => kicked.filter((q) => q.away).length;
      // Out of her way: the player waits by the door while she works.
      ctx.player.teleport(H.V(97.5, 10.05, 106.5), 0, 0);
      const near = () => kicked.some((q) => q.away && Math.hypot(q.away.pos.x - K.body.position.x, q.away.pos.z - K.body.position.z) < 1.7);
      const t = H.until(() => K.v.action === 'tidy' && near(), 90);
      H.run(0.6);
      const b = K.body.position;
      H.cam(H.V(Math.min(98, b.x + 4.2), 12.6, Math.max(100, Math.min(112, b.z + 3.6))), H.V(b.x, 10.9, b.z));
      const left = away();
      return { kicked: kicked.length, waited: Math.round(t * 10) / 10, action: K.v.action, stillDown: left, fail: t < 0 ? 'the keeper never came to tidy' : undefined };
    })()`,
    // ---------------------------------------------------------------- A4/A5 holds that must not have changed
    'a07-launcher-aim-and-outfits-at-the-elbow': {
      setup: `H.formSetup('jian:wood_bronze', { side: 1.9, front: 1.9, up: 1.5, lookUp: 1.15, ahead: 0.3 })`,
      strip: { label: 'launcher level, up, down · three outfits mid-cut: the sleeve bends at the elbow', each: `H.holdTour(i)` },
    },
    'a08-off-hand-grip-spear-staff-greatsword': {
      setup: `H.formSetup('spear:wood_bronze', { side: 1.7, front: 1.8, up: 1.45, lookUp: 1.15, ahead: 0.3 })`,
      strip: { label: 'two hands on the shaft: spear, bo staff, zhanmadao (at rest, then mid-strike)', each: `H.gripTour(i, [['spear:wood_bronze', 0], ['spear:wood_bronze', .3], ['staff:wood_bronze', 0], ['staff:wood_bronze', .3], ['greatsword:wood_bronze', 0], ['greatsword:wood_bronze', .4]])` },
    },
    // ---------------------------------------------------------------- A7 payoff and air juggle
    'a27-payoff-ground-pound': {
      setup: `H.formSetup('staff:wood_bronze', { fx: true, shift: -2, side: 4.2, front: 3.0, up: 2.6, lookUp: 0.5, ahead: 0.2 })`,
      strip: { label: 'Ground Pound: the hop, two rings, a circle of dust, the scorch', each: `H.form(i, [['heavy', .2], ['', .27], ['', .37], ['', .42], ['', .5], ['', .9]])` },
    },
    'a28-payoff-overhead-cleave': {
      setup: `H.formSetup('greatsword:wood_bronze', { fx: true, shift: -2, side: 4.4, front: 3.4, up: 2.4, lookUp: 0.5, ahead: 1.2 })`,
      strip: { label: 'Overhead Cleave: ring, fan of dust, scorch, the bounce', each: `H.form(i, [['heavy', .2], ['', .3], ['', .36], ['', .4], ['', .46], ['', .6]])` },
    },
    'a29-payoff-tour': {
      setup: `H.formSetup('', { fx: true, shift: -2, side: 4.6, front: 3.2, up: 2.4, lookUp: 0.8, ahead: 1.0 })`,
      strip: { label: 'payoffs: Palm Strike, Piercing Thrust, Cross Cut, Rising Cleave, Sweeping Arc, Ground Pound', each: `H.payoffTour(i, [['', .42], ['jian:wood_bronze', .38], ['twin_daggers:wood_bronze', .5], ['dao:wood_bronze', .4], ['spear:wood_bronze', .42], ['staff:wood_bronze', .44]])` },
    },
    // What is left on the flags a second after the dust: the Ground Pound's scorch under the feet, the
    // Overhead Cleave's where the blade came down. Nothing is broken; both fade within 9 s.
    'a33-scorch-marks-left-behind': `(() => {
      const { ctx } = __dao;
      H.formSetup('staff:wood_bronze', { fx: true, shift: -2 });
      H.form(0, [['heavy', .95]]);
      H.run(0.9);
      ctx.combat.setLoadout({ primary: 'greatsword:wood_bronze', hand: 'primary' });
      H.run(0.4); window.S.A.face();
      H.form(0, [['heavy', .95]]);
      H.run(1.3);
      const p = ctx.player.state.position, A = window.S.A;
      const mid = H.V(p.x, p.y, p.z).addScaledVector(A.fwd, 1.2);
      H.cam(mid.clone().addScaledVector(A.right, 3.2).addScaledVector(A.fwd, -2.4).add(H.V(0, 6.2, 0)), mid);
      let marks = 0;
      ctx.scene.traverse((o) => { if (o.name === 'scuff' && o.visible) marks++; });
      return { marks, fail: marks === 2 ? undefined : 'two marks were expected on the ground' };
    })()`,
    'a30-juggle-rising-cleave-bandit': {
      setup: `H.juggleStage(H.banditAtCamp())`,
      strip: { label: 'Rising Cleave on a bandit: coil, launch, the pause at the top, two re-lifts, down', each: `H.juggle(i)` },
    },
    // The inn's common room is 5 high: the whole launch fits under it.
    'a31-juggle-inn-common-room': {
      setup: `H.juggleStage(H.goblinAt(88, 10, 103), { from: H.V(1, 0, 0), view: H.V(0, 0, 1), dist: 5.6, up: 0.5, fixed: true })`,
      strip: { label: 'in the inn (ceiling 5 high): the launch stays under it', each: `H.juggle(i)` },
    },
    // On the bar counter the ceiling is 3 over its feet: the launch is cut down and the pause skipped.
    'a32-juggle-inn-ceiling-clamp': {
      setup: `H.juggleStage(H.goblinAt(82, 12, 105), { from: H.V(0, 0, -1), view: H.V(-1, 0, 0), feetY: 10, dist: 5.2, up: 0.6, lookUp: 2.0, fixed: true })`,
      strip: { label: 'on the bar, 3 under the ceiling: the launch is capped, no pause', each: `H.juggle(i)` },
    },
    'a23-dash-arts': {
      setup: `H.formSetup('', { side: 2.4, front: 1.4 })`,
      strip: { label: 'Dash arts: fists, jian, twin daggers, dao, spear, bo staff', each: `H.dashArts(i, [['', .45], ['jian:wood_bronze', .45], ['twin_daggers:wood_bronze', .45], ['dao:wood_bronze', .55], ['spear:wood_bronze', .45], ['staff:wood_bronze', .42]])` },
    },
  },
  b: {
    // ---------------------------------------------------------------- B1 the tiles themselves
    // No game in this one: the page imports src/voxel/textures and paints what it is given.
    'b01-tile-contact-sheet': { page: tileSheet },
  },
  c: {},
};

/** Six (or n) pictures on one sheet, three to a row, each over a caption bar with its number. */
const sheet = async (browser, shots, file, label) => {
  const cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols);
  const w = 640, h = 360, bar = 22;
  const page = await browser.newPage({ viewport: { width: cols * w, height: rows * (h + bar) }, deviceScaleFactor: 2 });
  const cells = shots.map((b, i) => `<div class="c"><img src="data:image/jpeg;base64,${b.toString('base64')}"><b>${i + 1} / ${shots.length}${label ? ` · ${label}` : ''}</b></div>`).join('');
  await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},${w}px)}.c{width:${w}px;height:${h + bar}px}img{width:${w}px;height:${h}px;display:block}b{display:block;height:${bar}px;padding-left:8px;font:600 13px/${bar}px system-ui;color:#e8e2d0;background:#1b1a18;white-space:nowrap;overflow:hidden}</style>${cells}`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
  await page.close();
};

const main = async () => {
  const scenes = GATES[GATE];
  if (!scenes) throw new Error(`unknown gate ${GATE}`);
  const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', DIRS[GATE]);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  let errors = 0, taken = 0;
  for (const [name, scene] of Object.entries(scenes)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 2 });
    page.setDefaultTimeout(600000);
    page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('[console.error]', m.text()); } });
    page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
    const run = (code) => page.evaluate(typeof code === 'string' ? code : `(${code.toString()})()`);
    const file = path.join(OUT, `${name}.jpg`);
    try {
      // A scene that is a page of its own (no game in it): it is handed the page and shoots it itself.
      if (typeof scene === 'object' && scene.page) {
        const info = await scene.page(page, file, new (require('url').URL)(URL).origin);
        taken++;
        if (info && info.fail) errors++;
        console.log(info && info.fail ? 'FAILED' : 'saved', path.relative(process.cwd(), file), JSON.stringify(info));
        await page.close();
        continue;
      }
      await page.goto(URL, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
      await page.waitForTimeout(1200);
      await page.evaluate(() => { window.__dao.paused = true; });
      await page.evaluate(`(${HELPERS.toString()})()`);
      await page.evaluate(`(${M2.toString()})()`);
      let info;
      if (typeof scene === 'object' && scene.strip) {
        info = await run(scene.setup);
        const shots = [];
        for (let i = 0; i < (scene.strip.frames ?? 6) && !(info && info.fail); i++) {
          const step = await run(`((i) => (${scene.strip.each}))(${i})`);
          if (step && typeof step === 'object') info = { ...info, ...step };
          await page.evaluate(() => { __dao.render(); });
          await page.waitForTimeout(120);
          shots.push(await page.screenshot({ type: 'jpeg', quality: 88, timeout: 300000 }));
        }
        if (scene.check) info = { ...info, ...(await run(scene.check)) };
        if (shots.length) await sheet(browser, shots, file, scene.strip.label);
      } else {
        info = await run(typeof scene === 'object' ? scene.setup : scene);
        await page.evaluate(() => { __dao.render(); });
        await page.waitForTimeout(350);
        await page.screenshot({ path: file, type: 'jpeg', quality: 86, timeout: 300000 });
      }
      taken++;
      if (info && info.fail) errors++;
      console.log(info && info.fail ? 'FAILED' : 'saved', path.relative(process.cwd(), file), JSON.stringify(info));
    } catch (e) {
      errors++;
      console.log('FAILED', name, String(e.message).split('\n')[0]);
    }
    await page.close();
  }
  if (!taken && !errors) console.log(`gate ${GATE} has no scenes yet`);
  console.log(errors ? `${errors} error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
};

module.exports = { M2, GATES };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
