/**
 * The Chief's wants (plan §3.5a). Every line is derived from real state — a missing tool, an empty
 * pantry, an unpaid wage, a damaged home — and disappears by itself once the cause is gone.
 */
import type { Good, SimCore, Want } from './types';
import { ROLE_PLURAL, usesTools } from './villagers';
import { placeName } from './places';
import { reserveOf } from './goods';

function listNames(names: string[]): string {
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

export function computeWants(sim: SimCore): Want[] {
  const S = sim.state, cfg = sim.config, now = S.minute;
  const barn = S.places.barn.bin, bakery = S.places.bakery.bin, forge = S.places.forge.bin;
  const wants: Want[] = [];
  const push = (w: Omit<Want, 'since'>) => {
    let since = now;
    for (let i = 0; i < S.wants.length; i++) if (S.wants[i].text === w.text) since = S.wants[i].since;
    wants.push({ ...w, since });
  };

  // Tools: a worker without a tool and none left to issue.
  if (barn.tools === 0) {
    const seen: string[] = [];
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i];
      if (!usesTools(v.role) || v.hasTool || seen.indexOf(v.role) >= 0) continue;
      seen.push(v.role);
      push({ kind: 'tools', text: `${ROLE_PLURAL[v.role]} need tools`, severity: 2, role: v.role, good: 'tools' });
    }
  }

  // Bread: someone went hungry.
  const hungry: string[] = [];
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.breadShort || v.hunger >= cfg.hungerUrgent) hungry.push(v.name);
  }
  if (hungry.length > 0) push({ kind: 'bread', text: `${listNames(hungry)} asking for bread`, severity: 3, good: 'bread' });

  // Recipe inputs.
  if (bakery.grain < cfg.bakeGrain && barn.grain < cfg.bakeGrain) {
    push({ kind: 'input', text: 'The Bakery is out of grain', severity: 3, role: 'baker', good: 'grain', place: 'bakery' });
  }
  if (bakery.wood < cfg.bakeWood && barn.wood < cfg.bakeWood) {
    push({ kind: 'input', text: 'The Bakery needs firewood', severity: 2, role: 'baker', good: 'wood', place: 'bakery' });
  }
  if (forge.ore < cfg.smeltOre && barn.ore < cfg.smeltOre) {
    push({ kind: 'input', text: 'The Forge needs ore', severity: 2, role: 'blacksmith', good: 'ore', place: 'forge' });
  }
  if (forge.wood < 1 && barn.wood < 1) {
    push({ kind: 'input', text: 'The Forge needs charcoal wood', severity: 2, role: 'blacksmith', good: 'wood', place: 'forge' });
  }

  // Low stores (these are what the player's bounty is paid for).
  const low: [Good, string][] = [
    ['grain', 'The granary is running low on grain'],
    ['wood', 'The woodpile is running low'],
    ['ore', 'The ore bins are running low'],
  ];
  for (let i = 0; i < low.length; i++) {
    const g = low[i][0];
    if (barn[g] * 2 < reserveOf(S, cfg, g)) push({ kind: 'stock', text: low[i][1], severity: 1, good: g, place: 'barn' });
  }
  // The Chief's posted bounties.
  for (let i = 0; i < S.office.bounties.length; i++) {
    const g = S.office.bounties[i];
    push({ kind: 'stock', text: `Chief's bounty: bring ${g} to the barn`, severity: 2, good: g, place: 'barn' });
  }
  if (barn.wood < cfg.timberLow) push({ kind: 'timber', text: 'Timber low for repairs', severity: S.jobs.length > 0 ? 3 : 2, good: 'wood' });

  // Wages on the tab.
  const owed: string[] = [];
  for (let i = 0; i < S.villagers.length; i++) if (S.villagers[i].owedWages > 0) owed.push(S.villagers[i].name);
  if (owed.length > 0) push({ kind: 'wages', text: `Wages owed to ${listNames(owed)}`, severity: 2 });

  // Damaged homes and workplaces.
  for (let i = 0; i < sim.layout.places.length; i++) {
    const id = sim.layout.places[i].id;
    const p = S.places[id];
    if (!p || p.integrity >= 1000) continue;
    let who = '';
    for (let k = 0; k < S.villagers.length && !who; k++) {
      if (S.villagers[k].work === id || S.villagers[k].home === id) who = S.villagers[k].name;
    }
    if (!who) continue;
    push({ kind: 'repair', text: `${who} wants the ${placeName(sim.layout, id)} repaired`, severity: p.operational ? 1 : 3, place: id });
  }
  return wants;
}

/** Recompute the list; newly-appeared wants nudge today's quotas so the village answers them. */
export function refreshWants(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  const next = computeWants(sim);
  let changed = next.length !== S.wants.length;
  let newTools = false, newBread = false;
  for (let i = 0; i < next.length; i++) {
    let known = false;
    for (let k = 0; k < S.wants.length; k++) if (S.wants[k].text === next[i].text) known = true;
    if (!known) {
      changed = true;
      let kindKnown = false;
      for (let k = 0; k < S.wants.length; k++) if (S.wants[k].kind === next[i].kind) kindKnown = true;
      if (!kindKnown && next[i].kind === 'tools') newTools = true;
      if (!kindKnown && next[i].kind === 'bread') newBread = true;
    }
  }
  if (newTools) S.quotas.tools = Math.min(cfg.quotaMax.tools, S.quotas.tools + 1);
  if (newBread) S.quotas.bread = Math.min(cfg.quotaMax.bread, S.quotas.bread + cfg.bakeBread);
  S.wants = next;
  if (changed) sim.emit({ type: 'wantsChanged' });
}

/** True when a good is currently wanted (pays the player the bounty). */
export function isWanted(sim: SimCore, good: Good): boolean {
  const w = sim.state.wants;
  for (let i = 0; i < w.length; i++) if (w[i].good === good) return true;
  return sim.state.office.bounties.indexOf(good) >= 0;
}
