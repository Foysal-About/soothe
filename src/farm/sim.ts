// The dairy's rules: time passing (tick), what each action does (apply), prices, values, the livestock market and the
// day's orders. Pure functions over a Farm (state.ts), so the screen that runs the farm, the tests and a catch-up after a
// reload all agree. Randomness that must match on both screens (market, orders, contracts) is hashed from the farm day;
// the rest (a breeding taking, a calf's sex) comes from the farm's own seed, which travels with the state.
import { ACHIEVEMENTS, ADULT_DAYS, BARN_CAP, BREED_IDS, BREEDS, BULL_NAMES, CONTRACTORS, COST, COW_NAMES, CUSTOMERS, DAY_MS, GEST_DAYS, HAY_PER_DAY, HERD_MAX, MACHINES, MILK_PRICE,
  OFFLINE_CAP_MS, PASTURE_COWS, PRODUCT_IDS, PRODUCTS, STORE_CAP, TANK_CAP, UPGRADES, VAN_CAP, VAN_SECS, WORKERS, type ProductId, type WorkerId } from './data'
import type { Contract, Cow, Farm, FarmAction, Stock, VanItem } from './state'

/* ---------------- small helpers ---------------- */
export const farmDay = (t: number) => Math.floor(t / DAY_MS)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** a stable 0..1 from a few integers (the market, orders and contracts of a day are the same on every screen) */
export function hash(a: number, b = 0, c = 0) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v) }
/** the farm's own seeded random (advances its state) */
function rand(f: Farm) { f.rs = (f.rs * 48271) % 2147483647; return f.rs / 2147483647 }

export const level = (xp: number) => Math.min(20, 1 + Math.floor(Math.sqrt(xp / 120)))
export const xpFor = (lvl: number) => 120 * (lvl - 1) ** 2
export const barnCap = (f: Farm) => BARN_CAP[f.up.barn]
export const tankCap = (f: Farm) => TANK_CAP[f.up.tank]
export const storeCap = (f: Farm) => STORE_CAP[f.up.store]
export const vanCap = (f: Farm) => VAN_CAP[f.up.truck]
export const troughCap = (f: Farm) => Math.max(10, barnCap(f) * 2)
export const waterCap = (f: Farm) => Math.max(300, barnCap(f) * 90)
export const hayCap = (f: Farm) => 300 + 300 * f.up.tractor
export const pastures = (f: Farm) => 1 + f.up.land
export const stored = (f: Farm) => PRODUCT_IDS.reduce((s, p) => s + f.inv[p].n, 0)
export const vanLoad = (items: VanItem[]) => items.reduce((s, i) => s + (i.p === 'milk' ? Math.ceil(i.n / 10) : i.n), 0)
const working = (f: Farm, w: WorkerId) => f.staff.includes(w) && !f.unpaid.includes(w)

/* ---------------- cows ---------------- */
export const ageDays = (c: Cow, now: number) => Math.max(0, (now - c.born) / DAY_MS)
export type Stage = 'calf' | 'heifer' | 'cow' | 'bull'
export function stage(c: Cow, now: number): Stage {
  if (ageDays(c, now) < ADULT_DAYS) return 'calf'
  return c.sex === 'm' ? 'bull' : c.calved ? 'cow' : 'heifer'
}
/** dry for the last part of a pregnancy: no milk until she calves again */
export const isDry = (c: Cow, now: number) => c.preg > 0 && now > c.preg + (GEST_DAYS - 0.75) * DAY_MS
/** 0..1 where she is in her lactation: a quick rise after calving, a long gentle fall, nothing before the first calf */
export function lactation(c: Cow, now: number) {
  if (c.sex !== 'f' || !c.calved || isDry(c, now)) return 0
  const d = (now - c.calved) / DAY_MS
  const rise = d < 1.5 ? 0.75 + 0.25 * (d / 1.5) : 1
  return Math.max(0.35, rise * (d > 6 ? 1 - (d - 6) * 0.035 : 1))
}
/** litres a day she could give if every need were met */
export function potential(c: Cow, now: number) {
  const age = ageDays(c, now), old = age > 45 ? Math.max(0.6, 1 - (age - 45) * 0.016) : 1
  return BREEDS[c.breed].milk * c.gen * lactation(c, now) * old
}
export const udderCap = (c: Cow) => BREEDS[c.breed].milk * c.gen * 0.55
/** what care does to the milk: fed, watered, content, well */
export const condition = (c: Cow) => (0.35 + 0.65 * Math.min(1, c.hunger / 50)) * (0.5 + 0.5 * Math.min(1, c.thirst / 40)) * (0.7 + 0.3 * c.happy / 100) * (c.sick ? 0.3 : c.health > 60 ? 1 : 0.7)
/** 0..100: richer, cleaner, calmer, healthier milk is better milk */
export const milkQuality = (c: Cow, clean: number) => clamp(42 + (BREEDS[c.breed].fat - 3.6) * 14 + clean * 0.14 + c.happy * 0.12 + c.health * 0.1 - (c.sick ? 25 : 0), 5, 100)
/** what she would fetch at market (the price you pay for her; selling gets 72 % of it) */
export function cowValue(c: Cow, now: number) {
  const s = stage(c, now), age = ageDays(c, now)
  const k = s === 'calf' ? 0.28 + 0.08 * age : s === 'bull' ? 0.5 : s === 'heifer' ? (c.preg ? 0.9 : 0.72) : c.preg ? 1.1 : 1
  const old = age > 30 ? Math.max(0.35, 1 - (age - 30) * 0.02) : 1
  return Math.max(50, Math.round((BREEDS[c.breed].price * k * old * (0.6 + 0.4 * c.gen) * (0.6 + 0.4 * c.health / 100) * (c.sick ? 0.8 : 1)) / 5) * 5)
}
export const sellPrice = (c: Cow, now: number) => Math.round(cowValue(c, now) * 0.72)
export const canBreed = (c: Cow, now: number) => c.sex === 'f' && ageDays(c, now) >= ADULT_DAYS && !c.preg && !c.sick && (!c.calved || now - c.calved > DAY_MS * 0.5)

