// Builds tmp/mahjong_playground.html: one self-contained file (no network, no server) that bundles
// src/minigames/mahjong/ with the social engine and puts a playable table on top. Open it in a browser.
//
//   node scripts/mahjong-playground.mjs
//
// The rules, the villagers and their talk all live in src/minigames/mahjong/ and are headless; every
// bit of DOM code is in this script. Handy URL options: #seed=7&stake=2&sit=1

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'tmp');
const outFile = resolve(outDir, 'mahjong_playground.html');

const ENTRY = 'virtual:mahjong-playground';
const result = await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [{
    name: 'mahjong-playground',
    enforce: 'pre',
    // Vite turns a library entry into an absolute path before asking.
    resolveId: (id) => (id.endsWith(ENTRY) ? `\0${ENTRY}` : null),
    load: (id) => (id === `\0${ENTRY}` ? "export * as M from '/src/minigames/mahjong/index.ts'; export * as S from '/src/social/index.ts';" : null),
  }],
  build: { write: false, minify: true, lib: { entry: ENTRY, formats: ['iife'], name: 'Dao' } },
});
const chunk = (Array.isArray(result) ? result : [result]).flatMap((o) => o.output).find((o) => o.type === 'chunk');
if (!chunk) throw new Error('mahjong-playground: the bundle produced no code');

