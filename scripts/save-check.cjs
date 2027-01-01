/**
 * Milestone M1, Gate C: export a save through the Inventory's buttons, move the session on, import
 * the file again and require the saved session back. Then offer a file from another world and
 * require a refusal that changes nothing.
 *
 *   npm run dev
 *   node scripts/save-check.cjs [--url http://localhost:5173/?shot=1] [--out dir]
 *
 * The file goes through the browser's own download and file-chooser paths, as a player's would.
 * Exits 2 on any failed check or page error. Shots: docs/screenshots/m1/c23, c24.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { HELPERS } = require('./combat-shots.cjs');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const URL = opt('--url', 'http://localhost:5173/?shot=1');
const TMP = opt('--out', fs.mkdtempSync(path.join(os.tmpdir(), 'dao-save-')));
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'm1');

/** Everything a session is, as the save would write it; node voxels drawn from the sim first, as a load draws them. */
const SNAP = () => {
  const { ctx } = __dao;
  ctx.village.debug.realm.resyncNodes();
  const f = ctx.village.save.compose();
  const p = ctx.player.state.position;
  return {
    voxels: ctx.world.hash(), realm: JSON.stringify(f.realm), player: JSON.stringify(f.player),
    rest: JSON.stringify({ d: f.voxel.durability, s: f.voxel.stamps, p: f.voxel.props, o: f.voxel.doors }),
    minute: Math.floor(ctx.village.debug.realm.world.state.minute), cracked: f.voxel.durability.length,
    shattered: f.voxel.props.shattered.length, doors: f.voxel.doors.length, chunks: f.voxel.chunks.length,
    pos: [p.x, p.y, p.z].map((n) => Math.round(n * 10) / 10), avatars: ctx.village.debug.avatars.length,
  };
};
const same = (a, b) => ['voxels', 'realm', 'player', 'rest'].filter((k) => a[k] !== b[k]);
const brief = (s) => ({ voxels: s.voxels, minute: s.minute, chunks: s.chunks, cracked: s.cracked, shattered: s.shattered, doors: s.doors, pos: s.pos, avatars: s.avatars });

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, acceptDownloads: true });
  page.setDefaultTimeout(120000);
  const fails = [];
  const check = (ok, what) => { console.log(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };
  page.on('console', (m) => { if (m.type() === 'error') fails.push(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => fails.push(`pageerror: ${e.message}`));

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.__dao.paused = true; });
  await page.evaluate(`(${HELPERS.toString()})()`);

  // A session with something of everything: a rocket in the bakery wall, a door left open,
  // furniture in pieces, a morning's work done.
  const staged = await page.evaluate(() => {
    const { ctx } = __dao;
    H.time(9 * 60);
    const spawn = ctx.voxel.landmarks.spawn;
    H.stand(H.V(spawn.x, spawn.y, spawn.z), H.V(spawn.x + 10, spawn.y + 2, spawn.z));
    const bakery = ctx.voxel.prefabs.prefabs.find((p) => /Bakery/.test(p.name));
    ctx.voxel.explode(H.V(bakery.max.x + 0.5, 12, (bakery.min.z + bakery.max.z) / 2), 4.2, { power: 60 });
    const door = ctx.voxel.doors.doors.find((d) => !d.broken);
    ctx.voxel.doors.interact(door.id);
    H.run(3);
    ctx.village.debug.gear.setOpen(true);
    H.run(0.2);
    __dao.render();
    return { blocked: ctx.village.save.blocked(), missing: bakery.missingVoxels };
  });
  check(staged.blocked === null && staged.missing > 0, `staged: bakery missing ${staged.missing} voxels, saving allowed`);
  await page.screenshot({ path: path.join(OUT, 'c23-inventory-save-buttons.jpg'), type: 'jpeg', quality: 86 });

  // ---- export, through the button and the browser's download
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export save")')]);
  const name = download.suggestedFilename();
  const file = path.join(TMP, name);
  await download.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  const saved = JSON.parse(text);
  check(/^daovoxellab-day-\d+\.json$/.test(name), `downloaded ${name} (${(text.length / 1024).toFixed(0)} KB)`);
  check(saved.format === 'dao-voxel-lab-save' && saved.version === 1, `format ${saved.format} v${saved.version}`);
  const A = await page.evaluate(`(${SNAP.toString()})()`);
  console.log('  saved  ', JSON.stringify(brief(A)));

  // ---- the session moves on
  await page.evaluate(() => {
    const { ctx } = __dao;
    ctx.village.debug.gear.setOpen(false);
    const spawn = ctx.voxel.landmarks.spawn;
    ctx.voxel.explode(H.V(spawn.x + 6, spawn.y + 1, spawn.z), 6, { power: 420 });
    H.stand(H.V(spawn.x + 30, spawn.y, spawn.z + 10), H.V(spawn.x, spawn.y, spawn.z));
    H.time(15 * 60);
    H.run(2);
    ctx.village.debug.gear.setOpen(true);
    H.run(0.2);
    __dao.render();
  });
  const blocked = await page.evaluate(() => __dao.ctx.village.save.blocked());
  check(blocked === null, `loading allowed${blocked ? ` (refused: ${blocked})` : ''}`);
  if (blocked) throw new Error('cannot go on: the session refuses a load');
  const M = await page.evaluate(`(${SNAP.toString()})()`);
  console.log('  moved  ', JSON.stringify(brief(M)));
  check(same(A, M).length === 4, 'the session moved on in every part');

  // ---- import, through the button and the file chooser
  const pick = async (p) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20000 }), page.click('button:has-text("Import save")', { timeout: 20000 })]);
    await chooser.setFiles(p);
    await page.waitForTimeout(1500); // File.text() and the load itself
  };
  await pick(file);
  const B = await page.evaluate(`(${SNAP.toString()})()`);
  console.log('  loaded ', JSON.stringify(brief(B)));
  check(same(A, B).length === 0, `the loaded session is the saved one${same(A, B).length ? ` (differs in: ${same(A, B).join(', ')})` : ''}`);

  // ---- and carries on
  const on = await page.evaluate(() => {
    const { ctx } = __dao;
    ctx.village.debug.gear.setOpen(false);
    H.run(4);
    __dao.render();
    const a = ctx.village.debug.realm.world.snapshot().audit;
    return { avatars: ctx.village.debug.avatars.length, coin: a.coinOk, goods: a.goodsOk, minute: Math.floor(ctx.village.debug.realm.world.state.minute) };
  });
  check(on.avatars > 0 && on.coin && on.goods && on.minute > A.minute, `it carries on: ${on.avatars} villagers, books balance, minute ${on.minute}`);
  await page.screenshot({ path: path.join(OUT, 'c24-after-import.jpg'), type: 'jpeg', quality: 86 });

  // ---- a file from another world is refused whole
  const other = path.join(TMP, 'other-world.json');
  fs.writeFileSync(other, JSON.stringify({ ...saved, generator: { ...saved.generator, pristine: saved.generator.pristine ^ 1 } }));
  const junk = path.join(TMP, 'junk.json');
  fs.writeFileSync(junk, text.slice(0, text.length >> 1));
  await page.evaluate(() => { __dao.ctx.village.debug.gear.setOpen(true); H.run(0.2); __dao.render(); });
  const before = await page.evaluate(`(${SNAP.toString()})()`);
  for (const [p, what] of [[other, 'a file from another world'], [junk, 'half a file']]) {
    await pick(p);
    const after = await page.evaluate(`(${SNAP.toString()})()`);
    check(same(before, after).length === 0, `${what} is refused and changes nothing`);
  }
  const refusal = await page.evaluate((t) => __dao.ctx.village.save.load(t), fs.readFileSync(other, 'utf8'));
  check(!refusal.ok && /Nothing was changed/.test(refusal.reason), `the refusal says why: "${refusal.reason}"`);

  await browser.close();
  console.log(fails.length ? `FAIL (${fails.length})\n  - ${fails.join('\n  - ')}` : 'save check ok');
  if (fails.length) process.exit(2);
};

main().catch((e) => { console.error(e); process.exit(1); });
