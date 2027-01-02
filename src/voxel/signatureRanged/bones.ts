/** Bone shorthand shared by the three weapons that have a string. */
import type { BoneDef, Tone, Vec3 } from '../entities/schema';
import { part } from '../gear/schema';
import { jointSign, stringAngle, stringLength, type BowGeometry, type LimbGeometry } from './flex';

/** The hinge chain of one limb, root first. `sculpts[i]` draws segment i; it runs outward from its joint. */
export function limbBones(g: BowGeometry, l: LimbGeometry, parent: string, sculpts: readonly BoneDef['sculpt'][], extra: Partial<BoneDef> = {}): BoneDef[] {
  const sign = jointSign(g.plane, l.side);
  return l.segments.map((seg, i) => {
    const out = l.side * (i === 0 ? l.root[1] : l.segments[i - 1].length), y = i === 0 ? l.root[0] : 0;
    const at: Vec3 = g.plane === 'z' ? [0, y, out] : [out, y, i === 0 ? g.level : 0];
    const turn = sign * seg.rest;
    return part(l.bones[i], i === 0 ? parent : l.bones[i - 1], sculpts[i], { at, rest: g.plane === 'z' ? [turn, 0, 0] : [0, 0, turn], odd: g.plane === 'z' ? 'x' : 'z', ...extra });
  });
}

/** The nock (a bare pivot the arrow and the drawing hand ride on) and the two halves of the string. */
export function stringBones(g: BowGeometry, parent: string, tone: Tone, thick: number): BoneDef[] {
  const at: Vec3 = g.plane === 'z' ? [0, g.braceY, g.nockW] : [g.nockW, g.braceY, g.level];
  return [
    { id: 'nock', parent, at },
    ...g.limbs.map((l): BoneDef => {
      const angle = stringAngle(g, l, 0, 0), length = stringLength(g, l), n = Math.max(1, Math.round(length * 16));
      return part(l.string, 'nock', (s) => { s.c(1, 0, n - 1, 0, 0, tone); }, { rest: g.plane === 'z' ? [angle, 0, 0] : [0, 0, angle], scale: [thick, (length * 16) / n, thick] });
    }),
  ];
}