// ---------------------------------------------------------------------------------------
// Everything below runs in the browser. It is serialised with toString(), so it may only
// touch the global `Dao` and the DOM.
// ---------------------------------------------------------------------------------------
function playgroundUI() {
  const { M, S } = window.Dao;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const opt = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const YOU = 0, POS = ['south', 'east', 'north', 'west'], REGULARS = ['Madam Hu', 'Steward Wen Zhu', 'Lin Fu'];
  const SPEEDS = [['Relaxed', 1250], ['Normal', 820], ['Fast', 380]], PURSE = 500;

  const ui = {
    epoch: 0, busy: false, table: null, village: null, people: [], seed: Number(opt.seed) || 0, stake: Number(opt.stake) || 1, tables: 0,
    hints: true, speed: 1, sound: true, tab: 'talk', sel: null, last: null, log: [], bubbles: {}, mood: {}, over: false, sheet: null,
    newsTurn: -99, rules: 'play', nudged: false, start: [], hands: 0,
  };
  let acts = [];
  const act = (fn) => { acts.push(fn); return `data-a="${acts.length - 1}"`; };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el || el.disabled) return;
    acts[Number(el.dataset.a)]?.(e, el);
  });

  // ------------------------------------------------------------------ art

  /** Every tile face once, as an SVG symbol; tiles on the table just point at them. */
  function sprites() {
    const inner = (k) => M.tileSvg(k).replace(/^<svg[^>]*>|<\/svg>$/g, '');
    let s = '';
    for (let k = 0; k < M.FACES; k++) s += `<symbol id="k${k}" viewBox="0 0 60 84">${inner(k)}</symbol>`;
    $('sprites').innerHTML = `${s}<symbol id="back" viewBox="0 0 60 84">${inner(null)}</symbol>`;
  }
  const face = (kind, cls = '', attrs = '') => `<svg class="tile ${cls}" viewBox="0 0 60 84" role="img" aria-label="${M.tileName(kind)}" data-k="${kind}" ${attrs}><use href="#k${kind}"/></svg>`;
  const backs = (n) => `<span class="backs">${'<svg class="tile" viewBox="0 0 60 84" aria-hidden="true"><use href="#back"/></svg>'.repeat(n)}</span>`;
  const brush = (ch) => `<svg class="brush" viewBox="0 0 100 100" aria-hidden="true">${M.glyph(ch, 0, 0, 100, 'currentColor')}</svg>`;

  // Portraits in the game's own language: a few big blocks each.
  const FACES = {
    'Madam Hu': [['....hhhh....', '...hhhhhgg..', '..hhhhhhgg..', '.hhhsssshhh.', '.hhsssssshh.', '.hssesseshh.', '.hsssssssh..', '.hpssmmssph.', '..hssssssh..', '....ssss....', '..rrrccrrr..', '.rrrrccrrrr.'], { h: '#241a22', g: '#e0433a', s: '#f0cba4', p: '#eaa58c', r: '#2f8f6b', c: '#f3d27a', bg: '#5b2a2a' }],
    'Steward Wen Zhu': [['...kkkkkk...', '..kkkkkkkk..', 'kkkkkgkkkkkk', '..hssssssh..', '..hbbssbbh..', '..hsessesh..', '..ssssssss..', '..ssbmmbss..', '...sbssbs...', '....sbbs....', '..rrrwwrrr..', '.rrrrwwrrrr.'], { k: '#22242e', g: '#e8b440', h: '#2a2428', b: '#2a2428', s: '#ecd0ad', r: '#4a4f86', w: '#f0e6cf', bg: '#2c3350' }],
    'Lin Fu': [['..hhhhhhhh..', '.hhhhhhhhhh.', '.hggggggggh.', '.hssssssssh.', '.hsbbssbbsh.', '.hssessessh.', '..ssssssss..', '..sbsmmsbs..', '..bbsbbsbb..', '...bbbbbb...', '.rrrrssrrrr.', 'rrrrrssrrrrr'], { h: '#4a2f1f', g: '#d0332a', b: '#5a3a26', s: '#dba877', r: '#8a5a2e', bg: '#3f4a2a' }],
    You: [['.....yy.....', '...yyyyyy...', '.yyyyyyyyyy.', 'yyYYYYYYYYyy', '..hssssssh..', '..hsessesh..', '..ssssssss..', '..sssmmsss..', '...ssssss...', '....ssss....', '..rrrwwrrr..', '.rrrrwwrrrr.'], { y: '#dcbc6a', Y: '#b8923f', h: '#1c1a22', s: '#f0cfa8', r: '#3f66b8', w: '#f0e6cf', bg: '#28405e' }],
  };
  const PLAIN = ['...hhhhhh...', '..hhhhhhhh..', '..hhhhhhhh..', '..hssssssh..', '..hssssssh..', '..hsessesh..', '..ssssssss..', '..sssmmsss..', '...ssssss...', '....ssss....', '..rrrwwrrr..', '.rrrrwwrrrr.'];
  function portrait(name, mood = '') {
    let f = FACES[name];
    if (!f) {
      const n = S.hash32(...[...name].map((c) => c.charCodeAt(0))), pick = (a) => a[n % a.length];
      f = [PLAIN, { h: pick(['#241a22', '#4a2f1f', '#6b6460', '#39241c']), s: pick(['#f0cba4', '#dba877', '#ecd0ad']), r: pick(['#8a3b32', '#3b6e8a', '#6a7d35', '#7a5a9a', '#b07a2e']), w: '#f0e6cf', bg: pick(['#2c3350', '#3f4a2a', '#5b2a2a']) }];
    }
    const [rows, pal] = f, C = { e: '#23201f', m: '#a8443a', ...pal };
    let s = `<rect width="12" height="12" fill="${pal.bg}"/>`;
    const px = (x, y, c) => `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${c}"/>`;
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') s += px(x, y, C[ch]); }));
    const my = rows.findIndex((r) => r.includes('mm')), mx = rows[my].indexOf('mm');
    if (mood) s += px(mx - 1, my + (mood === 'glad' ? -1 : 1), C.m) + px(mx + 2, my + (mood === 'glad' ? -1 : 1), C.m);
    return `<svg class="face" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${s}</svg>`;
  }

  function coinStack(n) {
    // One disc for 25 coin, up to three stacks; the number says the rest.
    const discs = Math.max(n > 0 ? 1 : 0, Math.min(24, Math.round(n / 25))), per = 8;
    let s = '';
    for (let i = 0; i < discs; i++) {
      const x = 2 + Math.floor(i / per) * 13, y = 25 - (i % per) * 2.9;
      s += `<ellipse cx="${x + 5.5}" cy="${y + 1.7}" rx="5.5" ry="2.3" fill="#8a5a16"/><ellipse cx="${x + 5.5}" cy="${y}" rx="5.5" ry="2.3" fill="${(i % per) === Math.min(per, discs - Math.floor(i / per) * per) - 1 ? '#ffe08a' : '#e8b440'}"/>`;
    }
    const w = 4 + Math.ceil(discs / per) * 13;
    return `<svg class="coins" viewBox="0 0 ${w} 30" style="width:${w * 0.74}px" aria-hidden="true">${s}</svg>`;
  }

  // ------------------------------------------------------------------ sound: a few synthesised clacks

  let audio = null;
  function noise(freq, len, gain, when = 0) {
    if (!audio) return;
    const n = Math.ceil(audio.sampleRate * len), buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 6;
    const src = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 3; g.gain.value = gain;
    src.connect(f).connect(g).connect(audio.destination);
    src.start(audio.currentTime + when);
  }
  function tone(freq, len, gain, when = 0, type = 'sine') {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + when;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
  }
  const SOUNDS = {
    clack: () => { noise(2300, 0.05, 1.1); noise(900, 0.05, 0.6); },
    call: () => { noise(2000, 0.05, 1.2); noise(1700, 0.05, 1.1, 0.06); tone(196, 0.3, 0.2, 0.02, 'triangle'); },
    draw: () => noise(3200, 0.03, 0.4),
    coin: () => [0, 0.07, 0.15, 0.21].forEach((t, i) => tone(2100 + i * 260, 0.18, 0.05, t, 'triangle')),
    win: () => { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.7, 0.11, i * 0.09, 'triangle')); tone(98, 1.6, 0.25, 0); },
    lose: () => { tone(220, 0.5, 0.12, 0, 'triangle'); tone(185, 0.8, 0.12, 0.18, 'triangle'); },
    your: () => tone(660, 0.12, 0.05, 0, 'triangle'),
  };
  function play(name) {
    if (!ui.sound) return;
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    SOUNDS[name]();
  }

  // ------------------------------------------------------------------ the evening

  /** A little life outside, so there is always something new to talk about. Seen by one person at the table. */
  function stirVillage() {
    const st = ui.village, id = (n) => S.findPerson(st, n), seated = ui.people.filter((p) => p !== st.playerId);
    const NEWS = [
      { type: 'place_damaged', actorId: id('Tian Er'), place: 'barn', severity: 2 },
      { type: 'monster_slain', actorId: id('Captain Yue Feng'), what: 'a slime the size of an ox' },
      { type: 'place_repaired', actorId: id('Mu Jiang'), place: 'teahouse' },
      { type: 'place_damaged', actorId: id('Shi Tou'), place: 'bunkhouse', severity: 2 },
      { type: 'monster_slain', actorId: id('Luo Gang'), what: 'two goblins with one spear' },
      { type: 'place_damaged', actorId: id('Tie Dachui'), place: 'forge', severity: 1 },
      { type: 'place_repaired', actorId: id('Zhu Ping'), place: 'bakery' },
      { type: 'monster_slain', actorId: id('Han Shan'), what: 'a cave bat, by accident' },
    ];
    const ev = NEWS[S.hash32(ui.seed, ui.hands, 77) % NEWS.length], w = seated[S.hash32(ui.seed, ui.hands, 5) % seated.length];
    if (st.people[ev.actorId].alive && !seated.includes(ev.actorId)) S.applyWorldEvent(st, { ...ev, witnesses: [w] });
    S.drainEffects(st);
  }

  function newEvening() {
    ui.epoch++;
    ui.seed ||= 1 + Math.floor(Math.random() * 99999);
    ui.village = S.createVillage(ui.seed);
    S.advanceDays(ui.village, 4);
    S.positionPeople(ui.village);
    S.drainEffects(ui.village);
    ui.people = [ui.village.playerId, ...M.personIds(ui.village, REGULARS)];
    // A purse that can pay for the biggest hand. Set once, before the first tile: from here on coin only changes hands.
    for (const p of ui.village.people) p.coin = PURSE;
    Object.assign(ui, { log: [], bubbles: {}, mood: {}, sheet: null, hands: 0, tables: 0, last: null, sel: null, newsTurn: -99, busy: false });
    ui.start = ui.people.map((p) => ui.village.people[p].coin);
    sit(0);
    note('You pull up a stool at the Drunken Crane.');
    dealHand();
  }

  function sit(dealer, passed = 0) {
    const st = ui.village;
    ui.table = M.createTable({
      seed: S.hash32(ui.seed, ui.tables++) | 0, stake: ui.stake, dealer, passed,
      seats: ui.people.map((id) => M.personaOf(st, id)),
      social: M.createSocialPort(st, { people: ui.people }),
    });
  }

  /** A villager who cannot cover the stake goes home, and somebody else takes the stool. */
  function refillSeats() {
    if (M.gameOver(ui.table.match)) return;
    const st = ui.village, broke = M.SEATS.filter((s) => s !== YOU && ui.table.match.seats[s].coin < ui.stake);
    if (broke.length === 0) return;
    for (const s of broke) {
      const next = st.people.filter((p) => p.alive && !p.isPlayer && !ui.people.includes(p.id) && p.coin >= ui.stake * 12 && !['Elder Bai Songhe'].includes(p.name)).sort((a, b) => b.sliders.boldness + b.sliders.greed - a.sliders.boldness - a.sliders.greed)[0];
      if (!next) return;
      note(`${st.people[ui.people[s]].name} goes home with empty pockets. ${next.name} takes the stool.`);
      ui.people[s] = next.id;
      ui.start[s] = next.coin;
      delete ui.mood[s];
    }
    // The game goes on where it was, with the new face in the old seat.
    const m = ui.table.match, on = m.result.dealPasses ? 1 : 0;
    sit(M.nextSeat(m.dealer, on), m.passed + on);
  }

  function dealHand() {
    refillSeats();
    if (!M.canDeal(ui.table)) { ui.sheet = 'end'; render(); return; }
    ui.sheet = null; ui.last = null; ui.sel = null; ui.mood = {}; ui.over = false;
    if (ui.hands > 0) stirVillage();
    ui.hands++;
    ui.newsTurn = -99;
    const beat = M.deal(ui.table);
    ui.log.push({ kind: 'hand', text: `Hand ${ui.hands} \u00b7 ${roundText()}` });
    void run(beat);
  }

  const windOf = (s) => M.seatWind(ui.table.match.dealer, s);
  /** "East round, deal 2 of 4". */
  const roundText = () => {
    const m = ui.table.match;
    return `${M.WINDS[M.roundWind(m)]} round, deal ${(m.passed % 4) + 1} of 4`;
  };
  /** Do these bonus tiles earn this seat anything? */
  function scoringBonus(s) {
    const kinds = ui.table.match.seats[s].bonus.map(M.kindOf), w = windOf(s), flowers = kinds.filter((k) => !M.isSeason(k)).length;
    return kinds.map((k) => M.bonusNumber(k) === w + 1 || (M.isSeason(k) ? kinds.length - flowers : flowers) === 4);
  }

  /** For the gallery: play on at once, without showing anything, until `stop()` is true on your move. */
  function skipTo(stop, style) {
    ui.epoch++;
    const t = ui.table, take = (beat) => {
      record(beat);
      for (const l of beat.lines) ui.log.push({ kind: 'say', name: t.seats[l.seat].name, text: l.text, cue: l.cue });
      for (const e of beat.events) if (e.type === 'discard') ui.last = e.tile; else if (e.type !== 'draw' && e.type !== 'bonus') ui.last = null;
    };
    let found = false;
    while (!found) {
      if (t.match.phase === 'over') {
        if (!M.canDeal(t)) break;
        const beat = M.deal(t);
        ui.log.push({ kind: 'hand', text: `Hand ${++ui.hands} \u00b7 ${roundText()}` });
        take(beat);
      }
      for (let b = M.step(t); b; b = M.step(t)) take(b);
      if (M.waitingFor(t) === null) continue;
      if (stop()) found = true; else take(M.play(t, M.chooseMove(view(), style, { rng: t.match.turnNo })));
    }
    Object.assign(ui, { busy: false, over: false, sheet: null, sel: null, bubbles: {}, newsTurn: -99 });
    render();
    return found;
  }

  /** Show one beat, then let the villagers act until it is your move or the hand is over. */
  async function run(first) {
    ui.busy = true;
    const mine = ui.epoch;
    if (first) await show(first);
    for (;;) {
      if (mine !== ui.epoch) return;
      const beat = M.step(ui.table);
      if (beat) { await show(beat); continue; }
      break;
    }
    ui.busy = false;
    render();
    if (ui.table.match.phase === 'over') finishHand();
    else {
      play('your');
      ui.nudged = false;
      const turn = ui.table.match.log.length;
      setTimeout(() => {
        if (mine === ui.epoch && !ui.nudged && ui.table.match.log.length === turn && ui.table.match.phase !== 'over') { ui.nudged = true; talk(M.nudge(ui.table)); }
      }, 28000);
    }
  }

  function move(m) {
    if (ui.busy || M.waitingFor(ui.table) === null) return;
    ui.sel = null;
    void run(M.play(ui.table, m));
  }

  const view = () => M.viewFor(ui.table.match, YOU);
  const nameOf = (s) => (s === YOU ? 'You' : ui.table.seats[s].name);
  const shortOf = (s) => (s === YOU ? 'you' : ui.table.seats[s].short);

  // ------------------------------------------------------------------ showing a beat

  const plate = (s) => document.querySelector(`.seat.${POS[s]} .who`);
  function rects() {
    const out = new Map();
    document.querySelectorAll('[data-t]').forEach((el) => out.set(el.dataset.t, el.getBoundingClientRect()));
    return out;
  }

  /** Slide every tile from where it was to where it is now; new ones fly in from their player or the wall. */
  function slide(before, events) {
    if (calm) return;
    const from = {};
    for (const e of events) {
      if (e.type === 'discard') from[e.tile] = plate(e.seat);
      if (e.type === 'bonus' || (e.type === 'draw' && e.seat === YOU)) from[e.tile] = $('wall');
    }
    const sec = Math.min(320, SPEEDS[ui.speed][1] * 0.42);
    document.querySelectorAll('[data-t]').forEach((el) => {
      const was = before.get(el.dataset.t) ?? from[el.dataset.t]?.getBoundingClientRect();
      if (!was) return;
      const now = el.getBoundingClientRect(), dx = was.left + was.width / 2 - now.left - now.width / 2, dy = was.top + was.height / 2 - now.top - now.height / 2;
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      const far = Math.hypot(dx, dy) > 60;
      el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${far ? Math.max(0.6, Math.min(1.8, was.width / now.width)) : 1})`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: far ? sec : 170, easing: 'cubic-bezier(.2,.9,.3,1.06)' });
    });
  }

  function splash(call, seat, sub) {
    const el = document.createElement('div');
    el.className = `splash ${POS[seat]} ${call}`;
    el.innerHTML = `${brush(M.CALL_GLYPH[call])}<b>${{ chow: 'Chow!', pong: 'Pong!', kong: 'Kong!', hu: 'Hu!' }[call]}</b>${sub ? `<i>${esc(sub)}</i>` : ''}`;
    $('fx').append(el);
    setTimeout(() => el.remove(), call === 'hu' ? 1900 : 1150);
  }

  function flyCoins(transfers) {
    if (calm) return;
    for (const t of transfers) {
      const a = plate(t.from)?.getBoundingClientRect(), b = plate(t.to)?.getBoundingClientRect();
      if (!a || !b) continue;
      for (let i = 0; i < Math.min(12, t.amount); i++) {
        const c = document.createElement('div');
        c.className = 'fly';
        $('fx').append(c);
        const jx = (i % 4) * 9 - 14, jy = Math.floor(i / 4) * 8 - 8;
        c.animate([
          { transform: `translate(${a.left + a.width / 2 + jx}px,${a.top + a.height / 2 + jy}px)`, opacity: 0 }, { opacity: 1, offset: 0.12 },
          { transform: `translate(${(a.left + b.left) / 2 + a.width / 2}px,${(a.top + b.top) / 2 - 30}px)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${b.left + b.width / 2 + jx}px,${b.top + b.height / 2 + jy}px)`, opacity: 0.2 },
        ], { duration: 780, delay: i * 45, easing: 'ease-in-out', fill: 'both' }).onfinish = () => c.remove();
      }
    }
  }

  const note = (text, cls = '') => ui.log.push({ kind: 'note', text, cls });

  /** Write what happened into the table talk. */
  function record(beat) {
    for (const s of M.SEATS) {
      const laid = beat.events.filter((e) => e.type === 'bonus' && e.seat === s).map((e) => M.kindOf(e.tile));
      if (laid.length > 0) note(`${nameOf(s)} ${s === YOU ? 'lay' : 'lays'} out ${laid.map((k) => `${M.tileName(k)} (${M.bonusNumber(k)})`).join(', ')}.`);
    }
    for (const e of beat.events) {
      if (e.type === 'chow' || e.type === 'pong' || e.type === 'kong') note(`${nameOf(e.seat)} ${e.seat === YOU ? 'call' : 'calls'} ${e.type[0].toUpperCase()}${e.type.slice(1)}: ${e.type === 'chow' ? M.kindsText([e.meld.kind, e.meld.kind + 1, e.meld.kind + 2]) : M.tileName(e.meld.kind)}`);
      if (e.type === 'over' && e.result.winner === null) note(`The wall is empty. Nobody pays, and ${ui.table.match.dealer === YOU ? 'you deal' : `${nameOf(ui.table.match.dealer)} deals`} again.`);
    }
  }

  function talk(beat) {
    const mine = ui.epoch;
    const seats = beat.lines.map((l) => ui.table.seats[l.seat]);
    beat.lines.forEach((l, i) => setTimeout(() => {
      if (mine !== ui.epoch) return;
      const until = Date.now() + 2300 + l.text.length * 42;
      ui.bubbles[l.seat] = { text: l.text, until, cue: l.cue };
      ui.log.push({ kind: 'say', name: seats[i].name, text: l.text, cue: l.cue });
      renderTalk();
      setTimeout(() => { if (ui.bubbles[l.seat]?.until === until) { delete ui.bubbles[l.seat]; renderTalk(); } }, until - Date.now());
    }, i * 1150));
    for (const t of beat.ties) {
      const d = Object.values(t.delta).reduce((a, b) => a + (b ?? 0), 0);
      if (Math.abs(d) >= 2) note(`${ui.table.seats[t.from].short} ${d > 0 ? 'thinks better of' : 'cools toward'} ${shortOf(t.to)}: \u201c${t.why}\u201d`, d > 0 ? 'good' : 'bad');
    }
  }

  async function show(beat) {
    const before = rects(), mine = ui.epoch;
    let wait = SPEEDS[ui.speed][1], sound = null;
    record(beat);
    for (const e of beat.events) {
      if (e.type === 'discard') { ui.last = e.tile; sound = 'clack'; } else if (e.type === 'bonus') sound ??= 'draw';
      else if (e.type === 'chow' || e.type === 'pong' || e.type === 'kong') {
        ui.last = null; sound = 'call'; wait *= 1.5;
        splash(e.type, e.seat);
      } else if (e.type === 'deal') { sound = 'call'; wait *= 1.1; } else if (e.type === 'draw' && e.seat === YOU && !sound) sound = 'draw';
      else if (e.type === 'over') {
        const r = e.result;
        wait = 2100;
        if (r.winner !== null) {
          splash('hu', r.winner, `${r.score.faan} faan`);
          sound = r.winner === YOU ? 'win' : r.loser === YOU ? 'lose' : 'call';
          ui.mood[r.winner] = 'glad';
          for (const t of r.transfers) ui.mood[t.from] = 'sour';
          setTimeout(() => { if (mine === ui.epoch) { flyCoins(r.transfers); play('coin'); } }, 700);
        } else for (const s of M.SEATS) ui.mood[s] = r.ready.some((x) => x.seat === s) ? 'glad' : 'sour';
      }
    }
    if (sound) play(sound);
    render();
    slide(before, beat.events);
    talk(beat);
    renderTalk();
    await sleep(wait);
  }

  function finishHand() {
    ui.over = true;
    ui.sheet = 'score';
    const r = ui.table.match.result;
    if (r.winner !== null) note(`${nameOf(r.winner)} ${r.winner === YOU ? 'win' : 'wins'} ${r.delta[r.winner]} coin with ${r.score.lines.map((l) => l.name).join(', ')}.`, r.winner === YOU ? 'good' : '');
    render();
  }

  // ------------------------------------------------------------------ drawing the table

  function meldHtml(d, owner) {
    return `<span class="meld" title="${d.type === 'chow' ? 'Chow' : d.type === 'pong' ? 'Pong' : d.from === null ? 'Concealed Kong' : 'Kong'}${d.from !== null ? `, from ${esc(shortOf(d.from))}` : ''}">${d.tiles.map((t) => face(M.kindOf(t), t === d.claimed ? 'claimed' : '', `data-t="${t}"`)).join('')}</span>`;
  }

  const HEART = (v) => (v >= 40 ? ['\u2665\u2665', 'good', 'Fond of you'] : v >= 12 ? ['\u2665', 'good', 'Likes you'] : v <= -40 ? ['\u2716\u2716', 'bad', 'Cannot stand you'] : v <= -8 ? ['\u2716', 'bad', 'Sore at you'] : null);

  function seatHtml(s) {
    const m = ui.table.match, p = ui.table.seats[s], st = m.seats[s];
    const active = m.phase === 'act' && m.turn === s, delta = m.result ? m.result.delta[s] : 0;
    const tie = s === YOU ? null : HEART(S.peekTie(ui.village, ui.people[s], ui.village.playerId).affection);
    return `<div class="who${active ? ' active' : ''}">
        ${portrait(s === YOU ? 'You' : p.name, ui.mood[s])}
        <div class="id"><b>${s === YOU ? 'You' : p.name.endsWith(p.short) ? `<span class="wide">${esc(p.name.slice(0, -p.short.length))}</span>${esc(p.short)}` : esc(p.name)}</b><small>${s === YOU ? 'Wandering Cultivator' : esc(M.styleName(p.sliders))}${tie ? ` <i class="${tie[1]}" title="${tie[2]}">${tie[0]}</i>` : ''}</small>
        <span class="purse">${coinStack(st.coin)}<b>${st.coin}</b>${delta ? `<em class="${delta > 0 ? 'good' : 'bad'}">${delta > 0 ? '+' : ''}${delta}</em>` : ''}</span></div>
        <span class="wind${m.dealer === s ? ' east' : ''}" title="Seat wind: ${M.WINDS[windOf(s)]}${m.dealer === s ? ', the dealer. Moves first, and keeps the deal until somebody else wins' : ''}. Flower and season ${windOf(s) + 1} belong here">${brush(M.tileHanzi(M.EAST + windOf(s)))}${M.WINDS[windOf(s)]}</span>
      </div>`;
  }

  function bonusHtml(s) {
    const st = ui.table.match.seats[s], good = scoringBonus(s);
    return st.bonus.length === 0 ? '' : `<div class="bonus">${st.bonus.map((x, i) => face(M.kindOf(x), good[i] ? 'own' : '', `data-t="${x}"`)).join('')}</div>`;
  }

  function render() {
    acts = [];
    const t = ui.table;
    document.body.classList.toggle('playing', !!t);
    renderTop();
    if (!t) { renderSheet(); return; }
    const m = t.match, v = view(), mine = !ui.busy && M.waitingFor(t) !== null, myTurn = mine && m.phase === 'act';
    const over = m.phase === 'over';

    for (const s of [1, 2, 3]) {
      const st = m.seats[s];
      const rack = over ? `<span class="backs open">${st.hand.map((x) => face(M.kindOf(x))).join('')}</span>` : backs(st.hand.length);
      document.querySelector(`.seat.${POS[s]} .inner`).innerHTML = `${seatHtml(s)}${bonusHtml(s)}<div class="rack">${rack}</div><div class="melds">${st.melds.map((d) => meldHtml(d, s)).join('')}</div>`;
    }
    for (const s of M.SEATS) document.querySelector(`.pond.${POS[s]}`).innerHTML = m.seats[s].discards.map((x) => face(M.kindOf(x), x === ui.last ? 'last' : '', `data-t="${x}"`)).join('');
    const dir = m.phase === 'over' ? '' : POS[m.offer ? m.offer.from : m.turn];
    $('wall').className = dir;
    $('wall').innerHTML = `<span title="Round wind: a triplet of it is worth a faan to everyone">${brush(M.tileHanzi(M.EAST + M.roundWind(m)))}${M.WINDS[M.roundWind(m)]} round</span><b>${m.wall.length}</b><small>tiles left</small>`;

    // ---- your side
    const hint = ui.hints && mine ? (m.phase === 'claim' ? M.claimAdvice(v) : M.hintFor(v)) : null;
    const rest = ui.hints && !over ? (m.phase === 'claim' || !mine ? M.hintFor({ ...v, hand: v.hand.length % 3 === 2 && v.drawn !== null ? v.hand.filter((x) => x !== v.drawn) : v.hand, legal: [] }) : hint) : null;
    const hand = m.seats[YOU].hand.filter((x) => x !== (m.turn === YOU ? m.drawn : null) || over), drawn = !over && m.turn === YOU ? m.drawn : null;
    const tileBtn = (x, cls = '') => {
      const k = M.kindOf(x), c = [cls];
      if (myTurn) c.push('can');
      if (ui.sel === x) c.push('sel');
      if (hint && myTurn && k === hint.discard) c.push('advise');
      if (hint && myTurn && hint.readyDiscards?.includes(k)) c.push('readyup');
      const dot = ui.hints && myTurn ? `<i class="dot ${M.safetyOf(v, k)}"></i>` : '';
      return `<button class="hand-tile ${c.join(' ')}" data-t="${x}" ${myTurn ? act((e) => pick(x, e)) : 'tabindex="-1"'} aria-label="${myTurn ? 'Throw ' : ''}${M.tileName(k)}">${face(k)}${dot}</button>`;
    };
    const s0 = document.querySelector('.seat.south .inner');
    s0.innerHTML = `<div class="plate">${bonusHtml(YOU)}${seatHtml(YOU)}</div><div class="mine"><div class="melds">${m.seats[YOU].melds.map((d) => meldHtml(d, YOU)).join('')}</div>
      <div class="hand">${hand.map((x) => tileBtn(x)).join('')}${drawn !== null ? tileBtn(drawn, 'drawn') : ''}</div></div>`;

    // ---- the action bar
    let bar = '';
    if (mine) {
      const key = { hu: 'H', pong: 'P', kong: 'K', chow: 'C', pass: 'Esc' };
      const best = hint && m.phase === 'claim' ? hint.move : null;
      const btn = (mv, label, kinds) => `<button class="call ${mv.type}${best && M.sameMove(best, mv) ? ' best' : ''}" ${act(() => move(mv))}>${mv.type === 'pass' ? '' : brush(M.CALL_GLYPH[mv.type])}<span>${label}</span>${kinds ? `<span class="mini">${kinds.map((k) => face(k)).join('')}</span>` : ''}<kbd>${key[mv.type]}</kbd></button>`;
      const special = v.legal.filter((x) => x.type !== 'discard');
      const offered = m.offer ? M.kindOf(m.offer.tile) : null;
      if (m.phase === 'claim') bar += `<span class="ask">${face(offered)}<span><b>${esc(nameOf(m.offer.from))}</b> ${{ added: 'adds a fourth', concealed: 'hides a Kong of' }[m.offer.robbing] ?? 'throws'} ${M.tileName(offered)}</span></span>`;
      else if (special.length === 0) bar += `<span class="ask yours"><b>Your turn.</b> ${v.score ? `Complete, but only ${v.score.faan} faan: you need ${M.MIN_FAAN} to win.` : 'Throw a tile.'}</span>`;
      bar += special.map((mv) => (mv.type === 'hu' ? btn(mv, `HU! <small>${v.score.faan} faan</small>`) : mv.type === 'pong' ? btn(mv, 'Pong!', [offered, offered, offered]) : mv.type === 'kong' ? btn(mv, 'Kong!', [mv.kind, mv.kind, mv.kind, mv.kind]) : mv.type === 'chow' ? btn(mv, 'Chow!', M.chowKinds(mv.low)) : btn(mv, 'Pass'))).join('');
    } else if (!over) bar = `<span class="ask wait">${m.phase === 'act' ? `${esc(nameOf(m.turn))} ${m.turn === YOU ? 'are' : 'is'} thinking` : 'Any takers?'}<i class="dots"></i></span>`;
    $('bar').innerHTML = bar;
    $('bar').classList.toggle('hot', mine && m.phase === 'claim');

    // ---- the hint strip
    const worth = (x) => (x.onDiscard >= M.MIN_FAAN ? `${x.onDiscard} faan` : x.onDraw >= M.MIN_FAAN ? 'draw only' : `only ${x.onDiscard} faan`);
    const waitsHtml = (w) => w.map((x) => `<span class="wait${x.left === 0 || x.onDraw < M.MIN_FAAN ? ' gone' : ''}" title="${M.tileName(x.kind)}: ${x.left} not seen yet. ${x.onDiscard} faan if thrown, ${x.onDraw} if you draw it">${face(x.kind)}<small>${x.left} left<br>${worth(x)}</small></span>`).join('');
    const main = hint ?? rest;
    $('hint').innerHTML = !ui.hints || over || !main ? '' : `<span class="lamp">${rest?.waits.some((x) => x.onDraw >= M.MIN_FAAN) ? '\u2605' : '\u2606'}</span><span class="t">${esc(main.text)}${main.goal ? `<small><b>Aim for</b> ${esc(main.goal)}</small>` : ''}</span>${(rest?.waits.length ? waitsHtml(rest.waits) : '')}`;
    renderSide();
    renderSheet();
    renderTalk();
  }

  function pick(tile, e) {
    // A mouse click throws at once. A finger selects first, so nothing is thrown by accident.
    if (e?.pointerType === 'touch' && ui.sel !== tile) { ui.sel = tile; render(); return; }
    move({ type: 'discard', tile });
  }

  function renderTop() {
    const t = ui.table;
    $('top').innerHTML = `<div class="brand">${brush('中')}<div><b>Drunken Crane Mahjong</b><small>${t ? `${roundText()} \u00b7 hand ${ui.hands} \u00b7 stake ${ui.stake} coin \u00b7 table no. ${ui.seed}` : 'The Inn, after dark'}</small></div></div>
      <nav>
        <button class="${ui.hints ? 'on' : ''}" aria-pressed="${ui.hints}" title="Suggested throws, waiting tiles and danger lights" ${act(() => { ui.hints = !ui.hints; render(); })}>Hints</button>
        <button title="How fast the villagers play" ${act(() => { ui.speed = (ui.speed + 1) % SPEEDS.length; render(); })}>${SPEEDS[ui.speed][0]}</button>
        <button class="${ui.sound ? 'on' : ''}" aria-pressed="${ui.sound}" ${act(() => { ui.sound = !ui.sound; render(); })}>Sound</button>
        <button ${act(() => { ui.sheet = ui.sheet === 'rules' ? (ui.over ? 'score' : null) : 'rules'; render(); })}>Rules<span class="wide"> &amp; Faan</span></button>
        <button ${act(() => { ui.sheet = 'open'; render(); })}>New<span class="wide"> table</span></button>
      </nav>`;
  }

  // ------------------------------------------------------------------ talk

  function renderTalk() {
    for (const s of [1, 2, 3]) {
      const b = ui.bubbles[s], el = document.querySelector(`.seat.${POS[s]} .bubble`);
      if (b && el.dataset.text !== b.text) { el.textContent = b.text; el.dataset.text = b.text; el.className = `bubble show ${b.cue}`; }
      else if (!b && el.dataset.text) { el.dataset.text = ''; el.className = 'bubble'; }
    }
    if (ui.tab === 'talk') renderLog();
  }

  function logHtml() {
    return ui.log.slice(-90).map((l) => (l.kind === 'hand' ? `<h4>${esc(l.text)}</h4>` : l.kind === 'note' ? `<p class="note ${l.cls ?? ''}">${esc(l.text)}</p>`
      : `<div class="say ${l.cue}">${portrait(l.name)}<p><b>${esc(l.name)}</b>${esc(l.text)}</p></div>`)).join('');
  }
  function renderLog() {
    const el = $('sidebody');
    if (el.dataset.n === String(ui.log.length) && el.dataset.tab === 'talk') return;
    el.innerHTML = logHtml();
    el.dataset.n = String(ui.log.length);
    el.dataset.tab = 'talk';
    el.scrollTop = el.scrollHeight;
  }

  function faanTable() {
    return `<table class="fans">${Object.entries(M.FAAN_GROUPS).map(([group, title]) => `<tbody><tr><th colspan="3">${esc(title)}</th></tr>${M.FAAN_TABLE.filter((r) => r.group === group).map((r) => `<tr><td class="han">${r.hanzi}</td><td><b>${esc(r.name)}</b><small>${esc(r.about)}</small></td><td class="n">${r.faan}</td></tr>`).join('')}</tbody>`).join('')}</table>`;
  }

  /** What every hand costs at the stake being played for. */
  function payTable() {
    const u = ui.table?.match.stake ?? ui.stake, rows = [];
    for (let f = M.MIN_FAAN; f <= M.MAX_FAAN; f++) {
      const d = M.priceOf(f, false), z = M.priceOf(f, true);
      rows.push(`<tr><td><b>${f}${f === M.MAX_FAAN ? '+' : ''}</b></td><td>${d.discarder * u}</td><td>${d.others * u}</td><td class="sumcol">${d.total * u}</td><td>${z.others * u}</td><td class="sumcol">${z.total * u}</td></tr>`);
    }
    return `<table class="payouts"><thead><tr><th rowspan="2">Faan</th><th colspan="3">Won on a discard</th><th colspan="2">Self-drawn</th></tr><tr><th>Thrower</th><th>Others, each</th><th>Winner gets</th><th>All three, each</th><th>Winner gets</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <p class="note">In coin, at a stake of ${u}. Every faan doubles it, up to ten. Nobody pays more than their purse holds.</p>`;
  }

  function peopleHtml() {
    const me = ui.village.playerId;
    return [1, 2, 3].map((s) => {
      const p = ui.village.people[ui.people[s]], tie = S.peekTie(ui.village, p.id, me), style = M.styleOf(p.sliders);
      const bar = (label, v, signed) => `<div class="meter"><span>${label}</span><i><u class="${signed && v < 0 ? 'neg' : ''}" style="${signed ? `left:${v < 0 ? 50 + v / 2 : 50}%;width:${Math.abs(v) / 2}%` : `width:${v}%`}"></u></i><em>${signed && v > 0 ? '+' : ''}${Math.round(v)}</em></div>`;
      return `<section class="person"><header>${portrait(p.name)}<div><b>${esc(p.name)}</b><small>${esc(p.role)} \u00b7 ${esc(S.VOICE_BLURB?.[p.voice] ?? p.voice)}</small></div></header>
        <h5>Toward you</h5>${bar('Affection', tie.affection, true)}${bar('Trust', tie.trust, true)}${bar('Respect', tie.respect, true)}
        <h5>At the table: ${esc(M.styleName(p.sliders).toLowerCase())}</h5>${bar('Ambition', style.ambition * 100)}${bar('Aggression', style.aggression * 100)}${bar('Caution', style.caution * 100)}${bar('Reading', style.reading * 100)}</section>`;
    }).join('');
  }

  function renderSide() {
    const TABS = [['talk', 'Table talk'], ['people', 'People'], ['fans', 'Faan']];
    $('tabs').innerHTML = TABS.map(([id, name]) => `<button role="tab" aria-selected="${ui.tab === id}" ${act(() => { ui.tab = id; $('sidebody').dataset.n = ''; render(); })}>${name}</button>`).join('');
    const el = $('sidebody');
    if (ui.tab === 'fans') { if (el.dataset.tab !== 'fans') { el.innerHTML = `${faanTable()}<h4>Payouts</h4>${payTable()}`; el.scrollTop = 0; } el.dataset.tab = 'fans'; }
    else if (ui.tab === 'people') { el.innerHTML = peopleHtml(); el.dataset.tab = 'people'; }
    const m = ui.table.match, ready = m.phase !== 'over' && m.turnNo - ui.newsTurn >= 10;
    $('ask').innerHTML = `<button ${ready ? '' : 'disabled'} title="They only share what they really know, and only if they trust you enough" ${act(() => {
      ui.newsTurn = ui.table.match.turnNo;
      talk(M.askNews(ui.table));
      render();
    })}>\u201cAny news tonight?\u201d</button>`;
  }

  // ------------------------------------------------------------------ sheets

  const row = (kinds, cls = '') => `<span class="show ${cls}">${kinds.map((k) => face(k)).join('')}</span>`;
  const K = (t) => M.parseKinds(t);

  function rulesHtml() {
    const TABS = [['play', 'How to play'], ['faan', 'Faan'], ['pay', 'Payouts']];
    const body = {
      play: () => `<p>Collect <b>four sets and a pair</b> worth at least <b>three faan</b>. Each turn you draw a tile and throw one away. First to finish calls <b>Hu</b>.</p>
      <div class="example">${row(K('234D'))}${row(K('777D'))}${row(K('456D'))}${row(K('RRR'))}${row(K('99D'))}</div>
      <p class="under">Mixed One Suit 3 + Dragon Triplet 1 = <b>4 faan</b>, before flowers and how you won.</p>
      <div class="cols"><dl>
        <dt>Chow</dt><dd>Three in a row, one suit. Only from the player before you, on your left. To win, you may take the tile from anyone.</dd>
        <dt>Pong</dt><dd>Three the same. Take it from anyone.</dd>
        <dt>Kong</dt><dd>All four the same. Counts as one set, and you draw a replacement from the back of the wall. Not possible once the wall is empty.</dd>
        <dt>Hu</dt><dd>You win. Beats Pong and Kong, which beat Chow. If two people want the same tile to win, the next in turn gets it. You may pass on a win whenever you like.</dd>
        <dt>Not a win</dt><dd>Seven pairs, a set of flowers and seasons, or anything under three faan. The one odd shape that wins is Thirteen Orphans.</dd>
      </dl><dl>
        <dt>Flowers</dt><dd>Flowers and seasons go straight on the table and you draw a replacement. Number 1 belongs to East, 2 South, 3 West, 4 North. ${row(K('1F 2F 3F 4F 1S 2S 3S 4S'), 'small')}</dd>
        <dt>Winds</dt><dd>The dealer is East, then South, West and North, in the order you play. Each round has a wind too, shown in the middle.</dd>
        <dt>The deal</dt><dd>The dealer keeps the deal by winning or on an empty wall. It passes on only when somebody else wins. Four deals make a round, four rounds make a game.</dd>
        <dt>Empty wall</dt><dd>All 144 tiles are played. If nobody wins, nobody pays. The very last discard can only be taken to win.</dd>
        <dt>Payment</dt><dd>Everyone pays the winner. Whoever threw the winning tile pays double. If you draw it yourself, all three pay double.</dd>
      </dl></div>
      <p>Coloured dots show how risky a throw looks: <i class="dot safe"></i> safe, <i class="dot fair"></i> fair, <i class="dot risky"></i> risky. Watch the faces, too. Hotheads give themselves away. Sly ones <em>pretend</em> to.</p>
      <p class="keys"><kbd>\u2190</kbd> <kbd>\u2192</kbd> choose a tile, <kbd>Enter</kbd> throw, <kbd>H</kbd> <kbd>P</kbd> <kbd>K</kbd> <kbd>C</kbd> call, <kbd>Esc</kbd> pass</p>`,
      faan: () => `<p>You need <b>${M.MIN_FAAN} faan</b> to win, and everything below counts toward it. Counting stops at <b>${M.MAX_FAAN}</b>.</p>${faanTable()}`,
      pay: () => payTable(),
    };
    return `<h2>House rules</h2><div class="rtabs" role="tablist">${TABS.map(([id, name]) => `<button role="tab" aria-selected="${ui.rules === id}" ${act(() => { ui.rules = id; render(); })}>${name}</button>`).join('')}</div>${body[ui.rules]()}`;
  }

  function openHtml() {
    const stakes = [1, 2, 4];
    return `<div class="open"><div class="crest">${brush('中')}</div><h1>Drunken Crane Mahjong</h1>
      <p class="lede">The last soup is served, the lanterns are low, and there is one empty stool at Madam Hu\u2019s table.</p>
      <div class="cast">${REGULARS.map((n) => { const p = S.VILLAGE_CAST.find((x) => x.name === n), [g, h, b, w, c] = p.sliders; return `<div>${portrait(n)}<b>${esc(n)}</b><small>${esc(p.role)}</small><em>${esc(M.styleName({ greed: g, honor: h, boldness: b, warmth: w, cunning: c }))}</em></div>`; }).join('')}</div>
      <div class="stakes" role="radiogroup" aria-label="Stake">${stakes.map((s) => `<button role="radio" aria-checked="${ui.stake === s}" ${act(() => { ui.stake = s; render(); })}><b>${s}</b> coin<small>${['a friendly game', 'worth sweating for', 'somebody goes home poor'][stakes.indexOf(s)]}</small></button>`).join('')}</div>
      <div class="go"><button class="primary" ${act(() => { ui.seed = 0; newEvening(); })}>Sit down</button><button ${act(() => { ui.sheet = 'rules'; render(); })}>How to play</button></div></div>`;
  }

  function scoreHtml() {
    const m = ui.table.match, r = m.result;
    const handRow = (s, win) => {
      const st = m.seats[s], tiles = st.hand.slice();
      if (win && r.winTile !== null) tiles.splice(tiles.indexOf(r.winTile), 1);
      return `<div class="laid">${st.melds.map((d) => `<span class="show">${d.tiles.map((x) => face(M.kindOf(x))).join('')}</span>`).join('')}<span class="show">${tiles.map((x) => face(M.kindOf(x))).join('')}</span>${win ? `<span class="show win">${face(M.kindOf(r.winTile))}</span>` : ''}${st.bonus.length ? `<span class="show flowers">${st.bonus.map((x) => face(M.kindOf(x))).join('')}</span>` : ''}</div>`;
    };
    const others = M.SEATS.filter((s) => s !== r.winner).map((s) => {
      const wait = r.ready.find((x) => x.seat === s);
      return `<div class="other"><b>${esc(nameOf(s))}</b>${handRow(s)}<small>${wait ? `ready for ${esc(M.kindsText(wait.waits))}` : 'not ready to win'}</small></div>`;
    }).join('');
    const pays = r.transfers.map((t) => `<li><span>${esc(nameOf(t.from))} ${t.from === YOU ? 'pay' : 'pays'} ${esc(shortOf(t.to))}${t.from === r.loser ? ' (double)' : ''}</span><b>${t.amount} coin</b>${t.amount < t.owed ? `<small>owed ${t.owed}, purse empty</small>` : ''}</li>`).join('');
    const quote = [...ui.log].reverse().find((l) => l.kind === 'say' && r.winner !== null && l.name === ui.table.seats[r.winner].name);
    const robbed = r.score?.lines.some((l) => l.id === 'robbed_kong');
    let head;
    if (r.winner === null) head = `<h2>An empty wall</h2><p class="lede">Nobody pays anything, and ${m.dealer === YOU ? 'you deal' : `${esc(nameOf(m.dealer))} deals`} again. ${r.ready.length === 0 ? 'Nobody was even close.' : r.ready.length === 1 ? 'One of you was a single tile away.' : `${['', '', 'Two', 'Three', 'All four'][r.ready.length]} of you were a single tile away.`}</p>`;
    else head = `<div class="winner">${portrait(r.winner === YOU ? 'You' : ui.table.seats[r.winner].name, 'glad')}<div><h2>${esc(nameOf(r.winner))} ${r.winner === YOU ? 'win' : 'wins'}!</h2><p>${r.selfDraw ? 'Drew the winning tile. Everyone pays.' : robbed ? `${esc(nameOf(r.loser))} had a Kong robbed and ${r.loser === YOU ? 'pay' : 'pays'} double.` : `${esc(nameOf(r.loser))} threw the winning tile and ${r.loser === YOU ? 'pay' : 'pays'} double.`}</p>${quote && r.winner !== YOU ? `<q>${esc(quote.text)}</q>` : ''}</div></div>${handRow(r.winner, true)}`;
    const lines = r.score ? `<div class="sheet"><table>${r.score.lines.map((l, i) => `<tr style="--i:${i}"><td class="han">${l.hanzi}</td><td>${esc(l.name)}${l.times > 1 ? ` \u00d7${l.times}` : ''}</td><td class="n">${l.faan} faan</td></tr>`).join('')}
      <tr class="sum" style="--i:${r.score.lines.length}"><td></td><td>${r.score.rawFaan > M.MAX_FAAN ? `${r.score.rawFaan} faan, capped at ${M.MAX_FAAN}` : `${r.score.faan} faan`}</td><td class="n">${M.priceOf(r.score.faan, r.selfDraw).total * m.stake} coin</td></tr></table>
      <ul class="pays">${pays}</ul></div>` : pays ? `<ul class="pays">${pays}</ul>` : '';
    return `${head}${lines}<details ${r.winner === null ? 'open' : ''}><summary>What everyone was holding</summary>${others}</details>
      <div class="go"><button class="primary" ${act(() => dealHand())}>${M.gameOver(m) ? 'Final standings' : m.seats[YOU].coin >= ui.stake ? 'Next hand' : 'Turn out your pockets'} <kbd>Enter</kbd></button><button ${act(() => { ui.sheet = 'end'; render(); })}>Call it a night</button></div>`;
  }

  function endHtml() {
    const rows = M.SEATS.map((s) => ({ s, coin: ui.table.match.seats[s].coin, net: ui.table.match.seats[s].coin - ui.start[s] })).sort((a, b) => b.net - a.net);
    const me = rows.find((x) => x.s === YOU).net;
    return `<h2>${me > 0 ? 'You walk out heavier' : me < 0 ? 'You walk out lighter' : 'You walk out even'}</h2>
      <p class="lede">${M.gameOver(ui.table.match) ? 'All four rounds played, ' : ''}${ui.hands} ${ui.hands === 1 ? 'hand' : 'hands'}${M.gameOver(ui.table.match) ? '' : ' played'}. ${me > 60 ? 'The street feels wider tonight.' : me < -60 ? 'Madam Hu slips you a bun for the road.' : 'The lanterns are still lit behind you.'}</p>
      <table class="final">${rows.map((x) => `<tr><td>${portrait(x.s === YOU ? 'You' : ui.table.seats[x.s].name, x.net > 0 ? 'glad' : x.net < 0 ? 'sour' : '')}</td><td>${esc(nameOf(x.s))}</td><td class="n">${x.coin} coin</td><td class="n ${x.net > 0 ? 'good' : x.net < 0 ? 'bad' : ''}">${x.net > 0 ? '+' : ''}${x.net}</td></tr>`).join('')}</table>
      <div class="go"><button class="primary" ${act(() => { ui.sheet = 'open'; render(); })}>Another evening</button></div>`;
  }

  function renderSheet() {
    const el = $('sheet'), kind = ui.sheet ?? (ui.table ? null : 'open');
    el.hidden = !kind;
    if (!kind) { el.dataset.kind = ''; return; }
    const closable = kind === 'rules' || (kind === 'open' && ui.table) || (kind === 'end' && ui.table);
    const close = () => { ui.sheet = !ui.table ? 'open' : ui.over ? 'score' : null; render(); };
    el.className = kind;
    el.innerHTML = `<div class="paper k-${kind} ${el.dataset.kind === kind ? 'still' : ''}" role="dialog" aria-modal="true">${closable ? `<button class="x" aria-label="Close" ${act(close)}>\u00d7</button>` : ''}${{ rules: rulesHtml, open: openHtml, score: scoreHtml, end: endHtml }[kind]()}</div>`;
    el.dataset.kind = kind;
  }

  // ------------------------------------------------------------------ keys and tooltips

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.sheet === 'score') { if (e.key === 'Enter' && !e.target.closest('button,summary')) dealHand(); return; }
    if (!$('sheet').hidden) { if (e.key === 'Escape') $('sheet').querySelector('.x')?.click(); return; }
    if (!ui.table || ui.busy || M.waitingFor(ui.table) === null) return;
    const v = view(), call = { h: 'hu', p: 'pong', k: 'kong', c: 'chow', Escape: 'pass' }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (call) { const mv = v.legal.find((x) => x.type === call); if (mv) { e.preventDefault(); move(mv); } return; }
    if (v.phase !== 'act') return;
    const tiles = [...v.hand.filter((x) => x !== v.drawn), ...(v.drawn !== null ? [v.drawn] : [])];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const at = tiles.indexOf(ui.sel), step = e.key === 'ArrowLeft' ? -1 : 1;
      ui.sel = tiles[at < 0 ? tiles.length - 1 : (at + step + tiles.length) % tiles.length];
      e.preventDefault();
      render();
    } else if (e.key === 'Enter' && ui.sel !== null) { e.preventDefault(); move({ type: 'discard', tile: ui.sel }); }
  });

  const tip = $('tip');
  document.addEventListener('pointerover', (e) => {
    const el = e.pointerType === 'touch' ? null : e.target.closest('[data-k]');
    if (!el) { tip.hidden = true; return; }
    const k = Number(el.dataset.k);
    let s = `<b>${M.tileName(k)}</b> <span class="han">${M.tileHanzi(k)}</span>`;
    if (M.isBonus(k)) s += `<br><small>${M.isSeason(k) ? 'Season' : 'Flower'} ${M.bonusNumber(k)}: worth a faan to ${M.WINDS[M.bonusNumber(k) - 1]}</small>`;
    else if (ui.table && ui.table.match.phase !== 'over' && ui.table.match.phase !== 'idle') {
      const v = view(), seen = M.seenCounts(v)[k], own = el.closest('.hand-tile');
      s += `<br><small>${4 - seen === 0 ? 'All four are accounted for' : `${4 - seen} of 4 still unseen`}</small>`;
      if (own && ui.hints) s += `<br><small class="${M.safetyOf(v, k)}">${{ safe: 'Looks safe to throw', fair: 'Fairly safe to throw', risky: 'Risky to throw' }[M.safetyOf(v, k)]}</small>`;
    }
    tip.innerHTML = s;
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8}px`;
  });

  sprites();
  // For the gallery script and for poking at things from the console.
  window.__mahjong = { ui, M, S, render, run, dealHand, newEvening, move, view, skipTo };
  if (opt.sit) newEvening(); else render();
}

