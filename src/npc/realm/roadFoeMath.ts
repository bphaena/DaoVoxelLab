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
import { BlockTimer, CRAFT, StrafeSide, strafeRadial, wantsHeavy } from '../fightCraft';
import type { Good, Stock } from '../../sim';
import type { MartialIntent } from '../../sim/techniques/intents';
import type { CampKind, CaravanKind, WorldReport } from '../../sim/world';

export type FoeKind = 'bandit' | 'acolyte' | 'elder' | 'wolf' | 'boar';
export type FoeBrainKind = 'melee' | 'caster' | 'charger';

/**
 * Who an air juggle can send up: the rank and file. A Spirit Boar takes no knock at all and a
 * Cultist Elder is a camp's master; neither reports being airborne, so a launch does nothing to them.
 */
export const JUGGLED: Record<FoeKind, boolean> = { bandit: true, acolyte: true, wolf: true, elder: false, boar: false };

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
  /**
   * What its art IS, as a master reads it (plan §7.6): the strike chain, the bite, the orb volley,
   * the charge. The tell shows it, and a technique that answers it can cancel it (`foeArt`).
   */
  art: MartialIntent;
  /** What its heavy is (the crimson overhead, the Ground Rune); omitted = it has none. */
  heavyArt?: MartialIntent;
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
  /** Strain its guard takes before a Guard Break (humanoids; beasts have no gauge). */
  maxStrain?: number;
  /** Fights like a swordsman: circles between blows, blocks a swing, throws the heavy (`fightCraft`). */
  craft?: boolean;
  /** Damage of its heavy (crimson, unblockable) blow; 0 / omitted = it has none. */
  heavy?: number;
  /** Backs off once when its health is low (`CRAFT.retreatBelow`) before it re-engages. */
  retreatOnce?: boolean;
  /** Caster: every Nth cast is a Ground Rune instead of orbs (0 / omitted = never), `runes` marks a cast. */
  runeEvery?: number;
  runes?: number;
  /** Caster: blinks away when its target comes close (`BLINK`). */
  blink?: boolean;
}

const NONE = { reach: 0, recover: 0, holdMin: 0, holdMax: 0, range: 0, cooldown: 0, orbSpeed: 0, volley: 0, volleyGap: 0, reflectDamage: 0, chargeFrom: 0, chargeMin: 0, chargeSpeed: 0, chargeMax: 0 };

export const FOES: Readonly<Record<FoeKind, FoeStats>> = {
  bandit: {
    ...NONE, entity: 'bandit_marauder', label: 'Bandit Marauder', brain: 'melee', hp: 70, speed: 5.4,
    centreY: 0.95, hitRadius: 0.7, plateY: 2.1, telegraph: 0.45, damage: 9, knock: 5, fleeBelow: 0.25, aggro: 18,
    reach: 2.1, recover: 0.7, maxStrain: 80, craft: true, heavy: 14, retreatOnce: true,
    art: 'sweeping_flurry', heavyArt: 'heavy_smash',
  },
  acolyte: {
    ...NONE, entity: 'cultist_acolyte', label: 'Cultist Acolyte', brain: 'caster', hp: 50, speed: 4.2,
    centreY: 0.95, hitRadius: 0.7, plateY: 2.1, telegraph: 0.7, damage: 8, knock: 3, fleeBelow: 0.25, aggro: 24,
    holdMin: 9, holdMax: 15, range: 26, cooldown: 2.8, orbSpeed: 15, volley: 1, volleyGap: 0, reflectDamage: 50,
    maxStrain: 60, runeEvery: 3, runes: 1, blink: true, art: 'qi_projectile', heavyArt: 'heavy_smash',
  },
  elder: {
    ...NONE, entity: 'cultist_elder', label: 'Cultist Elder', brain: 'caster', hp: 160, speed: 3.2,
    centreY: 1.1, hitRadius: 0.8, plateY: 2.45, telegraph: 1.3, damage: 12, knock: 4, fleeBelow: 0, aggro: 28,
    holdMin: 11, holdMax: 18, range: 30, cooldown: 5.5, orbSpeed: 13, volley: 3, volleyGap: 0.3, reflectDamage: 60,
    maxStrain: 120, runeEvery: 2, runes: 3, blink: true, art: 'qi_projectile', heavyArt: 'heavy_smash',
  },
  wolf: {
    ...NONE, entity: 'wilderness_wolf', label: 'Wilderness Wolf', brain: 'melee', hp: 45, speed: 7,
    centreY: 0.6, hitRadius: 0.65, plateY: 1.4, telegraph: 0.4, damage: 7, knock: 3, fleeBelow: 0.4, aggro: 16,
    reach: 1.9, recover: 0.9, art: 'rushing_lunge',
  },
  boar: {
    ...NONE, entity: 'spirit_boar', label: 'Spirit Boar', brain: 'charger', hp: 240, speed: 4.4,
    centreY: 0.8, hitRadius: 1.0, plateY: 1.95, telegraph: 0.8, damage: 16, knock: 9, fleeBelow: 0, aggro: 20,
    reach: 2.0, recover: 1.5, chargeFrom: 14, chargeMin: 7, chargeSpeed: 13, chargeMax: 1.6, art: 'rushing_lunge',
  },
};

