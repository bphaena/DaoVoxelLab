/**
 * DoorRenderer — draws the doors nearest the view, each at the angle the `DoorField` says.
 *
 * A fixed pool: at most `max` doors have a figure at once (two leaf meshes each), and figures are
 * handed from doors that fell out of range to doors that came into it. The figures come from the
 * door art pack; with no pack, plain plank leaves stand in. Cost follows the view, not the world:
 * the field is asked only for the doors in the chunk columns around the camera.
 */
import * as THREE from 'three';
import type { DoorAt, DoorSize, DoorStyle } from './doorways';
import { DOOR, type DoorField, type DoorState } from './field';
import { DOOR_DIMS, doorCenter } from './model';

/** One double door as drawn (see `DoorFigure` in the pack seam). */
export interface DoorFigureLike {
  root: THREE.Group;
  place(at: DoorAt): void;
  setAngle(angle: number): void;
}
export type DoorFigureMaker = (style: DoorStyle, size: DoorSize) => DoorFigureLike;

export interface DoorRendererOptions {
  /** Doors drawn at once. */
  max?: number;
  /** Doors further than this from the view are not drawn. */
  distance?: number;
}

const PLAIN: Readonly<Record<DoorStyle, number>> = { village_timber_door: 0x8a5a33, lacquer_pavilion_door: 0x9c2b22, fortress_iron_gate: 0x4a4d55 };
const THICK = 0.2;

/** Two box leaves hinged on the wall's inner face: what a door looks like with no art pack. */
function plainFigure(style: DoorStyle, size: DoorSize): DoorFigureLike {
  const { width, height } = DOOR_DIMS[size], half = width / 2;
  const root = new THREE.Group(), material = new THREE.MeshLambertMaterial({ color: PLAIN[style] });
  const geometry = new THREE.BoxGeometry(half - 0.02, height - 0.04, THICK);
  const leaves = [1, -1].map((dir) => {
    const pivot = new THREE.Group();
    pivot.position.set(-dir * half, 0, -0.5);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.position.set((dir * half) / 2, height / 2, THICK / 2);
    leaf.castShadow = leaf.receiveShadow = true;
    pivot.add(leaf);
    root.add(pivot);
    return { pivot, dir };
  });
  const c = { x: 0, y: 0, z: 0 };
  return {
    root,
    place(at) {
      doorCenter(size, at, c);
      root.position.set(c.x, c.y, c.z);
      root.rotation.y = at.rot === 0 ? 0 : (-at.rot * Math.PI) / 2;
    },
    setAngle(angle) {
      for (const l of leaves) l.pivot.rotation.y = l.dir * angle;
    },
  };
}

interface Shown {
  figure: DoorFigureLike;
  key: string;
  angle: number;
}

export class DoorRenderer {
  readonly group = new THREE.Group();
  private readonly max: number;
  private readonly distance: number;
  private readonly make: DoorFigureMaker;
  private readonly shown = new Map<number, Shown>();
  private readonly spare = new Map<string, DoorFigureLike[]>();
  private readonly pick: DoorState[] = [];
  private readonly keep = new Set<number>();
  private timer = 0;
  private readonly at = new THREE.Vector3(Infinity, 0, 0);
  private clock = 0;

  constructor(
    private readonly field: DoorField,
    make: DoorFigureMaker | null,
    options: DoorRendererOptions = {},
  ) {
    this.group.name = 'doors';
    this.max = options.max ?? 24;
    this.distance = options.distance ?? 96;
    this.make = make ?? plainFigure;
  }

  /** Doors drawn right now. */
  get count(): number {
    return this.shown.size;
  }

  /** Choose again on the next update (a door broke or was mended, a town was reset). */
  invalidate(): void {
    this.timer = 0;
  }

  update(dt: number, view: THREE.Vector3): void {
    this.clock += dt;
    this.timer -= dt;
    if (this.timer <= 0 || (view.x - this.at.x) ** 2 + (view.z - this.at.z) ** 2 > 16) {
      this.timer = 0.5;
      this.at.copy(view);
      this.choose(view);
    }
    for (const [id, s] of this.shown) {
      const d = this.field.doors[id];
      // A rattle: a door kicked from inside shakes on its hinges and stays shut.
      const angle = d.rattle > 0 ? d.angle + DOOR.rattleAngle * Math.abs(Math.sin(this.clock * 46)) * (d.rattle / DOOR.rattleTime) : d.angle;
      if (angle !== s.angle) {
        s.angle = angle;
        s.figure.setAngle(angle);
      }
      s.figure.root.visible = !d.broken;
    }
  }

  private choose(view: THREE.Vector3): void {
    const pick = this.pick;
    pick.length = 0;
    for (const d of this.field.near(view.x, view.z, this.distance)) if (!d.broken) pick.push(d);
    if (pick.length > this.max) {
      pick.sort((a, b) => (a.center.x - view.x) ** 2 + (a.center.z - view.z) ** 2 - ((b.center.x - view.x) ** 2 + (b.center.z - view.z) ** 2));
      pick.length = this.max;
    }
    const keep = this.keep;
    keep.clear();
    for (const d of pick) keep.add(d.id);
    for (const [id, s] of this.shown) {
      if (keep.has(id)) continue;
      s.figure.root.visible = false;
      const list = this.spare.get(s.key);
      if (list) list.push(s.figure);
      else this.spare.set(s.key, [s.figure]);
      this.shown.delete(id);
    }
    for (const d of pick) {
      if (this.shown.has(d.id)) continue;
      const key = `${d.seed.style}:${d.seed.size}`;
      let figure = this.spare.get(key)?.pop();
      if (!figure) {
        figure = this.make(d.seed.style, d.seed.size);
        this.group.add(figure.root);
      }
      figure.place(d.seed.at);
      figure.setAngle(d.angle);
      figure.root.visible = true;
      this.shown.set(d.id, { figure, key, angle: d.angle });
    }
  }
}
