// What people say: greetings when you come near, a conversation when you stop to talk, chatter between friends and
// small reactions. All local data, shaped by personality (the same thought sounds different from a shy person and a
// playful one) and by the moment (the weather, the time of day, what they are doing, whether your partner is with you).
// Line choice is a hash of who, what and how many times, so nobody repeats themselves and both screens agree.
import { TRAIT, type Person, type Trait } from './people'
import type { Act } from './plan'
import type { HubKind, Phase } from './places'

export interface Ctx {
  phase: Phase; weather: string; season: string; place: string; kind: HubKind; act: Act
  /** your partner's name when they are standing with you */
  pal: string | null
  /** Paapie is close by */
  pup: boolean
  /** a place worth visiting, with directions from here */
  tip: { name: string; where: string; why: string } | null
  /** how many times you have talked before */
  met: number
}
export interface Option { key: string; text: string }

const pick = <T>(a: readonly T[], h: number) => a[Math.floor(Math.abs(h) * 7919) % a.length]
const h3 = (a: number, b: number, c = 0) => { const n = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return n - Math.floor(n) }
const first = (s: string) => s.split(/(?<=[.!?])\s/)[0]
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** the same thought, in each personality's voice */
export function voice(t: Trait, core: string, seed: number): string {
  switch (t) {
    case 'shy': return pick(['Oh! Um… ', 'Oh, hi… ', 'Sorry, I… ', ''], seed) + lower(first(core))
    case 'quiet': return first(core)
    case 'talkative': return core + ' ' + pick(['Honestly, I could talk about it all day.', 'Sorry, I do go on.', 'Anyway! Where was I?', 'I tell everyone that.'], seed)
    case 'cheerful': return core.replace(/\.(\s|$)/, '!$1')
    case 'serious': return core.replace(/!/g, '.')
    case 'curious': return core + ' ' + pick(['What about you?', 'Have you noticed that too?', 'Where did you come in from?', 'What brought you out here?'], seed)
    case 'helpful': return core + ' ' + pick(['If you need anything, just ask.', 'Happy to point the way.', 'Mind how you go on the steep bits.'], seed)
    case 'relaxed': return pick(['Mm. ', 'Ah. ', '', 'Hey. '], seed) + core
    case 'playful': return core + ' ' + pick(['Race you there?', 'Bet you can\'t sit still that long.', 'Don\'t tell anyone I said so.', 'Ha!'], seed)
    default: return core
  }
}

/* ------------------------------------------------------------------ greetings (a bubble as you come near) ------------------------------------------------------------------ */

const HELLO: Record<Trait, string[]> = {
  friendly: ['Hello there!', 'Hi! Lovely to see you.', 'Oh, hello!', 'Good to see a friendly face.'],
  shy: ['…hi.', 'Oh. Hello.', '*a small wave*', 'H-hi.'],
  talkative: ['Hello hello! Isn\'t it a day?', 'Oh, you\'re just in time. Hello!', 'Hi! Have you been here long?', 'Hey! Come and say hello.'],
  quiet: ['Hello.', '*a nod*', 'Hey.', 'Evening.'],
  cheerful: ['Hiya!', 'Hello, sunshine!', 'Oh, hi! What a day!', 'Hey hey!'],
  serious: ['Good day.', 'Hello.', 'Afternoon.', 'Ah. Hello.'],
  curious: ['Oh, hello! Where are you off to?', 'Hi! Haven\'t seen you before.', 'Hello! Exploring?', 'Hey, what brings you here?'],
  helpful: ['Hello! Need directions?', 'Hi there. Finding your way all right?', 'Hello! Lost, or just wandering?', 'Morning! Anything I can help with?'],
  relaxed: ['Hey.', 'Hiya. No rush.', 'Hello, friend.', 'Mm, hello.'],
  playful: ['Boo! Ha, hello.', 'Tag, you\'re it! Kidding. Hi!', 'Ooh, a visitor!', 'Hello, stranger!'],
}
const MOMENT: Record<string, string[]> = {
  rain: ['Bit wet today, isn\'t it?', 'The rain makes everything smell green.', 'Don\'t mind the rain, it never stays.'],
  storm: ['Hear that thunder? Cosy, if you\'re indoors.', 'Quite a storm rolling over.'],
  snow: ['Snow! Mind your step.', 'Isn\'t the snow quiet?'],
  mist: ['Soft and misty today.', 'Can barely see the hills in this mist.'],
  morning: ['Lovely morning.', 'Early start for you too?', 'Morning! The air\'s so fresh.'],
  afternoon: ['Beautiful weather today, isn\'t it?', 'Warm one today.', 'Perfect afternoon.'],
  evening: ['The sky\'s turning gold.', 'Stay for the sunset, it\'s worth it.', 'Lovely evening.'],
  night: ['Look at all those stars.', 'Out late too?', 'Quiet night. I like it.'],
  beach: ['The water\'s lovely today.', 'Mind the hot sand!'],
  mountain: ['Thin air up here, isn\'t it?', 'You can see for miles.'],
}
/** a short greeting with a little of the moment in it; never the same twice in a row for one person */
export function greeting(p: Person, c: Ctx, n: number): string {
  if (p.lines && n % 3 === 1) return p.lines[n % p.lines.length]
  const base = pick(HELLO[p.trait], h3(p.id, n))
  if (p.trait === 'shy' || p.trait === 'quiet') return base
  const w = c.weather !== 'clear' ? c.weather : ['morning', 'afternoon', 'evening', 'night'][c.phase]
  const extra = h3(p.id, n, 1) < 0.5 && c.kind === 'beach' ? MOMENT.beach : h3(p.id, n, 1) < 0.5 && c.kind === 'mountain' ? MOMENT.mountain : MOMENT[w]
  return h3(p.id, n, 2) < 0.55 ? `${base} ${pick(extra, h3(p.id, n, 3))}` : base
}

