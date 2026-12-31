/**
 * roadFoeMath — everything about the road foes that needs no scene: who they are, how each
 * kind fights (small `step(sense) -> intent` brains, like the cave's), who goes for what, when
 * a hand closes on a lot, where a party comes out of the trees, when a fight is over and what
 * the realm is told about it. No three.js, no world, no clock: `RoadFoes.ts` feeds it what the
 * bodies perceive and turns the answers into movement, blows, orbs and `WorldReport`s, and
 * `tests/roadFoes.test.ts` runs the same answers against a real realm sim with no renderer.
 *
 * The realm sim owns every outcome (`src/sim/world/threats.ts`): a camp's head-count, what is
 * in its stash, whether a cart was robbed. This file only decides which report is the honest
 * one for what happened in front of the player.
 */
import type { Good, Stock } from '../../sim';
import type { CampKind, CaravanKind, WorldReport } from '../../sim/world';

export type FoeKind = 'bandit' | 'acolyte' | 'elder' | 'wolf' | 'boar';
export type FoeBrainKind = 'melee' | 'caster' | 'charger';

export interface FoeStats {
  /** Entity-pack id and the name on its plate. */
  entity: string;
  label: string;
  brain: FoeBrainKind;
  hp: number;
  speed: number;
  /** Hit point above the feet, its radius, and where the plate hangs. */
  centreY: number;
  hitRadius: number;
  plateY: number;
  /** Seconds of wind-up the player is shown before a blow / a volley / a charge. */
  telegraph: number;
  damage: number;
  knock: number;
  /** Runs for the camp below this share of its health (0 = never). */
  fleeBelow: number;
  /** How far off a garrison notices the player. */
  aggro: number;
  // melee
  reach: number;
  recover: number;
  // caster: keeps its target in the hold band, one volley per cooldown
  holdMin: number;
  holdMax: number;
  range: number;
  cooldown: number;
  orbSpeed: number;
  volley: number;
  volleyGap: number;
  reflectDamage: number;
  // charger: a straight run from `chargeFrom` (it backs off to `chargeMin` first), winded afterwards
  chargeFrom: number;
  chargeMin: number;
  chargeSpeed: number;
  chargeMax: number;
}

const NONE = { reach: 0, recover: 0, holdMin: 0, holdMax: 0, range: 0, cooldown: 0, orbSpeed: 0, volley: 0, volleyGap: 0, reflectDamage: 0, chargeFrom: 0, chargeMin: 0, chargeSpeed: 0, chargeMax: 0 };

export const FOES: Readonly<Record<FoeKind, FoeStats>> = {
  bandit: {
    ...NONE, entity: 'bandit_marauder', label: 'Bandit Marauder', brain: 'melee', hp: 70, speed: 5.4,
    centreY: 0.95, hitRadius: 0.7, plateY: 2.1, telegraph: 0.45, damage: 9, knock: 5, fleeBelow: 0.25, aggro: 18,
    reach: 2.1, recover: 0.7,
  },
  acolyte: {
    ...NONE, entity: 'cultist_acolyte', label: 'Cultist Acolyte', brain: 'caster', hp: 50, speed: 4.2,
    centreY: 0.95, hitRadius: 0.7, plateY: 2.1, telegraph: 0.7, damage: 8, knock: 3, fleeBelow: 0.25, aggro: 24,
    holdMin: 9, holdMax: 15, range: 26, cooldown: 2.8, orbSpeed: 15, volley: 1, volleyGap: 0, reflectDamage: 50,
  },
  elder: {
    ...NONE, entity: 'cultist_elder', label: 'Cultist Elder', brain: 'caster', hp: 160, speed: 3.2,
    centreY: 1.1, hitRadius: 0.8, plateY: 2.45, telegraph: 1.3, damage: 12, knock: 4, fleeBelow: 0, aggro: 28,
    holdMin: 11, holdMax: 18, range: 30, cooldown: 5.5, orbSpeed: 13, volley: 3, volleyGap: 0.3, reflectDamage: 60,
  },
  wolf: {
    ...NONE, entity: 'wilderness_wolf', label: 'Wilderness Wolf', brain: 'melee', hp: 45, speed: 7,
    centreY: 0.6, hitRadius: 0.65, plateY: 1.4, telegraph: 0.35, damage: 7, knock: 3, fleeBelow: 0.4, aggro: 16,
    reach: 1.9, recover: 0.9,
  },
  boar: {
    ...NONE, entity: 'spirit_boar', label: 'Spirit Boar', brain: 'charger', hp: 240, speed: 4.4,
    centreY: 0.8, hitRadius: 1.0, plateY: 1.95, telegraph: 0.8, damage: 16, knock: 9, fleeBelow: 0, aggro: 20,
    reach: 2.0, recover: 1.5, chargeFrom: 14, chargeMin: 7, chargeSpeed: 13, chargeMax: 1.6,
  },
};

