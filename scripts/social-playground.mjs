// Builds tmp/social-playground.html: one self-contained file (no network, no server) that
// bundles src/social/ and wraps it in a small test-drive UI. Open it straight in Chrome.
//
//   node scripts/social-playground.mjs
//
// The engine in src/social/ is headless; every bit of DOM code lives in this script.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'tmp');
const outFile = resolve(outDir, 'social-playground.html');

const result = await build({
  root,
  configFile: false,
  logLevel: 'warn',
  build: {
    write: false,
    minify: false,
    lib: { entry: resolve(root, 'src/social/index.ts'), formats: ['iife'], name: 'Social' },
  },
});
const outputs = Array.isArray(result) ? result : [result];
const chunk = outputs.flatMap((o) => o.output).find((o) => o.type === 'chunk');
if (!chunk) throw new Error('social-playground: the bundle produced no code');

// ---------------------------------------------------------------------------------------
// Everything below runs in the browser. It is serialised with toString(), so it may only
// touch the global `Social` and the DOM.
// ---------------------------------------------------------------------------------------
function playgroundUI() {
  const S = window.Social;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const ui = {
    demoOpen: true, st: null, ghost: null, seed: 1, sel: 1, privacy: false, tab: 'chronicle', verb: 'ask',
    transcript: [], effects: [], claim: null, chronFilter: 'drama', factFilter: 'all', seen: true,
    askAll: false, askFilter: '', factsAll: false,
  };
  let acts = [];
  const act = (fn) => { acts.push(fn); return `data-a="${acts.length - 1}"`; };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const fn = acts[Number(el.dataset.a)];
    if (fn) { fn(el); render(); }
  });

  const me = () => ui.st.playerId;
  const P = (id) => ui.st.people[id];
  const placeName = (id) => { const pl = ui.st.places.find((x) => x.id === id); return pl ? pl.name : id; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const CARD_NAME = { tell_about: 'Tell', ask_about: 'Ask', GossipFact: 'Gossip', AskNews: 'Ask news', InsultRival: 'Insult', StartFeud: 'Feud', ReportCrime: 'Report crime', GiftFriend: 'Gift', AskFavor: 'Ask favor', CallInDebt: 'Call in debt', SpreadSlander: 'Slander', ExposeSecret: 'Expose secret', ThankBenefactor: 'Thanks', MakeAmends: 'Make amends' };
  const cardName = (c) => CARD_NAME[c] || cap(String(c).replace(/_/g, ' '));
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function reset(ghost) {
    ui.ghost = ghost ? S.createGhostScenario(ui.seed) : null;
    ui.st = ghost ? ui.ghost.state : S.createVillage(ui.seed);
    S.positionPeople(ui.st);
    ui.sel = ghost ? ui.ghost.twinId : 1;
    ui.transcript = [];
    ui.effects = [];
    ui.claim = null;
    ui.privacy = false;
    ui.demoOpen = true;
    ui.verb = 'ask';
    ui.askAll = false;
    ui.askFilter = '';
    ui.factsAll = false;
    S.drainEffects(ui.st);
  }

  // ---- engine -> game effects, shown so the adapter boundary is visible
  function describeEffect(e) {
    const n = (id) => (id === me() ? 'you' : P(id).name);
    switch (e.type) {
      case 'crime_reported': return ['crime', `${cap(n(e.reporterId))} reported ${n(e.suspectId)} to ${n(e.guardId)} (severity ${e.severity})`];
      case 'heat': return ['crime', `Guard heat on ${n(e.suspectId)} ${e.amount >= 0 ? '+' : ''}${e.amount} (now ${e.total})`];
      case 'duel_challenge': return ['duel', `${cap(n(e.challengerId))} challenges ${n(e.targetId)} to a duel`];
      case 'coins': return ['coin', `${e.amount} coin: ${n(e.fromId)} to ${n(e.toId)}`];
      case 'bark': return ['bark', `${P(e.speakerId).name} says to you: "${e.text}"`];
      case 'relationship': return ['bond', `${cap(n(e.a))} and ${n(e.b)}: ${e.change}`];
      case 'scandal': return ['scandal', `Scandal! ${cap(n(e.a))} and ${n(e.b)}`];
      case 'stance': return ['stance', `${P(e.personId).name} is now ${e.stance} toward ${n(e.towardId)}`];
      default: return ['other', JSON.stringify(e)];
    }
  }
  function pump() {
    const fx = S.drainEffects(ui.st);
    for (const e of fx) {
      const [kind, text] = describeEffect(e);
      ui.effects.unshift({ kind, text, day: ui.st.day });
      if (e.type === 'bark') ui.transcript.unshift({ incoming: true, fromId: e.speakerId, text: e.text, day: ui.st.day });
    }
    if (ui.effects.length > 200) ui.effects.length = 200;
    if (ui.transcript.length > 60) ui.transcript.length = 60;
  }

  function say(toId, block) {
    ui.sel = toId;
    const r = S.speak(ui.st, me(), toId, block, ui.privacy ? { private: true } : {});
    ui.transcript.unshift({ r, open: -1, day: ui.st.day });
    $('mid').scrollTop = 0;
    ui.claim = null;
    pump();
  }
  function advance(days) {
    if (days === 0) S.advancePhase(ui.st);
    else S.advanceDays(ui.st, days);
    pump();
  }
  function worldEvent(ev) {
    S.applyWorldEvent(ui.st, ev);
    pump();
    ui.tab = 'chronicle';
  }

  // ---- small render helpers
  const STANCE_COLOR = { hostile: 'bad', wary: 'warn', neutral: 'mute', friendly: 'good', devoted: 'love' };
  const chip = (text, cls, extra) => `<span class="chip ${cls || ''}" ${extra || ''}>${esc(text)}</span>`;
  const btn = (text, fn, cls, title) => `<button class="${cls || ''}" ${title ? `title="${esc(title)}"` : ''} ${act(fn)}>${esc(text)}</button>`;
  const badgeHtml = (b) => `<span class="badge ${b.tone}">${esc(S.badgeText(b))}</span>`;
  const LEAD = {
    hush: 'who is listening', hush_secret: 'who is listening', withheld: 'who is listening', blame: 'what you did', thanks: 'what you did',
    crisis_bad: 'a fresh crisis', crisis_good: 'good news', need: 'a pressing need', rival: 'a rival', love: 'a new romance', crush: 'a crush',
    smitten: 'you', grief: 'a grief', gossip: 'village gossip', guarded: 'something they will not share yet', quiet: 'nothing pressing (a quiet day)',
  };
  const leadHtml = (r) => (r.lead && LEAD[r.lead] ? `<span class="badge lead" title="Small talk leads with whatever matters most to them right now">On their mind: ${esc(LEAD[r.lead])}</span>` : '');
  const DELIVERY = { open: '', hushed: ', hushed', veiled: ', reason withheld', denied: ', denied', defiant: ', loud and clear', teasing: ', within earshot' };
  const stanceHtml = (r) => (r.stance ? `<span class="badge lead" title="The one stance this whole reply was voiced from">Stance: ${esc(r.stance.kind.replace(/_/g, ' ') + DELIVERY[r.stance.delivery])}</span>` : '');

  function partsHtml(parts, entry) {
    return parts.map((p, i) => {
      if (p.t === 'text') return esc(p.text);
      const on = entry && entry.open === i ? ' on' : '';
      if (!entry) return `<span class="lk lk-${p.t}">${esc(p.text)}</span>`;
      return `<a class="lk lk-${p.t}${on}" title="Click for follow-up questions" ${act(() => { entry.open = entry.open === i ? -1 : i; })}>${esc(p.text)}</a>`;
    }).join('');
  }

  // ---- header
  function renderHeader() {
    const st = ui.st;
    const heat = st.heat[me()] || 0;
    $('hdr').innerHTML = `
      <div class="title">Village Social Playground</div>
      <div class="clock"><b>Day ${st.day}</b> &middot; ${st.phase === 'day' ? 'Work hours' : 'Supper at the inn'}</div>
      <div class="grp">
        ${btn(st.phase === 'day' ? 'To evening' : 'To morning', () => advance(0), '', 'Let every villager take one turn')}
        ${btn('+1 Day', () => advance(1), 'pri')}
        ${btn('+10 Days', () => advance(10), 'pri')}
      </div>
      <div class="grp">
        ${btn("Load 'Dead Husband's Ghost' Demo Scenario", () => reset(true), 'ghost')}
        ${btn('Reset village', () => reset(false))}
        <label class="seed">seed <input id="seed" type="number" value="${ui.seed}" min="1" max="99999"></label>
      </div>
      <div class="me">You: <b>${P(me()).coin}</b> coin &middot; <span title="How hard the guards are looking for you. It rises when a crime of yours is reported and cools by 5 a day.">wanted level <b class="${heat > 0 ? 'hot' : ''}">${heat}</b></span> &middot; at ${esc(placeName(P(me()).at))}</div>`;
    $('seed').addEventListener('change', (e) => {
      ui.seed = Math.max(1, Number(e.target.value) | 0);
      reset(!!ui.ghost);
      render();
    });
  }

  // ---- left: villagers + world events
  function renderPeople() {
    const st = ui.st;
    const rows = st.people.filter((p) => !p.isPlayer).map((p) => {
      const stance = S.stanceOf(st, p.id, me());
      const kin = [];
      for (const o of st.people) {
        if (o.id === p.id) continue;
        for (const k of S.kinKinds(st, p.id, o.id)) if (k === 'spouse' || k === 'lover' || k === 'rival') kin.push(`${k} of ${o.isPlayer ? 'YOU' : o.short}`);
      }
      return `<div class="person ${p.id === ui.sel ? 'sel' : ''} ${p.alive ? '' : 'dead'}" ${act(() => { ui.sel = p.id; ui.claim = null; ui.askAll = false; ui.factsAll = false; })}>
        <div class="pn">${esc(p.name)} ${p.alive ? chip(stance, STANCE_COLOR[stance], 'title="How they feel about you"') : chip('dead', 'mute')}</div>
        <div class="pr">${esc(p.role)} &middot; ${p.alive ? esc(placeName(p.at)) : 'the grave'}${kin.length ? ` &middot; <i>${esc(kin.join(', '))}</i>` : ''}</div>
      </div>`;
    }).join('');
    const bakery = st.places.find((x) => x.id === 'bakery');
    const owner = bakery && bakery.ownerId !== null ? bakery.ownerId : null;
    const blast = () => {
      const there = S.presentAt(st, 'bakery');
      const w = ui.seen ? (owner !== null && !there.includes(owner) ? there.concat([owner]) : there) : [];
      worldEvent({ type: 'place_damaged', actorId: me(), place: 'bakery', witnesses: w });
    };
    $('left').innerHTML = `
      <h3>${st.people.filter((p) => !p.isPlayer).length} villagers <span class="sub">click to talk &middot; scroll for all</span></h3>
      <div class="people">${rows}</div>
      <h3>Make something happen</h3>
      <div class="events">
        ${btn('I blew up the Bakery', blast, 'evt bad')}
        ${btn('I repaired the Bakery', () => worldEvent({ type: 'place_repaired', actorId: me(), place: 'bakery' }), 'evt good')}
        <label class="chk"><input type="checkbox" id="seen" ${ui.seen ? 'checked' : ''}> The baker sees me blow it up</label>
        ${btn("I repaired Elder Bai's roof", () => worldEvent({ type: 'place_repaired', actorId: me(), place: 'hall' }), 'evt good')}
        ${btn('I killed the Cave Ogre', () => worldEvent({ type: 'monster_slain', actorId: me(), what: 'the Cave Ogre' }), 'evt good')}
        ${btn('I fought off a raid', () => worldEvent({ type: 'raid_repelled', actorId: me() }), 'evt good')}
        ${btn(`I punched ${P(ui.sel).short}`, () => worldEvent({ type: 'assault', actorId: me(), victimId: ui.sel }), 'evt bad')}
        ${btn(`I picked ${P(ui.sel).short}'s pocket (unseen)`, () => worldEvent({ type: 'theft', actorId: me(), victimId: ui.sel, witnesses: [] }), 'evt bad')}
      </div>`;
    $('seen').addEventListener('change', (e) => { ui.seen = e.target.checked; });
  }

  // ---- middle: the conversation
  function sliderBar(label, v) {
    const pct = Math.abs(v) / 2;
    return `<div class="sl"><span>${label}</span><div class="bar"><i class="${v < 0 ? 'neg' : 'pos'}" style="width:${pct}%;${v < 0 ? `right:50%` : `left:50%`}"></i></div><b>${v > 0 ? '+' : ''}${v}</b></div>`;
  }
  function tieRow(label, t) {
    const cell = (k, v) => `<span class="tv ${v > 0 ? (k === 'fear' || k === 'awkwardness' ? 'neg' : 'pos') : v < 0 ? 'neg' : ''}">${k === 'awkwardness' ? 'awkward' : k} <b>${v}</b></span>`;
    return `<div class="tie"><span class="tl">${label}</span>${S.TIE_AXES.map((k) => cell(k, t[k])).join('')}</div>`;
  }

  function composerHtml(target, comp) {
    const st = ui.st;
    const tabs = [['ask', 'Ask about'], ['tell', 'Tell about'], ['flatter', 'Flatter'], ['escalate', 'Escalate'], ['mock', 'Mock'], ['request', 'Request'], ['offer', 'Offer'], ['report', 'Report']];
    const tabRow = tabs.map(([k, label]) => `<button class="tab ${ui.verb === k ? 'on' : ''}" ${act(() => { ui.verb = k; ui.claim = null; })}>${label}</button>`).join('');
    const opt = (label, block, cls) => btn(label, () => say(target.id, block), `opt ${cls || ''}`);
    let body = '';
    if (ui.verb === 'ask') {
      // Curated by the engine: only who and what is relevant to THIS villager right now.
      const rel = (o, topic, cls) => `<button class="opt rel ${cls}" title="${esc(cap(o.why))}" ${act(() => say(target.id, { verb: 'ask_about', topic }))}>${esc(o.label)}<span class="why">${esc(o.why)}</span></button>`;
      const facts = ui.factsAll ? comp.askFacts : comp.askFacts.slice(0, 4);
      const moreFacts = comp.askFacts.length > 4 ? btn(ui.factsAll ? 'Fewer facts' : `All ${comp.askFacts.length} facts...`, () => { ui.factsAll = !ui.factsAll; }, 'more') : '';
      const everyone = comp.askPeople.filter((o) => o.value !== me());
      const all = ui.askAll ? `<div class="allbox">
          <input id="ask-filter" type="search" placeholder="Search villagers and places..." value="${esc(ui.askFilter)}" autocomplete="off">
          <div class="row"><span class="rl">All villagers</span>${everyone.map((o) => opt(o.label, { verb: 'ask_about', topic: { t: 'person', id: o.value } }, 'p any')).join('')}</div>
          <div class="row"><span class="rl">All places</span>${comp.askPlaces.map((o) => opt(o.label, { verb: 'ask_about', topic: { t: 'place', id: o.value } }, 'pl any')).join('')}</div>
        </div>` : '';
      body = `<div class="row"><span class="rl">Them</span>${opt('How are you?', { verb: 'ask_about', topic: { t: 'self' } })}${opt('What do you need?', { verb: 'ask_about', topic: { t: 'need' } })}${opt('Any news?', { verb: 'ask_about', topic: { t: 'rumor' } })}${opt('What do you make of me?', { verb: 'ask_about', topic: { t: 'person', id: me() } })}</div>
        <div class="row"><span class="rl">Relevant people</span>${comp.relevantPeople.map((o) => rel(o, { t: 'person', id: o.value }, 'p')).join('')}</div>
        <div class="row"><span class="rl">Relevant places</span>${comp.relevantPlaces.map((o) => rel(o, { t: 'place', id: o.value }, 'pl')).join('')}${btn(ui.askAll ? 'Hide full list' : 'All villagers / places...', () => { ui.askAll = !ui.askAll; ui.askFilter = ''; }, 'more', `Everyone else: ${everyone.length} villagers, ${comp.askPlaces.length} places`)}</div>
        ${all}
        <div class="row"><span class="rl">A fact you know</span>${facts.map((o) => opt(o.label, { verb: 'ask_about', topic: { t: 'fact', id: o.value } }, 'f')).join('') || '<i class="none">You know no facts yet. Ask for news.</i>'}${moreFacts}</div>`;
    } else if (ui.verb === 'tell') {
      const people = st.people.filter((p) => !p.isPlayer);
      const sel = (idAttr, opts) => `<select id="${idAttr}">${opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`;
      body = `<div class="row"><span class="rl">A fact you know</span>${comp.tellFacts.map((o) => opt(o.label, { verb: 'tell_about', factId: o.value }, 'f')).join('') || '<i class="none">You know no facts yet.</i>'}</div>
        <div class="row"><span class="rl">A claim (true or not)</span>
          ${sel('c-who', [['me', 'I'], ...people.map((p) => [String(p.id), p.name])])}
          ${sel('c-verb', [['saw_ghost', 'saw the ghost of'], ['stole_from', 'stole from'], ['assaulted', 'attacked'], ['affair_with', 'began an affair with'], ['skims', 'skims the treasury'], ['blew_up', 'blew up (place)']])}
          ${sel('c-obj', [...people.map((p) => [String(p.id), p.name + (p.alive ? '' : ' (dead)')])])}
          ${sel('c-place', st.places.map((pl) => [pl.id, pl.name]))}
          ${btn('Choose proof', () => {
            const who = $('c-who').value === 'me' ? me() : Number($('c-who').value);
            const verb = $('c-verb').value;
            const c = { verb, subject: who };
            if (verb === 'blew_up') c.place = $('c-place').value;
            else if (verb !== 'skims') c.object = Number($('c-obj').value);
            ui.claim = c;
          }, 'opt go')}
        </div>
        ${ui.claim ? `<div class="row proof"><span class="rl">Back it with</span>${opt('(nothing: just say it)', { verb: 'tell_about', claim: ui.claim }, 'go')}${comp.supports.map((o) => opt(o.label, { verb: 'tell_about', claim: ui.claim, supportFactId: o.value }, 'f')).join('')}</div>` : ''}`;
    } else if (ui.verb === 'flatter') {
      body = comp.flatterTargets.map((t) => `<div class="row"><span class="rl">${cap(t)}</span>${comp.flatterTones.map((tone) => opt(cap(tone), { verb: 'flatter', target: t, tone })).join('')}</div>`).join('');
    } else if (ui.verb === 'escalate') {
      const names = { touch: 'Light hand touch', hug: 'Hug', kiss: 'Kiss', confess: 'Private confession' };
      body = `<div class="row"><span class="rl">Move</span>${comp.moves.map((m) => opt(names[m], { verb: 'escalate', move: m })).join('')}</div>
        <div class="hintline">No locks: every move is judged against kinship, romance, affection, honor and who is watching.</div>`;
    } else if (ui.verb === 'mock') {
      const names = { weakness: 'Weakness', defeat: 'Past defeat', greed: 'Greed', cowardice: 'Cowardice', lineage: 'Lineage' };
      body = comp.mockTargets.map((t) => `<div class="row"><span class="rl">${names[t]}</span>${opt('In private', { verb: 'mock', target: t, publicly: false })}${opt('In public', { verb: 'mock', target: t, publicly: true }, 'bad')}</div>`).join('');
    } else if (ui.verb === 'request') {
      const names = { favor: 'A favor', coin: 'Ten coins', duel: 'A duel', marriage: 'Their hand in marriage' };
      body = `<div class="row"><span class="rl">Ask for</span>${comp.requests.map((w) => opt(names[w], { verb: 'request', what: w })).join('')}</div>
        <div class="row"><span class="rl">Blackmail with</span>${comp.leverage.map((o) => `<span class="pair">${esc(o.label)} ${opt('favor', { verb: 'request', what: 'favor', leverageFactId: o.value }, 'bad')}${opt('coin', { verb: 'request', what: 'coin', leverageFactId: o.value }, 'bad')}</span>`).join('') || '<i class="none">You know nothing damaging about them.</i>'}</div>`;
    } else if (ui.verb === 'offer') {
      body = `<div class="row"><span class="rl">Offer</span>${opt('A gift (5 coin)', { verb: 'offer', what: 'gift' })}${opt('10 coins', { verb: 'offer', what: 'coins', amount: 10 })}${opt('30 coins', { verb: 'offer', what: 'coins', amount: 30 })}${opt('Thanks', { verb: 'offer', what: 'thanks' })}${opt('An apology', { verb: 'offer', what: 'apology' })}</div>`;
    } else {
      body = `<div class="row"><span class="rl">A crime you know of</span>${comp.reportFacts.map((o) => opt(o.label, { verb: 'report', factId: o.value }, 'f')).join('') || '<i class="none">You know of no crimes.</i>'}</div>
        <div class="hintline">${target.isGuard ? 'A guard who believes you acts on it.' : `${esc(target.name)} is no guard, but will hear you out.`}</div>`;
    }
    return `<div class="tabs">${tabRow}</div><div class="comp">${body}</div>`;
  }

  function transcriptHtml(from, to) {
    if (ui.transcript.length === 0) return from === 0 ? '<div class="empty">Pick a prompt below. Names, places and <span class="lk lk-fact">facts</span> in replies are links: click one for follow-up questions.</div>' : '';
    return ui.transcript.slice(from, to).map((e, i) => {
      const idx = from + i;
      if (e.incoming) return `<div class="turn in"><div class="who">${esc(P(e.fromId).name)} came to you <span class="sub">day ${e.day}</span></div><div class="reply">"${esc(e.text)}"</div></div>`;
      const r = e.r;
      const to = P(r.toId);
      let why = '';
      if (r.reasons.length) {
        const bar = r.reasons.filter((x) => /^Needed/.test(x.label));
        const rows = r.reasons.filter((x) => !/^Needed/.test(x.label) && x.delta !== 0);
        const total = rows.reduce((s, x) => s + x.delta, 0);
        const need = bar.length ? -bar[0].delta : r.block.verb === 'tell_about' || r.block.verb === 'report' ? S.BELIEF_THRESHOLD : null;
        const head = need === null ? `Why? They weighed it at ${total}` : `Why? They weighed it at ${total}; it needed ${need}`;
        why = `<details ${idx === 0 ? 'open' : ''}><summary>${head}</summary><table class="why">${rows.map((x) => `<tr><td class="${x.delta > 0 ? 'pos' : 'neg'}">${x.delta > 0 ? '+' : ''}${x.delta}</td><td>${esc(x.label)}</td></tr>`).join('')}<tr class="sum"><td>${total}</td><td>total${need === null ? '' : ` (needed ${need})`}</td></tr></table></details>`;
      }
      let follow = '';
      if (e.open >= 0 && r.parts[e.open]) {
        follow = `<div class="follow">${S.followUps(ui.st, me(), r.toId, r.parts[e.open]).map((f) => btn(f.label, () => say(r.toId, f.block), 'opt')).join('')}</div>`;
      } else if (idx === 0 && r.followUps.length) {
        follow = `<div class="follow">${r.followUps.slice(0, 5).map((f) => btn(f.label, () => say(r.toId, f.block), 'opt')).join('')}</div>`;
      }
      return `<div class="turn ${idx === 0 ? 'latest' : ''}">
        <div class="said"><span class="who">You</span> ${partsHtml(r.said) || '<i>(nothing)</i>'}${r.witnesses.length ? ` <span class="sub">overheard by ${esc(r.witnesses.map((w) => P(w).short).join(', '))}</span>` : ' <span class="sub">in private</span>'}</div>
        <div class="reply"><span class="who">${esc(to.name)}</span> ${partsHtml(r.parts, e)}</div>
        <div class="badges">${leadHtml(r)}${stanceHtml(r)}${r.badges.map(badgeHtml).join('')}</div>${why}${follow}
      </div>`;
    }).join('');
  }

  function renderTalk() {
    const st = ui.st;
    const t = P(ui.sel);
    if (!t.alive) {
      $('mid').innerHTML = `<div class="card"><h2>${esc(t.name)}</h2><p class="sub">${esc(t.role)} &middot; dead. You cannot talk to the dead, but the living still remember them.</p></div><div class="transcript">${transcriptHtml(0)}</div>`;
      return;
    }
    const sug = S.suggestBlocks(st, me(), t.id);
    for (const key of ['askFacts', 'tellFacts', 'supports', 'reportFacts', 'leverage']) {
      const seenLabels = new Set();
      sug.composer[key] = sug.composer[key].filter((o) => !seenLabels.has(o.label) && seenLabels.add(o.label));
    }
    const near = S.overhearers(st, me(), t.id, false);
    const toMe = S.peekTie(st, t.id, me());
    const bonds = [];
    for (const o of st.people) for (const k of S.kinKinds(st, t.id, o.id)) bonds.push(`${k} of ${o.isPlayer ? 'YOU' : o.name}`);
    const demo = !ui.ghost ? '' : !ui.demoOpen ? `<div class="demo slim"><b>Dead Husband's Ghost demo.</b> ${btn('Show the steps', () => { ui.demoOpen = true; }, 'mini')}</div>` : `<div class="demo">${btn('Hide', () => { ui.demoOpen = false; }, 'mini right')}<b>Dead Husband's Ghost.</b> Widow Su Lan's husband Jiang He drowned. Only she, her twin Su Mei and the dead man knew one private memory.
      <ol><li>Ask <b>Su Mei</b> about Jiang He: she is guarded. ${btn('Go to Su Mei', () => { ui.sel = ui.ghost.twinId; }, 'mini')}</li>
      <li>Offer her a gift, tick <i>Pull aside</i>, ask again: <b>Secret Learned</b>.</li>
      <li>Go to <b>Widow Su Lan</b>: the top prompt is now the ghost claim + proof. ${btn('Go to Su Lan', () => { ui.sel = ui.ghost.widowId; }, 'mini')}</li>
      <li>Want to see her refuse first? Open the <i>Tell about</i> tab, set the bottom row to "I / saw the ghost of / Jiang He", press <i>Choose proof</i>, then pick <i>(nothing: just say it)</i>.</li>
      <li>Press +1 Day a few times: if the widow tells her sister, the con comes apart.</li></ol></div>`;
    $('mid').innerHTML = `${demo}
      <div class="card">
        <div class="ch">
          <div><h2>${esc(t.name)}</h2><div class="sub">${esc(t.role)} &middot; at ${esc(placeName(t.at))} &middot; mood ${t.mood} &middot; ${t.coin} coin</div></div>
          <div class="voice">${chip(t.voice, 'voice')}<div class="sub">${esc(S.VOICE_BLURB[t.voice])}</div></div>
        </div>
        <div class="cols">
          <div class="sliders">${S.SLIDER_IDS.map((k) => sliderBar(k, t.sliders[k])).join('')}</div>
          <div class="meta">
            <div><span class="ml">Wants</span>${t.wants.map((w) => chip(w, 'want')).join('')}</div>
            <div><span class="ml">Traits</span>${t.traits.map((w) => chip(w.replace('_', ' '), 'trait')).join('') || '<i class="none">none</i>'}</div>
            <div><span class="ml">Bonds</span>${bonds.length ? esc(bonds.join(', ')) : '<i class="none">none</i>'}</div>
            <div><span class="ml">Knows</span>${t.knownFacts.size} facts</div>
          </div>
        </div>
        ${tieRow('Feels about you', toMe)}
      </div>
      <div class="transcript">${transcriptHtml(0, 1)}</div>
      <div class="card talk">
        <div class="privacy">
          <label class="chk"><input type="checkbox" id="priv" ${ui.privacy ? 'checked' : ''}> Pull aside (private)</label>
          <span class="sub">${ui.privacy ? 'Nobody will overhear.' : near.length ? `Within earshot: ${esc(near.map((w) => P(w).short).join(', '))}` : 'Nobody else is within earshot.'}</span>
        </div>
        <div class="quick">${sug.quick.map((q) => btn(q.label, () => say(t.id, q.block), 'q', q.hint || '')).join('')}</div>
        ${composerHtml(t, sug.composer)}
      </div>
      ${ui.transcript.length > 1 ? `<h3>Earlier conversations <span class="sub">all villagers, newest first</span></h3><div class="transcript">${transcriptHtml(1)}</div>` : ''}`;
    $('priv').addEventListener('change', (e) => { ui.privacy = e.target.checked; render(); });
    const filter = $('ask-filter');
    if (filter) {
      const apply = () => {
        const q = ui.askFilter.trim().toLowerCase();
        document.querySelectorAll('.allbox button.any').forEach((b) => { b.hidden = q !== '' && !b.textContent.toLowerCase().includes(q); });
      };
      filter.addEventListener('input', () => { ui.askFilter = filter.value; apply(); });
      apply();
    }
  }

  // ---- right: chronicle / web / facts / brain / effects
  function chronicleHtml() {
    const st = ui.st;
    const filters = [['drama', 'Drama only'], ['all', 'Everything'], ['you', 'Involving you'], ['them', `Involving ${P(ui.sel).short}`]];
    const dull = { Chat: 1, AskNews: 1, ask_about: 1 };
    const keep = (e) => {
      if (ui.chronFilter === 'all') return true;
      if (ui.chronFilter === 'you') return e.actorId === me() || e.targetId === me() || e.tags.includes('player');
      if (ui.chronFilter === 'them') return e.actorId === ui.sel || e.targetId === ui.sel;
      return !dull[e.card] && !(e.card === 'GiftFriend' && e.actorId !== me() && e.targetId !== me());
    };
    const rows = [];
    let lastDay = -1;
    let shown = 0;
    for (let i = st.chronicle.length - 1; i >= 0 && shown < 250; i--) {
      const e = st.chronicle[i];
      if (!keep(e)) continue;
      shown++;
      if (e.day !== lastDay) { rows.push(`<div class="dayhdr">Day ${e.day}</div>`); lastDay = e.day; }
      const extra = e.badges.filter((b) => !e.text.includes(b));
      const tone = e.tags.includes('crime') || e.card === 'Betrayal' || e.card === 'Rivalry' || e.card === 'Duel' ? 'bad' : e.card === 'Romance' || e.card === 'Wedding' || e.card === 'Friendship' || e.card === 'Peace' ? 'good' : '';
      rows.push(`<div class="ev ${tone}"><span class="card-tag">${esc(cardName(e.card))}</span> <span class="ph">${e.phase === 'day' ? 'daytime' : 'evening'}, ${esc(placeName(e.place))}</span><div class="evt">${esc(e.text)}</div>${extra.length ? `<div class="evb">${extra.map((b) => `<span class="badge neutral">${esc(b)}</span>`).join('')}</div>` : ''}</div>`);
    }
    const s = st.stats;
    return `<div class="filters">${filters.map(([k, l]) => `<button class="tab ${ui.chronFilter === k ? 'on' : ''}" ${act(() => { ui.chronFilter = k; })}>${esc(l)}</button>`).join('')}</div>
      <div class="stats">Newest first. Villagers talking among themselves call you "the wanderer". So far: ${count(s.conversations, 'conversation', 'conversations')} &middot; ${count(s.gossip, 'piece of gossip passed on', 'pieces of gossip passed on')} &middot; ${count(s.friendships, 'new friendship', 'new friendships')} &middot; ${count(s.rivalries, 'new rivalry', 'new rivalries')} &middot; ${count(s.romances, 'romance', 'romances')} &middot; ${count(s.weddings, 'wedding', 'weddings')} &middot; ${count(s.duels, 'duel', 'duels')} &middot; ${count(s.reports, 'crime report', 'crime reports')} &middot; ${count(s.liesCaught, 'lie caught', 'lies caught')}</div>
      <div class="scroll">${rows.join('') || '<div class="empty">Nothing yet. Press +1 Day.</div>'}</div>`;
  }

  const EDGE = { spouse: '#ff6fae', lover: '#ff6fae', friend: '#4fd08a', rival: '#ff5d5d', sibling: '#8fa3bd', parent: '#8fa3bd', child: '#8fa3bd' };
  function webHtml() {
    const st = ui.st;
    const nodes = st.people.filter((p) => p.alive);
    const R = 205;
    const cx = 300;
    const cy = 262;
    const pos = {};
    nodes.forEach((p, i) => {
      const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
      pos[p.id] = { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R, a };
    });
    const edges = S.relationshipWeb(st, 30).filter((e) => pos[e.a] && pos[e.b]);
    const lines = edges.map((e) => {
      const hot = e.a === ui.sel || e.b === ui.sel;
      let color = e.bond ? EDGE[e.bond] : e.romance >= 40 ? '#ff6fae' : e.warmth > 0 ? '#4fd08a' : '#ff5d5d';
      const w = e.bond === 'spouse' ? 4 : e.bond ? 2.6 : 1.4;
      const dash = e.bond === 'lover' ? '7 4' : !e.bond && e.romance >= 40 ? '2 4' : '';
      return `<line x1="${pos[e.a].x.toFixed(1)}" y1="${pos[e.a].y.toFixed(1)}" x2="${pos[e.b].x.toFixed(1)}" y2="${pos[e.b].y.toFixed(1)}" stroke="${color}" stroke-width="${hot ? w + 1.5 : w}" stroke-dasharray="${dash}" opacity="${hot ? 1 : e.bond ? 0.8 : 0.5}"><title>${esc(P(e.a).name)} and ${esc(P(e.b).name)}: ${e.bond || (e.romance >= 40 ? 'attraction' : e.warmth > 0 ? 'warm' : 'cold')} (warmth ${e.warmth}, romance ${e.romance})</title></line>`;
    }).join('');
    const dots = nodes.map((p) => {
      const q = pos[p.id];
      const right = Math.cos(q.a) >= -0.01;
      const lx = q.x + Math.cos(q.a) * 14;
      const ly = q.y + Math.sin(q.a) * 14 + 4;
      const stance = p.isPlayer ? 'neutral' : S.stanceOf(st, p.id, me());
      const fill = p.isPlayer ? '#ffffff' : { hostile: '#ff5d5d', wary: '#f0a94a', neutral: '#9fb0c6', friendly: '#4fd08a', devoted: '#ff6fae' }[stance];
      return `<g class="node" ${p.isPlayer ? '' : act(() => { ui.sel = p.id; })}><circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="${p.id === ui.sel ? 10 : 7}" fill="${fill}" stroke="${p.id === ui.sel ? '#fff' : '#10151d'}" stroke-width="2"/><text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" class="${p.id === ui.sel ? 'seln' : ''}">${esc(p.isPlayer ? 'YOU' : p.short)}</text></g>`;
    }).join('');
    const t = P(ui.sel);
    const rows = st.people.filter((o) => o.id !== t.id && o.alive).map((o) => {
      const ab = S.peekTie(st, t.id, o.id);
      const ba = S.peekTie(st, o.id, t.id);
      const k = S.kinKinds(st, t.id, o.id).join(', ');
      const strength = Math.abs(ab.affection) + Math.abs(ba.affection) + ab.romance + ba.romance + (k ? 200 : 0);
      return { o, ab, ba, k, strength };
    }).sort((x, y) => y.strength - x.strength).slice(0, 9);
    const num = (v, bad) => `<td class="${v > 0 ? (bad ? 'neg' : 'pos') : v < 0 ? 'neg' : 'zero'}">${v}</td>`;
    const table = `<table class="ties"><tr class="grp"><th></th><th></th><th colspan="6">how ${esc(t.short)} feels about them</th><th colspan="2" class="sep">how they feel back</th></tr><tr><th>toward</th><th>bond</th><th>trust</th><th>affection</th><th>respect</th><th>fear</th><th>romance</th><th>awkward</th><th class="sep">affection</th><th>romance</th></tr>
      ${rows.map((r) => `<tr><td class="nm">${esc(r.o.isPlayer ? 'YOU' : r.o.short)}</td><td class="bd">${esc(r.k)}</td>${num(r.ab.trust)}${num(r.ab.affection)}${num(r.ab.respect)}${num(r.ab.fear, true)}${num(r.ab.romance)}${num(r.ab.awkwardness, true)}<td class="sep ${r.ba.affection > 0 ? 'pos' : r.ba.affection < 0 ? 'neg' : 'zero'}">${r.ba.affection}</td>${num(r.ba.romance)}</tr>`).join('')}</table>`;
    return `<div class="legend"><span><i style="background:#ff6fae"></i>spouse / lover / attraction</span><span><i style="background:#4fd08a"></i>friend / warm</span><span><i style="background:#ff5d5d"></i>rival / cold</span><span><i style="background:#8fa3bd"></i>family</span></div>
      <div class="legend">Lines: thick = a named bond, thin = a feeling without a name yet, dashed = lovers or attraction.</div>
      <div class="legend">Dots, by how they feel about you: <span><b class="dot" style="background:#ff5d5d"></b>hostile</span><span><b class="dot" style="background:#f0a94a"></b>wary</span><span><b class="dot" style="background:#9fb0c6"></b>neutral</span><span><b class="dot" style="background:#4fd08a"></b>friendly</span><span><b class="dot" style="background:#ff6fae"></b>devoted</span><span><b class="dot" style="background:#ffffff"></b>you</span></div>
      <svg viewBox="0 0 600 524" class="web">${lines}${dots}</svg>
      <h4>${esc(t.name)}: strongest ties <span class="sub">(each from -100 to 100)</span></h4>${table}`;
  }

  function factsHtml() {
    const st = ui.st;
    const filters = [['all', 'All facts (god view)'], ['you', 'Known to you'], ['them', `Known to ${P(ui.sel).short}`], ['secret', 'Secrets'], ['lies', 'Lies']];
    const keep = (f) => ui.factFilter === 'all' || (ui.factFilter === 'you' && f.knowerIds.has(me())) || (ui.factFilter === 'them' && f.knowerIds.has(ui.sel)) || (ui.factFilter === 'secret' && f.secret) || (ui.factFilter === 'lies' && !f.truth);
    const rows = [];
    for (let i = st.facts.length - 1; i >= 0 && rows.length < 150; i--) {
      const f = st.facts[i];
      if (!keep(f)) continue;
      const knowers = [];
      f.knowerIds.forEach((k) => knowers.push(k));
      knowers.sort((a, b) => a - b);
      const who = knowers.map((k) => {
        const p = P(k);
        const doubts = p.disbelieved.has(f.id);
        return `<span class="kn ${k === me() ? 'me' : ''} ${doubts ? 'doubt' : ''} ${p.alive ? '' : 'dead'}" title="${esc(p.name)}${doubts ? ' (knows it is false)' : ''}${p.alive ? '' : ' (dead)'}" ${p.isPlayer ? '' : act(() => { ui.sel = k; })}>${esc(p.isPlayer ? 'YOU' : p.short)}</span>`;
      }).join('');
      const unsure = st.people.filter((p) => p.unsure.has(f.id)).length;
      rows.push(`<div class="fact ${f.truth ? '' : 'lie'}">
        <div class="fh">${chip(f.kind.replace('_', ' '), 'kind k-' + f.kind)}${f.secret ? chip('secret', 'warn') : ''}${f.truth ? '' : chip('LIE by ' + (f.sourceId === me() ? 'you' : f.sourceId !== null ? P(f.sourceId).short : '?'), 'bad')}${f.resolved ? chip('resolved', 'mute') : ''}<span class="sub">#${f.id} &middot; day ${f.day} &middot; juice ${f.weight}</span></div>
        <div class="ft">${esc(S.factText(st, f))}</div>
        <div class="fk"><span class="sub">${knowers.length} know${knowers.length === 1 ? 's' : ''}${unsure ? `, ${unsure} heard and doubted` : ''}:</span> ${who}</div>
      </div>`);
    }
    return `<div class="filters">${filters.map(([k, l]) => `<button class="tab ${ui.factFilter === k ? 'on' : ''}" ${act(() => { ui.factFilter = k; })}>${esc(l)}</button>`).join('')}</div>
      <div class="stats">${st.facts.length} facts in the graph. A villager can only speak of, act on or cite a fact whose list includes them. <span class="kn doubt">struck through</span> = knows it is a lie.</div>
      <div class="scroll">${rows.join('') || '<div class="empty">No facts match.</div>'}</div>`;
  }

  function brainHtml() {
    const st = ui.st;
    const t = P(ui.sel);
    const opts = S.scoreCards(st, t.id).slice(0, 10);
    const rows = opts.map((o, i) => `<div class="opt-card ${i === 0 && o.score >= 16 ? 'top' : ''}">
        <div class="oh"><b>${o.score}</b> <span class="card-tag">${esc(cardName(o.card))}</span> ${esc(o.label)}</div>
        <div class="or">${o.reasons.map((r) => `<span class="${r.delta > 0 ? 'pos' : 'neg'}">${r.delta > 0 ? '+' : ''}${r.delta} ${esc(r.label)}</span>`).join('')}</div>
      </div>`).join('');
    return `<div class="stats"><b>${esc(t.name)}</b> right now (${st.phase}, at ${esc(placeName(t.at))}). Each turn they play the best-scoring card (plus a little seeded noise) if it clears 16. Every card goes through the same speak() rules you use.</div>
      <div class="scroll">${rows || '<div class="empty">Nothing they want to do.</div>'}</div>`;
  }

  function effectsHtml() {
    return `<div class="stats">What the social engine hands back to the game: crime reports, wanted level, duel challenges, things villagers walk up and say to you, coin changing hands, changes of heart.</div>
      <div class="scroll">${ui.effects.map((e) => `<div class="fx fx-${e.kind}"><span class="card-tag">${e.kind}</span> <span class="sub">day ${e.day}</span> ${esc(e.text)}</div>`).join('') || '<div class="empty">No effects yet.</div>'}</div>`;
  }

  function renderRight() {
    const tabs = [['chronicle', 'Village Drama Chronicle'], ['web', 'Relationship Web'], ['facts', 'Fact Graph'], ['brain', 'Brain'], ['effects', `To game (${ui.effects.length})`]];
    const body = ui.tab === 'chronicle' ? chronicleHtml() : ui.tab === 'web' ? webHtml() : ui.tab === 'facts' ? factsHtml() : ui.tab === 'brain' ? brainHtml() : effectsHtml();
    $('right').innerHTML = `<div class="tabs big">${tabs.map(([k, l]) => `<button class="tab ${ui.tab === k ? 'on' : ''}" ${act(() => { ui.tab = k; })}>${esc(l)}</button>`).join('')}</div><div class="pane pane-${ui.tab}">${body}</div>`;
  }

  function render() {
    const list = document.querySelector('.people');
    const listTop = list ? list.scrollTop : 0;
    acts = [];
    if (!P(ui.sel) || P(ui.sel).isPlayer) ui.sel = 1;
    renderHeader();
    renderPeople();
    renderTalk();
    renderRight();
    // Rebuilding the list must not throw away where the user had scrolled it to.
    const fresh = document.querySelector('.people');
    if (fresh) {
      fresh.scrollTop = listTop;
      const sel = fresh.querySelector('.person.sel');
      if (sel && (sel.offsetTop < fresh.scrollTop || sel.offsetTop + sel.offsetHeight > fresh.scrollTop + fresh.clientHeight)) sel.scrollIntoView({ block: 'nearest' });
    }
  }

  reset(false);
  render();
  // Handy for poking at the engine from the DevTools console.
  window.playground = { ui, render, say, advance, reset: (g) => { reset(g); render(); } };
}

