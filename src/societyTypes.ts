/**
 * View models for the social layer of the HUD (Step 3): the Lego conversation panel, speech bubbles,
 * the Chronicle & Web tab of the Ledger, the law plate (WANTED / the cell / court) and the Chief's Desk.
 *
 * Built by `src/npc/Society.ts`, drawn by `src/ui/Society.ts`. The UI only reads these - except for
 * `dispatch`, which is how a click in a mouse panel reaches the game.
 */
import type { Block, Composer, Part, Stance, Suggestion } from './social';

export type Tone = 'good' | 'bad' | 'neutral';

/** One line of a conversation. Person / place / fact parts of a reply are clickable. */
export interface TalkLine {
  who: 'you' | 'them' | 'note';
  parts: Part[];
  badges: { label: string; tone: Tone }[];
}

/** A button beside the conversation: the job board, the forge, a bribe, a petition. */
export interface TalkAction {
  id: string;
  label: string;
  detail: string;
  enabled: boolean;
  tone?: Tone;
}

export interface TalkView {
  open: boolean;
  /** Bumps whenever anything below changes (the panel re-renders on a new serial). */
  serial: number;
  vid: number;
  name: string;
  role: string;
  /** "baking bread at the Golden Wheat Bakery" */
  doing: string;
  stance: Stance;
  /** Names of villagers close enough to overhear. */
  earshot: string[];
  private: boolean;
  quick: Suggestion[];
  composer: Composer | null;
  log: TalkLine[];
  followUps: Suggestion[];
  actions: TalkAction[];
  coin: number;
}

/** A line of text floating over somebody's head. World position = where the head is this frame. */
export interface Bubble {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  text: string;
  tone: Tone;
  /** Seconds of life left, and total (for the fade). */
  left: number;
  life: number;
  /** Too far behind a wall to be heard from where the player stands: kept, not drawn. */
  hidden: boolean;
}

export type ChronicleFilter = 'drama' | 'you' | 'all';

export interface ChronicleView {
  filter: ChronicleFilter;
  lines: { when: string; card: string; text: string; badges: string[]; tone: Tone }[];
  total: number;
  /** Bonds worth knowing about: "Lin Fu and He Miao - sworn rivals". */
  bonds: { text: string; tone: Tone }[];
  /** What the player has heard, newest first. */
  rumors: { text: string; doubted: boolean }[];
  /** How each villager sees the player. */
  regard: { name: string; stance: Stance; trust: number; respect: number; backsYou: boolean }[];
  backers: number;
  voters: number;
  seat: string[];
  court: string[];
}

/** WANTED / in the cell / court in session: a small plate with what the player can do about it. */
export interface LawPlate {
  tone: Tone;
  title: string;
  lines: string[];
}

export interface DeskButton {
  label: string;
  cmd: string;
  enabled: boolean;
  active?: boolean;
  title?: string;
}

export interface DeskRow {
  label: string;
  detail?: string;
  buttons: DeskButton[];
  /** The row the arrow keys are on (the Realm page is walked with ↑ ↓). */
  selected?: boolean;
}

export interface DeskSection {
  cap: string;
  note?: string;
  rows: DeskRow[];
  /** Long lists (the building catalog) scroll. */
  scroll?: boolean;
}

/** The Chief's Desk: a mouse panel of sections, rows and buttons. */
export interface DeskView {
  open: boolean;
  serial: number;
  title: string;
  subtitle: string;
  sections: DeskSection[];
  footer: string;
  /** The desk's pages, when it has more than one ("The Town", "The Realm"). */
  tabs?: { label: string; cmd: string; active: boolean }[];
  /** The keys that drive the page showing, printed beside the footer. */
  keys?: string;
}

export type SocietyCmd =
  | { type: 'say'; block: Block }
  | { type: 'follow'; part: Part }
  | { type: 'private'; on: boolean }
  | { type: 'action'; id: string }
  | { type: 'closeTalk' }
  | { type: 'desk'; cmd: string }
  | { type: 'closeDesk' };

export interface SocietyHud {
  talk: TalkView;
  bubbles: Bubble[];
  /** 0 = the Ledger's books, 1 = Chronicle & Web. */
  ledgerTab: number;
  chronicle: ChronicleView | null;
  law: LawPlate | null;
  desk: DeskView;
  /** A mouse panel is open: the pointer is free and gameplay keys are off. */
  mouse: boolean;
  dispatch(cmd: SocietyCmd): void;
}
