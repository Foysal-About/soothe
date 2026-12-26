// The dairy's whole state (one JSON object, a few kilobytes) and its trust boundary: everything read from storage, the
// database or the partner passes cleanFarm / cleanAction first, which whitelists keys and clamps every number.
import { BREED_IDS, DAY_MS, HERD_MAX, MACHINE_IDS, PRODUCT_IDS, UPGRADE_IDS, UPGRADES, WORKER_IDS, type BreedId, type MachineId, type ProductId, type UpgradeId, type WorkerId } from './data'

export interface Cow {
  id: number; name: string; breed: BreedId; sex: 'f' | 'm'
  /** wall-clock ms of birth (age, stage and value follow from it) */
  born: number
  /** genetic milk factor (0.8..1.25) and the appearance seed */
  gen: number; seed: number
  /** 0..100 each: health, fed (100 = full), watered, happiness */
  health: number; hunger: number; thirst: number; happy: number
  /** litres waiting in the udder */
  udder: number
  /** ms of the last calving (0 = never: a heifer gives no milk), ms conceived (0 = not in calf) */
  calved: number; preg: number
  sick: 0 | 1
  /** ms of the last pat (petting helps once every couple of minutes) */
  pet: number
  /** what was paid for her (0 = born here) */
  paid: number
}
export interface Stock { n: number; q: number }
export interface Job { m: MachineId; n: number; q: number; t0: number; t1: number }
export interface VanItem { p: ProductId | 'milk'; n: number; q: number; order?: number }
export interface Contract { id: number; who: string; p: ProductId | 'milk'; per: number; days: number; price: number; done: number; missed: number; day: number }
export interface Day { d: number; r: number; e: number }
export interface Farm {
  v: 1
  /** bumped on every committed change: the higher revision wins between the two screens and the database */
  rev: number
  /** the simulation clock (ms): tick() advances from here */
  t: number
  /** the farm day the last rollover ran for */
  day: number
  coins: number
  xp: number
  rs: number
  nextId: number
  cows: Cow[]
  /** hay bales in the hay barn, bales in the feed troughs, litres in the water troughs, barn cleanliness 0..100 */
  hay: number; trough: number; water: number; clean: number
  /** milk tank: litres and quality */
  tank: Stock
  inv: Record<ProductId, Stock>
  jobs: Partial<Record<MachineId, Job>>
  up: Record<UpgradeId, number>
  staff: WorkerId[]
  /** workers not paid at the last rollover (they rest until paid) */
  unpaid: WorkerId[]
  van: { items: VanItem[]; t1: number; pay: number }
  /** market listings and orders already taken (ids carry their day), contract on hand */
  bought: number[]; ordersDone: number[]; contract: Contract | null; contractsSeen: number[]
  /** the last day the tractor baled hay */
  baled: number
  /** the vet's visit ends at this time (0 = not coming) */
  vet: number
  stats: { milk: number; revenue: number; expense: number; orders: number; calves: number; sold: number; bought: number; pets: number; contracts: number; made: Partial<Record<ProductId, number>> }
  ledger: Day[]
  ach: string[]
  /** recent happenings (the partner's screen shows the new ones as notes) */
  log: { n: number; t: string }[]
}

export const emptyInv = (): Record<ProductId, Stock> => Object.fromEntries(PRODUCT_IDS.map((p) => [p, { n: 0, q: 0 }])) as Record<ProductId, Stock>
const zeroUp = (): Record<UpgradeId, number> => Object.fromEntries(UPGRADE_IDS.map((u) => [u, 0])) as Record<UpgradeId, number>

/** a new farm: two gentle cows to start with (a Holstein and a Jersey), some hay and a little money */
export function newFarm(now: number): Farm {
  const cow = (id: number, name: string, breed: BreedId, ageDays: number, inMilk: number, seed: number): Cow => ({
    id, name, breed, sex: 'f', born: now - ageDays * DAY_MS, gen: 1, seed, health: 100, hunger: 80, thirst: 80, happy: 75, udder: 4, calved: now - inMilk * DAY_MS, preg: 0, sick: 0, pet: 0, paid: 0,
  })
  return {
    v: 1, rev: 1, t: now, day: Math.floor(now / DAY_MS), coins: 2500, xp: 0, rs: (now % 2147483647) | 1, nextId: 3,
    cows: [cow(1, 'Daisy', 'holstein', 9, 1.5, 11), cow(2, 'Clementine', 'jersey', 7, 2.5, 23)],
    hay: 24, trough: 4, water: 120, clean: 90, tank: { n: 0, q: 0 }, inv: emptyInv(), jobs: {}, up: zeroUp(), staff: [], unpaid: [],
    van: { items: [], t1: 0, pay: 0 }, bought: [], ordersDone: [], contract: null, contractsSeen: [], baled: 0, vet: 0,
    stats: { milk: 0, revenue: 0, expense: 0, orders: 0, calves: 0, sold: 0, bought: 0, pets: 0, contracts: 0, made: {} },
    ledger: [], ach: [], log: [],
  }
}

