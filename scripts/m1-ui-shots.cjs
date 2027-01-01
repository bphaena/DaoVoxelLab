/**
 * Milestone M1, Gate C (inventory, wardrobe, market, forge panel): staged screenshots of the panels.
 *
 *   npm run dev -- --port 5183                   # in one terminal
 *   node scripts/m1-ui-shots.cjs                 # every scene -> docs/screenshots/m1/c*.jpg
 *   node scripts/m1-ui-shots.cjs c01,c07         # only some
 *   node scripts/m1-ui-shots.cjs --url http://localhost:5173/?shot=1
 *
 * Every scene runs in a fresh page, paused and stepped through window.__dao, and returns a small
 * diagnostics object that is printed beside the file name. A scene that returns `fail` (a string)
 * counts as an error, as does anything the page logs to console.error.
 *
 * Staging versus play: `H.give` and `H.own` put a weapon in the bag or a look in the wardrobe the
 * way the sim's own mint does (counted), so a scene can open on a full bag. Everything a scene
 * CHECKS (a purchase, a sale, a forging, a drag) goes through the panel's own commands, and the
 * realm's books are read back after it.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { HELPERS } = require('./combat-shots.cjs');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const URL = opt('--url', 'http://localhost:5183/?shot=1');
const ONLY = args[0] ? args[0].split(',') : null;
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots', 'm1');

/** Installed after the shared helpers: what the panel scenes add. */
const UI = () => {
  const { ctx, THREE } = __dao;
  const H = window.H;
  const dbg = ctx.village.debug;
  H.gear = () => dbg.gear;
  H.world = () => dbg.realm.world;
  H.L = () => dbg.realm.world.state.player.loadout;
  H.purse = () => dbg.realm.hereSim.state.player;
  /** Staging: a weapon in the first free bag cell, counted as the forge's mint counts it. */
  H.give = (...keys) => {
    const S = H.world().state, L = S.player.loadout;
    for (const key of keys) {
      const at = L.bag.indexOf(null);
      if (at < 0 || S.items.minted[key] === undefined) throw new Error('cannot stage ' + key);
      L.bag[at] = key;
      S.items.minted[key] += 1;
    }
  };
  /** Staging: looks already paid for. */
  H.own = (...ids) => {
    const L = H.L();
    for (const id of ids) if (!L.unlocked.includes(id)) L.unlocked.push(id);
    L.unlocked.sort();
  };
  /** The realm's three identities, as the Ledger reads them. */
  H.books = () => {
    const snap = H.world().snapshot();
    return { balanced: snap.balanced, items: snap.audit.itemsOk };
  };
  H.booksFail = () => {
    const b = H.books();
    return b.balanced && b.items ? undefined : 'the books do not balance: ' + JSON.stringify(b);
  };
  /** Every coin in the realm (towns, caravans, escrow, stashes, the player), from the audit. */
  H.coin = () => H.world().snapshot().audit.coin;
  H.frames = (n = 3) => { for (let i = 0; i < n; i++) __dao.step(1 / 60); __dao.render(); };
  H.q = (sel) => document.querySelector(sel);
  H.qa = (sel) => [...document.querySelectorAll(sel)];
  H.center = (node) => { const b = node.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
  H.ptr = (type, target, at) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: at.x, clientY: at.y }));
  /** Press on one slot and carry it to another; `drop` false leaves the ghost in the air. */
  H.drag = (from, to, drop = true) => {
    const a = H.q(`[data-slot="${from}"]`), b = H.q(`[data-slot="${to}"]`);
    if (!a || !b) throw new Error(`no slot ${from} / ${to}`);
    const p = H.center(a), q = H.center(b);
    H.ptr('pointerdown', a, p);
    H.ptr('pointermove', window, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    H.ptr('pointermove', window, drop ? q : { x: q.x - 14, y: q.y - 10 });
    if (drop) H.ptr('pointerup', window, q);
  };
  /** Anything of the panel that spills out of the window, or text cut off inside a cell. */
  H.layoutFail = (sel) => {
    const panel = H.q(sel);
    if (!panel) return 'no panel ' + sel;
    const b = panel.getBoundingClientRect();
    if (b.left < 0 || b.top < 0 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5) return `the panel spills out of the window: ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.right)},${Math.round(b.bottom)}`;
    for (const n of panel.querySelectorAll('*')) {
      if (n.children.length || !n.textContent) continue;
      if (getComputedStyle(n).textOverflow === 'ellipsis') continue;
      if (n.clientWidth > 0 && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2)) return `clipped text: "${n.textContent}" (${n.className})`;
    }
    return undefined;
  };
  /** The newest toast, held on screen for the picture (it fades on the wall clock). Returns its words. */
  H.holdToast = () => {
    const all = H.qa('.dv-toast'), node = all[all.length - 1];
    if (!node) return '';
    const still = node.cloneNode(true);
    still.style.animation = 'none';
    node.replaceWith(still);
    return still.textContent;
  };
  /** A clear day in the Dojo courtyard, facing the camera's way. */
  H.yard = (mod = 9 * 60) => {
    H.time(mod);
    const c = ctx.voxel.landmarks.dojoCenter;
    H.stand(H.V(c.x, c.y, c.z), H.V(c.x, c.y + 1.4, c.z - 6));
    H.run(0.6);
    return c;
  };
  H.combatHolds = () => {
    const L = H.L(), C = ctx.combat.loadout;
    return L.primary === C.primary && L.secondary === C.secondary && L.launcher === C.launcher && L.hand === C.hand;
  };
  return true;
};

