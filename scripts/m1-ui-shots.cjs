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
const URL = opt('--url', 'http://localhost:5173/?shot=1');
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
  H.coin = () => H.world().audit().coinTotal;
  /** Staging: coin into the purse out of the town's own treasury (a wage paid early), so no coin is made. */
  H.pay = (n) => {
    const S = dbg.realm.hereSim.state;
    const k = Math.max(0, Math.min(n, S.treasury));
    S.treasury -= k;
    S.player.coin += k;
    return k;
  };
  /** Stand on a counter's doorstep in either town at a time of day, and let the town wake around you. */
  H.counter = (kind, town = 0, mod = 9 * 60, days = 0) => {
    for (let i = 0; i < days; i++) dbg.skipTo(0);   // whole days of the realm's own ticking
    H.time(mod);
    const v = H.world().vendors().find((c) => c.kind === kind && c.settlement === town);
    if (!v) throw new Error('no ' + kind + ' counter in town ' + town);
    const view = dbg.view(town);
    const step = view && view.manifest.places[kind] && view.manifest.places[kind].arrive;
    const y = step ? step.y : view.runtime.ground(v.at.x, v.at.z).y;
    H.stand(H.V(v.at.x + 0.5, y, v.at.z + 0.5));
    H.run(1.5);
    H.play();
    return v;
  };
  H.prompt = () => ctx.village.hud.prompt;
  /** A key as the keyboard sends it: down for one frame, then up. */
  H.tap = (code) => { ctx.input.press(code); __dao.step(1 / 60); ctx.input.release(code); H.frames(2); };
  /** A click on a button of a panel, as the mouse makes it. */
  H.click = (sel) => {
    const n = H.q(sel);
    if (!n) throw new Error('nothing to click: ' + sel);
    n.click();
    H.frames(2);
    return n;
  };
  H.counterHud = () => H.gear().hud.counter;
  H.pack = () => H.world().state.player.pack;
  /** Click a lot button and say what the counter answered. */
  H.lot = (sel) => {
    H.click(sel);
    const c = H.counterHud();
    return { ok: c.noteTone === 'good', note: c.note };
  };
  /** What a counter scene reports: the purse, the pack, the books, and that no coin was made or lost. */
  H.tradeReport = (coin0) => {
    const c = H.counterHud(), P = H.purse();
    return { at: c.name, town: c.town, hours: c.hours, coin: P.coin, pack: { ...H.world().state.player.pack }, note: c.note, realmCoin: [coin0, H.coin()], ...H.books() };
  };
  H.tradeFail = (coin0) => (coin0 !== H.coin() ? 'coin was made or lost: ' + coin0 + ' -> ' + H.coin() : H.layoutFail('.dv-trade-panel') || H.booksFail());
  /** Staging: what the cave dropped, through the town's own loot door. */
  H.loot = (drop) => dbg.realm.hereSim.playerLoot(drop);
  /** Stand at a town's forge and open the smith's book with T. */
  H.book = (town = 0, mod = 10 * 60, days = 1) => {
    H.counter('forge', town, mod, days);
    const prompt = H.prompt();
    H.tap('KeyT');
    return { prompt, opened: H.counterHud().open, tab: H.counterHud().tab };
  };
  /** The T prompt at a forge: on its own, or beside the counter's E. */
  H.bookPrompt = (p, words) => !!p && ((p.key === 'T' && words.test(p.text)) || (p.key === 'E' && words.test(p.detail || '')));
  H.card = () => { const w = H.counterHud().work; return w && { id: w.id, title: w.title, ok: w.ok, why: w.why, labour: w.labour, total: w.total, lines: w.lines.map((l) => [l.good, l.need, l.yours, l.town, l.coin]) }; };
  H.minted = (key) => H.world().state.items.minted[key];
  H.weapons = () => { const L = H.L(); return [L.primary, L.secondary, L.launcher, ...L.bag].filter(Boolean); };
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

/**
 * The Dragon-Maw Siege Launcher at the Great Redstone Forge. The Gorge never has fourteen bars to
 * spare at once, so the iron is the player's own: bought at the forge's counter over two mornings
 * and carried in the pack. \`make\` commissions it and turns to the Shelf tab to show it in the bag.
 */
