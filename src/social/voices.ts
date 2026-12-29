/**
 * Six personality voices. Every line is one short beat: the mechanics ride alongside as
 * badges, so the words never have to explain themselves.
 *
 * {x} = the thing being praised or mocked ("your craft", "your yellow belly").
 */

import { hash32 } from './rng';
import type { EscalateMove, FlatterTarget, MockTarget, VoiceId } from './types';

type Lines = Record<VoiceId, string | string[]>;

const L = (blunt: string | string[], courtly: string | string[], hothead: string | string[], sly: string | string[], pious: string | string[], shy: string | string[]): Lines =>
  ({ blunt, courtly, hothead, sly, pious, shy });

export const LINES = {
  // ------------------------------------------------------------ replies
  chat: L(
    ['Busy. But go on.', "Work's work. Can't complain."],
    ['How kind of you to ask. One endures, gracefully.', 'Tolerably well, and better for the company.'],
    ['Fine! Why, who wants to know?', "Still standing, aren't I?"],
    ['Oh, I get by. People tell me things.', 'Never better. Never say worse.'],
    ['Heaven grants another day; I do not waste it.', 'I am content. That is the whole of wisdom.'],
    ["Oh! Um. I'm well. I think.", 'F-fine. Thank you for asking.'],
  ),
  charmed: L(
    ['Hm. Not wrong.', 'Heh. Keep talking.'],
    ['You flatter me, and I find I do not mind in the least.', 'Gracefully said. Do go on.'],
    ['Ha! Finally, someone with eyes!', 'Damn right! Say it louder!'],
    ['Smooth. I like a tongue that earns its keep.', 'Flattery. And yet... well aimed.'],
    ['Pride is a snare... yet it is pleasant to be seen.', 'You see kindly. I thank you.'],
    ['You... you really think so? Oh.', 'N-nobody ever says that to me.'],
  ),
  polite: L('Sure.', 'Most gracious.', 'Yeah, yeah.', 'Noted.', 'You are kind.', 'Um. Thanks.'),
  seesThrough: L(
    'Save the honey. What do you want?',
    'A pretty phrase. Pity it arrives with a bill.',
    "Don't butter me, I'm not a bun!",
    "Clumsy. I've sold better lies before breakfast.",
    'Flattery is the Dao of thieves.',
    "You're... you're making fun of me, aren't you.",
  ),
  flustered: L(
    "Wh- hm. Don't say things like that.",
    'I- you quite undo my composure.',
    'W-what?! Shut up! ...Say it again.',
    "Well. You've actually caught me off guard.",
    'Such words! I must... recite a sutra.',
    'I- oh no. Oh. My face is burning.',
  ),
  thick: L(
    "Enough. You're laying it on with a shovel.",
    'Even nectar cloys by the fourth cup.',
    'Stop slobbering on me!',
    "Now you're just insulting us both.",
    'The tongue that will not rest invites suspicion.',
    'P-please stop. People will stare.',
  ),
  warmOk: L(
    "Mm. That's all right.",
    'A welcome warmth. Thank you.',
    'Heh. Come here, you.',
    'Careful. I might get used to that.',
    'A kind touch is a small blessing.',
    "Oh. ...That's nice.",
  ),
  kissYes: L(
    '...About time.',
    'My heart has waited on this hour.',
    'Took you long enough!',
    "Mmm. Now you've done it.",
    'Heaven forgive me. Again.',
    'I... I hoped you would.',
  ),
  confessYes: L(
    'Good. I feel the same. There, said it.',
    'Then let two hearts cease pretending.',
    "You idiot, I've been waiting!",
    'I know. I wondered which of us would crack first.',
    'It was written. I am glad of it.',
    'M-me too. For so long.',
  ),
  proposeYes: L('Yes.', 'With all my heart, yes.', 'YES! Obviously!', "Yes. Don't make me regret the terms.", 'Yes. It is blessed.', 'Yes... yes!'),
  weirded: L(
    'What the- no. Back off.',
    'You forget yourself. Gravely.',
    'HEY! Hands off before I break them!',
    'Oh, that was a miscalculation. Yours.',
    'Shameless! Compose yourself!',
    "W-what are you doing?! Please don't!",
  ),
  weirdedKin: L(
    "We're family. What is wrong with you?",
    'We share blood. I will try to forget this; pray that I can.',
    "I'm your KIN, you lunatic!",
    'Even I have lines. That was all of them.',
    'The ancestors are watching. And retching.',
    "We're family! Why would you-?!",
  ),
  marriedNo: L(
    "I'm spoken for. Don't.",
    'My vows are not ornaments. Do not ask again.',
    "I'm taken, you snake!",
    "Tempting. But I count the cost, and it's too high.",
    'I am bound before Heaven. Step back.',
    "I- I can't. I'm promised to another.",
  ),
  letDown: L(
    'No. But no hard feelings.',
    'You honor me; I cannot return it. Let us remain friends.',
    'Whoa. No! ...But, uh, thanks, I guess.',
    "Sweet. But no. Let's pretend you never asked.",
    'My heart lies elsewhere. Go in peace.',
    "Oh... I'm sorry. I don't feel that way.",
  ),
  believe: L(
    'Huh. Is that so.',
    'Remarkable. I shall remember it.',
    "WHAT? You're serious?!",
    'Now that is worth knowing.',
    'Heaven hides nothing forever.',
    'R-really? I had no idea.',
  ),
  believeGhost: L(
    "...No one living knew that. So it's true.",
    'Only the dead could have told you that. Oh, my heart.',
    'You SAW them?! Where? Tell me where!',
    "I'd call you a liar. But no one could know that.",
    'The spirit lingers! I must burn incense tonight.',
    'They... remembered? Oh. Oh...',
  ),
  doubt: L(
    "Don't buy it.",
    'A charming tale. I remain unpersuaded.',
    'Pull the other one!',
    "Mm. Bring proof and I'll bring belief.",
    "I'll not bear false witness on a whisper.",
    "I... don't think that's true.",
  ),
  caughtLie: L(
    "That's a lie. I know it's a lie.",
    'You lie to my face. And badly.',
    'LIAR! I ought to knock your teeth in!',
    'Oh, sweetling. Never lie to a liar.',
    'False witness! Heaven marks it.',
    "That's... that's not true. Why would you say that?",
  ),
  seenThrough: L(
    "Someone's been feeding you lies. I know better.",
    'You have been deceived, my friend. I know the truth of it.',
    "That's a LIE, and I know who told it!",
    'Somebody played you. I know exactly how.',
    'You carry a falsehood unknowing. Let me unburden you.',
    "That isn't true... someone lied to you.",
  ),
  alreadyKnow: L('Old news.', 'So I have heard.', 'Everybody knows that!', "You're a day late with that one.", 'I know. I have prayed over it.', 'I, um, already heard.'),
  shocked: L('...Damn.', 'No. Say it is not so.', "I'll KILL someone!", 'Well. That changes the board.', 'Heaven have mercy.', 'Oh no. Oh no, no.'),
  mockRage: L(
    'Outside. Now.',
    'You will answer for that with steel.',
    "THAT'S IT! Draw, you dog!",
    "You've just made a very expensive joke.",
    'Heaven permits me one righteous beating.',
    'T-take that back! Or... or fight me!',
  ),
  mockHurt: L(
    '...That was low.',
    'How small of you.',
    'Shut up. Just... shut up!',
    "Ouch. I'll file that away.",
    'May you be forgiven. Not by me.',
    'W-why would you say that...?',
  ),
  mockCold: L(
    "I'll remember that.",
    'Noted. One day you will regret the phrasing.',
    'Keep laughing. See what it buys you.',
    'Careful. I collect debts like that.',
    'The wheel turns. It will turn on you.',
    "...I won't forget this.",
  ),
  mockLaugh: L("That all you've got?", 'Do try again when you have wit to spare.', 'Ha! Weak!', 'Adorable.', 'Words are wind.', "That's... not even true."),
  agree: L('Fine. Done.', 'It would be my pleasure.', 'Sure, why not!', "For you? Yes. You'll owe me.", 'To help is to gather merit.', 'O-okay. I can do that.'),
  refuse: L('No.', 'I must decline, with regret.', 'Not a chance!', "What's in it for me? Nothing? Then no.", 'I cannot, in conscience.', "I... I'd rather not. Sorry."),
  yield: L(
    '...Name your price. Then keep your mouth shut.',
    'You leave me no choice. Take it, and be silent.',
    'Curse you! Fine, take it!',
    'Well played. Here. We never spoke.',
    'Heaven sees this extortion. Take it.',
    'P-please, tell no one. Here, take it.',
  ),
  defy: L(
    "Tell them. I don't bend.",
    'Publish and be damned.',
    "Threaten me?! I'll gut you!",
    "You think you're the first to try? Go on. See what happens.",
    "I'll confess it myself before I pay you.",
    "N-no. I won't. Do your worst.",
  ),
  giftThanks: L(
    'Huh. Thanks.',
    'You are too generous by half.',
    'For me? Ha! Good one!',
    'A gift. And what does it buy? ...Kidding. Mostly.',
    'Kindness returns tenfold.',
    'For... me? Thank you.',
  ),
  bribeRefuse: L(
    "Keep your coin. I'm not for sale.",
    'You mistake me for a merchant of favors.',
    'You trying to BUY me?!',
    'Too much, too soon. Makes a person wonder.',
    'Silver stains the hand.',
    "I can't take that. It wouldn't be right.",
  ),
  reportAck: L(
    "I'll deal with it.",
    'The watch thanks you. It will be answered.',
    "They did WHAT? They're finished!",
    'Interesting. Leave it with me.',
    'Justice will be done, under Heaven.',
    "Oh! I'll- I'll tell the others right away.",
  ),
  notWatch: L(
    "I'm no guard. Tell the watch.",
    'That is a matter for the watch, not for me.',
    'Why tell ME? Go find a guard!',
    "Wrong ears. The watch pays for that sort of thing; I don't.",
    'Lay it before the watch; I can only pray.',
    "I- I'm not a guard. You should tell the Captain.",
  ),
  guarded: L(
    'Not telling you that.',
    'That is not mine to share. Not with you, not yet.',
    'Earn it first!',
    "That one has a price, and you haven't paid it.",
    'I gave my word. Ask again when I know your heart.',
    "I... I shouldn't say. Sorry.",
  ),
  dontKnow: L('No idea.', 'There, I fear, I cannot enlighten you.', 'How should I know?', "For once, I've heard nothing.", 'That is hidden from me.', "I don't know. Sorry."),
  welcome: L(
    "Don't mention it.",
    'It was nothing, but I thank you for saying so.',
    'Ha! Anytime!',
    'Remember it when I come asking.',
    'Thank Heaven, not me.',
    'Oh! It was nothing, really.',
  ),
  forgive: L(
    "Fine. It's forgotten.",
    'Let it be water under the bridge.',
    'Tch. Fine. But only once!',
    'Forgiven. Not forgotten. But forgiven.',
    'To forgive is the higher road.',
    "It's okay. Really.",
  ),
  duelWon: L('Stay down.', 'Honor is satisfied.', "HA! Who's next?!", 'Lesson delivered. Invoice to follow.', 'Heaven has judged.', 'I... I won?'),
  // ------------------------------------------------------------ openers (NPC initiates)
  i_chat: L("How's the work?", 'And how fares your day?', "Oi! What's new with you?", 'So. How are we, really?', 'Peace on you. Are you well?', 'H-hello. How are you?'),
  i_news: L('Heard anything?', 'Pray, what news stirs the village?', "Come on, what's the word?", "Tell me something I shouldn't know.", 'What tidings, friend?', 'Um... is there any news?'),
  i_gossip: L('Listen:', 'You did not hear it from me, but', "You won't believe this!", 'A little bird sang to me:', 'I say this with sorrow:', 'I, um, heard something...'),
  i_flatter: L(
    'Have to say it: {x}. Best around.',
    'The lanterns dim beside {x}.',
    'Hey! Nobody matches {x}. Nobody!',
    "I've been admiring {x}. Purely as business, of course.",
    'Heaven took its time over {x}.',
    'I... I really like {x}.',
  ),
  i_court: L(
    'Got you something. Because.',
    'A trifle, unworthy of you. Yet I could not come empty-handed.',
    "Here! Saw it, thought of you. Don't make it weird!",
    'A small investment in your good opinion.',
    'A humble gift, gladly given.',
    'I, um... this is for you.',
  ),
  i_gift: L('Here. Had a spare.', 'A token between friends.', "Catch! It's yours.", 'No strings. Well, thin ones.', 'Share my good fortune.', 'I made too much. Please have some.'),
  i_confess: L(
    'I love you. There.',
    'I can no longer keep my heart behind my teeth: it is yours.',
    'I love you, all right?! There, I said it!',
    "I've run the sums a hundred ways. They all come out as you.",
    'Before Heaven: I love you.',
    'I... I think I love you.',
  ),
  i_kiss: L('Come here.', 'May I?', 'Stop talking.', 'Hold still.', 'Forgive me this.', 'C-can I...?'),
  i_propose: L(
    'Marry me.',
    'Will you walk the rest of the road as my spouse?',
    'Marry me! Say yes!',
    "Let's make it official. And inconvenient to undo.",
    'Before Heaven and the ancestors: be my spouse.',
    'W-would you... marry me?',
  ),
  i_mock: L(
    "Everyone sees {x}. I'm just saying it.",
    'One hardly knows where to begin. Let us begin with {x}.',
    'Ha! Look at {x}! Pathetic!',
    'Shall we discuss {x}? Everyone else does.',
    'Heaven weeps at {x}.',
    'Y-you... everyone laughs at {x}!',
  ),
  i_challenge: L(
    'You and me. Outside.',
    'I demand satisfaction.',
    'Fight me, coward!',
    "Let's settle this where talk is cheap.",
    'Heaven will judge between us. With fists.',
    'I... I challenge you!',
  ),
  i_feud: L(
    "We're done. From now on, enemies.",
    'Let the village witness: there is a feud between us.',
    "I swear I'll ruin you!",
    "Consider this notice. I'm coming for everything.",
    'Heaven judge between us; I am your enemy.',
    "I... I hate you! I'll never forgive you!",
  ),
  i_thank: L(
    'You did right by me. Thanks.',
    'I am in your debt, and glad to be.',
    "You're all right, you know that? Thanks!",
    "I don't forget a good turn. Rarely get the chance.",
    'Heaven sent you. Thank you.',
    'Th-thank you. Truly.',
  ),
  i_apology: L(
    'I was wrong. Sorry.',
    'I behaved unworthily; forgive me.',
    'Look, I was out of line, all right?!',
    "I misjudged. It won't happen twice.",
    'I have wronged you and I repent it.',
    "I'm so sorry. I'm so, so sorry.",
  ),
  i_favor: L(
    'Need a hand. You in?',
    'Might I impose upon your kindness?',
    'Help me out, will you?',
    "A small favor. I'll make it worth your while.",
    'Would you lend your strength to a good work?',
    'Could you... maybe help me?',
  ),
  i_debt: L(
    'You owe me. Pay up.',
    'I regret to recall a small matter between us.',
    'Remember what you owe me? Now!',
    "About that favor. The bill's come due.",
    'A debt unpaid weighs on the soul. Yours.',
    "Um... you said you'd pay me back?",
  ),
  i_report: L(
    'Crime to report:',
    'I must lay a grave matter before the watch:',
    'Arrest somebody! Listen:',
    'The watch might care to know:',
    'My conscience compels me:',
    'I, um, saw something bad...',
  ),
} satisfies Record<string, Lines>;

