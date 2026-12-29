/**
 * OrbTarget — passive moving target: a glowing spirit orb (layered emissive spheres +
 * orbiting rings) that bobs and circles its spot in the dojo. Never attacks; exists to be
 * slashed, rocketed and to show crisp damage numbers.
 */
import * as THREE from 'three';
import type { GameContext, MasterKind } from '../types';
import { MasterBase } from './MasterBase';
import type { ProjectileSystem } from './Projectiles';
import {
  QI_CYAN,
  QI_GOLD,
  additiveMaterial,
  glowMaterial,
  makeGlowSprite,
  mergeParts,
  tintedBox,
  vertexGlowMaterial,
} from './gfx';

const ORBIT_RADIUS = 5;
const ORBIT_SPEED = 0.55; // rad/s

export class OrbTarget extends MasterBase {
  readonly kind: MasterKind = 'orb';
  private angle = 0;
  private readonly rings: THREE.Mesh[] = [];
  private readonly shell: THREE.Mesh;
  /** Three orbiting beads, merged into one mesh that spins as a whole. */
  private readonly beads: THREE.Mesh;

  constructor(ctx: GameContext, projectiles: ProjectileSystem, spot: THREE.Vector3) {
    super(ctx, projectiles, 'Spirit Orb', 300, spot, QI_CYAN, '#6ff2e0');
    this.hitRadius = 1.15;
    this.centerHeight = 0;
    this.plateHeight = 1.75;

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), glowMaterial(0xa8fff0, 1.1));
    const mid = new THREE.Mesh(new THREE.SphereGeometry(0.72, 20, 14), additiveMaterial(QI_CYAN, 0.3, 1.0));
    this.shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.98, 1), additiveMaterial(QI_CYAN, 0.22, 1.0));
    (this.shell.material as THREE.MeshBasicMaterial).wireframe = true;
    this.body.add(core, mid, this.shell, makeGlowSprite(QI_CYAN, 4.4, 0.28));

    const ringSpecs: [number, number, number][] = [
      [1.2, 0.045, QI_GOLD],
      [1.42, 0.035, QI_CYAN],
      [1.62, 0.028, QI_GOLD],
    ];
    for (const [r, tube, col] of ringSpecs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 48), glowMaterial(col, 1.32));
      this.body.add(ring);
      this.rings.push(ring);
    }
    const beadParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const bead = tintedBox(i === 1 ? QI_CYAN : QI_GOLD, 0.16, 0.16, 0.16, 0, 0, 0, 1.48);
      bead.rotateY(a * 1.3);
      bead.translate(Math.cos(a) * 1.9, (i - 1) * 0.35, Math.sin(a) * 1.9);
      beadParts.push(bead);
    }
    this.beads = new THREE.Mesh(mergeParts(beadParts), vertexGlowMaterial());
    this.body.add(this.beads);
    this.update(0);
  }

  protected tick(dt: number): void {
    this.angle += ORBIT_SPEED * dt;
    const t = this.age;
    // Circle the spot at 2.5 - 4 units up, with a lazy bob.
    this.group.position.set(
      this.home.x + Math.cos(this.angle) * ORBIT_RADIUS,
      this.home.y + 3.25 + Math.sin(t * 1.3) * 0.75,
      this.home.z + Math.sin(this.angle) * ORBIT_RADIUS,
    );
    this.rings[0].rotation.set(t * 1.1, t * 0.7, 0);
    this.rings[1].rotation.set(Math.PI / 2 + t * 0.6, 0, t * 1.3);
    this.rings[2].rotation.set(t * -0.5, Math.PI / 3 + t * 0.9, t * 0.4);
    this.shell.rotation.set(t * 0.3, t * 0.45, 0);
    this.beads.rotation.set(Math.sin(t * 0.9) * 0.22, t * -2.2, Math.cos(t * 0.7) * 0.22);
  }

  protected resetBehaviour(): void {
    this.angle = 0;
  }
}