/**
 * A village duelist (`society/Duels.ts`): the same swordsman's brain as a bandit, with the bout's
 * own numbers. Not a road foe (it has no entity and no camp), so it is not in `FOES`. He fights
 * like the watch, one thrust at a time: a lunge, where a bandit's cuts are a flurry.
 */
export const DUELIST: FoeStats = {
  ...NONE, entity: '', label: 'Duelist', brain: 'melee', hp: 70, speed: 4.6,
  centreY: 0.95, hitRadius: 0.75, plateY: 2.1, telegraph: 0.55, damage: 9, knock: 4, fleeBelow: 0, aggro: 0,
  reach: 2.5, recover: 0.7, maxStrain: 100, craft: true, heavy: 14, art: 'rushing_lunge', heavyArt: 'heavy_smash',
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
  /** Seconds since the target began its latest swing (0 on the frame it starts; omit = none). */
  swingAge?: number;
  /** The target is holding a shield up. */
  shielding?: boolean;
  /** The last strafe step had nowhere to go (a wall, a drop). */
  strafeBlocked?: boolean;
  /** Own health 0..1 (omit = full). */
  hpFrac?: number;
  /** Ground Runes already burning (a caster marks no more than `RUNE.max`). */
  runesLive?: number;
}

export interface FoeIntent {
  move: 'none' | 'approach' | 'retreat' | 'charge' | 'strafe';
  /** While strafing: which way round (+1 / -1), and +1 back off / -1 close in / 0 hold the range. */
  strafeSide: 1 | -1;
  radial: -1 | 0 | 1;
  /** The block is up this frame. */
  block: boolean;
  /** 0 = none, else progress 0..1 of the wind-up being shown. */
  telegraph: number;
  /** The wind-up being shown is a HEAVY (crimson: the overhead, a Ground Rune). */
  heavyTell: boolean;
  /** The heavy blow lands this frame (unblockable; the owner checks reach). */
  heavy: boolean;
  /** A Ground Rune is marked under the target this frame. */
  rune: boolean;
  /** The caster blinks away this frame (the owner finds the free line; `blinkFailed` if there is none). */
  blink: boolean;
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

/**
 * The art a foe is showing this frame, or null: its heavy while a crimson wind-up shows, its own
 * art through any other wind-up and (a charger) for the whole run that follows, since the run is
 * the blow.
 */
export function foeArt(stats: FoeStats, it: Readonly<FoeIntent>): MartialIntent | null {
  if (it.telegraph > 0) return it.heavyTell ? stats.heavyArt ?? stats.art : stats.art;
  return it.move === 'charge' ? stats.art : null;
}

export type FoeBrainState =
  | 'idle' | 'close' | 'windup' | 'recover' | 'volley' | 'charge' | 'stagger'
  | 'heavy' | 'strafe' | 'block' | 'retreat' | 'blink';

/** One spell of circling between blows, and how far the target may go before the foe gives chase. */
export const FOE_STRAFE = { seconds: 1.4, leash: 8, speed: 0.6 } as const;

/** A cultist's answer to a blade in its face: a short blink back along a free line. */
export const BLINK = { within: 3, back: 6, seconds: 0.35, cooldown: 8 } as const;

/**
 * One brain for every road foe; `stats.brain` picks the pattern.
 *   melee    close, wind up (`telegraph` seconds), strike, recover
 *   caster   hold a band from the target, wind up, loose `volley` orbs `volleyGap` apart, cool down
 *   charger  close to `chargeFrom` (or back off to `chargeMin`: it wants a run-up), paw the
 *            ground (`telegraph`), run straight for `chargeMax` seconds or until it hits
 *            (`endCharge`), stand winded for `recover`
 * A `craft` fighter (bandit, duelist) adds the swordsman's three habits from `fightCraft`: it
 * circles between blows, blocks a swing it sees coming, and throws the crimson heavy after two
 * normal blows or at once against a held shield. A bandit also backs off once when badly hurt.
 * A caster with `runeEvery` marks Ground Runes on some casts, and one with `blink` steps away
 * from a target that gets within `BLINK.within`.
 * Fleeing and grabbing are errands, decided by `pickTarget`; a brain only fights.
 */
export class FoeBrain {
  state: FoeBrainState = 'idle';
  private timer = 0;
  private cooldown: number;
  private fired = 0;
  private backoff = 0;
  /** A flinch or a reel (it may still get a block up), as opposed to a parry or a Guard Break. */
  private soft = false;
  /** Normal blows thrown since the last heavy. */
  private normals = 0;
  private strafeT = 0;
  /** Seconds after its own blow in which it cannot block: the punish window. */
  private open = 0;
  private retreated = false;
  private casts = 0;
  private runeCast = false;
  private blinkCd = 0;
  private readonly guard = new BlockTimer();
  private readonly circle: StrafeSide;
  private readonly out: FoeIntent = {
    move: 'none', strafeSide: 1, radial: 0, block: false, telegraph: 0, heavyTell: false, heavy: false, rune: false, blink: false,
    strike: false, shot: false, shotIndex: 0, launch: false, stunned: false,
  };

