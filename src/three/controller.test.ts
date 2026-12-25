import { expect, test } from 'vitest'
import { Controller, FAST, JOG, SLOW, SPRINT, WALK, stickSpeed, type Input } from './controller'
import { POND, height } from './terrain'

const still: Input = { x: 0, y: 0, run: false }
const run = (c: Controller, secs: number, input: Input = still, yaw = 0) => { for (let t = 0; t < secs; t += 1 / 60) c.update(1 / 60, input, yaw) }

test('posture changes pass through every step in between (stand > crouch > sit > lie and back)', () => {
  const c = new Controller(), seen: string[] = [c.posture]
  c.queue.push({ k: 'post', p: 'lie' })
  for (let i = 0; i < 600; i++) { c.update(1 / 60, still, 0); if (seen[seen.length - 1] !== c.posture) seen.push(c.posture) }
  c.queue.push({ k: 'post', p: 'stand' })
  for (let i = 0; i < 600; i++) { c.update(1 / 60, still, 0); if (seen[seen.length - 1] !== c.posture) seen.push(c.posture) }
  expect(seen).toEqual(['stand', 'crouch', 'sit', 'lie', 'sit', 'crouch', 'stand'])
})

test('walking moves at the walk speed, camera-relative, and stays on the ground', () => {
  const c = new Controller(); c.quiet = true; c.legLen = 0.95 // a person-sized body
  run(c, 3, { x: 0, y: 1, run: false, kb: true }, 0) // camera yaw 0 looks along +z
  expect(c.pos.z).toBeGreaterThan(2)
  expect(Math.abs(c.pos.x)).toBeLessThan(0.3)
  expect(c.speed).toBeCloseTo(WALK, 1)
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

test('the keyboard paces: Alt a slow walk, Caps Lock a brisk one, Shift a jog that opens into a sprint once held', () => {
  const pace = (input: Parameters<Controller['update']>[1], secs: number) => { const c = new Controller(); c.quiet = true; c.legLen = 0.95; run(c, secs, input); return c.speed }
  expect(pace({ x: 0, y: 1, run: false, kb: true, slow: true }, 2)).toBeCloseTo(SLOW, 1)
  expect(pace({ x: 0, y: 1, run: false, kb: true, fast: true }, 2)).toBeCloseTo(FAST, 1)
  expect(pace({ x: 0, y: 1, run: true, kb: true }, 1)).toBeCloseTo(JOG, 1)
  expect(pace({ x: 0, y: 1, run: true, kb: true }, 4)).toBeCloseTo(SPRINT, 1)
})

test('the stick: each pace has a flat stretch, a full push sprints, and without the run flag it never runs', () => {
  expect(stickSpeed(0.1)).toBe(0)
  expect(stickSpeed(0.28)).toBe(SLOW); expect(stickSpeed(0.47)).toBe(WALK); expect(stickSpeed(0.66)).toBe(FAST); expect(stickSpeed(0.86)).toBe(JOG); expect(stickSpeed(1)).toBe(SPRINT)
  for (let m = 0.12; m < 1; m += 0.01) expect(stickSpeed(m + 0.01)).toBeGreaterThanOrEqual(stickSpeed(m))
  const c = new Controller(); c.quiet = true; c.legLen = 0.95
  run(c, 3, { x: 0, y: 1, run: false, fast: true }) // Nightfall exhaustion, hand in hand: capped at a brisk walk
  expect(c.speed).toBeCloseTo(FAST, 1)
})

test('a person starts over a step or two and stops within one; Momo is quicker and never sprints', () => {
  const c = new Controller(); c.quiet = true; c.legLen = 0.95
  run(c, 0.15, { x: 0, y: 1, run: false, kb: true }); expect(c.speed).toBeLessThan(WALK * 0.8)
  run(c, 2, { x: 0, y: 1, run: false, kb: true }); run(c, 0.2); expect(c.speed).toBeGreaterThan(0.2)
  run(c, 0.4); expect(c.speed).toBe(0)
  const m = new Controller(); m.quiet = true
  run(m, 4, { x: 0, y: 1, run: true, kb: true }); expect(m.speed).toBeLessThan(JOG * 0.8)
})

test('a sprint turns in a wider arc than a walk', () => {
  const turn = (input: Parameters<Controller['update']>[1]) => {
    const c = new Controller(); c.quiet = true; c.legLen = 0.95; run(c, 4, input)
    const y0 = c.yaw; run(c, 0.25, { ...input, x: 1, y: 0 }); return Math.abs(c.yaw - y0)
  }
  expect(turn({ x: 0, y: 1, run: true, kb: true })).toBeLessThan(turn({ x: 0, y: 1, run: false, kb: true }))
})
