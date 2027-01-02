/**
 * Milestone M2 (dojo, schools, technique workbench, combat polish, block textures): staged
 * screenshots, one gate at a time.
 *
 *   npm run dev                                  # in one terminal
 *   node scripts/m2-shots.cjs --gate base        # the four perf stations as they stood before M2
 *   node scripts/m2-shots.cjs --gate a           # Gate A scenes -> docs/screenshots/m2-gate-a/*.jpg
 *   node scripts/m2-shots.cjs --gate a a05,a11   # only some
 *   node scripts/m2-shots.cjs --gate c1          # Gate C part one: six sanity pictures -> docs/screenshots/m2-gate-c1/*.jpg
 *   node scripts/m2-shots.cjs --gate c2          # Gate C part two: seven sanity pictures -> docs/screenshots/m2-gate-c2/*.jpg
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
/** Gate B: also write every cell of a sheet as its own file into this folder (for a close look; not the repo). */
const CELLS = opt('--cells', null);
const ONLY = args[0] ? args[0].split(',') : null;
const DIRS = { base: 'm2-baseline', a: 'm2-gate-a', b: 'm2-gate-b', c: 'm2-gate-c', c1: 'm2-gate-c1', c2: 'm2-gate-c2' };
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
  /** The Mountain Dojo's landmark. */
  H.dojo = () => ctx.voxel.realm.home.landmarks.mountainDojo;
  /** A far place: the lens goes there, the columns round it are given time to load, and it is set again. */
  H.settle = (near, eye, target) => {
    H.cam(eye, target);
    for (let i = 0; i < 150; i++) __dao.step(1 / 60);
    H.cam(eye, target);
  };
  /** Slot `i`'s form thrown at a post `dist` ahead in the courtyard, by the shell (C / V / Q), on a clean frame. */
  H.formCast = (i, dist, key, more) => {
    H.time(10 * 60);
    H.unlock();
    const A = H.arena(dist, key);
    if (more) more(A);
    H.run(0.5); A.face();
    ctx.player.state.qi = ctx.player.state.maxQi;
    A.name = ctx.game.skills.names[i];
    A.cast = ctx.combat.castSkill(i);
    return A;
  };
  H.formTold = (A, i) => ({ form: A.name, cast: A.cast, hits: A.post.log.length, blows: A.post.log.slice(0, 4), cooldown: H.r1(ctx.game.skills.cooldown[i]), fail: A.cast ? undefined : 'the cast was refused' });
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

/**
 * Gate B: installed after the shared helpers. Every picture here is the WebGL canvas itself (no
 * HUD), taken twice from one frozen frame: block texture off (`uTexel` 0) and on (1). Nothing is
 * stepped between the two, so the only difference on screen is the tiles.
 */