/** One look set on the avatar, seen from the front in daylight. */
const wearing = (looks, side = 1) => `(() => {
  const { ctx } = __dao;
  const c = H.yard();
  const want = ${JSON.stringify(looks)};
  H.own(...Object.values(want));
  const g = H.gear();
  for (const id of Object.values(want)) g.dispatch({ type: 'look', id });
  // Hands empty for the picture, by the 1 key's own door: combat changes hand, the sim follows.
  ctx.combat.cycleHand();
  H.run(0.5);
  const p = ctx.player.state.position;
  H.cam(H.V(p.x + ${side} * 1.7, p.y + 1.7, p.z - 3.1), H.V(p.x, p.y + 1.0, p.z));
  const L = H.L();
  const worn = ctx.player.wardrobe.worn.length;
  const ok = Object.entries(want).every(([slot, id]) => L.looks[slot] === id) && worn > 0;
  return { looks: L.looks, nodes: worn, hand: L.hand, holds: H.combatHolds(), ...H.books(),
    fail: !ok ? 'the looks are not on the avatar' : L.hand !== 'fists' || !H.combatHolds() ? 'the sim did not follow the hand change' : H.booksFail() };
})()`;

const MIXED = ['dao:iron', 'spear:wood_bronze', 'greatsword:spirit_steel', 'qi_launcher_t2', 'twin_daggers:jade_gold', 'staff:iron', 'jian:spirit_steel', 'qi_launcher_t3'];

const SCENES = {
  // ---------------------------------------------------------------- inventory
  'c01-inventory-mixed-bag': `(() => {
    const { ctx } = __dao;
    H.yard();
    H.give(...${JSON.stringify(MIXED)});
    H.own('bamboo_douli', 'sword_scabbard', 'jade_sect_robes');
    const p = H.purse(); p.loot.ore += 3; p.loot.shards += 14; // spoils on the belt (staging: monster drops)
    const g = H.gear();
    g.dispatch({ type: 'open' });
    g.dispatch({ type: 'use', slot: 'bag:0' });       // the Dao to the Secondary slot, by double-click
    H.frames();
    return { open: g.open, mouse: ctx.game.mousePanel, hand: g.hud.inventory.hand, bag: H.L().bag.filter(Boolean).length, holds: H.combatHolds(), ...H.books(),
      fail: !g.open || !ctx.game.mousePanel ? 'the inventory did not open' : !H.combatHolds() ? 'combat does not hold the loadout' : H.layoutFail('.dv-inv-panel') || H.booksFail() };
  })()`,
  'c02-inventory-drag': `(() => {
    const { ctx } = __dao;
    H.yard();
    H.give(...${JSON.stringify(MIXED)});
    const g = H.gear();
    g.dispatch({ type: 'open' });
    H.frames();
    // A whole drag first: the Siege Cannon from the bag onto the launcher slot.
    H.drag('bag:3', 'launcher');
    H.frames();
    const swapped = H.L().launcher === 'qi_launcher_t2' && H.L().bag[3] === 'qi_launcher_t1';
    // A wrong one: a blade onto the launcher slot bounces with a toast.
    H.drag('bag:0', 'launcher');
    H.frames();
    const bounced = H.L().bag[0] === 'dao:iron' && H.L().launcher === 'qi_launcher_t2';
    const toast = H.holdToast();
    // And one left in the air for the picture: the Zhanmadao on its way to the Primary slot.
    H.drag('bag:2', 'primary', false);
    H.frames(1);
    const ghost = H.q('.dv-inv-ghost');
    return { swapped, bounced, toast, ghost: ghost && ghost.textContent, holds: H.combatHolds(), ...H.books(),
      fail: !swapped ? 'the drag did not move the launcher' : !bounced ? 'a blade went into the launcher slot' : !/launcher/i.test(toast) ? 'no toast for the wrong slot' : !ghost ? 'no drag ghost' : !H.combatHolds() ? 'combat does not hold the loadout' : H.booksFail() };
  })()`,
  'c03-inventory-stat-card': `(() => {
    const { ctx } = __dao;
    H.yard();
    H.give(...${JSON.stringify(MIXED)});
    const g = H.gear();
    g.dispatch({ type: 'open' });
    H.frames();
    // A click on a cell, as the mouse makes it.
    const cell = H.q('[data-slot="bag:2"]'), at = H.center(cell);
    H.ptr('pointerdown', cell, at); H.ptr('pointerup', window, at);
    H.frames();
    const card = g.hud.inventory.card;
    const shown = H.qa('.dv-inv-stat').length;
    return { selected: g.hud.inventory.selected, title: card && card.title, stats: card && card.stats.length, shown, notes: card && card.notes,
      fail: !card || card.title !== g.hud.inventory.bag[2].name ? 'the click did not select the cell' : shown !== card.stats.length ? 'the card does not show every stat' : H.layoutFail('.dv-inv-panel') };
  })()`,
  // ---------------------------------------------------------------- wardrobe
  'c04-wardrobe-douli-scabbard-jade-robes': wearing({ head: 'bamboo_douli', back: 'sword_scabbard', outfit: 'jade_sect_robes' }),
  'c05-wardrobe-guard-helm-cloak-apron': wearing({ head: 'iron_guard_helm', back: 'sect_cloak', outfit: 'blacksmith_apron' }, -1),
  'c06-wardrobe-crown-pack-brocade': wearing({ head: 'princess_crown', back: 'explorer_backpack', outfit: 'royal_brocade' }),
};

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  let errors = 0;
  for (const [name, scene] of Object.entries(SCENES)) {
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
      await page.evaluate(`(${UI.toString()})()`);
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
