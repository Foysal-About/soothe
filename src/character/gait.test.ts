import { expect, test } from 'vitest'
import { gait, solveLeg } from './gait'

test('stride and rate grow with speed, and a run keeps feet planted less', () => {
  const slow = gait(0.8, 0.9), fast = gait(2.5, 0.9)
  expect(fast.stride).toBeGreaterThan(slow.stride)
  expect(fast.rate).toBeGreaterThan(slow.rate)
  expect(gait(2.5, 0.9, 1).duty).toBeLessThan(fast.duty)
  expect(gait(0, 0.9).rate).toBe(0)
})

test('two-bone IK bends the knee more for a closer foot', () => {
  const far = solveLeg(0.45, 0.45, 0, -0.85), near = solveLeg(0.45, 0.45, 0, -0.6)
  expect(near.knee).toBeGreaterThan(far.knee)
  for (const v of Object.values(far)) expect(Number.isFinite(v)).toBe(true)
})