/** The limits of the layer: how much of the realm's trouble gets a body at once, and for how long. */
export const ROAD_FOES = {
  /** Foe bodies in the scene at once: ambush parties first (two parties of three fit), garrisons with what is left. */
  maxFoes: 6,
  /** How many of them cast a shadow: the nearest to the player. A body is some 15 draws, and as many again with its shadow. */
  shadows: 3,
  /** A cart's ambush goes live when the player is this near it; beyond `abandon` it is handed back to the dice. */
  liveRange: 120,
  abandon: 150,
  /** Sim minutes that must be left before the dice fall for a late claim to be worth it. */
  minMinutesLeft: 3,
  /** Real seconds a robbers' fight may last before the party breaks off, and a beast's harrying. */
  fightMax: 36,
  harryMax: 20,
  /** A foe that has turned for home is gone after this many seconds, or this far from the cart. */
  fleeMax: 9,
  escape: 30,
  /** A foe that has not come within `stuckNear` of anything it wants for this long is stuck. */
  stuckSeconds: 14,
  /** Cultists stand off and throw for this long before one of them goes for the bed. */
  runnerDelay: 7,
  /** Camps get bodies inside `garrisonIn` voxels of the player and lose them beyond `garrisonOut`. */
  garrisonIn: 110,
  garrisonOut: 135,
  /** A garrison fighter dragged this far from the camp gives up and walks home. */
  leash: 44,
  /** Real seconds between `caravanStruck by 'foe'` reports for one cart (each holds it a few minutes). */
  struckEvery: 7,
  /** After the player has struck a cart, its bed and strongbox can be reached for this long. */
  heldUp: 45,
} as const;

/** A hand on a lot: how near the bed, how much further an arm stretches once the feet have stopped, and how long it takes to drag one off. */
export const GRAB = { reach: 2.5, stretch: 1.2, seconds: 0.9 } as const;

// ---------------------------------------------------------------------------- who comes down

/** The bodies of a party (or a garrison) of `n` fighters from a camp of this kind. */
export function partyKinds(kind: CampKind, n: number, elder: boolean, out: FoeKind[] = []): FoeKind[] {
  out.length = 0;
  const count = Math.max(0, Math.floor(n));
  for (let i = 0; i < count; i++) {
    if (kind === 'bandits') out.push('bandit');
    else if (kind === 'cultists') out.push(elder && i === 0 ? 'elder' : 'acolyte');
    else if (kind === 'wolves') out.push('wolf');
    else out.push('boar');
  }
  return out;
}

/**
 * Which bodies cast a shadow: the `budget` nearest, by squared distance. One that casts already
 * counts as a third nearer, so two at much the same distance do not trade the shadow back and forth.
 * Writes into `out` (true = casts) and returns it; `dist2[i] < 0` marks a body that is gone.
 */