const siege = (make) => `(() => {
  const { ctx } = __dao;
  const bought = [];
  for (let day = 0; day < 6 && H.pack().iron < 14; day++) {
    H.counter('forge', 1, 10 * 60, 1);
    H.pay(Math.max(0, 40 - H.purse().coin));      // staging: a morning's wage, enough for the day's bars
    H.tap('KeyE');
    let n = 0;
    while (H.pack().iron < 14 && n < 14) {
      const five = 14 - H.pack().iron >= 5 && H.lot('[data-good="iron"] .dv-trade-btn.is-buy:nth-child(2)').ok;
      if (!five && !H.lot('[data-good="iron"] .dv-trade-btn.is-buy').ok) break;
      n++;
    }
    bought.push(H.pack().iron);
    H.tap('Escape');
  }
  H.pay(Math.max(0, 60 - H.purse().coin));
  H.loot({ shards: 40, cores: 3 });                    // staging: three Stone Guardians' worth of spoils
  const coin0 = H.coin(), prompt = H.prompt();
  H.tap('KeyT');
  const opened = H.counterHud().open;
  H.click('[data-recipe="qi_launcher_t3"]');
  const card = H.card(), made0 = H.minted('qi_launcher_t3'), c0 = H.purse().coin;
  let made = null, paid = 0, sell = null;
  if (${make}) {
    made = H.lot('[data-act="commission"]');
    paid = c0 - H.purse().coin;
    H.click('[data-tab="shelf"]');
    sell = H.counterHud().sellable.find((r) => r.item.key === 'qi_launcher_t3');
    H.holdToast();
  }
  const line = (g) => card && card.lines.find((l) => l[0] === g);
  return { bought, prompt, opened, at: H.counterHud().name, card, made, paid, sell: sell && [sell.where, sell.price], minted: [made0, H.minted('qi_launcher_t3')], loot: { ...H.purse().loot }, ...H.tradeReport(coin0),
    fail: H.pack().iron + (${make} ? 14 : 0) < 14 ? 'the Gorge sold fewer than 14 iron in six mornings: ' + bought : !opened || H.counterHud().name !== 'Great Redstone Forge' ? 'T did not open the Great Redstone Forge'
      : !card || !card.ok ? 'the siege launcher was refused: ' + (card && card.why) : !line('iron') || line('iron')[2] !== 14 || line('shards')[2] !== 40 || line('cores')[2] !== 3 ? 'the quote does not take the iron, shards and cores the player carries'
      : ${make} && (!made.ok || paid !== card.total || H.minted('qi_launcher_t3') !== made0 + 1 || !H.L().bag.includes('qi_launcher_t3')) ? 'the siege launcher was not made for its quote'
      : ${make} && (H.purse().loot.shards !== 0 || H.purse().loot.cores !== 0 || H.pack().iron !== 0) ? 'the inputs were not used up'
      : ${make} && (!sell || sell.price !== 122) ? 'the made launcher is not in the sell list at half its worth' : H.tradeFail(coin0) };
})()`;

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
  // ---------------------------------------------------------------- the counters
  // Each opens after the realm has ticked a day or three (so the towns hold stock above their
  // reserves), pays the player 30 to 60 coin out of the town's own treasury, and clicks the panel's buttons.
  'c07-trade-inn-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('inn', 0, 12 * 60, 1);
    H.pay(30);
    ctx.player.state.hp = 55;                          // hurt, so the meal has something to mend
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const loaves = H.lot('[data-good="bread"] .dv-trade-btn.is-buy:nth-child(2)');     // +5 bread
    const meal = H.lot('[data-service="meal"] .dv-trade-btn');
    const hp = ctx.player.state.hp;
    const back = H.lot('[data-good="bread"] .dv-trade-btn.is-sell');                   // one loaf back over the counter
    const none = H.lot('[data-good="grain"] .dv-trade-btn.is-sell');                   // no grain to sell: the sim says so
    H.holdToast();
    return { prompt, opened, loaves, meal, hp, back, none, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the inn counter' : !opened ? 'E did not open the counter' : !loaves.ok || H.pack().bread !== 4 ? 'the loaves were not bought' : !meal.ok || hp !== 85 ? 'the meal did not restore 30 health'
        : !back.ok ? 'the loaf was not bought back' : none.ok || !/grain/i.test(none.note) ? 'no reason for the refused sale' : H.tradeFail(coin0) };
  })()`,
  'c08-trade-forge-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 0, 10 * 60, 1);
    H.pay(30);
    const P = H.purse(); P.loot.ore += 7; P.loot.shards += 9;           // staging: what the cave dropped
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open, c0 = P.coin;
    const scale = H.lot('[data-service="spoils"] .dv-trade-btn:nth-child(2)');         // all the cave ore onto the scale
    const oreLeft = P.loot.ore, paid = P.coin - c0;
    const tools = H.lot('[data-good="tools"] .dv-trade-btn.is-buy');                   // +1 tools
    const ore = H.lot('[data-good="ore"] .dv-trade-btn.is-buy:nth-child(2)');          // +5 ore
    const iron = H.lot('[data-good="iron"] .dv-trade-btn.is-buy');                     // the Hollow has no iron to spare
    H.holdToast();
    return { prompt, opened, scale, oreLeft, paid, tools, ore, iron, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the forge counter' : !opened ? 'E did not open the counter' : !scale.ok || oreLeft !== 0 || paid <= 0 ? 'the cave ore was not bought'
        : !tools.ok || !ore.ok ? 'the forge sold nothing' : iron.ok || !iron.note ? 'no reason for the refused iron' : H.tradeFail(coin0) };
  })()`,
  'c09-trade-market-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('market', 0, 9 * 60, 1);
    H.pay(40);
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const grain = H.lot('[data-good="grain"] .dv-trade-btn.is-buy:nth-child(2)');      // +5 grain
    const wood = H.lot('[data-good="wood"] .dv-trade-btn.is-buy:nth-child(2)');        // +5 wood
    const bread = H.lot('[data-good="bread"] .dv-trade-btn.is-buy');                   // +1 bread
    const back = H.lot('[data-good="grain"] .dv-trade-btn.is-sell');                   // one sack back, at the bid
    H.holdToast();
    return { prompt, opened, grain, wood, bread, back, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the market' : !opened ? 'E did not open the counter' : !grain.ok || !wood.ok || !back.ok || H.pack().grain !== 4 || H.pack().wood !== 5 ? 'the pack does not hold what was bought' : H.tradeFail(coin0) };
  })()`,
  'c10-trade-market-looks': `(() => {
    const { ctx } = __dao;
    H.counter('market', 0, 15 * 60, 1);
    H.pay(30);
    const coin0 = H.coin();
    H.tap('KeyE');
    H.click('[data-tab="looks"]');
    const douli = H.lot('[data-look="bamboo_douli"] .dv-trade-btn');                   // 6 coin
    const robes = H.lot('[data-look="jade_sect_robes"] .dv-trade-btn');                // 12 coin
    const crown = H.lot('[data-look="princess_crown"] .dv-trade-btn');                 // 20 coin: the purse is short
    const L = H.L();
    H.holdToast();
    return { unlocked: L.unlocked, douli, robes, crown, ...H.tradeReport(coin0),
      fail: !L.unlocked.includes('bamboo_douli') || !L.unlocked.includes('jade_sect_robes') ? 'the looks were not unlocked' : L.unlocked.includes('princess_crown') ? 'a look was given away'
        : crown.ok || !/coin/.test(crown.note) ? 'no reason for the refused look' : H.purse().coin !== 12 ? 'the fees were not 6 and 12 coin' : H.tradeFail(coin0) };
  })()`,
  'c11-trade-inn-redstone': `(() => {
    const { ctx } = __dao;
    H.counter('inn', 1, 18 * 60, 3);
    H.pay(30);
    ctx.player.state.hp = 40;
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const meal = H.lot('[data-service="meal"] .dv-trade-btn');
    const hp = ctx.player.state.hp;
    const loaf = H.lot('[data-good="bread"] .dv-trade-btn.is-buy');                    // +1 bread, if the Gorge can spare it
    H.holdToast();
    return { prompt, opened, meal, hp, loaf, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the inn counter' : !opened ? 'E did not open the counter' : H.counterHud().town !== 'Redstone Gorge' ? 'not the Gorge counter'
        : meal.ok !== (hp === 70) ? 'the meal and the health disagree' : !loaf.note ? 'the counter said nothing about the loaf' : H.tradeFail(coin0) };
  })()`,
  'c12-trade-forge-redstone': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 1, 11 * 60, 3);
    H.pay(60);
    const P = H.purse(); P.loot.ore += 5;                                // staging: what the cave dropped
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const scale = H.lot('[data-service="spoils"] .dv-trade-btn');                      // one cave ore onto the scale
    const iron = H.lot('[data-good="iron"] .dv-trade-btn.is-buy');                     // +1 iron
    const tools = H.lot('[data-good="tools"] .dv-trade-btn.is-buy');                   // +1 tools
    const ore = H.lot('[data-good="ore"] .dv-trade-btn.is-buy:nth-child(2)');          // +5 ore
    H.holdToast();
    return { prompt, opened, scale, iron, tools, ore, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the forge counter' : !opened ? 'E did not open the counter' : H.counterHud().town !== 'Redstone Gorge' ? 'not the Gorge counter'
        : !scale.ok ? 'the cave ore was not bought' : !(iron.ok || tools.ok || ore.ok) ? 'the forge sold nothing' : H.tradeFail(coin0) };
  })()`,
  'c13-trade-market-redstone': `(() => {
    const { ctx } = __dao;
    H.counter('market', 1, 13 * 60, 3);
    H.pay(60);
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const grain = H.lot('[data-good="grain"] .dv-trade-btn.is-buy:nth-child(2)');      // +5 grain
    const tools = H.lot('[data-good="tools"] .dv-trade-btn.is-buy');                   // +1 tools
    const back = H.lot('[data-good="tools"] .dv-trade-btn.is-sell');                   // and sold back at the bid
    const none = H.lot('[data-good="iron"] .dv-trade-btn.is-sell');                    // no iron to sell
    H.holdToast();
    return { prompt, opened, grain, tools, back, none, ...H.tradeReport(coin0),
      fail: !prompt || prompt.key !== 'E' ? 'no E prompt at the market' : !opened ? 'E did not open the counter' : H.counterHud().town !== 'Redstone Gorge' ? 'not the Gorge counter'
        : !(grain.ok || tools.ok) ? 'the market sold nothing' : none.ok || !/iron/.test(none.note) ? 'no reason for the refused sale' : H.tradeFail(coin0) };
  })()`,
  'c27-ledger-after-trading': `(() => {
    const { ctx } = __dao;
    H.counter('market', 1, 13 * 60, 3);
    H.pay(60);
    const coin0 = H.coin();
    H.tap('KeyE');
    const grain = H.lot('[data-good="grain"] .dv-trade-btn.is-buy:nth-child(2)');      // +5 grain
    const tools = H.lot('[data-good="tools"] .dv-trade-btn.is-buy');                   // +1 tools
    const back = H.lot('[data-good="tools"] .dv-trade-btn.is-sell');                   // and sold back at the bid
    const report = H.tradeReport(coin0);
    H.tap('Escape');
    H.run(0.3);
    const shut = !H.counterHud().open;
    H.tap('KeyL');
    H.run(1.5);
    const text = document.body.innerText, open = ctx.village.hud.ledgerOpen;
    return { grain, tools, back, ...report, shut, open, balance: (text.match(/books balance[^\\n]*/) || [''])[0],
      fail: !(grain.ok || tools.ok) ? 'the market sold nothing' : !shut ? 'Esc did not shut the counter' : !open ? 'L did not open the Ledger'
        : !/books balance \u2713/.test(text) ? 'the Ledger does not read books balance' : H.tradeFail(coin0) };
  })()`,
  'c14-market-shut-at-night': `(() => {
    const { ctx } = __dao;
    H.counter('market', 0, 22 * 60, 1);
    const prompt = H.prompt();
    H.tap('KeyE');
    const opened = H.counterHud().open;
    const quote = H.world().quoteBuy('market', 'grain', 1);
    return { prompt, opened, sim: quote.reason, ...H.books(),
      fail: opened ? 'the shut market opened its counter' : !prompt || prompt.key === 'E' || !/shut/.test(prompt.text) ? 'no closed line at the shut market' : quote.ok ? 'the sim sold at night' : H.booksFail() };
  })()`,
  // ---------------------------------------------------------------- the forge
  'c15-forge-commission-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 0, 10 * 60, 1);
    H.pay(40);
    H.loot({ ore: 5 });                                   // staging: cave ore on the belt
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyT');
    const opened = H.counterHud().open, tab = H.counterHud().tab;
    H.click('[data-recipe="dao:wood_bronze"]');
    const first = H.card(), made0 = H.minted('dao:wood_bronze'), c0 = H.purse().coin;
    const made = H.lot('[data-act="commission"]');
    const paid = c0 - H.purse().coin, next = H.card();   // two ore left on the belt: the town supplies the third
    const inBag = H.L().bag.includes('dao:wood_bronze');
    H.holdToast();
    return { prompt, opened, tab, first, made, paid, next, inBag, minted: [made0, H.minted('dao:wood_bronze')], ...H.tradeReport(coin0),
      fail: !H.bookPrompt(prompt, /Commission or reforge/) ? 'no T prompt at the forge' : !opened || tab !== 'commission' ? 'T did not open the book at Commission'
        : !first || !first.ok ? 'the first quote was refused: ' + (first && first.why) : !made.ok || paid !== first.total ? 'the commission was not made for its quote'
        : H.minted('dao:wood_bronze') !== made0 + 1 || !inBag ? 'no item was minted into the bag'
        : !next || !next.lines.some((l) => l[2] > 0 && l[3] > 0) ? 'the second quote is not a mix of the player and the town' : H.tradeFail(coin0) };
  })()`,
  'c16-forge-reforge-redstone': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 1, 10 * 60, 1);
    H.give('spear:iron', 'dao:jade_gold');
    H.pay(20);
    H.loot({ shards: 8 });
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyT');
    H.click('[data-tab="reforge"]');
    const rows = H.counterHud().pieces.map((p) => [p.where, p.item.name, p.to, p.labour, p.ok]);
    const first = H.card(), c0 = H.purse().coin;
    const done = H.lot('[data-act="reforge"]');                                   // the Jian in the Primary slot, one step
    const paid = c0 - H.purse().coin, primary = H.L().primary;
    H.click('[data-piece="bag:0"]');                                              // the spear wants more shards than are left
    const refused = H.card();
    const no = H.lot('[data-act="reforge"]');
    H.holdToast();
    return { prompt, rows, first, done, paid, primary, refused, no, holds: H.combatHolds(), ...H.tradeReport(coin0),
      fail: H.counterHud().name !== 'Great Redstone Forge' ? 'not the Great Redstone Forge' : !first || !first.ok ? 'the first reforge was refused: ' + (first && first.why)
        : !done.ok || paid !== first.labour || primary !== 'jian:iron' ? 'the Jian was not reforged for its labour' : !H.combatHolds() || ctx.combat.loadout.primary !== 'jian:iron' ? 'combat does not hold the reforged blade'
        : !refused || refused.ok || !/spirit shards/.test(refused.why) ? 'no reason for the refused reforge' : no.ok || H.L().bag[0] !== 'spear:iron' ? 'a refused reforge changed the piece' : H.tradeFail(coin0) };
  })()`,
  'c17-forge-siege-launcher-redstone': siege(false),
  'c18-forge-siege-launcher-made': siege(true),
  'c19-forge-siege-launcher-refused-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 0, 10 * 60, 1);
    H.pay(40);
    H.loot({ shards: 40, cores: 3 });
    const coin0 = H.coin();
    H.tap('KeyT');
    H.click('[data-recipe="qi_launcher_t3"]');
    const card = H.card(), made0 = H.minted('qi_launcher_t3');
    const no = H.lot('[data-act="commission"]');
    H.holdToast();
    return { card, no, minted: [made0, H.minted('qi_launcher_t3')], loot: { ...H.purse().loot }, ...H.tradeReport(coin0),
      fail: H.counterHud().name !== 'Iron Crane Forge' ? 'not the Iron Crane Forge' : !card || card.ok || card.why !== 'Only the Great Redstone Forge can make that' ? 'the Iron Crane Forge did not refuse the siege launcher'
        : no.ok || H.minted('qi_launcher_t3') !== made0 || H.purse().loot.cores !== 3 ? 'a refused commission took something' : H.tradeFail(coin0) };
  })()`,
  'c20-forge-shelf-emerald': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 0, 10 * 60, 1);
    H.give('greatsword:iron', 'spear:wood_bronze');
    const coin0 = H.coin(), items0 = H.weapons().length;
    H.tap('KeyT');
    H.click('[data-tab="shelf"]');
    const c0 = H.purse().coin;
    const sword = H.lot('[data-sell="bag:0"] .dv-trade-btn');                     // the Zhanmadao, for half its worth
    const spear = H.lot('[data-sell="bag:1"] .dv-trade-btn');
    const got = H.purse().coin - c0;
    const dear = H.lot('[data-shelf="0"] .dv-trade-btn');                         // its full worth is more than the forge just paid
    const back = H.lot('[data-shelf="1"] .dv-trade-btn');                         // the spear comes back off the shelf
    const shelf = H.world().state.settlements[0].shelf.slice();
    H.holdToast();
    return { sword, spear, got, dear, back, shelf, bag: H.L().bag.filter(Boolean), ...H.tradeReport(coin0),
      fail: !sword.ok || !spear.ok || got !== 28 + 4 ? 'the forge did not pay half the worth of each piece' : dear.ok || !/You need 57 coin/.test(dear.note) ? 'no reason for the refused buy-back'
        : !back.ok || shelf.join() !== 'greatsword:iron' || !H.L().bag.includes('spear:wood_bronze') ? 'the spear did not come back off the shelf'
        : H.weapons().length + shelf.length !== items0 ? 'a weapon was made or lost' : H.tradeFail(coin0) };
  })()`,
  'c21-forge-cold-at-night': `(() => {
    const { ctx } = __dao;
    H.counter('forge', 0, 21 * 60, 1);
    H.pay(40);
    const coin0 = H.coin(), prompt = H.prompt();
    H.tap('KeyT');
    const opened = H.counterHud().open, c = H.counterHud();
    H.click('[data-recipe="staff:wood_bronze"]');
    const card = H.card(), made0 = H.minted('staff:wood_bronze');
    const no = H.lot('[data-act="commission"]');
    H.holdToast();
    return { prompt, opened, smith: c.smith, atWork: c.smithAtWork, card, no, ...H.tradeReport(coin0),
      fail: !H.bookPrompt(prompt, /The forge is cold/) ? 'no cold-forge line on the T prompt' : !opened ? 'T did not open the book after hours' : c.smithAtWork || !/away from the anvil/.test(c.smith) ? 'the smith is not shown away'
        : !card || card.ok || card.why !== 'The smith is not at the forge' ? 'the quote was not refused for the absent smith' : no.ok || H.minted('staff:wood_bronze') !== made0 ? 'work was done without the smith' : H.tradeFail(coin0) };
  })()`,
  // ---------------------------------------------------------------- the inventory on a large screen
  'c22-inventory-1920x1080': `(() => {
    const { ctx } = __dao;
    H.yard();
    H.give(...${JSON.stringify(MIXED)});
    H.own('bamboo_douli', 'sword_scabbard', 'jade_sect_robes');
    const p = H.purse(); p.loot.ore += 3; p.loot.shards += 14; // spoils on the belt (staging: monster drops)
    const g = H.gear();
    g.dispatch({ type: 'open' });
    g.dispatch({ type: 'use', slot: 'bag:0' });
    g.dispatch({ type: 'select', slot: 'bag:2' });
    H.frames();
    const k = getComputedStyle(H.q('.dv-hud')).getPropertyValue('--dv-k');
    return { open: g.open, window: [innerWidth, innerHeight], k, holds: H.combatHolds(), ...H.books(),
      fail: !g.open ? 'the inventory did not open' : innerWidth !== 1920 ? 'not a 1920 window' : !H.combatHolds() ? 'combat does not hold the loadout' : H.layoutFail('.dv-inv-panel') || H.booksFail() };
  })()`,
};

/** Scenes shot in a window other than 1280 x 720. */
const VIEW = { 'c22-inventory-1920x1080': { width: 1920, height: 1080 } };

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  let errors = 0;
  for (const [name, scene] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    const page = await browser.newPage({ viewport: VIEW[name] || { width: 1280, height: 720 }, deviceScaleFactor: 2 });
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
