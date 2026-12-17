import { describe, expect, it } from 'vitest'
import { ISLANDS, height, slope, waterDepth, waterLevel } from './terrain'
import { VILLAGE, zoneAt } from './village'

describe('islands and village', () => {
  it('islands stand dry above the lake and can be walked on', () => {
    for (const I of ISLANDS) { expect(waterDepth(I.x, I.z)).toBe(0); expect(height(I.x, I.z)).toBeGreaterThan(I.top - 0.2); expect(slope(I.x, I.z)).toBeLessThan(0.3); expect(zoneAt(I.x, I.z)).toBe(I.name) }
  })
  it('the village is on flat dry ground', () => {
    expect(waterLevel(VILLAGE.x, VILLAGE.z)).toBeLessThan(-1e5); expect(slope(VILLAGE.x, VILLAGE.z)).toBeLessThan(0.15); expect(zoneAt(VILLAGE.x, VILLAGE.z)).toBe('Lindenbrook')
    console.log('village at', VILLAGE.x.toFixed(0), VILLAGE.z.toFixed(0))
  })
})
