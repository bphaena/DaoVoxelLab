/**
 * Six personality voices. Every line is one short beat: the mechanics ride alongside as
 * badges, so the words never have to explain themselves.
 *
 * {x} = the thing being praised or mocked ("your craft", "your yellow belly").
 */

import { hash32 } from './rng';
import type { EscalateMove, FlatterTarget, MockTarget, TownWords, VoiceId, WantId } from './types';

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
  mend_it: L(
    "Mend it and I'll owe you.",
    'Restore it, and you may count me among your debtors.',
    "Fix it and I'll carry you round the square on my back!",
    "Mend it, and I'll remember it at a very good rate.",
    'Mend it, and your name goes into my prayers.',
    "If you could mend it, I'd… I'd bake you something. I'd do anything.",
  ),
  proof: L("Here's how I know:", 'I have it on the strongest ground, for', "And I can prove it, because", 'The clincher, if you want it, is that', 'I believe it because', "I'm sure of it, because"),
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
  // ------------------------------------------------------------ what matters right now
  // {x} = a person or a fact, filled in as clickable links by legoTalk.
  hush: L(
    'Not now. {x} is standing right there.',
    'Softly, I beg you: {x} is within earshot.',
    'Not with {x} breathing down my neck!',
    'Lower your voice. {x} has long ears.',
    'Hush. {x} is near, and I will not feed that quarrel.',
    'N-not here... {x} is right there.',
  ),
  hush_secret: L(
    'Keep your voice down. {x} is right there, and I know things about that one.',
    'Softly. {x} is listening, and I hold something of theirs best left unspoken.',
    'Shh! {x} is right there, and what I know would start a fire!',
    'Lower your voice. {x} is in earshot, and what I know about them is worth more unsaid.',
    'Hush. {x} stands near, and I carry a thing about them I must not let slip.',
    'Um... {x} can hear us. I know something about them. N-not here.',
  ),
  aside: L(
    'Pull me aside and ask again.',
    'Draw me aside, and ask again.',
    'Get me alone and ask me then!',
    'Ask me again somewhere quieter.',
    'Ask me again in private.',
    'M-maybe ask me when we are alone?',
  ),
  // "Why?" after a fact: {x} is the reason on record (a clause that reads after "because", or the fact behind it).
  why_because: L(
    ['Because {x}.', 'Simple enough: {x}.'],
    ['The reason, as I understand it, is that {x}.', 'If you would have the cause of it: {x}.'],
    ['Why? Because {x}, that is why!', "I'll tell you why: {x}!"],
    ['Follow the thread back and you find that {x}.', 'Nothing happens for nothing: {x}.'],
    ['Nothing comes unsown. It was because {x}.', 'Heaven keeps the whole account. The part I know is that {x}.'],
    ['I, um, I think it was because {x}.', "It's because {x}... or so I understand."],
  ),
  // What has kept an old grievance alive: {x} reads after "since then,".
  why_since: L(
    'And lately, {x}.',
    'Nor has it been helped of late, for {x}.',
    'And now {x}, on top of it!',
    'And it has had fresh fuel: {x}.',
    'And the wound was opened again when {x}.',
    'And, um, more lately {x}.',
  ),
  why_unknown: L(
    'Nobody told me why.',
    'The reason, I regret, was never given to me.',
    'How should I know why? It happened!',
    "The why of it I haven't managed to learn. Yet.",
    'The cause of it is hidden from me.',
    "I don't know why. Nobody said.",
  ),
  // They know what happened and not what lay behind it: {x} is whoever set it in motion.
  why_ask_actor: L(
    'No idea what sparked it — ask {x} yourself.',
    'What lay behind it I cannot say; {x} is the one to ask.',
    "How should I know what started it? Go and ask {x}!",
    'The why of it is not mine to sell. {x} could tell you, if so minded.',
    'What moved it is known to Heaven, and to {x}. Ask there.',
    "I, um, I don't know what started it. Maybe ask {x}?",
  ),
  withheld: L(
    'I have something. Not with {x} listening.',
    'There is a thing worth telling, though not while {x} can hear.',
    "Oh, I've got news! Not in front of {x}, though!",
    'I have a morsel for you. It keeps until {x} is out of earshot.',
    'I know a thing, and I will not speak it before {x}.',
    'I, um, heard something. But {x} is right there.',
  ),
  vent_blame: L(
    'You have nerve, asking. {x}.',
    'You ask that of me? {x}. I have not forgotten.',
    'How do you THINK I am?! {x}!',
    "Oh, I'm keeping accounts. {x}. That one is on yours.",
    'Heaven saw it, and so did I. {x}.',
    'I... I know what happened. {x}.',
  ),
  vent_thanks: L(
    'Better, since {x}.',
    'Much the better, now that {x}. I do not forget it.',
    'Ha! Never better! {x}!',
    'In your debt, irritatingly, since {x}.',
    'Heaven sent you. {x}, and I gave thanks for it.',
    'B-better. Because {x}.',
  ),
  crisis_bad: L(
    'Rattled. {x}.',
    'Shaken, I confess. {x}.',
    'Furious! {x}!',
    'Counting the cost. {x}.',
    'Troubled in spirit. {x}.',
    'S-scared, honestly. {x}.',
  ),
  crisis_good: L(
    'Better than I was. {x}.',
    'Heartened, truly. {x}.',
    'Ha! Have you heard? {x}!',
    'Pleasantly surprised. {x}.',
    'Giving thanks. {x}.',
    'A bit braver today. {x}.',
  ),
  drama_need: L(
    'Not good. {x}.',
    'I have known better days. {x}.',
    "How am I? {x}! That's how!",
    'Bleeding coin. {x}.',
    'Heaven tests me. {x}.',
    'N-not great. {x}.',
  ),
  drama_rival: L(
    "I'd be fine if {x} kept out of my way.",
    'Well enough, were it not for {x}.',
    "I'll be better once {x} eats those words!",
    'Watching {x}. Somebody has to.',
    'I am praying for patience with {x}. It is slow in coming.',
    'I... I keep running into {x}. It is not going well.',
  ),
  drama_love: L(
    'Good. {x} has something to do with it.',
    'Absurdly well. I blame {x} entirely.',
    'Never better! Ask {x} why!',
    "Distracted. {x} is bad for business and I don't even mind.",
    'Blessed. Heaven sent me {x}.',
    "H-happy. It's {x}. Don't tell anyone.",
  ),
  drama_crush: L(
    "Can't keep my mind on the work. Blame {x}.",
    'Distracted, I confess. {x} has rather taken up residence in my thoughts.',
    "Ugh! I can't stop thinking about {x}, all right?!",
    "I've a weakness, and its name is {x}. That stays between us.",
    'My prayers wander lately. Toward {x}, if you must know.',
    'I... um. I keep thinking about {x}. Please say nothing.',
  ),
  drama_smitten: L(
    'Better, now.',
    'Improved immeasurably within the last moment.',
    "Fine! ...Better now you're here. Shut up.",
    'Suddenly, much better. Funny, that.',
    'Glad. Heaven keeps putting you in my path.',
    'B-better now. I mean. Hello.',
  ),
  drama_grief: L(
    'Getting by. The house is too quiet without {x}.',
    'One endures. I still set a place for {x}.',
    'How do you think? {x} is gone and nobody will say the name!',
    'I keep the accounts and avoid the quiet. {x} left a great deal of quiet.',
    'I burn incense for {x} each dawn. It is all the peace I have.',
    'I... I still miss {x}.',
  ),
  quiet_good: L(
    ['Good. No complaints.', 'Fine day. Fine work.'],
    ['Uncommonly well, thank you.', 'In excellent spirits, and it shows, I fear.'],
    ['Great! Best I have felt all season!', "Ha! Couldn't be better!"],
    ['Very well. Suspiciously well.', 'Fortune is smiling. I am counting her teeth.'],
    ['Heaven is generous this week.', 'My cup is full, and I am grateful.'],
    ['G-good, actually. Really good.', "I'm happy today. Is that odd?"],
  ),
  quiet_low: L(
    ['Tired. It passes.', 'Seen better weeks.'],
    ['A touch worn, though one hides it well.', 'Out of sorts, if I am honest.'],
    ["Rotten! Don't ask!", 'In a foul mood, since you ask!'],
    ['Out of pocket and out of patience.', "I've had better runs of luck."],
    ['My heart is heavy. It will lift.', 'Heaven sends lean days too.'],
    ['N-not my best week.', 'A bit low. Sorry.'],
  ),
  want_lead: L(
    "What I'm after?",
    'And if I am permitted a wish?',
    'Know what I want?',
    'What am I angling for?',
    'What do I pray for?',
    'What I hope for? Um.',
  ),
  news_known: L(
    'You know the news already.',
    'Nothing you have not already had from me.',
    'I told you already! Were you listening?!',
    'Nothing new since I last opened my mouth.',
    'Only what I have already told you.',
    'J-just what I said before.',
  ),
  news_quiet: L(
    ['Nothing new.', 'Quiet week.'],
    ['The village is mercifully dull this week.', 'Nothing worth your ear, I fear.'],
    ['Nothing! Dead boring around here!', 'Not a thing. Somebody do something!'],
    ["For once, I've heard nothing.", 'Slow week for secrets.'],
    ['All is still. I do not complain.', 'No tidings, and I am glad of it.'],
    ['N-nothing I know of.', "I haven't heard anything. Sorry."],
  ),
} satisfies Record<string, Lines>;