  /** `phase` 0..1 staggers a party's first volleys; `id` picks the side a swordsman circles on. */
  constructor(readonly stats: FoeStats, phase = 0, id = 0) {
    this.cooldown = stats.brain === 'caster' ? 0.5 + clamp01(phase) * stats.cooldown * 0.6 : 0;
    this.circle = new StrafeSide(id);
  }

  /** Mid wind-up of the heavy: a light hit does not stop it. */
  get committed(): boolean {
    return this.state === 'heavy';
  }

  /** A parried blow or a Guard Break leaves it wide open; a wind-up in progress is lost. */
  stagger(seconds: number): void {
    this.state = 'stagger';
    this.soft = false;
    this.timer = Math.max(this.timer, seconds);
    this.guard.drop();
  }

  /** A blow that got through: the wind-up is lost and it reels for `seconds` (it may still block). */
  reel(seconds: number): void {
    if (this.state === 'stagger' && !this.soft) return;
    if (this.state === 'charge') return;
    this.timer = this.state === 'stagger' ? Math.max(this.timer, seconds) : seconds;
    this.state = 'stagger';
    this.soft = true;
  }

  /** The blink found no free line: stand and fight, and try again soon. */
  blinkFailed(): void {
    if (this.state === 'blink') this.state = 'close';
    this.blinkCd = 1.5;
  }