export function pickShadows(dist2: ArrayLike<number>, casting: ArrayLike<boolean>, n: number, budget: number, out: boolean[]): boolean[] {
  for (let i = 0; i < n; i++) out[i] = false;
  for (let k = 0; k < budget; k++) {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (out[i] || dist2[i] < 0) continue;
      const d = casting[i] ? dist2[i] * 0.45 : dist2[i];
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) break;
    out[best] = true;
  }
  return out;
}

/** Which of a robbing party goes straight for the bed: a bandit at once, an acolyte after the first volleys. */
export function runnerIndex(kind: CampKind, n: number): number {
  if (kind === 'bandits') return 0;
  if (kind === 'cultists') return n - 1;
  return -1;
}

/** Fighters standing at the camp: its strength less everyone out on the road. */
export function garrisonSize(strength: number, away: number): number {
  return Math.max(0, Math.floor(strength) - Math.max(0, Math.floor(away)));
}

/**
 * Where fighter `i` of `n` comes out: on an arc `radius` from the cart, on the camp's side of
 * the road, staggered so they do not arrive as one.
 */
export function spawnPoint(i: number, n: number, cx: number, cz: number, campX: number, campZ: number, radius: number, out: { x: number; z: number }): { x: number; z: number } {
  const base = Math.atan2(campZ - cz, campX - cx);
  const a = base + (n > 1 ? (i / (n - 1) - 0.5) * 1.6 : 0);
  const r = radius + (i % 2) * 2;
  out.x = cx + Math.cos(a) * r;
  out.z = cz + Math.sin(a) * r;
  return out;
}

/** Index into a camp's trail (road end first) for fighter `i` to step out of, and the one it runs back to. */
export function trailSpawn(i: number, length: number): number {
  return Math.max(0, Math.min(length - 1, 11 + i * 3));
}

export function trailEscape(length: number): number {
  return Math.max(0, Math.min(length - 1, 44));
}

/**
 * May this ambush get bodies? Only around a cart that has one, with the player near enough to
 * see it, with time left before the dice fall, and with room for the whole party.
 */
export function canGoLive(q: { embodied: boolean; playerDist: number; minutesLeft: number; foes: number; freeSlots: number }): boolean {
  return q.embodied && q.playerDist <= ROAD_FOES.liveRange && q.minutesLeft >= ROAD_FOES.minMinutesLeft && q.foes > 0 && q.freeSlots >= q.foes;
}

// ---------------------------------------------------------------------------- brains

export interface FoeSense {
  dt: number;
  hasTarget: boolean;
  /** Horizontal distance to the target, and target feet height minus own. */
  dist: number;
  dy: number;
  visible: boolean;
}

export interface FoeIntent {
  move: 'none' | 'approach' | 'retreat' | 'charge';
  /** 0 = none, else progress 0..1 of the wind-up being shown. */
  telegraph: number;
  /** The blow lands this frame (the owner checks reach and the shield). */
  strike: boolean;
  /** An orb leaves this frame; `shotIndex` of `stats.volley`. */
  shot: boolean;
  shotIndex: number;
  /** The charge starts this frame (the owner fixes its direction). */
  launch: boolean;
  stunned: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export type FoeBrainState = 'idle' | 'close' | 'windup' | 'recover' | 'volley' | 'charge' | 'stagger';

/**
 * One brain for every road foe; `stats.brain` picks the pattern.
 *   melee    close, wind up (`telegraph` seconds), strike, recover
 *   caster   hold a band from the target, wind up, loose `volley` orbs `volleyGap` apart, cool down
 *   charger  close to `chargeFrom` (or back off to `chargeMin`: it wants a run-up), paw the
 *            ground (`telegraph`), run straight for `chargeMax` seconds or until it hits
 *            (`endCharge`), stand winded for `recover`
 * Fleeing and grabbing are errands, decided by `pickTarget`; a brain only fights.
 */
export class FoeBrain {
  state: FoeBrainState = 'idle';
  private timer = 0;
  private cooldown: number;
  private fired = 0;
  private backoff = 0;
  private readonly out: FoeIntent = { move: 'none', telegraph: 0, strike: false, shot: false, shotIndex: 0, launch: false, stunned: false };

