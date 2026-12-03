import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { chunk, chunkSpots, type Spot } from './vegetation'

describe('chunk', () => {
  it('splits instances by 64 m cell and remaps proxies to their chunk', () => {
    const xs = [1, 10, 70, 80, -5] // cells 0, 0, 1, 1, -1
    const src = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), xs.length)
    const m = new THREE.Matrix4(), mats = xs.map((x) => new THREE.Matrix4().makeTranslation(x, 0, 3))
    mats.forEach((t, i) => { src.setMatrixAt(i, t); src.setColorAt(i, new THREE.Color(i / 10, 0, 0)) })
    const spots: Spot[] = xs.map((x, i) => ({ x, y: 0, z: 3, sc: 1, rot: 0, kind: 0, proxies: [{ mesh: src, i, m: mats[i].clone(), hidden: false }] }))
    const group = new THREE.Group()
    chunkSpots(src, group, spots)
    expect(group.children.length).toBe(3)
    for (const [i, s] of spots.entries()) {
      const p = s.proxies[0]
      expect(p.mesh).not.toBe(src)
      expect(group.children).toContain(p.mesh)
      p.mesh.getMatrixAt(p.i, m); expect(m.elements[12]).toBe(xs[i])
      const c = new THREE.Color(); p.mesh.getColorAt(p.i, c); expect(c.r).toBeCloseTo(i / 10)
    }
    expect(group.children.reduce((n, o) => n + (o as THREE.InstancedMesh).count, 0)).toBe(xs.length)
  })

  it('returns where each instance went', () => {
    const src = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2)
    src.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0)); src.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 0, 100))
    const at = chunk(src, new THREE.Group())
    expect(at[0].mesh).not.toBe(at[1].mesh)
    expect(at[0].mesh.boundingSphere).not.toBeNull()
  })
})
