/** What the wyverns do: every clip as key stances along the way, with breath and wing beat laid over them. */
import { CELL } from '../entities/schema';
import { smooth, wave, type AddPose, type WyvernClip, type WyvernFrame } from './creature';
import { FOLDED, GLIDE, HOVER, PERCH, SPREAD, blend, channels, type Leg, type LegSize, type Stance, type Wing } from './stance';

export interface MotionSpec {
  legs: LegSize;
  /** Wing beats a second when hovering. */
  beat: number;
  perch?: Partial<Stance>;
  hover?: Partial<Stance>;
  /** Cells the soles ride above the ground at least, when the wings beat or the body lies low. */
  clearance: number;
}

const wing = (w: Wing, d: Partial<Record<'lift' | 'tilt' | 'arm' | 'fore' | 'finger' | 'fan' | 'cup', number>>): Wing => {
  const n = ['lift', 'tilt', 'arm', 'fore', 'finger', 'fan', 'cup'] as const;
  return w.map((v, i) => v + (d[n[i]] ?? 0)) as unknown as Wing;
};
const wings = (w: Wing): Pick<Stance, 'wingL' | 'wingR'> => ({ wingL: w, wingR: w });
const legs = (l: Leg): Pick<Stance, 'legL' | 'legR'> => ({ legL: l, legR: l });

/** Stances at their moments; eased between them. */
type Key = readonly [k: number, stance: Stance];
function along(keys: readonly Key[], k: number): Stance {
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1][0]) i++;
  const [a, from] = keys[i], [b, to] = keys[i + 1];
  return blend(from, to, smooth((k - a) / (b - a)));
}