  /** `phase` 0..1 staggers a party's first volleys. */
  constructor(readonly stats: FoeStats, phase = 0) {
    this.cooldown = stats.brain === 'caster' ? 0.5 + clamp01(phase) * stats.cooldown * 0.6 : 0;
  }

  /** A parried blow or a heavy hit leaves it reeling; a wind-up in progress is lost. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.timer = Math.max(this.timer, seconds);
  }

  /** Back to standing (it has turned to an errand). */
  reset(): void {
    if (this.state !== 'stagger') this.state = 'idle';
  }

  /** The charge hit something, or ran out of ground. */
  endCharge(): void {
    if (this.state !== 'charge') return;
    this.state = 'recover';
    this.timer = this.stats.recover;
  }

  step(s: FoeSense): FoeIntent {
    const o = this.out, st = this.stats;
    o.move = 'none';
    o.telegraph = 0;
    o.strike = o.shot = o.launch = o.stunned = false;
    this.cooldown = Math.max(0, this.cooldown - s.dt);
    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) {
        o.stunned = true;
        return o;
      }
      this.state = 'idle';
    }
    if (!s.hasTarget) {
      this.state = 'idle';
      return o;
    }
    if (st.brain === 'melee') return this.melee(s, o);
    if (st.brain === 'caster') return this.caster(s, o);
    return this.charger(s, o);
  }

  private melee(s: FoeSense, o: FoeIntent): FoeIntent {
    const st = this.stats;
    switch (this.state) {
      case 'windup':
        this.timer -= s.dt;
        o.telegraph = Math.max(0.001, clamp01(1 - this.timer / st.telegraph));
        if (this.timer <= 0) {
          o.strike = true;
          o.telegraph = 0;
          this.state = 'recover';
          this.timer = st.recover;
        }
        break;
      case 'recover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.state = 'close';
        break;
      default:
        this.state = 'close';
        if (s.dist <= st.reach && Math.abs(s.dy) < 1.9) {
          this.state = 'windup';
          this.timer = st.telegraph;
          o.telegraph = 0.001;
        } else o.move = 'approach';
        break;
    }
    return o;
  }

  private caster(s: FoeSense, o: FoeIntent): FoeIntent {
    const st = this.stats;
    if (this.state === 'windup') {
      this.timer -= s.dt;
      o.telegraph = Math.max(0.001, clamp01(1 - this.timer / st.telegraph));
      if (this.timer <= 0) {
        this.state = 'volley';
        this.fired = 0;
        this.timer = 0;
      } else return o;
    }
    if (this.state === 'volley') {
      this.timer -= s.dt;
      o.telegraph = 1;
      if (this.timer <= 0) {
        o.shot = true;
        o.shotIndex = this.fired++;
        this.timer = st.volleyGap;
        if (this.fired >= st.volley) {
          this.state = 'close';
          this.cooldown = st.cooldown;
          o.telegraph = 0;
        }
      }
      return o;
    }
    this.state = 'close';
    if (s.dist < st.holdMin) o.move = 'retreat';
    else if (s.dist > st.holdMax) o.move = 'approach';
    if (this.cooldown <= 0 && s.visible && s.dist <= st.range && s.dist >= 3) {
      this.state = 'windup';
      this.timer = st.telegraph;
      o.telegraph = 0.001;
      o.move = 'none';
    }
    return o;
  }

  private charger(s: FoeSense, o: FoeIntent): FoeIntent {
    const st = this.stats;
    switch (this.state) {
      case 'windup':
        this.timer -= s.dt;
        o.telegraph = Math.max(0.001, clamp01(1 - this.timer / st.telegraph));
        if (this.timer <= 0) {
          o.launch = true;
          o.telegraph = 0;
          o.move = 'charge';
          this.state = 'charge';
          this.timer = st.chargeMax;
        }
        break;
      case 'charge':
        this.timer -= s.dt;
        o.move = 'charge';
        if (this.timer <= 0) {
          this.state = 'recover';
          this.timer = st.recover;
          o.move = 'none';
        }
        break;
      case 'recover':
        this.timer -= s.dt;
        o.stunned = true;
        if (this.timer <= 0) this.state = 'close';
        break;
      default:
        this.state = 'close';
        if (s.dist < st.chargeMin && this.backoff < BACKOFF_MAX) {
          // Too close for a run-up: back off first (but not for ever, if there is no room to).
          this.backoff += s.dt;
          o.move = 'retreat';
        } else if (s.dist <= st.chargeFrom && s.visible && Math.abs(s.dy) < 2.5) {
          this.backoff = 0;
          this.state = 'windup';
          this.timer = st.telegraph;
          o.telegraph = 0.001;
        } else o.move = 'approach';
        break;
    }
    return o;
  }
}

