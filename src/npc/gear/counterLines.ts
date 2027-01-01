/**
 * What a counter says for itself: the board written up at it (the panel's greeting), the prompt over the counter, and the line a
 * shut market gives. One entry per venue (inn, forge, market) and per town, so a line always fits
 * where it is spoken; a town this table has never heard of (a founded village) gets the venue's
 * plain line with its own names in it.
 *
 * Pure. Every line names only what the counter really does (`COUNTERS`, the meal, the cave-ore
 * scale, the looks, the market's hours in `MARKET_HOURS`).
 */
import type { CounterKindId } from '../../gearTypes';
import { MARKET_HOURS } from '../../sim/world';

const hhmm = (m: number): string => `${m < 600 ? '0' : ''}${Math.floor(m / 60)}:${m % 60 < 10 ? '0' : ''}${m % 60}`;
/** "06:00" and "20:00", read from the sim's table. */
export const MARKET_OPENS = hhmm(MARKET_HOURS.open);
export const MARKET_SHUTS = hhmm(MARKET_HOURS.close);

interface VenueLines {
  /** What is written up at the counter (true at any hour, whoever is behind it). */
  greeting: string;
  /** The line under the prompt: what this counter trades. */
  prompt: string;
}

type TownLines = Readonly<Record<CounterKindId, VenueLines>>;

export const COUNTER_LINES: Readonly<Record<string, TownLines>> = {
  'Emerald Hollow': {
    inn: {
      greeting: 'Chalked over the Drunken Crane\'s counter: "Bread by the loaf. A hot meal for the hurt. The Hollow\'s posted price paid for grain and bread."',
      prompt: 'Bread to buy, a meal to eat, grain and bread bought',
    },
    forge: {
      greeting: 'A slate hangs by the Iron Crane\'s scale: "Ore, iron and tools sold. Ore, iron and wood bought, and cave ore from your pouch weighs the same as any."',
      prompt: 'Ore, iron and tools sold · ore, iron and wood bought',
    },
    market: {
      greeting: `The Hollow Market's price board, chalked fresh: "Grain, bread, wood and tools to buy. All six goods bought. Hats, packs and robes for a fee paid once. Shut at ${MARKET_SHUTS}."`,
      prompt: 'Four goods sold, six bought, looks for a one-time fee',
    },
  },
  'Redstone Gorge': {
    inn: {
      greeting: 'Scratched on a red slate by the Ember Kettle\'s hearth: "Loaves on the shelf. A meal for a wounded traveller. Gorge prices paid for grain and bread off the road."',
      prompt: 'Bread to buy, a meal to eat, grain and bread bought',
    },
    forge: {
      greeting: 'Cut into the lintel of the Great Redstone Forge: "Ore, iron and tools sold. Ore, iron and wood bought at the posted price, cave ore from your pouch too."',
      prompt: 'Ore, iron and tools sold · ore, iron and wood bought',
    },
    market: {
      greeting: `A board nailed under the Gorge Market's awnings: "Grain, bread, wood and tools to buy. All six goods bought. A look is yours for one fee. The awnings come down at ${MARKET_SHUTS}."`,
      prompt: 'Four goods sold, six bought, looks for a one-time fee',
    },
  },
};

const PLAIN: TownLines = {
  inn: { greeting: 'A board by the counter: "Bread by the loaf, a meal for the hurt, and the posted price for grain and bread."', prompt: 'Bread to buy, a meal to eat, grain and bread bought' },
  forge: { greeting: 'A board by the scale: "Ore, iron and tools sold. Ore, iron and wood bought at the posted price, cave ore from your pouch too."', prompt: 'Ore, iron and tools sold · ore, iron and wood bought' },
  market: { greeting: `The price board: "Grain, bread, wood and tools to buy. All six goods bought. Looks for a fee paid once. Shut at ${MARKET_SHUTS}."`, prompt: 'Four goods sold, six bought, looks for a one-time fee' },
};

const linesOf = (town: string, kind: CounterKindId): VenueLines => (COUNTER_LINES[town] ?? PLAIN)[kind];

export function greetingOf(town: string, kind: CounterKindId): string {
  return linesOf(town, kind).greeting;
}

/** The prompt over an open counter: `[E] Trade at the Drunken Crane Inn`. */
export function counterPrompt(town: string, kind: CounterKindId, name: string): { key: string; text: string; detail: string } {
  return { key: 'E', text: `Trade at the ${name}`, detail: linesOf(town, kind).prompt };
}

/** What a shut market shows instead of a prompt to trade: said of this town's own stalls, at night. */
export function shutPrompt(town: string, name: string): { key: string; text: string; detail: string } {
  const detail = town === 'Redstone Gorge'
    ? `The awnings are down and the gorge wind has the street. They open at ${MARKET_OPENS}.`
    : town === 'Emerald Hollow'
      ? `The stalls are shuttered and their lanterns are out. They open at ${MARKET_OPENS}.`
      : `Nobody is behind the counter. They open at ${MARKET_OPENS}.`;
  return { key: '·', text: `The ${name} are shut for the night`, detail };
}
