/**
 * RoadFoes — the realm's camps and ambushes in 3D, and the player's own hand on a cart.
 *
 * THE SIM DECIDES, THE BODIES REPORT. A camp is a row in `WorldSim.state.camps` (a head-count and
 * a stash), an ambush a row in `state.ambushes` (a cart held on the road, dice due at a minute).
 * This file gives the ones near the player bodies and tells the realm what happened to them,
 * through `WorldReport`s and nothing else (`src/sim/world/threats.ts` is the other half):
 *
 *   garrisons  within `ROAD_FOES.garrisonIn` voxels of a camp its living fighters stand on the
 *              site's own ground. They turn on a player who comes close or strikes one
 *              (`campAssaulted`), and each one that falls is `foeSlain`. At strength 0 the realm
 *              clears the camp and says what went back to whom (`campCleared`); the site stands
 *              empty until the sim regroups it.
 *   ambushes   `ambushStarted` on a cart that has a body, with the player near: the party steps
 *              out of the camp's trail (`ambushLive`) and the fight is real. Bandits cut down the
 *              road guard and whoever comes at them and drag lots off the bed (`cargoGrabbed`;
 *              kill the carrier and it is `cargoRecovered`); cultists stand off and throw orbs,
 *              their Elder a slow three-orb volley, and one acolyte goes for the bed; wolves
 *              worry the ox and the boar charges the cart (`caravanStruck by 'foe'`), neither
 *              robs. It ends when they are all dead, gone or out of time (`ambushOver`), when the
 *              player walks away (`ambushAbandon`), or when the sim ends it first.
 *   the raid   a cart the player has struck (`caravanStruck by 'player'`) can be robbed: a lot at
 *              a time off the bed (`cargoGrabbed by 'player'`) and the purse off the driver
 *              (`purseGrabbed`). Heat, WANTED and the news are the sim's; nothing is added here.
 *   the alarm  a live ambush is a `VillageAlert` of kind 'ambush', a compass marker and the bell.
 *
 * Who targets what, when a hand closes on a lot and how a fight is judged are pure functions in
 * `roadFoeMath.ts`. Every body has a deadline there (`fightMax`, `fleeMax`, `stuckSeconds`): a
 * foe that cannot reach anything gives up, and a fight nobody is watching goes back to the dice.
 * At most `ROAD_FOES.maxFoes` foes have bodies at once; per-frame work is over those bodies only.
 */
import { Mesh, Vector3, type Object3D, type Sprite } from 'three';
import { ArtWindow, type OpenArt } from '../../combat/counterMath';
import { clearTelegraph, makeGlowSprite, NamePlate, TELL_HEAVY, TELL_NORMAL, telegraph } from '../../combat/gfx';
import { IMPACT, Stance } from '../../combat/impact';
import { dayOf, type Good } from '../../sim';
import { TRADE_GOODS, type Ambush, type Camp, type Caravan, type TradeGood, type WorldEvent } from '../../sim/world';
import type { SocietyHud } from '../../societyTypes';
import type { CompassMarker, DamageInfo, GameContext, VillageAlert, VillageHudState } from '../../types';
import { CARGO_BONES, boneGeometry, createEntityMaterial, type PoseState } from '../../voxel/entities';
import { getGear, wieldGear } from '../../voxel/gear';
import type { WildSite } from '../../voxel/WildSites';
import { BellSchedule, bellVolume, pickAlert, type AlertChoice } from '../alarmMath';
import { BLOCK_ARC_COS, CRAFT } from '../fightCraft';
import { showOutcome, showParried } from '../foeFx';
import { GroundMarks } from '../GroundMarks';
import { GUARD } from '../GuardBrain';
import { strafeCell } from '../guardPursuit';
import { NpcBody } from '../NpcBody';
import { isStandable, nearestStandable, type Cell } from '../Pathfinder';
import { CARGO_OF, cargoText } from './caravanMath';
import type { CaravanPart, CaravanView, CaravanViews } from './CaravanViews';
import { EntityActor } from './EntityActor';
import type { Realm } from './Realm';
import type { PackField } from './TrailPacks';
import {
  BLINK, FOES, FOE_STRAFE, FoeBrain, GRAB, JUGGLED, ROAD_FOES, RUNE, ambushLabel, blinkSpots, dueRunes, foeArt, inRune, placeRune, runeSpot, ambushToast, canGoLive, carrierPhrase, fightVerdict, garrisonSize, partyKinds, pickLot, pickShadows, pickTarget,
  runnerIndex, spawnPoint, strikeBy, trailEscape, trailSpawn, verdictReport,
  type FightTally, type FoeIntent, type RuneHazard, type FoeKind, type FoeSense, type FoeStats, type FoeTarget, type TargetChoice, type TargetSense, type Verdict,
} from './roadFoeMath';

const STREAM_EVERY = 0.25;
const CULT_ORB = 0xb478ff;
const ELDER_ORB = 0xff5ad2;
const BED_REACH = 2.4;
/** The bed runs this far back from a cart's centre. */
const BED_LENGTH = 1.8;
const PURSE_REACH = 2.4;
/** Hit radius of what a foe strikes at: a cart, an animal, a person. */
const RADIUS: Record<FoeTarget, number> = { none: 0, player: 0, escort: 0, driver: 0, cart: 1.25, animal: 0.9 };

function castOn(o: Object3D): void {
  if ((o as Mesh).isMesh) o.castShadow = true;
}
function castOff(o: Object3D): void {
  if ((o as Mesh).isMesh) o.castShadow = false;
}

/**
 * A road foe's figure: an `EntityActor` that can also say which art it has open and have it
 * knocked out of it (plan §7.6). A cart, an ox and a driver are plain actors and never can.
 */
export class FoeActor extends EntityActor {
  /** The art it is winding up or has just thrown (`RoadFoes.engage` tracks it every frame). */
  readonly art = new ArtWindow();
  /** How the art is knocked out of it (`RoadFoes.knockOut`). */
  onCancel: ((staggerSec: number) => void) | null = null;

  openArt(): OpenArt | null {
    return this.alive ? this.art.read() : null;
  }

  cancelArt(staggerSec: number): void {
    this.onCancel?.(staggerSec);
  }

  override dispose(): void {
    this.art.abort();
    this.onCancel = null;
    super.dispose();
  }
}

/** One foe with a body: a figure from the entity pack, a walking body, a brain. */
export class RoadFoe {
  readonly stats: FoeStats;
  readonly actor: FoeActor;
  readonly body: NpcBody;
  readonly plate: NamePlate;
  readonly brain: FoeBrain;
  /** A humanoid's guard (block, Strain, Guard Break); a beast has none. */
  readonly stance: Stance | null;
  /** The qi gathering at a caster's staff. */
  readonly glow: Sprite | null;
  readonly armR: Object3D | null;
  readonly neck: Object3D | null;
  readonly pose: PoseState = { clip: 'idle', speed: 0, distance: 0, seed: 0 };
  readonly choice: TargetChoice = { target: 'none', errand: 'fight' };
  fight: Fight | null = null;
  garrison: Garrison | null = null;
  /** Its place in the party, and whether it is the one that goes for the bed. */
  index = 0;
  runner = false;
  /** Where it stands when nothing is happening, and where it runs to. */
  post: Cell;
  home: Cell;
  /** The lot on its back (in the camp's stash as far as the realm is concerned), or the cart's purse. */
  carry: Good | 'purse' | null = null;
  carryQty = 0;
  carryMesh: Mesh | null = null;
  aggro = 0;
  byPlayer = false;
  /** A defender has drawn blood. */
  hurt = false;
  /** It gave up on its own (stuck, nothing to reach). */
  quit = false;
  /** Out of the fight: dead, or away. Removed at the end of the frame. */
  gone = false;
  /** Whether its meshes cast a shadow (the nearest few do; see `ROAD_FOES.shadows`). */
  shadow = true;
  dead = false;
  age = 0;
  repath = 0;
  stuck = 0;
  fleeing = 0;
  grab = 0;
  telegraph = 0;
  wasTelegraph = false;
  /** The wind-up showing is a heavy (crimson); the block is up; the last blow thrown was the heavy. */
  heavyTell = false;
  blockUp = false;
  struckHeavy = false;
  /** Eyes on this point whatever the feet do (circling, backing off). */
  facing = false;
  faceX = 0;
  faceZ = 0;
  strafeFail = false;
  /** The rune circle under a caster while it winds up (a `GroundMarks` id). */
  castMark = 0;
  sinceStrike = 9;
  charging = false;
  chargeX = 0;
  chargeZ = 1;
  stall = 0;
  sight = true;
  sightTimer = 0;
  drain = 0;
  wander = 0;
  gait = 0;

  constructor(readonly id: number, readonly kind: FoeKind, readonly camp: number, readonly site: Post | null, actor: FoeActor, body: NpcBody, cell: Cell) {
    this.stats = FOES[kind];
    this.actor = actor;
    this.body = body;
    this.post = cell;
    this.home = cell;
    this.brain = new FoeBrain(this.stats, (id * 0.37) % 1, id);
    this.stance = (this.stats.maxStrain ?? 0) > 0 ? new Stance(this.stats.maxStrain ?? 0, CRAFT.blockFrac, BLOCK_ARC_COS) : null;
    actor.stance = this.stance;
    actor.label = this.stats.label;
    this.plate = new NamePlate(this.stats.label, kind === 'elder' ? '#ff8a3a' : '#e05a4a');
    this.plate.sprite.position.y = this.stats.plateY;
    actor.root.add(this.plate.sprite);
    this.armR = actor.rig.bones.get('armR') ?? null;
    this.neck = actor.rig.bones.get('neck') ?? null;
    if (this.stats.brain === 'caster') {
      this.glow = makeGlowSprite(kind === 'elder' ? ELDER_ORB : CULT_ORB, 0.1, 0.9);
      this.glow.visible = false;
      actor.root.add(this.glow);
    } else this.glow = null;
    this.pose.seed = id;
    body.placeAt(cell);
  }
}

/** The road guard of an ambushed cart, while he fights. */
class GuardFighter {
  state: 'ready' | 'windup' | 'recover' = 'ready';
  timer = 0;
  stagger = 0;
  repath = 0;
  constructor(readonly body: NpcBody) {}
}

/** A live ambush: a party, the cart it is on, and how it is going. */
export class Fight {
  readonly foes: RoadFoe[] = [];
  readonly tally: FightTally = { harass: false, present: 0, lootGone: 0, beaten: 0, timedOut: false, playerDist: 0 };
  age = 0;
  /** The party has turned for home (its time ran out, or the sim ended the ambush). */
  over = false;
  /** The sim ended it itself: nothing more is reported. */
  ended = false;
  guard: GuardFighter | null = null;
  /** One of them has the driver's purse (there is only the one). */
  purse = false;
  struckAt = -99;
  emote = 0;
  label = '';
  /** Where the alarm points. */
  x = 0;
  y = 0;
  z = 0;

  constructor(readonly id: number, readonly camp: number, readonly kind: Camp['kind'], readonly view: CaravanView, readonly site: WildSite | null, readonly since: number) {}
}

/** Where a group at home stands: a camp's site, or a trail pack's post. */
export interface Post {
  center: { x: number; z: number };
  stand: Cell[];
}

