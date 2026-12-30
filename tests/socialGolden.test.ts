/**
 * Emerald Hollow's society, pinned byte for byte.
 *
 * These numbers were recorded from the engine as it stood before a society became a spec
 * (`createSociety`) and before a second town existed. Emerald Hollow, left alone, must never
 * notice either: same cast, same ties, same hundred days, same thirty days under the bridge.
 */
import { describe, expect, it } from 'vitest';
import { SocialBridge } from '../src/bridge';
import { createVillageSim, DAY } from '../src/sim';
import * as S from '../src/social/index';

/** FNV-1a over a string. */
const h = (s: string): number => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
};

const FRESH: Record<number, [number, number, number]> = {
  1: [681530419, 2200917431, 18971],
  2: [504578001, 2508730372, 18971],
  3: [3534409472, 1859591982, 18971],
  42: [283048736, 3014212914, 18972],
};
const SOAK: Record<number, [number, number, number, number]> = {
  1: [840052049, 3875696848, 57, 2810],
  7: [2076692292, 3469341237, 67, 2821],
};
const BRIDGE: Record<number, [string, number, string]> = {
  1: ['38584678ae6fd1d9:2c585a9:157', 1060203575, '38584678ae6fd1d9'],
  5: ['158d0a661924f626:d3568cdd:157', 1742633181, '158d0a661924f626'],
};

describe('Emerald Hollow golden', () => {
  it('a fresh village serialises to the recorded bytes', () => {
    for (const seed of [1, 2, 3, 42]) {
      const st = S.createVillage(seed);
      const text = S.serialize(st);
      expect([S.stateHash(st), h(text), text.length], `seed ${seed}`).toEqual(FRESH[seed]);
    }
  });

  it('createVillage is createSociety over the Emerald Hollow spec', () => {
    for (const seed of [1, 42]) {
      expect(S.serialize(S.createSociety(S.EMERALD_HOLLOW_SOCIETY, seed))).toBe(S.serialize(S.createVillage(seed)));
    }
    expect(S.createVillage(3).words).toBeUndefined();
  });

  it('a hundred days alone end on the recorded state and chronicle', () => {
    for (const seed of [1, 7]) {
      const st = S.createVillage(seed);
      S.positionPeople(st);
      S.advanceDays(st, 100);
      expect([S.stateHash(st), h(S.chronicleText(st)), st.facts.length, st.chronicle.length], `seed ${seed}`).toEqual(SOAK[seed]);
    }
  });

  it('thirty days under the bridge end on the recorded sim and society', () => {
    for (const seed of [1, 5]) {
      const b = new SocialBridge(createVillageSim({ seed }));
      b.advance(DAY * 30);
      expect([b.hash(), h(JSON.stringify(b.serialize())), b.sim.hash()], `seed ${seed}`).toEqual(BRIDGE[seed]);
    }
  });

  it('the other builders still make what they made', () => {
    expect(S.stateHash(S.createRandomVillage(9, 14))).toBe(4203171243);
    expect(S.stateHash(S.createGhostScenario(4).state)).toBe(3059580258);
  });
});
