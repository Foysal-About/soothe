import { describe, expect, test, vi } from 'vitest'
import * as THREE from 'three'

// the ghost draws its glow on a canvas; a stub is enough for its brain
const ctx2d = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, set fillStyle(_v: unknown) {} }
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) })
const { Ghost, GHOST } = await import('./ghost')
const { jungleK, height } = await import('./terrain')

/** run the ghost against one player who moves away from it at `speed`; returns what happened */
function chase(speed: number) {
  const g = new Ghost(), me = new THREE.Vector3(230, 0, 0), seen: string[] = []
  me.y = height(me.x, me.z)
  g.ev = { appear: () => seen.push('appear'), chase: () => seen.push('chase'), boo: () => seen.push('boo'), lost: () => seen.push('lost') }
  for (let i = 0; i < 60 * 60; i++) {
    const dx = me.x - g.pos.x, dz = me.z - g.pos.z, d = Math.hypot(dx, dz) || 1
    if (g.state === 2) { me.x += (dx / d) * speed / 60; me.z += (dz / d) * speed / 60; me.y = height(me.x, me.z) }
    g.update(1 / 60, { me, mySlot: 0, other: null, otherSlot: 1, night: 1 }, me)
    if (seen.includes('boo') || seen.includes('lost')) break
  }
  return seen
}

describe('the hollow ghost', () => {
  test('the start spot is deep jungle', () => expect(jungleK(230, 0)).toBeGreaterThan(0.7))
  test('it is faster than a brisk walk and slower than a run', () => { expect(GHOST.CHASE).toBeGreaterThan(3.1); expect(GHOST.CHASE).toBeLessThan(4.3) })
  test('it appears at night, sees you and catches a walker', () => expect(chase(2.15)).toEqual(['appear', 'chase', 'boo']))
  test('running gets you away', () => expect(chase(4.3)).toEqual(['appear', 'chase', 'lost']))
  test('leaves a frozen person alone', () => {
    const g = new Ghost(), me = new THREE.Vector3(230, height(230, 0), 0)
    for (let i = 0; i < 900; i++) g.update(1 / 60, { me, mySlot: 0, other: null, otherSlot: 1, night: 1, meFrozen: true }, me)
    expect(g.state).toBe(0)
  })
  test('never by day', () => {
    const g = new Ghost(), me = new THREE.Vector3(230, height(230, 0), 0)
    for (let i = 0; i < 600; i++) g.update(1 / 60, { me, mySlot: 0, other: null, otherSlot: 1, night: 0 }, me)
    expect(g.state).toBe(0)
  })
})
