import { describe, expect, it } from 'vitest';
import {
  CLASS_STATS, DASH_ART_WINDOW, KICK, LAUNCHER_IDS, LAUNCHER_STATS, MATERIAL_TIERS, TIER_STATS, WEAPON_CLASSES,
  chainSeconds, gearName, isLauncher, parseWeapon, statsOf, sustainedDamage, weaponKey, weaponStats, type CombatClass,
} from '../src/combat/weapons/classes';
import { DEFAULT_TUNING } from '../src/tuning';
import * as pack from '../src/voxel/gear/schema';
import { getGear } from '../src/voxel/gear/catalog';
import { MELEE } from '../src/voxel/gear/melee';
import { MATERIALS } from '../src/voxel/gear/palette';

const ALL: CombatClass[] = ['unarmed', ...WEAPON_CLASSES];

describe('weapon ids are the pack\'s ids', () => {
  it('classes, materials and launchers match the art pack exactly', () => {
    expect([...WEAPON_CLASSES]).toEqual([...pack.WEAPON_CLASSES]);
    expect([...MATERIAL_TIERS]).toEqual([...pack.MATERIAL_TIERS]);
    expect([...LAUNCHER_IDS]).toEqual([...pack.LAUNCHER_IDS]);
  });

  it('every item key resolves to a pack model, under the pack\'s own name', () => {
    for (const c of WEAPON_CLASSES) {
      for (const t of MATERIAL_TIERS) {
        const key = weaponKey(c, t);
        expect(parseWeapon(key)).toEqual({ cls: c, tier: t });
        expect(gearName(key)).toBe(getGear(key).name);
      }
      expect(CLASS_STATS[c].name).toBe(MELEE[c].name);
    }
    for (const t of MATERIAL_TIERS) expect(TIER_STATS[t].name).toBe(MATERIALS[t].name);
    for (const l of LAUNCHER_IDS) {
      expect(isLauncher(l)).toBe(true);
      expect(gearName(l)).toBe(getGear(l).name);
    }
    expect(gearName(null)).toBe('Fists');
    expect(parseWeapon('qi_launcher_t1')).toBeNull();
    expect(parseWeapon('jian:mithril')).toBeNull();
    expect(parseWeapon('dragonfang_blade')).toBeNull();
  });
});

