/**
 * What villagers say about each other, written as whole thoughts.
 *
 * Every line below is one complete opinion in one voice. Nothing is bolted on afterwards: the
 * person's name, the crime, the story and the character trait are slots INSIDE the sentence,
 * so a reply can never argue with itself.
 *
 * Slots (filled by stance.ts):
 *   {n}                 the person spoken of (clickable)
 *   {he} {him} {his} {hes} {He} {His} {Hes}  pronouns; {s} {es} {is} {has} {was}  verb agreement
 *   {deed}              what they did, after a subject: "skimmed coin from the village treasury"
 *   {tell}              the same crime as a turn of phrase: "his fingers have been in the village chest"
 *   {warn} {warnI}      matching advice, as an imperative to "you" or a habit of "I": "count the treasury twice"
 *   {trait}             a character observation, as a clause, in a fond or a scornful key
 *   {fact}              a whole story about them, as a clause: "he bested Lin Fu in a duel"
 *   {w}                 the bystander who is making the speaker careful
 *   [text]              a clickable link to the fact the line is about
 *
 * The voices: blunt = short, physical, no ornament. courtly = irony in a silk sleeve.
 * hothead = volume first, thought second. sly = everything has a price. pious = heaven keeps
 * the accounts. shy = braver than they sound, one sentence at a time.
 */

import type { FactVerb, SliderId, StanceKind, VoiceId } from './types';

export type VoiceLines = Record<VoiceId, readonly string[]>;

const V = (
  blunt: readonly string[], courtly: readonly string[], hothead: readonly string[],
  sly: readonly string[], pious: readonly string[], shy: readonly string[],
): VoiceLines => ({ blunt, courtly, hothead, sly, pious, shy });

// ---------------------------------------------------------------- the stance itself