/** A camp's fighters at home, or a trail pack at its post (`camp` -1, `pack` its index). */
export class Garrison {
  readonly foes: RoadFoe[] = [];
  engaged = false;
  constructor(readonly camp: number, readonly site: Post, readonly pack = -1) {}
}

/** A lot on its way from a cart bed into the player's hands. */
interface FlyingLot {
  mesh: Mesh;
  t: number;
  from: Vector3;
}

export interface RoadFoesDeps {
  ctx: GameContext;
  realm: Realm;
  caravans: CaravanViews;
  hud: VillageHudState;
  society: SocietyHud;
}

export class RoadFoes {
  /** Every foe that has a body right now. */
  readonly foes: RoadFoe[] = [];
  readonly fights: Fight[] = [];
  readonly garrisons: Garrison[] = [];
  readonly stats = { spawned: 0, slain: 0, fled: 0, fights: 0, repelled: 0, robbed: 0, harried: 0, abandoned: 0, grabbed: 0, recovered: 0, playerLots: 0, playerPurses: 0, ms: 0 };

  /**
   * Trail packs (`TrailPacks.ts` decides who is out; the bodies are these). A pack is a group at
   * its post like a camp's garrison, so it fights the player and nothing else, and an ambush
   * party takes its bodies when it needs the slots (`claim`).
   */
  readonly packField: PackField = {
    free: () => ROAD_FOES.maxFoes - this.foes.length,
    has: (pack, member) => {
      const g = this.packOf(pack);
      return !!g && g.foes.some((x) => !x.gone && x.index === member);
    },
    spawn: (pack, member, post, kind) => {
      if (this.foes.length >= ROAD_FOES.maxFoes) return false;
      const stand = post.stand[member % post.stand.length];
      const cell = this.ground(stand.x + 0.5, stand.y, stand.z + 0.5);
      if (!cell) return false;
      let g = this.packOf(pack);
      if (!g) {
        g = new Garrison(-1, post, pack);
        this.garrisons.push(g);
      }
      const foe = this.spawn(kind, -1, null, cell);
      foe.garrison = g;
      foe.index = member;
      foe.wander = 2 + ((foe.id * 1.7) % 6);
      foe.body.yaw = (foe.id * 2.4) % (Math.PI * 2);
      g.foes.push(foe);
      return true;
    },
    dismiss: (pack) => {
      const g = this.packOf(pack);
      if (g) this.dismiss(g);
    },
  };
  /** A member of a trail pack died (`TrailPacks.fell`). */
  onPackFoeDown: ((pack: number, member: number) => void) | null = null;
  /** Called at the end of every streaming pass, after ambushes and camps have taken the bodies they want. */
  onStream: (() => void) | null = null;

  private readonly ctx: GameContext;
  private readonly realm: Realm;
  private readonly caravans: CaravanViews;
  private readonly hud: VillageHudState;
  private readonly society: SocietyHud;
  private readonly material = createEntityMaterial();
  private nextId = 1;
  private time = 0;
  private streamTimer = 0;
  private readonly shadeDist: number[] = [];
  private readonly shadeHas: boolean[] = [];
  private readonly shadeWant: boolean[] = [];
  /** Ambushes this layer put bodies on: their endings are worth a banner. */
  private readonly mine = new Set<number>();
  /** By caravan id: until when its bed can be reached, and the day its beating was reported. */
  private readonly heldUp = new Map<number, number>();
  private readonly struckDay = new Map<number, number>();
  private readonly flying: FlyingLot[] = [];
  /** Ground Runes burning right now (`RUNE.max` at most), and the circles drawn for them and for casts. */
  private readonly runes: RuneHazard[] = [];
  private readonly blown: RuneHazard[] = [];
  private readonly marks: GroundMarks;
  private readonly spots: { x: number; z: number }[] = [];
  private readonly spot = { x: 0, z: 0 };

  // the alarm
  private readonly bell = new BellSchedule();
  private readonly ambushAlert: VillageAlert = { kind: 'ambush', label: '', x: 0, y: 0, z: 0 };
  private readonly marker: CompassMarker = { id: 'alarm:ambush', kind: 'alarm', label: '', x: 0, z: 0 };
  private loudest: Fight | null = null;
  private readonly choices: AlertChoice[] = [
    { kind: 'raid', here: false, distance: 0, since: 0 },
    { kind: 'ambush', here: false, distance: 0, since: 0 },
  ];
  private readonly both: AlertChoice[] = [];

  // the raid prompt
  private prompt: { key: string; text: string; detail?: string } | null = null;
  private promptOf: CaravanView | null = null;
  private promptWhat: 'bed' | 'purse' | '' = '';
  private promptGood: Good | '' = '';

  // scratch: nothing below is allocated per frame
  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly v3 = new Vector3();
  private readonly feet = new Vector3();
  private readonly sense: FoeSense = { dt: 0, hasTarget: false, dist: 0, dy: 0, visible: true };
  private readonly pick: TargetSense = { kind: 'bandit', runner: false, age: 0, carrying: false, hpFrac: 1, aggro: false, dPlayer: Infinity, dEscort: Infinity, over: false };
  private readonly lot: { good: Good; qty: number } = { good: 'grain', qty: 0 };
  private readonly kinds: FoeKind[] = [];
  private readonly point = { x: 0, z: 0 };

  constructor(deps: RoadFoesDeps) {
    this.ctx = deps.ctx;
    this.realm = deps.realm;
    this.caravans = deps.caravans;
    this.hud = deps.hud;
    this.society = deps.society;
    this.marks = new GroundMarks(deps.ctx.scene, 10);
    deps.caravans.onReleased = (view) => this.released(view);
    deps.caravans.onStruck = (view, part, _amount, info) => this.struck(view, part, info);
  }

  // ------------------------------------------------------------------ the realm speaks