/* ---------------- prices ---------------- */
const qf = (q: number) => 0.65 + q / 200
export const dayFactor = (i: number, day: number) => 0.88 + 0.24 * hash(day, i, 3)
export const priceOf = (p: ProductId, q: number, day: number) => PRODUCTS[p].price * dayFactor(PRODUCT_IDS.indexOf(p) + 1, day) * qf(q)
export const milkPrice = (q: number, day: number) => MILK_PRICE * dayFactor(0, day) * qf(q)
const itemPrice = (p: ProductId | 'milk', q: number, day: number) => (p === 'milk' ? milkPrice(q, day) : priceOf(p, q, day))

/* ---------------- the livestock market ---------------- */
export interface Listing { id: number; cow: Cow; price: number }
/** the trader's animals for a farm day: six of them, from a calf to a cow in milk, the same on both screens */
export function listings(day: number): Listing[] {
  const t0 = day * DAY_MS, out: Listing[] = []
  for (let i = 0; i < 6; i++) {
    const h = (k: number) => hash(day, i, k), breed = BREED_IDS[Math.floor(h(1) * 5)]
    const kind = i === 0 ? 'calf' : i === 1 ? 'heifer' : 'cow', male = kind === 'calf' && h(2) < 0.45
    const age = kind === 'calf' ? 0.6 + h(3) * 2.4 : kind === 'heifer' ? ADULT_DAYS + h(3) * 2 : 5 + h(3) * 24
    const names = male ? BULL_NAMES : COW_NAMES
    const cow: Cow = {
      id: day * 10 + i, name: names[Math.floor(h(4) * names.length)], breed, sex: male ? 'm' : 'f', born: t0 - age * DAY_MS, gen: Math.round((0.86 + h(5) * 0.34) * 100) / 100, seed: Math.floor(h(6) * 1e6),
      health: Math.round(72 + h(7) * 28), hunger: 80, thirst: 80, happy: 70, udder: 0,
      calved: kind === 'cow' ? t0 - (0.3 + h(8) * 4) * DAY_MS : 0, preg: (kind === 'heifer' && h(9) < 0.4) || (kind === 'cow' && h(9) < 0.3) ? t0 - h(10) * DAY_MS : 0, sick: 0, pet: 0, paid: 0,
    }
    out.push({ id: cow.id, cow, price: cowValue(cow, t0) })
  }
  return out
}