/** Seconds a charger spends backing off for a run-up before it charges from where it stands. */
const BACKOFF_MAX = 2.5;

// ---------------------------------------------------------------------------- who goes for what

export type FoeTarget = 'none' | 'player' | 'escort' | 'cart' | 'animal' | 'driver';
export type FoeErrand = 'fight' | 'grab' | 'harry' | 'flee';

export interface TargetSense {
  kind: FoeKind;
  /** The one of a robbing party that goes for the bed first. */
  runner: boolean;
  /** Seconds the fight has run. */
  age: number;
  carrying: boolean;
  hpFrac: number;
  /** The player has hurt it lately. */
  aggro: boolean;
  /** Distances (Infinity = not there, or down). */
  dPlayer: number;
  dEscort: number;
  /** The fight is over for this party (its time ran out, or the sim ended it). */
  over: boolean;
}

export interface TargetChoice {
  target: FoeTarget;
  errand: FoeErrand;
}

/**
 * What one foe of an ambush party does now.
 *   bandit   the runner goes for the bed unless someone is right on top of it; the others cut
 *            down the road guard and whoever comes at them, then help themselves too
 *   cultist  throws at the player if in range, else at the road guard, else at the cart and its
 *            driver; after `runnerDelay` one acolyte walks in for a lot
 *   wolf     worries the draught animal; turns on whoever hurts it or stands in its way
 *   boar     charges the cart; charges the player instead once the player has hurt it
 * Anyone carrying a lot, badly hurt, or out of time runs for the camp.
 */
export function pickTarget(s: TargetSense, out: TargetChoice): TargetChoice {
  const st = FOES[s.kind];
  out.target = 'none';
  out.errand = 'flee';
  if (s.over || s.carrying || s.hpFrac < st.fleeBelow) return out;
  out.errand = 'fight';
  switch (s.kind) {
    case 'bandit':
      if ((s.aggro && s.dPlayer < 30) || s.dPlayer < 4.5) out.target = 'player';
      else if (!s.runner && s.dEscort < 16) out.target = 'escort';
      else if (!s.runner && s.dPlayer < 14) out.target = 'player';
      else {
        out.target = 'cart';
        out.errand = 'grab';
      }
      break;
    case 'acolyte':
    case 'elder':
      if (s.dPlayer < st.range || (s.aggro && s.dPlayer < st.range + 10)) out.target = 'player';
      else if (s.runner && s.age >= ROAD_FOES.runnerDelay) {
        out.target = 'cart';
        out.errand = 'grab';
      } else if (s.dEscort < st.range) out.target = 'escort';
      else out.target = s.kind === 'elder' ? 'cart' : 'driver';
      break;
    case 'wolf':
      if ((s.aggro && s.dPlayer < 24) || s.dPlayer < 3) out.target = 'player';
      else if (s.dEscort < 5) out.target = 'escort';
      else {
        out.target = 'animal';
        out.errand = 'harry';
      }
      break;
    default:
      if (s.aggro && s.dPlayer < 30) out.target = 'player';
      else {
        out.target = 'cart';
        out.errand = 'harry';
      }
      break;
  }
  return out;
}