const css = `
:root{--bg:#0e131a;--panel:#161d27;--panel2:#1c2531;--line:#2a3545;--text:#e6ecf3;--mute:#a3b0c2;--good:#4fd08a;--bad:#ff6b6b;--warn:#f0a94a;--love:#ff6fae;--link:#7cc4ff;--gold:#ffd166}
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
button{font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:5px 10px;cursor:pointer}
button:hover{border-color:#5b6f8a;background:#243142}
button.pri{background:#24456b;border-color:#3b6ea5}
button.ghost{background:#3a2a55;border-color:#7a5bb5}
select,input[type=number]{font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:4px 6px}
h2{margin:0;font-size:19px} h3{margin:12px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute)} h4{margin:10px 0 4px;font-size:13px}
.sub{color:var(--mute);font-size:12.5px;font-weight:400}
#hdr{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;padding:8px 14px;background:var(--panel);border-bottom:1px solid var(--line)}
#hdr .title{font-weight:700;font-size:16px} #hdr .clock{font-size:15px} #hdr .grp{display:flex;gap:6px;align-items:center} #hdr .me{margin-left:auto;color:var(--mute)} #hdr .me b{color:var(--gold)} #hdr .me b.hot{color:var(--bad)}
.seed input{width:70px}
*{scrollbar-width:thin;scrollbar-color:#4a5c75 transparent} ::-webkit-scrollbar{width:9px;height:9px} ::-webkit-scrollbar-thumb{background:#4a5c75;border-radius:5px} ::-webkit-scrollbar-track{background:transparent}
body{display:flex;flex-direction:column}
#app{flex:1;display:grid;grid-template-columns:270px minmax(420px,1fr) minmax(430px,560px);gap:10px;padding:10px;min-height:0}
#left,#mid,#right{overflow:auto;min-height:0}
#left{display:flex;flex-direction:column;overflow:hidden} #left h3{flex:none} .people{flex:1;overflow-y:scroll;position:relative;min-height:120px;border-bottom:1px solid var(--line)} .events{flex:none}
#left,#right{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 10px}
.person{padding:6px 8px;border-radius:7px;border:1px solid transparent;cursor:pointer}
.person:hover{background:var(--panel2)} .person.sel{background:#213149;border-color:#3b6ea5} .person.dead{opacity:.55}
.pn{font-weight:600} .pr{color:var(--mute);font-size:12.5px}
.chip{display:inline-block;font-size:11px;padding:1px 7px;border-radius:10px;background:#263243;color:var(--mute);margin-left:4px;vertical-align:1px}
.chip.good{background:#173a2a;color:var(--good)} .chip.bad{background:#48201f;color:var(--bad)} .chip.warn{background:#44321a;color:var(--warn)} .chip.love{background:#4a1f37;color:var(--love)} .chip.mute{color:var(--mute)}
.chip.want{background:#1f3350;color:#9fc6ff;margin-left:0;margin-right:4px} .chip.trait{background:#33284a;color:#c9b3ff;margin-left:0;margin-right:4px} .chip.voice{background:#3d3520;color:var(--gold);font-size:12px;margin-left:0}
.events{display:grid;grid-template-columns:1fr 1fr;gap:4px} .events .chk{grid-column:1/3} .evt.bad{border-color:#7a3434} .evt.good{border-color:#2f6a4b} button.evt{text-align:left;font-size:12.5px;padding:4px 7px;line-height:1.25}
.chk{font-size:13px;color:var(--mute);display:flex;gap:6px;align-items:center}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px}
.ch{display:flex;justify-content:space-between;gap:12px} .voice{text-align:right;max-width:46%}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:8px 0}
.sl{display:grid;grid-template-columns:64px 1fr 38px;gap:6px;align-items:center;font-size:12px} .sl b{text-align:right}
.bar{position:relative;height:8px;background:#222c3a;border-radius:4px} .bar:after{content:"";position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#52627a}
.bar i{position:absolute;top:0;bottom:0;border-radius:4px} .bar i.pos{background:var(--good)} .bar i.neg{background:var(--bad)}
.meta{font-size:13px;display:flex;flex-direction:column;gap:4px} .ml{display:inline-block;width:52px;color:var(--mute);font-size:12px}
.tie{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;border-top:1px solid var(--line);padding-top:7px;align-items:center} .tl{color:var(--mute);min-width:96px}
.tv{color:var(--mute)} .tv b{color:var(--text)} .tv.pos b{color:var(--good)} .tv.neg b{color:var(--bad)}
.privacy{display:flex;gap:12px;align-items:center;margin-bottom:8px}
.quick{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
button.q{text-align:left;background:#1d3350;border-color:#33598a;font-weight:600;padding:7px 10px}
.tabs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px} .tab{padding:4px 9px;font-size:13px;background:transparent} .tab.on{background:#2b4467;border-color:#4c7fbd}
.tabs.big{flex-wrap:nowrap} .tabs.big .tab{font-size:12.5px;font-weight:600;padding:6px 8px;white-space:nowrap}
.comp{max-height:190px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 8px;background:#121923}
.row{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:3px 0;padding-left:118px;position:relative} .rl{position:absolute;left:0;top:5px;width:112px;color:var(--mute);font-size:12px}
button.opt.rel{display:inline-flex;flex-direction:column;align-items:flex-start;line-height:1.15;padding:3px 9px} button.opt.rel .why{font-size:10.5px;color:var(--mute);font-weight:400}
button.more{padding:3px 8px;font-size:12px;color:var(--mute);border-style:dashed;background:none} button.more:hover{color:inherit}
.allbox{border:1px dashed var(--line);border-radius:8px;padding:6px 8px;margin:4px 0 6px;background:#10161f} .allbox input{width:100%;box-sizing:border-box;margin-bottom:4px;padding:4px 8px;font:inherit;font-size:13px;color:inherit;background:#0c1118;border:1px solid var(--line);border-radius:6px} .allbox [hidden]{display:none}
.badge.lead{color:#d9c98a;border-color:#5a5330;background:#211e12;font-weight:500}
button.opt{padding:3px 8px;font-size:13px} button.opt.f{border-color:#5a5330;text-align:left} button.opt.p{border-color:#2f5a84} button.opt.pl{border-color:#2f6a4b} button.opt.bad{border-color:#7a3434} button.opt.go{background:#24456b}
button.mini{padding:1px 7px;font-size:12px}
.pair{border:1px dashed var(--line);border-radius:6px;padding:3px 6px;font-size:13px}
.hintline{color:var(--mute);font-size:12px;margin-top:4px} .none{color:var(--mute);font-size:12px}
.row.proof{background:#1d2a1f;border-radius:6px;padding:4px 4px 4px 118px} .row.proof .rl{left:6px}
.turn{background:var(--panel);border:1px solid var(--line);border-left:3px solid #33455e;border-radius:8px;padding:8px 11px;margin-bottom:8px}
.turn.latest{border-left-color:var(--gold)} .turn.in{border-left-color:var(--love)}
.who{font-weight:700;margin-right:6px} .said{color:#c5d0de} .reply{font-size:15.5px;margin:4px 0}
.lk{text-decoration:underline;text-decoration-style:dotted;text-underline-offset:3px;cursor:pointer;border-radius:3px;padding:0 1px}
.lk-person{color:var(--link)} .lk-place{color:var(--good)} .lk-fact{color:var(--gold)} .lk.on{background:#2b4467}
.badges{display:flex;flex-wrap:wrap;gap:5px}
.badge{display:inline-block;font-size:12.5px;font-weight:600;padding:2px 9px;border-radius:5px;border:1px solid}
.badge.good{color:var(--good);border-color:#2f6a4b;background:#14281f} .badge.bad{color:var(--bad);border-color:#7a3434;background:#2c1717} .badge.neutral{color:#c5d0de;border-color:#3a495e;background:#1a222e;font-weight:500}
details{margin-top:5px;font-size:12.5px} summary{cursor:pointer;color:var(--mute)}
table.why{border-collapse:collapse;margin-top:3px} table.why td{padding:1px 8px 1px 0} table.why td:first-child{text-align:right;font-weight:700;width:44px} table.why tr.sum td{border-top:1px solid var(--line);color:var(--text);font-weight:700}
.pos{color:var(--good)} .neg{color:var(--bad)} .zero{color:#7c8a9e}
.follow{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.empty{color:var(--mute);padding:14px;text-align:center}
.demo{background:#2a2040;border:1px solid #7a5bb5;border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:13px} .demo ol{margin:5px 0 0 18px;padding:0} .demo li{margin:2px 0} button.right{float:right} .demo.slim{padding:5px 12px}
.filters{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}
.stats{color:var(--mute);font-size:12px;margin:4px 0 6px}
.pane{display:flex;flex-direction:column} .scroll{overflow:visible}
.dayhdr{position:sticky;top:0;background:var(--panel);font-weight:700;padding:5px 0 3px;border-bottom:1px solid var(--line);margin-top:6px;color:var(--gold);z-index:1}
.ev{padding:5px 0 5px 8px;border-left:3px solid #33455e;margin:5px 0} .ev.bad{border-left-color:var(--bad)} .ev.good{border-left-color:var(--good)}
.card-tag{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#0e131a;background:#8fa3bd;border-radius:4px;padding:0 5px}
.ph{color:var(--mute);font-size:11.5px} .evt{font-size:13.5px} .evb{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px} .evb .badge{font-size:11.5px}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--mute)} .legend i{display:inline-block;width:18px;height:4px;border-radius:2px;margin-right:5px;vertical-align:middle} .legend b.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:-1px} .legend{margin-bottom:3px}
svg.web{width:100%;height:auto;display:block} svg.web text{fill:#d7e0ea;font-size:12.5px} svg.web text.seln{fill:#fff;font-weight:700} svg.web .node{cursor:pointer}
table.ties{border-collapse:collapse;width:100%;font-size:12.5px} table.ties th{color:var(--mute);font-weight:500;text-align:right;padding:2px 5px;font-size:11.5px} table.ties th:first-child,table.ties th:nth-child(2){text-align:left} table.ties tr.grp th{text-align:center;color:var(--text)}
table.ties td{text-align:right;padding:2px 5px;border-top:1px solid #222c3a} table.ties td.nm{text-align:left;font-weight:600} table.ties td.bd{text-align:left;color:var(--mute)} table.ties .sep{border-left:1px solid var(--line)}
.fact{border:1px solid var(--line);border-radius:8px;padding:6px 9px;margin:6px 0;background:#131b25} .fact.lie{border-color:#7a3434}
.ft{font-size:14px;margin:3px 0} .fh .chip:first-child{margin-left:0} .fh .sub{margin-left:8px}
.chip.kind{color:#0e131a;background:#8fa3bd;font-weight:700} .chip.k-witnessed_crime{background:var(--bad)} .chip.k-witnessed_scandal{background:var(--love)} .chip.k-secret{background:var(--warn)} .chip.k-deed{background:var(--good)} .chip.k-rumor{background:#c9b3ff} .chip.k-relationship{background:#7cc4ff}
.kn{display:inline-block;font-size:11.5px;background:#243142;border-radius:4px;padding:0 5px;margin:1px 2px 1px 0;cursor:pointer} .kn.me{background:#5a4a1c;color:var(--gold)} .kn.doubt{text-decoration:line-through;color:var(--bad)} .kn.dead{opacity:.55}
.opt-card{border:1px solid var(--line);border-radius:8px;padding:6px 9px;margin:6px 0;background:#131b25} .opt-card.top{border-color:var(--gold)}
.oh b{display:inline-block;min-width:30px;font-size:16px;color:var(--gold)} .or{display:flex;flex-wrap:wrap;gap:3px 12px;font-size:12px;margin-top:3px}
.fx{padding:4px 0;border-bottom:1px solid #222c3a;font-size:13px} .fx-crime .card-tag{background:var(--bad)} .fx-bark .card-tag{background:var(--love)} .fx-bond .card-tag{background:var(--good)} .fx-scandal .card-tag{background:var(--love)} .fx-duel .card-tag{background:var(--warn)}
`;

const bundle = chunk.code.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DaoVoxelLab: Social Engine Playground</title>
<style>${css}</style>
</head>
<body>
<div id="hdr"></div>
<div id="app"><div id="left"></div><div id="mid"></div><div id="right"></div></div>
<script>
${bundle}
</script>
<script>
(${playgroundUI.toString()})();
</script>
</body>
</html>
`;

mkdirSync(outDir, { recursive: true });
// tmp/ is scratch output: this makes it ignore itself, so the repo's .gitignore needs no change.
writeFileSync(resolve(outDir, '.gitignore'), '*\n');
writeFileSync(outFile, html);
console.log(`social-playground: wrote ${outFile} (${(html.length / 1024).toFixed(0)} kB, engine bundle ${(chunk.code.length / 1024).toFixed(0)} kB)`);
