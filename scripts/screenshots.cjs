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
    ctx.village.debug.skipTo(10 * 60);
    __dao.advance(0.05);
    ctx.voxel.finishDayNightTransition?.();
    ctx.player.teleport(L.spawn, L.spawnYaw, 0);
    const target = new THREE.Vector3(126, 10, 120);
    ctx.voxel.debugCamera?.(L.overviewEye.clone().lerp(target, 0.18), target);
    __dao.advance(0.6);
    return { night: ctx.game.isNight, stats: ctx.voxel.debugStats?.() };
  },
  '2-night-lantern-overview': () => {
    const { ctx, THREE } = __dao;
    const L = ctx.voxel.landmarks;
    ctx.village.debug.skipTo(21 * 60 + 30);
    __dao.advance(0.05);
    ctx.voxel.finishDayNightTransition?.();
    const target = new THREE.Vector3(126, 10, 120);
    ctx.voxel.debugCamera?.(L.overviewEye.clone().lerp(target, 0.18), target);
    __dao.advance(0.6);
    return { night: ctx.game.isNight, stats: ctx.voxel.debugStats?.() };
  },
  '3-flying-sword-rooftops': () => {
    const { ctx, THREE } = __dao;
    ctx.village.debug.skipTo(10 * 60);
    __dao.advance(0.05);
    ctx.voxel.finishDayNightTransition?.();
    // Sweep in over the plaza from the south-west in a gentle left-hand curve (so the ribbon trail
    // bends), filmed from a three-quarter chase camera that shows the blade in profile.
    const from = new THREE.Vector3(94, 26, 156);
    let yaw = Math.atan2(-(134 - from.x), -(128 - from.z));
    ctx.combat.selectSlot(2); // flying-sword slot: empty hands while riding
    ctx.player.teleport(from, yaw, -0.04);
    ctx.player.toggleFlyingSword(true);
    ctx.input.press('KeyW');
    ctx.input.press('ShiftLeft');
    __dao.advance(0.45);
    // Bank hard right so the ribbon trail bends and the flat of the blade tips toward the camera.
    for (let i = 0; i < 6; i++) {
      yaw -= 0.17;
      ctx.player.setLook(yaw, -0.04);
      __dao.advance(0.1);
    }
    const s = ctx.player.state;
    const fwd = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
    const right = new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const p = s.position.clone();
    // Side-on chase camera; the rider sits in the right third, clear of the centre HUD.
    const eye = p.clone().addScaledVector(right, 5.0).addScaledVector(fwd, -2.5).addScaledVector(up, 2.8);
    const target = p.clone().addScaledVector(fwd, -3.0).addScaledVector(up, 0.2);
    ctx.voxel.debugCamera?.(eye, target);
    __dao.render();
    return { mode: s.mode, flying: s.flying, boosting: s.flyBoosting, speed: s.velocity.length(), pos: p.toArray().map(Math.round) };
  },
  '4-grapple-and-rocket-crater': () => {
    const { ctx, THREE } = __dao;
    ctx.input.releaseAll();
    ctx.voxel.debugCamera?.(null);
    ctx.player.toggleFlyingSword(false);
    const world = ctx.world;
    const pav = ctx.voxel.prefabs.prefabs.find((p) => /jade cloud/i.test(p.name));
    const inPav = (h) => h && h.x >= pav.min.x - 1 && h.x <= pav.max.x + 1 && h.z >= pav.min.z - 1 && h.z <= pav.max.z + 1;
    // Three overlapping blasts climbing the south-east corner: wall, upper wall, then the eave, so the
    // crater bites a chunk out of the roof silhouette.
    const t1 = new THREE.Vector3(pav.max.x - 5, pav.min.y + 4, pav.max.z);
    const t2 = new THREE.Vector3(pav.max.x - 4, pav.min.y + 7.5, pav.max.z);
    const t3 = new THREE.Vector3(pav.max.x - 5, pav.min.y + 11, pav.max.z - 1);
    // No posts, walls or trees standing within r of (x, z) above ground level.
    const clearAround = (x, z, r) => {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) for (let y = 9; y <= 16; y++)
        if (world.isSolid(Math.floor(x + dx), y, Math.floor(z + dz))) return false;
      return true;
    };
    // Stand on open plaza south-east of the pavilion, clear of the arch, lantern posts and the dojo wall.
    let stand = null, best = 1e9;
    for (let x = 138; x <= 148; x++) for (let z = 117; z <= 128; z++) {
      if (world.surfaceY(x, z) !== 9 || !clearAround(x, z, 4) || !clearAround(x + 2, z + 4, 4)) continue;
      const e = new THREE.Vector3(x + 0.5, 10.55, z + 0.5);
      const ok = [t1, t2, t3].every((t) => inPav(world.raycast(e.x, e.y, e.z, t.x - e.x, t.y - e.y, t.z - e.z, 60)));
      const score = Math.hypot(x - 146, z - 125);
      if (ok && score < best) { best = score; stand = new THREE.Vector3(x + 0.5, 9, z + 0.5); }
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
    __dao.advance(0.7);
    look(t3);
    ctx.combat.primaryFire();
    __dao.advance(0.95); // last blast landed ~0.6 s ago: flash and dust thinning, debris still tumbling
    const integrity = ctx.voxel.prefabs.integrity(pav.id);
    // Swap to the grapple slot and latch the upper roof above the crater.
    ctx.combat.selectSlot(1);
    look(new THREE.Vector3(pav.max.x - 13, pav.min.y + 8.5, pav.max.z));
    ctx.combat.primaryFire();
    __dao.advance(0.14);
    const s = ctx.player.state;
    return { stand: stand.toArray(), integrity, grapple: s.grappleActive, mode: s.mode, anchor: s.grappleAnchor.toArray().map(Math.round), hp: s.hp };
  },
  '5-hammer-repair-ghost-voxels': () => {
    const { ctx, THREE } = __dao;
    ctx.player.releaseGrapple();
    const pav = ctx.voxel.prefabs.prefabs.find((p) => /jade cloud/i.test(p.name));
    const crater = new THREE.Vector3(pav.max.x - 4.5, pav.min.y + 7.5, pav.max.z);
    const stand = new THREE.Vector3(pav.max.x - 2.5, 0, pav.max.z + 9);
    stand.y = ctx.world.surfaceY(stand.x, stand.z);
    ctx.player.teleport(stand, 0, 0);
    ctx.player.heal(999);
    ctx.combat.selectSlot(4);
    const d = crater.clone().sub(ctx.player.state.eyePosition()).normalize();
    ctx.player.setLook(Math.atan2(-d.x, -d.z), Math.asin(d.y));
    __dao.advance(2.5); // debris settles, ghost voxels refresh
    const before = ctx.voxel.prefabs.integrity(pav.id);
    const ghostsBefore = ctx.voxel.debugStats?.().ghosts;
    ctx.combat.primaryFire();
    __dao.advance(0.1);
    return {
      stand: stand.toArray(), before, after: ctx.voxel.prefabs.integrity(pav.id), hp: ctx.player.state.hp,
      hammerInRange: ctx.game.crosshair.hammerInRange, banner: ctx.game.nearestDamagedPrefab,
      ghostsBefore, ghosts: ctx.voxel.debugStats?.().ghosts,
    };
  },
  '6-fire-master-shield-tuner': () => {
    const { ctx, THREE } = __dao;
    ctx.combat.resetTown();
    const L = ctx.voxel.landmarks;
    ctx.player.teleport(L.spawn, L.spawnYaw, 0);
    __dao.advance(2.6); // let the reset toast fade while out of the masters' range
    const fire = ctx.combat.masters.find((m) => m.kind === 'fire');
    const orb = ctx.combat.masters.find((m) => m.kind === 'orb');
    const stand = new THREE.Vector3(L.fireMasterSpot.x - 8, L.fireMasterSpot.y, L.fireMasterSpot.z + 4);
    stand.y = ctx.world.surfaceY(stand.x, stand.z);
    ctx.player.teleport(stand, 0, 0);
    ctx.combat.selectSlot(0);
    const d = fire.position.clone().sub(ctx.player.state.eyePosition()).normalize();
    // Aim left of the master so it sits right of the crosshair, between the avatar and the tuner drawer.
    ctx.player.setLook(Math.atan2(-d.x, -d.z) + 0.24, Math.asin(d.y) + 0.02);
    orb.takeDamage?.(1e6); // pop the orb target so it does not drift through the shot
    fire.forceAttack();
    __dao.advance(0.79); // 0.7 s telegraph, fireball a couple of units out
    ctx.combat.setShield(true);
    __dao.advance(0.05);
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
