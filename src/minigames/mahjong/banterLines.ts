/**
 * What gets said over the tiles, in the six voices of src/social. One short beat per line.
 *
 * {n} = the person being spoken to, by their short name (always safe to use as "..., {n}.")
 * {t} = the tile in question ("3 Bamboo")
 */
import type { VoiceId } from '../../social/types';

export type Cue =
  /** A new hand is dealt. */
  | 'start'
  /** I called a Pong / Kong / Chow on {n}'s tile. */
  | 'pong' | 'kong' | 'chow'
  /** Someone else took the tile I threw. */
  | 'taken'
  /** I won: off {n}'s discard, by my own draw, or with a hand people will talk about. */
  | 'win' | 'selfDraw' | 'bigWin'
  /** I threw the tile that won it for {n}. */
  | 'dealtIn' | 'dealtInBig'
  /** Someone else won big, and not off me. */
  | 'awe'
  /** The hand ended and I was one tile away. */
  | 'closeCall'
  | 'wallLow' | 'drawGame'
  /** I am one tile away and cannot keep it off my face (or am pretending). */
  | 'tell'
  | 'broke'
  /** Asked for news and not sharing. */
  | 'noNews'
  /** {n} is taking for ever. */
  | 'waiting'
  /** A long quiet stretch. */
  | 'quiet';

type Lines = Record<VoiceId, readonly string[]>;

