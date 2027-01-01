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
const SCENES = opt('--scenes', '');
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
  /** The four Siege Yard walls of the home town, west to east, with their voxel boxes. */
  H.yard = () => ctx.voxel.prefabs.prefabs.filter((p) => p.name.startsWith('Siege Yard: ')).sort((a, b) => a.min.x - b.min.x)
    .map((p) => ({ name: p.name, id: p.id, min: p.min, x1: p.min.x + 4, y0: p.min.y + 1, y1: p.min.y + 4, mid: H.V(p.min.x + 2.5, p.min.y + 3, p.min.z + 0.5) }));
  /** Solid voxels left in a wall's top four rows (the wall itself, without its footing). */
  H.wallLeft = (w) => {
    let n = 0;
    for (let x = w.min.x; x <= w.x1; x++) for (let y = w.y0; y <= w.y1; y++) if (ctx.world.isSolid(x, y, w.min.z)) n++;
    return n;
  };
  H.cracked = (w) => ctx.voxel.durability.crackedInBox({ x: w.min.x, y: w.y0, z: w.min.z }, { x: w.x1, y: w.y1, z: w.min.z });
  /** Stand `dist` north of a wall (the firing side), looking at it. */
  H.fireAt = (w, dist) => { H.stand(H.V(w.mid.x, ctx.voxel.landmarks.spawn.y, w.min.z - dist), w.mid); };
  /** A door of the home town by its building's name, with where to stand outside and inside it. */
  H.door = (owner) => {
    const doors = ctx.voxel.doors, home = ctx.voxel.landmarks.spawn;
    // A named door, or else the shut door nearest the town's spawn with nobody within eight voxels of it.
    const quiet = (x) => x.angle === 0 && !x.broken && !H.rt.actors.some((a) => Math.hypot(a.body.position.x - x.center.x, a.body.position.z - x.center.z) < 8);
    const dist = (x) => Math.hypot(x.center.x - home.x, x.center.z - home.z);
    const d = owner ? doors.doors.find((x) => x.seed.owner === owner) : doors.doors.filter(quiet).sort((a, b) => dist(a) - dist(b))[0];
    if (!d) return null;
    const r = d.seed.at.rot, f = H.V(-[0, 1, 0, -1][r], 0, [1, 0, -1, 0][r]);
    const c = H.V(d.center.x, d.center.y, d.center.z);
    return { d, doors, f, c, eye: c.clone().add(H.V(0, 1.6, 0)), outside: (k) => c.clone().addScaledVector(f, k), inside: (k) => c.clone().addScaledVector(f, -k) };
  };
  H.doorDeg = (D) => Math.round((D.d.angle * 180) / Math.PI);
  /** How far the player stands out in front of a door's leaves (negative: inside). */
  H.side = (D) => { const p = ctx.player.state.position; return H.r1((p.x - D.c.x) * D.f.x + (p.z - D.c.z) * D.f.z); };
  /**
   * A loose prop of one kind, nearest the town's spawn, and the side to stand on: `{ p, at, s,
   * stand(k), eye }`. With `fly` it is one with open floor behind it as well, so a kick from
   * `stand()` sends it across the room instead of into the wall it was stacked against.
   */
  H.loose = (propId, fly = false) => {
    const F = ctx.voxel.props, W = ctx.world, home = ctx.voxel.landmarks.spawn;
    const run = (p, dx, dz) => {
      let free = 0;
      for (let k = 1; k <= 6; k++) {
        const x = Math.floor(p.x + 0.5 + dx * k), z = Math.floor(p.z + 0.5 + dz * k);
        if (W.isSolid(x, Math.floor(p.y), z) || W.isSolid(x, Math.floor(p.y) + 1, z) || !W.isSolid(x, Math.floor(p.y) - 1, z)) break;
        free++;
      }
      return free;
    };
    const side = (p) => {
      let best = { dx: 1, dz: 0, score: 0 };
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const stand = run(p, dx, dz), away = run(p, -dx, -dz);
        const score = fly ? (stand >= 2 && away >= 4 ? stand + away : 0) : stand >= 4 ? stand : 0;
        if (score > best.score) best = { dx, dz, score };
      }
      return best;
    };
    const r = F.props.filter((p) => p.propId === propId && !p.shattered && !p.away).map((p) => ({ p, o: side(p), d: Math.hypot(p.x - home.x, p.z - home.z) }))
      .filter((q) => q.o.score > 0).sort((a, b) => a.d - b.d)[0];
    if (!r) return null;
    const at = H.V(r.p.x + 0.5, r.p.y, r.p.z + 0.5), s = H.V(r.o.dx, 0, r.o.dz);
    return { p: r.p, at, s, stand: (k) => at.clone().addScaledVector(s, k), eye: at.clone().add(H.V(0, 0.5, 0)) };
  };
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
  b: {
    // ---------------------------------------------------------------- power against hardness
    'b01-siege-yard': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const Y = H.yard();
      const mid = H.V((Y[0].min.x + Y[3].x1 + 1) / 2, Y[0].y1, Y[0].min.z);
      H.stand(H.V(mid.x, ctx.voxel.landmarks.spawn.y, mid.z - 15), mid); H.run(0.6);
      return { walls: Y.map((w) => w.name), fail: Y.length === 4 ? undefined : 'the Siege Yard is not four walls' };
    },
    'b02-fire-tube-breaches-plaster-cracks-cobble': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const Y = H.yard(), light = Y[3], medium = Y[2];
      const before = [H.wallLeft(light), H.wallLeft(medium)];
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(3);
      H.fireAt(light, 12); H.run(0.6); ctx.combat.primaryFire(); H.run(1.2);
      H.fireAt(medium, 12); H.run(0.8); ctx.combat.primaryFire(); H.run(1.2);
      const after = [H.wallLeft(light), H.wallLeft(medium)], cracks = H.cracked(medium);
      const mid = H.V((light.mid.x + medium.mid.x) / 2, light.mid.y, light.min.z);
      H.stand(H.V(mid.x, ctx.voxel.landmarks.spawn.y, mid.z - 9), mid); H.run(0.5);
      const fine = H.S.justice.player.wantedFine;
      return { before, after, cracks, fine, fail: fine > 0 ? 'shooting at the Siege Yard is not a crime' : after[0] < before[0] - 6 && after[1] === before[1] && cracks > 0 ? undefined : 'one Fire-Tube shot should breach plaster and only crack cobble' };
    },
    'b03-third-shot-breaches-cobble': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const medium = H.yard()[2], before = H.wallLeft(medium), left = [];
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(3);
      for (let i = 0; i < 3; i++) { H.fireAt(medium, 12); H.run(0.8); ctx.combat.primaryFire(); H.run(i === 2 ? 0.45 : 1.2); left.push(H.wallLeft(medium)); }
      H.fireAt(medium, 9);
      return { before, left, fail: left[1] === before && left[2] < before ? undefined : 'cobble should stand two Fire-Tube shots and give on the third' };
    },
    'b04-fortress-stone-shrugs-the-fire-tube': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const heavy = H.yard()[1], before = H.wallLeft(heavy);
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(3);
      for (let i = 0; i < 3; i++) { H.fireAt(heavy, 12); H.run(0.8); ctx.combat.primaryFire(); H.run(i === 2 ? 0.42 : 1.2); }
      const after = H.wallLeft(heavy), cracks = H.cracked(heavy);
      H.fireAt(heavy, 9);
      return { before, after, cracks, fail: after === before ? undefined : 'a first-tier launcher breached fortress stone' };
    },
    'b05-siege-launcher-breaches-fortress-stone': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const heavy = H.yard()[1], before = H.wallLeft(heavy), left = [];
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t3' }); ctx.combat.selectSlot(3);
      for (let i = 0; i < 2; i++) { H.fireAt(heavy, 14); H.run(0.8); ctx.player.state.qi = 100; ctx.combat.primaryFire(); H.run(i ? 0.55 : 2.2); left.push(H.wallLeft(heavy)); }
      return { before, left, fail: left[0] === before && left[1] < before ? undefined : 'fortress stone should stand one Siege Launcher shot and give on the second' };
    },
    'b06-warded-wall-shrugs-the-fire-tube': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const ward = H.yard()[0], before = H.wallLeft(ward);
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(3);
      H.fireAt(ward, 8); H.run(0.8); ctx.combat.primaryFire(); H.run(0.38);
      const after = H.wallLeft(ward), cracks = H.cracked(ward);
      return { before, after, cracks, fail: before === 20 && after === before && cracks === 0 ? undefined : 'a warded wall took damage from a first-tier launcher' };
    },
    'b07-blade-cracks-plaster-stage-by-stage': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const light = H.yard()[3], before = H.wallLeft(light), stages = [];
      ctx.combat.setLoadout({ primary: 'jian:wood_bronze', hand: 'primary' });
      const aim = H.V(light.mid.x, light.y0 + 1.5, light.min.z + 0.5), v = { x: Math.floor(aim.x), y: Math.floor(aim.y), z: light.min.z };
      H.stand(H.V(aim.x, ctx.voxel.landmarks.spawn.y, light.min.z - 2.2), aim); ctx.game.activeSlot = 0; H.run(0.8);
      let blows = 0;
      while (ctx.world.isSolid(v.x, v.y, v.z) && blows < 40) {
        H.look(aim); ctx.combat.primaryFire(); H.run(0.75); blows++;
        const st = ctx.voxel.durability.stage(v.x, v.y, v.z);
        if (stages[stages.length - 1] !== st) stages.push(st);
        if (st === 2 && !H.shot) H.shot = true;
        if (st === 2) break;
      }
      return { blows, stages, left: [before, H.wallLeft(light)], fail: stages.includes(1) && stages.includes(2) ? undefined : 'a blade should crack plaster in stages' };
    },
    'b08-kick-breaks-plaster-sword-cannot-mark-fortress-stone': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const Y = H.yard(), light = Y[3], heavy = Y[1], before = H.wallLeft(light);
      ctx.combat.setLoadout({ primary: 'jian:wood_bronze', hand: 'primary' }); ctx.game.activeSlot = 0;
      // Ten sword blows on fortress stone: sparks, no mark.
      const hAim = H.V(heavy.mid.x, heavy.y0 + 1.5, heavy.min.z + 0.5);
      H.stand(H.V(hAim.x, ctx.voxel.landmarks.spawn.y, heavy.min.z - 2.2), hAim); H.run(0.6);
      for (let i = 0; i < 10; i++) { H.look(hAim); ctx.combat.primaryFire(); H.run(0.75); }
      const marks = H.cracked(heavy);
      // Kicks on plaster until the voxel under the boot gives.
      const aim = H.V(light.mid.x, light.y0 + 1.5, light.min.z + 0.5);
      H.stand(H.V(aim.x, ctx.voxel.landmarks.spawn.y, light.min.z - 1.9), aim); H.run(0.6);
      let kicks = 0;
      while (H.wallLeft(light) === before && kicks < 12) { H.look(aim); ctx.player.state.stamina = 9; if (ctx.combat.kick()) kicks++; H.run(0.85); }
      H.look(aim); ctx.player.state.stamina = 9; ctx.combat.kick(); H.run(0.22);
      return { marks, kicks, left: [before, H.wallLeft(light)], cracks: H.cracked(light), fail: marks === 0 && H.wallLeft(light) < before ? undefined : 'kicks should break plaster and a blade should not mark fortress stone' };
    },
    'b09-hammer-mends-cracks': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const medium = H.yard()[2];
      ctx.voxel.explode(H.V(medium.mid.x, medium.mid.y, medium.min.z - 0.6), 4.2, { power: 60 });
      H.run(0.3);
      const cracked = H.cracked(medium);
      H.fireAt(medium, 3.5); ctx.combat.selectSlot(4); H.run(0.6);
      let swings = 0;
      while (H.cracked(medium) > 0 && swings < 30) { H.look(medium.mid); ctx.combat.primaryFire(); H.run(0.5); swings++; }
      return { cracked, swings, left: H.cracked(medium), fail: cracked > 0 && H.cracked(medium) < cracked ? undefined : 'the Repair Hammer did not mend cracks' };
    },
    // ---------------------------------------------------------------- doors
    'b10-door-shut-with-prompt': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      if (!D) return { fail: 'no quiet door in town' };
      H.stand(D.outside(1.9), D.eye); H.run(0.6);
      const prompt = ctx.village.hud.prompt;
      return { doors: D.doors.doors.length, owner: D.d.seed.owner, style: D.d.seed.style, prompt: prompt && prompt.text, fail: prompt && prompt.text === 'Open door' ? undefined : 'no Open door prompt' };
    },
    'b11-e-opens-the-door': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      H.stand(D.outside(1.9), D.eye); H.run(0.6);
      ctx.input.press('KeyE'); H.run(0.05); ctx.input.release('KeyE'); H.run(1.2);
      const prompt = ctx.village.hud.prompt, deg = H.doorDeg(D);
      // Walk through the open doorway.
      const z0 = ctx.player.state.position.clone();
      ctx.input.press('KeyW'); H.run(0.9, () => H.look(D.inside(3).add(H.V(0, 1.6, 0)))); ctx.input.release('KeyW');
      const through = !D.doors.inFront(D.d.id, ctx.player.state.position.x, ctx.player.state.position.z);
      H.stand(D.outside(3.2), D.eye); H.run(0.2);
      return { deg, prompt: prompt && prompt.text, through, walked: H.r1(ctx.player.state.position.distanceTo(z0)), fail: deg === 95 && prompt && prompt.text === 'Close door' && through ? undefined : 'E did not open the door, or the doorway is not clear' };
    },
    'b12-shut-door-stops-the-player-and-a-bolt': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door(), far = D.inside(6).add(H.V(0, 1.6, 0));
      H.stand(D.outside(3), far); H.run(0.4);
      ctx.input.press('KeyW'); H.run(1.4, () => H.look(far)); ctx.input.release('KeyW');
      const walked = H.side(D);
      // A dash straight at it must not tunnel through either.
      H.stand(D.outside(5), far); H.run(0.3);
      ctx.input.press('KeyW'); H.run(0.1, () => H.look(far)); ctx.input.press('ShiftLeft'); H.run(0.05); ctx.input.release('ShiftLeft'); H.run(0.8, () => H.look(far)); ctx.input.release('KeyW');
      const dashed = H.side(D);
      // ...nor a Qi wave from the blade.
      const post = H.post(D.inside(2.5).add(H.V(0, 1, 0)), { label: 'Behind the door' });
      H.stand(D.outside(4), far); H.run(0.3);
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(0);
      const p = ctx.player.state.position, bolt = !!D.doors.segmentHit(p.x, p.y + 1.4, p.z, D.inside(3).x, p.y + 1.4, D.inside(3).z);
      return { walked, dashed, bolt, fail: walked > -0.1 && dashed > -0.1 && bolt ? undefined : 'a shut door let something through' };
    },
    'b13-kick-bursts-the-door': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      // Somebody stands just behind it.
      const behind = H.post(D.inside(1.3).add(H.V(0, 1, 0)), { label: 'Behind the door' });
      H.stand(D.outside(1.9), D.eye); H.run(0.6);
      const ok = ctx.combat.kick(); H.run(0.32);
      const mid = H.doorDeg(D);
      return { ok, mid, knocked: behind.log, fail: ok && mid > 20 && behind.log.length === 1 && behind.log[0][0] === 7 ? undefined : 'the kick did not burst the door into whoever stood behind it' };
    },
    'b14-kick-from-inside-only-rattles': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      H.stand(D.inside(1.9), D.eye); H.run(0.6);
      const ok = ctx.combat.kick(); H.run(0.3);
      const rattled = D.d.rattle > 0 || D.d.angle === 0;
      H.run(0.5);
      const prompt = ctx.village.hud.prompt;
      return { ok, deg: H.doorDeg(D), detail: prompt && prompt.detail, fail: ok && rattled && D.d.angle === 0 && prompt && /inwards/.test(prompt.detail || '') ? undefined : 'a kick from inside should rattle the door and say why' };
    },
    'b15-villagers-hold-doors': () => {
      const { ctx } = __dao;
      H.time(5 * 60 + 50);
      const doors = ctx.voxel.doors;
      let seen = null;
      const t = H.until(() => (seen = doors.doors.find((d) => d.byNpc && d.angle > 1.2)) !== undefined, 240);
      if (!seen) return { t, fail: 'no villager opened a door in four minutes of a morning' };
      const r = seen.seed.at.rot, f = H.V(-[0, 1, 0, -1][r], 0, [1, 0, -1, 0][r]), c = H.V(seen.center.x, seen.center.y, seen.center.z);
      H.stand(c.clone().addScaledVector(f, 14), c);
      H.cam(c.clone().addScaledVector(f, 6.5).add(H.V(1.5, 2.8, 1.5)), c.clone().add(H.V(0, 1.6, 0)));
      const open = Math.round((seen.angle * 180) / Math.PI), owner = seen.seed.owner;
      return { t, owner, open, fail: undefined };
    },
    'b16-doors-shut-behind-villagers': () => {
      const { ctx } = __dao;
      H.time(5 * 60 + 50);
      const doors = ctx.voxel.doors;
      let opened = 0, most = 0;
      H.run(150, () => { const n = doors.doors.filter((d) => d.angle > 0).length; most = Math.max(most, n); if (doors.activeCount > 0) opened++; });
      H.time(23 * 60); H.run(20);
      const left = doors.doors.filter((d) => d.angle > 0).length;
      const D = H.door('Drunken Crane Inn');
      H.stand(D.outside(9), D.eye); H.run(0.3);
      return { framesWithADoorMoving: opened, mostOpenAtOnce: most, openAtNight: left, fail: opened > 0 && left === 0 ? undefined : 'doors opened by villagers should all be shut again by night' };
    },
    'b17-rocket-shatters-the-door': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      H.stand(D.outside(11), D.eye);
      ctx.combat.setLoadout({ launcher: 'qi_launcher_t1' }); ctx.combat.selectSlot(3); H.run(0.8);
      H.look(D.eye); ctx.combat.primaryFire();
      H.until(() => D.d.broken, 2); H.run(0.16);
      const broken = D.d.broken, prop = ctx.voxel.props.props[D.d.prop].shattered, prompt = ctx.village.hud.prompt;
      return { broken, prop, boxes: D.doors.boxes(D.d.id).length, fail: broken && prop ? undefined : 'the rocket did not shatter the door' };
    },
    'b18-hammer-hangs-the-door-again': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const D = H.door();
      ctx.voxel.explode(D.outside(0.4).add(H.V(0, 1.5, 0)), 2.2, { power: 60 });
      H.run(1.5);
      const broken = D.d.broken;
      H.stand(D.outside(3.2), D.eye); ctx.combat.selectSlot(4); H.run(0.5);
      let swings = 0;
      while ((D.d.broken || ctx.game.hammerInRange) && swings < 80) { H.look(D.eye); ctx.combat.primaryFire(); H.run(0.4); swings++; }
      H.run(0.4);
      return { broken, swings, mended: !D.d.broken, deg: H.doorDeg(D), fail: broken && !D.d.broken ? undefined : 'the Repair Hammer did not hang the door again' };
    },
    'b19-loose-crates-and-barrels': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const L = ctx.voxel.loose, F = ctx.voxel.props;
      const kinds = {};
      for (const p of F.props) if (L.isLoose(p.id)) kinds[p.propId] = (kinds[p.propId] || 0) + 1;
      const C = H.loose('wooden_crate');
      if (!C) return { kinds, fail: 'no crate stands beside open ground' };
      H.stand(C.stand(3.4), C.eye); H.run(0.5);
      const total = Object.values(kinds).reduce((a, b) => a + b, 0);
      return { kinds, total, fail: Object.keys(kinds).length === 4 && total >= 20 ? undefined : 'the towns are short of loose props' };
    },
    'b20-kick-sends-a-stool-flying': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const L = ctx.voxel.loose, C = H.loose('wooden_stool', true);
      if (!C) return { fail: 'no stool has room to fly' };
      H.stand(C.stand(1.4), C.eye); H.run(0.4);
      const ok = ctx.combat.kick(); H.run(0.4);
      const mid = C.p.away ? H.r1(Math.hypot(C.p.away.pos.x - C.at.x, C.p.away.pos.z - C.at.z)) : -1;
      return { ok, mid, up: C.p.away ? H.r1(C.p.away.pos.y - C.p.y) : 0, awake: L.awakeCount, fail: ok && mid > 0.3 && L.awakeCount === 1 ? undefined : 'the kick did not lift the stool' };
    },
    'b21-stool-lies-where-it-landed': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const L = ctx.voxel.loose, C = H.loose('wooden_stool', true);
      if (!C) return { fail: 'no stool has room to fly' };
      const pf = ctx.voxel.prefabs.prefabAt(C.p.x, C.p.y, C.p.z), missing = pf ? pf.missingVoxels : -1;
      H.stand(C.stand(1.4), C.eye); H.run(0.4);
      ctx.combat.kick();
      const t = H.until(() => C.p.away && L.awakeCount === 0, 12);
      const pos = C.p.away && C.p.away.pos;
      if (!pos) return { fail: 'the stool is not away' };
      const far = H.r1(Math.hypot(pos.x - C.at.x, pos.z - C.at.z));
      H.look(H.V(pos.x, pos.y + 0.4, pos.z)); H.run(0.2);
      return { far, t: H.r1(t), saved: L.serialize(), building: pf && pf.name, fail: far > 1.5 && L.awakeCount === 0 ? undefined : 'the stool did not fly and come to rest' };
    },
    'b22-rocket-breaks-crates-throws-the-rest': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const L = ctx.voxel.loose, F = ctx.voxel.props, C = H.loose('wooden_crate');
      const near = F.props.filter((p) => L.isLoose(p.id) && Math.hypot(p.x - C.p.x, p.z - C.p.z) < 6 && Math.abs(p.y - C.p.y) < 2);
      const before = near.map((p) => p.propId);
      H.stand(C.stand(6.5), C.eye); H.run(0.3);
      ctx.voxel.explode(C.at.clone().add(H.V(0, 0.5, 0)).addScaledVector(C.s, 0.8), 3.2, { power: 60 });
      H.run(0.3);
      const broken = near.filter((p) => p.shattered).map((p) => p.propId), thrown = near.filter((p) => p.away).map((p) => p.propId);
      return { before, broken, thrown, awake: L.awakeCount, fail: C.p.shattered ? undefined : 'the rocket did not break the crate' };
    },
    'b23-hammer-puts-the-stool-back': () => {
      const { ctx } = __dao;
      H.time(9 * 60);
      const L = ctx.voxel.loose, C = H.loose('wooden_stool', true);
      if (!C) return { fail: 'no stool has room to fly' };
      H.stand(C.stand(1.4), C.eye); H.run(0.4);
      ctx.combat.kick();
      H.until(() => C.p.away && L.awakeCount === 0, 12);
      const away = !!C.p.away;
      ctx.combat.selectSlot(4); H.run(0.5);
      let swings = 0;
      while (C.p.away && swings < 60) { H.look(C.eye); ctx.combat.primaryFire(); H.run(0.4); swings++; }
      H.run(0.3);
      return { away, swings, home: !C.p.away && !C.p.shattered, saved: L.serialize().length, fail: away && !C.p.away ? undefined : 'the Repair Hammer did not put the stool back' };
    },
  },
  c: {},
};

// Scratch scenes while debugging: --gate x --scenes file.cjs (a module exporting { name: scene }).
if (SCENES) GATES.x = require(path.resolve(SCENES));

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