/* ---------------- orders and contracts ---------------- */
export interface Order { id: number; who: string; items: { p: ProductId | 'milk'; n: number }[]; reward: number; day: number }
/** what the dairy can make at a factory level (orders only ask for those) */
export const makeable = (fac: number): (ProductId | 'milk')[] => ['milk', ...PRODUCT_IDS.filter((p) => MACHINES[p].factory <= fac)]
export function ordersFor(day: number, lvl: number, fac: number): Order[] {
  const n = 2 + Math.min(4, Math.floor(lvl / 2)), can = makeable(fac), out: Order[] = []
  for (let i = 0; i < n; i++) {
    const h = (k: number) => hash(day, i + 20, k), items: Order['items'] = []
    const kinds = can.length > 1 && h(1) < 0.4 ? 2 : 1
    for (let k = 0; k < kinds; k++) {
      const p = can[Math.floor(h(2 + k) * can.length)]; if (items.some((x) => x.p === p)) continue
      const scale = 1 + lvl * 0.25, base = p === 'milk' ? 20 : p === 'cheese' ? 1 : p === 'butter' ? 2 : p === 'cream' ? 3 : 8
      items.push({ p, n: Math.max(1, Math.round(base * scale * (0.6 + h(5 + k) * 0.8))) })
    }
    const value = items.reduce((s, x) => s + itemPrice(x.p, 70, day) * x.n, 0)
    out.push({ id: (day * 10 + i) * 4 + fac, who: CUSTOMERS[Math.floor(h(9) * CUSTOMERS.length)], items, reward: Math.round(value * (1.3 + h(10) * 0.3) + 5), day })
  }
  return out
}
/** the orders open now (today's and yesterday's) that nobody has taken yet */
export const openOrders = (f: Farm, now: number) => { const d = farmDay(now), lvl = level(f.xp); return [...ordersFor(d - 1, lvl, f.up.factory), ...ordersFor(d, lvl, f.up.factory)].filter((o) => !f.ordersDone.includes(o.id)) }
/** wholesale offers: a new pair every three farm days, from level 3 */
export function contractOffers(day: number, lvl: number, fac: number, herd: number): Contract[] {
  if (lvl < 3) return []
  const w = Math.floor(day / 3), can = makeable(fac), out: Contract[] = []
  for (let i = 0; i < 2; i++) {
    const h = (k: number) => hash(w, i + 40, k), p = i === 0 || can.length === 1 ? 'milk' : can[1 + Math.floor(h(1) * (can.length - 1))]
    const per = p === 'milk' ? Math.max(30, Math.round(herd * 9 * (0.7 + h(2) * 0.5) / 10) * 10) : Math.max(2, Math.round((p === 'cheese' ? 2 : p === 'butter' ? 4 : 12) * (1 + lvl * 0.15) * (0.7 + h(2) * 0.6)))
    out.push({ id: w * 10 + i, who: CONTRACTORS[Math.floor(h(3) * CONTRACTORS.length)], p, per, days: 3 + Math.floor(h(4) * 3), price: Math.round(itemPrice(p, 70, w * 3) * (1.15 + h(5) * 0.15) * 100) / 100, done: 0, missed: 0, day: 0 })
  }
  return out
}

/* ---------------- money ---------------- */
function today(f: Farm) { let d = f.ledger.at(-1); if (!d || d.d !== f.day) { d = { d: f.day, r: 0, e: 0 }; f.ledger.push(d); if (f.ledger.length > 7) f.ledger.shift() } return d }
function spend(f: Farm, n: number) { n = Math.round(n); if (n > f.coins) return false; f.coins -= n; f.stats.expense += n; today(f).e += n; return true }
function earn(f: Farm, n: number) { n = Math.round(n); f.coins += n; f.stats.revenue += n; today(f).r += n; f.xp += Math.floor(n / 25) }
export function say(f: Farm, t: string) { f.log.push({ n: (f.log.at(-1)?.n ?? 0) + 1, t }); if (f.log.length > 10) f.log.shift() }
/** what the farm is worth: money, animals, buildings (at 60 % of cost), produce */
export function farmValue(f: Farm, now: number) {
  const animals = f.cows.reduce((s, c) => s + sellPrice(c, now), 0)
  const build = Object.entries(f.up).reduce((s, [u, l]) => s + UPGRADES[u as keyof typeof UPGRADES].levels.slice(0, l).reduce((a, x) => a + x.cost, 0) * 0.6, 0)
  const goods = PRODUCT_IDS.reduce((s, p) => s + priceOf(p, f.inv[p].q, f.day) * f.inv[p].n, 0) + f.tank.n * milkPrice(f.tank.q, f.day)
  return Math.round(f.coins + animals + build + goods)
}

/* ---------------- milk ---------------- */
function addStock(s: Stock, n: number, q: number) { if (n <= 0) return; s.q = s.n + n > 0 ? (s.q * s.n + q * n) / (s.n + n) : q; s.n += n }
/** her udder into the tank, as far as it holds; returns the litres */
function milkInto(f: Farm, c: Cow) {
  const n = Math.min(c.udder, tankCap(f) - f.tank.n); if (n <= 0.05) return 0
  addStock(f.tank, n, milkQuality(c, f.clean)); c.udder -= n; f.stats.milk += n; f.xp += n / 10
  return n
}
const milkAll = (f: Farm) => f.cows.reduce((s, c) => s + milkInto(f, c), 0)

/* ---------------- time ---------------- */
/** advance the farm to `now` (at most OFFLINE_CAP_MS of catch-up), in steps of at most a minute and never across a day line */
export function tick(f: Farm, now: number) {
  if (now <= f.t) return
  if (now - f.t > OFFLINE_CAP_MS) f.t = now - OFFLINE_CAP_MS
  while (f.t < now) {
    const next = Math.min(now, f.t + 60_000, (farmDay(f.t) + 1) * DAY_MS)
    step(f, f.t, next); f.t = next
    if (farmDay(f.t) > f.day) rollover(f)
  }
  checkAchievements(f)
}

