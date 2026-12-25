// The people of Soothe: who they are, where they spend their days and what they look like. Pure data from fixed seeds,
// so both partners meet the same people with nothing sent. No three.js here (the planner and the tests import it).
import { rng } from '../../character/proc/shapes'
import type { AccessoryId, BottomStyle, HairStyle, ShoeStyle, TopStyle } from '../../character/proc/config'

export const TRAITS = ['friendly', 'shy', 'talkative', 'quiet', 'cheerful', 'serious', 'curious', 'helpful', 'relaxed', 'playful'] as const
export type Trait = (typeof TRAITS)[number]

/**
 * What a trait does to behaviour. social: joins groups and walks over to people; wave: greets players unprompted;
 * energy: walking pace, fidgets and dancing; notice: how far off they notice someone (m); laugh: how often they laugh in a chat.
 */
export const TRAIT: Record<Trait, { social: number; wave: number; energy: number; notice: number; laugh: number }> = {
  friendly: { social: 0.75, wave: 0.85, energy: 0.55, notice: 10, laugh: 0.3 },
  shy: { social: 0.3, wave: 0.15, energy: 0.35, notice: 6, laugh: 0.15 },
  talkative: { social: 0.95, wave: 0.7, energy: 0.6, notice: 11, laugh: 0.35 },
  quiet: { social: 0.25, wave: 0.25, energy: 0.3, notice: 7, laugh: 0.1 },
  cheerful: { social: 0.8, wave: 0.9, energy: 0.8, notice: 11, laugh: 0.5 },
  serious: { social: 0.4, wave: 0.2, energy: 0.45, notice: 8, laugh: 0.05 },
  curious: { social: 0.6, wave: 0.55, energy: 0.6, notice: 13, laugh: 0.25 },
  helpful: { social: 0.65, wave: 0.6, energy: 0.5, notice: 10, laugh: 0.2 },
  relaxed: { social: 0.5, wave: 0.4, energy: 0.25, notice: 8, laugh: 0.25 },
  playful: { social: 0.85, wave: 0.75, energy: 0.95, notice: 11, laugh: 0.55 },
}

export type Role = 'resident' | 'visitor' | 'vendor' | 'bartender' | 'fisher' | 'shepherd' | 'farmer' | 'camper' | 'jogger' | 'walker' | 'dogwalker'
/** clothes for the place: beach wear at the cove, warm layers on the mountain, work clothes on the farm */
export type Outfit = 'casual' | 'beach' | 'country' | 'mountain' | 'smart'

export interface Look {
  sex: 'm' | 'f'; age: 0 | 1 | 2 // young adult, adult, older
  skin: string; iris: string; height: number; build: number; head: number
  hair: HairStyle; hairColor: string; hairTip: string; fringe: boolean
  top: TopStyle; topColor: string; trim: string; bottom: BottomStyle; bottomColor: string; bottomLen: number
  shoe: ShoeStyle; shoeColor: string; acc: AccessoryId[]
}

export interface Person {
  id: number; name: string; hub: string; role: Role; trait: Trait; trait2: Trait
  /** a few words for the dialogue card: "the baker", "visiting from the coast" */
  tag: string
  /** where they say they are from (dialogue) */
  from: string
  look: Look
  /** walking speed in m/s at their easy pace */
  walk: number
  /** a friend or partner they spend the day with (both directions) */
  pal?: number
  /** a hand-written person (keeps their name and lines) */
  lines?: string[]
}

