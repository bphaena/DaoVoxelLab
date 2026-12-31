import { describe, expect, it } from 'vitest';
import { BELL, BellSchedule, bellVolume, raidOutcome, raidSettledLine, raidSettledToast } from '../src/npc/alarmMath';
import { alarmWord, pointerCaption, skipHint } from '../src/ui/alarmText';
import { MARKER_RANK, STRIP_HALF_ARC, arrangeMarkers, bearingTo, compassPoint, edgeSpot, headingOf, spotFloor, stripSpot, wrapAngle, type EdgeSpot, type MarkerLayout, type MarkerSlot, type StripSpot } from '../src/ui/compassMath';

const DEG = Math.PI / 180;
const spot = (): StripSpot => ({ x: 0, pinned: 0 });

describe('compass: headings and bearings', () => {
  it('reads north as -Z and east as +X, clockwise from north', () => {
    expect(headingOf(0, -1)).toBeCloseTo(0);
    expect(headingOf(1, 0)).toBeCloseTo(90 * DEG);
    expect(headingOf(0, 1)).toBeCloseTo(180 * DEG);
    expect(headingOf(-1, 0)).toBeCloseTo(-90 * DEG);
  });
  it('gives the bearing from one ground point to another', () => {
    expect(bearingTo(128, 136, 128, 100)).toBeCloseTo(0); // due north
    expect(bearingTo(128, 136, 170, 136)).toBeCloseTo(90 * DEG); // due east
    expect(bearingTo(128, 136, 118, 146)).toBeCloseTo(-135 * DEG); // south-west
  });
  it('wraps any angle into (-180, 180]', () => {
    expect(wrapAngle(190 * DEG)).toBeCloseTo(-170 * DEG);
    expect(wrapAngle(-190 * DEG)).toBeCloseTo(170 * DEG);
    expect(wrapAngle(540 * DEG)).toBeCloseTo(180 * DEG);
    expect(wrapAngle(-720 * DEG)).toBeCloseTo(0);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI);
  });
  it('names the eight points', () => {
    expect([0, 45, 90, 135, 180, -135, -90, -45].map((d) => compassPoint(d * DEG))).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
    expect(compassPoint(350 * DEG)).toBe('N');
    expect(compassPoint(-170 * DEG)).toBe('S');
  });
});

describe('compass: marker position on the strip', () => {
  it('centres a marker dead ahead and scales linearly across the arc', () => {
    expect(stripSpot(30 * DEG, 30 * DEG, 170, spot())).toEqual({ x: 0, pinned: 0 });
    const right = stripSpot(45 * DEG, 0, 170, spot());
    expect(right.x).toBeCloseTo(85);
    expect(right.pinned).toBe(0);
    expect(stripSpot(-45 * DEG, 0, 170, spot()).x).toBeCloseTo(-85);
  });
  it('wraps across south: 170 deg and -170 deg are 20 deg apart, not 340', () => {
    const s = stripSpot(-170 * DEG, 170 * DEG, 170, spot());
    expect(s.pinned).toBe(0);
    expect(s.x).toBeCloseTo((20 / 90) * 170);
    expect(stripSpot(170 * DEG, -170 * DEG, 170, spot()).x).toBeCloseTo(-(20 / 90) * 170);
  });
  it('pins a marker behind the view to the strip end on the shorter turn', () => {
    expect(stripSpot(135 * DEG, 0, 170, spot())).toEqual({ x: 170, pinned: 1 });
    expect(stripSpot(-135 * DEG, 0, 170, spot())).toEqual({ x: -170, pinned: -1 });
    // Facing east, a target to the north-west is a left turn.
    expect(stripSpot(-45 * DEG, 90 * DEG, 170, spot()).pinned).toBe(-1);
    // Dead astern is called a right turn, and never leaves the strip.
    expect(stripSpot(Math.PI, 0, 170, spot())).toEqual({ x: 170, pinned: 1 });
  });
  it('never places a marker outside the strip, whatever the angles', () => {
    for (let b = -720; b <= 720; b += 7) {
      for (let h = -360; h <= 360; h += 31) {
        const s = stripSpot(b * DEG, h * DEG, 170, spot());
        expect(Math.abs(s.x)).toBeLessThanOrEqual(170);
        const off = Math.abs(wrapAngle((b - h) * DEG));
        if (Math.abs(off - STRIP_HALF_ARC) > 1e-6) expect(s.pinned !== 0).toBe(off > STRIP_HALF_ARC);
      }
    }
  });
});

