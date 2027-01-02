/**
 * Milestone M1, Gate C: export a save through the Inventory's buttons, move the session on, import
 * the file again and require the saved session back. Then offer a file from another world and
 * require a refusal that changes nothing. Last, open a fresh page, import the file there and
 * compare a picture of the wrecked bakery from the same spot before and after.
 *
 *   npm run dev
 *   node scripts/save-check.cjs [--url http://localhost:5173/?shot=1] [--out dir]
 *
 * The file goes through the browser's own download and file-chooser paths, as a player's would.
 * Milestone M2: the saved session is a disciple with a rank, a manual read and a technique written
 * at the workbench, and a crate lies off its spot; all of it must come back.
 *
 * Exits 2 on any failed check or page error. Shots: docs/screenshots/m1/c23 to c26 (--no-shots
 * keeps the ones on disk).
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
const NO_SHOTS = args.includes('--no-shots');
const OUT = NO_SHOTS ? TMP : path.resolve(__dirname, '..', 'docs', 'screenshots', 'm1');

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
    shattered: f.voxel.props.shattered.length, loose: f.voxel.props.loose.length, doors: f.voxel.doors.length, chunks: f.voxel.chunks.length,
    pos: [p.x, p.y, p.z].map((n) => Math.round(n * 10) / 10), avatars: ctx.village.debug.avatars.length,
    // Milestone M2: what the player has learned, and what lies untidy.
    m2: (() => {
      const me = ctx.village.debug.realm.world.state.player, m = me.schools.cloud_crane;
      const away = ctx.voxel.props.props.filter((q) => q.away && !q.shattered);
      return JSON.stringify({
        slots: me.techniques.slots, runes: me.techniques.runes, forms: me.techniques.forms,
        school: m ? { rank: m.rank, standing: m.standing, manuals: m.manuals, sparDay: m.sparDay } : null,
        untidy: away.map((q) => [q.id, q.propId]),
      });
    })(),
  };
};
const same = (a, b) => ['voxels', 'realm', 'player', 'rest'].filter((k) => a[k] !== b[k]);
// (`m2` is compared on its own: it reads the live session, not the composed file.)
const brief = (s) => ({ voxels: s.voxels, minute: s.minute, chunks: s.chunks, cracked: s.cracked, shattered: s.shattered, loose: s.loose, doors: s.doors, pos: s.pos, avatars: s.avatars });

/** The wrecked bakery wall from a fixed spot outside it, panels shut. */
const VIEW = () => {
  const { ctx } = __dao;
  ctx.village.debug.gear.setOpen(false);
  const b = ctx.voxel.prefabs.prefabs.find((p) => /Bakery/.test(p.name)), z = (b.min.z + b.max.z) / 2;
  H.cam(H.V(b.max.x + 6.5, 12.5, z - 7), H.V(b.max.x + 0.5, 11.5, z)); // the one clear line of sight in that alley
  H.run(0.05);
  __dao.render();
};