export const STANCE_LINES: Record<StanceKind, VoiceLines> = {
  crook_rival: V(
    [
      "{n} {deed}. I'd have hated {him} for less.",
      'I had no use for {n} before {he} {deed}, and now I have proof.',
      "Watch {n}. {Tell}, and I'll be there the day it catches up.",
      "Me and {n} were already trouble. Then {he} {deed}. Now it's not just my problem.",
    ],
    [
      "Never turn your back on {n}: {tell}, and we have been at each other's throats ever since I learned of it.",
      '{n} and I exchange bows the way others exchange blows, and anyone who {deed} has earned rather worse than a bow.',
      'I have smiled at {n} across a great many tables, and all the while {he} {deed}; forgive me if I have stopped smiling.',
    ],
    [
      'That snake {n} {deed}, and people ask ME why I start shouting!',
      "I've been saying it for ages: {n} is rotten! {He} {deed}, so who's hot-headed now?",
      "Give me one good minute alone with {n}! {Tell}, and everybody just lets {him} stroll about!",
      "{n} is the reason I sleep with my boots on! {He} {deed}, and {he} grin{s} at me like it's a joke!",
    ],
    [
      "I collect reasons to dislike {n}, and the day {he} {deed} I had to buy a bigger shelf.",
      "{n} would call us rivals; I'd call it bookkeeping, because {tell} and one of us has to keep count.",
      'Free advice, and I never give that away: {warn}, because {n} {deed} and I am not the only one who knows how to wait.',
    ],
    [
      'I have asked Heaven to soften my heart toward {n}, but {he} {deed}, and Heaven seems to be on my side.',
      'There was bad blood between {n} and me long before {he} {deed}; now at least I know which of us should be kneeling.',
      '{n} wronged this village as well as me: {tell}, and no incense covers that smell.',
    ],
    [
      "I— I don't hate many people, but {n} {deed}, and I think I might have started.",
      "{n} frightens me a little and disgusts me rather more, because {he} {deed} and still sleeps well.",
      "Everyone tells me to let it go with {n}, but {tell}, and I can't, I just can't.",
    ],
  ),
  known_crook: V(
    [
      '{n} {deed}. Nothing else about {him} matters till that\'s put right.',
      'You deal with {n}, you {warn}, because {he} {deed}.',
      "I judge by hands, not talk, and {n}'s hands aren't clean: {he} {deed}.",
      "Used to nod at {n}. Then I learned {he} {deed}. Now I don't.",
    ],
    [
      'One hears such charming things about {n}, chiefly from people unaware that {he} {deed}.',
      'I remain perfectly civil to {n}, and I {warnI} all the same, for {he} {deed}.',
      "It pains me to be indelicate about {n}, but {tell}, and good manners are a poor lock.",
    ],
    [
      '{n}? {He} {deed}, and {he} still has the nerve to say good morning!',
      "Don't you go being nice to {n}! {Tell}, or did nobody bother to tell you?",
      'If I were on the watch, {n} would be sweeping cells by now, because {he} {deed}!',
      "Somebody ought to turn {n} upside down and shake! {He} {deed}!",
    ],
    [
      "I like {n} the way I like a loaded die: useful to know about, since {he} {deed}, and never in my own game.",
      "Do business with {n} if you must, but {warn}, because {tell}.",
      "{n} {deed}, and what interests me is who has been so careful not to notice.",
      "I'd lend {n} my umbrella only if it were raining knives, given that {he} {deed}.",
    ],
    [
      'I pray for {n} every morning, and I also {warnI}, because {he} {deed} and prayer is not a padlock.',
      '{n} {deed}, and until {he} make{s} it good I cannot sit easy at the same table.',
      "Heaven may yet forgive {n}, but Heaven was not standing where I was when I heard {he} {deed}.",
    ],
    [
      "I used to think well of {n}, and then I found out {he} {deed}, and now I go the long way round.",
      "Um, I'd {warnI}, if I were you, because {n} {deed}. I'm sorry, somebody ought to say it.",
      "{n} smiles at me and all I can think is that {he} {deed}.",
    ],
  ),
  crook_kin: V(
    [
      '{n} is mine, and {he} {deed}. Both of those are true and I sleep badly.',
      "I'd still pull {n} out of a river. Then I'd ask why {he} {deed}.",
    ],
    [
      'One does not choose where the heart is tied, and mine is tied to {n}, who {deed}; you will understand if I change the subject.',
      'I love {n} dearly and I do not excuse {him}: {he} {deed}, and I set the table wondering who paid for the rice.',
    ],
    [
      "Yes, {n} {deed}! I know! I've shouted at {him} about it already, so you don't get to!",
      "{n} is my own, and {he} {deed}, and I can't decide whether to hug {him} or wring {his} neck!",
    ],
    [
      'I keep two ledgers on {n}: in one {he} {is} mine, and in the other {he} {deed}, and they refuse to balance.',
      "If anyone else asked, I'd say I knew nothing, but {n} {deed}, and it's costing me more sleep than coin.",
    ],
    [
      'I light one stick of incense for {n} because I love {him}, and a second because {he} {deed}.',
      'Heaven gave me {n} to love and then let me learn that {he} {deed}; I am told this is called a lesson.',
    ],
    [
      "Please don't be cruel about {n}. I know {he} {deed}, and I still save {him} the warm seat, and I don't know what that makes me.",
      "I love {n}, I do, only {he} {deed}, and now I check {his} face for it every evening.",
    ],
  ),
  sworn_rival: V(
    [
      '{n} and I are done talking. Next time is fists.',
      "If {n} said it was raining, I'd go outside and check. {Trait}.",
      "Some people you outgrow. {n} I mean to outlast.",
      "{n}. No. Ask me about anything else.",
    ],
    [
      '{n} is my rival, and I say so with the respect one owes a persistent rash.',
      'I wish {n} a long life, chiefly so that {he} may be present when I win; {trait}, you know.',
      'We are quite open about it, {n} and I: {he} cannot abide me, and I have made a small art of deserving it.',
    ],
    [
      "Don't say {n} to me while I'm eating!",
      "{n}! I'd fight {him} right now, in the mud, for free! {Trait}!",
      "Me and {n}? One of us is going to eat dirt, and I've already had my breakfast!",
      "{n} knows what {he} did! And if {he} {has} forgotten, I'll remind {him} with a shovel!",
    ],
    [
      "{n} and I have an understanding: {he} wait{s} for me to slip, and I sell tickets.",
      "I never speak ill of {n}. I simply mention that {trait}, and let people do their own sums.",
      "A good rival keeps you sharp, and {n} keeps me positively dangerous.",
    ],
    [
      'I am commanded to love everyone, and Heaven sent {n} to find out if I meant it.',
      'I have prayed for patience with {n} so often that the incense seller greets me by name; {trait}.',
      'There is a feud between {n} and me, and I am not proud of it, nor am I finished with it.',
    ],
    [
      "{n} and I, we… don't. We just don't, not any more.",
      "I practise what I'll say to {n} in the mirror, and in the mirror I always win.",
      "I know I'm meant to be the timid one, but I'd cross the road to disagree with {n}, because {trait}.",
    ],
  ),
  bitter: V(
    [
      "Can't stand {n}. Never lost sleep over it.",
      "{n} walks in, I walk out. {Trait}.",
      "I've met weather I liked better than {n}.",
    ],
    [
      'I find that {n} improves enormously with distance.',
      'I would describe {n} as an acquired taste, and I have declined to acquire it: {trait}.',
    ],
    [
      "{n} gets right up my nose, and I've got a short nose!",
      "Ugh, {n}! {Trait}, and don't let anyone tell you different!",
      "You want to ruin my day? Because talking about {n} is how you ruin my day!",
    ],
    [
      "{n} and I nod in the street, and I count it as a loss every time.",
      "Ask someone who likes {n}, if you can find one before supper; {trait}.",
      "I'd say something kind about {n}, but I try not to give away stock I don't have.",
    ],
    [
      'I try to see the light in {n}, and I am told it is in there somewhere.',
      'I hold my tongue about {n}, which Heaven should note is a great effort, for {trait}.',
    ],
    [
      "I… would rather not sit next to {n}, if that's all right.",
      "{n} was unkind to me, or I was to {him}, and now neither of us can stop.",
    ],
  ),
  secret_lover: V(
    [
      "Fine. Me and {n}: [we're together]. Say it to anyone and we have a problem.",
      '[I love {n}]. There, now you know, so keep it behind your teeth.',
    ],
    [
      'Since we are alone: [my heart belongs to {n}], and that fact has never been spoken aloud until this moment.',
      'You have a kind face and I am tired of poetry with no name in it, so: [it is {n}], and it has been for some time.',
    ],
    [
      "Shut the door! It's {n}, all right?! [We're in love], and if you breathe a word I'll bury you!",
      "[Me and {n}]! I've been bursting to tell someone! Now swear on your ancestors that you never heard it!",
    ],
    [
      "This one is worth more than anything I've ever sold you: [{n} and I are lovers], and the price is your silence.",
      "Everyone thinks I go for walks at night for my health, when in truth [I go to {n}].",
    ],
    [
      'I have told only Heaven, and Heaven did not answer: [I love {n}], in secret, and I would do it again.',
      'Hear this as a confession and carry it as one: [{n} and I love each other], and no one must know.',
    ],
    [
      "You won't tell? Promise? [{n} and I are sweethearts], and I've never had a secret this good.",
      "It's {n}. [It's always been {n}]. Oh, it feels strange to say that out loud.",
    ],
  ),
  sweetheart: V(
    [
      "{n}'s mine and I'm {n}'s. Simple as that.",
      "Best thing in my day is {n} walking through the door, and {trait}.",
    ],
    [
      'I was a sensible person once, and then {n} laughed at something I said.',
      "You must excuse me; I cannot be objective about {n}, since {trait} and I have entirely lost my head.",
    ],
    [
      'I love {n} and I want the whole valley to know it!',
      "{n}! Did you see {him} today? {Trait}, and {he} picked ME!",
    ],
    [
      "I've never made a worse bargain than {n}: {he} got my whole heart and I didn't even haggle.",
      "{n} is the only person in this village I can't seem to cheat, and {trait}.",
    ],
    [
      'I asked Heaven for a sign and was sent {n}, which seems generous.',
      "I give thanks for {n} morning and night, for {trait}, and I had stopped expecting to be loved.",
    ],
    [
      "{n} holds my hand in front of people, and I haven't died of it yet.",
      "I still can't believe {n} is my sweetheart. I keep waiting for someone to correct me.",
    ],
  ),
  beloved_spouse: V(
    [
      "I married {n}. I'd do it again tomorrow, mud and all.",
      "{n}'s the reason I go home. {Trait}, and I wouldn't change a hair.",
    ],
    [
      'I have been married to {n} long enough to know every flaw {he} {has}, and I would miss each one.',
      'I married well above myself in {n}, and I beg you not to point it out to {him}; {trait}.',
    ],
    [
      "That's my {n} you're asking about! Best person in this valley, and I'll arm-wrestle anyone who argues!",
      "We fight, me and {n}, and then we make up, and honestly I'd marry {him} twice! {Trait}!",
    ],
    [
      '{n} knows where I hide the coin, which tells you everything about our marriage.',
      "I read everyone in this village like a price tag, and then I go home to {n}, who reads me; {trait}.",
    ],
    [
      'Heaven joined me to {n}, and for once I had no notes.',
      'I thank the ancestors for {n} at every meal, including the ones {he} burn{s}; {trait}.',
    ],
    [
      "{n} is my whole house. The rest is only walls.",
      "I'm braver when {n} is in the room, and {trait}, so I suppose we even out.",
    ],
  ),
  strained_spouse: V(
    [
      "{n} and I share a roof. Lately that's about all we share.",
      'Married {n}. Some days I remember why.',
    ],
    [
      'My marriage to {n} is at present conducted chiefly through the closing of doors.',
      '{n} and I are exquisitely polite to one another, which any married person will tell you is a catastrophe.',
    ],
    [
      "Don't ask me about {n}! Ask {him}, since {he} never tell{s} ME anything!",
      "I'm married to {n} and I've slept in the shed three times this month, so how do you think it's going?!",
    ],
    [
      "{n} and I renegotiate the marriage daily, and neither of us is winning.",
      "They say love is blind; I looked again at {n}, and I'm reconsidering the terms.",
    ],
    [
      'I made {n} a vow before Heaven, and at the moment the vow is doing most of the work.',
      'Pray for {n} and me. We are still wed, but we have stopped being kind.',
    ],
    [
      "{n} and I don't really talk at supper now. I count the grains of rice instead.",
      "I love {n}, I think, but I've started knocking on my own door.",
    ],
  ),
  trusted_friend: V(
    [
      "{n} shows up. That's what I call a friend.",
      "I'd take {n} at my side over ten louder people, and {trait}.",
      "Known {n} through bad seasons. Still here, both of us.",
      "{n} and I don't talk much. Don't need to.",
    ],
    [
      '{n} is my friend, which I say of very few and only after a full winter of consideration.',
      "If I were ever in real disgrace, {n} is the door I should knock on; {trait}, and {he} would not ask why.",
      "I keep my best tea for {n}, and {he} never remark{s} on how rarely it comes out for others.",
    ],
    [
      '{n}? Best friend I\'ve got, and if you hurt {him} I\'ll throw you in the river!',
      "I'd fight anybody for {n}, and {he}'d stand there telling me to calm down! {Trait}!",
      "Me and {n} go way back! Well, back to the last time we both got thrown out of the inn!",
      "{n} once told me I was being an idiot, right to my face! That's a FRIEND!",
    ],
    [
      "I'd tell you {n}'s weaknesses, but {he}{is2} my friend, and that's the one thing I don't trade in.",
      "I count what people cost me, and {n} is the only one who keeps coming out in profit; {trait}.",
      "{n} has heard things from me that would ruin us both, and look, we are both still standing.",
    ],
    [
      'A true friend is a shade tree on a long road, and I have sat a good while under {n}.',
      'When my own faith runs thin I go and sit with {n}, because {trait}, and I come home mended.',
      'Heaven gives us our family, and then, to apologise, it gives us people like {n}.',
    ],
    [
      "{n} never minds when I go quiet. That's how I knew we were friends.",
      "I can say a whole sentence to {n} without rehearsing it, and {trait}.",
      "I don't have many friends, but I've got {n}, and that's plenty.",
    ],
  ),
  strained_friend: V(
    [
      '{n} and I are friends. Been a rough stretch, that\'s all.',
      "Still call {n} a friend. Ask me again when we've both cooled off.",
    ],
    [
      '{n} and I are old friends enjoying a brief intermission.',
      'I hold {n} in friendship still, though of late I have been holding it at arm\'s length.',
    ],
    [
      "{n}'s my friend, and right now I could throttle {him}!",
      "We're friends, me and {n}, we're just not speaking! There's a difference!",
    ],
    [
      "{n} is a friend on credit just now, and the payment's late.",
      "I haven't written off {n}. I've only stopped extending the loan.",
    ],
    [
      'Friendship with {n} is a garden, and this year we have both neglected the weeding.',
      'I have not given up on {n}; one does not leave a friend merely because the road has turned uphill.',
    ],
    [
      "{n} and I are still friends. I think. We both keep nearly saying sorry.",
      "I miss how easy it was with {n}, before it got so awkward.",
    ],
  ),
  blood_kin_warm: V(
    [
      "{n}'s blood. You want to say something about {him}, say it to me first.",
      "Same mud, same table, me and {n}. {Trait}.",
    ],
    [
      "{n} and I share a hearth, a nose, and a complete inability to apologise first.",
      "I have known {n} since before I had any manners, and {trait}; I would not trade {him} for a better-behaved relation.",
    ],
    [
      "That's my family! I can call {n} an idiot, and you can't!",
      "{n} and me, same blood, same thick skull! {Trait}, and I'd break bones for {him}!",
    ],
    [
      "{n} is family, so I give {him} the honest price, and it hurts every time.",
      "I know every trick {n} {has} because we practised them on each other; {trait}.",
    ],
    [
      'The ancestors put {n} and me at the same hearth, and I have never once asked them to reconsider.',
      'When I burn incense for the family, I say {n} first, for {trait}.',
    ],
    [
      "{n} used to hold my hand on the dark bit of the road. I'd still let {him}.",
      "{n} is my family, and {he} always know{s} when I'm pretending to be fine.",
    ],
  ),
  blood_kin_strained: V(
    [
      '{n} is blood. That\'s a fact, not a compliment.',
      "Same roof for years, {n} and me. Now we can't share a bench.",
    ],
    [
      '{n} is family, and like most heirlooms, {he} {is} best admired from another room.',
      "Blood obliges me to defend {n} in public, and I take my revenge at New Year's dinner.",
    ],
    [
      "{n}'s my own flesh and blood and I could SCREAM!",
      "You can't pick your family, or I'd have thrown {n} back!",
    ],
    [
      "{n} and I inherited the same house and very different versions of who ruined it.",
      "One pays for family in instalments, and {n} is forever finding me behind.",
    ],
    [
      'I honor the blood I share with {n}, and I ask Heaven daily to help me like it.',
      'The ancestors must weep to see {n} and me now, so I try not to picture their faces.',
    ],
    [
      "{n} is my family. I just… wish it felt like that lately.",
      "I still set out a bowl for {n} by habit, and then I put it back.",
    ],
  ),
  admired_hero: V(
    [
      "{n} is the real thing. I don't say that much.",
      "When it goes bad, I look for {n} first, and {trait}.",
      "Plenty talk. {n} does.",
    ],
    [
      'I have met a number of people who are called great, and {n} is the first who seemed embarrassed by it.',
      'If this village ever raises a statue, I shall insist it be {n}, and that they get the shoulders right.',
      "One stands a little straighter when {n} enters, and I have caught the furniture doing it too; {trait}.",
    ],
    [
      "{n} is a LEGEND, and I'll say it to anybody's face!",
      "I want to be {n} when I grow up, and I'm already grown up! {Trait}!",
      "You haven't lived till you've seen {n} when things go wrong!",
    ],
    [
      "I've looked for the catch in {n}, professionally, and I'm annoyed to report there isn't one.",
      "I'd pay good coin to stand behind {n} in a crisis, and I don't pay for much; {trait}.",
      "Everyone has a price, except possibly {n}, and it keeps me up at night.",
    ],
    [
      'Heaven does not often show its hand, but I think it was showing off when it made {n}.',
      'I ask the ancestors for courage, and lately I simply ask to be a little more like {n}.',
      'Some light a lamp and some are one; {n} is the second sort, and {trait}.',
    ],
    [
      "{n} nodded at me once. I've thought about it most days since.",
      "I'd follow {n} anywhere. I'd be shaking, but I'd go.",
      "When {n} is near, I forget to be frightened, and I'm frightened of geese.",
    ],
  ),
  hidden_crush: V(
    [
      "{n}. Yeah. I [think about {him}] more than the work, and that's a problem.",
      "Keep this quiet: I'd [walk a long way] to hear {n} say good morning.",
    ],
    [
      'I have [composed eleven speeches] to {n} and delivered, to date, a remark about the weather.',
      'Between ourselves, I [arrange my errands] so as to cross the square when {n} does; {trait}, and I am quite undone.',
    ],
    [
      "I like {n}, all right?! I [LIKE {him}]! Now you say something embarrassing, so we're even!",
      "Every time {n} walks past I [drop something]! I'm running out of tools!",
    ],
    [
      "I know what everything in this village costs, and I still [can't put a figure] on {n} smiling at me.",
      "{n} is my [one bad investment]: all this attention, no return, and I keep paying in.",
    ],
    [
      'I kneel to pray and find I have been [thinking of {n}] the entire time, which I trust Heaven finds funny.',
      'If it is a sin to [look at {n} the way I do], then I shall need a longer candle.',
    ],
    [
      "It's {n}. Please don't laugh. {He} said my name on Tuesday and I [walked into a fence].",
      "I [think {n} is wonderful], and I plan to never, ever do anything about it.",
    ],
  ),
  warm_acquaintance: V(
    [
      '{n}\'s all right. I\'d share a bench.',
      "Good company, {n}. {Trait}, and that suits me.",
      "I like {n}. Doesn't waste words, or doesn't waste mine.",
      "{n}'s sound. {Trait}, and I've got time for that.",
    ],
    [
      'I am always glad to find {n} already seated when I arrive somewhere tedious.',
      '{n} is excellent company, and {trait}, which I count among the minor graces of this village.',
      'If you are drawing up a guest list, put {n} beside me and the bores at the far end.',
    ],
    [
      "{n}? Yeah, I like {n}! Buy {him} a drink from me!",
      "{n} is good fun! {Trait}, and who doesn't love that?",
      "Finally, someone decent to talk about! {n}'s one of the good ones!",
      "I'd save {n} a seat, and I don't save seats! {Trait}!",
    ],
    [
      "I've a soft spot for {n}, and I've checked it for holes and found none so far.",
      "{n} is good value: {trait}, and {he} never send{s} a bill for it.",
      "People are mostly transactions, but {n} I'd chat to for nothing.",
    ],
    [
      '{n} has a good heart, and Heaven knows I have looked into enough of the other kind.',
      "I am fond of {n}, for {trait}, and the day goes easier when we cross paths.",
      'I put in a word for {n} when I pray; it costs little, and I think {he} would do the same.',
    ],
    [
      "I like {n}. {He} wait{s} for me to finish my sentences.",
      "{n} is nice to me, and {trait}, and I always hope we get the same table.",
      "Oh, {n}! {He} remembered how I take my tea. Nobody remembers that.",
    ],
  ),
  acquaintance: V(
    [
      "{n} does the job. We nod. That works for both of us.",
      "No quarrel with {n}, and {trait}, if that helps you.",
      "{n}? We get along by not testing it.",
      "Ask me about {n} when something happens. {Trait}, that's all I know.",
    ],
    [
      "{n} and I have a cordial understanding, built almost wholly on remarks about the weather.",
      'I could tell you that {trait}, and there my scholarship on {n} runs out.',
      'I have nothing against {n}, and I have looked, for one must fill the evenings somehow.',
    ],
    [
      "{n}'s fine! Not everybody has to be a story!",
      "What about {n}? {Trait}, and that's all I've got! Ask me something exciting!",
      "I haven't fought {n} yet, so either {hes} decent or I've been busy!",
      "{n} never bothers me and I never bother {him}, and in this village that's practically a wedding!",
    ],
    [
      "{n} is a closed shop so far, though I did notice that {trait}.",
      "I haven't made up my mind about {n}, and I never sell an opinion before it's ripe.",
      "Nobody has offered me a good secret about {n} yet, which is either dull or very interesting.",
    ],
    [
      '{n} keeps to {his} path and I to mine, and we bless each other in passing.',
      "I know only that {trait}; the rest of {n} is between {him} and Heaven.",
      'I have no ill word for {n}, and I would rather leave it there than invent one.',
    ],
    [
      "{n} and I mostly smile and look at the ground, and it's going quite well.",
      "I don't know {n} well, but I've noticed {trait}. I notice things. It's easier than talking.",
      "I'd like to know {n} better, only someone would have to start.",
    ],
  ),
  wary_acquaintance: V(
    [
      "I keep one eye on {n}. Can't tell you why. It's my best eye.",
      "{n} hasn't done me wrong. Hasn't done me right, either.",
      "Something's off with {n}, and {trait}.",
      "{n}? I'd count the spoons. {Trait}.",
    ],
    [
      'I am sure {n} is perfectly nice, and I shall go on being sure of it from over here.',
      '{n} and I do not quite see eye to eye, and I confess I have stopped bending down to try.',
      'One is never rude to {n}, one is merely brief; {trait}.',
    ],
    [
      "{n} rubs me the wrong way, and I've only got the one way!",
      "I don't trust {n} as far as I can throw {him}, and I've thought about measuring it!",
      "{n}? Nah! {Trait}, and I don't like the look of it!",
      "{n} and me nearly had words once! Nearly! I'm still thinking up the words!",
    ],
    [
      "I'd deal with {n}, cash first, daylight only.",
      "{n} smiles a half-beat late, and in my trade that half-beat is the whole story.",
      "I sit where I can see {n}'s hands, and let us say that {trait}.",
    ],
    [
      'I do not judge {n}, but I do latch the gate.',
      'Heaven asks me to think well of {n}, and I am still thinking.',
      "There is a cloud over {n} that I cannot name, and {trait}, so I keep my prayers short and my distance long.",
    ],
    [
      "I get a bit tense around {n}. It's probably me. It might not be me.",
      "{n} makes me count the exits, and {trait}.",
      "I'd rather not be alone with {n}, if I'm honest, and I'm trying to be.",
    ],
  ),
  stranger: V(
    [
      "Don't know {n}. Seen the face, that's all.",
      "{n}'s a name to me. Ask someone who's worked beside {him}.",
      "Never worked with {n}. They say {trait}.",
      "Couldn't tell you. {n} keeps to {his} side, I keep to mine.",
    ],
    [
      'I regret that {n} and I have never progressed beyond a bow.',
      '{n} is as yet an unopened letter to me, and I do not read other people\'s mail.',
      "I know {n} only by reputation, which holds that {trait}.",
    ],
    [
      "{n}? Never said two words to {him}! Should I have?",
      "How should I know about {n}? We've never even had a decent argument!",
      "Don't know {n}! I heard {trait}, but I hear a lot of things!",
      "{n} and me haven't been introduced! Somebody should fix that!",
    ],
    [
      "I've no goods on {n} at all, which embarrasses me professionally.",
      "{n} is a blank page, and I'd be grateful if you came back and told me what's on it.",
      "I've never dealt with {n}, but word gets round, and the word is that {trait}.",
    ],
    [
      'Our paths have not crossed, {n}\'s and mine, and I will not guess at a soul I have not met.',
      "I know {n} only by {his} footsteps on the temple road.",
      "I have not broken bread with {n}, though people tell me {trait}.",
    ],
    [
      "I've never spoken to {n}. I've almost spoken to {him}. Twice.",
      "{n}? I don't really know {him}, sorry. I'm not very good at beginnings.",
      "I only know what people say about {n}, which is that {trait}.",
    ],
  ),
  late_beloved: V(
    [
      "{n}'s dead. I still leave room on the bench.",
      'I buried {n}, and I still turn round to tell {him} things.',
    ],
    [
      'We lost {n}, and I have not found the correct number of teacups since.',
      '{n} is gone, and the world has had the poor taste to carry on as before.',
    ],
    [
      "{n}'s dead, and nobody will say {his} name, so I will! {n}!",
      "I'm still angry at {n} for dying, and {he}'d have laughed at me for it!",
    ],
    [
      '{n} died owing me nothing, and I would give a good deal to be owed.',
      "I've kept one thing of {n}'s that I'd never sell, and don't ask me what.",
    ],
    [
      '{n} is with the ancestors now, and I burn incense each dawn so that {he} can find the way back to visit.',
      'I pray for {n} in the past tense, and I have never grown used to the grammar.',
    ],
    [
      "{n} died, and I still save up small things to tell {him}.",
      "I dream about {n} and then I wake up, and that's the worst part of every day.",
    ],
  ),
  late_neighbor: V(
    [
      '{n} is dead. Decent sort. Decent funeral.',
      "{n}'s in the ground. We didn't talk much. I wish we had, a bit.",
    ],
    [
      '{n} has left us, and I find I speak more warmly of {him} than I did to {his} face.',
      'We buried {n}, and it rained at precisely the right moment.',
    ],
    [
      "{n}'s dead! Didn't anybody tell you? Gone, just like that!",
      "They buried {n}, and I said I'd fix that crooked marker, and I will!",
    ],
    [
      "{n} is past all bargaining, poor thing.",
      '{n} died, and it\'s remarkable how many friends {he} turned out to have at the wake.',
    ],
    [
      '{n} has gone on ahead of us, and I hope the road was swept for {him}.',
      'I say a line for {n} at the graves; somebody should.',
    ],
    [
      "{n} died. I never know what to say about it, so I bring flowers.",
      "I think of {n} when I pass the graves, and I walk a little quieter.",
    ],
  ),
  late_ill: V(
    [
      "{n}'s dead. I won't dance on it. Won't weep on it, either.",
      "Dead, {n}. That's one argument I'll never finish.",
    ],
    [
      'One does not speak ill of the dead, so let us have a moment of silence about {n}.',
      '{n} is gone, and I sent a very small wreath.',
    ],
    [
      "{n} went and died before I could win! Typical!",
      "I couldn't stand {n}, and now I'm not even allowed to say so!",
    ],
    [
      '{n} is dead, and the account is closed, though not, I notice, settled.',
      "I went to {n}'s funeral to be certain.",
    ],
    [
      '{n} stands before a better judge than me now, and I am trying not to look pleased.',
      'I forgave {n} at the graveside, which I admit was the easiest place to do it.',
    ],
    [
      "{n} was horrid to me, and then {he} died, and now I feel guilty for remembering.",
      "I didn't cry for {n}. I keep thinking I ought to have.",
    ],
  ),
};

