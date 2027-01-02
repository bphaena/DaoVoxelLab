/**
 * three.js side of the fixtures: the entity pack's `EntityRig`, posed by a fixture's state instead
 * of a walk cycle, and a table that seats four person rigs and plays their hands.
 */
import * as THREE from 'three';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, applyPose, type EntityOptions } from '../entities/rig';
import type { BoneDef } from '../entities/schema';
import { getFixture, type FixtureId, type FixtureStates } from './catalog';
import { ROUND_TILES, type MahjongPhase } from './mahjongLayout';
import { seatedOffsets, seatedPose, type SeatedPose, type SeatedState } from './mahjongPose';
import { mahjongTable, type MahjongState } from './mahjongTable';
import { poseFixture, type FixtureDef } from './schema';

export type FixtureOptions = Omit<EntityOptions, 'gear'>;

function placeBones(nodes: readonly THREE.Object3D[], bones: readonly BoneDef[], offsets: Float32Array): void {
  nodes.forEach((node, i) => {
    const { at, rest = [0, 0, 0] } = bones[i], o = i * POSE_STRIDE;
    node.rotation.set(rest[0] + offsets[o], rest[1] + offsets[o + 1], rest[2] + offsets[o + 2]);
    node.position.set(at[0] + offsets[o + 3], at[1] + offsets[o + 4], at[2] + offsets[o + 5]);
  });
}

export class FixtureRig<S> extends EntityRig {
  private readonly lamps: readonly { light: THREE.PointLight; full: number }[];

  constructor(readonly fixture: FixtureDef<S>, options: FixtureOptions = {}) {
    super(fixture, options);
    const lamps: { light: THREE.PointLight; full: number }[] = [];
    for (const socket of this.sockets.values()) for (const o of socket.children) if ((o as THREE.PointLight).isPointLight) lamps.push({ light: o as THREE.PointLight, full: (o as THREE.PointLight).intensity });
    this.lamps = lamps;
    this.show(0, fixture.looks[0]);
  }

  /** Show this state at time `t` (seconds). Absolute, not incremental; never moves `root`. */
  show(t: number, state: S): this {
    poseFixture(this.fixture, t, state, this.pose);
    placeBones(this.nodes, this.fixture.bones, this.pose);
    this.fixture.bones.forEach((b, i) => { this.nodes[i].visible = this.fixture.shows(b.id, state); });
    const level = this.fixture.light?.(t, state) ?? 1;
    for (const { light, full } of this.lamps) light.intensity = full * level;
    return this;
  }
}

export const buildFixture = <K extends FixtureId>(id: K, options?: FixtureOptions): FixtureRig<FixtureStates[K]> => new FixtureRig(getFixture(id), options);

/** Put a person rig into a seated pose. Its root belongs on a `seat` socket of the table. */
export function applySeatedPose(rider: EntityRig, t: number, pose: SeatedPose): void {
  // Poses whatever they wear as well (cloth sway), then the body is overridden.
  applyPose(rider, t, 'sit');
  placeBones(rider.nodes, rider.def.bones, seatedOffsets(rider.def.bones, pose, rider.pose));
  // Robe panels may belong to what is worn over the body.
  for (const item of rider.worn.values()) for (const n of item.nodes) if (n.name === 'skirtF' || n.name === 'skirtB') n.rotation.set(...pose.joints[n.name]);
}

/** The table with its four players. */
export class MahjongRig extends FixtureRig<MahjongState> {
  private readonly players: (EntityRig | null)[] = [null, null, null, null];

  constructor(options: FixtureOptions = {}) {
    super(mahjongTable, options);
  }

  /** Sit a person rig down (null empties the stool). The next `play` poses everybody. */
  seat(i: number, rider: EntityRig | null): this {
    this.players[i]?.root.removeFromParent();
    this.players[i] = rider;
    if (rider) this.sockets.get(`seat${i}`)!.add(rider.root);
    return this;
  }

  /** Pose players and tiles at time `t`. `seats[i]` is what player i is doing (see `roundAt`). */
  play(t: number, phase: MahjongPhase, seats: readonly (SeatedState | null | undefined)[]): this {
    const poses = this.players.map((rider, i) => {
      const state = seats[i];
      if (!rider || !state) return null;
      const pose = seatedPose(t, state, { discard: ROUND_TILES[phase][i].discards, meld: ROUND_TILES[phase][i].melds });
      applySeatedPose(rider, t, pose);
      return pose;
    });
    return this.show(t, { phase, players: poses });
  }
}