export type LineKey = keyof typeof LINES;

/** Pick a line for a voice. `salt` varies the pick deterministically. */
export function say(voice: VoiceId, key: LineKey, salt: number, x?: string): string {
  const entry: string | string[] = LINES[key][voice];
  const line = typeof entry === 'string' ? entry : entry[hash32(salt, key.length, voice.length) % entry.length];
  return x === undefined ? line : line.split('{x}').join(x);
}

export const FLATTER_FRAGMENT: Record<FlatterTarget, string> = {
  skill: 'your skill',
  looks: 'your eyes',
  wit: 'your wit',
  honor: 'your honor',
  craft: 'your craft',
};

export const MOCK_FRAGMENT: Record<MockTarget, string> = {
  weakness: 'those twig arms of yours',
  defeat: 'the beating you took',
  greed: 'your grasping fingers',
  cowardice: 'your yellow belly',
  lineage: 'the gutter you were whelped in',
};

export const MOCK_NOUN: Record<MockTarget, string> = {
  weakness: 'weakness',
  defeat: 'past defeat',
  greed: 'greed',
  cowardice: 'cowardice',
  lineage: 'lineage',
};

export const MOVE_PHRASE: Record<EscalateMove, string> = {
  touch: "reached for {n}'s hand",
  hug: 'pulled {n} into a hug',
  kiss: 'leaned in to kiss {n}',
  confess: 'confessed love to {n}',
};

export const VOICE_BLURB: Record<VoiceId, string> = {
  blunt: 'Blunt: few words, no varnish',
  courtly: 'Courtly: silk over steel',
  hothead: 'Hothead: shouts first, thinks never',
  sly: 'Sly: everything has a price',
  pious: 'Pious: Heaven is always watching',
  shy: 'Shy: stammers, blushes, means it',
};