/** The lot a hand closes on: the dearest good on the bed first (`order` = trade goods, cheapest first), one lot of it. */
export function pickLot<G extends Good>(cargo: Readonly<Stock>, lot: Readonly<Record<G, number>>, order: readonly G[], out: { good: Good; qty: number }): boolean {
  for (let i = order.length - 1; i >= 0; i--) {
    const g = order[i], have = cargo[g];
    if (!(have > 0)) continue;
    out.good = g;
    out.qty = Math.min(have, Math.max(1, lot[g]));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------- how it ends

export interface FightTally {
  /** Wolves and the boar: they harry, they do not rob. */
  harass: boolean;
  /** Foes still on the field (alive, not gone). */
  present: number;
  /** Foes that got away carrying a lot or the purse. */
  lootGone: number;
  /** Foes the defenders killed or drove off hurt. */
  beaten: number;
  /** The party's time ran out with foes still on the field. */
  timedOut: boolean;
  /** The player's distance from the cart. */
  playerDist: number;
}

export type Verdict = 'fight' | 'abandon' | 'repelled' | 'robbed' | 'harried';

/**
 * Is the fight over, and how?
 *   abandon   the player walked away, or the party broke off untouched without taking anything:
 *             what nobody saw is the dice's to decide
 *   robbed    at least one of them got away with a lot or the purse
 *   harried   the beasts worried the cart for as long as they cared to
 *   repelled  every one of them is dead or driven off empty-handed
 */
export function fightVerdict(t: FightTally): Verdict {
  if (t.playerDist > ROAD_FOES.abandon) return 'abandon';
  if (t.present > 0) return 'fight';
  if (t.harass) return t.timedOut && t.beaten === 0 ? 'harried' : 'repelled';
  if (t.lootGone > 0) return 'robbed';
  if (t.timedOut && t.beaten === 0) return 'abandon';
  return 'repelled';
}

/** What the realm is told when a live ambush ends in front of the player. */
export function verdictReport(id: number, v: Verdict): WorldReport | null {
  switch (v) {
    case 'repelled': return { type: 'ambushOver', id, repelled: true };
    case 'robbed':
    case 'harried': return { type: 'ambushOver', id, repelled: false };
    case 'abandon': return { type: 'ambushAbandon', id };
    default: return null;
  }
}

/** Who a blow on a cart is laid to: the player's own hand, a foe's, or nobody the realm cares about. */
export function strikeBy(source: string | undefined): 'player' | 'foe' | null {
  if (source === 'monster') return 'foe';
  if (source === 'guard' || source === 'world') return null;
  return 'player';
}

/** The alarm's label: what is on the road, and which road. */
export function ambushLabel(kind: CampKind | undefined, road: string): string {
  const on = road === '' ? 'the road' : `the ${road}`;
  if (kind === 'wolves') return `Wolves on ${on}`;
  if (kind === 'boar') return `Boar on ${on}`;
  return `Ambush on ${on}`;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** How a banner names a carrier: "the Green Banner", "the Emerald Hollow Courier", but "Old Pan the Peddler" (a man, not a cart's banner). */
export function carrierPhrase(kind: CaravanKind | undefined, name: string | undefined): string {
  if (!name) return 'the cart';
  return kind === 'peddler' ? name : `the ${name}`;
}

/** "AMBUSH ON THE TRADE ROAD · 3 bandits on the Emerald Hollow Cart"; `cart` is the carrier as a sentence names it (`carrierPhrase`). */
export function ambushToast(kind: CampKind | undefined, foes: number, cart: string, road: string): string {
  const who = kind === 'wolves' ? count(foes, 'wolf', 'wolves') : kind === 'boar' ? 'a spirit boar' : kind === 'cultists' ? count(foes, 'cultist', 'cultists') : count(foes, 'bandit', 'bandits');
  return `${ambushLabel(kind, road).toUpperCase()} · ${who} on ${cart}`;
}