describe('weapon classes', () => {
  it('the jian is the sword the game has always had', () => {
    const j = CLASS_STATS.jian;
    expect([j.hits, j.cadence, j.reach, j.cone, j.damage, j.knock, j.lift, j.lunge]).toEqual([3, 0.28, 3.6, 110, 28, 4.5, 2.2, 3]);
    expect(j.finisher.damage).toBe(1.6);
    expect(j.finisher.wave).toBe(true);
    expect(j.knock * j.finisher.knock).toBeCloseTo(8);
    expect(j.finisher.lift).toBe(4.5);
    expect(j.weight).toBe('medium');
    expect(DEFAULT_TUNING.slashDamage).toBe(j.damage);
  });

  it('the Feel Tuner starts every class at its table value', () => {
    const t = DEFAULT_TUNING;
    expect([t.fistDamage, t.daggerDamage, t.daoDamage, t.greatswordDamage, t.spearDamage, t.staffDamage])
      .toEqual([CLASS_STATS.unarmed.damage, CLASS_STATS.twin_daggers.damage, CLASS_STATS.dao.damage, CLASS_STATS.greatsword.damage, CLASS_STATS.spear.damage, CLASS_STATS.staff.damage]);
    expect(t.kickDamage).toBe(KICK.damage);
    expect(t.kickKnock).toBe(KICK.knock);
  });

  it('the plan\'s table: hits, cadence, reach, cone, damage, knock, Strain, block power', () => {
    const row = (c: CombatClass) => { const s = CLASS_STATS[c]; return [s.hits, s.cadence, s.reach, s.cone, s.damage, s.knock, s.strain, s.blockPower]; };
    expect(row('unarmed')).toEqual([4, 0.2, 2.4, 90, 9, 2.5, 10, 2]);
    expect(row('twin_daggers')).toEqual([5, 0.17, 2.8, 100, 13, 2, 8, 3]);
    expect(row('dao')).toEqual([3, 0.36, 3.5, 130, 36, 6, 20, 8]);
    expect(row('greatsword')).toEqual([2, 0.62, 4.2, 140, 62, 10, 38, 14]);
    expect(row('spear')).toEqual([3, 0.4, 4.5, 50, 32, 6, 18, 7]);
    expect(row('staff')).toEqual([4, 0.32, 4, 150, 20, 7, 26, 9]);
  });

  it('plain hits of jian, dao and zhanmadao deal the same damage per second; no blade is a strict upgrade', () => {
    const perSecond = (c: CombatClass) => CLASS_STATS[c].damage / CLASS_STATS[c].cadence;
    for (const c of ['jian', 'dao', 'greatsword'] as const) expect(perSecond(c)).toBeCloseTo(100, 0);
    // With finishers counted, every blade stays inside one band.
    const dps = WEAPON_CLASSES.map((c) => sustainedDamage(CLASS_STATS[c]));
    expect(Math.max(...dps) / Math.min(...dps)).toBeLessThan(1.8);
    // Fists are the weakest way to do damage and the fastest way to throw a hit... bar the daggers.
    expect(sustainedDamage(CLASS_STATS.unarmed)).toBeLessThan(Math.min(...dps));
    // Each class is best at something.
    const best = (f: (c: CombatClass) => number) => ALL.reduce((a, b) => (f(b) > f(a) ? b : a));
    expect(best((c) => CLASS_STATS[c].reach)).toBe('spear');
    expect(best((c) => CLASS_STATS[c].cone)).toBe('staff');
    expect(best((c) => CLASS_STATS[c].damage)).toBe('greatsword');
    expect(best((c) => -CLASS_STATS[c].cadence)).toBe('twin_daggers');
    expect(best((c) => CLASS_STATS[c].strain / CLASS_STATS[c].cadence)).toBe('staff');
  });

  it('reach ordering agrees with the models: daggers < jian < zhanmadao < spear', () => {
    const r = (c: CombatClass) => CLASS_STATS[c].reach;
    expect(r('unarmed')).toBeLessThan(r('twin_daggers'));
    expect(r('twin_daggers')).toBeLessThan(r('jian'));
    expect(r('jian')).toBeLessThan(r('greatsword'));
    expect(r('greatsword')).toBeLessThan(r('spear'));
  });

  it('weights: fists and daggers are light, the zhanmadao heavy, the rest medium', () => {
    expect(ALL.map((c) => CLASS_STATS[c].weight)).toEqual(['light', 'medium', 'light', 'medium', 'heavy', 'medium', 'medium']);
  });

  it('a blade reaches as far as its model and no further; a chain ends in a recovery pause', () => {
    // Reach: nothing outranges the spear, and the spear no longer outranges the Guardian's slam.
    const reach = ALL.map((c) => CLASS_STATS[c].reach);
    expect(reach).toEqual([2.4, 3.6, 2.8, 3.5, 4.2, 4.5, 4]);
    expect(Math.max(...reach)).toBe(CLASS_STATS.spear.reach);
    for (const c of ALL) {
      const s = CLASS_STATS[c];
      // No art reaches more than a third further than the blade's plain hit.
      for (const art of [s.heavy, s.dashArt]) if (art) expect(art.reach, `${c} ${art.name}`).toBeLessThanOrEqual(s.reach * 1.34);
      // The finisher's pause is longer than nothing and shorter than two plain hits.
      expect(s.finisher.recovery, c).toBeGreaterThanOrEqual(0.2);
      expect(s.finisher.recovery, c).toBeLessThanOrEqual(2 * s.cadence);
      expect(chainSeconds(s)).toBeCloseTo(s.hits * s.cadence + s.finisher.recovery);
      // Held LMB does strictly less a second than the plain-hit rate the table used to promise.
      expect(sustainedDamage(s), c).toBeLessThan((s.damage * (s.hits - 1 + s.finisher.damage)) / (s.hits * s.cadence));
    }
    // The heavier the blade, the longer it takes to bring back.
    const rec = (c: CombatClass) => CLASS_STATS[c].finisher.recovery;
    expect(rec('unarmed')).toBeLessThan(rec('twin_daggers'));
    expect(rec('twin_daggers')).toBeLessThan(rec('jian'));
    expect(rec('jian')).toBeLessThan(rec('dao'));
    expect(rec('dao')).toBeLessThan(rec('spear'));
    expect(rec('spear')).toBeLessThan(rec('greatsword'));
    // Sustained damage of a bronze spear, the number the Guardian fight is balanced on.
    expect(sustainedDamage(CLASS_STATS.spear)).toBeCloseTo((32 * 2 + 48) / 1.65, 5);
    expect(sustainedDamage(CLASS_STATS.spear)).toBeLessThan(70);
  });

  it('every class has a named Heavy; every class but the zhanmadao has a Dash art', () => {
    expect(ALL.map((c) => CLASS_STATS[c].heavy.name)).toEqual(['Palm Strike', 'Piercing Thrust', 'Cross Cut', 'Rising Cleave', 'Overhead Cleave', 'Sweeping Arc', 'Ground Pound']);
    expect(ALL.map((c) => CLASS_STATS[c].dashArt?.name ?? null)).toEqual(['Flying Kick', 'Dash-and-Slash', 'Shadow Step', 'Dash-and-Slash', null, 'Lunge', 'Vault Kick']);
    expect(CLASS_STATS.dao.heavy.lift).toBe(7);
    expect(CLASS_STATS.spear.heavy.cone).toBe(160);
    expect(CLASS_STATS.spear.heavy.knock).toBe(9);
    expect(CLASS_STATS.spear.dashArt!.reach).toBe(6);
    expect(CLASS_STATS.staff.heavy.shape).toBe('ring');
    expect(CLASS_STATS.staff.heavy.reach).toBe(3);
    expect(CLASS_STATS.staff.heavy.blockPower).toBe(0); // the Ground Pound carves nothing
    expect(CLASS_STATS.twin_daggers.dashArt!.backstab).toBe(1.5);
    expect(CLASS_STATS.twin_daggers.heavy.hits).toBe(2);
    // Overhead Cleave: block power 24 at Wood & Bronze.
    expect(CLASS_STATS.greatsword.blockPower * CLASS_STATS.greatsword.heavy.blockPower!).toBeCloseTo(24);
    expect(DASH_ART_WINDOW).toBe(0.3);
  });
});