/* ------------------------------------------------------------------ a conversation ------------------------------------------------------------------ */

const DOING: Partial<Record<Act, string[]>> = {
  fish: ['Fishing. Well, mostly sitting with a rod and thinking.', 'Waiting for a bite. Any minute now. Any minute.', 'Fishing. The fish are winning today.'],
  read: ['Reading. Just got to the good part.', 'A book about lighthouses. Strangely gripping.', 'Reading the same page for the third time, honestly. Too much to look at.'],
  photo: ['Taking pictures. The light here keeps changing.', 'Trying to catch the view. The camera never quite gets it.', 'Photographs. I have about four hundred of this exact spot.'],
  watch: ['Just watching. The sky does all the work.', 'Waiting for the colours to change.', 'Sitting and looking. It\'s underrated.'],
  sunbathe: ['Soaking up the sun. Doctor\'s orders.', 'Doing absolutely nothing, very carefully.', 'Lying here until I turn golden.'],
  swim: ['Swimming! The water\'s perfect.', 'Cooling off.'],
  volley: ['Volleyball! We need more players, honestly.', 'Losing at volleyball. Gracefully.'],
  shop: ['Picking out bread. It all looks good.', 'Browsing. I always end up with more than I meant to.'],
  vend: ['Keeping the stall. Buns, apples, honey, the usual.', 'Selling bread. The cinnamon ones go first.'],
  tend: ['Mixing cocoa in coconuts. Best job on the coast.', 'Keeping everyone cool and happy.'],
  work: ['Weeding. The weeds don\'t take days off, so neither do I.', 'Checking the crops. They\'re coming on nicely.'],
  campfire: ['Keeping the fire company.', 'Toasting things. Mostly my hands.'],
  picnic: ['Having a picnic. There\'s plenty, if you\'re hungry.', 'Lunch on the grass. Best kind.'],
  stargaze: ['Counting stars. I\'ve lost count four times.', 'Looking for the shooting stars.'],
  dance: ['Dancing! Don\'t look too closely.', 'There\'s music in my head. Join in!'],
  chat: ['Just catching up with a friend.', 'Talking about nothing much. The best kind of talk.'],
  eat: ['Having a bite. The pastries here are dangerous.', 'Second breakfast.'],
  drink: ['Something warm to drink. Lovely.', 'Just a drink and a sit.'],
  stretch: ['Stretching. My back sends its regards.', 'Warming up before a walk.'],
  phone: ['Sending a picture of this view to my sister.', 'Checking the weather. It says "nice". Accurate.'],
  walk: ['Out for a walk. No particular plan.', 'Just heading over there. Nowhere urgent.'],
  jog: ['Morning run! Can\'t stop or I\'ll never start again.', 'Running the loop. Three more to go.'],
  sit: ['Resting my legs a while.', 'Sitting. It\'s a good bench.'],
  idle: ['Not much! Just enjoying being outside.', 'Taking a moment. You should too.', 'Waiting for a friend. They\'re always late.'],
}
const LIVE: Record<string, string[]> = {
  here: ['Born and raised right here. Wouldn\'t live anywhere else.', 'All my life. I know every stone.', 'Here, yes. Just over there.'],
  away: ['No, I\'m visiting from {from}. Wish I\'d come sooner.', 'Not really. I came from {from} for the quiet.', 'Visiting. Back to {from} at the end of the week, sadly.'],
}
const WEATHER: Record<string, string[]> = {
  clear: ['Couldn\'t ask for better.', 'Not a cloud in the sky. Well, nearly.', 'It\'s the kind of day you remember.'],
  rain: ['I like the rain. Everything slows down.', 'The plants are loving it, at least.', 'It\'ll pass. It always does.'],
  storm: ['Bit dramatic, isn\'t it? I love a storm from a doorway.', 'Count between the flash and the thunder. Further every time.'],
  snow: ['Snow makes everything hush.', 'I keep catching flakes on my tongue when nobody\'s looking.'],
  mist: ['Like walking through a cloud.', 'The mist makes everything feel secret.'],
}

