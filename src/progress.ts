// Lightweight progression, saved in localStorage only: collectibles, fish, garden, memories. No currency, no timers.
import { useSyncExternalStore } from 'react'
import { REALMS } from './three/realms'
import { REGION_DEFS } from './three/regions/defs'

export interface Plant { x: number; z: number; kind: number; water: number } // water: 0..3 watering stages
/** a journal entry: written by hand, or kept automatically for a shared moment (`img`: a small JPEG thumbnail of a photo) */
export interface Note { t: number; text: string; img?: string }
export interface Progress {
  found: number[]; fish: Record<string, number>; plants: Plant[]; notes: Note[]
  count: { marshmallow: number; tea: number; fire: number; photo: number; pup: number; talk: number; bloom: number; rainbow: number; befriend: number }
  seen: string[] // species noticed
  places: string[] // named places visited
  finds: string[] // discoveries in the destinations, `realm:spot`
  home: number // cottage light tone 0..3
  souvenirs: string[] // keys from SOUVENIRS (hunt.ts), one per finished daily treasure hunt
  hunt: { day: number; stage: number } // today's treasure hunt, so a reload keeps your place
}
export const EMPTY: Progress = { found: [], fish: {}, plants: [], notes: [], count: { marshmallow: 0, tea: 0, fire: 0, photo: 0, pup: 0, talk: 0, bloom: 0, rainbow: 0, befriend: 0 }, seen: [], places: [], finds: [], home: 0, souvenirs: [], hunt: { day: 0, stage: 0 } }
const KEY = 'soothe-progress'
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d)

/** whitelist everything read from storage */
export function cleanProgress(raw: unknown): Progress {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const arr = (v: unknown) => (Array.isArray(v) ? v : [])
  const c = (o.count && typeof o.count === 'object' ? o.count : {}) as Record<string, unknown>
  const fish: Record<string, number> = {}
  if (o.fish && typeof o.fish === 'object') for (const [k, v] of Object.entries(o.fish).slice(0, 40)) fish[k.slice(0, 30)] = Math.max(0, Math.min(9999, num(v)))
  return {
    found: [...new Set(arr(o.found).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 200))],
    fish,
    plants: arr(o.plants).slice(0, 40).map((p: Record<string, unknown>) => ({ x: num(p?.x), z: num(p?.z), kind: Math.max(0, Math.min(4, Math.floor(num(p?.kind)))), water: Math.max(0, Math.min(3, Math.floor(num(p?.water)))) })),
    notes: arr(o.notes).slice(-60).map((n: Record<string, unknown>) => ({ t: num(n?.t), text: String(n?.text ?? '').slice(0, 280), ...(isThumb(n?.img) ? { img: n.img } : {}) })).filter((n) => n.text),
    count: { marshmallow: num(c.marshmallow), tea: num(c.tea), fire: num(c.fire), photo: num(c.photo), pup: num(c.pup), talk: num(c.talk), bloom: num(c.bloom), rainbow: num(c.rainbow), befriend: num(c.befriend) },
    seen: [...new Set(arr(o.seen).filter((s): s is string => SPECIES.includes(s as string)))],
    places: [...new Set(arr(o.places).filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, 30)))].slice(0, 80),
    finds: [...new Set(arr(o.finds).filter((s): s is string => typeof s === 'string' && /^[a-z]+:[a-z0-9-]+$/i.test(s)).map((s) => s.slice(0, 48)))].slice(0, 300),
    home: Math.max(0, Math.min(3, Math.floor(num(o.home)))),
    souvenirs: [...new Set(arr(o.souvenirs).filter((s): s is string => typeof s === 'string' && /^[a-z]{2,16}$/.test(s)))].slice(0, 40),
    hunt: { day: Math.max(0, Math.floor(num((o.hunt as Record<string, unknown> | undefined)?.day))), stage: Math.max(0, Math.min(5, Math.floor(num((o.hunt as Record<string, unknown> | undefined)?.stage)))) },
  }
}

const isThumb = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/jpeg;base64,') && v.length < 80000
const MAX_PHOTOS = 16 // thumbnails kept in the album; older entries keep their words and drop the picture

/** Keep a moment in the journal. The same words within 10 minutes count once (a hug back and forth is one memory). */
export function remember(text: string, img?: string) {
  const now = Date.now()
  if (!img && cur.notes.some((n) => n.text === text && now - n.t < 600_000)) return
  update((s) => {
    s.notes.push({ t: now, text: text.slice(0, 280), ...(img && isThumb(img) ? { img } : {}) })
    let pics = 0
    for (let i = s.notes.length - 1; i >= 0; i--) if (s.notes[i].img && ++pics > MAX_PHOTOS) delete s.notes[i].img
    s.notes = s.notes.slice(-60)
    return s
  })
}

let cur: Progress = (() => { try { return cleanProgress(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return cleanProgress(null) } })()
const subs = new Set<() => void>()
export const getProgress = () => cur
export function update(f: (p: Progress) => Progress) {
  cur = f(structuredClone(cur))
  try { localStorage.setItem(KEY, JSON.stringify(cur)) } catch { /* private mode: still applies this visit */ }
  subs.forEach((s) => s())
}
export const useProgress = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, getProgress)