const SKIN = ['#f6d7c0', '#f2c9a8', '#e9b892', '#d9a074', '#c68a5c', '#a86d43', '#8a5534', '#6b3f26', '#4f2e1c']
const IRIS = ['#5a3a24', '#6a4128', '#3e2a1e', '#4f6a3a', '#3f5f7a', '#7a5a3a', '#2e2420', '#6f7d8c']
const HAIR = [['#2a1d16', '#4a3426'], ['#4a2e1e', '#7a4e32'], ['#6e422b', '#a1693f'], ['#1a1412', '#2e2420'], ['#8a5a2e', '#c49a5c'], ['#a8743c', '#e0c080'], ['#5a2a18', '#a4522c'], ['#3a2a22', '#5a4434']] as const
const GREY = [['#8a8580', '#d6d2cb'], ['#a9a39b', '#ece8e1'], ['#6f6a66', '#b5b0aa']] as const
/** palettes per outfit: tops, trims and bottoms (soft, warm, nothing neon: the visual direction is golden-hour daylight) */
const PAL: Record<Outfit, { tops: string[]; bottoms: string[]; trims: string[] }> = {
  casual: { tops: ['#e8dac3', '#d9a5a0', '#a9c6d8', '#c7d6b0', '#e7c98a', '#b8a6cf', '#f1e6d6', '#9fb8a0', '#d8b49a', '#8fa9c4', '#c98f7a', '#efd9a8'], bottoms: ['#506a8c', '#3e4a5c', '#8a7a62', '#5e6b4a', '#f1e6d6', '#6b5a4a', '#2f3640', '#a39580'], trims: ['#b79b7e', '#f1e6d6', '#7a5a3a', '#506a8c'] },
  beach: { tops: ['#f4ecdc', '#f2b8a0', '#8fd0d8', '#f7d36a', '#e8a2b8', '#a8dcc0', '#ffffff', '#f0a868', '#9ec9ef'], bottoms: ['#4f8ab0', '#f1e6d6', '#e8a868', '#5aa0a0', '#d86a5a', '#3e6a8a', '#f4d8a8'], trims: ['#ffffff', '#f4d8a8', '#3e6a8a'] },
  country: { tops: ['#c98f5a', '#8a6a4a', '#d8c8a8', '#a65a3a', '#7a8a5a', '#e6d6b8', '#5a6a7a'], bottoms: ['#4a5a6a', '#6a5a4a', '#3e4a3a', '#8a7a5a', '#2f3640'], trims: ['#6a4a2e', '#e6d6b8', '#3e4a3a'] },
  mountain: { tops: ['#b4473a', '#3e6a8a', '#e8b84a', '#5a7a5a', '#8a4a6a', '#d9d2c4', '#2f4a5c', '#c46a3a'], bottoms: ['#2f3640', '#3e4a5c', '#5a4a3e', '#4a4a4a'], trims: ['#f1e6d6', '#2f3640', '#d9d2c4'] },
  smart: { tops: ['#f1e6d6', '#2f4a5c', '#7a5a6a', '#e8dac3', '#5a6a4a', '#c9b49a'], bottoms: ['#2f3640', '#5a4a3e', '#3e4a5c', '#e6d6b8'], trims: ['#7a5a3a', '#f1e6d6'] },
}
const SHOE = ['#f6f2ea', '#3a2a22', '#6a4a2e', '#2f3640', '#d9a5a0', '#8a7a62']

/** names: original, from many places, so the meadow feels like somewhere people travel to */
const NAMES_F = ['Amara', 'Ines', 'Mei', 'Lena', 'Nadia', 'Sofia', 'Yuki', 'Elsa', 'Priya', 'Zara', 'Aiyana', 'Leila', 'Noor', 'Hana', 'Ada', 'Freya', 'Ivy', 'Nia', 'Cleo', 'Dara', 'Bea', 'Iris', 'Esme', 'Juno', 'Calla', 'Anouk', 'Maren', 'Vida', 'Lupe', 'Signe', 'Aster', 'Nell', 'Talia', 'Roshni', 'Kalani', 'Odette', 'Saba', 'Ilse', 'Marisol', 'Ffion', 'Ayo', 'Linnea', 'Paz', 'Suki', 'Thea', 'Wanjiru', 'Agnes', 'Rhea']
const NAMES_M = ['Kofi', 'Theo', 'Ravi', 'Jonah', 'Malik', 'Omar', 'Hugo', 'Felix', 'Tomas', 'Arjun', 'Ezra', 'Mateo', 'Kenji', 'Samir', 'Luca', 'Oskar', 'Rumi', 'Joel', 'Milo', 'Tariq', 'Lior', 'Remy', 'Kai', 'Bodhi', 'Teo', 'Emeka', 'Rafi', 'Dov', 'Anders', 'Idris', 'Mathis', 'Koa', 'Elio', 'Bastian', 'Nikhil', 'Aurelio', 'Finn', 'Hamid', 'Yusuf', 'Pavel', 'Sione', 'Gustav', 'Cormac', 'Desmond', 'Wendell', 'Augustin']
const FROM = ['the coast', 'the city past the mountains', 'Harbourlight City', 'a village up north', 'Hanami Village', 'the valley', 'far away', 'just over the hill', 'Edelweiss Valley', 'a farm in the south', 'the islands']

