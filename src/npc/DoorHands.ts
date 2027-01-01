/**
 * DoorHands — who works the doors: the player's E, and every villager body that walks up to one.
 *
 * The doors themselves (angles, leaves, collision) live in the voxel system's `DoorField`. NPC
 * bodies and the pathfinder do not know doors exist, so nobody can be stuck on one: a body that
 * comes within reach simply holds the door open, and it shuts behind the last one through.
 */
import type { GameContext } from '../types';
import { DOOR } from '../voxel/doors/field';

interface Prompt {
  key: string;
  text: string;
  detail?: string;
}

export class DoorHands {
  private prompt: Prompt | null = null;
  /** The door that just rattled (kicked from inside) and how long the hint stays. */
  private hinted = -1;
  private hintTime = 0;

  constructor(
    private readonly ctx: GameContext,
    private readonly hud: { prompt: Prompt | null },
  ) {}

  /** A villager's body is here this frame: walking up to a door opens it, standing in one keeps it open. */
  hold(x: number, y: number, z: number, moving: boolean): void {
    this.ctx.voxel.doors.holdNear(x, y, z, moving ? DOOR.npcReach : DOOR.npcStand);
  }

  /**
   * The "[E] Open door" prompt and the key. Call after every other prompt source: a door only
   * speaks when nobody nearer to the player's business does. `blocked`: a panel or board is open.
   */
  interact(dt: number, blocked: boolean): void {
    const { ctx, hud } = this, doors = ctx.voxel.doors;
    if (this.prompt && hud.prompt === this.prompt) hud.prompt = null;
    this.prompt = null;
    this.hintTime = Math.max(0, this.hintTime - dt);
    if (blocked || hud.prompt || ctx.player.state.hp <= 0) return;
    const p = ctx.player.state.position;
    const d = doors.nearest(p.x, p.y, p.z);
    if (!d) return;
    if (d.rattle > 0) {
      this.hinted = d.id;
      this.hintTime = 3;
    }
    const verb = doors.verb(d.id);
    const hint = this.hinted === d.id && this.hintTime > 0 && verb === 'open';
    this.prompt = hud.prompt = {
      key: 'E',
      text: verb === 'open' ? 'Open door' : 'Close door',
      detail: hint ? 'It opens inwards: a kick from this side only rattles it' : d.seed.owner,
    };
    if (ctx.input.pressed('KeyE')) doors.interact(d.id);
  }
}