function step(f: Farm, t0: number, t1: number) {
  const dd = (t1 - t0) / DAY_MS, cows = f.cows, n = cows.length, cap = barnCap(f)
  // the machines and the hired hands first: troughs topped up, stalls mucked out
  if (f.up.feeder || working(f, 'farmhand')) { const m = Math.min(f.hay, troughCap(f) - f.trough); if (m > 0 && f.trough < troughCap(f) * 0.6) { f.hay -= m; f.trough += m } }
  if (f.up.water || working(f, 'farmhand')) f.water = waterCap(f)
  f.clean = clamp(f.clean - dd * 26 * (n / Math.max(1, cap) + 0.15), 0, 100)
  if (working(f, 'cleaner') && f.clean < 60) f.clean = 96
  const grass = n ? Math.min(0.5, (pastures(f) * PASTURE_COWS) / n * 0.5) : 0
  for (const c of cows) {
    const calf = ageDays(c, t1) < ADULT_DAYS, perBale = calf ? 200 : 100 / HAY_PER_DAY
    c.hunger = clamp(c.hunger - 100 * dd + 100 * dd * grass, 0, 100)
    if (c.hunger < 90 && f.trough > 0) { const take = Math.min(f.trough, (95 - c.hunger) / perBale); f.trough -= take; c.hunger += take * perBale }
    if (calf) { const m = Math.min(f.tank.n, 3 * dd); f.tank.n -= m; if (m < 3 * dd * 0.99) c.hunger = clamp(c.hunger - 30 * dd, 0, 100) } // calves drink milk from the tank
    c.thirst = clamp(c.thirst - 100 * dd, 0, 100)
    if (c.thirst < 90 && f.water > 0) { const take = Math.min(f.water, (95 - c.thirst) / 1.25); f.water -= take; c.thirst += take * 1.25 }
    const bad = c.hunger < 15 || c.thirst < 15, dirty = f.clean < 25
    c.health = clamp(c.health + dd * (bad ? -30 : dirty ? -12 : c.hunger > 40 && c.thirst > 40 ? 20 : 0), 20, 100) // never below 20: nobody comes to harm here
    if (!c.sick && c.health < 35) { c.sick = 1; say(f, `${c.name} is feeling poorly. The vet can help.`) }
    const full = c.udder >= udderCap(c) * 0.98 && lactation(c, t1) > 0
    const want = 40 + (c.hunger > 50 ? 12 : 0) + (c.thirst > 50 ? 10 : 0) + (f.clean > 60 ? 12 : f.clean > 30 ? 5 : 0) + grass * 20 + (t1 - c.pet < DAY_MS * 0.25 ? 14 : 0) - (n > cap ? 15 : 0) - (c.sick ? 20 : 0) - (full ? 15 : 0)
    c.happy = clamp(c.happy + (want - c.happy) * Math.min(1, dd * 3), 0, 100)
    if (!full) c.udder = Math.min(udderCap(c), c.udder + potential(c, t1) * condition(c) * dd)
    if (c.preg && t1 >= c.preg + GEST_DAYS * DAY_MS) calve(f, c, t1)
  }
  if (f.up.milker >= 2) for (const c of cows) if (c.udder > udderCap(c) * 0.3) milkInto(f, c) // the robots
  if (f.up.milker >= 1 && working(f, 'milker')) { const fill = cows.reduce((s, c) => s + c.udder, 0) / Math.max(1, cows.reduce((s, c) => s + (lactation(c, t1) ? udderCap(c) : 0), 0)); if (fill > 0.5) milkAll(f) }
  f.tank.q = Math.max(0, f.tank.q - 4 * dd)
  // the factory
  for (const m of Object.values(f.jobs)) if (m && m.t1 <= t1 && stored(f) + m.n <= storeCap(f)) {
    const out = MACHINES[m.m].out; addStock(f.inv[out], m.n, m.q); f.stats.made[out] = (f.stats.made[out] ?? 0) + m.n; f.xp += m.n * 0.5; delete f.jobs[m.m]
  }
  // the van comes home with the money
  if (f.van.t1 && t1 >= f.van.t1) {
    const orders = new Set(f.van.items.filter((i) => i.order !== undefined).map((i) => i.order)).size
    earn(f, f.van.pay); f.stats.orders += orders; f.xp += orders * 25
    say(f, `The van is back: ${f.van.pay} coins${orders ? `, ${orders} order${orders > 1 ? 's' : ''} delivered` : ''}.`)
    f.van = { items: [], t1: 0, pay: 0 }
  }
  if (working(f, 'driver')) {
    if (f.van.items.length && !f.van.t1) sendVan(f, t1)
    if (f.tank.n > tankCap(f) * 0.85) coop(f, t1)
  }
  if (working(f, 'herdsman')) {
    for (const c of cows) if (canBreed(c, t1) && f.coins >= COST.aiFee + 200) breed(f, c, t1)
    if (!f.vet && cows.some((c) => c.sick) && f.coins >= COST.vetCall + COST.vetPerCow) callVet(f, t1)
  }
  if (f.vet && t1 >= f.vet) { // the vet has arrived and looks everyone over
    f.vet = 0; let treated = 0
    for (const c of cows) { if (c.sick && spend(f, COST.vetPerCow)) { c.sick = 0; c.health = 100; treated++ } else c.health = Math.min(100, c.health + 15) }
    say(f, treated ? `The vet treated ${treated} cow${treated > 1 ? 's' : ''}. Everyone is on the mend.` : 'The vet looked everyone over. A healthy herd.')
  }
}