/* ---------------- trust boundary ---------------- */
const num = (v: unknown, lo: number, hi: number, d = lo) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const int = (v: unknown, lo: number, hi: number, d = lo) => Math.round(num(v, lo, hi, d))
const str = (v: unknown, n: number, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, n) : d)
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : [])
const T_MAX = 1e14 // ms; well past any real date
const isProduct = (p: unknown): p is ProductId => PRODUCT_IDS.includes(p as ProductId)
const stock = (v: unknown, cap: number): Stock => { const o = obj(v); return { n: num(o.n, 0, cap), q: num(o.q, 0, 100) } }

export function cleanCow(v: unknown): Cow | null {
  const o = obj(v)
  if (!BREED_IDS.includes(o.breed as BreedId) || typeof o.id !== 'number') return null
  return {
    id: int(o.id, 1, 1e9), name: str(o.name, 20, 'Cow') || 'Cow', breed: o.breed as BreedId, sex: o.sex === 'm' ? 'm' : 'f', born: num(o.born, 0, T_MAX), gen: num(o.gen, 0.8, 1.25, 1), seed: int(o.seed, 0, 1e6),
    health: num(o.health, 0, 100, 100), hunger: num(o.hunger, 0, 100, 80), thirst: num(o.thirst, 0, 100, 80), happy: num(o.happy, 0, 100, 70), udder: num(o.udder, 0, 40),
    calved: num(o.calved, 0, T_MAX), preg: num(o.preg, 0, T_MAX), sick: o.sick === 1 ? 1 : 0, pet: num(o.pet, 0, T_MAX), paid: int(o.paid, 0, 1e6),
  }
}

/** whitelist and clamp a farm from anywhere outside this screen; null when it is not a farm at all */
export function cleanFarm(raw: unknown): Farm | null {
  const o = obj(raw)
  if (o.v !== 1 || typeof o.rev !== 'number' || typeof o.t !== 'number' || !Array.isArray(o.cows)) return null
  const up = zeroUp(), u = obj(o.up)
  for (const k of UPGRADE_IDS) up[k] = int(u[k], 0, UPGRADES[k].levels.length)
  const inv = emptyInv(), iv = obj(o.inv)
  for (const p of PRODUCT_IDS) inv[p] = stock(iv[p], 5000)
  const jobs: Farm['jobs'] = {}, jv = obj(o.jobs)
  for (const m of MACHINE_IDS) { const j = obj(jv[m]); if (jv[m] && typeof j.t1 === 'number') jobs[m] = { m, n: int(j.n, 1, 100), q: num(j.q, 0, 100), t0: num(j.t0, 0, T_MAX), t1: num(j.t1, 0, T_MAX) } }
  const ids = new Set<number>()
  const cows = arr(o.cows, HERD_MAX).map(cleanCow).filter((c): c is Cow => !!c && !ids.has(c.id) && !!ids.add(c.id))
  const workers = (v: unknown) => [...new Set(arr(v, 10).filter((w): w is WorkerId => WORKER_IDS.includes(w as WorkerId)))]
  const nums = (v: unknown, n: number) => arr(v, n).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).map((x) => Math.round(x))
  const vn = obj(o.van), c = obj(o.contract), st = obj(o.stats), made: Farm['stats']['made'] = {}, mv = obj(st.made)
  for (const p of PRODUCT_IDS) if (typeof mv[p] === 'number') made[p] = int(mv[p], 0, 1e9)
  return {
    v: 1, rev: int(o.rev, 0, 1e12), t: num(o.t, 0, T_MAX), day: int(o.day, 0, 1e10), coins: int(o.coins, 0, 1e9), xp: int(o.xp, 0, 1e9), rs: int(o.rs, 1, 2147483646, 7),
    nextId: Math.max(int(o.nextId, 1, 1e9), ...cows.map((x) => x.id + 1)), cows,
    hay: num(o.hay, 0, 5000), trough: num(o.trough, 0, 500), water: num(o.water, 0, 20000), clean: num(o.clean, 0, 100, 80),
    tank: stock(o.tank, 4000), inv, jobs, up, staff: workers(o.staff), unpaid: workers(o.unpaid),
    van: { items: arr(vn.items, 40).map((x) => { const i = obj(x); return isProduct(i.p) || i.p === 'milk' ? { p: i.p as VanItem['p'], n: int(i.n, 1, 4000), q: num(i.q, 0, 100), ...(typeof i.order === 'number' ? { order: Math.round(i.order) } : {}) } : null }).filter((x): x is VanItem => !!x), t1: num(vn.t1, 0, T_MAX), pay: int(vn.pay, 0, 1e7) },
    bought: nums(o.bought, 60), ordersDone: nums(o.ordersDone, 60),
    contract: typeof c.id === 'number' && (isProduct(c.p) || c.p === 'milk') ? { id: Math.round(c.id), who: str(c.who, 30, 'Co-op'), p: c.p as ProductId | 'milk', per: int(c.per, 1, 2000), days: int(c.days, 1, 14), price: num(c.price, 0, 100), done: int(c.done, 0, 14), missed: int(c.missed, 0, 14), day: int(c.day, 0, 1e10) } : null,
    contractsSeen: nums(o.contractsSeen, 20), baled: int(o.baled, 0, 1e10), vet: num(o.vet, 0, T_MAX),
    stats: { milk: num(st.milk, 0, 1e9), revenue: int(st.revenue, 0, 1e10), expense: int(st.expense, 0, 1e10), orders: int(st.orders, 0, 1e7), calves: int(st.calves, 0, 1e6), sold: int(st.sold, 0, 1e6), bought: int(st.bought, 0, 1e6), pets: int(st.pets, 0, 1e9), contracts: int(st.contracts, 0, 1e6), made },
    ledger: arr(o.ledger, 7).map((x) => { const d = obj(x); return { d: int(d.d, 0, 1e10), r: int(d.r, 0, 1e9), e: int(d.e, 0, 1e9) } }),
    ach: [...new Set(arr(o.ach, 40).filter((a): a is string => typeof a === 'string' && /^[a-z0-9-]{2,20}$/.test(a)))],
    log: arr(o.log, 10).map((x) => { const l = obj(x); return { n: int(l.n, 0, 1e12), t: str(l.t, 120) } }).filter((l) => l.t),
  }
}

