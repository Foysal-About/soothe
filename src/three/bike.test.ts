import { expect, test } from 'vitest'
import * as THREE from 'three'
import { Bike } from './bike'
import { COTTAGE, cottageWorld } from './landmarks'
import { waterDepth, slope } from './terrain'

test('the tandem parks on dry, gentle ground beside the cottage and rides forward', () => {
  const b = new Bike(), p = cottageWorld(4.4, 1.6)
  expect(waterDepth(p.x, p.z)).toBeLessThan(0.05)
  expect(slope(p.x, p.z)).toBeLessThan(0.3)
  b.place(p.x, p.z, COTTAGE.yaw)
  for (let i = 0; i < 120; i++) b.update(1 / 60, { throttle: 1, steer: 0 }, true)
  expect(b.v).toBeGreaterThan(1)
  expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThan(1)
  const seat = b.rootPos(0, 0.5, new THREE.Vector3()), back = b.rootPos(1, 0.5, new THREE.Vector3())
  expect(seat.distanceTo(back)).toBeGreaterThan(0.7) // two riders, one behind the other
})
