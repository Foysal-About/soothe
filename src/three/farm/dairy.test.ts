import { beforeAll, expect, test, vi } from 'vitest'
import * as THREE from 'three'

vi.mock('../../audio/sound', () => ({ sound: { step() {} } })) // no Web Audio in node

beforeAll(() => {
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {}, width: 10 }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) }
})

test('the farm stands on dry, walkable ground, clear of the railway and the edge', async () => {
  const { BARN, PARLOUR, MILKROOM, HAYBARN, OFFICE, CALVES, FACTORY, STORE, MARKET, PASTURES, barnRect } = await import('./site')
  const { waterLevel, railDist, edgeR, slope } = await import('../terrain')
  for (const r of [barnRect(3), PARLOUR, MILKROOM, HAYBARN, OFFICE, CALVES, ...FACTORY, ...STORE, MARKET, ...PASTURES.map((p) => p.r)])
    for (let x = r.x0; x <= r.x1; x += 2) for (let z = r.z0; z <= r.z1; z += 2) {
      expect(waterLevel(x, z)).toBeLessThan(-1e5)
      expect(railDist(x, z)).toBeGreaterThan(6)
      expect(edgeR(x, z)).toBeLessThan(366)
      expect(slope(x, z)).toBeLessThan(0.3)
    }
  expect(BARN.len.length).toBe(4)
})

test('the dairy builds, grows with its upgrades and its herd goes about the day', async () => {
  const { build } = await import('./scene')
  const { newFarm } = await import('../../farm/state')
  const { listings, farmDay } = await import('../../farm/sim')
  const { PASTURES, inRect } = await import('./site')
  const now = Date.now(), f = newFarm(now)
  const sc = build({ mobile: false })
  const ctx = { farm: f, now, me: new THREE.Vector3(-300, 0, 300), pal: null, cam: new THREE.Vector3(-300, 10, 300), night: 0, rain: false, carrying: false, busyCow: null, shadows: false }
  for (let i = 0; i < 20; i++) sc.update(1 / 30, ctx)
  const solids0 = sc.solids.length, rev0 = sc.rev
  expect(solids0).toBeGreaterThan(100)
  // buy the whole market, build everything, and watch
  for (const l of listings(farmDay(now))) f.cows.push({ ...l.cow, id: f.nextId++ })
  f.up = { barn: 3, feeder: 1, milker: 2, water: 1, tank: 3, factory: 3, store: 3, tractor: 1, truck: 2, land: 3 }
  f.staff = ['farmhand', 'cleaner', 'milker', 'driver', 'herdsman']; f.trough = 0; f.vet = now + 20000
  for (let i = 0; i < 600; i++) { ctx.now = now + i * 100; sc.update(0.1, ctx) }
  expect(sc.rev).toBeGreaterThan(rev0)
  expect(sc.solids.length).toBeGreaterThan(solids0)
  const cows = sc.group.children.filter((o) => (o as THREE.SkinnedMesh).isSkinnedMesh)
  expect(cows.length).toBe(f.cows.length + listings(farmDay(now)).length) // the herd plus the trader's animals
  // in daylight with full troughs of water, grown cows end up in a pasture
  f.trough = 0; f.water = 1e4; for (const c of f.cows) { c.hunger = 90; c.thirst = 90 }
  for (let i = 0; i < 1500; i++) { ctx.now = now + 60000 + i * 200; sc.update(0.2, ctx) }
  const inField = cows.filter((m) => PASTURES.some((p) => inRect(p.r, m.position.x, m.position.z, 1))).length
  expect(inField).toBeGreaterThanOrEqual(2)
  // night: everyone heads for the barn
  ctx.night = 1
  for (let i = 0; i < 2500; i++) { ctx.now = now + 400000 + i * 200; sc.update(0.2, ctx) }
  const { barnRect } = await import('./site'), { ageDays } = await import('../../farm/sim'), { ADULT_DAYS } = await import('../../farm/data')
  const adults = f.cows.filter((c) => ageDays(c, ctx.now) >= ADULT_DAYS).length
  const inBarn = cows.filter((m) => inRect(barnRect(3), m.position.x, m.position.z, 0.5)).length
  expect(inBarn).toBeGreaterThanOrEqual(adults - 1)
  expect(sc.cowNear(-330, 268, 30)).not.toBeNull()
  sc.dispose()
})