export const BANTER: Record<Cue, Lines> = {
  start: {
    blunt: ['Tiles up. Coin out. Mouths shut.', 'Deal. I open early tomorrow.', 'Right. Whose wall is crooked? Fix it.'],
    courtly: ['Fortune favor us all. Though not, I hope, equally.', 'After you. I insist on losing politely, if at all.', 'A fresh wall. How full of promise it looks.'],
    hothead: ['This is the one. I can FEEL it!', 'New hand, new me. Pay up in advance if you like!', 'Shuffle louder, let the bad luck hear us coming!'],
    sly: ['Same tiles, new lies. Shall we?', 'I do love this part. Everyone still thinks they can win.', 'Mind your sleeves, everyone. I am minding mine.'],
    pious: ['May the tiles fall as they should, and my temper hold.', 'I offer this first draw to the ancestors. They owe me one.', 'Greed is a snare. That said, what are we playing for?'],
    shy: ['Um. Is it my wall? Sorry. Nice wall, everyone.', "I'll try to be quicker this time. I promise.", 'Oh, good tiles! I mean... tiles. Just tiles.'],
  },
  pong: {
    blunt: ['Pong. Mine.', "Pong. You weren't using it.", 'Pong. Hands off.'],
    courtly: ['Pong. Your generosity shames me, {n}.', 'I shall relieve you of that. Pong.', 'Pong, with my compliments to the giver.'],
    hothead: ['PONG! Hahaha, give it here!', 'Pong! Pong pong PONG!', "That's mine! It was always mine! Pong!"],
    sly: ['Pong. I was wondering when you would let go of that, {n}.', 'Oh, {n}. For me? Pong.', 'Pong. Do keep throwing with your heart like that.'],
    pious: ['Pong. Heaven provides, by way of {n}.', 'I had only to be patient. Pong.', 'Pong. I will light a stick of incense for that one.'],
    shy: ['Um... p-pong? If nobody minds.', 'Pong. Sorry! Sorry, {n}.', 'Oh! That one! Pong. I said it, I actually said it.'],
  },
  kong: {
    blunt: ['Kong. Count them.', 'Kong. All four. Go home.', 'Kong. Heavy, that.'],
    courtly: ['Kong. A full set, as etiquette demands.', 'All four, and all most welcome. Kong.', 'Kong. Forgive the noise. It is an occasion.'],
    hothead: ['KONG! Feel the table shake!', 'FOUR of them! KONG! Who wants to cry first?', "Kong! Don't blink, there's another tile coming!"],
    sly: ['Kong. You were all so worried about where the fourth one was.', 'Kong. And now I draw again. What a cruel little rule.', 'Four little secrets, laid on the table. Kong.'],
    pious: ['Kong. Four pillars, as in the temple.', 'Kong. I did not ask for this. I did hint.', 'Four together. It is written. Kong.'],
    shy: ["Is this a... it is! Kong! Oh, everyone's looking.", 'K-kong. I had them this whole time and nearly forgot.', 'Um, I have all four. Is that allowed? Kong.'],
  },
  chow: {
    blunt: ['Chow. That fits.', 'Chow. Obliged.', 'Chow. Move along.'],
    courtly: ['Chow. How thoughtfully you feed your neighbors.', 'A modest Chow. I do not wish to seem hungry.', 'Chow. It slots in as if carved for it.'],
    hothead: ['Chow! Keep them coming!', "Chow! I'm on a roll here!", 'Chow! Sit upstream of me and starve, {n}!'],
    sly: ['Chow. You read me like a book, {n}. Upside down.', 'Chow. A small bite. Hardly worth noticing.', "I'll take that off your hands. Chow."],
    pious: ['Chow. Daily bread, gratefully received.', 'Chow. Small blessings are still blessings.', 'One, two, three, like steps to the shrine. Chow.'],
    shy: ['Chow? I think it goes there. Yes. Chow.', 'Oh, that helps. Thank you, {n}. Chow.', "Chow. I've been hoping for that one."],
  },
  taken: {
    blunt: ['Knew it. Threw it anyway.', 'Hm. Should have burned that one.', 'Fine. Choke on it.'],
    courtly: ['By all means. It was cluttering my hand.', 'I see I have been hosting the wrong guest.', 'You are welcome. I think.'],
    hothead: ['Oi! I was coming back for that!', 'Thief! Legal thief, but STILL!', 'Every time! Every single time I throw one!'],
    sly: ['Take it. Then wonder why I let you.', 'Careful, {n}. That one was bait.', 'Interesting. So that is what you are building.'],
    pious: ['To give is better than to keep. I am told.', 'May it bring you joy. A modest amount of joy.', 'I release it. Mostly. No, I release it.'],
    shy: ['Oh. You wanted that? I should have guessed.', 'S-sure. I had a feeling about that one.', 'I almost kept it! I always almost keep it.'],
  },
  win: {
    blunt: ["Hu. That's me done.", 'Hu. Pay.', 'Hu. Thanks for that, {n}.'],
    courtly: ['Hu. I would apologize, {n}, but I am enjoying it.', 'And there we are. Hu. Beautifully thrown, {n}.', 'Hu. Let us call it a loan you will never see again.'],
    hothead: ['HU! HU HU HU! Coin on the table!', "Hu! In your FACE, {n}! ...Good throw, though.", "THAT'S the one! HU! I called it! Did I not call it?"],
    sly: ['Hu. You held that tile three turns, {n}. I counted.', 'Oh, {n}, you shouldn\'t have. Hu.', 'Hu. I have been waiting on that one since the tea was hot.'],
    pious: ['Hu. The patient reed outlasts the storm.', 'Hu. I take no pleasure in this. Well. A little.', 'It came when it was meant to. Hu, {n}.'],
    shy: ['Hu? Hu! I checked it four times!', "I... I think I win? {n}, I'm so sorry. Hu!", 'Hu! Oh, my hands are shaking.'],
  },
  selfDraw: {
    blunt: ["Drew it myself. Everybody pays.", 'Hu. My own hand. All of you, coin.', 'There it is. Hu. Three purses, please.'],
    courtly: ['The wall itself has spoken for me. Hu.', 'Self-drawn. I could not possibly blame any one of you.', 'Hu. How democratic: you may all pay.'],
    hothead: ['DREW IT MYSELF! Did you SEE that?!', 'HU! Off the wall! With my own two hands!', 'Hahaha! All three of you! PAY! PAY! PAY!'],
    sly: ['Hu. You were all so careful. It did not matter a bit.', "Don't get up. I found it myself. Hu.", 'Hu. The wall likes me. It hears things.'],
    pious: ['Hu. The heavens put it straight into my palm.', 'I drew, I looked, I was humbled. Hu.', 'Hu. None of you erred. It was simply my turn to be blessed.'],
    shy: ["Oh! It's... that's the one! I drew it! Hu!", "Hu! Nobody even had to feel bad this time!", 'I drew it myself. Can someone check? Hu!'],
  },
  bigWin: {
    blunt: ["Look at that. That's a hand.", "Hu. Count it twice. I'll wait.", 'Been building that all night. Hu.'],
    courtly: ['Hu. I believe the custom is a stunned silence. Thank you.', 'One plays forty years for a hand like this. Hu.', 'Pray admire it before you pay for it.'],
    hothead: ['LOOK AT IT! SOMEBODY PAINT IT! HU!', "I'M A GENIUS! Drinks on... no, drinks on YOU! HU!", 'They will SING about this hand! Hu! HU!'],
    sly: ['Hu. And you all thought I was having a quiet night.', 'Did nobody wonder why I was smiling? Hu.', "Hu. I'd say it was luck, but you would believe me."],
    pious: ['Hu. I shall need to do a great deal of penance for this.', 'Heaven overflows the cup! Hu!', 'Hu. Let no one say virtue does not pay.'],
    shy: ["Is that... is that a lot? It looks like a lot. Hu!", "I didn't want to say anything, but... Hu. Look.", "I think I'm going to faint. Hu. Somebody hold my tea."],
  },
  dealtIn: {
    blunt: ['Damn.', 'My tile. My fault. Here.', 'Should have kept my hand shut.'],
    courtly: ['Ah. I seem to have gift-wrapped it.', 'A generous error. Do not get used to it, {n}.', 'I could not have placed it better had I tried.'],
    hothead: ['NO! No no no, give me that back!', 'You were waiting on THAT?! Who waits on THAT?!', "One tile! I kept the wrong ONE TILE!"],
    sly: ['Well played. I shall remember it. Fondly, of course.', 'I knew it was that or the other. I do hate a coin toss.', 'Enjoy it, {n}. I only lend.'],
    pious: ['Let go, they say. So I let go. Of the wrong one.', 'A lesson. An expensive little lesson.', 'I had a bad feeling, and I ignored it. Typical of sin.'],
    shy: ["I knew it! I knew it and I threw it anyway!", 'Oh no. Was that mine? That was mine.', "It's all right. I'm all right. How much was it?"],
  },
  dealtInBig: {
    blunt: ["That was a month's nails.", '...I need a drink.', 'Take it. Take it before I count it.'],
    courtly: ['I shall be dining on plain rice until spring, it seems.', 'Magnificent. I say that through my teeth.', 'My purse and I would like a moment alone.'],
    hothead: ['THAT MUCH?! For ONE TILE?!', "I'm flipping this table! ...Somebody stop me flipping this table!", "Again! Deal again! I'm getting that back TONIGHT!"],
    sly: ['Remarkable. Let me see your sleeves, {n}.', "I've been robbed by professionals who took less.", 'Ouch. I believe that is what honest people feel like.'],
    pious: ['Wealth is dust. That was a great deal of dust.', 'The ancestors just looked away. I felt it.', 'I am calm. I am a still pond. That was my roof money.'],
    shy: ['Th-that was my whole week.', 'Can I... can I pay you slowly?', "I'm fine. My ears are just ringing."],
  },
  awe: {
    blunt: ['Hah. Now that I respect.', "Glad I didn't throw it.", "That's a hand and a half."],
    courtly: ['Exquisite. I am almost sorry to see it dismantled.', 'We shall all pretend we saw it coming.', 'Someone should write that one in the village record.'],
    hothead: ['WHOA! Did you see that?! Did you SEE it?!', "That's not a hand, that's an ambush!", 'I had NOTHING and I am still sweating!'],
    sly: ['Note to self: never sit downstream of {n} again.', 'And there I was, watching the wrong face.', 'Beautiful. Check the wall, somebody. No reason.'],
    pious: ['Heaven was in a mood tonight.', 'I have seen miracles with fewer dragons in them.', 'Truly, some are born under a kinder star.'],
    shy: ["Oh, that's so pretty! Oh, I'm sorry, {n}.", "I'm so glad that wasn't me who threw it.", "I didn't even know you could do that."],
  },
  closeCall: {
    blunt: ['One tile. ONE.', 'I was ready. Just so you all know.', 'Next draw was mine. Look. See?'],
    courtly: ['A single tile stood between us. I shall not mention it more than twice.', 'So close that I had begun composing my victory speech.', 'I was one short. As, it seems, are my excuses.'],
    hothead: ['I WAS ONE AWAY! ONE! LOOK AT THIS!', 'One more draw! Give me ONE more draw!', "I had it! I could SMELL it!"],
    sly: ['Pity. One more turn and you would all have hated me.', 'You broke up something lovely there.', 'One short. Let us say I was being polite.'],
    pious: ['So near. Heaven does enjoy a joke.', 'I was one tile from grace. The story of my life.', 'It passed over me like a cloud. A cloud full of coin.'],
    shy: ["I was almost... never mind. It's fine. I was so close, though.", 'I only needed one! I was too nervous to breathe!', 'Look, I was nearly there. That still counts as nice, right?'],
  },
  wallLow: {
    blunt: ['Wall is nearly gone. Watch your throws.', "Not many left. Somebody's sweating."],
    courtly: ['The wall grows thin, as does my composure.', 'We approach the end. Do throw recklessly, someone.'],
    hothead: ["Come on, come ON, there's still time!", 'Last few tiles! My heart is POUNDING!'],
    sly: ['So few tiles left. And everyone suddenly so careful.', 'This is where people get honest. Look at those faces.'],
    pious: ['The wall is short. So is life. Draw.', 'Now we learn who has been praying.'],
    shy: ["There's hardly any left. I can't look.", 'Oh, I hate this part. I love it, but I hate it.'],
  },
  drawGame: {
    blunt: ['Nobody. Waste of tea.', 'Well. That was a lot of nothing.', 'Empty wall. Shuffle.'],
    courtly: ['We have all lost with equal distinction.', 'An honorable stalemate. Shall we never speak of it?', 'All that scheming, and the wall wins.'],
    hothead: ['NOBODY?! All that and NOBODY?!', 'That wall was cursed! Who built that wall?!', "Doesn't count! Again, again, again!"],
    sly: ['Everyone too clever, and nobody rich. How sad.', 'I know who was sitting on what. We will talk later.', 'A draw. Somebody at this table lost their nerve.'],
    pious: ['Emptiness. The sutras do recommend it.', 'No victor, no vanquished. No supper money either.', 'The wall returns to dust, and so do we. Shuffle.'],
    shy: ["Nobody lost, then! That's... that's nice.", 'Is it over? Can I breathe now?', "I was so careful I forgot to try and win."],
  },
  tell: {
    blunt: ['...Hm.', 'Right, then.', 'Quiet a moment. I am thinking.'],
    courtly: ['My, what an agreeable evening this is becoming.', 'Do take your time, everyone. I am in no hurry at all.'],
    hothead: ["Ohhh, now we're cooking!", 'Go on, somebody throw me something NICE!', "Nobody move. Nobody breathe. Just throw."],
    sly: ['Is it warm in here, or is it just my tiles?', 'I would be very careful with the next one, if I were you.', 'Throw whatever you like. Really. It makes no difference now.'],
    pious: ['I ask for nothing. But I would accept one small tile.', 'My heart is at peace. My foot will not stop tapping.'],
    shy: ["Oh! Um. Nothing. It's nothing. Keep going!", "I'm not smiling. This is just how my face is."],
  },
  broke: {
    blunt: ["That's me cleaned out. Walking home.", "Purse is empty. I know when I'm beat."],
    courtly: ['I find myself without coin, and with a sudden love of early nights.', 'I must retire, before I wager the furniture.'],
    hothead: ['Lend me ten! Five! I will win it ALL back!', "I've got nothing left but my boots! ...What would you give me for the boots?"],
    sly: ['Empty. Well, that purse. Good night, all.', 'You have cleaned me out. As far as you know.'],
    pious: ['I came with nothing, I leave with nothing. The nothing in between was fun.', 'A light purse for a light spirit. I shall repeat it until I believe it.'],
    shy: ["I think that's all I had. Thank you for letting me play.", "Um, I'm out. It's fine! I had a nice time!"],
  },
  noNews: {
    blunt: ['News? I hit things for a living. Play.', 'Nothing I would say to you yet.'],
    courtly: ['There is always news. There is not always a friend to tell it to.', 'I hear things, naturally. I also know who is asking.'],
    hothead: ["I know something and I'm NOT telling! Your throw!", 'Ask me after I win one!'],
    sly: ['Oh, I know plenty. Win my trust, then ask me again.', 'News costs more than you have on this table.'],
    pious: ['Idle talk is a leaky roof. Let us mind the tiles.', 'I keep other people\'s troubles between them and Heaven.'],
    shy: ["I... shouldn't. People told me not to.", 'Um. I did hear something, but I promised.'],
  },
  waiting: {
    blunt: ["It's a tile. Throw it.", 'Any day now, {n}.'],
    courtly: ['Do not rush on our account, {n}. The tea has only gone cold once.', 'A masterpiece takes time. Is this one?'],
    hothead: ['THROW something, {n}! I am growing a BEARD here!', 'Come ON! My grandmother throws faster, and she is dead!'],
    sly: ['You keep touching the third tile from the left, {n}. Just so you know.', 'Take your time. I am learning so much from your face.'],
    pious: ['Patience is a virtue. {n} is making us all very virtuous.', 'I have finished an entire sutra, {n}.'],
    shy: ["It's all right, {n}. I get stuck too.", 'Um. I think it might be your turn?'],
  },
  quiet: {
    blunt: [
      'Tea is weak tonight.', "Roof's holding, at least.", 'My back hurts. Somebody win something.', 'Good table, this. Rosewood. Proper joints.',
      'Long day. Good chair.', 'If you hear hammering tomorrow, it was not a dream.',
    ],
    courtly: [
      'There is a poem about evenings like this one. It is mercifully short.', 'One can learn a person entirely by how they set down a tile.', 'The lanterns are kind to us all at this hour.',
      'I once saw two sects settle a feud over a table like this. Nobody left with sleeves.', 'Listen to that rain that is not falling. Lovely.', 'My teacher said never to gamble. He owed me four coin at the time.',
    ],
    hothead: [
      'I could split forty logs right now. FORTY!', 'You all heard I nearly caught a boar, right? NEARLY!', 'Why does nobody ever throw me the good ones?!', 'Next round I am sitting in the lucky chair!',
      'I bet I could jump this table. I bet you two coin.', 'If a monster walked in right now I would make it wait until we finish!',
    ],
    sly: [
      'Everyone looks so innocent over a rack of tiles.', 'Someone at this table owes someone else at this table. I say no more.', 'You can hide a hand. You cannot hide an ear going red.', 'I never cheat. It takes all the fun out of winning.',
      'Funny who comes in by the back door these days.', 'Walls have ears. This one has a hundred and forty-four tiles as well.',
    ],
    pious: [
      'I swept the shrine today. The dust was already back by noon.', 'We are all but tiles in a larger wall.', 'I asked the oracle sticks about tonight. They said "perhaps".', 'My mother played this for beans. We ate the winnings.',
      'Let us each say one kind thing. I will start: nice tiles.', 'The moon is on her third cup, by the look of her.',
    ],
    shy: [
      'I like the sound they make. The tiles, I mean.', "This is nice. All of us. I don't get out much.", 'Does anyone else name their tiles? No? Me neither.', 'The cat sat on my foot. I cannot move. Please nobody win.',
      'I practiced at home. Against myself. I lost.', 'It smells like ginger in here. I like it.',
    ],
  },
};

