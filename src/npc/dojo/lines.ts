/**
 * Everything the Cloud-Crane school's people say, each line tagged with where it is said.
 *
 * A line is spoken in ONE venue: under the gate, in the Yin-Yang court, inside the Technique
 * Hall, on the waterfall terrace (where the stele stands), or in Emerald Hollow's town dojo (the
 * branch). `say(id, at)` refuses a line asked for in the wrong place, and `lineFaults` is the
 * reader the test runs over every line: no tag, a mountain line that names a town-only place, a
 * hall line that speaks of the open sky, a line that says "this hall" anywhere but in the hall.
 *
 * Pure data: no three.js, no DOM, no clock.
 */

export const DOJO_VENUES = ['dojo_gate', 'dojo_court', 'dojo_hall', 'dojo_terrace', 'town_dojo'] as const;
export type DojoVenue = (typeof DOJO_VENUES)[number];

export interface DojoLine {
  venue: DojoVenue;
  /** `{name}` placeholders are filled by `say`. */
  text: string;
}

const L = (venue: DojoVenue, text: string): DojoLine => ({ venue, text });

export const DOJO_LINES = {
  // ---- under the gate: the senior who keeps it
  gate_greet_stranger: L('dojo_gate', 'This is the gate of the Cloud-Crane Martial School. Nobody is turned away, and nobody is let in for nothing: touch me once in the ring before I touch you, and you are an Outer Disciple.'),
  gate_greet_member: L('dojo_gate', 'Back up the trail, {rank}? The yard is past this gate, the Master keeps the hall beyond it.'),
  gate_entry_offer: L('dojo_gate', 'One touch decides it. We walk through this gate to the ring and settle it there.'),
  gate_where: L('dojo_gate', 'Through this gate is the Yin-Yang court with its three dummies. Master Shen sits the dais of the Technique Hall on the west side; the workbench is in the hall, the Technique Stele on the terrace by the waterfall, out of the hall\'s south door.'),
  // ---- the Yin-Yang court: bouts are fought and settled here
  court_entry_won: L('dojo_court', 'A clean touch. Welcome to the school, Outer Disciple. Read the stele on the terrace before you do anything else.'),
  court_entry_lost: L('dojo_court', 'Mine. The ring is here every day: ask me again at the gate when you have your breath.'),
  court_spar_offer: L('dojo_court', 'The ring is free. Three touches and it is mine; break my guard and it is yours.'),
  court_spar_won: L('dojo_court', 'Well struck. That goes on your standing.'),
  court_spar_won_again: L('dojo_court', 'Yours again. The school counts one bout a day from each of us.'),
  court_spar_lost: L('dojo_court', 'Three touches. Watch what the flare tells you before the blow, not after.'),
  court_forfeit: L('dojo_court', 'You stepped off the court. A bout is fought on the tiles.'),
  court_drill: L('dojo_court', 'The two outer dummies are ours for drilling. The centre one is left for whoever wants to try a technique on it.'),
  court_stranger: L('dojo_court', 'The court is for disciples. Senior Disciple Ru keeps the gate: ask her for the entry bout.'),
  court_master_won: L('dojo_court', 'Well struck.'),
  court_master_won_again: L('dojo_court', 'Again tomorrow.'),
  court_master_lost: L('dojo_court', 'Watch the shoulder, not the staff.'),
  court_master_lost_again: L('dojo_court', 'Breathe. Come back tomorrow.'),
  // ---- inside the Technique Hall: the Master on his dais, the disciples on their mats
  hall_master_greet: L('dojo_hall', 'Show me your form.'),
  hall_master_stranger: L('dojo_hall', 'You are not of the school yet. Spar with me if you like; for a place here, see the disciple at the gate.'),
  hall_mat: L('dojo_hall', 'We sit until the breath is even, then we go out to the ring. Ask me there, or ask now and I will walk out with you.'),
  hall_mat_stranger: L('dojo_hall', 'These mats are the outer disciples\'. The entry bout is Senior Disciple Ru\'s to give, at the gate.'),
  hall_bench: L('dojo_hall', 'The workbench by the scroll wall sets a technique from the runes you know. What you set there stays on its key until you change it.'),
  // ---- the waterfall terrace: the one Technique Stele
  terrace_stele_stranger: L('dojo_terrace', 'The stele\'s manuals are cut for disciples of the school. See the senior disciple at the gate for the entry bout.'),
  terrace_stele_member: L('dojo_terrace', 'Each manual on the stele opens at a rank and teaches its runes once. Take them to the workbench in the hall.'),
  terrace_stele_done: L('dojo_terrace', 'You have read every manual your rank opens.'),
  // ---- the branch in Emerald Hollow's dojo
  town_greet: L('town_dojo', 'Master Shen has gone up to the Mountain Dojo and left the town yard to me. Show me your form.'),
  town_where: L('town_dojo', 'Leave by the South Gate and follow the Trade Road east past the Ridge Foot Bend. Before the Border Stone the Crane-Pine trail climbs north off the road to the Mountain Dojo\'s gate, where Master Shen keeps the school. Beasts den on that trail.'),
  town_spar_won: L('town_dojo', 'Well struck. The Master would want to see that himself.'),
  town_spar_won_again: L('town_dojo', 'Yours again. Come back tomorrow.'),
  town_spar_lost: L('town_dojo', 'Mine. Watch the flare before the blow.'),
  town_spar_lost_again: L('town_dojo', 'Breathe. Come back tomorrow.'),
  town_forfeit: L('town_dojo', 'You left the yard. A bout is fought inside it.'),
} as const satisfies Record<string, DojoLine>;

