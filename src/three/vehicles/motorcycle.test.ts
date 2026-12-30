import { describe, expect, test } from 'vitest'
import { IDLE, LIMIT, Motorcycle, STAND_LEAN, lookCode } from './motorcycle'
import type { DriveIn } from './vehicle'

const IN = (y: number, x = 0, o: Partial<DriveIn> = {}): DriveIn => ({ x, y, lift: 0, boost: false, ...o })
/** a rider aboard, simulating at 60 Hz */
function ride(m: Motorcycle, s: number, input: DriveIn | null) { m.riders = input ? 1 : 0; for (let t = 0; t < s; t += 1 / 60) m.update(1 / 60, input, true) }
/** on the road loop's long southern stretch, facing along it */
const onRoad = () => { const m = new Motorcycle(); m.place(14, -250, Math.atan2(62, 12)); return m }

describe('Classic 350', () => {
  test('the starter takes a moment, then it idles in neutral', () => {
    const m = onRoad(); ride(m, 0.5, IN(0))
    expect(m.status).toBe('starting'); expect(m.v).toBe(0)
    ride(m, 1.5, IN(0))
    expect(m.running).toBe(true); expect(m.gear).toBe(0); expect(m.rpm).toBeGreaterThan(IDLE * 0.8); expect(m.rpm).toBeLessThan(IDLE * 1.3)
  })
  test('full throttle pulls away in first and shifts up through the box', () => {
    const m = onRoad(); ride(m, 1.5, IN(0))
    ride(m, 4, IN(1, 0, { boost: true }))
    expect(m.v).toBeGreaterThan(9); expect(m.gear).toBeGreaterThanOrEqual(2); expect(m.shifts).toBeGreaterThanOrEqual(2)
    expect(m.rpm).toBeGreaterThan(2000); expect(m.rpm).toBeLessThanOrEqual(LIMIT + 30)
  })
  test('the brakes bring it to a stop without rolling back; held at a stop it is walked backwards, slowly', () => {
    const m = onRoad(); ride(m, 1.5, IN(0)); ride(m, 4, IN(1, 0, { boost: true }))
    const v0 = m.v; let t = 0
    while (m.v > 0 && t < 5) { ride(m, 1 / 60, IN(-1)); t += 1 / 60 }
    expect(m.v).toBe(0); expect(t).toBeLessThan(v0 / 6 + 0.4) // about 7 m/s² on asphalt, and it stops dead
    ride(m, 0.3, IN(-1)); expect(m.v).toBe(0) // a moment with the foot down before walking it back
    ride(m, 2, IN(-1))
    expect(m.v).toBeLessThan(-0.3); expect(m.v).toBeGreaterThan(-0.8)
  })
  test('at speed it leans into a turn (never past what the grip allows) and carves that way', () => {
    const m = onRoad(); ride(m, 1.5, IN(0)); ride(m, 3, IN(0.8))
    const y0 = m.yaw; ride(m, 1.2, IN(0.6, 1))
    expect(m.roll).toBeGreaterThan(0.3); expect(m.roll).toBeLessThanOrEqual(0.72)
    expect(m.yaw).toBeLessThan(y0 - 0.2) // right turns lower the heading
  })
  test('left alone it rests on its side stand', () => {
    const m = onRoad(); ride(m, 1.5, IN(0)); ride(m, 3, null)
    expect(m.running).toBe(false); expect(m.standK).toBeGreaterThan(0.9); expect(m.roll).toBeCloseTo(STAND_LEAN, 1)
  })
  test('paint, finish, lights and engine travel in one number', () => {
    const a = onRoad(), b = new Motorcycle()
    a.setLook(lookCode(6, true)); a.toggleInd(1); ride(a, 1.5, IN(0))
    b.takeExtra(a.extra())
    expect(b.look).toBe(a.look); expect(b.ind).toBe(1); expect(b.head).toBe(true); expect(b.running).toBe(true); expect(b.starts).toBe(1)
  })
})
