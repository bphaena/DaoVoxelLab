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
    return t;
  };
  /**
   * The open courtyard in front of Master Shen: where the player stands, the way they face, and a
   * post `dist` ahead at chest height. Melee scenes are staged here, in daylight, in the clear.
   */
  H.arena = (dist, key, o) => {
    const dojo = ctx.village.debug.dojo;
    const at = H.dojoSpot(8);
    const fwd = H.V(dojo.feet.x - at.x, 0, dojo.feet.z - at.z).normalize();
    const right = H.V(-fwd.z, 0, fwd.x);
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
    const A = H.arena(o.dist ?? 1.7, key, o.post);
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
    return H.form(0, [['dash', t]]);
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
        const A = H.arena(6, 'jian:wood_bronze'); H.play();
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
        const A = H.arena(6, 'jian:wood_bronze'); H.play();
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
      strip: { label: 'jian ribbon: it is where the blade was', each: `H.form(i, [['light', .3], ['', .5], ['light', .3], ['', .5], ['light', .3], ['', .5]])` },
    },
    'a25-trail-twin-daggers': {
      setup: `H.formSetup('twin_daggers:wood_bronze', { fx: true, side: 1.7, front: 1.3 })`,
      strip: { label: 'twin daggers: a ribbon on each hand', each: `H.form(i, [['light', .5], ['light', .5], ['light', .5], ['light', .5], ['light', .4], ['heavy', .46]])` },
    },
    'a26-trail-heavies': {
      setup: `H.formSetup('greatsword:wood_bronze', { fx: true, side: 2.6, front: 1.8, up: 1.7 })`,
      strip: { label: 'ribbons: zhanmadao arc, Overhead Cleave, then the spear and the staff', each: `H.trailTour(i)` },
    },
    'a23-dash-arts': {
      setup: `H.formSetup('', { side: 2.4, front: 1.4 })`,
      strip: { label: 'Dash arts: fists, jian, twin daggers, dao, spear, bo staff', each: `H.dashArts(i, [['', .45], ['jian:wood_bronze', .45], ['twin_daggers:wood_bronze', .45], ['dao:wood_bronze', .55], ['spear:wood_bronze', .45], ['staff:wood_bronze', .42]])` },
    },
  },
  b: {},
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
