import { beforeAll, expect, test, vi } from 'vitest'
import * as THREE from 'three'
import type { Crowd as C, CrowdCtx } from './crowd'

vi.mock('../../audio/sound', () => ({ sound: { step() {} } })) // no Web Audio in node

let Crowd: typeof C, VILLAGE: { x: number; z: number }, BENCHES: { x: number; z: number }[], Bench: typeof import('../garden').Bench
beforeAll(async () => {
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) }
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem() {} }
  Crowd = (await import('./crowd')).Crowd
  VILLAGE = (await import('../village')).VILLAGE
  const L = await import('../landmarks'); BENCHES = L.BENCHES
  Bench = (await import('../garden')).Bench
})

function setup(phase: 0 | 1 | 2 | 3, at: { x: number; z: number } = VILLAGE) {
  const crowd = new Crowd(false, () => phase, () => false)
  crowd.benches = BENCHES.map((b) => new Bench(b as never, ''))
  const me = new THREE.Vector3(at.x + 9, 0, at.z + 9)
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 1000); cam.position.set(me.x + 4, 6, me.z + 4); cam.lookAt(at.x, 0, at.z); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
  const c: CrowdCtx = { me, meSpeed: 0, meYaw: Math.atan2(at.x - me.x, at.z - me.z), meBusy: false, pal: null, palSpeed: 0, palName: null, palPerched: false, pup: null, camera: cam, phase, weather: 'clear', season: 'summer', shadows: true, off: false }
  return { crowd, c }
}
const shownOf = (crowd: C) => (crowd as unknown as { agents: { shown: boolean; pos: THREE.Vector3; post: string; seatK: number; hold: unknown; p: { id: number; name: string }; st: { mode: string; act: string } }[] }).agents.filter((a) => a.shown)

test('arriving in Lindenbrook: people are already there, doing things, within the budget, never inside each other', () => {
  const { crowd, c } = setup(1)
  const T0 = 1.75e9, dt = 1 / 60
  let ms = 0, frames = 0
  for (let i = 0; i < 60 * 20; i++) { const t = performance.now(); crowd.update(dt, T0 + i * dt, c); if (i > 300) { ms += performance.now() - t; frames++ } }
  const shown = shownOf(crowd)
  expect(shown.length).toBeGreaterThan(5)
  expect(shown.length).toBeLessThanOrEqual(crowd.budget)
  const acts = new Set(shown.map((a) => a.st.act)); expect(acts.size).toBeGreaterThan(2)
  // the seated stay seated (on the bench or stool itself), frame after frame
  const sitters = shown.filter((a) => a.st.mode === 'at' && (a.st as unknown as { post: string }).post === 'perch' && a.seatK > 0.5)
  expect(sitters.length).toBeGreaterThan(0)
  const where = sitters.map((a) => a.pos.clone())
  for (let i = 0; i < 30; i++) crowd.update(dt, T0 + 20 + i * dt, c)
  sitters.forEach((a, i) => { if (a.st.mode !== 'at') return; expect(a.post, a.p.name).toBe('perch'); expect(a.pos.distanceTo(where[i])).toBeLessThan(0.05) })
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
    const a = shown[i], b = shown[j]; if (a.st.mode !== 'at' || b.st.mode !== 'at') continue
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z), `${a.p.name} ${a.st.act} / ${b.p.name} ${b.st.act}`).toBeGreaterThan(0.35)
  }
  ;(globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`crowd: ${shown.length} people, ${[...acts].join(' ')}; ${(ms / frames).toFixed(2)} ms per frame\n`)
  expect(ms / frames).toBeLessThan(4)
})

test('walking up to someone: they can be talked to, stop and face you, answer, and go back to their day', () => {
  const { crowd, c } = setup(1)
  const T0 = 1.75e9 + 4000, dt = 1 / 60
  for (let i = 0; i < 60 * 6; i++) crowd.update(dt, T0 + i * dt, c)
  const who = shownOf(crowd).find((a) => a.st.mode === 'at' && a.post === 'stand')!
  expect(who).toBeTruthy()
  c.me.set(who.pos.x + 1.4, 0, who.pos.z); c.meYaw = -Math.PI / 2
  for (let i = 0; i < 10; i++) crowd.update(dt, T0 + 6 + i * dt, c)
  expect(crowd.near?.id).toBe(who.p.id)
  const v = crowd.open(who.p.id)!
  expect(v.line.length).toBeGreaterThan(5); expect(v.options.at(-1)!.key).toBe('bye')
  const before = who.pos.clone()
  for (let i = 0; i < 60 * 30; i++) crowd.update(dt, T0 + 6.2 + i * dt, c) // half a minute: their plan moves on, they stay
  expect(who.pos.distanceTo(before)).toBeLessThan(0.3)
  const a = crowd.choose(v.options[0].key)!; expect(a.line.length).toBeGreaterThan(5)
  const bye = crowd.choose('bye')!; expect(bye.done).toBe(true); expect(crowd.busy).toBe(false)
})

test('at night the village is quieter: most have gone home', () => {
  const day = setup(1), night = setup(3), dt = 1 / 30
  for (let i = 0; i < 30 * 15; i++) { day.crowd.update(dt, 1.75e9 + 9000 + i * dt, day.c); night.crowd.update(dt, 1.75e9 + 9000 + i * dt, night.c) }
  expect(shownOf(night.crowd).length).toBeLessThan(shownOf(day.crowd).length)
})

test('every kind of place comes alive: the beach, the pond, the lake camp, a picnic, the farm', async () => {
  const { HUB_DEFS } = await import('./places')
  for (const key of ['cove', 'pond', 'mere', 'pic0', 'farm', 'garden']) {
    const h = HUB_DEFS.find((d) => d.key === key)!, { crowd, c } = setup(key === 'mere' ? 2 : 1, h), dt = 1 / 30
    for (let i = 0; i < 30 * 20; i++) crowd.update(dt, 1.75e9 + 20000 + i * dt, c)
    const shown = shownOf(crowd), acts = [...new Set(shown.map((a) => a.st.act))]
    ;(globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`${key}: ${shown.length} people: ${acts.join(' ')}\n`)
    expect(shown.length, key).toBeGreaterThan(1)
  }
})