/** the four things you can say, picked for the moment (with "Goodbye" always last) */
export function menu(_p: Person, c: Ctx, used: Set<string>): Option[] {
  const all: Option[] = [
    { key: 'weather', text: c.weather === 'clear' ? (c.phase === 3 ? 'Lovely night, isn\'t it?' : 'Beautiful weather today.') : c.weather === 'rain' || c.weather === 'storm' ? 'Some weather we\'re having!' : 'Isn\'t it pretty out here?' },
    { key: 'live', text: 'Do you live around here?' },
    { key: 'visit', text: 'What places should I visit?' },
    { key: 'doing', text: 'What are you up to?' },
  ]
  if (c.pal) all.splice(1, 0, { key: 'pal', text: `This is ${c.pal}. We're exploring together.` })
  if (c.pup) all.push({ key: 'pup', text: 'Have you met Paapie?' })
  if (c.kind === 'village' || c.kind === 'beach') all.push({ key: 'food', text: 'Where can I get something to eat?' })
  const left = all.filter((o) => !used.has(o.key)).slice(0, 4)
  left.push({ key: 'bye', text: used.size ? 'Thanks. See you around!' : 'Just saying hello!' })
  return left
}

/** the first thing they say when you stop to talk */
export function opener(p: Person, c: Ctx): string {
  const s = h3(p.id, c.met, 11)
  if (c.met > 0) return voice(p.trait, pick(['Oh, it\'s you again! Hello.', 'Back again? I\'m glad.', 'Hello again! I was hoping you\'d come by.'], s), s)
  if (p.lines) return p.lines[0]
  const intro = pick(['I\'m {name}.', 'Name\'s {name}, by the way.', 'I\'m {name}. Nice to meet you.'], s).replace('{name}', p.name)
  const q = pick(c.kind === 'beach' ? ['Are you enjoying the beach?', 'Isn\'t the water a colour?'] : c.phase === 2 ? ['Are you staying for the sunset?', 'Are you enjoying the evening?'] : c.phase === 3 ? ['Out for a night walk?', 'Can\'t sleep either?'] : ['Are you enjoying your time here?', 'First time out this way?'], s * 3)
  return voice(p.trait, `${intro} ${q}`, s)
}

/** their answer to what you said */
export function answer(p: Person, key: string, c: Ctx, n: number): string {
  const s = h3(p.id, n, key.length * 13 + 1)
  let core: string
  switch (key) {
    case 'weather': core = pick(WEATHER[c.weather] ?? WEATHER.clear, s) + (c.phase === 2 ? ' And the light right now!' : ''); break
    case 'live': core = pick(p.from === 'here' || p.from === 'Lindenbrook' ? LIVE.here : LIVE.away, s).replace('{from}', p.from); break
    case 'visit': core = c.tip ? `${pick(['You should see', 'Have you been to', 'Go and find', 'Don\'t miss'], s)} ${c.tip.name}. ${c.tip.why} It's ${c.tip.where}.` : 'Honestly? Right here is pretty good.'; break
    case 'doing': core = pick(DOING[c.act] ?? DOING.idle!, s); break
    case 'pal': core = pick([`Hello, ${c.pal}! You two look happy.`, `Nice to meet you, ${c.pal}. Look after each other.`, `Hi, ${c.pal}! Exploring together is the best way.`], s); break
    case 'pup': core = pick(['The little dog? We\'re old friends. Paapie gets a biscuit every time.', 'Paapie! Everyone round here knows Paapie.', 'Is that Paapie? Hello, good dog!'], s); break
    case 'food': core = c.kind === 'beach' ? 'The tiki bar does a warm cocoa in a coconut. Trust me.' : 'Rosa\'s stall, by the well. Get there early for the cinnamon buns.'; break
    default: core = pick(['It was lovely to meet you.', 'Take care now.', 'Enjoy the rest of your day!', 'Come back any time.'], s)
  }
  // a hand-written person keeps their own voice; the rest speak in their personality's
  return p.lines && key === 'doing' ? p.lines[(n + 1) % p.lines.length] : voice(p.trait, core, s)
}
export function farewell(p: Person, c: Ctx, n: number): string {
  const s = h3(p.id, n, 29)
  const core = pick(c.phase === 3 ? ['Goodnight! Sleep well.', 'Night! Watch for shooting stars.'] : c.phase === 2 ? ['Enjoy the sunset!', 'Have a lovely evening.'] : ['Take care!', 'Enjoy your day!', 'See you around!', 'Bye now!'], s)
  return p.trait === 'shy' || p.trait === 'quiet' ? first(core) : core
}

