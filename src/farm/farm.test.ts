import { describe, expect, test } from 'vitest'
import { DAY_MS, GEST_DAYS, OFFLINE_CAP_MS } from './data'
import { cleanAction, cleanFarm, newFarm, type Farm } from './state'
import { apply, barnCap, farmDay, listings, openOrders, sellPrice, tankCap, tick, xpFor } from './sim'

const T0 = 1_800_000_000_000 - (1_800_000_000_000 % DAY_MS) + 1000 // just after a day line
const fresh = () => newFarm(T0)
const rich = (f: Farm, coins = 1e6, xp = xpFor(10)) => { f.coins = coins; f.xp = xp; return f }

describe('state', () => {
  test('a farm survives the trust boundary unchanged, junk does not', () => {
    const f = fresh()
    expect(cleanFarm(JSON.parse(JSON.stringify(f)))).toEqual(f)
    expect(cleanFarm({ v: 2 })).toBeNull()
    const bad = cleanFarm({ ...f, coins: -50, hay: 1e12, cows: [...f.cows, { id: 'x' }, { ...f.cows[0] }], up: { barn: 99 } })!
    expect(bad.coins).toBe(0); expect(bad.hay).toBe(5000); expect(bad.cows.length).toBe(2); expect(bad.up.barn).toBe(3)
  })
  test('actions are whitelisted', () => {
    expect(cleanAction({ k: 'buy', id: 5 })).toEqual({ k: 'buy', id: 5 })
    expect(cleanAction({ k: 'buy' })).toBeNull()
    expect(cleanAction({ k: 'make', m: 'gold', n: 3 })).toBeNull()
    expect(cleanAction({ k: 'hay', n: 1e9 })).toEqual({ k: 'hay', n: 500 })
    expect(cleanAction({ k: 'steal' })).toBeNull()
  })
})

describe('time', () => {
  test('cows make milk, eat hay and drink, and the day rolls over', () => {
    const f = fresh(); f.trough = 10; f.water = 300
    tick(f, T0 + DAY_MS * 0.4)
    expect(f.cows[0].udder).toBeGreaterThan(5)
    expect(f.trough).toBeLessThan(10)
    tick(f, T0 + DAY_MS * 1.1)
    expect(f.day).toBe(farmDay(T0) + 1)
  })
  test('a long absence catches up at most the cap, nobody comes to harm, coins never go negative', () => {
    const f = fresh(); f.staff = ['farmhand', 'cleaner', 'milker', 'driver', 'herdsman']; f.coins = 10
    tick(f, T0 + 30 * 24 * 3600_000)
    expect(f.t).toBe(T0 + 30 * 24 * 3600_000)
    expect(f.coins).toBeGreaterThanOrEqual(0)
    for (const c of f.cows) expect(c.health).toBeGreaterThanOrEqual(20)
    expect(f.unpaid.length).toBeGreaterThan(0)
    const g = fresh(); tick(g, T0 + OFFLINE_CAP_MS * 3)
    expect(g.ledger.length).toBeLessThanOrEqual(7)
  })
})

describe('the market', () => {
  test('buying checks money, room and duplicates; selling pays the market rate', () => {
    const f = fresh(), now = T0 + 5000, L = listings(farmDay(now))
    f.coins = 0
    expect(apply(f, { k: 'buy', id: L[2].id }, now).ok).toBe(false)
    rich(f)
    const before = f.coins
    expect(apply(f, { k: 'buy', id: L[2].id }, now).ok).toBe(true)
    expect(f.coins).toBe(before - L[2].price)
    expect(apply(f, { k: 'buy', id: L[2].id }, now).ok).toBe(false) // no double purchase
    expect(apply(f, { k: 'buy', id: 12345 }, now).ok).toBe(false)
    for (const l of L.slice(3)) apply(f, { k: 'buy', id: l.id }, now)
    expect(f.cows.length).toBe(barnCap(f)) // 5: the last listing is refused
    const c = f.cows.at(-1)!, p = sellPrice(c, now), was = f.coins
    expect(apply(f, { k: 'sell', id: c.id }, now).ok).toBe(true)
    expect(f.coins).toBe(was + p)
    expect(apply(f, { k: 'sell', id: c.id }, now).ok).toBe(false)
  })
  test('listings are the same on both screens', () => { expect(listings(42)).toEqual(listings(42)) })
})