function calve(f: Farm, mom: Cow, t: number) {
  mom.preg = 0; mom.calved = t; mom.udder = Math.min(udderCap(mom), mom.udder + 2)
  f.stats.calves++; f.xp += 40
  if (f.cows.length >= HERD_MAX) { say(f, `${mom.name} had a calf. There was no room, so a neighbouring farm took it in.`); return }
  const male = rand(f) < 0.5, names = male ? BULL_NAMES : COW_NAMES
  const name = names.find((x) => !f.cows.some((c) => c.name === x)) ?? names[Math.floor(rand(f) * names.length)]
  f.cows.push({ id: f.nextId++, name, breed: mom.breed, sex: male ? 'm' : 'f', born: t, gen: Math.round(clamp((mom.gen + 0.9 + rand(f) * 0.3) / 2, 0.8, 1.25) * 100) / 100, seed: Math.floor(rand(f) * 1e6),
    health: 100, hunger: 70, thirst: 70, happy: 80, udder: 0, calved: 0, preg: 0, sick: 0, pet: 0, paid: 0 })
  say(f, `${mom.name} had a ${male ? 'bull' : 'heifer'} calf! Say hello to ${name}.`)
}

function rollover(f: Farm) {
  const d = farmDay(f.t); f.day = d; today(f)
  for (const w of f.staff) {
    if (spend(f, WORKERS[w].wage)) f.unpaid = f.unpaid.filter((x) => x !== w)
    else if (!f.unpaid.includes(w)) { f.unpaid.push(w); say(f, `${WORKERS[w].name} is resting today: there was not enough for wages.`) }
  }
  if (f.up.water) spend(f, COST.waterPower)
  if (f.up.milker >= 2) spend(f, COST.robotPower)
  const k = f.contract
  if (k && k.day < d) { // the day's wholesale delivery goes out from the tank or the store
    k.day = d
    const src = k.p === 'milk' ? f.tank : f.inv[k.p]
    if (src.n >= k.per) { src.n -= k.per; earn(f, k.per * k.price * qf(src.q)); k.done++ } else k.missed++
    if (k.done + k.missed >= k.days) {
      if (!k.missed) { earn(f, k.per * k.price * k.days * 0.15); f.xp += 60 }
      f.stats.contracts += k.done ? 1 : 0
      say(f, k.missed ? `The ${k.who} contract is over: ${k.done} of ${k.days} deliveries made.` : `The ${k.who} contract is complete, with a thank-you bonus!`)
      f.contract = null
    }
  }
  f.bought = f.bought.filter((id) => Math.floor(id / 10) >= d - 1)
  f.ordersDone = f.ordersDone.filter((id) => Math.floor(id / 40) >= d - 2)
  f.contractsSeen = f.contractsSeen.filter((id) => Math.floor(id / 10) >= Math.floor(d / 3) - 2)
}

function checkAchievements(f: Farm) {
  const has = (id: string) => f.ach.includes(id), n = f.cows.length
  const test: Record<string, boolean> = {
    'first-cow': f.stats.bought > 0, 'herd-5': n >= 5, 'herd-15': n >= 15, 'herd-35': n >= 35, 'herd-70': n >= 70,
    'milk-1': f.stats.milk >= 1, 'milk-1000': f.stats.milk >= 1000, 'milk-10000': f.stats.milk >= 10000, 'calf-1': f.stats.calves >= 1, 'calf-10': f.stats.calves >= 10,
    'breeds-5': new Set(f.cows.map((c) => c.breed)).size === 5, cheese: (f.stats.made.cheese ?? 0) > 0, butter: (f.stats.made.butter ?? 0) > 0,
    'order-1': f.stats.orders >= 1, 'order-25': f.stats.orders >= 25, contract: f.stats.contracts >= 1, 'rev-10k': f.stats.revenue >= 10000, 'rev-100k': f.stats.revenue >= 100000,
    'staff-3': f.staff.length >= 3, 'pets-100': f.stats.pets >= 100, robots: f.up.milker >= 2, 'factory-3': f.up.factory >= 3,
  }
  for (const a of ACHIEVEMENTS) if (!has(a.id) && test[a.id]) { f.ach.push(a.id); f.xp += 30; say(f, `Achievement: ${a.name}.`) }
}

