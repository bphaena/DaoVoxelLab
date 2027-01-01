/**
 * Milestone M1 (combat core, gear, durability, market, saves): staged screenshots, one gate at a time.
 *
 *   npm run dev                                  # in one terminal
 *   node scripts/m1-shots.cjs --gate a           # Gate A scenes -> docs/screenshots/m1/a*.jpg
 *   node scripts/m1-shots.cjs --gate a a05,a11   # only some
 *   node scripts/m1-shots.cjs --url http://localhost:5181/?shot=1 --gate b
 *
 * Every scene runs in a fresh page, paused and stepped through window.__dao, and returns a small
 * diagnostics object that is printed beside the file name. A scene that returns `fail` (a string)
 * counts as an error, as does anything the page logs to console.error.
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
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'm1');

/** Installed after the shared helpers: what the M1 scenes add. */
const M1 = () => {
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
   * post `dist` ahead at chest height. Every melee scene is staged here, in daylight, in the clear.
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
  H.hand = () => ctx.game.handWeapon;
  return true;
};

/** One combo hit of a class against the Spirit Orb, frozen a few frames into the swing. */
const swing = (key, hitNo, dist) => `(() => {
  const { ctx } = __dao;
  H.time(9 * 60);
  const A = H.arena(${dist}, ${JSON.stringify(key)});
  H.run(1.2);
  for (let i = 0; i < ${hitNo}; i++) { A.face(); ctx.combat.primaryFire(); H.run(i === ${hitNo} - 1 ? 0.09 : 0.7); }
  return { hand: H.hand(), hits: A.post.log, fail: A.post.log.length < ${hitNo} ? 'a swing missed the post' : undefined };
})()`;