// ---------------------------------------------------------------- when someone is listening

/** The person asked about (someone they know to be a crook) can hear every word. */
export const HUSH_CROOK: VoiceLines = V(
  ["{n} is right there. Walk with me, then ask.", "Not with {n} in earshot. Step outside and I'll talk."],
  [
    "What a delightful subject, and how very near {n} is standing to it; shall we take the air?",
    "I have a great deal to say about {n}, and not one word of it while {he} can hear me.",
  ],
  ["Keep it down! {n} is RIGHT THERE! Drag me round the corner and ask me again!", "Ooh, I want to answer that so badly! Not with {n} listening! Outside, quick!"],
  ["Smile, nod, and look at the soup, because {n} is listening. Ask me again somewhere with a door.", "Lovely weather. {n} is at your elbow, so that is my whole opinion until we're alone."],
  ["Lower your voice, friend, for {n} is near, and this is a thing for a quiet room.", "I will not answer that with {n} beside us; find me when there is only Heaven listening."],
  ["Shh, {n} can hear us. Please, can we go somewhere else first?", "N-not here. {n} is looking. Ask me when we're alone?"],
);

/** Someone close to the crook ({w}) can hear. */
export const HUSH_ALLY: VoiceLines = V(
  ["Not about {n}. Not with {w} sitting there."],
  ["I should be delighted to discuss {n}, on some evening when {w} is not close enough to pass it along."],
  ["I've got plenty to say about {n}, and {w} would run straight off and repeat it! Later!"],
  ["{w} has excellent hearing and a fondness for {n}, so do ask me again when the seating improves."],
  ["Let us leave {n} be while {w} is with us; it would only wound."],
  ["Um, {w} is close to {n}, so could we not, just now?"],
);

