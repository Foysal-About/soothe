import { describe, expect, it } from 'vitest'
import { BLOOM, bloomAt, bloomSites } from './events'
import { waterLevel } from './terrain'
import { seasonNow } from '../settings'

describe('world events', () => {
  it('starbloom sites are fixed, dry and spread out', () => {
    const a = bloomSites(), b = bloomSites()
    expect(a.length).toBeGreaterThanOrEqual(12)
    expect(a).toEqual(b) // the same on every screen
    for (const s of a) expect(waterLevel(s.x, s.z)).toBeLessThan(-1e5)
  })
  it('a bloom is open only in the first minutes of its slot, at one site', () => {
    let open = 0
    for (let slot = 1000; slot < 1200; slot++) {
      const t = slot * BLOOM.SLOT
      const early = bloomAt(t + 10, 20), late = bloomAt(t + BLOOM.OPEN + 1, 20)
      expect(late.site).toBe(-1)
      expect(bloomAt(t + 100, 20).site).toBe(early.site) // stays put while open
      if (early.site >= 0) { open++; expect(early.site).toBeLessThan(20) }
    }
    expect(open).toBeGreaterThan(100); expect(open).toBeLessThan(180)
  })
  it('calendar season follows the month', () => {
    expect(seasonNow('auto', new Date(2026, 11, 23))).toBe('winter')
    expect(seasonNow('auto', new Date(2026, 3, 1))).toBe('spring')
    expect(seasonNow('auto', new Date(2026, 9, 1))).toBe('autumn')
    expect(seasonNow('autumn', new Date(2026, 6, 1))).toBe('autumn')
  })
})