/* ---------------- actions ---------------- */
function sendVan(f: Farm, now: number) {
  const day = farmDay(now); let pay = f.van.pay // order rewards were added as each order was loaded
  for (const i of f.van.items) if (i.order === undefined) pay += itemPrice(i.p, i.q, day) * i.n
  f.van.pay = Math.round(pay); f.van.t1 = now + VAN_SECS[f.up.truck] * 1000
}
function coop(f: Farm, now: number) { const n = Math.floor(f.tank.n); if (n < 1) return 0; const pay = Math.round(n * milkPrice(f.tank.q, farmDay(now))); f.tank.n -= n; earn(f, pay); return pay }
function breed(f: Farm, c: Cow, now: number) {
  if (!spend(f, COST.aiFee)) return false
  if (rand(f) < 0.8) { c.preg = now; return true }
  return false
}
function callVet(f: Farm, now: number) { if (!spend(f, COST.vetCall)) return false; f.vet = now + 45_000; return true }

export interface Result { ok: boolean; msg: string }
const no = (msg: string): Result => ({ ok: false, msg }), yes = (msg: string): Result => ({ ok: true, msg })

/** do one thing on the farm, if it is allowed and affordable; `by` names who did it for the shared log */
export function apply(f: Farm, a: FarmAction, now: number, by = ''): Result {
  tick(f, now)
  const r = run(f, a, now)
  if (r.ok) { f.rev++; if (by && LOGGED.includes(a.k)) say(f, `${by}: ${r.msg}`); checkAchievements(f) }
  return r
}
const LOGGED: FarmAction['k'][] = ['buy', 'sell', 'upgrade', 'hire', 'fire', 'contract', 'send', 'breed', 'vet']
const cowOf = (f: Farm, id: number) => f.cows.find((c) => c.id === id)

