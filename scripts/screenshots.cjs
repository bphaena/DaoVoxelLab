/**
 * Captures the six showcase screenshots into docs/screenshots/.
 *
 *   npm run dev                      # in one terminal
 *   node scripts/screenshots.cjs     # in another (needs Playwright + Chromium available)
 *
 * Scenes are staged through the window.__dao debug handle (see src/main.ts), with the
 * simulation paused and stepped deterministically, so no pointer lock or real input is needed.
 */
const { chromium } = require('playwright');
const path = require('path');

const URL = process.argv[2] || 'http://localhost:5173/?shot=1';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots');
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;

// Runs inside the page. Each scene returns a small diagnostics object.
const SCENES = {
  '1-golden-hour-overview': () => {
    const { ctx, THREE } = __dao;
    const L = ctx.voxel.landmarks;
    ctx.voxel.setNight(false);
    ctx.voxel.finishDayNightTransition?.();
    ctx.player.teleport(L.spawn, L.spawnYaw, 0);
    const target = new THREE.Vector3(62, 10, 56);
    ctx.voxel.debugCamera?.(L.overviewEye.clone().lerp(target, 0.18), target);
    __dao.advance(0.6);
    return { night: ctx.game.isNight, stats: ctx.voxel.debugStats?.() };
  },
  '2-night-lantern-overview': () => {
    const { ctx, THREE } = __dao;
    const L = ctx.voxel.landmarks;
    ctx.voxel.setNight(true);
    ctx.voxel.finishDayNightTransition?.();
    const target = new THREE.Vector3(62, 10, 56);
    ctx.voxel.debugCamera?.(L.overviewEye.clone().lerp(target, 0.18), target);
    __dao.advance(0.6);
    return { night: ctx.game.isNight, stats: ctx.voxel.debugStats?.() };
  },
  '3-flying-sword-rooftops': () => {
    const { ctx, THREE } = __dao;
    ctx.voxel.setNight(false);
    ctx.voxel.finishDayNightTransition?.();
    ctx.voxel.debugCamera?.(null);
    // High over the west side, gliding gently down toward the main pavilion with a slight bank.
    const from = new THREE.Vector3(14, 44, 104), to = new THREE.Vector3(64, 22, 34);
    const d = to.clone().sub(from).normalize();
    ctx.player.teleport(from, Math.atan2(-d.x, -d.z), Math.asin(d.y));
    ctx.player.toggleFlyingSword(true);
    ctx.input.press('KeyW');
    ctx.input.press('ShiftLeft');
    __dao.advance(0.75);
    ctx.input.press('KeyD');
    __dao.advance(0.35);
    const s = ctx.player.state;
    return { mode: s.mode, flying: s.flying, boosting: s.flyBoosting, speed: s.velocity.length(), pos: s.position.toArray().map(Math.round) };
  },
  '4-grapple-and-rocket-crater': () => {
    const { ctx, THREE } = __dao;
    ctx.input.releaseAll();
    ctx.player.toggleFlyingSword(false);
    const pav = ctx.voxel.prefabs.prefabs.find((p) => /jade cloud/i.test(p.name));
    const inPav = (h) => h && h.x >= pav.min.x - 1 && h.x <= pav.max.x + 1 && h.z >= pav.min.z - 1 && h.z <= pav.max.z + 1;
    const t1 = new THREE.Vector3(pav.max.x - 6, pav.min.y + 4.5, pav.max.z);
    const t2 = new THREE.Vector3(pav.max.x - 8.5, pav.min.y + 8, pav.max.z);
    // Stand south-east of the pavilion (clear of the plaza arch) with open ground behind for the camera.
    let stand = null;
    for (const [x, z] of [[86, 53], [84, 55], [88, 51], [82, 57], [90, 50], [80, 58]]) {
      const y = ctx.world.surfaceY(x, z);
      const e = new THREE.Vector3(x + 0.5, y + 1.55, z + 0.5);
      const d = t1.clone().sub(e);
      const back = ctx.world.raycast(e.x, e.y, e.z, -d.x, 0.2, -d.z, 8);
      if (y <= 10 && inPav(ctx.world.raycast(e.x, e.y, e.z, d.x, d.y, d.z, 60)) && !back) { stand = new THREE.Vector3(x + 0.5, y, z + 0.5); break; }
    }
    if (!stand) return { error: 'no clear stand position' };
    const look = (target) => {
      const d = target.clone().sub(ctx.player.state.eyePosition()).normalize();
      ctx.player.setLook(Math.atan2(-d.x, -d.z), Math.asin(d.y));
      __dao.advance(1 / 30);
    };
    ctx.player.teleport(stand, 0, 0);
    ctx.combat.selectSlot(3);
    look(t1);
    ctx.combat.primaryFire();
    __dao.advance(0.7);
    look(t2);
    ctx.combat.primaryFire();
    __dao.advance(0.62); // second blast has just landed: debris in the air, flash already fading
    const integrity = ctx.voxel.prefabs.integrity(pav.id);
    // Swap to the grapple slot and latch the upper roof, above-left of the crater.
    ctx.combat.selectSlot(1);
    look(new THREE.Vector3((pav.min.x + pav.max.x) / 2, pav.max.y - 6, (pav.min.z + pav.max.z) / 2 + 2));
    ctx.combat.primaryFire();
    __dao.advance(0.16);
    const s = ctx.player.state;
    return { stand: stand.toArray(), pavilion: pav.name, integrity, grapple: s.grappleActive, mode: s.mode, anchor: s.grappleAnchor.toArray().map(Math.round) };
  },
  '5-hammer-repair-ghost-voxels': () => {
    const { ctx, THREE } = __dao;
    ctx.player.releaseGrapple();
    const pav = ctx.voxel.prefabs.prefabs.find((p) => /jade cloud/i.test(p.name));
    const crater = new THREE.Vector3(pav.max.x - 7, pav.min.y + 6, pav.max.z);
    const stand = new THREE.Vector3(pav.max.x - 1.5, 0, pav.max.z + 7.5);
    stand.y = ctx.world.surfaceY(stand.x, stand.z);
    ctx.player.teleport(stand, 0, 0);
    ctx.combat.selectSlot(4);
    const d = crater.clone().sub(ctx.player.state.eyePosition()).normalize();
    ctx.player.setLook(Math.atan2(-d.x, -d.z), Math.asin(d.y));
    __dao.advance(1.6); // debris settles, ghost voxels refresh
    const before = ctx.voxel.prefabs.integrity(pav.id);
    const ghostsBefore = ctx.voxel.debugStats?.().ghosts;
    ctx.combat.primaryFire();
    __dao.advance(0.16);
    return {
      stand: stand.toArray(), before, after: ctx.voxel.prefabs.integrity(pav.id),
      hammerInRange: ctx.game.crosshair.hammerInRange, banner: ctx.game.nearestDamagedPrefab,
      ghostsBefore, ghosts: ctx.voxel.debugStats?.().ghosts,
    };
  },
  '6-fire-master-shield-tuner': () => {
    const { ctx, THREE } = __dao;
    ctx.combat.resetTown();
    const fire = ctx.combat.masters.find((m) => m.kind === 'fire');
    const orb = ctx.combat.masters.find((m) => m.kind === 'orb');
    const L = ctx.voxel.landmarks;
    const stand = new THREE.Vector3(L.fireMasterSpot.x - 11, L.fireMasterSpot.y, L.fireMasterSpot.z - 2);
    stand.y = ctx.world.surfaceY(stand.x, stand.z);
    ctx.player.teleport(stand, 0, 0);
    ctx.combat.selectSlot(0);
    const d = fire.position.clone().sub(ctx.player.state.eyePosition()).normalize();
    // Aim slightly left of the master so it sits between the avatar and the tuner drawer.
    ctx.player.setLook(Math.atan2(-d.x, -d.z) + 0.1, Math.asin(d.y) + 0.04);
    __dao.advance(2.4); // let the reset toast fade
    ctx.player.heal(999);
    orb.takeDamage?.(1e6); // pop the orb target so it does not drift through the shot
    fire.forceAttack();
    __dao.advance(0.83); // 0.7 s telegraph + fireball a few units out
    ctx.combat.setShield(true);
    __dao.advance(0.04);
    ctx.hud.setTunerOpen(true);
    __dao.advance(0.03);
    const s = ctx.player.state;
    return { shield: s.shieldActive, tuner: ctx.game.tunerOpen, hp: s.hp, fireHp: fire.hp, dist: fire.position.distanceTo(s.position) };
  },
};

(async () => {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(180000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__dao.paused = true; });
  for (const [name, scene] of Object.entries(SCENES)) {
    const info = await page.evaluate(`(${scene.toString()})()`);
    await page.waitForTimeout(900); // CSS transitions (HUD, tuner drawer) + a couple of real frames
    if (!ONLY || ONLY.some((o) => name.startsWith(o))) {
      const file = path.join(OUT, `${name}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 88, timeout: 180000 });
      console.log('saved', path.relative(process.cwd(), file), JSON.stringify(info));
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