export type LineKey = keyof typeof LINES;

/** Pick a line for a voice. `salt` varies the pick deterministically. */
export function say(voice: VoiceId, key: LineKey, salt: number, x?: string): string {
  const entry: string | string[] = LINES[key][voice];
  const line = typeof entry === 'string' ? entry : entry[hash32(salt, key.length, voice.length) % entry.length];
  return x === undefined ? line : line.split('{x}').join(x);
}

/**
 * A spoken line in this town's own words. Every line in the engine is written once, in stock
 * wording; a town whose spec carries `words.say` swaps the stock phrases for its own ("the
 * Elder" -> "the Forge-Matron"). A town without any says the line as written.
 */
export function inTownWords(words: TownWords | undefined, line: string): string {
  const swaps = words ? words.say : undefined;
  if (!swaps) return line;
  let out = line;
  for (let i = 0; i < swaps.length; i++) {
    if (out.indexOf(swaps[i][0]) >= 0) out = out.split(swaps[i][0]).join(swaps[i][1]);
  }
  return out;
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

// ---------------------------------------------------------------- role-aware wants

/**
 * A want is a drive ("status", "peace"); how someone words it depends on where they stand.
 * The Chief does not long for "a seat nearer the Elder": the Chief IS the Elder.
 */
export const ROLE_CLASSES = ['chief', 'official', 'captain', 'guard', 'innkeeper', 'crafter', 'land', 'trader', 'wanderer', 'common'] as const;
export type RoleClass = (typeof ROLE_CLASSES)[number];

const ROLE_WORDS: [RoleClass, string[]][] = [
  ['chief', ['chief', 'elder', 'headman', 'magistrate']],
  ['captain', ['captain']],
  ['guard', ['guard', 'watchman', 'soldier']],
  ['official', ['scribe', 'steward', 'clerk']],
  ['innkeeper', ['innkeeper', 'taverner']],
  ['crafter', ['baker', 'smith', 'builder', 'weaver', 'potter', 'carpenter', 'herbalist', 'mason']],
  ['land', ['farmer', 'woodcutter', 'miner', 'fisher', 'ferryman', 'hunter', 'herder']],
  ['trader', ['peddler', 'merchant', 'trader']],
  ['wanderer', ['cultivator', 'wanderer', 'pilgrim']],
];

/** Which world a role lives in. Unknown roles are 'common'. */
export function roleClassOf(role: string, isGuard = false): RoleClass {
  const r = role.toLowerCase();
  for (let i = 0; i < ROLE_WORDS.length; i++) {
    const words = ROLE_WORDS[i][1];
    for (let j = 0; j < words.length; j++) if (r.indexOf(words[j]) >= 0) return ROLE_WORDS[i][0];
  }
  return isGuard ? 'guard' : 'common';
}

/** `common` is the fallback; any role class may override it with a line from its own world. */
export const WANT_LINES: Record<WantId, { common: string } & Partial<Record<RoleClass, string>>> = {
  wealth: {
    common: 'Coin. Enough that I never count it again.',
    chief: 'A treasury that outlasts three bad harvests.',
    official: 'Ledgers that balance in my favor, for once.',
    captain: 'A watch that is paid on time and armed properly.',
    guard: "Pay that matches the risk. It doesn't.",
    innkeeper: 'Every bed let and every cup paid for.',
    crafter: 'Orders stacked past the door, and paid in advance.',
    land: 'One fat season, sold at a fair price.',
    trader: 'To buy cheap here and sell dear three valleys over.',
  },
  safety: {
    common: 'A quiet life, and that cave sealed shut.',
    chief: 'Every door in this village still standing come spring.',
    captain: 'That cave sealed, and no new name cut into the watch-stone.',
    guard: 'Quiet nights on the wall, and every one of us walking home.',
    innkeeper: 'A common room where nobody draws steel.',
    land: 'To do my work without watching the tree line.',
  },
  glory: {
    common: 'A name they still say when I am dust.',
    chief: 'To be the one they measure the next chiefs against.',
    captain: 'A watch so feared the raiders choose another valley.',
    guard: 'One deed at the gate worth a song.',
    crafter: 'My mark on work they keep for a hundred years.',
    land: "To do one thing bigger than my day's work.",
  },
  love: {
    common: 'Someone to walk home to.',
    chief: 'Someone who sees me, and not the seal of office.',
    captain: 'Someone who is not afraid of the uniform.',
    guard: 'Someone waiting up when the night watch ends.',
    innkeeper: 'Someone who stays after the last cup, and not for the wine.',
  },
  status: {
    common: 'A seat nearer the Elder than the door.',
    chief: 'To hand this office on higher than I found it.',
    official: 'To be the voice the Elder listens to first.',
    captain: 'A seat at the council table, not a post outside it.',
    guard: "A captain's knot on my shoulder.",
    innkeeper: 'The best table in the valley, and everyone knowing it is mine.',
    crafter: 'To be the name they send for from the next valley.',
    land: 'To be asked my opinion before things are decided, for once.',
  },
  justice: {
    common: 'To see the crooked made straight.',
    chief: 'To judge fairly, even when it costs me friends.',
    captain: 'Every crime in this village answered for. Every one.',
    guard: 'To catch the guilty one, not the handy one.',
  },
  knowledge: {
    common: 'To know what the old scrolls are hiding.',
    chief: 'To learn what the last chief took to the grave.',
    official: 'To read what was scraped off the old records.',
    captain: 'To know what is in that cave before it comes to us.',
    guard: 'To know what really comes out of that cave at night.',
    innkeeper: "To know every traveller's business before they finish their soup.",
    crafter: "To learn the old masters' tricks before they are lost.",
  },
  family: {
    common: 'My kin fed, close, and proud of me.',
    chief: 'This whole village is my household. I want it fed.',
    captain: 'Every one of my guards home to their own table.',
    guard: 'My kin asleep and safe behind the wall I stand on.',
  },
  peace: {
    common: 'No quarrels. Is that so much to ask?',
    chief: 'To hold this village together when trouble comes.',
    captain: 'A whole season without the alarm bell.',
    guard: 'A watch with nothing to report.',
    innkeeper: 'One evening without a brawl over the dice.',
  },
  revenge: {
    common: 'To see a certain someone brought low.',
    chief: 'To outlast those who said I would fail this village.',
    captain: 'To put one particular face behind bars.',
    guard: 'To put one particular face behind bars.',
  },
  craft: {
    common: 'To make one perfect thing before I die.',
    chief: 'To see the granary full before winter.',
    official: 'A record so clean no one can ever dispute it.',
    captain: 'To drill this watch until it moves as one.',
    guard: 'A spear-form with no opening in it.',
    innkeeper: 'A broth people cross the mountain for.',
    land: 'Honest work, done so well it needs no second look.',
  },
  freedom: {
    common: 'The open road, and no one to answer to.',
    chief: 'One day, to set down the seal and go fishing.',
    captain: 'To hang up the sword with a clear conscience.',
    guard: 'A day that is mine, with no bell to answer.',
    innkeeper: 'To lock this door one morning and not look back.',
    crafter: 'To make what I like, not what is ordered.',
    land: 'To sell up and see what is past the mountain.',
  },
};

/**
 * A beat of ordinary working life, for when someone is asked how they are a second time and
 * nothing is wrong: the same small talk, but from inside their own trade.
 */
export const DAY_LINES: Record<RoleClass, string[]> = {
  chief: ['Three petitions before noon, and two of them about the same goat.', 'The council sat late again. We agreed on the date of the next sitting.'],
  official: ['The tallies are done and nobody thanked me for it.', 'Ink on my sleeve, and the harvest count still off by a sack.'],
  captain: ['Drilled the watch at dawn. They hate me a little more, and stand a little straighter.', 'Walked the wall twice. One loose stone, no raiders.'],
  guard: ['Quiet watch. I never trust a quiet watch.', 'Stood my post since dawn. My feet have filed a complaint.'],
  innkeeper: ['Full house last night, and nobody broke a chair.', 'The stew is on and the gossip is fresh.'],
  crafter: ['The work is going right, for once.', 'Three orders waiting and only two hands.'],
  land: ['The weather holds, so the work gets done.', 'Up before the sun, same as yesterday.'],
  trader: ['Sold little, haggled much.', 'The road was kind and the buyers were not.'],
  wanderer: ['The road has been long.', 'Another valley, another sky.'],
  common: ['The day goes as days do.', 'Nothing worth a song.'],
};

/** How this kind of person words this want. */
export function wantLine(role: RoleClass, want: WantId): string {
  return WANT_LINES[want][role] ?? WANT_LINES[want].common;
}

/**
 * Phrases a role may never say about its own wants: they would talk about their own office as
 * if it belonged to someone else, or wish for a life their post rules out.
 */
export const ROLE_FORBIDDEN: Record<RoleClass, string[]> = {
  chief: ['the Elder', 'the Chief', 'nearer', 'asked my opinion', 'quiet life', 'no one to answer to', 'open road'],
  captain: ['the Captain', "captain's knot", 'quiet life', 'no one to answer to', 'open road'],
  guard: ['quiet life', 'no one to answer to', 'open road'],
  official: ['the Scribe', 'the Steward'],
  innkeeper: ['the innkeeper', 'open road'],
  crafter: [],
  land: [],
  trader: [],
  wanderer: [],
  common: [],
};

/**
 * Role / want-line contradictions for one person ([] when clean). Unit-tested across the
 * authored casts and generated villagers, exactly like findContradictions for sliders.
 */
export function roleLineIssues(p: { name: string; role: string; isGuard: boolean; status: number; wants: WantId[] }): string[] {
  const out: string[] = [];
  const rc = roleClassOf(p.role, p.isGuard);
  if (p.isGuard && rc !== 'guard' && rc !== 'captain') out.push(`${p.name}: a guard whose role "${p.role}" reads as ${rc}`);
  const banned = ROLE_FORBIDDEN[rc];
  for (let i = 0; i < p.wants.length; i++) {
    const line = wantLine(rc, p.wants[i]);
    if (line.length === 0) out.push(`${p.name}: no line for ${p.wants[i]}`);
    for (let j = 0; j < banned.length; j++) {
      if (line.indexOf(banned[j]) >= 0) out.push(`${p.name} (${p.role}) would say "${line}": a ${rc} cannot say "${banned[j]}"`);
    }
    // Whoever already sits at the top of the village cannot wish to climb toward the top.
    if (p.status >= 90 && line.indexOf('nearer') >= 0) out.push(`${p.name} (status ${p.status}) would say "${line}"`);
  }
  const days = DAY_LINES[rc];
  for (let i = 0; i < days.length; i++) {
    for (let j = 0; j < banned.length; j++) {
      if (days[i].indexOf(banned[j]) >= 0) out.push(`${p.name} (${p.role}) would say "${days[i]}": a ${rc} cannot say "${banned[j]}"`);
    }
  }
  return out;
}