describe('materials', () => {
  it('damage follows the forge\'s tempering multipliers; the other columns rise more gently', () => {
    expect(MATERIAL_TIERS.map((t) => TIER_STATS[t].damage)).toEqual([1, 1.25, 1.5, 1.8]);
    expect(MATERIAL_TIERS.map((t) => TIER_STATS[t].blockPower)).toEqual([1, 1.25, 1.5, 1.8]);
    expect(MATERIAL_TIERS.map((t) => TIER_STATS[t].strain)).toEqual([1, 1.1, 1.2, 1.3]);
    expect(MATERIAL_TIERS.map((t) => TIER_STATS[t].knock)).toEqual([1, 1.05, 1.1, 1.15]);
  });

  it('weaponStats applies the material; fists take none', () => {
    const s = weaponStats('dao', 'jade_gold');
    expect(s.damage).toBeCloseTo(36 * 1.8);
    expect(s.blockPower).toBeCloseTo(8 * 1.8);
    expect(s.strain).toBeCloseTo(20 * 1.3);
    expect(s.knock).toBeCloseTo(6 * 1.15);
    expect(s.mult).toBe(1.8);
    expect(s.reach).toBe(3.5);
    expect(weaponStats('unarmed', 'jade_gold').damage).toBe(9);
    expect(statsOf('spear:iron').damage).toBeCloseTo(40);
    expect(statsOf(null).cls).toBe('unarmed');
    expect(statsOf('qi_launcher_t3').cls).toBe('unarmed');
    // A tuned base damage replaces the class's.
    expect(statsOf('jian:iron', 40).damage).toBeCloseTo(50);
  });
});