  /** The realm's events, as `Realm.onWorldEvents` hands them on. */
  hear(events: readonly WorldEvent[], headless: boolean): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'ambushStarted') {
        if (!headless) this.claim(e.id);
      } else if (e.type === 'ambushEnded') {
        const f = this.fightOf(e.id);
        if (f) {
          // The sim got there first (the backstop, the cart forced on, the camp cleared): they break off.
          f.ended = true;
          f.over = true;
        }
        if (this.mine.delete(e.id) && !headless) this.banner(e);
      } else if (e.type === 'campCleared') {
        if (!headless) this.cleared(e);
      } else if (e.type === 'caravanRobbed') {
        if (headless) continue;
        const c = this.caravan(e.id);
        const took = e.coin > 0 ? `${e.coin} coin` : cargoText(e.goods);
        this.ctx.hud?.toast(`YOU ROBBED ${carrierPhrase(c?.kind, c?.name).toUpperCase()} · ${took}`, '#ff9d88');
      }
    }
  }

  private banner(e: Extract<WorldEvent, { type: 'ambushEnded' }>): void {
    const c = this.caravan(e.caravan);
    const name = carrierPhrase(c?.kind, c?.name);
    const hud = this.ctx.hud;
    if (!hud) return;
    if (e.robbed) {
      const goods = cargoText(e.goods);
      const lost = goods !== '' && e.coin > 0 ? `${goods} and ${e.coin} coin` : goods !== '' ? goods : `${e.coin} coin`;
      hud.toast(`${name.toUpperCase()} WAS ROBBED · lost ${lost}`, '#ff9d88');
    } else if (e.repelled) {
      hud.toast(`AMBUSH BEATEN OFF · ${name} ${c && c.kind !== 'cart' ? 'goes' : 'drives'} on`, '#9be7a8');
    } else if ((e.delayed ?? 0) > 0) {
      hud.toast(`${name.toUpperCase()} WAS HARRIED · ${c?.kind === 'peddler' ? 'the mule' : 'it'} stands shaken on the road`, '#ffb86b');
    }
  }

  private cleared(e: Extract<WorldEvent, { type: 'campCleared' }>): void {
    const camp = this.camp(e.camp);
    if (!camp) return;
    const g = this.garrisonOf(e.camp);
    if (e.by !== 'player' && !g) return;
    const goods = cargoText(e.returnedGoods);
    const back = goods !== '' && e.returnedCoin > 0 ? `${goods} and ${e.returnedCoin} coin` : goods !== '' ? goods : e.returnedCoin > 0 ? `${e.returnedCoin} coin` : '';
    const who = e.by === 'player' ? '' : ' BY THE WARDENS';
    this.ctx.hud?.toast(`${camp.name.toUpperCase()} CLEARED${who}`, '#ffd36b');
    if (back !== '') this.ctx.hud?.toast(`Its stash went back to its owners · ${back}`, '#ffd36b');
    const site = this.siteOf(camp);
    if (site && back !== '') {
      // The stash is broken open: what was in it is already back in its owners' books.
      const at = this.v1.set(site.stash.x + 0.5, site.stash.y + 0.8, site.stash.z + 0.5);
      const fx = this.ctx.voxel.fx;
      fx.flash(at, 0xffd36b, 3.5, 0.5);
      fx.burst({ position: at, color: 0xffd36b, count: 26, speed: 5, life: 0.9, size: 0.16, gravity: 0.8 });
      this.ctx.audio.play('slot', 0.7, 0.8);
    }
  }

  // ------------------------------------------------------------------ lookups

  private camp(id: number): Camp | null {
    const C = this.realm.world.state.camps;
    for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i];
    return null;
  }

  private caravan(id: number): Caravan | null {
    const C = this.realm.world.state.caravans;
    for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i];
    return null;
  }

  private ambush(id: number): Ambush | null {
    const A = this.realm.world.state.ambushes;
    for (let i = 0; i < A.length; i++) if (A[i].id === id) return A[i];
    return null;
  }

  private siteOf(camp: Camp): WildSite | null {
    const W = this.ctx.voxel.realm.wilds;
    for (let i = 0; i < W.length; i++) if (W[i].name === camp.name) return W[i];
    return null;
  }

  private fightOf(id: number): Fight | null {
    for (let i = 0; i < this.fights.length; i++) if (this.fights[i].id === id) return this.fights[i];
    return null;
  }

  private fightOn(view: CaravanView): Fight | null {
    for (let i = 0; i < this.fights.length; i++) if (this.fights[i].view === view) return this.fights[i];
    return null;
  }

  private garrisonOf(camp: number): Garrison | null {
    for (let i = 0; i < this.garrisons.length; i++) if (this.garrisons[i].camp === camp) return this.garrisons[i];
    return null;
  }

  private packOf(pack: number): Garrison | null {
    for (let i = 0; i < this.garrisons.length; i++) if (this.garrisons[i].pack === pack) return this.garrisons[i];
    return null;
  }

  /** A standable cell at or near a column, at about height `y`. */
  private ground(x: number, y: number, z: number): Cell | null {
    const world = this.ctx.world, cx = Math.floor(x), cz = Math.floor(z), cy = Math.round(y);
    for (let d = 0; d <= 6; d++) {
      if (isStandable(world, cx, cy + d, cz)) return { x: cx, y: cy + d, z: cz };
      if (d > 0 && isStandable(world, cx, cy - d, cz)) return { x: cx, y: cy - d, z: cz };
    }
    return nearestStandable(world, cx, cy, cz, 4);
  }

  // ------------------------------------------------------------------ bodies

  /** Build one rig of every foe kind while the game loads: the geometry is cached, so a party coming into range costs no frame. */
  prewarm(): void {
    for (const kind of Object.keys(FOES) as FoeKind[]) {
      const st = FOES[kind];
      this.arm(kind, new FoeActor(st.entity, { material: this.material, faction: 'monster', centreY: st.centreY, hitRadius: st.hitRadius, hp: st.hp }));
    }
  }

  /** A bandit carries a Wood & Bronze Ring-Guard Dao from the gear pack. A look: the blows are the brain's. */
  private arm(kind: FoeKind, actor: FoeActor): FoeActor {
    if (kind === 'bandit') wieldGear(actor.rig, getGear('dao'));
    return actor;
  }

  private spawn(kind: FoeKind, camp: number, site: Post | null, cell: Cell): RoadFoe {
    const st = FOES[kind], ctx = this.ctx;
    const actor = this.arm(kind, new FoeActor(st.entity, { material: this.material, faction: 'monster', centreY: st.centreY, hitRadius: st.hitRadius, hp: st.hp }));
    const body = new NpcBody(ctx.world, this.realm.paths, { speed: st.speed });
    body.agile = true;
    const foe = new RoadFoe(this.nextId++, kind, camp, site, actor, body, cell);
    actor.onHit = (_a, amount, info) => this.hit(foe, amount, info);
    actor.onDeath = () => this.fell(foe);
    actor.onCancel = (sec) => this.knockOut(foe, sec);
    actor.spawn(ctx.scene, ctx.combat);
    this.place(foe, 0);
    this.foes.push(foe);
    this.stats.spawned++;
    return foe;
  }

  /** Take a body out of the scene. Reports nothing: whoever calls has said what there was to say. */
  private remove(foe: RoadFoe): void {
    const at = this.foes.indexOf(foe);
    if (at < 0) return;
    this.foes.splice(at, 1);
    const list = foe.fight ? foe.fight.foes : foe.garrison ? foe.garrison.foes : null;
    if (list) {
      const k = list.indexOf(foe);
      if (k >= 0) list.splice(k, 1);
    }
    foe.gone = true;
    foe.body.setGoal(null);
    foe.carryMesh?.removeFromParent();
    foe.carryMesh = null;
    foe.plate.sprite.removeFromParent();
    foe.plate.sprite.material.map?.dispose();
    foe.plate.sprite.material.dispose();
    if (foe.glow) {
      foe.glow.removeFromParent();
      foe.glow.material.dispose();
    }
    foe.actor.dispose();
  }

  private hit(foe: RoadFoe, amount: number, info?: DamageInfo): void {
    const by = info?.source;
    foe.byPlayer = by !== 'guard' && by !== 'monster' && by !== 'world';
    if (foe.byPlayer) foe.aggro = 8;
    if (by !== 'monster' && by !== 'world') foe.hurt = true;
    foe.grab = 0;
    const p = this.v3.copy(foe.actor.position);
    p.y += foe.stats.hitRadius * 0.7 + 0.3;
    this.ctx.hud?.spawnDamageNumber(p, Math.max(1, Math.round(amount)), { crit: !!info?.crit });
    // How the blow was resolved (`EntityActor.takeDamage`): blocked or not, and the reaction its
    // weight earns. A humanoid's Strain may break its guard; a beast has no gauge and just reels.
    const out = foe.actor.outcome;
    if (!out) return;
    const k = out.knock;
    // A launch or a re-lift takes over the vertical speed (already capped under the ceiling).
    if (info?.air && info.impulse && !out.blocked && foe.actor.airborne !== undefined) {
      foe.body.impulse(k.x, 0, k.z);
      foe.body.launch(info.impulse.y, info.air.hang);
    } else if ((k.x !== 0 || k.y !== 0 || k.z !== 0) && foe.kind !== 'boar') foe.body.impulse(k.x, Math.min(8, k.y), k.z);
    if (out.react === 'guardBreak' || out.react === 'stagger') foe.brain.stagger(out.reactTime);
    else if (out.react !== 'none') foe.brain.reel(out.reactTime);
    // The wind-up went with it: the art is no longer open (a boar mid-run does not reel, and its art stands).
    if (out.react !== 'none' && foe.brain.state === 'stagger') foe.actor.art.abort();
    if (this.ctx.hud) showOutcome(this.ctx, foe.actor.position, out, foe.stats.label);
  }

  /**
   * A foe's art is answered (a Counter Clash): the wind-up is lost, so no blow lands, no orb
   * leaves the staff, no further rune is marked and a charge stops where it is; the circle under
   * it and the glyph go; and it staggers like one whose blow was parried, with no Strain loaded.
   * (An orb already in the air and a rune already burning are no longer its to call back.)
   */
  private knockOut(foe: RoadFoe, seconds: number): void {
    const body = foe.body, stance = foe.stance;
    foe.actor.art.abort();
    foe.brain.stagger(seconds);
    if (stance) {
      stance.staggered = Math.max(stance.staggered, seconds);
      stance.blocking = stance.committed = false;
    }
    if (foe.charging) {
      foe.charging = false;
      body.impulse(-body.velocity.x, 0, -body.velocity.z);
    }
    foe.actor.committed = false;
    foe.telegraph = 0;
    foe.heavyTell = foe.wasTelegraph = false;
    this.marks.cancel(foe.castMark);
    foe.castMark = 0;
    if (foe.glow) foe.glow.visible = false;
    clearTelegraph(foe.actor);
  }

  /** A foe is dead: the lot it carried goes back, and the realm counts one fewer at its camp. */
  private fell(foe: RoadFoe): void {
    if (foe.dead) return;
    foe.dead = true;
    foe.gone = true;
    foe.actor.art.abort();
    const ctx = this.ctx, world = this.realm.world, f = foe.fight;
    const at = this.v3.copy(foe.actor.position);
    const color = foe.stats.brain === 'caster' ? CULT_ORB : foe.kind === 'boar' ? 0x8fe8c8 : 0xd8c8a0;
    ctx.voxel.fx.flash(at, color, 2.2, 0.2);
    ctx.voxel.fx.burst({ position: at, color, count: 16, speed: 6, life: 0.6, size: 0.2, gravity: 1 });
    ctx.audio.play('hit', 0.7, 0.8);
    if (foe.carry && foe.carry !== 'purse' && f) {
      world.report({ type: 'cargoRecovered', caravan: f.view.id, good: foe.carry, qty: foe.carryQty, camp: foe.camp });
      ctx.hud?.toast(`STOLEN CARGO RECOVERED · ${foe.carryQty} ${foe.carry}`, '#9be29b');
      this.stats.recovered++;
    }
    if (foe.carry === 'purse' && f) f.purse = false;
    foe.carry = null;
    if (f) f.tally.beaten++;
    this.stats.slain++;
    if (foe.garrison && foe.garrison.pack >= 0) {
      // A trail beast: no camp loses a fighter. The pack hears of it; the realm hears when the last is down.
      this.onPackFoeDown?.(foe.garrison.pack, foe.index);
      return;
    }
    const live = f && !f.ended && this.ambush(f.id);
    if (live) world.report({ type: 'foeSlain', camp: foe.camp, byPlayer: foe.byPlayer, ambush: f.id });
    else world.report({ type: 'foeSlain', camp: foe.camp, byPlayer: foe.byPlayer });
  }

  // ------------------------------------------------------------------ streaming: who gets a body

  private stream(): void {
    const S = this.realm.world.state, p = this.ctx.player.state.position, lens = this.ctx.voxel.viewPosition;
    // Ambushes the dice have not settled yet: the player may have come close since they began.
    for (let i = 0; i < S.ambushes.length; i++) {
      const a = S.ambushes[i];
      if (!a.live && !this.fightOf(a.id)) this.claim(a.id);
    }
    // Camps: bodies for the fighters at home, by distance.
    for (let i = 0; i < S.camps.length; i++) {
      const camp = S.camps[i];
      let g = this.garrisonOf(camp.id);
      const site = g ? g.site : this.siteOf(camp);
      if (!site) continue;
      const cx = site.center.x + 0.5, cz = site.center.z + 0.5;
      const d = Math.min(Math.hypot(cx - p.x, cz - p.z), Math.hypot(cx - lens.x, cz - lens.z));
      if (d > (g ? ROAD_FOES.garrisonOut : ROAD_FOES.garrisonIn)) {
        if (g) this.dismiss(g);
        continue;
      }
      let away = 0;
      for (let k = 0; k < S.ambushes.length; k++) if (S.ambushes[k].camp === camp.id) away += Math.max(0, S.ambushes[k].foes - S.ambushes[k].slain);
      const want = garrisonSize(camp.strength, away);
      if (!g) {
        if (want === 0) continue;
        g = new Garrison(camp.id, site);
        this.garrisons.push(g);
      }
      // The sim's head-count rules: fewer (a sweep, a party gone down to the road) or more (regrown).
      let have = 0;
      for (let k = 0; k < g.foes.length; k++) if (!g.foes[k].gone) have++;
      for (let k = g.foes.length - 1; k >= 0 && have > want; k--) {
        if (g.foes[k].gone) continue;
        this.remove(g.foes[k]);
        have--;
      }
      if (have < want && this.foes.length < ROAD_FOES.maxFoes && site.stand.length > 0) {
        const kinds = partyKinds(camp.kind, camp.strength, camp.elder, this.kinds);
        // Whoever is out on the road is the head of the list (the Elder goes with the party).
        let kind = kinds[Math.min(kinds.length - 1, away + have)] ?? kinds[0];
        if (kind === 'elder' && g.foes.some((x) => x.kind === 'elder')) kind = 'acolyte';
        const stand = site.stand[(have * 3 + camp.id) % site.stand.length];
        const cell = this.ground(stand.x + 0.5, stand.y, stand.z + 0.5);
        if (cell) {
          const foe = this.spawn(kind, camp.id, site, cell);
          foe.garrison = g;
          foe.index = have;
          foe.wander = 2 + ((foe.id * 1.7) % 6);
          foe.body.yaw = (foe.id * 2.4) % (Math.PI * 2);
          g.foes.push(foe);
        }
      }
      if (g.engaged && S.minute >= camp.assaultUntil - 20 && camp.strength > 0) this.realm.world.report({ type: 'campAssaulted', camp: camp.id });
      if (g.foes.length === 0 && want === 0) this.dismiss(g);
    }
    this.onStream?.();
  }

  private dismiss(g: Garrison): void {
    while (g.foes.length > 0) this.remove(g.foes[g.foes.length - 1]);
    const at = this.garrisons.indexOf(g);
    if (at >= 0) this.garrisons.splice(at, 1);
  }

  /** Put bodies on an ambush if it may have them (see `canGoLive`). */
  private claim(id: number): void {
    const a = this.ambush(id);
    if (!a || a.live || this.fightOf(id)) return;
    const S = this.realm.world.state;
    const view = this.caravans.view(a.caravan);
    const camp = this.camp(a.camp);
    if (!view || !camp || this.fightOn(view)) return;
    const p = this.ctx.player.state.position;
    let party = 0;
    for (let i = 0; i < this.foes.length; i++) if (this.foes[i].fight) party++;
    const foes = Math.max(0, a.foes - a.slain);
    const ok = canGoLive({
      embodied: view.placed, playerDist: Math.hypot(view.x - p.x, view.z - p.z), minutesLeft: a.resolveAt - S.minute, foes,
      freeSlots: ROAD_FOES.maxFoes - party,
    });
    if (!ok) return;
    // Fighters standing idle at a camp give up their bodies to the ones on the road.
    for (let i = this.foes.length - 1; i >= 0 && this.foes.length + foes > ROAD_FOES.maxFoes; i--) {
      const x = this.foes[i];
      if (x.garrison && !x.garrison.engaged) this.remove(x);
    }
    for (let i = this.foes.length - 1; i >= 0 && this.foes.length + foes > ROAD_FOES.maxFoes; i--) if (this.foes[i].garrison) this.remove(this.foes[i]);
    this.begin(a, camp, view, foes);
  }

  private begin(a: Ambush, camp: Camp, view: CaravanView, foes: number): void {
    const ctx = this.ctx, world = this.realm.world;
    const site = this.siteOf(camp);
    const kinds = partyKinds(camp.kind, foes, camp.elder && camp.strength > 0, this.kinds);
    const f = new Fight(a.id, camp.id, camp.kind, view, site, this.time);
    f.tally.harass = a.harass;
    const runner = runnerIndex(camp.kind, kinds.length);
    const trail = site ? site.trail : null;
    for (let i = 0; i < kinds.length; i++) {
      let cell: Cell | null = null;
      if (trail && trail.length > 4) {
        const t = trail[trailSpawn(i, trail.length)];
        cell = this.ground(t.x + 0.5, t.y, t.z + 0.5);
      }
      if (!cell) {
        const at = spawnPoint(i, kinds.length, view.x, view.z, camp.site.x, camp.site.z, 15, this.point);
        cell = this.ground(at.x, view.y, at.z);
      }
      if (!cell) continue;
      const foe = this.spawn(kinds[i], camp.id, site, cell);
      foe.fight = f;
      foe.index = i;
      foe.runner = i === runner;
      // Home is up the trail, out of sight of the road.
      let home: Cell | null = null;
      if (trail && trail.length > 4) {
        const t = trail[trailEscape(trail.length)];
        home = this.ground(t.x + 0.5, t.y, t.z + 0.5);
      }
      if (!home) {
        const at = spawnPoint(i, kinds.length, view.x, view.z, camp.site.x, camp.site.z, ROAD_FOES.escape + 6, this.point);
        home = this.ground(at.x, view.y, at.z);
      }
      foe.home = home ?? cell;
      foe.body.yaw = Math.atan2(-(view.x - cell.x), -(view.z - cell.z));
      f.foes.push(foe);
    }
    if (f.foes.length === 0) return; // nowhere to stand them: the dice keep it
    world.report({ type: 'ambushLive', id: a.id });
    this.mine.add(a.id);
    this.fights.push(f);
    this.stats.fights++;
    const S = world.state, c = this.caravan(a.caravan);
    const road = c && S.roads[c.road] ? S.roads[c.road].name : '';
    f.label = ambushLabel(camp.kind, road);
    f.x = view.x;
    f.y = view.y + 2.6;
    f.z = view.z;
    // The crew: the driver gets down behind the cart, the road guard squares up.
    view.crewHeld = true;
    view.driver.avatar.setSeated(false);
    view.driver.avatar.setAction('idle');
    if (view.escort) {
      const e = view.escort.pose;
      const cell = this.ground(e.x, e.y, e.z);
      if (cell) {
        const body = new NpcBody(ctx.world, this.realm.paths, { speed: 4.6 });
        body.agile = true;
        body.placeAt(cell);
        f.guard = new GuardFighter(body);
      }
    }
    ctx.hud?.toast(ambushToast(camp.kind, f.foes.length, carrierPhrase(c?.kind, c?.name), road), '#ff9d88');
    ctx.audio.play('telegraph', 0.6, 0.7);
    // The camp's head-count at home is re-read on the next frame: the party is not in two places.
    this.streamTimer = 0;
  }

  /** The fight is over: tell the realm (unless it already knows), let go of the crew, drop the bodies. */
  private finish(f: Fight, v: Verdict): void {
    const at = this.fights.indexOf(f);
    if (at < 0) return;
    this.fights.splice(at, 1);
    if (!f.ended && this.ambush(f.id)) {
      const r = verdictReport(f.id, v);
      if (r) this.realm.world.report(r);
    }
    if (v === 'abandon') {
      this.mine.delete(f.id);
      this.stats.abandoned++;
    } else if (v === 'robbed') this.stats.robbed++;
    else if (v === 'harried') this.stats.harried++;
    else this.stats.repelled++;
    while (f.foes.length > 0) this.remove(f.foes[f.foes.length - 1]);
    const view = f.view;
    view.crewHeld = false;
    if (view.driver.alive) {
      view.driver.avatar.setSeated(view.kind === 'cart');
      view.driver.avatar.setAction('idle');
    }
    if (view.escort && view.escort.alive) view.escort.avatar.setCombat('none');
    f.guard?.body.setGoal(null);
    f.guard = null;
  }

  private released(view: CaravanView): void {
    const f = this.fightOn(view);
    if (f) this.finish(f, 'abandon');
    this.heldUp.delete(view.id);
    if (this.promptOf === view) this.unprompt();
  }

  /** The clock is about to jump (N), or the player is down: every live fight goes back to the dice. */
  abandonAll(): void {
    while (this.fights.length > 0) this.finish(this.fights[this.fights.length - 1], 'abandon');
    for (let i = 0; i < this.garrisons.length; i++) this.garrisons[i].engaged = false;
  }

  /** A new realm: every body goes, and nothing is reported to a sim that is no more. */
  reset(): void {
    for (let i = 0; i < this.fights.length; i++) {
      const v = this.fights[i].view;
      v.crewHeld = false;
    }
    this.fights.length = 0;
    this.garrisons.length = 0;
    while (this.foes.length > 0) {
      const foe = this.foes[this.foes.length - 1];
      foe.fight = null;
      foe.garrison = null;
      this.remove(foe);
    }
    this.mine.clear();
    this.heldUp.clear();
    this.struckDay.clear();
    this.unprompt();
    this.silence();
    for (let i = 0; i < this.flying.length; i++) this.flying[i].mesh.removeFromParent();
    this.flying.length = 0;
    this.runes.length = 0;
    this.marks.clear();
  }

  dispose(): void {
    this.reset();
    this.marks.dispose();
    this.material.dispose();
    if (this.caravans.onReleased) this.caravans.onReleased = null;
    if (this.caravans.onStruck) this.caravans.onStruck = null;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    const t0 = performance.now();
    this.time += dt;
    this.streamTimer -= dt;
    if (this.streamTimer <= 0) {
      this.streamTimer = STREAM_EVERY;
      this.stream();
      this.shade();
    }
    for (let i = this.fights.length - 1; i >= 0; i--) this.stepFight(this.fights[i], dt);
    for (let i = 0; i < this.garrisons.length; i++) this.stepGarrison(this.garrisons[i], dt);
    for (let i = this.foes.length - 1; i >= 0; i--) {
      const foe = this.foes[i];
      if (foe.gone) this.remove(foe);
    }
    if (this.foes.length > 1) this.separate();
    if (this.runes.length > 0) this.burn();
    this.marks.update(dt);
    if (this.flying.length > 0) this.fly(dt);
    this.alarm(dt);
    this.stats.ms += (performance.now() - t0 - this.stats.ms) * 0.05;
  }

  /** The nearest few bodies cast shadows, the rest do not: a shadow doubles a body's draws. */
  private shade(): void {
    const foes = this.foes, n = foes.length, p = this.ctx.player.state.position;
    for (let i = 0; i < n; i++) {
      const q = foes[i].body.position;
      this.shadeDist[i] = foes[i].gone ? -1 : (q.x - p.x) * (q.x - p.x) + (q.z - p.z) * (q.z - p.z);
      this.shadeHas[i] = foes[i].shadow;
    }
    pickShadows(this.shadeDist, this.shadeHas, n, ROAD_FOES.shadows, this.shadeWant);
    for (let i = 0; i < n; i++) {
      const foe = foes[i];
      if (foe.shadow === this.shadeWant[i]) continue;
      foe.shadow = this.shadeWant[i];
      foe.actor.root.traverse(foe.shadow ? castOn : castOff);
    }
  }

  // ------------------------------------------------------------------ a live ambush

  private stepFight(f: Fight, dt: number): void {
    const view = f.view, state = this.ctx.player.state, p = state.position;
    f.age += dt;
    f.x = view.x;
    f.z = view.z;
    f.y = view.y + 2.6;
    if (!f.over && f.age > (f.tally.harass ? ROAD_FOES.harryMax : ROAD_FOES.fightMax)) {
      f.over = true;
      f.tally.timedOut = true;
    }
    this.crew(f, dt);
    let present = 0;
    for (let i = f.foes.length - 1; i >= 0; i--) {
      const foe = f.foes[i];
      if (foe.gone) continue;
      this.stepPartyFoe(f, foe, dt);
      if (!foe.gone) present++;
    }
    const t = f.tally;
    t.present = present;
    t.playerDist = Math.hypot(view.x - p.x, view.z - p.z);
    // The sim ended it: nothing to judge, only bodies to see off.
    if (f.ended) {
      if (present === 0 || t.playerDist > ROAD_FOES.abandon) this.finish(f, 'repelled');
      return;
    }
    const v = fightVerdict(t);
    if (v !== 'fight') this.finish(f, v);
  }

  /** The driver down behind the cart, and the road guard at his work. */
  private crew(f: Fight, dt: number): void {
    const view = f.view, camp = this.camp(f.camp);
    // The side of the cart away from where they came from.
    let ax = camp ? view.x - camp.site.x : 1, az = camp ? view.z - camp.site.z : 0;
    const al = Math.hypot(ax, az) || 1;
    ax /= al;
    az /= al;
    const rx = Math.cos(view.yaw), rz = -Math.sin(view.yaw);
    const side = ax * rx + az * rz >= 0 ? 1 : -1;
    const dp = view.driver.pose;
    dp.x = view.x + rx * side * 1.75;
    dp.z = view.z + rz * side * 1.75;
    dp.y = view.y + 0.02;
    dp.yaw = Math.atan2(rx * side, rz * side);
    dp.walkSpeed = 0;
    f.emote -= dt;
    if (f.emote <= 0) {
      f.emote = 3.2;
      view.driver.avatar.emote(f.over ? 'question' : 'alert', 2.4);
    }
    const e = view.escort, g = f.guard;
    if (!e || !g) return;
    const body = g.body, bp = body.position;
    g.stagger = Math.max(0, g.stagger - dt);
    g.repath -= dt;
    // Whoever is nearest the cart, a thief with a lot on its back first.
    let best: RoadFoe | null = null, bestD = 18;
    for (let i = 0; i < f.foes.length; i++) {
      const foe = f.foes[i];
      if (foe.gone) continue;
      const q = foe.body.position;
      if (Math.hypot(q.x - view.x, q.z - view.z) > 16) continue;
      const d = Math.hypot(q.x - bp.x, q.z - bp.z) - (foe.carry ? 6 : 0);
      if (d < bestD) {
        bestD = d;
        best = foe;
      }
    }
    const av = e.avatar;
    if (!best) {
      g.state = 'ready';
      av.setCombat('none');
      // Back to his place beside the bed.
      const hx = view.x - rx * 1.45, hz = view.z - rz * 1.45;
      if (Math.hypot(hx - bp.x, hz - bp.z) > 1.2) {
        if (g.repath <= 0) {
          g.repath = 0.6;
          const c = this.ground(hx, view.y, hz);
          if (c) body.setGoal(c, { arriveRadius: 0.8 });
        }
      } else body.setGoal(null);
    } else {
      const q = best.body.position;
      const d = Math.hypot(q.x - bp.x, q.z - bp.z);
      if (g.stagger > 0) {
        g.state = 'ready';
        av.setCombat('ready');
      } else if (g.state === 'windup') {
        g.timer -= dt;
        av.setCombat('thrust', Math.max(0, Math.min(1, 1 - g.timer / GUARD.thrustTelegraph)));
        body.yaw = Math.atan2(-(q.x - bp.x), -(q.z - bp.z));
        if (g.timer <= 0) {
          av.strike();
          this.ctx.audio.play('slash', 0.35, 0.9);
          if (d <= GUARD.thrustReach + best.stats.hitRadius + 0.4) {
            const k = 4 / (d || 1);
            best.actor.takeDamage(GUARD.thrustVsMonster, { source: 'guard', from: e.position, impulse: this.v2.set((q.x - bp.x) * k, 2, (q.z - bp.z) * k) });
          }
          g.state = 'recover';
          g.timer = GUARD.thrustRecover;
        }
      } else if (g.state === 'recover') {
        g.timer -= dt;
        av.setCombat('ready');
        if (g.timer <= 0) g.state = 'ready';
      } else if (d <= GUARD.thrustReach + best.stats.hitRadius * 0.5) {
        g.state = 'windup';
        g.timer = GUARD.thrustTelegraph;
        body.setGoal(null);
      } else {
        av.setCombat('ready');
        if (g.repath <= 0) {
          g.repath = 0.45;
          const c = this.ground(q.x, q.y, q.z);
          if (c) body.setGoal(c, { arriveRadius: 1.3 });
        }
      }
    }
    body.update(dt);
    if (g.repath <= 0.02) body.drainEvents();
    const rp = body.renderPosition, ep = e.pose;
    ep.x = rp.x;
    ep.y = rp.y;
    ep.z = rp.z;
    ep.yaw = body.yaw;
    ep.walkSpeed = body.walkSpeed;
    av.setAction(body.walkSpeed > 0.3 ? 'walk' : 'idle');
  }

  private stepPartyFoe(f: Fight, foe: RoadFoe, dt: number): void {
    const state = this.ctx.player.state, p = state.position, bp = foe.body.position, view = f.view;
    this.tick(foe, dt);
    const s = this.pick;
    s.kind = foe.kind;
    s.runner = foe.runner;
    s.age = f.age;
    s.carrying = foe.carry !== null;
    s.hpFrac = foe.actor.hp / foe.actor.maxHp;
    s.aggro = foe.aggro > 0;
    s.dPlayer = state.hp > 0 ? Math.hypot(p.x - bp.x, p.z - bp.z) : Infinity;
    const e = view.escort;
    s.dEscort = e && f.guard ? Math.hypot(e.pose.x - bp.x, e.pose.z - bp.z) : Infinity;
    s.over = f.over || foe.quit;
    const c = pickTarget(s, foe.choice);

    if (c.errand === 'flee') {
      foe.brain.reset();
      foe.actor.art.abort();
      foe.telegraph = 0;
      foe.charging = false;
      foe.fleeing += dt;
      foe.body.speedScale = foe.carry ? 0.92 : 1.15;
      if (foe.repath <= 0) {
        foe.repath = 0.6;
        foe.body.setGoal(foe.home, { arriveRadius: 1.5 });
      }
      const away = Math.hypot(bp.x - view.x, bp.z - view.z);
      const home = Math.hypot(bp.x - (foe.home.x + 0.5), bp.z - (foe.home.z + 0.5));
      if (away >= ROAD_FOES.escape || home < 2 || foe.fleeing > ROAD_FOES.fleeMax) {
        // Away up the trail. A lot on its back is the camp's now; a beaten one counts for the cart.
        if (foe.carry) f.tally.lootGone++;
        else if (foe.hurt && !f.over) f.tally.beaten++;
        foe.gone = true;
        this.stats.fled++;
        this.ctx.voxel.fx.burst({ position: this.v1.set(bp.x, bp.y + 0.4, bp.z), color: 0xb8b0a4, count: 8, speed: 2.2, life: 0.6, size: 0.4, gravity: 0.1, glow: false });
        return;
      }
      this.place(foe, dt);
      return;
    }
    foe.fleeing = 0;
    foe.body.speedScale = 1;
    const t = this.feetOf(view, f, c.target, this.feet);

    if (c.errand === 'grab') {
      // To the side of the bed nearest it, then a hand on a lot.
      foe.brain.reset();
      foe.actor.art.abort();
      foe.telegraph = 0;
      const dx = bp.x - t.x, dz = bp.z - t.z, d = Math.hypot(dx, dz) || 1;
      if (d > GRAB.reach && (d > GRAB.reach + GRAB.stretch || foe.body.moving)) {
        foe.grab = 0;
        this.goTo(foe, t.x + (dx / d) * 1.7, t.y, t.z + (dz / d) * 1.7, 0.7);
        this.watch(foe, true, dt);
      } else {
        foe.body.setGoal(null);
        this.face(foe, t.x, t.z);
        foe.grab += dt;
        foe.stuck = 0;
        if (foe.grab >= GRAB.seconds) this.take(f, foe);
      }
      this.place(foe, dt);
      return;
    }
    foe.grab = 0;
    this.engage(foe, c.target, t, f, dt);
    this.place(foe, dt);
  }

  /** A hand closes on a lot (or, on a bare bed, on the purse): the foe turns for home with it. */
  private take(f: Fight, foe: RoadFoe): void {
    const world = this.realm.world, S = world.state, c = this.caravan(f.view.id);
    foe.grab = 0;
    if (!c) {
      foe.quit = true;
      return;
    }
    if (pickLot(c.cargo, S.trade.lot, TRADE_GOODS, this.lot)) {
      const good = this.lot.good, before = c.cargo[good];
      world.report({ type: 'cargoGrabbed', caravan: c.id, good, qty: this.lot.qty, by: 'foe', camp: foe.camp });
      const got = before - c.cargo[good];
      if (got > 0) {
        foe.carry = good;
        foe.carryQty = got;
        this.shoulder(foe, good);
        this.stats.grabbed++;
        this.ctx.audio.play('slot', 0.5, 0.7);
        this.ctx.hud?.toast(`${foe.stats.label}: off with ${got} ${good}`, '#ffb86b');
        return;
      }
    }
    if (c.purse > 0 && !f.purse) {
      // Nothing on the bed worth carrying: the driver's purse will do (the realm counts it when they get away).
      f.purse = true;
      foe.carry = 'purse';
      foe.carryQty = 0;
      this.ctx.audio.play('slot', 0.5, 1.2);
      return;
    }
    foe.quit = true;
  }

  private shoulder(foe: RoadFoe, good: Good): void {
    const geo = boneGeometry(CARGO_BONES[CARGO_OF[good as TradeGood] ?? 'crate']);
    if (!geo) return;
    const mesh = new Mesh(geo, this.material);
    const back = foe.actor.rig.sockets.get('back') ?? foe.actor.root;
    mesh.position.set(-0.0, 0.05, 0.32);
    mesh.scale.setScalar(0.85);
    mesh.castShadow = foe.shadow;
    back.add(mesh);
    foe.carryMesh = mesh;
  }

  // ------------------------------------------------------------------ a camp at home

  private stepGarrison(g: Garrison, dt: number): void {
    const state = this.ctx.player.state, p = state.position, site = g.site;
    const fromCamp = Math.hypot(p.x - (site.center.x + 0.5), p.z - (site.center.z + 0.5));
    const up = state.hp > 0;
    // Do they turn on the player? One of them seeing him, or bleeding, is enough for all.
    let wake = false;
    for (let i = 0; i < g.foes.length; i++) {
      const foe = g.foes[i];
      if (foe.gone) continue;
      const bp = foe.body.position;
      const d = Math.hypot(p.x - bp.x, p.z - bp.z);
      if (foe.aggro > 0 && fromCamp < ROAD_FOES.leash * 1.5) wake = true;
      else if (d < foe.stats.aggro && Math.abs(p.y - bp.y) < 7 && fromCamp < ROAD_FOES.leash) wake = true;
    }
    const engaged = up && (wake || (g.engaged && fromCamp < ROAD_FOES.leash));
    if (engaged && !g.engaged) {
      // The realm hears of the assault once, and again while it lasts (`stream`). A trail pack has no camp to tell of.
      if (g.camp >= 0) this.realm.world.report({ type: 'campAssaulted', camp: g.camp });
      this.ctx.audio.play('telegraph', 0.5, 0.8);
    }
    g.engaged = engaged;
    for (let i = 0; i < g.foes.length; i++) {
      const foe = g.foes[i];
      if (foe.gone) continue;
      this.tick(foe, dt);
      const bp = foe.body.position;
      if (engaged) {
        foe.body.speedScale = 1;
        this.feet.set(p.x, p.y, p.z);
        this.engage(foe, 'player', this.feet, null, dt);
      } else {
        // At ease: stand the post, wander the pad now and then.
        foe.brain.reset();
        foe.actor.art.abort();
        foe.telegraph = 0;
        foe.charging = false;
        foe.body.speedScale = 0.45;
        foe.wander -= dt;
        if (foe.wander <= 0) {
          foe.wander = 6 + ((foe.id * 3.1 + this.time) % 7);
          const stand = site.stand[(foe.index + Math.floor(this.time / 5) + foe.id) % site.stand.length];
          foe.post = stand;
          foe.body.setGoal(stand, { arriveRadius: 0.6 });
        } else if (Math.hypot(bp.x - (foe.post.x + 0.5), bp.z - (foe.post.z + 0.5)) > 6 && foe.repath <= 0) {
          foe.repath = 1;
          foe.body.speedScale = 1;
          foe.body.setGoal(foe.post, { arriveRadius: 0.8 });
        }
      }
      this.place(foe, dt);
    }
  }

  // ------------------------------------------------------------------ one foe, one frame

  private tick(foe: RoadFoe, dt: number): void {
    foe.age += dt;
    foe.aggro = Math.max(0, foe.aggro - dt);
    foe.repath -= dt;
    foe.sinceStrike += dt;
    foe.sightTimer -= dt;
    foe.drain -= dt;
    // Until `engage` says otherwise this frame: no block, no heavy, free to look where it walks.
    const stance = foe.stance;
    if (stance) {
      stance.step(dt);
      stance.blocking = stance.committed = false;
    }
    foe.blockUp = foe.heavyTell = foe.facing = false;
    foe.actor.hostile = false;
    foe.actor.committed = false;
  }

  /** Where a target stands (feet). */
  private feetOf(view: CaravanView, f: Fight | null, target: FoeTarget, out: Vector3): Vector3 {
    switch (target) {
      case 'player': return out.copy(this.ctx.player.state.position);
      case 'escort': {
        const e = view.escort;
        return e ? out.set(e.pose.x, e.pose.y, e.pose.z) : out.set(view.x, view.y, view.z);
      }
      case 'driver': return out.set(view.driver.pose.x, view.driver.pose.y, view.driver.pose.z);
      case 'animal': {
        const a = view.animal.root.position;
        return out.set(a.x, a.y, a.z);
      }
      default: return out.set(view.x, view.y, view.z);
    }
  }

  /** The stuck watch: a foe that stays far from what it wants for too long gives up. */
  private watch(foe: RoadFoe, far: boolean, dt: number): void {
    foe.stuck = far ? foe.stuck + dt : 0;
    if (foe.stuck > ROAD_FOES.stuckSeconds && foe.fight) foe.quit = true;
  }

  /** Fight a target: step the brain, move as it says, land what it lands. */
  private engage(foe: RoadFoe, target: FoeTarget, t: Vector3, f: Fight | null, dt: number): void {
    const ctx = this.ctx, st = foe.stats, body = foe.body, bp = body.position;
    const s = this.sense, radius = RADIUS[target];
    s.dt = dt;
    s.hasTarget = target !== 'none';
    const dx = t.x - bp.x, dz = t.z - bp.z, flat = Math.hypot(dx, dz);
    s.dist = Math.max(0, flat - radius);
    s.dy = t.y - bp.y;
    if (st.brain === 'melee') s.visible = true;
    else {
      if (foe.sightTimer <= 0) {
        foe.sightTimer = 0.3;
        foe.sight = ctx.world.lineOfSight(bp.x, bp.y + 1.4, bp.z, t.x, t.y + 1, t.z);
      }
      s.visible = foe.sight;
    }
    // What the player's blade and shield are doing, its own health, and how many runes burn.
    const onPlayer = target === 'player';
    s.swingAge = onPlayer ? ctx.game.swingAge : 99;
    s.shielding = onPlayer && ctx.player.state.shieldActive;
    s.strafeBlocked = foe.strafeFail;
    foe.strafeFail = false;
    s.hpFrac = foe.actor.hp / foe.actor.maxHp;
    s.runesLive = onPlayer ? this.runes.length : RUNE.max;
    const it = foe.brain.step(s);
    // Its art is open from the first frame of the tell (a charge: to the end of the run), and only
    // the player can answer one thrown at the player.
    const intent = foeArt(st, it);
    foe.actor.art.track(intent, dt, onPlayer);
    foe.telegraph = it.telegraph;
    foe.heavyTell = it.heavyTell;
    foe.blockUp = it.block;
    foe.actor.hostile = onPlayer;
    foe.actor.committed = foe.brain.committed || foe.charging;
    if (foe.stance) {
      foe.stance.blocking = it.block;
      foe.stance.committed = foe.brain.committed;
      foe.stance.facing = body.yaw;
    }
    if (it.telegraph > 0 && !foe.wasTelegraph) {
      // One language for every wind-up: white-gold for what can be parried, crimson for a heavy.
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      const art = intent ?? st.art, by = foe.actor;
      if (st.brain === 'caster') {
        // A rune circle grows under the caster for the whole wind-up.
        const r = foe.kind === 'elder' ? 2.4 : 1.5;
        const color = it.heavyTell ? TELL_HEAVY : TELL_NORMAL;
        foe.castMark = this.marks.add({ x: bp.x, y: bp.y, z: bp.z, radius: r, seconds: st.telegraph, color, mode: 'grow', glyph: true });
        telegraph(ctx, this.v1.set(bp.x - fx * 0.4, bp.y + st.plateY - 0.2, bp.z - fz * 0.4), it.heavyTell ? 'heavy' : 'normal', { radius: r, duration: st.telegraph, intent: art, by });
        if (foe.glow) foe.glow.material.color.setHex(it.heavyTell ? TELL_HEAVY : foe.kind === 'elder' ? ELDER_ORB : CULT_ORB);
      } else if (it.heavyTell) {
        telegraph(ctx, this.v1.set(bp.x, bp.y + 0.15, bp.z), 'heavy', { radius: st.reach + 0.9, duration: CRAFT.heavyTelegraph, intent: art, by });
        this.marks.cancel(foe.castMark);
        foe.castMark = this.marks.add({ x: bp.x, y: bp.y, z: bp.z, radius: st.reach + 0.9, seconds: CRAFT.heavyTelegraph, color: TELL_HEAVY, mode: 'grow' });
      } else {
        telegraph(ctx, this.v1.set(bp.x - fx * 0.7, bp.y + st.centreY + 0.25, bp.z - fz * 0.7), 'normal', { intent: art, by });
        if (foe.kind === 'boar') ctx.voxel.fx.burst({ position: this.v1.set(bp.x, bp.y + 0.2, bp.z), color: 0xb8b0a4, count: 10, speed: 3, life: 0.6, size: 0.4, gravity: 0.2, glow: false });
      }
    }
    foe.wasTelegraph = it.telegraph > 0;
    this.watch(foe, s.dist > (st.brain === 'melee' ? st.reach + 4 : st.brain === 'caster' ? st.range : st.chargeFrom + 4), dt);

    if (st.brain === 'charger') {
      this.charge(foe, it, target, t, f, s.dist, dt);
      return;
    }
    if (it.move === 'approach') {
      const d = flat || 1;
      // Up to the near side of a cart or a beast, not into the middle of it.
      const stop = radius > 0 ? radius + 0.7 : 0;
      if (st.brain === 'caster') this.goTo(foe, t.x, t.y, t.z, st.holdMin);
      else if (radius > 0) {
        // ...and each from its own quarter, so a pack rings the ox instead of queueing for it.
        const a = Math.atan2(-dz, -dx) + (foe.index - 1) * 0.75;
        this.goTo(foe, t.x + Math.cos(a) * stop, t.y, t.z + Math.sin(a) * stop, 0.6);
      } else this.goTo(foe, t.x, t.y, t.z, 1.3);
    } else if (it.move === 'retreat') {
      if (foe.repath <= 0) {
        foe.repath = 0.6;
        const d = flat || 1;
        const c = this.ground(bp.x - (dx / d) * 5, bp.y, bp.z - (dz / d) * 5);
        if (c && Math.abs(c.y - bp.y) < 3) body.setGoal(c, { arriveRadius: 1 });
      }
      // A swordsman backs off with his eyes on the blade; a caster turns and runs.
      if (st.brain === 'melee') this.look(foe, t.x, t.z);
    } else if (it.move === 'strafe') {
      // Circling between blows, guard toward the target.
      body.speedScale = FOE_STRAFE.speed;
      if (foe.repath <= 0 || !body.goal) {
        foe.repath = 0.3;
        const c = strafeCell(ctx.world, bp, t, it.strafeSide, it.radial);
        if (c) body.setGoal(c, { arriveRadius: 0.45 });
        else {
          foe.strafeFail = true;
          if (body.goal) body.setGoal(null);
        }
      }
      this.look(foe, t.x, t.z);
    } else {
      body.setGoal(null);
      this.face(foe, t.x, t.z);
    }
    if (it.strike) {
      foe.sinceStrike = 0;
      foe.struckHeavy = false;
      ctx.audio.play('slash', 0.4, foe.kind === 'wolf' ? 1.3 : 0.75);
      if (s.dist <= st.reach + 0.5 && Math.abs(s.dy) < 2.2) this.land(foe, target, f, st.damage, st.knock);
    }
    if (it.heavy) {
      // The heavy comes down where the target stood: no shield stops it, a step back does.
      foe.sinceStrike = 0;
      foe.struckHeavy = true;
      ctx.audio.play('slash', 0.6, 0.55);
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      const at = this.v1.set(bp.x - fx * 1.3, bp.y + 0.15, bp.z - fz * 1.3);
      ctx.voxel.fx.burst({ position: at, color: 0xcdbf9a, count: 8, speed: 3.5, life: 0.45, size: 0.35, gravity: 0.3, glow: false });
      ctx.voxel.fx.shockwave(at, TELL_HEAVY, 1.6, 0.18);
      if (s.dist <= st.reach + 0.9 && Math.abs(s.dy) < 2.2) this.land(foe, target, f, st.heavy ?? st.damage, CRAFT.heavyKnock, true);
    }
    if (it.shot) this.loose(foe, target, t, it.shotIndex, f);
    if (it.rune) this.mark(foe, t);
    if (it.blink) this.blink(foe, t);
  }

  /** Keep the eyes (and the block) on a point while the feet go elsewhere. */
  private look(foe: RoadFoe, x: number, z: number): void {
    foe.facing = true;
    foe.faceX = x;
    foe.faceZ = z;
    this.face(foe, x, z);
  }

  /** A Ground Rune is marked under the target: a crimson circle that burns down its fuse. */
  private mark(foe: RoadFoe, t: Vector3): void {
    const ctx = this.ctx;
    foe.sinceStrike = 0;
    if (this.runes.length >= RUNE.max) return;
    // At the target's feet, or beside a rune that burns there already; on whatever ground is there.
    const bp = foe.body.position;
    const at = runeSpot(this.runes, t.x, t.z, bp.x, bp.z, this.spot);
    const cell = this.ground(at.x, t.y, at.z);
    const r = placeRune(this.runes, at.x, cell ? cell.y : t.y, at.z, this.time);
    if (!r) return;
    r.art = foe.stats.heavyArt ?? foe.stats.art;
    this.marks.add({ x: r.x, y: r.y, z: r.z, radius: r.r, seconds: r.fuse, color: TELL_HEAVY, mode: 'fuse', glyph: true });
    // The rune is its own tell on the ground, and belongs to no body once it is marked.
    telegraph(ctx, this.v1.set(r.x, r.y + 0.15, r.z), 'heavy', { radius: r.r, duration: r.fuse, intent: r.art });
  }

  /** Runes whose fuse has burned go off: whoever still stands in the circle is thrown up. Nothing is carved. */
  private burn(): void {
    const ctx = this.ctx, state = ctx.player.state, p = state.position;
    const due = dueRunes(this.runes, this.time, this.blown);
    for (let i = 0; i < due.length; i++) {
      const r = due[i];
      const at = this.v1.set(r.x, r.y + 0.3, r.z);
      ctx.voxel.fx.flash(at, TELL_HEAVY, r.r * 1.3, 0.2);
      ctx.voxel.fx.shockwave(at, TELL_HEAVY, r.r, 0.3);
      ctx.voxel.fx.burst({ position: at, color: TELL_HEAVY, count: 22, speed: 8, life: 0.55, size: 0.2, gravity: 0.9 });
      ctx.audio.play('explosion', 0.45, 1.5);
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < 14) ctx.player.addShake(0.3 * (1 - d / 14));
      if (state.hp > 0 && inRune(r, p.x, p.y, p.z)) {
        ctx.combat.strikePlayer(RUNE.damage, this.v2.set(r.x, r.y, r.z), { unblockable: true, knock: 2, lift: RUNE.lift, weight: 'heavy', intent: r.art });
      }
    }
  }

  /** The caster steps out of reach: a short blink back along the first free line. */
  private blink(foe: RoadFoe, t: Vector3): void {
    const ctx = this.ctx, body = foe.body, bp = body.position;
    const spots = blinkSpots(bp.x, bp.z, t.x, t.z, foe.id % 2 === 0 ? 1 : -1, this.spots);
    for (let i = 0; i < spots.length; i++) {
      const c = this.ground(spots[i].x, bp.y, spots[i].z);
      if (!c || Math.abs(c.y - bp.y) > 2.5) continue;
      if (Math.hypot(c.x + 0.5 - bp.x, c.z + 0.5 - bp.z) < BLINK.back * 0.6) continue;
      if (!ctx.world.lineOfSight(bp.x, bp.y + 1.2, bp.z, c.x + 0.5, c.y + 1.2, c.z + 0.5)) continue;
      const color = foe.kind === 'elder' ? ELDER_ORB : CULT_ORB;
      ctx.voxel.fx.flash(this.v1.set(bp.x, bp.y + 1, bp.z), color, 1.6, 0.15);
      ctx.voxel.fx.burst({ position: this.v1, color, count: 12, speed: 3, life: 0.45, size: 0.16, gravity: 0 });
      body.setGoal(null);
      body.hopTo(c, BLINK.seconds);
      ctx.voxel.fx.shockwave(this.v1.set(c.x + 0.5, c.y + 0.2, c.z + 0.5), color, 1.6, 0.25);
      ctx.audio.play('dash', 0.4, 1.6);
      return;
    }
    foe.brain.blinkFailed();
  }

  /** The boar: paw, then a straight run that stops at the first thing it hits. No voxel is carved. */
  private charge(foe: RoadFoe, it: FoeIntent, target: FoeTarget, t: Vector3, f: Fight | null, dist: number, dt: number): void {
    const ctx = this.ctx, st = foe.stats, body = foe.body, bp = body.position;
    if (it.launch) {
      foe.charging = true;
      foe.stall = 0;
      const dx = t.x - bp.x, dz = t.z - bp.z, d = Math.hypot(dx, dz) || 1;
      foe.chargeX = dx / d;
      foe.chargeZ = dz / d;
      body.setGoal(null);
      ctx.audio.play('dash', 0.7, 0.6);
    }
    if (it.move === 'charge' && foe.charging) {
      body.yaw = Math.atan2(-foe.chargeX, -foe.chargeZ);
      body.impulse(foe.chargeX * st.chargeSpeed - body.velocity.x, 0, foe.chargeZ * st.chargeSpeed - body.velocity.z);
      if (((foe.age * 20) | 0) % 2 === 0) {
        ctx.voxel.fx.burst({ position: this.v1.set(bp.x - foe.chargeX, bp.y + 0.2, bp.z - foe.chargeZ), color: 0xb8b0a4, count: 2, speed: 2.5, life: 0.5, size: 0.34, gravity: 0.25, glow: false });
      }
      foe.stall = body.walkSpeed < 3 && foe.brain.state === 'charge' ? foe.stall + dt : 0;
      let impact = foe.stall > 0.35;
      if (dist <= st.reach && Math.abs(t.y - bp.y) < 3) {
        this.land(foe, target, f, st.damage, st.knock);
        foe.sinceStrike = 0;
        impact = true;
      }
      if (impact) {
        foe.brain.endCharge();
        foe.charging = false;
        body.impulse(-body.velocity.x, 0, -body.velocity.z);
        ctx.voxel.fx.shockwave(this.v1.set(bp.x, bp.y + 0.3, bp.z), 0xd8d0c8, 2.6, 0.3);
      }
      return;
    }
    if (foe.charging) {
      foe.charging = false;
      body.impulse(-body.velocity.x, 0, -body.velocity.z);
    }
    if (it.move === 'approach') {
      const dx = t.x - bp.x, dz = t.z - bp.z, d = Math.hypot(dx, dz) || 1;
      this.goTo(foe, t.x - (dx / d) * (st.chargeFrom - 3), t.y, t.z - (dz / d) * (st.chargeFrom - 3), 2);
    } else if (it.move === 'retreat') {
      // Back the way it came, for a run-up.
      const hx = foe.home.x + 0.5 - t.x, hz = foe.home.z + 0.5 - t.z, hd = Math.hypot(hx, hz);
      let dx = bp.x - t.x, dz = bp.z - t.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.5 && hd > 1) {
        dx = hx / hd;
        dz = hz / hd;
      } else {
        dx /= d || 1;
        dz /= d || 1;
      }
      this.goTo(foe, t.x + dx * (st.chargeMin + 3), bp.y, t.z + dz * (st.chargeMin + 3), 1.2);
    } else {
      body.setGoal(null);
      this.face(foe, t.x, t.z);
    }
  }

  /** A blow lands on whatever the foe was after. */
  private land(foe: RoadFoe, target: FoeTarget, f: Fight | null, damage: number, knock: number, heavy = false): void {
    const ctx = this.ctx, from = foe.actor.position, body = foe.body;
    if (target === 'player') {
      const st = foe.stats, intent = heavy ? st.heavyArt ?? st.art : st.art;
      const r = ctx.combat.strikePlayer(damage, from, heavy ? { unblockable: true, knock, weight: 'heavy', intent } : { knock, weight: 'medium', intent });
      if (r === 'parry') {
        // A Perfect Parry: staggered, and (a humanoid) loaded with Strain that may break its guard.
        const p = ctx.player.state.position;
        const dx = body.position.x - p.x, dz = body.position.z - p.z, d = Math.hypot(dx, dz) || 1;
        const broke = foe.stance?.parried() === 'guardBreak';
        foe.brain.stagger(Math.max(IMPACT.parryStagger, foe.stance?.staggered ?? 0));
        foe.actor.art.abort();
        foe.charging = false;
        body.impulse((dx / d) * 7, 3, (dz / d) * 7);
        showParried(ctx, foe.actor.position, broke, foe.stats.label);
      }
      return;
    }
    if (!f) return;
    const view = f.view;
    const hit = target === 'escort' ? view.escort : target === 'driver' ? view.driver : target === 'animal' ? view.animal : view.cart ?? view.animal;
    if (!hit || !hit.alive) return;
    hit.takeDamage(damage, { source: 'monster', from });
    if (target === 'escort' && f.guard) f.guard.stagger = 0.5;
    ctx.voxel.fx.burst({ position: this.v1.copy(hit.position), color: 0xfff0c0, count: 5, speed: 4, life: 0.25, size: 0.14, gravity: 0.6 });
  }

  /** An orb leaves the staff: straight, slow enough to read, and a GOLD parry sends it back. */
  private loose(foe: RoadFoe, target: FoeTarget, t: Vector3, index: number, f: Fight | null): void {
    const ctx = this.ctx, st = foe.stats, bp = foe.body.position;
    foe.sinceStrike = 0;
    const from = this.v1;
    if (foe.glow) foe.glow.getWorldPosition(from);
    else from.set(bp.x, bp.y + 1.7, bp.z);
    const aim = this.v2.set(t.x, t.y + (target === 'player' ? 1 : target === 'cart' ? 1 : 0.9), t.z);
    if (target === 'player') aim.addScaledVector(ctx.player.state.velocity, Math.min(0.9, from.distanceTo(aim) / st.orbSpeed) * 0.5);
    // A volley fans a little, so a sidestep does not clear all three.
    const fan = st.volley > 1 ? (index - (st.volley - 1) / 2) * 0.07 : 0;
    const v = this.v3.subVectors(aim, from);
    const len = v.length() || 1;
    v.multiplyScalar(st.orbSpeed / len);
    if (fan !== 0) {
      const c = Math.cos(fan), s = Math.sin(fan), vx = v.x, vz = v.z;
      v.x = vx * c - vz * s;
      v.z = vx * s + vz * c;
    }
    const elder = foe.kind === 'elder';
    ctx.combat.spawnProjectile({
      kind: 'orb', team: 'enemy', source: foe.actor, position: from, velocity: v, radius: elder ? 0.42 : 0.3, damage: st.damage,
      craterRadius: 0, color: elder ? ELDER_ORB : CULT_ORB, life: 4, reflectDamage: st.reflectDamage,
    });
    ctx.audio.play('fireball', elder ? 0.45 : 0.3, elder ? 1.2 : 1.7);
    void f;
  }

  private face(foe: RoadFoe, x: number, z: number): void {
    const dx = x - foe.body.position.x, dz = z - foe.body.position.z;
    if (dx * dx + dz * dz > 1e-4) foe.body.yaw = Math.atan2(-dx, -dz);
  }

  /** Walk toward a point, re-pathing a few times a second. */
  private goTo(foe: RoadFoe, x: number, y: number, z: number, arrive: number): void {
    if (foe.repath > 0) return;
    foe.repath = 0.45;
    const c = this.ground(x, y, z);
    if (c) foe.body.setGoal(c, { arriveRadius: arrive });
  }

  /** Move the body, stand the figure on it, pose it. */
  private place(foe: RoadFoe, dt: number): void {
    const body = foe.body, actor = foe.actor, st = foe.stats;
    if (dt > 0) {
      body.update(dt);
      // Who can be juggled: the rank and file. A boar takes no knock and an elder is no one's toy.
      if (JUGGLED[foe.kind]) actor.airborne = body.inAir;
      if (foe.drain <= 0) {
        foe.drain = 0.5;
        body.drainEvents();
      }
      if (body.position.y < 1.2) {
        // Through the bottom of the world: it is out of this.
        foe.gone = true;
        foe.quit = true;
        return;
      }
      if (foe.facing && !body.hopping) this.face(foe, foe.faceX, foe.faceZ);
    }
    if (foe.castMark && foe.heavyTell && foe.stats.brain !== 'caster') this.marks.place(foe.castMark, body.position.x, body.position.y, body.position.z);
    if (foe.telegraph <= 0 && foe.castMark) {
      // The cast is over, or was broken: its circle goes with it.
      this.marks.cancel(foe.castMark);
      foe.castMark = 0;
    }
    const rp = body.renderPosition;
    const speed = body.walkSpeed;
    const tg = foe.telegraph, since = foe.sinceStrike;
    // The tell is in the whole body: a beast sinks back on its haunches, then lunges.
    let pitch = 0;
    if (st.brain !== 'caster' && foe.kind !== 'bandit') pitch = tg > 0 ? 0.22 * tg : since < 0.2 ? -0.3 * (1 - since / 0.2) : 0;
    // The heavy: a swordsman leans back under the raised blade, then throws himself into it.
    else if (foe.kind === 'bandit') pitch = foe.heavyTell ? 0.16 * tg : foe.struckHeavy && since < 0.28 ? -0.34 * (1 - since / 0.28) : 0;
    actor.place(rp.x, rp.y, rp.z, body.yaw, pitch);
    const pose = foe.pose;
    foe.gait += speed * dt;
    pose.clip = speed > 0.3 ? 'walk' : 'idle';
    pose.speed = speed;
    pose.distance = foe.gait;
    actor.pose(this.time, pose);
    const arm = foe.armR;
    if (arm) {
      if (foe.grab > 0) arm.rotation.x += 1.1 * Math.min(1, foe.grab / GRAB.seconds);
      else if (foe.blockUp) {
        // The block: the blade held up across the body.
        arm.rotation.x += 1.35;
        arm.rotation.z += 0.7;
      } else if (tg > 0) arm.rotation.x += (st.brain === 'caster' ? 1.5 : foe.heavyTell ? 3.0 : 2.3) * tg;
      else if (since < 0.22) arm.rotation.x += -0.9 * (1 - since / 0.22);
    }
    if (foe.neck && tg > 0) foe.neck.rotation.x += 0.35 * tg;
    if (foe.kind === 'boar' && tg > 0) actor.root.rotation.z = Math.sin(this.time * 38) * 0.05 * tg;
    actor.update(dt);
    const glow = foe.glow;
    if (glow) {
      glow.visible = tg > 0;
      if (tg > 0) {
        const big = foe.kind === 'elder' ? 2.6 : 1.3;
        glow.position.set(0.42, st.plateY - 0.1, -0.35);
        glow.scale.setScalar(0.3 + big * tg + Math.sin(this.time * 30) * 0.08);
      }
    }
    const d = this.ctx.camera.position.distanceTo(actor.position);
    foe.plate.set(actor.hp / actor.maxHp, foe.stance ? foe.stance.strain / foe.stance.maxStrain : -1);
    foe.plate.view(d);
    // An unhurt fighter at ease in a far camp needs no label; one on the road always wears it.
    if (!foe.fight && actor.hp >= actor.maxHp && d > 26) foe.plate.sprite.visible = false;
  }

  /** Foes on the ground shoulder each other apart. */
  private separate(): void {
    const foes = this.foes;
    for (let i = 0; i < foes.length; i++) {
      const a = foes[i];
      if (a.gone || a.charging || !a.body.onGround) continue;
      for (let j = i + 1; j < foes.length; j++) {
        const b = foes[j];
        if (b.gone || b.charging || !b.body.onGround) continue;
        const dx = b.body.position.x - a.body.position.x, dz = b.body.position.z - a.body.position.z;
        if (Math.abs(b.body.position.y - a.body.position.y) > 1.2) continue;
        const want = (a.stats.hitRadius + b.stats.hitRadius) * 0.95;
        const d2 = dx * dx + dz * dz;
        if (d2 >= want * want) continue;
        const d = Math.sqrt(d2);
        const nx = d > 1e-3 ? dx / d : Math.cos(a.id * 2.4), nz = d > 1e-3 ? dz / d : Math.sin(a.id * 2.4);
        const push = Math.min(1.2, (want - d) * 3);
        a.body.impulse(-nx * push, 0, -nz * push);
        b.body.impulse(nx * push, 0, nz * push);
      }
    }
  }

  // ------------------------------------------------------------------ the player's own hand on a cart

  private struck(view: CaravanView, part: CaravanPart, info?: DamageInfo): void {
    const by = strikeBy(info?.source), world = this.realm.world;
    if (by === null) return;
    const f = this.fightOn(view);
    if (by === 'foe') {
      // A beast or a bandit got a blow in on the cart or its animal: the oxen baulk (now and then, not per bite).
      if (part !== 'cart' && part !== 'animal') return;
      if (f && this.time - f.struckAt >= ROAD_FOES.struckEvery) {
        f.struckAt = this.time;
        world.report({ type: 'caravanStruck', id: view.id, by: 'foe' });
      }
      return;
    }
    // In the press of a fight around the cart a stray blow of the player's is not a robbery.
    if (f) return;
    const c = this.caravan(view.id);
    if (!c || c.phase === 'idle') return;
    this.heldUp.set(view.id, this.time + ROAD_FOES.heldUp);
    const day = dayOf(world.state.minute);
    if (this.struckDay.get(view.id) !== day) {
      this.struckDay.set(view.id, day);
      world.report({ type: 'caravanStruck', id: view.id, by: 'player' });
    }
    view.driver.avatar.emote('hurt', 2.5);
  }

  /**
   * The prompts over a cart the player has held up: a lot off the bed, the purse off the driver.
   * Call before `CaravanViews.interact`: a robbery outranks a word with the driver.
   */
  interact(): void {
    const hud = this.hud, p = this.ctx.player.state.position;
    let best: CaravanView | null = null, what: 'bed' | 'purse' | '' = '', bestD = Infinity;
    if (this.heldUp.size > 0) {
      const views = this.caravans.views;
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        const until = this.heldUp.get(v.id);
        if (until === undefined) continue;
        if (until < this.time) {
          this.heldUp.delete(v.id);
          continue;
        }
        if (this.fightOn(v) || Math.abs(v.y - p.y) > 2.5) continue;
        const c = this.caravan(v.id);
        if (!c) continue;
        if (v.cart && pickLot(c.cargo, this.realm.world.state.trade.lot, TRADE_GOODS, this.lot)) {
          // Anywhere along the bed, from the axle back to the tailgate: the cart does not stop for a robber.
          const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
          const back = Math.min(BED_LENGTH, Math.max(0, (v.x - p.x) * fx + (v.z - p.z) * fz));
          const d = Math.hypot(v.x - fx * back - p.x, v.z - fz * back - p.z);
          if (d < BED_REACH && d < bestD) {
            bestD = d;
            best = v;
            what = 'bed';
          }
        }
        if (c.phase !== 'idle' && c.boxTrip !== c.tripStart && c.purse > 0) {
          const q = v.driver.pose;
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d < PURSE_REACH && d < bestD - 0.4) {
            bestD = d;
            best = v;
            what = 'purse';
          }
        }
      }
    }
    if (!best) {
      this.unprompt();
      return;
    }
    const c = this.caravan(best.id)!;
    let good: Good | '' = '';
    if (what === 'bed' && pickLot(c.cargo, this.realm.world.state.trade.lot, TRADE_GOODS, this.lot)) good = this.lot.good;
    // The prompt object is rebuilt only when what is in reach changes.
    if (best !== this.promptOf || what !== this.promptWhat || good !== this.promptGood) {
      this.unprompt();
      this.promptOf = best;
      this.promptWhat = what;
      this.promptGood = good;
      this.prompt = what === 'bed'
        ? { key: 'E', text: 'Take a lot from the bed', detail: `${this.lot.qty} ${good} · ${c.name}` }
        : { key: 'E', text: 'Take from the purse', detail: c.name };
    }
    if (!this.prompt) return;
    if (hud.prompt && hud.prompt !== this.prompt && !this.caravans.ownsPrompt(hud.prompt)) return;
    if (hud.board.open || this.society.mouse) return;
    hud.prompt = this.prompt;
    if (!this.ctx.input.pressed('KeyE')) return;
    const world = this.realm.world;
    this.heldUp.set(best.id, this.time + ROAD_FOES.heldUp);
    if (what === 'bed' && good !== '') {
      const before = c.cargo[good];
      world.report({ type: 'cargoGrabbed', caravan: c.id, good, qty: this.lot.qty, by: 'player' });
      if (before - c.cargo[good] > 0) {
        this.stats.playerLots++;
        this.lift(best, good);
        this.ctx.audio.play('slot', 0.6, 0.9);
      }
    } else if (what === 'purse') {
      world.report({ type: 'purseGrabbed', caravan: c.id, by: 'player' });
      this.stats.playerPurses++;
      best.driver.avatar.emote('hurt', 3);
      this.ctx.audio.play('slot', 0.6, 1.4);
    }
    this.promptGood = '';
    this.promptWhat = '';
  }

  private unprompt(): void {
    if (this.prompt && this.hud.prompt === this.prompt) this.hud.prompt = null;
    this.prompt = null;
    this.promptOf = null;
    this.promptWhat = '';
    this.promptGood = '';
  }

  /** A crate, sack or barrel leaves the bed for the player's hands. */
  private lift(view: CaravanView, good: Good): void {
    const geo = boneGeometry(CARGO_BONES[CARGO_OF[good as TradeGood] ?? 'crate']);
    if (!geo) return;
    const mesh = new Mesh(geo, this.material);
    const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw);
    const from = new Vector3(view.x - fx * 0.9, view.y + 1.15, view.z - fz * 0.9);
    mesh.position.copy(from);
    this.ctx.scene.add(mesh);
    this.flying.push({ mesh, t: 0, from });
  }

  private fly(dt: number): void {
    const p = this.ctx.player.state.position;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const l = this.flying[i];
      l.t += dt / 0.55;
      if (l.t >= 1) {
        l.mesh.removeFromParent();
        this.flying.splice(i, 1);
        continue;
      }
      const k = l.t, m = l.mesh.position;
      m.x = l.from.x + (p.x - l.from.x) * k;
      m.z = l.from.z + (p.z - l.from.z) * k;
      m.y = l.from.y + (p.y + 0.9 - l.from.y) * k + Math.sin(k * Math.PI) * 0.9;
      l.mesh.rotation.y += dt * 5;
      l.mesh.scale.setScalar(1 - 0.35 * k);
    }
  }

  // ------------------------------------------------------------------ the alarm

  private alarm(dt: number): void {
    const p = this.ctx.player.state.position, compass = this.hud.compass;
    // The nearest live ambush is the one the HUD hears about; of two as near, the later.
    let best: Fight | null = null, bestD = Infinity;
    for (let i = 0; i < this.fights.length; i++) {
      const f = this.fights[i];
      if (f.ended) continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < bestD || (d === bestD && best && f.since > best.since)) {
        bestD = d;
        best = f;
      }
    }
    this.loudest = best;
    const at = compass.indexOf(this.marker);
    if (!best) {
      if (at >= 0) compass.splice(at, 1);
    } else {
      const a = this.ambushAlert, m = this.marker;
      a.label = m.label = best.label;
      a.x = m.x = best.x;
      a.y = best.y;
      a.z = m.z = best.z;
      if (at < 0) compass.push(m);
    }
    if (this.bell.update(dt, best ? best.id : null)) this.ctx.audio.play('alarmBell', bellVolume(bestD));
  }

  private silence(): void {
    this.loudest = null;
    this.bell.update(0, null);
    const at = this.hud.compass.indexOf(this.marker);
    if (at >= 0) this.hud.compass.splice(at, 1);
  }

  /**
   * The one alarm the HUD shows: `raid` is the town alarm that would otherwise be shown (`here` =
   * it is on the town the player stands in), weighed against the nearest live ambush.
   */
  alert(raid: VillageAlert | null, here: boolean): VillageAlert | null {
    const f = this.loudest;
    if (!f) return raid;
    if (!raid) return this.ambushAlert;
    const p = this.ctx.player.state.position, both = this.both, r = this.choices[0], a = this.choices[1];
    r.here = here;
    r.distance = Math.hypot(raid.x - p.x, raid.z - p.z);
    r.since = 0;
    a.distance = Math.hypot(f.x - p.x, f.z - p.z);
    a.since = 1;
    both.length = 0;
    both.push(r, a);
    return pickAlert(both) === 0 ? raid : this.ambushAlert;
  }

  /** Meshes, triangles and bodies this layer adds to the scene right now (the perf readout). */
  measure(): { foes: number; fights: number; garrisons: number; meshes: number; triangles: number } {
    let meshes = 0, triangles = 0;
    const count = (o: Object3D): void => {
      const g = (o as Mesh).isMesh ? (o as Mesh).geometry : null;
      if (!g) return;
      meshes++;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    };
    for (const foe of this.foes) foe.actor.root.traverseVisible(count);
    return { foes: this.foes.length, fights: this.fights.length, garrisons: this.garrisons.length, meshes, triangles };
  }
}