/** a hand-written person: name, look overrides and lines are kept, the rest is filled from the seed */
interface Named { name: string; sex: 'm' | 'f'; age: 0 | 1 | 2; role: Role; trait: Trait; trait2: Trait; tag: string; from: string; lines?: string[]; look?: Partial<Look> }
/** who lives or spends time in each place: hand-written people first, then how many more of each role */
export interface Cast { hub: string; outfit: Outfit; named?: Named[]; more: [Role, number][]; pals?: number }

export const CASTS: Cast[] = [
  { hub: 'village', outfit: 'country', pals: 2, named: [
    { name: 'Rosa', sex: 'f', age: 1, role: 'vendor', trait: 'cheerful', trait2: 'helpful', tag: 'the baker', from: 'Lindenbrook', lines: ['Fresh buns at dawn. You are early, or very late.', 'Everyone in Lindenbrook leaves the door open. Come back whenever.', 'Have you been out to the islands? Bring a friend, the swim is lovely.'], look: { hair: 'bun', hairColor: '#3a2a22', hairTip: '#6a4434', top: 'sweater', topColor: '#f1e6d6', bottom: 'skirt', bottomColor: '#8a5a4a', acc: ['earrings'] } },
    { name: 'Elder Hale', sex: 'm', age: 2, role: 'resident', trait: 'relaxed', trait2: 'helpful', tag: 'the oldest in Lindenbrook', from: 'Lindenbrook', lines: ['I planted these lindens when I was your age.', 'The village is small. The sky over it is not.', 'Sit by the well a moment. Listen.'], look: { hair: 'none', top: 'sweater', topColor: '#7d8aa8', acc: ['glasses', 'scarf'] } },
    { name: 'Tobi', sex: 'm', age: 0, role: 'resident', trait: 'playful', trait2: 'talkative', tag: 'the youngest in Lindenbrook', from: 'Lindenbrook', lines: ['Race you round the well! No, wait, I always win.', 'I found a shell by the lake. It was still warm.', 'Is that your dog? He can come to my birthday.'], look: { top: 'tee', topColor: '#e8b84a', bottom: 'shorts', hair: 'fluffy' } },
  ], more: [['resident', 7], ['visitor', 3]] },
  { hub: 'pond', outfit: 'casual', pals: 1, named: [
    { name: 'Old Wren', sex: 'f', age: 2, role: 'fisher', trait: 'quiet', trait2: 'relaxed', tag: 'fishes the pond every day', from: 'a cottage by the river', lines: ['Shh. The koi are shy today. Sit if you like.', 'Forty years at this pond and I still have not caught the moon one.', 'Fish bite best when you stop wanting them to.'], look: { hair: 'bun', top: 'sweater', topColor: '#7a9a8a', acc: ['beanie'] } },
  ], more: [['visitor', 4]] },
  { hub: 'garden', outfit: 'smart', pals: 1, more: [['visitor', 5]] },
  { hub: 'river', outfit: 'casual', more: [['fisher', 1], ['visitor', 2]] },
  { hub: 'pasture', outfit: 'country', named: [
    { name: 'Marl', sex: 'm', age: 1, role: 'shepherd', trait: 'relaxed', trait2: 'quiet', tag: 'keeps the sheep company', from: 'the hills', lines: ['The sheep do as they please. I just keep them company.', 'The lamb thinks it is the boss of the flock.', 'A quiet day is a good day.'], look: { top: 'sweater', topColor: '#a86f4a', bottom: 'trousers', shoe: 'boot', acc: ['scarf'] } },
  ], more: [['visitor', 1]] },
  { hub: 'hill', outfit: 'casual', pals: 1, more: [['visitor', 2]] },
  { hub: 'look0', outfit: 'casual', pals: 1, more: [['visitor', 2]] },
  { hub: 'look1', outfit: 'casual', more: [['visitor', 2]] },
  { hub: 'look2', outfit: 'mountain', pals: 1, more: [['visitor', 2]] },
  { hub: 'pic0', outfit: 'casual', pals: 2, more: [['visitor', 5]] },
  { hub: 'pic1', outfit: 'casual', pals: 1, more: [['visitor', 4]] },
  { hub: 'pic2', outfit: 'casual', pals: 2, more: [['visitor', 5]] },
  { hub: 'pic3', outfit: 'casual', pals: 1, more: [['visitor', 4]] },
  { hub: 'cove', outfit: 'beach', pals: 3, named: [
    { name: 'Koa', sex: 'm', age: 1, role: 'bartender', trait: 'cheerful', trait2: 'talkative', tag: 'runs the tiki bar', from: 'the islands', look: { top: 'tee', topColor: '#f7d36a', bottom: 'shorts', hair: 'fluffy', hairColor: '#1a1412', hairTip: '#3a2a22' } },
  ], more: [['visitor', 11]] },
  { hub: 'mere', outfit: 'country', pals: 2, more: [['resident', 3], ['camper', 4], ['fisher', 1]] },
  { hub: 'farm', outfit: 'country', pals: 1, more: [['farmer', 4]] },
  { hub: 'alpen', outfit: 'mountain', pals: 1, more: [['resident', 4], ['visitor', 2]] },
  { hub: 'observatory', outfit: 'mountain', pals: 1, more: [['visitor', 3]] },
  // the paths and the road loop: people passing through (hub = the route they keep to)
  { hub: 'road', outfit: 'casual', more: [['jogger', 3]] },
  { hub: 'paths', outfit: 'casual', named: [
    { name: 'Bram', sex: 'm', age: 1, role: 'walker', trait: 'curious', trait2: 'friendly', tag: 'walking the whole meadow', from: 'nowhere in particular', lines: ['Walking the whole meadow. No hurry at all.', 'I hear there are star shells hidden out there. Warm means close.', 'Ever seen deer at dusk? Walk slowly and they stay.'], look: { top: 'hoodie', topColor: '#c97b5a', acc: ['satchel', 'beanie'] } },
  ], more: [['walker', 2], ['dogwalker', 2]] },
]