/** Share of pixels that differ by more than `tol` in any channel between two PNGs (base64), compared at quarter size. */
const DIFF = async ([a, b, tol]) => {
  const load = (d) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `data:image/png;base64,${d}`; });
  const [ia, ib] = [await load(a), await load(b)];
  const w = ia.width >> 2, h = ia.height >> 2;
  const px = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  const pa = px(ia), pb = px(ib);
  let n = 0;
  for (let i = 0; i < pa.length; i += 4) if (Math.abs(pa[i] - pb[i]) > tol || Math.abs(pa[i + 1] - pb[i + 1]) > tol || Math.abs(pa[i + 2] - pb[i + 2]) > tol) n++;
  return n / (w * h);
};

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
    // A crate knocked off its spot, left where it comes to rest.
    const crate = ctx.voxel.props.props.find((p) => p.propId === 'wooden_crate');
    ctx.voxel.loose.launch(crate.id, 3, 4, 2);
    H.run(3);
    // A disciple of the mountain school: a day's bouts won (the Master, the three seniors), the
    // first manual read, and a technique of its runes written into slot C at the workbench.
    const w = ctx.village.debug.realm.world, bench = ctx.village.workbench;
    w.joinSchool('cloud_crane');
    for (const [kind, id] of [['master', 'shen'], ['senior', 'ru'], ['senior', 'kang'], ['senior', 'mei']]) w.schoolSpar('cloud_crane', { kind, id }, true, 3);
    const read = w.readManual('cloud_crane', 'crane_1');
    ctx.village.debug.school.bench.setOpen(true);
    bench.dispatch({ type: 'tab', i: 0 });
    bench.dispatch({ type: 'clear' });
    for (const rune of ['thrust', 'forward', 'force']) bench.dispatch({ type: 'place', rune });
    bench.dispatch({ type: 'set' });
    ctx.village.debug.school.bench.setOpen(false);
    const me = w.state.player;
    ctx.village.debug.gear.setOpen(true);
    H.run(0.2);
    __dao.render();
    return {
      blocked: ctx.village.save.blocked(), missing: bakery.missingVoxels, away: !!crate.away, awake: ctx.voxel.loose.awakeCount,
      read: read.ok, rank: me.schools.cloud_crane.rank, standing: me.schools.cloud_crane.standing, slot: JSON.stringify(me.techniques.slots[0]),
    };
  });
  check(staged.blocked === null && staged.missing > 0, `staged: bakery missing ${staged.missing} voxels, saving allowed`);
  check(staged.away && staged.awake === 0, 'staged: a crate lies off its spot, at rest');
  check(staged.read && staged.rank === 1 && staged.slot === '{"runes":["thrust","forward","force"]}', `staged: an Inner Disciple (standing ${staged.standing}), a manual read, slot C holds ${staged.slot}`);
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
  check(A.loose >= 1 && A.cracked > 0 && A.chunks > 0 && A.doors > 0, 'the file holds the hole, the cracks, the open door and the crate');
  const m2 = JSON.parse(A.m2);
  check(m2.untidy.length >= 1 && m2.school.rank === 1 && m2.slots[0].runes.length === 3, `the session holds ${m2.untidy.length} untidy prop(s), rank ${m2.school.rank} and the written slot`);
  await page.evaluate(`(${VIEW.toString()})()`);
  const shotA = await page.screenshot({ type: 'png' });
  await page.screenshot({ path: path.join(OUT, 'c25-bakery-before-export.jpg'), type: 'jpeg', quality: 86 });

  // ---- the session moves on
  await page.evaluate(() => {
    const { ctx } = __dao;
    ctx.village.debug.gear.setOpen(false);
    const spawn = ctx.voxel.landmarks.spawn;
    ctx.voxel.explode(H.V(spawn.x + 6, spawn.y + 1, spawn.z), 6, { power: 420 });
    H.stand(H.V(spawn.x + 30, spawn.y, spawn.z + 10), H.V(spawn.x, spawn.y, spawn.z));
    H.time(15 * 60);
    H.run(2);
    // The disciple moves on too: another manual's worth of standing is not there yet, so the slot
    // is rewritten, a bout is won on a later day's book and the crate is put back.
    const w = ctx.village.debug.realm.world;
    w.setTechniqueSlot(0, { runes: ['slash', 'force'] });
    w.state.player.schools.cloud_crane.sparDay = {};
    w.schoolSpar('cloud_crane', { kind: 'master', id: 'shen' }, true, 3);
    const crate = ctx.voxel.props.props.find((p) => p.propId === 'wooden_crate' && p.away);
    if (crate) ctx.voxel.props.restore(crate.id);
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
  check(A.m2 !== M.m2, `the disciple moved on: ${M.m2.slice(0, 60)}…`);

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
  check(A.m2 === B.m2, `technique slots, runes, school rank and standing, and the untidy crate are back: ${B.m2}`);
  const cast = await page.evaluate(() => {
    const { ctx } = __dao;
    return { hud: JSON.stringify(ctx.village.debug.realm.world.state.player.techniques.slots[0]) };
  });
  check(cast.hud === '{"runes":["thrust","forward","force"]}', 'slot C is the technique written at the workbench');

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

  // ---- a fresh page: the reload a player would do
  const fresh = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  fresh.setDefaultTimeout(120000);
  fresh.on('console', (m) => { if (m.type() === 'error') fails.push(`console.error (fresh page): ${m.text()}`); });
  fresh.on('pageerror', (e) => fails.push(`pageerror (fresh page): ${e.message}`));
  await fresh.goto(URL, { waitUntil: 'load' });
  await fresh.waitForFunction(() => !!window.__dao, null, { timeout: 120000 });
  await fresh.waitForTimeout(1200);
  await fresh.evaluate(() => { window.__dao.paused = true; });
  await fresh.evaluate(`(${HELPERS.toString()})()`);
  await fresh.evaluate(`(${VIEW.toString()})()`);
  const shotNew = await fresh.screenshot({ type: 'png' });
  await fresh.evaluate(() => { __dao.ctx.village.debug.gear.setOpen(true); H.run(0.2); __dao.render(); });
  // A click waits for two steady frames, and a page this fresh is still drawing its first slow ones.
  const [chooser] = await Promise.all([fresh.waitForEvent('filechooser', { timeout: 120000 }), fresh.click('button:has-text("Import save")', { timeout: 120000 })]);
  await chooser.setFiles(file);
  // The file is read and loaded between frames, and this page's frames are slow: wait for the clock to jump.
  let C = null;
  for (let i = 0; i < 90; i++) {
    await fresh.waitForTimeout(1000);
    C = await fresh.evaluate(`(${SNAP.toString()})()`);
    if (C.minute === A.minute) break;
  }
  console.log('  reload ', JSON.stringify(brief(C)));
  check(same(A, C).length === 0, `a fresh page that imports the file is the saved session${same(A, C).length ? ` (differs in: ${same(A, C).join(', ')})` : ''}`);
  check(A.m2 === C.m2, 'the fresh page has the technique slots, the school rank and the untidy crate');
  await fresh.evaluate(`(${VIEW.toString()})()`);
  const shotC = await fresh.screenshot({ type: 'png' });
  await fresh.screenshot({ path: path.join(OUT, 'c26-bakery-after-reload-and-import.jpg'), type: 'jpeg', quality: 86 });
  const b64 = (b) => b.toString('base64');
  const moved = await fresh.evaluate(`(${DIFF.toString()})(${JSON.stringify([b64(shotA), b64(shotNew), 24])})`);
  const back = await fresh.evaluate(`(${DIFF.toString()})(${JSON.stringify([b64(shotA), b64(shotC), 24])})`);
  check(back < 0.03 && back < moved, `the picture is the same after the reload: ${(back * 100).toFixed(2)} % of pixels differ (an untouched new session: ${(moved * 100).toFixed(2)} %)`);

  await browser.close();
  console.log(fails.length ? `FAIL (${fails.length})\n  - ${fails.join('\n  - ')}` : 'save check ok');
  if (fails.length) process.exit(2);
};

main().catch((e) => { console.error(e); process.exit(1); });
