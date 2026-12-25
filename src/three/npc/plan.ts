// The daily life of the people of Soothe, as pure functions of the wall clock. Each place runs on blocks of about two
// minutes; for every block a seeded plan says who is out, who sits with whom, who fishes, who has gone home. Within a
// block a person finishes what they were doing, sets off (each at their own moment), walks a real route to their next
// spot and stays there. Both partners compute the same plan from the same clock, so nothing is sent over the network;
// only how people react to a player is local (agent.ts).
import { rng } from '../../character/proc/shapes'
import { PEOPLE, TRAIT, type Person } from './people'
import { ROUTES, along, hub, ringSlot, type Hub, type Phase, type Post, type Slot, type Spot, type SpotKind } from './places'
import { onPoly, polyLen, type NavGrid } from './nav'

type P2 = [number, number]
export type Act =
  | 'idle' | 'chat' | 'sit' | 'read' | 'eat' | 'drink' | 'phone' | 'photo' | 'watch' | 'fish' | 'sunbathe' | 'swim' | 'volley'
  | 'shop' | 'vend' | 'tend' | 'work' | 'campfire' | 'picnic' | 'stargaze' | 'dance' | 'stretch' | 'home' | 'walk' | 'jog'

export interface Group { id: number; spot: number; members: number[]; act: Act }
export interface Assign { spot: number; slot: number; n: number; act: Act; group: Group | null }
export interface BlockPlan { assign: Map<number, Assign>; groups: Group[] }
export interface Env { phase: Phase; wet: boolean }

/** where someone is meant to be right now */
export interface NpcState {
  mode: 'at' | 'walk' | 'hidden'
  x: number; z: number; yaw: number
  act: Act; post: Post
  hub: Hub | null; spot: Spot | null; slot: Slot | null; group: Group | null; k: number; n: number
  /** walking: speed (m/s) and pace (0 walk .. 1 run); at a spot: when they arrived and when they will leave */
  speed: number; run: number; t0: number; t1: number
  /** the next spot while walking (they know where they are going) */
  next: Act
}
export const blankState = (): NpcState => ({ mode: 'hidden', x: 0, z: 0, yaw: 0, act: 'idle', post: 'stand', hub: null, spot: null, slot: null, group: null, k: 0, n: 1, speed: 0, run: 0, t0: 0, t1: 0, next: 'idle' })

/** a stable 0..1 hash of a few integers */
export const hash = (a: number, b = 0, c = 0) => { const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n) }
const strHash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) }

const SOCIAL: SpotKind[] = ['ring', 'blanket', 'fire', 'lamp', 'seat', 'bench']
const CAP: Partial<Record<SpotKind, number>> = { ring: 4, blanket: 4, fire: 6, lamp: 3 }
/** what a spot is for, by kind, when someone is there on their own */
function soloAct(kind: SpotKind, p: Person, env: Env, h: Hub, r: () => number): Act {
  const t = p.trait
  switch (kind) {
    case 'bench': return env.phase === 2 && (h.kind === 'view' || h.kind === 'lake') ? 'watch' : r() < 0.35 ? 'read' : r() < 0.4 ? 'phone' : env.phase === 0 && r() < 0.3 ? 'eat' : 'sit'
    case 'seat': return r() < 0.5 ? 'drink' : 'eat'
    case 'view': return env.phase === 2 ? 'watch' : t === 'curious' || r() < 0.55 ? 'photo' : 'watch'
    case 'shore': return 'fish'
    case 'sand': return env.phase === 3 ? 'stargaze' : h.kind === 'beach' ? (r() < 0.75 ? 'sunbathe' : 'read') : 'watch'
    case 'swim': return 'swim'
    case 'shop': return 'shop'
    case 'bar': return 'drink'
    case 'crop': return 'work'
    case 'vend': return 'vend'
    case 'tend': return 'tend'
    case 'door': return 'home'
    case 'blanket': return r() < 0.5 ? 'read' : 'picnic'
    case 'fire': return 'campfire'
    default: return env.phase === 0 && TRAIT[t].energy > 0.5 && r() < 0.4 ? 'stretch' : r() < 0.35 ? 'phone' : t === 'curious' && r() < 0.5 ? 'photo' : 'idle'
  }
}
/** may a spot of this kind be used now */
function open(kind: SpotKind, env: Env, h: Hub): boolean {
  switch (kind) {
    case 'fire': case 'lamp': return env.phase >= 2
    case 'volley': return env.phase <= 2 && !env.wet
    case 'swim': return env.phase <= 1 && !env.wet
    case 'sand': return env.phase === 3 ? h.kind === 'view' || h.kind === 'mountain' : env.phase <= 1 && !env.wet
    case 'shop': case 'bar': case 'vend': case 'tend': return env.phase <= 2
    case 'crop': return env.phase <= 1
    case 'blanket': return !env.wet && env.phase <= 2
    default: return true
  }
}
/** how likely someone is to be out at all (the rest are at home or gone for the day) */
function outChance(p: Person, env: Env): number {
  const wet = env.wet ? 0.55 : 1
  switch (p.role) {
    case 'resident': case 'farmer': return [0.85, 0.95, 0.85, 0.3][env.phase] * (env.wet ? 0.7 : 1)
    case 'vendor': case 'bartender': return env.phase === 3 ? 0 : 1
    case 'fisher': return env.phase === 3 ? 0 : wet
    case 'shepherd': return env.phase === 3 ? 0.1 : 1
    case 'camper': return 1
    default: return [0.75, 0.95, 0.8, 0.22][env.phase] * wet
  }
}