/** Asked about a secret love while anybody at all can hear: a visible flinch, and a change of subject. */
export const HUSH_LOVER: VoiceLines = V(
  ["{n}? What? No. Hand me that bucket.", "Why {n}? Who's asking? Not here."],
  [
    'I could not possibly comment on {n}, and I notice that I have just knocked over my tea.',
    'What a curious question to ask in company; do let us discuss {n} never, or at least not here.',
  ],
  ["{n}?! Why would you ask me about {n}?! I'm not red! It's hot in here!", "Who said anything about {n}? Nobody! Change the subject! Now!"],
  ["{n}? An excellent question for a much emptier room.", "You have a gift for bad timing. Ask me about {n} when there's nobody to enjoy my face."],
  ["I… was just about to pray, in fact. We may speak of {n} another time, and somewhere quieter.", "Let us not trouble the company with talk of {n}."],
  ["{n}? I, um. I have to go and check on a thing. That isn't here.", "Oh! {n}. Yes. No. Can you ask me that when there aren't people?"],
);

/** Private, but the asker has not earned the truth about a secret love (or a crush). */
export const LOVER_DENIED: VoiceLines = V(
  ["{n}'s none of your business.", "What about {n}? Careful how you answer."],
  ['{n} is a subject on which I am famously dull, and I intend to remain so with you.', 'You ask about {n} very lightly for someone I have known so short a while.'],
  ["{n}? Nothing! Nothing's going on! Who told you something was going on?!", "Mind your own business about {n}, and I'll mind my temper!"],
  ["Now why would you be curious about {n}, and what would it be worth to you?", "I've an answer about {n}, and you can't afford it yet."],
  ["What I feel about {n} I have said in prayer, and you were not the one I was praying to.", "Leave {n} between me and Heaven for now."],
  ["{n}? Why? Did somebody say something? I'd rather not, sorry.", "I'd like to tell you about {n}, but I don't know you well enough to be that brave."],
);

