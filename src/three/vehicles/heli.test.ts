import { describe, expect, test } from 'vitest'
import { Heli } from './heli'
import { height } from '../terrain'
import { EDGE, edgeR } from '../outer'

const run = (h: Heli, s: number, input: { x: number; y: number; lift: number; boost: boolean } | null) => { for (let t = 0; t < s; t += 1 / 30) h.update(1 / 30, input, true) }
const IN = (lift: number, y = 0) => ({ x: 0, y, lift, boost: false })

describe('helicopter', () => {
  test('a pilot holding lift rises after the rotor spools up, and coming down lands it', () => {
    const h = new Heli(); h.place(0, 0, 0)
    run(h, 1, IN(1)); expect(h.grounded).toBe(true) // still spooling
    run(h, 6, IN(1)); expect(h.grounded).toBe(false); expect(h.y - height(h.x, h.z)).toBeGreaterThan(8)
    run(h, 2, IN(0)); run(h, 30, IN(-1)); expect(h.grounded).toBe(true)
    expect(h.canLeave(0)).toBe(true)
  })
  test('nobody at the controls in the air: it autorotates down to the ground', () => {
    const h = new Heli(); h.place(0, 0, 0)
    run(h, 8, IN(1)); expect(h.grounded).toBe(false); expect(h.canLeave(1)).toBe(false)
    run(h, 40, null); expect(h.grounded).toBe(true)
  })
  test('past the edge of the world it is pushed back', () => {
    const h = new Heli(); h.place(0, 0, Math.PI / 2) // facing +x
    run(h, 8, IN(1)); h.x = EDGE + 12; h.z = 0
    run(h, 6, IN(0, 1)) // flying straight out, full speed
    expect(edgeR(h.x, h.z)).toBeLessThan(EDGE + 25)
  })
})