/** plan one block of one place: who is out, the groups, every seat taken at most once */
export function planBlock(h: Hub, people: Person[], b: number, env: Env): BlockPlan {
  const r = rng(strHash(h.key) * 1013 + b * 7 + env.phase * 131 + (env.wet ? 17 : 0))
  const assign = new Map<number, Assign>(), groups: Group[] = []
  const used = h.spots.map((s) => new Array<number>(s.slots.length).fill(-1))
  const isOpen = h.spots.map((s) => open(s.kind, env, h))
  const doors = h.spots.map((s, i) => (s.kind === 'door' ? i : -1)).filter((i) => i >= 0)
  const takeSlot = (si: number, id: number) => { const u = used[si], k = u.indexOf(-1); if (k < 0) return -1; u[k] = id; return k }
  const freeSlots = (si: number) => used[si].filter((v) => v < 0).length
  const home = (p: Person) => { const d = doors.length ? doors[p.id % doors.length] : -1 - (p.id % Math.max(1, h.exits.length)); assign.set(p.id, { spot: d, slot: 0, n: 1, act: 'home', group: null }) }
  const byKind = (k: SpotKind) => h.spots.map((s, i) => (s.kind === k && isOpen[i] ? i : -1)).filter((i) => i >= 0)

  // who is out: decided per pair, so friends go out (and home) together
  const out: Person[] = []
  for (const p of people) {
    if (p.pal !== undefined && p.pal < p.id && people.some((q) => q.id === p.pal)) continue
    const pals = [p, ...people.filter((q) => q.id === p.pal)]
    if (r() < outChance(p, env)) out.push(...pals); else pals.forEach(home)
  }
  // jobs first: the baker at the stall, the barman, fishers on a shore, farmers in the crops, the shepherd by the sheep
  const rest: Person[] = []
  for (const p of out) {
    const job = p.role === 'vendor' ? 'vend' : p.role === 'bartender' ? 'tend' : p.role === 'fisher' ? 'shore' : p.role === 'farmer' && env.phase <= 1 ? 'crop' : p.role === 'shepherd' ? 'view' : null
    const si = job ? byKind(job as SpotKind).find((i) => freeSlots(i) > 0) : undefined
    if (si !== undefined && (p.role !== 'farmer' || r() < 0.75)) { const k = takeSlot(si, p.id); assign.set(p.id, { spot: si, slot: k, n: 1, act: soloAct(h.spots[si].kind, p, env, h, r), group: null }) }
    else if (job && (p.role === 'vendor' || p.role === 'bartender')) home(p)
    else rest.push(p)
  }
  // units: a pair of friends moves as one
  const units: Person[][] = []
  for (const p of rest) { if (p.pal !== undefined && rest.some((q) => q.id === p.pal)) { if (p.pal > p.id) units.push([p, rest.find((q) => q.id === p.pal)!]) } else units.push([p]) }
  for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [units[i], units[j]] = [units[j], units[i]] }

  // a game of volleyball when enough lively people are about
  const vs = byKind('volley')[0]
  if (vs !== undefined) {
    const keen = units.filter((u) => u.length === 1 && TRAIT[u[0].trait].energy > 0.45)
    const n = keen.length >= 4 && r() < 0.8 ? 4 : keen.length >= 2 && r() < 0.6 ? 2 : 0
    if (n) { const g: Group = { id: strHash(h.key) * 31 + b * 13 + 1, spot: vs, members: [], act: 'volley' }
      keen.slice(0, n).forEach((u, k) => { const slot = n === 2 ? k * 2 : k; used[vs][slot] = u[0].id; g.members.push(u[0].id); assign.set(u[0].id, { spot: vs, slot, n, act: 'volley', group: g }); units.splice(units.indexOf(u), 1) })
      groups.push(g) }
  }
  // groups: the sociable join someone or start a conversation at a free ring, blanket, fire, lamp, table or bench
  const social = h.spots.map((s, i) => (SOCIAL.includes(s.kind) && isOpen[i] ? i : -1)).filter((i) => i >= 0)
  const capOf = (si: number) => CAP[h.spots[si].kind] ?? h.spots[si].slots.length
  const solo: Person[][] = []
  const boost = env.phase === 2 ? 1.25 : env.phase === 3 ? 0.85 : 1
  for (const u of units) {
    const s = (u.reduce((a, p) => a + TRAIT[p.trait].social, 0) / u.length) * boost + (u.length === 2 ? 0.35 : 0)
    if (u.length === 1 && r() >= s) { solo.push(u); continue } // friends always look for somewhere to be together
    const join = groups.filter((g) => g.act !== 'volley' && g.members.length + u.length <= capOf(g.spot) && (h.spots[g.spot].kind !== 'bench' && h.spots[g.spot].kind !== 'seat'))
    if (join.length && r() < 0.6) { const g = join[Math.floor(r() * join.length)]; g.members.push(...u.map((p) => p.id)); continue }
    const fit = social.filter((si) => !groups.some((g) => g.spot === si) && freeSlots(si) >= u.length && capOf(si) >= u.length)
    if (!fit.length) { solo.push(u); continue }
    // a fire draws people at night; a pair likes a bench or a table; picnics on blankets in the day
    const w = fit.map((si) => { const k = h.spots[si].kind; return k === 'fire' ? 4 : k === 'lamp' ? 2 : (k === 'bench' || k === 'seat') ? (u.length === 2 ? 2.2 : 0.6) : k === 'blanket' ? 1.6 : 1 })
    let x = r() * w.reduce((a, b2) => a + b2, 0), pick = fit[0]; for (let i = 0; i < fit.length; i++) { x -= w[i]; if (x <= 0) { pick = fit[i]; break } }
    const kind = h.spots[pick].kind, lively = u.some((p) => TRAIT[p.trait].energy > 0.7)
    groups.push({ id: strHash(h.key) * 31 + b * 13 + 7 + groups.length * 101, spot: pick, members: u.map((p) => p.id), act: kind === 'fire' ? 'campfire' : kind === 'blanket' ? 'picnic' : kind === 'seat' ? 'eat' : env.phase === 2 && lively && kind === 'ring' && r() < 0.35 ? 'dance' : 'chat' })
  }
  // settle the groups: a group of one becomes someone alone at that spot
  for (const g of [...groups]) {
    if (g.act === 'volley') continue
    const sp = h.spots[g.spot], ring = sp.kind === 'ring' || sp.kind === 'blanket' || sp.kind === 'fire' || sp.kind === 'lamp'
    const n = g.members.length
    g.members.forEach((id, k) => {
      const p = PEOPLE[id], slot = ring ? k : takeSlot(g.spot, id)
      if (ring && k < used[g.spot].length) used[g.spot][k] = id
      const act = n === 1 ? (sp.kind === 'ring' || sp.kind === 'lamp' ? 'idle' : soloAct(sp.kind, p, env, h, r)) : g.act
      assign.set(id, { spot: g.spot, slot: Math.max(0, slot), n, act, group: n > 1 ? g : null })
    })
    if (n === 1) groups.splice(groups.indexOf(g), 1)
  }
  // everyone else: a spot of their own, weighted by who they are and the time of day
  const soloKinds: SpotKind[] = ['bench', 'free', 'view', 'shore', 'sand', 'swim', 'shop', 'bar', 'seat', 'blanket', 'crop']
  for (const u of solo) for (const p of u) {
    const T = TRAIT[p.trait], c: number[] = [], w: number[] = []
    h.spots.forEach((s, si) => {
      if (!isOpen[si] || !soloKinds.includes(s.kind) || freeSlots(si) === 0 || groups.some((g) => g.spot === si)) return
      if ((s.kind === 'shop' || s.kind === 'bar') && ![...assign.values()].some((a) => a.act === 'vend' || a.act === 'tend')) return
      if (s.kind === 'crop' && p.role !== 'farmer') return
      if (u.length === 2 && s.slots.length < 2 && s.kind !== 'free' && s.kind !== 'view') return
      let k = { bench: p.look.age === 2 ? 3 : 2, free: 1.5, view: (p.trait === 'curious' ? 3 : 1.4) * (env.phase === 2 ? 1.8 : 1), shore: p.role === 'fisher' ? 8 : p.trait === 'quiet' || p.trait === 'relaxed' ? 1.6 : 0.6, sand: h.kind === 'beach' ? 3 : 1.4, swim: T.energy > 0.5 ? 2.4 : 0.8, shop: 2, bar: 2.2, seat: 1.4, blanket: 1, crop: 5 }[s.kind as 'bench'] ?? 1
      if (p.trait === 'relaxed' && (s.kind === 'sand' || s.kind === 'bench')) k *= 1.6
      c.push(si); w.push(k)
    })
    if (!c.length) { home(p); continue }
    let x = r() * w.reduce((a, b2) => a + b2, 0), si = c[0]; for (let i = 0; i < c.length; i++) { x -= w[i]; if (x <= 0) { si = c[i]; break } }
    const k = h.spots[si].kind, ringLike = k === 'ring' || k === 'blanket' || k === 'fire' || k === 'lamp' // alone on a blanket: a corner each
    const slot = takeSlot(si, p.id); assign.set(p.id, { spot: si, slot, n: ringLike ? h.spots[si].slots.length : 1, act: soloAct(k, p, env, h, r), group: null })
  }
  return { assign, groups }
}