describe('alarm pointer: on the target when in view, on the screen edge when not', () => {
  const W = 1280, H = 720, TAN = Math.tan(39 * DEG), ASPECT = W / H;
  const INSETS = { left: 56, right: 56, top: 132, bottom: 132 };
  const place = (cx: number, cy: number, cz: number): EdgeSpot => edgeSpot(cx, cy, cz, TAN, ASPECT, W, H, INSETS, { onScreen: false, x: 0, y: 0, angle: 0 });

  it('sits on a target straight ahead', () => {
    const s = place(0, 0, -40);
    expect(s.onScreen).toBe(true);
    expect(s.x).toBeCloseTo(W / 2);
    expect(s.y).toBeCloseTo(H / 2);
  });
  it('follows a target that is in view (right of centre is right on screen, up is up)', () => {
    const s = place(10, 5, -40);
    expect(s.onScreen).toBe(true);
    expect(s.x).toBeGreaterThan(W / 2);
    expect(s.y).toBeLessThan(H / 2);
  });
  it('clamps to the safe edge on the side of a target that is ahead but out of view', () => {
    const right = place(200, 0, -40);
    expect(right.onScreen).toBe(false);
    expect(right.x).toBeCloseTo(W - INSETS.right);
    expect(right.y).toBeCloseTo(H / 2);
    expect(Math.cos(right.angle)).toBeCloseTo(1); // arrow points right
    const left = place(-200, 0, -40);
    expect(left.x).toBeCloseTo(INSETS.left);
    expect(Math.cos(left.angle)).toBeCloseTo(-1);
  });
  it('points to the side to turn towards when the target is behind', () => {
    const right = place(30, 0, 20);
    expect(right.onScreen).toBe(false);
    expect(right.x).toBeGreaterThan(W / 2);
    const left = place(-30, 0, 20);
    expect(left.x).toBeLessThan(W / 2);
    expect(left.x).toBeCloseTo(W - right.x);
  });
  it('sinks to the bottom centre for a target dead astern', () => {
    const s = place(0, 0, 50);
    expect(s.onScreen).toBe(false);
    expect(s.x).toBeCloseTo(W / 2);
    expect(s.y).toBeCloseTo(H - INSETS.bottom);
    expect(Math.sin(s.angle)).toBeCloseTo(1); // arrow points down
  });
  it('always stays inside the safe rectangle', () => {
    for (let cx = -300; cx <= 300; cx += 37) {
      for (let cy = -120; cy <= 120; cy += 40) {
        for (const cz of [-200, -20, -0.5, 0, 0.2, 15, 200]) {
          const s = place(cx, cy, cz);
          expect(s.x).toBeGreaterThanOrEqual(INSETS.left - 1e-6);
          expect(s.x).toBeLessThanOrEqual(W - INSETS.right + 1e-6);
          expect(s.y).toBeGreaterThanOrEqual(INSETS.top - 1e-6);
          expect(s.y).toBeLessThanOrEqual(H - INSETS.bottom + 1e-6);
        }
      }
    }
  });
});

describe('alarm pointer: a marker on its target stays clear of the compass', () => {
  // 720p: the strip is 340 wide at the top centre and prints the alarm's name under itself, down to y = 114.
  const CENTRE = 640, HALF = 225, RAMP = 40, HIGH = 90, LOW = 149;
  const floor = (x: number): number => spotFloor(x, CENTRE, HALF, RAMP, HIGH, LOW);
  // The marker's caption hangs from 31 to 16 above its point.
  const captionTop = (x: number, y: number): number => Math.max(floor(x), y) - 31;

  it('drops below the strip and its caption when the target is dead ahead', () => {
    expect(floor(CENTRE)).toBe(LOW);
    expect(captionTop(CENTRE, 60)).toBeGreaterThan(114);
  });
  it('holds that line under the whole strip, on both sides', () => {
    for (let x = CENTRE - HALF; x <= CENTRE + HALF; x += 25) expect(floor(x)).toBe(LOW);
  });
  it('keeps the ordinary top of the view away from the strip', () => {
    expect(floor(CENTRE - HALF - RAMP)).toBe(HIGH);
    expect(floor(CENTRE + HALF + RAMP + 200)).toBe(HIGH);
    expect(floor(40)).toBe(HIGH);
  });
  it('slides between the two rather than jumping as the player turns', () => {
    let last = floor(CENTRE + HALF);
    for (let x = CENTRE + HALF + 1; x <= CENTRE + HALF + RAMP; x++) {
      const f = floor(x);
      expect(f).toBeLessThanOrEqual(last);
      expect(last - f).toBeLessThan(2);
      last = f;
    }
    expect(floor(CENTRE + HALF + RAMP / 2)).toBeCloseTo((HIGH + LOW) / 2);
    expect(floor(CENTRE - HALF - RAMP / 2)).toBeCloseTo((HIGH + LOW) / 2);
  });
  it('never lifts a marker that is already lower', () => {
    expect(Math.max(floor(CENTRE), 300)).toBe(300);
  });
});

