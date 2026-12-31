/**
 * wardrobeParts — a villager's limb geometries with their wardrobe merged in.
 *
 * Worn pieces are baked into the limb they ride on (head, torso, hips, arms, the tool in the
 * hand): clothes cost triangles, never draw calls, and they follow every clip because they ARE
 * the limb. The price is that the pack's cloth sway is left out.
 *
 * The seven limbs are then stitched into one `body` geometry in which every vertex names the
 * hinge it hangs on (`skinIndex`, one bone, full weight), so a whole villager is ONE draw call
 * per pass and still moves limb by limb (`VillagerAvatar` feeds the hinge matrices).
 *
 * Geometries are cached per (role, skin, hair, outfit) and live for the lifetime of the app.
 */
import { BufferAttribute, BufferGeometry, Euler, Matrix4, Vector3 } from 'three';
import type { Role } from '../sim/types';
import { cachedMesh } from '../voxel/entities/mesher';
import { CELL, type WearablePiece, type WearableSlot } from '../voxel/entities/schema';
import {
  HAT_TOP, armGeometry, bareArmGeometry, headGeometry, hipsGeometry, legGeometry, torsoGeometry, underHipsGeometry,
  type ToolSpec,
} from './avatarParts';
import { AVATAR_SOCKETS, garmentsOf, outfitKey, type AvatarPart, type Outfit } from './wardrobe';

/** The limbs of the merged body, in bone order: `skinIndex` is an index into this list. */
export const BODY_LIMBS = ['legL', 'legR', 'hips', 'torso', 'armL', 'armR', 'head'] as const;

/** Everything `VillagerAvatar` needs to build a dressed figure. */
export interface DressedParts {
  /** All of `BODY_LIMBS` in one geometry, each limb still in its own hinge's space. */
  body: BufferGeometry;
  head: BufferGeometry;
  torso: BufferGeometry;
  hips: BufferGeometry;
  armL: BufferGeometry;
  armR: BufferGeometry;
  legL: BufferGeometry;
  legR: BufferGeometry;
  /** Hand gear, replacing the role's tool; null = keep the role's tool. */
  tool: ToolSpec | null;
  /** Top of the head or headgear above the neck pivot (name plate placement). */
  hatTop: number;
}

const v = new Vector3();
const euler = new Euler();
const local = new Matrix4();

/** Collects limb boxes and worn pieces into one indexed geometry in the limb's pivot space. */
class Merge {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  /** Self-lit strength and lattice cell per vertex: what the entity material reads (aEmissive, aCell). */
  private readonly emi: number[] = [];
  private readonly cell: number[] = [];
  private readonly idx: number[] = [];
  /** Set while this is nothing but one of the avatar's own cached geometries, which is then used as is. */
  private plain: BufferGeometry | null = null;

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** One of the avatar's own box geometries (position / normal / colour, indexed). */
  base(geo: BufferGeometry): this {
    this.plain = this.empty ? geo : null;
    const start = this.pos.length / 3;
    const p = geo.getAttribute('position').array, n = geo.getAttribute('normal').array, c = geo.getAttribute('color').array;
    for (let i = 0; i < p.length; i++) {
      this.pos.push(p[i]);
      this.nor.push(n[i]);
      this.col.push(c[i]);
      this.cell.push(p[i] / CELL);
    }
    for (let i = 0; i < p.length / 3; i++) this.emi.push(0);
    for (const i of geo.getIndex()!.array) this.idx.push(start + i);
    return this;
  }