const GATES = {
  a: {
    // ---------------------------------------------------------------- defense loop
    'a01-shield-absorbs-into-strain': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const c = ctx.voxel.landmarks.dojoCenter;
      H.stand(H.V(c.x, c.y, c.z), H.V(c.x, c.y + 1.4, c.z - 6));
      ctx.combat.setShield(true); H.run(0.8);
      const from = H.V(c.x, c.y + 1.2, c.z - 2);
      const res = [];
      for (let i = 0; i < 2; i++) { res.push(ctx.combat.strikePlayer(18, from)); H.run(0.25); }
      return { res, strain: Math.round(s.strain), hp: Math.round(s.hp), fail: res.every((r) => r === 'block') && s.strain > 40 && s.hp === s.maxHp ? undefined : 'the shield did not absorb into Strain' };
    })()`,
    'a02-guard-break': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const c = ctx.voxel.landmarks.dojoCenter;
      H.stand(H.V(c.x, c.y, c.z), H.V(c.x, c.y + 1.4, c.z - 6));
      ctx.combat.setShield(true); H.run(0.8);
      const from = H.V(c.x, c.y + 1.2, c.z - 2);
      let n = 0;
      while (s.stagger <= 0 && n < 8) { ctx.combat.strikePlayer(18, from); n++; for (let i = 0; i < 6; i++) __dao.step(1 / 60); }
      for (let i = 0; i < 6; i++) __dao.step(1 / 60);
      return { blows: n, strain: Math.round(s.strain), stagger: H.r1(s.stagger), shield: s.shieldActive, fail: s.stagger > 0 && !s.shieldActive ? undefined : 'no Guard Break' };
    })()`,
    'a03-perfect-parry': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const c = ctx.voxel.landmarks.dojoCenter;
      H.stand(H.V(c.x, c.y, c.z), H.V(c.x, c.y + 1.4, c.z - 6));
      H.run(0.8);
      ctx.combat.setShield(true); __dao.step(1 / 60); __dao.step(1 / 60);
      const r = ctx.combat.strikePlayer(18, H.V(c.x, c.y + 1.2, c.z - 2));
      for (let i = 0; i < 5; i++) __dao.step(1 / 60);
      return { r, strain: Math.round(s.strain), hp: Math.round(s.hp), fail: r === 'parry' ? undefined : 'not a parry' };
    })()`,
    'a04-heavy-goes-through-the-shield': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const c = ctx.voxel.landmarks.dojoCenter;
      H.stand(H.V(c.x, c.y, c.z), H.V(c.x, c.y + 1.4, c.z - 6));
      ctx.combat.setShield(true); H.run(0.8);
      const hp0 = s.hp;
      const r = ctx.combat.strikePlayer(30, H.V(c.x, c.y + 1.2, c.z - 2), { unblockable: true });
      for (let i = 0; i < 4; i++) __dao.step(1 / 60);
      return { r, lost: Math.round(hp0 - s.hp), strain: Math.round(s.strain), fail: r === 'hit' && s.hp < hp0 ? undefined : 'a heavy was blocked' };
    })()`,
    // ---------------------------------------------------------------- the seven ways to hit
    'a05-fists-third-hit-kick': swing(null, 3, 1.9),
    'a06-jian-finisher': swing('jian:wood_bronze', 3, 2.6),
    'a07-twin-daggers': swing('twin_daggers:iron', 4, 2.0),
    'a08-dao-wide-cut': swing('dao:spirit_steel', 2, 2.6),
    'a09-zhanmadao': swing('greatsword:jade_gold', 2, 3.0),
    'a10-spear-reach': swing('spear:iron', 2, 4.6),
    'a11-staff': swing('staff:wood_bronze', 3, 3.2),
    // ---------------------------------------------------------------- kick, Heavy, Dash art
    'a12-kick': `(() => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const A = H.arena(2.0, 'jian:wood_bronze'); const post = A.post;
      H.run(1); A.face();
      const ok = ctx.combat.kick(); H.run(0.2);
      const pose = ctx.player.state.strikePose;
      return { ok, pose, hits: post.log, fail: ok && post.log.length === 1 && post.log[0][1] === 'heavy' ? undefined : 'the kick did not land heavy' };
    })()`,
    'a13-heavy-overhead-cleave': `(() => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const A = H.arena(3.0, 'greatsword:iron'); const post = A.post;
      H.run(1); A.face();
      const qi = ctx.player.state.qi;
      const ok = ctx.combat.heavy(); H.run(0.5);
      return { ok, qi: Math.round(qi - ctx.player.state.qi), hits: post.log, fail: ok && post.log.length >= 1 ? undefined : 'the Heavy missed' };
    })()`,
    'a14-heavy-ground-pound': `(() => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const A = H.arena(2.2, 'staff:wood_bronze'); const at = A.at;
      const posts = [A.post, H.post(H.V(at.x, at.y + 1, at.z).addScaledVector(A.right, 2)), H.post(H.V(at.x, at.y + 1, at.z).addScaledVector(A.right, -2)), H.post(H.V(at.x, at.y + 1, at.z).addScaledVector(A.fwd, -2.2))];
      H.run(1); A.face();
      const ok = ctx.combat.heavy(); H.run(0.42);
      const n = posts.filter((p) => p.log.length).length;
      return { ok, struck: n, fail: ok && n === 4 ? undefined : 'the ring did not strike all round' };
    })()`,
    'a15-dash-art-soft-aim': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const A = H.arena(7, 'spear:iron'); const at = A.at, fwd = A.fwd, post = A.post;
      post.position.addScaledVector(A.right, 1.6);
      H.run(1);
      H.stand(at, H.V(at.x, at.y + 1.4, at.z).addScaledVector(fwd, 7));
      ctx.game.activeSlot = 0;
      const yaw0 = s.yaw;
      ctx.input.press('KeyW'); ctx.input.press('ShiftLeft'); __dao.step(1 / 60); ctx.input.release('ShiftLeft'); __dao.step(1 / 60);
      ctx.combat.primaryFire();
      let turned = 0;
      for (let i = 0; i < 15; i++) { __dao.step(1 / 60); turned = Math.max(turned, Math.abs(s.yaw - yaw0)); }
      ctx.input.releaseAll();
      const shot = { hits: post.log.slice(), camTurnedDeg: H.r1(turned * 57.3) };
      return { ...shot, fail: post.log.length ? undefined : 'the Lunge missed the off-line post' };
    })()`,
    // ---------------------------------------------------------------- lock-on
    'a16-lock-on-reticle': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const A = H.arena(6, 'jian:iron', { hp: 260, strain: 55 }); const at = A.at, post = A.post;
      post.position.addScaledVector(A.right, -2.5);
      H.stand(at, post.position, 0.3);
      const ok = ctx.combat.lockOn();
      H.run(0.9);
      const e = ctx.camera.position, p = post.position;
      const want = Math.atan2(-(p.x - e.x), -(p.z - e.z));
      const off = Math.abs(Math.atan2(Math.sin(s.yaw - want), Math.cos(s.yaw - want))) * 57.3;
      return { ok, target: ctx.game.lockTarget && ctx.game.lockTarget.label, offDeg: H.r1(off), fail: ok && ctx.game.lockTarget === post && off < 2 ? undefined : 'the lock did not settle on the post' };
    })()`,
    'a17-lock-on-strafe': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const A = H.arena(4, 'dao:iron', { hp: 300, strain: 20 }); const at = A.at, post = A.post;
      ctx.combat.lockOn(); H.run(0.3);
      ctx.input.press('KeyD'); H.run(0.7);
      const moved = H.r1(Math.hypot(s.position.x - at.x, s.position.z - at.z));
      const d = H.r1(Math.hypot(s.position.x - post.position.x, s.position.z - post.position.z));
      ctx.combat.primaryFire(); H.run(0.08);
      ctx.input.releaseAll();
      return { moved, dist: d, locked: !!ctx.game.lockTarget, hits: post.log, fail: ctx.game.lockTarget === post && moved > 3 && Math.abs(d - 4) < 0.6 && post.log.length ? undefined : 'strafing did not circle the target' };
    })()`,
    // ---------------------------------------------------------------- launchers
    'a18-launcher-tier-3': `(() => {
      const { ctx } = __dao; const s = ctx.player.state;
      H.time(9 * 60);
      const c = ctx.voxel.landmarks.dojoCenter;
      H.stand(H.V(c.x, c.y, c.z), H.V(c.x + 30, c.y + 14, c.z));
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t3' });
      ctx.combat.selectSlot(3); H.run(0.8);
      const qi = s.qi;
      ctx.combat.primaryFire();
      const spent = qi - s.qi;
      H.run(0.1);
      return { launcher: ctx.game.handLauncher, qi: Math.round(spent), cd: H.r1(ctx.game.slotCooldown[3]), fail: ctx.game.handLauncher === 'Dragon-Maw Siege Launcher' && spent >= 29 ? undefined : 'the siege launcher did not fire' };
    })()`,
  },
  b: {},
  c: {},
};

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const scenes = GATES[GATE];
  if (!scenes) throw new Error(`unknown gate ${GATE}`);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  let errors = 0;
  for (const [name, scene] of Object.entries(scenes)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(600000);
    page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('[console.error]', m.text()); } });
    page.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.message); });
    try {
      await page.goto(URL, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
      await page.waitForTimeout(1200);
      await page.evaluate(() => { window.__dao.paused = true; });
      await page.evaluate(`(${HELPERS.toString()})()`);
      await page.evaluate(`(${M1.toString()})()`);
      const info = await page.evaluate(typeof scene === 'string' ? scene : `(${scene.toString()})()`);
      await page.evaluate(() => { __dao.render(); });
      await page.waitForTimeout(350);
      const file = path.join(OUT, `${name}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 86, timeout: 300000 });
      if (info && info.fail) errors++;
      console.log(info && info.fail ? 'FAILED' : 'saved', path.relative(process.cwd(), file), JSON.stringify(info));
    } catch (e) {
      errors++;
      console.log('FAILED', name, String(e.message).split('\n')[0]);
    }
    await page.close();
  }
  console.log(errors ? `${errors} error(s)` : 'no page errors');
  await browser.close();
  if (errors) process.exit(2);
};

main().catch((e) => { console.error(e); process.exit(1); });