describe('the dairy loop', () => {
  test('milk, make, load, deliver, get paid', () => {
    const f = rich(fresh()), now = T0 + 10_000
    expect(apply(f, { k: 'upgrade', u: 'factory' }, now).ok).toBe(true)
    f.cows[0].udder = 15; f.cows[1].udder = 10
    expect(apply(f, { k: 'milk', id: 1 }, now).ok).toBe(true)
    expect(apply(f, { k: 'milk', id: 2 }, now).ok).toBe(true)
    expect(f.tank.n).toBeCloseTo(25, 0)
    expect(apply(f, { k: 'make', m: 'bottle', n: 20 }, now).ok).toBe(true)
    expect(apply(f, { k: 'make', m: 'bottle', n: 1 }, now).ok).toBe(false) // busy
    expect(apply(f, { k: 'make', m: 'cheese', n: 1 }, now).ok).toBe(false) // factory too small
    tick(f, now + 61_000)
    expect(f.inv.bottle.n).toBe(20)
    const coins = f.coins
    expect(apply(f, { k: 'load', p: 'bottle', n: 20 }, now + 61_000).ok).toBe(true)
    expect(apply(f, { k: 'send' }, now + 61_000).ok).toBe(true)
    const pay = f.van.pay
    expect(pay).toBeGreaterThan(20)
    tick(f, now + 61_000 + 91_000)
    tick(f, now + 61_000 + 200_000)
    expect(f.coins).toBe(coins + pay) // paid exactly once
    expect(f.van.items.length).toBe(0)
  })
  test('an order is delivered once', () => {
    const f = rich(fresh()), now = T0 + 10_000
    f.tank = { n: tankCap(f), q: 80 }
    const o = openOrders(f, now).find((x) => x.items.every((i) => i.p === 'milk'))
    if (!o) return
    expect(apply(f, { k: 'loadOrder', id: o.id }, now).ok).toBe(true)
    expect(apply(f, { k: 'loadOrder', id: o.id }, now).ok).toBe(false)
    expect(apply(f, { k: 'unload' }, now).ok).toBe(true)
    expect(apply(f, { k: 'loadOrder', id: o.id }, now).ok).toBe(true)
    apply(f, { k: 'send' }, now); const c = f.coins
    tick(f, now + 200_000)
    expect(f.coins - c).toBeGreaterThanOrEqual(o.reward)
    expect(f.stats.orders).toBe(1)
  })
  test('upgrades need the level and the coins, and stop at the top', () => {
    const f = fresh(), now = T0 + 1000
    f.coins = 1e6
    expect(apply(f, { k: 'upgrade', u: 'barn' }, now).ok).toBe(false) // level 1
    f.xp = xpFor(9)
    for (let i = 0; i < 3; i++) expect(apply(f, { k: 'upgrade', u: 'barn' }, now).ok).toBe(true)
    expect(barnCap(f)).toBe(70)
    expect(apply(f, { k: 'upgrade', u: 'barn' }, now).ok).toBe(false)
  })
  test('breeding leads to a calf', () => {
    const f = rich(fresh()), now = T0 + 1000
    let tries = 0
    while (!f.cows[0].preg && tries++ < 20) apply(f, { k: 'breed', id: 1 }, now)
    expect(f.cows[0].preg).toBeGreaterThan(0)
    f.trough = 50; f.water = 900
    tick(f, now + (GEST_DAYS + 0.1) * DAY_MS)
    expect(f.cows.length).toBe(3)
    expect(f.stats.calves).toBe(1)
  })
  test('a worker is paid each day, or rests', () => {
    const f = rich(fresh(), 1000), now = T0 + 1000
    expect(apply(f, { k: 'hire', w: 'farmhand' }, now).ok).toBe(true)
    expect(apply(f, { k: 'hire', w: 'farmhand' }, now).ok).toBe(false)
    f.coins = 0; tick(f, now + DAY_MS)
    expect(f.unpaid).toContain('farmhand')
  })
})