/** Two-line exchanges for a quiet stretch: an opener, and what each voice at the table might say back. */
export interface Duet {
  voice: VoiceId;
  line: string;
  replies: Partial<Record<VoiceId, string>>;
}

export const DUETS: readonly Duet[] = [
  { voice: 'sly', line: 'You always stack the bamboo on the left, {n}. Always.', replies: { hothead: 'I do NOT! ...Stop looking at my left!', sly: 'And you always notice. So I moved it an hour ago.', shy: 'Oh no. Do I? I do. Oh no.', blunt: 'And you always talk when you are losing.' } },
  { voice: 'sly', line: 'Tell me, {n}, is that your thinking face or your losing face?', replies: { hothead: "It's my WINNING face! Get used to it!", sly: 'It is my listening face. Do go on.', courtly: 'It is the only one I brought.', blunt: 'Same face.', pious: 'It is my praying face. They look alike.' } },
  { voice: 'sly', line: 'I heard the soup was watered down on Tuesday.', replies: { sly: 'Then you heard it from someone who had three bowls.', hothead: 'I KNEW it! I said so! Nobody listens!', blunt: 'Hot, though.', pious: 'We give thanks for water also.' } },
  { voice: 'sly', line: 'Somebody has been paying with clipped coin. I name no names.', replies: { sly: 'How wise. Names have such sharp edges.', hothead: 'Why are you looking at ME?!', blunt: 'Bring me one. I can tell by the ring of it.', courtly: 'In this village? I am shocked. Moderately.' } },
  { voice: 'hothead', line: 'I bet I could arm-wrestle anyone at this table!', replies: { sly: 'I believe you. That is why I play with my head.', blunt: 'Finish the hand. Then we will see.', courtly: 'I concede at once, and with relief.', shy: "Please don't. There's tea.", hothead: 'Oh yeah? Name the hour!' } },
  { voice: 'hothead', line: "I dropped a tree right next to the lodge today. RIGHT next to it!", replies: { sly: 'On purpose, or shall we ask the lodge?', blunt: 'How near?', pious: 'Heaven guards the reckless. It must be exhausted.', courtly: 'And the lodge, one trusts, has forgiven you?' } },
  { voice: 'hothead', line: 'Who taught you to play so SLOWLY, {n}?', replies: { sly: 'The same person who taught you to pay so quickly.', courtly: 'Someone with a great deal more coin than you.', blunt: 'Same one who taught me to win.', shy: 'M-my uncle. He was very careful.' } },
  { voice: 'blunt', line: 'Your sleeve is in the tea, {n}.', replies: { sly: 'So it is. Now nobody will ask what was in the sleeve.', hothead: 'My sleeve is FINE! ...Hot! HOT!', courtly: 'I was steeping it. A regional custom.', shy: 'Oh! Oh, not again.' } },
  { voice: 'courtly', line: 'You hold your tiles like a calligrapher, {n}.', replies: { sly: 'I have signed a few things in my time.', hothead: 'Is that good? That sounds good. Thanks!', blunt: 'I hold them like tiles.', shy: 'R-really? Nobody ever noticed my hands before.' } },
  { voice: 'pious', line: 'Do you suppose Heaven plays, {n}?', replies: { sly: 'Certainly. How else do you explain the weather?', hothead: 'If it does, it CHEATS!', blunt: 'Hope not. Would hate to owe it.', courtly: 'Only for very high stakes, I should think.' } },
  { voice: 'shy', line: 'Did you eat yet, {n}? You look a little pale.', replies: { sly: 'That is candlelight, dear. And debt.', hothead: "I'll eat when I WIN!", blunt: 'Had a bun.', courtly: 'How kind. I dine on anticipation.' } },
];

