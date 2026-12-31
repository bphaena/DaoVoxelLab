import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { arch, banner, inlay, octagon, ring, runner, shell, vaultStep } from '../kit';
import { wallColumn } from '../schema';

const C = 17;

/**
 * The floor's master waits here. Twenty-five by twenty-five of bare floor inside an octagon; eight crystal
 * pillars stand round its rim, to hide behind, to grapple, and to break.
 */
export const towerBossVault = defineTowerModule({
  id: 'tower_boss_vault',
  name: 'Boss Vault',
  role: 'boss',
  size: [35, 35],
  height: 15,
  sockets: ['N', 'S'],
  build(b) {
    shell(b, octagon(b, 26));

    // ---- the battle floor: rings of slate and gold round a great seal
    inlay(b, C, C, 0, 12.6, (x, _y, z) => {
      const dx = x - C, dz = z - C, r = Math.hypot(dx, dz);
      if (r >= 11.6) return B.GoldTrim;
      if (r >= 10.4) return B.RoofRidge;
      if (r >= 7.4 && r < 8.2) return B.CobbleMossy;
      if (r >= 8.2) return B.PlazaTile;
      if (r >= 6.5) return B.GoldTrim;
      // an eight-pointed star of two crossed squares
      const square = Math.max(Math.abs(dx), Math.abs(dz)), lozenge = Math.abs(dx) + Math.abs(dz);
      if (r < 1.5) return B.GoldTrim;
      return square <= 4 && lozenge <= 6 ? B.Vermilion : square <= 4 || lozenge <= 6 ? B.RoofRidge : B.RoofSlate;
    });
    runner(b, 'S', 5, B.Vermilion, B.GoldTrim);
    runner(b, 'N', 5, B.PlasterWarm, B.GoldTrim);

    // ---- the grand gate: the standard arch inside a frame half the height of the hall
    for (const side of ['S', 'N'] as const) {
      const put = (t: number, y: number, depth: number, p: B): void => {
        const c = wallColumn(side, C, t, depth, 35, 35);
        b.set(c.x, y, c.z, p);
      };
      for (let t = -6; t <= 6; t++)
        for (let y = 1; y <= 12; y++) {
          const a = Math.abs(t);
          if (a + Math.max(0, y - 8) > 7) continue;
          put(t, y, 0, a === 6 || y === 12 || a + Math.max(0, y - 8) === 7 ? B.GoldTrim : a >= 4 ? B.Vermilion : B.RoofRidge);
        }
      for (let t = -2; t <= 2; t++) put(t, 9, 0, Math.abs(t) === 1 ? B.SpiritLantern : B.GoldTrim);
      arch(b, side, 0, null);
      for (const t of [-5, 5]) {
        for (let y = 1; y <= 7; y++) put(t, y, 1, y === 1 ? B.RoofSlate : y === 2 || y === 7 ? B.GoldTrim : B.Vermilion);
        put(t, 8, 1, B.IronBlock);
        put(t, 9, 1, side === 'S' ? B.OvenGlow : B.SpiritLantern);
        put(t, 10, 1, B.RoofRidge);
      }
    }

    // ---- eight crystal pillars on the rim, outside the 25 x 25
    let n = 0;
    b.mirror4(9, 2, (x, z) => crystalPillar(x < C ? x : x - 1, z < C ? z : z - 1));
    b.mirror4(2, 9, (x, z) => crystalPillar(x < C ? x : x - 1, z < C ? z : z - 1));
    function crystalPillar(x: number, z: number): void {
      n++;
      b.fill(x, 1, z, x + 1, 2, z + 1, B.RoofSlate);
      b.fill(x, 3, z, x + 1, 9, z + 1, (vx, y, vz) => (y !== 6 && y !== 9 && (vx - x + (vz - z)) % 2 === (y < 6 ? 0 : 1) ? B.SpiritCrystal : B.RoofRidge));
      b.fill(x, 3, z, x + 1, 3, z + 1, B.GoldTrim);
      b.fill(x, 10, z, x + 1, 10, z + 1, B.GoldTrim);
      b.landmark(`crystal pillar ${n}`, x, 1, z, x + 1, 10, z + 1);
      b.grapple(`crystal pillar ${n}`, x < C ? x + 1 : x, 10, z < C ? z + 1 : z);
    }

    // ---- the vault: four steps in to a lit crown
    vaultStep(b, 11, (x, z) => Math.hypot(x - C, z - C) < 16.2);
    vaultStep(b, 12, (x, z) => Math.hypot(x - C, z - C) < 13.4);
    vaultStep(b, 13, (x, z) => Math.hypot(x - C, z - C) < 10.2);
    inlay(b, C, C, 0, 6.5, (x, _y, z) => {
      const r = Math.hypot(x - C, z - C);
      return r >= 5.5 || r < 1.2 ? B.GoldTrim : r >= 2.5 && r < 3.3 && (x === C || z === C) ? B.SpiritLantern : B.RoofRidge;
    }, b.top);
    for (const [dx, dz, name] of [[0, -7, 'north'], [7, 0, 'east'], [0, 7, 'south'], [-7, 0, 'west']] as const) ring(b, `${name} vault ring`, C + dx, 11, C + dz);

    // ---- side walls: long banners between gold strips, and an impassive throne of masonry each side
    for (const s of ['E', 'W'] as const) {
      for (const t of [-4, 0, 4]) banner(b, s, t, 3, 10, 1);
      const put = (t: number, y: number, p: B): void => {
        const c = wallColumn(s, C, t, 1, 35, 35);
        b.set(c.x, y, c.z, p);
      };
      for (const t of [-2, 2]) {
        put(t, 1, B.RoofSlate);
        put(t, 2, B.IronBlock);
        put(t, 3, B.OvenGlow);
      }
    }

    b.bossSpawn = { name: 'heart of the seal', role: 'boss', x: C, y: 1, z: C - 4 };
    b.enemy('west honour guard', 'elite', 8, 1, 17);
    b.enemy('east honour guard', 'elite', 26, 1, 17);
    b.enemy('north-west rim', 'ranged', 7, 1, 7);
    b.enemy('north-east rim', 'ranged', 27, 1, 7);
    b.enemy('south-west rim', 'melee', 7, 1, 27);
    b.enemy('south-east rim', 'melee', 27, 1, 27);
    b.chest('spoils west', 'treasure', 12, 1, 3);
    b.chest('spoils east', 'treasure', 22, 1, 3);
    b.prop('weapon_rack', 1, 1, 21, 3);
    b.prop('weapon_rack', 33, 1, 21, 1);
  },
});