describe('kick and launchers', () => {
  it('the kick is the guard-break tool', () => {
    expect(KICK).toMatchObject({ windup: 0.18, cooldown: 0.75, reach: 2.8, cone: 70, damage: 14, knock: 11, lift: 3, strain: 45, weight: 'heavy', blockPower: 12, staminaPips: 1 });
    // More Strain than any plain hit at Wood & Bronze, and than any hit of anything lighter than a zhanmadao.
    for (const c of ALL) expect(KICK.strain).toBeGreaterThan(weaponStats(c, 'wood_bronze').strain);
    for (const c of ALL) if (c !== 'greatsword') for (const t of MATERIAL_TIERS) expect(KICK.strain).toBeGreaterThan(weaponStats(c, t).strain);
  });

  it('the Fire-Tube is the old Qi Rocket; each tier hits harder, reloads slower and costs more Qi', () => {
    const t1 = LAUNCHER_STATS.qi_launcher_t1;
    expect(t1.blastRadius).toBe(DEFAULT_TUNING.rocketBlastRadius);
    expect(t1.damage).toBe(DEFAULT_TUNING.rocketDamage);
    expect(t1.speed).toBe(DEFAULT_TUNING.rocketSpeed);
    expect(t1.cooldown).toBe(0.55);
    expect(t1.qi).toBe(0);
    const rows = LAUNCHER_IDS.map((l) => LAUNCHER_STATS[l]);
    expect(rows.map((r) => r.blockPower)).toEqual([60, 90, 420]);
    expect(rows.map((r) => r.blastRadius)).toEqual([4.2, 5, 6]);
    expect(rows.map((r) => r.damage)).toEqual([60, 85, 140]);
    expect(rows.map((r) => r.qi)).toEqual([0, 10, 30]);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].cooldown).toBeGreaterThan(rows[i - 1].cooldown);
      expect(rows[i].recoil).toBeGreaterThan(rows[i - 1].recoil);
    }
  });
});

describe('README', () => {
  it('the Weapons table states the numbers the code uses', () => {
    const readme = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];
    const from = readme.indexOf('### Weapons');
    const rows = readme.slice(from, readme.indexOf('### Gauges', from)).split('\n').filter((l) => l.startsWith('| **'));
    expect(rows).toHaveLength(ALL.length);
    ALL.forEach((c, i) => {
      const s = CLASS_STATS[c];
      const cell = rows[i].split(' | ').map((x) => x.replace(/^\| /, '').trim());
      expect(cell[0]).toBe(`**${s.name}**`);
      expect(cell[1]).toBe(`${s.hits} hits, ${s.cadence.toFixed(2)} s`);
      expect(Number(cell[2])).toBe(s.reach);
      expect(cell[3]).toBe(`${s.cone}°`);
      expect(Number(cell[4])).toBe(s.damage);
      expect(cell[6]).toContain(s.heavy.name);
      expect(cell[7].replace(/ \|$/, '')).toContain(s.dashArt ? s.dashArt.name : 'none');
    });
    const mats = readme.slice(from).match(/Wood & Bronze ×([\d.]+), Forged Iron ×([\d.]+), Spirit Steel ×([\d.]+),\s+Jade & Gold ×([\d.]+)/)!;
    expect(mats.slice(1).map(Number)).toEqual(MATERIAL_TIERS.map((t) => TIER_STATS[t].damage));
    expect(readme).toContain(`${KICK.damage} damage, a long shove, and ${KICK.strain} Strain`);
  });
});
