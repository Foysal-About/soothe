import * as THREE from 'three'
import { expect, test } from 'vitest'
import { boomReach } from './camera'
import { height } from './terrain'

// a spot on open, gentle ground; the boom points back and up from the player's shoulder
const o = new THREE.Vector3(10, height(10, 20) + 1.4, 20), back = new THREE.Vector3(0, 0.3, -1).normalize()
const none = { canopies: [], trunks: [] }

test('open meadow: the boom reaches its full length', () => expect(boomReach(o, back, 5, none)).toBe(5))

test('a trunk behind the player shortens the boom to just before it', () => {
  const r = boomReach(o, back, 5, { canopies: [], trunks: [{ x: o.x, z: o.z - 3, r: 0.4 }] })
  expect(r).toBeGreaterThan(2); expect(r).toBeLessThan(3)
})

test('foliage shortens the boom, but not when the player already stands inside it', () => {
  const leaves = { x: o.x, y: o.y + 1.2, z: o.z - 4, r: 1.5 }
  expect(boomReach(o, back, 5, { canopies: [leaves], trunks: [] })).toBeLessThan(5)
  expect(boomReach(o, back, 5, { canopies: [{ ...o, r: 2 }], trunks: [] })).toBe(5)
})

test('a boom pointing into the ground stops short', () => {
  expect(boomReach(o, new THREE.Vector3(0, -0.6, -1).normalize(), 6, none)).toBeLessThan(6)
})