const CSS = /* css */ `
:root{--wood:#2a1712;--wood2:#3b211a;--line:#6a4030;--felt:#1d6446;--felt2:#174f38;--ink:#f3e6cb;--dim:#c4ab8a;--gold:#f0c25a;--red:#c8342b;--good:#8fd6a0;--bad:#ff9a86;
  --t:clamp(15px,min(2.3vw,3.55vh),37px);--h:clamp(34px,min(4.75vw,8.4vh),64px);--m:clamp(17px,min(1.75vw,3.1vh),26px);color-scheme:dark}
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{height:100%;margin:0}
body{background:radial-gradient(120% 90% at 30% -10%,#7a3d1c55,transparent 60%),radial-gradient(90% 80% at 95% 0,#a8501f44,transparent 60%),var(--wood);color:var(--ink);font:15px/1.4 "Avenir Next",Avenir,"Segoe UI",system-ui,sans-serif;display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1fr) 308px;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}button:disabled{opacity:.45;cursor:default}
:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
h1,h2,.brand b,.splash b,.call span:not(.mini){font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif}
.han{font-family:"Kaiti SC","STKaiti","Noto Serif CJK TC","Songti TC",serif}
.tile{display:block;flex:none;width:var(--t);height:calc(var(--t)*1.4);filter:drop-shadow(0 1px 1px #0006)}
.good{color:var(--good)}.bad{color:var(--bad)}
kbd{font:600 11px/1 ui-monospace,Menlo,monospace;border:1px solid currentColor;border-radius:4px;padding:2px 5px;opacity:.6}

#top{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 14px;border-bottom:1px solid var(--line);background:#1d0f0bcc}
.brand{display:flex;align-items:center;gap:10px;min-width:0}.brand .brush{width:34px;height:34px;color:var(--red);background:#fdf8e9;border-radius:6px;padding:3px;flex:none}
.brand b{font-size:18px;display:block;line-height:1.15;white-space:nowrap}.brand small{color:var(--dim);white-space:nowrap}
nav{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}nav button{padding:6px 11px;border-radius:7px;border:1px solid var(--line);color:var(--dim)}nav button:hover{color:var(--ink);border-color:var(--gold)}nav button.on{color:#2a1712;background:var(--gold);border-color:var(--gold)}

#table{container-type:inline-size;position:relative;min-height:0;min-width:0;margin:12px;border-radius:18px;padding:10px;background:radial-gradient(70% 60% at 50% 44%,#2b8560,var(--felt) 55%,var(--felt2));border:12px solid #5a2a20;box-shadow:inset 0 0 0 2px #c98f34,inset 0 0 60px #0007,0 10px 40px #0009;
  display:grid;grid-template:auto minmax(0,1fr) auto/minmax(128px,17%) minmax(0,1fr) minmax(128px,17%)}
body:not(.playing) #table>*,body:not(.playing) #side>*{visibility:hidden}
.seat{position:relative;min-width:0}.seat.north{grid-area:1/1/2/4;justify-self:center}.seat.west{grid-area:2/1;align-self:center}.seat.east{grid-area:2/3;align-self:center;justify-self:end}.seat.south{grid-area:3/1/4/4}
.seat .inner{display:flex;gap:8px}.west .inner,.east .inner{flex-direction:column}.east .inner{align-items:flex-end}.north .inner{align-items:center}
.who{position:relative;display:flex;gap:9px;align-items:center;padding:6px 12px 6px 6px;border-radius:11px;background:#1b0f0ccc;border:1.5px solid #0000;transition:border-color .2s,box-shadow .2s;flex:none}
.who.active{border-color:var(--gold);box-shadow:0 0 18px #f0c25a55}
.face{width:52px;height:52px;border-radius:8px;flex:none;display:block}
.id{min-width:0}.id b{display:block;font-size:14px;line-height:1.2;white-space:nowrap}.id small{color:var(--dim);font-size:12px;white-space:nowrap}.id small i{font-style:normal;margin-left:3px}
.purse{display:flex;align-items:center;gap:5px;margin-top:1px}.purse>b{color:var(--gold);font-size:15px;font-variant-numeric:tabular-nums}.coins{height:22px}.purse em{font-style:normal;font-weight:700;font-size:13px}
.wind{position:absolute;top:-11px;left:8px;display:flex;align-items:center;gap:3px;padding:1px 8px 1px 5px;border-radius:9px;background:#fdf8e9;color:#23262e;font:700 12px/17px Georgia,serif;box-shadow:0 1px 4px #0008;cursor:help}.wind .brush{width:15px;height:15px}.wind.east{background:var(--gold);color:#7e1c12}.who{margin-top:9px}
.bonus{display:flex;flex-wrap:wrap;gap:2px;--t:calc(var(--m)*1.02)}.bonus .own{box-shadow:0 0 0 1.5px var(--gold),0 0 9px #f0c25a99;border-radius:4px}.west .bonus,.east .bonus{max-width:calc(var(--m)*5.4)}.east .bonus{justify-content:flex-end}.plate{display:flex;flex-direction:column;gap:3px;flex:none}
.backs{display:flex;--t:calc(var(--m)*.72)}.backs .tile+.tile{margin-left:-1px}.backs.open{--t:calc(var(--m)*.86);flex-wrap:wrap;gap:1px 0}.west .backs,.east .backs{flex-wrap:wrap;max-width:calc(var(--m)*5.4);gap:1px 0}.east .backs{justify-content:flex-end}
.melds{display:flex;flex-wrap:wrap;gap:4px 7px;--t:var(--m)}.meld{display:flex}.meld .claimed{box-shadow:0 0 0 1.5px var(--gold);border-radius:4px}.east .melds{justify-content:flex-end}

#mid{grid-area:2/2;display:grid;grid-template:1fr auto 1fr/minmax(0,1fr) auto minmax(0,1fr);gap:8px;min-height:0;padding:6px 4px}
.pond{display:flex;flex-wrap:wrap;gap:2px;align-content:flex-start;width:calc(var(--t)*8 + 16px);min-width:0;max-width:100%}
.pond.north{grid-area:1/1/2/4;align-self:end;justify-self:center;align-content:flex-end;width:calc(var(--t)*12 + 24px)}.pond.south{grid-area:3/1/4/4;justify-self:center;width:calc(var(--t)*12 + 24px)}
.pond.west{grid-area:2/1;justify-self:end;align-self:center;width:calc(var(--t)*7 + 14px);justify-content:flex-end}.pond.east{grid-area:2/3;align-self:center;width:calc(var(--t)*7 + 14px)}
.pond .last{animation:glow 1.1s infinite alternate;border-radius:5px}@keyframes glow{from{box-shadow:0 0 0 2px #f0c25a}to{box-shadow:0 0 0 2px #f0c25a,0 0 16px 4px #f0c25a99}}
#wall{grid-area:2/2;position:relative;width:92px;height:92px;align-self:center;border-radius:14px;background:#12392a;border:1px solid #0005;display:grid;place-content:center;text-align:center;box-shadow:inset 0 2px 12px #0008}
#wall b{font:700 27px/1.05 Georgia,serif;color:var(--gold)}#wall small{font-size:11px;color:#b9d8c6}#wall span{display:flex;align-items:center;justify-content:center;gap:3px;font:700 12px/1.3 Georgia,serif;color:#fdf6e3;cursor:help;white-space:nowrap}#wall .brush{width:16px;height:16px}
#wall:after{content:"";position:absolute;border:8px solid #0000;transition:.2s}#wall.south:after{border-top-color:var(--gold);bottom:-15px;left:38px}#wall.north:after{border-bottom-color:var(--gold);top:-15px;left:38px}#wall.west:after{border-right-color:var(--gold);left:-15px;top:38px}#wall.east:after{border-left-color:var(--gold);right:-15px;top:38px}

.south .inner{align-items:flex-end;gap:14px}.mine{flex:1;min-width:0;display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;--m:clamp(20px,min(2.4vw,4.2vh),32px)}.hand{display:flex;padding-top:12px}
.hand-tile{position:relative;transition:transform .12s}.hand{--h:clamp(30px,min((100cqw - 236px)/14.6,8.4vh),64px)}.hand-tile .tile{width:var(--h);height:calc(var(--h)*1.4)}.hand-tile.can:hover,.hand-tile.sel,.hand-tile:focus-visible{transform:translateY(-10px)}.hand-tile:not(.can){cursor:default}.hand-tile.drawn{margin-left:12px}
.hand-tile.advise .tile{filter:drop-shadow(0 0 7px #ffe08a) drop-shadow(0 0 2px #ffd34d)}.hand-tile.readyup:after{content:"\\2605";position:absolute;right:5px;top:1px;color:#d9942a;font-size:calc(var(--h)*.25)}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#64b97c}.dot.fair{background:#e5b04a}.dot.risky{background:#e2574a}.hand-tile .dot{position:absolute;left:50%;bottom:-11px;margin-left:-4px}
#dock{grid-area:4/1/5/4;padding-top:16px}
#bar{display:flex;flex-wrap:wrap;gap:9px;align-items:center;min-height:54px}
.ask{display:flex;gap:9px;align-items:center;margin-right:4px}.ask .tile{--t:30px}.wait{color:#cfe5d8}.dots:after{content:"...";animation:dots 1.2s steps(4) infinite;display:inline-block;overflow:hidden;width:0;vertical-align:bottom;font-style:normal}@keyframes dots{to{width:1.2em}}
.call{display:flex;align-items:center;gap:8px;padding:6px 13px;border-radius:11px;background:linear-gradient(#a5302a,#7e2018);border:1.5px solid #e8b44088;box-shadow:0 3px 0 #4a120d;min-height:48px}.call:hover{filter:brightness(1.15)}.call:active{transform:translateY(2px);box-shadow:0 1px 0 #4a120d}
.call small{font:600 13px/1 system-ui,sans-serif;margin-left:4px}.call .brush{width:28px;height:28px;color:#ffe08a}.call span{font-size:18px;font-weight:700}.call .mini{display:flex;--t:19px}.call.pass{background:#3b211a;box-shadow:0 3px 0 #1c0e0a}.call.hu{background:linear-gradient(#ffd870,#e09a2a);color:#4a1a0d;box-shadow:0 3px 0 #8a5a16,0 0 24px #ffd87099;animation:pulse .7s infinite alternate}.call.hu .brush{color:#a5201a}@keyframes pulse{to{box-shadow:0 3px 0 #8a5a16,0 0 40px 6px #ffd870}}
.call.best{border-color:#ffe08a;outline:2px solid #ffe08a77;outline-offset:2px}
#hint{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;min-height:42px;color:#e4f2ea;font-size:14px}.lamp{color:var(--gold);font-size:18px}#hint .t small{display:block;color:#bcdccb;font-size:13px}#hint .t b{color:var(--gold);font-weight:600}.wait .tile{--t:24px}span.wait{display:flex;gap:5px;align-items:center}.wait small{line-height:1.2;color:#bcdccb;font-size:12px}.wait.gone{opacity:.45}

.bubble{position:absolute;z-index:20;width:max-content;max-width:250px;padding:9px 13px;border-radius:13px;background:#fdf6e3;color:#2a1712;font-size:14.5px;line-height:1.32;box-shadow:0 6px 20px #0008;opacity:0;transform:scale(.7);transition:opacity .16s,transform .22s cubic-bezier(.2,1.6,.4,1);pointer-events:none}.bubble.show{opacity:1;transform:none}
.bubble.rumor{background:#ffe9ad}.bubble:after{content:"";position:absolute;border:8px solid #0000}
.north .bubble{top:20px;left:calc(100% + 12px);transform-origin:left}.north .bubble:after{border-right-color:#fdf6e3;left:-15px;top:14px}
.west .bubble{bottom:calc(100% + 12px);left:0;transform-origin:bottom left}.west .bubble:after{border-top-color:#fdf6e3;top:100%;left:24px}
.east .bubble{bottom:calc(100% + 12px);right:0;transform-origin:bottom right}.east .bubble:after{border-top-color:#fdf6e3;top:100%;right:80px}
.rumor.bubble:after{filter:sepia(.5) saturate(1.6)}

#side{min-height:0;display:flex;flex-direction:column;border-left:1px solid var(--line);background:#1d0f0b99}
#tabs{display:flex}#tabs button{flex:1;padding:11px 4px;color:var(--dim);border-bottom:2px solid var(--line)}#tabs button[aria-selected=true]{color:var(--ink);border-color:var(--gold)}
#sidebody{flex:1;min-height:0;overflow:auto;padding:10px 14px;scrollbar-width:thin;scrollbar-color:var(--line) #0000}#ask{padding:10px 14px;border-top:1px solid var(--line)}#ask button{width:100%;padding:10px;border-radius:9px;border:1px solid var(--line);font-style:italic}#ask button:not(:disabled):hover{border-color:var(--gold)}
#sidebody h4{margin:14px 0 6px;font:600 13px Georgia,serif;color:var(--gold);display:flex;gap:8px;align-items:center}#sidebody h4:after{content:"";flex:1;height:1px;background:var(--line)}
.say{display:flex;gap:9px;margin:9px 0}.say .face{width:30px;height:30px;border-radius:6px}.say p{margin:0;font-size:14px;line-height:1.35}.say b{display:block;font-size:12px;color:var(--dim);font-weight:600}.say.rumor p{color:#ffe2a0}.note{margin:5px 0;font-size:12.5px;color:var(--dim)}.note.good{color:var(--good)}.note.bad{color:var(--bad)}
.fans{border-collapse:collapse;width:100%}.fans td{padding:6px 4px;border-bottom:1px solid #6a403055;vertical-align:top}.fans th{text-align:left;padding:14px 4px 4px;color:var(--gold);font:600 13.5px/1.3 Georgia,serif}.payouts{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}.payouts th{font-size:12px;font-weight:600;color:var(--dim);padding:4px 3px;line-height:1.2;vertical-align:bottom}.payouts td{padding:5px 3px;text-align:center;border-top:1px solid #6a403055}.payouts .sumcol{color:var(--gold);font-weight:700}
.fans small{display:block;color:var(--dim);font-size:12px;line-height:1.3}.fans .han{color:var(--gold);white-space:nowrap;font-size:14px}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.person{margin:4px 0 20px}.person header{display:flex;gap:10px;align-items:center}.person small{color:var(--dim);display:block;font-size:12.5px;line-height:1.3}.person h5{margin:9px 0 3px;font-size:12.5px;color:var(--gold);font-weight:600}
.meter{display:grid;grid-template-columns:78px 1fr 34px;gap:8px;align-items:center;font-size:12.5px;margin:3px 0}.meter i{position:relative;height:6px;border-radius:3px;background:#0006;overflow:hidden}.meter u{position:absolute;inset:0 auto 0 0;background:var(--good)}.meter u.neg{background:var(--bad)}.meter em{font-style:normal;text-align:right;color:var(--dim)}

#fx{position:fixed;inset:0;pointer-events:none;z-index:40}.fly{position:absolute;width:15px;height:15px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff0b0,#e8b440 55%,#a06a18);box-shadow:0 2px 4px #0007}
.splash{position:absolute;display:grid;justify-items:center;color:#ffe08a;text-shadow:0 3px 10px #000;animation:splash 1.15s both cubic-bezier(.2,1.5,.4,1);filter:drop-shadow(0 4px 12px #000b)}.splash .brush{width:104px;height:104px}.splash b{font-size:27px;line-height:1}.splash i{font:600 18px Georgia,serif;color:#fff;background:#120805cc;border-radius:12px;padding:1px 13px;margin-top:6px}
.splash.hu{animation-duration:1.9s;color:#ffd34d}.splash.hu .brush{width:170px;height:170px}.splash.hu b{font-size:42px}@keyframes splash{0%{opacity:0;transform:translate(-50%,-50%) scale(2.2)}18%{opacity:1;transform:translate(-50%,-50%)}78%{opacity:1;transform:translate(-50%,-50%)}100%{opacity:0;transform:translate(-50%,-62%)}}
.splash.hu{left:39%!important;top:46%!important}.splash.north{left:39%;top:26%}.splash.south{left:39%;top:66%}.splash.west{left:23%;top:47%}.splash.east{left:58%;top:47%}

#sheet{position:fixed;inset:0;z-index:30;background:#120805b8;display:grid;place-items:center;overflow:auto;padding:16px}
.paper{position:relative;width:min(700px,100%);background:#fbf2dc;color:#33201a;border-radius:16px;padding:24px 30px;box-shadow:0 20px 70px #000c,inset 0 0 0 3px #fbf2dc,inset 0 0 0 4px #c98f3488;color-scheme:light;animation:rise .28s cubic-bezier(.2,1.3,.4,1)}.paper.still{animation:none}.paper.still tr{animation:none!important}@keyframes rise{from{opacity:0;transform:translateY(24px)}}
.paper h1,.paper h2{margin:0;line-height:1.15;text-wrap:balance}.paper h1{font-size:33px}.paper h2{font-size:27px}.paper p{margin:8px 0}.lede{color:#6a4a3c}.paper .bad{color:#b3261e}.paper .good{color:#1c7f4d}.x{position:absolute;right:14px;top:8px;font-size:28px;line-height:1.2;color:#8a6a56;padding:0 8px}
.show{display:inline-flex;--t:clamp(17px,4.1vw,34px)}.laid{display:flex;flex-wrap:wrap;gap:6px 11px;margin:14px 0;align-items:flex-end}.show.win .tile{filter:drop-shadow(0 0 5px #e09a2a) drop-shadow(0 0 1px #c8342b)}
.winner{display:flex;gap:16px;align-items:center}.winner .face{width:78px;height:78px}.winner p{margin:3px 0;color:#6a4a3c}.winner q{font-style:italic}
.sheet{display:grid;grid-template-columns:1.35fr 1fr;gap:8px 30px;align-items:start}.sheet table,.final{border-collapse:collapse;width:100%}.sheet td,.final td{padding:5px 6px;border-bottom:1px solid #d9c49a}.sheet tr{animation:rise .3s both;animation-delay:calc(var(--i)*170ms + 120ms)}.sheet .han{color:#b3261e;font-size:17px;white-space:nowrap}.sum{font-weight:700;font-size:16.5px}.sum td{border:0}
.pays{list-style:none;margin:0;padding:0}.pays li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 10px;padding:5px 0;border-bottom:1px solid #d9c49a}.pays small{flex-basis:100%;color:#b3261e}
details{margin-top:14px}summary{cursor:pointer;color:#7a5a46}.other{display:grid;grid-template-columns:128px 1fr;gap:0 10px;align-items:center;padding:6px 0;--other:1}.other .laid{margin:3px 0;gap:3px 7px}.other .show{--t:20px}.other small{grid-column:2;color:#7a5a46}
.go{display:flex;gap:10px;margin-top:20px;flex-wrap:wrap}.go button{padding:11px 20px;border-radius:10px;border:1px solid #b89a6a}.go .primary{background:#a5302a;color:#fff5dd;border-color:#7e2018;font-weight:600;box-shadow:0 3px 0 #5e1711}.go .primary:hover{background:#b93a32}
.open{text-align:center}.crest .brush{width:72px;height:72px;color:#c32a23}.cast{display:flex;justify-content:center;gap:26px;margin:20px 0}.cast div{display:grid;justify-items:center;line-height:1.3}.cast .face{width:84px;height:84px;margin-bottom:6px;box-shadow:0 3px 10px #0004}.cast small{color:#7a5a46}.cast em{font-size:13px;color:#a5302a}
.stakes{display:flex;gap:10px;justify-content:center}.stakes button{flex:1;max-width:180px;padding:10px;border-radius:10px;border:1.5px solid #d9c49a}.stakes button b{font-size:20px}.stakes small{display:block;color:#7a5a46}.stakes [aria-checked=true]{border-color:#a5302a;background:#fff8e8;box-shadow:inset 0 0 0 1px #a5302a}.open .go{justify-content:center}
.example{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}dl{display:grid;grid-template-columns:92px 1fr;gap:7px 10px;margin:14px 0}dt{font-weight:700;color:#a5302a}dd{margin:0}.keys{color:#7a5a46}.final .face{width:38px;height:38px}
.paper.k-rules{width:min(1160px,100%)}.rtabs{display:flex;gap:6px;margin:12px 0 14px;border-bottom:1.5px solid #d9c49a}.rtabs button{padding:8px 16px;border-radius:9px 9px 0 0;color:#7a5a46}.rtabs button[aria-selected=true]{background:#a5302a;color:#fff5dd}.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 34px;align-items:start}.under{color:#6a4a3c}.show.small{--t:26px;display:flex;gap:2px;margin-top:5px}
.paper .fans{display:block;columns:3 270px;column-gap:26px;font-size:14px}.paper .fans tbody{display:contents}.paper .fans tr{display:grid;grid-template-columns:74px 1fr 24px;gap:6px;break-inside:avoid;border-bottom:1px solid #e3d2ab;padding:4px 0}.paper .fans tr:has(th){display:block;border:0;break-after:avoid;padding-top:10px}.paper .fans td,.paper .fans th{padding:0;border:0}.paper .fans th,.paper .fans .han{color:#a5302a}.paper .fans small,.paper .note,.paper .payouts th{color:#6a4a3c}.paper .fans .n{font-weight:700}
.paper .payouts{font-size:16px}.paper .payouts th{font-size:14px;padding:6px}.paper .payouts td{padding:8px;border-color:#d9c49a}.paper .payouts .sumcol{color:#a5302a}.paper .payouts tbody tr:last-child{background:#f3dfae}.show.flowers{--t:clamp(14px,3.2vw,26px);margin-left:6px}
#tip{position:fixed;z-index:50;padding:6px 11px;border-radius:8px;background:#170b08f2;border:1px solid var(--gold);font-size:13.5px;pointer-events:none;line-height:1.35;white-space:nowrap}#tip .safe{color:#8fd6a0}#tip .fair{color:#f0c25a}#tip .risky{color:#ff9a86}

@media (max-height:760px) and (min-width:761px){#top{padding:4px 12px}#table{margin:7px;border-width:7px;padding:7px 9px}#mid{gap:5px;padding:2px 4px}#wall{width:78px;height:74px}#wall b{font-size:21px}#wall.south:after,#wall.north:after{left:31px}#wall.west:after,#wall.east:after{top:29px}
  .face{width:42px;height:42px}.hand{--h:clamp(28px,min((100cqw - 236px)/14.6,7.2vh),64px);padding-top:8px}#dock{padding-top:12px}#bar{min-height:46px}.call{min-height:42px;padding:4px 12px}#hint{min-height:36px;font-size:13px}#hint .t small{font-size:12px}.plate{flex-direction:column}}
@media (max-width:980px){body{grid-template-columns:minmax(0,1fr) 250px}.brand small{display:none}}
@media (max-width:760px){
  :root{--t:clamp(17px,5.2vw,26px);--h:clamp(38px,12.6vw,58px);--m:clamp(14px,4.2vw,20px)}
  body{grid-template:auto auto minmax(150px,1fr)/minmax(0,1fr);overflow:auto;height:auto;min-height:100%}
  #top{padding:7px 9px}.brand>div{display:none}.brand .brush{width:28px;height:28px}nav{gap:4px;flex-wrap:nowrap}nav button{padding:8px 10px;font-size:13px}
  #table{margin:5px;border-width:6px;padding:7px 5px;grid-template:auto auto auto auto/1fr 1fr 1fr;align-content:start}.seat.north{grid-area:1/2}.seat.west{grid-area:1/1;align-self:start;justify-self:start}.seat.east{grid-area:1/3;align-self:start}.north .inner{flex-direction:column}#mid{grid-area:2/1/3/4;min-height:210px;gap:4px;padding:6px 0;grid-template-rows:auto auto auto}.seat.south{grid-area:3/1/4/4}#dock{grid-area:4/1/5/4}
  .face{width:38px;height:38px}.who{padding:4px 8px 4px 4px;gap:6px}.id b{font-size:12.5px}.id small{font-size:11px}.who .face{width:34px;height:34px}.rack:empty{display:none}.west .backs,.east .backs{max-width:none}
  #wall{width:64px;height:64px}#wall b{font-size:20px}#wall small{font-size:9px}#wall.south:after,#wall.north:after{left:24px}#wall.west:after,#wall.east:after{top:24px}
  .pond.west,.pond.east{width:calc(var(--t)*5 + 10px)}.south .inner{flex-direction:column;align-items:stretch;gap:4px}.south .who{align-self:flex-start}.hand{--h:min(13.2cqw,58px);flex-wrap:wrap;gap:12px 0;justify-content:center}.mine{justify-content:center;gap:4px}.hand-tile.drawn{margin-left:8px}
  .bubble{max-width:62vw;font-size:13px}.north .bubble{left:-20vw;top:calc(100% + 10px)}.north .bubble:after{border:8px solid #0000;border-bottom-color:#fdf6e3;top:-15px;left:27vw}.west .bubble,.east .bubble{bottom:auto;top:calc(100% + 10px)}.east .bubble:after{right:40px}.west .bubble:after,.east .bubble:after{border:8px solid #0000;border-bottom-color:#fdf6e3;top:-15px}
  #hint{min-height:30px;font-size:13px}#side{border:0;border-top:1px solid var(--line);max-height:320px}.call kbd,.go kbd{display:none}#hint .t{flex:1;min-width:0}.call{padding:5px 10px}.call .mini{--t:16px}
  .paper{padding:18px 16px}.paper h1{font-size:25px}.sheet{grid-template-columns:1fr}.cast{gap:10px}.cast .face{width:64px;height:64px}.stakes small{font-size:11.5px}.other{grid-template-columns:1fr}.other small{grid-column:1}.splash,.splash.hu{left:50%!important}.splash.hu{top:40%!important}
  .cols{grid-template-columns:1fr}.wind{font-size:11px;line-height:15px;top:-9px;padding:0 6px 0 4px}.wind .brush{width:12px;height:12px}#wall span{font-size:9.5px}#wall .brush{width:12px;height:12px}.who{margin-top:7px}.id b{padding-top:5px}.south .bonus{order:2}.south .plate{flex-direction:row;align-items:center;gap:8px}.paper .payouts{font-size:14px}.paper .payouts th{font-size:12px;padding:4px 2px}.rtabs button{padding:8px 11px}
  .wide,.id small,.backs:not(.open){display:none}nav button{white-space:nowrap}.seat.south .who{margin-bottom:-4px}#dock{padding-top:14px}#bar{min-height:46px}#mid{align-content:center}
}
@media (prefers-reduced-motion:reduce){*{animation-duration:.01s!important;animation-delay:0s!important;transition:none!important}.splash{animation:none;transform:translate(-50%,-50%)}}
`;