/** where an assignment puts a person: the slot itself, a ring position, a door, or a way out */
export function slotOf(h: Hub, a: Assign): Slot {
  if (a.spot < 0) { const e = h.exits[(-1 - a.spot) % h.exits.length] ?? [h.x, h.z]; return { x: e[0], z: e[1], yaw: 0, post: 'stand' } }
  const sp = h.spots[a.spot]
  if (sp.kind === 'ring' || sp.kind === 'blanket' || sp.kind === 'fire' || sp.kind === 'lamp') return ringSlot(sp, a.slot, a.n)
  return sp.slots[Math.min(a.slot, sp.slots.length - 1)]
}
const postFor = (a: Assign, s: Slot): Post => a.act === 'stargaze' || a.act === 'sunbathe' ? 'lie' : a.act === 'work' ? 'crouch' : a.act === 'picnic' || a.act === 'campfire' ? 'sit' : a.act === 'read' && s.post === 'stand' ? 'sit' : s.post

/**
 * The planner: the per-block plans of every place (cached), the walking routes between spots, and each person's state at a
 * moment. `phaseAt` gives the time of day for a wall-clock second (the shared sky), `env` the weather.
 */
export class Planner {
  private cache = new Map<string, BlockPlan>()
  phaseAt: (T: number) => Phase; wet: () => boolean; grid: (h: Hub) => NavGrid | null
  constructor(phaseAt: (T: number) => Phase, wet: () => boolean, grid: (h: Hub) => NavGrid | null) { this.phaseAt = phaseAt; this.wet = wet; this.grid = grid }

