/**
 * News as plain data (plan §6.11, carriage only). An item is born in one settlement and is known
 * elsewhere only once a caravan, the peddler or a courier has carried it there. What a town does
 * with it (rumours, grudges) is the bridge's business, not the realm's.
 */
import { dayOf } from '../clock';
import type { WorldCore } from './core';
import type { Caravan, NewsItem, SettlementId } from './types';

/** The realm remembers this many items; the oldest fall off. */
export const NEWS_CAP = 48;
/** A carrier takes at most this many, weightiest and newest first. */
export const NEWS_PER_CARRIER = 8;

export interface NewsSpec {
  kind: string;
  about: string;
  weight?: number;
  detail?: string;
  /** Why it happened: a clause that reads after "because" (`NewsItem.cause`). */
  cause?: string;
}

export function postNews(core: WorldCore, origin: SettlementId, spec: NewsSpec): NewsItem {
  const S = core.state;
  const item: NewsItem = {
    id: S.nextNewsId++,
    kind: spec.kind,
    about: spec.about,
    origin,
    day: dayOf(S.minute),
    weight: Math.max(1, Math.min(5, Math.round(spec.weight ?? 2))),
    detail: spec.detail ?? '',
    known: [origin],
  };
  const cause = spec.cause === undefined ? '' : asWord(spec.cause);
  if (cause !== '') item.cause = cause;
  S.news.push(item);
  if (S.news.length > NEWS_CAP) S.news.splice(0, S.news.length - NEWS_CAP);
  return item;
}

/**
 * Make a sentence fit to follow "The road brought word that ...": a leading article loses its
 * capital and a closing full stop goes. A leading name is left alone.
 */
export function asWord(text: string): string {
  let t = text.trim();
  if (t.endsWith('.')) t = t.slice(0, -1);
  const m = /^(The|A|An) /.exec(t);
  return m ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}

export function newsById(core: WorldCore, id: number): NewsItem | null {
  const list = core.state.news;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/** What `at` has heard, oldest first. */
export function newsKnownAt(core: WorldCore, at: SettlementId): NewsItem[] {
  return core.state.news.filter((n) => n.known.indexOf(at) >= 0);
}

/** A carrier leaving `from` for `to` picks up what `from` knows and `to` does not. */
export function pickUpNews(core: WorldCore, c: Caravan, from: SettlementId, to: SettlementId): void {
  const fresh: NewsItem[] = [];
  const list = core.state.news;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n.known.indexOf(from) >= 0 && n.known.indexOf(to) < 0 && c.news.indexOf(n.id) < 0) fresh.push(n);
  }
  fresh.sort((a, b) => b.weight - a.weight || b.id - a.id);
  for (let i = 0; i < fresh.length && c.news.length < NEWS_PER_CARRIER; i++) c.news.push(fresh[i].id);
}

/** The carrier has reached `at`: everything it carries that `at` has not heard is told there. */
export function deliverNews(core: WorldCore, c: Caravan, at: SettlementId): number {
  let told = 0;
  const ids = c.news.slice().sort((a, b) => a - b);
  c.news = [];
  for (let i = 0; i < ids.length; i++) {
    const item = newsById(core, ids[i]);
    if (!item) continue;
    if (item.known.indexOf(at) >= 0) {
      // Another carrier got here first: the town hears it again, from a second mouth.
      core.emit({ type: 'newsRepeated', item: { ...item, known: item.known.slice() }, at, carrier: c.id, carrierKind: c.kind });
      continue;
    }
    item.known.push(at);
    told++;
    core.state.stats.newsDelivered++;
    // Word that the player robs carts or keeps what they were trusted with: the town's law takes note at once.
    let heat = 0;
    if (item.kind === 'stole_from' && item.about === 'player' && core.sims[at]) {
      heat = core.state.rules.threats.robHeat;
      core.sims[at].addHeat(heat);
    }
    core.emit({ type: 'newsArrived', item: { ...item, known: item.known.slice() }, at, carrier: c.id, carrierKind: c.kind, heat });
  }
  return told;
}