const TAGS: Record<Role, string[]> = {
  resident: ['lives just here', 'has lived here for years', 'grew up nearby', 'moved here last spring'],
  visitor: ['out for the day', 'visiting for the week', 'here for the quiet', 'just passing through'],
  vendor: ['keeps the market stall'], bartender: ['runs the bar'], fisher: ['fishes here most days'], shepherd: ['minds the sheep'],
  farmer: ['works the fields', 'farms at Hayfield'], camper: ['camping by the lake', 'sleeping under canvas this week'],
  jogger: ['out for a run'], walker: ['out for a long walk'], dogwalker: ['walking the dog'],
}

const pick = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length) % a.length]

function makeLook(r: () => number, sex: 'm' | 'f', age: 0 | 1 | 2, outfit: Outfit, role: Role): Look {
  const P = PAL[outfit], old = age === 2
  const hp = old && r() < 0.8 ? pick(r, GREY) : pick(r, HAIR)
  const hairF: HairStyle[] = ['long', 'long', 'bob', 'bun', 'fluffy'], hairM: HairStyle[] = ['fluffy', 'fluffy', 'bob', 'none', 'fluffy']
  let hair = pick(r, sex === 'f' ? hairF : hairM); if (sex === 'm' && hair === 'none' && !old && r() < 0.6) hair = 'fluffy'
  const sporty = role === 'jogger'
  const top: TopStyle = sporty || outfit === 'beach' ? 'tee' : outfit === 'mountain' ? pick(r, ['hoodie', 'sweater'] as const) : pick(r, ['tee', 'sweater', 'hoodie', 'tee'] as const)
  const bottom: BottomStyle = outfit === 'beach' || sporty ? (sex === 'f' && r() < 0.35 ? 'skirt' : 'shorts') : outfit === 'mountain' ? 'trousers' : sex === 'f' && r() < 0.4 ? 'skirt' : r() < 0.12 ? 'shorts' : 'trousers'
  const acc: AccessoryId[] = []
  if ((old && r() < 0.6) || r() < 0.12) acc.push('glasses')
  if (outfit === 'mountain' && r() < 0.6) acc.push(r() < 0.5 ? 'beanie' : 'scarf')
  else if (outfit !== 'beach' && r() < 0.08) acc.push('scarf')
  if (role === 'walker' || role === 'camper' || (role === 'visitor' && r() < 0.15)) acc.push('satchel')
  if (sex === 'f' && r() < 0.3) acc.push(pick(r, ['earrings', 'bracelet', 'hairclip'] as const))
  return {
    sex, age, skin: pick(r, SKIN), iris: pick(r, IRIS),
    height: (sex === 'f' ? 1.6 : 1.7) + r() * 0.16 - (old ? 0.03 : 0), build: 0.86 + r() * 0.3, head: 1.12 + r() * 0.12,
    hair, hairColor: hp[0], hairTip: hp[1], fringe: r() < 0.6,
    top, topColor: pick(r, P.tops), trim: pick(r, P.trims), bottom, bottomColor: pick(r, P.bottoms), bottomLen: bottom === 'trousers' ? 1 : 0.85 + r() * 0.2,
    shoe: outfit === 'mountain' || outfit === 'country' ? (r() < 0.7 ? 'boot' : 'sneaker') : sex === 'f' && r() < 0.35 ? 'flat' : 'sneaker', shoeColor: pick(r, SHOE), acc,
  }
}

