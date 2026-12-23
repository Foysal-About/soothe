import { describe, expect, test } from 'vitest'
import { RAIL_LEN, height } from './terrain'
import { STATIONS, edgeR } from './outer'
import { inRidge } from './ridge'
import { TRAIN_PERIOD, trainS, trainState } from './train'
import { BALLOON, BALLOON_FIELD, BALLOON_PERIOD, balloonAt } from './balloon'

describe('train timetable', () => {
  const T0 = 1_700_000_000
  test('moves smoothly and stays on the line', () => {
    let prev = trainS(T0)
    for (let t = 0.1; t < TRAIN_PERIOD + 5; t += 0.1) {
      const s = trainS(T0 + t)
      expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThanOrEqual(RAIL_LEN)
      expect(Math.abs(s - prev)).toBeLessThan(12 * 0.1 + 1e-6); prev = s
    }
  })
  test('stands at least 25 s at every station each way', () => {
    const C = T0 - (T0 % TRAIN_PERIOD) // a cycle start, so no stop is cut in half
    const stops = new Map<number, number[]>() // station index -> lengths of each stop
    let cur = -2, len = 0
    for (let t = 0; t < TRAIN_PERIOD; t += 0.5) {
      const st = trainState(C + t).stop
      if (st !== cur) { if (cur >= 0) stops.set(cur, [...(stops.get(cur) ?? []), len]); cur = st; len = 0 }
      len += 0.5
    }
    expect(stops.size).toBe(STATIONS.length)
    for (const [, l] of stops) for (const x of l) expect(x).toBeGreaterThanOrEqual(25)
  })
})

describe('balloon timetable', () => {
  const T0 = 1_700_000_000 - (1_700_000_000 % BALLOON_PERIOD) // a cycle start
  test('starts and ends each cycle on the field', () => {
    for (const t of [0, BALLOON.ground - 0.01, BALLOON_PERIOD - 0.01]) {
      const p = balloonAt(T0 + t)
      expect(Math.hypot(p.x - BALLOON_FIELD.x, p.z - BALLOON_FIELD.z)).toBeLessThan(1.5)
      expect(p.y - height(p.x, p.z)).toBeLessThan(1)
    }
  })
  test('flies high, inside the edge and away from the ridge', () => {
    for (let t = BALLOON.ground; t < BALLOON_PERIOD; t += 1) {
      const p = balloonAt(T0 + t), u = (t - BALLOON.ground) / BALLOON.flight
      expect(edgeR(p.x, p.z)).toBeLessThan(340); expect(inRidge(p.x, p.z)).toBe(false)
      if (u > 0.2 && u < 0.8) expect(p.y - height(p.x, p.z)).toBeGreaterThanOrEqual(20)
    }
  })
})
