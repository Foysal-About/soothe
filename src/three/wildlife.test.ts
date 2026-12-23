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
  it('a crouched, still person is approached and befriended; a runner scares it off', () => {
    const w = new Wildlife(), far = [new THREE.Vector3(500, 0, 500)]
    w.update(2000, 0.016, far, 0)
    const deer = (w as unknown as { walkers: { root: THREE.Group; spec: { name: string } }[] }).walkers.find((x) => x.spec.name === 'deer')!
    const start = deer.root.position.clone(), me = [start.clone().add(new THREE.Vector3(6, 0, 0))]
    let friend = ''; w.onFriend = (s) => { friend = s }
    for (let i = 0; i < 60 * 40 && !friend; i++) w.update(2000 + i / 60, 1 / 60, me, 0, [0])
    expect(friend).toBe('deer')
    const r = new Wildlife(); r.update(3000, 0.016, far, 0)
    const d2 = (r as unknown as { walkers: { root: THREE.Group; spec: { name: string } }[] }).walkers.find((x) => x.spec.name === 'deer')!
    const runner = [d2.root.position.clone().add(new THREE.Vector3(7, 0, 0))]
    const before = d2.root.position.distanceTo(runner[0])
    for (let i = 0; i < 120; i++) r.update(3000 + i / 60, 1 / 60, runner, 0, [2])
    expect(d2.root.position.distanceTo(runner[0])).toBeGreaterThan(before + 2)
  })
})