/** two people look alike when their silhouette and main colours match: never let that happen inside one place */
const likeness = (a: Look, b: Look) => (a.topColor === b.topColor ? 1 : 0) + (a.hair === b.hair && a.hairColor === b.hairColor ? 1 : 0) + (a.bottomColor === b.bottomColor ? 0.5 : 0) + (a.sex === b.sex ? 0.5 : 0)

function buildPeople(): Person[] {
  const out: Person[] = [], usedF = new Set<string>(), usedM = new Set<string>()
  const r = rng(91357)
  for (const c of CASTS) for (const n of c.named ?? []) (n.sex === 'f' ? usedF : usedM).add(n.name) // hand-written names are taken
  const nameFor = (sex: 'm' | 'f') => { const pool = sex === 'f' ? NAMES_F : NAMES_M, used = sex === 'f' ? usedF : usedM; for (let k = 0; k < 200; k++) { const n = pick(r, pool); if (!used.has(n)) { used.add(n); return n } } return pick(r, pool) }
  for (const c of CASTS) {
    const start = out.length
    const add = (role: Role, n: Named | null) => {
      const sex = n?.sex ?? (r() < 0.5 ? 'f' : 'm'), age = n?.age ?? ((role === 'jogger' ? (r() < 0.6 ? 0 : 1) : r() < 0.25 ? 0 : r() < 0.8 ? 1 : 2) as 0 | 1 | 2)
      let look = makeLook(r, sex, age, c.outfit, role)
      for (let k = 0; k < 12 && out.slice(start).some((o) => likeness(o.look, look) >= 2); k++) look = makeLook(r, sex, age, c.outfit, role) // no near twins in one place
      if (n?.look) look = { ...look, ...n.look }
      const trait = n?.trait ?? pick(r, TRAITS), trait2 = n?.trait2 ?? pick(r, TRAITS.filter((t) => t !== trait))
      const base = role === 'jogger' ? 3.0 : age === 2 ? 1.05 : 1.2 + 0.25 * TRAIT[trait].energy
      out.push({ id: out.length, name: n?.name ?? nameFor(sex), hub: c.hub, role, trait, trait2, tag: n?.tag ?? pick(r, TAGS[role]), from: n?.from ?? (role === 'resident' || role === 'farmer' ? 'here' : pick(r, FROM)), look, walk: base * (0.92 + r() * 0.16), lines: n?.lines })
    }
    for (const n of c.named ?? []) add(n.role, n)
    for (const [role, k] of c.more) for (let i = 0; i < k; i++) add(role, null)
    // friends and couples who spend the day together: pairs of generated visitors, residents or campers
    const free = out.slice(start).filter((p) => !p.lines && (p.role === 'visitor' || p.role === 'resident' || p.role === 'camper' || p.role === 'farmer'))
    for (let k = 0; k < (c.pals ?? 0) && free.length >= 2 * (k + 1); k++) { const a = free[2 * k], b = free[2 * k + 1]; a.pal = b.id; b.pal = a.id }
  }
  return out
}

export const PEOPLE: Person[] = buildPeople()
export const peopleIn = (hub: string) => PEOPLE.filter((p) => p.hub === hub)