/** They know the crook's secret; the asker (or the company) is not to be trusted with it. */
export const CROOK_VEILED: VoiceLines = V(
  ["I don't deal with {n}. I've got a reason, and you haven't earned it.", "Steer clear of {n}. That's all you get today."],
  [
    'I decline to dine with {n}, and I decline to tell you why, though I promise you the reason is excellent.',
    'There is a matter touching {n} that I may not repeat in this company, so pray draw your own conclusions, and draw them dark.',
  ],
  ["I know something about {n} that'd curl your hair, and I'm NOT telling you, so don't ask!", "Stay away from {n}! No, I won't say why! Argh, I hate secrets!"],
  ["What I know about {n} would keep you up at night, and it's priced accordingly.", "I never do business with {n}, and the reason why is for sale to better friends than you."],
  ["I carry a thing about {n} that is heavy and not mine to set down before you.", "Ask Heaven about {n}, for I gave my word, and it is choking me."],
  ["I know something bad about {n}, and I… I can't tell you. I shouldn't even have said that.", "Please be careful around {n}. I can't say why. Just be careful."],
);

/** They hold a secret (not a crime) about someone, and the asker has not earned it. */
export const SECRET_HELD: VoiceLines = V(
  ["I know a thing about {n}. It stays with me for now.", "There's more to {n}, and you're not the one I'd tell."],
  ["I could tell you something of {n}, but we are not yet well enough acquainted for me to be indiscreet.", "There is a story about {n} that I keep for people I trust, and I hope to count you among them."],
  ["I know something about {n} and you don't! Earn it!", "Ask me about {n} again when we've actually been through something together!"],
  ["I've something choice about {n}, and it's for regular customers.", "There's a story about {n} in my back room, and you've only seen the shop front."],
  ["I was told a thing about {n} in confidence, and it will stay where it was put.", "I keep something about {n} close to my heart; ask again when I know yours."],
  ["There's something about {n} I'm not supposed to say, and I nearly just said it.", "I'd have to trust you a bit more before I told you about {n}. Sorry. That sounded rude."],
);

/** The same, about someone dead and loved: grief, not coyness. */
export const GRIEF_HELD: VoiceLines = V(
  ["{n}'s dead. The rest of it is mine."],
  ["{n} is gone, and there is one memory of {him} I keep folded away, for I do not know you well enough to unfold it."],
  ["{n}'s dead, and I've got one thing left of {him}, and I'm not handing it to just anyone!"],
  ["{n} is gone, and there's one thing about {him} that isn't for sale, not even by me."],
  ["{n} rests with the ancestors, and one memory of {him} I share only with those who would guard it."],
  ["{n} died, and there's something I still can't talk about, not with someone I hardly know."],
);

/** A bold rival, with the other one in earshot: no lowering of voices here. */
export const DEFIANT: VoiceLines = V(
  ["{n}'s right there. Good. Saves me repeating it: I don't like {him}.", "Ask {n}, {he}{is2} listening. Then ask which of us is lying."],
  ["{n} is within earshot, I see, so let me enunciate: I have known warmer company in a crypt.", "How fortunate that {n} is near enough to hear me decline to praise {him}."],
  ["{n}! Yeah, YOU! I'm talking about you! What are you going to do about it?", "Oh good, {n} can hear this! I've seen better fighters in a duck pond!"],
  ["I'd lower my voice, but {n} so rarely hears the truth, and I hate to waste a good audience.", "Do turn and wave to {n}. {He} {has} been pretending not to listen since you sat down."],
  ["Let {n} hear it, for I say nothing behind a back that I would not say to a face: we are not at peace.", "{n} is listening, and so is Heaven, and only one of them worries me."],
  ["{n} can hear me, and my knees are shaking, and I'm saying it anyway: I don't like {him}.", "I'm not whispering. {n} can listen. I'm… I'm not whispering."],
);

/** A rival who would rather not start it here. */
export const HUSH_RIVAL: VoiceLines = V(
  ["{n}'s listening. I'll save it for outside.", "Not in front of {n}. I'm trying to eat."],
  ["{n} is just there, and I have promised our host an evening without bloodshed; ask me on the walk home.", "I shall be charming about {n} for precisely as long as {he} can hear me."],
  ["{n} is right behind you, and if I start I won't stop, so get me out of here first!", "Don't wind me up with {n} sitting there! Outside!"],
  ["With {n} in earshot, I've nothing but compliments, and I'll take them all back in the alley.", "Ask me about {n} again when {he} can't take notes."],
  ["{n} is near, and I will not feed this quarrel in company; ask me when we are apart.", "Peace, friend. {n} can hear, and I have sworn to get through one meal without sinning."],
  ["{n} is right there. I'd rather not. {He} always win{s} when it's out loud.", "Not so loud, please, {n} will come over."],
);

/** Said fondly, knowing full well they can hear it. */
export const PRAISE_NEARBY: VoiceLines = V(
  ["{n}'s right there, so I'll keep it short: good sort. Don't let it go to {his} head.", "Ask me when {n} isn't grinning at us. But yeah. I like {him}."],
  ["{n} is listening, so I shall say only that {he} {is} tolerable, and let {him} work out how much I mean by it.", "I would praise {n}, but {he} {is} within earshot and already quite tall enough."],
  ["{n}! We're talking about you! All good, you big peacock!", "I'd say something nice about {n}, but look, {he} can hear me, and I'd never live it down!"],
  ["I had a whole flattering speech about {n}, but {he}{is2} sitting right there, and I don't give samples.", "{n} is pretending not to listen, so: worth every copper, that one."],
  ["{n} can hear us, so I will be brief: Heaven did well there.", "I was going to thank Heaven for {n}, and now I may as well do it to {his} face."],
  ["{n} is right there! Oh no. I mean, {he}{is2} lovely. Oh no.", "Don't make me say nice things while {n} can hear. They're true, though."],
);

// ---------------------------------------------------------------- the story that proves the point