export type DojoLineId = keyof typeof DOJO_LINES;

/** The line `id`, which must belong to the venue it is being said in. */
export function say(id: DojoLineId, at: DojoVenue, fill: Readonly<Record<string, string | number>> = {}): string {
  const line: DojoLine = DOJO_LINES[id];
  if (line.venue !== at) throw new Error(`dojo line "${id}" is a ${line.venue} line and was asked for at ${at}`);
  return line.text.replace(/\{(\w+)\}/g, (_, k: string) => String(fill[k] ?? ''));
}

/** Places that exist only down in a town: a line said on the mountain cannot stand in one. */
const TOWN_ONLY = /\b(inn|market|plaza|bakery|barn|notice board|bank|bathhouse|caravan yard|town yard)\b/i;
/** A line said under the hall's roof cannot point at the weather. */
const OPEN_SKY = /\b(sky|stars?|sun|moon|rain|open air|clouds? (?:above|overhead))\b/i;
/** "This X" claims: only the venue that is X may say it. */
const CLAIMS: readonly [RegExp, readonly DojoVenue[]][] = [
  [/\bthis hall\b/i, ['dojo_hall']],
  [/\b(this terrace|the stele here)\b/i, ['dojo_terrace']],
  [/\bthis gate\b/i, ['dojo_gate']],
  [/\b(these mats|the dais here)\b/i, ['dojo_hall']],
  [/\bthe ring is here\b/i, ['dojo_court']],
  [/\b(this town|the town yard)\b/i, ['town_dojo']],
];

/** What is wrong with a line ([] when nothing is). */
export function lineFaults(line: { venue?: string; text: string }): string[] {
  const faults: string[] = [];
  const venue = line.venue as DojoVenue | undefined;
  if (!venue || !DOJO_VENUES.includes(venue)) return ['no venue tag'];
  if (!line.text.trim()) faults.push('empty');
  if (venue !== 'town_dojo' && TOWN_ONLY.test(line.text)) faults.push(`a ${venue} line names a town-only place`);
  if (venue === 'dojo_hall' && OPEN_SKY.test(line.text)) faults.push('a hall line speaks of the open sky');
  for (const [re, ok] of CLAIMS) if (re.test(line.text) && !ok.includes(venue)) faults.push(`"${re.source}" is not said at ${venue}`);
  return faults;
}
