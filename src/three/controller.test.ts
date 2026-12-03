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
  expect(c.speed).toBeGreaterThan(1); expect(c.speed).toBeLessThan(1.3)
  expect(Math.abs(c.pos.y - height(c.pos.x, c.pos.z))).toBeLessThan(0.05)
})

test('the pond action walks to the shore and sits down', () => {
  const c = new Controller(); c.quiet = true
  c.pos.set(POND.x - 30, height(POND.x - 30, POND.z), POND.z)
  c.pond(); run(c, 40)
  expect(c.posture).toBe('sit')
  expect(Math.hypot(c.pos.x - POND.x, c.pos.z - POND.z)).toBeLessThan(POND.r * 1.6)
})
