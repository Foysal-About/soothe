import { describe, expect, test } from 'vitest'
import { gait, solveGait, solveLeg } from './gait'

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

describe('three paces: walk, brisk walk, run', () => {
  const L1 = 0.44, L2 = 0.46, leg = L1 + L2, rad = Math.PI / 180
  const TIERS: [string, number, number][] = [['walk', 2.15, 0], ['brisk', 3.0, 0.5], ['run', 4.3, 1]]
  test('the cadence rises with each pace, and only a run leaves the ground', () => {
    const g = TIERS.map(([, s, r]) => gait(s, leg, r))
    expect(g[0].rate).toBeLessThan(g[1].rate); expect(g[1].rate).toBeLessThan(g[2].rate)
    expect(g[0].duty).toBeGreaterThan(0.5); expect(g[1].duty).toBeGreaterThan(0.5); expect(g[2].duty).toBeLessThan(0.5)
  })
  test('a planted foot is where the gait says it is (no sliding): the leg reaches it at every pace, all through the cycle', () => {
    for (const [name, s, r] of TIERS) {
      const g = gait(s, leg, r)
      for (let i = 0; i < 100; i++) {
        const out = solveGait((i / 100) * 2 * Math.PI, L1, L2, g.stride, g.duty, r, [0, 0])
        for (const l of out.legs) {
          if (l.y > 0.03) continue // swinging or heel lifted
          const th = -l.hip * rad, kn = l.knee * rad, dz = L1 * Math.sin(th) + L2 * Math.sin(th - kn)
          expect(Math.abs(dz - l.z), `${name} step ${i}`).toBeLessThan(0.03)
        }
      }
    }
  })
  test('a brisk walk always has a foot down; a run has a moment with both up', () => {
    const air = (s: number, r: number) => { const g = gait(s, leg, r); let n = 0; for (let i = 0; i < 200; i++) { const o = solveGait((i / 200) * 2 * Math.PI, L1, L2, g.stride, g.duty, r, [0, 0]); if (o.legs.every((l) => l.y > 0.03)) n++ } return n }
    expect(air(3.0, 0.5)).toBe(0); expect(air(4.3, 1)).toBeGreaterThan(5)
  })
  test('the pelvis bobs gently in a walk', () => {
    const hs: number[] = []
    const g = gait(2.15, leg, 0)
    for (let i = 0; i < 100; i++) { const o = solveGait((i / 100) * 2 * Math.PI, L1, L2, g.stride, g.duty, 0, [0, 0]); const th = -o.legs[0].hip * rad, kn = o.legs[0].knee * rad; if (o.legs[0].y < 0.04) hs.push(L1 * Math.cos(th) + L2 * Math.cos(th - kn) + o.legs[0].y) }
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThan(0.075)
  })
})

describe('human gait (Pip and Prom)', () => {
  const L1 = 0.441, L2 = 0.459, ank = 0.075, leg = L1 + L2
  const spm = (s: number, r: number) => (60 * gait(s, leg, r, true).rate) / Math.PI
  test('cadence is a person\'s: about 110-130 steps/min walking, 190-210 running (was 185 at the walk speed and 236 at the run)', () => {
    expect(spm(1.15, 0)).toBeGreaterThan(105); expect(spm(1.15, 0)).toBeLessThan(130)
    expect(spm(2.15, 0)).toBeLessThan(160); expect(spm(4.3, 1)).toBeGreaterThan(185); expect(spm(4.3, 1)).toBeLessThan(215)
    expect(gait(0, leg, 0, true).rate).toBe(0)
  })
  test('the pace follows the speed: 3 m/s is a run whatever key is held', () => {
    expect(gait(1.15, leg, 0, true).run).toBe(0); expect(gait(3.1, leg, 0.5, true).run).toBe(1); expect(gait(3.1, leg, 0.5, true).duty).toBeLessThan(0.5)
  })
  test('a walking stance leg is nearly straight at mid-stance (it was a 36° crouch)', () => {
    const g = gait(1.15, leg, 0, true)
    let k = 99
    for (let i = 0; i < 100; i++) { const o = solveGait((i / 100) * 2 * Math.PI, L1, L2, g.stride, g.duty, g.run, [0, 0], [0, 0], ank, true); if (Math.abs(o.legs[0].z) < 0.03 && o.legs[0].y < 0.01) k = Math.min(k, o.legs[0].knee) }
    expect(k).toBeLessThan(20)
  })
})