/** A few lines only one person would say. Mixed in with their voice when they are at the table. */
export const SIGNATURE: Readonly<Record<string, Partial<Record<Cue, readonly string[]>>>> = {
  'Madam Hu': {
    start: ['House rules: no blades, no tabs, no crying on the felt.', 'My inn, my table, my luck. Sit, sit.'],
    win: ['Hu. The house thanks you, {n}. It needs a new kettle.'],
    pong: ['Pong. Under my own roof, {n}? Bold of you to feed me.'],
    dealtIn: ['Robbed in my own inn. I am putting it on your bill, {n}.'],
    drawGame: ['Nobody wins, but everybody ordered. I call that a good hand.'],
    quiet: ['The dumplings are paying for these candles, you know. Eat something.', 'Three nights now somebody has paid me in river pebbles. I will find them.'],
    noNews: ['An innkeeper who tells everything has an empty inn. Come back when I like you more.'],
  },
  'Steward Wen Zhu': {
    start: ['Let it be entered in the record that I sat down with an honest purse.'],
    win: ['Hu. I shall make a note of the sum. I make a note of every sum.'],
    selfDraw: ['Hu. Three payments. In coin, please. I cannot abide credit in others.'],
    dealtIn: ['An accounting error. It will be corrected.'],
    chow: ['Chow. Filed, stamped and approved.'],
    quiet: ['The ledger balances perfectly tonight. As it does every night. Why do you ask?', 'I could tax this table, you know. I merely mention it.'],
    noNews: ['The records are open to all. Between noon and noon, on the thirtieth.'],
  },
  'Lin Fu': {
    start: ['Timber! ...Sorry. Habit. DEAL!'],
    pong: ['Pong! Chopped it clean out of your hand, {n}!'],
    win: ['HU! Felled! Down she goes!'],
    dealtIn: ['Agh! Walked right under my own tree!'],
    quiet: ['Dice never treated me right. Tiles, though. Tiles RESPECT me.', 'My brother says gambling rots the soul. My brother goes to bed at sundown!'],
    broke: ["That was the axe money. Nobody tell my brother. NOBODY."],
  },
  'Tie Dachui': { pong: ['Pong. Like a hammer on hot iron.'], win: ['Hu. Struck true.'], quiet: ['Someone mind that brass corner. I made that corner.'] },
  'Captain Yue Feng': { start: ['I am off duty. That means keep it legal, and keep it quick.'], win: ['Hu. Come quietly, {n}.'], dealtIn: ['Walked into it with my guard down. It will not happen twice.'] },
  'Elder Bai Songhe': { start: ['An elder must be seen among the people. The people must also be seen losing.'], win: ['Hu. Age has its privileges, {n}. This is one.'] },
  'Auntie Mai Xiang': { win: ['Hu, dear. I will send you a bun to make up for it, {n}.'], dealtIn: ['Oh, take it, take it. You are too thin to argue with.'], quiet: ['Whoever wins buys flour. That is my only rule.'] },
};