  /** A worn piece whose socket sits at `at` in this limb's space. Bones are laid out at rest. */
  piece(piece: WearablePiece, at: readonly [number, number, number]): this {
    this.plain = null;
    const placed = new Map<string, Matrix4>();
    const socket = new Matrix4().makeTranslation(at[0], at[1], at[2]);
    for (const bone of piece.bones) {
      const parent = bone.parent === undefined ? socket : placed.get(bone.parent);
      if (!parent) throw new Error(`bone '${bone.id}' comes before its parent '${bone.parent}'`);
      const [rx, ry, rz] = bone.rest ?? [0, 0, 0];
      local.makeRotationFromEuler(euler.set(rx, ry, rz)).setPosition(bone.at[0], bone.at[1], bone.at[2]);
      const m = parent.clone().multiply(local);
      placed.set(bone.id, m);
      const mesh = cachedMesh(bone);
      if (!mesh) continue;
      const start = this.pos.length / 3;
      for (let i = 0; i < mesh.positions.length; i += 3) {
        v.set(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]).applyMatrix4(m);
        this.pos.push(v.x, v.y, v.z);
        v.set(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]).transformDirection(m);
        this.nor.push(v.x, v.y, v.z);
        this.col.push(mesh.colors[i], mesh.colors[i + 1], mesh.colors[i + 2]);
        this.cell.push(mesh.cell[i], mesh.cell[i + 1], mesh.cell[i + 2]);
      }
      for (const e of mesh.emissive) this.emi.push(e);
      for (const i of mesh.indices) this.idx.push(start + i);
    }
    return this;
  }

  /** Largest coordinate along `axis` (0 = x, 1 = y, 2 = z) times `sign`. */
  reach(axis: number, sign: 1 | -1): number {
    let best = -Infinity;
    for (let i = axis; i < this.pos.length; i += 3) best = Math.max(best, this.pos[i] * sign);
    return best;
  }

  build(): BufferGeometry {
    if (this.plain) return this.plain;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(Float32Array.from(this.pos), 3));
    geo.setAttribute('normal', new BufferAttribute(Float32Array.from(this.nor), 3));
    geo.setAttribute('color', new BufferAttribute(Float32Array.from(this.col), 3));
    geo.setAttribute('aEmissive', new BufferAttribute(Float32Array.from(this.emi), 1));
    geo.setAttribute('aCell', new BufferAttribute(Float32Array.from(this.cell), 3));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * The limbs as one geometry. Each keeps its vertices as they are (in its hinge's space) and
 * gains the hinge's index, so drawing the result with the hinge matrices as bones gives exactly
 * the picture the separate limbs gave.
 */
function mergeLimbs(limbs: readonly BufferGeometry[]): BufferGeometry {
  let vertices = 0, indices = 0;
  for (const g of limbs) {
    vertices += g.getAttribute('position').count;
    indices += g.getIndex()!.count;
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3), col = new Float32Array(vertices * 3);
  const emi = new Float32Array(vertices), cell = new Float32Array(vertices * 3);
  const bone = new Uint8Array(vertices * 4), weight = new Uint8Array(vertices * 4);
  const idx = vertices <= 65536 ? new Uint16Array(indices) : new Uint32Array(indices);
  let v = 0, at = 0;
  limbs.forEach((g, limb) => {
    const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, c = g.getAttribute('color').array;
    const e = g.getAttribute('aEmissive')?.array, k = g.getAttribute('aCell')?.array;
    const count = p.length / 3;
    pos.set(p, v * 3);
    nor.set(n, v * 3);
    col.set(c, v * 3);
    if (e) emi.set(e, v);
    // A plain role limb carries no lattice of its own: the pack's cell size, as `Merge.base` gives it.
    if (k) cell.set(k, v * 3);
    else for (let i = 0; i < p.length; i++) cell[v * 3 + i] = p[i] / CELL;
    for (let i = 0; i < count; i++) {
      bone[(v + i) * 4] = limb;
      weight[(v + i) * 4] = 255;
    }
    const src = g.getIndex()!.array;
    for (let i = 0; i < src.length; i++) idx[at + i] = src[i] + v;
    at += src.length;
    v += count;
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nor, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('aEmissive', new BufferAttribute(emi, 1));
  geo.setAttribute('aCell', new BufferAttribute(cell, 3));
  geo.setAttribute('skinIndex', new BufferAttribute(bone, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(weight, 4, true));
  geo.setIndex(new BufferAttribute(idx, 1));
  return geo;
}

const cache = new Map<string, DressedParts>();

/**
 * The limbs of a `role` villager wearing `outfit`.
 *
 * What is worn decides what is left of the role's own costume: an outfit replaces the tunic, the
 * skirt and the sleeves (the trousers and boots stay), headgear replaces the role's hat, and hand
 * gear replaces the role's tool. A limb nothing is worn on is the plain cached role geometry.
 */
export function dressedParts(role: Role, skin: number, hair: number, outfit: Outfit): DressedParts {
  const key = `${role}:${skin}:${hair}:${outfitKey(outfit)}`;
  let parts = cache.get(key);
  if (parts) return parts;

  // One garment per slot; a later one replaces an earlier one, as putting it on would.
  const bySlot = new Map<WearableSlot, ReturnType<typeof garmentsOf>[number]>();
  for (const def of garmentsOf(outfit)) bySlot.set(def.slot, def);
  const clothed = bySlot.has('outfit');
  const bare = { hat: bySlot.has('head') || !!outfit.strip?.includes('hat'), beard: !!outfit.strip?.includes('beard') };

  const merges: Record<AvatarPart, Merge> = {
    head: new Merge().base(headGeometry(role, skin, hair, bare)),
    // The coat is a closed shell a hair larger than the tunic, so nothing is needed under it.
    torso: clothed ? new Merge() : new Merge().base(torsoGeometry(role)),
    hips: new Merge().base(clothed ? underHipsGeometry(role) : hipsGeometry(role)),
    armL: new Merge().base(clothed ? bareArmGeometry(role, skin) : armGeometry(role, skin)),
    armR: new Merge().base(clothed ? bareArmGeometry(role, skin) : armGeometry(role, skin)),
    legL: new Merge().base(legGeometry(role)),
    legR: new Merge().base(legGeometry(role)),
    tool: new Merge(),
  };
  for (const def of bySlot.values()) {
    for (const piece of def.pieces) {
      const socket = AVATAR_SOCKETS[piece.socket];
      if (!socket) throw new Error(`'${def.id}' needs a '${piece.socket}' socket, which a villager does not have`);
      merges[socket.part].piece(piece, socket.at);
    }
  }

  const hand = bySlot.get('hand');
  const limbs = {
    head: merges.head.build(),
    torso: merges.torso.build(),
    hips: merges.hips.build(),
    armL: merges.armL.build(),
    armR: merges.armR.build(),
    legL: merges.legL.build(),
    legR: merges.legR.build(),
  };
  parts = {
    body: mergeLimbs(BODY_LIMBS.map((name) => limbs[name])),
    ...limbs,
    // Held gear lies along -Z like the role tools, so the same aim angles apply.
    tool: hand && !merges.tool.empty
      ? { geometry: merges.tool.build(), glow: null, upright: hand.grip === 'upright', tip: merges.tool.reach(2, -1) }
      : null,
    hatTop: bare.hat ? Math.max(0.36, merges.head.reach(1, 1)) : HAT_TOP[role],
  };
  cache.set(key, parts);
  return parts;
}