describe('alarm bell', () => {
  it('is loudest near the target, quieter with distance, and never silent', () => {
    expect(bellVolume(0)).toBe(BELL.loud);
    expect(bellVolume(BELL.near)).toBe(BELL.loud);
    const mid = bellVolume((BELL.near + BELL.far) / 2);
    expect(mid).toBeLessThan(BELL.loud);
    expect(mid).toBeGreaterThan(BELL.floor);
    expect(bellVolume(BELL.far)).toBe(BELL.floor);
    expect(bellVolume(5000)).toBe(BELL.floor);
    expect(BELL.floor).toBeGreaterThan(0.25);
    let last = Infinity;
    for (let d = 0; d <= 400; d += 10) {
      const v = bellVolume(d);
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
  });

  /** Run a schedule at 60 Hz; `raidAt(t)` gives the active raid id. Returns the toll times in seconds. */
  function tolls(seconds: number, raidAt: (t: number) => number | null): number[] {
    const bell = new BellSchedule(), out: number[] = [];
    for (let f = 0; f < seconds * 60; f++) {
      const t = f / 60;
      if (bell.update(1 / 60, raidAt(t))) out.push(Math.round(t * 10) / 10);
    }
    return out;
  }
  it('tolls when the raid starts and twice more, 12 s apart, while it lasts', () => {
    expect(tolls(90, (t) => (t >= 1 ? 7 : null))).toEqual([1, 13, 25]);
  });
  it('stops repeating once the raid is over', () => {
    expect(tolls(60, (t) => (t >= 1 && t < 6 ? 7 : null))).toEqual([1]);
    expect(tolls(60, (t) => (t >= 1 && t < 20 ? 7 : null))).toEqual([1, 13]);
  });
  it('rings afresh for the next raid', () => {
    expect(tolls(60, (t) => (t < 5 ? 1 : t >= 30 ? 2 : null))).toEqual([0, 30, 42, 54]);
  });
  it('stays quiet with no raid', () => {
    expect(tolls(30, () => null)).toEqual([]);
  });
});

describe('compass: markers that share a bearing', () => {
  const L: MarkerLayout = { halfWidth: 170, gap: 11, nameWithin: 150, nameGap: 90 };
  const slot = (kind: keyof typeof MARKER_RANK, x: number, pinned: -1 | 0 | 1 = 0): MarkerSlot => ({ x, pinned, rank: MARKER_RANK[kind], at: 0, shown: false, named: false });
  const arrange = (...m: MarkerSlot[]): MarkerSlot[] => {
    arrangeMarkers(m, m.length, L);
    return m;
  };
  const clear = (m: MarkerSlot[]): void => {
    const shown = m.filter((x) => x.shown);
    for (let i = 0; i < shown.length; i++) for (let j = 0; j < i; j++) expect(Math.abs(shown[i].at - shown[j].at)).toBeGreaterThanOrEqual(L.gap - 1e-6);
  };

  it('ranks alarm over escort over contract over town', () => {
    expect(MARKER_RANK.alarm).toBeLessThan(MARKER_RANK.escort);
    expect(MARKER_RANK.escort).toBeLessThan(MARKER_RANK.contract);
    expect(MARKER_RANK.contract).toBeLessThan(MARKER_RANK.town);
  });
  it('leaves markers at different bearings where they are, each with its name', () => {
    const [town, contract] = arrange(slot('town', -100), slot('contract', 40));
    expect(town).toMatchObject({ shown: true, at: -100, named: true });
    expect(contract).toMatchObject({ shown: true, at: 40, named: true });
  });
  it('gives the true spot and the name to the higher rank; the other steps aside on its own side, unnamed', () => {
    // A contract in the town it points at: same bearing, whatever order they were added in.
    const [town, contract] = arrange(slot('town', 52), slot('contract', 50));
    expect(contract).toMatchObject({ shown: true, at: 50, named: true });
    expect(town).toMatchObject({ shown: true, at: 61, named: false });
    const [town2] = arrange(slot('town', 48), slot('contract', 50));
    expect(town2).toMatchObject({ shown: true, at: 39, named: false });
  });
  it('keeps the alarm on its bearing over everything else', () => {
    const m = arrange(slot('town', 0), slot('contract', 1), slot('escort', -1), slot('alarm', 0.5));
    expect(m[3]).toMatchObject({ shown: true, at: 0.5, named: true });
    expect(m[2]).toMatchObject({ shown: true, named: false });
    expect(m[2].at).toBeCloseTo(0.5 - L.gap);
    expect(m[1].at).toBeCloseTo(0.5 + L.gap);
    expect(m[0].shown).toBe(true);
    clear(m);
  });
  it('drops the lowest ranks when a bearing is too crowded to stack', () => {
    const m = arrange(slot('alarm', 0), slot('escort', 0), slot('contract', 0), slot('contract', 0), slot('contract', 0), slot('town', 0), slot('town', 0));
    clear(m);
    expect(m.slice(0, 5).every((x) => x.shown)).toBe(true);
    expect(m[5].shown || m[6].shown).toBe(false);
    for (const x of m) if (x.shown) expect(Math.abs(x.at)).toBeLessThanOrEqual(2 * L.gap + 1e-6);
  });
  it('stacks inward from the end of the strip, never past it', () => {
    // Two things behind the player, both pinned to the right end.
    const [town, contract] = arrange(slot('town', 170, 1), slot('contract', 170, 1));
    expect(contract).toMatchObject({ shown: true, at: 170 });
    expect(town).toMatchObject({ shown: true, at: 159, named: false });
    const [townL, escortL] = arrange(slot('town', -170, -1), slot('escort', -170, -1));
    expect(escortL.at).toBe(-170);
    expect(townL.at).toBe(-159);
  });
  it('names no marker within reach of a higher-ranked name, so the words do not overprint', () => {
    const [town, contract] = arrange(slot('town', 30), slot('contract', 70));
    expect(contract).toMatchObject({ shown: true, at: 70, named: true });
    expect(town).toMatchObject({ shown: true, at: 30, named: false });
    // Pinned and far-off-centre markers show as a diamond only.
    expect(arrange(slot('town', 170, 1))[0]).toMatchObject({ shown: true, named: false });
    expect(arrange(slot('town', 160))[0]).toMatchObject({ shown: true, named: false });
  });
});

describe('alarm wording', () => {
  it('says what N does during a raid', () => {
    expect(`N: ${skipHint('raid')}`).toBe('N: skip — settles the raid without you');
    expect(skipHint('ambush')).toBe('skip — settles the ambush without you');
  });
  it('captions the pointer with the place and whole voxels', () => {
    expect(pointerCaption('Harvest Barn', 83.6)).toBe('Harvest Barn · 84');
    expect(pointerCaption('Harvest Barn', -2)).toBe('Harvest Barn · 0');
    expect(alarmWord('raid')).toBe('RAID');
    expect(alarmWord('ambush')).toBe('AMBUSH');
  });
  it('reports a raid settled by a time skip from the tallies it is given', () => {
    expect(raidSettledLine('Harvest Barn', 2, 6, 0)).toBe('The raid on the Harvest Barn was settled without you: 2 raiders slain, 6 bread lost');
    expect(raidOutcome(1, 0, 0)).toBe('1 raider slain, nothing lost');
    expect(raidOutcome(0, 3, 4)).toBe('no raiders slain, 3 bread and 4 grain lost');
    expect(raidOutcome(4, 0, 5)).toBe('4 raiders slain, 5 grain lost');
    expect(raidSettledToast(4, 0, 0)).toBe('RAID SETTLED WITHOUT YOU · 4 raiders slain, nothing lost');
  });
});