/** How each voice brings a rumor to the table. The rumor follows as its own sentence. */
export const RUMOR_LEADS: Lines = {
  blunt: ['Heard something.', 'You did not get this from me.', 'Might as well say it.'],
  courtly: ['One hesitates to repeat it, and yet.', 'I had it on fair authority.', 'A curious thing reached my ears.'],
  hothead: ["Oh, oh! Did you HEAR?!", "You won't BELIEVE this!", "I wasn't going to say anything, but!"],
  sly: ['Lean in. This one is free.', 'While you are deciding, here is a morsel.', 'I shall deny saying it, of course.'],
  pious: ['I do not gossip. I merely grieve aloud.', 'Heaven already knows, so where is the harm.', 'I have prayed over whether to say this.'],
  shy: ["Um, I don't know if I should say.", 'Did anyone else hear?', 'Please do not say it was me.'],
};

/** The same, when the news is good: nobody lowers their voice for a mended roof. */
export const GOOD_NEWS_LEADS: Lines = {
  blunt: ['Credit where it is due.', 'Good news, for once.'],
  courtly: ['A pleasant report, for a change.', 'One is glad to be able to say this aloud.'],
  hothead: ['Now THIS is what I call news!', 'Oh! Oh! A GOOD one!'],
  sly: ['For once, something I can say at full volume.', 'Good news. I know, I was surprised as well.'],
  pious: ['A small blessing to report.', 'Let us be thankful aloud for once.'],
  shy: ['Oh, um, something nice happened!', 'I heard a good thing today.'],
};