export const SPECIES = ['rabbit', 'deer', 'duck']
export const FISH_TOTAL = 9, COLLECT_TOTAL = 24 // the old waters' fish (the badge); the lagoon's three have their own
export interface Badge { id: string; name: string; hint: string; done: (p: Progress) => boolean }
const fishKinds = (p: Progress) => Object.keys(p.fish).length
export const BADGES: Badge[] = [
  { id: 'first-fish', name: 'First catch', hint: 'Catch a fish.', done: (p) => fishKinds(p) >= 1 },
  { id: 'angler', name: 'Patient angler', hint: 'Catch 5 kinds of fish.', done: (p) => fishKinds(p) >= 5 },
  { id: 'sea-fish', name: 'Reef keeper', hint: 'Catch the three fish of the Palm Cove lagoon.', done: (p) => ['Blue tang', 'Sunset wrasse', 'Pearl angelfish'].every((n) => p.fish[n]) },
  { id: 'all-fish', name: 'The whole pond', hint: `Catch all ${FISH_TOTAL} kinds.`, done: (p) => fishKinds(p) >= FISH_TOTAL },
  { id: 'star-6', name: 'Sharp eyes', hint: 'Find 6 star shells.', done: (p) => p.found.length >= 6 },
  { id: 'star-all', name: 'Shell collector', hint: `Find all ${COLLECT_TOTAL} star shells.`, done: (p) => p.found.length >= COLLECT_TOTAL },
  { id: 'camp', name: 'Fireside', hint: 'Light a campfire.', done: (p) => p.count.fire >= 1 },
  { id: 'smore', name: 'Toasty', hint: 'Toast 3 marshmallows.', done: (p) => p.count.marshmallow >= 3 },
  { id: 'tea', name: 'Tea time', hint: 'Brew a pot of tea.', done: (p) => p.count.tea >= 1 },
  { id: 'garden', name: 'Green fingers', hint: 'Plant 5 flowers.', done: (p) => p.plants.length >= 5 },
  { id: 'bloom', name: 'In full bloom', hint: 'Water a flower until it blooms.', done: (p) => p.plants.some((x) => x.water >= 3) },
  { id: 'photo', name: 'Memory keeper', hint: 'Take 3 photos.', done: (p) => p.count.photo >= 3 },
  { id: 'wild', name: 'Naturalist', hint: 'Spot a rabbit, a deer and a duck.', done: (p) => SPECIES.every((s) => p.seen.includes(s)) },
  { id: 'chat', name: 'Friendly face', hint: 'Chat with 3 villagers.', done: (p) => p.count.talk >= 3 },
  { id: 'isles', name: 'Island hopper', hint: 'Swim out to all 3 islands.', done: (p) => ['Heron Isle', 'Pebble Isle', 'Willow Isle'].every((n) => p.places.includes(n)) },
  { id: 'village', name: 'Neighbour', hint: 'Visit Lindenbrook.', done: (p) => p.places.includes('Lindenbrook') },
  { id: 'pup', name: 'Good friend', hint: 'Treat or brush Paapie 5 times.', done: (p) => p.count.pup >= 5 },
  { id: 'travel', name: 'Wanderers', hint: 'Visit every destination.', done: (p) => REALMS.every((r) => p.places.includes(r.name)) },
  { id: 'find-10', name: 'Curious', hint: 'Make 10 discoveries.', done: (p) => p.finds.length >= 10 },
  { id: 'far-corners', name: 'Far corners', hint: 'Make every discovery in Hayfield, Long Mere, Frostcrown and Palm Cove.', done: (p) => REGION_DEFS.every((r) => r.spots.every((s) => s.kind !== 'find' || p.finds.includes(`${r.key}:${s.key}`))) },
  { id: 'grand-tour', name: 'Grand tour', hint: 'Take in the view from each region\'s best seat: Hayfield, Long Mere, Frostcrown and Palm Cove.', done: (p) => ['farm', 'mere', 'frost', 'cove'].every((k) => p.finds.includes(`tour:${k}`)) },
  { id: 'four-corners', name: 'Four corners', hint: 'Visit Hayfield, Long Mere, Frostcrown and Palm Cove.', done: (p) => ['Hayfield', 'Long Mere', 'Frostcrown', 'Palm Cove'].every((n) => p.places.includes(n)) },
  { id: 'find-all', name: 'Seen it all', hint: 'Make every discovery in every destination.', done: (p) => REALMS.every((r) => r.spots.every((s) => s.kind !== 'find' || p.finds.includes(`${r.key}:${s.key}`))) },
  { id: 'starbloom', name: 'Starbloom', hint: 'Find a rare starbloom while it is open.', done: (p) => p.count.bloom >= 1 },
  { id: 'starbloom-5', name: 'Bloom chaser', hint: 'Find 5 starblooms.', done: (p) => p.count.bloom >= 5 },
  { id: 'rainbow', name: 'After the rain', hint: 'See a rainbow.', done: (p) => p.count.rainbow >= 1 },
  { id: 'gentle', name: 'Gentle friend', hint: 'Keep low and still until a deer or rabbit comes to you.', done: (p) => p.count.befriend >= 1 },
  { id: 'treasure', name: 'Treasure hunters', hint: 'Finish a daily treasure hunt.', done: (p) => p.souvenirs.length >= 1 },
  { id: 'souvenir-7', name: 'Cabinet of wonders', hint: 'Collect 7 different souvenirs.', done: (p) => p.souvenirs.length >= 7 },
  { id: 'note', name: 'Dear diary', hint: 'Write a memory.', done: (p) => p.notes.length >= 1 },
]