const GATE_B = async () => {
  const { ctx, THREE } = __dao;
  const H = window.H, W = ctx.world, V = H.V;
  const B = (window.B = { cells: [] });
  B.ID = (await import('/src/voxel/blocks.ts')).BlockId;
  B.T = await import('/src/voxel/textures/index.ts');

  let texelU = null;
  /** The Tuner's value and the uniform itself: the uniform is only copied from the Tuner on a step. */
  B.texel = (v) => {
    ctx.tuning.blockTexture = v;
    if (!texelU) ctx.scene.traverse((o) => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (m.userData && m.userData.uTexel) texelU = m.userData.uTexel; });
    if (texelU) texelU.value = v;
    return !!texelU;
  };
  B.look = (eye, at, settle = 4) => {
    ctx.voxel.debugCamera(eye, at);
    for (let i = 0; i < settle; i++) __dao.step(1 / 60);
    ctx.voxel.finishDayNightTransition();
    __dao.render();
  };
  /** Render, and hand back the frame as a JPEG and (with `pixels`) as bytes, top row first. */
  B.frame = (pixels = false, quality = 0.9) => {
    // The buildings' floating name labels are not part of any surface: every Gate B frame is drawn without them.
    const names = ctx.scene.getObjectByName('building-labels');
    if (names) names.visible = false;
    __dao.render();
    const out = { url: ctx.renderer.domElement.toDataURL('image/jpeg', quality) };
    if (pixels) {
      const gl = ctx.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const raw = new Uint8Array(w * h * 4);
      ctx.renderer.setRenderTarget(null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      out.w = w; out.h = h; out.px = raw; // bottom row first: `B.at` flips
    }
    return out;
  };
  B.pair = (eye, at, pixels = false) => {
    B.look(eye, at);
    B.texel(0); const flat = B.frame(pixels);
    B.texel(1); const tiles = B.frame(pixels);
    return { flat, tiles };
  };
  const lum = (px, i) => px[i] * 0.3 + px[i + 1] * 0.5 + px[i + 2] * 0.2;
  /** Byte offset of pixel (x, y), y counted from the top of the picture. */
  B.at = (f, x, y) => ((f.h - 1 - y) * f.w + x) * 4;
  /** Rays through the picture the camera has just drawn: `dir(fx, fy)`, both 0..1, y down. */
  B.rays = () => {
    const cam = ctx.camera;
    cam.updateMatrixWorld();
    const o = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    return { o, dir: (fx, fy) => new THREE.Vector3(fx * 2 - 1, 1 - fy * 2, 0.5).applyMatrix4(cam.projectionMatrixInverse).applyMatrix4(cam.matrixWorld).sub(o).normalize() };
  };
  /** A grey picture out of one number per pixel (0..255 after `gain`), as a JPEG. `tint(i)` may colour a pixel. */
  B.heat = (w, h, value, gain, tint) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.min(255, value[i] * gain), t = tint ? tint(i) : null;
      img.data[i * 4] = t ? t[0] : v; img.data[i * 4 + 1] = t ? t[1] : v; img.data[i * 4 + 2] = t ? t[2] : v; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.9);
  };

  /** The hour, set once: every skip runs the village on to that time of day. */
  B.time = (mod) => { if (B.mod !== mod) { H.time(mod); B.mod = mod; } };

  // ------------------------------------------------------------------ finding a surface to look at
  /** Exposed faces of the given blocks in a box, each scored by how much of the same surface lies around it. */
  B.faces = (names, box, kind, min) => {
    const set = new Set(names.map((n) => B.ID[n])), out = [];
    const N = kind === 'top' ? [[0, 1, 0]] : [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    const [x0, y0, z0, x1, y1, z1] = box;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (!set.has(W.getBlock(x, y, z))) continue;
      for (const n of N) {
        if (W.getBlock(x + n[0], y + n[1], z + n[2]) !== 0) continue;
        const t = kind === 'top' ? [1, 0, 0] : [n[2], 0, -n[0]], b = kind === 'top' ? [0, 0, 1] : [0, 1, 0];
        const ra = 3, rb = kind === 'top' ? 3 : 2;
        let s = 0;
        for (let i = -ra; i <= ra; i++) for (let j = -rb; j <= rb; j++) {
          const qx = x + t[0] * i + b[0] * j, qy = y + t[1] * i + b[1] * j, qz = z + t[2] * i + b[2] * j;
          if (set.has(W.getBlock(qx, qy, qz)) && W.getBlock(qx + n[0], qy + n[1], qz + n[2]) === 0) s++;
        }
        if (s >= min) out.push({ x, y, z, n, s });
      }
    }
    return out.sort((p, q) => q.s - p.s || p.y - q.y || p.z - q.z || p.x - q.x);
  };
  /** An eye `dist` voxels off one of the faces with a clear line to it and to the surface around it. */
  B.eyeFor = (cands, dist, kind) => {
    const dirs = [];
    if (kind === 'top') for (const el of [0.55, 0.75, 0.38, 1.0]) for (let k = 0; k < 8; k++) dirs.push([el, k * Math.PI / 4 + 0.4]);
    else for (const el of [0.1, 0.22, 0.38, 0.55, 0.75]) for (const yaw of [0.32, -0.32, 0.6, -0.6, 0.06]) dirs.push([el, yaw]);
    // Cast from the surface out to the eye: an eye above the top of the world is still an eye.
    const clear = (eye, p) => {
      const d = eye.clone().sub(p), len = d.length();
      return !W.raycast(p.x, p.y, p.z, d.x, d.y, d.z, len);
    };
    for (const [el, yaw] of dirs) for (const c of cands.slice(0, 500)) {
      const fc = V(c.x + 0.5 + c.n[0] * 0.5, c.y + 0.5 + c.n[1] * 0.5, c.z + 0.5 + c.n[2] * 0.5);
      const a = kind === 'top' ? yaw : Math.atan2(c.n[0], c.n[2]) + yaw;
      const d = V(Math.cos(el) * Math.sin(a), Math.sin(el), Math.cos(el) * Math.cos(a));
      const eye = fc.clone().addScaledVector(d, dist);
      if (eye.x < 2 || eye.z < 2 || eye.x > W.sizeX - 2 || eye.z > W.sizeZ - 2) continue;
      if (eye.y < W.sizeY && !H.roomy(eye, 1)) continue;
      // The face itself and four points of the surface round it: a post in the way fails the view.
      const t = kind === 'top' ? V(1, 0, 0) : V(c.n[2], 0, -c.n[0]), b = kind === 'top' ? V(0, 0, 1) : V(0, 1, 0);
      const out = fc.clone().addScaledVector(V(c.n[0], c.n[1], c.n[2]), 0.05);
      if (!clear(eye, out)) continue;
      let seen = 0;
      for (const [i, j] of [[-1.4, 0], [1.4, 0], [0, -0.9], [0, 0.9]]) if (clear(eye, out.clone().addScaledVector(t, i).addScaledVector(b, j))) seen++;
      if (seen >= 3) return { eye, at: fc, score: c.s };
    }
    return null;
  };

  B.BOX = { emerald: [30, 4, 30, 226, 50, 226], redstone: [540, 2, 100, 730, 60, 284] };
  B.SURFACES = {
    planks: { ids: ['WoodPlank'], kind: 'side', min: 12 },
    'dark timber': { ids: ['WoodDark'], kind: 'side', min: 10 },
    'plaster (course line)': { ids: ['Plaster', 'PlasterWarm'], kind: 'side', min: 9 },
    'brick oven': { ids: ['Brick'], kind: 'side', min: 3 },
    cobble: { ids: ['Cobble'], kind: 'top', min: 30 },
    'fortress wall': { ids: ['FortressStone'], kind: 'side', min: 4 },
    'slate roof': { ids: ['RoofSlate'], kind: 'top', min: 6 },
    'paper screens': { ids: ['PaperScreen'], kind: 'side', min: 10 },
    grass: { ids: ['Grass'], kind: 'top', min: 45 },
    foliage: { ids: ['PineLeaves'], kind: 'side', min: 10 },
    'red rock': { ids: ['RedRock'], kind: 'side', min: 24 },
    'red sand': { ids: ['RedSand'], kind: 'top', min: 45 },
    'mesa strata': { ids: ['RedRockDark'], kind: 'side', min: 14 },
  };
  /** Plan one sheet: every named surface at every distance. Returns how many cells, and which found no view. */
  B.plan = (region, mod, names, dists = [3, 12, 60]) => {
    const when = mod === 720 ? 'noon' : mod === 0 ? 'midnight' : `${Math.floor(mod / 60)}:${String(mod % 60).padStart(2, '0')}`;
    const missing = [];
    for (const name of names) {
      const s = B.SURFACES[name], cands = B.faces(s.ids, B.BOX[region], s.kind, s.min);
      for (const d of dists) {
        const v = B.eyeFor(cands, d, s.kind);
        if (!v) missing.push(`${name} at ${d}`);
        B.cells.push({ cap: `${name} · ${d} voxels · ${when}`, v, mod });
      }
    }
    return { cells: B.cells.length, missing, fail: missing.length ? `no clear view of: ${missing.join(', ')}` : undefined };
  };
  B.cell = (i) => {
    const c = B.cells[i];
    B.time(c.mod);
    if (!c.v) return { cap: `${c.cap} (no clear view)` };
    const p = B.pair(c.v.eye, c.v.at);
    return { cap: c.cap, a: p.flat.url, b: p.tiles.url };
  };

  // ------------------------------------------------------------------ test surfaces for the seam checks
  /** A brick wall (mode 2, running bond) 48 wide and 14 high, and a meadow (mode 3, mirrored) 96 square, built in clear air. */
  B.build = (what) => {
    for (const [x, y, z] of B.built || []) W.setBlock(x, y, z, 0);
    B.built = [];
    const put = (x0, y0, z0, x1, y1, z1, id) => {
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (W.getBlock(x, y, z) !== 0) throw new Error(`the test surface would cut into the world at ${x},${y},${z}`);
        W.setBlock(x, y, z, id);
        B.built.push([x, y, z]);
      }
    };
    if (what === 'wall') {
      put(104, 44, 128, 151, 57, 128, B.ID.Brick);
      // u along +x, v up; seen from +z.
      B.surface = { origin: V(104, 44, 129), u: V(1, 0, 0), v: V(0, 1, 0), n: V(0, 0, 1), size: [48, 14], centre: V(128, 51, 129), tile: 'brick' };
    } else {
      put(80, 46, 80, 175, 46, 175, B.ID.Grass);
      B.surface = { origin: V(80, 47, 80), u: V(1, 0, 0), v: V(0, 0, 1), n: V(0, 1, 0), size: [96, 96], centre: V(128, 47, 128), tile: 'grass' };
    }
    for (let i = 0; i < 6; i++) __dao.step(1 / 60);
    __dao.render();
    const t = B.T.TILES[B.surface.tile];
    let lo = 255, hi = 0;
    for (let k = 0; k < t.variants; k++) { const px = B.T.drawTile(t.layer + k); for (let i = 0; i < px.length; i += 4) { lo = Math.min(lo, px[i]); hi = Math.max(hi, px[i]); } }
    B.surface.contrast = (hi - lo) / 128;
    return { tile: B.surface.tile, layer: t.layer, tileContrast: Math.round(B.surface.contrast * 1000) / 1000 };
  };
  /** Face-on (`graze` false) or at 80 degrees off the normal, `dist` voxels from the middle of the test surface. */
  B.surfaceEye = (dist, graze) => {
    const s = B.surface, a = graze ? (80 * Math.PI) / 180 : 0;
    // Face-on is a hair off the normal, so a column of pixels is never exactly a column of texels.
    const tilt = graze ? 0 : 0.012;
    return s.centre.clone().addScaledVector(s.n, dist * Math.cos(a)).addScaledVector(s.u, dist * Math.sin(a) + dist * tilt).addScaledVector(s.v, dist * tilt * 0.7);
  };
  /**
   * For every pixel that shows the test surface: where on it the pixel lands, and whether the
   * pixel straddles a voxel boundary (`edge`) or lies inside one voxel (`inner`).
   */
  B.classify = (f) => {
    const s = B.surface, r = B.rays(), kind = new Uint8Array(f.w * f.h);
    const hit = (fx, fy) => {
      const d = r.dir(fx, fy), den = d.dot(s.n);
      if (Math.abs(den) < 1e-6) return null;
      const t = s.origin.clone().sub(r.o).dot(s.n) / den;
      if (t <= 0) return null;
      const p = r.o.clone().addScaledVector(d, t).sub(s.origin);
      return [p.dot(s.u), p.dot(s.v)];
    };
    const m = 0.75; // a margin inside the surface: its outer rim is lit and shaded differently
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const c = hit((x + 0.5) / f.w, (y + 0.5) / f.h);
      if (!c || c[0] < m || c[1] < m || c[0] > s.size[0] - m || c[1] > s.size[1] - m) continue;
      const l = hit(x / f.w, (y + 0.5) / f.h), rr = hit((x + 1) / f.w, (y + 0.5) / f.h), u = hit((x + 0.5) / f.w, y / f.h), d = hit((x + 0.5) / f.w, (y + 1) / f.h);
      if (!l || !rr || !u || !d) continue;
      const cells = [l, rr, u, d].map((q) => `${Math.floor(q[0])},${Math.floor(q[1])}`);
      kind[y * f.w + x] = cells.every((q) => q === cells[0]) ? 1 : 2;
    }
    return kind;
  };
  /** Run `fn` with the chunk shader's source patched (`edits`: [from, to] pairs), then put the shipped one back. */
  B.withShader = (key, edits, fn) => {
    let mat = null;
    ctx.scene.traverse((o) => { if (o.material && o.material.userData && o.material.userData.uTexel) mat = o.material; });
    const compile = mat.onBeforeCompile, cacheKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      for (const [from, to] of edits) {
        if (!shader.fragmentShader.includes(from)) throw new Error(`the chunk shader no longer has: ${from}`);
        shader.fragmentShader = shader.fragmentShader.replace(from, to);
      }
    };
    mat.customProgramCacheKey = () => `dao-voxel-opaque-${key}`;
    mat.needsUpdate = true;
    try { return fn(); } finally {
      mat.onBeforeCompile = compile; mat.customProgramCacheKey = cacheKey; mat.needsUpdate = true;
      __dao.render();
    }
  };
  /** Not shipped. The same tiles with no per-cell change to the lookup: a uv that never jumps has no seam to get wrong. */
  B.CONTINUOUS = [['voxMode == 2.0', 'voxMode == 20.0'], ['voxMode == 3.0', 'voxMode == 30.0']];
  /** Not shipped. The mistake the shader's explicit gradients are there to prevent. */
  B.IMPLICIT = [['textureLod(uTiles, vec3(tuv, voxTile), voxLod)', 'texture(uTiles, vec3(tuv, voxTile))']];
  /**
   * What the tiles do to one view of the test surface: textured minus flat, per pixel, with the
   * generic voxel seam switched off in both, on the pixels that straddle a voxel boundary
   * (`edge`) and on those inside a voxel (`inner`). `flatEdge` / `flatInner` are the shares of
   * those pixels where the tile does as good as nothing (under four tenths of its mean inside).
   */
  B.seamStats = (dist, graze) => {
    const s = B.surface, eye = B.surfaceEye(dist, graze), seam = ctx.voxel.entityUniforms.uSeam, was = seam.value;
    seam.value = 0;
    const p = B.pair(eye, s.centre, true), kind = B.classify(p.tiles);
    seam.value = was;
    const w = p.tiles.w, h = p.tiles.h, delta = new Float32Array(w * h);
    let nIn = 0, nEdge = 0, sIn = 0, flatSum = 0;
    const rows = new Float64Array(h), rowN = new Uint32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = kind[y * w + x];
      if (!k) continue;
      const i = B.at(p.tiles, x, y), lt = lum(p.tiles.px, i), lf = lum(p.flat.px, i), d = Math.abs(lt - lf);
      delta[y * w + x] = d;
      if (k === 1) { nIn++; sIn += d; } else nEdge++;
      flatSum += lf; rows[y] += lt; rowN[y]++;
    }
    const n = nIn + nEdge, inner = nIn ? sIn / nIn : 0, nothing = inner * 0.4;
    let zIn = 0, zEdge = 0;
    for (let i = 0; i < w * h; i++) if (kind[i] && delta[i] < nothing) { if (kind[i] === 1) zIn++; else zEdge++; }
    let rowStep = 0;
    for (let y = 1; y < h; y++) if (rowN[y] > w * 0.2 && rowN[y - 1] > w * 0.2) rowStep = Math.max(rowStep, Math.abs(rows[y] / rowN[y] - rows[y - 1] / rowN[y - 1]));
    return { p, pixels: n, inner, flatInner: zIn / Math.max(1, nIn), flatEdge: zEdge / Math.max(1, nEdge), rowStep, rowLimit: s.contrast * (n ? flatSum / n : 0) };
  };
  /** How much more often the tile goes flat on a voxel boundary than it does with a continuous uv. */
  B.SEAM_LIMIT = 0.06;
  const r2 = (v) => Math.round(v * 100) / 100, pct = (v) => `${Math.round(v * 100)} %`;
  /**
   * The seam check of one view (plan 8.5, check 6). A lookup whose derivative spikes at a cell
   * boundary falls to a small mip there, which is all but flat 128: the tile vanishes along voxel
   * boundaries, in rows and columns a pixel or two wide. How often a boundary pixel is flat
   * depends on the tile and the distance too, so the view is shot twice: with the shipped shader
   * and with the per-cell uv changes taken out (continuous uv, which cannot have the fault). The
   * shipped one may not be flat on boundaries more often than that reference. And no row of
   * pixels may step from its neighbour by more than the tile's own contrast.
   */
  B.seam = (dist, graze, label, edits) => {
    const ref = B.withShader('continuous', B.CONTINUOUS, () => B.seamStats(dist, graze));
    const got = edits ? B.withShader('control', edits, () => B.seamStats(dist, graze)) : B.seamStats(dist, graze);
    const excess = (got.flatEdge - got.flatInner) - (ref.flatEdge - ref.flatInner);
    const m = { view: label, pixels: got.pixels, tileDelta: r2(got.inner), flatOnBoundaries: r2(got.flatEdge), flatInside: r2(got.flatInner), referenceOnBoundaries: r2(ref.flatEdge), referenceInside: r2(ref.flatInner), excess: r2(excess), limit: B.SEAM_LIMIT, rowStep: r2(got.rowStep), rowLimit: r2(got.rowLimit) };
    const bad = [];
    if (got.pixels < 2000) bad.push('the surface is barely in view');
    if (excess > B.SEAM_LIMIT) bad.push(`the tile goes flat on voxel boundaries (${pct(got.flatEdge)} of boundary pixels; ${pct(ref.flatEdge)} with a continuous uv)`);
    if (got.rowStep > got.rowLimit) bad.push(`a row of pixels steps by ${m.rowStep} (limit ${m.rowLimit})`);
    return { cap: `${label} · flat on boundaries ${pct(got.flatEdge)} (continuous uv ${pct(ref.flatEdge)}), excess ${m.excess} ≤ ${B.SEAM_LIMIT} · row step ${m.rowStep} ≤ ${m.rowLimit}${bad.length ? ' · FAIL' : ''}`, a: got.p.flat.url, b: got.p.tiles.url, m, fail: bad.length ? `${label}: ${bad.join('; ')}` : undefined };
  };
  /** What the check is for: the same view with implicit derivatives (NOT the shipped shader). It must fail. */
  B.control = (dist, graze, label) => {
    const out = B.seam(dist, graze, label, B.IMPLICIT), caught = !!out.fail;
    // Shown four times life size, the shipped shader on the left: the fault is a line one pixel wide.
    const seam = ctx.voxel.entityUniforms.uSeam, was = seam.value;
    seam.value = 0;
    out.a = B.pair(B.surfaceEye(dist, graze), B.surface.centre).tiles.url;
    seam.value = was;
    out.zoom = 4; out.la = 'shipped (x4)'; out.lb = 'implicit derivatives (x4)';
    return { ...out, cap: `CONTROL, not shipped: implicit derivatives · ${label} · excess ${out.m.excess} · ${caught ? 'caught, as it must be' : 'NOT CAUGHT'}`, m: { ...out.m, control: true, caught }, fail: caught ? undefined : `${label}: the seam check did not catch implicit derivatives` };
  };

  // ------------------------------------------------------------------ shimmer under a slow pan
  /**
   * Two seconds of a slow pan (1.5 degrees a second, 30 frames a second: under half a pixel a
   * frame) across the test surface from 60 voxels, with the tiles off and on. Shimmer is light
   * that changes from frame to frame faster than the picture moves: the mean change between
   * consecutive frames, per pixel of the surface, is reported for both.
   */
  B.shimmer = (label) => {
    const s = B.surface, frames = 60, per = ((1.5 / 30) * Math.PI) / 180;
    // A wall is faced. A floor is seen from 40 degrees above it, the way a walker on a rise sees
    // a meadow: from straight overhead a sideways look would spin the picture, not pan it.
    const eye = s.n.y > 0.5 ? s.centre.clone().addScaledVector(s.n, 60 * Math.sin(0.7)).addScaledVector(s.v, 60 * Math.cos(0.7)) : B.surfaceEye(60, false);
    const run = (texel) => {
      B.texel(texel);
      let prev = null, first = null, kind = null, acc = null, total = 0, n = 0, peak = 0;
      for (let i = 0; i <= frames; i++) {
        const a = (i - frames / 2) * per, at = s.centre.clone().addScaledVector(s.u, Math.tan(a) * 60);
        ctx.voxel.debugCamera(eye, at);
        const f = B.frame(true);
        if (!first) { first = f.url; kind = B.classify(f); acc = new Float32Array(f.w * f.h); }
        if (prev) for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
          if (!kind[y * f.w + x]) continue;
          const k = B.at(f, x, y), d = Math.abs(lum(f.px, k) - lum(prev.px, k));
          acc[y * f.w + x] += d / frames; total += d; n++; if (d > peak) peak = d;
        }
        prev = f;
      }
      return { first, mean: total / Math.max(1, n), peak, heat: B.heat(prev.w, prev.h, acc, 48, (i) => (kind[i] ? null : [18, 24, 44])) };
    };
    B.look(eye, s.centre);
    const flat = run(0), tiles = run(1), r2 = (v) => Math.round(v * 100) / 100;
    const m = { view: label, frames, flatMean: r2(flat.mean), tilesMean: r2(tiles.mean), added: r2(tiles.mean - flat.mean), flatPeak: r2(flat.peak), tilesPeak: r2(tiles.peak) };
    // The tiles may add at most 1.5 levels of 255 of frame-to-frame change on average.
    const fail = m.added > 1.5 ? `${label}: the tiles add ${m.added} / 255 of frame-to-frame change under a slow pan` : undefined;
    return [
      { cap: `${label} · 60 voxels · first frame of the pan`, a: flat.first, b: tiles.first, m, fail },
      { cap: `flat: change per frame x48 · mean ${m.flatMean} / 255, peak ${m.flatPeak}`, img: flat.heat },
      { cap: `tiles: change per frame x48 · mean ${m.tilesMean} / 255, peak ${m.tilesPeak}${fail ? ' · FAIL' : ''}`, img: tiles.heat },
    ];
  };

  // ------------------------------------------------------------------ the far field
  B.STATIONS = [
    { name: 'Emerald plaza', eye: [128, 11.7, 150], look: [128, 12, 104] },
    { name: 'Redstone forge yard', eye: [642, 10.7, 190], look: [642, 11, 180] },
    { name: 'Trade Road midpoint', eye: [400, 20.7, 300], look: [440, 18, 305] },
    { name: "Guardian's cave", eye: [221, 26.7, 34], look: [221, 27, 22] },
    // Two of the four stand indoors or in a yard and see nothing 60 voxels off, so two long views as well.
    { name: 'Emerald Hollow, long view', eye: [128, 34, 236], look: [128, 12, 120] },
    { name: 'Redstone Gorge, long view', eye: [585, 44, 130], look: [680, 14, 220] },
  ];
  /**
   * One station: the same frozen frame with the tiles off and on. Every second pixel is traced
   * into the voxel world; where the world is hit more than 60 voxels away, the two frames may
   * differ by less than 2 / 255 on average (mean of |difference| over the three channels).
   */
  B.far = (i, mod) => {
    B.time(mod);
    const when = mod === 720 ? 'noon' : 'midnight';
    const st = B.STATIONS[i], eye = V(...st.eye);
    // The M1 stations are where a walker stands; an eye in rock moves up to the first clear cell.
    while (W.isSolid(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z)) && eye.y < W.sizeY) eye.y += 1;
    const p = B.pair(eye, V(...st.look), true), f = p.tiles, r = B.rays();
    const delta = new Float32Array(f.w * f.h), zone = new Uint8Array(f.w * f.h);
    let nFar = 0, sFar = 0, nNear = 0, sNear = 0, peak = 0;
    for (let y = 0; y < f.h; y += 2) for (let x = 0; x < f.w; x += 2) {
      const d = r.dir((x + 0.5) / f.w, (y + 0.5) / f.h), hit = W.raycast(r.o.x, r.o.y, r.o.z, d.x, d.y, d.z, 400);
      const k = B.at(f, x, y), dl = (Math.abs(f.px[k] - p.flat.px[k]) + Math.abs(f.px[k + 1] - p.flat.px[k + 1]) + Math.abs(f.px[k + 2] - p.flat.px[k + 2])) / 3;
      const dist = hit ? Math.hypot(hit.px - r.o.x, hit.py - r.o.y, hit.pz - r.o.z) : -1;
      const z = dist > 60 ? 2 : dist >= 0 ? 1 : 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (x + ox < f.w && y + oy < f.h) { delta[(y + oy) * f.w + x + ox] = dl; zone[(y + oy) * f.w + x + ox] = z; }
      if (z === 2) { nFar++; sFar += dl; if (dl > peak) peak = dl; } else if (z === 1) { nNear++; sNear += dl; }
    }
    const r2 = (v) => Math.round(v * 100) / 100, farMean = nFar ? sFar / nFar : 0;
    const m = { station: st.name, when, farPixels: nFar * 4, farShare: r2((nFar * 4) / (f.w * f.h)), farMean: r2(farMean), farPeak: r2(peak), nearMean: r2(nNear ? sNear / nNear : 0) };
    const fail = farMean >= 2 ? `${st.name}, ${when}: pixels beyond 60 voxels change by ${m.farMean} / 255` : undefined;
    // Beyond 60 voxels: the difference x32 in grey. Nearer: the same in dim blue (not judged). Sky: black.
    const heat = B.heat(f.w, f.h, delta, 32, (k) => (zone[k] === 2 ? null : zone[k] === 1 ? [0, Math.min(90, delta[k] * 8), Math.min(140, 30 + delta[k] * 12)] : [0, 0, 0]));
    return [
      { cap: `${st.name} · ${when} · beyond 60 voxels: mean ${m.farMean} / 255 (limit 2)${nFar ? '' : ' · nothing that far in view'}${fail ? ' · FAIL' : ''}`, a: p.flat.url, b: p.tiles.url, m, fail },
      { cap: `difference x32, grey beyond 60 voxels (${Math.round(m.farShare * 100)} % of the frame), blue nearer`, img: heat },
    ];
  };
};