/** Bringing up {n}'s public disgrace while {n} is sitting right there... */
export const NEEDLE_LEADS: Lines = {
  blunt: ['Has nobody told them, {n}? I will.', 'No use hiding it, {n}.'],
  courtly: ['{n} will forgive me, I am sure, if I mention it.', 'One would hate for our friend here to be uninformed, {n}.'],
  hothead: ["Oh, oh, {n}, can I tell it? I'm telling it!", 'Ask {n} about THIS one!'],
  sly: ['Shall I tell it, {n}, or will you?', 'Do cover your ears, {n}.'],
  pious: ['We must all face our past, {n}. Out loud, tonight.', 'Confession is good for the soul, {n}. I shall start for you.'],
  shy: ["Um, {n}, I thought everybody knew already?", "Sorry, {n}, it just... it's what people say."],
};
/** ...and what {n} says to that. */
export const NEEDLED: Lines = {
  blunt: ['Paid for that. Play your tile.', 'Say it again when you are ahead.'],
  courtly: ['How thorough your memory is. And how poor your hand.', 'A matter long settled. Unlike your debts, {n}.'],
  hothead: ['You want to say that OUTSIDE, {n}?!', "That is NOT how it happened! ...It's not ALL of how it happened!"],
  sly: ['An old song, {n}. I have newer ones, and you are in them.', 'Interesting that you would bring up the past, {n}. Shall we do yours next?'],
  pious: ['I have made my peace with Heaven. I see you have not made yours with silence.', 'Let the one without sin draw the next tile, {n}.'],
  shy: ["I... I'd hoped we were past that.", 'Can we please just play?'],
};