/** Second sentences. {fact} is a clause with its own links. */
export const STORY_LINES: Record<'ill' | 'brag' | 'gloat' | 'good' | 'pity' | 'plain' | 'grief', VoiceLines> = {
  /** Something bad they did. */
  ill: V(
    ["I haven't forgotten that {fact}.", 'You want a reason? {Fact}.'],
    ['I trouble you with only one exhibit: {fact}.', 'I might have forgiven a great deal, but {fact}.'],
    ['And {fact}! Who does that?!', "Don't take my word for it! {Fact}!"],
    ['I keep a list, and at the top of it {fact}.', 'You may find it instructive that {fact}.'],
    ['I say it with sorrow, but {fact}.', 'Heaven saw it as I did: {fact}.'],
    ["It's only that {fact}, and I can't seem to unknow it.", 'You did hear that {fact}, didn\'t you?'],
  ),
  /** Something the speaker did to them, and does not regret. */
  brag: V(
    ['{Fact}. Slept fine after.', "And {fact}. I'd do it again."],
    ['You may have heard that {fact}; I would not dream of denying it.', 'I am not a boastful soul, but {fact}.'],
    ['{Fact}! Ask anyone!', "And {fact}, so who's laughing now?!"],
    ['I will only mention that {fact}, and let you picture the rest.', 'We are nearly even, though: {fact}.'],
    ['I confess that {fact}, and I confess I have not repented of it.', '{Fact}, and I have asked forgiveness for enjoying it.'],
    ["{Fact}. I still can't believe that was me.", "I know it's awful, but {fact}, and it felt good."],
  ),
  /** Something bad that happened to someone they dislike. */
  gloat: V(
    ['Cheered me up no end when {fact}.', "Heard {fact}. Slept like a stone that night."],
    ['I was desolate, naturally, to hear that {fact}.', 'I am told {fact}, and I bore it with great composure.'],
    ['And {fact}! HA! Best day of the year!', 'Did you hear {fact}?! I nearly fell off my stool!'],
    ['I raised a quiet cup the evening {fact}.', 'They do say {fact}, and I do so like hearing them say it.'],
    ['I took no pleasure in it when {fact}, or very little.', 'Pride goes before a fall, and sure enough {fact}.'],
    ["I know I shouldn't be glad that {fact}, but I was, a bit.", 'When {fact}, I smiled into my sleeve.'],
  ),
  /** Something fine they did. */
  good: V(
    ['{Fact}. Say what you like, that counts.', "I was sold the day {fact}."],
    ['You will recall that {fact}, and {he} never once brought it up at dinner.', 'Lest you think me sentimental, {fact}, and I have it on good authority.'],
    ['{Fact}! I still tell people about it!', "Did you know {fact}?! Who else could've done that?"],
    ['{Fact}, and asked for nothing, which I found suspicious until I found it admirable.', "I began paying attention the day {fact}."],
    ['{Fact}, and I gave thanks for it by name.', 'Heaven keeps a record, and in it {fact}.'],
    ['{Fact}. I cried a little, when I heard.', "I keep thinking about how {fact}."],
  ),
  /** Something bad that was done to someone they like. */
  pity: V(
    ['Still makes me angry that {fact}.', "Wasn't right, what happened: {fact}."],
    ['It was beneath everyone concerned that {fact}.', 'You will be gentle with {him}, I hope, seeing that {fact}.'],
    ['And {fact}! I wanted to break something!', "I'm still furious that {fact}!"],
    ['I made a note of it when {fact}, and I do not mean a kind note.', '{He} laughed it off when {fact}, but I was watching {his} hands.'],
    ['I lit a candle for {him} when {fact}.', 'It grieved me sorely that {fact}.'],
    ["I felt sick when I heard {fact}.", 'I brought {him} soup after {fact}. I didn\'t know what else to do.'],
  ),
  /** News with no moral attached. */
  plain: V(
    ['You\'ll have heard {fact}.', 'Only news I have is that {fact}.'],
    ['The talk of the moment is that {fact}.', 'I understand that {fact}, though I make no comment.'],
    ['Oh, and get this: {fact}!', 'Did you hear {fact}? I only just found out!'],
    ['A little bird tells me {fact}, and the bird has never lied to me yet.', "Here is one for free: {fact}."],
    ['I am told that {fact}, and I leave the judging to Heaven.', 'They say {fact}, and I see no harm in repeating it.'],
    ['Um, I did hear that {fact}.', "I probably shouldn't gossip, but {fact}."],
  ),
  /** A memory of the dead. */
  grief: V(
    ["I'll tell you one thing, and then we're done: {fact}."],
    ['If you would know what kind of soul we lost, know that {fact}.'],
    ["You want to know who {he} {was}? {Fact}! That's who!"],
    ["I've never sold this to anyone, so take it as a gift: {fact}."],
    ['I tell you this so that it may be remembered: {fact}.'],
    ["I've never told anyone this, but {fact}."],
  ),
};

// ---------------------------------------------------------------- "What do you make of me?"

export type YouKind = 'crook' | 'hostile' | 'wary' | 'neutral' | 'warm' | 'dear' | 'smitten' | 'hushed';

/** Spoken to your face. {deed} and {fact} read in the second person. */
export const YOU_LINES: Record<YouKind, VoiceLines> = {
  crook: V(
    ["You {deed}. Fix that, then ask me again.", "I look at you and I see one thing: you {deed}."],
    ['You ask as though you had not {deedpp}, and I admire the nerve far more than the person.', 'I had hoped to like you, and then you {deed}, which rather settled the matter.'],
    ["You {deed}! What do you THINK I make of you?!", "You've got some face asking me that, after you {deed}!"],
    ["I make of you exactly what one makes of anybody who {deed}: I check my pockets, and then I check the exits.", "You {deed}, and I'm only wondering what you'll offer me to stop mentioning it."],
    ["You {deed}, and I pray for you, and I do not pray gently.", "Heaven may see some good in you, but I saw what came of it when you {deed}."],
    ["You… you {deed}. I don't know how to talk to you now.", "I wanted to like you. But you {deed}, and I keep seeing it."],
  ),
  hostile: V(
    ["Don't like you. Didn't hide it, did I?", 'You wear on a person.'],
    ['I think of you as seldom as I can arrange it.', 'I bear you no love, but I do bear you, which I hope you will appreciate.'],
    ["You? You get on my last nerve, and I didn't have many to start with!", "I'd tell you, but my mother raised me not to swear at people!"],
    ["You're a debt I regret, and I don't regret many.", "I make as little of you as I can, and I'm still overpaying."],
    ['I am asked to love everyone, and you are where I stumble.', "You have not been kind to me, and I have not yet forgiven you; we are both unfinished."],
    ["I… don't feel safe being honest about that.", "You weren't nice to me. I haven't forgotten, even if I said it was fine."],
  ),
  wary: V(
    ["Jury's out on you.", "You're up to something, or you've got one of those faces."],
    ['I find you interesting, which is not, I am afraid, a compliment.', 'I have not yet decided whether you are a guest or a warning.'],
    ["Haven't decided if I should shake your hand or slap it!", "You make me twitchy, and I'm twitchy already!"],
    ["You're a coin I've bitten once and mean to bite again.", "I'd say you want something, and I'm waiting to hear the opening bid."],
    ['I see a soul at a crossroads, and I am standing well back from the road.', 'I am still listening for what is under your words.'],
    ["You make me a little nervous. Most people do. You do it more.", "I'm not sure about you yet. Is that all right to say?"],
  ),
  neutral: V(
    ["You're new. Do something and I'll have an opinion.", "Seen worse. Seen better. Early days."],
    ['You are a stranger with good posture, and I reserve judgment on the rest.', 'You strike me as a book with a handsome cover, and I am still on the first page.'],
    ["You? Dunno yet! Break something or save something, and then ask me!", "You ask a lot of questions! I sort of like it!"],
    ["You're an open account: nothing owed, nothing earned, and I'm curious which it'll be.", "I can usually price a person by the second cup, and you're taking me three."],
    ['Heaven led you here, and has not told me why.', 'I see someone still choosing who to be, and I wish you a good choice.'],
    ["You talk to me, and most people don't bother, so that's something.", "I don't really know you. You seem all right. Sorry, that's not much."],
  ),
  warm: V(
    ["You're all right. I'd have you on my crew.", "I like you. Don't make a speech about it."],
    ['I look forward to you, which at my age is a rare and slightly alarming sensation.', 'You have improved the conversation in this village by a good half, and I include my own share.'],
    ["You're a good one! Come drink with me and I'll tell you all about it!", "I like you! I don't like people! Make a note of the day!"],
    ["You're the first person in months who's been worth more than I paid.", "I've stopped counting my spoons when you leave, which from me is practically poetry."],
    ['You have been a kindness to me, and I have told Heaven so.', 'I am glad when I see you on the road, and I do not say so to flatter.'],
    ["I like it when you visit. I tidy up a bit, when I think you might.", "You're easy to talk to. I don't say that. I don't usually get to."],
  ),
  dear: V(
    ["You're the first one I'd send for. There.", "I'd stand next to you in anything."],
    ['You have become one of the few people whose absence I notice in a room, and I find I cannot regret it.', 'I should trust you with my last secret, and I say so knowing exactly how good it is.'],
    ["You're my favorite person in this whole valley, and I'll fight whoever's second!", "I'd walk into that cave for you! Unarmed! Well, with one big stick!"],
    ["I'd give you a discount on my own soul, and I've never discounted anything.", "You could ruin me with what you know, and here I am, pouring you another cup."],
    ['I say your name when I burn incense, right alongside my own family.', 'If Heaven asks who was good to me, I have your name ready.'],
    ["You're my favorite. I hope that's not too much. It's true, though.", "When something good happens, I want to tell you first."],
  ),
  smitten: V(
    ["I think about you. That's what I make of you.", "You walk in and I forget what I was hammering."],
    ['I make of you far too much, and at all hours.', 'I had a very witty answer to that, and then you looked at me.'],
    ["What do I— that's not— stop looking at me like that! Don't stop!", "I like your stupid face, all right?! There! I said it!"],
    ["You're the only thing in this village I'd pay full price for.", "I know what everyone's worth, and then you come in and I can't add."],
    ['I have asked Heaven to explain you, and it only laughed.', 'You are the part of my prayers I do not say out loud.'],
    ["You're… you. That's the whole trouble.", "I like you so much I've forgotten how sentences go."],
  ),
  hushed: V(
    ["Not here. You know what I think.", "Ask me later. When it's just us."],
    ['I think it a question for a smaller room, as you know perfectly well.'],
    ["Don't ask me that HERE! Are you trying to get us talked about?!"],
    ["I think you've a dreadful sense of timing, and I'd like to discuss it later, somewhere with a lock."],
    ['Heaven knows what I think of you, and nobody at this table needs to.'],
    ["You can't ask me that in front of people! You know what my face does!"],
  ),
};