/* ------------------------------------------------------------------ between friends, and small reactions ------------------------------------------------------------------ */

const CHAT: Record<string, string[]> = {
  any: ['…and then the goat just walked into the bakery.', 'Did you see the sky last night?', 'I keep meaning to try the cave.', 'Honestly, the best part was the soup.', 'No! Really?', 'That\'s exactly what I said.', 'We should do this more often.', 'Remember that summer by the lake?', 'I\'ve been sleeping so well out here.', 'She said yes, by the way!', 'Your hair looks nice like that.', 'I think it might rain later.', 'Let\'s walk up the hill after.', 'I found a star shell once. Still have it.', 'Ha! Stop it.', 'Wait, say that again.', 'Mm-hm.', 'You always say that!'],
  village: ['Rosa\'s buns are better than ever.', 'The lindens are flowering early.', 'Elder Hale told that story again.', 'Is the well water always this cold?'],
  beach: ['Sun cream. Seriously.', 'Last one in buys the cocoa!', 'Did you see that fish jump?', 'I could live here.'],
  lake: ['The water\'s like glass today.', 'Heard a heron this morning.', 'Who\'s doing the sandwiches?'],
  park: ['The roses are out.', 'Have you seen the koi?', 'This bench is my favourite.'],
  view: ['You can see the whole meadow.', 'Look, there\'s the village!', 'I could stay up here for hours.'],
  farm: ['The wheat\'s nearly ready.', 'Mind the scarecrow, he\'s moody.', 'Tea after this?'],
  mountain: ['Is it colder than yesterday?', 'The observatory\'s open tonight.', 'My legs will feel that climb tomorrow.'],
  night: ['Look, a shooting star!', 'It\'s so quiet.', 'Shall we head back soon?'],
}
/** one line of a conversation between people (both screens show the same, from the turn's hash) */
export function chatter(kind: HubKind, phase: Phase, h: number): string {
  const local = CHAT[kind] ?? [], pool = phase === 3 && h < 0.3 ? CHAT.night : h < 0.35 && local.length ? local : CHAT.any
  return pick(pool, h * 1.7)
}
const REACT: Record<string, Partial<Record<Trait, string[]>> & { any: string[] }> = {
  run: { any: ['Whoa!', 'Careful!', 'Someone\'s in a hurry.'], playful: ['Race you!', 'Wheee!'], serious: ['Slow down there.'], shy: ['Oh!'], cheerful: ['Go go go!'] },
  bump: { any: ['Oh, excuse me.', 'Pardon me!', 'Sorry!'], quiet: ['Oh.'], playful: ['Beep beep!'] },
  pup: { any: ['Hello, pup!', 'Aww, look at you!', 'Who\'s a good dog?'], serious: ['A fine dog.'] },
  wave: { any: ['*waves back*', 'Hello!', 'Hi there!'] },
  leave: { any: ['Bye!', 'See you!', 'Take care!'] },
}
export function reaction(p: Person, kind: keyof typeof REACT, n: number): string {
  const R = REACT[kind], own = R[p.trait]
  return pick(own && h3(p.id, n, 41) < 0.6 ? own : R.any, h3(p.id, n, 43))
}
/** how chatty someone is about greeting a player who comes near */
export const waves = (p: Person) => TRAIT[p.trait].wave
