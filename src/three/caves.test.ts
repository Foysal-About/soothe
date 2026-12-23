import { describe, expect, it } from 'vitest'
import { CAVES, GROTTO, OUTLET, arrival, inCave, passage } from './caves'
import { height, waterLevel } from './terrain'
import { inKeepClearAll } from './landmarks'

describe('caves', () => {
  it('both sites were found by the search (not the fallback), far apart, dry and level', () => {
    expect(Math.hypot(GROTTO.x - OUTLET.x, GROTTO.z - OUTLET.z)).toBeGreaterThan(110)
    for (const c of CAVES) {
      expect(c.x === 60 && c.z === -60).toBe(false)
      expect(waterLevel(c.x, c.z)).toBeLessThan(-1e5)
      for (let a = 0; a < 6.28; a += 0.5) expect(Math.abs(height(c.x + Math.cos(a) * c.r * 0.5, c.z + Math.sin(a) * c.r * 0.5) - c.y)).toBeLessThan(0.75)
    }
  })
  it('the tunnel and the arrival spot are inside, and arriving does not trigger the tunnel again', () => {
    for (const c of CAVES) {
      const p = passage(c), a = arrival(c)
      expect(inCave(c, p.x, p.z)).toBe(true); expect(inCave(c, a.x, a.z)).toBe(true)
      expect(Math.hypot(a.x - p.x, a.z - p.z)).toBeGreaterThan(1.5)
    }
  })
  it('is registered as a keep-clear area so plants stay out', () => { for (const c of CAVES) expect(inKeepClearAll(c.x, c.z)).toBe(true) })
})
