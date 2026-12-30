/**
 * Realm screenshots: the two towns, the Trade Road between them and the wilderness sites.
 *
 *   npm run dev                                              # in one terminal
 *   node scripts/realm-shots.cjs <url> [outDir] [r01,r07]    # all scenes, or only some
 *
 * e.g. node scripts/realm-shots.cjs http://localhost:5173 docs/screenshots/realm
 *
 * Every scene is a free camera posed from the generated manifest (`ctx.voxel.realm`), with the
 * simulation paused; night scenes skip the village clock to after dusk.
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
