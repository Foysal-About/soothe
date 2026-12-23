import { beforeAll, expect, test } from 'vitest'
import * as THREE from 'three'
import type { Goat as G } from './Goat'
import type { PuppyFrame } from './Puppy'

let Goat: typeof G
beforeAll(async () => {
  // the materials paint small canvas textures; node has no canvas, and nothing here is drawn
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }
  Goat = (await import('./Goat')).Goat
})

const frame = (o: Partial<PuppyFrame>): PuppyFrame => ({ dt: 1 / 60, t: 0, speed: 0, moved: 0, gh: [0, 0, 0, 0], sit: 0, lie: 0, sleep: 0, down: 0, scratch: 0, bow: 0, alert: 0, pet: 0, happy: 0, pant: 0, yip: 0, carry: false, lookYaw: 0, lookPitch: 0, ...o })
const ankles = (g: G) => ['FL', 'FR', 'BL', 'BR'].map((k) => g.root.getObjectByName(k + '_paw')!.getWorldPosition(new THREE.Vector3()).y)

test('the goat builds with the rig the puppy animation needs', () => {
  const g = new Goat()
  for (const n of ['body', 'pelvis', 'chest', 'neck', 'head', 'jaw', 'earL', 'earR', 'tail1', 'tail2', 'tail3', 'FL_up', 'BR_paw']) expect(g.root.getObjectByName(n), n).toBeTruthy()
  g.dispose()
})

test('hooves stay on the ground standing, sitting and walking', () => {
  const g = new Goat(), pawH = 0.03 * g.cfg.size
  for (const [name, o] of [['stand', {}], ['sit', { sit: 1 }], ['walk', { speed: 1.1, moved: 1.1 / 60 }]] as const) {
    let low = 1e9, high = -1e9
    for (let k = 0; k < 240; k++) {
      g.apply(frame({ ...o, t: k / 60 }))
      const ys = ankles(g); for (const y of ys) expect(Number.isFinite(y), name).toBe(true)
      if (k > 60) { low = Math.min(low, ...ys); high = Math.max(high, Math.min(...ys)) }
    }
    expect(Math.abs(low - pawH), `${name}: lowest ankle`).toBeLessThan(0.012)
    expect(Math.abs(high - pawH), `${name}: some hoof always down`).toBeLessThan(0.012)
  }
  g.dispose()
})

test('goat manners: play is a four-hoofed hop, and it never sits like a dog', () => {
  const g = new Goat(), pawH = 0.03 * g.cfg.size
  let top = 0
  for (let k = 0; k < 120; k++) { g.apply(frame({ bow: 1, t: k / 60 })); top = Math.max(top, Math.min(...ankles(g))) }
  expect(top).toBeGreaterThan(pawH + 0.05) // all four off the ground at the top of a hop
  for (let k = 0; k < 120; k++) g.apply(frame({ sit: 1, t: k / 60 }))
  const body = g.root.getObjectByName('body')!
  expect(Math.abs(body.rotation.x)).toBeLessThan(0.15) // level and standing, not tipped back on its haunches
  g.dispose()
})