/** For the people they have wronged or helped: a second sentence, spoken to your face. */
export const YOU_STORY: Record<'ill' | 'good', VoiceLines> = {
  ill: V(
    ["{Fact}. I don't forget."],
    ['{Fact}, and I have thought of little else to say to you.'],
    ['{Fact}! You thought I forgot?!'],
    ["{Fact}, and I've been charging interest since."],
    ['{Fact}, and I have laid it before Heaven more than once.'],
    ["{Fact}. I still think about that."],
  ),
  good: V(
    ["{Fact}. I don't forget."],
    ['{Fact}, and I am not in the habit of forgetting such things.'],
    ['{Fact}! I tell everyone about that!'],
    ["{Fact}, and I've kept it on the good side of the ledger."],
    ['{Fact}, and I give thanks for it still.'],
    ["{Fact}. Nobody had ever done that for me."],
  ),
};

// ---------------------------------------------------------------- the slots

/** One slider pole seen by someone who likes them ([0]) or does not ([1]). Clauses, no full stop. */
export const TRAIT_CLAUSES: Record<SliderId, { high: [readonly string[], readonly string[]]; low: [readonly string[], readonly string[]] }> = {
  greed: {
    high: [
      ['{he} haggle{s} like other people sing', "{he}'d split a copper and argue over the crumbs", 'nobody drives a harder bargain or enjoys it more'],
      ["{he}'d sell you your own shadow and charge for the shade", 'every kindness from {him} arrives with a bill', "{he} count{s} your coin faster than you do"],
    ],
    low: [
      ["{he}'d hand you the coat off {his} back and apologise for the buttons", 'no purse of {his} has ever closed in time', '{he} give{s} things away as if they were on fire'],
      ['{he} give{s} things away chiefly so people will watch', "{he} couldn't hold on to a coin if it were nailed to {him}", 'all that giving is a way of being thanked'],
    ],
  },
  honor: {
    high: [
      ["{his} word holds when rope wouldn't", "{he}'d walk back a mile to return a copper", '{he} would own up to a crime {he} only dreamed of', "you could leave {him} alone with your dinner", 'nobody has ever caught {him} rounding a bill in {his} own favor'],
      ["{he}{is2} so upright you can hear {him} creak", '{he} {has} never let a small rule go by unloved', "{he}'d report {his} own grandmother for a late lantern"],
    ],
    low: [
      ['{he} treat{s} the truth as an opening offer', "{he} bend{s} a rule the way others bend an elbow", "{he}{is2} a rogue, but {he}{is2} an entertaining one"],
      ["{he} would swear to anything if the moon were dark enough", "{he} {has} a different story for every doorway", "{his} promises have a short shelf life"],
    ],
  },
  boldness: {
    high: [
      ["{he}'d pick a fight with a thunderstorm", '{he} walk{s} toward the noise, not away from it', "{he} never took a step back that wasn't a run-up", "{he}'d arm-wrestle a bear and complain it was short"],
      ["{he} mistake{s} being loud for being right", '{he} would rather break a door than try the handle', "{he}{is2} brave the way a falling rock is brave"],
    ],
    low: [
      ["{he}'d apologise to a goose for being in its way", "{he} look{s} twice before crossing an empty road", "{he}{is2} careful, and careful people live to be old company"],
      ['{he} flinch{es} when a door shuts', "{he} {has} never held an opinion {he} couldn't drop and run from", "{he}'d hide behind {his} own shadow if it stood still"],
    ],
  },
  warmth: {
    high: [
      ['{he} feed{s} every stray in the valley, two legs or four', "there's more heart in {him} than sense", "{he}'d apologise to the chair {he} tripped over", "nobody goes home hungry from {his} table", "{he} ask{s} how you are and then waits for the answer"],
      ['{he} fuss{es} over everybody until they surrender', "{he} smile{s} at everyone, so what's it worth", "{he}'d hug a tax collector"],
    ],
    low: [
      ["{he} thaw{s} about once a year, and it's worth the wait", "{he} never pretend{s} to like you, which saves time", "{he} say{s} little, and nobody has ever had to unsay it for {him}"],
      ['a well in winter gives a warmer welcome', 'there are fish with a friendlier look', '{he} could chill a pot by leaning over it'],
    ],
  },
  cunning: {
    high: [
      ['{he}{is2} three moves ahead and too polite to mention it', "{he} hear{s} the thing you didn't say", "there's a very quick mind behind that face", "{he} can read a room from the doorway"],
      ['{he}{is2} too clever by half, and {he} never let{s} you forget which half', "{he} answer{s} questions you haven't asked yet, and never the one you did", "whatever {he} {is} telling you, {he} {has} a second reason for it"],
    ],
    low: [
      ["there isn't a crafty bone in {him}", 'you always know what {he}{is2} thinking, because {he} say{s} it', "{he} take{s} people at their word, bless {him}"],
      ["you could sell {him} {his} own hat", '{he} {has} never met a trick {he} couldn\'t fall for', "{he}'d lose an argument with a gatepost"],
    ],
  },
};

/** Nothing about them stands out: clauses for the steady middle. */
export const TRAIT_PLAIN: [readonly string[], readonly string[]] = [
  ["{he}{is2} steadier than most and quieter about it", 'you could set a clock by {him}', "{he} turn{s} up, and that is rarer than it sounds"],
  ["there's less to {him} than {he} think{s}", 'there are fences with more to say', "{he} never quite say{s} what {he} mean{s}"],
];

/** How each crime is talked about. `deed` = after a subject (any person, past tense), `tell` = a clause, `warn` = an imperative, `pp` = after "had". */
export const CRIME_TALK: Partial<Record<FactVerb, { deed: readonly string[]; tell: readonly string[]; warn: readonly string[]; pp: string }>> = {
  skims: {
    deed: ['[skimmed coin] from the village treasury', '[dipped into] the village chest', '[took from the treasury] what belonged to everyone', '[lined a private purse] with village coin'],
    tell: [
      '{his} [fingers have been in the village chest]',
      'the [treasury gets lighter] every time {he} walk{s} past it',
      '{he} {has} been [helping {himself} to the village coin]',
    ],
    warn: ['count the treasury twice', 'keep the ledgers where {I} can see them', 'check the coin after every handshake'],
    pp: '[skimmed coin] from the village treasury',
  },
  blew_up: {
    deed: ['[blew up] {P}', '[blasted] {P} to splinters'],
    tell: ['there is a [hole in this village] with {his} name on it', '{he} [left rubble] where there used to be a roof', '{he} [brought a whole building down] and walked off dusting {his} hands'],
    warn: ['stand well clear of anything that burns', 'keep the lamp oil locked away', 'look for the nearest door first'],
    pp: '[blown up] {P}',
  },
  damaged: {
    deed: ['[smashed up] {P}', '[wrecked] {P}'],
    tell: ['{he} [broke what others built]', 'there are [splinters all over] with {his} name on them', '{he} [smashed the place up] and never lifted a broom'],
    warn: ['put away anything breakable', 'keep the hammers locked up', 'look for the nearest door first'],
    pp: '[smashed up] {P}',
  },
  stole_from: {
    deed: ['[stole from] {O}', '[robbed] {O}'],
    tell: ["{his} [hands wander into other people's pockets]", "{he} [helped {himself} to what wasn't {his}]", "things [go missing] where {he} {has} been standing"],
    warn: ['keep a hand on {my} coin', 'nail down anything {I} would miss', 'count {my} fingers after a handshake'],
    pp: '[stolen from] {O}',
  },
  assaulted: {
    deed: ['[attacked] {O}', '[went for] {O} with both fists'],
    tell: ['{he} [settle{s} arguments with {his} fists]', "{he} [left someone bleeding] and slept fine", '{he} [hit first] and never got round to asking'],
    warn: ["stay out of arm's reach", 'keep a table between {us}', 'never sit with {my} back to {him}'],
    pp: '[attacked] {O}',
  },
};

// ---------------------------------------------------------------- where they are, and how it is known

/**
 * "Where is X?" (whereabouts.ts picks the row). A row is said wherever its case arises, so:
 * `here_in` is only said under a roof and `here_out` only under the sky, and neither names a
 * thing one town has and another lacks; `{p1}` is the one place a row may name, and it is never
 * the place the speaker stands in.
 */
