import { describe, expect, it } from 'vitest'
import { NEAR_RING, lodBand, lodSwap } from './vegetation'

// nature.ts rebuilds the near ring only after the player moves 2 m, while the dither band is measured from the player every
// frame: a model must already be placed wherever it is still visible, and a stand-in must not be hidden while it is fading in
describe('near-ring cross-fade', () => {
  for (const [near, swap] of [[NEAR_RING, true], [NEAR_RING * 0.75, true], [NEAR_RING * 0.8, true], [22, false], [16, false], [26, false]] as const) {
    it(`keeps the CPU swap outside the band (near ${near})`, () => {
      const b = lodBand(1, near, swap), r = lodSwap(near, swap)
      expect(b.f0).toBeLessThan(b.f1)
      expect(r.modelR).toBeGreaterThanOrEqual(b.f1 + 2)
      if (swap) expect(r.hideR).toBeLessThanOrEqual(b.f0 - 2)
      expect(b.f1).toBeLessThanOrEqual(near) // the band ends inside the old swap radius: nothing reaches farther than before
    })
  }
})