/**
 * A sheet of Gate B cells, each a true 1280 x 720 frame shown 1 : 1 (640 x 360 at device scale 2).
 * A cell with two pictures is split down the middle: texture off on the left, on on the right.
 */
const gridSheet = async (browser, cells, file, { cols = 3, title = '' }) => {
  const w = 640, h = 360, bar = 22, head = title ? 28 : 0, rows = Math.ceil(cells.length / cols);
  const page = await browser.newPage({ viewport: { width: cols * w, height: head + rows * (h + bar) }, deviceScaleFactor: 2 });
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const z = (c) => (c.zoom ? ` style="transform:scale(${c.zoom});image-rendering:pixelated"` : '');
  const html = cells.map((c) => {
    const view = c.a && c.b ? `<img${z(c)} src="${c.a}"><img${z(c)} class="t" src="${c.b}"><i></i><s class="l">${esc(c.la || 'texture off')}</s><s class="r">${esc(c.lb || 'texture on')}</s>` : c.img ? `<img src="${c.img}">` : '';
    return `<div class="c"><div class="v">${view}</div><b${/FAIL|NOT CAUGHT|no clear view/.test(c.cap) ? ' class="bad"' : ''}>${esc(c.cap)}</b></div>`;
  }).join('');
  await page.setContent(`<style>body{margin:0;background:#111}h1{margin:0;height:${head}px;padding-left:8px;font:600 14px/${head}px system-ui;color:#f1e9d2;background:#26231f;white-space:nowrap;overflow:hidden}.g{display:grid;grid-template-columns:repeat(${cols},${w}px)}.c{width:${w}px;height:${h + bar}px}.v{position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#000}.v img{position:absolute;left:0;top:0;width:${w}px;height:${h}px;display:block}.v .t{clip-path:inset(0 0 0 50%)}.v i{position:absolute;left:${w / 2}px;top:0;width:1px;height:${h}px;background:rgba(255,255,255,.6)}.v s{position:absolute;top:4px;font:600 11px system-ui;color:#fff;text-decoration:none;text-shadow:0 0 3px #000,0 0 3px #000}.l{right:${w / 2 + 6}px}.r{left:${w / 2 + 6}px}b{display:block;height:${bar}px;padding-left:8px;font:600 12px/${bar}px system-ui;color:#e8e2d0;background:#1b1a18;white-space:nowrap;overflow:hidden}b.bad{color:#ff9a86}</style>${title ? `<h1>${esc(title)}</h1>` : ''}<div class="g">${html}</div>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.waitForTimeout(200);
  await page.screenshot({ path: file, type: 'jpeg', quality: 84 });
  await page.close();
};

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
    // ---------------------------------------------------------------- B3 texture off against on
    // One row per surface: 3, 12 and 60 voxels away. The script finds each view itself (an exposed
    // face of that block with a clear line to the eye), so the sheets follow the world if it changes.
    'b02-emerald-noon-timber-plaster-brick-cobble': { dsf: 1, grid: { cols: 3, title: 'Emerald Hollow, noon · block texture off | on · 3, 12 and 60 voxels', setup: `B.plan('emerald', 720, ['planks', 'dark timber', 'plaster (course line)', 'brick oven', 'cobble'])`, each: `B.cell(i)` } },
    'b03-emerald-noon-fortress-roof-paper-grass-foliage': { dsf: 1, grid: { cols: 3, title: 'Emerald Hollow, noon · block texture off | on · 3, 12 and 60 voxels', setup: `B.plan('emerald', 720, ['fortress wall', 'slate roof', 'paper screens', 'grass', 'foliage'])`, each: `B.cell(i)` } },
    'b04-emerald-midnight-timber-plaster-brick-cobble': { dsf: 1, grid: { cols: 3, title: 'Emerald Hollow, midnight · block texture off | on · 3, 12 and 60 voxels', setup: `B.plan('emerald', 0, ['planks', 'dark timber', 'plaster (course line)', 'brick oven', 'cobble'])`, each: `B.cell(i)` } },
    'b05-emerald-midnight-fortress-roof-paper-grass-foliage': { dsf: 1, grid: { cols: 3, title: 'Emerald Hollow, midnight (the paper screens are lit) · block texture off | on · 3, 12 and 60 voxels', setup: `B.plan('emerald', 0, ['fortress wall', 'slate roof', 'paper screens', 'grass', 'foliage'])`, each: `B.cell(i)` } },
    'b06-redstone-gorge-noon-and-midnight': { dsf: 1, grid: { cols: 3, title: 'Redstone Gorge, noon then midnight · block texture off | on · 3, 12 and 60 voxels', setup: `(B.plan('redstone', 720, ['red rock', 'red sand', 'mesa strata']), B.plan('redstone', 0, ['red rock', 'red sand', 'mesa strata']))`, each: `B.cell(i)` } },
    // ---------------------------------------------------------------- B3 seams (plan 8.5, check 6)
    // A brick wall and a meadow built by the script in clear air over the town, so nothing but the
    // shader draws on them. The last cells are a control: the same view with implicit derivatives,
    // which is NOT what ships, to show that the check catches the flat line it is there to catch.
    'b07-seams-mode-2-brick-wall': { dsf: 1, grid: { cols: 3, title: 'Seams, mode 2 (running bond): a 48 x 14 brick wall at 8, 24 and 60 voxels, face-on and grazing (80°) · texture off | on', setup: `(B.time(720), { ...B.build('wall'), cells: 9 })`, each: `[
      () => B.seam(8, false, 'face-on, 8 voxels'), () => B.seam(24, false, 'face-on, 24 voxels'), () => B.seam(60, false, 'face-on, 60 voxels'),
      () => B.seam(8, true, 'grazing, 8 voxels'), () => B.seam(24, true, 'grazing, 24 voxels'), () => B.seam(60, true, 'grazing, 60 voxels'),
      () => B.control(8, false, 'face-on, 8'), () => B.control(24, false, 'face-on, 24'), () => B.control(24, true, 'grazing, 24'),
    ][i]()` } },
    'b08-seams-mode-3-meadow': { dsf: 1, grid: { cols: 3, title: 'Seams, mode 3 (hash and mirror): a 96 x 96 meadow at 8, 24 and 60 voxels, face-on and grazing (80°) · texture off | on', setup: `(B.time(720), { ...B.build('meadow'), cells: 9 })`, each: `[
      () => B.seam(8, false, 'face-on, 8 voxels'), () => B.seam(24, false, 'face-on, 24 voxels'), () => B.seam(60, false, 'face-on, 60 voxels'),
      () => B.seam(8, true, 'grazing, 8 voxels'), () => B.seam(24, true, 'grazing, 24 voxels'), () => B.seam(60, true, 'grazing, 60 voxels'),
      () => B.control(8, false, 'face-on, 8'), () => B.control(24, false, 'face-on, 24'), () => B.control(24, true, 'grazing, 24'),
    ][i]()` } },
    'b09-shimmer-slow-pan-at-60-voxels': { dsf: 1, grid: { cols: 3, title: 'Shimmer: a 2 s slow pan (1.5°/s, 60 frames) at 60 voxels · first frame, then the mean change from frame to frame with texture off and on', setup: `(B.time(720), { cells: 2 })`, each: `[
      () => (B.build('wall'), B.shimmer('brick wall (mode 2)')), () => (B.build('meadow'), B.shimmer('meadow (mode 3), from 40° above')),
    ][i]()` } },
    // ---------------------------------------------------------------- B3 the far field (plan 8.5, check 3)
    'b10-far-field-stations-and-long-views': { dsf: 1, grid: { cols: 4, title: 'Far field: the four M1 stations and two long views, at noon then midnight · texture off | on, then the difference beyond 60 voxels (limit: mean 2 / 255)', setup: `({ cells: 12 })`, each: `B.far(i % 6, i < 6 ? 720 : 0)` } },
  },
  c: {},
  // Gate C, part one (C0 to C6): six quick sanity pictures, no more.
  c1: {
    'c1-01-dojo-on-the-slope': () => {
      const { ctx } = __dao, L = H.dojo();
      const c = L.anchors.sparringCenter;
      H.time(10 * 60);
      H.settle(c, H.V(c.x + 46, c.y + 40, c.z + 74), H.V(c.x, c.y + 2, c.z + 14));
      return { origin: L.origin, gate: L.anchors.gateEntry, trail: L.trail.length, columns: ctx.voxel.debugStats().columns };
    },
    'c1-02-trail-and-gate': () => {
      const { ctx } = __dao, L = H.dojo();
      const g = L.anchors.gateEntry, at = L.trail[L.trail.length - 9], back = L.trail[L.trail.length - 17];
      H.time(10 * 60);
      H.stand(H.V(at.x + 0.5, at.y, at.z + 0.5), H.V(g.x + 0.5, g.y + 2, g.z - 4));
      H.settle(at, H.V(back.x + 3.5, back.y + 4.2, back.z + 0.5), H.V(g.x + 0.5, g.y + 4.5, g.z - 3));
      return { player: [at.x, at.y, at.z], gate: [g.x, g.y, g.z], grounded: ctx.player.state.onGround };
    },
    'c1-03-courtyard-and-hall': () => {
      const { ctx } = __dao, L = H.dojo();
      const c = L.anchors.sparringCenter, g = L.anchors.gateEntry, m = L.anchors.masterSpot;
      H.time(10 * 60);
      H.stand(H.V(c.x + 0.5, c.y, c.z + 0.5), H.V(m.x + 0.5, m.y + 1.5, m.z + 0.5));
      H.settle(c, H.V(c.x + 9.5, c.y + 8.5, (c.z + g.z) / 2 + 6), H.V(c.x - 1, c.y + 2.5, c.z - 8));
      return { ring: [c.x, c.y, c.z], master: [m.x, m.y, m.z], grounded: ctx.player.state.onGround };
    },
    'c1-04-form-qi-shockwave-slam': () => {
      const A = H.formCast(0, 3.2, '');
      let peak = A.at.y;
      H.until(() => { peak = Math.max(peak, H.me.y); return peak > A.at.y + 0.8 && H.me.y <= A.at.y + 0.08; }, 3);
      H.run(0.3);
      H.armCam(A, 5.5, 4.5, 4.2, 0.6);
      return H.formTold(A, 0);
    },
    'c1-05-form-crescent-sword-wave': () => {
      // Over the shoulder, as it is played: the crescent on its way to the post.
      const A = H.formCast(1, 7.5, 'jian:wood_bronze');
      H.play();
      H.run(0.14);
      return H.formTold(A, 1);
    },
    'c1-06-form-thunder-palm': () => {
      const A = H.formCast(2, 2.2, '', (A) => { A.second = H.post(A.post.position.clone().addScaledVector(A.right, 2.4).addScaledVector(A.fwd, 1.6)); });
      H.run(0.09);
      H.armCam(A, 3.6, 2.6, 2.4, 1.1);
      return { ...H.formTold(A, 2), chained: A.second.log.length };
    },
  },
};

/**
 * Gate C, part two: the school's people, the stele, the workbench, the dummies, the Counter
 * Clash and the feint. Seven sanity pictures; a scene that is a strip plays `Z.frames[i]()`.
 * (A readout's pop is a CSS animation on wall time: `H.holdReadout` holds it steady for the shot.)
 */
const C2 = () => {
  const { ctx } = __dao, H = window.H;
  const sc = () => ctx.village.debug.school, world = () => sc().bench.realm.world;
  /** First free spot `dist` from an anchor (feet and head clear, a floor under it). */
  H.beside = (a, dist, order = [[0, 1], [1, 0], [-1, 0], [0, -1]]) => {
    for (const [dx, dz] of order) {
      const x = a.x + dx * dist, z = a.z + dz * dist;
      for (const y of [a.y, a.y - 1, a.y + 1]) if (!ctx.world.isSolid(x, y, z) && !ctx.world.isSolid(x, y + 1, z) && ctx.world.isSolid(x, y - 1, z)) return H.V(x + 0.5, y, z + 0.5);
    }
    return H.V(a.x + 0.5, a.y, a.z + dist + 0.5);
  };
  /** A disciple: joined, `days` of bouts won on the books, every manual the rank opens read. */
  H.disciple = (rich) => {
    const w = world();
    w.joinSchool('cloud_crane');
    if (rich) for (const [kind, id] of [['master', 'shen'], ['senior', 'ru'], ['senior', 'kang'], ['senior', 'mei']]) w.schoolSpar('cloud_crane', { kind, id }, true, 3);
    return w.state.player.schools.cloud_crane;
  };
  /** Write `runes` into slot `tab` at the workbench, as the panel does. Returns the readout. */
  H.write = (tab, runes, keepOpen) => {
    const wb = ctx.village.workbench;
    sc().bench.setOpen(true);
    wb.dispatch({ type: 'tab', i: tab });
    wb.dispatch({ type: 'clear' });
    for (const rune of runes) wb.dispatch({ type: 'place', rune });
    const r = wb.view.readout, out = r ? { name: r.name, is: r.intent, answers: r.answers, refusal: wb.view.refusal } : { refusal: wb.view.refusal };
    if (!keepOpen) { wb.dispatch({ type: 'set' }); sc().bench.setOpen(false); }
    H.run(0.1);
    return out;
  };
  /** In front of the centre dummy, Force Lance (Thrust, Forward, Force) in slot C. */
  H.atDummy = () => {
    H.time(10 * 60);
    H.disciple(false);
    world().readManual('cloud_crane', 'crane_1');
    const lance = H.write(0, ['thrust', 'forward', 'force']);
    const d = H.dojo().anchors.dummySpots[1], dummy = sc().dummies[1];
    const at = H.V(d.x + 0.5, d.y, d.z + 4.5);
    const face = () => H.stand(at, H.V(dummy.position.x, dummy.position.y + 0.2, dummy.position.z));
    face();
    H.run(0.3);
    const clashes = [];
    ctx.events.on('counterClash', (e) => clashes.push({ intent: e.intent, m: e.multiplier, steps: e.steps, punished: e.punished }));
    return { d, dummy, at, face, lance, clashes };
  };
  H.readout = () => (document.querySelector('.dv-counter') || {}).textContent || '';
  /** The readout's pop runs on wall time; for a picture it is held a third of the way in, where it is steady. */
  H.holdReadout = () => {
    const e = document.querySelector('.dv-counter');
    if (e) { e.style.animationDelay = '-0.45s'; e.style.animationPlayState = 'paused'; }
  };
};

const GATE_C2 = {
  'c2-01-shen-disciples-and-the-plate': {
    setup: () => {
      const { ctx } = __dao, L = H.dojo(), a = L.anchors, c = a.sparringCenter, m = a.masterSpot;
      H.time(10 * 60);
      window.Z = {
        frames: [
          () => {
            // South of the ring, where the plate used to read the gorge.
            H.stand(H.V(c.x + 0.5, c.y + 0.5, c.z + 7.5), H.V(c.x + 0.5, c.y + 1.2, c.z));
            H.run(1.2);
            H.look(H.V(c.x + 0.5, c.y + 1.4, c.z));
            H.play();
            const place = ctx.village.hud.place, p = ctx.player.state.position;
            return { at: [H.r1(p.x), H.r1(p.y), H.r1(p.z)], place, fail: place === 'Cloud-Crane Mountain Dojo' ? undefined : `the plate reads "${place}"` };
          },
          () => {
            // The Technique Hall, from its open east side: Master Shen on the dais, the disciples about him.
            const shen = ctx.village.debug.school.master.fighter;
            H.stand(H.V(m.x + 6.5, m.y - 1, m.z + 0.5), H.V(m.x + 0.5, m.y + 1.2, m.z + 0.5));
            H.run(0.8);
            H.look(H.V(m.x + 0.5, m.y + 1.2, m.z + 0.5));
            H.cam(H.V(m.x + 12.5, m.y + 1.9, m.z + 0.5), H.V(m.x + 0.5, m.y + 0.9, m.z + 0.5));
            const members = ctx.village.debug.school.disciples.members;
            const place = ctx.village.hud.place;
            return { master: shen.label, masterAt: [H.r1(shen.position.x), H.r1(shen.position.y), H.r1(shen.position.z)], disciples: members.map((x) => x.def.name), fail: place === 'Cloud-Crane Mountain Dojo' ? undefined : `in the hall the plate reads "${place}"` };
          },
        ],
      };
      return {};
    },
    strip: { frames: 2, each: 'Z.frames[i]()', label: 'the plate in the court · Master Shen on the dais' },
  },
  'c2-02-town-branch-senior-disciple': {
    setup: () => {
      const { ctx } = __dao, mei = ctx.village.debug.dojo;
      H.time(10 * 60);
      const at = H.dojoSpot(2.8), chest = () => H.V(mei.feet.x, mei.feet.y + 1.2, mei.feet.z);
      H.stand(at, chest());
      H.run(0.5);
      H.look(chest());
      window.Z = {
        frames: [
          () => {
            const to = H.V(mei.feet.x - at.x, 0, mei.feet.z - at.z).normalize(), right = H.V(-to.z, 0, to.x);
            H.cam(at.clone().addScaledVector(to, -1.6).addScaledVector(right, 1.7).add(H.V(0, 2.0, 0)), chest().addScaledVector(to, -0.8));
            return { label: mei.label, prompt: mei.inReach() ? mei.prompt().text : null };
          },
          () => {
            mei.open();
            H.run(0.2);
            H.play();
            return { open: mei.panelOpen, fail: mei.panelOpen ? undefined : 'her board did not open' };
          },
        ],
      };
      return {};
    },
    strip: { frames: 2, each: 'Z.frames[i]()', label: 'Senior Disciple Mei in Emerald Hollow\'s dojo yard · her board' },
  },
  'c2-03-technique-stele-manuals': () => {
    const { ctx } = __dao, L = H.dojo(), s = L.anchors.steleSpot, sc = ctx.village.debug.school;
    H.time(10 * 60);
    const m = H.disciple(true);
    const at = H.beside(s, 2);
    H.stand(at, H.V(s.x + 0.5, s.y + 1.2, s.z + 0.5));
    H.run(0.5);
    H.look(H.V(s.x + 0.5, s.y + 1.2, s.z + 0.5));
    sc.openStele();
    H.run(0.2);
    H.play();
    return { rank: m.rank, standing: m.standing, open: sc.board.isOpen, at: [at.x, at.y, at.z] };
  },
  'c2-04-rune-workbench': {
    setup: () => {
      const { ctx } = __dao, L = H.dojo(), b = L.anchors.workbenchSpot, sc = ctx.village.debug.school;
      H.time(10 * 60);
      H.disciple(true);
      for (const id of ['crane_1', 'crane_2']) sc.bench.realm.world.readManual('cloud_crane', id);
      const at = H.V(b.x + 0.5, b.y, b.z + 0.5);
      const bench = sc.bench.slots.reduce((v, p) => v.add(p), H.V(0, 0, 0)).multiplyScalar(1 / sc.bench.slots.length);
      H.stand(at, bench);
      H.run(0.5);
      H.look(bench);
      window.Z = {
        frames: [
          () => {
            const r = H.write(0, ['bolt', 'split', 'wind', 'speed'], true);
            H.play();
            return { ...r, sockets: sc.bench.slots.length, draws: sc.bench.drawCalls };
          },
          () => {
            // The bench itself while the panel is open (the panel left out of the picture): the
            // slots of the four socketed runes lit in their families' colours.
            for (const e of document.querySelectorAll('.dv-wb')) e.style.visibility = 'hidden';
            const to = H.V(at.x - bench.x, 0, at.z - bench.z).normalize();
            H.cam(H.V(bench.x + to.x * 1.9 - to.z * 1.1, bench.y + 1.5, bench.z + to.z * 1.9 + to.x * 1.1), H.V(bench.x, bench.y - 0.1, bench.z));
            return { lit: sc.bench.drawCalls };
          },
        ],
      };
      return {};
    },
    strip: { frames: 2, each: 'Z.frames[i]()', label: 'the panel · the bench\'s rune slots, lit while it is open', wait: 400 },
  },
  'c2-05-centre-dummy-shows-and-a-written-technique': {
    setup: () => {
      const { ctx } = __dao;
      const A = H.atDummy(), c = A.dummy;
      window.Z = {
        frames: [
          () => {
            c.cycle(); // Heavy Smash
            H.until(() => c.show.showing, 5);
            H.run(0.3);
            A.face();
            H.play();
            return { shows: c.intent, open: !!c.openArt(), slotC: ctx.game.skills.names[0], lance: A.lance };
          },
          () => {
            // Between two showings: the written technique on its way, seen from the side.
            H.until(() => !c.show.showing, 5);
            H.run(0.4);
            A.face();
            const cast = ctx.combat.castSkill(0);
            H.run(0.12);
            H.cam(H.V(A.d.x + 4.2, A.d.y + 2.3, A.d.z + 5.2), H.V(c.position.x, c.position.y + 0.1, c.position.z + 1.6));
            const shot = { cast, clashes: A.clashes.length };
            return shot;
          },
        ],
      };
      return {};
    },
    strip: { frames: 2, each: 'Z.frames[i]()', label: 'the dummy shows Heavy Smash · Force Lance, written at the workbench' },
  },
  'c2-06-counter-clash-chain': {
    setup: () => {
      const { ctx } = __dao;
      const A = H.atDummy(), c = A.dummy;
      c.cycle(); // Heavy Smash, which Thrust answers
      H.holdReadout();
      /** Answer every showing until the chain stands at `mult`. */
      const chainTo = (mult) => {
        for (let i = 0; i < 8 && !A.clashes.some((e) => e.m >= mult); i++) {
          H.until(() => c.show.showing && !!c.openArt(), 6);
          H.run(0.3);
          A.face();
          const n = A.clashes.length;
          ctx.combat.castSkill(0);
          H.until(() => A.clashes.length > n, 1.5);
          if (!A.clashes.some((e) => e.m >= mult)) H.until(() => !c.show.showing, 4);
        }
        A.face();
        H.play();
        const last = A.clashes[A.clashes.length - 1];
        return { multiplier: last && last.m, clashes: A.clashes.length, dummy: c.clashes, plate: c.tally.text(), readout: H.readout(), fail: last && last.m === mult ? undefined : `the chain stands at ${last && last.m}, not ${mult}` };
      };
      window.Z = { frames: [() => chainTo(1.75), () => chainTo(2.5)] };
      return { lance: A.lance };
    },
    strip: { frames: 2, each: 'Z.frames[i]()', label: 'Counter Clash: the second in a row, and the cap', wait: 300 },
  },
  'c2-07-master-shen-feints': {
    setup: () => {
      const { ctx } = __dao, L = H.dojo(), c = L.anchors.sparringCenter, sc = ctx.village.debug.school;
      H.time(10 * 60);
      H.disciple(false);
      for (const id of ['crane_1']) sc.bench.realm.world.readManual('cloud_crane', id);
      const lance = H.write(0, ['thrust', 'forward', 'force']), crescent = H.write(1, ['slash', 'forward']);
      H.stand(H.V(c.x + 0.5, c.y, c.z + 3.5), H.V(c.x + 0.5, c.y + 1, c.z - 3));
      const f = sc.master.fighter, st = ctx.player.state, log = [];
      ctx.events.on('counterClash', (e) => log.push({ intent: e.intent, m: e.multiplier, steps: e.steps, punished: e.punished }));
      sc.master.startSpar();
      H.until(() => f.fighting, 20);
      const cd = (i) => ctx.game.skills.cooldown[i] <= 0;
      /** One thirtieth of the bout, facing him, the bout kept alive; `act(art)` may throw something. */
      const beat = (act) => {
        const p = f.position;
        H.stand(st.position.clone(), H.V(p.x, p.y + 0.2, p.z));
        st.strain = Math.min(st.strain, 40);
        f.strain = Math.min(f.strain, 100);
        const art = f.openArt();
        if (art && st.stagger <= 0) act(art);
        H.run(1 / 30);
        return art;
      };
      const told = (extra) => ({ feints: f.feints, log: log.slice(-3), readout: H.readout(), ...extra });
      H.holdReadout();
      /** Over the player's right shoulder, closer to him than the game's own lens. */
      const view = () => {
        const p = st.position, q = f.position;
        const to = H.V(q.x - p.x, 0, q.z - p.z).normalize(), right = H.V(-to.z, 0, to.x);
        H.cam(p.clone().addScaledVector(to, -1.1).addScaledVector(right, 1.4).add(H.V(0, 1.9, 0)), H.V(q.x, q.y + 0.5, q.z).addScaledVector(to, -0.6));
      };
      window.Z = {
        frames: [
          () => {
            // The habit: the lance into every art it answers, until he reads it. Then hold, and watch the swap.
            let seen = false;
            for (let i = 0; i < 3600 && f.sparring && !seen; i++) {
              const art = beat((a) => { if (!a.reads && a.intent !== 'qi_projectile' && cd(0)) ctx.combat.castSkill(0); });
              seen = !!(art && art.reads && art.chained);
            }
            H.run(0.08);
            view();
            const art = f.openArt();
            return told({ swapped: seen, art: art && { intent: art.intent, chained: !!art.chained }, fail: seen ? undefined : 'he never feinted' });
          },
          () => {
            // The habitual lance into the art behind the bait: read.
            let read = false;
            for (let i = 0; i < 1800 && f.sparring && !read; i++) {
              beat((a) => { if (a.reads && cd(0)) ctx.combat.castSkill(0); });
              read = log.some((e) => e.punished);
            }
            view();
            return told({ read, fail: read ? undefined : 'the lance was never read' });
          },
          () => {
            // The next bait answered with the other technique, after the swap: a chained counter.
            let chained = false;
            for (let i = 0; i < 3600 && f.sparring && !chained; i++) {
              beat((a) => { if (a.chained && a.intent === 'qi_projectile' && cd(1)) ctx.combat.castSkill(1); });
              chained = log.some((e) => !e.punished && e.steps >= 2 && e.intent === 'qi_projectile');
            }
            view();
            return told({ chained, fail: chained ? undefined : 'no chained counter' });
          },
        ],
      };
      return { lance, crescent };
    },
    strip: { frames: 3, each: 'Z.frames[i]()', label: 'the glyph changes at the swap · READ · the chained counter', wait: 300 },
  },
};
GATES.c2 = GATE_C2;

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
    const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: (typeof scene === 'object' && scene.dsf) || 2 });
    page.setDefaultTimeout(1800000);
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
      if (GATE === 'c2') await page.evaluate(`(${C2.toString()})()`);
      let info;
      if (typeof scene === 'object' && scene.grid) {
        await page.evaluate(`(${GATE_B.toString()})()`);
        info = await run(scene.grid.setup);
        const cells = [], rows = [], fails = info.fail ? [info.fail] : [];
        for (let i = 0; i < (info.cells ?? 0); i++) {
          const out = await run(`((i) => (${scene.grid.each}))(${i})`);
          for (const c of Array.isArray(out) ? out : [out]) {
            if (CELLS) for (const k of ['a', 'b', 'img']) if (c[k]) fs.writeFileSync(path.join(CELLS, `${name.slice(0, 3)}-${String(cells.length).padStart(2, '0')}-${{ a: 'off', b: 'on', img: 'map' }[k]}.jpg`), Buffer.from(c[k].split(',')[1], 'base64'));
            cells.push(c);
            if (c.m) rows.push(c.m);
            if (c.fail) fails.push(c.fail);
          }
        }
        await gridSheet(browser, cells, file, scene.grid);
        info = { ...info, captions: CELLS ? cells.map((c) => c.cap) : undefined, rows: rows.length ? rows : undefined, fail: fails.length ? fails.join(' | ') : undefined };
        if (rows.length) {
          // The numbers behind the sheet, kept beside it.
          const at = path.join(OUT, 'checks.json'), all = fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : {};
          all[name] = { ...info, cells: undefined, captions: undefined, rows };
          fs.writeFileSync(at, JSON.stringify(all, null, 2) + '\n');
        }
      } else if (typeof scene === 'object' && scene.strip) {
        info = await run(scene.setup);
        const shots = [];
        for (let i = 0; i < (scene.strip.frames ?? 6) && !(info && info.fail); i++) {
          const step = await run(`((i) => (${scene.strip.each}))(${i})`);
          if (step && typeof step === 'object') info = { ...info, ...step };
          await page.evaluate(() => { __dao.render(); });
          await page.waitForTimeout(scene.strip.wait ?? 120);
          shots.push(await page.screenshot({ type: 'jpeg', quality: 88, timeout: 300000 }));
        }
        if (scene.check) info = { ...info, ...(await run(scene.check)) };
        if (shots.length) await sheet(browser, shots, file, scene.strip.label);
      } else {
        info = await run(typeof scene === 'object' ? scene.setup : scene);
        await page.evaluate(() => { __dao.render(); });
        await page.waitForTimeout((typeof scene === 'object' && scene.wait) || 350);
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