/** what a player can ask the farm to do (sent to whichever screen runs the farm when that is not this one) */
export type FarmAction =
  | { k: 'buy'; id: number } | { k: 'sell'; id: number } | { k: 'rename'; id: number; name: string }
  | { k: 'hay'; n: number } | { k: 'feed'; n: number } | { k: 'bale' } | { k: 'water' } | { k: 'clean' }
  | { k: 'pet'; id: number } | { k: 'milk'; id: number } | { k: 'parlour' } | { k: 'coop' }
  | { k: 'make'; m: MachineId; n: number } | { k: 'shop'; p: ProductId; n: number }
  | { k: 'load'; p: ProductId; n: number } | { k: 'loadOrder'; id: number } | { k: 'unload' } | { k: 'send' }
  | { k: 'contract'; id: number } | { k: 'upgrade'; u: UpgradeId } | { k: 'hire'; w: WorkerId } | { k: 'fire'; w: WorkerId }
  | { k: 'breed'; id: number } | { k: 'vet' }

const ID_ACTIONS = ['buy', 'sell', 'pet', 'milk', 'loadOrder', 'contract', 'breed'] as const
const PLAIN = ['bale', 'water', 'clean', 'parlour', 'coop', 'unload', 'send', 'vet'] as const
export function cleanAction(raw: unknown): FarmAction | null {
  const o = obj(raw), k = o.k
  if ((ID_ACTIONS as readonly unknown[]).includes(k)) return typeof o.id === 'number' && Number.isFinite(o.id) ? ({ k, id: Math.round(o.id) } as FarmAction) : null
  if ((PLAIN as readonly unknown[]).includes(k)) return { k } as FarmAction
  if (k === 'rename') return typeof o.id === 'number' && str(o.name, 20).trim() ? { k, id: Math.round(o.id), name: str(o.name, 20).trim() } : null
  if (k === 'hay' || k === 'feed') return { k, n: int(o.n, 1, 500, 1) }
  if (k === 'make') return MACHINE_IDS.includes(o.m as MachineId) ? { k, m: o.m as MachineId, n: int(o.n, 1, 100, 1) } : null
  if (k === 'shop' || k === 'load') return isProduct(o.p) ? { k, p: o.p, n: int(o.n, 1, 1000, 1) } : null
  if (k === 'upgrade') return UPGRADE_IDS.includes(o.u as UpgradeId) ? { k, u: o.u as UpgradeId } : null
  if (k === 'hire' || k === 'fire') return WORKER_IDS.includes(o.w as WorkerId) ? { k, w: o.w as WorkerId } : null
  return null
}

/** what travels between the two screens: the whole farm from the screen that runs it, an action for it, and its answer */
export type FarmMsg = { k: 'snap'; f: Farm; auth: boolean } | { k: 'act'; a: FarmAction; by: string; id: number } | { k: 'res'; id: number; ok: boolean; msg: string }
export function cleanFarmMsg(raw: unknown): FarmMsg | null {
  const o = obj(raw)
  if (o.k === 'snap') { const f = cleanFarm(o.f); return f ? { k: 'snap', f, auth: o.auth === true } : null }
  if (o.k === 'act') { const a = cleanAction(o.a); return a ? { k: 'act', a, by: str(o.by, 24, 'Your person') || 'Your person', id: int(o.id, 0, 1e9) } : null }
  if (o.k === 'res') return { k: 'res', id: int(o.id, 0, 1e9), ok: o.ok === true, msg: str(o.msg, 160) }
  return null
}
