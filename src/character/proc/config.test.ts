import { describe, expect, test } from 'vitest'
import { PRESETS, variant } from './config'

describe('character configs', () => {
  test('variant changes only what it is given and leaves the preset alone', () => {
    const v = variant(PRESETS.cb, { hair: { color: '#111111' }, accessories: ['glasses'] })
    expect(v.hair.color).toBe('#111111'); expect(v.hair.style).toBe(PRESETS.cb.hair.style); expect(v.accessories).toEqual(['glasses'])
    expect(PRESETS.cb.hair.color).not.toBe('#111111'); expect(PRESETS.cb.accessories).toEqual([])
  })
  test('the pair share the sneaker and leg proportions the seats and strides are tuned for', () => {
    for (const c of Object.values(PRESETS)) { expect(c.body.legLen).toBeGreaterThan(0.8); expect(c.body.legLen).toBeLessThan(0.95); expect(c.shoes.style).toBe('sneaker') }
  })
})
