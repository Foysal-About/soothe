import { expect, test, vi } from 'vitest'
import * as THREE from 'three'

// Smoke test: the pieces added to the world must construct and run a frame without throwing. A crash here is a blank
// screen in the browser (one shipped: assigning Object3D.position, which three.js makes read-only).
const ctx2d = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true })
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }) })

test('caves, world events and cooking build and update', async () => {
  const { Caves, GROTTO } = await import('./caves'), { WorldEvents } = await import('./events'), { Cooking } = await import('./cooking')
  const caves = new Caves(), me = new THREE.Vector3(GROTTO.x, GROTTO.y, GROTTO.z)
  caves.update(0.016, 1, me, false, () => {}, () => {})
  expect(caves.group.children.length).toBeGreaterThan(5)
  const ev = new WorldEvents({ say() {}, found() {} })
  ev.update(0.016, 1, { cam: me, me, away: false, flying: false, sky: 'day', weather: 'clear' })
  const k = new Cooking(); expect(k.start('pancakes', 'me')).toBe(true)
  for (let i = 0; i < 900; i++) k.update(1 / 60)
  expect(k.served).toBeGreaterThan(0)
  const { Hunt } = await import('./hunt'), h = new Hunt(); h.update(0.016, 1, me); expect(h.group.children.length).toBe(3)
})
