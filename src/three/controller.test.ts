import { expect, test } from 'vitest'
import { Controller } from './controller'
import { POND, height } from './terrain'

const still = { x: 0, y: 0, run: false }
const run = (c: Controller, secs: number, input = still, yaw = 0) => { for (let t = 0; t < secs; t += 1 / 60) c.update(1 / 60, input, yaw) }

test('posture changes pass through every step in between (stand > crouch > sit > lie and back)', () => {
  const c = new Controller(), seen: string[] = [c.posture]
  c.queue.push({ k: 'post', p: 'lie' })
  for (let i = 0; i < 600; i++) { c.update(1 / 60, still, 0); if (seen[seen.length - 1] !== c.posture) seen.push(c.posture) }
  c.queue.push({ k: 'post', p: 'stand' })
  for (let i = 0; i < 600; i++) { c.update(1 / 60, still, 0); if (seen[seen.length - 1] !== c.posture) seen.push(c.posture) }
  expect(seen).toEqual(['stand', 'crouch', 'sit', 'lie', 'sit', 'crouch', 'stand'])
})

test('walking moves at the walk speed, camera-relative, and stays on the ground', () => {
  const c = new Controller(); c.quiet = true
  run(c, 3, { x: 0, y: 1, run: false }, 0) // camera yaw 0 looks along +z
  expect(c.pos.z).toBeGreaterThan(2)
  expect(Math.abs(c.pos.x)).toBeLessThan(0.3)
  expect(c.speed).toBeGreaterThan(2); expect(c.speed).toBeLessThan(2.3)
  expect(Math.abs(c.pos.y - height(c.pos.x, c.pos.z))).toBeLessThan(0.05)
})

test('the pond action walks to the shore and sits down', () => {
  const c = new Controller(); c.quiet = true
  c.pos.set(POND.x - 30, height(POND.x - 30, POND.z), POND.z)
  c.pond(); run(c, 40)
  expect(c.posture).toBe('sit')
  expect(Math.hypot(c.pos.x - POND.x, c.pos.z - POND.z)).toBeLessThan(POND.r * 1.6)
})

test('towed through the air: lifts off at once, keeps pace beside a leader at cruise speed with the wing pose, and glides down when let go', () => {
  const c = new Controller(); c.quiet = true
  const lead = { x: 0, z: 0, y: height(0, 0) + 6 }
  c.liftOff(); expect(c.flyPhase).toBe('air')
  let frame = c.update(1 / 60, still, 0)
  for (let i = 0; i < 300; i++) { // 5 s flying along +z at 9 m/s
    lead.z += 9 / 60
    c.tow = { x: lead.x + 0.8, y: lead.y, z: lead.z, yaw: 0 }
    frame = c.update(1 / 60, still, 0)
  }
  expect(Math.hypot(c.pos.x - (lead.x + 0.8), c.pos.z - lead.z)).toBeLessThan(0.2) // no trailing lag at speed
  expect(Math.abs(c.pos.y - lead.y)).toBeLessThan(0.2)
  expect(frame.fly).toBeGreaterThan(0.95); expect(frame.walkW).toBe(0)
  c.tow = null; c.flyPhase = 'landing'
  run(c, 12)
  expect(c.flying).toBe(false); expect(c.posture).toBe('stand')
  expect(Math.abs(c.pos.y - height(c.pos.x, c.pos.z))).toBeLessThan(0.05)
})
