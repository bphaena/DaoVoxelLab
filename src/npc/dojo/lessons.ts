/**
 * What the Master and the town branch both teach: the three Qi skills by Combat Level, and the
 * lesson bout that pays Combat XP once a day. The sim decides both (`playerLearnSkills`,
 * `playerSpar`); this is the board's wording and the toasts.
 */
import { SKILL_COST, SKILL_NAMES } from '../../combat/Skills';
import { dayOf, martialLevel, xpForNext, type VillageSim } from '../../sim';
import type { GameContext } from '../../types';
import type { BoardRow } from './DojoBoard';

export const SKILL_KEY = ['C', 'V', 'Q'] as const;
const SKILL_TEXT = [
  'Leap and crash down: a shockwave that hurls everything around you away. From the air it is a meteor.',
  'A wide crescent of sword qi that flies far and cuts through every foe in its path.',
  'An open palm of thunder: blasts foes back, leaps to two more standing near them, and bursts incoming projectiles. Harms no building.',
];

/** Teach whatever the player's Combat Level now allows. Returns how many skills were taught. */
export function teachSkills(ctx: GameContext, sim: VillageSim): number {
  const learned = sim.playerLearnSkills();
  for (const i of learned) {
    ctx.hud.toast(`SKILL LEARNED · ${SKILL_NAMES[i].toUpperCase()}  [${SKILL_KEY[i]}]`, '#6ff2e0');
    ctx.audio.play('repairComplete', 0.8, 1.1 + i * 0.12);
  }
  return learned.length;
}

/** Is there a skill the player's level has earned and nobody has taught yet? */
export function skillWaiting(sim: VillageSim): boolean {
  const P = sim.state.player, cfg = sim.config;
  return cfg.skillLevels.some((lv, i) => !P.skills[i] && martialLevel(cfg, P.xp) >= lv);
}

/** "Combat Level 2 · 140 XP (next level at 300)". */
export function levelText(sim: VillageSim): string {
  const P = sim.state.player, cfg = sim.config;
  const next = xpForNext(cfg, P.xp);
  return `Combat Level ${martialLevel(cfg, P.xp)} · ${P.xp} XP${next > 0 ? ` (next level at ${next})` : ''}`;
}

/** What the lesson bout pays today. */
export function sparPay(sim: VillageSim): string {
  const P = sim.state.player, cfg = sim.config, day = dayOf(sim.state.minute);
  return `${P.sparWinDay === day ? '—' : `+${cfg.xpSparWin} XP`} win · ${P.sparLossDay === day ? '—' : `+${cfg.xpSparLoss} XP`} lesson`;
}

/** The three skills as board rows: learned, or the Combat Level that teaches each. */
export function skillRows(sim: VillageSim): BoardRow[] {
  const P = sim.state.player, cfg = sim.config;
  return [0, 1, 2].map((i) => ({
    key: SKILL_KEY[i], id: `skill${i}`, title: SKILL_NAMES[i], detail: SKILL_TEXT[i], pay: `${SKILL_COST[i]} Qi`,
    wanted: false, active: P.skills[i], tag: P.skills[i] ? 'LEARNED' : `COMBAT LEVEL ${cfg.skillLevels[i]}`,
  }));
}