export function wyvernMotion(spec: MotionSpec): (f: WyvernFrame, add: AddPose) => void {
  const perch: Stance = { ...PERCH, ...spec.perch }, hover: Stance = { ...HOVER, ...spec.hover }, low = spec.clearance;
  const rest = channels(GLIDE, spec.legs);

  const perched = (t: number): Stance => {
    const b = wave(t, 0.28);
    return {
      ...perch, chest: perch.chest + 0.025 * b, head: perch.head - 0.03 * b, look: perch.look + 0.13 * wave(t, 0.09), tip: 0.05 * wave(t, 0.07, 1),
      ...wings(wing(perch.wingR, { lift: 0.025 * b, finger: 0.02 * b })),
    };
  };
  /** A beat: the arm leads, forearm and fingers follow half a moment later, the body rides up on the stroke. `a` scales it. */
  const beating = (s: Stance, t: number, a = 1): Stance => {
    const f = spec.beat, up = wave(t, f), late = wave(t, f, -0.9), w = (q: Wing): Wing => wing(q, { lift: a * (0.1 + 0.62 * up), cup: a * 0.42 * late, arm: a * 0.1 * up, finger: a * 0.12 * late });
    return { ...s, air: s.air - a * 2.2 * up, pitch: s.pitch + a * 0.03 * up, wingL: w(s.wingL), wingR: w(s.wingR), neck: [s.neck[0] - 0.03 * a * up, s.neck[1], s.neck[2]], legL: s.legL.map((v, i) => v + a * 0.05 * late * (i + 1) * 0.5) as unknown as Leg, legR: s.legR.map((v, i) => v + a * 0.05 * up * (i + 1) * 0.5) as unknown as Leg };
  };
  const hovering = (t: number): Stance => beating(hover, t);

  const clips: Record<WyvernClip, (t: number, k: number) => Stance> = {
    perch: perched,
    hover: hovering,
    /** Climbs, folds, drops like a stone, and at the last moment throws its talons forward under flared wings. */
    dive_swoop(t, k) {
      const trail: Leg = [-0.7, -1.25, -1.2, -2.3];
      const climb: Stance = { ...hover, air: hover.air + 14, pitch: 0.72, ...wings(wing(SPREAD, { lift: 0.75, tilt: 0.3 })), neck: [0.1, -0.3, -0.5], head: -0.5 };
      const stoop: Stance = {
        ...GLIDE, air: low + 30, pitch: -0.72, chest: -0.06, neck: [0.08, 0.08, 0.1], head: 0.18, jaw: 0.12, tail: [0.62, 0, 0, 0], ...legs(trail),
        ...wings([0.3, -0.5, 1.2, 0.4, 1.4, 0.12, 0]),
      };
      const strike: Stance = {
        ...GLIDE, air: 5, pitch: 0.5, chest: 0.12, neck: [-0.06, -0.14, -0.16], head: -0.3, jaw: 0.55, tail: [-0.2, -0.1, 0, 0], ...legs([1.2, 0.2, 1.15, 0.75]),
        ...wings([0.66, 0.4, 0.1, -0.35, 0.1, 0.46, -0.12]),
      };
      const s = along([[0, hovering(t)], [0.22, climb], [0.48, stoop], [0.54, stoop], [0.68, strike], [0.78, strike], [1, hovering(t)]], k);
      return s;
    },
    /** Coils away from you, then the barb comes round the whole way. */
    tail_whip(t, k) {
      const open = wing(FOLDED, { lift: -0.62, arm: -0.35, finger: -0.45, fan: 0.16 });
      const coil: Stance = { ...perch, pitch: 0.36, yaw: -0.5, neck: [0.2, -0.1, -0.3], head: -0.35, look: -0.2, tail: [0.2, 0.02, -0.55, -0.34], ...wings(open), ...legs([0.95, -0.95, 0.6, 0]) };
      const lash: Stance = { ...perch, pitch: 0.2, yaw: 0.75, roll: 0.08, neck: [0.25, -0.05, -0.3], head: -0.3, look: -0.28, jaw: 0.4, tail: [0.1, -0.02, 0.75, 0.3], ...wings(wing(open, { lift: -0.3, fan: 0.1 })), ...legs([0.9, -0.9, 0.55, 0]) };
      const spent: Stance = { ...lash, yaw: 0.9, tail: [0.05, -0.04, 0.9, 0.4], jaw: 0.2 };
      return along([[0, perched(t)], [0.34, coil], [0.42, coil], [0.58, lash], [0.68, spent], [1, perched(t)]], k);
    },
    /** Rears up with both wings flung high, then beats them forward together. */
    wing_gust(t, k) {
      const rear: Stance = { ...hover, air: hover.air + 8, pitch: 0.95, neck: [0.1, -0.35, -0.6], head: -0.55, tail: [-0.75, 0.16, 0, 0], ...wings([1.05, 0.55, 0.3, -0.05, 0.35, 0.4, -0.25]) };
      const blow: Stance = { ...hover, air: hover.air + 1, pitch: 0.38, neck: [0.02, -0.05, -0.2], head: -0.3, jaw: 0.5, tail: [-0.1, 0.06, 0, 0], ...wings([-0.3, 0.95, -0.35, -0.75, -0.2, 0.46, 0.3]), ...legs([0.6, -0.3, 0.5, -0.3]) };
      return along([[0, hovering(t)], [0.34, rear], [0.4, rear], [0.53, blow], [0.66, blow], [1, hovering(t)]], k);
    },
    /** Breathes in with its neck drawn back, then sweeps the fire across the ground before it. */
    fire_breath(t, k) {
      const mantle = wing(SPREAD, { lift: 0.62, tilt: 0.25, arm: 0.42, fore: 0.3, finger: 0.45, fan: -0.1 });
      const draw: Stance = { ...perch, pitch: 0.82, chest: 0.24, neck: [0.5, 0.34, -0.72], head: -0.98, jaw: 0.1, tail: [-0.3, 0.1, 0.1, 0.08], ...wings(mantle) };
      const pour = (look: number): Stance => ({
        ...perch, pitch: 0.34, chest: 0.06, slide: -2, neck: [0.34, -0.02, -0.34], head: -0.52, look, jaw: 0.72, tail: [-0.08, 0.06, -look * 0.5, -look * 0.3],
        ...wings(wing(mantle, { lift: -0.16, tilt: -0.1 })), legL: [1.0, -0.62, 0.45, 0], legR: [0.62, -1.0, 0.45, 0],
      });
      const s = along([[0, perched(t)], [0.26, draw], [0.34, draw], [0.42, pour(-0.17)], [0.8, pour(0.17)], [1, perched(t)]], k);
      const shake = k > 0.4 && k < 0.82 ? 0.012 * wave(t, 9) : 0;
      return { ...s, head: s.head + shake };
    },
    /** Two strokes from the air, right foot, then left. */
    claw_rake(t, k) {
      const cocked: Leg = [1.35, -0.55, 1.1, 0.85], raked: Leg = [0.5, -0.05, 0.55, -0.15], tucked: Leg = [0.5, -1.1, 0.1, -0.5];
      const base: Stance = { ...hover, air: hover.air + 4, pitch: 0.82, neck: [0, -0.3, -0.5], head: -0.5, jaw: 0.35 };
      const s = along([
        [0, { ...hover }], [0.24, { ...base, legR: cocked, legL: tucked, yaw: -0.22, roll: 0.1 }], [0.38, { ...base, pitch: 0.58, slide: -5, legR: raked, legL: [1.1, -0.7, 0.9, 0.5], yaw: 0.24, roll: -0.08 }],
        [0.5, { ...base, legL: cocked, legR: tucked, yaw: 0.24, roll: -0.1 }], [0.64, { ...base, pitch: 0.58, slide: -5, legL: raked, legR: tucked, yaw: -0.24, roll: 0.08 }], [1, { ...hover }],
      ], k);
      return beating(s, t, 1);
    },
    /** Knocked out of its stride: down on its breast, one wing splayed, the soft places turned up; then it shakes itself and rises. */
    stagger(t, k) {
      const heave = wave(t, 0.7);
      const down: Stance = {
        ...perch, pitch: 0.12 + 0.02 * heave, roll: 0.3, chest: 0.05, neck: [0.5, 0.1, -0.35], head: -0.3, look: 0.16, tip: 0.5, jaw: 0.45 + 0.05 * heave, tail: [0.02, 0.03, -0.3, -0.16],
        legL: [1.25, -1.12, 0.62, 0], legR: [1.05, -1.02, 0.7, 0], air: 0,
        wingR: [0.16, 0.05, 0.62, 0.0, 0.75, 0.34, 0.1], wingL: wing(FOLDED, { lift: -0.52, arm: -0.1, finger: -0.3, fan: 0.1 }),
      };
      const reel: Stance = { ...down, pitch: 0.75, roll: -0.16, neck: [0.1, 0.25, 0.1], head: -0.1, tip: -0.3, jaw: 0.7, ...wings(wing(SPREAD, { lift: 0.5, finger: 0.3 })), ...legs([0.8, -0.75, 0.5, 0]) };
      const shake: Stance = { ...perch, pitch: 0.4, head: -0.5, tip: 0.25 * wave(t, 3), ...wings(wing(FOLDED, { lift: -0.3, finger: -0.2 })) };
      return along([[0, perched(t)], [0.09, reel], [0.22, down], [0.72, down], [0.88, shake], [1, perched(t)]], k);
    },
  };

  return ({ t, clip, k }, add) => {
    for (const [bone, v] of channels(clips[clip](t, k), spec.legs)) {
      const r = rest.get(bone)!;
      add(bone, v.map((q, i) => (q - r[i]) * (i < 3 ? 1 : CELL)));
    }
  };
}
