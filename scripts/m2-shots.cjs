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
  a: {},
  b: {},
  c: {},
};

/** Six (or n) pictures on one sheet, numbered, three to a row. */
const sheet = async (browser, shots, file, label) => {
  const cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols);
  const w = 640, h = 360;
  const page = await browser.newPage({ viewport: { width: cols * w, height: rows * h }, deviceScaleFactor: 2 });
  const cells = shots.map((b, i) => `<div class="c"><img src="data:image/jpeg;base64,${b.toString('base64')}"><b>${i + 1}${i === 0 && label ? ` · ${label}` : ''}</b></div>`).join('');
  await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},${w}px)}.c{position:relative;width:${w}px;height:${h}px}img{width:${w}px;height:${h}px;display:block}b{position:absolute;left:8px;top:6px;font:600 15px system-ui;color:#fff;text-shadow:0 1px 3px #000,0 0 2px #000}</style>${cells}`);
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
