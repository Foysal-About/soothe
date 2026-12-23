import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'

const ctx2d = new Proxy({}, { get: (_t, k) => (String(k).endsWith('Gradient') ? () => ({ addColorStop() {} }) : () => {}), set: () => true })
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) })
const { Hunt, SITES, huntFor, huntDay } = await import('./hunt')
const { waterLevel } = await import('./terrain')

describe('treasure hunt', () => {
  it('every landmark and every dig spot is on dry ground; a day picks three different stops', () => {
    for (const s of SITES) expect(waterLevel(s.x, s.z), s.key).toBeLessThan(-1e5)
    for (let d = 20000; d < 20060; d++) {
      const h = huntFor(d)
      expect(new Set(h.stops.map((s) => s.key)).size).toBe(3)
      expect(waterLevel(h.dig.x, h.dig.z)).toBeLessThan(-1e5)
      expect(huntFor(d)).toEqual(h) // the same on both screens
    }
  })
  it('walking the clues, digging and opening; the partner\'s higher stage is taken, an older day ignored', () => {
    const h = new Hunt(), plan = huntFor(huntDay()), me = new THREE.Vector3()
    let opened = ''; h.onOpen = (s) => { opened = s.key }
    for (const s of plan.stops) { me.set(s.x, 0, s.z); h.update(0.016, 0, me) }
    expect(h.stage).toBe(3)
    h.dig(); expect(h.stage).toBe(4)
    expect(h.payload().ht! % 8).toBe(4)
    const b = new Hunt(); b.receive((h.day - 1) % 1000 * 8 + 4); expect(b.stage).toBe(0)
    b.receive(h.payload().ht); expect(b.stage).toBe(4)
    expect(h.open(true)).toBe(true); expect(opened).toBe(plan.souvenir.key)
    let got = ''; b.onOpen = (s) => { got = s.key }; b.receive(h.payload().ht); expect(got).toBe(plan.souvenir.key)
  })
})