function run(f: Farm, a: FarmAction, now: number): Result {
  const day = farmDay(now), lvl = level(f.xp)
  switch (a.k) {
    case 'buy': {
      const L = listings(day).find((l) => l.id === a.id)
      if (!L) return no('That animal has already gone home with someone else.')
      if (f.bought.includes(a.id)) return no(`${L.cow.name} is already yours.`)
      if (f.cows.length >= barnCap(f)) return no(`The barn is full (${barnCap(f)}). A bigger barn makes room.`)
      if (!spend(f, L.price)) return no(`${L.cow.name} costs ${L.price} coins. Not quite enough yet.`)
      f.bought.push(a.id); f.stats.bought++; f.xp += 20
      f.cows.push({ ...L.cow, id: f.nextId++, paid: L.price, born: L.cow.born, health: L.cow.health, hunger: 75, thirst: 75, happy: 65 })
      return yes(`bought ${L.cow.name}, a ${BREEDS[L.cow.breed].name}, for ${L.price} coins`)
    }
    case 'sell': {
      const c = cowOf(f, a.id); if (!c) return no('That animal is not on the farm.')
      const p = sellPrice(c, now); f.cows = f.cows.filter((x) => x !== c); earn(f, p); f.stats.sold++
      return yes(`sold ${c.name} for ${p} coins`)
    }
    case 'rename': {
      const c = cowOf(f, a.id); if (!c) return no('That animal is not on the farm.')
      c.name = a.name; return yes(`She is called ${a.name} now.`)
    }
    case 'hay': {
      const n = Math.min(a.n, Math.floor(hayCap(f) - f.hay)); if (n <= 0) return no('The hay barn is full.')
      if (!spend(f, n * COST.hay)) return no(`${n} bales cost ${n * COST.hay} coins.`)
      f.hay += n; return yes(`${n} bales of hay delivered to the hay barn.`)
    }
    case 'feed': {
      const n = Math.min(a.n, f.hay, troughCap(f) - f.trough); if (n <= 0) return no(f.hay < 1 ? 'The hay barn is empty. Buy hay first.' : 'The troughs are already full.')
      f.hay -= n; f.trough += n; return yes(`${Math.round(n)} bale${n >= 1.5 ? 's' : ''} of hay in the troughs.`)
    }
    case 'bale': {
      if (!f.up.tractor) return no('You need a tractor to bale hay.')
      if (f.baled >= day) return no('The fields were baled today. They will be ready again tomorrow.')
      if (f.hay >= hayCap(f)) return no('The hay barn is full.')
      if (!spend(f, COST.tractorFuel)) return no('Not enough for the tractor fuel.')
      f.baled = day; f.hay = Math.min(hayCap(f), f.hay + 30); f.xp += 5; return yes('The tractor brought in 30 bales of fresh hay.')
    }
    case 'water': { if (f.water >= waterCap(f) - 1) return no('The water troughs are full.'); f.water = Math.min(waterCap(f), f.water + 160); return yes('Fresh water in the troughs.') }
    case 'clean': { if (f.clean > 97) return no('The stalls are spotless already.'); f.clean = Math.min(100, f.clean + 55); f.xp += 2; return yes('Fresh straw in the stalls. Much better.') }
    case 'pet': {
      const c = cowOf(f, a.id); if (!c) return no('That animal is not on the farm.')
      if (now - c.pet > 90_000) { c.happy = Math.min(100, c.happy + 12); c.pet = now; f.stats.pets++; f.xp += 1; return yes(`${c.name} leans into your hand.`) }
      c.happy = Math.min(100, c.happy + 1); return yes(`${c.name} gives a contented sigh.`)
    }
    case 'milk': {
      const c = cowOf(f, a.id); if (!c) return no('That animal is not on the farm.')
      if (c.sex !== 'f' || !c.calved) return no(`${c.name} does not give milk${c.sex === 'f' ? ' until her first calf' : ''}.`)
      if (c.udder < 1) return no(`${c.name} has been milked recently.`)
      if (f.tank.n >= tankCap(f) - 0.5) return no('The milk tank is full. Sell to the co-op or make something.')
      const n = milkInto(f, c); return yes(`${n.toFixed(1)} litres from ${c.name} into the tank.`)
    }
    case 'parlour': {
      if (f.up.milker < 1) return no('Build a milking parlour first.')
      if (f.tank.n >= tankCap(f) - 0.5) return no('The milk tank is full.')
      const n = milkAll(f); return n > 0.5 ? yes(`The parlour milked the herd: ${Math.round(n)} litres.`) : no('Nobody needs milking just now.')
    }
    case 'coop': { const p = coop(f, now); return p ? yes(`The co-op tanker took the milk for ${p} coins.`) : no('The tank is empty.') }
    case 'make': {
      const m = MACHINES[a.m]
      if (f.up.factory < m.factory) return no(`The ${m.name.toLowerCase()} needs a bigger factory.`)
      if (f.jobs[a.m]) return no(`The ${m.name.toLowerCase()} is busy.`)
      const n = Math.min(a.n, m.batch); let q = f.tank.q
      if (m.milk && f.tank.n < n * m.milk) return no(`That takes ${n * m.milk} litres of milk; the tank has ${Math.floor(f.tank.n)}.`)
      if (m.from && f.inv[m.from.p].n < n * m.from.n) return no(`That takes ${n * m.from.n} ${PRODUCTS[m.from.p].unit}s of ${PRODUCTS[m.from.p].name.toLowerCase()}.`)
      if (!spend(f, n * m.supply)) return no('Not enough coins for the supplies.')
      if (m.milk) f.tank.n -= n * m.milk
      if (m.from) { q = f.inv[m.from.p].q; f.inv[m.from.p].n -= n * m.from.n }
      f.jobs[a.m] = { m: a.m, n, q: Math.min(100, q + (BREED_BONUS[a.m] ?? 0)), t0: now, t1: now + n * m.secs * 1000 }
      return yes(`The ${m.name.toLowerCase()} is making ${n} ${PRODUCTS[m.out].unit}${n > 1 ? 's' : ''}.`)
    }
    case 'shop': {
      const s = f.inv[a.p], n = Math.min(a.n, Math.floor(s.n)); if (n < 1) return no(`No ${PRODUCTS[a.p].name.toLowerCase()} in the store.`)
      const pay = priceOf(a.p, s.q, day) * n * 0.75; s.n -= n; earn(f, pay)
      return yes(`Sold ${n} ${PRODUCTS[a.p].name.toLowerCase()} at the farm shop for ${Math.round(pay)} coins.`)
    }
    case 'load': {
      if (f.van.t1) return no('The van is out on its round.')
      const s = f.inv[a.p], room = vanCap(f) - vanLoad(f.van.items), n = Math.min(a.n, Math.floor(s.n), room)
      if (n < 1) return no(room < 1 ? 'The van is full.' : `No ${PRODUCTS[a.p].name.toLowerCase()} in the store.`)
      s.n -= n; f.van.items.push({ p: a.p, n, q: s.q }); return yes(`Loaded ${n} ${PRODUCTS[a.p].name.toLowerCase()} into the van.`)
    }
    case 'loadOrder': {
      if (f.van.t1) return no('The van is out on its round.')
      const o = openOrders(f, now).find((x) => x.id === a.id); if (!o) return no('That order is no longer open.')
      const use = o.items.reduce((s, i) => s + (i.p === 'milk' ? Math.ceil(i.n / 10) : i.n), 0)
      if (vanLoad(f.van.items) + use > vanCap(f)) return no('The van has no room for that order.')
      for (const i of o.items) { const s = i.p === 'milk' ? f.tank : f.inv[i.p]; if (s.n < i.n) return no(`Short of ${i.p === 'milk' ? 'milk' : PRODUCTS[i.p].name.toLowerCase()} for ${o.who}.`) }
      for (const i of o.items) { const s = i.p === 'milk' ? f.tank : f.inv[i.p]; s.n -= i.n; f.van.items.push({ p: i.p, n: i.n, q: s.q, order: o.id }) }
      f.ordersDone.push(o.id); f.van.pay += o.reward; return yes(`${o.who}'s order is in the van.`)
    }
    case 'unload': {
      if (f.van.t1) return no('The van is out on its round.')
      if (!f.van.items.length) return no('The van is empty.')
      for (const i of f.van.items) { addStock(i.p === 'milk' ? f.tank : f.inv[i.p], i.n, i.q); if (i.order !== undefined) f.ordersDone = f.ordersDone.filter((x) => x !== i.order) }
      f.van.items = []; f.van.pay = 0; return yes('Everything is back in the store.')
    }
    case 'send': {
      if (f.van.t1) return no('The van is already out.')
      if (!f.van.items.length) return no('Load something first.')
      sendVan(f, now); return yes(`sent the van out (${f.van.pay} coins on its return)`)
    }
    case 'contract': {
      if (f.contract) return no('Finish the contract you have first.')
      const c = contractOffers(day, lvl, f.up.factory, f.cows.length).find((x) => x.id === a.id)
      if (!c || f.contractsSeen.includes(a.id)) return no('That offer has been taken.')
      f.contract = { ...c, day }; f.contractsSeen.push(a.id)
      return yes(`signed with ${c.who}: ${c.per} ${c.p === 'milk' ? 'litres of milk' : PRODUCTS[c.p].name.toLowerCase()} a day for ${c.days} days`)
    }
    case 'upgrade': {
      const U = UPGRADES[a.u], L = U.levels[f.up[a.u]]
      if (!L) return no(`The ${U.name.toLowerCase()} is as good as it gets.`)
      if (lvl < L.need) return no(`That needs farm level ${L.need}.`)
      if (!spend(f, L.cost)) return no(`That costs ${L.cost} coins.`)
      f.up[a.u]++; f.xp += 50; return yes(`built: ${L.say.toLowerCase()}`)
    }
    case 'hire': {
      const W = WORKERS[a.w]
      if (f.staff.includes(a.w)) return no(`${W.name} already works here.`)
      if (lvl < W.need) return no(`${W.name} is looking for a farm of level ${W.need}.`)
      if (!spend(f, W.wage)) return no(`${W.name}'s first day costs ${W.wage} coins.`)
      f.staff.push(a.w); return yes(`hired ${W.name} as ${W.job.toLowerCase()}`)
    }
    case 'fire': {
      const W = WORKERS[a.w]; if (!f.staff.includes(a.w)) return no(`${W.name} does not work here.`)
      f.staff = f.staff.filter((w) => w !== a.w); f.unpaid = f.unpaid.filter((w) => w !== a.w); return yes(`said goodbye to ${W.name}, with thanks`)
    }
    case 'breed': {
      const c = cowOf(f, a.id); if (!c) return no('That animal is not on the farm.')
      if (!canBreed(c, now)) return no(c.sex === 'm' ? `${c.name} is a bull.` : c.preg ? `${c.name} is already in calf.` : c.sick ? `${c.name} should see the vet first.` : `${c.name} is not ready yet.`)
      if (f.coins < COST.aiFee) return no(`The vet charges ${COST.aiFee} coins.`)
      return breed(f, c, now) ? yes(`${c.name} is in calf! Due in ${GEST_DAYS} farm days.`) : yes(`It did not take for ${c.name} this time. Try again.`)
    }
    case 'vet': {
      if (f.vet) return no('The vet is already on the way.')
      if (!callVet(f, now)) return no(`A visit costs ${COST.vetCall} coins.`)
      return yes('called the vet: on the way')
    }
  }
}
/** a richer breed's milk makes better butter and cheese: a small lift on those (the tank's quality already has the fat in it) */
const BREED_BONUS: Partial<Record<ProductId, number>> = { butter: 4, cheese: 6 }

