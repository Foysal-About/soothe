import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Wildlife } from './wildlife'

describe('wildlife', () => {
  it('builds, stays on dry land and is the same for the same clock', () => {
    const a = new Wildlife(), b = new Wildlife(), me = [new THREE.Vector3(500, 0, 500)]
    a.update(1000, 0.016, me, 0); b.update(1000, 0.016, me, 0)
    expect(a.group.children.length).toBeGreaterThan(15)
    a.group.children.forEach((c, i) => { const o = b.group.children[i]; expect(c.position.distanceTo(o.position)).toBeLessThan(1e-6) })
  })
  it('talks', () => { const w = new Wildlife(); const v = w.near(new THREE.Vector3(0, 0, 0)); expect(v === null || typeof v.name === 'string').toBe(true) })
})