const seat = (pos) => `<div class="seat ${pos}"><div class="inner"></div>${pos === 'south' ? '' : '<div class="bubble" role="status"></div>'}</div>`;
const script = (code) => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Drunken Crane Mahjong</title><link rel="icon" href="data:,"><style>${CSS}</style></head>
<body>
<svg id="sprites" width="0" height="0" style="position:absolute" aria-hidden="true"></svg>
<header id="top"></header>
<main id="table">
  ${seat('north')}${seat('west')}
  <div id="mid"><div class="pond north"></div><div class="pond west"></div><div id="wall"></div><div class="pond east"></div><div class="pond south"></div></div>
  ${seat('east')}${seat('south')}
  <div id="dock"><div id="bar"></div><div id="hint" aria-live="polite"></div></div>
</main>
<aside id="side"><div id="tabs" role="tablist"></div><div id="sidebody" role="log"></div><div id="ask"></div></aside>
<div id="sheet" hidden></div><div id="fx"></div><div id="tip" hidden></div>
${script(chunk.code)}
${script(`(${playgroundUI.toString()})();`)}
</body></html>
`;

mkdirSync(outDir, { recursive: true });
// tmp/ is scratch output: let it ignore itself, so the repo's .gitignore needs no change.
if (!existsSync(resolve(outDir, '.gitignore'))) writeFileSync(resolve(outDir, '.gitignore'), '*\n');
writeFileSync(outFile, html);
console.log(`mahjong-playground: wrote ${outFile} (${(html.length / 1024).toFixed(0)} kB)`);