export const WHERE_LINES: Record<'here_in' | 'here_out' | 'saw_leave' | 'left_unsaid' | 'absent_here' | 'absent_lost' | 'road' | 'one' | 'two' | 'two_eve' | 'now_only' | 'dead', VoiceLines> = {
  here_in: V(
    ["{n}? Right here. Turn your head."],
    ["Unless my eyes deceive me, {n} is under this very roof."],
    ["{n}'s RIGHT THERE! Are you blind?"],
    ["{n} is closer than you'd like, if you were planning on being discreet."],
    ["Lift up your eyes, friend: {n} is here among us."],
    ["Um, {n} is just over there. Don't point."],
  ),
  here_out: V(
    ["{n}? Right there, out in the open. Use your eyes."],
    ["Unless my eyes deceive me, {n} is standing in plain view, not twenty paces off."],
    ["{n}'s RIGHT THERE, out in the open! Are you blind?"],
    ["{n} is standing in plain sight, which is the last place anyone thinks to look."],
    ["Lift up your eyes, friend: {n} stands under the same sky as we do, a few steps off."],
    ["Um, {n} is just over there, out in the open. Don't point."],
  ),
  // The speaker watched them go, and heard where to ({p1}).
  saw_leave: V(
    ["{n} walked off a while back. Said {he} {was} headed for {p1}."],
    ["I watched {n} take {his} leave not long since, bound, by {his} own account, for {p1}."],
    ["{n} just LEFT! Off to {p1}, {he} said! Run and you'll catch {him}!"],
    ["{n} slipped away not long ago, and was good enough to say where: {p1}. I make a note of such things."],
    ["{n} went out from among us a little while ago, and told us {he} {was} going to {p1}."],
    ["{n} left a little while ago. {He} said {p1}. I wasn't listening, I just heard."],
  ),
  // The speaker watched them go; nothing was said.
  left_unsaid: V(
    ["{n} walked off a while back. Didn't say where."],
    ["I watched {n} take {his} leave not long since, though {he} did not trouble to name a destination."],
    ["{n} just LEFT! Not a word about where! How should I know?"],
    ["{n} slipped away not long ago and named no destination, which is a habit I respect."],
    ["{n} went out from among us a little while ago, and only Heaven was told where."],
    ["{n} left a little while ago. {He} didn't say where, and I, um, didn't ask."],
  ),
  // Where the speaker stands is where they ought to be at this hour; {p1} is their other place.
  absent_here: V(
    ["{n} ought to be here. {He} {is}n't. Try {p1}."],
    ["By rights {n} should be found here at this hour, and yet, as you observe, {he} {is} not. I would inquire at {p1}."],
    ["{n} SHOULD be here, and {he} {is}n't! Try {p1}!"],
    ["This is where {n} is meant to be at this hour, and I notice {he} {is}n't. {P1} would be my next wager."],
    ["This is {n}'s place at this hour, yet {he} {is} not in it. Seek {him} at {p1}."],
    ["{n} is usually here by now. {He} {is}n't, though. Maybe {p1}? I'm only guessing."],
  ),
  // The same, for someone who has no other place.
  absent_lost: V(
    ["{n} ought to be here. {He} {is}n't, and that's all I can tell you."],
    ["By rights {n} should be found here at this hour, and I confess I cannot account for {his} absence."],
    ["{n} SHOULD be here, and {he} {is}n't! Don't ask ME where {he} went!"],
    ["This is where {n} is meant to be, and {he} {is}n't. I would pay to know where, and I don't pay lightly."],
    ["This is {n}'s place, yet {he} {is} not in it, and it is not given to me to know where {he} {has} gone."],
    ["{n} is usually here. {He} {is}n't just now, and I, um, don't know why."],
  ),
  // On the way to a place they named when they set out.
  road: V(
    ["{n}'s on the move, somewhere between one door and the next. So I hear."],
    ["{n} is abroad at present, I am told, somewhere between one threshold and another."],
    ["{n}'s out on the road somewhere, last I heard! Do I look like {his} keeper?"],
    ["{n} is between places just now, or so the talk runs, and a moving mark is the hardest to find."],
    ["{n} is on the road, by what I hear, and the road keeps its own hours."],
    ["I think {n} is walking somewhere just now. That's what I heard. I don't know where to."],
  ),
  one: V(
    ["{n} lives and works at {work}. Never far from it."],
    ["You will find {n} at {work} by day and by night; {he} {has} never seen the need for a second address."],
    ["{n}? At {work}, always at {work}! I think {he} sleep{s} standing up!"],
    ["Try {work}. {n} works there and sleeps there, which saves on boots."],
    ["{n} keeps to {work}, morning and evening, like a lamp in its niche."],
    ["{n} is usually at {work}. {He} live{s} there too, I think. I don't spy, I just notice."],
  ),
  two: V(
    ["{n}? {Work} by day, {home} after dark."],
    ["By daylight {n} may be found at {work}, and once the lanterns are lit, at {home}."],
    ["Try {work}, and if {n} isn't there, bang on the door at {home} till {he} open{s} it!"],
    ["{n} is at {work} while the sun's up and at {home} when it isn't, and I'll not ask why you want to know."],
    ["{n} labors at {work} until dusk, and takes {his} rest at {home}."],
    ["{n} works at {work}, and goes home to {home}. I could show you. Or, um, just point."],
  ),
  // The same two places, said after dark: home first.
  two_eve: V(
    ["{n}? {Home} at this hour, {work} come morning."],
    ["Now that the lanterns are lit, {n} may be found at {home}, and by daylight at {work}."],
    ["Bang on the door at {home}, and if {n} isn't in, try {work} in the morning!"],
    ["{n} is at {home} once the sun's down and at {work} while it's up, and I'll not ask why you want to know."],
    ["{n} takes {his} rest at {home} at this hour, and labors at {work} from the morning."],
    ["{n} goes home to {home} in the evening, and works at {work} by day. I could show you. Or, um, just point."],
  ),
  // One place only ({p1}): the other is where the speaker stands, and they are not here.
  now_only: V(
    ["{n}? Try {p1}."],
    ["At this hour I should look for {n} at {p1}."],
    ["{n}? {P1}! Where else, at this hour?"],
    ["At this hour, {p1}. {n} keeps regular habits, which makes {him} easy to find."],
    ["At this hour {n} is most often at {p1}."],
    ["{n} is probably at {p1} about now. I think."],
  ),
  dead: V(
    ["{n}'s in the ground. You can visit."],
    ["{n} has taken up permanent residence among the graves, I am sorry to say."],
    ["{n}'s dead! Go and pay your respects!"],
    ["{n} is where nobody can collect from {him}: up among the graves."],
    ["{n} rests with the ancestors, and I trust they have made room."],
    ["{n} died. The grave is kept nicely. I help with it, sometimes."],
  ),
};

export const SOURCE_LINES: Record<'saw' | 'mine' | 'heard' | 'lie', VoiceLines> = {
  saw: V(
    ["Saw it myself, {when}.", "I was there. It was {when}."],
    ["I had the doubtful honor of being present, {when}.", "I do not deal in hearsay: I witnessed it myself, {when}."],
    ["I SAW it! With these eyes! It was {when}!", "I was standing right there, {when}!"],
    ["I was there {when}, and I make a point of remembering what others hope I've missed.", "First-hand goods, these: I saw it, {when}."],
    ["I bear true witness: I saw it, {when}.", "Heaven placed me there to see it, {when}."],
    ["I was there, {when}. I don't think anyone noticed me.", "I saw it, {when}. I wish I hadn't been looking."],
  ),
  mine: V(
    ["That was me, {when}. What of it?"],
    ["I can speak with some authority, as it was I who did it, {when}."],
    ["That was ME, {when}! And I'd do it again!"],
    ["Ah, that. My own work, {when}, and I'd rather you didn't sign my name to it."],
    ["It was my own doing, {when}, and I answer to Heaven for it."],
    ["That was, um, me. It was {when}."],
  ),
  heard: V(
    ["{src} told me. That was {when}.", "Got it from {src}."],
    ["I have it from {src}, who was only too pleased to tell me.", "{src} confided it to me, and it happened {when}."],
    ["{src} told me, and I nearly choked!", "Ask {src}! That's who I heard it from!"],
    ["{src} let it slip, and I was careful not to look interested.", "I had it from {src}, at a fair price: I listened."],
    ["{src} told me of it, and I have no cause to doubt it.", "It came to me through {src}, and I weighed it before I believed it."],
    ["{src} told me. I hope I'm allowed to say that.", "I only know because {src} said so."],
  ),
  lie: V(
    ["That's a lie, start to finish."],
    ["A fabrication, and not even a well-tailored one."],
    ["That's a LIE, and I'll flatten whoever keeps saying it!"],
    ["Counterfeit, that one. I'd be embarrassed to pass it on."],
    ["It is false witness, and I will not carry it a step further."],
    ["That isn't true. I know it isn't. I wish people would stop."],
  ),
};
