/**
 * The people of the Cloud-Crane school (plan §§6.4–6.5): what they say and where they stand.
 *
 * `src/npc/dojo/lines.ts` — every line tagged with the one venue it is said in; `say` refuses a
 * line asked for anywhere else; `lineFaults` rejects an untagged line, a mountain line that names
 * a town-only place and a hall line that speaks of the open sky.
 * `src/npc/dojo/roster.ts` — four outer and two senior disciples, one weapon class each, each on
 * an anchor of the Mountain Dojo's landmark at every hour of the day.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { isStandable } from '../src/npc/Pathfinder';
import { DOJO_LINES, DOJO_VENUES, lineFaults, say, type DojoLineId, type DojoVenue } from '../src/npc/dojo/lines';
import { BOUTS, DISCIPLES, SEAT, TOWN_SENIOR, inRing, postOf, schoolAt } from '../src/npc/dojo/roster';
import { SCHOOLS, defaultWorldSpec } from '../src/sim/world';
import type { MountainDojoLandmark } from '../src/types';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { generateWorld } from '../src/voxel/WorldGenerator';

const ids = Object.keys(DOJO_LINES) as DojoLineId[];

describe('dojo lines: every line is said in one place', () => {
  it('every line carries a venue tag and reads clean for that venue', () => {
    expect(ids.length).toBeGreaterThan(24);
    for (const id of ids) {
      const line = DOJO_LINES[id];
      expect(DOJO_VENUES, id).toContain(line.venue);
      expect(lineFaults(line), `${id}: ${line.text}`).toEqual([]);
    }
  });

  it('every venue has something said in it', () => {
    for (const v of DOJO_VENUES) expect(ids.some((id) => DOJO_LINES[id].venue === v), v).toBe(true);
  });

  it('a line id names its venue, so a call site cannot hide a mismatch', () => {
    const prefix: Record<string, DojoVenue> = { gate: 'dojo_gate', court: 'dojo_court', hall: 'dojo_hall', terrace: 'dojo_terrace', town: 'town_dojo' };
    for (const id of ids) expect(DOJO_LINES[id].venue, id).toBe(prefix[id.split('_')[0]]);
  });

  it('say() gives the line in its own venue and refuses it in every other', () => {
    for (const id of ids) {
      const line = DOJO_LINES[id];
      expect(say(id, line.venue, { rank: 'Outer Disciple' })).not.toMatch(/[{}]/);
      for (const v of DOJO_VENUES) if (v !== line.venue) expect(() => say(id, v), `${id} at ${v}`).toThrow(/was asked for at/);
    }
    expect(say('gate_greet_member', 'dojo_gate', { rank: 'Inner Disciple' })).toContain('Inner Disciple');
  });

  it('rejects an untagged line', () => {
    expect(lineFaults({ text: 'Show me your form.' })).toEqual(['no venue tag']);
    expect(lineFaults({ venue: 'inn', text: 'Show me your form.' })).toEqual(['no venue tag']);
    expect(lineFaults({ venue: '', text: 'Show me your form.' })).toEqual(['no venue tag']);
  });

  it('rejects a mountain line that names a town-only place', () => {
    for (const v of ['dojo_gate', 'dojo_court', 'dojo_hall', 'dojo_terrace'] as const) {
      expect(lineFaults({ venue: v, text: 'Meet me by the market when the bout is done.' }).join(), v).toMatch(/town-only place/);
      expect(lineFaults({ venue: v, text: 'The inn has a bed for you.' }).join(), v).toMatch(/town-only place/);
    }
    // The town branch stands in the town: it may.
    expect(lineFaults({ venue: 'town_dojo', text: 'The inn across the plaza has a bed for you.' })).toEqual([]);
  });

  it('rejects a hall line that speaks of the open sky', () => {
    expect(lineFaults({ venue: 'dojo_hall', text: 'Look how the sun stands over the ridge.' }).join()).toMatch(/open sky/);
    expect(lineFaults({ venue: 'dojo_hall', text: 'The rain will stop the bout.' }).join()).toMatch(/open sky/);
    expect(lineFaults({ venue: 'dojo_court', text: 'The sun is high: the ring is dry.' })).toEqual([]);
  });

  it('rejects a line that claims to stand somewhere its venue is not', () => {
    expect(lineFaults({ venue: 'dojo_court', text: 'The Master sits in this hall.' })).not.toEqual([]);
    expect(lineFaults({ venue: 'dojo_hall', text: 'Read the stele here when you are ready.' })).not.toEqual([]);
    expect(lineFaults({ venue: 'dojo_terrace', text: 'Through this gate is the court.' })).not.toEqual([]);
    expect(lineFaults({ venue: 'dojo_gate', text: 'This town keeps a branch of the school.' })).not.toEqual([]);
    expect(lineFaults({ venue: 'dojo_gate', text: 'Through this gate is the court.' })).toEqual([]);
  });

  it('the town branch tells the way up: the Trade Road, the trail, the dojo', () => {
    const way = say('town_where', 'town_dojo');
    expect(way).toMatch(/Mountain Dojo/);
    expect(way).toMatch(/Crane-Pine/);
    expect(way).toMatch(/Trade Road/);
    expect(way).toMatch(/Master Shen/);
  });

  it('no line names a mechanic the game does not have', () => {
    // CLAUDE.md, "No undocumented mechanics": the words a line may use for what the player does.
    for (const id of ids) expect(DOJO_LINES[id].text, id).not.toMatch(/\b(poise|stamina|mana|karma|reputation|honou?r points)\b/i);
  });

  it('the people speak only through say(): no quoted speech is written into their modules', () => {
    const raw = {
      ...(import.meta.glob('../src/npc/dojo/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../src/npc/DojoMaster.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    };
    const files = Object.keys(raw).filter((f) => !f.endsWith('/lines.ts'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = raw[f];
      // A toast or subtitle that quotes somebody wraps a say() call: — "${say(…)}" or "${say(…)}".
      for (const m of src.matchAll(/[—:]\s*\\?"([^"$`]{12,})"/g)) expect(m[1], `${f} has speech outside lines.ts`).toBe('');
      for (const m of src.matchAll(/say\(\s*'([a-z_]+)'\s*,\s*'([a-z_]+)'/g)) expect(DOJO_LINES[m[1] as DojoLineId]?.venue, `${f}: say('${m[1]}', '${m[2]}')`).toBe(m[2]);
    }
  });
});

describe('dojo roster: who stands where', () => {
  let world: VoxelWorld, lm: MountainDojoLandmark;
  beforeAll(() => {
    const spec = defaultWorldSpec();
    world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
    lm = generateWorld(world, new PrefabRegistry(world), spec).mountainDojo!.landmark;
  }, 20_000);

  it('four outer and two senior disciples, one weapon class each, in the plan`s order', () => {
    const cls = (d: { weapon: string }) => d.weapon.split(':')[0];
    expect(DISCIPLES.filter((d) => d.kind === 'outer').map(cls)).toEqual(['staff', 'jian', 'spear', 'twin_daggers']);
    expect(DISCIPLES.filter((d) => d.kind === 'senior').map(cls)).toEqual(['dao', 'greatsword']);
    expect(new Set(DISCIPLES.map((d) => d.id)).size).toBe(6);
    expect(new Set([...DISCIPLES.map((d) => d.seed), TOWN_SENIOR.seed, 99]).size).toBe(8);
    expect(new Set([...DISCIPLES.map((d) => d.name), TOWN_SENIOR.name]).size).toBe(7);
  });

  it('the school has its seat, and a bout for every kind of opponent the sim pays', () => {
    const id = schoolAt(SEAT)!;
    expect(SCHOOLS[id].name).toBe('Cloud-Crane Martial School');
    expect(schoolAt('nowhere')).toBeNull();
    for (const kind of Object.keys(SCHOOLS[id].spar)) expect(BOUTS[kind as keyof typeof BOUTS], kind).toBeDefined();
    // Disciples spar to three touches; the entry bout is first to one, either way.
    expect(BOUTS.outer.touches).toBe(3);
    expect(BOUTS.senior.touches).toBe(3);
    expect(BOUTS.entry.touches).toBe(1);
    expect(BOUTS.outer.strain).toBeLessThan(BOUTS.senior.strain);
    expect(BOUTS.senior.strain).toBeLessThan(BOUTS.master.strain);
  });

  it('every disciple is on an anchor at every hour, on a cell somebody can stand on', () => {
    const a = lm.anchors;
    for (let hour = 0; hour < 24; hour++) {
      const taken = new Set<string>();
      for (const d of DISCIPLES) {
        const p = postOf(d, lm, hour), c = p.cell, key = `${c.x},${c.z}`;
        expect(taken.has(key), `${d.id} shares ${key} at ${hour}h`).toBe(false);
        taken.add(key);
        if (d.duty === 'gate') expect([c.x, c.y, c.z]).toEqual([a.gateEntry.x, a.gateEntry.y, a.gateEntry.z]);
        else if (d.duty === 'ring') {
          expect(inRing(lm, c.x + 0.5, c.z + 0.5), 'ring senior on the court').toBe(true);
          expect(Math.abs(c.x - lm.ring.max.x)).toBeLessThanOrEqual(1);
        } else if (p.idle === 'sit') expect(a.discipleSpots).toContainEqual(expect.objectContaining({ x: c.x, y: c.y, z: c.z }));
        else {
          expect(p.idle).toBe('drill');
          expect([a.dummySpots[0], a.dummySpots[2]]).toContainEqual(expect.objectContaining({ x: c.x, y: c.y, z: c.z }));
          expect(c.x, 'the centre dummy is the player`s').not.toBe(a.dummySpots[1].x);
        }
        if (d.duty !== 'ring') expect(isStandable(world, c.x, c.y, c.z), `${d.id} at ${hour}h ${c.x},${c.y},${c.z}`).toBe(true);
        expect(p.venue).toBe(d.duty === 'gate' ? 'dojo_gate' : p.idle === 'sit' ? 'dojo_hall' : 'dojo_court');
      }
    }
  });

  it('the mats empty onto the two outer dummies in turn, never the centre one', () => {
    const out = (hour: number) => DISCIPLES.filter((d) => postOf(d, lm, hour).idle === 'drill').map((d) => d.id);
    expect(out(3)).toEqual([]);
    expect(out(8)).toEqual(['lin', 'yue']);
    expect(out(14)).toEqual(['bao', 'tan']);
    expect(out(20)).toEqual([]);
  });

  it('the ring is the whole Yin-Yang court, and the Master`s dais is not in it', () => {
    const a = lm.anchors;
    expect(inRing(lm, a.sparringCenter.x + 0.5, a.sparringCenter.z + 0.5)).toBe(true);
    expect(inRing(lm, a.masterSpot.x + 0.5, a.masterSpot.z + 0.5)).toBe(false);
    expect(inRing(lm, a.gateEntry.x + 0.5, a.gateEntry.z + 0.5)).toBe(false);
    expect(inRing(lm, lm.ring.min.x - 1, a.sparringCenter.z)).toBe(false);
    expect(inRing(lm, lm.ring.min.x - 1, a.sparringCenter.z, 1.5)).toBe(true);
  });
});