  /** Back to standing (it has turned to an errand). */
  reset(): void {
    if (this.state !== 'stagger') this.state = 'idle';
    this.guard.drop();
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
    o.strike = o.shot = o.launch = o.stunned = o.block = o.heavy = o.heavyTell = o.rune = o.blink = false;
    o.radial = 0;
    o.strafeSide = this.circle.side;
    this.cooldown = Math.max(0, this.cooldown - s.dt);
    this.open = Math.max(0, this.open - s.dt);
    this.blinkCd = Math.max(0, this.blinkCd - s.dt);
    if (st.craft) {
      // The block: only with a target, on its level, never mid blow or wide open.
      const q = this.state;
      const free = s.hasTarget && this.open <= 0 && Math.abs(s.dy) < 1.9
        && (q === 'close' || q === 'strafe' || q === 'block' || q === 'idle' || q === 'retreat' || (q === 'stagger' && this.soft));
      if (this.guard.step(s.dt, free, s.swingAge ?? 99, s.dist <= CRAFT.blockReach)) {
        this.state = 'block';
        o.block = true;
        return o;
      }
      if (this.state === 'block') this.state = 'close';
    }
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
    const level = Math.abs(s.dy) < 1.9;
    // Badly hurt: back off once, out of reach, and come again.
    if (st.retreatOnce && !this.retreated && (s.hpFrac ?? 1) < CRAFT.retreatBelow
      && (this.state === 'close' || this.state === 'strafe' || this.state === 'idle')) {
      this.retreated = true;
      this.state = 'retreat';
      this.timer = CRAFT.retreatSeconds;
    }
    switch (this.state) {
      case 'windup':
        this.timer -= s.dt;
        o.telegraph = Math.max(0.001, clamp01(1 - this.timer / st.telegraph));
        if (this.timer <= 0) {
          o.strike = true;
          o.telegraph = 0;
          this.state = 'recover';
          this.timer = this.open = st.recover;
          this.normals++;
        }
        break;
      case 'heavy':
        this.timer -= s.dt;
        o.heavyTell = true;
        o.telegraph = Math.max(0.001, clamp01(1 - this.timer / CRAFT.heavyTelegraph));
        if (this.timer <= 0) {
          o.heavy = true;
          o.heavyTell = false;
          o.telegraph = 0;
          this.state = 'recover';
          this.timer = this.open = CRAFT.heavyRecover;
          this.normals = 0;
        }
        break;
      case 'recover':
        this.timer -= s.dt;
        if (this.timer > 0) break;
        // Between blows a swordsman circles.
        if (st.craft && level && s.visible && s.dist <= FOE_STRAFE.leash) {
          this.state = 'strafe';
          this.strafeT = FOE_STRAFE.seconds;
          o.move = 'strafe';
          o.radial = strafeRadial(s.dist);
        } else this.state = 'close';
        break;
      case 'strafe':
        this.strafeT -= s.dt;
        if (this.strafeT <= 0 || !level || !s.visible || s.dist > FOE_STRAFE.leash) {
          this.state = 'close';
          o.move = s.dist > st.reach ? 'approach' : 'none';
          break;
        }
        o.move = 'strafe';
        o.strafeSide = this.circle.step(s.dt, !!s.strafeBlocked);
        o.radial = strafeRadial(s.dist);
        break;
      case 'retreat':
        this.timer -= s.dt;
        if (this.timer <= 0) this.state = 'close';
        else if (s.dist < CRAFT.retreatTo) o.move = 'retreat';
        break;
      default:
        this.state = 'close';
        if (s.dist <= st.reach && level) {
          if (st.craft && (st.heavy ?? 0) > 0 && wantsHeavy(this.normals, !!s.shielding)) {
            this.state = 'heavy';
            this.timer = CRAFT.heavyTelegraph;
            o.heavyTell = true;
          } else {
            this.state = 'windup';
            this.timer = st.telegraph;
          }
          o.telegraph = 0.001;
        } else o.move = 'approach';
        break;
    }
    return o;
  }