  private plan(h: Hub, b: number): BlockPlan {
    const T = b * h.block - this.offset(h), env = { phase: this.phaseAt(T + 1), wet: this.wet() }
    const key = `${h.key}|${b}|${env.phase}|${env.wet ? 1 : 0}`
    let p = this.cache.get(key)
    if (!p) { p = planBlock(h, PEOPLE.filter((q) => q.hub === h.key), b, env); if (this.cache.size > 300) this.cache.clear(); this.cache.set(key, p) }
    return p
  }
  offset(h: Hub) { return hash(strHash(h.key)) * h.block }
  /** the group a person is in right now, if any (for the agent: who to face, who speaks) */
  state(p: Person, T: number, out: NpcState = blankState()): NpcState {
    const R = ROUTES.find((q) => q.key === p.hub) ?? (p.hub === 'paths' ? ROUTES[1 + (p.id % (ROUTES.length - 1))] : null)
    if (R) return this.passing(p, T, out)
    const h = hub(p.hub), L = h.block, off = this.offset(h), b = Math.floor((T + off) / L), start = b * L - off
    const A1 = this.plan(h, b).assign.get(p.id), A0 = this.plan(h, b - 1).assign.get(p.id)
    out.hub = h
    if (!A1 || !A0) { out.mode = 'hidden'; return out }
    const lead = p.pal !== undefined && A1.group && A1.group.members.includes(p.pal) ? Math.min(p.id, p.pal) : p.id
    const leave = start + hash(lead, b, 3) * 0.22 * L
    const s0 = slotOf(h, A0), s1 = slotOf(h, A1)
    const fill = (a: Assign, s: Slot, t0: number, t1: number) => {
      out.mode = a.act === 'home' && T > t0 + 1.2 ? 'hidden' : 'at'; out.x = s.x; out.z = s.z; out.yaw = s.yaw; out.act = a.act; out.post = postFor(a, s)
      out.spot = a.spot >= 0 ? h.spots[a.spot] : null; out.slot = s; out.group = a.group; out.k = a.slot; out.n = a.n; out.speed = 0; out.run = 0; out.t0 = t0; out.t1 = t1; out.next = a.act
      return out
    }
    const same = A0.spot === A1.spot && A0.slot === A1.slot && A0.n === A1.n
    if (T < leave || same) return fill(T < leave ? A0 : A1, T < leave ? s0 : s1, start - L + hash(lead, b - 1, 3) * 0.22 * L, same ? start + L : leave)
    if (A0.act === 'home' && A1.act === 'home') return fill(A1, s1, start, start + L)
    const g = this.grid(h), path: P2[] = g ? g.route(s0.x, s0.z, s1.x, s1.z) : [[s0.x, s0.z], [s1.x, s1.z]]
    const len = polyLen(path), pal = p.pal !== undefined && A1.group?.members.includes(p.pal) ? PEOPLE[p.pal] : null
    const walk = Math.min(p.walk, pal ? pal.walk : 9), room = Math.max(8, start + L - leave - 6)
    const speed = Math.min(2.3, Math.max(walk, len / room)), tArr = leave + len / speed
    if (T >= tArr) return fill(A1, s1, tArr, start + L + hash(lead, b + 1, 3) * 0.22 * L)
    const q = onPoly(path, (T - leave) * speed)
    out.mode = 'walk'; out.x = q.x; out.z = q.z; out.yaw = q.yaw; out.act = 'walk'; out.post = 'stand'; out.spot = A1.spot >= 0 ? h.spots[A1.spot] : null; out.slot = s1
    out.group = A1.group; out.k = A1.slot; out.n = A1.n; out.speed = speed; out.run = speed > 2.1 ? 0.35 : 0; out.t0 = leave; out.t1 = tArr; out.next = A1.act
    return out
  }
  /** people passing through: joggers round the road loop's verge in the morning and evening, walkers there and back along the paths */
  private passing(p: Person, T: number, out: NpcState): NpcState {
    const R = ROUTES.find((q) => q.key === p.hub) ?? ROUTES[1 + (p.id % (ROUTES.length - 1))]
    const ph = this.phaseAt(T), jog = p.role === 'jogger'
    const slot = Math.floor(T / 600), outNow = jog ? (ph === 0 || ph === 2) && !this.wet() : ph !== 3 && (!this.wet() || hash(p.id, slot) < 0.4)
    out.hub = null; out.spot = null; out.slot = null; out.group = null; out.k = 0; out.n = 1
    if (!outNow) { out.mode = 'hidden'; return out }
    const v = jog ? p.walk : p.walk * 0.95, q = along(R, T * v + hash(p.id, 9) * R.len * 2)
    out.mode = 'walk'; out.x = q.x; out.z = q.z; out.yaw = q.yaw; out.act = jog ? 'jog' : 'walk'; out.post = 'stand'; out.speed = v; out.run = jog ? 0.9 : 0; out.t0 = T; out.t1 = T + 60; out.next = out.act
    return out
  }
}

/** a conversation, turn by turn: who speaks in the turn at time T, whether the others laugh, and which line it is */
export function turnAt(g: Group, T: number) {
  const len = 3.6 + 2.6 * hash(g.id, 1), q = Math.floor(T / len), n = g.members.length
  const step = hash(g.id, 2) < 0.5 ? 1 : n - 1, k = (((q * step + Math.floor(hash(g.id, 3) * n)) % n) + n) % n // round the group in turn: nobody talks twice in a row
  const laughK = g.members.reduce((a, id) => a + TRAIT[PEOPLE[id].trait].laugh, 0) / n
  return { speaker: g.members[k], q, laugh: hash(g.id, q, 7) < laughK * 0.8, t: T - q * len, len, line: hash(g.id, q, 3) }
}

/** the time of day from the shared sky: sunrise is morning, day alternates morning and afternoon (with the day cycle it follows it) */
export function phaseOf(sky: string, cycle: boolean, T: number): Phase {
  if (sky === 'sunrise') return 0
  if (sky === 'sunset') return 2
  if (sky === 'night') return 3
  if (cycle) return Math.floor(T / 120) % 5 === 1 ? 0 : 1
  return Math.floor(T / 480) % 3 === 0 ? 0 : 1
}
