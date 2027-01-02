/** three.js side: the gear pack's own rig, with a string that bends its limbs. */
import * as THREE from 'three';
import { GearRig, type GearOptions } from '../gear/rig';
import { REST_RIG, type RangedMove, type RigState, type RootState } from './anim';
import { getSignatureRanged } from './catalog';
import { bendFor, jointSign, limbAt, stringAngle } from './flex';
import { CRANK, MAGAZINE_TRAVEL } from './zhugeCrossbow';
import type { Element, ProjectileDef, SignatureRangedDef, SignatureRangedId } from './schema';

/**
 * A signature weapon in the hands. Each frame: `rig.apply(state)` with what the move says the string is
 * doing (nothing for the rest state), then `rig.update(time)`.
 */
export class RangedRig extends GearRig {
  private readonly state: RigState = { ...REST_RIG };
  private readonly byName: ReadonlyMap<string, THREE.Object3D>;
  private readonly knives: { node: THREE.Object3D; left: boolean; n: number }[] = [];

  constructor(readonly weapon: SignatureRangedDef, options: GearOptions = {}) {
    super(weapon, options);
    this.byName = new Map(this.nodes.map((n) => [n.name, n]));
    if (weapon.parts.length > 1) {
      const first = weapon.parts[0].bones.length;
      this.nodes.forEach((node, i) => { if (node.name.startsWith('knife')) this.knives.push({ node, left: i >= first, n: Number(node.name.slice(5)) }); });
    }
    this.update(0);
  }

  /** Take the weapon's channels from a move in progress. Null: at rest, loaded. */
  apply(state: Readonly<RigState> | null): this {
    Object.assign(this.state, state ?? REST_RIG);
    return this;
  }

  /** `rig.play(form.light[0], t)`: shorthand for `apply(move.rig(t))`. */
  play(move: RangedMove | null, t = 0): this {
    return this.apply(move ? move.rig(t) : null);
  }

  override update(time: number): void {
    super.update(time);
    // (The base class poses once from its own constructor, before there is anything to bend.)
    if (!this.byName) return;
    const { draw, crank, load, loadL } = this.state, bow = this.weapon.bow;
    if (bow) {
      const nock = this.byName.get('nock')!;
      nock.position.y = bow.braceY - draw;
      for (const l of bow.limbs) {
        const bend = bendFor(bow, l, draw), sign = jointSign(bow.plane, l.side), axis = bow.plane === 'z' ? 'x' : 'z';
        limbAt(l, bend).joints.forEach((turn, i) => { this.byName.get(l.bones[i])!.rotation[axis] = sign * turn; });
        this.byName.get(l.string)!.rotation[axis] = stringAngle(bow, l, draw, bend);
      }
      show(this.byName.get('arrow')!, load);
    }
    const lever = this.byName.get('crank');
    if (lever) {
      lever.rotation.x = crankAngle(crank);
      this.byName.get('magazine')!.position.y = MAGAZINE_TRAVEL * (0.5 - crank);
    }
    for (const k of this.knives) show(k.node, Math.min(1, Math.max(0, (k.left ? loadL : load) * this.knives.length / 2 - k.n)));
  }
}

/** Radians the crank stands back from upright. */
export const crankAngle = (crank: number): number => CRANK.forward + (CRANK.back - CRANK.forward) * crank;

function show(o: THREE.Object3D, k: number): void {
  o.visible = k > 0.02;
  o.scale.setScalar(Math.max(0.02, k));
}

/** `buildSignatureRanged('celestial_longbow', { element: 'flame' })`. */
export const buildSignatureRanged = (id: SignatureRangedId, { element, ...options }: GearOptions & { element?: Element } = {}): RangedRig => new RangedRig(getSignatureRanged(id, { element }), options);

/** One arrow, bolt or knife in flight: tail at the origin, pointing along -Z. */
export function buildProjectile(def: ProjectileDef, options?: GearOptions): THREE.Group {
  const rig = new GearRig(def, options), g = new THREE.Group();
  rig.right.rotation.x = -Math.PI / 2;
  g.name = `projectile:${def.id}`;
  g.add(rig.right);
  return g;
}

const HIPS = 0.95;
const OFFSET = new THREE.Vector3();

/**
 * Add a move's whole-body turn to an avatar root, AFTER the avatar has posed itself this frame (it
 * resets its root every update, so nothing accumulates). Turns go about the hips.
 */
export function applyRootMotion(root: THREE.Object3D, r: Readonly<RootState>): void {
  const yaw = root.rotation.y;
  root.rotation.set(r.flip * Math.PI * 2, yaw + r.spin * Math.PI * 2, 0, 'YXZ');
  OFFSET.set(0, HIPS + r.lifted, 0);
  root.position.add(OFFSET).sub(OFFSET.applyEuler(root.rotation));
  root.position.y += r.rise;
  root.updateMatrixWorld(true);
}