  private caster(s: FoeSense, o: FoeIntent): FoeIntent {
    const st = this.stats;
    // A blade in its face: blink away instead of standing there (a volley already leaving is finished first).
    if (this.state === 'blink') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'close';
    } else if (st.blink && this.blinkCd <= 0 && s.dist < BLINK.within && Math.abs(s.dy) < 2.5 && this.state !== 'volley') {
      if (this.state === 'windup') this.cooldown = Math.max(this.cooldown, 0.6);
      this.state = 'blink';
      this.timer = BLINK.seconds;
      this.blinkCd = BLINK.cooldown;
      o.blink = true;
      return o;
    }
    if (this.state === 'windup') {
      this.timer -= s.dt;
      o.telegraph = Math.max(0.001, clamp01(1 - this.timer / st.telegraph));
      o.heavyTell = this.runeCast;
      if (this.timer <= 0) {
        this.state = 'volley';
        this.fired = 0;
        this.timer = 0;
      } else return o;
    }
    if (this.state === 'volley') {
      this.timer -= s.dt;
      o.telegraph = 1;
      o.heavyTell = this.runeCast;
      if (this.timer <= 0) {
        const count = this.runeCast ? Math.max(1, st.runes ?? 1) : st.volley;
        if (this.runeCast) o.rune = true;
        else o.shot = true;
        o.shotIndex = this.fired++;
        this.timer = this.runeCast ? RUNE.gap : st.volleyGap;
        if (this.fired >= count) {
          this.state = 'close';
          this.cooldown = st.cooldown;
          o.telegraph = 0;
          o.heavyTell = false;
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
      this.casts++;
      const every = st.runeEvery ?? 0;
      this.runeCast = every > 0 && this.casts % every === 0 && (s.runesLive ?? 0) < RUNE.max;
      o.telegraph = 0.001;
      o.heavyTell = this.runeCast;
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

// ---------------------------------------------------------------------------- ground runes

/**
 * The Ground Rune (heavy): a crimson circle marked under the target that detonates `fuse` seconds
 * later. Unblockable; walk out of it. It carves nothing (`crater` 0). At most `max` burn at once.
 */
export const RUNE = {
  radius: 2.6, fuse: 1.1, damage: 14, lift: 6, max: 3, gap: 0.45, crater: 0, reach: 2.2,
  /** A rune is not marked on top of one that burns already (centres nearer than this share of the radius): it goes beside it. */
  stack: 0.5,
  beside: 1.25,
} as const;

/** One burning rune: centre, radius, when it was marked (`t0`, seconds) and how long it burns. */
export interface RuneHazard {
  x: number;
  z: number;
  r: number;
  t0: number;
  fuse: number;
  /** Height of the ground it was marked on. */
  y: number;
  /** What it is (its caster's `heavyArt`), for whoever is caught in it with an answer up. */
  art?: MartialIntent;
}

/** Mark a rune at (x, z) now. Null (and nothing added) when `RUNE.max` are already burning. */
export function placeRune(live: RuneHazard[], x: number, y: number, z: number, now: number): RuneHazard | null {
  if (live.length >= RUNE.max) return null;
  const r: RuneHazard = { x, z, r: RUNE.radius, t0: now, fuse: RUNE.fuse, y };
  live.push(r);
  return r;
}

/**
 * Where the next rune is marked: at the target's feet (x, z), unless a rune already burns there
 * (a target that has not moved). Then it goes beside that one, across the line from the caster
 * at (fromX, fromZ), to one side and the other by turns: someone who stands still is caught
 * once, not three times, and the way out of the first circle is not always the same.
 */
export function runeSpot(live: readonly RuneHazard[], x: number, z: number, fromX: number, fromZ: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  out.x = x;
  out.z = z;
  let under: RuneHazard | null = null;
  for (let i = 0; i < live.length && !under; i++) {
    if (Math.hypot(live[i].x - x, live[i].z - z) < live[i].r * RUNE.stack) under = live[i];
  }
  if (!under) return out;
  let dx = x - fromX, dz = z - fromZ;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) (dx = 1), (dz = 0);
  else (dx /= len), (dz /= len);
  const side = live.length % 2 === 1 ? 1 : -1;
  out.x = under.x - dz * side * under.r * RUNE.beside;
  out.z = under.z + dx * side * under.r * RUNE.beside;
  return out;
}

/** How far the fuse has burned, 0..1. */
export function runeFrac(r: RuneHazard, now: number): number {
  return clamp01((now - r.t0) / Math.max(1e-3, r.fuse));
}

/** The rune goes off at or after this moment. */
export function runeDue(r: RuneHazard, now: number): boolean {
  return now - r.t0 >= r.fuse;
}

/** Is a body at (x, y, z) caught when the rune goes off? (Feet within the circle, near its ground.) */
export function inRune(r: RuneHazard, x: number, y: number, z: number): boolean {
  return Math.hypot(x - r.x, z - r.z) <= r.r && Math.abs(y - r.y) <= RUNE.reach;
}

/** Remove and return the runes that go off at `now` (in the order they were marked). */
export function dueRunes(live: RuneHazard[], now: number, out: RuneHazard[] = []): RuneHazard[] {
  out.length = 0;
  for (let i = 0; i < live.length; ) {
    if (runeDue(live[i], now)) out.push(...live.splice(i, 1));
    else i++;
  }
  return out;
}

const BLINK_TURNS = [0, 0.6, -0.6, 1.2, -1.2];

/**
 * Where a blink from (px, pz) away from (tx, tz) may land, best first: straight back, then
 * swinging out to either side (`side` picks which side is tried first). The owner takes the
 * first with a free line and ground to stand on.
 */
export function blinkSpots(px: number, pz: number, tx: number, tz: number, side: number, out: { x: number; z: number }[]): { x: number; z: number }[] {
  let ux = px - tx, uz = pz - tz;
  const d = Math.hypot(ux, uz);
  if (d < 1e-4) {
    ux = 1;
    uz = 0;
  } else {
    ux /= d;
    uz /= d;
  }
  for (let i = 0; i < BLINK_TURNS.length; i++) {
    const a = BLINK_TURNS[i] * (side < 0 ? -1 : 1);
    const c = Math.cos(a), sn = Math.sin(a);
    const o = out[i] ?? (out[i] = { x: 0, z: 0 });
    o.x = px + (ux * c - uz * sn) * BLINK.back;
    o.z = pz + (ux * sn + uz * c) * BLINK.back;
  }
  out.length = BLINK_TURNS.length;
  return out;
}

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
